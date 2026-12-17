// Puntuación diaria de disciplina (sección 8).
import { PILLARS, PILLAR_INFO, DISTRACTION_WEIGHT, contribution, SOURCE_RANK } from './model.js';

// Objetivos vigentes en un día: se reconstruyen a partir del historial de cambios,
// así un cambio de objetivo nunca reescribe la exigencia de días pasados.
export function goalsForDay(db, day) {
  const goals = { ...db.settings.goals };
  const changes = [...(db.goalHistory || [])].sort((a, b) => (a.at < b.at ? 1 : -1));
  for (const c of changes) {
    if (c.field?.startsWith('goals.') && c.effectiveDay > day) goals[c.field.slice(6)] = c.from;
  }
  return goals;
}

export function limitForDay(db, day) {
  let limit = db.settings.entertainmentLimit;
  const changes = [...(db.goalHistory || [])].sort((a, b) => (a.at < b.at ? 1 : -1));
  for (const c of changes) if (c.field === 'entertainmentLimit' && c.effectiveDay > day) limit = c.from;
  return limit;
}

export function isHardDay(db, day) {
  return (db.hardDays || []).some(h => !h.deleted && h.day === day);
}

export function impedimentFor(db, day, pillar) {
  return (db.impediments || []).find(i => !i.deleted && i.day === day && (i.pillar === pillar || i.pillar === 'all')) || null;
}

export function screenFor(db, day) {
  const rows = (db.screen || []).filter(s => !s.deleted && s.day === day);
  if (!rows.length) return null;
  // Gana la fuente más fuerte; a igualdad, la más reciente.
  rows.sort((a, b) => (SOURCE_RANK[b.source] - SOURCE_RANK[a.source]) || (a.updatedAt < b.updatedAt ? 1 : -1));
  return rows[0];
}

export function pillarStatus(db, day, pillar) {
  const goal = goalsForDay(db, day)[pillar];
  const acts = db.activities.filter(a => !a.deleted && a.day === day && a.pillar === pillar);
  const amount = acts.reduce((s, a) => s + contribution(a), 0);
  const progress = goal > 0 ? Math.min(1, amount / goal) : 1;
  const weight = PILLAR_INFO[pillar].weight;
  const imp = impedimentFor(db, day, pillar);
  const hard = isHardDay(db, day);
  const minimum = hard ? (db.settings.minimums?.[pillar] ?? null) : null;
  const bestSource = acts.filter(a => contribution(a) > 0)
    .reduce((best, a) => (!best || SOURCE_RANK[a.source] > SOURCE_RANK[best] ? a.source : best), null);
  let status;
  if (progress >= 1) status = 'cumplido';
  else if (imp) status = 'justificado';
  else if (minimum != null && amount >= minimum && amount > 0) status = 'minimo';
  else if (amount > 0) status = 'parcial';
  else status = 'incumplido';
  return {
    pillar, goal, amount, progress, weight, minimum, hardDay: hard,
    points: status === 'justificado' ? null : Math.round(weight * progress * 10) / 10,
    status, impediment: imp, source: bestSource, count: acts.length,
    recovery: pillar === 'exercise' && acts.some(a => a.detail?.recovery),
    realTradingMinutes: pillar === 'trading'
      ? acts.filter(a => a.detail?.category === 'operacion_real').reduce((s, a) => s + (+a.minutes || 0), 0) : 0,
  };
}

export function distractionStatus(db, day) {
  const s = screenFor(db, day);
  const limit = limitForDay(db, day);
  if (!s || s.entertainmentMinutes == null) {
    return { status: 'pendiente', points: null, weight: DISTRACTION_WEIGHT, limit, minutes: null, source: null };
  }
  const m = Number(s.entertainmentMinutes);
  let factor = 1;
  if (m > limit) factor = Math.max(0, 1 - (m - limit) / limit); // 0 puntos al doble del límite
  return {
    status: m <= limit ? 'cumplido' : (factor > 0 ? 'parcial' : 'incumplido'),
    points: Math.round(DISTRACTION_WEIGHT * factor * 10) / 10,
    weight: DISTRACTION_WEIGHT, limit, minutes: m, total: s.totalMinutes ?? null,
    source: s.source, perApp: s.perApp || null,
  };
}

export const CLASSES = [
  { min: 100, label: 'Cumplimiento completo', tone: 'ok' },
  { min: 80, label: 'Buen cumplimiento, con aspectos pendientes', tone: 'ok' },
  { min: 60, label: 'Cumplimiento insuficiente', tone: 'warn' },
  { min: 40, label: 'Desempeño deficiente', tone: 'bad' },
  { min: 0, label: 'Incumplimiento grave de tus compromisos', tone: 'bad' },
];

export function classify(score) { return CLASSES.find(c => score >= c.min); }

// Reglas:
// - Cada compromiso aporta puntos proporcionales a su avance.
// - Un compromiso con impedimento legítimo sale del cálculo (no suma ni resta) y se
//   escala sobre los puntos disponibles; queda registrado y visible.
// - Si faltan datos del teléfono, los 15 puntos no se otorgan: quedan "pendientes de verificación".
// - Si algún compromiso quedó en cero, la clasificación no puede superar "insuficiente",
//   aunque la suma numérica sea alta: otros hábitos no ocultan una obligación incumplida.
export function scoreDay(db, day) {
  const pillars = Object.fromEntries(PILLARS.map(p => [p, pillarStatus(db, day, p)]));
  const distraction = distractionStatus(db, day);
  let earned = 0, available = 100, excusedPoints = 0;
  for (const p of PILLARS) {
    const s = pillars[p];
    if (s.status === 'justificado') { available -= s.weight; excusedPoints += s.weight; } else earned += s.points;
  }
  if (distraction.points != null) earned += distraction.points;
  const score = available > 0 ? Math.round((earned / available) * 100) : 0;
  const failed = PILLARS.filter(p => pillars[p].status === 'incumplido');
  const partial = PILLARS.filter(p => pillars[p].status === 'parcial');
  const minimal = PILLARS.filter(p => pillars[p].status === 'minimo');
  // Constancia: cada compromiso cumplido, justificado o al menos en su mínimo de recuperación (día difícil).
  const consistent = PILLARS.every(p => ['cumplido', 'justificado', 'minimo'].includes(pillars[p].status));
  let cls = classify(score);
  let capped = false;
  if (failed.length && score >= 80) { cls = CLASSES[2]; capped = true; }
  if (distraction.status === 'pendiente' && cls === CLASSES[0]) { cls = CLASSES[1]; capped = true; }
  const complete = PILLARS.every(p => ['cumplido', 'justificado'].includes(pillars[p].status));
  const hasData = PILLARS.some(p => pillars[p].count > 0) || distraction.status !== 'pendiente'
    || (db.impediments || []).some(i => !i.deleted && i.day === day) || isHardDay(db, day);
  return {
    day, score, classification: cls, capped, pillars, distraction,
    failed, partial, minimal, complete, consistent, hardDay: isHardDay(db, day), excusedPoints, available,
    pendingVerification: distraction.status === 'pendiente', hasData,
  };
}
