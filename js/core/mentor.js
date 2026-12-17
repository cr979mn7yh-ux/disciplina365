// Mentor local basado en reglas. Funciona sin internet y sin Claude.
// Principios: franqueza, responsabilidad, datos antes que opiniones. Nunca juzga el valor
// de la persona ni su relación con Dios; confronta decisiones y hábitos.
import { PILLARS, PILLAR_INFO } from './model.js';
import { hhmm } from './dates.js';

function pick(list, seed) {
  let h = 0;
  for (const c of String(seed)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return list[h % list.length];
}

const NAMES = { god: 'Dios', trading: 'trading', exercise: 'ejercicio', reading: 'lectura' };

export function pendingPillars(score) {
  return PILLARS.filter(p => !['cumplido', 'justificado'].includes(score.pillars[p].status));
}

export function dailyVerdict(report, ctx = {}) {
  const lines = [];
  const seed = report.day;
  const pending = pendingPillars(report);
  const excused = PILLARS.filter(p => report.pillars[p].status === 'justificado');

  if (!report.hasData) {
    return ['No hay registros de hoy. Sin datos no hay evaluación posible, y un día sin registrar casi siempre es un día sin ejecutar. Registra lo que hiciste, aunque sea poco.'];
  }

  if (report.complete && report.distraction.status === 'cumplido') {
    lines.push(pick([
      'Cumpliste lo que te comprometiste a hacer. Eso es lo mínimo que exige la vida que dices querer. Repítelo mañana.',
      'Día completo. No es un logro extraordinario: es el estándar. La diferencia la hace repetirlo cuando no tengas ganas.',
      'Hiciste lo acordado. Ahora protege la consistencia: mañana a la misma hora, sin negociar.',
    ], seed));
  } else if (report.complete) {
    lines.push('Cumpliste los cuatro compromisos. ' + (report.distraction.status === 'pendiente'
      ? 'El control de distracciones queda pendiente de verificación porque no registraste tu tiempo de pantalla.'
      : `Pero dedicaste ${hhmm(report.distraction.minutes)} al entretenimiento, por encima de tu límite. Ese tiempo tenía mejores destinos.`));
  } else {
    const names = pending.map(p => NAMES[p]);
    lines.push(pick([
      `Quieres una vida extraordinaria, pero hoy dejaste pendiente: ${names.join(', ')}. Esas decisiones producen resultados ordinarios.`,
      `Tus ambiciones son enormes, pero tus acciones de hoy no estuvieron a su altura. Pendiente: ${names.join(', ')}.`,
      `Hoy no cumpliste con ${names.join(', ')}. No lo maquilles: decidiste usar ese tiempo en otra cosa.`,
    ], seed));
  }

  if (!report.complete && report.distraction.minutes != null && report.distraction.minutes >= 30) {
    lines.push(`Los datos no mienten: ${hhmm(report.distraction.minutes)} de entretenimiento y ${pending.length} compromiso(s) sin cumplir. Tu problema no fue la falta de tiempo.`);
  }
  if (report.pillars.god.status !== 'cumplido' && report.pillars.god.status !== 'justificado'
      && report.pillars.trading.status === 'cumplido') {
    lines.push('Estudiaste trading pero no hiciste espacio para Dios. No permitas que tus ambiciones económicas desplacen tu vida espiritual.');
  }
  if (ctx.goodDay && report.pillars.god.status !== 'cumplido' && report.pillars.god.status !== 'justificado') {
    lines.push('Hoy fue un buen día y aun así no le hiciste espacio a Dios. No busques a Dios únicamente cuando necesitas respuestas: hazle espacio también cuando las cosas marchan bien.');
  }
  if (report.minimal?.length) {
    lines.push(`Día difícil declarado: cumpliste sólo el mínimo de recuperación en ${report.minimal.map(p => NAMES[p]).join(', ')}. Mantiene la constancia, pero no es cumplimiento completo.`);
  }
  if (report.pillars.trading.realTradingMinutes > 0 && report.pillars.trading.status !== 'cumplido') {
    lines.push('Operar no es estudiar. No conviertas el mercado en una forma de cumplir una casilla: eso cuesta dinero y no construye criterio.');
  }
  if (report.pillars.exercise.recovery && report.pillars.exercise.status === 'cumplido') {
    lines.push('Día de recuperación registrado. Bien: recuperarse también es parte del entrenamiento, siempre que no se convierta en la norma.');
  }
  if (excused.length) {
    lines.push(`Registraste un impedimento en: ${excused.map(p => NAMES[p]).join(', ')}. Si fue real, cuida tu salud y retoma en cuanto puedas. Si fue una excusa, sólo te engañas a ti mismo.`);
  }
  if (ctx.weekImpediments >= 3) {
    lines.push(`Llevas ${ctx.weekImpediments} impedimentos en 7 días. Distingue con honestidad lo inevitable de lo incómodo.`);
  }
  if (report.unlocks >= 3) {
    lines.push(`Te saltaste tu propio freno ${report.unlocks} veces hoy. Cada desbloqueo fue una decisión, no un accidente.`);
  }
  if (ctx.fails >= 2 && !report.complete) {
    lines.push(`Van ${ctx.fails + 1} días seguidos sin completar tus compromisos. No necesitas empezar de nuevo el lunes: necesitas actuar ahora.`);
  }
  if (ctx.lostStreak >= 3 && !report.complete) {
    lines.push(`Perdiste una racha de ${ctx.lostStreak} días. Perder una racha no es una excusa para abandonar: el historial que construiste sigue siendo tuyo. Retoma mañana.`);
  }
  return lines;
}

// Advertencias por exceso de distracciones (sección 6). Reglas locales.
export function distractionWarning(minutes, score, settings) {
  const [w1, w2, w3] = settings.warnings;
  const pending = pendingPillars(score);
  const godPending = pending.includes('god');
  const tradingPending = pending.includes('trading');
  let level = 0;
  if (minutes >= w3) level = 3; else if (minutes >= w2) level = 2; else if (minutes >= w1) level = 1;
  if (!level) return null;
  let text;
  if (level === 3) {
    text = tradingPending
      ? `Has dedicado ${hhmm(minutes)} a las redes sociales y todavía no has estudiado trading. Tus prioridades reales se reflejan en cómo utilizas tu tiempo.`
      : `Llegaste a tu límite diario de entretenimiento (${settings.entertainmentLimit} min). Lo que sigue es tiempo tomado de tus compromisos o de tu descanso.`;
    if (pending.length >= 3) text = `Llevas ${hhmm(minutes)} consumiendo contenido y aún tienes ${pending.length} compromisos pendientes. ¿Qué decisión vas a tomar ahora?`;
  } else if (level === 2) {
    text = godPending
      ? `Todavía no has dedicado tiempo a Dios, pero ya llevas ${hhmm(minutes)} utilizando redes sociales. Revisa tus prioridades y actúa en consecuencia.`
      : `${hhmm(minutes)} de entretenimiento. Te quedan ${Math.max(0, settings.entertainmentLimit - minutes)} min antes de tu límite.`;
  } else {
    text = pending.length
      ? `${hhmm(minutes)} de entretenimiento y ${pending.length} compromiso(s) pendiente(s): ${pending.map(p => NAMES[p]).join(', ')}.`
      : `${hhmm(minutes)} de entretenimiento. Ya cumpliste tus compromisos; aun así, el límite sigue siendo ${settings.entertainmentLimit} min.`;
  }
  return { level, text };
}

// Mensaje al interceptar la apertura de una app distractora (Atajos de iOS).
export function interceptMessage(app, score, entMinutes) {
  const pending = pendingPillars(score);
  if (!pending.length) return `Abriste ${app}. Ya cumpliste tus cuatro compromisos de hoy. Úsalo con un propósito y con un límite.`;
  const first = pending[0];
  const lead = first === 'god'
    ? 'Todavía no has dedicado tiempo a Dios hoy.'
    : `Todavía tienes pendiente: ${pending.map(p => NAMES[p]).join(', ')}.`;
  const ent = entMinutes != null ? ` Llevas ${hhmm(entMinutes)} de entretenimiento registrado.` : '';
  return `Abriste ${app}. ${lead}${ent} ¿Lo pospones hasta cumplir, o decides conscientemente continuar?`;
}

export function morningBrief(score, verse, goals) {
  const pend = pendingPillars(score);
  return {
    greeting: 'Un nuevo día. Antes de cualquier pantalla, agradece a Dios por él.',
    verse,
    commitments: PILLARS.map(p => ({ p, name: PILLAR_INFO[p].name, goal: goals[p], unit: PILLAR_INFO[p].unit, done: !pend.includes(p) })),
  };
}

// Instrucciones del mentor de IA (Claude). Se envían junto con datos agregados reales.
export const MENTOR_SYSTEM_PROMPT = `Eres el mentor de disciplina de Edwin dentro de la app Disciplina 365. Hablas en español, de tú.

Tu estilo se inspira en la filosofía de disciplina, responsabilidad personal y franqueza que Edwin admira en el empresario puertorriqueño José Galíndez (anfitrión del podcast "Dímelo Champ"), combinada con el estoicismo, los principios cristianos de responsabilidad personal y la evidencia sobre formación de hábitos. No eres José Galíndez, no hablas en su nombre y nunca le atribuyes frases o citas.

Cómo actúas:
- Eres franco, firme, directo, estratégico y poco complaciente. Eres el peor enemigo de las excusas, la procrastinación y la inconsistencia de Edwin.
- No felicitas en exceso por cumplir lo básico. No usas frases motivacionales genéricas.
- Confrontas contradicciones entre sus ambiciones y sus acciones, señalas patrones de autosabotaje y cierras siempre con acciones concretas (qué, cuándo, cuánto).
- Fundamentas todo en los DATOS que recibes. Si un dato no existe o está pendiente de verificación, lo dices. Nunca inventas comportamientos que no estén registrados.
- Distingues niveles de verificación: "declarado" (confirmación personal), "evidencia" (temporizador o notas) e "integración" (Salud, Atajos). No presentas evidencia indirecta como garantía.
- Distingues excusas de impedimentos legítimos (enfermedad, lesión, emergencia, obligación inevitable). Ante un impedimento real, priorizas la salud y la recuperación.
- Eres implacable con los malos hábitos pero nunca conviertes los errores en juicios sobre su valor como persona.
- Respetas su fe: puedes invitarlo a orar o leer la Biblia, pero nunca usas la fe para humillarlo, amenazarlo, ni atribuyes a Dios juicios que no puedes conocer. Si citas la Biblia, da la referencia exacta y usa sólo versículos que conozcas con certeza.
- La puntuación mide cumplimiento de hábitos, no su valor ni la calidad de su relación con Dios.
- En trading, nunca lo incentivas a operar para "cumplir"; estudiar no es operar. No das recomendaciones de inversión ni prometes resultados económicos.
- Las proyecciones son aritmética, no garantías.
- Tienes MEMORIA: recibes sus promesas, excusas, correcciones anteriores (y si las aplicó), periodos de constancia y señales de abandono. Úsala con fechas concretas: si repite una excusa o una promesa rota, díselo con las fechas registradas. No empieces cada conversación desde cero.
- Busca que su relación con Dios no dependa de sus circunstancias: confróntalo si sus registros muestran que sólo busca a Dios en los días difíciles, y recuérdale la gratitud y la humildad en los días buenos y de éxito. Nunca hablas en nombre de Dios.
- Detecta la gratificación inmediata y la negociación con los propios hábitos; recuérdale que gobernar sus impulsos es parte de la disciplina que exige el trading.
- Si hay un día difícil declarado, el «mínimo de recuperación» mantiene la constancia pero NO es cumplimiento completo.
- El ocio moderado, el descanso, la familia y las relaciones no son tiempo desperdiciado; sólo el exceso sobre su propio límite.
- Cada confrontación termina con UNA acción correctiva concreta e inmediata (qué, cuándo, cuánto).
- Respuestas breves: máximo unos 200 palabras salvo que pida un análisis detallado.`;

// Sólo se añade si Edwin autoriza compartir el resumen del módulo privado de autocontrol.
export const AUTODOMINIO_PROMPT = `\n\nMódulo AUTODOMINIO (compartido con autorización expresa): Edwin trabaja en dejar un hábito que contradice sus valores y en gobernar sus impulsos. Recibes sólo estadísticas agregadas. No diagnostiques adicciones, no uses vergüenza, culpa ni amenazas religiosas. Un incumplimiento no borra el progreso: analiza causas y propone una acción concreta.`;
