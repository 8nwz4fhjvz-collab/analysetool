// Tippexperte: bewertet je Spiel alle Märkte aus EINER gemeinsamen Verteilung (Fußball: Ergebnismatrix, auf das marktgemischte 1X2
// umgewichtet; NFL: Margin × Total aus der marktgemischten Linie), baut Kombi-Vorschläge, bewertet eigene Scheine und rechnet Tipps ab.
// Rein und ohne DOM, damit unit-testbar und in der Pipeline (Protokoll, Backtest) nutzbar. Schwellen: belegt in tools/expert_backtest.mjs.
import * as M from "./model.js"; import { tune } from "./tune.js";

/** Belegte Einstellungen (Zahlen aus tools/expert_backtest.mjs, siehe README „Tippexperte“). */
export const EXPERT = {
  bandC: 0.02,       // Kalibrierzuschlag des Bands: Backtest-Kalibrierfehler (p ≥ 50 %) Fußball 0,2 pp, NFL 0,5 pp; sichere NFL-Tipps 1,9 pp zu optimistisch (80,0 % vorhergesagt, 78,2 % getroffen)
  safeMin: 0.7,      // „solide“ ab unterer Bandgrenze 70 %: Backtest über alle Märkte (Test) grün 85,6 % getroffen / 85,7 % vorhergesagt (Fußball, n 61.736), NFL 78,2 % / 78,2 % (n 6.022); gelb 63,7 % / 67,2 %, rot 25,9 % / 33,8 %. Untere Spanne 70–80 %: 77,6 % (Fußball) bzw. 78,1 % (NFL) getroffen
  riskMin: 0.5,      // darunter „Finger weg“
  pMax: 0.93,        // Beine über 93 % (Fair-Quote < 1,075) bringen als Kombi-Bein fast nichts
  minEdge: null,     // Value: kein Edge-Fenster mit Gewinn belegt (Fußball Edge ≥ 3 %: ROI −9,2 % Training / −10,3 % Test; NFL Edge ≥ 3 %: −2,4 % / −5,3 %) → „aktuell kein belegbarer Value“
  logMinOdds: 1.2,  // protokollierter „sicherer Tipp“: Fair-Quote ab 1,20 (Standard der Ansicht)
  kelly: 0.25, cap: 0.01, // viertel Kelly, harte Obergrenze 1 % des Budgets
  margin: 0.05, marginSgp: 0.12, // typische Buchmachermarge je Bein; Same-Game-Builder meist deutlich mehr
  nfl: { sdM: 13.5, sdT: 13, std: 1.909 },
};
/** Quotenbänder für höhere als die sicheren Mini-Quoten. Grenzen inkl. unten, exkl. oben. „short“ (unter 1,50) bleibt bei den sicheren Tipps. */
export const BANDS = [
  { id: "mid", l: "Mittel", lo: 1.5, hi: 2.2, hint: "Quote 1,50–2,20" },
  { id: "high", l: "Hoch", lo: 2.2, hi: 4, hint: "Quote 2,20–4,00" },
  { id: "lotto", l: "Lotto", lo: 4, hi: Infinity, hint: "Quote ab 4,00" },
];
export const BAND_OF = Object.fromEntries(BANDS.map((b) => [b.id, b]));
export function bandOf(o) { const x = +o; if (!(x >= 1.5)) return null; return x < 2.2 ? "mid" : x < 4 ? "high" : "lotto"; }
/** Echte Buchmacherquote eines Beins (Bestpreis, sonst Ø); angenommene 1,91 und fehlende Preise zählen nicht. */
export function priceOf(t) { if (!t || t.assumed) return null; const o = t.best > 1 ? t.best : t.odds; return o > 1 ? +o : null; }
/** Alle Ausgänge desselben Marktes (fürs Demarginieren). */
export function marketSiblings(id) {
  const p = String(id).split(":");
  switch (p[0]) {
    case "1x2": return ["1x2:0", "1x2:1", "1x2:2"];
    case "dc": return ["dc:1X", "dc:X2", "dc:12"];
    case "ml": return ["ml:h", "ml:a"];
    case "btts": return ["btts:y", "btts:n"];
    case "ou": return ["ou:" + p[1] + ":o", "ou:" + p[1] + ":u"];
    case "tt": return ["tt:" + p[1] + ":" + p[2] + ":o", "tt:" + p[1] + ":" + p[2] + ":u"];
    case "ah": return ["ah:h:" + p[2], "ah:a:" + (-p[2])];
    default: return [id];
  }
}
/** Marktchance nach proportionalem Demarginieren, wenn alle Seiten einen Preis haben; sonst 1/Quote (mit Marge, strenger). */
export function impliedOf(id, priceById) {
  const sibs = marketSiblings(id); const os = sibs.map((s) => priceById[s]);
  if (sibs.length >= 2 && os.every((x) => x > 1)) { const p = M.devigProp(os); return p[sibs.indexOf(id)]; }
  const o = priceById[id]; return o > 1 ? 1 / o : null;
}
/** Ampel in einem Quotenband: relativ zum Markt, nicht zur 70-/80-%-Schwelle der sicheren Tipps. Grün = Modellchance ≥ demarginierte Marktchance und keine Warnung. */
export function rateBand(t, implied) {
  const hard = t && t.warn && t.warn.hard && t.warn.hard.length > 0; const soft = t && t.warn && t.warn.soft && t.warn.soft.length > 0;
  if (hard) return { k: "weg", l: "Finger weg", t: "r" };
  if (!(implied > 0) || !t) return { k: "riskant", l: "unter Markt", t: "y" };
  if (t.p + 1e-12 >= implied && !soft) return { k: "solide", l: "im Markt", t: "g" };
  return { k: "riskant", l: "unter Markt", t: "y" };
}
const skipBand = (t) => !t || t.extra || t.assumed || /^(co|yc|ht)/.test(t.id || "") || (t.warn && t.warn.hard && t.warn.hard.length);
/** Je Spiel und Band das Bein mit dem höchsten Edge (p·Quote − 1), bei Gleichstand der höheren Modellchance. Nur mit echter Buchmacherquote, ohne harte Warnung, ohne Zusatzmärkte (Ecken/Karten/Halbzeit). */
export function bandPicks(all, o = {}) {
  const want = o.band; const by = { mid: new Map(), high: new Map(), lotto: new Map() };
  const groups = new Map(); for (const t of all || []) { if (!t || !t.key) continue; (groups.get(t.key) || groups.set(t.key, []).get(t.key)).push(t); }
  for (const [, list] of groups) {
    const priceById = {}; for (const t of list) { const pr = priceOf(t); if (pr) priceById[t.id] = pr; }
    const scored = [];
    for (const t of list) {
      if (skipBand(t)) continue; const pr = priceOf(t); const b = bandOf(pr); if (!b) continue;
      const implied = impliedOf(t.id, priceById); const edge = pr * t.p - 1; const bandRating = rateBand(t, implied);
      scored.push({ ...t, band: b, implied, edge, odds: t.odds || pr, bandRating, price: pr });
    }
    for (const b of Object.keys(by)) { const cand = scored.filter((t) => t.band === b); if (!cand.length) continue;
      cand.sort((a, c) => (c.edge - a.edge) || (c.p - a.p) || (c.lo - a.lo)); by[b].set(cand[0].key, cand[0]); }
  }
  const sort = (xs) => xs.sort((a, b) => (b.edge - a.edge) || (b.p - a.p));
  const out = { mid: sort([...by.mid.values()]), high: sort([...by.high.values()]), lotto: sort([...by.lotto.values()]) };
  if (want && out[want]) return out[want];
  return out;
}

/* ============================ Märkte ============================ */
/** Markt-ID → Abrechnung auf das Endergebnis (Heim hg, Gast ag). 1 = gewonnen, 0 = verloren, 0.5 = halb (Linie genau getroffen bei Teilpunkten), null = Einsatz zurück.
 *  IDs: 1x2:0|1|2 · dc:1X|X2|12 · ml:h|a · ah:h|a:Linie · ou:Linie:o|u · tt:h|a:Linie:o|u · btts:y|n */
export function settle(id, hg, ag) {
  let f = SETTLERS.get(id); if (!f) { f = compileSettle(id); SETTLERS.set(id, f); }
  return f(hg, ag);
}
/* Markt-ID einmal zerlegen und als Funktion merken (Tempo: die Bewertung ruft settle tausendfach je Spiel auf, vorher mit String.split je Aufruf). Ergebnis identisch. */
const SETTLERS = new Map();
function compileSettle(id) {
  const p = String(id).split(":"); const cmp = (v) => (Math.abs(v) < 1e-9 ? null : v > 0 ? 1 : 0); let f, k = null; // k: wovon das Ergebnis abhängt: d = Tordifferenz, t = Torsumme, h/a = Tore eines Teams
  switch (p[0]) {
    case "1x2": { const n = +p[1]; k = "d"; f = n === 0 ? (hg, ag) => (hg - ag > 0 ? 1 : 0) : n === 1 ? (hg, ag) => (hg - ag === 0 ? 1 : 0) : (hg, ag) => (hg - ag < 0 ? 1 : 0); break; }
    case "dc": { const n = p[1]; k = "d"; f = n === "1X" ? (hg, ag) => (hg - ag >= 0 ? 1 : 0) : n === "X2" ? (hg, ag) => (hg - ag <= 0 ? 1 : 0) : (hg, ag) => (hg - ag !== 0 ? 1 : 0); break; }
    case "ml": { const h = p[1] === "h"; k = "d"; f = (hg, ag) => { const d = hg - ag; return d === 0 ? null : (h ? d > 0 : d < 0) ? 1 : 0; }; break; }
    case "ah": { const h = p[1] === "h", L = +p[2]; k = "d"; f = (hg, ag) => { const d = hg - ag; return cmp((h ? d : -d) + L); }; break; }
    case "ou": { const L = +p[1], o = p[2] === "o"; k = "t"; f = (hg, ag) => { const r = cmp(hg + ag - L); return r === null ? null : o ? r : 1 - r; }; break; }
    case "tt": { const h = p[1] === "h", L = +p[2], o = p[3] === "o"; k = h ? "h" : "a"; f = (hg, ag) => { const r = cmp((h ? hg : ag) - L); return r === null ? null : o ? r : 1 - r; }; break; }
    case "btts": { const y = p[1] === "y"; f = (hg, ag) => (((hg > 0 && ag > 0) === y) ? 1 : 0); break; }
    default: f = () => null;
  }
  f.kind = k; return f;
}
/** Zellen (Tore Heim, Tore Gast, Wahrscheinlichkeit) einmal je Spiel nach Tordifferenz, Torsumme und Teamtoren zusammenfassen: ein Markt wird dann über wenige Werte statt über alle Zellen summiert. */
const AGG = new WeakMap();
function aggOf(cells) {
  let g = AGG.get(cells); if (g) return g;
  const mk = () => new Map(); const d = mk(), t = mk(), h = mk(), a = mk(); const add = (m, k, p) => m.set(k, (m.get(k) || 0) + p);
  for (let i = 0; i < cells.length; i++) { const c = cells[i]; add(d, c[0] - c[1], c[2]); add(t, c[0] + c[1], c[2]); add(h, c[0], c[2]); add(a, c[1], c[2]); }
  const arr = (m) => [...m.entries()]; g = { d: arr(d), t: arr(t), h: arr(h), a: arr(a) }; AGG.set(cells, g); return g;
}
const fmtL = (x) => M.D(Math.abs(x), 1).replace(/,0$/, "");
const sgn = (x) => (x > 0 ? "+" : x < 0 ? "−" : "±") + fmtL(x);
/** Lesbarer Name einer Markt-ID. nm = {h, a} Teamnamen, sp = "fb" | "nfl". */
export function label(id, nm, sp = "fb") {
  const p = String(id).split(":"); const unit = sp === "nfl" ? "Punkte" : "Tore"; const T = (s) => (s === "h" ? nm.h : nm.a);
  switch (p[0]) {
    case "1x2": return ["Sieg " + nm.h, "Remis", "Sieg " + nm.a][+p[1]];
    case "dc": return { "1X": nm.h + " oder Remis", X2: "Remis oder " + nm.a, 12: "kein Remis" }[p[1]] + " (Doppelte Chance)";
    case "ml": return T(p[1]) + " gewinnt (Sieger)";
    case "ah": return T(p[1]) + " " + sgn(+p[2]) + " (Handicap)";
    case "ou": return (p[2] === "o" ? "Über " : "Unter ") + fmtL(+p[1]) + " " + unit;
    case "tt": return T(p[1]) + " " + (p[3] === "o" ? "über " : "unter ") + fmtL(+p[2]) + " " + unit + " (Teamtotal)";
    case "btts": return p[1] === "y" ? "Beide treffen: ja" : "Beide treffen: nein";
    case "co": return (p[2] === "o" ? "Über " : "Unter ") + fmtL(+p[1]) + " Ecken";
    case "yc": return (p[2] === "o" ? "Über " : "Unter ") + fmtL(+p[1]) + " Karten";
  }
  return id;
}
export const family = (id) => { const f = String(id).split(":")[0]; return f === "1x2" || f === "ml" ? "Sieger" : f === "dc" ? "Doppelte Chance" : f === "ah" ? "Handicap" : f === "ou" ? "Über/Unter" : f === "tt" ? "Teamtotal" : f === "btts" ? "Beide treffen" : f; };
/** Zu welchem Team gehört ein Bein (für Begründung, QB-Status)? "h" | "a" | "both" */
export function sideOf(id) { const p = String(id).split(":"); if (p[0] === "1x2") return +p[1] === 0 ? "h" : +p[1] === 2 ? "a" : "both"; if (p[0] === "dc") return p[1] === "1X" ? "h" : p[1] === "X2" ? "a" : "both"; if (p[0] === "ml" || p[0] === "ah" || p[0] === "tt") return p[1]; return "both"; }

/* ============================ Verteilungen ============================ */
/** Fußball: Zellen [Heimtore, Gasttore, p]; t = Ziel-1X2 (marktgemischt) oder null (reines Modell). */
export function distFb(lh, la, rho, t) {
  let g = M.grid(lh, la, rho || 0); if (t) g = M.rescaleGrid(g, t); const c = [];
  for (let x = 0; x < g.length; x++) for (let y = 0; y < g.length; y++) if (g[x][y] > 0) c.push([x, y, g[x][y]]); return c;
}
/** NFL: Heim-Margin m (Schlüsselzahlen) und Total t unabhängig; Teampunkte = (t ± m)/2. Nur Zellen mit merklicher Masse. */
export function distNfl(m, t, sdM = tune().nfl.sdM, sdT = tune().nfl.sdT) { // gelernte Streuungen (Standard 13,5 / 13)
  const pm = M.marginPmf(m, sdM, true).filter((o) => o.p > 2e-5), pt = M.totPmf(t, sdT).filter((o) => o.p > 2e-5); const c = []; let s = 0;
  for (const a of pm) for (const b of pt) { const p = a.p * b.p; if (p < 1e-8) continue; c.push([(b.k + a.k) / 2, (b.k - a.k) / 2, p]); s += p; }
  return c.map((x) => [x[0], x[1], x[2] / s]);
}
/** Wahrscheinlichkeit, dass ALLE Beine gewinnen (Einsatz-zurück-Ausgänge herausgerechnet, halbe Ausgänge zur Hälfte). */
export function probAll(cells, ids) {
  let w = 0, l = 0;
  if (ids.length === 1) { // Schnellpfad für ein einzelnes Bein (Normalfall): dieselbe Rechnung, über zusammengefasste Werte
    let f = SETTLERS.get(ids[0]); if (!f) { f = compileSettle(ids[0]); SETTLERS.set(ids[0], f); }
    if (f.kind) { const ag = aggOf(cells)[f.kind]; for (let i = 0; i < ag.length; i++) { const v = ag[i][0], pr = ag[i][1]; const s = f.kind === "a" ? f(0, v) : f(v, 0); if (s === null) continue; w += pr * s; l += pr * (1 - s); } }
    else for (let i = 0; i < cells.length; i++) { const c = cells[i]; const s = f(c[0], c[1]); if (s === null) continue; w += c[2] * s; l += c[2] * (1 - s); }
    return w + l > 0 ? w / (w + l) : 0;
  }
  for (const [h, a, p] of cells) { let v = 1, voidAll = true; for (const id of ids) { const s = settle(id, h, a); if (s === null) continue; voidAll = false; v *= s; } if (voidAll) continue; w += p * v; l += p * (1 - v); }
  return w + l > 0 ? w / (w + l) : 0;
}

/* ============================ Kandidaten je Spiel ============================ */
const half = (x) => Math.floor(x) + 0.5;
/** Markt-IDs je Spiel. g = Spiel aus dem Modell, r = Zeile aus topRows. */
export function marketIds(r) {
  const g = r.g, ids = [];
  if (g.sp === "fb") {
    ids.push("1x2:0", "1x2:1", "1x2:2", "dc:1X", "dc:X2", "dc:12", "btts:y", "btts:n");
    const ouL = [0.5, 1.5, 2.5, 3.5, 4.5]; const ahL = [-2.5, -1.5, 1.5, 2.5];
    if (g.oddsMeta && g.oddsMeta.ou && isFinite(+g.oddsMeta.ou.line) && !ouL.includes(+g.oddsMeta.ou.line)) ouL.push(+g.oddsMeta.ou.line);
    if (g.oddsMeta && g.oddsMeta.ah && isFinite(+g.oddsMeta.ah.line)) { const L = +g.oddsMeta.ah.line; if (!ahL.includes(L)) ahL.push(L); if (!ahL.includes(-L) && L !== 0) ahL.push(-L); }
    const ttL = [0.5, 1.5, 2.5]; const mm = g.oddsMeta && g.oddsMeta.m;
    if (mm) for (const id of Object.keys(mm)) { const q = id.split(":"); if (q[0] === "ou" && !ouL.includes(+q[1])) ouL.push(+q[1]); else if (q[0] === "ah" && !ahL.includes(+q[2])) ahL.push(+q[2]); else if (q[0] === "tt" && !ttL.includes(+q[2])) ttL.push(+q[2]); }
    for (const L of ouL) ids.push("ou:" + L + ":o", "ou:" + L + ":u");
    for (const L of ahL) ids.push("ah:h:" + L, "ah:a:" + L);
    for (const L of ttL) ids.push("tt:h:" + L + ":o", "tt:h:" + L + ":u", "tt:a:" + L + ":o", "tt:a:" + L + ":u");
  } else {
    ids.push("ml:h", "ml:a");
    const mk = g.mk !== null && g.mk !== undefined ? g.mk : -r.mg; const lines = new Set();
    if (g.mk !== null && g.mk !== undefined) lines.add(g.mk);
    if (g.oddsMeta && g.oddsMeta.spread && isFinite(+g.oddsMeta.spread.line)) lines.add(+g.oddsMeta.spread.line);
    for (const d of [-10, -7, -4, 4, 7, 10]) lines.add(half(mk + d));
    for (const L of lines) { ids.push("ah:h:" + L, "ah:a:" + -L); }
    const tot = g.tot !== null && g.tot !== undefined ? g.tot : r.exp; const tl = new Set(); if (g.tot !== null && g.tot !== undefined) tl.add(g.tot);
    if (g.oddsMeta && g.oddsMeta.tot && isFinite(+g.oddsMeta.tot.line)) tl.add(+g.oddsMeta.tot.line);
    for (const d of [-10, -7, -4, 4, 7, 10]) tl.add(half(tot + d));
    const mm = g.oddsMeta && g.oddsMeta.m;
    if (mm) for (const id of Object.keys(mm)) { const q = id.split(":"); if (q[0] === "ah" && q[1] === "h" && Math.abs(+q[2] - mk) <= 10) lines.add(+q[2]); if (q[0] === "ou" && Math.abs(+q[1] - tot) <= 10) tl.add(+q[1]); }
    for (const L of lines) { ids.push("ah:h:" + L, "ah:a:" + -L); }
    for (const L of tl) ids.push("ou:" + L + ":o", "ou:" + L + ":u");
    const eh = (r.exp + r.mg) / 2, ea = (r.exp - r.mg) / 2;
    for (const [s, e] of [["h", eh], ["a", ea]]) for (const d of [-7, -3, 3, 7]) { const L = half(e + d); ids.push("tt:" + s + ":" + L + ":o", "tt:" + s + ":" + L + ":u"); }
  }
  return [...new Set(ids)];
}
/** Die drei Verteilungen eines Spiels: gemischt (angezeigt), reines Modell, Markt (wo vorhanden). */
export function dists(r) {
  const g = r.g;
  if (g.sp === "fb") {
    const hasMk = g.odds && g.odds.length === 3 && g.odds.every((x) => x > 1); const mk = hasMk ? M.devigProp(g.odds) : null; const pure = r.praw || null;
    return { mix: distFb(r.lh, r.la, r.rho, r.o), pure: pure ? distFb(r.lh, r.la, r.rho, pure) : null, mkt: mk ? distFb(r.lh, r.la, r.rho, mk) : null };
  }
  const hasMk = g.mk !== null && g.mk !== undefined, hasT = g.tot !== null && g.tot !== undefined;
  const mix = distNfl(r.mg, r.exp); const pure = isFinite(r.mgRaw) && isFinite(r.expRaw) ? distNfl(r.mgRaw, r.expRaw) : null;
  const mkt = hasMk || hasT ? distNfl(hasMk ? -g.mk : r.mg, hasT ? g.tot : r.exp) : null;
  return { mix, pure, mkt };
}
/** Buchmacherquote je Markt, wo bekannt. Fußball: 1X2-Konsens (Median), dazu OU/AH wenn eine Quelle sie liefert. NFL: Moneyline/Spread/Total-Preise (Bovada), sonst Spread/Total auf der Marktlinie mit angenommener Standardquote 1,91. */
export function bookOdds(r, id) {
  const g = r.g, p = String(id).split(":"), meta = g.oddsMeta || {};
  const near = (a, b) => isFinite(a) && isFinite(b) && Math.abs(a - b) < 1e-9;
  const mr = meta.m && p[0] !== "1x2" ? meta.m[id] : null;
  if (mr && mr.length >= 3 && mr[1] > 1) return { o: mr[0], src: mr[3] > 1 ? "Ø aus " + mr[3] + " Anbietern" : mr[2], best: mr[1], bestSrc: mr[2], n: mr[3] || 1 };
  if (g.sp === "fb" && p[0] === "1x2" && g.odds && g.odds.length === 3 && g.odds.every((x) => x > 1)) {
    const i = +p[1]; const rec = { o: g.odds[i], src: g.oddsSrc || (meta.src) || "Ø-Quote" };
    if (meta.best && meta.best[i]) { rec.best = meta.best[i]; rec.bestSrc = (meta.bestSrc && meta.bestSrc[i] && meta.bestSrc[i].join(", ")) || ""; }
    return rec;
  }
  if (g.sp === "fb" && p[0] === "ou" && meta.ou && near(+p[1], +meta.ou.line) && meta.ou.over && meta.ou.under)
    return { o: p[2] === "o" ? +meta.ou.over : +meta.ou.under, src: meta.ou.src || meta.src || "Bovada" };
  if (g.sp === "fb" && p[0] === "ah" && meta.ah && isFinite(+meta.ah.line) && meta.ah.home && meta.ah.away) {
    if (p[1] === "h" && near(+p[2], +meta.ah.line)) return { o: +meta.ah.home, src: meta.ah.src || meta.src || "Bovada" };
    if (p[1] === "a" && near(+p[2], -meta.ah.line)) return { o: +meta.ah.away, src: meta.ah.src || meta.src || "Bovada" };
  }
  if (g.sp === "nfl" && p[0] === "ml" && meta.ml && meta.ml.home && meta.ml.away)
    return { o: p[1] === "h" ? +meta.ml.home : +meta.ml.away, src: meta.src || "Bovada" };
  if (g.sp === "nfl" && p[0] === "ah") {
    if (meta.spread && meta.spread.home && meta.spread.away && near(p[1] === "h" ? +p[2] : -p[2], +meta.spread.line))
      return { o: p[1] === "h" ? +meta.spread.home : +meta.spread.away, src: meta.src || "Bovada" };
    if (g.mk !== null && g.mk !== undefined && near(p[1] === "h" ? +p[2] : -p[2], g.mk))
      return { o: EXPERT.nfl.std, src: "Standardquote 1,91 angenommen (Linie vom Markt, Preis nicht)", assumed: true };
  }
  if (g.sp === "nfl" && p[0] === "ou") {
    if (meta.tot && meta.tot.over && meta.tot.under && near(+p[1], +meta.tot.line))
      return { o: p[2] === "o" ? +meta.tot.over : +meta.tot.under, src: meta.src || "Bovada" };
    if (g.tot !== null && g.tot !== undefined && near(+p[1], g.tot))
      return { o: EXPERT.nfl.std, src: "Standardquote 1,91 angenommen (Linie vom Markt, Preis nicht)", assumed: true };
  }
  return null;
}
/** Darstellung der Buchmacherquote zu einem Bein: {k: ok|low|asm|none, o, src, text}. ok = Bestpreis ≥ „lohnt ab“ (nur dann rechnerisch Value), low = darunter, asm = Preis nur angenommen, none = keine Quote. */
export function bookView(t) {
  if (!t || !t.odds || !(t.odds > 1)) return { k: "none", o: null, src: "", text: "– keine Quote" };
  if (t.assumed) return { k: "asm", o: t.odds, src: "", text: "≈ " + M.D(t.odds, 2) + " angenommen" };
  const price = t.best && t.best > 1 ? t.best : t.odds; const src = (t.best && t.best > 1 ? t.bestSrc : "") || t.oddsSrc || "";
  const ok = isFinite(t.minOdds) && price >= t.minOdds - 1e-9; const mark = t.approx ? "≈ " : "";
  return { k: ok ? "ok" : "low", o: price, src, text: "Buchmacher " + mark + M.D(price, 2) + (src ? " (" + src + ")" : ""), ok, approx: !!t.approx };
}
/** Bein „Spitzentipp“ einer Modellzeile (Fußball 1X2-Favorit, NFL Sieger) samt Buchmacherquote. */
export function topBook(r) {
  if (!r || !r.o) return null; const g = r.g; const id = g.sp === "fb" ? "1x2:" + r.o.indexOf(Math.max(...r.o)) : (r.o[0] >= r.o[1] ? "ml:h" : "ml:a");
  const bo = bookOdds(r, id); const lo = Math.max(0.001, r.pTop - EXPERT.bandC);
  return bookView({ odds: bo ? bo.o : null, best: bo ? bo.best : null, bestSrc: bo ? bo.bestSrc : "", oddsSrc: bo ? bo.src : "", assumed: !!(bo && bo.assumed), minOdds: 1 / lo });
}
/** Sicherheit und Einstufung eines Beins. */
export function rate(p, lo, warnHard, warnSoft) {
  if (warnHard || lo < EXPERT.riskMin) return { k: "weg", l: "Finger weg", t: "r" };
  if (lo >= EXPERT.safeMin && !warnSoft) return { k: "solide", l: "solide", t: "g" };
  return { k: "riskant", l: "riskant", t: "y" };
}
/** Warnungen eines Spiels für einen Markt (aus den Modellzeilen). Rückgabe {hard: [], soft: []} */
export function warnsFor(r, id, ctx = {}) {
  const hard = [], soft = []; const fam = String(id).split(":")[0]; const side = sideOf(id); const w = r.warn || [];
  if (r.g.sp === "fb") {
    for (const x of w) { if (x.indexOf("kein Rating") === 0) hard.push(x); else if (x.indexOf("dünn") === 0) soft.push("dünne Daten (" + x.replace(/^dünn: /, "") + ")"); else if (x === "ligenübergreifend") soft.push("ligenübergreifend (Teams aus verschiedenen Ligen)"); }
    if (!r.g.odds) soft.push("keine Buchmacherquote: nur reines Modell, nicht mit dem Markt abgeglichen");
  } else {
    const spreadish = fam === "ml" || fam === "ah" || fam === "tt", totalish = fam === "ou" || fam === "tt";
    if (spreadish && r.dSp !== undefined && Math.abs(r.dSp) > 3) soft.push("Modellabweichung Spread " + M.D(Math.abs(r.dSp), 1) + " Pkt.");
    if (totalish && r.dTot !== undefined && Math.abs(r.dTot) > 4) soft.push("Modellabweichung Total " + M.D(Math.abs(r.dTot), 1) + " Pkt.");
    const qb = ctx.qb || {}; for (const s of ["h", "a"]) { const q = qb[s]; if (!q) continue; const rel = side === s || side === "both" && (fam === "ou" || fam === "tt"); if (q.p >= 0.5 && rel) hard.push("QB " + (q.name || "") + " fällt wahrscheinlich aus"); else if (q.p > 0 && rel) soft.push("QB-Status unklar" + (q.name ? " (" + q.name + ")" : "")); }
    for (const x of w) { if (/^Wind/.test(x) && totalish) soft.push(x.split(":")[0]); if (/^(Kälte|Niederschlag)/.test(x) && totalish) soft.push(x.split(":")[0] + " (kein belegter Effekt)"); if (/^K\.-o\.-Spiel/.test(x)) soft.push("K.-o.-Spiel"); if (/^Neutraler Platz/.test(x) && spreadish) soft.push("neutraler Platz"); }
    if (r.g.mk === null || r.g.mk === undefined) soft.push("keine Marktlinie: reines Modell");
  }
  return { hard, soft };
}
/** Alle Märkte eines Spiels bewerten. ctx: {nm:{h,a}, qb:{h,a}, n: Stichprobe (Spiele je Team, min)} */
export function evalGame(r, ctx = {}, D = dists(r)) { const nm = ctx.nm || { h: r.g.h, a: r.g.a }; const out = [];
  for (const id of marketIds(r)) {
    const p = probAll(D.mix, [id]); const ps = [p]; const pPure = D.pure ? probAll(D.pure, [id]) : null; const pMkt = D.mkt ? probAll(D.mkt, [id]) : null;
    if (pPure !== null) ps.push(pPure); if (pMkt !== null) ps.push(pMkt);
    const lo = Math.max(0.001, Math.min(...ps) - EXPERT.bandC), hi = Math.min(0.999, Math.max(...ps) + EXPERT.bandC);
    const bo = bookOdds(r, id); const wv = warnsFor(r, id, ctx); const rt = rate(p, lo, wv.hard.length > 0, wv.soft.length > 0);
    const pp = id.split(":"); const alt = r.g.sp === "nfl" && ((pp[0] === "ah" && !(r.g.mk !== null && r.g.mk !== undefined && Math.abs((pp[1] === "h" ? +pp[2] : -pp[2]) - r.g.mk) < 1e-9)) || (pp[0] === "ou" && !(r.g.tot !== null && r.g.tot !== undefined && Math.abs(+pp[1] - r.g.tot) < 1e-9)));
    out.push({ key: ctx.key, id, label: label(id, nm, r.g.sp), fam: family(id), alt, p, pPure, pMkt, lo, hi, fair: 1 / p, minOdds: 1 / lo, odds: bo ? bo.o : null, oddsSrc: bo ? bo.src : null, assumed: !!(bo && bo.assumed), best: bo && bo.best ? bo.best : null, bestSrc: bo && bo.bestSrc ? bo.bestSrc : null, edge: bo ? p * bo.o - 1 : null, edgeLo: bo ? lo * bo.o - 1 : null, warn: wv, rating: rt, n: ctx.n || null, sp: r.g.sp });
  }
  return out;
}
/** Sichere Tipps: je Spiel das Bein mit der höchsten unteren Bandgrenze im brauchbaren Quotenbereich (Fair-Quote ≥ 1/pMax). */
export function safePicks(all, o = {}) {
  const pMax = o.pMax || EXPERT.pMax; const best = new Map();
  for (const t of all) { if (t.p > pMax || t.rating.k === "weg") continue; const b = best.get(t.key); if (!b || t.lo > b.lo) best.set(t.key, t); }
  const rk = { solide: 0, riskant: 1, weg: 2 }; return [...best.values()].sort((a, b) => rk[a.rating.k] - rk[b.rating.k] || b.lo - a.lo);
}
/** Value-Kandidaten: nur mit Buchmacherquote und nur, wenn ein Edge-Fenster belegt ist (EXPERT.minEdge). Sonst leere Liste + Beobachtungsliste. */
export function valuePicks(all, o = {}) {
  const minEdge = o.minEdge !== undefined ? o.minEdge : EXPERT.minEdge; const withOdds = all.filter((t) => t.odds && t.edge !== null);
  const watch = withOdds.filter((t) => t.edge > 0).sort((a, b) => b.edge - a.edge);
  return { proven: minEdge !== null, picks: minEdge === null ? [] : withOdds.filter((t) => t.edgeLo >= minEdge && t.rating.k !== "weg").sort((a, b) => b.edgeLo - a.edgeLo), watch };
}

/* ============================ Kombis und Einsatz ============================ */
/** Einsatz nach Kelly: f = (p·o − 1)/(o − 1) mit der unteren Bandgrenze; Bruchteil und harte Obergrenze. 0, wenn kein Vorteil. */
export function stake(pLo, odds, budget, o = {}) {
  const k = o.kelly || EXPERT.kelly, cap = o.cap || EXPERT.cap; if (!(odds > 1) || !(pLo > 0)) return { f: 0, eur: 0, full: 0, capped: false };
  const full = (pLo * odds - 1) / (odds - 1); if (full <= 0) return { f: 0, eur: 0, full, capped: false };
  const f = Math.min(cap, full * k); return { f, eur: budget > 0 ? Math.floor(budget * f * 100) / 100 : null, full, capped: full * k > cap };
}
/** Schein bewerten. legs: [{key, id, p, lo, hi, cells?: {mix, pure, mkt}, odds?}]; Beine desselben Spiels werden gemeinsam (korreliert) aus der Verteilung gerechnet.
 *  o.totalOdds = Gesamtquote vom Buchmacher (Same-Game-Builder), sonst Produkt der Einzelquoten. */
export function slipEval(legs, o = {}) {
  if (!legs.length) return null; const groups = new Map(); for (const l of legs) { if (!groups.has(l.key)) groups.set(l.key, []); groups.get(l.key).push(l); }
  let P = 1, Plo = 1, Phi = 1, Pind = 1; const parts = [];
  for (const [key, ls] of groups) {
    const ids = ls.map((l) => l.id); const ind = ls.reduce((a, l) => a * l.p, 1); let pj = ind, lo = ls.reduce((a, l) => a * l.lo, 1), hi = ls.reduce((a, l) => a * l.hi, 1);
    if (ls.length > 1 && ls[0].cells) { const c = ls[0].cells; const js = [probAll(c.mix, ids)]; pj = js[0]; if (c.pure) js.push(probAll(c.pure, ids)); if (c.mkt) js.push(probAll(c.mkt, ids)); lo = Math.max(0, Math.min(...js) - EXPERT.bandC); hi = Math.min(1, Math.max(...js) + EXPERT.bandC); }
    parts.push({ key, n: ls.length, p: pj, ind, corr: ls.length > 1 ? pj / Math.max(1e-9, ind) : 1 }); P *= pj; Plo *= lo; Phi *= hi; Pind *= ind;
  }
  const sgp = parts.some((x) => x.n > 1); const allOdds = legs.every((l) => l.odds > 1); const prodOdds = allOdds ? legs.reduce((a, l) => a * l.odds, 1) : null;
  const odds = o.totalOdds > 1 ? o.totalOdds : prodOdds; const fair = 1 / P;
  const ev = odds ? P * odds - 1 : null, evLo = odds ? Plo * odds - 1 : null; const marginEst = odds ? fair / odds - 1 : null; const mTyp = Math.pow(1 + (sgp ? EXPERT.marginSgp : EXPERT.margin), legs.length) - 1;
  const st = odds ? stake(Plo, odds, o.budget || 0) : { f: 0, eur: 0, full: 0 };
  const weakest = legs.slice().sort((a, b) => a.lo - b.lo)[0];
  return { n: legs.length, games: groups.size, P, Plo, Phi, Pind, parts, sgp, fair, odds, prodOdds, ev, evLo, marginEst, mTyp, stake: st, weakest, warnN: legs.length > 5 };
}
/** Kombi-Vorschläge aus sicheren Tipps (je Spiel ein Bein): 2er bis 5er aus den sichersten, dazu ein Same-Game-Builder aus dem stärksten Spiel. */
export function suggestSlips(safe, allByKey = new Map(), cellsByKey = new Map(), o = {}) {
  const pool = safe.filter((t) => t.rating.k === "solide"); const out = [];
  for (let n = 2; n <= Math.min(5, pool.length); n++) { const legs = pool.slice(0, n).map((t) => ({ ...t, cells: cellsByKey.get(t.key) })); out.push({ kind: n + "er-Kombi", legs, ev: slipEval(legs, o) }); }
  // Same-Game-Builder: im Spiel mit dem sichersten Bein zwei bis drei Beine aus verschiedenen Märkten, gemeinsam gerechnet
  const top = pool[0]; if (top && allByKey.has(top.key)) { const fams = new Set([top.fam]); const legs = [top]; for (const t of allByKey.get(top.key).filter((x) => x.p <= EXPERT.pMax && x.rating.k === "solide").sort((a, b) => b.lo - a.lo)) { if (legs.length >= 3) break; if (fams.has(t.fam)) continue; fams.add(t.fam); legs.push(t); }
    if (legs.length >= 2) { const L = legs.map((t) => ({ ...t, cells: cellsByKey.get(t.key) })); out.push({ kind: "Same-Game-Builder", legs: L, ev: slipEval(L, o) }); } }
  return out;
}

/* ============================ Protokoll und Zeugnis ============================ */
/** Tipps eines Spiels fürs Protokoll (kompakt). */
export function logTips(all, safe, val) {
  const key = all[0] && all[0].key; const tips = []; const seen = new Set();
  const push = (m, t, extra) => { if (!t || seen.has(t.id)) return; seen.add(t.id);
    tips.push({ m, id: t.id, p: r4(t.p), lo: r4(t.lo), hi: r4(t.hi), r: (extra && extra.r) || (t.bandRating && t.bandRating.k) || t.rating.k, o: (t.price || t.odds) || null, oa: t.assumed || undefined, os: t.oddsSrc || t.bestSrc || undefined, ip: extra && extra.ip != null ? r4(extra.ip) : (t.implied != null ? r4(t.implied) : undefined) }); };
  const s = (safe || []).find((t) => t.key === key); if (s) push("safe", s);
  for (const v of (val && val.picks || []).filter((t) => t.key === key).slice(0, 1)) push("value", v);
  const bp = bandPicks(all); for (const b of BANDS) { const t = (bp[b.id] || []).find((x) => x.key === key) || (bp[b.id] || [])[0]; if (t && t.key === key) push(b.id, t, { r: t.bandRating.k, ip: t.implied }); }
  return tips;
}
const r4 = (x) => Math.round(x * 1e4) / 1e4;
/** Einheiten-Gewinn bei 1 Einsatz: Treffer o−1, Fehlschlag −1, halber Treffer (o−1)/2 − 0,5; ohne Quote oder ohne Abrechnung null. */
export function tipPnl(y, o) {
  if (y === null || y === undefined || !(o > 1)) return null;
  if (y === 1) return o - 1;
  if (y === 0.5) return (o - 1) / 2 - 0.5;
  return -1;
}
const predOpen = (p) => p && p.ex && p.ex.tips && p.ex.tips.length && (p.hg === undefined || p.hg === null);
const tipTitle = (p) => { const hn = p.hn || p.h || "Heim", an = p.an || p.a || "Gast"; return p.sp === "nfl" ? an + " @ " + hn : hn + " – " + an; };
const tipSrc = (t, p) => t.os || t.src || (t.oa ? "" : (/^(1x2|ml):/.test(t.id || "") ? (p.oddsSrc || "") : "")) || "";
/** Alle protokollierten Experten-Tipps. Abrechnung wie report(): n.V. im Fußball nur 1X2/Doppelte Chance (90 Min. = Remis), Push (settle = null) als voided, nicht in n/Treffer/ROI. Neueste zuerst. */
export function listTips(preds) {
  const settled = [], open = [], voided = [];
  for (const p of preds || []) {
    if (!p.ex || !p.ex.tips || !p.ex.tips.length) continue;
    const pending = predOpen(p); const nm = { h: p.hn || p.h || "Heim", a: p.an || p.a || "Gast" };
    for (const t of p.ex.tips) {
      const rec = { key: p.key, sp: p.sp, ts: p.ts, day: (p.ts || "").slice(0, 10), hn: nm.h, an: nm.a, title: tipTitle(p), comp: p.comp || "", result: p.result || null, hg: pending ? null : p.hg, ag: pending ? null : p.ag, et: !!p.et,
        id: t.id, m: t.m, r: t.r, p: t.p, lo: t.lo, hi: t.hi, o: t.o > 1 ? t.o : null, oa: !!t.oa, src: tipSrc(t, p), label: label(t.id, nm, p.sp) };
      if (pending) { open.push(rec); continue; }
      if (rec.result == null && p.hg !== undefined && p.hg !== null) rec.result = p.hg + ":" + p.ag;
      let y, why = "";
      if (p.et && p.sp === "fb") {
        const f = String(t.id).split(":")[0];
        if (f === "1x2" || f === "dc") { y = settle(t.id, 0, 0); why = "90 Min. als Remis (n.V.)"; }
        else { voided.push({ ...rec, y: null, skip: "n.V.: nur 1X2 und Doppelte Chance zählen", pnl: null }); continue; }
      } else y = settle(t.id, p.hg, p.ag);
      if (y === null) { voided.push({ ...rec, y: null, skip: "Push", pnl: 0 }); continue; }
      settled.push({ ...rec, y, why, pnl: tipPnl(y, rec.o) });
    }
  }
  const byTs = (a, b) => (a.ts < b.ts ? 1 : a.ts > b.ts ? -1 : (a.key || "").localeCompare(b.key || "") || String(a.id).localeCompare(String(b.id)));
  settled.sort(byTs); open.sort(byTs); voided.sort(byTs);
  return { settled, open, voided };
}
/** Kalendertag minus n Tage (YYYY-MM-DD, rein kalendarisch). */
export function dayShift(day, n) {
  const [y, m, d] = String(day).split("-").map(Number); const dt = new Date(Date.UTC(y, m - 1, d + n));
  return dt.getUTCFullYear() + "-" + String(dt.getUTCMonth() + 1).padStart(2, "0") + "-" + String(dt.getUTCDate()).padStart(2, "0");
}
/** Filter der Tippliste. o: {sp, tier, range, hit}; today = Berliner Kalendertag. Range: heute | 7 | alle. Tier: alle | solide | riskant | value (wie die Aggregattabelle: solide/riskant nur aus sicheren Tipps). */
export function filterTips(rows, o = {}, today) {
  const sp = o.sp || "alle", tier = o.tier || "alle", range = o.range || "alle", hit = o.hit || "alle", band = o.band || "alle";
  const from = range === "7" && today ? dayShift(today, -6) : null;
  return (rows || []).filter((r) => {
    if (sp !== "alle" && r.sp !== sp) return false;
    if (band !== "alle" && r.m !== band) return false;
    if (tier === "value" && r.m !== "value") return false;
    if ((tier === "solide" || tier === "riskant") && (r.m !== "safe" || r.r !== tier)) return false;
    if (range === "heute" && r.day !== today) return false;
    if (from && r.day < from) return false;
    if (hit === "treffer" && r.y !== 1) return false;
    if (hit === "fehlschlag" && r.y !== 0) return false;
    return true;
  });
}
/** Kennzahlen einer Tippmenge: dieselben Formeln wie in der Aggregattabelle (n, Treffer, erwartet, Brier, ROI bei 1 Einheit je Tipp mit Quote). */
export function reportAgg(rs) {
  const n = (rs || []).length; if (!n) return { n: 0 };
  const hit = rs.reduce((a, r) => a + r.y, 0) / n; const pm = rs.reduce((a, r) => a + r.p, 0) / n; const brier = rs.reduce((a, r) => a + (r.p - r.y) ** 2, 0) / n; const ll = rs.reduce((a, r) => a - (r.y * Math.log(Math.max(1e-9, r.p)) + (1 - r.y) * Math.log(Math.max(1e-9, 1 - r.p))), 0) / n;
  const bets = rs.filter((r) => r.o > 1); const pnl = bets.reduce((a, r) => a + (r.y === 1 ? r.o - 1 : r.y === 0.5 ? (r.o - 1) / 2 - 0.5 : -1) * 1, 0);
  return { n, hit, pm, brier, ll, wl: M.wilson(Math.round(hit * n), n), nBets: bets.length, roi: bets.length ? pnl / bets.length : null, assumed: bets.some((r) => r.oa), pnl };
}
/** Zeugnis aus abgerechneten Prognosen (predlog, Feld ex.tips; Ergebnis hg/ag). Verlängerung im Fußball: nur 1X2/Doppelte Chance (90 Min. = Remis) zählen. */
export function report(preds) {
  const { settled: rows, open, voided } = listTips(preds);
  const safe = rows.filter((r) => r.m === "safe"), val = rows.filter((r) => r.m === "value");
  // Tages-3er: die drei sichersten (höchste untere Bandgrenze) „soliden“ Tipps eines Tages als virtuelle Kombi
  const byDay = {}; for (const r of safe.filter((x) => x.r === "solide")) (byDay[r.day] = byDay[r.day] || []).push(r);
  const combos = Object.values(byDay).filter((a) => a.length >= 3).map((a) => { const c = a.sort((x, y) => y.lo - x.lo).slice(0, 3); return { p: c.reduce((s, x) => s * x.p, 1), y: c.every((x) => x.y === 1) ? 1 : 0 }; });
  return { all: reportAgg(rows), safe: reportAgg(safe), solide: reportAgg(safe.filter((r) => r.r === "solide")), riskant: reportAgg(safe.filter((r) => r.r === "riskant")), value: reportAgg(val), mid: reportAgg(rows.filter((r) => r.m === "mid")), high: reportAgg(rows.filter((r) => r.m === "high")), lotto: reportAgg(rows.filter((r) => r.m === "lotto")), fb: reportAgg(rows.filter((r) => r.sp === "fb")), nfl: reportAgg(rows.filter((r) => r.sp === "nfl")), combo3: { n: combos.length, hit: combos.length ? combos.reduce((a, c) => a + c.y, 0) / combos.length : null, pm: combos.length ? combos.reduce((a, c) => a + c.p, 0) / combos.length : null }, open: (preds || []).filter(predOpen).length, rows, openRows: open, voided };
}
/** Kalibrierung je 10-%-Klasse: [{lo, hi, n, pm, hit}] */
export function calibBins(rows, edges = [0.5, 0.6, 0.7, 0.8, 0.9, 1.0001]) {
  const out = []; for (let i = 0; i < edges.length - 1; i++) { const rs = rows.filter((r) => r.p >= edges[i] && r.p < edges[i + 1]); if (!rs.length) continue; out.push({ lo: edges[i], hi: Math.min(1, edges[i + 1]), n: rs.length, pm: rs.reduce((a, r) => a + r.p, 0) / rs.length, hit: rs.reduce((a, r) => a + r.y, 0) / rs.length }); }
  return out;
}

/* ============================ Gesamtsuche ============================ */
/** Alle Spiele ab heute bewerten. o: {today, keyOf(g), nm(g), qbOf(g), nOf(g)}. Rückgabe {all, byKey, cells, rowOf} */
export function analyzeAll(rows, o) {
  const all = [], byKey = new Map(), cells = new Map(), rowOf = new Map(); const memo = o.memo || null;
  for (const r of rows) { if (o.today && r.g.ts.slice(0, 10) < o.today) continue; if (o.notStarted && !o.notStarted(r.g)) continue; const key = o.keyOf(r.g);
    const m = analyzeOne(r, key, o, memo); byKey.set(key, m.tips); cells.set(key, m.D); rowOf.set(key, r); all.push(...m.tips); }
  return { all, byKey, cells, rowOf };
}
/** Ein Spiel bewerten; mit memo (WeakMap je Zeile) wird das Ergebnis gemerkt, damit die Vorberechnung im Leerlauf später nichts doppelt rechnet. */
export function analyzeOne(r, key, o, memo) {
  let m = memo && memo.get(r); if (m && m.key === key) return m;
  const D = dists(r); m = { key, D, tips: evalGame(r, { key, nm: o.nm(r.g), qb: o.qbOf ? o.qbOf(r.g) : null, n: o.nOf ? o.nOf(r.g) : null }, D) }; if (memo) memo.set(r, m); return m;
}
/** Puffer eines Beins zur fairen Erwartung (Tore/Punkte): positiv = Erwartung liegt auf der richtigen Seite der Linie. null, wenn nicht sinnvoll. */
export function buffer(r, id) {
  const p = String(id).split(":"); const fb = r.g.sp === "fb"; const m = fb ? r.lh - r.la : r.mg, t = fb ? r.lh + r.la : r.exp; const eh = fb ? r.lh : (r.exp + r.mg) / 2, ea = fb ? r.la : (r.exp - r.mg) / 2;
  if (p[0] === "ah") return (p[1] === "h" ? m : -m) + +p[2];
  if (p[0] === "ou") return p[2] === "o" ? t - +p[1] : +p[1] - t;
  if (p[0] === "tt") { const e = p[1] === "h" ? eh : ea; return p[3] === "o" ? e - +p[2] : +p[2] - e; }
  if (p[0] === "ml" || p[0] === "1x2" && p[1] !== "1") return (p[1] === "h" || p[1] === "0" ? m : -m);
  return null;
}
/** Begründung NFL aus dem Teamvergleich (nflcmp.buildCompare). */
export function reasonNfl(t, r, cmp, o = {}) {
  const parts = []; const nm = o.nm || { h: r.g.h, a: r.g.a }; const side = sideOf(t.id), opp = side === "h" ? "a" : "h"; const f = t.id.split(":")[0];
  const row = (id) => { if (!cmp) return null; for (const g of cmp.groups) for (const x of g.rows) if (x.id === id) return x; return null; };
  const rk = (id, s) => { const x = row(id); return x && x[s].rank ? "#" + x[s].rank[0] : null; }; const tx = (id, s) => { const x = row(id); return x ? x[s].txt : null; };
  const b = buffer(r, t.id); if (b !== null && f !== "ml") parts.push("Puffer zur fairen Linie " + M.SG(b, 1) + " Pkt.");
  if (f === "ml" || f === "ah" || f === "tt") { const sd = side === "both" ? "h" : side, od = sd === "h" ? "a" : "h";
    const o1 = rk("pf", sd), d1 = rk("pa", od); if (o1 && d1) parts.push("Offense " + nm[sd] + " " + o1 + " gegen Defense " + nm[od] + " " + d1);
    const e1 = rk("epao", sd), e2 = rk("epad", od); if (e1 && e2) parts.push("EPA/Play " + e1 + " gegen zugelassen " + e2);
    if (f !== "tt") { const el = tx("elo", sd), el2 = tx("elo", od); if (el && el2) parts.push("Elo " + el + " zu " + el2); const fm = tx("form", sd); if (fm) parts.push("Form " + nm[sd] + " " + fm); } }
  if (f === "ou" || f === "tt") { const a = tx("tot", "h"), c = tx("tot", "a"); if (a && c) parts.push("Gesamtpunkte/Spiel " + a + " und " + c); }
  if ((f === "ou" || f === "tt") && o.wx && isFinite(o.wx[0]) && o.wx[0] > 8) parts.push("Wind " + M.D(o.wx[0], 0) + " mph");
  if ((f === "ou" || f === "tt") && (r.g.roof === "dome" || r.g.roof === "closed")) parts.push("Halle");
  if (r.g.mk !== null && r.g.mk !== undefined && (f === "ah" || f === "ml")) parts.push("Marktlinie " + nm.h + " " + M.SG(r.g.mk, 1));
  if (r.g.tot !== null && r.g.tot !== undefined && f === "ou") parts.push("Markt-Total " + M.D(r.g.tot, 1));
  return parts.slice(0, 4).join(" · ");
}
/** Begründung Fußball: Angriffs-/Abwehr-Ränge in der Liga (Modellstärken), erwartete Tore, Form und Ausfälle aus den Auto-Faktoren. */
export function reasonFb(t, r, o = {}) {
  const parts = []; const nm = o.nm || { h: r.g.h, a: r.g.a }; const side = sideOf(t.id); const f = t.id.split(":")[0]; const rk = o.rk || {};
  const b = buffer(r, t.id); if (b !== null && (f === "ah" || f === "ou" || f === "tt")) parts.push("Puffer zur Erwartung " + M.SG(b, 1) + " Tore");
  parts.push("erwartet " + M.D(r.lh, 1) + " : " + M.D(r.la, 1) + " Tore");
  if (side === "h" || side === "a") { const od = side === "h" ? "a" : "h"; if (rk[side] && rk[od] && rk[side].att && rk[od].def) parts.push("Angriff " + nm[side] + " Rang " + rk[side].att + " gegen Abwehr " + nm[od] + " Rang " + rk[od].def + (rk[side].n ? " (von " + rk[side].n + ")" : "")); }
  else if (rk.h && rk.a && rk.h.att && rk.a.att) parts.push("Angriffsränge " + rk.h.att + " und " + rk.a.att + (f === "ou" || f === "btts" ? ", Abwehrränge " + rk.h.def + " und " + rk.a.def : ""));
  const fx = o.fx || {}; if (isFinite(fx.form_h) && isFinite(fx.form_a) && (Math.abs(fx.form_h) >= 0.5 || Math.abs(fx.form_a) >= 0.5)) parts.push("Form " + M.SG(fx.form_h, 1) + " zu " + M.SG(fx.form_a, 1));
  const ab = (s) => (+fx["absA_" + s] || 0) + (+fx["absD_" + s] || 0) + (+fx["gk_" + s] || 0) + (+fx["susp_" + s] || 0); if (ab("h") || ab("a")) parts.push("Ausfälle " + nm.h + " " + ab("h") + ", " + nm.a + " " + ab("a"));
  const th = o.ft && o.ft.h, ta = o.ft && o.ft.a; const pc = (x) => Math.round(x * 100) + " %"; const fin = (x) => typeof x === "number" && isFinite(x);
  if (th && ta) {
    if ((side === "h" || side === "a") && f !== "tt") { const me = side === "h" ? th : ta, op = side === "h" ? ta : th; if (fin(me.pos) && fin(op.pos) && me.lg === op.lg) parts.push("Tabelle " + me.pos + ". gegen " + op.pos + "."); if (fin(me.xgf) && fin(op.xgf)) parts.push("xG-Differenz " + M.SG(me.xgf - me.xga, 1) + " zu " + M.SG(op.xgf - op.xga, 1)); }
    if (f === "ou" && fin(th.o25) && fin(ta.o25)) parts.push("Saison über 2,5: " + pc(th.o25) + " und " + pc(ta.o25));
    if (f === "btts" && fin(th.btts) && fin(ta.btts)) parts.push("beide trafen: " + pc(th.btts) + " und " + pc(ta.btts));
    if (f === "tt") { const me = side === "h" ? th : ta, op = side === "h" ? ta : th; if (fin(me.gf) && fin(op.ga)) parts.push("Tore " + M.D(me.gf, 1) + " je Spiel, Gegner kassiert " + M.D(op.ga, 1)); }
  }
  return parts.slice(0, 5).join(" · ");
}
/** Fazit eines Scheins in Klartext (wie eine händische Bewertung). */
export function verdict(ev, legs) {
  if (!ev) return { t: "n", head: "Noch keine Beine", lines: [] }; const L = []; const pc = (x) => M.D(x * 100, x < 0.1 ? 1 : 0) + " %";
  L.push("Trefferchance " + pc(ev.P) + " (Spanne " + pc(ev.Plo) + "–" + pc(ev.Phi) + "), faire Gesamtquote " + M.D(ev.fair, 2) + (ev.sgp ? "; Beine im selben Spiel gemeinsam gerechnet" : "") + ".");
  for (const p of ev.parts) if (p.n > 1) L.push("Same-Game: " + p.n + " Beine zusammen " + pc(p.p) + " statt " + pc(p.ind) + " bei Unabhängigkeit (" + (p.corr >= 1 ? "positiv" : "negativ") + " korreliert, Faktor " + M.D(p.corr, 2) + ").");
  if (ev.odds) { L.push("Angebotene Quote " + M.D(ev.odds, 2) + ": " + (ev.marginEst > 0 ? "Buchmacher behält rechnerisch ca. " + pc(ev.marginEst / (1 + ev.marginEst)) + " (fair wäre " + M.D(ev.fair, 2) + ")" : "über der fairen Quote") + "; Erwartungswert " + M.SG(ev.ev * 100, 1) + " % (vorsichtig " + M.SG(ev.evLo * 100, 1) + " %)."); }
  else L.push("Ohne Buchmacherquote: lohnt erst ab Gesamtquote " + M.D(1 / Math.max(1e-9, ev.Plo), 2) + " (untere Spanne). Übliche Marge bei " + ev.n + " Beinen: ca. " + pc(ev.mTyp) + ".");
  const weak = ev.weakest; if (weak && legs.length > 1) L.push("Schwächstes Bein: " + weak.label + " (" + pc(weak.p) + ")" + (legs.length > 2 ? "; ohne dieses Bein steigt die Trefferchance auf ca. " + pc(ev.P / Math.max(1e-9, weak.p)) : "") + ".");
  if (ev.warnN) L.push("Mehr als 5 Beine: Marge und Fehler multiplizieren sich – nicht empfohlen.");
  const bad = legs.filter((l) => l.rating && l.rating.k === "weg"); if (bad.length) L.push("„Finger weg“-Beine: " + bad.map((l) => l.label).join(", ") + ".");
  let t = "y", head = "Riskant";
  if (bad.length || ev.P < 0.2) { t = "r"; head = "Finger weg"; } else if (ev.odds && ev.evLo > 0) { t = "g"; head = "Rechnerisch fair bis günstig (unbelegt)"; } else if (ev.P >= 0.5 && !legs.some((l) => l.rating && l.rating.k !== "solide")) { t = "g"; head = "Solide Beine, aber kein Vorteil gegenüber dem Buchmacher"; }
  return { t, head, lines: L };
}

/* ============================ Tagesscheine ============================ */
/** Vier Zielbänder für Tagesscheine (Gesamtquote, inkl. Grenzen). maxLegs begrenzt die Beinzahl: lieber wenige starke Beine als viele schwache. */
export const SLIP_BANDS = [
  { id: "q2", l: "Quote 2,0–2,2", lo: 2.0, hi: 2.2, maxLegs: 3 },
  { id: "q4", l: "Quote ≈ 4", lo: 3.6, hi: 4.5, maxLegs: 4 },
  { id: "q58", l: "Quote 5–8", lo: 5, hi: 8, maxLegs: 6 },
  { id: "q10", l: "Quote ≈ 10", lo: 9, hi: 12, maxLegs: 8 },
];
export const SLIP_BAND_OF = Object.fromEntries(SLIP_BANDS.map((b) => [b.id, b]));
/** Auswahl der Tagesscheine (1.9.0): Alle = Fußball und NFL gemischt je Tag; Fußball = nur Fußball je Tag; NFL = nur NFL, Zeitraum die laufende NFL-Woche (bis zum Montagsspiel, Di früh deutscher Zeit). */
export const SLIP_OPTS = [{ id: "alle", l: "Alle" }, { id: "fb", l: "Fußball" }, { id: "nfl", l: "NFL" }];
const dnum = (d) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 864e5, dstr = (n) => new Date(n * 864e5).toISOString().slice(0, 10);
/** NFL-Woche zu einem Berliner Tag (JJJJ-MM-TT). Anstoßzeiten sind deutsche Zeit: Donnerstagsspiel = Fr früh, Montagsspiel = Di früh.
 *  Daher Woche Mittwoch bis Dienstag (deutsche Kalendertage) = US-Woche Dienstag bis Montag; Zeitraum der Scheine: ab heute bis Dienstag. */
export function nflWeek(day) { const n = dnum(day); const wd = (n + 4) % 7; /* 0 = So … 3 = Mi */ const start = n - ((wd - 3 + 7) % 7); return { start: dstr(start), end: dstr(start + 6), from: day, to: dstr(start + 6) }; }
/** Protokoll-Schlüssel eines Scheins: Alle bleibt „Tag|Band“ (wie bis 1.8), sonst „Option|Tag|Band“ (NFL: Wochenbeginn). */
export const slipId = (opt, day, band) => (!opt || opt === "alle" ? day + "|" + band : opt + "|" + day + "|" + band);
export const SLIP = { minLegs: 2, minLegOdds: 1.15, step: 0.002, maxPerGame: 14, maxGap: 0.10, trust: 0.5 };
const halfLine = (x) => { const v = Math.abs(+x) * 2; return Math.abs(v - Math.round(v)) < 1e-9 && Math.round(v) % 2 === 1; };
/** Märkte ohne „Einsatz zurück“-Fall: Sieger, Doppelte Chance, beide treffen, sowie Linien auf .5. Ganze und Viertellinien fallen weg, weil Modellchance und Quote dort nicht direkt vergleichbar sind (Push, halbe Gewinne). */
export function cleanMarket(id) { const p = String(id).split(":"); switch (p[0]) { case "1x2": case "dc": case "btts": case "ml": return true; case "ou": return halfLine(p[1]); case "ah": return halfLine(p[2]); case "tt": return halfLine(p[2]); default: return false; } }
/** Methode in einem Satz (für die Anzeige). */
export const SLIP_METHOD = "Je Spiel höchstens ein Bein (damit die Beine unabhängig sind); aus allen Spielen des Tages die Kombination im Quotenband mit der höchsten Trefferchance, nur mit echten Quoten.";
export const SLIP_DETAIL = "Je Spiel höchstens ein Bein, damit die Beine voneinander unabhängig sind. Aus allen bewerteten Spielen des Tages wählt der Experte die Kombination, deren Gesamtquote im Band liegt und deren Modell-Trefferchance am höchsten ist (bei gleicher Quote ist das auch der höchste Erwartungswert). Bei der Auswahl zählt die Chance eines Beins als Marktchance plus die Hälfte des Abstands zum Modell (halbes Vertrauen ins Modell: so war der Backtest am treffsichersten). Nur echte Buchmacherquoten mit Marktvergleich, keine Ecken, Karten oder Halbzeitwetten, keine ganzen oder Viertellinien, keine harten Warnungen; als Schutz vor Modellfehlern darf die Modellchance eines Beins die Marktchance um höchstens 10 Prozentpunkte übersteigen.";
const priceSrc = (t) => (t.best > 1 ? t.bestSrc : "") || t.oddsSrc || "";
/** Kandidaten-Beine je Spiel (nur die Pareto-Beine: kein anderes Bein desselben Spiels hat höhere Quote UND höhere Chance). o: {day, meta(key) → {ts, day, title, comp}} */
export function slipPool(all, o = {}) {
  const groups = new Map(); for (const t of all || []) { if (!t || !t.key) continue; (groups.get(t.key) || groups.set(t.key, []).get(t.key)).push(t); }
  const games = [];
  for (const [key, list] of groups) {
    const meta = o.meta ? o.meta(key) : null; if (o.meta && !meta) continue; if (o.day && (!meta || meta.day !== o.day)) continue;
    if (o.from && (!meta || meta.day < o.from || meta.day > o.to)) continue; if (o.sp && list[0].sp && list[0].sp !== o.sp) continue;
    const priceById = {}; for (const t of list) { const pr = priceOf(t); if (pr) priceById[t.id] = pr; }
    let legs = [];
    for (const t of list) {
      if (skipBand(t) || !cleanMarket(t.id)) continue; const pr = priceOf(t); if (!pr || pr < SLIP.minLegOdds || !(t.p > 0)) continue;
      const ip = impliedOf(t.id, priceById); if (!(ip > 0) || t.p - ip > SLIP.maxGap) continue; const tr = o.trust === undefined ? SLIP.trust : o.trust, pe = tr === 1 ? t.p : ip + tr * (t.p - ip); // pe: für die Auswahl; tr < 1 vertraut dem Modell weniger als dem Markt (nur Backtest-Vergleich)
      legs.push({ key, id: t.id, p: t.p, o: pr, src: priceSrc(t), ip, soft: t.warn && t.warn.soft ? t.warn.soft.length : 0, label: t.label, fam: t.fam, sp: t.sp, ts: meta ? meta.ts : "", title: meta ? meta.title : "", comp: meta ? meta.comp : "", lp: Math.log(pe), lo: Math.log(pr) });
    }
    legs.sort((a, b) => (b.o - a.o) || (b.p - a.p)); let mp = -1; legs = legs.filter((l) => { if (l.p > mp + 1e-12) { mp = l.p; return true; } return false; }).slice(0, SLIP.maxPerGame);
    if (legs.length) games.push({ key, meta, legs });
  }
  return games;
}
/** Beste Kombination für ein Band: Dynamische Programmierung über die Spiele (ein Bein oder keines je Spiel), Gesamtquote in Log-Schritten, maximiert die Gesamtchance (Summe der Log-Chancen). Gibt null zurück, wenn keine Kombination mit mindestens zwei Beinen ins Band fällt. */
export function buildSlip(games, band) {
  const W = SLIP.step, LH = Math.log(band.hi), LL = Math.log(band.lo), K = band.maxLegs, B = Math.ceil(LH / W) + 2;
  let tab = Array.from({ length: K + 1 }, () => new Array(B).fill(null)); tab[0][0] = { lp: 0, lt: 0, leg: null, prev: null };
  for (const g of games) {
    const nt = tab.map((r) => r.slice());
    for (let k = 0; k < K; k++) { const row = tab[k], out = nt[k + 1];
      for (let b = 0; b < B; b++) { const s = row[b]; if (!s) continue;
        for (const l of g.legs) { const lt = s.lt + l.lo; if (lt > LH + 1e-12) continue; const nb = Math.round(lt / W); const lp = s.lp + l.lp; const cur = out[nb]; if (!cur || lp > cur.lp + 1e-12) out[nb] = { lp, lt, leg: l, prev: s }; } } }
    tab = nt;
  }
  let best = null, bk = 0;
  for (let k = SLIP.minLegs; k <= K; k++) for (let b = 0; b < B; b++) { const s = tab[k][b]; if (!s || s.lt < LL - 1e-12) continue; if (!best || s.lp > best.lp + 1e-9 || (Math.abs(s.lp - best.lp) <= 1e-9 && k < bk)) { best = s; bk = k; } }
  if (!best) return null;
  const legs = []; for (let s = best; s && s.leg; s = s.prev) legs.push(s.leg); legs.sort((a, b) => (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : a.key < b.key ? -1 : 1));
  const o = legs.reduce((a, l) => a * l.o, 1), p = legs.reduce((a, l) => a * l.p, 1), ip = legs.every((l) => l.ip > 0) ? legs.reduce((a, l) => a * l.ip, 1) : null; const soft = legs.reduce((a, l) => a + (l.soft || 0), 0);
  const r = ip === null ? { k: "riskant", l: "unter Markt", t: "y" } : p + 1e-12 >= ip && !soft ? { k: "solide", l: "im Markt", t: "g" } : { k: "riskant", l: "unter Markt", t: "y" };
  return { band: band.id, legs: legs.map(({ lp, lo, ...l }) => l), o, p, ip, edge: p * o - 1, r, soft };
}
/** Alle vier Tagesscheine eines Tages. all: bewertete Beine (analyzeAll().all); o: {day, meta(key)}. Rückgabe {day, nGames, nLegs, slips: [{band, slip|null, why}]} */
export function buildDaySlips(all, o = {}) {
  if (o.opt === "fb") o = { ...o, sp: "fb" }; if (o.opt === "nfl") { const w = nflWeek(o.day || o.from); o = { ...o, sp: "nfl", from: w.from, to: w.to, week: w.start, day: undefined }; }
  const per = o.opt === "nfl" ? "in dieser NFL-Woche" : "an diesem Tag"; const what = o.opt === "nfl" ? "NFL-Spiel" : o.opt === "fb" ? "Fußballspiel" : "Spiel";
  const games = slipPool(all, o); const nLegs = games.reduce((a, g) => a + g.legs.length, 0);
  const maxO = games.reduce((a, g) => a * Math.max(...g.legs.map((l) => l.o)), 1);
  const slips = SLIP_BANDS.map((band) => {
    if (games.length < SLIP.minLegs) return { band, slip: null, why: games.length ? `Nur ein ${what} mit echten Quoten ${per} – für einen Schein braucht es mindestens zwei.` : `Keine ${what === "Spiel" ? "Spiele" : what + "e"} mit echten Buchmacherquoten ${per}.` };
    const slip = buildSlip(games, band); if (slip) return { band, slip, why: "" };
    return { band, slip: null, why: maxO < band.lo ? `Selbst mit allen ${games.length} Spielen ist die Quote zu niedrig (höchstens ${maxO.toFixed(2).replace(".", ",")}).` : `Keine Kombination aus ${games.length} Spielen trifft die Quote ${String(band.lo).replace(".", ",")}–${String(band.hi).replace(".", ",")} – lieber kein Schein als ein erzwungener.` };
  });
  return { day: o.day || null, opt: o.opt || "alle", from: o.from || null, to: o.to || null, week: o.week || null, nGames: games.length, nLegs, slips };
}
/* ---- Protokoll und Abrechnung der Tagesscheine ---- */
/** Kompakter Protokolleintrag eines Scheins (für data/slips.json). */
export function slipRecord(day, slip, nowIso, opt = "alle") {
  return { id: slipId(opt, day, slip.band), ...(opt && opt !== "alle" ? { opt } : {}), day, band: slip.band, at: nowIso, o: r4(slip.o), p: r4(slip.p), ip: slip.ip === null ? null : r4(slip.ip), r: slip.r.k,
    legs: slip.legs.map((l) => ({ k: l.key, sp: l.sp, ts: l.ts, t: l.title, lb: l.label, id: l.id, p: r4(l.p), o: l.o, bk: l.src || "", ip: l.ip > 0 ? r4(l.ip) : null })) };
}
/** Protokoll fortschreiben: je Tag und Band ein Schein; gilt als eingefroren, sobald sein erstes Spiel begonnen hat (isStarted(ts)). Nur Tage in builtDays werden neu gesetzt, ältere als keepFrom fliegen raus. built: [{day, slips:[{band, slip|null}]}] */
export function mergeSlipLog(prev, built, o = {}) {
  const by = new Map((prev || []).map((s) => [s.id, s])); const started = (s) => s.legs.some((l) => o.isStarted(l.ts));
  for (const d of built) for (const { band, slip } of d.slips) { const id = slipId(d.opt, d.day, band.id); const ex = by.get(id); if (ex && started(ex)) continue;
    if (slip) by.set(id, slipRecord(d.day, slip, o.now, d.opt)); else by.delete(id); }
  const oo = (s) => SLIP_OPTS.findIndex((x) => x.id === (s.opt || "alle"));
  return [...by.values()].filter((s) => !o.keepFrom || s.day >= o.keepFrom).sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : oo(a) - oo(b) || (a.band < b.band ? -1 : 1)));
}
/** Ergebnis eines Beins aus dem Prognose-Log: {st: "open"|"done", y: 1|0|0.5|null}; Verlängerung im Fußball: nur 1X2/DC zählen (90 Min. = Remis), sonst Einsatz zurück. */
export function legOutcome(pred, id) {
  if (!pred || pred.hg === undefined || pred.hg === null) return { st: "open", y: null };
  if (pred.et && pred.sp === "fb") { const f = String(id).split(":")[0]; return { st: "done", y: f === "1x2" || f === "dc" ? settle(id, 0, 0) : null }; }
  return { st: "done", y: settle(id, pred.hg, pred.ag) };
}
/** Schein abrechnen: ein verlorenes Bein = verloren; sonst offen, solange ein Bein offen ist; sonst gewonnen (Rückzahlung = Produkt der Beinfaktoren, ein Bein mit Einsatz zurück zählt als Quote 1,0, ein halber Treffer als (Quote+1)/2). Alle Beine zurück = ungültig. */
export function settleSlip(rec, predByKey) {
  let open = 0, lost = 0, ret = 1, won = 0; const legs = [];
  for (const l of rec.legs) { const oc = legOutcome(predByKey.get(l.k), l.id); legs.push({ ...l, st: oc.st, y: oc.y });
    if (oc.st === "open") { open++; continue; } if (oc.y === 0) { lost++; continue; } if (oc.y === null) continue; won++; ret *= oc.y === 0.5 ? (l.o + 1) / 2 : l.o; }
  if (lost) return { st: "lose", ret: 0, pnl: -1, legs };
  if (open) return { st: "open", ret: null, pnl: null, legs };
  if (!won) return { st: "void", ret: 1, pnl: 0, legs };
  return { st: "win", ret, pnl: ret - 1, legs };
}
/** Zeugnis der Tagesscheine je Band: n abgerechnet, Trefferquote (alle Beine getroffen), erwartete Chance, ROI bei 1 Einheit je Schein, offen. */
export function slipReport(slips, preds) {
  const byKey = new Map(); for (const p of preds || []) byKey.set(p.key || p.id, p);
  const rows = (slips || []).map((s) => ({ ...s, res: settleSlip(s, byKey) })); const out = { rows, byBand: {}, all: null };
  const agg = (rs) => { const d = rs.filter((r) => r.res.st === "win" || r.res.st === "lose"); const n = d.length; const open = rs.filter((r) => r.res.st === "open").length; const voided = rs.filter((r) => r.res.st === "void").length;
    if (!n) return { n: 0, open, voided, nAll: rs.length };
    const hit = d.filter((r) => r.res.st === "win").length / n; const pm = d.reduce((a, r) => a + r.p, 0) / n; const ipm = d.every((r) => r.ip > 0) ? d.reduce((a, r) => a + r.ip, 0) / n : null; const pnl = d.reduce((a, r) => a + r.res.pnl, 0);
    return { n, open, voided, nAll: rs.length, hit, pm, ipm, roi: pnl / n, pnl, avgO: d.reduce((a, r) => a + r.o, 0) / n }; };
  const optOf = (r) => r.opt || "alle"; out.byOpt = {}; for (const op of SLIP_OPTS) { const rs = rows.filter((r) => optOf(r) === op.id); out.byOpt[op.id] = { all: agg(rs) }; for (const b of SLIP_BANDS) out.byOpt[op.id][b.id] = agg(rs.filter((r) => r.band === b.id)); }
  for (const b of SLIP_BANDS) out.byBand[b.id] = out.byOpt.alle[b.id]; out.all = out.byOpt.alle.all; // byBand/all = Option „Alle“ (wie bis 1.8)
  rows.sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : a.band < b.band ? -1 : 1)); return out;
}
