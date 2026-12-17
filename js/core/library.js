// BIBLIOTECA DEL MENTOR
// Edwin añade enlaces, transcripciones, documentos y notas sobre la filosofía de José Galíndez
// (u otras fuentes). La app los deduplica, registra cada cambio, detecta posibles contradicciones
// con la base de conocimiento y sólo usa en el mentor los elementos que él marca como verificados.
// Es conocimiento público: se guarda separado de la memoria personal (diario, autodominio).
import { addRecord, updateRecord } from './ops.js';
import { tokens, norm, fnv1a } from './personality.js';

export const LIB_KINDS = { enlace: 'Enlace (video, artículo, publicación)', transcripcion: 'Transcripción', documento: 'Documento', nota: 'Nota personal' };
export const LIB_STATUS = { sin_verificar: 'Sin verificar', verificado: 'Verificado', descartado: 'Descartado' };

export function youtubeId(url) {
  const m = String(url || '').match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|live\/|embed\/)|youtu\.be\/)([\w-]{11})/i);
  return m ? m[1] : null;
}
export function canonicalUrl(url) {
  if (!url) return '';
  const yt = youtubeId(url);
  if (yt) return 'youtube:' + yt;
  try {
    const u = new URL(url.trim());
    for (const k of [...u.searchParams.keys()]) if (/^(utm_|fbclid|gclid|si$|igsh)/i.test(k)) u.searchParams.delete(k);
    return (u.hostname.replace(/^www\./, '') + u.pathname.replace(/\/$/, '') + (u.search || '')).toLowerCase();
  } catch { return norm(url).trim(); }
}
export const textHash = text => fnv1a(norm(text).replace(/\s+/g, ' ').trim());

// Similitud de Jaccard entre conjuntos de palabras (detecta casi-duplicados de texto).
export function similarity(a, b) {
  const A = new Set(tokens(a)), B = new Set(tokens(b));
  if (!A.size || !B.size) return 0;
  let inter = 0; for (const x of A) if (B.has(x)) inter++;
  return inter / (A.size + B.size - inter);
}

export function findDuplicate(db, item) {
  const items = (db.mentorLibrary || []).filter(x => !x.deleted);
  const cu = canonicalUrl(item.url);
  if (cu) { const d = items.find(x => x.canonical === cu); if (d) return { item: d, reason: 'mismo enlace' }; }
  if (item.text?.trim()) {
    const h = textHash(item.text);
    const d = items.find(x => x.hash === h) || items.find(x => x.text && similarity(x.text, item.text) >= 0.85);
    if (d) return { item: d, reason: d.hash === h ? 'mismo texto' : 'texto casi idéntico' };
  }
  return null;
}

// Heurística honesta: señala para revisión humana, no decide. Busca un elemento que comparte
// el tema de un principio pero contiene negaciones o marcadores de oposición.
const NEG = /\b(no|nunca|jam[aá]s|contrario|en vez de|en lugar de|evita|olvida|deja de)\b/i;
export function possibleContradictions(kb, item) {
  const text = [item.title, item.summary, item.text].filter(Boolean).join(' ');
  if (!NEG.test(norm(text))) return [];
  const T = new Set(tokens(text));
  return (kb || []).map(p => {
    const P = tokens([p.title, p.summary, ...(p.keywords || [])].join(' '));
    const shared = [...new Set(P)].filter(w => T.has(w));
    return { id: p.id, title: p.title || p.summary.slice(0, 60), shared };
  }).filter(x => x.shared.length >= 3).slice(0, 3);
}

export function addLibraryItem(db, input, kb = []) {
  const item = {
    kind: LIB_KINDS[input.kind] ? input.kind : 'nota',
    title: String(input.title || '').trim() || (input.url ? input.url : 'Sin título'),
    url: String(input.url || '').trim(),
    text: String(input.text || '').trim(),
    summary: String(input.summary || '').trim(),
    keywords: String(input.keywords || '').split(',').map(s => s.trim()).filter(Boolean),
    sourceDate: input.sourceDate || '',
  };
  if (!item.url && !item.text && !item.summary) throw new Error('Añade un enlace, un texto o un resumen.');
  const dup = findDuplicate(db, item);
  if (dup) return { status: 'duplicado', item: dup.item, reason: dup.reason };
  item.canonical = canonicalUrl(item.url);
  item.hash = item.text ? textHash(item.text) : '';
  item.status = 'sin_verificar';
  item.contradictions = possibleContradictions(kb, item);
  item.changes = [{ at: new Date().toISOString(), action: 'añadido' }];
  return { status: 'añadido', item: addRecord(db, 'mentorLibrary', item) };
}

export function setLibraryStatus(db, id, status, note = '') {
  if (!LIB_STATUS[status]) throw new Error('Estado no válido.');
  const it = db.mentorLibrary.find(x => x.id === id);
  if (!it) throw new Error('Elemento no encontrado.');
  const changes = [...(it.changes || []), { at: new Date().toISOString(), action: `estado: ${it.status} → ${status}`, note }];
  return updateRecord(db, 'mentorLibrary', id, { status, changes }, note || `Estado de biblioteca: ${status}`);
}

export function searchLibrary(db, query, k = 10) {
  const q = new Set(tokens(query));
  return (db.mentorLibrary || []).filter(x => !x.deleted).map(x => {
    const T = tokens([x.title, x.summary, x.text, ...(x.keywords || [])].join(' '));
    return { x, score: T.filter(w => q.has(w)).length };
  }).filter(r => !q.size || r.score > 0).sort((a, b) => b.score - a.score).slice(0, k).map(r => r.x);
}
