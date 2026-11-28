// Loading of the external model kits (see docs/ASSET_CREDITS.md). A kit model arrives as a glTF
// scene whose colours come from a shared palette texture. Here every mesh is flattened into world
// space and the palette is baked into vertex colours, face by face, so the result needs no texture
// and can be drawn flat-shaded with the same material as the procedural models. The glTF loader is
// imported on demand, so none of this is paid for until street-level detail is first needed.
import * as THREE from 'three';

let loader = null;
const gltfLoader = () => (loader ??= import('three/examples/jsm/loaders/GLTFLoader.js').then((m) => new m.GLTFLoader()));
const pixelCache = new WeakMap();

function pixelsOf(image) {
  let px = pixelCache.get(image);
  if (!px) {
    const c = document.createElement('canvas');
    c.width = image.width;
    c.height = image.height;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(image, 0, 0);
    px = { data: ctx.getImageData(0, 0, c.width, c.height).data, w: c.width, h: c.height };
    pixelCache.set(image, px);
  }
  return px;
}

const tmp = new THREE.Color();

/** Non-indexed positions in world space, with one palette colour per face. */
function flatten(mesh) {
  const src = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
  src.applyMatrix4(mesh.matrixWorld);
  const pos = src.attributes.position.array;
  const uv = src.attributes.uv?.array;
  const colors = new Float32Array(pos.length).fill(1);
  const image = mesh.material.map?.image;
  const flip = mesh.material.map?.flipY;
  if (uv && image) {
    const px = pixelsOf(image);
    for (let f = 0; f < pos.length / 9; f++) {
      // the centre of the face lies well inside its palette cell, whatever its corners touch
      let u = (uv[f * 6] + uv[f * 6 + 2] + uv[f * 6 + 4]) / 3;
      let v = (uv[f * 6 + 1] + uv[f * 6 + 3] + uv[f * 6 + 5]) / 3;
      u -= Math.floor(u);
      v -= Math.floor(v);
      if (flip) v = 1 - v;
      const k = (Math.min(px.h - 1, Math.floor(v * px.h)) * px.w + Math.min(px.w - 1, Math.floor(u * px.w))) * 4;
      tmp.setRGB(px.data[k] / 255, px.data[k + 1] / 255, px.data[k + 2] / 255, THREE.SRGBColorSpace);
      for (let c = 0; c < 3; c++) {
        colors[f * 9 + c * 3] = tmp.r;
        colors[f * 9 + c * 3 + 1] = tmp.g;
        colors[f * 9 + c * 3 + 2] = tmp.b;
      }
    }
  }
  src.dispose();
  return { pos: new Float32Array(pos), colors };
}

/** The meshes of one kit file: `{ name, pos, colors, origin }`, in the file's own units and axes. */
export async function loadParts(url) {
  const gltf = await (await gltfLoader()).loadAsync(url);
  gltf.scene.updateMatrixWorld(true);
  const parts = [];
  const used = new Set();
  gltf.scene.traverse((o) => {
    if (!o.isMesh) return;
    parts.push({ name: o.name, ...flatten(o), origin: new THREE.Vector3().setFromMatrixPosition(o.matrixWorld) });
    used.add(o);
  });
  for (const o of used) {
    o.geometry.dispose();
    o.material.map?.dispose();
    o.material.dispose();
  }
  return parts;
}

/** Bounding box of some parts. */
export function boundsOf(parts) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const p of parts) for (let k = 0; k < p.pos.length; k++) {
    const a = k % 3;
    if (p.pos[k] < min[a]) min[a] = p.pos[k];
    if (p.pos[k] > max[a]) max[a] = p.pos[k];
  }
  return { min, max };
}

/**
 * One geometry from parts: each vertex is moved by `-offset`, then scaled per axis. With `paint`
 * (one of PAINT) and `keep`, only the paintwork ('paint', turned grey-white so an instance tint
 * shows on it) or only the rest ('trim', in its own colours) is taken.
 */
export function assemble(parts, { offset = [0, 0, 0], scale = [1, 1, 1], paint = null, keep = null } = {}) {
  const pos = [];
  const col = [];
  for (const p of parts) for (let f = 0; f < p.pos.length; f += 9) {
    const v = paint ? paint(p.colors[f], p.colors[f + 1], p.colors[f + 2]) : 0;
    if (keep && (keep === 'paint') !== v > 0) continue;
    for (let k = f; k < f + 9; k += 3) {
      pos.push((p.pos[k] - offset[0]) * scale[0], (p.pos[k + 1] - offset[1]) * scale[1], (p.pos[k + 2] - offset[2]) * scale[2]);
      if (v) col.push(v, v, v);
      else col.push(p.colors[k], p.colors[k + 1], p.colors[k + 2]);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

/**
 * Paintwork tests for `assemble`: the kit shades its paint across several palette cells, so a face
 * counts as paint by its hue, and keeps its shade as a grey for the instance tint to multiply.
 */
export const PAINT = {
  red: (r, g, b) => (r > 0.4 && g < r * 0.3 && b < r * 0.2 ? Math.min(1.1, r / 0.86) : 0),
  green: (r, g, b) => (g > 0.12 && r < g * 0.5 && b < g * 0.7 ? Math.min(1.1, g / 0.5) : 0),
};
