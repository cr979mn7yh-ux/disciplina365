// Control de gasto de la API (auditoría externa, requisito 5).
// Precios por millón de tokens (USD) publicados por Anthropic; se usan para estimar, no para facturar.
// El límite que de verdad no se puede saltar es el de la Consola de Anthropic (límite de gasto del workspace).
import { addRecord } from './ops.js';

export const PRICES = {
  'claude-opus-5-5': { in: 4, out: 20 },
  'claude-sonnet-5-5': { in: 2, out: 10 },
  'claude-haiku-5-5': { in: 0.10, out: 0.50 },
  'claude-fable-5-2': { in: 8, out: 40 },
};
const priceOf = model => PRICES[model] || PRICES['claude-opus-5-5'];
export const costOf = (model, input, output) => (input * priceOf(model).in + output * priceOf(model).out) / 1e6;
export const estimateTokens = chars => Math.ceil(chars / 3.5);

export const budgetOf = db => ({ monthlyUSD: 5, dailyRequests: 30, maxOutputTokens: 4000, minSecondsBetween: 5, regenerations: 0, ...(db.settings.mentor?.budget || {}) });

export function spendSummary(db, todayKey) {
  const month = todayKey.slice(0, 7);
  const rows = (db.spend || []).filter(r => !r.deleted);
  const m = rows.filter(r => r.day?.slice(0, 7) === month);
  return {
    month, monthUSD: m.reduce((t, r) => t + (r.usd || 0), 0), monthCalls: m.length,
    todayCalls: rows.filter(r => r.day === todayKey).length,
    lastAt: rows.map(r => r.at).sort().pop() || null,
    totalUSD: rows.reduce((t, r) => t + (r.usd || 0), 0),
  };
}

// Antes de llamar: ¿cabe en el presupuesto? Devuelve { ok, reason, estimateUSD, maxTokens }.
export function checkBudget(db, todayKey, { model, promptChars, now = new Date() }) {
  const b = budgetOf(db), s = spendSummary(db, todayKey);
  const maxTokens = Math.max(1024, Math.min(16000, Number(b.maxOutputTokens) || 4000));
  const estimateUSD = costOf(model, estimateTokens(promptChars), maxTokens); // peor caso
  if (s.todayCalls >= b.dailyRequests) return { ok: false, reason: `Límite diario alcanzado (${b.dailyRequests} consultas). Se reinicia mañana o cámbialo en Ajustes.`, estimateUSD, maxTokens };
  if (s.lastAt && (now - new Date(s.lastAt)) / 1000 < b.minSecondsBetween) return { ok: false, reason: 'Espera unos segundos entre consultas.', estimateUSD, maxTokens };
  if (s.monthUSD + estimateUSD > b.monthlyUSD) return { ok: false, reason: `Presupuesto mensual agotado: llevas ${s.monthUSD.toFixed(2)} de ${b.monthlyUSD} USD este mes (esta consulta podría costar hasta ${estimateUSD.toFixed(3)}).`, estimateUSD, maxTokens };
  return { ok: true, reason: '', estimateUSD, maxTokens };
}

export function recordSpend(db, todayKey, { model, usage, purpose = 'chat', ok = true, error = null }) {
  const input = (usage?.input_tokens || 0) + (usage?.cache_creation_input_tokens || 0) + (usage?.cache_read_input_tokens || 0);
  const output = usage?.output_tokens || 0;
  return addRecord(db, 'spend', { day: todayKey, at: new Date().toISOString(), model, input, output, usd: Math.round(costOf(model, input, output) * 1e5) / 1e5, purpose, ok, error: error ? String(error).slice(0, 120) : null });
}
