// OMR Scanner Service Worker — offline + instant repeat loads
const CACHE = 'omr-v2';
const ASSETS = [
  './OMR_Scanner_V1_1.html',
  './styles.css',
  './js/layout.js',
  './js/omr-core.js',
  './js/omr.js',
  './js/sheet.js',
  './js/scan-cycle.js',
  './js/scan-worker.js',
  './js/frame-processor.js',
  './js/pdf-export.js',
  './js/app.js',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))
    )
  );
});

self.addEventListener('fetch', (e) => {
  e.respondWith(
    caches.match(e.request).then((r) => r || fetch(e.request))
  );
});