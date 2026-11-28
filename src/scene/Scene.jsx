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
import { CustomTown } from './region/CustomTown.jsx';
import { RouteLayer, WeatherLayer, ActivityLayer, RulerLine, PlacemarkPins } from './region/Layers.jsx';
import { makeGround } from './region/ground.js';
import { StaticMerge } from './StaticMerge.jsx';
import { QUALITY } from '../persistence/settings.js';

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

const NO_LAYERS = {};

/**
 * The 3D view of one region (generated or custom). Used by Explore, by playtests and — with
 * `children` overlays and terrain handlers — by the map editor.
 */
export const Scene = memo(function Scene({
  simRef, playRef, statsRef, world, worldVersion, residents, selection, follow, mode, closures, route, routeWaiting,
  showLabels, regionStatus, onSelectResident, onSelectPlace, onSelectVehicle, onSelectAnimal, onToggleEdge, onPickVacant, pendingPlot, cameraApi, focus, focusRef,
  quality = 'medium', sensitivity = 1, reducedMotion = false, layers = NO_LAYERS, street = false, initialView = null, onUserInput, onZoomOutLimit, onStreetExit,
  bearingRef, streetInfoRef, activityRef, ground: groundIn = null, terrainHandlers = null, terrainLiveRef = null, rulerPoints = null, placemarks = null, onSelectPlacemark,
  hazards = null, brushLock = false, live = true, inert = false, seaOffset = 0, children,
}) {
  // while a ground tool is active, buildings and people don't swallow clicks meant for the terrain
  const pickMode = inert ? 'close' : mode;
  const span = useMemo(() => {
    const s = world.custom ? Math.max(900, world.size ?? 1600) : 1600;
    return { w: s, d: s };
  }, [world]);
  const q = QUALITY[quality] ?? QUALITY.medium;
  const ground = useMemo(() => groundIn ?? makeGround(world), [world, groundIn]);
  const downPos = useRef(null);
  const selectedPlot = selection?.type === 'place' ? world.plots.find((p) => p.id === selection.id) : null;
  return (
    <Canvas
      key={`${quality}`}
      shadows={q.shadows}
      dpr={[1, q.dpr]}
      camera={{ fov: 40, near: 1.5, far: 9000, position: [400, 1100, 900] }}
      gl={{ antialias: q.antialias, powerPreference: 'high-performance' }}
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
      <Lighting simRef={simRef} span={span} shadows={q.shadows} shadowMap={q.shadowMap} />
      <SimDriver simRef={simRef} playRef={playRef} statsRef={statsRef} />
      <FocusTracker focusRef={focusRef} />
      <GlInfo statsRef={statsRef} />
      <Terrain world={world} relief={!!layers.terrain} handlers={terrainHandlers} liveRef={terrainLiveRef} />
      <group position={[0, seaOffset, 0]}><Water world={world} segments={q.sea} /></group>
      <Nature world={world} ground={ground} density={q.trees} />
      {world.custom ? (
        <CustomTown world={world} ground={ground} onSelectPlace={onSelectPlace} mode={pickMode} version={worldVersion} />
      ) : (
        <>
          <Roads world={world} ground={ground} />
          <Lots world={world} ground={ground} />
          {world.districts.map((d) => (
            <group key={d.id} position={[0, d.baseY, 0]}>
              <StaticMerge version={worldVersion}>
                <Town world={d.world} worldVersion={worldVersion} regional />
                <Props world={d.world} />
                <Buildings world={d.world} worldVersion={worldVersion} onSelectPlace={onSelectPlace} mode={pickMode} />
              </StaticMerge>
            </group>
          ))}
        </>
      )}
      {world.volcano && <Volcano simRef={simRef} world={world} ground={ground} />}
      {live && <Weather simRef={simRef} />}
      {live && <Vehicles simRef={simRef} ground={ground} onSelect={onSelectVehicle} selectedId={selection?.type === 'vehicle' ? selection.id : null} />}
      {live && <Animals key={`animals-${worldVersion}`} simRef={simRef} ground={ground} onSelect={onSelectAnimal} selectedId={selection?.type === 'animal' ? selection.id : null} />}
      {live && <Residents simRef={simRef} residents={residents} selectedId={selection?.type === 'resident' ? selection.id : null} onSelect={onSelectResident} mode={pickMode} ground={ground} lift={world.custom ? 0.06 : undefined} />}
      {live && <Closures graph={world.graph} closures={closures} ground={ground} roads={world.roads} />}
      {mode === 'close' && <EdgePicker graph={world.graph} closures={closures} onToggle={onToggleEdge} ground={ground} focus={focus} />}
      {mode === 'close' && <RoadPicker roads={world.roads} closures={closures} onToggle={onToggleEdge} ground={ground} />}
      {mode === 'shop' && <VacantPicker plots={world.plots.filter((p) => p.kind === 'vacant')} onPick={onPickVacant} chosen={pendingPlot} ground={ground} />}
      {selectedPlot && live && <PlaceSelection plot={selectedPlot} ground={ground} />}
      {route && <RouteLine route={route} waiting={routeWaiting} ground={ground} />}
      {layers.routes && <RouteLayer world={world} ground={ground} closures={closures} hazards={hazards} />}
      {layers.weather && live && <WeatherLayer simRef={simRef} />}
      {layers.activity && live && <ActivityLayer simRef={simRef} ground={ground} countsRef={activityRef} />}
      {rulerPoints && <RulerLine points={rulerPoints} ground={ground} />}
      {placemarks?.length > 0 && <PlacemarkPins marks={placemarks} ground={ground} onSelect={onSelectPlacemark} />}
      {showLabels && !street && <RegionLabels world={world} ground={ground} status={regionStatus} key={worldVersion} />}
      {children}
      <CameraRig
        simRef={simRef} world={world} span={span} follow={follow} apiRef={cameraApi} ground={ground} sensitivity={sensitivity} reducedMotion={reducedMotion}
        street={street} initialView={initialView} onUserInput={onUserInput} onZoomOutLimit={onZoomOutLimit} onStreetExit={onStreetExit}
        bearingRef={bearingRef} streetInfoRef={streetInfoRef} brushLock={brushLock}
      />
    </Canvas>
  );
});
