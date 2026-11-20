import { memo } from 'react';
import { GEO, COLORS, NIGHT, mat } from './assets.js';
import { GROUND_Y } from './Town.jsx';

const Y = GROUND_Y + 0.02;

/** Click helper: ignore clicks that were really camera drags. */
export function clickHandler(fn) {
  return (e) => {
    if (e.delta > 8) return;
    e.stopPropagation();
    fn(e);
  };
}

function hoverHandlers() {
  return {
    onPointerOver: (e) => {
      e.stopPropagation();
      document.body.style.cursor = 'pointer';
    },
    onPointerOut: () => {
      document.body.style.cursor = '';
    },
  };
}

/** Local frame helpers: front faces along the building's outward normal. */
function frontRot(face) {
  return { N: Math.PI, S: 0, W: -Math.PI / 2, E: Math.PI / 2 }[face];
}

function Windows({ width, height, storeys, depthHalf, skipCentre }) {
  const items = [];
  const n = Math.max(1, Math.floor(width / 2.6));
  for (let s = 0; s < storeys; s++) {
    for (let k = 0; k < n; k++) {
      const x = -width / 2 + (k + 0.5) * (width / n);
      if (s === 0 && skipCentre && Math.abs(x) < 1.1) continue;
      items.push(
        <mesh key={`${s}-${k}`} geometry={GEO.boxC} material={NIGHT.window} position={[x, 1.7 + s * 3, depthHalf + 0.03]} scale={[1, 1.1, 0.08]} />,
      );
    }
  }
  return <>{items}</>;
}

function House({ b }) {
  // Build in local space: facade width along local X, front at +Z.
  const horiz = b.face === 'N' || b.face === 'S';
  const width = horiz ? b.w : b.d;
  const depth = horiz ? b.d : b.w;
  const roofMat = mat(b.roof);
  return (
    <group position={[b.cx, Y, b.cz]} rotation={[0, frontRot(b.face), 0]}>
      <mesh geometry={GEO.box} material={mat(b.color)} scale={[width, b.h, depth]} castShadow receiveShadow />
      {b.style === 'flat' ? (
        <>
          <mesh geometry={GEO.box} material={roofMat} position={[0, b.h, 0]} scale={[width + 0.3, 0.45, depth + 0.3]} castShadow />
          <mesh geometry={GEO.box} material={mat('#e9e2d2')} position={[width * 0.2, b.h + 0.45, -depth * 0.1]} scale={[1.6, 0.9, 1.6]} castShadow />
        </>
      ) : b.style === 'hip' ? (
        <mesh geometry={GEO.hip} material={roofMat} position={[0, b.h, 0]} scale={[width + 0.7, b.roofH, depth + 0.7]} castShadow />
      ) : (
        <mesh geometry={GEO.prism} material={roofMat} position={[0, b.h, 0]} scale={[width + 0.6, b.roofH, depth + 0.7]} castShadow />
      )}
      {b.chimney && b.style !== 'flat' && (
        <mesh geometry={GEO.box} material={mat('#8d5a4a')} position={[width * 0.3, b.h, -depth * 0.15]} scale={[0.7, b.roofH + 0.6, 0.7]} castShadow />
      )}
      {/* front door, step and windows */}
      <mesh geometry={GEO.box} material={mat(b.doorColor)} position={[0, 0, depth / 2 + 0.02]} scale={[1.1, 2.1, 0.1]} />
      <mesh geometry={GEO.box} material={mat('#cfc5b2')} position={[0, 0, depth / 2 + 0.4]} scale={[1.6, 0.18, 0.8]} />
      <Windows width={width} height={b.h} storeys={b.storeys} depthHalf={depth / 2} skipCentre />
    </group>
  );
}

function Shop({ b, playerBuilt }) {
  const horiz = b.face === 'N' || b.face === 'S';
  const width = horiz ? b.w : b.d;
  const depth = horiz ? b.d : b.w;
  return (
    <group position={[b.cx, Y, b.cz]} rotation={[0, frontRot(b.face), 0]}>
      <mesh geometry={GEO.box} material={mat(b.color)} scale={[width, b.h, depth]} castShadow receiveShadow />
      <mesh geometry={GEO.box} material={mat(b.roof)} position={[0, b.h, 0]} scale={[width + 0.2, 0.25, depth + 0.2]} />
      {b.parapet && <mesh geometry={GEO.box} material={mat(b.color)} position={[0, b.h, depth / 2 - 0.15]} scale={[width + 0.2, 0.9, 0.3]} />}
      {/* shopfront glass */}
      <mesh geometry={GEO.box} material={NIGHT.shopGlass} position={[0, 0.3, depth / 2 + 0.03]} scale={[width - 1.4, 2.4, 0.1]} />
      <mesh geometry={GEO.box} material={mat('#3a3330')} position={[0, 0, depth / 2 + 0.06]} scale={[1.3, 2.4, 0.1]} />
      {/* sign board + striped awning */}
      <mesh geometry={GEO.box} material={mat(b.accent)} position={[0, 3.3, depth / 2 + 0.15]} scale={[width - 0.8, 0.9, 0.25]} castShadow />
      <mesh geometry={GEO.boxC} material={mat(b.accent, { roughness: 1 })} position={[0, 2.95, depth / 2 + 0.85]} rotation={[0.35, 0, 0]} scale={[width - 0.6, 0.08, 1.6]} castShadow />
      <mesh geometry={GEO.boxC} material={mat('#fbf4e4')} position={[0, 2.62, depth / 2 + 1.6]} scale={[width - 0.6, 0.25, 0.05]} />
      {b.h > 5.6 && <Windows width={width} height={b.h} storeys={1} depthHalf={depth / 2} />}
      {playerBuilt && (
        <group position={[width / 2 - 0.6, b.h, depth / 2 - 0.6]}>
          <mesh geometry={GEO.cyl} material={mat('#555')} scale={[0.1, 2.2, 0.1]} />
          <mesh geometry={GEO.box} material={mat('#ffcc33')} position={[0.55, 1.5, 0]} scale={[1.1, 0.7, 0.05]} />
        </group>
      )}
    </group>
  );
}

function School({ plot }) {
  const b = plot.building;
  const horiz = b.face === 'N' || b.face === 'S';
  const width = horiz ? b.w : b.d;
  const depth = horiz ? b.d : b.w;
  const f = b.field;
  const fw = f.x1 - f.x0;
  const fd = f.z1 - f.z0;
  const fcx = (f.x0 + f.x1) / 2;
  const fcz = (f.z0 + f.z1) / 2;
  const longX = fw >= fd;
  return (
    <group>
      <group position={[b.cx, Y, b.cz]} rotation={[0, frontRot(b.face), 0]}>
        <mesh geometry={GEO.box} material={mat(b.color)} scale={[width, b.h, depth]} castShadow receiveShadow />
        <mesh geometry={GEO.prism} material={mat(b.roof)} position={[0, b.h, 0]} scale={[width + 0.8, 2.6, depth + 0.8]} castShadow />
        <mesh geometry={GEO.box} material={mat('#e9e0cf')} position={[0, 0, depth / 2 + 1]} scale={[5, 3.6, 2]} castShadow />
        <mesh geometry={GEO.prism} material={mat(b.roof)} position={[0, 3.6, depth / 2 + 1]} rotation={[0, Math.PI / 2, 0]} scale={[2.4, 1.4, 5.4]} castShadow />
        <mesh geometry={GEO.box} material={mat('#3b5f8a')} position={[0, 0, depth / 2 + 2.02]} scale={[1.8, 2.4, 0.1]} />
        <Windows width={width} height={b.h} storeys={2} depthHalf={depth / 2} skipCentre />
        {/* clock tower landmark */}
        <mesh geometry={GEO.box} material={mat('#f0e4cc')} position={[-width / 2 + 2.2, b.h, 0]} scale={[2.4, 4.2, 2.4]} castShadow />
        <mesh geometry={GEO.hip} material={mat(b.roof)} position={[-width / 2 + 2.2, b.h + 4.2, 0]} scale={[3, 2.2, 3]} castShadow />
        <mesh geometry={GEO.cyl} material={mat('#fffaf0')} position={[-width / 2 + 2.2, b.h + 2.6, 1.22]} rotation={[Math.PI / 2, 0, 0]} scale={[1.3, 0.08, 1.3]} />
        {/* flagpole */}
        <mesh geometry={GEO.cyl} material={mat('#cccccc')} position={[width / 2 - 1, 0, depth / 2 + 2.6]} scale={[0.12, 8, 0.12]} castShadow />
        <mesh geometry={GEO.box} material={mat('#d94f3d')} position={[width / 2 - 0.3, 6.8, depth / 2 + 2.6]} scale={[1.4, 0.9, 0.05]} />
      </group>
      {fw > 6 && fd > 5 && (
        <group position={[fcx, Y + 0.02, fcz]}>
          <mesh geometry={GEO.box} material={mat('#6fae4f')} scale={[fw, 0.03, fd]} receiveShadow />
          <mesh geometry={GEO.box} material={mat('#f5f5ec')} scale={longX ? [0.15, 0.04, fd - 1] : [fw - 1, 0.04, 0.15]} />
          <mesh geometry={GEO.ring} material={mat('#f5f5ec')} position={[0, 0.045, 0]} scale={[Math.min(fw, fd) * 0.18, 1, Math.min(fw, fd) * 0.18]} />
          {[-1, 1].map((s) => (
            <group key={s} position={longX ? [s * (fw / 2 - 0.4), 0, 0] : [0, 0, s * (fd / 2 - 0.4)]} rotation={[0, longX ? Math.PI / 2 : 0, 0]}>
              <mesh geometry={GEO.box} material={mat('#ffffff')} position={[-1.4, 0, 0]} scale={[0.12, 1.8, 0.12]} />
              <mesh geometry={GEO.box} material={mat('#ffffff')} position={[1.4, 0, 0]} scale={[0.12, 1.8, 0.12]} />
              <mesh geometry={GEO.box} material={mat('#ffffff')} position={[0, 1.8, 0]} scale={[2.92, 0.12, 0.12]} />
            </group>
          ))}
        </group>
      )}
    </group>
  );
}

function Hub({ plot }) {
  const b = plot.building;
  const r = plot.rect;
  const horiz = b.face === 'N' || b.face === 'S';
  const len = horiz ? r.x1 - r.x0 : r.z1 - r.z0;
  const deep = horiz ? r.z1 - r.z0 : r.x1 - r.x0;
  const taxis = [-1, 0, 1].map((k) => k * (len / 3.2));
  return (
    <group position={[(r.x0 + r.x1) / 2, Y, (r.z0 + r.z1) / 2]} rotation={[0, frontRot(b.face), 0]}>
      <mesh geometry={GEO.box} material={mat('#b9b2a3')} scale={[len - 0.4, 0.04, deep - 0.4]} receiveShadow />
      {/* bays */}
      {taxis.map((x, k) => (
        <mesh key={`bay${k}`} geometry={GEO.box} material={mat('#f1e6c2')} position={[x + len / 6.4, 0.03, -deep / 2 + 4]} scale={[0.12, 0.02, 6]} />
      ))}
      {/* shelter near the entrance */}
      <group position={[0, 0, deep / 2 - 3.2]}>
        {[-1, 1].map((s) => (
          <mesh key={s} geometry={GEO.box} material={mat('#3d6b8f')} position={[s * (len / 2 - 2), 0, -0.9]} scale={[0.25, 3, 0.25]} castShadow />
        ))}
        <mesh geometry={GEO.box} material={mat('#e0a42f')} position={[0, 3, -0.5]} scale={[len - 2.5, 0.3, 3.2]} castShadow />
        <mesh geometry={GEO.box} material={mat('#8a5a3b')} position={[0, 0, -1.6]} scale={[len * 0.5, 0.5, 0.6]} />
        {/* rank sign */}
        <mesh geometry={GEO.cyl} material={mat('#555')} position={[len / 2 - 1, 0, 1.2]} scale={[0.14, 5, 0.14]} />
        <mesh geometry={GEO.box} material={mat('#f5c518')} position={[len / 2 - 1, 4.4, 1.2]} scale={[2, 1.2, 0.12]} castShadow />
      </group>
      {/* parked minibus taxis */}
      {taxis.map((x, k) => (
        <group key={k} position={[x, 0, -deep / 2 + 4.2]}>
          <mesh geometry={GEO.box} material={mat(k === 1 ? '#f3f0e6' : '#f2c94c')} position={[0, 0.35, 0]} scale={[2.2, 2, 5]} castShadow />
          <mesh geometry={GEO.box} material={mat('#2e3a44')} position={[0, 1.35, 0.2]} scale={[2.24, 0.7, 3.8]} />
          {[-1, 1].map((s) => [-1.6, 1.6].map((zz) => (
            <mesh key={`${s}${zz}`} geometry={GEO.cyl} material={mat('#222')} position={[s * 1.1, 0.4, zz]} rotation={[0, 0, Math.PI / 2]} scale={[0.75, 0.3, 0.75]} />
          )))}
        </group>
      ))}
    </group>
  );
}

function Park({ plot }) {
  const pz = plot.plaza;
  return (
    <group>
      <mesh geometry={GEO.disc} material={mat(COLORS.path)} position={[pz.x, Y + 0.05, pz.z]} scale={[6.5, 1, 6.5]} receiveShadow />
      {plot.feature === 'fountain' ? (
        <group position={[pz.x, Y + 0.05, pz.z]}>
          <mesh geometry={GEO.cyl} material={mat('#c9c2b4')} scale={[5, 0.7, 5]} castShadow />
          <mesh geometry={GEO.cyl} material={mat(COLORS.water, { roughness: 0.2 })} position={[0, 0.66, 0]} scale={[4.4, 0.06, 4.4]} />
          <mesh geometry={GEO.cyl} material={mat('#c9c2b4')} scale={[0.7, 2.2, 0.7]} castShadow />
          <mesh geometry={GEO.cyl} material={mat('#c9c2b4')} position={[0, 2.2, 0]} scale={[1.8, 0.25, 1.8]} castShadow />
        </group>
      ) : (
        <group position={[pz.x, Y + 0.05, pz.z]}>
          <mesh geometry={GEO.cyl6} material={mat('#efe6d6')} scale={[6, 0.6, 6]} castShadow />
          {[0, 1, 2, 3, 4, 5].map((k) => (
            <mesh key={k} geometry={GEO.cyl6} material={mat('#f8f3ea')} position={[Math.cos((k * Math.PI) / 3) * 2.6, 0.6, Math.sin((k * Math.PI) / 3) * 2.6]} scale={[0.25, 2.8, 0.25]} castShadow />
          ))}
          <mesh geometry={GEO.cone} material={mat('#3f6e5a')} position={[0, 3.4, 0]} scale={[7, 2, 7]} castShadow />
        </group>
      )}
      <mesh geometry={GEO.disc} material={mat(COLORS.water, { roughness: 0.15 })} position={[plot.pond.x, Y + 0.04, plot.pond.z]} scale={[plot.pond.r, 1, plot.pond.r * 0.75]} />
      <mesh geometry={GEO.disc} material={mat('#b7ad8f')} position={[plot.pond.x, Y + 0.03, plot.pond.z]} scale={[plot.pond.r + 0.5, 1, plot.pond.r * 0.75 + 0.5]} />
      {/* playground */}
      <group position={[plot.playground.x, Y, plot.playground.z]}>
        <mesh geometry={GEO.box} material={mat('#d8b98a')} scale={[6, 0.05, 5]} receiveShadow />
        <mesh geometry={GEO.box} material={mat('#e05a47')} position={[-1.5, 0, 0]} scale={[0.15, 2.4, 0.15]} />
        <mesh geometry={GEO.box} material={mat('#e05a47')} position={[1.5, 0, 0]} scale={[0.15, 2.4, 0.15]} />
        <mesh geometry={GEO.box} material={mat('#e05a47')} position={[0, 2.4, 0]} scale={[3.2, 0.15, 0.15]} />
        <mesh geometry={GEO.box} material={mat('#3d85c6')} position={[1.6, 0, 1.6]} rotation={[0, 0, 0.5]} scale={[2.6, 0.15, 0.9]} />
        <mesh geometry={GEO.box} material={mat('#f1c232')} position={[-1.8, 0, 1.8]} scale={[1.2, 1.3, 1.2]} castShadow />
      </group>
    </group>
  );
}

function Office({ b }) {
  const horiz = b.face === 'N' || b.face === 'S';
  const width = horiz ? b.w : b.d;
  const depth = horiz ? b.d : b.w;
  const floors = Math.max(3, Math.floor(b.h / 3.4));
  const bands = [];
  for (let f = 1; f < floors; f++) bands.push(f * 3.4);
  return (
    <group position={[b.cx, Y, b.cz]} rotation={[0, frontRot(b.face), 0]}>
      <mesh geometry={GEO.box} material={mat(b.color)} scale={[width, b.h, depth]} castShadow receiveShadow />
      {bands.map((y) => (
        <group key={y}>
          <mesh geometry={GEO.box} material={NIGHT.window} position={[0, y - 1.9, depth / 2 + 0.03]} scale={[width - 0.8, 1.4, 0.08]} />
          <mesh geometry={GEO.box} material={NIGHT.window} position={[0, y - 1.9, -depth / 2 - 0.03]} scale={[width - 0.8, 1.4, 0.08]} />
        </group>
      ))}
      <mesh geometry={GEO.box} material={mat(b.roof)} position={[0, b.h, 0]} scale={[width * 0.5, 1.6, depth * 0.45]} castShadow />
      {b.crown && <mesh geometry={GEO.box} material={mat('#e9ecef')} position={[0, b.h, 0]} scale={[width + 0.4, 0.5, depth + 0.4]} />}
      <mesh geometry={GEO.box} material={mat('#2d3a46')} position={[0, 0, depth / 2 + 0.05]} scale={[3, 3, 0.1]} />
      <mesh geometry={GEO.box} material={mat('#9aa5ad')} position={[0, 3, depth / 2 + 0.9]} scale={[4.5, 0.2, 1.8]} />
    </group>
  );
}

function Civic({ b }) {
  const horiz = b.face === 'N' || b.face === 'S';
  const width = horiz ? b.w : b.d;
  const depth = horiz ? b.d : b.w;
  const cols = Math.max(4, Math.floor(width / 3));
  return (
    <group position={[b.cx, Y, b.cz]} rotation={[0, frontRot(b.face), 0]}>
      <mesh geometry={GEO.box} material={mat('#d9cdb4')} scale={[width + 2, 1, depth + 6]} receiveShadow />
      <mesh geometry={GEO.box} material={mat(b.color)} position={[0, 1, -1]} scale={[width, b.h, depth - 2]} castShadow />
      {Array.from({ length: cols }, (_, k) => (
        <mesh key={k} geometry={GEO.cyl} material={mat('#f6f1e4')} position={[-width / 2 + 1.2 + (k * (width - 2.4)) / (cols - 1), 1, depth / 2 + 0.6]} scale={[0.7, b.h - 1, 0.7]} castShadow />
      ))}
      <mesh geometry={GEO.prism} material={mat('#efe6d2')} position={[0, b.h, depth / 2 - 0.4]} rotation={[0, Math.PI / 2, 0]} scale={[3.4, 2.4, width + 0.6]} castShadow />
      <mesh geometry={GEO.box} material={mat(b.color)} position={[0, b.h + 1, -1]} scale={[4, 9, 4]} castShadow />
      <mesh geometry={GEO.hip} material={mat(b.roof)} position={[0, b.h + 10, -1]} scale={[5, 4, 5]} castShadow />
      <mesh geometry={GEO.cyl} material={mat('#fffaf0')} position={[0, b.h + 7, 1.05]} rotation={[Math.PI / 2, 0, 0]} scale={[2.4, 0.1, 2.4]} />
    </group>
  );
}

function CarPark({ plot }) {
  const b = plot.building;
  const r = plot.rect;
  return (
    <group>
      <mesh geometry={GEO.box} material={mat('#6a6e74')} position={[(r.x0 + r.x1) / 2, Y, (r.z0 + r.z1) / 2]} scale={[r.x1 - r.x0 - 0.4, 0.04, r.z1 - r.z0 - 0.4]} receiveShadow />
      {b.bays.map((bay, k) => (
        <mesh key={k} geometry={GEO.box} material={mat('#f2ead2')} position={[bay.x + (bay.rot ? 0 : 1.5), Y + 0.04, bay.z + (bay.rot ? 1.5 : 0)]} rotation={[0, bay.rot, 0]} scale={[0.12, 0.02, 5]} />
      ))}
      <mesh geometry={GEO.box} material={mat('#2e6fb0')} position={[b.door.x, Y, b.door.z]} scale={[0.2, 3.2, 0.2]} />
      <mesh geometry={GEO.box} material={mat('#2e6fb0')} position={[b.door.x, Y + 3.2, b.door.z]} scale={[1.6, 1.6, 0.15]} />
    </group>
  );
}

function Vacant({ plot }) {
  const r = plot.rect;
  const cx = (r.x0 + r.x1) / 2;
  const cz = (r.z0 + r.z1) / 2;
  const f = { N: [0, -1], S: [0, 1], W: [-1, 0], E: [1, 0] }[plot.face];
  const half = { N: (r.z1 - r.z0) / 2, S: (r.z1 - r.z0) / 2, W: (r.x1 - r.x0) / 2, E: (r.x1 - r.x0) / 2 }[plot.face];
  const sx = cx + f[0] * (half - 1.5) + (f[1] ? 2.5 : 0);
  const sz = cz + f[1] * (half - 1.5) + (f[0] ? 2.5 : 0);
  return (
    <group>
      <group position={[sx, Y, sz]} rotation={[0, frontRot(plot.face), 0]}>
        <mesh geometry={GEO.box} material={mat('#6b4d34')} scale={[0.15, 1.8, 0.15]} position={[-0.7, 0, 0]} />
        <mesh geometry={GEO.box} material={mat('#6b4d34')} scale={[0.15, 1.8, 0.15]} position={[0.7, 0, 0]} />
        <mesh geometry={GEO.box} material={mat('#f5efe0')} scale={[1.9, 1, 0.08]} position={[0, 1.1, 0.05]} />
        <mesh geometry={GEO.box} material={mat('#d0463b')} scale={[1.9, 0.25, 0.09]} position={[0, 1.85, 0.05]} />
      </group>
      {Array.from({ length: plot.vacantLook?.weeds ?? 3 }).map((_, k) => (
        <mesh key={k} geometry={GEO.cone} material={mat('#7a9a4a')} position={[cx + Math.sin(k * 2.3) * (r.x1 - r.x0) * 0.3, Y, cz + Math.cos(k * 1.7) * (r.z1 - r.z0) * 0.3]} scale={[0.8, 0.7, 0.8]} />
      ))}
    </group>
  );
}

function Hedges({ plot }) {
  if (!plot.garden?.hedge) return null;
  const r = plot.rect;
  const h = 0.9;
  const m = mat(plot.garden.hedgeColor);
  const gap = 1.6;
  const segs = [];
  if (plot.face === 'N' || plot.face === 'S') {
    const z = plot.face === 'N' ? r.z0 + 0.4 : r.z1 - 0.4;
    const dx = plot.building.door.x;
    segs.push([(r.x0 + 0.3 + dx - gap) / 2, z, dx - gap - r.x0 - 0.3, 0.6]);
    segs.push([(dx + gap + r.x1 - 0.3) / 2, z, r.x1 - 0.3 - dx - gap, 0.6]);
  } else {
    const x = plot.face === 'W' ? r.x0 + 0.4 : r.x1 - 0.4;
    const dz = plot.building.door.z;
    segs.push([x, (r.z0 + 0.3 + dz - gap) / 2, 0.6, dz - gap - r.z0 - 0.3]);
    segs.push([x, (dz + gap + r.z1 - 0.3) / 2, 0.6, r.z1 - 0.3 - dz - gap]);
  }
  return (
    <>
      {segs.filter((s) => s[2] > 0.3 && s[3] > 0.3).map((s, k) => (
        <mesh key={k} geometry={GEO.box} material={m} position={[s[0], Y, s[1]]} scale={[s[2], h, s[3]]} castShadow />
      ))}
    </>
  );
}

/** One pickable group per plot. */
export const Buildings = memo(function Buildings({ world, worldVersion, onSelectPlace, mode }) {
  return (
    <group>
      {world.plots.map((plot) => {
        const select = clickHandler(() => onSelectPlace(plot.id));
        const handlers = mode === 'close' ? {} : { onClick: select, ...hoverHandlers() };
        let body = null;
        if (plot.kind === 'house') body = <><House b={plot.building} /><Hedges plot={plot} /></>;
        else if (plot.kind === 'shop') body = <Shop b={plot.building} playerBuilt={plot.playerBuilt} />;
        else if (plot.kind === 'school') body = <School plot={plot} />;
        else if (plot.kind === 'hub') body = <Hub plot={plot} />;
        else if (plot.kind === 'park') body = <Park plot={plot} />;
        else if (plot.kind === 'vacant') body = <Vacant plot={plot} />;
        else if (plot.kind === 'office') body = <Office b={plot.building} />;
        else if (plot.kind === 'civic') body = <Civic b={plot.building} />;
        else if (plot.kind === 'carpark' && !plot.regional) body = <CarPark plot={plot} />;
        if (plot.regional) return null;
        return (
          <group key={`${plot.id}-${plot.kind}`} name={`plot-${plot.id}`} {...handlers}>
            {body}
            {/* invisible pick slab so plots are easy to tap */}
            {(plot.kind === 'park' || plot.kind === 'vacant' || plot.kind === 'hub' || plot.kind === 'carpark') && (
              <mesh geometry={GEO.box} position={[(plot.rect.x0 + plot.rect.x1) / 2, Y, (plot.rect.z0 + plot.rect.z1) / 2]} scale={[plot.rect.x1 - plot.rect.x0, 0.3, plot.rect.z1 - plot.rect.z0]}>
                <meshBasicMaterial visible={false} />
              </mesh>
            )}
          </group>
        );
      })}
    </group>
  );
});
