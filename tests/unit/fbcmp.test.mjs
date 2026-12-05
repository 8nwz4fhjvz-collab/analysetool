import test from "node:test"; import assert from "node:assert/strict";
import * as FC from "../../js/fbcmp.js";
const T = {
  "E0|A": { lg: "E0", n: 4, pos: 1, g: 10, pts: 25, ppg: 2.5, gf: 2.1, ga: 0.8, gd: 13, form: "WWDWW", l5: { pts: 13, ppg: 2.6, gf: 2, ga: 1 }, xgf: 2.0, xga: 0.9, sf: 15, cs: 0.5, ht: { lead: 0.6, draw: 0.3, behind: 0.1, conv: 0.9, nlead: 6, comeback: 0.5, nbeh: 1, hgf: 1, hga: 0.3, g2: 0.55 } },
  "E0|B": { lg: "E0", n: 4, pos: 4, g: 10, pts: 8, ppg: 0.8, gf: 0.9, ga: 1.9, gd: -10, form: "LLDLW", l5: { pts: 4, ppg: 0.8, gf: 1, ga: 2 }, xgf: 1.0, xga: 1.8, sf: 9, cs: 0.1 },
  "E0|C": { lg: "E0", n: 4, pos: 2, g: 10, pts: 20, ppg: 2.0, gf: 1.5, ga: 1.0, gd: 5, sf: 12 },
  "E0|D": { lg: "E0", n: 4, pos: 3, g: 10, pts: 12, ppg: 1.2, gf: 1.2, ga: 1.4, gd: -2, sf: 11 },
  "BL3|X": { lg: "BL3", n: 20, pos: 1, g: 10, pts: 30, ppg: 3, gf: 4, ga: 0, gd: 40 },
};
test("rankIn: Rang nur innerhalb der eigenen Liga, Richtung beachtet", () => {
  assert.deepEqual(FC.rankIn(T, (t) => t.gf, "hi", "E0|A"), [1, 4]); assert.deepEqual(FC.rankIn(T, (t) => t.ga, "lo", "E0|B"), [4, 4]);
  assert.equal(FC.rankIn(T, (t) => t.gf, "hi", "BL3|X"), null, "zu kleine Vergleichsgruppe -> kein Rang"); assert.equal(FC.rankIn(T, (t) => t.xgf, null, "E0|A"), null);
});
test("buildCompare: Vorteile, Tabellenplatz als Rang, fehlende Werte werden ausgeblendet", () => {
  const c = FC.buildCompare(T, "E0|A", "E0|B", { rest: { h: 3, a: 6 } }); const row = (id) => c.groups.flatMap((g) => g.rows).find((r) => r.id === id);
  assert.equal(row("gf").lead, "h"); assert.equal(row("ga").lead, "h"); assert.equal(row("rest").lead, "a"); assert.deepEqual(row("pos").h.rank, [1, 4]); assert.deepEqual(row("pos").a.rank, [4, 4]);
  assert.equal(row("cf"), undefined, "keine Ecken-Daten -> Zeile fehlt"); assert.ok(c.advH > c.advA); assert.equal(row("hconv").h.txt, "90 %");
});
test("tableSituation: Abstand zu Platz 4 und zur Abstiegszone", () => {
  const L = { n: 18, p1: 30, p4: 22, p5: 20, safe: 12, rel: 10, relN: 3, games: 34 };
  assert.equal(FC.tableSituation({ pos: 2, pts: 28, g: 17 }, L).txt, "8 Pkt. vor Platz 5, 18 Pkt. vor der Abstiegszone"); assert.equal(FC.tableSituation({ pos: 17, pts: 9, g: 17 }, L).txt, "13 Pkt. hinter Platz 4, 3 Pkt. hinter dem rettenden Platz");
  assert.equal(FC.tableSituation({ pos: 2, pts: 28, g: 17 }, L).sub, "Saison zu 50 % gespielt"); assert.equal(FC.tableSituation(null, L), null);
});
test("h2hSummary und expGoals", () => {
  const s = FC.h2hSummary([{ d: "2026-01-01", h: "A", a: "B", hg: 2, ag: 0 }, { d: "2025-05-01", h: "B", a: "A", hg: 1, ag: 1 }, { d: "2024-05-01", h: "B", a: "A", hg: 3, ag: 1 }], "A", "B");
  assert.deepEqual([s.n, s.wh, s.d, s.wa, s.gh, s.ga], [3, 1, 1, 1, 4, 4]); assert.equal(FC.h2hSummary([], "A", "B"), null);
  const e = FC.expGoals([[0.25, 0.25], [0.25, 0.25]]); assert.deepEqual([e.h, e.a], [0.5, 0.5]);
});
test("missing: ehrlich benannt, was fehlt", () => {
  const m = FC.missing(T["BL3|X"], T["E0|A"], { inj: null, wx: false, h2h: false }); assert.ok(m.some((x) => /3\. Liga: keine freie Quelle/.test(x))); assert.ok(m.some((x) => /Ausfälle/.test(x))); assert.ok(m.some((x) => /Ballbesitz/.test(x)));
  const m2 = FC.missing(T["E0|A"], T["E0|B"], { inj: { h: "", a: "" }, wx: true, h2h: true }); assert.equal(m2.length, 1);
});
test("mergeTeams: Modellstärke aus FB_T, Platzhalter ohne Rating übersprungen", () => {
  const m = FC.mergeTeams({ teams: { "E0|A": { lg: "E0", gf: 2 } } }, [["E0", "A", 1.1, 0.9, 30], ["AE", "Sonstiger Verein (kein Rating)", 0.6, 1.5, 0], ["E1", "Z", 1, 1, 20]]);
  assert.equal(m["E0|A"].ma, 1.1); assert.equal(m["E0|A"].gf, 2); assert.equal(m["E1|Z"].md, 1); assert.equal(Object.keys(m).length, 2);
});
