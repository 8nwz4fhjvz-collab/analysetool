import test from "node:test"; import assert from "node:assert/strict"; import fs from "node:fs"; import path from "node:path";
import { snapshot as S, FX } from "./helpers.mjs"; import * as M from "../../js/model.js"; import * as C from "../../js/calc.js"; import * as NC from "../../js/nflcmp.js";
const near = (a, b, e = 1e-6, m = "") => assert.ok(Math.abs(a - b) < e, `${m} ${a} ≉ ${b}`);
const AUTO = JSON.parse(fs.readFileSync(path.join(FX, "data/auto.json"), "utf8")); const NT = AUTO.nflTeam;
const model = M.createModel(S); const P = model.NFL_PRESETS; const T = NC.mergeTeams(NT, P);

test("Teamvergleich: Pipeline-Daten vollständig (32 Teams, Yards, EPA, Turnover, Ballbesitz, H2H) und konsistent mit dem Snapshot", () => {
  assert.equal(Object.keys(NT.teams).length, 32);
  for (const [t, v] of Object.entries(NT.teams)) { assert.ok(v.all && v.l5 && v.ats && v.ou && v.yds && v.pbp && v.to && v.sacks && v.pen, t + " unvollständig"); assert.equal(v.form.length, 5);
    const pre = P.find((p) => p.t === t); near(v.all.pf, pre.pf, 0.11, t + " Punkte/Spiel gegen NFL_PRE"); near(v.all.pa, pre.pa, 0.11, t + " Gegenpunkte"); assert.equal(v.all.g, pre.n, t + " Spiele"); near(v.all.diff, v.all.pf - v.all.pa, 0.11); near(v.all.tot, v.all.pf + v.all.pa, 0.11);
    assert.ok(v.pbp.epa_o > -0.5 && v.pbp.epa_o < 0.5 && v.pbp.sr_o > 30 && v.pbp.sr_o < 65 && v.pbp.third_o > 20 && v.pbp.third_o < 60 && v.pbp.top > 24 && v.pbp.top < 36, t + " pbp unplausibel " + JSON.stringify(v.pbp)); assert.ok(v.yds.tot > 250 && v.yds.tot < 480, t + " Yards"); }
  const sumDiff = Object.values(NT.teams).reduce((a, v) => a + v.all.diff * v.all.g, 0); assert.ok(Math.abs(sumDiff) < 25, "Punktedifferenzen summieren sich (bis auf Rundung) zu 0: " + sumDiff);
  const sumTO = Object.values(NT.teams).reduce((a, v) => a + v.to.diff, 0); assert.ok(Math.abs(sumTO) <= 2, "Turnover-Differenzen gleichen sich aus " + sumTO);
  assert.ok(NT.h2h["ATL|DET"].length >= 3);
});
test("Teamvergleich: Ränge (1 = beste, Gleichstand teilt Rang), Richtung hi/lo", () => {
  const t = { A: { all: { pf: 30 } }, B: { all: { pf: 25 } }, C: { all: { pf: 25 } }, D: { all: { pf: 20 } } }; const g = (x) => x.all.pf;
  assert.deepEqual(NC.rankOf(t, g, "hi", "A"), [1, 4]); assert.deepEqual(NC.rankOf(t, g, "hi", "B"), [2, 4]); assert.deepEqual(NC.rankOf(t, g, "hi", "C"), [2, 4]); assert.deepEqual(NC.rankOf(t, g, "hi", "D"), [4, 4]);
  assert.deepEqual(NC.rankOf(t, g, "lo", "D"), [1, 4]); assert.equal(NC.rankOf(t, g, null, "A"), null); assert.equal(NC.rankOf(t, g, "hi", "Z"), null);
  const det = NC.rankOf(T, (x) => x.all && x.all.pf, "hi", "DET"); const atl = NC.rankOf(T, (x) => x.all && x.all.pf, "hi", "ATL"); assert.ok(det[0] < atl[0] && det[1] === 32);
});
test("Teamvergleich: DET @ ATL – Vorteile je Zeile, Splits, Werte aus den Pipeline-Daten", () => {
  const c = NC.buildCompare(T, "ATL", "DET", { rest: { h: 7, a: 10 } }); const row = (id) => c.groups.flatMap((g) => g.rows).find((r) => r.id === id);
  assert.ok(c.groups.length === 5 && c.n >= 30, "Zeilen " + c.n);
  assert.equal(row("rec").a.txt, "8-3"); assert.equal(row("rec").h.txt, "3-8"); assert.equal(row("rec").lead, "a");
  assert.equal(row("pf").a.txt, "29,4"); assert.equal(row("pf").h.txt, "19,5"); assert.equal(row("pf").lead, "a"); assert.match(row("pf").a.sub, /letzte 5: 27,8/);
  assert.equal(row("pa").lead, "a", "weniger Gegenpunkte = Vorteil (DET 23,5 gegen ATL 26,0)"); assert.equal(row("tot").lead, null, "Gesamtpunkte ohne Wertung");
  assert.equal(row("rest").a.txt, "10 Tage"); assert.equal(row("rest").lead, "a"); assert.match(row("rest").h.sub, /Bye in Woche 11 schon gehabt/);
  assert.match(row("home").h.txt, /^1-5 · 18,0:30,7$/); assert.equal(row("home").rel, "h"); assert.match(row("away").a.txt, /^2-2 · 30,2:25,8$/);
  assert.equal(row("form").a.txt, "WWWWL"); assert.equal(row("ats").a.txt, "5-5-1"); assert.equal(row("ats").h.txt, "3-8"); assert.equal(row("ou").lead, null);
  assert.equal(row("give").lead, "a"); assert.equal(row("todiff").a.txt, "+2"); assert.equal(row("todiff").h.txt, "-10");
  assert.equal(row("epao").a.txt, "+0,14"); assert.equal(row("epao").h.txt, "-0,07"); assert.equal(row("sro").a.txt, "50,8 %"); assert.equal(row("t3d").lead, "h", "ATL lässt weniger 3rd Downs zu (41,1 gegen 45,3 %)");
  assert.ok(c.advA + c.advH <= c.n && c.advA > c.advH, "DET führt klar: " + c.advA + ":" + c.advH);
  for (const r of c.groups.flatMap((g) => g.rows).filter((x) => x.lead)) { assert.ok(["h", "a"].includes(r.lead)); }
});
test("Teamvergleich: ohne Pipeline-Daten bleiben Elo und Punkteschnitt (nichts erfunden)", () => {
  const t0 = NC.mergeTeams(null, P); const c = NC.buildCompare(t0, "ATL", "DET", {}); const ids = c.groups.flatMap((g) => g.rows).map((r) => r.id);
  assert.deepEqual(ids.sort(), ["diff", "elo", "pa", "pf", "tot"].sort()); const elo = c.groups.flatMap((g) => g.rows).find((r) => r.id === "elo"); assert.equal(elo.a.txt, String(P.find((p) => p.t === "DET").elo)); assert.equal(elo.lead, "a");
  assert.ok(!NC.buildCompare({}, "ATL", "DET", {}).groups.length, "ohne alles keine Gruppen");
});
test("Erwartete Teampunkte: Modell und Markt aus Spread + Total (DET 29,9 – ATL 24,0)", () => {
  const e = NC.expectedPoints({ mg: -5.9, exp: 53.8, mgRaw: -7.3, expRaw: 47.8, mk: 5.5, tot: 54.5 }); near(e.model.a, 29.85, 1e-9); near(e.model.h, 23.95, 1e-9); near(e.market.a, 30.0, 1e-9); near(e.market.h, 24.5, 1e-9); near(e.raw.a, 27.55, 1e-9); near(e.raw.h, 20.25, 1e-9);
  near(e.model.a + e.model.h, 53.8); near(e.market.a + e.market.h, 54.5); assert.equal(NC.expectedPoints({ mg: 1, exp: 40, mk: null, tot: null }).market, null);
  const hm = NC.expectedPoints({ mg: 3, exp: 44, mk: -3, tot: 44 }); near(hm.market.h - hm.market.a, 3); near(hm.model.h - hm.model.a, 3);
  const rows = M.createModel(S, undefined, C.makeHooks({})).topRows(2.5, 1.9, 25, 13.5, 13, 45.2, true, true).filter((r) => r.g.sp === "nfl" && r.g.mk !== null && r.g.tot !== null);
  for (const r of rows) { const x = NC.expectedPoints({ mg: r.mg, exp: r.exp, mgRaw: r.mgRaw, expRaw: r.expRaw, mk: r.g.mk, tot: r.g.tot }); near(x.model.h + x.model.a, r.exp, 1e-9); near(x.model.h - x.model.a, r.mg, 1e-9); near(x.market.h - x.market.a, -r.g.mk, 1e-9); }
});
test("Direktvergleich und HTML: Zusammenfassung, Escaping, Gast links / Heim rechts", () => {
  const h = NC.h2hSummary(NT.h2h["ATL|DET"], "ATL", "DET"); assert.equal(h.n, 6); assert.equal(h.wh + h.wa + h.t, 6); assert.equal(h.wa, 3); near(h.avgMarginH, (-14 + 4 - 1 + 4 - 1 + 13) / 6, 1e-9); assert.equal(NC.h2hSummary([], "A", "B"), null);
  const c = NC.buildCompare(T, "ATL", "DET", { rest: { h: 7, a: 10 } }); const html = NC.compareHtml(c, { names: { h: "Atlanta <Falcons>", a: "Detroit Lions" }, exp: NC.expectedPoints({ mg: -5.9, exp: 53.8, mk: 5.5, tot: 54.5 }), qb: { h: { name: "Michael Penix Jr.", status: "" }, a: { name: "Jared Goff", status: "Questionable" } }, inj: { h: "Out 0", a: "Out 1" }, h2h: h, meta: "Quelle <x>" });
  assert.ok(!html.includes("<Falcons>") && html.includes("&lt;Falcons&gt;") && html.includes("Quelle &lt;x&gt;")); assert.ok(html.indexOf("Detroit Lions") < html.indexOf("Atlanta")); assert.match(html, /Erwartete Teampunkte/); assert.match(html, /Jared Goff \(Questionable\)/); assert.match(html, /Michael Penix Jr\., keine Meldung/); assert.match(html, /Direktvergleich/);
  assert.match(html, /class="cv adv"/); assert.match(html, /#\d+ von 32/);
});
