import test from "node:test"; import assert from "node:assert/strict";
import * as X from "../../js/extra.js"; import * as E from "../../js/expert.js";
const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, a + " ≈ " + b);
test("nbPmf: Summe 1, Mittelwert, Poisson-Grenzfall", () => {
  for (const r of [5, 35, Infinity]) { const p = X.nbPmf(9.7, r, 80); near(p.reduce((a, b) => a + b, 0), 1, 1e-6); near(p.reduce((a, b, i) => a + i * b, 0), 9.7, 1e-3); }
  const po = X.nbPmf(2, Infinity, 10); near(po[0], Math.exp(-2)); near(po[2], Math.exp(-2) * 2); assert.ok(X.nbPmf(10, 5)[0] > X.nbPmf(10, Infinity)[0], "Überdispersion: mehr Masse an den Rändern");
});
test("countExp: Durchschnittsteams = Ligaschnitt; Schrumpfung mit wenigen Spielen", () => {
  const L = { h: 5.2, a: 4.4 }; const avg = { f: 4.8, a: 4.8, g: 10 }; const e = X.countExp(avg, avg, L, 40); near(e.h, 5.2); near(e.a, 4.4);
  const strong = { f: 8, a: 3, g: 10 }; const e2 = X.countExp(strong, avg, L, 40); assert.ok(e2.h > 5.2 && e2.h < 5.2 * 8 / 4.8, "geschrumpft"); assert.ok(e2.a < 4.4);
});
test("htMarkets: 1X2 summiert zu 1, Über 0,5 = 1 − P(0:0)", () => {
  const m = X.htMarkets(1.6, 1.1, 0.445); near(m.p1x2[0] + m.p1x2[1] + m.p1x2[2], 1, 1e-9); near(m.over[0.5], 1 - Math.exp(-(1.6 + 1.1) * 0.445), 1e-9); assert.ok(m.p1x2[0] > m.p1x2[2]);
});
test("extraLegs: Ecken, Gelbe, Halbzeit im Format der Expertenliste; ohne Detaildaten nur Halbzeit", () => {
  const cells = E.distFb(1.6, 1.1, -0.05, null); const D = { mix: cells, pure: E.distFb(1.8, 1.0, -0.05, null), mkt: null };
  const th = { g: 12, cf: 6.1, ca: 4.0, yf: 1.8, ya: 2.2 }, ta = { g: 12, cf: 4.2, ca: 5.5, yf: 2.4, ya: 1.9 }; const L = { nDet: 120, chH: 5.1, chA: 4.4, yH: 1.9, yA: 2.3 };
  const legs = X.extraLegs({ key: "k", D, th, ta, L, nm: { h: "A", a: "B" }, rate: E.rate, band: 0.02 });
  const fam = (f) => legs.filter((t) => t.fam === f); assert.equal(fam("Ecken").length, 12); assert.equal(fam("Gelbe Karten").length, 8); assert.equal(fam("Halbzeit").length, 7);
  for (const t of legs) { assert.ok(t.lo <= t.p && t.p <= t.hi); near(t.fair, 1 / t.p); assert.ok(t.extra && t.odds === null && ["solide", "riskant", "weg"].includes(t.rating.k)); }
  const o = legs.find((t) => t.id === "co:9.5:o"), u = legs.find((t) => t.id === "co:9.5:u"); near(o.p + u.p, 1, 1e-9); assert.ok(/Ecken/.test(o.why));
  const only = X.extraLegs({ key: "k", D, th: null, ta: null, L: null, rate: E.rate }); assert.ok(only.length === 7 && only.every((t) => t.fam === "Halbzeit"));
});
