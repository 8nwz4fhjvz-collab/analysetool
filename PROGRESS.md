# PROGRESS – Vollautomatik (Stand 02.12.2026, 18:40 Uhr MEZ)

Alle vier Etappen sind fertig und getestet. Nichts deployed, keine Konten angelegt.

## Etappe 1 – Pipeline/Auto-Faktoren: FERTIG
pipeline/run.sh (fetch → espn_results → Dixon-Coles-Fit → Build → auto/run.mjs → auto/learn.mjs → finalize).
Clean-Clone-Lauf (frische Kopie, nur eingecheckte Zustandsdateien) erfolgreich: 6 min 27 s, check_data ok.
## Etappe 2 – App: FERTIG
Auto/manuell-Badges, Auto-Log, Paper-Trading (oben im Tracker), Online-Gewichtslernen (ab 120 Spielen), Quellen-Frische/Abdeckung unter Mehr › Daten, Eingaben = Überschreibung.
## Etappe 3 – eSports: FERTIG
Battle automatisch (ESportsBattle-API), Valkyrie/Valhalla Cup: keine öffentliche API gefunden → manuell, dokumentiert.
## Etappe 4 – Workflow/README/Tests/Screenshots: FERTIG
.github/workflows/pipeline.yml aktiv; README mit Hosting-Schritten.
Tests: Unit 48/48, E2E 38/38 (iPhone-14-Viewport). Screenshots: screens/50_… bis 62_… (hell/dunkel).
