/* Live-Scan: mehrere Karten gleichzeitig erkennen, Preise ins Kamerabild schreiben, danach Liste zum Hinzufügen.
   Diese Datei verwaltet nur Kamera-Ablauf, Verfolgung der Karten und Zeichnung; Kartendaten, Preise und Binder kommen über `api` aus index.html. */
(function () {
  'use strict';
  const V0 = 0.875, V1 = 1.0;   // Streifen mit der Kartennummer (Anteil der Kartenhöhe)
  const NEAR = 0.07;            // so dicht beieinander gelten zwei Treffer als gleiches Motiv

  function client(url) {
    const w = new Worker(url), wait = new Map(); let n = 0, onp = null;
    const fail = m => { for (const [, p] of wait) p.rej(new Error(m)); wait.clear(); };
    w.onmessage = e => { const m = e.data; if (m.t === 'progress') { onp && onp(m.p); return; } const p = wait.get(m.id); if (!p) return; wait.delete(m.id); m.ok ? p.res(m) : p.rej(new Error(m.err)); };
    w.onerror = () => fail('Erkennung nicht verfügbar');
    return { ask: (t, d, tr) => new Promise((res, rej) => { const id = ++n; wait.set(id, { res, rej }); w.postMessage({ ...d, t, id }, tr || []); }), progress: f => { onp = f; }, stop: () => { w.terminate(); fail('beendet'); } };
  }
  const mid = q => [(q[0][0] + q[1][0] + q[2][0] + q[3][0]) / 4, (q[0][1] + q[1][1] + q[2][1] + q[3][1]) / 4];
  const len = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const wid = q => (len(q[0], q[1]) + len(q[2], q[3])) / 2;

  /* ---------- Verfolgung: aus Einzelbildern werden Karten ---------- */
  function tracker() {
    let tracks = [], serial = 0, lost = 700, last = 0; // lost: ms, bis eine nicht mehr gesehene Karte verschwindet (mindestens drei Bilder)
    const peaks = new Map(), read = new Set(); // read: Karten, deren Nummer schon gelesen wurde
    // Kandidaten einer Karte, beste zuerst; gelesene Nummer schlägt Bildähnlichkeit
    function rank(t) {
      const l = [...t.votes].map(([id, v]) => ({ id, s: v.s / t.n })).sort((a, b) => b.s - a.s);
      return l.filter(x => x.s >= l[0].s - NEAR);
    }
    function decide(t) {
      const l = rank(t); t.cands = l.map(x => x.id);
      if (t.read && t.votes.has(t.read)) { t.id = t.read; t.sure = true; return; }
      const known = l.find(x => read.has(x.id)); // vorher schon gelesene Karte ist die beste Vermutung, bleibt aber unsicher
      t.id = (known || l[0]).id; t.sure = l.length < 2;
    }
    function update(cards, now) {
      if (last && now - last < 5000) lost = Math.max(700, Math.min(3000, lost * 0.7 + (now - last) * 3.5 * 0.3)); last = now;
      const live = tracks.filter(t => now - t.at < lost), used = new Set();
      for (const c of cards) {
        const p = mid(c.q), w = wid(c.q); let best = null, bd = Infinity;
        for (const t of live) {
          if (used.has(t)) continue;
          const d = len(p, mid(t.q)) / w, same = c.m.slice(0, 3).some(x => t.votes.has(x.id));
          if (same && d < bd) { bd = d; best = t; } // auch über größere Entfernung: beim Schwenken springt das Bild weiter als eine Kartenbreite
        }
        let t = best;
        if (!t) {
          // andere Karte an derselben Stelle: alte Karte loslassen, neue beginnen
          for (const o of live) if (!used.has(o) && len(p, mid(o.q)) < w * 0.4) o.at = 0;
          t = { key: ++serial, votes: new Map(), beside: new Set(), n: 0, pts: 0, show: c.q.map(x => x.slice()), born: now, tries: 0 };
          tracks.push(t);
        }
        used.add(t); t.still = t.q ? len(mid(t.q), p) / w < 0.03 : false; t.q = c.q; t.at = now; t.n++; t.pts += c.s - 0.5;
        for (const x of c.m) { const v = t.votes.get(x.id) || { s: 0 }; v.s += x.s; t.votes.set(x.id, v); }
        t.ok = t.ok || (t.n > 1 && t.pts > 0.3); decide(t);
      }
      const by = new Map(), here = tracks.filter(t => t.ok && t.at === now);
      for (const t of here) { for (const o of here) if (o !== t) t.beside.add(o.key); const l = by.get(t.id) || []; l.push(t); by.set(t.id, l); }
      // gleiche Karte mehrfach: es zählt, wie viele davon gleichzeitig im Bild lagen
      for (const [id, l] of by) if (l.length > (peaks.get(id) || []).filter(t => t.id === id).length) peaks.set(id, l);
    }
    function setRead(t, id) { t.read = id; read.add(id); decide(t); if (t.ok && !(peaks.get(id) || []).some(x => x.id === id)) peaks.set(id, [t]); }
    const visible = now => tracks.filter(t => now - t.at < lost);
    function found() {
      const out = [];
      for (const [id, l] of peaks) { 
        // sichere Exemplare zusammen, unsichere einzeln: jedes kann aus einem anderen Set stammen
        const ts = l.filter(t => t.id === id), sure = ts.filter(t => t.sure), key = g => Math.min(...g.map(t => t.key));
        for (const g of [sure, ...ts.filter(t => !t.sure).map(t => [t])]) if (g.length) out.push({ id, q: g.length, sure: g === sure, cands: g[0].cands, ts: g, key: key(g) });
      }
      out.sort((a, b) => a.key - b.key);
      // Gleiches Motiv, einmal so und einmal so zugeordnet, aber nie nebeneinander gesehen: das ist dieselbe Karte
      for (let i = 0; i < out.length; i++) for (let j = out.length - 1; j > i; j--) {
        const a = out[i], b = out[j]; if ((a.sure && b.sure) || !(a.cands.includes(b.id) || b.cands.includes(a.id))) continue;
        if (a.ts.some(t => b.ts.some(o => t.beside.has(o.key)))) continue;
        out[i] = { ...(b.sure ? b : a), key: a.key, q: Math.max(a.q, b.q), ts: a.ts.concat(b.ts) }; out.splice(j, 1);
      }
      return out.map(({ id, q, sure, cands, key }) => ({ id, q, sure, cands, key, src: sure ? id : id + '?' + key }));
    }
    return { update, setRead, visible, found, lost: () => lost };
  }

  /* ---------- Ablauf ---------- */
  let eye = null, eyeReady = null, reader = null, readerReady = null, run = null;
  function warmUp(api) {
    const tell = p => api.status(`Kartenbilder werden geladen … ${p} %`);
    if (eyeReady) { eye.progress(tell); return eyeReady; }
    eye = client(api.files.worker); eye.progress(tell);
    eyeReady = eye.ask('init', { vision: api.files.vision, index: api.files.index, extra: api.files.extra });
    eyeReady.catch(() => { eye.stop(); eye = eyeReady = null; });
    return eyeReady;
  }
  function warmReader(api) {
    if (!readerReady) {
      reader = client(api.files.worker); readerReady = reader.ask('ocrInit', { ort: api.files.ort, vision: api.files.vision, ocr: api.files.ocr, models: api.files.models });
      readerReady.catch(() => { reader.stop(); });
    }
    return readerReady;
  }
  const wait = ms => new Promise(r => setTimeout(r, ms));

  async function start(api, keep) {
    stop(false);
    const me = run = { api, tr: keep || tracker(), view: null, reading: false, raf: 0 };
    api.status('Kartenbilder werden geladen …');
    try { await warmUp(api); } catch (e) { if (run === me) { api.status('Erkennung nicht ladbar. Prüfe die Internetverbindung.'); api.failed && api.failed(); } return; }
    if (run !== me) return;
    api.status(''); draw(me); loop(me);
  }
  function stop(end = true) {
    if (run) { cancelAnimationFrame(run.raf); const c = run.api.canvas; c.getContext('2d').clearRect(0, 0, c.width, c.height); }
    const r = run; run = null;
    // Lesemodell braucht viel Speicher: nach dem Scan freigeben
    if (end && reader) { reader.stop(); reader = readerReady = null; }
    return r && r.tr;
  }

  async function loop(me) {
    const { api, tr } = me, v = api.video, cv = document.createElement('canvas'), g = cv.getContext('2d', { willReadFrequently: true });
    const full = document.createElement('canvas'), fg = full.getContext('2d'); let turnNo = 0;
    while (run === me) {
      if (document.hidden || !v.videoWidth || v.paused) { await wait(200); continue; }
      const t0 = performance.now(), box = v.getBoundingClientRect(); if (!box.width) { await wait(200); continue; }
      // nur den sichtbaren Teil des Kamerabilds auswerten (object-fit: cover)
      const sc = Math.max(box.width / v.videoWidth, box.height / v.videoHeight), sw = box.width / sc, sh = box.height / sc, sx = (v.videoWidth - sw) / 2, sy = (v.videoHeight - sh) / 2;
      const k = Math.min(1, 1280 / Math.max(sw, sh)), W = Math.round(sw * k), H = Math.round(sh * k);
      if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
      const now = performance.now(), want = !me.reading && tr.visible(now).some(t => needsRead(t, k));
      g.drawImage(v, sx, sy, sw, sh, 0, 0, W, H);
      if (want) { full.width = Math.round(sw); full.height = Math.round(sh); fg.drawImage(v, sx, sy, sw, sh, 0, 0, full.width, full.height); }
      const px = g.getImageData(0, 0, W, H), hints = tr.visible(now).filter(t => t.ok).map(t => t.q);
      let r;
      // abwechselnd grob (schnell) und fein (findet kleine Karten)
      try { r = await eye.ask('scan', { buf: px.data.buffer, w: W, h: H, side: turnNo++ % 2 ? 1280 : 640, hints }, [px.data.buffer]); } catch (e) { if (run === me) { api.status('Erkennung unterbrochen. Bitte neu starten.'); api.failed && api.failed(); } return; }
      if (run !== me) return;
      me.view = { W, H, cw: box.width, ch: box.height };
      const t1 = performance.now(); tr.update(r.cards, t1);
      for (const t of tr.visible(t1)) if (t.ok) api.need(t.id);
      if (want) { const t = tr.visible(t1).filter(t => t.at === t1 && t.still && needsRead(t, k)).sort((a, b) => a.tries - b.tries)[0]; if (t) readNumber(me, t, full, fg, 1 / k); }
      api.changed(tr.found());
      await wait(Math.max(15, 110 - (performance.now() - t0)));
    }
  }
  // Nummer lesen lohnt sich nur bei gleichem Motiv und ausreichend großer Karte
  const needsRead = (t, k) => t.ok && !t.read && t.cands.length > 1 && wid(t.q) / k > 400 && (t.tries < 4 || wid(t.q) / k > t.readAt * 1.25);
  // Streifen mit der Kartennummer aus dem Bild schneiden, lesen und unter den Kandidaten suchen
  async function numberAt(api, g, W, H, q, cands) {
    const low = [0, 1].map(i => [q[i][0] + (q[3 - i][0] - q[i][0]) * V0, q[i][1] + (q[3 - i][1] - q[i][1]) * V0]);
    const all = [...low, q[2], q[3]], xs = all.map(p => p[0]), ys = all.map(p => p[1]);
    const x = Math.max(0, Math.floor(Math.min(...xs)) - 4), y = Math.max(0, Math.floor(Math.min(...ys)) - 4);
    const w = Math.min(W, Math.ceil(Math.max(...xs)) + 4) - x, h = Math.min(H, Math.ceil(Math.max(...ys)) + 4) - y;
    if (w < 12 || h < 12 || Math.max(w, h) < 100) return null;
    const d = g.getImageData(x, y, w, h);
    await warmReader(api);
    const r = await reader.ask('ocr', { buf: d.data.buffer, w, h, q: q.map(p => [p[0] - x, p[1] - y]), v0: V0, v1: V1, cw: Math.round(wid(q)) }, [d.data.buffer]);
    return api.match(r.lines, r.w, r.h, cands);
  }
  async function readNumber(me, t, full, fg, up) {
    me.reading = true;
    try {
      const px = wid(t.q) * up; if (px > (t.readAt || 0) * 1.25) { t.tries = 0; t.readAt = px; } t.tries++; // näher dran: neue Versuche
      const id = await numberAt(me.api, fg, full.width, full.height, t.q.map(p => [p[0] * up, p[1] * up]), t.cands);
      if (id && run === me) me.tr.setRead(t, id);
    } catch (e) { t.tries = 99; t.readAt = Infinity; } finally { me.reading = false; }
  }

  /* ---------- Fotos aus der Mediathek: ein Standbild auswerten ---------- */
  // src: Canvas mit dem Foto. Ergebnis: Karten mit Eckpunkten (0..1), beste Kandidaten zuerst
  async function photo(api, src, alive = () => true) {
    const pixels = max => {
      const k = Math.min(1, max / Math.max(src.width, src.height)), c = document.createElement('canvas'); c.width = Math.round(src.width * k); c.height = Math.round(src.height * k);
      const g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.drawImage(src, 0, 0, c.width, c.height);
      const d = g.getImageData(0, 0, c.width, c.height); c.width = c.height = 0; return d;
    };
    await warmUp(api); if (!alive()) return [];
    const px = pixels(2560), W = px.width, H = px.height, k = src.width / W;
    const r = await eye.ask('photo', { buf: px.data.buffer, w: W, h: H }, [px.data.buffer]), g = src.getContext('2d'), out = [];
    // von oben nach unten, innerhalb einer Reihe von links nach rechts
    const row = c => mid(c.q)[1], h = c => len(c.q[0], c.q[3]); r.cards.sort((a, b) => Math.abs(row(a) - row(b)) < Math.min(h(a), h(b)) * 0.5 ? mid(a.q)[0] - mid(b.q)[0] : row(a) - row(b));
    for (const c of r.cards) {
      const cands = c.m.map(x => x.id); let id = cands[0], sure = cands.length < 2;
      if (!sure && wid(c.q) * k > 280 && alive()) { // gleiches Motiv in mehreren Sets: Nummer lesen
        const hit = await numberAt(api, g, src.width, src.height, c.q.map(p => [p[0] * k, p[1] * k]), cands).catch(() => null); if (hit) { id = hit; sure = true; }
      }
      if (!alive()) return [];
      out.push({ id, sure, cands, q: c.q.map(p => [p[0] / W, p[1] / H]) });
    }
    return out;
  }
  // Lesemodell nach den Fotos wieder freigeben
  function rest() { if (reader && !run) { reader.stop(); reader = readerReady = null; } }

  /* ---------- Zeichnung über dem Kamerabild ---------- */
  function pill(g, x, y, s, big, tone, size) {
    g.font = `700 ${size || (big ? 17 : 13)}px system-ui,-apple-system,sans-serif`;
    const w = g.measureText(s).width + (big ? 22 : 16), h = big ? 30 : size ? 18 : 23, r = h / 2;
    g.beginPath(); g.moveTo(x - w / 2 + r, y - h / 2); g.arcTo(x + w / 2, y - h / 2, x + w / 2, y + h / 2, r); g.arcTo(x + w / 2, y + h / 2, x - w / 2, y + h / 2, r); g.arcTo(x - w / 2, y + h / 2, x - w / 2, y - h / 2, r); g.arcTo(x - w / 2, y - h / 2, x + w / 2, y - h / 2, r); g.closePath();
    g.fillStyle = tone ? tone : '#0c0d12e6'; g.fill(); g.fillStyle = tone ? '#1a1405' : '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(s, x, y + 0.5);
  }
  function draw(me) {
    if (run !== me) return;
    me.raf = requestAnimationFrame(() => draw(me));
    const c = me.api.canvas, g = c.getContext('2d'), v = me.view, dpr = Math.min(3, window.devicePixelRatio || 1); if (!v) return;
    const cw = Math.round(v.cw * dpr), ch = Math.round(v.ch * dpr); if (c.width !== cw || c.height !== ch) { c.width = cw; c.height = ch; }
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, v.cw, v.ch);
    const f = v.cw / v.W, now = performance.now(), list = me.tr.visible(now); let top = null, tv = 0;
    for (const t of list) { t.info = t.ok ? me.api.info(t.id) : null; if (t.info && t.info.v > tv) { tv = t.info.v; top = t; } }
    if (list.filter(t => t.info && t.info.v != null).length < 2) top = null;
    list.sort((a, b) => (a === top) - (b === top));
    for (const t of list) {
      for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) t.show[i][j] += (t.q[i][j] - t.show[i][j]) * 0.35;
      const q = t.show.map(p => [p[0] * f, p[1] * f]); g.globalAlpha = Math.max(0.15, Math.min(1, 1.6 - (now - t.at) / me.tr.lost() * 1.5));
      g.beginPath(); q.forEach((p, i) => i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])); g.closePath(); g.lineJoin = 'round';
      const miss = t.info && t.info.miss; g.strokeStyle = miss ? '#f2c14e' : t.ok ? '#ffffffd9' : '#ffffff66'; g.lineWidth = t === top ? 4 : t.ok ? 2.5 : 1.5; g.stroke();
      if (!t.ok) continue;
      const m = mid(q); pill(g, m[0], m[1], t.info ? (t.info.v == null ? 'kein Preis' : t.info.s) : '…', t === top, t === top ? '#f2c14e' : '');
      if (t.info && t.info.g) pill(g, m[0], m[1] + (t === top ? 28 : 23), t.info.g, false, '', 11);
    }
    g.globalAlpha = 1;
  }
  window.PBLive = { start, stop, photo, rest, tracker, active: () => !!run };
})();
