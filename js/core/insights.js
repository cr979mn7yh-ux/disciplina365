// Auditoría del tiempo y «Tu futuro según tus acciones».
// Sólo aritmética sobre tus registros: ninguna proyección de dinero ni de resultados.
import { PILLARS } from './model.js';
import { scoreDay } from './scoring.js';
import { lastNDays, hourOf } from './dates.js';

export function timeAudit(db, days) {
  const set = new Set(days);
  const acts = db.activities.filter(a => !a.deleted && set.has(a.day));
  const minutes = {};
  for (const p of PILLARS) {
    minutes[p] = acts.filter(a => a.pillar === p && !(p === 'trading' && a.detail?.category === 'operacion_real'))
      .reduce((s, a) => s + (Number(a.minutes) || 0), 0);
  }
  const focus = acts.reduce((s, a) => s + (a.detail?.timerMs ? a.detail.timerMs / 60000 : 0), 0);
  let ent = 0, screen = 0, known = 0, screenKnown = 0, excess = 0, unproductive = 0;
  const unprodApps = new Set(db.settings.unproductiveApps || []);
  for (const k of days) {
    const sc = scoreDay(db, k).distraction;
    if (sc.minutes != null) { known++; ent += sc.minutes; excess += Math.max(0, sc.minutes - sc.limit); }
    if (sc.total != null) { screenKnown++; screen += sc.total; }
    for (const [app, m] of Object.entries(sc.perApp || {})) if (unprodApps.has(app)) unproductive += m;
  }
  const hours = Array.from({ length: 24 }, () => ({ god: 0, trading: 0, exercise: 0, reading: 0, opens: 0 }));
  for (const a of acts) if (a.at && a.source !== 'integracion') hours[hourOf(a.at, db.settings.tz)][a.pillar]++;
  for (const o of db.appOpens || []) if (set.has(o.day)) hours[hourOf(o.at, db.settings.tz)].opens++;
  return {
    days: days.length, minutes, focus, entertainment: ent, entertainmentKnownDays: known, excess,
    screen, screenKnownDays: screenKnown, unproductive, hours,
    productive: PILLARS.reduce((s, p) => s + minutes[p], 0),
  };
}

// Coste de oportunidad: minutos diarios proyectados a un año.
export function opportunityCost(minutesPerDay) {
  const hoursYear = (minutesPerDay * 365) / 60;
  return { minutesPerDay, hoursYear, fullDays: hoursYear / 24, workWeeks: hoursYear / 40 };
}

export const HORIZONS = [
  { days: 30, label: '30 días' }, { days: 90, label: '90 días' }, { days: 182, label: '6 meses' },
  { days: 365, label: '1 año' }, { days: 1095, label: '3 años' }, { days: 1825, label: '5 años' }, { days: 3650, label: '10 años' },
];

export function futureScenarios(db, todayKey, basis = 30) {
  const days = lastNDays(todayKey, basis);
  const g = db.settings.goals;
  const actual = {};
  for (const p of PILLARS) {
    const amt = db.activities.filter(a => !a.deleted && a.pillar === p && days.includes(a.day))
      .reduce((s, a) => s + (p === 'reading' ? (Number(a.pages) || 0) : (p === 'trading' && a.detail?.category === 'operacion_real') ? 0 : (Number(a.minutes) || 0)), 0);
    actual[p] = amt / basis;
  }
  const levels = [
    { id: 'actual', label: 'Tu ritmo actual', perDay: actual },
    { id: 'c50', label: '50 % de tus metas', perDay: scale(g, 0.5) },
    { id: 'c80', label: '80 % de tus metas', perDay: scale(g, 0.8) },
    { id: 'c100', label: '100 % de tus metas', perDay: scale(g, 1) },
  ];
  const table = levels.map(l => ({
    ...l,
    rows: HORIZONS.map(h => ({
      ...h,
      godH: (l.perDay.god * h.days) / 60, tradingH: (l.perDay.trading * h.days) / 60,
      exerciseH: (l.perDay.exercise * h.days) / 60, pages: l.perDay.reading * h.days,
    })),
  }));
  const gap = Object.fromEntries(PILLARS.map(p => [p, { actual: actual[p], goal: g[p], diff: g[p] - actual[p], pct: g[p] ? actual[p] / g[p] : 0 }]));
  return { basis, actual, table, gap };
}

function scale(g, f) { return Object.fromEntries(PILLARS.map(p => [p, g[p] * f])); }
