// Ground-height helpers shared by every regional scene layer.
import { heightAt } from '../../engine/terrain.js';

export function makeGround(world) {
  const t = world.terrain;
  const bridges = [];
  for (const id of world.roads.edgeOrder) {
    const e = world.roads.edges[id];
    for (const b of e.bridges ?? []) {
      const pad = 6;
      const len = Math.hypot(b.x1 - b.x0, b.z1 - b.z0) || 1;
      const ux = (b.x1 - b.x0) / len;
      const uz = (b.z1 - b.z0) / len;
      const a = { x: b.x0 - ux * pad, z: b.z0 - uz * pad };
      const c = { x: b.x1 + ux * pad, z: b.z1 + uz * pad };
      const y = Math.max(heightAt(t, a.x, a.z), heightAt(t, c.x, c.z), 1.2) + 0.6;
      bridges.push({ a, b: c, y, len: len + pad * 2, ux, uz, edge: id });
    }
  }
  for (const b of world.footbridges ?? []) {
    const len = Math.hypot(b.x1 - b.x0, b.z1 - b.z0) || 1;
    const ux = (b.x1 - b.x0) / len;
    const uz = (b.z1 - b.z0) / len;
    const a = { x: b.x0 - ux * 3, z: b.z0 - uz * 3 };
    const c = { x: b.x1 + ux * 3, z: b.z1 + uz * 3 };
    bridges.push({ a, b: c, y: Math.max(heightAt(t, a.x, a.z), heightAt(t, c.x, c.z), 1) + 0.4, len: len + 6, ux, uz, foot: true, width: b.width });
  }
  const h = (x, z) => heightAt(t, x, z);
  const road = (x, z) => {
    let y = h(x, z);
    for (const br of bridges) {
      const dx = br.b.x - br.a.x;
      const dz = br.b.z - br.a.z;
      const l2 = dx * dx + dz * dz;
      const s = Math.max(0, Math.min(1, ((x - br.a.x) * dx + (z - br.a.z) * dz) / l2));
      const px = br.a.x + dx * s;
      const pz = br.a.z + dz * s;
      if (Math.hypot(x - px, z - pz) < (br.foot ? 2.5 : 5)) y = Math.max(y, br.y);
    }
    return y;
  };
  return { h, road, bridges };
}
