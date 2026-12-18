// Network-first: всегда пробуем свежую версию, офлайн отдаём из кэша.
const C = 'shadow-duel-v1';
self.addEventListener('install', function (e) {
  self.skipWaiting();
  e.waitUntil(caches.open(C).then(function (c) {
    return c.addAll(['./', 'index.html', 'sim.js', 'game.js', 'manifest.webmanifest', 'icon-180.png', 'icon-512.png']);
  }).catch(function () {}));
});
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });
self.addEventListener('fetch', function (e) {
  if (e.request.method !== 'GET') return;
  if (new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(function (r) {
    const cp = r.clone();
    caches.open(C).then(function (c) { c.put(e.request, cp); });
    return r;
  }).catch(function () { return caches.match(e.request); }));
});
