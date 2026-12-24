#!/usr/bin/env python3
"""TCGPlayer-Produkte und Marktpreise für Promo-Sets holen, für die TCGdex (noch) keine Bilder/Preise hat.

Läuft als GitHub Action (TCGPlayer erlaubt keine Browser-Anfragen von fremden Seiten) und schreibt tcgp.json:
{"updated": ISO-Zeit, "s": {setId: {"117": {"t": Produkt-ID, "u": Marktpreis USD, "v": [weitere Varianten]}}},
 "a": {TCGdex-Karten-ID: {"v": "h" (Holo) oder "n" (Normal), "t": Produkt-ID, "u": Marktpreis USD}}}

"a" sind zweite Versionen einer Kartennummer (Non-Holo aus Themendecks, Cosmos-/Cracked-Ice-Holo aus Blistern und Decks).
TCGPlayer führt sie als eigene Produkte, TCGdex liefert dafür keine Preise. Die Zuordnung steht in alts.json.
"""
import json, os, re, sys, time, urllib.request
from datetime import datetime, timezone

# TCGdex-Set -> TCGPlayer-Set (urlValue)
SETS = {
    'mep': 'me-mega-evolution-promo',
    'svp': 'sv-scarlet-and-violet-promo-cards',
}
URL = 'https://mp-search-api.tcgplayer.com/v1/search/request?q=&isList=false'
# Sonderdrucke, die nicht die normale Promo sind
SPECIAL = re.compile(r'\[Staff\]|Pokemon Center Exclusive|\(Winner\)|Asia Championship|Ace Trainer', re.I)


def search(term, start=0):
    body = {"algorithm": "", "from": start, "size": 50,
            "filters": {"term": term, "range": {}, "match": {}},
            "listingSearch": {"context": {"cart": {}}, "filters": {"term": {}, "range": {}, "exclude": {}}},
            "context": {"cart": {}, "shippingCountry": "US"}, "settings": {"useFuzzySearch": False}, "sort": {}}
    req = urllib.request.Request(URL, data=json.dumps(body).encode(), headers={'Content-Type': 'application/json', 'User-Agent': 'pokemon-binder-data'})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.load(r)['results'][0]


def page(setname, start):
    return search({"productLineName": ["pokemon"], "setName": [setname], "productTypeName": ["Cards"]}, start)


def alts():
    with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'alts.json')) as f:
        known = json.load(f)
    ids, prices = sorted({t for _, t in known.values()}), {}
    for i in range(0, len(ids), 50):
        for x in search({"productId": ids[i:i + 50]})['results']:
            if x.get('marketPrice') is not None:
                prices[int(x['productId'])] = round(float(x['marketPrice']), 2)
        time.sleep(1)
    if not prices:
        sys.exit('keine Preise für zweite Versionen, Datei bleibt unverändert')
    return {k: {'v': v, 't': t, **({'u': prices[t]} if t in prices else {})} for k, (v, t) in known.items()}


def products(setname):
    out, start = [], 0
    while True:
        r = page(setname, start)
        out += r['results']
        start += 50
        if start >= r['totalResults'] or start > 2000:
            return out
        time.sleep(1)


def build(setname):
    by = {}
    for x in products(setname):
        num = re.sub(r'\D', '', str((x.get('customAttributes') or {}).get('number') or ''))
        if not num:
            continue
        by.setdefault(str(int(num)), []).append(x)
    res = {}
    for num, xs in by.items():
        xs.sort(key=lambda x: (bool(SPECIAL.search(x['productName'])), x['productId']))
        base = xs[0]
        e = {'t': int(base['productId'])}
        if base.get('marketPrice') is not None:
            e['u'] = round(float(base['marketPrice']), 2)
        v = [{'t': int(x['productId']), 'n': x['productName'][:80], **({'u': round(float(x['marketPrice']), 2)} if x.get('marketPrice') is not None else {})} for x in xs[1:]]
        if v:
            e['v'] = v
        res[num] = e
    return res


def main(path):
    data = {'updated': datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'), 's': {}}
    for sid, setname in SETS.items():
        data['s'][sid] = build(setname)
        print(sid, len(data['s'][sid]), file=sys.stderr)
    data['a'] = alts()
    print('zweite Versionen', len(data['a']), sum('u' in x for x in data['a'].values()), 'mit Preis', file=sys.stderr)
    if not all(data['s'].values()):
        sys.exit('leeres Ergebnis, Datei bleibt unverändert')
    with open(path, 'w') as f:
        json.dump(data, f, ensure_ascii=False, separators=(',', ':'))


if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else 'tcgp.json')
