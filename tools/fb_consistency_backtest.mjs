// Fußball: Wirkt es sich auf Über/Unter und BTTS aus, wenn die Ergebnismatrix auf die (mit dem Markt gemischten) 1X2-Werte umgewichtet wird?
// Aufruf: node tools/fb_consistency_backtest.mjs  (liest pipeline/data/raw/fd*_*.csv; ~25 s). Vergleich out-of-sample: Log-Loss Über 2,5 und BTTS, reine Matrix gegen umgewichtete.
import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
import * as M from "../js/model.js"; import * as LV from "../js/live.js"; import * as C from "../js/calc.js";
const RAW = path.join(path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."), "pipeline/data/raw"); const byLg = {};
for (const f of fs.readdirSync(RAW).filter((f) => /^fd(bt)?_[A-Z0-9]+_\d{4}\.csv$/.test(f))) { const lg = f.match(/_([A-Z0-9]+)_/)[1]; for (const r of LV.parseCsv(fs.readFileSync(path.join(RAW, f), "utf8"))) { if (r.FTHG === undefined || r.FTHG === "") continue; const dm = String(r.Date || "").split("/").map(Number); if (dm.length < 3) continue; const day = Date.UTC(dm[2] < 100 ? 2000 + dm[2] : dm[2], dm[1] - 1, dm[0]) / 864e5; const o = ["PSH", "PSD", "PSA"].map((k) => +r[k]); const od = o.every((x) => x > 1) ? o : ["AvgH", "AvgD", "AvgA"].map((k) => +r[k]); (byLg[lg] = byLg[lg] || []).push({ day, h: r.HomeTeam, a: r.AwayTeam, hg: +r.FTHG, ag: +r.FTAG, odds: od.every((x) => x > 1) ? od : [] }); } }
const rows = []; for (const l of Object.keys(byLg)) { const ms = byLg[l].sort((a, b) => a.day - b.day); if (ms.length < 200) continue; rows.push(...M.backtest(ms, 300, 6, Math.max(60, Math.round(ms.length * 0.35)), 9)); }
const R = rows.filter((r) => r.mk); const lg = (p, y) => -Math.log(Math.min(1 - 1e-9, Math.max(1e-9, y ? p : 1 - p)));
const acc = {}; const add = (k, v) => { acc[k] = (acc[k] || 0) + v; };
for (const r of R) { const g = M.grid(r.lh, r.la, r.rho); add("ou_pure", lg(M.overP(g, 2.5), r.over)); add("btts_pure", lg(M.bttsP(g), r.btts));
  for (const w of [0.1, 0.3, 1]) { const t = C.blendFb(r.p, r.mk, w); const g2 = M.rescaleGrid(g, t); add("ou_" + w, lg(M.overP(g2, 2.5), r.over)); add("btts_" + w, lg(M.bttsP(g2), r.btts)); add("x_" + w, -Math.log(t[r.o])); }
  add("x_pure", -Math.log(r.p[r.o])); add("x_mk", -Math.log(r.mk[r.o])); }
const n = R.length; console.log(`Spiele mit Quote: ${n}`); console.log("Log-Loss        Über 2,5   BTTS   (1X2)");
console.log(`reine Matrix     ${(acc.ou_pure / n).toFixed(4)}  ${(acc.btts_pure / n).toFixed(4)}  ${(acc.x_pure / n).toFixed(4)}`);
for (const w of [0.1, 0.3, 1]) console.log(`umgewichtet w=${w}  ${(acc["ou_" + w] / n).toFixed(4)}  ${(acc["btts_" + w] / n).toFixed(4)}  ${(acc["x_" + w] / n).toFixed(4)}`);
console.log(`Markt 1X2: ${(acc.x_mk / n).toFixed(4)}`);
