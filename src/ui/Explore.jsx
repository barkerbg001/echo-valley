// Explore: one world session — the globe from orbit, the journey down into a region, and the
// living region itself with its tools. Also hosts editor playtests (a throwaway session).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Scene } from '../scene/Scene.jsx';
import { Globe } from '../scene/globe/Globe.jsx';
import { regionImage, regionThumbnail, planetThumbnail } from '../scene/globe/planetTexture.js';
import { ResidentPanel, PlacePanel, PeoplePanel, ShopDialog, ConfirmDialog, PanelShell } from './Panels.jsx';
import { MiniMap, StatusStrip, SandboxPanel, VehiclePanel, AnimalPanel } from './RegionUi.jsx';
import { SearchPanel, LayersPanel, MeasurePanel, ToursPanel, Compass, ShortcutHelp, PromptDialog } from './ExplorePanels.jsx';
import { SPEEDS, DEFAULT_SPEED, DAY, hm, weekday, dayIndex, formatClock, formatDayTime, DAY_NAMES } from '../engine/index.js';
import { roleLabel } from '../engine/sim.js';
import { heightAt } from '../engine/terrain.js';
import { localToGeo, greatCircle, formatLatLon, formatDistance } from '../engine/geo.js';
import { regionTime } from '../engine/planet.js';
import { commuteReport } from '../engine/mapcheck.js';
import { Session } from '../app/session.js';
import { prefersReducedMotion } from '../persistence/settings.js';
import * as lib from '../persistence/library.js';
import { Icon, Logo } from './icons.jsx';

const AUTOSAVE_MS = 10000;
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const isPhone = () => window.innerWidth <= 760;
const REGION_LAYERS = { labels: true, routes: false, terrain: false, weather: false, activity: false };
const ORBIT_LAYERS = { labels: true, clouds: true, grid: false, localTime: true };

async function waitFor(fn, ms = 6000) {
  const t0 = performance.now();
  while (performance.now() - t0 < ms) {
    const v = fn();
    if (v) return v;
    await sleep(40);
  }
  return null;
}

function measureOf(points, world) {
  let ground = 0;
  let flat = 0;
  for (let k = 1; k < points.length; k++) {
    const a = points[k - 1];
    const b = points[k];
    const L = Math.hypot(b.x - a.x, b.z - a.z);
    flat += L;
    const n = Math.max(1, Math.ceil(L / 5));
    let py = heightAt(world.terrain, a.x, a.z);
    for (let s = 1; s <= n; s++) {
      const y = heightAt(world.terrain, a.x + ((b.x - a.x) * s) / n, a.z + ((b.z - a.z) * s) / n);
      ground += Math.hypot(L / n, y - py);
      py = y;
    }
  }
  return { points, ground, flat };
}

export default function Explore({ rec, doc = null, start = 'resume', settings, playtest = null, onExit, onOpenSettings }) {
  const sessionRef = useRef(null);
  const simRef = useRef(null);
  const playRef = useRef({ paused: false, rate: SPEEDS[DEFAULT_SPEED].rate, busy: false });
  const statsRef = useRef({ frames: 0, frameMs: 0, simMs: 0, calls: 0, triangles: 0 });
  const focusRef = useRef(null);
  const cameraApi = useRef(null);
  const globeApi = useRef(null);
  const clockRef = useRef(0);
  const bearingRef = useRef(0);
  const streetInfoRef = useRef(null);
  const activityRef = useRef(null);
  const journey = useRef(0);
  const viewRef = useRef('loading');
  const regionIdRef = useRef(null);
  const pendingOrbitFly = useRef(null);
  const reduced = prefersReducedMotion(settings);
  const reducedRef = useRef(reduced);
  reducedRef.current = reduced;

  const [boot, setBoot] = useState({ status: 'loading' });
  const [view, setViewState] = useState('loading'); // loading | orbit | region
  const [regionId, setRegionId] = useState(null);
  const [simKey, setSimKey] = useState(0);
  const [initialView, setInitialView] = useState(null);
  const [globeInitial, setGlobeInitial] = useState(null);
  const [busy, setBusy] = useState(null);
  const [worldVersion, setWorldVersion] = useState(0);
  const [paused, setPaused] = useState(false);
  const [speedIdx, setSpeedIdx] = useState(DEFAULT_SPEED);
  const [selection, setSelection] = useState(null);
  const [follow, setFollow] = useState(null);
  const [mode, setMode] = useState(null); // null | 'close' | 'shop'
  const [tool, setTool] = useState(null); // null | 'ruler' | 'placemark'
  const [panel, setPanel] = useState(null);
  const [pendingPlot, setPendingPlot] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const [prompt, setPrompt] = useState(null);
  const [snap, setSnap] = useState(null);
  const [toast, setToast] = useState(null);
  const [notice, setNotice] = useState(null);
  const [savedAt, setSavedAt] = useState(null);
  const [saveError, setSaveError] = useState(null);
  const [progress, setProgress] = useState(null);
  const [focus, setFocus] = useState(null);
  const [layers, setLayers] = useState(REGION_LAYERS);
  const [orbitLayers, setOrbitLayers] = useState(ORBIT_LAYERS);
  const [street, setStreet] = useState(false);
  const [help, setHelp] = useState(false);
  const [measure, setMeasure] = useState({ points: [], ground: 0, flat: 0 });
  const [hover, setHover] = useState(null);
  const [tour, setTour] = useState(null);
  const [tourDraft, setTourDraft] = useState([]);
  const [selectedRegion, setSelectedRegion] = useState(null);
  const [index, setIndex] = useState(null);
  const [regionImages, setRegionImages] = useState({});
  const [, setDataVersion] = useState(0); // bumps when the session's own lists (placemarks, favourites…) change
  const bump = useCallback(() => setDataVersion((v) => v + 1), []);

  const setView = useCallback((v) => {
    viewRef.current = v;
    setViewState(v);
  }, []);

  const resetRegionUi = useCallback(() => {
    setSelection(null);
    setFollow(null);
    setMode(null);
    setTool(null);
    setPendingPlot(null);
    setStreet(false);
    setMeasure({ points: [], ground: 0, flat: 0 });
    setHover(null);
    setSnap(null);
  }, []);

  const resumePoint = useCallback(() => {
    if (viewRef.current === 'region' && cameraApi.current) return { view: 'region', regionId: regionIdRef.current, camera: cameraApi.current.getView() };
    if (viewRef.current === 'orbit' && globeApi.current) return { view: 'orbit', orbit: globeApi.current.getView() };
    return undefined;
  }, []);

  const doSave = useCallback(async () => {
    const s = sessionRef.current;
    if (!s || playRef.current.busy || !s.persist) return;
    try {
      const at = await s.save(resumePoint());
      setSavedAt(at);
      setSaveError(null);
    } catch (err) {
      setSaveError(String(err?.message ?? err));
    }
  }, [resumePoint]);

  // ---------------------------------------------------------------- moving between orbit and regions
  const enterRegion = useCallback(async (id, opts = {}) => {
    const s = sessionRef.current;
    const region = s?.region(id);
    if (!region) return false;
    const token = opts.token ?? ++journey.current;
    if (opts.fly && viewRef.current === 'orbit' && globeApi.current) {
      const ok = await globeApi.current.flyTo({ lat: region.lat, lon: region.lon, alt: 1.1 }, { duration: 2 });
      if (token !== journey.current || (!ok && !opts.force)) return false;
    }
    playRef.current.busy = true;
    setBusy({ label: viewRef.current === 'orbit' ? `Descending to ${region.name}` : `Opening ${region.name}`, pct: null });
    await nextFrame();
    await nextFrame();
    try {
      if (viewRef.current === 'orbit') await s.save(resumePoint()).catch(() => {});
      const { sim, catchup } = await s.openRegion(id);
      cameraApi.current = null;
      simRef.current = sim;
      regionIdRef.current = id;
      resetRegionUi();
      setRegionId(id);
      setInitialView(opts.camera ?? (s.isPlanet && !reducedRef.current ? 'descend' : null));
      setWorldVersion(0);
      setSimKey((k) => k + 1);
      setView('region');
      if (s.note) {
        setNotice({ kind: 'info', text: s.note });
        s.note = null;
      } else if (catchup.mode === 'coarse') setNotice({ kind: 'info', text: `About ${Math.round((catchup.skipped + catchup.simulated) / 3600)} hours passed in ${region.name} while you were away — everyone has moved on with their day.` });
    } finally {
      playRef.current.busy = false;
      setBusy(null);
    }
    return true;
  }, [resetRegionUi, resumePoint, setView]);

  const toOrbit = useCallback(async (opts = {}) => {
    const s = sessionRef.current;
    if (!s?.isPlanet || viewRef.current !== 'region') return false;
    if (!opts.token) journey.current++;
    const region = s.region(regionIdRef.current);
    setBusy({ label: 'Climbing to orbit', pct: null });
    await nextFrame();
    try {
      await s.save({ view: 'orbit', orbit: { lat: region.lat, lon: region.lon, alt: 2.3 } });
      await s.closeRegion();
    } catch (err) {
      setSaveError(String(err?.message ?? err));
    }
    simRef.current = null;
    globeApi.current = null;
    resetRegionUi();
    setPanel((p) => (['people', 'sandbox', 'commute'].includes(p) ? null : p));
    setGlobeInitial({ lat: region.lat, lon: region.lon, alt: reducedRef.current || opts.quiet ? 2.3 : 1.25 });
    pendingOrbitFly.current = opts.quiet ? null : { lat: region.lat, lon: region.lon, alt: 2.3 };
    setSelectedRegion(region.id);
    setView('orbit');
    setBusy(null);
    return true;
  }, [resetRegionUi, setView]);

  // ---------------------------------------------------------------- boot
  useEffect(() => {
    let cancelled = false;
    (async () => {
      await nextFrame();
      const s = new Session(rec, { doc, persist: !playtest });
      sessionRef.current = s;
      clockRef.current = s.now();
      const resume = start === 'resume' ? rec.resume : null;
      if (!s.isPlanet) await enterRegion('main', { camera: resume?.camera ?? null });
      else if (resume?.view === 'region' && s.region(resume.regionId)) await enterRegion(resume.regionId, { camera: resume.camera ?? null });
      else if (typeof start === 'object' && start?.regionId) await enterRegion(start.regionId);
      else {
        setGlobeInitial(resume?.orbit ?? null);
        setView('orbit');
      }
      if (cancelled) return;
      setBoot({ status: 'ready' });
      // chart every region in the background: search index and the little maps laid on the globe
      await sleep(1200);
      const entries = await s.buildIndex(() => sleep(30));
      if (cancelled) return;
      setIndex(entries);
      if (s.isPlanet) {
        const images = {};
        for (const r of s.regions) {
          images[r.id] = regionImage(s.worldFor(r.id));
          await sleep(20);
        }
        if (!cancelled) setRegionImages(images);
      }
    })().catch((err) => {
      console.error(err);
      if (!cancelled) setBoot({ status: 'error', error: String(err?.message ?? err) });
    });
    return () => {
      cancelled = true;
      journey.current++;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // autosave
  useEffect(() => {
    if (boot.status !== 'ready' || playtest) return undefined;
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
  }, [boot.status, doSave, playtest]);

  // orbit: the world clock keeps running, and the camera eases back after leaving a region
  useEffect(() => {
    if (view !== 'orbit') return undefined;
    let raf;
    let last = performance.now();
    const tick = (now) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const s = sessionRef.current;
      if (s && !playRef.current.paused) s.advanceOrbit(dt * playRef.current.rate);
      clockRef.current = s?.now() ?? 0;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    const fly = pendingOrbitFly.current;
    pendingOrbitFly.current = null;
    if (fly) waitFor(() => globeApi.current).then((api) => api?.flyTo(fly, { duration: 1.8 }));
    return () => cancelAnimationFrame(raf);
  }, [view]);

  // ---------------------------------------------------------------- HUD snapshot (4 Hz)
  useEffect(() => {
    if (boot.status !== 'ready') return undefined;
    const update = () => {
      const s = sessionRef.current;
      const sim = simRef.current;
      if (view === 'orbit' || !sim) {
        setSnap({ t: s?.now() ?? 0, orbit: true });
        return;
      }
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
        hazards: [...sim.hazards],
        roster: panel === 'people' ? sim.residents.map((r) => ({ id: r.id, name: r.name, color: r.color, roleLabel: roleLabel(r), activity: sim.activityLabel(r) })) : null,
        commute: panel === 'commute' ? commuteReport(sim).map((c) => ({ ...c, activity: sim.activityLabel(sim.byId[c.id]) })) : null,
        region: sim.regionStatus(),
        local,
        counts: activityRef.current ? { ...activityRef.current } : null,
        streetInfo: streetInfoRef.current ? { ...streetInfoRef.current } : null,
      });
    };
    update();
    const id = setInterval(update, 250);
    return () => clearInterval(id);
  }, [boot.status, selection, panel, simKey, worldVersion, view]);

  useEffect(() => {
    if (!toast) return undefined;
    const id = setTimeout(() => setToast(null), 4200);
    return () => clearTimeout(id);
  }, [toast]);
  useEffect(() => {
    if (!notice || notice.kind !== 'info') return undefined;
    const id = setTimeout(() => setNotice(null), 8000);
    return () => clearTimeout(id);
  }, [notice]);

  // ---------------------------------------------------------------- time controls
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
    const begin = sim.t;
    setProgress({ label, pct: 0 });
    try {
      while (sim.t + 2 <= target) {
        const t0 = performance.now();
        while (sim.t + 2 <= target && performance.now() - t0 < 40) sim.tick();
        setProgress({ label, pct: Math.round(((sim.t - begin) / (target - begin)) * 100) });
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

  // ---------------------------------------------------------------- selection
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
  const selectPlace = useCallback((id) => setSelection(id ? { type: 'place', id } : null), []);
  const findPlace = useCallback((id) => {
    setSelection({ type: 'place', id });
    const p = simRef.current?.world.plots.find((x) => x.id === id);
    if (p) cameraApi.current?.focus(p.building?.cx ?? p.center?.x ?? (p.rect.x0 + p.rect.x1) / 2, p.building?.cz ?? p.center?.z ?? (p.rect.z0 + p.rect.z1) / 2, 110);
  }, []);
  const selectVehicle = useCallback((id) => setSelection({ type: 'vehicle', id }), []);
  const selectAnimal = useCallback((id, member) => setSelection({ type: 'animal', id, member }), []);

  // ---------------------------------------------------------------- search / fly-to
  const focusEntry = useCallback((entry) => {
    const api = cameraApi.current;
    if (!api) return;
    if (entry.whole) api.reset();
    else api.focus(entry.x, entry.z, entry.zoom ?? 220);
    if (entry.placeId && simRef.current?.world.plots.some((p) => p.id === entry.placeId)) setSelection({ type: 'place', id: entry.placeId });
  }, []);

  const goTo = useCallback(async (entry) => {
    const s = sessionRef.current;
    if (!s) return;
    if (!entry.transient) {
      s.addRecent(entry);
      bump();
    }
    if (isPhone()) setPanel(null);
    setFollow(null);
    setStreet(false);
    const token = ++journey.current;
    const rid = entry.regionId ?? null;
    const region = rid ? s.region(rid) : null;
    if (!region || entry.type === 'region') {
      // a point on the globe, or a whole region seen from orbit
      if (viewRef.current === 'region') {
        if (region && regionIdRef.current === rid) {
          cameraApi.current?.reset();
          return;
        }
        await toOrbit({ token, quiet: true });
      }
      const api = await waitFor(() => globeApi.current);
      if (!api || token !== journey.current) return;
      if (region) setSelectedRegion(rid);
      api.flyTo(region ? { lat: region.lat, lon: region.lon, alt: 1.35 } : { lat: entry.lat, lon: entry.lon, alt: entry.alt ?? 1.5 });
      return;
    }
    if (viewRef.current === 'region' && regionIdRef.current === rid) {
      focusEntry(entry);
      return;
    }
    if (viewRef.current === 'region') {
      await toOrbit({ token, quiet: true });
      await waitFor(() => globeApi.current);
    }
    if (token !== journey.current) return;
    const ok = await enterRegion(rid, { fly: true, token });
    if (!ok) return;
    const api = await waitFor(() => cameraApi.current);
    if (api && token === journey.current) {
      if (!reducedRef.current) await sleep(350);
      focusEntry(entry);
    }
  }, [bump, enterRegion, focusEntry, toOrbit]);

  const jump = useCallback((l) => {
    setFollow(null);
    if (l.id === 'region') cameraApi.current?.reset();
    else cameraApi.current?.focus(l.x, l.z, l.zoom ?? 300);
    if (isPhone()) setPanel(null);
  }, []);

  // ---------------------------------------------------------------- tours
  const stopTour = useCallback((message = null) => {
    journey.current++;
    globeApi.current?.cancel();
    cameraApi.current?.cancel();
    setTour(null);
    if (message) setToast(message);
  }, []);

  const playTour = useCallback(async (t) => {
    const s = sessionRef.current;
    if (!s || !t.stops.length) return;
    const token = ++journey.current;
    const alive = () => token === journey.current;
    setFollow(null);
    setStreet(false);
    setTool(null);
    setMode(null);
    if (isPhone()) setPanel(null);
    for (let k = 0; k < t.stops.length && alive(); k++) {
      const stop = t.stops[k];
      setTour({ id: t.id, name: t.name, k, n: t.stops.length, label: stop.label });
      if (stop.view === 'orbit') {
        if (viewRef.current === 'region') await toOrbit({ token, quiet: true });
        const api = await waitFor(() => globeApi.current);
        if (!alive()) break;
        await api?.flyTo({ lat: stop.lat, lon: stop.lon, alt: stop.alt ?? 2.4 }, { duration: 2.6 });
      } else {
        const rid = s.region(stop.regionId) ? stop.regionId : s.regions[0].id;
        if (viewRef.current !== 'region' || regionIdRef.current !== rid) {
          if (viewRef.current === 'region') {
            await toOrbit({ token, quiet: true });
            await waitFor(() => globeApi.current);
          }
          if (!alive()) break;
          await enterRegion(rid, { fly: true, force: true, token });
          if (!alive()) break;
          await waitFor(() => cameraApi.current);
          await sleep(reducedRef.current ? 150 : 1300);
        }
        if (!alive()) break;
        const api = cameraApi.current;
        const lm = stop.landmark ? simRef.current?.world.landmarks.find((l) => l.id === stop.landmark) : null;
        if (stop.cam) api?.setView(stop.cam);
        else if (lm) api?.focus(lm.x, lm.z, stop.zoom ?? lm.zoom ?? 300);
        else if (Number.isFinite(stop.x)) api?.focus(stop.x, stop.z, stop.zoom ?? 300);
      }
      const until = performance.now() + (stop.dwell ?? 6) * 1000;
      while (alive() && performance.now() < until) await sleep(150);
    }
    if (alive()) {
      setTour(null);
      setToast(`Tour finished: ${t.name}`);
    }
  }, [enterRegion, toOrbit]);

  const addTourStop = useCallback(() => {
    const s = sessionRef.current;
    if (viewRef.current === 'orbit' && globeApi.current) {
      const v = globeApi.current.getView();
      setTourDraft((d) => [...d, { view: 'orbit', label: `Orbit over ${formatLatLon(v.lat, v.lon)}`, ...v, dwell: 5 }]);
    } else if (viewRef.current === 'region' && cameraApi.current) {
      const cam = cameraApi.current.getView();
      const near = simRef.current.world.landmarks.filter((l) => l.id !== 'region').map((l) => ({ l, d: Math.hypot(l.x - cam.target[0], l.z - cam.target[2]) })).sort((a, b) => a.d - b.d)[0];
      setTourDraft((d) => [...d, { view: 'region', regionId: regionIdRef.current, label: near ? `${near.l.name}` : s.region(regionIdRef.current).name, cam, dwell: 6 }]);
    }
  }, []);

  // ---------------------------------------------------------------- measuring and placemarks
  const geoOf = useCallback((p) => {
    const s = sessionRef.current;
    if (p.lat !== undefined) return formatLatLon(p.lat, p.lon);
    if (s?.isPlanet) {
      const g = localToGeo(s.region(regionIdRef.current), p.x, p.z);
      return formatLatLon(g.lat, g.lon);
    }
    return `${Math.round(p.x)} m east, ${Math.round(-p.z)} m north of centre`;
  }, []);

  const askPlacemark = useCallback((point) => {
    const s = sessionRef.current;
    const n = s.rec.placemarks.length + 1;
    setPrompt({
      title: 'Save a placemark',
      label: `Name (${geoOf(point)})`,
      initial: `Placemark ${n}`,
      testid: 'placemark-name',
      onConfirm: (name) => {
        const m = point.lat !== undefined
          ? s.addPlacemark({ name, lat: point.lat, lon: point.lon })
          : s.addPlacemark({ name, regionId: regionIdRef.current, x: Math.round(point.x * 10) / 10, z: Math.round(point.z * 10) / 10, elevation: Math.round(point.y * 10) / 10 });
        setPrompt(null);
        setTool(null);
        bump();
        setToast(`Placemark “${m.name}” saved`);
        doSave();
      },
    });
  }, [bump, doSave, geoOf]);

  const groundClick = useCallback((pt) => {
    const p = { x: pt.x, y: heightAt(simRef.current.world.terrain, pt.x, pt.z), z: pt.z };
    if (tool === 'ruler') setMeasure((m) => measureOf([...m.points, p], simRef.current.world));
    else if (tool === 'placemark') askPlacemark(p);
  }, [tool, askPlacemark]);

  // Terrain pointer handlers are created once and read the current tool from refs, so a click that
  // arrives right after choosing a tool is never handled by the previous tool's handlers.
  const hoverAt = useRef(0);
  const toolRef = useRef(tool);
  toolRef.current = tool;
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const groundClickRef = useRef(groundClick);
  groundClickRef.current = groundClick;
  const terrainHandlers = useMemo(() => ({
    onClick: (e) => {
      if (e.delta > 8) return;
      if (toolRef.current) {
        e.stopPropagation();
        groundClickRef.current(e.point);
      } else if (!modeRef.current) setSelection(null); // open ground: clear the selection
    },
    onDoubleClick: (e) => {
      if (toolRef.current || modeRef.current) return;
      e.stopPropagation(); // centre the view on the spot and move closer
      cameraApi.current?.focus(e.point.x, e.point.z, Math.max(30, cameraApi.current.distance() * 0.6), e.point.y);
    },
    onPointerMove: (e) => {
      if (!toolRef.current) return;
      const now = performance.now();
      if (now - hoverAt.current < 90) return;
      hoverAt.current = now;
      setHover({ x: e.point.x, z: e.point.z, y: heightAt(simRef.current.world.terrain, e.point.x, e.point.z) });
    },
  }), []);

  const globePick = useCallback((g) => {
    if (tool === 'ruler') {
      setMeasure((m) => {
        const pts = m.points.length >= 2 ? [g] : [...m.points, g];
        return { points: pts, ground: pts.length === 2 ? greatCircle(pts[0], pts[1]) : 0, flat: 0 };
      });
    } else if (tool === 'placemark') askPlacemark(g);
  }, [tool, askPlacemark]);

  // ---------------------------------------------------------------- interventions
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

  const sandbox = useMemo(() => ({
    storm: (target) => {
      const sim = simRef.current;
      sim.triggerStorm(target);
      const lm = sim.landmark(target);
      setToast(`Storm heading for ${lm?.name ?? 'the map'}`);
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

  const exit = useCallback(async () => {
    journey.current++;
    const s = sessionRef.current;
    if (s?.persist) {
      try {
        const extra = {};
        if (!s.rec.thumbnail) extra.thumbnail = s.isPlanet ? planetThumbnail(s.planet) : simRef.current ? regionThumbnail(simRef.current.world) : null;
        await s.save(resumePoint(), extra);
      } catch { /* leaving anyway */ }
    }
    onExit?.();
  }, [onExit, resumePoint]);

  const toggleTool = useCallback((t) => {
    setTool((cur) => (cur === t ? null : t));
    setMode(null);
    setPendingPlot(null);
    setStreet(false);
  }, []);
  const togglePanel = useCallback((p) => setPanel((cur) => (cur === p ? null : p)), []);

  // ---------------------------------------------------------------- keyboard
  useEffect(() => {
    const onKey = (e) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement) {
        if (e.key === 'Escape') e.target.blur();
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === ' ') {
        e.preventDefault();
        setPlay(!playRef.current.paused);
      } else if (e.key >= '1' && e.key <= String(SPEEDS.length)) setSpeed(Number(e.key) - 1);
      else if (e.key === '/') {
        e.preventDefault();
        setPanel('search');
      } else if (e.key === '?') setHelp((h) => !h);
      else if (e.key.toLowerCase() === 'l') togglePanel('layers');
      else if (e.key.toLowerCase() === 'm') {
        setPanel('measure');
        setTool('ruler');
      } else if (e.key.toLowerCase() === 't' && viewRef.current === 'region') setStreet((v) => !v);
      else if (e.key.toLowerCase() === 'o' && viewRef.current === 'region') toOrbit();
      else if (e.key === 'Escape') {
        if (help) setHelp(false);
        else if (prompt) setPrompt(null);
        else if (confirm) setConfirm(null);
        else if (tour) stopTour('Tour stopped');
        else if (street) setStreet(false);
        else if (pendingPlot) setPendingPlot(null);
        else if (follow) setFollow(null);
        else if (tool) setTool(null);
        else if (mode) setMode(null);
        else setSelection(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setPlay, setSpeed, follow, mode, pendingPlot, confirm, prompt, tour, street, tool, help, stopTour, toOrbit, togglePanel]);

  // test / debugging hook
  useEffect(() => {
    window.__nbhd = {
      get sim() {
        return simRef.current;
      },
      get session() {
        return sessionRef.current;
      },
      get view() {
        return viewRef.current;
      },
      get regionId() {
        return regionIdRef.current;
      },
      get stats() {
        return { ...statsRef.current };
      },
      get globe() {
        return globeApi.current;
      },
      get camera() {
        return cameraApi.current;
      },
      resetStats: () => Object.assign(statsRef.current, { frames: 0, frameMs: 0, simMs: 0 }),
      project: (x, y, z) => cameraApi.current?.project(x, y, z),
      focus: (x, z, zoom, y) => cameraApi.current?.focus(x, z, zoom, y),
      target: () => cameraApi.current?.target(),
      distance: () => cameraApi.current?.distance(),
      save: doSave,
    };
    return () => {
      delete window.__nbhd;
    };
  }, [doSave]);

  const session = sessionRef.current;
  const sim = view === 'region' ? simRef.current : null;
  const world = sim?.world ?? null;
  const residents = useMemo(() => (sim ? sim.residents.map((r) => ({ id: r.id, color: r.color, age: r.age, name: r.name, first: r.first })) : []), [sim, simKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const entries = useMemo(() => (session ? [...(index ?? []), ...session.searchEntries().filter((e) => e.type === 'marker')] : []), [session, index, session?.rec.placemarks]); // eslint-disable-line react-hooks/exhaustive-deps
  const featured = useMemo(() => {
    if (!session?.isPlanet || !index) return [];
    const pick = (rid, fn) => index.find((e) => e.regionId === rid && fn(e));
    return [
      ...session.regions.map((r) => pick(r.id, (e) => e.type === 'city')),
      pick('island', (e) => e.landmark === 'volcano'), pick('valley', (e) => e.landmark === 'lake'), pick('coast', (e) => e.landmark === 'harbour'),
    ].filter(Boolean);
  }, [session, index]);
  const regionMarks = useMemo(() => (session ? session.rec.placemarks.filter((m) => m.regionId && m.regionId === regionId) : []), [session, regionId, session?.rec.placemarks]); // eslint-disable-line react-hooks/exhaustive-deps
  const orbitMarks = useMemo(() => (session ? session.rec.placemarks.filter((m) => Number.isFinite(m.lat)) : []), [session, session?.rec.placemarks]); // eslint-disable-line react-hooks/exhaustive-deps

  if (boot.status === 'error') return <div className="fallback" role="alert"><h1>Something went wrong</h1><p>{boot.error}</p><button className="btn primary" onClick={onExit}>Back to the start screen</button></div>;
  if (view === 'loading' || !session) return <div className="loading" role="status">{rec.kind === 'planet' ? 'Spinning up the planet…' : 'Shaping the coastline, raising the hills, building the town…'}</div>;

  const t = snap?.t ?? session.now();
  const region = regionId ? session.region(regionId) : null;
  const info = selection && snap?.infoKey === `${selection.type}:${selection.id}` ? snap.info : null;
  const routeInfo = (selection?.type === 'resident' || selection?.type === 'vehicle') && info ? info : null;
  const shopPlot = pendingPlot && sim ? sim.world.plots.find((p) => p.id === pendingPlot) : null;
  const week = Math.floor(t / (7 * DAY)) + (session.isPlanet || world?.custom ? 0 : 1);
  const hour = (t % DAY) / 3600;
  const phase = hour < 5 || hour >= 20.5 ? 'Night' : hour < 7 ? 'Dawn' : hour < 12 ? 'Morning' : hour < 17 ? 'Afternoon' : hour < 19.5 ? 'Evening' : 'Dusk';
  const followName = follow && sim
    ? follow.type === 'resident' ? sim.byId[follow.id]?.name : follow.type === 'vehicle' ? sim.vehicleInfo(follow.id)?.name : sim.animalInfo(follow.id)?.groupLabel
    : null;
  const followOf = (type, id) => follow?.type === type && follow.id === id;
  const selRegion = selectedRegion ? session.region(selectedRegion) : null;
  const badges = orbitLayers.localTime ? Object.fromEntries(session.regions.map((r) => [r.id, formatClock(regionTime(r, t))])) : {};
  const inRegion = view === 'region' && sim;
  const hudMode = mode ?? (tool ? `tool-${tool}` : null);

  const toolButton = (key, icon, label, on, onClick, testid) => (
    <button key={key} className={`btn tool ${on ? 'on' : ''}`} onClick={onClick} aria-pressed={on} data-testid={testid}>
      <Icon name={icon} /> {label}
    </button>
  );

  return (
    <div className={`app view-${view} ${hudMode ? `mode-${hudMode}` : ''} ${street ? 'street' : ''} ${playtest ? 'playtest' : ''}`} data-view={view} data-testid="explore">
      <div className="canvas-wrap" data-testid="canvas-wrap">
        {inRegion ? (
          <Scene
            key={simKey}
            simRef={simRef} playRef={playRef} statsRef={statsRef} world={world} worldVersion={worldVersion} residents={residents}
            selection={selection} follow={follow} mode={mode} inert={!!tool} closures={snap?.closures ?? [...sim.closures]} hazards={snap?.hazards ?? null}
            route={routeInfo?.route} routeWaiting={routeInfo?.waiting} showLabels={layers.labels && settings.labels} regionStatus={snap?.region}
            onSelectResident={selectResident} onSelectPlace={selectPlace} onSelectVehicle={selectVehicle} onSelectAnimal={selectAnimal}
            onToggleEdge={toggleEdge} onPickVacant={setPendingPlot} pendingPlot={pendingPlot} cameraApi={cameraApi} focus={focus} focusRef={focusRef}
            quality={settings.quality} sensitivity={settings.sensitivity} reducedMotion={reduced} layers={layers} street={street} initialView={initialView}
            onZoomOutLimit={session.isPlanet ? toOrbit : undefined}
            onStreetExit={(msg) => {
              setStreet(false);
              if (msg) setToast(msg);
            }}
            bearingRef={bearingRef} streetInfoRef={streetInfoRef} activityRef={activityRef} terrainHandlers={terrainHandlers}
            rulerPoints={tool === 'ruler' || panel === 'measure' ? measure.points : null} placemarks={regionMarks}
            onSelectPlacemark={(m) => setToast(`Placemark: ${m.name}`)}
          />
        ) : (
          <Globe
            planet={session.planet} clockRef={clockRef} quality={settings.quality} sensitivity={settings.sensitivity} reducedMotion={reduced} apiRef={globeApi} initial={globeInitial}
            showLabels={orbitLayers.labels && settings.labels} showGrid={orbitLayers.grid} showClouds={orbitLayers.clouds} regionImages={regionImages}
            placemarks={orbitMarks} ruler={tool === 'ruler' || panel === 'measure' ? measure.points.filter((p) => p.lat !== undefined) : []} badges={badges}
            selectedRegion={selectedRegion} statsRef={statsRef}
            onSelectRegion={(id) => {
              setSelectedRegion(id);
              const r = session.region(id);
              globeApi.current?.flyTo({ lat: r.lat, lon: r.lon, alt: Math.min(1.6, globeApi.current.getView().alt) }, { duration: 1.4 });
            }}
            onEnterRegion={(id) => enterRegion(id, { fly: true })}
            onPick={tool ? globePick : undefined}
            onSelectPlacemark={(m) => goTo({ key: `m:${m.id}`, name: m.name, type: 'marker', typeLabel: 'Your placemark', regionId: m.regionId, x: m.x, z: m.z, lat: m.lat, lon: m.lon, zoom: 140 })}
          />
        )}
      </div>

      <header className="hud-top">
        <button className="brand" onClick={() => togglePanel('world')} aria-expanded={panel === 'world'} aria-label={`World menu: ${session.rec.name}`} data-testid="brand">
          <span className="logo" aria-hidden="true"><Logo /></span>
          <span className="brand-text">
            <strong>{playtest ? 'Playtest' : inRegion && session.isPlanet ? region.name : session.rec.name}</strong>
            <small data-testid="seed-label">{inRegion && session.isPlanet ? session.rec.name : `seed: ${session.rec.seed}`}</small>
          </span>
        </button>

        <div className="clock-card" role="group" aria-label="Time controls">
          <div className="clock" aria-live="off">
            <span className="day" data-testid="clock-day">{DAY_NAMES[weekday(t)]}</span>
            <span className="time" data-testid="clock-time">{formatClock(t)}</span>
            <span className="phase">{inRegion ? `${phase} · Week ${week}${session.isPlanet ? ' · local time' : ''}` : 'World clock · day and night follow it'}</span>
          </div>
          <div className="speed">
            <button className={`btn icon ${paused ? 'on' : ''}`} onClick={() => setPlay(!paused)} aria-label={paused ? 'Play' : 'Pause'} aria-pressed={paused} data-testid="play-pause">
              <Icon name={paused ? 'play' : 'pause'} />
            </button>
            {SPEEDS.map((s, i) => (
              <button key={s.id} className={`btn speed-btn ${!paused && speedIdx === i ? 'on' : ''}`} onClick={() => setSpeed(i)} aria-pressed={!paused && speedIdx === i} aria-label={`Speed ${s.label}`}>
                {s.label}
              </button>
            ))}
          </div>
          {inRegion && (
            <div className="skip">
              <button className="btn small" onClick={skipNextMorning} disabled={!!progress}>Next morning <Icon name="skip" /></button>
              <button className="btn small" onClick={skipSaturday} disabled={!!progress}>Skip to Saturday <Icon name="skip" /></button>
            </div>
          )}
        </div>

        <nav className="tools" aria-label="Tools">
          {toolButton('search', 'search', 'Search', panel === 'search', () => togglePanel('search'), 'tool-search')}
          {inRegion && toolButton('people', 'people', 'People', panel === 'people', () => togglePanel('people'))}
          {toolButton('layers', 'layers', 'Layers', panel === 'layers', () => togglePanel('layers'), 'tool-layers')}
          {toolButton('measure', 'measure', 'Measure', tool === 'ruler', () => {
            const on = tool !== 'ruler';
            toggleTool('ruler');
            setPanel(on ? 'measure' : null);
          }, 'tool-measure')}
          {toolButton('tours', 'tours', 'Tours', panel === 'tours', () => togglePanel('tours'), 'tool-tours')}
          {inRegion && toolButton('street', 'street', 'Street', street, () => {
            setTool(null);
            setMode(null);
            setFollow(null);
            setStreet(!street);
          }, 'tool-street')}
          {inRegion && toolButton('close', 'closure', 'Close path', mode === 'close', () => {
            setMode(mode === 'close' ? null : 'close');
            setTool(null);
            setPendingPlot(null);
          })}
          {inRegion && !world.custom && toolButton('shop', 'shop', 'Open shop', mode === 'shop', () => {
            setMode(mode === 'shop' ? null : 'shop');
            setTool(null);
            setPendingPlot(null);
          })}
          {inRegion && toolButton('sandbox', 'power', 'Scenarios', panel === 'sandbox', () => togglePanel('sandbox'))}
          {inRegion && playtest && toolButton('commute', 'car', 'Commutes', panel === 'commute', () => togglePanel('commute'), 'tool-commute')}
          {inRegion && toolButton('reset', 'locate', 'Reset view', false, () => {
            setFollow(null);
            setStreet(false);
            cameraApi.current?.reset();
          })}
          {inRegion && session.isPlanet && toolButton('orbit', 'orbit', 'Orbit', false, () => toOrbit(), 'tool-orbit')}
        </nav>
      </header>

      {inRegion && <StatusStrip status={snap?.region} local={snap?.local} />}

      {playtest && (
        <div className="playtest-bar" role="status" data-testid="playtest-bar">
          <span><strong>Playtesting a snapshot.</strong> Nothing that happens here changes your map.</span>
          <button className="btn primary small" onClick={() => playtest.onExit()} data-testid="playtest-exit"><Icon name="back" /> Back to the editor</button>
        </div>
      )}

      {notice && (
        <div className={`notice notice-${notice.kind}`} role="status">
          <span>{notice.text}</span>
          <button className="icon-btn" onClick={() => setNotice(null)} aria-label="Dismiss message"><Icon name="close" /></button>
        </div>
      )}

      {tour && (
        <div className="tour-bar" role="status" data-testid="tour-bar">
          <span className="tour-step">{tour.k + 1} / {tour.n}</span>
          <span className="tour-label"><small>{tour.name}</small><strong data-testid="tour-label">{tour.label}</strong></span>
          <button className="btn small" onClick={() => stopTour('Tour stopped')} data-testid="tour-exit">Exit tour</button>
        </div>
      )}

      {mode === 'close' && (
        <div className="mode-banner" role="status">
          <span><strong>Close a path or road:</strong> tap a blue footpath, crossing, trail or road near the centre of view. Red ones are closed — tap to reopen. {snap?.closures?.length ? `${snap.closures.length} closed.` : ''}</span>
          <button className="btn small" onClick={() => setMode(null)}>Done</button>
        </div>
      )}
      {mode === 'shop' && !pendingPlot && inRegion && (
        <div className="mode-banner" role="status">
          <span><strong>Open a shop:</strong> tap a glowing vacant plot. {sim.vacantPlots().length} available across the neighbourhoods.</span>
          <button className="btn small" onClick={() => setMode(null)}>Cancel</button>
        </div>
      )}
      {tool === 'placemark' && !prompt && (
        <div className="mode-banner" role="status" data-testid="placemark-banner">
          <span><strong>Add a placemark:</strong> {inRegion ? 'tap the ground where it should go.' : 'tap a spot on the globe.'}</span>
          <button className="btn small" onClick={() => setTool(null)}>Cancel</button>
        </div>
      )}
      {tool === 'ruler' && isPhone() && panel !== 'measure' && (
        <div className="mode-banner" role="status">
          <span><strong>Measuring:</strong> {measure.points.length > 1 ? formatDistance(measure.ground) : 'tap two or more points.'}</span>
          <button className="btn small" onClick={() => setTool(null)}>Done</button>
        </div>
      )}
      {shopPlot && <ShopDialog plotInfo={shopPlot} onConfirm={openShop} onCancel={() => setPendingPlot(null)} />}

      {follow && !mode && !tool && !street && (
        <div className="follow-badge" role="status">
          <span>Following <strong>{followName}</strong></span>
          <button className="btn small" onClick={() => setFollow(null)}>Stop following</button>
        </div>
      )}

      {street && (
        <div className="street-bar" role="group" aria-label="Street level controls" data-testid="street-bar">
          <span className="street-name" data-testid="street-name"><Icon name="street" /> {snap?.streetInfo?.name || 'Street level'}</span>
          <button className="btn icon" onClick={() => cameraApi.current?.street.turn(35)} aria-label="Turn left" title="Turn left"><Icon name="rotate-left" /></button>
          <button className="btn icon" onClick={() => cameraApi.current?.street.move(1)} aria-label="Move forward" data-testid="street-forward"><Icon name="up" /></button>
          <button className="btn icon" onClick={() => cameraApi.current?.street.move(-1)} aria-label="Move back"><Icon name="down" /></button>
          <button className="btn icon" onClick={() => cameraApi.current?.street.turn(-35)} aria-label="Turn right" title="Turn right"><Icon name="rotate-right" /></button>
          <button className="btn primary small" onClick={() => setStreet(false)} data-testid="street-exit">Exit street level</button>
        </div>
      )}

      {view === 'orbit' && selRegion && !tour && (
        <div className="region-card" data-testid="region-card">
          <div>
            <h2>{selRegion.name}</h2>
            <p>{selRegion.blurb}</p>
            <p className="muted">{formatLatLon(selRegion.lat, selRegion.lon)} · local time {formatDayTime(regionTime(selRegion, t))}</p>
          </div>
          <div className="btn-col">
            <button className="btn primary" onClick={() => enterRegion(selRegion.id, { fly: true })} data-testid="enter-region">Fly down <Icon name="down" /></button>
            <button className="btn small" onClick={() => setSelectedRegion(null)}>Close</button>
          </div>
        </div>
      )}
      {view === 'orbit' && !selRegion && !tour && !panel && (
        <div className="orbit-hint" role="note">Drag to spin the planet, scroll or pinch to zoom, and pick a region to fly down to.</div>
      )}

      <aside className="side-left">
        {panel === 'search' && (
          <SearchPanel
            entries={entries} indexing={!index} favourites={session.rec.favourites} recents={session.rec.recents} currentRegionId={inRegion ? regionId : null}
            world={inRegion ? world : null} status={snap?.region} focus={focus} featured={featured} closures={[...(snap?.closures ?? []), ...(snap?.hazards ?? [])]}
            onGo={goTo}
            onFav={(e) => {
              const now = session.toggleFavourite(e);
              bump();
              setToast(now ? `Saved “${e.name}” to favourites` : `Removed “${e.name}” from favourites`);
              doSave();
            }}
            onRemoveMarker={(e) => setConfirm({
              title: 'Delete this placemark?', body: `“${e.name}” will be removed from this world.`, confirmLabel: 'Delete placemark',
              onConfirm: () => {
                session.removePlacemark(e.markerId);
                bump();
                setConfirm(null);
                doSave();
              },
            })}
            onAddPlacemark={() => {
              toggleTool('placemark');
              setTool('placemark');
              if (isPhone()) setPanel(null);
            }}
            onClose={() => setPanel(null)}
          />
        )}
        {panel === 'people' && snap?.roster && (
          <PeoplePanel residents={snap.roster} selectedId={selection?.type === 'resident' ? selection.id : null} onSelect={findResident} onClose={() => setPanel(null)} />
        )}
        {panel === 'commute' && (
          <PanelShell title="Commutes" subtitle="Can everyone get to work or school?" onClose={() => setPanel(null)} labelledBy="commute-title" className="commute-panel">
            <ul className="people" data-testid="commute-list">
              {(snap?.commute ?? []).map((c) => (
                <li key={c.id}>
                  <button className={`person place-btn ${selection?.id === c.id ? 'selected' : ''}`} data-testid={`commute-${c.id}`} data-mode={c.mode} data-dest={c.destName} onClick={() => {
                    findResident(c.id);
                    setFollow({ type: 'resident', id: c.id });
                  }}>
                    <span className="name"><Icon name={c.mode === 'drive' ? 'car' : c.mode === 'walk' ? 'street' : 'blocked'} /> {c.name}</span>
                    <span className="detail">{c.mode === 'none' ? `No route to ${c.destName}` : `${c.mode === 'drive' ? 'Drives' : 'Walks'} ${formatDistance(c.metres)} to ${c.destName}`} · {c.activity}</span>
                  </button>
                </li>
              ))}
            </ul>
            {snap?.commute && !snap.commute.length && <p className="muted">Nobody here has a job or a school to go to yet.</p>}
            <p className="muted">Pick someone to follow them. Speed time up to watch the morning commute.</p>
          </PanelShell>
        )}
        {panel === 'world' && (
          <PanelShell title={session.rec.name} subtitle={`${session.isPlanet ? 'Planet' : world?.custom ? 'Created map' : 'Region'} · seed ${session.rec.seed}`} onClose={() => setPanel(null)} labelledBy="world-title" className="world-panel">
            {playtest ? <p className="muted">This is a playtest. Progress here is thrown away when you go back to the editor.</p> : (
              <p className="muted save-state" data-testid="save-state">{saveError ? `Autosave problem: ${saveError}` : savedAt ? `Autosaved ${new Date(savedAt).toLocaleTimeString()}` : 'Autosaves every 10 seconds'}</p>
            )}
            <div className="btn-col">
              {inRegion && session.isPlanet && <button className="btn" onClick={() => toOrbit()}><Icon name="orbit" /> Return to orbit</button>}
              <button className="btn" onClick={onOpenSettings}><Icon name="settings" /> Settings</button>
              <button className="btn" onClick={() => setHelp(true)}><Icon name="keyboard" /> Controls and shortcuts</button>
              {playtest
                ? <button className="btn primary" onClick={() => playtest.onExit()}><Icon name="back" /> Back to the editor</button>
                : <button className="btn primary" onClick={exit} data-testid="exit-home"><Icon name="back" /> Save and return to the start screen</button>}
            </div>
            <p className="muted">Time: {session.isPlanet ? 'one world clock runs everywhere; each region shows its own local time and is caught up when you return (up to two hours are replayed exactly, longer gaps are summarised).' : 'this world keeps its own clock and only runs while it is open.'}</p>
          </PanelShell>
        )}
        {panel === 'layers' && (
          <LayersPanel
            view={view} layers={view === 'orbit' ? orbitLayers : layers} counts={snap?.counts} status={snap?.region}
            onToggle={(id) => (view === 'orbit' ? setOrbitLayers((l) => ({ ...l, [id]: !l[id] })) : setLayers((l) => ({ ...l, [id]: !l[id] })))}
            onClose={() => setPanel(null)}
          />
        )}
        {panel === 'measure' && (
          <MeasurePanel
            view={view} measure={measure} hover={hover} geoOf={geoOf}
            onUndo={() => setMeasure((m) => (inRegion ? measureOf(m.points.slice(0, -1), world) : { points: m.points.slice(0, -1), ground: 0, flat: 0 }))}
            onClear={() => setMeasure({ points: [], ground: 0, flat: 0 })}
            onSaveMark={() => askPlacemark(measure.points.at(-1))}
            onClose={() => {
              setPanel(null);
              setTool(null);
            }}
          />
        )}
        {panel === 'tours' && (
          <ToursPanel
            tours={session.tours()} draft={tourDraft} playing={tour} canAddStop={!tour}
            onPlay={playTour} onStop={() => stopTour('Tour stopped')} onAddStop={addTourStop}
            onMoveStop={(k, d) => setTourDraft((list) => {
              const out = list.slice();
              [out[k], out[k + d]] = [out[k + d], out[k]];
              return out;
            })}
            onRemoveStop={(k) => setTourDraft((list) => list.filter((_, i) => i !== k))}
            onRenameStop={(k, label) => setTourDraft((list) => list.map((s, i) => (i === k ? { ...s, label } : s)))}
            onSaveDraft={(name) => {
              session.rec.tours = [...session.rec.tours, { id: lib.newId('tour'), name, stops: tourDraft }];
              setTourDraft([]);
              bump();
              setToast(`Tour “${name}” saved`);
              doSave();
            }}
            onDiscardDraft={() => setTourDraft([])}
            onDelete={(t) => setConfirm({
              title: 'Delete this tour?', body: `“${t.name}” will be removed from this world.`, confirmLabel: 'Delete tour',
              onConfirm: () => {
                session.rec.tours = session.rec.tours.filter((x) => x.id !== t.id);
                bump();
                setConfirm(null);
                doSave();
              },
            })}
            onClose={() => setPanel(null)}
          />
        )}
        {panel === 'sandbox' && inRegion && (
          <SandboxPanel world={world} status={snap?.region} onStorm={sandbox.storm} onClear={sandbox.clear} onErupt={sandbox.erupt} onHiker={sandbox.hiker} onClose={() => setPanel(null)} />
        )}
      </aside>

      <aside className="side-right">
        {selection?.type === 'resident' && info && (
          <ResidentPanel
            info={info} following={followOf('resident', selection.id)}
            onFollow={() => {
              setStreet(false);
              setFollow({ type: 'resident', id: selection.id });
            }}
            onUnfollow={() => setFollow(null)} onSelectPlace={findPlace} onSelectResident={findResident} onSelectVehicle={selectVehicle} onClose={() => setSelection(null)}
          />
        )}
        {selection?.type === 'place' && info && (
          <PlacePanel
            info={info} onSelectResident={findResident} onClose={() => setSelection(null)}
            onOpenShopHere={() => {
              setMode('shop');
              setPendingPlot(selection.id);
            }}
          />
        )}
        {selection?.type === 'vehicle' && info && (
          <VehiclePanel
            info={info} following={followOf('vehicle', selection.id)}
            onFollow={() => {
              setStreet(false);
              setFollow({ type: 'vehicle', id: selection.id });
            }}
            onUnfollow={() => setFollow(null)} onSelectResident={findResident} onSelectPlace={findPlace} onClose={() => setSelection(null)}
          />
        )}
        {selection?.type === 'animal' && info && (
          <AnimalPanel
            info={info} following={followOf('animal', selection.id)}
            onFollow={() => {
              setStreet(false);
              setFollow({ type: 'animal', id: selection.id });
            }}
            onUnfollow={() => setFollow(null)} onClose={() => setSelection(null)}
          />
        )}
      </aside>

      {inRegion && panel !== 'search' && !(selection && isPhone()) && (
        <div className="map-dock">
          <MiniMap world={world} status={snap?.region} focus={focus} onJump={jump} compact={isPhone()} closures={[...(snap?.closures ?? []), ...(snap?.hazards ?? [])]} placemarks={regionMarks} you={street ? snap?.streetInfo : null} />
        </div>
      )}
      {!(isPhone() && (panel || selection)) && (
        <Compass
          bearingRef={bearingRef} showTilt={!!inRegion && !street}
          onNorth={() => (inRegion ? cameraApi.current?.north() : globeApi.current?.flyTo({ ...globeApi.current.getView(), lat: 0 }, { duration: 0.8 }))}
          onZoom={(f) => (inRegion ? cameraApi.current?.zoom(f) : globeApi.current?.zoom(f))}
          onTilt={(d) => cameraApi.current?.tilt(d)}
          onRotate={inRegion && !street ? (d) => cameraApi.current?.rotate(d) : null}
          onHelp={() => setHelp(true)}
        />
      )}

      {inRegion && (
        <footer className="ticker" aria-label="Recent events">
          {snap?.events?.map((e, i) => (
            <p key={`${e.t}-${i}`} className={`${i === 0 ? 'latest' : ''} ${e.kind ? `ev-${e.kind}` : ''}`}>
              <span className="time">{formatClock(e.t)}</span> {e.text}
            </p>
          ))}
        </footer>
      )}

      {busy && (
        <div className="transition" role="status" aria-live="polite" data-testid="transition">
          <div className="transition-card"><span className="spinner" aria-hidden="true" />{busy.label}…</div>
        </div>
      )}
      {progress && (
        <div className="progress" role="progressbar" aria-valuenow={progress.pct} aria-valuemin={0} aria-valuemax={100} aria-label={progress.label}>
          <span>{progress.label}… {progress.pct}%</span>
          <div className="bar"><div style={{ width: `${progress.pct}%` }} /></div>
        </div>
      )}
      {toast && <div className="toast" role="status" data-testid="toast">{toast}</div>}
      {help && <ShortcutHelp onClose={() => setHelp(false)} />}
      {prompt && <PromptDialog {...prompt} onCancel={() => setPrompt(null)} />}
      {confirm && <ConfirmDialog {...confirm} onCancel={() => setConfirm(null)} />}
    </div>
  );
}
