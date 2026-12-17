// Vistas de la segunda fase: panel ampliado, planificador, modo estricto, tiempo, futuro, diario,
// AUTODOMINIO y «Recuperar el control». Todo texto del usuario pasa por esc().
import { esc, pill, srcPill } from './util.js';
import { bars } from './charts.js';
import { PILLARS, PILLAR_INFO, EXCUSE_KINDS, CIRCUMSTANCES, JOURNAL_TYPES, SPIRITUAL_TYPES } from '../core/model.js';
import { scoreDay } from '../core/scoring.js';
import { streaks, PROTOCOL } from '../core/streaks.js';
import { dailyReport, periodStats } from '../core/reports.js';
import { dailyVerdict, distractionWarning } from '../core/mentor.js';
import { detectInterventions, abandonmentSignals, recoveryLevel, promiseStats, excusePatterns } from '../core/engine.js';
import { planDay, nextAction, toHM, toMin, busyBlocks, wakeFor, wakePlanFinalDay } from '../core/planner.js';
import { timeAudit, opportunityCost, futureScenarios, HORIZONS } from '../core/insights.js';
import { adStats, adVerdict, monthlyHistory, TRIGGERS, EMOTIONS, ALTERNATIVES, STRATEGIES, VERSES as AD_VERSES } from '../core/autodominio.js';
import { addDays, lastNDays, hhmm, weekdayOfKey, daysOfMonth, humanMonth } from '../core/dates.js';
import { verseOfDay } from '../core/bible.js';
import { getTimer, elapsedMs, fmtClock } from '../timer.js';
import { today } from '../app.js';
import { mentorFor, verdictFor } from './mentorui.js';

const DOW = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const DOWL = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const fmtAmount = (p, v) => (p === 'reading' ? `${Math.round(v)} pág` : hhmm(v));
const barCls = s => (s === 'cumplido' ? 'ok' : s === 'incumplido' ? 'bad' : '');
export const nowMin = S => { const p = new Intl.DateTimeFormat('en-GB', { timeZone: S.db.settings.tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date()).split(':'); return Number(p[0]) * 60 + Number(p[1]); };

function verseBox(v) { return `<div class="verse-box"><p>«${esc(v.text)}»</p><div class="small muted">${esc(v.ref)} · ${esc(v.version)}</div></div>`; }

function scoreBlock(s) {
  const color = s.complete ? 'var(--ok)' : s.score < 60 ? 'var(--bad)' : 'var(--text)';
  return `<div class="score"><div class="ring" style="--p:${s.score};--c:${color}"><div>${s.score}</div></div>
    <div><div style="font-weight:650">${esc(s.classification.label)}</div>
    <div class="small muted">Mide el cumplimiento de hábitos, no tu valor ni tu relación con Dios.</div>
    ${s.failed.length ? `<div class="small bad" style="margin-top:6px">Incumplido: ${s.failed.map(p => PILLAR_INFO[p].short).join(', ')}</div>` : ''}
    ${s.minimal?.length ? `<div class="small muted">Mínimo de recuperación: ${s.minimal.map(p => PILLAR_INFO[p].short).join(', ')} (no es cumplimiento completo)</div>` : ''}
    ${s.pendingVerification ? '<div class="small muted" style="margin-top:4px">Distracciones: pendiente de verificación (15 pts no otorgados)</div>' : ''}
    ${s.capped ? '<div class="small muted">Clasificación limitada por obligaciones sin cumplir o sin verificar.</div>' : ''}</div></div>`;
}

export function interventionCard(iv) {
  return `<div class="card bad stack"><div class="row between"><h3>Intervención</h3><span class="pill bad">${'●'.repeat(iv.severity)}</span></div>
    <div><b>${esc(iv.behavior)}</b></div>
    <div class="small"><span class="muted">Evidencia:</span><ul>${iv.evidence.map(e => `<li>${esc(e)}</li>`).join('')}</ul></div>
    ${iv.steps?.contradiccion ? `<div class="small"><span class="muted">Contradicción:</span> ${esc(iv.steps.contradiccion)}</div>` : ''}
    <div class="small"><span class="muted">Consecuencia:</span> ${esc(iv.consequence)}</div>
    ${iv.steps?.principio ? `<div class="small"><span class="muted">Principio ${esc(iv.steps.principio.id)}:</span> ${esc(iv.steps.principio.text)}</div>` : ''}
    ${iv.steps?.pregunta ? `<div style="font-style:italic">${esc(iv.steps.pregunta)}</div>` : ''}
    <div class="small"><span class="muted">Compromiso:</span> ${esc(iv.commitment)}</div>
    <div><span class="muted small">Acción inmediata:</span><div style="font-weight:600">${esc(iv.action)}</div></div>
    <div class="row"><button class="okb sm" data-act="iv-accept" data-key="${esc(iv.key)}">Me comprometo y lo hago ahora</button>
    ${iv.pillar ? `<button class="sm" data-act="timer-start" data-pillar="${iv.pillar}" data-target="">Iniciar ${esc(PILLAR_INFO[iv.pillar].short)}</button>` : ''}</div></div>`;
}

function pillarMini(S, s, p) {
  const t = getTimer(); const running = t?.pillar === p;
  const link = p === 'god' ? '#/dios' : `#/p/${p}`;
  return `<div class="card ${s.status === 'cumplido' ? 'ok' : ''}" style="padding:14px">
    <div class="row between"><a href="${link}" style="text-decoration:none"><h3>${esc(PILLAR_INFO[p].name)}</h3></a>${pill(s.status)}</div>
    <div class="row between" style="margin:6px 0"><div class="kpi" style="font-size:1.35rem">${fmtAmount(p, s.amount)}</div><div class="muted small">/ ${fmtAmount(p, s.goal)}</div></div>
    <div class="bar ${barCls(s.status)}"><i style="width:${Math.round(s.progress * 100)}%"></i></div>
    <div class="row" style="margin-top:10px">${p !== 'reading' ? (running ? `<a class="btn sm" href="${link}">⏱ <span data-clock>${fmtClock(elapsedMs(t))}</span></a>` : `<button class="sm" data-act="timer-start" data-pillar="${p}" data-target="${s.goal}">Iniciar</button>`) : ''}
    <a class="btn sm" href="${link}">Registrar</a>${srcPill(s.source)}</div></div>`;
}

// ---------- Panel principal ----------
export function home(S) {
  const t = today();
  const s = scoreDay(S.db, t);
  const rep = dailyReport(S.db, t);
  const rl = recoveryLevel(S.db, t);
  const st = streaks(S.db, t);
  const nm = nowMin(S);
  const next = nextAction(S.db, t, nm);
  const ivs = detectInterventions(S.db, t, Math.floor(nm / 60));
  const ab = abandonmentSignals(S.db, t);
  const week = lastNDays(t, 7).map(k => scoreDay(S.db, k));
  const productive = PILLARS.filter(p => p !== 'reading').reduce((a, p) => a + s.pillars[p].amount, 0);
  const pending = PILLARS.filter(p => !['cumplido', 'justificado'].includes(s.pillars[p].status));
  const checkin = S.db.checkins.filter(c => !c.deleted && c.day === t).slice(-1)[0];
  const verdict = verdictFor(S, rep, { fails: rl.fails, goodDay: checkin?.mood === 'bueno', weekImpediments: periodStats(S.db, lastNDays(t, 7)).impediments.length });
  const M = mentorFor(S);
  const d = s.distraction;
  const strict = S.db.settings.strict.enabled;
  const godFirst = s.pillars.god.status !== 'cumplido' && nm < 12 * 60;
  const proto = PROTOCOL[rl.level];
  return `
  ${godFirst ? `<div class="banner neutral"><div class="row between"><div><b>Dios primero.</b> <span class="muted">Antes de cualquier red social, tu primer tiempo consciente es para Dios.</span></div><a class="btn primary sm" href="#/manana">Comenzar</a></div></div>` : ''}
  ${ab.alert ? `<div class="banner section"><b>Señales de abandono detectadas.</b><ul class="small">${ab.signals.map(x => `<li>${esc(x.text)}</li>`).join('')}</ul><div class="small">Este es el punto en el que sueles dejar las cosas. Acción: completa hoy el mínimo de cada pilar y revisa el planificador.</div></div>` : ''}
  ${proto ? `<div class="banner section"><div class="row between"><b>${esc(proto.title)}</b><span class="pill bad">${rl.fails} día(s) sin constancia</span></div><ol class="small">${proto.steps.map(x => `<li>${esc(x)}</li>`).join('')}</ol></div>` : ''}
  <div class="grid g2 section">
    <div class="card">${scoreBlock(s)}</div>
    <div class="card stack">
      <div class="row between"><h3>Próxima actividad</h3>${strict ? '<span class="pill">Modo Estricto</span>' : ''}</div>
      ${next ? `<div class="row between"><div><div style="font-size:1.15rem;font-weight:650">${esc(next.name)}</div><div class="small muted">${next.from != null ? `${toHM(next.from)}–${toHM(next.to)}${next.kind === 'minimo' ? ' · sólo cabe el mínimo' : ''}` : 'Sin hueco en tu horario: hazlo ahora'}</div></div>
        ${next.pillar !== 'reading' ? `<button class="primary sm" data-act="timer-start" data-pillar="${next.pillar}" data-target="${s.pillars[next.pillar].goal}">Empezar ahora</button>` : `<a class="btn primary sm" href="#/p/reading">Registrar</a>`}</div>` : '<div class="ok">Todos los compromisos de hoy están cumplidos.</div>'}
      <div class="row between small"><span class="muted">Pendientes</span><b>${pending.length}</b></div>
      <div class="row between small"><span class="muted">Tiempo productivo registrado</span><b>${hhmm(productive)}</b></div>
      <div class="row between small"><span class="muted">Racha completa / constancia</span><b>${st.all.current} / ${st.constancia.current} <span class="dim">(máx. ${st.all.max})</span></b></div>
      <div class="row between small"><span class="muted">Consistencia semanal</span><b>${week.filter(x => x.consistent).length}/7 días</b></div>
      <a class="small" href="#/plan">Ver el plan de hoy →</a>
    </div>
  </div>
  <div class="grid g4 section">${PILLARS.map(p => pillarMini(S, s.pillars[p], p)).join('')}</div>
  <div class="card section ${d.status === 'incumplido' ? 'bad' : d.status === 'cumplido' ? 'ok' : ''}">
    <div class="row between"><h3>Control de distracciones</h3>${pill(d.status)}</div>
    ${d.minutes == null ? '<p class="small muted">Sin datos del teléfono hoy: pendiente de verificación.</p>'
      : `<div class="row between"><div class="kpi">${hhmm(d.minutes)}</div><div class="small muted">límite ${d.limit} min${d.total != null ? ` · pantalla total ${hhmm(d.total)}` : ''}</div></div>
      <div class="bar ${d.minutes > d.limit ? 'bad' : 'ok'}" style="margin-top:8px"><i style="width:${Math.min(100, d.minutes / d.limit * 100)}%"></i></div>`}
    <div class="row" style="margin-top:10px"><a class="btn sm" href="#/telefono">Registrar</a>${rep.opens ? `<span class="small muted">${rep.opens} aperturas interceptadas · ${rep.unlocks} desbloqueos</span>` : ''}</div></div>
  ${ivs.length ? `<div class="grid g2 section">${ivs.map(iv => interventionCard(M.confront(iv))).join('')}</div>` : ''}
  <div class="card section mentor ${s.complete ? 'okm' : ''}"><h3>Evaluación del mentor</h3>${verdict.map(l => `<p>${esc(l)}</p>`).join('')}
    ${rep.actions.length ? `<p class="small"><b>Siguiente acción:</b> ${esc(rep.actions[0])}</p>` : ''}</div>
  <div class="grid g2 section">
    <div class="card"><h3>¿Cómo va tu día?</h3><div class="row">${Object.entries(CIRCUMSTANCES).map(([k, v]) => `<button class="sm ${checkin?.mood === k ? 'primary' : ''}" data-act="checkin" data-mood="${k}">${esc(v)}</button>`).join('')}</div>
      <p class="small muted">Sirve para ver si buscas a Dios sólo en los días difíciles y para activar los mínimos si declaras un día difícil.</p>
      ${s.hardDay ? '<span class="pill">Día difícil declarado: mínimos de recuperación activos</span>' : `<details><summary class="small">Declarar día excepcionalmente difícil</summary><form data-form="hardday" class="row" style="margin-top:8px"><input name="reason" placeholder="Motivo concreto" style="flex:1" required><button type="submit" class="sm">Declarar</button></form><p class="small dim">El mínimo mantiene la constancia, pero nunca cuenta como cumplimiento completo.</p></details>`}</div>
    <div class="card stack"><h3>Recuperar el control</h3><p class="small muted">Para cuando un impulso intente decidir por ti.</p><a class="btn" href="#/control">Recuperar el control</a></div>
  </div>
  <div class="card section"><h3>Versículo del día</h3>${verseBox(verseOfDay(t))}</div>
  <div class="row section"><a class="btn" href="#/manana">Rutina de mañana</a><a class="btn" href="#/noche">Revisión nocturna</a><a class="btn" href="#/diario">Diario</a></div>`;
}

// ---------- Más ----------
export function more() {
  const items = [
    ['#/plan', 'Planificador y horario', 'Bloques reales de tu día, calendario semanal, exportación al calendario'],
    ['#/telefono', 'Teléfono y distracciones', 'Tiempo de pantalla, aperturas interceptadas, advertencias'],
    ['#/estricto', 'Modo Disciplina Estricta', 'Restricciones voluntarias, concentración, excepciones'],
    ['#/tiempo', 'Auditoría de tu tiempo', 'Cómo usas tu vida y el coste de oportunidad'],
    ['#/futuro', 'Tu futuro según tus acciones', 'Esfuerzo acumulado a 30 días… 10 años'],
    ['#/diario', 'Diario personal y espiritual', 'Privado; tú decides qué ve el mentor'],
    ['#/autodominio', 'Autodominio', 'Módulo privado protegido con PIN'],
    ['#/mentor/config', 'Personalidad del mentor', 'Identidad, intensidad (nivel 3 por defecto) y reglas'],
    ['#/mentor/biblioteca', 'Biblioteca del Mentor', 'Videos, transcripciones y notas sobre su filosofía'],
    ['#/promesas', 'Promesas y excusas', 'Lo que te prometiste y lo que hiciste'],
    ['#/progreso', 'Progreso', 'Calendario anual, rachas y gráficos'],
    ['#/historial', 'Historial de modificaciones', 'Correcciones y cambios de objetivos'],
    ['#/atajos', 'Configurar iPhone', 'Atajos, Tiempo en pantalla y Enfoque'],
    ['#/ajustes', 'Ajustes', 'Objetivos, datos, copias, privacidad'],
  ];
  return `<h1>Más</h1><div class="grid g2 section">${items.map(([h, t, d]) => `<a class="card" href="${h}" style="text-decoration:none"><b>${esc(t)}</b><div class="small muted">${esc(d)}</div></a>`).join('')}</div>`;
}

// ---------- Planificador ----------
function wakeCard(S) {
  const st = S.db.settings, wp = st.wakePlan, q = S.params || {};
  const v = (k, d) => esc(q[k] || d);
  const t = today();
  const finalDay = wakePlanFinalDay(st);
  return `<form class="card stack" data-form="wake-plan"><h3>Despertar progresivo</h3>
    <p class="small muted">${wp ? `Mañana (${esc(addDays(t, 1))}) te levantas a las <b>${esc(wakeFor(st, addDays(t, 1)))}</b>. Llegas a las ${esc(wp.target)} el ${esc(finalDay || '')}.` : 'Baja la hora de despertar poco a poco en vez de exigirte el cambio de golpe. Todo el plan (y las alertas del Calendario) se ajusta solo cada semana.'}</p>
    <div class="row"><label class="stack small" style="flex:1">Hasta entonces me levanto a<input name="now" type="time" value="${v('hoy', st.wakeTime)}"></label>
      <label class="stack small" style="flex:1">Empiezo con<input name="start" type="time" value="${v('inicio', wp?.start || st.wakeTime)}"></label></div>
    <div class="row"><label class="stack small" style="flex:1">A partir del<input name="startDay" type="date" value="${v('desde', wp?.startDay || addDays(t, 1))}"></label>
      <label class="stack small" style="flex:1">Meta<input name="target" type="time" value="${v('meta', wp?.target || st.wakeTime)}"></label></div>
    <div class="row"><label class="stack small" style="flex:1">Bajar (min)<input name="step" type="number" min="5" max="60" value="${v('paso', wp?.step || 15)}"></label>
      <label class="stack small" style="flex:1">Cada (días)<input name="everyDays" type="number" min="1" max="30" value="${v('cada', wp?.everyDays || 7)}"></label></div>
    <div class="row"><button type="submit" class="primary">Guardar y crear alertas</button>${wp ? '<button class="ghost" data-act="wake-plan-off">Quitar plan</button>' : ''}</div>
  </form>`;
}

export function plan(S) {
  const t = today();
  const st = S.db.settings;
  const nm = nowMin(S);
  const p = planDay(S.db, t, { nowMin: nm });
  const pFull = planDay(S.db, t);
  const days = Array.from({ length: 7 }, (_, i) => addDays(t, i));
  const start = Math.min(...days.map(d => toMin(wakeFor(st, d)))), end = Math.max(toMin(st.sleepTime), start + 60);
  const scale = m => ((m - start) / (end - start) * 100).toFixed(2);
  const col = d => {
    const pl = planDay(S.db, d);
    const cells = [
      ...busyBlocks(st, d).map(b => `<div style="position:absolute;left:2px;right:2px;top:${scale(Math.max(start, b.from))}%;height:${scale(Math.min(end, b.to)) - scale(Math.max(start, b.from))}%;background:#262626;border-radius:4px;font-size:9px;padding:2px;color:#888;overflow:hidden">${esc(b.label)}</div>`),
      ...pl.blocks.map(b => `<div title="${esc(PILLAR_INFO[b.pillar].name)}" style="position:absolute;left:2px;right:2px;top:${scale(b.from)}%;height:${Math.max(2, scale(b.to) - scale(b.from))}%;background:${b.kind === 'minimo' ? '#3a3a3a' : '#14532d'};border-left:2px solid #22c55e;border-radius:4px;font-size:9px;padding:1px 3px;overflow:hidden">${esc(PILLAR_INFO[b.pillar].short)}</div>`),
    ];
    return `<div><div class="small muted" style="text-align:center">${DOW[weekdayOfKey(d)]} ${d.slice(8)}</div><div style="position:relative;height:420px;background:#111;border-radius:8px">${cells.join('')}</div></div>`;
  };
  return `<h1>Planificador</h1>
  <p class="muted small">Encaja tus compromisos en los huecos reales entre ${esc(st.wakeTime)} y ${esc(st.sleepTime)}, respetando trabajo, universidad y ${st.bufferMin} min de traslado. Nunca recorta tu sueño.</p>
  <div class="grid g2 section">
    <div class="card"><h3>Hoy desde ahora</h3>${p.blocks.length ? `<ul class="list">${p.blocks.map(b => `<li><div><b>${toHM(b.from)}–${toHM(b.to)}</b> ${esc(PILLAR_INFO[b.pillar].name)} ${b.kind === 'minimo' ? '<span class="pill">Mínimo</span>' : ''}<div class="small muted">${esc(b.reason)}</div></div>${b.pillar !== 'reading' ? `<button class="sm" data-act="timer-start" data-pillar="${b.pillar}" data-target="${b.to - b.from}">Iniciar</button>` : ''}</li>`).join('')}</ul>` : '<p class="muted small">Nada pendiente que planificar.</p>'}
      ${p.unplaced.length ? `<div class="banner" style="margin-top:10px"><b>No cabe hoy:</b> ${p.unplaced.map(x => PILLAR_INFO[x].name).join(', ')}. Plan alternativo: haz el mínimo (${p.unplaced.map(x => `${PILLAR_INFO[x].short} ${st.minimums[x]}${x === 'reading' ? ' pág' : ' min'}`).join(', ')}) en cualquier pausa o declara el día difícil.</div>` : ''}
      ${pFull.tight ? '<p class="small muted">Día ajustado: tu horario deja menos de 30 min de margen para tus compromisos.</p>' : ''}
      <p class="small muted">Horas en que sueles cumplir (aprendido de tus registros): ${PILLARS.map(x => `${PILLAR_INFO[x].short} ${pFull.preferred[x] != null ? pFull.preferred[x] + ':00' : '—'}`).join(' · ')}</p></div>
    ${wakeCard(S)}
    <div class="card stack"><h3>Calendario</h3><p class="small muted">Descarga el plan de 7 días como archivo .ics e impórtalo en el Calendario del iPhone o en Outlook: cada bloque llega con su alarma, aunque la app esté cerrada.</p>
      <button data-act="ics-weekly">Crear alertas semanales (se repiten siempre)</button>
      <p class="small muted">Recomendado: un solo archivo con tus 4 compromisos y la revisión nocturna según tu horario, con aviso 5 min antes y a la hora. Se repiten cada semana aunque la app esté cerrada. Si cambias el horario, vuelve a crearlas: las anteriores se reemplazan.</p>
      <button class="ghost" data-act="ics">Exportar sólo los próximos 7 días (.ics)</button></div>
  </div>
  <div class="card section"><h3>Semana</h3><div style="display:grid;grid-template-columns:repeat(7,1fr);gap:4px">${days.map(col).join('')}</div>
    <p class="small dim">Gris: trabajo/universidad. Verde: compromisos planificados. Gris claro: sólo cabe el mínimo.</p></div>
  <form class="card section stack" data-form="schedule"><h3>Tu horario (editable)</h3>
    ${st.schedule.map((b, i) => `<div class="fields" style="align-items:end"><div><label>Actividad</label><input name="label_${i}" value="${esc(b.label)}"></div>
      <div><label>Desde</label><input type="time" name="from_${i}" value="${b.from}"></div><div><label>Hasta</label><input type="time" name="to_${i}" value="${b.to}"></div>
      <div class="checks">${DOW.map((d, w) => `<label><input type="checkbox" name="days_${i}" value="${w}" ${b.days.includes(w) ? 'checked' : ''}>${d}</label>`).join('')}</div>
      <label class="small"><input type="checkbox" name="del_${i}"> Eliminar</label></div>`).join('<hr style="border-color:#222">')}
    <details><summary class="small">Añadir bloque</summary><div class="fields" style="margin-top:8px"><div><label>Actividad</label><input name="label_new"></div><div><label>Desde</label><input type="time" name="from_new"></div><div><label>Hasta</label><input type="time" name="to_new"></div>
      <div class="checks">${DOW.map((d, w) => `<label><input type="checkbox" name="days_new" value="${w}">${d}</label>`).join('')}</div></div></details>
    <div class="fields"><div><label>Despertar</label><input type="time" name="wakeTime" value="${st.wakeTime}"></div><div><label>Dormir</label><input type="time" name="sleepTime" value="${st.sleepTime}"></div><div><label>Traslado antes de cada bloque (min)</label><input type="number" name="bufferMin" value="${st.bufferMin}"></div></div>
    <h3>Horas fijas (opcional)</h3><p class="small muted">Si eliges una hora, ese compromiso va ahí todos los días y las alertas también. Vacío = la app busca el mejor hueco.</p>
    <div class="fields">${PILLARS.map(x => `<div><label>${PILLAR_INFO[x].short}</label><input type="time" name="fixed_${x}" value="${esc(st.fixedTimes?.[x] || '')}"></div>`).join('')}</div>
    <h3>Mínimos de recuperación (sólo en días difíciles declarados)</h3>
    <div class="fields">${PILLARS.map(x => `<div><label>${PILLAR_INFO[x].short} (${PILLAR_INFO[x].unit})</label><input type="number" min="1" name="min_${x}" value="${st.minimums[x]}"></div>`).join('')}</div>
    <div><label>Motivo del cambio</label><input name="reason" placeholder="Ej.: nuevo semestre"></div>
    <button class="primary" type="submit">Guardar horario</button></form>`;
}

// ---------- Modo Disciplina Estricta ----------
export function strict(S) {
  const st = S.db.settings.strict;
  const t = today();
  const exits = S.db.focusExits.filter(f => f.day >= addDays(t, -13)).slice(-10).reverse();
  const unlocks = S.db.appOpens.filter(o => o.decision === 'continuar' && o.day >= addDays(t, -13)).slice(-10).reverse();
  const log = S.db.strictLog.slice(-8).reverse();
  const ios = st.ios || {};
  const IOS = [
    ['downtime', 'Tiempo de inactividad programado en los horarios de abajo (Ajustes → Tiempo en pantalla → Tiempo de inactividad)'],
    ['limits', `Límite diario de apps para Redes sociales y Juegos de ${st.entertainmentLimit} min con «Bloquear al final del límite»`],
    ['always', 'Teléfono, Mensajes, Mapas y contactos de emergencia en «Permitidas siempre»'],
    ['passcode', 'Código de Tiempo en pantalla que no conoces (lo pone una persona de confianza)'],
    ['focus', 'Enfoque «Disciplina» creado y Atajo «D365 Concentración»'],
    ['intercept', 'Automatizaciones «D365 Interceptar» para cada app distractora'],
  ];
  return `<h1>Modo Disciplina Estricta</h1>
  <div class="card section stack ${st.enabled ? 'ok' : ''}"><div class="row between"><h3>Estado</h3>${st.enabled ? '<span class="pill ok">Activado</span>' : '<span class="pill">Desactivado</span>'}</div>
    <p class="small">Con el modo activo: para continuar en una app distractora debes escribir un motivo y esperar ${st.waitSeconds} s; salir antes de tiempo de una sesión de concentración exige explicación; las advertencias usan tu límite estricto (${st.entertainmentLimit} min) y recibes recordatorios adicionales. Siempre puedes salir: queda registrado.</p>
    ${st.enabled ? `<form data-form="strict-off" class="stack"><input name="reason" placeholder="¿Por qué lo desactivas? (obligatorio)" required><button class="danger" type="submit">Desactivar</button></form>` : '<button class="primary" data-act="strict-on">Activar Modo Disciplina Estricta</button>'}</div>
  <form class="card section stack" data-form="strict-config"><h3>Configuración</h3>
    ${st.blocks.map((b, i) => `<div class="fields"><div><label>Sin redes desde</label><input type="time" name="from_${i}" value="${b.from}"></div><div><label>Hasta</label><input type="time" name="to_${i}" value="${b.to}"></div>
      <div class="checks">${DOW.map((d, w) => `<label><input type="checkbox" name="days_${i}" value="${w}" ${b.days.includes(w) ? 'checked' : ''}>${d}</label>`).join('')}</div></div>`).join('')}
    <div class="fields"><div><label>Límite estricto de entretenimiento (min)</label><input type="number" name="entertainmentLimit" value="${st.entertainmentLimit}"></div>
      <div><label>Espera antes de desbloquear (s)</label><input type="number" name="waitSeconds" min="10" max="600" value="${st.waitSeconds}"></div></div>
    <div class="checks"><label><input type="checkbox" name="extraReminders" ${st.extraReminders ? 'checked' : ''}>Recordatorios adicionales de compromisos pendientes</label></div>
    <button type="submit">Guardar</button></form>
  <form class="card section stack" data-form="strict-ios"><h3>Restricción real en tu iPhone</h3>
    <p class="small muted">Una app web no puede bloquear otras apps en iPhone. La restricción real la hace Tiempo en pantalla de Apple, configurado por ti. Marca lo que ya tienes configurado (queda como declarado).</p>
    <div class="stack">${IOS.map(([k, v]) => `<label class="small" style="color:var(--text)"><input type="checkbox" name="${k}" ${ios[k] ? 'checked' : ''} style="width:auto"> ${esc(v)}</label>`).join('')}</div>
    <div class="row"><button type="submit">Guardar</button><a class="btn" href="#/atajos">Guía paso a paso</a></div></form>
  <div class="grid g2 section">
    <div class="card"><h3>Excepciones (desbloqueos, 14 días)</h3>${unlocks.length ? `<ul class="list small">${unlocks.map(o => `<li><span>${esc(o.day)} · ${esc(o.app)}</span><span class="muted">${esc(o.reason || '—')}</span></li>`).join('')}</ul>` : '<p class="small muted">Ninguna.</p>'}</div>
    <div class="card"><h3>Sesiones de concentración abandonadas</h3>${exits.length ? `<ul class="list small">${exits.map(o => `<li><span>${esc(o.day)} · ${esc(PILLAR_INFO[o.pillar]?.short || '')} · ${o.minutes} min</span><span class="muted">${esc(o.reason)}</span></li>`).join('')}</ul>` : '<p class="small muted">Ninguna.</p>'}</div>
  </div>
  ${log.length ? `<div class="card section"><h3>Historial del modo</h3><ul class="list small">${log.map(l => `<li><span>${esc(l.at.slice(0, 16).replace('T', ' '))}</span><span>${l.action === 'activar' ? 'Activado' : 'Desactivado'}${l.reason ? ' · ' + esc(l.reason) : ''}</span></li>`).join('')}</ul></div>` : ''}`;
}

export function inStrictBlock(S) {
  const st = S.db.settings.strict;
  if (!st.enabled) return false;
  const wd = weekdayOfKey(today()), m = nowMin(S);
  return st.blocks.some(b => b.days.includes(wd) && m >= toMin(b.from) && m < toMin(b.to));
}

// ---------- Auditoría del tiempo ----------
export function timeView(S) {
  const tab = S.parts[1] || 'semana';
  const t = today();
  const n = { semana: 7, mes: 30, ano: 365 }[tab] || 7;
  const cur = timeAudit(S.db, lastNDays(t, n));
  const prev = timeAudit(S.db, lastNDays(addDays(t, -n), n));
  const entAvg = cur.entertainmentKnownDays ? cur.entertainment / cur.entertainmentKnownDays : null;
  const excessAvg = cur.entertainmentKnownDays ? cur.excess / cur.entertainmentKnownDays : null;
  const oc = entAvg != null ? opportunityCost(entAvg) : null;
  const ocx = excessAvg != null ? opportunityCost(excessAvg) : null;
  const rows = [['Dios', cur.minutes.god, prev.minutes.god], ['Estudio de trading', cur.minutes.trading, prev.minutes.trading], ['Ejercicio', cur.minutes.exercise, prev.minutes.exercise],
    ['Lectura (min registrados)', cur.minutes.reading, prev.minutes.reading], ['Concentración medida', cur.focus, prev.focus], ['Entretenimiento', cur.entertainment, prev.entertainment],
    ['Exceso sobre tu límite', cur.excess, prev.excess], ['Clasificado por ti como improductivo', cur.unproductive, prev.unproductive], ['Pantalla total', cur.screen, prev.screen]];
  const apps = S.db.settings.distractingApps;
  const un = new Set(S.db.settings.unproductiveApps || []);
  const maxH = Math.max(1, ...cur.hours.map(h => h.god + h.trading + h.exercise + h.reading + h.opens));
  return `<h1>Auditoría de tu tiempo</h1>
  <div class="tabs-inline">${[['semana', '7 días'], ['mes', '30 días'], ['ano', '365 días']].map(([k, v]) => `<a href="#/tiempo/${k}" class="${tab === k ? 'active' : ''}">${v}</a>`).join('')}</div>
  <div class="grid g2">
    <div class="card"><h3>Coste de oportunidad</h3>${oc ? `<p>Promedio de entretenimiento: <b>${Math.round(entAvg)} min/día</b>. A ese ritmo son <b>${Math.round(oc.hoursYear)} horas al año</b>, equivalentes a <b>${oc.fullDays.toFixed(1)} días completos</b> de 24 horas o ${oc.workWeeks.toFixed(1)} semanas laborales de 40 h.</p>
      <p class="small">El exceso sobre tu límite (${Math.round(excessAvg)} min/día) suma <b>${Math.round(ocx.hoursYear)} h al año</b>: ese es el tiempo que tus propias reglas consideran perdido.</p>` : '<p class="small muted">Sin datos de pantalla en este periodo.</p>'}
      <p class="small muted">El descanso, la familia, las relaciones y el ocio dentro de tu límite no se cuentan como tiempo perdido. Basado en ${cur.entertainmentKnownDays} día(s) con datos.</p></div>
    <div class="card"><h3>Comparación con el periodo anterior</h3><table><tr><th></th><th class="num">Actual</th><th class="num">Anterior</th></tr>${rows.map(([l, a, b]) => `<tr><td>${esc(l)}</td><td class="num">${hhmm(a)}</td><td class="num">${hhmm(b)}</td></tr>`).join('')}</table></div>
  </div>
  <div class="card section"><h3>Distribución de tu día (registros y aperturas por hora)</h3>
    <table class="small"><tr><th>Hora</th><th>Dios</th><th>Trading</th><th>Ejercicio</th><th>Lectura</th><th>Aperturas de apps</th></tr>
    ${cur.hours.map((h, i) => ({ h, i })).filter(x => x.h.god + x.h.trading + x.h.exercise + x.h.reading + x.h.opens > 0).map(({ h, i }) => `<tr><td>${i}:00</td>${['god', 'trading', 'exercise', 'reading', 'opens'].map(k => `<td><span style="display:inline-block;height:8px;width:${(h[k] / maxH) * 80}px;background:${k === 'opens' ? '#ef4444' : '#22c55e'};border-radius:2px"></span> ${h[k] || ''}</td>`).join('')}</tr>`).join('') || '<tr><td colspan="6" class="muted">Sin datos.</td></tr>'}</table></div>
  <form class="card section stack" data-form="unproductive"><h3>¿Qué apps consideras improductivas?</h3><p class="small muted">Tú decides. Sólo los minutos por app que registres de estas apps se cuentan como improductivos.</p>
    <div class="checks">${apps.map(a => `<label><input type="checkbox" name="apps" value="${esc(a)}" ${un.has(a) ? 'checked' : ''}>${esc(a)}</label>`).join('')}</div><button type="submit">Guardar</button></form>`;
}

// ---------- Tu futuro según tus acciones ----------
export function future(S) {
  const f = futureScenarios(S.db, today());
  const pillarRow = (key, label, unit) => `<tr><td>${label}</td>${f.table.map(l => `<td class="num">${Math.round(l.rows.find(r => r.days === 365)[key])} ${unit}</td>`).join('')}</tr>`;
  return `<h1>Tu futuro según tus acciones</h1>
  <p class="muted small">Proyecciones de esfuerzo acumulado: tu promedio real de los últimos ${f.basis} días multiplicado por el tiempo. Es aritmética, no una promesa de riqueza, éxito profesional ni resultados en el trading.</p>
  <div class="card section"><h3>Tu ritmo actual frente a tus metas (por día)</h3><table><tr><th></th><th class="num">Actual</th><th class="num">Meta</th><th class="num">Diferencia</th><th class="num">%</th></tr>
    ${PILLARS.map(p => { const g = f.gap[p]; const u = p === 'reading' ? 'pág' : 'min'; return `<tr><td>${PILLAR_INFO[p].name}</td><td class="num">${g.actual.toFixed(1)} ${u}</td><td class="num">${g.goal} ${u}</td><td class="num ${g.diff > 0 ? 'bad' : 'ok'}">${g.diff > 0 ? '−' + g.diff.toFixed(1) : '+' + (-g.diff).toFixed(1)} ${u}</td><td class="num">${Math.round(g.pct * 100)}%</td></tr>`; }).join('')}</table></div>
  <div class="card section"><h3>En 1 año, según tu nivel de consistencia</h3><table><tr><th></th>${f.table.map(l => `<th class="num">${esc(l.label)}</th>`).join('')}</tr>
    ${pillarRow('tradingH', 'Estudio de trading', 'h')}${pillarRow('exerciseH', 'Ejercicio', 'h')}${pillarRow('godH', 'Tiempo con Dios', 'h')}${pillarRow('pages', 'Páginas leídas', '')}</table></div>
  ${['tradingH', 'exerciseH', 'godH', 'pages'].map(k => `<div class="card section"><h3>${{ tradingH: 'Horas de estudio de trading', exerciseH: 'Horas de ejercicio', godH: 'Horas con Dios', pages: 'Páginas leídas' }[k]}</h3>
    <table class="small"><tr><th>Horizonte</th>${f.table.map(l => `<th class="num">${esc(l.label)}</th>`).join('')}</tr>
    ${HORIZONS.map(h => `<tr><td>${h.label}</td>${f.table.map(l => `<td class="num">${Math.round(l.rows.find(r => r.days === h.days)[k]).toLocaleString('es-DO')}</td>`).join('')}</tr>`).join('')}</table></div>`).join('')}
  <p class="small muted section">Si continúas actuando de esta manera durante los próximos cinco años, ¿te convertirás en la persona que dices querer ser? La primera columna responde con tus propios datos.</p>`;
}

// ---------- Promesas y excusas ----------
export function promises(S) {
  const t = today();
  const ps = [...S.db.promises].filter(p => !p.deleted).sort((a, b) => (a.dueDay < b.dueDay ? 1 : -1)).slice(0, 40);
  const stats = promiseStats(S.db, t, 30);
  const ex = excusePatterns(S.db, t, 60);
  const ivs = [...S.db.interventions].reverse().slice(0, 20);
  const lbl = { pendiente: '', cumplida: 'ok', incumplida: 'bad', sin_revisar: 'pend' };
  return `<h1>Promesas, excusas y correcciones</h1>
  <div class="grid g4 section"><div class="card"><h3>Promesas (30 días)</h3><div class="kpi">${stats.kept}/${stats.total}</div><div class="small muted">cumplidas</div></div>
    <div class="card"><h3>Incumplidas</h3><div class="kpi bad">${stats.broken.length}</div></div>
    <div class="card"><h3>Correcciones aplicadas</h3><div class="kpi">${S.db.interventions.filter(i => i.outcome === 'aplicada').length}/${S.db.interventions.filter(i => i.outcome).length}</div></div>
    <div class="card"><h3>Excusa más repetida</h3><div style="font-weight:650">${ex[0] ? esc(ex[0].label) + ` (${ex[0].count})` : '—'}</div></div></div>
  <form class="card section stack" data-form="promise"><h3>Nueva promesa concreta</h3><input name="text" placeholder="Ej.: Mañana a las 6:15 estudio 45 min de backtesting" required>
    <div class="fields"><div><label>Para el día</label><input type="date" name="dueDay" value="${addDays(t, 1)}" min="${t}"></div></div>
    <div class="checks">${PILLARS.map(p => `<label><input type="checkbox" name="pillars" value="${p}">${PILLAR_INFO[p].short}</label>`).join('')}</div>
    <p class="small muted">Si la ligas a un compromiso, la app comprobará sola si la cumpliste. No necesito otra promesa: necesito que completes la siguiente actividad.</p><button type="submit">Registrar promesa</button></form>
  <div class="grid g2 section"><div class="card"><h3>Promesas</h3><ul class="list">${ps.map(p => `<li><div><div>${esc(p.text)}</div><div class="small muted">para ${esc(p.dueDay)}${p.pillars?.length ? ' · ' + p.pillars.map(x => PILLAR_INFO[x].short).join(', ') : ''}</div></div>
      ${p.status === 'pendiente' && !p.pillars?.length && p.dueDay < t ? `<div class="row"><button class="sm" data-act="promise-set" data-id="${p.id}" data-status="cumplida">Cumplida</button><button class="sm" data-act="promise-set" data-id="${p.id}" data-status="incumplida">No</button></div>` : `<span class="pill ${lbl[p.status] || ''}">${esc(p.status.replace('_', ' '))}</span>`}</li>`).join('') || '<li class="muted small">Sin promesas.</li>'}</ul></div>
    <div class="card"><h3>Excusas (60 días)</h3>${ex.length ? `<table>${ex.map(e => `<tr><td>${esc(e.label)}</td><td class="num">${e.count}</td><td class="small muted">${e.dates.slice(-5).join(', ')}</td></tr>`).join('')}</table>` : '<p class="small muted">Sin excusas registradas.</p>'}
      <h3 style="margin-top:14px">Correcciones del mentor</h3><ul class="list small">${ivs.map(i => `<li><div>${esc(i.day)} · ${esc(i.action)}</div><span class="pill ${i.outcome === 'aplicada' ? 'ok' : i.outcome === 'no_aplicada' ? 'bad' : ''}">${esc(i.outcome ? i.outcome.replace('_', ' ') : 'pendiente')}</span></li>`).join('') || '<li class="muted">Ninguna todavía.</li>'}</ul></div></div>`;
}

// ---------- Diario ----------
export function diary(S) {
  const t = today();
  const jc = S.db.settings.journalCrypto;
  const filter = S.params.tipo || '';
  const list = S.db.journal.filter(j => !j.deleted && (!filter || j.type === filter)).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)).slice(0, 60);
  return `<h1>Diario</h1>
  <p class="muted small">Privado. ${jc ? 'Cifrado con tu frase.' : 'Sin cifrar: actívalo en Ajustes.'} El mentor de IA sólo puede leer las entradas que marques expresamente y sólo si lo permites en Ajustes.</p>
  ${jc && !S.journalKey ? `<form data-form="journal-unlock" class="card row section"><input type="password" name="pass" placeholder="Frase del diario" style="flex:1" autocomplete="current-password"><button type="submit">Desbloquear</button></form>` : `
  <form data-form="journal" class="card section stack"><div class="fields"><div><label>Tipo</label><select name="type">${Object.entries(JOURNAL_TYPES).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select></div></div>
    <textarea name="text" placeholder="Escribe con honestidad."></textarea>
    <label class="small" style="color:var(--text)"><input type="checkbox" name="share" style="width:auto"> Permitir que el mentor de IA use esta entrada</label>
    <button type="submit">Guardar</button></form>`}
  <div class="tabs-inline section"><a href="#/diario" class="${!filter ? 'active' : ''}">Todas</a>${Object.entries(JOURNAL_TYPES).map(([k, v]) => `<a href="#/diario?tipo=${k}" class="${filter === k ? 'active' : ''}">${esc(v)}</a>`).join('')}</div>
  <div class="card"><ul class="list">${list.map(j => `<li><div><span class="pill">${esc(JOURNAL_TYPES[j.type] || j.type)}</span> ${j.share ? '<span class="pill">Visible para el mentor</span>' : ''} <span class="dim small">${j.day}</span>
    <div class="small" data-jid="${j.id}">${j.encrypted ? (S.journalKey ? 'Descifrando…' : '🔒 Cifrado') : esc(j.text)}</div></div>
    <button class="sm ghost" data-act="void" data-col="journal" data-id="${j.id}">Borrar</button></li>`).join('') || '<li class="muted small">Sin entradas.</li>'}</ul></div>
  <p class="small muted">${SPIRITUAL_TYPES.map(k => JOURNAL_TYPES[k]).join(', ')} nunca influyen en ninguna puntuación.</p>`;
}

// ---------- AUTODOMINIO ----------
function adLock(S) {
  const has = !!S.db.autodominio;
  return `<h1>Autodominio</h1><div class="card section stack" style="max-width:520px">
    <p class="small muted">Módulo privado. Todo su contenido se cifra en este dispositivo con tu PIN. No se envía a ningún servicio, no aparece en notificaciones y no se comparte con el mentor de IA salvo que lo autorices expresamente. No guarda imágenes, videos ni historial de navegación.</p>
    ${has ? `<form data-form="ad-unlock" class="stack"><input name="pin" type="password" inputmode="numeric" placeholder="PIN" autocomplete="off"><button class="primary" type="submit">Desbloquear</button></form>`
      : `<form data-form="ad-setup" class="stack"><p class="small">Crea un PIN de al menos 6 caracteres. Si lo olvidas, el contenido no se puede recuperar. Para más seguridad usa letras y números.</p>
        <input name="pin" type="password" placeholder="PIN" autocomplete="new-password"><input name="pin2" type="password" placeholder="Repite el PIN" autocomplete="new-password"><button class="primary" type="submit">Crear módulo privado</button></form>`}
    <p class="small dim">Face ID no está disponible para apps web de forma que proteja el cifrado; por eso se usa PIN. Se bloquea solo al salir de esta sección o tras 3 minutos.</p></div>`;
}

export function autodominio(S) {
  if (!S.ad) return adLock(S);
  const t = today();
  const d = S.ad.data;
  const s = adStats(d, t, S.db.settings.tz);
  const v = mentorFor(S).say({ kind: 'private', topic: 'impulse', lines: adVerdict(s, d, t) });
  const m = S.params.m || t.slice(0, 7);
  const mdays = daysOfMonth(m);
  const pad = weekdayOfKey(mdays[0]);
  const cal = `<div style="display:grid;grid-template-columns:repeat(7,1fr);gap:4px;max-width:340px">${DOW.map(x => `<div class="small dim" style="text-align:center">${x[0]}</div>`).join('')}${'<div></div>'.repeat(pad)}${mdays.map(k => { const st = d.days[k]?.status; return `<div title="${k}" style="aspect-ratio:1;border-radius:6px;display:grid;place-items:center;font-size:.75rem;background:${st === 'limpio' ? '#166534' : st === 'caida' ? '#7f1d1d' : k <= t ? '#1c1c1c' : 'transparent'};color:${k <= t ? '#ddd' : '#444'}">${Number(k.slice(8))}</div>`; }).join('')}</div>`;
  const hist = monthlyHistory(d, t, 6);
  const top = (list, dict) => list.slice(0, 4).map(([k, c]) => `<li><span>${esc(dict[k] || k)}</span><b>${c}</b></li>`).join('') || '<li class="muted small">Sin datos todavía.</li>';
  const [y, mo] = m.split('-').map(Number);
  const prevM = new Date(Date.UTC(y, mo - 2, 1)).toISOString().slice(0, 7), nextM = new Date(Date.UTC(y, mo, 1)).toISOString().slice(0, 7);
  return `<div class="row between"><h1>Autodominio</h1><button class="sm ghost" data-act="ad-lock">Bloquear</button></div>
  <div class="grid g4 section"><div class="card"><h3>Racha actual</h3><div class="kpi">${s.current}</div><div class="small muted">máxima ${s.max}</div></div>
    <div class="card"><h3>Este mes</h3><div class="kpi">${s.monthPct == null ? '—' : s.monthPct + '%'}</div><div class="small muted">${s.monthMarked} de ${s.monthDays} días registrados</div></div>
    <div class="card"><h3>Días limpios en total</h3><div class="kpi">${s.totalClean}</div><div class="small muted">una caída no borra este número</div></div>
    <div class="card"><h3>Impulsos superados (60 d)</h3><div class="kpi">${s.overcome}/${s.urges}</div></div></div>
  <div class="card section stack"><h3>Hoy</h3><div class="row">
    <button class="${d.days[t]?.status === 'limpio' ? 'okb' : ''}" data-act="ad-mark" data-status="limpio" data-day="${t}">Cumplí mi compromiso</button>
    <button class="${d.days[t]?.status === 'caida' ? 'danger' : ''}" data-act="ad-mark" data-status="caida" data-day="${t}">Tuve una caída</button>
    <a class="btn" href="#/control">Recuperar el control</a></div>
    <form data-form="ad-mark-past" class="row"><input type="date" name="day" max="${t}" value="${addDays(t, -1)}"><select name="status"><option value="limpio">Cumplí</option><option value="caida">Caída</option></select><button class="sm" type="submit">Registrar otro día</button></form></div>
  <div class="card section mentor">${v.map(l => `<p>${esc(l)}</p>`).join('')}</div>
  ${d.days[t]?.status === 'caida' || S.params.recaida ? `<form class="card section stack bad" data-form="ad-fall"><h3>Protocolo de recuperación</h3>
    <p class="small">Sin vergüenza y sin excusas: entender qué pasó es lo que evita que se repita. Tu historial se conserva.</p>
    <div class="fields"><div><label>¿A qué hora?</label><input type="time" name="time"></div><div><label>Intensidad del impulso (1-10)</label><input type="number" name="intensity" min="1" max="10"></div></div>
    <label>Desencadenantes</label><div class="checks">${Object.entries(TRIGGERS).map(([k, v]) => `<label><input type="checkbox" name="triggers" value="${k}">${esc(v)}</label>`).join('')}</div>
    <label>Emociones</label><div class="checks">${Object.entries(EMOTIONS).map(([k, v]) => `<label><input type="checkbox" name="emotions" value="${k}">${esc(v)}</label>`).join('')}</div>
    <div><label>¿Qué pasó, en una frase?</label><input name="note"></div>
    <div><label>Plan concreto: «Si… entonces…» para la próxima vez</label><input name="plan" placeholder="Si estoy en la cama con el teléfono después de las 11, entonces lo dejo fuera de la habitación"></div>
    <button class="primary" type="submit">Guardar análisis y retomar hoy</button></form>` : ''}
  <div class="grid g2 section">
    <div class="card"><div class="row between"><h3>Calendario privado · ${esc(humanMonth(m))}</h3><div class="row"><a class="btn sm" href="#/autodominio?m=${prevM}">←</a>${nextM <= t.slice(0, 7) ? `<a class="btn sm" href="#/autodominio?m=${nextM}">→</a>` : ''}</div></div>${cal}</div>
    <div class="card"><h3>Consistencia mensual</h3>${bars(hist.map(h => ({ label: h.month, short: h.month.slice(5), value: h.pct })), { max: 100, color: '#22c55e' })}</div></div>
  <div class="grid g2 section">
    <div class="card"><h3>Desencadenantes más frecuentes</h3><ul class="list small">${top(s.triggers, TRIGGERS)}</ul><h3 style="margin-top:12px">Emociones</h3><ul class="list small">${top(s.emotions, EMOTIONS)}</ul></div>
    <div class="card"><h3>Horarios de mayor vulnerabilidad</h3>${s.urges + s.falls.length ? bars(s.hours.map((c, h) => ({ label: `${h}:00`, short: h % 3 === 0 ? String(h) : '', value: c })), { color: '#ef4444' }) : '<p class="small muted">Se llenará con tus registros.</p>'}
      <h3 style="margin-top:12px">Días de la semana</h3>${bars(s.weekdays.map((c, w) => ({ label: DOWL[w], short: DOW[w], value: c })), { color: '#ef4444', height: 100 })}</div></div>
  <div class="grid g2 section">
    <div class="card stack"><h3>Mis motivos</h3><ul class="list small">${d.reasons.map((r, i) => `<li><span>${esc(r)}</span><button class="sm ghost" data-act="ad-del-reason" data-i="${i}">Quitar</button></li>`).join('') || '<li class="muted">Escribe por qué quieres dejar este hábito.</li>'}</ul>
      <form data-form="ad-reason" class="row"><input name="text" placeholder="Quiero gobernar mis decisiones porque…" style="flex:1" required><button class="sm" type="submit">Añadir</button></form>
      <h3>Mis planes «si… entonces…»</h3><ul class="list small">${d.plans.map((p, i) => `<li><span>${esc(p)}</span><button class="sm ghost" data-act="ad-del-plan" data-i="${i}">Quitar</button></li>`).join('') || '<li class="muted">Sin planes todavía.</li>'}</ul>
      <form data-form="ad-plan" class="row"><input name="text" placeholder="Si… entonces…" style="flex:1" required><button class="sm" type="submit">Añadir</button></form></div>
    <div class="card"><h3>Estrategias</h3>${STRATEGIES.map(x => `<details><summary class="small"><b>${esc(x.title)}</b></summary><p class="small muted">${esc(x.text)}</p></details>`).join('')}
      <h3 style="margin-top:12px">Restricción de contenido para adultos (oficial de Apple)</h3>
      <p class="small muted">Ajustes → Tiempo en pantalla → Restricciones de contenido y privacidad → Activar → Restricciones de contenido de la App Store → Contenido web → «Limitar sitios web para adultos». Pide a alguien de confianza que ponga el código de Tiempo en pantalla. Funciona en Safari y en las apps que usan el navegador del sistema. En Windows: Microsoft Family Safety o un DNS con filtro familiar.</p></div></div>
  <form class="card section stack" data-form="ad-settings"><h3>Privacidad del módulo</h3>
    <label class="small" style="color:var(--text)"><input type="checkbox" name="inReports" style="width:auto" ${S.db.settings.autodominio.inReports ? 'checked' : ''}> Incluir estadísticas agregadas (racha y %) en mis informes semanales y mensuales cuando el módulo esté desbloqueado</label>
    <label class="small" style="color:var(--text)"><input type="checkbox" name="inMentor" style="width:auto" ${S.db.settings.autodominio.inMentor ? 'checked' : ''}> Permitir que el mentor de IA (Claude, servicio externo) reciba sólo esas estadísticas agregadas, nunca notas ni detalles</label>
    <div class="row"><button type="submit">Guardar</button><button class="sm" data-act="ad-export">Exportar mis registros</button><button class="sm danger" data-act="ad-delete-ask">Eliminar módulo</button></div>
    <div id="ad-delete"></div></form>`;
}

// ---------- Recuperar el control ----------
export function control(S) {
  const u = S.urge;
  const verse = AD_VERSES[Math.floor(Date.now() / 86400000) % AD_VERSES.length];
  const reasons = S.ad?.data.reasons || [];
  const plans = S.ad?.data.plans || [];
  const remaining = u ? Math.max(0, 600000 - (Date.now() - u.startedAt)) : 600000;
  return `<div style="max-width:620px;margin:0 auto">
  <h1>Recuperar el control</h1>
  ${!u ? `<div class="card section stack"><p style="font-size:1.1rem"><b>1. Detente.</b> Deja lo que estás viendo. Cierra la app o el contenido. Si puedes, levántate y cambia de lugar.</p>
    <button class="primary" data-act="urge-start">Ya me alejé. Empezar los 10 minutos</button></div>` : `
  <div class="card section" style="text-align:center"><div class="muted small">Tiempo para que el impulso baje</div><div class="clock" data-urge-clock>${fmtClock(remaining)}</div>
    <div class="bar ok"><i data-urge-bar style="width:${(100 - remaining / 6000).toFixed(1)}%"></i></div>
    <p class="small muted">Un impulso sube, llega a un pico y baja. No tienes que obedecerlo.</p></div>
  <div class="card section" style="text-align:center"><h3>2. Respira</h3><div id="breath" style="font-size:1.6rem;font-weight:300;margin:10px 0">Inhala…</div><p class="small muted">Inhala 4 s · sostén 4 s · exhala 6 s. Repite.</p></div>
  <div class="card section stack"><h3>3. Ora o lee</h3>${verseBox(verse)}<p class="small muted">Puedes hablarle a Dios con tus propias palabras ahora mismo. No para sentir culpa: para pedir fuerza y elegir de nuevo.</p></div>
  <div class="card section stack"><h3>4. Haz otra cosa ahora</h3><div class="stack">${ALTERNATIVES.map(a => `<div class="small">• ${esc(a)}</div>`).join('')}</div></div>
  <div class="card section stack"><h3>5. Recuerda por qué</h3>
    ${S.ad ? (reasons.length ? `<ul>${reasons.map(r => `<li>${esc(r)}</li>`).join('')}</ul>` : '<p class="small muted">Aún no escribiste tus motivos en Autodominio.</p>') + (plans.length ? `<h3>Tu plan</h3><ul class="small">${plans.map(p => `<li>${esc(p)}</li>`).join('')}</ul>` : '')
      : `<p>Quieres convertirte en un hombre capaz de gobernar sus decisiones y cumplir su palabra. Unos minutos de gratificación inmediata no valen más que tus principios.</p>
        <form data-form="ad-unlock" class="row"><input name="pin" type="password" placeholder="PIN para ver tus motivos" style="flex:1" autocomplete="off"><button class="sm" type="submit">Ver mis motivos</button></form>`}</div>
  <form class="card section stack" data-form="urge-log"><h3>6. Registra (privado)</h3>
    <label>¿Cómo te sentías?</label><div class="checks">${Object.entries(EMOTIONS).map(([k, v]) => `<label><input type="checkbox" name="emotions" value="${k}">${esc(v)}</label>`).join('')}</div>
    <label>¿Qué lo desencadenó?</label><div class="checks">${Object.entries(TRIGGERS).map(([k, v]) => `<label><input type="checkbox" name="triggers" value="${k}">${esc(v)}</label>`).join('')}</div>
    <div class="fields"><div><label>Intensidad (1-10)</label><input type="number" name="intensity" min="1" max="10"></div>
      <div><label>Resultado</label><select name="outcome"><option value="superado">Lo superé</option><option value="en_curso">Sigo luchando</option><option value="caida">Tuve una caída</option></select></div></div>
    <div><label>Nota (opcional)</label><input name="note"></div>
    ${S.ad ? '' : '<input name="pin" type="password" placeholder="PIN (necesario para guardar cifrado)" autocomplete="off">'}
    <button class="primary" type="submit">Guardar y terminar</button></form>`}
  <p class="small dim section">El objetivo es aprender a gestionar el impulso, no reprimirlo con culpa ni vergüenza. Si en algún momento sientes que esto te sobrepasa, hablar con un profesional o con tu pastor es una decisión fuerte, no débil.</p></div>`;
}

export function excuseForm(S, rep) {
  const failed = PILLARS.filter(p => ['incumplido', 'parcial'].includes(rep.pillars[p].status));
  if (!failed.length) return '';
  return `<div class="stack"><h3>¿Por qué no cumpliste? (sé honesto)</h3>${failed.map(p => `<div class="fields"><div><label>${PILLAR_INFO[p].name}</label><select name="excuse_${p}"><option value="">—</option>${Object.entries(EXCUSE_KINDS).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}<option value="impedimento">Impedimento legítimo (enfermedad, lesión, emergencia)</option></select></div><div><label>Detalle</label><input name="excusenote_${p}"></div></div>`).join('')}
    <p class="small dim">Un impedimento legítimo se registra como tal y no cuenta en tu contra. Una excusa repetida se convierte en patrón, y el mentor te lo mostrará con fechas.</p></div>`;
}
