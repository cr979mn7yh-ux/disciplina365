// Cliente del servidor opcional (server/worker.js). La configuración vive sólo en este dispositivo
// (localStorage) y nunca se exporta ni se sincroniza: cada dispositivo tiene su propio token.
import { kvGet, kvPut } from './db.js';
import { syncKey, syncOnce } from './core/sync.js';

const LS = 'd365-server';
export function serverConfig() { try { return JSON.parse(localStorage.getItem(LS)) || null; } catch { return null; } }
function saveConfig(c) { try { if (c) localStorage.setItem(LS, JSON.stringify(c)); else localStorage.removeItem(LS); } catch { /* almacenamiento lleno */ } }
export const proxyActive = () => { const c = serverConfig(); return !!(c?.token && c.proxy); };

function checkUrl(url) {
  const u = new URL(url);
  if (u.protocol !== 'https:') throw new Error('La dirección del servidor debe empezar por https://');
  return u.origin;
}
async function call(path, { method = 'GET', body, token, url } = {}) {
  const c = serverConfig();
  const r = await fetch((url || c.url) + path, { method, headers: { Authorization: `Bearer ${token || c.token}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || `Error ${r.status}`);
  return data;
}

export async function pairDevice(url, adminToken, name) {
  const origin = checkUrl(url);
  const d = await call('/v1/pair', { method: 'POST', url: origin, token: adminToken, body: { name } });
  const health = await call('/v1/health', { url: origin, token: d.token });
  saveConfig({ url: origin, token: d.token, deviceId: d.id, name: d.name, sync: false, push: false, proxy: false, features: health });
  return serverConfig();
}

export async function enableSync(passphrase) {
  const c = serverConfig();
  if ((passphrase || '').length < 10) throw new Error('Usa una frase de sincronización de al menos 10 caracteres (la misma en todos tus dispositivos).');
  const { key, salt } = await syncKey(c, passphrase);
  await kvPut('sync-key', { key, salt });
  saveConfig({ ...c, sync: true });
}

let running = null;
// Devuelve { db, stats } o lanza SyncError. Nunca se ejecutan dos a la vez.
export async function runSync(db) {
  const c = serverConfig();
  if (!c?.sync) return null;
  if (running) return running;
  running = (async () => {
    const k = await kvGet('sync-key');
    if (!k?.key) throw new Error('Falta la frase de sincronización en este dispositivo.');
    try {
      const res = await syncOnce(db, c, k.key, k.salt, { last: c.last || null });
      saveConfig({ ...serverConfig(), lastSync: new Date().toISOString(), pending: false, lastError: null, last: { rev: res.remoteRev, hash: res.hash } });
      return res;
    } catch (e) {
      saveConfig({ ...serverConfig(), pending: true, lastError: e.message });
      throw e;
    }
  })().finally(() => { running = null; });
  return running;
}

export async function enablePush(schedule) {
  const c = serverConfig();
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) throw new Error('Este navegador no admite avisos push. En iPhone hace falta iOS 16.4 o posterior y abrir la app desde la pantalla de inicio.');
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('No diste permiso de notificaciones. Puedes activarlo en Ajustes del iPhone → Notificaciones.');
  const { publicKey } = await call('/v1/vapid');
  if (!publicKey) throw new Error('El servidor no tiene configurados los avisos push.');
  const reg = await navigator.serviceWorker.ready;
  const raw = Uint8Array.from(atob(publicKey.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((publicKey.length + 3) % 4)), ch => ch.charCodeAt(0));
  const sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: raw });
  await updatePushSchedule(schedule, sub);
  saveConfig({ ...serverConfig(), push: true });
}
export async function updatePushSchedule(schedule, sub = null) {
  const reg = await navigator.serviceWorker.ready;
  sub = sub || await reg.pushManager.getSubscription();
  if (!sub) return;
  await kvPut('push-plan', schedule); // textos y metas se quedan aquí, para el service worker
  await call('/v1/push', { method: 'PUT', body: { subscription: sub.toJSON(), schedule: schedule.map(s => ({ at: s.at, days: s.days })) } });
}
export async function disablePush() {
  try { await call('/v1/push', { method: 'DELETE' }); } catch { /* ya no existe */ }
  try { const reg = await navigator.serviceWorker.ready; await (await reg.pushManager.getSubscription())?.unsubscribe(); } catch { /* nada */ }
  saveConfig({ ...serverConfig(), push: false });
}
export const setProxy = on => saveConfig({ ...serverConfig(), proxy: !!on });
export const listDevices = () => call('/v1/devices');
export const revokeDevice = (id, adminToken) => call(`/v1/devices/${encodeURIComponent(id)}`, { method: 'DELETE', token: adminToken || undefined });
export const serverSpend = () => call('/v1/spend');
export async function disconnect() {
  try { await disablePush(); } catch { /* nada */ }
  await kvPut('sync-key', null).catch(() => {});
  saveConfig(null);
}
