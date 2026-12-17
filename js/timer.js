// Temporizador persistente: sobrevive a recargas, cierres inesperados y bloqueo de pantalla,
// porque guarda marcas de tiempo (no cuenta segundos en memoria).
const KEY = 'd365-timer';

export function getTimer() {
  try { return JSON.parse(localStorage.getItem(KEY)) || null; } catch { return null; }
}
function set(t) { try { if (t) localStorage.setItem(KEY, JSON.stringify(t)); else localStorage.removeItem(KEY); } catch { /* almacenamiento lleno: el temporizador sigue en memoria */ } }

export function startTimer(pillar, targetMin) {
  const t = { pillar, targetMin, startedAt: Date.now(), accumulatedMs: 0, running: true };
  set(t); return t;
}
export function pauseTimer() {
  const t = getTimer(); if (!t || !t.running) return t;
  t.accumulatedMs += Date.now() - t.startedAt; t.running = false; t.startedAt = null; set(t); return t;
}
export function resumeTimer() {
  const t = getTimer(); if (!t || t.running) return t;
  t.running = true; t.startedAt = Date.now(); set(t); return t;
}
export function elapsedMs(t = getTimer(), now = Date.now()) {
  if (!t) return 0;
  return t.accumulatedMs + (t.running ? now - t.startedAt : 0);
}
export function stopTimer() {
  const t = getTimer(); if (!t) return null;
  const ms = elapsedMs(t); set(null);
  return { pillar: t.pillar, minutes: Math.round(ms / 60000), ms };
}
export function discardTimer() { set(null); }
export function fmtClock(ms) {
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return (h ? h + ':' : '') + String(m).padStart(2, '0') + ':' + String(r).padStart(2, '0');
}
