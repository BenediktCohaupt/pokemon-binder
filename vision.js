/* Kartenerkennung für den Live-Scan: Karten im Kamerabild finden, gerade ziehen und mit dem Bildindex (cards.idx) vergleichen.
   Reines JavaScript ohne Bibliothek; läuft im Web Worker (live-worker.js) und in Node (Tests).
   Bild: {data: RGBA, width, height}. Viereck: [[x,y] × 4] im Uhrzeigersinn, erste Ecke = oben links der Karte. */
(function (root) {
  'use strict';
  const GW = 16, GH = 22, SUB = 3; // Raster des Fingerabdrucks, Abtastpunkte je Feld und Achse

  // ---- Bild verkleinern (Mittelwert über ganze Blöcke) ----
  function shrink(img, f) {
    if (f <= 1) return img;
    const W = (img.width / f) | 0, H = (img.height / f) | 0, s = img.data, w0 = img.width, out = new Uint8ClampedArray(W * H * 4), n = f * f;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let r = 0, g = 0, b = 0;
      for (let j = 0; j < f; j++) { let i = ((y * f + j) * w0 + x * f) * 4; for (let k = 0; k < f; k++, i += 4) { r += s[i]; g += s[i + 1]; b += s[i + 2]; } }
      const o = (y * W + x) * 4; out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n; out[o + 3] = 255;
    }
    return { data: out, width: W, height: H };
  }

  // ---- Kantenstärke: größter Farbunterschied über alle Kanäle (findet auch gleich helle, andersfarbige Ränder) ----
  function edges(img) {
    const W = img.width, H = img.height, N = W * H, d = img.data, mag = new Uint16Array(N);
    const a = new Uint8Array(N), t = new Uint8Array(N);
    for (let c = 0; c < 3; c++) {
      for (let i = 0, j = c; i < N; i++, j += 4) a[i] = d[j];
      // leicht glätten (1-2-1)
      for (let y = 0; y < H; y++) { const o = y * W; t[o] = a[o]; t[o + W - 1] = a[o + W - 1]; for (let x = 1; x < W - 1; x++) t[o + x] = (a[o + x - 1] + 2 * a[o + x] + a[o + x + 1] + 2) >> 2; }
      for (let x = 0; x < W; x++) { a[x] = t[x]; a[N - W + x] = t[N - W + x]; }
      for (let i = W; i < N - W; i++) a[i] = (t[i - W] + 2 * t[i] + t[i + W] + 2) >> 2;
      for (let y = 1; y < H - 1; y++) for (let x = 1, i = y * W + 1; x < W - 1; x++, i++) {
        const p = a[i - W - 1], q = a[i - W + 1], r = a[i + W - 1], s = a[i + W + 1];
        const gx = q - p + s - r + 2 * (a[i + 1] - a[i - 1]), gy = r - p + s - q + 2 * (a[i + W] - a[i - W]);
        const m = (gx < 0 ? -gx : gx) + (gy < 0 ? -gy : gy);
        if (m > mag[i]) mag[i] = m;
      }
    }
    return mag;
  }

  // ---- Zusammenhängende Flächen: je Fläche äußerste Punkte pro Zeile (reicht für die konvexe Hülle) ----
  function regions(mask, want, W, H, minSide, maxSide, conn8, cb) {
    const N = W * H, seen = new Uint8Array(N), stack = new Int32Array(N);
    const lo = new Int32Array(H), hi = new Int32Array(H);
    for (let s = 0; s < N; s++) {
      if (seen[s] || mask[s] !== want) continue;
      let sp = 0, x0 = W, x1 = 0, y0 = H, y1 = 0, cnt = 0;
      stack[sp++] = s; seen[s] = 1;
      const top = (s / W) | 0;
      for (let y = top; y < H; y++) { lo[y] = W; hi[y] = -1; }
      while (sp) {
        const j = stack[--sp], y = (j / W) | 0, x = j - y * W; cnt++;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        if (x < lo[y]) lo[y] = x; if (x > hi[y]) hi[y] = x;
        const L = x > 0, R = x < W - 1, U = y > 0, D = y < H - 1;
        let q;
        if (L && !seen[q = j - 1] && mask[q] === want) { seen[q] = 1; stack[sp++] = q; }
        if (R && !seen[q = j + 1] && mask[q] === want) { seen[q] = 1; stack[sp++] = q; }
        if (U && !seen[q = j - W] && mask[q] === want) { seen[q] = 1; stack[sp++] = q; }
        if (D && !seen[q = j + W] && mask[q] === want) { seen[q] = 1; stack[sp++] = q; }
        if (conn8) {
          if (L && U && !seen[q = j - W - 1] && mask[q] === want) { seen[q] = 1; stack[sp++] = q; }
          if (R && U && !seen[q = j - W + 1] && mask[q] === want) { seen[q] = 1; stack[sp++] = q; }
          if (L && D && !seen[q = j + W - 1] && mask[q] === want) { seen[q] = 1; stack[sp++] = q; }
          if (R && D && !seen[q = j + W + 1] && mask[q] === want) { seen[q] = 1; stack[sp++] = q; }
        }
      }
      const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
      if (Math.min(bw, bh) < minSide || Math.max(bw, bh) > maxSide || cnt < minSide) continue;
      const pts = [];
      for (let y = y0; y <= y1; y++) if (hi[y] >= 0) { pts.push([lo[y], y]); if (hi[y] > lo[y]) pts.push([hi[y], y]); }
      cb(pts, cnt);
    }
  }
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  function hull(p) {
    p.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const h = [];
    for (const q of p) { while (h.length > 1 && cross(h[h.length - 2], h[h.length - 1], q) <= 0) h.pop(); h.push(q); }
    const n = h.length + 1;
    for (let i = p.length - 2; i >= 0; i--) { const q = p[i]; while (h.length >= n && cross(h[h.length - 2], h[h.length - 1], q) <= 0) h.pop(); h.push(q); }
    h.pop(); return h;
  }
  function area(p) { let a = 0; for (let i = 0, n = p.length; i < n; i++) { const q = p[(i + 1) % n]; a += p[i][0] * q[1] - q[0] * p[i][1]; } return Math.abs(a) / 2; }
  function meet(a, b, c, d) {
    const x1 = b[0] - a[0], y1 = b[1] - a[1], x2 = d[0] - c[0], y2 = d[1] - c[1], k = x1 * y2 - y1 * x2;
    if (Math.abs(k) < 1e-9) return null;
    const t = ((c[0] - a[0]) * y2 - (c[1] - a[1]) * x2) / k; return [a[0] + t * x1, a[1] + t * y1, t];
  }
  // Hülle auf vier Ecken bringen: immer die Seite entfernen, deren Wegfall am wenigsten Fläche hinzufügt
  function toQuad(h) {
    let p = h.slice();
    while (p.length > 4) {
      let best = Infinity, bi = -1, bp = null; const n = p.length;
      for (let i = 0; i < n; i++) {
        const a = p[(i + n - 1) % n], b = p[i], c = p[(i + 1) % n], d = p[(i + 2) % n], m = meet(a, b, d, c);
        if (!m || m[2] < 1) continue;
        const e = Math.abs(cross(b, m, c)) / 2; if (e < best) { best = e; bi = i; bp = [m[0], m[1]]; }
      }
      if (bi < 0) return null;
      p[bi] = bp; p.splice((bi + 1) % n, 1);
    }
    return p.length === 4 ? p : null;
  }
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const RATIO = 63 / 88;
  // Passt das Viereck zu einer Karte? Liefert es mit kurzer Seite oben, sonst null
  function cardShape(q) {
    if (!q) return null;
    const s = [0, 1, 2, 3].map(i => dist(q[i], q[(i + 1) % 4]));
    if (Math.min(...s) < 8) return null;
    if (Math.max(s[0] / s[2], s[2] / s[0], s[1] / s[3], s[3] / s[1]) > 1.6) return null;
    const a = (s[0] + s[2]) / 2, b = (s[1] + s[3]) / 2, r = Math.min(a, b) / Math.max(a, b);
    if (r < 0.5 || r > 0.92) return null;
    for (let i = 0; i < 4; i++) { const u = q[(i + 3) % 4], v = q[i], w = q[(i + 1) % 4], c = ((u[0] - v[0]) * (w[0] - v[0]) + (u[1] - v[1]) * (w[1] - v[1])) / (dist(u, v) * dist(w, v)); if (Math.abs(c) > 0.5) return null; }
    // Uhrzeigersinn (y nach unten) und kurze Seite zuerst
    let o = cross(q[0], q[1], q[2]) > 0 ? q.slice() : [q[0], q[3], q[2], q[1]];
    if (dist(o[0], o[1]) + dist(o[2], o[3]) > dist(o[1], o[2]) + dist(o[3], o[0])) o = [o[1], o[2], o[3], o[0]];
    return { q: o, fit: 1 - Math.min(1, Math.abs(r - RATIO) / RATIO) };
  }
  const center = q => [(q[0][0] + q[1][0] + q[2][0] + q[3][0]) / 4, (q[0][1] + q[1][1] + q[2][1] + q[3][1]) / 4];
  // größte Eckabweichung zweier Vierecke, unabhängig von der Startecke
  function quadDiff(a, b) {
    let best = Infinity;
    for (let r = 0; r < 4; r++) { let m = 0; for (let i = 0; i < 4; i++) m = Math.max(m, dist(a[i], b[(i + r) % 4])); if (m < best) best = m; }
    return best;
  }
  const grow = (q, f) => { const c = center(q); return q.map(p => [c[0] + (p[0] - c[0]) * f, c[1] + (p[1] - c[1]) * f]); };

  // ---- Kartenförmige Vierecke suchen ----
  function findQuads(img) {
    const W = img.width, H = img.height, N = W * H, mag = edges(img), mask = new Uint8Array(N), out = [];
    const minSide = Math.max(14, Math.min(W, H) * 0.06), maxSide = Math.max(W, H) * 0.98;
    const hist = new Uint32Array(2048); for (let i = 0; i < N; i++) hist[Math.min(2047, mag[i])]++;
    const pct = f => { let c = 0; for (let i = 0; i < 2048; i++) { c += hist[i]; if (c >= N * f) return i; } return 2047; };
    const ths = [...new Set([0.62, 0.72, 0.8, 0.87, 0.93].map(f => Math.max(24, pct(f))))];
    const take = (pts, inner) => {
      const h = hull(pts); if (h.length < 4) return;
      const qd = toQuad(h); if (!qd) return;
      const hA = area(h), qA = area(qd); if (hA / qA < 0.93) return;
      const c = cardShape(qd); if (!c) return;
      if (inner) c.q = grow(c.q, 1 + 3 / Math.sqrt(qA)); // Fläche endet kurz vor der Kante
      const sz = Math.sqrt(qA);
      const old = out.find(o => quadDiff(o.q, c.q) < sz * 0.035);
      if (old) { old.n++; if (c.fit > old.fit) { old.q = c.q; old.fit = c.fit; } return; }
      out.push({ q: c.q, fit: c.fit, area: qA, n: 1 });
    };
    for (const th of ths) {
      for (let i = 0; i < N; i++) mask[i] = mag[i] >= th ? 1 : 0;
      regions(mask, 1, W, H, minSide, maxSide, true, p => take(p, false));
      regions(mask, 0, W, H, minSide, maxSide, false, p => take(p, true));
    }
    return out;
  }

  // ---- Viereck gerade ziehen ----
  // Abbildung (0..1, 0..1) -> Bild
  function homography(q) {
    const [a, b, c, d] = q, sx = a[0] - b[0] + c[0] - d[0], sy = a[1] - b[1] + c[1] - d[1];
    const dx1 = b[0] - c[0], dx2 = d[0] - c[0], dy1 = b[1] - c[1], dy2 = d[1] - c[1], k = dx1 * dy2 - dx2 * dy1;
    const g = (sx * dy2 - dx2 * sy) / k, h = (dx1 * sy - sx * dy1) / k;
    return [b[0] - a[0] + g * b[0], d[0] - a[0] + h * d[0], a[0], b[1] - a[1] + g * b[1], d[1] - a[1] + h * d[1], a[1], g, h];
  }
  function warp(img, q, W, H, u0 = 0, v0 = 0, u1 = 1, v1 = 1) {
    const m = homography(q), out = new Uint8ClampedArray(W * H * 4), d = img.data, w = img.width, hh = img.height;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const u = u0 + (x + 0.5) / W * (u1 - u0), v = v0 + (y + 0.5) / H * (v1 - v0), z = m[6] * u + m[7] * v + 1;
      let fx = (m[0] * u + m[1] * v + m[2]) / z, fy = (m[3] * u + m[4] * v + m[5]) / z;
      fx = fx < 0 ? 0 : fx > w - 1.001 ? w - 1.001 : fx; fy = fy < 0 ? 0 : fy > hh - 1.001 ? hh - 1.001 : fy;
      const ix = fx | 0, iy = fy | 0, tx = fx - ix, ty = fy - iy, i = (iy * w + ix) * 4, o = (y * W + x) * 4;
      const k0 = (1 - tx) * (1 - ty), k1 = tx * (1 - ty), k2 = (1 - tx) * ty, k3 = tx * ty, j = i + w * 4;
      out[o] = d[i] * k0 + d[i + 4] * k1 + d[j] * k2 + d[j + 4] * k3;
      out[o + 1] = d[i + 1] * k0 + d[i + 5] * k1 + d[j + 1] * k2 + d[j + 5] * k3;
      out[o + 2] = d[i + 2] * k0 + d[i + 6] * k1 + d[j + 2] * k2 + d[j + 6] * k3;
      out[o + 3] = 255;
    }
    return { data: out, width: W, height: H };
  }

  // ---- Fingerabdruck: 16×22 Farbraster, je Kanal ohne Mittelwert, Länge 1 ----
  const RAW = GW * GH * 3;
  function rawPrint(img, q) {
    const p = warp(img, q, GW * SUB, GH * SUB), f = new Float32Array(RAW), d = p.data;
    for (let y = 0; y < GH * SUB; y++) for (let x = 0; x < GW * SUB; x++) {
      const o = (y * GW * SUB + x) * 4, i = (((y / SUB) | 0) * GW + ((x / SUB) | 0)) * 3; f[i] += d[o]; f[i + 1] += d[o + 1]; f[i + 2] += d[o + 2];
    }
    return normRaw(f);
  }
  function normRaw(f) {
    const n = GW * GH; let e = 0;
    for (let c = 0; c < 3; c++) { let s = 0; for (let i = 0; i < n; i++) s += f[i * 3 + c]; s /= n; for (let i = 0; i < n; i++) { const v = f[i * 3 + c] -= s; e += v * v; } }
    e = 1 / (Math.sqrt(e) || 1); for (let i = 0; i < f.length; i++) f[i] *= e;
    return f;
  }
  const turn = (q, r) => [q[r & 3], q[(1 + r) & 3], q[(2 + r) & 3], q[(3 + r) & 3]];

  /* ---- Bildindex (cards.idx) ----
     "PBI1", Uint32 Länge der Kopfzeile, JSON {n, d, s:[[Set-ID,[Nummern…]]…], scale}, dann (auf 4 Byte aufgerundet)
     Projektion Int8 [d × 1056], je Zeile ein Float32-Faktor, danach n × d Int8-Merkmale. Ergänzungsindex ohne Projektion: proj=0. */
  function parseIndex(buf) {
    const u = new Uint8Array(buf); if (u.length < 8 || String.fromCharCode(u[0], u[1], u[2], u[3]) !== 'PBI1') throw new Error('Bildindex beschädigt');
    const len = new DataView(buf).getUint32(4, true), h = JSON.parse(new TextDecoder().decode(u.subarray(8, 8 + len)));
    let o = (8 + len + 3) & ~3; const ids = [];
    for (const [sid, nos] of h.s) for (const no of nos) ids.push(sid + '-' + no);
    if (ids.length !== h.n) throw new Error('Bildindex beschädigt');
    let P = null, k = null;
    if (h.proj) { k = new Float32Array(buf.slice(o, o + h.d * 4)); o += h.d * 4; P = new Int8Array(buf, o, h.d * RAW); o += h.d * RAW; }
    const F = new Int8Array(buf, o, h.n * h.d);
    return { n: h.n, d: h.d, ids, P, k, F };
  }
  function addIndex(a, b) { // Ergänzung (neue Sets) anhängen; schon bekannte Karten überspringen
    if (b.d !== a.d) return a;
    const known = new Set(a.ids), keep = b.ids.map((id, i) => known.has(id) ? -1 : i).filter(i => i >= 0); if (!keep.length) return a;
    const F = new Int8Array((a.n + keep.length) * a.d); F.set(a.F);
    keep.forEach((i, x) => F.set(b.F.subarray(i * a.d, (i + 1) * a.d), (a.n + x) * a.d));
    return { ...a, n: a.n + keep.length, ids: a.ids.concat(keep.map(i => b.ids[i])), F };
  }
  function project(ix, raw) {
    const d = ix.d, v = new Float32Array(d); let e = 0;
    for (let r = 0; r < d; r++) { let s = 0; const o = r * RAW; for (let i = 0; i < RAW; i++) s += ix.P[o + i] * raw[i]; v[r] = s * ix.k[r]; e += v[r] * v[r]; }
    e = 127 / (Math.sqrt(e) || 1); const q = new Int32Array(d); for (let r = 0; r < d; r++) q[r] = Math.round(v[r] * e); return q;
  }
  // beste Treffer: grob über die ersten Merkmale, dann genau
  const COARSE = 40, KEEP = 60;
  function search(ix, q, top = 6) {
    const { n, d, F } = ix, s = search.buf && search.buf.length === n ? search.buf : (search.buf = new Int32Array(n)), hist = new Uint32Array(4096);
    for (let i = 0, o = 0; i < n; i++, o += d) {
      let a = 0; for (let j = 0; j < COARSE; j += 4) a += F[o + j] * q[j] + F[o + j + 1] * q[j + 1] + F[o + j + 2] * q[j + 2] + F[o + j + 3] * q[j + 3];
      s[i] = a; hist[Math.max(0, Math.min(4095, (a >> 3) + 2048))]++;
    }
    let c = 0, th = 4095; for (; th > 0 && c < KEEP; th--) c += hist[th];
    const min = (th + 1 - 2048) * 8, res = [];
    for (let i = 0; i < n; i++) if (s[i] >= min) {
      let a = 0, e = 0; const o = i * d; for (let j = 0; j < d; j++) { const f = F[o + j]; a += f * q[j]; e += f * f; }
      res.push({ i, s: a / (127 * Math.sqrt(e || 1)) });
    }
    res.sort((a, b) => b.s - a.s); return res.slice(0, top);
  }

  // ---- Alles zusammen: big = Bild zum Ablesen, Suche der Vierecke läuft auf höchstens `side` Pixeln ----
  const MIN = 0.54; // darunter ist es keine Karte oder zu unscharf
  function scan(ix, big, { side = 640, max = 60, hints = [] } = {}) {
    const f = Math.max(1, Math.round(Math.max(big.width, big.height) / side)), small = shrink(big, f);
    let cs = findQuads(small).map(c => ({ ...c, q: c.q.map(p => [(p[0] + 0.5) * f, (p[1] + 0.5) * f]), area: c.area * f * f }));
    cs.sort((a, b) => (b.fit * 2 + Math.min(4, b.n) * 0.15) - (a.fit * 2 + Math.min(4, a.n) * 0.15));
    cs = cs.slice(0, max);
    // zuletzt erkannte Karten an ihrer alten Stelle mitprüfen: hält die Anzeige ruhig, wenn eine Kante kurz verschwindet
    for (const h of hints) if (!cs.some(c => quadDiff(c.q, h) < Math.sqrt(area(h)) * 0.02)) cs.push({ q: h, fit: 1, area: area(h), n: 1, hint: 1 });
    const hits = [];
    for (const c of cs) {
      let best = null;
      for (const r of [0, 2]) {
        const t = turn(c.q, r), m = search(ix, project(ix, rawPrint(big, t)));
        if (m.length && (!best || m[0].s > best.s)) best = { q: t, s: m[0].s, m, area: c.area };
      }
      if (best && best.s >= MIN) hits.push(best);
    }
    return named(ix, best1(hits));
  }
  // Überlappungen: der bessere Treffer gewinnt
  function best1(hits) {
    hits.sort((a, b) => b.s - a.s); const out = [];
    for (const h of hits) { const c = center(h.q); if (out.some(o => dist(c, center(o.q)) < 0.45 * Math.sqrt(Math.max(o.area, h.area)))) continue; out.push(h); }
    return out;
  }
  const named = (ix, l) => l.map(h => ({ q: h.q, s: h.s, m: h.m.map(x => ({ id: ix.ids[x.i], s: x.s })) }));

  // ---- Standbild (Foto): alles aus einem einzigen Bild, daher gründlicher suchen und unsichere Treffer strenger prüfen ----
  const ALIKE = 0.07; // so dicht beieinander gelten zwei Treffer als gleiches Motiv (wie NEAR in live.js)
  function photo(ix, big) {
    const W = big.width, H = big.height, all = [];
    // füllt die Karte das ganze Bild, gibt es keinen Rand zu finden: Bildrahmen selbst mitprüfen
    const r = Math.min(W, H) / Math.max(W, H), full = W < H ? [[0, 0], [W, 0], [W, H], [0, H]] : [[W, 0], [W, H], [0, H], [0, 0]], hints = r > 0.66 && r < 0.77 ? [full] : [];
    const add = (l, f) => { for (const c of l) all.push({ q: c.q.map(p => [p[0] * f, p[1] * f]), s: c.s, m: c.m, area: area(c.q) * f * f }); };
    const f = Math.max(1, Math.round(Math.max(W, H) / 1280)), mid = shrink(big, f);
    add(scan(ix, mid, { side: 640, max: 150, hints: hints.map(q => q.map(p => [p[0] / f, p[1] / f])) }), f);
    add(scan(ix, mid, { side: 1280, max: 150 }), f);
    if (f > 1) add(scan(ix, big, { side: 2560, max: 200 }), 1); // viele kleine Karten
    // Zufallstreffer haben mäßige Ähnlichkeit und viele fast gleich gute Kandidaten; der letzte der Liste ist auch bei Nachdrucken ein fremdes Motiv
    const clear = h => h.s >= 0.8 || (h.s >= 0.56 && h.s - h.m[h.m.length - 1].s >= 0.15 + Math.max(0, 0.66 - h.s) * 0.6);
    let out = best1(all.filter(clear));
    // Lücken im Raster (Binderseite, ausgelegte Reihen): Nachbarplätze erkannter Karten nachmessen
    for (let turnNo = 0; turnNo < 3 && out.length > 1 && out.length < 150; turnNo++) {
      const steps = [], fresh = [];
      for (const a of out) for (const b of out) {
        if (a === b) continue; const p = center(a.q), c = center(b.q), v = [c[0] - p[0], c[1] - p[1]], l = Math.hypot(v[0], v[1]) / Math.sqrt(a.area);
        if (l > 0.75 && l < 1.6) steps.push({ v, at: p });
      }
      if (!steps.length) break;
      const tried = [];
      for (const o of out) {
        const p = center(o.q), size = Math.sqrt(o.area);
        for (const { v } of steps.slice().sort((a, b) => dist(a.at, p) - dist(b.at, p)).slice(0, 24)) for (const k of [1, -1]) {
          const c = [p[0] + v[0] * k, p[1] + v[1] * k];
          if (c[0] < 0 || c[1] < 0 || c[0] > W || c[1] > H || [...out, ...fresh].some(x => dist(center(x.q), c) < 0.5 * size) || tried.some(t => dist(t, c) < 0.06 * size)) continue;
          tried.push(c); if (tried.length > 160) break;
          const h = fit(ix, mid, o.q.map(x => [(x[0] + v[0] * k) / f, (x[1] + v[1] * k) / f]));
          if (h && h.s >= 0.62 && clear(h)) fresh.push({ ...h, q: h.q.map(x => [x[0] * f, x[1] * f]), area: h.area * f * f });
        }
      }
      if (!fresh.length) break;
      out = best1(out.concat(fresh));
    }
    return out.map(h => ({ q: h.q, s: h.s, m: h.m.filter(x => x.s >= h.s - ALIKE) }));
  }
  // Viereck in kleinen Schritten auf die beste Übereinstimmung schieben
  function fit(ix, img, q) {
    const look = q => { const m = search(ix, project(ix, rawPrint(img, q))); return { q, s: m[0].s, m: m.map(x => ({ id: ix.ids[x.i], s: x.s })), area: area(q) }; };
    let best = look(q); { const t = look(turn(q, 2)); if (t.s > best.s) best = t; }
    if (best.s < 0.4) return null;
    for (const st of [0.05, 0.025]) for (let go = 0; go < 3; go++) {
      const from = best, w = Math.sqrt(best.area) * st;
      for (const [dx, dy, g] of [[w, 0, 1], [-w, 0, 1], [0, w, 1], [0, -w, 1], [0, 0, 1 + st], [0, 0, 1 - st]]) { const t = look(grow(from.q, g).map(p => [p[0] + dx, p[1] + dy])); if (t.s > best.s) best = t; }
      if (best === from) break;
    }
    return best;
  }

  root.PBVision = { GW, GH, RAW, shrink, findQuads, warp, rawPrint, normRaw, parseIndex, addIndex, project, search, scan, photo, center, quadDiff, area, turn };
})(typeof self !== 'undefined' ? self : globalThis);
