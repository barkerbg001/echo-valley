// World library: every saved or imported world, in IndexedDB.
//
// Database "uniseed" (v1):
//   worlds  — one record per world: { id, kind: 'planet' | 'region' | 'map', name, seed, style?, createdAt,
//             lastPlayed, thumbnail, clock, resume, placemarks, tours, favourites, recents, legacy? }
//   regions — simulation saves keyed `${worldId}/${regionId}` (a planet has several, other worlds one: "main")
//   maps    — map documents for kind 'map', keyed by world id
//   drafts  — editor autosave drafts keyed by draft id
//   meta    — small flags (legacy migration, last opened world)
// The pre-library database "neighbourhood-sim" (one autosave) is migrated once and left untouched.
import { SAVE_VERSION } from '../engine/constants.js';

const DB_NAME = 'uniseed';
const DB_VERSION = 1;
const STORES = ['worlds', 'regions', 'maps', 'drafts', 'meta'];
const LEGACY_DB = 'neighbourhood-sim';

function openDb(name = DB_NAME, version = DB_VERSION, upgrade = null) {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is not available'));
      return;
    }
    const req = indexedDB.open(name, version);
    req.onupgradeneeded = () => {
      if (upgrade) upgrade(req.result);
      else for (const s of STORES) if (!req.result.objectStoreNames.contains(s)) req.result.createObjectStore(s);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('IndexedDB open blocked'));
  });
}

const p = (req) => new Promise((resolve, reject) => {
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});

async function tx(stores, mode, fn) {
  const db = await openDb();
  try {
    return await new Promise((resolve, reject) => {
      const t = db.transaction(stores, mode);
      let result;
      Promise.resolve(fn(Object.fromEntries([].concat(stores).map((s) => [s, t.objectStore(s)])))).then((r) => (result = r), reject);
      t.oncomplete = () => resolve(result);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error ?? new Error('Transaction aborted'));
    });
  } finally {
    db.close();
  }
}

export const newId = (prefix = 'w') => `${prefix}-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`;

export async function listWorlds() {
  const all = await tx('worlds', 'readonly', (s) => p(s.worlds.getAll()));
  return all.sort((a, b) => (b.lastPlayed ?? b.createdAt ?? 0) - (a.lastPlayed ?? a.createdAt ?? 0));
}

export const getWorld = (id) => tx('worlds', 'readonly', (s) => p(s.worlds.get(id)));

export async function putWorld(world) {
  await tx('worlds', 'readwrite', (s) => p(s.worlds.put(world, world.id)));
  return world;
}

/** Merge fields into a stored world (no-op if it has been deleted meanwhile). */
export async function patchWorld(id, patch) {
  return tx('worlds', 'readwrite', async (s) => {
    const cur = await p(s.worlds.get(id));
    if (!cur) return null;
    const next = { ...cur, ...patch };
    await p(s.worlds.put(next, id));
    return next;
  });
}

export async function deleteWorld(id) {
  await tx(['worlds', 'regions', 'maps'], 'readwrite', async (s) => {
    s.worlds.delete(id);
    s.maps.delete(id);
    const keys = await p(s.regions.getAllKeys(IDBKeyRange.bound(`${id}/`, `${id}/￿`)));
    for (const k of keys) s.regions.delete(k);
  });
}

export const saveRegion = (worldId, regionId, data) => tx('regions', 'readwrite', (s) => p(s.regions.put(data, `${worldId}/${regionId}`)));
export const loadRegion = (worldId, regionId) => tx('regions', 'readonly', (s) => p(s.regions.get(`${worldId}/${regionId}`)));
export const deleteRegion = (worldId, regionId) => tx('regions', 'readwrite', (s) => p(s.regions.delete(`${worldId}/${regionId}`)));

/** Map documents hold typed arrays; IndexedDB stores them natively. */
export const saveMapDoc = (worldId, doc) => tx('maps', 'readwrite', (s) => p(s.maps.put(doc, worldId)));
export const loadMapDoc = (worldId) => tx('maps', 'readonly', (s) => p(s.maps.get(worldId)));

export const saveDraft = (id, draft) => tx('drafts', 'readwrite', (s) => p(s.drafts.put({ ...draft, id, savedAt: Date.now() }, id)));
export const loadDraft = (id) => tx('drafts', 'readonly', (s) => p(s.drafts.get(id)));
export const deleteDraft = (id) => tx('drafts', 'readwrite', (s) => p(s.drafts.delete(id)));
export const listDrafts = () => tx('drafts', 'readonly', (s) => p(s.drafts.getAll()));

export const getMeta = (key) => tx('meta', 'readonly', (s) => p(s.meta.get(key)));
export const setMeta = (key, value) => tx('meta', 'readwrite', (s) => p(s.meta.put(value, key)));

/** Copy a world and everything stored under it. Returns the new world record. */
export async function duplicateWorld(id, name) {
  const src = await getWorld(id);
  if (!src) throw new Error('That world no longer exists');
  const copy = { ...src, id: newId(src.kind === 'map' ? 'map' : 'w'), name, createdAt: Date.now(), lastPlayed: null, legacy: undefined, builtin: undefined };
  await tx(['worlds', 'regions', 'maps'], 'readwrite', async (s) => {
    s.worlds.put(copy, copy.id);
    const doc = await p(s.maps.get(id));
    if (doc) s.maps.put(doc, copy.id);
    const keys = await p(s.regions.getAllKeys(IDBKeyRange.bound(`${id}/`, `${id}/￿`)));
    for (const k of keys) s.regions.put(await p(s.regions.get(k)), `${copy.id}/${k.slice(id.length + 1)}`);
  });
  return copy;
}

/** A name not already used in the library ("Harbour", "Harbour (2)", …). */
export function uniqueName(worlds, name) {
  const used = new Set(worlds.map((w) => w.name));
  if (!used.has(name)) return name;
  const base = name.replace(/ \(\d+\)$/, '');
  for (let n = 2; n < 1000; n++) if (!used.has(`${base} (${n})`)) return `${base} (${n})`;
  return `${base} (${Date.now()})`;
}

// ---------------------------------------------------------------------------------------
// Legacy upgrade

function readLegacy() {
  // Open without a version so a missing legacy database isn't created with the wrong schema.
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null);
      return;
    }
    let fresh = false;
    const req = indexedDB.open(LEGACY_DB);
    req.onupgradeneeded = () => {
      fresh = true; // no legacy database existed
    };
    req.onerror = () => resolve(null);
    req.onsuccess = () => {
      const db = req.result;
      if (fresh || !db.objectStoreNames.contains('saves')) {
        db.close();
        if (fresh) indexedDB.deleteDatabase(LEGACY_DB);
        resolve(null);
        return;
      }
      const g = db.transaction('saves', 'readonly').objectStore('saves').get('autosave');
      g.onsuccess = () => {
        db.close();
        resolve(g.result ?? null);
      };
      g.onerror = () => {
        db.close();
        resolve(null);
      };
    };
  });
}

/**
 * One-time upgrade of the pre-library autosave into a library world. Idempotent: the result is
 * recorded in meta so later boots do nothing. The legacy database is never modified.
 * Returns { status: 'none' | 'migrated' | 'already' | 'unreadable', worldId? }.
 */
export async function migrateLegacySave() {
  const done = await getMeta('legacyMigration');
  if (done) return { status: 'already', worldId: done.worldId ?? null };
  const raw = await readLegacy();
  if (!raw) {
    await setMeta('legacyMigration', { at: Date.now(), status: 'none' });
    return { status: 'none' };
  }
  if (typeof raw !== 'object' || raw.version !== SAVE_VERSION || raw.kind !== 'region' || typeof raw.seed !== 'string' || !Array.isArray(raw.residents)) {
    await setMeta('legacyMigration', { at: Date.now(), status: 'unreadable' });
    return { status: 'unreadable' };
  }
  const world = {
    id: newId('w'), kind: 'region', name: `Region “${raw.seed}”`, seed: raw.seed, style: 'coastal', createdAt: raw.savedAt ?? Date.now(), lastPlayed: raw.savedAt ?? Date.now(),
    thumbnail: null, clock: raw.t, resume: { view: 'region', regionId: 'main' }, placemarks: [], tours: [], favourites: [], recents: [], legacy: true,
  };
  await tx(['worlds', 'regions', 'meta'], 'readwrite', (s) => {
    s.worlds.put(world, world.id);
    s.regions.put(raw, `${world.id}/main`);
    return p(s.meta.put({ at: Date.now(), status: 'migrated', worldId: world.id }, 'legacyMigration'));
  });
  return { status: 'migrated', worldId: world.id };
}

/** For tests. */
export async function resetLibrary() {
  await new Promise((resolve) => {
    const r = indexedDB.deleteDatabase(DB_NAME);
    r.onsuccess = r.onerror = r.onblocked = () => resolve();
  });
}
