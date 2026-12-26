// VERSION は `npm run stamp` で、配信ファイルの中身から自動で付け直す。
const VERSION = 'd910cad0f3';
const FILES = ['./', 'app.css', 'manifest.webmanifest', 'js/app.js', 'js/core.js', 'js/db.js', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png'];
const PREFIX = 'kintore-log-';
const CACHE = PREFIX + VERSION;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE)
    .then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((ks) => Promise.all(ks.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const { request } = e;
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = request.mode === 'navigate' ? await cache.match('./') : await cache.match(request, { ignoreSearch: true });
    return hit || fetch(request);
  })());
});
