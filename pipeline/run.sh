#!/bin/bash
# Komplette Daten-Pipeline (laeuft lokal und in GitHub Actions). Aufruf: bash pipeline/run.sh [--no-fetch]
# Schritte: Abruf (curl) -> Fit (Dixon-Coles ML) -> Fußball/NFL-Aufbau -> Snapshot -> Auto-Daten (Faktoren, Aufstellungen/Verletzungen,
# Ergebnisse, eSports) -> Lernschleife/Prognose-Protokoll/Backtest -> data/*.json.  Es wird nichts veroeffentlicht.
set -e
R="$(cd "$(dirname "$0")" && pwd)"; APP="$(dirname "$R")"; cd "$R"; mkdir -p work out data/raw/esp
export TODAY_ISO=$(TZ=Europe/Berlin date +%F)
step() { echo "== $1"; }
if [ "${1:-}" != "--no-fetch" ]; then
  step "Abruf"; python3 fetch.py > work/fetch_run.txt 2>&1 || { echo "fetch.py fehlgeschlagen"; tail -5 work/fetch_run.txt; exit 1; }; tail -1 work/fetch_run.txt
fi
step "ESPN-Ergebnisse ergaenzen"; python3 espn_results.py
step "Fit (Dixon-Coles, Maximum Likelihood, Zeitzerfall, Shrinkage)"; ( cd data/raw && node ../../fit.ts | tail -2 && node ../../off.ts | tail -1 )
step "Fussball-Spielplan"; python3 fb_build.py
step "NFL"; python3 nfl_build.py && node nfl_elo.ts; python3 nfl_extras.py | head -1
step "NFL-Teamvergleich (Punkte, Yards, EPA, ATS, H2H)"; python3 nfl_team.py || echo "nfl_team.py fehlgeschlagen (Teamvergleich bleibt leer)"
step "Fussball-Teamvergleich (Tabelle, Tore, xG, Schuesse, Ecken, Karten, Halbzeit, Elo, H2H)"; python3 fb_team.py || echo "fb_team.py fehlgeschlagen (Teamvergleich bleibt beim alten Stand)"
python3 results_index.py data/raw work/results_index_new.json work/espn_results.json
python3 diff_report.py
python3 embed.py | head -1
step "Snapshot"; node "$APP/tools/build_snapshot.mjs" "$R/out/data_block.txt" "$R"
step "Buchmacherquoten (Bovada und Unibet/Kambi, oeffentlich, ohne Login)"
python3 odds_bovada.py || echo "odds_bovada.py fehlgeschlagen (alte/keine Bovada-Quoten bleiben)"
python3 odds_kambi.py || echo "odds_kambi.py fehlgeschlagen (alte/keine Unibet-Quoten bleiben)"
step "Auto-Daten (Faktoren, Aufstellungen/Verletzungen, Ergebnisse, Wetter, Quoten, eSports)"
node "$R/auto/run.mjs"
step "Lernschleife, Prognose-Protokoll, Backtest (ROI/CLV)"
node "$R/auto/learn.mjs"
python3 finalize.py
echo "Fertig: $APP/data/*.json"
