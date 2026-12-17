// Mentor con Claude (opcional). Sólo se usa para análisis complejos y conversación.
// La clave de API se guarda únicamente en este dispositivo y las solicitudes van directo
// de tu navegador a la API de Anthropic, sin servidores intermedios.
import Anthropic from '../vendor/anthropic.js';
import { MENTOR_SYSTEM_PROMPT, AUTODOMINIO_PROMPT } from './core/mentor.js';

// Dónde vive la clave (elige Edwin en Ajustes):
// - 'local': en este navegador (cómodo; cualquiera con acceso al dispositivo desbloqueado o un script
//   malicioso en la página podría leerla).
// - 'session': sólo mientras la app está abierta; al cerrarla hay que pegarla otra vez.
// - 'encrypted': cifrada con una frase (AES-GCM); se desbloquea por sesión y nunca se guarda en claro.
import { deriveKey, encryptText, decryptText, newSalt } from './core/crypto.js';
import { serverConfig, proxyActive } from './server.js';
const KEY_LS = 'd365-anthropic-key';
const KEY_ENC = 'd365-anthropic-key-enc';
const KEY_SS = 'd365-anthropic-key-session';
let unlocked = '';
export function keyMode() {
  if (localStorage.getItem(KEY_ENC)) return 'encrypted';
  if (localStorage.getItem(KEY_LS)) return 'local';
  if (sessionStorage.getItem(KEY_SS)) return 'session';
  return 'none';
}
export const keyLocked = () => keyMode() === 'encrypted' && !unlocked && !proxyActive();
export const getApiKey = () => localStorage.getItem(KEY_LS) || sessionStorage.getItem(KEY_SS) || unlocked || '';
export const hasApiKey = () => keyMode() !== 'none' || proxyActive();
export async function setApiKey(k, mode = 'local', pass = '') {
  localStorage.removeItem(KEY_LS); localStorage.removeItem(KEY_ENC); sessionStorage.removeItem(KEY_SS); unlocked = '';
  if (!k) return;
  k = k.trim();
  if (mode === 'session') sessionStorage.setItem(KEY_SS, k);
  else if (mode === 'encrypted') {
    if ((pass || '').length < 8) throw new Error('La frase debe tener al menos 8 caracteres.');
    const salt = newSalt();
    const c = await encryptText(await deriveKey(pass, salt), k);
    localStorage.setItem(KEY_ENC, JSON.stringify({ salt, ...c }));
    unlocked = k;
  } else localStorage.setItem(KEY_LS, k);
}
export async function unlockApiKey(pass) {
  const blob = JSON.parse(localStorage.getItem(KEY_ENC) || 'null');
  if (!blob) throw new Error('No hay clave cifrada.');
  try { unlocked = await decryptText(await deriveKey(pass, blob.salt), blob); } catch { throw new Error('Frase incorrecta.'); }
}
export const lockApiKey = () => { unlocked = ''; };

const FALLBACK_MODELS = new Set(['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-fable-5-2']);

export async function askMentor({ model = 'claude-opus-5-5', system, summary, journal, history = [], question, onText, maxTokens = 4000 }) {
  const srv = proxyActive() ? serverConfig() : null;
  const apiKey = srv ? 'proxy' : getApiKey();
  if (!apiKey) throw new Error(keyLocked() ? 'Desbloquea tu clave con tu frase en Ajustes.' : 'Configura tu clave de API de Anthropic en Ajustes para conversar con el mentor de IA.');
  // Con el servidor propio la clave real nunca está en el dispositivo: el proxy la añade.
  const client = srv ? new Anthropic({ apiKey, baseURL: srv.url, defaultHeaders: { Authorization: `Bearer ${srv.token}` }, dangerouslyAllowBrowser: true, maxRetries: 1 })
    : new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
  let data = `DATOS REALES REGISTRADOS (JSON agregado generado por la app; null = sin datos):\n${JSON.stringify(summary)}`;
  if (journal) data += `\n\nDIARIO ESPIRITUAL (compartido voluntariamente por Edwin; trátalo con respeto y privacidad):\n${journal}`;
  const params = {
    model,
    max_tokens: maxTokens,
    // El prompt lo construye siempre el Mentor Personality Engine; el de respaldo sólo se usa si falta.
    system: system || MENTOR_SYSTEM_PROMPT + (summary.autodominio ? AUTODOMINIO_PROMPT : ''),
    output_config: { effort: 'medium' },
    messages: [...history, { role: 'user', content: `${data}\n\nPREGUNTA DE EDWIN: ${question}` }],
  };
  if (FALLBACK_MODELS.has(model)) { params.betas = ['server-side-fallback-2026-07-01']; params.fallbacks = 'default'; }
  try {
    const stream = client.beta.messages.stream(params);
    if (onText) stream.on('text', onText);
    const msg = await stream.finalMessage();
    if (msg.stop_reason === 'refusal') return { text: 'El modelo declinó responder esta consulta. Reformúlala.', refused: true, usage: msg.usage, model: msg.model };
    const text = msg.content.filter(b => b.type === 'text').map(b => b.text).join('');
    return { text, usage: msg.usage, model: msg.model, truncated: msg.stop_reason === 'max_tokens' };
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) throw new Error('La clave de API no es válida o fue revocada. Revísala en Ajustes.');
    if (srv && e instanceof Anthropic.APIError && e.status === 402) throw new Error('Presupuesto mensual de tu servidor agotado.');
    if (e instanceof Anthropic.PermissionDeniedError) throw new Error('La clave no tiene permiso o el límite de gasto de tu Consola se alcanzó.');
    if (e instanceof Anthropic.RateLimitError) throw new Error('Límite de uso de la API alcanzado. Intenta en unos minutos.');
    if (e instanceof Anthropic.APIConnectionError) throw new Error('Sin conexión con Claude. El registro de hábitos sigue funcionando sin internet.');
    if (e instanceof Anthropic.APIError) throw new Error(`Error de la API (${e.status}). Inténtalo más tarde.`); // sin volcar detalles internos
    throw e;
  }
}
