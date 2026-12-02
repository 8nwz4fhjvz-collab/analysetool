import test from "node:test"; import assert from "node:assert/strict";
import { snapshot as S } from "./helpers.mjs"; import * as M from "../../js/model.js";
const model = M.createModel(S); const rows = model.topRows(2.5, 1.9, 25, 13.5, 13, 45.2, true, true);
const near = (a, b, e = 0.002) => assert.ok(Math.abs(a - b) < e, `${a} ≉ ${b}`);

test("Snapshot enthält alle Pflichtfelder", () => {
  for (const k of ["FB_LGS", "FB_T", "FB_FIX", "NFL_FIX", "NFL_PRE", "NFL_START", "NFL_NAMES", "NFL_INJ", "NFL_WX", "COMP_NAME", "STAND_T", "espnMap", "generatedAt"]) assert.ok(S[k] !== undefined, k);
  assert.equal(S.FB_FIX.length, 234); assert.equal(S.NFL_FIX.length, 14); assert.equal(S.schema, 1);
});
test("Alle Spiele werden durchgerechnet, 1X2 summiert zu 100 %", () => {
  assert.equal(rows.length, 248);
  for (const r of rows) { assert.ok(Math.abs(r.o.reduce((a, b) => a + b, 0) - 1) < 0.01, r.g.h); assert.ok(r.pTop >= 0.33 && r.pTop <= 1); }
});
test("Referenzwerte stimmen mit der Canvas-Page überein", () => {
  const a = rows.find((r) => r.g.h === "BL1|Bayer 04 Leverkusen" && r.g.a === "BL1|RB Leipzig"); near(a.o[0], 0.471); near(a.o[1], 0.213); near(a.o[2], 0.316);
  const b = rows.find((r) => r.g.h === "BL1|FC Bayern München" && r.g.comp === "CL"); assert.ok(b); near(b.o[0], 0.88, 0.01); assert.ok(b.warn.some((w) => w.startsWith("kein Rating")));
});
test("Poisson-Raster: Randverteilungen und Märkte konsistent", () => {
  const g = M.grid(1.6, 1.1, -0.05); const o = M.outcome(g); near(o.reduce((a, b) => a + b, 0), 1, 1e-6); near(M.overP(g, 2.5) + (1 - M.overP(g, 2.5)), 1, 1e-9); assert.ok(M.overP(g, 1.5) > M.overP(g, 2.5) && M.overP(g, 2.5) > M.overP(g, 3.5)); assert.ok(M.bttsP(g) > 0 && M.bttsP(g) < 1);
  const sw = M.outcome(M.grid(1.1, 1.6, -0.05)); near(o[0], sw[2], 1e-9); near(o[2], sw[0], 1e-9);
});
test("NFL: Margenverteilung, Cover und Totals", () => {
  const pm = M.marginPmf(-3.5, 13.5, true); near(pm.reduce((a, x) => a + x.p, 0), 1, 1e-6); const cv = M.cover(pm, -3.5); near(cv[0] + cv[1] + cv[2], 1, 1e-6);
  const nfl = rows.filter((r) => r.g.sp === "nfl"); assert.equal(nfl.length, 14); for (const r of nfl) { near(r.o[0] + r.o[1], 1, 1e-9); assert.ok(r.exp > 25 && r.exp < 70, "Total " + r.exp); }
  const t = M.totPmf(45, 13); near(t.reduce((a, x) => a + x.p, 0), 1, 1e-6);
});
test("Elo: Heimvorteil und Symmetrie", () => {
  const ms = [{ day: 1, h: "A", a: "B", hg: 24, ag: 17, odds: [-3] }, { day: 8, h: "B", a: "A", hg: 20, ag: 20, odds: [2] }];
  const r = M.runElo(ms, { k: 20, hfa: 1.9, epp: 25, regress: 1 / 3, sd: 13.5, mov: true }); near(r.rating.A + r.rating.B, 3000, 1e-6); assert.ok(r.rows[0].pw > 0.5);
});
test("Entfernen der Buchmacher-Marge: alle Methoden summieren zu 1", () => {
  const o = [2.1, 3.4, 3.6]; for (const f of [M.devigProp, M.devigPower, M.devigShin]) { const p = f(o); near(p.reduce((a, b) => a + b, 0), 1, 1e-6); assert.ok(p[0] > p[1] && p[0] > p[2]); }
});
test("Quotenumrechnung", () => { near(M.decOfAm(110), 2.1, 1e-9); near(M.decOfAm(-200), 1.5, 1e-9); assert.equal(M.amOfDec(2.1), "+110"); assert.equal(M.amOfDec(1.5), "-200"); near(M.pAm(110), 100 / 210, 1e-9); assert.equal(M.D(1.5, 2), "1,50"); assert.equal(M.P(0.4762, 1), "47,6 %"); assert.equal(M.SG(-1.23, 1), "-1,2"); });
test("Teamnamen und Ligabasis: fbLam nutzt Ligaparameter", () => {
  const lam = model.fbLam("BL1|Bayer 04 Leverkusen", "BL1|RB Leipzig", "auto"); assert.equal(lam.kind, "Liga"); assert.ok(lam.lh > 0.5 && lam.lh < 4);
  const x = model.fbLam("BL1|Bayer 04 Leverkusen", "E0|Arsenal", "EUR"); assert.equal(x.kind, "Ligenübergreifend"); assert.ok(x.warn.length >= 1);
});
