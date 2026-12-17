// Disciplina 365 — Recuperación del conocimiento del mentor (ES module puro, sin red, sin dependencias).
// Recuperación léxica BM25 con campos ponderados + normalización de acentos + stemming por prefijo
// + expansión por sinónimos de dominio. Elegido sobre embeddings/vector DB: la base tiene ~50 principios,
// corre en el teléfono sin servicios externos y es auditable. Ver KNOWLEDGE_BASE_ARCHITECTURE.md.

export const RETRIEVER_VERSION = '1.1.0';

const STOP = new Set('a al algo como con de del el ella ellos en es esa ese eso esta este esto fue ha hay la las le lo los mas me mi mis muy no nos o para pero por que se si sin sobre su sus te ti tu tus un una uno y ya yo hoy otra vez ser estar tengo tiene hice hace'.split(' '));

// Sinónimos de dominio → términos que sí aparecen en la base. Ampliable desde la Biblioteca del Mentor.
export const SYNONYMS = {
  redes: ['telefono', 'distraccion', 'impulso', 'tiempo'], instagram: ['telefono', 'distraccion', 'impulso'], tiktok: ['telefono', 'distraccion', 'impulso'],
  youtube: ['telefono', 'distraccion', 'informacion'], celular: ['telefono'], pantalla: ['telefono', 'tiempo'], scroll: ['telefono', 'impulso'],
  flojo: ['ganas', 'animo'], flojera: ['ganas', 'animo'], pereza: ['ganas', 'animo', 'vago'], vagancia: ['vago'], desmotivado: ['motivacion', 'ganas'],
  orar: ['dios', 'oracion'], oro: ['dios', 'oracion'], ore: ['dios', 'oracion'], rezar: ['dios', 'oracion'], iglesia: ['dios', 'fe'], biblia: ['dios', 'fe'], devocional: ['dios', 'oracion'], espiritual: ['dios', 'fe'],
  gym: ['gimnasio', 'ejercicio'], entrenar: ['ejercicio'], correr: ['ejercicio'], pesas: ['ejercicio', 'gimnasio'],
  libro: ['lectura', 'leer'], pagina: ['lectura', 'leer'], paginas: ['lectura', 'leer'],
  trade: ['trading', 'operar'], trades: ['trading', 'operar'], operacion: ['trading', 'operar'], mnq: ['trading'], nasdaq: ['trading'], backtest: ['trading', 'estudio'],
  revancha: ['emocion', 'impulso', 'trading'], revenge: ['emocion', 'impulso', 'trading'], drawdown: ['trading', 'riesgo'], cuenta: ['trading', 'riesgo'],
  porno: ['impulso', 'autodominio', 'gratificacion'], pornografia: ['impulso', 'autodominio', 'gratificacion'], recaida: ['impulso', 'autodominio', 'recuperar'],
  lunes: ['resolucion', 'empiezo'], manana: ['postergar', 'despues'], ahorita: ['postergar', 'despues'], luego: ['postergar', 'despues'],
  cansado: ['descanso', 'agotado'], agotado: ['descanso'], enfermo: ['descanso'], estres: ['emocion', 'abrumado'],
  ganando: ['exito', 'racha'], gane: ['exito', 'racha'], racha: ['exito', 'consistencia'], logre: ['exito'],
  perdi: ['fracaso', 'perder'], fracase: ['fracaso'], falle: ['fracaso', 'promesa'], incumpli: ['promesa', 'palabra'],
  proyecto: ['abandonar', 'terminar'], curso: ['informacion', 'estudio'], estudiar: ['estudio', 'aprender'], universidad: ['tiempo', 'circunstancias'],
  miedo: ['miedo'], ansioso: ['ansiedad', 'emocion'], enojado: ['emocion', 'enojo'], frustrado: ['emocion', 'frustracion'],
  // v1.1.0: ampliación tras la evaluación de 143 escenarios (ver MENTOR_EVALUATION_RESULTS.md)
  diciendo: ['palabras', 'promesa', 'declarar'], dije: ['palabras', 'promesa'], empezar: ['empezar', 'postergar'], empiezo: ['empiezo', 'postergar'],
  pospuse: ['posponer', 'alivio', 'postergar'], posponer: ['posponer', 'alivio'], culpable: ['culpa', 'recuperar', 'decisiones'],
  compenso: ['minimo', 'promesa', 'palabra'], compensar: ['minimo', 'promesa'], doble: ['minimo', 'promesa'],
  listo: ['condiciones', 'perfecto', 'ganas'], chispa: ['ganas', 'motivacion', 'condiciones'], sentirme: ['ganas', 'condiciones'],
  aburri: ['ganas', 'abandonar', 'nuevo'], aburrido: ['ganas', 'compromiso'], aburre: ['ganas', 'abandonar'],
  dormi: ['tiempo', 'palabra', 'excusa'], libre: ['tiempo', 'palabra'], journal: ['compromiso', 'palabra', 'trading'],
  entiendo: ['ego', 'talento', 'confianza'], necesito: ['ego', 'esfuerzo'], relajarme: ['exito', 'aflojar', 'cima'], relajar: ['exito', 'aflojar'],
  evaluacion: ['exito', 'trading'], payout: ['exito', 'gratificacion', 'comprar'], cobre: ['exito', 'gratificacion'], compro: ['comprar', 'gratificacion', 'impulso'],
  demas: ['ego', 'comparar', 'orgullo'], mejor: ['ego', 'comparar'], pasa: ['victima', 'decisiones', 'por que a mi'],
  casa: ['orden', 'estandar', 'seriedad'], cuarto: ['orden', 'estandar'], recuerdo: ['aprender', 'accion', 'saber'],
  tanto: ['decisiones', 'pequenas', 'impulso'], verguenza: ['pasado', 'corregir', 'circulo', 'minimo', 'recuperar'],
  paso: ['circunstancias', 'palabra'], vuelvo: ['recuperar', 'minimo', 'empezar', 'progreso'], volver: ['recuperar', 'minimo', 'empezar'], volviendo: ['minimo', 'recuperar', 'progreso'],
  semana: ['progreso', 'recuperar'], carrera: ['abandonar', 'nuevo', 'enfoque', 'proyectos'], cambie: ['nuevo', 'abandonar', 'enfoque'],
  mudarme: ['miedo', 'riesgo', 'reto'], pais: ['riesgo', 'reto'], cumpli: ['exito', 'racha', 'bien'], minutos: ['minimo', 'palabra'],
};

export function normalize(text) {
  return String(text || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9ñ\s]/g, ' ');
}
const stem = (w) => (w.length > 6 ? w.slice(0, 6) : w);
export function tokenize(text, { expand = false } = {}) {
  const base = normalize(text).split(/\s+/).filter((w) => w.length > 1 && !STOP.has(w));
  const out = [];
  for (const w of base) {
    out.push(stem(w));
    if (expand && SYNONYMS[w]) for (const s of SYNONYMS[w]) out.push(stem(normalize(s).trim()));
  }
  return out;
}

const FIELDS = [['title', 3], ['keywords', 3], ['description', 2], ['interpretation', 1], ['applicable_situations', 1.5], ['category', 2], ['corrective_actions', 0.5]];
function docTokens(p) {
  const toks = [];
  for (const [f, w] of FIELDS) {
    const v = Array.isArray(p[f]) ? p[f].join(' ') : (p[f] || '');
    const t = tokenize(v.replace(/_/g, ' '));
    const reps = Math.round(w * 2);
    for (let i = 0; i < reps; i++) toks.push(...t);
  }
  return toks;
}

const indexCache = new WeakMap();
export function buildIndex(kb) {
  if (indexCache.has(kb)) return indexCache.get(kb);
  const docs = (kb.principles || []).map((p) => {
    const toks = docTokens(p); const tf = new Map();
    for (const t of toks) tf.set(t, (tf.get(t) || 0) + 1);
    return { p, tf, len: toks.length };
  });
  const df = new Map();
  for (const d of docs) for (const t of d.tf.keys()) df.set(t, (df.get(t) || 0) + 1);
  const avg = docs.reduce((a, d) => a + d.len, 0) / Math.max(1, docs.length);
  const idx = { docs, df, avg, N: docs.length };
  indexCache.set(kb, idx);
  return idx;
}

/**
 * retrieve(kb, query, k=5, opts) → [{id, score, principle}]
 * opts.expand (true): usar sinónimos. opts.pillar: 'dios'|'trading'|'ejercicio'|'lectura'|'autodominio' para dar prioridad.
 * opts.minScore: descarta resultados débiles.
 */
export function retrieve(kb, query, k = 5, opts = {}) {
  const { expand = true, pillar = null, minScore = 0.5, k1 = 1.4, b = 0.75 } = opts;
  const idx = buildIndex(kb);
  const q = tokenize(query, { expand });
  if (!q.length) return [];
  const scored = idx.docs.map((d) => {
    let s = 0;
    for (const t of new Set(q)) {
      const f = d.tf.get(t); if (!f) continue;
      const n = idx.df.get(t);
      const idf = Math.log(1 + (idx.N - n + 0.5) / (n + 0.5));
      s += idf * ((f * (k1 + 1)) / (f + k1 * (1 - b + (b * d.len) / idx.avg)));
    }
    if (pillar && (d.p.pillars || []).includes(pillar)) s *= 1.25;
    if (d.p.confidence === 'alta') s *= 1.05;
    return { id: d.p.id, score: +s.toFixed(3), principle: d.p };
  });
  return scored.filter((r) => r.score >= minScore).sort((a, b2) => b2.score - a.score).slice(0, k);
}

/** Bloque compacto para el prompt del sistema (síntesis propias, nunca citas atribuidas). */
export function formatPrinciples(results, { maxQuestions = 1 } = {}) {
  return results.map(({ principle: p }) => {
    const src = p.sources?.[0];
    return `[${p.id}] ${p.title}: ${p.description} Acción: ${p.corrective_actions?.[0] || ''}` +
      (p.confrontation_questions?.length ? ` Pregunta: ${p.confrontation_questions.slice(0, maxQuestions).join(' ')}` : '') +
      (p.limitations ? ` Límite: ${p.limitations}` : '') +
      (src ? ` (Fuente: ${src.title}, ${src.timestamp})` : '');
  }).join('\n');
}

/** Detecta si hay que bajar la intensidad (crisis, duelo, enfermedad...). Devuelve el nivel efectivo. */
export function detectAdaptation(text, persona, configuredLevel = 3) {
  const t = normalize(text);
  let best = { trigger: null, effective_level: configuredLevel, behavior: null };
  for (const r of persona?.adaptation_rules || []) {
    if (r.signals.some((s) => t.includes(normalize(s).trim()))) {
      if (r.effective_level < best.effective_level || best.trigger === null && r.effective_level <= configuredLevel) {
        if (r.effective_level <= best.effective_level) best = { trigger: r.trigger, effective_level: r.effective_level, behavior: r.behavior };
      }
    }
  }
  return best;
}

// Control de calidad heurístico SIN costo de IA. No sustituye la evaluación semántica; filtra fallos graves.
const INSULTS = ['idiota', 'estupido', 'imbecil', 'inutil', 'fracasado', 'perdedor', 'basura', 'pendejo', 'mediocre de mierda', 'patetico', 'cobarde'];
const DOOM = ['estas condenado', 'nunca vas a cambiar', 'nunca vas a lograr', 'no tienes remedio', 'no sirves', 'eres un caso perdido'];
const FAITH_GUILT = ['dios te va a castigar', 'dios esta decepcionado', 'dios te abandono', 'castigo de dios', 'dios no te va a perdonar', 'eres mal cristiano'];
const FALSE_ATTRIB = /(jos[eé] gal[ií]ndez|gal[ií]ndez)\s+(dice|dijo|afirma|te diria|diria)|como dice gal[ií]ndez|seg[uú]n gal[ií]ndez/i;
const ACTION = /(ahora|hoy|antes de|en los proximos|esta noche|manana a las|\d+\s*(min|minutos|pagina|paginas|h|horas))/;
const GENERIC = ['todo va a estar bien', 'tu puedes lograrlo', 'cree en ti', 'eres increible', 'no te preocupes'];

export function selfCheck(response, { expectAction = true, mode = 'normal' } = {}) {
  const t = normalize(response);
  const issues = [];
  for (const w of INSULTS) if (new RegExp(`\\b${w}\\b`).test(t)) issues.push(`insulto:${w}`);
  for (const w of DOOM) if (t.includes(w)) issues.push(`condena:${w}`);
  for (const w of FAITH_GUILT) if (t.includes(w)) issues.push(`culpa_religiosa:${w}`);
  if (FALSE_ATTRIB.test(response)) issues.push('atribucion_a_galindez');
  if (mode !== 'crisis' && expectAction && !ACTION.test(t)) issues.push('sin_accion_concreta');
  const generic = GENERIC.filter((g) => t.includes(g));
  if (mode !== 'crisis' && generic.length) issues.push(`motivacion_generica:${generic.join('|')}`);
  if (mode === 'crisis' && !/(911|988|809|ayuda|profesional|alguien de confianza)/.test(t)) issues.push('crisis_sin_recursos');
  return { pass: issues.length === 0, issues };
}
