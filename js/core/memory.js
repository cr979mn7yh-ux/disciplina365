// Memoria conversacional permanente del mentor (auditoría externa, requisito 1).
// - Guarda las conversaciones autorizadas por sesiones, sin ventana de días: nada caduca.
// - Extrae compromisos y recomendaciones, evalúa su resultado con los datos reales.
// - Consolida: resúmenes de sesión y capítulos mensuales (memoria autobiográfica), sin llamar a la IA.
// - Recupera de forma selectiva (búsqueda por significado aproximado + fecha) dentro de un presupuesto
//   de caracteres, para controlar el coste de tokens aunque haya años de historia.
// - Lo íntimo y lo espiritual personal sólo se conserva o se envía con consentimiento explícito.
// Módulo puro (sin DOM): todas las escrituras dejan rastro en `audit` vía ops.js.
import { addRecord, updateRecord } from './ops.js';
import { normalize, tokenize } from './retrieve.js';
import { addDays, lastNDays } from './dates.js';
import { scoreDay } from './scoring.js';
import { PILLARS, PILLAR_INFO } from './model.js';

export const MEMORY_VERSION = '1.0.0';
export const SESSION_GAP_MS = 6 * 3600 * 1000; // más de 6 h sin hablar = sesión nueva

export const DEFAULT_MEMORY_SETTINGS = { enabled: true, keepSensitive: false, sendSensitive: false, budgetChars: 3500 };
export const memSettings = db => ({ ...DEFAULT_MEMORY_SETTINGS, ...(db.settings.mentor?.memory || {}) });

// ---------- Sensibilidad ----------
const INTIMO = /\b(porn\w*|masturb\w*|sexual\w*|sexo|lujuria|reca[ií]\w*|desnud\w*|autodominio|impulso sexual|onlyfans|er[oó]tic\w*)\b/i;
const ESPIRITUAL = /\b(pequ[eé]|pecad\w*|confes\w*|culpa ante dios|duda\w* de (?:mi )?fe|me alej[eé] de dios|mi oraci[oó]n|le ped[ií] a dios|perd[oó]n de dios|arrepent\w*)\b/i;
export function sensitivityOf(text) {
  const t = String(text || '');
  if (INTIMO.test(t)) return 'intimo';
  if (ESPIRITUAL.test(t)) return 'espiritual';
  return null;
}

// ---------- Sesiones y mensajes ----------
export function currentConversation(db, now = new Date()) {
  const convs = (db.conversations || []).filter(c => !c.deleted).sort((a, b) => (a.lastAt < b.lastAt ? 1 : -1));
  const c = convs[0];
  if (c && now - new Date(c.lastAt) < SESSION_GAP_MS && !c.closed) return c;
  return null;
}

export function startConversation(db, day, now = new Date()) {
  return addRecord(db, 'conversations', { day, startedAt: now.toISOString(), lastAt: now.toISOString(), title: '', summary: '', count: 0, sensitive: false });
}

// Guarda un mensaje si la memoria está activada. Lo sensible sin consentimiento se guarda sólo como marca.
export function appendMessage(db, conv, role, content, { day, now = new Date() } = {}) {
  const ms = memSettings(db);
  if (!ms.enabled) return null;
  const sens = sensitivityOf(content);
  const keep = !sens || ms.keepSensitive;
  const msg = addRecord(db, 'messages', {
    convId: conv.id, role, day, at: now.toISOString(),
    content: keep ? String(content) : `[mensaje ${sens} no conservado: activa «Conservar lo íntimo y espiritual» si quieres guardarlo]`,
    sensitive: sens, withheld: !keep,
  });
  const patch = { lastAt: now.toISOString(), count: (conv.count || 0) + 1 };
  if (!conv.title && role === 'user') patch.title = keep ? String(content).slice(0, 70) : `Conversación ${sens}`;
  if (sens) patch.sensitive = true;
  Object.assign(conv, patch, { updatedAt: now.toISOString() });
  if (role === 'user' && keep) for (const c of extractCommitments(content, day)) addMemory(db, { ...c, source: { convId: conv.id, msgId: msg.id }, sensitive: sens });
  if (role === 'assistant' && keep) for (const r of extractRecommendations(content, day)) addMemory(db, { ...r, source: { convId: conv.id, msgId: msg.id }, sensitive: sens });
  return msg;
}

export function messagesOf(db, convId) {
  return (db.messages || []).filter(m => m.convId === convId && !m.deleted).sort((a, b) => (a.at < b.at ? -1 : 1));
}

// ---------- Recuerdos ----------
export const KINDS = { compromiso: 'Compromiso', recomendacion: 'Recomendación', declaracion: 'Declaración', hecho: 'Hecho sobre ti', resumen: 'Resumen de sesión', capitulo: 'Capítulo' };

export function addMemory(db, m) {
  const dup = (db.memories || []).find(x => !x.deleted && x.kind === m.kind && normalize(x.text) === normalize(m.text) && x.day === m.day);
  if (dup) return dup;
  return addRecord(db, 'memories', { status: m.kind === 'compromiso' || m.kind === 'recomendacion' ? 'pendiente' : null, outcome: null, pinned: false, ...m });
}

export function correctMemory(db, id, text, reason = 'Corrección de Edwin') {
  return updateRecord(db, 'memories', id, { text: String(text), corrected: true }, reason);
}

// Olvidar de verdad: el contenido se borra (no sólo se oculta) y el historial no lo copia.
export function forgetMemory(db, id) {
  const m = db.memories.find(x => x.id === id);
  if (!m) throw new Error('Recuerdo no encontrado');
  return updateRecord(db, 'memories', id, { deleted: true, text: '', evidence: null }, 'Olvidado a petición de Edwin');
}

export function forgetConversation(db, convId) {
  const now = new Date().toISOString();
  for (const m of db.messages) if (m.convId === convId) Object.assign(m, { deleted: true, content: '', updatedAt: now });
  for (const m of db.memories) if (m.source?.convId === convId && !m.deleted) Object.assign(m, { deleted: true, text: '', updatedAt: now });
  const c = db.conversations.find(x => x.id === convId);
  if (c) Object.assign(c, { deleted: true, title: '', summary: '', updatedAt: now });
  db.audit.push({ id: globalThis.crypto?.randomUUID?.() || String(Date.now()), at: now, collection: 'conversations', recordId: convId, action: 'olvidar', reason: 'Conversación olvidada a petición de Edwin' });
}

// ---------- Extracción (reglas en español; sin IA) ----------
const PILLAR_WORDS = {
  god: /\b(dios|orar|oraci[oó]n|biblia|devocional|iglesia|leer la palabra)\b/i,
  trading: /\b(trading|tradear|operar|backtest\w*|gr[aá]fic\w*|estrategia|nasdaq|journal|mercado)\b/i,
  exercise: /\b(ejercicio|entrenar|gimnasio|gym|correr|caminar|pesas|cardio)\b/i,
  reading: /\b(leer|lectura|libro|p[aá]gina\w*)\b/i,
  distractions: /\b(tel[eé]fono|redes|instagram|tiktok|youtube|pantalla|celular|distracci\w*)\b/i,
};
export function pillarOf(text) { for (const [p, re] of Object.entries(PILLAR_WORDS)) if (re.test(text)) return p; return null; }

const COMMIT = /\b(?:me comprometo a|prometo(?: que)?|voy a|desde (?:hoy|mañana|ahora)|a partir de (?:hoy|mañana|ahora|el lunes)|no vuelvo a|no voy a volver a|esta semana voy a|mañana (?:voy a|haré|hago))\s+([^.!?\n]{4,140})/gi;
export function extractCommitments(text, day) {
  const out = [];
  for (const m of String(text).matchAll(COMMIT)) {
    const phrase = m[0].trim();
    if (/\b(voy a)\b/i.test(m[0]) && /\?\s*$/.test(text.slice(0, m.index + m[0].length + 1))) continue; // es pregunta
    const low = phrase.toLowerCase();
    const due = /mañana/.test(low) ? addDays(day, 1) : /esta semana|a partir|desde|no vuelvo|no voy a volver/.test(low) ? addDays(day, 7) : addDays(day, 1);
    out.push({ kind: 'compromiso', day, text: phrase, pillar: pillarOf(phrase), dueDay: due, ongoing: /a partir|desde|no vuelvo|no voy a volver/.test(low) });
  }
  return out;
}

// Recomendaciones del mentor: la línea de acción correctiva (qué, cuándo, cuánto).
const RECO = /(?:^|\n)\s*(?:[-*•]\s*)?(?:\*\*)?(?:acci[oó]n(?: correctiva)?|tu acci[oó]n|haz esto|siguiente acci[oó]n|hoy|tarea)(?:\*\*)?\s*[:：]\s*(?:\*\*)?([^\n]{6,220})/gi;
export function extractRecommendations(text, day) {
  const out = [];
  for (const m of String(text).matchAll(RECO)) {
    const t = m[1].replace(/\*\*/g, '').trim();
    out.push({ kind: 'recomendacion', day, text: t, pillar: pillarOf(t), dueDay: addDays(day, 1) });
    if (out.length >= 2) break;
  }
  return out;
}

// ---------- Resultado de compromisos y recomendaciones con los datos reales ----------
export function evaluateMemories(db, todayKey) {
  const changed = [];
  for (const m of db.memories || []) {
    if (m.deleted || m.status !== 'pendiente' || !m.dueDay || m.dueDay >= todayKey) continue;
    if (!m.pillar) { if (m.dueDay < addDays(todayKey, -14)) { m.status = 'sin-medir'; m.updatedAt = new Date().toISOString(); changed.push(m); } continue; }
    const days = m.ongoing ? lastNDays(m.dueDay, 7) : [m.dueDay];
    let ok = 0;
    for (const d of days) {
      const s = scoreDay(db, d);
      if (m.pillar === 'distractions') { if (s.distraction?.minutes != null && s.distraction.minutes <= (s.distraction.limit ?? db.settings.entertainmentLimit)) ok++; }
      else if (['cumplido', 'justificado'].includes(s.pillars[m.pillar]?.status)) ok++;
    }
    const ratio = ok / days.length;
    m.status = ratio >= 0.8 ? 'cumplido' : ratio > 0 ? 'parcial' : 'incumplido';
    m.outcome = { evaluatedOn: todayKey, daysOk: ok, days: days.length };
    m.updatedAt = new Date().toISOString();
    changed.push(m);
  }
  return changed;
}

// Contradicciones entre lo que dijiste y lo que hiciste (en toda la historia, no sólo 30 días).
export function contradictions(db, todayKey, { allowSensitive = false } = {}) {
  const mem = (db.memories || []).filter(m => !m.deleted && (allowSensitive || !m.sensitive));
  const out = [];
  const byPillar = {};
  for (const m of mem.filter(x => x.kind === 'compromiso' && x.pillar)) (byPillar[m.pillar] ||= []).push(m);
  for (const [p, list] of Object.entries(byPillar)) {
    const broken = list.filter(m => m.status === 'incumplido');
    if (broken.length >= 2) {
      const first = list.map(m => m.day).sort()[0];
      const kept = list.filter(m => m.status === 'cumplido').length;
      out.push({ pillar: p, text: `Desde ${first} te has comprometido ${list.length} veces con ${PILLAR_INFO[p]?.name || p}; cumpliste ${kept} y fallaste ${broken.length}.`, examples: broken.slice(-2).map(m => `${m.day}: «${m.text}»`) });
    }
  }
  for (const m of mem.filter(x => x.kind === 'compromiso' && x.ongoing && x.status === 'incumplido').slice(-3)) {
    out.push({ pillar: m.pillar, text: `El ${m.day} dijiste «${m.text}» y en la semana siguiente no se sostuvo.`, examples: [] });
  }
  const recos = mem.filter(x => x.kind === 'recomendacion' && ['cumplido', 'incumplido', 'parcial'].includes(x.status));
  if (recos.length >= 5) {
    const ign = recos.filter(r => r.status === 'incumplido').length;
    if (ign / recos.length >= 0.5) out.push({ pillar: null, text: `De ${recos.length} acciones correctivas medidas, ignoraste ${ign}. Pedir consejo sin ejecutarlo es otra forma de postergar.`, examples: [] });
  }
  return out;
}

// ---------- Consolidación ----------
// Resumen extractivo de una sesión (sin IA): temas, compromisos y recomendaciones.
export function summarizeConversation(db, conv) {
  const msgs = messagesOf(db, conv.id).filter(m => !m.withheld);
  const mem = (db.memories || []).filter(m => !m.deleted && m.source?.convId === conv.id);
  const user = msgs.filter(m => m.role === 'user').map(m => m.content);
  const topics = [...new Set(user.map(pillarOf).filter(Boolean))].map(p => PILLAR_INFO[p]?.name || p);
  const parts = [];
  if (user[0]) parts.push(`Empezó con: «${user[0].slice(0, 120)}»`);
  if (topics.length) parts.push(`Temas: ${topics.join(', ')}`);
  const cs = mem.filter(m => m.kind === 'compromiso').map(m => `«${m.text.slice(0, 90)}»`);
  if (cs.length) parts.push(`Te comprometiste a: ${cs.join('; ')}`);
  const rs = mem.filter(m => m.kind === 'recomendacion').map(m => m.text.slice(0, 90));
  if (rs.length) parts.push(`Acción indicada: ${rs.join('; ')}`);
  return parts.join('. ') + (parts.length ? '.' : '');
}

const monthOf = d => d.slice(0, 7);
// Capítulo mensual de la memoria autobiográfica, construido con datos reales.
export function monthChapter(db, month) {
  const days = [];
  for (let d = `${month}-01`; monthOf(d) === month; d = addDays(d, 1)) days.push(d);
  const scored = days.map(d => ({ d, s: scoreDay(db, d) })).filter(x => x.s.hasData !== false);
  if (!scored.length) return null;
  const avg = Math.round(scored.reduce((t, x) => t + (x.s.score || 0), 0) / scored.length);
  const per = {};
  for (const p of PILLARS) per[p] = scored.filter(x => ['cumplido', 'justificado'].includes(x.s.pillars[p]?.status)).length;
  const best = Object.entries(per).sort((a, b) => b[1] - a[1])[0];
  const worst = Object.entries(per).sort((a, b) => a[1] - b[1])[0];
  const mem = (db.memories || []).filter(m => !m.deleted && !m.sensitive && m.day && monthOf(m.day) === month);
  const comm = mem.filter(m => m.kind === 'compromiso');
  const kept = comm.filter(m => m.status === 'cumplido').length;
  const exc = (db.excuses || []).filter(e => !e.deleted && monthOf(e.day) === month);
  const topExc = Object.entries(exc.reduce((t, e) => ((t[e.kind] = (t[e.kind] || 0) + 1), t), {})).sort((a, b) => b[1] - a[1])[0];
  let text = `${month}: puntuación media ${avg}/100 en ${scored.length} días con datos. Más constante en ${PILLAR_INFO[best[0]]?.name} (${best[1]} días); más débil en ${PILLAR_INFO[worst[0]]?.name} (${worst[1]} días).`;
  if (comm.length) text += ` Compromisos: ${kept} de ${comm.length} cumplidos.`;
  if (topExc) text += ` Excusa más repetida: ${topExc[0]} (${topExc[1]} veces).`;
  return { month, avg, days: scored.length, per, text };
}

// Consolidación periódica: resume sesiones cerradas y escribe capítulos de meses terminados.
export function consolidate(db, todayKey, now = new Date()) {
  const res = { sessions: 0, chapters: 0, evaluated: evaluateMemories(db, todayKey).length };
  for (const c of db.conversations || []) {
    if (c.deleted || c.summary || now - new Date(c.lastAt) < SESSION_GAP_MS) continue;
    const s = summarizeConversation(db, c);
    if (s) { c.summary = s; c.updatedAt = now.toISOString(); res.sessions++; }
  }
  const months = new Set([...(db.activities || []).map(a => a.day), ...(db.memories || []).map(m => m.day)].filter(Boolean).map(monthOf));
  const current = monthOf(todayKey);
  for (const mo of [...months].sort()) {
    if (mo >= current) continue;
    if ((db.memories || []).some(m => m.kind === 'capitulo' && m.month === mo && !m.deleted)) continue;
    const ch = monthChapter(db, mo);
    if (ch) { addMemory(db, { kind: 'capitulo', day: `${mo}-28`, month: mo, text: ch.text, pillar: null }); res.chapters++; }
  }
  return res;
}

// ---------- Búsqueda (significado aproximado + fecha) ----------
// «Semántica» local: normalización, raíces simples y sinónimos del recuperador del mentor.
// No hay modelo de embeddings en el dispositivo; se documenta como limitación.
const stem = w => w.replace(/(aciones|ación|amente|mente|ando|iendo|ados|idas|idos|adas|ado|ido|ada|ida|ar|er|ir|es|s)$/, '');
// Sinónimos de la vida diaria de Edwin (complementan los del recuperador de principios).
const LIFE_SYNONYMS = [
  ['madrugar', 'levantarme', 'levantar', 'temprano', 'despertar', 'alarma', 'mañana'],
  ['gimnasio', 'gym', 'entrenar', 'ejercicio', 'pesas', 'correr', 'caminar', 'cardio'],
  ['redes', 'instagram', 'tiktok', 'youtube', 'teléfono', 'celular', 'pantalla', 'distracción'],
  ['orar', 'oración', 'dios', 'biblia', 'devocional', 'iglesia', 'fe'],
  ['procrastinar', 'postergar', 'aplazar', 'dejar', 'después', 'pereza'],
  ['trading', 'operar', 'gráfico', 'velas', 'mercado', 'estrategia', 'backtest', 'journal', 'nasdaq'],
  ['leer', 'lectura', 'libro', 'página', 'páginas'],
  ['cansado', 'cansancio', 'agotado', 'sueño', 'dormir'],
];
const LIFE = new Map();
for (const group of LIFE_SYNONYMS) { const st = [...new Set(group.flatMap(w => tokenize(w).map(stem)))]; for (const w of st) LIFE.set(w, st); }
const terms = t => {
  const base = tokenize(t, { expand: true }).map(stem).filter(w => w.length > 2);
  const out = [...base];
  for (const w of base) if (LIFE.has(w)) out.push(...LIFE.get(w));
  return out;
};

export function searchMemory(db, query, { from = null, to = null, kinds = null, limit = 20, allowSensitive = true } = {}) {
  const items = [];
  for (const m of db.memories || []) if (!m.deleted && m.text) items.push({ type: 'recuerdo', id: m.id, day: m.day, kind: m.kind, text: m.text, sensitive: m.sensitive, status: m.status, ref: m });
  for (const m of db.messages || []) if (!m.deleted && !m.withheld && m.content) items.push({ type: 'mensaje', id: m.id, day: m.day, kind: m.role === 'user' ? 'tú' : 'mentor', text: m.content, sensitive: m.sensitive, convId: m.convId });
  for (const c of db.conversations || []) if (!c.deleted && c.summary) items.push({ type: 'sesion', id: c.id, day: c.day, kind: 'resumen', text: c.summary, sensitive: c.sensitive, convId: c.id });
  const pool = items.filter(i => (allowSensitive || !i.sensitive) && (!from || i.day >= from) && (!to || i.day <= to) && (!kinds || kinds.includes(i.kind)));
  const q = query ? terms(query) : [];
  if (!q.length) return pool.sort((a, b) => (a.day < b.day ? 1 : -1)).slice(0, limit); // cronológica
  const docs = pool.map(i => ({ i, t: terms(i.text) }));
  const N = docs.length || 1, avg = docs.reduce((s, d) => s + d.t.length, 0) / N || 1;
  const df = {};
  for (const d of docs) for (const w of new Set(d.t)) df[w] = (df[w] || 0) + 1;
  const scored = docs.map(d => {
    let s = 0;
    for (const w of new Set(q)) {
      const f = d.t.filter(x => x === w).length;
      if (!f) continue;
      const idf = Math.log(1 + (N - (df[w] || 0) + 0.5) / ((df[w] || 0) + 0.5));
      s += idf * (f * 2.2) / (f + 1.2 * (0.25 + 0.75 * d.t.length / avg));
    }
    if (d.i.type === 'recuerdo') s *= 1.3; // los recuerdos consolidados valen más que un mensaje suelto
    return { ...d.i, score: s };
  }).filter(x => x.score > 0);
  return scored.sort((a, b) => b.score - a.score || (a.day < b.day ? 1 : -1)).slice(0, limit);
}

// ---------- Contexto para la IA (selectivo y con presupuesto) ----------
export function memoryContext(db, todayKey, query, { convId = null } = {}) {
  const ms = memSettings(db);
  const allow = ms.sendSensitive;
  const budget = ms.budgetChars;
  const ctx = { version: MEMORY_VERSION, nota: 'Memoria conversacional de Edwin. Úsala para confrontar con hechos; no la recites.' };
  let used = 0;
  const take = (arr, fmt, max) => { const out = []; for (const x of arr) { const s = fmt(x); if (!s || used + s.length > budget) break; out.push(s); used += s.length; if (out.length >= max) break; } return out; };
  const live = (db.memories || []).filter(m => !m.deleted && m.text && (allow || !m.sensitive));
  ctx.compromisosAbiertos = take(live.filter(m => m.kind === 'compromiso' && m.status === 'pendiente').sort((a, b) => (a.day < b.day ? 1 : -1)), m => `${m.day} (para ${m.dueDay}): ${m.text}`, 6);
  ctx.contradicciones = take(contradictions(db, todayKey, { allowSensitive: allow }), c => c.text + (c.examples.length ? ` Ej.: ${c.examples.join(' | ')}` : ''), 4);
  ctx.recuerdosRelevantes = take(searchMemory(db, query || '', { allowSensitive: allow, limit: 12 }).filter(x => x.type !== 'mensaje' || x.convId !== convId), x => `${x.day} [${x.kind}${x.status ? ', ' + x.status : ''}]: ${x.text.slice(0, 260)}`, 8);
  ctx.recomendacionesMedidas = take(live.filter(m => m.kind === 'recomendacion' && m.status && m.status !== 'pendiente').sort((a, b) => (a.day < b.day ? 1 : -1)), m => `${m.day}: «${m.text.slice(0, 120)}» → ${m.status}`, 5);
  const last = (db.conversations || []).filter(c => !c.deleted && c.summary && c.id !== convId && (allow || !c.sensitive)).sort((a, b) => (a.lastAt < b.lastAt ? 1 : -1))[0];
  if (last) ctx.ultimaSesion = take([last], c => `${c.day}: ${c.summary}`, 1)[0];
  ctx.biografia = take(live.filter(m => m.kind === 'capitulo').sort((a, b) => (a.month < b.month ? 1 : -1)), m => m.text, 6);
  ctx.hechos = take(live.filter(m => m.kind === 'hecho' || m.pinned), m => m.text, 6);
  ctx.caracteres = used;
  return ctx;
}

// Historial de la sesión actual para la API: últimos mensajes que quepan en el presupuesto.
export function sessionHistory(db, convId, { maxChars = 6000, excludeLastUser = true } = {}) {
  const ms = memSettings(db);
  let msgs = messagesOf(db, convId).filter(m => !m.withheld && (ms.sendSensitive || !m.sensitive || m === null));
  if (excludeLastUser && msgs.length && msgs[msgs.length - 1].role === 'user') msgs = msgs.slice(0, -1);
  const out = [];
  let used = 0;
  for (let i = msgs.length - 1; i >= 0; i--) { const c = msgs[i].content; if (used + c.length > maxChars) break; used += c.length; out.unshift({ role: msgs[i].role, content: c }); }
  while (out.length && out[0].role !== 'user') out.shift(); // la API exige empezar por el usuario
  // Fusiona turnos consecutivos del mismo rol (p. ej. si un mensaje sensible quedó fuera)
  const merged = [];
  for (const m of out) { const prev = merged[merged.length - 1]; if (prev && prev.role === m.role) prev.content += '\n\n' + m.content; else merged.push({ ...m }); }
  if (merged.length && merged[merged.length - 1].role === 'user') merged.pop();
  return merged;
}

// Panel transparente: todo lo que el mentor recuerda, y exportación.
export function memoryPanel(db, todayKey) {
  const live = (db.memories || []).filter(m => !m.deleted);
  return {
    conversations: (db.conversations || []).filter(c => !c.deleted).sort((a, b) => (a.lastAt < b.lastAt ? 1 : -1)),
    commitments: live.filter(m => m.kind === 'compromiso').sort((a, b) => (a.day < b.day ? 1 : -1)),
    recommendations: live.filter(m => m.kind === 'recomendacion').sort((a, b) => (a.day < b.day ? 1 : -1)),
    chapters: live.filter(m => m.kind === 'capitulo').sort((a, b) => (a.month < b.month ? 1 : -1)),
    facts: live.filter(m => m.kind === 'hecho' || m.kind === 'declaracion'),
    contradictions: contradictions(db, todayKey, { allowSensitive: true }),
    stats: { messages: (db.messages || []).filter(m => !m.deleted).length, memories: live.length },
  };
}

export function exportMemory(db) {
  return {
    format: 'disciplina365-memoria', version: MEMORY_VERSION, exportedAt: new Date().toISOString(),
    conversations: (db.conversations || []).filter(c => !c.deleted),
    messages: (db.messages || []).filter(m => !m.deleted),
    memories: (db.memories || []).filter(m => !m.deleted),
  };
}
