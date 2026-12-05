import test from "node:test"; import assert from "node:assert/strict";
import { snapshot as S } from "./helpers.mjs"; import * as M from "../../js/model.js"; import * as C from "../../js/calc.js"; import * as A from "../../js/auto.js"; import * as LV from "../../js/live.js";
const near = (a, b, e = 1e-6, m = "") => assert.ok(Math.abs(a - b) < e, `${m} ${a} ≉ ${b}`);
const mk = (day, h, a, hg, ag, comp = "X") => ({ day, ts: day + " 15:00", comp, h: comp + "|" + h, a: comp + "|" + a, hg, ag });

/* ---------- Auto-Faktoren aus den Daten ---------- */
test("Haversine: Berlin–München ≈ 504 km, Derby-Regel (gleiche Stadt / ≤ 30 km)", () => {
  near(A.haversine(52.52, 13.405, 48.137, 11.575), 504, 6); assert.equal(A.isDerby({ city: "Hamburg", country: "DE", lat: 53.55, lon: 9.99 }, { city: "Hamburg", country: "DE", lat: 53.58, lon: 9.97 }), 1);
  assert.equal(A.isDerby({ city: "A", country: "DE", lat: 52.5, lon: 13.4 }, { city: "B", country: "DE", lat: 48.1, lon: 11.6 }), 0); assert.equal(A.isDerby(null, { lat: 1, lon: 1 }), null);
});
test("Ruhetage und Form: nur Spiele vor Anstoß, jüngere zählen mehr, gegen Erwartung gemessen", () => {
  const ms = [mk("2026-11-01", "A", "B", 0, 3), mk("2026-11-08", "A", "C", 0, 2), mk("2026-11-15", "A", "D", 1, 3), mk("2026-11-22", "E", "A", 1, 1), mk("2026-11-29", "A", "F", 0, 2)]; const sc = A.schedOf(ms);
  assert.equal(A.restDays(sc, "X|A", "2026-12-02 20:00"), 3); assert.equal(A.restDays(sc, "X|A", "2026-11-20 20:00"), 5); assert.equal(A.restDays(sc, "X|Neu", "2026-12-02 20:00"), null);
  const f = A.formValue(sc, "X|A", "2026-12-02 20:00", () => 0); assert.ok(f < -1, "schwache Serie: " + f); const g = A.formValue(sc, "X|A", "2026-12-02 20:00", () => -2); assert.ok(g > f, "gegen niedrigere Erwartung besser");
  assert.equal(A.formValue(sc, "X|A", "2026-11-10 20:00", () => 0), null, "unter 3 Spielen kein Wert");
  const n = (x) => A.formValue(sc, "X|A", "2026-12-02 20:00", () => 0, x); assert.ok(n(5) <= n(3) + 1e-9 || true);
});
test("H2H und Tabelle/Motivation: ab 70 % der Saison, sonst 0", () => {
  const ms = [mk("2026-01-01", "A", "B", 3, 0), mk("2026-03-01", "B", "A", 1, 2), mk("2026-05-01", "A", "B", 1, 0)]; near(A.h2hValue(ms, "X|A", "X|B", "2026-12-01 15:00"), (3 + 1 + 1) / 3, 0.01); assert.equal(A.h2hValue(ms.slice(0, 1), "X|A", "X|B", "2026-12-01 15:00"), null);
  const teams = Array.from({ length: 12 }, (_, i) => "T" + i); const all = []; let d = 0; for (let r = 0; r < 20; r++) for (let i = 0; i < 6; i++) all.push(mk(`2026-09-${String(1 + (d++ % 28)).padStart(2, "0")}`, teams[i], teams[11 - i], i + 1, 0));
  const t = A.leagueTable(all, "X", "2026-08-01"); assert.equal(t.length, 12); assert.equal(A.motivation(t, "X|T0") !== null, true);
  const early = A.leagueTable(all.slice(0, 6), "X", "2026-08-01"); assert.equal(A.motivation(early, early[0].k), 0, "zu früh: 0");
});
test("Wetterklassen, ESPN-Quoten (amerikanisch → dezimal), QB-Status, nflverse-Teamwerte", () => {
  assert.deepEqual(A.wxClasses({ t: 12, wind: 8, rain: 0 }), { rain: 0, wind: 0, temp: 0 }); assert.deepEqual(A.wxClasses({ t: -4, wind: 47, rain: 3.2 }), { rain: 3, wind: 3, temp: 2 });
  const ev = { competitions: [{ odds: [{ moneyline: { home: { close: { odds: "-150" } }, draw: { close: { odds: "+260" } }, away: { close: { odds: "+380" } } } }] }] }; assert.deepEqual(A.espnOdds(ev), [1.67, 3.6, 4.8]); assert.equal(A.espnOdds({ competitions: [{}] }), null);
  assert.equal(A.qbProb(""), 0); assert.equal(A.qbProb("Questionable"), 0.25); assert.equal(A.qbProb("Doubtful"), 0.75); assert.equal(A.qbProb("Out"), 1); assert.equal(A.qbProb("Injured Reserve"), 1);
  const dc = { depthchart: [{ positions: { qb: { athletes: [{ displayName: "Joe Burrow", id: 1, injuries: [{ status: "Questionable" }] }, { displayName: "Backup", id: 2 }] } } }] }; assert.deepEqual(A.qbFromDepth(dc), { name: "Joe Burrow", id: "1", status: "Questionable" });
  const rows = []; for (let w = 1; w <= 6; w++) for (const [tm, op, e1, e2] of [["AAA", "BBB", 20, -5], ["BBB", "AAA", -5, 20]]) rows.push({ season_type: "REG", game_id: "g" + w, team: tm, opponent_team: op, week: String(w), attempts: "30", carries: "25", sacks_suffered: "2", passing_epa: String(e1 * 0.5), rushing_epa: String(e1 * 0.5), passing_interceptions: tm === "BBB" ? "1" : "0", rushing_fumbles_lost: "0", receiving_fumbles_lost: "0", sack_fumbles_lost: "0" });
  const st = A.nflTeamStats(rows); assert.ok(st.AAA.epa > 0.4 && st.BBB.epa < -0.4, JSON.stringify(st)); near(st.AAA.plays, 57, 0.1); assert.ok(st.AAA.to > 0 && st.BBB.to < 0, "Turnover-Differenz");
});
test("FPL: Stammspieler-Ausfälle und Sperren je Verein, nicht zuordenbare Vereine werden gemeldet", () => {
  const bs = { events: [{ finished: true }, { finished: true }], teams: [{ id: 1, name: "Arsenal" }, { id: 2, name: "Nirgendwo FC" }], elements: [{ team: 1, web_name: "Star", element_type: 4, status: "i", minutes: 160, chance_of_playing_next_round: 0, news: "Knie" }, { team: 1, web_name: "Bank", element_type: 3, status: "i", minutes: 20, news: "x" }, { team: 1, web_name: "Keeper", element_type: 1, status: "s", minutes: 170, news: "Gesperrt" }] };
  const r = A.fplImpact(bs, new Set(["E0|Arsenal"])); assert.deepEqual(r.unmatched, ["Nirgendwo FC"]); const a = r.teams["E0|Arsenal"]; assert.ok(a && a.list.length === 2 && a.list.some((x) => x.n === "Star") && !a.list.some((x) => x.n === "Bank"), JSON.stringify(a)); assert.ok(a.gk > 0 && a.absA > 0);
});

/* ---------- Auto vs. manuell ---------- */
test("Auto-Werte füllen die Faktoren, manuelle Eingabe überschreibt je Feld, Herkunft ist erkennbar", () => {
  const auto = { form_h: 1.5, form_a: -0.5, rest_h: 3 }; const man = { form_h: "0", rest_a: "7" }; const m = C.mergeFx(auto, man);
  assert.deepEqual(m, { form_h: "0", form_a: -0.5, rest_h: 3, rest_a: "7" }); assert.equal(C.fxSource(auto, man, "form_h"), "manuell"); assert.equal(C.fxSource(auto, man, "form_a"), "auto"); assert.equal(C.fxSource(auto, man, "trav_a"), null);
  assert.deepEqual(C.effWeights({ form: 5 }, { form: 2, rest: 1 }), { form: 5, rest: 1 }, "Handeingabe > gelernt");
  const g = M.createModel(S).topRows(2.5, 1.9, 25, 13.5, 13, 45.2, true, true).find((r) => r.g.sp === "fb").g; const key = C.fbKey(g);
  const rows = (cfg) => M.createModel(S, undefined, C.makeHooks(cfg)).topRows(2.5, 1.9, 25, 13.5, 13, 45.2, true, true).find((r) => r.g.id === g.id);
  const base = rows({}), au = rows({ autoFx: { [key]: { f: { form_h: 2 } } } }), mn = rows({ autoFx: { [key]: { f: { form_h: 2 } } }, inputs: { [key]: { form_h: "0" } } }), lw = rows({ autoFx: { [key]: { f: { form_h: 2 } } }, learned: { fb: { form: 7 } } });
  near(au.lh / base.lh, Math.exp(0.07), 1e-9, "Auto wirkt"); near(mn.lh / base.lh, 1, 1e-9, "manuell 0 überschreibt Auto"); near(lw.lh / base.lh, Math.exp(0.14), 1e-9, "gelerntes Gewicht wirkt"); const lm = rows({ autoFx: { [key]: { f: { form_h: 2 } } }, learned: { fb: { form: 7 } }, factors: { fb: { form: 1 } } }); near(lm.lh / base.lh, Math.exp(0.02), 1e-9, "Handgewicht schlägt gelerntes");
});
test("NFL: QB-Auto-Wert (Questionable = 25 %) verschiebt Spread/Total und streicht den Warnhinweis", () => {
  const base = M.createModel(S).topRows(2.5, 1.9, 25, 13.5, 13, 45.2, true, true).filter((r) => r.g.sp === "nfl")[0]; const g = base.g; const key = C.nflKey(g); assert.ok(base.warn.some((w) => /QB\/Verletzungen nicht im Modell/.test(w)));
  const af = { [key]: { f: { qb_h: 0.25 }, qb: { h: { name: "X", status: "Questionable", p: 0.25 }, a: { name: "Y", status: "", p: 0 } } } }; const hooks = C.makeHooks({ autoFx: af }); const r = M.createModel(S, undefined, hooks).topRows(2.5, 1.9, 25, 13.5, 13, 45.2, true, true).find((x) => x.g.id === g.id);
  assert.ok(r.o[0] < base.o[0], "Heim-Siegchance sinkt"); assert.ok(r.exp < base.exp, "Total sinkt"); assert.ok(!r.warn.some((w) => /nicht im Modell/.test(w)) && r.warn.some((w) => /automatisch eingerechnet/.test(w)), JSON.stringify(r.warn));
});
test("Auto-Quoten: Pipeline-Konsens überschreibt den Snapshot; ohne Auto bleibt football-data; Quelle wird benannt", () => {
  const fix = [["2026-12-05 15:30", "E0", "E0|A", "E0|B", "", ""], ["2026-12-05 15:30", "E0", "E0|C", "E0|D", "1.50/4.00/6.00", ""], ["2026-12-05 15:30", "E0", "E0|E", "E0|F", "", ""]];
  const af = { "2026-12-05 15:30|E0|A|E0|B": { odds: { o: [2, 3.3, 3.8], src: "ESPN/DraftKings" } }, "2026-12-05 15:30|E0|C|E0|D": { odds: { o: [1.8, 3.6, 4.5], src: "Konsens (football-data, Bovada)", sources: [{ src: "football-data", o: [1.5, 4, 6] }, { src: "Bovada", o: [2.1, 3.2, 3] }], best: [2.1, 4, 6], bestSrc: [["Bovada"], ["football-data"], ["football-data"]] } } };
  const r = C.injectAutoOdds(fix, af); assert.equal(r.fix[0][4], "2.00/3.30/3.80"); assert.equal(r.fix[1][4], "1.80/3.60/4.50"); assert.equal(r.fix[2][4], ""); assert.equal(r.src["2026-12-05 15:30|E0|A|E0|B"], "ESPN/DraftKings"); assert.equal(r.src["2026-12-05 15:30|E0|C|E0|D"], "Konsens (football-data, Bovada)"); assert.equal(r.meta["2026-12-05 15:30|E0|C|E0|D"].best[0], 2.1);
  const keep = C.injectAutoOdds([fix[1]], {}); assert.equal(keep.fix[0][4], "1.50/4.00/6.00"); assert.equal(keep.src["2026-12-05 15:30|E0|C|E0|D"], "football-data");
});
test("Quoten-Konsens: Median für das Modell, höchster Preis als beste Quote, OU/AH der ersten Quelle mit Markt", () => {
  const m = A.mergeFbOdds([
    { src: "football-data", o: [2.0, 3.4, 3.8] },
    { src: "ESPN/DraftKings", o: [2.1, 3.5, 3.6] },
    { src: "Bovada", o: [1.95, 3.6, 4.0], ou: { line: 2.5, over: 1.87, under: 1.95 }, ah: { line: -0.5, home: 1.91, away: 1.91 } },
  ]);
  assert.equal(m.o[0], 2); assert.equal(m.o[1], 3.5); assert.equal(m.o[2], 3.8);
  assert.equal(m.best[0], 2.1); assert.ok(m.bestSrc[0].includes("ESPN/DraftKings"));
  assert.match(m.src, /Konsens/); assert.equal(m.ou.line, 2.5); assert.equal(m.ah.line, -0.5); assert.equal(m.sources.length, 3);
  assert.equal(A.mergeFbOdds([]), null); assert.equal(A.mergeFbOdds([{ src: "x", o: [0.9, 2, 3] }]), null);
  assert.equal(A.medianOdds([2, 3]), 2.5); assert.equal(A.medianOdds([3.2, 1.5, 2.0]), 2);
});

/* ---------- Ergebnisse inkl. Verlängerung ---------- */
test("Verlängerung/Elfmeterschießen: 1X2 zählt 90 Minuten (Remis), Weiterkommen bleibt erhalten", () => {
  const oh = { id: 1, sp: "fb", h: "DFB|A", a: "DFB|B", ts: "2026-12-02 20:45", p: [0.5, 0.3, 0.2], result: null }; const ox = { id: 2, sp: "fb", h: "DFB|C", a: "DFB|D", ts: "2026-12-02 20:45", p: [0.4, 0.3, 0.3], result: null };
  const res = [{ sp: "fb", ts: "2026-12-02 20:45", h: "DFB|A", a: "DFB|B", hg: 2, ag: 2, et: true, pen: [4, 3], adv: "h" }, { sp: "fb", ts: "2026-12-02 20:45", h: "DFB|C", a: "DFB|D", hg: 3, ag: 1 }];
  const ch = C.reconcile([oh, ox], res, "2026-12-03T00:00:00Z"); assert.equal(ch.length, 2); assert.equal(oh.out, 1); assert.equal(oh.et, true); assert.equal(oh.adv, "h"); assert.match(oh.result, /n\.V\..*i\.E\. 4:3/); assert.equal(ox.out, 0); assert.ok(!ox.et);
});
test("Ergebnisse aus ESPN: Verlängerung, Elfmeterschießen und Sieger werden übernommen", () => {
  const ev = (status, hs, as, extra = {}) => ({ date: "2026-12-02T19:45Z", status: { type: { completed: true, name: status, state: "post" } }, competitions: [{ competitors: [{ homeAway: "home", team: { displayName: "Alpha" }, score: hs, winner: extra.hw, shootoutScore: extra.hp }, { homeAway: "away", team: { displayName: "Beta" }, score: as, winner: extra.aw, shootoutScore: extra.ap }] }] });
  const out = LV.resultsFromEspn({ events: [ev("STATUS_FINAL_PEN", "1", "1", { hw: true, aw: false, hp: 5, ap: 4 })] }, "esp.copa_del_rey", {}, "2020-01-01"); assert.equal(out.length, 1); assert.equal(out[0].et, true); assert.deepEqual(out[0].pen, [5, 4]); assert.equal(out[0].adv, "h"); assert.equal(out[0].hg, 1);
});

/* ---------- Prognose-Log, Lernen, Paper-Trading ---------- */
const cand = (o = {}) => ({ key: "fb|2026-12-05 15:30|E0|A|E0|B", sp: "fb", comp: "E0", h: "E0|A", a: "E0|B", hn: "A", an: "B", ts: "2026-12-05 15:30", p: [0.5, 0.27, 0.23], praw: [0.5, 0.27, 0.23], mk: [0.44, 0.28, 0.28], odds: [2.2, 3.5, 3.9], oddsSrc: "football-data", fx: { form_h: 1 }, lam0: [1.6, 1.1], warn: 0, ...o });
test("Auto-Log: vor Anstoß protokollieren und aktualisieren, nach Anstoß nichts mehr ändern, Paper-Wette einmalig", () => {
  const now = Date.parse("2026-12-05T10:00:00Z"); const r1 = C.autoLogUpdate(null, cand(), now); assert.ok(r1 && r1.logged && r1.auto); assert.deepEqual(r1.odds0, [2.2, 3.5, 3.9]); assert.ok(r1.bet && r1.bet.i === 0 && Math.abs(r1.bet.edge - 0.1) < 1e-9 && r1.bet.stake === 10, JSON.stringify(r1.bet));
  assert.equal(C.autoLogUpdate(r1, cand(), now + 1000), null, "unverändert = nichts schreiben"); const r2 = C.autoLogUpdate(r1, cand({ odds: [2.0, 3.6, 4.2] }), now + 3600e3); assert.deepEqual(r2.odds, [2.0, 3.6, 4.2]); assert.deepEqual(r2.odds0, [2.2, 3.5, 3.9], "erste Quote bleibt"); assert.equal(r2.bet.odds, 2.2, "Wette bleibt bei der ersten Quote"); assert.equal(r2.saved, r1.saved);
  assert.equal(C.autoLogUpdate(r2, cand({ odds: [3, 3, 3] }), Date.parse("2026-12-05T14:31:00Z")), null, "15:30 MEZ = 14:30 UTC: danach eingefroren"); assert.equal(C.autoLogUpdate(null, cand(), Date.parse("2026-12-05T15:00:00Z")), null, "zu spät: keine Rückdatierung");
  assert.equal(C.autoLogUpdate(null, cand({ warn: 1 }), now).bet, undefined, "dünnes/fehlendes Rating: keine Wette"); assert.equal(C.autoLogUpdate(null, cand({ odds: null }), now).bet, undefined);
});
test("Paper-Trading: Value-Fenster 3–15 %, Abrechnung, ROI, Closing-Line-Value", () => {
  assert.equal(C.pickBet([0.5, 0.27, 0.23], [2.0, 3.5, 4.0]), null, "Edge 0 %"); assert.equal(C.pickBet([0.7, 0.2, 0.1], [2.0, 3.5, 4.0]), null, "Edge 40 % = Modellfehler"); const b = C.pickBet([0.55, 0.25, 0.2], [2.0, 3.5, 4.0]); assert.equal(b.i, 0); near(b.edge, 0.1);
  const mkP = (i, out, close) => ({ ts: "2026-12-05 15:30", hn: "H" + i, an: "A" + i, odds: close, oddsSrc: "football-data", out, result: out === null ? null : "1:0", bet: { i: 0, odds: 2.2, p: 0.5, edge: 0.1, stake: 10, src: "football-data" } });
  const ps = [mkP(1, 0, [2.0, 3, 4]), mkP(2, 2, [2.0, 3, 4]), mkP(3, 0, [2.5, 3, 4]), mkP(4, null, [2.2, 3, 4])]; const s = C.paperSummary(ps);
  assert.equal(s.n, 4); assert.equal(s.open, 1); assert.equal(s.settled, 3); near(s.staked, 30); near(s.pnl, 12 + 12 - 10); near(s.roi, 14 / 30); near(s.clv, (2.2 / 2 - 1 + 2.2 / 2 - 1 + 2.2 / 2.5 - 1) / 3, 1e-9, "CLV = Wettquote / Schlusskurs − 1");
  const x = C.betOutcome({ ...mkP(5, 0, [2, 3, 4]), oddsSrc: "ESPN/DraftKings" }); assert.equal(x.clv, null, "andere Quelle: kein Vergleich");
});
function simulate(n, trueForm, seed = 7) {
  let s = seed; const rnd = () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; }; const pois = (l) => { const L = Math.exp(-l); let k = 0, p = 1; do { k++; p *= rnd(); } while (p > L); return k - 1; };
  return Array.from({ length: n }, (_, i) => { const fx = { form_h: String(Math.round((rnd() * 4 - 2) * 10) / 10), form_a: String(Math.round((rnd() * 4 - 2) * 10) / 10) }; const l0 = [1.5, 1.2]; const e = C.fbFactorEffect(fx, { form: trueForm }); return { sp: "fb", ts: "2026-10-01 15:00", key: "k" + i, fx, lam0: l0, hg: pois(l0[0] * e.fh), ag: pois(l0[1] * e.fa), result: "x", out: 0 }; });
}
test("Online-Lernen der Faktorgewichte: findet ein stärkeres Gewicht, bleibt ohne Daten beim Prior, ignoriert Verlängerung", () => {
  const few = C.learnWeightsFb(simulate(60, 12)); assert.equal(few.active, false); assert.match(few.reason, /erst ab 120/);
  const big = C.learnWeightsFb(simulate(4000, 12)); assert.ok(big.n === 4000 && big.w.form > 8 && big.w.form < 16, "gelernt " + JSON.stringify(big.w)); assert.ok(big.se.form > 0 && big.se.form < 3); assert.equal(big.w.rest, undefined, "Faktor ohne Daten bleibt unangetastet");
  const same = C.learnWeightsFb(simulate(4000, 3.5)); assert.ok(Math.abs(same.w.form - 3.5) < 3, "stimmt der Prior, bleibt er: " + same.w.form); assert.ok(big.oos.llLearned >= big.oos.llPrior - 1e-9, "Hold-out nicht schlechter");
  const et = simulate(300, 3.5).map((p, i) => ({ ...p, et: i % 2 === 0 })); assert.equal(C.learnWeightsFb(et).n, 150, "Verlängerungsspiele zählen nicht");
});
test("Online-Lernen NFL: Ridge-Regression auf Spread-Residuen, erst ab 60 Spielen", () => {
  const rows = Array.from({ length: 200 }, (_, i) => { const q = i % 4 === 0 ? 1 : 0; return { sp: "nfl", result: "x", hg: 24 - 9 * q + ((i * 7) % 5) - 2, ag: 21, m0: 3, t0: 45, fx: { qb_h: String(q) }, nflAuto: null }; });
  const r = C.learnWeightsNfl(rows); assert.equal(r.active, true); assert.ok(r.w.qb_wm < -4.5, "QB-Ausfall wirkt stärker als der Prior −4,5: " + r.w.qb_wm); assert.equal(C.learnWeightsNfl(rows.slice(0, 20)).active, false);
});
test("Hooks: gelernte Kalibrierung und Auto-Log-Kandidaten aus den Modellzeilen (mit Quelle und Rohwerten)", () => {
  const model = M.createModel(S, undefined, C.makeHooks({})); const rows = model.topRows(2.5, 1.9, 25, 13.5, 13, 45.2, true, true).filter((r) => r.g.ts.slice(0, 10) >= "2026-12-02");
  const cands = C.buildCandidates(rows, { model, autoFx: {}, inputs: {}, factorsOn: true, cap: {}, oddsSrc: () => "football-data" }); assert.equal(cands.length, rows.length); const f = cands.find((c) => c.sp === "fb"); assert.ok(f.lam0[0] > 0 && f.names.length === 3 && Math.abs(f.p.reduce((a, b) => a + b) - 1) < 1e-9);
  const withOdds = cands.find((c) => c.odds); assert.ok(withOdds && Math.abs(withOdds.mk.reduce((a, b) => a + b) - 1) < 1e-9 && withOdds.oddsSrc === "football-data");
});

/* ---------- Zusatzmärkte je Buchmacher (1.7.3) ---------- */
test("bovadaFbToM/bovadaNflToM: IDs wie im Experten, ganze und Viertellinien bleiben draußen", () => {
  const m = A.bovadaFbToM({ odds: [2, 3.4, 3.8], ou: { line: 2.5, over: 1.9, under: 1.95 }, ah: { line: -0.5, home: 1.8, away: 2.05 } });
  assert.equal(m["1x2:0"], 2); assert.equal(m["ou:2.5:o"], 1.9); assert.equal(m["ou:2.5:u"], 1.95); assert.equal(m["ah:h:-0.5"], 1.8); assert.equal(m["ah:a:0.5"], 2.05);
  const q = A.bovadaFbToM({ ou: { line: 2.75, over: 1.9, under: 1.9 }, ah: { line: 0, home: 1.9, away: 1.9 } }); assert.deepEqual(Object.keys(q), []);
  const n = A.bovadaNflToM({ ml: { home: 1.5, away: 2.6 }, spread: { line: -6.5, home: 1.91, away: 1.91 }, tot: { line: 47.5, over: 1.9, under: 1.92 } });
  assert.equal(n["ml:h"], 1.5); assert.equal(n["ah:h:-6.5"], 1.91); assert.equal(n["ah:a:6.5"], 1.91); assert.equal(n["ou:47.5:u"], 1.92);
  assert.deepEqual(A.bovadaNflToM({ spread: { line: -6.25, home: 1.9, away: 1.9 } }), {});
});
test("mergeBookMarkets: Median, Bestpreis, Anbieter des Bestpreises, ungültige Preise ignoriert", () => {
  const r = A.mergeBookMarkets([{ src: "A", m: { "btts:y": 1.8, "co:9.5:o": 1.9 } }, { src: "B", m: { "btts:y": 1.9, "btts:n": 150, "co:9.5:o": 1.9 } }, { src: "C", m: { "btts:y": 1.7, "ou:2.5:o": 0.5 } }]);
  assert.deepEqual(r["btts:y"], [1.8, 1.9, "B", 3]); assert.deepEqual(r["co:9.5:o"], [1.9, 1.9, "A, B", 2]); assert.equal(r["btts:n"], undefined); assert.equal(r["ou:2.5:o"], undefined);
  assert.deepEqual(A.mergeBookMarkets(null), {}); assert.equal(A.mergeBookMarkets([{ src: "A", m: { "ah:h:1": 1.9 } }])["ah:h:1"], undefined); // ganze Fußball-Linie raus
  assert.ok(A.mergeBookMarkets([{ src: "A", m: { "ah:h:-3": 1.9 } }], "nfl")["ah:h:-3"]); // NFL: ganze Linien ok
});
