// Create Map: the map editor. The map document is the source of truth; the 3D view, navigation
// graph and warnings are rebuilt from it after every committed edit.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import { Line } from '@react-three/drei';
import * as THREE from 'three';
import { Scene } from '../scene/Scene.jsx';
import { makeGround } from '../scene/region/ground.js';
import { GEO } from '../scene/assets.js';
import { regionThumbnail } from '../scene/globe/planetTexture.js';
import Explore from './Explore.jsx';
import { PanelShell, ConfirmDialog } from './Panels.jsx';
import { Rail, Dock, Tabs, useShell, isPhone } from './Shell.jsx';
import { Compass, ShortcutHelp } from './ExplorePanels.jsx';
import {
  buildCustomWorld, cloneDoc, docHash, docHeight, addPath, addBuilding, moveBuilding, removeBuilding, removePath, joinCrossings, checkSegment, checkBuilding,
  snapPoint, brushTerrain, paintCells, scatterTrees, eraseTrees, stampVolcano, gradeAlong, cellsNear, buildingRect, frontDir, pathPoints, faceNearestPath,
  BUILDING_KINDS, PATH_KINDS, PAINT_TYPES, HABITATS, CELLS,
} from '../engine/custommap.js';
import { EditHistory } from '../engine/history.js';
import { validateMap, previewSeaLevel } from '../engine/mapcheck.js';
import { encodeMap, FILE_EXTENSION } from '../engine/mapfile.js';
import { SHOP_TYPES } from '../engine/catalog.js';
import { DAY_NAMES, formatClock } from '../engine/constants.js';
import { formatDistance } from '../engine/geo.js';
import { newWorldRecord } from '../app/session.js';
import { prefersReducedMotion } from '../persistence/settings.js';
import * as lib from '../persistence/library.js';
import { Icon } from './icons.jsx';

const BRUSH_TOOLS = new Set(['raise', 'lower', 'smooth', 'level', 'paint', 'habitat', 'trees']);
const EDITOR_TABS = [
  { id: 'terrain', icon: 'terrain', label: 'Terrain' },
  { id: 'roads', icon: 'roads', label: 'Roads and paths', short: 'Roads' },
  { id: 'objects', icon: 'home', label: 'Objects' },
  { id: 'environment', icon: 'tree', label: 'Environment', short: 'Nature' },
  { id: 'validation', icon: 'checks', label: 'Validation', short: 'Checks' },
];
// [section title, tools, tab]
const TOOL_GROUPS = [
  ['Shape the land', [['raise', 'terrain', 'Raise'], ['lower', 'lower', 'Lower'], ['smooth', 'smooth', 'Smooth'], ['level', 'level', 'Level'], ['paint', 'paint', 'Paint land'], ['sea', 'sea', 'Sea level']], 'terrain'],
  ['Draw', [['road', 'roads', 'Road'], ['sidewalk', 'street', 'Sidewalk'], ['trail', 'trail', 'Trail']], 'roads'],
  ['Buildings and landmarks', [['house', 'home', 'Home'], ['office', 'office', 'Workplace'], ['shop', 'shop', 'Shop'], ['school', 'school', 'School'], ['park', 'park', 'Park'], ['monument', 'monument', 'Monument'], ['lighthouse', 'lighthouse', 'Lighthouse'], ['pier', 'pier', 'Pier']], 'objects'],
  ['Nature and scenario', [['trees', 'tree', 'Trees'], ['habitat', 'habitat', 'Habitat'], ['volcano', 'volcano', 'Volcano'], ['scenario', 'scenario', 'Start & scenario']], 'environment'],
];
const TAB_OF = Object.fromEntries(TOOL_GROUPS.flatMap(([, list, tabId]) => list.map(([id]) => [id, tabId])));
const TOOL_HINT = {
  select: 'Tap a building, road or path to select it.',
  erase: 'Tap a building, road, path or clump of trees to remove it.',
  raise: 'Drag on the ground to raise it.', lower: 'Drag to lower the ground — below sea level it floods.', smooth: 'Drag to soften slopes.', level: 'Drag to flatten the ground to the height where you started.',
  paint: 'Drag to paint the kind of land. Forest grows trees.', sea: 'Slide to preview a new sea level, release to apply.',
  road: PATH_KINDS.road.hint, sidewalk: PATH_KINDS.sidewalk.hint, trail: PATH_KINDS.trail.hint,
  trees: 'Drag to plant trees.', habitat: 'Drag to mark where wildlife lives.', volcano: 'Tap where the volcano should rise. One per map.',
  scenario: 'When and how a playtest of this map begins.',
};
const labelOf = (b) => b.name || BUILDING_KINDS[b.kind].label;

// ------------------------------------------------------------------------------------------
// 3D overlays (rendered inside the scene canvas)

function BrushCursor({ hoverRef, radius, color }) {
  const ref = useRef();
  useFrame(() => {
    const h = hoverRef.current;
    if (!ref.current) return;
    ref.current.visible = !!h;
    if (h) {
      ref.current.position.set(h.x, h.y + 1.2, h.z);
      ref.current.scale.set(radius, 1, radius);
    }
  });
  return <mesh ref={ref} geometry={GEO.ring} visible={false} renderOrder={9}><meshBasicMaterial color={color} transparent opacity={0.9} depthTest={false} side={THREE.DoubleSide} /></mesh>;
}

function Ghost({ hoverRef, kind, rot: fixedRot, auto, docRef }) {
  const [rot, setRot] = useState(fixedRot);
  const want = useRef(fixedRot);
  useEffect(() => setRot(fixedRot), [fixedRot]);
  const ref = useRef();
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ color: '#22c55e', transparent: true, opacity: 0.5, depthWrite: false }), []);
  const K = BUILDING_KINDS[kind];
  const [fx, fz] = frontDir(rot);
  useFrame(() => {
    const h = hoverRef.current;
    if (!ref.current) return;
    ref.current.visible = !!h;
    if (!h) return;
    ref.current.position.set(h.x, h.y, h.z);
    const r = (auto && kind !== 'pier' ? faceNearestPath(docRef.current, h.x, h.z) : null) ?? fixedRot;
    if (r !== want.current) {
      want.current = r;
      setRot(r);
    }
    mat.color.set(checkBuilding(docRef.current, { kind, x: h.x, z: h.z, rot: r }).ok ? '#22c55e' : '#ef4444');
  });
  const odd = rot % 2 === 1;
  return (
    <group ref={ref} visible={false}>
      <mesh geometry={GEO.box} material={mat} scale={[odd ? K.d : K.w, kind === 'park' ? 1 : 7, odd ? K.w : K.d]} />
      {/* the front door side */}
      <mesh geometry={GEO.box} position={[fx * ((odd ? K.w : K.d) / 2 + 1.5), 0.2, fz * ((odd ? K.w : K.d) / 2 + 1.5)]} scale={[fx ? 3 : 5, 0.6, fz ? 3 : 5]}><meshBasicMaterial color="#facc15" /></mesh>
    </group>
  );
}

function PathDraft({ points, hoverRef, kind, docRef, ground }) {
  const live = useRef();
  const tip = useRef();
  const geo = useMemo(() => new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3)), []);
  const mat = useMemo(() => new THREE.LineBasicMaterial({ color: '#22c55e', depthTest: false }), []);
  useFrame(() => {
    const h = hoverRef.current;
    if (tip.current) {
      tip.current.visible = !!h;
      if (h) tip.current.position.set(h.sx ?? h.x, ground.h(h.sx ?? h.x, h.sz ?? h.z) + 1.5, h.sz ?? h.z);
    }
    if (!live.current) return;
    const last = points.at(-1);
    live.current.visible = !!(h && last);
    if (!h || !last) return;
    const b = { x: h.sx ?? h.x, z: h.sz ?? h.z };
    const pos = geo.attributes.position;
    pos.setXYZ(0, last.x, ground.h(last.x, last.z) + 1.5, last.z);
    pos.setXYZ(1, b.x, ground.h(b.x, b.z) + 1.5, b.z);
    pos.needsUpdate = true;
    mat.color.set(checkSegment(docRef.current, last, b, kind, { willGrade: kind !== 'trail' }).ok ? '#22c55e' : '#ef4444');
  });
  const pts = points.map((p) => [p.x, ground.h(p.x, p.z) + 1.5, p.z]);
  return (
    <group>
      {pts.length > 1 && <Line points={pts} color="#facc15" lineWidth={5} depthTest={false} renderOrder={9} />}
      {pts.map((p, k) => <mesh key={k} geometry={GEO.sphere} position={p} scale={[3.2, 3.2, 3.2]} renderOrder={10}><meshBasicMaterial color="#facc15" depthTest={false} /></mesh>)}
      <line ref={live} geometry={geo} material={mat} visible={false} renderOrder={9} frustumCulled={false} />
      <mesh ref={tip} geometry={GEO.sphere} scale={[3, 3, 3]} visible={false} renderOrder={10}><meshBasicMaterial color="#ffffff" depthTest={false} /></mesh>
    </group>
  );
}

/** Junction dots (snap targets) while drawing, selection outlines, and warning markers. */
function EditorMarks({ doc, world, ground, showNodes, selection, issues, onIssue }) {
  const nodes = useMemo(() => (showNodes ? Object.values(doc.nodes) : []), [doc, showNodes, world]); // eslint-disable-line react-hooks/exhaustive-deps
  const sel = selection?.type === 'building' ? doc.buildings.find((b) => b.id === selection.id) : null;
  const selPath = selection?.type === 'path' ? doc.paths.find((p) => p.id === selection.id) : null;
  let outline = null;
  if (sel) {
    const r = buildingRect(sel);
    const y = ground.h(sel.x, sel.z) + 0.6;
    outline = [[r.x0 - 1, y, r.z0 - 1], [r.x1 + 1, y, r.z0 - 1], [r.x1 + 1, y, r.z1 + 1], [r.x0 - 1, y, r.z1 + 1], [r.x0 - 1, y, r.z0 - 1]];
  }
  return (
    <group>
      {nodes.map((n, k) => <mesh key={k} geometry={GEO.sphere} position={[n.x, ground.h(n.x, n.z) + 1, n.z]} scale={[2.4, 2.4, 2.4]} renderOrder={8}><meshBasicMaterial color="#38bdf8" depthTest={false} /></mesh>)}
      {outline && <Line points={outline} color="#ffd23f" lineWidth={4} depthTest={false} renderOrder={9} />}
      {selPath && <Line points={pathPoints(doc, selPath).map((p) => [p.x, ground.road(p.x, p.z) + 1.4, p.z])} color="#ffd23f" lineWidth={6} depthTest={false} renderOrder={9} />}
      {issues.filter((i) => i.level !== 'info').slice(0, 30).map((i) => (
        <group key={i.id} position={[i.x, ground.h(i.x, i.z) + 16, i.z]} onClick={(e) => {
          if (e.delta > 8) return;
          e.stopPropagation();
          onIssue(i);
        }}>
          <mesh geometry={GEO.cone} rotation={[Math.PI, 0, 0]} scale={[7, 11, 7]} renderOrder={11}><meshBasicMaterial color={i.level === 'error' ? '#dc2626' : '#f59e0b'} depthTest={false} /></mesh>
        </group>
      ))}
    </group>
  );
}

// ------------------------------------------------------------------------------------------

export default function Editor({ initialDoc, worldId: initialWorldId, draftId, settings, worlds, onExit, onOpenSettings, onLibraryChange, download }) {
  const docRef = useRef(initialDoc);
  const historyRef = useRef(null);
  historyRef.current ??= new EditHistory();
  const doc = docRef.current;
  const history = historyRef.current;
  const [version, setVersion] = useState(0);
  const [tool, setToolState] = useState('select');
  const [opts, setOpts] = useState({ radius: 40, strength: 2, paint: 3, habitat: 1, shopType: 'grocer', rot: 0, autoFace: true });
  const [selection, setSelection] = useState(null);
  const [draft, setDraftState] = useState([]); // points of the path being drawn
  const draftRef = useRef([]); // read synchronously by pointer handlers, so quick clicks never see a stale path
  const setDraft = useCallback((pts) => {
    draftRef.current = pts;
    setDraftState(pts);
  }, []);
  const [status, setStatus] = useState(null); // { text, bad }
  const [seaPreview, setSeaPreview] = useState(null);
  const [moving, setMoving] = useState(false);
  const [worldId, setWorldId] = useState(initialWorldId);
  const [saved, setSaved] = useState({ hash: initialWorldId ? docHash(initialDoc) : null, at: null, draftAt: null });
  const [playtest, setPlaytest] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const [help, setHelp] = useState(false);
  const shell = useShell();
  const [tab, setTab] = useState('terrain');
  const [dockOpen, setDockOpen] = useState(true);
  // on a phone the sheet starts collapsed to its title, so the map is what you see first
  useEffect(() => {
    if (isPhone()) shell.setSheet('peek');
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // the panel follows the tool, however the tool was chosen; on a phone, picking a tool gets the sheet out of the way
  useEffect(() => {
    if (TAB_OF[tool]) setTab(TAB_OF[tool]);
    if (isPhone() && tool !== 'select' && tool !== 'scenario' && tool !== 'sea') shell.setSheet('peek');
  }, [tool]); // eslint-disable-line react-hooks/exhaustive-deps
  // selecting something shows its details
  useEffect(() => {
    if (!selection) return;
    setDockOpen(true);
    shell.setSheet('open');
  }, [selection?.type, selection?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const hoverRef = useRef(null);
  const strokeRef = useRef(null);
  const liveRef = useRef(null);
  const cameraApi = useRef(null);
  const focusRef = useRef(null);
  const bearingRef = useRef(0);
  const statsRef = useRef({ frames: 0, frameMs: 0, simMs: 0, calls: 0, triangles: 0 });
  const playRef = useRef({ paused: true, rate: 0, busy: false });
  const toolRef = useRef(tool);
  toolRef.current = tool;

  // the world, its ground helper and its warnings are derived from the document
  const world = useMemo(() => buildCustomWorld(doc), [version]); // eslint-disable-line react-hooks/exhaustive-deps
  const ground = useMemo(() => makeGround(world), [world]);
  const issues = useMemo(() => validateMap(doc, world), [world]); // eslint-disable-line react-hooks/exhaustive-deps
  const hash = useMemo(() => docHash(doc), [version]); // eslint-disable-line react-hooks/exhaustive-deps
  const dirty = hash !== saved.hash;
  // a stand-in clock: the editor is always lit like late morning, whatever the map's starting time
  const simRef = useRef(null);
  simRef.current = useMemo(() => ({ t: 11 * 3600, acc: 0, weather: null, region: true, alpha: 0, advance: () => 0, residents: [], vehicles: [], animals: [], closures: new Set() }), []);

  const say = useCallback((text, bad = false) => setStatus(text ? { text, bad } : null), []);
  const changed = useCallback(() => setVersion((v) => v + 1), []);

  /** Run one undoable edit. Errors leave the map untouched and are shown to the player. */
  const edit = useCallback((label, fn, okText = null) => {
    try {
      const out = history.run(docRef.current, label, fn);
      changed();
      if (okText) say(okText);
      return out ?? true;
    } catch (err) {
      say(err.message, true);
      return null;
    }
  }, [history, changed, say]);

  const setTool = useCallback((t) => {
    setToolState(t);
    setDraft([]);
    setMoving(false);
    setSeaPreview(null);
    hoverRef.current = null;
    say(TOOL_HINT[t] ?? `Tap the ground to place a ${BUILDING_KINDS[t]?.label.toLowerCase()}. It faces the yellow edge.`);
  }, [say]);

  const undo = useCallback(() => {
    const label = history.undo(docRef.current);
    if (label) {
      changed();
      setSelection(null);
      setDraft([]);
      say(`Undid: ${label}`);
    }
  }, [history, changed, say]);
  const redo = useCallback(() => {
    const label = history.redo(docRef.current);
    if (label) {
      changed();
      setSelection(null);
      say(`Redid: ${label}`);
    }
  }, [history, changed, say]);

  // ---------------------------------------------------------------- drafts and saving
  useEffect(() => {
    if (version === 0 && !dirty) return undefined;
    const write = async () => {
      try {
        const h = docHash(docRef.current);
        await lib.saveDraft(draftId, { doc: cloneDoc(docRef.current), worldId, name: docRef.current.name });
        setSaved((s) => ({ ...s, draftAt: Date.now(), draftHash: h }));
      } catch { /* drafts are best-effort */ }
    };
    const id = setTimeout(write, 1200);
    // leaving the page before the timer fires still keeps the latest edit
    const onHide = () => {
      if (document.visibilityState === 'hidden') write();
    };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', write);
    return () => {
      clearTimeout(id);
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', write);
    };
  }, [version, draftId, worldId, dirty]);

  const save = useCallback(async () => {
    const d = docRef.current;
    try {
      const snapshot = cloneDoc(d);
      const thumbnail = regionThumbnail(buildCustomWorld(snapshot));
      let id = worldId;
      if (id && (await lib.getWorld(id))) await lib.patchWorld(id, { name: d.name, seed: d.seed, thumbnail, editedAt: Date.now() });
      else {
        const rec = newWorldRecord('map', { name: lib.uniqueName(worlds, d.name), seed: d.seed });
        if (rec.name !== d.name) {
          d.name = rec.name;
          snapshot.name = rec.name;
        }
        rec.thumbnail = thumbnail;
        await lib.putWorld(rec);
        id = rec.id;
        setWorldId(id);
      }
      await lib.saveMapDoc(id, snapshot);
      await lib.deleteDraft(draftId).catch(() => {});
      setSaved({ hash: docHash(d), at: Date.now(), draftAt: null, draftHash: null });
      changed();
      onLibraryChange?.();
      say(`Saved “${d.name}” to My Worlds`);
      return id;
    } catch (err) {
      say(`Couldn’t save: ${err.message}`, true);
      return null;
    }
  }, [worldId, worlds, draftId, changed, onLibraryChange, say]);

  const exportMap = useCallback(() => {
    const d = docRef.current;
    download(`${d.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'map'}${FILE_EXTENSION}`, encodeMap(d));
    say(`Exported “${d.name}” as a Uniseed map file`);
  }, [download, say]);

  const startPlaytest = useCallback(() => {
    const snapshot = cloneDoc(docRef.current);
    setPlaytest({ doc: snapshot, before: docHash(docRef.current), key: Date.now() });
  }, []);

  // ---------------------------------------------------------------- pointer work on the terrain
  const cellsOfStroke = useRef(new Set());
  const dab = useCallback((x, z) => {
    const d = docRef.current;
    const s = strokeRef.current;
    const t = toolRef.current;
    const o = s.opts;
    const touch = (layer, c) => {
      s.touch(layer, c);
      if (layer === 'heights') cellsOfStroke.current.add(c);
    };
    if (t === 'raise' || t === 'lower') brushTerrain(d, t, x, z, o.radius, o.strength, touch);
    else if (t === 'smooth') brushTerrain(d, 'smooth', x, z, o.radius, 1, touch);
    else if (t === 'level') {
      const target = s.level;
      const i0 = Math.max(0, Math.round((x - o.radius + 800) / 10));
      const i1 = Math.min(160, Math.round((x + o.radius + 800) / 10));
      const j0 = Math.max(0, Math.round((z - o.radius + 800) / 10));
      const j1 = Math.min(160, Math.round((z + o.radius + 800) / 10));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const dist = Math.hypot(-800 + i * 10 - x, -800 + j * 10 - z);
        if (dist > o.radius) continue;
        const c = j * 161 + i;
        touch('heights', c);
        d.heights[c] += (target - d.heights[c]) * Math.min(1, 0.35 + 0.65 * (1 - dist / o.radius));
      }
    } else if (t === 'paint') paintCells(d, 'biome', o.paint, x, z, o.radius, touch);
    else if (t === 'habitat') paintCells(d, 'habitat', o.habitat, x, z, o.radius, touch);
    else if (t === 'trees') scatterTrees(d, x, z, o.radius, Math.max(2, Math.round(o.radius / 9)), s.n++);
    // show terrain changes immediately; colours and everything built on top follow on release
    if (cellsOfStroke.current.size && liveRef.current) {
      const cells = [...cellsOfStroke.current];
      for (const c of cells) world.terrain.heights[c] = d.heights[c] - d.seaLevel;
      liveRef.current(world.terrain.heights, cells);
      cellsOfStroke.current.clear();
    }
  }, [world]);

  const endStroke = useCallback(() => {
    const s = strokeRef.current;
    if (!s) return;
    strokeRef.current = null;
    if (history.commit(docRef.current)) {
      changed();
      say(`${s.label} — ${history.undoStack.length} edit${history.undoStack.length === 1 ? '' : 's'} so far`);
    }
  }, [history, changed, say]);

  useEffect(() => {
    window.addEventListener('pointerup', endStroke);
    window.addEventListener('pointercancel', endStroke);
    return () => {
      window.removeEventListener('pointerup', endStroke);
      window.removeEventListener('pointercancel', endStroke);
    };
  }, [endStroke]);

  const finishPath = useCallback((pts = null) => {
    const points = pts ?? draftRef.current;
    if (points.length < 2) {
      setDraft([]);
      return;
    }
    const kind = toolRef.current;
    const res = edit(`Draw ${PATH_KINDS[kind].label.toLowerCase()}`, (touch) => {
      const line = points.map((p) => ({ x: p.x, z: p.z }));
      // roads and pavements bed themselves into the ground; trails follow it as it is
      if (kind !== 'trail') gradeAlong(docRef.current, line, kind === 'road' ? 20 : 9, touch, { protectBuildings: true });
      return addPath(docRef.current, kind, line);
    });
    if (res) {
      const p = docRef.current.paths.find((x) => x.id === res.id);
      say(`${p.name} built${res.junctions ? ` with ${res.junctions} new junction${res.junctions === 1 ? '' : 's'}` : ''}. Keep drawing, or pick another tool.`);
    }
    setDraft([]);
  }, [edit, say, setDraft]);

  const nearestPath = (x, z, max = 9) => {
    const d = docRef.current;
    let best = null;
    for (const p of d.paths) for (let k = 1; k < p.nodes.length; k++) {
      const a = d.nodes[p.nodes[k - 1]];
      const b = d.nodes[p.nodes[k]];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)));
      const dist = Math.hypot(x - (a.x + dx * t), z - (a.z + dz * t));
      if (dist <= max && (!best || dist < best.dist)) best = { id: p.id, dist };
    }
    return best?.id ?? null;
  };

  const groundClick = useCallback((pt) => {
    const d = docRef.current;
    const t = toolRef.current;
    const { x, z } = pt;
    if (moving && selection?.type === 'building') {
      const b = d.buildings.find((o) => o.id === selection.id);
      if (edit(`Move ${labelOf(b)}`, (touch) => {
        for (const c of cellsNear(buildingRect({ ...b, x, z }))) touch('heights', c);
        moveBuilding(d, b.id, x, z);
      }, `Moved ${labelOf(b)}`)) setMoving(false);
      return;
    }
    if (PATH_KINDS[t]) {
      const snap = snapPoint(d, x, z);
      const p = snap ? { x: snap.x, z: snap.z, snapped: snap.type } : { x, z };
      const draft = draftRef.current;
      const last = draft.at(-1);
      if (last) {
        const c = checkSegment(d, last, p, t, { willGrade: t !== 'trail' });
        if (!c.ok) {
          say(c.reason, true);
          return;
        }
        say(`${c.reason ? `${c.reason}. ` : ''}${draft.length + 1} points — press Enter, double-tap or use Finish to build it.`);
      } else if (docHeight(d, p.x, p.z) < 0.3) {
        say('Start on dry land', true);
        return;
      } else say(snap ? `Joined to ${snap.type === 'node' ? 'a junction' : 'an existing path'}. Tap the next point.` : 'Tap the next point.');
      setDraft([...draft, p]);
      return;
    }
    if (BUILDING_KINDS[t]) {
      const spec = { kind: t, x, z, rot: (opts.autoFace && t !== 'pier' ? faceNearestPath(d, x, z) : null) ?? opts.rot, shopType: opts.shopType };
      const b = edit(`Place ${BUILDING_KINDS[t].label.toLowerCase()}`, (touch) => {
        for (const c of cellsNear(buildingRect(spec))) touch('heights', c);
        return addBuilding(d, spec);
      });
      if (b) {
        setSelection({ type: 'building', id: b.id });
        const w = buildCustomWorld(d);
        say(w.info.buildings[b.id].attached ? `${labelOf(b)} placed and connected to ${w.plots.find((p) => p.id === b.id).street}.` : `${labelOf(b)} placed — but nothing reaches it yet. Draw a road or path within 45 m.`, !w.info.buildings[b.id].attached);
      }
      return;
    }
    if (t === 'volcano') {
      edit('Raise a volcano', (touch) => stampVolcano(d, x, z, { r: Math.max(110, opts.radius * 3), peak: 110 }, touch), 'A volcano rises. Trails near the crater will close when it erupts.');
      return;
    }
    if (t === 'erase') {
      const pid = nearestPath(x, z);
      if (pid) {
        const p = d.paths.find((o) => o.id === pid);
        edit(`Remove ${p.name}`, () => removePath(d, pid), `Removed ${p.name}`);
      } else if (d.trees.some((tr) => Math.hypot(tr.x - x, tr.z - z) < opts.radius)) edit('Remove trees', () => eraseTrees(d, x, z, opts.radius), 'Trees removed');
      else say('Nothing to erase here');
      return;
    }
    if (t === 'select') {
      const pid = nearestPath(x, z);
      setSelection(pid ? { type: 'path', id: pid } : null);
    }
  }, [edit, moving, opts, say, selection, setDraft]);

  const terrainHandlers = useMemo(() => ({
    onPointerDown: (e) => {
      const t = toolRef.current;
      if (!BRUSH_TOOLS.has(t) || e.button > 0) return;
      e.stopPropagation();
      const label = { raise: 'Raise terrain', lower: 'Lower terrain', smooth: 'Smooth terrain', level: 'Level terrain', paint: 'Paint land', habitat: 'Paint habitat', trees: 'Plant trees' }[t];
      strokeRef.current = { touch: history.begin(docRef.current, label), label, last: { x: e.point.x, z: e.point.z }, level: docRef.current.heights[Math.round((e.point.z + 800) / 10) * 161 + Math.round((e.point.x + 800) / 10)], opts, n: 0 };
      dab(e.point.x, e.point.z);
    },
    onPointerMove: (e) => {
      const snap = PATH_KINDS[toolRef.current] ? snapPoint(docRef.current, e.point.x, e.point.z) : null;
      hoverRef.current = { x: e.point.x, y: e.point.y, z: e.point.z, sx: snap?.x, sz: snap?.z };
      const s = strokeRef.current;
      if (!s) return;
      if (Math.hypot(e.point.x - s.last.x, e.point.z - s.last.z) < Math.max(4, s.opts.radius * 0.3)) return;
      s.last = { x: e.point.x, z: e.point.z };
      dab(e.point.x, e.point.z);
    },
    onPointerOut: () => {
      hoverRef.current = null;
    },
    onClick: (e) => {
      if (e.delta > 8 || BRUSH_TOOLS.has(toolRef.current)) return;
      e.stopPropagation();
      groundClick(e.point);
    },
    onDoubleClick: (e) => {
      if (!PATH_KINDS[toolRef.current]) return;
      e.stopPropagation();
      finishPath();
    },
  }), [dab, groundClick, finishPath, history, opts]);

  const selectPlace = useCallback((id) => {
    if (!id) return;
    const d = docRef.current;
    const b = d.buildings.find((o) => o.id === id);
    if (!b) return;
    if (toolRef.current === 'erase') {
      edit(`Remove ${labelOf(b)}`, () => removeBuilding(d, id), `Removed ${labelOf(b)}`);
      setSelection(null);
    } else setSelection({ type: 'building', id });
  }, [edit]);

  // ---------------------------------------------------------------- fixes for warnings
  const focusIssue = useCallback((i) => {
    cameraApi.current?.focus(i.x, i.z, 260);
    if (i.fix?.buildingId) setSelection({ type: 'building', id: i.fix.buildingId });
  }, []);

  const applyFix = useCallback((i) => {
    const d = docRef.current;
    const f = i.fix;
    if (f.type === 'select') {
      setToolState('select');
      focusIssue(i);
      say('Selected. Move it next to a road, or draw a road or path to its door.');
    } else if (f.type === 'removePath') edit('Remove flooded path', () => removePath(d, f.pathId), 'Path removed');
    else if (f.type === 'join') edit('Add junction', () => joinCrossings(d, d.paths.find((p) => p.id === f.a)), 'Junction added — the paths now connect');
    else if (f.type === 'connect') {
      const ok = edit('Connect with a road', (touch) => {
        gradeAlong(d, [f.a, f.b], 30, touch);
        return addPath(d, 'road', [f.a, f.b]);
      }, 'Connected with a new road');
      if (!ok) say('A straight road won’t fit there (water or buildings in the way). Draw one by hand with the Road tool.', true);
    } else if (f.type === 'raise') {
      const b = d.buildings.find((o) => o.id === f.buildingId);
      edit('Raise the ground', (touch) => {
        const r = buildingRect(b);
        for (const c of cellsNear(r, 16)) {
          const i2 = c % 161;
          const dist = Math.hypot(Math.max(r.x0 - (-800 + i2 * 10), 0, -800 + i2 * 10 - r.x1), Math.max(r.z0 - (-800 + ((c - i2) / 161) * 10), 0, -800 + ((c - i2) / 161) * 10 - r.z1));
          if (dist > 16) continue;
          touch('heights', c);
          d.heights[c] = Math.max(d.heights[c], d.seaLevel + 1.6 * (1 - dist / 22));
        }
      }, 'Ground raised above the water');
    }
  }, [edit, focusIssue, say]);

  // ---------------------------------------------------------------- keyboard
  useEffect(() => {
    if (playtest) return undefined;
    const onKey = (e) => {
      const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redo();
        return;
      }
      if (mod && e.key.toLowerCase() === 's') {
        e.preventDefault();
        save();
        return;
      }
      if (typing || mod) return;
      if (e.key === 'Enter' && draft.length) finishPath();
      else if (e.key === 'Escape') {
        if (help) setHelp(false);
        else if (confirm) setConfirm(null);
        else if (draft.length) {
          setDraft([]);
          say('Path cancelled');
        } else if (moving) setMoving(false);
        else if (selection) setSelection(null);
        else if (tool !== 'select') setTool('select');
      } else if (e.key === 'Backspace' && draft.length) setDraft(draft.slice(0, -1));
      else if ((e.key === 'Delete' || e.key === 'Backspace') && selection) {
        const d = docRef.current;
        if (selection.type === 'building') edit('Remove building', () => removeBuilding(d, selection.id), 'Removed');
        else edit('Remove path', () => removePath(d, selection.id), 'Removed');
        setSelection(null);
      } else if (e.key === '[') setOpts((o) => ({ ...o, radius: Math.max(10, o.radius - 10) }));
      else if (e.key === ']') setOpts((o) => ({ ...o, radius: Math.min(160, o.radius + 10) }));
      else if (e.key.toLowerCase() === 'r' && BUILDING_KINDS[tool]) setOpts((o) => ({ ...o, rot: (o.rot + 1) % 4, autoFace: false }));
      else if (e.key === '?') setHelp((h) => !h);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [undo, redo, save, draft, finishPath, selection, moving, tool, setTool, edit, say, help, confirm, playtest]);

  useEffect(() => {
    window.__editor = {
      get doc() {
        return docRef.current;
      },
      get world() {
        return world;
      },
      get issues() {
        return issues;
      },
      get hash() {
        return docHash(docRef.current);
      },
      history,
      project: (x, z) => cameraApi.current?.project(x, heightOf(world, x, z), z),
      focus: (x, z, zoom) => cameraApi.current?.focus(x, z, zoom),
      camera: () => cameraApi.current,
      height: (x, z) => docHeight(docRef.current, x, z),
      stats: () => ({ ...statsRef.current }),
    };
    return () => {
      delete window.__editor;
    };
  }, [world, issues, history]);

  // ---------------------------------------------------------------- playtest
  if (playtest) {
    return (
      <Explore
        key={playtest.key} rec={{ id: 'playtest', kind: 'map', name: playtest.doc.name, seed: playtest.doc.seed }} doc={playtest.doc} start="fresh" settings={settings}
        onOpenSettings={onOpenSettings}
        playtest={{
          onExit: () => {
            const same = docHash(docRef.current) === playtest.before;
            setPlaytest(null);
            say(same ? 'Back in the editor — your map is exactly as you left it.' : 'Back in the editor.', !same);
          },
        }}
        onExit={() => setPlaytest(null)}
      />
    );
  }

  const selB = selection?.type === 'building' ? doc.buildings.find((b) => b.id === selection.id) : null;
  const selP = selection?.type === 'path' ? doc.paths.find((p) => p.id === selection.id) : null;
  const errors = issues.filter((i) => i.level === 'error').length;
  const warns = issues.filter((i) => i.level === 'warn').length;
  const brush = BRUSH_TOOLS.has(tool);
  const sea = seaPreview !== null ? previewSeaLevel(doc, seaPreview) : null;
  const update = (label, fn) => edit(label, fn);
  const pathLen = (p) => pathPoints(doc, p).reduce((s, q, k, a) => (k ? s + Math.hypot(q.x - a[k - 1].x, q.z - a[k - 1].z) : 0), 0);

  const phone = isPhone();
  const toolTab = TAB_OF[tool];
  const pickTab = (id) => {
    setTab(id);
    setDockOpen(true);
    shell.setSheet('open');
  };
  const checksBadge = errors ? String(errors) : warns ? String(warns) : 'OK';
  const checksTone = errors ? 'bad' : warns ? 'warn' : 'ok';
  const tabs = EDITOR_TABS.map((t) => (t.id === 'validation' ? { ...t, badge: checksBadge, badgeTone: checksTone } : t));
  const tabTools = TOOL_GROUPS.filter(([, , tabId]) => tabId === tab);
  const railItems = [
    { id: 'tools', icon: 'tools', label: dockOpen ? 'Hide the tool panel' : 'Show the tool panel', short: 'Tools', current: dockOpen && tab !== 'validation', onClick: () => (dockOpen && tab !== 'validation' ? setDockOpen(false) : pickTab(tab === 'validation' ? (toolTab ?? 'terrain') : tab)), testid: 'rail-tools' },
    { id: 'checks', icon: 'checks', label: `Validation: ${errors ? `${errors} problem${errors === 1 ? '' : 's'}` : warns ? `${warns} warning${warns === 1 ? '' : 's'}` : 'no problems'}`, short: 'Checks', current: dockOpen && tab === 'validation', onClick: () => (dockOpen && tab === 'validation' ? setDockOpen(false) : pickTab('validation')), badge: checksBadge, badgeTone: checksTone, testid: 'rail-checks' },
    'spacer',
    'sep',
    { id: 'settings', icon: 'settings', label: 'Settings', onClick: onOpenSettings, testid: 'rail-settings' },
    !phone && { id: 'help', icon: 'keyboard', label: 'Controls and shortcuts', short: 'Help', onClick: () => setHelp(true), testid: 'rail-help' },
  ];

  return (
    <div className={`editor app shell tool-${tool} ${shell.collapsed ? 'rail-collapsed' : ''} ${dockOpen ? 'has-dock' : ''} ${phone && dockOpen && shell.sheet === 'open' ? 'has-sheet' : ''}`} data-testid="editor" data-tool={tool} data-tab={tab} data-version={version}>
      <Rail
        label="Editor" items={railItems} collapsed={shell.collapsed} onToggle={() => shell.setCollapsed(!shell.collapsed)}
        brand={(
          <button className="rail-brand" data-testid="editor-exit" data-tip="Exit the editor" aria-label="Exit the editor" onClick={() => (dirty
            ? setConfirm({ title: 'Leave the editor?', body: `“${doc.name}” has changes that aren’t saved to My Worlds. They are kept as a draft you can resume from the start screen.`, confirmLabel: 'Leave without saving', onConfirm: onExit })
            : onExit())}>
            <span className="logo" aria-hidden="true"><Icon name="back" /></span>
            <span className="brand-text"><strong>Exit</strong><small>Create Map</small></span>
          </button>
        )}
      />
      {dockOpen && (
        <Dock sheet={shell.sheet} onSheet={shell.setSheet} label="Editing tools">
          <PanelShell title="Build" subtitle={doc.name} onClose={() => setDockOpen(false)} labelledBy="tools-title" className="tools-panel">
            <div className="seg" role="group" aria-label="Pointer">
              <button className={`seg-btn ${tool === 'select' ? 'on' : ''}`} onClick={() => setTool('select')} aria-pressed={tool === 'select'} data-testid="tool-select"><span aria-hidden="true"><Icon name="select" /></span> Select</button>
              <button className={`seg-btn ${tool === 'erase' ? 'on' : ''}`} onClick={() => setTool('erase')} aria-pressed={tool === 'erase'} data-testid="tool-erase"><span aria-hidden="true"><Icon name="erase" /></span> Erase</button>
            </div>
            {(selB || selP) && (
              <section className="card selected-card" aria-labelledby="inspector-title">
                <header className="selected-head">
                  <div><h3 id="inspector-title">{selB ? labelOf(selB) : selP.name}</h3><p className="sub">{selB ? BUILDING_KINDS[selB.kind].label : `${PATH_KINDS[selP.kind].label} · ${formatDistance(pathLen(selP))}`}</p></div>
                  <button className="icon-btn" onClick={() => setSelection(null)} aria-label="Clear selection" data-testid="inspector-close"><Icon name="close" /></button>
                </header>
            {selB && (
              <div className="inspector-form" data-testid="inspector">
                {selB.kind !== 'house' && (
                  <label>Name<input value={selB.name} maxLength={60} data-testid="inspect-name" onChange={(e) => update('Rename', () => {
                    selB.name = e.target.value.slice(0, 60);
                  })} /></label>
                )}
                {selB.kind === 'shop' && (
                  <label>Kind of shop
                    <select value={selB.shopType} data-testid="inspect-shop" onChange={(e) => update('Change shop', () => {
                      selB.shopType = e.target.value;
                    })}>{Object.entries(SHOP_TYPES).map(([id, m]) => <option key={id} value={id}>{m.label} — {m.staff || 1} staff</option>)}</select>
                  </label>
                )}
                {selB.kind === 'office' && (
                  <>
                    <label>Jobs here: {selB.jobs}
                      <input type="range" min="0" max="20" value={selB.jobs} data-testid="inspect-jobs" onChange={(e) => update('Change jobs', () => {
                        selB.jobs = Number(e.target.value);
                      })} />
                    </label>
                    <label>Storeys: {selB.storeys}
                      <input type="range" min="1" max="12" value={selB.storeys} onChange={(e) => update('Change storeys', () => {
                        selB.storeys = Number(e.target.value);
                      })} />
                    </label>
                  </>
                )}
                {selB.kind === 'house' && (
                  <label>People living here
                    <select value={selB.residents ?? 0} data-testid="inspect-residents" onChange={(e) => update('Change household', () => {
                      if (Number(e.target.value)) selB.residents = Number(e.target.value);
                      else delete selB.residents;
                    })}>
                      <option value={0}>Automatic (from the seed)</option>
                      {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
                    </select>
                  </label>
                )}
                <p className="muted" data-testid="inspect-access">
                  {world.info.buildings[selB.id]?.attached
                    ? `Entrance on ${world.plots.find((p) => p.id === selB.id)?.street} (${PATH_KINDS[world.info.buildings[selB.id].pathKind].label.toLowerCase()}, ${Math.round(world.info.buildings[selB.id].dist)} m from the door)${world.info.buildings[selB.id].pathKind === 'road' ? ' — cars can park here.' : ' — on foot only.'}`
                    : 'No access: nothing within 45 m of the entrance.'}
                </p>
                <div className="btn-row">
                  <button className="btn small" data-testid="inspect-rotate" onClick={() => update('Rotate', (touch) => {
                    for (const c of cellsNear(buildingRect({ ...selB, rot: (selB.rot + 1) % 4 }))) touch('heights', c);
                    moveBuilding(doc, selB.id, selB.x, selB.z, selB.rot + 1);
                  })}><Icon name="rotate-right" /> Rotate</button>
                  <button className={`btn small ${moving ? 'on' : ''}`} data-testid="inspect-move" onClick={() => {
                    setMoving(!moving);
                    say(moving ? null : 'Tap the ground where it should move to.');
                  }}><Icon name="move" /> Move</button>
                  <button className="btn small danger-outline" data-testid="inspect-delete" onClick={() => {
                    update('Remove building', () => removeBuilding(doc, selB.id));
                    setSelection(null);
                  }}>Delete</button>
                </div>
              </div>
            )}
            {selP && (
              <div className="inspector-form" data-testid="inspector">
                <label>Name<input value={selP.name} maxLength={60} data-testid="inspect-name" onChange={(e) => update('Rename', () => {
                  selP.name = e.target.value.slice(0, 60);
                })} /></label>
                <label>Type
                  <select value={selP.kind} data-testid="inspect-path-kind" onChange={(e) => update('Change path type', () => {
                    selP.kind = e.target.value;
                  })}>{Object.entries(PATH_KINDS).map(([id, k]) => <option key={id} value={id}>{k.label}</option>)}</select>
                </label>
                <p className="muted">{PATH_KINDS[selP.kind].hint} {world.info.bridges.filter((b) => b.pathId === selP.id).length ? `Bridges: ${world.info.bridges.filter((b) => b.pathId === selP.id).map((b) => formatDistance(b.len)).join(', ')}.` : ''}</p>
                <div className="btn-row">
                  <button className="btn small danger-outline" data-testid="inspect-delete" onClick={() => {
                    update('Remove path', () => removePath(doc, selP.id));
                    setSelection(null);
                  }}>Delete</button>
                </div>
              </div>
            )}
              </section>
            )}
            <Tabs tabs={tabs} value={tab} onChange={setTab} label="Editor sections" />
            <div className="tab-body" role="tabpanel" id={`tabpanel-${tab}`} aria-labelledby={`tab-${tab}`}>
              {tabTools.map(([title, list]) => (
                <div className="tool-group" key={title}>
                  <h3 className="section-title">{title}</h3>
                  <div className="tool-grid">
                    {list.map(([id, icon, label]) => (
                      <button key={id} className={`btn ${tool === id ? 'on' : ''}`} onClick={() => setTool(id)} aria-pressed={tool === id} data-testid={`tool-${id}`}>
                        <Icon name={icon} /> {label}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
              <div className="checks" hidden={tab !== 'validation'}>
                  <p className="empty">{doc.buildings.filter((b) => b.kind === 'house').length} homes · {doc.paths.length} roads and paths</p>
              {!issues.length && <p className="issue-ok" data-testid="issues-ok"><Icon name="ok" /> Everything is connected and on dry land.</p>}
              <ul className="issues" data-testid="issues">
                {issues.map((i) => (
                  <li key={i.id} className={`issue ${i.level}`} data-testid="issue" data-issue-id={i.id}>
                    {i.text}
                    <div className="btn-row">
                      {i.level !== 'info' && <button className="btn small" onClick={() => focusIssue(i)}>Show</button>}
                      {i.fix && <button className="btn small primary" onClick={() => applyFix(i)} data-testid="issue-fix">{i.fix.label}</button>}
                    </div>
                  </li>
                ))}
              </ul>
              </div>
              {tab !== 'validation' && (toolTab === tab || tool === 'select' || tool === 'erase') && (
          <div className="tool-opts" data-testid="tool-options">
            {(brush || tool === 'erase' || tool === 'volcano') && (
              <label>Brush size: {tool === 'volcano' ? Math.max(110, opts.radius * 3) : opts.radius} m
                <input type="range" min="10" max="160" step="5" value={opts.radius} onChange={(e) => setOpts({ ...opts, radius: Number(e.target.value) })} data-testid="brush-size" />
              </label>
            )}
            {(tool === 'raise' || tool === 'lower') && (
              <label>Strength: {opts.strength} m per stroke step
                <input type="range" min="0.5" max="8" step="0.5" value={opts.strength} onChange={(e) => setOpts({ ...opts, strength: Number(e.target.value) })} data-testid="brush-strength" />
              </label>
            )}
            {tool === 'paint' && (
              <label>Land type
                <select value={opts.paint} onChange={(e) => setOpts({ ...opts, paint: Number(e.target.value) })} data-testid="paint-type">
                  {PAINT_TYPES.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
                </select>
              </label>
            )}
            {tool === 'habitat' && (
              <label>Habitat
                <select value={opts.habitat} onChange={(e) => setOpts({ ...opts, habitat: Number(e.target.value) })} data-testid="habitat-type">
                  {HABITATS.map((h) => <option key={h.id} value={h.id}>{h.label}</option>)}
                </select>
              </label>
            )}
            {tool === 'shop' && (
              <label>Kind of shop
                <select value={opts.shopType} onChange={(e) => setOpts({ ...opts, shopType: e.target.value })} data-testid="shop-type">
                  {Object.entries(SHOP_TYPES).map(([id, m]) => <option key={id} value={id}>{m.label}</option>)}
                </select>
              </label>
            )}
            {BUILDING_KINDS[tool] && (
              <>
                <label className="check"><input type="checkbox" checked={opts.autoFace} onChange={(e) => setOpts({ ...opts, autoFace: e.target.checked })} data-testid="auto-face" /><span><strong>Face the nearest road</strong></span></label>
                <button className="btn small" onClick={() => setOpts({ ...opts, rot: (opts.rot + 1) % 4, autoFace: false })} data-testid="rotate-ghost"><Icon name="rotate-right" /> Rotate — faces {['south', 'west', 'north', 'east'][opts.rot]}</button>
              </>
            )}
            {PATH_KINDS[tool] && (
              <div className="btn-row">
                <button className="btn small primary" onClick={() => finishPath()} disabled={draft.length < 2} data-testid="path-finish">Finish ({draft.length} pts)</button>
                <button className="btn small" onClick={() => setDraft(draft.slice(0, -1))} disabled={!draft.length}>Undo point</button>
                <button className="btn small" onClick={() => setDraft([])} disabled={!draft.length}>Cancel</button>
              </div>
            )}
            {tool === 'sea' && (
              <>
                <label>Sea level
                  <span className="sea-row">
                    <input
                      type="range" min="-12" max="25" step="0.5" value={seaPreview ?? doc.seaLevel} data-testid="sea-level"
                      onChange={(e) => setSeaPreview(Number(e.target.value))}
                      onPointerUp={() => seaPreview !== null && seaPreview !== doc.seaLevel && update('Change sea level', () => {
                        doc.seaLevel = seaPreview;
                      }) && setSeaPreview(null)}
                      onKeyUp={(e) => e.key === 'Enter' && seaPreview !== null && update('Change sea level', () => {
                        doc.seaLevel = seaPreview;
                      }) && setSeaPreview(null)}
                    />
                    <output>{(seaPreview ?? doc.seaLevel) >= 0 ? '+' : ''}{(seaPreview ?? doc.seaLevel).toFixed(1)} m</output>
                  </span>
                </label>
                {sea && sea.delta !== 0 ? (
                  <p className={sea.buildings.length || sea.pathMetres ? 'warn-text' : 'muted'} data-testid="sea-preview">
                    {sea.delta > 0 ? `Rising ${sea.delta.toFixed(1)} m floods ${(sea.flooded.length / 100).toFixed(1)} ha of land` : `Falling ${(-sea.delta).toFixed(1)} m exposes ${(sea.exposed.length / 100).toFixed(1)} ha of seabed`}
                    {sea.buildings.length ? ` and would flood ${sea.buildings.slice(0, 3).map((b) => b.name).join(', ')}${sea.buildings.length > 3 ? ` and ${sea.buildings.length - 3} more` : ''}` : ''}
                    {sea.pathMetres ? `${sea.buildings.length ? ', plus' : ' and'} ${sea.pathMetres} m of road or path` : ''}.
                    <span className="btn-row">
                      <button className="btn small primary" data-testid="sea-apply" onClick={() => update('Change sea level', () => {
                        doc.seaLevel = seaPreview;
                      }) && setSeaPreview(null)}>Apply</button>
                      <button className="btn small" onClick={() => setSeaPreview(null)}>Cancel</button>
                    </span>
                  </p>
                ) : <span className="hint">The water moves as you slide; the coloured relief shows where the coast will be.</span>}
              </>
            )}
            {tool === 'volcano' && doc.volcano && (
              <button className="btn small" data-testid="remove-volcano" onClick={() => update('Retire the volcano', () => {
                doc.volcano = null;
                doc.settings.scenario = 'none';
              }) && say('The volcano is now just a mountain: no eruptions, no closures. The peak itself stays — lower it with the terrain tools.')}>Make {doc.volcano.name} an ordinary mountain</button>
            )}
            {tool === 'scenario' && (
              <div className="inspector-form">
                <label>Map name<input value={doc.name} maxLength={60} data-testid="doc-name" onChange={(e) => update('Rename map', () => {
                  doc.name = e.target.value.slice(0, 60) || 'Untitled map';
                })} /></label>
                <label>Starting day
                  <select value={doc.settings.startDay} data-testid="start-day" onChange={(e) => update('Change starting day', () => {
                    doc.settings.startDay = Number(e.target.value);
                  })}>{DAY_NAMES.map((n, k) => <option key={n} value={k}>{n}</option>)}</select>
                </label>
                <label>Starting time: {formatClock(doc.settings.startTime)}
                  <input type="range" min="0" max="85500" step="900" value={doc.settings.startTime} data-testid="start-time" onChange={(e) => update('Change starting time', () => {
                    doc.settings.startTime = Number(e.target.value);
                  })} />
                </label>
                <label>Starting weather
                  <select value={doc.settings.weather} data-testid="start-weather" onChange={(e) => update('Change starting weather', () => {
                    doc.settings.weather = e.target.value;
                  })}>
                    <option value="seeded">From the seed (varies by day)</option>
                    <option value="clear">Clear skies for the first day</option>
                    <option value="storm">A storm rolls in at the start</option>
                  </select>
                </label>
                <label>Scenario
                  <select value={doc.settings.scenario} data-testid="scenario" onChange={(e) => update('Change scenario', () => {
                    doc.settings.scenario = e.target.value;
                  })}>
                    <option value="none">An ordinary day</option>
                    <option value="eruption" disabled={!doc.volcano}>Eruption shortly after the start{doc.volcano ? '' : ' (add a volcano first)'}</option>
                  </select>
                </label>
                <label>Household size
                  <select value={doc.density} data-testid="density" onChange={(e) => update('Change population', () => {
                    doc.density = Number(e.target.value);
                  })}>
                    <option value={0.6}>Quiet — small households</option>
                    <option value={1}>Typical</option>
                    <option value={1.5}>Busy — large households</option>
                  </select>
                </label>
              </div>
            )}
            <span className="hint">{TOOL_HINT[tool] ?? `Tap the ground to place it. ${labelOf({ kind: tool })} faces the yellow edge.`}</span>
            {(BUILDING_KINDS[tool] || PATH_KINDS[tool] || brush) && <span className="desktop-note">Hover preview needs a mouse; on touch, tap{brush ? ' and drag with one finger (two fingers move the camera)' : ' to place'}.</span>}
          </div>
              )}
            </div>
          </PanelShell>
        </Dock>
      )}

      <div className="stage">
      <div className="canvas-wrap" data-testid="canvas-wrap">
        <Scene
          simRef={simRef} playRef={playRef} statsRef={statsRef} world={world} worldVersion={version} residents={[]} selection={null} follow={null}
          mode={null} inert={tool !== 'select' && tool !== 'erase'} closures={[]} showLabels={settings.labels && tool === 'select'} regionStatus={null}
          onSelectResident={() => {}} onSelectPlace={selectPlace} onSelectVehicle={() => {}} onSelectAnimal={() => {}} onToggleEdge={() => {}} onPickVacant={() => {}}
          cameraApi={cameraApi} focus={null} focusRef={focusRef} quality={settings.quality} sensitivity={settings.sensitivity} reducedMotion={prefersReducedMotion(settings)}
          bearingRef={bearingRef} ground={ground} terrainHandlers={terrainHandlers} terrainLiveRef={liveRef} brushLock={brush} live={false}
          seaOffset={seaPreview !== null ? seaPreview - doc.seaLevel : 0} layers={tool === 'sea' ? { terrain: true } : undefined}
        >
          {(brush || tool === 'erase' || tool === 'volcano') && <BrushCursor hoverRef={hoverRef} radius={tool === 'volcano' ? Math.max(110, opts.radius * 3) : opts.radius} color={tool === 'lower' || tool === 'erase' ? '#f87171' : '#ffffff'} />}
          {BUILDING_KINDS[tool] && <Ghost hoverRef={hoverRef} kind={tool} rot={opts.rot} auto={opts.autoFace} docRef={docRef} />}
          {PATH_KINDS[tool] && <PathDraft points={draft} hoverRef={hoverRef} kind={tool} docRef={docRef} ground={ground} />}
          <EditorMarks doc={doc} world={world} ground={ground} showNodes={!!PATH_KINDS[tool]} selection={selection} issues={issues} onIssue={focusIssue} />
        </Scene>
      </div>


        <header className="stage-top editor-header">
          <div className="quick editor-bar" role="group" aria-label="History">
            <span className="editor-title" title={doc.name}>{doc.name}</span>
          <button className="btn icon" onClick={undo} disabled={!history.canUndo} aria-label={history.nextUndo ? `Undo ${history.nextUndo}` : 'Undo'} title={history.nextUndo ? `Undo: ${history.nextUndo}` : 'Nothing to undo'} data-testid="undo"><Icon name="undo" /></button>
          <button className="btn icon" onClick={redo} disabled={!history.canRedo} aria-label={history.nextRedo ? `Redo ${history.nextRedo}` : 'Redo'} title={history.nextRedo ? `Redo: ${history.nextRedo}` : 'Nothing to redo'} data-testid="redo"><Icon name="redo" /></button>
          <span className={`save-status ${dirty ? 'dirty' : 'saved'}`} role="status" data-testid="save-status">
            {dirty ? (saved.draftAt && saved.draftHash === hash ? `Unsaved · draft kept ${new Date(saved.draftAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : 'Unsaved changes · keeping a draft…') : saved.at ? `Saved ${new Date(saved.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : 'Saved'}
          </span>
          </div>
          <span className="spacer" />
          <div className="quick editor-bar" role="group" aria-label="Save and test">
            <button className="btn" onClick={save} disabled={!dirty} data-testid="editor-save" title="Save to My Worlds"><span className="ico" aria-hidden="true"><Icon name="save" /></span><span className="txt">Save</span><span className="sr-only">Save map</span></button>
            <button className="btn" onClick={exportMap} data-testid="editor-export" title="Export a map file"><span className="ico" aria-hidden="true"><Icon name="export" /></span><span className="txt">Export</span><span className="sr-only">Export map file</span></button>
            <button className="btn primary" onClick={startPlaytest} data-testid="playtest"><span className="ico" aria-hidden="true"><Icon name="play" /></span> Playtest</button>
          </div>
        </header>

        <div className="stage-notices">
          {status && (
            <div className={`editor-status ${status.bad ? 'bad' : ''}`} role="status" data-testid="editor-status">
              {status.text}
              {PATH_KINDS[tool] && draft.length >= 2 && <button className="btn small" onClick={() => finishPath()} data-testid="status-finish">Finish</button>}
            </div>
          )}
        </div>
      <Compass
        bearingRef={bearingRef} onNorth={() => cameraApi.current?.north()} onZoom={(f) => cameraApi.current?.zoom(f)} onTilt={(d) => cameraApi.current?.tilt(d)}
        onRotate={(d) => cameraApi.current?.rotate(d)} onHelp={() => setHelp(true)}
      />
      </div>
      {help && <ShortcutHelp onClose={() => setHelp(false)} />}
      {confirm && <ConfirmDialog {...confirm} onCancel={() => setConfirm(null)} />}
    </div>
  );
}

function heightOf(world, x, z) {
  const N = 161;
  const i = Math.max(0, Math.min(N - 1, Math.round((x + 800) / 10)));
  const j = Math.max(0, Math.min(N - 1, Math.round((z + 800) / 10)));
  return world.terrain.heights[j * N + i];
}
void CELLS;
