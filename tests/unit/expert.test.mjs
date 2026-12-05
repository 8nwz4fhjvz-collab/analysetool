import test from "node:test"; import assert from "node:assert/strict";
import * as E from "../../js/expert.js"; import * as M from "../../js/model.js";
const near = (a, b, t = 1e-9, m = "") => assert.ok(Math.abs(a - b) <= t, `${m} ${a} ≠ ${b}`);
const fbRow = (o = {}) => ({ g: { sp: "fb", h: "L|A", a: "L|B", ts: "2026-12-05 15:30", odds: [1.8, 3.8, 4.6], ...o.g }, lh: 1.6, la: 1.0, rho: -0.05, o: o.o || [0.53, 0.25, 0.22], praw: o.praw || [0.58, 0.23, 0.19], warn: o.warn || [] });
const nflRow = (o = {}) => ({ g: { sp: "nfl", h: "DET", a: "ATL", ts: "2026-12-06 19:00", mk: -5.5, tot: 47.5, ...o.g }, mg: 5.0, exp: 46.8, mgRaw: 3.2, expRaw: 44.0, warn: o.warn || [], dSp: o.dSp, dTot: o.dTot });

test("settle: alle Märkte inkl. Push und halbe Linien", () => {
  assert.equal(E.settle("1x2:0", 2, 1), 1); assert.equal(E.settle("1x2:1", 1, 1), 1); assert.equal(E.settle("1x2:2", 1, 1), 0);
  assert.equal(E.settle("dc:1X", 1, 1), 1); assert.equal(E.settle("dc:X2", 2, 1), 0); assert.equal(E.settle("dc:12", 0, 0), 0);
  assert.equal(E.settle("ml:h", 24, 21), 1); assert.equal(E.settle("ml:a", 20, 20), null);
  assert.equal(E.settle("ah:h:-3", 24, 21), null); assert.equal(E.settle("ah:h:-3.5", 24, 21), 0); assert.equal(E.settle("ah:a:3.5", 24, 21), 1); assert.equal(E.settle("ah:a:1.5", 0, 1), 1);
  assert.equal(E.settle("ou:2.5:o", 2, 1), 1); assert.equal(E.settle("ou:2.5:u", 2, 1), 0); assert.equal(E.settle("ou:44:o", 24, 20), null);
  assert.equal(E.settle("tt:h:20.5:o", 24, 3), 1); assert.equal(E.settle("tt:a:20.5:u", 24, 3), 1); assert.equal(E.settle("btts:y", 1, 1), 1); assert.equal(E.settle("btts:n", 1, 0), 1);
});
test("Labels auf Deutsch, Familien und Seiten", () => {
  const nm = { h: "Lions", a: "Falcons" }; assert.equal(E.label("ah:a:3.5", nm, "nfl"), "Falcons +3,5 (Handicap)"); assert.equal(E.label("ou:40.5:o", nm, "nfl"), "Über 40,5 Punkte");
  assert.equal(E.label("tt:h:1.5:u", nm, "fb"), "Lions unter 1,5 Tore (Teamtotal)"); assert.equal(E.label("dc:X2", nm), "Remis oder Falcons (Doppelte Chance)"); assert.equal(E.family("ml:h"), "Sieger"); assert.equal(E.sideOf("dc:1X"), "h"); assert.equal(E.sideOf("ou:2.5:o"), "both");
});
test("Fußball: alle Märkte aus EINER Verteilung, 1X2 = gemischtes Ziel, Gegenseiten summieren zu 1", () => {
  const t = [0.53, 0.25, 0.22]; const c = E.distFb(1.6, 1.0, -0.05, t); const p = (id) => E.probAll(c, [id]);
  near(p("1x2:0"), t[0], 1e-9); near(p("1x2:1"), t[1], 1e-9); near(p("dc:1X"), t[0] + t[1], 1e-9); near(p("dc:12"), 1 - t[1], 1e-9);
  for (const L of [0.5, 1.5, 2.5, 3.5]) near(p("ou:" + L + ":o") + p("ou:" + L + ":u"), 1, 1e-9); near(p("ah:h:-1.5") + p("ah:a:1.5"), 1, 1e-9); near(p("btts:y") + p("btts:n"), 1, 1e-9);
  near(p("tt:h:0.5:o") + p("tt:h:0.5:u"), 1, 1e-9); const g = M.rescaleGrid(M.grid(1.6, 1.0, -0.05), t); near(p("ou:2.5:o"), M.overP(g, 2.5), 1e-6, "wie rescaleGrid");
  const j = E.probAll(c, ["1x2:0", "ou:2.5:o"]); assert.ok(j < Math.min(p("1x2:0"), p("ou:2.5:o"))); let man = 0; for (let x = 0; x < g.length; x++) for (let y = 0; y < g.length; y++) if (x > y && x + y > 2) man += g[x][y]; near(j, man, 1e-6, "Same-Game = Matrixsumme");
});
test("NFL: Margin × Total, Seiten summieren zu 1, Teamtotals konsistent zu Spread und Total", () => {
  const c = E.distNfl(3, 45); const p = (id) => E.probAll(c, [id]);
  near(p("ml:h") + p("ml:a"), 1, 1e-9); near(p("ah:h:-3.5") + p("ah:a:3.5"), 1, 1e-9); near(p("ou:45.5:o") + p("ou:45.5:u"), 1, 1e-9); near(p("tt:h:23.5:o") + p("tt:h:23.5:u"), 1, 1e-6);
  assert.ok(p("ml:h") > 0.55 && p("ml:h") < 0.65, "Heim +3 gewinnt ~59 %"); assert.ok(p("ah:h:3.5") > p("ah:h:-3.5")); assert.ok(p("tt:h:24.5:o") < p("tt:h:20.5:o"));
  const pm = M.marginPmf(3, 13.5, true); const cv = M.cover(pm, -3.5); near(p("ah:h:-3.5"), cv[0] / (cv[0] + cv[2]), 2e-3, "Spread wie Modell");
});
test("evalGame: Spanne enthält p, lohnt-ab ≥ Fair-Quote, Buchmacherquote nur wo bekannt", () => {
  for (const r of [fbRow(), nflRow()]) { const ev = E.evalGame(r, { key: "k", nm: { h: "H", a: "A" } }); assert.ok(ev.length > 15);
    for (const t of ev) { assert.ok(t.lo <= t.p + 1e-9 && t.p <= t.hi + 1e-9, t.id); assert.ok(t.minOdds >= t.fair - 1e-9); if (t.odds) assert.ok(/^(1x2|ah|ou)/.test(t.id)); } }
  const nf = E.evalGame(nflRow(), { key: "k", nm: { h: "H", a: "A" } }); const main = nf.find((t) => t.id === "ah:h:-5.5"); assert.equal(main.odds, 1.909); assert.ok(main.assumed); assert.equal(nf.find((t) => t.id === "ml:h").odds, null);
});
test("Einstufung: Warnungen und Spanne", () => {
  assert.equal(E.rate(0.85, 0.8, false, false).k, "solide"); assert.equal(E.rate(0.85, 0.8, false, true).k, "riskant"); assert.equal(E.rate(0.85, 0.8, true, false).k, "weg"); assert.equal(E.rate(0.55, 0.45, false, false).k, "weg");
  const w = E.warnsFor(nflRow({ dSp: 4.2 }), "ah:h:-5.5", { qb: { h: { p: 0.8, name: "Goff" } } }); assert.ok(w.hard.some((x) => /Goff/.test(x))); assert.ok(w.soft.some((x) => /Modellabweichung/.test(x)));
  const w2 = E.warnsFor(nflRow(), "ou:47.5:o", { qb: { a: { p: 0.3, name: "Penix" } } }); assert.ok(w2.soft.some((x) => /QB-Status unklar/.test(x)));
  assert.ok(E.warnsFor(fbRow({ warn: ["kein Rating: X"] }), "1x2:0").hard.length === 1);
});
test("Sichere Tipps: ein Bein je Spiel, Quotengrenze, keine Finger-weg-Beine; Value ohne Beleg leer", () => {
  const a = E.evalGame(fbRow(), { key: "a", nm: { h: "H", a: "A" } }), b = E.evalGame(nflRow(), { key: "b", nm: { h: "H", a: "A" } }); const s = E.safePicks([...a, ...b], { pMax: 1 / 1.2 });
  assert.equal(s.length, 2); assert.ok(s.every((t) => t.p <= 1 / 1.2 + 1e-9 && t.rating.k !== "weg"));
  const v = E.valuePicks([...a, ...b]); assert.equal(v.proven, false); assert.equal(v.picks.length, 0); const v2 = E.valuePicks([...a, ...b], { minEdge: -1 }); assert.ok(v2.picks.length > 0);
});
test("Einsatz: kein Vorteil → 0; Vorteil → viertel Kelly mit harter Obergrenze 1 %", () => {
  assert.equal(E.stake(0.5, 1.9, 100).eur, 0); const s = E.stake(0.6, 2.0, 1000); near(s.full, 0.2, 1e-9); assert.equal(s.f, 0.01); assert.ok(s.capped); assert.equal(s.eur, 10);
  const s2 = E.stake(0.52, 2.0, 1000); near(s2.f, 0.04 * 0.25, 1e-9);
});
test("Schein: verschiedene Spiele multiplizieren, gleiches Spiel gemeinsam, Marge und schwächstes Bein", () => {
  const ra = fbRow(), rb = nflRow(); const Da = E.dists(ra), Db = E.dists(rb); const ea = E.evalGame(ra, { key: "a", nm: { h: "H", a: "A" } }, Da), eb = E.evalGame(rb, { key: "b", nm: { h: "H", a: "A" } }, Db);
  const L1 = { ...ea.find((t) => t.id === "dc:1X"), cells: Da, odds: 1.25 }, L2 = { ...eb.find((t) => t.id === "ah:a:15.5"), cells: Db, odds: 1.2 };
  const ev = E.slipEval([L1, L2]); near(ev.P, L1.p * L2.p, 1e-9); near(ev.prodOdds, 1.5, 1e-9); near(ev.marginEst, ev.fair / 1.5 - 1, 1e-9); assert.equal(ev.weakest.id, L2.lo < L1.lo ? L2.id : L1.id);
  const L3 = { ...ea.find((t) => t.id === "ou:2.5:o"), cells: Da }; const sg = E.slipEval([{ ...ea.find((t) => t.id === "1x2:0"), cells: Da }, L3], { totalOdds: 3.2 }); assert.ok(sg.sgp); near(sg.P, E.probAll(Da.mix, ["1x2:0", "ou:2.5:o"]), 1e-9); near(sg.odds, 3.2, 1e-9);
  assert.ok(sg.parts[0].corr > 1, "Heimsieg und Über 2,5 positiv korreliert"); const vd = E.verdict(sg, [L1, L3]); assert.ok(vd.lines.some((x) => /Same-Game/.test(x)));
});
test("Vorschläge: 2er bis 5er nur aus soliden Beinen, je Spiel ein Bein; Same-Game-Builder mit verschiedenen Märkten", () => {
  const rows = [0, 1, 2, 3, 4, 5].map((i) => fbRow({ g: { h: "L|H" + i, a: "L|A" + i } })); const all = [], byKey = new Map(), cells = new Map();
  rows.forEach((r, i) => { const D0 = E.dists(r); const ev = E.evalGame(r, { key: "k" + i, nm: { h: "H", a: "A" } }, D0); all.push(...ev); byKey.set("k" + i, ev); cells.set("k" + i, D0); });
  const s = E.safePicks(all, { pMax: 1 / 1.2 }); const sg = E.suggestSlips(s, byKey, cells); assert.ok(sg.length >= 4); for (const x of sg.filter((y) => /er-Kombi/.test(y.kind))) { assert.equal(new Set(x.legs.map((l) => l.key)).size, x.legs.length); assert.ok(x.legs.length <= 5); assert.ok(x.legs.every((l) => l.rating.k === "solide")); }
  const b = sg.find((x) => x.kind === "Same-Game-Builder"); if (b) { assert.equal(new Set(b.legs.map((l) => l.key)).size, 1); assert.equal(new Set(b.legs.map((l) => l.fam)).size, b.legs.length); }
});
test("Zeugnis: Abrechnung protokollierter Tipps, Verlängerung nur 1X2, ROI nur mit Quote, Tages-3er", () => {
  const preds = [
    { key: "1", sp: "fb", ts: "2026-12-01 15:30", hg: 2, ag: 0, ex: { tips: [{ m: "safe", id: "dc:1X", p: 0.8, lo: 0.75, hi: 0.85, r: "solide", o: null }] } },
    { key: "2", sp: "fb", ts: "2026-12-01 18:30", hg: 1, ag: 1, ex: { tips: [{ m: "safe", id: "ou:3.5:u", p: 0.75, lo: 0.72, hi: 0.8, r: "solide", o: null }] } },
    { key: "3", sp: "nfl", ts: "2026-12-01 19:00", hg: 20, ag: 27, ex: { tips: [{ m: "safe", id: "ah:h:5.5", p: 0.7, lo: 0.71, hi: 0.75, r: "solide", o: 1.909, oa: true }] } },
    { key: "4", sp: "fb", ts: "2026-12-02 20:45", hg: 2, ag: 2, et: true, ex: { tips: [{ m: "safe", id: "ou:2.5:o", p: 0.6, lo: 0.55, hi: 0.65, r: "riskant" }, { m: "safe", id: "dc:X2", p: 0.6, lo: 0.55, hi: 0.65, r: "riskant" }] } },
    { key: "5", sp: "fb", ts: "2026-12-09 20:45", ex: { tips: [{ m: "safe", id: "dc:X2", p: 0.6, lo: 0.55, hi: 0.65, r: "riskant" }] } } ];
  const r = E.report(preds); assert.equal(r.all.n, 4); assert.equal(r.solide.n, 3); near(r.solide.hit, 2 / 3, 1e-9); assert.equal(r.riskant.n, 1, "n.V.: nur Doppelte Chance zählt"); assert.equal(r.all.nBets, 1); near(r.all.roi, -1, 1e-9); assert.ok(r.all.assumed);
  assert.equal(r.combo3.n, 1); assert.equal(r.combo3.hit, 0); assert.equal(r.open, 1); near(r.all.brier, ((0.8 - 1) ** 2 + (0.75 - 1) ** 2 + 0.7 ** 2 + (0.6 - 1) ** 2) / 4, 1e-9);
});
test("Begründung: Puffer, Ränge und Kontext", () => {
  const r = nflRow(); const cmp = { groups: [{ rows: [{ id: "pf", h: { rank: [3, 32], txt: "29,4" }, a: { rank: [26, 32], txt: "19,5" } }, { id: "pa", h: { rank: [10, 32] }, a: { rank: [28, 32] } }, { id: "tot", h: { txt: "52,9" }, a: { txt: "45,5" } }] }] };
  const s = E.reasonNfl({ id: "ah:h:-1.5" }, r, cmp, { nm: { h: "Lions", a: "Falcons" } }); assert.match(s, /Puffer zur fairen Linie \+3,5/); assert.match(s, /Offense Lions #3 gegen Defense Falcons #28/);
  const t = E.reasonNfl({ id: "ou:37.5:o" }, r, cmp, { nm: { h: "Lions", a: "Falcons" }, wx: [20, 30, 0] }); assert.match(t, /Wind 20 mph/); assert.match(t, /Gesamtpunkte/);
  const f = E.reasonFb({ id: "1x2:0" }, fbRow(), { nm: { h: "A", a: "B" }, rk: { h: { att: 2, def: 4, n: 18 }, a: { att: 15, def: 16, n: 18 } }, fx: { form_h: 1.2, form_a: -0.8, absA_a: 2 } }); assert.match(f, /Angriff A Rang 2 gegen Abwehr B Rang 16/); assert.match(f, /Ausfälle/);
});

test("Buchmacherquote: Konsens-1X2, Bovada-OU/AH, NFL-Preise statt 1,91 wenn vorhanden", () => {
  const fb = { g: { sp: "fb", odds: [2, 3.4, 3.8], oddsSrc: "Konsens (football-data, Bovada)", oddsMeta: { src: "Konsens (football-data, Bovada)", best: [2.1, 3.6, 4], bestSrc: [["Bovada"], ["football-data"], ["Bovada"]], ou: { line: 2.5, over: 1.87, under: 1.95, src: "Bovada" }, ah: { line: -0.5, home: 1.91, away: 1.95, src: "Bovada" } } } };
  const h = E.bookOdds(fb, "1x2:0"); assert.equal(h.o, 2); assert.match(h.src, /Konsens/); assert.equal(h.best, 2.1);
  const ou = E.bookOdds(fb, "ou:2.5:o"); assert.equal(ou.o, 1.87); assert.equal(ou.src, "Bovada");
  const ah = E.bookOdds(fb, "ah:h:-0.5"); assert.equal(ah.o, 1.91); assert.equal(E.bookOdds(fb, "ah:a:0.5").o, 1.95);
  assert.equal(E.bookOdds(fb, "ou:3.5:o"), null);
  const nfl = { g: { sp: "nfl", mk: 6.5, tot: 44.5, oddsMeta: { src: "Bovada", ml: { home: 2.4, away: 1.61 }, spread: { line: 6.5, home: 1.91, away: 1.91 }, tot: { line: 44.5, over: 1.87, under: 1.95 } } } };
  assert.equal(E.bookOdds(nfl, "ml:h").o, 2.4); assert.equal(E.bookOdds(nfl, "ah:h:6.5").o, 1.91); assert.equal(E.bookOdds(nfl, "ah:h:6.5").assumed, undefined);
  assert.equal(E.bookOdds(nfl, "ou:44.5:u").o, 1.95);
  const assumed = E.bookOdds({ g: { sp: "nfl", mk: 3, tot: 40 } }, "ah:h:3"); assert.equal(assumed.assumed, true);
});

/* ---------- Buchmacherquote je Tipp (1.7.3) ---------- */
test("bookOdds: Zusatzmärkte aus oddsMeta.m (BTTS, Ecken, Linien), Bestpreis mit Anbieter", () => {
  const fb = fbRow({ g: { oddsMeta: { m: { "btts:y": [1.8, 1.9, "Unibet", 1], "co:9.5:o": [1.85, 1.95, "Unibet, Bovada", 2], "ou:3.5:o": [2.2, 2.2, "Bovada", 1] } } } });
  const b = E.bookOdds(fb, "btts:y"); assert.equal(b.o, 1.8); assert.equal(b.best, 1.9); assert.equal(b.bestSrc, "Unibet");
  const c = E.bookOdds(fb, "co:9.5:o"); assert.equal(c.n, 2); assert.match(c.src, /Ø aus 2/); assert.equal(c.bestSrc, "Unibet, Bovada");
  assert.ok(E.marketIds(fb).includes("ou:3.5:o")); assert.equal(E.bookOdds(fb, "btts:n"), null);
  const ids = E.marketIds(fbRow({ g: { oddsMeta: { m: { "ou:5.5:o": [3, 3, "X", 1], "ah:h:-3.5": [3, 3, "X", 1], "tt:a:3.5:o": [3, 3, "X", 1] } } } }));
  assert.ok(ids.includes("ou:5.5:o") && ids.includes("ah:h:-3.5") && ids.includes("tt:a:3.5:o"));
});
test("bookView: Bestpreis mit Anbieter, ✓ ab lohnt ab, darunter gedämpft, angenommen, keine Quote", () => {
  const ok = E.bookView({ odds: 1.8, best: 1.9, bestSrc: "Tipico", oddsSrc: "Ø", minOdds: 1.85 }); assert.equal(ok.k, "ok"); assert.equal(ok.text, "Buchmacher 1,90 (Tipico)"); assert.equal(ok.o, 1.9);
  const low = E.bookView({ odds: 1.7, oddsSrc: "Bovada", minOdds: 1.85 }); assert.equal(low.k, "low"); assert.equal(low.text, "Buchmacher 1,70 (Bovada)");
  assert.equal(E.bookView({ odds: 1.91, assumed: true, minOdds: 1.5 }).k, "asm"); assert.match(E.bookView({ odds: 1.91, assumed: true }).text, /angenommen/);
  assert.equal(E.bookView({ odds: null }).text, "– keine Quote"); assert.equal(E.bookView(null).k, "none");
  assert.match(E.bookView({ odds: 1.9, oddsSrc: "Unibet", minOdds: 1.5, approx: true }).text, /≈ 1,90/);
});
test("topBook: Spitzentipp einer Karte mit Quote, ohne Quote „– keine Quote“", () => {
  const r = fbRow({ g: { odds: [1.8, 3.8, 4.6], oddsSrc: "Konsens", oddsMeta: { best: [1.9, 3.9, 4.8], bestSrc: [["Tipico"], ["X"], ["Y"]], src: "Konsens" } } }); r.pTop = 0.56;
  const t = E.topBook(r); assert.equal(t.o, 1.9); assert.equal(t.src, "Tipico"); assert.equal(t.k, "ok");
  const n = fbRow({ g: { odds: null } }); n.pTop = 0.5; assert.equal(E.topBook(n).text, "– keine Quote");
});

/* ---------- Zeugnis-Einzelliste (1.7.4) ---------- */
test("listTips: Abrechnung wie report, Push und n.V.-Markt draußen, neueste zuerst, PnL und Quelle", () => {
  const preds = [
    { key: "1", sp: "fb", ts: "2026-12-01 15:30", hn: "A", an: "B", comp: "BL1", hg: 2, ag: 0, result: "2:0", oddsSrc: "Unibet", ex: { tips: [{ m: "safe", id: "1x2:0", p: 0.8, lo: 0.75, hi: 0.85, r: "solide", o: 1.7 }] } },
    { key: "2", sp: "fb", ts: "2026-12-01 18:30", hn: "C", an: "D", hg: 1, ag: 1, result: "1:1", ex: { tips: [{ m: "safe", id: "ou:3.5:u", p: 0.75, lo: 0.72, hi: 0.8, r: "solide", o: 1.8 }] } },
    { key: "3", sp: "nfl", ts: "2026-12-01 19:00", hn: "DET", an: "ATL", hg: 20, ag: 27, result: "20:27", ex: { tips: [{ m: "safe", id: "ah:h:5.5", p: 0.7, lo: 0.71, hi: 0.75, r: "solide", o: 1.909, oa: true }] } },
    { key: "4", sp: "fb", ts: "2026-12-02 20:45", hn: "E", an: "F", hg: 2, ag: 2, et: true, result: "2:3 n.V.", ex: { tips: [{ m: "safe", id: "ou:2.5:o", p: 0.6, lo: 0.55, hi: 0.65, r: "riskant" }, { m: "safe", id: "dc:X2", p: 0.6, lo: 0.55, hi: 0.65, r: "riskant" }] } },
    { key: "5", sp: "fb", ts: "2026-12-09 20:45", hn: "G", an: "H", ex: { tips: [{ m: "safe", id: "dc:X2", p: 0.6, lo: 0.55, hi: 0.65, r: "riskant" }] } },
    { key: "6", sp: "fb", ts: "2026-12-03 15:30", hn: "I", an: "J", hg: 1, ag: 1, result: "1:1", ex: { tips: [{ m: "safe", id: "ah:h:0", p: 0.5, lo: 0.48, hi: 0.55, r: "riskant", o: 1.9 }] } },
    { key: "7", sp: "fb", ts: "2026-12-08 18:00", hn: "K", an: "L", hg: 3, ag: 0, result: "3:0", oddsSrc: "Bovada", ex: { tips: [{ m: "value", id: "1x2:0", p: 0.55, lo: 0.5, hi: 0.6, r: "riskant", o: 2.1, os: "Tipico" }] } }
  ];
  const L = E.listTips(preds); const r = E.report(preds);
  assert.equal(L.settled.length, r.all.n); assert.equal(r.all.n, 5); // 4 aus dem alten Fall + Value; Push und n.V.-OU und offen raus
  assert.equal(L.open.length, 1); assert.equal(L.open[0].key, "5"); assert.equal(L.open[0].title, "G – H");
  assert.equal(L.voided.length, 2); // n.V. OU und Push ah:h:-0.5 bei 1:1
  assert.ok(L.voided.some((x) => x.skip === "Push" && x.id === "ah:h:0"));
  assert.ok(L.voided.some((x) => /n\.V\./.test(x.skip) && x.id === "ou:2.5:o"));
  assert.equal(L.settled[0].ts, "2026-12-08 18:00", "neueste zuerst");
  const win = L.settled.find((x) => x.id === "ou:3.5:u"); assert.equal(win.y, 1); near(win.pnl, 0.8, 1e-9); assert.equal(win.title, "C – D");
  const nfl = L.settled.find((x) => x.sp === "nfl"); assert.equal(nfl.title, "ATL @ DET"); assert.equal(nfl.y, 0); near(nfl.pnl, -1, 1e-9); assert.equal(nfl.oa, true);
  const dcEt = L.settled.find((x) => x.id === "dc:X2"); assert.equal(dcEt.y, 1); assert.match(dcEt.why, /90 Min/); assert.equal(dcEt.pnl, null, "ohne Quote kein PnL");
  const v = L.settled.find((x) => x.m === "value"); assert.equal(v.src, "Tipico"); near(v.pnl, 1.1, 1e-9);
  const home = L.settled.find((x) => x.id === "1x2:0" && x.key === "1"); assert.equal(home.src, "Unibet", "1X2-Quelle aus der Prognose, wenn der Tipp keine hat"); near(home.pnl, 0.7, 1e-9);
  assert.equal(E.tipPnl(1, 2), 1); assert.equal(E.tipPnl(0, 2), -1); assert.equal(E.tipPnl(0.5, 2), 0); assert.equal(E.tipPnl(1, null), null);
  // Filter und Kennzahlen der Teilmenge = reportAgg = Tabellenzeile
  assert.equal(E.filterTips(L.settled, { tier: "solide" }, "2026-12-08").length, r.solide.n);
  const fb = E.filterTips(L.settled, { sp: "fb" }, "2026-12-08"); const aFb = E.reportAgg(fb);
  assert.equal(aFb.n, r.fb.n); near(aFb.hit, r.fb.hit, 1e-12); near(aFb.pm, r.fb.pm, 1e-12); assert.equal(aFb.roi, r.fb.roi);
  assert.equal(E.filterTips(L.settled, { range: "heute" }, "2026-12-08").length, 1);
  assert.equal(E.filterTips(L.settled, { range: "7" }, "2026-12-08").every((x) => x.day >= "2026-12-02"), true);
  assert.ok(E.filterTips(L.settled, { range: "7" }, "2026-12-08").some((x) => x.day === "2026-12-02"));
  assert.equal(E.filterTips(L.settled, { hit: "treffer" }, "2026-12-08").every((x) => x.y === 1), true);
  assert.equal(E.filterTips(L.settled, { tier: "value" }, "2026-12-08").length, 1);
  assert.equal(E.dayShift("2026-12-08", -6), "2026-12-02");
});

/* ---------- Quotenbänder (1.7.5) ---------- */
test("bandOf/priceOf: Grenzen 1,50 / 2,20 / 4,00, angenommene Preise zählen nicht", () => {
  assert.equal(E.bandOf(1.49), null); assert.equal(E.bandOf(1.5), "mid"); assert.equal(E.bandOf(2.19), "mid");
  assert.equal(E.bandOf(2.2), "high"); assert.equal(E.bandOf(3.99), "high"); assert.equal(E.bandOf(4), "lotto"); assert.equal(E.bandOf(12), "lotto");
  assert.equal(E.priceOf({ odds: 1.8 }), 1.8); assert.equal(E.priceOf({ odds: 1.8, best: 1.95 }), 1.95);
  assert.equal(E.priceOf({ odds: 1.91, assumed: true }), null); assert.equal(E.priceOf({ odds: null }), null);
});
test("impliedOf: Demarginieren wenn alle Seiten da, sonst 1/Quote", () => {
  const p1 = E.impliedOf("1x2:2", { "1x2:0": 2, "1x2:1": 3.5, "1x2:2": 4 });
  const raw = [1/2, 1/3.5, 1/4], s = raw.reduce((a, b) => a + b, 0);
  near(p1, raw[2] / s, 1e-12);
  near(E.impliedOf("ou:2.5:o", { "ou:2.5:o": 1.9, "ou:2.5:u": 1.9 }), 0.5, 1e-12);
  near(E.impliedOf("btts:y", { "btts:y": 2 }), 0.5, 1e-12);
});
test("rateBand: grün nur wenn Modell ≥ Markt und keine Warnung; nicht die 70-%-Schwelle", () => {
  const g = E.rateBand({ p: 0.48, warn: { hard: [], soft: [] } }, 0.45); assert.equal(g.k, "solide"); assert.equal(g.l, "im Markt");
  const y = E.rateBand({ p: 0.40, warn: { hard: [], soft: [] } }, 0.45); assert.equal(y.k, "riskant"); assert.equal(y.l, "unter Markt");
  const s = E.rateBand({ p: 0.55, warn: { hard: [], soft: ["dünn"] } }, 0.45); assert.equal(s.k, "riskant");
  const r = E.rateBand({ p: 0.8, warn: { hard: ["kein Rating"], soft: [] } }, 0.4); assert.equal(r.k, "weg");
});
test("bandPicks: je Spiel und Band das Bein mit dem höchsten Edge, ohne Warnung/Annahme/Zusatzmarkt", () => {
  const ev = [
    { key: "g1", id: "1x2:0", p: 0.55, lo: 0.5, hi: 0.6, odds: 1.7, rating: { k: "riskant" }, warn: { hard: [], soft: [] }, fam: "Sieger" },
    { key: "g1", id: "1x2:2", p: 0.22, lo: 0.2, hi: 0.25, odds: 4.5, rating: { k: "weg" }, warn: { hard: [], soft: [] }, fam: "Sieger" }, // lotto, edge 4.5*0.22-1=-0.01
    { key: "g1", id: "dc:12", p: 0.78, lo: 0.74, hi: 0.82, odds: 1.25, rating: { k: "solide" }, warn: { hard: [], soft: [] } }, // short, not a band
    { key: "g1", id: "ou:2.5:o", p: 0.52, lo: 0.48, hi: 0.56, odds: 1.85, best: 1.9, rating: { k: "riskant" }, warn: { hard: [], soft: [] }, fam: "Über/Unter" }, // mid, edge 1.9*0.52-1=-0.012 vs 1.7*0.55-1=-0.065 → ou wins
    { key: "g1", id: "co:9.5:o", p: 0.5, lo: 0.45, hi: 0.55, odds: 1.9, extra: true, warn: { hard: [], soft: [] } },
    { key: "g1", id: "ah:h:-0.5", p: 0.48, lo: 0.44, hi: 0.52, odds: 1.91, assumed: true, warn: { hard: [], soft: [] } },
    { key: "g1", id: "btts:n", p: 0.35, lo: 0.3, hi: 0.4, odds: 2.5, rating: { k: "weg" }, warn: { hard: ["kein Rating"], soft: [] } },
    { key: "g2", id: "1x2:1", p: 0.28, lo: 0.25, hi: 0.32, odds: 3.6, oddsSrc: "Unibet", rating: { k: "riskant" }, warn: { hard: [], soft: [] } },
  ];
  const bp = E.bandPicks(ev);
  assert.equal(bp.mid.length, 1); assert.equal(bp.mid[0].id, "ou:2.5:o"); assert.equal(bp.mid[0].key, "g1");
  assert.equal(bp.high.length, 1); assert.equal(bp.high[0].id, "1x2:1"); assert.equal(bp.high[0].key, "g2");
  assert.equal(bp.lotto.length, 1); assert.equal(bp.lotto[0].id, "1x2:2");
  assert.ok(!bp.mid.some((t) => t.id === "co:9.5:o" || t.assumed || t.id === "btts:n" || t.id === "dc:12"));
  const mid = E.bandPicks(ev, { band: "mid" }); assert.equal(mid.length, 1); assert.equal(mid[0].id, "ou:2.5:o");
  const g1 = ev.filter((t) => t.key === "g1"); const lt = E.logTips(g1, [{ ...g1.find((t) => t.id === "dc:12"), rating: { k: "solide" } }], { picks: [] });
  const ms = lt.map((t) => t.m); assert.ok(ms.includes("safe") && ms.includes("mid") && ms.includes("lotto")); assert.ok(!ms.includes("high"));
  const rec = lt.find((t) => t.m === "mid"); assert.equal(rec.id, "ou:2.5:o"); assert.equal(rec.o, 1.9); assert.ok(rec.ip > 0);
});
