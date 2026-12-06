# Analysetool – iPhone-Web-App (PWA)

Eigenständige, installierbare Web-App für Fußball- und NFL-Prognosen (Poisson/Dixon-Coles und Elo), ohne Build-Schritt zur Laufzeit.
Stand der Daten: siehe `data/snapshot.json` (`STAND_T`). Ab **1.2.0 vollautomatisch**: Faktoren, Quoten, Ergebnisse, Prognose-Log, Lernen und eSports-Daten kommen aus einer Pipeline (siehe unten); Eingabefelder sind nur noch optionale Überschreibungen. Es wurde **nichts deployt**, **kein Konto angelegt**, nichts gesendet.

## Starten
```bash
npm install                 # nur für Tests (Playwright, esbuild); die App selbst braucht keine Pakete
node tools/serve.mjs 8080   # statischer Server, dann http://localhost:8080
```
Parameter an der Adresse: `?nolive` (kein Live-Abruf), `?nosw` (ohne Service Worker), `?nostore` (IndexedDB abschalten, Fallback testen).

## Aufbau
| Pfad | Inhalt |
|---|---|
| `index.html`, `manifest.webmanifest`, `sw.js`, `icons/` | PWA-Hülle: Manifest (standalone, de), iOS-Metatags, Touch-Icon, Service Worker (Shell cache-first, Snapshot network-first) |
| `css/app.css` | echtes CSS: untere Tab-Leiste, Karten, Wahrscheinlichkeitsbalken, Ampel-Pillen, Dark Mode (System + manuell), Safe-Area-Insets |
| `js/app.js` | UI, Router (`#/heute`, `#/tipps`, `#/analyse/...`, `#/quoten/...`, `#/mehr/...`), Zustand |
| `js/model.js` | Rechenkern (Dixon-Coles-Raster, NFL-Elo, Margen-/Totalverteilung, Marge entfernen, Quotenumrechnung). **Generiert** aus der Canvas-Page mit `node tools/extract_model.mjs` – dieselben Zahlen wie die Page |
| `js/live.js` | Live-Abruf: reine Funktionen (Zeit, CSV, Zusammenführen, Elo, Wetter) plus `runLive()` |
| `js/calc.js` | Rechenkern der Werkzeuge (getestet): Faktor-Wirkungen, Kalibrierung/Lernen, Abgleich, Handicap-/Team-Total-Tabellen, Live-Anpassung, Fit + Backtest + ROI, eSports-Auswertung |
| `js/nflcmp.js` | NFL-Teamvergleich (rein, getestet): Zeilenkatalog, Ränge, Vorteil je Zeile, erwartete Teampunkte, Head-to-Head, HTML |
| `js/auto.js` | Auto-Faktoren (rein, getestet): Form, Ruhetage, Reise, Tabelle/Motivation, H2H, Wetterklassen, FPL-Ausfälle, ESPN-Quoten, QB-Status, nflverse-Teamwerte |
| `pipeline/` | Daten-Pipeline (Python 3 + Node ≥ 22): `run.sh` ruft Abruf → Dixon-Coles-Fit → Snapshot → `auto/run.mjs` (Faktoren, Ergebnisse, Stadionorte, eSports) → `auto/learn.mjs` (Prognose-Log, Lernen, Backtest/CLV) auf |
| `js/tools.js` | Oberfläche und Zustand der Werkzeuge (Analyse › Werkzeuge) und der Zusatzabschnitte im Spieldetail |
| `js/store.js` | Speicher: IndexedDB, Fallback localStorage, Fallback Speicher; Export/Import |
| `data/*.json` | `snapshot.json` (Ratings, Spielplan, Quoten, Elo), `auto.json` (Faktoren/Abdeckung/Quellenstatus), `results.json` (Ergebnisse inkl. Verlängerung), `predlog.json` (Prognose-Log), `learn.json` (Lernstand, Backtest, CLV), `esports_battle.json`, `venues.json` (Stadionorte) |
| `tools/` | `build_snapshot.mjs`, `update_data.sh`, `bump_version.mjs`, `extract_model.mjs`, `make_icons.py`, `serve.mjs` |
| `tests/unit`, `tests/e2e`, `tests/fixtures` | Tests, eingefrorene Daten vom 02.12.2026 (tests/fixtures/data) für reproduzierbare Läufe |
| `screens/` | echte Screenshots (iPhone, 390×844 @3x) |

## Funktionen
- **Heute**: Spiele je Tag als Karten (Wahrscheinlichkeitsbalken 1 / X / 2, Tipp, Ampeln), Tag blättern, Sortierung (Uhrzeit / sicherster Tipp / Value), Filter, Tagesüberblick, Details und Vollanalyse je Karte.
- **Top-Tipps**: Rangliste nach Sicherheit, Value (Edge), Über/Unter oder erwarteten Toren; Filter Zeitraum, Sportart, Wettbewerb, Mindest-Wahrscheinlichkeit, Datenhinweise ausblenden.
- **Analyse**: Spiel (Märkte, Ergebnis-Heatmap, Margenverteilung, Wetter, Verletzungen, eigene Quoten → Modell gegen Markt), freie Paarung Fußball und NFL, Teamstärken.
- **Quoten**: Rechner (Dezimal/Amerikanisch/Bruch, Marge entfernen proportional/Potenz/Shin, Value und Kelly mit Limit), Wett-Tracker (ROI, Trefferquote), Prognose-Log (Brier-Score, Trefferquote).
- **Mehr**: Anleitung, Daten & Live (Quellenstatus, Live-Aktualisierung, CSV-Import, Snapshot-Import, Sicherung/Löschen, Darstellung), Methodik.
- **Werkzeuge (Analyse › Werkzeuge, ab 1.1.0)**:
  - *Einflussfaktoren*: 16 Fußball-Faktoren (je Team, im Spieldetail einklappbar) und NFL-Faktoren (QB-Ausfall, Wind, Temperatur, Dome, EPA, Turnover-Regression, Pace u. a.) mit Standardgewichten; Gewichte unter Werkzeuge › Gewichte einstellbar, alles lokal gespeichert. Die Prognose in Heute, Top-Tipps und Analyse nutzt die Eingaben. NFL-Werte für Ruhe, Dome, Wind, Kälte, Regen, Division wirken als Abweichung vom Automatikwert (keine Doppelzählung).
  - *Eigener Fit*: Dixon-Coles (Maximum Likelihood, Zeitzerfall, Shrinkage) aus eingefügten Ergebnissen/CSV (auch football-data) oder den Snapshot-Daten BL/PL; Walk-forward-Backtest mit Brier, Log-Loss, RPS, Kalibrierungsdiagramm, ROI-Backtest (nur mit Quoten in den Daten), Ensemble-Gewichtung, Ensemble-Prognose je Paarung.
  - *Heatmaps*: Asian Handicap (inkl. Viertellinien), Team-Totals, Correct Score (5×5 bis 11×11), NFL-Spread-Heatmap.
  - *Live-Anpassung*: nach Spielminute und Spielstand (Restspiel-Modell mit Boost für den Rückstand).
  - *eSports-Rechner* (Battle, Valkyrie, Valhalla Cup): Spielliste einfügen, Verteilung, Trefferquote je Linie mit 90 %-Intervall bis 8,5, HT-Linien bis 4,5, Tageszeit, Spielerpaarungen mit Shrinkage, Paarungs-Prognose. Keine Beispieldaten in der App.
  - *Lernschleife*: gespeicherte Prognosen werden beim Live-Abruf mit den geholten Ergebnissen abgeglichen (Fußball über OpenLigaDB/ESPN, NFL über nflverse); daraus werden Schärfe (β) und Marktanteil nachjustiert (ab 20 abgeglichenen Prognosen je Sportart, Walk-forward geprüft), Güteverlauf und Kalibrierung werden angezeigt, JSON-Export/Import.
- **Automatik (1.2.0)**: Auto-Werte je Faktor mit Badge „Auto“/„manuell“, Quellen-/Frische-/Abdeckungstabelle, automatisches Prognose-Log vor Anstoß (App und Pipeline), Ergebnisse inkl. Verlängerung/Elfmeterschießen (1X2 = Remis nach 90 Minuten), Online-Lernen der Faktorgewichte (Poisson-ML mit Ridge-Prior und Hold-out), Paper-Trading (3–15 % Edge, 10 € Standardeinsatz, automatische Abrechnung, ROI und CLV), Backtest/CLV aus football-data-Quoten, eSports „Battle“ automatisch (ESportsBattle-API).
- **Persistenz**: Prognosen, Wetten, eigene Quoten, Einstellungen, letzter Live-Stand in IndexedDB (`navigator.storage.persist()` wird angefragt).
- **Offline**: App-Hülle und letzter Snapshot kommen aus dem Cache; Live-Abruf scheitert sauber („Stand bleibt“).

## Datenquellen: live vs. Workflow
| Quelle | Aus dem Browser (CORS)? | Verwendung |
|---|---|---|
| OpenLigaDB | ja | Spielplan DFB-Pokal, Bundesliga 1–3, live |
| ESPN Scoreboard (Fußball, 24 Wettbewerbe) | ja, aber **inoffiziell** | Spielplan der übrigen Ligen/Pokale/Europa, live |
| nflverse `games.csv` (raw.githubusercontent.com) | ja | NFL-Plan, Linien, Ergebnisse → Elo wird im Browser neu gerechnet (2,2 MB je Abruf) |
| ESPN NFL Scoreboard + Verletzungen | ja, inoffiziell | NFL-Ergebnisse, Spielorte, Verletzungsmeldungen |
| Open-Meteo (Wetter, Geocoding) | ja | NFL-Wetter zum Anstoß |
| football-data.co.uk | **nein** (302, kein CORS-Header) | Ergebnisse und **Quoten**, Grundlage der **Dixon-Coles-Ratings** → nur über Workflow |

Live ersetzt die Spiele der Wettbewerbe, deren Quelle antwortet. Fällt eine Quelle aus, bleiben die Snapshot-Spiele dieses Wettbewerbs. Quoten werden aus dem Snapshot oder aus eigenen/importierten Werten übernommen (nie erfunden). Ein Live-Stand gilt nur, wenn er neuer ist als der Snapshot.

### Automatik: Pipeline und Workflow
| Quelle | Aus dem Browser? | Verwendung | Automatik |
|---|---|---|---|
| football-data.co.uk (CSV, `fixtures.csv`) | nein (kein CORS) | Ergebnisse, Quoten (Eröffnung/Schluss), Historie für Fit und Backtest | Pipeline |
| ESPN Scoreboards (Fußball, 24 Wettbewerbe, NFL) | ja, inoffiziell | Spielplan, Ergebnisse inkl. Verlängerung/Elfmeterschießen, Stadion (Venue), Quoten (DraftKings), NFL-Verletzungen, Depth Chart | Pipeline + live |
| OpenLigaDB | ja | Bundesliga 1–3, DFB-Pokal: Spielplan, Ergebnisse (Verlängerung/Elfmeter) | Pipeline + live |
| Open-Meteo (Wetter, Geocoding) | ja | Stadion-Koordinaten, Wetter zum Anstoß | Pipeline + live (NFL) |
| Fantasy Premier League API | nein (kein CORS) | Ausfälle/Sperren/Torwart, nur Premier League | Pipeline |
| nflverse (`games.csv`, `stats_team_week`) | ja / nein | NFL-Plan, Linien, Ergebnisse, EPA, Tempo, Turnover | Pipeline + live |
| ESportsBattle API (football.esportsbattle.com) | nein (kein CORS) | eSports „Battle“ (8-Minuten-Ligen) | Pipeline |

`bash pipeline/run.sh` baut alles (ca. 6–10 Minuten, braucht Python 3, Node ≥ 22 und `npm ci`): `data/snapshot.json`, `auto.json`, `results.json`, `predlog.json`, `learn.json`, `esports_battle.json`, `venues.json`. `--no-fetch` überspringt den Abruf. Die App holt diese Dateien beim Öffnen (Service Worker: network-first) und fällt offline auf den zuletzt gespeicherten Stand zurück. Überall, wo eine Quelle ausfällt, bleibt der letzte Stand erhalten und die Quelle erscheint als „alt“ oder „Fehler“.

**Workflow** `.github/workflows/pipeline.yml` (aktiv, sobald das Repository auf GitHub liegt): alle 3 Stunden (`17 */3 * * *` UTC) plus vor typischen Anstoßzeiten (`41 11,13,16,18 * * *` UTC), manuell startbar, bei Änderung der App-Dateien. Schritte: Unit-Tests, Pipeline, Datenprüfung (`tools/check_data.mjs`), Stand ins Repository committen (Prognose-Log, Stadion-Cache, eSports-Verlauf bleiben so erhalten), Pages-Artefakt bauen (nur App-Dateien und `data/`), deployen. Schlägt ein Schritt fehl, wird nicht veröffentlicht und die Seite zeigt den letzten guten Stand. GitHub startet geplante Läufe teils verspätet oder lässt sie bei Last aus.

**Exakte Schritte zum Hosten (noch nichts davon ausgeführt):**
1. Auf GitHub ein Repository anlegen (**öffentlich** empfohlen: bei privaten Repositories begrenzt das kostenlose Kontingent die Actions-Minuten auf 2 000 pro Monat, dieser Takt braucht grob 3 000).
2. Im Ordner `analysetool-app`: `git init -b main && git add -A && git commit -m "Analysetool" && git remote add origin <URL> && git push -u origin main`. (`pipeline/data/raw` und `node_modules` sind ausgeschlossen; `data/` und `pipeline/data/*.json` gehören ins Repository.)
3. Im Repository: Settings › Pages › Source = **GitHub Actions**. Settings › Actions › General › Workflow permissions = **Read and write**.
4. Actions › „Pipeline und Pages“ › **Run workflow**. Nach dem ersten grünen Lauf steht die Adresse unter Settings › Pages (`https://<name>.github.io/<repo>/`).
5. Auf dem iPhone in Safari öffnen › Teilen › Zum Home-Bildschirm.
Ohne GitHub: `bash pipeline/run.sh` per Cron auf einem Rechner und `data/`, `index.html`, `js/`, `css/`, `icons/`, `sw.js`, `manifest.webmanifest` auf jeden statischen HTTPS-Host legen.

## Tests
```bash
npm run test:unit   # 58 Tests (node --test)
npm run test:e2e    # 41 Tests, Headless-Chromium im iPhone-14-Profil, schreibt auch screens/*.png
```
Unit: Werkzeuge-Rechenkern (Faktoren, Kalibrierung auf synthetischen Daten mit bekannter Wahrheit, Abgleich, Heatmap-Summen, Live-Anpassung, Fit/Backtest, eSports), Rechenkern (Summen = 100 %, Referenzwerte der Canvas-Page, Elo, Entfernen der Marge, Umrechnung), Live-Pipeline gegen gespeicherte Rohdaten (identisch zur Python-Pipeline: 234 Fußballspiele, NFL-Elo-String), Ausfall einer Quelle, Store-Fallback, Manifest/Icons/iOS-Metatags/Service-Worker-Dateiliste.
E2E: Start, Manifest + Icons, Service Worker + Offline-Start, Navigation, Karten, Ampeln, Filter, Analyse, Prognose-Log und Tracker mit Neustart (IndexedDB), Rechner, Dunkelmodus, Layout ohne Querscrollen, Live mit gemockten Quellen **und mit den echten Quellen**, CSV-/Snapshot-Import, Fallback-Speicher, Tageswechsel, Werkzeuge (Faktoren, Fit/Backtest/ROI, Heatmaps, Live-Anpassung, eSports, Lernschleife mit Export/Import), Screenshots.

## Hosting-Optionen (nichts eingerichtet)
iOS verlangt für „Zum Home-Bildschirm“ mit Service Worker eine **HTTPS-Adresse** (localhost reicht nur am selben Gerät).
1. **GitHub Pages** (+ optional Action für den täglichen Snapshot): kostenlos und einfach; mit kostenlosem Konto in der Regel nur mit öffentlichem Repository (bitte vor Nutzung prüfen).
2. **Cloudflare Pages / Netlify**: statisches Hosting, optional Zugangsschutz; Snapshot-Update per Upload oder Git.
3. **Eigener Rechner/Server** hinter Tailscale (HTTPS über `tailscale serve`) oder eigener Domain: volle Kontrolle, `update_data.sh` per Cron.

Der Nutzer müsste bestätigen: welche Plattform; ob dafür ein Konto/Repository angelegt werden darf (öffentlich oder privat); Domain/Adresse; ob die Pipeline (Python/TS-Skripte) mit ins Repository darf; wer den Snapshot wie oft aktualisiert (täglich automatisch vs. manuell); ob die Daten öffentlich einsehbar sein dürfen.

## Grenzen und Ehrlichkeit
- **Nicht auf einem echten iPhone/Safari getestet.** Geprüft wurde Chromium im iPhone-14-Profil (Viewport, DPR 3, Touch, Mobile-UA). WebKit ließ sich auf dieser Box nicht starten (Systembibliotheken fehlen, kein Root). Installation per „Zum Home-Bildschirm“, Standalone-Statusleiste und Safe-Area müssen auf dem Gerät gesichtet werden.
- Die Tests maskieren den Marker „HeadlessChrome“ in den Client-Hints, weil ESPN diesen Browser sonst mit 403 abweist; ein echtes iPhone sendet ihn nicht. ESPN ist eine **inoffizielle** Schnittstelle und kann sich jederzeit ändern.
- Ratings (Dixon-Coles) und Football-data-Quoten sind nur so aktuell wie der letzte Workflow-Lauf; Live-Abruf liefert Spielplan, Ergebnisse, NFL-Elo, Verletzungen, Wetter.
- **Automatik 1.2.0, ehrlich gelesen**: Ob etwas wirklich automatisch ist, steht je Faktor in der App (Mehr › Daten & Live › Automatik) und unten in der Tabelle. Nicht frei und zuverlässig verfügbar: Startaufstellungen (ESPN füllt `rosters` erst etwa eine Stunde vor Anstoß; geprüft: 2 h vorher leer; OpenLigaDB hat keine), Ausfälle/Sperren außerhalb der Premier League, Schiedsrichter, NFL-Moneyline, Valkyrie/Valhalla Cup (TipManager antwortet mit 403, `robots.txt` sperrt `/api/`; nicht umgangen). The Odds API bräuchte einen kostenlosen Key.
- **Backtest-Ergebnis**: Das reine Modell schlägt Pinnacle-Eröffnungskurse in 14 074 Spielen (2024 bis 2026) nicht (ROI bei 3–15 % Edge ca. −11 %, Closing-Line-Value ca. −1 %). Die App zeigt das offen; Paper-Trading dient der laufenden Kontrolle, nicht als Wettempfehlung.
- iOS kann Website-Daten löschen, wenn die App wochenlang nicht benutzt wird (außerhalb des Home-Bildschirms früher). Darum gibt es Sicherung/Export in Mehr.
- Eigenes `games.csv` (2,2 MB) wird bei jedem Live-Abruf geladen (mobil Datenvolumen).
- Keine Wett- oder Anlageberatung; Modellwahrscheinlichkeiten sind Schätzungen.

## NFL-Modell: Marktschrumpfung (1.2.1)

Auslöser: DET @ ATL zeigte Spread ATL +11,6 (Markt +5,5), Total 44,9 (Markt 54,5) und +23,6 % Edge. Ursachen: (1) Netto-EPA mit Gewicht 30 zählte Teamstärke zusätzlich zum Elo doppelt (−5,7 Pkt. allein), (2) der Total war der konstante Ligaschnitt 45,2 ohne Teamdaten. Backtest `node tools/nfl_backtest.mjs` (nflverse 2019–2026, 2050 Spiele): EPA-Gewicht ≈ 7 ± 2 statt 30; Elo bringt über dem Marktspread nichts (−0,02 ± 0,09), der Teamtotal über dem Markt-Total ebenfalls nicht (−0,09 ± 0,10). Daher: EPA-Gewicht 7, Total aus Teamschnitten (zum Ligaschnitt geschrumpft), Spread zu 20 % und Total zu 10 % Modell (Rest Marktlinie), Warnung bei > 3 Pkt. Spread / > 4 Pkt. Total Abweichung des reinen Modells, Edge-Deckel 10 %. Konstanten: `NFL_BLEND` in `js/calc.js`. Ohne Marktlinie gilt das reine Modell. `js/model.js` hat dafür zwei kleine Handänderungen (Kopfkommentar).

## NFL-Teamvergleich (1.3.0)

In der NFL-Spielansicht (Analyse › Spiel) und bei der freien Paarung (Analyse › NFL) steht der Block **Teamvergleich**: Gast links, Heim rechts, Vorteil grün, Rang „#n von 32“ je Wert. Alles kommt automatisch aus nflverse (`pipeline/nfl_team.py` → `data/auto.json › nflTeam`, alle 3 Stunden), nichts wird eingetragen:

- **Aus `games.csv`**: Bilanz, Punkte/Gegenpunkte/Differenz/Gesamtpunkte (Saison und letzte 5), Heim-/Auswärts-Splits, ATS und Over/Under gegen die Schlusslinien, Form (letzte 5), Bye-Woche, Direktvergleich (letzte 6 Duelle).
- **Aus `stats_team_week`**: Pass-/Lauf-/Gesamt-Yards (Offense und zugelassen), Ballverluste/-gewinne, Turnover-Differenz, Sacks (gemacht/hingenommen), Strafen und Strafyards.
- **Aus `play_by_play`**: EPA/Play, Success Rate, 3rd-Down-Quote, Red-Zone-TD-Quote (je Offense und Defense) und Ballbesitzzeit.
- **Aus dem Modell**: erwartete Teampunkte aus Spread und Total (Modell mit Markt gemischt, Markt-implizit, reines Modell). Ruhetage kommen aus dem Spielplan, QB-Status und Meldungen aus ESPN.
- **Nicht verfügbar**: Pass-Rush-/Pass-Block-Raten (keine freie Quelle), Aufstellungen vor Anstoß. Ohne Pipeline-Daten (offline, nie geladen) zeigt die App nur Elo und Punkteschnitt aus dem Snapshot.
- Der Block ist **nur Anzeige**: Die Modellmathematik (`NFL_BLEND`, Marktschrumpfung, EPA-Gewicht) bleibt unverändert.

## Fußball: Marktgewicht (1.4.0)
Das Modell schlägt die Marktquote nicht: Walk-forward-Backtest über 14.074 Spiele (football-data, Eröffnungsquote): Log-Loss Modell 1,0158, Markt 0,9962; bestes Modellgewicht 0 % (Bootstrap-Intervall 0–0 %), im Hold-out ebenso. Ungemischt liefert das Modell deshalb „Value“ bis +79 % – das ist Modellfehler, kein Vorteil. Darum zeigt die App bei Spielen mit Quote `p = 0,1·Modell + 0,9·Markt` (`FB_BLEND` in `js/calc.js`; Kosten gegenüber reinem Markt 0,0008 Log-Loss) und daneben die Rohwerte. Ohne Quote bleibt das reine Modell. Paper-Wetten laufen weiter auf dem reinen Modell, damit der Tracker das Modell misst. Reproduzierbar: `node pipeline/auto/learn.mjs && node tools/fb_blend_backtest.mjs`. Eine gelernte Kalibrierung mit Marktgewicht (`wm > 0`) ersetzt die feste Mischung.

## Datenfluss, Ausfälle und Saisonwechsel (1.4.0)
- **Workflow** (`.github/workflows/pipeline.yml`): Actions auf Node-24-Versionen angehoben (checkout v7, setup-node v7, setup-python v7, cache v6, configure-pages v6, upload-pages-artifact v5, deploy-pages v5). Fällt die Pipeline oder die Datenprüfung aus, bleibt der letzte gute Datenstand im Repository erhalten (`git checkout -- data pipeline/data`), die App wird trotzdem mit dem alten Stand veröffentlicht, und der Lauf endet rot (GitHub benachrichtigt per E-Mail). Test: Actions › „Run workflow“ › `simulate_failure`.
- **Abruf** (`pipeline/fetch.py`): bis zu 3 Versuche mit Wartezeit bei Zeitüberschreitung/429/5xx; gültige alte Datei bleibt bei Ausfall (Fallback), `work/fetch_log.json` protokolliert jede Quelle.
- **Datenprüfung** (`tools/check_data.mjs`, Test `tests/unit/checkdata.test.mjs`): Mindestmengen, Alter < 6 h, doppelte Spiele/Ergebnisse, Zeitformat (Berlin-Ortszeit), unplausible Ergebnisse, Abdeckung je Wettbewerb im Log.
- **Datenalter in der App**: ab 9 Std. gelbes, ab 24 Std. rotes Banner unter der Statuszeile; „Neue Version verfügbar“ bleibt als Banner mit Knopf „Jetzt neu laden“ stehen (Prüfung auf Updates bei jeder Rückkehr in die App).
- **Zeitzonen**: Anstoßzeiten im Snapshot sind Berlin-Ortszeit (MEZ/MESZ), Umrechnung nur über `Europe/Berlin`; Workflow-Cron läuft in UTC (Hinweis im Workflow).
- **Saisonwechsel**: Saisonkürzel (`2526`/`2627`, `2025`/`2026`) stehen in `pipeline/fetch.py`, `fb_build.py`, `fit.ts`, `off.ts`, `embed.py`, `espn_results.py`, `results_index.py` und `auto/run.mjs`. Zum Sommer 2027 müssen sie auf `2627`/`2728` bzw. `2026`/`2027` verschoben werden; `check_data` warnt ab 15.06.2027 per Workflow-Warnung. Das ist nicht automatisiert (offen).

## Weitere Modellprüfungen (1.4.0, unverändert belassen)
Reproduzierbar mit `node tools/nfl_cover_check.mjs` und `node tools/esports_backtest.mjs`:
- **NFL Underdog-Cover**: Das Modell sieht den Heim-Underdog bei m = Linie mit 51,9 % (Ist 49,6 % in 2006–18, 49,8 % in 2019+; Unsicherheit ±3 pp). Eine Verschiebung Richtung Favorit verschlechtert den Cover-Log-Loss in Training und Test (z. B. Test 0,69287 → 0,69296 bei 0,1 Pkt.). Die Abweichung ist nicht signifikant, daher keine Änderung.
- **Schlüsselzahlen**: Neu angepasste Gewichte (3: 3,2; 7: 2,2) verbessern den Margen-Log-Loss im Test nur um 0,009 nats, verschlechtern aber den Cover-Log-Loss (0,69287 → 0,69350). Keine Änderung.
- **NFL-Heimvorteil**: Elo-RMSE (2013+) minimal bei 1,5–1,9 (13,195); 1,9 bleibt.
- **eSports (Battle)**: Walk-forward über 1.016 Spiele (4 Linien): Das Modell schlägt die Basisrate der Liga beim Brier-Wert bei Linie 5,5/6,5/7,5 (z. B. 7,5: 0,2005 gegen 0,2051), bei 8,5 gleichauf; die mittlere Vorhersage liegt bei 5,5 um 3,7 pp unter dem Ist-Wert. Valkyrie/Valhalla werden nicht automatisch geholt (keine freie Quelle) und bleiben manuell.

## 1.5.0: Heimvorteil je Liga, Marktkonsistenz, NFL-Kontext
Alle Zahlen reproduzierbar mit den Skripten in `tools/`.
- **Fußball-Heimvorteil je Liga (unverändert)** – `node tools/fb_hfa_backtest.mjs`: Walk-forward-Schätzung des Heimvorteils je Liga mit Schrumpfung zum Gesamtwert. Bestes K = 1000: Log-Loss 1,01562 gegen 1,01581 frei geschätzt (Gewinn 0,185 ‰, Bootstrap-Intervall −0,227 bis +0,559 ‰, enthält 0). Ein gemeinsamer Wert für alle Ligen: 1,01580. Kein belegter Gewinn, deshalb bleibt das Modell, wie es ist (`fitDC` kennt den Parameter `hfFix` für spätere Tests).
- **Marktkonsistenz (neu)** – `rescaleGrid` in `js/model.js` gewichtet die Ergebnismatrix auf das (gemischte) 1X2 um. Über/Unter, Beide treffen, Handicap und Correct Score kommen so aus **einer** Verteilung, die zum angezeigten 1X2 passt (Tests: `tests/unit/markets.test.mjs`: Summen 1, Marginale = 1X2, Handicap und Scores konsistent). Backtest `node tools/fb_consistency_backtest.mjs`: Über-2,5-Log-Loss 0,6871 → 0,6853; Beide treffen 0,6900 → 0,6902 (gleichauf); 1X2 0,9969 (rein Modell 1,0158, Markt 0,9962).
- **NFL-Wind (neu, belegt)** – `node tools/nfl_context_check.mjs`: Koeffizient auf das Total −0,271 / −0,237 / −0,230 je mph über 8 mph in drei Zeiträumen. Angewendet nach der Marktmischung mit −0,25 je mph über 8 (`NFL_WIND`); Über/Unter-Log-Loss im Test 0,69319 → 0,69094. Kälte (0,034 ± 0,055 je °F nach Wind) und Niederschlag (keine Daten im Backtest) sind nur ein Hinweis, keine Rechnung.
- **NFL-Ersatz-QB (neu, belegt)** – Heim-Ersatz-QB −2,5 ± 0,95 Punkte, Auswärts +2,17 ± 0,95, gleiches Vorzeichen in allen Zeiträumen. Die Spreadverschiebung beträgt 2 Punkte, gewichtet mit der Wahrscheinlichkeit des QB-Status (`NFL_QB`); Cover-Log-Loss bei Ersatz-QB-Spielen im Test 0,69607 → 0,68926. Die Wirkung aufs Total (−1,06) ist nicht signifikant, deshalb keine Änderung am Total. Die alten, unbelegten Faktoren (−4,5 Spread / −2 Total vor der Mischung) sind aus der Rechnung entfernt.
- **NFL-Playoffs und neutrale Plätze (nur Beschriftung)**: Heimteams in K.-o.-Spielen gewinnen 64,0 %; Ist minus Elo +1,64 ± 1,69, Ist minus Linie +0,42 ± 1,68, also kein belegter Zusatzvorteil. Neutrale Plätze (n = 94): etwa −2,1 ± 2,8, nicht signifikant. Die App kennzeichnet K.-o.-Runde (WC/DIV/CON/SB) und neutralen Platz (zehnte Spalte der NFL-Zeile: Spieltyp, `*` = neutral); ein Unentschieden ist bereits ausgeschlossen (`pwin = pw/(pw+pl)`).
- **Fehler behoben**: In der App bekam `post()` die Rohwerte des NFL-Hooks nie, weil `hooks()` je Aufruf eine neue Instanz baute. Folge: „reines Modell“ fehlte, Abweichungs-Warnlabel und Edge-Deckel (10 %) wirkten dort nicht. Jetzt eine Instanz je Durchlauf; Regressionstest im E2E.

## Tippexperte (1.6.0)
Eigener Tab **Experte** mit vier Bereichen. Rechenkern `js/expert.js` (rein, getestet in `tests/unit/expert.test.mjs`), Oberfläche `js/expertui.js`, Belege `node tools/expert_backtest.mjs` (≈ 8 Min., schreibt `data/expert_bt.json`).
- **Eine Verteilung je Spiel**: Fußball = Ergebnismatrix, auf das marktgemischte 1X2 umgewichtet (`FB_BLEND`); NFL = Margin (Schlüsselzahlen) × Total aus der marktgemischten Linie (`NFL_BLEND`, inkl. Wind und QB). Daraus kommen alle Märkte (Sieger/1X2, Doppelte Chance, Handicap inkl. Alternativlinien, Über/Unter, Teamtotals, Beide treffen) und auch Same-Game-Kombis – widerspruchsfrei und mit echter Korrelation.
- **Je Tipp**: Chance, Spanne (reines Modell bis Markt ± 2 pp), Fair-Quote, „lohnt ab“ (1 / untere Spanne), Buchmacherquote, wo vorhanden (Fußball 1X2; NFL nur die Linie, Preis als Standardquote 1,91 angenommen und so gekennzeichnet), Warnungen (Modellabweichung, QB-Status, Wind/Kälte, dünne Daten, keine Quote), Begründung (Puffer zur fairen Linie, Offense-/Defense-Ränge aus dem NFL-Teamvergleich bzw. Angriffs-/Abwehrränge im Fußball, Form, Ausfälle, Wind) und Einstufung **solide** (untere Spanne ≥ 70 %, keine Warnung) / **riskant** / **Finger weg** (untere Spanne < 50 % oder harte Warnung, z. B. Stamm-QB fällt wahrscheinlich aus).
- **Sichere Tipps**: je Spiel das Bein mit der höchsten unteren Spanne, Mindestquote je Bein wählbar (1,10–1,50). Ist kein Bein gut genug: „Heute kein guter Tipp“.
- **Value**: nur, wenn eine Edge-Regel im Training UND Test Gewinn bringt. Backtest (echte Quoten): Fußball Edge ≥ 3 % ROI −9,2 % (Training, n 3.845) / −10,3 % (Test, n 2.285); NFL −2,4 % / −5,3 % (Schlusskurse). Deshalb `EXPERT.minEdge = null` → „Aktuell kein belegbarer Value“ plus Beobachtungsliste (ausdrücklich unbelegt).
- **Belege für Spanne und „solide“** (Walk-forward, gleiche Logik): Kalibrierfehler (p ≥ 50 %) Fußball 0,2 pp (reines Modell 0,3), NFL 0,5 pp (reines Modell 3,5). „Solide“ sichere Tipps im Testzeitraum mit der Standard-Mindestquote 1,20: Fußball 80,1 % getroffen bei 81,0 % vorhergesagt (n 5.625), NFL 78,2 % bei 79,8 % (n 866); mit Mindestquote 1,075: Fußball 91,1 % bei 91,2 % – die NFL ist knapp 2 pp zu optimistisch, das deckt der Zuschlag von 2 pp in der Spanne ab. „Sicher“ heißt nicht profitabel: Die Marge frisst den Vorteil.
- **Schein-Assistent**: Vorschläge 2er–5er aus soliden Beinen (je Spiel ein Bein) und ein Same-Game-Builder (verschiedene Märkte eines Spiels, gemeinsam gerechnet, Korrelationsfaktor angezeigt). Eigener Schein: Spiel, Markt, Tipp, Linie und Buchmacherquote eintragen, optional Gesamtquote (Bet-Builder). Bewertung: Trefferchance mit Spanne, faire Quote, geschätzte Marge, Erwartungswert, schwächstes Bein (und Chance ohne es), Einsatz nach ¼ Kelly mit der unteren Spanne, harte Obergrenze 1 % des Budgets; ohne Vorteil 0 €. Der Schein bleibt auf dem Gerät gespeichert.
- **Zeugnis**: Die Pipeline (`pipeline/auto/learn.mjs`) protokolliert vor jedem Anstoß den sicheren Tipp je Spiel (Feld `ex` im Prognose-Log, eingefroren ab Anstoß) und rechnet nach dem Spiel ab (Verlängerung im Fußball: nur 1X2/Doppelte Chance). Angezeigt: Treffer gegen erwartet, Brier, Log-Loss, ROI der Papierwetten mit Quote, „Tages-3er“ (die drei sichersten soliden Tipps je Tag); dazu das Backtest-Zeugnis.
- **Bewusst nicht**: keine echten Wetten, keine Buchmacher-Anbindung zum Wetten; Quoten nur zum Vergleich aus öffentlichen Feeds (siehe 1.7.3), wo kein Feed einen Markt liefert, nur Fair-Quoten; eSports nicht automatisch (die Quelle liefert nur gespielte Partien, keine Ansetzungen; 8-Minuten-Spiele sind zwischen zwei Pipeline-Läufen vorbei) – eSports bleibt unter Analyse › Werkzeuge; keine Kombi-Wetten im Protokoll (der „Tages-3er“ wird aus den protokollierten Einzeltipps gebildet).

## Datumsauswahl (1.6.1)
In **Top-Tipps** und im **Tippexperten** (Sicher, Value, Schein-Vorschläge) ersetzt eine Tagesauswahl den alten Zeitraum „Heute / 3 Tage / Alle“: Chips *Heute*, *Morgen*, die nächsten Spieltage als Wochentag+Datum (z. B. „Sa 05.12.“) und *Alle*, dazu ein Datumsfeld für einen beliebigen Tag. Die kleine Zahl im Chip ist die Anzahl der Tipps bzw. Spiele an diesem Tag (nach dem Sportfilter). Standard beim Öffnen ist immer *Heute*; hat der heutige Tag keine Spiele, springt die Ansicht zum nächsten Spieltag und sagt das in einem kurzen Hinweis. Das Datum ist der Berliner Kalendertag der Anstoßzeit (MEZ/MESZ); ein NFL-Spiel nach Mitternacht (z. B. 02:15) steht am neuen Tag, die Uhrzeit bleibt sichtbar. Die Auswahl gilt in Top-Tipps und Experte gemeinsam, bleibt aber nicht über einen App-Neustart gespeichert. Der Schein-Assistent mischt keine Beine verschiedener Tage.

## 1.7.0: Fußball-Teamvergleich, Experte je Spiel, Zusatzmärkte, Favoriten

**Fußball-Teamvergleich** (Analyse › Spiel bei Fußballspielen, Block „Teamvergleich“): Heim links, Gast rechts, je Kennzahl der Rang in der eigenen Liga („#n von N“, 1 = beste) und grün markierter Vorteil. Inhalt: Tabelle (Punkte, Platz), Punkte pro Spiel (Saison, letzte 5), Bilanz, Form, Tordifferenz, Elo (Ligaspiele seit 2023/24), Modellstärke; Tore/Gegentore (Saison, letzte 5, Heim/Auswärts), Zu-null- und Ohne-Tor-Quote, Über-2,5- und Beide-treffen-Quote; xG/xG gegen (Saison, letzte 5), Tore minus xG, Schüsse, Schüsse aufs Tor, zugelassen, Chancenverwertung; Ecken, Gelbe/Rote, Fouls; Halbzeit (Führung zur Pause, Pausenführung → Sieg, Rückstand → Punkte, Tore 1. Halbzeit, Anteil Tore nach der Pause); Kontext (Ruhetage, Tabellensituation, Wetter, Ausfälle); erwartete Tore (gemischt, Markt, reines Modell); Direktvergleich (seit 2023/24). Quelle: `pipeline/fb_team.py` → `data/fb_team.json` (football-data.co.uk für 16 Ligen mit allen Detailwerten, OpenLigaDB für Bundesliga/2. Liga/3. Liga; Bundesliga-Detailwerte über football-data D1 per Ergebnisabgleich). **Nicht verfügbar** (in der App benannt): Ballbesitz, Passquoten, Großchancen, Zweikampfwerte (keine freie Quelle); xG/Schüsse/Ecken/Karten für 2. Bundesliga und 3. Liga (football-data hat dafür keine aktuelle Saison); Ausfälle außer Premier League (FPL).

**Experte › Je Spiel**: je Spiel alle bewerteten Märkte als aufklappbare Liste, von gut nach schlecht (grün „solide“, gelb „riskant“, rot „Finger weg“), je Bein Chance, Fair-Quote, „lohnt ab“, EV (nur mit Buchmacherquote) und kurze Begründung; Sortierung innerhalb der Ampel nach Sicherheit, Quote oder Erwartungswert. Schwellen-Beleg (`tools/expert_backtest.mjs`, alle Märkte, Testzeitraum): Fußball grün 85,6 % getroffen bei 85,7 % vorhergesagt (n 61.736), gelb 63,7/63,7 %, rot 25,9/25,8 %; NFL grün 78,2/78,2 % (n 6.022). Die Ampel misst Trefferhäufigkeit, keinen Gewinn.

**Zusatzmärkte (nur Fair-Quote, nicht kombinierbar)**: Ecken und Gelbe Karten über/unter aus den Saisonwerten beider Teams (zum Ligaschnitt geschrumpft, k = 40 Spiele; Negativ-Binomial r = 35), Halbzeit-1X2 und Halbzeit-Tore aus 44,5 % der marktgemischten Torerwartung. Belege: `tools/extra_markets_backtest.mjs` (18.359 Spiele, Test 7.354): Kalibrierfehler Ecken 1,3 pp, Gelbe 0,6 pp, Log-Loss jeweils besser als der Ligaschnitt; Halbzeit (`expert_backtest.mjs`): Kalibrierfehler 1,0 pp, Log-Loss 0,6137 gegen 0,6273. Kein Schiedsrichter-Effekt, keine Buchmacherquoten.

**Weitere Ergänzungen**: „Warum“ nutzt jetzt auch Tabelle, xG-Differenz und Saisonquoten; **Teamsuche und Favoriten** (Heute › „Teams und Favoriten“, Stern auch in Analyse › Spiel; nur auf dem Gerät gespeichert); **Linien stark bewegt** (Heute; Vergleich mit dem ersten Pipeline-Stand: Fußball ab 5 Prozentpunkten im 1X2, NFL-Spread ab 1,5 oder über 3/7, Total ab 2; kein Push); **Schein teilen** als Text (Teilen-Menü oder Zwischenablage) oder Bild (PNG).

## 1.7.1: Wetten in der Detailanalyse

Unter Analyse › Spiel (Fußball und NFL) steht direkt unter den Kernzahlen der Block **Wetten**: dieselbe bewertete Marktliste wie im Experten unter „Je Spiel“, von gut nach schlecht mit Ampel (grün solide, gelb riskant, rot Finger weg), Chance, Fair-Quote, „lohnt ab“, kurzer Begründung und Buchmacherquote/EV wo vorhanden. Der Block ist aufgeklappt, die grünen Beine stehen oben, „Alle Märkte zeigen“ klappt den Rest auf, „+ Schein“ übernimmt ein Bein in den Schein-Assistenten. Sortierung (Sicherheit, Quote, Erwartungswert) ist dieselbe Einstellung wie im Experten. Die Ampel misst Trefferhäufigkeit, kein Gewinnversprechen. Freie Paarungen (Analyse › Fußball/NFL ohne Spielplan) haben diesen Block nicht, weil sie nicht in der Experten-Suche liegen. Gemeinsame Darstellung in `js/expertui.js` (`gameBets` / `gameBetsList`), keine zweite Bewertungslogik.


## 1.7.2: Weitere Buchmacherquelle (Bovada)

Zusätzliche, kostenlose Quotenquelle ohne Login und ohne API-Key: die öffentlichen Coupon-JSON-Endpunkte von Bovada (Länder-Feeds für die Kernligen plus NFL, `marketFilterId=def`, niedriger Abruf, etwa 12+1 Anfragen je Pipeline-Lauf). Fußball: 1X2, Über/Unter und Handicap (Goal Spread). NFL: Moneyline, Point Spread und Total (nicht mehr nur die nflverse-Linie mit angenommener Quote 1,91). Zusätzlich werden football-data-Quoten der 1. und 2. Bundesliga (Div D1/D2) per Namensabgleich den Modellspielen zugeordnet.

Liegen mehrere Quellen vor (football-data.co.uk, ESPN/DraftKings, Bovada), nutzt das Modell den **Median** der Dezimalquoten je Ausgang (De-Vig und FB_BLEND unverändert). Die App zeigt je Spiel die Quelle, die Einzelquoten und die **beste Quote** (höchster Dezimalpreis). Eine ausfallende Quelle bricht die Pipeline nicht. BTTS und Spieler-Props sind in diesem öffentlichen Filter nicht enthalten. The Odds API, football-data.org und API-Football wären Alternativen mit API-Key (hier nicht angemeldet).

## 1.7.3: Unibet/Kambi, Zusatzmärkte und Buchmacherquote bei jedem Tipp

**Quellen** (kostenlos, ohne Login, ohne Anmeldung, ohne persönliche Daten, niedriges Abrufvolumen): zusätzlich zu football-data, ESPN/DraftKings und Bovada jetzt **Unibet über die öffentliche Kambi-Angebots-API** (`pipeline/odds_kambi.py`: je Liga eine Listenabfrage, Detailabrufe nur für Spiele der nächsten 96 Stunden, höchstens 110 je Lauf, Pausen dazwischen). Sie liefert 1X2 und Zusatzmärkte: Beide treffen, Doppelte Chance, Über/Unter, Teamtotal, Handicap, **Ecken** und **Karten**; NFL Moneyline, Spread und Total mit Alternativlinien. Zuordnung über die Spielplan-Namen der jeweiligen Liga (±1 Tag). Fällt eine Quelle aus, bleibt der alte Stand und die Pipeline läuft weiter (Exit immer 0).

**Geprüft und nicht nutzbar** (von GitHub Actions aus getestet, Lauf 47538408506): Tipico (Seite 200, aber Bot-Zwischenseite, kein öffentliches JSON), bwin (Akamai 403), Interwetten, bet365, sportwetten.de (Cloudflare 403), Bet-at-home (TLS-Fehler), Betano (öffentliches Liga-JSON nur von der Box erreichbar, von Actions 403 → nicht eingebaut). SG Casino: Domain-Auflösung auf der Box gesperrt (Sinkhole), Betreiber Curaçao-Lizenz, Plattform nicht bestätigt; die Sperre wird nicht umgangen. Mit API-Key möglich (nicht angemeldet): The Odds API, football-data.org, API-Football.

**Daten**: je Spiel `odds.m` = Markt-ID → `[Median, Bestpreis, Anbieter des Bestpreises, Anzahl Anbieter]` (gleiche IDs wie der Tippexperte: `1x2`, `dc`, `btts`, `ou`, `ah`, `tt`, `co`, `yc`, NFL `ml`/`ah`/`ou`). Nur .5-Linien im Fußball (Push/Viertellinien sind nicht abgebildet), Bovada-Splitlinien (`handicap2`) werden zur echten Linie gemittelt (2,5/3,0 → 2,75, dann nicht verwendet). Die Modellquote bleibt der Median der 1X2-Quoten, De-Vig und FB_BLEND unverändert; die Zusatzpreise ändern die Wahrscheinlichkeiten nicht, sie dienen dem Preisvergleich und der Edge-Anzeige.

**Oberfläche**: bei **jedem** Tipp steht die Buchmacherquote kompakt neben der Fair-Quote: „Buchmacher 1,85 (Tipico)“ = **bester Preis mit Anbieter**; grün „✓ ≥ lohnt ab“, wenn der Preis die Schwelle „lohnt ab“ erreicht, sonst gedämpft „unter lohnt ab“; ohne Quelle „– keine Quote“; nur angenommene NFL-Standardquote „≈ 1,91 angenommen“. Zu sehen in Experte › Tipps/Value, Experte › Je Spiel, Analyse › Spiel › Wetten, Top-Tipps/Heute-Karten (Spitzentipp), Schein (je Bein) und im geteilten Scheintext („Buchmacher-Quote 1,90 (Unibet)“). Analyse › Spiel zeigt zusätzlich die Tabelle „Buchmacherpreise aller Märkte“. Ecken und Karten bekommen jetzt Preise und eine Edge; **Karten sind eine Näherung** (Unibet zählt Gelb = 1, Rot = 2, das Modell zählt nur Gelbe), deshalb mit „≈“ und Hinweis. Ecken laufen über die reguläre Spielzeit.

Ehrlich: Das ist kein Wettangebot und keine Gewinn-Aussage; der Backtest zeigt weiterhin keinen belegten Vorteil gegenüber dem Markt.

## 1.7.4: Einzelne Tipps im Zeugnis

Unter Experte › Zeugnis › „Zeugnis: echte Tipps“ steht jetzt die Liste der abgerechneten Papierwetten aus `data/predlog.json` (Feld `ex.tips`, abgerechnet sobald das Ergebnis `hg`/`ag` da ist). Je Tipp: Anstoß (Europe/Berlin), Spiel, Markt, Ampel (solide/riskant/Value), Chance, Buchmacherquote mit Anbieter (oder „≈ 1,91 angenommen“ bzw. „– keine Quote“), Endergebnis, ✓/✗ und Gewinn oder Verlust in Einheiten (1 Einsatz, nur wenn eine Quote vorliegt).

Filter: Sportart, Ampel, Zeitraum (heute / 7 Tage / alle), Treffer oder Fehlschlag; neueste zuerst. Die Kennzahlen der gefilterten Liste (n, Treffer, erwartet, ROI) nutzen dieselben Formeln wie die Tabelle darüber. Offene Tipps stehen in einem eigenen Klappbereich; Pushes und Fußball-Märkte nach Verlängerung (außer 1X2 und Doppelte Chance, die nach 90 Minuten als Remis abgerechnet werden) erscheinen unter „Nicht in der Auswertung“ und zählen nicht in der Tabelle.

## 1.7.5: Höhere Quoten (Mittel, Hoch, Lotto)

Der Experte nimmt neben den sicheren Mini-Quoten (Fair-Quote typisch 1,20–1,30) jetzt auch höhere Quoten auf, in drei Bändern: **Mittel** (Buchmacherquote 1,50–2,20), **Hoch** (2,20–4,00) und **Lotto** (ab 4,00). Je Spiel und Band wird das Bein mit dem höchsten Edge (Modellchance × echte Buchmacherquote) gewählt; angenommene Standardquoten, harte Warnungen und Zusatzmärkte (Ecken/Karten/Halbzeit) zählen nicht. Die Ampel in diesen Bändern ist **relativ zum Markt**, nicht zur 80-%-Schwelle der sicheren Tipps: grün „im Markt“ = Modellchance mindestens so hoch wie die demarginierte Marktchance und keine Warnung. Höhere Quoten schwanken stark – das steht klar dabei. Filter/Tabs in Experte › Tipps, Experte › Je Spiel und Analyse › Spiel › Wetten.

Die Pipeline protokolliert diese Band-Tipps ab sofort mit (`ex.tips`, Feld `m` = mid/high/lotto, Quote und Quelle zum Log-Zeitpunkt) und rechnet sie wie die anderen ab. Im Zeugnis gibt es je Band n, Treffer, erwartet und ROI (nur mit echter Quote), plus einen Filter in der Einzelliste. Der Backtest (`tools/expert_backtest.mjs`) bewertet die Bänder an historischen Schlusskursen (Fußball: football-data 1X2 und Über/Unter 2,5; NFL: Moneyline/Spread/Total).

## 1.8.0: Tempo und Tagesscheine

**Tempo** (Messung mit `node tools/bench_speed.mjs`, Chromium im iPhone-13-Profil, CPU 4× gedrosselt, 1,6 Mbit/s, 150 ms Latenz, lokaler Server mit gzip und 10 Minuten Cache wie GitHub Pages):

| Messwert | vorher | nachher |
| --- | --- | --- |
| Erststart bis zur ersten Ansicht | 5,7 s | 2,3 s |
| Neustart (zweiter Besuch) bis zur ersten Ansicht | 2,3 s | 0,8–0,9 s |
| Erster Aufruf von Top-Tipps (Bewertung aller Spiele) | 17,0 s | 0,9 s (ca. 0,06 s, wenn die Vorberechnung fertig ist) |
| Experte › Sicher / Value / Schein, Bandwechsel | 3,4–3,6 s | 0,4–0,5 s |

Ursachen und Maßnahmen: (1) `settle` zerlegte die Markt-ID bei jedem Aufruf (Millionen Mal je Bewertung) und `probAll` lief über alle Zellen: Märkte werden jetzt einmal vorkompiliert und über zusammengefasste Tordifferenz/-summe gerechnet (Ergebnis identisch bis 2·10⁻¹⁵). (2) `Intl.DateTimeFormat` wurde bei jedem `gameDay`-Aufruf neu erzeugt: Formatter zwischengespeichert, Berliner Tag je Zeitstempel gemerkt. (3) Start: Der gespeicherte Stand (IndexedDB) wird sofort angezeigt, die frischen Daten laufen parallel und werden nur bei Änderung (ETag) übernommen (stale-while-revalidate); Lernschritt und Schreibzugriffe entfallen, wenn sich nichts geändert hat. `index.html` startet die Datenabrufe schon vor den Skripten und lädt die Module vor (`modulepreload`); Erststart wartet nur auf Snapshot und Auto-Daten, der Rest kommt im Hintergrund. (4) Die Bewertung aller Spiele wird nach dem Start in kleinen Häppchen im Leerlauf vorgerechnet.

**Tagesscheine** (Experte › Tagesscheine): je Tag vier Scheine aus allen bewerteten Spielen (Fußball und NFL) mit Gesamtquote 2,0–2,2, ≈ 4 (3,6–4,5), 5–8 und ≈ 10 (9–12). Je Spiel höchstens ein Bein, nur echte Buchmacherquoten (Bestpreis mit Anbieter), keine Ecken/Karten/Halbzeit, keine harten Warnungen, nur Märkte ohne Einsatz-zurück-Fall (keine ganzen und Viertellinien), nur mit Marktvergleich und höchstens 10 Prozentpunkte Modell über Markt. Auswahl: dynamische Programmierung über alle Spiele, maximiert die Trefferchance (Summe der Log-Chancen) bei Gesamtquote im Band, mindestens 2 und höchstens 3/4/6/8 Beine; Chance je Bein bei der Auswahl = Markt + ½ (Modell − Markt). Gibt es keine passende Kombination, steht das klar da. Angezeigt: Beine mit Anstoß, Markt, Modell- und Marktchance, Quote und Anbieter, Gesamtquote, Modell- und Marktchance des Scheins, Ampel (grün nur bei Modell ≥ Markt ohne Warnung), „+ Schein“ in den bestehenden Schein, Tageswahl.

Pipeline: `pipeline/auto/learn.mjs` baut bei jedem Lauf die Scheine für heute und die nächsten zwei Tage und schreibt `data/slips.json` (je Tag und Band ein Schein, bis zum Anstoß des ersten Spiels fortgeschrieben, danach eingefroren, 120 Tage). Abrechnung in der App aus dem Prognose-Log: ein verlorenes Bein = verloren, ein Bein mit Einsatz zurück zählt als Quote 1,0, alle Beine zurück = ungültig, ROI bei 1 Einheit je Schein zur echten Gesamtquote. Zeugnis › „Zeugnis: Tagesscheine“ zeigt je Band n, Treffer, Modell, Markt, ROI und die einzelnen Scheine.

Backtest der Methode (`tools/expert_backtest.mjs`, Walk-forward, Eröffnungskurse, nur Märkte mit historischer Quote: Fußball 1X2 und Über/Unter 2,5, NFL Sieger/Spread/Total), 556 Fußball- und 219 NFL-Spieltage, ROI bei 1 Einheit je Schein: Fußball Quote 2: −11,4 %, ≈ 4: −9,8 %, 5–8: +1,7 %, ≈ 10: −10,1 % (Konfidenzintervalle enthalten jeweils 0 außer bei Quote 2); NFL −6,2 %, +11,5 %, +12,0 %, −4,4 % (n 163–211, Intervalle ±20–35 Punkte, nicht belastbar). Die Modell-Chance der Scheine lag im Fußball 2–5 Punkte über der Trefferquote, die Trefferquote entspricht etwa der Marktchance: ein Vorteil gegenüber dem Markt ist nicht belegt, die Buchmachermarge frisst im Schnitt rund 10 %.

## 1.9.0: NFL-Scheine und genauere Analysen

**Auswahl bei den Tagesscheinen** (Experte › Tagesscheine): Alle (Fußball und NFL je Tag, wie 1.8) · Fußball (nur Fußball je Tag) · NFL (nur NFL, Zeitraum die laufende NFL-Woche bis einschließlich Montagsspiel; Anstoßzeiten sind deutsche Zeit, daher Woche Mi–Di). Gleiche Regeln: ein Bein je Spiel, nur echte Quoten, halbes Modellvertrauen, „kein Schein“ mit Begründung, wenn ein Band nicht erreichbar ist. Die Pipeline protokolliert alle drei Auswahlen getrennt (`data/slips.json`, IDs `Tag|Band`, `fb|Tag|Band`, `nfl|Wochenbeginn|Band`); das Zeugnis zeigt Abrechnung und Backtest je Auswahl.

Backtest NFL-Wochenscheine (`tools/expert_backtest.mjs`, nflverse 2019–2026, Schlusskurse, 157 Wochen, je Woche ein Schein je Band, Feinabstimmung walk-forward): Quote 2,0–2,2: ROI −13,7 % (n 151), ≈ 4: +13,9 % (n 157, CI −9…+37 %), 5–8: +14,6 % (n 157, CI −13…+44 %), ≈ 10: +2,2 % (n 151, CI −40…+38 %). Alle Intervalle schließen 0 ein; die reine Marktauswahl (Kontrolle ohne Modell) zeigt ähnliche Werte – kein belegter Vorteil.

**Genauigkeit** (`tools/accuracy.mjs`, Walk-forward: Fit nur auf früheren Spielen, Neufit alle 28 Tage, Test = letzte 40 % der Tage; Fußball 6.002 Testspiele aus 14.101, NFL 824 aus 2.140). Ergebnis der Diagnose: Gegen die Marktquoten bringt das Modell im Mittel keine zusätzliche Information; die Marktquoten sind aber leicht zu flach (Favoriten und Remis etwas unterschätzt), und das Über/Unter-Modell lag deutlich hinter der Über/Unter-Quote.

| Prüfung (Test, Log-Loss / Brier) | vorher (1.8) | nachher (1.9) | Markt |
| --- | --- | --- | --- |
| Fußball 1X2 | 0,9931 / 0,5928 | 0,9909 / 0,5916 | 0,9923 / 0,5923 |
| Fußball Über 2,5 | 0,6850 / 0,2460 (Kalibrierfehler 4,1 pp) | 0,6755 / 0,2414 (1,7 pp) | 0,6755 |
| Fußball Über 1,5 / 3,5 | 0,5405 / 0,6092 | 0,5311 / 0,6007 | – |
| Fußball beide treffen | 0,6881 (3,5 pp) | 0,6824 (0,8 pp) | – |
| NFL Sieger | 0,6078 / 0,2098 (5,2 pp) | 0,6018 / 0,2076 (2,9 pp) | 0,6019 |
| NFL Spread (Marktlinie) | 0,6961 | 0,6946 | 0,6933 |
| NFL Total (Marktlinie) | 0,6942 | 0,6932 | 0,6934 |
| NFL Alternativ-Handicaps ±3,5/±7,5 | 0,6159 (2,2 pp) | 0,6136 (1,2 pp) | – |

Behalten (in `js/tune.js`, täglich von `pipeline/auto/learn.mjs` neu gefittet, Werte in `data/learn.json` und `data/auto.json` → `tune`): Modellanteil 1X2 gelernt (derzeit 0 %), Platt-Kalibrierung je Ausgang (a ≈ 1,14), Torerwartung an die Über/Unter-Quote angepasst (Modellanteil derzeit 0 %; wirkt auf alle Tormärkte), NFL-Mischgewichte (derzeit 0 %) und Streuungen (Sieg 11, Handicap 12, Total 13 Pkt.). Die Feinkalibrierung aus dem eigenen Prognose-Log setzt jetzt auf dieser Mischung auf (enger Prior), statt das Modell wieder auf 75 % zu heben.

Verworfen (kein Gewinn im Test): Gewicht je Liga (0,9923 wie global), Remis-Aufschlag (0,9923, k ≈ 1,01), Ruhetage Fußball (0,9925), andere Zeitzerfälle/Schrumpfungen (300/6 bleibt am besten: 200/6 1,0116, 450/6 1,0118, 300/3 1,0117, 300/10 1,0123 Modell-Log-Loss), Heimvorteil je Saison NFL (0,6044 schlechter), NFL Ruhetage/Bye/QB-Wechsel als Zusatz (0,6019 statt 0,6018: kein Gewinn). Aufsteiger/neue Teams: Modell klar schlechter als der Markt (1,084 gegen 1,041 bei n 295), durch den Marktanteil bereits abgefangen.

Tippexperte (Backtest, Fußball Test): Band Mittel getroffen 52,8 % bei 52,4 % vorhergesagt (vorher 51,3 % bei 55,3 %), Hoch 29,6 % / 29,6 % (vorher 29,8 / 32,6), Lotto 17,8 / 18,9 (vorher 15,3 / 18,1); ROI Mittel −7,5 → −5,2 %, Hoch −11,3 → −5,4 %, Lotto −20,9 → −16,9 %. Die Optimismus-Lücke in den höheren Bändern ist beim Fußball damit geschlossen, beim NFL-Band Hoch kleiner (38,1 → 36,4 % vorhergesagt bei 30,9 % getroffen). Ein Gewinn ist damit nicht belegt: alle Bänder bleiben im Minus, die Marge frisst den Rest.
