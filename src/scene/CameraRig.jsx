import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { vehiclePose } from './region/RegionDynamic.jsx';

const tmp = new THREE.Vector3();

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
 * Orbit / pan / zoom with mouse and touch, from the regional overview down to street level.
 * Following moves both target and camera so the player can still orbit and zoom.
 */
export function CameraRig({ simRef, span, follow, apiRef, ground }) {
  const controls = useRef();
  const { camera, size } = useThree();
  const anim = useRef(null);

  useEffect(() => {
    const v = homeView(span, size.width / size.height);
    camera.position.copy(v.position);
    if (controls.current) {
      controls.current.target.copy(v.target);
      controls.current.update();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [span.w, span.d]);

  useEffect(() => {
    apiRef.current = {
      reset: () => {
        const v = homeView(span, size.width / size.height);
        anim.current = { pos: v.position, target: v.target, t: 0 };
      },
      focus: (x, z, zoom = 55, y = null) => {
        const gy = y ?? (ground ? ground.h(x, z) : 0);
        const target = new THREE.Vector3(x, gy, z);
        const dir = camera.position.clone().sub(controls.current.target).normalize();
        // keep a readable angle when flying in from far away
        if (dir.y < 0.35) dir.y = 0.35;
        dir.normalize();
        anim.current = { pos: target.clone().add(dir.multiplyScalar(zoom)), target, t: 0 };
      },
      project: (x, y, z) => {
        tmp.set(x, y, z).project(camera);
        return { x: ((tmp.x + 1) / 2) * size.width, y: ((1 - tmp.y) / 2) * size.height, visible: tmp.z < 1 && Math.abs(tmp.x) <= 1 && Math.abs(tmp.y) <= 1 };
      },
      target: () => (controls.current ? { x: controls.current.target.x, y: controls.current.target.y, z: controls.current.target.z } : null),
      distance: () => (controls.current ? camera.position.distanceTo(controls.current.target) : 0),
    };
  }, [camera, size, span, apiRef, ground]);

  // When a follow starts, zoom in toward the subject.
  const followKey = follow ? `${follow.type}:${follow.id}` : null;
  useEffect(() => {
    if (!follow) return;
    const p = followPosition(simRef.current, follow, ground);
    if (p) apiRef.current?.focus(p.x, p.z, follow.type === 'vehicle' ? 70 : 45, p.y);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [followKey]);

  useFrame((_, dt) => {
    const c = controls.current;
    if (!c) return;
    if (anim.current) {
      const a = anim.current;
      a.t = Math.min(1, a.t + dt * 1.6);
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
  });

  return (
    <OrbitControls
      ref={controls}
      makeDefault
      enableDamping
      dampingFactor={0.12}
      minDistance={8}
      maxDistance={2600}
      maxPolarAngle={Math.PI * 0.47}
      minPolarAngle={0.12}
      screenSpacePanning={false}
      zoomToCursor
      panSpeed={1.2}
    />
  );
}
