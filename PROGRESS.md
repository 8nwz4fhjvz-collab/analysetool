

## 1.3.0 – NFL-Teamvergleich (02.12.2026, 23:50 Uhr MEZ): FERTIG
pipeline/nfl_team.py (games.csv, stats_team_week, play_by_play) → auto.json › nflTeam; js/nflcmp.js + Block „Teamvergleich“ in app.js; Tests: tests/unit/nflcmp.test.mjs, 3 E2E-Tests; Screenshots screens/63_–65_ (hell/dunkel).

## 1.4.0 – Perfektionierung (02.12.2026): Etappe 2a Fußball-Marktgewicht
Backtest: bestes Modellgewicht 0 % (n 14.074); Anzeige mit 10 % Modell. blendEval/blendFb in calc.js, tools/fb_blend_backtest.mjs, UI „Roh/Mix“, Tests (unit 59, E2E 41).
Etappe 1 (Datenfluss): Workflow robust (weiterlaufen mit altem Stand, rot melden, Retries bei Push, neue Action-Versionen), fetch.py mit Wartezeit, check_data um Duplikate/Zeitformat/Plausibilität/Abdeckung/Saisonwechsel-Warnung erweitert (+Test), Datenalter-Banner, „Neue Version verfügbar“-Banner.
Etappe 2 (Modelle): Fußball-Marktmischung (Backtest), NFL-Cover/Schlüsselzahlen/Heimvorteil geprüft und unverändert, eSports-Backtest, Skripte in tools/.
Etappe 3 (Anzeige): Kombi-Rechner (Marge multipliziert sich, Korrelationshinweis), Glücksspiel-Hinweis (Top-Tipps, Rechner, Tracker), Backtest-Beleg bei „Value“.
Etappe 4 (UI): Touch-Ziele ≥ 40 pt (Test), Kontrast hell auf ≥ 4,5:1 (Text3, Akzent, Ampelfarben).
Fund im Betrieb: Ein wartender Zeitplan-Lauf checkte den Commit vom Auslösezeitpunkt aus und kollidierte beim Speichern der Daten mit dem Daten-Commit des Vorläufers (Lauf rot, nichts veröffentlicht). Behoben: checkout mit `ref: ${{ github.ref_name }}` (aktueller Branch-Stand), Rebase-Abbruch zwischen den Versuchen.

## 1.5.0 – offene Punkte aus 1.4.0 (03.12.2026)
Heimvorteil je Liga: kein Beleg (Gewinn 0,185 ‰, Intervall enthält 0) → unverändert. Marktkonsistenz: `rescaleGrid` (Über 2,5: 0,6871 → 0,6853), 4 neue Unit-Tests. NFL: Wind (−0,25/mph über 8; Test-Log-Loss 0,69319 → 0,69094) und Ersatz-QB (2 Pkt. Spread; 0,69607 → 0,68926) belegt und eingebaut; Kälte/Niederschlag nur Hinweis; Playoffs/neutral nur Beschriftung. Fehler gefunden und behoben: NFL-Rohwerte erreichten `post()` in der App nicht (Warnlabel/Edge-Deckel/„reines Modell“). Durchgang im Handy-Viewport (16 Ansichten, DFB-Pokal, Dropdowns): kein Überlauf, keine Konsolenfehler; Formulierung „ROI“ bei Value korrigiert. Neue Tools: fb_hfa_backtest, fb_consistency_backtest, nfl_context_check.

## 1.6.0 – Tippexperte (04.12.2026)
Neuer Tab „Experte“ (Sicher, Value, Schein, Zeugnis): alle Märkte je Spiel aus einer marktgemischten Verteilung, Spanne, Fair-/Mindestquote, Begründung, Einstufung; Value nur mit Beleg (keiner: Fußball −10,3 %, NFL −5,3 % ROI im Test); Schein-Assistent mit Same-Game-Korrelation und ¼-Kelly (max. 1 %); Protokoll und Abrechnung in der Pipeline, Zeugnis + Backtest-Zeugnis. Tests: tests/unit/expert.test.mjs (12), 5 E2E-Tests, Screenshots screens/70_–74_.

## 1.6.1 – Datumsauswahl (04.12.2026)
Chips Heute/Morgen/Wochentag+Datum/Alle plus Datumsfeld in Top-Tipps und Experte (Sicher, Value, Schein-Vorschläge). Standard Heute, Sprung zum nächsten Spieltag wenn heute leer, Zähler im Chip, Berliner Kalendertag (NFL nach Mitternacht). Kombis nur am gewählten Tag. Tests: gameDay/resolvePickDay (Unit, inkl. Sommer/Winterzeit), E2E Datumsauswahl.

## 1.7.0 – Fußball-Analyse, Expertenliste, Extras (05.12.2026): FERTIG
Etappe 1 FERTIG (lokal committet): Fußball-Teamvergleich. pipeline/fb_team.py (football-data.co.uk 2026/27: Tore, Halbzeit, xG, Schüsse, Ecken, Karten, Fouls; OpenLigaDB BL1–3; Bundesliga-Detailwerte über D1 per Ergebnisabgleich; Elo seit 2023/24; Direktvergleich für anstehende Spiele) → data/fb_team.json (run.mjs kopiert, check_data prüft). js/fbcmp.js + Block „Teamvergleich“ in Analyse › Spiel (Heim links, Ränge #n von N in der Liga, grün = Vorteil, erwartete Tore Modell/Markt/roh, Tabellensituation, Ruhetage, Wetter, FPL-Ausfälle, „Nicht verfügbar“). Tests: tests/unit/fbcmp.test.mjs (6), 2 E2E-Tests.
Etappe 2 FERTIG: Experte › „Je Spiel“ (alle Märkte je Spiel, Ampel gut→schlecht, Sortierung Sicherheit/Quote/EV, Mini-Quoten-Schalter, Schwellen + Beleg in der App). tools/expert_backtest.mjs um Ampel je Stufe über alle Märkte erweitert (Fußball Test: grün 85,6 %/85,7 % vorh., n 61.736; gelb 63,7/63,7; rot 25,9/25,8. NFL: grün 78,2/78,2, n 6.022) und Halbzeit-Studie (s 0,445; Log-Loss 0,61368 gegen 0,62725; Kalibrierfehler 1,0 pp → eingebaut).
Etappe 3 FERTIG: js/extra.js (Ecken/Gelbe NB aus Teamwerten, k 40, r 35; Halbzeit), tools/extra_markets_backtest.mjs (18.359 Spiele, Test 7.354: Ecken 1,3 pp, Gelbe 0,6 pp, beide besser als Ligaschnitt → eingebaut, nur Fair-Quote, nicht kombinierbar). Begründungen mit Tabelle/xG/Saisonquoten. js/plus.js: Linienbewegungen (Log odds0/m0/t0 gegen aktuell), Teamsuche, Favoriten (Heute + Analyse), Schein teilen (Text/PNG). Tests: extra.test.mjs, plus.test.mjs, E2E Je Spiel, Teamsuche/Favoriten, Linien, Teilen.
Etappe 4: Version 1.7.0, README; Unit 95, E2E 58 (iPhone-Viewport, kein Überlauf, keine Konsolenfehler); volle Pipeline lokal ok, check_data ok (fb_team.json 364 Teams).

## 1.7.1 – Wetten in der Detailanalyse (05.12.2026): FERTIG
Analyse › Spiel (Fußball und NFL): Block „Wetten“ direkt unter den Kernzahlen, aufgeklappt, Ampelliste wie Experte › Je Spiel (gemeinsame Renderer `gameBets`/`gameBetsList` in expertui.js). + Schein, Sortierung, Hinweis „kein Gewinnversprechen“. Version 1.7.1. Tests: Unit 95, neuer E2E-Test Analyse › Spiel Wetten (Fußball und NFL, kein Überlauf).

## 1.7.2 – Weitere Buchmacherquelle (05.12.2026): FERTIG
Zusätzliche freie Quelle Bovada (öffentliche Coupon-JSON, ohne Login): Fußball 1X2/Total/Handicap, NFL Moneyline/Spread/Total. football-data D1/D2 → BL1/BL2. Merge als Median, UI mit Quelle und „Beste Quote“. Fallback, wenn Bovada ausfällt. Version 1.7.2 (inkl. Service Worker). Abdeckung nach Pipeline-Lauf (05.12.2026, 16:36 Uhr MEZ): Fußball 228/249 Spiele mit 1X2 (vorher 192/240 in auto.json bzw. 103/240 nur football-data im Snapshot; neu 121 football-data inkl. BL1/BL2, 197 ESPN, 109 Bovada, 126 mit mehreren Quellen; 109 mit Über/Unter und Handicap). NFL: 13/14 Spiele mit Moneyline, Spread- und Total-Preisen (vorher 0 Preise, nur nflverse-Linien). 21 Fußballspiele ohne Quote (u. a. 3. Liga, Teile von Serie B/Championship/LaLiga 2). Tests: Unit 97.

## 1.7.3 – Unibet/Kambi, Zusatzmärkte, Buchmacherquote bei jedem Tipp (05.12.2026): FERTIG
Neue freie Quelle Unibet (Kambi-API, ohne Login) mit 1X2, BTTS, DC, Über/Unter, Teamtotal, Handicap, Ecken, Karten, NFL ML/Spread/Total. Bekannte deutsche Anbieter geprüft: von Actions aus nicht erreichbar oder ohne öffentliches JSON (Tipico, bwin, Interwetten, bet365, sportwetten.de, Bet-at-home; Betano nur von der Box) – nicht eingebaut. SG Casino: DNS-Sperre, nicht umgangen. Marktpreis-Map `odds.m` mit Bestpreis und Anbieter, Bovada-Splitlinien-Fehler behoben. UI: Buchmacherquote mit Anbieter bei jedem Tipp (Experte, Je Spiel, Analyse, Top-Tipps/Heute, Schein, Share-Text), grün ab „lohnt ab“, „– keine Quote“ ohne Preis. Tests: Unit (Merge, Marktpreise, bookView/topBook, slipText), E2E (iPhone-Viewport, Überlauf).

## 1.7.4 – Einzelne Tipps im Zeugnis (05.12.2026): FERTIG
Experte › Zeugnis: unter der Aggregattabelle die Liste der abgerechneten Tipps (predlog ex.tips) mit Anstoß, Spiel, Markt, Ampel, Chance, Buchmacherquote, Ergebnis, ✓/✗ und Gewinn/Verlust in Einheiten. Filter Sport/Ampel/Zeitraum/Treffer, Kennzahlen der Teilmenge wie die Tabelle, offene Tipps eingeklappt, Pushes/n.V. getrennt. Tests Unit + E2E (iPhone 390 px).

## 1.7.5 – Höhere Quoten Mittel/Hoch/Lotto (05.12.2026): FERTIG
Experte: Quotenbänder Mittel 1,50–2,20, Hoch 2,20–4,00, Lotto ab 4,00; je Spiel das Bein mit dem höchsten Edge bei echter Buchmacherquote. Ampel relativ zum Markt (grün = Modellchance ≥ demarginierte Marktchance, ohne Warnung), klarer Hinweis auf Schwankung. Tabs in Tipps, Je Spiel, Analyse › Wetten. Pipeline loggt und rechnet die Band-Tipps ab. Zeugnis: Kennzahlen und Filter je Band, Backtest an Schlusskursen. Tests Unit + E2E, SW v1.7.5.

## 1.8.0 – Tempo und Tagesscheine (06.12.2026): FERTIG
Tempo (gedrosseltes iPhone-Profil, `tools/bench_speed.mjs`): Erststart 5,7 → 2,3 s, Neustart 2,3 → 0,9 s, erster Aufruf Top-Tipps 17,0 → 0,9 s, Experte-Ansichten 3,5 → 0,5 s. Ursachen: String-Split in `settle` und Summe über alle Zellen in `probAll` (jetzt vorkompiliert/aggregiert), `Intl.DateTimeFormat` je Aufruf neu, Start blockierte auf 2,4 MB JSON und Lernschritt. Start jetzt stale-while-revalidate (IndexedDB-Stand sofort, Netz im Hintergrund, nur bei Änderung neu), Datenabrufe und Module schon in index.html gestartet, Vorberechnung der Bewertung im Leerlauf. Bewertungsergebnis unverändert (max. Abweichung 2·10⁻¹⁵), Unit 116, E2E 66.
Tagesscheine: Experte › Tagesscheine, vier Bänder (2,0–2,2 · ≈ 4 · 5–8 · ≈ 10), ein Bein je Spiel, nur echte Quoten mit Marktvergleich, Auswahl per DP nach Trefferchance (halbes Modellvertrauen), Protokoll `data/slips.json` je Pipeline-Lauf, Abrechnung und Zeugnis-Zeile, Backtest in `data/expert_bt.json` (slips). Backtest ehrlich: Fußball ROI −11,4/−9,8/+1,7/−10,1 %, NFL −6,2/+11,5/+12,0/−4,4 % (NFL nicht belastbar); kein belegter Vorteil.
