import { memo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import { GEO, mat } from './assets.js';
import { GROUND_Y } from './Town.jsx';

const skin = ['#f1c9a5', '#d9a47c', '#a8714f', '#7b4b31', '#e8b896'];
const alertMat = mat('#e8442e', { emissive: '#e8442e', emissiveIntensity: 0.6 });

/**
 * Residents are updated imperatively each frame from the simulation —
 * no React state changes per frame.
 */
export const Residents = memo(function Residents({ simRef, residents, selectedId, onSelect, mode, ground, lift = GROUND_Y }) {
  const side = useRef({});
  const groups = useRef({});
  const alerts = useRef({});
  const headings = useRef({});

  useFrame((state) => {
    const sim = simRef.current;
    if (!sim) return;
    const a = sim.alpha;
    const time = state.clock.elapsedTime;
    for (const r of sim.residents) {
      const g = groups.current[r.id];
      if (!g) continue;
      const vis = sim.isVisible(r);
      g.visible = vis;
      if (!vis) continue;
      let x = r.px + (r.x - r.px) * a;
      let z = r.pz + (r.z - r.pz) * a;
      const dx = r.x - r.px;
      const dz = r.z - r.pz;
      const moving = dx * dx + dz * dz > 1e-6;
      if (moving) headings.current[r.id] = Math.atan2(dx, dz);
      // bob while walking
      const bob = moving ? Math.abs(Math.sin(time * 9 + x)) * 0.12 : 0;
      // On roads without a separate pavement, people keep to the verge on their left.
      const edge = r.travel ? sim.graph.edges[r.travel.edges[r.travel.i]] : null;
      const want = edge?.roadside ? 5.2 : 0;
      const cur = (side.current[r.id] = (side.current[r.id] ?? want) + (want - (side.current[r.id] ?? want)) * 0.08);
      if (cur > 0.05) {
        const hd = headings.current[r.id] ?? 0;
        x += Math.cos(hd) * cur;
        z -= Math.sin(hd) * cur;
      }
      g.position.set(x, (ground ? (ground.road ?? ground.h)(x, z) : 0) + lift + bob, z);
      g.rotation.y = headings.current[r.id] ?? 0;
      const al = alerts.current[r.id];
      if (al) {
        al.visible = r.activity.type === 'waiting' || !!r.waiting;
        al.position.y = 2.6 + Math.sin(time * 4) * 0.12;
      }
    }
  });

  return (
    <group>
      {residents.map((r, k) => {
        const small = r.age < 13;
        const s = small ? 0.72 : r.age < 18 ? 0.88 : 1;
        const sel = r.id === selectedId;
        return (
          <group
            key={r.id}
            name={`resident-${r.id}`}
            ref={(el) => {
              if (el) groups.current[r.id] = el;
            }}
            visible={false}
            onClick={
              mode === 'close'
                ? undefined
                : (e) => {
                    // hidden (indoor) residents must not swallow clicks meant for buildings
                    if (!groups.current[r.id]?.visible || e.delta > 8) return;
                    e.stopPropagation();
                    onSelect(r.id);
                  }
            }
            onPointerOver={(e) => {
              if (!groups.current[r.id]?.visible) return;
              e.stopPropagation();
              document.body.style.cursor = 'pointer';
            }}
            onPointerOut={() => {
              document.body.style.cursor = '';
            }}
          >
            <group scale={[s, s, s]}>
              <mesh geometry={GEO.body} material={mat(r.color)} castShadow />
              <mesh geometry={GEO.head} material={mat(skin[k % skin.length])} castShadow />
            </group>
            <mesh geometry={GEO.hit}>
              <meshBasicMaterial visible={false} />
            </mesh>
            <mesh
              ref={(el) => {
                if (el) alerts.current[r.id] = el;
              }}
              geometry={GEO.boxC}
              material={alertMat}
              position={[0, 2.6, 0]}
              scale={[0.25, 0.6, 0.25]}
              visible={false}
            />
            {sel && (
              <Html position={[0, 3.3, 0]} center zIndexRange={[4, 3]} style={{ pointerEvents: 'none' }}>
                <div className="tag tag-person">{r.name}</div>
              </Html>
            )}
            {sel && (
              <mesh geometry={GEO.ring} material={mat('#ffd23f', { emissive: '#ffd23f', emissiveIntensity: 0.8 })} position={[0, 0.06, 0]} scale={[1.3, 1, 1.3]} />
            )}
          </group>
        );
      })}
    </group>
  );
});
