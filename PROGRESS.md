

## 1.3.0 – NFL-Teamvergleich (02.12.2026, 23:50 Uhr MEZ): FERTIG
pipeline/nfl_team.py (games.csv, stats_team_week, play_by_play) → auto.json › nflTeam; js/nflcmp.js + Block „Teamvergleich“ in app.js; Tests: tests/unit/nflcmp.test.mjs, 3 E2E-Tests; Screenshots screens/63_–65_ (hell/dunkel).

## 1.4.0 – Perfektionierung (02.12.2026): Etappe 2a Fußball-Marktgewicht
Backtest: bestes Modellgewicht 0 % (n 14.074); Anzeige mit 10 % Modell. blendEval/blendFb in calc.js, tools/fb_blend_backtest.mjs, UI „Roh/Mix“, Tests (unit 59, E2E 41).
Etappe 1 (Datenfluss): Workflow robust (weiterlaufen mit altem Stand, rot melden, Retries bei Push, neue Action-Versionen), fetch.py mit Wartezeit, check_data um Duplikate/Zeitformat/Plausibilität/Abdeckung/Saisonwechsel-Warnung erweitert (+Test), Datenalter-Banner, „Neue Version verfügbar“-Banner.
Etappe 2 (Modelle): Fußball-Marktmischung (Backtest), NFL-Cover/Schlüsselzahlen/Heimvorteil geprüft und unverändert, eSports-Backtest, Skripte in tools/.
Etappe 3 (Anzeige): Kombi-Rechner (Marge multipliziert sich, Korrelationshinweis), Glücksspiel-Hinweis (Top-Tipps, Rechner, Tracker), Backtest-Beleg bei „Value“.
Etappe 4 (UI): Touch-Ziele ≥ 40 pt (Test), Kontrast hell auf ≥ 4,5:1 (Text3, Akzent, Ampelfarben).
Fund im Betrieb: Ein wartender Zeitplan-Lauf checkte den Commit vom Auslösezeitpunkt aus und kollidierte beim Speichern der Daten mit dem Daten-Commit des Vorläufers (Lauf rot, nichts veröffentlicht). Behoben: checkout mit `ref: ${{ github.ref_name }}` (aktueller Branch-Stand), Rebase-Abbruch zwischen den Versuchen.
