// Informes diario, semanal y mensual, y proyecciones (secciones 10 y 13).
import { PILLARS, PILLAR_INFO, contribution } from './model.js';
import { scoreDay } from './scoring.js';
import { lastNDays, addDays, daysOfMonth, hourOf, monthKey } from './dates.js';
import { streaks, consecutiveFailures, protocolLevel } from './streaks.js';
import { memoryForAI } from './engine.js';
import { timeAudit, futureScenarios } from './insights.js';

export function dailyReport(db, day) {
  const s = scoreDay(db, day);
  const errors = [];
  const actions = [];
  for (const p of PILLARS) {
    const ps = s.pillars[p];
    const name = PILLAR_INFO[p].name;
    if (ps.status === 'incumplido') {
      errors.push(`${name}: 0 de ${ps.goal} ${PILLAR_INFO[p].unit}.`);
      actions.push(actionFor(p, ps.goal));
    } else if (ps.status === 'parcial') {
      errors.push(`${name}: ${round(ps.amount)} de ${ps.goal} ${PILLAR_INFO[p].unit}.`);
      actions.push(actionFor(p, ps.goal));
    }
    if (p === 'trading' && ps.realTradingMinutes > 0) {
      errors.push(`Registraste ${ps.realTradingMinutes} min operando en real. Eso no cuenta como estudio.`);
    }
  }
  const d = s.distraction;
  if (d.status === 'pendiente') actions.push('Registra tu tiempo de pantalla de hoy (Ajustes > Tiempo en pantalla del iPhone) para verificar el control de distracciones.');
  else if (d.minutes > d.limit) {
    errors.push(`Entretenimiento: ${d.minutes} min, ${d.minutes - d.limit} min por encima de tu límite de ${d.limit}.`);
    actions.push('Mañana no abras redes sociales hasta completar Dios y trading.');
  }
  const unlocks = (db.appOpens || []).filter(o => o.day === day && o.decision === 'continuar').length;
  return { ...s, errors, actions, unlocks, opens: (db.appOpens || []).filter(o => o.day === day).length };
}

function actionFor(p, goal) {
  return {
    god: `Mañana, antes de abrir cualquier red social, dedica ${goal} minutos a Dios.`,
    trading: `Bloquea ${goal} minutos de estudio de trading a una hora fija y activa el modo concentración.`,
    exercise: `Agenda ${goal} minutos de ejercicio. Si tu cuerpo necesita recuperación, camina o haz movilidad, pero muévete.`,
    reading: `Lee al menos ${goal} página${goal > 1 ? 's' : ''} antes de dormir. Deja el libro preparado.`,
  }[p];
}

const round = n => Math.round(n * 10) / 10;

export function periodStats(db, days) {
  const scores = days.map(k => scoreDay(db, k));
  const tracked = scores.filter(s => s.hasData);
  const pillars = {};
  for (const p of PILLARS) {
    const amount = db.activities.filter(a => !a.deleted && a.pillar === p && days.includes(a.day)).reduce((s, a) => s + contribution(a), 0);
    pillars[p] = {
      amount,
      daysMet: scores.filter(s => s.pillars[p].status === 'cumplido').length,
      daysExcused: scores.filter(s => s.pillars[p].status === 'justificado').length,
      daysFailed: scores.filter(s => s.pillars[p].status === 'incumplido').length,
      expected: scores.reduce((t, s) => t + s.pillars[p].goal, 0),
    };
  }
  const known = scores.filter(s => s.distraction.minutes != null);
  const entertainment = known.reduce((t, s) => t + s.distraction.minutes, 0);
  const avg = scores.length ? Math.round(scores.reduce((t, s) => t + s.score, 0) / scores.length) : 0;
  const hours = new Array(24).fill(0);
  for (const o of db.appOpens || []) if (days.includes(o.day)) hours[hourOf(o.at, db.settings.tz)]++;
  const impediments = (db.impediments || []).filter(i => !i.deleted && days.includes(i.day));
  return {
    days, scores, avgScore: avg, completeDays: scores.filter(s => s.complete).length,
    trackedDays: tracked.length, pillars, entertainment, entertainmentKnownDays: known.length,
    hours, impediments,
    unlocks: (db.appOpens || []).filter(o => days.includes(o.day) && o.decision === 'continuar').length,
    opens: (db.appOpens || []).filter(o => days.includes(o.day)).length,
  };
}

export function worstHours(hours, n = 3) {
  return hours.map((c, h) => ({ h, c })).filter(x => x.c > 0).sort((a, b) => b.c - a.c).slice(0, n);
}

export function weeklyReport(db, endDay) {
  const days = lastNDays(endDay, 7);
  const prevDays = lastNDays(addDays(endDay, -7), 7);
  const cur = periodStats(db, days);
  const prev = periodStats(db, prevDays);
  const delta = cur.avgScore - prev.avgScore;
  const trend = prev.trackedDays === 0 ? 'sin datos previos' : delta >= 5 ? 'mejorando' : delta <= -5 ? 'empeorando' : 'estable';
  const ranking = PILLARS.map(p => ({ p, failed: cur.pillars[p].daysFailed })).sort((a, b) => b.failed - a.failed);
  const adjustments = [];
  for (const { p, failed } of ranking) {
    if (failed >= 4) adjustments.push(`${PILLAR_INFO[p].name}: fallaste ${failed} de 7 días. Asígnale una hora fija y no negociable.`);
    else if (failed >= 2) adjustments.push(`${PILLAR_INFO[p].name}: ${failed} días sin cumplir. Revisa qué lo está desplazando.`);
  }
  if (cur.entertainmentKnownDays && cur.entertainment / cur.entertainmentKnownDays > db.settings.entertainmentLimit) {
    adjustments.push('Tu promedio de entretenimiento supera el límite. Activa límites de Tiempo en pantalla en el iPhone esta semana.');
  }
  if (cur.impediments.length >= 3) adjustments.push(`Registraste ${cur.impediments.length} impedimentos esta semana. Revisa con honestidad cuáles fueron inevitables.`);
  return { days, cur, prev, delta, trend, ranking, worst: worstHours(cur.hours), adjustments };
}

export function monthlyReport(db, mKey, todayKey) {
  const all = daysOfMonth(mKey).filter(k => !todayKey || k <= todayKey);
  const [y, m] = mKey.split('-').map(Number);
  const prevKey = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
  const cur = periodStats(db, all);
  const prev = periodStats(db, daysOfMonth(prevKey));
  // Racha máxima dentro del mes
  let max = 0, run = 0;
  for (const s of cur.scores) { run = s.complete ? run + 1 : 0; max = Math.max(max, run); }
  const failures = cur.scores.filter(s => s.hasData && !s.complete).map(s => ({ day: s.day, failed: s.failed, score: s.score }));
  return { month: mKey, prevMonth: prevKey, cur, prev, maxStreak: max, failures };
}

// Proyecciones lineales: promedio diario de los últimos 30 días × días futuros.
// Son aritmética, no predicciones ni garantías.
export function projections(db, todayKey, years = [1, 3, 5]) {
  const days = lastNDays(todayKey, 30);
  const stats = periodStats(db, days);
  const n = 30;
  const perDay = Object.fromEntries(PILLARS.map(p => [p, stats.pillars[p].amount / n]));
  const out = years.map(y => ({
    years: y,
    godHours: perDay.god * 365 * y / 60,
    tradingHours: perDay.trading * 365 * y / 60,
    exerciseHours: perDay.exercise * 365 * y / 60,
    pages: perDay.reading * 365 * y,
    books: perDay.reading * 365 * y / 250,
  }));
  const ifGoalsMet = years.map(y => {
    const g = db.settings.goals;
    return { years: y, godHours: g.god * 365 * y / 60, tradingHours: g.trading * 365 * y / 60, exerciseHours: g.exercise * 365 * y / 60, pages: g.reading * 365 * y };
  });
  return { perDay, out, ifGoalsMet, basisDays: n };
}

export function totals(db) {
  const t = {};
  for (const p of PILLARS) t[p] = db.activities.filter(a => !a.deleted && a.pillar === p).reduce((s, a) => s + contribution(a), 0);
  t.godDays = new Set(db.activities.filter(a => !a.deleted && a.pillar === 'god' && contribution(a) > 0).map(a => a.day)).size;
  return t;
}

export function summaryForAI(db, todayKey, { autodominio = null } = {}) {
  // Resumen agregado que se envía al mentor de IA. Nunca incluye el diario espiritual
  // salvo que el usuario lo active expresamente en Ajustes.
  const today = dailyReport(db, todayKey);
  const week = weeklyReport(db, todayKey);
  const month = monthlyReport(db, monthKey(todayKey), todayKey);
  const st = streaks(db, todayKey);
  const fails = consecutiveFailures(db, addDays(todayKey, -1));
  const last14 = lastNDays(todayKey, 14).map(k => {
    const s = scoreDay(db, k);
    return {
      dia: k, puntuacion: s.score, completo: s.complete, datos: s.hasData,
      dios: s.pillars.god.amount, trading: s.pillars.trading.amount, ejercicio: s.pillars.exercise.amount, paginas: s.pillars.reading.amount,
      entretenimiento: s.distraction.minutes, estados: Object.fromEntries(PILLARS.map(p => [p, s.pillars[p].status])),
      fuentes: Object.fromEntries(PILLARS.map(p => [p, s.pillars[p].source])),
    };
  });
  const topics = db.activities.filter(a => !a.deleted && a.pillar === 'trading' && lastNDays(todayKey, 30).includes(a.day))
    .map(a => ({ dia: a.day, categoria: a.detail?.category, tema: a.detail?.topic || '' }));
  const impediments = (db.impediments || []).filter(i => !i.deleted && lastNDays(todayKey, 30).includes(i.day))
    .map(i => ({ dia: i.day, compromiso: i.pillar, tipo: i.kind, nota: i.note || '' }));
  return {
    hoy: todayKey, objetivos: db.settings.goals, limiteEntretenimiento: db.settings.entertainmentLimit,
    hoyDetalle: { puntuacion: today.score, clasificacion: today.classification.label, errores: today.errors, pendienteVerificacion: today.pendingVerification },
    ultimos14dias: last14,
    semana: { promedio: week.cur.avgScore, anterior: week.prev.avgScore, tendencia: week.trend, diasCompletos: week.cur.completeDays, entretenimientoMin: week.cur.entertainment, diasConDatosPantalla: week.cur.entertainmentKnownDays, horasProblematicas: week.worst, desbloqueos: week.cur.unlocks, aperturasInterceptadas: week.cur.opens },
    mes: { promedio: month.cur.avgScore, anterior: month.prev.avgScore, rachaMax: month.maxStreak },
    rachas: st, incumplimientosConsecutivos: fails, protocolo: protocolLevel(fails),
    temasTrading30d: topics, impedimentos30d: impediments,
    cambiosDeObjetivos: db.goalHistory.slice(-10),
    memoria: memoryForAI(db, todayKey),
    auditoriaTiempo7d: (() => { const a = timeAudit(db, lastNDays(todayKey, 7)); return { minutos: a.minutes, concentracion: Math.round(a.focus), entretenimiento: a.entertainment, diasConDatosPantalla: a.entertainmentKnownDays, excesoSobreLimite: a.excess }; })(),
    ritmoActualVsMetas: futureScenarios(db, todayKey).gap,
    ...(autodominio ? { autodominio } : {}),
  };
}
