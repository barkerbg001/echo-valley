// Train cars for the railway, prepared but not drawn here. Both functions return
//   { locomotive: { geometry, material, length, height }, carriage: { geometry, material, length, height } }
// with each geometry merged into one, origin at rail-top level under the middle of the car, +Z
// forward, in metres. `length` is over the body ends (couple cars about 0.5 m further apart) and
// `height` is from the rail top to the roof. One shared flat-shaded, vertex-coloured material, so a
// whole train is two InstancedMesh draws.
//
// loadTrainModels() uses Kenney's Train Kit (CC0, see docs/ASSET_CREDITS.md): the "electric city"
// driving car and middle car. The kit's cars are toy-proportioned (2.4 m long, 1.1 m wide in file
// units), so the body is scaled per axis to a light-rail car (2.8 m wide, 3.8 m high, 11–12 m long)
// and the bogies are scaled evenly, so the wheels stay round, and set back under the body ends.
// proxyTrainModels() is the same shape built from boxes, available at once and without a download.
import * as THREE from 'three';
import { loadParts, boundsOf, assemble } from './kit.js';

export const TRAIN = {
  locomotive: { file: 'train-electric-city-a.glb', length: 11, width: 2.8, height: 3.8 },
  carriage: { file: 'train-electric-city-c.glb', length: 12, width: 2.8, height: 3.8 },
};

let material = null;
const trainMaterial = () => (material ??= new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, flatShading: true, roughness: 0.8 }));

function mergeGeometries(list) {
  let n = 0;
  for (const g of list) n += g.attributes.position.count;
  const pos = new Float32Array(n * 3);
  const col = new Float32Array(n * 3);
  let o = 0;
  for (const g of list) {
    pos.set(g.attributes.position.array, o);
    col.set(g.attributes.color.array, o);
    o += g.attributes.position.array.length;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.computeVertexNormals();
  out.computeBoundingSphere();
  return out;
}

function prepare(parts, spec) {
  const bogies = parts.filter((p) => p.name.startsWith('wheel'));
  const body = parts.filter((p) => !p.name.startsWith('wheel'));
  const b = boundsOf(body);
  const zc = (b.max[2] + b.min[2]) / 2;
  const sx = spec.width / (b.max[0] - b.min[0]);
  const sy = spec.height / b.max[1];
  const sz = spec.length / (b.max[2] - b.min[2]);
  // a bogie keeps its own shape: scaled evenly about its pivot, which moves with the stretched body
  const sb = sy;
  const list = [assemble(body, { offset: [0, 0, zc], scale: [sx, sy, sz] })];
  for (const w of bogies) {
    const g = assemble([w], { offset: [w.origin.x, 0, w.origin.z], scale: [sb, sb, sb] });
    g.translate(w.origin.x * sx, 0, (w.origin.z - zc) * sz);
    list.push(g);
  }
  return { geometry: mergeGeometries(list), material: trainMaterial(), length: spec.length, height: spec.height };
}

let pending = null;
/** The kit's train cars, fetched and prepared once. Rejects if the files cannot be loaded: fall back to proxyTrainModels(). */
export function loadTrainModels() {
  pending ??= (async () => {
    const base = `${import.meta.env.BASE_URL}models/trains/`;
    const [loco, car] = await Promise.all([loadParts(base + TRAIN.locomotive.file), loadParts(base + TRAIN.carriage.file)]);
    return { locomotive: prepare(loco, TRAIN.locomotive), carriage: prepare(car, TRAIN.carriage) };
  })();
  pending.catch(() => {
    pending = null; // a failed fetch may be retried
  });
  return pending;
}

const rgb = (hex) => {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
};

function boxes(list) {
  const geos = list.map(([w, h, d, x, y, z, color]) => {
    const g = new THREE.BoxGeometry(w, h, d).translate(x, y, z).toNonIndexed();
    const c = rgb(color);
    const col = new Float32Array(g.attributes.position.count * 3);
    for (let k = 0; k < col.length; k += 3) col.set(c, k);
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return g;
  });
  return mergeGeometries(geos);
}

function proxyCar(length, cab) {
  const L = length;
  const white = '#eef0f1';
  const red = '#c8362f';
  const glass = '#2c3a46';
  const dark = '#3a3f45';
  const list = [
    [2.8, 2.6, L, 0, 2.15, 0, white], // body, floor 0.85 m above the rail
    [2.84, 0.5, L - 0.2, 0, 1.25, 0, red],
    [2.86, 0.95, L - 2.4, 0, 2.55, 0, glass], // window band
    [2.5, 0.35, L - 0.8, 0, 3.6, 0, '#c9cdd1'], // roof
    [2.2, 0.5, 2.6, 0, 0.6, L / 2 - 2.2, dark], [2.2, 0.5, 2.6, 0, 0.6, -(L / 2 - 2.2), dark], // bogies
  ];
  for (const zb of [L / 2 - 2.2, -(L / 2 - 2.2)]) for (const zw of [-0.8, 0.8]) list.push([2.0, 0.84, 0.84, 0, 0.42, zb + zw, '#22262b']);
  if (cab) list.push([2.5, 1.0, 0.12, 0, 2.6, L / 2 + 0.02, glass], [0.4, 0.2, 0.1, -0.9, 1.25, L / 2 + 0.03, '#fff1c2'], [0.4, 0.2, 0.1, 0.9, 1.25, L / 2 + 0.03, '#fff1c2']);
  return boxes(list);
}

/** The same cars from boxes: synchronous, no assets. */
export function proxyTrainModels() {
  return {
    locomotive: { geometry: proxyCar(TRAIN.locomotive.length, true), material: trainMaterial(), length: TRAIN.locomotive.length, height: TRAIN.locomotive.height },
    carriage: { geometry: proxyCar(TRAIN.carriage.length, false), material: trainMaterial(), length: TRAIN.carriage.length, height: TRAIN.carriage.height },
  };
}
