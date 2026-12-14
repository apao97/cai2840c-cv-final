// sw.js — LensLab Studio service worker (Wave K): makes the installed app start and work offline.
//
// Strategy (same-origin GET only; nothing is ever sent anywhere):
//   /vendor/*   cache first. OpenCV.js and the ONNX models are versioned and never change.
//   everything  network first, falling back to the cache when offline, so a new deploy shows at
//   else        once and the last version still runs without a connection.
// Install pre-caches the page and OpenCV.js, so the app opens offline after the first visit.
// Photos, videos and settings live in IndexedDB, not here.
const CACHE = 'lenslab-v1';
const PRECACHE = ['/', '/index.html', '/src/styles.css', '/src/app.js', '/manifest.webmanifest', '/vendor/opencv-4.13.0/opencv.js'];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // One by one: a missing file (or being offline) must not stop the install.
    await Promise.allSettled(PRECACHE.map((u) => cache.add(new Request(u, { cache: 'reload' }))));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;               // the app makes no other requests
  if (req.headers.has('range')) return;                          // media range requests: let the browser handle them
  if (url.pathname.startsWith('/vendor/')) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const hit = await cache.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) cache.put(req, res.clone());
      return res;
    })());
    return;
  }
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const res = await fetch(req);
      if (res.ok && res.type === 'basic') cache.put(req, res.clone());
      return res;
    } catch (err) {
      const hit = await cache.match(req, { ignoreSearch: req.mode === 'navigate' });
      if (hit) return hit;
      if (req.mode === 'navigate') { const home = await cache.match('/'); if (home) return home; }
      throw err;
    }
  })());
});
