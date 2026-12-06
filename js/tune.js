// Lernende Feinabstimmung (seit 1.9.0): Modell-Markt-Mischung, Platt-Kalibrierung und NFL-Streuungen werden von der Pipeline täglich
// auf allen bis dahin abgeschlossenen Spielen neu gefittet (pipeline/auto/learn.mjs → data/learn.json und data/auto.json „tune“).
// Die App übernimmt die gelernten Werte; fehlen sie oder sind sie unplausibel, gelten die Standardwerte (Verhalten wie 1.8).
// Belegt mit tools/accuracy.mjs (Walk-forward: Fit nur auf vergangenen Spielen, Neufit alle 28 Tage, Test = letzte 40 % der Tage).
import * as M from "./model.js";

const EPS = 1e-9;
const logit = (p) => Math.log(Math.max(EPS, p) / Math.max(EPS, 1 - p)), sig = (x) => 1 / (1 + Math.exp(-x));
const ll = (p) => -Math.log(Math.max(EPS, p));
/** Standard = Verhalten bis 1.8: Fußball 10 % Modell, keine Platt-Stufe, Über/Unter nur aus dem Modell; NFL Spread 20 %, Total 10 %, Streuung 13,5/13. */
export const TUNE0 = Object.freeze({ fb: { w: 0.1, platt: null, wOu: 1 }, nfl: { wS: 0.2, wT: 0.1, sdW: 13.5, sdM: 13.5, sdT: 13 } });
let T = { fb: { ...TUNE0.fb }, nfl: { ...TUNE0.nfl } }; let SRC = null;
export const tune = () => T; export const tuneSrc = () => SRC;
const inR = (x, lo, hi) => typeof x === "number" && isFinite(x) && x >= lo && x <= hi;
/** Gelernte Werte übernehmen (nur plausible Felder; Rest bleibt Standard). Gibt den wirksamen Stand zurück. */
export function setTune(t) {
  const fb = { ...TUNE0.fb }, nfl = { ...TUNE0.nfl }; SRC = null;
  if (t && t.fb) { const f = t.fb; if (inR(f.w, 0, 1)) fb.w = f.w; if (inR(f.wOu, 0, 1)) fb.wOu = f.wOu;
    if (Array.isArray(f.platt) && f.platt.length === 3 && f.platt.every((x) => Array.isArray(x) && inR(x[0], 0.5, 1.5) && inR(x[1], -0.5, 0.5))) fb.platt = f.platt.map((x) => [x[0], x[1]]); }
  if (t && t.nfl) { const f = t.nfl; if (inR(f.wS, 0, 1)) nfl.wS = f.wS; if (inR(f.wT, 0, 1)) nfl.wT = f.wT; for (const k of ["sdW", "sdM", "sdT"]) if (inR(f[k], 8, 18)) nfl[k] = f[k]; }
  T = { fb, nfl }; if (t && (t.fb || t.nfl)) SRC = { at: t.at || null, nFb: t.fb && t.fb.n, nNfl: t.nfl && t.nfl.n }; return T;
}
export function resetTune() { return setTune(null); }

/* ---------------- Fußball ---------------- */
export const blend3 = (p, mk, w) => p.map((x, i) => w * x + (1 - w) * mk[i]);
export function platt3(q, ab) { if (!ab) return q; const z = q.map((x, k) => sig(ab[k][0] * logit(x) + ab[k][1])); const s = z[0] + z[1] + z[2]; return z.map((x) => x / s); }
/** 1X2 final: w·Modell + (1−w)·Markt, danach Platt je Ausgang (falls gelernt). */
export function applyFb(p, mk, t = T.fb) { return platt3(mk ? blend3(p, mk, t.w) : p, mk ? t.platt : null); }
/** Ziel-Chance für Über (Linie mit Marktpreis): wOu·Modell + (1−wOu)·Markt. */
export const ouTarget = (pModel, pMkt, t = T.fb) => t.wOu * pModel + (1 - t.wOu) * pMkt;
/** Faktor auf beide Lambdas, sodass P(Über L) im (auf q umgewichteten) Gitter dem Ziel entspricht. */
export function lambdaScale(lh, la, rho, q, line, target) {
  if (!(target > 0.02 && target < 0.98)) return 1; const f = (s) => M.overP(M.rescaleGrid(M.grid(lh * s, la * s, rho || 0), q), line);
  let lo = 0.4, hi = 2.2; if (f(lo) > target || f(hi) < target) return 1; for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (f(m) < target) lo = m; else hi = m; } return (lo + hi) / 2;
}
const grid1 = (lo, hi, st, loss) => { let b = lo, bl = Infinity; for (let x = lo; x <= hi + 1e-9; x += st) { const l = loss(x); if (l < bl) { bl = l; b = x; } } return Math.round(b * 1e4) / 1e4; };
/** Fit auf vergangenen Spielen. rows: {p (Modell 1X2), mk (Markt devig), o (0|1|2), po? (Modell Über 2,5), pk? (Markt Über 2,5), y? (1 = über)} */
export function fitFb(rows) {
  const r3 = rows.filter((r) => r.p && r.mk); const out = { n: r3.length, w: TUNE0.fb.w, platt: null, wOu: TUNE0.fb.wOu, nOu: 0 };
  if (r3.length >= 300) out.w = grid1(0, 0.5, 0.025, (w) => r3.reduce((s, r) => s + ll(blend3(r.p, r.mk, w)[r.o]), 0));
  if (r3.length >= 800) { const qs = r3.map((r) => blend3(r.p, r.mk, out.w)); const ab = [];
    for (let k = 0; k < 3; k++) { const z = qs.map((q) => logit(q[k])), y = r3.map((r) => r.o === k); let best = [1, 0], bl = Infinity;
      for (let a = 0.8; a <= 1.2001; a += 0.02) for (let b = -0.2; b <= 0.2001; b += 0.02) { let l = 0; for (let i = 0; i < z.length; i++) { const p = sig(a * z[i] + b); l += ll(y[i] ? p : 1 - p); } if (l < bl) { bl = l; best = [Math.round(a * 100) / 100, Math.round(b * 100) / 100]; } }
      ab.push(best); }
    // Platt nur übernehmen, wenn es auf den Fit-Daten den 3-Wege-Log-Loss wirklich senkt (sonst null)
    const l0 = r3.reduce((s, r, i) => s + ll(qs[i][r.o]), 0), l1 = r3.reduce((s, r, i) => s + ll(platt3(qs[i], ab)[r.o]), 0); out.platt = l1 < l0 - 1e-6 ? ab : null; }
  const ro = rows.filter((r) => r.po > 0 && r.pk > 0 && (r.y === 0 || r.y === 1)); out.nOu = ro.length;
  if (ro.length >= 300) out.wOu = grid1(0, 1, 0.05, (w) => ro.reduce((s, r) => { const p = w * r.po + (1 - w) * r.pk; return s + ll(r.y ? p : 1 - p); }, 0));
  return out;
}

/* ---------------- NFL ---------------- */
/** P(Heimsieg | kein Remis) aus Marge m und Streuung sd. */
export function nflWin(m, sd) { let w = 0, l = 0; for (const o of M.marginPmf(m, sd, true)) { if (o.k > 0) w += o.p; else if (o.k < 0) l += o.p; } return w / Math.max(EPS, w + l); }
const pAbove = (pmf, L) => { let w = 0, l = 0; for (const o of pmf) { if (o.k > L + 1e-9) w += o.p; else if (o.k < L - 1e-9) l += o.p; } return w / Math.max(EPS, w + l); };
/** Fit auf vergangenen Spielen. rows: {elo (Modell-Marge), line (Markt-Marge, Heim positiv), tm (Modell-Total), tot (Markt-Total), hs, as} */
export function fitNfl(rows) {
  const out = { n: rows.length, ...TUNE0.nfl }; if (rows.length < 300) return out;
  const yW = rows.filter((r) => r.hs !== r.as); const mOf = (r, w) => w * r.elo + (1 - w) * r.line, tOf = (r, w) => w * r.tm + (1 - w) * r.tot;
  out.wS = grid1(0, 0.5, 0.05, (w) => yW.reduce((s, r) => { const p = nflWin(mOf(r, w), 13.5); return s + ll(r.hs > r.as ? p : 1 - p); }, 0));
  out.sdW = grid1(9, 16, 0.25, (sd) => yW.reduce((s, r) => { const p = nflWin(mOf(r, out.wS), sd); return s + ll(r.hs > r.as ? p : 1 - p); }, 0));
  // Streuung für Handicap-Beine: Ereignisse Marge > Linie + d (halbe Punkte, d = ±3,5/±7,5) gegen die Ergebnisse
  const off = [-7.5, -3.5, 3.5, 7.5]; out.sdM = grid1(9, 16, 0.25, (sd) => rows.reduce((s, r) => { const pm = M.marginPmf(mOf(r, out.wS), sd, true); let l = 0; for (const d of off) { const L = Math.round(r.line) + d, p = pAbove(pm, L); l += ll(r.hs - r.as > L ? p : 1 - p); } return s + l; }, 0));
  const yT = rows.filter((r) => r.hs + r.as !== r.tot); out.wT = grid1(0, 0.5, 0.05, (w) => yT.reduce((s, r) => { const p = pAbove(M.totPmf(tOf(r, w), 13), r.tot); return s + ll(r.hs + r.as > r.tot ? p : 1 - p); }, 0));
  out.sdT = grid1(9, 16, 0.25, (sd) => rows.reduce((s, r) => { const pt = M.totPmf(tOf(r, out.wT), sd); let l = 0; for (const d of off) { const L = Math.round(r.tot) + d, p = pAbove(pt, L); l += ll(r.hs + r.as > L ? p : 1 - p); } return s + l; }, 0));
  return out;
}
/** Lernzeilen aus nflverse games.csv (geparst): Elo-Marge (Modell), Teamschnitt-Total (Modell), Marktlinien und Ergebnis; ab Saison `from`. */
export function nflTuneRows(G, from = 2019) {
  const gs = G.filter((g) => g.home_score !== "" && g.home_score !== undefined && +g.season >= from - 4).sort((a, b) => (a.gameday < b.gameday ? -1 : a.gameday > b.gameday ? 1 : 0));
  const day = (s) => Date.parse(s + "T00:00:00Z") / 864e5; const ms = gs.map((g) => ({ day: day(g.gameday), h: g.home_team, a: g.away_team, hg: +g.home_score, ag: +g.away_score, odds: [] }));
  const { rows: er } = M.runElo(ms, { k: 20, hfa: 1.9, epp: 25, regress: 1 / 3, sd: 13.5, mov: true }, null); const pp = {}; const out = []; const dec = (a) => (a === "" || a === undefined || !isFinite(+a) ? null : M.decOfAm(+a));
  gs.forEach((g, i) => { const y = +g.season, hs = +g.home_score, as = +g.away_score;
    if (y >= from && g.spread_line !== "" && g.total_line !== "" && isFinite(+g.spread_line) && isFinite(+g.total_line)) { const f = (p) => (p && p.n > 0 ? (p.pf + p.pa) / p.n : 45.2); const ph = pp[y + g.home_team], pa = pp[y + g.away_team]; const wh = ph ? ph.n / (ph.n + 8) : 0, wa = pa ? pa.n / (pa.n + 8) : 0;
      const hm = dec(g.home_moneyline), am = dec(g.away_moneyline), ov = dec(g.over_odds), un = dec(g.under_odds), hsO = dec(g.home_spread_odds), asO = dec(g.away_spread_odds);
      out.push({ season: y, week: +g.week, day: day(g.gameday), line: +g.spread_line, tot: +g.total_line, elo: er[i].spread, tm: 45.2 + (wh * (f(ph) - 45.2) + wa * (f(pa) - 45.2)) / 2, hs, as,
        mlH: hm && am ? M.devigProp([hm, am])[0] : null, ovP: ov && un ? M.devigProp([ov, un])[0] : null, covP: hsO && asO ? M.devigProp([hsO, asO])[0] : null, restH: +g.home_rest || 7, restA: +g.away_rest || 7, neutral: g.location === "Neutral" ? 1 : 0, home_qb_id: g.home_qb_id, away_qb_id: g.away_qb_id, home_team: g.home_team, away_team: g.away_team, wind: g.wind === "" ? null : +g.wind, roof: g.roof }); }
    for (const [t, fo, ag] of [[g.home_team, hs, as], [g.away_team, as, hs]]) { const k = y + t; const o = pp[k] || (pp[k] = { n: 0, pf: 0, pa: 0 }); o.n++; o.pf += fo; o.pa += ag; } });
  return out;
}
