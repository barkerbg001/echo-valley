// Procedural low-poly models for the street-level view: figures, vehicles, boats, wildlife and
// trees. Everything here is a shared geometry built once from boxes and a few hand-made solids;
// every model faces +Z and stands on y = 0, in metres. Parts that take a per-instance tint are
// plain; parts with fixed colours carry vertex colours (multiplied by the instance tint if any).
import * as THREE from 'three';

const col = new THREE.Color();
const rgb = (hex) => {
  col.set(hex);
  return [col.r, col.g, col.b];
};
/** The vertex colour that shows as `want` on an instance tinted `tint`. */
const rel = (want, tint) => {
  const w = rgb(want);
  const t = rgb(tint);
  return [w[0] / Math.max(t[0], 0.02), w[1] / Math.max(t[1], 0.02), w[2] / Math.max(t[2], 0.02)];
};
const WHITE = [1, 1, 1];

/** A box centred at (x, y, z), optionally rotated about its own centre first. */
function bx(w, h, d, x, y, z, color = WHITE, rx = 0, ry = 0, rz = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rz) g.rotateZ(rz);
  if (rx) g.rotateX(rx);
  if (ry) g.rotateY(ry);
  g.translate(x, y, z);
  return { g, color };
}

/** A box whose top face has its own width and z-extent: windscreens, hulls, tapered cabins. */
function taper(wb, zb0, zb1, wt, zt0, zt1, y0, y1, color = WHITE) {
  const p = [
    [-wb / 2, y0, zb0], [wb / 2, y0, zb0], [wb / 2, y0, zb1], [-wb / 2, y0, zb1],
    [-wt / 2, y1, zt0], [wt / 2, y1, zt0], [wt / 2, y1, zt1], [-wt / 2, y1, zt1],
  ];
  const quads = [[0, 1, 2, 3], [7, 6, 5, 4], [4, 5, 1, 0], [6, 7, 3, 2], [5, 6, 2, 1], [7, 4, 0, 3]];
  return { g: solid(p, quads.flatMap(([a, b, c, d]) => [[a, b, c], [a, c, d]])), color };
}

/** A closed convex solid from points and triangles; winding is fixed so every face points outward. */
function solid(points, tris) {
  const c = [0, 0, 0];
  for (const p of points) for (let k = 0; k < 3; k++) c[k] += p[k] / points.length;
  const pos = [];
  for (const [a, b, d] of tris) {
    const A = points[a];
    const B = points[b];
    const D = points[d];
    const n = [(B[1] - A[1]) * (D[2] - A[2]) - (B[2] - A[2]) * (D[1] - A[1]), (B[2] - A[2]) * (D[0] - A[0]) - (B[0] - A[0]) * (D[2] - A[2]), (B[0] - A[0]) * (D[1] - A[1]) - (B[1] - A[1]) * (D[0] - A[0])];
    const out = n[0] * (A[0] - c[0]) + n[1] * (A[1] - c[1]) + n[2] * (A[2] - c[2]) >= 0;
    pos.push(...A, ...(out ? B : D), ...(out ? D : B));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return g;
}

/** A band of a boat hull between two outlines (x, z pairs at heights y0 and y1), optionally capped. */
function hullBand(lo, y0, hi, y1, capLo, capHi, color = WHITE) {
  const n = lo.length;
  const pts = [...lo.map(([x, z]) => [x, y0, z]), ...hi.map(([x, z]) => [x, y1, z])];
  const tris = [];
  for (let k = 0; k < n; k++) {
    const j = (k + 1) % n;
    tris.push([k, j, n + j], [k, n + j, n + k]);
  }
  for (let k = 1; k < n - 1; k++) {
    if (capLo) tris.push([0, k, k + 1]);
    if (capHi) tris.push([n, n + k, n + k + 1]);
  }
  return { g: solid(pts, tris), color };
}

/** Merge parts into one non-indexed geometry; `colors` adds the vertex-colour attribute. */
function merge(parts, colors = true) {
  let count = 0;
  const flat = parts.map((p) => {
    const g = p.g.index ? p.g.toNonIndexed() : p.g;
    count += g.attributes.position.count;
    return { a: g.attributes.position.array, color: p.color ?? WHITE, shade: p.shade ?? 0 };
  });
  const pos = new Float32Array(count * 3);
  const colr = colors ? new Float32Array(count * 3) : null;
  let o = 0;
  let face = 0;
  for (const f of flat) {
    pos.set(f.a, o);
    if (colr) for (let k = 0; k < f.a.length; k += 9) {
      // `shade` varies the colour face by face, which is what makes a low-poly canopy read as foliage
      const s = 1 + f.shade * ((((face++ * 2654435761) >>> 0) % 1000) / 500 - 1);
      for (let v = 0; v < 9; v += 3) {
        colr[o + k + v] = f.color[0] * s;
        colr[o + k + v + 1] = f.color[1] * s;
        colr[o + k + v + 2] = f.color[2] * s;
      }
    }
    o += f.a.length;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  if (colr) g.setAttribute('color', new THREE.BufferAttribute(colr, 3));
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

// ------------------------------------------------------------------ people
export const PERSON = { hip: 0.84, torso: 0.6, shoulder: 1.38, leg: 0.84, arm: 0.6, head: 1.44 };
export const SKIN_TONES = ['#f1c9a5', '#e0ac69', '#c68642', '#8d5524', '#f6d7bd', '#a9713f'];
export const TROUSERS = ['#2f3542', '#4a4e69', '#5c4b3a', '#1f2933', '#6b705c', '#3b4a6b'];

function personHead() {
  const hair = [0.3, 0.22, 0.16];
  return merge([
    bx(0.12, 0.08, 0.12, 0, 0.02, 0), // neck
    bx(0.27, 0.27, 0.27, 0, 0.19, 0),
    bx(0.29, 0.09, 0.29, 0, 0.33, -0.005, hair),
    bx(0.29, 0.2, 0.07, 0, 0.23, -0.115, hair),
  ]);
}

// ------------------------------------------------------------------ road vehicles
export const CAR = { wheelR: 0.33, wheelW: 0.24, axle: 1.32, track: 0.76, speed: 8 };
export const VAN = { wheelR: 0.4, wheelW: 0.28, axle: 1.75, track: 0.88, speed: 13.6 };
const GLASS = rgb('#27323c');
const RUBBER = rgb('#1f2226');
const BUMPER = rgb('#3a3f45');
const LAMP = rgb('#fff1c2');
const TAIL = rgb('#c62828');

function carBody() {
  return merge([
    bx(1.7, 0.58, 4.2, 0, 0.53, 0), // sills to waistline
    bx(1.5, 0.1, 1.72, 0, 1.36, -0.42), // roof
    bx(1.6, 0.05, 1.1, 0, 0.845, 1.5), // bonnet
  ], false);
}

function carTrim() {
  return merge([
    taper(1.62, -1.62, 0.92, 1.46, -1.28, 0.44, 0.82, 1.31, GLASS),
    bx(1.74, 0.2, 0.14, 0, 0.36, 2.06, BUMPER),
    bx(1.74, 0.2, 0.14, 0, 0.36, -2.06, BUMPER),
    bx(0.34, 0.14, 0.06, -0.58, 0.66, 2.1, LAMP),
    bx(0.34, 0.14, 0.06, 0.58, 0.66, 2.1, LAMP),
    bx(0.3, 0.12, 0.06, -0.6, 0.68, -2.1, TAIL),
    bx(0.3, 0.12, 0.06, 0.6, 0.68, -2.1, TAIL),
    bx(0.7, 0.12, 0.05, 0, 0.56, 2.105, RUBBER), // grille
  ]);
}

function vanBody() {
  return merge([
    bx(2.0, 1.86, 3.5, 0, 1.37, -0.95), // load box
    bx(1.94, 0.82, 1.9, 0, 0.85, 1.75), // cab below the glass
    bx(1.8, 0.1, 1.2, 0, 1.98, 1.42), // cab roof
  ], false);
}

function vanTrim() {
  const stripe = rgb('#e07a2f');
  return merge([
    taper(1.9, 0.8, 2.66, 1.76, 0.8, 2.04, 1.26, 1.94, GLASS),
    bx(2.04, 0.32, 3.2, 0, 1.25, -0.95, stripe),
    bx(2.0, 0.22, 0.14, 0, 0.45, 2.7, BUMPER),
    bx(2.0, 0.22, 0.14, 0, 0.45, -2.7, BUMPER),
    bx(0.36, 0.16, 0.06, -0.7, 0.8, 2.71, LAMP),
    bx(0.36, 0.16, 0.06, 0.7, 0.8, 2.71, LAMP),
    bx(0.22, 0.3, 0.06, -0.82, 0.9, -2.71, TAIL),
    bx(0.22, 0.3, 0.06, 0.82, 0.9, -2.71, TAIL),
    bx(1.2, 1.5, 0.04, 0, 1.3, -2.71, rgb('#d9d6cc')), // rear doors
  ]);
}

/** A wheel of radius 1 and width 1 on the X axis; the bar across the hub makes its rotation visible. */
function wheel() {
  const tyre = new THREE.CylinderGeometry(1, 1, 1, 10).rotateZ(Math.PI / 2);
  const hub = new THREE.CylinderGeometry(0.58, 0.58, 1.06, 6).rotateZ(Math.PI / 2);
  return merge([{ g: tyre, color: RUBBER }, { g: hub, color: rgb('#b9bec4') }, bx(1.1, 0.2, 1.0, 0, 0, 0, rgb('#5d646c'))]);
}

// ------------------------------------------------------------------ boats
const WATERLINE = [[-1.55, -4.9], [1.55, -4.9], [1.6, 1.7], [0, 4.6], [-1.6, 1.7]];
const GUNWALE = [[-1.7, -5.1], [1.7, -5.1], [1.75, 1.9], [0, 5.2], [-1.75, 1.9]];
const KEEL = [[-1.0, -4.4], [1.0, -4.4], [1.0, 1.3], [0, 3.6], [-1.0, 1.3]];

function boatHull() {
  return merge([hullBand(WATERLINE, 0.12, GUNWALE, 1.05, false, true)], false);
}

function boatTrim() {
  const white = rgb('#f4f1e8');
  const wood = rgb('#b98d5e');
  return merge([
    hullBand(KEEL, -0.75, WATERLINE, 0.12, true, false, rgb('#7c2f27')), // below the waterline
    bx(3.0, 0.05, 6.6, 0, 1.075, -1.6, wood), // deck
    taper(0.9, 1.7, 4.3, 0.9, 1.7, 4.3, 1.05, 1.1, wood),
    bx(2.3, 1.25, 3.6, 0, 1.7, -1.9, white), // cabin
    bx(2.34, 0.46, 3.3, 0, 1.92, -1.9, GLASS),
    bx(2.5, 0.1, 3.9, 0, 2.38, -1.9, rgb('#3d6e8f')),
    bx(0.6, 0.9, 0.6, 0, 2.85, -2.9, rgb('#c0392b')), // funnel
    bx(0.64, 0.16, 0.64, 0, 3.22, -2.9, RUBBER),
    bx(0.1, 2.3, 0.1, 0, 2.2, 0.6, wood), // mast
    bx(0.04, 0.3, 0.5, 0, 3.15, 0.34, rgb('#e0a020')), // pennant
    bx(0.08, 0.5, 0.08, -1.5, 1.3, 1.7, white), bx(0.08, 0.5, 0.08, 1.5, 1.3, 1.7, white), // bow rail posts
    bx(0.08, 0.5, 0.08, -0.8, 1.3, 3.3, white), bx(0.08, 0.5, 0.08, 0.8, 1.3, 3.3, white),
    bx(0.06, 0.06, 1.8, -1.15, 1.55, 2.5, white, 0, 0.42), bx(0.06, 0.06, 1.8, 1.15, 1.55, 2.5, white, 0, -0.42),
  ]);
}

// ------------------------------------------------------------------ wildlife
// `legs` are drawn separately so they can swing: [x, z] of each hip, with length and thickness.
export const SPECIES = {
  deer: { tint: '#8b5a2b', hip: 0.74, legs: [[-0.14, 0.46], [0.14, 0.46], [-0.14, -0.46], [0.14, -0.46]], thick: 0.1, space: 1.6, stride: 0.45, cadence: 5.5 },
  goat: { tint: '#e9e2d0', hip: 0.46, legs: [[-0.12, 0.3], [0.12, 0.3], [-0.12, -0.3], [0.12, -0.3]], thick: 0.085, space: 1.3, stride: 0.45, cadence: 7 },
  rabbit: { tint: '#b9a48a', hip: 0, legs: [], thick: 0, space: 0.9, stride: 0, cadence: 9 },
  gull: { tint: '#f4f4f0', hip: 0, legs: [], thick: 0, space: 1.0, stride: 0, cadence: 0 },
};

function deer(antlers) {
  const t = SPECIES.deer.tint;
  const pale = rel('#d8c3a0', t);
  const dark = rel('#5d3b1c', t);
  const bone = rel('#e2d6bd', t);
  const parts = [
    bx(0.42, 0.5, 1.25, 0, 0.97, 0),
    bx(0.3, 0.2, 0.9, 0, 0.74, 0, pale), // belly
    bx(0.24, 0.66, 0.26, 0, 1.42, 0.7, WHITE, 0.6),
    bx(0.2, 0.2, 0.4, 0, 1.76, 1.02),
    bx(0.13, 0.11, 0.1, 0, 1.72, 1.25, dark), // muzzle
    bx(0.05, 0.17, 0.1, -0.14, 1.9, 0.86, WHITE, 0, 0, 0.5),
    bx(0.05, 0.17, 0.1, 0.14, 1.9, 0.86, WHITE, 0, 0, -0.5),
    bx(0.12, 0.18, 0.07, 0, 1.12, -0.65, rel('#f3ead8', t)), // tail
  ];
  if (antlers) for (const s of [-1, 1]) parts.push(
    bx(0.045, 0.52, 0.045, s * 0.17, 2.1, 0.82, bone, -0.2, 0, -s * 0.38),
    bx(0.04, 0.28, 0.04, s * 0.24, 2.2, 0.96, bone, 0.9, 0, -s * 0.2),
    bx(0.04, 0.24, 0.04, s * 0.3, 2.36, 0.74, bone, -0.5, 0, -s * 0.7),
  );
  return merge(parts);
}

function goat() {
  const t = SPECIES.goat.tint;
  const horn = rel('#6b6257', t);
  return merge([
    bx(0.36, 0.4, 0.86, 0, 0.64, 0),
    bx(0.2, 0.36, 0.22, 0, 0.92, 0.44, WHITE, 0.5),
    bx(0.17, 0.18, 0.32, 0, 1.1, 0.62),
    bx(0.1, 0.09, 0.08, 0, 1.06, 0.8, rel('#8f8576', t)),
    bx(0.06, 0.16, 0.05, 0, 0.94, 0.72, rel('#cfc6b3', t)), // beard
    bx(0.045, 0.3, 0.045, -0.06, 1.3, 0.46, horn, -0.75),
    bx(0.045, 0.3, 0.045, 0.06, 1.3, 0.46, horn, -0.75),
    bx(0.05, 0.1, 0.09, -0.11, 1.16, 0.5, WHITE, 0, 0, 1.1),
    bx(0.05, 0.1, 0.09, 0.11, 1.16, 0.5, WHITE, 0, 0, -1.1),
    bx(0.08, 0.13, 0.06, 0, 0.88, -0.45, WHITE, -0.6),
  ]);
}

function rabbit() {
  const t = SPECIES.rabbit.tint;
  return merge([
    bx(0.2, 0.2, 0.34, 0, 0.15, 0.02),
    bx(0.25, 0.25, 0.22, 0, 0.165, -0.12), // haunches
    bx(0.15, 0.15, 0.17, 0, 0.31, 0.2),
    bx(0.04, 0.2, 0.07, -0.045, 0.47, 0.15, rel('#a08c74', t)),
    bx(0.04, 0.2, 0.07, 0.045, 0.47, 0.15, rel('#a08c74', t)),
    bx(0.09, 0.09, 0.08, 0, 0.2, -0.26, rel('#fbf8f0', t)),
    bx(0.07, 0.06, 0.12, -0.08, 0.03, 0.12), bx(0.07, 0.06, 0.12, 0.08, 0.03, 0.12), // forepaws
  ]);
}

function gull(flying) {
  const t = SPECIES.gull.tint;
  const grey = rel('#9aa3ab', t);
  const black = rel('#2b2f33', t);
  const yellow = rel('#e8b92e', t);
  const parts = [
    bx(0.16, 0.15, 0.38, 0, 0.24, 0),
    bx(0.11, 0.11, 0.12, 0, 0.36, 0.2),
    bx(0.04, 0.04, 0.1, 0, 0.35, 0.3, yellow),
    bx(0.1, 0.03, 0.14, 0, 0.25, -0.25, black),
  ];
  if (flying) for (const s of [-1, 1]) parts.push(
    bx(0.42, 0.03, 0.2, s * 0.28, 0.3, 0.02, grey, 0, 0, s * 0.22),
    bx(0.3, 0.03, 0.15, s * 0.62, 0.36, -0.02, black, 0, -s * 0.25, s * 0.05),
  );
  else parts.push(
    bx(0.03, 0.12, 0.32, -0.09, 0.26, -0.03, grey), bx(0.03, 0.12, 0.32, 0.09, 0.26, -0.03, grey),
    bx(0.02, 0.17, 0.02, -0.04, 0.085, 0, yellow), bx(0.02, 0.17, 0.02, 0.04, 0.085, 0, yellow),
  );
  return merge(parts);
}

// ------------------------------------------------------------------ trees (unit height, base radius 0.5)
const BARK = rgb('#7a5236');
const cyl = (r0, r1, y0, y1, sides, color, open = true) => ({ g: new THREE.CylinderGeometry(r1, r0, y1 - y0, sides, 1, open).translate(0, (y0 + y1) / 2, 0), color });
const cone = (r, y0, y1, sides, color, shade = 0.1) => ({ g: new THREE.ConeGeometry(r, y1 - y0, sides, 1).rotateY(y0 * 9).translate(0, (y0 + y1) / 2, 0), color, shade });
const blob = (r, x, y, z, sy, color, shade = 0.12) => ({ g: new THREE.IcosahedronGeometry(r, 0).scale(1, sy, 1).rotateY(x * 7 + y).translate(x, y, z), color, shade });

function conifer() {
  const green = rgb('#3f7f3c');
  return merge([cyl(0.07, 0.05, -0.04, 0.24, 4, BARK), cone(0.5, 0.14, 0.64, 5, green), cone(0.36, 0.44, 1, 5, rgb('#4a8c43'))]);
}

function broadleaf() {
  return merge([cyl(0.07, 0.05, -0.04, 0.42, 4, BARK), blob(0.5, 0, 0.7, 0, 0.78, rgb('#5f9a46'))]);
}

function poplar() {
  return merge([cyl(0.09, 0.07, -0.04, 0.22, 4, rgb('#b9b3a4')), blob(0.5, 0, 0.6, 0, 0.84, rgb('#78ad4e'))]);
}

function umbrella() {
  return merge([cyl(0.045, 0.035, -0.04, 0.66, 4, BARK), blob(0.5, 0, 0.78, 0, 0.36, rgb('#4f8a43')), blob(0.3, 0.16, 0.9, 0.06, 0.4, rgb('#5f9a46'))]);
}

function palm() {
  const frond = rgb('#4f9a4a');
  const pos = [];
  const n = 6;
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2 + 0.3;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const lift = k % 2 ? 0.05 : 0;
    // a drooping kite: root at the crown, widest halfway, tip lower; drawn on both sides
    const root = [0, 0.9, 0];
    const tip = [c * 0.5, 0.72 + lift, s * 0.5];
    const l = [c * 0.26 - s * 0.09, 0.93 + lift, s * 0.26 + c * 0.09];
    const r = [c * 0.26 + s * 0.09, 0.93 + lift, s * 0.26 - c * 0.09];
    pos.push(...root, ...l, ...tip, ...root, ...tip, ...r, ...root, ...tip, ...l, ...root, ...r, ...tip);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return merge([cyl(0.04, 0.028, -0.04, 0.9, 4, rgb('#a58a63')), { g, color: frond, shade: 0.12 }, blob(0.05, 0, 0.88, 0, 1, rgb('#6b4a2a'), 0)]);
}

export const MODEL = {
  head: personHead(),
  limb: new THREE.BoxGeometry(1, 1, 1).translate(0, -0.5, 0), // hangs from its pivot
  carBody: carBody(),
  carTrim: carTrim(),
  vanBody: vanBody(),
  vanTrim: vanTrim(),
  wheel: wheel(),
  boatHull: boatHull(),
  boatTrim: boatTrim(),
  stag: deer(true),
  doe: deer(false),
  goat: goat(),
  rabbit: rabbit(),
  gull: gull(false),
  gullFly: gull(true),
};

// instance scale of each tree form: [width, height]
export const TREE = {
  conifer: { geo: conifer(), w: 4.2, h: 9 },
  broadleaf: { geo: broadleaf(), w: 5.6, h: 6.4 },
  poplar: { geo: poplar(), w: 3.0, h: 10 },
  umbrella: { geo: umbrella(), w: 8, h: 7 },
  palm: { geo: palm(), w: 7, h: 8.5 },
};

/** Which tree form grows at a latitude; `v` is the chunk's own coin flip, `pick` a stable per-tree number. */
export function treeForm(lat, v, pick) {
  const a = Math.abs(lat);
  if (a < 24) return v === 1 ? (pick % 3 ? 'umbrella' : 'broadleaf') : 'palm';
  if (a > 50) return 'conifer';
  return v === 1 ? 'conifer' : pick % 3 === 0 ? 'poplar' : 'broadleaf';
}

/** Geometries that are shared between chunks and must never be disposed with one. */
export const SHARED_GEOMETRY = new Set([...Object.values(MODEL), ...Object.values(TREE).map((t) => t.geo)]);

/**
 * Write one instance matrix: T(p) · Ry(heading) · Rx(pitch) · T(offset) · Rx(swing) · S.
 * That one form covers a body following a slope, a wheel on its axle and a leg on its hip.
 */
export function put(mesh, i, px, py, pz, heading, pitch, ox, oy, oz, swing, sx, sy, sz) {
  const m = mesh.instanceMatrix.array;
  const o = i * 16;
  const ch = Math.cos(heading);
  const sh = Math.sin(heading);
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const a = pitch + swing;
  const ca = Math.cos(a);
  const sa = Math.sin(a);
  const ly = oy * cp - oz * sp;
  const lz = oy * sp + oz * cp;
  m[o] = sx * ch;
  m[o + 1] = 0;
  m[o + 2] = -sx * sh;
  m[o + 3] = 0;
  m[o + 4] = sy * sa * sh;
  m[o + 5] = sy * ca;
  m[o + 6] = sy * sa * ch;
  m[o + 7] = 0;
  m[o + 8] = sz * ca * sh;
  m[o + 9] = -sz * sa;
  m[o + 10] = sz * ca * ch;
  m[o + 11] = 0;
  m[o + 12] = px + ox * ch + lz * sh;
  m[o + 13] = py + ly;
  m[o + 14] = pz - ox * sh + lz * ch;
  m[o + 15] = 1;
}
