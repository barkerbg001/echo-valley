// Low-poly wildlife for the valley: deer, goats, rabbits and birds.
// Adapted from Uniseed's procedural models (src/scene/world/models.js in the merged history):
// each model is a few boxes merged into one geometry with vertex colours, facing +Z and standing
// on y = 0, in metres. Legs are drawn separately so they can swing.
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

// ------------------------------------------------------------------ wildlife
// `legs` are drawn separately so they can swing: [x, z] of each hip, with length and thickness.
export const SPECIES = {
  deer: { tint: '#8b5a2b', hip: 0.74, legs: [[-0.14, 0.46], [0.14, 0.46], [-0.14, -0.46], [0.14, -0.46]], thick: 0.1, space: 1.6, stride: 0.45, cadence: 5.5 },
  goat: { tint: '#e9e2d0', hip: 0.46, legs: [[-0.12, 0.3], [0.12, 0.3], [-0.12, -0.3], [0.12, -0.3]], thick: 0.085, space: 1.3, stride: 0.45, cadence: 7 },
  rabbit: { tint: '#b9a48a', hip: 0, legs: [], thick: 0, space: 0.9, stride: 0, cadence: 9 },
  fox: { tint: '#d0692b', hip: 0.3, legs: [[-0.08, 0.2], [0.08, 0.2], [-0.08, -0.2], [0.08, -0.2]], thick: 0.06, space: 1.4, stride: 0.5, cadence: 8 },
  bird: { tint: '#f4f4f0', hip: 0, legs: [], thick: 0, space: 1.0, stride: 0, cadence: 0 },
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

function fox() {
  const t = SPECIES.fox.tint;
  const white = rel('#f6efe4', t);
  const dark = rel('#2e2420', t);
  return merge([
    bx(0.22, 0.2, 0.56, 0, 0.4, 0),
    bx(0.16, 0.12, 0.2, 0, 0.36, 0.22, white), // chest
    bx(0.2, 0.18, 0.2, 0, 0.55, 0.34),
    bx(0.09, 0.08, 0.14, 0, 0.51, 0.49, white), // muzzle
    bx(0.04, 0.04, 0.03, 0, 0.53, 0.57, dark), // nose
    bx(0.06, 0.11, 0.04, -0.06, 0.69, 0.34, WHITE, 0, 0, 0.2), bx(0.06, 0.11, 0.04, 0.06, 0.69, 0.34, WHITE, 0, 0, -0.2),
    bx(0.13, 0.13, 0.34, 0, 0.4, -0.42, WHITE, 0.5), // brush
    bx(0.1, 0.1, 0.1, 0, 0.3, -0.58, white), // its white tip
  ]);
}

function bird(flying) {
  const t = SPECIES.bird.tint;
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

export const MODEL = {
  stag: deer(true),
  doe: deer(false),
  goat: goat(),
  rabbit: rabbit(),
  fox: fox(),
  bird: bird(false),
  birdFly: bird(true),
  limb: new THREE.BoxGeometry(1, 1, 1).translate(0, -0.5, 0), // hangs from its pivot
};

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
