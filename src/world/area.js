// Inspecting an arbitrary location: used by the CLI (--at / --place) and by tests.
import { CHUNK, chunkOf, toLatLon, tileId, LEVEL, wrapX, formatCoord } from './chart.js';
import { BIOME_NAMES } from './manifest.js';
import { buildTile, chunkContent } from './tiles.js';
import { WorldSim } from './sim.js';

const r1 = (v) => Math.round(v * 10) / 10;
const r2 = (v) => Math.round(v * 100) / 100;
const line = (f) => ({ id: f.id, name: f.name, from: f.from, pts: f.pts.map((p) => [r1(wrapX(p.x)), r1(p.z), p.y === undefined ? null : r1(p.y)]) });

/**
 * detail 0: the point only. 1: chunk terrain grids and the features crossing each chunk (roads,
 * rivers, streets, trails, and the railway's rails, stations and level crossings).
 * 2: also buildings, streets, trees and the residents of any settlement that touches the area.
 */
export function describeArea(world, x, z, { detail = 1, radius = 1 } = {}) {
  const sim = new WorldSim(world);
  const s = world.sample(x, z);
  const near = world.nearestSettlement(x, z);
  const c0 = chunkOf(x, z);
  const out = {
    format: 'uniseed-area', version: 1, seed: world.seed, detail, radius,
    rail: world.rail ? { id: world.rail.id, name: world.rail.name, length: world.rail.length, stations: world.rail.stations.map((st) => ({ id: st.id, name: st.name, settlement: st.settlement, x: st.x, z: st.z, lat: st.lat, lon: st.lon })) } : null,
    center: { x: r1(wrapX(x)), z: r1(z), ...toLatLon(x, z), coord: formatCoord(x, z), chunk: tileId(LEVEL, c0.i, c0.j), elevation: r1(s.elevation), biome: BIOME_NAMES[s.biome], road: s.road?.id ?? null, rail: s.rail?.id ?? null, river: s.river?.id ?? null, nearest: near ? { id: near.s.id, name: near.s.name, kind: near.s.kind, metres: Math.round(near.d) } : null },
    chunks: [], settlements: [],
  };
  if (detail < 1) return out;
  const sites = new Set();
  for (let dj = -radius; dj <= radius; dj++) for (let di = -radius; di <= radius; di++) {
    const t = buildTile(world, LEVEL, c0.i + di, c0.j + dj);
    const c = chunkContent(world, sim, c0.i + di, c0.j + dj);
    const entry = {
      id: t.id, x0: t.x0, z0: t.z0, size: CHUNK, grid: 33,
      heights: Array.from(t.heights, r1), biomes: Array.from(t.biome),
      roads: c.roads.map(line), rivers: c.rivers.map(line), streets: c.streets.map(line), trails: c.trails.map(line),
      rails: c.rails.map((f) => ({ id: f.id, name: f.name, from: f.from, s0: r2(f.s0), bridge: f.bridge, pts: f.pts.map((p) => [r2(wrapX(p.x)), r2(p.z), r2(p.y)]) })),
      stations: c.stations.map((st) => ({ id: st.id, name: st.name, settlement: st.settlement, x: r2(wrapX(st.x)), z: st.z, y: st.y, heading: st.heading, length: st.length, side: st.side })),
      crossings: c.crossings.map((q) => ({ id: q.id, road: q.road, x: r2(wrapX(q.x)), z: q.z, y: q.y })),
    };
    if (detail >= 2) {
      entry.buildings = c.lots.map((l) => ({ id: l.id, kind: l.kind, name: l.name ?? null, x: r1(wrapX(l.x)), z: r1(l.z), yaw: Math.round(l.yaw * 100) / 100, w: l.w, d: l.d, h: l.h }));
      entry.trees = c.trees.length;
      entry.piers = c.piers.map((p) => p.id);
    }
    for (const l of c.lots) sites.add(l.settlement);
    out.chunks.push(entry);
  }
  for (const id of sites) {
    const plan = sim.plan(id);
    const e = { id, name: plan.site.name, kind: plan.site.kind, streets: plan.streets.length, buildings: plan.lots.length, residents: plan.residents.length, commuters: plan.residents.filter((r) => r.role === 'commuter').length, harbour: !!plan.harbour };
    if (detail >= 2) e.people = plan.residents.map((r) => ({ id: r.id, name: r.name, role: r.role, home: plan.lots[r.home].id, worksIn: r.workAt ?? id }));
    out.settlements.push(e);
  }
  return out;
}

/** A top-down picture of the area at 4 m per pixel: biome ids and a relief shade per pixel. */
export function areaImage(world, x, z, radius = 1) {
  const span = (radius * 2 + 1) * CHUNK;
  const size = Math.round(span / 4);
  const c0 = chunkOf(x, z);
  const x0 = (c0.i - radius) * CHUNK;
  const z0 = -196608 + (c0.j - radius) * CHUNK;
  const biome = new Uint8Array(size * size);
  const shade = new Float32Array(size * size);
  const info = {};
  for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) {
    const px = x0 + (c + 0.5) * 4;
    const pz = z0 + (r + 0.5) * 4;
    const s = world.sample(px, pz);
    info.road = null;
    const e = world.height(px, pz, info);
    const lit = 1 + Math.max(-0.3, Math.min(0.3, (world.height(px - 6, pz - 6) - e) * 0.05));
    biome[r * size + c] = s.biome;
    shade[r * size + c] = info.road && info.roadDist < 5 ? 0.35 : lit;
  }
  return { size, biome, shade };
}
