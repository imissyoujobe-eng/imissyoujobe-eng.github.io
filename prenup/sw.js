// Lets the app install to the home screen and open fast. API calls always go to the network.
const CACHE = 'prenup-1797756747134';
const SHELL = ["./","index.html","styles.css","pdfkit.standalone.js","manifest.json","icon-192.png","icon-512.png","apple-touch-icon.png","favicon-32.png","favicon-48.png","zxing.min.js","idscan.js","config.js","validate.js","pdf.js","i18n.js","app.js","vault-config.js","vault.js","sign.js"];
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  // Only this site's own files: never touch (or cache) vault server requests.
  if (e.request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  // Network first so updates show up; fall back to cache when offline.
  e.respondWith(fetch(e.request).then((r) => { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); return r; }).catch(() => caches.match(e.request)));
});
