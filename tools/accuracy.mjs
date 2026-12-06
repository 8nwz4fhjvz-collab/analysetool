// Genauigkeit: Diagnose und Verbesserungsversuche auf Out-of-sample-Daten (Walk-forward), ohne Datenleck.
// Fußball: football-data (Eröffnungskurse 1X2, Über/Unter 2,5), Modell walk-forward (Dixon-Coles, M.backtest). NFL: nflverse games.csv (Schlusslinien).
// Jede Stellschraube wird nur auf Spielen VOR dem jeweiligen Spiel gefittet (Neufit alle 28 Tage); bewertet wird der Testzeitraum (letzte 40 % der Tage).
// Aufruf: node tools/accuracy.mjs [--decay]  → schreibt data/accuracy.json und gibt eine Übersicht aus.
import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
import * as M from "../js/model.js"; import * as LV from "../js/live.js"; import * as C from "../js/calc.js"; import * as TU from "../js/tune.js";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."); const RAW = path.join(ROOT, "pipeline/data/raw");
const t0 = Date.now(); const OUT = { generatedAt: new Date().toISOString() }; const log = (...a) => console.log(...a);
const EPS = 1e-9, LL = (p) => -Math.log(Math.max(EPS, p)), r4 = (x) => (x === null || x === undefined ? null : Math.round(x * 1e4) / 1e4);
const llBin = (p, y) => LL(y ? p : 1 - p), brBin = (p, y) => (p - y) ** 2;
const ll3 = (p, o) => LL(p[o]), br3 = (p, o) => p.reduce((s, x, k) => s + (x - (o === k ? 1 : 0)) ** 2, 0);
const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
const logit = (p) => Math.log(Math.max(EPS, p) / Math.max(EPS, 1 - p)), sig = (x) => 1 / (1 + Math.exp(-x));
/** Rolling-Fit: fit(rowsBefore) → θ alle `every` Tage neu; apply(row, θ) → Vorhersage. Liefert Vorhersagen für alle Zeilen ab `from`. */
function rolling(rows, from, every, fit, apply) { let th = null, next = -Infinity; const out = []; let i0 = 0;
  for (let i = 0; i < rows.length; i++) { const r = rows[i]; if (r.day < from) continue; if (r.day >= next) { while (i0 < rows.length && rows[i0].day < r.day) i0++; th = fit(rows.slice(0, i0)); next = r.day + every; } out.push({ r, q: apply(r, th) }); } return out; }
const grid1 = (lo, hi, st, loss) => { let b = lo, bl = Infinity; for (let x = lo; x <= hi + 1e-9; x += st) { const l = loss(x); if (l < bl) { bl = l; b = x; } } return Math.round(b * 1e4) / 1e4; };
const calib = (ps, ys, edges = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1.0001]) => { const out = []; for (let i = 0; i < edges.length - 1; i++) { const idx = ps.map((p, k) => [p, k]).filter(([p]) => p >= edges[i] && p < edges[i + 1]); if (idx.length < 20) continue; out.push({ lo: edges[i], hi: Math.min(1, edges[i + 1]), n: idx.length, pm: r4(mean(idx.map(([p]) => p))), hit: r4(mean(idx.map(([, k]) => ys[k]))) }); } return out; };
const ece = (bins) => { const n = bins.reduce((a, b) => a + b.n, 0); return n ? r4(bins.reduce((a, b) => a + b.n * Math.abs(b.hit - b.pm), 0) / n) : null; };

/* ============================ Fußball ============================ */
function loadFb() {
  const byLg = {}; const ouIdx = new Map();
  for (const f of fs.readdirSync(RAW).filter((f) => /^fd(bt)?_[A-Z0-9]+_\d{4}\.csv$/.test(f))) { const lg = f.match(/_([A-Z0-9]+)_/)[1];
    for (const r of LV.parseCsv(fs.readFileSync(path.join(RAW, f), "utf8"))) { if (r.FTHG === undefined || r.FTHG === "") continue; const dm = String(r.Date || "").split("/").map(Number); if (dm.length < 3) continue; const day = Date.UTC(dm[2] < 100 ? 2000 + dm[2] : dm[2], dm[1] - 1, dm[0]) / 864e5;
      const col = (ks) => { const o = ks.map((k) => +r[k]); return o.every((x) => x > 1) ? o : null; }; const od = col(["PSH", "PSD", "PSA"]) || col(["AvgH", "AvgD", "AvgA"]); const ou = col(["Avg>2.5", "Avg<2.5"]) || col(["B365>2.5", "B365<2.5"]);
      (byLg[lg] = byLg[lg] || []).push({ day, h: r.HomeTeam, a: r.AwayTeam, hg: +r.FTHG, ag: +r.FTAG, odds: od || [] }); ouIdx.set(lg + "|" + day + "|" + r.HomeTeam + "|" + r.AwayTeam, ou); } }
  return { byLg, ouIdx };
}
function fbRows(half, k) {
  const cache = path.join(ROOT, `pipeline/work/acc_fb_${half}_${k}.json`); if (fs.existsSync(cache) && !process.argv.includes("--fresh")) return JSON.parse(fs.readFileSync(cache, "utf8"));
  const { byLg, ouIdx } = loadFb(); const rows = [];
  for (const lg of Object.keys(byLg)) { const ms = byLg[lg].sort((a, b) => a.day - b.day); if (ms.length < 200) continue;
    // Ruhetage je Team (nur Ligaspiele dieser Datei; Pokal fehlt) und Spiele je Team vor dem Spiel (Aufsteiger/neue Teams)
    const last = {}, cnt = {}; const rest = ms.map((m) => { const rh = last[m.h] !== undefined ? m.day - last[m.h] : null, ra = last[m.a] !== undefined ? m.day - last[m.a] : null; const nh = cnt[m.h] || 0, na = cnt[m.a] || 0; last[m.h] = last[m.a] = m.day; cnt[m.h] = nh + 1; cnt[m.a] = na + 1; return { rh, ra, nh, na }; });
    const restOf = new Map(ms.map((m, i) => [m.day + "|" + m.h + "|" + m.a, rest[i]]));
    for (const b of M.backtest(ms, half, k, Math.max(60, Math.round(ms.length * 0.35)), 9)) { if (!b.mk) continue; const ou = ouIdx.get(lg + "|" + b.day + "|" + b.h + "|" + b.a); const rs = restOf.get(b.day + "|" + b.h + "|" + b.a) || {};
      rows.push({ lg, day: b.day, p: b.p.map(r4), mk: b.mk.map(r4), o: b.o, lh: r4(b.lh), la: r4(b.la), rho: b.rho, hg: b.hg, ag: b.ag, ou: ou ? M.devigProp(ou).map(r4) : null, rh: rs.rh, ra: rs.ra, nh: rs.nh, na: rs.na }); } }
  rows.sort((a, b) => a.day - b.day); fs.mkdirSync(path.dirname(cache), { recursive: true }); fs.writeFileSync(cache, JSON.stringify(rows)); return rows;
}
/** Über-2,5-Chance aus Lambdas, 1X2 umgewichtet wie in der App (rescaleGrid auf das gemischte 1X2). sc: Faktor auf beide Lambdas. */
const overOf = (r, q, sc = 1) => M.overP(M.rescaleGrid(M.grid(r.lh * sc, r.la * sc, r.rho), q), 2.5);
const bttsOf = (r, q, sc = 1) => M.bttsP(M.rescaleGrid(M.grid(r.lh * sc, r.la * sc, r.rho), q));
/** Faktor auf die Lambdas, sodass P(Über 2,5) = Ziel (Bisektion). */
function scaleFor(r, q, target) { let lo = 0.4, hi = 2.2; for (let i = 0; i < 26; i++) { const m = (lo + hi) / 2; if (overOf(r, q, m) < target) lo = m; else hi = m; } return (lo + hi) / 2; }
const blend = (r, w) => r.p.map((x, i) => w * x + (1 - w) * r.mk[i]);
const drawK = (q, k) => { const z = [q[0], q[1] * k, q[2]]; const s = z[0] + z[1] + z[2]; return z.map((x) => x / s); };
function fbStudy(rows, label) {
  const days = [...new Set(rows.map((r) => r.day))].sort((a, b) => a - b); const cut = days[Math.floor(days.length * 0.6)]; const test = rows.filter((r) => r.day >= cut);
  const W0 = C.FB_BLEND.w; const res = { label, n: rows.length, test: test.length, cut };
  const s3 = (pairs) => ({ n: pairs.length, ll: r4(mean(pairs.map(({ r, q }) => ll3(q, r.o)))), brier: r4(mean(pairs.map(({ r, q }) => br3(q, r.o)))) });
  const sB = (pairs, y) => ({ n: pairs.length, ll: r4(mean(pairs.map(({ r, q }) => llBin(q, y(r))))), brier: r4(mean(pairs.map(({ r, q }) => brBin(q, y(r))))) });
  // --- 1X2 ---
  const P = (f) => test.map((r) => ({ r, q: f(r) }));
  res.x12 = { model: s3(P((r) => r.p)), market: s3(P((r) => r.mk)), current: s3(P((r) => blend(r, W0))) };
  const fitW = (past) => (past.length < 300 ? W0 : grid1(0, 0.5, 0.025, (w) => past.reduce((s, r) => s + ll3(blend(r, w), r.o), 0)));
  const rw = rolling(rows, cut, 28, fitW, (r, w) => blend(r, w)); res.x12.blendRolling = { ...s3(rw), wLast: fitW(rows.filter((r) => r.day < days[days.length - 1])) };
  const fitD = (past) => { if (past.length < 300) return { w: W0, k: 1 }; const w = fitW(past); return { w, k: grid1(0.85, 1.2, 0.01, (k) => past.reduce((s, r) => s + ll3(drawK(blend(r, w), k), r.o), 0)) }; };
  const rd = rolling(rows, cut, 28, fitD, (r, t) => drawK(blend(r, t.w), t.k)); res.x12.drawRolling = { ...s3(rd), kLast: fitD(rows).k };
  const fitL = (past) => { const g = fitW(past); const by = {}; for (const lg of new Set(past.map((r) => r.lg))) { const pl = past.filter((r) => r.lg === lg); by[lg] = pl.length < 150 ? g : grid1(0, 0.5, 0.025, (w) => pl.reduce((s, r) => s + ll3(blend(r, w), r.o), 0) + 30 * ((w - g) / 0.1) ** 2); } return { g, by }; };
  const rl = rolling(rows, cut, 28, fitL, (r, t) => blend(r, t.by[r.lg] !== undefined ? t.by[r.lg] : t.g)); res.x12.leagueRolling = s3(rl);
  // Platt je Ausgang auf logit(Mischung) (Temperatur + Achsenabschnitt), dann normiert
  const fitP = (past) => { if (past.length < 500) return null; const w = fitW(past); const out = []; for (let k = 0; k < 3; k++) { let best = [1, 0], bl = Infinity; for (let a = 0.8; a <= 1.2001; a += 0.02) for (let b = -0.2; b <= 0.2001; b += 0.02) { let l = 0; for (const r of past) { const q = blend(r, w)[k]; l += llBin(sig(a * logit(q) + b), r.o === k); } if (l < bl) { bl = l; best = [a, b]; } } out.push(best); } return { w, ab: out }; };
  const plattApply = (r, t) => { if (!t) return blend(r, W0); const q = blend(r, t.w).map((x, k) => sig(t.ab[k][0] * logit(x) + t.ab[k][1])); const s = q[0] + q[1] + q[2]; return q.map((x) => x / s); };
  const rp = rolling(rows, cut, 56, fitP, plattApply); res.x12.plattRolling = s3(rp);
  // Ruhetage: Faktor auf die Heimchance (logit) je Tag Ruhe-Differenz (gedeckelt ±7)
  const rdiff = (r) => (r.rh !== null && r.ra !== null ? Math.max(-7, Math.min(7, r.rh - r.ra)) : 0);
  const restQ = (r, w, c) => { const q = blend(r, w); const z = [sig(logit(q[0]) + c * rdiff(r)), q[1], sig(logit(q[2]) - c * rdiff(r))]; const s = z[0] + z[1] + z[2]; return z.map((x) => x / s); };
  const fitR = (past) => { const w = fitW(past); return { w, c: past.length < 500 ? 0 : grid1(-0.03, 0.03, 0.0025, (c) => past.reduce((s, r) => s + ll3(restQ(r, w, c), r.o), 0)) }; };
  const rr = rolling(rows, cut, 28, fitR, (r, t) => restQ(r, t.w, t.c)); res.x12.restRolling = { ...s3(rr), cLast: fitR(rows).c };
  // --- Über/Unter 2,5 ---
  const tOu = test.filter((r) => r.ou); const yO = (r) => (r.hg + r.ag > 2.5 ? 1 : 0); const PO = (f) => tOu.map((r) => ({ r, q: f(r) }));
  res.ou = { model: sB(PO((r) => overOf(r, blend(r, W0))), yO), market: sB(PO((r) => r.ou[0]), yO) };
  const ouRows = rows.filter((r) => r.ou); for (const r of ouRows) r._po = overOf(r, blend(r, W0));
  const fitO = (past) => (past.length < 300 ? 0.5 : grid1(0, 1, 0.025, (w) => past.reduce((s, r) => s + llBin(w * r._po + (1 - w) * r.ou[0], yO(r)), 0)));
  const ro = rolling(ouRows, cut, 28, fitO, (r, w) => w * r._po + (1 - w) * r.ou[0]); res.ou.blendRolling = { ...sB(ro, yO), wLast: fitO(ouRows) };
  // Wirkung auf „beide treffen“ (kein Marktpreis): Lambdas so skalieren, dass Über 2,5 der gemischten Chance entspricht
  const yB = (r) => (r.hg > 0 && r.ag > 0 ? 1 : 0); const wO = res.ou.blendRolling.wLast;
  const btBase = PO((r) => bttsOf(r, blend(r, W0))), btScaled = ro.map(({ r, q }) => ({ r, q: bttsOf(r, blend(r, W0), scaleFor(r, blend(r, W0), q)) }));
  res.btts = { model: sB(btBase, yB), scaledToOu: sB(btScaled, yB), calModel: calib(btBase.map((x) => x.q), btBase.map((x) => yB(x.r))), calScaled: calib(btScaled.map((x) => x.q), btScaled.map((x) => yB(x.r))) };
  // Über 1,5 / 3,5 aus dem skalierten Gitter (kein Marktpreis): Kalibrierung vorher/nachher
  const ovL = (r, q, sc, L) => M.overP(M.rescaleGrid(M.grid(r.lh * sc, r.la * sc, r.rho), q), L);
  for (const L of [1.5, 3.5]) { const y = (r) => (r.hg + r.ag > L ? 1 : 0); const a = PO((r) => ovL(r, blend(r, W0), 1, L)), b = ro.map(({ r, q }) => ({ r, q: ovL(r, blend(r, W0), scaleFor(r, blend(r, W0), q), L) }));
    res["over" + L] = { model: sB(a, y), scaledToOu: sB(b, y), eceModel: ece(calib(a.map((x) => x.q), a.map((x) => y(x.r)))), eceScaled: ece(calib(b.map((x) => x.q), b.map((x) => y(x.r)))) }; }
  // --- Diagnose: Kalibrierung je Ausgang, Liga, Aufsteiger/neue Teams ---
  const cur = test.map((r) => blend(r, W0)); res.diag = { home: calib(cur.map((q) => q[0]), test.map((r) => (r.o === 0 ? 1 : 0))), draw: calib(cur.map((q) => q[1]), test.map((r) => (r.o === 1 ? 1 : 0))), away: calib(cur.map((q) => q[2]), test.map((r) => (r.o === 2 ? 1 : 0))),
    over: calib(tOu.map((r) => r._po), tOu.map(yO)), overMarket: calib(tOu.map((r) => r.ou[0]), tOu.map(yO)), modelHome: calib(test.map((r) => r.p[0]), test.map((r) => (r.o === 0 ? 1 : 0))) };
  res.diag.leagues = [...new Set(test.map((r) => r.lg))].map((lg) => { const t = test.filter((r) => r.lg === lg); return { lg, n: t.length, llModel: r4(mean(t.map((r) => ll3(r.p, r.o)))), llMarket: r4(mean(t.map((r) => ll3(r.mk, r.o)))), llCur: r4(mean(t.map((r) => ll3(blend(r, W0), r.o)))) }; }).sort((a, b) => b.n - a.n);
  const newT = test.filter((r) => Math.min(r.nh || 0, r.na || 0) < 8); res.diag.newTeams = { n: newT.length, goalDiffModel: r4(mean(newT.map((r) => r.lh - r.la))), goalDiffReal: r4(mean(newT.map((r) => r.hg - r.ag))), llModel: r4(mean(newT.map((r) => ll3(r.p, r.o)))), llMarket: r4(mean(newT.map((r) => ll3(r.mk, r.o)))) };
  const totModel = mean(tOu.map((r) => r.lh + r.la)), totReal = mean(tOu.map((r) => r.hg + r.ag)); res.diag.goals = { model: r4(totModel), real: r4(totReal), overModel: r4(mean(tOu.map((r) => r._po))), overMarket: r4(mean(tOu.map((r) => r.ou[0]))), overReal: r4(mean(tOu.map(yO))) };
  return res;
}

/* ============================ NFL ============================ */
function nflRows() {
  const G = LV.parseCsv(fs.readFileSync(path.join(RAW, "games.csv"), "utf8")); const rows = TU.nflTuneRows(G, 2019);
  // QB-Wechsel: Starter anders als im letzten Spiel derselben Saison (nur für die Diagnose)
  const last = {}; const all = G.filter((g) => g.home_score !== "" && +g.season >= 2015).sort((a, b) => (a.gameday < b.gameday ? -1 : 1)); const qbc = new Map();
  for (const g of all) { const y = +g.season; const ch = (t, id) => (last[y + t] && id && last[y + t] !== id ? 1 : 0); qbc.set(g.gameday + "|" + g.home_team, [ch(g.home_team, g.home_qb_id), ch(g.away_team, g.away_qb_id)]); last[y + g.home_team] = g.home_qb_id; last[y + g.away_team] = g.away_qb_id; }
  for (const r of rows) { const iso = new Date(r.day * 864e5).toISOString().slice(0, 10); const q = qbc.get(iso + "|" + r.home_team) || [0, 0]; r.qh = q[0]; r.qa = q[1]; }
  return rows;
}
function nflStudy(rows) {
  const days = [...new Set(rows.map((r) => r.day))].sort((a, b) => a - b); const cut = days[Math.floor(days.length * 0.6)]; const test = rows.filter((r) => r.day >= cut);
  const B = C.NFL_BLEND, SD = 13.5, SDT = 13; const res = { n: rows.length, test: test.length, cut };
  const pWin = (m, sd) => { const ps = M.marginPmf(m, sd, true); let w = 0, l = 0; for (const o of ps) { if (o.k > 0) w += o.p; else if (o.k < 0) l += o.p; } return w / (w + l); };
  const pCov = (m, line, sd) => { const ps = M.marginPmf(m, sd, true); let w = 0, l = 0; for (const o of ps) { const d = o.k - line; if (d > 1e-9) w += o.p; else if (d < -1e-9) l += o.p; } return w / (w + l); };
  const pOv = (t, L, sd) => { const ps = M.totPmf(t, sd); let w = 0, l = 0; for (const o of ps) { if (o.k > L + 1e-9) w += o.p; else if (o.k < L - 1e-9) l += o.p; } return w / (w + l); };
  const yW = (r) => (r.hs > r.as ? 1 : r.hs < r.as ? 0 : null), yC = (r) => (r.hs - r.as > r.line ? 1 : r.hs - r.as < r.line ? 0 : null), yO = (r) => (r.hs + r.as > r.tot ? 1 : r.hs + r.as < r.tot ? 0 : null);
  const sc = (pairs, y) => { const ps = pairs.filter(({ r }) => y(r) !== null); return { n: ps.length, ll: r4(mean(ps.map(({ r, q }) => llBin(q, y(r))))), brier: r4(mean(ps.map(({ r, q }) => brBin(q, y(r))))) }; };
  const mOf = (r, w, adj = 0) => w * r.elo + (1 - w) * r.line + adj, tOf = (r, w) => w * r.tm + (1 - w) * r.tot;
  const W = (f, y, set = test) => sc(set.map((r) => ({ r, q: f(r) })), y);
  res.win = { current: W((r) => pWin(mOf(r, B.spread), SD), yW), market: W((r) => r.mlH, yW), lineOnly: W((r) => pWin(r.line, SD), yW) };
  res.cover = { current: W((r) => pCov(mOf(r, B.spread), r.line, SD), yC), market: W((r) => r.covP || 0.5, yC) };
  res.over = { current: W((r) => pOv(tOf(r, B.total), r.tot, SDT), yO), market: W((r) => r.ovP || 0.5, yO) };
  // Rolling: Mischgewicht Spread, Streuung (SD), Heimvorteil-Korrektur, Ruhetage/Bye, QB-Wechsel
  const fitWS = (past) => (past.length < 300 ? { w: B.spread, sd: SD } : (() => { const w = grid1(0, 0.5, 0.025, (w) => past.reduce((s, r) => { const y = yW(r); return y === null ? s : s + llBin(pWin(mOf(r, w), SD), y); }, 0)); const sd = grid1(11.5, 15.5, 0.25, (sd) => past.reduce((s, r) => { const y = yW(r); return y === null ? s : s + llBin(pWin(mOf(r, w), sd), y); }, 0)); return { w, sd }; })());
  const rws = rolling(rows, cut, 28, fitWS, (r, t) => pWin(mOf(r, t.w), t.sd)); res.win.blendSdRolling = { ...sc(rws, yW), last: fitWS(rows) };
  const feat = (r) => ({ rest: Math.max(-7, Math.min(7, r.restH - r.restA)), bye: (r.restH >= 13 ? 1 : 0) - (r.restA >= 13 ? 1 : 0), qb: r.qh - r.qa });
  // Regressionsansatz: Residuum (echte Marge − Mischmarge) auf Merkmale, Kleinste Quadrate mit Ridge, nur vergangene Spiele
  const fitF = (past) => { const base = fitWS(past); if (past.length < 400) return { ...base, b: [0, 0, 0] }; const X = past.map(feat), y = past.map((r) => r.hs - r.as - mOf(r, base.w)); const k = ["rest", "bye", "qb"]; const A = k.map((a) => k.map((b) => X.reduce((s, x) => s + x[a] * x[b], 0) + (a === b ? 200 : 0))); const v = k.map((a) => X.reduce((s, x, i) => s + x[a] * y[i], 0)); return { ...base, b: solve(A, v) }; };
  const adjOf = (r, t) => { const f = feat(r); return t.b[0] * f.rest + t.b[1] * f.bye + t.b[2] * f.qb; };
  const rf = rolling(rows, cut, 28, fitF, (r, t) => pWin(mOf(r, t.w, adjOf(r, t)), t.sd)); const fl = fitF(rows); res.win.featuresRolling = { ...sc(rf, yW), coef: { rest: r4(fl.b[0]), bye: r4(fl.b[1]), qbChange: r4(fl.b[2]) } };
  const rfc = rolling(rows, cut, 28, fitF, (r, t) => pCov(mOf(r, t.w, adjOf(r, t)), r.line, t.sd)); res.cover.featuresRolling = sc(rfc, yC);
  const rcs = rolling(rows, cut, 28, fitWS, (r, t) => pCov(mOf(r, t.w), r.line, t.sd)); res.cover.blendSdRolling = sc(rcs, yC);
  // Heimvorteil je Saison: mittleres Residuum der laufenden Saison (geschrumpft) auf die Marge
  const fitH = (past) => { const base = fitWS(past); if (!past.length) return { ...base, h: 0, season: null }; const s = past[past.length - 1].season; const ps = past.filter((r) => r.season === s && !r.neutral); const res_ = ps.map((r) => r.hs - r.as - mOf(r, base.w)); return { ...base, h: res_.length ? res_.reduce((a, x) => a + x, 0) / (res_.length + 60) : 0, season: s }; };
  const rh = rolling(rows, cut, 7, fitH, (r, t) => pWin(mOf(r, t.w, r.season === t.season && !r.neutral ? t.h : 0), t.sd)); res.win.hfaSeasonRolling = sc(rh, yW);
  const fitT = (past) => (past.length < 300 ? { w: B.total, sd: SDT } : (() => { const w = grid1(0, 0.5, 0.025, (w) => past.reduce((s, r) => { const y = yO(r); return y === null ? s : s + llBin(pOv(tOf(r, w), r.tot, SDT), y); }, 0)); const sd = grid1(10, 16, 0.5, (sd) => past.reduce((s, r) => { const y = yO(r); return y === null ? s : s + llBin(pOv(tOf(r, w), r.tot, sd), y); }, 0)); return { w, sd }; })());
  const rt = rolling(rows, cut, 28, fitT, (r, t) => pOv(tOf(r, t.w), r.tot, t.sd)); res.over.blendSdRolling = { ...sc(rt, yO), last: fitT(rows) };
  // Wind auf Totals (Wetter ist in der App schon drin: hier nur Prüfung des Restfehlers)
  const windy = test.filter((r) => r.wind !== null && r.wind >= 15 && r.roof !== "dome" && r.roof !== "closed"); res.diag = { windy: { n: windy.length, totalResid: r4(mean(windy.map((r) => r.hs + r.as - r.tot))) }, all: { totalResid: r4(mean(test.map((r) => r.hs + r.as - r.tot))), marginResid: r4(mean(test.map((r) => r.hs - r.as - r.line))) },
    winCal: calib(test.map((r) => pWin(mOf(r, B.spread), SD)), test.map((r) => yW(r) ?? 0.5)), byes: { n: test.filter((r) => feat(r).bye !== 0).length, resid: r4(mean(test.filter((r) => feat(r).bye !== 0).map((r) => (r.hs - r.as - r.line) * feat(r).bye))) }, qbChange: { n: test.filter((r) => feat(r).qb !== 0).length, resid: r4(mean(test.filter((r) => feat(r).qb !== 0).map((r) => (r.hs - r.as - r.line) * feat(r).qb))) } };
  return res;
}
function solve(A, b) { const n = b.length; const M_ = A.map((r, i) => [...r, b[i]]); for (let i = 0; i < n; i++) { let p = i; for (let k = i + 1; k < n; k++) if (Math.abs(M_[k][i]) > Math.abs(M_[p][i])) p = k; [M_[i], M_[p]] = [M_[p], M_[i]]; for (let k = i + 1; k < n; k++) { const f = M_[k][i] / M_[i][i]; for (let j = i; j <= n; j++) M_[k][j] -= f * M_[i][j]; } } const x = new Array(n).fill(0); for (let i = n - 1; i >= 0; i--) { let s = M_[i][n]; for (let j = i + 1; j < n; j++) s -= M_[i][j] * x[j]; x[i] = s / M_[i][i]; } return x; }


/* ============================ Eingebaute Fassung (js/tune.js), Walk-forward vorher/nachher ============================ */
function deployedFb(rows) {
  const days = [...new Set(rows.map((r) => r.day))].sort((a, b) => a - b); const cut = days[Math.floor(days.length * 0.6)];
  const yO = (r) => (r.hg + r.ag > 2.5 ? 1 : 0); for (const r of rows) { r._po = overOf(r, blend(r, TU.TUNE0.fb.w)); }
  const fitRow = (r) => ({ p: r.p, mk: r.mk, o: r.o, po: r.ou ? r._po : null, pk: r.ou ? r.ou[0] : null, y: yO(r) });
  const pred = (r, t) => { const q = TU.applyFb(r.p, r.mk, t); const q0 = TU.applyFb(r.p, r.mk, TU.TUNE0.fb); const po = overOf(r, q); const tg = r.ou ? TU.ouTarget(po, r.ou[0], t) : po; const sc = r.ou && t.wOu < 1 ? TU.lambdaScale(r.lh, r.la, r.rho, q, 2.5, tg) : 1; const g = M.rescaleGrid(M.grid(r.lh * sc, r.la * sc, r.rho), q);
    return { q, o25: M.overP(g, 2.5), o15: M.overP(g, 1.5), o35: M.overP(g, 3.5), bt: M.bttsP(g), q0 }; };
  const base = rows.filter((r) => r.day >= cut).map((r) => ({ r, q: pred(r, TU.TUNE0.fb) }));
  const fits = []; const tuned = rolling(rows, cut, 28, (past) => { const f = TU.fitFb(past.map(fitRow)); fits.push({ day: past.length ? past[past.length - 1].day : null, w: f.w, wOu: f.wOu, platt: f.platt }); return f; }, (r, t) => pred(r, t));
  const m = (set) => { const ys = { x: (r) => r.o, o25: yO, o15: (r) => (r.hg + r.ag > 1.5 ? 1 : 0), o35: (r) => (r.hg + r.ag > 3.5 ? 1 : 0), bt: (r) => (r.hg > 0 && r.ag > 0 ? 1 : 0) }; const o = { n: set.length, x12: { ll: r4(mean(set.map(({ r, q }) => ll3(q.q, r.o)))), brier: r4(mean(set.map(({ r, q }) => br3(q.q, r.o)))) } };
    for (const k of ["o25", "o15", "o35", "bt"]) { const ps = set.map(({ q }) => q[k]), y = set.map(({ r }) => ys[k](r)); o[k] = { ll: r4(mean(ps.map((p, i) => llBin(p, y[i])))), brier: r4(mean(ps.map((p, i) => brBin(p, y[i])))), ece: ece(calib(ps, y)) }; }
    const hp = set.map(({ q }) => Math.max(...q.q)), hy = set.map(({ r, q }) => (q.q.indexOf(Math.max(...q.q)) === r.o ? 1 : 0)); o.favEce = ece(calib(hp, hy)); return o; };
  const mk = rows.filter((r) => r.day >= cut).map((r) => ({ r, q: { q: r.mk, o25: r.ou ? r.ou[0] : 0.5, o15: 0.5, o35: 0.5, bt: 0.5 } }));
  return { cut, before: m(base), after: m(tuned), market: { x12: m(mk).x12, o25: m(mk.filter(({ r }) => r.ou)).o25 }, fits: fits.slice(-3), last: TU.fitFb(rows.map(fitRow)) };
}
function deployedNfl(rows) {
  const days = [...new Set(rows.map((r) => r.day))].sort((a, b) => a - b); const cut = days[Math.floor(days.length * 0.6)];
  const pA = (pmf, L) => { let w = 0, l = 0; for (const o of pmf) { if (o.k > L + 1e-9) w += o.p; else if (o.k < L - 1e-9) l += o.p; } return w / (w + l); }; const off = [-7.5, -3.5, 3.5, 7.5];
  const pred = (r, t) => { const m = t.wS * r.elo + (1 - t.wS) * r.line, tt = t.wT * r.tm + (1 - t.wT) * r.tot; const pm = M.marginPmf(m, t.sdM, true), pt = M.totPmf(tt, t.sdT);
    return { win: TU.nflWin(m, t.sdW), cov: pA(pm, r.line), ov: pA(pt, r.tot), alt: off.map((d) => pA(pm, Math.round(r.line) + d)), altT: off.map((d) => pA(pt, Math.round(r.tot) + d)) }; };
  const m = (set) => { const s = (f, y) => { const ps = [], ys = []; for (const x of set) { const v = f(x), yy = y(x.r); if (yy === null) continue; ps.push(v); ys.push(yy); } return { n: ps.length, ll: r4(mean(ps.map((p, i) => llBin(p, ys[i])))), brier: r4(mean(ps.map((p, i) => brBin(p, ys[i])))), ece: ece(calib(ps, ys)) }; };
    const alt = (key, val) => { const ps = [], ys = []; for (const { r, q } of set) off.forEach((d, j) => { const L = Math.round(r[key]) + d, v = val(r); ps.push(q[key === "line" ? "alt" : "altT"][j]); ys.push(v > L ? 1 : 0); }); return { n: ps.length, ll: r4(mean(ps.map((p, i) => llBin(p, ys[i])))), brier: r4(mean(ps.map((p, i) => brBin(p, ys[i])))), ece: ece(calib(ps, ys)) }; };
    return { win: s((x) => x.q.win, (r) => (r.hs > r.as ? 1 : r.hs < r.as ? 0 : null)), cover: s((x) => x.q.cov, (r) => (r.hs - r.as > r.line ? 1 : r.hs - r.as < r.line ? 0 : null)), over: s((x) => x.q.ov, (r) => (r.hs + r.as > r.tot ? 1 : r.hs + r.as < r.tot ? 0 : null)), altSpread: alt("line", (r) => r.hs - r.as), altTotal: alt("tot", (r) => r.hs + r.as) }; };
  const base = rows.filter((r) => r.day >= cut).map((r) => ({ r, q: pred(r, TU.TUNE0.nfl) })); const tuned = rolling(rows, cut, 28, (past) => TU.fitNfl(past), pred);
  const mkt = rows.filter((r) => r.day >= cut && r.mlH).map((r) => ({ r, q: { win: r.mlH, cov: r.covP || 0.5, ov: r.ovP || 0.5, alt: [0.5, 0.5, 0.5, 0.5], altT: [0.5, 0.5, 0.5, 0.5] } }));
  return { cut, before: m(base), after: m(tuned), market: (({ win, cover, over }) => ({ win, cover, over }))(m(mkt)), last: TU.fitNfl(rows) };
}

/* ============================ Lauf ============================ */
const fb = fbRows(300, 6); OUT.fb = process.argv.includes("--quick") ? null : fbStudy(fb, "Zeitzerfall 300 Tage, Schrumpfung 6");
if (process.argv.includes("--decay")) { OUT.decay = []; for (const [h, k] of [[200, 6], [450, 6], [300, 3], [300, 10]]) { const rs = fbRows(h, k); const days = [...new Set(rs.map((r) => r.day))].sort((a, b) => a - b); const cut = days[Math.floor(days.length * 0.6)]; const t = rs.filter((r) => r.day >= cut);
  OUT.decay.push({ half: h, k, n: t.length, llModel: r4(mean(t.map((r) => ll3(r.p, r.o)))), llBlend: r4(mean(t.map((r) => ll3(blend(r, C.FB_BLEND.w), r.o)))) }); }
  const t = fb.filter((r) => r.day >= OUT.fb.cut); OUT.decay.unshift({ half: 300, k: 6, n: t.length, llModel: r4(mean(t.map((r) => ll3(r.p, r.o)))), llBlend: r4(mean(t.map((r) => ll3(blend(r, C.FB_BLEND.w), r.o)))) }); }
const NR = nflRows(); OUT.nfl = process.argv.includes("--quick") ? null : nflStudy(NR); OUT.deployed = { fb: deployedFb(fb), nfl: deployedNfl(NR) };
fs.writeFileSync(path.join(ROOT, "data/accuracy.json"), JSON.stringify(OUT));
const pr = (o) => JSON.stringify(o, (k, v) => (Array.isArray(v) && v.length > 6 && typeof v[0] === "object" ? undefined : v));
if (OUT.fb) { log("FB 1X2", pr(OUT.fb.x12)); log("FB OU", pr(OUT.fb.ou)); log("FB BTTS", pr({ model: OUT.fb.btts.model, scaled: OUT.fb.btts.scaledToOu })); log("FB O1.5", pr(OUT.fb["over1.5"])); log("FB O3.5", pr(OUT.fb["over3.5"]));
log("FB diag goals", pr(OUT.fb.diag.goals), "new", pr(OUT.fb.diag.newTeams)); log("FB home cal", pr(OUT.fb.diag.home)); log("FB draw cal", pr(OUT.fb.diag.draw)); log("FB over cal model", pr(OUT.fb.diag.over)); log("FB over cal market", pr(OUT.fb.diag.overMarket));
log("FB leagues", pr(OUT.fb.diag.leagues)); if (OUT.decay) log("Decay", pr(OUT.decay));
log("NFL win", pr(OUT.nfl.win)); log("NFL cover", pr(OUT.nfl.cover)); log("NFL over", pr(OUT.nfl.over)); log("NFL diag", pr(OUT.nfl.diag)); }
log("EINGEBAUT FB", JSON.stringify(OUT.deployed.fb)); log("EINGEBAUT NFL", JSON.stringify(OUT.deployed.nfl));
log(`fertig in ${Math.round((Date.now() - t0) / 1000)} s`);
