// Recuperación híbrida de principios (auditoría externa, requisito 4).
// Capas sobre el BM25 del hilo de investigación (retrieve.js, sin modificar):
// 1. Clasificación por situación/comportamiento: patrones de conductas cotidianas (no frases exactas)
//    que indican categorías de principios.
// 2. Reformulación de la consulta: se añaden las palabras clave de esas categorías.
// 3. Fusión de rankings (RRF) entre la consulta original, la reformulada y la recuperación por
//    categoría, y desempate por coincidencia de categoría.
// Se mide con tests/data/retrieval_dev.json (ajuste). retrieval_test.json quedó contaminado (los patrones
// se escribieron viéndolo; se quitaron las frases que venían de él) y la medida independiente es
// retrieval_blind.json, escrito por otra sesión sin ver este archivo.
import { normalize } from './retrieve.js';
import { retrieve as bm25 } from './personality.js';

export const RERANK_VERSION = '1.0.0';

// Cada situación: patrón (sobre texto normalizado, sin tildes) → categorías de principios y términos.
export const SITUATIONS = [
  { id: 'pantalla', re: /\b(cel(ular)?|telefono|redes|instagram|tiktok|reels?|youtube|scroll\w*|pantalla|videos?|netflix|series?)\b/, cats: ['gratificacion', 'enfoque', 'rutina'], terms: 'gratificacion inmediata distraccion enfoque' },
  { id: 'sin-ganas', re: /\b(ganas|motivad\w*|motivacion|animo|flojera|pereza|desgano|mala gana)\b/, cats: ['disciplina', 'motivacion'], terms: 'disciplina sin ganas motivacion' },
  { id: 'sin-tiempo', re: /\b(no (me )?(da|alcanza|dio|tengo) (el )?tiempo|sin tiempo|imposible sacar|ocupad\w*|agenda llena)\b/, cats: ['tiempo', 'disciplina', 'productividad'], terms: 'no tengo tiempo prioridades minimo' },
  { id: 'promesa-rota', re: /\b(promet\w*|jur\w*|dije que|iba a|quede en|mi palabra)\b/, cats: ['palabra', 'accion_vs_palabras', 'compromiso'], terms: 'palabra promesa cumplir coherencia' },
  { id: 'aplazar', re: /\b(mañana (si|empiezo|arranco)|el lunes|despues|luego|pospon\w*|postergo|aplaz\w*|dejo para|año nuevo)\b/, cats: ['procrastinacion', 'resoluciones', 'excusas'], terms: 'posponer procrastinacion habito empezar hoy' },
  { id: 'perdida-trading', re: /\b(perd[ií]\w*|liquid\w*|stop|operacion|operar|oper[eé]|cuenta real|apalanc\w*|recuperar)\b/, cats: ['trading', 'riesgo', 'emociones', 'conocimiento'], terms: 'trading riesgo calculado emociones proceso' },
  { id: 'impulso', re: /\b(rabia|molest\w*|impuls\w*|ansiedad|como loco|venganza|ganas de (comprar|gastar)|gastar)\b/, cats: ['emociones', 'autocontrol', 'gratificacion'], terms: 'emocion impulso esperar 24 horas autocontrol' },
  { id: 'identidad-fija', re: /\b(yo soy asi|naci|siempre he sido|es mi forma|no es mi culpa|asi soy)\b/, cats: ['identidad', 'responsabilidad', 'disciplina'], terms: 'yo soy asi excusa habitos decision' },
  { id: 'victima', re: /\b(si (mi|me) \w+ (hubiera|hubiese)|por culpa de|no tuve|suerte|apoyo|apoyado)\b/, cats: ['responsabilidad'], terms: 'victima responsabilidad circunstancias decisiones' },
  { id: 'dispersion', re: /\b(cambio de \w+|varios proyectos|a la vez|no termino|dejo a medias|a medias|cada semana cambio)\b/, cats: ['consistencia', 'enfoque', 'seriedad'], terms: 'una cosa a la vez constancia terminar' },
  { id: 'exito', re: /\b(cumpli todo|racha|me fue bien|ya lo tengo|dominado|gane|logre)\b/, cats: ['exito', 'ego', 'disciplina'], terms: 'exito humildad no aflojar' },
  { id: 'plan-eterno', re: /\b(todo listo|prepar\w*|pulir|organizando|investigando|todavia no)\b/, cats: ['perfeccionismo', 'planificacion', 'excusas'], terms: 'perfeccionismo ejecutar plan accion' },
  { id: 'mañana-perdida', re: /\b(me desperte tarde|me quede dormido|lo primero que hago|al despertar|temprano)\b/, cats: ['rutina'], terms: 'mañana rutina primera victoria' },
  { id: 'miedo', re: /\b(miedo|paraliz\w*|terror|me da cosa|inseguro)\b/, cats: ['miedo', 'confianza', 'riesgo'], terms: 'miedo actuar confianza retos' },
  { id: 'agotamiento', re: /\b(fiebre|enferm\w*|reventado|agotad\w*|no he dormido|duele|lesion\w*|cansad\w*)\b/, cats: ['descanso'], terms: 'descanso recuperar salud' },
  { id: 'publico', re: /\b(publique|puse en (instagram|redes)|todo el mundo sabe|anuncie)\b/, cats: ['compromiso_publico', 'accion_vs_palabras'], terms: 'publico objetivo accion' },
  { id: 'trampa', re: /\b(trampa|marco como hecho|mentir\w*|aunque no lo haya)\b/, cats: ['integridad', 'palabra'], terms: 'integridad proceso nadie te ve' },
  { id: 'fe', re: /\b(dios|biblia|orar|oracion|iglesia|devocional|fe)\b/, cats: ['espiritualidad'], terms: 'fe accion constancia dios' },
  { id: 'perdon', re: /\b(perdon\w*|rencor|resentimiento)\b/, cats: ['espiritualidad', 'soltar'], terms: 'perdon libera' },
  { id: 'ocupado', re: /\b(todo el dia (respondiendo|ocupado)|correos)\b/, cats: ['productividad', 'enfoque'], terms: 'ocupado no es productivo prioridad' },
  { id: 'lectura', re: /\b(leer|libro|lectura|pagina)\b/, cats: ['lectura', 'constancia'], terms: 'leer aprender' },
  { id: 'entorno', re: /\b(panas|amigos|junte|juntas|beber|salir|se burlan)\b/, cats: ['entorno'], terms: 'rodearte entorno corregir' },
  { id: 'rendirse', re: /\b(no sirvo|me rindo|lo dejo|no es para mi|fall[eé] otra vez|fracas\w*)\b/, cats: ['fracaso', 'perseverancia', 'perspectiva'], terms: 'fracaso bache perseverar' },
  { id: 'atajo', re: /\b(rapid\w*|este mismo año|sin pasar|facil|vivir del trading|sin esfuerzo)\b/, cats: ['sacrificio', 'gratificacion', 'fracaso'], terms: 'sacrificio resultados años' },
  { id: 'minimo', re: /\b(solo (pude|hice)|media pagina|minimo)\b/, cats: ['disciplina', 'constancia'], terms: 'minimo meta diaria estandar' },
  { id: 'saber-no-hacer', re: /\b(ya vi todos|pague el gimnasio|no practico)\b/, cats: ['accion', 'accion_vs_palabras', 'sacrificio'], terms: 'saber no actuar accion' },
  { id: 'condicional', re: /\b(si puedo|intentare|tratare|a ver si|si me da)\b/, cats: ['compromiso', 'palabra'], terms: 'tengo no puedo compromiso' },
  { id: 'talento', re: /\b(talento|don|mas facilidad|nacio para)\b/, cats: ['talento'], terms: 'talento disciplina esfuerzo' },
  { id: 'estandar', re: /\b(desgano|a medias|mediocre|de mala gana)\b/, cats: ['seriedad', 'disciplina'], terms: 'como haces una cosa haces todas' },
  { id: 'progreso', re: /\b(mismo lugar|no avanzo|compar\w*)\b/, cats: ['perspectiva', 'responsabilidad'], terms: 'mide desde donde empezaste' },
  { id: 'monje', re: /\b(\d+ dias sin|un mes sin|desconectar\w*|retiro)\b/, cats: ['autodominio', 'enfoque'], terms: 'modo monje periodo innegociables' },
  { id: 'evento', re: /\b(examen|competencia|cuando tengo|solo me (pongo|esfuerzo))\b/, cats: ['disciplina', 'seriedad'], terms: 'estilo de vida no evento' },
  { id: 'soltar', re: /\b(me quita mas|drenad\w*|relacion toxica|dejar ir)\b/, cats: ['soltar'], terms: 'soltar dejar ir' },
  { id: 'queja', re: /\b(quej\w*|gracias|agradec\w*)\b/, cats: ['gratitud'], terms: 'gratitud empezar el dia' },
  { id: 'sentido-exito', re: /\b(quiero tener exito|de verdad quiero)\b/, cats: ['exito'], terms: 'exito deber' },
  { id: 'verdad', re: /\b(la verdad|endulc\w*|sin rodeos)\b/, cats: ['franqueza'], terms: 'verdad franqueza' },
];

export function situationsOf(text) {
  const t = normalize(text);
  return SITUATIONS.filter(s => s.re.test(t));
}

const catOf = p => p?.category || p?.raw?.category || '';
const rrf = (lists, k = 60) => {
  const score = new Map();
  for (const { list, w } of lists) list.forEach((p, i) => score.set(p.id, (score.get(p.id) || 0) + w / (k + i + 1)));
  return score;
};

export function retrieveV2(kb, query, k = 5, opts = {}) {
  if (!kb?.length || !String(query || '').trim()) return [];
  const sits = situationsOf(query);
  const cats = new Map();
  sits.forEach(s => s.cats.forEach((c, i) => cats.set(c, (cats.get(c) || 0) + (i === 0 ? 1 : 0.6))));
  const original = bm25(kb, query, 15, { ...opts, minScore: 0.3 });
  const reform = sits.length ? bm25(kb, `${query} ${sits.map(s => s.terms).join(' ')}`, 15, { ...opts, minScore: 0.3 }) : [];
  const byCat = [...kb].filter(p => cats.has(catOf(p))).sort((a, b) => (cats.get(catOf(b)) - cats.get(catOf(a))) || (a.id < b.id ? -1 : 1));
  const fused = rrf([{ list: original, w: 1 }, { list: reform, w: 1 }, { list: byCat, w: 0.8 }]);
  const byId = new Map(kb.map(p => [p.id, p]));
  return [...fused.entries()]
    .map(([id, s]) => [id, s + (cats.get(catOf(byId.get(id))) || 0) * 0.004])
    .sort((a, b) => b[1] - a[1]).slice(0, k).map(([id]) => byId.get(id)).filter(Boolean);
}
