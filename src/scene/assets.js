// Shared geometries and materials, created once and reused by every mesh.
import * as THREE from 'three';

const matCache = new Map();

/** Cached MeshStandardMaterial by colour + options. */
export function mat(color, opts = {}) {
  const key = `${color}|${JSON.stringify(opts)}`;
  let m = matCache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0, flatShading: true, ...opts });
    matCache.set(key, m);
  }
  return m;
}

function prismGeometry() {
  // Triangular prism: ridge along X, base 1x1 at y=0, apex at y=1.
  const p = [
    [-0.5, 0, -0.5], [-0.5, 0, 0.5], [-0.5, 1, 0],
    [0.5, 0, -0.5], [0.5, 0, 0.5], [0.5, 1, 0],
  ];
  const tris = [
    [0, 1, 2], [3, 5, 4], // gable ends
    [0, 2, 5], [0, 5, 3], // north slope
    [1, 4, 5], [1, 5, 2], // south slope
    [0, 3, 4], [0, 4, 1], // base
  ];
  const pos = [];
  for (const t of tris) for (const i of t) pos.push(...p[i]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

function hipGeometry() {
  const g = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4, 1);
  g.rotateY(Math.PI / 4);
  g.translate(0, 0.5, 0);
  return g;
}

export const GEO = {
  box: new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), // base at y=0
  boxC: new THREE.BoxGeometry(1, 1, 1), // centred
  prism: prismGeometry(),
  hip: hipGeometry(),
  cyl: new THREE.CylinderGeometry(0.5, 0.5, 1, 10).translate(0, 0.5, 0),
  cyl6: new THREE.CylinderGeometry(0.5, 0.5, 1, 6).translate(0, 0.5, 0),
  cone: new THREE.ConeGeometry(0.5, 1, 7).translate(0, 0.5, 0),
  sphere: new THREE.IcosahedronGeometry(0.5, 1),
  disc: new THREE.CircleGeometry(1, 28).rotateX(-Math.PI / 2),
  ring: new THREE.RingGeometry(0.75, 1, 32).rotateX(-Math.PI / 2),
  plane: new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
  body: new THREE.CapsuleGeometry(0.32, 0.75, 3, 8).translate(0, 0.8, 0),
  head: new THREE.IcosahedronGeometry(0.27, 1).translate(0, 1.62, 0),
  hit: new THREE.CylinderGeometry(1.1, 1.1, 2.6, 8).translate(0, 1.3, 0),
};

// Materials whose emissive glow follows the day/night cycle.
export const NIGHT = {
  window: new THREE.MeshStandardMaterial({ color: '#7f97a8', emissive: '#ffcf7a', emissiveIntensity: 0, roughness: 0.4, flatShading: true }),
  shopGlass: new THREE.MeshStandardMaterial({ color: '#9fb7c4', emissive: '#ffe2a8', emissiveIntensity: 0, roughness: 0.3, flatShading: true }),
  lamp: new THREE.MeshStandardMaterial({ color: '#fff4d6', emissive: '#ffd27a', emissiveIntensity: 0.1, flatShading: true }),
  glow: new THREE.MeshBasicMaterial({ color: '#ffcc77', transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }),
};

export const COLORS = {
  asphalt: '#5d6168',
  grassOut: '#a7c47c',
  sidewalk: '#ddd5c4',
  kerb: '#c9c0ae',
  lawn: '#9cc477',
  paving: '#d4c9b5',
  yard: '#cbb894',
  park: '#8fc067',
  dirt: '#b8a27f',
  path: '#e4d3ab',
  marking: '#f2ead2',
  zebra: '#f7f3e8',
  water: '#6fb3d2',
  trunk: '#7a5236',
  leaf: ['#5f9a46', '#78ad4e', '#4f8a43'],
  hedge: '#5d8a3f',
};

export const hitMaterial = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false });
