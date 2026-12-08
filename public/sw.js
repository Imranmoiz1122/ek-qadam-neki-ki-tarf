// Minimal service worker: network-first for pages/API (data must always be live),
// cache-first only for static assets (fonts/icons/css/js shell).
const CACHE = 'ekq-v1';
const STATIC = ['/style.css', '/app.js', '/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png',
  '/fonts/NotoNastaliqUrdu-Regular.ttf', '/fonts/NotoNastaliqUrdu-Bold.ttf'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(STATIC)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => { e.waitUntil(self.clients.claim()); });
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (url.pathname.startsWith('/api/')) return; // always live data
  if (STATIC.includes(url.pathname)) {
    e.respondWith(caches.match(e.request).then(hit => hit || fetch(e.request)));
  }
});
