// Sincronización entre dispositivos por archivo: fusiona dos bases de datos sin perder historial.
// Regla: por cada registro (id) gana la versión con `updatedAt` más reciente.
// Los historiales (audit, goalHistory) se unen; nada se descarta.
import { emptyDB } from './model.js';

const COLLECTIONS = ['activities', 'impediments', 'screen', 'appOpens', 'journal', 'books', 'reviews', 'church', 'bibleProgress',
  'promises', 'excuses', 'interventions', 'hardDays', 'checkins', 'focusExits', 'notifLog', 'strictLog', 'mentorLibrary', 'mentorQuality'];
const LOGS = ['audit', 'goalHistory'];

export function mergeDB(local, incoming) {
  const out = structuredClone(local);
  const stats = { added: 0, updated: 0, kept: 0 };
  for (const c of COLLECTIONS) {
    const map = new Map((out[c] || []).map(r => [r.id, r]));
    for (const r of incoming[c] || []) {
      const cur = map.get(r.id);
      if (!cur) { map.set(r.id, r); stats.added++; }
      else if ((r.updatedAt || '') > (cur.updatedAt || '')) { map.set(r.id, r); stats.updated++; }
      else stats.kept++;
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
  return { db: out, stats };
}

export function validateDB(obj) {
  if (!obj || typeof obj !== 'object') throw new Error('Archivo no válido.');
  const base = emptyDB();
  for (const k of Object.keys(base)) {
    if (k === 'schema') continue;
    if (k === 'settings') { if (typeof obj.settings !== 'object') throw new Error('Faltan los ajustes.'); continue; }
    if (k === 'autodominio') continue;
    if (obj[k] !== undefined && !Array.isArray(obj[k])) throw new Error(`Colección inválida: ${k}`);
  }
  for (const k of Object.keys(base)) if (obj[k] === undefined) obj[k] = base[k];
  obj.settings = {
    ...base.settings, ...obj.settings,
    goals: { ...base.settings.goals, ...(obj.settings.goals || {}) },
    minimums: { ...base.settings.minimums, ...(obj.settings.minimums || {}) },
    strict: { ...base.settings.strict, ...(obj.settings.strict || {}) },
    mentor: { ...base.settings.mentor, ...(obj.settings.mentor || {}) },
    autodominio: { ...base.settings.autodominio, ...(obj.settings.autodominio || {}) },
  };
  return obj;
}
