// Player edits to a generated planet, kept apart from the terrain the seed regenerates.
// An overlay is { version, roads: [{ id, name, a, b, pts: [{x, z}] }] } in world chart coordinates,
// so an edit belongs to the planet, not to whichever chunks happened to be loaded.
import { dx, wrapX, chunkOf, CHUNK, W } from './chart.js';
import { nearSeg } from './world.js';

export const OVERLAY_VERSION = 1;
export const SNAP = 45;
export const MAX_WATER = 160;
export const emptyOverlay = () => ({ version: OVERLAY_VERSION, roads: [] });

/** What a clicked point would join: a settlement, an existing road, or nothing. */
export function snapTarget(world, x, z) {
  for (const s of world.m.settlements) {
    if (Math.hypot(dx(s.x, x), z - s.z) < Math.max(SNAP, s.radius * 0.6)) return { type: 'settlement', id: s.id, name: s.name, x: s.x, z: s.z };
  }
  const b = world.bucketAt(x, z);
  let best = null;
  for (const seg of b?.roads ?? []) {
    const p = nearSeg(x, z, seg.a, seg.b);
    if (p.d < SNAP && (!best || p.d < best.d)) best = { type: 'road', id: seg.f.id, name: seg.f.name, x: wrapX(p.x), z: p.z, d: p.d };
  }
  return best;
}

/** Can a road run from a to b? Land, or a bridgeable stretch of water, and not too steep. */
export function checkRoadSegment(world, a, b) {
  const L = Math.hypot(dx(a.x, b.x), b.z - a.z);
  if (L < 12) return { ok: false, reason: 'Too short — tap a little further away' };
  if (L > 6000) return { ok: false, reason: 'Too long for one stretch — add a point in between' };
  const n = Math.ceil(L / 12);
  let wet = 0;
  let longest = 0;
  for (let k = 0; k <= n; k++) {
    const h = world.heightNoRoads(a.x + (dx(a.x, b.x) * k) / n, a.z + ((b.z - a.z) * k) / n);
    if (h < 0.3) {
      wet += L / n;
      longest = Math.max(longest, wet);
    } else wet = 0;
  }
  if (world.heightNoRoads(a.x, a.z) < 0.3 || world.heightNoRoads(b.x, b.z) < 0.3) return { ok: false, reason: 'Both ends must be on dry land' };
  if (longest > MAX_WATER) return { ok: false, reason: `Too far to bridge (${Math.round(longest)} m of water; the limit is ${MAX_WATER} m)` };
  return { ok: true, reason: longest ? `Bridge: ${Math.round(longest)} m over water` : null, length: L };
}

/** A new overlay with one more road. Ends snap to settlements and roads so the network stays joined. */
export function addRoad(world, overlay, points, name = null) {
  if (points.length < 2) throw new Error('A road needs at least two points');
  const pts = points.map((p) => ({ x: wrapX(p.x), z: p.z }));
  const ends = [snapTarget(world, pts[0].x, pts[0].z), snapTarget(world, pts[pts.length - 1].x, pts[pts.length - 1].z)];
  if (ends[0]) pts[0] = { x: ends[0].x, z: ends[0].z };
  if (ends[1]) pts[pts.length - 1] = { x: ends[1].x, z: ends[1].z };
  for (let k = 1; k < pts.length; k++) {
    const c = checkRoadSegment(world, pts[k - 1], pts[k]);
    if (!c.ok) throw new Error(c.reason);
  }
  const n = overlay.roads.reduce((m, r) => Math.max(m, Number(r.id.slice(2)) || 0), 0) + 1;
  const road = {
    id: `ed${n}`, name: name ?? `New road ${n}`,
    a: ends[0]?.type === 'settlement' ? ends[0].id : null, b: ends[1]?.type === 'settlement' ? ends[1].id : null,
    joins: ends.map((e) => (e ? { type: e.type, id: e.id } : null)),
    pts: pts.map((p) => ({ x: Math.round(p.x * 10) / 10, z: Math.round(p.z * 10) / 10 })),
  };
  return { overlay: { version: OVERLAY_VERSION, roads: [...overlay.roads, road] }, road };
}

export const removeRoad = (overlay, id) => ({ version: OVERLAY_VERSION, roads: overlay.roads.filter((r) => r.id !== id) });

/** Finest-level chunks a road passes through (for showing which boundaries an edit crosses). */
export function chunksOf(road) {
  const out = new Set();
  for (let k = 1; k < road.pts.length; k++) {
    const a = road.pts[k - 1];
    const b = road.pts[k];
    const n = Math.max(1, Math.ceil(Math.hypot(dx(a.x, b.x), b.z - a.z) / (CHUNK / 4)));
    for (let s = 0; s <= n; s++) {
      const c = chunkOf(a.x + (dx(a.x, b.x) * s) / n, a.z + ((b.z - a.z) * s) / n);
      out.add(`${c.i},${c.j}`);
    }
  }
  return [...out];
}

export function validOverlay(o) {
  if (!o || typeof o !== 'object' || !Array.isArray(o.roads) || o.roads.length > 400) return false;
  return o.roads.every((r) => typeof r.id === 'string' && Array.isArray(r.pts) && r.pts.length >= 2 && r.pts.length < 400 && r.pts.every((p) => Number.isFinite(p.x) && Number.isFinite(p.z) && p.x >= 0 && p.x <= W && Math.abs(p.z) <= W / 2));
}
