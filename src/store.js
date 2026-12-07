// Saved drawings live in the headset browser's own storage (IndexedDB),
// so drawing works all day without the TV or internet.
const DB = 'doodle-dimension';
const STORE = 'drawings';
const SKETCHES = 'sketches'; // free-draw drawings to carry on with later

function open() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 2);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(SKETCHES)) db.createObjectStore(SKETCHES, { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx(mode, fn, store = STORE) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const result = fn(t.objectStore(store));
    t.oncomplete = () => resolve(result && 'result' in result ? result.result : undefined);
    t.onerror = () => reject(t.error);
  });
}

export const saveDrawing = (d) => tx('readwrite', (s) => s.put(d));
export const listDrawings = () => tx('readonly', (s) => s.getAll()).then((l) => (l || []).sort((a, b) => a.at - b.at));
export const clearDrawings = () => tx('readwrite', (s) => s.clear());

export const saveSketch = (d) => tx('readwrite', (s) => s.put(d), SKETCHES);
export const getSketch = (id) => tx('readonly', (s) => s.get(id), SKETCHES);
export const listSketches = () =>
  tx('readonly', (s) => s.getAll(), SKETCHES).then((l) => (l || []).sort((a, b) => b.updated - a.updated));
export const deleteSketch = (id) => tx('readwrite', (s) => s.delete(id), SKETCHES);

// small settings in localStorage
const KEY = 'doodle-dimension-settings';
export function getSettings() {
  try {
    return JSON.parse(localStorage.getItem(KEY)) || {};
  } catch {
    return {};
  }
}
export function setSettings(patch) {
  const s = { ...getSettings(), ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {}
  return s;
}

export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
