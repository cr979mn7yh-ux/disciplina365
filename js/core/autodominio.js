// AUTODOMINIO: módulo privado de autocontrol. Todo su contenido se guarda cifrado con un PIN.
// No diagnostica nada; registra, analiza patrones y propone estrategias.
import { deriveKey, encryptText, decryptText, newSalt, makeVerifier, checkVerifier } from './crypto.js';
import { addDays, lastNDays, hourOf, daysOfMonth, weekdayOfKey } from './dates.js';

export const TRIGGERS = {
  redes: 'Redes sociales / contenido sugerente', noche_sola: 'Solo de noche', cama_telefono: 'En la cama con el teléfono',
  aburrimiento: 'Aburrimiento / tiempo libre sin plan', estres: 'Estrés (trabajo, estudios, trading)', perdida_trading: 'Pérdida en el trading',
  conflicto: 'Conflicto o rechazo', cansancio: 'Cansancio / poco sueño', alcohol: 'Alcohol', otro: 'Otro',
};
export const EMOTIONS = {
  ansiedad: 'Ansiedad', tristeza: 'Tristeza', soledad: 'Soledad', enojo: 'Enojo', aburrimiento: 'Aburrimiento',
  estres: 'Estrés', cansancio: 'Cansancio', euforia: 'Euforia / celebración', vacio: 'Vacío',
};
export const ALTERNATIVES = [
  'Sal de la habitación y camina 10 minutos sin el teléfono.',
  'Haz 20 flexiones o 30 sentadillas ahora.',
  'Agua fría en la cara o una ducha.',
  'Lee 5 páginas de tu libro.',
  'Abre el temporizador de trading y estudia 15 minutos.',
  'Llama o escribe a alguien de confianza (sin dar explicaciones si no quieres).',
  'Ora o lee uno de los pasajes propuestos.',
];
export const STRATEGIES = [
  { title: 'Plan «si… entonces…» (intención de implementación)', text: 'Escribe tu plan exacto: «Si estoy solo en la cama con el teléfono después de las 11, entonces lo dejo cargando fuera de la habitación». Los planes concretos de este tipo duplican, de media, la probabilidad de actuar según lo previsto (metaanálisis de Gollwitzer y Sheeran, 2006).' },
  { title: 'Diseño del entorno', text: 'Activa «Limitar sitios web para adultos» en Tiempo en pantalla, con un código que no conozcas. Cargador fuera del dormitorio. Ninguna app con contenido sugerente en la pantalla de inicio. Reducir el acceso funciona mejor que depender de la fuerza de voluntad.' },
  { title: 'Surfear el impulso', text: 'Un impulso sube, llega a un pico y baja, normalmente en minutos. Obsérvalo sin obedecerlo: nómbralo («esto es un impulso»), respira y espera. Esta técnica de atención plena se usa en prevención de recaídas.' },
  { title: 'Revisión HALT', text: '¿Tengo hambre, enojo, soledad o cansancio? Atiende la necesidad real en lugar de buscar una gratificación inmediata.' },
  { title: 'Retrasar 10 minutos', text: 'No decides «nunca»; decides «ahora no, en 10 minutos». Usa el temporizador del botón «Recuperar el control».' },
  { title: 'Sustitución', text: 'Ten una actividad alternativa preparada para tus horarios vulnerables: entrenar, salir, estudiar, orar.' },
  { title: 'Rendición de cuentas', text: 'Considera contarle tu objetivo a una persona de confianza o a tu iglesia. Contarlo es tu decisión: esta app no comparte nada.' },
];
export const VERSES = [
  ['1 Corintios 10:13', 'No os ha sobrevenido ninguna tentación que no sea humana; pero fiel es Dios, que no os dejará ser tentados más de lo que podéis resistir, sino que dará también juntamente con la tentación la salida, para que podáis soportar.'],
  ['Santiago 4:7', 'Someteos, pues, a Dios; resistid al diablo, y huirá de vosotros.'],
  ['Gálatas 5:16', 'Digo, pues: Andad en el Espíritu, y no satisfagáis los deseos de la carne.'],
  ['2 Timoteo 2:22', 'Huye también de las pasiones juveniles, y sigue la justicia, la fe, el amor y la paz, con los que de corazón limpio invocan al Señor.'],
  ['Salmos 119:9', '¿Con qué limpiará el joven su camino? Con guardar tu palabra.'],
  ['Proverbios 25:28', 'Como ciudad derribada y sin muro es el hombre cuyo espíritu no tiene rienda.'],
].map(([ref, text]) => ({ ref, text, version: 'RVR1960' }));

export function emptyData() {
  return { days: {}, urges: [], reasons: [], plans: [], createdAt: new Date().toISOString() };
}

// ---------- Cifrado ----------
export async function createVault(pin, data = emptyData()) {
  if (String(pin).length < 6) throw new Error('El PIN debe tener al menos 6 caracteres.');
  const salt = newSalt();
  const key = await deriveKey(String(pin), salt);
  return { vault: { salt, verifier: await makeVerifier(key), cipher: await encryptText(key, JSON.stringify(data)), savedAt: new Date().toISOString() }, key };
}
export async function openVault(vault, pin) {
  const key = await deriveKey(String(pin), vault.salt);
  if (!(await checkVerifier(key, vault.verifier))) return null;
  return { key, data: JSON.parse(await decryptText(key, vault.cipher)) };
}
export async function sealVault(vault, key, data) {
  return { ...vault, cipher: await encryptText(key, JSON.stringify(data)), savedAt: new Date().toISOString() };
}

// ---------- Estadísticas ----------
export function adStats(data, todayKey, tz) {
  const marked = Object.keys(data.days).sort();
  const isClean = k => data.days[k]?.status === 'limpio';
  // Racha actual: días limpios consecutivos hasta hoy (hoy sin marcar no rompe la racha).
  let current = 0;
  for (let k = data.days[todayKey] ? todayKey : addDays(todayKey, -1); isClean(k); k = addDays(k, -1)) current++;
  let max = 0, run = 0, prev = null;
  for (const k of marked) {
    if (isClean(k) && prev && addDays(prev, 1) === k && isClean(prev)) run++;
    else run = isClean(k) ? 1 : 0;
    max = Math.max(max, run); prev = k;
  }
  const falls = marked.filter(k => data.days[k].status === 'caida');
  const month = todayKey.slice(0, 7);
  const mDays = daysOfMonth(month).filter(k => k <= todayKey);
  const mMarked = mDays.filter(k => data.days[k]);
  const monthPct = mMarked.length ? Math.round(mMarked.filter(isClean).length / mMarked.length * 100) : null;
  const count = (list, key) => { const c = {}; for (const u of list) for (const v of [].concat(u[key] || [])) c[v] = (c[v] || 0) + 1; return Object.entries(c).sort((a, b) => b[1] - a[1]); };
  const recent = data.urges.filter(u => u.day >= addDays(todayKey, -60));
  const hours = new Array(24).fill(0);
  for (const u of recent) hours[hourOf(u.at, tz)]++;
  for (const k of falls.filter(k => k >= addDays(todayKey, -60))) if (data.days[k].at) hours[hourOf(data.days[k].at, tz)]++;
  const weekdays = new Array(7).fill(0);
  for (const k of falls) weekdays[weekdayOfKey(k)]++;
  for (const u of recent) weekdays[weekdayOfKey(u.day)]++;
  const overcome = recent.filter(u => u.outcome === 'superado').length;
  const last90 = lastNDays(todayKey, 90).filter(k => data.days[k]);
  return {
    current, max, totalClean: marked.filter(isClean).length, falls, monthPct, monthMarked: mMarked.length, monthDays: mDays.length,
    triggers: count(recent, 'triggers'), emotions: count(recent, 'emotions'), hours, weekdays,
    urges: recent.length, overcome, overcomeRate: recent.length ? Math.round(overcome / recent.length * 100) : null,
    pct90: last90.length ? Math.round(last90.filter(isClean).length / last90.length * 100) : null,
    unmarked: lastNDays(todayKey, 7).filter(k => !data.days[k]).length,
  };
}

export function monthlyHistory(data, todayKey, months = 6) {
  const out = [];
  const [y, m] = todayKey.split('-').map(Number);
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(y, m - 1 - i, 1)).toISOString().slice(0, 7);
    const ks = daysOfMonth(d).filter(k => k <= todayKey && data.days[k]);
    out.push({ month: d, pct: ks.length ? Math.round(ks.filter(k => data.days[k].status === 'limpio').length / ks.length * 100) : null, marked: ks.length });
  }
  return out;
}

// Mentor del módulo: firme, sin vergüenza ni amenazas. Siempre termina en una acción.
export function adVerdict(stats, data, todayKey) {
  const lines = [];
  const lastFall = stats.falls[stats.falls.length - 1];
  if (lastFall && lastFall >= addDays(todayKey, -1)) {
    lines.push('Un incumplimiento no elimina todo tu progreso, pero ignorar sus causas facilita que vuelvas a repetirlo.');
    lines.push(`Acción: registra qué lo desencadenó y escribe un plan «si… entonces…» para esa situación. Tu historial sigue ahí: ${stats.totalClean} días limpios en total.`);
  } else if (stats.current >= 7) {
    lines.push(`${stats.current} días seguidos. No es momento de relajarte: es cuando más fácil resulta negociar contigo mismo.`);
    lines.push('Acción: revisa tus horarios vulnerables y confirma que tu entorno sigue protegido esta noche.');
  } else if (stats.urges >= 3 && stats.triggers.length) {
    lines.push(`Tu desencadenante más frecuente es «${TRIGGERS[stats.triggers[0][0]] || stats.triggers[0][0]}» (${stats.triggers[0][1]} veces en 60 días). Deja de negociar con los hábitos que tú mismo decidiste abandonar.`);
    lines.push('Acción: elimina hoy ese desencadenante de tu entorno o crea un plan concreto para él.');
  } else {
    lines.push('No puedes permitir que unos minutos de gratificación inmediata tengan más influencia sobre tus decisiones que tus propios principios.');
    lines.push('Acción: marca el día de hoy con honestidad y, si llega un impulso, pulsa «Recuperar el control» antes de decidir.');
  }
  if (stats.unmarked >= 3) lines.push(`Llevas ${stats.unmarked} de los últimos 7 días sin registrar. Reconocer que tienes un problema no sustituye el trabajo necesario para cambiarlo.`);
  return lines;
}

// Resumen agregado (sin notas ni textos) que sólo se comparte si el usuario lo autoriza.
export function adSummary(stats) {
  return { rachaActual: stats.current, rachaMaxima: stats.max, consistenciaMes: stats.monthPct, consistencia90d: stats.pct90, impulsosRegistrados60d: stats.urges, impulsosSuperados60d: stats.overcome, caidas: stats.falls.length };
}
