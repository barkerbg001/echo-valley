// The railway as drawn: the train (three coupled cars placed by the simulation), the line seen from
// far off, and station names. Track, sleepers and platforms near the camera are part of each chunk's
// detail (railDetail below, called from buildDetail), so they stream with the terrain.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import * as THREE from 'three';
import { dx } from '../../world/chart.js';
import { loadTrainModels, proxyTrainModels } from './trainModels.js';

export const RAIL_TOP = 0.42; // rail head above the formation
const CAR_LENGTH = 20; // metres, as the simulation spaces them
const BALLAST = '#8d857a';
const SLEEPER = '#5a4636';
const STEEL = '#4b4f57';
const PLATFORM = '#b9b2a6';
const EDGE = '#f4d35e';
const SHELTER = '#7d8f9c';
const ROOF = '#3d4a54';
const SIGN = '#1f3a5f';

/**
 * Track and station pieces for one chunk, in chunk-local coordinates.
 * `strip(pts, width, lift, acc)` and the box lists are buildDetail's own helpers.
 * Returns { ballast, steel, deck } strip accumulators; pushes boxes into `extras`.
 */
export function railDetail(content, { strip, acc, extras, lamp }) {
  const ballast = acc();
  const steel = acc();
  const deck = acc();
  for (const r of content.rails ?? []) {
    const pts = r.pts.map((p) => ({ x: p.x - content.x0, y: p.y, z: p.z - content.z0 }));
    if (pts.length < 2) continue;
    if (r.bridge) strip(pts, 6.4, -0.05, deck);
    else strip(pts, 4.6, 0.16, ballast);
    // the two rails: the centreline shifted half a gauge each way
    for (const side of [-0.74, 0.74]) {
      const off = pts.map((p, k) => {
        const q = pts[Math.min(pts.length - 1, k + 1)];
        const o = pts[Math.max(0, k - 1)];
        const l = Math.hypot(q.x - o.x, q.z - o.z) || 1;
        return { x: p.x - ((q.z - o.z) / l) * side, y: p.y, z: p.z + ((q.x - o.x) / l) * side };
      });
      strip(off, 0.16, RAIL_TOP, steel);
    }
    // sleepers at a steady pitch along the piece; piers under a bridge
    let carry = 0.6;
    for (let k = 1; k < pts.length; k++) {
      const a = pts[k - 1];
      const b = pts[k];
      const L = Math.hypot(b.x - a.x, b.z - a.z);
      const ry = Math.atan2(b.x - a.x, b.z - a.z);
      let s = carry;
      for (; s < L; s += 1.6) extras.push({ x: a.x + ((b.x - a.x) * s) / L, y: a.y + ((b.y - a.y) * s) / L + 0.2, z: a.z + ((b.z - a.z) * s) / L, sx: 2.6, sy: 0.14, sz: 0.3, ry, color: SLEEPER });
      carry = s - L;
      if (r.bridge && k % 2 === 0) extras.push({ x: a.x, y: -6, z: a.z, sx: 1.6, sy: a.y + 5.8, sz: 1.6, ry, color: '#8a8f96' });
    }
  }
  for (const st of content.stations ?? []) {
    const x = st.x - content.x0;
    const z = st.z - content.z0;
    const h = st.heading;
    const nx = Math.cos(h) * st.side; // across the track, toward the platform
    const nz = -Math.sin(h) * st.side;
    const w = Math.max(5, st.platform?.width ?? 6);
    const px = x + nx * (2.2 + w / 2);
    const pz = z + nz * (2.2 + w / 2);
    extras.push(
      { x: px, y: st.y, z: pz, sx: w, sy: 1.05, sz: st.length, ry: h, color: PLATFORM },
      { x: x + nx * 2.45, y: st.y + 1.05, z: z + nz * 2.45, sx: 0.5, sy: 0.03, sz: st.length, ry: h, color: EDGE }, // the yellow line
      // a shelter in the middle of the platform: back wall, two ends, roof
      { x: px + nx * (w / 2 - 0.4), y: st.y + 1.05, z: pz + nz * (w / 2 - 0.4), sx: 0.3, sy: 2.8, sz: 16, ry: h, color: SHELTER },
      { x: px + nx * (w / 2 - 1.6) + Math.sin(h) * 8, y: st.y + 1.05, z: pz + nz * (w / 2 - 1.6) + Math.cos(h) * 8, sx: 2.6, sy: 2.8, sz: 0.25, ry: h, color: SHELTER },
      { x: px + nx * (w / 2 - 1.6) - Math.sin(h) * 8, y: st.y + 1.05, z: pz + nz * (w / 2 - 1.6) - Math.cos(h) * 8, sx: 2.6, sy: 2.8, sz: 0.25, ry: h, color: SHELTER },
      { x: px + nx * (w / 2 - 1.9), y: st.y + 3.85, z: pz + nz * (w / 2 - 1.9), sx: 4.4, sy: 0.22, sz: 17.4, ry: h, color: ROOF },
      // name boards near each end
      { x: px + Math.sin(h) * (st.length / 2 - 12), y: st.y + 1.05, z: pz + Math.cos(h) * (st.length / 2 - 12), sx: 0.14, sy: 2.6, sz: 0.14, ry: h, color: STEEL },
      { x: px + Math.sin(h) * (st.length / 2 - 12), y: st.y + 2.9, z: pz + Math.cos(h) * (st.length / 2 - 12), sx: 0.12, sy: 0.7, sz: 3.2, ry: h, color: SIGN },
      { x: px - Math.sin(h) * (st.length / 2 - 12), y: st.y + 1.05, z: pz - Math.cos(h) * (st.length / 2 - 12), sx: 0.14, sy: 2.6, sz: 0.14, ry: h, color: STEEL },
      { x: px - Math.sin(h) * (st.length / 2 - 12), y: st.y + 2.9, z: pz - Math.cos(h) * (st.length / 2 - 12), sx: 0.12, sy: 0.7, sz: 3.2, ry: h, color: SIGN },
    );
    const toward = Math.atan2(-nx, -nz); // lamps lean over the track side
    for (const f of [-0.36, -0.12, 0.12, 0.36]) lamp(px + nx * (w / 2 - 0.9) + Math.sin(h) * st.length * f, st.y + 1.05, pz + nz * (w / 2 - 0.9) + Math.cos(h) * st.length * f, toward);
  }
  return { ballast, steel, deck, colors: { ballast: BALLAST, steel: STEEL, deck: '#7b7f86' } };
}

/** The train, the far line and station labels. */
export function Rail({ world, simRef, viewRef, originRef, show = true, showLabels = true }) {
  const rail = world.rail;
  const [models, setModels] = useState(() => proxyTrainModels());
  const cars = useRef([]);
  const line = useRef();
  const drawn = useRef({ ox: null });
  const [, setTick] = useState(0);
  // the detailed cars arrive once; until then the proxies stand in
  const asked = useRef(false);
  const lineMat = useMemo(() => new THREE.LineBasicMaterial({ color: '#2b2f3a' }), []);
  const lineGeo = useMemo(() => new THREE.BufferGeometry(), []);
  useEffect(() => {
    const id = setInterval(() => setTick((n) => n + 1), 700);
    return () => clearInterval(id);
  }, []);
  useFrame(() => {
    if (!rail) return;
    const sim = simRef.current;
    const v = viewRef.current;
    const o = originRef.current;
    const t = sim.train();
    const near = t && Math.hypot(dx(t.x, v.x), v.z - t.z) < Math.max(4000, v.dist * 4);
    if (near && !asked.current) {
      asked.current = true;
      loadTrainModels().then(setModels, () => {});
    }
    for (let k = 0; k < 3; k++) {
      const m = cars.current[k];
      if (!m) continue;
      const c = near ? t.cars[k] : null;
      m.visible = !!c;
      if (!c) continue;
      // the driving cars face outward at each end and never turn round; `axis` is the car's fixed direction along the line
      m.position.set(dx(o.x, c.x), c.y + RAIL_TOP, c.z - o.z);
      m.rotation.set(-(c.pitch ?? 0) * (c.kind === 'cab' ? -1 : 1), c.axis + (c.kind === 'cab' ? Math.PI : 0), 0, 'YXZ');
    }
    // the whole line as a thin stroke, for the middle and far distance
    if (line.current) {
      if (drawn.current.ox === null || Math.hypot(dx(drawn.current.ox, o.x), o.z - drawn.current.oz) > 1) {
        const pos = [];
        for (let k = 1; k < rail.pts.length; k++) {
          const a = rail.pts[k - 1];
          const b = rail.pts[k];
          pos.push(dx(o.x, a.x), a.y + 2.5, a.z - o.z, dx(o.x, b.x), b.y + 2.5, b.z - o.z);
        }
        lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        drawn.current = { ox: o.x, oz: o.z };
      }
      line.current.visible = show && v.dist > 1200;
    }
  });
  if (!rail) return null;
  const v = viewRef.current;
  const o = originRef.current;
  const scale = (m) => [1.12, 1.12, CAR_LENGTH / m.length];
  return (
    <group>
      {[models.locomotive, models.carriage, models.locomotive].map((m, k) => (
        <mesh key={`${k}-${m.geometry.uuid}`} ref={(r) => (cars.current[k] = r)} geometry={m.geometry} material={m.material} scale={scale(m)} castShadow visible={false} frustumCulled={false} />
      ))}
      <lineSegments ref={line} geometry={lineGeo} material={lineMat} frustumCulled={false} visible={false} />
      {show && showLabels && v && rail.stations.filter((s) => Math.hypot(dx(s.x, v.x), v.z - s.z) < Math.max(6000, v.dist * 3)).map((s) => (
        <Html key={s.id} position={[dx(o.x, s.x), s.y + 16 + v.dist * 0.015, s.z - o.z]} center zIndexRange={[3, 0]} style={{ pointerEvents: 'none' }}>
          <div className="region-label kind-station">{s.name}</div>
        </Html>
      ))}
    </group>
  );
}
