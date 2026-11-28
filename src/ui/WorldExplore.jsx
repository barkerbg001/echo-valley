// Explore for continuous planets: the globe and the ground are one place. You can land anywhere,
// travel anywhere, and everything you meet was generated from the seed where it stands.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Globe } from '../scene/globe/Globe.jsx';
import { WorldScene } from '../scene/world/WorldScene.jsx';
import { paintWorld, chartCanvas, worldThumbnail } from '../scene/world/paint.js';
import { PanelShell, ConfirmDialog } from './Panels.jsx';
import { Rail, Dock, Toggle, useShell, isPhone } from './Shell.jsx';
import { SearchPanel, ToursPanel, Compass, ShortcutHelp, PromptDialog } from './ExplorePanels.jsx';
import { SPEEDS, DEFAULT_SPEED, weekday, formatClock, DAY_NAMES } from '../engine/index.js';
import { latLonToVec } from '../engine/geo.js';
import { searchPlaces } from '../engine/places.js';
import { buildManifest, BIOME_NAMES } from '../world/manifest.js';
import { World } from '../world/world.js';
import { WorldSim, DAY, tzOf } from '../world/sim.js';
import { audio } from '../audio/audio.js';
import { ambientMix } from '../audio/mix.js';
import { TileStore } from '../world/tiles.js';
import { addRoad, removeRoad, checkRoadSegment, snapTarget, emptyOverlay, chunksOf, validOverlay } from '../world/overlay.js';
import { W, R, dx, wrapX, toLatLon, fromLatLon, formatCoord, chunkId } from '../world/chart.js';
import { detailRadius, prefersReducedMotion } from '../persistence/settings.js';
import * as lib from '../persistence/library.js';
import { Icon, Logo } from './icons.jsx';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const km = (m) => (m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(m < 10000 ? 1 : 0)} km`);
const KIND = { city: 'City', town: 'Town', village: 'Village', lighthouse: 'Lighthouse', hut: 'Mountain hut', station: 'Research station' };

async function waitFor(fn, ms = 8000) {
  const t0 = performance.now();
  while (performance.now() - t0 < ms) {
    const v = fn();
    if (v) return v;
    await sleep(40);
  }
  return null;
}

function MiniChart({ manifest, world, view, onJump, marks, rail }) {
  const ref = useRef(null);
  const base = useMemo(() => chartCanvas(manifest), [manifest]);
  const size = isPhone() ? 120 : 180;
  const span = Math.max(16000, Math.min(120000, (view?.dist ?? 2000) * 10));
  useEffect(() => {
    const cv = ref.current;
    if (!cv || !view) return;
    const dpr = window.devicePixelRatio || 1;
    cv.width = size * dpr;
    cv.height = size * dpr;
    const ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const px = base.width / W;
    // draw the chart three times side by side so the seam is just more map
    for (const shift of [-W, 0, W]) ctx.drawImage(base, 0, 0, base.width, base.height, ((shift - view.x + span / 2) / span) * size, ((-W / 2 - view.z + span / 2) / span) * size, (W / span) * size, (W / span) * size);
    void px;
    const to = (x, z) => [((dx(view.x, x) + span / 2) / span) * size, ((z - view.z + span / 2) / span) * size];
    ctx.lineWidth = 1.2;
    for (const rd of world.roads) {
      if (!rd.pts.some((p, n) => n % 6 === 0 && Math.abs(dx(view.x, p.x)) < span && Math.abs(p.z - view.z) < span)) continue;
      ctx.strokeStyle = rd.edited ? '#e11d74' : '#3d3d40';
      ctx.beginPath();
      rd.pts.forEach((p, n) => (n ? ctx.lineTo(...to(p.x, p.z)) : ctx.moveTo(...to(p.x, p.z))));
      ctx.stroke();
    }
    if (rail && rail.line.pts.some((p) => Math.abs(dx(view.x, p.x)) < span && Math.abs(p.z - view.z) < span)) {
      // the railway: a dark line with white ticks, and a square for each station
      for (const [color, width, dash] of [['#1d2330', 2.6, []], ['#ffffff', 1.2, [3, 3]]]) {
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.setLineDash(dash);
        ctx.beginPath();
        rail.line.pts.forEach((p, n) => (n ? ctx.lineTo(...to(p.x, p.z)) : ctx.moveTo(...to(p.x, p.z))));
        ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.lineWidth = 1.2;
      for (const st of rail.stations) {
        const [x, y] = to(st.x, st.z);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(x - 3.5, y - 3.5, 7, 7);
        ctx.strokeStyle = '#1d2330';
        ctx.strokeRect(x - 3.5, y - 3.5, 7, 7);
      }
    }
    for (const s of manifest.settlements) {
      const [x, y] = to(s.x, s.z);
      if (x < -4 || y < -4 || x > size + 4 || y > size + 4) continue;
      ctx.fillStyle = s.remote ? '#ffffff' : s.kind === 'city' ? '#c2410c' : '#f59e0b';
      ctx.beginPath();
      ctx.arc(x, y, s.kind === 'city' ? 3.5 : s.remote ? 1.5 : 2.4, 0, 6.3);
      ctx.fill();
    }
    for (const m of marks ?? []) {
      ctx.fillStyle = '#e11d74';
      ctx.beginPath();
      ctx.arc(...to(m.x, m.z), 3, 0, 6.3);
      ctx.fill();
    }
    ctx.strokeStyle = '#ffd23f';
    ctx.lineWidth = 2;
    ctx.strokeRect(size / 2 - 5, size / 2 - 5, 10, 10);
  }, [base, world, view?.x, view?.z, span, size, marks, world.version, rail]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="minimap">
      <canvas ref={ref} style={{ width: size, height: size }} role="img" aria-label="Chart of the surroundings. Click to travel there." data-testid="mini-chart" onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        onJump(wrapX(view.x + ((e.clientX - r.left) / r.width - 0.5) * span), view.z + ((e.clientY - r.top) / r.height - 0.5) * span);
      }} />
    </div>
  );
}

export default function WorldExplore({ rec, start = 'resume', settings, onExit, onOpenSettings }) {
  const worldRef = useRef(null);
  const simRef = useRef(null);
  const storeRef = useRef(null);
  const viewRef = useRef({ x: 0, z: 0, dist: 2000 });
  const originRef = useRef({ x: 0, z: 0 });
  const apiRef = useRef(null);
  const globeApi = useRef(null);
  const statsRef = useRef({});
  const nearRef = useRef({ people: [], vehicles: [], boats: [], herds: [] });
  const clockRef = useRef(0);
  const bearingRef = useRef(0);
  const playRef = useRef({ paused: false, rate: SPEEDS[DEFAULT_SPEED].rate });
  const modeRef = useRef('loading');
  const journey = useRef(0);
  const dataRef = useRef({ placemarks: rec.placemarks ?? [], tours: rec.tours ?? [], favourites: rec.favourites ?? [], recents: rec.recents ?? [] });
  const savedOverlay = useRef(validOverlay(rec.overlay) ? rec.overlay : emptyOverlay());
  const reduced = prefersReducedMotion(settings);
  const reducedRef = useRef(reduced);
  reducedRef.current = reduced;

  const [mode, setModeState] = useState('loading'); // loading | orbit | surface
  const [surfaceKey, setSurfaceKey] = useState(0);
  const [surfaceReady, setSurfaceReady] = useState(false);
  const [initial, setInitial] = useState(null);
  const [globeInitial] = useState(() => rec.resume?.orbit ?? null);
  const [paused, setPaused] = useState(false);
  const [speedIdx, setSpeedIdx] = useState(DEFAULT_SPEED);
  const [panel, setPanel] = useState(null);
  const [selection, setSelection] = useState(null); // {type: resident|vehicle|herd|place, id}
  const [follow, setFollow] = useState(null);
  const [street, setStreet] = useState(false);
  const [layers, setLayers] = useState({ labels: true, marks: true, rail: true, mini: true, readout: true, stats: true });
  const shell = useShell();
  const prevPanel = useRef(null);
  const selectionRef = useRef(null);
  const [pick, setPick] = useState(null);
  const [snap, setSnap] = useState(null);
  const [toast, setToast] = useState(null);
  const [tour, setTour] = useState(null);
  const [tourDraft, setTourDraft] = useState([]);
  const [prompt, setPrompt] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const [help, setHelp] = useState(false);
  const [error, setError] = useState(null);
  const [edit, setEdit] = useState(null); // { drawing, draft: [pts], undo: [overlays], redo: [], dirty, playtest: {t}|null }
  const [, setTick] = useState(0);
  const bump = useCallback(() => setTick((n) => n + 1), []);
  const setMode = useCallback((m) => {
    modeRef.current = m;
    setModeState(m);
  }, []);

  // ---------------------------------------------------------------- boot: the whole planet's structure, once
  useEffect(() => {
    let cancelled = false;
    (async () => {
      await sleep(30);
      const manifest = buildManifest(rec.seed);
      const world = new World(manifest, savedOverlay.current);
      const sim = new WorldSim(world, rec.sim ?? {});
      worldRef.current = world;
      simRef.current = sim;
      storeRef.current = new TileStore(world, sim);
      clockRef.current = sim.t;
      if (cancelled) return;
      const resume = start === 'resume' ? rec.resume : null;
      if (resume?.follow) {
        setSelection(resume.follow);
        setFollow(resume.follow);
      }
      if (resume?.mode === 'surface') {
        setInitial(resume.view);
        setSurfaceKey((k) => k + 1);
        statsRef.current = { t0: performance.now() };
        const token = ++journey.current;
        setMode('surface');
        waitFor(() => statsRef.current.first, 15000).then(() => {
          if (token !== journey.current) return;
          statsRef.current.firstPlayableMs = Math.round((statsRef.current.first ?? performance.now()) - statsRef.current.t0);
          setSurfaceReady(true);
        });
      } else setMode('orbit');
    })().catch((err) => {
      console.error(err);
      setError(String(err?.message ?? err));
    });
    return () => {
      cancelled = true;
      journey.current++;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // one clock for everything, in orbit or on the ground
  useEffect(() => {
    if (mode === 'loading') return undefined;
    let raf;
    let last = performance.now();
    const tick = (now) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (!playRef.current.paused) simRef.current.advance(dt * playRef.current.rate);
      clockRef.current = simRef.current.t;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [mode === 'loading']); // eslint-disable-line react-hooks/exhaustive-deps

  // selecting something opens its details in the dock; closing them returns to the panel that was open
  useEffect(() => {
    if (selection) {
      setPanel((p) => {
        if (p !== 'inspect') prevPanel.current = p;
        return 'inspect';
      });
      shell.setSheet('open');
    } else setPanel((p) => (p === 'inspect' ? prevPanel.current ?? null : p));
  }, [selection?.type, selection?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  selectionRef.current = selection ? { ...selection, follow: follow?.id ?? null } : null;
  const world = worldRef.current;
  const sim = simRef.current;

  const resumePoint = useCallback(() => {
    const f = follow ? { type: follow.type, id: follow.id } : null;
    if (modeRef.current === 'surface' && apiRef.current) return { mode: 'surface', view: apiRef.current.getView(), follow: f };
    if (modeRef.current === 'orbit' && globeApi.current) return { mode: 'orbit', orbit: globeApi.current.getView() };
    return undefined;
  }, [follow]);

  const save = useCallback(async (extra = {}) => {
    const s = simRef.current;
    if (!s) return;
    const patch = { clock: s.t, sim: edit?.playtest ? { ...s.serialize(), t: edit.playtest.t } : s.serialize(), lastPlayed: Date.now(), overlay: savedOverlay.current, ...dataRef.current, ...extra };
    const r = resumePoint();
    if (r) patch.resume = r;
    try {
      if (!(await lib.patchWorld(rec.id, patch))) await lib.putWorld({ ...rec, ...patch });
      await lib.setMeta('lastWorld', rec.id);
    } catch (err) {
      setToast(`Couldn’t save: ${err.message}`);
    }
  }, [rec, resumePoint, edit]);

  useEffect(() => {
    if (mode === 'loading') return undefined;
    const id = setInterval(save, 10000);
    const hide = () => document.visibilityState === 'hidden' && save();
    document.addEventListener('visibilitychange', hide);
    window.addEventListener('pagehide', save);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', hide);
      window.removeEventListener('pagehide', save);
    };
  }, [mode, save]);

  // ---------------------------------------------------------------- orbit ↔ surface: the same place at a different height
  const land = useCallback(async (x, z, { dist = 1400, from = null } = {}) => {
    const token = ++journey.current;
    setPick(null);
    setSurfaceReady(false);
    audio.play('descend', { volume: 0.6, gap: 1 });
    statsRef.current = { t0: performance.now() };
    const high = reducedRef.current ? dist : Math.max(dist, Math.min(26000, from ?? 16000));
    setInitial({ x: wrapX(x), z, dist: high, polar: high > 6000 ? 0.12 : 0.95 });
    setSurfaceKey((k) => k + 1);
    setMode('surface');
    // the globe stays on screen underneath until the first terrain is in place: no blank frame
    await waitFor(() => statsRef.current.first, 15000);
    if (token !== journey.current) return;
    statsRef.current.firstPlayableMs = Math.round(statsRef.current.first - statsRef.current.t0);
    setSurfaceReady(true);
    if (high > dist) apiRef.current?.flyTo(x, z, dist, { polar: 0.95 });
  }, [setMode]);

  const toOrbit = useCallback(async () => {
    if (modeRef.current !== 'surface') return;
    journey.current++;
    const v = apiRef.current?.getView() ?? viewRef.current;
    const g = toLatLon(v.x, v.z);
    setFollow(null);
    setStreet(false);
    setSelection(null);
    setMode('orbit');
    setSurfaceReady(false);
    setPick({ ...g, x: v.x, z: v.z });
    const api = await waitFor(() => globeApi.current);
    // same spot, same scale: the globe appears at the height the surface camera had reached
    api?.setView({ lat: g.lat, lon: g.lon, alt: Math.max(1.14, Math.min(2.2, 1 + (v.dist * Math.cos((g.lat * Math.PI) / 180)) / R)) });
    api?.flyTo({ lat: g.lat, lon: g.lon, alt: 2.3 }, { duration: 1.8 });
  }, [setMode]);

  const describe = useCallback((x, z) => {
    const w = worldRef.current;
    const s = w.sample(x, z);
    const near = w.nearestSettlement(x, z);
    return { x: wrapX(x), z, ...toLatLon(x, z), elevation: s.elevation, biome: BIOME_NAMES[s.biome], near: near ? { name: near.s.name, kind: near.s.kind, d: near.d, id: near.s.id, radius: near.s.radius } : null, road: s.road?.name ?? null, river: s.river?.name ?? null };
  }, []);

  // ---------------------------------------------------------------- HUD snapshot
  useEffect(() => {
    if (mode === 'loading') return undefined;
    const update = () => {
      const s = simRef.current;
      const w = worldRef.current;
      const v = viewRef.current;
      let info = null;
      if (selection?.type === 'resident') {
        const r = s.resident(selection.id);
        info = r ? { ...s.info(r), kind: 'resident' } : null;
      } else if (selection?.type === 'vehicle') {
        const [kind, id] = selection.id.split(':');
        const a = kind === 'van' ? s.van(w.roadById[id]) : s.boat(s.plan(id));
        info = a ? { ...a, kind: 'vehicle' } : null;
      } else if (selection?.type === 'herd') info = nearRef.current.herds.find((h) => h.id === selection.id) ?? null;
      else if (selection?.type === 'train') {
        const tr = s.train();
        const seen = (nearRef.current.trains ?? []).find((q) => q.id === selection.id);
        info = tr ? { ...tr, kind: 'train', aboard: seen ? seen.passengers.length : null, passengers: seen ? seen.passengers.slice(0, 8).map((p) => ({ id: p.id, name: p.name })) : [], local: formatClock(s.localTime(tr.x)) } : null;
      } else if (selection?.type === 'station') {
        const st = s.station(selection.id, s.t, 5);
        info = st ? { ...st, kind: 'station', coord: formatCoord(st.x, st.z) } : null;
      }
      else if (selection?.type === 'place') {
        const site = w.byId[selection.id];
        const plan = s.plan(site.id);
        info = {
          kind: 'place', id: site.id, name: site.name, label: KIND[site.kind], climate: site.climate, coastal: site.coastal, biome: site.biome, coord: formatCoord(site.x, site.z), x: site.x, z: site.z,
          residents: plan.residents.length, buildings: plan.lots.length, commuters: plan.residents.filter((q) => q.role === 'commuter').length, harbour: !!plan.harbour?.route,
          roads: site.roads.map((id) => w.roadById[id]).map((rd) => ({ id: rd.id, to: w.byId[rd.a === site.id ? rd.b : rd.a], km: rd.length / 1000 })),
        };
      }
      // what you hear follows where you are: the same sample the status strip shows
      if (modeRef.current === 'surface') {
        const smp = w.sample(v.x, v.z);
        let wet = smp.elevation < 0 ? 4 : 0;
        for (let k = 0; k < 8; k++) if (w.height(v.x + Math.cos(k * 0.785) * 320, v.z + Math.sin(k * 0.785) * 320) < 0) wet++;
        const near = w.nearestSettlement(v.x, v.z);
        const hour = (((s.t + tzOf(v.x)) % DAY) + DAY) % DAY / 3600;
        const wx = s.weatherAt(v.x, v.z).state;
        const f = follow?.type === 'resident' ? s.stateOf(s.resident(follow.id)) : null;
        audio.setMix(ambientMix({
          mode: 'surface', dist: v.street ? 60 : v.dist, biome: BIOME_NAMES[smp.biome], elevation: smp.elevation, water: Math.min(1, wet / 4),
          town: near && !near.s.remote ? Math.max(0, Math.min(1, 1.3 - near.d / near.s.radius)) : 0, weather: wx,
          driving: !!(f && f.moving && (f.mode === 'drive' || f.mode === 'train')) || follow?.type === 'vehicle' || follow?.type === 'train', night: hour < 5.5 || hour > 20.5,
        }));
        if (wx === 'storm' && Math.random() < 0.03) audio.play('thunder', { volume: 0.5 + Math.random() * 0.4, gap: 9, rate: 0.85 + Math.random() * 0.3 });
      } else audio.setMix(ambientMix({ mode: 'orbit' }));
      setSnap({
        t: s.t, local: s.localTime(modeRef.current === 'orbit' && globeApi.current ? fromLatLon(0, globeApi.current.getView().lon).x : v.x), view: { ...v }, status: modeRef.current === 'surface' ? s.status(v.x, v.z) : null, here: modeRef.current === 'surface' ? describe(v.x, v.z) : null,
        info, infoKey: selection ? `${selection.type}:${selection.id}` : null, stats: { tiles: statsRef.current.tiles, chunks: statsRef.current.chunks, queue: modeRef.current === 'surface' ? statsRef.current.queue ?? 0 : 0 },
        counts: { people: nearRef.current.people.length, vehicles: nearRef.current.vehicles.length, herds: nearRef.current.herds.length },
      });
    };
    update();
    const id = setInterval(update, 250);
    return () => clearInterval(id);
  }, [mode, selection, describe, follow]);

  useEffect(() => () => audio.setMix(ambientMix({ mode: 'orbit' })), []); // leaving the planet: ambience fades out

  useEffect(() => {
    if (!toast) return undefined;
    const id = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(id);
  }, [toast]);

  const setPlay = useCallback((p) => {
    playRef.current.paused = p;
    setPaused(p);
  }, []);
  const setSpeed = useCallback((i) => {
    playRef.current.rate = SPEEDS[i].rate;
    playRef.current.paused = false;
    setSpeedIdx(i);
    setPaused(false);
  }, []);

  // ---------------------------------------------------------------- following
  const followTarget = useMemo(() => {
    if (!follow || !sim) return null;
    return {
      get: () => {
        const s = simRef.current;
        if (follow.type === 'resident') {
          const r = s.resident(follow.id);
          return r ? s.stateOf(r) : null;
        }
        if (follow.type === 'vehicle') {
          const [kind, id] = follow.id.split(':');
          return kind === 'van' ? s.van(worldRef.current.roadById[id]) : s.boat(s.plan(id));
        }
        if (follow.type === 'train') return s.train();
        return nearRef.current.herds.find((h) => h.id === follow.id) ?? null;
      },
    };
  }, [follow, sim]);

  const selectedTag = selection && snap?.info && snap.infoKey === `${selection.type}:${selection.id}` && selection.type !== 'place' && selection.type !== 'station' ? { id: selection.id, name: snap.info.name, x: snap.info.x ?? 0, z: snap.info.z ?? 0 } : null;
  if (selectedTag && follow && followTarget) {
    const p = followTarget.get();
    if (p) Object.assign(selectedTag, { x: p.x, z: p.z, y: p.y });
  } else if (selectedTag && selection.type === 'resident' && sim) {
    const r = sim.resident(selection.id);
    if (r) Object.assign(selectedTag, sim.stateOf(r), { id: selection.id, name: r.name });
  }

  // ---------------------------------------------------------------- travel shortcuts: search, tours, placemarks
  const entries = useMemo(() => {
    if (!world) return [];
    const m = world.m;
    const where = (s) => `${s.climate}${s.coastal ? ' coast' : s.river ? ' river valley' : ' interior'}`;
    return [
      ...m.settlements.map((s) => ({ key: s.id, name: s.name, type: s.kind === 'city' || s.kind === 'town' ? 'city' : s.remote ? 'landmark' : 'neighbourhood', typeLabel: KIND[s.kind], regionName: where(s), x: s.x, z: s.z, zoom: s.kind === 'city' ? 1300 : s.remote ? 320 : 800, site: s.id })),
      ...(world.rail?.stations ?? []).map((st) => ({ key: `station:${st.id}`, name: st.name, type: 'station', typeLabel: 'Railway station', regionName: world.rail.name, x: st.x, z: st.z, zoom: 420, station: st.id })),
      ...m.volcanoes.map((v) => ({ key: v.id, name: v.name, type: 'landmark', typeLabel: 'Volcano', regionName: formatCoord(v.x, v.z), x: v.x, z: v.z, zoom: 3200 })),
      ...m.rivers.map((r) => ({ key: r.id, name: r.name, type: 'landmark', typeLabel: 'River', regionName: formatCoord(r.pts[0].x, r.pts[0].z), x: r.pts[Math.floor(r.pts.length / 2)].x, z: r.pts[Math.floor(r.pts.length / 2)].z, zoom: 1800 })),
      ...dataRef.current.placemarks.map((p) => ({ key: `m:${p.id}`, name: p.name, type: 'marker', typeLabel: 'Your placemark', regionName: formatCoord(p.x, p.z), x: p.x, z: p.z, zoom: 500, markerId: p.id })),
    ];
  }, [world, dataRef.current.placemarks]); // eslint-disable-line react-hooks/exhaustive-deps

  const goTo = useCallback(async (entry, { record = true } = {}) => {
    if (record && !entry.transient) {
      const slim = { key: entry.key, name: entry.name, type: entry.type, typeLabel: entry.typeLabel, regionName: entry.regionName, x: entry.x, z: entry.z, zoom: entry.zoom, site: entry.site };
      dataRef.current.recents = [slim, ...dataRef.current.recents.filter((r) => r.key !== entry.key)].slice(0, 8);
      bump();
    }
    if (isPhone()) setPanel(null);
    setFollow(null);
    setStreet(false);
    if (entry.station) setSelection({ type: 'station', id: entry.station });
    else if (entry.site) setSelection({ type: 'place', id: entry.site });
    if (modeRef.current === 'orbit') {
      const g = toLatLon(entry.x, entry.z);
      const token = ++journey.current;
      const ok = await globeApi.current?.flyTo({ lat: g.lat, lon: g.lon, alt: 1.22 }, { duration: 2 });
      if (token !== journey.current || ok === false) return;
      await land(entry.x, entry.z, { dist: entry.zoom ?? 900, from: 12000 });
    } else {
      journey.current++;
      await apiRef.current?.flyTo(entry.x, entry.z, entry.zoom ?? 900);
    }
  }, [bump, land]);

  const tours = useMemo(() => {
    if (!world) return [];
    const m = world.m;
    // the shipped tour is derived from the world itself: a coastal town, the road out of it, and its neighbour
    const a = m.settlements.find((s) => !s.remote && s.coastal && s.roads.length && s.kind !== 'village') ?? m.settlements.find((s) => s.roads.length);
    const road = a ? world.roadById[a.roads[0]] : null;
    const b = road ? world.byId[road.a === a.id ? road.b : road.a] : null;
    const builtin = [];
    if (a && b) {
      const g = toLatLon(a.x, a.z);
      const mid = road.pts[Math.floor(road.pts.length / 2)];
      builtin.push({
        id: 'default', name: `First light: ${a.name} to ${b.name}`, builtin: true,
        stops: [
          { view: 'orbit', label: 'The planet from orbit', lat: g.lat + 12, lon: g.lon - 18, alt: 2.5, dwell: 4 },
          { view: 'surface', label: `${a.name} — ${KIND[a.kind].toLowerCase()} on the ${a.climate} coast`, x: a.x, z: a.z, dist: 1100, dwell: 6 },
          { view: 'surface', label: `Open country on the ${road.name}`, x: mid.x, z: mid.z, dist: 1500, dwell: 6 },
          { view: 'surface', label: `${b.name} — the far end of the road`, x: b.x, z: b.z, dist: 900, dwell: 6 },
        ],
      });
    }
    return [...builtin, ...dataRef.current.tours];
  }, [world, dataRef.current.tours]); // eslint-disable-line react-hooks/exhaustive-deps

  const stopTour = useCallback((msg = null) => {
    journey.current++;
    apiRef.current?.cancel();
    globeApi.current?.cancel();
    setTour(null);
    if (msg) setToast(msg);
  }, []);

  const playTour = useCallback(async (t) => {
    const token = ++journey.current;
    const alive = () => token === journey.current;
    setFollow(null);
    setStreet(false);
    if (isPhone()) setPanel(null);
    for (let k = 0; k < t.stops.length && alive(); k++) {
      const stop = t.stops[k];
      setTour({ id: t.id, name: t.name, k, n: t.stops.length, label: stop.label });
      if (stop.view === 'orbit') {
        if (modeRef.current === 'surface') {
          setMode('orbit');
          setSurfaceReady(false);
        }
        const api = await waitFor(() => globeApi.current);
        if (!alive()) break;
        await api?.flyTo({ lat: stop.lat, lon: stop.lon, alt: stop.alt ?? 2.4 }, { duration: 2.4 });
      } else if (modeRef.current === 'orbit') {
        const g = toLatLon(stop.x, stop.z);
        await globeApi.current?.flyTo({ lat: g.lat, lon: g.lon, alt: 1.22 }, { duration: 2 });
        if (!alive()) break;
        setPick(null);
        setSurfaceReady(false);
        statsRef.current = { t0: performance.now() };
        setInitial({ x: stop.x, z: stop.z, dist: reducedRef.current ? stop.dist : 14000, polar: reducedRef.current ? 0.95 : 0.12 });
        setSurfaceKey((n) => n + 1);
        setMode('surface');
        await waitFor(() => statsRef.current.first, 15000);
        if (!alive()) break;
        setSurfaceReady(true);
        await apiRef.current?.flyTo(stop.x, stop.z, stop.dist, { polar: 0.95 });
      } else await apiRef.current?.flyTo(stop.x, stop.z, stop.dist, { polar: stop.polar ?? 0.95 });
      const until = performance.now() + (stop.dwell ?? 5) * 1000;
      while (alive() && performance.now() < until) await sleep(150);
    }
    if (alive()) {
      setTour(null);
      setToast(`Tour finished: ${t.name}`);
    }
  }, [setMode]);

  // ---------------------------------------------------------------- editing roads on the planet
  const applyOverlay = useCallback((overlay) => {
    worldRef.current.setOverlay(overlay);
    simRef.current.trips.clear();
    bump();
  }, [bump]);

  const startEdit = useCallback(() => {
    setEdit({ drawing: true, draft: [], undo: [], redo: [], current: worldRef.current.overlay, dirty: false, playtest: null, note: 'Tap the ground to start a road. Ends join towns and roads they touch.' });
    setPanel('edit');
    setFollow(null);
    setStreet(false);
    setSelection(null);
  }, []);

  const groundTap = useCallback((p) => {
    if (!edit?.drawing || edit.playtest) {
      // no tool: tapping inside a settlement opens it
      const st = simRef.current.stationNear?.(p.x, p.z, 110);
      const near = worldRef.current.nearestSettlement(p.x, p.z);
      if (st) setSelection({ type: 'station', id: st.id });
      else if (near && near.d < near.s.radius + 40) setSelection({ type: 'place', id: near.s.id });
      else setSelection(null);
      return;
    }
    const w = worldRef.current;
    const snapTo = snapTarget(w, p.x, p.z);
    const pt = snapTo ? { x: snapTo.x, z: snapTo.z, snap: snapTo.name } : { x: p.x, z: p.z };
    const last = edit.draft.at(-1);
    if (last) {
      const c = checkRoadSegment(w, last, pt);
      if (!c.ok) {
        setEdit({ ...edit, note: c.reason, bad: true });
        return;
      }
      audio.play('place', { volume: 0.7 });
      setEdit({ ...edit, draft: [...edit.draft, pt], bad: false, note: `${edit.draft.length + 1} points${c.reason ? ` · ${c.reason}` : ''}${snapTo ? ` · joined to ${snapTo.name}` : ''}. Finish to build it.` });
    } else if (w.heightNoRoads(pt.x, pt.z) < 0.3) setEdit({ ...edit, note: 'Start on dry land', bad: true });
    else {
      audio.play('place', { volume: 0.7 });
      setEdit({ ...edit, draft: [pt], bad: false, note: snapTo ? `Joined to ${snapTo.name}. Tap the next point.` : 'Tap the next point.' });
    }
  }, [edit]);

  const tapRef = useRef(null);
  tapRef.current = { onPickAgent: edit?.drawing && !edit.playtest ? null : (kind, a) => setSelection({ type: kind, id: a.id }), onGround: groundTap };

  const finishRoad = useCallback(() => {
    if (!edit || edit.draft.length < 2) return;
    try {
      const res = addRoad(worldRef.current, edit.current, edit.draft);
      applyOverlay(res.overlay);
      const crossed = chunksOf(res.road).length;
      setEdit({ ...edit, draft: [], undo: [...edit.undo, edit.current], redo: [], current: res.overlay, dirty: true, bad: false, last: res.road.id, note: `${res.road.name} built: it crosses ${crossed} chunk${crossed === 1 ? '' : 's'} and is part of the terrain and the route network in every one.` });
    } catch (err) {
      setEdit({ ...edit, note: err.message, bad: true });
    }
  }, [edit, applyOverlay]);

  const editStep = useCallback((dir) => {
    if (!edit) return;
    const from = dir < 0 ? edit.undo : edit.redo;
    if (!from.length) return;
    const next = from.at(-1);
    applyOverlay(next);
    setEdit({ ...edit, draft: [], current: next, undo: dir < 0 ? edit.undo.slice(0, -1) : [...edit.undo, edit.current], redo: dir < 0 ? [...edit.redo, edit.current] : edit.redo.slice(0, -1), dirty: JSON.stringify(next) !== JSON.stringify(savedOverlay.current), note: dir < 0 ? 'Undone' : 'Redone', bad: false });
  }, [edit, applyOverlay]);

  const endEdit = useCallback((keep) => {
    if (!edit) return;
    if (edit.playtest) simRef.current.t = edit.playtest.t;
    if (keep) {
      savedOverlay.current = edit.current;
      save({ overlay: edit.current });
      setToast(`Saved ${edit.current.roads.length} edited road${edit.current.roads.length === 1 ? '' : 's'} to this world`);
    } else if (JSON.stringify(edit.current) !== JSON.stringify(savedOverlay.current)) {
      applyOverlay(savedOverlay.current);
      setToast('Unsaved road edits discarded');
    }
    setEdit(null);
    setPanel(null);
  }, [edit, applyOverlay, save]);

  const exit = useCallback(async () => {
    journey.current++;
    if (edit && JSON.stringify(edit.current) !== JSON.stringify(savedOverlay.current)) applyOverlay(savedOverlay.current);
    if (edit?.playtest) simRef.current.t = edit.playtest.t;
    await save(rec.thumbnail ? {} : { thumbnail: worldThumbnail(worldRef.current.m) });
    onExit?.();
  }, [edit, applyOverlay, save, rec.thumbnail, onExit]);

  // ---------------------------------------------------------------- keyboard
  useEffect(() => {
    const onKey = (e) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement) {
        if (e.key === 'Escape') e.target.blur();
        return;
      }
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'z' && edit) {
        e.preventDefault();
        editStep(e.shiftKey ? 1 : -1);
        return;
      }
      if (mod || e.altKey) return;
      if (e.key === ' ') {
        e.preventDefault();
        setPlay(!playRef.current.paused);
      } else if (e.key >= '1' && e.key <= String(SPEEDS.length)) setSpeed(Number(e.key) - 1);
      else if (e.key === '/') {
        e.preventDefault();
        setPanel('search');
      } else if (e.key === '?') setHelp((h) => !h);
      else if (e.key === 'Enter' && edit?.draft.length > 1) finishRoad();
      else if (e.key.toLowerCase() === 't' && modeRef.current === 'surface') setStreet((v) => !v);
      else if (e.key.toLowerCase() === 'o' && modeRef.current === 'surface') toOrbit();
      else if (e.key === 'Escape') {
        if (help) setHelp(false);
        else if (prompt) setPrompt(null);
        else if (confirm) setConfirm(null);
        else if (tour) stopTour('Tour stopped');
        else if (edit?.draft.length) setEdit({ ...edit, draft: [], note: 'Road cancelled', bad: false });
        else if (street) setStreet(false);
        else if (follow) setFollow(null);
        else if (selection) setSelection(null);
        else setPanel(null); // last of all, Escape puts the panel away
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [edit, editStep, finishRoad, follow, street, tour, help, prompt, confirm, setPlay, setSpeed, stopTour, toOrbit, selection, panel]);

  // test / debugging hook
  useEffect(() => {
    window.__world = {
      get world() {
        return worldRef.current;
      },
      get sim() {
        return simRef.current;
      },
      get store() {
        return storeRef.current;
      },
      get mode() {
        return modeRef.current;
      },
      get api() {
        return apiRef.current;
      },
      get globe() {
        return globeApi.current;
      },
      get stats() {
        return { ...statsRef.current };
      },
      get near() {
        return nearRef.current;
      },
      get edit() {
        return edit;
      },
      view: () => ({ ...viewRef.current }),
      resetStats: () => Object.assign(statsRef.current, { frames: 0, frameMs: 0, maxFrameMs: 0, longFrames: 0, maxBuildMs: 0 }),
      land: (x, z, dist) => land(x, z, { dist }),
      chunkId, toLatLon, fromLatLon, save, checkRoad: (a, b) => checkRoadSegment(worldRef.current, a, b), snap: (x, z) => snapTarget(worldRef.current, x, z),
      state: (id) => simRef.current.stateOf(simRef.current.resident(id)),
      get selection() {
        return selectionRef.current;
      },
    };
    return () => {
      delete window.__world;
    };
  }, [land, save, edit]);

  const planet = useMemo(() => {
    if (!world) return null;
    const m = world.m;
    return {
      hash: m.hash, seed: m.seed, paint: (c, w, o) => paintWorld(m, c, w, o),
      regions: m.settlements.filter((s) => s.kind === 'city' || s.kind === 'town').map((s) => ({ id: s.id, name: s.name, lat: s.lat, lon: s.lon, vec: latLonToVec(s.lat, s.lon), blurb: `${KIND[s.kind]} · ${s.climate}${s.coastal ? ' coast' : ''}`, x: s.x, z: s.z })),
    };
  }, [world]);

  if (error) return <div className="fallback" role="alert"><h1>Something went wrong</h1><p>{error}</p><button className="btn primary" onClick={onExit}>Back to the start screen</button></div>;
  if (mode === 'loading' || !world || !planet) return <div className="loading" role="status">Raising continents, tracing rivers, founding towns…</div>;

  const t = snap?.local ?? sim.localTime(viewRef.current.x);
  const info = selection && snap?.infoKey === `${selection.type}:${selection.id}` ? snap.info : null;
  // the badge keeps the name even after their panel is closed
  const followName = !follow ? '' : follow.type === 'resident' ? sim.resident(follow.id)?.name ?? '…' : selection?.id === follow.id && info?.name ? info.name : follow.type === 'herd' ? 'a herd' : follow.type === 'train' ? sim.train()?.name ?? 'the train' : 'a vehicle';
  const here = snap?.here;
  const surface = mode === 'surface';
  const marks = dataRef.current.placemarks;
  const pickInfo = pick && !surface ? describe(pick.x, pick.z) : null;
  // the next resident to set out for this station: jump to the moment they leave, and go with them
  const followPassenger = (stationId) => {
    const st = world.rail.stationById[stationId];
    const next = sim.plan(st.settlement).residents.filter((r) => r.rail).map((r) => ({ r, tr: sim.nextTrip(r, sim.t, (q) => q.mode === 'rail' && (q.rail.from?.id ?? q.rail.from) === stationId) })).filter((q) => q.tr && q.tr.depWorld > sim.t - 5).sort((a, b) => a.tr.depWorld - b.tr.depWorld)[0];
    if (!next) {
      setToast('Nobody is about to travel from here');
      return;
    }
    setStreet(false);
    setSelection({ type: 'resident', id: next.r.id });
    setFollow({ type: 'resident', id: next.r.id });
    if (next.tr.depWorld > sim.t + 60) sim.t = next.tr.depWorld - 20;
    setToast(`Following ${next.r.name}: taking the ${next.tr.rail.time} train`);
  };
  const followCommuter = (siteId) => {
    const plan = sim.plan(siteId);
    const next = plan.residents.filter((r) => r.role === 'commuter').map((r) => ({ r, tr: sim.nextTrip(r, sim.t, (q) => q.mode === 'drive' && q.toSettlement !== siteId) })).filter((q) => q.tr).sort((a, b) => a.tr.depWorld - b.tr.depWorld)[0];
    if (!next) {
      setToast('Nobody here drives to another settlement');
      return;
    }
    setStreet(false);
    setSelection({ type: 'resident', id: next.r.id });
    setFollow({ type: 'resident', id: next.r.id });
    if (next.tr.depWorld > sim.t + 90) sim.t = next.tr.depWorld - 45; // jump to just before they leave
    setToast(`Following ${next.r.name}: ${next.tr.purpose.toLowerCase()}`);
  };

  const phone = isPhone();
  const sheetCovers = phone && !!panel && shell.sheet === 'open';
  const openPanel = (id) => {
    shell.setSheet('open');
    setPanel(panel === id ? null : id);
  };
  const addPlacemark = () => setPrompt({
            title: 'Save a placemark here', label: `Name (${formatCoord(viewRef.current.x, viewRef.current.z)})`, initial: here?.near && here.near.d < 600 ? here.near.name : `Placemark ${marks.length + 1}`, testid: 'placemark-name',
            onConfirm: (name) => {
              const v = viewRef.current;
              dataRef.current.placemarks = [...marks, { id: lib.newId('pm'), name, x: Math.round(v.x), z: Math.round(v.z), ...toLatLon(v.x, v.z) }];
              setPrompt(null);
              bump();
              audio.play('place', { volume: 0.7 });
              setToast(`Placemark “${name}” saved`);
              save();
            },
          });
  const selectedName = selection ? info?.name ?? 'Selected' : null;
  const railItems = [
    { id: 'search', icon: 'search', label: 'Search and places', short: 'Search', current: panel === 'search', onClick: () => openPanel('search'), testid: 'tool-search' },
    { id: 'layers', icon: 'layers', label: 'Layers', current: panel === 'layers', onClick: () => openPanel('layers'), testid: 'tool-layers' },
    { id: 'tours', icon: 'tours', label: 'Tours and placemarks', short: 'Tours', current: panel === 'tours', onClick: () => openPanel('tours'), testid: 'tool-tours' },
    surface && { id: 'edit', icon: 'roads', label: 'Edit roads', short: 'Roads', current: panel === 'edit', onClick: () => (edit ? openPanel('edit') : startEdit()), testid: 'tool-edit', badge: edit ? '•' : null, badgeTone: 'warn' },
    selection && { id: 'inspect', icon: 'selected', label: `Selected: ${selectedName}`, short: 'Selected', current: panel === 'inspect', onClick: () => openPanel('inspect'), testid: 'tool-inspect' },
    'spacer',
    'sep',
    { id: 'settings', icon: 'settings', label: 'Settings', onClick: onOpenSettings, testid: 'tool-settings' },
    !phone && { id: 'help', icon: 'keyboard', label: 'Controls and shortcuts', short: 'Help', onClick: () => setHelp(true), testid: 'tool-help' },
  ];

  return (
    <div className={`app world shell view-${mode} ${shell.collapsed ? 'rail-collapsed' : ''} ${panel ? 'has-dock' : ''} ${sheetCovers ? 'has-sheet' : ''} ${street ? 'street' : ''} ${edit ? 'editing' : ''} ${edit?.playtest ? 'playtest' : ''}`} data-view={mode} data-panel={panel ?? ''} data-ready={surface ? String(surfaceReady) : 'true'} data-testid="world-explore">
      <Rail
        label="Explore tools" items={railItems} collapsed={shell.collapsed} onToggle={() => shell.setCollapsed(!shell.collapsed)}
        brand={(
          <button className="rail-brand" onClick={() => openPanel('world')} aria-expanded={panel === 'world'} aria-label={`World menu: ${rec.name}`} data-tip={rec.name} data-testid="brand">
            <span className="logo" aria-hidden="true"><Logo /></span>
            <span className="brand-text"><strong>{rec.name}</strong><small data-testid="seed-label">seed: {rec.seed}</small></span>
          </button>
        )}
      />
      {panel && (
        <Dock sheet={shell.sheet} onSheet={shell.setSheet} label={panel === 'inspect' ? 'Selection' : 'Tool panel'}>
        {panel === 'search' && (
          <SearchPanel
            entries={entries} indexing={false} favourites={dataRef.current.favourites} recents={dataRef.current.recents} currentRegionId={null} world={null} featured={entries.filter((e) => e.typeLabel === 'City').slice(0, 6)}
            onGo={goTo}
            onFav={(e) => {
              const has = dataRef.current.favourites.some((f) => f.key === e.key);
              dataRef.current.favourites = has ? dataRef.current.favourites.filter((f) => f.key !== e.key) : [...dataRef.current.favourites, { key: e.key, name: e.name, type: e.type, typeLabel: e.typeLabel, regionName: e.regionName, x: e.x, z: e.z, zoom: e.zoom, site: e.site }];
              bump();
              save();
            }}
            onRemoveMarker={(e) => {
              dataRef.current.placemarks = marks.filter((p) => p.id !== e.markerId);
              bump();
              save();
            }}
            onAddPlacemark={() => setToast(surface ? 'Use the Placemark tool to mark where you are looking' : 'Land somewhere first, then use the Placemark tool')}
            onClose={() => setPanel(null)}
          />
        )}
        {panel === 'tours' && (
          <ToursPanel
            tours={tours} draft={tourDraft} playing={tour} canAddStop={!tour} onPlay={playTour} onStop={() => stopTour('Tour stopped')}
            onAddStop={() => {
              if (surface && apiRef.current) {
                const v = apiRef.current.getView();
                setTourDraft((d) => [...d, { view: 'surface', label: here?.near && here.near.d < 900 ? here.near.name : `${here?.biome ?? 'Somewhere'} at ${formatCoord(v.x, v.z)}`, x: v.x, z: v.z, dist: v.dist, polar: v.polar, dwell: 5 }]);
              } else if (globeApi.current) {
                const v = globeApi.current.getView();
                setTourDraft((d) => [...d, { view: 'orbit', label: `Orbit over ${v.lat.toFixed(1)}°, ${v.lon.toFixed(1)}°`, ...v, dwell: 4 }]);
              }
            }}
            onMoveStop={(k, d) => setTourDraft((l) => {
              const o = l.slice();
              [o[k], o[k + d]] = [o[k + d], o[k]];
              return o;
            })}
            onRemoveStop={(k) => setTourDraft((l) => l.filter((_, i) => i !== k))}
            onRenameStop={(k, label) => setTourDraft((l) => l.map((s, i) => (i === k ? { ...s, label } : s)))}
            onSaveDraft={(name) => {
              dataRef.current.tours = [...dataRef.current.tours, { id: lib.newId('tour'), name, stops: tourDraft }];
              setTourDraft([]);
              bump();
              save();
              setToast(`Tour “${name}” saved`);
            }}
            onDiscardDraft={() => setTourDraft([])}
            onDelete={(tr) => {
              dataRef.current.tours = dataRef.current.tours.filter((x) => x.id !== tr.id);
              bump();
              save();
            }}
            onClose={() => setPanel(null)}
          />
        )}
        {panel === 'edit' && edit && (
          <PanelShell title="Edit roads" subtitle="Changes are an overlay on this planet" onClose={() => setPanel(null)} labelledBy="edit-title" className="edit-panel">
            <p className={edit.bad ? 'warn-text' : 'muted'} data-testid="edit-note" role="status">{edit.note}</p>
            <div className="btn-row">
              <button className="btn primary small" onClick={finishRoad} disabled={edit.draft.length < 2 || !!edit.playtest} data-testid="road-finish">Finish road ({edit.draft.length} pts)</button>
              <button className="btn small" onClick={() => setEdit({ ...edit, draft: edit.draft.slice(0, -1) })} disabled={!edit.draft.length}>Undo point</button>
            </div>
            <div className="btn-row">
              <button className="btn small" onClick={() => editStep(-1)} disabled={!edit.undo.length || !!edit.playtest} data-testid="edit-undo"><Icon name="undo" /> Undo</button>
              <button className="btn small" onClick={() => editStep(1)} disabled={!edit.redo.length || !!edit.playtest} data-testid="edit-redo"><Icon name="redo" /> Redo</button>
              <button className="btn small" data-testid="edit-playtest" disabled={!!edit.playtest} onClick={() => {
                setEdit({ ...edit, drawing: false, draft: [], playtest: { t: simRef.current.t }, note: 'Playtesting: travel the road, follow traffic, change the time. The clock is restored when you stop.' });
                if (isPhone()) setPanel(null);
              }}><Icon name="play" /> Playtest</button>
            </div>
            <h3>Edited roads</h3>
            <ul className="people" data-testid="edit-roads">
              {edit.current.roads.map((r) => (
                <li key={r.id} className="result">
                  <button className="person place-btn" onClick={() => apiRef.current?.flyTo(r.pts[Math.floor(r.pts.length / 2)].x, r.pts[Math.floor(r.pts.length / 2)].z, 700)}>
                    <span className="name"><Icon name="roads" /> {r.name}</span>
                    <span className="detail">{km(world.roadById[r.id]?.length ?? 0)} · {chunksOf(r).length} chunks{r.a || r.b ? ` · joins ${[r.a, r.b].filter(Boolean).map((id) => world.byId[id].name).join(' and ')}` : ''}</span>
                  </button>
                  <button className="icon-btn" aria-label={`Remove ${r.name}`} disabled={!!edit.playtest} onClick={() => {
                    const next = removeRoad(edit.current, r.id);
                    applyOverlay(next);
                    setEdit({ ...edit, undo: [...edit.undo, edit.current], redo: [], current: next, dirty: true, note: `${r.name} removed`, bad: false });
                  }}><Icon name="trash" /></button>
                </li>
              ))}
            </ul>
            {!edit.current.roads.length && <p className="muted">No edits yet.</p>}
            <p className="muted save-state" data-testid="edit-status">{JSON.stringify(edit.current) === JSON.stringify(savedOverlay.current) ? 'Saved' : 'Unsaved edits'}</p>
            <div className="btn-row">
              <button className="btn primary" onClick={() => endEdit(true)} data-testid="edit-save"><Icon name="save" /> Save edits</button>
              <button className="btn" onClick={() => endEdit(false)} data-testid="edit-discard">Discard</button>
            </div>
            <p className="muted">Terrain, towns and people come from the seed. Your roads are stored separately and applied on top, in every chunk they cross.</p>
          </PanelShell>
        )}
        {panel === 'world' && (
          <PanelShell title={rec.name} subtitle={`Continuous planet · seed ${rec.seed}`} onClose={() => setPanel(null)} labelledBy="world-title" className="world-panel">
            <p className="muted">{world.m.settlements.filter((s) => !s.remote).length} settlements, {world.m.settlements.filter((s) => s.remote).length} remote outposts, {Math.round(world.roads.reduce((s, r) => s + r.length, 0) / 1000)} km of road, {world.m.rivers.length} rivers. Autosaves every 10 seconds.</p>
            <div className="btn-col">
              {surface && <button className="btn" onClick={() => {
                sim.forceStorm(viewRef.current.x, viewRef.current.z);
                setToast('A storm is building here');
              }}><Icon name="storm" /> Send a storm here</button>}
              {surface && snap?.status?.volcano && <button className="btn" onClick={() => {
                const v = world.m.volcanoes.find((q) => q.name === snap.status.volcano.name);
                sim.forceEruption(v);
                setToast(`${v.name} is about to erupt`);
              }}><Icon name="volcano" /> Wake {snap.status.volcano.name}</button>}
              <button className="btn" onClick={onOpenSettings}><Icon name="settings" /> Settings</button>
              <button className="btn" onClick={() => setHelp(true)}><Icon name="keyboard" /> Controls and shortcuts</button>
              <button className="btn primary" onClick={exit} data-testid="exit-home"><Icon name="back" /> Save and return to the start screen</button>
            </div>
          </PanelShell>
        )}
        {panel === 'layers' && (
          <PanelShell title="Layers" subtitle="What is shown over the world" onClose={() => setPanel(null)} labelledBy="layers-title" className="layers-panel">
            <h3 className="section-title">On the map</h3>
            <Toggle checked={layers.labels} onChange={(v) => setLayers({ ...layers, labels: v })} label="Place names" hint="Cities, towns, villages and volcanoes" testid="layer-labels" />
            <Toggle checked={layers.marks} onChange={(v) => setLayers({ ...layers, marks: v })} label="Your placemarks" hint={`${marks.length} saved`} testid="layer-marks" />
            {world.rail && <Toggle checked={layers.rail} onChange={(v) => setLayers({ ...layers, rail: v })} label="Railway" hint={`${world.rail.name}: the line on the small map and from afar, and station names`} testid="layer-rail" />}
            <h3 className="section-title">Around the view</h3>
            <Toggle checked={layers.mini} onChange={(v) => setLayers({ ...layers, mini: v })} label="Small map" hint="The chart in the corner; click it to travel" testid="layer-mini" />
            <Toggle checked={layers.readout} onChange={(v) => setLayers({ ...layers, readout: v })} label="Location readout" hint="Weather, ground, coordinates and nearest place" testid="layer-readout" />
            <Toggle checked={layers.stats} onChange={(v) => setLayers({ ...layers, stats: v })} label="Loading statistics" hint="How many terrain tiles and chunks are loaded" testid="layer-stats" />
            {surface && snap?.counts && <p className="empty" data-testid="layer-counts">Near you now: {snap.counts.people} people, {snap.counts.vehicles} vehicles, {snap.counts.herds} herds.</p>}
          </PanelShell>
        )}
        {panel === 'inspect' && info?.kind === 'resident' && (
          <PanelShell title={info.name} subtitle={`${info.role} · ${info.settlement}`} onClose={() => setSelection(null)} labelledBy="resident-title" className="inspector">
            <div className={`activity activity-${info.moving ? 'moving' : 'still'}`} data-testid="resident-activity">
              <span className="dot" style={{ background: info.mode === 'drive' ? '#2e86de' : '#e0a020' }} aria-hidden="true" />
              <div><strong>{info.activity}</strong>{info.moving && <p className="reason" data-testid="trip-progress">{Math.round(info.progress * 100)}% of the way · {Math.ceil(info.remaining / 60)} min to go</p>}</div>
            </div>
            <div className="follow-row">
              {follow?.id === info.id ? <button className="btn primary" onClick={() => setFollow(null)}>Stop following</button> : <button className="btn primary" data-testid="follow-btn" onClick={() => {
                setStreet(false);
                setFollow({ type: 'resident', id: info.id });
              }}>Follow {info.name.split(' ')[0]}</button>}
            </div>
            <dl className="facts">
              <dt>Lives in</dt><dd>{info.settlement}</dd>
              {info.work && <><dt>Works at</dt><dd>{info.work}</dd></>}
              <dt>Age</dt><dd>{info.age}</dd>
            </dl>
            <h3>Today</h3>
            <ul className="plan">{info.plan.map((p, k) => <li key={k} className={`plan-${p.state === 'now' ? 'started' : p.state}`}><span className="st"><Icon name={p.state === 'done' ? 'state-done' : p.state === 'now' ? 'state-now' : p.state === 'skipped' ? 'state-skipped' : 'state-later'} /></span><span className="time">{formatClock(p.at)}</span><span className="what">{p.text}</span></li>)}</ul>
          </PanelShell>
        )}
        {panel === 'inspect' && info?.kind === 'vehicle' && (
          <PanelShell title={info.name} subtitle={info.mode === 'boat' ? 'Boat' : 'Vehicle'} onClose={() => setSelection(null)} labelledBy="vehicle-title" className="inspector">
            <div className="activity" data-testid="vehicle-status"><span className="dot" style={{ background: '#2e86de' }} aria-hidden="true" /><div><strong>{info.activity}</strong></div></div>
            <div className="follow-row">{follow?.id === info.id ? <button className="btn primary" onClick={() => setFollow(null)}>Stop following</button> : <button className="btn primary" data-testid="follow-btn" onClick={() => setFollow({ type: 'vehicle', id: info.id })}>Follow</button>}</div>
          </PanelShell>
        )}
        {panel === 'inspect' && info?.kind === 'herd' && (
          <PanelShell title={info.name} subtitle={`${info.size} animals`} onClose={() => setSelection(null)} labelledBy="animal-title" className="inspector">
            <div className="activity" data-testid="animal-activity"><span className="dot" style={{ background: '#8b5a2b' }} aria-hidden="true" /><div><strong>{info.activity}</strong></div></div>
            <div className="follow-row">{follow?.id === info.id ? <button className="btn primary" onClick={() => setFollow(null)}>Stop following</button> : <button className="btn primary" onClick={() => setFollow({ type: 'herd', id: info.id })}>Follow the group</button>}</div>
          </PanelShell>
        )}
        {panel === 'inspect' && info?.kind === 'train' && (
          <PanelShell title={info.name} subtitle={info.lineName} onClose={() => setSelection(null)} labelledBy="train-title" className="inspector">
            <div className={`activity activity-${info.moving ? 'moving' : 'still'}`} data-testid="train-status">
              <span className="dot" style={{ background: '#1f3a5f' }} aria-hidden="true" />
              <div><strong>{info.activity}</strong>{info.inService && <p className="reason" data-testid="train-next">Next stop {info.nextStop?.name}{info.moving ? ` · ${Math.max(1, Math.ceil(info.eta / 60))} min` : info.departsAt ? ` · leaves ${formatClock(sim.localTime(info.x) + (info.departsAt - sim.t))}` : ''}</p>}</div>
            </div>
            <div className="follow-row">{follow?.id === info.id ? <button className="btn primary" onClick={() => setFollow(null)}>Stop following</button> : <button className="btn primary" data-testid="follow-btn" onClick={() => {
              setStreet(false);
              setFollow({ type: 'train', id: info.id });
            }}><Icon name="train" /> Follow the train</button>}</div>
            <dl className="facts" data-testid="train-facts">
              <dt>Going to</dt><dd>{info.destinationName ?? info.toName}</dd>
              <dt>From</dt><dd>{info.fromName}</dd>
              <dt>Speed</dt><dd>{Math.round(info.speed * 3.6)} km/h</dd>
              <dt>Cars</dt><dd>{info.cars.length}</dd>
              {info.aboard !== null && <><dt>Aboard</dt><dd data-testid="train-aboard">{info.aboard} passenger{info.aboard === 1 ? '' : 's'}</dd></>}
            </dl>
            {info.passengers.length > 0 && (
              <>
                <h3>Passengers</h3>
                <ul className="people">{info.passengers.map((p) => <li key={p.id}><button className="person place-btn" onClick={() => setSelection({ type: 'resident', id: p.id })}><span className="name"><Icon name="person" /> {p.name}</span></button></li>)}</ul>
              </>
            )}
            <h3>Stations</h3>
            <ul className="people">{world.rail.stations.map((st) => <li key={st.id}><button className="person place-btn" onClick={() => setSelection({ type: 'station', id: st.id })}><span className="name"><Icon name="train" /> {st.name}</span></button></li>)}</ul>
          </PanelShell>
        )}
        {panel === 'inspect' && info?.kind === 'station' && (
          <PanelShell title={info.name} subtitle={`${info.lineName} · ${info.town ?? ''}`} onClose={() => setSelection(null)} labelledBy="station-title" className="inspector">
            <div className="activity" data-testid="station-status">
              <span className="dot" style={{ background: info.train?.here ? '#3c9a6b' : '#1f3a5f' }} aria-hidden="true" />
              <div><strong>{info.train?.here ? (info.train.doorsOpen ? 'The train is at the platform, doors open' : 'The train is at the platform') : info.departures[0] ? `Next train leaves at ${info.departures[0].time} for ${info.departures[0].destinationName ?? info.departures[0].toName}` : 'No more trains today'}</strong><p className="reason">{info.waiting.length ? `${info.waiting.length} waiting on the platform` : 'Nobody waiting'}</p></div>
            </div>
            <div className="btn-row">
              <button className="btn primary" data-testid="follow-train" onClick={() => {
                setStreet(false);
                setSelection({ type: 'train', id: sim.train().id });
                setFollow({ type: 'train', id: sim.train().id });
              }}><Icon name="train" /> Follow the train</button>
              <button className="btn" data-testid="follow-passenger" onClick={() => followPassenger(info.id)}><Icon name="person" /> Follow the next passenger</button>
            </div>
            <h3>Departures</h3>
            <ul className="plan departures" data-testid="departures">
              {info.departures.map((d) => <li key={`${d.day}-${d.k}`} className="plan-later"><span className="st"><Icon name="clock" /></span><span className="time">{d.time}</span><span className="what">to {d.destinationName ?? d.toName} · arrives {d.arrivesTime}</span></li>)}
            </ul>
            <dl className="facts">
              <dt>Where</dt><dd>{info.coord}</dd>
              <dt>Line</dt><dd>{info.lineName}</dd>
            </dl>
            <button className="btn wide" onClick={() => goTo({ key: info.settlement, name: info.town, type: 'city', x: world.byId[info.settlement].x, z: world.byId[info.settlement].z, zoom: 800, site: info.settlement })}><Icon name="home" /> Go to {info.town}</button>
          </PanelShell>
        )}
        {panel === 'inspect' && info?.kind === 'place' && (
          <PanelShell title={info.name} subtitle={`${info.label} · ${info.climate}${info.coastal ? ' coast' : ''}`} onClose={() => setSelection(null)} labelledBy="place-title" className="inspector">
            <dl className="facts" data-testid="place-facts">
              <dt>Where</dt><dd>{info.coord}</dd>
              <dt>People</dt><dd>{info.residents} in {info.buildings} buildings</dd>
              <dt>Commuters</dt><dd>{info.commuters} drive to a neighbouring settlement</dd>
              {info.harbour && <><dt>Harbour</dt><dd>A boat works the bay</dd></>}
            </dl>
            <h3>Roads out</h3>
            <ul className="people">
              {info.roads.map((r) => <li key={r.id}><button className="person place-btn" data-testid={`road-to-${r.to.id}`} onClick={() => goTo({ key: r.to.id, name: r.to.name, type: 'city', typeLabel: KIND[r.to.kind], x: r.to.x, z: r.to.z, zoom: 800, site: r.to.id })}><span className="name">{r.to.name}</span><span className="detail">{KIND[r.to.kind]} · {r.km.toFixed(1)} km by road</span></button></li>)}
            </ul>
            {!info.roads.length && <p className="muted">No road reaches this place.</p>}
            {info.commuters > 0 && <button className="btn primary wide" data-testid="follow-commuter" onClick={() => followCommuter(info.id)}><Icon name="car" /> Follow the next commuter out of town</button>}
          </PanelShell>
        )}
        {panel === 'inspect' && !info && (
          <PanelShell title="Nothing selected" subtitle="Click a person, vehicle, boat, herd or town" onClose={() => setSelection(null)} labelledBy="inspect-empty-title" className="inspector">
            <p className="empty">The selection is out of view or still loading.</p>
          </PanelShell>
        )}
        </Dock>
      )}

      <div className="stage">
      <div className="canvas-wrap globe-layer" style={{ visibility: surface && surfaceReady ? 'hidden' : 'visible' }}>
        <Globe
          planet={planet} clockRef={clockRef} quality={settings.quality} sensitivity={settings.sensitivity} reducedMotion={reduced} apiRef={globeApi} initial={globeInitial}
          showLabels={layers.labels && settings.labels && !surface} placemarks={layers.marks ? marks : []} interactive={!surface} minAlt={1.09} descendAlt={1.13} pin={pick}
          onSelectRegion={(id) => {
            const s = world.byId[id];
            setPick({ ...toLatLon(s.x, s.z), x: s.x, z: s.z });
            globeApi.current?.flyTo({ lat: s.lat, lon: s.lon, alt: Math.min(1.6, globeApi.current.getView().alt) }, { duration: 1.2 });
          }}
          onPick={(g) => setPick({ ...g, ...fromLatLon(g.lat, g.lon) })}
          onDescend={(g) => {
            if (modeRef.current !== 'orbit') return;
            const p = fromLatLon(g.lat, g.lon);
            land(p.x, p.z, { dist: Math.min(20000, (0.13 * R) / Math.cos((g.lat * Math.PI) / 180)), from: 0 });
          }}
          onSelectPlacemark={(m) => goTo({ key: `m:${m.id}`, name: m.name, type: 'marker', x: m.x, z: m.z, zoom: 500, transient: true })}
        />
      </div>
      {surface && initial && (
        <div className="canvas-wrap surface-layer" style={{ opacity: surfaceReady ? 1 : 0 }} data-testid="canvas-wrap">
          <WorldScene
            key={surfaceKey} world={world} simRef={simRef} store={storeRef.current} viewRef={viewRef} originRef={originRef} apiRef={apiRef} statsRef={statsRef} nearRef={nearRef}
            quality={settings.quality} detailRadius={detailRadius(settings)} chunkFade={!reduced} sensitivity={settings.sensitivity} reducedMotion={reduced} initial={initial} follow={followTarget} street={street} showLabels={layers.labels && settings.labels} showRail={layers.rail}
            selected={selectedTag} marks={layers.marks ? marks : []} draft={edit?.draft ?? null} bearingRef={bearingRef}
            onUserInput={() => follow && null} onZoomOutLimit={toOrbit}
            onStreetExit={(msg) => {
              setStreet(false);
              if (msg) setToast(msg);
            }}
            tapRef={tapRef}
          />
        </div>
      )}


        <div className="stage-top">
        <div className="clock-card" role="group" aria-label="Time controls">
          <div className="clock">
            <span className="day" data-testid="clock-day">{DAY_NAMES[weekday(t)]}</span>
            <span className="time" data-testid="clock-time">{formatClock(t)}</span>
            <span className="phase">{surface ? 'Local time here · one clock everywhere' : 'Time at the centre of view'}</span>
          </div>
          <div className="speed">
            <button className={`btn icon ${paused ? 'on' : ''}`} onClick={() => setPlay(!paused)} aria-label={paused ? 'Play' : 'Pause'} aria-pressed={paused} data-testid="play-pause"><Icon name={paused ? 'play' : 'pause'} /></button>
            {SPEEDS.map((s, i) => <button key={s.id} className={`btn speed-btn ${!paused && speedIdx === i ? 'on' : ''}`} onClick={() => setSpeed(i)} aria-pressed={!paused && speedIdx === i} aria-label={`Speed ${s.label}`}>{s.label}</button>)}
          </div>
        </div>
      {surface && snap?.status && layers.readout && (
        <div className="status-strip" role="status" data-testid="status-strip">
          <span className={`chip wx wx-${snap.status.weather}`} data-testid="local-weather"><Icon name={snap.status.weather} /> {snap.status.weather}</span>
          <span className="chip" data-testid="here">{here ? `${here.biome}${here.elevation > 0 ? ` · ${Math.round(here.elevation)} m` : ` · ${Math.round(-here.elevation)} m deep`}` : ''}</span>
          <span className="chip" data-testid="coord">{formatCoord(snap.view.x, snap.view.z)}</span>
          {snap.status.near && <span className="chip" data-testid="near-place">{snap.status.near.d < 700 ? snap.status.near.name : `${snap.status.near.name} ${km(snap.status.near.d)}`}</span>}
          {snap.status.volcano && <span className={`chip volcano volcano-${snap.status.volcano.status}`}><Icon name="volcano" /> {snap.status.volcano.name} {snap.status.volcano.status}</span>}
          {layers.stats && <span className="chip" data-testid="chunk-count" title="Terrain tiles and detailed chunks loaded">{snap.stats.tiles ?? 0} tiles · {snap.stats.chunks ?? 0} chunks</span>}
          {snap.stats.queue > 0 && <span className="chip loading-chip" role="status" data-testid="chunk-loading"><span className="spinner small" aria-hidden="true" />Loading {snap.stats.queue} chunk{snap.stats.queue === 1 ? '' : 's'}…</span>}
        </div>
      )}

          <div className="quick" role="group" aria-label="Map actions">
            {surface && <button className="btn" onClick={addPlacemark} data-testid="tool-placemark" title="Save a placemark here"><span className="ico" aria-hidden="true"><Icon name="placemark" /></span><span className="txt">Placemark</span><span className="sr-only">Save a placemark here</span></button>}
            {surface && <button className={`btn ${street ? 'on' : ''}`} aria-pressed={street} onClick={() => {
              setFollow(null);
              setStreet(!street);
            }} data-testid="tool-street" title="Street level (T)"><span className="ico" aria-hidden="true"><Icon name="street" /></span><span className="txt">Street</span><span className="sr-only">level</span></button>}
            {surface && <button className="btn" onClick={toOrbit} data-testid="tool-orbit" title="Back to orbit (O)"><span className="ico" aria-hidden="true"><Icon name="orbit" /></span><span className="txt">Orbit</span><span className="sr-only">Back to orbit</span></button>}
          </div>
        </div>

        <div className="stage-notices">
          {toast && <div className="toast" role="status" data-testid="toast">{toast}</div>}
      {tour && (
        <div className="tour-bar" role="status" data-testid="tour-bar">
          <span className="tour-step">{tour.k + 1} / {tour.n}</span>
          <span className="tour-label"><small>{tour.name}</small><strong data-testid="tour-label">{tour.label}</strong></span>
          <button className="btn small" onClick={() => stopTour('Tour stopped')} data-testid="tour-exit">Exit tour</button>
        </div>
      )}
      {edit?.playtest && (
        <div className="playtest-bar" role="status" data-testid="playtest-bar">
          <span><strong>Playtesting your road edits.</strong> Nothing is saved until you press Save.</span>
          <button className="btn primary small" data-testid="playtest-exit" onClick={() => {
            simRef.current.t = edit.playtest.t;
            setStreet(false);
            setFollow(null);
            setEdit({ ...edit, playtest: null, drawing: true, note: 'Back to editing — the clock is where it was.' });
            setPanel('edit');
          }}><Icon name="back" /> Back to editing</button>
        </div>
      )}
      {follow && !street && !tour && (
        <div className="follow-badge" role="status">
          <span>Following <strong>{followName}</strong></span>
          <button className="btn small" onClick={() => setFollow(null)}>Stop following</button>
        </div>
      )}
      {street && (
        <div className="street-bar" role="group" aria-label="Street level controls" data-testid="street-bar">
          <span className="street-name" data-testid="street-name"><Icon name="street" /> {apiRef.current?.street.state()?.name || 'Street level'}</span>
          <button className="btn icon" onClick={() => apiRef.current?.street.turn(35)} aria-label="Turn left" title="Turn left"><Icon name="rotate-left" /></button>
          <button className="btn icon" onClick={() => apiRef.current?.street.move(1)} aria-label="Move forward" data-testid="street-forward"><Icon name="up" /></button>
          <button className="btn icon" onClick={() => apiRef.current?.street.move(-1)} aria-label="Move back"><Icon name="down" /></button>
          <button className="btn icon" onClick={() => apiRef.current?.street.turn(-35)} aria-label="Turn right" title="Turn right"><Icon name="rotate-right" /></button>
          <button className="btn primary small" onClick={() => setStreet(false)} data-testid="street-exit">Exit street level</button>
        </div>
      )}

      {!surface && pickInfo && !tour && (
        <div className="region-card" data-testid="pick-card">
          <div>
            <h2>{pickInfo.near && pickInfo.near.d < pickInfo.near.radius + 150 ? pickInfo.near.name : pickInfo.biome === 'ocean' ? 'Open sea' : `Unnamed ${pickInfo.biome}`}</h2>
            <p data-testid="pick-coord">{formatCoord(pickInfo.x, pickInfo.z)} · {pickInfo.elevation > 0 ? `${Math.round(pickInfo.elevation)} m above sea level` : `${Math.round(-pickInfo.elevation)} m deep`}</p>
            <p className="muted">{pickInfo.near ? `${km(pickInfo.near.d)} from ${pickInfo.near.name}` : ''}{pickInfo.road ? ` · on the ${pickInfo.road}` : ''}</p>
          </div>
          <div className="btn-col">
            <button className="btn primary" data-testid="land-here" onClick={() => {
              const g = toLatLon(pickInfo.x, pickInfo.z);
              const token = ++journey.current;
              globeApi.current?.flyTo({ lat: g.lat, lon: g.lon, alt: 1.2 }, { duration: 1.6 }).then((ok) => ok !== false && token === journey.current && land(pickInfo.x, pickInfo.z, { dist: 1500, from: 12000 }));
            }}>Land here <Icon name="down" /></button>
            <button className="btn small" onClick={() => setPick(null)}>Close</button>
          </div>
        </div>
      )}
      {!surface && !pickInfo && !tour && !panel && <div className="orbit-hint" role="note">Tap anywhere — land, coast or open sea — then “Land here”. Or just keep zooming in.</div>}

        </div>

      {surface && layers.mini && !sheetCovers && snap?.view && (
        <div className="map-dock"><MiniChart manifest={world.m} world={world} view={snap.view} marks={marks} rail={layers.rail ? world.rail : null} onJump={(x, z) => apiRef.current?.flyTo(x, z, Math.max(600, viewRef.current.dist))} /></div>
      )}
      {!sheetCovers && (
        <Compass
          bearingRef={bearingRef} showTilt={surface && !street}
          onNorth={() => (surface ? apiRef.current?.north() : null)} onZoom={(f) => (surface ? apiRef.current?.zoom(f) : globeApi.current?.zoom(f))}
          onTilt={(d) => apiRef.current?.tilt(d)} onRotate={surface && !street ? (d) => apiRef.current?.rotate(d) : null} onHelp={() => setHelp(true)}
        />
      )}
      {surface && !surfaceReady && <div className="transition descending" role="status" data-testid="transition"><div className="transition-card"><span className="spinner" aria-hidden="true" />Descending…</div></div>}
      {help && <ShortcutHelp onClose={() => setHelp(false)} />}
      {prompt && <PromptDialog {...prompt} onCancel={() => setPrompt(null)} />}
      {confirm && <ConfirmDialog {...confirm} onCancel={() => setConfirm(null)} />}
      </div>
    </div>
  );
}

export { searchPlaces };
