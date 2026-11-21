import { memo, useMemo } from 'react';
import { GEO, COLORS, NIGHT, mat } from './assets.js';
import { Instanced } from './Instanced.jsx';
import { ROAD, LANE_HALF } from '../engine/generate.js';

const KERB_H = 0.3;
export const GROUND_Y = KERB_H; // top of blocks

/** Static ground: roads, blocks, plot surfaces, markings, crossings and paths. */
export const Town = memo(function Town({ world, worldVersion, regional = false }) {
  const { grid, blocks, plots, graph } = world;
  const W = grid.totalW + ROAD * 2;
  const D = grid.totalD + ROAD * 2;
  const cx = grid.ox + grid.totalW / 2;
  const cz = grid.oz + grid.totalD / 2;

  const markings = useMemo(() => {
    const items = [];
    // Dashes along each street segment that runs between two blocks.
    for (const b of blocks) {
      // vertical street to the east of this block
      if (b.i < grid.C - 1 || true) {
        const x = b.x1 + ROAD / 2;
        for (let z = b.z0 + 2; z < b.z1 - 2; z += 4) items.push({ x, y: 0.02, z: z + 1, sx: 0.22, sy: 0.02, sz: 2 });
      }
      if (b.i === 0) {
        const x = b.x0 - ROAD / 2;
        for (let z = b.z0 + 2; z < b.z1 - 2; z += 4) items.push({ x, y: 0.02, z: z + 1, sx: 0.22, sy: 0.02, sz: 2 });
      }
      const z = b.z1 + ROAD / 2;
      for (let x = b.x0 + 2; x < b.x1 - 2; x += 4) items.push({ x: x + 1, y: 0.02, z, sx: 2, sy: 0.02, sz: 0.22 });
      if (b.j === 0) {
        const z0 = b.z0 - ROAD / 2;
        for (let x = b.x0 + 2; x < b.x1 - 2; x += 4) items.push({ x: x + 1, y: 0.02, z: z0, sx: 2, sy: 0.02, sz: 0.22 });
      }
    }
    return items;
  }, [blocks, grid]);

  const zebras = useMemo(() => {
    const items = [];
    for (const id of world.crossings) {
      const e = graph.edges[id];
      if (!e) continue;
      const a = graph.nodes[e.a];
      const b = graph.nodes[e.b];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz);
      const ux = dx / len;
      const uz = dz / len;
      const n = Math.floor(len / 0.95);
      const horiz = Math.abs(dx) > Math.abs(dz);
      for (let k = 1; k < n; k++) {
        const t = (k + 0.5) * (len / n);
        items.push({ x: a.x + ux * t, y: 0.025, z: a.z + uz * t, sx: horiz ? 0.5 : 2.4, sy: 0.02, sz: horiz ? 2.4 : 0.5 });
      }
    }
    return items;
  }, [world.crossings, graph]);

  // Light footpath strips for lanes, park paths and garden paths.
  const paths = useMemo(() => {
    const items = [];
    for (const id of graph.edgeOrder) {
      const e = graph.edges[id];
      if (!['footpath', 'parkpath', 'door'].includes(e.kind)) continue;
      const a = graph.nodes[e.a];
      const b = graph.nodes[e.b];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      if (len < 0.1) continue;
      const w = e.kind === 'footpath' ? LANE_HALF * 2 - 0.4 : e.kind === 'parkpath' ? 2.2 : 1.2;
      items.push({ x: (a.x + b.x) / 2, y: GROUND_Y + 0.025, z: (a.z + b.z) / 2, sx: w, sy: 0.02, sz: len + (e.kind === 'door' ? 0 : w * 0.5), ry: Math.atan2(b.x - a.x, b.z - a.z) });
    }
    return items;
  }, [graph, worldVersion]);

  const surfaces = useMemo(() => {
    const groups = {};
    const add = (color, item) => (groups[color] ??= []).push(item);
    for (const p of plots) {
      const r = p.rect;
      const color = {
        house: COLORS.lawn, shop: COLORS.paving, hub: '#c7bfae', school: COLORS.yard, park: COLORS.park, vacant: p.vacantLook?.dirt ? COLORS.dirt : '#b5bf8a',
      }[p.kind] ?? COLORS.paving;
      add(color, { x: (r.x0 + r.x1) / 2, y: GROUND_Y, z: (r.z0 + r.z1) / 2, sx: r.x1 - r.x0 - 0.15, sy: 0.02, sz: r.z1 - r.z0 - 0.15 });
    }
    return groups;
  }, [plots, worldVersion]);

  return (
    <group>
      {/* outskirts and carriageway */}
      {!regional && <mesh geometry={GEO.plane} material={mat(COLORS.grassOut)} scale={[W + 600, 1, D + 600]} position={[0, -0.06, 0]} receiveShadow />}
      <mesh geometry={GEO.plane} material={mat(COLORS.asphalt)} scale={[W, 1, D]} position={[cx, 0.03, cz]} receiveShadow />
      {/* kerbs / sidewalks: one raised slab per block */}
      <Instanced geometry={GEO.box} material={mat(COLORS.sidewalk)} items={blocks.map((b) => ({ x: (b.x0 + b.x1) / 2, y: 0, z: (b.z0 + b.z1) / 2, sx: b.x1 - b.x0, sy: KERB_H, sz: b.z1 - b.z0 }))} receiveShadow />
      <Instanced geometry={GEO.box} material={mat(COLORS.kerb)} items={blocks.map((b) => ({ x: (b.x0 + b.x1) / 2, y: 0, z: (b.z0 + b.z1) / 2, sx: b.x1 - b.x0 + 0.3, sy: KERB_H - 0.06, sz: b.z1 - b.z0 + 0.3 }))} />
      {Object.entries(surfaces).map(([color, items]) => (
        <Instanced key={color} geometry={GEO.box} material={mat(color)} items={items} receiveShadow />
      ))}
      <Instanced geometry={GEO.box} material={mat(COLORS.path)} items={paths} receiveShadow />
      <Instanced geometry={GEO.box} material={mat(COLORS.marking)} items={markings} />
      <Instanced geometry={GEO.box} material={mat(COLORS.zebra)} items={zebras} />
    </group>
  );
});

/** Trees, lamps, benches, bushes — all batched. */
export const Props = memo(function Props({ world }) {
  const data = useMemo(() => {
    const trunks = [];
    const canopies = [[], [], []];
    const lamps = [];
    const lampHeads = [];
    const glows = [];
    const benches = [];
    const bushes = [];
    for (const p of world.props) {
      if (p.type === 'tree') {
        const s = p.scale ?? 1;
        trunks.push({ x: p.x, y: GROUND_Y, z: p.z, sx: 0.35 * s, sy: 1.6 * s, sz: 0.35 * s });
        if (p.variant === 1) {
          canopies[1].push({ x: p.x, y: GROUND_Y + 1.2 * s, z: p.z, sx: 2.4 * s, sy: 3.6 * s, sz: 2.4 * s });
        } else {
          canopies[p.variant].push({ x: p.x, y: GROUND_Y + 2.4 * s, z: p.z, sx: 2.8 * s, sy: 2.5 * s, sz: 2.8 * s });
        }
      } else if (p.type === 'lamp') {
        lamps.push({ x: p.x, y: GROUND_Y, z: p.z, sx: 0.16, sy: 4.2, sz: 0.16 });
        lampHeads.push({ x: p.x, y: GROUND_Y + 4.2, z: p.z, sx: 0.55, sy: 0.35, sz: 0.55 });
        glows.push({ x: p.x, y: GROUND_Y + 0.04, z: p.z, sx: 2.6, sy: 1, sz: 2.6 });
      } else if (p.type === 'bench') {
        const horiz = Math.abs(Math.sin(p.rot ?? 0)) < 0.5;
        benches.push({ x: p.x, y: GROUND_Y, z: p.z, sx: 1.8, sy: 0.5, sz: 0.55, ry: p.rot ?? 0, horiz });
      } else if (p.type === 'bush') {
        bushes.push({ x: p.x, y: GROUND_Y + 0.4, z: p.z, sx: 1.4 * p.scale, sy: 1.0 * p.scale, sz: 1.4 * p.scale });
      }
    }
    return { trunks, canopies, lamps, lampHeads, glows, benches, bushes };
  }, [world]);
  return (
    <group>
      <Instanced geometry={GEO.cyl6} material={mat(COLORS.trunk)} items={data.trunks} castShadow />
      <Instanced geometry={GEO.sphere} material={mat(COLORS.leaf[0])} items={data.canopies[0].map((c) => ({ ...c, y: c.y + c.sy / 2 }))} castShadow />
      <Instanced geometry={GEO.cone} material={mat(COLORS.leaf[2])} items={data.canopies[1]} castShadow />
      <Instanced geometry={GEO.sphere} material={mat(COLORS.leaf[1])} items={data.canopies[2].map((c) => ({ ...c, y: c.y + c.sy / 2 }))} castShadow />
      <Instanced geometry={GEO.cyl6} material={mat('#4b4f55')} items={data.lamps} castShadow />
      <Instanced geometry={GEO.box} material={NIGHT.lamp} items={data.lampHeads} />
      <Instanced geometry={GEO.disc} material={NIGHT.glow} items={data.glows} />
      <Instanced geometry={GEO.box} material={mat('#8a5a3b')} items={data.benches} castShadow />
      <Instanced geometry={GEO.sphere} material={mat(COLORS.hedge)} items={data.bushes} castShadow />
    </group>
  );
});
