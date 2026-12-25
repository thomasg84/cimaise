// Réseau d'abord (les mises à jour arrivent seules), copie locale si hors ligne.
const SHELL = 'cimaise-lyon-2';
const FILES = ['./', 'style.css', 'data.js', 'expos.json', 'app.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', '../vendor/familjen.woff2', '../vendor/leaflet.js', '../vendor/leaflet.css'];
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(SHELL).then(c => c.addAll(FILES))); });
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n.startsWith('cimaise-lyon-') && n !== 'cimaise-lyon-data' && n !== SHELL).map(n => caches.delete(n)))).then(() => clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(r => {
    if (r.ok) { const copy = r.clone(); e.waitUntil(caches.open(SHELL).then(c => c.put(e.request, copy))); }
    return r;
  }).catch(async () => await (await caches.open(SHELL)).match(e.request, { ignoreSearch: true }) || (e.request.mode === 'navigate' ? await (await caches.open(SHELL)).match('./') : null) || Response.error()));
});
