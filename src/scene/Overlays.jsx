import { memo, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import { Line, Html } from '@react-three/drei';
import { GEO, mat } from './assets.js';
import { GROUND_Y } from './Town.jsx';
import { clickHandler } from './Buildings.jsx';

const flat = { h: () => 0 };

function edgeFrame(graph, id, ground = flat) {
  const e = graph.edges[id];
  const a = graph.nodes[e.a];
  const b = graph.nodes[e.b];
  const len = Math.hypot(b.x - a.x, b.z - a.z);
  const mx = (a.x + b.x) / 2;
  const mz = (a.z + b.z) / 2;
  const base = e.kind === 'trail' || e.kind === 'promenade' ? Math.max(ground.h(mx, mz), Math.max(ground.h(a.x, a.z), ground.h(b.x, b.z)) - 0.2, 0.9) : ground.h(mx, mz);
  const y = base + (e.kind === 'crossing' ? 0.08 : e.kind === 'trail' || e.kind === 'promenade' ? 0.2 : GROUND_Y + 0.06);
  return { e, a, b, len, y, mx, mz, ry: Math.atan2(b.x - a.x, b.z - a.z) };
}

const stripOpen = mat('#3b82f6', { transparent: true, opacity: 0.55, emissive: '#3b82f6', emissiveIntensity: 0.4 });
const stripHover = mat('#60a5fa', { transparent: true, opacity: 0.9, emissive: '#93c5fd', emissiveIntensity: 0.8 });
const stripClosed = mat('#ef4444', { transparent: true, opacity: 0.75, emissive: '#ef4444', emissiveIntensity: 0.5 });
const barrierRed = mat('#e5372a');
const barrierWhite = mat('#f8f4ea');

/** Red/white barriers on closed connections (always visible). */
export const Closures = memo(function Closures({ graph, closures, ground, roads }) {
  return (
    <group>
      {closures.map((id) => {
        if (roads?.edges[id]) return <RoadClosure key={id} edge={roads.edges[id]} ground={ground} />;
        if (!graph.edges[id]) return null;
        const f = edgeFrame(graph, id, ground);
        const w = f.e.kind === 'crossing' ? 2.6 : 2.2;
        return (
          <group key={id} position={[f.mx, f.y, f.mz]} rotation={[0, f.ry, 0]}>
            <mesh geometry={GEO.boxC} material={stripClosed} scale={[w * 0.9, 0.04, Math.max(0.5, f.len - 0.6)]} />
            {[-0.25, 0.25].map((t) => (
              <group key={t} position={[0, 0, t * Math.min(f.len, 6)]}>
                <mesh geometry={GEO.box} material={barrierWhite} position={[-w / 2, 0, 0]} scale={[0.15, 1.1, 0.15]} castShadow />
                <mesh geometry={GEO.box} material={barrierWhite} position={[w / 2, 0, 0]} scale={[0.15, 1.1, 0.15]} castShadow />
                {[-0.6, -0.2, 0.2, 0.6].map((s, k) => (
                  <mesh key={k} geometry={GEO.boxC} material={k % 2 ? barrierWhite : barrierRed} position={[s * w * 0.62, 0.95, 0]} scale={[w * 0.25, 0.26, 0.12]} castShadow />
                ))}
              </group>
            ))}
          </group>
        );
      })}
    </group>
  );
});

/** Clickable strips for every closable connection while in "close a path" mode. */
export function EdgePicker({ graph, closures, onToggle, ground, focus }) {
  const [hover, setHover] = useState(null);
  // Only offer connections near the camera target (keeps the picker light in a big world).
  const fx = focus ? Math.round(focus.x / 40) : 0;
  const fz = focus ? Math.round(focus.z / 40) : 0;
  const ids = useMemo(() => graph.edgeOrder.filter((id) => {
    if (!graph.edges[id].closable) return false;
    if (!focus) return true;
    const e = graph.edges[id];
    const a = graph.nodes[e.a];
    return Math.hypot(a.x - fx * 40, a.z - fz * 40) < 260;
  }), [graph, fx, fz, focus === null]);
  const closedSet = useMemo(() => new Set(closures), [closures]);
  return (
    <group>
      {ids.map((id) => {
        const f = edgeFrame(graph, id, ground);
        if (f.len < 0.6) return null;
        const closed = closedSet.has(id);
        const w = f.e.kind === 'crossing' ? 2.6 : 2.0;
        return (
          <mesh
            key={id}
            name={`edge-${id}`}
            geometry={GEO.boxC}
            material={closed ? stripClosed : hover === id ? stripHover : stripOpen}
            position={[f.mx, f.y + 0.03, f.mz]}
            rotation={[0, f.ry, 0]}
            scale={[w, 0.12, Math.max(0.4, f.len - 0.7)]}
            onClick={clickHandler(() => onToggle(id))}
            onPointerOver={(e) => {
              e.stopPropagation();
              setHover(id);
              document.body.style.cursor = 'pointer';
            }}
            onPointerOut={() => {
              setHover((h) => (h === id ? null : h));
              document.body.style.cursor = '';
            }}
          />
        );
      })}
      {hover && graph.edges[hover] && (
        <Html position={[edgeFrame(graph, hover, ground).mx, edgeFrame(graph, hover, ground).y + 2.5, edgeFrame(graph, hover, ground).mz]} center style={{ pointerEvents: 'none' }}>
          <div className="tag">{closedSet.has(hover) ? 'Reopen: ' : 'Close: '}{graph.edges[hover].label}</div>
        </Html>
      )}
    </group>
  );
}

/** Pulsing highlights over vacant plots in "open a shop" mode. */
export function VacantPicker({ plots, onPick, chosen, ground = flat }) {
  const refs = useRef([]);
  useFrame(({ clock }) => {
    const o = 0.35 + Math.sin(clock.elapsedTime * 4) * 0.15;
    for (const m of refs.current) if (m) m.material.opacity = o;
  });
  return (
    <group>
      {plots.map((p, k) => {
        const r = p.rect;
        return (
          <mesh
            key={p.id}
            name={`vacant-${p.id}`}
            ref={(el) => (refs.current[k] = el)}
            geometry={GEO.box}
            position={[(r.x0 + r.x1) / 2, ground.h((r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2) + GROUND_Y + 0.05, (r.z0 + r.z1) / 2]}
            scale={[r.x1 - r.x0 - 0.4, chosen === p.id ? 2.5 : 1.2, r.z1 - r.z0 - 0.4]}
            onClick={clickHandler(() => onPick(p.id))}
            onPointerOver={(e) => {
              e.stopPropagation();
              document.body.style.cursor = 'pointer';
            }}
            onPointerOut={() => {
              document.body.style.cursor = '';
            }}
          >
            <meshStandardMaterial color={chosen === p.id ? '#ffb703' : '#ffd23f'} transparent opacity={0.4} emissive="#ffcc33" emissiveIntensity={0.5} depthWrite={false} />
          </mesh>
        );
      })}
    </group>
  );
}

/** Outline + bouncing marker over the selected plot. */
export function PlaceSelection({ plot, ground = flat }) {
  const marker = useRef();
  useFrame(({ clock }) => {
    if (marker.current) marker.current.position.y = base + top + 2 + Math.sin(clock.elapsedTime * 3) * 0.4;
  });
  if (!plot) return null;
  const r = plot.rect;
  const base = ground.h((r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2);
  const y = base + GROUND_Y + 0.12;
  const pts = [[r.x0, y, r.z0], [r.x1, y, r.z0], [r.x1, y, r.z1], [r.x0, y, r.z1], [r.x0, y, r.z0]];
  const b = plot.building;
  const top = (b?.h ?? 2) + (b?.roofH ?? 0) + (plot.kind === 'school' ? 6 : 0);
  const cx = b?.cx ?? (r.x0 + r.x1) / 2;
  const cz = b?.cz ?? (r.z0 + r.z1) / 2;
  return (
    <group>
      <Line points={pts} color="#ffd23f" lineWidth={4} />
      <mesh ref={marker} geometry={GEO.cone} material={mat('#ffd23f', { emissive: '#ffb703', emissiveIntensity: 0.7 })} position={[cx, base + top + 2, cz]} rotation={[Math.PI, 0, 0]} scale={[1.4, 1.8, 1.4]} />
    </group>
  );
}

/** The selected resident's remaining route, drawn above the sidewalk. */
export function RouteLine({ route, waiting, ground = flat }) {
  if (!route || route.length < 2) return null;
  const pts = route.map((p) => [p.x, (ground.road ? ground.road(p.x, p.z) : 0) + GROUND_Y + 0.3, p.z]);
  return (
    <group>
      <Line points={pts} color={waiting ? '#ef4444' : '#ffd23f'} lineWidth={5} dashed={false} />
      <mesh geometry={GEO.disc} material={mat('#ffd23f', { emissive: '#ffd23f', emissiveIntensity: 0.6 })} position={pts[pts.length - 1]} scale={[0.8, 1, 0.8]} />
    </group>
  );
}

/** Landmark name tags. */
export const Landmarks = memo(function Landmarks({ world }) {
  const tags = useMemo(() => {
    const out = [];
    for (const p of world.plots) {
      if (!['school', 'park', 'hub'].includes(p.kind) && !(p.kind === 'shop' && p.playerBuilt)) continue;
      const r = p.rect;
      const h = p.kind === 'school' ? 16 : p.kind === 'park' ? 7 : p.kind === 'hub' ? 7 : 9;
      out.push({ id: p.id, name: p.name, x: p.building?.cx ?? (r.x0 + r.x1) / 2, z: p.building?.cz ?? (r.z0 + r.z1) / 2, y: h, kind: p.kind });
    }
    const main = world.streets.find((s) => s.main);
    const strip = world.blocks.filter((b) => b.zone === 'commercial');
    if (main && strip.length) {
      const xs = strip.map((b) => (b.x0 + b.x1) / 2);
      const z = Math.max(...strip.filter((b) => b.commercialSide === 'S').map((b) => b.z1)) + 4.5;
      out.push({ id: 'main', name: `${main.name} shops`, x: xs.reduce((a, b) => a + b, 0) / xs.length, z, y: 9, kind: 'street' });
    }
    return out;
  }, [world, world.plots.length, world.plots.filter((p) => p.playerBuilt).length]);
  return (
    <group>
      {tags.map((t) => (
        <Html key={t.id} position={[t.x, t.y, t.z]} center zIndexRange={[3, 0]} style={{ pointerEvents: 'none' }}>
          <div className={`landmark landmark-${t.kind}`}>{t.name}</div>
        </Html>
      ))}
    </group>
  );
});


/** Barriers at the midpoint of a closed regional road. */
function RoadClosure({ edge, ground }) {
  const pts = edge.pts;
  const mid = pts[Math.floor(pts.length / 2)];
  const prev = pts[Math.max(0, Math.floor(pts.length / 2) - 1)];
  const ry = Math.atan2(mid.x - prev.x, mid.z - prev.z) + Math.PI / 2;
  const y = ground.road(mid.x, mid.z);
  return (
    <group position={[mid.x, y + 0.15, mid.z]} rotation={[0, ry, 0]}>
      {[-0.6, -0.2, 0.2, 0.6].map((s, k) => (
        <mesh key={k} geometry={GEO.boxC} material={k % 2 ? barrierWhite : barrierRed} position={[s * 8 * 0.62, 1.0, 0]} scale={[8 * 0.25, 0.4, 0.2]} castShadow />
      ))}
      <mesh geometry={GEO.box} material={barrierWhite} position={[-4.2, 0, 0]} scale={[0.25, 1.3, 0.25]} />
      <mesh geometry={GEO.box} material={barrierWhite} position={[4.2, 0, 0]} scale={[0.25, 1.3, 0.25]} />
    </group>
  );
}

/** Clickable strips along closable regional roads (cars reroute when one closes). */
export function RoadPicker({ roads, closures, onToggle, ground }) {
  const [hover, setHover] = useState(null);
  const closedSet = useMemo(() => new Set(closures), [closures]);
  const segs = useMemo(() => {
    const out = [];
    for (const id of roads.edgeOrder) {
      const e = roads.edges[id];
      if (!e.closable) continue;
      for (let k = 1; k < e.pts.length; k++) {
        const a = e.pts[k - 1];
        const b = e.pts[k];
        const len = Math.hypot(b.x - a.x, b.z - a.z);
        if (len < 2) continue;
        const mx = (a.x + b.x) / 2;
        const mz = (a.z + b.z) / 2;
        out.push({ id, key: `${id}-${k}`, mx, mz, y: Math.max(ground.road(mx, mz), ground.road(a.x, a.z), ground.road(b.x, b.z)) + 0.4, len, ry: Math.atan2(b.x - a.x, b.z - a.z) });
      }
    }
    return out;
  }, [roads, ground]);
  const hoverSeg = hover && segs.find((s) => s.id === hover);
  return (
    <group>
      {segs.map((s) => (
        <mesh
          key={s.key}
          name={`road-${s.id}`}
          geometry={GEO.boxC}
          material={closedSet.has(s.id) ? stripClosed : hover === s.id ? stripHover : stripOpen}
          position={[s.mx, s.y, s.mz]}
          rotation={[0, s.ry, 0]}
          scale={[8.5, 0.3, s.len]}
          onClick={clickHandler(() => onToggle(s.id))}
          onPointerOver={(e) => {
            e.stopPropagation();
            setHover(s.id);
            document.body.style.cursor = 'pointer';
          }}
          onPointerOut={() => {
            setHover((h) => (h === s.id ? null : h));
            document.body.style.cursor = '';
          }}
        />
      ))}
      {hoverSeg && (
        <Html position={[hoverSeg.mx, hoverSeg.y + 4, hoverSeg.mz]} center style={{ pointerEvents: 'none' }}>
          <div className="tag">{closedSet.has(hover) ? 'Reopen: ' : 'Close: '}{roads.edges[hover].label}</div>
        </Html>
      )}
    </group>
  );
}
