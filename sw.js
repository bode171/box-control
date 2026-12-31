// Offline-Betrieb. Die großen KI-Dateien (Ordner ki) lädt js/ki.js erst bei Bedarf in einen eigenen Speicher (KI).
// Bei jeder neuen Version VERSION erhöhen, sonst bleibt die alte App im Speicher.
const PREFIX = 'box-control-', VERSION = '1.1.5', KI = PREFIX + 'ki-1', CACHE = PREFIX + VERSION;
const FILES = ['./', 'index.html', 'style.css', 'manifest.webmanifest',
  'js/app.js', 'js/config.js', 'js/geometry.js', 'js/model.js', 'js/store.js', 'js/media.js', 'js/render.js',
  'js/ki.js', 'js/ki-worker.js', 'js/mask.js', 'js/track.js', 'js/live.js', 'js/quality.js', 'js/stats.js', 'js/statview.js', 'js/export.js', 'js/mp4.js',
  'icons/goal.webp', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png'];
self.addEventListener('install', e => e.waitUntil(
  caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(k => Promise.all(k.filter(n => n.startsWith(PREFIX) && n !== CACHE && n !== KI).map(n => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.registration.scope)) return;
  if (new URL(e.request.url).pathname.startsWith(new URL('ki/', self.registration.scope).pathname))
    return e.respondWith(caches.open(KI).then(async c => await c.match(e.request, { ignoreSearch: true }) || fetch(e.request)));
  e.respondWith(caches.open(CACHE).then(async c =>
    await c.match(e.request, { ignoreSearch: true }) || (e.request.mode === 'navigate' && await c.match('index.html')) || fetch(e.request)));
});
