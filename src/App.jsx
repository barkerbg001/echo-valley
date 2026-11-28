import { useCallback, useEffect, useMemo, useState, Component } from 'react';
import Explore from './ui/Explore.jsx';
import WorldExplore from './ui/WorldExplore.jsx';
import { buildManifest } from './world/manifest.js';
import { worldThumbnail } from './scene/world/paint.js';
import Editor from './ui/Editor.jsx';
import { StartScreen, WorldsScreen, SettingsDialog, CreateMapDialog } from './ui/Home.jsx';
import { ConfirmDialog } from './ui/Panels.jsx';
import { PromptDialog } from './ui/ExplorePanels.jsx';
import { createMapDoc, cloneDoc, buildCustomWorld } from './engine/custommap.js';
import { encodeMap, decodeMap, encodeWorld, decodeWorld, fileKind, MapFileError, MAX_FILE_BYTES, FILE_EXTENSION } from './engine/mapfile.js';
import { createPlanet } from './engine/planet.js';
import { generateRegion } from './engine/region.js';
import { planetThumbnail, regionThumbnail } from './scene/globe/planetTexture.js';
import { defaultWorldRecord, newWorldRecord, WORLD_ID } from './app/session.js';
import { loadSettings, saveSettings } from './persistence/settings.js';
import * as lib from './persistence/library.js';
import { audio } from './audio/audio.js';
import { Icon } from './ui/icons.jsx';

export const DEFAULT_SEED = 'maple-green-421';

export function hasWebGL() {
  try {
    if (new URLSearchParams(window.location.search).has('nowebgl')) return false; // lets the fallback be checked on any machine
    const c = document.createElement('canvas');
    return !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl')));
  } catch {
    return false;
  }
}

class Boundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error) {
    return { error };
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="fallback" role="alert">
        <h1>Echo Valley hit a problem</h1>
        <p>The 3D view stopped unexpectedly. Your worlds are saved; going back to the start screen is safe.</p>
        <p className="muted">Details: {String(this.state.error?.message ?? this.state.error)}</p>
        <button className="btn primary" onClick={() => {
          this.setState({ error: null });
          this.props.onReset();
        }}>Back to the start screen</button>
      </div>
    );
  }
}

function download(filename, text) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'world';

async function readFile(file) {
  if (file.size > MAX_FILE_BYTES) throw new MapFileError(`“${file.name}” is too large (${(file.size / 1048576).toFixed(1)} MB; the limit is ${MAX_FILE_BYTES / 1048576} MB)`, 'too-large');
  return file.text();
}

export default function App() {
  const [webgl] = useState(() => hasWebGL());
  const [settings, setSettings] = useState(() => loadSettings());
  const [screen, setScreen] = useState({ name: 'home' });
  const [worlds, setWorlds] = useState([]);
  const [drafts, setDrafts] = useState([]);
  const [ready, setReady] = useState(false);
  const [storageError, setStorageError] = useState(null);
  const [dialog, setDialog] = useState(null); // settings | create | {confirm} | {prompt}
  const [message, setMessage] = useState(null);
  const [createError, setCreateError] = useState(null);
  const [loading, setLoading] = useState(null);

  const refresh = useCallback(async () => {
    try {
      setWorlds(await lib.listWorlds());
      setDrafts((await lib.listDrafts()).sort((a, b) => b.savedAt - a.savedAt));
    } catch (err) {
      setStorageError(String(err?.message ?? err));
    }
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const res = await lib.migrateLegacySave();
        if (res.status === 'migrated') setMessage({ kind: 'info', text: 'Your earlier region save was added to My Worlds — use Continue to pick up where you left off.' });
        if (res.status === 'unreadable') setMessage({ kind: 'info', text: 'An older save in a format Uniseed no longer reads was found. It has been left untouched and was not added to My Worlds.' });
      } catch (err) {
        setStorageError(String(err?.message ?? err));
      }
      await refresh();
      setReady(true);
    })();
  }, [refresh]);

  // sound follows the settings; music plays on every screen once the player has clicked or tapped something
  useEffect(() => {
    audio.configure(settings);
    audio.music(true);
  }, [settings.sound, settings.music, settings.volume]); // eslint-disable-line react-hooks/exhaustive-deps

  const changeSettings = useCallback((patch) => setSettings((s) => {
    const next = { ...s, ...patch };
    saveSettings(next);
    return next;
  }), []);

  const home = useCallback(async () => {
    await refresh();
    setScreen({ name: 'home' });
  }, [refresh]);

  // ---------------------------------------------------------------- opening worlds
  const openWorld = useCallback(async (rec, start = 'resume') => {
    setLoading(`Opening ${rec.name}`);
    try {
      const doc = rec.kind === 'map' ? await lib.loadMapDoc(rec.id) : null;
      if (rec.kind === 'map' && !doc) throw new Error('This map’s data is missing');
      setDialog(null);
      setScreen({ name: 'explore', rec, doc, start, key: `${rec.id}-${Date.now()}` });
    } catch (err) {
      setMessage({ kind: 'error', text: `Couldn’t open “${rec.name}”: ${err.message}` });
    } finally {
      setLoading(null);
    }
  }, []);

  const explore = useCallback(async () => {
    let rec = worlds.find((w) => w.id === WORLD_ID);
    if (!rec) {
      rec = defaultWorldRecord();
      await lib.putWorld(rec).catch(() => {});
    }
    openWorld(rec, 'orbit');
  }, [worlds, openWorld]);

  const continueWorld = useMemo(() => worlds.filter((w) => w.lastPlayed).sort((a, b) => b.lastPlayed - a.lastPlayed)[0] ?? null, [worlds]);

  const editWorld = useCallback(async (rec) => {
    const doc = await lib.loadMapDoc(rec.id);
    if (!doc) {
      setMessage({ kind: 'error', text: `“${rec.name}” has no map data to edit.` });
      return;
    }
    setDialog(null);
    setScreen({ name: 'editor', doc: cloneDoc(doc), worldId: rec.id, draftId: `draft-${rec.id}`, key: `${rec.id}-${Date.now()}` });
  }, []);

  const startEditor = useCallback((doc, worldId = null) => {
    setDialog(null);
    setCreateError(null);
    setScreen({ name: 'editor', doc, worldId, draftId: lib.newId('draft'), key: `new-${Date.now()}` });
  }, []);

  const importMapText = useCallback(async (text, { edit = false } = {}) => {
    const { doc, thumbnail } = decodeMap(text);
    const all = await lib.listWorlds();
    doc.name = lib.uniqueName(all, doc.name);
    const rec = newWorldRecord('map', { name: doc.name, seed: doc.seed });
    rec.thumbnail = thumbnail ?? regionThumbnail(buildCustomWorld(doc));
    rec.imported = true;
    await lib.putWorld(rec);
    await lib.saveMapDoc(rec.id, doc);
    await refresh();
    if (edit) startEditor(cloneDoc(doc), rec.id);
    return rec;
  }, [refresh, startEditor]);

  const importFile = useCallback(async (file) => {
    try {
      const text = await readFile(file);
      if (fileKind(text) === 'world') {
        const w = decodeWorld(text);
        const all = await lib.listWorlds();
        const rec = newWorldRecord(w.kind, { name: lib.uniqueName(all, w.name), seed: w.seed, style: w.style });
        Object.assign(rec, { placemarks: w.placemarks, tours: w.tours, favourites: w.favourites, imported: true });
        if (w.kind === 'world') Object.assign(rec, { gen: 2, overlay: w.overlay, thumbnail: worldThumbnail(buildManifest(w.seed)) });
        else rec.thumbnail = w.kind === 'planet' ? planetThumbnail(createPlanet(w.seed)) : regionThumbnail(generateRegion(w.seed, { style: w.style ?? 'coastal' }));
        await lib.putWorld(rec);
        await refresh();
        setMessage({ kind: 'info', text: `Imported “${rec.name}” as a new world.` });
      } else {
        const rec = await importMapText(text);
        setMessage({ kind: 'info', text: `Imported “${rec.name}” as a new map. Your existing worlds were not changed.` });
      }
    } catch (err) {
      setMessage({ kind: 'error', text: err instanceof MapFileError ? `Import failed: ${err.message}.` : `Import failed: ${err.message}` });
    }
  }, [importMapText, refresh]);

  const exportWorld = useCallback(async (rec) => {
    try {
      if (rec.kind === 'map') {
        const doc = await lib.loadMapDoc(rec.id);
        download(`${slug(rec.name)}${FILE_EXTENSION}`, encodeMap({ ...doc, name: rec.name }, { thumbnail: rec.thumbnail }));
      } else download(`${slug(rec.name)}.uniseed-world.json`, encodeWorld(rec));
      setMessage({ kind: 'info', text: `Exported “${rec.name}”.` });
    } catch (err) {
      setMessage({ kind: 'error', text: `Export failed: ${err.message}` });
    }
  }, []);

  const newWorld = useCallback(async (kind, seed) => {
    try {
      const all = await lib.listWorlds();
      let rec;
      if (kind === 'planet') {
        // a continuous planet: one surface you can land on anywhere
        const manifest = buildManifest(seed);
        const first = manifest.settlements[0]?.name ?? 'New';
        rec = newWorldRecord('world', { name: lib.uniqueName(all, `Planet ${first}`), seed });
        Object.assign(rec, { gen: 2, overlay: { version: 1, roads: [] }, thumbnail: worldThumbnail(manifest) });
      } else {
        const world = generateRegion(seed, { style: kind });
        rec = newWorldRecord('region', { name: lib.uniqueName(all, `${world.names.city} region`), seed, style: kind });
        rec.thumbnail = regionThumbnail(world);
      }
      await lib.putWorld(rec);
      await refresh();
      setMessage({ kind: 'info', text: `Created “${rec.name}” from seed “${seed}”.` });
    } catch (err) {
      setMessage({ kind: 'error', text: `Couldn’t grow a world from “${seed}” — try another seed. (${err.message})` });
    }
  }, [refresh]);

  useEffect(() => {
    window.__uniseed = { lib, get screen() {
      return screen.name;
    }, importMapText, refresh };
  }, [screen, importMapText, refresh]);

  // ---------------------------------------------------------------- screens
  if (!ready) return <div className="loading" role="status">Opening your worlds…</div>;

  if (screen.name === 'explore' && screen.rec.kind === 'world') {
    return (
      <Boundary onReset={home}>
        <WorldExplore key={screen.key} rec={screen.rec} start={screen.start} settings={settings} onExit={home} onOpenSettings={() => setDialog('settings')} />
        {dialog === 'settings' && <SettingsDialog settings={settings} onChange={changeSettings} onClose={() => setDialog(null)} />}
      </Boundary>
    );
  }
  if (screen.name === 'explore') {
    return (
      <Boundary onReset={home}>
        <Explore key={screen.key} rec={screen.rec} doc={screen.doc} start={screen.start} settings={settings} onExit={home} onOpenSettings={() => setDialog('settings')} />
        {dialog === 'settings' && <SettingsDialog settings={settings} onChange={changeSettings} onClose={() => setDialog(null)} />}
      </Boundary>
    );
  }
  if (screen.name === 'editor') {
    return (
      <Boundary onReset={home}>
        <Editor
          key={screen.key} initialDoc={screen.doc} worldId={screen.worldId} draftId={screen.draftId} settings={settings} worlds={worlds}
          onExit={home} onOpenSettings={() => setDialog('settings')} onLibraryChange={refresh}
          onImportText={(text) => importMapText(text)} download={download}
        />
        {dialog === 'settings' && <SettingsDialog settings={settings} onChange={changeSettings} onClose={() => setDialog(null)} />}
      </Boundary>
    );
  }

  const maps = worlds.filter((w) => w.kind === 'map');
  const draft = drafts[0] ?? null;
  return (
    <>
      {screen.name === 'worlds' ? (
        <WorldsScreen
          worlds={worlds} webgl={webgl} message={message ?? (storageError ? { kind: 'error', text: `Storage problem: ${storageError}. Worlds can’t be saved in this browser session.` } : null)}
          onBack={() => {
            setMessage(null);
            setScreen({ name: 'home' });
          }}
          onOpen={(w) => openWorld(w)} onEdit={editWorld} onExport={exportWorld} onImportFile={importFile} onNewWorld={newWorld}
          onRename={(w) => setDialog({ prompt: {
            title: 'Rename world', label: 'Name', initial: w.name, confirmLabel: 'Rename', testid: 'rename-input',
            onConfirm: async (name) => {
              await lib.patchWorld(w.id, { name });
              if (w.kind === 'map') {
                const doc = await lib.loadMapDoc(w.id);
                if (doc) await lib.saveMapDoc(w.id, { ...doc, name });
              }
              setDialog(null);
              await refresh();
            },
          } })}
          onDuplicate={async (w) => {
            const copy = await lib.duplicateWorld(w.id, lib.uniqueName(worlds, `${w.name} copy`));
            await refresh();
            setMessage({ kind: 'info', text: `Duplicated as “${copy.name}”.` });
          }}
          onDelete={(w) => setDialog({ confirm: {
            title: `Delete “${w.name}”?`,
            body: `This permanently removes the world${w.kind === 'map' ? ', its map' : ''} and its saved progress from this browser. It cannot be undone. Export it first if you want a copy.`,
            confirmLabel: 'Delete world',
            onConfirm: async () => {
              await lib.deleteWorld(w.id);
              setDialog(null);
              await refresh();
              setMessage({ kind: 'info', text: `Deleted “${w.name}”.` });
            },
          } })}
        />
      ) : (
        <StartScreen
          webgl={webgl} settings={settings} continueWorld={continueWorld} worldCount={worlds.length} draft={draft}
          onContinue={() => openWorld(continueWorld)} onExplore={explore}
          onCreate={() => {
            setCreateError(null);
            setDialog('create');
          }}
          onWorlds={() => setScreen({ name: 'worlds' })} onSettings={() => setDialog('settings')}
          onResumeDraft={() => setScreen({ name: 'editor', doc: cloneDoc(draft.doc), worldId: draft.worldId ?? null, draftId: draft.id, key: `draft-${Date.now()}`, fromDraft: true })}
        />
      )}
      {screen.name === 'home' && message && <div className="toast" role="status" data-testid="home-message">{message.text} <button className="icon-btn" onClick={() => setMessage(null)} aria-label="Dismiss"><Icon name="close" /></button></div>}
      {loading && <div className="transition" role="status"><div className="transition-card"><span className="spinner" aria-hidden="true" />{loading}…</div></div>}
      {dialog === 'settings' && <SettingsDialog settings={settings} onChange={changeSettings} onClose={() => setDialog(null)} />}
      {dialog === 'create' && (
        <CreateMapDialog
          maps={maps} error={createError} onCancel={() => setDialog(null)}
          onCreate={(opts) => startEditor(createMapDoc(opts))}
          onDuplicate={async (id) => {
            const src = worlds.find((w) => w.id === id);
            const doc = await lib.loadMapDoc(id);
            if (!doc) return setCreateError('That map’s data is missing.');
            const copy = cloneDoc(doc);
            copy.name = lib.uniqueName(worlds, `${src.name} copy`);
            return startEditor(copy);
          }}
          onImportFile={async (file) => {
            try {
              const text = await readFile(file);
              await importMapText(text, { edit: true });
            } catch (err) {
              setCreateError(`Import failed: ${err.message}${err instanceof MapFileError ? '.' : ''}`);
            }
          }}
        />
      )}
      {dialog?.confirm && <ConfirmDialog {...dialog.confirm} onCancel={() => setDialog(null)} />}
      {dialog?.prompt && <PromptDialog {...dialog.prompt} onCancel={() => setDialog(null)} />}
    </>
  );
}
