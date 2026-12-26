#!/usr/bin/env python3
"""Bildindex für den Live-Scan bauen (Format siehe vision.js, parseIndex).

  cards_idx.py neu cards.idx cards-new.idx   Karten neuer Sets, die im Grundindex fehlen (läuft wöchentlich als GitHub Action, braucht numpy + Pillow)
  cards_idx.py alles cards.idx ORDNER        Grundindex komplett neu lernen (rund 21.000 Karten, 25 Minuten; braucht zusätzlich opencv + scipy)

Je Karte: Bild von TCGPlayer → 16×22 Farbraster → gelernte Projektion auf 128 Werte. Gespeichert werden nur diese Zahlen, keine Bilder.
Die Projektion (LDA) ist auf künstlich gestörten Bildern gelernt: schiefer Zuschnitt, Unschärfe, Farbstich, Schatten, Glanz, Rauschen.
"""
import concurrent.futures as cf
import io, json, os, struct, sys, threading, time, urllib.error, urllib.parse, urllib.request
from datetime import date, timedelta
import numpy as np
from PIL import Image

TD = 'https://api.tcgdex.net/v2/en/'
IMG = 'https://tcgplayer-cdn.tcgplayer.com/product/%s_in_200x200.jpg'
GW, GH, SUB, DIM = 16, 22, 3, 128
RAW = GW * GH * 3
# Karten, zu denen TCGdex keine TCGPlayer-Nummer kennt (viele Promos, Shiny Vault): {TCGdex-Karten-ID: Produktnummer}
with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'cards_idx_fix.json')) as f:
    FIX = json.load(f)


class Limit:
    """höchstens n Anfragen pro Sekunde"""
    def __init__(self, n):
        self.step, self.next, self.lock = 1 / n, 0, threading.Lock()

    def wait(self):
        with self.lock:
            now = time.time()
            self.next = max(self.next, now) + self.step
            pause = self.next - self.step - now
        if pause > 0:
            time.sleep(pause)


API, CDN = Limit(18), Limit(20)


def get(url, lim):
    for a in range(4):
        lim.wait()
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'pokemon-binder-data'}), timeout=40) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            if e.code in (403, 404):
                return None
        except Exception:
            pass
        time.sleep(1.5 * (a + 1))
    return None


def js(path):
    b = get(TD + path, API)
    return json.loads(b) if b else None


def product(j):
    """TCGPlayer-Produktnummer einer TCGdex-Karte"""
    for v in j.get('variants_detailed') or []:
        t = (v.get('thirdParty') or {}).get('tcgplayer')
        if t:
            return int(t)
    for v in ((j.get('pricing') or {}).get('tcgplayer') or {}).values():
        if isinstance(v, dict) and v.get('productId'):
            return int(v['productId'])
    return None


def picture(cid):
    """(Set, Nummer, Bild als RGB-Array) oder None"""
    j = js('cards/' + urllib.parse.quote(cid))
    t = j and (FIX.get(cid) or product(j))
    b = t and get(IMG % t, CDN)
    if not b:
        return None
    im = Image.open(io.BytesIO(b)).convert('RGB')
    if im.height < 150 and im.width < 150:
        return None
    if im.width > im.height:
        im = im.rotate(90, expand=True)  # Querformat: Oberkante nach links, wie die Karte im Hochformat liegt
    return j['set']['id'], j['localId'], np.asarray(im)


def raster(a):
    f = a.reshape(GH, SUB, GW, SUB, 3).mean((1, 3), dtype=np.float32)
    f = (f - f.mean((0, 1))).ravel()
    return f / (np.linalg.norm(f) + 1e-9)


def raw(a):
    return raster(np.asarray(Image.fromarray(a).resize((GW * SUB, GH * SUB), Image.BOX)))


def quant(F):
    F = F / np.linalg.norm(F, axis=1, keepdims=True)
    return np.clip(np.round(F * 200), -127, 127).astype(np.int8)


def write(path, cards, F, proj=None):
    """cards: [(Set, Nummer)], F: Int8-Merkmale, proj: (Faktoren, Int8-Matrix)"""
    groups = {}
    for i, (s, _) in enumerate(cards):
        groups.setdefault(s, []).append(i)
    order = [i for g in groups.values() for i in g]
    head = json.dumps({'n': len(cards), 'd': DIM, 'proj': int(proj is not None), 's': [[s, [cards[i][1] for i in g]] for s, g in groups.items()]}, separators=(',', ':')).encode()
    out = b'PBI1' + struct.pack('<I', len(head)) + head
    out += b'\0' * (-len(out) % 4)
    if proj is not None:
        out += proj[0].astype('<f4').tobytes() + proj[1].tobytes()
    with open(path, 'wb') as f:
        f.write(out + F[order].tobytes())
    print(f'{path}: {len(cards)} Karten, {os.path.getsize(path) / 1e6:.2f} MB')


def read(path):
    with open(path, 'rb') as f:
        b = f.read()
    n = struct.unpack('<I', b[4:8])[0]
    h = json.loads(b[8:8 + n])
    o = (8 + n + 3) & ~3
    k = np.frombuffer(b, '<f4', h['d'], o)
    P = np.frombuffer(b, np.int8, h['d'] * RAW, o + h['d'] * 4).reshape(h['d'], RAW)
    return {(s, x) for s, xs in h['s'] for x in xs}, k, P


def paper_sets():
    """alle gedruckten Sets, ohne TCG Pocket"""
    pocket = {s['id'] for s in (js('series/tcgp') or {}).get('sets', [])}
    sets = js('sets')
    if not sets or not pocket:
        sys.exit('TCGdex nicht erreichbar, Datei bleibt unverändert')
    return [s['id'] for s in sets if s['id'] not in pocket]


def new(base, out):
    known, k, P = read(base)
    have, since, ids = {s for s, _ in known}, (date.today() - timedelta(days=400)).isoformat(), []
    for sid in paper_sets():
        s = js('sets/' + urllib.parse.quote(sid))
        # ältere Sets sind im Grundindex abgeschlossen
        if s and (sid not in have or (s.get('releaseDate') or '') >= since):
            ids += [c['id'] for c in s.get('cards', []) if (sid, c['localId']) not in known]
    print(len(ids), 'Karten fehlen im Grundindex')
    with cf.ThreadPoolExecutor(12) as ex:
        got = [x for x in ex.map(picture, ids) if x]
    F = np.array([raw(a) for _, _, a in got], np.float32).reshape(-1, RAW) @ (P * k[:, None]).T
    write(out, [(s, n) for s, n, _ in got], quant(F) if got else np.zeros((0, DIM), np.int8))


def disturb(a, r):
    import cv2
    h, w = a.shape[:2]
    W, H = GW * SUB, GH * SUB
    c = np.array([[0, 0], [1, 0], [1, 1], [0, 1]], float)
    q = .5 + (c - .5) * (1 + 2 * r.uniform(-.035, .025)) + r.normal(0, .02, (4, 2))
    M = cv2.getPerspectiveTransform((q * [w, h]).astype(np.float32), (c * [W, H]).astype(np.float32))
    x = cv2.warpPerspective(cv2.GaussianBlur(a, (0, 0), r.uniform(.8, 2.2)), M, (W, H), borderValue=tuple(int(v) for v in r.integers(0, 255, 3))).astype(np.float32)
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    yy /= H
    xx /= W
    x = 255 * (x / 255) ** r.uniform(.7, 1.5) * r.uniform(.5, 1.15) * r.uniform(.85, 1.15, 3)
    g = r.uniform(-.35, .35, 2)
    x = x * (1 + g[0] * (xx - .5) + g[1] * (yy - .5))[..., None] + r.uniform(0, 40)
    if r.random() < .5:  # Spiegelung
        cx, cy = r.random(2)
        an, s1, s2 = r.uniform(0, np.pi), r.uniform(.05, .2), r.uniform(.1, .6)
        u, v = (xx - cx) * np.cos(an) + (yy - cy) * np.sin(an), (yy - cy) * np.cos(an) - (xx - cx) * np.sin(an)
        x += (r.uniform(40, 170) * np.exp(-(u / s1) ** 2 / 2 - (v / s2) ** 2 / 2))[..., None]
    if r.random() < .3:  # Holo-Schimmer
        x += r.uniform(5, 30) * np.sin(r.uniform(3, 14) * (xx * r.uniform(-1, 1) + yy)[..., None] * 3 + r.uniform(0, 6.3, 3))
    return raster(np.clip(x + r.normal(0, r.uniform(2, 9), x.shape), 0, 255))


def learn(C, pics, train=9000, copies=5):
    """LDA: Merkmale, die Karten trennen, aber von Licht und Lage kaum abhängen"""
    from scipy.linalg import eigh
    r = np.random.default_rng(1)
    X = np.array([disturb(pics(i), r) - C[i] for i in r.permutation(len(C))[:train] for _ in range(copies)])
    Sw, Z = X.T @ X / len(X), C - C.mean(0)
    Sw += np.eye(RAW) * np.trace(Sw) / RAW * .05
    w, V = eigh(Z.T @ Z / len(Z), Sw)
    w, V = w[::-1][:DIM], V[:, ::-1][:, :DIM].T
    V = V * np.sqrt(w / (1 + w))[:, None]
    k = np.abs(V).max(1) / 127
    return k.astype(np.float32), np.round(V / k[:, None]).astype(np.int8)


def full(out, folder):
    os.makedirs(folder, exist_ok=True)
    ids = [c['id'] for sid in paper_sets() for c in (js('sets/' + urllib.parse.quote(sid)) or {}).get('cards', [])]
    print(len(ids), 'Karten')

    def one(i):
        p = picture(ids[i])
        if p:
            np.save(os.path.join(folder, f'{i}.npy'), p[2])
            return p[0], p[1], i, raw(p[2])
    with cf.ThreadPoolExecutor(24) as ex:
        got = [x for x in ex.map(one, range(len(ids))) if x]
    C = np.array([x[3] for x in got])
    k, P = learn(C, lambda i: np.load(os.path.join(folder, f'{got[i][2]}.npy')))
    write(out, [(s, n) for s, n, _, _ in got], quant(C @ (P * k[:, None]).T), (k, P))


if __name__ == '__main__':
    if len(sys.argv) != 4 or sys.argv[1] not in ('neu', 'alles'):
        sys.exit(__doc__)
    (new if sys.argv[1] == 'neu' else full)(*sys.argv[2:])
