// Fußball: wie viel Gewicht verdient das Modell gegenüber der Marktquote? Belegt FB_BLEND in js/calc.js.
// Aufruf: node pipeline/auto/learn.mjs   (erzeugt pipeline/work/bt_rows.json, ~8 s)  danach  node tools/fb_blend_backtest.mjs
import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
import * as C from "../js/calc.js";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const f = path.join(ROOT, "pipeline/work/bt_rows.json");
if (!fs.existsSync(f)) { console.error("pipeline/work/bt_rows.json fehlt – zuerst: node pipeline/auto/learn.mjs"); process.exit(1); }
const rows = JSON.parse(fs.readFileSync(f, "utf8")).filter((r) => r.odds && r.odds.length === 3);
const b = C.blendEval(rows);
console.log(`Spiele mit Eröffnungsquote: ${b.n}`);
console.log("w(Modell)  Log-Loss");
for (const c of b.curve) console.log(`${c.w.toFixed(2).padStart(8)}  ${c.ll.toFixed(5)}${c.w === b.wBest ? "  ← Optimum" : ""}`);
console.log(`Optimum w* = ${b.wBest} (95-%-Intervall ${b.ci[0]}–${b.ci[1]}); Modell allein ${b.llModel.toFixed(4)}, Markt allein ${b.llMarket.toFixed(4)}`);
console.log(`Hold-out (letzte 40 %, n=${b.holdout.n}): w aus Training = ${b.holdout.wTrain}, LL ${b.holdout.llAtWTrain.toFixed(4)} (Modell ${b.holdout.llModel.toFixed(4)}, Markt ${b.holdout.llMarket.toFixed(4)})`);
console.log(`Angezeigt wird FB_BLEND.w = ${C.FB_BLEND.w}: Kosten gegenüber Markt = ${(b.curve.find((c) => Math.abs(c.w - C.FB_BLEND.w) < 1e-9).ll - b.llMarket).toFixed(5)} Log-Loss.`);
