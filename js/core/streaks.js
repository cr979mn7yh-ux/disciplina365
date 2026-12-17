// Rachas, incumplimientos consecutivos y protocolo contra el abandono (secciones 12 y 13).
import { PILLARS } from './model.js';
import { scoreDay, pillarStatus, distractionStatus } from './scoring.js';
import { addDays, range } from './dates.js';

const met = s => s.status === 'cumplido' || s.status === 'justificado';

export function firstDay(db) {
  const created = db.settings.createdAt ? db.settings.createdAt.slice(0, 10) : null;
  const keys = [created, ...db.activities.map(a => a.day), ...(db.screen || []).map(s => s.day)].filter(Boolean).sort();
  return keys[0] || null;
}

// Serie de días con resultado (cumplido / no) desde el primer día registrado.
function dayResults(db, endKey, testFn) {
  const start = firstDay(db);
  if (!start || start > endKey) return [];
  return range(start, endKey).map(k => ({ day: k, ok: testFn(k) }));
}

function streakStats(results, { todayKey, todayOpen = true } = {}) {
  // La racha actual no se rompe por el día de hoy mientras todavía está en curso.
  let current = 0;
  for (let i = results.length - 1; i >= 0; i--) {
    const r = results[i];
    if (r.ok) current++;
    else if (todayOpen && r.day === todayKey && i === results.length - 1) continue;
    else break;
  }
  let max = 0, run = 0;
  for (const r of results) { run = r.ok ? run + 1 : 0; if (run > max) max = run; }
  return { current, max };
}

export function streaks(db, todayKey) {
  const out = {};
  for (const p of PILLARS) {
    out[p] = streakStats(dayResults(db, todayKey, k => met(pillarStatus(db, k, p))), { todayKey });
  }
  out.all = streakStats(dayResults(db, todayKey, k => scoreDay(db, k).complete), { todayKey });
  // Constancia: incluye días difíciles en los que cumpliste al menos los mínimos de recuperación.
  out.constancia = streakStats(dayResults(db, todayKey, k => scoreDay(db, k).consistent), { todayKey });
  out.distraction = streakStats(dayResults(db, todayKey, k => distractionStatus(db, k).status === 'cumplido'), { todayKey });
  return out;
}

// Días consecutivos incumplidos que terminan en `lastClosedDay` (normalmente ayer).
export function consecutiveFailures(db, lastClosedDay) {
  const start = firstDay(db);
  let n = 0;
  for (let k = lastClosedDay; start && k >= start; k = addDays(k, -1)) {
    if (scoreDay(db, k).consistent) break;
    n++;
  }
  return n;
}

export function protocolLevel(failures) {
  if (failures >= 7) return 7;
  if (failures >= 3) return 3;
  return failures; // 0, 1 o 2
}

export const PROTOCOL = {
  0: null,
  1: {
    title: 'Un día incumplido',
    steps: [
      'Nombra con precisión qué compromiso fallaste y qué hiciste con ese tiempo.',
      'Define una sola acción correctiva para hoy, con hora concreta.',
      'Regla: nunca falles dos días seguidos. Hoy cumple al menos el mínimo de cada pilar antes de cualquier entretenimiento.',
    ],
  },
  2: {
    title: 'Dos días seguidos',
    steps: [
      'Identifica la causa real: horario, energía, teléfono, planificación o falta de decisión.',
      'Revisa tu planificación: mueve cada compromiso a una hora fija que sí puedas cumplir.',
      'Si un objetivo es irreal para esta etapa, ajústalo de forma registrada en vez de seguir fallándolo.',
    ],
  },
  3: {
    title: 'Protocolo de recuperación (3+ días)',
    steps: [
      'Activa el Modo Disciplina Estricta y reduce el entretenimiento a la mitad hasta completar 3 días seguidos.',
      'Revisa los límites de Tiempo en pantalla del iPhone (ver guía de Atajos).',
      'Reorganiza el día con el planificador: Dios al despertar, trading en tu bloque libre más largo, ejercicio con hora fija.',
      'No esperes al lunes. Completa hoy al menos el mínimo de los cuatro compromisos.',
    ],
  },
  7: {
    title: 'Semana de inconsistencia: auditoría integral',
    steps: [
      'Revisa el informe semanal completo y los horarios donde más procrastinas.',
      'Reconstruye tu sistema: objetivos mínimos alcanzables, horarios fijos y entorno sin teléfono.',
      'Escribe por qué cada pilar importa para ti y qué estás perdiendo al abandonarlo.',
      'Retoma hoy. Perder una racha no borra lo que ya construiste ni te autoriza a abandonar.',
    ],
  },
  30: {
    title: 'Un mes de deterioro: reconstrucción',
    steps: [
      'Compara este mes con el anterior en Informes → Mensual y nombra la causa principal del deterioro.',
      'Durante 14 días, trabaja sólo con objetivos mínimos fijos y horario fijo: primero consistencia, después intensidad.',
      'Elimina el principal desencadenante del entorno (teléfono en la habitación, apps en la pantalla de inicio).',
      'Programa una revisión con el mentor cada domingo hasta recuperar tu promedio anterior.',
    ],
  },
};
