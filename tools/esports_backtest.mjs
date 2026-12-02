// eSports (ESportsBattle, 8-Minuten-Spiele): Walk-forward-Test der Over/Under-Linien aus esportsAnalyze/esportsPredict.
// Aufruf: node tools/esports_backtest.mjs   (liest data/esports_battle.json; ~1 Min.). Vergleich: Trefferquote der Gesamtliga bis dahin (Basisrate).
import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
import * as C from "../js/calc.js"; import * as M from "../js/model.js";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const j = JSON.parse(fs.readFileSync(path.join(ROOT, "data/esports_battle.json"), "utf8"));
const L = j.lines.slice().sort((a, b) => (a[0] < b[0] ? -1 : 1)); const days = [...new Set(L.map((l) => l[0].slice(0, 10)))];
const LINES = [5.5, 6.5, 7.5, 8.5], res = {}; for (const l of LINES) res[l] = { n: 0, bm: 0, bb: 0, lm: 0, lb: 0, pm: 0, py: 0, pb: 0 };
const clip = (p) => Math.min(1 - 1e-6, Math.max(1e-6, p));
for (const sub of ["World Cup A", "World Cup B", "Champions League A", "Champions League B", "Serie A", "Europa League"]) {
  const SL = L.filter((l) => l[5] === sub); const dd = [...new Set(SL.map((l) => l[0].slice(0, 10)))]; if (dd.length < 3) continue;
  for (let di = 2; di < dd.length; di++) {
    const train = SL.filter((l) => l[0].slice(0, 10) < dd[di]), test = SL.filter((l) => l[0].slice(0, 10) === dd[di]); if (train.length < 80) continue;
    const txt = train.map((l) => l.slice(0, 5).join(";")).join("\n"); const es = C.esportsAnalyze(txt, { ent: true, line: 7.5 }); if (!es || !es.f) continue;
    const tots = train.map((l) => { const [a, b] = l[3].split(":").map(Number); return a + b; });
    const pl = (x) => { const m = /\(([^)]+)\)/.exec(x); return m ? m[1] : x; };
    for (const g of test) { const h = pl(g[1]), a2 = pl(g[2]); if (!(h in es.f.idx) || !(a2 in es.f.idx)) continue; const [ga, gb] = g[3].split(":").map(Number), t = ga + gb;
      for (const ln of LINES) { const pr = C.esportsPredict(es, h, a2, { line: ln }); const pm = clip(pr.pL), pb = clip(tots.filter((x) => x > ln).length / tots.length), y = t > ln ? 1 : 0, r = res[ln];
        r.n++; r.bm += (pm - y) ** 2; r.bb += (pb - y) ** 2; r.lm -= Math.log(y ? pm : 1 - pm); r.lb -= Math.log(y ? pb : 1 - pb); r.pm += pm; r.pb += pb; r.py += y; } }
  }
}
console.log("Linie | n | Ø Modell | Ø Basisrate | Ist | Brier Modell / Basis | LogLoss Modell / Basis");
for (const l of LINES) { const r = res[l]; if (!r.n) continue; console.log(`${l} | ${r.n} | ${(r.pm / r.n).toFixed(3)} | ${(r.pb / r.n).toFixed(3)} | ${(r.py / r.n).toFixed(3)} | ${(r.bm / r.n).toFixed(4)} / ${(r.bb / r.n).toFixed(4)} | ${(r.lm / r.n).toFixed(4)} / ${(r.lb / r.n).toFixed(4)}`); }
