import { useCallback, useEffect, useMemo, useRef, useState, Component } from 'react';
import { Scene } from './scene/Scene.jsx';
import { ResidentPanel, PlacePanel, PeoplePanel, WorldPanel, ShopDialog, ConfirmDialog } from './ui/Panels.jsx';
import { MiniMap, StatusStrip, PlacesPanel, SandboxPanel, VehiclePanel, AnimalPanel } from './ui/RegionUi.jsx';
import {
  Simulation, SPEEDS, DEFAULT_SPEED, DAY, hm, weekday, dayIndex, formatClock, DAY_NAMES, randomSeedString, GenerationError,
} from './engine/index.js';
import { roleLabel } from './engine/sim.js';
import { saveGame, loadGame, backupUnreadable } from './persistence/saveStore.js';

export const DEFAULT_SEED = 'maple-green-421';
const AUTOSAVE_MS = 10000;

export function hasWebGL() {
  try {
    const c = document.createElement('canvas');
    return !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl')));
  } catch {
    return false;
  }
}

class CanvasBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error) {
    return { error };
  }
  render() {
    if (this.state.error) return <NoWebGL detail={String(this.state.error?.message ?? this.state.error)} />;
    return this.props.children;
  }
}

function NoWebGL({ detail }) {
  return (
    <div className="fallback" role="alert">
      <h1>Neighbourhood needs WebGL</h1>
      <p>Your browser or device couldn’t start 3D graphics, so the region can’t be drawn. Try a recent Chrome, Edge, Firefox or Safari, enable hardware acceleration, or update your graphics drivers.</p>
      {detail && <p className="muted">Details: {detail}</p>}
    </div>
  );
}

const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));

export default function App() {
  const [webgl] = useState(() => hasWebGL());
  const simRef = useRef(null);
  const playRef = useRef({ paused: false, rate: SPEEDS[DEFAULT_SPEED].rate, busy: false });
  const statsRef = useRef({ frames: 0, frameMs: 0, simMs: 0, calls: 0, triangles: 0 });
  const focusRef = useRef(null);
  const cameraApi = useRef(null);
  const [boot, setBoot] = useState({ status: 'loading' });
  const [simKey, setSimKey] = useState(0);
  const [worldVersion, setWorldVersion] = useState(0);
  const [paused, setPaused] = useState(false);
  const [speedIdx, setSpeedIdx] = useState(DEFAULT_SPEED);
  const [selection, setSelection] = useState(null); // {type: resident|place|vehicle|animal, id, member?}
  const [follow, setFollow] = useState(null); // {type, id}
  const [mode, setMode] = useState(null); // null | 'close' | 'shop'
  const [panel, setPanel] = useState(null); // null | people | world | places | sandbox
  const [pendingPlot, setPendingPlot] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const [snap, setSnap] = useState(null);
  const [toast, setToast] = useState(null);
  const [notice, setNotice] = useState(null);
  const [savedAt, setSavedAt] = useState(null);
  const [saveError, setSaveError] = useState(null);
  const [showLabels, setShowLabels] = useState(true);
  const [progress, setProgress] = useState(null);
  const [focus, setFocus] = useState(null);

  // ---------------------------------------------------------------- boot / load
  useEffect(() => {
    let cancelled = false;
    (async () => {
      await nextFrame();
      const res = await loadGame();
      if (cancelled) return;
      let sim = null;
      if (res.status === 'ok') {
        try {
          sim = Simulation.restore(res.data);
          setNotice({ kind: 'info', text: `Welcome back — resumed ${DAY_NAMES[weekday(sim.t)]} ${formatClock(sim.t)} in “${sim.seed}”.` });
          setSavedAt(res.data.savedAt ?? null);
        } catch (err) {
          await backupUnreadable(res.data);
          setNotice({ kind: 'warn', text: `Your save couldn’t be read (${err.message}). It was set aside and a fresh region was started.` });
        }
      } else if (res.status === 'corrupt') {
        await backupUnreadable(res.data);
        setNotice({ kind: 'warn', text: res.data?.version === 1 ? 'An older single-neighbourhood save was found and set aside — starting the new regional world.' : `Your save couldn’t be read (${res.error}). It was set aside and a fresh region was started.` });
      } else if (res.status === 'unavailable') {
        setNotice({ kind: 'warn', text: 'Local storage is unavailable, so progress won’t be saved in this browser session.' });
        setSaveError('storage unavailable');
      }
      if (cancelled) return;
      if (!sim) sim = Simulation.create(DEFAULT_SEED);
      simRef.current = sim;
      setSimKey((k) => k + 1);
      setBoot({ status: 'ready' });
    })().catch((err) => setBoot({ status: 'error', error: String(err?.message ?? err) }));
    return () => {
      cancelled = true;
    };
  }, []);

  const doSave = useCallback(async () => {
    const sim = simRef.current;
    if (!sim || playRef.current.busy) return;
    try {
      const at = await saveGame(sim);
      setSavedAt(at);
      setSaveError(null);
    } catch (err) {
      setSaveError(String(err?.message ?? err));
    }
  }, []);

  useEffect(() => {
    if (boot.status !== 'ready') return undefined;
    const id = setInterval(doSave, AUTOSAVE_MS);
    const onHide = () => {
      if (document.visibilityState === 'hidden') doSave();
    };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', doSave);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', doSave);
    };
  }, [boot.status, doSave]);

  // ---------------------------------------------------------------- HUD snapshot (4 Hz, not per frame)
  useEffect(() => {
    if (boot.status !== 'ready') return undefined;
    const update = () => {
      const sim = simRef.current;
      if (!sim) return;
      let info = null;
      if (selection?.type === 'resident') info = sim.residentInfo(selection.id);
      else if (selection?.type === 'place') info = sim.placeInfo(selection.id);
      else if (selection?.type === 'vehicle') info = sim.vehicleInfo(selection.id);
      else if (selection?.type === 'animal') info = sim.animalInfo(selection.id, selection.member);
      const f = focusRef.current;
      let local = null;
      if (f && sim.weather) {
        const w = sim.weather.at(f.x, f.z, sim.t);
        const near = sim.world.landmarks.filter((l) => l.id !== 'region').map((l) => ({ l, d: Math.hypot(l.x - f.x, l.z - f.z) })).sort((a, b) => a.d - b.d)[0];
        local = { state: w.state, name: f.d > 900 ? 'region' : near?.l.name };
      }
      setFocus(f ? { ...f } : null);
      setSnap({
        t: sim.t,
        info,
        infoKey: selection ? `${selection.type}:${selection.id}` : null,
        events: sim.events.slice(-3).reverse(),
        closures: [...sim.closures],
        roster: panel === 'people' ? sim.residents.map((r) => ({ id: r.id, name: r.name, color: r.color, roleLabel: roleLabel(r), activity: sim.activityLabel(r) })) : null,
        region: sim.regionStatus(),
        local,
      });
    };
    update();
    const id = setInterval(update, 250);
    return () => clearInterval(id);
  }, [boot.status, selection, panel, simKey, worldVersion]);

  useEffect(() => {
    if (!toast) return undefined;
    const id = setTimeout(() => setToast(null), 4200);
    return () => clearTimeout(id);
  }, [toast]);
  useEffect(() => {
    if (!notice || notice.kind !== 'info') return undefined;
    const id = setTimeout(() => setNotice(null), 7000);
    return () => clearTimeout(id);
  }, [notice]);

  // ---------------------------------------------------------------- controls
  const setPlay = useCallback((p) => {
    playRef.current.paused = p;
    setPaused(p);
  }, []);
  const setSpeed = useCallback((i) => {
    playRef.current.rate = SPEEDS[i].rate;
    setSpeedIdx(i);
    playRef.current.paused = false;
    setPaused(false);
  }, []);

  /** Fast-forward in small chunks so the page stays responsive and shows progress. */
  const skipTo = useCallback(async (target, label) => {
    const sim = simRef.current;
    if (!sim || target <= sim.t || playRef.current.busy) return;
    playRef.current.busy = true;
    const start = sim.t;
    setProgress({ label, pct: 0 });
    try {
      while (sim.t + 2 <= target) {
        const t0 = performance.now();
        while (sim.t + 2 <= target && performance.now() - t0 < 40) sim.tick();
        setProgress({ label, pct: Math.round(((sim.t - start) / (target - start)) * 100) });
        await nextFrame();
      }
      sim.runUntil(target);
    } finally {
      playRef.current.busy = false;
      setProgress(null);
    }
    setToast(`Skipped to ${label}`);
    doSave();
  }, [doSave]);

  const skipNextMorning = useCallback(() => {
    const sim = simRef.current;
    const d = dayIndex(sim.t);
    const today = d * DAY + hm(7);
    const target = sim.t < today ? today : today + DAY;
    skipTo(target, `${DAY_NAMES[weekday(target)]} 07:00`);
  }, [skipTo]);

  const skipSaturday = useCallback(() => {
    const sim = simRef.current;
    const d = dayIndex(sim.t);
    const wd = weekday(sim.t);
    let target = (d + ((5 - wd + 7) % 7)) * DAY + hm(8);
    if (target <= sim.t) target += 7 * DAY;
    skipTo(target, 'Saturday 08:00');
  }, [skipTo]);

  const isPhone = () => window.innerWidth <= 760;

  const selectResident = useCallback((id) => {
    setSelection(id ? { type: 'resident', id } : null);
    setPendingPlot(null);
  }, []);
  const findResident = useCallback((id) => {
    selectResident(id);
    if (isPhone()) setPanel(null);
    const r = simRef.current?.byId[id];
    if (!r) return;
    const v = r.inVehicle ? simRef.current.vehicleById[r.inVehicle] : null;
    cameraApi.current?.focus(v ? v.x : r.x, v ? v.z : r.z, 60);
  }, [selectResident]);
  const selectPlace = useCallback((id) => {
    setSelection(id ? { type: 'place', id } : null);
  }, []);
  const findPlace = useCallback((id) => {
    setSelection({ type: 'place', id });
    const p = simRef.current?.world.plots.find((x) => x.id === id);
    if (p) cameraApi.current?.focus(p.building?.cx ?? p.center?.x ?? (p.rect.x0 + p.rect.x1) / 2, p.building?.cz ?? p.center?.z ?? (p.rect.z0 + p.rect.z1) / 2, 110);
  }, []);
  const selectVehicle = useCallback((id) => setSelection({ type: 'vehicle', id }), []);
  const selectAnimal = useCallback((id, member) => setSelection({ type: 'animal', id, member }), []);

  const jump = useCallback((l) => {
    setFollow(null);
    if (l.id === 'region') cameraApi.current?.reset();
    else cameraApi.current?.focus(l.x, l.z, l.zoom ?? 300);
    if (isPhone()) setPanel(null);
  }, []);

  const toggleEdge = useCallback((edgeId) => {
    const sim = simRef.current;
    try {
      const wasClosed = sim.closures.has(edgeId);
      const res = sim.toggleEdge(edgeId);
      const label = sim.edgeById(edgeId).label;
      if (wasClosed) setToast(`Reopened: ${label}`);
      else {
        const parts = [];
        if (res.affected.length || !res.vehicles?.length) parts.push(`${res.affected.length} walker${res.affected.length === 1 ? '' : 's'}`);
        if (res.vehicles?.length) parts.push(`${res.vehicles.length} vehicle${res.vehicles.length === 1 ? '' : 's'}`);
        setToast(`Closed: ${label} — ${parts.join(' and ')} rerouted`);
      }
      setSnap((s) => (s ? { ...s, closures: [...sim.closures] } : s));
      doSave();
    } catch (err) {
      setToast(err.message);
    }
  }, [doSave]);

  const pickVacant = useCallback((plotId) => setPendingPlot(plotId), []);

  const openShop = useCallback((type) => {
    const sim = simRef.current;
    try {
      const place = sim.openShop(pendingPlot, type);
      setWorldVersion((v) => v + 1);
      setPendingPlot(null);
      setMode(null);
      setSelection({ type: 'place', id: place.id });
      setToast(`${place.name} is open for business`);
      doSave();
    } catch (err) {
      setToast(err.message);
    }
  }, [pendingPlot, doSave]);

  const generate = useCallback((seed) => {
    const clean = String(seed ?? '').trim() || randomSeedString();
    setConfirm({
      title: 'Replace this world?',
      body: `This will generate a new region from seed “${clean}”. The current world (seed “${simRef.current.seed}”) and its progress will be replaced.`,
      confirmLabel: 'Generate new world',
      onConfirm: async () => {
        setConfirm(null);
        setProgress({ label: `Generating “${clean}”`, pct: 50 });
        await nextFrame();
        await nextFrame();
        try {
          const sim = Simulation.create(clean);
          simRef.current = sim;
          setSelection(null);
          setFollow(null);
          setMode(null);
          setPanel(null);
          setSimKey((k) => k + 1);
          setWorldVersion(0);
          setToast(`Generated “${sim.seed}”`);
          setTimeout(() => cameraApi.current?.reset(), 50);
          doSave();
        } catch (err) {
          const issues = err instanceof GenerationError ? ` (${err.issues.slice(0, 2).join('; ')})` : '';
          setNotice({ kind: 'warn', text: `Couldn’t generate a world from “${clean}”${issues}. Your current world is unchanged — try another seed.` });
        } finally {
          setProgress(null);
        }
      },
    });
  }, [doSave]);

  // sandbox
  const sandbox = useMemo(() => ({
    storm: (target) => {
      const sim = simRef.current;
      sim.triggerStorm(target);
      const lm = sim.landmark(target);
      setToast(`Storm heading for ${lm?.name}`);
      if (lm) cameraApi.current?.focus(lm.x, lm.z, 650);
      doSave();
    },
    clear: () => {
      simRef.current.clearWeather();
      setToast('Skies cleared');
      doSave();
    },
    erupt: () => {
      const sim = simRef.current;
      sim.triggerEruption();
      setToast(`${sim.world.volcano.name} is about to erupt`);
      cameraApi.current?.focus(sim.world.volcano.x, sim.world.volcano.z, 700);
      doSave();
    },
    hiker: () => {
      const sim = simRef.current;
      const id = sim.sendHiker();
      if (!id) setToast('No car owner is free at home right now');
      else {
        setSelection({ type: 'resident', id });
        setFollow({ type: 'resident', id });
        setToast(`${sim.byId[id].name} is heading for the crater lookout`);
      }
    },
  }), [doSave]);

  // keyboard shortcuts
  useEffect(() => {
    const onKey = (e) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      if (e.key === ' ') {
        e.preventDefault();
        setPlay(!playRef.current.paused);
      } else if (e.key >= '1' && e.key <= String(SPEEDS.length)) setSpeed(Number(e.key) - 1);
      else if (e.key === 'Escape') {
        if (confirm) setConfirm(null);
        else if (pendingPlot) setPendingPlot(null);
        else if (follow) setFollow(null);
        else if (mode) setMode(null);
        else setSelection(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setPlay, setSpeed, follow, mode, pendingPlot, confirm]);

  // test / debugging hook
  useEffect(() => {
    window.__nbhd = {
      get sim() {
        return simRef.current;
      },
      get stats() {
        return { ...statsRef.current };
      },
      resetStats: () => Object.assign(statsRef.current, { frames: 0, frameMs: 0, simMs: 0 }),
      project: (x, y, z) => cameraApi.current?.project(x, y, z),
      focus: (x, z, zoom, y) => cameraApi.current?.focus(x, z, zoom, y),
      target: () => cameraApi.current?.target(),
      distance: () => cameraApi.current?.distance(),
      save: doSave,
    };
  }, [doSave]);

  const sim = simRef.current;
  const world = sim?.world;
  const residents = useMemo(() => (sim ? sim.residents.map((r) => ({ id: r.id, color: r.color, age: r.age, name: r.name, first: r.first })) : []), [sim, simKey]);

  if (!webgl) return <NoWebGL />;
  if (boot.status === 'error') return <div className="fallback" role="alert"><h1>Something went wrong</h1><p>{boot.error}</p></div>;
  if (boot.status !== 'ready' || !sim) return <div className="loading" role="status">Shaping the coastline, raising the volcano, building the town…</div>;

  const t = snap?.t ?? sim.t;
  const info = selection && snap?.infoKey === `${selection.type}:${selection.id}` ? snap.info : null;
  const routeInfo = (selection?.type === 'resident' || selection?.type === 'vehicle') && info ? info : null;
  const shopPlot = pendingPlot ? sim.world.plots.find((p) => p.id === pendingPlot) : null;
  const week = Math.floor(t / (7 * DAY)) + 1;
  const hour = (t % DAY) / 3600;
  const phase = hour < 5 || hour >= 20.5 ? 'Night' : hour < 7 ? 'Dawn' : hour < 12 ? 'Morning' : hour < 17 ? 'Afternoon' : hour < 19.5 ? 'Evening' : 'Dusk';
  const followName = follow
    ? follow.type === 'resident' ? sim.byId[follow.id]?.name : follow.type === 'vehicle' ? sim.vehicleInfo(follow.id)?.name : sim.animalInfo(follow.id)?.groupLabel
    : null;
  const followOf = (type, id) => follow?.type === type && follow.id === id;

  return (
    <div className={`app ${mode ? `mode-${mode}` : ''}`}>
      <CanvasBoundary>
        <div className="canvas-wrap" data-testid="canvas-wrap">
          <Scene
            key={simKey}
            simRef={simRef}
            playRef={playRef}
            statsRef={statsRef}
            world={world}
            worldVersion={worldVersion}
            residents={residents}
            selection={selection}
            follow={follow}
            mode={mode}
            closures={snap?.closures ?? [...sim.closures]}
            route={routeInfo?.route}
            routeWaiting={routeInfo?.waiting}
            showLabels={showLabels}
            regionStatus={snap?.region}
            onSelectResident={selectResident}
            onSelectPlace={selectPlace}
            onSelectVehicle={selectVehicle}
            onSelectAnimal={selectAnimal}
            onToggleEdge={toggleEdge}
            onPickVacant={pickVacant}
            pendingPlot={pendingPlot}
            cameraApi={cameraApi}
            focus={focus}
            focusRef={focusRef}
          />
        </div>
      </CanvasBoundary>

      <header className="hud-top">
        <button className="brand" onClick={() => setPanel(panel === 'world' ? null : 'world')} aria-expanded={panel === 'world'} aria-label={`World settings, seed ${sim.seed}`}>
          <span className="logo" aria-hidden="true">⌂</span>
          <span className="brand-text">
            <strong>Neighbourhood</strong>
            <small data-testid="seed-label">seed: {sim.seed}</small>
          </span>
        </button>

        <div className="clock-card" role="group" aria-label="Time controls">
          <div className="clock" aria-live="off">
            <span className="day" data-testid="clock-day">{DAY_NAMES[weekday(t)]}</span>
            <span className="time" data-testid="clock-time">{formatClock(t)}</span>
            <span className="phase">{phase} · Week {week}</span>
          </div>
          <div className="speed">
            <button className={`btn icon ${paused ? 'on' : ''}`} onClick={() => setPlay(!paused)} aria-label={paused ? 'Play' : 'Pause'} aria-pressed={paused} data-testid="play-pause">
              {paused ? '▶' : '❚❚'}
            </button>
            {SPEEDS.map((s, i) => (
              <button key={s.id} className={`btn speed-btn ${!paused && speedIdx === i ? 'on' : ''}`} onClick={() => setSpeed(i)} aria-pressed={!paused && speedIdx === i} aria-label={`Speed ${s.label}`}>
                {s.label}
              </button>
            ))}
          </div>
          <div className="skip">
            <button className="btn small" onClick={skipNextMorning} disabled={!!progress}>Next morning ⏭</button>
            <button className="btn small" onClick={skipSaturday} disabled={!!progress}>Skip to Saturday ⏭</button>
          </div>
        </div>

        <nav className="tools" aria-label="Tools">
          <button className={`btn tool ${panel === 'places' ? 'on' : ''}`} onClick={() => setPanel(panel === 'places' ? null : 'places')} aria-pressed={panel === 'places'}>
            <span aria-hidden="true">🗺</span> Places
          </button>
          <button className={`btn tool ${panel === 'people' ? 'on' : ''}`} onClick={() => setPanel(panel === 'people' ? null : 'people')} aria-pressed={panel === 'people'}>
            <span aria-hidden="true">👥</span> People
          </button>
          <button className={`btn tool ${mode === 'close' ? 'on' : ''}`} onClick={() => { setMode(mode === 'close' ? null : 'close'); setPendingPlot(null); }} aria-pressed={mode === 'close'}>
            <span aria-hidden="true">🚧</span> Close path
          </button>
          <button className={`btn tool ${mode === 'shop' ? 'on' : ''}`} onClick={() => { setMode(mode === 'shop' ? null : 'shop'); setPendingPlot(null); }} aria-pressed={mode === 'shop'}>
            <span aria-hidden="true">🏪</span> Open shop
          </button>
          <button className={`btn tool ${panel === 'sandbox' ? 'on' : ''}`} onClick={() => setPanel(panel === 'sandbox' ? null : 'sandbox')} aria-pressed={panel === 'sandbox'}>
            <span aria-hidden="true">⚡</span> Scenarios
          </button>
          <button className={`btn tool ${showLabels ? 'on' : ''}`} onClick={() => setShowLabels(!showLabels)} aria-pressed={showLabels}>
            <span aria-hidden="true">🏷</span> Labels
          </button>
          <button className="btn tool" onClick={() => { setFollow(null); cameraApi.current?.reset(); }}>
            <span aria-hidden="true">⟲</span> Reset view
          </button>
        </nav>
      </header>

      <StatusStrip status={snap?.region} local={snap?.local} />

      {notice && (
        <div className={`notice notice-${notice.kind}`} role="status">
          <span>{notice.text}</span>
          <button className="icon-btn" onClick={() => setNotice(null)} aria-label="Dismiss message">✕</button>
        </div>
      )}

      {mode === 'close' && (
        <div className="mode-banner" role="status">
          <span><strong>Close a path or road:</strong> tap a blue footpath, crossing, trail or regional road near the centre of view. Red ones are closed — tap to reopen. {snap?.closures.length ? `${snap.closures.length} closed.` : ''}</span>
          <button className="btn small" onClick={() => setMode(null)}>Done</button>
        </div>
      )}
      {mode === 'shop' && !pendingPlot && (
        <div className="mode-banner" role="status">
          <span><strong>Open a shop:</strong> tap a glowing vacant plot. {sim.vacantPlots().length} available across the neighbourhoods.</span>
          <button className="btn small" onClick={() => setMode(null)}>Cancel</button>
        </div>
      )}
      {shopPlot && <ShopDialog plotInfo={shopPlot} onConfirm={openShop} onCancel={() => setPendingPlot(null)} />}

      {follow && !mode && (
        <div className="follow-badge" role="status">
          <span>Following <strong>{followName}</strong></span>
          <button className="btn small" onClick={() => setFollow(null)}>Stop following</button>
        </div>
      )}

      <aside className="side-left">
        {panel === 'people' && snap?.roster && (
          <PeoplePanel residents={snap.roster} selectedId={selection?.type === 'resident' ? selection.id : null} onSelect={findResident} onClose={() => setPanel(null)} />
        )}
        {panel === 'world' && (
          <WorldPanel key={sim.seed} seed={sim.seed} onGenerate={generate} onRandom={() => randomSeedString()} onClose={() => setPanel(null)} savedAt={savedAt} saveError={saveError} />
        )}
        {panel === 'places' && <PlacesPanel world={world} status={snap?.region} focus={focus} onJump={jump} onClose={() => setPanel(null)} />}
        {panel === 'sandbox' && (
          <SandboxPanel world={world} status={snap?.region} onStorm={sandbox.storm} onClear={sandbox.clear} onErupt={sandbox.erupt} onHiker={sandbox.hiker} onClose={() => setPanel(null)} />
        )}
      </aside>

      <aside className="side-right">
        {selection?.type === 'resident' && info && (
          <ResidentPanel
            info={info}
            following={followOf('resident', selection.id)}
            onFollow={() => setFollow({ type: 'resident', id: selection.id })}
            onUnfollow={() => setFollow(null)}
            onSelectPlace={findPlace}
            onSelectResident={findResident}
            onSelectVehicle={selectVehicle}
            onClose={() => setSelection(null)}
          />
        )}
        {selection?.type === 'place' && info && (
          <PlacePanel
            info={info}
            onSelectResident={findResident}
            onClose={() => setSelection(null)}
            onOpenShopHere={() => {
              setMode('shop');
              setPendingPlot(selection.id);
            }}
          />
        )}
        {selection?.type === 'vehicle' && info && (
          <VehiclePanel
            info={info}
            following={followOf('vehicle', selection.id)}
            onFollow={() => setFollow({ type: 'vehicle', id: selection.id })}
            onUnfollow={() => setFollow(null)}
            onSelectResident={findResident}
            onSelectPlace={findPlace}
            onClose={() => setSelection(null)}
          />
        )}
        {selection?.type === 'animal' && info && (
          <AnimalPanel
            info={info}
            following={followOf('animal', selection.id)}
            onFollow={() => setFollow({ type: 'animal', id: selection.id })}
            onUnfollow={() => setFollow(null)}
            onClose={() => setSelection(null)}
          />
        )}
      </aside>

      {panel !== 'places' && !(selection && isPhone()) && (
        <div className="map-dock">
          <MiniMap world={world} status={snap?.region} focus={focus} onJump={jump} compact={isPhone()} />
        </div>
      )}

      <footer className="ticker" aria-label="Recent events">
        {snap?.events.map((e, i) => (
          <p key={`${e.t}-${i}`} className={`${i === 0 ? 'latest' : ''} ${e.kind ? `ev-${e.kind}` : ''}`}>
            <span className="time">{formatClock(e.t)}</span> {e.text}
          </p>
        ))}
      </footer>

      {progress && (
        <div className="progress" role="progressbar" aria-valuenow={progress.pct} aria-valuemin={0} aria-valuemax={100} aria-label={progress.label}>
          <span>{progress.label}… {progress.pct}%</span>
          <div className="bar"><div style={{ width: `${progress.pct}%` }} /></div>
        </div>
      )}
      {toast && <div className="toast" role="status">{toast}</div>}
      {confirm && <ConfirmDialog {...confirm} onCancel={() => setConfirm(null)} />}
    </div>
  );
}
