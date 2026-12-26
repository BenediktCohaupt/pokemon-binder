# Sicherheitsanforderungen (Auszug aus den Produktanforderungen)

Die Binder-App ist eine statische Web-App (GitHub Pages) ohne eigenen Server. Sie spricht nur fremde, öffentliche Dienste an: TCGdex (Karten, Preise), TCGPlayer-CDN und pokemontcg.io (Bilder), open.er-api.com (Dollarkurs), jsdelivr (Texterkennung) und – optional – die GitHub-API zur Synchronisierung.

## 1. Begrenzung von Anfragen (Rate Limiting)
- Alle ausgehenden API-Aufrufe laufen über einen Begrenzer: TCGdex max. 20/s, GitHub max. 5/s, Wechselkurs max. 2 pro 10 s.
- Antworten 429/503 und das GitHub-Limit (`x-ratelimit-remaining: 0`) werden mit Pause (Retry-After bzw. Reset-Zeit, sonst 0,8 s / 1,6 s / 3,2 s) höchstens dreimal wiederholt.
- „Preise aktualisieren“ ist pro Set höchstens einmal pro Minute möglich, „Jetzt synchronisieren“ höchstens alle 5 s, Änderungen werden 1,5 s gesammelt, bevor sie hochgeladen werden.
- Fehlende Bilder und Set-Logos werden höchstens alle 6 Stunden nachgeladen, nur für die betroffenen Karten.
- Der Live-Scan fragt jede erkannte Karte nur einmal pro Sitzung bei TCGdex ab (gleicher Begrenzer) und lädt den ergänzenden Bildindex von GitHub einmal je App-Start.
- Kamerabilder werden nur auf dem Gerät ausgewertet (Web Worker) und nirgends hochgeladen.
- Es gibt keine eigene API und keinen kostenpflichtigen KI-Dienst, über den Kosten entstehen könnten.

## 2. Eingabeprüfung
- Alle Daten von außen – lokaler Speicher, synchronisierter Stand von GitHub, eingefügte Sicherung – werden vor der Nutzung bereinigt (`cleanS`, `cleanP`): nur bekannte Felder, Schlüssel nach festem Muster, Anzahlen als ganze Zahlen 0–999, Preise 0–1.000.000, Texte gekürzt, Bilder nur von erlaubten Adressen.
- Eingabefelder haben Längenbegrenzungen; Scan-Felder lassen nur erlaubte Zeichen zu; Anzahlen sind auf 1–99 bzw. 0–99 begrenzt (keine negativen Werte).
- GitHub-Zugangsdaten werden beim Eintippen geprüft (Format von Benutzer, Repository und Token).
- Alle Texte aus fremden Quellen werden vor der Anzeige maskiert (`esc`); eine Content-Security-Policy erlaubt Skripte, Bilder und Verbindungen nur zu den oben genannten Diensten, damit selbst bei einem Fehler keine Daten an fremde Server gehen.

## 3. Keine Schlüssel im Code
- Im Quellcode und in der Git-Historie stehen keine API-Schlüssel oder Tokens (geprüft am 17.12.2026).
- Der GitHub-Token wird nur von der Nutzerin bzw. dem Nutzer eingetragen und ausschließlich im lokalen Speicher des Geräts abgelegt; er ist nicht Teil der Sicherung und wird nie hochgeladen.
- Empfohlen: Fine-grained Token nur für ein Repository, nur „Contents: Read and write“, mit Ablaufdatum; Sync-Daten in einem eigenen privaten Repository.

## Prüfliste vor jeder Änderung
- [ ] Neue Anfrage an einen Dienst? → im Begrenzer (`RL`) und in der Content-Security-Policy eintragen.
- [ ] Neues gespeichertes Feld? → in `cleanS`/`cleanP` aufnehmen und begrenzen.
- [ ] Neue Anzeige von fremden Texten? → `esc()` verwenden, Bildadressen über `okImg()`.
- [ ] Kein Schlüssel, Token oder Passwort im Code.
