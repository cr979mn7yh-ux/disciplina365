// Sincronización entre dispositivos por archivo: fusiona dos bases de datos sin perder historial.
// Regla: por cada registro (id) gana la versión con `updatedAt` más reciente.
// Los historiales (audit, goalHistory) se unen; nada se descarta.
import { emptyDB } from './model.js';

const COLLECTIONS = ['activities', 'impediments', 'screen', 'appOpens', 'journal', 'books', 'reviews', 'church', 'bibleProgress',
  'promises', 'excuses', 'interventions', 'hardDays', 'checkins', 'focusExits', 'notifLog', 'strictLog', 'mentorLibrary', 'mentorQuality',
  'conversations', 'messages', 'memories', 'spend'];
const LOGS = ['audit', 'goalHistory'];

// Reglas de fusión:
// - Por registro gana el `updatedAt` más reciente.
// - Un borrado es definitivo: si cualquiera de las dos copias tiene el registro anulado, sigue anulado
//   (una copia antigua o una edición en otro dispositivo nunca lo hace reaparecer).
// - Los historiales se unen; nada se descarta.
export function mergeDB(local, incoming) {
  const out = structuredClone(local);
  const stats = { added: 0, updated: 0, kept: 0, deletedKept: 0 };
  for (const c of COLLECTIONS) {
    const map = new Map((out[c] || []).map(r => [r.id, r]));
    for (const r of incoming[c] || []) {
      const cur = map.get(r.id);
      if (!cur) { map.set(r.id, r); stats.added++; continue; }
      let win = cur;
      if ((r.updatedAt || '') > (cur.updatedAt || '')) { win = r; stats.updated++; } else stats.kept++;
      if ((cur.deleted || r.deleted) && !win.deleted) {
        const tomb = cur.deleted ? cur : r;
        win = { ...win, deleted: true, updatedAt: [win.updatedAt || '', tomb.updatedAt || ''].sort()[1] };
        if (c === 'journal') { win.text = ''; win.cipher = null; }
        if (c === 'messages') win.content = '';
        if (c === 'memories') win.text = '';
        if (c === 'conversations') { win.title = ''; win.summary = ''; }
        stats.deletedKept++;
      }
      map.set(r.id, win);
    }
    out[c] = [...map.values()];
  }
  for (const c of LOGS) {
    const map = new Map((out[c] || []).map(r => [r.id, r]));
    for (const r of incoming[c] || []) if (!map.has(r.id)) map.set(r.id, r);
    out[c] = [...map.values()].sort((a, b) => (a.at < b.at ? -1 : 1));
  }
  // Módulo privado: gana la copia guardada más recientemente (es un único bloque cifrado).
  if (incoming.autodominio && (!out.autodominio || (incoming.autodominio.savedAt || '') > (out.autodominio.savedAt || ''))) out.autodominio = incoming.autodominio;
  if ((incoming.settings?.updatedAt || '') > (out.settings?.updatedAt || '')) {
    out.settings = { ...out.settings, ...incoming.settings };
  }
  out.rev = Math.max(local.rev || 0, incoming.rev || 0);
  return { db: out, stats };
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const NUMERIC = { minutes: [0, 1440], pages: [0, 5000], amount: [0, 100000] };

// Validación rigurosa. Lo que no se puede reparar no se descarta en silencio: va a `quarantine`
// (se puede exportar y revisar) y se informa en el reporte.
export function sanitizeDB(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw new Error('Archivo no válido.');
  if (obj.format === 'disciplina365-backup') throw new Error('Copia cifrada: falta la frase.');
  if (!obj.settings || typeof obj.settings !== 'object') throw new Error('Faltan los ajustes.');
  const base = emptyDB();
  const report = { issues: [], quarantined: 0, repaired: 0, duplicates: 0 };
  const quarantine = Array.isArray(obj.quarantine) ? obj.quarantine.slice() : [];
  const put = (collection, record, why) => { quarantine.push({ collection, why, record, at: new Date().toISOString() }); report.quarantined++; };
  for (const c of [...COLLECTIONS, ...LOGS]) {
    let arr = obj[c];
    if (arr === undefined || arr === null) { obj[c] = []; continue; }
    if (!Array.isArray(arr)) { report.issues.push(`Colección inválida: ${c}`); put(c, arr, 'no es una lista'); obj[c] = []; continue; }
    const seen = new Map();
    for (const r of arr) {
      if (!r || typeof r !== 'object' || Array.isArray(r)) { put(c, r, 'no es un registro'); continue; }
      if (typeof r.id !== 'string' || !r.id) { put(c, r, 'sin id'); continue; }
      if (r.day !== undefined && !(typeof r.day === 'string' && DAY.test(r.day))) { put(c, r, 'fecha inválida'); continue; }
      for (const [k, [lo, hi]] of Object.entries(NUMERIC)) {
        if (r[k] === undefined || r[k] === null) continue;
        const n = Number(r[k]);
        if (!Number.isFinite(n) || n < lo || n > hi) { r[k] = Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : 0; report.repaired++; }
      }
      const prev = seen.get(r.id);
      if (prev) { report.duplicates++; if ((r.updatedAt || '') <= (prev.updatedAt || '')) continue; }
      seen.set(r.id, r);
    }
    obj[c] = [...seen.values()];
  }
  if (obj.autodominio !== undefined && obj.autodominio !== null && typeof obj.autodominio !== 'object') { put('autodominio', obj.autodominio, 'formato inválido'); obj.autodominio = null; }
  for (const k of Object.keys(base)) if (obj[k] === undefined) obj[k] = base[k];
  const st = obj.settings;
  const goals = { ...base.settings.goals };
  for (const [k, v] of Object.entries(st.goals || {})) { const n = Number(v); if (Number.isFinite(n) && n > 0 && n < 10000) goals[k] = n; else report.repaired++; }
  obj.settings = {
    ...base.settings, ...st, goals,
    minimums: { ...base.settings.minimums, ...(st.minimums || {}) },
    strict: { ...base.settings.strict, ...(st.strict || {}) },
    mentor: { ...base.settings.mentor, ...(st.mentor || {}) },
    autodominio: { ...base.settings.autodominio, ...(st.autodominio || {}) },
  };
  if (!Array.isArray(obj.settings.schedule)) { obj.settings.schedule = base.settings.schedule; report.repaired++; }
  obj.settings.schedule = obj.settings.schedule.filter(b => b && Array.isArray(b.days) && /^\d\d:\d\d$/.test(b.from) && /^\d\d:\d\d$/.test(b.to));
  for (const k of ['wakeTime', 'sleepTime', 'nightReviewTime']) if (!/^\d\d:\d\d$/.test(obj.settings[k] || '')) { obj.settings[k] = base.settings[k]; report.repaired++; }
  obj.quarantine = quarantine.slice(-500);
  return { db: obj, report };
}

export function validateDB(obj) { return sanitizeDB(obj).db; }
