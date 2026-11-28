// Regional world generator: terrain and water first, then settlements, then roads,
// trails, coast features, vegetation and wildlife habitats. Pure JS (no DOM/WebGL).
import { subRng, hashString } from './rng.js';
import { createGraph, addNode, addEdge, component } from './graph.js';
import { generateDistrict, ROAD, WALK_INSET, GenerationError, rectsOverlap } from './generate.js';
import {
  createTerrain, heightAt, slopeAt, flattenRect, meanHeight, fbm, CELL, GRID_N, HALF, idx, toCell, cellX, inRegion,
} from './terrain.js';
import { REGION_NAMES } from './catalog.js';

export const REGION_ATTEMPTS = 6;
export const HAZARD_RADIUS = 205; // trails within this distance of the crater close during eruptions
const SEA_LEVEL = 0;

export const REGION_STYLES = ['coastal', 'island', 'valley'];

/**
 * Options: style ('coastal' default | 'island' | 'valley') changes the terrain; `names` overrides
 * the seeded place names (used by planets so regions don't share names). Seeds generated without
 * options are unchanged from earlier versions, so old saves regenerate identically.
 */
export function generateRegion(seed, { maxAttempts = REGION_ATTEMPTS, style = 'coastal', names = null } = {}) {
  const seedStr = String(seed ?? '').trim() || 'neighbourhood';
  let last = [];
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    let world;
    try {
      world = buildRegion(seedStr, attempt, style, names);
    } catch (err) {
      last = [`Layout error: ${err.message}`];
      continue;
    }
    const issues = validateRegion(world);
    if (!issues.length) return world;
    last = issues;
  }
  throw new GenerationError(`Could not generate a valid region for seed "${seedStr}"`, last);
}

// ---------------------------------------------------------------------------------------
// Helpers

class Heap {
  constructor() {
    this.a = [];
  }
  get size() {
    return this.a.length;
  }
  push(f, v) {
    const a = this.a;
    a.push([f, v]);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (a[p][0] <= a[i][0]) break;
      [a[p], a[i]] = [a[i], a[p]];
      i = p;
    }
  }
  pop() {
    const a = this.a;
    const top = a[0];
    const last = a.pop();
    if (a.length) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < a.length && a[l][0] < a[m][0]) m = l;
        if (r < a.length && a[r][0] < a[m][0]) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]];
        i = m;
      }
    }
    return top[1];
  }
}

const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];

/** A* over terrain cells. stepCost(i0,j0,i1,j1) returns Infinity for forbidden moves. */
function gridPath(start, goal, stepCost, maxExpand = 60000) {
  const N = GRID_N;
  const sk = idx(start[0], start[1]);
  const gk = idx(goal[0], goal[1]);
  const g = new Float64Array(N * N).fill(Infinity);
  const came = new Int32Array(N * N).fill(-1);
  const closed = new Uint8Array(N * N);
  const heap = new Heap();
  g[sk] = 0;
  const h = (i, j) => Math.hypot(i - goal[0], j - goal[1]) * CELL;
  heap.push(h(start[0], start[1]), sk);
  let n = 0;
  while (heap.size && n++ < maxExpand) {
    const k = heap.pop();
    if (closed[k]) continue;
    if (k === gk) break;
    closed[k] = 1;
    const i = k % N;
    const j = (k - i) / N;
    for (const [di, dj] of DIRS) {
      const ni = i + di;
      const nj = j + dj;
      if (ni < 1 || nj < 1 || ni >= N - 1 || nj >= N - 1) continue;
      const nk = idx(ni, nj);
      if (closed[nk]) continue;
      const c = stepCost(i, j, ni, nj);
      if (!Number.isFinite(c)) continue;
      const ng = g[k] + c;
      if (ng < g[nk]) {
        g[nk] = ng;
        came[nk] = k;
        heap.push(ng + h(ni, nj), nk);
      }
    }
  }
  if (!Number.isFinite(g[gk])) return null;
  const out = [];
  let k = gk;
  while (k !== -1) {
    const i = k % N;
    out.push([i, (k - i) / N]);
    if (k === sk) break;
    k = came[k];
  }
  return out.reverse();
}

function cellToXZ([i, j]) {
  return { x: cellX(i), z: cellX(j) };
}

function expand(rect, m) {
  return { x0: rect.x0 - m, x1: rect.x1 + m, z0: rect.z0 - m, z1: rect.z1 + m };
}

function inRect(x, z, r) {
  return x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;
}

function distToRect(x, z, r) {
  return Math.hypot(Math.max(r.x0 - x, 0, x - r.x1), Math.max(r.z0 - z, 0, z - r.z1));
}

/** Douglas–Peucker that only accepts a shortcut when `ok(a, b)` holds. */
function simplify(pts, tol, ok) {
  if (pts.length < 3) return pts.slice();
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let worst = -1;
    let wd = 0;
    for (let k = a + 1; k < b; k++) {
      const d = pointSegDist(pts[k], pts[a], pts[b]);
      if (d > wd) {
        wd = d;
        worst = k;
      }
    }
    if (worst >= 0 && (wd > tol || !ok(pts[a], pts[b]))) {
      keep[worst] = 1;
      stack.push([a, worst], [worst, b]);
    }
  }
  return pts.filter((_, k) => keep[k]);
}

function pointSegDist(p, a, b) {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const l2 = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / l2));
  return Math.hypot(p.x - (a.x + dx * t), p.z - (a.z + dz * t));
}

function segIntersect(a, b, c, d) {
  const r = { x: b.x - a.x, z: b.z - a.z };
  const s = { x: d.x - c.x, z: d.z - c.z };
  const den = r.x * s.z - r.z * s.x;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((c.x - a.x) * s.z - (c.z - a.z) * s.x) / den;
  const u = ((c.x - a.x) * r.z - (c.z - a.z) * r.x) / den;
  if (t <= 0.02 || t >= 0.98 || u <= 0.02 || u >= 0.98) return null;
  return { t, u, x: a.x + r.x * t, z: a.z + r.z * t };
}

export function polyLength(pts) {
  let L = 0;
  for (let k = 1; k < pts.length; k++) L += Math.hypot(pts[k].x - pts[k - 1].x, pts[k].z - pts[k - 1].z);
  return L;
}

function samples(a, b, step = 4) {
  const L = Math.hypot(b.x - a.x, b.z - a.z);
  const n = Math.max(1, Math.ceil(L / step));
  const out = [];
  for (let k = 0; k <= n; k++) out.push({ x: a.x + ((b.x - a.x) * k) / n, z: a.z + ((b.z - a.z) * k) / n });
  return out;
}

// ---------------------------------------------------------------------------------------

function buildRegion(seed, attempt, style = 'coastal', nameOverride = null) {
  const rng = subRng(seed, 'region', attempt);
  const tseed = `${seed}#${attempt}`;
  const seaAngle = rng.float(0, Math.PI * 2);
  const dx = Math.cos(seaAngle);
  const dz = Math.sin(seaAngle);
  const toXZ = (along, perp) => ({ x: along * dx - perp * dz, z: along * dz + perp * dx });
  const alongOf = (p) => p.x * dx + p.z * dz;
  const perpOf = (p) => -p.x * dz + p.z * dx;
  const names = {
    suburbs: rng.shuffle(REGION_NAMES.suburbs),
    city: rng.pick(REGION_NAMES.city),
    volcano: rng.pick(REGION_NAMES.volcano),
    forest: rng.pick(REGION_NAMES.forest),
    hills: rng.pick(REGION_NAMES.hills),
    beach: rng.pick(REGION_NAMES.beach),
    lake: rng.pick(REGION_NAMES.lake),
  };
  if (nameOverride) Object.assign(names, nameOverride);

  // --- Volcano (inland) and terrain ------------------------------------------------
  const volcanoPerp = (rng.chance(0.5) ? 1 : -1) * rng.float(120, 260);
  let vc = toXZ(-540 + rng.float(-30, 20), volcanoPerp);
  vc = { x: Math.max(-HALF + 235, Math.min(HALF - 235, vc.x)), z: Math.max(-HALF + 235, Math.min(HALF - 235, vc.z)) };
  const volcano = { x: vc.x, z: vc.z, r: 225, peak: rng.int(150, 180), crater: 40, craterDepth: 30, name: names.volcano };
  if (style === 'valley') volcano.dormant = true; // an old, quiet peak above the valley
  const terrain = createTerrain(tseed, { seaAngle, volcano, style });
  const H = (x, z) => heightAt(terrain, x, z);
  const shoreAlong = (perp) => {
    let seenLand = style === 'coastal';
    for (let a = -400; a < 800; a += 4) {
      const p = toXZ(a, perp);
      if (!inRegion(p.x, p.z, 5)) {
        if (!seenLand) continue;
        return null;
      }
      const wet = H(p.x, p.z) <= SEA_LEVEL;
      if (wet && seenLand) return a;
      if (!wet) seenLand = true;
    }
    return null;
  };

  // --- Districts ---------------------------------------------------------------------
  const specs = [
    { id: 'city', prefix: 'c:', profile: 'city', name: names.city, seed: `${seed}/city` },
    { id: 'n1', prefix: 'n1:', profile: 'neighbourhood', name: names.suburbs[0], seed: `${seed}/n1`, maxCols: 4 },
    { id: 'n2', prefix: 'n2:', profile: 'neighbourhood', name: names.suburbs[1], seed: `${seed}/n2`, maxCols: 4 },
  ];
  for (const s of specs) {
    const probe = generateDistrict(s.seed, { profile: s.profile, prefix: s.prefix, maxCols: s.maxCols });
    s.w = probe.grid.totalW + ROAD * 2;
    s.d = probe.grid.totalD + ROAD * 2;
    s.ext = Math.abs(dx) * (s.w / 2) + Math.abs(dz) * (s.d / 2);
  }
  const [cityS, n1S, n2S] = specs;
  const rectOf = (s, c) => ({ x0: c.x - s.w / 2, x1: c.x + s.w / 2, z0: c.z - s.d / 2, z1: c.z + s.d / 2 });
  const prng = subRng(seed, 'placement', attempt);
  const placed = [];
  const okRect = (r) => {
    if (!inRegion(r.x0, r.z0, 40) || !inRegion(r.x1, r.z1, 40)) return false;
    for (const p of placed) if (rectsOverlap(expand(r, 72), p.rect)) return false;
    if (distToRect(volcano.x, volcano.z, r) < volcano.r + 70) return false;
    for (const [x, z] of [[r.x0, r.z0], [r.x1, r.z0], [r.x0, r.z1], [r.x1, r.z1], [(r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2]]) if (H(x, z) < 1.5) return false;
    return true;
  };
  const place = (s, gen) => {
    for (let k = 0; k < 60; k++) {
      const c = gen(k);
      if (!c) continue;
      const r = rectOf(s, c);
      if (okRect(r)) {
        s.center = c;
        s.rect = r;
        placed.push(s);
        return true;
      }
    }
    throw new Error(`could not place ${s.id}`);
  };
  let cityPerp = 0;
  let cityShore = 0;
  place(cityS, (k) => {
    cityPerp = -Math.sign(volcanoPerp) * prng.float(0, 200) + prng.float(-60, 60) * (k / 20);
    const sa = shoreAlong(cityPerp);
    if (sa === null) return null;
    cityShore = sa;
    return toXZ(sa - cityS.ext - 38 - k, cityPerp);
  });
  const side = Math.sign(volcanoPerp) || 1;
  place(n1S, (k) => toXZ(alongOf(cityS.center) - cityS.ext - n1S.ext - prng.float(70, 150) + (k % 10) * 6, cityPerp + side * prng.float(40, 240)));
  place(n2S, (k) => {
    const pp = cityPerp - side * prng.float(250, 380 + k * 3);
    const sa = shoreAlong(pp);
    if (sa === null) return null;
    return toXZ(sa - n2S.ext - prng.float(70, 170), pp);
  });

  const districts = [];
  for (const s of specs) {
    const w = generateDistrict(s.seed, { profile: s.profile, prefix: s.prefix, cx: s.center.x, cz: s.center.z, maxCols: s.maxCols });
    const level = Math.max(3, Math.min(32, meanHeight(terrain, s.rect)));
    flattenRect(terrain, expand(s.rect, 6), level, 55);
    districts.push({ id: s.id, name: s.name, kind: s.profile === 'city' ? 'city' : 'suburb', world: w, rect: s.rect, baseY: level, center: s.center });
  }
  const byId = Object.fromEntries(districts.map((d) => [d.id, d]));

  // --- Coast: harbour + beach ------------------------------------------------------------
  const harbourShore = shoreAlong(cityPerp) ?? cityShore;
  const quay = toXZ(harbourShore - 6, cityPerp);
  const pierEnd = toXZ(harbourShore + 70, cityPerp);
  let beachPerp = null;
  for (let k = 0; k < 40 && beachPerp === null; k++) {
    const pp = cityPerp + (k % 2 ? -1 : 1) * (230 + k * 9) * (prng.chance(0.5) ? 1 : 1);
    const sa = shoreAlong(pp);
    if (sa === null) continue;
    const lot = toXZ(sa - 70, pp);
    const lotRect = { x0: lot.x - 18, x1: lot.x + 18, z0: lot.z - 14, z1: lot.z + 14 };
    if (!inRegion(lot.x, lot.z, 60) || placed.some((p) => rectsOverlap(expand(lotRect, 45), p.rect))) continue;
    if (H(lot.x, lot.z) < 1) continue;
    beachPerp = pp;
  }
  if (beachPerp === null) throw new Error('no beach site');
  const beachShore = shoreAlong(beachPerp);
  const beachLot = toXZ(beachShore - 70, beachPerp);
  const beachLotRect = { x0: beachLot.x - 18, x1: beachLot.x + 18, z0: beachLot.z - 14, z1: beachLot.z + 14 };
  flattenRect(terrain, beachLotRect, Math.max(1.5, H(beachLot.x, beachLot.z)), 25);
  const beachCenter = toXZ(beachShore - 14, beachPerp);

  // --- Wilderness: trailhead, lake, lookout -------------------------------------------------
  const n1 = byId.n1;
  const toward = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
  let trailhead = null;
  {
    let best = null;
    for (let a = 0; a < 72; a++) for (const rr of [volcano.r + 55, volcano.r + 95, volcano.r + 140]) {
      const ang = (a / 72) * Math.PI * 2;
      const p = { x: volcano.x + Math.cos(ang) * rr, z: volcano.z + Math.sin(ang) * rr };
      const r = { x0: p.x - 16, x1: p.x + 16, z0: p.z - 12, z1: p.z + 12 };
      if (!inRegion(p.x, p.z, 50)) continue;
      if (placed.some((d) => rectsOverlap(expand(r, 50), d.rect))) continue;
      if (H(p.x, p.z) < 3 || slopeAt(terrain, p.x, p.z) > 0.3) continue;
      const score = Math.hypot(p.x - n1.center.x, p.z - n1.center.z);
      if (!best || score < best.score) best = { p, score };
    }
    trailhead = best?.p ?? null;
  }
  if (!trailhead) throw new Error('no trailhead');
  const thRect = { x0: trailhead.x - 16, x1: trailhead.x + 16, z0: trailhead.z - 12, z1: trailhead.z + 12 };
  flattenRect(terrain, thRect, H(trailhead.x, trailhead.z), 25);
  const vdx = (volcano.x - trailhead.x) / Math.hypot(volcano.x - trailhead.x, volcano.z - trailhead.z);
  const vdz = (volcano.z - trailhead.z) / Math.hypot(volcano.x - trailhead.x, volcano.z - trailhead.z);
  let lake = null;
  for (let k = 0; k < 120 && !lake; k++) {
    const sgn = k % 2 ? -1 : 1;
    const off = prng.float(90, 200) * sgn;
    const mid = toward(trailhead, volcano, prng.float(0.05, 0.5));
    const p = { x: mid.x - vdz * off, z: mid.z + vdx * off };
    if (!inRegion(p.x, p.z, 80)) continue;
    if (Math.hypot(p.x - volcano.x, p.z - volcano.z) < HAZARD_RADIUS + 45) continue;
    if (Math.hypot(p.x - trailhead.x, p.z - trailhead.z) < 70) continue;
    if (placed.some((d) => distToRect(p.x, p.z, d.rect) < 80)) continue;
    if (H(p.x, p.z) < 6) continue;
    lake = { x: p.x, z: p.z, r: 26 };
  }
  if (!lake) throw new Error('no lake site');
  lake.level = H(lake.x, lake.z) - 1.5;
  for (let j = 0; j < GRID_N; j++) for (let i = 0; i < GRID_N; i++) {
    const d = Math.hypot(cellX(i) - lake.x, cellX(j) - lake.z);
    if (d < lake.r + 18) {
      const k = idx(i, j);
      const bowl = lake.level - 2.5 * Math.max(0, 1 - d / lake.r);
      const w = d < lake.r ? 1 : 1 - (d - lake.r) / 18;
      terrain.heights[k] = terrain.heights[k] * (1 - w) + Math.min(terrain.heights[k], bowl) * w;
    }
  }
  const lookoutR = 112;
  const lookout = { x: volcano.x - vdx * lookoutR, z: volcano.z - vdz * lookoutR };

  // --- River from the lake to the sea (carved), avoiding settlements -------------------
  const forbidRects = [...placed.map((d) => expand(d.rect, 25)), expand(beachLotRect, 15), expand(thRect, 15)];
  const river = [];
  {
    let i = toCell(lake.x + (-dx) * 0 + dx * lake.r);
    let j = toCell(lake.z + dz * lake.r);
    const seen = new Set();
    for (let step = 0; step < 400; step++) {
      const x = cellX(i);
      const z = cellX(j);
      river.push({ x, z });
      seen.add(idx(i, j));
      if (terrain.heights[idx(i, j)] < SEA_LEVEL - 0.5) break;
      let best = null;
      for (const [di, dj] of DIRS) {
        const ni = i + di;
        const nj = j + dj;
        if (ni < 1 || nj < 1 || ni >= GRID_N - 1 || nj >= GRID_N - 1 || seen.has(idx(ni, nj))) continue;
        const nx = cellX(ni);
        const nz = cellX(nj);
        if (forbidRects.some((r) => inRect(nx, nz, r))) continue;
        if (Math.hypot(nx - lake.x, nz - lake.z) < lake.r) continue;
        // prefer downhill, nudged toward the sea
        const score = terrain.heights[idx(ni, nj)] - (nx * dx + nz * dz) * 0.02;
        if (!best || score < best.score) best = { ni, nj, score };
      }
      if (!best) break;
      i = best.ni;
      j = best.nj;
    }
    if (river.length < 6 || H(river[river.length - 1].x, river[river.length - 1].z) > SEA_LEVEL) river.length = 0;
  }
  const riverCells = new Set();
  if (river.length) {
    let prevH = lake.level;
    for (const p of river) {
      const i = toCell(p.x);
      const j = toCell(p.z);
      const k = idx(i, j);
      const bed = Math.min(terrain.heights[k] - 1.6, prevH - 0.05);
      terrain.heights[k] = bed;
      prevH = bed;
      riverCells.add(k);
      for (const [di, dj] of DIRS) {
        const k2 = idx(i + di, j + dj);
        terrain.heights[k2] = Math.min(terrain.heights[k2], bed + 1.2);
      }
      p.y = bed + 0.9;
    }
  }
  const isRiverAt = (x, z) => riverCells.has(idx(toCell(x), toCell(z)));

  // --- Pedestrian graph: merge districts, then harbour, beach and trails --------------------
  const g = createGraph();
  const plots = [];
  const places = {};
  const crossings = [];
  for (const d of districts) {
    const dg = d.world.graph;
    for (const id of dg.nodeOrder) {
      g.nodes[id] = dg.nodes[id];
      g.nodes[id].district = d.id;
      g.adj[id] = dg.adj[id];
      g.nodeOrder.push(id);
    }
    for (const id of dg.edgeOrder) {
      g.edges[id] = dg.edges[id];
      g.edges[id].district = d.id;
      g.edgeOrder.push(id);
    }
    for (const p of d.world.plots) {
      p.district = d.id;
      plots.push(p);
    }
    for (const [id, pl] of Object.entries(d.world.places)) places[id] = { ...pl, district: d.id };
    crossings.push(...d.world.crossings);
    d.world.graph = g; // districts render from the shared graph
  }
  const nearestNode = (pt, filter) => {
    let best = null;
    for (const id of g.nodeOrder) {
      const n = g.nodes[id];
      if (filter && !filter(n)) continue;
      const dd = Math.hypot(n.x - pt.x, n.z - pt.z);
      if (!best || dd < best.d) best = { id, d: dd };
    }
    return best?.id;
  };
  const chainNodes = (prefix, pts, kind, label, opts = {}) => {
    // Subdivide a polyline into graph nodes ≤ 30 m apart and connect them.
    const ids = [];
    let n = 0;
    for (let k = 0; k < pts.length; k++) {
      if (k > 0) {
        const a = pts[k - 1];
        const b = pts[k];
        const L = Math.hypot(b.x - a.x, b.z - a.z);
        const parts = Math.max(1, Math.ceil(L / (opts.maxSeg ?? 30)));
        for (let s = 1; s < parts; s++) {
          const id = `${prefix}${n++}`;
          addNode(g, id, a.x + ((b.x - a.x) * s) / parts, a.z + ((b.z - a.z) * s) / parts, kind);
          ids.push(id);
        }
      }
      const id = pts[k].id ?? `${prefix}${n++}`;
      if (!g.nodes[id]) addNode(g, id, pts[k].x, pts[k].z, pts[k].kind ?? kind);
      ids.push(id);
    }
    for (let k = 1; k < ids.length; k++) {
      addEdge(g, `${prefix}e${k}`, ids[k - 1], ids[k], kind, { closable: opts.closable ?? true, label, trail: opts.trail });
    }
    return ids;
  };

  // Harbour: promenade from the city to the quay, then a pier.
  const cityEdgeNode = nearestNode(quay, (n) => n.district === 'city');
  const pierIds = chainNodes('hb:', [
    { id: cityEdgeNode, x: g.nodes[cityEdgeNode].x, z: g.nodes[cityEdgeNode].z },
    { id: 'hb:quay', x: quay.x, z: quay.z, kind: 'plaza' },
    { id: 'hb:pier', x: pierEnd.x, z: pierEnd.z, kind: 'plaza' },
  ], 'promenade', 'Harbour promenade', { maxSeg: 25 });
  for (const id of pierIds) g.nodes[id].district = 'coast';
  g.nodes[cityEdgeNode].district = 'city';
  const harbourPlot = pseudoPlot('harbour', 'harbour', `${names.city} Harbour`, quay, 26, {
    entrance: 'hb:quay', district: 'city',
    spots: [0.2, 0.35, 0.5, 0.65, 0.8].map((t) => {
      const p = toward(quay, pierEnd, t);
      return { x: p.x - dz * 1.4, z: p.z + dx * 1.4 };
    }),
    pier: { a: quay, b: pierEnd },
  });
  plots.push(harbourPlot);
  places.harbour = placeOf(harbourPlot);

  // Beach: lot → path → beach.
  const beachIds = chainNodes('bc:', [
    { id: 'bc:lot', x: beachLot.x, z: beachLot.z, kind: 'door' },
    { id: 'bc:sand', x: beachCenter.x, z: beachCenter.z, kind: 'plaza' },
  ], 'promenade', `${names.beach} beach path`, { maxSeg: 20 });
  for (const id of beachIds) g.nodes[id].district = 'beach';
  const beachSpots = [];
  for (let k = 0; k < 12; k++) {
    const p = toXZ(beachShore - 9 - (k % 3) * 4, beachPerp + (k - 6) * 7);
    beachSpots.push(p);
  }
  const beachPlot = pseudoPlot('beach', 'beach', names.beach, beachCenter, 40, { entrance: 'bc:sand', district: 'beach', spots: beachSpots });
  const beachLotPlot = pseudoPlot('beachlot', 'carpark', `${names.beach} Car Park`, beachLot, 18, { entrance: 'bc:lot', district: 'beach', rect: beachLotRect, lot: true });
  plots.push(beachPlot, beachLotPlot);
  places.beach = placeOf(beachPlot);
  places.beachlot = placeOf(beachLotPlot);

  // Trails: trailhead → lake (avoiding the hazard zone), lake → lookout, trailhead → ridge → lookout.
  const avoidCells = (x, z) => forbidRects.some((r) => inRect(x, z, r));
  const trailCost = (hazardWeight) => (i0, j0, i1, j1) => {
    const x = cellX(i1);
    const z = cellX(j1);
    const h1 = terrain.heights[idx(i1, j1)];
    if (h1 < SEA_LEVEL + 0.3) return Infinity;
    if (Math.hypot(x - lake.x, z - lake.z) < lake.r + 2) return Infinity;
    if (avoidCells(x, z) && !(inRect(x, z, expand(thRect, 15)))) return Infinity;
    const dist = Math.hypot(i1 - i0, j1 - j0) * CELL;
    const s = Math.abs(h1 - terrain.heights[idx(i0, j0)]) / dist;
    if (s > 0.85) return Infinity;
    const vr = Math.hypot(x - volcano.x, z - volcano.z);
    const hz = vr < HAZARD_RADIUS + 20 ? hazardWeight : 1;
    return dist * (1 + s * 6) * hz * (riverCells.has(idx(i1, j1)) ? 4 : 1);
  };
  const toCells = (p) => [toCell(p.x), toCell(p.z)];
  const lakeEdge = (from) => {
    const a = Math.atan2(from.z - lake.z, from.x - lake.x);
    return { x: lake.x + Math.cos(a) * (lake.r + 8), z: lake.z + Math.sin(a) * (lake.r + 8) };
  };
  const lakeStop = lakeEdge(trailhead);
  const p1 = gridPath(toCells(trailhead), toCells(lakeStop), trailCost(40));
  const lakeStop2 = lakeEdge(lookout);
  const p2 = gridPath(toCells(lakeStop2), toCells(lookout), trailCost(1));
  const ridgeStart = { x: trailhead.x + vdx * 30 + vdz * 25, z: trailhead.z + vdz * 30 - vdx * 25 };
  const p3 = gridPath(toCells(ridgeStart), toCells(lookout), trailCost(1));
  if (!p1 || !p2 || !p3) throw new Error('trails failed');
  const walkOk = (a, b) => samples(a, b, 5).every((p) => H(p.x, p.z) > SEA_LEVEL + 0.3 && Math.hypot(p.x - lake.x, p.z - lake.z) > lake.r);
  const trailPts = (cells) => simplify(cells.map(cellToXZ), 6, walkOk);
  const lakeArc = (a, b) => {
    // walk around the lake shore between two shore points
    const a0 = Math.atan2(a.z - lake.z, a.x - lake.x);
    let a1 = Math.atan2(b.z - lake.z, b.x - lake.x);
    let delta = a1 - a0;
    while (delta > Math.PI) delta -= Math.PI * 2;
    while (delta < -Math.PI) delta += Math.PI * 2;
    const pts = [];
    const n = Math.max(2, Math.ceil(Math.abs(delta) / 0.5));
    for (let k = 1; k < n; k++) {
      const ang = a0 + (delta * k) / n;
      pts.push({ x: lake.x + Math.cos(ang) * (lake.r + 8), z: lake.z + Math.sin(ang) * (lake.r + 8) });
    }
    return pts;
  };
  const t1 = trailPts(p1);
  t1[0] = { id: 'tr:head', x: trailhead.x, z: trailhead.z, kind: 'door' };
  t1[t1.length - 1] = { id: 'tr:lake', x: lakeStop.x, z: lakeStop.z, kind: 'plaza' };
  const lakeTrail = chainNodes('tl:', t1, 'trail', `${names.lake} Trail`, { trail: 'lake' });
  const arc = [{ id: 'tr:lake', x: lakeStop.x, z: lakeStop.z }, ...lakeArc(lakeStop, lakeStop2), { id: 'tr:lake2', x: lakeStop2.x, z: lakeStop2.z, kind: 'trail' }];
  const shoreTrail = chainNodes('ts:', arc, 'trail', `${names.lake} shore path`, { trail: 'lake' });
  const t2 = trailPts(p2);
  t2[0] = { id: 'tr:lake2', x: lakeStop2.x, z: lakeStop2.z };
  t2[t2.length - 1] = { id: 'tr:lookout', x: lookout.x, z: lookout.z, kind: 'plaza' };
  const craterTrail = chainNodes('tc:', t2, 'trail', 'Crater Trail', { trail: 'crater' });
  const t3 = trailPts(p3);
  t3.unshift({ id: 'tr:head', x: trailhead.x, z: trailhead.z });
  t3[t3.length - 1] = { id: 'tr:lookout', x: lookout.x, z: lookout.z };
  const ridgeTrail = chainNodes('tg:', t3, 'trail', `${names.hills} Ridge Trail`, { trail: 'ridge' });
  for (const id of [...lakeTrail, ...shoreTrail, ...craterTrail, ...ridgeTrail]) g.nodes[id].district = 'wild';
  const thPlot = pseudoPlot('trailhead', 'carpark', `${names.forest} Trailhead`, trailhead, 16, { entrance: 'tr:head', district: 'wild', rect: thRect, lot: true });
  const lakePlot = pseudoPlot('lake', 'lake', names.lake, lake, lake.r + 8, {
    entrance: 'tr:lake', district: 'wild',
    spots: Array.from({ length: 8 }, (_, k) => {
      const a = Math.atan2(lakeStop.z - lake.z, lakeStop.x - lake.x) + (k - 4) * 0.13;
      return { x: lake.x + Math.cos(a) * (lake.r + 5), z: lake.z + Math.sin(a) * (lake.r + 5) };
    }),
  });
  const lookoutPlot = pseudoPlot('lookout', 'lookout', `${names.volcano} Crater Lookout`, lookout, 10, {
    entrance: 'tr:lookout', district: 'wild',
    spots: Array.from({ length: 6 }, (_, k) => ({ x: lookout.x + Math.cos(k) * 3.5, z: lookout.z + Math.sin(k) * 3.5 })),
  });
  plots.push(thPlot, lakePlot, lookoutPlot);
  places.trailhead = placeOf(thPlot);
  places.lake = placeOf(lakePlot);
  places.lookout = placeOf(lookoutPlot);

  // --- Road graph ------------------------------------------------------------------------
  const roads = createGraph();
  const gateways = {};
  for (const d of districts) {
    const w = d.world;
    const { C, R } = w.grid;
    const blk = (i, j) => w.blocks[j * C + i];
    const vx = (k) => (k === 0 ? w.grid.ox - ROAD / 2 : blk(k - 1, 0).x1 + ROAD / 2);
    const hz = (m) => (m === 0 ? w.grid.oz - ROAD / 2 : blk(0, m - 1).z1 + ROAD / 2);
    const P = w.prefix;
    const streetName = (axis, k) => w.streets.find((s) => s.id === `${axis}${k}`)?.name ?? 'Street';
    gateways[d.id] = [];
    for (let m = 0; m <= R; m++) for (let k = 0; k <= C; k++) {
      const id = `${P}r${k}_${m}`;
      addNode(roads, id, vx(k), hz(m), 'junction', { district: d.id, k, m });
      if (k === 0 || m === 0 || k === C || m === R) gateways[d.id].push(id);
    }
    for (let m = 0; m <= R; m++) for (let k = 0; k < C; k++) {
      const e = addEdge(roads, `${P}rs_h${k}_${m}`, `${P}r${k}_${m}`, `${P}r${k + 1}_${m}`, 'street', { district: d.id, name: streetName('h', m) });
      e.pts = [roads.nodes[e.a], roads.nodes[e.b]].map(({ x, z }) => ({ x, z }));
    }
    for (let k = 0; k <= C; k++) for (let m = 0; m < R; m++) {
      const e = addEdge(roads, `${P}rs_v${k}_${m}`, `${P}r${k}_${m}`, `${P}r${k}_${m + 1}`, 'street', { district: d.id, name: streetName('v', k) });
      e.pts = [roads.nodes[e.a], roads.nodes[e.b]].map(({ x, z }) => ({ x, z }));
    }
    d.roadGrid = { C, R, P };
  }
  addNode(roads, 'lot:beach', beachLot.x, beachLot.z, 'lot', { district: 'beach' });
  addNode(roads, 'lot:trail', trailhead.x, trailhead.z, 'lot', { district: 'wild' });
  gateways.beach = ['lot:beach'];
  gateways.wild = ['lot:trail'];
  const centers = { ...Object.fromEntries(districts.map((d) => [d.id, d.center])), beach: beachLot, wild: trailhead };
  const links = [['city', 'n1'], ['city', 'n2'], ['n1', 'n2'], ['city', 'beach'], ['n1', 'wild'], ['n2', 'beach']];
  const usedGates = new Set();
  const roadForbid = [...placed.map((d) => expand(d.rect, 8)), expand(beachLotRect, 4), expand(thRect, 4)];
  const roadCost = (i0, j0, i1, j1) => {
    const x = cellX(i1);
    const z = cellX(j1);
    const k1 = idx(i1, j1);
    const h1 = terrain.heights[k1];
    const river1 = riverCells.has(k1);
    if (h1 < SEA_LEVEL + 0.6 && !river1) return Infinity;
    if (river1 && h1 < SEA_LEVEL - 0.5) return Infinity; // no bridges out across the river mouth
    if (roadForbid.some((r) => inRect(x, z, r))) return Infinity;
    if (Math.hypot(x - lake.x, z - lake.z) < lake.r + 14) return Infinity;
    if (Math.hypot(x - volcano.x, z - volcano.z) < volcano.r * 0.92) return Infinity;
    const dist = Math.hypot(i1 - i0, j1 - j0) * CELL;
    const s = Math.abs(h1 - terrain.heights[idx(i0, j0)]) / dist;
    if (s > 0.2 && !river1) return Infinity;
    return dist * (1 + s * 12) * (river1 ? 5 : 1);
  };
  const outward = (gid, dist, to) => {
    const n = roads.nodes[gid];
    if (n.kind === 'lot') {
      const l = Math.hypot(to.x - n.x, to.z - n.z) || 1;
      return { x: n.x + ((to.x - n.x) / l) * 34, z: n.z + ((to.z - n.z) / l) * 34 };
    }
    const d = districts.find((x) => x.id === n.district);
    const r = d.rect;
    let ox = 0;
    let oz = 0;
    if (n.k === 0) ox = -1;
    if (n.k === d.roadGrid.C) ox = 1;
    if (n.m === 0) oz = -1;
    if (n.m === d.roadGrid.R) oz = 1;
    const l = Math.hypot(ox, oz) || 1;
    void r;
    return { x: n.x + (ox / l) * dist, z: n.z + (oz / l) * dist };
  };
  const regional = [];
  let rseq = 0;
  for (const [a, b] of links) {
    const pick = (from, to) => {
      const cands = gateways[from].filter((id) => !usedGates.has(id) || roads.nodes[id].kind === 'lot');
      cands.sort((p, q) => {
        const np = roads.nodes[p];
        const nq = roads.nodes[q];
        return Math.hypot(np.x - centers[to].x, np.z - centers[to].z) - Math.hypot(nq.x - centers[to].x, nq.z - centers[to].z);
      });
      return cands[0];
    };
    const ga = pick(a, b);
    const gb = pick(b, a);
    const oa = outward(ga, 30, centers[b]);
    const ob = outward(gb, 30, centers[a]);
    const path = gridPath(toCells(oa), toCells(ob), roadCost, 80000);
    if (!path) {
      if (a === 'n1' && b === 'n2') continue; // optional loop link
      if (b === 'beach' && a === 'n2') continue;
      throw new Error(`no road ${a}-${b}`);
    }
    usedGates.add(ga);
    usedGates.add(gb);
    const roadOk = (p, q) => samples(p, q, 4).every((s) => (H(s.x, s.z) >= SEA_LEVEL + 0.4 || isRiverAt(s.x, s.z)) && !roadForbid.some((r) => inRect(s.x, s.z, r)) && Math.hypot(s.x - lake.x, s.z - lake.z) > lake.r + 6);
    const mid = simplify(path.map(cellToXZ), 7, roadOk);
    mid[0] = oa;
    mid[mid.length - 1] = ob;
    const pts = [{ x: roads.nodes[ga].x, z: roads.nodes[ga].z }, ...mid, { x: roads.nodes[gb].x, z: roads.nodes[gb].z }];
    regional.push({ id: `rd:${rseq++}`, a: ga, b: gb, pts, name: roadName(names, a, b) });
  }
  // Split regional roads where they cross each other so every crossing is a junction.
  let jseq = 0;
  for (let p = 0; p < regional.length; p++) for (let q = p + 1; q < regional.length; q++) {
    const A = regional[p];
    const B = regional[q];
    let found = true;
    while (found) {
      found = false;
      outer: for (let s = 1; s < A.pts.length; s++) for (let u = 1; u < B.pts.length; u++) {
        const hit = segIntersect(A.pts[s - 1], A.pts[s], B.pts[u - 1], B.pts[u]);
        if (!hit || hit.isJ) continue;
        const jid = `rj:${jseq++}`;
        const jp = { x: hit.x, z: hit.z, junction: jid };
        A.pts.splice(s, 0, jp);
        B.pts.splice(u, 0, jp);
        found = true;
        break outer;
      }
    }
  }
  for (const r of regional) {
    // break into graph edges at junction points
    let start = r.a;
    let cur = [r.pts[0]];
    let part = 0;
    for (let k = 1; k < r.pts.length; k++) {
      const p = r.pts[k];
      cur.push({ x: p.x, z: p.z });
      const endId = p.junction ?? (k === r.pts.length - 1 ? r.b : null);
      if (!endId) continue;
      if (!roads.nodes[endId]) addNode(roads, endId, p.x, p.z, 'junction', { district: 'region' });
      const e = addEdge(roads, `${r.id}.${part++}`, start, endId, 'regional', { name: r.name, closable: true, district: 'region' });
      e.pts = cur;
      e.length = polyLength(cur);
      e.label = `${r.name} (regional road)`;
      start = endId;
      cur = [{ x: p.x, z: p.z }];
    }
  }
  for (const id of roads.edgeOrder) {
    const e = roads.edges[id];
    if (!e.pts) e.pts = [roads.nodes[e.a], roads.nodes[e.b]].map(({ x, z }) => ({ x, z }));
    e.length = polyLength(e.pts);
    // bridges: spans over river water
    e.bridges = [];
    for (let k = 1; k < e.pts.length; k++) {
      const ss = samples(e.pts[k - 1], e.pts[k], 3);
      let open = null;
      for (const s of ss) {
        const wet = H(s.x, s.z) < SEA_LEVEL + 0.4 || isRiverAt(s.x, s.z);
        if (wet && !open) open = { x0: s.x, z0: s.z };
        if (!wet && open) {
          e.bridges.push({ ...open, x1: s.x, z1: s.z });
          open = null;
        }
      }
      if (open) e.bridges.push({ ...open, x1: ss.at(-1).x, z1: ss.at(-1).z });
    }
    e.bridge = e.bridges.length > 0;
  }

  // --- Parking ---------------------------------------------------------------------------
  const spots = {};
  const lots = {};
  const homeSpot = {};
  const rankSpot = {};
  for (const d of districts) {
    const w = d.world;
    const P = w.prefix;
    const blocks = Object.fromEntries(w.blocks.map((b) => [b.id, b]));
    for (const p of w.plots) {
      if (!['house', 'hub', 'carpark'].includes(p.kind)) continue;
      const b = blocks[p.blockId];
      const sn = g.nodes[p.sidewalkNode];
      const off = 2.4;
      let kx;
      let kz;
      let rk;
      let rot;
      if (p.face === 'N') [kx, kz, rk, rot] = [sn.x, b.z0 - off, [[b.i, b.j], [b.i + 1, b.j]], 0];
      else if (p.face === 'S') [kx, kz, rk, rot] = [sn.x, b.z1 + off, [[b.i, b.j + 1], [b.i + 1, b.j + 1]], 0];
      else if (p.face === 'W') [kx, kz, rk, rot] = [b.x0 - off, sn.z, [[b.i, b.j], [b.i, b.j + 1]], Math.PI / 2];
      else [kx, kz, rk, rot] = [b.x1 + off, sn.z, [[b.i + 1, b.j], [b.i + 1, b.j + 1]], Math.PI / 2];
      const cand = rk.map(([k, m]) => `${P}r${k}_${m}`);
      cand.sort((u, v) => Math.hypot(roads.nodes[u].x - kx, roads.nodes[u].z - kz) - Math.hypot(roads.nodes[v].x - kx, roads.nodes[v].z - kz));
      if (p.kind === 'carpark') {
        lots[p.id] = [];
        p.building.bays.forEach((bay, k) => {
          const id = `${p.id}:bay${k}`;
          spots[id] = { id, x: bay.x, z: bay.z, rot: bay.rot, roadNode: cand[0], pedNode: p.door, placeId: p.id, entry: { x: kx, z: kz } };
          lots[p.id].push(id);
        });
      } else {
        const id = `${p.id}:kerb`;
        spots[id] = { id, x: kx, z: kz, rot, roadNode: cand[0], pedNode: p.sidewalkNode, placeId: p.id };
        if (p.kind === 'house') homeSpot[p.id] = id;
        else rankSpot[p.id] = id;
      }
    }
  }
  const lotBays = (plotId, center, roadNode, pedNode, n) => {
    lots[plotId] = [];
    for (let k = 0; k < n; k++) {
      const id = `${plotId}:bay${k}`;
      spots[id] = { id, x: center.x - 12 + (k % 8) * 3.4, z: center.z - 5 + Math.floor(k / 8) * 9, rot: Math.PI / 2, roadNode, pedNode, placeId: plotId, entry: center };
      lots[plotId].push(id);
    }
  };
  lotBays('beachlot', beachLot, 'lot:beach', 'bc:lot', 16);
  lotBays('trailhead', trailhead, 'lot:trail', 'tr:head', 16);

  // --- Vegetation & habitats ----------------------------------------------------------------
  const vrng = subRng(seed, 'vegetation', attempt);
  const fh = hashString(`${tseed}|forest`);
  const clearRects = [...placed.map((d) => expand(d.rect, 14)), expand(beachLotRect, 8), expand(thRect, 8)];
  const roadSegs = [];
  for (const id of roads.edgeOrder) {
    const e = roads.edges[id];
    if (e.kind !== 'regional') continue;
    for (let k = 1; k < e.pts.length; k++) roadSegs.push([e.pts[k - 1], e.pts[k]]);
  }
  const trailSegs = [];
  for (const id of g.edgeOrder) {
    const e = g.edges[id];
    if (e.kind === 'trail' || e.kind === 'promenade') trailSegs.push([g.nodes[e.a], g.nodes[e.b]]);
  }
  const nearSeg = (x, z, segs, d) => segs.some(([a, b]) => pointSegDist({ x, z }, a, b) < d);
  const biome = new Uint8Array(GRID_N * GRID_N);
  const BIOME = { sea: 0, beach: 1, grass: 2, forest: 3, volcanic: 4, urban: 5, water: 6, hills: 7, rock: 8 };
  const forestAt = (x, z) => fbm(fh, x / 210, z / 210, 3) > 0.08;
  for (let j = 0; j < GRID_N; j++) for (let i = 0; i < GRID_N; i++) {
    const x = cellX(i);
    const z = cellX(j);
    const k = idx(i, j);
    const h = terrain.heights[k];
    const vr = Math.hypot(x - volcano.x, z - volcano.z);
    let b;
    if (riverCells.has(k) || Math.hypot(x - lake.x, z - lake.z) < lake.r) b = BIOME.water;
    else if (h < SEA_LEVEL) b = BIOME.sea;
    else if (placed.some((d) => inRect(x, z, expand(d.rect, 2)))) b = BIOME.urban;
    else if (h < 2.2) b = BIOME.beach;
    else if (vr < volcano.r * 0.62) b = volcano.dormant ? (vr < volcano.r * 0.3 ? BIOME.rock : BIOME.hills) : BIOME.volcanic;
    else if (vr < volcano.r * 1.05) b = volcano.dormant ? (forestAt(x, z) ? BIOME.forest : BIOME.hills) : BIOME.rock;
    else if (forestAt(x, z) && h < 70) b = BIOME.forest;
    else if (h > 38) b = BIOME.hills;
    else b = BIOME.grass;
    biome[k] = b;
  }
  const trees = [];
  for (let k = 0; k < 9000 && trees.length < 1600; k++) {
    const x = vrng.float(-HALF + 20, HALF - 20);
    const z = vrng.float(-HALF + 20, HALF - 20);
    const b = biome[idx(toCell(x), toCell(z))];
    const dense = b === BIOME.forest;
    if (!(dense || (b === BIOME.grass && vrng.chance(0.06)) || (b === BIOME.hills && vrng.chance(0.03)) || (b === BIOME.rock && vrng.chance(0.08)))) continue;
    if (clearRects.some((r) => inRect(x, z, r))) continue;
    if (nearSeg(x, z, roadSegs, 7) || nearSeg(x, z, trailSegs, 3.5)) continue;
    if (Math.hypot(x - lake.x, z - lake.z) < lake.r + 4) continue;
    if (slopeAt(terrain, x, z) > 0.9) continue;
    trees.push({ x, z, s: vrng.float(0.8, 1.6), v: b === BIOME.rock ? 2 : vrng.chance(0.65) ? 1 : 0 });
  }
  const habitats = { grass: [], forest: [], coast: [] };
  for (let j = 2; j < GRID_N - 2; j += 2) for (let i = 2; i < GRID_N - 2; i += 2) {
    const k = idx(i, j);
    const x = cellX(i);
    const z = cellX(j);
    if (clearRects.some((r) => inRect(x, z, expand(r, 20)))) continue;
    if (nearSeg(x, z, roadSegs, 10)) continue;
    const b = biome[k];
    if (b === BIOME.grass || b === BIOME.hills) habitats.grass.push(k);
    if (b === BIOME.forest) habitats.forest.push(k);
    if (b === BIOME.beach) habitats.coast.push(k);
  }

  // --- Boat route: loop in navigable water starting at the pier --------------------------
  const brng = subRng(seed, 'boats', attempt);
  const navigable = (p) => inRegion(p.x, p.z, 15) && H(p.x, p.z) < -2.2;
  const waterOk = (a, b) => samples(a, b, 6).every(navigable);
  let boatRoute = null;
  const pierTip = toXZ(harbourShore + 78, cityPerp);
  for (let k = 0; k < 40 && !boatRoute; k++) {
    const out = brng.float(110, 190);
    const sweep = brng.float(160, 300) * (brng.chance(0.5) ? 1 : -1);
    const loop = [
      pierTip,
      toXZ(harbourShore + out, cityPerp + sweep * 0.2),
      toXZ(harbourShore + out + 40, cityPerp + sweep * 0.7),
      toXZ(harbourShore + out * 0.7, cityPerp + sweep),
      toXZ(harbourShore + 60, cityPerp + sweep * 0.5),
    ];
    if (loop.every(navigable) && loop.every((p, n) => waterOk(p, loop[(n + 1) % loop.length]))) boatRoute = loop;
  }
  if (!boatRoute) {
    const far = toXZ(harbourShore + 220, cityPerp);
    if (navigable(pierTip) && waterOk(pierTip, far)) boatRoute = [pierTip, far];
    else throw new Error('no boat route');
  }

  // --- Named landmarks for the place browser -----------------------------------------------
  const grassCenter = habitats.grass.length ? cellCenter(habitats.grass[Math.floor(habitats.grass.length / 2)]) : trailhead;
  const forestCenter = habitats.forest.length ? cellCenter(habitats.forest[Math.floor(habitats.forest.length / 3)]) : trailhead;
  const landmarks = [
    { id: 'region', name: 'Whole region', kind: 'region', x: 0, z: 0, zoom: 1500 },
    ...districts.map((d) => ({ id: d.id, name: d.name, kind: d.kind, x: d.center.x, z: d.center.z, zoom: d.kind === 'city' ? 260 : 300, district: d.id })),
    ...byId.city.world.blocks.filter((b) => b.quarter).reduce((acc, b) => {
      const q = acc.find((a) => a.name === b.quarter);
      if (q) q.pts.push(b);
      else acc.push({ name: b.quarter, pts: [b] });
      return acc;
    }, []).map((q, n) => ({ id: `quarter${n}`, name: q.name, kind: 'quarter', x: avg(q.pts.map((b) => (b.x0 + b.x1) / 2)), z: avg(q.pts.map((b) => (b.z0 + b.z1) / 2)), zoom: 150, district: 'city' })),
    { id: 'harbour', name: `${names.city} Harbour`, kind: 'coast', x: (quay.x + pierEnd.x) / 2, z: (quay.z + pierEnd.z) / 2, zoom: 200 },
    { id: 'beach', name: names.beach, kind: 'coast', x: beachCenter.x, z: beachCenter.z, zoom: 220 },
    { id: 'forest', name: names.forest, kind: 'wild', x: forestCenter.x, z: forestCenter.z, zoom: 300 },
    { id: 'hills', name: names.hills, kind: 'wild', x: grassCenter.x, z: grassCenter.z, zoom: 320 },
    { id: 'lake', name: names.lake, kind: 'wild', x: lake.x, z: lake.z, zoom: 200 },
    { id: 'volcano', name: names.volcano, kind: 'volcano', x: volcano.x, z: volcano.z, zoom: 520 },
  ];

  return {
    kind: 'region', version: 2, seed, attempt, style, nameOverride, names, seaAngle, sea: { dx, dz },
    terrain, volcano, hazard: { x: volcano.x, z: volcano.z, r: HAZARD_RADIUS },
    districts, plots, places, graph: g, roads, crossings,
    blocks: districts.flatMap((d) => d.world.blocks),
    props: districts.flatMap((d) => d.world.props),
    lanes: districts.flatMap((d) => d.world.lanes),
    streets: districts.flatMap((d) => d.world.streets),
    lake, river, beach: { center: beachCenter, lot: beachLot, shore: beachShore, perp: beachPerp },
    harbour: { quay, pierEnd },
    trailhead, lookout,
    parking: { spots, lots, homeSpot, rankSpot },
    vegetation: { trees }, biome, BIOME, habitats,
    boatRoute,
    landmarks,
  };
}

function avg(a) {
  return a.reduce((s, v) => s + v, 0) / a.length;
}

function cellCenter(k) {
  const i = k % GRID_N;
  return { x: cellX(i), z: cellX((k - i) / GRID_N) };
}

function roadName(names, a, b) {
  const label = (id) => ({ city: names.city, n1: names.suburbs[0], n2: names.suburbs[1], beach: names.beach, wild: names.forest }[id]);
  if (b === 'wild') return `${names.forest} Road`;
  if (b === 'beach') return `${names.beach} Road`;
  return `${label(a)}–${label(b)} Road`;
}

function pseudoPlot(id, kind, name, c, r, extra = {}) {
  const rect = extra.rect ?? { x0: c.x - r, x1: c.x + r, z0: c.z - r, z1: c.z + r };
  return { id, kind, name, address: name, rect, face: 'N', door: extra.entrance, entrance: extra.entrance, center: { x: c.x, z: c.z }, regional: true, ...extra };
}

function placeOf(p) {
  return { id: p.id, plotId: p.id, kind: p.kind, entrance: p.entrance, address: p.address, name: p.name, spots: p.spots, district: p.district };
}

// ---------------------------------------------------------------------------------------
// Validation

export function validateRegion(w) {
  const issues = [];
  const H = (x, z) => heightAt(w.terrain, x, z);
  // every required kind of place
  const kinds = new Set(w.plots.map((p) => p.kind));
  for (const k of ['house', 'school', 'park', 'shop', 'office', 'civic', 'hub', 'beach', 'harbour', 'lake', 'lookout', 'carpark']) {
    if (!kinds.has(k)) issues.push(`Missing ${k}`);
  }
  if (!w.districts.some((d) => d.kind === 'city')) issues.push('No city centre');
  if (w.districts.filter((d) => d.kind === 'suburb').length < 2) issues.push('Fewer than two neighbourhoods');
  // buildings on suitable land: each district plot sits on its plateau, above sea level
  for (const d of w.districts) {
    for (const p of d.world.plots) {
      const cx = (p.rect.x0 + p.rect.x1) / 2;
      const cz = (p.rect.z0 + p.rect.z1) / 2;
      const h = H(cx, cz);
      if (h < 1 || Math.abs(h - d.baseY) > 0.6) issues.push(`Plot ${p.id} is not on flat land`);
    }
  }
  // the volcano is elevated with a crater
  const peakRing = H(w.volcano.x + w.volcano.crater, w.volcano.z);
  if (peakRing < 90) issues.push('Volcano is not elevated');
  if (H(w.volcano.x, w.volcano.z) > peakRing - 5) issues.push('Volcano has no crater');
  // sea exists
  if (!w.biome.some((b) => b === w.BIOME.sea)) issues.push('No sea');
  // road network connected; roads never on open sea; bridges have land at both ends
  const roadComp = component(w.roads, w.roads.nodeOrder[0]);
  if (roadComp.size !== w.roads.nodeOrder.length) issues.push('Road network is disconnected');
  for (const id of w.roads.edgeOrder) {
    const e = w.roads.edges[id];
    if (e.kind !== 'regional') continue;
    for (let k = 1; k < e.pts.length; k++) {
      for (const s of samples(e.pts[k - 1], e.pts[k], 5)) {
        const wet = H(s.x, s.z) < SEA_LEVEL;
        if (wet && !e.bridges.some((b) => pointSegDist(s, { x: b.x0, z: b.z0 }, { x: b.x1, z: b.z1 }) < 6)) issues.push(`Road ${id} runs through water`);
      }
    }
    for (const b of e.bridges) {
      if (Math.hypot(b.x1 - b.x0, b.z1 - b.z0) > 90) issues.push(`Bridge on ${id} is too long`);
    }
    for (const p of [e.pts[0], e.pts[e.pts.length - 1]]) if (H(p.x, p.z) < 0.3) issues.push(`Road ${id} ends in water`);
  }
  // each walking network (district/coast/wild) is internally connected
  const comps = {};
  for (const id of w.graph.nodeOrder) {
    const d = w.graph.nodes[id].district;
    (comps[d] ??= []).push(id);
  }
  const c = component(w.graph, comps.city[0]);
  for (const id of [...comps.city, ...(comps.coast ?? [])]) if (!c.has(id)) issues.push(`City/harbour node ${id} disconnected`);
  for (const key of ['n1', 'n2', 'beach', 'wild']) {
    if (!comps[key]) {
      issues.push(`No walking network for ${key}`);
      continue;
    }
    const cc = component(w.graph, comps[key][0]);
    if (comps[key].some((id) => !cc.has(id))) issues.push(`Walking network ${key} disconnected`);
  }
  // every parking spot reaches the road network and its walking network
  for (const s of Object.values(w.parking.spots)) {
    if (!w.roads.nodes[s.roadNode]) issues.push(`Spot ${s.id} has no road`);
    if (!w.graph.nodes[s.pedNode]) issues.push(`Spot ${s.id} has no footpath`);
  }
  // trails stay on land
  for (const id of w.graph.edgeOrder) {
    const e = w.graph.edges[id];
    if (e.kind !== 'trail') continue;
    const a = w.graph.nodes[e.a];
    const b = w.graph.nodes[e.b];
    for (const s of samples(a, b, 6)) if (H(s.x, s.z) < SEA_LEVEL) issues.push(`Trail ${id} enters water`);
  }
  // the lookout is inside the hazard zone and the lake outside it (so eruptions reroute)
  if (Math.hypot(w.lookout.x - w.volcano.x, w.lookout.z - w.volcano.z) > HAZARD_RADIUS) issues.push('Lookout outside hazard zone');
  if (Math.hypot(w.lake.x - w.volcano.x, w.lake.z - w.volcano.z) < HAZARD_RADIUS + 30) issues.push('Lake inside hazard zone');
  // boat route in navigable water
  for (let k = 0; k < w.boatRoute.length; k++) {
    const a = w.boatRoute[k];
    const b = w.boatRoute[(k + 1) % w.boatRoute.length];
    for (const s of samples(a, b, 8)) if (H(s.x, s.z) > -1.5) issues.push('Boat route leaves navigable water');
  }
  return [...new Set(issues)].slice(0, 30);
}
