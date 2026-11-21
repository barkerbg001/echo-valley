// Renderer for created maps: drawn roads, sidewalks, trails, bridges, placed buildings and landmarks.
// Everything here is derived from the world that buildCustomWorld() made from the map document.
import { memo, useMemo } from 'react';
import * as THREE from 'three';
import { GEO, mat, COLORS, NIGHT } from '../assets.js';
import { Instanced } from '../Instanced.jsx';
import { Buildings, clickHandler } from '../Buildings.jsx';
import { StaticMerge } from '../StaticMerge.jsx';
import { ribbon, mergeRibbonList } from './RegionStatic.jsx';
import { BUILDING_KINDS, frontDir } from '../../engine/custommap.js';

const SURFACE = { house: COLORS.lawn, shop: COLORS.paving, office: COLORS.paving, school: COLORS.yard, park: COLORS.park, monument: '#cfc7b6', lighthouse: '#cfc7b6', pier: '#b9b2a3' };
const DS = { side: THREE.DoubleSide };

export const CustomPaths = memo(function CustomPaths({ world, ground }) {
  const data = useMemo(() => {
    const verge = [];
    const road = [];
    const walk = [];
    const trail = [];
    const dashes = [];
    for (const p of world.paths) {
      if (p.kind === 'road') {
        verge.push(ribbon(p.pts, 12.5, ground.road, 0.12, 3));
        road.push(ribbon(p.pts, 8, ground.road, 0.17, 3));
        for (let k = 1; k < p.pts.length; k++) {
          const a = p.pts[k - 1];
          const b = p.pts[k];
          const L = Math.hypot(b.x - a.x, b.z - a.z);
          for (let s = 4; s < L - 4; s += 9) {
            const x = a.x + ((b.x - a.x) * s) / L;
            const z = a.z + ((b.z - a.z) * s) / L;
            dashes.push({ x, y: ground.road(x, z) + 0.2, z, sx: 0.22, sy: 0.02, sz: 3.2, ry: Math.atan2(b.x - a.x, b.z - a.z) });
          }
        }
      } else (p.kind === 'trail' ? trail : walk).push(ribbon(p.pts, p.kind === 'trail' ? 1.8 : 3, ground.road, 0.13, 3));
    }
    const pillars = [];
    const rails = [];
    for (const br of ground.bridges) {
      const n = Math.max(1, Math.floor(br.len / 14));
      for (let k = 1; k < n; k++) {
        const x = br.a.x + (br.b.x - br.a.x) * (k / n);
        const z = br.a.z + (br.b.z - br.a.z) * (k / n);
        const base = Math.min(ground.h(x, z), 0) - 2;
        pillars.push({ x, y: base, z, sx: br.foot ? 0.6 : 1.4, sy: br.y - base, sz: br.foot ? 0.6 : 1.4 });
      }
      const half = br.foot ? (br.width ?? 3) / 2 + 0.2 : 6.7;
      for (const side of [-1, 1]) {
        rails.push({ x: (br.a.x + br.b.x) / 2 + br.uz * half * side, y: br.y + 0.15, z: (br.a.z + br.b.z) / 2 - br.ux * half * side, sx: 0.3, sy: 1.0, sz: br.len, ry: Math.atan2(br.ux, br.uz) });
      }
    }
    return { verge: mergeRibbonList(verge), road: mergeRibbonList(road), walk: mergeRibbonList(walk), trail: mergeRibbonList(trail), dashes, pillars, rails };
  }, [world, ground]);
  return (
    <group>
      {data.verge && <mesh geometry={data.verge} material={mat(COLORS.sidewalk, DS)} receiveShadow />}
      {data.road && <mesh geometry={data.road} material={mat(COLORS.asphalt, DS)} receiveShadow />}
      {data.walk && <mesh geometry={data.walk} material={mat('#ddd2bc', DS)} receiveShadow />}
      {data.trail && <mesh geometry={data.trail} material={mat('#c9a978', DS)} receiveShadow />}
      <Instanced geometry={GEO.box} material={mat(COLORS.marking)} items={data.dashes} />
      <Instanced geometry={GEO.box} material={mat('#b9b2a5')} items={data.pillars} castShadow />
      <Instanced geometry={GEO.box} material={mat('#e7e2d6')} items={data.rails} castShadow />
    </group>
  );
});

function Landmark({ plot, ground }) {
  const y = plot.baseY;
  const { x, z } = plot.center;
  if (plot.kind === 'monument') {
    return (
      <group position={[x, y, z]}>
        <mesh geometry={GEO.box} material={mat('#bdb5a6')} scale={[5, 0.6, 5]} receiveShadow castShadow />
        <mesh geometry={GEO.box} material={mat('#d9d2c2')} position={[0, 0.6, 0]} scale={[3, 0.5, 3]} castShadow />
        <mesh geometry={GEO.hip} material={mat('#e9e3d4')} position={[0, 1.1, 0]} scale={[1.5, 8, 1.5]} castShadow />
      </group>
    );
  }
  if (plot.kind === 'lighthouse') {
    return (
      <group position={[x, y, z]}>
        <mesh geometry={GEO.cyl} material={mat('#d8d0c0')} scale={[7, 0.8, 7]} castShadow receiveShadow />
        <mesh geometry={GEO.cyl} material={mat('#f6f1e6')} position={[0, 0.8, 0]} scale={[4.2, 6, 4.2]} castShadow />
        <mesh geometry={GEO.cyl} material={mat('#c9412f')} position={[0, 6.8, 0]} scale={[3.8, 4, 3.8]} castShadow />
        <mesh geometry={GEO.cyl} material={mat('#f6f1e6')} position={[0, 10.8, 0]} scale={[3.4, 5, 3.4]} castShadow />
        <mesh geometry={GEO.cyl} material={mat('#3b4148')} position={[0, 15.8, 0]} scale={[4.4, 0.4, 4.4]} />
        <mesh geometry={GEO.cyl} material={NIGHT.lamp} position={[0, 16.2, 0]} scale={[2.4, 2.2, 2.4]} userData={{ dynamic: true }} />
        <mesh geometry={GEO.cone} material={mat('#c9412f')} position={[0, 18.4, 0]} scale={[3.4, 2.2, 3.4]} castShadow />
      </group>
    );
  }
  // pier: a quay slab on land and a deck on posts out over the water
  const { a, b } = plot.pier;
  const len = Math.hypot(b.x - a.x, b.z - a.z);
  const ry = Math.atan2(b.x - a.x, b.z - a.z);
  const posts = [];
  for (let s = 8; s < len; s += 8) for (const side of [-1, 1]) {
    posts.push({ x: a.x + ((b.x - a.x) * s) / len + Math.cos(ry) * 2.2 * side, y: -6, z: a.z + ((b.z - a.z) * s) / len - Math.sin(ry) * 2.2 * side, sx: 0.5, sy: 7.6, sz: 0.5 });
  }
  void ground;
  return (
    <group>
      <mesh geometry={GEO.box} material={mat('#9a7350')} position={[(a.x + b.x) / 2, 1.1, (a.z + b.z) / 2]} rotation={[0, ry, 0]} scale={[4.6, 0.4, len]} castShadow receiveShadow />
      <Instanced geometry={GEO.box} material={mat('#6d4c33')} items={posts} />
      <mesh geometry={GEO.box} material={mat('#efe6d2')} position={[b.x, 1.5, b.z]} rotation={[0, ry, 0]} scale={[3.2, 2.4, 3.2]} castShadow />
      <mesh geometry={GEO.hip} material={mat('#3f6e8f')} position={[b.x, 3.9, b.z]} rotation={[0, ry, 0]} scale={[4, 1.6, 4]} castShadow />
    </group>
  );
}

/** Buildings and landmarks of a custom map, each standing at its own ground height. */
export const CustomTown = memo(function CustomTown({ world, ground, onSelectPlace, mode, version }) {
  const slabs = useMemo(() => {
    const groups = {};
    for (const p of world.plots) {
      const r = p.rect;
      (groups[SURFACE[p.kind] ?? COLORS.paving] ??= []).push({ x: (r.x0 + r.x1) / 2, y: p.baseY - 1.2, z: (r.z0 + r.z1) / 2, sx: r.x1 - r.x0, sy: 1.24, sz: r.z1 - r.z0 });
    }
    return groups;
  }, [world]);
  return (
    <group>
      <CustomPaths world={world} ground={ground} />
      {Object.entries(slabs).map(([color, items]) => <Instanced key={color} geometry={GEO.box} material={mat(color)} items={items} receiveShadow />)}
      <StaticMerge version={version}>
        {world.plots.map((p) => (BUILDING_KINDS[p.kind]?.landmark ? (
          <group key={p.id} name={`plot-${p.id}`} onClick={mode === 'close' ? undefined : clickHandler(() => onSelectPlace(p.id))}>
            <Landmark plot={p} ground={ground} />
          </group>
        ) : (
          <group key={p.id} position={[0, p.baseY - 0.28, 0]}>
            <Buildings world={{ plots: [p] }} worldVersion={version} onSelectPlace={onSelectPlace} mode={mode} />
          </group>
        )))}
      </StaticMerge>
    </group>
  );
});

export { frontDir };
