// Planet-scale generation: the base terrain function, then everything derived from it once per
// seed — climate, volcanoes, rivers, settlement sites and the road corridors between them.
// Plain JS, used unchanged by the browser and by scripts/generate-world.mjs.
import { hashString, subRng } from '../engine/rng.js';
import { fbm3 } from '../engine/planet.js';
import { W, R, CHUNK, toVec, toLatLon, dx, wrapX, GENERATOR_VERSION } from './chart.js';
import { buildRail, railToJSON, railSummary } from './rail.js';

export const G = 512; // coarse grid cells across the world
export const GC = W / G; // 768 m per coarse cell
const v = {};
const smooth = (t) => {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
};

/** Continental value: > 0 is land. */
export function continent(h, p) {
  return fbm3(h, p.x * 1.6 + 11, p.y * 1.6 + 5, p.z * 1.6 + 3, 5) * 1.25 + 0.3 * fbm3(h + 71, p.x * 4.5, p.y * 4.5, p.z * 4.5, 3) - 0.05;
}

/**
 * Base elevation in metres at a chart point, before rivers, roads and settlements.
 * `detail` false skips the two finest octave groups (used for the coarse grid and far tiles' maths).
 */
export function baseElevation(h, x, z, out = null) {
  toVec(x, z, v);
  const c = continent(h, v);
  const px = v.x * R;
  const py = v.y * R;
  const pz = v.z * R;
  let e;
  if (c >= 0) {
    const inland = smooth(c / 0.09);
    const ridge = 1 - Math.abs(fbm3(h + 5, v.x * 3.3, v.y * 3.3, v.z * 3.3, 4));
    const range = ridge * ridge * ridge * smooth((c - 0.07) / 0.3);
    const hills = fbm3(h + 9, px / 2100, py / 2100, pz / 2100, 4) * 46 + fbm3(h + 11, px / 310, py / 310, pz / 310, 3) * 7;
    e = 1.2 + c * 190 + range * 520 + hills * inland;
    if (e < 0.6) e = 0.6 + (e - 0.6) * 0.15; // keep the coastal plain above the tide
  } else {
    e = -1.5 + c * 1100 + fbm3(h + 11, px / 310, py / 310, pz / 310, 2) * 2 * smooth(-c / 0.05);
    if (e < -240) e = -240;
  }
  // polar caps: beyond ~78° everything is under an ice sheet, sea included
  const alat = Math.abs(v.lat);
  if (alat > 74) {
    const ice = 6 + fbm3(h + 21, px / 900, py / 900, pz / 900, 3) * 5;
    e += (Math.max(e, ice) - e) * smooth((alat - 74) / 4);
  }
  if (out) {
    out.c = c;
    out.lat = v.lat;
    out.moist = fbm3(h + 33, v.x * 3.4, v.y * 3.4, v.z * 3.4, 3) + fbm3(h + 35, px / 700, py / 700, pz / 700, 2) * 0.25;
  }
  return e;
}

export const BIOME = { ocean: 0, beach: 1, grass: 2, forest: 3, volcanic: 4, urban: 5, water: 6, heath: 7, rock: 8, desert: 9, tundra: 10, snow: 11, ice: 12, farmland: 13 };
export const BIOME_NAMES = Object.fromEntries(Object.entries(BIOME).map(([k, n]) => [n, k]));

/** Biome from elevation, latitude and moisture. */
export function biomeOf(e, lat, moist) {
  const a = Math.abs(lat);
  if (a > 76) return BIOME.ice;
  if (e <= 0) return BIOME.ocean;
  if (e < 2.4) return a > 66 ? BIOME.tundra : BIOME.beach;
  if (e > 560 - a * 4.2) return BIOME.snow;
  if (e > 400 - a * 3) return BIOME.rock;
  if (a > 62) return BIOME.tundra;
  if (a < 30 && moist < -0.1) return BIOME.desert;
  if (moist > 0.07) return BIOME.forest;
  if (e > 150 || moist < -0.22) return BIOME.heath;
  return BIOME.grass;
}

export function climateOf(lat, moist) {
  const a = Math.abs(lat);
  if (a > 66) return 'polar';
  if (a > 50) return 'boreal';
  if (a < 30) return moist < -0.1 ? 'arid' : 'tropical';
  return 'temperate';
}

// ------------------------------------------------------------------------------------------

class Heap {
  constructor() {
    this.a = [];
  }
  push(f, v2) {
    const a = this.a;
    a.push([f, v2]);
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
    return top;
  }
}

const N8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
const gi = (i) => ((i % G) + G) % G;
const gk = (i, j) => j * G + gi(i);
const cellX = (i) => (gi(i) + 0.5) * GC;
const cellZ = (j) => -W / 2 + (j + 0.5) * GC;

const A = ['Bar', 'Cal', 'Dun', 'El', 'Fen', 'Gar', 'Hal', 'Is', 'Kes', 'Lor', 'Mar', 'Nor', 'Os', 'Pen', 'Quil', 'Ros', 'Sel', 'Tor', 'Ul', 'Ves', 'Wren', 'Yar', 'Ash', 'Brin', 'Cor', 'Eld'];
const B = ['a', 'e', 'o', 'i', 'ow', 'en', 'ar', 'in', 'el', ''];
const C_COAST = ['mouth', 'haven', 'port', 'quay', 'strand', 'wick'];
const C_LAND = ['ford', 'by', 'ton', 'stead', 'mere', 'holm', 'cross', 'dale', 'field', 'bridge'];
const C_HIGH = ['fell', 'crag', 'tor', 'ridge'];

function makeName(rng, used, kind) {
  for (let n = 0; n < 60; n++) {
    const tail = kind === 'coast' ? rng.pick(C_COAST) : kind === 'high' ? rng.pick(C_HIGH) : rng.pick(C_LAND);
    const name = `${rng.pick(A)}${rng.pick(B)}${tail}`.replace(/(.)\1\1/g, '$1$1');
    if (!used.has(name)) {
      used.add(name);
      return name;
    }
  }
  const name = `${rng.pick(A)}${used.size}`;
  used.add(name);
  return name;
}

function chaikin(pts, passes = 2) {
  let p = pts;
  for (let n = 0; n < passes; n++) {
    const q = [p[0]];
    for (let k = 0; k < p.length - 1; k++) {
      const a = p[k];
      const b = p[k + 1];
      const ddx = dx(a.x, b.x);
      q.push({ x: a.x + ddx * 0.25, z: a.z + (b.z - a.z) * 0.25 }, { x: a.x + ddx * 0.75, z: a.z + (b.z - a.z) * 0.75 });
    }
    q.push(p[p.length - 1]);
    p = q;
  }
  return p;
}

/** Resample a polyline (unwrapped x relative to its first point) at a fixed spacing. */
function resample(pts, step) {
  const out = [{ x: pts[0].x, z: pts[0].z }];
  let carry = 0;
  for (let k = 1; k < pts.length; k++) {
    const a = pts[k - 1];
    const b = pts[k];
    const ddx = dx(a.x, b.x);
    const L = Math.hypot(ddx, b.z - a.z);
    let s = step - carry;
    while (s < L) {
      out.push({ x: a.x + (ddx * s) / L, z: a.z + ((b.z - a.z) * s) / L });
      s += step;
    }
    carry = L - (s - step);
  }
  const last = pts[pts.length - 1];
  const prev = out[out.length - 1];
  if (Math.hypot(dx(prev.x, last.x), last.z - prev.z) < step * 0.4 && out.length > 1) out.pop();
  out.push({ x: last.x, z: last.z });
  return out;
}

/**
 * Build the planet manifest for a seed: everything global, nothing local.
 * { version, seed, hash, scale, coarse: { elev Float32, biome Uint8, land Int32 }, volcanoes, rivers, settlements, roads, rail }
 * `rail` is the one passenger line (see rail.js for its shape) or null when the seed has none.
 */
export function buildManifest(seedLike = 'uniseed-prime') {
  const seed = String(seedLike ?? '').trim() || 'uniseed-prime';
  const h = hashString(`${seed}|world`);
  const rng = subRng(seed, 'world');
  const elev = new Float32Array(G * G);
  const moist = new Float32Array(G * G);
  const biome = new Uint8Array(G * G);
  const o = {};
  for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
    const k = j * G + i;
    elev[k] = baseElevation(h, cellX(i), cellZ(j), o);
    moist[k] = o.moist;
    biome[k] = biomeOf(elev[k], o.lat, o.moist);
  }
  const latOf = (j) => toLatLon(0, cellZ(j)).lat;

  // --- landmasses (flood fill, wrapping east–west)
  const land = new Int32Array(G * G).fill(-1);
  const masses = [];
  for (let k0 = 0; k0 < G * G; k0++) {
    if (elev[k0] <= 0.5 || land[k0] !== -1) continue;
    const id = masses.length;
    let size = 0;
    const stack = [k0];
    land[k0] = id;
    while (stack.length) {
      const k = stack.pop();
      size++;
      const i = k % G;
      const j = (k - i) / G;
      for (const [di, dj] of N8) {
        const nj = j + dj;
        if (nj < 0 || nj >= G) continue;
        const nk = gk(i + di, nj);
        if (elev[nk] > 0.5 && land[nk] === -1) {
          land[nk] = id;
          stack.push(nk);
        }
      }
    }
    masses.push(size);
  }

  // --- volcanoes: a few cones on mid-latitude land
  const volcanoes = [];
  const vnames = ['Mount Cinder', 'Ashcrown Peak', 'Mount Kael', 'Scoria Dome', 'Emberhorn', 'Mount Vey'];
  for (let n = 0; n < 4000 && volcanoes.length < 5; n++) {
    const i = rng.int(0, G - 1);
    const j = rng.int(Math.floor(G * 0.2), Math.floor(G * 0.8));
    const k = gk(i, j);
    if (elev[k] < 25 || elev[k] > 200 || masses[land[k]] < 400) continue;
    const x = cellX(i);
    const z = cellZ(j);
    if (volcanoes.some((q) => Math.hypot(dx(q.x, x), q.z - z) < 30000)) continue;
    volcanoes.push({ id: `v${volcanoes.length}`, name: vnames[volcanoes.length], x, z, r: 1100, peak: 330, crater: 170, craterDepth: 70, base: elev[k] });
  }

  // --- rivers: from wet uplands downhill to the sea on the coarse grid
  const rivers = [];
  const riverAt = new Int32Array(G * G).fill(-1);
  const sources = [];
  for (let n = 0; n < 9000 && sources.length < 46; n++) {
    const i = rng.int(0, G - 1);
    const j = rng.int(Math.floor(G * 0.12), Math.floor(G * 0.88));
    const k = gk(i, j);
    if (elev[k] < 110 || elev[k] > 380 || moist[k] < -0.05 || masses[land[k]] < 300) continue;
    if (sources.some((s) => Math.hypot(dx(cellX(s[0]), cellX(i)), cellZ(s[1]) - cellZ(j)) < 9000)) continue;
    sources.push([i, j]);
  }
  for (const [si, sj] of sources) {
    let i = si;
    let j = sj;
    const cells = [];
    const seen = new Set();
    let joined = false;
    for (let step = 0; step < 500; step++) {
      const k = gk(i, j);
      cells.push([gi(i), j]);
      seen.add(k);
      if (elev[k] <= 0) break;
      if (riverAt[k] !== -1 && step > 0) {
        joined = true;
        break;
      }
      let best = null;
      for (const [di, dj] of N8) {
        const nj = j + dj;
        if (nj < 1 || nj >= G - 1) continue;
        const nk = gk(i + di, nj);
        if (seen.has(nk)) continue;
        const score = elev[nk] + (di && dj ? 0.4 : 0);
        if (!best || score < best.score) best = { i: i + di, j: nj, score };
      }
      if (!best) break;
      i = best.i;
      j = best.j;
    }
    const end = cells[cells.length - 1];
    if (cells.length < 6 || (!joined && elev[gk(end[0], end[1])] > 0)) continue;
    const id = rivers.length;
    for (const [ci, cj] of cells) if (riverAt[gk(ci, cj)] === -1) riverAt[gk(ci, cj)] = id;
    // water surface never rises downstream
    let level = Infinity;
    const raw = cells.map(([ci, cj]) => {
      level = Math.min(level, Math.max(0, elev[gk(ci, cj)] - 1.5));
      return { x: cellX(ci), z: cellZ(cj), y: level };
    });
    const line = chaikin(raw, 1).map((p2, n, arr) => ({ x: wrapX(p2.x), z: p2.z, y: raw[Math.min(raw.length - 1, Math.round((n / (arr.length - 1)) * (raw.length - 1)))].y }));
    let y = Infinity;
    for (const p2 of line) {
      y = Math.min(y, p2.y);
      p2.y = Math.round(y * 10) / 10;
      p2.x = Math.round(p2.x);
      p2.z = Math.round(p2.z);
    }
    rivers.push({ id: `rv${id}`, name: `River ${makeName(subRng(seed, 'river', id), new Set(), 'land').replace(/(ford|bridge|ton|by|stead|field|cross)$/, '')}`, width: Math.min(26, 9 + cells.length * 0.25), pts: line });
  }

  // --- settlements: where geography supports them
  const used = new Set();
  const cands = [];
  for (let j = Math.floor(G * 0.14); j < G * 0.86; j++) for (let i = 0; i < G; i++) {
    const k = j * G + i;
    const e = elev[k];
    if (e < 3 || e > 120 || masses[land[k]] < 60 || riverAt[k] !== -1 || Math.abs(latOf(j)) > 64) continue;
    if (biome[k] === BIOME.snow || biome[k] === BIOME.rock || biome[k] === BIOME.ice) continue;
    let rough = 0;
    let sea = 9;
    let river = 9;
    for (let dj = -3; dj <= 3; dj++) for (let di = -3; di <= 3; di++) {
      const nk = gk(i + di, j + dj);
      const d = Math.max(Math.abs(di), Math.abs(dj));
      if (d <= 1) rough = Math.max(rough, Math.abs(elev[nk] - e));
      if (elev[nk] <= 0) sea = Math.min(sea, d);
      if (riverAt[nk] !== -1) river = Math.min(river, d);
    }
    if (rough > 34 || sea < 1) continue;
    const noise = (hashString(`${seed}|site|${k}`) % 1000) / 1000;
    const score = (sea <= 3 ? 2.2 - sea * 0.3 : 0) + (river <= 2 ? 1.2 : 0) + (1 - rough / 34) + noise * 1.6 - (biome[k] === BIOME.desert || biome[k] === BIOME.tundra ? 1.4 : 0) - e / 200;
    cands.push({ i, j, k, score, sea, river, e });
  }
  cands.sort((a, b) => b.score - a.score || a.k - b.k);
  const settlements = [];
  const KINDS = [['city', 6, 18000, 520], ['town', 18, 9500, 330], ['village', 30, 6000, 200]];
  for (const [kind, count, spacing, radius] of KINDS) {
    let made = 0;
    for (const c of cands) {
      if (made >= count) break;
      const x = cellX(c.i);
      const z = cellZ(c.j);
      if (settlements.some((s) => Math.hypot(dx(s.x, x), s.z - z) < (s.kind === 'village' && kind === 'village' ? spacing : Math.max(spacing, 7000)))) continue;
      if (volcanoes.some((q) => Math.hypot(dx(q.x, x), q.z - z) < q.r + radius + 600)) continue;
      const id = `s${settlements.length}`;
      const coastal = c.sea <= 3;
      const g = toLatLon(x, z);
      settlements.push({
        id, kind, name: makeName(subRng(seed, 'name', id), used, coastal ? 'coast' : c.e > 70 ? 'high' : 'land'), x, z, lat: Math.round(g.lat * 1000) / 1000, lon: Math.round(g.lon * 1000) / 1000,
        elev: Math.round(Math.max(3, c.e) * 10) / 10, radius, coastal, river: c.river <= 2, land: land[c.k], climate: climateOf(g.lat, moist[c.k]), biome: BIOME_NAMES[biome[c.k]],
      });
      made++;
    }
  }
  // remote places with little human activity: lighthouses, huts and stations far from everything
  const REMOTE = [['lighthouse', (c) => c.sea <= 1], ['hut', (c) => c.e > 80], ['station', (c) => Math.abs(latOf(c.j)) > 60]];
  for (let n = 0; n < 16; n++) {
    const [kind, ok] = REMOTE[n % 3];
    const rr = subRng(seed, 'remote', n);
    for (let t = 0; t < 400; t++) {
      const c = cands[rr.int(0, cands.length - 1)];
      if (!ok(c)) continue;
      const x = cellX(c.i);
      const z = cellZ(c.j);
      if (settlements.some((s) => Math.hypot(dx(s.x, x), s.z - z) < 7000)) continue;
      const id = `s${settlements.length}`;
      const g = toLatLon(x, z);
      const base = makeName(subRng(seed, 'name', id), used, kind === 'lighthouse' ? 'coast' : 'high');
      settlements.push({
        id, kind, name: kind === 'lighthouse' ? `${base} Light` : kind === 'hut' ? `${base} Hut` : `${base} Station`, x, z, lat: Math.round(g.lat * 1000) / 1000, lon: Math.round(g.lon * 1000) / 1000,
        elev: Math.round(Math.max(3, c.e) * 10) / 10, radius: 60, coastal: c.sea <= 3, river: false, land: land[c.k], climate: climateOf(g.lat, moist[c.k]), biome: BIOME_NAMES[biome[c.k]], remote: true,
      });
      break;
    }
  }

  // --- road corridors: each settlement to its nearest neighbours on the same landmass
  const roads = [];
  const linked = new Set();
  const towns = settlements.filter((s) => !s.remote);
  const cellOf = (s) => [Math.floor(wrapX(s.x) / GC), Math.floor((s.z + W / 2) / GC)];
  const route = (a, b) => {
    const [ai, aj] = cellOf(a);
    const [bi, bj] = cellOf(b);
    const span = Math.max(Math.abs(dx(a.x, b.x)), Math.abs(b.z - a.z)) / GC + 14;
    const gs = new Map();
    const came = new Map();
    const heap = new Heap();
    const start = gk(ai, aj);
    const goal = gk(bi, bj);
    gs.set(start, 0);
    heap.push(0, start);
    let n = 0;
    while (heap.a.length && n++ < 60000) {
      const [, k] = heap.pop();
      if (k === goal) break;
      const i = k % G;
      const j = (k - i) / G;
      const g0 = gs.get(k);
      for (const [di, dj] of N8) {
        const nj = j + dj;
        if (nj < 2 || nj >= G - 2) continue;
        const ni = gi(i + di);
        const nk = nj * G + ni;
        if (elev[nk] <= 1) continue;
        if (Math.abs(dx(cellX(ai), cellX(ni))) / GC > span || Math.abs(nj - aj) > span) continue;
        const step = (di && dj ? 1.414 : 1) * GC;
        const slope = Math.abs(elev[nk] - elev[k]) / step;
        if (slope > 0.16) continue;
        const cost = g0 + step * (1 + slope * 22 + (riverAt[nk] !== -1 ? 1.5 : 0) + (elev[nk] > 220 ? 1 : 0));
        if (cost < (gs.get(nk) ?? Infinity)) {
          gs.set(nk, cost);
          came.set(nk, k);
          heap.push(cost + Math.hypot(dx(cellX(ni), cellX(bi)), cellZ(nj) - cellZ(bj)), nk);
        }
      }
    }
    if (!gs.has(goal)) return null;
    const cells = [];
    for (let k = goal; k !== undefined; k = came.get(k)) cells.push(k);
    return cells.reverse();
  };
  for (const a of towns) {
    const near = towns.filter((b) => b !== a && b.land === a.land).map((b) => ({ b, d: Math.hypot(dx(a.x, b.x), b.z - a.z) })).filter((q) => q.d < 42000).sort((p, q) => p.d - q.d || (p.b.id < q.b.id ? -1 : 1)).slice(0, a.kind === 'village' ? 2 : 3);
    for (const { b } of near) {
      const key = [a.id, b.id].sort().join('|');
      if (linked.has(key)) continue;
      linked.add(key);
      const cells = route(a, b);
      if (!cells) continue;
      const mid = cells.slice(1, -1).filter((_, n) => n % 3 === 1).map((k) => ({ x: cellX(k % G), z: cellZ((k - (k % G)) / G) }));
      let line = resample(chaikin([{ x: a.x, z: a.z }, ...mid, { x: b.x, z: b.z }], 2), 96);
      // never let smoothing drag the road into the sea: fall back to the raw cell path if it does
      if (line.some((p2) => baseElevation(h, p2.x, p2.z) < 0.4)) line = resample([{ x: a.x, z: a.z }, ...cells.slice(1, -1).map((k) => ({ x: cellX(k % G), z: cellZ((k - (k % G)) / G) })), { x: b.x, z: b.z }], 96);
      const ys = line.map((p2) => Math.max(2, baseElevation(h, p2.x, p2.z)));
      ys[0] = a.elev;
      ys[ys.length - 1] = b.elev;
      for (let pass = 0; pass < 3; pass++) for (let n = 1; n < ys.length - 1; n++) ys[n] = (ys[n - 1] + ys[n] * 2 + ys[n + 1]) / 4;
      let length = 0;
      const pts = line.map((p2, n) => {
        if (n) length += Math.hypot(dx(line[n - 1].x, p2.x), p2.z - line[n - 1].z);
        return { x: Math.round(wrapX(p2.x) * 10) / 10, z: Math.round(p2.z * 10) / 10, y: Math.round(ys[n] * 10) / 10 };
      });
      roads.push({ id: `rd${roads.length}`, a: a.id, b: b.id, name: `${a.name}–${b.name} Road`, length: Math.round(length), pts });
    }
  }
  for (const s of settlements) s.roads = roads.filter((r) => r.a === s.id || r.b === s.id).map((r) => r.id);

  const m = {
    format: 'uniseed-planet', version: 1, generator: GENERATOR_VERSION, seed, hash: h,
    scale: { circumference: W, radius: Math.round(R * 10) / 10, chunk: CHUNK, chunksAcross: W / CHUNK, cell: CHUNK / 32, coarseCell: GC, projection: 'mercator', metresPerUnit: 1 },
    coarse: { size: G, elev, biome, land, moist },
    volcanoes, rivers, settlements, roads, rail: null,
  };
  // the passenger railway is laid last, over the finished geography: nothing above depends on it
  m.rail = buildRail(m);
  return m;
}

/** JSON-safe manifest (the coarse grid is quantised and base64-encoded at quarter resolution). */
export function manifestToJSON(m) {
  const q = 2;
  const n = G / q;
  const e = new Int16Array(n * n);
  const b = new Uint8Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    e[j * n + i] = Math.round(m.coarse.elev[j * q * G + i * q]);
    b[j * n + i] = m.coarse.biome[j * q * G + i * q];
  }
  const b64 = (bytes) => {
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
  };
  const landCells = m.coarse.elev.reduce((s, x) => s + (x > 0 ? 1 : 0), 0);
  return {
    format: m.format, version: m.version, generator: m.generator, seed: m.seed, scale: m.scale,
    summary: { landShare: Math.round((landCells / (G * G)) * 1000) / 1000, settlements: m.settlements.length, roads: m.roads.length, roadKm: Math.round(m.roads.reduce((s, r) => s + r.length, 0) / 100) / 10, rivers: m.rivers.length, volcanoes: m.volcanoes.length, rail: railSummary(m.rail ?? null) },
    geography: { grid: n, cellMetres: GC * q, elevation: { encoding: 'int16-le-base64-metres', data: b64(new Uint8Array(e.buffer)) }, biome: { encoding: 'uint8-base64', legend: BIOME_NAMES, data: b64(b) } },
    volcanoes: m.volcanoes, rivers: m.rivers, settlements: m.settlements, roads: m.roads, rail: railToJSON(m.rail ?? null),
  };
}
