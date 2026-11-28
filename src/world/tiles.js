// Streaming: which terrain tiles to show for a viewpoint, what is inside a finest-level chunk,
// and a bounded cache. No rendering here — the scene turns this data into meshes, and Node tests
// drive the same code to check edges, shared features and memory bounds.
import { W, CHUNK, CELLS, LEVEL, tileSize, tileId, dx, wrapX } from './chart.js';
import { BIOME } from './manifest.js';
import { nearSeg } from './world.js';
import { hashString } from '../engine/rng.js';
import { railPieces, PLATFORM_FLAT } from './rail.js';

export const ROOT_LEVEL = 3;
export const N = CELLS + 1;

/** Heights and biomes on a tile's 33 × 33 vertex grid. Edge vertices are shared exactly with neighbours. */
export function buildTile(world, level, i, j) {
  const size = tileSize(level);
  const n = 1 << level;
  const ii = ((i % n) + n) % n;
  const x0 = ii * size;
  const z0 = -W / 2 + j * size;
  const step = size / CELLS;
  const heights = new Float32Array(N * N);
  const biome = new Uint8Array(N * N);
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
    // world coordinates are built from integer vertex indices, so the same vertex gets the same floats in both tiles
    const gx = (ii * CELLS + c) % (n * CELLS);
    const s = world.sample(gx * step, -W / 2 + (j * CELLS + r) * step);
    heights[r * N + c] = s.elevation;
    biome[r * N + c] = s.biome;
  }
  return { id: tileId(level, ii, j), level, i: ii, j, x0, z0, size, step, heights, biome };
}

function clip(pts, x0, z0, size, pad) {
  // pieces of a polyline that pass through (or near) a square; x is unwrapped relative to the square
  const out = [];
  let cur = null;
  const cx = x0 + size / 2;
  const inside = (p) => Math.abs(dx(cx, p.x)) <= size / 2 + pad && p.z >= z0 - pad && p.z <= z0 + size + pad;
  for (let k = 0; k < pts.length; k++) {
    const p = pts[k];
    const here = inside(p) || (k > 0 && inside(pts[k - 1])) || (k < pts.length - 1 && inside(pts[k + 1]));
    if (here) {
      if (!cur) out.push((cur = { from: k, pts: [] }));
      cur.pts.push({ x: cx + dx(cx, p.x), z: p.z, y: p.y });
    } else cur = null;
  }
  return out;
}

/**
 * Everything that lives in one finest-level chunk: road, river, street and trail pieces (with the
 * ids of the features they belong to, so neighbours can be matched), buildings, piers and trees,
 * plus the railway: `rails` (cut exactly at the chunk's edges), `stations` and `crossings` (each
 * owned by the one chunk that holds its point) — see rail.js for the shapes.
 */
export function chunkContent(world, sim, i, j) {
  const x0 = (((i % (1 << LEVEL)) + (1 << LEVEL)) % (1 << LEVEL)) * CHUNK;
  const z0 = -W / 2 + j * CHUNK;
  const cx = x0 + CHUNK / 2;
  const cz = z0 + CHUNK / 2;
  const out = { id: tileId(LEVEL, i, j), x0, z0, roads: [], rivers: [], streets: [], trails: [], lots: [], piers: [], trees: [], rails: railPieces(world, i, j), stations: [], crossings: [] };
  const owns = (p) => {
    const ox = dx(cx, p.x);
    return ox >= -CHUNK / 2 && ox < CHUNK / 2 && p.z - cz >= -CHUNK / 2 && p.z - cz < CHUNK / 2;
  };
  const platforms = []; // stations close enough to keep trees off their platforms
  if (world.rail) {
    for (const st of world.rail.stations) {
      if (Math.abs(dx(cx, st.x)) < CHUNK && Math.abs(st.z - cz) < CHUNK) platforms.push({ a: { x: cx + dx(cx, st.x) - Math.sin(st.heading) * st.length / 2, z: st.z - Math.cos(st.heading) * st.length / 2 }, b: { x: cx + dx(cx, st.x) + Math.sin(st.heading) * st.length / 2, z: st.z + Math.cos(st.heading) * st.length / 2 } });
      if (owns(st)) out.stations.push({ ...st, x: cx + dx(cx, st.x), platform: { ...st.platform, x: cx + dx(cx, st.platform.x) }, entrance: { ...st.entrance, x: cx + dx(cx, st.entrance.x) } });
    }
    for (const c of world.rail.crossings) if (owns(c)) out.crossings.push({ ...c, x: cx + dx(cx, c.x) });
  }
  const seen = new Set();
  for (const [bx, bz] of [[x0, z0], [x0 + CHUNK, z0], [x0, z0 + CHUNK], [x0 + CHUNK, z0 + CHUNK], [cx, cz]]) {
    const b = world.bucketAt(bx, bz);
    if (!b) continue;
    for (const key of ['roads', 'rivers']) for (const s of b[key]) {
      if (seen.has(s.f)) continue;
      seen.add(s.f);
      for (const piece of clip(s.f.pts, x0, z0, CHUNK, key === 'roads' ? 30 : 60)) out[key].push({ id: s.f.id, name: s.f.name, from: piece.from, pts: piece.pts, width: s.f.width, edited: !!s.f.edited });
    }
    for (const site of b.sites) {
      if (seen.has(site) || Math.abs(dx(cx, site.x)) > CHUNK / 2 + site.radius + 760 || Math.abs(site.z - cz) > CHUNK / 2 + site.radius + 760) continue;
      seen.add(site);
      const plan = sim.plan(site.id);
      // half-open ownership: a feature exactly on a boundary belongs to one chunk only
      const near = (p, pad = 0) => {
        const ox = dx(cx, p.x);
        return ox >= -CHUNK / 2 - pad && ox < CHUNK / 2 + pad && p.z - cz >= -CHUNK / 2 - pad && p.z - cz < CHUNK / 2 + pad;
      };
      for (const st of plan.streets) {
        const a = plan.nodes[st.a];
        const b2 = plan.nodes[st.b];
        // a street belongs to the chunk that holds its midpoint, so it is drawn exactly once
        const mid = { x: a.x + dx(a.x, b2.x) / 2, z: (a.z + b2.z) / 2 };
        if (near(mid)) out.streets.push({ id: st.id, name: st.name, pts: [{ x: cx + dx(cx, a.x), z: a.z, y: plan.level }, { x: cx + dx(cx, b2.x), z: b2.z, y: plan.level }] });
      }
      for (const l of plan.lots) if (near(l)) out.lots.push({ ...l, x: cx + dx(cx, l.x), y: world.heightNoRoads(l.x, l.z) });
      for (const tr of plan.trails) for (const piece of clip(tr.pts, x0, z0, CHUNK, 20)) out.trails.push({ id: tr.id, name: tr.name, from: piece.from, pts: piece.pts });
      // the footpath from the street to the station platform is drawn like a trail
      for (const fp of plan.footpaths) for (const piece of clip(fp.pts, x0, z0, CHUNK, 20)) out.trails.push({ id: fp.id, name: fp.name, from: piece.from, pts: piece.pts, kind: 'footpath', station: fp.station });
      if (plan.harbour && near(plan.harbour.a, 60)) out.piers.push({ id: `${site.id}:pier`, a: { x: cx + dx(cx, plan.harbour.a.x), z: plan.harbour.a.z }, b: { x: cx + dx(cx, plan.harbour.b.x), z: plan.harbour.b.z } });
    }
  }
  // vegetation: a hash per 12 m cell decides, so trees are identical however the chunk was reached
  const gi0 = Math.round(x0 / 12);
  const gj0 = Math.round((z0 + W / 2) / 12);
  for (let r = 0; r < CELLS; r++) for (let c = 0; c < CELLS; c++) {
    const hsh = hashString(`${world.seed}|veg|${gi0 + c}|${gj0 + r}`);
    const x = x0 + (c + ((hsh >>> 8) % 100) / 100) * 12;
    const z = z0 + (r + ((hsh >>> 16) % 100) / 100) * 12;
    const s = world.sample(x, z);
    const chance = { [BIOME.forest]: 42, [BIOME.grass]: 5, [BIOME.heath]: 3, [BIOME.farmland]: 4, [BIOME.tundra]: 1, [BIOME.urban]: 3 }[s.biome] ?? 0;
    if (hsh % 100 >= chance) continue;
    const info = {};
    world.height(x, z, info);
    if ((info.road && info.roadDist < 11) || (info.river && info.riverDist < info.river.width)) continue;
    // nothing grows on the trackbed or the platforms
    if (info.rail && info.railDist < 12) continue;
    if (platforms.some((pf) => nearSeg(cx + dx(cx, x), z, pf.a, pf.b).d < PLATFORM_FLAT + 6)) continue;
    if (s.site && out.lots.some((l) => Math.hypot(l.x - (cx + dx(cx, x)), l.z - z) < 11)) continue;
    if (s.site && out.streets.some((st) => nearSeg(cx + dx(cx, x), z, st.pts[0], st.pts[1]).d < 8)) continue;
    out.trees.push({ x: cx + dx(cx, x), z, y: s.elevation, s: 0.8 + ((hsh >>> 4) % 70) / 100, v: Math.abs(s.lat) > 50 || (hsh >>> 2) % 3 ? 1 : 0 });
  }
  return out;
}

/**
 * Tiles to draw for a viewpoint: fine near the target, coarser with distance (a quadtree over the
 * chart, wrapping east–west). `detail` scales how far each level reaches.
 */
export function selectTiles(x, z, viewDist, { fineRadius = 1100, maxLevel = LEVEL } = {}) {
  const out = [];
  const range = Math.max(9000, viewDist * 4.2);
  // from high up the finest levels are skipped altogether
  const top = Math.max(ROOT_LEVEL, Math.min(maxLevel, LEVEL - Math.max(0, Math.floor(Math.log2(Math.max(1, viewDist / 2600))))));
  const visit = (level, i, j) => {
    const size = tileSize(level);
    const n = 1 << level;
    if (j < 0 || j >= n) return;
    const cx = (i + 0.5) * size;
    const cz = -W / 2 + (j + 0.5) * size;
    const d = Math.max(Math.abs(dx(x, cx)) - size / 2, Math.abs(cz - z) - size / 2, 0);
    if (d > range) return;
    // finest tiles reach `fineRadius`; each coarser level reaches twice as far
    if (level < top && d < Math.max(size * 1.35, fineRadius * (1 << (LEVEL - 1 - level)))) {
      for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]]) visit(level + 1, i * 2 + a, j * 2 + b);
    } else out.push({ id: tileId(level, i, j), level, i: ((i % n) + n) % n, j, d });
  };
  const n0 = 1 << ROOT_LEVEL;
  for (let j = 0; j < n0; j++) for (let i = 0; i < n0; i++) visit(ROOT_LEVEL, i, j);
  return out.sort((a, b) => a.d - b.d || (a.id < b.id ? -1 : 1));
}

/** Bounded, order-independent cache of generated tiles and chunk contents. */
export class TileStore {
  constructor(world, sim, { maxTiles = 260, maxChunks = 90 } = {}) {
    this.world = world;
    this.sim = sim;
    this.maxTiles = maxTiles;
    this.maxChunks = maxChunks;
    this.tiles = new Map();
    this.chunks = new Map();
    this.built = 0;
  }

  has(id) {
    return this.tiles.has(id);
  }

  tile(level, i, j) {
    const id = tileId(level, i, j);
    let t = this.tiles.get(id);
    if (t) {
      this.tiles.delete(id);
      this.tiles.set(id, t);
      return t;
    }
    t = buildTile(this.world, level, i, j);
    this.built++;
    this.tiles.set(id, t);
    return t;
  }

  chunk(i, j) {
    const id = tileId(LEVEL, i, j);
    let c = this.chunks.get(id);
    if (c) {
      this.chunks.delete(id);
      this.chunks.set(id, c);
      return c;
    }
    c = chunkContent(this.world, this.sim, i, j);
    this.chunks.set(id, c);
    return c;
  }

  /** Drop the least recently used entries that are not in `keep`. Returns the ids dropped. */
  trim(keep = new Set()) {
    const dropped = [];
    for (const [map, max] of [[this.tiles, this.maxTiles], [this.chunks, this.maxChunks]]) {
      for (const id of map.keys()) {
        if (map.size <= max) break;
        if (keep.has(id)) continue;
        map.delete(id);
        dropped.push(id);
      }
    }
    return dropped;
  }

  clear() {
    this.tiles.clear();
    this.chunks.clear();
  }
}

export const tileCenter = (t) => ({ x: wrapX(t.x0 + t.size / 2), z: t.z0 + t.size / 2 });
