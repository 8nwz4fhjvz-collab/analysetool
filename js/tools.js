// Erweiterte Werkzeuge: Einflussfaktoren, eigener Fit/Backtest, Heatmaps, Live-Anpassung, eSports, Lernschleife.
// Rechnung: calc.js (getestet). Hier nur Zustand, Speicher und Darstellung im Stil der App (echtes HTML/CSS).
import * as M from "./model.js";
import * as C from "./calc.js";
import * as TU from "./tune.js";
const { D, P, SG, num, clamp, odd } = M;

export function createTools(env) {
  const { S, esc, fold, field, sel, seg, pill, toast, probBar, render, patch, rebuild } = env;
  const st = {
    factors: { fb: {}, nfl: {} }, factorsOn: true, inputs: {}, fitText: "", fitSettings: { ...C.DEFAULT_FIT, thr: "5", roiM: "ens", calM: "ens", ensH: "", ensA: "", eoH: "", eoD: "", eoA: "" },
    esTxt: {}, esSettings: { lg: "Battle", ent: true, line: "7.5", hl: "4.5", k: "10", kfit: "6", p1: "", p2: "" }, learned: null, learnedW: { fb: {}, nfl: {}, info: {} }, learnOn: true, results: [], esSub: "all", lern: { sp: "fb", view: "roll" }, heatN: "6", live: { minute: "60", x0: "1", y0: "0", boost: "6" }, tool: "gew",
  };
  const run = { F: null, bt: [], ev: null, busy: false, ms: 0 }; const cap = {}; let paperMemo = null; let esMemo = { key: "", v: null };
  const sv = (k, v) => S.store.set(k, v);
  const saveFactors = () => sv("factors", { fb: st.factors.fb, nfl: st.factors.nfl, on: st.factorsOn });
  const saveLearned = () => sv("learned", st.learned ? { ...st.learned, on: st.learnOn } : { on: st.learnOn });
  const dirty = () => { S.rows = null; S.rowsKey = ""; };

  /* ---------- Laden und Haken ---------- */
  async function load() {
    const g = (k, d) => S.store.get(k, d); const f = await g("factors", null); if (f) { st.factors = { fb: f.fb || {}, nfl: f.nfl || {} }; st.factorsOn = f.on !== false; }
    st.inputs = (await g("factorInputs", {})) || {}; st.fitText = (await g("fitText", "")) || ""; st.fitSettings = { ...st.fitSettings, ...(await g("fitSettings", {})) }; st.esTxt = (await g("esTxt", {})) || {}; st.esSettings = { ...st.esSettings, ...(await g("esSettings", {})) };
    st.learnedW = (await g("learnedW", null)) || st.learnedW; const l = await g("learned", null); if (l) { st.learnOn = l.on !== false; st.learned = l.fb ? l : null; } st.results = (await g("results", [])) || []; run.F = null; run.bt = []; run.ev = null; esMemo = { key: "", v: null };
  }
  const autoFx = () => S.autoFx || {};
  const curCfg = () => ({ factors: st.factors, inputs: st.inputs, factorsOn: st.factorsOn, autoFx: autoFx(), learned: st.learnOn && st.learnedW ? { fb: st.learnedW.fb, nfl: st.learnedW.nfl } : {}, cal: st.learnOn && st.learned ? { fb: st.learned.fb, nfl: st.learned.nfl } : {}, wxOf: (g) => (S.model && S.model.NFL_WX_ ? S.model.NFL_WX_[g.ts + "|" + g.h] || null : null) });
  // Eine makeHooks-Instanz je topRows-Durchlauf: nfl() merkt sich die Rohwerte, die post() für Warnlabel, Edge-Deckel und „reines Modell“ braucht.
  let HK1 = null; const hk1 = () => HK1 || (HK1 = C.makeHooks(curCfg()));
  const hooks = () => ({ fb: (g) => hk1().fb(g), nfl: (g, m, t, x) => { cap[C.nflKey(g)] = { m, t: t + C.nflTeamAdj(x) }; return hk1().nfl(g, m, t, x); }, post: (rows, h) => { const hh = hk1(); HK1 = null; return hh.post(rows, h); } });
  const autoOf = (key) => (autoFx()[key] && autoFx()[key].f) || null;
  const calCfg = (sp) => (st.learnOn && st.learned && st.learned[sp] && st.learned[sp].active ? st.learned[sp] : null);
  const cal = (sp, p, mk) => { const c = calCfg(sp); if (sp !== "fb") return c ? C.applyCal(p, mk, c) : p; const lc = c && c.layered ? c : null; const q = mk ? TU.applyFb(p, mk) : p; return lc ? C.applyCal(q, mk, lc) : q; }; // 1.9.0: gelernte Mischung + Platt, danach Feinkalibrierung
  const keyFb = (g, hk, ak) => (g ? C.fbKey(g) : "fb|free|" + hk + "|" + ak);
  const fbEffect = (key) => { if (!st.factorsOn) return null; const inp = C.mergeFx(autoOf(key), st.inputs[key]); return C.hasInputs(inp) ? C.fbFactorEffect(inp, C.effWeights(st.factors.fb, st.learnOn ? st.learnedW.fb : null)) : null; };

  /* ---------- Kleine Darstellungshelfer ---------- */
  const hc = (v) => `style="--v:${clamp(v, 0, 1).toFixed(3)}"`;
  const metrics = (a) => `<div class="metrics">${a.map((m) => `<div class="metric"><b>${m[0]}</b><span>${esc(m[1])}</span>${m[2] ? `<small>${esc(m[2])}</small>` : ""}</div>`).join("")}</div>`;
  const table = (head, rows, cls = "") => `<div class="scroll-x"><table class="t ${cls}"><thead><tr>${head.map((h, i) => `<th class="${i ? "r" : ""}">${esc(h)}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c, i) => (c && c.html !== undefined ? `<td class="r hc" ${hc(c.v)}>${c.html}</td>` : `<td class="${i ? "r" : ""}">${c}</td>`)).join("")}</tr>`).join("")}</tbody></table></div>`;
  const input = (id, v, attrs = "") => `<input id="${id}" inputmode="decimal" value="${esc(v)}" ${attrs}>`;
  const AX = 'style="stroke:var(--line2)"', TX = 'style="fill:var(--text3);font-size:10px"', TX2 = 'style="fill:var(--text2);font-size:11px"';
  function svgCalib(pts) {
    const W = 420, H = 330, L = 40, B = 34, T = 26, R = 14; const X = (v) => L + v * (W - L - R), Y = (v) => H - B - v * (H - B - T);
    return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Kalibrierungsdiagramm">${[0, 0.25, 0.5, 0.75, 1].map((v) => `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" ${AX}/><text x="${L - 6}" y="${Y(v) + 4}" text-anchor="end" ${TX}>${Math.round(v * 100)}</text><text x="${X(v)}" y="${H - 16}" text-anchor="middle" ${TX}>${Math.round(v * 100)}</text>`).join("")}
    <line x1="${X(0)}" y1="${Y(0)}" x2="${X(1)}" y2="${Y(1)}" stroke-dasharray="4 4" style="stroke:var(--draw)"/>${pts.map((q) => `<line x1="${X(q.x)}" x2="${X(q.x)}" y1="${Y(q.lo)}" y2="${Y(q.hi)}" style="stroke:var(--accent);opacity:.5"/><circle cx="${X(q.x)}" cy="${Y(q.y)}" r="${3 + Math.min(6, Math.sqrt(q.n) / 3)}" style="fill:var(--accent);opacity:.85"/>`).join("")}
    <text x="${(L + W - R) / 2}" y="${H - 2}" text-anchor="middle" ${TX2}>vorhergesagt in % →</text><text x="6" y="12" ${TX2}>beobachtet in %</text></svg>`;
  }
  function svgLines(series, o = {}) {
    const W = 420, H = 230, L = 40, B = 26, T = 12, R = 12; const all = series.flatMap((s) => s.v).filter((x) => isFinite(x)); if (all.length < 2) return "";
    let lo = o.lo !== undefined ? o.lo : Math.min(...all), hi = o.hi !== undefined ? o.hi : Math.max(...all); if (hi - lo < 1e-9) { hi += 1; lo -= 1; } const pad = (hi - lo) * 0.08; if (o.lo === undefined) lo -= pad; if (o.hi === undefined) hi += pad; const n = Math.max(...series.map((s) => s.v.length));
    const X = (i) => L + (n <= 1 ? 0 : (i / (n - 1)) * (W - L - R)), Y = (v) => H - B - ((v - lo) / (hi - lo)) * (H - B - T); const fmt = o.fmt || ((v) => D(v, 2));
    return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="${esc(o.label || "Verlauf")}">${[0, 0.5, 1].map((f) => { const v = lo + f * (hi - lo); return `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" ${AX}/><text x="${L - 6}" y="${Y(v) + 4}" text-anchor="end" ${TX}>${fmt(v)}</text>`; }).join("")}
    ${o.zero !== undefined && o.zero > lo && o.zero < hi ? `<line x1="${L}" x2="${W - R}" y1="${Y(o.zero)}" y2="${Y(o.zero)}" stroke-dasharray="4 4" style="stroke:var(--draw)"/>` : ""}
    ${series.map((s) => `<polyline fill="none" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round" style="stroke:${s.color}" points="${s.v.map((v, i) => `${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join(" ")}"/>`).join("")}
    <text x="${L}" y="${H - 6}" ${TX}>${o.x0 || "1"}</text><text x="${W - R}" y="${H - 6}" text-anchor="end" ${TX}>${o.x1 || n}</text></svg><div class="legend">${series.map((s) => `<span><i style="background:${s.color}"></i>${esc(s.label)}</span>`).join("")}</div>`;
  }
  const colsChart = (dist) => { const mx = Math.max(1, ...dist); return `<div class="cols">${dist.map((v, i) => `<div class="col w" style="height:${((v / mx) * 100).toFixed(1)}%" title="${i}: ${v}"></div>`).join("")}</div><div class="axis"><span>0 Tore</span><span>${dist.length - 1}</span></div>`; };
  const ACC = "var(--accent)", TEAL = "var(--teal)", AMB = "var(--amber)";

  /* ---------- 1) Einflussfaktoren (Spieldetail) ---------- */
  const shortL = (l) => l.split(" (")[0]; const descL = (l) => { const i = l.indexOf(" ("); return i < 0 ? "" : l.slice(i + 2, -1); };
  const badge = (src) => (src === "manuell" ? `<span class="src m">manuell</span>` : src === "auto" ? `<span class="src a">Auto</span>` : `<span class="src n">–</span>`);
  const STAT = { i: "verletzt", s: "gesperrt", d: "fraglich", n: "nicht verfügbar", u: "nicht verfügbar" };
  const injTxt = (arr) => (arr && arr.length ? arr.map((x) => `${x.n} (${STAT[x.s] || x.s}${x.ms ? ", Startelf-Anteil " + Math.round(x.ms * 100) + " %" : ""})`).join("; ") : "keine gemeldet");
  function fbAutoInfo(key) {
    const a = autoFx()[key];
    if (!a) return `<div class="callout">Für dieses Spiel gibt es noch keine Auto-Daten (Pipeline-Lauf nach der Spielplan-Änderung abwarten). Alle Felder bleiben neutral, bis du etwas einträgst.</div>`;
    const wx = a.wx ? `Wetter am Stadion: ${D(a.wx.t, 0)} °C, Wind ${D(a.wx.wind, 0)} km/h, Regen ${D(a.wx.rain, 1)} mm (Open-Meteo)` : "Wetter: kein Stadionort bekannt";
    const inj = a.inj ? `Ausfälle Heim: ${esc(injTxt(a.inj.h))}. Gast: ${esc(injTxt(a.inj.a))}. (Fantasy Premier League, Stand ${esc(fmtAge(a.inj.at))})` : "Ausfälle/Sperren: für diese Liga gibt es keine freie, zuverlässige Quelle, der Faktor bleibt neutral";
    const od = a.odds ? `Quote: ${esc(a.odds.src)}` : "Quote: keine frei verfügbare gefunden";
    return `<div class="callout autoinfo"><b>Automatisch befüllt</b> (${a.na} Werte). ${esc(wx)}. ${inj} ${esc(od)}.</div>`;
  }
  const fmtAge = (iso) => { if (!iso) return "?"; const m = Math.round((Date.now() - Date.parse(iso)) / 60000); return m < 90 ? "vor " + m + " Min." : m < 2880 ? "vor " + Math.round(m / 60) + " Std." : "vor " + Math.round(m / 1440) + " Tagen"; };
  function fbFactorHtml(key, hn, an) {
    const inp = st.inputs[key] || {}; const au = autoOf(key) || {}; const eff = fbEffect(key);
    const rows = C.FB_FACTORS.map((f) => { const lw = st.learnOn && st.learnedW.fb[f.id] !== undefined ? st.learnedW.fb[f.id] : undefined; const man = st.factors.fb[f.id] !== undefined; const w = man ? st.factors.fb[f.id] : lw !== undefined ? lw : f.w; const src = C.fxSource(au, inp, f.id + "_h") === "manuell" || C.fxSource(au, inp, f.id + "_a") === "manuell" ? "manuell" : C.fxSource(au, inp, f.id + "_h") || C.fxSource(au, inp, f.id + "_a");
      const ph = (suf, d) => (au[f.id + suf] !== undefined ? au[f.id + suf] : d);
      return `<div class="frow"><div class="fl"><b>${esc(shortL(f.label))} ${badge(src)}</b><small>${esc(descL(f.label))} · Gewicht ${D(num(String(w), f.w), 1)} %${!man && lw !== undefined ? " (gelernt)" : ""}</small></div>
      <input data-fx="${f.id}_h" inputmode="decimal" placeholder="${esc(String(ph("_h", f.dh)))}" value="${esc(inp[f.id + "_h"] || "")}" aria-label="${esc(shortL(f.label))} ${esc(hn)}"><input data-fx="${f.id}_a" inputmode="decimal" placeholder="${esc(String(ph("_a", f.da)))}" value="${esc(inp[f.id + "_a"] || "")}" aria-label="${esc(shortL(f.label))} ${esc(an)}"></div>`; }).join("");
    return `${fbAutoInfo(key)}<div class="frow head"><div></div><span>${esc(hn.slice(0, 11))}</span><span>${esc(an.slice(0, 11))}</span></div>${rows}<div id="fx-out">${fbFxOut(key, eff)}</div><div class="row"><button class="btn grow" data-act="fxReset">Eigene Überschreibungen löschen (zurück zu Auto)</button></div><p class="hint">Die Felder füllen sich selbst (graue Platzhalter = Auto-Wert). Nur wenn du etwas einträgst, gilt dein Wert statt des Auto-Werts. Wirkung: λ × exp(Summe Gewicht × Wert), Summe je Team auf ±40 % begrenzt. Gewichte sind Prior-Schätzungen und werden mit abgeglichenen Spielen nachgelernt (Analyse › Werkzeuge › Lernen).</p>`;
  }
  function fbFxOut(key, eff) {
    if (!eff) return `<div class="callout">Keine Faktoren wirksam: die Prognose entspricht dem reinen Teamrating.</div>`;
    return `<div class="callout">λ Heim ×${D(eff.fh, 3)}, λ Gast ×${D(eff.fa, 3)}${eff.capped ? " (Deckel ±40 % erreicht)" : ""}. Die Wahrscheinlichkeiten oben enthalten diese Anpassung.</div>${table(["Faktor", "Heim", "Gast"], eff.parts.map((p) => [esc(p.l), SG(p.h * 100, 1) + " %", SG(p.a * 100, 1) + " %"]))}`;
  }
  function nflFactorHtml(g, hn, an) {
    const key = C.nflKey(g); const inp = st.inputs[key] || {}; const au = autoOf(key) || {}; const wx = S.model.NFL_WX_ ? S.model.NFL_WX_[g.ts + "|" + g.h] : null; const auto = C.nflAuto(g, wx); const a = autoFx()[key];
    const merged = C.mergeFx(au, inp); const wts = C.effWeights(st.factors.nfl, st.learnOn ? st.learnedW.nfl : null); const eff = C.hasInputs(merged) && st.factorsOn ? C.nflFactorEffect(merged, wts, auto) : null;
    const qb = a && a.qb ? `<div class="callout autoinfo"><b>QB-Status automatisch</b>: ${esc(g.h)} ${esc(a.qb.h ? a.qb.h.name + (a.qb.h.status ? " (" + a.qb.h.status + ")" : " (fit)") : "?")}, ${esc(g.a)} ${esc(a.qb.a ? a.qb.a.name + (a.qb.a.status ? " (" + a.qb.a.status + ")" : " (fit)") : "?")}. Quelle: ESPN Depth Chart und Injuries; Wahrscheinlichkeit, dass der QB1 ausfällt, fließt als Faktor „QB“ ein. Netto-EPA, Tempo und Turnover aus nflverse (letzte 8 Spiele).</div>` : `<div class="callout">Keine Auto-Daten für dieses Spiel (QB-Status, EPA, Tempo, Turnover) verfügbar.</div>`;
    const rows = C.NFL_FACTORS.map((f) => { const isA = C.NFL_AUTO.includes(f.id); const ph = (suf) => (au[f.id + suf] !== undefined ? au[f.id + suf] : isA && auto[f.id + suf] !== undefined ? auto[f.id + suf] : suf === "_h" ? f.dh : f.da); const lw = st.learnOn ? st.learnedW.nfl : {}; const man = st.factors.nfl; const w1 = man[f.id + "_wm"] !== undefined ? man[f.id + "_wm"] : lw[f.id + "_wm"] !== undefined ? lw[f.id + "_wm"] : f.wm, w2 = man[f.id + "_wt"] !== undefined ? man[f.id + "_wt"] : lw[f.id + "_wt"] !== undefined ? lw[f.id + "_wt"] : f.wt;
      const src = C.fxSource(au, inp, f.id + "_h") === "manuell" || C.fxSource(au, inp, f.id + "_a") === "manuell" ? "manuell" : C.fxSource(au, inp, f.id + "_h") || C.fxSource(au, inp, f.id + "_a") || (isA ? "auto" : null);
      return `<div class="frow"><div class="fl"><b>${esc(shortL(f.label))} ${badge(src)}</b><small>${esc(descL(f.label))} · ${w1 ? "Spread " + SG(num(String(w1), 0), 2) : ""}${w1 && w2 ? ", " : ""}${w2 ? "Total " + SG(num(String(w2), 0), 2) : ""}${isA ? " · Automatik: " + esc(String(ph("_h"))) + (f.id === "rest" ? "/" + esc(String(ph("_a"))) : "") : ""}</small></div>
      <input data-fx="${f.id}_h" inputmode="decimal" placeholder="${esc(String(ph("_h")))}" value="${esc(inp[f.id + "_h"] || "")}" aria-label="${esc(shortL(f.label))} ${esc(hn)}">${f.one ? "<span></span>" : `<input data-fx="${f.id}_a" inputmode="decimal" placeholder="${esc(String(ph("_a")))}" value="${esc(inp[f.id + "_a"] || "")}" aria-label="${esc(shortL(f.label))} ${esc(an)}">`}</div>`; }).join("");
    return `${qb}<div class="frow head"><div></div><span>${esc(g.h)} (Heim)</span><span>${esc(g.a)}</span></div>${rows}<div id="fx-out">${nflFxOut(eff)}</div><div class="row"><button class="btn grow" data-act="fxReset">Eigene Überschreibungen löschen (zurück zu Auto)</button></div><p class="hint">Alle Felder füllen sich selbst; die grauen Platzhalter sind die Auto-Werte. Wind, Temperatur, Regen, Dach, Divisionsspiel und Ruhetage kennt das Modell ohnehin (hier zählt nur die Abweichung). Eigene Werte überschreiben Auto-Werte.</p>`;
  }
  function nflFxOut(eff) {
    if (!eff) return `<div class="callout">Keine Faktoren wirksam: Spread und Total entsprechen Elo, Wetter und Schedule.</div>`;
    return `<div class="callout">Spread-Verschiebung ${SG(eff.dm, 2)} Punkte (Heim), Total ${SG(eff.dt, 2)} Punkte. Die Prognose oben enthält das.</div>${table(["Faktor", "Spread", "Total"], eff.parts.map((p) => [esc(p.l), SG(p.m, 2), SG(p.t, 2)]))}`;
  }
  const nActive = (key) => Object.keys(st.inputs[key] || {}).filter((k) => st.inputs[key][k] !== "").length; const nAuto = (key) => { const a = autoOf(key); return a ? Object.keys(a).length : 0; };
  const foldTagTxt = (key) => (st.factorsOn ? (nAuto(key) ? nAuto(key) + " Auto" : "") + (nActive(key) ? (nAuto(key) ? " · " : "") + nActive(key) + " manuell" : nAuto(key) ? "" : "neutral") : "aus");
  const factorFold = (key, body) => fold("Einflussfaktoren", body, { id: "fx", tag: foldTagTxt(key) });
  function refreshBadges(k) { const au = autoOf(k) || {}, inp = st.inputs[k] || {}; document.querySelectorAll('details[data-fold="fx"] .frow').forEach((row) => { const i = row.querySelector("input[data-fx]"); if (!i) return; const id = i.dataset.fx.replace(/_[ha]$/, ""); const sr = [id + "_h", id + "_a"].map((x) => C.fxSource(au, inp, x)); const src = sr.includes("manuell") ? "manuell" : sr.find(Boolean) || (k.startsWith("nfl|") && C.NFL_AUTO.includes(id) ? "auto" : null); const b = row.querySelector(".src"); if (b) { b.className = "src " + (src === "manuell" ? "m" : src === "auto" ? "a" : "n"); b.textContent = src === "manuell" ? "manuell" : src === "auto" ? "Auto" : "–"; } }); }

  /* ---------- 3) + 4) Fußball-Spieldetail: Handicap, Team-Totals, Live ---------- */
  function heatFold(gr) {
    const n = Math.min(Number(st.heatN), gr.length - 1); let hi = 0; for (let x = 0; x <= n; x++) for (let y = 0; y <= n; y++) hi = Math.max(hi, gr[x][y]);
    let h = `<div class="heat" style="grid-template-columns:repeat(${n + 2},1fr);font-size:${n > 6 ? 9 : 11}px"><div class="ax"></div>${Array.from({ length: n + 1 }, (_, y) => `<div class="ax">${y}</div>`).join("")}`;
    for (let x = 0; x <= n; x++) { h += `<div class="ax">${x}</div>`; for (let y = 0; y <= n; y++) h += `<div ${hc(gr[x][y] / hi)}>${gr[x][y] >= 0.0005 ? (gr[x][y] * 100).toFixed(gr[x][y] >= 0.1 || n <= 6 ? 0 : 1) : ""}</div>`; } h += "</div>";
    return fold("Correct-Score-Heatmap (Heimtore × Gasttore, %)", `${seg([["4", "5×5"], ["6", "7×7"], ["8", "9×9"], ["10", "11×11"]], st.heatN, "heatN")}<div id="s-heat-b">${h}</div><p class="hint">Zeilen: Heimtore, Spalten: Gasttore. Je dunkler, desto wahrscheinlicher; Werte in Prozent.</p>`, { id: "heat", open: true });
  }
  function ahTt(gr, lh) {
    const ah = C.ahTable(gr); const hiW = Math.max(...ah.map((r) => Math.max(r.w, r.p, r.l)));
    const t1 = table(["Hcp Heim", "Gewinn", "Push", "Verlust", "Q Heim", "Q Gast"], ah.map((r) => [SG(r.h, 2), { html: P(r.w, 0), v: r.w / hiW }, { html: r.p > 0.0005 ? P(r.p, 0) : "–", v: r.p / hiW }, { html: P(r.l, 0), v: r.l / hiW }, r.qh ? D(r.qh, 2) : "–", r.qa ? D(r.qa, 2) : "–"]), "heatt");
    const tt = C.teamTotals(gr, [0.5, 1.5, 2.5, 3.5, 4.5].filter((l) => l < lh + 5)); const t2 = table(["Team-Total", "Heim Über", "Heim Unter", "Gast Über", "Gast Unter"], tt.map((r) => [D(r.l, 1), { html: P(r.oh, 0), v: r.oh }, { html: P(1 - r.oh, 0), v: 1 - r.oh }, { html: P(r.oa, 0), v: r.oa }, { html: P(1 - r.oa, 0), v: 1 - r.oa }]), "heatt");
    return fold("Handicap- und Team-Total-Heatmaps", `<div id="s-ah-b"><h3 class="h3">Asian Handicap (Heimteam)</h3>${t1}<h3 class="h3">Team-Totals</h3>${t2}<p class="hint">Push: Einsatz zurück (ganze Linien) bzw. halber Einsatz (Viertellinien). Q = faire Quote ohne Marge. Dunklere Zellen = höhere Wahrscheinlichkeit.</p></div>`, { id: "ah" });
  }
  function liveOut(lh, la, share) {
    const u = st.live; const r = C.liveAdjust(lh, la, { minute: num(u.minute, 45), x0: Math.max(0, Math.round(num(u.x0, 0))), y0: Math.max(0, Math.round(num(u.y0, 0))), boost: num(u.boost, 6), share });
    const x0 = Math.round(num(u.x0, 0)), y0 = Math.round(num(u.y0, 0)); const lines = [0.5, 1.5, 2.5, 3.5, 4.5].filter((l) => l >= x0 + y0 - 0.5 || true);
    return `${probBar(r.o, ["Heim", "Remis", "Gast"], true)}${metrics([[D(r.tot, 2), "Erwartete Endtore", "bisher " + (x0 + y0) + " + Rest " + D(r.lh + r.la, 2)], [P(r.rest, 0), "Restspielzeit (Tore)", "Halbzeitanteil " + D(share * 100, 1) + " %"]])}${table(["Endstand-Linie", "Über", "Faire Quote"], lines.map((l) => [D(l, 1), P(r.over(l)), odd(r.over(l))]))}`;
  }
  function liveFold(lh, la) {
    const u = st.live; const share = 0.447;
    return fold("Live-Anpassung (Minute und Stand)", `<div class="fgrid"><label class="field"><span>Minute (0–90)</span><input data-lv="minute" inputmode="decimal" value="${esc(u.minute)}"></label><label class="field"><span>Boost Rückstand %</span><input data-lv="boost" inputmode="decimal" value="${esc(u.boost)}"></label><label class="field"><span>Tore Heim</span><input data-lv="x0" inputmode="numeric" value="${esc(u.x0)}"></label><label class="field"><span>Tore Gast</span><input data-lv="y0" inputmode="numeric" value="${esc(u.y0)}"></label></div><div id="lv-out" data-lh="${lh}" data-la="${la}" data-share="${share}">${liveOut(lh, la, share)}</div><p class="hint">Restspiel-Modell: die verbleibende Zeit skaliert die erwarteten Tore (44,7 % der Tore in Halbzeit 1), das zurückliegende Team bekommt den Boost. Näherung ohne Karten, Wechsel und Spielverlauf; Quoten live prüfen.</p>`, { id: "live" });
  }
  function fbExtras(c) { return `${factorFold(c.key, fbFactorHtml(c.key, c.hn, c.an))}${ahTt(c.gr, c.lam.lh)}${liveFold(c.lam.lh, c.lam.la)}`; }
  function nflExtras(r) {
    const g = r.g; const pm = M.marginPmf(r.mg, TU.tune().nfl.sdM, true); const base = Math.round(-r.mg * 2) / 2; const rows = []; for (let d = -3; d <= 3.001; d += 0.5) { const s = base + d; rows.push([g.h + " " + SG(s, 1), M.cover(pm, s)]); }
    const t1 = table([g.h + " Spread", g.h + " deckt", "Push", g.a + " deckt"], rows.map(([l, c]) => [l, { html: P(c[0], 0), v: c[0] }, { html: c[1] > 0.0005 ? P(c[1], 0) : "–", v: c[1] * 4 }, { html: P(c[2], 0), v: c[2] }]), "heatt");
    return `${factorFold(C.nflKey(g), nflFactorHtml(g, S.model.NFL_NAMES[g.h] || g.h, S.model.NFL_NAMES[g.a] || g.a))}${fold("Spread-Heatmap", `<div id="s-ah-b">${t1}<p class="hint">Deckungswahrscheinlichkeit je Spread aus der Margenverteilung (Key-Numbers berücksichtigt).</p></div>`, { id: "ah" })}`;
  }

  /* ---------- Werkzeuge: Gewichte ---------- */
  function viewGewichte() {
    const fb = C.FB_FACTORS.map((f) => { const w = st.factors.fb[f.id] !== undefined ? st.factors.fb[f.id] : f.w; return `<div class="frow w"><div class="fl"><b>${esc(shortL(f.label))}</b><small>${esc(f.kind === "att" ? "wirkt auf Angriff" : f.kind === "def" ? "wirkt auf Abwehr" : "wirkt auf beide")} · Standard ${D(f.w, 1)} %</small></div><input data-fw="fb|${f.id}" inputmode="decimal" value="${esc(String(w))}" aria-label="Gewicht ${esc(shortL(f.label))}"></div>`; }).join("");
    const nf = C.NFL_FACTORS.map((f) => { const a = st.factors.nfl[f.id + "_wm"] !== undefined ? st.factors.nfl[f.id + "_wm"] : f.wm, b = st.factors.nfl[f.id + "_wt"] !== undefined ? st.factors.nfl[f.id + "_wt"] : f.wt; return `<div class="frow w2"><div class="fl"><b>${esc(shortL(f.label))}</b><small>Standard Spread ${SG(f.wm, 2)}, Total ${SG(f.wt, 2)} · ${esc(f.ev)}</small></div><input data-fw="nfl|${f.id}_wm" inputmode="decimal" value="${esc(String(a))}" aria-label="Spread-Gewicht"><input data-fw="nfl|${f.id}_wt" inputmode="decimal" value="${esc(String(b))}" aria-label="Total-Gewicht"></div>`; }).join("");
    return `<label class="check"><input id="fx-on" type="checkbox" ${st.factorsOn ? "checked" : ""}>Einflussfaktoren in Prognosen verwenden</label>
    ${fold("Fußball: 16 Faktoren (Gewicht in % je Einheit)", `<p class="hint">Wirkung auf die erwarteten Tore: ${esc("λ × exp(Gewicht/100 × Wert)")}. Vorzeichen: positiv = mehr Tore für das Team (Abwehrfaktoren: für den Gegner).</p>${fb}`, { id: "gw-fb", open: true })}
    ${fold("NFL: Spread- und Total-Gewichte", `<div class="frow head w2"><div></div><span>Spread</span><span>Total</span></div>${nf}<p class="hint">Spread: Punkte für das Heimteam je Einheit; Total: Punkte je Einheit (beide Teams). Werte aus nflverse 2018–26 sind im Hinweis genannt, die übrigen sind Priors.</p>`, { id: "gw-nfl" })}
    <div class="row"><button class="btn grow" data-act="fwReset">Alle auf Standard</button></div><p class="hint">Gewichte und Eingaben liegen nur auf diesem Gerät (IndexedDB) und sind Teil der Sicherung.</p>`;
  }

  /* ---------- Werkzeuge: Eigener Fit und Backtest ---------- */
  function ensureFit() { if (!run.F && st.fitText.trim()) { try { run.F = C.fitData(st.fitText, st.fitSettings); } catch (e) { console.error(e); } } }
  function viewFit() {
    ensureFit(); const F = run.F; const s = st.fitSettings; const n = F ? F.parsed.ms.length : 0; const last = n ? M.deDate(F.parsed.ms[n - 1].day) : "";
    let h = `<div class="stack-s"><div class="row"><button class="btn grow" data-act="fitPreset" data-v="BL">Bundesliga (Snapshot)</button><button class="btn grow" data-act="fitPreset" data-v="PL">Premier League (Snapshot)</button></div>
    <div class="row"><label class="btn grow filebtn">CSV-Datei laden<input id="fitfile" type="file" accept=".csv,.txt,text/csv,text/plain" hidden></label><button class="btn grow" data-act="fitClear">Leeren</button></div>
    <label class="field"><span>Ergebnisse einfügen: Datum;Heim;Gast;ToreH;ToreG[;QuoteH;X;A] oder football-data-CSV</span><textarea id="fit-text" spellcheck="false" placeholder="2026-08-22;Bayern;Dortmund;3;1;1.5;4.5;6">${esc(st.fitText)}</textarea></label>
    <div class="hint" id="fit-info">${F ? `${n} Spiele erkannt${F.parsed.bad ? ", " + F.parsed.bad + " Zeilen übersprungen" : ""}${F.parsed.dated ? "" : " (ohne Datum: eine Runde pro Woche angenommen)"}. Letztes Spiel: ${last}.` : "Noch keine Daten. Snapshot-Ergebnisse laden oder eine CSV einfügen (ab 20 Spiele)."}</div>
    ${F && n < 100 ? `<div class="callout warn">Dünne Datenlage (${n} Spiele): Teamstärken werden stark zum Ligaschnitt geschrumpft und bleiben unsicher.</div>` : ""}
    ${fold("Fit-Einstellungen", `<div class="fgrid">${field("Halbwertszeit Tage (0 = aus)", input("fs-half", s.half))}${field("Shrinkage k (Prior-Spiele)", input("fs-k", s.k))}${field("Aufwärmphase %", input("fs-warm", s.warm))}${field("Block (Spiele je Refit)", input("fs-block", s.block))}</div><div class="row"><button class="btn primary grow" data-act="fitRun">Fit neu berechnen</button></div><p class="hint">Zeitzerfall: ältere Spiele zählen weniger (0,5^(Alter/Halbwertszeit)). Shrinkage zieht Angriff/Abwehr zum Ligaschnitt, je weniger Spiele, desto stärker.</p>`, { id: "fit-set" })}</div>`;
    if (!F || !F.fit) return h + (F ? `<div class="empty">Für den Fit sind mindestens 20 Spiele nötig.</div>` : "");
    const f = F.fit; const teams = f.teams.map((t, i) => ({ t, a: f.att[i], d: f.def[i] })).sort((x, y) => y.a / y.d - x.a / x.d);
    h += `<div class="stack-s">${metrics([[D(f.base * f.hf, 2), "Basis-λ Heim"], [D(f.base, 2), "Basis-λ Gast"], [D((f.hf - 1) * 100, 1) + " %", "Heimvorteil auf Tore"], [D(f.rho, 2), "Dixon-Coles ρ"]])}</div>
    ${fold("Teamstärken (Maximum Likelihood, Zeitzerfall, Shrinkage)", table(["Team", "Angriff", "Abwehr", "Gesamt"], teams.map((r) => [esc(r.t), D(r.a, 2), D(r.d, 2), D(r.a / r.d, 2)])) + `<p class="hint">Abwehr: niedriger = besser. Gesamt = Angriff ÷ Abwehr.</p>`, { id: "fit-teams" })}`;
    const can = n >= 60; h += `<div class="stack-s">${fold("Backtest (Walk-forward, ohne Blick in die Zukunft)", backtestHtml(F, can), { id: "fit-bt", open: !!run.ev || run.busy })}${run.ev || (run.bt && run.bt.length) ? roiFold(F) : ""}${ensFold(F)}</div>`; return h;
  }
  function backtestHtml(F, can) {
    const ev = run.ev; const btn = `<div class="row"><button class="btn primary grow" data-act="btRun" ${run.busy || !can ? "disabled" : ""}>${run.busy ? "Backtest läuft …" : ev ? "Backtest neu starten" : "Backtest starten"}</button></div>`;
    if (!can) return `<div class="callout warn">Für den Backtest sind mindestens 60 Spiele nötig.</div>`; if (!ev) return `${btn}<p class="hint">Der Backtest fittet das Modell Block für Block neu und prognostiziert jeweils nur Spiele, die danach kommen. Er dauert je nach Datenmenge einige Sekunden.</p>`;
    const sc = (x) => [D(x.brier, 3), D(x.logloss, 3), D(x.rps, 3), String(x.n)]; const rows = [["Basisrate (H/X/A)", ...sc(ev.base)], ["Dixon-Coles (gefittet)", ...sc(ev.dc)], ["Elo → Poisson", ...sc(ev.elo)]]; if (ev.mk) rows.push(["Markt (ohne Marge)", ...sc(ev.mk)]); rows.push(["Ensemble", ...sc(ev.ens)]);
    const pts = C.calibPts(C.calibPairs(run.bt, ev, st.fitSettings.calM), 10);
    return `${btn}${table(["Modell", "Brier", "Log-Loss", "RPS", "n"], rows)}<p class="hint">Kleiner ist besser. Ensemble-Gewichte (Stand Ende, aus bisherigem Log-Loss): Dixon-Coles ${P(ev.w[0], 0)}, Elo ${P(ev.w[1], 0)}${ev.mk ? ", Markt " + P(ev.w[2], 0) : ""}.</p>${ev.ens.n < 150 ? `<div class="callout warn">Nur ${ev.ens.n} Backtest-Spiele: Unterschiede von wenigen Tausendsteln sind nicht belastbar.</div>` : ""}
    ${seg([["ens", "Ensemble 1X2"], ["dc", "Dixon-Coles 1X2"], ["over", "Über 2,5"]], st.fitSettings.calM, "calM")}${svgCalib(pts)}<p class="hint">Punkte nahe der Diagonale = gut kalibriert; Striche: 90 %-Intervall der beobachteten Häufigkeit; Größe = Anzahl.</p>`;
  }
  function roiFold(F) {
    if (!run.bt.some((r) => r.odds)) return fold("ROI-Backtest gegen Marktquoten", `<p class="hint">Für den ROI-Backtest brauchen die Ergebnisdaten Marktquoten (Spalten QuoteH;X;A oder eine football-data-CSV mit B365H/B365D/B365A). In den eingebauten Snapshot-Daten sind keine historischen Quoten enthalten.</p>`, { id: "roi" }); const s = st.fitSettings; const roi = C.roiBacktest(run.bt, run.ev, num(s.thr, 5), s.roiM === "ens");
    return fold("ROI-Backtest gegen Marktquoten", `<div class="fgrid">${field("Mindest-Edge %", input("fs-thr", s.thr))}</div>${seg([["ens", "Ensemble"], ["dc", "Dixon-Coles"]], s.roiM, "roiM")}${metrics([[String(roi.bets.length), "Wetten", C.thin(roi.bets.length, 50, 200)], [P(roi.roi), "ROI", roi.ci ? "90 %-Bereich " + P(roi.ci[0], 0) + " bis " + P(roi.ci[1], 0) : "zu wenige Wetten"], [P(roi.hit, 0), "Trefferquote"]])}
    ${roi.curve.length > 5 ? svgLines([{ v: roi.curve, color: ACC, label: "Kumulierter Gewinn (Einheiten)" }], { zero: 0, fmt: (v) => D(v, 0), label: "Kumulierter Gewinn" }) : ""}${roi.groups.length ? table(["Quotenbereich", "Wetten", "ROI"], roi.groups.map((g) => [g.k, String(g.n), P(g.roi)])) : ""}<p class="hint">Durchschnittsquoten des Marktes; echte Quoten, Limits und Sperren verändern das Ergebnis. Ein positiver ROI aus wenigen Wetten ist meist Zufall.</p>`, { id: "fit-roi" });
  }
  function ensFold(F) {
    if (!F.fit) return ""; const s = st.fitSettings; const T = F.fit.teams; const h = s.ensH && T.includes(s.ensH) ? s.ensH : T[0], a = s.ensA && T.includes(s.ensA) ? s.ensA : T[1]; const od = [num(s.eoH, 0), num(s.eoD, 0), num(s.eoA, 0)]; const mk = od.every((x) => x > 1) ? M.devigProp(od) : null; const e = C.ensPred(F, run.ev, h, a, mk);
    const opts = T.map((t) => [t, t]);
    return fold("Ensemble-Prognose für ein Spiel", `<div class="fgrid">${field("Heim", sel("fs-ensh", opts, h))}${field("Gast", sel("fs-ensa", opts, a))}</div><div class="fgrid">${field("Quote H (optional)", input("fs-eoh", s.eoH))}${field("Quote X", input("fs-eod", s.eoD))}${field("Quote A", input("fs-eoa", s.eoA))}</div>
    ${e ? table(["Modell", "Heim", "Remis", "Gast", "Gewicht"], [["Dixon-Coles", ...e.dc.map((x) => P(x, 0)), P(e.w[0], 0)], ["Elo", ...e.el.map((x) => P(x, 0)), P(e.w[1], 0)], ...(mk ? [["Markt", ...mk.map((x) => P(x, 0)), P(e.w[2], 0)]] : []), ["<b>Ensemble</b>", ...e.ens.map((x) => `<b>${P(x, 0)}</b>`), ""]]) + `<p class="hint">Erwartete Tore ${D(e.lh, 2)} : ${D(e.la, 2)}. ${run.ev ? "Gewichte aus dem Backtest." : "Ohne Backtest gelten Standardgewichte (50/50, mit Markt 35/35/30)."}</p>` : ""}`, { id: "fit-ens" });
  }

  /* ---------- Werkzeuge: eSports ---------- */
  const esTxtOf = (lg) => { const m = st.esTxt[lg] || ""; if (m.trim()) return m; return lg === "Battle" ? esAutoText() : ""; };
  const esIsAuto = (lg) => !(st.esTxt[lg] || "").trim() && lg === "Battle" && !!st.esAuto;
  function esState() {
    const s = st.esSettings, txt = esTxtOf(s.lg); const key = JSON.stringify([txt.length, txt.slice(0, 60), txt.slice(-60), s.ent, s.line, s.hl, s.k, s.kfit]); if (esMemo.key !== key) esMemo = { key, v: C.esportsAnalyze(txt, { ent: s.ent, line: s.line, hl: s.hl, k: s.k, kFit: s.kfit }) }; return esMemo.v;
  }
  function viewEsports() {
    const s = st.esSettings; const es = esState(); const txt = esTxtOf(s.lg); const own = st.esTxt[s.lg] || ""; const nLines = txt.split(/\n/).filter((l) => l.trim()).length; const au = st.esAuto; const subs = au ? [...new Set(au.lines.map((l) => l[5]))].sort() : [];
    let h = `<div class="callout autoinfo">${s.lg === "Battle" ? (esIsAuto("Battle") ? `<b>Battle: automatisch</b>. ${au.lines.length.toLocaleString("de-DE")} echte Ergebnisse der letzten Tage aus der öffentlichen ESportsBattle-API (8-Minuten-Ligen, Stand ${esc(fmtTs(au.generatedAt))}), von der Pipeline mehrmals täglich ergänzt. Eine eigene Liste unten überschreibt sie.` : own.trim() ? `<b>Battle: manuell</b> (deine eingefügte Liste überschreibt die Auto-Daten${au ? ": " + au.lines.length.toLocaleString("de-DE") + " Spiele wären automatisch da" : ""}).` : "Battle: noch keine Auto-Daten geladen (offline oder Pipeline noch nicht gelaufen). Es sind keine Beispieldaten eingebettet.") : `<b>${esc(s.lg)}: nicht automatisch möglich.</b> Die Ergebnisse stehen nur auf TipManager; die Seite sperrt automatische Abrufe (HTTP 403, robots.txt verbietet /api/). Ergebnisse bleiben eine manuelle Eingabe. <b>Es sind keine Beispieldaten eingebettet.</b>`}</div>${seg(C.ES_LEAGUES.map((x) => [x, x]), s.lg, "esLg")}${s.lg === "Battle" && subs.length && esIsAuto("Battle") ? `<label class="field"><span>Liga der Auto-Daten</span>${sel("es-sub", [["all", "Alle (" + au.lines.length + ")"], ...subs.map((x) => [x, x + " (" + au.lines.filter((l) => l[5] === x).length + ")"])], st.esSub)}</label>` : ""}
    <label class="field"><span>Eigene Ergebnisse ${esc(s.lg)} (optional): [Datum Uhrzeit;]Heim;Gast;FT;[HT]</span><textarea id="es-text" spellcheck="false" placeholder="${esIsAuto(s.lg) ? "Leer lassen: Auto-Daten werden verwendet. Eigene Liste hier einfügen, um zu überschreiben." : "2026-12-01 21:15;Arsenal (Mike);Chelsea (Joe);5:3;2:2&#10;2026-12-01 21:30;Milan (Joe);Inter (Max);4:4;2:1"}">${esc(own)}</textarea></label>
    <label class="check"><input id="es-ent" type="checkbox" ${s.ent ? "checked" : ""}>Namen enthalten Spieler in Klammern: Spieler statt Verein werten</label>
    <div class="fgrid">${field("Haupt-Linie Spiel", input("es-line", s.line))}${field("HT-Linie", input("es-hl", s.hl))}${field("Shrinkage k Paarungen", input("es-k", s.k))}${field("Fit-Shrinkage k", input("es-kfit", s.kfit))}</div>
    <div class="hint">Je Zeile 5 Felder (Datum/Uhrzeit;Heim;Gast;FT;HT), 4 Felder (Heim;Gast;FT;HT) oder 3 Felder (Heim;Gast;FT), mit Semikolon, Tore als „5:3“, alt → neu. ${nLines ? nLines + " Zeilen in Auswertung" + (esIsAuto(s.lg) ? " (Auto)" : "") + "." : ""}</div>
    <div class="row"><label class="btn grow filebtn">Datei laden<input id="esfile" type="file" accept=".csv,.txt,text/plain" hidden></label><button class="btn grow" data-act="esClear">${own.trim() ? "Eigene Liste löschen (zurück zu Auto)" : esc(s.lg) + " leeren"}</button></div>`;
    if (!es) return h + `<div class="empty">${txt.trim() ? "Zu wenige lesbare Zeilen (mindestens 5)." : "Noch keine Spiele für " + esc(s.lg) + "."}</div>`;
    h += `${metrics([[String(es.n), "Spiele", C.thin(es.n, 50, 200)], [D(es.mean, 2), "Ø Gesamttore"], [P(es.over / es.n), "Über " + D(es.L, 1)], [es.hn ? P(es.hOver / es.hn) : "–", "HT Über " + D(es.HL, 1), es.hn ? "HT-Anteil " + P(es.shr) : "keine HT-Daten"]])}${es.n < 50 ? `<div class="callout warn">Weniger als 50 Spiele: Quoten für hohe Linien beruhen auf wenigen Treffern. Intervalle beachten; Spieler- und Tageszeit-Auswertungen sind kaum aussagekräftig.</div>` : ""}
    ${fold("Trefferquote je Linie (90 %-Intervall)", table(["Linie", "Treffer", "Quote", "Intervall", "Faire Q."], es.lines.map((l) => [D(l.l, 1), l.k + "/" + es.n, { html: P(l.r, 0), v: l.r }, P(l.lo, 0) + "–" + P(l.hi, 0), odd(l.r)]), "heatt") + (es.hn ? `<h3 class="h3">Halbzeit (${es.hn} Spiele mit HT)</h3>` + table(["HT-Linie", "Treffer", "Quote", "Intervall", "Faire Q."], es.hlines.map((l) => [D(l.l, 1), l.k + "/" + l.n, { html: P(l.r, 0), v: l.r }, P(l.lo, 0) + "–" + P(l.hi, 0), odd(l.r)]), "heatt") : `<p class="hint">Keine Halbzeitstände in den Daten.</p>`) + `<h3 class="h3">Verteilung der Gesamttore</h3>${colsChart(es.dist)}<p class="hint">Streuung Var/Mittel ${D(es.disp, 2)}: ${es.disp > 1.15 ? "mehr Streuung als Poisson, hohe Linien eher häufiger als erwartet" : es.disp < 0.85 ? "weniger Streuung als Poisson" : "nahe Poisson"}. ${es.bad ? es.bad + " Zeilen nicht lesbar. " : ""}${es.ent} ${s.ent ? "Spieler" : "Namen"} erkannt.</p>`, { id: "es-lines", open: true })}`;
    if (es.hour.length) h += fold("Nach Tageszeit", table(["Stunde", "Spiele", "Ø Tore", "Über-Quote", "Aussage"], es.hour.map((x) => [x.h + ":00", String(x.n), D(x.mean, 2), { html: P(x.r, 0), v: x.r }, C.thin(x.n, 15, 40)]), "heatt") + `<p class="hint">Bei vielen Zeitfenstern entstehen zufällig auffällige Werte; nur Fenster mit ausreichend Spielen ernst nehmen.</p>`, { id: "es-hour" });
    h += fold("Spielerpaarungen (Schnitt mit Shrinkage)", table(["Paarung", "n", "Ø roh", "Ø geschr.", "Über"], es.pr.map((r) => [esc(r.key), String(r.n), D(r.mean, 2), D(r.sh, 2), P(r.ov, 0)])) + `<p class="hint">Geschrumpft = (n·Ø + k·Gesamt-Ø)/(n + k), k = ${esc(s.k)}.</p>`, { id: "es-pairs" });
    if (es.f) { const T = es.f.teams; const p1 = T.includes(s.p1) ? s.p1 : T[0], p2 = T.includes(s.p2) ? s.p2 : T[1]; const q = C.esportsPredict(es, p1, p2, { line: s.line, hl: s.hl }); const teams = T.map((t, i) => ({ t, a: es.f.att[i], d: es.f.def[i] })).sort((x, y) => y.a / y.d - x.a / x.d);
      h += fold("Paarungs-Prognose (Angriff/Abwehr je Name)", `<div class="fgrid">${field("Heim", sel("es-p1", T.map((t) => [t, t]), p1))}${field("Gast", sel("es-p2", T.map((t) => [t, t]), p2))}</div>${q ? table(["Markt", "Wahrsch.", "Faire Quote"], [["λ Heim / Gast", D(q.lh, 2) + " / " + D(q.la, 2), "–"], ["1 / X / 2", P(q.o[0], 0) + " / " + P(q.o[1], 0) + " / " + P(q.o[2], 0), "–"], ["Über " + D(q.L, 1), P(q.pL), odd(q.pL)], ...(Math.abs(q.L - 7.5) > 1e-9 ? [["Über 7,5", P(q.p75), odd(q.p75)]] : []), ...(Math.abs(q.L - 8.5) > 1e-9 ? [["Über 8,5", P(q.p85), odd(q.p85)]] : []), ["HT Über " + D(q.HL, 1), P(q.pH), odd(q.pH)], ["Beide treffen", P(q.btts), odd(q.btts)]]) : ""}<h3 class="h3">Stärken</h3>${table(["Name", "Angriff", "Abwehr"], teams.map((r) => [esc(r.t), D(r.a, 2), D(r.d, 2)]))}<p class="hint">Der Fit nutzt alle Spiele gleich gewichtet und schrumpft zum Schnitt. Unter 100 Spielen und 10 Spielen je Name ist die Paarungs-Prognose nur grob.</p>`, { id: "es-pred", open: true });
    } else h += `<div class="callout warn">Für Angriff/Abwehr je Name und Paarungs-Prognosen sind mindestens 30 Spiele nötig.</div>`;
    return h;
  }

  /* ---------- Werkzeuge: Lernschleife ---------- */
  function weightsFold() {
    const i = st.learnedW && st.learnedW.info && st.learnedW.info.fb; if (!i) return "";
    const rows = C.FB_FACTORS.filter((f) => i.nz[f.id] > 0).map((f) => [esc(shortL(f.label)), D(f.w, 1), i.w[f.id] !== undefined ? D(i.w[f.id], 1) + (i.se[f.id] !== null && i.se[f.id] !== undefined ? " ± " + D(i.se[f.id], 1) : "") : "–", String(i.nz[f.id])]);
    const nfl = st.learnedW.info.nfl;
    return fold("Gelernte Faktorgewichte", `<p>${i.n >= 120 ? (i.active ? `Fußball: Gewichte aus ${i.n} abgeglichenen 90-Minuten-Spielen gelernt und im Modell aktiv (Handeingabe schlägt Lerngewicht). Hold-out (letzte 30 %): Log-Lik/Spiel ${D(i.oos.llLearned, 4)} gegen Canvas-Gewichte ${D(i.oos.llPrior, 4)}.` : `Fußball: ${esc(i.reason)}.`) : `Fußball: ${esc(i.reason)}.`}</p>${rows.length ? table(["Faktor", "Prior %", "Gelernt % (±1σ)", "Spiele mit Wert"], rows) : ""}<p class="hint">Verfahren: Poisson-Maximum-Likelihood auf ln λ mit Ridge-Prior auf die Canvas-Gewichte (kein Faktor wird ohne 30 Spiele mit Wert angefasst); Verlängerungs-/Elfmeterspiele zählen nicht. NFL: ${nfl && nfl.n >= 60 ? (nfl.active ? "Gewichte aus " + nfl.n + " Spielen gelernt." : "keine Faktoren mit genug Daten.") : esc(nfl ? nfl.reason : "noch keine Daten")}.</p>`, { id: "lern-w", tag: i.active ? "aktiv" : "wartet" });
  }
  function backtestFold(preds) {
    const bt = S.auto && S.auto.learn && S.auto.learn.backtest; if (!bt) return fold("Backtest und Closing-Line-Value", `<p class="hint">Der Backtest entsteht in der Pipeline (football-data-CSVs mit Quoten) und fehlt, solange die Auto-Daten nicht geladen sind.</p>`, { id: "lern-bt" });
    const o = bt.overall, ho = bt.holdout; const lgRows = bt.byLeague.slice(0, 12).map((x) => [esc(x.lg), String(x.n), SG(x.roi * 100, 1) + " %", x.clv === null ? "–" : SG(x.clv * 100, 1) + " %"]);
    return fold("Backtest und Closing-Line-Value (automatisch)", `${metrics([[String(bt.n.toLocaleString("de-DE")), "Spiele im Backtest", bt.from + " bis " + bt.to], [SG(o.roi * 100, 1) + " %", "ROI (" + o.n + " Wetten)", o.ci ? "Intervall " + SG(o.ci[0] * 100, 0) + " … " + SG(o.ci[1] * 100, 0) + " %" : ""], [o.clv === null ? "–" : SG(o.clv * 100, 1) + " %", "Closing-Line-Value", o.clvPos === null ? "" : P(o.clvPos, 0) + " der Wetten schlugen den Schlusskurs"], [D(bt.ll.model, 3) + " / " + D(bt.ll.close, 3), "Log-Loss Modell / Schlusskurs", "niedriger ist besser"]])}
    <p>${esc(bt.rule)}. Kalibrierung per Marktanteil im Hold-out (letzte 40 %): ${ho.calibrated.n ? "ROI " + SG(ho.calibrated.roi * 100, 1) + " % bei " + ho.calibrated.n + " Wetten" : "kein Wettsignal mehr übrig, weil der Markt-Anteil dort gegen " + P(ho.cal.wm, 0) + " geht"} (ohne Kalibrierung ${SG(ho.raw.roi * 100, 1)} % bei ${ho.raw.n} Wetten).</p>${table(["Liga", "Wetten", "ROI", "CLV"], lgRows)}<p class="hint">Ehrlich gelesen: Gegen Pinnacle-Preise schlägt das reine Modell den Markt in diesem Zeitraum nicht (negativer ROI, CLV unter 0). Der Wert der App liegt in fairen Wahrscheinlichkeiten und der Prüfung, nicht in garantierten Wetten.</p>`, { id: "lern-bt", tag: SG(o.roi * 100, 0) + " % ROI" });
  }

  async function viewLern() {
    const preds = await S.store.preds.all(); const L = C.learnFrom(preds); const open = preds.filter((p) => !p.result); const auto = preds.filter((p) => p.auto).length; const sp = st.lern.sp; const X = L[sp]; const cur = st.learned && st.learned[sp];
    const wf = X.wf; const wfTxt = wf.n >= 5 ? `Walk-forward über ${wf.n} Prognosen: Log-Loss ${D(wf.rawLL, 3)} → ${D(wf.calLL, 3)}, Brier ${D(wf.rawBrier, 3)} → ${D(wf.calBrier, 3)} (roh → kalibriert).` : `Zu wenige Prognosen für einen Walk-forward-Vergleich (ab ${C.MIN_LEARN + 5}).`;
    const spName = sp === "fb" ? "Fußball" : "NFL"; const H = X.hist; const pts = C.calibPts(X.pairs, 8);
    let h = `<div class="callout">Das Lernen läuft <b>ohne Eingabe</b>: jede angezeigte Prognose wird vor Anstoß automatisch protokolliert (in der App und 3-stündlich in der Pipeline), Ergebnisse inklusive Verlängerung/Elfmeterschießen werden automatisch abgeglichen, daraus justiert die App <b>Schärfe</b> (β), <b>Marktanteil</b> und die <b>Faktorgewichte</b> nach. Kalibrierung ab ${C.MIN_LEARN} abgeglichenen Prognosen je Sportart, Gewichte ab 120 (Fußball) bzw. 60 (NFL).</div>
    <label class="check"><input id="learn-on" type="checkbox" ${st.learnOn ? "checked" : ""}>Gelernte Kalibrierung auf Prognosen anwenden</label>
    ${metrics([[String(L.n), "abgeglichen", `${L.fb.n} Fußball · ${L.nfl.n} NFL`], [String(open.length), "offen", "wartet auf Ergebnis"], [String(auto), "automatisch", "ohne Knopfdruck"], [cur && cur.active ? "β " + D(cur.beta, 2) : "–", spName + ": Kalibrierung", cur && cur.active ? (cur.wm > 0 ? "Markt " + P(cur.wm, 0) : "ohne Markt") + (st.learnOn ? " · aktiv" : " · aus") : "noch nicht aktiv (" + X.n + "/" + C.MIN_LEARN + ")"]])}
    <div class="row"><button class="btn primary grow" data-act="lernNow">Jetzt abgleichen</button><button class="btn grow" data-act="refresh">Ergebnisse live holen</button></div>
    ${seg([["fb", "Fußball"], ["nfl", "NFL"]], sp, "lernSp")}`;
    if (!H.length) h += `<div class="empty">Noch keine abgeglichene ${spName}-Prognose. Prognosen werden automatisch protokolliert; nach dem Spiel und dem nächsten Abgleich erscheint die erste hier.</div>`;
    else {
      h += `<h3 class="h3">Güteverlauf ${spName}</h3>${seg([["roll", "Brier (20er-Fenster)"], ["ll", "Log-Loss"], ["hit", "Trefferquote"]], st.lern.view, "lernView")}`;
      const key = st.lern.view === "roll" ? ["rollBrier", "cumBrier", "Brier-Score"] : st.lern.view === "ll" ? ["rollLL", "cumLL", "Log-Loss"] : ["rollHit", "cumHit", "Trefferquote"]; const base = sp === "fb" ? (st.lern.view === "roll" ? 0.667 : st.lern.view === "ll" ? 1.0986 : 0.333) : (st.lern.view === "roll" ? 0.5 : st.lern.view === "ll" ? 0.693 : 0.5);
      const sk = H.length > 12 ? 4 : 0, HH = H.slice(sk);
      h += svgLines([{ v: HH.map((r) => r[key[0]]), color: ACC, label: key[2] + " (Fenster 20)" }, { v: HH.map((r) => r[key[1]]), color: TEAL, label: "kumuliert" }, { v: HH.map(() => base), color: AMB, label: "Raten (gleichverteilt)" }], { fmt: (v) => D(v, st.lern.view === "hit" ? 2 : 3), x0: String(sk + 1), x1: String(H.length), label: "Güteverlauf" });
      h += `<div class="hint">${st.lern.view === "hit" ? "Höher ist besser." : "Niedriger ist besser; die gelbe Linie ist das Niveau reinen Ratens."} Gesamt: Brier ${D(H[H.length - 1].cumBrier, 3)}, Log-Loss ${D(H[H.length - 1].cumLL, 3)}, Trefferquote ${P(H[H.length - 1].cumHit, 0)} (${H.length} Prognosen).</div>`;
      h += fold("Kalibrierung der gespeicherten Prognosen", (pts.length ? svgCalib(pts) : `<p class="hint">Noch zu wenige Prognosen je Wahrscheinlichkeitsbereich (mindestens 5 je Punkt).</p>`) + `<p class="hint">${wfTxt}</p>`, { id: "lern-cal" });
      h += fold("Nachjustierung im Detail", `<p>${X.n >= C.MIN_LEARN ? `Fit auf ${X.n} Prognosen (${X.nm} mit Marktquote): Schärfe β = <b>${D(X.beta, 2)}</b> (${X.beta < 0.98 ? "Modell war übervertrauend, Wahrscheinlichkeiten werden flacher" : X.beta > 1.02 ? "Modell war zu vorsichtig, Wahrscheinlichkeiten werden schärfer" : "kaum Korrektur nötig"}), Marktanteil <b>${P(X.wm, 0)}</b>${X.nm < C.MIN_LEARN ? " (zu wenige Prognosen mit Marktquote, daher 0)" : ""}.` : `Noch ${C.MIN_LEARN - X.n} abgeglichene ${spName}-Prognosen bis zur ersten Nachjustierung.`}</p><p class="hint">Verfahren: MAP-Schätzung (Log-Loss plus schwacher Prior auf β = 1 und Marktanteil 0), damit wenige Daten das Modell nicht verbiegen. Die Anpassung wirkt auf Heute, Top-Tipps und die Siegwahrscheinlichkeiten in Analyse; Über/Unter und Heatmaps bleiben unverändert.</p>`, { id: "lern-det" });
    }
    h += weightsFold(); h += backtestFold(preds);
    h += fold("Sicherung (JSON)", `<p class="hint">Prognosen, Ergebnisse, Gewichte, Eingaben, Fit-Daten und eSports-Listen sind in der Sicherung enthalten.</p><div class="row"><button class="btn grow" data-act="export">Exportieren</button><label class="btn grow filebtn">Importieren<input id="impfile" type="file" accept="application/json,.json" hidden></label></div>`, { id: "lern-bk" });
    return h;
  }
  async function viewWerkzeuge() {
    const tabs = [["gew", "Gewichte"], ["fit", "Eigener Fit"], ["es", "eSports"], ["lern", "Lernen"]]; let body = "";
    try { if (st.tool === "es") await loadEsAuto(); body = st.tool === "gew" ? viewGewichte() : st.tool === "fit" ? viewFit() : st.tool === "es" ? viewEsports() : await viewLern(); } catch (e) { console.error(e); body = `<div class="empty">Anzeige fehlgeschlagen: ${esc(e.message)}</div>`; }
    return `${seg(tabs, st.tool, "tool", 'aria-label="Werkzeug"')}${body}`;
  }

  /* ---------- Automatik: Paper-Trading, Quellenstatus, eSports-Auto ---------- */
  const fmtTs = (iso) => { try { return new Date(iso).toLocaleString("de-DE", { timeZone: "Europe/Berlin", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) + " MEZ"; } catch (e) { return "?"; } };
  const PICK = ["Heimsieg", "Remis", "Auswärtssieg"];
  function paperHtml(preds) {
    const sum = C.paperSummary(preds); const bt = S.auto && S.auto.learn && S.auto.learn.backtest; const eur = (x) => SG(x, 2) + " €";
    const list = sum.list.sort((a, b) => (a.p.ts < b.p.ts ? 1 : -1)).slice(0, 30);
    const metrics1 = `<div class="metrics"><div class="metric"><b>${sum.n}</b><span>Paper-Wetten</span><small>${sum.open} offen · ${sum.settled} abgerechnet</small></div><div class="metric"><b>${sum.settled ? eur(sum.pnl) : "–"}</b><span>Gewinn / Verlust</span><small>${sum.settled ? "Einsatz " + D(sum.staked, 0) + " €" : "wartet auf Ergebnisse"}</small></div><div class="metric"><b>${sum.settled ? SG(sum.roi * 100, 1) + " %" : "–"}</b><span>ROI</span><small>${sum.ci ? "90 %-Intervall " + SG(sum.ci[0] * 100, 0) + " … " + SG(sum.ci[1] * 100, 0) + " %" : sum.settled ? "zu wenige für Intervall" : ""}</small></div><div class="metric"><b>${sum.clv === null ? "–" : SG(sum.clv * 100, 1) + " %"}</b><span>Closing-Line-Value</span><small>${sum.nClv ? "Ø über " + sum.nClv + " Wetten" : "ab erster Abrechnung"}</small></div></div>`;
    const items = list.length ? `<div class="list">${list.map(({ p, b }) => `<div class="item"><div><div><b>${esc(p.hn || p.h)} – ${esc(p.an || p.a)}</b></div><div class="small muted tnum">${esc(PICK[b.i])} @ ${D(b.odds, 2)} (${esc(b.src || "?")}) · Edge ${SG(b.edge * 100, 1)} % · ${esc(p.ts.slice(5, 16))}${b.clv !== null ? " · CLV " + SG(b.clv * 100, 1) + " %" : ""}</div></div><div class="row" style="justify-content:flex-end">${b.done ? `<span class="pill ${b.won ? "g" : "r"}">${eur(b.pnl)}</span>` : `<span class="pill n">offen</span>`}<span class="src a">Paper</span></div></div>`).join("")}</div>` : `<div class="empty">Noch keine Paper-Wette: sie entstehen automatisch, sobald eine Prognose einen Edge von ${C.PAPER.lo * 100}–${C.PAPER.hi * 100} % hat.</div>`;
    const btTxt = bt && bt.overall ? `<p class="hint">Vergleich aus dem automatischen Walk-forward-Backtest (${bt.n.toLocaleString("de-DE")} Spiele, ${esc(bt.from)} bis ${esc(bt.to)}, ${bt.leagues} Ligen, Pinnacle-Eröffnungskurse): ${bt.overall.n} Wetten nach derselben Regel, ROI <b>${SG(bt.overall.roi * 100, 1)} %</b>${bt.overall.ci ? " (Intervall " + SG(bt.overall.ci[0] * 100, 0) + " … " + SG(bt.overall.ci[1] * 100, 0) + " %)" : ""}, Closing-Line-Value ${bt.overall.clv === null ? "–" : SG(bt.overall.clv * 100, 1) + " %"}. Das reine Modell schlägt den Markt dort nicht; Log-Loss Modell ${D(bt.ll.model, 3)} gegen Schlusskurs ${D(bt.ll.close, 3)} (niedriger = besser).</p>` : "";
    return `<section class="sect"><h2>Paper-Trading (automatisch)</h2>${metrics1}<p class="hint">Jede Prognose des <b>reinen Modells</b> (ohne Marktmischung, sonst gäbe es kaum Wetten) mit Value-Edge ${C.PAPER.lo * 100}–${C.PAPER.hi * 100} % wird vor Anstoß automatisch als Paper-Wette mit ${C.PAPER.stake} € Standardeinsatz notiert (Quote und Zeitpunkt der ersten Erkennung, einmal je Spiel; keine Wette bei fehlendem oder dünnem Rating). Nach dem Spiel rechnet die App sie selbst ab. Closing-Line-Value = Wettquote ÷ letzte Quote vor Anstoß − 1. Kein echtes Geld; ungeprüft sind Limits und Gebühren.</p>${items}${btTxt}</section>`;
  }
  const ageCls = (iso, h) => (Date.now() - Date.parse(iso) < h * 3600e3 ? "g" : Date.now() - Date.parse(iso) < 3 * h * 3600e3 ? "y" : "r");
  function autoLine() {
    const a = S.auto && S.auto.auto; if (!a) return `<div class="hint">Automatik: noch keine Pipeline-Daten geladen (nur Snapshot und Live-Abruf).</div>`;
    const lg = st.lastLog; return `<div class="hint autoline">Automatik: Auto-Daten ${esc(fmtAge(a.generatedAt))} (${esc(fmtTs(a.generatedAt))})${lg ? " · " + lg.cands + " Prognosen protokolliert" : ""} · Eingaben nur als Überschreibung</div>`;
  }
  const FACT_TXT = [
    ["Form (letzte 5 Spiele, jüngere zählen mehr, gemessen an der Erwartung)", "football-data, OpenLigaDB, ESPN", "vollautomatisch"], ["Ruhetage", "Spielhistorie dieser Quellen (inkl. Pokal/Europa, soweit dort geführt)", "vollautomatisch"], ["Reisedistanz", "Stadionkoordinaten: ESPN-Venue + Open-Meteo-Geocoding", "vollautomatisch (Zeitzone liegt vor, ohne belegtes Gewicht nicht im Modell)"],
    ["Tabellensituation / Motivation", "Tabellen aus den Ergebnissen; erst ab 70 % der Saison, sonst 0", "vollautomatisch für nationale Ligen, nicht für Pokal/Europa"], ["H2H (letzte 3 Duelle, ab 2)", "Spielhistorie seit 2025/26", "vollautomatisch"], ["Heimvorteil und Tempo je Liga", "eigener Dixon-Coles-Fit (ML) über alle Ligen", "vollautomatisch (im Rating, nicht doppelt)"],
    ["Wetter (Fußball)", "Open-Meteo am Stadionort, Anstoßstunde", "vollautomatisch (Vereine ohne Koordinaten: kein Wert)"], ["Ausfälle, Sperren, Torwart", "Fantasy Premier League API", "nur Premier League; andere Ligen: keine freie, zuverlässige Quelle"], ["Aufstellungen (Startelf)", "ESPN liefert sie erst kurz vor Anstoß und nur teilweise", "nicht zuverlässig möglich; Näherung: Startelf-Anteil der Spieler in der Ausfallliste"],
    ["Schiedsrichter, Aufstellungsqualität", "keine freie Quelle vor Anstoß", "nicht möglich (manuell überschreibbar)"], ["NFL: QB-Status", "ESPN Depth Chart + Injuries", "vollautomatisch, fließt ins Modell"], ["NFL-Teamvergleich (Punkte, Yards, EPA, Success Rate, 3rd Down, Red Zone, Turnover, Strafen, Ballbesitz, ATS, Over/Under, Form, Bye, H2H, Ränge)", "nflverse games.csv, stats_team_week, play_by_play (Pipeline)", "vollautomatisch; nur Anzeige, nicht im Modell; Ballbesitz/Strafen/Sacks je Spiel, keine Pass-Rush-Quote"], ["NFL: EPA, Tempo, Turnover", "nflverse (letzte 8 Spiele)", "vollautomatisch"], ["NFL: Wetter, Dach, Ruhe, Division", "bestehende NFL-Pipeline", "vollautomatisch"],
    ["Ergebnisse inkl. Verlängerung/Elfmeterschießen", "ESPN, OpenLigaDB, football-data", "vollautomatisch (1X2 zählt 90 Minuten)"], ["Quoten", "football-data fixtures.csv, ESPN/DraftKings im Scoreboard", "teilweise: nur wo diese Quellen Quoten führen; NFL-Moneyline fehlt; The Odds API braucht einen kostenlosen Key"], ["eSports Battle", "ESportsBattle-API (öffentlich)", "vollautomatisch"], ["eSports Valkyrie, Valhalla Cup", "TipManager sperrt Abruf (403, robots.txt)", "nicht möglich, bleibt manuell"],
  ];
  function autoStatusHtml() {
    const A_ = S.auto; if (!A_ || !A_.auto) return fold("Automatik (Pipeline)", `<p>Noch keine Pipeline-Daten geladen. Der Workflow veröffentlicht <code>data/auto.json</code>, <code>learn.json</code>, <code>predlog.json</code> und <code>results.json</code>; die App holt sie beim Öffnen.</p>`, { id: "auto" });
    const a = A_.auto, lrn = A_.learn || {}; const srcs = (a.sources || []).filter((x) => !/^fetch:/.test(x.id)); const fet = (a.sources || []).filter((x) => /^fetch:/.test(x.id));
    const comps = Object.keys(a.coverage || {}).sort((x, y) => (a.coverage[y].n - a.coverage[x].n)); const cell = (c, k) => (c.n ? (c[k] || 0) + "/" + c.n : "–");
    const cnt = lrn.counts || {};
    const m = `<div class="metrics"><div class="metric"><b>${esc(fmtTs(a.generatedAt).slice(-9, -4))}</b><span>Auto-Daten</span><small>${esc(fmtAge(a.generatedAt))}</small></div><div class="metric"><b>${Object.keys(a.fb || {}).length + Object.keys(a.nfl || {}).length}</b><span>Spiele mit Auto-Werten</span><small>${Object.keys(a.fb || {}).length} Fußball · ${Object.keys(a.nfl || {}).length} NFL</small></div><div class="metric"><b>${cnt.preds ?? "–"}</b><span>Server-Prognose-Log</span><small>${cnt.resolved ?? 0} abgeglichen · ${cnt.et ?? 0} mit Verlängerung</small></div></div>`;
    const t1 = `<div class="scroll-x"><table class="t"><thead><tr><th>Quelle</th><th class="r">Stand</th></tr></thead><tbody>${srcs.concat(fet).map((x) => `<tr><td><b>${esc(x.name)}</b><div class="small muted">${esc(x.detail || "")}</div></td><td class="r nw"><span class="pill ${x.ok ? ageCls(x.at, 4) : "r"}">${x.ok ? esc(fmtAge(x.at)) : "Fehler"}</span></td></tr>`).join("")}</tbody></table></div>`;
    const t2 = `<div class="scroll-x"><table class="t cov"><thead><tr><th>Liga</th><th class="r">Spiele</th><th class="r">Form</th><th class="r">Ruhe</th><th class="r">Reise</th><th class="r">Tab.</th><th class="r">H2H</th><th class="r">Wetter</th><th class="r">Ausf.</th><th class="r">Quote</th></tr></thead><tbody>${comps.map((k) => { const c = a.coverage[k]; return `<tr><td>${esc(S.model.compName(k))}</td><td class="r">${c.n}</td><td class="r">${cell(c, "form")}</td><td class="r">${cell(c, "rest")}</td><td class="r">${cell(c, "trav")}</td><td class="r">${cell(c, "mot")}</td><td class="r">${cell(c, "h2h")}</td><td class="r">${cell(c, "wx")}</td><td class="r">${cell(c, "inj")}</td><td class="r">${(c.odds || 0) + (c.oddsEspn || 0)}/${c.n}</td></tr>`; }).join("")}</tbody></table></div><p class="hint">Zahl = Spiele mit Auto-Wert / Spiele im Spielplan. „Ausf.“: Ausfälle/Sperren nur Premier League (FPL), sonst keine freie Quelle. „Tab.“ ohne Pokal/Europa. „Quote“ = football-data oder ESPN/DraftKings.</p>`;
    const t3 = `<div class="scroll-x"><table class="t"><thead><tr><th>Faktor / Quelle</th><th class="r">Automatik</th></tr></thead><tbody>${FACT_TXT.map((r) => `<tr><td><b>${esc(r[0])}</b><div class="small muted">${esc(r[1])}</div></td><td class="r">${esc(r[2])}</td></tr>`).join("")}</tbody></table></div>`;
    return fold("Automatik: Quellen, Frische, Abdeckung", `${m}<h3 class="h3">Quellen und Frische</h3>${t1}<h3 class="h3">Abdeckung je Liga</h3>${t2}<h3 class="h3">Was automatisch geht, was nicht</h3>${t3}`, { id: "auto", open: true, tag: esc(fmtAge(a.generatedAt)) });
  }
  async function loadEsAuto(force) {
    if (st.esAuto && !force) return st.esAuto; let j = null; try { const r = await fetch("data/esports_battle.json", { cache: "no-cache" }); if (r.ok) j = await r.json(); } catch (e) { /* offline */ }
    if (j) { st.esAuto = j; try { await sv("esAutoCache", j); } catch (e) { /* zu groß */ } } else st.esAuto = (await S.store.get("esAutoCache", null)) || null; return st.esAuto;
  }
  const esAutoText = () => { const j = st.esAuto; if (!j) return ""; const sub = st.esSub; return j.lines.filter((l) => sub === "all" || l[5] === sub).map((l) => l.slice(0, 5).join(";")).join("\n"); };

  /* ---------- Aktionen ---------- */
  const tick = () => new Promise((r) => setTimeout(r, 30));
  const resetRun = () => { run.F = null; run.bt = []; run.ev = null; };
  async function relearn() {
    const preds = await S.store.preds.all(); const L = C.learnFrom(preds); const strip = (x) => ({ n: x.n, nm: x.nm, beta: x.beta, wm: x.wm, active: x.active, wf: { n: x.wf.n, rawLL: x.wf.rawLL, calLL: x.wf.calLL } });
    const sig = () => JSON.stringify([st.learned && [st.learned.fb && [st.learned.fb.beta, st.learned.fb.wm, st.learned.fb.active], st.learned.nfl && [st.learned.nfl.beta, st.learned.nfl.wm, st.learned.nfl.active]], st.learnedW && [st.learnedW.fb, st.learnedW.nfl]]); const prev = sig();
    st.learned = { at: L.at, n: L.n, fb: strip(L.fb), nfl: strip(L.nfl) }; await saveLearned();
    const wf = C.learnWeightsFb(preds), wn = C.learnWeightsNfl(preds); st.learnedW = { fb: wf.active ? wf.w : {}, nfl: wn.active ? wn.w : {}, info: { fb: wf, nfl: wn }, at: L.at }; await sv("learnedW", st.learnedW); paperMemo = null; dirty(); return prev !== sig();
  }
  async function reconcileNow() { const preds = await S.store.preds.all(); const all = C.mergeResults(st.results, (S.auto && S.auto.results) || [], 3000); const ch = C.reconcile(preds, all); for (const p of ch) await S.store.preds.put(p); const changed = await relearn(); return { n: ch.length, changed }; }
  async function afterLive(res) { if (res && res.length) { st.results = C.mergeResults(st.results, res); await sv("results", st.results); } return reconcileNow(); }
  /** Prognose-Log vom Server (Pipeline, 3-stündlich) mit dem lokalen Log zusammenführen. Pro Spiel gewinnt der jüngste Eintrag; Ergebnisse werden übernommen. */
  async function mergeServerLog(srv) {
    if (!srv || !srv.length) return 0; const local = await S.store.preds.all(); const byKey = new Map(local.filter((p) => p.key).map((p) => [p.key, p])); let n = 0;
    for (const sp of srv) { const lo = byKey.get(sp.key); if (!lo) { const { id, ...rest } = sp; await S.store.preds.put({ ...rest, fromServer: true }); n++; continue; }
      const srvNewer = (sp.upd || "") > (lo.upd || ""); const pick = srvNewer && !lo.result ? { ...lo, ...sp, id: lo.id } : lo; const merged = { ...pick }; for (const f of ["result", "out", "hg", "ag", "et", "adv", "resolved", "auto"]) if (merged[f] === undefined || merged[f] === null) { if (sp[f] !== undefined && sp[f] !== null) merged[f] = sp[f]; }
      if (!merged.bet && sp.bet) merged.bet = sp.bet; if (!merged.odds0 && sp.odds0) { merged.odds0 = sp.odds0; merged.odds0Src = sp.odds0Src; } if (JSON.stringify(merged) !== JSON.stringify(lo)) { await S.store.preds.put(merged); n++; } }
    return n;
  }
  /** Beim Laden: Server-Log einlesen, mit allen Ergebnissen abgleichen, Gewichte/Kalibrierung nachlernen. Gibt zurück, ob neu gebaut werden muss. */
  async function syncAuto() { const n = await mergeServerLog(S.auto && S.auto.predlog); const r = await reconcileNow(); return { merged: n, ...r }; }
  /** Jede angezeigte Prognose vor Anstoß automatisch protokollieren (ohne Knopfdruck). rows: Modellzeilen (topRows). */
  async function logAll(rows) {
    if (!rows || !S.model || (S.auto && !S.auto.auto)) return 0; const cands = C.buildCandidates(rows.filter((r) => r.g.ts.slice(0, 10) >= S.today), { model: S.model, autoFx: autoFx(), inputs: st.inputs, factorsOn: st.factorsOn, cap, oddsSrc: (g) => (S.oddsSrc && S.oddsSrc[g.ts + "|" + g.h + "|" + g.a]) || "football-data", nflAutoOf: (g) => C.nflAuto(g, S.model.NFL_WX_ ? S.model.NFL_WX_[g.ts + "|" + g.h] : null) });
    const local = await S.store.preds.all(); const byKey = new Map(local.filter((p) => p.key).map((p) => [p.key, p])); const now = Date.now(); let n = 0;
    for (const c of cands) { const rec = C.autoLogUpdate(byKey.get(c.key), c, now); if (!rec) continue; await S.store.preds.put(rec); n++; }
    if (n) paperMemo = null; st.lastLog = { n, at: new Date().toISOString(), cands: cands.length }; return n;
  }
  async function act(a, b, v) {
    switch (a) {
      case "tool": st.tool = v; render(); return true;
      case "heatN": st.heatN = v; patch(["s-heat-b"]); document.querySelectorAll('[data-act="heatN"]').forEach((x) => x.setAttribute("aria-pressed", String(x.dataset.v === v))); return true;
      case "fxReset": { const k = S.cur && S.cur.key; if (k) { delete st.inputs[k]; await sv("factorInputs", st.inputs); dirty(); render(); } return true; }
      case "fwReset": if (confirm("Alle Faktor-Gewichte auf Standard setzen?")) { st.factors = { fb: {}, nfl: {} }; await saveFactors(); dirty(); render(); } return true;
      case "fitPreset": { st.fitText = C.expandFoot(v === "BL" ? S.snap.BL_TEAMS : S.snap.PL_TEAMS, v === "BL" ? S.snap.BL_ROWS : S.snap.PL_ROWS); resetRun(); await sv("fitText", st.fitText); render(); return true; }
      case "fitClear": st.fitText = ""; resetRun(); await sv("fitText", ""); render(); return true;
      case "fitRun": resetRun(); ensureFit(); render(); return true;
      case "btRun": { ensureFit(); if (!run.F || run.busy) return true; run.busy = true; render(); await tick(); const t0 = Date.now(); try { const r = C.runBacktest(run.F); run.bt = r.bt; run.ev = r.ev; run.ms = Date.now() - t0; } catch (e) { toast("Backtest fehlgeschlagen: " + e.message); } run.busy = false; render(); return true; }
      case "calM": case "roiM": st.fitSettings[a] = v; await sv("fitSettings", st.fitSettings); render(); return true;
      case "esLg": st.esSettings.lg = v; await sv("esSettings", st.esSettings); render(); return true;
      case "esClear": delete st.esTxt[st.esSettings.lg]; await sv("esTxt", st.esTxt); render(); return true;
      case "lernSp": st.lern.sp = v; render(); return true; case "lernView": st.lern.view = v; render(); return true;
      case "lernNow": { const r = await reconcileNow(); toast(r.n ? r.n + " Prognose(n) abgeglichen" : "Nichts Neues zum Abgleichen"); if (r.changed) rebuild(); render(); return true; }
    }
    return false;
  }
  async function onChange(e) {
    const t = e.target, id = t.id || "";
    if (t.dataset && t.dataset.fx !== undefined) { const k = S.cur && S.cur.key; if (!k) return true; const inp = st.inputs[k] || (st.inputs[k] = {}); const val = t.value.trim().replace(",", "."); if (val === "" || !isFinite(Number(val))) { delete inp[t.dataset.fx]; if (val !== "") t.value = ""; } else inp[t.dataset.fx] = val; if (!Object.keys(inp).length) delete st.inputs[k]; await sv("factorInputs", st.inputs); dirty(); patch(["s-top", "s-mk", "s-heat-b", "s-ah-b", "fx-out", "s-bars", "lv-out"]); const tag = document.querySelector('details[data-fold="fx"] .tag'); if (tag) tag.textContent = foldTagTxt(k); refreshBadges(k); return true; }
    if (t.dataset && t.dataset.fw) { const [sp, key] = t.dataset.fw.split("|"); const v = t.value.trim().replace(",", "."); if (v === "" || !isFinite(Number(v))) { delete st.factors[sp][key]; const def = sp === "fb" ? C.FB_FACTORS.find((f) => f.id === key).w : C.NFL_FACTORS.find((f) => f.id === key.replace(/_w[mt]$/, ""))[key.endsWith("_wm") ? "wm" : "wt"]; t.value = String(def); } else st.factors[sp][key] = Number(v); await saveFactors(); dirty(); return true; }
    if (id === "fx-on") { st.factorsOn = t.checked; await saveFactors(); dirty(); return true; }
    if (id === "learn-on") { st.learnOn = t.checked; await saveLearned(); dirty(); rebuild(); render(); return true; }
    if (id === "fit-text") { st.fitText = t.value; resetRun(); await sv("fitText", st.fitText); render(); return true; }
    if (id === "fitfile" && t.files[0]) { st.fitText = await t.files[0].text(); resetRun(); await sv("fitText", st.fitText); render(); return true; }
    if (/^fs-(half|k|warm|block|thr)$/.test(id)) { st.fitSettings[id.slice(3)] = t.value; await sv("fitSettings", st.fitSettings); if (id !== "fs-thr") { resetRun(); } render(); return true; }
    const fsm = { "fs-ensh": "ensH", "fs-ensa": "ensA", "fs-eoh": "eoH", "fs-eod": "eoD", "fs-eoa": "eoA" }; if (fsm[id]) { st.fitSettings[fsm[id]] = t.value; await sv("fitSettings", st.fitSettings); render(); return true; }
    if (id === "es-text") { st.esTxt[st.esSettings.lg] = t.value; await sv("esTxt", st.esTxt); render(); return true; }
    if (id === "esfile" && t.files[0]) { st.esTxt[st.esSettings.lg] = await t.files[0].text(); await sv("esTxt", st.esTxt); render(); return true; }
    if (id === "es-sub") { st.esSub = t.value; esMemo = { key: "", v: null }; render(); return true; }
    if (id === "es-ent") { st.esSettings.ent = t.checked; await sv("esSettings", st.esSettings); render(); return true; }
    const esm = { "es-line": "line", "es-hl": "hl", "es-k": "k", "es-kfit": "kfit", "es-p1": "p1", "es-p2": "p2" }; if (esm[id]) { st.esSettings[esm[id]] = t.value; await sv("esSettings", st.esSettings); render(); return true; }
    return false;
  }
  function onInput(e) {
    const t = e.target; if (t.dataset && t.dataset.lv) { st.live[t.dataset.lv] = t.value; const o = document.getElementById("lv-out"); if (o) { o.innerHTML = liveOut(num(o.dataset.lh, 1.5), num(o.dataset.la, 1.2), num(o.dataset.share, 0.447)); env.animate(o); } return true; } return false;
  }
  return { st, load, hooks, cal, calCfg, keyFb, fbEffect, fbExtras, nflExtras, heatFold, views: { werkzeuge: viewWerkzeuge }, act, onChange, onInput, afterLive, reconcileNow, relearn, syncAuto, logAll, mergeServerLog, paperHtml, autoStatusHtml, autoLine, loadEsAuto, run, dirty };
}
