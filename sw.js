// Offline-Start: App-Dateien zuerst aus dem Netz, bei fehlender Verbindung aus dem Cache.
// Kartenbilder übernimmt der normale Browser-Cache.
const APP = 'pb30-app-v66';

self.addEventListener('install', e => {
  e.waitUntil(caches.open(APP).then(c => c.addAll(['./', 'index.html', 'cards.json', 'manifest.webmanifest', 'icon-192.png','ocr.js','live.js','live-worker.js','vision.js'].map(u => new Request(u, {cache: 'reload'}))).catch(() => {})));
  self.skipWaiting();
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== APP).map(k => caches.delete(k)))));
  self.clients.claim();
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  // cache:'no-cache' umgeht den 10-Minuten-HTTP-Cache von GitHub Pages, damit Updates sofort ankommen
  e.respondWith(fetch(req, {cache: 'no-cache'}).then(res => {
    if (res.ok) { const copy = res.clone(); caches.open(APP).then(c => c.put(req, copy)); }
    return res;
  }).catch(() => caches.match(req).then(r => r || caches.match('index.html'))));
});
