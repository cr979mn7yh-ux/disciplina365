// Gráficos SVG simples, sin librerías externas.
import { esc } from './util.js';
import { addDays, weekdayOfKey } from '../core/dates.js';

export function bars(data, { height = 140, max, goal, color = '#f2f2f2', fmt = v => Math.round(v), colorFn } = {}) {
  const w = Math.max(280, data.length * 28);
  const m = max ?? Math.max(1, goal || 0, ...data.map(d => d.value || 0));
  const bw = (w - 20) / data.length;
  const ch = height - 28;
  let s = `<svg class="chart" viewBox="0 0 ${w} ${height}" width="100%" preserveAspectRatio="none" role="img">`;
  if (goal) {
    const y = 6 + ch - (goal / m) * ch;
    s += `<line x1="10" x2="${w - 10}" y1="${y}" y2="${y}" stroke="#555" stroke-dasharray="4 4"/><text x="${w - 12}" y="${y - 3}" text-anchor="end">meta ${goal}</text>`;
  }
  data.forEach((d, i) => {
    const v = d.value ?? 0;
    const bh = (v / m) * ch;
    const x = 10 + i * bw + bw * 0.18;
    const fill = colorFn ? colorFn(d) : color;
    if (d.value == null) s += `<rect x="${x}" y="${6 + ch - 2}" width="${bw * 0.64}" height="2" fill="#333"/>`;
    else s += `<rect x="${x}" y="${6 + ch - bh}" width="${bw * 0.64}" height="${Math.max(1, bh)}" rx="2" fill="${fill}"><title>${esc(d.label)}: ${fmt(v)}</title></rect>`;
    if (data.length <= 31) s += `<text x="${x + bw * 0.32}" y="${height - 6}" text-anchor="middle">${esc(d.short ?? d.label)}</text>`;
  });
  return s + '</svg>';
}

export function line(data, { height = 140, color = '#f2f2f2', goal } = {}) {
  const pts = data.filter(d => d.value != null);
  const w = 600;
  if (pts.length < 2) return '<p class="muted small">Aún no hay suficientes datos para este gráfico.</p>';
  const m = Math.max(1, goal || 0, ...pts.map(d => d.value));
  const ch = height - 24;
  const xy = data.map((d, i) => d.value == null ? null : [10 + (i * (w - 20)) / (data.length - 1), 6 + ch - (d.value / m) * ch]);
  let path = '', pen = false;
  for (const p of xy) { if (!p) { pen = false; continue; } path += `${pen ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)} `; pen = true; }
  let s = `<svg class="chart" viewBox="0 0 ${w} ${height}" width="100%" preserveAspectRatio="none">`;
  if (goal) { const y = 6 + ch - (goal / m) * ch; s += `<line x1="10" x2="${w - 10}" y1="${y}" y2="${y}" stroke="#555" stroke-dasharray="4 4"/><text x="${w - 12}" y="${y - 3}" text-anchor="end">límite ${goal}</text>`; }
  s += `<path d="${path}" fill="none" stroke="${color}" stroke-width="2"/>`;
  s += `<text x="10" y="${height - 4}">${esc(data[0].label)}</text><text x="${w - 10}" y="${height - 4}" text-anchor="end">${esc(data[data.length - 1].label)}</text>`;
  return s + '</svg>';
}

// Mapa de calor anual: columnas = semanas, filas = días (domingo a sábado).
export function heatmap(year, scoreOf, todayKey) {
  const start = `${year}-01-01`;
  const pad = weekdayOfKey(start);
  let cells = '';
  for (let i = 0; i < pad; i++) cells += '<i class="empty"></i>';
  for (let k = start; k.startsWith(String(year)); k = addDays(k, 1)) {
    let cls = '';
    if (k <= todayKey) {
      const s = scoreOf(k);
      if (s) cls = s.complete ? 's4' : s.score >= 80 ? 's3' : s.score >= 40 ? 's2' : 's1';
    }
    cells += `<i class="${cls}" title="${k}${cls ? '' : ' · sin datos'}"></i>`;
  }
  return `<div class="heatmap">${cells}</div>
  <div class="legend"><span>Sin datos</span><i style="background:#1a1a1a"></i><i style="background:#5c1d1d"></i><span>0-39</span><i style="background:#3a3a3a"></i><span>40-79</span><i style="background:#166534"></i><span>80-99</span><i style="background:#22c55e"></i><span>Completo</span></div>`;
}
