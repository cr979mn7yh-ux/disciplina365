// Motor de responsabilidad: memoria del mentor, detección de patrones e intervenciones.
// Regla de oro: cada intervención se apoya en registros concretos (fechas y cifras). Si no hay datos, no hay intervención.
import { PILLARS, PILLAR_INFO, EXCUSE_KINDS, contribution } from './model.js';
import { scoreDay } from './scoring.js';
import { addDays, lastNDays, hourOf, hhmm, humanDay } from './dates.js';
import { streaks, consecutiveFailures, firstDay } from './streaks.js';

const NAME = { god: 'Dios', trading: 'trading', exercise: 'ejercicio', reading: 'lectura' };
const short = d => { const [, m, dd] = d.split('-'); return `${Number(dd)}/${Number(m)}`; };
const listDates = ds => ds.map(short).join(', ');

// ---------- Memoria: promesas ----------
// Una promesa ligada a compromisos se evalúa sola con los datos del día prometido.
export function evaluatePromises(db, todayKey) {
  const changed = [];
  for (const p of db.promises || []) {
    if (p.deleted || p.status !== 'pendiente' || p.dueDay >= todayKey) continue;
    if (p.pillars?.length) {
      const s = scoreDay(db, p.dueDay);
      const ok = p.pillars.every(x => ['cumplido', 'justificado'].includes(s.pillars[x].status));
      p.status = ok ? 'cumplida' : 'incumplida';
      p.evaluatedBy = 'datos';
    } else if (p.dueDay < addDays(todayKey, -3)) {
      p.status = 'sin_revisar';
    } else continue;
    p.resolvedAt = new Date().toISOString(); p.updatedAt = p.resolvedAt;
    changed.push(p);
  }
  return changed;
}

export function promiseStats(db, todayKey, days = 30) {
  const from = addDays(todayKey, -days);
  const ps = (db.promises || []).filter(p => !p.deleted && p.dueDay >= from && p.dueDay < todayKey);
  return {
    total: ps.length,
    kept: ps.filter(p => p.status === 'cumplida').length,
    broken: ps.filter(p => p.status === 'incumplida'),
    unreviewed: ps.filter(p => p.status === 'sin_revisar').length,
  };
}

// ---------- Memoria: excusas ----------
export function excusePatterns(db, todayKey, days = 21) {
  const from = addDays(todayKey, -days);
  const by = {};
  for (const e of db.excuses || []) {
    if (e.deleted || e.day < from || e.day > todayKey) continue;
    (by[e.kind] ||= []).push(e);
  }
  return Object.entries(by).map(([kind, list]) => ({
    kind, label: EXCUSE_KINDS[kind] || kind, count: list.length,
    dates: [...new Set(list.map(e => e.day))].sort(), pillars: [...new Set(list.map(e => e.pillar))],
  })).sort((a, b) => b.count - a.count);
}

// ---------- Resultado de correcciones anteriores ----------
export function evaluateInterventions(db, todayKey) {
  const changed = [];
  for (const iv of db.interventions || []) {
    if (iv.outcome || !iv.followUpDay || iv.followUpDay >= todayKey) continue;
    if (iv.pillar) {
      const st = scoreDay(db, iv.followUpDay).pillars[iv.pillar].status;
      iv.outcome = ['cumplido', 'justificado'].includes(st) ? 'aplicada' : 'no_aplicada';
    } else {
      iv.outcome = scoreDay(db, iv.followUpDay).consistent ? 'aplicada' : 'no_aplicada';
    }
    iv.updatedAt = new Date().toISOString();
    changed.push(iv);
  }
  return changed;
}

// ---------- Señales de abandono ----------
function weekAvg(db, endKey) {
  const ss = lastNDays(endKey, 7).map(k => scoreDay(db, k));
  const tracked = ss.filter(s => s.hasData);
  return { avg: Math.round(ss.reduce((a, s) => a + s.score, 0) / 7), tracked: tracked.length, consistent: ss.filter(s => s.consistent).length };
}
const sumPillar = (db, days, p) => db.activities.filter(a => !a.deleted && a.pillar === p && days.includes(a.day)).reduce((s, a) => s + contribution(a), 0);
function entertainment(db, days) {
  let total = 0, known = 0;
  for (const k of days) { const m = scoreDay(db, k).distraction.minutes; if (m != null) { total += m; known++; } }
  return { total, known, avg: known ? total / known : null };
}

export function abandonmentSignals(db, todayKey) {
  const start = firstDay(db);
  const signals = [];
  if (!start || start > addDays(todayKey, -13)) return { signals, alert: false, insufficient: true };
  const w0 = weekAvg(db, addDays(todayKey, -1));
  const w1 = weekAvg(db, addDays(todayKey, -8));
  const w2 = weekAvg(db, addDays(todayKey, -15));
  if (w0.avg < w1.avg - 5 && w1.avg <= w2.avg) signals.push({ id: 'declive', text: `Tu cumplimiento baja de forma sostenida: ${w2.avg} → ${w1.avg} → ${w0.avg} de promedio semanal.` });
  const d0 = lastNDays(addDays(todayKey, -1), 7), d1 = lastNDays(addDays(todayKey, -8), 7);
  const t0 = sumPillar(db, d0, 'trading'), t1 = sumPillar(db, d1, 'trading');
  if (t1 > 0 && t0 < t1 * 0.7) signals.push({ id: 'estudio', text: `Tu estudio de trading cayó de ${hhmm(t1)} a ${hhmm(t0)} en una semana.` });
  const e0 = entertainment(db, d0), e1 = entertainment(db, d1);
  if (e0.avg != null && e1.avg != null && e0.avg > e1.avg * 1.3 && e0.avg - e1.avg >= 10) signals.push({ id: 'pantalla', text: `Tu entretenimiento diario subió de ${Math.round(e1.avg)} a ${Math.round(e0.avg)} min de promedio.` });
  const used0 = d0.filter(k => scoreDay(db, k).hasData).length, used1 = d1.filter(k => scoreDay(db, k).hasData).length;
  if (used0 < used1 && used0 <= 4) signals.push({ id: 'uso', text: `Registraste datos ${used0} de los últimos 7 días (la semana anterior, ${used1}). Dejar de registrar suele ser el primer paso para abandonar.` });
  const fails = consecutiveFailures(db, addDays(todayKey, -1));
  if (fails >= 2) signals.push({ id: 'consecutivos', text: `${fails} días consecutivos sin completar tus compromisos.` });
  const ex = excusePatterns(db, todayKey, 21).filter(x => x.count >= 3);
  if (ex.length) signals.push({ id: 'excusas', text: `Excusa repetida: «${ex[0].label}» ${ex[0].count} veces (${listDates(ex[0].dates)}).` });
  const lowered = goalDecreases(db, todayKey, 30);
  if (lowered.length >= 2) signals.push({ id: 'objetivos', text: `Bajaste tus objetivos ${lowered.length} veces en 30 días.` });
  return { signals, alert: signals.length >= 3, insufficient: false, weeks: [w2, w1, w0] };
}

export function goalDecreases(db, todayKey, days) {
  const from = addDays(todayKey, -days);
  return (db.goalHistory || []).filter(g => g.at.slice(0, 10) >= from && (
    (g.field.startsWith('goals.') && Number(g.to) < Number(g.from)) ||
    (g.field === 'entertainmentLimit' && Number(g.to) > Number(g.from))));
}

// Nivel de protocolo considerando semana y mes además de días seguidos.
export function recoveryLevel(db, todayKey) {
  const fails = consecutiveFailures(db, addDays(todayKey, -1));
  const start = firstDay(db);
  const w = weekAvg(db, addDays(todayKey, -1));
  let level = fails >= 3 ? 3 : fails;
  if (start && start <= addDays(todayKey, -7) && (fails >= 7 || w.consistent <= 3)) level = 7;
  if (start && start <= addDays(todayKey, -60)) {
    const cur = lastNDays(addDays(todayKey, -1), 30).map(k => scoreDay(db, k));
    const prev = lastNDays(addDays(todayKey, -31), 30).map(k => scoreDay(db, k));
    const a = cur.reduce((s, x) => s + x.score, 0) / 30, b = prev.reduce((s, x) => s + x.score, 0) / 30;
    if (b - a >= 15 || (a < 40 && b >= 40)) level = 30;
  }
  return { level, fails, weekConsistent: w.consistent };
}

// ---------- Detectores de intervenciones ----------
// Cada intervención: comportamiento, evidencia, compromiso, consecuencia y acción inmediata.
export function detectInterventions(db, todayKey, nowHour = 12) {
  const out = [];
  const s = scoreDay(db, todayKey);
  const pending = PILLARS.filter(p => !['cumplido', 'justificado'].includes(s.pillars[p].status));
  const opensToday = (db.appOpens || []).filter(o => o.day === todayKey);
  const push = iv => out.push({ day: todayKey, ...iv });

  // 1. Usar redes sociales con compromisos pendientes
  const cont = opensToday.filter(o => o.decision === 'continuar' || o.decision === 'pendiente');
  if (cont.length && pending.length) {
    push({
      key: 'redes-pendientes', severity: 3, pillar: pending[0],
      behavior: 'Abriste apps de entretenimiento con compromisos pendientes.',
      evidence: cont.slice(0, 5).map(o => `${o.app} a las ${String(hourOf(o.at, db.settings.tz)).padStart(2, '0')}:${new Date(o.at).toISOString().slice(14, 16)} (${o.decision === 'continuar' ? 'desbloqueaste' : 'sin decidir'})`),
      commitment: `Pendiente: ${pending.map(p => NAME[p]).join(', ')}.`,
      consequence: 'Cada apertura así entrena a tu cerebro a elegir el estímulo inmediato antes que tus compromisos.',
      action: `Cierra la app y completa ${PILLAR_INFO[pending[0]].name.toLowerCase()} ahora: ${fmtGoal(s.pillars[pending[0]])}.`,
    });
  }

  // 2. Más entretenimiento que estudio (semana)
  const week = lastNDays(todayKey, 7);
  const ent = entertainment(db, week);
  const study = sumPillar(db, week, 'trading');
  if (ent.known >= 3 && ent.total > study && ent.total >= 120) {
    push({
      key: 'entretenimiento-vs-estudio', severity: 2, pillar: 'trading',
      behavior: 'Dedicaste más tiempo al entretenimiento que al estudio de trading.',
      evidence: [`Últimos 7 días: ${hhmm(ent.total)} de entretenimiento (${ent.known} días con datos) frente a ${hhmm(study)} de estudio de trading.`],
      commitment: `Estudiar trading ${db.settings.goals.trading} min diarios.`,
      consequence: 'No puedes decir que tu prioridad es ser trader profesional mientras tus decisiones muestran otra cosa.',
      action: `Hoy, antes de cualquier entretenimiento, completa ${db.settings.goals.trading} min de estudio con el temporizador.`,
    });
  }

  // 3. Dejar las obligaciones para última hora
  const lateDays = lastNDays(addDays(todayKey, -1), 7).filter(k => {
    const acts = db.activities.filter(a => !a.deleted && a.day === k && a.at);
    return acts.length >= 2 && acts.filter(a => hourOf(a.at, db.settings.tz) >= 21).length >= Math.ceil(acts.length / 2);
  });
  if (lateDays.length >= 3) {
    push({
      key: 'ultima-hora', severity: 2, pillar: null,
      behavior: 'Estás dejando tus compromisos para última hora.',
      evidence: [`En ${lateDays.length} de los últimos 7 días registraste la mayoría de tus actividades después de las 9:00 p. m. (${listDates(lateDays)}).`],
      commitment: 'Cumplir tus compromisos en los bloques planificados.',
      consequence: 'Lo que dejas para la noche compite con tu cansancio y con tu sueño, y suele perderse.',
      action: 'Abre el planificador y completa el primer compromiso pendiente en el próximo bloque libre, no esta noche.',
    });
  }

  // 4. Varios días incumpliendo el mismo hábito (una sola intervención aunque sean varios)
  const runs = [];
  for (const p of PILLARS) {
    const run = [];
    for (let k = addDays(todayKey, -1); run.length < 30; k = addDays(k, -1)) {
      const st = scoreDay(db, k);
      if (!st.hasData && run.length === 0) break;
      if (['incumplido', 'parcial'].includes(st.pillars[p].status)) run.push(k); else break;
    }
    if (run.length >= 3) runs.push({ p, run: run.reverse() });
  }
  if (runs.length) {
    runs.sort((a, b) => b.run.length - a.run.length);
    const main = runs[0].p;
    push({
      key: `habito-${main}`, severity: 3, pillar: main,
      behavior: runs.length === 1 ? `Llevas ${runs[0].run.length} días seguidos sin cumplir ${NAME[main]}.` : `Llevas varios días seguidos sin cumplir: ${runs.map(r => NAME[r.p]).join(', ')}.`,
      evidence: runs.map(r => `${PILLAR_INFO[r.p].name}: ${r.run.length} días (${listDates(r.run)}).`),
      commitment: `${PILLAR_INFO[main].name}: ${fmtGoal(s.pillars[main])} diarios.`,
      consequence: 'Tres días sin un hábito es el inicio de dejarlo. No esperes a sentir ganas.',
      action: `Hoy, a la primera hora libre, haz al menos ${fmtGoal(s.pillars[main])} de ${NAME[main]}. Ponlo en el planificador ahora.`,
    });
  }

  // 5. Reducción constante de objetivos
  const lowered = goalDecreases(db, todayKey, 30);
  if (lowered.length >= 2) {
    push({
      key: 'bajar-objetivos', severity: 2, pillar: null,
      behavior: 'Estás reduciendo tus objetivos de forma repetida.',
      evidence: lowered.map(g => `${g.at.slice(0, 10)}: ${g.field} ${g.from} → ${g.to}${g.reason ? ` («${g.reason}»)` : ' (sin motivo)'}`),
      commitment: 'Ajustar objetivos sólo de forma consciente y planificada.',
      consequence: 'Si cada vez que cuesta bajas la meta, el objetivo deja de exigirte y deja de transformarte.',
      action: 'No cambies más objetivos este mes. Cumple el actual durante 14 días antes de reevaluarlo.',
    });
  }

  // 6. Ignorar notificaciones (sólo las que la app puede medir)
  const nl = (db.notifLog || []).filter(n => n.day >= addDays(todayKey, -7));
  const shown = nl.filter(n => n.kind === 'mostrada'), opened = new Set(nl.filter(n => n.kind === 'abierta').map(n => n.tag + n.day));
  const ignored = shown.filter(n => !opened.has(n.tag + n.day));
  if (shown.length >= 5 && ignored.length / shown.length >= 0.8) {
    push({
      key: 'ignora-avisos', severity: 1, pillar: null,
      behavior: 'Estás ignorando los recordatorios de la app.',
      evidence: [`${ignored.length} de ${shown.length} recordatorios de los últimos 7 días no se abrieron.`],
      commitment: 'Responder a tus propios recordatorios.',
      consequence: 'Un recordatorio ignorado se convierte en ruido. Si no te sirven, cámbialos; no los ignores.',
      action: 'Revisa en Ajustes qué recordatorios te ayudan y desactiva los que no. Luego cumple el siguiente que recibas.',
    });
  }

  // 7. Desactivar mecanismos antidistracción
  const unlocks = (db.appOpens || []).filter(o => o.day >= addDays(todayKey, -6) && o.decision === 'continuar');
  const exits = (db.focusExits || []).filter(f => f.day >= addDays(todayKey, -6));
  const strictOff = (db.strictLog || []).filter(l => l.day >= addDays(todayKey, -6) && l.action === 'desactivar');
  if (unlocks.length >= 6 || exits.length >= 3 || strictOff.length >= 2) {
    const ev = [];
    if (unlocks.length) ev.push(`${unlocks.length} desbloqueos voluntarios en 7 días.`);
    if (exits.length) ev.push(`${exits.length} sesiones de concentración abandonadas: ${exits.slice(0, 3).map(e => `«${e.reason}»`).join(', ')}.`);
    if (strictOff.length) ev.push(`Desactivaste el Modo Disciplina Estricta ${strictOff.length} veces.`);
    push({
      key: 'desactiva-frenos', severity: 2, pillar: null,
      behavior: 'Estás desactivando voluntariamente tus propios mecanismos antidistracción.',
      evidence: ev,
      commitment: 'Respetar los límites que tú mismo configuraste.',
      consequence: 'Un freno que quitas cada vez que molesta no es un freno, es una formalidad.',
      action: 'Durante las próximas 48 horas no uses «Continuar de todas formas». Si de verdad lo necesitas, escribe el motivo completo.',
    });
  }

  // 8. Pérdida de consistencia después de una buena racha
  const st = streaks(db, todayKey);
  const brokenRun = lastRunBefore(db, todayKey);
  if (brokenRun && brokenRun.length >= 5 && brokenRun.endedDaysAgo <= 7 && st.constancia.current === 0) {
    push({
      key: 'post-racha', severity: 3, pillar: null,
      behavior: 'Estás perdiendo consistencia después de una buena racha.',
      evidence: [`Tuviste ${brokenRun.length} días seguidos de constancia (hasta el ${short(brokenRun.end)}). Desde entonces, ${brokenRun.endedDaysAgo} día(s) sin completar.`],
      commitment: 'Mantener la constancia cuando desaparece el entusiasmo inicial.',
      consequence: 'Este es exactamente el momento en que sueles abandonar lo que empiezas.',
      action: 'Hoy cumple al menos el mínimo de los cuatro compromisos. La racha nueva empieza hoy, no el lunes.',
    });
  }

  // 9. Excusas repetidas
  for (const ex of excusePatterns(db, todayKey, 21).filter(x => x.count >= 3).slice(0, 1)) {
    push({
      key: `excusa-${ex.kind}`, severity: 3, pillar: ex.pillars.length === 1 ? ex.pillars[0] : null,
      behavior: `Repites la misma excusa: «${ex.label}».`,
      evidence: [`${ex.count} veces en 3 semanas: ${listDates(ex.dates)} (${ex.pillars.map(p => NAME[p]).join(', ')}).`],
      commitment: 'Distinguir impedimentos reales de excusas.',
      consequence: 'Una excusa que se repite deja de ser una circunstancia y se convierte en un patrón que eliges.',
      action: excuseAction(ex.kind, db),
    });
  }

  // 10. Promesas incumplidas
  const ps = promiseStats(db, todayKey, 21);
  if (ps.broken.length >= 3) {
    push({
      key: 'promesas', severity: 3, pillar: null,
      behavior: 'Sigues haciendo promesas que no respaldas con acciones.',
      evidence: ps.broken.slice(-4).map(p => `${short(p.dueDay)}: «${p.text}»`),
      commitment: 'Cumplir tu palabra contigo mismo.',
      consequence: 'Cada promesa rota reduce la confianza que tienes en tu propia palabra.',
      action: 'No hagas una promesa nueva hoy. Completa la siguiente actividad pendiente.',
    });
  }

  // 11. Dios sólo en momentos difíciles
  const sp = spiritualByCircumstance(db, todayKey, 21);
  if (sp.good.days >= 3 && sp.hard.days >= 2 && sp.good.rate < 0.5 && sp.hard.rate - sp.good.rate >= 0.25) {
    push({
      key: 'dios-solo-crisis', severity: 2, pillar: 'god',
      behavior: 'Tu tiempo con Dios aparece sobre todo en los días difíciles.',
      evidence: [`Días difíciles: dedicaste tiempo a Dios en ${sp.hard.with} de ${sp.hard.days}. Días buenos: ${sp.good.with} de ${sp.good.days}.`],
      commitment: 'Una relación con Dios constante, independiente de tus circunstancias.',
      consequence: 'No conviertas la oración en un recurso de emergencia. Dale un lugar constante en tu vida.',
      action: 'Hoy, aunque todo marche bien, dedica tus 15 minutos a Dios empezando por agradecer.',
    });
  }

  // Más graves primero; como máximo 3 para no saturar.
  return out.sort((a, b) => b.severity - a.severity).slice(0, 3);
}

function fmtGoal(ps) { return ps.pillar === 'reading' ? `${ps.goal} pág` : `${ps.goal} min`; }

function excuseAction(kind, db) {
  return {
    sin_tiempo: 'Abre el planificador: asigna una hora fija a cada compromiso dentro de tus bloques libres reales.',
    cansancio: 'Mueve el compromiso que más fallas a la mañana o al primer bloque libre, antes de que llegue el cansancio.',
    olvido: 'Configura los recordatorios de Atajos de iOS (Ajustes → Atajos) para cada bloque planificado.',
    telefono: 'Activa el Modo Disciplina Estricta y los límites de Tiempo en pantalla hoy mismo.',
    sin_ganas: 'La motivación no es requisito. Inicia el temporizador por 2 minutos; sólo tienes que empezar.',
    posponer: 'Hazlo ahora: inicia el temporizador del compromiso pendiente antes de seguir leyendo.',
    imprevisto: 'Si los imprevistos se repiten, no son imprevistos: prepara un plan B con los mínimos de recuperación.',
  }[kind] || 'Define hoy una acción concreta con hora para eliminar esta causa.';
}

function lastRunBefore(db, todayKey) {
  // Última racha de constancia que terminó antes de hoy.
  let k = addDays(todayKey, -1), gap = 0;
  const start = firstDay(db);
  while (start && k >= start && !scoreDay(db, k).consistent) { gap++; k = addDays(k, -1); if (gap > 14) return null; }
  if (!start || k < start || gap === 0) return null;
  const end = k; let len = 0;
  while (k >= start && scoreDay(db, k).consistent) { len++; k = addDays(k, -1); }
  return { length: len, end, endedDaysAgo: gap };
}

// Tiempo con Dios según la circunstancia del día (check-in o etiqueta del registro).
export function spiritualByCircumstance(db, todayKey, days = 21) {
  const res = { hard: { days: 0, with: 0 }, good: { days: 0, with: 0 }, normal: { days: 0, with: 0 } };
  for (const k of lastNDays(todayKey, days)) {
    const c = (db.checkins || []).filter(x => !x.deleted && x.day === k).slice(-1)[0]?.mood
      || ((db.hardDays || []).some(h => !h.deleted && h.day === k) ? 'dificil' : null);
    if (!c) continue;
    const bucket = c === 'dificil' ? 'hard' : c === 'bueno' ? 'good' : 'normal';
    res[bucket].days++;
    if (scoreDay(db, k).pillars.god.amount > 0) res[bucket].with++;
  }
  for (const b of Object.values(res)) b.rate = b.days ? b.with / b.days : 0;
  return res;
}

// Periodos de constancia (para la memoria del mentor).
export function consistentPeriods(db, todayKey, minLen = 3) {
  const start = firstDay(db);
  if (!start) return [];
  const out = []; let run = null;
  for (let k = start; k <= todayKey; k = addDays(k, 1)) {
    if (scoreDay(db, k).consistent) { if (!run) run = { from: k, to: k, days: 0 }; run.to = k; run.days++; }
    else { if (run && run.days >= minLen) out.push(run); run = null; }
  }
  if (run && run.days >= minLen) out.push(run);
  return out;
}

export function memoryForAI(db, todayKey) {
  return {
    promesas: (db.promises || []).filter(p => !p.deleted && p.dueDay >= addDays(todayKey, -60)).map(p => ({ fecha: p.day, para: p.dueDay, texto: p.text, compromisos: p.pillars, estado: p.status })),
    excusas: (db.excuses || []).filter(e => !e.deleted && e.day >= addDays(todayKey, -60)).map(e => ({ dia: e.day, compromiso: e.pillar, tipo: EXCUSE_KINDS[e.kind] || e.kind, nota: e.note || '' })),
    patronesDeExcusas: excusePatterns(db, todayKey, 21),
    correccionesAnteriores: (db.interventions || []).filter(i => i.day >= addDays(todayKey, -60)).map(i => ({ dia: i.day, conducta: i.behavior, accion: i.action, resultado: i.outcome || 'pendiente' })),
    periodosDeConstancia: consistentPeriods(db, todayKey),
    señalesDeAbandono: abandonmentSignals(db, todayKey).signals.map(s => s.text),
    diasDificiles: (db.hardDays || []).filter(h => !h.deleted && h.day >= addDays(todayKey, -30)).map(h => ({ dia: h.day, motivo: h.reason })),
    vidaEspiritualSegunCircunstancia: spiritualByCircumstance(db, todayKey, 30),
  };
}

export { humanDay };
