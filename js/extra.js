// Zusatzmärkte Fußball: Ecken und Gelbe Karten (Über/Unter) aus Teamwerten, Halbzeitmärkte aus der marktgemischten Ergebnisverteilung.
// Nur Fair-Quoten; eingebaut nur, was der Backtest (tools/extra_markets_backtest.mjs, tools/expert_backtest.mjs) als kalibriert belegt.
// Rein und ohne DOM, damit App, Unit-Tests und Backtest dieselbe Rechnung nutzen.

/** Parameter aus dem Backtest (Ecken: Test-Log-Loss 0,61221 gegen Ligaschnitt 0,61522, Kalibrierfehler 1,3 pp; Gelbe: 0,59280 gegen 0,59582, 0,6 pp; je 7.354 Testspiele) (siehe README „Zusatzmärkte“). k = Schrumpfung zum Ligaschnitt (Spiele), r = Überdispersion der Negativ-Binomialverteilung. */
export const EXTRA = {
  corners: { k: 40, r: 35, lines: [7.5, 8.5, 9.5, 10.5, 11.5, 12.5], minG: 5, cal: 0.013, on: true },
  cards: { k: 40, r: 35, lines: [2.5, 3.5, 4.5, 5.5], minG: 5, cal: 0.006, on: true },
  ht: { s: 0.445, lines: [0.5, 1.5], cal: 0.01, on: true },
};
const lgam = (x) => { // Lanczos
  const c = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
  let y = x, t = x + 5.5; t -= (x + 0.5) * Math.log(t); let s = 1.000000000190015; for (const ci of c) s += ci / ++y; return -t + Math.log(2.5066282746310005 * s / x);
};
/** Wahrscheinlichkeiten 0..max einer Negativ-Binomialverteilung mit Mittel mu und Form r (r = Infinity → Poisson). */
export function nbPmf(mu, r, max = 40) {
  const out = []; if (!(mu > 0)) { out.push(1); for (let i = 1; i <= max; i++) out.push(0); return out; }
  if (!isFinite(r)) { let p = Math.exp(-mu); for (let i = 0; i <= max; i++) { out.push(p); p *= mu / (i + 1); } return out; }
  const q = r / (r + mu); for (let i = 0; i <= max; i++) out.push(Math.exp(lgam(i + r) - lgam(r) - lgam(i + 1) + r * Math.log(q) + i * Math.log(1 - q)));
  return out;
}
export const overP = (pmf, line) => { let s = 0; for (let i = Math.floor(line) + 1; i < pmf.length; i++) s += pmf[i]; return Math.min(1, s); };
/** Teamrate (für/gegen pro Spiel) zum Ligaschnitt geschrumpft und als Faktor relativ zum Ligaschnitt. */
export const factor = (v, g, Lm, k) => ((v * g + Lm * k) / (g + k)) / Lm;
/** Erwartete Anzahl (Ecken oder Gelbe) je Seite. th/ta: {f, a, g} (für, gegen, Spiele). L: {h, a} Ligaschnitt Heim/Gast pro Spiel. */
export function countExp(th, ta, L, k) {
  const Lm = (L.h + L.a) / 2; return { h: L.h * factor(th.f, th.g, Lm, k) * factor(ta.a, ta.g, Lm, k), a: L.a * factor(ta.f, ta.g, Lm, k) * factor(th.a, th.g, Lm, k) };
}
/** Über/Unter-Wahrscheinlichkeiten der Summe (NB mit Mittel = Summe der Seiten). */
export function countMarkets(e, r, lines) { const pmf = nbPmf(e.h + e.a, r, 60); return lines.map((l) => ({ line: l, over: overP(pmf, l) })); }
/** Halbzeit: Poisson je Seite mit s · erwartete Tore (aus der marktgemischten Matrix). Rückgabe {p1x2:[H,X,A], over:{line: p}} */
export function htMarkets(eh, ea, s = EXTRA.ht.s, lines = EXTRA.ht.lines) {
  const ph = nbPmf(eh * s, Infinity, 12), pa = nbPmf(ea * s, Infinity, 12); let H = 0, X = 0, A = 0; const tot = new Array(25).fill(0);
  for (let i = 0; i < ph.length; i++) for (let j = 0; j < pa.length; j++) { const p = ph[i] * pa[j]; if (i > j) H += p; else if (i === j) X += p; else A += p; tot[i + j] += p; }
  const over = {}; for (const l of lines) over[l] = overP(tot, l); return { p1x2: [H, X, A], over };
}

const D1 = (x) => String(x).replace(".", ",");
const expOf = (cells) => { let h = 0, a = 0, s = 0; for (const [x, y, p] of cells) { h += x * p; a += y * p; s += p; } return s > 0 ? { h: h / s, a: a / s } : null; };
/** Zusatzbeine eines Fußballspiels im Format der Expertenliste (nur Fair-Quote, nicht kombinierbar).
 *  o: {key, D: {mix, pure, mkt} Zellen, th/ta: Teamwerte aus fb_team.json, L: Liga aus fb_team.json, nm: {h, a}, rate(p, lo, hard, soft), band (Zuschlag), calib: {corners, cards, ht} Kalibrierfehler} */
export function extraLegs(o) {
  const out = []; const nm = o.nm || { h: "Heim", a: "Gast" }; const band = o.band || 0.02; const cal = o.calib || { corners: EXTRA.corners.cal, cards: EXTRA.cards.cal, ht: EXTRA.ht.cal };
  const push = (id, label, fam, ps, why, c) => { const p = ps[0]; const lo = Math.max(0.001, Math.min(...ps) - band - (c || 0)), hi = Math.min(0.999, Math.max(...ps) + band + (c || 0));
    out.push({ key: o.key, id, label, fam, p, lo, hi, fair: 1 / p, minOdds: 1 / lo, odds: null, edge: null, edgeLo: null, warn: { hard: [], soft: [] }, rating: o.rate(p, lo, false, false), extra: true, why, sp: "fb" }); };
  const L = o.L || {}; const ok = (t) => t && t.g >= EXTRA.corners.minG;
  if (EXTRA.corners.on && ok(o.th) && ok(o.ta) && L.nDet >= 40 && isFinite(o.th.cf) && isFinite(o.ta.cf)) {
    const e = countExp({ f: o.th.cf, a: o.th.ca, g: o.th.g }, { f: o.ta.cf, a: o.ta.ca, g: o.ta.g }, { h: L.chH, a: L.chA }, EXTRA.corners.k);
    const why = `erwartet ${D1((e.h).toFixed(1))} : ${D1((e.a).toFixed(1))} Ecken (Saison: ${nm.h} ${D1(o.th.cf.toFixed(1))} für / ${D1(o.th.ca.toFixed(1))} gegen, ${nm.a} ${D1(o.ta.cf.toFixed(1))} / ${D1(o.ta.ca.toFixed(1))}; zum Ligaschnitt geschrumpft)`;
    for (const m of countMarkets(e, EXTRA.corners.r, EXTRA.corners.lines)) { push(`co:${m.line}:o`, `Über ${D1(m.line)} Ecken`, "Ecken", [m.over], why, cal.corners); push(`co:${m.line}:u`, `Unter ${D1(m.line)} Ecken`, "Ecken", [1 - m.over], why, cal.corners); }
  }
  if (EXTRA.cards.on && ok(o.th) && ok(o.ta) && L.nDet >= 40 && isFinite(o.th.yf) && isFinite(o.ta.yf)) {
    const e = countExp({ f: o.th.yf, a: o.th.ya, g: o.th.g }, { f: o.ta.yf, a: o.ta.ya, g: o.ta.g }, { h: L.yH, a: L.yA }, EXTRA.cards.k);
    const why = `erwartet ${D1((e.h + e.a).toFixed(1))} Gelbe (Saison: ${nm.h} ${D1(o.th.yf.toFixed(1))} je Spiel, Gegner von ${nm.a} sahen ${D1(o.ta.ya.toFixed(1))}; ohne Schiedsrichter-Effekt)`;
    for (const m of countMarkets(e, EXTRA.cards.r, EXTRA.cards.lines)) { push(`yc:${m.line}:o`, `Über ${D1(m.line)} Gelbe Karten`, "Gelbe Karten", [m.over], why, cal.cards); push(`yc:${m.line}:u`, `Unter ${D1(m.line)} Gelbe Karten`, "Gelbe Karten", [1 - m.over], why, cal.cards); }
  }
  if (EXTRA.ht.on && o.D && o.D.mix) {
    const sets = [o.D.mix, o.D.pure, o.D.mkt].filter(Boolean).map(expOf).filter(Boolean).map((e) => htMarkets(e.h, e.a)); const em = expOf(o.D.mix);
    const why = `Halbzeit 1 mit ${Math.round(EXTRA.ht.s * 100)} % der erwarteten Tore (${D1((em.h * EXTRA.ht.s).toFixed(2))} : ${D1((em.a * EXTRA.ht.s).toFixed(2))})`;
    const nmX = [`Halbzeit: ${nm.h} führt`, "Halbzeit: Remis", `Halbzeit: ${nm.a} führt`];
    for (let i = 0; i < 3; i++) push(`ht1x2:${i}`, nmX[i], "Halbzeit", sets.map((s) => s.p1x2[i]), why, cal.ht);
    for (const l of EXTRA.ht.lines) { push(`htou:${l}:o`, `Halbzeit: über ${D1(l)} Tore`, "Halbzeit", sets.map((s) => s.over[l]), why, cal.ht); push(`htou:${l}:u`, `Halbzeit: unter ${D1(l)} Tore`, "Halbzeit", sets.map((s) => 1 - s.over[l]), why, cal.ht); }
  }
  return out;
}
