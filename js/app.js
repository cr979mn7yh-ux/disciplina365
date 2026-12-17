// Disciplina 365: aplicación principal (enrutador, estado y acciones).
import { load, save, wipe, requestPersistence, storageMode, status as storeStatus, onStatus, onRemoteChange, readStored } from './db.js';
import { dayKey, addDays, humanDay } from './core/dates.js';
import { PILLARS } from './core/model.js';
import { addRecord, updateRecord, deleteRecord, setSetting } from './core/ops.js';
import { scoreDay } from './core/scoring.js';
import { mergeDB, sanitizeDB } from './core/merge.js';
import { deriveKey, encryptText, decryptText, newSalt, makeVerifier, checkVerifier, encryptBackup, decryptBackup } from './core/crypto.js';
import { summaryForAI } from './core/reports.js';
import { distractionWarning, MENTOR_SYSTEM_PROMPT, AUTODOMINIO_PROMPT } from './core/mentor.js';
import { createMentor, normalizeKB, setCustomRules, INTENSITY, CRISIS_RESOURCES, principlesFor } from './core/personality.js';
import { addLibraryItem, setLibraryStatus } from './core/library.js';
import { mentorFor } from './ui/mentorui.js';
import { getTimer, startTimer, pauseTimer, resumeTimer, stopTimer, discardTimer, elapsedMs, fmtClock } from './timer.js';
import { askMentor, getApiKey, setApiKey, unlockApiKey, lockApiKey } from './ai.js';
import { toast, formData, download, readFile, ICONS, esc, lsGet, lsSet } from './ui/util.js';
import * as V from './ui/views.js';
import * as V2 from './ui/views2.js';
import * as V3 from './ui/views3.js';
import { evaluatePromises, evaluateInterventions, detectInterventions } from './core/engine.js';
import { planToICS, weeklyAlertsICS, toMin, wakeFor, pushSchedule } from './core/planner.js';
import { serverConfig, pairDevice, enableSync, runSync, enablePush, updatePushSchedule, disablePush, setProxy, listDevices, revokeDevice, disconnect } from './server.js';
import { memSettings, currentConversation, startConversation, appendMessage, messagesOf, sessionHistory, memoryContext, consolidate, correctMemory, forgetMemory, forgetConversation, exportMemory, addMemory } from './core/memory.js';
import { checkBudget, recordSpend, budgetOf } from './core/spend.js';
import { rubric, regenerationNote } from './core/quality.js';
import { createVault, openVault, sealVault, adStats, adSummary } from './core/autodominio.js';
import { verseOfDay } from './core/bible.js';
import { toCSV } from './ui/export.js';

export const S = { db: null, route: '', parts: [], params: {}, journalKey: null, chat: [], pendingTimer: null, busy: false, reportDay: null, ad: null, adTouched: 0, urge: null, kb: [], kbMeta: null, persona: null };
export const today = () => dayKey(new Date(), S.db.settings.tz);
// Guardar de verdad: si otra pestaña escribió, se fusiona; si falla, se avisa y no se confirma nada.
async function persist({ fromSync = false } = {}) {
  const r = await save(S.db);
  if (r.merged && r.db) { const rev = r.db.rev; S.db = mergeDB(r.db, S.db).db; S.db.rev = rev; }
  if (r.ok && !fromSync) scheduleSync();
  return r;
}

// ---------- Servidor opcional: sincronización automática y avisos push ----------
let syncTimer = null;
function scheduleSync(ms = 15000) { if (!serverConfig()?.sync) return; clearTimeout(syncTimer); syncTimer = setTimeout(() => doSync(), ms); }
async function doSync({ manual = false } = {}) {
  if (!serverConfig()?.sync) return;
  try {
    const res = await runSync(S.db);
    if (!res) return;
    const rev = S.db.rev;
    S.db = mergeDB(res.db, S.db).db; S.db.rev = rev; // conserva lo que cambiaste mientras sincronizaba
    await persist({ fromSync: true });
    if (manual || res.stats.added || res.stats.updated) { if (!['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) render(); }
    if (manual) toast(`Sincronizado: ${res.stats.added} nuevos y ${res.stats.updated} actualizados desde tus otros dispositivos.`);
  } catch (e) {
    if (manual || e.code === 'pass' || e.code === 'auth') toast(e.message);
  }
}
async function refreshPush(force = false) {
  const c = serverConfig();
  if (!c?.push) return;
  const key = 'd365-push-day';
  if (!force && lsGet(key) === today()) return;
  try { await updatePushSchedule(pushSchedule(S.db, today())); lsSet(key, today()); } catch { /* se reintenta otro día */ }
}
function saveBanner() {
  let el = document.getElementById('save-banner');
  if (!el) { el = document.createElement('div'); el.id = 'save-banner'; el.className = 'banner danger'; el.setAttribute('role', 'alert'); document.body.prepend(el); }
  el.hidden = storeStatus.ok;
  el.innerHTML = storeStatus.ok ? '' : `<b>Tus últimos cambios NO se han guardado.</b> ${esc(storeStatus.lastError || '')} Libera espacio o exporta una copia ahora (Más → Ajustes → Copia de seguridad). <button data-act="retry-save">Reintentar</button>`;
}

// ---------- Navegación ----------
const NAV = [
  ['', 'Hoy', 'hoy'], ['dios', 'Dios', 'dios'], ['informes', 'Informes', 'informes'],
  ['progreso', 'Progreso', 'progreso'], ['mentor', 'Mentor', 'mentor'], ['mas', 'Más', 'ajustes'],
];
const AD_ROUTES = new Set(['autodominio', 'control']);

function parseHash() {
  const h = location.hash.replace(/^#\/?/, '');
  const [path, qs] = h.split('?');
  S.parts = path.split('/').filter(Boolean);
  S.route = S.parts[0] || '';
  S.params = Object.fromEntries(new URLSearchParams(qs || ''));
}

function logIntercept() {
  // Registro de apertura interceptada: se guarda en cuanto llega (aunque la app ya estuviera abierta).
  if (S.route !== 'intercept' || S.params.logged) return;
  const rec = addRecord(S.db, 'appOpens', { at: new Date().toISOString(), day: today(), app: S.params.app || 'App', decision: 'pendiente', source: 'integracion' });
  persist();
  history.replaceState(null, '', `#/intercept?app=${encodeURIComponent(S.params.app || 'App')}&id=${rec.id}&logged=1`);
  parseHash();
}

export function render() {
  parseHash();
  logIntercept();
  if (S.params.nc) { addRecord(S.db, 'notifLog', { day: today(), tag: S.params.nc, kind: 'abierta', at: new Date().toISOString() }); persist(); history.replaceState(null, '', location.hash.replace(/[?&]nc=[^&]*/, '')); parseHash(); }
  // El módulo privado se bloquea al salir de sus secciones.
  if (S.ad && !AD_ROUTES.has(S.route) && !['informes', 'mentor'].includes(S.route)) S.ad = null;
  if (S.ad) S.adTouched = Date.now();
  const t = today();
  document.getElementById('hdr-date').textContent = '· ' + humanDay(t);
  document.getElementById('nav').innerHTML = NAV.map(([r, label, icon]) =>
    `<a href="#/${r}" class="${(S.route === r || (r === 'mas' && ['plan', 'estricto', 'tiempo', 'futuro', 'promesas', 'diario', 'autodominio', 'control', 'ajustes', 'telefono', 'atajos', 'historial'].includes(S.route))) ? 'active' : ''}">${ICONS[icon]}<span>${label}</span></a>`).join('');
  const timer = getTimer();
  document.getElementById('hdr-right').innerHTML = timer
    ? `<a href="#/p/${timer.pillar}" class="pill ${timer.running ? 'ok' : ''}">⏱ <span data-clock>${fmtClock(elapsedMs(timer))}</span></a>` : '';
  const view = document.getElementById('view');
  const fn = {
    '': V2.home, mas: V2.more, plan: V2.plan, estricto: V2.strict, tiempo: V2.timeView, futuro: V2.future, promesas: V2.promises,
    diario: V2.diary, autodominio: V2.autodominio, control: V2.control,
    p: V.pillar, dios: V.god, telefono: V.phone, informes: V.reports, progreso: V.progress,
    mentor: S.parts[1] === 'memoria' ? V3.memoryView : S.parts[1] === 'biblioteca' ? V3.library : S.parts[1] === 'config' ? V3.mentorConfig : V.mentor, ajustes: V.settings, manana: V.morning, noche: V.night, intercept: V.intercept,
    import: V.importView, atajos: V.shortcuts, historial: V.historyView,
  }[S.route] || V2.home;
  try { view.innerHTML = fn(S); } catch (e) { console.error(e); view.innerHTML = `<div class="banner"><b>Error al mostrar esta sección.</b><p class="small">${esc(e.message)}</p><p class="small">Tus datos no se han perdido. <a href="#/">Volver al inicio</a></p></div>`; }
  if (['dios', 'diario'].includes(S.route)) V.afterGod?.(S);
  if (S.route === '') logInterventions();
  window.scrollTo?.(0, 0);
}

// Registra las intervenciones mostradas (una por tipo y día) para la memoria del mentor.
function logInterventions() {
  const t = today();
  let changed = false;
  const M = mentorFor(S);
  for (const raw of detectInterventions(S.db, t)) {
    if (S.db.interventions.some(x => x.key === raw.key && x.day === t)) continue;
    const iv = M.confront(raw); // paso 9 del protocolo: registrar la intervención completa
    S.db.interventions.push({ id: crypto.randomUUID(), at: new Date().toISOString(), day: t, key: iv.key, pillar: iv.pillar, behavior: iv.behavior, evidence: iv.evidence, contradiction: iv.steps.contradiccion, principle: iv.steps.principio?.id || null, question: iv.steps.pregunta, action: iv.action, intensity: iv.intensity, identity: M.ctx.identity.version, followUpDay: t, accepted: false, outcome: null, updatedAt: new Date().toISOString() });
    changed = true;
  }
  if (changed) persist();
}

async function adSave() {
  S.db.autodominio = await sealVault(S.db.autodominio, S.ad.key, S.ad.data);
  persist();
}

function strictLimitWarning(ent) {
  const st = S.db.settings;
  const lim = st.strict.enabled ? Math.min(st.entertainmentLimit, st.strict.entertainmentLimit) : st.entertainmentLimit;
  return mentorFor(S).warning(distractionWarning(ent, scoreDay(S.db, today()), { ...st, entertainmentLimit: lim, warnings: st.strict.enabled ? st.warnings.map(w => Math.round(w * lim / st.entertainmentLimit)) : st.warnings }));
}

// ---------- Utilidades de acciones ----------
function commit(msg) {
  render();
  return persist().then(r => {
    if (r.merged) render();
    if (r.ok) { if (msg) toast(msg); } else toast('No se pudo guardar: ' + (storeStatus.lastError || 'error de almacenamiento'));
    return r;
  });
}
// Borrados de verdad: se pide un segundo toque en el mismo botón (sin diálogos del navegador).
function confirmTwice(el) {
  if (el.dataset.armed === '1') return true;
  el.dataset.armed = '1'; const old = el.textContent; el.textContent = '¿Seguro? Toca otra vez';
  setTimeout(() => { el.dataset.armed = ''; el.textContent = old; }, 4000);
  return false;
}
const num = v => (v === '' || v == null ? null : Number(v));

function activityFromForm(pillar, f) {
  const day = f.day || today();
  const source = f.source || 'declarado';
  const base = { day, pillar, source, at: new Date().toISOString() };
  if (pillar === 'god') {
    return { ...base, minutes: num(f.minutes), detail: { kinds: [].concat(f.kinds || []), book: f.book || '', chapter: f.chapter || '', verses: f.verses || '', moment: f.moment || '', circumstance: f.circumstance || '', motive: f.motive || '' } };
  }
  if (pillar === 'trading') {
    return { ...base, minutes: num(f.minutes), detail: { category: f.category, topic: f.topic || '', notes: f.notes || '', evidence: f.evidence || '' } };
  }
  if (pillar === 'exercise') {
    const exercises = (f.exercises || '').split('\n').map(l => l.trim()).filter(Boolean).map(l => {
      const m = l.match(/^(.*?)\s+(\d+)\s*[xX×]\s*(\d+)(?:\s+(\d+(?:[.,]\d+)?)\s*(kg|lb)?)?$/);
      return m ? { name: m[1], sets: +m[2], reps: +m[3], weight: m[4] ? +m[4].replace(',', '.') : null, unit: m[5] || '' } : { name: l };
    });
    return { ...base, minutes: num(f.minutes), detail: { type: f.type, recovery: ['movilidad', 'caminata', 'estiramiento'].includes(f.type), exercises, notes: f.notes || '' } };
  }
  if (pillar === 'reading') {
    let pages = num(f.pages);
    if (pages == null && f.fromPage && f.toPage) pages = Math.max(0, Number(f.toPage) - Number(f.fromPage) + 1);
    return { ...base, pages, minutes: num(f.minutes), detail: { bookId: f.bookId || '', fromPage: num(f.fromPage), toPage: num(f.toPage), notes: f.notes || '', reflection: f.reflection || '' } };
  }
}

// ---------- Acciones (botones con data-act) ----------
const ACT = {
  'retry-save': () => commit('Guardado correctamente.'),
  'timer-start': el => { if (getTimer()) return toast('Ya hay un temporizador activo.'); startTimer(el.dataset.pillar, Number(el.dataset.target) || null); render(); },
  'timer-pause': () => { pauseTimer(); render(); },
  'timer-resume': () => { resumeTimer(); render(); },
  'timer-stop': () => {
    const r = stopTimer(); exitFocus();
    if (!r) return;
    if (r.minutes < 1) { toast('Menos de un minuto: no se registró.'); return render(); }
    S.pendingTimer = r;
    location.hash = `#/p/${r.pillar}`; render();
    toast(`${r.minutes} min medidos. Completa los detalles y guarda.`);
  },
  'timer-discard': () => {
    const t = getTimer();
    if (S.db.settings.strict.enabled && t && t.targetMin && elapsedMs(t) < t.targetMin * 60000) return askExitReason('discard');
    discardTimer(); exitFocus(); render();
  },
  'focus': el => enterFocus(el.dataset.pillar),
  'focus-exit': () => {
    const t = getTimer();
    if (S.db.settings.strict.enabled && t && t.targetMin && elapsedMs(t) < t.targetMin * 60000) return askExitReason('exit');
    exitFocus();
  },
  'iphone-focus': () => { location.href = 'shortcuts://run-shortcut?name=' + encodeURIComponent('D365 Concentración'); },
  'edit': el => V.openEdit(S, el.dataset.col, el.dataset.id),
  'close-overlay': () => { document.getElementById('overlay').innerHTML = ''; },
  'void': el => V.openVoid(S, el.dataset.col, el.dataset.id),
  'church': () => { addRecord(S.db, 'church', { day: today() }); commit('Asistencia registrada.'); },
  'bible-read': el => { addRecord(S.db, 'bibleProgress', { day: today(), planId: el.dataset.plan, chapters: el.dataset.chapters.split('|') }); commit('Lectura del plan marcada.'); },
  'notif-perm': async () => {
    if (!('Notification' in window)) return toast('Este navegador no admite notificaciones. En iPhone, instala la app en la pantalla de inicio (iOS 16.4+).');
    const p = await Notification.requestPermission();
    toast(p === 'granted' ? 'Notificaciones permitidas.' : 'Permiso denegado. La app sigue funcionando; usa los Atajos de iOS para recordatorios.');
    render();
  },
  'notif-test': () => notify('Prueba de Disciplina 365', 'Las notificaciones funcionan mientras la app está abierta o en segundo plano reciente.'),
  'export-json': () => download(`disciplina365-${today()}.json`, JSON.stringify(S.db, null, 2)),
  'export-csv': () => download(`disciplina365-registros-${today()}.csv`, toCSV(S.db), 'text/csv'),
  'export-ai': () => download(`disciplina365-resumen-${today()}.json`, JSON.stringify(summaryForAI(S.db, today()), null, 2)),
  'journal-lock': () => { S.journalKey = null; commit('Diario bloqueado.'); },
  'intercept-back': el => { decideOpen(el.dataset.id, 'volver'); location.hash = '#/'; },
  'import-confirm': el => importFromShortcut(el.dataset.mode || 'sumar'),
  'report-day': el => { S.reportDay = el.dataset.day; render(); },
  'ask': el => askAI(el.dataset.q),
  'chat-clear': () => { const c = S.convId && S.db.conversations.find(x => x.id === S.convId); if (c) { c.closed = true; c.updatedAt = new Date().toISOString(); } S.chat = []; S.convId = null; commit('Conversación cerrada. La próxima empieza una sesión nueva; la anterior queda en tu memoria.'); },
  'conv-open': el => { const c = S.db.conversations.find(x => x.id === el.dataset.id); if (!c) return; S.convId = c.id; c.closed = false; c.lastAt = new Date().toISOString(); S.chat = messagesOf(S.db, c.id).map(m => ({ role: m.role, content: m.content })); location.hash = '#/mentor'; commit(); },
  'conv-forget': el => { if (!confirmTwice(el)) return; forgetConversation(S.db, el.dataset.id); if (S.convId === el.dataset.id) { S.convId = null; S.chat = []; } commit('Conversación olvidada: su contenido se borró de este dispositivo.'); },
  'mem-forget': el => { if (!confirmTwice(el)) return; forgetMemory(S.db, el.dataset.id); commit('Recuerdo olvidado.'); },
  'mem-pin': el => { const m = S.db.memories.find(x => x.id === el.dataset.id); if (m) { m.pinned = !m.pinned; m.updatedAt = new Date().toISOString(); commit(m.pinned ? 'El mentor lo tendrá siempre presente.' : 'Ya no está fijado.'); } },
  'mem-export': () => download(`disciplina365-memoria-${today()}.json`, JSON.stringify(exportMemory(S.db), null, 2)),
  'mem-consolidate': () => { const r = consolidate(S.db, today()); commit(`Consolidación: ${r.sessions} sesiones resumidas, ${r.chapters} capítulos nuevos, ${r.evaluated} compromisos evaluados.`); },
  'wake-plan-off': () => { setSetting(S.db, 'wakePlan', null, { reason: 'Plan de despertar quitado' }); commit('Plan de despertar quitado. Vuelve a crear las alertas.'); },
  'sync-now': () => doSync({ manual: true }),
  'push-on': async () => { try { await enablePush(pushSchedule(S.db, today())); lsSet('d365-push-day', today()); render(); toast('Avisos push activados: te llegarán aunque la app esté cerrada.'); } catch (e) { toast(e.message); } },
  'push-off': async () => { await disablePush(); render(); toast('Avisos push desactivados.'); },
  'proxy-on': () => { setProxy(true); render(); toast('El mentor usará la clave guardada en tu servidor.'); },
  'proxy-off': () => { setProxy(false); render(); toast('El mentor usará la clave de este dispositivo.'); },
  'devices-load': async () => { try { S.devices = await listDevices(); render(); } catch (e) { toast(e.message); } },
  'device-revoke': async el => { if (!confirmTwice(el)) return; try { await revokeDevice(el.dataset.id, document.getElementById('admin-revoke')?.value.trim()); S.devices = await listDevices().catch(() => []); render(); toast('Dispositivo revocado: ya no puede entrar.'); } catch (e) { toast(e.message); } },
  'server-disconnect': async el => { if (!confirmTwice(el)) return; await disconnect(); S.devices = null; render(); toast('Este dispositivo se desconectó del servidor. Tus datos locales siguen intactos.'); },
  'key-lock': () => { lockApiKey(); render(); toast('Clave bloqueada.'); },
  'api-key-clear': async () => { await setApiKey(''); commit('Clave eliminada de este dispositivo. Revócala también en console.anthropic.com si crees que se filtró.'); },
  'checkin': el => { addRecord(S.db, 'checkins', { day: today(), mood: el.dataset.mood }); commit(el.dataset.mood === 'bueno' ? 'Buen día. Agradécelo también: tu relación con Dios no depende de tus circunstancias.' : 'Registrado.'); },
  'iv-accept': el => {
    const t = today();
    const iv = S.db.interventions.find(x => x.key === el.dataset.key && x.day === t);
    if (iv) { iv.accepted = true; iv.updatedAt = new Date().toISOString(); }
    const det = detectInterventions(S.db, t).find(x => x.key === el.dataset.key);
    if (det) addRecord(S.db, 'promises', { day: t, dueDay: t, text: det.action, pillars: det.pillar ? [det.pillar] : [], status: 'pendiente', source: 'mentor' });
    commit('Compromiso registrado. No necesito otra promesa: ejecútala ahora.');
  },
  'promise-set': el => { updateRecord(S.db, 'promises', el.dataset.id, { status: el.dataset.status, resolvedAt: new Date().toISOString() }, 'Revisión manual'); commit('Actualizado.'); },
  'ics-weekly': () => { const r = weeklyAlertsICS(S.db, today()); const how = download('disciplina365-alertas.ics', r.ics, 'text/calendar'); toast(how === 'download' ? `${r.count} alertas listas: abre el archivo y pulsa «Añadir todo».` : `${r.count} alertas listas: elige Calendario o «Guardar en Archivos» en el menú y luego «Añadir todo».`); },
  'ics': () => download(`disciplina365-plan-${today()}.ics`, planToICS(S.db, today(), 7), 'text/calendar'),
  'strict-on': () => { S.db.settings.strict.enabled = true; S.db.settings.updatedAt = new Date().toISOString(); addRecord(S.db, 'strictLog', { day: today(), at: new Date().toISOString(), action: 'activar' }); commit('Modo Disciplina Estricta activado.'); },
  'ad-lock': () => { S.ad = null; location.hash = '#/'; },
  'ad-mark': async el => {
    S.ad.data.days[el.dataset.day] = { status: el.dataset.status, at: new Date().toISOString() };
    await adSave();
    if (el.dataset.status === 'caida') { location.hash = '#/autodominio?recaida=1'; toast('Registrado. Un incumplimiento no borra tu progreso. Analiza qué pasó.'); }
    else commit('Registrado.');
  },
  'ad-del-reason': async el => { S.ad.data.reasons.splice(Number(el.dataset.i), 1); await adSave(); render(); },
  'ad-del-plan': async el => { S.ad.data.plans.splice(Number(el.dataset.i), 1); await adSave(); render(); },
  'ad-export': () => download(`autodominio-${today()}.json`, JSON.stringify(S.ad.data, null, 2)),
  'ad-delete-ask': () => { document.getElementById('ad-delete').innerHTML = '<form data-form="ad-delete" class="row" style="margin-top:10px"><input name="confirm" placeholder="Escribe ELIMINAR" style="flex:1"><button class="danger" type="submit">Eliminar definitivamente</button></form>'; },
  'urge-start': () => { S.urge = { startedAt: Date.now() }; lsSet('d365-urge', JSON.stringify(S.urge)); render(); },
  'kb-toggle': el => {
    const cur = new Set(S.db.settings.mentor.excluded || []);
    const id = el.dataset.id;
    cur.has(id) ? cur.delete(id) : cur.add(id);
    setSetting(S.db, 'mentor.excluded', [...cur].sort(), { reason: `Principio ${id}: ${cur.has(id) ? 'no aplica' : 'vuelve a usarse'}` });
    S.db.settings.updatedAt = new Date().toISOString();
    commit(cur.has(id) ? `El mentor dejará de usar ${id}.` : `El mentor vuelve a usar ${id}.`);
  },
  'lib-status': el => { setLibraryStatus(S.db, el.dataset.id, el.dataset.status); commit('Biblioteca actualizada.'); },
  'persist': async () => { const ok = await requestPersistence(); toast(ok ? 'Almacenamiento persistente concedido.' : 'El navegador no concedió almacenamiento persistente. Haz copias de seguridad.'); },
};

// ---------- Formularios (data-form) ----------
const FORMS = {
  activity: (f, form) => {
    const pillar = form.dataset.pillar;
    const a = activityFromForm(pillar, f);
    if (pillar === 'reading' ? !(a.pages > 0) : !(a.minutes > 0)) return toast(pillar === 'reading' ? 'Indica las páginas leídas.' : 'Indica los minutos.');
    if (S.pendingTimer?.pillar === pillar) { a.source = 'evidencia'; a.detail.timerMs = S.pendingTimer.ms; S.pendingTimer = null; }
    addRecord(S.db, 'activities', a);
    if (pillar === 'trading' && a.detail.category === 'operacion_real') return commit('Registrado. Recuerda: operar en real no cuenta como estudio.');
    commit('Registrado.');
  },
  impediment: f => {
    if (!f.note?.trim()) return toast('Describe brevemente el impedimento.');
    addRecord(S.db, 'impediments', { day: f.day || today(), pillar: f.pillar, kind: f.kind, note: f.note.trim() });
    commit('Impedimento registrado. Queda visible en tus informes.');
  },
  edit: (f, form) => {
    const { col, id } = form.dataset;
    if (!f.reason?.trim()) return toast('Indica el motivo de la corrección.');
    const patch = {};
    for (const k of ['minutes', 'pages', 'entertainmentMinutes', 'totalMinutes']) if (f[k] !== undefined) patch[k] = num(f[k]);
    if (f.day) patch.day = f.day;
    updateRecord(S.db, col, id, patch, f.reason.trim());
    document.getElementById('overlay').innerHTML = '';
    commit('Corregido. El cambio quedó en el historial.');
  },
  void: (f, form) => {
    if (!f.reason?.trim()) return toast('Indica el motivo.');
    deleteRecord(S.db, form.dataset.col, form.dataset.id, f.reason.trim());
    document.getElementById('overlay').innerHTML = '';
    commit('Registro anulado. Se conserva en el historial de modificaciones.');
  },
  journal: async f => {
    if (!f.text?.trim()) return toast('Escribe algo antes de guardar.');
    const rec = { day: today(), type: f.type, share: f.share === 'on' };
    const jc = S.db.settings.journalCrypto;
    if (jc) {
      if (!S.journalKey) return toast('Desbloquea el diario con tu frase para escribir.');
      rec.encrypted = true; rec.cipher = await encryptText(S.journalKey, f.text.trim());
    } else rec.text = f.text.trim();
    addRecord(S.db, 'journal', rec);
    commit('Guardado en tu diario privado.');
  },
  'journal-setup': async f => {
    if ((f.pass || '').length < 8) return toast('Usa una frase de al menos 8 caracteres.');
    if (f.pass !== f.pass2) return toast('Las frases no coinciden.');
    const salt = newSalt();
    const key = await deriveKey(f.pass, salt);
    S.db.settings.journalCrypto = { salt, verifier: await makeVerifier(key) };
    for (const j of S.db.journal) {
      if (!j.encrypted && j.text) { j.cipher = await encryptText(key, j.text); j.text = ''; j.encrypted = true; j.updatedAt = new Date().toISOString(); }
    }
    S.journalKey = key;
    S.db.settings.updatedAt = new Date().toISOString();
    commit('Diario cifrado. Si olvidas la frase, no se puede recuperar.');
  },
  'journal-unlock': async f => {
    const jc = S.db.settings.journalCrypto;
    const key = await deriveKey(f.pass || '', jc.salt);
    if (!(await checkVerifier(key, jc.verifier))) return toast('Frase incorrecta.');
    S.journalKey = key; render(); toast('Diario desbloqueado en esta sesión.');
  },
  screen: f => {
    const perApp = {};
    for (const app of S.db.settings.distractingApps) { const v = num(f['app_' + app]); if (v != null) perApp[app] = v; }
    let ent = num(f.entertainmentMinutes);
    const edu = num(f.educational) || 0;
    if (ent == null && Object.keys(perApp).length) ent = Object.values(perApp).reduce((s, v) => s + v, 0);
    if (ent == null) return toast('Indica los minutos de entretenimiento o por aplicación.');
    ent = Math.max(0, ent - edu);
    addRecord(S.db, 'screen', { day: f.day || today(), entertainmentMinutes: ent, educationalMinutes: edu, totalMinutes: num(f.totalMinutes), perApp, source: 'declarado', note: 'Copiado de Tiempo en pantalla del iPhone' });
    const w = strictLimitWarning(ent);
    commit(w ? w.text : 'Tiempo de pantalla registrado.');
  },
  book: f => {
    if (!f.title?.trim()) return toast('Escribe el título.');
    addRecord(S.db, 'books', { title: f.title.trim(), author: f.author || '', totalPages: num(f.totalPages), startedAt: today() });
    commit('Libro añadido.');
  },
  'book-finish': (f, form) => { updateRecord(S.db, 'books', form.dataset.id, { finishedAt: today() }, 'Libro terminado'); commit('Libro terminado. Así se termina lo que se empieza.'); },
  goals: f => {
    const reason = (f.reason || '').trim();
    const eff = today();
    let changed = 0;
    for (const p of PILLARS) { const v = num(f['goal_' + p]); if (v != null && v > 0 && setSetting(S.db, 'goals.' + p, v, { reason, effectiveDay: eff })) changed++; }
    const lim = num(f.entertainmentLimit);
    if (lim != null && setSetting(S.db, 'entertainmentLimit', lim, { reason, effectiveDay: eff })) changed++;
    const warns = [num(f.w1), num(f.w2), num(f.w3)];
    if (warns.every(x => x > 0) && setSetting(S.db, 'warnings', warns, { reason, effectiveDay: eff })) changed++;
    if (changed && !reason) toast('Cambio guardado sin motivo. Escribe siempre por qué cambias un objetivo.');
    S.db.settings.updatedAt = new Date().toISOString();
    commit(changed ? `${changed} cambio(s) registrados. Rigen desde hoy.` : 'Sin cambios.');
  },
  prefs: f => {
    for (const k of ['wakeTime', 'sleepTime', 'nightReviewTime', 'churchTime']) if (f[k]) setSetting(S.db, k, f[k]);
    if (f.churchDay !== undefined) setSetting(S.db, 'churchDay', Number(f.churchDay));
    if (f.apps !== undefined) setSetting(S.db, 'distractingApps', f.apps.split(',').map(s => s.trim()).filter(Boolean));
    if (f.model) setSetting(S.db, 'mentor.model', f.model);
    setSetting(S.db, 'mentor.includeJournal', f.includeJournal === 'on');
    if (f.biblePlan !== undefined) setSetting(S.db, 'biblePlan', f.biblePlan ? { id: f.biblePlan, startDay: S.db.settings.biblePlan?.id === f.biblePlan ? S.db.settings.biblePlan.startDay : today() } : null);
    S.db.settings.updatedAt = new Date().toISOString();
    commit('Preferencias guardadas.');
  },
  apikey: async f => {
    if (!f.key?.startsWith('sk-ant-')) return toast('La clave debe empezar por sk-ant-');
    try { await setApiKey(f.key, f.mode || 'local', f.pass || ''); } catch (e) { return toast(e.message); }
    commit({ local: 'Clave guardada en este dispositivo.', session: 'Clave guardada sólo hasta que cierres la app.', encrypted: 'Clave cifrada con tu frase.' }[f.mode || 'local']);
  },
  'key-unlock': async f => { try { await unlockApiKey(f.pass || ''); render(); toast('Clave desbloqueada para esta sesión.'); } catch (e) { toast(e.message); } },
  'wake-plan': f => {
    const okT = x => /^\d\d:\d\d$/.test(x || '');
    if (![f.now, f.start, f.target].every(okT) || !/^\d{4}-\d{2}-\d{2}$/.test(f.startDay || '')) return toast('Revisa las horas y la fecha.');
    if (toMin(f.target) > toMin(f.start)) return toast('La meta debe ser igual o más temprano que la hora de inicio.');
    setSetting(S.db, 'wakeTime', f.now, { reason: 'Despertar progresivo' });
    setSetting(S.db, 'wakePlan', { start: f.start, target: f.target, startDay: f.startDay, step: Math.max(5, Number(f.step) || 15), everyDays: Math.max(1, Number(f.everyDays) || 7) }, { reason: 'Despertar progresivo' });
    history.replaceState(null, '', '#/plan');
    refreshPush(true);
    const r = weeklyAlertsICS(S.db, today());
    const how = download('disciplina365-alertas.ics', r.ics, 'text/calendar');
    commit(how === 'download' ? `Plan guardado. Abre el archivo descargado y pulsa «Añadir todo»: ${r.count} alertas, las viejas se reemplazan.`
      : `Plan guardado. En el menú que se abre elige Calendario (o «Guardar en Archivos» y ábrelo desde Archivos) y pulsa «Añadir todo»: ${r.count} alertas.`);
  },
  'server-pair': async f => {
    try { await pairDevice(f.url?.trim(), f.admin?.trim(), f.name?.trim() || 'Dispositivo'); render(); toast('Dispositivo emparejado con tu servidor.'); }
    catch (e) { toast('No se pudo emparejar: ' + e.message); }
  },
  'server-sync': async f => {
    try { await enableSync(f.pass || ''); render(); toast('Sincronización activada. Sincronizando…'); await doSync({ manual: true }); }
    catch (e) { toast(e.message); }
  },
  budget: f => {
    const b = { monthlyUSD: Math.max(0, Number(f.monthlyUSD) || 0), dailyRequests: Math.max(0, Math.round(Number(f.dailyRequests) || 0)), maxOutputTokens: Math.min(16000, Math.max(1024, Math.round(Number(f.maxOutputTokens) || 4000))), minSecondsBetween: Math.max(0, Number(f.minSecondsBetween) || 0), regenerations: Math.max(0, Math.min(2, Math.round(Number(f.regenerations) || 0))) };
    setSetting(S.db, 'mentor.budget', b, { reason: 'Presupuesto del mentor de IA' }); commit('Presupuesto guardado.');
  },
  'mem-settings': f => {
    const m = { ...memSettings(S.db), enabled: f.enabled === 'on', keepSensitive: f.keepSensitive === 'on', sendSensitive: f.sendSensitive === 'on', budgetChars: Math.min(12000, Math.max(800, Number(f.budgetChars) || 3500)) };
    setSetting(S.db, 'mentor.memory', m, { reason: 'Ajustes de memoria del mentor' }); commit('Ajustes de memoria guardados.');
  },
  'mem-search': f => { S.memQuery = { q: f.q || '', from: f.from || null, to: f.to || null }; render(); },
  'mem-edit': f => { if (!f.text?.trim()) return toast('Escribe el texto corregido.'); correctMemory(S.db, f.id, f.text.trim()); commit('Recuerdo corregido.'); },
  'mem-add': f => { if (!f.text?.trim()) return; addMemory(S.db, { kind: f.kind === 'compromiso' ? 'compromiso' : 'hecho', day: today(), text: f.text.trim(), pillar: null, pinned: f.kind !== 'compromiso', dueDay: f.kind === 'compromiso' ? addDays(today(), 1) : null }); commit('Guardado en la memoria del mentor.'); },
  backup: async f => {
    if ((f.pass || '').length < 8) return toast('Usa una frase de al menos 8 caracteres.');
    const file = await encryptBackup(f.pass, S.db);
    download(`disciplina365-copia-cifrada-${today()}.json`, JSON.stringify(file));
    S.db.settings.lastBackup = new Date().toISOString(); commit('Copia cifrada descargada.');
  },
  import: async (f, form) => {
    const file = form.querySelector('input[type=file]').files[0];
    if (!file) return toast('Elige un archivo.');
    try {
      let obj = JSON.parse(await readFile(file));
      if (obj.format === 'disciplina365-backup') obj = await decryptBackup(f.pass || '', obj);
      const { db: clean, report } = sanitizeDB(obj);
      const { db, stats } = mergeDB(S.db, clean);
      db.quarantine = [...(S.db.quarantine || []), ...(clean.quarantine || [])].slice(-500);
      S.db = db;
      const extra = (report.quarantined ? ` ${report.quarantined} registros inválidos apartados (no se usan; puedes exportarlos).` : '') + (stats.deletedKept ? ` ${stats.deletedKept} borrados se mantienen borrados.` : '');
      commit(`Fusión completada: ${stats.added} nuevos, ${stats.updated} actualizados.${extra}`);
    } catch (e) { toast('No se pudo importar: ' + (e.name === 'OperationError' ? 'frase incorrecta' : e.message)); }
  },
  wipe: async f => {
    if (f.confirm !== 'ELIMINAR') return toast('Escribe ELIMINAR para confirmar.');
    await wipe(); setApiKey(''); location.hash = '#/'; location.reload();
  },
  review: f => {
    const t = today();
    if (f.mood) addRecord(S.db, 'checkins', { day: t, mood: f.mood });
    for (const p of PILLARS) {
      const k = f['excuse_' + p];
      if (!k) continue;
      if (k === 'impedimento') addRecord(S.db, 'impediments', { day: t, pillar: p, kind: 'obligacion', note: f['excusenote_' + p] || 'Declarado en la revisión nocturna' });
      else addRecord(S.db, 'excuses', { day: t, pillar: p, kind: k, note: f['excusenote_' + p] || '' });
    }
    if (f.promise?.trim()) addRecord(S.db, 'promises', { day: t, dueDay: addDays(t, 1), text: f.promise.trim(), pillars: [].concat(f.promisePillars || []), status: 'pendiente', source: 'revision' });
    const g = [f.g1, f.g2, f.g3].map(s => (s || '').trim()).filter(Boolean);
    addRecord(S.db, 'reviews', { day: today(), correct: f.correct || '', plan: { god: f.plan_god || '', trading: f.plan_trading || '', exercise: f.plan_exercise || '', reading: f.plan_reading || '' } });
    if (g.length) {
      const text = g.map((x, i) => `${i + 1}. ${x}`).join('\n');
      if (S.db.settings.journalCrypto && S.journalKey) encryptText(S.journalKey, text).then(c => { addRecord(S.db, 'journal', { day: today(), type: 'gratitud', encrypted: true, cipher: c }); persist(); });
      else if (!S.db.settings.journalCrypto) addRecord(S.db, 'journal', { day: today(), type: 'gratitud', text });
      else toast('Gratitud no guardada: desbloquea el diario para escribir en él.');
    }
    commit('Revisión nocturna guardada. Mañana se ejecuta.');
  },
  morning: f => {
    if (f.gratitude?.trim()) {
      if (S.db.settings.journalCrypto) { if (S.journalKey) encryptText(S.journalKey, f.gratitude.trim()).then(c => { addRecord(S.db, 'journal', { day: today(), type: 'gratitud', encrypted: true, cipher: c }); persist(); }); }
      else addRecord(S.db, 'journal', { day: today(), type: 'gratitud', text: f.gratitude.trim() });
    }
    if (!getTimer()) startTimer('god', S.db.settings.goals.god);
    persist(); location.hash = '#/p/god'; enterFocus('god');
  },
  'unlock-app': (f, form) => {
    const strictNow = V2.inStrictBlock(S) || (S.db.settings.strict.enabled && scoreDay(S.db, today()).failed.length);
    if ((f.reason || '').trim().length < (strictNow ? 20 : 5)) return toast(strictNow ? 'Modo Estricto: escribe un motivo completo (mínimo 20 caracteres).' : 'Escribe un motivo real para continuar.');
    const btn = form.querySelector('button[data-wait]');
    const wait = strictNow ? Number(btn?.dataset.wait || 0) : 0;
    if (wait && !form.dataset.ready) {
      if (form.dataset.counting) return;
      form.dataset.counting = '1'; let left = wait;
      btn.disabled = true;
      const iv = setInterval(() => { left--; btn.textContent = `Espera ${left} s…`; if (left <= 0) { clearInterval(iv); form.dataset.ready = '1'; btn.disabled = false; btn.textContent = 'Confirmar desbloqueo'; } }, 1000);
      return toast(`Espera ${wait} segundos. Usa este tiempo para decidir de verdad.`);
    }
    decideOpen(form.dataset.id, 'continuar', f.reason.trim());
    toast('Desbloqueo registrado. Cuenta en tus estadísticas.');
    location.href = 'shortcuts://run-shortcut?name=' + encodeURIComponent('D365 Permitir') + '&input=text&text=' + encodeURIComponent(S.params.app || '');
  },
  chat: f => { if (f.q?.trim()) askAI(f.q.trim()); },
  'mentor-intensity': f => {
    const level = Number(f.level);
    if (![1, 2, 3].includes(level)) return toast('Elige un nivel.');
    if (level !== S.db.settings.mentor.intensity && !f.reason?.trim()) return toast('Indica el motivo del cambio.');
    setSetting(S.db, 'mentor.intensity', level, { reason: f.reason || '' });
    S.db.settings.updatedAt = new Date().toISOString();
    commit(`Intensidad del mentor: nivel ${level} (${INTENSITY[level].name}).`);
  },
  'mentor-profile': f => {
    const lines = x => String(x || '').split('\n').map(t => t.trim()).filter(Boolean).slice(0, 30);
    setSetting(S.db, 'profile', { who: String(f.who || '').trim(), obstacles: lines(f.obstacles), ambitions: lines(f.ambitions) }, { reason: 'Perfil del mentor editado por Edwin' });
    S.db.settings.updatedAt = new Date().toISOString();
    commit('Perfil guardado en este dispositivo.');
  },
  'mentor-rules': f => {
    let v;
    try { v = setCustomRules(S.db, String(f.rules || '').split('\n'), { confirm: (f.confirm || '').trim(), reason: f.reason }); } catch (e) { return toast(e.message); }
    commit(`Reglas personales del mentor guardadas (versión ${v}).`);
  },
  'lib-add': f => {
    const r = addLibraryItem(S.db, f, S.kb);
    if (r.status === 'duplicado') return toast(`Ya está en la biblioteca (${r.reason}): «${r.item.title}».`);
    commit(r.item.contradictions.length ? 'Añadido. Tiene una posible contradicción: revísalo antes de verificar.' : 'Añadido a la biblioteca. Verifícalo para que el mentor lo use.');
  },
  'lib-search': f => { location.hash = '#/mentor/biblioteca' + (f.q ? '?q=' + encodeURIComponent(f.q) : ''); },
  hardday: f => { if (!f.reason?.trim()) return toast('Indica el motivo.'); addRecord(S.db, 'hardDays', { day: today(), reason: f.reason.trim() }); addRecord(S.db, 'checkins', { day: today(), mood: 'dificil' }); commit('Día difícil declarado. Cumple al menos los mínimos: mantienen la constancia, pero no cuentan como cumplimiento completo.'); },
  promise: f => {
    if (!f.text?.trim()) return toast('Escribe la promesa.');
    addRecord(S.db, 'promises', { day: today(), dueDay: f.dueDay || today(), text: f.text.trim(), pillars: [].concat(f.pillars || []), status: 'pendiente', source: 'usuario' });
    commit('Promesa registrada. Se evaluará con tus datos.');
  },
  schedule: f => {
    const old = JSON.stringify(S.db.settings.schedule);
    const sched = [];
    S.db.settings.schedule.forEach((b, i) => {
      if (f['del_' + i]) return;
      sched.push({ id: b.id, label: f['label_' + i] || b.label, from: f['from_' + i] || b.from, to: f['to_' + i] || b.to, days: [].concat(f['days_' + i] || []).map(Number) });
    });
    if (f.label_new && f.from_new && f.to_new) sched.push({ id: crypto.randomUUID(), label: f.label_new, from: f.from_new, to: f.to_new, days: [].concat(f.days_new || []).map(Number) });
    if (JSON.stringify(sched) !== old) setSetting(S.db, 'schedule', sched, { reason: f.reason || '' });
    for (const k of ['wakeTime', 'sleepTime']) if (f[k]) setSetting(S.db, k, f[k], { reason: f.reason || '' });
    if (f.bufferMin) setSetting(S.db, 'bufferMin', Number(f.bufferMin));
    const fx = {}; for (const p of PILLARS) if (/^\d\d:\d\d$/.test(f['fixed_' + p] || '')) fx[p] = f['fixed_' + p];
    if (JSON.stringify(fx) !== JSON.stringify(S.db.settings.fixedTimes || {})) { setSetting(S.db, 'fixedTimes', fx, { reason: f.reason || 'Horas fijas' }); refreshPush(true); }
    for (const p of PILLARS) { const v = num(f['min_' + p]); if (v > 0) setSetting(S.db, 'minimums.' + p, v, { reason: f.reason || '', effectiveDay: today() }); }
    S.db.settings.updatedAt = new Date().toISOString();
    commit('Horario guardado. El plan se recalculó.');
  },
  'strict-off': f => {
    if ((f.reason || '').trim().length < 10) return toast('Explica el motivo (mínimo 10 caracteres).');
    S.db.settings.strict.enabled = false; S.db.settings.updatedAt = new Date().toISOString();
    addRecord(S.db, 'strictLog', { day: today(), at: new Date().toISOString(), action: 'desactivar', reason: f.reason.trim() });
    commit('Modo desactivado. Queda registrado.');
  },
  'strict-config': f => {
    const st = S.db.settings.strict;
    const blocks = st.blocks.map((b, i) => ({ from: f['from_' + i] || b.from, to: f['to_' + i] || b.to, days: [].concat(f['days_' + i] || []).map(Number) }));
    setSetting(S.db, 'strict', { ...st, blocks, entertainmentLimit: num(f.entertainmentLimit) ?? st.entertainmentLimit, waitSeconds: Math.min(600, Math.max(10, num(f.waitSeconds) ?? st.waitSeconds)), extraReminders: f.extraReminders === 'on' });
    S.db.settings.updatedAt = new Date().toISOString(); commit('Configuración guardada.');
  },
  'strict-ios': f => {
    const ios = {}; for (const k of ['downtime', 'limits', 'always', 'passcode', 'focus', 'intercept']) ios[k] = f[k] === 'on';
    setSetting(S.db, 'strict.ios', ios); S.db.settings.updatedAt = new Date().toISOString(); commit('Guardado (declarado).');
  },
  unproductive: f => { setSetting(S.db, 'unproductiveApps', [].concat(f.apps || [])); commit('Guardado.'); },
  'exit-reason': async (f, form) => {
    if ((f.reason || '').trim().length < 5) return toast('Explica por qué abandonas la sesión.');
    const t = getTimer();
    addRecord(S.db, 'focusExits', { day: today(), at: new Date().toISOString(), pillar: t?.pillar, minutes: Math.round(elapsedMs(t) / 60000), target: t?.targetMin, reason: f.reason.trim() });
    if (form.dataset.mode === 'discard') discardTimer();
    document.getElementById('overlay').innerHTML = ''; try { wakeLock?.release(); } catch { /* */ }
    commit('Registrado.');
  },
  'ad-setup': async f => {
    if ((f.pin || '').length < 6) return toast('El PIN debe tener al menos 6 caracteres.');
    if (f.pin !== f.pin2) return toast('Los PIN no coinciden.');
    const { vault, key } = await createVault(f.pin);
    S.db.autodominio = vault; S.ad = { key, data: JSON.parse(JSON.stringify({ days: {}, urges: [], reasons: [], plans: [], createdAt: new Date().toISOString() })) };
    commit('Módulo creado y cifrado.');
  },
  'ad-unlock': async f => {
    if (!S.db.autodominio) { location.hash = '#/autodominio'; return; }
    const o = await openVault(S.db.autodominio, f.pin || '');
    if (!o) return toast('PIN incorrecto.');
    S.ad = o; S.adTouched = Date.now(); render();
  },
  'ad-mark-past': async f => { S.ad.data.days[f.day] = { status: f.status, at: new Date().toISOString(), late: true }; await adSave(); commit('Registrado.'); },
  'ad-fall': async f => {
    const at = f.time ? new Date(`${today()}T${f.time}:00-04:00`).toISOString() : new Date().toISOString();
    S.ad.data.urges.push({ id: crypto.randomUUID(), at, day: today(), triggers: [].concat(f.triggers || []), emotions: [].concat(f.emotions || []), intensity: num(f.intensity), outcome: 'caida', note: f.note || '' });
    if (f.plan?.trim()) S.ad.data.plans.push(f.plan.trim());
    await adSave(); location.hash = '#/autodominio'; toast('Análisis guardado. Retoma hoy: tu historial sigue ahí.');
  },
  'ad-reason': async f => { S.ad.data.reasons.push(f.text.trim()); await adSave(); render(); },
  'ad-plan': async f => { S.ad.data.plans.push(f.text.trim()); await adSave(); render(); },
  'ad-settings': f => { setSetting(S.db, 'autodominio', { inReports: f.inReports === 'on', inMentor: f.inMentor === 'on' }); S.db.settings.updatedAt = new Date().toISOString(); commit('Privacidad del módulo guardada.'); },
  'ad-delete': f => { if (f.confirm !== 'ELIMINAR') return toast('Escribe ELIMINAR.'); S.db.autodominio = null; S.ad = null; addRecord(S.db, 'strictLog', { day: today(), at: new Date().toISOString(), action: 'modulo-privado-eliminado' }); location.hash = '#/'; commit('Módulo eliminado.'); },
  'urge-log': async f => {
    let ad = S.ad;
    if (!ad) {
      if (!S.db.autodominio) { toast('Crea primero el módulo Autodominio para guardar registros cifrados.'); location.hash = '#/autodominio'; return; }
      ad = await openVault(S.db.autodominio, f.pin || '');
      if (!ad) return toast('PIN incorrecto.');
      S.ad = ad;
    }
    ad.data.urges.push({ id: crypto.randomUUID(), at: new Date().toISOString(), day: today(), triggers: [].concat(f.triggers || []), emotions: [].concat(f.emotions || []), intensity: num(f.intensity), outcome: f.outcome, note: f.note || '', durationMs: S.urge ? Date.now() - S.urge.startedAt : null });
    if (f.outcome === 'caida') ad.data.days[today()] = { status: 'caida', at: new Date().toISOString() };
    await adSave();
    S.urge = null; localStorage.removeItem('d365-urge');
    location.hash = f.outcome === 'caida' ? '#/autodominio?recaida=1' : '#/autodominio';
    toast(f.outcome === 'superado' ? 'Lo superaste. Así se gobiernan los impulsos: una decisión a la vez.' : 'Registrado.');
  },
};

function decideOpen(id, decision, reason = '') {
  const rec = S.db.appOpens.find(o => o.id === id);
  if (rec) { rec.decision = decision; rec.reason = reason; rec.updatedAt = new Date().toISOString(); }
  persist();
}

function importFromShortcut(mode = 'sumar') {
  const p = S.params;
  const minutes = Number(p.minutes);
  if (!(minutes > 0)) return toast('Sin minutos válidos para importar.');
  const day = p.day || today();
  // Evita el doble conteo: si el entrenamiento manual ya está incluido en Salud, se anulan los manuales (con historial).
  if (mode === 'reemplazar') for (const a of S.db.activities.filter(a => !a.deleted && a.day === day && a.pillar === 'exercise' && a.source !== 'integracion')) deleteRecord(S.db, 'activities', a.id, 'Sustituido por los minutos importados desde Salud (evita doble conteo)');
  const existing = S.db.activities.find(a => !a.deleted && a.day === day && a.pillar === 'exercise' && a.source === 'integracion' && a.detail?.importedFrom === 'salud');
  if (existing) updateRecord(S.db, 'activities', existing.id, { minutes }, 'Actualización desde Salud');
  else addRecord(S.db, 'activities', { day, pillar: 'exercise', minutes, source: 'integracion', detail: { type: p.type || 'cardio', recovery: false, importedFrom: 'salud', exercises: [], notes: 'Importado desde Apple Salud con Atajos' } });
  location.hash = '#/'; commit(`${minutes} min de ejercicio importados desde Salud.`);
}

// ---------- Modo concentración ----------
let wakeLock = null;
async function enterFocus(pillar) {
  if (!getTimer()) startTimer(pillar, S.db.settings.goals[pillar]);
  document.getElementById('overlay').innerHTML = V.focusOverlay(S, pillar, verseOfDay(today()));
  try { wakeLock = await navigator.wakeLock?.request('screen'); } catch { /* no soportado */ }
  tick();
}
function askExitReason(mode) {
  document.getElementById('overlay').innerHTML = `<div class="focus-mode"><form class="card stack" data-form="exit-reason" data-mode="${mode}" style="width:min(460px,92vw);text-align:left">
    <h2>Abandonar la sesión antes de tiempo</h2><p class="small muted">Modo Disciplina Estricta: explica por qué. Queda registrado y el mentor lo tendrá en cuenta.</p>
    <input name="reason" required placeholder="Motivo"><div class="row"><button class="danger" type="submit">Abandonar</button><button class="primary" type="button" data-act="focus" data-pillar="${getTimer()?.pillar || 'god'}">Seguir concentrado</button></div></form></div>`;
}
function exitFocus() { document.getElementById('overlay').innerHTML = ''; try { wakeLock?.release(); } catch { /* */ } wakeLock = null; }

// ---------- Mentor IA ----------
async function askAI(q) {
  if (S.busy) return;
  const t = today();
  const model = S.db.settings.mentor.model;
  const memOn = memSettings(S.db).enabled;
  // Sesión persistente (si la memoria está activada) o temporal.
  let conv = null;
  if (memOn) {
    conv = currentConversation(S.db) || startConversation(S.db, t);
    if (S.convId !== conv.id) { S.convId = conv.id; S.chat = messagesOf(S.db, conv.id).map(m => ({ role: m.role, content: m.content })); }
  }
  let journal = null;
  if (S.db.settings.mentor.includeJournal) journal = await V.journalText(S, 14);
  const adAgg = S.db.settings.autodominio.inMentor && S.ad ? adSummary(adStats(S.ad.data, t, S.db.settings.tz)) : null;
  const M = createMentor(S.db, t, { kb: S.kb || [], persona: S.persona, text: q });
  const system = M.system({ basePrompt: MENTOR_SYSTEM_PROMPT + (adAgg ? AUTODOMINIO_PROMPT : ''), topic: M.topicOfPending(), question: q });
  const history = memOn ? sessionHistory(S.db, conv.id, { excludeLastUser: false })
    : S.chat.filter(m => !m.local && m.content).slice(-8).map(m => ({ role: m.role, content: m.content }));
  const summary = summaryForAI(S.db, t, { autodominio: adAgg });
  if (memOn) summary.memoriaConversacional = memoryContext(S.db, t, q, { convId: conv.id });
  // Presupuesto antes de gastar: si no cabe, no se llama.
  const promptChars = system.length + JSON.stringify(summary).length + history.reduce((n, m) => n + m.content.length, 0) + q.length + (journal?.length || 0);
  const bud = checkBudget(S.db, t, { model, promptChars });
  if (!bud.ok) { toast(bud.reason); return; }
  S.busy = true;
  if (conv) appendMessage(S.db, conv, 'user', q, { day: t });
  S.chat.push({ role: 'user', content: q }, { role: 'assistant', content: '' });
  location.hash = '#/mentor'; render();
  let out = document.querySelector('.msg.ai:last-child');
  if (M.ctx.intensity.crisis) S.chat.splice(S.chat.length - 1, 0, { role: 'assistant', content: CRISIS_RESOURCES, local: true }), render(), (out = document.querySelector('.msg.ai:last-child'));
  try {
    const r = await askMentor({
      model, system, summary, journal, history, question: q, maxTokens: bud.maxTokens,
      onText: x => { S.chat[S.chat.length - 1].content += x; if (out) out.textContent = S.chat[S.chat.length - 1].content; },
    });
    recordSpend(S.db, t, { model: r.model || model, usage: r.usage, purpose: 'chat' });
    // Rúbrica de calidad (sin coste). Si no pasa y Edwin permitió regenerar, un intento más dentro del presupuesto.
    const prev = (S.db.messages || []).filter(m => m.role === 'assistant' && !m.deleted && !m.withheld).slice(-6).map(m => m.content);
    const qctx = { summary, principles: principlesFor(M.ctx, M.topicOfPending(), q, 6, { free: true }), failures: M.ctx.score.failed, excuses: /excusa|no pude|no tuve tiempo|no me dio/i.test(q), memory: summary.memoriaConversacional, previous: prev, level: M.ctx.intensity.level, adapted: M.ctx.intensity.adapted, crisis: M.ctx.intensity.crisis };
    let qr = rubric(r.text, qctx);
    const maxRegen = Math.max(0, Math.min(2, Number(budgetOf(S.db).regenerations) || 0));
    for (let i = 0; i < maxRegen && !qr.pass && !r.refused; i++) {
      const b2 = checkBudget(S.db, t, { model, promptChars: promptChars + r.text.length + 600, now: new Date(Date.now() + 1e7) });
      if (!b2.ok) break;
      S.chat[S.chat.length - 1].content = r.text + '\n\n[Mejorando la respuesta: no alcanzó el estándar del mentor…]'; if (out) out.textContent = S.chat[S.chat.length - 1].content;
      const r2 = await askMentor({ model, system, summary, journal, history: [...history, { role: 'user', content: q }, { role: 'assistant', content: r.text }], question: regenerationNote(qr), maxTokens: b2.maxTokens });
      recordSpend(S.db, t, { model: r2.model || model, usage: r2.usage, purpose: 'regeneracion' });
      const q2 = rubric(r2.text, qctx);
      if (q2.score > qr.score) { r.text = r2.text; qr = q2; }
    }
    S.chat[S.chat.length - 1].content = r.text + (r.truncated ? '\n\n[Respuesta cortada por el límite de tokens de tu presupuesto]' : '');
    S.chat[S.chat.length - 1].rubric = qr;
    if (conv && !r.refused) appendMessage(S.db, conv, 'assistant', r.text, { day: t });
    const qc = M.check(r.text, { kind: 'chat', failure: M.ctx.score.failed.length > 0 });
    S.chat[S.chat.length - 1].quality = qc;
    addRecord(S.db, 'mentorQuality', { day: t, model: r.model || model, level: M.ctx.intensity.level, identity: M.ctx.identity.version, ok: qc.ok && qr.pass, issues: qc.issues.map(i => i.id), score: qr.score, dims: qr.dims });
  } catch (e) {
    recordSpend(S.db, t, { model, usage: null, purpose: 'chat', ok: false, error: e.message });
    S.chat[S.chat.length - 1].content = '⚠ ' + e.message;
  } finally { S.busy = false; persist(); render(); }
}

// ---------- Notificaciones y comprobaciones periódicas ----------
export async function notify(title, body, tag) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return false;
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) await reg.showNotification(title, { body, tag, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png' });
    else new Notification(title, { body, tag });
    if (tag) { addRecord(S.db, 'notifLog', { day: today(), tag, kind: 'mostrada', at: new Date().toISOString() }); persist(); }
    return true;
  } catch { return false; }
}

function firedKey(id) { return `d365-fired-${today()}-${id}`; }
// Una notificación sólo se marca como entregada si se mostró de verdad. Si falla se reintenta
// (máximo 3 intentos por día) y el fallo queda registrado; nunca dos envíos simultáneos.
const inFlight = new Set();
const attempts = {};
async function onceToday(id, fn) {
  const k = firedKey(id);
  if (lsGet(k) || inFlight.has(k) || (attempts[k] || 0) >= 3) return;
  inFlight.add(k);
  try {
    const ok = await fn();
    if (ok) lsSet(k, '1');
    else {
      attempts[k] = (attempts[k] || 0) + 1;
      if (attempts[k] === 3) { addRecord(S.db, 'notifLog', { day: today(), tag: id, kind: 'fallida', at: new Date().toISOString() }); persist(); }
    }
  } finally { inFlight.delete(k); }
}
const hm = s => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };

function scheduler() {
  if (!S.db) return;
  const now = new Date();
  const { hour, minute } = { hour: Number(new Intl.DateTimeFormat('en-GB', { timeZone: S.db.settings.tz, hour: '2-digit', hourCycle: 'h23' }).format(now)), minute: now.getMinutes() };
  const mins = hour * 60 + minute;
  const st = S.db.settings;
  const sc = scoreDay(S.db, today());
  const M = mentorFor(S);
  const N = (kind, tag, arg) => { const n = M.notification(kind, arg); return notify(n.title, n.body, tag); };
  const wake = hm(wakeFor(st, today()));
  // Horario de descanso: entre la hora de dormir y la de despertar no se envía nada.
  const resting = mins >= hm(st.sleepTime) || mins < wake;
  const t = getTimer();
  if (t?.running && t.targetMin && elapsedMs(t) >= t.targetMin * 60000) {
    onceToday('timer-' + t.pillar + '-' + t.startedAt, async () => { const ok = await N('timer', 'timer', t.targetMin); navigator.vibrate?.(300); return ok; });
  }
  if (resting) return;
  const godFixed = /^\d\d:\d\d$/.test(st.fixedTimes?.god || '') ? hm(st.fixedTimes.god) : null;
  if (mins >= wake && mins < wake + 120 && sc.pillars.god.status !== 'cumplido' && (godFixed == null || godFixed < 12 * 60)) {
    onceToday('morning', () => N('morning', 'morning'));
  }
  if (mins >= 19 * 60 && sc.failed.length) onceToday('pending', () => N('pending', 'pending', sc.failed.length));
  if (st.strict.enabled && st.strict.extraReminders && sc.failed.length) {
    for (const h of [12, 17]) if (mins >= h * 60 && mins < h * 60 + 60) onceToday('strict-' + h, () => N('strict', 'pending-' + h, sc.failed.length));
  }
  if (mins >= hm(st.nightReviewTime)) onceToday('night', () => N('night', 'night'));
  const dow = new Date(today() + 'T12:00:00Z').getUTCDay();
  if (dow === ((st.churchDay + 6) % 7) && mins >= 20 * 60) onceToday('church', () => N('church', 'church', st.churchTime));
  if (dow === st.weeklyReportDay && mins >= hm(st.nightReviewTime)) onceToday('weekly', () => N('weekly', 'weekly'));
}

function tick() {
  if (S.ad && Date.now() - S.adTouched > 3 * 60000) { S.ad = null; if (AD_ROUTES.has(S.route)) render(); }
  if (S.urge) {
    const left = Math.max(0, 600000 - (Date.now() - S.urge.startedAt));
    document.querySelectorAll('[data-urge-clock]').forEach(el => { el.textContent = left ? fmtClock(left) : 'Lo lograste: 10 minutos'; });
    document.querySelectorAll('[data-urge-bar]').forEach(el => { el.style.width = (100 - left / 6000).toFixed(1) + '%'; });
    const b = document.getElementById('breath');
    if (b) { const c = Math.floor((Date.now() - S.urge.startedAt) / 1000) % 14; b.textContent = c < 4 ? `Inhala… ${4 - c}` : c < 8 ? `Sostén… ${8 - c}` : `Exhala… ${14 - c}`; }
  }
  const t = getTimer();
  document.querySelectorAll('[data-clock]').forEach(el => { el.textContent = fmtClock(elapsedMs(t)); });
  document.querySelectorAll('[data-progress]').forEach(el => {
    if (t?.targetMin) el.style.width = Math.min(100, (elapsedMs(t) / (t.targetMin * 600))).toFixed(1) + '%';
  });
}

// ---------- Arranque ----------
async function loadKB() {
  // Base de conocimiento pública (principios). Se sirve con la app y funciona sin conexión.
  try { const r = await fetch('data/knowledge_base.json', { cache: 'no-cache' }); S.kbMeta = r.ok ? await r.json() : null; } catch { S.kbMeta = null; }
  S.kb = normalizeKB(S.kbMeta);
  try { const r = await fetch('data/persona.json', { cache: 'no-cache' }); S.persona = r.ok ? await r.json() : null; } catch { S.persona = null; }
}

async function boot() {
  S.db = await load();
  onStatus(saveBanner);
  onRemoteChange(async rev => {
    if (rev <= (S.db.rev || 0)) return;
    const stored = await readStored();
    if (!stored) return;
    S.db = mergeDB(stored, S.db).db; S.db.rev = Math.max(stored.rev || 0, S.db.rev || 0);
    const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName);
    if (!typing) render();
  });
  await loadKB();
  if (!S.db.settings.createdAt) S.db.settings.createdAt = new Date().toISOString();
  try { S.urge = JSON.parse(localStorage.getItem('d365-urge')) || null; if (S.urge && Date.now() - S.urge.startedAt > 3600000) { S.urge = null; localStorage.removeItem('d365-urge'); } } catch { S.urge = null; }
  const cons = consolidate(S.db, today());
  const cur = currentConversation(S.db);
  if (cur) { S.convId = cur.id; S.chat = messagesOf(S.db, cur.id).map(m => ({ role: m.role, content: m.content })); }
  const evaluated = evaluatePromises(S.db, today()).length + evaluateInterventions(S.db, today()).length + cons.sessions + cons.chapters + cons.evaluated;
  if (evaluated) persist();
  document.addEventListener('click', e => {
    const el = e.target.closest('[data-act]');
    if (!el) return;
    e.preventDefault();
    Promise.resolve(ACT[el.dataset.act]?.(el)).catch(err => { console.error(err); toast('Error: ' + err.message); });
  });
  document.addEventListener('submit', e => {
    const form = e.target.closest('form[data-form]');
    if (!form) return;
    e.preventDefault();
    Promise.resolve(FORMS[form.dataset.form]?.(formData(form), form)).catch(err => { console.error(err); toast('Error: ' + err.message); });
  });
  document.addEventListener('change', async e => {
    const inp = e.target.closest('[data-profile-file]');
    if (!inp?.files?.[0]) return;
    try {
      const j = JSON.parse(await readFile(inp.files[0]));
      const pr = j.profile || j;
      if (!Array.isArray(pr.obstacles)) throw new Error('El archivo no es un perfil válido.');
      const prof = { who: String(pr.who || ''), obstacles: pr.obstacles.map(String).slice(0, 30), ambitions: (pr.ambitions || []).map(String).slice(0, 30) };
      if (pr.note) prof.note = String(pr.note);
      setSetting(S.db, 'profile', prof, { reason: 'Perfil importado desde archivo' });
      S.db.settings.updatedAt = new Date().toISOString();
      commit('Perfil importado.');
    } catch (err) { toast('No se pudo importar: ' + err.message); }
  });
  window.addEventListener('hashchange', render);
  window.addEventListener('error', ev => console.error('Error no controlado', ev.error));
  render();
  const lr = storeStatus.loadReport;
  if (lr && (lr.quarantined || (lr.source !== 'indexeddb' && lr.source !== 'nueva'))) toast(`Datos recuperados desde ${lr.source}${lr.quarantined ? `; ${lr.quarantined} registros dañados apartados` : ''}.`);
  setInterval(tick, 1000);
  setInterval(scheduler, 30000); scheduler();
  // Cambio de día con la app abierta: se vuelve a dibujar a medianoche.
  let lastDay = today();
  setInterval(() => { if (today() !== lastDay) { lastDay = today(); evaluatePromises(S.db, lastDay); evaluateInterventions(S.db, lastDay); consolidate(S.db, lastDay); persist(); render(); } }, 60000);
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch(err => console.warn('SW no registrado', err));
  }
  requestPersistence();
  window.addEventListener('online', () => doSync());
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { doSync(); refreshPush(); } });
  setInterval(() => doSync(), 10 * 60000);
  doSync(); refreshPush();
  window.__d365 = { S, storageMode: () => storageMode, storeStatus }; // diagnóstico y pruebas
}

boot();
