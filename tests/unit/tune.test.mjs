import test from "node:test"; import assert from "node:assert/strict";
import * as TU from "../../js/tune.js"; import * as M from "../../js/model.js"; import * as C from "../../js/calc.js";
// Lernende Feinabstimmung (1.9.0): Standardwerte, Plausibilitätsprüfung, Fit-Richtung, Anwendung in den Hooks
const near = (a, b, t, m = "") => assert.ok(Math.abs(a - b) <= t, `${m} ${a} ≠ ${b}`);
test("setTune: Standard = Verhalten 1.8, unplausible Werte werden verworfen", () => {
  TU.resetTune(); assert.deepEqual(TU.tune(), { fb: { ...TU.TUNE0.fb }, nfl: { ...TU.TUNE0.nfl } }); assert.equal(TU.tuneSrc(), null);
  TU.setTune({ fb: { w: 2, platt: [[9, 0]], wOu: -1 }, nfl: { wS: 0, sdW: 3, sdM: 12 } }); assert.equal(TU.tune().fb.w, 0.1); assert.equal(TU.tune().fb.platt, null); assert.equal(TU.tune().fb.wOu, 1); assert.equal(TU.tune().nfl.wS, 0); assert.equal(TU.tune().nfl.sdW, 13.5); assert.equal(TU.tune().nfl.sdM, 12);
  TU.resetTune();
});
test("applyFb: Mischung + Platt summiert zu 1; a > 1 schärft", () => {
  const p = [0.5, 0.3, 0.2], mk = [0.45, 0.28, 0.27]; const q = TU.applyFb(p, mk, { w: 0, platt: [[1.2, 0], [1.2, 0], [1.2, 0]] }); near(q[0] + q[1] + q[2], 1, 1e-12); assert.ok(q[0] > mk[0], "Favorit schärfer");
  assert.deepEqual(TU.applyFb(p, mk, { w: 1, platt: null }), p);
});
test("fitFb: findet Marktgewicht 0, wenn der Markt die echte Chance ist; wOu lernt Marktanteil", () => {
  let s = 7; const rnd = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; const rows = []; // mulberry32
  for (let i = 0; i < 3000; i++) { const a = 0.25 + 0.5 * rnd(); const mk = [a * 0.75, 0.25, 1 - a * 0.75 - 0.25]; const noise = (rnd() - 0.5) * 0.8; const p = [mk[0] + noise * mk[0], mk[1], 0]; p[2] = 1 - p[0] - p[1]; if (p[2] <= 0.02) continue;
    const u = rnd(); const o = u < mk[0] ? 0 : u < mk[0] + mk[1] ? 1 : 2; const pk = 0.4 + 0.2 * rnd(); rows.push({ p, mk, o, po: Math.min(0.95, Math.max(0.05, pk + (rnd() - 0.5) * 0.3)), pk, y: rnd() < pk ? 1 : 0 }); }
  const f = TU.fitFb(rows); assert.ok(f.w <= 0.1, "Modellgewicht klein: " + f.w); assert.ok(f.wOu <= 0.3, "Über/Unter überwiegend Markt: " + f.wOu);
});
test("lambdaScale trifft die Ziel-Chance für Über 2,5", () => {
  const q = [0.45, 0.27, 0.28]; const s = TU.lambdaScale(1.4, 1.1, -0.05, q, 2.5, 0.58); const g = M.rescaleGrid(M.grid(1.4 * s, 1.1 * s, -0.05), q); near(M.overP(g, 2.5), 0.58, 1e-4); assert.equal(TU.lambdaScale(1.4, 1.1, 0, q, 2.5, 0.999), 1, "unplausibles Ziel → kein Eingriff");
});
test("fitNfl auf synthetischen Spielen: Marktlinie gewinnt, Streuung plausibel", () => {
  let s = 3; const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd()); const rows = [];
  for (let i = 0; i < 400; i++) { const line = (rnd() - 0.4) * 14, tot = 40 + rnd() * 10; const mg = Math.round(line + 12 * gauss()), tt = Math.max(6, Math.round(tot + 12 * gauss())); const hs = Math.round((tt + mg) / 2), as = Math.max(0, tt - hs);
    rows.push({ line, tot, elo: line + 6 * gauss(), tm: tot + 5 * gauss(), hs, as }); }
  const f = TU.fitNfl(rows); assert.ok(f.wS <= 0.15, "Spread-Gewicht " + f.wS); assert.ok(f.sdW >= 9 && f.sdW <= 16 && f.sdM >= 9 && f.sdT >= 9, "Streuungen im Gitter");
});
test("Hooks: gelernte NFL-Streuung setzt die Siegchance, Fußball nutzt Platt", () => {
  TU.setTune({ nfl: { sdW: 11 }, fb: { w: 0, platt: [[1.1, 0], [1.1, 0.1], [1.1, 0]] } });
  const h = C.makeHooks({}); const rows = [{ g: { sp: "nfl", h: "KC", a: "LV" }, o: [0.7, 0.3], mg: 6 }, { g: { sp: "fb", h: "A", a: "B", odds: [2, 3.4, 4] }, o: [0.5, 0.25, 0.25], lh: 1.5, la: 1.1, rho: 0, line: 2.5 }];
  h.post(rows, { fbNm: (x) => x, NFL_NAMES: {} }); near(rows[0].o[0], TU.nflWin(6, 11), 1e-12); assert.ok(rows[0].o[0] > M.marginPmf(6, 13.5, true).filter((x) => x.k > 0).reduce((a, x) => a + x.p, 0), "engere Streuung → klarerer Favorit");
  const mk = M.devigProp([2, 3.4, 4]); const exp = TU.applyFb([0.5, 0.25, 0.25], mk); rows[1].o.forEach((x, i) => near(x, exp[i], 1e-12)); assert.equal(rows[1].blend, 0); TU.resetTune();
});
