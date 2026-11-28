// Moving regional layers: volcano plume/glow, weather (clouds, rain curtains, local rain),
// vehicles and boats, and wildlife. All updated imperatively in useFrame — no React state per frame.
import { memo, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { GEO, mat } from '../assets.js';
import { pointAt } from '../../engine/vehicles.js';
import { SPECIES } from '../../engine/animals.js';
import { hashString } from '../../engine/rng.js';

const tmpObj = new THREE.Object3D();
const tmpColor = new THREE.Color();

// ---------------------------------------------------------------- Volcano

export function Volcano({ simRef, world, ground }) {
  const v = world.volcano;
  const floorY = ground.h(v.x, v.z);
  const rimY = ground.h(v.x + v.crater, v.z);
  const lavaMat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#ff5a1f', emissive: '#ff4a10', emissiveIntensity: 0.4, flatShading: true }), []);
  const glowMat = useMemo(() => new THREE.MeshBasicMaterial({ color: '#ff7a33', transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }), []);
  const hazardMat = useMemo(() => new THREE.MeshBasicMaterial({ color: '#ff3b2f', transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }), []);
  const plumeMat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#efefef', transparent: true, opacity: 0.7, flatShading: true, depthWrite: false }), []);
  const plume = useRef();
  const N = 46;
  const seeds = useMemo(() => Array.from({ length: N }, (_, k) => ({ a: (k * 2.39996) % (Math.PI * 2), r: (k % 7) * 1.6, phase: k / N })), []);
  const status = useRef('quiet');
  const dormant = !!v.dormant;
  useFrame(({ clock }) => {
    const sim = simRef.current;
    if (!sim) return;
    const st = sim.volcanoState?.status ?? 'quiet';
    status.current = st;
    const t = clock.elapsedTime;
    const active = st === 'active';
    const restless = st === 'restless';
    lavaMat.emissiveIntensity = active ? 2.6 + Math.sin(t * 6) * 0.4 : restless ? 0.9 : dormant ? 0 : 0.35;
    lavaMat.color.set(dormant && !active && !restless ? '#4f8fb0' : '#ff5a1f'); // a dormant crater holds a tarn
    glowMat.opacity = active ? 0.55 + Math.sin(t * 3) * 0.1 : restless ? 0.12 : 0;
    hazardMat.opacity = active ? 0.13 : 0;
    plumeMat.color.set(active ? '#4a4440' : '#f2f2f0');
    plumeMat.opacity = active ? 0.85 : restless ? 0.55 : 0.25;
    const m = plume.current;
    if (!m) return;
    const rise = active ? 90 : restless ? 45 : 14;
    const count = active ? N : restless ? 26 : dormant ? 0 : 6;
    for (let k = 0; k < N; k++) {
      const s = seeds[k];
      if (k >= count) {
        tmpObj.scale.set(0, 0, 0);
      } else {
        const f = (s.phase + t * (active ? 0.12 : 0.05)) % 1;
        const drift = f * f * (active ? 70 : 30);
        tmpObj.position.set(v.x + Math.cos(s.a) * s.r + drift * 0.6, rimY + 2 + f * rise * 2.2, v.z + Math.sin(s.a) * s.r + drift * 0.3);
        const sc = (active ? 9 : 6) * (0.4 + f * 1.6);
        tmpObj.scale.set(sc, sc * 0.8, sc);
      }
      tmpObj.updateMatrix();
      m.setMatrixAt(k, tmpObj.matrix);
    }
    m.instanceMatrix.needsUpdate = true;
  });
  return (
    <group>
      <mesh geometry={GEO.disc} material={lavaMat} position={[v.x, floorY + 1.2, v.z]} scale={[v.crater * 0.55, 1, v.crater * 0.55]} />
      <mesh geometry={GEO.sphere} material={glowMat} position={[v.x, rimY + 6, v.z]} scale={[34, 22, 34]} />
      <instancedMesh ref={plume} args={[GEO.sphere, plumeMat, N]} frustumCulled={false} />
      <mesh material={hazardMat} position={[world.hazard.x, floorY - 60, world.hazard.z]}>
        <cylinderGeometry args={[world.hazard.r, world.hazard.r, 260, 48, 1, true]} />
      </mesh>
    </group>
  );
}

// ---------------------------------------------------------------- Weather

const MAX_CELLS = 10;
const PUFFS = 9;

export function Weather({ simRef }) {
  const clouds = useRef();
  const curtains = useRef();
  const rain = useRef();
  const { camera, controls } = useThree();
  const cloudMat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#ffffff', transparent: true, opacity: 0.85, flatShading: true, depthWrite: false }), []);
  const curtainMat = useMemo(() => new THREE.MeshBasicMaterial({ color: '#7d93a8', transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide }), []);
  const rainGeo = useMemo(() => {
    const n = 1400;
    const pos = new Float32Array(n * 6);
    for (let k = 0; k < n; k++) {
      const x = (Math.sin(k * 12.9898) * 43758.5453) % 1;
      const z = (Math.sin(k * 78.233) * 12543.123) % 1;
      const y = (Math.sin(k * 3.14159) * 9182.13) % 1;
      pos.set([x * 90, Math.abs(y) * 80, z * 90, x * 90 + 0.3, Math.abs(y) * 80 + 2.2, z * 90], k * 6);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    return g;
  }, []);
  const rainMat = useMemo(() => new THREE.LineBasicMaterial({ color: '#cfe0ef', transparent: true, opacity: 0.55 }), []);
  const fall = useRef(0);
  useFrame((_, dt) => {
    const sim = simRef.current;
    if (!sim?.weather) return;
    const cells = sim.weather.activeCells(sim.t + sim.acc);
    const cm = clouds.current;
    const cu = curtains.current;
    for (let c = 0; c < MAX_CELLS; c++) {
      const cell = cells[c];
      for (let p = 0; p < PUFFS; p++) {
        const k = c * PUFFS + p;
        if (!cell) {
          tmpObj.scale.set(0, 0, 0);
        } else {
          const h = hashString(`${cell.id}|${p}`);
          const a = (h % 628) / 100;
          const rr = cell.r * (0.15 + ((h >> 10) % 60) / 100);
          const sc = cell.r * (0.32 + ((h >> 4) % 20) / 100) * Math.max(0.2, cell.strength);
          tmpObj.position.set(cell.x + Math.cos(a) * rr, (cell.kind === 'storm' ? 120 : 160) + ((h >> 6) % 30), cell.z + Math.sin(a) * rr);
          tmpObj.scale.set(sc, sc * 0.35, sc);
          tmpColor.set(cell.kind === 'storm' ? '#5d6470' : cell.kind === 'rain' ? '#9aa4ad' : '#e9edf0');
          cm.setColorAt(k, tmpColor);
        }
        tmpObj.updateMatrix();
        cm.setMatrixAt(k, tmpObj.matrix);
      }
      if (cell && cell.strength > 0.46) {
        tmpObj.position.set(cell.x, 0, cell.z);
        tmpObj.scale.set(cell.r * 0.55, cell.kind === 'storm' ? 120 : 155, cell.r * 0.55);
      } else tmpObj.scale.set(0, 0, 0);
      tmpObj.updateMatrix();
      cu.setMatrixAt(c, tmpObj.matrix);
    }
    cm.instanceMatrix.needsUpdate = true;
    if (cm.instanceColor) cm.instanceColor.needsUpdate = true;
    cu.instanceMatrix.needsUpdate = true;
    // Local rain around the camera target
    const target = controls?.target ?? new THREE.Vector3();
    const wx = sim.weather.at(target.x, target.z, sim.t);
    const r = rain.current;
    if (r) {
      const raining = wx.state === 'rain' || wx.state === 'storm';
      r.visible = raining && camera.position.distanceTo(target) < 700;
      fall.current = (fall.current + dt * (wx.state === 'storm' ? 70 : 45)) % 80;
      r.position.set(target.x - 45, target.y - fall.current + 10, target.z - 45);
      rainMat.opacity = wx.state === 'storm' ? 0.7 : 0.45;
    }
  });
  return (
    <group>
      <instancedMesh ref={clouds} args={[GEO.sphere, cloudMat, MAX_CELLS * PUFFS]} frustumCulled={false} />
      <instancedMesh ref={curtains} args={[GEO.cyl, curtainMat, MAX_CELLS]} frustumCulled={false} />
      <group ref={rain}>
        <lineSegments geometry={rainGeo} material={rainMat} />
        <lineSegments geometry={rainGeo} material={rainMat} position={[0, 80, 0]} />
      </group>
    </group>
  );
}

// ---------------------------------------------------------------- Vehicles

const POOL = 64;
const LANE = 1.7;

const SHAPES = {
  car: { w: 1.9, h: 1.25, l: 4.2, cab: 0.55 },
  traffic: { w: 1.9, h: 1.25, l: 4.3, cab: 0.55 },
  taxi: { w: 2.1, h: 2.0, l: 5.2, cab: 0.8 },
  van: { w: 2.2, h: 2.3, l: 5.6, cab: 0.3 },
  boat: { w: 3.4, h: 1.6, l: 10, cab: 0.4 },
};

export function vehiclePose(sim, v, ground, alpha) {
  let x;
  let z;
  let heading = v.heading ?? 0;
  if (v.route && v.state === 'driving') {
    const d = v.dPrev + (v.d - v.dPrev) * alpha;
    const p = pointAt(v.route, d);
    heading = p.heading;
    // keep left: offset to the left of the direction of travel
    x = p.x + Math.cos(heading) * LANE;
    z = p.z - Math.sin(heading) * LANE;
  } else {
    x = v.px + (v.x - v.px) * alpha;
    z = v.pz + (v.z - v.pz) * alpha;
  }
  const y = v.kind === 'boat' ? 0.4 : ground.road(x, z) + 0.15;
  return { x, y, z, heading };
}

export function Vehicles({ simRef, ground, onSelect, selectedId }) {
  const slots = useRef([]);
  const ids = useRef([]);
  const mats = useMemo(() => Array.from({ length: POOL }, () => new THREE.MeshStandardMaterial({ color: '#cccccc', flatShading: true, roughness: 0.6 })), []);
  const glass = mat('#2b3640', { roughness: 0.3 });
  const ring = mat('#ffd23f', { emissive: '#ffd23f', emissiveIntensity: 0.8 });
  useFrame(({ clock }) => {
    const sim = simRef.current;
    if (!sim) return;
    const a = sim.alpha;
    const list = sim.vehicles;
    for (let k = 0; k < POOL; k++) {
      const g = slots.current[k];
      if (!g) continue;
      const v = list[k];
      if (!v) {
        g.visible = false;
        ids.current[k] = null;
        continue;
      }
      g.visible = true;
      ids.current[k] = v.id;
      const pose = vehiclePose(sim, v, ground, a);
      g.position.set(pose.x, pose.y + (v.kind === 'boat' ? Math.sin(clock.elapsedTime * 1.4 + k) * 0.25 : 0), pose.z);
      g.rotation.y = pose.heading;
      const s = SHAPES[v.kind] ?? SHAPES.car;
      const body = g.children[0];
      const cab = g.children[1];
      body.scale.set(s.w, s.h, s.l);
      cab.scale.set(s.w * 0.92, s.h * 0.5, s.l * s.cab);
      cab.position.set(0, s.h, v.kind === 'boat' ? -1.5 : -0.2);
      g.children[2].visible = v.id === selectedId;
      if (mats[k].userData.c !== v.color) {
        mats[k].color.set(v.color);
        mats[k].userData.c = v.color;
      }
    }
  });
  return (
    <group>
      {Array.from({ length: POOL }, (_, k) => (
        <group
          key={k}
          ref={(el) => (slots.current[k] = el)}
          visible={false}
          onClick={(e) => {
            if (e.delta > 8 || !ids.current[k]) return;
            e.stopPropagation();
            onSelect(ids.current[k]);
          }}
          onPointerOver={(e) => {
            e.stopPropagation();
            document.body.style.cursor = 'pointer';
          }}
          onPointerOut={() => (document.body.style.cursor = '')}
        >
          <mesh geometry={GEO.box} material={mats[k]} castShadow />
          <mesh geometry={GEO.box} material={glass} />
          <mesh geometry={GEO.ring} material={ring} position={[0, 0.1, 0]} scale={[4.5, 1, 4.5]} />
        </group>
      ))}
    </group>
  );
}

// ---------------------------------------------------------------- Animals

export function Animals({ simRef, ground, onSelect, selectedId }) {
  const sim0 = simRef.current;
  const members = useMemo(() => (sim0 ? sim0.animals.flatMap((g) => g.members.map((m) => ({ g: g.id, m: m.id, species: g.species }))) : []), [sim0]);
  const refs = useRef([]);
  const ring = mat('#ffd23f', { emissive: '#ffd23f', emissiveIntensity: 0.8 });
  useFrame(({ clock }) => {
    const sim = simRef.current;
    if (!sim) return;
    const a = sim.alpha;
    const t = clock.elapsedTime;
    const byId = {};
    for (const g of sim.animals) byId[g.id] = g;
    members.forEach((info, k) => {
      const el = refs.current[k];
      const g = byId[info.g];
      if (!el || !g) return;
      const mem = g.members.find((m) => m.id === info.m);
      const meta = SPECIES[g.species];
      const gx = g.px + (g.x - g.px) * a;
      const gz = g.pz + (g.z - g.pz) * a;
      const cos = Math.cos(g.heading ?? 0);
      const sin = Math.sin(g.heading ?? 0);
      const still = g.activity === 'grazing' || g.activity === 'resting' || g.activity === 'feeding';
      const jx = still ? Math.sin(t * 0.3 + k) * 0.6 : 0;
      const jz = still ? Math.cos(t * 0.25 + k * 1.7) * 0.6 : 0;
      let x = gx + mem.ox * cos + mem.oz * sin + jx;
      let z = gz - mem.ox * sin + mem.oz * cos + jz;
      let y = ground.h(x, z);
      if (meta.flies) {
        const flying = g.activity === 'flying' || g.activity === 'feeding';
        if (flying) {
          const ang = t * 0.6 + k;
          x += Math.cos(ang) * 6;
          z += Math.sin(ang) * 6;
          y = Math.max(y, 0) + 9 + Math.sin(t * 2 + k) * 1.5;
        } else y = Math.max(y, 0.3);
        el.children[1].rotation.z = flying ? Math.sin(t * 10 + k) * 0.6 : 0;
      } else if (g.activity === 'resting') y -= 0.3;
      el.position.set(x, y, z);
      el.rotation.y = (g.heading ?? 0) + (still ? Math.sin(t * 0.2 + k) * 0.8 : 0);
      el.children[el.children.length - 1].visible = g.id === selectedId;
    });
  });
  return (
    <group>
      {members.map((info, k) => {
        const meta = SPECIES[info.species];
        const s = meta.size;
        return (
          <group
            key={info.m}
            ref={(el) => (refs.current[k] = el)}
            name={`animal-${info.g}`}
            onClick={(e) => {
              if (e.delta > 8) return;
              e.stopPropagation();
              onSelect(info.g, info.m);
            }}
            onPointerOver={(e) => {
              e.stopPropagation();
              document.body.style.cursor = 'pointer';
            }}
            onPointerOut={() => (document.body.style.cursor = '')}
          >
            {meta.flies ? (
              <>
                <mesh geometry={GEO.sphere} material={mat(meta.color)} scale={[0.9 * s * 2, 0.7 * s * 2, 1.6 * s * 2]} position={[0, 0.3, 0]} />
                <mesh geometry={GEO.boxC} material={mat('#d9d9d4')} scale={[3.2 * s * 2, 0.08, 0.7 * s * 2]} position={[0, 0.4, 0]} />
              </>
            ) : (
              <>
                <mesh geometry={GEO.box} material={mat(meta.color)} scale={[0.7 * s, 0.75 * s, 1.5 * s]} position={[0, 0.85 * s, 0]} castShadow />
                <mesh geometry={GEO.box} material={mat(meta.color)} scale={[0.4 * s, 0.45 * s, 0.5 * s]} position={[0, 1.55 * s, 0.85 * s]} />
                <mesh geometry={GEO.box} material={mat('#3b2b20')} scale={[0.6 * s, 0.85 * s, 1.2 * s]} position={[0, 0, 0]} />
                {info.species === 'deer' && <mesh geometry={GEO.box} material={mat('#e8dcc0')} scale={[0.6, 0.5, 0.06]} position={[0, 2.2, 0.9]} />}
              </>
            )}
            <mesh geometry={GEO.hit}>
              <meshBasicMaterial visible={false} />
            </mesh>
            <mesh geometry={GEO.ring} material={ring} position={[0, 0.1, 0]} scale={[2.2, 1, 2.2]} />
          </group>
        );
      })}
    </group>
  );
}
