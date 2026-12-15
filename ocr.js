/* Texterkennung für Kartennummern: PaddleOCR (PP-OCRv4, ONNX) ohne OpenCV.
   Erkennung (det) findet Textzeilen, Lesen (rec) liest jede Zeile.
   Läuft im Browser mit onnxruntime-web und in Node (Tests) mit onnxruntime-node. */
(function (root) {
  'use strict';

  // ---- Bildhilfen: img = {data: Uint8ClampedArray RGBA, width, height} ----
  function resize(img, W, H) {
    const out = new Uint8ClampedArray(W * H * 4), sx = img.width / W, sy = img.height / H, d = img.data, w0 = img.width, h0 = img.height;
    for (let y = 0; y < H; y++) {
      const fy = Math.min(h0 - 1, (y + 0.5) * sy - 0.5), y0 = Math.max(0, Math.floor(fy)), y1 = Math.min(h0 - 1, y0 + 1), ty = Math.max(0, fy - y0);
      for (let x = 0; x < W; x++) {
        const fx = Math.min(w0 - 1, (x + 0.5) * sx - 0.5), x0 = Math.max(0, Math.floor(fx)), x1 = Math.min(w0 - 1, x0 + 1), tx = Math.max(0, fx - x0);
        const i00 = (y0 * w0 + x0) * 4, i01 = (y0 * w0 + x1) * 4, i10 = (y1 * w0 + x0) * 4, i11 = (y1 * w0 + x1) * 4, o = (y * W + x) * 4;
        for (let c = 0; c < 3; c++) {
          const a = d[i00 + c] * (1 - tx) + d[i01 + c] * tx, b = d[i10 + c] * (1 - tx) + d[i11 + c] * tx;
          out[o + c] = a * (1 - ty) + b * ty;
        }
        out[o + 3] = 255;
      }
    }
    return { data: out, width: W, height: H };
  }
  function crop(img, x, y, w, h) {
    x = Math.max(0, Math.floor(x)); y = Math.max(0, Math.floor(y));
    w = Math.min(img.width - x, Math.ceil(w)); h = Math.min(img.height - y, Math.ceil(h));
    const out = new Uint8ClampedArray(w * h * 4);
    for (let r = 0; r < h; r++) out.set(img.data.subarray(((y + r) * img.width + x) * 4, ((y + r) * img.width + x + w) * 4), r * w * 4);
    return { data: out, width: w, height: h };
  }
  // Modell erwartet BGR, Werte 0..1 (wie @gutenye/ocr)
  function toTensorData(img) {
    const n = img.width * img.height, f = new Float32Array(n * 3), d = img.data;
    for (let i = 0; i < n; i++) { f[i] = d[i * 4 + 2] / 255; f[n + i] = d[i * 4 + 1] / 255; f[2 * n + i] = d[i * 4] / 255; }
    return f;
  }

  // ---- Textzeilen finden: Wahrscheinlichkeitskarte -> zusammenhängende Flächen -> Rechtecke ----
  function boxesFromMap(prob, W, H, thr) {
    const seen = new Uint8Array(W * H), boxes = [], stack = [];
    for (let i = 0; i < W * H; i++) {
      if (seen[i] || prob[i] < thr) continue;
      let x0 = W, y0 = H, x1 = 0, y1 = 0, cnt = 0, sum = 0;
      stack.push(i); seen[i] = 1;
      while (stack.length) {
        const j = stack.pop(), x = j % W, y = (j / W) | 0;
        cnt++; sum += prob[j];
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        const nb = [j - 1, j + 1, j - W, j + W];
        for (let k = 0; k < 4; k++) {
          const q = nb[k];
          if (q < 0 || q >= W * H || seen[q]) continue;
          if ((k === 0 && x === 0) || (k === 1 && x === W - 1)) continue;
          if (prob[q] >= thr) { seen[q] = 1; stack.push(q); }
        }
      }
      const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
      if (Math.min(bw, bh) < 3 || sum / cnt < 0.5) continue;
      // "unclip" wie PaddleOCR: Rand um area*1.6/Umfang erweitern
      const dist = (bw * bh * 1.6) / (2 * (bw + bh));
      boxes.push({ x: x0 - dist, y: y0 - dist, w: bw + 2 * dist, h: bh + 2 * dist, score: sum / cnt });
    }
    return boxes;
  }

  function create(ort, opts) {
    let det = null, rec = null, dict = null;
    async function load(progress) {
      if (det) return;
      progress && progress('Lade Erkennungsmodell …');
      det = await ort.InferenceSession.create(await opts.fetchModel('det'));
      progress && progress('Lade Lesemodell …');
      rec = await ort.InferenceSession.create(await opts.fetchModel('rec'));
      dict = [...(await opts.fetchText('keys')).split('\n'), ' '];
    }
    async function detect(img, maxSide) {
      let w = img.width, h = img.height;
      if (Math.max(w, h) > maxSide) { const r = maxSide / Math.max(w, h); w *= r; h *= r; }
      const W = Math.max(32, Math.ceil(w / 32) * 32), H = Math.max(32, Math.ceil(h / 32) * 32);
      const small = resize(img, W, H);
      const t = new ort.Tensor('float32', toTensorData(small), [1, 3, H, W]);
      const out = await det.run({ [det.inputNames[0]]: t });
      const prob = out[det.outputNames[0]].data;
      const rx = img.width / W, ry = img.height / H;
      return boxesFromMap(prob, W, H, 0.3).map(b => ({ x: b.x * rx, y: b.y * ry, w: b.w * rx, h: b.h * ry, score: b.score }));
    }
    async function read(img) {
      const H = 48, W = Math.max(16, Math.min(1600, Math.round(img.width * H / img.height)));
      const r = resize(img, W, H);
      const t = new ort.Tensor('float32', toTensorData(r), [1, 3, H, W]);
      const out = await rec.run({ [rec.inputNames[0]]: t });
      const o = out[rec.outputNames[0]], T = o.dims[1], C = o.dims[2], d = o.data;
      let text = '', last = -1, conf = 0, n = 0;
      for (let s = 0; s < T; s++) {
        let bi = 0, bv = -Infinity;
        for (let c = 0; c < C; c++) { const v = d[s * C + c]; if (v > bv) { bv = v; bi = c; } }
        if (bi !== 0 && bi !== last) { text += dict[bi - 1] || ''; conf += bv; n++; }
        last = bi;
      }
      return { text, conf: n ? conf / n : 0 };
    }
    // Liefert alle Textzeilen mit Position
    async function run(img, { maxSide = 1280, progress } = {}) {
      await load(progress);
      progress && progress('Suche Text …');
      const boxes = (await detect(img, maxSide)).filter(b => b.w > b.h * 1.2);
      progress && progress(`Lese ${boxes.length} Textzeilen …`);
      const lines = [];
      for (const b of boxes) {
        const c = crop(img, b.x, b.y, b.w, b.h);
        if (c.width < 4 || c.height < 4) continue;
        const r = await read(c);
        if (r.text && r.conf > 0.4) lines.push({ text: r.text, conf: r.conf, x: b.x, y: b.y, w: b.w, h: b.h });
      }
      return lines;
    }
    return { load, run, crop, resize };
  }

  root.PBOCR = { create, crop, resize };
})(typeof window !== 'undefined' ? window : globalThis);
