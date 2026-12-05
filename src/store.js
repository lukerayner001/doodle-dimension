// Saved drawings live in the headset browser's own storage (IndexedDB),
// so drawing works all day without the TV or internet.
const DB = 'doodle-dimension';
const STORE = 'drawings';

function open() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx(mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const result = fn(t.objectStore(STORE));
    t.oncomplete = () => resolve(result && 'result' in result ? result.result : undefined);
    t.onerror = () => reject(t.error);
  });
}

export const saveDrawing = (d) => tx('readwrite', (s) => s.put(d));
export const listDrawings = () => tx('readonly', (s) => s.getAll()).then((l) => (l || []).sort((a, b) => a.at - b.at));
export const clearDrawings = () => tx('readwrite', (s) => s.clear());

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
