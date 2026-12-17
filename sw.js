// Service worker: la app completa funciona sin conexión.
const VERSION = 'd365-v1.5.0';
const ASSETS = [
  './', 'index.html', 'manifest.webmanifest', 'css/styles.css',
  'js/app.js', 'js/db.js', 'js/timer.js', 'js/ai.js',
  'js/core/dates.js', 'js/core/model.js', 'js/core/scoring.js', 'js/core/streaks.js', 'js/core/reports.js',
  'js/core/mentor.js', 'js/core/bible.js', 'js/core/crypto.js', 'js/core/merge.js', 'js/core/ops.js',
  'js/core/engine.js', 'js/core/planner.js', 'js/core/insights.js', 'js/core/autodominio.js',
  'js/core/personality.js', 'js/core/retrieve.js', 'js/core/library.js', 'js/core/memory.js', 'js/core/spend.js', 'js/core/rerank.js', 'js/core/quality.js', 'js/core/sync.js', 'js/server.js', 'js/ui/mentorui.js', 'js/ui/views3.js', 'data/knowledge_base.json', 'data/persona.json',
  'js/ui/util.js', 'js/ui/charts.js', 'js/ui/views.js', 'js/ui/views2.js', 'js/ui/export.js',
  'vendor/anthropic.js', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return; // la API de Anthropic nunca se cachea
  // Red primero (para recibir actualizaciones), caché si no hay conexión.
  e.respondWith(
    fetch(e.request).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(e.request, copy)); }
      return res;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('index.html'))),
  );
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  const tag = e.notification.tag || '';
  const PUSH = { god: '#/dios', trading: '#/p/trading', exercise: '#/p/exercise', reading: '#/p/reading', review: '#/noche' };
  const base = tag.startsWith('push-') ? (PUSH[tag.slice(5)] || '#/') : ({ morning: '#/manana', night: '#/noche', weekly: '#/informes/semana', pending: '#/' }[tag.split('-')[0]] || '#/');
  // nc = notificación pulsada: la app lo registra para saber qué avisos se atienden y cuáles se ignoran.
  const target = base + (base.includes('?') ? '&' : '?') + 'nc=' + encodeURIComponent(tag);
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(list => {
    for (const c of list) { c.navigate(c.url.split('#')[0] + target); return c.focus(); }
    return self.clients.openWindow('./' + target);
  }));
});


// ---------- Web Push (servidor opcional) ----------
// El servidor manda un «despertar» sin contenido a la hora programada. El texto se decide aquí con los
// datos locales (lo íntimo nunca pasa por el servidor ni aparece en la pantalla de bloqueo).
function idbGet(key) {
  return new Promise(resolve => {
    const rq = indexedDB.open('disciplina365', 1);
    rq.onerror = () => resolve(null);
    rq.onupgradeneeded = () => rq.result.createObjectStore('kv');
    rq.onsuccess = () => { try { const r = rq.result.transaction('kv', 'readonly').objectStore('kv').get(key); r.onsuccess = () => resolve(r.result ?? null); r.onerror = () => resolve(null); } catch { resolve(null); } };
  });
}
function nowLocal(offsetMin = -240) { return new Date(Date.now() + offsetMin * 60000); }
function matchPlan(plan, local) {
  for (let back = 0; back <= 10; back++) {
    const t = new Date(local.getTime() - back * 60000);
    const hm = t.toISOString().slice(11, 16), day = t.toISOString().slice(0, 10), dow = t.getUTCDay();
    const hit = (plan || []).find(s => s.at === `${day}T${hm}` || (s.at === hm && (s.days || []).includes(dow)));
    if (hit) return { ...hit, day };
  }
  return null;
}
async function pushMessage() {
  const [plan, db] = await Promise.all([idbGet('push-plan'), idbGet('main')]);
  const local = nowLocal();
  const e = matchPlan(plan, local);
  if (!e) return { title: 'Disciplina 365', body: 'Revisa tu plan de hoy.', tag: 'push-general' };
  if (['god', 'trading', 'exercise', 'reading'].includes(e.pillar) && db?.activities) {
    const done = db.activities.filter(a => !a.deleted && a.day === e.day && a.pillar === e.pillar && !(a.pillar === 'trading' && a.detail?.category === 'operacion_real'))
      .reduce((t, a) => t + (Number(e.pillar === 'reading' ? a.pages : a.minutes) || 0), 0);
    if (done >= (e.goal || 1)) return { title: 'Disciplina 365', body: 'Ese compromiso ya está cumplido. Sigue con el siguiente.', tag: 'push-' + e.pillar };
  }
  return { title: e.title || 'Disciplina 365', body: e.body || 'Es la hora de tu compromiso.', tag: 'push-' + e.pillar };
}
self.addEventListener('push', e => {
  e.waitUntil(pushMessage().catch(() => ({ title: 'Disciplina 365', body: 'Revisa tu plan de hoy.', tag: 'push-general' }))
    .then(m => self.registration.showNotification(m.title, { body: m.body, tag: m.tag, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png' })));
});
