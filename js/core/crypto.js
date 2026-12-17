// Cifrado local del diario espiritual y de las copias de seguridad.
// AES-GCM 256 con clave derivada por PBKDF2-SHA512 (210 000 iteraciones, recomendación OWASP).
// La frase de acceso nunca se guarda; si se olvida, el contenido cifrado no se puede recuperar.

const enc = new TextEncoder();
const dec = new TextDecoder();
const ITER = 210000;

// Base64 por bloques: expandir un arreglo grande en String.fromCharCode(...) desborda la pila
// (RangeError con copias de ~300 KB). Bloques de 32 KB (múltiplo de 3) mantienen la llamada acotada.
const CHUNK = 0x8000 - (0x8000 % 3);
export const b64 = {
  from(buf) {
    const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf.buffer ? buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) : buf);
    const parts = [];
    for (let i = 0; i < bytes.length; i += CHUNK) parts.push(btoa(String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK))));
    return parts.join('');
  },
  to(str) {
    const bin = atob(str);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  },
};

export function newSalt() { return b64.from(crypto.getRandomValues(new Uint8Array(16))); }

export async function deriveKey(passphrase, saltB64, iterations = ITER) {
  const base = await crypto.subtle.importKey('raw', enc.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: b64.to(saltB64), iterations, hash: 'SHA-512' },
    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
  );
}

export async function encryptText(key, text) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(text));
  return { iv: b64.from(iv), ct: b64.from(ct) };
}

export async function decryptText(key, { iv, ct }) {
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64.to(iv) }, key, b64.to(ct));
  return dec.decode(pt);
}

// Verificador: permite comprobar la frase sin guardarla.
export async function makeVerifier(key) { return encryptText(key, 'disciplina365-ok'); }
export async function checkVerifier(key, verifier) {
  try { return (await decryptText(key, verifier)) === 'disciplina365-ok'; } catch { return false; }
}

// Copia de seguridad cifrada completa.
export async function encryptBackup(passphrase, obj, iterations = ITER) {
  const salt = newSalt();
  const key = await deriveKey(passphrase, salt, iterations);
  const payload = await encryptText(key, JSON.stringify(obj));
  return { format: 'disciplina365-backup', version: 1, encrypted: true, salt, iterations, ...payload };
}

export async function decryptBackup(passphrase, file) {
  const key = await deriveKey(passphrase, file.salt, file.iterations || ITER);
  return JSON.parse(await decryptText(key, file));
}
