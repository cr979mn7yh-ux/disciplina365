// Fechas en la zona horaria del usuario (America/Santo_Domingo por defecto).
// Todo el sistema usa "claves de día" con formato AAAA-MM-DD en esa zona.

export const DEFAULT_TZ = 'America/Santo_Domingo';

const fmtCache = new Map();
function fmt(tz) {
  if (!fmtCache.has(tz)) {
    fmtCache.set(tz, new Intl.DateTimeFormat('en-CA', {
      timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short',
    }));
  }
  return fmtCache.get(tz);
}

export function parts(date = new Date(), tz = DEFAULT_TZ) {
  const p = {};
  for (const { type, value } of fmt(tz).formatToParts(date)) p[type] = value;
  return {
    year: +p.year, month: +p.month, day: +p.day,
    hour: +p.hour, minute: +p.minute,
    weekday: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday),
  };
}

export function dayKey(date = new Date(), tz = DEFAULT_TZ) {
  const p = parts(date, tz);
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

export function hourOf(date, tz = DEFAULT_TZ) { return parts(new Date(date), tz).hour; }

// Aritmética de claves de día (independiente de zona: se trabaja en UTC puro).
export function addDays(key, n) {
  const [y, m, d] = key.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return t.toISOString().slice(0, 10);
}

export function diffDays(a, b) { // b - a en días
  const ta = Date.parse(a + 'T00:00:00Z'), tb = Date.parse(b + 'T00:00:00Z');
  return Math.round((tb - ta) / 86400000);
}

export function weekdayOfKey(key) { return new Date(key + 'T12:00:00Z').getUTCDay(); }

export function range(fromKey, toKey) {
  const out = [];
  for (let k = fromKey; k <= toKey; k = addDays(k, 1)) out.push(k);
  return out;
}

export function lastNDays(endKey, n) { return range(addDays(endKey, -(n - 1)), endKey); }

export function monthKey(key) { return key.slice(0, 7); }

export function daysOfMonth(mKey) {
  const [y, m] = mKey.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return range(`${mKey}-01`, `${mKey}-${String(last).padStart(2, '0')}`);
}

const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
export function humanDay(key) {
  const [y, m, d] = key.split('-').map(Number);
  return `${DIAS[weekdayOfKey(key)]} ${d} de ${MESES[m - 1]} de ${y}`;
}
export function humanMonth(mKey) {
  const [y, m] = mKey.split('-').map(Number);
  return `${MESES[m - 1]} ${y}`;
}
export function hhmm(minutes) {
  const m = Math.round(minutes || 0);
  const h = Math.floor(m / 60), r = m % 60;
  return h ? `${h} h ${r} min` : `${r} min`;
}
