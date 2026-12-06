// Lernschleife ohne Nutzereingabe: protokolliert jede Prognose vor Anstoß (data/predlog.json), gleicht sie mit data/results.json ab
// (Verlängerung/Elfmeterschießen = Remis nach 90 Minuten), kalibriert (β, Marktanteil), lernt Faktorgewichte online (Poisson-MLE mit Ridge-Prior,
// Hold-out-Prüfung), führt Paper-Trading (Standardeinsatz) und rechnet einen Walk-forward-ROI-/Closing-Line-Backtest aus den football-data-CSVs.
// Schreibt data/predlog.json und data/learn.json. Veröffentlicht nichts.
import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
import * as M from "../../js/model.js"; import * as C from "../../js/calc.js"; import * as A from "../../js/auto.js"; import * as LV from "../../js/live.js"; import * as E from "../../js/expert.js"; import * as TU from "../../js/tune.js";
const here = path.dirname(fileURLToPath(import.meta.url)); const PIPE = path.resolve(here, ".."); const ROOT = path.resolve(PIPE, ".."); const RAW = PIPE + "/data/raw"; const DATA = ROOT + "/data"; const WORK_DIR = PIPE + "/work";
const rj = (f, d) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch (e) { return d; } }; const wj = (f, o) => fs.writeFileSync(f, JSON.stringify(o));
const NOW = new Date(); const TODAY = LV.berlinToday(NOW); const log = (...a) => console.log(...a);
const snap = rj(DATA + "/snapshot.json", null), auto = rj(DATA + "/auto.json", null); if (!snap || !auto) throw new Error("data/snapshot.json und data/auto.json nötig");
const results = (rj(DATA + "/results.json", {}).results) || []; const prevLearn = rj(DATA + "/learn.json", {}); let preds = rj(DATA + "/predlog.json", {}).preds || [];

/* ---------- 4) Walk-forward-ROI-/CLV-Backtest aus football-data (Eröffnungs- und Schlusskurse) ---------- */
let bt = prevLearn.backtest && prevLearn.backtest.date === TODAY && prevLearn.tune && prevLearn.tune.fb ? prevLearn.backtest : null; // ohne gelernte Feinabstimmung neu rechnen
let tuneFb = prevLearn.tune && prevLearn.tune.fb && bt ? prevLearn.tune.fb : null, tuneNfl = prevLearn.tune && prevLearn.tune.nfl && prevLearn.tune.nfl.date === TODAY ? prevLearn.tune.nfl : null;
if (!bt) {
  const files = fs.existsSync(RAW) ? fs.readdirSync(RAW).filter((f) => /^fd(bt)?_[A-Z0-9]+_\d{4}\.csv$/.test(f)) : []; const byLg = {};
  const col = (r, ks) => { const o = ks.map((k) => +r[k]); return o.every((x) => x > 1) ? o : null; };
  for (const f of files) {
    const lg = f.match(/_([A-Z0-9]+)_/)[1]; const rowsCsv = LV.parseCsv(fs.readFileSync(RAW + "/" + f, "utf8"));
    for (const r of rowsCsv) { if (r.FTHG === undefined || r.FTHG === "") continue; const dm = String(r.Date || "").split("/").map(Number); if (dm.length < 3) continue; const day = Date.UTC(dm[2] < 100 ? 2000 + dm[2] : dm[2], dm[1] - 1, dm[0]) / 864e5;
      const open = col(r, ["PSH", "PSD", "PSA"]) || col(r, ["AvgH", "AvgD", "AvgA"]) || col(r, ["B365H", "B365D", "B365A"]); const close = col(r, ["PSCH", "PSCD", "PSCA"]) || col(r, ["AvgCH", "AvgCD", "AvgCA"]) || col(r, ["B365CH", "B365CD", "B365CA"]);
      (byLg[lg] = byLg[lg] || []).push({ day, h: r.HomeTeam, a: r.AwayTeam, hg: +r.FTHG, ag: +r.FTAG, odds: open || [], close, bk: col(r, ["PSH", "PSD", "PSA"]) ? "PS" : col(r, ["AvgH", "AvgD", "AvgA"]) ? "Avg" : "B365", ou: col(r, ["Avg>2.5", "Avg<2.5"]) || col(r, ["B365>2.5", "B365<2.5"]) }); }
  }
  const per = {}; const all = []; const t0 = Date.now();
  for (const [lg, ms0] of Object.entries(byLg)) {
    const ms = ms0.sort((a, b) => a.day - b.day); if (ms.length < 200) continue; const idx = new Map(ms.map((m) => [m.day + "|" + m.h + "|" + m.a, m]));
    const btr = M.backtest(ms, 300, 6, Math.max(60, Math.round(ms.length * 0.35)), 9);
    for (const r of btr) { const m = idx.get(r.day + "|" + r.h + "|" + r.a); r.close = m && m.close; r.ouOdds = m && m.ou; r.lg = lg; all.push(r); }
    per[lg] = btr.length;
  }
  const rule = (r) => C.pickBet(r.p, r.odds, { lo: 0.03, hi: 0.15, stake: 1 });
  const evalSet = (rs) => {
    const bets = []; for (const r of rs) { if (!r.odds) continue; const b = rule(r); if (!b) continue; const cl = r.close ? r.close[b.i] : null; bets.push({ pf: r.o === b.i ? b.odds - 1 : -1, od: b.odds, clv: cl ? b.odds / cl - 1 : null, lg: r.lg }); }
    const n = bets.length; const roi = n ? bets.reduce((a, b) => a + b.pf, 0) / n : 0; const cl = bets.filter((b) => b.clv !== null); const ci = n >= 30 ? M.boot(bets.map((b) => b.pf), 800, 4) : null;
    return { n, roi, ci, hit: n ? bets.filter((b) => b.pf > 0).length / n : 0, clv: cl.length ? cl.reduce((a, b) => a + b.clv, 0) / cl.length : null, nClv: cl.length, clvPos: cl.length ? cl.filter((b) => b.clv > 0).length / cl.length : null };
  };
  const withMk = all.filter((r) => r.odds && r.close); const ll = (p, o) => -Math.log(Math.max(1e-9, p[o]));
  const llModel = withMk.length ? withMk.reduce((s, r) => s + ll(r.p, r.o), 0) / withMk.length : null;
  const llClose = withMk.length ? withMk.reduce((s, r) => s + ll(M.devigProp(r.close), r.o), 0) / withMk.length : null;
  const llOpen = withMk.length ? withMk.reduce((s, r) => s + ll(M.devigProp(r.odds), r.o), 0) / withMk.length : null;
  const byLeague = Object.entries(per).map(([lg]) => ({ lg, ...evalSet(all.filter((r) => r.lg === lg)) })).filter((x) => x.n >= 10).sort((a, b) => b.n - a.n);
  const days = all.map((r) => r.day); const iso = (d) => new Date(d * 864e5).toISOString().slice(0, 10);
  const recs = all.filter((r) => r.odds).map((r) => ({ p: r.p, mk: M.devigProp(r.odds), o: r.o })); const calAll = C.fitCal(recs); const cut = Math.floor(recs.length * 0.6); const calTr = C.fitCal(recs.slice(0, cut));
  const ho = all.filter((r) => r.odds).slice(cut); const hoCal = ho.map((r) => ({ ...r, p: C.applyCal(r.p, M.devigProp(r.odds), calTr) })); const holdout = { n: ho.length, cal: { beta: calTr.beta, wm: calTr.wm }, raw: evalSet(ho), calibrated: evalSet(hoCal), llRaw: ho.reduce((a, r) => a - Math.log(Math.max(1e-9, r.p[r.o])), 0) / ho.length, llCal: hoCal.reduce((a, r) => a - Math.log(Math.max(1e-9, r.p[r.o])), 0) / ho.length };
  fs.mkdirSync(WORK_DIR, { recursive: true }); fs.writeFileSync(WORK_DIR + "/bt_rows.json", JSON.stringify(all.filter((r) => r.odds).map((r) => ({ lg: r.lg, day: r.day, o: r.o, p: r.p.map((x) => Math.round(x * 1e5) / 1e5), odds: r.odds, close: r.close || null }))));
  const blend = (() => { const b = C.blendEval(all.filter((r) => r.odds)); if (!b) return null; const cl = C.blendEval(all.filter((r) => r.close).map((r) => ({ ...r, odds: r.close }))); const byLg = Object.keys(per).map((lg) => { const e = C.blendEval(all.filter((r) => r.lg === lg && r.odds), { boot: 0 }); return e ? { lg, n: e.n, wBest: e.wBest } : null; }).filter(Boolean);
    const rl = (w) => { const rs = all.filter((r) => r.odds).slice(cut).map((r) => ({ ...r, p: r.p.map((x, i) => w * x + (1 - w) * M.devigProp(r.odds)[i]) })); return evalSet(rs); }; return { ...b, vsClose: cl && { wBest: cl.wBest, ci: cl.ci, llMarket: cl.llMarket, llModel: cl.llModel, llBest: cl.llBest }, byLeague: byLg, roiHoldout: { raw: rl(1), w02: rl(0.2) } }; })();
  // 1.9.0: Feinabstimmung (js/tune.js) täglich neu auf allen abgeschlossenen Backtest-Spielen: Modellgewicht, Platt, Über/Unter-Marktanteil
  try { const rs = all.filter((r) => r.odds && r.odds.length === 3).sort((a, b) => a.day - b.day); const base = rs.map((r) => ({ p: r.p, mk: M.devigProp(r.odds), o: r.o })); const f0 = TU.fitFb(base);
    const rows = rs.map((r, i) => { const q = TU.applyFb(r.p, base[i].mk, f0); const ok = r.ouOdds && r.lh > 0 && r.la > 0; return { ...base[i], po: ok ? M.overP(M.rescaleGrid(M.grid(r.lh, r.la, r.rho || 0), q), 2.5) : null, pk: ok ? M.devigProp(r.ouOdds)[0] : null, y: r.hg + r.ag > 2.5 ? 1 : 0 }; });
    const f = TU.fitFb(rows); tuneFb = { ...f, date: TODAY, from: iso(Math.min(...days)), to: iso(Math.max(...days)) }; } catch (e) { log("Feinabstimmung Fußball fehlgeschlagen (Standardwerte bleiben): " + e.message); }
  bt = { date: TODAY, blend, calPrior: { beta: calAll.beta, wm: calAll.wm, active: calAll.active, n: calAll.n, src: "Backtest" }, holdout, n: all.length, nOdds: withMk.length, from: iso(Math.min(...days)), to: iso(Math.max(...days)), rule: "Wette auf das Ergebnis mit größtem Edge, wenn 3–15 %; Quote = Pinnacle-Eröffnungskurs (sonst Marktschnitt/Bet365); Fit nur mit Spielen vor dem jeweiligen Block",
    overall: evalSet(all), thr5: (() => { const bets = C.roiBacktest(all, null, 5, false); return { n: bets.bets.length, roi: bets.roi, ci: bets.ci }; })(), ll: { model: llModel, close: llClose, open: llOpen }, byLeague, leagues: Object.keys(per).length, secs: Math.round((Date.now() - t0) / 1000) };
  log(`Backtest: Kalibrierung β ${bt.calPrior.beta}, Markt ${bt.calPrior.wm}; Hold-out ROI roh ${(bt.holdout.raw.roi * 100).toFixed(1)} % → kalibriert ${(bt.holdout.calibrated.roi * 100).toFixed(1)} % (n ${bt.holdout.calibrated.n});`+`\n  Backtest: ${bt.n} Spiele (${bt.from} bis ${bt.to}), Wetten ${bt.overall.n}, ROI ${(bt.overall.roi * 100).toFixed(1)} %, CLV ${bt.overall.clv === null ? "–" : (bt.overall.clv * 100).toFixed(1) + " %"}; LL Modell ${llModel && llModel.toFixed(4)} vs Schlusskurs ${llClose && llClose.toFixed(4)} (${bt.secs}s)`);
} else log("Backtest: von heute übernommen");
if (!tuneNfl) { try { const G = fs.existsSync(RAW + "/games.csv") ? LV.parseCsv(fs.readFileSync(RAW + "/games.csv", "utf8")) : []; const rs = TU.nflTuneRows(G, 2019); if (rs.length >= 300) tuneNfl = { ...TU.fitNfl(rs), date: TODAY }; } catch (e) { log("Feinabstimmung NFL fehlgeschlagen (Standardwerte bleiben): " + e.message); } }
if (!tuneFb && prevLearn.tune && prevLearn.tune.fb) tuneFb = prevLearn.tune.fb; if (!tuneNfl && prevLearn.tune && prevLearn.tune.nfl) tuneNfl = prevLearn.tune.nfl; // Quelle ausgefallen: letzter Stand
const tune = { at: NOW.toISOString(), fb: tuneFb, nfl: tuneNfl, note: "Gelernte Feinabstimmung (js/tune.js): täglicher Neufit auf allen abgeschlossenen Spielen (football-data, nflverse); in tools/accuracy.mjs walk-forward geprüft." };
const effTune = TU.setTune(tune);
log(`Feinabstimmung: Fußball Modellgewicht ${effTune.fb.w}, Platt ${effTune.fb.platt ? effTune.fb.platt.map((x) => x.join("/")).join(" ") : "aus"}, Über/Unter Modellanteil ${effTune.fb.wOu} (n ${tuneFb ? tuneFb.n : 0}); NFL Spread ${effTune.nfl.wS}, Total ${effTune.nfl.wT}, Streuung Sieg ${effTune.nfl.sdW} / Handicap ${effTune.nfl.sdM} / Total ${effTune.nfl.sdT} (n ${tuneNfl ? tuneNfl.n : 0})`);
/* ---------- 1) Prognosen protokollieren ---------- */
const autoFx = {}; for (const [k, v] of Object.entries(auto.fb || {})) autoFx["fb|" + k] = v; for (const [k, v] of Object.entries(auto.nfl || {})) autoFx["nfl|" + k] = v;
const learnedW = { fb: prevLearn.weights && prevLearn.weights.fb && prevLearn.weights.fb.active ? prevLearn.weights.fb.w : {}, nfl: prevLearn.weights && prevLearn.weights.nfl && prevLearn.weights.nfl.active ? prevLearn.weights.nfl.w : {} };
const calState = { fb: prevLearn.cal && prevLearn.cal.fb, nfl: prevLearn.cal && prevLearn.cal.nfl };
const inj = C.injectAutoOdds(snap.FB_FIX, auto.fb); const data = { ...snap, FB_FIX: inj.fix };
const cap = {}; const wxOf = (g) => (snap.NFL_WX ? snap.NFL_WX[g.ts + "|" + g.h] || null : null);
const base = C.makeHooks({ factors: { fb: {}, nfl: {} }, inputs: {}, cal: calState, wxOf, factorsOn: true, autoFx, learned: learnedW });
const hooks = { fb: base.fb, nfl: (g, m, t, x) => { cap[C.nflKey(g)] = { m, t: t + C.nflTeamAdj(x) }; return base.nfl(g, m, t, x); }, post: base.post };
const model = M.createModel(data, undefined, hooks); model.NFL_WX_ = snap.NFL_WX;
for (const g of model.GAMES) { const k = g.ts + "|" + g.h + "|" + g.a; // vor topRows: die Über/Unter-Marktpreise fließen in die Torerwartung ein
  if (g.sp === "fb" && auto.fb && auto.fb[k] && auto.fb[k].odds) g.oddsMeta = auto.fb[k].odds;
  else if (g.sp === "nfl" && auto.nfl && auto.nfl[k] && auto.nfl[k].odds) g.oddsMeta = auto.nfl[k].odds; }
const rows = model.topRows(2.5, 1.9, 25, 13.5, 13, 45.2, true, true);

const oddsSrc = (g) => inj.src[g.ts + "|" + g.h + "|" + g.a] || "football-data";
const cands = C.buildCandidates(rows.filter((r) => r.g.ts.slice(0, 10) >= TODAY), { model, autoFx, inputs: {}, factorsOn: true, cap, oddsSrc, nflAutoOf: (g) => C.nflAuto(g, wxOf(g)) });
const byKey = new Map(preds.map((p) => [p.key || p.id, p])); let nNew = 0, nUpd = 0;
for (const c of cands) { const ex = byKey.get(c.key); const rec = C.autoLogUpdate(ex, c, NOW.getTime()); if (!rec) continue; if (ex) nUpd++; else nNew++; byKey.set(c.key, rec); }
/* ---------- 1b) Tippexperte: sicheren Tipp je Spiel (und belegte Value-Tipps) vor Anstoß protokollieren; nach Anstoß eingefroren ---------- */
{ const nm = (g) => (g.sp === "fb" ? { h: model.fbNm(g.h), a: model.fbNm(g.a) } : { h: model.NFL_NAMES[g.h] || g.h, a: model.NFL_NAMES[g.a] || g.a });
  const X = E.analyzeAll(rows, { today: TODAY, notStarted: (g) => A.berlinToUtc(g.ts).getTime() > NOW.getTime(), keyOf: (g) => (g.sp === "fb" ? C.fbKey(g) : C.nflKey(g)), nm, qbOf: (g) => { const a = autoFx[C.nflKey(g)]; return g.sp === "nfl" && a && a.qb ? a.qb : null; }, nOf: (g) => (g.sp === "fb" ? Math.min(model.fbTeam(g.h).g || 0, model.fbTeam(g.a).g || 0) : null) });
  const safe = E.safePicks(X.all, { pMax: 1 / E.EXPERT.logMinOdds }), val = E.valuePicks(X.all); let nx = 0;
  for (const [key, tips] of X.byKey) { const rec = byKey.get(key); if (!rec) continue; const lt = E.logTips(tips, safe, val); if (!lt.length) { delete rec.ex; continue; } rec.ex = { at: NOW.toISOString(), v: 1, tips: lt }; nx++; }
  /* ---------- 1c) Tagesscheine: je Tag (heute und die nächsten zwei) vier Scheine aus allen bewerteten Spielen, protokolliert bis zum ersten Anstoß ---------- */
  { const metaOf = (key) => { const r = X.rowOf.get(key); if (!r) return null; const g = r.g; const n = nm(g); return { ts: g.ts, day: LV.gameDay(g.ts), title: g.sp === "nfl" ? n.a + " @ " + n.h : n.h + " – " + n.a, comp: g.comp || "" }; };
    // 1.9.0: drei Auswahlen – Alle und Fußball je Tag (heute + 2), NFL je laufender NFL-Woche (Protokoll-Tag = Wochenbeginn Mittwoch)
    const built = []; for (let i = 0; i < 3; i++) { const day = LV.addDays(TODAY, i); for (const opt of ["alle", "fb"]) { const d = E.buildDaySlips(X.all, { day, meta: metaOf, opt }); built.push({ day, opt, slips: d.slips, nGames: d.nGames }); } }
    { const d = E.buildDaySlips(X.all, { day: TODAY, meta: metaOf, opt: "nfl" }); built.push({ day: d.week, opt: "nfl", slips: d.slips, nGames: d.nGames }); }
    const prevSlips = rj(DATA + "/slips.json", {}).slips || [];
    const slips = E.mergeSlipLog(prevSlips, built, { now: NOW.toISOString(), keepFrom: LV.addDays(TODAY, -120), isStarted: (ts) => A.berlinToUtc(ts).getTime() <= NOW.getTime() });
    wj(DATA + "/slips.json", { generatedAt: NOW.toISOString(), note: "Automatisches Schein-Protokoll: je Auswahl (Alle, Fußball: je Tag; NFL: je NFL-Woche) und Quotenband ein Schein, bis zum Anstoß des ersten Spiels fortgeschrieben, danach eingefroren. Abrechnung in der App aus data/predlog.json.", bands: E.SLIP_BANDS.map(({ id, lo, hi, maxLegs }) => ({ id, lo, hi, maxLegs })), slips });
    log(`Tagesscheine: ${built.map((d) => (d.opt === "alle" ? "" : d.opt + " ") + d.day + " " + d.nGames + " Spiele, " + d.slips.filter((x) => x.slip).map((x) => x.band.id + " @" + x.slip.o.toFixed(2) + " (" + x.slip.legs.length + " Beine, p " + (x.slip.p * 100).toFixed(1) + " %)").join(", ")).join(" | ")}; ${slips.length} im Protokoll`); }
  const nBand = (m) => [...byKey.values()].reduce((n, p) => n + ((p.ex && p.ex.tips || []).filter((t) => t.m === m).length), 0);
  log(`Tippexperte: ${X.byKey.size} Spiele bewertet, ${nx} mit protokollierten Tipps (${safe.filter((t) => t.rating.k === "solide").length} solide, Mittel ${nBand("mid")}, Hoch ${nBand("high")}, Lotto ${nBand("lotto")})`); }
preds = [...byKey.values()];
/* ---------- 2) Abgleich mit Ergebnissen ---------- */
const ch = C.reconcile(preds, results, NOW.toISOString());
const etN = preds.filter((p) => p.et).length;
preds.sort((a, b) => (a.ts < b.ts ? -1 : 1)); const keep = LV.addDays(TODAY, -400); preds = preds.filter((p) => p.ts.slice(0, 10) >= keep);
log(`predlog: ${nNew} neu, ${nUpd} aktualisiert, ${ch.length} abgeglichen (davon ${etN} mit Verlängerung/Elfmeterschießen gesamt), ${preds.length} gesamt`);
wj(DATA + "/predlog.json", { generatedAt: NOW.toISOString(), note: "Automatisches Prognose-Log: jede Prognose wird vor Anstoß gespeichert und nach Anstoß eingefroren.", preds });

/* ---------- 3) Kalibrierung, Gewichte, Paper-Trading ---------- */
const L = C.learnFrom(preds); const strip = (x) => ({ n: x.n, nm: x.nm, beta: x.beta, wm: x.wm, active: x.active, wf: x.wf, hist: x.hist.slice(-60).map((h) => ({ i: h.i, cumLL: h.cumLL, rollLL: h.rollLL, cumHit: h.cumHit })) });
const wFb = C.learnWeightsFb(preds), wNfl = C.learnWeightsNfl(preds); const paper = C.paperSummary(preds); delete paper.list;
const byComp = {}; for (const p of preds) { const b = C.betOutcome(p); if (!b || !b.done) continue; const x = (byComp[p.comp] = byComp[p.comp] || { n: 0, pnl: 0, staked: 0 }); x.n++; x.pnl += b.pnl; x.staked += b.stake; }
log(`Lernen: Fußball n=${L.fb.n}, NFL n=${L.nfl.n}; Gewichte Fußball: ${wFb.reason || "aktiv=" + wFb.active}; Paper: ${paper.n} Wetten, ${paper.settled} abgerechnet, ROI ${(paper.roi * 100).toFixed(1)} %`);

const xrep = E.report(preds); delete xrep.open;
log(`Tippexperte-Zeugnis: ${xrep.all.n} abgerechnet${xrep.all.n ? ", Treffer " + (xrep.all.hit * 100).toFixed(1) + " % (erwartet " + (xrep.all.pm * 100).toFixed(1) + " %)" : ""}`);
try { const a2 = rj(DATA + "/auto.json", null); if (a2) { a2.tune = tune; wj(DATA + "/auto.json", a2); } } catch (e) { log("auto.json: Feinabstimmung nicht eingetragen: " + e.message); }
wj(DATA + "/learn.json", { schema: 1, tune, expert: xrep, generatedAt: NOW.toISOString(), cal: { fb: strip(L.fb), nfl: strip(L.nfl) }, weights: { fb: wFb, nfl: wNfl }, paper: { ...paper, byComp, rule: C.PAPER }, backtest: bt, counts: { preds: preds.length, open: preds.filter((p) => !p.result).length, resolved: preds.filter((p) => p.result).length, et: etN } });
