// Sincronización cifrada de extremo a extremo con el servidor opcional (requisito 8).
// - El servidor sólo recibe un bloque AES-GCM; la frase nunca sale del dispositivo.
// - Se descarga lo remoto, se fusiona con lo local (gana lo más reciente por registro; los borrados
//   son definitivos) y se sube con control de revisión. Si otro dispositivo subió antes (409), se repite.
// - Si la frase es incorrecta, NO se sube nada (no se pisa la copia remota).
// - Sin conexión no pasa nada: se reintenta al volver internet.
import { deriveKey, encryptText, decryptText, newSalt } from './crypto.js';
import { mergeDB, sanitizeDB } from './merge.js';

export class SyncError extends Error { constructor(msg, code) { super(msg); this.code = code; } }

async function api(server, path, { method = 'GET', body, fetchFn = fetch } = {}) {
  let r;
  try {
    r = await fetchFn(server.url.replace(/\/+$/, '') + path, { method, headers: { Authorization: `Bearer ${server.token}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  } catch { throw new SyncError('Sin conexión con tu servidor. Se reintentará al volver internet.', 'offline'); }
  if (r.status === 401) throw new SyncError('Este dispositivo ya no está autorizado (¿fue revocado?). Vuelve a emparejarlo.', 'auth');
  return r;
}

// Deriva la clave de sincronización con la sal del servidor (o crea una si es el primer dispositivo).
export async function syncKey(server, passphrase, { fetchFn } = {}) {
  const r = await api(server, '/v1/sync', { fetchFn });
  const remote = await r.json();
  const salt = remote.salt || newSalt();
  const key = await deriveKey(passphrase, salt);
  if (remote.blob) {
    try { await decryptText(key, JSON.parse(remote.blob)); } catch { throw new SyncError('La frase de sincronización no coincide con la de tus otros dispositivos.', 'pass'); }
  }
  return { key, salt };
}

// Campos que no deben viajar (propios de cada dispositivo).
const LOCAL_ONLY = ['rev', 'savedAt', 'quarantine'];
const strip = db => { const o = { ...db }; for (const k of LOCAL_ONLY) delete o[k]; return o; };

const hashOf = async text => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))), b => b.toString(16).padStart(2, '0')).join('');

// last = { rev, hash } de la última sincronización: si nada cambió en ningún lado no se sube nada
// (el plan gratuito de Cloudflare permite 1.000 escrituras al día).
export async function syncOnce(db, server, key, salt, { fetchFn, tries = 3, last = null } = {}) {
  for (let i = 0; i < tries; i++) {
    const remote = await (await api(server, '/v1/sync', { fetchFn })).json();
    let merged = db, stats = { added: 0, updated: 0, kept: 0, deletedKept: 0 };
    if (remote.blob) {
      let data;
      try { data = JSON.parse(await decryptText(key, JSON.parse(remote.blob))); } catch { throw new SyncError('No se pudo descifrar la copia del servidor: frase distinta o datos dañados. No se ha subido nada.', 'pass'); }
      const clean = sanitizeDB(data).db;
      const m = mergeDB(db, clean);
      merged = m.db; stats = m.stats;
      merged.quarantine = db.quarantine || [];
      merged.rev = db.rev; merged.savedAt = db.savedAt;
    }
    const plain = JSON.stringify(strip(merged));
    const hash = await hashOf(plain);
    if (remote.blob && last && last.rev === remote.rev && last.hash === hash) return { db: merged, remoteRev: remote.rev, stats, at: remote.updatedAt, hash, skipped: true };
    const blob = JSON.stringify(await encryptText(key, plain));
    const put = await api(server, '/v1/sync', { method: 'PUT', body: { baseRev: remote.rev || 0, blob, salt: remote.salt || salt }, fetchFn });
    if (put.status === 409) continue; // otro dispositivo subió entre medias: repetir con lo nuevo
    if (!put.ok) throw new SyncError(put.status === 413 ? 'Tus datos superan el tamaño máximo del servidor.' : 'El servidor rechazó la sincronización.', 'server');
    const res = await put.json();
    return { db: merged, remoteRev: res.rev, stats, at: res.updatedAt, hash };
  }
  throw new SyncError('Demasiados cambios simultáneos; se reintentará.', 'conflict');
}
