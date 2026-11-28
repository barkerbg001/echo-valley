// Static regional layers: terrain, water, roads, bridges, trails, lots, vegetation, coast props.
import { memo, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { GRID_N, CELL, HALF } from '../../engine/terrain.js';
import { GEO, mat, COLORS } from '../assets.js';
import { Instanced } from '../Instanced.jsx';

const BIOME_COLORS = {
  0: '#c8b98d', // seabed
  1: '#ead9a6', // beach
  2: '#9cc477', // grass
  3: '#6e9a4c', // forest floor
  4: '#4b423d', // volcanic
  5: '#b9b2a3', // urban
  6: '#8fa79b', // river/lake bed
  7: '#aab97a', // high grass
  8: '#7c7064', // rock
};

const RELIEF = [[0, '#f2e6b8'], [3, '#b8d48a'], [15, '#8cbf6e'], [35, '#c9c27a'], [60, '#c49a62'], [95, '#9a7658'], [130, '#bdb3aa'], [170, '#f4f2ee']];
export const RELIEF_LEGEND = RELIEF;
const SEA_RELIEF = [[0, '#9fd0e6'], [-6, '#6aaed1'], [-16, '#3f82b4'], [-28, '#28568f']];

/** Hypsometric tint with contour bands every 10 m (the "terrain" layer). */
function reliefColor(c, h) {
  const ramp = h >= 0 ? RELIEF : SEA_RELIEF;
  let k = 0;
  while (k < ramp.length - 2 && Math.abs(h) >= Math.abs(ramp[k + 1][0])) k++;
  const f = Math.max(0, Math.min(1, (h - ramp[k][0]) / (ramp[k + 1][0] - ramp[k][0])));
  c.set(ramp[k][1]).lerp(tmpC.set(ramp[k + 1][1]), f);
  if (h > 0.5 && ((h % 10) + 10) % 10 < 1.1) c.multiplyScalar(0.72);
}
const tmpC = new THREE.Color();

export const Terrain = memo(function Terrain({ world, relief = false, handlers = null, liveRef = null }) {
  const geom = useMemo(() => {
    const g = new THREE.PlaneGeometry(HALF * 2, HALF * 2, GRID_N - 1, GRID_N - 1);
    g.rotateX(-Math.PI / 2);
    const pos = g.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const c = new THREE.Color();
    const hs = world.terrain.heights;
    for (let k = 0; k < pos.count; k++) {
      // PlaneGeometry rotated: vertices run row-major from -z to +z, -x to +x
      const i = k % GRID_N;
      const j = Math.floor(k / GRID_N);
      const gi = j * GRID_N + i;
      const h = hs[gi];
      pos.setY(k, h);
      if (relief) reliefColor(c, h);
      else {
        c.set(BIOME_COLORS[world.biome[gi]] ?? '#9cc477');
        // gentle height shading and a lighter tint up high
        const shade = 0.92 + Math.min(0.18, Math.max(-0.12, h / 400));
        c.multiplyScalar(shade);
        if (world.biome[gi] === 0) c.lerp(tmpC.set('#5d7f8c'), Math.min(0.75, -h / 25));
      }
      colors[k * 3] = c.r;
      colors[k * 3 + 1] = c.g;
      colors[k * 3 + 2] = c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    g.computeVertexNormals();
    return g;
  }, [world, relief]);
  // Live editing: brushes move vertices in place; colours catch up when the world is rebuilt.
  if (liveRef) {
    liveRef.current = (heights, cells) => {
      const pos = geom.attributes.position;
      for (const c of cells) pos.setY(c, heights[c]);
      pos.needsUpdate = true;
      geom.computeVertexNormals();
      geom.computeBoundingSphere();
    };
  }
  const material = useMemo(() => new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.95 }), []);
  // Edge walls so the land block reads as a diorama from low angles (below the seabed, never at sea level).
  const skirt = useMemo(() => {
    const hs = world.terrain.heights;
    const pos = [];
    const bottom = -34;
    const edge = (getIJ) => {
      for (let k = 0; k < GRID_N - 1; k++) {
        const [i0, j0] = getIJ(k);
        const [i1, j1] = getIJ(k + 1);
        const x0 = -HALF + i0 * CELL;
        const z0 = -HALF + j0 * CELL;
        const x1 = -HALF + i1 * CELL;
        const z1 = -HALF + j1 * CELL;
        const h0 = hs[j0 * GRID_N + i0];
        const h1 = hs[j1 * GRID_N + i1];
        pos.push(x0, h0, z0, x1, h1, z1, x1, bottom, z1, x0, h0, z0, x1, bottom, z1, x0, bottom, z0);
      }
    };
    edge((k) => [k, 0]);
    edge((k) => [GRID_N - 1, k]);
    edge((k) => [GRID_N - 1 - k, GRID_N - 1]);
    edge((k) => [0, GRID_N - 1 - k]);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    return g;
  }, [world]);
  return (
    <group>
      <mesh geometry={geom} material={material} receiveShadow name="terrain" {...(handlers ?? {})} />
      <mesh geometry={skirt} material={mat('#6b5a48', { side: THREE.DoubleSide })} />
    </group>
  );
});

const seaUniforms = { uTime: { value: 0 } };
const seaMaterial = (() => {
  const m = new THREE.MeshStandardMaterial({ color: '#3f8fb5', roughness: 0.3, metalness: 0.05, transparent: true, opacity: 0.9 });
  // Analytic wave normals keep the surface smooth (flat shading produced a checkerboard).
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = seaUniforms.uTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace(
        '#include <beginnormal_vertex>',
        `float ddx = cos(position.x * 0.045 + uTime * 0.9) * 0.45 * 0.045 + cos((position.x + position.z) * 0.11 + uTime * 2.1) * 0.12 * 0.11;
        float ddz = -sin(position.z * 0.06 + uTime * 1.25) * 0.35 * 0.06 + cos((position.x + position.z) * 0.11 + uTime * 2.1) * 0.12 * 0.11;
        vec3 objectNormal = normalize(vec3(-ddx * 3.0, 1.0, -ddz * 3.0));
        #ifdef USE_TANGENT
        vec3 objectTangent = vec3(1.0, 0.0, 0.0);
        #endif`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        transformed.y += sin(position.x * 0.045 + uTime * 0.9) * 0.45 + cos(position.z * 0.06 + uTime * 1.25) * 0.35 + sin((position.x + position.z) * 0.11 + uTime * 2.1) * 0.12;`,
      );
  };
  return m;
})();

export const Water = memo(function Water({ world, segments = 220 }) {
  // an inland valley's river stops at the edge of the tile; open sea runs to the horizon
  const span = world.style === 'valley' ? HALF * 2 : 4200;
  const seaGeo = useMemo(() => new THREE.PlaneGeometry(span, span, segments, segments).rotateX(-Math.PI / 2), [span, segments]);
  useFrame((_, dt) => {
    seaUniforms.uTime.value += Math.min(dt, 0.1);
  });
  const river = useMemo(() => ribbon((world.river ?? []).map((p) => ({ x: p.x, z: p.z, y: p.y ?? 0.3 })), 7, () => 0), [world]);
  const lake = world.lake;
  return (
    <group>
      <mesh geometry={seaGeo} material={seaMaterial} position={[0, 0, 0]} />
      {lake && <mesh geometry={GEO.disc} material={mat('#4f9cc0', { roughness: 0.15, transparent: true, opacity: 0.9 })} position={[lake.x, lake.level + 0.9, lake.z]} scale={[lake.r + 2, 1, lake.r + 2]} />}
      {river && <mesh geometry={river} material={mat('#4f9cc0', { roughness: 0.2, side: THREE.DoubleSide })} />}
    </group>
  );
});

/** Flat ribbon geometry along a polyline; y from yFn(x, z) unless points carry y. */
export function mergeRibbonList(list) {
  return mergeRibbons(list);
}

export function ribbon(pts, width, yFn, lift = 0, step = 3) {
  if (!pts || pts.length < 2) return null;
  const dense = [];
  for (let k = 1; k < pts.length; k++) {
    const a = pts[k - 1];
    const b = pts[k];
    const L = Math.hypot(b.x - a.x, b.z - a.z);
    const n = Math.max(1, Math.ceil(L / step));
    for (let s = k === 1 ? 0 : 1; s <= n; s++) {
      const f = s / n;
      const x = a.x + (b.x - a.x) * f;
      const z = a.z + (b.z - a.z) * f;
      const y = a.y !== undefined && b.y !== undefined ? a.y + (b.y - a.y) * f : yFn(x, z);
      dense.push({ x, z, y: y + lift });
    }
  }
  const pos = [];
  const idx = [];
  for (let k = 0; k < dense.length; k++) {
    const p = dense[k];
    const q = dense[Math.min(dense.length - 1, k + 1)];
    const o = dense[Math.max(0, k - 1)];
    let dx = q.x - o.x;
    let dz = q.z - o.z;
    const l = Math.hypot(dx, dz) || 1;
    dx /= l;
    dz /= l;
    pos.push(p.x - dz * (width / 2), p.y, p.z + dx * (width / 2), p.x + dz * (width / 2), p.y, p.z - dx * (width / 2));
    if (k > 0) {
      const b = (k - 1) * 2;
      idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function mergeRibbons(list) {
  const geos = list.filter(Boolean);
  if (!geos.length) return null;
  const pos = [];
  const idx = [];
  let off = 0;
  for (const g of geos) {
    const p = g.attributes.position.array;
    for (let k = 0; k < p.length; k++) pos.push(p[k]);
    for (const i of g.index.array) idx.push(i + off);
    off += p.length / 3;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setIndex(idx);
  out.computeVertexNormals();
  return out;
}

export const Roads = memo(function Roads({ world, ground }) {
  const data = useMemo(() => {
    const roadGeos = [];
    const dashes = [];
    for (const id of world.roads.edgeOrder) {
      const e = world.roads.edges[id];
      if (e.kind !== 'regional') continue;
      roadGeos.push(ribbon(e.pts, 8, ground.road, 0.14, 3));
      for (let k = 1; k < e.pts.length; k++) {
        const a = e.pts[k - 1];
        const b = e.pts[k];
        const L = Math.hypot(b.x - a.x, b.z - a.z);
        for (let s = 4; s < L - 4; s += 9) {
          const x = a.x + ((b.x - a.x) * s) / L;
          const z = a.z + ((b.z - a.z) * s) / L;
          dashes.push({ x, y: ground.road(x, z) + 0.17, z, sx: 0.22, sy: 0.02, sz: 3.2, ry: Math.atan2(b.x - a.x, b.z - a.z) });
        }
      }
    }
    const trailGeos = [];
    const promGeos = [];
    for (const id of world.graph.edgeOrder) {
      const e = world.graph.edges[id];
      if (e.kind !== 'trail' && e.kind !== 'promenade') continue;
      const a = world.graph.nodes[e.a];
      const b = world.graph.nodes[e.b];
      const onPier = id.startsWith('hb:') && (e.a === 'hb:pier' || e.b === 'hb:pier' || /hb:\d/.test(e.a + e.b)) && ground.h((a.x + b.x) / 2, (a.z + b.z) / 2) < 0.4;
      if (onPier) continue;
      (e.kind === 'trail' ? trailGeos : promGeos).push(ribbon([a, b], e.kind === 'trail' ? 1.8 : 3.2, ground.h, 0.12, 3));
    }
    // bridges: deck pillars and rails
    const pillars = [];
    const rails = [];
    for (const br of ground.bridges) {
      const n = Math.max(1, Math.floor(br.len / 14));
      for (let k = 1; k < n; k++) {
        const x = br.a.x + (br.b.x - br.a.x) * (k / n);
        const z = br.a.z + (br.b.z - br.a.z) * (k / n);
        const base = Math.min(ground.h(x, z), 0) - 2;
        pillars.push({ x, y: base, z, sx: 1.4, sy: br.y - base, sz: 1.4 });
      }
      const ry = Math.atan2(br.ux, br.uz);
      for (const side of [-1, 1]) {
        rails.push({ x: (br.a.x + br.b.x) / 2 + br.uz * 4.3 * side, y: br.y + 0.15, z: (br.a.z + br.b.z) / 2 - br.ux * 4.3 * side, sx: 0.3, sy: 1.0, sz: br.len, ry });
      }
    }
    // pier deck from the quay out to sea
    const q = world.harbour.quay;
    const p = world.harbour.pierEnd;
    const pierLen = Math.hypot(p.x - q.x, p.z - q.z);
    const pierRy = Math.atan2(p.x - q.x, p.z - q.z);
    const posts = [];
    for (let s = 6; s < pierLen; s += 8) {
      for (const side of [-1, 1]) {
        const x = q.x + ((p.x - q.x) * s) / pierLen + Math.cos(pierRy) * 2.2 * side;
        const z = q.z + ((p.z - q.z) * s) / pierLen - Math.sin(pierRy) * 2.2 * side;
        posts.push({ x, y: -6, z, sx: 0.5, sy: 7.6, sz: 0.5 });
      }
    }
    return {
      road: mergeRibbons(roadGeos), trail: mergeRibbons(trailGeos), prom: mergeRibbons(promGeos), dashes, pillars, rails, posts,
      pier: { x: (q.x + p.x) / 2, z: (q.z + p.z) / 2, len: pierLen, ry: pierRy },
    };
  }, [world, ground]);
  return (
    <group>
      {data.road && <mesh geometry={data.road} material={mat(COLORS.asphalt, { side: THREE.DoubleSide })} receiveShadow />}
      {data.trail && <mesh geometry={data.trail} material={mat('#c9a978', { side: THREE.DoubleSide })} receiveShadow />}
      {data.prom && <mesh geometry={data.prom} material={mat('#ddd2bc', { side: THREE.DoubleSide })} receiveShadow />}
      <Instanced geometry={GEO.box} material={mat(COLORS.marking)} items={data.dashes} />
      <Instanced geometry={GEO.box} material={mat('#b9b2a5')} items={data.pillars} castShadow />
      <Instanced geometry={GEO.box} material={mat('#e7e2d6')} items={data.rails} castShadow />
      <Instanced geometry={GEO.box} material={mat('#6d4c33')} items={data.posts} />
      <mesh geometry={GEO.box} material={mat('#9a7350')} position={[data.pier.x, 1.1, data.pier.z]} rotation={[0, data.pier.ry, 0]} scale={[4.6, 0.4, data.pier.len]} castShadow receiveShadow />
    </group>
  );
});

export const Lots = memo(function Lots({ world, ground }) {
  const lots = world.plots.filter((p) => p.regional && p.lot);
  return (
    <group>
      {lots.map((p) => {
        const r = p.rect;
        const y = ground.h((r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2);
        const bays = world.parking.lots[p.id].map((id) => world.parking.spots[id]);
        return (
          <group key={p.id}>
            <mesh geometry={GEO.box} material={mat(COLORS.asphalt)} position={[(r.x0 + r.x1) / 2, y - 0.3, (r.z0 + r.z1) / 2]} scale={[r.x1 - r.x0, 0.45, r.z1 - r.z0]} receiveShadow />
            <Instanced geometry={GEO.box} material={mat(COLORS.marking)} items={bays.map((b) => ({ x: b.x + 1.6, y: y + 0.16, z: b.z, sx: 0.12, sy: 0.02, sz: 5 }))} />
            {p.kind === 'carpark' && p.id === 'trailhead' && (
              <group position={[r.x1 - 3, y, r.z0 + 3]}>
                <mesh geometry={GEO.box} material={mat('#6b4c33')} scale={[0.25, 2.6, 0.25]} />
                <mesh geometry={GEO.box} material={mat('#3f6e5a')} position={[0, 1.9, 0.1]} scale={[2.4, 1.1, 0.1]} />
              </group>
            )}
          </group>
        );
      })}
    </group>
  );
});

export const Nature = memo(function Nature({ world, ground, density = 1 }) {
  const data = useMemo(() => {
    const trunks = [];
    const round = [];
    const cone = [];
    const rocks = [];
    const all = world.vegetation.trees;
    for (let n = 0; n < all.length; n++) {
      const t = all[n];
      if (density < 1 && ((n * 7919) % 100) / 100 >= density) continue; // quality: thin the forest evenly
      const y = ground.h(t.x, t.z);
      if (t.v === 2) {
        rocks.push({ x: t.x, y: y - 0.3, z: t.z, sx: 2.2 * t.s, sy: 1.4 * t.s, sz: 1.8 * t.s, ry: t.x });
        continue;
      }
      trunks.push({ x: t.x, y, z: t.z, sx: 0.5 * t.s, sy: 2.6 * t.s, sz: 0.5 * t.s });
      if (t.v === 1) cone.push({ x: t.x, y: y + 1.6 * t.s, z: t.z, sx: 3.4 * t.s, sy: 6.5 * t.s, sz: 3.4 * t.s });
      else round.push({ x: t.x, y: y + 4.2 * t.s, z: t.z, sx: 4.4 * t.s, sy: 4 * t.s, sz: 4.4 * t.s });
    }
    // beach umbrellas and a lifeguard hut
    const umbrellas = (world.places.beach?.spots ?? []).filter((_, k) => k % 2 === 0).map((s) => ({ x: s.x + 1.5, y: ground.h(s.x, s.z), z: s.z + 1.5 }));
    return { trunks, round, cone, rocks, umbrellas };
  }, [world, ground, density]);
  const colors = ['#e4572e', '#29335c', '#f3a712', '#2b9348'];
  return (
    <group>
      <Instanced geometry={GEO.cyl6} material={mat(COLORS.trunk)} items={data.trunks} castShadow />
      <Instanced geometry={GEO.sphere} material={mat(COLORS.leaf[0])} items={data.round} castShadow />
      <Instanced geometry={GEO.cone} material={mat(COLORS.leaf[2])} items={data.cone} castShadow />
      <Instanced geometry={GEO.sphere} material={mat('#6f665e')} items={data.rocks} castShadow />
      {data.umbrellas.map((u, k) => (
        <group key={k} position={[u.x, u.y, u.z]}>
          <mesh geometry={GEO.cyl} material={mat('#eeeeee')} scale={[0.1, 2.4, 0.1]} />
          <mesh geometry={GEO.cone} material={mat(colors[k % colors.length])} position={[0, 2, 0]} scale={[3, 0.8, 3]} castShadow />
        </group>
      ))}
    </group>
  );
});
