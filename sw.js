// Offline-Start: App-Dateien zuerst aus dem Netz, bei fehlender Verbindung aus dem Cache.
// Kartenbilder übernimmt der normale Browser-Cache.
const APP = 'pb30-app-v80';
// Texterkennung (vendor/, 27 MB): Ordner tragen die Version im Namen, daher einmal laden und behalten
const LIB = 'pb30-lib-1';

self.addEventListener('install', e => {
  e.waitUntil(caches.open(APP).then(c => c.addAll(['./', 'index.html', 'cards.json', 'packs.json', 'manifest.webmanifest', 'icon-192.png','ocr.js','live.js','live-worker.js','vision.js'].map(u => new Request(u, {cache: 'reload'}))).catch(() => {})));
  self.skipWaiting();
});

// Andere Apps unter benediktcohaupt.github.io teilen sich den Speicher: nur eigene Caches (pb30-…) aufräumen
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('pb30-') && k !== APP && k !== LIB).map(k => caches.delete(k)))));
  self.clients.claim();
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  if (url.pathname.includes('/vendor/')) {
    e.respondWith(caches.open(LIB).then(c => c.match(req).then(hit => hit || fetch(req).then(res => {
      if (res.ok) c.put(req, res.clone()).catch(() => {});
      return res;
    }))));
    return;
  }
  // cache:'no-cache' umgeht den 10-Minuten-HTTP-Cache von GitHub Pages, damit Updates sofort ankommen
  e.respondWith(fetch(req, {cache: 'no-cache'}).then(res => {
    if (res.ok) { const copy = res.clone(); caches.open(APP).then(c => c.put(req, copy)); }
    return res;
  }).catch(() => caches.match(req).then(r => r || caches.match('index.html'))));
});
