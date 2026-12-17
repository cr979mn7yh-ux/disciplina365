// Exportación de registros a CSV (sin el diario espiritual).
const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;

export function toCSV(db) {
  const rows = [['tipo', 'dia', 'compromiso', 'minutos', 'paginas', 'fuente', 'categoria', 'tema_o_tipo', 'anulado', 'creado', 'actualizado']];
  for (const a of db.activities) {
    rows.push(['actividad', a.day, a.pillar, a.minutes ?? '', a.pages ?? '', a.source, a.detail?.category || a.detail?.type || (a.detail?.kinds || []).join('+'),
      a.detail?.topic || a.detail?.book || '', a.deleted ? 'si' : 'no', a.createdAt, a.updatedAt]);
  }
  for (const s of db.screen) rows.push(['pantalla', s.day, 'distracciones', s.entertainmentMinutes, '', s.source, '', `total=${s.totalMinutes ?? ''}`, s.deleted ? 'si' : 'no', s.createdAt, s.updatedAt]);
  for (const i of db.impediments) rows.push(['impedimento', i.day, i.pillar, '', '', 'declarado', i.kind, i.note, i.deleted ? 'si' : 'no', i.createdAt, i.updatedAt]);
  for (const o of db.appOpens) rows.push(['apertura_app', o.day, o.app, '', '', o.source || 'integracion', o.decision, o.reason || '', 'no', o.at, o.updatedAt || '']);
  return '﻿' + rows.map(r => r.map(q).join(',')).join('\r\n');
}
