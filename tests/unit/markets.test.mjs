import test from "node:test"; import assert from "node:assert/strict";
import { snapshot as S } from "./helpers.mjs"; import * as M from "../../js/model.js"; import * as C from "../../js/calc.js";
const near = (a, b, e = 1e-9, m = "") => assert.ok(Math.abs(a - b) < e, `${m} ${a} ≉ ${b}`); const sum = (a) => a.reduce((x, y) => x + y, 0); const total = (g) => sum(g.map(sum));
const CASES = [[1.4, 1.1, -0.05], [2.6, 0.6, 0], [0.8, 0.7, -0.12], [1.9, 1.9, 0.03], [3.2, 2.4, -0.2], [0.35, 1.2, -0.08]];
const swap = (g) => g[0].map((_, y) => g.map((r) => r[y]));
test("Märkte: eine Verteilung – Matrix, 1X2, Gesamttore und BTTS summieren sich widerspruchsfrei", () => {
  for (const [lh, la, rho] of CASES) {
    const g = M.grid(lh, la, rho); near(total(g), 1, 1e-12, "Matrix"); assert.ok(g.every((r) => r.every((v) => v >= 0)), "keine negativen Zellen");
    const o = M.outcome(g); near(sum(o), 1, 1e-12, "1X2"); const t = M.totDist(g); near(sum(t), 1, 1e-12, "Gesamttore");
    let prev = 1.0000001; for (const L of [0.5, 1.5, 2.5, 3.5, 4.5, 5.5]) { const ov = M.overP(g, L); near(ov, sum(t.slice(Math.floor(L) + 1)), 1e-12, "Über " + L + " = Verteilung"); assert.ok(ov <= prev, "Über fällt mit der Linie"); prev = ov; }
    near(M.overP(g, 0.5), 1 - g[0][0], 1e-12, "Über 0,5 = 1 − 0:0");
    const row0 = sum(g[0]), col0 = sum(g.map((r) => r[0])); near(M.bttsP(g), 1 - row0 - col0 + g[0][0], 1e-12, "BTTS = 1 − (Heim 0) − (Gast 0) + 0:0");
    assert.ok(M.bttsP(g) <= M.overP(g, 1.5) + 1e-12, "BTTS ⊂ Über 1,5"); assert.ok(M.overP(g, 2.5) >= M.overP(g, 3.5), "Linien monoton");
    near(sum(t.map((p, k) => p * k)), sum(g.map((r, x) => sum(r.map((v, y) => v * (x + y))))), 1e-9, "Erwartung Tore");
  }
});
test("Märkte: Handicap passt zu 1X2 (0, ±0,5, ±1, Viertellinien) und ist symmetrisch", () => {
  for (const [lh, la, rho] of CASES) {
    const g = M.grid(lh, la, rho), o = M.outcome(g), gs = swap(g);
    const a0 = M.ahProb(g, 0); near(a0.w, o[0]); near(a0.p, o[1]); near(a0.l, o[2]);
    near(M.ahProb(g, -0.5).w, o[0], 1e-12, "AH −0,5 = Heimsieg"); near(M.ahProb(g, 0.5).w, o[0] + o[1], 1e-12, "AH +0,5 = Heim oder Remis"); near(M.ahProb(g, 0.5).l, o[2], 1e-12);
    for (const h of [-2, -1.5, -1, -0.75, -0.25, 0.25, 0.75, 1, 1.5]) { const a = M.ahProb(g, h); near(a.w + a.p + a.l, 1, 1e-12, "AH " + h + " summiert"); const b = M.ahProb(gs, -h); near(a.w, b.l, 1e-12, "AH " + h + " symmetrisch"); near(a.p, b.p, 1e-12); }
    assert.ok(M.ahProb(g, -1).w <= o[0] + 1e-12 && M.ahProb(g, -1).w >= M.ahProb(g, -2).w, "AH −1 ≤ Heimsieg, monoton");
    const q = M.ahProb(g, -0.25), a1 = M.ahProb(g, 0), a2 = M.ahProb(g, -0.5); near(q.w, 0.5 * (a1.w + a2.w), 1e-12, "Viertellinie = Mittel der Nachbarlinien");
  }
});
test("Märkte: Umgewichtung der Matrix auf 1X2 – 1X2 stimmt exakt, Form innerhalb der Ausgänge bleibt, Über/BTTS bleiben konsistent", () => {
  for (const [lh, la, rho] of CASES) {
    const g = M.grid(lh, la, rho), o = M.outcome(g); const id = M.rescaleGrid(g, o); for (let x = 0; x < g.length; x++) for (let y = 0; y < g.length; y++) near(id[x][y], g[x][y], 1e-12, "Identität");
    const tgt = [0.5, 0.3, 0.2]; const r = M.rescaleGrid(g, tgt); near(total(r), 1, 1e-12); const ro = M.outcome(r); tgt.forEach((p, i) => near(ro[i], p, 1e-12, "1X2 Ziel")); 
    near(r[2][1] / r[1][0], g[2][1] / g[1][0], 1e-9, "Verhältnis innerhalb Heimsieg"); near(r[1][1] / r[0][0], g[1][1] / g[0][0], 1e-9, "Verhältnis innerhalb Remis");
    const t = M.totDist(r); near(sum(t), 1, 1e-12); near(M.overP(r, 2.5), sum(t.slice(3)), 1e-12); const a0 = M.ahProb(r, -0.5); near(a0.w, tgt[0], 1e-12, "AH −0,5 = gemischter Heimsieg"); assert.ok(M.bttsP(r) >= 0 && M.bttsP(r) <= 1);
  }
  const g = M.grid(1.5, 1.2, -0.05); const z = M.rescaleGrid(g, [1, 0, 0]); near(M.outcome(z)[0], 1, 1e-12, "Randfall 100 % Heim"); assert.equal(M.rescaleGrid([[1, 0], [0, 0]], [0.2, 0.5, 0.3]).length, 2);
});
test("Märkte: Rangliste und Detail verwenden bei gemischter 1X2 dieselbe Verteilung (Über/BTTS aus der umgewichteten Matrix)", () => {
  const rows = M.createModel(S, undefined, C.makeHooks({})).topRows(2.5, 1.9, 25, 13.5, 13, 45.2, true, true).filter((r) => r.g.sp === "fb" && r.g.odds && r.blend);
  assert.ok(rows.length >= 3, "Spiele mit Quote " + rows.length);
  for (const r of rows) { const gq = M.rescaleGrid(M.grid(r.lh, r.la, r.rho), r.o); near(sum(r.o), 1, 1e-9, "1X2 summiert"); const oo = M.outcome(gq); r.o.forEach((p, i) => near(oo[i], p, 1e-9, "Matrix hat dieselbe 1X2")); near(r.pOver, M.overP(gq, r.line), 1e-9, "Über-Linie"); near(r.p25, M.overP(gq, 2.5), 1e-9, "Über 2,5"); near(r.bt, M.bttsP(gq), 1e-9, "BTTS"); assert.ok(r.bt <= M.overP(gq, 1.5) + 1e-9); }
  const pure = M.createModel(S).topRows(2.5, 1.9, 25, 13.5, 13, 45.2, true, true).filter((r) => r.g.sp === "fb" && !r.g.odds)[0]; const gp = M.grid(pure.lh, pure.la, pure.rho); near(pure.p25, M.overP(gp, 2.5), 1e-12, "ohne Quote bleibt die reine Matrix");
});
