import test from "node:test"; import assert from "node:assert/strict";
import * as PL from "../../js/plus.js";
test("lineMoves: Fußball ab 5 pp, NFL Spread/Total/Schlüsselzahl, sortiert nach Stärke", () => {
  const rows = [{ key: "a", g: { sp: "fb", h: "X", a: "Y", odds: [1.6, 4.0, 5.5] } }, { key: "b", g: { sp: "fb", odds: [2.0, 3.4, 3.8] } }, { key: "c", g: { sp: "nfl", h: "DET", mk: -6.5, tot: 47 } }, { key: "d", g: { sp: "nfl", h: "KC", mk: -2.5, tot: 44 } }];
  const preds = [{ key: "a", odds0: [2.1, 3.5, 3.6] }, { key: "b", odds0: [2.05, 3.4, 3.7] }, { key: "c", m0: -3.5, t0: 44.5 }, { key: "d", m0: -3.5, t0: 44 }];
  const m = PL.lineMoves(preds, rows, { DET: "Detroit" }); const k = m.map((x) => x.key);
  assert.ok(k.includes("a") && !k.includes("b") && k.includes("c") && k.includes("d")); assert.ok(/Heimsieg/.test(m.find((x) => x.key === "a").txt));
  assert.ok(/Spread Detroit −?-?3,5 → −?-?6,5|Spread Detroit -3,5 → -6,5/.test(m.find((x) => x.key === "c").txt) && /Total 44,5 → 47,0/.test(m.find((x) => x.key === "c").txt)); assert.ok(/Schlüsselzahl/.test(m.find((x) => x.key === "d").txt));
  assert.deepEqual(PL.lineMoves([], rows), []);
});
test("searchTeams: Umlaute/Akzente egal, Wortanfang zuerst, NFL-Kürzel", () => {
  const fb = { "BL1|FC Bayern München": { n: "FC Bayern München", lg: "BL1" }, "BL1|1. FC Köln": { n: "1. FC Köln", lg: "BL1" }, "AE|Sonstiger Verein (kein Rating)": { n: "Sonstiger Verein (kein Rating)", lg: "AE" } };
  assert.equal(PL.searchTeams("munchen", fb, {})[0].key, "BL1|FC Bayern München"); assert.equal(PL.searchTeams("koln", fb, {})[0].fav, "fb:BL1|1. FC Köln");
  assert.equal(PL.searchTeams("det", {}, { DET: "Detroit Lions" })[0].fav, "nfl:DET"); assert.equal(PL.searchTeams("s", fb, {}).length, 0); assert.equal(PL.searchTeams("verein", fb, {}).length, 0);
});
test("gamesOf und toggleFav", () => {
  const G = [{ sp: "fb", h: "BL1|A", a: "BL1|B", ts: "2026-12-06 15:30" }, { sp: "fb", h: "BL1|C", a: "BL1|A", ts: "2026-12-01 15:30" }, { sp: "nfl", h: "DET", a: "GB", ts: "2026-12-07 19:00" }];
  assert.equal(PL.gamesOf("fb:BL1|A", G, "2026-12-05").length, 1); assert.equal(PL.gamesOf("nfl:GB", G, "2026-12-05").length, 1);
  assert.deepEqual(PL.toggleFav(["x"], "y"), ["x", "y"]); assert.deepEqual(PL.toggleFav(["x", "y"], "x"), ["y"]);
});
test("slipText: Beine, Gesamtchance, Hinweis, keine persönlichen Daten", () => {
  const t = PL.slipText([{ label: "Über 1,5 Tore", p: 0.8, fair: 1.25, g: { ts: "2026-12-06 15:30" } }], { P: 0.8, fair: 1.25 }, () => "A – B", (x) => x);
  assert.ok(/1\. A – B \(2026-12-06 15:30 MEZ\): Über 1,5 Tore – Chance 80 %/.test(t) && /keine Gewinngarantie/.test(t));
});

test("slipText: Buchmacher-Quote je Bein oder „– keine Quote“", () => {
  const t = PL.slipText([{ label: "Beide treffen: ja", p: 0.6, fair: 1.67, g: { ts: "2026-12-06 15:30" }, bk: { odds: 1.8, best: 1.9, bestSrc: "Unibet", minOdds: 1.7 } }, { label: "Über 9,5 Ecken", p: 0.5, fair: 2, g: { ts: "2026-12-06 15:30" }, bk: { odds: null } }], null, () => "A – B", (x) => x);
  assert.match(t, /Buchmacher-Quote 1,90 \(Unibet\)/); assert.match(t, /– keine Quote/);
});
