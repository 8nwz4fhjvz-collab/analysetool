#!/bin/bash
# Daten-Workflow für Quellen ohne CORS (football-data.co.uk) und die Dixon-Coles-Ratings.
# Läuft auf einem Rechner mit Python 3 + Node ≥ 22 (nicht im Browser): Pipeline -> data/snapshot.json.
#   bash tools/update_data.sh                 # Pipeline laufen lassen (braucht Internet) und Snapshot bauen
#   bash tools/update_data.sh --skip-pipeline # nur Snapshot aus dem letzten Pipeline-Ergebnis (out/data_block.txt) bauen
# PIPELINE_DIR (Standard /workspace/analysetool-update) zeigt auf die Pipeline (run_all.sh, fetch.py, embed.py ...).
# Es wird nichts veröffentlicht. Danach die geänderten Dateien (data/snapshot.json) selbst ausliefern/committen.
set -euo pipefail
APP="$(cd "$(dirname "$0")/.." && pwd)"; PIPELINE_DIR="${PIPELINE_DIR:-$APP/pipeline}"
[ -f "$PIPELINE_DIR/run.sh" ] || { echo "Pipeline nicht gefunden: $PIPELINE_DIR (PIPELINE_DIR setzen)"; exit 1; }
OLD="$(mktemp)"; cp "$APP/data/snapshot.json" "$OLD" 2>/dev/null || echo '{}' > "$OLD"
if [ "${1:-}" != "--skip-pipeline" ]; then bash "$PIPELINE_DIR/run.sh"; else node "$APP/tools/build_snapshot.mjs" "$PIPELINE_DIR/out/data_block.txt" "$PIPELINE_DIR"; fi
node -e '
const fs=require("fs");const a=JSON.parse(fs.readFileSync(process.argv[1],"utf8")),b=JSON.parse(fs.readFileSync(process.argv[2],"utf8"));
console.log("Stand alt:",a.STAND_T||"-","| neu:",b.STAND_T);
console.log("Spiele FB",(a.FB_FIX||[]).length,"->",b.FB_FIX.length,"| NFL",(a.NFL_FIX||[]).length,"->",b.NFL_FIX.length);
const changed=Object.keys(b).filter(k=>JSON.stringify(a[k])!==JSON.stringify(b[k])&&!["source","generatedAt","STAND_T","meta"].includes(k));
console.log("Geänderte Felder:",changed.join(", ")||"keine");
if(a.generatedAt&&Date.parse(b.generatedAt)<Date.parse(a.generatedAt)){console.error("WARNUNG: neuer Snapshot ist älter als der alte (generatedAt)");process.exit(3);}
if(a.generatedAt===b.generatedAt)console.log("Hinweis: gleicher Stand wie vorher (nichts Neues).");
' "$OLD" "$APP/data/snapshot.json"
echo "Fertig: $APP/data/snapshot.json. Auslieferung: Datei auf den Host kopieren (die App holt sie beim nächsten Start network-first) oder auf dem iPhone in Mehr > Daten & Live importieren."
