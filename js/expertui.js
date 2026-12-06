// Tippexperte (Oberfläche): Sichere Tipps, Value-Kandidaten, Schein-Assistent (Vorschläge + eigener Schein), Zeugnis.
// Rechenlogik in expert.js; hier nur Darstellung, Filter und Speichern des eigenen Scheins (Einstellungen auf dem Gerät).
import * as E from "./expert.js"; import * as M from "./model.js"; import * as C from "./calc.js"; import * as NC from "./nflcmp.js"; import { berlinToUtc } from "./auto.js"; import { dayName } from "./live.js"; import * as XM from "./extra.js"; import * as PL from "./plus.js"; import * as TU from "./tune.js";

export function createExpert(d) {
  const { S, esc, fold, field, sel, seg, pill, toast, render, topRows, header, gTitle, rgHint, datePicker, gameDays, gDay, pickResolved, inPick } = d;
  const { D, P } = M; const SG = (x, d) => M.SG(x, d).replace("-", "−"); const pc = (x) => P(x, 0); const pr = (lo, hi) => Math.round(lo * 100) + "–" + Math.round(hi * 100) + " %";
  const keyOf = (g) => (g.sp === "fb" ? C.fbKey(g) : C.nflKey(g)); const nmOf = (g) => (g.sp === "fb" ? { h: S.model.fbNm(g.h), a: S.model.fbNm(g.a) } : { h: S.model.NFL_NAMES[g.h] || g.h, a: S.model.NFL_NAMES[g.a] || g.a });
  const qbOf = (g) => { const a = g.sp === "nfl" && S.autoFx ? S.autoFx[C.nflKey(g)] : null; return a && a.qb ? a.qb : null; };
  const nOf = (g) => { if (g.sp === "fb") return Math.min(S.model.fbTeam(g.h).g || 0, S.model.fbTeam(g.a).g || 0); const p = (k) => (S.model.NFL_PRESETS.find((q) => q.t === k) || {}).n || 0; return Math.min(p(g.h), p(g.a)); };
  let cache = null;
  function data() {
    const rows = topRows(); if (cache && cache.rows === rows && cache.today === S.today) return cache; const now = Date.now();
    const X = E.analyzeAll(rows, { today: S.today, notStarted: (g) => berlinToUtc(g.ts).getTime() > now, keyOf, nm: nmOf, qbOf, nOf, memo });
    cache = { rows, today: S.today, ...X, ranks: fbRanks() }; return cache;
  }
  /** Bewertung aller Spiele im Leerlauf in kleinen Häppchen vorrechnen (Tempo: der erste Aufruf von Tipps/Experte ist dann sofort da). */
  const memo = new WeakMap(); let warmTok = 0;
  function warm() {
    const rows = topRows(), tok = ++warmTok, o = { keyOf, nm: nmOf, qbOf, nOf }; let i = 0;
    const step = () => { if (tok !== warmTok || rows !== topRows()) return; const t0 = performance.now();
      while (i < rows.length && performance.now() - t0 < 20) { const r = rows[i++]; if (r.g.ts.slice(0, 10) < S.today) continue; E.analyzeOne(r, keyOf(r.g), o, memo); }
      if (i < rows.length) setTimeout(step, 0); else { try { data(); } catch (e) { /* wird beim Öffnen erneut versucht */ } } };
    setTimeout(step, 0);
  }
  function fbRanks() { const by = {}; for (const [k, t] of Object.entries(S.model.FB_TM)) (by[t.lg] = by[t.lg] || []).push([k, t]); const out = {};
    for (const arr of Object.values(by)) { const att = arr.slice().sort((x, y) => y[1].a - x[1].a), def = arr.slice().sort((x, y) => x[1].d - y[1].d); att.forEach(([k], i) => { out[k] = { att: i + 1, n: arr.length }; }); def.forEach(([k], i) => { out[k].def = i + 1; }); } return out; }
  const u = () => S.ui; const ui0 = { exSp: "alle", exOdds: "1.2", exSolid: false, exSort: "sicher", exMini: false, exAll: {}, exN: 20, exG: "", exT: "sieger", exS: "h", exL: "", exO: "", exBand: "safe", exJBand: "alle", exSlipOpt: "alle", zSlipOpt: "alle", zSp: "alle", zBand: "alle", zTier: "alle", zRange: "alle", zHit: "alle", zN: 30 }; for (const k in ui0) if (S.ui[k] === undefined) S.ui[k] = ui0[k];
  const daysOf = () => gameDays();
  const resolved = () => pickResolved(daysOf());
  const inRange = (g) => inPick(gDay(g), resolved()) && (u().exSp === "alle" || g.sp === u().exSp);
  const whenTxt = () => { const r = resolved(); return r.all ? "an den anstehenden Tagen" : r.day === S.today ? "heute" : "am " + dayName(r.day); };
  const slip = () => (S.settings.exSlip = S.settings.exSlip || []); const save = async () => { await S.store.set("settings", S.settings); };
  const whyOf = (t) => { const X = data(); const r = X.rowOf.get(t.key); if (!r) return ""; const nm = nmOf(r.g);
    if (r.g.sp === "nfl") { const au = S.auto && S.auto.auto; const teams = NC.mergeTeams(au && au.nflTeam, S.model.NFL_PRESETS); const cmp = NC.buildCompare(teams, r.g.h, r.g.a, {}); const wx = S.model.NFL_WX_ ? S.model.NFL_WX_[r.g.ts + "|" + r.g.h] : null; return E.reasonNfl(t, r, cmp, { nm, wx }).replace(/-(?=\d)/g, "−"); }
    const a = S.autoFx && S.autoFx[C.fbKey(r.g)]; const ft = S.fbTeam && S.fbTeam.teams; return E.reasonFb(t, r, { nm, rk: { h: X.ranks[r.g.h], a: X.ranks[r.g.a] }, fx: a && a.f, ft: ft ? { h: ft[r.g.h], a: ft[r.g.a] } : null }).replace(/-(?=\d)/g, "−"); };
  const head = (t) => { const r = data().rowOf.get(t.key); return r ? { g: r.g, when: S.model.fmtTs(r.g.ts), comp: S.model.compName(r.g.comp) } : null; };
  const warnHtml = (t) => { const w = [...t.warn.hard, ...t.warn.soft]; return w.length ? `<div class="xwarn">${w.map((x) => `<span>⚠ ${esc(x)}</span>`).join("")}</div>` : ""; };
  /** Buchmacherquote kompakt zum Bein: „Buchmacher 1,85 (Tipico)“, grün ab „lohnt ab“, sonst gedämpft; ohne Quote „– keine Quote“. */
  const bkHtml = (t, o = {}) => { const v = E.bookView(t); const cls = "bk bk-" + v.k;
    const tail = v.k === "ok" ? ` <i class="bk-f">✓ ≥ lohnt ab</i>` : v.k === "low" ? ` <i class="bk-f">unter lohnt ab</i>` : "";
    const extra = v.k === "ok" || v.k === "low" ? (t.odds && v.o && Math.abs(t.odds - v.o) > 1e-4 && !o.short ? ` <small>Ø ${D(t.odds, 2)}</small>` : "") : "";
    const apx = v.approx && t.approxNote && !o.short ? `<small class="bk-n">${esc(t.approxNote)}</small>` : "";
    return `<span class="${cls}" data-bk="${v.k}">${v.k === "ok" || v.k === "low" ? `Buchmacher ${v.approx ? "≈ " : ""}<b>${D(v.o, 2)}</b>${v.src ? ` <span class="bk-s">(${esc(v.src)})</span>` : ""}${tail}${extra}` : esc(v.text)}</span>${apx}`; };
  function tipCard(t, i) {
    const h = head(t); if (!h) return ""; const inSlip = slip().some((l) => l.key === t.key && l.id === t.id);
    return `<article class="card xtip" data-key="${esc(t.key)}"><div class="meta"><span>${esc((i !== undefined ? i + 1 + ". " : "") + h.when + " · " + h.comp)}</span><span>${esc(t.fam + (t.alt ? " · Alternativlinie" : ""))}</span></div>
    <h3 class="title">${esc(gTitle(h.g))}</h3><div class="xleg"><b>${esc(t.label)}</b>${pill({ t: t.rating.t, l: t.rating.l })}</div>
    <div class="xnums"><div><b>${pc(t.p)}</b><span>Chance</span></div><div><b>${pr(t.lo, t.hi)}</b><span>Spanne</span></div><div><b>${D(t.fair, 2)}</b><span>Fair-Quote</span></div><div><b>${D(t.minOdds, 2)}</b><span>lohnt ab</span></div></div>
    <div class="bkrow">${bkHtml(t)}${t.odds && !t.assumed ? `<span class="hint">Edge ${SG(t.edge * 100, 1)} %</span>` : ""}</div>${t.odds ? (t.assumed ? `<div class="hint">Preis angenommen: nur die Linie ist bekannt, kein Anbieter liefert diesen Preis.</div>` : "") : `<div class="hint">Keine Quelle liefert diesen Markt – nur die Fair-Quote.${t.alt ? " Alternativlinie." : ""}</div>`}
    <div class="xwhy"><b>Warum:</b> ${esc(whyOf(t))}${t.n ? ` · Stichprobe ${t.n} Spiele je Team` : ""}</div>${warnHtml(t)}
    <div class="row"><button class="btn grow" data-act="xadd" data-k="${esc(t.key)}" data-m="${esc(t.id)}" ${inSlip ? "disabled" : ""}>${inSlip ? "Im Schein" : "+ Schein"}</button><button class="btn primary grow" data-act="open" data-id="${h.g.id}">Analyse</button></div></article>`;
  }
  const honest = () => { const bt = S.auto && S.auto.expertBt; const fbv = bt && bt.fb && bt.fb.value && bt.fb.value["0.03"]; const lb = S.auto && S.auto.learn && S.auto.learn.backtest && S.auto.learn.backtest.overall;
    return `<div class="callout warn xhonest"><b>Ehrlich gesagt:</b> Das Tool schlägt den Markt laut Backtest bisher nicht${lb ? ` (Fußball-Value-Wetten ${SG(lb.roi * 100, 1).replace("-", "−")} % ROI, ${lb.n.toLocaleString("de-DE")} Wetten)` : fbv ? ` (Fußball, Edge ≥ 3 %: ${SG(fbv.test.roi * 100, 1).replace("-", "−")} % ROI)` : ""}. „Sichere Tipps“ treffen oft, sind wegen der Buchmachermarge aber kein Gewinnrezept. „Heute kein guter Tipp“ ist eine gültige Antwort.</div>`; };
  const dateBar = () => { const days = daysOf(); const counts = {}; const X = data();
    const pool = X.all.filter((tip) => { const r = X.rowOf.get(tip.key); return r && (u().exSp === "alle" || r.g.sp === u().exSp); });
    const list = u().exBand && u().exBand !== "safe" ? (E.bandPicks(pool)[u().exBand] || []) : E.safePicks(pool, { pMax: pMax() }).filter((t) => !u().exSolid || t.rating.k === "solide");
    for (const t of list) { const r = X.rowOf.get(t.key); const day = gDay(r.g); counts[day] = (counts[day] || 0) + 1; }
    return datePicker({ days, counts, inputId: "x-pdate" }); };
  const filters = () => `${dateBar()}${seg([["alle", "Fußball + NFL"], ["fb", "Fußball"], ["nfl", "NFL"]], u().exSp, "xsp")}`;
  const bandSeg = (val, act) => seg([["safe", "Sicher"], ["mid", "Mittel"], ["high", "Hoch"], ["lotto", "Lotto"], ...(act === "xjband" ? [["alle", "Alle"]] : [])], val, act);
  const bandHint = (b) => { const B = E.BAND_OF[b]; if (!B) return ""; return `<div class="callout warn"><b>Höhere Quoten, mehr Schwankung.</b> Die Ampel gilt hier relativ zum Markt, nicht zur 80-%-Schwelle der sicheren Tipps: grün „im Markt“ heißt, die Modellchance liegt mindestens auf der demarginierten Marktchance (und ohne Warnung) – kein Trefferversprechen und kein belegter Vorteil. ${esc(B.hint)}. Große Quoten treffen seltener; schon wenige Fehlschläge wiegen die Treffer auf.</div>`; };
  const pMax = () => Math.min(E.EXPERT.pMax, 1 / Number(u().exOdds || 1.2));
  const safeList = () => { const X = data(); const all = X.all.filter((t) => { const r = X.rowOf.get(t.key); return r && inRange(r.g); }); let s = E.safePicks(all, { pMax: pMax() }); if (u().exSolid) s = s.filter((t) => t.rating.k === "solide"); return { s, nGames: new Set(all.map((t) => t.key)).size, nMk: all.length }; };
  const bandList = (b) => { const X = data(); const all = X.all.filter((t) => { const r = X.rowOf.get(t.key); return r && inRange(r.g); }); const s = (E.bandPicks(all)[b] || []).map((t) => ({ ...t, rating: t.bandRating || t.rating })); return { s, nGames: new Set(all.map((t) => t.key)).size, nMk: all.length }; };

  function viewTipps() {
    const band = u().exBand || "safe"; const isSafe = band === "safe"; const { s, nGames, nMk } = isSafe ? safeList() : bandList(band); const shown = s.slice(0, u().exN); const solid = s.filter((t) => t.rating.k === "solide").length;
    const B = E.BAND_OF[band]; const title = isSafe ? `Sichere Tipps (${shown.length} von ${s.length})` : `${B.l}-Quoten (${B.hint}, ${shown.length} von ${s.length})`;
    const intro = isSafe ? `${nGames} Spiele und ${nMk.toLocaleString("de-DE")} Märkte durchsucht; je Spiel das Bein mit der höchsten unteren Spanne. Wahrscheinlichkeiten marktgemischt (Fußball 10 % Modell, NFL-Spread 20 %, Total 10 %), Spanne = reines Modell bis Markt ± 2 pp. ${solid} davon „solide“ (untere Spanne ≥ 70 %, ohne Warnung).`
      : `${nGames} Spiele und ${nMk.toLocaleString("de-DE")} Märkte durchsucht; je Spiel das Bein in diesem Band mit dem höchsten Edge (Modellchance × Buchmacherquote). Nur mit echter Buchmacherquote, ohne harte Warnung. ${solid} davon „im Markt“ (Modellchance mindestens auf der demarginierten Marktchance).`;
    const empty = isSafe ? `Mit den aktuellen Filtern erfüllt kein Bein die Mindestquote und die Sicherheitsregeln. Das ist eine ehrliche Antwort, kein Fehler.` : `Kein Bein mit echter Buchmacherquote in diesem Band ${resolved().all ? "in diesem Zeitraum" : resolved().day === S.today ? "heute" : "an diesem Tag"}.`;
    return `<div class="stack">${honest()}${filters()}
    ${bandSeg(band, "xband")}
    ${isSafe ? `<div><div class="hint" style="margin-bottom:6px">Quote je Bein mindestens (fair)</div>${seg([["1.1", "1,10"], ["1.2", "1,20"], ["1.35", "1,35"], ["1.5", "1,50"]], u().exOdds, "xodds")}</div>
    <label class="check"><input id="x-solid" type="checkbox" ${u().exSolid ? "checked" : ""}>nur „solide“</label>` : bandHint(band)}
    <section class="sect"><h2>${esc(title)}</h2><div class="hint">${intro}</div>
    ${shown.length ? `<div class="cards">${shown.map((t, i) => tipCard(t, i)).join("")}</div>${s.length > shown.length ? `<button class="btn" data-act="xmore">Mehr anzeigen</button>` : ""}` : `<div class="empty"><b>${resolved().all ? "Kein guter Tipp in diesem Zeitraum." : resolved().day === S.today ? "Heute kein guter Tipp." : "Kein guter Tipp am " + dayName(resolved().day) + "."}</b><div>${empty}</div></div>`}</section>
    ${fold("So liest du einen Tipp", `<div class="hint"><b>Fair-Quote</b> = 1 / Wahrscheinlichkeit. <b>Lohnt ab</b> = 1 / untere Spanne: Erst ab dieser Buchmacherquote hat das Bein auch im vorsichtigen Fall keinen Nachteil. <b>Solide</b>: untere Spanne ≥ 70 % und keine Warnung (Backtest über alle Märkte, Testzeitraum: grüne Beine trafen im Fußball zu 85,6 % bei 85,7 % vorhergesagt, n 61.736, in der NFL zu 78,2 % bei 78,2 %, n 6.022). <b>Riskant</b>: Warnung oder unsichere Spanne. <b>Finger weg</b>: untere Spanne unter 50 % oder harte Warnung (z. B. Stamm-QB fällt wahrscheinlich aus, Team ohne Rating).</div>`)}${rgHint()}</div>`;
  }
  /* ---------- Je Spiel: alle bewerteten Märkte, Ampel, sortierbar ---------- */
  const RK = { solide: 0, riskant: 1, weg: 2 };
  const sortLegs = (legs, by) => legs.slice().sort((a, b) => RK[a.rating.k] - RK[b.rating.k] || (by === "quote" ? b.fair - a.fair : by === "ev" ? (b.edge !== null ? b.edge : -9) - (a.edge !== null ? a.edge : -9) || b.lo - a.lo : b.lo - a.lo));
  /** Zusatzbeine (Ecken, Gelbe): Buchmacherpreis aus den Quellen anhängen, wo vorhanden. Karten: Unibet zählt Gelb = 1, Rot = 2 → Näherung. */
  const withBook = (r) => (t) => { const bo = E.bookOdds(r, t.id); if (!bo) return t; const yc = t.id.startsWith("yc:");
    return { ...t, odds: bo.o, oddsSrc: bo.src, best: bo.best || null, bestSrc: bo.bestSrc || null, edge: t.p * bo.o - 1, edgeLo: t.lo * bo.o - 1, approx: yc, approxNote: yc ? "Karten: der Anbieter zählt Rot doppelt – nur ungefähr vergleichbar." : "" }; };
  function extraOf(r, key) {
    if (r.g.sp !== "fb") return []; const ft = S.fbTeam; const th = ft && ft.teams ? ft.teams[r.g.h] : null, ta = ft && ft.teams ? ft.teams[r.g.a] : null;
    const sameLg = th && ta && th.lg === ta.lg; const L = sameLg && ft.leagues ? ft.leagues[th.lg] : null; const X = data();
    return XM.extraLegs({ key, D: X.cells.get(key), th: sameLg ? th : null, ta: sameLg ? ta : null, L, nm: nmOf(r.g), rate: E.rate, band: E.EXPERT.bandC }).map(withBook(r));
  }
  function legsOfGame(key) { const X = data(); const r = X.rowOf.get(key); if (!r) return []; return [...(X.byKey.get(key) || []), ...extraOf(r, key)]; }
  const jBandPrice = (t) => E.priceOf(t) || t.fair;
  function legsForBand(legs, band) {
    if (!band || band === "alle") return legs;
    if (band === "safe") return legs.filter((t) => { const o = jBandPrice(t); return o > 1 && o < 1.5; });
    const priced = legs.map((t) => { const pr = jBandPrice(t); const implied = E.priceOf(t) ? E.impliedOf(t.id, Object.fromEntries(legs.map((x) => [x.id, E.priceOf(x)]).filter((x) => x[1]))) : null;
      return { ...t, band: E.bandOf(pr), implied, bandRating: E.rateBand(t, implied) }; });
    return priced.filter((t) => t.band === band).map((t) => ({ ...t, rating: t.bandRating || t.rating }));
  }
  function legRow(t) {
    const inSlip = !t.extra && slip().some((l) => l.key === t.key && l.id === t.id); const why = t.extra ? t.why : whyOf(t);
    return `<li class="xrow amp-${t.rating.t}"><div class="xrh"><i class="dot ${t.rating.t}" aria-hidden="true"></i><b>${esc(t.label)}</b><span class="xrl">${esc(t.rating.l)}</span></div>
      <div class="xrn"><span><b>${pc(t.p)}</b> Chance</span><span><b>${D(t.fair, 2)}</b> fair</span><span><b>${D(t.minOdds, 2)}</b> lohnt ab</span>${t.extra ? "" : `<button class="btn sm" data-act="xadd" data-k="${esc(t.key)}" data-m="${esc(t.id)}" ${inSlip ? "disabled" : ""}>${inSlip ? "Im Schein" : "+ Schein"}</button>`}</div>
      <div class="bkrow">${bkHtml(t)}${t.odds && !t.assumed ? `<span class="hint">EV ${SG(t.edge * 100, 1)} %</span>` : ""}</div>
      <div class="xrw">${esc(t.fam)}${t.alt ? " · Alternativlinie" : ""}${t.extra ? " · nicht kombinierbar" : ""}${why ? " · " + esc(why) : ""}</div>${warnHtml(t)}</li>`;
  }
  /** Gemeinsame Wettenliste eines Spiels (Experte › Je Spiel und Analyse › Spiel). Von gut nach schlecht, Ampel, Begründung, „+ Schein“. */
  function gameBetsList(key, o = {}) {
    const band = o.band !== undefined ? o.band : (u().exJBand || "alle");
    const pm = o.pMax !== undefined ? o.pMax : ((band === "alle" || band === "safe") && !u().exMini ? E.EXPERT.pMax : 1);
    const legs = sortLegs(legsForBand(legsOfGame(key).filter((t) => t.p <= pm), band), o.sort || u().exSort);
    const c = { g: 0, y: 0, r: 0 }; for (const t of legs) c[t.rating.t]++;
    const n = (u().exAll[key] || o.all) ? legs.length : Math.min(o.n || 8, legs.length);
    const body = legs.length
      ? `<ol class="xlist">${legs.slice(0, n).map(legRow).join("")}</ol>${legs.length > n ? `<button class="btn" data-act="xall" data-v="${esc(key)}">Alle ${legs.length} Märkte zeigen</button>` : ""}`
      : `<div class="hint">Kein bewertbarer Markt für dieses Spiel.</div>`;
    return { legs, c, n, best: legs[0], body };
  }
  const betsHint = (sp) => `<p class="hint">Von gut nach schlecht: grün „solide“, gelb „riskant“, rot „Finger weg“. Die Ampel sagt, wie oft ein Bein trifft – kein Gewinnversprechen.${sp === "fb" ? " Fußball zusätzlich Ecken, Gelbe Karten und Halbzeit (nur Fair-Quote, nicht kombinierbar)." : ""} <button type="button" class="lnk" data-act="xspiele">Experte › Je Spiel</button></p>`;
  const sortBar = () => `<div><div class="hint" style="margin-bottom:6px">Sortieren innerhalb der Ampel</div>${seg([["sicher", "Sicherheit"], ["quote", "Quote"], ["ev", "Erwartungswert"]], u().exSort, "xsort")}</div>`;
  /** Block „Wetten“ für die Detailanalyse eines anstehenden Spiels (nur mit Spielplan-Eintrag). */
  function gameBets(g) {
    if (!g || !g.ts) return ""; const key = keyOf(g); const X = data(); const r = X.rowOf.get(key);
    if (!r) return `<section class="sect" id="s-bets">${fold("Wetten", `<p class="hint">Für dieses Spiel gibt es keine bewerteten Märkte (schon angepfiffen oder nicht im Spielplan der Experten-Suche).</p>`, { id: "xbets" })}</section>`;
    const { c, body } = gameBetsList(key); const tag = `${c.g} grün · ${c.y} gelb · ${c.r} rot`;
    return `<section class="sect" id="s-bets">${fold("Wetten", `<div class="hint" style="margin-bottom:6px">Quotenband</div>${bandSeg(u().exJBand || "alle", "xjband")}${u().exJBand && u().exJBand !== "alle" && u().exJBand !== "safe" ? bandHint(u().exJBand) : ""}${sortBar()}${body}${betsHint(g.sp)}`, { id: "xbets", open: true, tag })}</section>`;
  }
  function viewSpiele() {
    const X = data(); const U = u(); const keys = [...new Set(X.all.map((t) => t.key))].filter((k) => { const r = X.rowOf.get(k); return r && inRange(r.g); });
    keys.sort((a, b) => (X.rowOf.get(a).g.ts < X.rowOf.get(b).g.ts ? -1 : 1)); const pm = U.exMini ? 1 : E.EXPERT.pMax;
    const cards = keys.map((k) => { const r = X.rowOf.get(k); const { c, best, body } = gameBetsList(k, { pMax: pm, sort: U.exSort }); const id = "xg-" + k.replace(/[^a-z0-9]/gi, "").slice(-40);
      return `<details class="fold xgame" data-fold="${esc(id)}" ${S.foldState[id] ? "open" : ""}><summary><span class="xgs"><small>${esc(S.model.fmtTs(r.g.ts) + " · " + S.model.compName(r.g.comp))}</small><b>${esc(gTitle(r.g))}</b><small>${best ? "Bestes Bein: " + esc(best.label) + " (" + pc(best.p) + ")" : "kein brauchbares Bein"}</small></span><span class="xcnt"><i class="dot g"></i>${c.g}<i class="dot y"></i>${c.y}<i class="dot r"></i>${c.r}</span></summary>
        <div class="fold-body">${body}<button class="btn primary" data-act="open" data-id="${r.g.id}">Analyse und Teamvergleich</button></div></details>`; });
    const bt = S.auto && S.auto.expertBt; const amp = (sp) => { const a = bt && bt[sp] && bt[sp].ampel; if (!a) return ""; const t = (k) => a[k] && a[k].test && a[k].test.n ? `${k === "solide" ? "grün" : k === "riskant" ? "gelb" : "rot"} ${P(a[k].test.hit, 0)} getroffen bei ${P(a[k].test.pm, 0)} vorhergesagt (n ${a[k].test.n.toLocaleString("de-DE")})` : null; const w = a.solide && a.solide.withOdds; const roiTxt = w && w.n >= 30 ? `; grün mit echter Quote: ROI ${SG(w.roi * 100, 1)} %${w.ci ? " (Intervall " + SG(w.ci[0] * 100, 1) + " bis " + SG(w.ci[1] * 100, 1) + " %)" : ""}, n ${w.n}` : ""; return `${sp === "fb" ? "Fußball" : "NFL"}: ${["solide", "riskant", "weg"].map(t).filter(Boolean).join(", ")}${roiTxt}`; };
    const lb = (sp) => { const b = bt && bt[sp] && bt[sp].loBands; const x = b && b.find((y) => y.lo === 0.7); return x && x.n ? `${sp === "fb" ? "Fußball" : "NFL"}: Beine mit unterer Spanne 70–80 % trafen zu ${P(x.hit, 1)} (n ${x.n.toLocaleString("de-DE")})` : ""; };
    const ev = [amp("fb"), amp("nfl")].filter(Boolean), ev2 = [lb("fb"), lb("nfl")].filter(Boolean);
    return `<div class="stack">${honest()}${filters()}
    <div><div class="hint" style="margin-bottom:6px">Quotenband</div>${bandSeg(U.exJBand || "alle", "xjband")}</div>
    ${U.exJBand && U.exJBand !== "alle" && U.exJBand !== "safe" ? bandHint(U.exJBand) : ""}
    <div><div class="hint" style="margin-bottom:6px">Sortieren innerhalb der Ampel</div>${seg([["sicher", "Sicherheit"], ["quote", "Quote"], ["ev", "Erwartungswert"]], U.exSort, "xsort")}</div>
    <label class="check"><input id="x-mini" type="checkbox" ${U.exMini ? "checked" : ""}>auch Mini-Quoten (fair unter 1,08)</label>
    <section class="sect"><h2>${(U.exJBand && U.exJBand !== "alle" && E.BAND_OF[U.exJBand]) ? E.BAND_OF[U.exJBand].l + "-Quoten je Spiel" : U.exJBand === "safe" ? "Sichere Mini-Quoten je Spiel" : "Alle Wetten je Spiel"} (${keys.length} Spiele)</h2><div class="hint">Je Spiel die Märkte des gewählten Bands, von gut nach schlecht. ${U.exJBand && U.exJBand !== "alle" && U.exJBand !== "safe" ? "Ampel relativ zum Markt (grün = Modellchance ≥ demarginierte Marktchance)." : "Grün „solide“, gelb „riskant“, rot „Finger weg“ (untere Spanne, 70-%-Schwelle)."} Fußball zusätzlich Ecken, Gelbe Karten und Halbzeit (nicht kombinierbar). Antippen klappt ein Spiel auf.</div>
    ${cards.length ? cards.join("") : `<div class="empty"><b>Keine Spiele mit diesen Filtern.</b><div>Anderen Tag oder „Alle“ wählen.</div></div>`}</section>
    ${fold("Ampel: Schwellen und Beleg", `<div class="hint"><b>Grün (solide)</b>: untere Spanne ≥ ${Math.round(E.EXPERT.safeMin * 100)} % und keine Warnung. <b>Gelb (riskant)</b>: untere Spanne ${Math.round(E.EXPERT.riskMin * 100)}–${Math.round(E.EXPERT.safeMin * 100)} % oder eine Warnung (dünne Daten, keine Quote, Modellabweichung, QB-Status unklar …). <b>Rot (Finger weg)</b>: untere Spanne unter ${Math.round(E.EXPERT.riskMin * 100)} % oder harte Warnung. Die Spanne reicht vom vorsichtigsten bis zum optimistischsten Wert aus Mix, reinem Modell und Markt, plus ${Math.round(E.EXPERT.bandC * 100)} pp Sicherheitszuschlag.</div>
      ${ev.length ? `<div class="hint"><b>Backtest über alle Märkte (Testzeitraum):</b> ${esc(ev.join(" · "))}. ${esc(ev2.join(" · "))}. Die Ampel sagt also, wie oft ein Bein trifft – nicht, dass es sich lohnt: Für grüne Beine gibt es kaum echte Quoten im Backtest, ein Vorteil ist nicht belegt; mit der üblichen Buchmachermarge (ca. 5 %) bleibt der Erwartungswert meist knapp negativ.</div>` : ""}
      <div class="hint"><b>Zusatzmärkte:</b> Ecken und Gelbe Karten aus den Saisonwerten beider Teams (zum Ligaschnitt geschrumpft, Negativ-Binomial), Halbzeit aus der marktgemischten Torerwartung. Backtest (18.359 Spiele, Test 7.354): Kalibrierfehler Ecken 1,3 pp, Gelbe 0,6 pp, beide besser als der reine Ligaschnitt. Kein Schiedsrichter-Effekt, keine Buchmacherquote – Linien beim Anbieter prüfen.</div>`, { id: "xamp" })}${rgHint()}</div>`;
  }
  function viewValue() {
    const X = data(); const all = X.all.filter((t) => { const r = X.rowOf.get(t.key); return r && inRange(r.g); }); const v = E.valuePicks(all); const bt = S.auto && S.auto.expertBt;
    const ev = (sp) => { const x = bt && bt[sp] && bt[sp].value && bt[sp].value["0.03"]; return x && x.test && x.test.n ? `${sp === "fb" ? "Fußball (1X2, Über/Unter 2,5)" : "NFL (Spread, Total, Sieger; echte Schlusskurse)"}: Edge ≥ 3 % brachte ${SG(x.train.roi * 100, 1)} % ROI im Training (n ${x.train.n}) und ${SG(x.test.roi * 100, 1)} % im Test (n ${x.test.n})` : ""; };
    const evid = [ev("fb"), ev("nfl")].filter(Boolean);
    return `<div class="stack">${honest()}${filters()}
    ${v.proven && v.picks.length ? `<section class="sect"><h2>Value-Kandidaten (${v.picks.length})</h2><div class="cards">${v.picks.slice(0, 20).map((t, i) => tipCard(t, i)).join("")}</div></section>` : `<div class="empty xnovalue"><b>Aktuell kein belegbarer Value.</b><div>Im Backtest hat keine Edge-Schwelle Gewinn gebracht – weder mit dem gemischten Modell noch mit der vorsichtigen unteren Spanne. Deshalb zeigt der Experte hier keine Value-Tipps an, statt Schein-Edges zu verkaufen.</div></div>`}
    ${evid.length ? `<div class="callout"><b>Beleg:</b> ${esc(evid.join(". "))}. Erst wenn eine Regel im Training UND im Test Gewinn bringt, schaltet der Experte Value-Tipps frei.</div>` : ""}
    ${fold("Beobachtungsliste: größte rechnerische Edges (nicht belegt)", v.watch.length ? `<div class="hint">Nur Märkte mit Buchmacherquote (Fußball 1X2; NFL Spread/Total auf der Marktlinie mit angenommener Standardquote 1,91). Rechnerische Edges sind im Backtest nicht profitabel – nicht als Empfehlung verstehen.</div><div class="cards">${v.watch.slice(0, 10).map((t, i) => tipCard(t, i)).join("")}</div>` : `<div class="hint">Keine Märkte mit positivem rechnerischem Edge.</div>`, { id: "xwatch" })}${rgHint()}</div>`;
  }
  /* ---------- Schein ---------- */
  function legsOfSlip() { const X = data(); const out = []; for (const l of slip()) { const r = X.rowOf.get(l.key); if (!r) { out.push({ ...l, gone: true }); continue; } const tips = X.byKey.get(l.key); let t = tips.find((x) => x.id === l.id);
      if (!t) t = E.evalGame(r, { key: l.key, nm: nmOf(r.g), qb: qbOf(r.g), n: nOf(r.g) }, X.cells.get(l.key)).find((x) => x.id === l.id) || customTip(r, l); if (!t) { out.push({ ...l, gone: true }); continue; }
      out.push({ ...t, bk: { odds: t.odds, best: t.best, bestSrc: t.bestSrc, oddsSrc: t.oddsSrc, assumed: t.assumed, minOdds: t.minOdds, approx: t.approx }, odds: l.odds > 1 ? l.odds : null, cells: X.cells.get(l.key), g: r.g }); } return out; }
  function customTip(r, l) { const X = data(); const D0 = X.cells.get(l.key); const ids = [l.id]; const p = E.probAll(D0.mix, ids); const ps = [p]; if (D0.pure) ps.push(E.probAll(D0.pure, ids)); if (D0.mkt) ps.push(E.probAll(D0.mkt, ids));
    const lo = Math.max(0.001, Math.min(...ps) - E.EXPERT.bandC), hi = Math.min(0.999, Math.max(...ps) + E.EXPERT.bandC); const w = E.warnsFor(r, l.id, { qb: qbOf(r.g) });
    return { key: l.key, id: l.id, label: E.label(l.id, nmOf(r.g), r.g.sp), fam: E.family(l.id), p, lo, hi, fair: 1 / p, minOdds: 1 / lo, warn: w, rating: E.rate(p, lo, w.hard.length > 0, w.soft.length > 0), sp: r.g.sp, ...bkFields(r, l.id, p, lo) }; }
  function bkFields(r, id, p, lo) { const bo = E.bookOdds(r, id); return bo ? { odds: bo.o, oddsSrc: bo.src, best: bo.best || null, bestSrc: bo.bestSrc || null, assumed: !!bo.assumed, approx: id.startsWith("yc:"), approxNote: id.startsWith("yc:") ? "Karten: der Anbieter zählt Rot doppelt – nur ungefähr vergleichbar." : "", edge: p * bo.o - 1, edgeLo: lo * bo.o - 1 } : {}; }
  const budget = () => Number(S.settings.exBudget) || 0;
  function slipBlock(legs, ev, o = {}) {
    const st = ev.stake; const need = 1 / Math.max(1e-9, ev.Plo); const typ = ev.fair / (1 + ev.mTyp); const vd = E.verdict(ev, legs);
    const stakeTxt = ev.odds ? (st.f > 0 ? `Einsatz höchstens ${P(st.f, 1)} des Budgets${st.eur !== null ? " = " + D(st.eur, 2) + " €" : ""} (¼ Kelly${st.capped ? ", auf 1 % gedeckelt" : ""}).` : `Einsatzempfehlung: 0 € – kein rechnerischer Vorteil. Wer trotzdem spielt: nur als Unterhaltung, höchstens 1 % des Budgets${budget() ? " (" + D(budget() * 0.01, 2) + " €)" : ""}.`) : `Einsatz nur, wenn der Buchmacher mindestens ${D(need, 2)} bietet; dann höchstens ¼ Kelly, maximal 1 % des Budgets${budget() ? " (" + D(budget() * 0.01, 2) + " €)" : ""}. Üblich wären eher ca. ${D(typ, 2)} – dann 0 €.`;
    return `<div class="xlegs">${legs.map((l, i) => `<div class="xlrow"><div><b>${esc(l.label)}</b><small>${esc(l.g ? gTitle(l.g) : "")} · ${pc(l.p)} (${pr(l.lo, l.hi)})${l.odds ? " · eigene Quote " + D(l.odds, 2) : ""}</small>${l.bk ? `<div class="bkrow">${bkHtml(l.bk, { short: true })}</div>` : ""}</div>${pill({ t: l.rating.t, l: l.rating.l })}${o.own ? `<button class="btn quiet sm" data-act="xdel" data-v="${i}" aria-label="Bein entfernen">✕</button>` : ""}</div>`).join("")}</div>
    <div class="metrics"><div class="metric"><b>${pc(ev.P)}</b><span>Trefferchance</span><small>Spanne ${pr(ev.Plo, ev.Phi)}</small></div><div class="metric"><b>${D(ev.fair, 2)}</b><span>Fair-Quote</span><small>lohnt ab ${D(need, 2)}${ev.odds ? " · geboten " + D(ev.odds, 2) : ""}</small></div></div>
    <div class="callout ${vd.t === "r" ? "warn" : ""} xverdict"><b>${esc(vd.head)}</b>${vd.lines.map((x) => `<div>${esc(x)}</div>`).join("")}<div><b>Einsatz:</b> ${esc(stakeTxt)}</div></div>`;
  }
  function addForm() {
    const X = data(); const pr = resolved(); const games = [...X.rowOf.values()].sort((a, b) => { const da = gDay(a.g), db = gDay(b.g), pref = pr.all ? 0 : (da === pr.day ? 0 : 1) - (db === pr.day ? 0 : 1); return pref || (a.g.ts < b.g.ts ? -1 : a.g.ts > b.g.ts ? 1 : 0); }); if (!games.length) return `<div class="hint">Keine anstehenden Spiele.</div>`;
    if (!X.rowOf.has(u().exG)) u().exG = keyOf(games[0].g); const r = X.rowOf.get(u().exG); const fb = r.g.sp === "fb"; const nm = nmOf(r.g);
    const types = fb ? [["sieger", "Sieger (1X2)"], ["dc", "Doppelte Chance"], ["hc", "Handicap"], ["ou", "Über/Unter Tore"], ["tt", "Teamtotal"], ["btts", "Beide treffen"]] : [["sieger", "Sieger"], ["hc", "Handicap (Spread)"], ["ou", "Über/Unter Punkte"], ["tt", "Teamtotal"]];
    if (!types.some((x) => x[0] === u().exT)) u().exT = "sieger"; const t = u().exT;
    const sides = t === "sieger" ? (fb ? [["h", nm.h], ["x", "Remis"], ["a", nm.a]] : [["h", nm.h], ["a", nm.a]]) : t === "dc" ? [["1X", nm.h + " oder Remis"], ["X2", "Remis oder " + nm.a], ["12", "kein Remis"]] : t === "hc" ? [["h", nm.h], ["a", nm.a]] : t === "ou" ? [["o", "Über"], ["u", "Unter"]] : t === "tt" ? [["ho", nm.h + " über"], ["hu", nm.h + " unter"], ["ao", nm.a + " über"], ["au", nm.a + " unter"]] : [["y", "ja"], ["n", "nein"]];
    if (!sides.some((x) => x[0] === u().exS)) u().exS = sides[0][0]; const needL = t === "hc" || t === "ou" || t === "tt";
    const gOpts = games.map((x) => [keyOf(x.g), S.model.fmtTs(x.g.ts) + " · " + gTitle(x.g)]);
    return `<div class="fgrid">${field("Spiel", sel("x-g", gOpts, u().exG))}${field("Markt", sel("x-t", types, t))}${field("Tipp", sel("x-s", sides, u().exS))}${needL ? field(t === "hc" ? "Linie (z. B. −3,5 oder +7,5)" : "Linie (z. B. 40,5)", `<input id="x-l" inputmode="decimal" value="${esc(u().exL)}" placeholder="${t === "hc" ? (fb ? "-1,5" : "-3,5") : fb ? "2,5" : "44,5"}">`) : ""}${field("Quote vom Buchmacher (optional)", `<input id="x-o" inputmode="decimal" value="${esc(u().exO)}" placeholder="z. B. 1,85">`)}</div><button class="btn primary" data-act="xaddown">Bein hinzufügen</button>`;
  }
  function idFromForm() {
    const t = u().exT, s = u().exS; const L = Number(String(u().exL).replace(",", ".").replace("−", "-").replace(/\s/g, "")); const r = data().rowOf.get(u().exG); if (!r) return null;
    if ((t === "hc" || t === "ou" || t === "tt") && !isFinite(L)) { toast("Bitte eine Linie eintragen (z. B. 2,5)."); return null; }
    if (isFinite(L) && Math.abs(L * 2 - Math.round(L * 2)) > 1e-9) { toast("Nur ganze oder halbe Linien (z. B. 2,5 oder −3)."); return null; }
    if (t === "sieger") return r.g.sp === "fb" ? "1x2:" + (s === "h" ? 0 : s === "x" ? 1 : 2) : "ml:" + s; if (t === "dc") return "dc:" + s; if (t === "hc") return "ah:" + s + ":" + L; if (t === "ou") return "ou:" + Math.abs(L) + ":" + s; if (t === "tt") return "tt:" + s[0] + ":" + Math.abs(L) + ":" + s[1]; if (t === "btts") return "btts:" + s; return null;
  }
  function viewSchein() {
    const { s } = safeList(); const X = data(); const pr = resolved();
    const sugg = (() => { if (!pr.all) return E.suggestSlips(s, X.byKey, X.cells, { budget: budget() });
      const by = new Map(); for (const t of s) { const r = X.rowOf.get(t.key); if (!r) continue; const day = gDay(r.g); if (!by.has(day)) by.set(day, []); by.get(day).push(t); }
      const out = []; for (const [day, list] of [...by.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))) { for (const x of E.suggestSlips(list, X.byKey, X.cells, { budget: budget() })) out.push({ ...x, kind: x.kind + " · " + dayName(day) }); } return out; })();
    const legs = legsOfSlip(); const ok = legs.filter((l) => !l.gone); const gone = legs.length - ok.length;
    const tot = Number(String(S.settings.exTotal || "").replace(",", ".")); const ev = ok.length ? E.slipEval(ok, { totalOdds: tot > 1 ? tot : undefined, budget: budget() }) : null;
    const sameGame = ok.length !== new Set(ok.map((l) => l.key)).size;
    return `<div class="stack">${honest()}
    <div class="fgrid">${field("Budget in € (optional, für die Einsatzempfehlung)", `<input id="x-budget" inputmode="decimal" value="${esc(S.settings.exBudget || "")}" placeholder="z. B. 200">`)}</div>
    <section class="sect"><h2>Dein Schein${ok.length ? " (" + ok.length + " Beine)" : ""}</h2>
    ${ok.length ? slipBlock(ok, ev, { own: true }) : `<div class="hint">Noch leer. Beine über „+ Schein“ bei den Tipps übernehmen oder unten selbst eintragen – z. B. deinen Bet-Builder mit Handicap und Über-Linien.</div>`}
    ${gone ? `<div class="hint">${gone} Bein(e) gehören zu Spielen, die schon laufen oder vorbei sind – nicht mehr bewertet.</div>` : ""}
    ${ok.length ? `<div class="fgrid">${field(sameGame ? "Gesamtquote vom Buchmacher (Bet-Builder)" : "Gesamtquote vom Buchmacher (optional)", `<input id="x-total" inputmode="decimal" value="${esc(S.settings.exTotal || "")}" placeholder="${sameGame ? "Pflicht für faire Bewertung" : "sonst Produkt der Einzelquoten"}">`)}</div>${sameGame ? `<div class="hint">Beine im selben Spiel sind korreliert. Der Experte rechnet sie gemeinsam aus einer Verteilung; Bet-Builder-Preise enthalten meist deutlich mehr Marge als Einzelwetten.</div>` : ""}<div class="row"><button class="btn grow" data-act="xshare" data-v="text">Als Text teilen</button><button class="btn grow" data-act="xshare" data-v="img">Als Bild teilen</button></div><button class="btn danger" data-act="xclear">Schein leeren</button>` : ""}</section>
    ${fold("Eigenes Bein eintragen", addForm(), { id: "xform", open: !ok.length })}
    <section class="sect"><h2>Vorschläge des Experten</h2><div class="hint">Nur Tipps ${whenTxt()}, je Spiel höchstens ein Bein, Beine verschiedener Tage werden nicht gemischt. Quote je Bein ab ${D(Number(u().exOdds), 2)}; dazu ein Same-Game-Builder mit Korrelation.</div>
    ${dateBar()}
    ${sugg.length ? sugg.map((x, i) => `<article class="card"><div class="meta"><span>${esc(x.kind)}</span></div>${slipBlock(x.legs.map((l) => ({ ...l, g: (X.rowOf.get(l.key) || {}).g })), x.ev)}<button class="btn" data-act="xtake" data-v="${i}">Als meinen Schein übernehmen</button></article>`).join("") : `<div class="empty"><b>Kein Vorschlag.</b><div>Zu wenige „solide“ Beine ${whenTxt()} – lieber keinen Schein als einen schlechten.${pr.all ? " Oder einen einzelnen Tag wählen." : ""}</div></div>`}</section>${rgHint()}</div>`;
  }
  /** Teilen: Web Share (Text oder PNG), sonst Zwischenablage, sonst Download. Keine Daten verlassen das Gerät ohne dein Zutun. */
  async function shareSlip(text, asImg) {
    try {
      if (asImg) { const blob = await slipPng(text); const file = new File([blob], "schein.png", { type: "image/png" });
        if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: "Mein Schein" }); return; }
        const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "schein.png"; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); toast("Bild gespeichert (schein.png)"); return; }
      if (navigator.share) { await navigator.share({ title: "Mein Schein", text }); return; }
      await navigator.clipboard.writeText(text); toast("Schein als Text kopiert");
    } catch (e) { if (e && e.name === "AbortError") return; try { await navigator.clipboard.writeText(text); toast("Schein als Text kopiert"); } catch (e2) { toast("Teilen nicht möglich"); } }
  }
  function slipPng(text) {
    const W = 1080, pad = 56, lh = 44; const c = document.createElement("canvas"); const x = c.getContext("2d"); x.font = "32px system-ui, sans-serif";
    const lines = []; for (const para of text.split("\n")) { let cur = ""; for (const w of para.split(" ")) { const t = cur ? cur + " " + w : w; if (x.measureText(t).width > W - 2 * pad && cur) { lines.push(cur); cur = w; } else cur = t; } lines.push(cur); lines.push(""); }
    c.width = W; c.height = pad * 2 + lines.length * lh; x.fillStyle = "#ffffff"; x.fillRect(0, 0, W, c.height); x.fillStyle = "#4f5bd5"; x.fillRect(0, 0, W, 14);
    lines.forEach((l, i) => { x.font = (i === 0 ? "700 38px" : "32px") + " system-ui, sans-serif"; x.fillStyle = i === 0 ? "#111827" : /^Wahrscheinlichkeiten/.test(l) ? "#6b7280" : "#1f2937"; x.fillText(l, pad, pad + 30 + i * lh); });
    return new Promise((res) => c.toBlob((b) => res(b), "image/png"));
  }
  /* ---------- Zeugnis ---------- */
  const zOdds = (t) => t.oa ? `≈ ${D(t.o, 2)} angenommen` : t.o > 1 ? `Buchmacher ${D(t.o, 2)}${t.src ? " (" + t.src + ")" : ""}` : "– keine Quote";
  const zPnl = (t) => t.pnl === null || t.pnl === undefined ? "–" : (t.pnl > 0 ? "+" : "") + D(t.pnl, 2) + " E";
  const zMark = (t) => t.y === 1 ? "✓" : t.y === 0 ? "✗" : (t.skip || "–");
  function zCard(t, o = {}) {
    const when = S.model && S.model.fmtTs ? S.model.fmtTs(t.ts) : t.ts;
    const comp = t.comp && S.model && S.model.compName ? S.model.compName(t.comp) : t.comp;
    const tier = t.m === "value" ? "Value" : (t.r || "");
    const res = o.open ? "noch offen" : ((t.result || (t.hg != null ? t.hg + ":" + t.ag : "–")) + (t.why ? " · " + t.why : "") + (t.skip ? " · " + t.skip : ""));
    const hit = o.open ? "" : (t.y === 1 ? "zok" : t.y === 0 ? "zno" : "zvoid");
    return `<article class="zitem${hit ? " " + hit : ""}"${t.key ? ` data-key="${esc(t.key)}"` : ""}><div class="zh"><span>${esc(when)}${comp ? " · " + esc(comp) : ""}</span><span>${esc(t.sp === "nfl" ? "NFL" : "Fußball")}</span></div>
      <div class="ztitle">${esc(t.title)}</div>
      <div class="zt">${esc(t.label)} ${pill({ t: t.r === "solide" ? "g" : t.r === "riskant" ? "y" : "n", l: tier })}</div>
      <div class="zm"><span><b>${pc(t.p)}</b> Chance</span><span>${esc(zOdds(t))}</span></div>
      <div class="zr">${o.open ? `<span class="hint">wartet auf das Ergebnis</span>` : `<span>Ergebnis ${esc(res)}</span><span class="${hit}"><b>${zMark(t)}</b> ${esc(zPnl(t))}</span>`}</div></article>`;
  }
  function viewZeugnis() {
    const rp = E.report((S.auto && S.auto.predlog) || []); const bt = S.auto && S.auto.expertBt; const U = u();
    const line = (lab, a) => (a && a.n ? `<tr><td>${esc(lab)}</td><td class="r">${a.n}</td><td class="r">${pc(a.hit)}</td><td class="r">${pc(a.pm)}</td><td class="r">${D(a.brier, 3)}</td></tr>` : "");
    const live = rp.all.n ? `<table class="t"><thead><tr><th>Tipps</th><th class="r">n</th><th class="r">Treffer</th><th class="r">erwartet</th><th class="r">Brier</th></tr></thead><tbody>${line("alle", rp.all)}${line("sicher: solide", rp.solide)}${line("sicher: riskant", rp.riskant)}${line("Value", rp.value)}${line("Mittel 1,50–2,20", rp.mid)}${line("Hoch 2,20–4,00", rp.high)}${line("Lotto ab 4,00", rp.lotto)}${line("Fußball", rp.fb)}${line("NFL", rp.nfl)}</tbody></table>
      <div class="hint">Log-Loss ${D(rp.all.ll, 3)}; Trefferquote 90-%-Intervall ${pr(rp.all.wl[0], rp.all.wl[1])}. ${rp.all.nBets ? `Papierwetten mit Quote (1 Einheit je Tipp${rp.all.assumed ? ", NFL mit angenommener Standardquote 1,91" : ""}): ${rp.all.nBets}, ROI ${SG(rp.all.roi * 100, 1)} %.` : "Noch keine abgerechneten Tipps mit Buchmacherquote (ROI erst dann)."} ${["mid","high","lotto"].filter((id) => rp[id] && rp[id].n).map((id) => { const a = rp[id], B = E.BAND_OF[id]; return `${B.l}: n ${a.n}, Treffer ${pc(a.hit)} (erwartet ${pc(a.pm)})${a.nBets ? ", ROI " + SG(a.roi * 100, 1) + " % (" + a.nBets + " mit Quote)" : ", noch ohne Quote"}`; }).join(" · ")}${["mid","high","lotto"].some((id) => rp[id] && rp[id].n) ? ". " : ""}${rp.combo3.n ? `Tages-3er (die drei sichersten soliden Tipps je Tag): ${rp.combo3.n} Tage, getroffen ${pc(rp.combo3.hit)}, erwartet ${pc(rp.combo3.pm)}.` : ""}${rp.all.n < 50 ? " <b>Noch wenige Tipps – das Zeugnis ist erst ab etwa 50–100 abgerechneten Tipps aussagekräftig.</b>" : ""}</div>`
      : `<div class="empty"><b>Noch keine abgerechneten Tipps.</b><div>Die Pipeline protokolliert ab Version 1.6.0 vor jedem Anstoß den sicheren Tipp je Spiel (und Value-Tipps, falls je belegt) und rechnet nach dem Spiel automatisch ab. ${rp.open ? rp.open + " Tipps warten auf ihr Ergebnis." : ""}</div></div>`;
    const shown = E.filterTips(rp.rows || [], { sp: U.zSp, tier: U.zTier, range: U.zRange, hit: U.zHit, band: U.zBand }, S.today);
    const openF = E.filterTips(rp.openRows || [], { sp: U.zSp, tier: U.zTier, range: U.zRange, band: U.zBand }, S.today);
    const voidF = E.filterTips(rp.voided || [], { sp: U.zSp, tier: U.zTier, range: U.zRange, band: U.zBand }, S.today);
    const sm = E.reportAgg(shown);
    const nShow = Math.min(U.zN || 30, shown.length);
    const sum = sm.n ? `<div class="metrics zsum" data-zn="${sm.n}"><div class="metric"><b>${sm.n}</b><span>Tipps</span></div><div class="metric"><b>${pc(sm.hit)}</b><span>Treffer</span></div><div class="metric"><b>${pc(sm.pm)}</b><span>erwartet</span></div><div class="metric"><b>${sm.nBets ? SG(sm.roi * 100, 1) + " %" : "–"}</b><span>ROI</span><small>${sm.nBets ? sm.nBets + " mit Quote" : "keine Quote"}</small></div></div>
      <p class="hint">Treffer = Anteil der gewonnenen Tipps in der gefilterten Liste; erwartet = Mittel der vorhergesagten Chancen. ROI = Gewinn oder Verlust je Tipp mit Buchmacherquote bei 1 Einheit Einsatz (ohne Quote nicht in der ROI-Rechnung). Pushes und n.V.-Märkte außer 1X2/Doppelte Chance (90 Min. = Remis) stehen unten und zählen nicht. Dieselben Formeln wie in der Tabelle oben.</p>` : `<div class="empty"><b>Keine Tipps mit diesen Filtern.</b><div>Zeitraum oder Ampel zurücksetzen, um die Zahlen der Tabelle wiederzufinden.</div></div>`;
    const list = `<div class="zlist zdone">${shown.slice(0, nShow).map((t) => zCard(t)).join("")}</div>${shown.length > nShow ? `<button class="btn" data-act="zmore">Alle ${shown.length} Tipps zeigen</button>` : ""}`;
    const openFold = openF.length ? fold(`Offen (${openF.length}): warten auf das Ergebnis`, `<div class="zlist">${openF.map((t) => zCard(t, { open: true })).join("")}</div>`, { id: "zopen" }) : "";
    const voidFold = voidF.length ? fold(`Nicht in der Auswertung (${voidF.length})`, `<div class="hint">Pushes (Einsatz zurück) und Fußball-Märkte nach Verlängerung außer 1X2 und Doppelter Chance. Sie stehen nicht in der Tabelle oben.</div><div class="zlist">${voidF.map((t) => zCard(t)).join("")}</div>`, { id: "zvoid" }) : "";
    const zFilters = `<div class="zfilt">
      ${seg([["alle", "Fußball + NFL"], ["fb", "Fußball"], ["nfl", "NFL"]], U.zSp, "zsp")}
      ${seg([["alle", "alle Ampeln"], ["solide", "solide"], ["riskant", "riskant"], ["value", "Value"]], U.zTier, "ztier")}
      ${seg([["alle", "alle Bänder"], ["safe", "Sicher"], ["mid", "Mittel"], ["high", "Hoch"], ["lotto", "Lotto"]], U.zBand || "alle", "zband")}
      ${seg([["heute", "Heute"], ["7", "7 Tage"], ["alle", "Alle"]], U.zRange, "zrange")}
      ${seg([["alle", "alle Ausgänge"], ["treffer", "Treffer"], ["fehlschlag", "Fehlschlag"]], U.zHit, "zhit")}
    </div>`;
    const detail = `<div class="zblock"><h3 class="xh3">Einzelne Tipps${sm.n ? " (" + sm.n + (sm.n !== (rp.rows || []).length ? " von " + (rp.rows || []).length : "") + ")" : ""}</h3>
      ${zFilters}${sum}${shown.length ? list : ""}${openFold}${voidFold}</div>`;
    const btSect = (sp, lab) => { const b = bt && bt[sp]; if (!b) return ""; const tr = b.safe12 ? b.safe12.solide : b.safe.tiers && b.safe.tiers["0.7"]; const v = b.value && b.value["0.03"];
      return `<h3 class="xh3">${esc(lab)}</h3><table class="t"><thead><tr><th>vorhergesagt</th><th class="r">n</th><th class="r">Ø vorh.</th><th class="r">getroffen</th></tr></thead><tbody>${b.calib.mix.map((x) => `<tr><td>${Math.round(x.lo * 100)}–${Math.round(x.hi * 100)} %</td><td class="r">${x.n.toLocaleString("de-DE")}</td><td class="r">${P(x.pm, 1)}</td><td class="r">${P(x.hit, 1)}</td></tr>`).join("")}</tbody></table>
      <div class="hint">${b.games.toLocaleString("de-DE")} Spiele, ${b.legs.toLocaleString("de-DE")} bewertete Märkte. Kalibrierfehler gemischt ${P(b.calib.errMix, 1)} gegen reines Modell ${P(b.calib.errPure, 1)}. ${tr ? `Sichere Tipps (solide${b.safe12 ? ", Fair-Quote ab 1,20" : ""}, Testzeitraum): ${tr.test.n.toLocaleString("de-DE")}, getroffen ${P(tr.test.hit, 1)} bei ${P(tr.test.pm, 1)} vorhergesagt.` : ""} ${v ? `Value (Edge ≥ 3 %, echte Quoten): Training ${SG(v.train.roi * 100, 1)} %, Test ${SG(v.test.roi * 100, 1)} % ROI → kein belegter Value.` : ""}${b.bands ? " " + ["mid","high","lotto"].filter((id) => b.bands[id] && b.bands[id].test && b.bands[id].test.n).map((id) => { const x = b.bands[id], B = E.BAND_OF[id]; const tes = x.test, ro = x.testOdds; return `${B.l}: Test n ${tes.n}, getroffen ${P(tes.hit, 1)} bei ${P(tes.pm, 1)} vorhergesagt${ro && ro.n ? ", ROI " + SG(ro.roi * 100, 1) + " % (n " + ro.n + ")" : ""}`; }).join(" · ") + ". Höhere Quoten schwanken stark; ein Vorteil ist nicht belegt." : ""}</div>`; };
    return `<div class="stack">${honest()}<section class="sect"><h2>Zeugnis: echte Tipps (Papierwetten)</h2>${live}${detail}</section>
    ${slipZeugnis()}${tuneSect()}<section class="sect"><h2>Zeugnis: Backtest</h2>${bt ? `<div class="hint">Gleiche Bewertungslogik auf vergangenen Spielen (Walk-forward; NFL vereinfacht ohne Wetter/QB/EPA). Stand ${esc(new Date(bt.generatedAt).toLocaleDateString("de-DE", { timeZone: "Europe/Berlin" }))}.</div>${btSect("fb", "Fußball")}${btSect("nfl", "NFL")}` : `<div class="hint">Backtest-Daten fehlen (data/expert_bt.json).</div>`}</section>${rgHint()}</div>`;
  }
  /* ---------- Tagesscheine ---------- */
  let slipMemo = null, slipLogP = null;
  const slipDay = () => { const days = daysOf(); const r = resolved(); return r.all ? (days.includes(S.today) ? S.today : days[0] || S.today) : r.day; };
  const slipOpt = () => (E.SLIP_OPTS.some((x) => x.id === u().exSlipOpt) ? u().exSlipOpt : "alle");
  function daySlips(day, opt = slipOpt()) {
    const X = data(); const dd = opt === "nfl" ? S.today : day; if (slipMemo && slipMemo.X === X && slipMemo.day === dd && slipMemo.opt === opt) return slipMemo.v;
    const meta = (key) => { const r = X.rowOf.get(key); return r ? { ts: r.g.ts, day: gDay(r.g), title: gTitle(r.g), comp: S.model.compName(r.g.comp) } : null; };
    const v = E.buildDaySlips(X.all, { day: dd, meta, opt }); slipMemo = { X, day: dd, opt, v }; return v;
  }
  /** Zeitraum der NFL-Scheine als Text, z. B. „So 06.12.–Di 08.12.“ (deutsche Zeit; das Montagsspiel beginnt Di früh). */
  const nflPeriod = (res) => { const ds = [...new Set(res.slips.flatMap((x) => (x.slip ? x.slip.legs.map((l) => String(l.ts).slice(0, 10)) : [])))]; const X = data(); const w = E.nflWeek(S.today);
    const now = Date.now(); const games = [...X.rowOf.values()].filter((r) => r.g.sp === "nfl" && gDay(r.g) >= w.from && gDay(r.g) <= w.to && berlinToUtc(r.g.ts).getTime() > now).map((r) => gDay(r.g)).sort(); const a = games[0] || ds.sort()[0] || w.from, b = games[games.length - 1] || w.to;
    return { txt: a === b ? dayName(a) : dayName(a) + "–" + dayName(b), w, n: games.length }; };
  /** Protokoll der Tagesscheine (data/slips.json) erst bei Bedarf laden, mit Zwischenspeicher für offline. */
  function slipLog() {
    if (S.slipLog !== undefined) return S.slipLog;
    if (!slipLogP) slipLogP = (async () => { let j = null; try { const r = await fetch("data/slips.json", { cache: "no-cache" }); if (r.ok) j = await r.json(); } catch (e) { /* offline */ }
      if (j && j.slips) { S.slipLog = j.slips; try { await S.store.set("slipsCache", j.slips); } catch (e) { /* Speicher voll */ } } else S.slipLog = (await S.store.get("slipsCache", null)) || [];
      render(); })();
    return null;
  }
  const slipLegHtml = (l) => `<li class="xsl"><div class="xsl-h"><span class="xsl-t">${esc((l.sp === "nfl" && slipOpt() === "nfl" ? dayName(String(l.ts).slice(0, 10)).slice(0, 2) + " " : "") + String(l.ts).slice(11, 16))}</span><b>${esc(l.title)}</b></div>
    <div class="xsl-l">${esc(l.label)}</div><div class="bkrow"><span class="bk bk-ok" data-bk="ok">Buchmacher <b>${D(l.o, 2)}</b>${l.src ? ` <span class="bk-s">(${esc(l.src)})</span>` : ""}</span><span class="hint">Modell ${pc(l.p)} · Markt ${pc(l.ip)}</span></div></li>`;
  function slipCard(x, i) {
    const B = x.band; if (!x.slip) return `<article class="card xslip xslip-none" data-band="${B.id}"><div class="meta"><span>Schein ${i + 1} · ${esc(B.l)}</span><span>kein Schein</span></div><div class="xleg"><b>Kein Schein in diesem Band.</b></div><div class="hint">${esc(x.why)}</div></article>`;
    const sl = x.slip; const inSlip = sl.legs.every((l) => slip().some((q) => q.key === l.key && q.id === l.id));
    return `<article class="card xslip" data-band="${B.id}"><div class="meta"><span>Schein ${i + 1} · ${esc(B.l)}</span><span>${sl.legs.length} Beine</span></div>
      <div class="xnums"><div><b>${D(sl.o, 2)}</b><span>Gesamtquote</span></div><div><b>${pc(sl.p)}</b><span>Modell-Chance</span></div><div><b>${sl.ip === null ? "–" : pc(sl.ip)}</b><span>Markt-Chance</span></div><div>${pill({ t: sl.r.t, l: sl.r.l })}</div></div>
      <ul class="xslegs">${sl.legs.map(slipLegHtml).join("")}</ul>
      <div class="hint">Gewinn bei 10 € Einsatz: ${D(sl.o * 10 - 10, 2)} €, wenn alle Beine treffen. Die Modell-Chance ist das Produkt der Beinchancen (unabhängige Spiele).</div>
      <div class="row"><button class="btn grow" data-act="xslipadd" data-v="${B.id}" ${inSlip ? "disabled" : ""}>${inSlip ? "Im Schein" : "+ Schein"}</button></div></article>`;
  }
  function viewTag() {
    const X = data(); const day = slipDay(); const days = daysOf(); const counts = {};
    for (const [key, tips] of X.byKey) { const r = X.rowOf.get(key); if (r && tips.some((t) => E.priceOf(t))) { const d = gDay(r.g); counts[d] = (counts[d] || 0) + 1; } }
    const opt = slipOpt(); const nfl = opt === "nfl"; const res = daySlips(day, opt); const per = nfl ? nflPeriod(res) : null;
    const dp = nfl ? `<div class="hint xnflweek"><b>NFL-Woche:</b> ${esc(per.txt)} · ${per.n} Spiel${per.n === 1 ? "" : "e"} noch offen. Zeitraum: alle NFL-Spiele bis einschließlich Montagsspiel (Anstoß Di früh deutscher Zeit); bereits begonnene Spiele fallen weg.</div>` : datePicker({ days, counts, inputId: "x-pdate" });
    const optSel = `<div class="xslipopt">${seg(E.SLIP_OPTS.map((x) => [x.id, x.l]), opt, "xslipopt", 'aria-label="Scheine aus"')}</div>`;
    const title = nfl ? "NFL-Scheine · Woche " + per.txt : (opt === "fb" ? "Fußball-Scheine · " : "Tagesscheine · ") + (day === S.today ? "heute" : dayName(day));
    return `<div class="stack">${honest()}${optSel}${dp}
      <section class="sect"><h2>${esc(title)}</h2>
      <div class="hint xmethod"><b>Methode:</b> ${esc(E.SLIP_METHOD)}</div>${fold("Genauer: so wird ein Schein gebaut", `<div class="hint">${esc(E.SLIP_DETAIL)}</div>`, { id: "xslipd" })}
      <div class="hint">${res.nGames} ${nfl ? "NFL-" : opt === "fb" ? "Fußball" : ""}Spiele mit echten Quoten im Rennen, ${res.nLegs} mögliche Beine. Nur Spiele, die noch nicht begonnen haben.${nfl ? " Je Spiel höchstens ein Bein (Sieger, Spread oder Total)." : ""}</div>
      ${res.slips.map(slipCard).join("")}</section>${rgHint()}</div>`;
  }
  /** Gelernte Feinabstimmung (js/tune.js): was die Pipeline zuletzt gefittet hat. */
  function tuneSect() {
    const t = TU.tune(), src = TU.tuneSrc(); const f = t.fb, n = t.nfl; const pct = (x) => Math.round(x * 100) + " %";
    const rows = [["Fußball 1X2: Modellanteil", pct(f.w) + " (Rest Marktquote)"], ["Fußball 1X2: Platt-Kalibrierung", f.platt ? "an (Markt leicht zu flach: Favoriten und Remis etwas unterschätzt)" : "aus"], ["Fußball Tore (Über/Unter, beide treffen): Modellanteil", pct(f.wOu) + (f.wOu < 1 ? " – Torerwartung an die Über/Unter-Quote angepasst" : "")],
      ["NFL Spread: Modellanteil", pct(n.wS)], ["NFL Total: Modellanteil", pct(n.wT)], ["NFL Streuung Sieg / Handicap / Total", D(n.sdW, 1) + " / " + D(n.sdM, 1) + " / " + D(n.sdT, 1) + " Pkt."]];
    return `<section class="sect"><h2>Feinabstimmung (lernt automatisch)</h2><table class="t"><tbody>${rows.map((r) => `<tr><td>${esc(r[0])}</td><td class="r">${esc(r[1])}</td></tr>`).join("")}</tbody></table>
      <div class="hint">${src ? `Stand ${esc(src.at ? new Date(src.at).toLocaleDateString("de-DE") : "–")}, gefittet auf ${src.nFb ? src.nFb.toLocaleString("de-DE") : "–"} Fußball- und ${src.nNfl ? src.nNfl.toLocaleString("de-DE") : "–"} NFL-Spielen.` : "Noch keine gelernten Werte geladen – es gelten die Standardwerte."} Die Pipeline fittet diese Werte täglich neu auf allen abgeschlossenen Spielen. Geprüft wurde das Verfahren walk-forward (nur frühere Spiele, Test auf den letzten 40 %): Log-Loss Fußball 1X2 0,9931 → 0,9909, Über/Unter 2,5 0,685 → 0,676, NFL Sieger 0,608 → 0,602. Das heißt: genauer, aber im Kern auf Marktniveau – kein belegter Vorteil gegenüber den Buchmachern.</div></section>`;
  }
  function slipZeugnis() {
    const log = slipLog(); const bt = S.auto && S.auto.expertBt; const zo = E.SLIP_OPTS.some((x) => x.id === u().zSlipOpt) ? u().zSlipOpt : "alle"; const zlab = E.SLIP_OPTS.find((x) => x.id === zo).l;
    const fmtRoi = (x) => SG(x * 100, 1).replace("-", "−") + " %";
    const btRow = (v, lab, b) => { const a = v && v[b.id] && v[b.id].all; return a && a.n ? `<tr><td>${esc(lab)} · ${esc(b.l)}</td><td class="r">${a.n}</td><td class="r">${pc(a.hit)}</td><td class="r">${pc(a.pm)}</td><td class="r">${a.ipm ? pc(a.ipm) : "–"}</td><td class="r">${fmtRoi(a.roi)}</td></tr>` : ""; };
    const btRows = (sp, lab, key = "trust" + E.SLIP.trust) => { const v = bt && bt[sp] && bt[sp].slips && bt[sp].slips[key]; return v ? E.SLIP_BANDS.map((b) => btRow(v, lab, b)).join("") : ""; };
    const head = `<thead><tr><th>Schein</th><th class="r">n</th><th class="r">getroffen</th><th class="r">Modell</th><th class="r">Markt</th><th class="r">ROI</th></tr></thead>`;
    let live = `<div class="hint">Protokoll wird geladen …</div>`;
    if (log) { const rep = E.slipReport(log, (S.auto && S.auto.predlog) || []); const by = rep.byOpt[zo]; const mine = rep.rows.filter((r) => (r.opt || "alle") === zo);
      const rows = E.SLIP_BANDS.map((b) => { const a = by[b.id]; return `<tr><td>${esc(b.l)}</td><td class="r">${a.n}${a.open ? ` <small>(+${a.open} offen)</small>` : ""}</td><td class="r">${a.n ? pc(a.hit) : "–"}</td><td class="r">${a.n ? pc(a.pm) : "–"}</td><td class="r">${a.n && a.ipm ? pc(a.ipm) : "–"}</td><td class="r">${a.n ? fmtRoi(a.roi) : "–"}</td></tr>`; }).join("");
      const recent = mine.slice(0, 24).map((r) => `<tr><td>${esc((zo === "nfl" ? "Wo. ab " : "") + dayName(r.day))}</td><td>${esc(E.SLIP_BAND_OF[r.band].l)}</td><td class="r">${D(r.o, 2)}</td><td class="r">${pc(r.p)}</td><td class="r">${r.res.st === "win" ? "✓ +" + D(r.res.pnl, 2) : r.res.st === "lose" ? "✗ −1,00" : r.res.st === "void" ? "ungültig" : "offen"}</td></tr>`).join("");
      live = mine.length ? `<table class="t">${head}<tbody>${rows}</tbody></table><div class="hint">${zo === "nfl" ? "Je NFL-Woche und Band ein Schein" : "Je Tag und Band ein Schein"} (${esc(zlab)}), protokolliert bis zum Anstoß seines ersten Spiels. Getroffen heißt: alle Beine getroffen; ein Bein mit „Einsatz zurück“ zählt als Quote 1,0. ROI bei 1 Einheit je Schein zur echten Gesamtquote. ${by.all.n < 30 ? "<b>Noch wenige abgerechnete Scheine – erst ab etwa 30 je Band aussagekräftig.</b>" : ""}</div>
        ${fold("Einzelne Scheine (neueste zuerst)", `<table class="t"><thead><tr><th>${zo === "nfl" ? "Woche" : "Tag"}</th><th>Band</th><th class="r">Quote</th><th class="r">Modell</th><th class="r">Ergebnis</th></tr></thead><tbody>${recent}</tbody></table>`, { id: "xslipl" })}` : `<div class="hint">Noch keine protokollierten Scheine für „${esc(zlab)}“. Die Pipeline legt sie ${zo === "alle" ? "ab Version 1.8.0" : "ab Version 1.9.0"} bei jedem Lauf an und rechnet sie nach den Spielen automatisch ab.</div>`; }
    const btt = zo === "alle" ? btRows("fb", "Fußball") + btRows("nfl", "NFL") : zo === "fb" ? btRows("fb", "Fußball") : (btRows("nfl", "NFL-Woche", "week" + E.SLIP.trust) || btRows("nfl", "NFL"));
    const btNote = zo === "nfl" ? "Walk-forward auf vergangenen NFL-Wochen (je Woche ein Schein je Band aus allen Spielen der Woche), Märkte Sieger, Spread und Total mit Schlusskursen." : "Walk-forward auf vergangenen Spieltagen, nur mit Märkten, für die es historische Quoten gibt (Fußball: 1X2 und Über/Unter 2,5; NFL: Sieger, Spread, Total), Eröffnungskurse.";
    return `<section class="sect"><h2>Zeugnis: Tagesscheine</h2><div class="xslipopt">${seg(E.SLIP_OPTS.map((x) => [x.id, x.l]), zo, "zslipopt", 'aria-label="Zeugnis für"')}</div>${live}${btt ? `<h3 class="xh3">Backtest der Schein-Methode${zo === "alle" ? "" : " · " + esc(zlab)}</h3><table class="t">${head}<tbody>${btt}</tbody></table><div class="hint">${btNote} Ein ROI unter 0 heißt: die Marge frisst den Vorteil.</div>` : ""}</section>`;
  }
  function view(sub) { const body = sub === "tag" ? viewTag() : sub === "spiele" ? viewSpiele() : sub === "value" ? viewValue() : sub === "schein" ? viewSchein() : sub === "zeugnis" ? viewZeugnis() : viewTipps(); return header("Tippexperte", "Sucht in allen anstehenden Spielen die stärksten Beine") + `<div class="stack">${d.subnav()}${body}</div>`; }
  async function act(a, b, v) {
    const U = u(); switch (a) {
      case "xband": U.exBand = v; U.exN = 20; break; case "xjband": U.exJBand = v; break; case "zband": U.zBand = v; break; case "zsp": U.zSp = v; break; case "ztier": U.zTier = v; break; case "zrange": U.zRange = v; break; case "zhit": U.zHit = v; break; case "zmore": U.zN = Math.max(U.zN || 30, (E.report((S.auto && S.auto.predlog) || []).rows || []).length); break; case "xsp": U.exSp = v; break; case "xsort": U.exSort = v; break; case "xall": U.exAll[v] = true; { const id = "xg-" + v.replace(/[^a-z0-9]/gi, "").slice(-40); S.foldState[id] = true; S.foldState.xbets = true; } break; case "xspiele": location.hash = "#/experte/spiele"; return true; case "xodds": U.exOdds = v; break; case "xmore": U.exN += 20; break;
      case "xadd": { const l = { key: b.dataset.k, id: b.dataset.m }; if (!slip().some((x) => x.key === l.key && x.id === l.id)) { slip().push(l); await save(); toast("Zum Schein hinzugefügt (" + slip().length + " Beine)"); } break; }
      case "xshare": { const legs = legsOfSlip().filter((l) => !l.gone); if (!legs.length) return true; const tot = Number(String(S.settings.exTotal || "").replace(",", ".")); const ev = E.slipEval(legs, { totalOdds: tot > 1 ? tot : undefined });
        const text = PL.slipText(legs, ev, gTitle, S.model.fmtTs); await shareSlip(text, v === "img"); return true; }
      case "xslipopt": U.exSlipOpt = v; break; case "zslipopt": U.zSlipOpt = v; break;
      case "xslipadd": { const res = daySlips(slipDay()); const x = res.slips.find((y) => y.band.id === v); if (!x || !x.slip) return true; let n = 0; for (const l of x.slip.legs) if (!slip().some((q) => q.key === l.key && q.id === l.id)) { slip().push({ key: l.key, id: l.id }); n++; } await save(); toast("Schein übernommen (" + slip().length + " Beine im Schein)"); break; }
      case "xdel": slip().splice(Number(v), 1); await save(); break;
      case "xclear": S.settings.exSlip = []; S.settings.exTotal = ""; await save(); break;
      case "xtake": { const { s } = safeList(); const X = data(); const pr = resolved(); let list; if (!pr.all) list = E.suggestSlips(s, X.byKey, X.cells, {}); else { list = []; const by = new Map(); for (const t of s) { const r = X.rowOf.get(t.key); if (!r) continue; const day = gDay(r.g); if (!by.has(day)) by.set(day, []); by.get(day).push(t); } for (const [, ls] of [...by.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))) list.push(...E.suggestSlips(ls, X.byKey, X.cells, {})); } const sg = list[Number(v)]; if (sg) { S.settings.exSlip = sg.legs.map((l) => ({ key: l.key, id: l.id })); S.settings.exTotal = ""; await save(); toast("Vorschlag übernommen – trage die Quoten deines Buchmachers ein."); window.scrollTo(0, 0); } break; }
      case "xaddown": { S.foldState.xform = true; const id = idFromForm(); if (!id) return true; const o = Number(String(U.exO).replace(",", ".")); if (U.exO && !(o > 1)) { toast("Quote muss über 1 liegen."); return true; } slip().push({ key: U.exG, id, odds: o > 1 ? o : undefined }); U.exL = ""; U.exO = ""; await save(); toast("Bein hinzugefügt"); break; }
      default: return false;
    }
    render(); return true;
  }
  async function onChange(e) {
    const t = e.target, id = t.id, U = u(); if (!/^x-/.test(id || "")) return false; if (/^x-[gtslo]$/.test(id)) S.foldState.xform = true;
    if (id === "x-solid") U.exSolid = t.checked; else if (id === "x-mini") U.exMini = t.checked; else if (id === "x-g") { U.exG = t.value; U.exS = ""; } else if (id === "x-t") { U.exT = t.value; U.exS = ""; } else if (id === "x-s") U.exS = t.value; else if (id === "x-l") { U.exL = t.value; return true; } else if (id === "x-o") { U.exO = t.value; return true; }
    else if (id === "x-budget") { S.settings.exBudget = t.value; await save(); } else if (id === "x-total") { S.settings.exTotal = t.value; await save(); }
    render(); return true;
  }
  /** Kurzinfo für Top-Tipps: Anzahl solider Tipps am gewählten Tag (bzw. allen Tagen). */
  function teaser() { try { const X = data(); const pr = resolved(); const s = E.safePicks(X.all.filter((t) => { const r = X.rowOf.get(t.key); return r && inPick(gDay(r.g), pr); }), { pMax: 1 / 1.2 }).filter((t) => t.rating.k === "solide"); return s.length; } catch (e) { return 0; } }
  return { view, act, onChange, teaser, data, gameBets, warm };
}
