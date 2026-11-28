// People, vehicles, boats and wildlife near the viewpoint, straight from the simulation each frame.
// Every kind is a handful of instanced meshes sharing the geometries in models.js: a figure is a
// torso, a head and four limbs; a car is a body, its glass and four wheels. Limbs and wheels are
// only drawn near the camera. Motion (walk cycle, wheels, bobbing) runs on the world clock, so it
// stops when the clock is paused, and is skipped altogether with reduced motion.
import { useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { GEO, mat } from '../assets.js';
import { dx } from '../../world/chart.js';
import { MODEL, PERSON, SKIN_TONES, TROUSERS, CAR, VAN, SPECIES, put } from './models.js';
import { loadVehicleModels } from './vehicleModels.js';

const MAXP = 900;
const MAXV = 160;
const MAXB = 24;
const MAXA = 260;
const MAXL = 2400; // limbs: only figures and animals close to the camera have them
const MAXW = 240;
const DETAIL = 260; // metres from the view target within which limbs and wheels are drawn
const SIDE = 4.5; // pedestrians keep to the verge, this far from the centre line of a street
const LANE = 2;
const DECK = 1.42; // top of a pier's deck
const SHIRTS = ['#2f6fb0', '#5a4fa3', '#e0a020', '#8a6b5c', '#3c9a6b', '#e0562d', '#2f9aa0', '#c94f7c', '#e8e4da', '#4d5d6b'];
const CARS = ['#c0392b', '#2e86de', '#f5f5f0', '#27ae60', '#8e44ad', '#f39c12', '#34495e', '#d35400'];
const tmpC = new THREE.Color();
const palette = (list) => list.map((c) => new THREE.Color(c));
const SHIRT_C = palette(SHIRTS);
const SKIN_C = palette(SKIN_TONES);
const LEG_C = palette(TROUSERS);
const CAR_C = palette(CARS);
const TAXI_C = new THREE.Color('#f2c11d');
const WHITE_C = new THREE.Color('#ffffff');
const KITS = ['sedan', 'taxi', 'van'];
const MAXK = 64; // kit vehicles drawn in detail at once, per model
/**
 * Which vehicle models to draw near the camera: 'kenney' (the kit, at real-world proportions),
 * 'kenney-uniform' (the kit as shipped, scaled evenly) or 'procedural'. A debugging override in
 * localStorage, used by scripts/model-shots.mjs to compare them in the same scene.
 */
const vehicleMode = () => {
  try {
    return localStorage.getItem('uniseed.vehicleModels') ?? 'kenney';
  } catch {
    return 'kenney';
  }
};

const flush = (mesh, n) => {
  mesh.count = n;
  if (!n) return;
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
};

export function Agents({ world, simRef, viewRef, originRef, nearRef, selectedId, selRef, reducedMotion = false }) {
  const torso = useRef();
  const head = useRef();
  const limbs = useRef();
  const carBody = useRef();
  const carTrim = useRef();
  const vanBody = useRef();
  const vanTrim = useRef();
  const wheels = useRef();
  const boatHull = useRef();
  const boatTrim = useRef();
  const stag = useRef();
  const doe = useRef();
  const goat = useRef();
  const rabbit = useRef();
  const gull = useRef();
  const gullFly = useRef();
  const ring = useRef();
  const plain = useMemo(() => new THREE.MeshStandardMaterial({ color: '#ffffff', flatShading: true, roughness: 0.85 }), []);
  const painted = useMemo(() => new THREE.MeshStandardMaterial({ color: '#ffffff', flatShading: true, roughness: 0.8, vertexColors: true }), []);
  const st = useRef({ tau: 0, last: null, frame: 0, track: new Map(), piers: [], piersAt: null, asked: false });
  const mode = useMemo(vehicleMode, []);
  const [kit, setKit] = useState(null); // the kit's vehicle models, once street-level detail has first been needed
  const kitBody = useRef({});
  const kitWheel = useRef({});
  const kitTrim = useRef({});

  useFrame((_, rawDt) => {
    const sim = simRef.current;
    const v = viewRef.current;
    const o = originRef.current;
    const S = st.current;
    const near = sim.nearby(v.x, v.z, Math.max(900, Math.min(2600, v.dist * 2.2)), nearRef.current);
    // the animation clock follows the world clock, but never runs faster than a brisk walk looks right
    const dSim = S.last === null ? 0 : sim.t - S.last;
    S.last = sim.t;
    const jump = dSim < 0 || dSim > 20;
    if (!reducedMotion && !jump) S.tau += Math.min(dSim, Math.min(rawDt, 0.1) * 2.5);
    const tau = S.tau;
    const ease = jump ? 1 : 1 - Math.exp(-dSim * 1.8);
    const frame = ++S.frame;
    if (frame % 900 === 0) for (const [id, t] of S.track) if (frame - t.f > 2) S.track.delete(id);
    /** Smoothed heading and sideways offset of one agent, so corners are turned rather than snapped. */
    const track = (id, h, ox, oz) => {
      let t = S.track.get(id);
      if (!t) S.track.set(id, (t = { h, ox, oz, f: 0 }));
      if (ease >= 1 || frame - t.f > 2) {
        t.h = h;
        t.ox = ox;
        t.oz = oz;
      } else {
        let d = (h - t.h) % (Math.PI * 2);
        if (d > Math.PI) d -= Math.PI * 2;
        else if (d < -Math.PI) d += Math.PI * 2;
        t.h += d * ease;
        t.ox += (ox - t.ox) * ease;
        t.oz += (oz - t.oz) * ease;
      }
      t.f = frame;
      return t;
    };
    // piers near the view: anyone on one stands on its deck, not on the sea bed
    if (!S.piersAt || S.piersAt.version !== world.version || Math.hypot(dx(S.piersAt.x, v.x), v.z - S.piersAt.z) > 150) {
      S.piersAt = { x: v.x, z: v.z, version: world.version };
      S.piers.length = 0;
      for (const s of world.m.settlements) {
        if (!s.coastal || Math.hypot(dx(s.x, v.x), v.z - s.z) > s.radius + 1200) continue;
        const h = sim.plan(s.id).harbour;
        if (!h) continue;
        const ex = dx(h.a.x, h.b.x);
        const ez = h.b.z - h.a.z;
        const len = Math.hypot(ex, ez) || 1;
        S.piers.push({ x: h.a.x, z: h.a.z, ex: ex / len, ez: ez / len, len: len + 3 });
      }
    }
    const onPier = (x, z) => {
      for (const p of S.piers) {
        const rx = dx(p.x, x);
        const rz = z - p.z;
        const along = rx * p.ex + rz * p.ez;
        if (along > -1 && along < p.len && Math.abs(rx * p.ez - rz * p.ex) < 2.4) return true;
      }
      return false;
    };
    const fineView = v.dist < 700;
    const fine = (x, z) => fineView && Math.abs(dx(v.x, x)) < DETAIL && Math.abs(z - v.z) < DETAIL;
    let sel = null;
    let nl = 0;

    // ---------------------------------------------------------------- people
    let n = 0;
    for (const p of near.people) {
      if (n >= MAXP) break;
      const hash = p.color;
      let h = p.heading;
      let ox = 0;
      let oz = 0;
      if (!p.moving) {
        // people who have arrived stand about in a loose group instead of on one spot
        const a = (hash % 628) / 100;
        const r = 0.4 + ((hash >>> 10) % 14) / 10;
        ox = Math.cos(a) * r;
        oz = Math.sin(a) * r;
        h = ((hash >>> 4) % 628) / 100;
      } else if (p.street) {
        ox = Math.cos(h) * SIDE;
        oz = -Math.sin(h) * SIDE;
      }
      const t = track(p.id, h, ox, oz);
      const x = p.x + t.ox;
      const z = p.z + t.oz;
      const ground = world.height(x, z);
      const y = ground < DECK - 0.1 && S.piers.length && onPier(x, z) ? DECK : Math.max(ground + 0.1, 0.6);
      const sc = 0.92 + ((hash >>> 7) % 16) / 100;
      const X = dx(o.x, x);
      const Z = z - o.z;
      const shirt = SHIRT_C[hash % SHIRT_C.length];
      if (fine(x, z) && nl + 4 <= MAXL) {
        const phase = tau * 6.3 + (hash % 628) / 100;
        const swing = p.moving ? Math.sin(phase) * 0.5 : 0;
        const yb = y + (p.moving ? Math.abs(Math.cos(phase)) * 0.035 : 0);
        put(torso.current, n, X, yb + PERSON.hip * sc, Z, t.h, p.moving ? 0.06 : 0, 0, 0, 0, 0, 0.44 * sc, PERSON.torso * sc, 0.25 * sc);
        put(head.current, n, X, yb + PERSON.head * sc, Z, t.h, 0, 0, 0, 0, 0, sc, sc, sc);
        const legC = LEG_C[(hash >>> 5) % LEG_C.length];
        for (const side of [-1, 1]) {
          put(limbs.current, nl, X, yb, Z, t.h, 0, side * 0.11 * sc, PERSON.hip * sc, 0, side * swing, 0.19 * sc, PERSON.leg * sc, 0.2 * sc);
          limbs.current.setColorAt(nl++, legC);
          put(limbs.current, nl, X, yb, Z, t.h, 0, side * 0.285 * sc, PERSON.shoulder * sc, 0, -side * swing * 0.8, 0.12 * sc, PERSON.arm * sc, 0.14 * sc);
          limbs.current.setColorAt(nl++, shirt);
        }
      } else {
        // far away: one block from the ground up, and the head
        put(torso.current, n, X, y, Z, t.h, 0, 0, 0, 0, 0, 0.44 * sc, PERSON.head * sc, 0.25 * sc);
        put(head.current, n, X, y + PERSON.head * sc, Z, t.h, 0, 0, 0, 0, 0, sc, sc, sc);
      }
      torso.current.setColorAt(n, shirt);
      head.current.setColorAt(n, SKIN_C[(hash >>> 13) % SKIN_C.length]);
      if (p.id === selectedId) sel = { x, y, z, r: 1.2 };
      p.y = y;
      p.px = x;
      p.pz = z;
      n++;
    }
    flush(torso.current, n);
    flush(head.current, n);

    // ---------------------------------------------------------------- cars and vans
    let nc = 0;
    let nv = 0;
    let nw = 0;
    const nk = { sedan: 0, taxi: 0, van: 0 };
    const nkw = { sedan: 0, taxi: 0, van: 0 };
    const kitReady = kit && kitBody.current.sedan && kitWheel.current.van && kitTrim.current.van;
    for (const c of near.vehicles) {
      if (nc + nv + nk.sedan + nk.taxi + nk.van >= MAXV) break;
      const van = c.kind === 'van';
      // one resident's car in eight is a taxi: a choice made here from the id, the simulation knows nothing of it
      const taxi = !van && (c.color >>> 3) % 8 === 0;
      const model = van ? 'van' : taxi ? 'taxi' : 'sedan';
      const spec = van ? VAN : CAR;
      const t = track(c.id, c.heading, Math.cos(c.heading) * LANE, -Math.sin(c.heading) * LANE);
      const x = c.x + t.ox;
      const z = c.z + t.oz;
      const y = Math.max(c.y ?? -99, world.height(x, z)) + 0.2;
      const X = dx(o.x, x);
      const Z = z - o.z;
      const close = fine(x, z);
      if (close && mode !== 'procedural' && !S.asked) {
        S.asked = true;
        loadVehicleModels({ uniform: mode === 'kenney-uniform' }).then(setKit, () => {});
      }
      const K = close && kitReady && nk[model] < MAXK ? kit[model] : null;
      const detail = K || (close && nw + 4 <= MAXW);
      let pitch = 0;
      let spin = 0;
      if (detail) {
        // follow the slope of the road between the axles
        const axle = K ? K.axle : spec.axle;
        const fx = Math.sin(t.h) * axle;
        const fz = Math.cos(t.h) * axle;
        pitch = Math.max(-0.3, Math.min(0.3, Math.atan2(world.height(x - fx, z - fz) - world.height(x + fx, z + fz), axle * 2)));
        spin = c.moving ? (tau * (van ? VAN.speed : c.road ? CAR.speed * 2 : CAR.speed)) / (K ? K.wheelR : spec.wheelR) : 0;
      }
      const tint = van ? tmpC.set(c.color) : taxi ? TAXI_C : CAR_C[c.color % CAR_C.length];
      if (K) {
        const body = kitBody.current[model];
        const wheel = kitWheel.current[model];
        const k = nk[model]++;
        put(body, k, X, y, Z, t.h, pitch, 0, 0, 0, 0, 1, 1, 1);
        body.setColorAt(k, K.tint ? tint : WHITE_C);
        if (K.trim) put(kitTrim.current[model], k, X, y, Z, t.h, pitch, 0, 0, 0, 0, 1, 1, 1);
        // the kit has one wheel, modelled for the left side: the right-hand ones are the same wheel turned round
        for (const w of K.wheels) {
          if (w.left) put(wheel, nkw[model]++, X, y, Z, t.h, pitch, w.x, K.wheelR, w.z, spin, 1, 1, 1);
          else put(wheel, nkw[model]++, X, y, Z, t.h + Math.PI, -pitch, -w.x, K.wheelR, -w.z, -spin, 1, 1, 1);
        }
      } else {
        // the simple stand-in: far away, or until the kit has loaded
        if (detail) for (const sx of [-1, 1]) for (const sz of [-1, 1]) put(wheels.current, nw++, X, y, Z, t.h, pitch, sx * spec.track, spec.wheelR, sz * spec.axle, spin, spec.wheelW, spec.wheelR, spec.wheelR);
        const body = van ? vanBody.current : carBody.current;
        const k = van ? nv++ : nc++;
        put(body, k, X, y, Z, t.h, pitch, 0, 0, 0, 0, 1, 1, 1);
        put(van ? vanTrim.current : carTrim.current, k, X, y, Z, t.h, pitch, 0, 0, 0, 0, 1, 1, 1);
        body.setColorAt(k, tint);
      }
      if (c.id === selectedId) sel = { x, y, z, r: van ? 4.2 : 3.4 };
      c.y = y;
      c.px = x;
      c.pz = z;
    }
    flush(carBody.current, nc);
    flush(carTrim.current, nc);
    flush(vanBody.current, nv);
    flush(vanTrim.current, nv);
    flush(wheels.current, nw);
    if (kitReady) for (const m of KITS) {
      flush(kitBody.current[m], nk[m]);
      if (kit[m].trim) flush(kitTrim.current[m], nk[m]);
      flush(kitWheel.current[m], nkw[m]);
    }

    // ---------------------------------------------------------------- boats
    let nb = 0;
    for (const b of near.boats) {
      if (nb >= MAXB) break;
      let h = b.heading;
      if (!b.moving) {
        // moored: lying in line with the pier, bow to the open water
        const hb = sim.plan(b.id.slice(5)).harbour;
        if (hb) h = Math.atan2(dx(hb.a.x, hb.b.x), hb.b.z - hb.a.z);
      }
      const t = track(b.id, h, 0, 0);
      const y = Math.sin(tau * 1.3 + nb) * 0.06;
      const pitch = Math.sin(tau * 0.9 + nb) * 0.022;
      const X = dx(o.x, b.x);
      const Z = b.z - o.z;
      put(boatHull.current, nb, X, y, Z, t.h, pitch, 0, 0, 0, 0, 1, 1, 1);
      put(boatTrim.current, nb, X, y, Z, t.h, pitch, 0, 0, 0, 0, 1, 1, 1);
      boatHull.current.setColorAt(nb, tmpC.set(b.color));
      if (b.id === selectedId) sel = { x: b.x, y: 0.1, z: b.z, r: 6.5 };
      b.y = 0.4;
      nb++;
    }
    flush(boatHull.current, nb);
    flush(boatTrim.current, nb);

    // ---------------------------------------------------------------- wildlife
    const count = { stag: 0, doe: 0, goat: 0, rabbit: 0, gull: 0, gullFly: 0 };
    const meshes = { stag: stag.current, doe: doe.current, goat: goat.current, rabbit: rabbit.current, gull: gull.current, gullFly: gullFly.current };
    let na = 0;
    for (const h of near.herds) {
      const sp = SPECIES[h.species];
      const y0 = Math.max(world.height(h.x, h.z), 0.3);
      h.y = y0;
      const flying = h.species === 'gull' && h.moving;
      for (let m = 0; m < h.size && na < MAXA; m++, na++) {
        const a = m * 2.4;
        const r = m ? (2 + (m % 3) * 1.6) * sp.space : 0;
        let x = h.x + Math.cos(a) * r;
        let z = h.z + Math.sin(a) * r;
        // on the move the herd faces where it is going; at rest each animal faces its own way
        let hd = h.moving ? h.heading + (((m * 37) % 7) - 3) * 0.07 : h.heading + m * 1.7;
        let y;
        let pitch = 0;
        let key = h.species;
        const sc = (h.species === 'rabbit' ? 1.35 : h.species === 'gull' ? 1.3 : 1) * (0.92 + ((m * 29) % 17) / 100);
        if (flying) {
          // the flock wheels over its ground
          const ang = a + tau * 0.42;
          const R = 7 + r * 1.8;
          x = h.x + Math.cos(ang) * R;
          z = h.z + Math.sin(ang) * R;
          hd = Math.atan2(-Math.sin(ang), Math.cos(ang));
          y = Math.max(world.height(x, z), 0) + 7 + Math.sin(tau * 1.1 + m) * 0.9;
          pitch = Math.sin(tau * 1.1 + m + 1.5) * 0.12;
          key = 'gullFly';
        } else {
          y = Math.max(world.height(x, z), h.species === 'gull' ? 0 : 0.3);
          if (h.species === 'deer') key = m % 3 === 0 ? 'stag' : 'doe';
        }
        const phase = tau * sp.cadence + m * 1.3;
        if (h.species === 'rabbit' && h.moving) {
          y += Math.abs(Math.sin(phase)) * 0.16;
          pitch = -Math.cos(phase) * 0.22;
        }
        const size = key === 'doe' ? sc * 0.9 : sc;
        const X = dx(o.x, x);
        const Z = z - o.z;
        const mesh = meshes[key];
        const k = count[key]++;
        put(mesh, k, X, y, Z, hd, pitch, 0, 0, 0, 0, size, size, size);
        mesh.setColorAt(k, tmpC.set(sp.tint).multiplyScalar(0.86 + ((m * 53) % 25) / 100));
        if (sp.legs.length && fine(x, z) && nl + 4 <= MAXL) {
          const swing = h.moving ? Math.sin(phase) * sp.stride : 0;
          tmpC.multiplyScalar(0.72);
          for (let q = 0; q < 4; q++) {
            put(limbs.current, nl, X, y, Z, hd, 0, sp.legs[q][0] * size, sp.hip * size, sp.legs[q][1] * size, (q === 0 || q === 3 ? 1 : -1) * swing, sp.thick * size, sp.hip * size, sp.thick * size);
            limbs.current.setColorAt(nl++, tmpC);
          }
        }
      }
      if (h.id === selectedId) sel = { x: h.x, y: y0, z: h.z, r: 7 };
    }
    for (const key of Object.keys(meshes)) flush(meshes[key], count[key]);
    flush(limbs.current, nl);

    ring.current.visible = !!sel;
    if (sel) {
      ring.current.position.set(dx(o.x, sel.x), sel.y + 0.25, sel.z - o.z);
      ring.current.scale.set(sel.r, 1, sel.r);
    }
    if (selRef) selRef.current = sel ? { id: selectedId, x: sel.x, y: sel.y, z: sel.z } : null;
  });

  const inst = (ref, geometry, material, max, cast = false) => <instancedMesh ref={ref} args={[geometry, material, max]} frustumCulled={false} castShadow={cast} count={0} />;
  return (
    <group>
      {inst(torso, GEO.box, plain, MAXP, true)}
      {inst(head, MODEL.head, painted, MAXP)}
      {inst(limbs, MODEL.limb, plain, MAXL)}
      {inst(carBody, MODEL.carBody, plain, MAXV, true)}
      {inst(carTrim, MODEL.carTrim, painted, MAXV)}
      {inst(vanBody, MODEL.vanBody, plain, MAXV, true)}
      {inst(vanTrim, MODEL.vanTrim, painted, MAXV)}
      {inst(wheels, MODEL.wheel, painted, MAXW)}
      {kit && KITS.map((m) => (
        <group key={m}>
          <instancedMesh ref={(r) => (kitBody.current[m] = r)} args={[kit[m].body, painted, MAXK]} frustumCulled={false} castShadow count={0} />
          {kit[m].trim && <instancedMesh ref={(r) => (kitTrim.current[m] = r)} args={[kit[m].trim, painted, MAXK]} frustumCulled={false} castShadow count={0} />}
          <instancedMesh ref={(r) => (kitWheel.current[m] = r)} args={[kit[m].wheel, painted, MAXK * 4]} frustumCulled={false} count={0} />
        </group>
      ))}
      {inst(boatHull, MODEL.boatHull, plain, MAXB, true)}
      {inst(boatTrim, MODEL.boatTrim, painted, MAXB)}
      {inst(stag, MODEL.stag, painted, MAXA, true)}
      {inst(doe, MODEL.doe, painted, MAXA, true)}
      {inst(goat, MODEL.goat, painted, MAXA, true)}
      {inst(rabbit, MODEL.rabbit, painted, MAXA, true)}
      {inst(gull, MODEL.gull, painted, MAXA, true)}
      {inst(gullFly, MODEL.gullFly, painted, MAXA, true)}
      <mesh ref={ring} geometry={GEO.ring} material={mat('#ffd23f', { emissive: '#ffd23f', emissiveIntensity: 0.9 })} visible={false} />
    </group>
  );
}
