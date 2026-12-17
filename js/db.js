// Persistencia local en IndexedDB (con respaldo en localStorage).
// Toda la base de datos se guarda como un único documento para que cada escritura sea atómica.
import { emptyDB } from './core/model.js';
import { validateDB } from './core/merge.js';

const DB_NAME = 'disciplina365';
const STORE = 'kv';
const KEY = 'main';
const LS_KEY = 'disciplina365-backup-copy';

function open() {
  return new Promise((resolve, reject) => {
    if (!('indexedDB' in globalThis)) return reject(new Error('IndexedDB no disponible'));
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGet() {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const r = tx.objectStore(STORE).get(KEY);
    r.onsuccess = () => resolve(r.result || null);
    r.onerror = () => reject(r.error);
  });
}

async function idbPut(value) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(value, KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Transacción abortada'));
  });
}

export let storageMode = 'indexeddb';

export async function load() {
  let data = null;
  try { data = await idbGet(); } catch (e) {
    storageMode = 'localstorage';
    console.warn('IndexedDB falló; uso localStorage', e);
  }
  if (!data) {
    try { const raw = localStorage.getItem(LS_KEY); if (raw) data = JSON.parse(raw); } catch { /* sin copia */ }
  }
  return data ? validateDB(data) : emptyDB();
}

let pending = Promise.resolve();
export function save(db) {
  db.savedAt = new Date().toISOString();
  const snapshot = JSON.parse(JSON.stringify(db));
  // Escrituras en serie: nunca se pisan entre sí.
  pending = pending.then(async () => {
    try { if (storageMode === 'indexeddb') await idbPut(snapshot); } catch (e) { storageMode = 'localstorage'; console.error(e); }
    try { localStorage.setItem(LS_KEY, JSON.stringify(snapshot)); } catch { /* cuota llena: IndexedDB sigue siendo la fuente */ }
  });
  return pending;
}

export async function wipe() {
  try { const db = await open(); await new Promise(r => { const tx = db.transaction(STORE, 'readwrite'); tx.objectStore(STORE).clear(); tx.oncomplete = r; }); } catch { /* nada */ }
  localStorage.removeItem(LS_KEY);
  localStorage.removeItem('d365-timer');
}

export async function requestPersistence() {
  try { if (navigator.storage?.persist) return await navigator.storage.persist(); } catch { /* no soportado */ }
  return false;
}
