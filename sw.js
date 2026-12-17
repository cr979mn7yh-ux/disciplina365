// Service worker: la app completa funciona sin conexión.
const VERSION = 'd365-v1.4.1';
const ASSETS = [
  './', 'index.html', 'manifest.webmanifest', 'css/styles.css',
  'js/app.js', 'js/db.js', 'js/timer.js', 'js/ai.js',
  'js/core/dates.js', 'js/core/model.js', 'js/core/scoring.js', 'js/core/streaks.js', 'js/core/reports.js',
  'js/core/mentor.js', 'js/core/bible.js', 'js/core/crypto.js', 'js/core/merge.js', 'js/core/ops.js',
  'js/core/engine.js', 'js/core/planner.js', 'js/core/insights.js', 'js/core/autodominio.js',
  'js/core/personality.js', 'js/core/retrieve.js', 'js/core/library.js', 'js/core/memory.js', 'js/core/spend.js', 'js/core/rerank.js', 'js/core/quality.js', 'js/ui/mentorui.js', 'js/ui/views3.js', 'data/knowledge_base.json', 'data/persona.json',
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
  const base = { morning: '#/manana', night: '#/noche', weekly: '#/informes/semana', pending: '#/' }[tag.split('-')[0]] || '#/';
  // nc = notificación pulsada: la app lo registra para saber qué avisos se atienden y cuáles se ignoran.
  const target = base + (base.includes('?') ? '&' : '?') + 'nc=' + encodeURIComponent(tag);
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(list => {
    for (const c of list) { c.navigate(c.url.split('#')[0] + target); return c.focus(); }
    return self.clients.openWindow('./' + target);
  }));
});
