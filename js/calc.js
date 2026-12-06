// Rechenkerne der erweiterten Werkzeuge (rein, ohne DOM; läuft im Browser und in Node-Tests).
// Formeln stammen aus der Canvas-Page (Einflussfaktoren, Dixon-Coles-Fit/Backtest, Live-Anpassung, eSports) und sind in tests/unit/calc.test.mjs abgesichert.
import * as M from "./model.js";
import { berlinToUtc } from "./auto.js";
import * as TU from "./tune.js";
const { num, clamp, grid, outcome, overP, bttsP, wilson, boot, parseResults, fitDC, lambdasOf, backtest, evalBT, footEloRun, eloProbs, devigProp, ensWeights, scoreOf } = M;

/* ============================ 1) Einflussfaktoren ============================ */
export const FB_FACTORS = M.FF; export const NFL_FACTORS = M.NFF;
/** Welche NFL-Faktoren das Modell schon aus Spielplan/Wetter kennt: eingegebene Werte wirken hier als Korrektur gegenüber dem Automatikwert. */
export const NFL_AUTO = ["rest", "dome", "wind", "cold", "rain", "div"];
export const fbKey = (g) => "fb|" + g.ts + "|" + g.h + "|" + g.a; export const nflKey = (g) => "nfl|" + g.ts + "|" + g.h + "|" + g.a;
const gv = (inp, k, d) => (inp && inp[k] !== undefined && inp[k] !== "" ? num(inp[k], num(d, 0)) : num(d, 0));
/** Fußball: λ-Faktoren je Team. inp: {form_h, form_a, …}; w: Gewichte in % je Faktor (Standard = Canvas-Prior). */
export function fbFactorEffect(inp = {}, w = {}) {
  let sh = 0, sa = 0; const parts = [];
  for (const f of M.FF) {
    const wt = num(w[f.id] !== undefined ? String(w[f.id]) : String(f.w), f.w) / 100; const vh = f.tr(gv(inp, f.id + "_h", f.dh)), va = f.tr(gv(inp, f.id + "_a", f.da));
    let eh = 0, ea = 0; if (f.kind === "att") { eh = wt * vh; ea = wt * va; } else if (f.kind === "def") { eh = wt * va; ea = wt * vh; } else { eh = wt * vh; ea = wt * vh; }
    if (Math.abs(eh) > 1e-9 || Math.abs(ea) > 1e-9) parts.push({ id: f.id, l: f.label.split(" (")[0], h: eh, a: ea }); sh += eh; sa += ea;
  }
  const csh = clamp(sh, -0.4, 0.4), csa = clamp(sa, -0.4, 0.4);
  return { sh: csh, sa: csa, fh: Math.exp(csh), fa: Math.exp(csa), parts, capped: csh !== sh || csa !== sa };
}
/** Automatikwerte der NFL-Faktoren eines Spiels (Rohwerte, wie sie im Eingabefeld vorbelegt werden). */
export function nflAuto(g, wx) {
  return { rest_h: g.rh, rest_a: g.ra, dome_h: g.roof === "dome" || g.roof === "closed" ? 1 : 0, wind_h: wx ? wx[0] : 0, cold_h: wx ? wx[1] : 60, rain_h: wx ? wx[2] : 0, div_h: g.div ? 1 : 0 };
}
/** NFL: Zusatz auf Spread (Heimmarge) und Total. Für NFL_AUTO-Faktoren zählt nur die Abweichung vom Automatikwert. */
export function nflFactorEffect(inp = {}, w = {}, auto = null) {
  let dm = 0, dt = 0; const parts = [];
  for (const f of M.NFF) {
    const w1 = num(w[f.id + "_wm"] !== undefined ? String(w[f.id + "_wm"]) : String(f.wm), f.wm), w2 = num(w[f.id + "_wt"] !== undefined ? String(w[f.id + "_wt"]) : String(f.wt), f.wt);
    const isAuto = auto && NFL_AUTO.indexOf(f.id) >= 0; const dflt = (suf) => (isAuto && auto[f.id + suf] !== undefined ? auto[f.id + suf] : suf === "_h" ? f.dh : f.da);
    const vh = f.tr(gv(inp, f.id + "_h", dflt("_h"))), va = f.one ? 0 : f.tr(gv(inp, f.id + "_a", dflt("_a")));
    let bh = 0, ba = 0; if (isAuto) { bh = f.tr(num(String(dflt("_h")), 0)); ba = f.one ? 0 : f.tr(num(String(dflt("_a")), 0)); }
    const a = w1 * ((vh - va) - (bh - ba)), b = w2 * ((vh + va) - (bh + ba));
    if (Math.abs(a) > 1e-9 || Math.abs(b) > 1e-9) parts.push({ id: f.id, l: f.label.split(" (")[0], m: a, t: b }); dm += a; dt += b;
  }
  return { dm, dt, parts };
}
export const hasInputs = (inp) => !!inp && Object.keys(inp).some((k) => inp[k] !== "" && inp[k] !== undefined);

/* ============================ 6) Kalibrierung und Lernschleife ============================ */
const EPS = 1e-9;
/** Schärfe-Anpassung: p_i^β, normiert (β < 1 flacher, β > 1 schärfer). */
export function power(p, b) { const q = p.map((x) => Math.pow(Math.max(EPS, x), b)); const s = q.reduce((a, c) => a + c, 0); return q.map((x) => x / s); }
export function applyCal(p, mk, c) {
  if (!c || !c.active) return p.slice(); let q = power(p, c.beta); if (mk && c.wm > 0) { q = q.map((x, i) => (1 - c.wm) * x + c.wm * mk[i]); } return q;
}
const ll1 = (p, o) => -Math.log(Math.max(EPS, p[o]));
export const MIN_LEARN = 20;
/** Fit von β (Schärfe) und Marktanteil wm per MAP: Log-Loss + schwacher Prior auf β = 1 und wm = 0. recs: {p (Roh-Prognose), mk|null, o} */
export function fitCal(recs, { sdB = 0.15, sdW = 0.3 } = {}) {
  const n = recs.length; const out = { n, nm: recs.filter((r) => r.mk).length, beta: 1, wm: 0, active: false };
  if (n < MIN_LEARN) return out;
  let bb = 1, bl = Infinity; for (let b = 0.5; b <= 1.6001; b += 0.01) { let l = 0.5 * Math.pow((b - 1) / sdB, 2); for (const r of recs) l += ll1(power(r.p, b), r.o); if (l < bl) { bl = l; bb = b; } }
  out.beta = Math.round(bb * 100) / 100;
  const withMk = recs.filter((r) => r.mk);
  if (withMk.length >= MIN_LEARN) { let bw = 0, wl = Infinity; for (let w = 0; w <= 1.0001; w += 0.05) { let l = 0.5 * Math.pow(w / sdW, 2); for (const r of withMk) { const q = power(r.p, out.beta).map((x, i) => (1 - w) * x + w * r.mk[i]); l += ll1(q, r.o); } if (l < wl) { wl = l; bw = w; } } out.wm = Math.round(bw * 100) / 100; }
  out.active = Math.abs(out.beta - 1) >= 0.02 || out.wm > 0; return out;
}
/** Walk-forward-Nutzen: Fit nur auf bisherigen Prognosen, Bewertung an der jeweils nächsten. Ehrlicher als der Fit auf allen Daten. */
export function walkForward(recs, opt = {}) {
  let n = 0, raw = 0, cal = 0, rb = 0, cb = 0; const br = (p, o) => p.reduce((s, x, k) => s + Math.pow(x - (o === k ? 1 : 0), 2), 0);
  for (let i = MIN_LEARN; i < recs.length; i++) { const c = fitCal(recs.slice(0, i), opt); const r = recs[i]; const q = applyCal(r.p, r.mk, c); raw += ll1(r.p, r.o); cal += ll1(q, r.o); rb += br(r.p, r.o); cb += br(q, r.o); n++; }
  return { n, rawLL: n ? raw / n : NaN, calLL: n ? cal / n : NaN, rawBrier: n ? rb / n : NaN, calBrier: n ? cb / n : NaN };
}
/** Güteverlauf über abgeglichene Prognosen (nach Ergebnis-Zeit sortiert): gleitendes Fenster und kumuliert. recs: {p, o, t} */
export function qualityHistory(recs, win = 20) {
  const br = (p, o) => p.reduce((s, x, k) => s + Math.pow(x - (o === k ? 1 : 0), 2), 0); const out = []; let cb = 0, cl = 0, ch = 0;
  recs.forEach((r, i) => { const b = br(r.p, r.o), l = ll1(r.p, r.o), h = r.p.indexOf(Math.max(...r.p)) === r.o ? 1 : 0; cb += b; cl += l; ch += h; const a = Math.max(0, i - win + 1); const w = recs.slice(a, i + 1);
    out.push({ i: i + 1, t: r.t, brier: b, ll: l, hit: h, cumBrier: cb / (i + 1), cumLL: cl / (i + 1), cumHit: ch / (i + 1), rollBrier: w.reduce((s, x) => s + br(x.p, x.o), 0) / w.length, rollLL: w.reduce((s, x) => s + ll1(x.p, x.o), 0) / w.length, rollHit: w.reduce((s, x) => s + (x.p.indexOf(Math.max(...x.p)) === x.o ? 1 : 0), 0) / w.length }); });
  return out;
}
export function calibPts(pairs, nb) {
  const out = [];
  for (let b = 0; b < nb; b++) { const s = pairs.filter((q) => q.p >= b / nb && (q.p < (b + 1) / nb || (b === nb - 1 && q.p <= 1))); if (s.length < 5) continue; const k = s.reduce((a, q) => a + q.o, 0); const w = wilson(k, s.length); out.push({ x: s.reduce((a, q) => a + q.p, 0) / s.length, y: k / s.length, n: s.length, lo: w[0], hi: w[1] }); }
  return out;
}
const dayNum = (ts) => Date.UTC(+ts.slice(0, 4), +ts.slice(5, 7) - 1, +ts.slice(8, 10)) / 864e5;
/** Ergebnisse (aus Live-Abruf) mit offenen gespeicherten Prognosen abgleichen. Gibt die geänderten Prognosen zurück. */
export function reconcile(preds, results, nowIso = new Date().toISOString()) {
  const idx = new Map(); for (const r of results) { const k = r.sp + "|" + r.h + "|" + r.a; (idx.get(k) || idx.set(k, []).get(k)).push(r); }
  const changed = [];
  for (const p of preds) {
    if (p.result || !p.ts || !p.h || !p.a) continue; const c = (idx.get(p.sp + "|" + p.h + "|" + p.a) || []).find((r) => Math.abs(dayNum(r.ts) - dayNum(p.ts)) <= 1.01); if (!c) continue;
    if (c.et && p.sp === "fb") { p.result = c.hg + ":" + c.ag + " n.V." + (c.pen ? " (i.E. " + c.pen[0] + ":" + c.pen[1] + ")" : ""); p.out = 1; p.et = true; p.adv = c.adv || null; }
    else { p.result = c.hg + ":" + c.ag; p.out = p.sp === "fb" ? (c.hg > c.ag ? 0 : c.hg === c.ag ? 1 : 2) : (c.hg > c.ag ? 0 : 1); }
    p.hg = c.hg; p.ag = c.ag; p.auto = true; p.resolved = nowIso; changed.push(p);
  }
  return changed;
}
export function mergeResults(old, add, keep = 600) {
  const m = new Map(); for (const r of old || []) m.set(r.sp + "|" + r.ts.slice(0, 10) + "|" + r.h + "|" + r.a, r); for (const r of add || []) m.set(r.sp + "|" + r.ts.slice(0, 10) + "|" + r.h + "|" + r.a, r);
  return [...m.values()].sort((a, b) => (a.ts < b.ts ? 1 : -1)).slice(0, keep);
}
/** Lernzustand aus dem Prognose-Log: je Sportart Kalibrierung, Walk-forward-Nutzen, Güteverlauf. */
export function learnFrom(preds) {
  const done = preds.filter((p) => p.result && p.out !== null && p.out !== undefined && p.p).sort((a, b) => ((a.resolved || a.saved) < (b.resolved || b.saved) ? -1 : 1));
  const res = { at: new Date().toISOString(), n: done.length };
  for (const sp of ["fb", "nfl"]) {
    // Fußball (seit 1.9.0): Feinkalibrierung AUF der gelernten Mischung (js/tune.js, Backtest mit >10.000 Spielen), daher enger Prior auf β = 1
    const d = done.filter((p) => p.sp === sp); const recs = d.map((p) => ({ p: sp === "fb" && p.praw && p.mk ? TU.applyFb(p.praw, p.mk) : p.praw || p.p, mk: p.mk || null, o: p.out, t: p.resolved || p.saved }));
    res[sp] = { ...fitCal(recs, sp === "fb" ? { sdB: 0.05, sdW: 0.1 } : {}), layered: sp === "fb", wf: walkForward(recs, sp === "fb" ? { sdB: 0.05, sdW: 0.1 } : {}), hist: qualityHistory(d.map((p) => ({ p: p.p, o: p.out, t: p.resolved || p.saved }))), pairs: d.flatMap((p) => p.p.map((x, k) => ({ p: x, o: p.out === k ? 1 : 0 }))) };
  }
  return res;
}
/** Auto-Werte und manuelle Eingaben zusammenführen: ein manuell ausgefülltes Feld gewinnt, alles andere kommt automatisch. */
export function mergeFx(auto, manual) { const o = { ...(auto || {}) }; for (const k in manual || {}) { const v = manual[k]; if (v !== "" && v !== undefined && v !== null) o[k] = v; } return o; }
/** Herkunft je Feld: "auto" | "manuell" | null (leer). */
export function fxSource(auto, manual, k) { const m = manual && manual[k]; if (m !== "" && m !== undefined && m !== null) return "manuell"; if (auto && auto[k] !== undefined && auto[k] !== "" && auto[k] !== null) return "auto"; return null; }
/** Wirksame Gewichte: Handeingabe > gelernt > Canvas-Prior. */
export const effWeights = (manual, learned) => ({ ...(learned || {}), ...(manual || {}) });
/** NFL-Kalibrierung (Backtest nflverse 2019–2026, 2050 Spiele, tools/nfl_backtest.mjs):
 *  Spread: mov − Markt ~ b·(Elo − Markt) ergibt b = −0,02 ± 0,09 → Elo bringt über dem Markt nichts; Gewicht 0,2 ≈ obere 95-%-Grenze (0,15) gerundet.
 *  Total: Teamdaten-Modell b = −0,09 ± 0,10 (n = 1536) → Gewicht 0,1; konstanter Ligaschnitt (45,2) hatte RMSE 13,85, Teamschnitte (k = 4) 13,60, Markt 13,10.
 *  Warnschwellen 3 Pkt. Spread / 4 Pkt. Total (≈ 1 Standardabweichung der Modell-Markt-Abweichung: 3,3 bzw. 3,4). Edge-Deckel 10 %. */
export const NFL_BLEND = { spread: 0.2, total: 0.1, warnSpread: 3, warnTotal: 4, edgeMax: 0.10, kTeams: 4, league: 45.2 };
/** Belegte Zusätze auf die zum Markt gemischte Linie (tools/nfl_context_check.mjs, nflverse 2006–2026):
 *  Wind: Ist-Total − Marktlinie fällt um 0,23–0,27 Pkt. je mph über 8 mph (stabil in drei Zeiträumen; Test-Log-Loss Über/Unter 0,69319 → 0,69094).
 *  Kälte (0,01 ± 0,06 je °F) und Niederschlag (keine Daten im Backtest) haben keinen belegten Effekt → nur Hinweis.
 *  Backup-QB: Heim-Backup −2,5 ± 1,0, Gast-Backup +2,2 ± 1,0 Pkt. gegen die Linie (in allen Zeiträumen gleiches Vorzeichen); Test-Optimum der Verschiebung 2 Pkt.
 *  Total bei Backup-QB: −1,1 ± 0,8 Pkt. (nicht signifikant) → kein Eingriff. */
export const NFL_WIND = { k: 0.25, thr: 8 }; export const NFL_QB = { spread: 2 };
export const windAdj = (wx) => (wx && isFinite(wx[0]) ? -NFL_WIND.k * Math.max(0, wx[0] - NFL_WIND.thr) : 0);
/** Total aus Saisonschnitten (Punkte für + gegen je Spiel), zum Ligaschnitt geschrumpft n/(n+k). ctx: {ph, pa} mit {n, pf, pa}. */
export function nflTeamAdj(ctx) {
  if (!ctx || !ctx.ph || !ctx.pa) return 0; const f = (p) => { const w = p.n / (p.n + NFL_BLEND.kTeams); return isFinite(w) && p.pf + p.pa > 0 ? (w * (p.pf + p.pa - NFL_BLEND.league)) / 2 : 0; }; return f(ctx.ph) + f(ctx.pa);
}

/* ============================ Fußball: Marktgewicht (Backtest) ============================ */
/** Lineare Mischung p = w·Modell + (1−w)·Markt (devig, proportional). rows: {p, o, odds[3]}. Liefert Log-Loss je Gewicht, bestes Gewicht, Bootstrap-Intervall. Deterministisch (Seed). */
export function blendEval(rows, { step = 0.05, boot = 300, seed = 7 } = {}) {
  const rs = rows.filter((r) => r.odds && r.odds.length === 3 && r.odds.every((x) => x > 1)); const ws = []; for (let w = 0; w <= 1 + 1e-9; w += step) ws.push(Math.round(w * 1e4) / 1e4); const n = rs.length; if (n < 100) return null;
  const mk = rs.map((r) => M.devigProp(r.odds)); const L = rs.map((r, i) => ws.map((w) => -Math.log(Math.max(1e-9, w * r.p[r.o] + (1 - w) * mk[i][r.o]))));
  const mean = (idx) => ws.map((_, j) => { let a = 0; for (const i of idx) a += L[i][j]; return a / idx.length; }); const all = mean(rs.map((_, i) => i)); const best = (c) => c.indexOf(Math.min(...c));
  let st = seed >>> 0; const rnd = () => { st = (Math.imul(st, 1664525) + 1013904223) >>> 0; return st / 4294967296; }; const bs = [];
  for (let b = 0; b < boot; b++) { const idx = Array.from({ length: n }, () => Math.floor(rnd() * n)); bs.push(ws[best(mean(idx))]); } bs.sort((a, b) => a - b);
  const cut = Math.floor(n * 0.6); const tr = mean(rs.slice(0, cut).map((_, i) => i)); const wTr = ws[best(tr)]; const hoIdx = rs.slice(cut).map((_, i) => cut + i); const ho = mean(hoIdx);
  return { n, step, curve: ws.map((w, j) => ({ w, ll: all[j] })), wBest: ws[best(all)], ci: [bs[Math.floor(boot * 0.025)], bs[Math.floor(boot * 0.975)]], llModel: all[ws.length - 1], llMarket: all[0], llBest: Math.min(...all), holdout: { n: n - cut, wTrain: wTr, llAtWTrain: ho[ws.indexOf(wTr)], llModel: ho[ws.length - 1], llMarket: ho[0] } };
}
/** Marktchance „Über“ einer Fußball-Torlinie mit Preisen für beide Seiten (bevorzugt 2,5), demarginiert. {line, p} oder null. */
export function fbOuMarket(g) {
  const meta = (g && g.oddsMeta) || {}; const mm = meta.m || {}; const two = (L) => { const o = mm["ou:" + L + ":o"], u = mm["ou:" + L + ":u"]; return o && u && o[0] > 1 && u[0] > 1 ? [o[0], u[0]] : null; };
  let line = null, pr = two(2.5); if (pr) line = 2.5; else if (meta.ou && meta.ou.over > 1 && meta.ou.under > 1 && Math.abs(meta.ou.line % 1) === 0.5) { line = +meta.ou.line; pr = [+meta.ou.over, +meta.ou.under]; }
  else { for (const L of [1.5, 3.5, 0.5, 4.5]) { pr = two(L); if (pr) { line = L; break; } } }
  return pr ? { line, p: M.devigProp(pr)[0] } : null;
}
/** Fußball-Mischgewicht des Modells gegenüber der Marktquote (Backtest 2024–2026, tools/fb_blend_backtest.mjs; siehe README). */
export const FB_BLEND = { w: 0.1 };
/** Mischung Modell/Markt (1X2): w·Modell + (1−w)·Markt. */
export function blendFb(p, mk, w = TU.tune().fb.w) { return p.map((x, i) => w * x + (1 - w) * mk[i]); }
/** Hooks für createModel: Einflussfaktoren (Auto-Werte + manuelle Überschreibung, gelernte Gewichte) und Kalibrierung der Ranglisten. */
export function makeHooks({ factors = {}, inputs = {}, cal = {}, wxOf = () => null, factorsOn = true, autoFx = {}, learned = {} }) {
  const fxFb = (g) => mergeFx(autoFx[fbKey(g)] && autoFx[fbKey(g)].f, inputs[fbKey(g)]); const fxNfl = (g) => mergeFx(autoFx[nflKey(g)] && autoFx[nflKey(g)].f, inputs[nflKey(g)]);
  const fb = (g) => { if (!factorsOn) return null; const inp = fxFb(g); if (!hasInputs(inp)) return null; const e = fbFactorEffect(inp, effWeights(factors.fb, learned.fb)); return [e.fh, e.fa]; };
  const rawNfl = {};
  const nfl = (g, m, t, ctx) => {
    let dm = 0, dt = nflTeamAdj(ctx), qbS = 0; const wA = windAdj(wxOf(g));
    if (factorsOn) { const inp = fxNfl(g); if (hasInputs(inp)) { const e = nflFactorEffect(inp, effWeights(factors.nfl, learned.nfl), nflAuto(g, wxOf(g))); dm += e.dm; dt += e.dt; const q = e.parts.find((x) => x.id === "qb"); if (q) { dm -= q.m; dt -= q.t; const c01 = (v) => Math.min(1, Math.max(0, v)); qbS = NFL_QB.spread * (c01(gv(inp, "qb_a", 0)) - c01(gv(inp, "qb_h", 0))); } } }
    const M1 = m + dm, T1 = t + dt; rawNfl[nflKey(g)] = { m: M1 + qbS, t: T1 + wA, qb: qbS, wind: wA };
    // Modell zum Markt mischen; belegte Zusätze (Backup-QB auf den Spread, Wind auf den Total) wirken danach voll auf die Linie
    const hasMk = g.mk !== null && g.mk !== undefined, hasTot = g.tot !== null && g.tot !== undefined;
    const tn = TU.tune().nfl; // gelernte Mischgewichte (Standard 0,2 / 0,1)
    dm = (hasMk ? tn.wS * M1 + (1 - tn.wS) * -g.mk : M1) + qbS - m;
    dt = (hasTot ? tn.wT * T1 + (1 - tn.wT) * g.tot : T1) + wA - t;
    return Math.abs(dm) < 1e-12 && Math.abs(dt) < 1e-12 ? null : [dm, dt];
  };
  /** NFL: Rohwerte des Modells (ohne Marktschrumpfung), Abweichung zum Markt, Warnlabel und Edge-Deckel. */
  const nflGuard = (rows) => { for (const r of rows) { if (r.g.sp !== "nfl") continue; const raw = rawNfl[nflKey(r.g)]; if (!raw) continue; r.mgRaw = raw.m; r.expRaw = raw.t; const w = (r.warn || []).slice();
      if (r.g.mk !== null && r.g.mk !== undefined) { r.dSp = -raw.m - r.g.mk; if (Math.abs(r.dSp) > NFL_BLEND.warnSpread) w.push("Modell-Spread weicht " + M.D(Math.abs(r.dSp), 1) + " Pkt. vom Markt ab (Warnschwelle " + NFL_BLEND.warnSpread + "): reines Modell " + M.D(-raw.m, 1) + " gegen Markt " + M.D(r.g.mk, 1) + "; die Anzeige ist zum Markt hin gemischt (" + Math.round(TU.tune().nfl.wS * 100) + " % Modell)"); }
      if (r.g.tot !== null && r.g.tot !== undefined) { r.dTot = raw.t - r.g.tot; if (Math.abs(r.dTot) > NFL_BLEND.warnTotal) w.push("Modell-Total weicht " + M.D(Math.abs(r.dTot), 1) + " Pkt. vom Markt ab (Warnschwelle " + NFL_BLEND.warnTotal + "): reines Modell " + M.D(raw.t, 1) + " gegen Markt " + M.D(r.g.tot, 1) + "; angezeigt wird der zum Markt hin gemischte Wert (" + Math.round(TU.tune().nfl.wT * 100) + " % Modell)"); }
      if (r.edge !== null && r.edge > NFL_BLEND.edgeMax) { r.edgeRaw = r.edge; r.edge = NFL_BLEND.edgeMax; w.push("Edge auf " + M.D(NFL_BLEND.edgeMax * 100, 0) + " % gedeckelt (gerechnet " + M.D(r.edgeRaw * 100, 1) + " %): bei NFL-Spreads gelten Edges über 10 % als Modellabweichung, nicht als Value"); }
      r.warn = w; } };
  const nflNotes = (rows) => { for (const r of rows) { if (r.g.sp !== "nfl") continue; const w = (r.warn || []).slice(); const wx = wxOf(r.g); const wa = windAdj(wx);
    if (wa < -0.05) w.push("Wind " + M.D(wx[0], 0) + " mph: Total " + M.SG(wa, 1) + " Pkt. (Backtest: Totals liegen bei Wind über 8 mph um " + M.D(NFL_WIND.k, 2) + " Pkt. je mph unter der Linie)");
    if (wx && (wx[1] <= 32 || wx[2] > 0)) w.push((wx[1] <= 32 ? "Kälte " + M.D(wx[1], 0) + " °F" : "Niederschlag") + ": kein belegter Effekt auf den Total (Backtest: Kälte 0,01 ± 0,06 Pkt. je °F), daher nur Hinweis");
    const gt = r.g.gt || "REG"; if (gt !== "REG") w.push("K.-o.-Spiel (" + ({ WC: "Wild Card", DIV: "Divisional", CON: "Conference-Finale", SB: "Super Bowl" }[gt] || gt) + "): kein Remis (Verlängerung bis zum Sieger), Heimvorteil und Seeding im Modell unverändert (Backtest: Heimteam in K.-o.-Spielen 64 % Siege, Abweichung zum Modell +1,6 ± 1,7 Pkt., nicht belegt)");
    if (r.g.neutral) w.push("Neutraler Platz: kein echter Heimvorteil, das Modell rechnet 1,9 Pkt. ein (Backtest n = 94: Abweichung −2,1 ± 2,8 Pkt., nicht belegt, daher unverändert) – Markt-Linie beachten");
    r.warn = w; } };
  const post = (rows, h) => { nflGuard(rows); nflNotes(rows); if (factorsOn) for (const r of rows) { if (r.g.sp !== "nfl") continue; const a = autoFx[nflKey(r.g)]; if (a && a.qb) r.warn = (r.warn || []).filter((w) => !/^QB\/Verletzungen nicht im Modell/.test(w)).concat(a.qb.h && a.qb.h.p > 0 || a.qb.a && a.qb.a.p > 0 ? ["QB-Status automatisch eingerechnet: Spread " + M.SG(NFL_QB.spread * ((a.qb.a ? a.qb.a.p : 0) - (a.qb.h ? a.qb.h.p : 0)), 1) + " Pkt. für das Heimteam (Backtest: Teams mit Backup-QB bleiben ca. 2 Pkt. unter der Linie); Total ohne belegten Effekt"] : []); }
    const cf = cal.fb && cal.fb.active && cal.fb.layered ? cal.fb : null, cn = cal.nfl && cal.nfl.active ? cal.nfl : null;
    for (const r of rows) {
      if (r.g.sp === "fb" && (cf || r.g.odds && r.g.odds.length === 3)) { const hasMk = r.g.odds && r.g.odds.length === 3 && r.g.odds.every((x) => x > 1); const mk = hasMk ? devigProp(r.g.odds) : null; const pure = r.o; let q = pure;
        // 1.9.0: gelernte Mischung + Platt (js/tune.js), danach die Feinkalibrierung aus dem eigenen Prognose-Log
        if (mk) { q = TU.applyFb(q, mk); r.blend = TU.tune().fb.w; } if (cf) { q = applyCal(q, mk, cf); r.cal = true; }
        const ouM = fbOuMarket(r.g); if (ouM && r.lh > 0 && r.la > 0 && TU.tune().fb.wOu < 1) { const pm = M.overP(M.rescaleGrid(M.grid(r.lh, r.la, r.rho || 0), q), ouM.line); const s = TU.lambdaScale(r.lh, r.la, r.rho, q, ouM.line, TU.ouTarget(pm, ouM.p)); if (Math.abs(s - 1) > 1e-6) { r.lhRaw = r.lh; r.laRaw = r.la; r.lh *= s; r.la *= s; r.ouMk = ouM; } }
        if (q === pure && !r.ouMk) continue; r.praw = pure; r.o = q; if (r.lh > 0 && r.la > 0) { const gq = M.rescaleGrid(M.grid(r.lh, r.la, r.rho || 0), q); r.pOver = M.overP(gq, r.line); r.p25 = M.overP(gq, 2.5); r.bt = M.bttsP(gq); } let bi = 0; for (let i = 1; i < 3; i++) if (r.o[i] > r.o[bi]) bi = i; r.pTop = r.o[bi]; r.tip = bi === 0 ? "Sieg " + h.fbNm(r.g.h) : bi === 1 ? "Remis" : "Sieg " + h.fbNm(r.g.a);
        if (hasMk) { const nm = ["Heimsieg", "Remis", "Auswärtssieg"]; let be = -9; for (let i = 0; i < 3; i++) { const e = r.o[i] * r.g.odds[i] - 1; if (e > be) { be = e; r.eLab = nm[i] + " @ " + M.D(r.g.odds[i], 2); r.eP = r.o[i]; } } r.edge = be; } }
      else if (r.g.sp === "nfl" && (cn || TU.tune().nfl.sdW !== 13.5) && isFinite(r.mg)) { const pw = TU.nflWin(r.mg, TU.tune().nfl.sdW); r.praw = [pw, 1 - pw]; r.o = cn ? applyCal(r.praw, null, cn) : r.praw.slice(); r.pTop = Math.max(...r.o); r.tip = (r.o[0] >= 0.5 ? h.NFL_NAMES[r.g.h] || r.g.h : h.NFL_NAMES[r.g.a] || r.g.a) + " gewinnt"; r.cal = true; }
    } return rows; };
  return { fb, nfl, post };
}

/* ============================ 3) Handicap, Team-Totals ============================ */
export function ahTable(g, from = -2, to = 2, step = 0.25) { const out = []; for (let h = from; h <= to + 1e-4; h += step) { const r = M.ahProb(g, h); out.push({ h, ...r, qh: r.w > 0.001 ? 1 + r.l / r.w : null, qa: r.l > 0.001 ? 1 + r.w / r.l : null }); } return out; }
export function marginals(g) { const mh = new Array(g.length).fill(0), ma = new Array(g.length).fill(0); for (let x = 0; x < g.length; x++) for (let y = 0; y < g.length; y++) { mh[x] += g[x][y]; ma[y] += g[x][y]; } return { mh, ma }; }
export function teamTotals(g, lines = [0.5, 1.5, 2.5, 3.5, 4.5]) { const { mh, ma } = marginals(g); const over = (m, l) => m.reduce((a, v, i) => a + (i > l ? v : 0), 0); return lines.map((l) => ({ l, oh: over(mh, l), oa: over(ma, l) })); }
/** AH-Heatmap: Gewinnwahrscheinlichkeit des Heimteams (Zeilen: Handicap) gegen Verlust; Ergebnis je Zelle (w, p, l). */
export function ahHeat(g, lines = [-2, -1.5, -1, -0.5, 0, 0.5, 1, 1.5, 2]) { return lines.map((h) => ({ h, ...M.ahProb(g, h) })); }

/* ============================ 4) Live-Anpassung ============================ */
/** Restspiel nach Minute und Stand. s = Anteil der Tore in der 1. Halbzeit, boost = Zusatz (%) für das zurückliegende Team. */
export function liveAdjust(lh, la, { minute = 45, x0 = 0, y0 = 0, boost = 6, share = 0.447 } = {}) {
  const s = clamp(share, 0.2, 0.8); const mn = clamp(minute, 0, 90); const cum = mn <= 45 ? s * (mn / 45) : s + (1 - s) * ((mn - 45) / 45); const r = 1 - cum; const b = boost / 100;
  let rl = lh * r * (x0 < y0 ? 1 + b : 1), ra = la * r * (y0 < x0 ? 1 + b : 1); rl = Math.max(0.0001, rl); ra = Math.max(0.0001, ra);
  const gl = grid(rl, ra, 0); let hw = 0, dr = 0, aw = 0; for (let x = 0; x < gl.length; x++) for (let y = 0; y < gl.length; y++) { const d = x0 + x - (y0 + y); if (d > 0) hw += gl[x][y]; else if (d === 0) dr += gl[x][y]; else aw += gl[x][y]; }
  // Endstand-Verteilung (Tore bisher + Resttore) für Über/Unter
  const fin = (line) => { let o = 0; for (let x = 0; x < gl.length; x++) for (let y = 0; y < gl.length; y++) if (x0 + y0 + x + y > line) o += gl[x][y]; return o; };
  return { o: [hw, dr, aw], tot: x0 + y0 + rl + ra, lh: rl, la: ra, g: gl, rest: r, over: fin };
}

/* ============================ 2) Eigener Fit und Backtest ============================ */
export function expandFoot(teams, rows) { const T = teams.split("|"); const b = Date.UTC(2025, 7, 1) / 864e5; return rows.split(";").map((r) => { const p = r.split(",").map(Number); return M.isoOf(b + p[0]) + ";" + T[p[1]] + ";" + T[p[2]] + ";" + p[3] + ";" + p[4]; }).join("\n"); }
export const DEFAULT_FIT = { half: "300", k: "6", warm: "35", block: "9" };
/** Fit auf Ergebnisdaten (Text). Backtest nur auf Wunsch (rechenintensiv). */
export function fitData(text, o = {}) {
  const s = { ...DEFAULT_FIT, ...o }; const parsed = parseResults(text); const ms = parsed.ms; const half = num(s.half, 300), k = num(s.k, 6);
  const fit = ms.length >= 20 ? fitDC(ms, half, k, ms[ms.length - 1].day + 1, 80) : null; const eloRun = ms.length >= 20 ? footEloRun(ms, 20, 70, 0.6) : null;
  const avgTot = ms.length ? ms.reduce((a, m) => a + m.hg + m.ag, 0) / ms.length : 2.7; return { parsed, fit, eloRun, avgTot, half, k, s };
}
export function runBacktest(F) { const ms = F.parsed.ms; if (ms.length < 60) return { bt: [], ev: null }; const bt = backtest(ms, F.half, F.k, Math.max(30, Math.round(ms.length * num(F.s.warm, 35) / 100)), Math.max(3, Math.round(num(F.s.block, 9)))); return { bt, ev: bt.length >= 30 ? evalBT(bt) : null }; }
export function ensPred(F, ev, h, a, mk) {
  if (!F.fit || !F.eloRun) return null; const [lh, la] = lambdasOf(F.fit, h, a); const dc = outcome(grid(lh, la, F.fit.rho)); const el = eloProbs(F.eloRun.R, h, a, F.avgTot, 70, 0.6);
  const w = ev ? ev.w.slice() : [0.5, 0.5, 0]; const w3 = mk ? (w[2] > 0 ? w : [w[0] * 0.7, w[1] * 0.7, 0.3]) : [w[0] + w[2] / 2, w[1] + w[2] / 2, 0]; const m = mk || [0, 0, 0];
  return { dc, el, w: w3, ens: [0, 1, 2].map((k) => w3[0] * dc[k] + w3[1] * el[k] + w3[2] * m[k]), lh, la };
}
export function roiBacktest(bt, ev, thr = 5, useEns = true) {
  const P1 = (r, i) => (useEns && ev ? ev.ensP[i] : r.p); const bets = [];
  bt.forEach((r, i) => { if (!r.odds) return; const p = P1(r, i); let bk = -1, be = -1; for (let k = 0; k < 3; k++) { const e = p[k] * r.odds[k] - 1; if (e > be) { be = e; bk = k; } } if (be >= thr / 100) bets.push({ pf: r.o === bk ? r.odds[bk] - 1 : -1, od: r.odds[bk] }); });
  const roi = bets.length ? bets.reduce((a, b) => a + b.pf, 0) / bets.length : 0; const ci = bets.length >= 10 ? boot(bets.map((b) => b.pf), 800, 4) : null; let cum = 0; const curve = bets.map((b) => { cum += b.pf; return cum; });
  const bucket = (o2) => (o2 < 1.8 ? "< 1,80" : o2 < 2.5 ? "1,80–2,49" : o2 < 4 ? "2,50–3,99" : "≥ 4,00"); const BG = {}; bets.forEach((b) => { (BG[bucket(b.od)] = BG[bucket(b.od)] || []).push(b.pf); });
  return { bets, roi, ci, curve, hit: bets.length ? bets.filter((b) => b.pf > 0).length / bets.length : 0, groups: Object.keys(BG).map((k) => ({ k, n: BG[k].length, roi: BG[k].reduce((a, b) => a + b, 0) / BG[k].length })) };
}
export function calibPairs(bt, ev, mode = "ens") { const pairs = []; if (mode === "over") bt.forEach((r) => pairs.push({ p: r.pOver, o: r.over })); else bt.forEach((r, i) => { const p = mode === "ens" && ev ? ev.ensP[i] : r.p; for (let k = 0; k < 3; k++) pairs.push({ p: p[k], o: r.o === k ? 1 : 0 }); }); return pairs; }

/* ============================ 5) eSports ============================ */
export const ES_LEAGUES = ["Battle", "Valkyrie", "Valhalla Cup"];
export const thin = (n, lo, mid) => (n < lo ? "sehr dünne Datenlage" : n < mid ? "dünne Datenlage" : "ausreichend");
/** Auswertung einer eingefügten Spielliste (keine Beispieldaten). opts: {ent, line, hl, k, kFit} */
export function esportsAnalyze(text, o = {}) {
  const ent = o.ent !== false; if ((text || "").trim().length < 5) return null; const p = parseResults(text, ent); if (p.ms.length < 5) return null; const ms = p.ms, n = ms.length;
  const tots = ms.map((m) => m.hg + m.ag); const mean = tots.reduce((a, b) => a + b, 0) / n; const va = n > 1 ? tots.reduce((a, b) => a + (b - mean) * (b - mean), 0) / (n - 1) : 0;
  const L = num(String(o.line ?? "7.5"), 7.5), HL = num(String(o.hl ?? "4.5"), 4.5); const over = tots.filter((t) => t > L).length;
  const hms = ms.filter((m) => m.hth !== undefined && m.hta !== undefined); const hts = hms.map((m) => m.hth + m.hta); const fts = hms.map((m) => m.hg + m.ag);
  const hOver = hts.filter((t) => t > HL).length; const shr = fts.reduce((a, b) => a + b, 0) > 0 ? hts.reduce((a, b) => a + b, 0) / fts.reduce((a, b) => a + b, 0) : 0.5;
  const lineSet = [...new Set([2.5, 3.5, 4.5, 5.5, 6.5, 7.5, 8.5, L].filter((l) => l <= 8.5 || l === L))].sort((a, b) => a - b);
  const lines = lineSet.map((l) => { const k = tots.filter((t) => t > l).length; const w = wilson(k, n); return { l, k, r: k / n, lo: w[0], hi: w[1] }; });
  const hlSet = [...new Set([0.5, 1.5, 2.5, 3.5, 4.5, HL])].sort((a, b) => a - b);
  const hlines = hlSet.map((l) => { const k = hts.filter((t) => t > l).length; const w = wilson(k, hts.length); return { l, k, n: hts.length, r: hts.length ? k / hts.length : 0, lo: w[0], hi: w[1] }; });
  const hrs = {}; ms.forEach((m) => { if (m.hour !== undefined) (hrs[m.hour] = hrs[m.hour] || []).push(m.hg + m.ag); });
  const hour = Object.keys(hrs).map(Number).sort((a, b) => a - b).map((h) => { const a = hrs[h]; const k = a.filter((t) => t > L).length; return { h, n: a.length, mean: a.reduce((x, y) => x + y, 0) / a.length, r: k / a.length }; });
  const pairs = {}; ms.forEach((m) => { const key = [m.h, m.a].sort().join(" – "); (pairs[key] = pairs[key] || []).push(m.hg + m.ag); });
  const k = num(String(o.k ?? "10"), 10); const pr = Object.keys(pairs).map((key) => { const a = pairs[key]; const x = a.reduce((s, y) => s + y, 0) / a.length; const sh = (a.length * x + k * mean) / (a.length + k); const ov = a.filter((t) => t > L).length; return { key, n: a.length, mean: x, sh, ov: ov / a.length }; }).sort((a, b) => b.n - a.n).slice(0, 15);
  const f = n >= 30 ? fitDC(ms, 0, num(String(o.kFit ?? "6"), 6), ms[ms.length - 1].day, 60) : null; const mx = Math.max(...tots); const dist = new Array(mx + 1).fill(0); tots.forEach((t) => { dist[t]++; });
  return { n, mean, disp: mean > 0 ? va / mean : 1, over, L, HL, lines, hlines, hn: hms.length, hOver, shr, hour, pr, f, dist, bad: p.bad, ent: new Set(ms.flatMap((m) => [m.h, m.a])).size };
}
export function esportsPredict(es, p1, p2, o = {}) {
  if (!es || !es.f || !p1 || !p2 || !(p1 in es.f.idx) || !(p2 in es.f.idx)) return null; const [lh, la] = lambdasOf(es.f, p1, p2); const g = grid(lh, la, es.f.rho); const s = es.shr || 0.5; const gh = grid(lh * s, la * s, es.f.rho);
  const L = num(String(o.line ?? "7.5"), 7.5), HL = num(String(o.hl ?? "4.5"), 4.5);
  return { lh, la, o: outcome(g), pL: overP(g, L), pH: overP(gh, HL), p75: overP(g, 7.5), p85: overP(g, 8.5), btts: bttsP(g), L, HL };
}


/* ============================ 7) Automatik: Prognose-Log, Online-Lernen der Gewichte, Paper-Trading ============================ */
export const PAPER = { stake: 10, lo: 0.03, hi: 0.15 };
const r1 = (x) => Math.round(x * 10) / 10;
/** Gewichtete Einflüsse je Faktor (Fußball): Koeffizient c mit ln λ = ln λ0 + Σ w·c. */
export function fbCoefs(inp) {
  const out = {};
  for (const f of M.FF) { const vh = f.tr(gv(inp, f.id + "_h", f.dh)), va = f.tr(gv(inp, f.id + "_a", f.da)); const c = f.kind === "att" ? [vh, va] : f.kind === "def" ? [va, vh] : [vh, vh]; if (Math.abs(c[0]) > 1e-9 || Math.abs(c[1]) > 1e-9) out[f.id] = c; }
  return out;
}
function solve(A, b) { const n = b.length; const M2 = A.map((r, i) => [...r, b[i]]); for (let i = 0; i < n; i++) { let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(M2[r][i]) > Math.abs(M2[p][i])) p = r; [M2[i], M2[p]] = [M2[p], M2[i]]; const d = M2[i][i] || 1e-12; for (let r = 0; r < n; r++) { if (r === i) continue; const f = M2[r][i] / d; if (f) for (let c = i; c <= n; c++) M2[r][c] -= f * M2[i][c]; } } return M2.map((r, i) => r[n] / (r[i] || 1e-12)); }
const poisLL = (y, l) => y * Math.log(Math.max(l, 1e-9)) - l;
/** Online-Lernen der Fußball-Faktorgewichte: Poisson-MLE auf ln λ mit Ridge-Prior auf die Canvas-Gewichte (nur 90-Minuten-Spiele).
 *  preds: abgeglichene Prognosen mit lam0 [λh0, λa0] (ohne Faktoren), fx (wirksame Eingaben), hg, ag. */
export function learnWeightsFb(preds, o = {}) {
  const minN = o.minN || 120, minNz = o.minNz || 30;
  const rows = preds.filter((p) => p.sp === "fb" && p.result && !p.et && p.lam0 && p.fx && p.hg !== undefined && p.ag !== undefined).sort((a, b) => (a.ts < b.ts ? -1 : 1));
  const out = { n: rows.length, active: false, w: {}, se: {}, prior: {}, nz: {}, reason: "" };
  const data = rows.map((p) => ({ c: fbCoefs(p.fx), l0: p.lam0, y: [p.hg, p.ag] })); const ids = M.FF.filter((f) => data.filter((d) => d.c[f.id]).length >= minNz).map((f) => f.id);
  for (const f of M.FF) { out.prior[f.id] = f.w; out.nz[f.id] = data.filter((d) => d.c[f.id]).length; }
  if (rows.length < minN) { out.reason = "erst ab " + minN + " abgeglichenen Spielen (aktuell " + rows.length + ")"; return out; }
  if (!ids.length) { out.reason = "kein Faktor mit genug Datenpunkten (je ≥ " + minNz + ")"; return out; }
  const th0 = ids.map((id) => out.prior[id] / 100), sd = th0.map((t) => Math.max(0.02, Math.abs(t))); const fit = (D) => {
    let th = th0.slice(); let Hs = null;
    for (let it = 0; it < 10; it++) {
      const g = th.map((t, k) => -(t - th0[k]) / (sd[k] * sd[k])), H = th.map((_, k) => th.map((__, l) => (k === l ? 1 / (sd[k] * sd[k]) : 0)));
      for (const d of D) for (let s = 0; s < 2; s++) { let e = 0; const cs = ids.map((id) => (d.c[id] ? d.c[id][s] : 0)); cs.forEach((c, k) => { e += th[k] * c; }); const lam = d.l0[s] * Math.exp(clamp(e, -0.4, 0.4)); cs.forEach((c, k) => { if (!c) return; g[k] += (d.y[s] - lam) * c; cs.forEach((c2, l) => { if (c2) H[k][l] += lam * c * c2; }); }); }
      const st = solve(H, g); const mx = Math.max(...st.map(Math.abs)); const f = mx > 0.05 ? 0.05 / mx : 1; th = th.map((t, k) => t + f * st[k]); Hs = H; if (mx < 1e-6) break;
    }
    return { th, H: Hs };
  };
  const ll = (D, th) => { let s = 0; for (const d of D) for (let q = 0; q < 2; q++) { let e = 0; ids.forEach((id, k) => { if (d.c[id]) e += th[k] * d.c[id][q]; }); s += poisLL(d.y[q], d.l0[q] * Math.exp(clamp(e, -0.4, 0.4))); } return s; };
  const cut = Math.floor(data.length * 0.7), tr = fit(data.slice(0, cut)); const te = data.slice(cut);
  out.oos = { n: te.length, llPrior: ll(te, th0) / te.length, llLearned: ll(te, tr.th) / te.length };
  const full = fit(data); let inv = null; try { const n = ids.length; inv = ids.map((_, k) => solve(full.H, ids.map((__, l) => (l === k ? 1 : 0)))); } catch (e) { inv = null; }
  ids.forEach((id, k) => { out.w[id] = r1(full.th[k] * 100); out.se[id] = inv ? r1(Math.sqrt(Math.max(0, inv[k][k])) * 100) : null; });
  out.active = out.oos.llLearned >= out.oos.llPrior - 1e-6; out.reason = out.active ? "" : "Lerngewichte schlagen die Canvas-Gewichte auf den letzten 30 % nicht, daher nicht angewendet";
  return out;
}
/** NFL: Ridge-Regression der Residuen von Heimmarge und Total auf die Faktor-Koeffizienten (linear, daher geschlossene Lösung). */
export function learnWeightsNfl(preds, o = {}) {
  const minN = o.minN || 60, minNz = o.minNz || 20;
  const rows = preds.filter((p) => p.sp === "nfl" && p.result && p.m0 !== undefined && p.t0 !== undefined && p.fx && p.hg !== undefined);
  const out = { n: rows.length, active: false, w: {}, prior: {}, nz: {}, reason: "" };
  const coef = (p) => { const c = {}; for (const f of M.NFF) { const w = {}; for (const g of M.NFF) { w[g.id + "_wm"] = g.id === f.id ? 1 : 0; w[g.id + "_wt"] = g.id === f.id ? 1 : 0; } const e = nflFactorEffect(p.fx, w, p.nflAuto || null); if (Math.abs(e.dm) > 1e-9 || Math.abs(e.dt) > 1e-9) c[f.id] = [e.dm, e.dt]; } return c; };
  const data = rows.map((p) => ({ c: coef(p), ym: p.hg - p.ag - p.m0, yt: p.hg + p.ag - p.t0 }));
  for (const f of M.NFF) { out.nz[f.id] = data.filter((d) => d.c[f.id]).length; out.prior[f.id + "_wm"] = f.wm; out.prior[f.id + "_wt"] = f.wt; }
  if (rows.length < minN) { out.reason = "erst ab " + minN + " abgeglichenen Spielen (aktuell " + rows.length + ")"; return out; }
  for (const [ix, key, sig, sdMin] of [[0, "_wm", 13, 0.3], [1, "_wt", 10, 0.3]]) {
    const ids = M.NFF.filter((f) => out.nz[f.id] >= minNz && Math.abs(key === "_wm" ? f.wm : f.wt) > 0).map((f) => f.id); if (!ids.length) continue;
    const pr = ids.map((id) => out.prior[id + key]), sdv = pr.map((v) => Math.max(sdMin, Math.abs(v))); const n = ids.length;
    const A = ids.map((_, k) => ids.map((__, l) => (k === l ? (sig * sig) / (sdv[k] * sdv[k]) : 0))), b = ids.map((_, k) => ((sig * sig) / (sdv[k] * sdv[k])) * pr[k]);
    for (const d of data) { ids.forEach((id, k) => { const ck = d.c[id] ? d.c[id][ix] : 0; if (!ck) return; b[k] += ck * (ix === 0 ? d.ym : d.yt); ids.forEach((id2, l) => { const cl = d.c[id2] ? d.c[id2][ix] : 0; A[k][l] += ck * cl; }); }); }
    // ym/yt sind Residuen gegenüber dem Modell OHNE Faktoren; die Prior-Gewichte erscheinen daher im Ridge-Term, nicht im Residuum.
    const th = solve(A, b); ids.forEach((id, k) => { out.w[id + key] = Math.round(th[k] * 1000) / 1000; });
  }
  out.active = Object.keys(out.w).length > 0; return out;
}
/** Wette aus einer Prognose: größter Edge (p·Quote − 1), nur im Value-Fenster (3–15 %; darüber meist Modellfehler). */
export function pickBet(p, odds, cfg = PAPER) {
  if (!p || !odds || odds.length !== 3 || !odds.every((x) => x > 1)) return null; let bi = -1, be = -9; for (let i = 0; i < 3; i++) { const e = p[i] * odds[i] - 1; if (e > be) { be = e; bi = i; } }
  return be >= cfg.lo && be <= cfg.hi ? { i: bi, odds: odds[bi], p: p[bi], edge: be, stake: cfg.stake } : null;
}
/** Prognose vor Anstoß automatisch protokollieren. Gibt den neuen Datensatz zurück oder null (zu spät / unverändert / Spiel läuft). */
export function autoLogUpdate(ex, c, nowMs, cfg = PAPER) {
  const ko = berlinToUtc(c.ts).getTime(); if (nowMs >= ko) return null; // nach Anstoß wird nichts mehr geändert
  const same = (a, b) => (!a && !b) || (a && b && a.length === b.length && a.every((x, i) => Math.abs(x - b[i]) < 1e-4));
  if (ex && same(ex.p, c.p) && same(ex.odds, c.odds) && JSON.stringify(ex.fx || {}) === JSON.stringify(c.fx || {})) return null;
  const rec = { ...(ex || {}), key: c.key, names: c.names || (ex && ex.names), sp: c.sp, comp: c.comp, h: c.h, a: c.a, hn: c.hn, an: c.an, ts: c.ts, p: c.p, praw: c.praw || c.p, mk: c.mk || null, odds: c.odds || null, oddsSrc: c.oddsSrc || null, fx: c.fx || {}, lam0: c.lam0 || null, warn: c.warn || 0, m0: c.m0, t0: c.t0, nflAuto: c.nflAuto || null, auto: true, logged: true, saved: (ex && ex.saved) || new Date(nowMs).toISOString(), upd: new Date(nowMs).toISOString() };
  if (rec.odds && !rec.odds0) { rec.odds0 = rec.odds; rec.odds0Src = rec.oddsSrc; }
  if (c.sp === "fb" && !rec.bet && !c.warn) { const b = pickBet(rec.praw || rec.p, rec.odds, cfg); if (b) rec.bet = { ...b, src: rec.oddsSrc, at: rec.upd }; }
  return rec;
}
/** Wettergebnis (Paper-Trade) und Closing-Line-Value einer abgeglichenen Prognose. */
export function betOutcome(p) {
  if (!p.bet) return null; const b = p.bet; const done = p.result && p.out !== null && p.out !== undefined; const clvOdds = p.odds && p.oddsSrc === b.src ? p.odds[b.i] : null;
  return { ...b, done, won: done ? p.out === b.i : null, pnl: done ? (p.out === b.i ? b.stake * (b.odds - 1) : -b.stake) : null, clv: clvOdds ? b.odds / clvOdds - 1 : null };
}
export function paperSummary(preds) {
  const bets = preds.map((p) => ({ p, b: betOutcome(p) })).filter((x) => x.b); const done = bets.filter((x) => x.b.done); const staked = done.reduce((a, x) => a + x.b.stake, 0), pnl = done.reduce((a, x) => a + x.b.pnl, 0);
  const cl = bets.filter((x) => x.b.clv !== null && x.b.done); const ci = done.length >= 10 ? boot(done.map((x) => x.b.pnl / x.b.stake), 800, 4) : null;
  return { n: bets.length, open: bets.length - done.length, settled: done.length, staked, pnl, roi: staked ? pnl / staked : 0, hit: done.length ? done.filter((x) => x.b.won).length / done.length : 0, clv: cl.length ? cl.reduce((a, x) => a + x.b.clv, 0) / cl.length : null, nClv: cl.length, ci, list: bets };
}

/** FB_FIX-Einträge ohne Quoten bekommen, wo vorhanden, die Auto-Quoten (z. B. ESPN/DraftKings). Rückgabe: {fix, src: {ts|h|a: Quelle}}. */
export function injectAutoOdds(fix, autoFb) {
  const src = {}, meta = {};
  const out = fix.map((f) => {
    const k = f[0] + "|" + f[2] + "|" + f[3]; const ao = autoFb && autoFb[k] && autoFb[k].odds;
    if (ao && ao.o && ao.o.length === 3 && ao.o.every((x) => +x > 1 && +x < 100)) {
      src[k] = ao.src || "auto"; meta[k] = ao;
      const g = f.slice(); g[4] = ao.o.map((x) => Number(x).toFixed(2)).join("/"); return g;
    }
    if (f[4]) { src[k] = "football-data"; return f; }
    return f;
  });
  return { fix: out, src, meta };
}
/** Prognose-Kandidaten für das Log aus den Modellzeilen. ctx: {model, autoFx, inputs, factorsOn, cap, oddsSrc(g)} */
export function buildCandidates(rows, ctx) {
  const out = [];
  for (const r of rows) {
    const g = r.g;
    if (g.sp === "fb") {
      const key = fbKey(g); const lam = ctx.model.fbLam(g.h, g.a, "auto"); const fx = ctx.factorsOn === false ? {} : mergeFx(ctx.autoFx[key] && ctx.autoFx[key].f, ctx.inputs[key]); const odds = g.odds && g.odds.length === 3 ? g.odds : null;
      out.push({ key, sp: "fb", names: ["Heim", "Remis", "Gast"], comp: g.comp, h: g.h, a: g.a, hn: ctx.model.fbNm(g.h), an: ctx.model.fbNm(g.a), ts: g.ts, p: r.o, praw: r.praw || r.o, mk: odds ? devigProp(odds) : null, odds, oddsSrc: odds ? ctx.oddsSrc(g) : null, fx, lam0: [lam.lh, lam.la], warn: (r.warn || []).length });
    } else {
      const key = nflKey(g); const cp = ctx.cap && ctx.cap[key]; const fx = ctx.factorsOn === false ? {} : mergeFx(ctx.autoFx[key] && ctx.autoFx[key].f, ctx.inputs[key]);
      out.push({ key, sp: "nfl", names: [g.h, g.a], comp: "NFL", h: g.h, a: g.a, hn: ctx.model.NFL_NAMES[g.h] || g.h, an: ctx.model.NFL_NAMES[g.a] || g.a, ts: g.ts, p: r.o, praw: r.praw || r.o, mk: null, odds: null, oddsSrc: null, fx, m0: cp ? cp.m : undefined, t0: cp ? cp.t : undefined, nflAuto: ctx.nflAutoOf ? ctx.nflAutoOf(g) : null });
    }
  }
  return out;
}


/* ============================ Datenalter (Warnbanner) ============================ */
/** Alter der Pipeline-Daten: jüngster Zeitstempel aus snapshot/auto. level 0 = frisch (< warnH), 1 = veraltet, 2 = stark veraltet (≥ badH). null ohne gültigen Zeitstempel. */
export function staleInfo(nowMs, isos, warnH = 9, badH = 24) {
  const ts = (isos || []).map((x) => Date.parse(x)).filter((x) => isFinite(x)); if (!ts.length) return null;
  const h = Math.max(0, (nowMs - Math.max(...ts)) / 3600e3); return { h, level: h >= badH ? 2 : h >= warnH ? 1 : 0 };
}
export function ageText(h) { return h < 1 ? "unter 1 Std." : h < 48 ? Math.floor(h) + " Std." : Math.floor(h / 24) + " Tage"; }

/* ============================ Kombi-Rechner ============================ */
/** legs: [{o: Dezimalquote, p?: eigene Wahrscheinlichkeit 0–1}]; margin: Buchmacher-Marge je Einzelwette (z. B. 0.05).
 *  Kombi-Quote = Produkt; Marge multipliziert sich ((1+m)^n − 1, gleiche Marge je Bein angenommen); Eigen-Wahrscheinlichkeit nur bei vollständigen Angaben und unter Unabhängigkeit. */
export function comboCalc(legs, margin = 0.05, stake = 10) {
  const ok = (legs || []).filter((l) => l && isFinite(l.o) && l.o > 1); if (!ok.length) return null;
  const odds = ok.reduce((a, l) => a * l.o, 1), n = ok.length, m = Math.pow(1 + margin, n) - 1; const all = ok.every((l) => isFinite(l.p) && l.p > 0 && l.p < 1);
  const pOwn = all ? ok.reduce((a, l) => a * l.p, 1) : null; const ev = pOwn === null ? null : pOwn * odds - 1;
  return { n, odds, pImpl: 1 / odds, margin: m, marginSingle: margin, pOwn, ev, win: stake * (odds - 1), stake, warnMargin: m > 0.15, warnN: n >= 4 };
}
