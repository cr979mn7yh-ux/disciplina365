// Operaciones de escritura. Todas dejan rastro en el historial de modificaciones.
// Los registros nunca se borran físicamente al corregirlos: se marcan como eliminados,
// para que el historial negativo no desaparezca (sección 12).
import { uid } from './model.js';

const PRIVATE = new Set(['journal']); // su contenido nunca se copia al historial

function snapshot(collection, rec) {
  if (!rec) return null;
  if (PRIVATE.has(collection)) return { id: rec.id, day: rec.day, type: rec.type, encrypted: !!rec.encrypted };
  // Conversaciones y recuerdos: el historial guarda sólo metadatos, para que «olvidar» borre de verdad.
  if (collection === 'messages') return { id: rec.id, convId: rec.convId, role: rec.role, day: rec.day, chars: (rec.content || '').length };
  if (collection === 'memories') return { id: rec.id, kind: rec.kind, day: rec.day, status: rec.status, chars: (rec.text || '').length };
  const { ...copy } = rec;
  if (collection === 'mentorLibrary' && copy.text) copy.text = `[${copy.text.length} caracteres]`; // no duplicar transcripciones
  return copy;
}

function log(db, entry) {
  db.audit.push({ id: uid(), at: new Date().toISOString(), ...entry });
}

export function addRecord(db, collection, rec) {
  const now = new Date().toISOString();
  const full = { id: uid(), createdAt: now, updatedAt: now, ...rec };
  db[collection].push(full);
  log(db, { collection, recordId: full.id, action: 'crear', after: snapshot(collection, full) });
  return full;
}

export function updateRecord(db, collection, id, patch, reason = '') {
  const rec = db[collection].find(r => r.id === id);
  if (!rec) throw new Error(`Registro no encontrado: ${collection}/${id}`);
  const before = snapshot(collection, rec);
  Object.assign(rec, patch, { updatedAt: new Date().toISOString() });
  log(db, { collection, recordId: id, action: 'corregir', reason, before, after: snapshot(collection, rec) });
  return rec;
}

export function deleteRecord(db, collection, id, reason = '') {
  const rec = db[collection].find(r => r.id === id);
  if (!rec) throw new Error(`Registro no encontrado: ${collection}/${id}`);
  const before = snapshot(collection, rec);
  rec.deleted = true;
  rec.updatedAt = new Date().toISOString();
  if (PRIVATE.has(collection)) { rec.text = ''; rec.cipher = null; } // el contenido privado sí se elimina
  log(db, { collection, recordId: id, action: 'anular', reason, before });
  return rec;
}

// Cambiar un objetivo queda registrado y sólo rige desde `effectiveDay` en adelante.
export function setSetting(db, field, value, { reason = '', effectiveDay } = {}) {
  const path = field.split('.');
  let obj = db.settings;
  for (const k of path.slice(0, -1)) obj = obj[k];
  const last = path[path.length - 1];
  const from = obj[last];
  if (JSON.stringify(from) === JSON.stringify(value)) return null;
  obj[last] = value;
  const tracked = field.startsWith('goals.') || field === 'entertainmentLimit' || field === 'warnings';
  const change = { id: uid(), at: new Date().toISOString(), field, from, to: value, reason, effectiveDay };
  if (tracked) db.goalHistory.push(change);
  db.settings.updatedAt = change.at; // para que la fusión entre dispositivos sepa qué ajustes son más recientes
  log(db, { collection: 'settings', recordId: field, action: 'configurar', reason, before: { [field]: from }, after: { [field]: value } });
  return change;
}

export function historyOf(db, id) { return db.audit.filter(a => a.recordId === id); }
