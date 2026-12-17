// Vistas del mentor: configuración de la personalidad y Biblioteca del Mentor.
import { esc } from './util.js';
import { IDENTITY, INTENSITY, identityFingerprint, effectiveIntensity, DEFAULT_PROFILE } from '../core/personality.js';
import { LIB_KINDS, LIB_STATUS, searchLibrary } from '../core/library.js';
import { today } from '../app.js';

export function mentorConfig(S) {
  const m = S.db.settings.mentor;
  const eff = effectiveIntensity(S.db, today());
  const q = S.db.mentorQuality.filter(x => !x.deleted);
  const bad = q.filter(x => !x.ok);
  const issues = {};
  bad.forEach(x => x.issues.forEach(i => { issues[i] = (issues[i] || 0) + 1; }));
  const profile = { ...DEFAULT_PROFILE, ...(S.db.settings.profile || {}) };
  const kbn = S.kb?.length || 0;
  return `<div class="row between"><h1>Personalidad del mentor</h1><a class="btn sm" href="#/mentor">← Mentor</a></div>
  <div class="grid g2 section">
    <div class="card stack"><h3>Identidad permanente</h3>
      <div class="small muted">Versión ${esc(IDENTITY.version)} · huella ${esc(identityFingerprint())}${m.customVersion ? ` · reglas personales v${m.customVersion}` : ''}</div>
      <p class="small">${esc(IDENTITY.role)} ${esc(IDENTITY.inspiration)}</p>
      <h3>Principios innegociables</h3><ul class="small">${IDENTITY.nonNegotiables.map(x => `<li>${esc(x)}</li>`).join('')}</ul>
      <h3>Límites</h3><ul class="small">${IDENTITY.limits.map(x => `<li>${esc(x)}</li>`).join('')}</ul>
      <p class="small dim">La app nunca modifica esta identidad por sí sola. Se aplica a todos los mensajes: panel, advertencias, notificaciones, informes, intervenciones y chat.</p></div>
    <div class="stack">
      <form class="card stack" data-form="mentor-intensity"><h3>Intensidad</h3>
        ${[1, 2, 3].map(l => `<label class="small" style="color:var(--text)"><input type="radio" name="level" value="${l}" style="width:auto" ${m.intensity === l ? 'checked' : ''}> <b>Nivel ${l} · ${esc(INTENSITY[l].name)}</b>${l === 3 ? ' (por defecto)' : ''}<div class="muted">${esc(INTENSITY[l].rules)}</div></label>`).join('')}
        ${eff.adapted ? `<div class="banner neutral small">Hoy el tono está adaptado a nivel 1 porque registraste una situación seria (${esc(eff.reason)}). Vuelve solo a tu nivel cuando pase.</div>` : ''}
        <input name="reason" placeholder="Motivo del cambio (queda registrado)"><button type="submit">Guardar intensidad</button></form>
      <div class="card stack"><h3>Base de conocimiento</h3>
        <p class="small">${kbn ? `${kbn} principios verificados cargados${S.kbMeta?.version ? ` (versión ${esc(S.kbMeta.version)})` : ''}.` : 'Todavía no hay principios cargados: el mentor funciona con su identidad y tus datos, sin citar a Galíndez.'}</p>
        <a class="btn sm" href="#/mentor/biblioteca">Biblioteca del Mentor</a></div>
      <div class="card stack"><h3>Autoevaluación de respuestas de IA</h3>
        <p class="small">${q.length ? `${q.length - bad.length} de ${q.length} respuestas cumplieron el protocolo.` : 'Sin respuestas evaluadas todavía.'}</p>
        ${bad.length ? `<ul class="small">${Object.entries(issues).map(([k, n]) => `<li>${esc(k)}: ${n}</li>`).join('')}</ul>` : ''}
        <p class="small dim">Comprobaciones locales sin coste: sin suplantación, sin citas inventadas, sin hablar en nombre de Dios, sin humillación, sin diagnósticos, sin complacencia y con una acción concreta. Sólo se guarda el resultado, nunca el texto.</p></div></div></div>
  <form class="card section stack" data-form="mentor-profile"><h3>Tu perfil (lo usa el mentor)</h3>
    <p class="small muted">Se guarda sólo en este dispositivo (y en tus copias). No forma parte del código publicado.</p>
    <div><label>Quién eres</label><input name="who" value="${esc(profile.who || '')}"></div>
    <div><label>Obstáculos (uno por línea)</label><textarea name="obstacles" rows="6">${esc(profile.obstacles.join('\n'))}</textarea></div>
    <div><label>Ambiciones (una por línea)</label><textarea name="ambitions" rows="4">${esc(profile.ambitions.join('\n'))}</textarea></div>
    <div class="row"><button type="submit">Guardar perfil</button><label class="btn sm" style="cursor:pointer">Importar archivo de perfil<input type="file" accept="application/json,.json" data-profile-file style="display:none"></label></div>
    <p class="small dim">Los temas íntimos del módulo Autodominio no forman parte de este perfil. Sólo llegan al mentor como estadísticas agregadas si lo autorizas allí.</p></form>
  <form class="card section stack" data-form="mentor-rules"><h3>Reglas personales del mentor</h3>
    <p class="small muted">Instrucciones adicionales que sólo tú puedes cambiar (una por línea). Cada cambio crea una versión nueva con su motivo. No pueden anular los límites de seguridad ni la identidad.</p>
    <textarea name="rules" rows="5" placeholder="Ej.: Cuando hable de trading, pregúntame siempre por mi diario de operaciones.">${esc((m.customRules || []).join('\n'))}</textarea>
    <div class="fields"><div><label>Motivo</label><input name="reason"></div><div><label>Escribe AUTORIZO</label><input name="confirm" autocomplete="off"></div></div>
    <button type="submit">Guardar nueva versión</button>
    ${(m.customHistory || []).length ? `<details><summary class="small">Historial de versiones (${m.customHistory.length})</summary><ul class="small">${m.customHistory.slice().reverse().map(h => `<li>v${h.version} · ${esc(h.at.slice(0, 16).replace('T', ' '))} · ${esc(h.reason)} (${h.after.length} reglas)</li>`).join('')}</ul></details>` : ''}</form>`;
}

export function library(S) {
  const q = S.params.q || '';
  const items = searchLibrary(S.db, q, 200);
  const st = { sin_verificar: '', verificado: 'ok', descartado: 'bad' };
  return `<div class="row between"><h1>Biblioteca del Mentor</h1><a class="btn sm" href="#/mentor/config">Personalidad</a></div>
  <p class="small muted section">Añade videos, publicaciones, transcripciones, documentos o notas. Se detectan duplicados y posibles contradicciones con la base de conocimiento. Sólo lo que marques como <b>verificado</b> lo usa el mentor, y siempre como paráfrasis, nunca como cita inventada. Respeta los derechos de autor: guarda resúmenes y fragmentos breves, no obras completas.</p>
  <form class="card section stack" data-form="lib-add"><h3>Añadir</h3>
    <div class="fields"><div><label>Tipo</label><select name="kind">${Object.entries(LIB_KINDS).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select></div>
      <div><label>Título</label><input name="title"></div><div><label>Enlace</label><input name="url" type="url" placeholder="https://"></div><div><label>Fecha de la fuente</label><input name="sourceDate" type="date"></div></div>
    <div><label>Resumen con tus palabras (lo que usará el mentor)</label><textarea name="summary" rows="2"></textarea></div>
    <div><label>Transcripción o fragmento (opcional)</label><textarea name="text" rows="3"></textarea></div>
    <div><label>Palabras clave (separadas por comas)</label><input name="keywords" placeholder="disciplina, paciencia, trading"></div>
    <button class="primary" type="submit">Añadir a la biblioteca</button></form>
  <form class="row section" data-form="lib-search"><input name="q" value="${esc(q)}" placeholder="Buscar en la biblioteca" style="flex:1"><button type="submit" class="sm">Buscar</button></form>
  <div class="stack section">${items.map(x => `<div class="card stack"><div class="row between"><b>${esc(x.title)}</b><span class="pill ${st[x.status]}">${esc(LIB_STATUS[x.status])}</span></div>
    <div class="small muted">${esc(LIB_KINDS[x.kind])}${x.sourceDate ? ' · ' + esc(x.sourceDate) : ''}${/^https?:\/\//i.test(x.url || "") ? ` · <a href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">abrir</a>` : ''}</div>
    ${x.summary ? `<p class="small">${esc(x.summary)}</p>` : ''}
    ${x.contradictions?.length ? `<div class="banner neutral small">Posible contradicción con: ${x.contradictions.map(c => esc(c.id + ' ' + c.title)).join('; ')}. Revísalo antes de verificar.</div>` : ''}
    <div class="row">${x.status !== 'verificado' ? `<button class="sm okb" data-act="lib-status" data-id="${x.id}" data-status="verificado">Verificar</button>` : ''}${x.status !== 'descartado' ? `<button class="sm" data-act="lib-status" data-id="${x.id}" data-status="descartado">Descartar</button>` : ''}${x.status !== 'sin_verificar' ? `<button class="sm ghost" data-act="lib-status" data-id="${x.id}" data-status="sin_verificar">Volver a revisar</button>` : ''}</div>
    <details><summary class="small dim">Cambios (${(x.changes || []).length})</summary><ul class="small">${(x.changes || []).map(c => `<li>${esc(c.at.slice(0, 16).replace('T', ' '))} · ${esc(c.action)}${c.note ? ' · ' + esc(c.note) : ''}</li>`).join('')}</ul></details></div>`).join('') || '<p class="muted small">La biblioteca está vacía.</p>'}</div>
  ${principlesSection(S)}
  <div class="card section stack"><h3>Publicaciones nuevas</h3><p class="small muted">Una app web no puede consultar YouTube ni redes sociales en segundo plano sin un servidor (el navegador lo bloquea). Alternativa honesta: activa la campanita en el canal de YouTube y, cuando veas un episodio nuevo, añádelo aquí.</p>
    <a class="btn sm" href="https://www.youtube.com/@josegalindezpodcast/videos" target="_blank" rel="noopener noreferrer">Abrir el canal</a></div>`;
}

const PILARES = { todos: 'Todos', dios: 'Dios', trading: 'Trading', ejercicio: 'Ejercicio', lectura: 'Lectura', autodominio: 'Autodominio' };
const tsSeconds = ts => String(ts || '').split(':').map(Number).reduce((a, n) => a * 60 + (n || 0), 0);
function sourceLink(src) {
  if (!/^https?:\/\//i.test(src?.url || '')) return '';
  const t = tsSeconds(src.timestamp);
  const url = src.url + (t && /youtube\.com\/watch/.test(src.url) ? `&t=${t}s` : '');
  return `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(src.title || 'fuente')}${src.timestamp ? ' · ' + esc(src.timestamp) : ''}</a>`;
}
function principlesSection(S) {
  const f = S.params.pilar || '';
  const ex = new Set(S.db.settings.mentor.excluded || []);
  const list = (S.kb || []).filter(p => !f || (p.raw?.pillars || p.domains).includes(f));
  return `<div class="card section stack"><div class="row between"><h3>Principios de la base (${(S.kb || []).length})</h3></div>
    <p class="small muted">Síntesis propias a partir de contenido público de José Galíndez (no son citas). Cada una enlaza al minuto del video. Si una no aplica a tu vida, márcala y el mentor dejará de usarla.</p>
    <div class="row">${['', ...Object.keys(PILARES)].map(k => `<a class="btn sm ${f === k ? 'primary' : ''}" href="#/mentor/biblioteca${k ? '?pilar=' + k : ''}">${k ? esc(PILARES[k]) : 'Todos los pilares'}</a>`).join('')}</div>
    ${list.map(p => `<details ${ex.has(p.id) ? 'style="opacity:.55"' : ''}><summary><b>${esc(p.id)}</b> ${esc(p.title)}${ex.has(p.id) ? ' <span class="pill">no aplica</span>' : ''}</summary>
      <div class="stack small" style="margin:8px 0 12px">
        <div>${esc(p.summary)}</div>${p.application ? `<div class="muted">${esc(p.application)}</div>` : ''}
        ${p.questions?.length ? `<div><i>${esc(p.questions[0])}</i></div>` : ''}
        ${p.actions?.length ? `<div><span class="muted">Acción:</span> ${esc(p.actions[0])}</div>` : ''}
        ${p.speaker && !/gal[ií]ndez/i.test(p.speaker) ? `<div class="muted">Origen: ${esc(p.speaker)}</div>` : ''}
        <div class="muted">${(p.sources || []).slice(0, 3).map(sourceLink).filter(Boolean).join(' · ')}</div>
        <div><button class="sm ${ex.has(p.id) ? '' : 'ghost'}" data-act="kb-toggle" data-id="${esc(p.id)}">${ex.has(p.id) ? 'Volver a usar' : 'No aplica a mí'}</button></div></div></details>`).join('') || '<p class="small muted">Sin principios para este filtro.</p>'}</div>`;
}
