// Tippexperte (Oberfläche): Sichere Tipps, Value-Kandidaten, Schein-Assistent (Vorschläge + eigener Schein), Zeugnis.
// Rechenlogik in expert.js; hier nur Darstellung, Filter und Speichern des eigenen Scheins (Einstellungen auf dem Gerät).
import * as E from "./expert.js"; import * as M from "./model.js"; import * as C from "./calc.js"; import * as NC from "./nflcmp.js"; import { berlinToUtc } from "./auto.js"; import { dayName } from "./live.js";

export function createExpert(d) {
  const { S, esc, fold, field, sel, seg, pill, toast, render, topRows, header, gTitle, rgHint, datePicker, gameDays, gDay, pickResolved, inPick } = d;
  const { D, P } = M; const SG = (x, d) => M.SG(x, d).replace("-", "−"); const pc = (x) => P(x, 0); const pr = (lo, hi) => Math.round(lo * 100) + "–" + Math.round(hi * 100) + " %";
  const keyOf = (g) => (g.sp === "fb" ? C.fbKey(g) : C.nflKey(g)); const nmOf = (g) => (g.sp === "fb" ? { h: S.model.fbNm(g.h), a: S.model.fbNm(g.a) } : { h: S.model.NFL_NAMES[g.h] || g.h, a: S.model.NFL_NAMES[g.a] || g.a });
  const qbOf = (g) => { const a = g.sp === "nfl" && S.autoFx ? S.autoFx[C.nflKey(g)] : null; return a && a.qb ? a.qb : null; };
  const nOf = (g) => { if (g.sp === "fb") return Math.min(S.model.fbTeam(g.h).g || 0, S.model.fbTeam(g.a).g || 0); const p = (k) => (S.model.NFL_PRESETS.find((q) => q.t === k) || {}).n || 0; return Math.min(p(g.h), p(g.a)); };
  let cache = null;
  function data() {
    const rows = topRows(); if (cache && cache.rows === rows && cache.today === S.today) return cache; const now = Date.now();
    const X = E.analyzeAll(rows, { today: S.today, notStarted: (g) => berlinToUtc(g.ts).getTime() > now, keyOf, nm: nmOf, qbOf, nOf });
    cache = { rows, today: S.today, ...X, ranks: fbRanks() }; return cache;
  }
  function fbRanks() { const by = {}; for (const [k, t] of Object.entries(S.model.FB_TM)) (by[t.lg] = by[t.lg] || []).push([k, t]); const out = {};
    for (const arr of Object.values(by)) { const att = arr.slice().sort((x, y) => y[1].a - x[1].a), def = arr.slice().sort((x, y) => x[1].d - y[1].d); att.forEach(([k], i) => { out[k] = { att: i + 1, n: arr.length }; }); def.forEach(([k], i) => { out[k].def = i + 1; }); } return out; }
  const u = () => S.ui; const ui0 = { exSp: "alle", exOdds: "1.2", exSolid: false, exN: 20, exG: "", exT: "sieger", exS: "h", exL: "", exO: "" }; for (const k in ui0) if (S.ui[k] === undefined) S.ui[k] = ui0[k];
  const daysOf = () => gameDays();
  const resolved = () => pickResolved(daysOf());
  const inRange = (g) => inPick(gDay(g), resolved()) && (u().exSp === "alle" || g.sp === u().exSp);
  const whenTxt = () => { const r = resolved(); return r.all ? "an den anstehenden Tagen" : r.day === S.today ? "heute" : "am " + dayName(r.day); };
  const slip = () => (S.settings.exSlip = S.settings.exSlip || []); const save = async () => { await S.store.set("settings", S.settings); };
  const whyOf = (t) => { const X = data(); const r = X.rowOf.get(t.key); if (!r) return ""; const nm = nmOf(r.g);
    if (r.g.sp === "nfl") { const au = S.auto && S.auto.auto; const teams = NC.mergeTeams(au && au.nflTeam, S.model.NFL_PRESETS); const cmp = NC.buildCompare(teams, r.g.h, r.g.a, {}); const wx = S.model.NFL_WX_ ? S.model.NFL_WX_[r.g.ts + "|" + r.g.h] : null; return E.reasonNfl(t, r, cmp, { nm, wx }).replace(/-(?=\d)/g, "−"); }
    const a = S.autoFx && S.autoFx[C.fbKey(r.g)]; return E.reasonFb(t, r, { nm, rk: { h: X.ranks[r.g.h], a: X.ranks[r.g.a] }, fx: a && a.f }).replace(/-(?=\d)/g, "−"); };
  const head = (t) => { const r = data().rowOf.get(t.key); return r ? { g: r.g, when: S.model.fmtTs(r.g.ts), comp: S.model.compName(r.g.comp) } : null; };
  const warnHtml = (t) => { const w = [...t.warn.hard, ...t.warn.soft]; return w.length ? `<div class="xwarn">${w.map((x) => `<span>⚠ ${esc(x)}</span>`).join("")}</div>` : ""; };
  function tipCard(t, i) {
    const h = head(t); if (!h) return ""; const inSlip = slip().some((l) => l.key === t.key && l.id === t.id);
    return `<article class="card xtip" data-key="${esc(t.key)}"><div class="meta"><span>${esc((i !== undefined ? i + 1 + ". " : "") + h.when + " · " + h.comp)}</span><span>${esc(t.fam + (t.alt ? " · Alternativlinie" : ""))}</span></div>
    <h3 class="title">${esc(gTitle(h.g))}</h3><div class="xleg"><b>${esc(t.label)}</b>${pill({ t: t.rating.t, l: t.rating.l })}</div>
    <div class="xnums"><div><b>${pc(t.p)}</b><span>Chance</span></div><div><b>${pr(t.lo, t.hi)}</b><span>Spanne</span></div><div><b>${D(t.fair, 2)}</b><span>Fair-Quote</span></div><div><b>${D(t.minOdds, 2)}</b><span>lohnt ab</span></div></div>
    ${t.odds ? `<div class="hint">Buchmacher: ${D(t.odds, 2)}${t.assumed ? " (angenommen, nur die Linie ist bekannt)" : ""} · Edge ${SG(t.edge * 100, 1)} %</div>` : `<div class="hint">Keine Buchmacherquote für diesen Markt: nur die Fair-Quote.${t.alt ? " Alternativlinie – nicht jeder Buchmacher bietet genau diese Linie." : ""}</div>`}
    <div class="xwhy"><b>Warum:</b> ${esc(whyOf(t))}${t.n ? ` · Stichprobe ${t.n} Spiele je Team` : ""}</div>${warnHtml(t)}
    <div class="row"><button class="btn grow" data-act="xadd" data-k="${esc(t.key)}" data-m="${esc(t.id)}" ${inSlip ? "disabled" : ""}>${inSlip ? "Im Schein" : "+ Schein"}</button><button class="btn primary grow" data-act="open" data-id="${h.g.id}">Analyse</button></div></article>`;
  }
  const honest = () => { const bt = S.auto && S.auto.expertBt; const fbv = bt && bt.fb && bt.fb.value && bt.fb.value["0.03"]; const lb = S.auto && S.auto.learn && S.auto.learn.backtest && S.auto.learn.backtest.overall;
    return `<div class="callout warn xhonest"><b>Ehrlich gesagt:</b> Das Tool schlägt den Markt laut Backtest bisher nicht${lb ? ` (Fußball-Value-Wetten ${SG(lb.roi * 100, 1).replace("-", "−")} % ROI, ${lb.n.toLocaleString("de-DE")} Wetten)` : fbv ? ` (Fußball, Edge ≥ 3 %: ${SG(fbv.test.roi * 100, 1).replace("-", "−")} % ROI)` : ""}. „Sichere Tipps“ treffen oft, sind wegen der Buchmachermarge aber kein Gewinnrezept. „Heute kein guter Tipp“ ist eine gültige Antwort.</div>`; };
  const dateBar = () => { const days = daysOf(); const counts = {}; const X = data();
    for (const t of E.safePicks(X.all.filter((tip) => { const r = X.rowOf.get(tip.key); return r && (u().exSp === "alle" || r.g.sp === u().exSp); }), { pMax: pMax() })) { if (u().exSolid && t.rating.k !== "solide") continue; const r = X.rowOf.get(t.key); const day = gDay(r.g); counts[day] = (counts[day] || 0) + 1; }
    return datePicker({ days, counts, inputId: "x-pdate" }); };
  const filters = () => `${dateBar()}${seg([["alle", "Fußball + NFL"], ["fb", "Fußball"], ["nfl", "NFL"]], u().exSp, "xsp")}`;
  const pMax = () => Math.min(E.EXPERT.pMax, 1 / Number(u().exOdds || 1.2));
  const safeList = () => { const X = data(); const all = X.all.filter((t) => { const r = X.rowOf.get(t.key); return r && inRange(r.g); }); let s = E.safePicks(all, { pMax: pMax() }); if (u().exSolid) s = s.filter((t) => t.rating.k === "solide"); return { s, nGames: new Set(all.map((t) => t.key)).size, nMk: all.length }; };

  function viewTipps() {
    const { s, nGames, nMk } = safeList(); const shown = s.slice(0, u().exN); const solid = s.filter((t) => t.rating.k === "solide").length;
    return `<div class="stack">${honest()}${filters()}
    <div><div class="hint" style="margin-bottom:6px">Quote je Bein mindestens (fair)</div>${seg([["1.1", "1,10"], ["1.2", "1,20"], ["1.35", "1,35"], ["1.5", "1,50"]], u().exOdds, "xodds")}</div>
    <label class="check"><input id="x-solid" type="checkbox" ${u().exSolid ? "checked" : ""}>nur „solide“</label>
    <section class="sect"><h2>Sichere Tipps (${shown.length} von ${s.length})</h2><div class="hint">${nGames} Spiele und ${nMk.toLocaleString("de-DE")} Märkte durchsucht; je Spiel das Bein mit der höchsten unteren Spanne. Wahrscheinlichkeiten marktgemischt (Fußball 10 % Modell, NFL-Spread 20 %, Total 10 %), Spanne = reines Modell bis Markt ± 2 pp. ${solid} davon „solide“ (untere Spanne ≥ 70 %, ohne Warnung).</div>
    ${shown.length ? `<div class="cards">${shown.map((t, i) => tipCard(t, i)).join("")}</div>${s.length > shown.length ? `<button class="btn" data-act="xmore">Mehr anzeigen</button>` : ""}` : `<div class="empty"><b>${resolved().all ? "Kein guter Tipp in diesem Zeitraum." : resolved().day === S.today ? "Heute kein guter Tipp." : "Kein guter Tipp am " + dayName(resolved().day) + "."}</b><div>Mit den aktuellen Filtern erfüllt kein Bein die Mindestquote und die Sicherheitsregeln. Das ist eine ehrliche Antwort, kein Fehler.</div></div>`}</section>
    ${fold("So liest du einen Tipp", `<div class="hint"><b>Fair-Quote</b> = 1 / Wahrscheinlichkeit. <b>Lohnt ab</b> = 1 / untere Spanne: Erst ab dieser Buchmacherquote hat das Bein auch im vorsichtigen Fall keinen Nachteil. <b>Solide</b>: untere Spanne ≥ 70 % und keine Warnung (Backtest: solche Beine trafen im Testzeitraum zu 91 % im Fußball und 78 % in der NFL, ziemlich genau wie vorhergesagt). <b>Riskant</b>: Warnung oder unsichere Spanne. <b>Finger weg</b>: untere Spanne unter 50 % oder harte Warnung (z. B. Stamm-QB fällt wahrscheinlich aus, Team ohne Rating).</div>`)}${rgHint()}</div>`;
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
      out.push({ ...t, odds: l.odds > 1 ? l.odds : null, cells: X.cells.get(l.key), g: r.g }); } return out; }
  function customTip(r, l) { const X = data(); const D0 = X.cells.get(l.key); const ids = [l.id]; const p = E.probAll(D0.mix, ids); const ps = [p]; if (D0.pure) ps.push(E.probAll(D0.pure, ids)); if (D0.mkt) ps.push(E.probAll(D0.mkt, ids));
    const lo = Math.max(0.001, Math.min(...ps) - E.EXPERT.bandC), hi = Math.min(0.999, Math.max(...ps) + E.EXPERT.bandC); const w = E.warnsFor(r, l.id, { qb: qbOf(r.g) });
    return { key: l.key, id: l.id, label: E.label(l.id, nmOf(r.g), r.g.sp), fam: E.family(l.id), p, lo, hi, fair: 1 / p, minOdds: 1 / lo, warn: w, rating: E.rate(p, lo, w.hard.length > 0, w.soft.length > 0), sp: r.g.sp }; }
  const budget = () => Number(S.settings.exBudget) || 0;
  function slipBlock(legs, ev, o = {}) {
    const st = ev.stake; const need = 1 / Math.max(1e-9, ev.Plo); const typ = ev.fair / (1 + ev.mTyp); const vd = E.verdict(ev, legs);
    const stakeTxt = ev.odds ? (st.f > 0 ? `Einsatz höchstens ${P(st.f, 1)} des Budgets${st.eur !== null ? " = " + D(st.eur, 2) + " €" : ""} (¼ Kelly${st.capped ? ", auf 1 % gedeckelt" : ""}).` : `Einsatzempfehlung: 0 € – kein rechnerischer Vorteil. Wer trotzdem spielt: nur als Unterhaltung, höchstens 1 % des Budgets${budget() ? " (" + D(budget() * 0.01, 2) + " €)" : ""}.`) : `Einsatz nur, wenn der Buchmacher mindestens ${D(need, 2)} bietet; dann höchstens ¼ Kelly, maximal 1 % des Budgets${budget() ? " (" + D(budget() * 0.01, 2) + " €)" : ""}. Üblich wären eher ca. ${D(typ, 2)} – dann 0 €.`;
    return `<div class="xlegs">${legs.map((l, i) => `<div class="xlrow"><div><b>${esc(l.label)}</b><small>${esc(l.g ? gTitle(l.g) : "")} · ${pc(l.p)} (${pr(l.lo, l.hi)})${l.odds ? " · Quote " + D(l.odds, 2) : ""}</small></div>${pill({ t: l.rating.t, l: l.rating.l })}${o.own ? `<button class="btn quiet sm" data-act="xdel" data-v="${i}" aria-label="Bein entfernen">✕</button>` : ""}</div>`).join("")}</div>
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
    ${ok.length ? `<div class="fgrid">${field(sameGame ? "Gesamtquote vom Buchmacher (Bet-Builder)" : "Gesamtquote vom Buchmacher (optional)", `<input id="x-total" inputmode="decimal" value="${esc(S.settings.exTotal || "")}" placeholder="${sameGame ? "Pflicht für faire Bewertung" : "sonst Produkt der Einzelquoten"}">`)}</div>${sameGame ? `<div class="hint">Beine im selben Spiel sind korreliert. Der Experte rechnet sie gemeinsam aus einer Verteilung; Bet-Builder-Preise enthalten meist deutlich mehr Marge als Einzelwetten.</div>` : ""}<button class="btn danger" data-act="xclear">Schein leeren</button>` : ""}</section>
    ${fold("Eigenes Bein eintragen", addForm(), { id: "xform", open: !ok.length })}
    <section class="sect"><h2>Vorschläge des Experten</h2><div class="hint">Nur Tipps ${whenTxt()}, je Spiel höchstens ein Bein, Beine verschiedener Tage werden nicht gemischt. Quote je Bein ab ${D(Number(u().exOdds), 2)}; dazu ein Same-Game-Builder mit Korrelation.</div>
    ${dateBar()}
    ${sugg.length ? sugg.map((x, i) => `<article class="card"><div class="meta"><span>${esc(x.kind)}</span></div>${slipBlock(x.legs.map((l) => ({ ...l, g: (X.rowOf.get(l.key) || {}).g })), x.ev)}<button class="btn" data-act="xtake" data-v="${i}">Als meinen Schein übernehmen</button></article>`).join("") : `<div class="empty"><b>Kein Vorschlag.</b><div>Zu wenige „solide“ Beine ${whenTxt()} – lieber keinen Schein als einen schlechten.${pr.all ? " Oder einen einzelnen Tag wählen." : ""}</div></div>`}</section>${rgHint()}</div>`;
  }
  /* ---------- Zeugnis ---------- */
  function viewZeugnis() {
    const rp = E.report((S.auto && S.auto.predlog) || []); const bt = S.auto && S.auto.expertBt;
    const line = (lab, a) => (a && a.n ? `<tr><td>${esc(lab)}</td><td class="r">${a.n}</td><td class="r">${pc(a.hit)}</td><td class="r">${pc(a.pm)}</td><td class="r">${D(a.brier, 3)}</td></tr>` : "");
    const live = rp.all.n ? `<table class="t"><thead><tr><th>Tipps</th><th class="r">n</th><th class="r">Treffer</th><th class="r">erwartet</th><th class="r">Brier</th></tr></thead><tbody>${line("alle", rp.all)}${line("sicher: solide", rp.solide)}${line("sicher: riskant", rp.riskant)}${line("Value", rp.value)}${line("Fußball", rp.fb)}${line("NFL", rp.nfl)}</tbody></table>
      <div class="hint">Log-Loss ${D(rp.all.ll, 3)}; Trefferquote 90-%-Intervall ${pr(rp.all.wl[0], rp.all.wl[1])}. ${rp.all.nBets ? `Papierwetten mit Quote (1 Einheit je Tipp${rp.all.assumed ? ", NFL mit angenommener Standardquote 1,91" : ""}): ${rp.all.nBets}, ROI ${SG(rp.all.roi * 100, 1)} %.` : "Noch keine abgerechneten Tipps mit Buchmacherquote (ROI erst dann)."} ${rp.combo3.n ? `Tages-3er (die drei sichersten soliden Tipps je Tag): ${rp.combo3.n} Tage, getroffen ${pc(rp.combo3.hit)}, erwartet ${pc(rp.combo3.pm)}.` : ""}${rp.all.n < 50 ? " <b>Noch wenige Tipps – das Zeugnis ist erst ab etwa 50–100 abgerechneten Tipps aussagekräftig.</b>" : ""}</div>`
      : `<div class="empty"><b>Noch keine abgerechneten Tipps.</b><div>Die Pipeline protokolliert ab Version 1.6.0 vor jedem Anstoß den sicheren Tipp je Spiel (und Value-Tipps, falls je belegt) und rechnet nach dem Spiel automatisch ab. ${rp.open ? rp.open + " Tipps warten auf ihr Ergebnis." : ""}</div></div>`;
    const btSect = (sp, lab) => { const b = bt && bt[sp]; if (!b) return ""; const tr = b.safe12 ? b.safe12.solide : b.safe.tiers && b.safe.tiers["0.7"]; const v = b.value && b.value["0.03"];
      return `<h3 class="xh3">${esc(lab)}</h3><table class="t"><thead><tr><th>vorhergesagt</th><th class="r">n</th><th class="r">Ø vorh.</th><th class="r">getroffen</th></tr></thead><tbody>${b.calib.mix.map((x) => `<tr><td>${Math.round(x.lo * 100)}–${Math.round(x.hi * 100)} %</td><td class="r">${x.n.toLocaleString("de-DE")}</td><td class="r">${P(x.pm, 1)}</td><td class="r">${P(x.hit, 1)}</td></tr>`).join("")}</tbody></table>
      <div class="hint">${b.games.toLocaleString("de-DE")} Spiele, ${b.legs.toLocaleString("de-DE")} bewertete Märkte. Kalibrierfehler gemischt ${P(b.calib.errMix, 1)} gegen reines Modell ${P(b.calib.errPure, 1)}. ${tr ? `Sichere Tipps (solide${b.safe12 ? ", Fair-Quote ab 1,20" : ""}, Testzeitraum): ${tr.test.n.toLocaleString("de-DE")}, getroffen ${P(tr.test.hit, 1)} bei ${P(tr.test.pm, 1)} vorhergesagt.` : ""} ${v ? `Value (Edge ≥ 3 %, echte Quoten): Training ${SG(v.train.roi * 100, 1)} %, Test ${SG(v.test.roi * 100, 1)} % ROI → kein belegter Value.` : ""}</div>`; };
    return `<div class="stack">${honest()}<section class="sect"><h2>Zeugnis: echte Tipps (Papierwetten)</h2>${live}</section>
    <section class="sect"><h2>Zeugnis: Backtest</h2>${bt ? `<div class="hint">Gleiche Bewertungslogik auf vergangenen Spielen (Walk-forward; NFL vereinfacht ohne Wetter/QB/EPA). Stand ${esc(new Date(bt.generatedAt).toLocaleDateString("de-DE", { timeZone: "Europe/Berlin" }))}.</div>${btSect("fb", "Fußball")}${btSect("nfl", "NFL")}` : `<div class="hint">Backtest-Daten fehlen (data/expert_bt.json).</div>`}</section>${rgHint()}</div>`;
  }
  function view(sub) { const body = sub === "value" ? viewValue() : sub === "schein" ? viewSchein() : sub === "zeugnis" ? viewZeugnis() : viewTipps(); return header("Tippexperte", "Sucht in allen anstehenden Spielen die stärksten Beine") + `<div class="stack">${d.subnav()}${body}</div>`; }
  async function act(a, b, v) {
    const U = u(); switch (a) {
      case "xsp": U.exSp = v; break; case "xodds": U.exOdds = v; break; case "xmore": U.exN += 20; break;
      case "xadd": { const l = { key: b.dataset.k, id: b.dataset.m }; if (!slip().some((x) => x.key === l.key && x.id === l.id)) { slip().push(l); await save(); toast("Zum Schein hinzugefügt (" + slip().length + " Beine)"); } break; }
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
    if (id === "x-solid") U.exSolid = t.checked; else if (id === "x-g") { U.exG = t.value; U.exS = ""; } else if (id === "x-t") { U.exT = t.value; U.exS = ""; } else if (id === "x-s") U.exS = t.value; else if (id === "x-l") { U.exL = t.value; return true; } else if (id === "x-o") { U.exO = t.value; return true; }
    else if (id === "x-budget") { S.settings.exBudget = t.value; await save(); } else if (id === "x-total") { S.settings.exTotal = t.value; await save(); }
    render(); return true;
  }
  /** Kurzinfo für Top-Tipps: Anzahl solider Tipps am gewählten Tag (bzw. allen Tagen). */
  function teaser() { try { const X = data(); const pr = resolved(); const s = E.safePicks(X.all.filter((t) => { const r = X.rowOf.get(t.key); return r && inPick(gDay(r.g), pr); }), { pMax: 1 / 1.2 }).filter((t) => t.rating.k === "solide"); return s.length; } catch (e) { return 0; } }
  return { view, act, onChange, teaser, data };
}
