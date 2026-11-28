// One coordinate model for the whole planet.
//
// The surface is charted with a Mercator projection onto a square plane W × W metres:
//   x: 0 … W eastward, wrapping at the antimeridian (lon ±180° is x = 0 ≡ W)
//   z: −W/2 (≈ 85.05° N) … +W/2 (≈ 85.05° S), south-positive like every local scene in the app
// Terrain is defined on the sphere (sampled through lat/lon → unit vector), so the globe and the
// ground are the same function; the chart only decides where a sample sits. Mercator is conformal:
// shapes and directions are true everywhere, and one chart metre is cos(latitude) true metres.
// Beyond ±85.05° the chart ends: the polar caps are ice and travel stops at the ice edge (ZLIM).
export const CHUNK = 384; // metres per finest tile
export const LEVEL = 10; // finest tile level: 2^10 tiles across the world
export const CHUNKS = 1 << LEVEL;
export const W = CHUNK * CHUNKS; // 393,216 m around the equator
export const R = W / (2 * Math.PI); // ≈ 62,583 m
export const CELLS = 32; // terrain cells per tile edge
export const CELL = CHUNK / CELLS; // 12 m at the finest level
export const ZLIM = W / 2 - 2 * CHUNK; // how far toward a pole you can travel
export const GENERATOR_VERSION = 1;
const DEG = Math.PI / 180;

export const wrapX = (x) => ((x % W) + W) % W;
/** Shortest signed east-west offset from a to b (handles the seam). */
export const dx = (a, b) => {
  const d = ((b - a) % W + W) % W;
  return d > W / 2 ? d - W : d;
};
export const dist = (ax, az, bx, bz) => Math.hypot(dx(ax, bx), bz - az);
export const clampZ = (z) => Math.max(-ZLIM, Math.min(ZLIM, z));

export function toLatLon(x, z) {
  return { lat: (2 * Math.atan(Math.exp(-z / R)) - Math.PI / 2) / DEG, lon: (wrapX(x) / W - 0.5) * 360 };
}

export function fromLatLon(lat, lon) {
  const la = Math.max(-85.05, Math.min(85.05, lat)) * DEG;
  return { x: wrapX((lon / 360 + 0.5) * W), z: -R * Math.log(Math.tan(Math.PI / 4 + la / 2)) };
}

/** Unit vector on the sphere for a chart point (same axes as the globe: y is the polar axis). */
export function toVec(x, z, out = {}) {
  const lat = 2 * Math.atan(Math.exp(-z / R)) - Math.PI / 2;
  const lon = (wrapX(x) / W - 0.5) * 2 * Math.PI;
  const c = Math.cos(lat);
  out.x = c * Math.sin(lon);
  out.y = Math.sin(lat);
  out.z = c * Math.cos(lon);
  out.lat = lat / DEG;
  return out;
}

/** Tile addressing: level L has 2^L tiles across; (i, j) wraps in i. */
export const tileSize = (level) => W / (1 << level);
export const tileId = (level, i, j) => `${level}/${((i % (1 << level)) + (1 << level)) % (1 << level)}/${j}`;
export const chunkOf = (x, z) => ({ i: Math.floor(wrapX(x) / CHUNK), j: Math.floor((z + W / 2) / CHUNK) });
export const chunkId = (x, z) => {
  const c = chunkOf(x, z);
  return tileId(LEVEL, c.i, c.j);
};

export function formatCoord(x, z) {
  const g = toLatLon(x, z);
  const f = (v, p, n) => `${Math.abs(v).toFixed(3)}°${v >= 0 ? p : n}`;
  return `${f(g.lat, 'N', 'S')} ${f(g.lon, 'E', 'W')}`;
}
