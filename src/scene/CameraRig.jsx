import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { vehiclePose } from './region/RegionDynamic.jsx';
import { buildStreetNav, nearestNavNode, pickEdge } from '../engine/streetnav.js';

const tmp = new THREE.Vector3();
const EYE = 2.3; // street-level eye height in metres
const STREET_SPEED = 13; // m/s — a brisk glide along the street

export function homeView(span, aspect) {
  const size = Math.max(span.w / Math.max(aspect, 0.6), span.d);
  const dist = size * (aspect < 1 ? 1.15 : 0.82) + 40;
  return {
    position: new THREE.Vector3(dist * 0.28, dist * 0.72, dist * 0.6),
    target: new THREE.Vector3(0, 0, aspect < 1 ? 30 : 0),
  };
}

/** World position of whatever is being followed (resident, vehicle or animal group). */
export function followPosition(sim, follow, ground) {
  if (!sim || !follow) return null;
  const a = sim.alpha;
  if (follow.type === 'resident') {
    const r = sim.byId[follow.id];
    if (!r) return null;
    if (r.inVehicle && sim.vehicleById[r.inVehicle]) return followPosition(sim, { type: 'vehicle', id: r.inVehicle }, ground);
    const x = r.px + (r.x - r.px) * a;
    const z = r.pz + (r.z - r.pz) * a;
    return { x, y: ground ? ground.h(x, z) : 0, z };
  }
  if (follow.type === 'vehicle') {
    const v = sim.vehicleById[follow.id];
    if (!v) return null;
    const p = vehiclePose(sim, v, ground, a);
    return { x: p.x, y: p.y, z: p.z };
  }
  if (follow.type === 'animal') {
    const g = sim.animals.find((x) => x.id === follow.id);
    if (!g) return null;
    const x = g.px + (g.x - g.px) * a;
    const z = g.pz + (g.z - g.pz) * a;
    return { x, y: ground.h(x, z), z };
  }
  return null;
}

/**
 * Camera for a region: orbit / pan / tilt / zoom-to-cursor with mouse, touch and keyboard, from the
 * regional overview down to rooftops; a street-level mode that travels along real streets and paths;
 * and follow mode. Fly-to animations are interruptible (any drag, wheel or key cancels them) and are
 * replaced by instant cuts when reduced motion is on.
 */
export function CameraRig({
  simRef, world, span, follow, apiRef, ground, sensitivity = 1, reducedMotion = false, street = false, initialView = null, maxDistance = 2600,
  onUserInput, onZoomOutLimit, onStreetExit, bearingRef, streetInfoRef, enabled = true, brushLock = false,
}) {
  const controls = useRef();
  const { camera, size, gl } = useThree();
  const anim = useRef(null);
  const keys = useRef(new Set());
  const st = useRef(null); // street state
  const nav = useMemo(() => ({ current: null, world: null }), []);
  const rm = useRef(reducedMotion);
  rm.current = reducedMotion;
  const cb = useRef({});
  cb.current = { onUserInput, onZoomOutLimit, onStreetExit };

  const flyTo = (pos, target, speed = 1.6) => {
    if (rm.current) {
      camera.position.copy(pos);
      controls.current?.target.copy(target);
      controls.current?.update();
      anim.current = null;
    } else anim.current = { pos, target, t: 0, speed };
  };

  useEffect(() => {
    const c = controls.current;
    const home = homeView(span, size.width / size.height);
    if (initialView?.position && initialView?.target) {
      camera.position.fromArray(initialView.position);
      c?.target.fromArray(initialView.target);
    } else if (initialView === 'descend' && !rm.current) {
      // arriving from orbit: start high and straight above, north up, then settle into the overview
      camera.position.set(0, Math.min(maxDistance, 2500), 1);
      c?.target.set(0, 0, 0);
      anim.current = { pos: home.position, target: home.target, t: 0, speed: 0.9 };
    } else {
      camera.position.copy(home.position);
      c?.target.copy(home.target);
    }
    c?.update();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [span.w, span.d]);

  useEffect(() => {
    const c = () => controls.current;
    const orbitBy = (dAz, dPolar) => {
      if (!c()) return;
      const off = camera.position.clone().sub(c().target);
      const sph = new THREE.Spherical().setFromVector3(off);
      sph.theta += dAz;
      sph.phi = Math.max(0.12, Math.min(Math.PI * 0.47, sph.phi + dPolar));
      const pos = c().target.clone().add(new THREE.Vector3().setFromSpherical(sph));
      anim.current = null;
      if (rm.current) camera.position.copy(pos);
      else anim.current = { pos, target: c().target.clone(), t: 0, speed: 3 };
    };
    apiRef.current = {
      reset: () => {
        if (!c()) return;
        const v = homeView(span, size.width / size.height);
        flyTo(v.position, v.target);
      },
      focus: (x, z, zoom = 55, y = null) => {
        if (!c()) return;
        const gy = y ?? (ground ? ground.h(x, z) : 0);
        const target = new THREE.Vector3(x, gy, z);
        const dir = camera.position.clone().sub(c().target).normalize();
        if (dir.y < 0.35) dir.y = 0.35; // keep a readable angle when flying in from far away
        dir.normalize();
        flyTo(target.clone().add(dir.multiplyScalar(zoom)), target);
      },
      project: (x, y, z) => {
        tmp.set(x, y, z).project(camera);
        // page coordinates: the canvas no longer always starts at the window's corner
        const r = gl.domElement.getBoundingClientRect();
        return { x: r.left + ((tmp.x + 1) / 2) * r.width, y: r.top + ((1 - tmp.y) / 2) * r.height, visible: tmp.z < 1 && Math.abs(tmp.x) <= 1 && Math.abs(tmp.y) <= 1 };
      },
      target: () => (c() ? { x: c().target.x, y: c().target.y, z: c().target.z } : null),
      distance: () => (c() ? camera.position.distanceTo(c().target) : 0),
      getView: () => (!c() ? null : { position: camera.position.toArray().map((v) => Math.round(v * 10) / 10), target: c().target.toArray().map((v) => Math.round(v * 10) / 10) }),
      setView: (v, { instant = false } = {}) => {
        if (!c()) return;
        const pos = new THREE.Vector3().fromArray(v.position);
        const target = new THREE.Vector3().fromArray(v.target);
        if (instant) {
          camera.position.copy(pos);
          c().target.copy(target);
          anim.current = null;
        } else flyTo(pos, target, 1.1);
      },
      settled: () => !anim.current,
      north: () => c() && orbitBy(-new THREE.Spherical().setFromVector3(camera.position.clone().sub(c().target)).theta, 0),
      rotate: (deg) => orbitBy((deg * Math.PI) / 180, 0),
      tilt: (deg) => orbitBy(0, (deg * Math.PI) / 180),
      zoom: (factor) => {
        if (!c()) return;
        const off = camera.position.clone().sub(c().target);
        const len = Math.max(8, Math.min(maxDistance, off.length() * factor));
        flyTo(c().target.clone().add(off.setLength(len)), c().target.clone(), 3);
      },
      pan: (dx, dz) => {
        if (!c()) return;
        // dx/dz in screen terms: right / forward, scaled by distance
        const d = camera.position.distanceTo(c().target) * 0.25;
        const fwd = new THREE.Vector3().subVectors(c().target, camera.position).setY(0).normalize();
        const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
        const delta = fwd.multiplyScalar(dz * d).add(right.multiplyScalar(dx * d));
        anim.current = null;
        c().target.add(delta);
        camera.position.add(delta);
      },
      cancel: () => {
        anim.current = null;
      },
      street: {
        move: (dir) => {
          if (st.current) st.current.cmd = { dir, until: performance.now() + 900 };
        },
        turn: (deg) => {
          if (st.current) st.current.yaw += (deg * Math.PI) / 180;
        },
        state: () => (st.current ? { x: st.current.x, z: st.current.z, yaw: st.current.yaw, street: st.current.name } : null),
        nav: () => nav.current,
      },
    };
  }, [camera, size, span, apiRef, ground, maxDistance]); // eslint-disable-line react-hooks/exhaustive-deps

  // When a follow starts, zoom in toward the subject.
  const followKey = follow ? `${follow.type}:${follow.id}` : null;
  useEffect(() => {
    if (!follow) return;
    const p = followPosition(simRef.current, follow, ground);
    if (p) apiRef.current?.focus(p.x, p.z, follow.type === 'vehicle' ? 70 : 45, p.y);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [followKey]);

  // Street mode on/off
  useEffect(() => {
    const c = controls.current;
    if (!street || !c) {
      if (st.current && c) {
        // step back out to a rooftop view of where we were standing
        const s = st.current;
        const target = new THREE.Vector3(s.x, ground.h(s.x, s.z), s.z);
        const back = new THREE.Vector3(-Math.sin(s.yaw), 0, -Math.cos(s.yaw)).multiplyScalar(70).setY(60);
        c.target.copy(target);
        camera.position.copy(target).add(back);
        camera.fov = 40;
        camera.updateProjectionMatrix();
        st.current = null;
      }
      return undefined;
    }
    if (nav.world !== world) {
      nav.current = buildStreetNav(world);
      nav.world = world;
    }
    const start = nearestNavNode(nav.current, c.target.x, c.target.z);
    if (!start) {
      cb.current.onStreetExit?.('There are no streets or paths here to walk on');
      return undefined;
    }
    const n = nav.current.nodes[start];
    const look = new THREE.Vector3().subVectors(c.target, camera.position);
    st.current = { a: start, b: null, s: 0, x: n.x, z: n.z, yaw: Math.atan2(look.x, look.z), pitch: -0.05, drag: null, cmd: null, name: nav.current.adj[start][0]?.name ?? '' };
    anim.current = null;
    camera.fov = 62;
    camera.updateProjectionMatrix();
    const el = gl.domElement;
    const down = (e) => {
      st.current.drag = { x: e.clientX, y: e.clientY, id: e.pointerId };
    };
    const move = (e) => {
      const s = st.current;
      if (!s?.drag || s.drag.id !== e.pointerId) return;
      s.yaw -= (e.clientX - s.drag.x) * 0.005 * sensitivity;
      s.pitch = Math.max(-1.1, Math.min(1.1, s.pitch - (e.clientY - s.drag.y) * 0.004 * sensitivity));
      s.drag.x = e.clientX;
      s.drag.y = e.clientY;
    };
    const up = () => {
      if (st.current) st.current.drag = null;
    };
    el.addEventListener('pointerdown', down);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      el.removeEventListener('pointerdown', down);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [street, world]);

  // Keyboard + wheel
  useEffect(() => {
    const typing = (e) => e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement;
    const NAV = ['w', 'a', 's', 'd', 'q', 'e', 'r', 'f', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', '=', '+', '-', '_'];
    const kd = (e) => {
      if (typing(e) || e.metaKey || e.ctrlKey || e.altKey || !enabled) return;
      const k = e.key.toLowerCase();
      if (NAV.includes(k)) {
        keys.current.add(k);
        anim.current = null;
        cb.current.onUserInput?.();
        if (k.startsWith('arrow')) e.preventDefault();
      } else if (k === 'n') apiRef.current?.north();
      else if (k === 'h' && !st.current) apiRef.current?.reset();
    };
    const ku = (e) => keys.current.delete(e.key.toLowerCase());
    const blur = () => keys.current.clear();
    let outs = 0;
    let lastOut = 0;
    const wheel = (e) => {
      const c = controls.current;
      if (!c || st.current) return;
      anim.current = null;
      cb.current.onUserInput?.();
      // keep zooming out at the ceiling → hand over to orbit
      if (e.deltaY > 0 && camera.position.distanceTo(c.target) > maxDistance * 0.96) {
        const now = performance.now();
        outs = now - lastOut < 900 ? outs + 1 : 1;
        lastOut = now;
        if (outs >= 3) {
          outs = 0;
          cb.current.onZoomOutLimit?.();
        }
      } else outs = 0;
    };
    window.addEventListener('keydown', kd);
    window.addEventListener('keyup', ku);
    window.addEventListener('blur', blur);
    gl.domElement.addEventListener('wheel', wheel, { passive: true });
    return () => {
      window.removeEventListener('keydown', kd);
      window.removeEventListener('keyup', ku);
      window.removeEventListener('blur', blur);
      gl.domElement.removeEventListener('wheel', wheel);
    };
  }, [gl, camera, apiRef, maxDistance, enabled]);

  useFrame((_, rawDt) => {
    const c = controls.current;
    if (!c) return;
    const dt = Math.min(rawDt, 0.1);
    const K = keys.current;
    const s = st.current;
    if (s) {
      // ---- street level: glide along the network, look around freely
      const N = nav.current;
      const cmd = s.cmd && performance.now() < s.cmd.until ? s.cmd.dir : 0;
      const fwd = (K.has('w') || K.has('arrowup') ? 1 : 0) - (K.has('s') || K.has('arrowdown') ? 1 : 0) + cmd;
      const turn = (K.has('a') || K.has('arrowleft') || K.has('q') ? 1 : 0) - (K.has('d') || K.has('arrowright') || K.has('e') ? 1 : 0);
      s.yaw += turn * dt * 1.9;
      let step = Math.sign(fwd) * STREET_SPEED * dt;
      let guard = 0;
      while (Math.abs(step) > 1e-4 && guard++ < 8) {
        if (!s.b) {
          const want = step > 0 ? s.yaw : s.yaw + Math.PI;
          const e = pickEdge(N, s.a, want, s.from);
          if (!e) break;
          s.b = e.to;
          s.len = e.len;
          s.s = 0;
          s.name = e.name ?? s.name;
          s.back = step < 0; // travelling a→b while facing away from b
        }
        const dir = s.back ? -1 : 1;
        const want = s.s + step * dir;
        if (want >= s.len) {
          step -= (s.len - s.s) * dir;
          s.from = s.a;
          s.a = s.b;
          s.b = null;
        } else if (want <= 0) {
          step -= -s.s * dir;
          s.b = null;
          s.from = null;
        } else {
          s.s = want;
          step = 0;
        }
      }
      const A = N.nodes[s.a];
      if (s.b) {
        const B = N.nodes[s.b];
        const f = s.s / s.len;
        s.x = A.x + (B.x - A.x) * f;
        s.z = A.z + (B.z - A.z) * f;
        // ease the view along the street while moving forward and not dragging
        if (fwd > 0 && !s.drag && !s.back) {
          const along = Math.atan2(B.x - A.x, B.z - A.z);
          let d = along - s.yaw;
          while (d > Math.PI) d -= Math.PI * 2;
          while (d < -Math.PI) d += Math.PI * 2;
          s.yaw += d * Math.min(1, dt * 2.2);
        }
      } else {
        s.x = A.x;
        s.z = A.z;
      }
      const y = ground.road(s.x, s.z) + EYE;
      camera.position.set(s.x, y, s.z);
      const cp = Math.cos(s.pitch);
      tmp.set(s.x + Math.sin(s.yaw) * cp * 10, y + Math.sin(s.pitch) * 10, s.z + Math.cos(s.yaw) * cp * 10);
      camera.lookAt(tmp);
      c.target.copy(tmp);
      if (camera.near !== 0.4) {
        camera.near = 0.4;
        camera.far = 5000;
        camera.updateProjectionMatrix();
      }
      if (bearingRef) bearingRef.current = ((s.yaw * 180) / Math.PI + 180 + 3600) % 360;
      if (streetInfoRef) streetInfoRef.current = { x: s.x, z: s.z, name: s.name, moving: fwd !== 0 };
      return;
    }
    // ---- orbit camera
    if (K.size) {
      const sp = dt * 1.6;
      const px = (K.has('d') || K.has('arrowright') ? 1 : 0) - (K.has('a') || K.has('arrowleft') ? 1 : 0);
      const pz = (K.has('w') || K.has('arrowup') ? 1 : 0) - (K.has('s') || K.has('arrowdown') ? 1 : 0);
      if (px || pz) apiRef.current.pan(px * sp * 2.2, pz * sp * 2.2);
      const rot = (K.has('q') ? 1 : 0) - (K.has('e') ? 1 : 0);
      const tilt = (K.has('f') ? 1 : 0) - (K.has('r') ? 1 : 0);
      const zoom = (K.has('-') || K.has('_') ? 1 : 0) - (K.has('=') || K.has('+') ? 1 : 0);
      if (rot || tilt || zoom) {
        const off = camera.position.clone().sub(c.target);
        const sph = new THREE.Spherical().setFromVector3(off);
        sph.theta += rot * sp;
        sph.phi = Math.max(0.12, Math.min(Math.PI * 0.47, sph.phi + tilt * sp * 0.7));
        sph.radius = Math.max(8, Math.min(maxDistance, sph.radius * (1 + zoom * sp)));
        camera.position.copy(c.target).add(off.setFromSpherical(sph));
      }
    }
    if (anim.current) {
      const a = anim.current;
      a.t = Math.min(1, a.t + dt * (a.speed ?? 1.6));
      const k = 1 - Math.pow(1 - a.t, 3);
      camera.position.lerp(a.pos, k * 0.3 + 0.04);
      c.target.lerp(a.target, k * 0.3 + 0.04);
      if (a.t >= 1 && camera.position.distanceTo(a.pos) < 0.5) anim.current = null;
    }
    if (follow) {
      const p = followPosition(simRef.current, follow, ground);
      if (p) {
        tmp.set(p.x, p.y, p.z);
        const delta = tmp.clone().sub(c.target).multiplyScalar(anim.current ? 0.15 : 0.25);
        c.target.add(delta);
        camera.position.add(delta);
        if (anim.current) anim.current.target.add(delta);
      }
    }
    // Depth precision: scale the near plane with distance (cheaper than a logarithmic depth buffer).
    const dist = camera.position.distanceTo(c.target);
    const near = Math.min(40, Math.max(1, dist * 0.025));
    if (Math.abs(near - camera.near) / camera.near > 0.1) {
      camera.near = near;
      camera.far = Math.max(4000, dist * 8);
      camera.updateProjectionMatrix();
    }
    // never let the camera dip below the terrain
    if (ground) {
      const gy = ground.h(camera.position.x, camera.position.z) + 2;
      if (camera.position.y < gy) camera.position.y = gy;
    }
    c.update();
    if (bearingRef) bearingRef.current = ((-c.getAzimuthalAngle() * 180) / Math.PI + 360) % 360;
  });

  return (
    <OrbitControls
      ref={controls}
      makeDefault
      enabled={enabled && !street}
      enableDamping
      dampingFactor={0.12}
      minDistance={8}
      maxDistance={maxDistance}
      maxPolarAngle={Math.PI * 0.47}
      minPolarAngle={0.12}
      screenSpacePanning={false}
      zoomToCursor
      panSpeed={1.2 * sensitivity}
      rotateSpeed={sensitivity}
      zoomSpeed={sensitivity}
      mouseButtons={brushLock ? { LEFT: -1, MIDDLE: THREE.MOUSE.ROTATE, RIGHT: THREE.MOUSE.PAN } : { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN }}
      touches={brushLock ? { ONE: -1, TWO: THREE.TOUCH.DOLLY_PAN } : { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN }}
      onStart={() => {
        anim.current = null;
        cb.current.onUserInput?.();
      }}
    />
  );
}
