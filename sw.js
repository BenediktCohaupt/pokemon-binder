// Offline-Start: App-Dateien zuerst aus dem Netz, bei fehlender Verbindung aus dem Cache.
// Kartenbilder übernimmt der normale Browser-Cache.
const APP = 'pb30-app-v86';
// Texterkennung (vendor/, 27 MB): Ordner tragen die Version im Namen, daher einmal laden und behalten
const LIB = 'pb30-lib-1';

// Lädt eine Datei nicht, bleibt die alte Fassung samt Cache aktiv und der Browser versucht es später erneut.
self.addEventListener('install', e => {
  e.waitUntil(caches.open(APP).then(c => c.addAll(['./', 'index.html', 'cards.json', 'packs.json', 'manifest.webmanifest', 'icon-192.png','ocr.js','live.js','live-worker.js','vision.js'].map(u => new Request(u, {cache: 'reload'})))).then(() => self.skipWaiting()));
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
  const net = fetch(req, {cache: 'no-cache'}).then(res => {
    if (res.ok) { const copy = res.clone(); caches.open(APP).then(c => c.put(req, copy)).catch(() => {}); }
    return res;
  });
  // live.js?v=3 liegt als live.js im Cache. Die Startseite ersetzt nur Seitenaufrufe, nie ein Skript oder Daten.
  const old = () => caches.open(APP).then(c => c.match(req).then(r => r || c.match(req, {ignoreSearch: true})).then(r => r || (req.mode === 'navigate' ? c.match('index.html') : undefined)));
  // Kaum Empfang: Seitenaufruf nach 5 s aus dem Cache statt weißem Bildschirm
  const slow = req.mode === 'navigate' ? new Promise(r => setTimeout(r, 5000)).then(old).then(r => r || net) : net;
  e.respondWith(Promise.race([net, slow]).catch(() => old().then(r => r || Response.error())));
});
