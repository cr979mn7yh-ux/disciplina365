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

export function freeWindows(settings, day, fromMin = null) {
  const wake = toMin(settings.wakeTime);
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
  for (const p of PILLARS) {
    const ps = s.pillars[p];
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
