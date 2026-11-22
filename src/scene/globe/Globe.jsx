// The planet from orbit: procedural land and ocean, day and night from the world clock, a thin
// atmosphere, optional cloud deck and graticule, region markers and placemarks.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls, Html, Line } from '@react-three/drei';
import * as THREE from 'three';
import { latLonToVec, vecToLatLon, subSolarPoint, PLANET_RADIUS, REGION_SIZE } from '../../engine/geo.js';
import { noise3 } from '../../engine/planet.js';
import { paintPlanet } from './planetTexture.js';
import { QUALITY } from '../../persistence/settings.js';

const V = (o) => new THREE.Vector3(o.x, o.y, o.z);
const MAX_LIGHTS = 8;

const globeVert = `
varying vec2 vUv; varying vec3 vN;
void main() { vUv = uv; vN = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const globeFrag = `
uniform sampler2D map; uniform vec3 sunDir; uniform vec3 lights[${MAX_LIGHTS}]; uniform int lightCount; uniform float ready;
varying vec2 vUv; varying vec3 vN;
void main() {
  vec3 n = normalize(vN);
  float d = dot(n, sunDir);
  float day = smoothstep(-0.14, 0.22, d);
  vec3 base = mix(vec3(0.16, 0.32, 0.46), texture2D(map, vUv).rgb, ready);
  vec3 night = base * 0.085 + vec3(0.012, 0.02, 0.045);
  for (int i = 0; i < ${MAX_LIGHTS}; i++) {
    if (i >= lightCount) break;
    float a = acos(clamp(dot(n, lights[i]), -1.0, 1.0));
    night += vec3(1.0, 0.74, 0.36) * smoothstep(0.03, 0.0, a) * 0.95;
  }
  vec3 lit = base * (0.5 + 0.62 * max(d, 0.0));
  vec3 col = mix(night, lit, day);
  col += vec3(0.32, 0.13, 0.03) * smoothstep(0.24, 0.0, abs(d)) * day * 0.35; // warm terminator
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;
const atmoVert = `
varying vec3 vN; varying vec3 vView;
void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vView = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`;
const atmoFrag = `
varying vec3 vN; varying vec3 vView;
void main() { float f = pow(1.0 - abs(dot(vN, vView)), 2.4); gl_FragColor = vec4(vec3(0.42, 0.68, 1.0) * f, f * 0.85); }`;

function Planet({ planet, quality, clockRef, clouds }) {
  const q = QUALITY[quality] ?? QUALITY.medium;
  const canvas = useMemo(() => document.createElement('canvas'), []);
  const tex = useMemo(() => {
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  }, [canvas]);
  const uniforms = useMemo(() => ({
    map: { value: tex }, sunDir: { value: new THREE.Vector3(1, 0, 0) }, ready: { value: 0 },
    lights: { value: Array.from({ length: MAX_LIGHTS }, () => new THREE.Vector3(0, 1, 0)) }, lightCount: { value: 0 },
  }), [tex]);
  useEffect(() => {
    const ctl = new AbortController();
    uniforms.ready.value = 0;
    planet.regions.slice(0, MAX_LIGHTS).forEach((r, k) => uniforms.lights.value[k].copy(V(r.vec)));
    uniforms.lightCount.value = Math.min(MAX_LIGHTS, planet.regions.length);
    // a quick coarse pass first so the globe is never blank, then the full-resolution pass
    (async () => {
      const paint = planet.paint ?? ((c, w, o) => paintPlanet(planet, c, w, o)); // continuous worlds bring their own painter
      await paint(canvas, 256, { signal: ctl.signal });
      if (ctl.signal.aborted) return;
      tex.needsUpdate = true;
      uniforms.ready.value = 1;
      const full = document.createElement('canvas');
      if (await paint(full, q.globeTex, { signal: ctl.signal })) {
        canvas.width = full.width;
        canvas.height = full.height;
        canvas.getContext('2d').drawImage(full, 0, 0);
        tex.dispose();
        tex.needsUpdate = true;
      }
    })();
    return () => ctl.abort();
  }, [planet, q.globeTex, canvas, tex, uniforms]);
  const cloudTex = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 256;
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(512, 256);
    for (let y = 0; y < 256; y++) for (let x = 0; x < 512; x++) {
      const phi = (x / 512) * Math.PI * 2;
      const th = (y / 256) * Math.PI;
      const d = { x: -Math.cos(phi) * Math.sin(th), y: Math.cos(th), z: Math.sin(phi) * Math.sin(th) };
      let n = 0;
      let amp = 1;
      let f = 2.2;
      for (let o = 0; o < 4; o++) {
        n += amp * noise3(planet.hash + 500 + o, d.x * f, d.y * f * 1.8, d.z * f);
        amp *= 0.5;
        f *= 2.1;
      }
      const a = Math.max(0, Math.min(1, (n / 1.875 - 0.52) * 4.2));
      img.data.set([255, 255, 255, a * 215], (y * 512 + x) * 4);
    }
    ctx.putImageData(img, 0, 0);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }, [planet]);
  const cloudRef = useRef();
  useFrame((_, dt) => {
    const s = subSolarPoint(clockRef.current ?? 0);
    uniforms.sunDir.value.copy(V(latLonToVec(s.lat + 9, s.lon)));
    if (cloudRef.current) cloudRef.current.rotation.y += dt * 0.004;
  });
  return (
    <group>
      <mesh name="globe">
        <sphereGeometry args={[1, 96, 64]} />
        <shaderMaterial vertexShader={globeVert} fragmentShader={globeFrag} uniforms={uniforms} />
      </mesh>
      {clouds && q.clouds && (
        <mesh ref={cloudRef} scale={1.012}>
          <sphereGeometry args={[1, 48, 32]} />
          <meshBasicMaterial map={cloudTex} transparent depthWrite={false} opacity={0.75} />
        </mesh>
      )}
      <mesh scale={1.075}>
        <sphereGeometry args={[1, 48, 32]} />
        <shaderMaterial vertexShader={atmoVert} fragmentShader={atmoFrag} transparent side={THREE.BackSide} blending={THREE.AdditiveBlending} depthWrite={false} />
      </mesh>
    </group>
  );
}

function Stars() {
  const geo = useMemo(() => {
    const pos = new Float32Array(900 * 3);
    for (let k = 0; k < 900; k++) {
      const y = 1 - (k / 899) * 2;
      const r = Math.sqrt(1 - y * y);
      const a = k * 2.39996;
      pos.set([Math.cos(a) * r * 60, y * 60, Math.sin(a) * r * 60], k * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    return g;
  }, []);
  return <points geometry={geo}><pointsMaterial color="#dfe8ff" size={0.14} sizeAttenuation /></points>;
}

function Graticule() {
  const lines = useMemo(() => {
    const out = [];
    for (let lat = -60; lat <= 60; lat += 30) out.push(Array.from({ length: 73 }, (_, k) => V(latLonToVec(lat, k * 5 - 180)).multiplyScalar(1.002)));
    for (let lon = -180; lon < 180; lon += 30) out.push(Array.from({ length: 37 }, (_, k) => V(latLonToVec(k * 5 - 90, lon)).multiplyScalar(1.002)));
    return out;
  }, []);
  return <group>{lines.map((pts, k) => <Line key={k} points={pts} color={k === 2 ? '#ffe08a' : '#ffffff'} lineWidth={1} transparent opacity={k === 2 ? 0.55 : 0.22} />)}</group>;
}

/** Top-down picture of a region laid on the surface at true scale. */
function RegionPatch({ region, image }) {
  const tex = useMemo(() => {
    if (!image) return null;
    const t = new THREE.CanvasTexture(image);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }, [image]);
  const quat = useMemo(() => {
    const up = V(region.vec);
    const east = new THREE.Vector3(0, 1, 0).cross(up).normalize();
    const north = up.clone().cross(east);
    return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(east, north, up));
  }, [region]);
  const s = REGION_SIZE / PLANET_RADIUS;
  if (!tex) return null;
  return (
    <mesh position={V(region.vec).multiplyScalar(1.0008)} quaternion={quat}>
      <planeGeometry args={[s, s]} />
      <meshBasicMaterial map={tex} />
    </mesh>
  );
}

function Marker({ at, children, front = false }) {
  const ref = useRef();
  const { camera } = useThree();
  const pos = useMemo(() => V(latLonToVec(at.lat, at.lon)).multiplyScalar(1.004), [at.lat, at.lon]);
  useFrame(() => {
    if (!ref.current) return;
    // hide markers on the far side of the planet
    const facing = pos.clone().normalize().dot(camera.position.clone().normalize());
    const horizon = 1 / camera.position.length();
    ref.current.style.display = facing > horizon + 0.02 ? '' : 'none';
    // placemark names only appear once you are close; from far away they are small pins
    ref.current.classList.toggle('near', camera.position.length() < 1.3);
  });
  return (
    <Html position={pos} center zIndexRange={front ? [40, 30] : [20, 5]}>
      <div ref={ref}>{children}</div>
    </Html>
  );
}

function GlobeRig({ apiRef, sensitivity, reducedMotion, autoRotate, interactive, initial, regions, onEnterRegion, onUserInput, onPick, statsRef, onDescend, descendAlt = 0, minAlt = 1.06 }) {
  const controls = useRef();
  const { camera, gl, size } = useThree();
  const anim = useRef(null);
  const cb = useRef({});
  cb.current = { onEnterRegion, onUserInput, onPick, onDescend };
  const rm = useRef(reducedMotion);
  rm.current = reducedMotion;

  const place = (lat, lon, alt) => camera.position.copy(V(latLonToVec(lat, lon)).multiplyScalar(alt));
  useEffect(() => {
    const home = regions[0];
    place(initial?.lat ?? (home ? home.lat + 14 : 12), initial?.lon ?? (home ? home.lon + 24 : -60), initial?.alt ?? (size.width < size.height ? 4.4 : 3.4));
    controls.current?.update();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const hit = (clientX, clientY) => {
    const rect = gl.domElement.getBoundingClientRect();
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1), camera);
    const p = ray.ray.intersectSphere(new THREE.Sphere(new THREE.Vector3(), 1), new THREE.Vector3());
    return p ? p.normalize() : null;
  };

  useEffect(() => {
    apiRef.current = {
      flyTo: ({ lat, lon, alt = 1.5 }, { duration = 2.2 } = {}) => new Promise((resolve) => {
        const to = V(latLonToVec(lat, lon));
        if (rm.current) {
          camera.position.copy(to.multiplyScalar(alt));
          anim.current = null;
          controls.current?.update();
          resolve(true);
          return;
        }
        anim.current?.resolve(false);
        anim.current = { from: camera.position.clone().normalize(), to, a0: camera.position.length(), a1: alt, t: 0, duration, resolve };
      }),
      getView: () => {
        const g = vecToLatLon(camera.position);
        return { lat: Math.round(g.lat * 100) / 100, lon: Math.round(g.lon * 100) / 100, alt: Math.round(camera.position.length() * 1000) / 1000 };
      },
      setView: (v) => {
        anim.current?.resolve(false);
        anim.current = null;
        place(v.lat, v.lon, v.alt);
      },
      project: (lat, lon) => {
        const p = V(latLonToVec(lat, lon)).project(camera);
        const rect = gl.domElement.getBoundingClientRect();
        return { x: rect.left + ((p.x + 1) / 2) * rect.width, y: rect.top + ((1 - p.y) / 2) * rect.height, visible: V(latLonToVec(lat, lon)).dot(camera.position.clone().normalize()) > 1 / camera.position.length() };
      },
      zoom: (factor) => {
        const g = vecToLatLon(camera.position);
        apiRef.current.flyTo({ lat: g.lat, lon: g.lon, alt: Math.max(1.06, Math.min(6, 1 + (camera.position.length() - 1) * factor)) }, { duration: 0.5 });
      },
      rotate: (dLon, dLat) => {
        const g = vecToLatLon(camera.position);
        anim.current?.resolve(false);
        anim.current = null;
        place(Math.max(-85, Math.min(85, g.lat + dLat)), g.lon + dLon, camera.position.length());
      },
      cancel: () => {
        anim.current?.resolve(false);
        anim.current = null;
      },
      settled: () => !anim.current,
    };
  }, [camera, gl, apiRef]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!interactive) return undefined;
    const el = gl.domElement;
    let down = null;
    const wheel = (e) => {
      cb.current.onUserInput?.();
      anim.current?.resolve(false);
      anim.current = null;
      if (e.deltaY >= 0) return;
      // zoom toward the cursor: swing a little toward the point under it
      const p = hit(e.clientX, e.clientY);
      const alt = camera.position.length();
      if (p) {
        const dir = camera.position.clone().normalize();
        const k = Math.min(0.22, 0.1 + (alt - 1) * 0.03);
        camera.position.copy(dir.lerp(p, k).normalize().multiplyScalar(alt));
      }
      // continuous worlds: keep zooming and you descend to the surface under the cursor (or the centre)
      if (descendAlt && alt < descendAlt) {
        cb.current.onDescend?.(vecToLatLon(p ?? camera.position));
        return;
      }
      // close above a region → drop into it
      if (alt < 1.16 && cb.current.onEnterRegion) {
        const dir = camera.position.clone().normalize();
        const near = regions.map((r) => ({ r, a: Math.acos(Math.min(1, dir.dot(V(r.vec)))) })).sort((a, b) => a.a - b.a)[0];
        if (near && near.a < 0.07) cb.current.onEnterRegion(near.r.id);
      }
    };
    const pd = (e) => {
      down = { x: e.clientX, y: e.clientY };
    };
    const pu = (e) => {
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) return;
      const p = hit(e.clientX, e.clientY);
      if (p) cb.current.onPick?.(vecToLatLon(p));
    };
    el.addEventListener('wheel', wheel, { passive: true });
    el.addEventListener('pointerdown', pd);
    el.addEventListener('pointerup', pu);
    return () => {
      el.removeEventListener('wheel', wheel);
      el.removeEventListener('pointerdown', pd);
      el.removeEventListener('pointerup', pu);
    };
  }, [gl, camera, interactive, regions, descendAlt]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const typing = (e) => e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement;
    const kd = (e) => {
      if (!interactive || typing(e) || e.metaKey || e.ctrlKey) return;
      const step = 6 * Math.max(0.15, camera.position.length() - 1);
      const k = e.key.toLowerCase();
      if (k === 'arrowleft' || k === 'a') apiRef.current.rotate(-step, 0);
      else if (k === 'arrowright' || k === 'd') apiRef.current.rotate(step, 0);
      else if (k === 'arrowup' || k === 'w') apiRef.current.rotate(0, step);
      else if (k === 'arrowdown' || k === 's') apiRef.current.rotate(0, -step);
      else if (k === '=' || k === '+') apiRef.current.zoom(0.7);
      else if (k === '-' || k === '_') apiRef.current.zoom(1.4);
      else return;
      cb.current.onUserInput?.();
      e.preventDefault();
    };
    window.addEventListener('keydown', kd);
    return () => window.removeEventListener('keydown', kd);
  }, [camera, apiRef, interactive]);

  useFrame(({ gl: r }, dt) => {
    const c = controls.current;
    const a = anim.current;
    if (a) {
      a.t = Math.min(1, a.t + dt / a.duration);
      const k = a.t < 0.5 ? 4 * a.t ** 3 : 1 - (-2 * a.t + 2) ** 3 / 2;
      const ang = a.from.angleTo(a.to);
      const dir = ang < 1e-4 ? a.to.clone() : a.from.clone().multiplyScalar(Math.sin((1 - k) * ang) / Math.sin(ang)).add(a.to.clone().multiplyScalar(Math.sin(k * ang) / Math.sin(ang)));
      const lift = Math.sin(Math.PI * k) * Math.min(1.2, ang * 0.6); // rise on long hops
      camera.position.copy(dir.normalize().multiplyScalar(a.a0 + (a.a1 - a.a0) * k + lift));
      if (a.t >= 1) {
        anim.current = null;
        a.resolve(true);
      }
    }
    if (c) {
      const alt = camera.position.length();
      c.rotateSpeed = sensitivity * Math.max(0.04, Math.min(1, (alt - 1) * 0.55));
      c.autoRotate = !!autoRotate && !rm.current && !a;
      c.update();
    }
    if (statsRef) {
      statsRef.current.frames++;
      statsRef.current.frameMs += dt * 1000;
      statsRef.current.calls = r.info.render.calls;
      statsRef.current.triangles = r.info.render.triangles;
    }
  });

  return (
    <OrbitControls
      ref={controls}
      makeDefault
      enabled={interactive}
      enablePan={false}
      enableDamping
      dampingFactor={0.1}
      minDistance={minAlt}
      maxDistance={6}
      zoomSpeed={0.7 * sensitivity}
      autoRotateSpeed={0.35}
      onStart={() => {
        anim.current?.resolve(false);
        anim.current = null;
        cb.current.onUserInput?.();
      }}
    />
  );
}

/**
 * props.regions: [{ id, name, lat, lon, vec, badge?, image? }]; placemarks: [{ id, name, lat, lon }];
 * ruler: [{lat, lon}] (0–2 points). Labels are real buttons, so they work with keyboard and touch.
 */
export function Globe({
  planet, clockRef, quality = 'medium', sensitivity = 1, reducedMotion = false, interactive = true, autoRotate = false, apiRef, initial,
  showLabels = true, showGrid = false, showClouds = true, regionImages = {}, placemarks = [], ruler = [], badges = {},
  onSelectRegion, onEnterRegion, onUserInput, onPick, onSelectPlacemark, statsRef, selectedRegion = null, onDescend, descendAlt = 0, minAlt = 1.06, pin = null,
}) {
  const q = QUALITY[quality] ?? QUALITY.medium;
  const fallbackApi = useRef(null);
  const [, force] = useState(0);
  useEffect(() => force((n) => n + 1), []);
  const arc = useMemo(() => {
    if (ruler.length < 2) return null;
    const a = V(latLonToVec(ruler[0].lat, ruler[0].lon));
    const b = V(latLonToVec(ruler[1].lat, ruler[1].lon));
    const ang = a.angleTo(b);
    return Array.from({ length: 49 }, (_, k) => {
      const t = k / 48;
      return (ang < 1e-5 ? a.clone() : a.clone().multiplyScalar(Math.sin((1 - t) * ang) / Math.sin(ang)).add(b.clone().multiplyScalar(Math.sin(t * ang) / Math.sin(ang)))).normalize().multiplyScalar(1.006);
    });
  }, [ruler]);
  return (
    <Canvas key={quality} dpr={[1, q.dpr]} camera={{ fov: 38, near: 0.01, far: 200, position: [0, 0, 3.2] }} gl={{ antialias: q.antialias, powerPreference: 'high-performance' }}>
      <color attach="background" args={['#070b18']} />
      <Stars />
      <Planet planet={planet} quality={quality} clockRef={clockRef} clouds={showClouds} />
      {showGrid && <Graticule />}
      {planet.regions.map((r) => <RegionPatch key={r.id} region={r} image={regionImages[r.id]} />)}
      {arc && <Line points={arc} color="#ff4fa3" lineWidth={3} />}
      {ruler.map((p, k) => (
        <mesh key={k} position={V(latLonToVec(p.lat, p.lon)).multiplyScalar(1.006)}>
          <sphereGeometry args={[0.012, 12, 8]} />
          <meshBasicMaterial color="#ff4fa3" />
        </mesh>
      ))}
      {pin && (
        <mesh position={V(latLonToVec(pin.lat, pin.lon)).multiplyScalar(1.004)}>
          <sphereGeometry args={[0.009, 12, 8]} />
          <meshBasicMaterial color="#ffd23f" />
        </mesh>
      )}
      {showLabels && planet.regions.map((r) => (
        <Marker key={r.id} at={r} front>
          <button
            type="button" className={`globe-marker ${selectedRegion === r.id ? 'on' : ''}`} data-testid={`region-marker-${r.id}`} tabIndex={interactive ? 0 : -1}
            onClick={() => onSelectRegion?.(r.id)} onDoubleClick={() => onEnterRegion?.(r.id)} aria-label={`${r.name}: ${r.blurb ?? 'region'}`}
          >
            <span className="pin" aria-hidden="true" />
            <span className="name">{r.name}</span>
            {badges[r.id] && <span className="badge">{badges[r.id]}</span>}
          </button>
        </Marker>
      ))}
      {showLabels && placemarks.map((m) => (
        <Marker key={m.id} at={m}>
          <button type="button" className="globe-marker mark" onClick={() => onSelectPlacemark?.(m)} aria-label={`Placemark ${m.name}`} title={m.name}>
            <span className="pin" aria-hidden="true" />
            <span className="name">{m.name}</span>
          </button>
        </Marker>
      ))}
      <GlobeRig
        apiRef={apiRef ?? fallbackApi} sensitivity={sensitivity} reducedMotion={reducedMotion} autoRotate={autoRotate} interactive={interactive} initial={initial}
        regions={planet.regions} onEnterRegion={onEnterRegion} onUserInput={onUserInput} onPick={onPick} statsRef={statsRef} onDescend={onDescend} descendAlt={descendAlt} minAlt={minAlt}
      />
    </Canvas>
  );
}
