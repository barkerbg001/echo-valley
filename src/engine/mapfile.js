// Versioned Uniseed files: custom maps and seeded worlds. Export, import and strict validation.
import { emptyDoc, structOf, CELLS, MAP_FORMAT, MAP_SIZES, BUILDING_KINDS, PATH_KINDS } from './custommap.js';
import { SHOP_TYPES } from './catalog.js';

export const FILE_FORMAT = 'uniseed-map';
export const WORLD_FORMAT = 'uniseed-world';
export const FILE_VERSION = 1;
export const MAX_FILE_BYTES = 4 * 1024 * 1024;
export const FILE_EXTENSION = '.uniseed.json';
const LIMITS = { nodes: 4000, paths: 800, buildings: 600, trees: 6000, name: 60 };

export class MapFileError extends Error {
  constructor(message, code = 'invalid') {
    super(message);
    this.name = 'MapFileError';
    this.code = code; // 'too-large' | 'not-json' | 'not-uniseed' | 'unsupported' | 'invalid'
  }
}

function toBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function fromBase64(str, what) {
  let bin;
  try {
    bin = atob(str);
  } catch {
    throw new MapFileError(`The ${what} data is damaged`);
  }
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Serialise a map document to a JSON string. Heights are stored as centimetres (int16). */
export function encodeMap(doc, { thumbnail = null } = {}) {
  const cm = new Int16Array(CELLS);
  for (let k = 0; k < CELLS; k++) cm[k] = Math.max(-32000, Math.min(32000, Math.round(doc.heights[k] * 100)));
  return JSON.stringify({
    format: FILE_FORMAT, version: FILE_VERSION, app: 'Uniseed', exportedAt: new Date().toISOString(),
    map: { ...structOf(doc), cells: CELLS, heights: toBase64(new Uint8Array(cm.buffer)), biome: toBase64(doc.biome), habitat: toBase64(doc.habitat) },
    thumbnail,
  });
}

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const inMap = (v) => isNum(v) && Math.abs(v) <= 800;

/** Parse and validate a map file. Returns { doc, name }. Throws MapFileError with a clear message. */
export function decodeMap(text) {
  if (typeof text !== 'string') throw new MapFileError('That file could not be read as text', 'not-json');
  if (text.length > MAX_FILE_BYTES) throw new MapFileError(`That file is too large (${(text.length / 1048576).toFixed(1)} MB; the limit is ${MAX_FILE_BYTES / 1048576} MB)`, 'too-large');
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new MapFileError('That file is not valid JSON — it may be damaged or not a Uniseed file', 'not-json');
  }
  if (!data || typeof data !== 'object' || data.format !== FILE_FORMAT) {
    throw new MapFileError(data?.format === WORLD_FORMAT ? 'That is a Uniseed world file, not a map — import it from My Worlds' : 'That is not a Uniseed map file', 'not-uniseed');
  }
  if (!Number.isInteger(data.version) || data.version < 1) throw new MapFileError('The file has no valid version number');
  if (data.version > FILE_VERSION) throw new MapFileError(`This map was made with a newer version of Uniseed (file version ${data.version}; this app reads up to ${FILE_VERSION})`, 'unsupported');
  const m = data.map;
  if (!m || typeof m !== 'object') throw new MapFileError('The file has no map data');
  if (m.cells !== CELLS) throw new MapFileError('The terrain grid has an unsupported size', 'unsupported');
  const bad = (what) => {
    throw new MapFileError(`The file has invalid ${what}`);
  };
  const doc = emptyDoc();
  doc.format = MAP_FORMAT;
  if (typeof m.name !== 'string' || !m.name.trim()) bad('map name');
  doc.name = m.name.trim().slice(0, LIMITS.name);
  doc.seed = String(m.seed ?? 'map').slice(0, 60);
  doc.size = MAP_SIZES.includes(m.size) ? m.size : 1600;
  doc.density = isNum(m.density) ? Math.max(0.4, Math.min(2, m.density)) : 1;
  doc.template = typeof m.template === 'string' ? m.template.slice(0, 20) : 'blank';
  doc.seaLevel = isNum(m.seaLevel) ? Math.max(-30, Math.min(60, m.seaLevel)) : bad('sea level');
  const hb = fromBase64(String(m.heights ?? ''), 'terrain');
  if (hb.length !== CELLS * 2) bad('terrain heights');
  const cm = new Int16Array(hb.buffer, 0, CELLS);
  for (let k = 0; k < CELLS; k++) doc.heights[k] = cm[k] / 100;
  for (const layer of ['biome', 'habitat']) {
    const b = fromBase64(String(m[layer] ?? ''), layer);
    if (b.length !== CELLS) bad(`${layer} layer`);
    const max = layer === 'biome' ? 8 : 4;
    for (let k = 0; k < CELLS; k++) doc[layer][k] = b[k] <= max ? b[k] : 0;
  }
  if (!m.nodes || typeof m.nodes !== 'object' || Array.isArray(m.nodes)) bad('junction list');
  const nodeIds = Object.keys(m.nodes);
  if (nodeIds.length > LIMITS.nodes) bad('junction count (too many)');
  for (const id of nodeIds) {
    const n = m.nodes[id];
    if (!/^n\d+$/.test(id) || !n || !inMap(n.x) || !inMap(n.z)) bad('junction');
    doc.nodes[id] = { x: n.x, z: n.z };
  }
  if (!Array.isArray(m.paths) || m.paths.length > LIMITS.paths) bad('path list');
  const ids = new Set();
  for (const p of m.paths) {
    if (!p || typeof p.id !== 'string' || ids.has(p.id) || !PATH_KINDS[p.kind] || !Array.isArray(p.nodes) || p.nodes.length < 2 || p.nodes.length > 400) bad('path');
    if (p.nodes.some((id) => !doc.nodes[id])) bad('path (it references a missing junction)');
    ids.add(p.id);
    doc.paths.push({ id: p.id, kind: p.kind, nodes: p.nodes.slice(), name: String(p.name ?? PATH_KINDS[p.kind].label).slice(0, LIMITS.name) });
  }
  if (!Array.isArray(m.buildings) || m.buildings.length > LIMITS.buildings) bad('building list');
  for (const b of m.buildings) {
    if (!b || typeof b.id !== 'string' || ids.has(b.id) || !BUILDING_KINDS[b.kind] || !inMap(b.x) || !inMap(b.z) || ![0, 1, 2, 3].includes(b.rot)) bad('building');
    ids.add(b.id);
    const out = { id: b.id, kind: b.kind, x: b.x, z: b.z, rot: b.rot, name: String(b.name ?? '').slice(0, LIMITS.name) };
    if (b.kind === 'shop') out.shopType = SHOP_TYPES[b.shopType] ? b.shopType : 'grocer';
    if (b.kind === 'office') {
      out.jobs = isNum(b.jobs) ? Math.max(0, Math.min(40, Math.round(b.jobs))) : 4;
      out.storeys = isNum(b.storeys) ? Math.max(1, Math.min(12, Math.round(b.storeys))) : 3;
    }
    if (b.kind === 'house' && isNum(b.residents)) out.residents = Math.max(1, Math.min(5, Math.round(b.residents)));
    doc.buildings.push(out);
  }
  if (!Array.isArray(m.trees) || m.trees.length > LIMITS.trees) bad('tree list');
  for (const t of m.trees) {
    if (!t || !inMap(t.x) || !inMap(t.z)) bad('tree');
    doc.trees.push({ x: t.x, z: t.z, s: isNum(t.s) ? Math.max(0.4, Math.min(2.5, t.s)) : 1, v: t.v === 0 ? 0 : 1 });
  }
  if (m.volcano != null) {
    const v = m.volcano;
    if (!inMap(v.x) || !inMap(v.z) || !isNum(v.r) || v.r < 40 || v.r > 400 || !isNum(v.peak) || !isNum(v.crater)) bad('volcano');
    doc.volcano = { x: v.x, z: v.z, r: v.r, peak: v.peak, crater: Math.max(5, Math.min(v.r * 0.5, v.crater)), craterDepth: isNum(v.craterDepth) ? v.craterDepth : 20, name: String(v.name ?? 'Volcano').slice(0, LIMITS.name) };
  }
  const s = m.settings ?? {};
  doc.settings = {
    startDay: [0, 1, 2, 3, 4, 5, 6].includes(s.startDay) ? s.startDay : 0,
    startTime: isNum(s.startTime) ? Math.max(0, Math.min(86399, Math.round(s.startTime))) : 27000,
    weather: ['seeded', 'clear', 'storm'].includes(s.weather) ? s.weather : 'seeded',
    scenario: ['none', 'eruption'].includes(s.scenario) ? s.scenario : 'none',
  };
  let maxId = 0;
  for (const id of [...nodeIds, ...ids]) maxId = Math.max(maxId, Number(id.replace(/^\D+/, '')) || 0);
  doc.nextId = Math.max(isNum(m.nextId) ? Math.round(m.nextId) : 1, maxId + 1);
  return { doc, name: doc.name, thumbnail: typeof data.thumbnail === 'string' && data.thumbnail.startsWith('data:image/') && data.thumbnail.length < 200000 ? data.thumbnail : null };
}

/** Seed-based worlds (planets and generated regions) export as a small recipe plus the player's own data. */
export function encodeWorld(world) {
  const { kind, name, seed, style, placemarks = [], tours = [], favourites = [], overlay = null } = world;
  return JSON.stringify({ format: WORLD_FORMAT, version: FILE_VERSION, app: 'Uniseed', exportedAt: new Date().toISOString(), world: { kind, name, seed, style: style ?? null, placemarks, tours, favourites, overlay } });
}

export function decodeWorld(text) {
  if (typeof text !== 'string' || text.length > MAX_FILE_BYTES) throw new MapFileError('That file is too large or unreadable', 'too-large');
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new MapFileError('That file is not valid JSON — it may be damaged or not a Uniseed file', 'not-json');
  }
  if (data?.format !== WORLD_FORMAT) throw new MapFileError('That is not a Uniseed world file', 'not-uniseed');
  if (!Number.isInteger(data.version) || data.version > FILE_VERSION) throw new MapFileError(`This world was made with a newer version of Uniseed (file version ${data.version})`, 'unsupported');
  const w = data.world;
  if (!w || !['planet', 'region', 'world'].includes(w.kind) || typeof w.seed !== 'string' || !w.seed.trim()) throw new MapFileError('The file has invalid world data');
  const list = (a, max) => (Array.isArray(a) ? a.slice(0, max).filter((x) => x && typeof x === 'object') : []);
  return {
    kind: w.kind, name: String(w.name ?? 'Imported world').slice(0, 60), seed: w.seed.trim().slice(0, 60), style: ['coastal', 'island', 'valley'].includes(w.style) ? w.style : null,
    placemarks: list(w.placemarks, 200).filter((p) => isNum(p.lat) && isNum(p.lon)).map((p) => ({ id: String(p.id ?? `pm${Math.abs(p.lat * 1000 | 0)}`), name: String(p.name ?? 'Placemark').slice(0, 60), lat: p.lat, lon: p.lon, regionId: typeof p.regionId === 'string' ? p.regionId : null, x: isNum(p.x) ? p.x : null, z: isNum(p.z) ? p.z : null })),
    tours: list(w.tours, 30).filter((t) => Array.isArray(t.stops)).map((t) => ({ id: String(t.id ?? 'tour'), name: String(t.name ?? 'Tour').slice(0, 60), stops: t.stops.slice(0, 40).filter((s) => s && typeof s === 'object') })),
    favourites: list(w.favourites, 100),
    overlay: w.overlay && Array.isArray(w.overlay.roads) ? w.overlay : null, // road edits on a continuous planet (validated when opened)
  };
}

/** Sniff which kind of Uniseed file a text is, without fully validating it. */
export function fileKind(text) {
  try {
    const f = JSON.parse(text)?.format;
    return f === FILE_FORMAT ? 'map' : f === WORLD_FORMAT ? 'world' : null;
  } catch {
    return null;
  }
}
