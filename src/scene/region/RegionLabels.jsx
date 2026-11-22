import { useMemo, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Html } from '@react-three/drei';

const WX_ICON = { clear: '', overcast: '· overcast', rain: '· rain', storm: '· storm' };
const VOLCANO_TEXT = { quiet: 'quiet', restless: 'restless', active: 'ERUPTING' };

/**
 * Only useful labels: region-scale names when zoomed out, local landmarks when close.
 * Label sets change at most a few times per second (zoom buckets), never per frame.
 */
export function RegionLabels({ world, ground, status }) {
  const { camera, controls } = useThree();
  const [view, setView] = useState({ bucket: 'far', cx: 0, cz: 0 });
  const last = useRef(view);
  useFrame(() => {
    const t = controls?.target;
    if (!t) return;
    const d = camera.position.distanceTo(t);
    const bucket = d > 650 ? 'far' : d > 230 ? 'mid' : 'near';
    const cx = Math.round(t.x / 80) * 80;
    const cz = Math.round(t.z / 80) * 80;
    const l = last.current;
    if (l.bucket !== bucket || (bucket !== 'far' && (l.cx !== cx || l.cz !== cz))) {
      last.current = { bucket, cx, cz };
      setView(last.current);
    }
  });
  const areaWx = useMemo(() => Object.fromEntries((status?.areas ?? []).map((a) => [a.id, a.weather])), [status]);
  const tags = useMemo(() => {
    const out = [];
    const big = world.landmarks.filter((l) => l.id !== 'region' && l.kind !== 'quarter');
    if (view.bucket !== 'near') {
      for (const l of big) {
        const wxKey = l.district ?? (l.kind === 'coast' && l.id === 'beach' ? 'beach' : l.kind === 'wild' ? 'wild' : l.id === 'volcano' ? 'volcano' : null);
        const wx = wxKey ? areaWx[wxKey] : null;
        let extra = wx && wx !== 'clear' ? ` ${WX_ICON[wx]}` : '';
        if (l.id === 'volcano' && status?.volcano) extra = ` · ${status.volcano.dormant && status.volcano.status === 'quiet' ? 'dormant' : VOLCANO_TEXT[status.volcano.status]}`;
        out.push({ id: `l-${l.id}`, text: `${l.name}${extra}`, x: l.x, z: l.z, y: ground.h(l.x, l.z) + (l.id === 'volcano' ? 40 : 30), cls: `region-label kind-${l.kind}${l.id === 'volcano' && status?.volcano?.status !== 'quiet' ? ` volcano-${status?.volcano?.status}` : ''}` });
      }
    }
    if (view.bucket !== 'far') {
      for (const l of world.landmarks.filter((x) => x.kind === 'quarter')) out.push({ id: l.id, text: l.name, x: l.x, z: l.z, y: ground.h(l.x, l.z) + 50, cls: 'landmark landmark-quarter' });
      const named = new Set(view.bucket !== 'near' ? big.map((l) => l.plot).filter(Boolean) : []);
      for (const p of world.plots) {
        if (named.has(p.id)) continue;
        if (!['school', 'park', 'hub', 'civic', 'harbour', 'lake', 'lookout', 'monument', 'lighthouse', 'pier'].includes(p.kind) && !(world.custom && ['shop', 'office'].includes(p.kind)) && !(p.kind === 'carpark' && p.regional) && !(p.kind === 'shop' && p.playerBuilt)) continue;
        const x = p.building?.cx ?? p.center?.x ?? (p.rect.x0 + p.rect.x1) / 2;
        const z = p.building?.cz ?? p.center?.z ?? (p.rect.z0 + p.rect.z1) / 2;
        if (view.bucket === 'near' && Math.hypot(x - view.cx, z - view.cz) > 380) continue;
        if (view.bucket === 'mid' && Math.hypot(x - view.cx, z - view.cz) > 700) continue;
        const h = p.kind === 'school' ? 16 : p.kind === 'civic' ? 26 : 9;
        out.push({ id: p.id, text: p.name, x, z, y: ground.h(x, z) + h, cls: `landmark landmark-${p.kind}` });
      }
    }
    return out;
  }, [world, ground, view, areaWx, status?.volcano?.status, world.plots.filter((p) => p.playerBuilt).length]);
  return (
    <group>
      {tags.map((t) => (
        <Html key={t.id} position={[t.x, t.y, t.z]} center zIndexRange={[3, 0]} style={{ pointerEvents: 'none' }}>
          <div className={t.cls}>{t.text}</div>
        </Html>
      ))}
    </group>
  );
}
