# 30th Celebration Binder

Handy-App zum Vervollständigen des Binders für das Pokémon-TCG-Set **30th Celebration** (jede Karte einmal: Hauptset, Secret Rares, Classic Collection und Holo-Energien, 199 Karten auf 23 Seiten im 3×3-Layout).

**App öffnen:** https://benediktcohaupt.github.io/pokemon-binder/

## Funktionen
- Binderseiten mit 3×3 Fächern nach Kartennummer (Hauptset, Secret Rares, Classic Collection, Holo-Energien); die MEP-Promos stehen im eigenen Set „MEP“ wie jedes andere Set
- Häkchen oben rechts: Karte ist im Binder → wird ausgegraut, bleibt sichtbar
- Karte antippen → vergrößert sich, dreht sich um und zeigt Details, Preise, Binderposition und einen Zähler für Duplikate
- Normal/Holo wählbar, wo es unter einer Kartennummer beides gibt (POP-Serien, Non-Holo aus Themendecks, Cosmos-/Cracked-Ice-Holo), jeweils mit eigenem Preis; bei alten Sets gilt der Unlimited-Preis, nicht 1st Edition
- „Preise aktualisieren“: TCGPlayer-Marktpreis und Cardmarket-Trendpreis (über die TCGdex-API), in Euro umgerechnet
- PSA 10: unter jedem Kartenpreis steht klein, was die Karte mit PSA 10 bringt (mittlerer Verkaufspreis von PokeInvest, in Euro umgerechnet; „ca.“ bei nur einzelnen Verkäufen, „–“ ohne bekannten Verkauf). Einmalig in den Optionen unter „PSA-10-Preise“ den kostenlosen Schlüssel von [pokeinvest.io](https://www.pokeinvest.io/data-api/free) eintragen; ein Gerät genügt, die anderen bekommen die Preise über den Abgleich. Jedes Set wird höchstens alle 14 Tage erneuert. Promos lädt die App einzeln (eigene Karten und fehlende ab 5 €, sonst beim Öffnen der Karte), weil PokeInvest alle Promos in einem Riesen-Set führt
- Summen: Wert im Binder, Wert der fehlenden Karten, Wert der Duplikate
- Packs öffnen (Reiter „Packs“): Set wählen, Packung oben aufreißen, Karten durchtippen, am Ende Übersicht mit Preisen. 130 Sets von 1999 bis heute, Karten kommen mit den Ziehraten echter Packungen und in deren Reihenfolge (Knopf „Ziehraten“ zeigt sie samt Herkunft). Rein virtuell, der Binder bleibt unverändert
- Pack-Statistik (Balkensymbol neben der Suche im Reiter „Packs“): geöffnete Packs, Wert der gezogenen Karten, Anzahl je Seltenheit, bestes Pack, Glück gegenüber den Ziehraten, wertvollste Karten, Werte je Set. Jedes Gerät zählt für sich, der Abgleich führt die Zähler zusammen
- Suche (Lupe oben rechts) und Listen „Fehlt“ / „Doppelt“, nach Preis sortiert
- Set-Übersicht: Reiter „In Bindern“ und „Doppelte“ mit allen Karten aus allen Bindern als Liste mit Preisen
- Großansicht: Wischen folgt der Ansicht dahinter, aus einer Liste in Listenreihenfolge (auch über Sets hinweg), aus dem Binder nach Nummer
- Beim ersten Öffnen der App am Tag werden die Preise aller Binder nacheinander erneuert (rund 2 Minuten im Hintergrund)
- Fehlen in einem Set noch Preise (z. B. weil ein anderes Gerät nur die eigenen Karten geladen hat), lädt die App sie beim Öffnen des Sets nach; der Abgleich zwischen Geräten behält vorhandene Preise
- Scannen „Mehrere live“: alle Karten auf den Tisch legen, das Handy darüberhalten; die App erkennt sie am Bild (auch deutsche Karten), zeigt die Preise direkt im Kamerabild und die Summe. Goldener Rahmen = fehlt noch. Nach „Fertig“ kommt eine Liste, in der sich jede Karte ab- und anwählen, die Version und die Anzahl ändern lässt; erst „Hinzufügen“ trägt sie ein. Gibt es ein Motiv in mehreren Sets, liest die App die Kartennummer; klappt das nicht, fragt sie in der Liste nach dem Set
- Scannen aus Fotos: über „Fotos“ ein oder mehrere Bilder aus der Mediathek wählen; die App erkennt selbst, ob eine oder mehrere Karten darauf sind (auch Binderseiten). Die Liste zeigt jedes Foto mit umrandeten Treffern, danach „Hinzufügen“, „Nächstes Bild“ oder „Schließen“. Findet sie auf einem einzelnen Foto kein bekanntes Motiv, liest sie wie bisher die Kartennummer
- Tauschen: eigene Tauschkarten aus beliebigen Sets per Kamera scannen (Texterkennung von Setkürzel und Nummer, Kartensuche über TCGdex) oder von Hand suchen; Tauschvorschläge gegen fehlende 30th-Karten mit Bewertung Fair (±10 %), Gut (±20 %), Okay (±35 %) sowie Kombi-Tausch (2–3 Karten gegen eine)
- Synchronisierung zwischen Handy und PC über das private Repository `pokemon-binder-daten` (Zweig `sync`, Datei `state.json`)

## Auf dem Handy installieren
- **iPhone (Safari):** App öffnen → Teilen → „Zum Home-Bildschirm“
- **Android (Chrome):** App öffnen → Menü ⋮ → „App installieren“ bzw. „Zum Startbildschirm hinzufügen“

## Synchronisierung einrichten (einmal pro Gerät)
1. Token erstellen: https://github.com/settings/personal-access-tokens/new
   - Name: `pokemon-binder-daten`, Ablaufdatum nach Wunsch (z. B. 1 Jahr)
   - Repository access: **Only select repositories** → `pokemon-binder-daten` (privat, nicht das App-Repository)
   - Permissions → Repository permissions → **Contents: Read and write**
   - „Generate token“ und den Token kopieren
2. In der App auf das Regler-Symbol → Benutzername und Repository sind vorausgefüllt → Token einfügen → **Verbinden**

Ohne Token funktioniert die App auch, speichert dann aber nur auf dem jeweiligen Gerät.

## Dateien
- `index.html` – die App
- `cards.json` – Kartenliste und Binderlayout
- `packs.json` – Inhalt und Ziehraten der Packungen je Set, gebaut mit `scripts/packs.py` (dort stehen Quellen und Schreibweise). Neue Sets der laufenden Serie erscheinen von selbst mit Durchschnittsquoten, genaue Werte in `scripts/packs.py` nachtragen und das Skript ausführen
- `live.js` (Ablauf und Anzeige), `live-worker.js` (Hintergrundrechner), `vision.js` (Karten finden und vergleichen), `ocr.js` (Kartennummer lesen) – der Scanner
- `cards.idx` – Bildindex für den Live-Scan: 128 Zahlen je Karte (rund 21.000 Karten, 3 MB), keine Bilder; gebaut mit `scripts/cards_idx.py`
- `vendor/` – Texterkennung: [onnxruntime-web](https://www.npmjs.com/package/onnxruntime-web) 1.20.1 (nur CPU-Fassung) und [@gutenye/ocr-models](https://www.npmjs.com/package/@gutenye/ocr-models) 1.4.2 (PP-OCRv4), beide MIT-Lizenz; wird erst beim ersten Scannen geladen (rund 27 MB) und bleibt dann offline verfügbar
- `sw.js`, `manifest.webmanifest`, `icon-*.png` – Installation als App / Offline-Start
- Zweig `data`: `tcgp.json` – TCGPlayer-Produkt-IDs und Marktpreise der Promo-Sets (MEP, SVP), täglich von der GitHub Action `.github/workflows/tcgp.yml` geholt, weil TCGdex neue Promos oft ohne Bild und Preis führt; dazu Preise zweiter Versionen (Normal/Holo) nach der Zuordnung in `scripts/alts.json`
- Zweig `data`: `cards-new.idx` – Bildindex neu erschienener Karten, wöchentlich von `.github/workflows/cards-idx.yml` ergänzt
- Im privaten Repository `pokemon-binder-daten`, Zweig `sync`: `state.json` (Häkchen, Duplikate und Pack-Statistik), `prices.json` (zuletzt geladene Preise), `psa.json` (PSA-10-Preise)

Quellen: Bilder von TCGPlayer (Ersatz: pokecottage.com), Binderreihenfolge nach pokecottage.com, Preise über api.tcgdex.net, PSA-10-Preise von [PokeInvest](https://www.pokeinvest.io), Wechselkurs über open.er-api.com, Ziehraten aus der [Sammlung im Wiki von TTS-PTCG-Pack-Simulator](https://github.com/Pepper0ni/TTS-PTCG-Pack-Simulator/wiki/Pull-rate-and-card-order-Information) und von TCGplayer. Pokémon und alle Kartenbilder © The Pokémon Company / Nintendo; private, nicht-kommerzielle Sammelhilfe.


## Sicherheit

Wie die App Anfragen begrenzt, Eingaben prüft und ohne Schlüssel im Code auskommt, steht in [SECURITY.md](SECURITY.md).


## Gestaltung

- Der Stilblock „Design 2“ in `index.html` legt das Aussehen fest. Flächen unterscheiden sich durch Helligkeit (`--s1` bis `--s3`) statt durch Rahmen, Gold steht nur für die Hauptaktion, die aktuelle Auswahl und den Fortschritt.
- Der letzte Stilblock („Bewegung, Druckgefühl, Gesten“) regelt alle Bewegungen: nur `transform` und `opacity`, Kommen und Gehen auf demselben Weg, Tastatur ohne Bewegung, alles Drückbare gibt sofort nach. Hover-Effekte gibt es nur mit Maus. „Bewegung reduzieren“ und „Transparenz reduzieren“ werden beachtet.
- Wischen und Ziehen laufen über eine Feder in JS (`glide()`): Die Karte, die Ebene beim Zurückwischen vom linken Rand und der Riss am Pack hängen am Finger, nehmen Schwung mit und lassen sich mitten in der Bewegung greifen. Elemente mit Auslauf werden über `hide()` geschlossen.
- Die App ist für den privaten Gebrauch gedacht und bittet Suchmaschinen per `noindex`, sie nicht aufzunehmen.
- Schrift ist die Systemschrift des Geräts, es werden keine Schriften nachgeladen.
- Oben steht der Name des geöffneten Binders (antippen öffnet die Sets), unten schwebt die Leiste mit dem Scan-Knopf in der Mitte. Inhalte laufen unter der Leiste durch.
- Das Menü eines Binders öffnet sich über ⋯ oder langes Drücken.

## Gestaltung: verschachtelte Ecken

Sitzt ein abgerundetes Element in einem anderen, gilt: innerer Radius = äußerer Radius − Rahmen − Abstand, aber nie weniger als die Hälfte des äußeren Radius. Bei großem Abstand nähert sich der innere Radius wieder seinem eigenen Wert an, ab dem doppelten äußeren Radius ist er unabhängig. Die Werte stehen kommentiert am Ende des ersten Stilblocks in `index.html`.
