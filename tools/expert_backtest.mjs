// Tippexperte: Belege für die Schwellen in js/expert.js (EXPERT) aus Walk-forward-Backtests mit DERSELBEN Bewertungslogik wie in der App.
// Fußball: football-data (Eröffnungskurse 1X2/Über-Unter 2,5), Modell walk-forward, 1X2 mit FB_BLEND zum Markt gemischt, Matrix umgewichtet.
// NFL: nflverse games.csv 2019+ (Schlusslinien und -preise), Elo + Teamschnitt, mit NFL_BLEND zur Linie gemischt (vereinfacht: ohne Wetter/QB/EPA).
// Aufruf: node tools/expert_backtest.mjs  (~1–2 Min.)  → schreibt data/expert_bt.json (Anzeige „Zeugnis › Backtest“ in der App)
import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
import * as M from "../js/model.js"; import * as LV from "../js/live.js"; import * as C from "../js/calc.js"; import * as E from "../js/expert.js"; import * as XM from "../js/extra.js"; import * as TU from "../js/tune.js";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."); const RAW = path.join(ROOT, "pipeline/data/raw");
// 1.9.0: Standard = gelernte Feinabstimmung walk-forward (js/tune.js, Neufit alle 28 Tage nur auf früheren Spielen); --before = Stand 1.8 (feste Mischung)
const BEFORE = process.argv.includes("--before"); const OUTF = BEFORE ? path.join(ROOT, "pipeline/work/expert_bt_before.json") : path.join(ROOT, "data/expert_bt.json");
/** Walk-forward-Fit: liefert je Spiel den bis dahin gelernten Stand (Fit nur auf Spielen vor dem Tag, Neufit alle 28 Tage). */
function rollTune(items, fit) { let th = null, next = -Infinity, i0 = 0; const out = []; for (let i = 0; i < items.length; i++) { const d = items[i].day; if (d >= next) { while (i0 < items.length && items[i0].day < d) i0++; th = fit(items.slice(0, i0)); next = d + 28; } out.push(th); } return out; }
const t0 = Date.now(); const out = { tuned: !BEFORE, generatedAt: new Date().toISOString(), note: "Walk-forward-Backtest der Tippexperten-Logik (tools/expert_backtest.mjs)" };
const pf = (y, o) => (y === 1 ? o - 1 : y === 0.5 ? (o - 1) / 2 - 0.5 : y === null ? 0 : -1);
const roi = (bets) => { const n = bets.length; if (!n) return { n: 0 }; const v = bets.map((b) => pf(b.y, b.o)); const r = v.reduce((a, x) => a + x, 0) / n; const ci = n >= 30 ? M.boot(v, 600, 4) : null; return { n, roi: +r.toFixed(4), ci: ci ? ci.map((x) => +x.toFixed(4)) : null, hit: +(bets.filter((b) => b.y === 1).length / n).toFixed(4) }; };
const tier = (rs) => { const n = rs.length; if (!n) return { n: 0 }; const hit = rs.reduce((a, r) => a + r.y, 0) / n, pm = rs.reduce((a, r) => a + r.p, 0) / n; return { n, hit: +hit.toFixed(4), pm: +pm.toFixed(4), wl: M.wilson(Math.round(hit * n), n).map((x) => +x.toFixed(4)) }; };
const calErr = (bins) => bins.length ? +(bins.reduce((a, b) => a + b.n * Math.abs(b.hit - b.pm), 0) / bins.reduce((a, b) => a + b.n, 0)).toFixed(4) : null;
const binsR = (rs) => E.calibBins(rs).map((b) => ({ ...b, pm: +b.pm.toFixed(4), hit: +b.hit.toFixed(4) }));
/** Tagesscheine im Backtest: je Tag aus allen Spielen (nur Märkte mit historischer Quote: Fußball 1X2 und Über/Unter 2,5; NFL Sieger, Spread, Total) dieselbe Auswahl wie in der App, abgerechnet mit den echten Ergebnissen.
 *  Varianten: trust 1 = Modellchance wie in der App; 0,5 = halbes Vertrauen ins Modell; 0 = reine Marktchance (Kontrolle ohne Modell). */
function slipStudy(games, cut, o = {}) {
  // Gruppierung: je Tag (Standard) oder je NFL-Woche (Di–Mo US-Zeit; Tag 5 = Di 06.01.1970)
  const grp = o.week ? (d) => Math.floor((d - 5) / 7) : (d) => d;
  const byDay = new Map(); for (const G of games) { if (!G.st || !G.st.length) continue; const k = grp(G.day); (byDay.get(k) || byDay.set(k, []).get(k)).push(G); }
  const out = {}; const gOf = new Map(); for (const G of games) gOf.set(G.key, G);
  for (const trust of o.trusts || [1, 0.5, 0]) { const recs = []; let days = 0;
    for (const [day, gs] of byDay) { if (gs.length < 2) continue; days++; const tips = gs.flatMap((G) => G.st); const d = E.buildDaySlips(tips, { day: String(day), trust, meta: (key) => ({ ts: String(day), day: String(day), title: key, comp: "" }) }); const first = Math.min(...gs.map((G) => G.day));
      for (const { band, slip } of d.slips) { if (!slip) continue; let win = true, ret = 1; for (const l of slip.legs) { const G = gOf.get(l.key); const y = E.settle(l.id, G.hg, G.ag); if (y === 0) { win = false; break; } if (y !== null) ret *= l.o; }
        recs.push({ band: band.id, y: win ? 1 : 0, o: slip.o, p: slip.p, ip: slip.ip, n: slip.legs.length, test: first >= cut, pnl: win ? ret - 1 : -1 }); } }
    const agg = (rs) => { const n = rs.length; if (!n) return { n: 0 }; const hit = rs.reduce((a, r) => a + r.y, 0) / n; const pm = rs.reduce((a, r) => a + r.p, 0) / n; const ips = rs.filter((r) => r.ip > 0); const v = rs.map((r) => r.pnl); const roi = v.reduce((a, x) => a + x, 0) / n; const ci = n >= 30 ? M.boot(v, 600, 4) : null;
      return { n, hit: +hit.toFixed(4), pm: +pm.toFixed(4), ipm: ips.length ? +(ips.reduce((a, r) => a + r.ip, 0) / ips.length).toFixed(4) : null, roi: +roi.toFixed(4), ci: ci ? ci.map((x) => +x.toFixed(4)) : null, avgO: +(rs.reduce((a, r) => a + r.o, 0) / n).toFixed(3), legs: +(rs.reduce((a, r) => a + r.n, 0) / n).toFixed(2) }; };
    const res = { days, group: o.week ? "week" : "day" }; for (const b of E.SLIP_BANDS) { const rs = recs.filter((r) => r.band === b.id); res[b.id] = { all: agg(rs), train: agg(rs.filter((r) => !r.test)), test: agg(rs.filter((r) => r.test)) }; } out[(o.week ? "week" : "trust") + trust] = res; }
  return out;
}
function study(games, label) {
  // games: [{r, y(id) → settle, odds: {id: o}, day}]
  const all = [], safe = [], val = [], safe12 = []; const bandRec = { mid: [], high: [], lotto: [] }; const cut = games[Math.floor(games.length * 0.6)].day;
  for (const G of games) { if (G.tune) TU.setTune(G.tune); const ev = E.evalGame(G.r, { key: G.key }); const res = (id) => E.settle(id, G.hg, G.ag); G.st = ev.filter((t) => G.odds[t.id] > 1).map((t) => ({ ...t, odds: G.odds[t.id], assumed: false, best: null, bestSrc: null, oddsSrc: "Eröffnungskurs" }));
    for (const t of ev) { if (G.odds[t.id] > 1) { t.odds = G.odds[t.id]; t.assumed = false; } const y = res(t.id); if (y === null) continue; all.push({ p: t.p, pPure: t.pPure, y, lo: t.lo, test: G.day >= cut, k: t.rating.k, o: G.odds[t.id] || null }); }
    const s12 = E.safePicks(ev, { pMax: 1 / E.EXPERT.logMinOdds })[0]; if (s12) { const y = res(s12.id); if (y !== null) safe12.push({ p: s12.p, lo: s12.lo, y, test: G.day >= cut }); }
    const s = E.safePicks(ev)[0]; if (s) { const y = res(s.id); if (y !== null) safe.push({ p: s.p, lo: s.lo, y, o: G.odds[s.id] || null, test: G.day >= cut, fam: s.fam }); }
    for (const t of ev) { const o = G.odds[t.id]; if (!o) continue; const y = res(t.id); if (y === null) continue; val.push({ id: t.id, edge: t.p * o - 1, edgeLo: t.lo * o - 1, y, o, test: G.day >= cut, p: t.p }); }
    const bp = E.bandPicks(ev); for (const id of ["mid", "high", "lotto"]) for (const t of bp[id] || []) { const y = res(t.id); if (y === null) continue; bandRec[id].push({ p: t.p, lo: t.lo, y, o: t.price || t.odds || null, test: G.day >= cut, k: t.bandRating && t.bandRating.k, implied: t.implied }); } }
  const amp = {}; for (const k of ["solide", "riskant", "weg"]) { const rs = all.filter((r) => r.k === k); amp[k] = { train: tier(rs.filter((r) => !r.test)), test: tier(rs.filter((r) => r.test)), withOdds: roi(rs.filter((r) => r.test && r.o).map((r) => ({ y: r.y, o: r.o }))) }; }
  const loBands = []; for (const lo of [0.4, 0.5, 0.6, 0.7, 0.8, 0.9]) { const rs = all.filter((r) => r.test && r.lo >= lo && r.lo < lo + 0.1); loBands.push({ lo, hi: lo + 0.1, ...tier(rs) }); }
  const hi = all.filter((r) => r.p >= 0.5); const bMix = binsR(hi), bPure = binsR(hi.filter((r) => r.pPure !== null).map((r) => ({ p: r.pPure, y: r.y })));
  const tiers = {}; for (const thr of [0.6, 0.65, 0.7, 0.75, 0.8]) { tiers[thr] = { train: tier(safe.filter((r) => !r.test && r.lo >= thr)), test: tier(safe.filter((r) => r.test && r.lo >= thr)) }; }
  const edges = {}; for (const e of [0, 0.02, 0.03, 0.05, 0.08]) edges[e] = { train: roi(val.filter((b) => !b.test && b.edge >= e)), test: roi(val.filter((b) => b.test && b.edge >= e)), loTrain: roi(val.filter((b) => !b.test && b.edgeLo >= e)), loTest: roi(val.filter((b) => b.test && b.edgeLo >= e)) };
  const bands = {}; for (const id of ["mid", "high", "lotto"]) { const rs = bandRec[id]; const tes = rs.filter((r) => r.test), trn = rs.filter((r) => !r.test);
    bands[id] = { all: tier(rs), train: tier(trn), test: tier(tes), withOdds: roi(rs.filter((r) => r.o > 1)), trainOdds: roi(trn.filter((r) => r.o > 1)), testOdds: roi(tes.filter((r) => r.o > 1)) }; }
  TU.resetTune(); const slips = slipStudy(games, cut); if (games[0] && games[0].r.g.sp === "nfl") Object.assign(slips, slipStudy(games, cut, { week: true, trusts: [0.5, 0] }));
  const res = { slips, games: games.length, legs: all.length, split: cut, ampel: amp, loBands, calib: { mix: bMix, pure: bPure, errMix: calErr(bMix), errPure: calErr(bPure) }, safe: { all: tier(safe), tiers, withOdds: roi(safe.filter((r) => r.o)) }, safe12: { all: tier(safe12), solide: { train: tier(safe12.filter((r) => !r.test && r.lo >= E.EXPERT.safeMin)), test: tier(safe12.filter((r) => r.test && r.lo >= E.EXPERT.safeMin)) } }, value: edges, bands };
  console.log(`\n== ${label}: ${games.length} Spiele, ${all.length} Beine; Kalibrierfehler (p ≥ 50 %) Mix ${res.calib.errMix} / reines Modell ${res.calib.errPure}`);
  for (const b of bMix) console.log(`  ${Math.round(b.lo * 100)}–${Math.round(b.hi * 100)} %: n ${b.n}, vorhergesagt ${(b.pm * 100).toFixed(1)} %, Treffer ${(b.hit * 100).toFixed(1)} %`);
  console.log(`  Sichere Tipps (1 je Spiel): n ${res.safe.all.n}, vorhergesagt ${(res.safe.all.pm * 100).toFixed(1)} %, Treffer ${(res.safe.all.hit * 100).toFixed(1)} %; mit Quote: ROI ${res.safe.withOdds.n ? (res.safe.withOdds.roi * 100).toFixed(1) + " % (n " + res.safe.withOdds.n + ")" : "–"}`);
  console.log(`  Sichere Tipps mit Fair-Quote ab ${E.EXPERT.logMinOdds} (Standard der App): solide Test n ${res.safe12.solide.test.n}, Treffer ${(res.safe12.solide.test.hit * 100).toFixed(1)} % (vorh. ${(res.safe12.solide.test.pm * 100).toFixed(1)}), Training n ${res.safe12.solide.train.n}, Treffer ${(res.safe12.solide.train.hit * 100).toFixed(1)} % (vorh. ${(res.safe12.solide.train.pm * 100).toFixed(1)})`);
  for (const [k, v] of Object.entries(amp)) console.log(`  Ampel ${k}: Test n ${v.test.n}, vorhergesagt ${(v.test.pm * 100).toFixed(1)} %, Treffer ${(v.test.hit * 100).toFixed(1)} % (Training n ${v.train.n}: ${(v.train.pm * 100).toFixed(1)} / ${(v.train.hit * 100).toFixed(1)} %)${v.withOdds.n ? ", mit Quote ROI " + (v.withOdds.roi * 100).toFixed(1) + " % (n " + v.withOdds.n + ")" : ""}`);
  for (const b of loBands) if (b.n) console.log(`  untere Spanne ${Math.round(b.lo * 100)}–${Math.round(b.hi * 100)} %: Test n ${b.n}, Treffer ${(b.hit * 100).toFixed(1)} % (vorh. ${(b.pm * 100).toFixed(1)})`);
  for (const [k, v] of Object.entries(tiers)) console.log(`  untere Bandgrenze ≥ ${k}: Training n ${v.train.n} Treffer ${(v.train.hit * 100).toFixed(1)} % (vorh. ${(v.train.pm * 100).toFixed(1)}), Test n ${v.test.n} Treffer ${(v.test.hit * 100).toFixed(1)} % (vorh. ${(v.test.pm * 100).toFixed(1)})`);
  for (const id of ["mid", "high", "lotto"]) { const b = bands[id], L = E.BAND_OF[id]; const t = b.testOdds.n ? b.testOdds : b.test; console.log(`  Band ${L.l} (${L.hint}): Test n ${b.test.n}, Treffer ${b.test.n ? (b.test.hit * 100).toFixed(1) : "–"} % (vorh. ${b.test.n ? (b.test.pm * 100).toFixed(1) : "–"}), ROI Test ${b.testOdds.n ? (b.testOdds.roi * 100).toFixed(1) + " % n " + b.testOdds.n : "–"} (Training ROI ${b.trainOdds.n ? (b.trainOdds.roi * 100).toFixed(1) + " % n " + b.trainOdds.n : "–"})`); }
  for (const [k, v] of Object.entries(edges)) console.log(`  Edge ≥ ${k * 100} %: Training ROI ${v.train.n ? (v.train.roi * 100).toFixed(1) + " % n " + v.train.n + " CI " + (v.train.ci ? v.train.ci.map((x) => (x * 100).toFixed(1)).join("…") : "–") : "–"} | Test ${v.test.n ? (v.test.roi * 100).toFixed(1) + " % n " + v.test.n + " CI " + (v.test.ci ? v.test.ci.map((x) => (x * 100).toFixed(1)).join("…") : "–") : "–"} | untere Bandgrenze: Test ${v.loTest.n ? (v.loTest.roi * 100).toFixed(1) + " % n " + v.loTest.n : "–"}`);
  for (const [k, v] of Object.entries(res.slips)) for (const b of E.SLIP_BANDS) { const t = v[b.id].test, a = v[b.id].all; console.log(`  Tagesscheine ${k} ${b.l}: gesamt n ${a.n}, Treffer ${a.n ? (a.hit * 100).toFixed(1) : "–"} % (Modell ${a.n ? (a.pm * 100).toFixed(1) : "–"}, Markt ${a.ipm ? (a.ipm * 100).toFixed(1) : "–"}), ROI ${a.n ? (a.roi * 100).toFixed(1) : "–"} % ${a.ci ? "CI " + a.ci.map((x) => (x * 100).toFixed(0)).join("…") : ""} | Test n ${t.n}, Treffer ${t.n ? (t.hit * 100).toFixed(1) : "–"} %, ROI ${t.n ? (t.roi * 100).toFixed(1) : "–"} %`); }
  return res;
}
/* ---------- Fußball ---------- */
{
  const byLg = {}; const oddsIdx = new Map();
  for (const f of fs.readdirSync(RAW).filter((f) => /^fd(bt)?_[A-Z0-9]+_\d{4}\.csv$/.test(f))) { const lg = f.match(/_([A-Z0-9]+)_/)[1];
    for (const r of LV.parseCsv(fs.readFileSync(path.join(RAW, f), "utf8"))) { if (r.FTHG === undefined || r.FTHG === "") continue; const dm = String(r.Date || "").split("/").map(Number); if (dm.length < 3) continue; const day = Date.UTC(dm[2] < 100 ? 2000 + dm[2] : dm[2], dm[1] - 1, dm[0]) / 864e5;
      const col = (ks) => { const o = ks.map((k) => +r[k]); return o.every((x) => x > 1) ? o : null; }; const od = col(["PSH", "PSD", "PSA"]) || col(["AvgH", "AvgD", "AvgA"]); const ou = col(["Avg>2.5", "Avg<2.5"]) || col(["B365>2.5", "B365<2.5"]);
      (byLg[lg] = byLg[lg] || []).push({ day, h: r.HomeTeam, a: r.AwayTeam, hg: +r.FTHG, ag: +r.FTAG, odds: od || [] }); oddsIdx.set(lg + "|" + day + "|" + r.HomeTeam + "|" + r.AwayTeam, { od, ou, hth: r.HTHG === "" || r.HTHG === undefined ? null : +r.HTHG, hta: r.HTAG === "" || r.HTAG === undefined ? null : +r.HTAG }); } }
  const games = []; const htRecs = []; const raw = [];
  for (const lg of Object.keys(byLg)) { const ms = byLg[lg].sort((a, b) => a.day - b.day); if (ms.length < 200) continue;
    for (const b of M.backtest(ms, 300, 6, Math.max(60, Math.round(ms.length * 0.35)), 9)) { if (!b.mk) continue; raw.push({ b, lg }); } }
  raw.sort((x, y) => x.b.day - y.b.day); const pk = (x) => { const ox = oddsIdx.get(x.lg + "|" + x.b.day + "|" + x.b.h + "|" + x.b.a) || {}; return ox.ou ? M.devigProp(ox.ou)[0] : null; };
  const fitRows = raw.map((x) => { const b = x.b; const q0 = TU.applyFb(b.p, b.mk, TU.TUNE0.fb); return { day: b.day, p: b.p, mk: b.mk, o: b.o, po: M.overP(M.rescaleGrid(M.grid(b.lh, b.la, b.rho), q0), 2.5), pk: pk(x), y: b.hg + b.ag > 2.5 ? 1 : 0 }; });
  const ths = BEFORE ? raw.map(() => TU.TUNE0.fb) : rollTune(fitRows, (past) => TU.fitFb(past));
  raw.forEach((x, i) => { const b = x.b, lg = x.lg, t = ths[i]; { const ox = oddsIdx.get(lg + "|" + b.day + "|" + b.h + "|" + b.a) || {};
      const q = TU.applyFb(b.p, b.mk, t); let lh = b.lh, la = b.la; const pm = pk(x); if (pm && t.wOu < 1) { const sc = TU.lambdaScale(lh, la, b.rho, q, 2.5, TU.ouTarget(M.overP(M.rescaleGrid(M.grid(lh, la, b.rho), q), 2.5), pm, t)); lh *= sc; la *= sc; }
      const r = { g: { sp: "fb", h: b.h, a: b.a, odds: b.odds }, lh, la, rho: b.rho, o: q, praw: b.p, warn: [] };
      const odds = { "1x2:0": b.odds[0], "1x2:1": b.odds[1], "1x2:2": b.odds[2] }; if (ox.ou) { odds["ou:2.5:o"] = ox.ou[0]; odds["ou:2.5:u"] = ox.ou[1]; }
      if (ox.hth !== null && ox.hth !== undefined && isFinite(ox.hth)) { const gr = M.rescaleGrid(M.grid(b.lh, b.la, b.rho), r.o); let eh = 0, ea = 0; for (let i = 0; i < gr.length; i++) for (let j = 0; j < gr[i].length; j++) { eh += i * gr[i][j]; ea += j * gr[i][j]; } htRecs.push({ day: b.day, eh, ea, hth: ox.hth, hta: ox.hta, hg: b.hg, ag: b.ag }); }
      games.push({ r, key: lg + b.day + b.h, hg: b.hg, ag: b.ag, day: b.day, odds }); } });
  games.sort((a, b) => a.day - b.day); out.fb = study(games, "Fußball");
  // Halbzeitmärkte: s (Anteil der Tore in Halbzeit 1) im Training geschätzt, Test: Kalibrierung und Log-Loss gegen Ligaschnitt-freie Basis (Poisson mit s · Ø-Toren)
  { htRecs.sort((a, b) => a.day - b.day); const cut = htRecs[Math.floor(htRecs.length * 0.6)].day; const tr = htRecs.filter((r) => r.day < cut), te = htRecs.filter((r) => r.day >= cut);
    const s = tr.reduce((a, r) => a + r.hth + r.hta, 0) / tr.reduce((a, r) => a + r.hg + r.ag, 0); const mh = tr.reduce((a, r) => a + r.hth, 0) / tr.length, ma = tr.reduce((a, r) => a + r.hta, 0) / tr.length;
    const recs = { x: [], o05: [], o15: [] }; let ll = 0, llB = 0, n = 0; const L = (p, y) => -Math.log(Math.max(1e-9, y ? p : 1 - p));
    for (const r of te) { const m = XM.htMarkets(r.eh, r.ea, s, [0.5, 1.5]); const b = XM.htMarkets(mh / s, ma / s, s, [0.5, 1.5]); const res = r.hth > r.hta ? 0 : r.hth === r.hta ? 1 : 2; const tot = r.hth + r.hta;
      for (let i = 0; i < 3; i++) { recs.x.push({ p: m.p1x2[i], y: res === i ? 1 : 0 }); ll += L(m.p1x2[i], res === i); llB += L(b.p1x2[i], res === i); n++; }
      for (const [l, key] of [[0.5, "o05"], [1.5, "o15"]]) { recs[key].push({ p: m.over[l], y: tot > l ? 1 : 0 }); ll += L(m.over[l], tot > l); llB += L(b.over[l], tot > l); n++; } }
    const bins = (rs) => E.calibBins(rs, [0, 0.2, 0.35, 0.5, 0.65, 0.8, 1.0001]).map((b) => ({ ...b, pm: +b.pm.toFixed(4), hit: +b.hit.toFixed(4) })); const all = [...recs.x, ...recs.o05, ...recs.o15]; const bAll = bins(all); const err = calErr(bAll);
    out.ht = { s: +s.toFixed(4), train: tr.length, test: te.length, calErr: err, ll: +(ll / n).toFixed(5), llBase: +(llB / n).toFixed(5), bins: bAll, x: bins(recs.x), o05: bins(recs.o05), o15: bins(recs.o15), pass: err <= 0.02 && llB > ll };
    console.log(`\n== Halbzeit: s ${s.toFixed(4)}, Test n ${te.length}, Log-Loss ${(ll / n).toFixed(5)} gegen Basis ${(llB / n).toFixed(5)}, Kalibrierfehler ${(err * 100).toFixed(2)} pp → ${out.ht.pass ? "EINBAUEN" : "WEGLASSEN"}`);
    for (const b of bAll) console.log(`  ${Math.round(b.lo * 100)}–${Math.round(b.hi * 100)} %: n ${b.n}, vorhergesagt ${(b.pm * 100).toFixed(1)} %, Treffer ${(b.hit * 100).toFixed(1)} %`); }
}
/* ---------- NFL ---------- */
{
  const G = LV.parseCsv(fs.readFileSync(path.join(RAW, "games.csv"), "utf8")).filter((g) => g.home_score !== "" && +g.season >= 2015); G.sort((a, b) => (a.gameday < b.gameday ? -1 : a.gameday > b.gameday ? 1 : 0));
  const day = (s) => Date.parse(s + "T00:00:00Z") / 864e5; const ms = G.map((g) => ({ day: day(g.gameday), h: g.home_team, a: g.away_team, hg: +g.home_score, ag: +g.away_score, odds: [] }));
  const { rows } = M.runElo(ms, { k: 20, hfa: 1.9, epp: 25, regress: 1 / 3, sd: 13.5, mov: true }, null); const pp = {}; const games = []; const dec = (a) => (a === "" || !isFinite(+a) ? null : M.decOfAm(+a));
  G.forEach((g, i) => { const y = +g.season; const hs = +g.home_score, as = +g.away_score;
    if (y >= 2019 && g.spread_line !== "" && g.total_line !== "") { const f = (p) => (p && p.n > 0 ? (p.pf + p.pa) / p.n : 45.2); const ph = pp[y + g.home_team], pa = pp[y + g.away_team]; const wh = ph ? ph.n / (ph.n + 8) : 0, wa = pa ? pa.n / (pa.n + 8) : 0; const tm = 45.2 + wh * (f(ph) - 45.2) / 2 + wa * (f(pa) - 45.2) / 2;
      const mkH = -(+g.spread_line), tot = +g.total_line, elo = rows[i].spread;
      const r = { g: { sp: "nfl", h: g.home_team, a: g.away_team, mk: mkH, tot }, mg: null, exp: null, mgRaw: elo, expRaw: tm, warn: [], _t: { elo, line: -mkH, tm, tot, hs, as } };
      const odds = {}; const hs_ = dec(g.home_spread_odds), as_ = dec(g.away_spread_odds), ov = dec(g.over_odds), un = dec(g.under_odds), hm = dec(g.home_moneyline), am = dec(g.away_moneyline);
      if (hs_) odds["ah:h:" + mkH] = hs_; if (as_) odds["ah:a:" + -mkH] = as_; if (ov) odds["ou:" + tot + ":o"] = ov; if (un) odds["ou:" + tot + ":u"] = un; if (hm) odds["ml:h"] = hm; if (am) odds["ml:a"] = am;
      games.push({ r, key: g.game_id, hg: hs, ag: as, day: day(g.gameday), odds }); }
    for (const [t, fo, ag] of [[g.home_team, hs, as], [g.away_team, as, hs]]) { const k = y + t; const o = pp[k] || (pp[k] = { n: 0, pf: 0, pa: 0 }); o.n++; o.pf += fo; o.pa += ag; } });
  const ths = BEFORE ? games.map(() => TU.TUNE0.nfl) : rollTune(games.map((G) => ({ day: G.day, ...G.r._t })), (past) => TU.fitNfl(past));
  games.forEach((G, i) => { const t = ths[i], x = G.r._t; G.r.mg = t.wS * x.elo + (1 - t.wS) * x.line; G.r.exp = t.wT * x.tm + (1 - t.wT) * x.tot; const pw = TU.nflWin(G.r.mg, t.sdW); G.r.o = [pw, 1 - pw]; G.tune = { nfl: t }; delete G.r._t; });
  out.nfl = study(games, "NFL");
}
TU.resetTune(); fs.writeFileSync(OUTF, JSON.stringify(out)); console.log(`\nfertig in ${Math.round((Date.now() - t0) / 1000)} s → ${path.relative(ROOT, OUTF)}`);
