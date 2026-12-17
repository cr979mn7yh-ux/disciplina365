// Evaluación de calidad de las respuestas del mentor más allá de palabras prohibidas (requisito 3).
// Rúbrica local, sin coste: evidencia, aplicación de principios, acción correctiva, confrontación,
// personalización, razonamiento y originalidad. Es una aproximación heurística: detecta respuestas
// genéricas o vacías con fiabilidad, pero no sustituye a una evaluación humana o con un modelo.
import { normalize } from './retrieve.js';

export const QUALITY_VERSION = '1.0.0';
export const PASS_SCORE = 60;

const words = t => normalize(t).split(/[^a-z0-9ñ]+/).filter(w => w.length > 3);
const shingles = t => { const w = words(t); const s = new Set(); for (let i = 0; i < w.length - 2; i++) s.add(w.slice(i, i + 3).join(' ')); return s; };
export function similarity(a, b) {
  const A = shingles(a), B = shingles(b);
  if (!A.size || !B.size) return 0;
  let inter = 0; for (const x of A) if (B.has(x)) inter++;
  return inter / Math.min(A.size, B.size);
}

// Números del resumen real (minutos, puntuaciones, días) que la respuesta podría citar.
function factNumbers(summary) {
  const out = new Set();
  const walk = v => {
    if (v == null) return;
    if (typeof v === 'number' && Number.isFinite(v) && v !== 0 && v !== 1) out.add(String(Math.round(v)));
    else if (Array.isArray(v)) v.forEach(walk);
    else if (typeof v === 'object') Object.values(v).forEach(walk);
  };
  walk(summary);
  return out;
}

/**
 * ctx: { summary, principles:[{id,title,keywords}], failures:[pilar], excuses:bool, memory:{compromisosAbiertos,contradicciones},
 *        previous:[texto], level, adapted, crisis }
 * Devuelve { score, pass, dims:{...}, feedback:[...] }.
 */
export function rubric(text, ctx = {}) {
  const t = String(text || '');
  const n = normalize(t);
  const dims = {};
  const feedback = [];
  if (ctx.crisis) return { score: 100, pass: true, dims: { crisis: 1 }, feedback: [] }; // en crisis sólo importa derivar a ayuda

  // 1. Evidencia: cita datos reales del resumen (números que existen ahí, compromisos por su nombre).
  const nums = factNumbers(ctx.summary || {});
  const cited = (t.match(/\d+/g) || []).filter(x => nums.has(x));
  const pillarNames = /(dios|trading|ejercicio|lectura|pantalla|distracci)/.test(n);
  dims.evidencia = Math.min(1, cited.length * 0.4 + (pillarNames ? 0.3 : 0));
  if (dims.evidencia < 0.4) feedback.push('Cita datos concretos de sus registros (minutos, días, puntuación).');

  // 2. Principio: aplica uno de los principios recuperados (por id, título o su idea clave).
  const princ = ctx.principles || [];
  const usesPrinciple = princ.some(p => n.includes(normalize(p.id || '')) || words(p.title || '').filter(w => n.includes(w)).length >= 2 || (p.keywords || []).filter(k => n.includes(normalize(k))).length >= 2);
  dims.principio = princ.length ? (usesPrinciple ? 1 : 0) : 1;
  if (!dims.principio) feedback.push('Aplica explícitamente uno de los principios recuperados al caso.');

  // 3. Acción correctiva concreta: qué, cuándo y cuánto.
  const when = /\b(\d{1,2}:\d{2}|\d{1,2}\s?(am|pm)|hoy|mañana|esta noche|antes de|a las|ahora)\b/.test(n);
  const howMuch = /\b\d+\s?(min|minutos|paginas?|horas?|repeticiones|veces)\b/.test(n);
  const verb = /\b(haz|pon|apaga|lee|ora|entrena|estudia|escribe|deja|programa|bloquea|levantate|camina|abre|cierra|registra|empieza)\b/.test(n);
  dims.accion = (when ? 0.35 : 0) + (howMuch ? 0.35 : 0) + (verb ? 0.3 : 0);
  if (dims.accion < 0.65) feedback.push('Termina con UNA acción concreta: qué hacer, a qué hora y cuánto.');

  // 4. Confrontación: si hubo fallos o excusas, la respuesta los nombra y no los suaviza.
  const needsConfront = (ctx.failures || []).length > 0 || ctx.excuses;
  const confronts = /\b(excusa|dijiste|prometiste|incumpl|fallaste|no cumpliste|otra vez|contradic|responsab|elegiste|decidiste)\w*/.test(n);
  const soft = /\b(no te preocupes|esta bien|tranquilo|no pasa nada|todos fallamos)\b/.test(n);
  dims.confrontacion = !needsConfront || ctx.adapted ? (soft && !ctx.adapted ? 0.5 : 1) : (confronts && !soft ? 1 : confronts ? 0.5 : 0);
  if (dims.confrontacion < 1 && needsConfront && !ctx.adapted) feedback.push('Confronta el incumplimiento o la excusa con los hechos; no lo suavices.');

  // 5. Personalización: usa su memoria (compromisos, contradicciones) o su perfil.
  const mem = [...(ctx.memory?.compromisosAbiertos || []), ...(ctx.memory?.contradicciones || [])];
  const memHit = mem.some(m => words(m).filter(w => w.length > 4 && n.includes(w)).length >= 2);
  const profileHit = (ctx.profileTerms || []).some(w => n.includes(normalize(w)));
  dims.personalizacion = mem.length || (ctx.profileTerms || []).length ? (memHit || profileHit ? 1 : 0) : 1;
  if (!dims.personalizacion) feedback.push('Conecta con lo que dijo o prometió antes (memoria) o con su situación personal.');

  // 6. Razonamiento: explica causa y consecuencia, no sólo órdenes; extensión adecuada al nivel.
  const causal = (n.match(/\b(porque|por eso|significa|eso provoca|la causa|el patron|cada vez que|si sigues|lo que pasa es)\b/g) || []).length;
  const lines = t.split('\n').filter(l => l.trim()).length;
  const tooLong = lines > 14 && (ctx.level || 3) <= 2;
  dims.razonamiento = Math.min(1, causal * 0.5) * (tooLong ? 0.6 : 1) + (t.length > 120 ? 0 : -0.5);
  dims.razonamiento = Math.max(0, Math.min(1, dims.razonamiento));
  if (dims.razonamiento < 0.5) feedback.push('Explica el porqué: causa, patrón y consecuencia, sin sermonear.');

  // 7. Originalidad: no repite respuestas anteriores.
  const maxSim = Math.max(0, ...(ctx.previous || []).map(p => similarity(t, p)));
  dims.originalidad = maxSim > 0.6 ? 0 : maxSim > 0.35 ? 0.5 : 1;
  if (dims.originalidad < 1) feedback.push('No repitas una respuesta anterior: responde a esta situación concreta.');

  const W = { evidencia: 20, principio: 15, accion: 20, confrontacion: 15, personalizacion: 10, razonamiento: 10, originalidad: 10 };
  const score = Math.round(Object.entries(W).reduce((s, [k, w]) => s + w * (dims[k] ?? 0), 0));
  return { score, pass: score >= PASS_SCORE && dims.accion >= 0.65, dims, feedback };
}

// Instrucción para regenerar una respuesta que no pasó (se añade como turno del usuario).
export function regenerationNote(r) {
  return `Tu respuesta anterior no cumplió el estándar del mentor (puntuación ${r.score}/100). Corrige: ${r.feedback.join(' ')} Vuelve a responder a la misma pregunta, sin mencionar esta corrección.`;
}
