import { memo, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Town, Props } from './Town.jsx';
import { Buildings } from './Buildings.jsx';
import { Residents } from './Residents.jsx';
import { Lighting } from './Lighting.jsx';
import { CameraRig } from './CameraRig.jsx';
import { Closures, EdgePicker, VacantPicker, PlaceSelection, RouteLine, RoadPicker } from './Overlays.jsx';
import { Terrain, Water, Roads, Lots, Nature } from './region/RegionStatic.jsx';
import { Volcano, Weather, Vehicles, Animals } from './region/RegionDynamic.jsx';
import { RegionLabels } from './region/RegionLabels.jsx';
import { makeGround } from './region/ground.js';
import { StaticMerge } from './StaticMerge.jsx';

function SimDriver({ simRef, playRef, statsRef }) {
  useFrame((_, dt) => {
    const sim = simRef.current;
    const play = playRef.current;
    const st = statsRef.current;
    st.frames++;
    st.frameMs += dt * 1000;
    if (!sim || play.paused || play.busy) return;
    // Clamp long frames (tab switches) so the game never jumps hours at once.
    const real = Math.min(dt, 0.1);
    const t0 = performance.now();
    sim.advance(real * play.rate, 400);
    st.simMs += performance.now() - t0;
  });
  return null;
}

/** Tracks the camera target for things that depend on what you're looking at. */
function FocusTracker({ focusRef }) {
  const { controls, camera } = useThree();
  useFrame(() => {
    if (!controls) return;
    const t = controls.target;
    focusRef.current = { x: t.x, z: t.z, d: camera.position.distanceTo(t) };
  });
  return null;
}

/** Rebuild-free renderer info for performance measurements. */
function GlInfo({ statsRef }) {
  const { gl } = useThree();
  useFrame(() => {
    statsRef.current.calls = gl.info.render.calls;
    statsRef.current.triangles = gl.info.render.triangles;
  });
  return null;
}

export const Scene = memo(function Scene({
  simRef, playRef, statsRef, world, worldVersion, residents, selection, follow, mode, closures, route, routeWaiting,
  showLabels, regionStatus, onSelectResident, onSelectPlace, onSelectVehicle, onSelectAnimal, onToggleEdge, onPickVacant, pendingPlot, cameraApi, focus, focusRef,
}) {
  const span = { w: 1600, d: 1600 };
  const ground = useMemo(() => makeGround(world), [world]);
  const downPos = useRef(null);
  const selectedPlot = selection?.type === 'place' ? world.plots.find((p) => p.id === selection.id) : null;
  return (
    <Canvas
      shadows
      dpr={[1, 1.75]}
      camera={{ fov: 40, near: 1.5, far: 9000, position: [400, 1100, 900] }}
      gl={{ antialias: true, powerPreference: 'high-performance' }}
      onPointerDown={(e) => {
        downPos.current = { x: e.clientX, y: e.clientY };
      }}
      onPointerMissed={(e) => {
        const d = downPos.current;
        if (d && Math.hypot(e.clientX - d.x, e.clientY - d.y) > 8) return;
        if (mode === null) onSelectPlace(null);
      }}
    >
      <fog attach="fog" args={['#b9dcef', 900, 3800]} />
      <Lighting simRef={simRef} span={span} />
      <SimDriver simRef={simRef} playRef={playRef} statsRef={statsRef} />
      <FocusTracker focusRef={focusRef} />
      <GlInfo statsRef={statsRef} />
      <Terrain world={world} />
      <Water world={world} />
      <Roads world={world} ground={ground} />
      <Lots world={world} ground={ground} />
      <Nature world={world} ground={ground} />
      {world.districts.map((d) => (
        <group key={d.id} position={[0, d.baseY, 0]}>
          <StaticMerge version={worldVersion}>
            <Town world={d.world} worldVersion={worldVersion} regional />
            <Props world={d.world} />
            <Buildings world={d.world} worldVersion={worldVersion} onSelectPlace={onSelectPlace} mode={mode} />
          </StaticMerge>
        </group>
      ))}
      <Volcano simRef={simRef} world={world} ground={ground} />
      <Weather simRef={simRef} />
      <Vehicles simRef={simRef} ground={ground} onSelect={onSelectVehicle} selectedId={selection?.type === 'vehicle' ? selection.id : null} />
      <Animals simRef={simRef} ground={ground} onSelect={onSelectAnimal} selectedId={selection?.type === 'animal' ? selection.id : null} />
      <Residents simRef={simRef} residents={residents} selectedId={selection?.type === 'resident' ? selection.id : null} onSelect={onSelectResident} mode={mode} ground={ground} />
      <Closures graph={world.graph} closures={closures} ground={ground} roads={world.roads} />
      {mode === 'close' && <EdgePicker graph={world.graph} closures={closures} onToggle={onToggleEdge} ground={ground} focus={focus} />}
      {mode === 'close' && <RoadPicker roads={world.roads} closures={closures} onToggle={onToggleEdge} ground={ground} />}
      {mode === 'shop' && <VacantPicker plots={world.plots.filter((p) => p.kind === 'vacant')} onPick={onPickVacant} chosen={pendingPlot} ground={ground} />}
      {selectedPlot && <PlaceSelection plot={selectedPlot} ground={ground} />}
      {route && <RouteLine route={route} waiting={routeWaiting} ground={ground} />}
      {showLabels && <RegionLabels world={world} ground={ground} status={regionStatus} key={worldVersion} />}
      <CameraRig simRef={simRef} span={span} follow={follow} apiRef={cameraApi} ground={ground} />
    </Canvas>
  );
});
