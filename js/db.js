// Persistencia local en IndexedDB con copia en localStorage.
// Garantías:
// - Cada escritura es una transacción atómica de IndexedDB: o se guarda entera o no se guarda.
// - Se conserva la versión anterior ('prev') para recuperar si la principal está dañada.
// - Al cargar se elige la copia válida más reciente entre IndexedDB (principal y anterior) y localStorage.
// - Si otra pestaña guardó entre medias (revisión mayor), se fusiona en vez de sobrescribir.
// - save() informa si de verdad se guardó: la interfaz nunca confirma un guardado fallido.
import { emptyDB } from './core/model.js';
import { sanitizeDB, mergeDB } from './core/merge.js';

const DB_NAME = 'disciplina365';
const STORE = 'kv';
const KEY = 'main';
const PREV = 'prev';
const LS_KEY = 'disciplina365-backup-copy';

export let storageMode = 'indexeddb';
export const status = { ok: true, lastOk: null, lastError: null, failures: 0, loadReport: null, lsCopy: true };
const listeners = new Set();
export function onStatus(fn) { listeners.add(fn); return () => listeners.delete(fn); }
const emit = () => listeners.forEach(fn => { try { fn(status); } catch { /* nada */ } });

let idb = null;
function open() {
  if (idb) return Promise.resolve(idb);
  return new Promise((resolve, reject) => {
    if (!('indexedDB' in globalThis)) return reject(new Error('IndexedDB no disponible'));
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => { idb = req.result; idb.onversionchange = () => { idb.close(); idb = null; }; resolve(idb); };
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('IndexedDB bloqueada por otra pestaña'));
  });
}

async function idbGetAll() {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const st = tx.objectStore(STORE);
    const out = {};
    const a = st.get(KEY), b = st.get(PREV);
    a.onsuccess = () => { out.main = a.result || null; };
    b.onsuccess = () => { out.prev = b.result || null; };
    tx.oncomplete = () => resolve(out);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Lectura abortada'));
  });
}

// Escritura con control de concurrencia: lee la revisión guardada dentro de la misma transacción.
async function idbWrite(snapshot) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    const st = tx.objectStore(STORE);
    let result = null;
    const r = st.get(KEY);
    r.onsuccess = () => {
      const stored = r.result;
      let value = snapshot, merged = false;
      if (stored && (stored.rev || 0) > (snapshot.baseRev || 0)) {
        // Otra pestaña guardó después de nuestra última lectura: fusionar, no pisar.
        try { value = mergeDB(sanitizeDB(structuredClone(stored)).db, snapshot).db; merged = true; } catch { value = snapshot; }
      }
      value.rev = Math.max(stored?.rev || 0, snapshot.baseRev || 0) + 1;
      delete value.baseRev;
      try {
        if (stored) st.put(stored, PREV);
        st.put(value, KEY);
        result = { value, merged };
      } catch (e) { // p. ej. DataCloneError o cuota: se anula la transacción completa
        try { tx.abort(); } catch { /* ya abortada */ }
        reject(e);
      }
    };
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Escritura interrumpida'));
  });
}

function lsGet() {
  try { const raw = localStorage.getItem(LS_KEY); return raw ? JSON.parse(raw) : null; } catch { return null; }
}

function candidateScore(c) { return [c.report.issues.length === 0 ? 1 : 0, c.db.savedAt || '', c.db.rev || 0]; }

// Elige la mejor copia disponible. Devuelve siempre una base válida (vacía si no hay nada).
export function pickBest(raws) {
  const cands = [];
  for (const [source, raw] of raws) {
    if (!raw) continue;
    try { const { db, report } = sanitizeDB(structuredClone(raw)); cands.push({ source, db, report }); }
    catch (e) { cands.push({ source, db: null, report: { issues: [e.message] }, invalid: true }); }
  }
  const valid = cands.filter(c => !c.invalid);
  if (!valid.length) return { db: emptyDB(), source: 'nueva', report: { issues: cands.map(c => `${c.source}: ${c.report.issues.join(', ')}`), quarantined: 0 }, discarded: cands.length };
  valid.sort((a, b) => { const x = candidateScore(a), y = candidateScore(b); for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] > y[i] ? -1 : 1; return 0; });
  const best = valid[0];
  return { db: best.db, source: best.source, report: best.report, discarded: cands.length - 1 };
}

let channel = null;
let onRemote = null;
export function onRemoteChange(fn) { onRemote = fn; }

export async function load() {
  let main = null, prev = null;
  try { ({ main, prev } = await idbGetAll()); storageMode = 'indexeddb'; } catch (e) {
    storageMode = 'localstorage';
    status.lastError = 'IndexedDB no disponible: ' + e.message;
  }
  const best = pickBest([['indexeddb', main], ['indexeddb-anterior', prev], ['localstorage', lsGet()]]);
  status.loadReport = { source: best.source, issues: best.report.issues || [], quarantined: best.report.quarantined || 0 };
  try {
    channel?.close?.();
    channel = new BroadcastChannel('disciplina365');
    channel.unref?.(); // en Node (pruebas) no mantiene vivo el proceso
    channel.onmessage = ev => { if (ev.data?.type === 'saved' && onRemote) onRemote(ev.data.rev); };
  } catch { /* sin BroadcastChannel */ }
  return best.db;
}

// Relee lo guardado (cuando otra pestaña escribió) para fusionarlo con lo que hay en memoria.
export async function readStored() {
  try { const { main } = await idbGetAll(); return main ? sanitizeDB(structuredClone(main)).db : null; } catch { return null; }
}

let pending = Promise.resolve();
// Devuelve { ok, idb, ls, merged, db, error }. Si `merged`, `db` es la base fusionada que debe sustituir a la de memoria.
export function save(db) {
  db.savedAt = new Date().toISOString();
  let snapshot;
  try { snapshot = JSON.parse(JSON.stringify(db)); } catch (e) { return Promise.resolve(fail({ error: e })); }
  snapshot.baseRev = db.rev || 0;
  const job = pending.then(async () => {
    const res = { ok: false, idb: false, ls: false, merged: false, db: null, error: null };
    let toStore = snapshot;
    if (storageMode === 'indexeddb') {
      try {
        const w = await idbWrite(snapshot);
        res.idb = true; toStore = w.value; db.rev = w.value.rev;
        if (w.merged) { res.merged = true; res.db = w.value; }
      } catch (e) { res.error = e; storageMode = 'localstorage'; }
    }
    try {
      if (!res.idb) { toStore.rev = (toStore.baseRev || 0) + 1; delete toStore.baseRev; db.rev = toStore.rev; }
      localStorage.setItem(LS_KEY, JSON.stringify(toStore)); res.ls = true; status.lsCopy = true;
    } catch (e) {
      // Cuota llena: una copia vieja en localStorage sería peligrosa (podría cargarse más tarde). Se borra.
      try { localStorage.removeItem(LS_KEY); } catch { /* nada */ }
      status.lsCopy = false;
      if (!res.idb) res.error = res.error || e;
    }
    res.ok = res.idb || res.ls;
    if (res.ok) {
      status.ok = true; status.lastOk = db.savedAt; status.failures = 0;
      try { channel?.postMessage({ type: 'saved', rev: db.rev }); } catch { /* nada */ }
      emit();
      return res;
    }
    return fail(res);
  });
  pending = job.catch(() => {});
  return job;
}

function fail(res) {
  res.ok = false;
  status.ok = false; status.failures++;
  status.lastError = (res.error && (res.error.name === 'QuotaExceededError' ? 'El almacenamiento del dispositivo está lleno.' : res.error.message)) || 'Error desconocido';
  emit();
  return res;
}

export async function wipe() {
  try { const db = await open(); await new Promise(r => { const tx = db.transaction(STORE, 'readwrite'); tx.objectStore(STORE).clear(); tx.oncomplete = r; tx.onerror = r; }); } catch { /* nada */ }
  localStorage.removeItem(LS_KEY);
  localStorage.removeItem('d365-timer');
}

export async function requestPersistence() {
  try { if (navigator.storage?.persist) return await navigator.storage.persist(); } catch { /* no soportado */ }
  return false;
}

// Valores auxiliares en el mismo almacén (clave de sincronización no exportable, plan de avisos push).
// No forman parte de la base de datos: no se exportan ni se sincronizan.
export async function kvGet(key) {
  const db = await open();
  return new Promise((resolve, reject) => { const r = db.transaction(STORE, 'readonly').objectStore(STORE).get(key); r.onsuccess = () => resolve(r.result ?? null); r.onerror = () => reject(r.error); });
}
export async function kvPut(key, value) {
  const db = await open();
  return new Promise((resolve, reject) => { const tx = db.transaction(STORE, 'readwrite'); if (value === null) tx.objectStore(STORE).delete(key); else tx.objectStore(STORE).put(value, key); tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); });
}
