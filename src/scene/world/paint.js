// Imagery painted from the world's own terrain function: the globe texture, thumbnails and the
// chart mini-map. Because these sample the same function the ground is built from, a coastline
// seen from orbit is the coastline you land on.
import { baseElevation, biomeOf, BIOME, G } from '../../world/manifest.js';
import { fromLatLon, W } from '../../world/chart.js';

export const BIOME_RGB = {
  [BIOME.ocean]: [44, 104, 150], [BIOME.beach]: [228, 212, 164], [BIOME.grass]: [150, 192, 112], [BIOME.forest]: [92, 142, 78], [BIOME.volcanic]: [75, 66, 61],
  [BIOME.urban]: [196, 198, 160], [BIOME.water]: [79, 156, 192], [BIOME.heath]: [176, 176, 118], [BIOME.rock]: [134, 124, 112], [BIOME.desert]: [220, 196, 138],
  [BIOME.tundra]: [164, 174, 152], [BIOME.snow]: [242, 243, 246], [BIOME.ice]: [228, 238, 246], [BIOME.farmland]: [178, 202, 118],
};

export function shadeColor(biome, e) {
  const c = BIOME_RGB[biome] ?? BIOME_RGB[BIOME.grass];
  const s = biome === BIOME.ocean ? 1 + Math.max(-0.5, e / 320) : 0.9 + Math.min(0.2, e / 1500);
  return [c[0] * s, c[1] * s, c[2] * s];
}

/** Equirectangular globe texture (same texel → direction mapping as THREE.SphereGeometry UVs). */
export async function paintWorld(manifest, canvas, width, { onBand = null, signal = null } = {}) {
  const height = width / 2;
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  const o = {};
  const band = 16;
  for (let y0 = 0; y0 < height; y0 += band) {
    if (signal?.aborted) return false;
    const rows = Math.min(band, height - y0);
    const img = ctx.createImageData(width, rows);
    for (let r = 0; r < rows; r++) {
      const lat = 90 - ((y0 + r + 0.5) / height) * 180;
      for (let x = 0; x < width; x++) {
        // sphere UV: u = 0 faces −x; our longitude 0 faces +z
        const lon = ((((x + 0.5) / width) * 360 + 90) % 360) - 180;
        const k = (r * width + x) * 4;
        let c;
        if (Math.abs(lat) > 84.5) c = BIOME_RGB[BIOME.ice];
        else {
          const p = fromLatLon(lat, lon);
          const e = baseElevation(manifest.hash, p.x, p.z, o);
          const e2 = e > 0 ? baseElevation(manifest.hash, p.x + 500, p.z + 350) : e;
          c = shadeColor(biomeOf(e, o.lat, o.moist), e);
          const lit = e > 0 ? 1 + Math.max(-0.2, Math.min(0.2, (e - e2) * 0.004)) : 1;
          c = [c[0] * lit, c[1] * lit, c[2] * lit];
        }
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

/** The whole chart as a small canvas (one pixel per coarse cell) for mini-maps and thumbnails. */
export function chartCanvas(manifest) {
  const c = document.createElement('canvas');
  c.width = G;
  c.height = G;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(G, G);
  for (let k = 0; k < G * G; k++) {
    const col = shadeColor(manifest.coarse.biome[k], manifest.coarse.elev[k]);
    img.data.set([col[0], col[1], col[2], 255], k * 4);
  }
  ctx.putImageData(img, 0, 0);
  ctx.strokeStyle = 'rgba(60,50,45,0.8)';
  ctx.lineWidth = 0.6;
  for (const rd of manifest.roads) {
    ctx.beginPath();
    rd.pts.forEach((p, n) => {
      const x = (p.x / W) * G;
      const y = ((p.z + W / 2) / W) * G;
      if (n && Math.abs(x - (rd.pts[n - 1].x / W) * G) < G / 2) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    });
    ctx.stroke();
  }
  return c;
}

export function worldThumbnail(manifest, px = 96) {
  const src = chartCanvas(manifest);
  const c = document.createElement('canvas');
  c.width = px;
  c.height = px;
  const ctx = c.getContext('2d');
  // crop to the temperate band, where the land and towns are
  ctx.drawImage(src, 0, G * 0.2, G, G * 0.6, 0, 0, px, px);
  return c.toDataURL('image/png');
}
