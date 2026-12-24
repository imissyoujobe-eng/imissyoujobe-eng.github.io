/* Hot Keys service worker — offline support for the web and Microsoft Store (PWA) build.
   Network-first for the app shell and data (so updates show when online), cache-first for static assets. */
const V = 'hotkeys-v1';
const CORE = [
  './', 'index.html', 'data.json', 'fonts.css', 'privacy.html', 'manifest.webmanifest',
  'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png', 'hot-header.png',
  'fonts/Inter-8143a9.woff2', 'fonts/JetBrainsMono-f70309.woff2', 'fonts/SpaceGrotesk-ecea81.woff2'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(V).then(c => c.addAll(CORE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return; // let cross-origin requests go straight to the network
  const path = url.pathname;
  const freshFirst = path.endsWith('/') || /\/(index\.html|data\.json)$/.test(path);
  if (freshFirst) {
    // network-first: always try to show the latest app + data, fall back to cache offline
    e.respondWith(
      fetch(req).then(resp => {
        const copy = resp.clone();
        caches.open(V).then(c => c.put(req, copy));
        return resp;
      }).catch(() => caches.match(req).then(hit => hit || caches.match('index.html')))
    );
  } else {
    // cache-first for static assets (icons, fonts)
    e.respondWith(
      caches.match(req).then(hit => hit || fetch(req).then(resp => {
        if (resp && resp.ok && resp.type === 'basic') {
          const copy = resp.clone();
          caches.open(V).then(c => c.put(req, copy));
        }
        return resp;
      }))
    );
  }
});
