// Vistas de la interfaz. Todo texto del usuario pasa por esc().
import { esc, pill, srcPill, SOURCE_LABEL } from './util.js';
import { bars, line, heatmap } from './charts.js';
import { PILLARS, PILLAR_INFO, TRADING_CATEGORIES, EXERCISE_TYPES, GOD_KINDS, IMPEDIMENT_KINDS, contribution } from '../core/model.js';
import { scoreDay } from '../core/scoring.js';
import { streaks, consecutiveFailures, protocolLevel, PROTOCOL } from '../core/streaks.js';
import { dailyReport, weeklyReport, monthlyReport, projections, totals, periodStats } from '../core/reports.js';
import { dailyVerdict, interceptMessage, distractionWarning, pendingPillars } from '../core/mentor.js';
import { mentorFor, verdictFor } from './mentorui.js';
import { addDays, lastNDays, humanDay, humanMonth, hhmm, monthKey, weekdayOfKey } from '../core/dates.js';
import { BOOKS, PLANS, planReading, verseOfDay } from '../core/bible.js';
import { getTimer, elapsedMs, fmtClock } from '../timer.js';
import { decryptText } from '../core/crypto.js';
import { getApiKey, hasApiKey, keyLocked, keyMode } from '../ai.js';
import { memSettings } from '../core/memory.js';
import { spendSummary, budgetOf } from '../core/spend.js';
import { today } from '../app.js';
import { serverConfig } from '../server.js';
import * as V2 from './views2.js';
import { adStats, adSummary } from '../core/autodominio.js';

const DOW = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const appUrl = () => location.origin + location.pathname;
const fmtAmount = (p, v) => (p === 'reading' ? `${Math.round(v)} pág` : hhmm(v));
const barCls = s => (s === 'cumplido' ? 'ok' : s === 'incumplido' ? 'bad' : '');

function verseBox(v) {
  return `<div class="verse-box"><p>«${esc(v.text)}»</p><div class="small muted">${esc(v.ref)} · ${esc(v.version)}</div></div>`;
}

function hourNow(S) { return Number(new Intl.DateTimeFormat('en-GB', { timeZone: S.db.settings.tz, hour: '2-digit', hourCycle: 'h23' }).format(new Date())); }

function scoreBlock(s) {
  const color = s.complete ? 'var(--ok)' : s.score < 60 ? 'var(--bad)' : 'var(--text)';
  return `<div class="score"><div class="ring" style="--p:${s.score};--c:${color}"><div>${s.score}</div></div>
    <div><div style="font-weight:650">${esc(s.classification.label)}</div>
    <div class="small muted">Puntuación de cumplimiento de hábitos. No mide tu valor ni tu relación con Dios.</div>
    ${s.failed.length ? `<div class="small bad" style="margin-top:6px">Incumplido: ${s.failed.map(p => PILLAR_INFO[p].short).join(', ')}</div>` : ''}
    ${s.pendingVerification ? '<div class="small muted" style="margin-top:4px">Control de distracciones: pendiente de verificación (15 pts no otorgados)</div>' : ''}
    ${s.excusedPoints ? `<div class="small muted">Calculado sobre ${s.available} pts por impedimento registrado</div>` : ''}
    ${s.capped ? '<div class="small muted">Clasificación limitada: hay obligaciones sin cumplir o sin verificar.</div>' : ''}
    </div></div>`;
}

// ---------- Componentes de compromiso ----------
function timerCard(S, p) {
  const t = getTimer();
  const goal = S.db.settings.goals[p];
  if (p === 'reading') return '';
  if (t && t.pillar !== p) return `<div class="card"><p class="small muted">Hay un temporizador activo en ${PILLAR_INFO[t.pillar].name}. <a href="#/p/${t.pillar}">Ir</a></p></div>`;
  if (!t) {
    return `<div class="card"><div class="row between"><h3>Temporizador</h3><span class="muted small">meta ${goal} min</span></div>
      <div class="clock">00:00</div>
      <div class="row" style="justify-content:center"><button class="primary" data-act="timer-start" data-pillar="${p}" data-target="${goal}">Iniciar</button>
      <button data-act="focus" data-pillar="${p}">Modo concentración</button></div>
      <p class="small muted" style="text-align:center">El tiempo medido se registra como «con evidencia». Sobrevive a recargas y cierres de la app.</p></div>`;
  }
  return `<div class="card ok"><div class="row between"><h3>Temporizador</h3><span class="muted small">meta ${t.targetMin || goal} min</span></div>
    <div class="clock" data-clock>${fmtClock(elapsedMs(t))}</div>
    <div class="bar ok"><i data-progress style="width:0%"></i></div>
    <div class="row" style="justify-content:center;margin-top:14px">
      ${t.running ? '<button data-act="timer-pause">Pausar</button>' : '<button data-act="timer-resume">Reanudar</button>'}
      <button class="okb" data-act="timer-stop">Terminar y registrar</button>
      <button data-act="focus" data-pillar="${p}">Pantalla completa</button>
      <button class="ghost sm" data-act="timer-discard">Descartar</button></div></div>`;
}

const sourceSelect = (pending) => `<div><label>Verificación</label><select name="source">
  <option value="declarado" ${pending ? '' : 'selected'}>Declarado (confirmación personal)</option>
  <option value="evidencia" ${pending ? 'selected' : ''}>Con evidencia (temporizador, notas, resumen)</option></select></div>`;

function logForm(S, p) {
  const pend = S.pendingTimer?.pillar === p ? S.pendingTimer : null;
  const min = pend ? pend.minutes : '';
  const minutesField = `<div><label>Minutos</label><input name="minutes" type="number" min="1" max="600" inputmode="numeric" value="${min}" ${p === 'reading' ? '' : 'required'}></div>`;
  const dayField = `<div><label>Día</label><input name="day" type="date" value="${today()}" max="${today()}"></div>`;
  let body = '';
  if (p === 'god') {
    body = `<div class="fields">${minutesField}<div><label>Momento</label><select name="moment"><option value="manana">Mañana</option><option value="noche">Noche</option><option value="otro">Otro</option></select></div>${sourceSelect(pend)}${dayField}</div>
      <div class="fields"><div><label>Circunstancia</label><select name="circumstance"><option value="normal">Día normal</option><option value="bueno">Momento bueno / éxito</option><option value="dificil">Momento difícil / necesidad</option></select></div>
      <div><label>Principalmente</label><select name="motive"><option value="rutina">Constancia (es mi hábito)</option><option value="gratitud">Gratitud</option><option value="peticion">Petición / necesidad</option></select></div></div>
      <div><label>Actividades</label><div class="checks">${Object.entries(GOD_KINDS).map(([k, v]) => `<label><input type="checkbox" name="kinds" value="${k}" ${k === 'oracion' ? 'checked' : ''}>${v}</label>`).join('')}</div></div>
      <details><summary class="small muted">Registrar lectura bíblica (opcional)</summary><div class="fields" style="margin-top:10px">
      <div><label>Libro</label><select name="book"><option value="">—</option>${BOOKS.map(b => `<option>${esc(b.name)}</option>`).join('')}</select></div>
      <div><label>Capítulo</label><input name="chapter" inputmode="numeric"></div><div><label>Versículos</label><input name="verses" placeholder="1-12"></div></div></details>
      <p class="small muted">Tus oraciones no necesitan evidencia. Este registro sirve para construir constancia, no para medir tu fe.</p>`;
  } else if (p === 'trading') {
    body = `<div class="fields">${minutesField}<div><label>Tipo de estudio</label><select name="category">${Object.entries(TRADING_CATEGORIES).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select></div>${sourceSelect(pend)}${dayField}</div>
      <div><label>Tema estudiado</label><input name="topic" placeholder="Ej.: liquidez en apertura de NY"></div>
      <div><label>Aprendizajes y notas</label><textarea name="notes" placeholder="¿Qué aprendiste? ¿Qué regla nueva sale de aquí?"></textarea></div>
      <div><label>Evidencia opcional (enlace, captura en la nube, resumen)</label><input name="evidence"></div>
      <p class="small muted">Operar en una cuenta real no cuenta como estudio. No operes para cumplir este compromiso.</p>`;
  } else if (p === 'exercise') {
    body = `<div class="fields">${minutesField}<div><label>Tipo</label><select name="type">${Object.entries(EXERCISE_TYPES).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select></div>${sourceSelect(pend)}${dayField}</div>
      <div><label>Ejercicios (uno por línea: «Sentadilla 4x10 60kg»)</label><textarea name="exercises" placeholder="Press banca 4x8 70kg&#10;Dominadas 3x6"></textarea></div>
      <div><label>Notas</label><input name="notes"></div>
      <p class="small muted">En días de recuperación, movilidad, caminata o estiramientos cumplen el compromiso. No entrenes lesionado: registra el impedimento.</p>`;
  } else {
    const books = S.db.books.filter(b => !b.deleted && !b.finishedAt);
    body = `<div class="fields"><div><label>Libro</label><select name="bookId">${books.map(b => `<option value="${b.id}">${esc(b.title)}</option>`).join('')}<option value="">Otro / sin libro</option></select></div>
      <div><label>Páginas leídas</label><input name="pages" type="number" min="1" inputmode="numeric"></div>
      <div><label>Desde pág.</label><input name="fromPage" type="number" inputmode="numeric"></div><div><label>Hasta pág.</label><input name="toPage" type="number" inputmode="numeric"></div>
      ${minutesField.replace('required', '')}${sourceSelect(false)}${dayField}</div>
      <div><label>Anotaciones</label><textarea name="notes"></textarea></div>
      <div><label>Reflexión: ¿qué vas a aplicar?</label><textarea name="reflection"></textarea></div>`;
  }
  return `<form class="card stack" data-form="activity" data-pillar="${p}"><div class="row between"><h3>Registrar</h3>${pend ? `<span class="pill ok">${pend.minutes} min medidos</span>` : ''}</div>${body}
    <button class="primary" type="submit">Guardar registro</button></form>`;
}

function recordLine(a) {
  const d = a.detail || {};
  const what = a.pillar === 'trading' ? `${TRADING_CATEGORIES[d.category] || ''}${d.topic ? ' · ' + d.topic : ''}`
    : a.pillar === 'exercise' ? `${EXERCISE_TYPES[d.type] || ''}${d.exercises?.length ? ' · ' + d.exercises.map(x => x.sets ? `${x.name} ${x.sets}×${x.reps}${x.weight ? ' ' + x.weight + (x.unit || '') : ''}` : x.name).join(', ') : ''}`
    : a.pillar === 'god' ? `${(d.kinds || []).map(k => GOD_KINDS[k]).join(', ')}${d.book ? ` · ${d.book} ${d.chapter}${d.verses ? ':' + d.verses : ''}` : ''}`
    : `${d.fromPage ? `pág. ${d.fromPage}-${d.toPage}` : ''}`;
  return `<li class="${a.deleted ? 'dim' : ''}"><div><div>${fmtAmount(a.pillar, a.pillar === 'reading' ? a.pages : a.minutes)} ${a.deleted ? '<span class="pill">Anulado</span>' : ''}
    ${a.pillar === 'trading' && d.category === 'operacion_real' ? '<span class="pill bad">No cuenta</span>' : ''}</div>
    <div class="small muted">${esc(what)}</div>${d.notes ? `<div class="small">${esc(d.notes)}</div>` : ''}${d.reflection ? `<div class="small">${esc(d.reflection)}</div>` : ''}
    <div class="row small" style="margin-top:4px">${srcPill(a.source)}<span class="dim">${esc(a.day)}</span></div></div>
    ${a.deleted ? '' : `<div class="row"><button class="sm ghost" data-act="edit" data-col="activities" data-id="${a.id}">Corregir</button><button class="sm ghost" data-act="void" data-col="activities" data-id="${a.id}">Anular</button></div>`}</li>`;
}

function impedimentForm(p) {
  return `<details class="card"><summary class="small">¿Impedimento legítimo hoy? (enfermedad, lesión, emergencia, obligación inevitable)</summary>
    <form data-form="impediment" class="stack" style="margin-top:12px"><input type="hidden" name="pillar" value="${p}">
    <div class="fields"><div><label>Tipo</label><select name="kind">${Object.entries(IMPEDIMENT_KINDS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div>
    <div><label>Día</label><input type="date" name="day" value="${today()}" max="${today()}"></div></div>
    <div><label>Qué pasó (sé honesto: queda en tu historial)</label><input name="note" required></div>
    <button type="submit">Registrar impedimento</button></form></details>`;
}

function pillarHistory(S, p) {
  const days = lastNDays(today(), 14);
  const data = days.map(k => { const s = scoreDay(S.db, k).pillars[p]; return { label: k, short: k.slice(8), value: s.amount, status: s.status }; });
  return `<div class="card"><h3>Últimos 14 días</h3>${bars(data, { goal: S.db.settings.goals[p], colorFn: d => d.status === 'cumplido' ? '#22c55e' : d.status === 'justificado' ? '#777' : d.value ? '#d4d4d4' : '#ef4444' })}</div>`;
}

export function pillar(S, forced) {
  const p = forced || S.parts[1];
  if (!PILLARS.includes(p)) return home(S);
  const t = today();
  const s = scoreDay(S.db, t).pillars[p];
  const recs = S.db.activities.filter(a => a.pillar === p && a.day >= addDays(t, -6)).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  let extra = '';
  if (p === 'trading') extra = tradingExtra(S);
  if (p === 'reading') extra = readingExtra(S);
  if (p === 'exercise') extra = `<div class="card"><h3>Integración con Apple Salud</h3><p class="small muted">Con el Atajo «D365 Ejercicio» puedes importar los minutos de ejercicio que registran el Apple Watch u otras apps en Salud. Se marcan como «verificado por integración».</p><a class="btn sm" href="#/atajos">Ver cómo configurarlo</a></div>`;
  return `<div class="row between"><h1>${esc(PILLAR_INFO[p].name)}</h1>${pill(s.status)}</div>
  <p class="muted">Hoy: ${fmtAmount(p, s.amount)} de ${fmtAmount(p, s.goal)}</p>
  <div class="grid g2 section">${timerCard(S, p)}${logForm(S, p)}</div>
  <div class="grid g2 section">
    <div class="card"><h3>Registros de los últimos 7 días</h3>${recs.length ? `<ul class="list">${recs.map(recordLine).join('')}</ul>` : '<p class="muted small">Sin registros.</p>'}</div>
    ${pillarHistory(S, p)}</div>
  <div class="section">${impedimentForm(p)}</div>${extra ? `<div class="section">${extra}</div>` : ''}`;
}

function tradingExtra(S) {
  const recs = S.db.activities.filter(a => !a.deleted && a.pillar === 'trading' && contribution(a) > 0).sort((a, b) => (a.day < b.day ? 1 : -1));
  const byCat = {};
  for (const a of recs) byCat[a.detail?.category] = (byCat[a.detail?.category] || 0) + a.minutes;
  const learned = recs.filter(a => a.detail?.topic || a.detail?.notes).slice(0, 30);
  return `<div class="grid g2"><div class="card"><h3>Horas por tipo de estudio</h3><table>${Object.entries(byCat).map(([k, v]) => `<tr><td>${esc(TRADING_CATEGORIES[k] || k)}</td><td class="num">${hhmm(v)}</td></tr>`).join('') || '<tr><td class="muted">Sin datos</td></tr>'}</table></div>
    <div class="card"><h3>Historial de conocimientos</h3>${learned.length ? `<ul class="list">${learned.map(a => `<li><div><b>${esc(a.detail.topic || TRADING_CATEGORIES[a.detail.category])}</b><div class="small muted">${esc(a.day)}</div>${a.detail.notes ? `<div class="small">${esc(a.detail.notes)}</div>` : ''}</div></li>`).join('')}</ul>` : '<p class="small muted">Registra temas y aprendizajes para construir tu historial.</p>'}
    <p class="small muted">Evaluación semanal: registra una sesión con el tipo «Evaluación semanal» cada domingo con tus errores, reglas y próximos temas.</p></div></div>`;
}

function readingExtra(S) {
  const books = S.db.books.filter(b => !b.deleted);
  const pagesBy = {};
  for (const a of S.db.activities) if (!a.deleted && a.pillar === 'reading' && a.detail?.bookId) pagesBy[a.detail.bookId] = (pagesBy[a.detail.bookId] || 0) + (a.pages || 0);
  return `<div class="grid g2"><div class="card"><h3>Mis libros</h3>${books.length ? `<ul class="list">${books.map(b => {
    const read = pagesBy[b.id] || 0; const pct = b.totalPages ? Math.min(100, Math.round(read / b.totalPages * 100)) : null;
    return `<li><div style="flex:1"><b>${esc(b.title)}</b> ${b.finishedAt ? '<span class="pill ok">Terminado</span>' : ''}<div class="small muted">${esc(b.author || '')} · ${read} pág${b.totalPages ? ` de ${b.totalPages} (${pct}%)` : ''}</div>
      ${pct != null ? `<div class="bar ${b.finishedAt ? 'ok' : ''}" style="margin-top:6px"><i style="width:${pct}%"></i></div>` : ''}</div>
      ${b.finishedAt ? '' : `<form data-form="book-finish" data-id="${b.id}"><button class="sm ghost" type="submit">Terminado</button></form>`}</li>`;
  }).join('')}</ul>` : '<p class="small muted">Añade el libro que estás leyendo.</p>'}</div>
  <form class="card stack" data-form="book"><h3>Añadir libro</h3><div><label>Título</label><input name="title" required></div>
  <div class="fields"><div><label>Autor</label><input name="author"></div><div><label>Páginas totales</label><input name="totalPages" type="number" inputmode="numeric"></div></div>
  <button type="submit">Añadir</button><p class="small muted">La lectura bíblica se registra aparte, en «Tiempo con Dios».</p></form></div>`;
}

// ---------- Tiempo con Dios ----------
export function god(S) {
  const t = today();
  const st = S.db.settings;
  const plan = st.biblePlan;
  const reading = plan ? planReading(plan.id, plan.startDay, t) : null;
  const readToday = plan && S.db.bibleProgress.some(b => !b.deleted && b.day === t && b.planId === plan.id);
  const weekStart = addDays(t, -weekdayOfKey(t));
  const church = S.db.church.some(c => !c.deleted && c.day >= weekStart);
  const jc = st.journalCrypto;
  const journal = S.db.journal.filter(j => !j.deleted && j.day >= addDays(t, -30)).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  const godDays = lastNDays(t, 30).filter(k => scoreDay(S.db, k).pillars.god.amount > 0).length;
  const bibleHist = S.db.activities.filter(a => !a.deleted && a.pillar === 'god' && a.detail?.book).slice(-15).reverse();
  return `<h1>Tiempo con Dios</h1>
  <div class="card section">${verseBox(verseOfDay(t))}</div>
  ${pillar(S, 'god').replace(/^<div class="row between"><h1>.*?<\/h1>.*?<\/div>/s, '')}
  <div class="grid g2 section">
    <div class="card"><h3>Plan de lectura bíblica</h3>
      ${plan ? `<p><b>${esc(PLANS[plan.id].name)}</b> · día ${reading.index} de ${reading.total}</p>
        ${reading.chapters.length ? `<p>${reading.chapters.map(esc).join(', ')}</p>
        ${readToday ? '<span class="pill ok">Leído hoy</span>' : `<button class="okb sm" data-act="bible-read" data-plan="${plan.id}" data-chapters="${esc(reading.chapters.join('|'))}">Marcar como leído</button>`}`
        : `<p class="muted">${reading.finished ? 'Plan terminado. Elige otro en Ajustes.' : 'Sin lectura asignada hoy.'}</p>`}`
      : '<p class="small muted">Elige un plan de lectura en Ajustes → Preferencias.</p>'}
      <p class="small muted">Días con tiempo para Dios (últimos 30): <b>${godDays}</b></p></div>
    <div class="card"><h3>Iglesia esta semana</h3>
      ${church ? '<span class="pill ok">Asistencia registrada</span>' : `<p class="small muted">Recordatorio: ${DOW[st.churchDay]} a las ${esc(st.churchTime)}.</p><button class="sm" data-act="church">Asistí a la iglesia</button>`}
      ${bibleHist.length ? `<h3 style="margin-top:16px">Historial de lectura bíblica</h3><ul class="list small">${bibleHist.map(a => `<li><span>${esc(a.detail.book)} ${esc(a.detail.chapter)}${a.detail.verses ? ':' + esc(a.detail.verses) : ''}</span><span class="dim">${a.day}</span></li>`).join('')}</ul>` : ''}
    </div>
  </div>
  <div class="grid g2 section">
    <div class="card stack"><div class="row between"><h3>Diario espiritual privado</h3>${jc ? (S.journalKey ? '<button class="sm ghost" data-act="journal-lock">Bloquear</button>' : '<span class="pill">Cifrado</span>') : '<span class="pill">Sin cifrar</span>'}</div>
      ${jc && !S.journalKey ? `<form data-form="journal-unlock" class="row"><input type="password" name="pass" placeholder="Frase del diario" autocomplete="current-password" style="flex:1"><button type="submit">Desbloquear</button></form>` : `
      <form data-form="journal" class="stack"><div><label>Tipo</label><select name="type"><option value="oracion">Oración</option><option value="gratitud">Gratitud</option><option value="reflexion">Reflexión</option><option value="motivo">Motivo de oración</option></select></div>
      <textarea name="text" placeholder="Sólo tú puedes leer esto. Nunca se envía a la IA salvo que lo actives expresamente."></textarea><button type="submit">Guardar</button></form>`}
      <p class="small muted">${jc ? 'Cifrado con AES-256 en este dispositivo.' : 'Puedes cifrarlo con una frase en Ajustes.'} Nada de esto se usa para puntuar.</p></div>
    <div class="card"><h3>Entradas recientes</h3><ul class="list" id="journal-list">${journal.map(j => `<li><div><span class="pill">${esc({ oracion: 'Oración', gratitud: 'Gratitud', reflexion: 'Reflexión', motivo: 'Motivo' }[j.type] || j.type)}</span> <span class="dim small">${j.day}</span>
      <div class="small" data-jid="${j.id}">${j.encrypted ? (S.journalKey ? 'Descifrando…' : '🔒 Cifrado') : esc(j.text)}</div></div>
      <button class="sm ghost" data-act="void" data-col="journal" data-id="${j.id}">Borrar</button></li>`).join('') || '<li class="muted small">Sin entradas.</li>'}</ul></div>
  </div>`;
}

export async function afterGod(S) {
  if (!S.journalKey) return;
  for (const el of document.querySelectorAll('[data-jid]')) {
    const j = S.db.journal.find(x => x.id === el.dataset.jid);
    if (j?.encrypted && j.cipher) {
      try { el.textContent = await decryptText(S.journalKey, j.cipher); } catch { el.textContent = 'No se pudo descifrar.'; }
    }
  }
}

export async function journalText(S, days) {
  const from = addDays(today(), -days);
  const out = [];
  for (const j of S.db.journal.filter(x => !x.deleted && x.share && x.day >= from)) {
    if (!j.encrypted) out.push(`${j.day} [${j.type}] ${j.text}`);
    else if (S.journalKey) { try { out.push(`${j.day} [${j.type}] ${await decryptText(S.journalKey, j.cipher)}`); } catch { /* omitir */ } }
  }
  return out.join('\n') || null;
}

export function focusOverlay(S, p, verse) {
  return `<div class="focus-mode"><div class="muted">${esc(PILLAR_INFO[p].name)} · modo sin distracciones</div>
    <div class="clock" data-clock>${fmtClock(elapsedMs(getTimer()))}</div>
    <div style="width:min(420px,80vw)" class="bar ok"><i data-progress style="width:0%"></i></div>
    ${p === 'god' ? `<div class="verse">«${esc(verse.text)}»<div class="small">${esc(verse.ref)}</div></div>` : '<div class="verse">Una sola tarea. El teléfono no decide por ti.</div>'}
    <div class="row" style="justify-content:center"><button data-act="iphone-focus">Activar Enfoque del iPhone</button><button class="okb" data-act="timer-stop">Terminar y registrar</button><button class="ghost" data-act="focus-exit">Salir (sigue contando)</button></div>
    <p class="small dim">La pantalla se mantiene encendida si tu navegador lo permite. Para silenciar notificaciones de otras apps usa el Atajo «D365 Concentración».</p></div>`;
}

// ---------- Teléfono ----------
export function phone(S) {
  const t = today();
  const s = scoreDay(S.db, t);
  const d = s.distraction;
  const st = S.db.settings;
  const w = d.minutes != null ? mentorFor(S).warning(distractionWarning(d.minutes, s, st)) : null;
  const opens = S.db.appOpens.filter(o => o.day === t).sort((a, b) => (a.at < b.at ? 1 : -1));
  const days30 = lastNDays(t, 30);
  const stats = periodStats(S.db, days30);
  const recent = S.db.screen.filter(x => x.day >= addDays(t, -6)).sort((a, b) => (a.day < b.day ? 1 : -1));
  return `<h1>Teléfono y distracciones</h1>
  <p class="muted small">iPhone no permite que una app web lea el Tiempo en pantalla. Por eso tienes tres fuentes: los minutos que copias de Ajustes → Tiempo en pantalla (declarados), las aperturas que interceptan los Atajos de iOS (automáticas) y los límites de Tiempo en pantalla que restringen las apps (del sistema).</p>
  ${w ? `<div class="banner section"><b>Advertencia ${w.level}/3.</b> ${esc(w.text)}</div>` : ''}
  <div class="grid g2 section">
    <form class="card stack" data-form="screen"><h3>Registrar tiempo de pantalla</h3>
      <div class="fields"><div><label>Día</label><input type="date" name="day" value="${t}" max="${t}"></div>
      <div><label>Total de pantalla (min)</label><input name="totalMinutes" type="number" inputmode="numeric"></div>
      <div><label>Entretenimiento total (min)</label><input name="entertainmentMinutes" type="number" inputmode="numeric" placeholder="o rellena por app"></div>
      <div><label>De eso, uso educativo (min)</label><input name="educational" type="number" inputmode="numeric" placeholder="YouTube de trading, cursos…"></div></div>
      <h3>Por aplicación (opcional)</h3><div class="fields">${st.distractingApps.map(a => `<div><label>${esc(a)}</label><input name="app_${esc(a)}" type="number" inputmode="numeric"></div>`).join('')}</div>
      <p class="small muted">El uso educativo sólo se descuenta si tú lo declaras; la app no puede distinguirlo por sí sola.</p>
      <button class="primary" type="submit">Guardar</button></form>
    <div class="card"><h3>Hoy</h3>
      <div class="row between"><span>Entretenimiento</span><b>${d.minutes == null ? 'Pendiente de verificación' : hhmm(d.minutes)}</b></div>
      <div class="row between"><span>Límite</span><b>${d.limit} min</b></div>
      <div class="row between"><span>Advertencias</span><b>${st.warnings.join(' / ')} min</b></div>
      <div class="row between"><span>Aperturas interceptadas</span><b>${opens.length}</b></div>
      <div class="row between"><span>Desbloqueos voluntarios</span><b>${opens.filter(o => o.decision === 'continuar').length}</b></div>
      <div class="row between"><span>Compromisos pendientes</span><b>${pendingPillars(s).length}</b></div>
      ${opens.length ? `<ul class="list small" style="margin-top:10px">${opens.map(o => `<li><span>${esc(o.app)} · ${new Date(o.at).toLocaleTimeString('es-DO', { timeZone: st.tz, hour: '2-digit', minute: '2-digit' })}</span><span class="${o.decision === 'continuar' ? 'bad' : o.decision === 'volver' ? 'ok' : 'muted'}">${esc({ continuar: 'Continuó', volver: 'Volvió a sus compromisos', pendiente: 'Sin decisión' }[o.decision] || o.decision)}${o.reason ? ' · ' + esc(o.reason) : ''}</span></li>`).join('')}</ul>` : ''}
      <a class="btn sm" href="#/atajos" style="margin-top:12px">Configurar Atajos y límites del iPhone</a></div>
  </div>
  <div class="grid g2 section">
    <div class="card"><h3>Entretenimiento últimos 30 días</h3>${line(days30.map(k => ({ label: k.slice(5), value: scoreDay(S.db, k).distraction.minutes })), { goal: st.entertainmentLimit, color: '#ef4444' })}</div>
    <div class="card"><h3>Horarios de mayor riesgo (aperturas, 30 días)</h3>${stats.opens ? bars(stats.hours.map((v, h) => ({ label: `${h}:00`, short: h % 3 === 0 ? String(h) : '', value: v })), { color: '#ef4444' }) : '<p class="small muted">Se llenará cuando configures el Atajo de intercepción.</p>'}</div>
  </div>
  <div class="card section"><h3>Registros recientes</h3><ul class="list">${recent.map(r => `<li class="${r.deleted ? 'dim' : ''}"><div>${r.day} · ${hhmm(r.entertainmentMinutes)} entretenimiento${r.totalMinutes ? ` · ${hhmm(r.totalMinutes)} total` : ''} ${srcPill(r.source)}</div>${r.deleted ? '' : `<div class="row"><button class="sm ghost" data-act="edit" data-col="screen" data-id="${r.id}">Corregir</button><button class="sm ghost" data-act="void" data-col="screen" data-id="${r.id}">Anular</button></div>`}</li>`).join('') || '<li class="muted small">Sin registros.</li>'}</ul></div>`;
}

export function intercept(S) {
  const app = S.params.app || 'una app';
  const s = scoreDay(S.db, today());
  const msg = mentorFor(S).say({ kind: 'warning', topic: 'distraction', lines: [interceptMessage(app, s, s.distraction.minutes)] }).join(' ');
  return `<div class="card" style="max-width:560px;margin:8vh auto 0">
    <h1>Pausa.</h1><p style="font-size:1.1rem">${esc(msg)}</p>
    <ul class="list">${PILLARS.map(p => `<li><span>${PILLAR_INFO[p].name}</span>${pill(s.pillars[p].status)}</li>`).join('')}</ul>
    <div class="stack section"><button class="primary" data-act="intercept-back" data-id="${esc(S.params.id || '')}">Posponer y volver a mis compromisos</button>
    <details><summary class="small muted">Continuar de todas formas (queda registrado)</summary>
      <form data-form="unlock-app" data-id="${esc(S.params.id || '')}" class="stack" style="margin-top:10px">
      ${V2.inStrictBlock(S) || (S.db.settings.strict.enabled && s.failed.length) ? `<p class="small bad">Modo Disciplina Estricta: escribe un motivo completo (mínimo 20 caracteres) y espera ${S.db.settings.strict.waitSeconds} s.</p>` : ''}
      <input name="reason" placeholder="¿Por qué necesitas abrirla ahora?" required>
      <button class="danger" type="submit" data-wait="${S.db.settings.strict.enabled ? S.db.settings.strict.waitSeconds : 0}">Desbloquear 15 minutos</button></form></details>
    <p class="small dim">Llamadas, mensajes y apps esenciales nunca se interceptan.</p></div></div>`;
}

export function importView(S) {
  const p = S.params;
  const manual = S.db.activities.filter(a => !a.deleted && a.day === (p.day || today()) && a.pillar === 'exercise' && a.source !== 'integracion');
  return `<div class="card" style="max-width:520px;margin:6vh auto 0" ><h1>Importar desde Salud</h1>
    <p>${Number(p.minutes) > 0 ? `${esc(p.minutes)} minutos de ejercicio del ${esc(p.day || today())}, recibidos desde el Atajo «D365 Ejercicio».` : 'No llegaron minutos válidos.'}</p>
    <p class="small muted">Se registrarán como «verificado por integración». Si ya importaste hoy, se actualiza el mismo registro.</p>
    ${manual.length ? `<div class="banner neutral small">Hoy ya registraste a mano ${manual.reduce((a, x) => a + (x.minutes || 0), 0)} min de ejercicio. Si ese entrenamiento también lo midió el reloj o el iPhone, elige «Reemplazar» para no contarlo dos veces. Si fue otra sesión distinta, elige «Sumar».</div>
    <div class="row"><button class="primary" data-act="import-confirm" data-mode="reemplazar">Reemplazar mis registros manuales</button><button data-act="import-confirm" data-mode="sumar">Sumar (otra sesión)</button><a class="btn" href="#/">Cancelar</a></div>`
      : `<div class="row"><button class="primary" data-act="import-confirm">Importar</button><a class="btn" href="#/">Cancelar</a></div>`}</div>`;
}

// ---------- Rutinas ----------
export function morning(S) {
  const t = today(); const s = scoreDay(S.db, t);
  return `<h1>Al despertar</h1>
  <div class="card section stack"><p style="font-size:1.1rem">Gracias, Dios, por un nuevo día.</p>${verseBox(verseOfDay(t))}</div>
  <form class="card section stack" data-form="morning"><h3>Agradece</h3><input name="gratitude" placeholder="Hoy agradezco…">
    <button class="primary" type="submit">Comenzar ${S.db.settings.goals.god} min con Dios (modo sin distracciones)</button></form>
  <div class="card section"><h3>Tus compromisos de hoy</h3><ul class="list">${PILLARS.map(p => `<li><span>${PILLAR_INFO[p].name}</span><span class="muted">${fmtAmount(p, s.pillars[p].goal)} ${pill(s.pillars[p].status)}</span></li>`).join('')}</ul>
  <p class="small muted">Primera actividad consciente del día: Dios, antes de cualquier red social. Si tu horario no lo permite, hazlo por la noche, pero hazlo.</p>
  <button data-act="iphone-focus">Activar Enfoque del iPhone</button></div>`;
}

export function night(S) {
  const t = today();
  const rep = dailyReport(S.db, t);
  const fails = consecutiveFailures(S.db, addDays(t, -1));
  const verdict = verdictFor(S, rep, { fails });
  return `<h1>Antes de dormir</h1>
  <div class="card section">${scoreBlock(rep)}</div>
  ${dailyReportCard(S, rep, verdict)}
  <form class="card section stack" data-form="review"><h3>Reflexión</h3>
    <div><label>¿Cómo fue tu día?</label><select name="mood"><option value="">—</option><option value="dificil">Difícil</option><option value="normal">Normal</option><option value="bueno">Bueno / éxito</option></select></div>
    <p class="small muted">Si fue un buen día, agradece también. No busques a Dios únicamente cuando necesitas respuestas.</p>
    ${V2.excuseForm(S, rep)}
    <p class="small muted">¿Tus acciones de hoy estuvieron a la altura de tus ambiciones y de tus valores?</p>
    <label>Tres cosas por las que agradeces hoy</label><input name="g1"><input name="g2"><input name="g3">
    <div><label>¿Qué debes corregir mañana?</label><textarea name="correct">${esc(rep.actions.join('\n'))}</textarea></div>
    <div><label>Promesa concreta para mañana (la app comprobará si la cumples)</label><input name="promise" placeholder="Ej.: 6:15 estudio 45 min de backtesting"></div>
    <div class="checks">${PILLARS.map(p => `<label><input type="checkbox" name="promisePillars" value="${p}">${PILLAR_INFO[p].short}</label>`).join('')}</div>
    <h3>Plan de mañana (hora de cada compromiso)</h3><div class="fields">${PILLARS.map(p => `<div><label>${PILLAR_INFO[p].short}</label><input name="plan_${p}" type="time"></div>`).join('')}</div>
    <p class="small muted">Recuerda que puedes dedicar unos minutos a la oración antes de dormir.</p>
    <button class="primary" type="submit">Guardar revisión</button></form>`;
}

// ---------- Informes ----------
function dailyReportCard(S, rep, verdict) {
  return `<div class="card section stack"><h3>Informe del día · ${esc(humanDay(rep.day))}</h3>
    <table><tr><th>Compromiso</th><th class="num">Hecho</th><th class="num">Meta</th><th>Estado</th><th>Verificación</th></tr>
    ${PILLARS.map(p => { const x = rep.pillars[p]; return `<tr><td>${PILLAR_INFO[p].name}</td><td class="num">${fmtAmount(p, x.amount)}</td><td class="num">${fmtAmount(p, x.goal)}</td><td>${pill(x.status)}</td><td class="small muted">${x.source ? SOURCE_LABEL[x.source] : '—'}</td></tr>`; }).join('')}
    <tr><td>Distracciones</td><td class="num">${rep.distraction.minutes == null ? '—' : hhmm(rep.distraction.minutes)}</td><td class="num">≤ ${rep.distraction.limit} min</td><td>${pill(rep.distraction.status)}</td><td class="small muted">${rep.distraction.source ? SOURCE_LABEL[rep.distraction.source] : 'Sin datos'}</td></tr>
    </table>
    ${rep.distraction.total != null ? `<p class="small muted">Tiempo de pantalla total: ${hhmm(rep.distraction.total)}</p>` : ''}
    <div class="mentor ${rep.complete ? 'okm' : ''}" style="padding-left:12px">${verdict.map(l => `<p>${esc(l)}</p>`).join('')}</div>
    ${rep.errors.length ? `<div><h3>Errores del día</h3><ul class="small">${rep.errors.map(e => `<li>${esc(e)}</li>`).join('')}</ul></div>` : ''}
    ${rep.actions.length ? `<div><h3>Acciones correctivas para mañana</h3><ul class="small">${rep.actions.map(e => `<li>${esc(e)}</li>`).join('')}</ul></div>` : ''}</div>`;
}

export function reports(S) {
  const tab = S.parts[1] || 'dia';
  const t = today();
  const tabs = `<div class="tabs-inline">${[['dia', 'Diario'], ['semana', 'Semanal'], ['mes', 'Mensual']].map(([k, v]) => `<a href="#/informes/${k}" class="${tab === k ? 'active' : ''}">${v}</a>`).join('')}</div>`;
  if (tab === 'dia') {
    const day = S.reportDay && S.reportDay <= t ? S.reportDay : t;
    const rep = dailyReport(S.db, day);
    const fails = consecutiveFailures(S.db, addDays(day, -1));
    return `<h1>Informes</h1>${tabs}<div class="row"><button class="sm" data-act="report-day" data-day="${addDays(day, -1)}">← Anterior</button>${day < t ? `<button class="sm" data-act="report-day" data-day="${addDays(day, 1)}">Siguiente →</button>` : ''}</div>
      <div class="card section">${scoreBlock(rep)}</div>${dailyReportCard(S, rep, verdictFor(S, rep, { fails }))}`;
  }
  if (tab === 'semana') {
    const w = weeklyReport(S.db, t);
    const c = w.cur;
    return `<h1>Informes</h1>${tabs}
    <div class="grid g4"><div class="card"><h3>Promedio</h3><div class="kpi">${c.avgScore}</div><div class="small muted">semana anterior: ${w.prev.avgScore}</div></div>
      <div class="card"><h3>Tendencia</h3><div class="kpi ${w.trend === 'mejorando' ? 'ok' : w.trend === 'empeorando' ? 'bad' : ''}">${esc(w.trend)}</div><div class="small muted">${w.delta >= 0 ? '+' : ''}${w.delta} puntos</div></div>
      <div class="card"><h3>Días completos</h3><div class="kpi">${c.completeDays}/7</div></div>
      <div class="card"><h3>Entretenimiento</h3><div class="kpi">${hhmm(c.entertainment)}</div><div class="small muted">${c.entertainmentKnownDays} día(s) con datos</div></div></div>
    <div class="card section"><h3>Compromisos vs. acciones</h3><table><tr><th>Pilar</th><th class="num">Cumplidos</th><th class="num">Fallados</th><th class="num">Impedimentos</th><th class="num">Hecho</th><th class="num">Comprometido</th></tr>
      ${PILLARS.map(p => { const x = c.pillars[p]; return `<tr><td>${PILLAR_INFO[p].name}</td><td class="num ok">${x.daysMet}</td><td class="num ${x.daysFailed ? 'bad' : ''}">${x.daysFailed}</td><td class="num">${x.daysExcused}</td><td class="num">${fmtAmount(p, x.amount)}</td><td class="num">${fmtAmount(p, x.expected)}</td></tr>`; }).join('')}</table></div>
    <div class="grid g2 section"><div class="card"><h3>Puntuación diaria</h3>${bars(c.scores.map(s => ({ label: s.day, short: DOW[weekdayOfKey(s.day)].slice(0, 2), value: s.hasData ? s.score : null, complete: s.complete })), { max: 100, colorFn: d => d.complete ? '#22c55e' : d.value < 60 ? '#ef4444' : '#d4d4d4' })}</div>
      <div class="card"><h3>Patrones</h3>
        <p class="small">Compromiso que más incumples: <b>${w.ranking[0].failed ? PILLAR_INFO[w.ranking[0].p].name + ` (${w.ranking[0].failed} días)` : 'ninguno'}</b></p>
        <p class="small">Horarios más problemáticos: <b>${w.worst.length ? w.worst.map(x => `${x.h}:00 (${x.c})`).join(', ') : 'sin datos de aperturas'}</b></p>
        <p class="small">Desbloqueos voluntarios: <b>${c.unlocks}</b> · Impedimentos: <b>${c.impediments.length}</b></p></div></div>
    ${adReportLine(S)}
    <div class="card section"><h3>Ajustes para la próxima semana</h3>${w.adjustments.length ? `<ul>${w.adjustments.map(a => `<li>${esc(a)}</li>`).join('')}</ul>` : '<p class="muted">Sin ajustes críticos. Mantén el estándar.</p>'}
      <h3 style="margin-top:14px">Reflexión espiritual (opcional)</h3><p class="small muted">¿Hiciste espacio para Dios esta semana? ¿Qué ocupó ese espacio cuando no lo hiciste? Escríbelo en tu diario privado.</p>
      ${hasApiKey() ? '<button class="sm" data-act="ask" data-q="Analiza mi última semana completa: consistencia en los cuatro pilares, patrones de procrastinación, horarios problemáticos, si estoy mejorando o empeorando, y propón ajustes concretos para la próxima semana.">Análisis profundo con el mentor de IA</button>' : ''}</div>`;
  }
  const mk = S.params.m || monthKey(t);
  const m = monthlyReport(S.db, mk, t);
  const c = m.cur, pv = m.prev;
  const [y, mo] = mk.split('-').map(Number);
  const prevM = mo === 1 ? `${y - 1}-12` : `${y}-${String(mo - 1).padStart(2, '0')}`;
  const nextM = mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, '0')}`;
  const cmp = (a, b) => (b === 0 ? '' : `<span class="small ${a >= b ? 'ok' : 'bad'}">${a >= b ? '▲' : '▼'} vs ${Math.round(b)}</span>`);
  return `<h1>Informes</h1>${tabs}<div class="row"><a class="btn sm" href="#/informes/mes?m=${prevM}">←</a><b>${esc(humanMonth(mk))}</b>${nextM <= monthKey(t) ? `<a class="btn sm" href="#/informes/mes?m=${nextM}">→</a>` : ''}</div>
  <div class="grid g4 section"><div class="card"><h3>Promedio</h3><div class="kpi">${c.avgScore}</div>${cmp(c.avgScore, pv.avgScore)}</div>
    <div class="card"><h3>Días completos</h3><div class="kpi">${c.completeDays}</div>${cmp(c.completeDays, pv.completeDays)}</div>
    <div class="card"><h3>Racha máxima del mes</h3><div class="kpi">${m.maxStreak}</div></div>
    <div class="card"><h3>Entretenimiento</h3><div class="kpi">${hhmm(c.entertainment)}</div><div class="small muted">${c.entertainmentKnownDays} días con datos</div></div></div>
  <div class="card section"><h3>Puntuación diaria</h3>${bars(c.scores.map(s => ({ label: s.day, short: s.day.slice(8), value: s.hasData ? s.score : null, complete: s.complete })), { max: 100, colorFn: d => d.complete ? '#22c55e' : d.value < 60 ? '#ef4444' : '#d4d4d4' })}</div>
  <div class="card section"><h3>Horas invertidas</h3><table><tr><th>Pilar</th><th class="num">Este mes</th><th class="num">Mes anterior</th><th class="num">Días cumplidos</th><th class="num">Días fallados</th></tr>
    ${PILLARS.map(p => `<tr><td>${PILLAR_INFO[p].name}</td><td class="num">${fmtAmount(p, c.pillars[p].amount)}</td><td class="num">${fmtAmount(p, pv.pillars[p].amount)}</td><td class="num ok">${c.pillars[p].daysMet}</td><td class="num ${c.pillars[p].daysFailed ? 'bad' : ''}">${c.pillars[p].daysFailed}</td></tr>`).join('')}</table></div>
  ${adReportLine(S)}
  <div class="card section"><h3>Compromisos incumplidos</h3>${m.failures.length ? `<ul class="list small">${m.failures.map(f => `<li><span>${f.day}</span><span class="bad">${f.failed.map(p => PILLAR_INFO[p].short).join(', ') || 'parcial'} · ${f.score}</span></li>`).join('')}</ul>` : '<p class="muted small">Ninguno con datos registrados.</p>'}
  ${hasApiKey() ? `<button class="sm" data-act="ask" data-q="Haz una auditoría integral de mi mes ${esc(mk)}: avances, compromisos incumplidos, comparación con el mes anterior y oportunidades de mejora concretas.">Auditoría con el mentor de IA</button>` : ''}</div>`;
}

function adReportLine(S) {
  if (!S.db.settings.autodominio?.inReports || !S.db.autodominio) return '';
  if (!S.ad) return '<p class="small muted section">Autodominio: desbloquea el módulo para incluir sus estadísticas en este informe.</p>';
  const a = adSummary(adStats(S.ad.data, today(), S.db.settings.tz));
  return `<div class="card section"><h3>Autodominio (privado)</h3><p class="small">Racha actual ${a.rachaActual} · máxima ${a.rachaMaxima} · este mes ${a.consistenciaMes ?? '—'}% · 90 días ${a.consistencia90d ?? '—'}% · impulsos superados ${a.impulsosSuperados60d}/${a.impulsosRegistrados60d}</p></div>`;
}

// ---------- Progreso ----------
export function progress(S) {
  const t = today();
  const year = Number(t.slice(0, 4));
  const st = streaks(S.db, t);
  const tot = totals(S.db);
  const pr = projections(S.db, t);
  const cache = new Map();
  const sc = k => { if (!cache.has(k)) cache.set(k, scoreDay(S.db, k)); return cache.get(k); };
  const last30 = lastNDays(t, 30);
  const weeks = Array.from({ length: 8 }, (_, i) => lastNDays(addDays(t, -7 * (7 - i)), 7));
  const weekData = weeks.map(w => { const ss = w.map(sc).filter(s => s.hasData); return { label: w[0], short: w[0].slice(5), value: ss.length ? Math.round(ss.reduce((a, s) => a + s.score, 0) / ss.length) : null }; });
  const failures = last30.map(sc).filter(s => s.hasData && !s.complete).reverse().slice(0, 15);
  const p30 = periodStats(S.db, last30);
  const months = Array.from({ length: 6 }, (_, i) => { const d = new Date(Date.UTC(year, Number(t.slice(5, 7)) - 1 - (5 - i), 1)); return d.toISOString().slice(0, 7); });
  const monthData = months.map(mk => { const r = monthlyReport(S.db, mk, t); return { label: mk, short: mk.slice(5), value: r.cur.trackedDays ? r.cur.avgScore : null }; });
  return `<h1>Progreso</h1>
  <div class="card section"><div class="row between"><h3>Calendario ${year}</h3><span class="small muted">Rachas: actual ${st.all.current} · máxima ${st.all.max}</span></div>${heatmap(year, k => { const s = sc(k); return s.hasData ? s : null; }, t)}</div>
  <div class="grid g4 section">
    <div class="card"><h3>Horas de estudio de trading</h3><div class="kpi">${(tot.trading / 60).toFixed(1)}</div></div>
    <div class="card"><h3>Horas de ejercicio</h3><div class="kpi">${(tot.exercise / 60).toFixed(1)}</div></div>
    <div class="card"><h3>Páginas leídas</h3><div class="kpi">${Math.round(tot.reading)}</div></div>
    <div class="card"><h3>Días con tiempo para Dios</h3><div class="kpi">${tot.godDays}</div><div class="small muted">${(tot.god / 60).toFixed(1)} h en total</div></div></div>
  <div class="grid g2 section"><div class="card"><h3>Promedio semanal (8 semanas)</h3>${bars(weekData, { max: 100 })}</div>
    <div class="card"><h3>Promedio mensual (6 meses)</h3>${bars(monthData, { max: 100 })}</div></div>
  <div class="grid g2 section"><div class="card"><h3>Rachas por compromiso</h3><table><tr><th></th><th class="num">Actual</th><th class="num">Máxima</th></tr>${PILLARS.map(p => `<tr><td>${PILLAR_INFO[p].name}</td><td class="num">${st[p].current}</td><td class="num">${st[p].max}</td></tr>`).join('')}<tr><td>Límite de pantalla</td><td class="num">${st.distraction.current}</td><td class="num">${st.distraction.max}</td></tr></table></div>
    <div class="card"><h3>Objetivos vs. resultados (30 días)</h3><table><tr><th></th><th class="num">Hecho</th><th class="num">Comprometido</th><th class="num">%</th></tr>${PILLARS.map(p => { const x = p30.pillars[p]; const pct = x.expected ? Math.round(x.amount / x.expected * 100) : 0; return `<tr><td>${PILLAR_INFO[p].short}</td><td class="num">${fmtAmount(p, x.amount)}</td><td class="num">${fmtAmount(p, x.expected)}</td><td class="num ${pct >= 100 ? 'ok' : pct < 60 ? 'bad' : ''}">${pct}%</td></tr>`; }).join('')}</table></div></div>
  <div class="grid g2 section"><div class="card"><h3>Tiempo de entretenimiento (30 días)</h3>${line(last30.map(k => ({ label: k.slice(5), value: sc(k).distraction.minutes })), { goal: S.db.settings.entertainmentLimit, color: '#ef4444' })}</div>
    <div class="card"><h3>Historial de incumplimientos (30 días)</h3>${failures.length ? `<ul class="list small">${failures.map(f => `<li><span>${f.day}</span><span class="bad">${f.failed.map(p => PILLAR_INFO[p].short).join(', ') || 'parcial'} · ${f.score}</span></li>`).join('')}</ul>` : '<p class="small muted">Sin incumplimientos registrados.</p>'}</div></div>
  <div class="card section"><h3>Proyecciones matemáticas</h3>
    <p class="small muted">Promedio diario de los últimos ${pr.basisDays} días multiplicado por el tiempo. Es aritmética, no una predicción ni una garantía de éxito económico, profesional o espiritual.</p>
    <table><tr><th>Horizonte</th><th class="num">Trading (h)</th><th class="num">Ejercicio (h)</th><th class="num">Dios (h)</th><th class="num">Páginas</th><th class="num">≈ libros*</th></tr>
    ${pr.out.map(o => `<tr><td>${o.years} año${o.years > 1 ? 's' : ''} a tu ritmo actual</td><td class="num">${Math.round(o.tradingHours)}</td><td class="num">${Math.round(o.exerciseHours)}</td><td class="num">${Math.round(o.godHours)}</td><td class="num">${Math.round(o.pages)}</td><td class="num">${o.books.toFixed(1)}</td></tr>`).join('')}
    ${pr.ifGoalsMet.map(o => `<tr class="dim"><td>${o.years} año${o.years > 1 ? 's' : ''} si cumples tus metas</td><td class="num">${Math.round(o.tradingHours)}</td><td class="num">${Math.round(o.exerciseHours)}</td><td class="num">${Math.round(o.godHours)}</td><td class="num">${Math.round(o.pages)}</td><td></td></tr>`).join('')}</table>
    <p class="small dim">*Suponiendo libros de 250 páginas.</p></div>
  <p class="small section"><a href="#/futuro">Tu futuro según tus acciones</a> · <a href="#/tiempo">Auditoría de tu tiempo</a> · <a href="#/historial">Historial de modificaciones</a></p>`;
}

// ---------- Mentor ----------
const QUESTIONS = ['¿Estoy siendo disciplinado?', '¿Cuánto tiempo desperdicié esta semana?', '¿Qué compromisos incumplo más?', '¿Estoy haciendo espacio para Dios en mi vida?',
  '¿Qué patrones de autosabotaje estoy repitiendo?', '¿Estoy mejorando?', '¿Qué debo corregir mañana?', '¿Mis acciones son coherentes con mis ambiciones y valores?'];

export function mentor(S) {
  const locked = keyLocked();
  const hasKey = hasApiKey() && !locked;
  const ms = memSettings(S.db);
  const sp = spendSummary(S.db, today()), bud = budgetOf(S.db);
  const rep = dailyReport(S.db, today());
  const local = verdictFor(S, rep, { fails: consecutiveFailures(S.db, addDays(today(), -1)) });
  const lv = mentorFor(S).ctx.intensity;
  return `<div class="row between"><h1>Mentor</h1><div class="row"><a class="btn sm" href="#/mentor/config">Personalidad · nivel ${lv.level}${lv.adapted ? ' (adaptado)' : ''}</a><a class="btn sm" href="#/mentor/memoria">Memoria</a><a class="btn sm" href="#/mentor/biblioteca">Biblioteca</a></div></div>
  <div class="card mentor section"><h3>Evaluación local (sin internet)</h3>${local.map(l => `<p>${esc(l)}</p>`).join('')}</div>
  ${locked ? `<form class="banner neutral section row" data-form="key-unlock"><b>Tu clave está cifrada.</b><input name="pass" type="password" placeholder="Frase de la clave" autocomplete="current-password" style="flex:1"><button type="submit">Desbloquear</button></form>` : ''}
  ${hasKey || locked ? '' : `<div class="banner neutral section"><b>Conversación con IA desactivada.</b><p class="small">Para conversar con el mentor usando tus estadísticas reales, añade una clave de la API de Anthropic en <a href="#/ajustes">Ajustes</a>. Cada pregunta cuesta aproximadamente entre 3 y 10 centavos de dólar con Opus 5.5 (unos 6.000 tokens de contexto más la respuesta). Sin clave, todas las reglas, advertencias e informes siguen funcionando.</p></div>`}
  <div class="section"><div class="checks">${QUESTIONS.map(q => `<button class="sm" data-act="ask" data-q="${esc(q)}" ${hasKey && !S.busy ? '' : 'disabled'}>${esc(q)}</button>`).join('')}</div></div>
  <div class="chat section">${S.chat.map(m => `<div class="msg ${m.role === 'user' ? 'user' : 'ai'}">${esc(m.content) || '<span class="muted">Pensando…</span>'}${m.quality && !m.quality.ok ? `<div class="small bad" style="margin-top:6px">Autoevaluación: esta respuesta no cumplió el protocolo del mentor (${esc(m.quality.issues.map(i => i.msg).join(' '))}). No la tomes como válida.</div>` : ''}${m.rubric ? `<div class="small ${m.rubric.pass ? 'dim' : 'bad'}" style="margin-top:6px">Calidad ${m.rubric.score}/100${m.rubric.pass ? '' : ' · no alcanzó el estándar: ' + esc(m.rubric.feedback.join(' '))}</div>` : ''}</div>`).join('')}</div>
  <form data-form="chat" class="row section"><input name="q" placeholder="Pregúntale a tu mentor…" style="flex:1" ${hasKey ? '' : 'disabled'}><button class="primary" type="submit" ${hasKey && !S.busy ? '' : 'disabled'}>Enviar</button>${S.chat.length ? '<button class="ghost" data-act="chat-clear">Nueva conversación</button>' : ''}</form>
  <p class="small muted">Memoria: ${ms.enabled ? `<b>activada</b>: la conversación se guarda en este dispositivo y el mentor recuerda compromisos y sesiones anteriores (lo íntimo o espiritual personal ${ms.keepSensitive ? 'se conserva' : 'no se conserva'} y ${ms.sendSensitive ? 'sí' : 'no'} se envía a la IA).` : 'desactivada: nada de la conversación se guarda.'} <a href="#/mentor/memoria">Ver y gestionar lo que recuerda</a>. Gasto este mes: ${sp.monthUSD.toFixed(2)} de ${bud.monthlyUSD} USD · ${sp.todayCalls}/${bud.dailyRequests} consultas hoy.</p>
  <p class="small muted">Se envía a Claude un resumen agregado de tus registros (puntuaciones, minutos, estados, temas de trading). Tu diario espiritual ${S.db.settings.mentor.includeJournal ? '<b>sí se incluye</b> porque lo activaste' : 'no se envía'}. Modelo: ${esc(S.db.settings.mentor.model)}.</p>`;
}

function budgetForm(S) {
  const b = budgetOf(S.db), sp = spendSummary(S.db, today());
  return `<form class="stack" data-form="budget"><h4>Presupuesto y gasto</h4>
    <p class="small muted">Este mes: <b>${sp.monthUSD.toFixed(3)} USD</b> en ${sp.monthCalls} consultas (estimado con los precios públicos y los tokens que devuelve la API). Total histórico: ${sp.totalUSD.toFixed(2)} USD. Si una consulta no cabe en el presupuesto, la app no la envía.</p>
    <div class="fields"><div><label>Presupuesto mensual (USD)</label><input name="monthlyUSD" type="number" step="0.5" min="0" value="${b.monthlyUSD}"></div>
    <div><label>Consultas por día</label><input name="dailyRequests" type="number" min="0" value="${b.dailyRequests}"></div>
    <div><label>Máx. tokens de respuesta</label><input name="maxOutputTokens" type="number" min="1024" max="16000" value="${b.maxOutputTokens}"></div>
    <div><label>Segundos entre consultas</label><input name="minSecondsBetween" type="number" min="0" value="${b.minSecondsBetween}"></div>
    <div><label>Regenerar respuestas flojas (0-2, cada una cuesta otra consulta)</label><input name="regenerations" type="number" min="0" max="2" value="${b.regenerations}"></div></div>
    <button type="submit">Guardar presupuesto</button></form>`;
}


function serverCard(S) {
  const c = serverConfig();
  if (!c?.token) return `<form class="card section stack" data-form="server-pair"><h3>Servidor propio (opcional)</h3>
    <p class="small muted">Sirve para tres cosas: sincronizar el iPhone y la PC (cifrado de extremo a extremo: el servidor sólo guarda un bloque ilegible), recibir avisos con la app cerrada y que la clave de la IA viva en el servidor y no en el teléfono. Es un servidor tuyo en Cloudflare (plan gratuito); la guía está en server/README.md. Sin servidor la app funciona igual, sólo en este dispositivo.</p>
    <div class="fields"><div><label>Dirección del servidor</label><input name="url" type="url" placeholder="https://disciplina365.tu-cuenta.workers.dev" autocomplete="off"></div>
    <div><label>Token de administrador</label><input name="admin" type="password" autocomplete="off"></div>
    <div><label>Nombre de este dispositivo</label><input name="name" placeholder="iPhone / PC"></div></div>
    <p class="small muted">El token de administrador sólo se usa para emparejar y no se guarda. Este dispositivo recibe su propio token, que puedes revocar.</p>
    <button type="submit">Emparejar este dispositivo</button></form>`;
  const f = c.features || {};
  const devs = Array.isArray(S.devices) ? `<ul class="small">${S.devices.map(d => `<li>${esc(d.name)}${d.me ? ' (este)' : ''} · desde ${esc((d.createdAt || '').slice(0, 10))}${d.revoked ? ' · <b>revocado</b>' : ` <button class="sm danger" data-act="device-revoke" data-id="${esc(d.id)}">Revocar</button>`}</li>`).join('')}</ul>
    <input id="admin-revoke" type="password" placeholder="Token de administrador (sólo para revocar otro dispositivo)" autocomplete="off">` : '';
  return `<div class="card section stack"><h3>Servidor propio</h3>
    <p class="small muted">Conectado a <b>${esc(c.url)}</b> como «${esc(c.name || '')}».</p>
    <h4>Sincronización</h4>${c.sync ? `<p class="small">Activada. Última: ${c.lastSync ? esc(new Date(c.lastSync).toLocaleString('es-DO')) : 'todavía no'}${c.pending ? ' · <b>pendiente</b> (se reintenta al volver internet)' : ''}${c.lastError ? ` · último error: ${esc(c.lastError)}` : ''}</p>
      <div class="row"><button data-act="sync-now">Sincronizar ahora</button></div>` : `<form class="stack" data-form="server-sync"><p class="small muted">Elige una frase (mín. 10 caracteres) y usa la misma en todos tus dispositivos. Cifra tus datos antes de salir de aquí; el servidor no la conoce y, si la olvidas, nadie puede leer la copia del servidor (tus datos locales siguen intactos).</p>
      <input name="pass" type="password" placeholder="Frase de sincronización" autocomplete="new-password"><button type="submit">Activar sincronización</button></form>`}
    <h4>Avisos con la app cerrada</h4>${f.push === false ? '<p class="small muted">El servidor no tiene las claves de avisos configuradas.</p>' : `<p class="small muted">${c.push ? 'Activados.' : 'Desactivados.'} El servidor sólo conoce las horas; el texto del aviso lo arma tu teléfono y no dice nada íntimo. En iPhone necesitas iOS 16.4+ y abrir la app desde la pantalla de inicio.</p>
      <div class="row">${c.push ? '<button data-act="push-off">Desactivar avisos</button>' : '<button data-act="push-on">Activar avisos</button>'}</div>`}
    <h4>Clave de la IA en el servidor</h4>${f.proxy ? `<p class="small muted">${c.proxy ? 'El mentor usa la clave del servidor (con su propio tope mensual).' : 'El mentor usa la clave de este dispositivo.'}</p>
      <div class="row">${c.proxy ? '<button data-act="proxy-off">Usar la clave de este dispositivo</button>' : '<button data-act="proxy-on">Usar la clave del servidor</button>'}</div>` : '<p class="small muted">El servidor no tiene una clave de IA guardada.</p>'}
    <h4>Dispositivos</h4><div class="row"><button class="sm" data-act="devices-load">Ver dispositivos</button><button class="sm danger" data-act="server-disconnect">Desconectar este dispositivo</button></div>${devs}</div>`;
}

// ---------- Ajustes ----------
export function settings(S) {
  const st = S.db.settings;
  const notif = 'Notification' in window ? Notification.permission : 'no disponible';
  return `<h1>Ajustes</h1>
  <form class="card section stack" data-form="goals"><h3>Objetivos (cada cambio queda registrado y rige desde hoy)</h3>
    <div class="fields">${PILLARS.map(p => `<div><label>${PILLAR_INFO[p].name} (${PILLAR_INFO[p].unit})</label><input name="goal_${p}" type="number" min="1" value="${st.goals[p]}"></div>`).join('')}
    <div><label>Límite de entretenimiento (min)</label><input name="entertainmentLimit" type="number" min="0" value="${st.entertainmentLimit}"></div>
    <div><label>Advertencia 1 (min)</label><input name="w1" type="number" value="${st.warnings[0]}"></div><div><label>Advertencia 2</label><input name="w2" type="number" value="${st.warnings[1]}"></div><div><label>Advertencia final</label><input name="w3" type="number" value="${st.warnings[2]}"></div></div>
    <div><label>Motivo del cambio</label><input name="reason" placeholder="¿Por qué cambias este objetivo?"></div><button class="primary" type="submit">Guardar objetivos</button></form>

  <form class="card section stack" data-form="prefs"><h3>Horarios y preferencias (zona: ${esc(st.tz)})</h3>
    <div class="fields"><div><label>Despertar</label><input name="wakeTime" type="time" value="${st.wakeTime}"></div><div><label>Dormir</label><input name="sleepTime" type="time" value="${st.sleepTime}"></div>
    <div><label>Revisión nocturna</label><input name="nightReviewTime" type="time" value="${st.nightReviewTime}"></div>
    <div><label>Día de iglesia</label><select name="churchDay">${DOW.map((d, i) => `<option value="${i}" ${i === st.churchDay ? 'selected' : ''}>${d}</option>`).join('')}</select></div><div><label>Hora de iglesia</label><input name="churchTime" type="time" value="${st.churchTime}"></div>
    <div><label>Plan bíblico</label><select name="biblePlan"><option value="">Ninguno</option>${Object.entries(PLANS).map(([k, v]) => `<option value="${k}" ${st.biblePlan?.id === k ? 'selected' : ''}>${esc(v.name)}</option>`).join('')}</select></div></div>
    <div><label>Apps distractoras que supervisas (separadas por comas)</label><input name="apps" value="${esc(st.distractingApps.join(', '))}"></div>
    <div class="fields"><div><label>Modelo del mentor</label><select name="model">${['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'].map(m => `<option ${m === st.mentor.model ? 'selected' : ''}>${m}</option>`).join('')}</select></div></div>
    <div class="checks"><label><input type="checkbox" name="includeJournal" ${st.mentor.includeJournal ? 'checked' : ''}>Permitir que el mentor de IA lea las entradas del diario que yo marque (desactivado por defecto)</label></div>
    <button type="submit">Guardar preferencias</button></form>

  <div class="grid g2 section">
    <div class="card stack"><h3>Mentor de IA (Claude)</h3>
      <form class="stack" data-form="apikey">
      <p class="small muted">${{ none: 'Sin clave.', local: 'Clave guardada en este dispositivo.', session: 'Clave sólo para esta sesión.', encrypted: keyLocked() ? 'Clave cifrada (bloqueada).' : 'Clave cifrada (desbloqueada en esta sesión).' }[keyMode()]} Usa una clave exclusiva para esta app, con límite de gasto en console.anthropic.com: ese límite es el único que nadie puede saltarse. La clave nunca se exporta ni se sincroniza.</p>
      <input name="key" type="password" placeholder="sk-ant-…" autocomplete="off">
      <select name="mode"><option value="encrypted">Cifrada con una frase (recomendado)</option><option value="session">Sólo mientras la app esté abierta</option><option value="local">Guardada sin cifrar en este dispositivo</option></select>
      <input name="pass" type="password" placeholder="Frase para cifrar (si eliges cifrada)" autocomplete="new-password">
      <div class="row"><button type="submit">Guardar clave</button>${hasApiKey() ? '<button class="danger" data-act="api-key-clear">Eliminar clave</button>' : ''}${keyMode() === 'encrypted' && !keyLocked() ? '<button class="ghost" data-act="key-lock">Bloquear</button>' : ''}</div></form>
      ${budgetForm(S)}</div>
    <div class="card stack"><h3>Notificaciones</h3><p class="small muted">Permiso: <b>${esc(notif)}</b>. En iPhone las notificaciones web sólo funcionan con la app instalada en la pantalla de inicio y no se pueden programar con la app cerrada; para recordatorios fiables usa los Atajos de iOS.</p>
      <div class="row"><button data-act="notif-perm">Permitir notificaciones</button><button data-act="notif-test">Probar</button></div><a class="btn" href="#/atajos">Configurar recordatorios y monitoreo con Atajos</a></div>
  </div>

  ${serverCard(S)}

  <div class="grid g2 section">
    <div class="card stack"><h3>Diario espiritual</h3>${st.journalCrypto ? '<p class="small">Cifrado activado. La frase no se guarda en ningún sitio: si la olvidas, las entradas cifradas no se pueden recuperar.</p>' : `
      <form data-form="journal-setup" class="stack"><p class="small muted">Cifra tu diario con una frase. Las entradas actuales también se cifrarán.</p>
      <input name="pass" type="password" placeholder="Frase (mín. 8 caracteres)" autocomplete="new-password"><input name="pass2" type="password" placeholder="Repite la frase" autocomplete="new-password"><button type="submit">Activar cifrado</button></form>`}</div>
    <div class="card stack"><h3>Copias de seguridad y exportación</h3>
      <p class="small muted">Última copia: ${st.lastBackup ? esc(st.lastBackup.slice(0, 10)) : 'nunca'} · Almacenamiento: ${esc(window.__d365?.storageMode?.() || '')}</p>
      <div class="row"><button class="sm" data-act="export-json">Exportar todo (JSON)</button><button class="sm" data-act="export-csv">Registros (CSV)</button><button class="sm" data-act="export-ai">Resumen para Claude</button><button class="sm" data-act="persist">Pedir almacenamiento persistente</button></div>
      <form data-form="backup" class="row"><input name="pass" type="password" placeholder="Frase para cifrar la copia" style="flex:1" autocomplete="new-password"><button type="submit">Copia cifrada</button></form></div>
  </div>

  <form class="card section stack" data-form="import"><h3>Sincronizar / restaurar desde archivo</h3>
    <p class="small muted">Exporta en un dispositivo y fusiona aquí (por ejemplo, vía iCloud Drive o OneDrive). La fusión conserva el historial: por cada registro gana la versión más reciente.</p>
    <input type="file" accept=".json,application/json"><input name="pass" type="password" placeholder="Frase (sólo si la copia está cifrada)"><button type="submit">Importar y fusionar</button></form>

  <form class="card section stack" data-form="wipe" style="border-color:rgba(239,68,68,.4)"><h3>Eliminar todos mis datos</h3>
    <p class="small muted">Borra permanentemente todo lo guardado en este dispositivo, incluida la clave de API. Haz una copia antes. Escribe ELIMINAR para confirmar.</p>
    <input name="confirm" placeholder="ELIMINAR"><button class="danger" type="submit">Eliminar definitivamente</button></form>`;
}

export function historyView(S) {
  const gh = [...S.db.goalHistory].reverse();
  const audit = [...S.db.audit].reverse().slice(0, 200);
  const col = { activities: 'Registro', screen: 'Pantalla', impediments: 'Impedimento', journal: 'Diario', settings: 'Ajuste', books: 'Libro', appOpens: 'Apertura', church: 'Iglesia', bibleProgress: 'Plan bíblico', reviews: 'Revisión' };
  return `<h1>Historial</h1>
  <div class="card section"><h3>Cambios de objetivos</h3>${gh.length ? `<table><tr><th>Fecha</th><th>Campo</th><th>De</th><th>A</th><th>Motivo</th></tr>${gh.map(g => `<tr><td>${esc(g.at.slice(0, 10))}</td><td>${esc(g.field)}</td><td>${esc(JSON.stringify(g.from))}</td><td>${esc(JSON.stringify(g.to))}</td><td class="small">${esc(g.reason || '—')}</td></tr>`).join('')}</table>` : '<p class="small muted">Sin cambios.</p>'}</div>
  <div class="card section"><h3>Modificaciones (últimas 200)</h3><table><tr><th>Fecha</th><th>Tipo</th><th>Acción</th><th>Detalle</th></tr>${audit.map(a => `<tr><td class="small">${esc(a.at.slice(0, 16).replace('T', ' '))}</td><td>${esc(col[a.collection] || a.collection)}</td><td>${esc(a.action)}</td><td class="small muted">${esc(a.reason || '')} ${a.action === 'corregir' && a.before ? esc(diffText(a.before, a.after)) : ''}</td></tr>`).join('')}</table></div>`;
}

function diffText(b, a) {
  return Object.keys(a || {}).filter(k => !['updatedAt'].includes(k) && JSON.stringify(a[k]) !== JSON.stringify(b[k])).map(k => `${k}: ${JSON.stringify(b[k])} → ${JSON.stringify(a[k])}`).join('; ');
}

// ---------- Corrección / anulación ----------
export function openEdit(S, col, id) {
  const r = S.db[col].find(x => x.id === id);
  if (!r) return;
  const fields = col === 'screen'
    ? `<div><label>Entretenimiento (min)</label><input name="entertainmentMinutes" type="number" value="${r.entertainmentMinutes ?? ''}"></div><div><label>Total (min)</label><input name="totalMinutes" type="number" value="${r.totalMinutes ?? ''}"></div>`
    : r.pillar === 'reading' ? `<div><label>Páginas</label><input name="pages" type="number" value="${r.pages ?? ''}"></div>` : `<div><label>Minutos</label><input name="minutes" type="number" value="${r.minutes ?? ''}"></div>`;
  document.getElementById('overlay').innerHTML = `<div class="focus-mode" style="background:rgba(0,0,0,.85)"><form class="card stack" data-form="edit" data-col="${col}" data-id="${id}" style="width:min(460px,92vw);text-align:left">
    <h2>Corregir registro</h2><div class="fields">${fields}<div><label>Día</label><input name="day" type="date" value="${r.day}" max="${today()}"></div></div>
    <div><label>Motivo de la corrección (obligatorio)</label><input name="reason" required></div>
    <p class="small muted">El valor anterior se conserva en el historial de modificaciones.</p>
    <div class="row"><button class="primary" type="submit">Guardar corrección</button><button class="ghost" data-act="close-overlay">Cancelar</button></div></form></div>`;
}

export function openVoid(S, col, id) {
  document.getElementById('overlay').innerHTML = `<div class="focus-mode" style="background:rgba(0,0,0,.85)"><form class="card stack" data-form="void" data-col="${col}" data-id="${id}" style="width:min(460px,92vw);text-align:left">
    <h2>${col === 'journal' ? 'Borrar entrada del diario' : 'Anular registro'}</h2>
    <p class="small muted">${col === 'journal' ? 'El texto se elimina definitivamente. Sólo queda constancia de que existió una entrada.' : 'El registro deja de contar, pero sigue visible en tu historial. No se borra el historial negativo.'}</p>
    <div><label>Motivo</label><input name="reason" required></div>
    <div class="row"><button class="danger" type="submit">Confirmar</button><button class="ghost" data-act="close-overlay">Cancelar</button></div></form></div>`;
}

// ---------- Guía de Atajos ----------
export function shortcuts() {
  const base = appUrl();
  return `<h1>iPhone: Atajos y Tiempo en pantalla</h1>
  <p class="muted">Estos pasos convierten tu iPhone en parte del sistema sin spyware ni accesos ocultos: todo lo configuras tú, es visible en la app Atajos y lo puedes desactivar cuando quieras. Dirección de tu app: <code>${esc(base)}</code></p>
  <div class="card section stack"><h3>1. Límites reales de apps (restricción del sistema)</h3>
    <p class="small">Ajustes → Tiempo en pantalla → Límites de uso de apps → Añadir límite → Redes sociales + Juegos → 1 h diaria. Activa «Bloquear al final del límite». Usa un código de Tiempo en pantalla que no memorices fácilmente (puedes pedir a alguien de confianza que lo ponga). Las llamadas y apps esenciales nunca se bloquean: añádelas a «Permitidas siempre».</p></div>
  <div class="card section stack"><h3>2. Interceptar aperturas de apps distractoras</h3>
    <p class="small">Crea el atajo <b>D365 Interceptar</b> (recibe texto):</p>
    <ol class="small"><li>Obtener archivo «d365-permiso.txt» de iCloud Drive/Shortcuts (desactiva «Mostrar error si no existe»).</li>
    <li>Si el archivo tiene algún valor → Obtener detalles: fecha de modificación → Obtener tiempo entre fecha de modificación y fecha actual, en minutos → Si es menor que 15 → Detener este atajo.</li>
    <li>URL: <code>${esc(base)}#/intercept?app=</code> + Entrada del atajo → Abrir URL.</li></ol>
    <p class="small">Luego, en Automatización → Nueva → App → elige Instagram (repite para TikTok, YouTube, X y tus juegos) → «Se abre» → «Ejecutar inmediatamente» → acciones: Texto «Instagram» → Ejecutar atajo «D365 Interceptar».</p>
    <p class="small">Crea también <b>D365 Permitir</b>: Fecha actual → Guardar archivo en iCloud Drive/Shortcuts/d365-permiso.txt (sobrescribir) → Mostrar notificación «Permiso de 15 min registrado». La app lo llama cuando eliges «Continuar de todas formas».</p></div>
  <div class="card section stack"><h3>3. Recordatorios que no dependen de tener la app abierta</h3>
    <p class="small">Automatización → Hora del día → Ejecutar inmediatamente → Mostrar notificación / Abrir URL:</p>
    <table><tr><th>Hora</th><th>Acción</th></tr>
    <tr><td>Al despertar</td><td>Abrir URL <code>${esc(base)}#/manana</code></td></tr>
    <tr><td>12:30</td><td>Notificación «Compromisos: Dios 15, Trading 45, Ejercicio 30, Lectura 1»</td></tr>
    <tr><td>19:00</td><td>Notificación «Revisa qué compromisos siguen pendientes»</td></tr>
    <tr><td>Revisión nocturna</td><td>Abrir URL <code>${esc(base)}#/noche</code></td></tr>
    <tr><td>Sábado 20:00</td><td>Notificación «Mañana: iglesia»</td></tr>
    <tr><td>Domingo 20:00</td><td>Abrir URL <code>${esc(base)}#/informes/semana</code></td></tr></table></div>
  <div class="card section stack"><h3>4. Modo de concentración</h3>
    <p class="small">Crea un Enfoque llamado «Disciplina» (Ajustes → Enfoque) que silencie redes sociales pero permita llamadas de favoritos y emergencias. Crea el atajo <b>D365 Concentración</b>: Activar/desactivar Enfoque «Disciplina» → Activar hasta: dentro de 1 hora. El botón «Activar Enfoque del iPhone» de la app lo ejecuta.</p></div>
  <div class="card section stack"><h3>5. Ejercicio desde Apple Salud</h3>
    <p class="small">Atajo <b>D365 Ejercicio</b>: Buscar muestras de salud → Tipo: Minutos de ejercicio, Fecha de inicio: hoy → Calcular estadísticas: Suma → URL <code>${esc(base)}#/import?pillar=exercise&amp;minutes=</code> + resultado → Abrir URL. Funciona si tienes Apple Watch o una app que escriba minutos de ejercicio en Salud.</p></div>
  <p class="small muted">Estas configuraciones no se han podido probar en tu iPhone desde aquí. Si un paso no coincide con tu versión de iOS, dímelo y lo ajusto.</p>`;
}
