// Zusatzmärkte (Ecken, Gelbe Karten): Walk-forward-Backtest mit DERSELBEN Rechnung wie in der App (js/extra.js).
// Daten: football-data.co.uk (fdbt_* 2023/24–2024/25, fd_* 2025/26–2026/27), Teamwerte nur aus Spielen VOR dem jeweiligen Spiel derselben Saison.
// Parameter (k, r) werden im Training (erste 60 % je Zeit) gewählt, geprüft wird im Test (letzte 40 %): Kalibrierung und Log-Loss gegen den Ligaschnitt.
// Aufruf: node tools/extra_markets_backtest.mjs  (~1 Min.) → schreibt data/extra_bt.json
import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
import * as LV from "../js/live.js"; import * as X from "../js/extra.js"; import * as M from "../js/model.js";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."); const RAW = path.join(ROOT, "pipeline/data/raw");
const games = [];
for (const f of fs.readdirSync(RAW).filter((f) => /^fd(bt)?_[A-Z0-9]+_\d{4}\.csv$/.test(f))) {
  const [, lg, ss] = f.match(/_([A-Z0-9]+)_(\d{4})/); const rows = LV.parseCsv(fs.readFileSync(path.join(RAW, f), "utf8")).filter((r) => r.FTHG !== undefined && r.FTHG !== "" && r.HC !== undefined && r.HC !== "" && r.HY !== "");
  const dd = (s) => { const [d, m, y] = s.split("/").map(Number); return Date.UTC(y < 100 ? 2000 + y : y, m - 1, d) / 864e5; };
  const ms = rows.map((r) => ({ day: dd(r.Date), h: r.HomeTeam, a: r.AwayTeam, hc: +r.HC, ac: +r.AC, hy: +r.HY, ay: +r.AY })).filter((m) => isFinite(m.hc) && isFinite(m.hy)).sort((a, b) => a.day - b.day);
  const T = {}; const L = { n: 0, hc: 0, ac: 0, hy: 0, ay: 0 }; const t = (k) => (T[k] = T[k] || { g: 0, cf: 0, ca: 0, yf: 0, ya: 0 });
  for (const m of ms) { const th = t(m.h), ta = t(m.a);
    if (th.g >= X.EXTRA.corners.minG && ta.g >= X.EXTRA.corners.minG && L.n >= 40) games.push({ lg, ss, day: m.day, th: { ...th }, ta: { ...ta }, L: { hc: L.hc / L.n, ac: L.ac / L.n, hy: L.hy / L.n, ay: L.ay / L.n }, c: m.hc + m.ac, y: m.hy + m.ay });
    th.g++; ta.g++; th.cf += m.hc; th.ca += m.ac; ta.cf += m.ac; ta.ca += m.hc; th.yf += m.hy; th.ya += m.ay; ta.yf += m.ay; ta.ya += m.hy; L.n++; L.hc += m.hc; L.ac += m.ac; L.hy += m.hy; L.ay += m.ay; }
}
games.sort((a, b) => a.day - b.day); const cut = games[Math.floor(games.length * 0.6)].day; const train = games.filter((g) => g.day < cut), test = games.filter((g) => g.day >= cut);
const ll = (p, y) => -Math.log(Math.max(1e-9, y ? p : 1 - p));
function evalSet(set, kind, k, r, base = false) {
  const lines = X.EXTRA[kind].lines; const recs = []; let L = 0;
  for (const g of set) { const c = kind === "corners"; const th = c ? { f: g.th.cf / g.th.g, a: g.th.ca / g.th.g, g: g.th.g } : { f: g.th.yf / g.th.g, a: g.th.ya / g.th.g, g: g.th.g }; const ta = c ? { f: g.ta.cf / g.ta.g, a: g.ta.ca / g.ta.g, g: g.ta.g } : { f: g.ta.yf / g.ta.g, a: g.ta.ya / g.ta.g, g: g.ta.g };
    const Lx = c ? { h: g.L.hc, a: g.L.ac } : { h: g.L.hy, a: g.L.ay }; const e = base ? Lx : X.countExp(th, ta, Lx, k); const v = c ? g.c : g.y;
    for (const m of X.countMarkets(e, r, lines)) { const y = v > m.line ? 1 : 0; L += ll(m.over, y); recs.push({ p: m.over, y, line: m.line }); } }
  return { ll: L / recs.length, recs };
}
const bins = (recs) => { const out = []; const ed = [0, 0.2, 0.35, 0.5, 0.65, 0.8, 1.0001]; for (let i = 0; i < ed.length - 1; i++) { const rs = recs.filter((r) => r.p >= ed[i] && r.p < ed[i + 1]); if (!rs.length) continue; out.push({ lo: ed[i], hi: Math.min(1, ed[i + 1]), n: rs.length, pm: +(rs.reduce((a, r) => a + r.p, 0) / rs.length).toFixed(4), hit: +(rs.reduce((a, r) => a + r.y, 0) / rs.length).toFixed(4) }); } return out; };
const calErr = (b) => +(b.reduce((a, x) => a + x.n * Math.abs(x.hit - x.pm), 0) / b.reduce((a, x) => a + x.n, 0)).toFixed(4);
const out = { generatedAt: new Date().toISOString(), games: games.length, train: train.length, test: test.length, note: "Walk-forward, Teamwerte nur aus Vorspielen derselben Saison" };
for (const kind of ["corners", "cards"]) {
  let best = null; for (const k of [4, 8, 15, 25, 40, 60, 100, 200]) for (const r of [5, 8, 12, 20, 35, 60, Infinity]) { const e = evalSet(train, kind, k, r); if (!best || e.ll < best.ll) best = { k, r, ll: e.ll }; }
  let bestBase = null; for (const r of [5, 8, 12, 20, 35, 60, Infinity]) { const e = evalSet(train, kind, 0, r, true); if (!bestBase || e.ll < bestBase.ll) bestBase = { r, ll: e.ll }; }
  const te = evalSet(test, kind, best.k, best.r), tb = evalSet(test, kind, 0, bestBase.r, true); const b = bins(te.recs); const err = calErr(b);
  const perLine = X.EXTRA[kind].lines.map((l) => { const rs = te.recs.filter((r) => r.line === l); return { line: l, n: rs.length, pm: +(rs.reduce((a, r) => a + r.p, 0) / rs.length).toFixed(4), hit: +(rs.reduce((a, r) => a + r.y, 0) / rs.length).toFixed(4) }; });
  const gain = tb.ll - te.ll; const pass = err <= 0.02 && gain > 0;
  out[kind] = { k: best.k, r: isFinite(best.r) ? best.r : null, llTrain: +best.ll.toFixed(5), llTest: +te.ll.toFixed(5), llBase: +tb.ll.toFixed(5), gain: +gain.toFixed(5), calErr: err, bins: b, perLine, pass };
  console.log(`${kind}: k ${best.k}, r ${best.r}; Test Log-Loss ${te.ll.toFixed(5)} gegen Ligaschnitt ${tb.ll.toFixed(5)} (Gewinn ${gain.toFixed(5)}), Kalibrierfehler ${(err * 100).toFixed(2)} pp → ${pass ? "EINBAUEN" : "WEGLASSEN"}`);
  for (const x of b) console.log(`   ${Math.round(x.lo * 100)}–${Math.round(x.hi * 100)} %: n ${x.n}, vorhergesagt ${(x.pm * 100).toFixed(1)} %, Treffer ${(x.hit * 100).toFixed(1)} %`);
  for (const x of perLine) console.log(`   Linie ${x.line}: n ${x.n}, Ø vorhergesagt ${(x.pm * 100).toFixed(1)} %, Treffer ${(x.hit * 100).toFixed(1)} %`);
}
fs.writeFileSync(path.join(ROOT, "data/extra_bt.json"), JSON.stringify(out)); console.log(`${games.length} Spiele (Training ${train.length}, Test ${test.length}) → data/extra_bt.json`);
