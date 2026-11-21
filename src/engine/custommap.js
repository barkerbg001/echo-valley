// Custom maps: an editable map document (MapDoc) and the world built from it.
//
// The MapDoc is the single source of truth for a created map. `buildCustomWorld(doc)` derives
// everything the renderer and simulation use (terrain, biomes, walking graph, road graph,
// entrances, parking, habitats, boat route) from it, so an edit is visible to navigation as soon
// as the world is rebuilt. Pure JS — no DOM/WebGL.
import { subRng, hashString } from './rng.js';
import { createGraph, addNode, addEdge, component } from './graph.js';
import { createTerrain, heightAt, slopeAt, GRID_N, CELL, HALF, idx, toCell, cellX, smooth } from './terrain.js';
import { houseBuilding, shopBuilding, officeBuilding, schoolBuilding, placeFromPlot } from './generate.js';
import { FIRST_NAMES, SURNAMES, SHOP_TYPES, PERSON_COLORS } from './catalog.js';
import { hm, DAY } from './constants.js';

export const MAP_FORMAT = 1;
export const CELLS = GRID_N * GRID_N;
export const ACCESS_MAX = 45; // a building further than this from any road or path has no access
export const SNAP_RADIUS = 9;
export const MAX_BRIDGE = 120;
export const MAX_GRADE = { road: 0.3, sidewalk: 0.45, trail: 0.8 };
export const DRIVE_FAR = 220; // car owners drive trips longer than this (straight-line metres)
export const MAP_SIZES = [800, 1200, 1600];
export const BIOME = { sea: 0, beach: 1, grass: 2, forest: 3, volcanic: 4, urban: 5, water: 6, hills: 7, rock: 8 };
export const PAINT_TYPES = [
  { id: 2, label: 'Grass' }, { id: 3, label: 'Forest' }, { id: 1, label: 'Sand' }, { id: 7, label: 'Heath' }, { id: 8, label: 'Rock' }, { id: 4, label: 'Lava field' }, { id: 0, label: 'Automatic' },
];
export const HABITATS = [
  { id: 1, species: 'deer', label: 'Deer meadow' }, { id: 2, species: 'rabbit', label: 'Rabbit warren' },
  { id: 3, species: 'goat', label: 'Goat crag' }, { id: 4, species: 'gull', label: 'Gull shore' }, { id: 0, species: null, label: 'Clear habitat' },
];
export const PATH_KINDS = {
  road: { label: 'Road', width: 8, hint: 'Cars drive on roads; every road also has a sidewalk.' },
  sidewalk: { label: 'Sidewalk', width: 3, hint: 'A paved footpath — pedestrians only.' },
  trail: { label: 'Trail', width: 1.8, hint: 'An unpaved walking trail. Trails near a volcano close during eruptions.' },
};
export const BUILDING_KINDS = {
  house: { label: 'Home', w: 14, d: 15, group: 'Homes' },
  shop: { label: 'Shop', w: 12, d: 13, group: 'Shops' },
  office: { label: 'Workplace', w: 16, d: 16, group: 'Workplaces' },
  school: { label: 'School', w: 34, d: 30, group: 'Schools' },
  park: { label: 'Park', w: 30, d: 30, group: 'Parks' },
  monument: { label: 'Monument', w: 8, d: 8, group: 'Landmarks', landmark: true },
  lighthouse: { label: 'Lighthouse', w: 8, d: 8, group: 'Landmarks', landmark: true },
  pier: { label: 'Pier', w: 10, d: 10, group: 'Landmarks', landmark: true },
};
export const PIER_LENGTH = 70;
const FACES = ['S', 'W', 'N', 'E'];
const DIRS = [[0, 1], [-1, 0], [0, -1], [1, 0]]; // front direction for each rot
const ROAD_NAMES = ['Harbour Road', 'Hill Road', 'Quay Lane', 'Mill Lane', 'Orchard Row', 'Kestrel Road', 'Chapel Street', 'Linden Walk', 'Station Road', 'Fern Close', 'Rowan Drive', 'Willow Avenue'];

export const frontDir = (rot) => DIRS[((rot % 4) + 4) % 4];
export const rotToward = (dx, dz) => (Math.abs(dx) > Math.abs(dz) ? (dx > 0 ? 3 : 1) : dz > 0 ? 0 : 2);

// ------------------------------------------------------------------------------------------
// Document

export function emptyDoc({ name = 'New map', seed = 'map', size = 1600, density = 1, template = 'blank' } = {}) {
  return {
    format: MAP_FORMAT, name, seed: String(seed), size, density, template,
    seaLevel: 0,
    heights: new Float32Array(CELLS),
    biome: new Uint8Array(CELLS),
    habitat: new Uint8Array(CELLS),
    nodes: {}, paths: [], buildings: [], trees: [], volcano: null,
    settings: { startDay: 0, startTime: hm(7, 30), weather: 'seeded', scenario: 'none' },
    nextId: 1,
  };
}

export function cloneDoc(doc) {
  return {
    ...doc,
    heights: doc.heights.slice(), biome: doc.biome.slice(), habitat: doc.habitat.slice(),
    ...JSON.parse(JSON.stringify(structOf(doc))),
  };
}

/** The JSON-sized part of a doc (everything except the three cell layers). */
export function structOf(doc) {
  const { nodes, paths, buildings, trees, volcano, settings, seaLevel, name, nextId, density, size, seed, template, format } = doc;
  return { format, name, seed, size, density, template, seaLevel, nodes, paths, buildings, trees, volcano, settings, nextId };
}

export function docHash(doc) {
  let h = hashString(JSON.stringify(structOf(doc)));
  for (const layer of [doc.heights, doc.biome, doc.habitat]) {
    for (let k = 0; k < layer.length; k += 1) h = (Math.imul(h ^ ((layer[k] * 100) | 0), 16777619) + k) >>> 0;
  }
  return h;
}

const newId = (doc, prefix) => `${prefix}${doc.nextId++}`;
/** Ground height relative to the map's sea level (so 0 is always the waterline). */
export const docHeight = (doc, x, z) => heightAt(doc, x, z) - doc.seaLevel;
export const inBounds = (doc, x, z, margin = 0) => Math.abs(x) <= doc.size / 2 - margin && Math.abs(z) <= doc.size / 2 - margin;

// ------------------------------------------------------------------------------------------
// Geometry helpers

function project(p, a, b) {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const l2 = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / l2));
  const x = a.x + dx * t;
  const z = a.z + dz * t;
  return { x, z, t, d: Math.hypot(p.x - x, p.z - z), len: Math.sqrt(l2) };
}

function intersect(a, b, c, d) {
  const rx = b.x - a.x;
  const rz = b.z - a.z;
  const sx = d.x - c.x;
  const sz = d.z - c.z;
  const den = rx * sz - rz * sx;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((c.x - a.x) * sz - (c.z - a.z) * sx) / den;
  const u = ((c.x - a.x) * rz - (c.z - a.z) * rx) / den;
  if (t <= 0.001 || t >= 0.999 || u <= 0.001 || u >= 0.999) return null;
  return { x: a.x + rx * t, z: a.z + rz * t, t, u };
}

function sampleSeg(a, b, step = 4) {
  const L = Math.hypot(b.x - a.x, b.z - a.z);
  const n = Math.max(1, Math.ceil(L / step));
  const out = [];
  for (let k = 0; k <= n; k++) out.push({ x: a.x + ((b.x - a.x) * k) / n, z: a.z + ((b.z - a.z) * k) / n });
  return out;
}

export function buildingRect(b) {
  const K = BUILDING_KINDS[b.kind];
  const odd = b.rot % 2 === 1;
  const w = odd ? K.d : K.w;
  const d = odd ? K.w : K.d;
  return { x0: b.x - w / 2, x1: b.x + w / 2, z0: b.z - d / 2, z1: b.z + d / 2 };
}

const rectsOverlap = (a, b, pad = 0) => a.x0 < b.x1 + pad && b.x0 < a.x1 + pad && a.z0 < b.z1 + pad && b.z0 < a.z1 + pad;
const distToRect = (x, z, r) => Math.hypot(Math.max(r.x0 - x, 0, x - r.x1), Math.max(r.z0 - z, 0, z - r.z1));

function segRectDist(a, b, r) {
  let best = Infinity;
  for (const s of sampleSeg(a, b, 2.5)) best = Math.min(best, distToRect(s.x, s.z, r));
  return best;
}

export function pathPoints(doc, path) {
  return path.nodes.map((id) => ({ id, x: doc.nodes[id].x, z: doc.nodes[id].z }));
}

// ------------------------------------------------------------------------------------------
// Paths: snapping, checks, drawing

/** What would a point at (x, z) connect to? An existing junction, a point along a path, or nothing. */
export function snapPoint(doc, x, z, radius = SNAP_RADIUS) {
  let best = null;
  for (const [id, n] of Object.entries(doc.nodes)) {
    const d = Math.hypot(n.x - x, n.z - z);
    if (d <= radius && (!best || d < best.d)) best = { type: 'node', id, x: n.x, z: n.z, d };
  }
  if (best) return best;
  for (const path of doc.paths) {
    for (let k = 1; k < path.nodes.length; k++) {
      const a = doc.nodes[path.nodes[k - 1]];
      const b = doc.nodes[path.nodes[k]];
      const p = project({ x, z }, a, b);
      if (p.d <= radius * 0.75 && (!best || p.d < best.d)) best = { type: 'segment', pathId: path.id, k, x: p.x, z: p.z, d: p.d };
    }
  }
  return best;
}

/** Can a segment of this kind be built from a to b? Returns { ok, reason, bridge } (bridge = metres of water spanned). */
export function checkSegment(doc, a, b, kind = 'road', { willGrade = false } = {}) {
  const L = Math.hypot(b.x - a.x, b.z - a.z);
  if (L < 4) return { ok: false, reason: 'Too short — click a little further away' };
  if (!inBounds(doc, a.x, a.z) || !inBounds(doc, b.x, b.z)) return { ok: false, reason: 'Outside the map area' };
  const pts = sampleSeg(a, b, 4);
  let wet = 0;
  let run = 0;
  let longest = 0;
  let maxGrade = 0;
  let prev = null;
  for (const p of pts) {
    const h = docHeight(doc, p.x, p.z);
    if (h < 0.3) {
      run += L / (pts.length - 1);
      wet += L / (pts.length - 1);
      longest = Math.max(longest, run);
    } else {
      run = 0;
      if (prev !== null && prev >= 0.3) maxGrade = Math.max(maxGrade, Math.abs(h - prev) / (L / (pts.length - 1)));
    }
    prev = h;
  }
  if (docHeight(doc, a.x, a.z) < 0.3 || docHeight(doc, b.x, b.z) < 0.3) return { ok: false, reason: 'Both ends must be on dry land — click across the water to bridge it', bridge: wet };
  if (longest > MAX_BRIDGE) return { ok: false, reason: `Too far to bridge (${Math.round(longest)} m of water; the limit is ${MAX_BRIDGE} m)`, bridge: wet };
  if (maxGrade > MAX_GRADE[kind] && !willGrade) return { ok: false, reason: `Too steep for a ${PATH_KINDS[kind].label.toLowerCase()} — smooth the slope or take a gentler line` };
  for (const bd of doc.buildings) {
    if (segRectDist(a, b, buildingRect(bd)) < PATH_KINDS[kind].width / 2) return { ok: false, reason: `Runs through ${bd.name || BUILDING_KINDS[bd.kind].label}` };
  }
  return { ok: true, reason: longest > 0 ? `Bridge: ${Math.round(longest)} m over water` : null, bridge: wet };
}

function ensureNode(doc, pt) {
  const snap = pt.snap === false ? null : snapPoint(doc, pt.x, pt.z, pt.radius ?? SNAP_RADIUS);
  if (snap?.type === 'node') return snap.id;
  const id = newId(doc, 'n');
  if (snap?.type === 'segment') {
    doc.nodes[id] = { x: round(snap.x), z: round(snap.z) };
    const path = doc.paths.find((p) => p.id === snap.pathId);
    path.nodes.splice(snap.k, 0, id);
    return id;
  }
  doc.nodes[id] = { x: round(pt.x), z: round(pt.z) };
  return id;
}

const round = (v) => Math.round(v * 100) / 100;

/**
 * Draw a path through `pts` ([{x, z}]). Points snap to existing junctions and paths, and a junction
 * (a crossing, for road × footpath) is created wherever the new path crosses an existing one.
 * Returns { id, junctions } or throws Error with a reason when a segment is not buildable.
 */
export function addPath(doc, kind, pts, name = null) {
  if (!PATH_KINDS[kind]) throw new Error(`Unknown path type ${kind}`);
  if (pts.length < 2) throw new Error('A path needs at least two points');
  for (let k = 1; k < pts.length; k++) {
    const c = checkSegment(doc, pts[k - 1], pts[k], kind);
    if (!c.ok) throw new Error(c.reason);
  }
  const ids = [];
  for (const p of pts) {
    const id = ensureNode(doc, p);
    if (ids[ids.length - 1] !== id) ids.push(id);
  }
  if (ids.length < 2) throw new Error('That path would start and end at the same junction');
  const path = { id: newId(doc, 'p'), kind, nodes: ids, name: name ?? defaultPathName(doc, kind) };
  doc.paths.push(path);
  const junctions = joinCrossings(doc, path);
  return { id: path.id, junctions };
}

function defaultPathName(doc, kind) {
  const n = doc.paths.filter((p) => p.kind === kind).length;
  if (kind === 'road') return ROAD_NAMES[(n + hashString(doc.seed)) % ROAD_NAMES.length];
  return kind === 'trail' ? `Trail ${n + 1}` : `Walk ${n + 1}`;
}

/** Insert shared nodes where `path` crosses other paths. Returns the number created. */
export function joinCrossings(doc, path) {
  let made = 0;
  let found = true;
  let guard = 0;
  while (found && guard++ < 200) {
    found = false;
    outer: for (let k = 1; k < path.nodes.length; k++) {
      const a = doc.nodes[path.nodes[k - 1]];
      const b = doc.nodes[path.nodes[k]];
      for (const other of doc.paths) {
        for (let j = 1; j < other.nodes.length; j++) {
          if (other === path && Math.abs(j - k) <= 1) continue;
          const ids = [other.nodes[j - 1], other.nodes[j]];
          if (ids.includes(path.nodes[k - 1]) || ids.includes(path.nodes[k])) continue;
          const hit = intersect(a, b, doc.nodes[ids[0]], doc.nodes[ids[1]]);
          if (!hit) continue;
          const id = newId(doc, 'n');
          doc.nodes[id] = { x: round(hit.x), z: round(hit.z) };
          path.nodes.splice(k, 0, id);
          other.nodes.splice(other === path && j > k ? j + 1 : j, 0, id);
          made++;
          found = true;
          break outer;
        }
      }
    }
  }
  return made;
}

/** Paths that cross without sharing a junction (possible after imports or node moves). */
export function findUnjoinedCrossings(doc) {
  const out = [];
  for (let p = 0; p < doc.paths.length; p++) for (let q = p; q < doc.paths.length; q++) {
    const A = doc.paths[p];
    const B = doc.paths[q];
    for (let k = 1; k < A.nodes.length; k++) for (let j = 1; j < B.nodes.length; j++) {
      if (A === B && j <= k + 1) continue;
      const ids = [B.nodes[j - 1], B.nodes[j]];
      if (ids.includes(A.nodes[k - 1]) || ids.includes(A.nodes[k])) continue;
      const hit = intersect(doc.nodes[A.nodes[k - 1]], doc.nodes[A.nodes[k]], doc.nodes[ids[0]], doc.nodes[ids[1]]);
      if (hit) out.push({ a: A.id, b: B.id, x: hit.x, z: hit.z });
    }
  }
  return out;
}

export function removePath(doc, pathId) {
  doc.paths = doc.paths.filter((p) => p.id !== pathId);
  pruneNodes(doc);
}

function pruneNodes(doc) {
  const used = new Set(doc.paths.flatMap((p) => p.nodes));
  for (const id of Object.keys(doc.nodes)) if (!used.has(id)) delete doc.nodes[id];
}

// ------------------------------------------------------------------------------------------
// Buildings

/** Is this a valid spot for a building? `ignoreId` skips the building being moved. */
export function checkBuilding(doc, b, ignoreId = null) {
  const K = BUILDING_KINDS[b.kind];
  if (!K) return { ok: false, reason: 'Unknown building type' };
  const r = buildingRect(b);
  if (!inBounds(doc, r.x0, r.z0, 4) || !inBounds(doc, r.x1, r.z1, 4)) return { ok: false, reason: 'Outside the map area' };
  const corners = [[r.x0, r.z0], [r.x1, r.z0], [r.x0, r.z1], [r.x1, r.z1], [b.x, b.z]];
  const hs = corners.map(([x, z]) => docHeight(doc, x, z));
  if (hs.some((h) => h < 0.4)) return { ok: false, reason: b.kind === 'pier' ? 'The quay must stand on dry land at the water’s edge' : 'Too close to the water — build on dry land' };
  // placing a building levels its plot, so only refuse real cliffs
  if (Math.max(...hs) - Math.min(...hs) > Math.max(10, (r.x1 - r.x0) * 0.6)) return { ok: false, reason: 'Too steep here — smooth the ground first' };
  for (const o of doc.buildings) {
    if (o.id === ignoreId) continue;
    if (rectsOverlap(r, buildingRect(o), 1.5)) return { ok: false, reason: `Overlaps ${o.name || BUILDING_KINDS[o.kind].label}` };
  }
  for (const path of doc.paths) {
    for (let k = 1; k < path.nodes.length; k++) {
      if (segRectDist(doc.nodes[path.nodes[k - 1]], doc.nodes[path.nodes[k]], r) < PATH_KINDS[path.kind].width / 2 + 0.5) return { ok: false, reason: `On top of ${path.name}` };
    }
  }
  if (doc.volcano && Math.hypot(b.x - doc.volcano.x, b.z - doc.volcano.z) < doc.volcano.crater + 10) return { ok: false, reason: 'Inside the crater' };
  if (b.kind === 'pier') {
    const [dx, dz] = frontDir(b.rot);
    if (docHeight(doc, b.x + dx * 30, b.z + dz * 30) > -0.5) return { ok: false, reason: 'A pier must face open water — rotate it or move it to the shore' };
  }
  return { ok: true, reason: null };
}

function flattenUnder(doc, rect, blend = 12) {
  let s = 0;
  let n = 0;
  for (let z = rect.z0; z <= rect.z1 + 0.01; z += 5) for (let x = rect.x0; x <= rect.x1 + 0.01; x += 5) {
    s += heightAt(doc, x, z);
    n++;
  }
  const level = Math.max(s / n, doc.seaLevel + 1.2);
  const changed = [];
  const i0 = Math.max(0, toCell(rect.x0 - blend) - 1);
  const i1 = Math.min(GRID_N - 1, toCell(rect.x1 + blend) + 1);
  const j0 = Math.max(0, toCell(rect.z0 - blend) - 1);
  const j1 = Math.min(GRID_N - 1, toCell(rect.z1 + blend) + 1);
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const d = distToRect(cellX(i), cellX(j), rect);
    if (d >= blend) continue;
    const k = d <= 2 ? 1 : 1 - smooth((d - 2) / (blend - 2));
    changed.push(idx(i, j));
    const c = idx(i, j);
    doc.heights[c] = doc.heights[c] * (1 - k) + level * k;
  }
  return changed;
}

/**
 * Grade the ground along a line so a road can run on it: heights within `radius` are pulled toward
 * a straight ramp between the ends of each segment. `touch` records cells for undo.
 */
export function gradeAlong(doc, pts, radius = 30, touch = () => {}, { protectBuildings = false } = {}) {
  const keep = protectBuildings ? doc.buildings.map((b) => buildingRect(b)) : [];
  const ends = pts.map((p) => Math.max(heightAt(doc, p.x, p.z), doc.seaLevel + 1));
  // keep the ramp drivable: cut into (or fill) the far end rather than exceed a 12% grade
  for (let k = 1; k < pts.length; k++) {
    const rise = 0.12 * Math.hypot(pts[k].x - pts[k - 1].x, pts[k].z - pts[k - 1].z);
    ends[k] = Math.max(ends[k - 1] - rise, Math.min(ends[k - 1] + rise, ends[k]));
  }
  const xs = pts.map((p) => p.x);
  const zs = pts.map((p) => p.z);
  const rect = { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) };
  for (const c of cellsNear(rect, radius)) {
    const i = c % GRID_N;
    const p = { x: cellX(i), z: cellX((c - i) / GRID_N) };
    let best = null;
    for (let k = 1; k < pts.length; k++) {
      const pr = project(p, pts[k - 1], pts[k]);
      if (!best || pr.d < best.d) best = { d: pr.d, y: ends[k - 1] + (ends[k] - ends[k - 1]) * pr.t };
    }
    if (best.d >= radius || doc.heights[c] < doc.seaLevel + 0.2) continue;
    if (keep.some((r) => distToRect(p.x, p.z, r) < 3)) continue;
    const w = best.d <= radius * 0.55 ? 1 : 1 - smooth((best.d - radius * 0.55) / (radius * 0.45));
    touch('heights', c);
    doc.heights[c] += (best.y - doc.heights[c]) * w;
  }
}

/** Cells a placement would level (so an edit history can record them before the change). */
export function cellsNear(rect, blend = 12) {
  const out = [];
  const i0 = Math.max(0, toCell(rect.x0 - blend) - 1);
  const i1 = Math.min(GRID_N - 1, toCell(rect.x1 + blend) + 1);
  const j0 = Math.max(0, toCell(rect.z0 - blend) - 1);
  const j1 = Math.min(GRID_N - 1, toCell(rect.z1 + blend) + 1);
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) out.push(idx(i, j));
  return out;
}

export function addBuilding(doc, spec, { check = true } = {}) {
  const b = { kind: spec.kind, x: round(spec.x), z: round(spec.z), rot: ((spec.rot ?? 0) % 4 + 4) % 4, name: spec.name ?? '' };
  if (check) {
    const c = checkBuilding(doc, b);
    if (!c.ok) throw new Error(c.reason);
  }
  b.id = newId(doc, 'b');
  if (b.kind === 'shop') b.shopType = spec.shopType ?? 'grocer';
  if (b.kind === 'office') {
    b.jobs = spec.jobs ?? 4;
    b.storeys = spec.storeys ?? 3;
  }
  if (b.kind === 'house' && spec.residents) b.residents = spec.residents;
  if (!b.name) b.name = defaultBuildingName(doc, b);
  doc.buildings.push(b);
  flattenUnder(doc, buildingRect(b));
  return b;
}

function defaultBuildingName(doc, b) {
  const n = doc.buildings.filter((o) => o.kind === b.kind).length;
  const rng = subRng(doc.seed, 'name', b.kind, n);
  if (b.kind === 'house') return '';
  if (b.kind === 'shop') {
    const meta = SHOP_TYPES[b.shopType];
    const used = new Set(doc.buildings.map((o) => o.name));
    return meta.names.find((x) => !used.has(x)) ?? `${rng.pick(SURNAMES)}'s ${meta.label}`;
  }
  const pools = {
    office: ['Tidewater Works', 'Lantern Studios', 'Brackley & Co', 'Saltbox Workshop', 'Meridian House', 'Quay Offices', 'Anchor Yard', 'Kiln Street Works'],
    school: ['Shoreline School', 'Oakfield Community School', 'Hillcrest Academy', 'Riverside Primary'],
    park: ['Jubilee Park', 'Fountain Gardens', 'Commons Green', 'Linden Park'],
    monument: ['Founders’ Stone', 'Old Market Cross', 'Wayfarer’s Cairn'],
    lighthouse: ['Gull Point Light', 'Saltwind Lighthouse', 'Harbour Light'],
    pier: ['Town Pier', 'Fishers’ Pier', 'Long Jetty'],
  }[b.kind];
  const used = new Set(doc.buildings.map((o) => o.name));
  return pools.find((x) => !used.has(x)) ?? `${pools[0]} ${n + 1}`;
}

export function moveBuilding(doc, id, x, z, rot = null) {
  const b = doc.buildings.find((o) => o.id === id);
  if (!b) throw new Error('No such building');
  const next = { ...b, x: round(x), z: round(z), rot: rot === null ? b.rot : ((rot % 4) + 4) % 4 };
  const c = checkBuilding(doc, next, id);
  if (!c.ok) throw new Error(c.reason);
  Object.assign(b, next);
  flattenUnder(doc, buildingRect(b));
  return b;
}

export function removeBuilding(doc, id) {
  doc.buildings = doc.buildings.filter((o) => o.id !== id);
}

/** Which way should a building at (x, z) face so its door meets the nearest road or path? null if none is near. */
export function faceNearestPath(doc, x, z, max = 70) {
  let best = null;
  for (const path of doc.paths) for (let k = 1; k < path.nodes.length; k++) {
    const pr = project({ x, z }, doc.nodes[path.nodes[k - 1]], doc.nodes[path.nodes[k]]);
    const score = pr.d - (path.kind === 'road' ? 6 : 0);
    if (pr.d <= max && pr.d > 0.5 && (!best || score < best.score)) best = { score, dx: pr.x - x, dz: pr.z - z };
  }
  return best ? rotToward(best.dx, best.dz) : null;
}

// ------------------------------------------------------------------------------------------
// Brushes. Each returns nothing; callers record cells through `touch(layerName, cellIndex)` first.

function brushCells(x, z, radius, fn) {
  const i0 = Math.max(0, toCell(x - radius));
  const i1 = Math.min(GRID_N - 1, toCell(x + radius));
  const j0 = Math.max(0, toCell(z - radius));
  const j1 = Math.min(GRID_N - 1, toCell(z + radius));
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const d = Math.hypot(cellX(i) - x, cellX(j) - z);
    if (d <= radius) fn(idx(i, j), 1 - smooth(d / radius), i, j);
  }
}

/** mode: 'raise' | 'lower' | 'smooth' | 'level'. strength in metres per dab at the centre. */
export function brushTerrain(doc, mode, x, z, radius, strength = 1.5, touch = () => {}) {
  if (mode === 'smooth' || mode === 'level') {
    const src = doc.heights;
    const target = mode === 'level' ? heightAt(doc, x, z) : 0;
    const next = [];
    brushCells(x, z, radius, (c, w, i, j) => {
      let v = target;
      if (mode === 'smooth') {
        let s = 0;
        let n = 0;
        for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
          const ni = i + di;
          const nj = j + dj;
          if (ni < 0 || nj < 0 || ni >= GRID_N || nj >= GRID_N) continue;
          s += src[idx(ni, nj)];
          n++;
        }
        v = s / n;
      }
      next.push([c, src[c] + (v - src[c]) * Math.min(1, w * 0.6 + 0.1)]);
    });
    for (const [c, v] of next) {
      touch('heights', c);
      doc.heights[c] = v;
    }
    return;
  }
  const sign = mode === 'lower' ? -1 : 1;
  brushCells(x, z, radius, (c, w) => {
    touch('heights', c);
    doc.heights[c] = Math.max(-40, Math.min(260, doc.heights[c] + sign * strength * w));
  });
}

export function paintCells(doc, layer, value, x, z, radius, touch = () => {}) {
  brushCells(x, z, Math.max(radius, CELL * 0.6), (c) => {
    if (doc[layer][c] === value) return;
    touch(layer, c);
    doc[layer][c] = value;
  });
}

/** Scatter individual trees inside the brush. */
export function scatterTrees(doc, x, z, radius, count = 5, salt = 0) {
  const rng = subRng(doc.seed, 'trees', doc.trees.length, salt);
  let made = 0;
  for (let k = 0; k < count * 4 && made < count; k++) {
    const a = rng.float(0, Math.PI * 2);
    const r = Math.sqrt(rng.next()) * radius;
    const tx = x + Math.cos(a) * r;
    const tz = z + Math.sin(a) * r;
    if (docHeight(doc, tx, tz) < 0.6 || !inBounds(doc, tx, tz)) continue;
    if (doc.buildings.some((b) => distToRect(tx, tz, buildingRect(b)) < 3)) continue;
    if (doc.trees.some((t) => Math.hypot(t.x - tx, t.z - tz) < 3.5)) continue;
    doc.trees.push({ x: round(tx), z: round(tz), s: round(rng.float(0.8, 1.5)), v: rng.chance(0.6) ? 1 : 0 });
    made++;
  }
  return made;
}

export function eraseTrees(doc, x, z, radius) {
  const before = doc.trees.length;
  doc.trees = doc.trees.filter((t) => Math.hypot(t.x - x, t.z - z) > radius);
  return before - doc.trees.length;
}

/** Raise a volcanic cone with a crater. One per map. */
export function stampVolcano(doc, x, z, { r = 150, peak = 110, name = null } = {}, touch = () => {}) {
  if (doc.volcano) throw new Error('This map already has a volcano — remove it first');
  if (!inBounds(doc, x, z, r * 0.6)) throw new Error('Too close to the edge of the map for a volcano');
  for (const b of doc.buildings) if (Math.hypot(b.x - x, b.z - z) < r * 0.8) throw new Error(`Too close to ${b.name || BUILDING_KINDS[b.kind].label}`);
  const crater = Math.round(r * 0.19);
  const craterDepth = Math.round(peak * 0.2);
  const rim = peak * Math.pow(1 - crater / r, 1.7);
  brushCells(x, z, r, (c, _w, i, j) => {
    const vr = Math.hypot(cellX(i) - x, cellX(j) - z);
    touch('heights', c);
    const base = Math.max(doc.heights[c], doc.seaLevel + 0.5);
    doc.heights[c] = vr >= crater ? base + peak * Math.pow(1 - vr / r, 1.7) : base + rim - craterDepth * (1 - (vr / crater) ** 2);
  });
  const names = ['Mount Cinder', 'Ashcrown Peak', 'Mount Kael', 'Scoria Dome'];
  doc.volcano = { x: round(x), z: round(z), r, peak, crater, craterDepth, name: name ?? names[hashString(doc.seed) % names.length] };
  return doc.volcano;
}

// ------------------------------------------------------------------------------------------
// Templates

export const TEMPLATES = [
  { id: 'coastal', label: 'Coastal town', blurb: 'A small harbour town on an open coast, ready to extend.' },
  { id: 'valley', label: 'River valley', blurb: 'A river port between wooded hills.' },
  { id: 'island', label: 'Volcanic island', blurb: 'An island port under a volcano, with crater trails.' },
  { id: 'blank', label: 'Blank land', blurb: 'Flat, empty ground surrounded by sea. Shape everything yourself.' },
];

export function createMapDoc({ template = 'coastal', seed = 'map', name = null, size = 1600, density = 1 } = {}) {
  if (!TEMPLATES.some((t) => t.id === template)) template = 'coastal';
  if (!MAP_SIZES.includes(size)) size = 1600;
  const doc = emptyDoc({ name: name || TEMPLATES.find((t) => t.id === template).label, seed, size, density, template });
  const rng = subRng(doc.seed, 'map', template);
  const quarter = rng.int(0, 3);
  const seaAngle = (quarter * Math.PI) / 2;
  const dir = { x: Math.round(Math.cos(seaAngle)), z: Math.round(Math.sin(seaAngle)) };
  const scale = size / 1600;
  if (template === 'blank') {
    doc.heights.fill(6);
  } else {
    const side = rng.chance(0.5) ? 1 : -1;
    const volcano = template === 'island' ? { x: -dir.x * 360 - dir.z * side * 170, z: -dir.z * 360 + dir.x * side * 170, r: 190, peak: 135, crater: 34, craterDepth: 26 } : null;
    const t = createTerrain(`${doc.seed}#map`, { seaAngle, volcano, style: template });
    // smaller maps are the same geography drawn at a smaller scale
    for (let j = 0; j < GRID_N; j++) for (let i = 0; i < GRID_N; i++) {
      doc.heights[idx(i, j)] = scale === 1 ? t.heights[idx(i, j)] : heightAt(t, cellX(i) / scale, cellX(j) / scale) * Math.sqrt(scale);
    }
    if (volcano) {
      const names = ['Mount Cinder', 'Ashcrown Peak', 'Mount Kael', 'Scoria Dome'];
      doc.volcano = { x: round(volcano.x * scale), z: round(volcano.z * scale), r: Math.round(volcano.r * scale), peak: volcano.peak, crater: Math.round(volcano.crater * scale), craterDepth: volcano.craterDepth, name: rng.pick(names) };
    }
  }
  if (size < 1600 || template === 'blank') {
    const half = (template === 'blank' ? Math.min(size, 1500) : size) / 2;
    for (let j = 0; j < GRID_N; j++) for (let i = 0; i < GRID_N; i++) {
      const over = Math.max(Math.abs(cellX(i)), Math.abs(cellX(j))) - (half - 40);
      if (over <= 0) continue;
      const c = idx(i, j);
      const sea = -1 - Math.max(0, over - 40) * 0.12;
      doc.heights[c] = over >= 40 ? Math.min(doc.heights[c], sea) : doc.heights[c] + (Math.min(doc.heights[c], 0.4) - doc.heights[c]) * smooth(over / 40);
    }
  }
  if (template !== 'blank') seedTown(doc, rng, dir);
  return doc;
}

/** A small starter town near the shore so a new map is alive from the first playtest. */
function seedTown(doc, rng, dir) {
  const u = { x: -dir.z, z: dir.x };
  const H = (p) => docHeight(doc, p.x, p.z);
  const at = (c, a, b) => ({ x: c.x + u.x * a + dir.x * b, z: c.z + u.z * a + dir.z * b });
  // find a stretch of shore with gentle land behind it
  let best = null;
  for (let off = -300; off <= 300; off += 30) {
    let shore = null;
    for (let a = -doc.size / 2 + 60; a < doc.size / 2 - 20; a += 4) {
      const p = { x: u.x * off + dir.x * a, z: u.z * off + dir.z * a };
      if (H(p) > 1 && !shore) shore = 'land';
      if (shore === 'land' && H(p) <= 0) {
        shore = p;
        break;
      }
    }
    if (!shore || typeof shore === 'string') continue;
    const c = at(shore, 0, -125);
    const probe = [at(c, -150, 0), at(c, 150, 0), at(c, 0, -150), c, at(c, -150, -60), at(c, 150, -60)];
    if (probe.some((p) => H(p) < 1.5 || !inBounds(doc, p.x, p.z, 40))) continue;
    if (doc.volcano && Math.hypot(c.x - doc.volcano.x, c.z - doc.volcano.z) < doc.volcano.r + 160) continue;
    const rough = Math.max(...probe.map(H)) - Math.min(...probe.map(H)) + Math.abs(off) * 0.01;
    if (!best || rough < best.rough) best = { shore, c, rough };
  }
  if (!best) return;
  const { shore, c } = best;
  const tryPath = (kind, pts, name) => {
    try {
      return addPath(doc, kind, pts, name);
    } catch (err) {
      if (globalThis.__MAPDEBUG) console.log('path', name, err.message);
      return null;
    }
  };
  const names = rng.shuffle(ROAD_NAMES.filter((n) => n !== 'Quay Lane'));
  const road = (pts, name) => {
    gradeAlong(doc, pts, 36);
    return tryPath('road', pts, name);
  };
  road([at(c, -160, 0), at(c, -55, 0), c, at(c, 55, 0), at(c, 160, 0)], names[0]);
  road([c, at(c, 0, 96)], 'Quay Lane');
  road([c, at(c, 0, -85), at(c, 0, -170)], names[1]);
  const toward = (vx, vz) => rotToward(vx, vz);
  const tryBuild = (spec) => {
    try {
      const r = buildingRect({ ...spec, rot: spec.rot ?? 0 });
      if ([[r.x0, r.z0], [r.x1, r.z1], [r.x0, r.z1], [r.x1, r.z0]].every(([x, z]) => docHeight(doc, x, z) > 0.4)) flattenUnder(doc, r);
      return addBuilding(doc, spec);
    } catch (err) {
      if (globalThis.__MAPDEBUG) console.log('build', spec.kind, err.message);
      return null;
    }
  };
  const seaSide = toward(-dir.x, -dir.z); // buildings on the sea side face back toward the street
  const landSide = toward(dir.x, dir.z);
  const row = [
    [-132, 'house'], [-106, 'house'], [-80, 'house'], [-30, 'shop', 'grocer'], [30, 'shop', 'bakery'], [82, 'office'], [110, 'house'], [136, 'house'],
  ];
  for (const [a, kind, shopType] of row) tryBuild({ kind, shopType, ...at(c, a, 17), rot: seaSide });
  const row2 = [[-132, 'house'], [-106, 'house'], [-78, 'shop', 'cafe'], [-28, 'office'], [84, 'house'], [110, 'house'], [136, 'house']];
  for (const [a, kind, shopType] of row2) tryBuild({ kind, shopType, ...at(c, a, -17), rot: landSide });
  const east = toward(-u.x, -u.z);
  const west = toward(u.x, u.z);
  tryBuild({ kind: 'park', ...at(c, 38, -62), rot: east });
  tryBuild({ kind: 'school', ...at(c, -34, -128), rot: west });
  for (const b of [-55, -80]) tryBuild({ kind: 'house', ...at(c, -17, b), rot: west });
  for (const b of [-112, -138, -162]) tryBuild({ kind: 'house', ...at(c, 17, b), rot: east });
  for (const back of [-13, -17, -21, -26]) if (tryBuild({ kind: 'pier', ...at(shore, 0, back), rot: toward(dir.x, dir.z) })) break;
  // a headland light at the end of a shore trail
  for (const sgn of [1, -1]) {
    let spot = null;
    for (let a = 230; a <= 330 && !spot; a += 20) {
      for (let b = 40; b <= 130; b += 15) {
        const p = at(c, sgn * a, b);
        if (H(p) > 2 && H(at(p, 0, 22)) < 1.2 && checkBuilding(doc, { kind: 'lighthouse', x: p.x, z: p.z, rot: 0 }).ok) {
          spot = p;
          break;
        }
      }
    }
    if (!spot) continue;
    const light = tryBuild({ kind: 'lighthouse', ...spot, rot: toward(-sgn * u.x, -sgn * u.z) });
    if (light) {
      const f = frontDir(light.rot);
      tryPath('trail', [at(c, sgn * 160, 0), { x: (at(c, sgn * 160, 0).x + spot.x) / 2 + dir.x * 6, z: (at(c, sgn * 160, 0).z + spot.z) / 2 + dir.z * 6 }, { x: spot.x + f[0] * 9, z: spot.z + f[1] * 9 }], 'Lighthouse Trail');
      break;
    }
  }
  // woods and wildlife inland, gulls along the shore
  const woods = at(c, rng.chance(0.5) ? 190 : -190, -210);
  for (let j = 0; j < GRID_N; j++) for (let i = 0; i < GRID_N; i++) {
    const p = { x: cellX(i), z: cellX(j) };
    const k = idx(i, j);
    const h = H(p);
    if (h < 0.8) continue;
    const dw = Math.hypot(p.x - woods.x, p.z - woods.z) * (0.82 + 0.36 * ((hashString(`${doc.seed}|w|${Math.round(Math.atan2(p.z - woods.z, p.x - woods.x) * 5)}`) % 100) / 100));
    if (dw < 150 && !doc.buildings.some((b) => distToRect(p.x, p.z, buildingRect(b)) < 16)) {
      doc.biome[k] = BIOME.forest;
      if (dw > 105) doc.habitat[k] = 2;
    } else if (dw < 250 && dw > 165 && h > 2.5 && Math.hypot(p.x - c.x, p.z - c.z) > 215) doc.habitat[k] = 1;
    if (h < 2.6 && Math.hypot(p.x - shore.x, p.z - shore.z) < 260 && Math.hypot(p.x - shore.x, p.z - shore.z) > 50) doc.habitat[k] = 4;
  }
  if (doc.volcano) {
    const v = doc.volcano;
    const vd = Math.hypot(c.x - v.x, c.z - v.z);
    const foot = { x: v.x + ((c.x - v.x) / vd) * (v.r * 0.72), z: v.z + ((c.z - v.z) / vd) * (v.r * 0.72) };
    const start = at(c, 0, -170);
    const trail = tryPath('trail', [start, { x: (start.x + foot.x) / 2, z: (start.z + foot.z) / 2 }, foot], 'Crater Trail');
    const mon = trail && tryBuild({ kind: 'monument', x: foot.x + ((c.x - v.x) / vd) * -14, z: foot.z + ((c.z - v.z) / vd) * -14, rot: toward(c.x - v.x, c.z - v.z), name: `${v.name} Lookout` });
    void mon;
  }
}

// ------------------------------------------------------------------------------------------
// World

/** Build the simulation/render world from a map document. Does not modify the document. */
export function buildCustomWorld(doc) {
  const heights = new Float32Array(CELLS);
  for (let k = 0; k < CELLS; k++) heights[k] = doc.heights[k] - doc.seaLevel;
  const terrain = { seed: doc.seed, heights, style: 'custom' };
  const H = (x, z) => heightAt(terrain, x, z);
  const g = createGraph();
  const roads = createGraph();
  const info = { buildings: {}, bridges: [], unbuildable: [] };

  // --- buildings → plots (doors first, so paths can be split at their attachment points)
  const plots = [];
  const doors = {};
  let houseNo = 0;
  for (const b of doc.buildings) {
    const plot = plotFor(doc, b, H);
    plots.push(plot);
    doors[b.id] = plot.doorPt;
  }

  // --- path segments with building attachments
  const segs = [];
  for (const path of doc.paths) {
    for (let k = 1; k < path.nodes.length; k++) {
      const a = doc.nodes[path.nodes[k - 1]];
      const b = doc.nodes[path.nodes[k]];
      if (!a || !b) continue;
      segs.push({ path, k, aId: path.nodes[k - 1], bId: path.nodes[k], a, b, inserts: [] });
    }
  }
  const attach = {};
  for (const plot of plots) {
    const p = plot.doorPt;
    let best = null;
    for (const s of segs) {
      const pr = project(p, s.a, s.b);
      // a road right outside the door beats a slightly closer footpath
      const score = pr.d - (s.path.kind === 'road' ? 6 : 0);
      if (pr.d <= ACCESS_MAX && (!best || score < best.score)) best = { s, pr, score };
    }
    if (!best) {
      info.buildings[plot.id] = { attached: false };
      continue;
    }
    const { s, pr } = best;
    let nodeId;
    if (pr.t * pr.len < 3) nodeId = s.aId;
    else if ((1 - pr.t) * pr.len < 3) nodeId = s.bId;
    else {
      nodeId = `a:${plot.id}`;
      s.inserts.push({ t: pr.t, id: nodeId, x: pr.x, z: pr.z });
    }
    attach[plot.id] = { nodeId, path: s.path, x: pr.x, z: pr.z, seg: s, dist: pr.d };
    info.buildings[plot.id] = { attached: true, pathId: s.path.id, pathKind: s.path.kind, dist: pr.d };
  }

  // --- graphs
  const pedKind = { road: 'sidewalk', sidewalk: 'footpath', trail: 'trail' };
  const footbridges = [];
  for (const s of segs) {
    const isRoad = s.path.kind === 'road';
    const chain = [{ id: s.aId, x: s.a.x, z: s.a.z }, ...s.inserts.sort((p, q) => p.t - q.t || (p.id < q.id ? -1 : 1)), { id: s.bId, x: s.b.x, z: s.b.z }];
    for (const n of chain) {
      addNode(g, n.id, n.x, n.z, s.path.kind === 'trail' ? 'trail' : 'sidewalk', { district: 'main' });
      if (isRoad) addNode(roads, n.id, n.x, n.z, 'junction', { district: 'city' });
    }
    for (let c = 1; c < chain.length; c++) {
      const a = chain[c - 1];
      const b = chain[c];
      const label = isRoad ? `Sidewalk along ${s.path.name}` : s.path.name;
      addEdge(g, `pe:${s.path.id}:${s.k}:${c}`, a.id, b.id, pedKind[s.path.kind], { closable: true, label, district: 'main', roadside: isRoad, trail: s.path.kind === 'trail' ? s.path.id : undefined, path: s.path.id });
      const spans = waterSpans(a, b, H);
      if (isRoad) {
        const e = addEdge(roads, `re:${s.path.id}:${s.k}:${c}`, a.id, b.id, 'street', { name: s.path.name, closable: true, district: 'main', label: `${s.path.name} (road)`, path: s.path.id });
        e.pts = [{ x: a.x, z: a.z }, { x: b.x, z: b.z }];
        e.bridges = spans;
        e.bridge = spans.length > 0;
      } else for (const sp of spans) footbridges.push({ ...sp, width: PATH_KINDS[s.path.kind].width + 0.6 });
      for (const sp of spans) info.bridges.push({ ...sp, pathId: s.path.id, len: Math.hypot(sp.x1 - sp.x0, sp.z1 - sp.z0) });
    }
  }

  // --- entrances, places, parking
  const places = {};
  const spots = {};
  const homeSpot = {};
  const placeSpot = {};
  for (const plot of plots) {
    const p = plot.doorPt;
    const doorId = `d:${plot.id}`;
    addNode(g, doorId, p.x, p.z, 'door', { plot: plot.id, district: 'main' });
    plot.door = doorId;
    plot.entrance = doorId;
    const at = attach[plot.id];
    if (at) {
      addEdge(g, `e:${plot.id}`, at.nodeId, doorId, 'door', { closable: false, label: `Entrance to ${plot.name ?? 'building'}`, district: 'main' });
      plot.sidewalkNode = at.nodeId;
      plot.street = at.path.name;
      if (at.path.kind === 'road') {
        const L = Math.hypot(p.x - at.x, p.z - at.z) || 1;
        const sid = `${plot.id}:kerb`;
        const off = Math.min(4.6, L * 0.6);
        spots[sid] = {
          id: sid, x: at.x + ((p.x - at.x) / L) * off, z: at.z + ((p.z - at.z) / L) * off, rot: Math.atan2(at.seg.b.x - at.seg.a.x, at.seg.b.z - at.seg.a.z),
          roadNode: at.nodeId, pedNode: at.nodeId, placeId: plot.id, shared: plot.kind !== 'house',
        };
        if (plot.kind === 'house') homeSpot[plot.id] = sid;
        else placeSpot[plot.id] = sid;
      }
    }
    if (plot.kind === 'house') {
      houseNo++;
      plot.number = houseNo;
      plot.address = `${houseNo} ${plot.street ?? doc.name}`;
    } else plot.address = plot.street ? `${plot.name}, ${plot.street}` : plot.name;
    const place = placeFromPlot(plot);
    place.district = 'main';
    if (plot.spots) place.spots = plot.spots;
    if (plot.pier) place.pier = plot.pier;
    places[plot.id] = place;
  }

  // --- biome, vegetation, habitats
  const urban = new Uint8Array(CELLS);
  for (const plot of plots) for (const c of cellsNear(plot.rect, 3)) {
    const i = c % GRID_N;
    if (distToRect(cellX(i), cellX((c - i) / GRID_N), plot.rect) <= 3) urban[c] = 1;
  }
  const biome = new Uint8Array(CELLS);
  const v = doc.volcano;
  for (let j = 0; j < GRID_N; j++) for (let i = 0; i < GRID_N; i++) {
    const k = idx(i, j);
    const h = heights[k];
    let b;
    if (h < 0) b = BIOME.sea;
    else if (urban[k]) b = BIOME.urban;
    else if (doc.biome[k]) b = doc.biome[k];
    else {
      const vr = v ? Math.hypot(cellX(i) - v.x, cellX(j) - v.z) : Infinity;
      if (h < 2.2) b = BIOME.beach;
      else if (v && vr < v.r * 0.62) b = BIOME.volcanic;
      else if (v && vr < v.r * 1.02) b = BIOME.rock;
      else if (h > 38) b = BIOME.hills;
      else b = BIOME.grass;
    }
    biome[k] = b;
  }
  const allSegs = segs.map((s) => [s.a, s.b, PATH_KINDS[s.path.kind].width / 2 + 2.5]);
  const clearOf = (x, z) => !allSegs.some(([a, b, w]) => project({ x, z }, a, b).d < w) && !plots.some((p) => distToRect(x, z, p.rect) < 3.5);
  const trees = doc.trees.filter((t) => H(t.x, t.z) > 0.4).map((t) => ({ ...t }));
  for (let k = 0; k < CELLS && trees.length < 2600; k++) {
    if (biome[k] !== BIOME.forest) continue;
    const i = k % GRID_N;
    const j = (k - i) / GRID_N;
    const h = hashString(`${doc.seed}|t|${k}`);
    for (let n = 0; n < 2; n++) {
      const hx = ((h >>> (n * 8)) & 255) / 255;
      const hz = ((h >>> (n * 8 + 4)) & 255) / 255;
      if (n === 1 && (h & 3) === 0) continue;
      const x = cellX(i) + (hx - 0.5) * CELL;
      const z = cellX(j) + (hz - 0.5) * CELL;
      if (H(x, z) < 0.6 || slopeAt(terrain, x, z) > 1 || !clearOf(x, z)) continue;
      trees.push({ x, z, s: 0.85 + hx * 0.7, v: (h >>> 20) % 3 === 0 ? 0 : 1 });
    }
  }
  const bySpecies = { deer: [], rabbit: [], goat: [], gull: [] };
  const sp = { 1: 'deer', 2: 'rabbit', 3: 'goat', 4: 'gull' };
  const forestCells = [];
  for (let k = 0; k < CELLS; k++) {
    const b = biome[k];
    if (b === BIOME.forest && (k & 1) === 0) forestCells.push(k);
    const hab = sp[doc.habitat[k]];
    if (!hab) continue;
    const landOk = b !== BIOME.sea && b !== BIOME.urban && b !== BIOME.beach && (b !== BIOME.volcanic || hab === 'goat') && heights[k] > 0.8;
    const ok = hab === 'gull' ? b === BIOME.beach || b === BIOME.sea || b === BIOME.grass : landOk;
    if (ok) bySpecies[hab].push(k);
  }
  const groups = (n, max) => Math.min(max, Math.ceil(n / 45));
  const animalGroups = [['deer', groups(bySpecies.deer.length, 3)], ['rabbit', groups(bySpecies.rabbit.length, 3)], ['goat', groups(bySpecies.goat.length, 2)], ['gull', groups(bySpecies.gull.length, 2)]];

  // --- boats from the first pier with navigable water
  let boatRoute = [];
  let harbour = null;
  for (const plot of plots.filter((p) => p.kind === 'pier')) {
    harbour ??= { quay: plot.pier.a, pierEnd: plot.pier.b };
    const route = boatLoop(plot, H, doc);
    info.buildings[plot.id].navigable = !!route;
    if (route && !boatRoute.length) {
      boatRoute = route;
      harbour = { quay: plot.pier.a, pierEnd: plot.pier.b };
    }
  }

  // --- landmarks for the place browser, search and labels
  const bs = doc.buildings;
  const town = bs.length ? { x: bs.reduce((s, b) => s + b.x, 0) / bs.length, z: bs.reduce((s, b) => s + b.z, 0) / bs.length } : { x: 0, z: 0 };
  const landmarks = [
    { id: 'region', name: 'Whole map', kind: 'region', x: 0, z: 0, zoom: Math.max(700, doc.size * 0.95) },
    { id: 'town', name: doc.name, kind: 'city', x: town.x, z: town.z, zoom: 330 },
    ...plots.filter((p) => ['park', 'school', 'pier', 'lighthouse', 'monument'].includes(p.kind)).map((p) => ({
      id: p.id, name: p.name, kind: p.kind === 'pier' || p.kind === 'lighthouse' ? 'coast' : p.kind === 'monument' ? 'wild' : p.kind, x: p.center.x, z: p.center.z, zoom: 170, plot: p.id,
    })),
  ];
  if (v) landmarks.push({ id: 'volcano', name: v.name, kind: 'volcano', x: v.x, z: v.z, zoom: Math.max(380, v.r * 2.6) });
  const outings = plots.filter((p) => ['pier', 'lighthouse', 'monument'].includes(p.kind)).map((p) => [
    p.id, p.kind === 'pier' ? 2 : 1.5, p.kind === 'pier' ? `Watching the boats at ${p.name}` : `A walk out to ${p.name}`, [30, 70],
  ]);

  return {
    kind: 'region', version: 2, custom: true, seed: doc.seed, attempt: 0, style: 'custom', size: doc.size,
    names: { city: doc.name, suburbs: [], volcano: v?.name ?? null, forest: 'the woods', hills: 'the hills', beach: 'the shore', lake: null },
    terrain, volcano: v ? { ...v } : null, hazard: v ? { x: v.x, z: v.z, r: Math.round(v.r * 0.92) } : null,
    districts: [], plots, places, graph: g, roads, crossings: [], blocks: [], props: [], lanes: [], streets: [],
    lake: null, river: [], beach: null, harbour, trailhead: null, lookout: null,
    parking: { spots, lots: {}, homeSpot, rankSpot: {}, placeSpot },
    vegetation: { trees }, biome, BIOME, habitats: { grass: [...bySpecies.deer, ...bySpecies.goat], forest: forestCells, coast: bySpecies.gull, bySpecies },
    animalGroups, boatRoute, landmarks, outings, footbridges,
    driveFar: DRIVE_FAR, traffic: { cars: Math.min(4, Math.floor(roads.nodeOrder.length / 5)), vans: roads.nodeOrder.length >= 6 ? 1 : 0 },
    statusAreas: [{ id: 'town', name: doc.name, x: town.x, z: town.z }, ...(v ? [{ id: 'volcano', name: v.name, x: v.x, z: v.z }] : [])],
    density: doc.density, settings: { ...doc.settings }, paths: doc.paths.map((p) => ({ id: p.id, kind: p.kind, name: p.name, pts: pathPoints(doc, p) })),
    info,
  };
}

function waterSpans(a, b, H) {
  const out = [];
  let open = null;
  const ss = sampleSeg(a, b, 3);
  for (const s of ss) {
    const wet = H(s.x, s.z) < 0.4;
    if (wet && !open) open = { x0: s.x, z0: s.z };
    if (!wet && open) {
      out.push({ ...open, x1: s.x, z1: s.z });
      open = null;
    }
  }
  if (open) out.push({ ...open, x1: ss.at(-1).x, z1: ss.at(-1).z });
  return out;
}

function plotFor(doc, b, H) {
  const rect = buildingRect(b);
  const face = FACES[b.rot];
  const [fx, fz] = frontDir(b.rot);
  const rng = subRng(doc.seed, 'bld', b.id);
  const K = BUILDING_KINDS[b.kind];
  const depth = (b.rot % 2 ? K.w : K.d) / 2;
  const plot = { id: b.id, kind: b.kind, rect, face, name: b.name || K.label, custom: true, district: 'main', center: { x: b.x, z: b.z }, baseY: H(b.x, b.z), rot: b.rot };
  let door = { x: b.x + fx * depth, z: b.z + fz * depth };
  if (b.kind === 'house') {
    plot.building = houseBuilding(rect, face, rng);
    plot.name = null;
    plot.garden = { hedge: false, path: true };
    plot.residents = b.residents ?? null;
  } else if (b.kind === 'shop') {
    plot.shopType = SHOP_TYPES[b.shopType] ? b.shopType : 'grocer';
    plot.building = shopBuilding(rect, face, rng, SHOP_TYPES[plot.shopType].color);
  } else if (b.kind === 'office') {
    plot.building = officeBuilding(rect, face, rng, 0.5);
    plot.building.h = Math.max(1, Math.min(12, b.storeys ?? 3)) * 3.4;
    plot.jobs = Math.max(0, Math.min(40, b.jobs ?? 4));
  } else if (b.kind === 'school') {
    plot.building = schoolBuilding(rect, face, rng);
  } else if (b.kind === 'park') {
    plot.plaza = { x: b.x, z: b.z };
    plot.gates = [{ side: face, x: door.x, z: door.z }];
    plot.pond = { x: b.x - fz * 8 - fx * 6, z: b.z + fx * 8 - fz * 6, r: 3.6 };
    plot.playground = { x: b.x + fz * 8 - fx * 6, z: b.z - fx * 8 - fz * 6 };
    plot.feature = rng.pick(['fountain', 'bandstand']);
    plot.spots = Array.from({ length: 12 }, (_, k) => ({ x: b.x + Math.cos((k / 12) * Math.PI * 2) * 6.5, z: b.z + Math.sin((k / 12) * Math.PI * 2) * 6.5 }));
    plot.description = 'Public park — open all day';
  } else if (b.kind === 'pier') {
    const a = { x: b.x, z: b.z };
    const end = { x: b.x + fx * PIER_LENGTH, z: b.z + fz * PIER_LENGTH };
    plot.pier = { a, b: end };
    plot.spots = [0.25, 0.4, 0.55, 0.7, 0.85].map((t) => ({ x: a.x + (end.x - a.x) * t + fz * 1.4, z: a.z + (end.z - a.z) * t - fx * 1.4 }));
    plot.description = 'Pier — boats moor at the far end';
    door = { x: b.x - fx * depth, z: b.z - fz * depth };
  } else {
    plot.spots = Array.from({ length: 6 }, (_, k) => ({ x: b.x + fx * 6 + Math.cos(k * 1.05) * 3, z: b.z + fz * 6 + Math.sin(k * 1.05) * 3 }));
    plot.description = b.kind === 'lighthouse' ? 'Lighthouse — a favourite walk on dry days' : 'Monument — a quiet spot to visit';
  }
  if (plot.building?.door) door = { x: plot.building.door.x, z: plot.building.door.z };
  plot.doorPt = door;
  return plot;
}

function boatLoop(plot, H, doc) {
  const { a, b } = plot.pier;
  const L = Math.hypot(b.x - a.x, b.z - a.z);
  const d = { x: (b.x - a.x) / L, z: (b.z - a.z) / L };
  const n = { x: -d.z, z: d.x };
  const nav = (p) => inBounds(doc, p.x, p.z, 12) && H(p.x, p.z) < -2.2;
  const ok = (p, q) => sampleSeg(p, q, 6).every(nav);
  const tip = { x: b.x + d.x * 8, z: b.z + d.z * 8 };
  if (!nav(tip)) return null;
  const pt = (f, s) => ({ x: tip.x + d.x * f + n.x * s, z: tip.z + d.z * f + n.z * s });
  for (const k of [1, 0.75, 0.5, 0.33]) for (const sgn of [1, -1]) {
    const loop = [tip, pt(110 * k, 50 * k * sgn), pt(150 * k, 150 * k * sgn), pt(90 * k, 230 * k * sgn), pt(40 * k, 110 * k * sgn)];
    if (loop.every(nav) && loop.every((p, i) => ok(p, loop[(i + 1) % loop.length]))) return loop;
  }
  for (const f of [120, 70, 40]) if (ok(tip, pt(f, 0))) return [tip, pt(f, 0)];
  return null;
}

// ------------------------------------------------------------------------------------------
// Population

/** Households for every home, jobs at shops/workplaces/schools (nearest reachable adults first), cars. */
export function generateCustomPopulation(world) {
  const rng = subRng(world.seed, 'population');
  const houses = world.plots.filter((p) => p.kind === 'house').sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const comp = {};
  let cn = 0;
  for (const id of world.graph.nodeOrder) if (comp[id] === undefined) {
    for (const n of component(world.graph, id)) comp[n] = cn;
    cn++;
  }
  const rcomp = {};
  for (const id of world.roads.nodeOrder) if (rcomp[id] === undefined) {
    for (const n of component(world.roads, id)) rcomp[n] = cn;
    cn++;
  }
  const spotOf = (plot) => world.parking.spots[world.parking.homeSpot[plot.id] ?? world.parking.placeSpot[plot.id]];
  const reachable = (a, b) => {
    if (a.sidewalkNode && b.sidewalkNode && comp[a.entrance] === comp[b.entrance]) return true;
    const sa = spotOf(a);
    const sb = spotOf(b);
    return !!(sa && sb && rcomp[sa.roadNode] === rcomp[sb.roadNode]);
  };
  const dist = (a, b) => Math.hypot(a.center.x - b.center.x, a.center.z - b.center.z);
  const usedNames = new Set();
  const surnames = rng.shuffle(SURNAMES);
  const households = [];
  const residents = [];
  let rid = 0;
  houses.forEach((house, k) => {
    const surname = surnames[k % surnames.length];
    const hh = { id: `h${k}`, surname, homeId: house.id, members: [] };
    const size = house.residents ?? Math.max(1, Math.min(5, Math.round(rng.pick([1, 2, 2, 3, 3, 4]) * (world.density ?? 1))));
    const comp2 = [];
    if (size === 1) comp2.push(rng.chance(0.3) ? 'senior' : 'adult');
    else if (size === 2) comp2.push('adult', rng.chance(0.25) ? 'senior' : rng.chance(0.2) ? 'child' : 'adult');
    else {
      comp2.push('adult', 'adult');
      for (let c = 2; c < size; c++) comp2.push(c === 4 && rng.chance(0.5) ? 'senior' : 'child');
    }
    for (const kind of comp2) {
      let first;
      let tries = 0;
      do first = rng.pick(FIRST_NAMES);
      while ((usedNames.has(`${first} ${surname}`) || (tries < 6 && usedNames.has(first))) && tries++ < 40);
      usedNames.add(first);
      usedNames.add(`${first} ${surname}`);
      const age = kind === 'senior' ? rng.int(66, 88) : kind === 'child' ? rng.int(6, 17) : rng.int(22, 63);
      const r = {
        id: `r${rid++}`, first, surname, name: `${first} ${surname}`, age, householdId: hh.id, homeId: house.id,
        role: kind === 'senior' ? 'retiree' : kind === 'child' ? 'student' : 'unassigned', workplaceId: null, schoolId: null, shift: null,
        traits: { park: rng.float(0, 1), coffee: rng.float(0, 1), early: rng.int(-10, 10), walkJitter: rng.float(0.92, 1.08) },
      };
      hh.members.push(r.id);
      residents.push(r);
    }
    households.push(hh);
  });
  const homeOf = Object.fromEntries(houses.map((h) => [h.id, h]));
  const nearest = (r, kind) => world.plots.filter((p) => p.kind === kind && reachable(homeOf[r.homeId], p)).sort((a, b) => dist(homeOf[r.homeId], a) - dist(homeOf[r.homeId], b))[0] ?? null;
  for (const r of residents) {
    if (r.role === 'student') r.schoolId = nearest(r, 'school')?.id ?? null;
    const park = world.plots.filter((p) => p.kind === 'park' && p.sidewalkNode && comp[p.entrance] === comp[homeOf[r.homeId].entrance]).sort((a, b) => dist(homeOf[r.homeId], a) - dist(homeOf[r.homeId], b))[0];
    r.parkId = park?.id ?? null;
  }
  // jobs
  const jobs = [];
  const students = residents.filter((r) => r.schoolId);
  for (const p of world.plots) {
    if (p.kind === 'shop') {
      const staff = Math.max(1, SHOP_TYPES[p.shopType].staff);
      for (let k = 0; k < staff; k++) jobs.push({ plot: p, role: 'worker', shift: { kind: staff > 1 ? (k === 0 ? 'early' : 'late') : 'full', offDay: k }, rank: k });
    } else if (p.kind === 'office') {
      for (let k = 0; k < (p.jobs ?? 4); k++) jobs.push({ plot: p, role: 'worker', title: 'Works at', shift: { kind: 'office' }, rank: k });
    } else if (p.kind === 'school') {
      const n = Math.min(4, 1 + Math.ceil(students.filter((s) => s.schoolId === p.id).length / 8));
      for (let k = 0; k < n; k++) jobs.push({ plot: p, role: 'teacher', shift: { kind: 'school' }, rank: k });
    }
  }
  const adults = residents.filter((r) => r.role === 'unassigned');
  const pairs = [];
  jobs.forEach((job, j) => {
    for (const a of adults) if (reachable(homeOf[a.homeId], job.plot)) pairs.push({ j, a, d: dist(homeOf[a.homeId], job.plot) + job.rank * 90 });
  });
  pairs.sort((p, q) => p.d - q.d || p.j - q.j || (p.a.id < q.a.id ? -1 : 1));
  const taken = new Set();
  const maxEmployed = Math.ceil(adults.length * 0.8);
  let employed = 0;
  for (const { j, a } of pairs) {
    if (employed >= maxEmployed) break;
    if (taken.has(j) || a.role !== 'unassigned') continue;
    const job = jobs[j];
    taken.add(j);
    a.role = job.role;
    a.workplaceId = job.plot.id;
    a.shift = { ...job.shift };
    if (job.title) a.title = `${job.title} ${job.plot.name}`;
    employed++;
  }
  for (const a of adults) if (a.role === 'unassigned') a.role = 'homemaker';
  // cars: one per household on a road, driven by whoever has the longest trip to work
  const byId = Object.fromEntries(residents.map((r) => [r.id, r]));
  const plotById = Object.fromEntries(world.plots.map((p) => [p.id, p]));
  for (const hh of households) {
    if (!world.parking.homeSpot[hh.homeId]) continue;
    const grown = hh.members.map((m) => byId[m]).filter((r) => r.age >= 18);
    if (!grown.length) continue;
    const far = grown.filter((r) => r.workplaceId && dist(homeOf[hh.homeId], plotById[r.workplaceId]) > world.driveFar)
      .sort((a, b) => dist(homeOf[hh.homeId], plotById[b.workplaceId]) - dist(homeOf[hh.homeId], plotById[a.workplaceId]))[0];
    if (!far && !rng.chance(0.45)) continue;
    const owner = far ?? grown[0];
    hh.carOwner = owner.id;
    owner.drives = true;
  }
  for (const r of residents) r.color = PERSON_COLORS[r.role] ?? '#777';
  return { households, residents };
}

/** Start time (game seconds) a playtest of this map begins at. */
export function docStartTime(doc) {
  return 7 * DAY + (doc.settings.startDay ?? 0) * DAY + (doc.settings.startTime ?? hm(7, 30));
}
