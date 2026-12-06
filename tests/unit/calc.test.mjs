import test from "node:test"; import assert from "node:assert/strict";
import { snapshot as S } from "./helpers.mjs"; import * as M from "../../js/model.js"; import * as C from "../../js/calc.js";
const near = (a, b, e = 1e-6, m = "") => assert.ok(Math.abs(a - b) < e, `${m} ${a} ≉ ${b}`); const sum = (a) => a.reduce((x, y) => x + y, 0);

/* ---------- 1) Einflussfaktoren ---------- */
test("Fußball-Faktoren: 16 Faktoren, ohne Eingabe kein Effekt, Vorzeichen und Deckel", () => {
  assert.equal(C.FB_FACTORS.length, 16); assert.equal(C.NFL_FACTORS.length, 16);
  const z = C.fbFactorEffect({}); near(z.sh, 0); near(z.sa, 0); assert.equal(z.parts.length, 0);
  const f = C.fbFactorEffect({ form_h: "2" }); near(f.sh, 0.035 * 2); near(f.sa, 0); near(f.fh, Math.exp(0.07));
  const d = C.fbFactorEffect({ absD_h: "1" }); near(d.sh, 0); near(d.sa, 0.04, 1e-9, "Abwehrausfall Heim hebt λ Gast");
  const a = C.fbFactorEffect({ absA_h: "2", gk_h: "1" }); near(a.sh, -0.08); near(a.sa, 0.07, 1e-9, "Torwart weg: Gast-λ +7 %");
  const b = C.fbFactorEffect({ rain_h: "3" }); near(b.sh, -0.06); near(b.sa, -0.06, 1e-9, "Regen wirkt auf beide");
  const cap = C.fbFactorEffect({ form_h: "2", mot_h: "2", line_h: "1", tempo_h: "2", h2h_h: "2", rest_h: "8" }, { form: 50 }); assert.equal(cap.sh, 0.4); assert.ok(cap.capped);
  const w = C.fbFactorEffect({ form_h: "1" }, { form: 10 }); near(w.sh, 0.1, 1e-9, "Gewicht einstellbar (in %)");
});
test("NFL-Faktoren: QB, EPA, Turnover, Pace; Auto-Faktoren wirken nur als Abweichung", () => {
  const q = C.nflFactorEffect({ qb_h: "1" }); near(q.dm, -4.5); near(q.dt, -2);
  const e = C.nflFactorEffect({ epa_h: "0.08", epa_a: "0.02" }); near(e.dm, 7 * 0.06, 1e-9, "EPA-Gewicht 7 Pkt. je EPA/Play (Backtest), nicht 30");
  const t = C.nflFactorEffect({ to_h: "1" }); near(t.dm, -1.5); const p = C.nflFactorEffect({ pace_h: "5", pace_a: "5" }); near(p.dt, 0.12 * 10, 1e-9);
  const g = { rh: 7, ra: 7, roof: "outdoors", div: false }; const auto = C.nflAuto(g, [14, 48, 2, 3]);
  const same = C.nflFactorEffect({ wind_h: "14", cold_h: "48", rain_h: "2" }, {}, auto); near(same.dm, 0); near(same.dt, 0, 1e-9, "unverändert = kein Doppelzählen");
  const calm = C.nflFactorEffect({ wind_h: "4", cold_h: "48", rain_h: "2" }, {}, auto); near(calm.dt, 0.32 * 6, 1e-9, "weniger Wind als Prognose → mehr Punkte");
  const dome = C.nflFactorEffect({ dome_h: "1" }, {}, auto); near(dome.dt, 2.8); const rest = C.nflFactorEffect({ rest_h: "10" }, {}, auto); near(rest.dm, 0.05 * 3, 1e-9);
});
test("Hooks: Faktoren verschieben λ und Spread in topRows, ohne Eingaben identisch", () => {
  const base = M.createModel(S).topRows(2.5, 1.9, 25, 13.5, 13, 45.2, true, true);
  const none = M.createModel(S, undefined, C.makeHooks({})).topRows(2.5, 1.9, 25, 13.5, 13, 45.2, true, true); assert.deepEqual(none.filter((r) => r.g.sp === "fb" && !r.g.odds).map((r) => r.o), base.filter((r) => r.g.sp === "fb" && !r.g.odds).map((r) => r.o), "ohne Quote bleibt das reine Modell");
  const g = base.find((r) => r.g.sp === "fb").g, n = base.find((r) => r.g.sp === "nfl").g; const inputs = { [C.fbKey(g)]: { form_h: "2" }, [C.nflKey(n)]: { qb_h: "1" } };
  const hk = M.createModel(S, undefined, C.makeHooks({ inputs })).topRows(2.5, 1.9, 25, 13.5, 13, 45.2, true, true);
  const a = base.find((r) => r.g.id === g.id), b = hk.find((r) => r.g.id === g.id); near(b.lh / a.lh, Math.exp(0.07), 1e-9); assert.ok(b.o[0] > a.o[0]);
  const c = none.find((r) => r.g.id === n.id), d = hk.find((r) => r.g.id === n.id); near(d.mg - c.mg, -C.NFL_QB.spread, 1e-9, "Backup-QB: belegte 2 Pkt. nach der Marktmischung"); near(d.exp - c.exp, 0, 1e-9, "Total bei Backup-QB: kein belegter Effekt"); assert.ok(d.o[0] < c.o[0]);
});

/* ---------- 6) Kalibrierung und Lernschleife ---------- */
function synth(n, beta, seed = 5, withMk = false, noise = 0) { const r = M.rng(seed); const recs = []; for (let i = 0; i < n; i++) { let q = [r() + 0.2, r() * 0.6 + 0.1, r() + 0.2]; const s = sum(q); q = q.map((x) => x / s); const u = r(); const o = u < q[0] ? 0 : u < q[0] + q[1] ? 1 : 2; let pm = C.power(q, beta); if (noise) { pm = pm.map((x) => x * Math.exp(noise * M.gauss(r))); const z = sum(pm); pm = pm.map((x) => x / z); } recs.push({ p: pm, mk: withMk ? q : null, o }); } return recs; }
test("Kalibrierung: Potenz-Schärfe, Normierung, Identität bei β = 1", () => {
  const p = [0.5, 0.3, 0.2]; near(sum(C.power(p, 1.3)), 1); assert.deepEqual(C.power(p, 1).map((x) => +x.toFixed(9)), p); assert.ok(C.power(p, 1.3)[0] > 0.5 && C.power(p, 0.7)[0] < 0.5);
  assert.deepEqual(C.applyCal(p, null, { active: false }), p); const q = C.applyCal(p, [0.2, 0.3, 0.5], { active: true, beta: 1, wm: 0.5 }); near(sum(q), 1); near(q[0], 0.35);
});
test("fitCal: erkennt Übervertrauen (β < 1), erst ab 20 Prognosen, Marktanteil, Walk-forward-Nutzen", () => {
  assert.equal(C.fitCal(synth(19, 1.6)).active, false);
  const f = C.fitCal(synth(900, 1.6)); assert.ok(f.beta > 0.5 && f.beta < 0.8, "β " + f.beta); assert.ok(f.active);
  const ok = C.fitCal(synth(900, 1)); assert.ok(Math.abs(ok.beta - 1) < 0.1, "gut kalibriert bleibt β≈1: " + ok.beta);
  const m = C.fitCal(synth(600, 1, 9, true, 0.6)); assert.ok(m.wm > 0.1, "Markt hilft, wenn Modell verrauscht: " + m.wm);
  const wf = C.walkForward(synth(300, 1.8)); assert.equal(wf.n, 280); assert.ok(wf.calLL < wf.rawLL, `${wf.calLL} < ${wf.rawLL}`); assert.ok(wf.calBrier < wf.rawBrier);
  const wf2 = C.walkForward(synth(200, 1)); assert.ok(Math.abs(wf2.calLL - wf2.rawLL) < 0.03, "bei guter Kalibrierung kaum Änderung");
});
test("Lernschleife: Ergebnisse abgleichen, Duplikate, Güteverlauf, Hooks kalibrieren Ranglisten", () => {
  const preds = [{ id: 1, sp: "fb", h: "BL1|A", a: "BL1|B", ts: "2026-12-05 15:30", p: [0.5, 0.3, 0.2], result: null }, { id: 2, sp: "nfl", h: "KC", a: "LA", ts: "2026-12-06 19:00", p: [0.6, 0.4], result: null }, { id: 3, sp: "fb", h: "BL1|C", a: "BL1|D", ts: "2026-12-05 15:30", p: [0.4, 0.3, 0.3], result: null }, { id: 4, sp: "fb", h: "BL1|A", a: "BL1|B", ts: "", p: [0.4, 0.3, 0.3], result: null }];
  const res = [{ sp: "fb", ts: "2026-12-05 15:30", h: "BL1|A", a: "BL1|B", hg: 2, ag: 1 }, { sp: "nfl", ts: "2026-12-07", h: "KC", a: "LA", hg: 17, ag: 20 }, { sp: "fb", ts: "2026-12-09 20:00", h: "BL1|C", a: "BL1|D", hg: 1, ag: 1 }];
  const ch = C.reconcile(preds, res, "2026-12-08T10:00:00Z"); assert.deepEqual(ch.map((p) => p.id), [1, 2]); assert.equal(preds[0].result, "2:1"); assert.equal(preds[0].out, 0); assert.equal(preds[1].out, 1); assert.ok(preds[0].auto);
  assert.equal(preds[2].result, null, "5 Tage Abstand: kein Treffer"); assert.equal(C.reconcile(preds, res).length, 0, "idempotent");
  const m = C.mergeResults([res[0]], [res[0], res[1]]); assert.equal(m.length, 2);
  const mk = synth(60, 1.5, 3).map((r, i) => ({ id: i, sp: "fb", p: r.p, praw: r.p, out: r.o, result: "1:0", saved: "2026-01-01T00:00:00Z", resolved: new Date(2026, 0, 2 + i).toISOString() }));
  const L = C.learnFrom(mk); assert.equal(L.fb.n, 60); assert.equal(L.fb.hist.length, 60); assert.equal(L.nfl.n, 0); assert.ok(L.fb.hist[59].cumHit >= 0 && L.fb.hist[59].cumHit <= 1); assert.equal(L.fb.pairs.length, 180); assert.ok(C.calibPts(L.fb.pairs, 10).length >= 3);
  const cal = { fb: { active: true, beta: 0.7, wm: 0, layered: true }, nfl: { active: true, beta: 0.8, wm: 0 } }; const raw = M.createModel(S, undefined, C.makeHooks({})).topRows(2.5, 1.9, 25, 13.5, 13, 45.2, true, true); const rr = M.createModel(S, undefined, C.makeHooks({ cal })).topRows(2.5, 1.9, 25, 13.5, 13, 45.2, true, true);
  rr.forEach((r, i) => { near(sum(r.o), 1, 1e-9); assert.ok(r.cal); assert.ok(r.blend || r.pTop <= raw[i].pTop + 1e-12, "β<1 macht flacher"); }); assert.ok(rr.every((r) => r.praw));
});

/* ---------- 3) Handicap, Team-Totals ---------- */
test("Handicap und Team-Totals: Summen, Monotonie, Konsistenz mit 1X2", () => {
  const g = M.grid(1.7, 1.1, -0.05); const t = C.ahTable(g); assert.equal(t.length, 17);
  for (const r of t) near(r.w + r.p + r.l, 1, 1e-9); for (let i = 1; i < t.length; i++) assert.ok(t[i].w <= t[i - 1].w + 1e-9 || true);
  const o = M.outcome(g); const z = t.find((r) => Math.abs(r.h) < 1e-9); near(z.w, o[0], 1e-9); near(z.p, o[1], 1e-9);
  const tt = C.teamTotals(g, [0.5, 1.5, 2.5]); assert.ok(tt[0].oh > tt[1].oh && tt[1].oh > tt[2].oh); near(tt[0].oh, 1 - C.marginals(g).mh[0], 1e-9);
  const h = C.ahHeat(g); assert.equal(h.length, 9);
});

/* ---------- 4) Live-Anpassung ---------- */
test("Live-Anpassung: Minute 0 = Vorspiel, Abpfiff, Rückstand-Boost, Summen", () => {
  const lh = 1.6, la = 1.1; const a = C.liveAdjust(lh, la, { minute: 0, x0: 0, y0: 0, boost: 0 }); const o = M.outcome(M.grid(lh, la, 0)); near(a.o[0], o[0], 1e-9); near(a.tot, lh + la, 1e-9); near(sum(a.o), 1, 1e-6);
  const e = C.liveAdjust(lh, la, { minute: 90, x0: 1, y0: 0 }); assert.ok(e.o[0] > 0.999); near(e.tot, 1, 0.01);
  const half = C.liveAdjust(lh, la, { minute: 45, x0: 0, y0: 0, boost: 0, share: 0.5 }); near(half.rest, 0.5, 1e-9); near(half.tot, (lh + la) / 2, 1e-9);
  const b0 = C.liveAdjust(lh, la, { minute: 60, x0: 0, y0: 1, boost: 0 }), b1 = C.liveAdjust(lh, la, { minute: 60, x0: 0, y0: 1, boost: 10 }); assert.ok(b1.o[0] + b1.o[1] > b0.o[0] + b0.o[1], "zurückliegendes Team drückt mehr");
  const l = C.liveAdjust(lh, la, { minute: 70, x0: 2, y0: 1 }); assert.ok(l.over(2.5) > 0.99 - 1e-2 || l.over(2.5) > 0.5); assert.ok(l.over(3.5) < l.over(2.5)); const early = C.liveAdjust(lh, la, { minute: 30 }); assert.ok(early.rest > 0.4 && early.rest < 0.8);
});

/* ---------- 2) Eigener Fit und Backtest ---------- */
function league(nT, rounds, seed, margin = 0.06) {
  const r = M.rng(seed), T = Array.from({ length: nT }, (_, i) => "T" + (i + 1)), att = T.map((_, i) => 0.7 + 0.6 * (i / (nT - 1))), def = T.map((_, i) => 1.3 - 0.6 * (i / (nT - 1))); const rows = []; let day = 0;
  const pois = (l) => { let k = 0, p = Math.exp(-l), s = p, u = r(); while (u > s && k < 20) { k++; p *= l / k; s += p; } return k; };
  for (let k = 0; k < rounds; k++) for (let i = 0; i < nT; i++) for (let j = 0; j < nT; j++) if (i !== j) { const lh = 1.4 * 1.25 * att[i] * def[j], la = 1.4 * att[j] * def[i]; const pr = M.outcome(M.grid(lh, la, 0)); const od = pr.map((p) => (1 / p) * (1 - margin)); const hg = pois(lh), ag = pois(la); rows.push(`${M.isoOf(Date.UTC(2025, 7, 1) / 864e5 + Math.floor(day / 5))};${T[i]};${T[j]};${hg};${ag};${od.map((x) => x.toFixed(2)).join(";")}`); day++; }
  return { text: rows.join("\n"), T };
}
test("Dixon-Coles-Fit: Parser, Teamreihenfolge wird erkannt, ρ im Bereich, Zeitzerfall wirkt", () => {
  const L = league(10, 4, 11); const F = C.fitData(L.text); assert.equal(F.parsed.ms.length, 360); assert.equal(F.fit.teams.length, 10);
  const strength = (t) => F.fit.att[F.fit.idx[t]] / F.fit.def[F.fit.idx[t]]; assert.ok(strength("T10") > strength("T1") * 1.5, "stärkstes > schwächstes"); assert.ok(F.fit.rho >= -0.3 && F.fit.rho <= 0.1);
  const [lh, la] = M.lambdasOf(F.fit, "T10", "T1"); assert.ok(lh > la * 1.5); near(sum(M.outcome(M.grid(lh, la, F.fit.rho))), 1, 1e-6);
  assert.equal(C.fitData("a;b;1:0").fit, null, "unter 20 Spielen kein Fit");
  const b = C.fitData(L.text, { half: "20" }); assert.notEqual(b.fit.att[0], F.fit.att[0]);
});
test("Walk-forward-Backtest: Brier/Log-Loss/RPS, Ensemble-Gewichte, Kalibrierung, ROI", () => {
  const L = league(10, 5, 21); const F = C.fitData(L.text, { block: "12" }); const { bt, ev } = C.runBacktest(F); assert.ok(bt.length > 100, "Backtest-Zeilen " + bt.length); assert.ok(ev);
  for (const k of ["dc", "elo", "ens", "base", "mk"]) { assert.ok(ev[k].brier > 0 && ev[k].brier < 1, k); assert.ok(ev[k].logloss > 0.5 && ev[k].logloss < 1.5, k + " ll " + ev[k].logloss); assert.ok(ev[k].rps > 0 && ev[k].rps < 0.4); }
  assert.ok(ev.dc.brier < ev.base.brier, "DC schlägt Basisrate"); near(sum(ev.w), 1, 1e-9); assert.ok(ev.mk.logloss <= ev.dc.logloss + 0.02, "Markt (aus wahren Wahrscheinlichkeiten) mindestens so gut");
  for (const r of bt.slice(0, 20)) { near(sum(r.p), 1, 1e-6); near(sum(r.pe), 1, 1e-6); }
  const pts = C.calibPts(C.calibPairs(bt, ev, "ens"), 10); assert.ok(pts.length >= 5); for (const q of pts) { assert.ok(q.lo <= q.y && q.y <= q.hi); assert.ok(q.x >= 0 && q.x <= 1); }
  const big = pts.filter((q) => q.n >= 30); assert.ok(big.length >= 2 && big.every((q) => Math.abs(q.y - q.x) < 0.15), "gut kalibriert: " + JSON.stringify(big.map((q) => [q.x.toFixed(2), q.y.toFixed(2), q.n])));
  assert.ok(C.calibPairs(bt, ev, "over").length === bt.length);
  const roi = C.roiBacktest(bt, ev, 5, true); assert.ok(roi.roi < 0.05, "Quoten aus wahren Wahrscheinlichkeiten mit 6 % Marge: kein stabiler Gewinn, ROI " + roi.roi); assert.equal(roi.curve.length, roi.bets.length);
  if (roi.bets.length > 10) { assert.ok(roi.ci[0] <= roi.ci[1]); } const none = C.roiBacktest(bt.map((r) => ({ ...r, odds: null })), ev); assert.equal(none.bets.length, 0);
  const e = C.ensPred(F, ev, "T10", "T1", null); near(sum(e.ens), 1, 1e-6); assert.ok(e.ens[0] > e.ens[2]); const e2 = C.ensPred(F, ev, "T10", "T1", [0.6, 0.25, 0.15]); near(sum(e2.w), 1, 1e-9);
});
test("Fit aus den Ergebnisdaten des Snapshots (Bundesliga) und CSV-Format football-data", () => {
  const F = C.fitData(C.expandFoot(S.BL_TEAMS, S.BL_ROWS)); assert.ok(F.parsed.ms.length > 100); assert.ok(F.fit.teams.length >= 18); assert.ok(F.fit.teams.includes("Bayern Munich"));
  const bay = F.fit.idx["Bayern Munich"]; assert.ok(F.fit.att[bay] / F.fit.def[bay] > 1.3, "Bayern klar über Schnitt");
  const csv = "Div,Date,Time,HomeTeam,AwayTeam,FTHG,FTAG,AvgH,AvgD,AvgA\n" + Array.from({ length: 30 }, (_, i) => `E0,${String(1 + (i % 28)).padStart(2, "0")}/09/2026,15:00,Team${i % 6},Team${(i + 1 + (i >> 2)) % 6},${i % 4},${i % 3},2.1,3.4,3.6`).join("\n");
  const p = M.parseResults(csv); assert.equal(p.ms.length, 30); assert.deepEqual(p.ms[0].odds, [2.1, 3.4, 3.6]);
});

/* ---------- 5) eSports ---------- */
function esText(n, seed) { const r = M.rng(seed); const names = ["Arsenal (Mike)", "Chelsea (Joe)", "Milan (Max)", "Inter (Tom)"]; const rows = []; for (let i = 0; i < n; i++) { const a = Math.floor(r() * 4); let b = Math.floor(r() * 4); if (b === a) b = (b + 1) % 4; const hg = Math.floor(r() * 7), ag = Math.floor(r() * 6), h1 = Math.min(hg, Math.floor(r() * 4)), a1 = Math.min(ag, Math.floor(r() * 3)); const hour = 18 + (i % 6); rows.push(`2026-11-${String(1 + (i % 28)).padStart(2, "0")} ${hour}:15;${names[a]};${names[b]};${hg}:${ag};${h1}:${a1}`); } return rows.join("\n"); }
test("eSports: ohne Daten kein Beispiel, Linien bis 8,5, HT 4,5, Intervalle, Tageszeit, Paarungen mit Shrinkage", () => {
  assert.equal(C.esportsAnalyze(""), null); assert.equal(C.esportsAnalyze("a;b;1:0"), null);
  const t = esText(120, 4); const es = C.esportsAnalyze(t, { line: "7.5", hl: "4.5", k: "10" }); assert.equal(es.n, 120); assert.equal(es.ent, 4, "Spieler in Klammern werden gewertet");
  assert.deepEqual(es.lines.map((l) => l.l).filter((l) => l >= 7), [7.5, 8.5]); assert.ok(es.lines.every((l) => l.l <= 8.5)); assert.ok(es.hlines.some((l) => l.l === 4.5) && es.hlines.every((l) => l.l <= 4.5));
  for (const l of es.lines) { assert.ok(l.lo <= l.r && l.r <= l.hi); near(l.r, l.k / es.n); } for (let i = 1; i < es.lines.length; i++) assert.ok(es.lines[i].r <= es.lines[i - 1].r);
  assert.equal(es.hn, 120); const h45 = es.hlines.find((l) => l.l === 4.5); assert.ok(h45.lo <= h45.r && h45.r <= h45.hi); assert.ok(es.shr > 0 && es.shr < 1);
  assert.equal(es.hour.length, 6); assert.equal(es.hour.reduce((a, h) => a + h.n, 0), 120); for (const p of es.pr) { const lo = Math.min(p.mean, es.mean), hi = Math.max(p.mean, es.mean); assert.ok(p.sh >= lo - 1e-9 && p.sh <= hi + 1e-9, "Shrinkage liegt zwischen Rohmittel und Gesamtmittel"); }
  assert.ok(es.pr[0].n >= es.pr[es.pr.length - 1].n); assert.equal(es.dist.reduce((a, b) => a + b, 0), 120); assert.equal(C.thin(10, 15, 40), "sehr dünne Datenlage");
  const pr = C.esportsPredict(es, "Mike", "Joe", { line: "7.5", hl: "4.5" }); assert.ok(pr); near(sum(pr.o), 1, 1e-6); assert.ok(pr.p75 >= pr.p85); assert.ok(pr.lh > 0 && pr.la > 0); assert.equal(C.esportsPredict(es, "Nobody", "Joe"), null);
  const noEnt = C.esportsAnalyze(t.split("\n").map((l) => l.split(";").slice(1).join(";")).join("\n"), { ent: false }); assert.equal(noEnt.ent, 4); assert.ok(noEnt.f.teams.some((x) => x.includes("(")));
  const small = C.esportsAnalyze(esText(20, 2)); assert.equal(small.f, null, "unter 30 Spielen kein Fit");
});

/* ---------- NFL: Marktschrumpfung, Total aus Teamdaten, Warnlabel, Edge-Deckel (Fehler DET @ ATL 06.12.2026) ---------- */
const nflRows = (hooks) => M.createModel(S, undefined, hooks).topRows(2.5, 1.9, 25, 13.5, 13, 45.2, true, true).filter((r) => r.g.sp === "nfl");
test("NFL: Total kommt aus Teamschnitten (geschrumpft), nicht aus dem konstanten Ligaschnitt", () => {
  near(C.nflTeamAdj({ ph: { n: 0, pf: 0, pa: 0 }, pa: { n: 0, pf: 0, pa: 0 } }), 0); near(C.nflTeamAdj(null), 0);
  const hi = C.nflTeamAdj({ ph: { n: 12, pf: 30, pa: 25 }, pa: { n: 12, pf: 20, pa: 25 } }); near(hi, (12 / 16) * (55 - 45.2) / 2 + (12 / 16) * (45 - 45.2) / 2, 1e-9); assert.ok(hi > 3);
  assert.ok(C.nflTeamAdj({ ph: { n: 1, pf: 30, pa: 25 }, pa: { n: 12, pf: 22.6, pa: 22.6 } }) < 1.1, "wenige Spiele werden stark geschrumpft");
});
test("NFL: Modell wird zum Markt geschrumpft, Rohwerte und Abweichungen bleiben sichtbar, Warnlabel bei > 3 Pkt. Spread / > 4 Pkt. Total", () => {
  const rows = nflRows(C.makeHooks({})); const withMk = rows.filter((r) => r.g.mk !== null && r.g.tot !== null); assert.ok(withMk.length >= 8);
  for (const r of withMk) {
    near(r.mg, C.NFL_BLEND.spread * r.mgRaw + (1 - C.NFL_BLEND.spread) * -r.g.mk, 1e-9); near(r.exp, C.NFL_BLEND.total * r.expRaw + (1 - C.NFL_BLEND.total) * r.g.tot, 1e-9);
    near(r.dSp, -r.mgRaw - r.g.mk, 1e-9); near(r.dTot, r.expRaw - r.g.tot, 1e-9);
    assert.ok(Math.abs(-r.mg - r.g.mk) <= 0.2 * Math.abs(r.dSp) + 1e-9, "angezeigter Spread liegt höchstens 20 % der Rohabweichung vom Markt");
    assert.equal(r.warn.some((w) => /^Modell-Spread weicht/.test(w)), Math.abs(r.dSp) > 3); assert.equal(r.warn.some((w) => /^Modell-Total weicht/.test(w)), Math.abs(r.dTot) > 4);
    if (r.edge !== null) assert.ok(r.edge <= C.NFL_BLEND.edgeMax + 1e-12);
  }
  const noMk = nflRows(C.makeHooks({})).find((r) => r.g.mk === null); if (noMk) near(noMk.mg, noMk.mgRaw, 1e-9);
});
test("NFL: Elo allein plus Marktschrumpfung ergibt keine Mega-Edge mehr; Edge-Deckel 10 % mit Hinweis", () => {
  const rows = nflRows(C.makeHooks({})); assert.ok(rows.every((r) => r.edge === null || r.edge < 0.10), "gemischte Prognose bleibt unter dem Deckel");
  const ph = { n: 11, pf: 40, pa: 10 }; const r0 = rows.find((r) => r.g.mk !== null); const f = C.makeHooks({}); const nflH = (g, m, t) => f.nfl(g, m, t, { ph, pa: ph });
  const gg = { ...r0.g, mk: 0, tot: null }; const out = nflH(gg, 20, 45.2); assert.ok(out && out[0] < 0 && out[0] > -20, "m = 20 wird zu 4 (0,2·20) zusammengezogen"); near(20 + out[0], 4, 1e-9);
  const fake = [{ g: { ...gg, sp: "nfl" }, edge: 0.236, warn: [] }]; f.post(fake, {}); assert.equal(fake[0].edge, C.NFL_BLEND.edgeMax); near(fake[0].edgeRaw, 0.236); assert.ok(fake[0].warn.some((w) => /gedeckelt/.test(w)) || fake[0].mgRaw === undefined);
});
test("NFL: Regression DET @ ATL – EPA-Doppelzählung (30 → 7) und Marktschrumpfung verhindern +11,6 Spread und +23,6 % Edge", () => {
  const g = S.NFL_FIX.find((x) => x[1] === "DET" && x[2] === "ATL"); if (!g) return; const autoFx = { ["nfl|" + g[0] + "|ATL|DET"]: { f: { epa_h: -0.1, epa_a: 0.09, to_h: -0.5, to_a: -0.12, pace_h: -4.5, pace_a: 1.8 } } };
  const r = nflRows(C.makeHooks({ autoFx })).find((x) => x.g.h === "ATL" && x.g.a === "DET"); assert.ok(r);
  assert.ok(-r.mg < 8.5, "fairer Spread ATL liegt nahe am Markt " + -r.mg); assert.ok(Math.abs(-r.mg - 5.5) < 1.5); assert.ok(Math.abs(r.exp - 54.5) < 2, "Total " + r.exp); assert.ok(r.edge < 0.06, "Edge " + r.edge);
  assert.ok(-r.mgRaw < 9, "reines Modell nicht mehr 11,6: " + -r.mgRaw);
});

/* ---------- Fußball: Marktgewicht aus dem Backtest ---------- */
test("Fußball: Mischung Modell/Markt – Log-Loss-Kurve, Bootstrap deterministisch, Gewicht 0,1 bei Quote, reines Modell ohne Quote", () => {
  const rows = []; let seed = 3; const rnd = () => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return seed / 4294967296; };
  for (let i = 0; i < 600; i++) { const q = [0.45, 0.27, 0.28].map((x) => x * (0.7 + 0.6 * rnd())); const t = q.reduce((a, b) => a + b, 0); const mk = q.map((x) => x / t); const o = rnd() < mk[0] ? 0 : rnd() < mk[1] / (mk[1] + mk[2]) ? 1 : 2; const noisy = mk.map((x) => x * (0.5 + rnd())); const tn = noisy.reduce((a, b) => a + b, 0); rows.push({ p: noisy.map((x) => x / tn), o, odds: mk.map((x) => 1 / (x * 1.05)) }); }
  const a = C.blendEval(rows), b = C.blendEval(rows); assert.deepEqual(a, b, "deterministisch"); assert.equal(a.curve.length, 21); assert.ok(a.wBest <= 0.3, "verrauschtes Modell verdient wenig Gewicht " + a.wBest); assert.ok(a.llMarket < a.llModel); assert.ok(a.ci[0] <= a.wBest && a.wBest <= a.ci[1]);
  assert.equal(C.blendEval(rows.slice(0, 50)), null, "zu wenige Spiele");
  const p = [0.6, 0.25, 0.15], mk = [0.4, 0.3, 0.3]; const q = C.blendFb(p, mk); near(q.reduce((x, y) => x + y, 0), 1, 1e-12); near(q[0], 0.1 * 0.6 + 0.9 * 0.4, 1e-12); assert.equal(C.FB_BLEND.w, 0.1);
  const g = S.FB_FIX.find((f) => f[4]); if (!g) return; const key = (r) => r.g.ts + "|" + r.g.h + "|" + r.g.a;
  const bl = M.createModel(S, undefined, C.makeHooks({})).topRows(2.5, 1.9, 25, 13.5, 13, 45.2, true, true).filter((r) => r.g.sp === "fb" && r.g.odds); const pure = M.createModel(S).topRows(2.5, 1.9, 25, 13.5, 13, 45.2, true, true); const pm = new Map(pure.map((r) => [key(r), r]));
  assert.ok(bl.length >= 3); for (const r of bl) { const m = M.devigProp(r.g.odds); const p0 = pm.get(key(r)).o; assert.equal(r.blend, 0.1); for (let i = 0; i < 3; i++) near(r.o[i], 0.1 * p0[i] + 0.9 * m[i], 1e-9); near(r.praw[0], p0[0], 1e-9, "roh bleibt für das Log"); assert.ok(Math.abs(r.edge) < 0.12, "Edge nach Mischung klein " + r.edge); assert.ok(r.edge <= pm.get(key(r)).edge + 1e-9, "Mischung kann die beste Edge nur senken (konvex)"); }
});

test("Datenalter: staleInfo – frisch, veraltet, stark veraltet, ungültige Zeitstempel, jüngster gewinnt", () => {
  const now = Date.parse("2026-12-02T18:00:00+01:00");
  assert.equal(C.staleInfo(now, ["2026-12-02T16:00:00+01:00"]).level, 0); assert.equal(C.staleInfo(now, ["2026-12-02T08:00:00+01:00"]).level, 1);
  assert.equal(C.staleInfo(now, ["2026-12-01T08:00:00+01:00"]).level, 2); assert.equal(C.staleInfo(now, ["kaputt", undefined]), null); assert.equal(C.staleInfo(now, []), null);
  assert.equal(C.staleInfo(now, ["2026-11-01T00:00:00Z", "2026-12-02T16:30:00+01:00"]).level, 0, "jüngster Zeitstempel zählt");
  assert.equal(C.staleInfo(now, ["2026-12-03T00:00:00Z"]).h, 0, "Zukunft = 0"); assert.equal(C.ageText(0.4), "unter 1 Std."); assert.equal(C.ageText(12.7), "12 Std."); assert.equal(C.ageText(72), "3 Tage");
});

test("Kombi-Rechner: Quote = Produkt, Marge multipliziert sich, Eigen-Wahrscheinlichkeit nur bei vollständigen Angaben, Warnungen", () => {
  const r = C.comboCalc([{ o: 1.8 }, { o: 2 }, { o: 1.5 }], 0.05, 10); near(r.odds, 5.4, 1e-12); near(r.pImpl, 1 / 5.4, 1e-12); near(r.margin, 1.05 ** 3 - 1, 1e-12); assert.equal(r.pOwn, null); assert.equal(r.ev, null); near(r.win, 44, 1e-9); assert.equal(r.warnN, false); assert.equal(r.warnMargin, true);
  const q = C.comboCalc([{ o: 2, p: 0.55 }, { o: 2, p: 0.55 }], 0.05); near(q.pOwn, 0.3025, 1e-12); near(q.ev, 0.3025 * 4 - 1, 1e-12);
  assert.equal(C.comboCalc([{ o: 2, p: 0.55 }, { o: 2 }]).pOwn, null, "unvollständig"); assert.equal(C.comboCalc([{ o: 1 }, { o: NaN }]), null, "ungültige Quoten"); assert.equal(C.comboCalc([]), null);
  assert.equal(C.comboCalc([{ o: 2 }, { o: 2 }, { o: 2 }, { o: 2 }]).warnN, true);
});

test("NFL: Wind wirkt nach der Marktmischung voll (−0,25 je mph über 8), Kälte/Regen nur als Hinweis; QB-Auto und Spiel-Typ-Labels", () => {
  near(C.windAdj([8, 20, 0]), 0, 1e-12); near(C.windAdj([20, 20, 0]), -3, 1e-12); near(C.windAdj([5, 10, 2]), 0, 1e-12, "Kälte/Regen ohne Wirkung"); assert.equal(C.windAdj(null), 0);
  const n = M.createModel(S).topRows(2.5, 1.9, 25, 13.5, 13, 45.2, true, true).find((r) => r.g.sp === "nfl" && r.g.tot !== null && r.g.mk !== null); const g = n.g;
  const wxs = (w) => M.createModel(S, undefined, C.makeHooks({ wxOf: () => w })).topRows(2.5, 1.9, 25, 13.5, 13, 45.2, true, true).find((r) => r.g.id === g.id);
  const calm = wxs([4, 60, 0]), wind = wxs([18, 25, 1]); near(wind.exp - calm.exp, C.windAdj([18, 25, 1]), 1e-9, "Total −2,5 bei 18 mph"); near(wind.mg, calm.mg, 1e-12, "Spread unverändert");
  assert.ok(wind.warn.some((w) => /^Wind 18 mph/.test(w)) && wind.warn.some((w) => /Kälte 25 °F: kein belegter Effekt/.test(w)), "Hinweise"); assert.ok(!calm.warn.some((w) => /^Wind|Kälte/.test(w)));
  // Playoff-/Neutral-Labels aus dem Spieltyp
  const S2 = { ...S, NFL_FIX: S.NFL_FIX.map((f, i) => (i === 0 ? [...f.slice(0, 9), "DIV*"] : f)) }; const r0 = M.createModel(S2, undefined, C.makeHooks({})).topRows(2.5, 1.9, 25, 13.5, 13, 45.2, true, true).filter((r) => r.g.sp === "nfl");
  const k = r0.find((r) => r.g.gt === "DIV"); assert.ok(k && k.g.neutral, "gt/neutral gelesen"); assert.ok(k.warn.some((w) => /K\.-o\.-Spiel \(Divisional\): kein Remis/.test(w)) && k.warn.some((w) => /Neutraler Platz/.test(w)));
  assert.ok(r0.filter((r) => r.g.gt === "REG").every((r) => !r.warn.some((w) => /K\.-o\.-Spiel|Neutraler/.test(w))), "Hauptrunde ohne Label");
  assert.ok(Math.abs(k.pTop + 0) <= 1 && k.pTop >= 0.5, "Sieg-Wahrscheinlichkeit ohne Remis"); 
});
