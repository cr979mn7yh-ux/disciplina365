// Mentor con Claude (opcional). Sólo se usa para análisis complejos y conversación.
// La clave de API se guarda únicamente en este dispositivo y las solicitudes van directo
// de tu navegador a la API de Anthropic, sin servidores intermedios.
import Anthropic from '../vendor/anthropic.js';
import { MENTOR_SYSTEM_PROMPT, AUTODOMINIO_PROMPT } from './core/mentor.js';

const KEY_LS = 'd365-anthropic-key';
export const getApiKey = () => localStorage.getItem(KEY_LS) || '';
export const setApiKey = k => (k ? localStorage.setItem(KEY_LS, k.trim()) : localStorage.removeItem(KEY_LS));

const FALLBACK_MODELS = new Set(['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-fable-5-2']);

export async function askMentor({ model = 'claude-opus-5-5', system, summary, journal, history = [], question, onText }) {
  const apiKey = getApiKey();
  if (!apiKey) throw new Error('Configura tu clave de API de Anthropic en Ajustes para conversar con el mentor de IA.');
  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
  let data = `DATOS REALES REGISTRADOS (JSON agregado generado por la app; null = sin datos):\n${JSON.stringify(summary)}`;
  if (journal) data += `\n\nDIARIO ESPIRITUAL (compartido voluntariamente por Edwin; trátalo con respeto y privacidad):\n${journal}`;
  const params = {
    model,
    max_tokens: 8000,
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
    if (msg.stop_reason === 'refusal') return { text: 'El modelo declinó responder esta consulta. Reformúlala.', refused: true };
    const text = msg.content.filter(b => b.type === 'text').map(b => b.text).join('');
    return { text, usage: msg.usage, model: msg.model };
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) throw new Error('La clave de API no es válida. Revísala en Ajustes.');
    if (e instanceof Anthropic.RateLimitError) throw new Error('Límite de uso de la API alcanzado. Intenta en unos minutos.');
    if (e instanceof Anthropic.APIConnectionError) throw new Error('Sin conexión con Claude. El registro de hábitos sigue funcionando sin internet.');
    if (e instanceof Anthropic.APIError) throw new Error(`Error de la API (${e.status}): ${e.message}`);
    throw e;
  }
}
