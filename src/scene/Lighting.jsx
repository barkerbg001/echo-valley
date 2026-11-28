import { useRef, useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { NIGHT } from './assets.js';
import { timeOfDay } from '../engine/constants.js';

// Keyframes by hour of day.
const KEYS = [
  { h: 0, sky: '#18203c', amb: '#5d6cab', ambI: 1.0, sun: '#9fb2ff', sunI: 0.55, win: 1, lamp: 2.4, glow: 0.22 },
  { h: 5, sky: '#232a4d', amb: '#65739f', ambI: 1.0, sun: '#a9b6ff', sunI: 0.5, win: 0.9, lamp: 2.2, glow: 0.2 },
  { h: 6.3, sky: '#f0b48c', amb: '#e8c0a5', ambI: 1.1, sun: '#ffb07a', sunI: 1.1, win: 0.35, lamp: 0.6, glow: 0.08 },
  { h: 8.5, sky: '#b9dcef', amb: '#f2ead8', ambI: 1.35, sun: '#fff1da', sunI: 2.3, win: 0, lamp: 0.1, glow: 0 },
  { h: 16.5, sky: '#b4d8ee', amb: '#f2e8d4', ambI: 1.35, sun: '#ffefd2', sunI: 2.2, win: 0, lamp: 0.1, glow: 0 },
  { h: 18.6, sky: '#efa26f', amb: '#e4b296', ambI: 1.05, sun: '#ff9a5c', sunI: 1.2, win: 0.45, lamp: 1.0, glow: 0.15 },
  { h: 19.8, sky: '#4a4573', amb: '#7a7ab0', ambI: 1.0, sun: '#b2a8ff', sunI: 0.55, win: 0.95, lamp: 2.3, glow: 0.22 },
  { h: 24, sky: '#18203c', amb: '#5d6cab', ambI: 1.0, sun: '#9fb2ff', sunI: 0.55, win: 1, lamp: 2.4, glow: 0.22 },
];
const keyCols = KEYS.map((k) => ({ sky: new THREE.Color(k.sky), amb: new THREE.Color(k.amb), sun: new THREE.Color(k.sun) }));

export function sampleLight(hour) {
  let i = 0;
  while (i < KEYS.length - 2 && KEYS[i + 1].h <= hour) i++;
  const a = KEYS[i];
  const b = KEYS[i + 1];
  const f = (hour - a.h) / (b.h - a.h);
  const s = f * f * (3 - 2 * f);
  const lerp = (x, y) => x + (y - x) * s;
  return {
    sky: keyCols[i].sky.clone().lerp(keyCols[i + 1].sky, s),
    amb: keyCols[i].amb.clone().lerp(keyCols[i + 1].amb, s),
    sun: keyCols[i].sun.clone().lerp(keyCols[i + 1].sun, s),
    ambI: lerp(a.ambI, b.ambI),
    sunI: lerp(a.sunI, b.sunI),
    win: lerp(a.win, b.win),
    lamp: lerp(a.lamp, b.lamp),
    glow: lerp(a.glow, b.glow),
  };
}

const GREY = new THREE.Color('#8e979e');
const STORM = new THREE.Color('#4f565e');

export function Lighting({ simRef, span, shadows = true, shadowMap = 2048 }) {
  const sun = useRef();
  const hemi = useRef();
  const { scene, controls, camera } = useThree();
  const flash = useRef(0);
  const bg = useMemo(() => new THREE.Color('#b9dcef'), []);
  const target = useMemo(() => new THREE.Object3D(), []);
  const ext = Math.min(240, Math.max(span.w, span.d) * 0.62 + 10);

  useFrame((_, dt) => {
    const sim = simRef.current;
    if (!sim) return;
    const hour = timeOfDay(sim.t + sim.acc) / 3600;
    const L = sampleLight(hour);
    // Local weather at the camera target dims the sun and greys the sky.
    const tgt = controls?.target;
    let wv = 0;
    let storm = false;
    if (sim.weather && tgt) {
      const w = sim.weather.at(tgt.x, tgt.z, sim.t);
      wv = w.value;
      storm = w.state === 'storm';
    }
    const k = Math.min(1, wv * 1.1);
    L.sky.lerp(storm ? STORM : GREY, k * 0.75);
    L.sunI *= 1 - k * 0.7;
    L.ambI *= 1 - k * 0.25;
    if (storm) {
      flash.current = Math.max(0, flash.current - dt * 4);
      if (Math.random() < dt * 0.25) flash.current = 1; // lightning (visual only)
      L.ambI += flash.current * 1.6;
    }
    if (scene.fog && sim.region) {
      const dist = camera.position.distanceTo(tgt ?? camera.position);
      scene.fog.near = Math.max(150, dist * 0.9) * (1 - k * 0.5);
      scene.fog.far = (Math.max(1400, dist * 2.6) + 800) * (1 - k * 0.55);
    }
    bg.copy(L.sky);
    scene.background = bg;
    if (scene.fog) scene.fog.color.copy(L.sky);
    if (hemi.current) {
      hemi.current.color.copy(L.amb);
      hemi.current.intensity = L.ambI;
    }
    if (sun.current) {
      // Sun sweeps east→west between 06:00 and 19:00; moon stays high and soft at night.
      const day = hour >= 6 && hour <= 19.3;
      const ang = day ? ((hour - 6) / 13.3) * Math.PI : Math.PI * 0.35;
      const R = 160;
      const cx = sim.region && tgt ? tgt.x : 0;
      const cz = sim.region && tgt ? tgt.z : 0;
      const cy = sim.region && tgt ? tgt.y : 0;
      sun.current.position.set(cx + Math.cos(ang) * R * 2, cy + Math.max(25, Math.sin(ang) * R * 0.95) * 2, cz + (day ? -70 : 90) * 2);
      target.position.set(cx, cy, cz);
      target.updateMatrixWorld();
      sun.current.color.copy(L.sun);
      sun.current.intensity = L.sunI;
    }
    NIGHT.window.emissiveIntensity = L.win * 0.9;
    NIGHT.shopGlass.emissiveIntensity = L.win * 0.8;
    NIGHT.lamp.emissiveIntensity = L.lamp;
    NIGHT.glow.opacity = L.glow;
  });

  return (
    <>
      <hemisphereLight ref={hemi} args={['#f2ead8', '#7d8f6a', 1]} />
      <primitive object={target} position={[0, 0, 0]} />
      <directionalLight
        ref={sun}
        castShadow={shadows}
        target={target}
        shadow-mapSize={[shadowMap, shadowMap]}
        shadow-bias={-0.0004}
        shadow-normalBias={0.04}
        shadow-camera-left={-ext}
        shadow-camera-right={ext}
        shadow-camera-top={ext}
        shadow-camera-bottom={-ext}
        shadow-camera-near={1}
        shadow-camera-far={1200}
      />
    </>
  );
}
