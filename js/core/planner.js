// Planificador diario: encaja los compromisos pendientes en los huecos reales del horario,
// sin invadir el sueño. Aprende la hora en que sueles cumplir cada compromiso.
import { PILLARS, PILLAR_INFO } from './model.js';
import { scoreDay } from './scoring.js';
import { weekdayOfKey, addDays, hourOf, lastNDays } from './dates.js';

export const toMin = s => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };
export const toHM = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

export function busyBlocks(settings, day) {
  const wd = weekdayOfKey(day);
  return (settings.schedule || []).filter(b => b.days.includes(wd))
    .map(b => ({ label: b.label, from: toMin(b.from), to: toMin(b.to) })).sort((a, b) => a.from - b.from);
}

// Despertar progresivo: empieza en `start` el día `startDay` y baja `step` minutos cada `everyDays`
// días hasta `target`. Antes de `startDay` rige `wakeTime`.
export function wakeFor(settings, day) {
  const p = settings.wakePlan;
  if (!p || !p.startDay || day < p.startDay) return settings.wakeTime;
  const days = Math.round((Date.parse(day + 'T12:00:00Z') - Date.parse(p.startDay + 'T12:00:00Z')) / 86400000);
  const m = Math.max(toMin(p.target), toMin(p.start) - Math.floor(days / (p.everyDays || 7)) * (p.step || 15));
  return toHM(m);
}
export function wakePlanFinalDay(settings) {
  const p = settings.wakePlan;
  if (!p || !p.startDay) return null;
  const steps = Math.max(0, Math.ceil((toMin(p.start) - toMin(p.target)) / (p.step || 15)));
  return addDays(p.startDay, steps * (p.everyDays || 7));
}

export function freeWindows(settings, day, fromMin = null) {
  const wake = toMin(wakeFor(settings, day));
  let sleep = toMin(settings.sleepTime);
  if (sleep <= wake) sleep = 24 * 60 - 1; // dormir después de medianoche: se limita al final del día
  const before = settings.bufferMin ?? 30, after = 15;
  let windows = [{ from: Math.max(wake, fromMin ?? 0), to: sleep }];
  for (const b of busyBlocks(settings, day)) {
    const bf = b.from - before, bt = b.to + after;
    windows = windows.flatMap(w => {
      if (bt <= w.from || bf >= w.to) return [w];
      const out = [];
      if (bf > w.from) out.push({ from: w.from, to: bf });
      if (bt < w.to) out.push({ from: bt, to: w.to });
      return out;
    });
  }
  return windows.filter(w => w.to - w.from >= 5);
}

// Hora mediana en la que registras cada compromiso (últimos 30 días, mínimo 5 registros).
export function preferredHours(db, todayKey) {
  const days = lastNDays(todayKey, 30);
  const out = {};
  for (const p of PILLARS) {
    const hs = db.activities.filter(a => !a.deleted && a.pillar === p && a.at && days.includes(a.day) && a.source !== 'integracion')
      .map(a => hourOf(a.at, db.settings.tz)).sort((a, b) => a - b);
    out[p] = hs.length >= 5 ? hs[Math.floor(hs.length / 2)] : null;
  }
  return out;
}

function durationFor(p, remaining) {
  if (p === 'reading') return Math.max(10, Math.ceil(remaining * 2));
  return Math.ceil(remaining);
}

export function planDay(db, day, { nowMin = null } = {}) {
  const st = db.settings;
  const s = scoreDay(db, day);
  let windows = freeWindows(st, day, nowMin != null ? Math.ceil(nowMin / 5) * 5 : null);
  const pref = preferredHours(db, day);
  const blocks = [], unplaced = [];
  const fixed = st.fixedTimes || {};
  for (const p of PILLARS) {
    const ps = s.pillars[p];
    if (!/^\d\d:\d\d$/.test(fixed[p] || '') || ['cumplido', 'justificado'].includes(ps.status)) continue;
    // Hora fija elegida por ti: se respeta aunque caiga después de la hora de dormir o pegada a clase.
    const from = toMin(fixed[p]), dur = durationFor(p, ps.goal - ps.amount);
    if (nowMin != null && from + dur <= nowMin) { unplaced.push(p); continue; }
    blocks.push({ pillar: p, from, to: from + dur, kind: 'completo', fixed: true, reason: 'Hora fija.' });
    windows = windows.flatMap(x => [{ from: x.from, to: Math.min(x.to, from) }, { from: Math.max(x.from, from + dur), to: x.to }]).filter(y => y.to - y.from >= 5);
  }
  for (const p of PILLARS) {
    const ps = s.pillars[p];
    if (/^\d\d:\d\d$/.test(fixed[p] || '')) continue;
    if (['cumplido', 'justificado'].includes(ps.status)) continue;
    const full = durationFor(p, ps.goal - ps.amount);
    const minimum = durationFor(p, Math.max(0, (st.minimums?.[p] ?? ps.goal) - ps.amount));
    const pick = need => {
      const fits = windows.filter(w => w.to - w.from >= need);
      if (!fits.length) return null;
      if (p === 'god' || pref[p] == null) return fits[0]; // Dios primero: el hueco más temprano
      const target = pref[p] * 60;
      return fits.slice().sort((a, b) => Math.abs(a.from - target) - Math.abs(b.from - target))[0];
    };
    let w = pick(full), kind = 'completo', dur = full;
    if (!w && minimum > 0 && minimum < full) { w = pick(minimum); kind = 'minimo'; dur = minimum; }
    if (!w) { unplaced.push(p); continue; }
    const from = p === 'god' || pref[p] == null ? w.from : Math.min(Math.max(w.from, pref[p] * 60), w.to - dur);
    blocks.push({ pillar: p, from, to: from + dur, kind, reason: kind === 'minimo' ? 'Sólo cabe la versión mínima: no cuenta como cumplimiento completo.' : '' });
    windows = windows.flatMap(x => {
      if (x !== w) return [x];
      return [{ from: x.from, to: from }, { from: from + dur, to: x.to }].filter(y => y.to - y.from >= 5);
    });
  }
  blocks.sort((a, b) => a.from - b.from);
  const free = freeWindows(st, day).reduce((t, w) => t + (w.to - w.from), 0);
  const needed = PILLARS.reduce((t, p) => t + durationFor(p, s.pillars[p].goal), 0);
  return { day, blocks, unplaced, busy: busyBlocks(st, day), free, tight: free - needed < 30, preferred: pref };
}

export function nextAction(db, day, nowMin) {
  const plan = planDay(db, day, { nowMin });
  const b = plan.blocks.find(x => x.to > nowMin);
  if (b) return { ...b, name: PILLAR_INFO[b.pillar].name, now: b.from <= nowMin + 10 };
  const s = scoreDay(db, day);
  const p = PILLARS.find(x => !['cumplido', 'justificado'].includes(s.pillars[x].status));
  return p ? { pillar: p, name: PILLAR_INFO[p].name, from: null, now: true, unplanned: true } : null;
}

// Exportación .ics: los bloques aparecen en el calendario del iPhone o de Outlook con alarma real.
export function planToICS(db, startDay, days = 7) {
  const off = 4 * 60; // America/Santo_Domingo = UTC-4 todo el año (sin horario de verano)
  const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Disciplina 365//ES', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:Disciplina 365'];
  const utc = (day, min) => {
    const d = new Date(Date.parse(day + 'T00:00:00Z') + (min + off) * 60000);
    return d.toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
  };
  for (let i = 0; i < days; i++) {
    const day = addDays(startDay, i);
    for (const b of planDay(db, day).blocks) {
      const goal = b.pillar === 'reading' ? `${db.settings.goals.reading} pág` : `${b.to - b.from} min`;
      lines.push('BEGIN:VEVENT', `UID:d365-${day}-${b.pillar}@disciplina365`, `DTSTAMP:${stamp}`,
        `DTSTART:${utc(day, b.from)}`, `DTEND:${utc(day, b.to)}`,
        `SUMMARY:${PILLAR_INFO[b.pillar].name} (${goal})${b.kind === 'minimo' ? ' - mínimo' : ''}`,
        'DESCRIPTION:Disciplina 365', 'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Disciplina 365', 'TRIGGER:-PT0M', 'END:VALARM', 'END:VEVENT');
    }
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

// Alertas semanales recurrentes (.ics con RRULE): se importan una vez y se repiten cada semana
// sin servidor y con la app cerrada. Usa el plan de un día sin registros de cada día de la semana.
const BYDAY = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
export function weeklyAlertsICS(db, startDay, { reviewTime = null, now = new Date() } = {}) {
  // Hora local con TZID: así BYDAY se evalúa en el día local aunque en UTC ya sea el día siguiente
  // (p. ej. la revisión de las 22:15 del miércoles es jueves 02:15 UTC).
  const stamp = now.toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
  const local = (day, min) => `${day.replace(/-/g, '')}T${toHM(min).replace(':', '')}00`;
  const TZ = 'America/Santo_Domingo';
  const blank = { ...db, activities: [], impediments: [], hardDays: [], screen: [] };
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Disciplina 365//ES', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:Disciplina 365',
    'BEGIN:VTIMEZONE', `TZID:${TZ}`, 'BEGIN:STANDARD', 'DTSTART:19700101T000000', 'TZOFFSETFROM:-0400', 'TZOFFSETTO:-0400', 'TZNAME:AST', 'END:STANDARD', 'END:VTIMEZONE'];
  const alarm = (mins, text) => ['BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${text}`, `TRIGGER:-PT${mins}M`, 'END:VALARM'];
  const entries = [];
  const event = (uid, day, from, to, summary, rule) => entries.push({ uid, day, from, to, summary, weekly: rule.includes('WEEKLY'), dow: weekdayOfKey(day), pillar: uid.split('-').pop() }) && lines.push('BEGIN:VEVENT', `UID:${uid}@disciplina365`, `DTSTAMP:${stamp}`,
    `DTSTART;TZID=${TZ}:${local(day, from)}`, `DTEND;TZID=${TZ}:${local(day, to)}`, rule, `SUMMARY:${summary}`, 'DESCRIPTION:Disciplina 365',
    ...alarm(5, summary), ...alarm(0, summary), 'END:VEVENT');
  let count = 0;
  // Con despertar progresivo: cada día hasta la etapa final es un evento único con su hora;
  // desde la etapa final, eventos semanales que se repiten siempre. Un solo archivo lo cubre todo.
  const first = addDays(startDay, 1);
  const finalDay = wakePlanFinalDay(db.settings);
  const recurFrom = finalDay && finalDay > first ? finalDay : first;
  for (let day = first; day < recurFrom; day = addDays(day, 1)) {
    for (const b of planDay(blank, day).blocks) {
      const goal = b.pillar === 'reading' ? `${db.settings.goals.reading} pág` : `${b.to - b.from} min`;
      event(`d365-dia-${day}-${b.pillar}`, day, b.from, b.to, `${PILLAR_INFO[b.pillar].name} (${goal})${b.kind === 'minimo' ? ' - mínimo' : ''}`, `RRULE:FREQ=DAILY;COUNT=1`);
      count++;
    }
  }
  for (let i = 0; i < 7; i++) {
    const day = addDays(recurFrom, i);
    const wd = weekdayOfKey(day);
    for (const b of planDay(blank, day).blocks) {
      const goal = b.pillar === 'reading' ? `${db.settings.goals.reading} pág` : `${b.to - b.from} min`;
      event(`d365-semanal-${BYDAY[wd]}-${b.pillar}`, day, b.from, b.to,
        `${PILLAR_INFO[b.pillar].name} (${goal})${b.kind === 'minimo' ? ' - mínimo' : ''}`, `RRULE:FREQ=WEEKLY;BYDAY=${BYDAY[wd]}`);
      count++;
    }
  }
  const rv = reviewTime || db.settings.nightReviewTime;
  if (rv) {
    // La revisión nunca cae en clase: si el último bloque ocupado termina después, va 15 min tras él.
    for (let i = 1; i <= 7; i++) {
      const day = addDays(startDay, i);
      const wd = weekdayOfKey(day);
      const lastEnd = Math.max(0, ...busyBlocks(db.settings, day).map(b => b.to));
      const at = Math.max(toMin(rv), lastEnd ? lastEnd + 15 : 0);
      event(`d365-semanal-${BYDAY[wd]}-revision`, day, at, at + 10, 'Revisión del día', `RRULE:FREQ=WEEKLY;BYDAY=${BYDAY[wd]}`);
      count++;
    }
  }
  lines.push('END:VCALENDAR');
  return { ics: lines.join('\r\n'), count, entries };
}

// Programación para Web Push: mismas horas que el Calendario. Al servidor sólo van hora y días;
// los textos (discretos) se quedan en el dispositivo para el service worker.
export function pushSchedule(db, startDay) {
  return weeklyAlertsICS(db, startDay).entries.map(e => ({
    at: e.weekly ? toHM(e.from) : `${e.day}T${toHM(e.from)}`, days: e.weekly ? [e.dow] : null,
    pillar: e.pillar === 'revision' ? 'review' : e.pillar, title: 'Disciplina 365',
    body: e.pillar === 'revision' ? 'Hora de la revisión del día.' : `Ahora: ${e.summary}.`,
    goal: e.pillar === 'reading' ? db.settings.goals.reading : e.to - e.from,
  }));
}
