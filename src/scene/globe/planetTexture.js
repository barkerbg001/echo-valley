// Original procedural imagery for the globe: an equirectangular colour map painted from the
// planet's seeded height field, a 2D thumbnail, and small top-down images of regions.
import { planetHeight, planetColor } from '../../engine/planet.js';

/** Direction for a texel, matching THREE.SphereGeometry's UV layout (so no seams or flips). */
function texelDir(u, v) {
  const phi = u * Math.PI * 2;
  const theta = v * Math.PI; // 0 at the north pole
  const s = Math.sin(theta);
  return { x: -Math.cos(phi) * s, y: Math.cos(theta), z: Math.sin(phi) * s };
}

/**
 * Paint the planet into `canvas` (width × width/2). Yields to the browser between bands so the
 * page stays responsive; `onBand` fires after each band so a texture can refresh progressively.
 */
export async function paintPlanet(planet, canvas, width, { onBand = null, signal = null } = {}) {
  const height = width / 2;
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  const oct = width >= 2048 ? 6 : 5;
  const band = 16;
  for (let y0 = 0; y0 < height; y0 += band) {
    if (signal?.aborted) return false;
    const rows = Math.min(band, height - y0);
    const img = ctx.createImageData(width, rows);
    for (let r = 0; r < rows; r++) {
      const v = (y0 + r + 0.5) / height;
      const lat = 90 - v * 180;
      for (let x = 0; x < width; x++) {
        const d = texelDir((x + 0.5) / width, v);
        const h = planetHeight(planet, d, oct);
        // cheap relief: compare with a point nudged toward the light
        const h2 = planetHeight(planet, { x: d.x + 0.012, y: d.y + 0.008, z: d.z }, 4);
        const shade = h > 0 ? Math.max(-0.22, Math.min(0.22, (h - h2) * 2.6)) : 0;
        const c = planetColor(h, lat, shade);
        const k = (r * width + x) * 4;
        img.data[k] = c[0];
        img.data[k + 1] = c[1];
        img.data[k + 2] = c[2];
        img.data[k + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, y0);
    onBand?.((y0 + rows) / height);
    await new Promise((res) => setTimeout(res, 0));
  }
  return true;
}

/** Small picture of the planet (orthographic disc) for the world library. */
export function planetThumbnail(planet, px = 96) {
  const c = document.createElement('canvas');
  c.width = px;
  c.height = px;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(px, px);
  const lon0 = (planet.regions[0]?.lon ?? 0) * (Math.PI / 180);
  for (let y = 0; y < px; y++) for (let x = 0; x < px; x++) {
    const nx = ((x + 0.5) / px) * 2 - 1;
    const ny = 1 - ((y + 0.5) / px) * 2;
    const rr = nx * nx + ny * ny;
    const k = (y * px + x) * 4;
    if (rr > 0.94) continue;
    const nz = Math.sqrt(1 - rr / 0.94);
    const sx = nx / Math.sqrt(0.94);
    const sy = ny / Math.sqrt(0.94);
    const d = { x: sx * Math.cos(lon0) + nz * Math.sin(lon0), y: sy, z: -sx * Math.sin(lon0) + nz * Math.cos(lon0) };
    const h = planetHeight(planet, d, 4);
    const light = 0.62 + 0.5 * Math.max(0, sx * -0.5 + sy * 0.4 + nz * 0.75);
    const col = planetColor(h, Math.asin(d.y) * 57.2958);
    img.data[k] = col[0] * light;
    img.data[k + 1] = col[1] * light;
    img.data[k + 2] = col[2] * light;
    img.data[k + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return c.toDataURL('image/png');
}

const BIOME_RGB = {
  0: [93, 146, 178], 1: [234, 217, 166], 2: [156, 196, 119], 3: [96, 140, 70], 4: [75, 66, 61], 5: [190, 182, 168], 6: [79, 156, 192], 7: [170, 185, 122], 8: [124, 112, 100],
};

/** Top-down picture of a region (one pixel per terrain cell), with roads and buildings. */
export function regionImage(world) {
  const N = Math.round(Math.sqrt(world.biome.length));
  const c = document.createElement('canvas');
  c.width = N;
  c.height = N;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(N, N);
  for (let k = 0; k < world.biome.length; k++) {
    const [r, g, b] = BIOME_RGB[world.biome[k]] ?? [150, 150, 150];
    const h = world.terrain.heights[k];
    const shade = world.biome[k] === 0 ? 1 + Math.max(-0.4, h / 60) : 1 + Math.min(0.25, h / 400);
    img.data.set([r * shade, g * shade, b * shade, 255], k * 4);
  }
  ctx.putImageData(img, 0, 0);
  const px = (v) => ((v + 800) / 1600) * N;
  ctx.strokeStyle = '#4a4a4e';
  ctx.lineWidth = 1;
  for (const id of world.roads.edgeOrder) {
    const e = world.roads.edges[id];
    if (e.kind !== 'regional' && !world.custom) continue;
    ctx.beginPath();
    e.pts.forEach((p, k) => (k ? ctx.lineTo(px(p.x), px(p.z)) : ctx.moveTo(px(p.x), px(p.z))));
    ctx.stroke();
  }
  for (const d of world.districts) {
    ctx.fillStyle = d.kind === 'city' ? 'rgba(120,120,135,0.9)' : 'rgba(205,120,80,0.85)';
    ctx.fillRect(px(d.rect.x0), px(d.rect.z0), px(d.rect.x1) - px(d.rect.x0), px(d.rect.z1) - px(d.rect.z0));
  }
  if (world.custom) {
    ctx.fillStyle = 'rgba(190,96,62,0.95)';
    for (const p of world.plots) ctx.fillRect(px(p.rect.x0) - 0.5, px(p.rect.z0) - 0.5, Math.max(1.6, px(p.rect.x1) - px(p.rect.x0)), Math.max(1.6, px(p.rect.z1) - px(p.rect.z0)));
  }
  return c;
}

export function regionThumbnail(world, px = 96) {
  const src = regionImage(world);
  const c = document.createElement('canvas');
  c.width = px;
  c.height = px;
  const ctx = c.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(src, 0, 0, px, px);
  return c.toDataURL('image/png');
}
