// Fußball: Heimvorteil je Liga mit Schrumpfung zum gepoolten Wert – Walk-forward-Backtest (football-data, wie pipeline/auto/learn.mjs).
// Aufruf: node tools/fb_hfa_backtest.mjs   (braucht pipeline/data/raw/fd*_*.csv aus pipeline/fetch.py; ~1 Min.)
// hf(Liga) = (n·hf_Liga + K·hf_Pool)/(n+K); K=0: freie Schätzung je Liga (bisher), K=∞: ein Wert für alle.
import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
import * as M from "../js/model.js"; import * as LV from "../js/live.js";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."); const RAW = path.join(ROOT, "pipeline/data/raw");
const files = fs.readdirSync(RAW).filter((f) => /^fd(bt)?_[A-Z0-9]+_\d{4}\.csv$/.test(f)); const byLg = {};
for (const f of files) { const lg = f.match(/_([A-Z0-9]+)_/)[1]; for (const r of LV.parseCsv(fs.readFileSync(path.join(RAW, f), "utf8"))) { if (r.FTHG === undefined || r.FTHG === "") continue; const dm = String(r.Date || "").split("/").map(Number); if (dm.length < 3) continue; const day = Date.UTC(dm[2] < 100 ? 2000 + dm[2] : dm[2], dm[1] - 1, dm[0]) / 864e5; (byLg[lg] = byLg[lg] || []).push({ day, h: r.HomeTeam, a: r.AwayTeam, hg: +r.FTHG, ag: +r.FTAG, odds: [] }); } }
const LG = Object.keys(byLg).filter((l) => byLg[l].length >= 200); for (const l of LG) byLg[l].sort((a, b) => a.day - b.day);
const warm = (ms) => Math.max(60, Math.round(ms.length * 0.35)), BLOCK = 9;
// Durchlauf 1: freie Schätzung je Liga, Verlauf (Tag, hf, n) merken
const traj = {}; const free = {};
for (const l of LG) { const ms = byLg[l]; traj[l] = []; free[l] = M.backtest(ms, 300, 6, warm(ms), BLOCK, (b, day) => { const f = M.fitDC(ms.slice(0, b), 300, 6, day, 40); traj[l].push({ day, hf: f.hf, n: b }); return 0; }); }
const pool = (l, day) => { let s = 0, w = 0; for (const o of LG) { if (o === l) continue; const t = traj[o].filter((x) => x.day <= day); if (!t.length) continue; const x = t[t.length - 1]; s += x.hf * x.n; w += x.n; } return w ? s / w : 1.25; };
const ll = (rows) => rows.reduce((s, r) => s - Math.log(Math.max(1e-9, r.p[r.o])), 0) / rows.length;
const res = []; let nAll = 0;
for (const K of [0, 100, 250, 500, 1000, 2000, 1e9]) {
  let sum = 0, n = 0; const per = {};
  for (const l of LG) { const ms = byLg[l]; const rows = K === 0 ? free[l] : M.backtest(ms, 300, 6, warm(ms), BLOCK, (b, day) => { const f0 = traj[l].find((x) => x.day === day && x.n === b) || { hf: 1.25 }; const p = pool(l, day); return (b * f0.hf + K * p) / (b + K); }); sum += ll(rows) * rows.length; n += rows.length; per[l] = ll(rows); }
  res.push({ K, ll: sum / n, n, per }); nAll = n;
}
console.log(`Spiele (Out-of-sample): ${nAll}, Ligen: ${LG.length}`); console.log("K (Schrumpfung)   Log-Loss 1X2"); for (const r of res) console.log(`${String(r.K === 1e9 ? "∞ (ein Wert)" : r.K).padStart(14)}   ${r.ll.toFixed(5)}  Δ gegen frei ${((r.ll - res[0].ll) * 1000).toFixed(2)}‰`);
const best = res.reduce((a, b) => (b.ll < a.ll ? b : a)); console.log("Bestes K:", best.K === 1e9 ? "∞" : best.K);
// Gepaarter Bootstrap (Spiele) der Differenz frei – bestes K
if (best.K !== 0) { const d = []; for (const l of LG) { const ms = byLg[l]; const a = free[l], b = M.backtest(ms, 300, 6, warm(ms), BLOCK, (bb, day) => { const f0 = traj[l].find((x) => x.day === day && x.n === bb) || { hf: 1.25 }; return (bb * f0.hf + best.K * pool(l, day)) / (bb + best.K); }); a.forEach((r, i) => d.push(-Math.log(Math.max(1e-9, r.p[r.o])) + Math.log(Math.max(1e-9, b[i].p[b[i].o])))); }
  let seed = 11; const rnd = () => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return seed / 4294967296; }; const bs = []; for (let k = 0; k < 400; k++) { let s2 = 0; for (let i = 0; i < d.length; i++) s2 += d[Math.floor(rnd() * d.length)]; bs.push(s2 / d.length); } bs.sort((x, y) => x - y);
  console.log(`Verbesserung frei → K=${best.K}: ${(d.reduce((x, y) => x + y, 0) / d.length * 1000).toFixed(3)}‰ Log-Loss, 95-%-Intervall ${(bs[10] * 1000).toFixed(3)} bis ${(bs[389] * 1000).toFixed(3)}‰`); }
