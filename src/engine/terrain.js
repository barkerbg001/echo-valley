// Heightfield terrain: seeded noise, coast, volcano, flattening and sampling helpers.
import { hashString } from './rng.js';

export const REGION_SIZE = 1600; // world units (≈ metres), centred on the origin
export const CELL = 10;
export const GRID_N = REGION_SIZE / CELL + 1; // vertices per side
export const HALF = REGION_SIZE / 2;

function lattice(seedHash, ix, iz) {
  let h = seedHash ^ Math.imul(ix, 374761393) ^ Math.imul(iz, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export function valueNoise(seedHash, x, z) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const sx = fx * fx * (3 - 2 * fx);
  const sz = fz * fz * (3 - 2 * fz);
  const a = lattice(seedHash, ix, iz);
  const b = lattice(seedHash, ix + 1, iz);
  const c = lattice(seedHash, ix, iz + 1);
  const d = lattice(seedHash, ix + 1, iz + 1);
  return (a + (b - a) * sx) + ((c + (d - c) * sx) - (a + (b - a) * sx)) * sz;
}

export function fbm(seedHash, x, z, octaves = 4) {
  let amp = 1;
  let freq = 1;
  let sum = 0;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += amp * (valueNoise(seedHash + o * 1013, x * freq, z * freq) * 2 - 1);
    norm += amp;
    amp *= 0.5;
    freq *= 2.03;
  }
  return sum / norm;
}

/** Terrain object: heights on a GRID_N² vertex grid, plus biome tags per vertex. */
export function createTerrain(seed, { seaAngle, volcano = null, style = 'coastal' }) {
  const sh = hashString(`${seed}|terrain`);
  const island = style === 'island';
  const valley = style === 'valley';
  const heights = new Float32Array(GRID_N * GRID_N);
  const dirX = Math.cos(seaAngle);
  const dirZ = Math.sin(seaAngle);
  const coastAt = (perp) => (valley ? 210 : 330) + 75 * fbm(sh + 7, perp / 320, 0.5, 2) + 22 * fbm(sh + 9, perp / 80, 3.1, 2);
  // valley: the "sea" is a broad river with a far bank; island: land ends at a wobbly radius
  const riverWidth = (perp) => 300 + 34 * fbm(sh + 31, perp / 260, 1.7, 2);
  const islandR = (x, z) => {
    const d = Math.hypot(x, z) || 1;
    return 705 + 70 * fbm(sh + 21, (x / d) * 1.6, (z / d) * 1.6, 2);
  };
  for (let j = 0; j < GRID_N; j++) {
    for (let i = 0; i < GRID_N; i++) {
      const x = -HALF + i * CELL;
      const z = -HALF + j * CELL;
      const along = x * dirX + z * dirZ; // distance toward the sea
      const perp = -x * dirZ + z * dirX;
      let inland = coastAt(perp) - along; // >0 on land
      let far = 0;
      if (island) inland = Math.min(inland, islandR(x, z) - Math.hypot(x, z));
      if (valley && inland < 0) {
        far = -inland - riverWidth(perp);
        if (far > 0) inland = far;
        else inland = Math.max(inland, far); // depth follows the nearer bank
      }
      let h;
      if (inland > 0) {
        const amp = far > 0 ? 95 : valley ? 68 : 55;
        const hill = Math.max(far > 0 ? 0.25 : 0, fbm(sh, x / 260, z / 260, 4)) * amp * Math.min(1, inland / (far > 0 ? 160 : 350));
        const rough = fbm(sh + 3, x / 70, z / 70, 3) * 3;
        h = Math.min(inland * 0.045, 40) + hill + rough + 0.6;
        if (inland < 40) h = Math.min(h, 0.6 + inland * 0.05); // gentle beach slope
      } else {
        h = Math.max(-28, inland * 0.11) - 0.4;
      }
      // Volcano cone with crater
      const vr = volcano ? Math.hypot(x - volcano.x, z - volcano.z) : Infinity;
      if (vr < (volcano?.r ?? 0)) {
        const rimK = 1 - volcano.crater / volcano.r;
        const rim = volcano.peak * Math.pow(rimK, 1.7);
        if (vr >= volcano.crater) h += volcano.peak * Math.pow(1 - vr / volcano.r, 1.7);
        else h += rim - volcano.craterDepth * (1 - (vr / volcano.crater) ** 2);
      }
      heights[j * GRID_N + i] = h;
    }
  }
  return { seed, heights, dirX, dirZ, coastAt, style };
}

export function idx(i, j) {
  return j * GRID_N + i;
}
export function toCell(x) {
  return Math.round((x + HALF) / CELL);
}
export function cellX(i) {
  return -HALF + i * CELL;
}

/** Bilinear height sample. */
export function heightAt(t, x, z) {
  const fx = (x + HALF) / CELL;
  const fz = (z + HALF) / CELL;
  const i = Math.max(0, Math.min(GRID_N - 2, Math.floor(fx)));
  const j = Math.max(0, Math.min(GRID_N - 2, Math.floor(fz)));
  const u = Math.max(0, Math.min(1, fx - i));
  const v = Math.max(0, Math.min(1, fz - j));
  const h = t.heights;
  const a = h[idx(i, j)];
  const b = h[idx(i + 1, j)];
  const c = h[idx(i, j + 1)];
  const d = h[idx(i + 1, j + 1)];
  return a * (1 - u) * (1 - v) + b * u * (1 - v) + c * (1 - u) * v + d * u * v;
}

export function slopeAt(t, x, z) {
  const e = CELL * 0.5;
  const dx = heightAt(t, x + e, z) - heightAt(t, x - e, z);
  const dz = heightAt(t, x, z + e) - heightAt(t, x, z - e);
  return Math.hypot(dx, dz) / (2 * e);
}

/** Flatten a rectangle to a plateau, blending smoothly over `blend` units. */
export function flattenRect(t, rect, level, blend = 45) {
  for (let j = 0; j < GRID_N; j++) {
    for (let i = 0; i < GRID_N; i++) {
      const x = cellX(i);
      const z = cellX(j);
      const dx = Math.max(rect.x0 - x, 0, x - rect.x1);
      const dz = Math.max(rect.z0 - z, 0, z - rect.z1);
      const d = Math.hypot(dx, dz);
      if (d >= blend) continue;
      const k = d <= 0 ? 1 : 1 - smooth(d / blend);
      const k2 = idx(i, j);
      t.heights[k2] = t.heights[k2] * (1 - k) + level * k;
    }
  }
}

export function smooth(x) {
  const c = Math.max(0, Math.min(1, x));
  return c * c * (3 - 2 * c);
}

/** Average height over a rectangle (sampled on the grid). */
export function meanHeight(t, rect) {
  let s = 0;
  let n = 0;
  for (let z = rect.z0; z <= rect.z1; z += CELL) for (let x = rect.x0; x <= rect.x1; x += CELL) {
    s += heightAt(t, x, z);
    n++;
  }
  return n ? s / n : 0;
}

export function inRegion(x, z, margin = 0) {
  return x > -HALF + margin && x < HALF - margin && z > -HALF + margin && z < HALF - margin;
}
