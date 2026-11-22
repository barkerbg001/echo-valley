// The continuous surface: terrain tiles streamed around the viewpoint at several levels of detail,
// chunk contents (roads, rivers, streets, buildings, trees) near it, the agents the simulation
// reports nearby, and a camera that can travel anywhere. Scene coordinates are world chart
// coordinates relative to a floating origin that follows the camera, so precision never degrades
// and nothing is ever "a different map".
import { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls, Html, Line } from '@react-three/drei';
import * as THREE from 'three';
import { Lighting } from '../Lighting.jsx';
import { GEO, mat, COLORS } from '../assets.js';
import { QUALITY, cacheLimits } from '../../persistence/settings.js';
import { CHUNK, LEVEL, W, dx, wrapX, clampZ, ZLIM } from '../../world/chart.js';
import { selectTiles, N } from '../../world/tiles.js';
import { tzOf } from '../../world/sim.js';
import { shadeColor } from './paint.js';
import { BIOME } from '../../world/manifest.js';

const FINE = { low: 800, medium: 1100, high: 1500 };
const DS = { side: THREE.DoubleSide };
const tmpO = new THREE.Object3D();
const tmpC = new THREE.Color();
const tmpV = new THREE.Vector3();
const levelMats = Array.from({ length: LEVEL + 1 }, (_, l) => new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: (LEVEL - l) * 2, polygonOffsetUnits: (LEVEL - l) * 2 }));

function tileGeometry(t) {
  const n = N;
  const verts = n * n;
  const pos = new Float32Array((verts + n * 4) * 3);
  const col = new Float32Array((verts + n * 4) * 3);
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    const k = r * n + c;
    const e = t.heights[k];
    pos[k * 3] = c * t.step;
    pos[k * 3 + 1] = e;
    pos[k * 3 + 2] = r * t.step;
    const rgb = shadeColor(t.biome[k], e);
    col[k * 3] = rgb[0] / 255;
    col[k * 3 + 1] = rgb[1] / 255;
    col[k * 3 + 2] = rgb[2] / 255;
  }
  const idx = [];
  for (let r = 0; r < n - 1; r++) for (let c = 0; c < n - 1; c++) {
    const a = r * n + c;
    idx.push(a, a + n, a + 1, a + 1, a + n, a + n + 1);
  }
  // skirts hide the hairline gaps between tiles of different levels
  const drop = 12 + t.step * 1.5;
  const edges = [
    (k) => k, (k) => (n - 1) * n + k, (k) => k * n, (k) => k * n + n - 1,
  ];
  edges.forEach((at, e) => {
    for (let k = 0; k < n; k++) {
      const src = at(k);
      const dst = verts + e * n + k;
      pos[dst * 3] = pos[src * 3];
      pos[dst * 3 + 1] = pos[src * 3 + 1] - drop;
      pos[dst * 3 + 2] = pos[src * 3 + 2];
      col[dst * 3] = col[src * 3] * 0.8;
      col[dst * 3 + 1] = col[src * 3 + 1] * 0.8;
      col[dst * 3 + 2] = col[src * 3 + 2] * 0.8;
      if (k < n - 1) {
        const s2 = at(k + 1);
        idx.push(src, dst, s2, s2, dst, dst + 1, src, s2, dst, s2, dst + 1, dst);
      }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** A flat strip along a polyline given in chunk-local coordinates with explicit heights. */
function strip(pts, width, lift, out) {
  if (pts.length < 2) return;
  const base = out.pos.length / 3;
  for (let k = 0; k < pts.length; k++) {
    const p = pts[k];
    const q = pts[Math.min(pts.length - 1, k + 1)];
    const o = pts[Math.max(0, k - 1)];
    let tx = q.x - o.x;
    let tz = q.z - o.z;
    const l = Math.hypot(tx, tz) || 1;
    tx /= l;
    tz /= l;
    out.pos.push(p.x - tz * (width / 2), p.y + lift, p.z + tx * (width / 2), p.x + tz * (width / 2), p.y + lift, p.z - tx * (width / 2));
    if (k > 0) {
      const b = base + (k - 1) * 2;
      out.idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
    }
  }
}

const stripMesh = (acc, material) => {
  if (!acc.pos.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(acc.pos, 3));
  g.setIndex(acc.idx);
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, material);
  m.receiveShadow = true;
  return m;
};

function instanced(geometry, material, items, cast = false) {
  if (!items.length) return null;
  const m = new THREE.InstancedMesh(geometry, material, items.length);
  items.forEach((it, i) => {
    tmpO.position.set(it.x, it.y, it.z);
    tmpO.rotation.set(0, it.ry ?? 0, 0);
    tmpO.scale.set(it.sx, it.sy, it.sz);
    tmpO.updateMatrix();
    m.setMatrixAt(i, tmpO.matrix);
    if (it.color) m.setColorAt(i, tmpC.set(it.color));
  });
  m.castShadow = cast;
  m.receiveShadow = true;
  m.instanceMatrix.needsUpdate = true;
  return m;
}

const whiteMat = new THREE.MeshStandardMaterial({ color: '#ffffff', flatShading: true, roughness: 0.85 });
const treeGeo = (() => {
  const g = new THREE.ConeGeometry(0.5, 1, 6).translate(0, 0.62, 0);
  return g;
})();
const roundGeo = new THREE.IcosahedronGeometry(0.5, 0).translate(0, 0.75, 0);

/** Everything in one finest-level chunk, as a group positioned at the chunk's corner. */
function buildDetail(content, world, treeShare) {
  const group = new THREE.Group();
  const loc = (p) => ({ x: p.x - content.x0, z: p.z, y: p.y });
  const local = (pts) => pts.map((p) => ({ x: p.x - content.x0, y: p.y, z: p.z - content.z0 }));
  const follow = (pts, step = 8) => {
    const out = [];
    for (let k = 1; k < pts.length; k++) {
      const a = pts[k - 1];
      const b = pts[k];
      const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / step));
      for (let s = k === 1 ? 0 : 1; s <= n; s++) {
        const x = a.x + ((b.x - a.x) * s) / n;
        const z = a.z + ((b.z - a.z) * s) / n;
        out.push({ x: x - content.x0, y: world.height(x, z), z: z - content.z0 });
      }
    }
    return out;
  };
  void loc;
  const acc = () => ({ pos: [], idx: [] });
  const verge = acc();
  const road = acc();
  const edited = acc();
  const trail = acc();
  const water = acc();
  const dashes = [];
  for (const r of content.roads) {
    const pts = local(r.pts);
    strip(pts, 13, 0.1, verge);
    strip(pts, 8.4, 0.2, r.edited ? edited : road);
    for (let k = 1; k < pts.length; k++) {
      const a = pts[k - 1];
      const b = pts[k];
      const L = Math.hypot(b.x - a.x, b.z - a.z);
      for (let s = 6; s < L - 4; s += 12) dashes.push({ x: a.x + ((b.x - a.x) * s) / L, y: a.y + ((b.y - a.y) * s) / L + 0.26, z: a.z + ((b.z - a.z) * s) / L, sx: 0.25, sy: 0.03, sz: 3.4, ry: Math.atan2(b.x - a.x, b.z - a.z) });
    }
  }
  for (const s of content.streets) {
    const pts = local(s.pts);
    strip(pts, 11.5, 0.1, verge);
    strip(pts, 7.2, 0.2, road);
  }
  for (const t of content.trails) strip(follow(t.pts), 2, 0.14, trail);
  for (const r of content.rivers) strip(local(r.pts), r.width + 3, 0.05, water);
  for (const [a, material] of [[verge, mat(COLORS.sidewalk, DS)], [road, mat(COLORS.asphalt, DS)], [edited, mat('#7a4a6a', DS)], [trail, mat('#c9a978', DS)], [water, mat('#4f9cc0', { ...DS, roughness: 0.25, transparent: true, opacity: 0.92 })]]) {
    const m = stripMesh(a, material);
    if (m) group.add(m);
  }
  const add = (m) => m && group.add(m);
  add(instanced(GEO.box, mat(COLORS.marking), dashes));
  // buildings: a body and a roof each, all in two instanced draws per chunk
  const bodies = [];
  const roofs = [];
  const slabs = [];
  const extras = [];
  for (const l of content.lots) {
    const x = l.x - content.x0;
    const z = l.z - content.z0;
    const ry = -l.yaw;
    if (l.kind === 'park') {
      slabs.push({ x, y: l.y - 0.4, z, sx: l.w * 1.5, sy: 0.55, sz: l.d * 1.5, ry, color: COLORS.park });
      extras.push({ x, y: l.y + 0.1, z, sx: 2.4, sy: 1.6, sz: 2.4, color: '#d9d2c2' });
      continue;
    }
    slabs.push({ x, y: l.y - 0.6, z, sx: l.w + 5, sy: 0.7, sz: l.d + 6, ry, color: l.kind === 'house' ? COLORS.lawn : COLORS.paving });
    if (l.kind === 'lighthouse') {
      bodies.push({ x, y: l.y, z, sx: 4.4, sy: 11, sz: 4.4, color: '#f6f1e6' }, { x, y: l.y + 11, z, sx: 3.6, sy: 4, sz: 3.6, color: '#c9412f' });
      extras.push({ x, y: l.y + 15, z, sx: 2.6, sy: 2.2, sz: 2.6, color: '#fff4d6' });
      continue;
    }
    bodies.push({ x, y: l.y, z, sx: l.w, sy: l.h, sz: l.d, ry, color: l.color });
    if (l.kind === 'house' || l.kind === 'school' || l.kind === 'hut' || l.kind === 'station') roofs.push({ x, y: l.y + l.h, z, sx: l.w + 0.8, sy: 2.6, sz: l.d + 0.8, ry, color: l.roof });
    else {
      roofs.push({ x, y: l.y + l.h, z, sx: l.w + 0.4, sy: 0.5, sz: l.d + 0.4, ry, color: l.roof, flat: true });
      if (l.kind === 'shop') extras.push({ x: x + Math.sin(-ry) * 0, y: l.y + 2.6, z, sx: l.w + 0.6, sy: 0.5, sz: l.d + 0.6, ry, color: ['#6aa84f', '#e69138', '#a64d79', '#3d85c6', '#cc0000', '#674ea7'][l.id.length % 6] });
    }
  }
  add(instanced(GEO.box, whiteMat, slabs));
  add(instanced(GEO.box, whiteMat, bodies, true));
  add(instanced(GEO.hip, whiteMat, roofs.filter((r) => !r.flat), true));
  add(instanced(GEO.box, whiteMat, roofs.filter((r) => r.flat)));
  add(instanced(GEO.box, whiteMat, extras));
  for (const p of content.piers) {
    const a = { x: p.a.x - content.x0, z: p.a.z - content.z0 };
    const b = { x: p.b.x - content.x0, z: p.b.z - content.z0 };
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const m = new THREE.Mesh(GEO.box, mat('#9a7350'));
    m.position.set((a.x + b.x) / 2, 1.0, (a.z + b.z) / 2);
    m.rotation.y = Math.atan2(b.x - a.x, b.z - a.z);
    m.scale.set(4.6, 0.4, len);
    group.add(m);
  }
  const trees = content.trees.filter((_, k) => ((k * 7919) % 100) / 100 < treeShare);
  add(instanced(treeGeo, mat(COLORS.leaf[2]), trees.filter((t) => t.v === 1).map((t) => ({ x: t.x - content.x0, y: t.y, z: t.z - content.z0, sx: 4.2 * t.s, sy: 9 * t.s, sz: 4.2 * t.s })), true));
  add(instanced(roundGeo, mat(COLORS.leaf[0]), trees.filter((t) => t.v === 0).map((t) => ({ x: t.x - content.x0, y: t.y, z: t.z - content.z0, sx: 5.4 * t.s, sy: 6 * t.s, sz: 5.4 * t.s })), true));
  return group;
}

function disposeGroup(g) {
  g.traverse((o) => {
    if (o.geometry && o.geometry !== GEO.box && o.geometry !== GEO.hip && o.geometry !== treeGeo && o.geometry !== roundGeo) o.geometry.dispose();
    if (o.isInstancedMesh) o.dispose();
  });
}

/** Streams terrain tiles and chunk contents around the viewpoint within a per-frame time budget. */
function Streamer({ world, store, viewRef, originRef, quality, detailRadius, chunkFade = true, statsRef }) {
  const root = useRef();
  const st = useRef({ tiles: new Map(), detail: new Map(), queue: [], wanted: new Set(), last: null, version: -1 });
  const q = QUALITY[quality] ?? QUALITY.medium;
  const fineRadius = detailRadius ?? FINE[quality] ?? 1100;
  // a new render distance: reselect at once, and let the caches hold what is now on screen
  useEffect(() => {
    st.current.last = null;
    Object.assign(store, cacheLimits(fineRadius));
  }, [fineRadius, store]);
  useEffect(() => () => {
    for (const e of st.current.tiles.values()) e.mesh.geometry.dispose();
    for (const g of st.current.detail.values()) disposeGroup(g);
  }, []);
  useFrame((_, frameDt) => {
    const s = st.current;
    const v = viewRef.current;
    const o = originRef.current;
    const stats = statsRef.current;
    if (s.version !== world.version) {
      // the world changed (an edit): everything near is regenerated from the new data
      for (const e of s.tiles.values()) {
        root.current.remove(e.mesh);
        e.mesh.geometry.dispose();
      }
      for (const g of s.detail.values()) {
        root.current.remove(g);
        disposeGroup(g);
      }
      s.tiles.clear();
      s.detail.clear();
      store.clear();
      s.last = null;
      s.version = world.version;
    }
    const moved = !s.last || Math.hypot(dx(s.last.x, v.x), v.z - s.last.z) > Math.max(30, v.dist * 0.04) || Math.abs(v.dist - s.last.dist) > s.last.dist * 0.12;
    if (moved) {
      s.last = { x: v.x, z: v.z, dist: v.dist };
      const sel = selectTiles(v.x, v.z, v.dist, { fineRadius });
      s.wanted = new Set(sel.map((t) => t.id));
      s.queue = sel.filter((t) => !s.tiles.has(t.id) || (t.level === LEVEL && !s.detail.has(t.id)));
    }
    const t0 = performance.now();
    // a slice of each frame goes to streaming: more until the first view is complete, and more when frames are slow anyway
    const budget = Math.min(60, Math.max(stats.first ? 7 : 14, frameDt * 1000 * (stats.first ? 0.3 : 0.45)));
    let built = 0;
    while (s.queue.length && (performance.now() - t0 < budget || built === 0)) {
      const t = s.queue.shift();
      if (!s.tiles.has(t.id)) {
        const tile = store.tile(t.level, t.i, t.j);
        const mesh = new THREE.Mesh(tileGeometry(tile), levelMats[t.level]);
        mesh.receiveShadow = true;
        mesh.userData.tile = tile;
        root.current.add(mesh);
        s.tiles.set(t.id, { mesh, tile });
      }
      if (t.level === LEVEL && !s.detail.has(t.id)) {
        const c = store.chunk(t.i, t.j);
        const g = buildDetail(c, world, q.trees);
        g.userData.x0 = c.x0;
        g.userData.z0 = c.z0;
        // a chunk arriving after the first view grows out of the ground instead of popping in
        if (chunkFade && stats.first) {
          g.userData.born = performance.now();
          g.scale.y = 0.02;
        }
        root.current.add(g);
        s.detail.set(t.id, g);
      }
      built++;
    }
    const spent = performance.now() - t0;
    if (built) stats.maxBuildMs = Math.max(stats.maxBuildMs ?? 0, spent);
    // unload: once the new view is in place, everything outside it goes
    if (!s.queue.length) {
      if (!stats.first) stats.first = performance.now();
      for (const [id, e] of s.tiles) if (!s.wanted.has(id)) {
        root.current.remove(e.mesh);
        e.mesh.geometry.dispose();
        s.tiles.delete(id);
      }
      for (const [id, g] of s.detail) if (!s.wanted.has(id)) {
        root.current.remove(g);
        disposeGroup(g);
        s.detail.delete(id);
      }
      store.trim(s.wanted);
    } else if (s.tiles.size > 420) {
      // moving fast: never let stale tiles pile up while the queue is busy
      for (const [id, e] of s.tiles) {
        if (s.tiles.size <= 360) break;
        if (s.wanted.has(id)) continue;
        root.current.remove(e.mesh);
        e.mesh.geometry.dispose();
        s.tiles.delete(id);
        const g = s.detail.get(id);
        if (g) {
          root.current.remove(g);
          disposeGroup(g);
          s.detail.delete(id);
        }
      }
    }
    for (const e of s.tiles.values()) e.mesh.position.set(dx(o.x, e.tile.x0), 0, e.tile.z0 - o.z);
    const nowMs = performance.now();
    for (const g of s.detail.values()) {
      g.position.set(dx(o.x, g.userData.x0), 0, g.userData.z0 - o.z);
      if (g.userData.born) {
        const k = Math.min(1, (nowMs - g.userData.born) / 420);
        g.scale.y = 0.02 + 0.98 * (1 - (1 - k) ** 3);
        if (k >= 1) g.userData.born = 0;
      }
    }
    stats.tiles = s.tiles.size;
    stats.chunks = s.detail.size;
    stats.queue = s.queue.length;
    stats.cachedTiles = store.tiles.size;
    stats.cachedChunks = store.chunks.size;
    stats.ready = s.queue.length === 0;
  });
  return <group ref={root} name="terrain" />;
}

/** Roads as thin lines for the middle and far distance, where the ribbons are no longer loaded. */
function FarRoads({ world, viewRef, originRef }) {
  const ref = useRef();
  const state = useRef({ at: null, version: -1 });
  const material = useMemo(() => new THREE.LineBasicMaterial({ color: '#4a443e', transparent: true, opacity: 0.75 }), []);
  useFrame(() => {
    const v = viewRef.current;
    const o = originRef.current;
    const s = state.current;
    if (!s.at || Math.hypot(dx(s.at.x, v.x), v.z - s.at.z) > 5000 || s.version !== world.version) {
      s.at = { x: v.x, z: v.z, ox: o.x, oz: o.z };
      s.version = world.version;
      const pos = [];
      for (const r of world.roads) {
        if (!r.pts.some((p, n) => n % 8 === 0 && Math.hypot(dx(p.x, v.x), v.z - p.z) < 30000)) continue;
        for (let k = 1; k < r.pts.length; k++) {
          const a = r.pts[k - 1];
          const b = r.pts[k];
          pos.push(dx(o.x, a.x), a.y + 3, a.z - o.z, dx(o.x, b.x), b.y + 3, b.z - o.z);
        }
      }
      ref.current.geometry.dispose();
      ref.current.geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    }
    ref.current.position.set(dx(o.x, s.at.ox), 0, s.at.oz - o.z);
    ref.current.visible = v.dist > 900;
  });
  return <lineSegments ref={ref} material={material} frustumCulled={false} />;
}

const MAXP = 900;
const MAXV = 160;
const MAXA = 260;
const SKIN = ['#2f6fb0', '#5a4fa3', '#e0a020', '#8a6b5c', '#3c9a6b', '#e0562d', '#2f9aa0'];
const CARS = ['#c0392b', '#2e86de', '#f5f5f0', '#27ae60', '#8e44ad', '#f39c12', '#34495e', '#d35400'];
const HERD = { deer: ['#8b5a2b', 1], rabbit: ['#b9a48a', 0.4], goat: ['#e9e2d0', 0.75], gull: ['#f4f4f0', 0.45] };

/** People, vehicles, boats and wildlife near the viewpoint, straight from the simulation each frame. */
function Agents({ world, simRef, viewRef, originRef, nearRef, selectedId }) {
  const people = useRef();
  const cars = useRef();
  const cabs = useRef();
  const animals = useRef();
  const ring = useRef();
  const bodyMat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#ffffff', flatShading: true }), []);
  useFrame(({ clock }) => {
    const sim = simRef.current;
    const v = viewRef.current;
    const o = originRef.current;
    const near = sim.nearby(v.x, v.z, Math.max(900, Math.min(2600, v.dist * 2.2)), nearRef.current);
    const time = clock.elapsedTime;
    let sel = null;
    let n = 0;
    for (const p of near.people) {
      if (n >= MAXP) break;
      const y = Math.max(world.height(p.x, p.z), 0.6);
      tmpO.position.set(dx(o.x, p.x), y + (p.moving ? Math.abs(Math.sin(time * 9 + p.x)) * 0.12 : 0), p.z - o.z);
      tmpO.rotation.set(0, p.heading, 0);
      tmpO.scale.set(1, 1, 1);
      tmpO.updateMatrix();
      people.current.setMatrixAt(n, tmpO.matrix);
      people.current.setColorAt(n, tmpC.set(SKIN[p.color % SKIN.length]));
      if (p.id === selectedId) sel = { x: p.x, y, z: p.z, r: 1.4 };
      p.y = y;
      n++;
    }
    people.current.count = n;
    people.current.instanceMatrix.needsUpdate = true;
    if (people.current.instanceColor) people.current.instanceColor.needsUpdate = true;
    n = 0;
    for (const c of [...near.vehicles, ...near.boats]) {
      if (n >= MAXV) break;
      const boat = c.kind === 'boat';
      const lane = boat ? 0 : 2;
      const x = c.x + Math.cos(c.heading) * lane;
      const z = c.z - Math.sin(c.heading) * lane;
      const y = boat ? 0.3 + Math.sin(time * 1.4 + n) * 0.2 : Math.max(c.y ?? -99, world.height(x, z)) + 0.2;
      const s = boat ? [3.4, 1.6, 10] : c.kind === 'van' ? [2.2, 2.3, 5.6] : [1.9, 1.25, 4.2];
      tmpO.position.set(dx(o.x, x), y, z - o.z);
      tmpO.rotation.set(0, c.heading, 0);
      tmpO.scale.set(s[0], s[1], s[2]);
      tmpO.updateMatrix();
      cars.current.setMatrixAt(n, tmpO.matrix);
      cars.current.setColorAt(n, tmpC.set(c.kind === 'car' ? CARS[c.color % CARS.length] : c.color));
      tmpO.position.y = y + s[1];
      tmpO.scale.set(s[0] * 0.92, s[1] * 0.5, s[2] * (c.kind === 'van' ? 0.3 : 0.5));
      tmpO.updateMatrix();
      cabs.current.setMatrixAt(n, tmpO.matrix);
      if (c.id === selectedId) sel = { x, y, z, r: 4.5 };
      c.y = y;
      c.px = x;
      c.pz = z;
      n++;
    }
    cars.current.count = cabs.current.count = n;
    cars.current.instanceMatrix.needsUpdate = cabs.current.instanceMatrix.needsUpdate = true;
    if (cars.current.instanceColor) cars.current.instanceColor.needsUpdate = true;
    n = 0;
    for (const h of near.herds) {
      const [color, size] = HERD[h.species];
      const y0 = Math.max(world.height(h.x, h.z), 0.3);
      h.y = y0;
      for (let m = 0; m < h.size && n < MAXA; m++) {
        const a = m * 2.4;
        const r = m ? 2 + (m % 3) * 1.6 : 0;
        const x = h.x + Math.cos(a) * r * (size + 0.6) + (h.moving ? 0 : Math.sin(time * 0.3 + m) * 0.5);
        const z = h.z + Math.sin(a) * r * (size + 0.6);
        const fly = h.species === 'gull' && h.moving;
        tmpO.position.set(dx(o.x, x), Math.max(world.height(x, z), 0.3) + (fly ? 8 + Math.sin(time * 2 + m) : 0), z - o.z);
        tmpO.rotation.set(0, h.heading + m, 0);
        tmpO.scale.set(0.7 * size, 0.95 * size, 1.5 * size);
        tmpO.updateMatrix();
        animals.current.setMatrixAt(n, tmpO.matrix);
        animals.current.setColorAt(n, tmpC.set(color));
        n++;
      }
      if (h.id === selectedId) sel = { x: h.x, y: y0, z: h.z, r: 7 };
    }
    animals.current.count = n;
    animals.current.instanceMatrix.needsUpdate = true;
    if (animals.current.instanceColor) animals.current.instanceColor.needsUpdate = true;
    ring.current.visible = !!sel;
    if (sel) {
      ring.current.position.set(dx(o.x, sel.x), sel.y + 0.25, sel.z - o.z);
      ring.current.scale.set(sel.r, 1, sel.r);
    }
  });
  return (
    <group>
      <instancedMesh ref={people} args={[GEO.body, bodyMat, MAXP]} frustumCulled={false} castShadow />
      <instancedMesh ref={cars} args={[GEO.box, bodyMat, MAXV]} frustumCulled={false} castShadow />
      <instancedMesh ref={cabs} args={[GEO.box, mat('#2b3640', { roughness: 0.3 }), MAXV]} frustumCulled={false} />
      <instancedMesh ref={animals} args={[GEO.box, bodyMat, MAXA]} frustumCulled={false} castShadow />
      <mesh ref={ring} geometry={GEO.ring} material={mat('#ffd23f', { emissive: '#ffd23f', emissiveIntensity: 0.9 })} visible={false} />
    </group>
  );
}

/** Sea, drifting weather cells and rain where it is raining. */
function Sky({ simRef, viewRef, originRef }) {
  const sea = useRef();
  const clouds = useRef();
  const rain = useRef();
  const cloudMat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#ffffff', transparent: true, opacity: 0.86, flatShading: true, depthWrite: false }), []);
  const rainGeo = useMemo(() => {
    const pos = new Float32Array(1200 * 6);
    for (let k = 0; k < 1200; k++) {
      const x = ((Math.sin(k * 12.9898) * 43758.5453) % 1) * 90;
      const z = ((Math.sin(k * 78.233) * 12543.123) % 1) * 90;
      const y = Math.abs((Math.sin(k * 3.14159) * 9182.13) % 1) * 80;
      pos.set([x, y, z, x + 0.3, y + 2.2, z], k * 6);
    }
    return new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(pos, 3));
  }, []);
  const fall = useRef(0);
  useFrame((_, dt) => {
    const sim = simRef.current;
    const v = viewRef.current;
    const o = originRef.current;
    sea.current.position.set(dx(o.x, v.x), 0, v.z - o.z);
    const s = Math.max(6000, v.dist * 14);
    sea.current.scale.set(s, 1, s);
    const cells = sim.cellsNear(v.x, v.z);
    let n = 0;
    for (const c of cells) for (let p = 0; p < 7 && n < 140; p++) {
      const a = p * 2.4 + c.r;
      const rr = c.r * (p ? 0.25 + (p % 3) * 0.2 : 0);
      const sc = c.r * 0.5 * Math.max(0.15, c.strength);
      tmpO.position.set(dx(o.x, c.x) + Math.cos(a) * rr, 900 + (p % 3) * 120, c.z - o.z + Math.sin(a) * rr);
      tmpO.rotation.set(0, 0, 0);
      tmpO.scale.set(sc, sc * 0.3, sc);
      tmpO.updateMatrix();
      clouds.current.setMatrixAt(n, tmpO.matrix);
      clouds.current.setColorAt(n, tmpC.set(c.kind === 'storm' ? '#5d6470' : c.kind === 'rain' ? '#9aa4ad' : '#eef1f3'));
      n++;
    }
    clouds.current.count = n;
    clouds.current.instanceMatrix.needsUpdate = true;
    if (clouds.current.instanceColor) clouds.current.instanceColor.needsUpdate = true;
    const wx = sim.weatherAt(v.x, v.z).state;
    const wet = (wx === 'rain' || wx === 'storm') && v.dist < 900;
    rain.current.visible = wet;
    if (wet) {
      fall.current = (fall.current + dt * (wx === 'storm' ? 70 : 45)) % 80;
      rain.current.position.set(dx(o.x, v.x) - 45, (v.y ?? 0) - fall.current + 10, v.z - o.z - 45);
    }
  });
  return (
    <group>
      <mesh ref={sea} geometry={GEO.plane} material={mat('#3f8fb5', { roughness: 0.3, transparent: true, opacity: 0.9 })} renderOrder={1} />
      <instancedMesh ref={clouds} args={[GEO.sphere, cloudMat, 140]} frustumCulled={false} />
      <group ref={rain} visible={false}>
        <lineSegments geometry={rainGeo}><lineBasicMaterial color="#cfe0ef" transparent opacity={0.55} /></lineSegments>
        <lineSegments geometry={rainGeo} position={[0, 80, 0]}><lineBasicMaterial color="#cfe0ef" transparent opacity={0.55} /></lineSegments>
      </group>
    </group>
  );
}

/** Street-level network from the settlement plans and roads around a point: stable node ids, so rebuilding never moves you. */
export function buildNav(world, sim, x, z) {
  const nodes = {};
  const adj = {};
  const add = (id, px, pz) => {
    if (!nodes[id]) {
      nodes[id] = { id, x: px, z: pz };
      adj[id] = [];
    }
    return id;
  };
  const link = (a, b, name) => {
    if (a === b) return;
    const len = Math.hypot(dx(nodes[a].x, nodes[b].x), nodes[b].z - nodes[a].z);
    if (len < 0.05) return;
    adj[a].push({ to: b, len, name });
    adj[b].push({ to: a, len, name });
  };
  for (const s of world.m.settlements) {
    if (Math.hypot(dx(s.x, x), z - s.z) > s.radius + 2600) continue;
    const plan = sim.plan(s.id);
    plan.nodes.forEach((n) => add(n.id, n.x, n.z));
    for (const st of plan.streets) link(plan.nodes[st.a].id, plan.nodes[st.b].id, st.name);
    for (const t of plan.trails) {
      let prev = plan.nodes[t.node].id;
      t.pts.forEach((p, k) => {
        if (!k) return;
        const id = add(`${t.id}:${k}`, p.x, p.z);
        link(prev, id, t.name);
        prev = id;
      });
    }
  }
  for (const r of world.roadsNear(x, z, 2600)) {
    let prev = null;
    r.pts.forEach((p, k) => {
      // a road's ends are its settlements' centre nodes; an edited road joins whatever it touches
      let id = null;
      if (k === 0 && r.a) id = `${r.a}:n0_0`;
      else if (k === r.pts.length - 1 && r.b) id = `${r.b}:n0_0`;
      if (!id || !nodes[id]) id = add(`${r.id}:${k}`, p.x, p.z);
      if (prev) link(prev, id, r.name);
      prev = id;
    });
  }
  // join edited roads (and anything else that merely touches) to the network they meet
  const ids = Object.keys(nodes);
  for (const r of world.roads.filter((q) => q.edited)) for (const k of [0, r.pts.length - 1]) {
    const id = `${r.id}:${k}`;
    if (!nodes[id]) continue;
    let best = null;
    for (const other of ids) {
      if (other.startsWith(`${r.id}:`)) continue;
      const d = Math.hypot(dx(nodes[id].x, nodes[other].x), nodes[other].z - nodes[id].z);
      if (d < 60 && (!best || d < best.d)) best = { other, d };
    }
    if (best) link(id, best.other, r.name);
  }
  return { nodes, adj, ids: Object.keys(nodes), x, z };
}

/**
 * Camera: orbit, pan, tilt and zoom toward the cursor anywhere on the planet; street level along
 * streets, roads and trails; follow mode. The floating origin is moved here.
 */
function Rig({ world, simRef, viewRef, originRef, apiRef, follow, street, sensitivity, reducedMotion, initial, onUserInput, onZoomOutLimit, onStreetExit, bearingRef, onOrigin }) {
  const controls = useRef();
  const { camera, gl } = useThree();
  const anim = useRef(null);
  const keys = useRef(new Set());
  const st = useRef(null);
  const nav = useRef(null);
  const cb = useRef({});
  cb.current = { onUserInput, onZoomOutLimit, onStreetExit, onOrigin };
  const rm = useRef(reducedMotion);
  rm.current = reducedMotion;
  const followRef = useRef(follow);
  followRef.current = follow;
  const MAXD = 30000;

  const place = (x, z, dist, az = 0, polar = 0.95) => {
    const c = controls.current;
    originRef.current = { x: Math.round(wrapX(x) / CHUNK) * CHUNK, z: Math.round(z / CHUNK) * CHUNK };
    const o = originRef.current;
    const y = Math.max(world.height(x, z), 0);
    c.target.set(dx(o.x, x), y, z - o.z);
    camera.position.copy(c.target).add(tmpV.setFromSphericalCoords(dist, polar, az));
    c.update();
    viewRef.current = { x: wrapX(x), z, dist, y };
    cb.current.onOrigin?.();
  };

  useEffect(() => {
    place(initial.x, initial.z, initial.dist ?? 900, initial.az ?? 0, initial.polar ?? (initial.dist > 6000 ? 0.12 : 0.95));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const c = () => controls.current;
    const worldOf = (v) => ({ x: wrapX(originRef.current.x + v.x), z: originRef.current.z + v.z });
    apiRef.current = {
      getView: () => {
        const sph = new THREE.Spherical().setFromVector3(camera.position.clone().sub(c().target));
        const w = worldOf(c().target);
        return { x: Math.round(w.x * 10) / 10, z: Math.round(w.z * 10) / 10, dist: Math.round(sph.radius * 10) / 10, az: Math.round(sph.theta * 1000) / 1000, polar: Math.round(sph.phi * 1000) / 1000 };
      },
      setView: (v) => {
        anim.current = null;
        place(v.x, v.z, v.dist ?? 900, v.az ?? 0, v.polar ?? 0.95);
      },
      /** Travel to a point: near targets glide, far ones rise, cross and descend — never a cut to a different map. */
      flyTo: (x, z, dist = 600, { polar = null } = {}) => new Promise((resolve) => {
        const from = apiRef.current.getView();
        if (rm.current) {
          place(x, z, dist, from.az, polar ?? Math.min(from.polar, 1.1));
          resolve(true);
          return;
        }
        anim.current?.resolve(false);
        const span = Math.hypot(dx(from.x, x), z - from.z);
        anim.current = { from, to: { x, z: clampZ(z), dist, polar: polar ?? Math.min(Math.max(from.polar, 0.5), 1.1) }, span, t: 0, dur: Math.min(7, 1.2 + span / 9000), resolve };
      }),
      project: (x, y, z) => {
        const o = originRef.current;
        tmpV.set(dx(o.x, x), y, z - o.z).project(camera);
        const r = gl.domElement.getBoundingClientRect();
        return { x: r.left + ((tmpV.x + 1) / 2) * r.width, y: r.top + ((1 - tmpV.y) / 2) * r.height, visible: tmpV.z < 1 && Math.abs(tmpV.x) <= 1 && Math.abs(tmpV.y) <= 1 };
      },
      zoom: (f) => {
        const off = camera.position.clone().sub(c().target);
        camera.position.copy(c().target).add(off.setLength(Math.max(10, Math.min(MAXD, off.length() * f))));
      },
      rotate: (deg) => {
        const sph = new THREE.Spherical().setFromVector3(camera.position.clone().sub(c().target));
        sph.theta += (deg * Math.PI) / 180;
        camera.position.copy(c().target).add(tmpV.setFromSpherical(sph));
      },
      tilt: (deg) => {
        const sph = new THREE.Spherical().setFromVector3(camera.position.clone().sub(c().target));
        sph.phi = Math.max(0.1, Math.min(Math.PI * 0.48, sph.phi + (deg * Math.PI) / 180));
        camera.position.copy(c().target).add(tmpV.setFromSpherical(sph));
      },
      north: () => apiRef.current.rotate((-new THREE.Spherical().setFromVector3(camera.position.clone().sub(c().target)).theta * 180) / Math.PI),
      cancel: () => {
        anim.current?.resolve(false);
        anim.current = null;
      },
      settled: () => !anim.current,
      street: {
        move: (dir) => {
          if (st.current) st.current.cmd = { dir, until: performance.now() + 900 };
        },
        turn: (deg) => {
          if (st.current) st.current.yaw += (deg * Math.PI) / 180;
        },
        state: () => (st.current ? { x: st.current.x, z: st.current.z, yaw: st.current.yaw, name: st.current.name, node: st.current.a } : null),
        nav: () => nav.current,
      },
    };
  }, [camera, gl, apiRef, world]); // eslint-disable-line react-hooks/exhaustive-deps

  // street level on/off
  useEffect(() => {
    const c = controls.current;
    if (!street) {
      if (st.current) {
        const s = st.current;
        st.current = null;
        camera.fov = 40;
        camera.updateProjectionMatrix();
        place(s.x, s.z, 90, s.yaw + Math.PI, 1.05);
      }
      return undefined;
    }
    const v = viewRef.current;
    nav.current = buildNav(world, simRef.current, v.x, v.z);
    let best = null;
    for (const id of nav.current.ids) {
      if (!nav.current.adj[id].length) continue;
      const n = nav.current.nodes[id];
      const d = Math.hypot(dx(n.x, v.x), v.z - n.z);
      if (!best || d < best.d) best = { id, d };
    }
    if (!best || best.d > 1200) {
      cb.current.onStreetExit?.('No streets, roads or trails near here — keep exploring with the free camera.');
      return undefined;
    }
    const n = nav.current.nodes[best.id];
    const look = tmpV.subVectors(c.target, camera.position);
    st.current = { a: best.id, b: null, s: 0, x: n.x, z: n.z, yaw: Math.atan2(look.x, look.z), pitch: -0.04, drag: null, name: nav.current.adj[best.id][0]?.name ?? '' };
    anim.current = null;
    camera.fov = 62;
    camera.updateProjectionMatrix();
    const el = gl.domElement;
    const down = (e) => {
      st.current.drag = { x: e.clientX, y: e.clientY, id: e.pointerId };
    };
    const move = (e) => {
      const s = st.current;
      if (!s?.drag || s.drag.id !== e.pointerId) return;
      s.yaw -= (e.clientX - s.drag.x) * 0.005 * sensitivity;
      s.pitch = Math.max(-1.1, Math.min(1.1, s.pitch - (e.clientY - s.drag.y) * 0.004 * sensitivity));
      s.drag.x = e.clientX;
      s.drag.y = e.clientY;
    };
    const up = () => {
      if (st.current) st.current.drag = null;
    };
    el.addEventListener('pointerdown', down);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return () => {
      el.removeEventListener('pointerdown', down);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [street, world.version]);

  useEffect(() => {
    const typing = (e) => e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement;
    const NAVK = ['w', 'a', 's', 'd', 'q', 'e', 'r', 'f', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', '=', '+', '-', '_'];
    const kd = (e) => {
      if (typing(e) || e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (NAVK.includes(k)) {
        keys.current.add(k);
        anim.current?.resolve(false);
        anim.current = null;
        cb.current.onUserInput?.();
        if (k.startsWith('arrow')) e.preventDefault();
      } else if (k === 'n') apiRef.current?.north();
    };
    const ku = (e) => keys.current.delete(e.key.toLowerCase());
    const blur = () => keys.current.clear();
    let outs = 0;
    let lastOut = 0;
    const wheel = (e) => {
      if (st.current) return;
      anim.current?.resolve(false);
      anim.current = null;
      cb.current.onUserInput?.();
      if (e.deltaY > 0 && viewRef.current.dist > MAXD * 0.95) {
        const now = performance.now();
        outs = now - lastOut < 900 ? outs + 1 : 1;
        lastOut = now;
        if (outs >= 3) {
          outs = 0;
          cb.current.onZoomOutLimit?.();
        }
      } else outs = 0;
    };
    window.addEventListener('keydown', kd);
    window.addEventListener('keyup', ku);
    window.addEventListener('blur', blur);
    gl.domElement.addEventListener('wheel', wheel, { passive: true });
    return () => {
      window.removeEventListener('keydown', kd);
      window.removeEventListener('keyup', ku);
      window.removeEventListener('blur', blur);
      gl.domElement.removeEventListener('wheel', wheel);
    };
  }, [gl, apiRef, viewRef]);

  useFrame((_, rawDt) => {
    const c = controls.current;
    if (!c) return;
    const dt = Math.min(rawDt, 0.1);
    const K = keys.current;
    const o = originRef.current;
    const s = st.current;
    if (s) {
      // ---- street level: glide along the network; rebuild it (same node ids) as you travel
      let N2 = nav.current;
      if (Math.hypot(dx(N2.x, s.x), s.z - N2.z) > 1400) {
        N2 = nav.current = buildNav(world, simRef.current, s.x, s.z);
        if (!N2.nodes[s.a] || (s.b && !N2.nodes[s.b])) {
          st.current = null;
          cb.current.onStreetExit?.('The street ended here.');
          return;
        }
      }
      const cmd = s.cmd && performance.now() < s.cmd.until ? s.cmd.dir : 0;
      const fwd = (K.has('w') || K.has('arrowup') ? 1 : 0) - (K.has('s') || K.has('arrowdown') ? 1 : 0) + cmd;
      const turn = (K.has('a') || K.has('arrowleft') || K.has('q') ? 1 : 0) - (K.has('d') || K.has('arrowright') || K.has('e') ? 1 : 0);
      s.yaw += turn * dt * 1.9;
      let step = Math.sign(fwd) * (K.has('shift') ? 40 : 16) * dt;
      let guard = 0;
      while (Math.abs(step) > 1e-4 && guard++ < 8) {
        if (!s.b) {
          const want = step > 0 ? s.yaw : s.yaw + Math.PI;
          const A = N2.nodes[s.a];
          let best = null;
          for (const e of N2.adj[s.a]) {
            const B = N2.nodes[e.to];
            const dot = (Math.sin(want) * dx(A.x, B.x) + Math.cos(want) * (B.z - A.z)) / e.len - (e.to === s.from ? 0.6 : 0);
            if (dot >= 0.12 && (!best || dot > best.dot)) best = { ...e, dot };
          }
          if (!best) break;
          s.b = best.to;
          s.len = best.len;
          s.s = 0;
          s.name = best.name ?? s.name;
          s.back = step < 0;
        }
        const dir = s.back ? -1 : 1;
        const want = s.s + step * dir;
        if (want >= s.len) {
          step -= (s.len - s.s) * dir;
          s.from = s.a;
          s.a = s.b;
          s.b = null;
        } else if (want <= 0) {
          step -= -s.s * dir;
          s.b = null;
          s.from = null;
        } else {
          s.s = want;
          step = 0;
        }
      }
      const A = N2.nodes[s.a];
      if (s.b) {
        const B = N2.nodes[s.b];
        const f = s.s / s.len;
        s.x = wrapX(A.x + dx(A.x, B.x) * f);
        s.z = A.z + (B.z - A.z) * f;
        if (fwd > 0 && !s.drag && !s.back) {
          let d = Math.atan2(dx(A.x, B.x), B.z - A.z) - s.yaw;
          while (d > Math.PI) d -= Math.PI * 2;
          while (d < -Math.PI) d += Math.PI * 2;
          s.yaw += d * Math.min(1, dt * 2.2);
        }
      } else {
        s.x = A.x;
        s.z = A.z;
      }
      if (Math.abs(dx(o.x, s.x)) > 1500 || Math.abs(s.z - o.z) > 1500) {
        originRef.current = { x: Math.round(s.x / CHUNK) * CHUNK, z: Math.round(s.z / CHUNK) * CHUNK };
        cb.current.onOrigin?.();
      }
      const o2 = originRef.current;
      const y = Math.max(world.height(s.x, s.z), 0.4) + 2.3;
      camera.position.set(dx(o2.x, s.x), y, s.z - o2.z);
      const cp = Math.cos(s.pitch);
      tmpV.set(camera.position.x + Math.sin(s.yaw) * cp * 10, y + Math.sin(s.pitch) * 10, camera.position.z + Math.cos(s.yaw) * cp * 10);
      camera.lookAt(tmpV);
      c.target.copy(tmpV);
      if (camera.near !== 0.4) {
        camera.near = 0.4;
        camera.far = 9000;
        camera.updateProjectionMatrix();
      }
      viewRef.current = { x: s.x, z: s.z, dist: 60, y: y - 2.3, street: true };
      if (bearingRef) bearingRef.current = ((s.yaw * 180) / Math.PI + 180 + 3600) % 360;
      return;
    }
    // ---- free camera
    const off = camera.position.clone().sub(c.target);
    let dist = off.length();
    if (K.size) {
      const sp = dt * 1.6;
      const px = (K.has('d') || K.has('arrowright') ? 1 : 0) - (K.has('a') || K.has('arrowleft') ? 1 : 0);
      const pz = (K.has('w') || K.has('arrowup') ? 1 : 0) - (K.has('s') || K.has('arrowdown') ? 1 : 0);
      if (px || pz) {
        const f = tmpV.subVectors(c.target, camera.position).setY(0).normalize();
        const move = new THREE.Vector3(f.x * pz - f.z * px, 0, f.z * pz + f.x * px).multiplyScalar(dist * 0.55 * sp);
        c.target.add(move);
        camera.position.add(move);
      }
      const rot = (K.has('q') ? 1 : 0) - (K.has('e') ? 1 : 0);
      const tilt = (K.has('f') ? 1 : 0) - (K.has('r') ? 1 : 0);
      const zoom = (K.has('-') || K.has('_') ? 1 : 0) - (K.has('=') || K.has('+') ? 1 : 0);
      if (rot || tilt || zoom) {
        const sph = new THREE.Spherical().setFromVector3(camera.position.clone().sub(c.target));
        sph.theta += rot * sp;
        sph.phi = Math.max(0.1, Math.min(Math.PI * 0.48, sph.phi + tilt * sp * 0.7));
        sph.radius = Math.max(10, Math.min(MAXD, sph.radius * (1 + zoom * sp)));
        camera.position.copy(c.target).add(tmpV.setFromSpherical(sph));
      }
    }
    const a = anim.current;
    if (a) {
      a.t = Math.min(1, a.t + dt / a.dur);
      const k = a.t < 0.5 ? 4 * a.t ** 3 : 1 - (-2 * a.t + 2) ** 3 / 2;
      const x = a.from.x + dx(a.from.x, a.to.x) * k;
      const z = a.from.z + (a.to.z - a.from.z) * k;
      // long hops rise to see the country in between, then come back down
      const arc = Math.sin(Math.PI * k) * Math.min(MAXD * 0.8, a.span * 0.55);
      const d = Math.max(a.from.dist + (a.to.dist - a.from.dist) * k, arc);
      const polar = a.from.polar + (a.to.polar - a.from.polar) * k - Math.sin(Math.PI * k) * Math.min(0.5, a.span / 40000);
      place(x, z, d, a.from.az, Math.max(0.1, polar));
      if (a.t >= 1) {
        anim.current = null;
        a.resolve(true);
      }
      return;
    }
    const f = followRef.current;
    if (f) {
      const p = f.get();
      if (p) {
        const y = Math.max(p.y ?? world.height(p.x, p.z), 0);
        tmpV.set(dx(o.x, p.x), y, p.z - o.z);
        // the same easing at any frame rate: at 60 fps this is 0.2 a frame, on a slow machine it is nearly rigid
        const delta = tmpV.sub(c.target).multiplyScalar(1 - Math.exp(-Math.min(0.5, dt) * 13.4));
        c.target.add(delta);
        camera.position.add(delta);
      }
    }
    // the pivot rides the ground; the poles are the edge of the chart
    const tw = { x: wrapX(o.x + c.target.x), z: o.z + c.target.z };
    if (Math.abs(tw.z) > ZLIM) {
      const fix = clampZ(tw.z) - tw.z;
      c.target.z += fix;
      camera.position.z += fix;
      tw.z += fix;
    }
    const gy = Math.max(world.height(tw.x, tw.z), 0);
    const dy = (gy - c.target.y) * Math.min(1, dt * 6);
    c.target.y += dy;
    camera.position.y += dy;
    dist = camera.position.distanceTo(c.target);
    const near = Math.min(60, Math.max(0.6, dist * 0.02));
    if (Math.abs(near - camera.near) / camera.near > 0.1) {
      camera.near = near;
      camera.far = Math.max(6000, dist * 14);
      camera.updateProjectionMatrix();
    }
    const cw = { x: o.x + camera.position.x, z: o.z + camera.position.z };
    const floor = Math.max(world.height(cw.x, cw.z), 0) + 2.5;
    if (camera.position.y < floor) camera.position.y = floor;
    c.update();
    viewRef.current = { x: tw.x, z: tw.z, dist, y: gy };
    if (bearingRef) bearingRef.current = ((-c.getAzimuthalAngle() * 180) / Math.PI + 360) % 360;
    // keep numbers small: move the origin when the pivot has wandered
    if (Math.abs(c.target.x) > 1500 || Math.abs(c.target.z) > 1500) {
      const sx = Math.round(c.target.x / CHUNK) * CHUNK;
      const sz = Math.round(c.target.z / CHUNK) * CHUNK;
      originRef.current = { x: wrapX(o.x + sx), z: o.z + sz };
      c.target.x -= sx;
      c.target.z -= sz;
      camera.position.x -= sx;
      camera.position.z -= sz;
      c.update();
      cb.current.onOrigin?.();
    }
  });

  return (
    <OrbitControls
      ref={controls} makeDefault enabled={!street} enableDamping dampingFactor={0.12} minDistance={10} maxDistance={MAXD} maxPolarAngle={Math.PI * 0.48} minPolarAngle={0.08}
      screenSpacePanning={false} zoomToCursor panSpeed={1.2 * sensitivity} rotateSpeed={sensitivity} zoomSpeed={sensitivity}
      onStart={() => {
        anim.current?.resolve(false);
        anim.current = null;
        cb.current.onUserInput?.();
      }}
    />
  );
}

/** Clicks: an agent near the pointer, else the ground. */
function Picker({ world, originRef, nearRef, onPickAgent, onGround, tapRef }) {
  const { camera, gl, scene } = useThree();
  // the latest handlers, read at the moment of the tap: a tap right after switching tools must never use the old tool
  const cb = useRef({ onPickAgent, onGround });
  cb.current = { onPickAgent, onGround };
  useEffect(() => {
    const el = gl.domElement;
    let down = null;
    const pd = (e) => {
      down = { x: e.clientX, y: e.clientY };
    };
    const pu = (e) => {
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 7) return;
      const r = el.getBoundingClientRect();
      const o = originRef.current;
      const near = nearRef.current;
      let best = null;
      const consider = (a, kind, x, y, z, pad) => {
        tmpV.set(dx(o.x, x), y + 1, z - o.z).project(camera);
        if (tmpV.z > 1) return;
        const d = Math.hypot(r.left + ((tmpV.x + 1) / 2) * r.width - e.clientX, r.top + ((1 - tmpV.y) / 2) * r.height - e.clientY);
        if (d < pad && (!best || d < best.d)) best = { d, a, kind };
      };
      // tapRef is written by the page itself, so it is current even before this canvas has re-rendered
      const { onPickAgent, onGround } = tapRef?.current ?? cb.current;
      if (onPickAgent) {
        for (const p of near.people) consider(p, 'resident', p.x, p.y ?? 0, p.z, 22);
        for (const c of near.vehicles) consider(c, c.kind === 'car' ? 'resident' : 'vehicle', c.px ?? c.x, c.y ?? 0, c.pz ?? c.z, 26);
        for (const b of near.boats) consider(b, 'vehicle', b.x, 0.5, b.z, 30);
        for (const h of near.herds) consider(h, 'herd', h.x, h.y ?? 0, h.z, 30);
      }
      if (best) {
        onPickAgent(best.kind, best.a);
        return;
      }
      const ray = new THREE.Raycaster();
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
      const terrain = scene.getObjectByName('terrain');
      const hit = terrain ? ray.intersectObjects(terrain.children.filter((m) => m.userData.tile), false)[0] : null;
      let p = hit?.point;
      if (!p || p.y < 0) {
        // open water: where the ray meets sea level
        const t = -ray.ray.origin.y / ray.ray.direction.y;
        if (t > 0) p = ray.ray.origin.clone().addScaledVector(ray.ray.direction, t);
      }
      if (p) onGround?.({ x: wrapX(o.x + p.x), z: o.z + p.z, y: world.height(wrapX(o.x + p.x), o.z + p.z) }, e);
    };
    el.addEventListener('pointerdown', pd);
    el.addEventListener('pointerup', pu);
    return () => {
      el.removeEventListener('pointerdown', pd);
      el.removeEventListener('pointerup', pu);
    };
  }, [camera, gl, scene, world, originRef, nearRef]);
  return null;
}

function Labels({ world, viewRef, originRef, version, show, selected, marks }) {
  const [, setTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTick((n) => n + 1), 500);
    return () => clearInterval(id);
  }, []);
  void version;
  const v = viewRef.current;
  const o = originRef.current;
  if (!v || !show) return null;
  const range = Math.max(5000, v.dist * 3.2);
  const list = world.m.settlements.map((s) => ({ s, d: Math.hypot(dx(s.x, v.x), v.z - s.z) })).filter((q) => q.d < range && (v.dist < 9000 || q.s.kind !== 'village') && (v.dist < 2500 || !q.s.remote || q.d < 4000)).sort((a, b) => a.d - b.d).slice(0, 12);
  return (
    <group>
      {list.map(({ s }) => (
        <Html key={s.id} position={[dx(o.x, s.x), s.elev + (s.kind === 'city' ? 70 : 40) + v.dist * 0.02, s.z - o.z]} center zIndexRange={[3, 0]} style={{ pointerEvents: 'none' }}>
          <div className={`region-label kind-${s.kind === 'city' ? 'city' : s.remote ? 'wild' : 'coast'}`}>{s.name}</div>
        </Html>
      ))}
      {world.m.volcanoes.filter((q) => Math.hypot(dx(q.x, v.x), v.z - q.z) < range).map((q) => (
        <Html key={q.id} position={[dx(o.x, q.x), q.base + q.peak + 60, q.z - o.z]} center zIndexRange={[3, 0]} style={{ pointerEvents: 'none' }}>
          <div className="region-label kind-volcano">{q.name}</div>
        </Html>
      ))}
      {(marks ?? []).filter((m) => Math.hypot(dx(m.x, v.x), v.z - m.z) < range).map((m) => (
        <group key={m.id} position={[dx(o.x, m.x), Math.max(world.height(m.x, m.z), 0), m.z - o.z]}>
          <mesh geometry={GEO.cyl6} scale={[0.6, 16, 0.6]}><meshBasicMaterial color="#7a1f3d" /></mesh>
          <mesh geometry={GEO.sphere} position={[0, 17.5, 0]} scale={[5, 5, 5]}><meshBasicMaterial color="#e11d74" /></mesh>
          <Html position={[0, 24, 0]} center style={{ pointerEvents: 'none' }}><div className="tag">{m.name}</div></Html>
        </group>
      ))}
      {selected && (
        <Html position={[dx(o.x, selected.x), (selected.y ?? 0) + 4.5, selected.z - o.z]} center zIndexRange={[4, 3]} style={{ pointerEvents: 'none' }}>
          <div className="tag tag-person">{selected.name}</div>
        </Html>
      )}
    </group>
  );
}

function Stats({ statsRef }) {
  const { gl } = useThree();
  useFrame((_, dt) => {
    const s = statsRef.current;
    s.frames = (s.frames ?? 0) + 1;
    s.frameMs = (s.frameMs ?? 0) + dt * 1000;
    s.maxFrameMs = Math.max(s.maxFrameMs ?? 0, dt * 1000);
    if (dt > 0.05) s.longFrames = (s.longFrames ?? 0) + 1;
    s.calls = gl.info.render.calls;
    s.triangles = gl.info.render.triangles;
    s.geometries = gl.info.memory.geometries;
  });
  return null;
}

export function WorldScene({
  world, simRef, store, viewRef, originRef, apiRef, statsRef, nearRef, quality = 'medium', detailRadius, chunkFade = true, sensitivity = 1, reducedMotion = false, initial, follow = null, street = false,
  showLabels = true, selected = null, marks = null, draft = null, onUserInput, onZoomOutLimit, onStreetExit, onPickAgent, onGround, tapRef, bearingRef,
}) {
  const q = QUALITY[quality] ?? QUALITY.medium;
  const [originVersion, setOriginVersion] = useState(0);
  // the existing day/night rig, fed with local solar time and the weather where you are looking
  const lightSim = useRef(null);
  lightSim.current ??= {
    region: true, acc: 0,
    get t() {
      return simRef.current.t + tzOf(viewRef.current?.x ?? 0);
    },
    weather: { at: () => simRef.current.weatherAt(viewRef.current.x, viewRef.current.z) },
  };
  const o = originRef.current;
  return (
    <Canvas key={quality} shadows={q.shadows} dpr={[1, q.dpr]} camera={{ fov: 40, near: 1.5, far: 60000, position: [0, 900, 900] }} gl={{ antialias: q.antialias, powerPreference: 'high-performance' }}>
      <fog attach="fog" args={['#b9dcef', 900, 3800]} />
      <Lighting simRef={lightSim} span={{ w: 1600, d: 1600 }} shadows={q.shadows} shadowMap={q.shadowMap} />
      <Stats statsRef={statsRef} />
      <Streamer world={world} store={store} viewRef={viewRef} originRef={originRef} quality={quality} detailRadius={detailRadius} chunkFade={chunkFade} statsRef={statsRef} />
      <FarRoads world={world} viewRef={viewRef} originRef={originRef} />
      <Sky simRef={simRef} viewRef={viewRef} originRef={originRef} />
      <Agents world={world} simRef={simRef} viewRef={viewRef} originRef={originRef} nearRef={nearRef} selectedId={selected?.id ?? null} />
      <Labels world={world} viewRef={viewRef} originRef={originRef} version={originVersion} show={showLabels && !street} selected={selected} marks={marks} />
      {draft && draft.length > 0 && (
        <group>
          {draft.length > 1 && <Line points={draft.map((p) => [dx(o.x, p.x), Math.max(world.height(p.x, p.z), 0) + 2, p.z - o.z])} color="#ff4fa3" lineWidth={5} depthTest={false} renderOrder={9} />}
          {draft.map((p, k) => (
            <mesh key={k} geometry={GEO.sphere} position={[dx(o.x, p.x), Math.max(world.height(p.x, p.z), 0) + 2, p.z - o.z]} scale={[5, 5, 5]} renderOrder={10}>
              <meshBasicMaterial color={p.snap ? '#38bdf8' : '#ff4fa3'} depthTest={false} />
            </mesh>
          ))}
        </group>
      )}
      <Picker world={world} originRef={originRef} nearRef={nearRef} onPickAgent={onPickAgent} onGround={onGround} tapRef={tapRef} />
      <Rig
        world={world} simRef={simRef} viewRef={viewRef} originRef={originRef} apiRef={apiRef} follow={follow} street={street} sensitivity={sensitivity} reducedMotion={reducedMotion}
        initial={initial} onUserInput={onUserInput} onZoomOutLimit={onZoomOutLimit} onStreetExit={onStreetExit} bearingRef={bearingRef} onOrigin={() => setOriginVersion((n) => n + 1)}
      />
    </Canvas>
  );
}

export { W, BIOME };
