// NFL: Prüft (1) Cover-Wahrscheinlichkeiten der Modellverteilung bei m = Marktlinie gegen Ergebnisse (Favoriten-/Underdog-Bias),
// (2) Schlüsselzahlen (Häufigkeit der Endmargen 1–17 gegen Modell), (3) Heimvorteil (Elo-RMSE je hfa).
// Aufruf: node tools/nfl_cover_check.mjs   (braucht pipeline/data/raw/games.csv aus pipeline/fetch.py)
import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
import * as M from "../js/model.js"; import * as LV from "../js/live.js";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ALL = LV.parseCsv(fs.readFileSync(path.join(ROOT, "pipeline/data/raw/games.csv"), "utf8")).filter((g) => g.home_score !== "" && +g.season >= 2006);
const G = ALL.filter((g) => g.spread_line !== "" && g.game_type === "REG");
// (1) Cover
const S = {};
for (const g of G) { const L = +g.spread_line, mov = +g.home_score - +g.away_score; if (mov === L || L === 0) continue; const c = M.cover(M.marginPmf(L, 13.5, true), -L); const p = c[0] / (c[0] + c[2]); const k = (L > 0 ? "Heim-Favorit" : "Heim-Underdog") + (+g.season >= 2019 ? " 2019+" : " 2006–18"); const b = S[k] || (S[k] = { n: 0, p: 0, y: 0 }); b.n++; b.p += p; b.y += mov - L > 0 ? 1 : 0; }
console.log("(1) P(Heim deckt) ohne Push: Modell bei m=Linie gegen Ergebnis");
for (const k of Object.keys(S).sort()) { const b = S[k]; console.log(`  ${k.padEnd(24)} n=${b.n}  Modell ${(b.p / b.n).toFixed(3)}  Ist ${(b.y / b.n).toFixed(3)}  Diff ${((b.y - b.p) / b.n * 100).toFixed(1)} pp ± ${(196 * Math.sqrt(0.25 / b.n)).toFixed(1)}`); }
// (2) Schlüsselzahlen
const cnt = {}, exp = {}; let n = 0;
for (const g of G) { const L = +g.spread_line, mov = Math.abs(+g.home_score - +g.away_score); n++; cnt[mov] = (cnt[mov] || 0) + 1; for (const o of M.marginPmf(L, 13.5, true)) { const k = Math.abs(o.k); exp[k] = (exp[k] || 0) + o.p; } }
console.log("(2) Endmarge |k| – Ist vs. Modell (Anteil der Spiele)");
console.log("  " + [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 14, 16, 17].map((k) => `${k}: ${((cnt[k] || 0) / n * 100).toFixed(1)}/${(exp[k] / n * 100).toFixed(1)}`).join("  "));
// (3) Heimvorteil
const A = [...ALL].sort((a, b) => (a.gameday < b.gameday ? -1 : a.gameday > b.gameday ? 1 : 0)); const day = (s) => Date.parse(s + "T00:00:00Z") / 864e5;
const ms = A.map((g) => ({ day: day(g.gameday), h: g.home_team, a: g.away_team, hg: +g.home_score, ag: +g.away_score, odds: [] }));
console.log("(3) Elo-RMSE gegen Ergebnis (Saison ≥ 2013, Hauptrunde) je Heimvorteil (Elo-Punkte)");
for (const hfa of [1.0, 1.5, 1.9, 2.3, 2.7]) { const { rows } = M.runElo(ms, { k: 20, hfa, epp: 25, regress: 1 / 3, sd: 13.5, mov: true }, null); let se = 0, m = 0; A.forEach((g, i) => { if (+g.season < 2013 || g.game_type !== "REG") return; se += (+g.home_score - +g.away_score - rows[i].spread) ** 2; m++; }); console.log(`  hfa ${hfa}: RMSE ${Math.sqrt(se / m).toFixed(3)} (n=${m})${hfa === 1.9 ? "  ← verwendet" : ""}`); }
