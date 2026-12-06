import test from "node:test"; import assert from "node:assert/strict";
import * as E from "../../js/expert.js";
// Tagesscheine: Pool, Auswahl (gegen Brute Force), Abrechnung, Protokoll
const near = (a, b, t = 1e-9, m = "") => assert.ok(Math.abs(a - b) <= t, `${m} ${a} ≠ ${b}`);
const tip = (key, id, p, o, x = {}) => ({ key, id, p, odds: o, best: null, assumed: false, label: id, fam: "x", sp: "fb", warn: { hard: [], soft: [] }, ...x });
// Spiel mit beiden Seiten eines 1X2-Marktes, damit die Marktchance (demarginiert) bekannt ist
const g1x2 = (key, os, ps) => os.map((o, i) => tip(key, "1x2:" + i, ps[i], o));
const meta = (key) => ({ ts: "2026-12-06 15:30", day: "2026-12-06", title: key, comp: "X" });
test("cleanMarket: nur Märkte ohne Einsatz-zurück-Fall", () => {
  for (const id of ["1x2:0", "dc:1X", "btts:y", "ml:h", "ou:2.5:o", "ou:0.5:u", "ah:h:-1.5", "ah:a:2.5", "tt:h:1.5:u"]) assert.equal(E.cleanMarket(id), true, id);
  for (const id of ["ou:3:u", "ou:2.25:o", "ah:h:0", "ah:h:-3", "ah:h:0.25", "tt:a:2:o", "co:9.5:o", "ht1x2:0", "yc:3.5:o"]) assert.equal(E.cleanMarket(id), false, id);
});
test("slipPool: filtert Zusatzmärkte, harte Warnungen, angenommene Preise, fehlenden Marktvergleich und zu große Modellabweichung", () => {
  const all = [...g1x2("a", [2.0, 3.4, 3.8], [0.5, 0.27, 0.23]),
    tip("a", "ou:3:u", 0.6, 1.9), tip("a", "ou:2.5:o", 0.5, 1.9), tip("a", "ou:2.5:u", 0.5, 1.95), tip("a", "co:9.5:o", 0.7, 1.9), tip("a", "btts:y", 0.6, 1.9, { warn: { hard: ["x"], soft: [] } }),
    tip("a", "btts:n", 0.55, 1.9, { assumed: true }), tip("a", "dc:1X", 0.85, 1.4), // dc: kein Gegenpreis -> kein Marktvergleich? (alle drei dc-Preise nötig)
    tip("a", "tt:h:1.5:u", 0.95, 1.5), tip("a", "tt:h:1.5:o", 0.05, 2.9)];
  const g = E.slipPool(all, { day: "2026-12-06", meta }); assert.equal(g.length, 1); const ids = g[0].legs.map((l) => l.id);
  assert.ok(ids.includes("1x2:0") || ids.includes("1x2:2") || ids.includes("1x2:1") || ids.includes("ou:2.5:u") || ids.includes("ou:2.5:o"));
  for (const bad of ["ou:3:u", "co:9.5:o", "btts:y", "btts:n", "dc:1X"]) assert.ok(!ids.includes(bad), bad + " darf nicht im Pool sein");
  assert.ok(!ids.includes("tt:h:1.5:u"), "Modell 95 % gegen Markt ~64 %: Abweichung über 10 Punkte");
  for (const l of g[0].legs) assert.ok(l.p - l.ip <= E.SLIP.maxGap + 1e-9 && l.o >= E.SLIP.minLegOdds);
  assert.equal(E.slipPool(all, { day: "2026-12-07", meta }).length, 0, "anderer Tag");
});
// Brute Force: beste Kombination (höchstes Produkt der Auswahl-Chancen) mit Gesamtquote im Band, ein Bein je Spiel
function brute(games, band) {
  let best = null; const n = games.length;
  const rec = (i, o, lp, picked) => { if (o > band.hi + 1e-12 || picked.length > band.maxLegs) return; if (i === n) { if (picked.length >= 2 && o >= band.lo - 1e-12 && (!best || lp > best.lp)) best = { lp, o, picked: picked.slice() }; return; }
    rec(i + 1, o, lp, picked); for (const l of games[i].legs) { picked.push(l); rec(i + 1, o * l.o, lp + l.lp, picked); picked.pop(); } };
  rec(0, 1, 0, []); return best;
}
test("buildSlip: gültig (Band, ein Bein je Spiel, ≥ 2 Beine) und nahe am Brute-Force-Optimum", () => {
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let t = 0; t < 25; t++) {
    const games = []; const ng = 4 + Math.floor(rnd() * 4);
    for (let i = 0; i < ng; i++) { const legs = []; const nl = 1 + Math.floor(rnd() * 3); for (let j = 0; j < nl; j++) { const o = 1.2 + rnd() * 2.2, p = Math.min(0.95, (1 / o) * (0.95 + rnd() * 0.2)); legs.push({ key: "g" + i, id: "m" + j, p, o, ip: 1 / o * 0.93, soft: 0, ts: "2026-12-06 1" + i + ":00", lp: Math.log(p), lo: Math.log(o), label: "m", src: "B", sp: "fb", title: "g" + i }); } games.push({ key: "g" + i, legs }); }
    for (const band of E.SLIP_BANDS) { const s = E.buildSlip(games, band), b = brute(games, band);
      if (!b) { assert.equal(s, null, "kein Optimum, kein Schein"); continue; }
      assert.ok(s, "Schein erwartet"); assert.ok(s.o >= band.lo - 1e-9 && s.o <= band.hi + 1e-9, "Quote im Band " + s.o); assert.ok(s.legs.length >= 2 && s.legs.length <= band.maxLegs);
      assert.equal(new Set(s.legs.map((l) => l.key)).size, s.legs.length, "ein Bein je Spiel");
      const lp = s.legs.reduce((a, l) => a + Math.log(l.p), 0); assert.ok(lp >= b.lp - 0.02, `Optimum ${b.lp} vs ${lp}`);
      near(s.o, s.legs.reduce((a, l) => a * l.o, 1), 1e-9); near(s.p, Math.exp(lp), 1e-9); } }
});
test("buildDaySlips: ehrliche Leere (zu wenige Spiele, Band nicht erreichbar)", () => {
  const one = g1x2("a", [1.3, 5, 9], [0.72, 0.18, 0.1]); let d = E.buildDaySlips(one, { day: "2026-12-06", meta }); assert.equal(d.slips.length, 4); assert.ok(d.slips.every((x) => !x.slip && /mindestens zwei|Nur ein Spiel/.test(x.why)));
  const two = ["a", "b"].flatMap((k) => [tip(k, "ou:2.5:o", 0.55, 1.6), tip(k, "ou:2.5:u", 0.45, 2.3)]); d = E.buildDaySlips(two, { day: "2026-12-06", meta });
  const q10 = d.slips.find((x) => x.band.id === "q10"); assert.equal(q10.slip, null); assert.match(q10.why, /zu niedrig/);
  const q58 = d.slips.find((x) => x.band.id === "q58"); assert.ok(q58.slip && q58.slip.o >= 5, "2,3 × 2,3 = 5,29 liegt im Band 5–8");
  assert.equal(E.buildDaySlips([], { day: "2026-12-06", meta }).nGames, 0);
});
const rec = (legs, o = {}) => ({ id: "2026-12-06|q4", day: "2026-12-06", band: "q4", o: legs.reduce((a, l) => a * l.o, 1), p: 0.4, ip: 0.3, legs: legs.map((l, i) => ({ k: "k" + i, ts: "2026-12-06 1" + i + ":00", t: "t", lb: "l", sp: "fb", ip: 0.5, p: 0.55, bk: "B", ...l })) , ...o });
const preds = (arr) => new Map(arr.map((p, i) => ["k" + i, { key: "k" + i, sp: "fb", ...p }]));
test("settleSlip: alle Treffer, Verlust, offen, Einsatz zurück als 1,0, Verlängerung nur 1X2/DC", () => {
  const r2 = rec([{ id: "1x2:0", o: 2 }, { id: "ou:2.5:o", o: 1.8 }]);
  let s = E.settleSlip(r2, preds([{ hg: 2, ag: 0 }, { hg: 2, ag: 1 }])); assert.equal(s.st, "win"); near(s.ret, 3.6); near(s.pnl, 2.6);
  s = E.settleSlip(r2, preds([{ hg: 2, ag: 0 }, { hg: 1, ag: 1 }])); assert.equal(s.st, "lose"); assert.equal(s.pnl, -1);
  s = E.settleSlip(r2, preds([{ hg: 2, ag: 0 }, {}])); assert.equal(s.st, "open"); assert.equal(s.pnl, null);
  s = E.settleSlip(r2, preds([{ hg: 0, ag: 1 }, {}])); assert.equal(s.st, "lose", "ein verlorenes Bein genügt, auch wenn ein anderes noch offen ist");
  const push = rec([{ id: "ml:h", o: 1.9 }, { id: "ou:2.5:o", o: 1.8 }]); s = E.settleSlip(push, preds([{ hg: 20, ag: 20, sp: "nfl" }, { hg: 2, ag: 1 }])); assert.equal(s.st, "win"); near(s.ret, 1.8, 1e-9, "Push zählt als Quote 1,0");
  const allVoid = rec([{ id: "ml:h", o: 1.9 }, { id: "ml:a", o: 1.9 }]); s = E.settleSlip(allVoid, preds([{ hg: 20, ag: 20 }, { hg: 20, ag: 20 }])); assert.equal(s.st, "void"); assert.equal(s.pnl, 0);
  const et = rec([{ id: "1x2:1", o: 3.2 }, { id: "ou:1.5:o", o: 1.3 }]); s = E.settleSlip(et, preds([{ hg: 1, ag: 1, et: true }, { hg: 3, ag: 0, et: true }])); assert.equal(s.st, "win", "n.V.: 1X2 zählt als Remis, Über/Unter zählt nicht (Einsatz zurück)"); near(s.ret, 3.2);
});
test("slipReport: Trefferquote, erwartete Chance, ROI je Band; offene und ungültige getrennt", () => {
  const mk = (id, band, o) => ({ ...rec([{ id: "1x2:0", o }, { id: "1x2:0", o: 1 + 1e-9 }]), id, band, o, p: 0.5, ip: 0.4, day: "2026-12-06" });
  const lose = { ...mk("a2", "q4", 4), legs: [{ k: "z", id: "1x2:0", o: 4, ts: "t" }] }, win = { ...mk("a1", "q4", 4), legs: [{ k: "y", id: "1x2:0", o: 4, ts: "t" }] }, open = { ...mk("a4", "q4", 4), legs: [{ k: "x", id: "1x2:0", o: 4, ts: "t" }] };
  const rep = E.slipReport([win, lose, open], [{ key: "y", hg: 1, ag: 0 }, { key: "z", hg: 0, ag: 1 }, { key: "x" }]);
  const b = rep.byBand.q4; assert.equal(b.n, 2); assert.equal(b.open, 1); near(b.hit, 0.5); near(b.pm, 0.5); near(b.roi, (3 - 1) / 2); near(b.ipm, 0.4); assert.equal(rep.byBand.q2.n, 0);
});
test("mergeSlipLog: je Tag und Band ein Schein, nach dem ersten Anstoß eingefroren, leere Neuberechnung löscht nur Offenes", () => {
  const band = E.SLIP_BAND_OF.q2; const sl = (o, ts) => ({ band: "q2", legs: [{ key: "a", id: "1x2:0", p: 0.6, o, ip: 0.5, src: "B", ts, title: "T", label: "L", sp: "fb" }, { key: "b", id: "1x2:0", p: 0.6, o: 1.1, ip: 0.5, src: "B", ts, title: "T", label: "L", sp: "fb" }], o: o * 1.1, p: 0.36, ip: 0.25, r: { k: "solide" } });
  const isStarted = (ts) => ts <= "2026-12-06 12:00"; const now = "2026-12-06T10:00:00Z";
  let log = E.mergeSlipLog([], [{ day: "2026-12-06", slips: [{ band, slip: sl(1.9, "2026-12-06 15:00") }] }], { now, isStarted });
  assert.equal(log.length, 1); assert.equal(log[0].o, 2.09);
  log = E.mergeSlipLog(log, [{ day: "2026-12-06", slips: [{ band, slip: sl(2.0, "2026-12-06 15:00") }] }], { now, isStarted }); assert.equal(log[0].legs[0].o, 2.0, "noch nicht begonnen: wird fortgeschrieben");
  log = E.mergeSlipLog(log, [{ day: "2026-12-06", slips: [{ band, slip: sl(3.0, "2026-12-06 11:00") }] }], { now, isStarted }); assert.equal(log[0].legs[0].o, 3.0, "alte Version war noch nicht begonnen: ersetzt");
  log = E.mergeSlipLog(log, [{ day: "2026-12-06", slips: [{ band, slip: sl(4.0, "2026-12-06 16:00") }] }], { now, isStarted }); assert.equal(log[0].legs[0].o, 3.0, "erstes Spiel hat begonnen: eingefroren");
  log = E.mergeSlipLog(log, [{ day: "2026-12-06", slips: [{ band, slip: null }] }], { now, isStarted }); assert.equal(log.length, 1, "eingefrorener Schein bleibt auch bei leerer Neuberechnung");
  log = E.mergeSlipLog(log, [{ day: "2026-12-07", slips: [{ band, slip: sl(2.0, "2026-12-07 15:00") }] }], { now, isStarted }); assert.equal(log.length, 2);
  log = E.mergeSlipLog(log, [{ day: "2026-12-07", slips: [{ band, slip: null }] }], { now, isStarted, keepFrom: "2026-12-06" }); assert.equal(log.length, 1, "offener Schein verschwindet, wenn kein guter mehr da ist");
  log = E.mergeSlipLog(log, [], { now, isStarted, keepFrom: "2026-12-07" }); assert.equal(log.length, 0, "alte Tage werden entfernt");
});
test("settle (vorkompiliert) liefert dasselbe wie die Referenz-Implementierung", () => {
  const ref = (id, hg, ag) => { const p = String(id).split(":"); const d = hg - ag, t = hg + ag; const cmp = (v) => (Math.abs(v) < 1e-9 ? null : v > 0 ? 1 : 0);
    switch (p[0]) { case "1x2": return (+p[1] === 0 ? d > 0 : +p[1] === 1 ? d === 0 : d < 0) ? 1 : 0; case "dc": return (p[1] === "1X" ? d >= 0 : p[1] === "X2" ? d <= 0 : d !== 0) ? 1 : 0; case "ml": return d === 0 ? null : (p[1] === "h" ? d > 0 : d < 0) ? 1 : 0;
      case "ah": return cmp((p[1] === "h" ? d : -d) + +p[2]); case "ou": { const r = cmp(t - +p[1]); return r === null ? null : p[2] === "o" ? r : 1 - r; } case "tt": { const s = p[1] === "h" ? hg : ag; const r = cmp(s - +p[2]); return r === null ? null : p[3] === "o" ? r : 1 - r; } case "btts": return ((hg > 0 && ag > 0) === (p[1] === "y")) ? 1 : 0; } return null; };
  const ids = ["1x2:0", "1x2:1", "1x2:2", "dc:1X", "dc:X2", "dc:12", "ml:h", "ml:a", "ah:h:-1.5", "ah:a:1.5", "ah:h:-3", "ah:a:0", "ou:2.5:o", "ou:2.5:u", "ou:3:o", "ou:3:u", "tt:h:1.5:o", "tt:a:0.5:u", "tt:h:2:o", "btts:y", "btts:n", "co:9.5:o", "zzz"];
  for (const id of ids) for (let h = 0; h <= 6; h++) for (let a = 0; a <= 6; a++) assert.equal(E.settle(id, h, a), ref(id, h, a), `${id} ${h}:${a}`);
});
/* ---------- 1.9.0: Auswahl Alle / Fußball / NFL ---------- */
test("nflWeek: Woche Mi–Di deutscher Zeit (US Di–Mo), Zeitraum ab heute bis Dienstag", () => {
  assert.deepEqual(E.nflWeek("2026-12-06"), { start: "2026-12-02", end: "2026-12-08", from: "2026-12-06", to: "2026-12-08" }, "Sonntag");
  assert.equal(E.nflWeek("2026-12-08").start, "2026-12-02", "Dienstag (Montagsspiel um 02:15) gehört noch zur Woche"); assert.equal(E.nflWeek("2026-12-09").start, "2026-12-09", "Mittwoch: neue Woche");
  assert.equal(E.slipId("alle", "2026-12-06", "q2"), "2026-12-06|q2", "Alle wie bis 1.8"); assert.equal(E.slipId("nfl", "2026-12-02", "q4"), "nfl|2026-12-02|q4");
});
test("buildDaySlips: Option fb nur Fußball je Tag, nfl nur NFL über die Woche; Protokoll und Zeugnis je Option getrennt", () => {
  const nflTip = (key, os, ps) => [tip(key, "ml:h", ps[0], os[0], { sp: "nfl" }), tip(key, "ml:a", ps[1], os[1], { sp: "nfl" })];
  const all = [...g1x2("F1", [1.5, 4, 6], [0.62, 0.23, 0.15]), ...g1x2("F2", [1.45, 4.2, 7], [0.64, 0.22, 0.14]), ...nflTip("N1", [1.45, 2.8], [0.66, 0.34]), ...nflTip("N2", [1.4, 3.0], [0.68, 0.32]), ...nflTip("N3", [1.5, 2.6], [0.64, 0.36])];
  const days = { F1: "2026-12-06", F2: "2026-12-06", N1: "2026-12-06", N2: "2026-12-07", N3: "2026-12-08" }; const mt = (k) => ({ ts: days[k] + " 19:00", day: days[k], title: k, comp: "" });
  const fb = E.buildDaySlips(all, { day: "2026-12-06", meta: mt, opt: "fb" }); assert.equal(fb.nGames, 2); assert.ok(fb.slips.every((x) => !x.slip || x.slip.legs.every((l) => l.sp === "fb")));
  const nfl = E.buildDaySlips(all, { day: "2026-12-06", meta: mt, opt: "nfl" }); assert.equal(nfl.nGames, 3, "NFL über die Woche (So, Mo-Nacht, Di früh)"); assert.equal(nfl.week, "2026-12-02");
  const q2 = nfl.slips.find((x) => x.band.id === "q2"); assert.ok(q2.slip && q2.slip.legs.every((l) => l.sp === "nfl"), "q2-NFL-Schein");
  const alle = E.buildDaySlips(all, { day: "2026-12-06", meta: mt }); assert.equal(alle.nGames, 3, "Alle: nur der Tag, beide Sportarten");
  const one = E.buildDaySlips(all.filter((t) => t.key !== "N2" && t.key !== "N3"), { day: "2026-12-06", meta: mt, opt: "nfl" }); assert.match(one.slips[0].why, /Nur ein NFL-Spiel.*NFL-Woche/);
  const log = E.mergeSlipLog([], [{ day: "2026-12-06", opt: "alle", slips: alle.slips }, { day: "2026-12-06", opt: "fb", slips: fb.slips }, { day: nfl.week, opt: "nfl", slips: nfl.slips }], { now: "2026-12-06T10:00:00Z", isStarted: () => false });
  assert.ok(log.some((s) => s.id === "nfl|2026-12-02|q2" && s.opt === "nfl")); assert.ok(log.some((s) => s.id.startsWith("2026-12-06|") && !s.opt)); assert.ok(log.some((s) => s.id.startsWith("fb|2026-12-06|") && s.opt === "fb"));
  const rep = E.slipReport(log, []); assert.ok(rep.byOpt.nfl.q2.open >= 1, "NFL offen gezählt"); assert.equal(rep.byOpt.nfl.q2.open + rep.byOpt.alle.q2.open + rep.byOpt.fb.q2.open, log.filter((s) => s.band === "q2").length); assert.equal(rep.byBand.q2, rep.byOpt.alle.q2, "byBand = Alle");
});
