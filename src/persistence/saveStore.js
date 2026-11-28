// IndexedDB persistence for the active neighbourhood. One versioned autosave record,
// plus a backup slot used when a save cannot be read (so nothing is silently lost).
import { SAVE_VERSION } from '../engine/constants.js';

const DB_NAME = 'neighbourhood-sim';
const DB_VERSION = 1;
const STORE = 'saves';
const AUTOSAVE = 'autosave';
const BACKUP = 'unreadable-backup';

function idb() {
  if (typeof indexedDB === 'undefined') return null;
  return indexedDB;
}

function openDb() {
  return new Promise((resolve, reject) => {
    const factory = idb();
    if (!factory) {
      reject(new Error('IndexedDB is not available'));
      return;
    }
    const req = factory.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('IndexedDB open blocked'));
  });
}

async function withStore(mode, fn) {
  const db = await openDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const store = tx.objectStore(STORE);
      let result;
      Promise.resolve(fn(store)).then((r) => {
        result = r;
      });
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error('Transaction aborted'));
    });
  } finally {
    db.close();
  }
}

const reqToPromise = (req) =>
  new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

export async function saveGame(sim) {
  const data = sim.serialize();
  data.savedAt = Date.now();
  await withStore('readwrite', (store) => reqToPromise(store.put(data, AUTOSAVE)));
  return data.savedAt;
}

/** Returns { status: 'empty' | 'ok' | 'corrupt' | 'unavailable', data?, error? }. */
export async function loadGame() {
  let raw;
  try {
    raw = await withStore('readonly', (store) => reqToPromise(store.get(AUTOSAVE)));
  } catch (error) {
    return { status: 'unavailable', error: String(error?.message ?? error) };
  }
  if (raw === undefined || raw === null) return { status: 'empty' };
  if (typeof raw !== 'object' || raw.version !== SAVE_VERSION || typeof raw.seed !== 'string') {
    return { status: 'corrupt', data: raw, error: `Unrecognised save format (version ${raw?.version ?? 'unknown'})` };
  }
  return { status: 'ok', data: raw };
}

/** Move an unreadable autosave aside so a fresh game doesn't overwrite it. */
export async function backupUnreadable(raw) {
  try {
    await withStore('readwrite', (store) => {
      store.put({ movedAt: Date.now(), raw }, BACKUP);
      return reqToPromise(store.delete(AUTOSAVE));
    });
    return true;
  } catch {
    return false;
  }
}

export async function clearSave() {
  try {
    await withStore('readwrite', (store) => reqToPromise(store.delete(AUTOSAVE)));
  } catch {
    /* nothing to clear */
  }
}
