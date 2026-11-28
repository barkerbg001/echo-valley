// Optional map layers drawn in the 3D view: roads & transit, weather cells, live activity.
// (District labels are RegionLabels; the terrain layer recolours the terrain mesh itself.)
import { memo, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Line } from '@react-three/drei';
import * as THREE from 'three';
import { GEO } from '../assets.js';
import { findPath } from '../../engine/graph.js';

export const ROUTE_COLORS = { regional: '#f59e0b', street: '#f4f1e8', transit: '#a855f7', ferry: '#22d3ee', trail: '#84cc16', closed: '#ef4444' };
export const ACTIVITY_COLORS = { walking: '#facc15', driving: '#38bdf8', waiting: '#ef4444', outdoors: '#4ade80', animal: '#fb923c', boat: '#22d3ee' };
export const WEATHER_COLORS = { overcast: '#e5e7eb', rain: '#60a5fa', storm: '#7c3aed' };

/** Taxi routes between ranks, as the taxis would actually drive them. */
function transitLines(world) {
  const ranks = Object.values(world.parking.rankSpot ?? {}).map((id) => world.parking.spots[id]).filter(Boolean);
  const out = [];
  for (let a = 0; a < ranks.length; a++) for (let b = a + 1; b < ranks.length; b++) {
    const p = findPath(world.roads, ranks[a].roadNode, ranks[b].roadNode);
    if (!p) continue;
    const pts = [];
    p.edges.forEach((id, k) => {
      const e = world.roads.edges[id];
      const seq = e.a === p.nodes[k] ? e.pts : e.pts.slice().reverse();
      for (const q of seq) pts.push(q);
    });
    if (pts.length > 1) out.push(pts);
  }
  return out;
}

export const RouteLayer = memo(function RouteLayer({ world, ground, closures, hazards }) {
  const lines = useMemo(() => {
    const lift = (pts, dy) => pts.map((p) => [p.x, ground.road(p.x, p.z) + dy, p.z]);
    const out = [];
    for (const id of world.roads.edgeOrder) {
      const e = world.roads.edges[id];
      out.push({ key: id, pts: lift(e.pts, 1.2), kind: e.kind === 'regional' ? 'regional' : 'street', id });
    }
    for (const id of world.graph.edgeOrder) {
      const e = world.graph.edges[id];
      if (e.kind !== 'trail' && e.kind !== 'promenade') continue;
      out.push({ key: id, pts: lift([world.graph.nodes[e.a], world.graph.nodes[e.b]], 1.0), kind: 'trail', id });
    }
    transitLines(world).forEach((pts, k) => out.push({ key: `t${k}`, pts: lift(pts, 2.4), kind: 'transit' }));
    if (world.boatRoute?.length >= 2) out.push({ key: 'ferry', pts: [...world.boatRoute, world.boatRoute[0]].map((p) => [p.x, 1.2, p.z]), kind: 'ferry' });
    return out;
  }, [world, ground]);
  const closed = useMemo(() => new Set([...(closures ?? []), ...(hazards ?? [])]), [closures, hazards]);
  return (
    <group>
      {lines.map((l) => {
        const shut = l.id && closed.has(l.id);
        return <Line key={l.key} points={l.pts} color={shut ? ROUTE_COLORS.closed : ROUTE_COLORS[l.kind]} lineWidth={shut ? 6 : l.kind === 'regional' ? 4 : l.kind === 'street' ? 1.6 : 3} dashed={l.kind === 'ferry' || l.kind === 'transit' || shut} dashSize={12} gapSize={8} transparent opacity={l.kind === 'street' ? 0.7 : 0.95} depthTest={false} renderOrder={5} />;
      })}
    </group>
  );
});

const tmp = new THREE.Object3D();
const col = new THREE.Color();
const MAX_CELLS = 10;

/** Weather cells as coloured footprints on the ground, with an arrow showing the wind. */
export function WeatherLayer({ simRef }) {
  const discs = useRef();
  const m = useMemo(() => new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.3, depthTest: false, depthWrite: false }), []);
  useFrame(() => {
    const sim = simRef.current;
    const d = discs.current;
    if (!sim?.weather || !d) return;
    const cells = sim.weather.activeCells(sim.t + sim.acc);
    for (let k = 0; k < MAX_CELLS; k++) {
      const c = cells[k];
      if (!c || c.strength < 0.05) tmp.scale.set(0, 0, 0);
      else {
        tmp.position.set(c.x, 60, c.z);
        tmp.scale.set(c.r, 1, c.r);
        d.setColorAt(k, col.set(WEATHER_COLORS[c.kind] ?? '#e5e7eb'));
      }
      tmp.updateMatrix();
      d.setMatrixAt(k, tmp.matrix);
    }
    d.instanceMatrix.needsUpdate = true;
    if (d.instanceColor) d.instanceColor.needsUpdate = true;
  });
  return (
    <group>
      <instancedMesh ref={discs} args={[GEO.disc, m, MAX_CELLS]} frustumCulled={false} renderOrder={4} />
    </group>
  );
}

const MAX_DOTS = 420;

/** A bright marker over every person, vehicle and herd that is out and about — readable from far above. */
export function ActivityLayer({ simRef, ground, countsRef }) {
  const mesh = useRef();
  const m = useMemo(() => new THREE.MeshBasicMaterial({ depthTest: false, transparent: true, opacity: 0.95 }), []);
  useFrame(({ camera, controls }) => {
    const sim = simRef.current;
    const d = mesh.current;
    if (!sim || !d) return;
    const a = sim.alpha;
    const dist = controls ? camera.position.distanceTo(controls.target) : 400;
    const s = Math.max(1.2, Math.min(16, dist * 0.011));
    let n = 0;
    const counts = { walking: 0, driving: 0, waiting: 0, outdoors: 0, animal: 0, boat: 0 };
    const put = (x, z, y, kind) => {
      counts[kind]++;
      if (n >= MAX_DOTS) return;
      tmp.position.set(x, y + s * 1.6 + 3, z);
      tmp.scale.set(s, s, s);
      tmp.updateMatrix();
      d.setMatrixAt(n, tmp.matrix);
      d.setColorAt(n, col.set(ACTIVITY_COLORS[kind]));
      n++;
    };
    for (const r of sim.residents) {
      if (r.inVehicle || !sim.isVisible(r)) continue;
      const x = r.px + (r.x - r.px) * a;
      const z = r.pz + (r.z - r.pz) * a;
      put(x, z, ground.h(x, z), r.waiting || r.activity.type === 'waiting' ? 'waiting' : r.travel ? 'walking' : 'outdoors');
    }
    for (const v of sim.vehicles) {
      if (v.kind === 'boat') {
        if (v.state === 'sailing') put(v.x, v.z, 0.5, 'boat');
      } else if (v.state === 'driving') put(v.px + (v.x - v.px) * a, v.pz + (v.z - v.pz) * a, ground.road(v.x, v.z), 'driving');
    }
    for (const g of sim.animals) put(g.x, g.z, ground.h(g.x, g.z), 'animal');
    d.count = n;
    d.instanceMatrix.needsUpdate = true;
    if (d.instanceColor) d.instanceColor.needsUpdate = true;
    if (countsRef) countsRef.current = counts;
  });
  return <instancedMesh ref={mesh} args={[GEO.sphere, m, MAX_DOTS]} frustumCulled={false} renderOrder={6} />;
}

/** Ruler polyline and its vertices, draped just above the ground. */
export function RulerLine({ points, ground }) {
  if (!points.length) return null;
  const pts = [];
  for (let k = 0; k < points.length; k++) {
    const a = points[k];
    if (k === 0) pts.push([a.x, ground.road(a.x, a.z) + 1.2, a.z]);
    else {
      const p = points[k - 1];
      const n = Math.max(1, Math.ceil(Math.hypot(a.x - p.x, a.z - p.z) / 10));
      for (let s = 1; s <= n; s++) {
        const x = p.x + ((a.x - p.x) * s) / n;
        const z = p.z + ((a.z - p.z) * s) / n;
        pts.push([x, ground.road(x, z) + 1.2, z]);
      }
    }
  }
  return (
    <group>
      {pts.length > 1 && <Line points={pts} color="#ff4fa3" lineWidth={4} depthTest={false} renderOrder={8} />}
      {points.map((p, k) => (
        <mesh key={k} geometry={GEO.sphere} position={[p.x, ground.road(p.x, p.z) + 1.4, p.z]} scale={[3, 3, 3]} renderOrder={9}>
          <meshBasicMaterial color={k === 0 ? '#ffffff' : '#ff4fa3'} depthTest={false} />
        </mesh>
      ))}
    </group>
  );
}

/** Saved placemarks as tall pins. */
export function PlacemarkPins({ marks, ground, onSelect }) {
  return (
    <group>
      {marks.map((m) => {
        const y = ground.h(m.x, m.z);
        return (
          <group key={m.id} position={[m.x, y, m.z]} name={`placemark-${m.id}`} onClick={(e) => {
            if (e.delta > 8) return;
            e.stopPropagation();
            onSelect?.(m);
          }}>
            <mesh geometry={GEO.cyl6} scale={[0.5, 14, 0.5]}><meshBasicMaterial color="#7a1f3d" /></mesh>
            <mesh geometry={GEO.sphere} position={[0, 15.5, 0]} scale={[5, 5, 5]}><meshBasicMaterial color="#e11d74" /></mesh>
          </group>
        );
      })}
    </group>
  );
}
