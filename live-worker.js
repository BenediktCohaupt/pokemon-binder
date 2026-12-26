/* Hintergrund-Rechner für den Live-Scan, damit Kamerabild und Bedienung flüssig bleiben.
   Eine Instanz erkennt Karten am Bild (vision.js + cards.idx), eine zweite liest bei gleichem Motiv die Kartennummer (ocr.js). */
'use strict';
let ix = null, ocr = null;

async function bytes(url, report) {
  const r = await fetch(url); if (!r.ok) throw new Error('nicht ladbar: ' + r.status);
  const total = +r.headers.get('content-length') || 0;
  if (!r.body || !total || !report) return r.arrayBuffer();
  const rd = r.body.getReader(), parts = []; let got = 0;
  for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); got += value.length; report(Math.min(99, Math.round(got / total * 100))); }
  const out = new Uint8Array(got); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out.buffer;
}

const JOBS = {
  async init(m) {
    importScripts(m.vision);
    ix = PBVision.parseIndex(await bytes(m.index, p => postMessage({ t: 'progress', p })));
    // neue Sets seit dem letzten App-Stand (Zweig data); fehlt die Datei, reicht der Grundindex
    try { if (m.extra) { const b = await bytes(m.extra); if (b.byteLength < 8e6) ix = PBVision.addIndex(ix, PBVision.parseIndex(b)); } } catch (e) {}
    return { n: ix.n };
  },
  scan(m) {
    return { cards: PBVision.scan(ix, { data: new Uint8ClampedArray(m.buf), width: m.w, height: m.h }, { side: m.side, hints: m.hints }) };
  },
  photo(m) { return { cards: PBVision.photo(ix, { data: new Uint8ClampedArray(m.buf), width: m.w, height: m.h }) }; },
  async ocrInit(m) {
    importScripts(m.ort + 'ort.wasm.min.js', m.vision, m.ocr);
    ort.env.wasm.wasmPaths = m.ort; ort.env.wasm.numThreads = 1;
    ocr = PBOCR.create(ort, {
      fetchModel: async k => new Uint8Array(await bytes(m.models + (k === 'det' ? 'ch_PP-OCRv4_det_infer.onnx' : 'ch_PP-OCRv4_rec_infer.onnx'))),
      fetchText: () => fetch(m.models + 'ppocr_keys_v1.txt').then(r => r.text())
    });
    await ocr.load(); return {};
  },
  // Ausschnitt mit der Kartenunterkante gerade ziehen und Textzeilen lesen
  async ocr(m) {
    const W = Math.max(640, Math.min(1100, m.cw)), H = Math.round(W * 88 / 63 * (m.v1 - m.v0));
    const img = PBVision.warp({ data: new Uint8ClampedArray(m.buf), width: m.w, height: m.h }, m.q, W, H, 0, m.v0, 1, m.v1);
    return { lines: await ocr.run(img, { maxSide: W }), w: W, h: H };
  }
};
onmessage = async e => {
  const m = e.data;
  try { postMessage({ id: m.id, ok: 1, ...(await JOBS[m.t](m)) }); } catch (err) { postMessage({ id: m.id, ok: 0, err: String(err && err.message || err) }); }
};
