// Analysetool PWA: Oberfläche, Routing, Zustand. Rechenkern: model.js (aus der Canvas-Page extrahiert), Live-Abruf: live.js, Speicher: store.js.
import { openStore } from "./store.js";
import * as EX from "./expert.js";
import * as M from "./model.js";
import * as LV from "./live.js";
import * as C from "./calc.js"; import * as TU from "./tune.js";
import * as NC from "./nflcmp.js";
import * as FC from "./fbcmp.js";
import * as PL from "./plus.js";
import { createTools } from "./tools.js";
import { createExpert } from "./expertui.js";

const { D, P, SG, num, clamp, odd } = M;
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const APP_VERSION = "1.9.0";
const Q = new URLSearchParams(location.search);

/* ============================ Zustand ============================ */
const S = {
  store: null, snap: null, snapSrc: "gebündelt", live: null, ov: {}, model: null, today: LV.berlinToday(), settings: { theme: "auto" },
  route: { area: "heute", sub: "", arg: "" }, rows: null, rowsKey: "", busy: false, liveStatus: [], online: navigator.onLine !== false, swUpdate: false,
  ui: { day: null, dsort: "time", dcomp: "alle", dgroup: true, tsort: "top", trange: "all", tsp: "alle", tcomp: "alle", tmin: "0", tclean: false, tn: "20", tline: "2.5", tside: "Über", tmore: false, fbH: "", fbA: "", fbCmp: "auto", fbLg: "", nflH: "", nflA: "", tmLg: "", tmSp: "fb", logView: "all", installHide: false },
  open: new Set(), ctx: new Map(), scroll: {}, foldState: {}, lastSub: {},
};
const AREAS = [["heute", "Heute"], ["tipps", "Top-Tipps"], ["experte", "Experte"], ["analyse", "Analyse"], ["quoten", "Quoten"], ["mehr", "Mehr"]];
const SUBS = { experte: [["tipps", "Sicher"], ["tag", "Tagesscheine"], ["spiele", "Je Spiel"], ["value", "Value"], ["schein", "Schein"], ["zeugnis", "Zeugnis"]], analyse: [["spiel", "Spiel"], ["fussball", "Fußball"], ["nfl", "NFL"], ["teams", "Teams"], ["werkzeuge", "Werkzeuge"]], quoten: [["rechner", "Rechner"], ["tracker", "Tracker"], ["log", "Prognose-Log"]], mehr: [["anleitung", "Anleitung"], ["daten", "Daten & Live"], ["methodik", "Methodik"]] };

/* ============================ Kleine Helfer ============================ */
function toast(msg, ms = 2600) { const t = $("#toast"); t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, ms); }
const fmtDT = (iso) => { try { return new Date(iso).toLocaleString("de-DE", { timeZone: "Europe/Berlin", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }); } catch (e) { return iso; } };
const dLbl = (iso) => { const wd = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"][new Date(iso + "T12:00:00Z").getUTCDay()]; return wd + " " + iso.slice(8, 10) + "." + iso.slice(5, 7) + "."; };
const dLong = (iso) => dLbl(iso) + iso.slice(0, 4);
const gTitle = (g) => (g.sp === "fb" ? S.model.fbNm(g.h) + " – " + S.model.fbNm(g.a) : (S.model.NFL_NAMES[g.a] || g.a) + " @ " + (S.model.NFL_NAMES[g.h] || g.h));
const nfN = (k) => S.model.NFL_NAMES[k] || k;
const pill = (a) => `<span class="pill ${a.t}">${esc(a.l)}</span>`;
function seg(opts, val, act, extra = "") { return `<div class="seg" role="group" ${extra}>${opts.map(([v, l]) => `<button type="button" data-act="${act}" data-v="${esc(v)}" aria-pressed="${v === val}">${esc(l)}</button>`).join("")}</div>`; }
function fold(title, body, o = {}) { const op = o.id && S.foldState[o.id] !== undefined ? S.foldState[o.id] : o.open; return `<details class="fold" ${op ? "open" : ""} ${o.id ? `data-fold="${o.id}"` : ""}><summary><span>${title}</span>${o.tag ? `<span class="tag">${esc(o.tag)}</span>` : ""}</summary><div class="fold-body">${body}</div></details>`; }
function field(label, inner) { return `<label class="field"><span>${esc(label)}</span>${inner}</label>`; }
const sel = (id, opts, val, attrs = "") => `<select id="${id}" ${attrs}>${opts.map((o) => (o.group ? `<optgroup label="${esc(o.group)}">${o.items.map((x) => `<option value="${esc(x[0])}" ${String(x[0]) === String(val) ? "selected" : ""}>${esc(x[1])}</option>`).join("")}</optgroup>` : `<option value="${esc(o[0])}" ${String(o[0]) === String(val) ? "selected" : ""}>${esc(o[1])}</option>`)).join("")}</select>`;
function probBar(p, names, big = false) {
  const tot = Math.max(1e-9, p.reduce((a, b) => a + b, 0)); let mi = 0; p.forEach((x, i) => { if (x > p[mi]) mi = i; });
  return `<div class="pbar ${p.length === 2 ? "two" : ""} ${big ? "big" : ""}"><div class="track">${p.map((x, i) => `<div class="seg-w c${i}" data-w="${(x / tot) * 100}%" style="width:${100 / p.length}%"></div>`).join("")}</div><div class="labels">${p.map((x, i) => `<span class="${i === mi ? "top" : ""}"><i class="c${i}"></i>${esc(names[i])} ${P(x / tot, 0)}</span>`).join("")}</div></div>`;
}
function animateBars(root = document) { requestAnimationFrame(() => requestAnimationFrame(() => root.querySelectorAll(".seg-w[data-w]").forEach((el) => { el.style.width = el.dataset.w; el.removeAttribute("data-w"); }))); }
const ICONS = {
  heute: '<g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="5" width="16" height="15" rx="3"/><path d="M4 10h16M8 3v4M16 3v4"/></g>',
  tipps: '<g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4l2.5 5 5.5.8-4 3.9.9 5.5L12 16.6 7.1 19.2l.9-5.5-4-3.9 5.5-.8z"/></g>',
  experte: '<g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.6 10.8c.7.6 1.1 1.3 1.1 2.2h5c0-.9.4-1.6 1.1-2.2A6 6 0 0 0 12 3z"/></g>',
  analyse: '<g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 20V11M12 20V5M19 20v-6"/></g>',
  quoten: '<g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="6.5" width="17" height="11" rx="3"/><circle cx="12" cy="12" r="2.4"/></g>',
  mehr: '<g fill="currentColor"><circle cx="6" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="18" cy="12" r="1.7"/></g>',
};
const REFRESH = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/></svg>';

/* ============================ Ampeln ============================ */
const ampVal = (e) => (e === null ? { t: "n", l: "keine Quote" } : e < 0 ? { t: "r", l: "kein Value (" + SG(e * 100, 1) + " %)" } : e < 0.03 ? { t: "y", l: "Value knapp (" + SG(e * 100, 1) + " %)" } : e <= 0.15 ? { t: "g", l: "Value " + SG(e * 100, 1) + " %" } : { t: "y", l: SG(e * 100, 1) + " % – prüfen" });
function ampData(r) {
  if (r.g.sp === "nfl") { if (r.dSp !== undefined && Math.abs(r.dSp) > C.NFL_BLEND.warnSpread || r.dTot !== undefined && Math.abs(r.dTot) > C.NFL_BLEND.warnTotal) return { t: "y", l: "Modell weicht stark vom Markt ab" }; return [r.g.h, r.g.a].some((k) => /QB:/.test(S.snapInj[k] || "")) ? { t: "y", l: "QB-Meldung bei ESPN" } : { t: "g", l: "keine QB-Meldung bei ESPN" }; }
  if (r.warn.some((w) => w.indexOf("kein Rating") === 0)) return { t: "r", l: "Team ohne Rating" };
  if (r.warn.length) { const th = r.warn.some((w) => w.indexOf("dünn") === 0), cr = r.warn.indexOf("ligenübergreifend") >= 0; return { t: "y", l: th && cr ? "dünne Daten, ligenübergreifend" : th ? "dünne Daten" : "ligenübergreifend" }; }
  return { t: "g", l: "Daten ok" };
}
function cardLines(r) {
  const g = r.g, ln = [];
  if (g.sp === "fb") { ln.push("Erwartete Tore: " + D(r.exp, 2) + " (" + D(r.lh, 1) + " : " + D(r.la, 1) + ")"); ln.push("Über 2,5: " + P(r.p25, 0) + " · Unter 2,5: " + P(1 - r.p25, 0) + " · Beide treffen: " + P(r.bt === null ? 0 : r.bt, 0)); }
  else {
    ln.push("Spread (Modell mit Markt gemischt): " + nfN(g.h) + " " + SG(-r.mg, 1) + (g.mk !== null ? " · Markt " + SG(g.mk, 1) + " · reines Modell " + SG(-r.mgRaw, 1) : ""));
    ln.push("Total (Modell mit Markt gemischt): " + D(r.exp, 1) + (g.tot !== null ? " · Markt-Total " + D(g.tot, 1) + " · reines Modell " + D(r.expRaw, 1) + " · Über " + P(r.pOver, 0) : " · kein Markt-Total"));
    const wx = S.model.NFL_WX_ ? S.model.NFL_WX_[g.ts + "|" + g.h] : null;
    ln.push(wx ? "Wetter (Open-Meteo): Wind " + D(wx[0], 0) + " mph, " + D(wx[1], 0) + " °F, " + ["kein Niederschlag", "leichter Niederschlag", "starker Niederschlag"][wx[2]] + " · Einfluss auf den Total: " + SG(C.windAdj(wx), 1) + " Pkt. (nur Wind belegt; Kälte/Niederschlag nicht eingerechnet)" : g.roof === "dome" || g.roof === "closed" ? "Wetter: Dach geschlossen/Dome, kein Wettereinfluss" : "Wetter: keine Prognose vorhanden");
    ln.push("Verletzungen (ESPN, unvollständig, nicht im Modell): " + g.h + ": " + (S.snapInj[g.h] || "keine Angabe") + " | " + g.a + ": " + (S.snapInj[g.a] || "keine Angabe"));
  }
  ln.push(r.edge === null ? "Value: keine Quote vorhanden" : "Value: " + SG(r.edge * 100, 1) + " % (" + r.eLab + ")" + (r.edge > 0.15 ? " – über 15 %: eher Modellfehler, Quote und Teamnews prüfen" : ""));
  if (r.warn.length) ln.push("Hinweis: " + r.warn.join("; "));
  return ln;
}
/** Buchmacherquote des Spitzentipps einer Karte (Heute, Top-Tipps, Spiele): Bestpreis mit Anbieter, grün ab „lohnt ab“. */
function bkTop(r) {
  const v = EX.topBook(r); if (!v) return "";
  if (v.k === "none" || v.k === "asm") return `<span class="bk bk-${v.k}" data-bk="${v.k}">${esc(v.text)}</span>`;
  return `<span class="bk bk-${v.k}" data-bk="${v.k}">Buchmacher <b>${D(v.o, 2)}</b>${v.src ? ` <span class="bk-s">(${esc(v.src)})</span>` : ""} <i class="bk-f">${v.k === "ok" ? "✓ ≥ lohnt ab" : "unter lohnt ab"}</i></span>`;
}
function cardHtml(r, when, rank, extra) {
  const g = r.g; S.ctx.set(g.id, [r, when, rank, extra]); const night = parseInt(g.ts.slice(11, 13), 10) < 6; const open = S.open.has(g.id);
  return `<article class="card" data-gid="${g.id}"><div class="meta"><span>${esc((rank ? rank + ". " : "") + when + (night ? " (US-Abend)" : "") + " · " + S.model.compName(g.comp) + (g.extra ? " · " + g.extra : ""))}</span></div>
  <h3 class="title">${esc(gTitle(g))}</h3>${probBar(r.o, g.sp === "fb" ? ["Heim", "Remis", "Gast"] : [g.h, g.a])}
  <div class="tip">${esc("Tipp: " + r.tip + " (" + P(r.pTop, 0) + ")" + (extra ? " · " + extra : ""))}</div>
  <div class="bkrow">${bkTop(r)}</div>
  <div class="pills">${pill(ampVal(r.edge))}${pill(ampData(r))}</div>
  <div class="row"><button class="btn grow" data-act="toggle" data-id="${g.id}" aria-expanded="${open}">${open ? "Weniger" : "Details"}</button><button class="btn primary grow" data-act="open" data-id="${g.id}">Vollanalyse</button></div>
  ${open ? `<div class="detail">${cardLines(r).map((l) => `<div>${esc(l)}</div>`).join("")}</div>` : ""}</article>`;
}

/* ============================ Daten & Modell ============================ */
function rebuild() {
  const sn = S.snap, lv = S.live && Date.parse(S.live.fetchedAt) >= Date.parse(sn.generatedAt) ? S.live : null; const data = { ...sn };
  if (lv && lv.fix) data.FB_FIX = lv.fix;
  if (lv && lv.nfl) { data.NFL_FIX = lv.nfl.fix; data.NFL_PRE = lv.nfl.pre; const keys = new Set(lv.nfl.fix.map((f) => f[0] + "|" + f[2])); const wx = {}; Object.keys(sn.NFL_WX).forEach((k) => { if (keys.has(k)) wx[k] = sn.NFL_WX[k]; }); data.NFL_WX = { ...wx, ...lv.nfl.wx }; if (lv.nfl.inj) data.NFL_INJ = lv.nfl.inj; }
  data.FB_FIX = LV.attachOdds(data.FB_FIX, sn.FB_FIX, S.ov);
  { const inj = C.injectAutoOdds(data.FB_FIX, S.auto && S.auto.auto && S.auto.auto.fb); data.FB_FIX = inj.fix; S.oddsSrc = inj.src; S.oddsMeta = inj.meta || {}; for (const f of data.FB_FIX) { const k = f[0] + "|" + f[2] + "|" + f[3]; if (S.ov[f[1] + "|" + f[2] + "|" + f[3]]) S.oddsSrc[k] = "manuell"; } }
  S.data = data; S.model = M.createModel(data, undefined, T.hooks()); S.model.NFL_WX_ = data.NFL_WX; S.snapInj = data.NFL_INJ; S.today = LV.berlinToday(); S.rows = null; S.rowsKey = ""; S.activeLive = lv;
  { const nflA = S.auto && S.auto.auto && S.auto.auto.nfl; for (const g of S.model.GAMES) { const k = g.ts + "|" + g.h + "|" + g.a; if (g.sp === "fb") { if (S.oddsMeta[k]) g.oddsMeta = S.oddsMeta[k]; if (S.oddsSrc[k]) g.oddsSrc = S.oddsSrc[k]; } else if (nflA && nflA[k] && nflA[k].odds) g.oddsMeta = nflA[k].odds; } }
  const days = gameDays(); if (!S.ui.day || (days.length && !days.includes(S.ui.day) && S.ui.day < S.today)) S.ui.day = days.includes(S.today) ? S.today : days[0] || S.today;
}
function topRows(L = 2.5) { const k = String(L); if (S.rows && S.rowsKey === k) return S.rows; S.rowsKey = k; S.rows = S.model.topRows(L, 1.9, 25, 13.5, 13, 45.2, true, true); return S.rows; }
const gameDays = () => [...new Set(S.model.GAMES.map((g) => LV.gameDay(g.ts)).filter((d) => d && d >= S.today))].sort();
const comps = (rows) => [...new Set(rows.map((r) => r.g.comp))].sort((x, y) => S.model.compPri(x) - S.model.compPri(y) || (S.model.compName(x) < S.model.compName(y) ? -1 : 1));
const isClean = (r) => r.warn.every((w) => w.indexOf("QB/") === 0);
const gDay = (g) => LV.gameDay(g.ts);
/** Gemeinsame Datumsauswahl für Top-Tipps und Experte. Standard „Heute“; leerer heutiger Tag springt zum nächsten Spieltag. */
function datePicker({ days, counts, inputId = "f-pdate" }) {
  const today = S.today, r = LV.resolvePickDay(today, days, S.ui.pickDay), tomorrow = LV.addDays(today, 1);
  const total = Object.values(counts).reduce((a, n) => a + n, 0);
  const pressed = r.all ? "all" : r.day === today ? "today" : r.day === tomorrow ? "tomorrow" : r.day;
  const chips = [["today", "Heute", counts[today] || 0], ["tomorrow", "Morgen", counts[tomorrow] || 0]];
  for (const d of days) { if (d === today || d === tomorrow) continue; chips.push([d, LV.dayName(d), counts[d] || 0]); }
  if (!r.all && r.day && r.day !== today && r.day !== tomorrow && !days.includes(r.day)) chips.push([r.day, LV.dayName(r.day), counts[r.day] || 0]);
  chips.push(["all", "Alle", total]);
  const val = r.all ? "" : r.day;
  return `<div class="daypick"><div class="chips" role="group" aria-label="Spieltag">${chips.map(([v, l, n]) => `<button type="button" class="chip" data-act="pday" data-v="${esc(v)}" aria-pressed="${v === pressed}">${esc(l)}<span class="n">${n}</span></button>`).join("")}</div>
    ${field("Anderer Tag", `<input id="${inputId}" type="date" value="${esc(val)}" min="${today}">`)}
    ${r.hint ? `<div class="hint xjump">${esc(r.hint)}</div>` : ""}</div>`;
}
function pickResolved(days) { return LV.resolvePickDay(S.today, days, S.ui.pickDay); }
function inPick(day, r) { return r.all ? day >= S.today : day === r.day; }


function statusLine() {
  const lv = S.activeLive;
  if (S.busy) return `<span class="status"><i class="dot y"></i>Live-Abruf läuft …</span>`;
  if (lv) { const fails = (lv.status || []).filter((s) => !s.ok).length; return `<span class="status"><i class="dot ${fails ? "y" : "g"}"></i>Live ${fmtDT(lv.fetchedAt)}${fails ? " · " + fails + " Quelle(n) ohne Antwort" : ""}</span>`; }
  return `<span class="status"><i class="dot"></i>Snapshot ${esc(S.snap.STAND_T)}${S.online ? "" : " · offline"}</span>`;
}
const rgHint = () => `<p class="hint rg">Wetten kann süchtig machen und ist erst ab 18 erlaubt. Nur Geld einsetzen, dessen Verlust du verkraftest. Hilfe: Beratungstelefon zur Glücksspielsucht 0800 1372700 (kostenfrei), check-dein-spiel.de. Die Zahlen hier sind Modellrechnungen, keine Gewinnversprechen.</p>`;
const valueEvidence = () => { const b = S.auto && S.auto.learn && S.auto.learn.backtest && S.auto.learn.backtest.overall; return b ? ` Zur Einordnung: Im Backtest brachten Fußball-Wetten mit Edge 3–15 % einen ROI von ${SG(b.roi * 100, 1).replace("-", "−")} % (${b.n.toLocaleString("de-DE")} Wetten) – ein hoher Edge ist meist Modellfehler, kein Vorteil.` : ""; };
function staleBanner() {
  const st = C.staleInfo(Date.now(), [S.snap && S.snap.generatedAt, S.auto && S.auto.auto && S.auto.auto.generatedAt]); if (!st || !st.level) return "";
  return `<div class="stale-banner ${st.level > 1 ? "bad" : ""}" role="status"><b>Daten ${C.ageText(st.h)} alt.</b> ${st.level > 1 ? "Die automatische Aktualisierung steht still – Prognosen und Quoten nicht für Entscheidungen verwenden." : "Normal sind höchstens 4 Std. Die automatische Aktualisierung hängt vermutlich; Prognosen und Quoten können überholt sein."} <button class="btn quiet sm" data-act="refresh">Live prüfen</button></div>`;
}
function header(title, subline) {
  return `<header class="head"><div><h1 class="large-title">${esc(title)}</h1><div class="sub">${subline || ""}</div><div style="margin-top:6px">${statusLine()}</div>${staleBanner()}${S.swUpdate ? `<div class="stale-banner upd" role="status"><b>Neue Version verfügbar.</b> <button class="btn primary sm" data-act="reloadApp">Jetzt neu laden</button></div>` : ""}</div><button class="icon-btn ${S.busy ? "spin" : ""}" data-act="refresh" aria-label="Live aktualisieren" ${S.busy ? "disabled" : ""}>${REFRESH}</button></header>`;
}
function subnav(area) { const o = SUBS[area]; if (!o) return ""; return seg(o, S.route.sub || o[0][0], "sub"); }

/* ============================ Ansichten ============================ */
function installHint() {
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1); const standalone = navigator.standalone === true || matchMedia("(display-mode: standalone)").matches;
  if (!ios || standalone || S.ui.installHide) return "";
  return `<div class="callout"><b>Als App installieren:</b> in Safari auf „Teilen“ tippen, dann „Zum Home-Bildschirm“. <button class="btn quiet sm" data-act="hideInstall">Ausblenden</button></div>`;
}
/* ---------- Teamsuche, Favoriten, Linienbewegungen (1.7.0) ---------- */
const favs = () => (S.settings.favs = S.settings.favs || []);
const favName = (f) => { const [sp, ...r] = f.split(":"); const k = r.join(":"); return sp === "fb" ? S.model.fbNm(k) : nfN(k); };
const favBtn = (f, name) => { const on = favs().includes(f); return `<button class="btn sm fav${on ? " on" : ""}" data-act="fav" data-v="${esc(f)}" aria-pressed="${on}" aria-label="${esc((on ? "Favorit entfernen: " : "Als Favorit merken: ") + name)}">${on ? "★" : "☆"} ${esc(name)}</button>`; };
const nextGamesHtml = (f, max = 2) => { const gs = PL.gamesOf(f, S.model.GAMES, S.today, gDay).slice(0, max); return gs.length ? gs.map((g) => `<button class="lnk" data-act="open" data-id="${g.id}">${esc(S.model.fmtTs(g.ts) + " · " + gTitle(g))}</button>`).join("") : `<span class="hint">kein Spiel im Spielplan</span>`; };
function teamSearchHtml() {
  const q = S.ui.tq || ""; if (q.trim().length < 2) return `<p class="hint">Mindestens 2 Buchstaben, z. B. „Bayern“, „Arsenal“ oder „Lions“.</p>`;
  const res = PL.searchTeams(q, S.model.FB_TM, S.model.NFL_NAMES, (lg) => (S.model.FB_LGM[lg] ? S.model.FB_LGM[lg].n : lg));
  return res.length ? `<ul class="tlist">${res.map((t) => `<li><div class="tl-h"><b>${esc(t.name)}</b><small>${esc(t.sub)}</small>${favBtn(t.fav, "")}</div><div class="tl-g">${nextGamesHtml(t.fav)}</div></li>`).join("")}</ul>` : `<p class="hint">Kein Team gefunden.</p>`;
}
function favsFold() {
  const f = favs(); const list = f.length ? `<ul class="tlist">${f.map((x) => `<li><div class="tl-h"><b>★ ${esc(favName(x))}</b>${favBtn(x, "")}</div><div class="tl-g">${nextGamesHtml(x, 3)}</div></li>`).join("")}</ul>` : `<p class="hint">Noch keine Favoriten: Team suchen und ☆ antippen (oder in Analyse › Spiel). Gespeichert nur auf diesem Gerät.</p>`;
  return fold("Teams und Favoriten" + (f.length ? ` (${f.length})` : ""), `${list}${field("Team suchen", `<input id="f-tsearch" type="search" autocomplete="off" value="${esc(S.ui.tq || "")}" placeholder="Teamname">`)}<div id="tsres">${teamSearchHtml()}</div>`, { id: "favs", open: f.length > 0 });
}
function movesFold() {
  const rows = topRows().filter((r) => gDay(r.g) >= S.today).map((r) => ({ key: r.g.sp === "fb" ? C.fbKey(r.g) : C.nflKey(r.g), g: r.g }));
  const mv = PL.lineMoves((S.auto && S.auto.predlog) || [], rows, S.model.NFL_NAMES); if (!mv.length) return "";
  return fold(`Linien stark bewegt (${mv.length})`, `<ul class="tlist">${mv.slice(0, 15).map((m) => `<li><div class="tl-h"><b>${esc(gTitle(m.g))}</b><small>${esc(S.model.fmtTs(m.g.ts))}</small></div><div class="tl-g"><span>${esc(m.txt)}</span><button class="lnk" data-act="open" data-id="${m.g.id}">Analyse</button></div></li>`).join("")}</ul><p class="hint">Vergleich mit dem ersten Stand, den die Pipeline protokolliert hat (alle 3 Stunden). Schwellen: Fußball ab ${Math.round(PL.MOVE.fbPp * 100)} Prozentpunkten beim 1X2, NFL Spread ab ${D(PL.MOVE.nflSpread, 1)} Punkten oder über 3/7, Total ab ${PL.MOVE.nflTotal} Punkten. Eine starke Bewegung heißt oft: neue Info (Ausfall, Aufstellung, Wetter) – vor einer Wette prüfen. Kein Push, nur Hinweis in der App.</p>`, { id: "moves", tag: "Hinweis" });
}
function viewHeute() {
  const rowsAll = topRows(); const days = gameDays(); const day = S.ui.day; const cnt = (d) => rowsAll.filter((r) => r.g.ts.slice(0, 10) === d).length;
  let rows = rowsAll.filter((r) => r.g.ts.slice(0, 10) === day); const cs = comps(rows); if (S.ui.dcomp !== "alle" && !cs.includes(S.ui.dcomp)) S.ui.dcomp = "alle"; if (S.ui.dcomp !== "alle") rows = rows.filter((r) => r.g.comp === S.ui.dcomp);
  const so = S.ui.dsort; rows = rows.slice().sort((a, b) => (so === "time" ? (a.g.ts < b.g.ts ? -1 : a.g.ts > b.g.ts ? 1 : S.model.compPri(a.g.comp) - S.model.compPri(b.g.comp)) : so === "top" ? b.pTop - a.pTop : (b.edge === null ? -9 : b.edge) - (a.edge === null ? -9 : a.edge)));
  const nFb = rows.filter((r) => r.g.sp === "fb").length, nN = rows.length - nFb; const best = rows.filter(isClean).sort((a, b) => b.pTop - a.pTop)[0]; const bv = rows.filter((r) => r.edge !== null).sort((a, b) => b.edge - a.edge)[0];
  const body = rows.length === 0 ? `<div class="empty"><div>Für ${esc(dLong(day))} sind im Spielplan keine Spiele${S.ui.dcomp !== "alle" ? " dieses Wettbewerbs" : ""}.</div>${days.length ? `<div class="row"><button class="btn primary" data-act="day" data-v="${days[0]}">Zum ersten Spieltag (${dLbl(days[0])})</button></div>` : ""}</div>`
    : S.ui.dgroup && so === "time" ? cs.filter((c) => rows.some((r) => r.g.comp === c)).map((c) => { const rr = rows.filter((r) => r.g.comp === c); return `<section><div class="group-h"><h2>${esc(S.model.compName(c))}</h2><span>${rr.length} ${rr.length === 1 ? "Spiel" : "Spiele"}</span></div><div class="cards">${rr.map((r) => cardHtml(r, r.g.ts.slice(11, 16) + " Uhr")).join("")}</div></section>`; }).join("")
    : `<div class="cards">${rows.map((r) => cardHtml(r, r.g.ts.slice(11, 16) + " Uhr")).join("")}</div>`;
  return `${header("Heute", esc(day === S.today ? "Heute · " + dLong(day) : dLong(day)) + " · Zeiten in MEZ")}<div class="stack">${installHint()}${T.autoLine()}${movesFold()}${favsFold()}
  <div class="row"><button class="btn grow" data-act="dshift" data-v="-1">‹ Vortag</button><button class="btn grow ${day === S.today ? "" : "primary"}" data-act="day" data-v="${S.today}">Heute</button><button class="btn grow" data-act="dshift" data-v="1">Folgetag ›</button></div>
  <div class="chips">${days.map((d) => `<button class="chip" data-act="day" data-v="${d}" aria-pressed="${d === day}">${dLbl(d)} (${cnt(d)})</button>`).join("")}</div>
  ${seg([["time", "Uhrzeit"], ["top", "Sicherster Tipp"], ["edge", "Value"]], so, "dsort")}
  ${fold("Tagesüberblick", rows.length ? `<div class="metrics"><div class="metric"><b>${rows.length}</b><span>Spiele</span><small>${nFb} Fußball · ${nN} NFL</small></div><div class="metric"><b>${cs.length}</b><span>Wettbewerbe</span><small>${rows.filter((r) => r.edge !== null).length} Spiele mit Quote</small></div><div class="metric"><b>${best ? P(best.pTop, 0) : "–"}</b><span>Sicherster Tipp</span><small>${best ? esc(best.tip) : ""}</small></div><div class="metric"><b>${bv && bv.edge !== null ? SG(bv.edge * 100, 1) + " %" : "–"}</b><span>Höchste Edge</span><small>${bv ? esc(gTitle(bv.g)) + (bv.edge > 0.15 ? " (über 15 %: eher Modellfehler)" : "") : ""}</small></div></div><p class="hint">Alles Modellrechnung ohne Verletzungen und Aufstellungen. Hohe Wahrscheinlichkeit ist nicht dasselbe wie Value.</p>` : `<p>Keine Spiele an diesem Tag.</p>`, { id: "ueberblick", tag: rows.length + " Spiele" })}
  ${fold("Filter & Datum", `<div class="fgrid">${field("Wettbewerb", sel("f-dcomp", [["alle", "Alle Wettbewerbe"], ...cs.map((c) => [c, S.model.compName(c)])], S.ui.dcomp))}${field("Datum", `<input id="f-ddate" type="date" value="${day}" min="${days[0] || ""}" max="${days[days.length - 1] || ""}">`)}</div><label class="check"><input id="f-dgroup" type="checkbox" ${S.ui.dgroup ? "checked" : ""}>Nach Wettbewerb gruppieren (bei Sortierung nach Uhrzeit)</label><p class="hint">NFL-Spiele laufen wegen der US-Zeit nachts und stehen unter dem deutschen Datum.</p>`, { id: "dfilter" })}
  ${body}</div>`;
}
function viewTipps() {
  const u = S.ui; const L = num(u.tline, 2.5); const all = topRows(L); const sideO = u.tside === "Über"; const minP = clamp(num(u.tmin, 0), 0, 100) / 100;
  const days = gameDays(); const pr = pickResolved(days);
  const pp = (r) => (u.tsort === "edge" ? r.eP : u.tsort === "ou" ? (sideO ? r.pOver : 1 - r.pOver) : r.pTop);
  const kv = (r) => (u.tsort === "top" ? r.pTop : u.tsort === "edge" ? (r.edge === null ? -9 : r.edge) : u.tsort === "ou" ? pp(r) : r.exp);
  const sportOk = (r) => (u.tsp === "alle" || r.g.sp === u.tsp) && (u.tcomp === "alle" || r.g.comp === u.tcomp) && (!u.tclean || isClean(r));
  const cs = comps(all.filter((r) => gDay(r.g) >= S.today)); if (u.tcomp !== "alle" && !cs.includes(u.tcomp)) u.tcomp = "alle";
  const counts = {}; for (const r of all) { if (!sportOk(r) || gDay(r.g) < S.today) continue; const d = gDay(r.g); counts[d] = (counts[d] || 0) + 1; }
  const base = all.filter((r) => inPick(gDay(r.g), pr) && sportOk(r));
  const rows = base.filter((r) => (u.tsort !== "edge" || r.edge !== null) && (u.tsort === "exp" || pp(r) >= minP)).sort((a, b) => (u.tsort === "exp" && a.g.sp !== b.g.sp ? (a.g.sp === "fb" ? -1 : 1) : kv(b) - kv(a)));
  const shown = rows.slice(0, u.tn === "alle" ? rows.length : Number(u.tn));
  const colName = u.tsort === "top" ? "Wahrscheinlichkeit" : u.tsort === "edge" ? "Edge" : u.tsort === "ou" ? "Über/Unter" : "Erwartet";
  const valTxt = (r) => (u.tsort === "top" ? P(r.pTop, 0) : u.tsort === "edge" ? (r.edge === null ? "–" : SG(r.edge * 100, 1) + " %") : u.tsort === "ou" ? (sideO ? "Über " : "Unter ") + D(r.line, 1) + ": " + P(pp(r), 0) : D(r.exp, 2) + (r.g.sp === "nfl" ? " Pkt." : " Tore"));
  const extra = (r) => (u.tsort === "ou" ? valTxt(r) : u.tsort === "edge" || u.tsort === "exp" ? colName + ": " + valTxt(r) : undefined);
  const pick = sel("f-tpick", [["", "Spiel wählen …"], ...cs.map((c) => ({ group: S.model.compName(c), items: all.filter((r) => r.g.comp === c && gDay(r.g) >= S.today).map((r) => [r.g.id, S.model.fmtTs(r.g.ts) + " · " + gTitle(r.g)]) }))], "");
  const xn = X.teaser();
  const when = pr.all ? "alle anstehenden Tage" : (pr.day === S.today ? "heute" : LV.dayName(pr.day));
  return `${header("Top-Tipps", "Spiele durchgerechnet · " + when)}<div class="stack">
  <button type="button" class="callout xteaser" data-act="area" data-v="experte"><b>Tippexperte:</b> ${xn ? xn + " „solide“ Beine" + (pr.all ? "" : " " + when) + ", Schein-Assistent und Zeugnis" : "kein solides Bein " + when + " – ehrliche Antwort, Schein-Assistent und Zeugnis"} →</button>
  ${seg([["top", "Sicher"], ["edge", "Value"], ["ou", "Über/Unter"], ["exp", "Tore"]], u.tsort, "tsort")}
  ${datePicker({ days, counts, inputId: "f-pdate" })}
  ${seg([["alle", "Fußball + NFL"], ["fb", "Fußball"], ["nfl", "NFL"]], u.tsp, "tsp")}
  ${fold("Filter & Einzelspiel", `${seg([["20", "Top 20"], ["50", "Top 50"], ["alle", "Alle"]], u.tn, "tn")}${u.tsort === "ou" ? seg([["Über", "Über"], ["Unter", "Unter"]], u.tside, "tside") : ""}<div class="fgrid">${field("Wettbewerb", sel("f-tcomp", [["alle", "Alle Wettbewerbe"], ...cs.map((c) => [c, S.model.compName(c)])], u.tcomp))}${field(u.tsort === "exp" ? "Mind.-Wahrsch. (inaktiv)" : "Mind.-Wahrscheinlichkeit %", `<input id="f-tmin" inputmode="decimal" value="${esc(u.tmin)}">`)}${u.tsort === "ou" ? field("Torlinie Fußball", sel("f-tline", [["1.5", "1,5"], ["2.5", "2,5"], ["3.5", "3,5"]], u.tline)) : ""}</div><label class="check"><input id="f-tclean" type="checkbox" ${u.tclean ? "checked" : ""}>Spiele mit Datenhinweis ausblenden</label>${field("Einzelnes Spiel öffnen", pick)}`, { id: "tfilter" })}
  ${fold("Wahrscheinlichkeit ist nicht Value", `<div class="callout warn">Hohe Wahrscheinlichkeit ist nicht dasselbe wie Value. Ein Favorit mit 85 % und Quote 1,10 hat kaum Vorteil; Value gibt es nur, wenn Wahrscheinlichkeit × Quote über 1 liegt, und selbst dann kann das Modell falsch liegen. Die Ampel „Daten“ zeigt, wie belastbar die Teamwerte sind.</div>`)}
  <section class="sect"><h2>Rangliste (${shown.length} von ${rows.length})</h2><div class="hint">${u.tsort === "edge" ? "Edge = Modell-Wahrscheinlichkeit × Ø-Quote − 1, bester Ausgang je Spiel. Fußball-Quoten nur, wo vorhanden." + valueEvidence() : "Wahrscheinlichkeit des wahrscheinlichsten Ausgangs (Fußball: 1X2 nach 90 Minuten, NFL: Sieg)."}</div>
  ${shown.length ? `<div class="cards">${shown.map((r, i) => cardHtml(r, S.model.fmtTs(r.g.ts), i + 1, extra(r))).join("")}</div>` : `<div class="empty">Mit diesen Filtern bleibt kein Spiel übrig. Mindest-Wahrscheinlichkeit senken oder einen anderen Tag wählen.</div>`}</section>${rgHint()}</div>`;
}

/* ---------- Analyse ---------- */
function setCur(o) { S.cur = o; }
/** Quellen und beste Quote zu einem Spiel (Fußball 1X2 + OU/AH, NFL Preise). */
/** Alle Märkte mit Buchmacherpreis zu einem Spiel (Bestpreis, Anbieter, Ø), eingeklappt. Nur was eine Quelle wirklich liefert. */
function marketPricesHtml(g, m) {
  const mm = m && m.m; if (!mm) return ""; const ids = Object.keys(mm); if (!ids.length) return "";
  const nm = g.sp === "fb" ? { h: S.model.fbNm(g.h), a: S.model.fbNm(g.a) } : { h: S.model.NFL_NAMES[g.h] || g.h, a: S.model.NFL_NAMES[g.a] || g.a };
  const ord = { "1x2": 0, ml: 0, dc: 1, btts: 2, ou: 3, ah: 4, tt: 5, co: 6, yc: 7 }; const fam = (id) => id.split(":")[0];
  ids.sort((a, b) => (ord[fam(a)] - ord[fam(b)]) || a.localeCompare(b, "de", { numeric: true }));
  const rows = ids.map((id) => { const [o, b, src, n] = mm[id]; let lab; try { lab = EX.label(id, nm, g.sp); } catch (e) { lab = id; } return `<tr><td>${esc(lab)}${fam(id) === "yc" ? " <span class=\"tiny muted\">(Rot zählt doppelt)</span>" : ""}</td><td class="r"><b>${D(b, 2)}</b></td><td>${esc(src)}</td><td class="r">${n > 1 ? D(o, 2) : "–"}</td></tr>`; });
  return `<details class="fold"><summary>Buchmacherpreise aller Märkte (${ids.length})</summary><div class="fold-body"><div class="scroll-x"><table class="t"><thead><tr><th>Markt</th><th class="r">Beste Quote</th><th>Anbieter</th><th class="r">Ø</th></tr></thead><tbody>${rows.join("")}</tbody></table></div><p class="hint">Quellen: ${esc((m.books || [m.src]).join(", "))}. Öffentliche Quoten ohne Login, nicht zum Wetten gedacht – Preise beim Anbieter prüfen.</p></div></details>`;
}
function oddsSourcesHtml(g) {
  if (!g) return "";
  const k = g.ts + "|" + g.h + "|" + g.a; const m = g.oddsMeta || (S.oddsMeta && S.oddsMeta[k]);
  const srcName = (m && m.src) || (S.oddsSrc && S.oddsSrc[k]) || "";
  if (g.sp === "nfl") {
    if (!m) return "";
    const bits = [];
    if (m.ml) bits.push("Moneyline " + esc(g.h) + " " + D(m.ml.home, 2) + " / " + esc(g.a) + " " + D(m.ml.away, 2));
    if (m.spread) bits.push("Spread Heim " + SG(m.spread.line, 1) + ": " + D(m.spread.home, 2) + " / " + D(m.spread.away, 2));
    if (m.tot) bits.push("Total " + D(m.tot.line, 1) + ": Über " + D(m.tot.over, 2) + " / Unter " + D(m.tot.under, 2));
    return (bits.length ? `<p class="hint">Buchmacher (${esc((m.books || [m.src || "Bovada"]).join(", "))}): ${bits.join(" · ")}.</p>` : "") + marketPricesHtml(g, m);
  }
  if (!m && !srcName) return "";
  const names = ["Heim", "Remis", "Gast"]; let html = "";
  if (m && m.sources && m.sources.length) {
    html += `<div class="scroll-x"><table class="t"><thead><tr><th>Quelle</th>${names.map((n) => `<th class="r">${n}</th>`).join("")}</tr></thead><tbody>`;
    for (const s of m.sources) html += `<tr><td>${esc(s.src)}</td>${s.o.map((x) => `<td class="r">${D(x, 2)}</td>`).join("")}</tr>`;
    if (m.best && m.sources.length > 1) html += `<tr><td><b>Beste Quote</b></td>${m.best.map((x, i) => `<td class="r">${D(x, 2)}${m.bestSrc && m.bestSrc[i] && m.bestSrc[i].length ? `<div class="tiny muted">${esc(m.bestSrc[i].join(", "))}</div>` : ""}</td>`).join("")}</tr>`;
    html += `</tbody></table></div>`;
  }
  const extra = [];
  if (m && m.ou) extra.push("Über/Unter " + D(m.ou.line, 1) + ": " + D(m.ou.over, 2) + " / " + D(m.ou.under, 2) + " (" + (m.ou.src || "Bovada") + ")");
  if (m && m.ah) extra.push("Handicap Heim " + SG(m.ah.line, 1) + ": " + D(m.ah.home, 2) + " / " + D(m.ah.away, 2) + " (" + (m.ah.src || "Bovada") + ")");
  const multi = m && m.sources && m.sources.length > 1;
  return html + marketPricesHtml(g, m) + `<p class="hint">Quelle der Modellquote: ${esc(srcName) || "unbekannt"}.${multi ? " Die Modellquote ist der Median über die Quellen (Marge wie bisher proportional entfernt). „Beste Quote“ ist der höchste Dezimalpreis je Ausgang." : ""} ${extra.join(". ")}</p>`;
}
function detailFb(g, hk, ak, cmp, withOdds) {
  const m = S.model; const lam0 = m.fbLam(hk, ak, cmp); const fkey = T.keyFb(g, hk, ak); const fe = T.fbEffect(fkey); const lam = fe ? { ...lam0, lh: lam0.lh * fe.fh, la: lam0.la * fe.fa } : lam0; const gr0 = M.grid(lam.lh, lam.la, lam.rho); const o0 = M.outcome(gr0);
  const odds = g && g.odds && g.odds.length === 3 ? g.odds : null; const mk = odds ? M.devigProp(odds) : null; const o = T.cal("fb", o0, mk); const gr = M.rescaleGrid(gr0, o); const pO = (l) => M.overP(gr, l); const btts = M.bttsP(gr);
  const cup = g && m.CUP_COMPS.indexOf(g.comp) >= 0; const adv = o[0] + o[1] * (o[0] + o[2] > 0 ? o[0] / (o[0] + o[2]) : 0.5);
  let bi = 0; for (let i = 1; i < 3; i++) if (o[i] > o[bi]) bi = i; const names = ["Heimsieg", "Remis", "Auswärtssieg"];
  const edge = odds ? Math.max(...o.map((p, i) => p * odds[i] - 1)) : null;
  const warn = lam.warn; const mrows = [["Über 1,5 Tore", pO(1.5)], ["Über 2,5 Tore", pO(2.5)], ["Über 3,5 Tore", pO(3.5)], ["Beide treffen", btts]]; if (cup) mrows.push(["Weiterkommen (Näherung)", adv]);
  const hi = Math.max(...gr.slice(0, 6).map((r) => Math.max(...r.slice(0, 6))));
  let heat = `<div class="heat" style="grid-template-columns:repeat(7,1fr)"><div class="ax"></div>${[0, 1, 2, 3, 4, 5].map((y) => `<div class="ax">${y}</div>`).join("")}`;
  for (let x = 0; x < 6; x++) { heat += `<div class="ax">${x}</div>`; for (let y = 0; y < 6; y++) heat += `<div style="--v:${(gr[x][y] / hi).toFixed(3)}">${(gr[x][y] * 100).toFixed(0)}</div>`; } heat += "</div>";
  const ov = g && withOdds ? (odds ? odds.map((x) => D(x, 2)) : ["", "", ""]) : null;
  setCur({ sp: "fb", key: fkey, praw: o0, mk, comp: g ? g.comp : cmp, h: hk, a: ak, ts: g ? g.ts : "", p: o, names: ["Heim", "Remis", "Gast"], hn: m.fbNm(hk), an: m.fbNm(ak) });
  return `<section class="sect" id="s-top"><h2>${esc(m.fbNm(hk) + " – " + m.fbNm(ak))}</h2><div class="hint">${esc((g ? m.compName(g.comp) + (g.extra ? " · " + g.extra : "") + " · " + m.fmtTs(g.ts) + " MEZ" : "Beliebige Paarung (" + lam.kind + ")") + (g && g.comp === "DFB" ? " · Wahrscheinlichkeiten für 90 Minuten" : ""))}</div>
  ${probBar(o, names, true)}
  <div class="pills">${pill(ampVal(edge))}${pill(warn.length ? (warn.some((w) => w.indexOf("kein Team-Rating") >= 0) ? { t: "r", l: "Team ohne Rating" } : { t: "y", l: "Datenhinweis" }) : { t: "g", l: "Daten ok" })}</div>
  <div class="metrics"><div class="metric"><b>${P(o[bi], 0)}</b><span>Modell-Tipp</span><small>${esc(names[bi] === "Remis" ? "Remis" : "Sieg " + (bi === 0 ? m.fbNm(hk) : m.fbNm(ak)))}</small></div><div class="metric"><b>${D(lam.lh + lam.la, 2)}</b><span>Erwartete Tore</span><small>${D(lam.lh, 1)} : ${D(lam.la, 1)}</small></div><div class="metric"><b>${P(pO(2.5), 0)}</b><span>Über 2,5</span><small>fair ${odd(pO(2.5))}</small></div><div class="metric"><b>${P(btts, 0)}</b><span>Beide treffen</span><small>fair ${odd(btts)}</small></div></div>
  <button class="btn primary" data-act="savePred">Prognose speichern</button></section>
  ${X.gameBets(g)}
  ${fbCompare(g, hk, ak, { fkey, lam, gr0, gr, mk })}
  <section class="sect" id="s-mk"><h2>Märkte</h2><div class="scroll-x"><table class="t"><thead><tr><th>Markt</th><th class="r">Wahrsch.</th><th class="r">Faire Quote</th></tr></thead><tbody>${o.map((p, i) => `<tr><td>${names[i]}</td><td class="r">${P(p)}</td><td class="r">${odd(p)}</td></tr>`).join("")}${mrows.map((r) => `<tr><td>${r[0]}</td><td class="r">${P(r[1])}</td><td class="r">${odd(r[1])}</td></tr>`).join("")}</tbody></table></div>${mk ? `<p class="hint">Alle Märkte kommen aus einer Verteilung: Die Ergebnismatrix ist auf das gemischte 1X2 umgewichtet (Backtest: Über-2,5-Log-Loss 0,6871 → 0,6853).</p>` : ""}</section>
  ${mk ? `<section class="sect"><h2>Modell gegen Markt</h2><div class="scroll-x"><table class="t"><thead><tr><th></th><th class="r">Quote</th><th class="r">Markt</th><th class="r">Roh</th><th class="r">Mix</th><th class="r">Value</th></tr></thead><tbody>${[0, 1, 2].map((i) => { const v = o[i] * odds[i] - 1; return `<tr><td>${names[i]}</td><td class="r">${D(odds[i], 2)}</td><td class="r">${P(mk[i])}</td><td class="r">${P(o0[i])}</td><td class="r">${P(o[i])}</td><td class="r">${pill(ampVal(v))}</td></tr>`; }).join("")}</tbody></table></div>${oddsSourcesHtml(g)}<p class="hint">Markt = Modellquote (Median der Quellen, sonst die einzige Quelle), Marge proportional entfernt. Roh = reines Modell (Edge bis ${SG(Math.max(...o0.map((p, i) => p * odds[i] - 1)) * 100, 0)} %, ungeprüft). Mix = ${Math.round(TU.tune().fb.w * 100)} % Modell + ${Math.round((1 - TU.tune().fb.w) * 100)} % Markt${TU.tune().fb.platt ? ", danach Platt-Kalibrierung (Marktquoten sind leicht zu flach: Favoriten und Remis etwas unterschätzt)" : ""}; Gewicht und Kalibrierung lernt die Pipeline täglich neu. ${fbBlendTxt()} Value und Wahrscheinlichkeiten oben beruhen auf dem Mix.</p></section>` : (g && (g.oddsMeta || (S.oddsSrc && S.oddsSrc[g.ts + "|" + g.h + "|" + g.a])) ? `<section class="sect"><h2>Buchmacherquoten</h2>${oddsSourcesHtml(g)}</section>` : "")}
  ${T.heatFold(gr)}
  ${T.fbExtras({ key: fkey, hn: m.fbNm(hk), an: m.fbNm(ak), gr, lam })}
  ${ov ? fold("Eigene Quoten eintragen", `<div class="fgrid">${field("Heim", `<input id="o1" inputmode="decimal" value="${ov[0]}" placeholder="z. B. 2,10">`)}${field("Remis", `<input id="o2" inputmode="decimal" value="${ov[1]}" placeholder="3,40">`)}${field("Gast", `<input id="o3" inputmode="decimal" value="${ov[2]}" placeholder="3,60">`)}</div><div class="row"><button class="btn primary grow" data-act="saveOdds">Quoten speichern</button><button class="btn grow" data-act="clearOdds">Entfernen</button></div><p class="hint">Gespeichert auf dem Gerät. Quoten kommen automatisch aus football-data.co.uk, ESPN/DraftKings und Bovada (Pipeline). Eigene Werte hier überschreiben das jeweilige Spiel auf dem Gerät.</p>`, { id: "odds" }) : ""}
  ${fold("Modell und Hinweise", `<p>${esc(lam.info)}</p>${warn.length ? `<ul>${warn.map((w) => `<li>${esc(w)}</li>`).join("")}</ul>` : ""}`, { id: "info" })}`;
}


/** Teamvergleich Fußball (Anzeige): data/fb_team.json aus der Pipeline (football-data.co.uk, OpenLigaDB), Kontext aus den Auto-Faktoren. */
function fbCompare(g, hk, ak, { fkey, lam, gr0, gr, mk }) {
  const ft = S.fbTeam; const teams = FC.mergeTeams(ft, S.snap && S.snap.FB_T); const L = ft && ft.leagues ? ft.leagues : {};
  const a = (S.autoFx || {})[fkey] || null; const f = a && a.f ? a.f : {}; const th = teams[hk], ta = teams[ak];
  const mot = { h: th ? FC.tableSituation(th, L[th.lg]) : null, a: ta ? FC.tableSituation(ta, L[ta.lg]) : null };
  const cmp = FC.buildCompare(teams, hk, ak, { rest: g && a ? { h: f.rest_h, a: f.rest_a } : {}, mot });
  const exp = { raw: { h: lam.lh, a: lam.la }, model: mk ? FC.expGoals(gr) : null, market: mk ? FC.expGoals(M.rescaleGrid(gr0, mk)) : null };
  const wx = a && a.wx ? `${D(a.wx.t, 0)} °C, Wind ${D(a.wx.wind, 0)} km/h, Regen ${D(a.wx.rain, 1)} mm (Open-Meteo)` : null;
  const inj = a && a.inj ? { h: FC.injTxt(a.inj.h), a: FC.injTxt(a.inj.a) } : null;
  const nm = (k) => k.split("|").slice(1).join("|"); const h2h = ft && ft.h2h ? FC.h2hSummary(ft.h2h[hk + "#" + ak] || ft.h2h[ak + "#" + hk], nm(hk), nm(ak)) : null;
  const srcs = ft ? [...new Set([th, ta].filter((t) => t && t.lg && ft.src[t.lg]).map((t) => `${FC.LG_NAME[t.lg] || t.lg}: ${ft.src[t.lg]}`))].join("; ") : "";
  const meta = ft ? `Quellen: ${srcs || "keine Ligadaten"}. Stand ${S.model.fmtTs(ft.generatedAt)} MEZ. Ränge innerhalb der eigenen Liga (1 = beste), grün = Vorteil. Tabellensituation vereinfacht (Platz 4 und letzte 2–3 Plätze). Elo aus den Ligaspielen seit 2023/24. Nur Anzeige, das Modell nutzt diese Werte nicht (außer Form, Ruhetage, Motivation, Wetter und Ausfällen wie bisher).` : "Teamdaten der Pipeline fehlen (offline oder noch nie geladen): angezeigt wird nur die Modellstärke aus dem Snapshot.";
  const html = FC.compareHtml(cmp, { names: { h: S.model.fbNm(hk), a: S.model.fbNm(ak) }, exp, wx, inj, h2h, miss: FC.missing(th, ta, { inj, wx: !!wx, h2h: !!h2h }), meta });
  return `<section class="sect" id="s-cmp">${fold("Teamvergleich", html, { id: "fbcmp", open: true, tag: cmp.advH + " : " + cmp.advA + " Vorteile" })}</section>`;
}
const fbBlendTxt = () => { const b = S.auto && S.auto.learn && S.auto.learn.backtest && S.auto.learn.backtest.blend; return b ? `Backtest ${b.n.toLocaleString("de-DE")} Spiele: bestes Modellgewicht ${Math.round(b.wBest * 100)} % (95 %-Intervall ${Math.round(b.ci[0] * 100)}–${Math.round(b.ci[1] * 100)} %), Log-Loss Modell ${D(b.llModel, 3)} gegen Markt ${D(b.llMarket, 3)}.` : "Der Backtest (14.000 Spiele) zeigt: gegen Pinnacle-Eröffnungsquoten bringt das Modell keine zusätzliche Information."; };
/** Teamvergleich NFL (Anzeige): nflverse-Daten aus der Pipeline, Fallback Elo/Punkteschnitt aus dem Snapshot. r = Modellzeile des Spiels (oder null bei freier Paarung). */
function nflCompare(g, r) {
  const au = S.auto && S.auto.auto; const nt = au && au.nflTeam ? au.nflTeam : null; const teams = NC.mergeTeams(nt, S.model.NFL_PRESETS);
  const cmp = NC.buildCompare(teams, g.h, g.a, r ? { rest: { h: +g.rh, a: +g.ra } } : {});
  const af = r && au && au.nfl ? au.nfl[g.ts + "|" + g.h + "|" + g.a] : null; const qb = af && af.qb ? { h: af.qb.h, a: af.qb.a } : null;
  const short = (k) => { const t = S.snapInj && S.snapInj[k]; return t ? t.replace(/^QB: [^;]*;? ?/, "").replace(/Doubtful/g, "Zweifelhaft").replace(/Questionable/g, "Fraglich") : null; };
  const h2h = nt && nt.h2h ? NC.h2hSummary(nt.h2h[[g.h, g.a].sort().join("|")], g.h, g.a) : null;
  const exp = r ? NC.expectedPoints({ mg: r.mg, exp: r.exp, mgRaw: r.mgRaw, expRaw: r.expRaw, mk: g.mk, tot: g.tot }) : null;
  const meta = nt ? `Quelle: nflverse (Spielplan/Ergebnisse, Wochenstatistik, Play-by-Play), Saison ${nt.season}, ${nt.week} gespielte Wochen, Stand ${fmtDT(nt.generatedAt)} MEZ. Ränge unter 32 Teams (1 = beste); grün = Vorteil. ATS und Over/Under gegen die nflverse-Schlusslinien. Nur Anzeige, das Modell nutzt diese Werte nicht (außer Netto-EPA, Pace und Turnover wie bisher).` : "Teamdaten der Pipeline fehlen (offline oder noch nie geladen): angezeigt werden nur Elo und Punkteschnitt aus dem Snapshot.";
  return fold("Teamvergleich" , NC.compareHtml(cmp, { names: { h: nfN(g.h), a: nfN(g.a) }, exp, qb, inj: r ? { h: short(g.h), a: short(g.a) } : null, h2h, meta }), { id: "cmp", open: true, tag: cmp.advA + " : " + cmp.advH + " Vorteile" });
}
function detailNfl(r) {
  const m = S.model; const g = r.g; const pm = M.marginPmf(r.mg, TU.tune().nfl.sdM, true); const tp = M.totPmf(r.exp, TU.tune().nfl.sdT); const cv = g.mk !== null ? M.cover(pm, g.mk) : null; const ln = g.tot !== null ? g.tot : 45.2; const ov = M.overT(tp, ln); const pOver = ov[0] / Math.max(1e-9, ov[0] + ov[2]);
  const hn = nfN(g.h), an = nfN(g.a); const wx = S.model.NFL_WX_[g.ts + "|" + g.h]; const sLine = g.mk !== null ? g.mk : 0;
  const bars = pm.filter((o) => o.k >= -24 && o.k <= 24); const mx = Math.max(...bars.map((b) => b.p));
  setCur({ sp: "nfl", key: C.nflKey(g), praw: r.praw || r.o, mk: null, comp: "NFL", h: g.h, a: g.a, ts: g.ts, p: r.o, names: [g.h, g.a], hn, an });
  return `<section class="sect" id="s-top"><h2>${esc(an + " @ " + hn)}</h2><div class="hint">${esc("NFL · " + m.fmtTs(g.ts) + " MEZ" + (g.roof ? " · Dach: " + g.roof : "") + (g.div ? " · Divisionsspiel" : ""))}</div>
  ${probBar(r.o, [hn, an], true)}<div class="pills">${pill(ampVal(r.edge))}${pill(ampData(r))}</div>
  <div class="metrics"><div class="metric"><b>${SG(-r.mg, 1)}</b><span>Fairer Spread (${esc(g.h)})</span><small>${g.mk !== null ? "Markt " + SG(g.mk, 1) + " · reines Modell " + SG(-r.mgRaw, 1) : "kein Markt"}</small></div><div class="metric"><b>${D(r.exp, 1)}</b><span>Total (Modell+Markt)</span><small>${g.tot !== null ? "Markt " + D(g.tot, 1) + " · reines Modell " + D(r.expRaw, 1) + " · Über " + P(pOver, 0) : "kein Markt-Total"}</small></div>
  ${cv ? `<div class="metric"><b>${P(cv[0], 0)}</b><span>${esc(g.h)} deckt ${SG(g.mk, 1)}</span><small>Push ${P(cv[1], 0)} · ${esc(g.a)} deckt ${P(cv[2], 0)}</small></div>` : ""}<div class="metric"><b>${r.edge === null ? "–" : SG(r.edge * 100, 1) + " %"}</b><span>Beste Edge${r.edgeRaw ? " (gedeckelt)" : ""}</span><small>${esc(r.eLab || "keine Linie")}${r.edgeRaw ? " · gerechnet " + SG(r.edgeRaw * 100, 1) + " %" : ""}</small></div></div>
  <button class="btn primary" data-act="savePred">Prognose speichern</button></section>
  ${X.gameBets(g)}
  ${oddsSourcesHtml(g)}
  <section class="sect" id="s-bars"><h2>Margenverteilung</h2><div class="cols">${bars.map((b) => `<div class="col ${b.k + sLine > 0 ? "w" : b.k + sLine < 0 ? "l" : "p"}" style="height:${((b.p / mx) * 100).toFixed(1)}%" title="${b.k}"></div>`).join("")}</div><div class="axis"><span>${esc(an)} +24</span><span>0</span><span>${esc(hn)} +24</span></div>
  <div class="legend"><span><i class="c0" style="background:var(--accent)"></i>${esc(g.h)} deckt${g.mk !== null ? " " + SG(g.mk, 1) : ""}</span><span><i style="background:var(--teal)"></i>${esc(g.a)} deckt</span></div></section>
  ${nflCompare(g, r)}
  ${T.nflExtras(r)}
  ${fold("Wetter und Verletzungen", `<p>${wx ? esc("Wetter (Open-Meteo, Prognose zum Anstoß): Wind " + D(wx[0], 0) + " mph, " + D(wx[1], 0) + " °F, " + ["kein Niederschlag", "leichter Niederschlag", "starker Niederschlag"][wx[2]] + ". Einfluss auf den Total: " + SG(C.windAdj(wx), 1) + " Pkt. Nur Wind ist im Backtest belegt (über 8 mph rund 0,25 Pkt. je mph); Kälte und Niederschlag sind nicht eingerechnet.") : g.roof === "dome" || g.roof === "closed" ? "Dach geschlossen/Dome: kein Wettereinfluss." : "Keine Wetterprognose vorhanden (Dachstatus offen oder Stadt nicht eindeutig)."}</p><p>${esc("ESPN-Verletzungen (unvollständig, nicht im Modell) – " + g.h + ": " + (S.snapInj[g.h] || "keine Angabe") + " | " + g.a + ": " + (S.snapInj[g.a] || "keine Angabe"))}</p>`, { id: "wx", open: true })}
  ${fold("Modell und Hinweise", `<p>Elo-Ratings (live aus nflverse-Ergebnissen berechnet), Heimvorteil 1,9 Punkte, 25 Elo je Punkt, Standardabweichung 13,5 Punkte mit Key-Number-Korrektur. Ruhetage, Dach, Divisionsspiel, Wind, Temperatur, Regen, Netto-EPA und QB-Status fließen in Spread bzw. Total ein. Der Total kommt aus den Saisonschnitten beider Teams (zum Ligaschnitt geschrumpft).</p><p><b>Marktschrumpfung:</b> Ein Backtest über 2050 NFL-Spiele (2019–2026) zeigt, dass das Elo-Modell dem Marktspread nichts hinzufügt (Gewicht −0,02 ± 0,09) und der Total aus Teamdaten ebenfalls nicht (−0,09 ± 0,10). Deshalb zählt das Modell bei Spread nur zu 20 % und beim Total zu 10 %, der Rest ist die Marktlinie. Weicht das reine Modell um mehr als 3 Punkte (Spread) bzw. 4 Punkte (Total) ab, steht hier eine Warnung; Edges über 10 % werden auf 10 % gedeckelt. Ohne Marktlinie gilt das reine Modell.</p><ul>${r.warn.map((w) => `<li>${esc(w)}</li>`).join("")}</ul>`)}`;
}
function selRow(rows = topRows().filter((r) => r.g.ts.slice(0, 10) >= S.today)) { const gid = S.route.arg !== "" ? Number(S.route.arg) : null; return rows.find((x) => x.g.id === gid) || rows.find((x) => x.g.sp === "fb" && x.g.comp === "DFB") || rows[0]; }
function viewSpiel() {
  const rows = topRows().filter((r) => r.g.ts.slice(0, 10) >= S.today); const cs = comps(rows);
  let r = selRow(rows); if (!r) return `${header("Analyse", "")}<div class="stack">${subnav("analyse")}<div class="empty">Keine anstehenden Spiele im Spielplan.</div></div>`;
  const pick = sel("f-pick", cs.map((c) => ({ group: S.model.compName(c), items: rows.filter((x) => x.g.comp === c).map((x) => [x.g.id, S.model.fmtTs(x.g.ts) + " · " + gTitle(x.g)]) })), r.g.id);
  return `${header("Analyse", "Detailprognose")}<div class="stack">${subnav("analyse")}${field("Spiel wählen", pick)}<div class="row favrow">${favBtn(r.g.sp + ":" + r.g.h, r.g.sp === "fb" ? S.model.fbNm(r.g.h) : nfN(r.g.h))}${favBtn(r.g.sp + ":" + r.g.a, r.g.sp === "fb" ? S.model.fbNm(r.g.a) : nfN(r.g.a))}</div>${r.g.sp === "fb" ? detailFb(r.g, r.g.h, r.g.a, "auto", true) : detailNfl(r)}</div>`;
}
function fbTeamOpts() { const m = S.model; const byLg = {}; Object.keys(m.FB_TM).forEach((k) => { const t = m.FB_TM[k]; (byLg[t.lg] = byLg[t.lg] || []).push([k, t.n]); }); return Object.keys(byLg).sort().map((lg) => ({ group: (m.FB_LGM[lg] ? m.FB_LGM[lg].n : lg), items: byLg[lg].sort((a, b) => (a[1] < b[1] ? -1 : 1)) })); }
async function viewWerkzeuge() { return `${header("Analyse", "Werkzeuge: Faktoren, Fit, eSports, Lernschleife")}<div class="stack">${subnav("analyse")}${await T.views.werkzeuge()}</div>`; }
function patch(ids) {
  if (S.route.area !== "analyse") return; const html = S.route.sub === "spiel" ? viewSpiel() : S.route.sub === "fussball" ? viewFussball() : ""; if (!html) return;
  const t = document.createElement("template"); t.innerHTML = html; for (const id of ids) { const n = t.content.getElementById(id), o = document.getElementById(id); if (n && o) { o.replaceWith(n); animateBars(n); } }
}
function viewFussball() {
  const m = S.model; const u = S.ui; const first = S.model.GAMES.find((g) => g.sp === "fb" && g.ts.slice(0, 10) >= S.today); if (!u.fbH) { u.fbH = first ? first.h : Object.keys(m.FB_TM)[0]; u.fbA = first ? first.a : Object.keys(m.FB_TM)[1]; }
  if (!m.FB_TM[u.fbH] && !u.fbH.includes("|")) u.fbH = Object.keys(m.FB_TM)[0]; const opts = fbTeamOpts();
  const g = { sp: "fb", comp: u.fbCmp === "auto" ? "" : u.fbCmp, h: u.fbH, a: u.fbA, ts: "", odds: null, extra: "" };
  return `${header("Analyse", "Beliebige Paarung")}<div class="stack">${subnav("analyse")}<div class="panel"><div class="fgrid">${field("Heim", sel("f-fbh", opts, u.fbH))}${field("Gast", sel("f-fba", opts, u.fbA))}</div>${field("Wettbewerb (für ligenübergreifende Paarungen)", sel("f-fbc", [["auto", "Automatisch"], ["DFB", "DFB-Pokal"], ["EUR", "Europapokal"], ["NAT", "Nationaler Pokal"]], u.fbCmp))}</div>${detailFb(g, u.fbH, u.fbA, u.fbCmp === "auto" ? "auto" : u.fbCmp, false)}</div>`;
}
function viewNflFree() {
  const m = S.model; const u = S.ui; const P0 = m.NFL_PRESETS; if (!u.nflH) { const g = m.GAMES.find((x) => x.sp === "nfl"); u.nflH = g ? g.h : P0[0].t; u.nflA = g ? g.a : P0[1].t; }
  const th = P0.find((x) => x.t === u.nflH) || P0[0], ta = P0.find((x) => x.t === u.nflA) || P0[1]; const mm = (th.elo - ta.elo) / 25 + 1.9; const pm = M.marginPmf(mm, 13.5, true); let pw = 0, pl = 0; pm.forEach((x) => { if (x.k > 0) pw += x.p; else if (x.k < 0) pl += x.p; }); const p = pw / Math.max(1e-9, pw + pl);
  setCur({ sp: "nfl", comp: "NFL", h: th.t, a: ta.t, ts: "", p: [p, 1 - p], names: [th.t, ta.t], hn: nfN(th.t), an: nfN(ta.t) });
  const opts = P0.map((x) => [x.t, nfN(x.t)]).sort((a, b) => (a[1] < b[1] ? -1 : 1));
  return `${header("Analyse", "Beliebige NFL-Paarung")}<div class="stack">${subnav("analyse")}<div class="panel"><div class="fgrid">${field("Heim", sel("f-nh", opts, u.nflH))}${field("Gast", sel("f-na", opts, u.nflA))}</div></div>
  <section class="sect"><h2>${esc(nfN(ta.t) + " @ " + nfN(th.t))}</h2>${probBar([p, 1 - p], [nfN(th.t), nfN(ta.t)], true)}<div class="metrics"><div class="metric"><b>${SG(-mm, 1)}</b><span>Fairer Spread (${th.t})</span><small>Elo ${th.elo} gegen ${ta.elo}</small></div><div class="metric"><b>${D((th.pf + ta.pf + th.pa + ta.pa) / 2, 1)}</b><span>Erwarteter Total (Saisonschnitt)</span><small>ohne Wetter und Markt</small></div></div><button class="btn primary" data-act="savePred">Prognose speichern</button><p class="hint">Elo-Modell mit Heimvorteil 1,9 Punkten. Markt, Wetter und Ruhetage fließen nur in der Spielansicht ein.</p></section>${nflCompare({ h: th.t, a: ta.t, ts: "" }, null)}</div>`;
}
function viewTeams() {
  const m = S.model; const u = S.ui; let body;
  if (u.tmSp === "nfl") { const a = m.NFL_PRESETS.slice().sort((x, y) => y.elo - x.elo); const lo = Math.min(...a.map((x) => x.elo)), hi = Math.max(...a.map((x) => x.elo)); body = `<div class="hbars">${a.map((x) => `<div class="hbar"><span>${esc(nfN(x.t))}</span><div class="tr"><i style="width:${(8 + 92 * (x.elo - lo) / (hi - lo)).toFixed(1)}%"></i></div><span class="tnum">${x.elo}</span></div>`).join("")}</div><p class="hint">Elo nach allen bisherigen Ergebnissen (${esc(S.data.NFL_ELO_STAND || "nflverse")}); Spiele je Team: ${a.map((x) => x.n)[0]}.</p>`; }
  else {
    const lgs = S.data.FB_LGS.filter((l) => !l.g); if (!u.tmLg) u.tmLg = "BL1"; const lg = lgs.find((l) => l.k === u.tmLg) || lgs[0]; const ts = Object.values(m.FB_TM).filter((t) => t.lg === lg.k).map((t) => ({ ...t, s: Math.log(t.a / t.d) })).sort((x, y) => y.s - x.s); const lo = Math.min(...ts.map((t) => t.s)), hi = Math.max(...ts.map((t) => t.s));
    body = `${field("Liga", sel("f-tmlg", lgs.map((l) => [l.k, l.n]), lg.k))}<div class="hbars">${ts.map((t) => `<div class="hbar"><span>${esc(t.n)}</span><div class="tr"><i style="width:${(8 + 92 * (t.s - lo) / (hi - lo || 1)).toFixed(1)}%"></i></div><span class="tnum">${D(t.s, 2)}</span></div>`).join("")}</div><p class="hint">Gesamtstärke = ln(Angriff ÷ Abwehr) aus dem Dixon-Coles-Fit (Stand ${esc(S.snap.FB_STAND)}); ${lg.N} Spiele in ${esc(lg.n)}; Ligabasis ${D(lg.b, 2)} Tore, Heimvorteil ×${D(lg.h, 2)}.</p>`;
  }
  return `${header("Analyse", "Teamstärken")}<div class="stack">${subnav("analyse")}${seg([["fb", "Fußball"], ["nfl", "NFL"]], u.tmSp, "tmsp")}${body}</div>`;
}

/* ---------- Quoten ---------- */
function viewRechner() {
  return `${header("Quoten", "Rechner für Quoten, Marge und Value")}<div class="stack">${subnav("quoten")}
  ${fold("Quoten umrechnen", `<div class="fgrid">${field("Wert", `<input id="cv-v" inputmode="decimal" value="2,10">`)}${field("Format", sel("cv-t", [["dec", "Dezimal"], ["am", "Amerikanisch"], ["p", "Wahrscheinlichkeit %"]], "dec"))}</div><div id="cv-out"></div>`, { open: true, id: "conv" })}
  ${fold("Marge entfernen (1X2)", `<div class="fgrid">${field("Heim", `<input id="mg-1" inputmode="decimal" value="2,10">`)}${field("Remis", `<input id="mg-2" inputmode="decimal" value="3,40">`)}${field("Gast", `<input id="mg-3" inputmode="decimal" value="3,60">`)}</div><div id="mg-out"></div>`, { id: "marge" })}
  ${fold("Kombi-Rechner", `<p class="hint">Bis zu 5 Einzelwetten verknüpfen. Eigene Wahrscheinlichkeit ist optional.</p>${[1, 2, 3, 4, 5].map((i) => `<div class="fgrid">${field("Quote " + i, `<input id="cb-o${i}" inputmode="decimal" placeholder="${i < 3 ? "1,80" : ""}">`)}${field("Wahrsch. % (optional)", `<input id="cb-p${i}" inputmode="decimal">`)}</div>`).join("")}<div class="fgrid">${field("Marge je Wette %", `<input id="cb-m" inputmode="decimal" value="5">`)}${field("Einsatz €", `<input id="cb-s" inputmode="decimal" value="10">`)}</div><div id="cb-out"></div>`, { id: "kombi" })}
  ${fold("Value und Kelly", `<div class="fgrid">${field("Modell-Wahrsch. %", `<input id="kl-p" inputmode="decimal" value="55">`)}${field("Quote", `<input id="kl-o" inputmode="decimal" value="1,95">`)}${field("Bankroll", `<input id="kl-b" inputmode="decimal" value="1000">`)}${field("Kelly-Anteil %", `<input id="kl-f" inputmode="decimal" value="25">`)}${field("Limit je Wette % Bankroll", `<input id="kl-c" inputmode="decimal" value="3">`)}</div><div id="kl-out"></div><p class="hint">Teil-Kelly und Limit schützen vor Überschätzung der eigenen Wahrscheinlichkeit. Das ist keine Anlage- oder Wettberatung.</p>`, { id: "kelly" })}${rgHint()}</div>`;
}
function calcUpdate() {
  const g = (id) => num(($("#" + id) || { value: "" }).value, NaN);
  if ($("#cv-out")) { const t = $("#cv-t").value, v = g("cv-v"); let dec = NaN; if (t === "dec") dec = v; else if (t === "am") dec = M.decOfAm(v); else if (t === "p") dec = 100 / v; $("#cv-out").innerHTML = isFinite(dec) && dec > 1 ? `<table class="t"><tbody><tr><td>Dezimal</td><td class="r">${D(dec, 3)}</td></tr><tr><td>Amerikanisch</td><td class="r">${M.amOfDec(dec)}</td></tr><tr><td>Implizite Wahrscheinlichkeit</td><td class="r">${P(1 / dec, 2)}</td></tr><tr><td>Gewinn je 1 € Einsatz</td><td class="r">${D(dec - 1, 2)} €</td></tr></tbody></table>` : `<p class="hint">Bitte einen gültigen Wert eingeben (Dezimalquote &gt; 1).</p>`; }
  if ($("#mg-out")) { const o = [g("mg-1"), g("mg-2"), g("mg-3")]; if (o.every((x) => isFinite(x) && x > 1)) { const sum = o.reduce((a, x) => a + 1 / x, 0); const a = M.devigProp(o), b = M.devigPower(o), c = M.devigShin(o); $("#mg-out").innerHTML = `<div class="metrics"><div class="metric"><b>${D((sum - 1) * 100, 2)} %</b><span>Marge (Overround)</span></div><div class="metric"><b>${D(100 / sum, 1)} %</b><span>Auszahlungsquote</span></div></div><table class="t"><thead><tr><th>Methode</th><th class="r">Heim</th><th class="r">Remis</th><th class="r">Gast</th></tr></thead><tbody>${[["Proportional", a], ["Potenz", b], ["Shin", c]].map(([n, p]) => `<tr><td>${n}</td>${p.map((x) => `<td class="r">${P(x)}</td>`).join("")}</tr>`).join("")}</tbody></table>`; } else $("#mg-out").innerHTML = `<p class="hint">Bitte drei Quoten über 1 eingeben.</p>`; }
  if ($("#cb-out")) { const legs = [1, 2, 3, 4, 5].map((i) => ({ o: g("cb-o" + i), p: g("cb-p" + i) / 100 })).filter((l) => isFinite(l.o)); const mg = g("cb-m") / 100, st = g("cb-s"); const r = C.comboCalc(legs, isFinite(mg) && mg >= 0 ? mg : 0.05, isFinite(st) && st > 0 ? st : 10);
    $("#cb-out").innerHTML = !r ? `<p class="hint">Mindestens eine Quote über 1,00 eintragen.</p>` : `<div class="metrics"><div class="metric"><b>${D(r.odds, 2)}</b><span>Kombi-Quote</span><small>${r.n} Wetten</small></div><div class="metric"><b>${P(r.pImpl, 1)}</b><span>Impliziert</span><small>Gewinn bei Treffer ${D(r.win, 2)} €</small></div><div class="metric"><b>≈ ${D(r.margin * 100, 0)} %</b><span>Gesamtmarge</span><small>je Wette ${D(r.marginSingle * 100, 0)} %</small></div>${r.pOwn === null ? "" : `<div class="metric"><b>${SG(r.ev * 100, 1)} %</b><span>Erwartung je Euro</span><small>eigene Wahrsch. ${P(r.pOwn, 1)}</small></div>`}</div>
    <div class="callout ${r.warnMargin || r.warnN ? "warn" : ""}">Die Marge multipliziert sich: ${r.n} Wetten mit je ${D(r.marginSingle * 100, 0)} % Marge kosten zusammen etwa ${D(r.margin * 100, 0)} %.${r.warnN ? " Ab 4 Beinen gewinnt die Kombi nur noch selten." : ""}</div>
    <p class="hint">Korrelation: Wetten aus demselben Spiel oder verwandte Märkte (z. B. Sieg + Über 2,5) sind nicht unabhängig – das Produkt der Wahrscheinlichkeiten stimmt dann nicht, und viele Anbieter lehnen solche Kombis ab oder kürzen die Quote.</p>`; }
  if ($("#kl-out")) { const p = g("kl-p") / 100, o = g("kl-o"), bk = g("kl-b"), fr = g("kl-f") / 100, cap = g("kl-c") / 100; if (p > 0 && p < 1 && o > 1 && bk > 0) { const edge = p * o - 1, f = edge / (o - 1); const st = f > 0 ? Math.min(cap, f * (isFinite(fr) ? fr : 0.25)) * bk : 0; $("#kl-out").innerHTML = `<div class="metrics"><div class="metric"><b>${SG(edge * 100, 1)} %</b><span>Edge (Erwartungswert je Euro)</span></div><div class="metric"><b>${D(f * 100, 1)} %</b><span>Voll-Kelly-Anteil</span><small>${f <= 0 ? "kein Value: nicht setzen" : ""}</small></div><div class="metric"><b>${D(st, 2)} €</b><span>Empfohlener Einsatz</span><small>${D(bk > 0 ? (st / bk) * 100 : 0, 2)} % der Bankroll</small></div><div class="metric"><b>${D(1 / p, 2)}</b><span>Faire Quote</span><small>Break-even ab ${P(1 / o, 1)}</small></div></div>`; } else $("#kl-out").innerHTML = `<p class="hint">Wahrscheinlichkeit zwischen 0 und 100 %, Quote über 1, Bankroll über 0 eingeben.</p>`; }
}
async function viewTracker() {
  const bets = (await S.store.bets.all()).sort((a, b) => b.id - a.id); const st = bets.filter((b) => b.result === "won" || b.result === "lost"); const staked = st.reduce((s, b) => s + b.stake, 0); const profit = st.reduce((s, b) => s + (b.result === "won" ? b.stake * (b.odds - 1) : -b.stake), 0); const won = st.filter((b) => b.result === "won").length;
  return `${header("Quoten", "Wett-Tracker: Paper-Trading automatisch, eigene Wetten manuell")}<div class="stack">${subnav("quoten")}
  ${T.paperHtml(await S.store.preds.all())}<section class="sect"><h2>Eigene Wetten (manuell)</h2></section><div class="metrics"><div class="metric"><b>${bets.length}</b><span>Wetten</span><small>${bets.length - st.length} offen</small></div><div class="metric"><b class="${profit < 0 ? "" : ""}">${st.length ? SG(profit, 2) + " €" : "–"}</b><span>Gewinn / Verlust</span><small>${st.length ? "Einsatz " + D(staked, 2) + " €" : ""}</small></div><div class="metric"><b>${staked > 0 ? SG((profit / staked) * 100, 1) + " %" : "–"}</b><span>ROI</span></div><div class="metric"><b>${st.length ? P(won / st.length, 0) : "–"}</b><span>Trefferquote</span><small>${won} von ${st.length}</small></div></div>
  ${fold("Wette erfassen", `${field("Beschreibung", `<input id="b-d" placeholder="z. B. Leverkusen gewinnt">`)}<div class="fgrid">${field("Einsatz €", `<input id="b-s" inputmode="decimal" value="10">`)}${field("Quote", `<input id="b-o" inputmode="decimal" placeholder="1,95">`)}</div><button class="btn primary" data-act="addBet">Wette speichern</button>`, { open: bets.length === 0, id: "betform" })}
  <section class="sect"><h2>Verlauf</h2>${bets.length ? `<div class="list">${bets.map((b) => `<div class="item"><div><div><b>${esc(b.desc || "Wette")}</b></div><div class="small muted tnum">${D(b.stake, 2)} € @ ${D(b.odds, 2)} · ${esc(fmtDT(b.ts))}</div></div><div class="row" style="justify-content:flex-end">${b.result === "open" ? `<button class="btn sm" data-act="betRes" data-id="${b.id}" data-v="won">Gewonnen</button><button class="btn sm" data-act="betRes" data-id="${b.id}" data-v="lost">Verloren</button>` : `<span class="pill ${b.result === "won" ? "g" : b.result === "lost" ? "r" : "n"}">${b.result === "won" ? "+" + D(b.stake * (b.odds - 1), 2) + " €" : b.result === "lost" ? "−" + D(b.stake, 2) + " €" : "storniert"}</span><button class="btn sm quiet" data-act="betRes" data-id="${b.id}" data-v="open">Öffnen</button>`}<button class="btn sm danger" data-act="betDel" data-id="${b.id}" aria-label="Löschen">✕</button></div></div>`).join("")}</div>` : `<div class="empty">Noch keine Wette erfasst.</div>`}</section>${rgHint()}</div>`;
}
async function viewLog() {
  const ps = (await S.store.preds.all()).sort((a, b) => ((b.ts || "") < (a.ts || "") ? -1 : (b.ts || "") > (a.ts || "") ? 1 : b.id - a.id)); const done = ps.filter((p) => p.result); const brier = done.reduce((s, p) => s + p.p.reduce((q, x, i) => q + (x - (p.out === i ? 1 : 0)) ** 2, 0), 0) / Math.max(1, done.length); const hit = done.filter((p) => p.p.indexOf(Math.max(...p.p)) === p.out).length;
  const nAuto = ps.filter((p) => p.logged || p.fromServer).length; const lim = S.ui.logN || 40; const shown = ps.slice(0, lim);
  return `${header("Quoten", "Prognose-Log (automatisch, auf diesem Gerät)")}<div class="stack">${subnav("quoten")}
  <div class="callout autoinfo">Jede angezeigte Prognose wird vor Anstoß <b>automatisch</b> protokolliert (hier und 3-stündlich in der Pipeline), nach Anstoß eingefroren und mit dem Ergebnis abgeglichen. Du musst nichts speichern oder eintragen; „Prognose speichern“ und das Eintragen von Ergebnissen bleiben als Überschreibung möglich.</div>
  ${ps.length ? `<div class="metrics"><div class="metric"><b>${ps.length}</b><span>Prognosen</span><small>${nAuto} automatisch · ${done.length} mit Ergebnis</small></div>${done.length ? `<div class="metric"><b>${D(brier, 3)}</b><span>Brier-Score</span><small>0 = perfekt; Zufall 3-Weg ≈ 0,667</small></div><div class="metric"><b>${P(hit / done.length, 0)}</b><span>Trefferquote</span><small>${hit} von ${done.length}</small></div>` : ""}</div>` : ""}
  ${ps.length ? `<div class="list">${shown.map((p) => `<div class="item" style="align-items:flex-start"><div class="grow"><div><b>${esc(p.hn + (p.sp === "nfl" ? " (Heim) gegen " : " – ") + p.an)}</b></div><div class="small muted">${esc((p.comp || "") + (p.ts ? " · " + S.model.fmtTs(p.ts) : "") + " · " + (p.logged || p.fromServer ? "automatisch protokolliert " + fmtDT(p.upd || p.saved) : "gespeichert " + fmtDT(p.saved)))}${p.bet ? ' <span class="src a">Paper-Wette</span>' : ""}</div><div class="small tnum">${p.p.map((x, i) => esc((p.names || ["Heim", "Remis", "Gast"])[i]) + " " + P(x, 0)).join(" · ")}</div>${p.result ? `<div class="small">Ergebnis ${esc(p.result)}${p.auto ? ' <span class="pill n">automatisch</span>' : ""} ${p.p.indexOf(Math.max(...p.p)) === p.out ? '<span class="pill g">Treffer</span>' : '<span class="pill r">kein Treffer</span>'}</div>` : `<div class="row" style="margin-top:6px"><div style="width:96px"><input class="logres" data-id="${p.id}" placeholder="2:1" inputmode="text" style="width:100%;padding:8px;border-radius:10px;border:1px solid var(--line2);background:var(--surface);color:var(--text);font-size:16px"></div><button class="btn sm" data-act="logRes" data-id="${p.id}">Ergebnis überschreiben</button></div>`}</div><button class="btn sm danger" data-act="logDel" data-id="${p.id}" aria-label="Löschen">✕</button></div>`).join("")}</div>${ps.length > lim ? `<button class="btn" data-act="logMore">Weitere ${Math.min(60, ps.length - lim)} anzeigen (${ps.length - lim} übrig)</button>` : ""}<button class="btn danger" data-act="logClear">Alle Prognosen löschen</button>` : `<div class="empty">Noch keine Prognose protokolliert. Sie entstehen automatisch, sobald Spiele mit Prognose anstehen.</div>`}</div>`;
}

/* ---------- Mehr ---------- */
function viewAnleitung() {
  return `${header("Mehr", "Anleitung")}<div class="stack">${subnav("mehr")}
  <section class="sect"><h2>So gehst du vor</h2><ol class="steps"><li><b>Heute ansehen</b><p>Jedes Spiel des Tages als Karte: Uhrzeit, Teams, Wahrscheinlichkeitsleiste, Tipp und Ampeln. ‹ Vortag und Folgetag › blättern durch die Spieltage.</p></li><li><b>Top-Tipps filtern</b><p>Alle anstehenden Spiele nach sicherstem Tipp, Value, Über/Unter oder erwarteten Toren sortieren.</p></li><li><b>Tippexperte fragen</b><p>Tab „Experte“: „Sicher“ zeigt je Spiel das stärkste Bein mit Chance, Spanne, Fair-Quote, Mindestquote, Begründung und Einstufung (solide / riskant / Finger weg). „Schein“ baut Kombi-Vorschläge und bewertet deinen eigenen Schein samt Bet-Builder (Beine mit Linie und Quote eintragen). „Zeugnis“ zeigt, wie gut die Tipps wirklich treffen. „Value“ bleibt leer, solange kein Value belegt ist.</p></li><li><b>Details öffnen</b><p>„Details“ zeigt Zusatzzahlen, „Vollanalyse“ lädt das Spiel unter Analyse mit allen Märkten.</p></li><li><b>Nichts eintragen</b><p>Faktoren (Form, Ruhetage, Reise, Tabelle, H2H, Wetter, Ausfälle, QB-Status), Quoten, Ergebnisse und das Prognose-Log füllen sich automatisch. Abzulesen unter Mehr › Daten & Live › Automatik.</p></li><li><b>Optional überschreiben</b><p>Im Spieldetail unter „Einflussfaktoren“ lässt sich jeder Auto-Wert ersetzen; „Auto“ und „manuell“ stehen je Wert dabei. Ergebnisse lassen sich im Prognose-Log überschreiben.</p></li></ol></section>
  <section class="sect"><h2>Ampelfarben</h2><div class="row">${pill({ t: "g", l: "Value 3–15 %" })}${pill({ t: "y", l: "knapp oder über 15 %" })}${pill({ t: "r", l: "kein Value" })}${pill({ t: "n", l: "keine Quote" })}</div><p>Value = Modell-Wahrscheinlichkeit × Quote − 1. Unter 3 % ist der Vorteil kaum von Rauschen zu trennen, über 15 % ist es meist ein Modellfehler: Quote und Teamnews prüfen.</p><div class="row">${pill({ t: "g", l: "Daten ok" })}${pill({ t: "y", l: "dünne Daten / ligenübergreifend / QB-Meldung" })}${pill({ t: "r", l: "Team ohne Rating" })}</div><p>Datenlage bei Fußball: Ratings und Spielzahl der Teams; bei NFL: Hinweis, wenn für das Spiel keine Auto-Daten (QB-Status) vorliegen.</p></section>
  ${fold("Auf dem iPhone installieren", `<ol class="steps"><li><b>In Safari öffnen</b><p>Die Adresse der App in Safari öffnen (nicht in einem In-App-Browser).</p></li><li><b>Teilen</b><p>Auf das Teilen-Symbol tippen und „Zum Home-Bildschirm“ wählen.</p></li><li><b>Starten</b><p>Die App öffnet danach im Vollbild, funktioniert offline mit dem letzten Stand und speichert Prognosen auf dem Gerät.</p></li></ol>`, { id: "inst" })}
  ${fold("Werkzeuge (Analyse › Werkzeuge)", `<ol class="steps"><li><b>Faktoren</b><p>Im Spieldetail unter „Einflussfaktoren“ stehen die Auto-Werte; ein eigener Wert überschreibt sie, die Prognose oben ändert sich sofort. Gewichte unter Werkzeuge › Gewichte (gelernte Gewichte sind dort markiert).</p></li><li><b>Eigener Fit</b><p>Ergebnisse einfügen oder Bundesliga/Premier League aus dem Snapshot laden, Teamstärken ansehen, Backtest starten.</p></li><li><b>eSports</b><p>Battle: echte Ergebnisse kommen automatisch (ESportsBattle). Valkyrie und Valhalla Cup: Liste einfügen, weil es keine freie Schnittstelle gibt.</p></li><li><b>Lernen</b><p>Läuft von selbst: Prognosen werden protokolliert, Ergebnisse (auch Verlängerung/Elfmeterschießen) abgeglichen, Kalibrierung und Faktorgewichte nachgelernt. Backtest, Closing-Line-Value und Sicherung stehen dort ebenfalls.</p></li></ol>`)}
  ${fold("Wichtig", `<div class="callout">Alle Zahlen sind Modellschätzungen mit Unsicherheit, keine Gewinn-Garantie. Keine Anlage- oder Wettberatung.</div>`)}</div>`;
}
function srcRows() {
  const st = (id) => (S.liveStatus || []).filter((s) => (id === "espn_" ? s.id.indexOf("espn_") === 0 && !/^espn_(nfl|inj)/.test(s.id) : id === "espn_nfl" ? /^espn_(nfl|inj)/.test(s.id) : s.id === id || s.id.indexOf(id) === 0)); const sum = (id) => { const l = st(id); if (!l.length) return `<span class="muted">noch nicht abgerufen</span>`; const ok = l.filter((x) => x.ok).length; return `<span class="pill ${ok === l.length ? "g" : ok ? "y" : "r"}">${ok}/${l.length} ok</span>`; };
  return [["OpenLigaDB (DFB-Pokal, Bundesliga 1–3)", "ja", "Spielplan live", sum("oldb")], ["ESPN Scoreboard Fußball (16 Ligen, Pokale, Europa)", "ja (inoffiziell)", "Spielplan live", sum("espn_") ], ["nflverse games.csv (raw.githubusercontent.com)", "ja", "NFL-Plan, Linien, Ergebnisse, Elo live", sum("nflverse")], ["ESPN NFL Scoreboard und Verletzungen", "ja (inoffiziell)", "Ergebnisse, Venue, Verletzungen live", sum("espn_nfl")], ["Open-Meteo Wetter und Geocoding", "ja", "NFL-Wetter live", sum("openmeteo")], ["football-data.co.uk (Ergebnisse, Quoten)", "nein, keine CORS-Header", "Snapshot-Workflow oder CSV-Import", `<span class="pill n">nur Workflow</span>`], ["Bovada (öffentliche Coupon-JSON, Fußball 1X2/Total/Handicap, NFL Moneyline/Spread/Total)", "nein", "nur Pipeline, ohne Login", `<span class="pill n">nur Workflow</span>`]];
}
function viewDaten() {
  const lv = S.activeLive; const u = S.settings; const stor = S.store;
  return `${header("Mehr", "Daten, Live-Abruf und Einstellungen")}<div class="stack">${subnav("mehr")}
  <div class="panel"><div class="metrics"><div class="metric"><b>${esc(S.snap.STAND_T.slice(0, 10))}</b><span>Snapshot</span><small>${esc(S.snap.STAND_T)} · ${esc(S.snapSrc)}</small></div><div class="metric"><b>${lv ? fmtDT(lv.fetchedAt).slice(-5) : "–"}</b><span>Live-Abruf</span><small>${lv ? fmtDT(lv.fetchedAt) : "noch keiner in dieser Version"}</small></div></div>
  <button class="btn primary" data-act="refresh" ${S.busy ? "disabled" : ""}>${S.busy ? "Läuft …" : "Jetzt live aktualisieren"}</button>${S.online ? "" : `<div class="offline-banner">Du bist offline: die App zeigt den zuletzt gespeicherten Stand.</div>`}</div>
  ${T.autoStatusHtml()}
  <section class="sect"><h2>Quellen</h2><div class="scroll-x"><table class="t"><thead><tr><th>Quelle</th><th class="r">Status</th></tr></thead><tbody>${srcRows().map((r) => `<tr><td><b>${esc(r[0])}</b><div class="small muted">${esc(r[2])} · CORS: ${esc(r[1])}</div></td><td class="r nw">${r[3]}</td></tr>`).join("")}</tbody></table></div>
  <p class="hint">Fußball-Ratings (Dixon-Coles) und die Quoten stammen aus dem Snapshot, weil football-data.co.uk im Browser nicht abrufbar ist. Spielplan, NFL-Daten, Elo, Verletzungen und Wetter holt die App selbst.</p></section>
  ${(lv && lv.status && lv.status.some((s) => !s.ok)) ? fold("Fehlgeschlagene Abrufe", `<ul>${lv.status.filter((s) => !s.ok).map((s) => `<li>${esc(s.name)}: ${esc(s.note)}</li>`).join("")}</ul>`, { tag: lv.status.filter((s) => !s.ok).length + "" }) : ""}
  ${fold("Quoten aus football-data.co.uk importieren", `<p>fixtures.csv von football-data.co.uk in Safari laden (Dateien-App), hier auswählen. Die Durchschnittsquoten werden den Spielen zugeordnet und auf dem Gerät gespeichert.</p><input id="csvfile" type="file" accept=".csv,text/csv" class="btn" style="width:100%"><div id="csvres" class="hint">${esc(S.ui.csvMsg || "")}</div>`, { id: "csv" })}
  ${fold("Neuen Snapshot laden", `<p>Die Datei <code>snapshot.json</code> aus dem Daten-Workflow (Ratings, Quoten, Ergebnisse) hier auswählen. Die App nimmt sie, wenn sie neuer ist als der gebündelte Stand.</p><input id="snapfile" type="file" accept=".json,application/json" class="btn" style="width:100%"><div id="snapres" class="hint">${esc(S.ui.snapMsg || "")}</div>`, { id: "snap" })}
  ${fold("Darstellung", `${seg([["auto", "Automatisch"], ["light", "Hell"], ["dark", "Dunkel"]], u.theme || "auto", "theme")}`, { id: "theme", tag: { auto: "Automatisch", light: "Hell", dark: "Dunkel" }[u.theme || "auto"] })}
  ${fold("Daten sichern und löschen", `<p>Prognosen, Wetten und eigene Quoten liegen nur auf diesem Gerät (${esc(stor.backend)}${stor.persisted ? ", dauerhaft" : ""}).</p><div class="row"><button class="btn grow" data-act="export">Sicherung exportieren</button><label class="btn grow" style="display:block">Sicherung importieren<input id="impfile" type="file" accept=".json,application/json" hidden></label></div><button class="btn danger" data-act="wipe">Alle lokalen Daten löschen</button>`, { id: "backup" })}
  <p class="hint">Version ${APP_VERSION} · ${S.swUpdate ? "Neue Version verfügbar – oben „Jetzt neu laden“." : "aktuell"}</p></div>`;
}
function viewMethodik() {
  return `${header("Mehr", "Methodik")}<div class="stack">${subnav("mehr")}
  ${fold("Fußball: Dixon-Coles", `<p>Torerwartungen je Team (Angriff, Abwehr) aus gewichteten Ergebnissen mit Zeitzerfall und Schrumpfung, plus Ligabasis, Heimvorteil und Korrelationsterm ρ für niedrige Ergebnisse. Aus der Torverteilung folgen 1X2, Über/Unter, Beide treffen und Ergebnisraster. Ligenübergreifende Spiele (Pokal, Europa) nutzen aus Pokalspielen geschätzte Ligenstärken und sind unsicherer.</p>`, { open: true })}
  ${fold("NFL: Elo und Marktlinie", `<p>Elo-Ratings (K 20, Heimvorteil 1,9 Punkte, 25 Elo je Punkt, Regression zur Mitte 1/3 beim Saisonwechsel, Margen-Multiplikator) werden live aus nflverse-Ergebnissen fortgeschrieben. Die Margenverteilung (Standardabweichung 13,5, Key Numbers) liefert Siegwahrscheinlichkeit, Cover und Über/Unter gegen die Marktlinie. Wetter (Wind, Kälte, Regen) und Dach, Ruhetage und Divisionsspiele verschieben Spread und Total.</p>`)}
  ${fold("Automatik: Faktoren, Quoten, Lernen", `<p>Eine Pipeline (GitHub Actions, alle 3 Stunden und vor typischen Anstoßzeiten) lädt Spielplan, Ergebnisse, Quoten, Wetter, Ausfälle und Statistiken aus freien Quellen, passt den Dixon-Coles-Fit (Maximum Likelihood, Zeitzerfall, Shrinkage) über alle Ligen neu an und leitet daraus die Faktoren je Spiel ab (Form gegen Erwartung, Ruhetage, Reisedistanz, Tabellen-Motivation, H2H, Wetter am Stadion, Ausfälle in der Premier League, NFL: QB-Status, EPA, Tempo, Turnover). Die App holt diese Daten beim Öffnen. Eigene Eingaben überschreiben nur das jeweilige Feld.</p><p>Jede Prognose wird vor Anstoß protokolliert und danach eingefroren; Ergebnisse (auch Verlängerung/Elfmeterschießen, dann zählt 1X2 als Remis nach 90 Minuten) gleichen sie automatisch ab. Daraus lernt die App Schärfe, Marktanteil und Faktorgewichte (Poisson-Maximum-Likelihood mit Ridge-Prior, Hold-out-Prüfung, erst ab genug Spielen). Paper-Wetten mit 3–15 % Edge und 10 € Einsatz zeigen den ROI ohne Eingabe; der Backtest aus football-data-Quoten misst ROI und Closing-Line-Value.</p>`)}
  ${fold("Value, Ampeln und Grenzen", `<p>Value = Modell-Wahrscheinlichkeit × Durchschnittsquote − 1 (bester Ausgang). Das Modell kennt keine Startaufstellungen und keine Rotation; Ausfälle gibt es nur für die Premier League. Hohe Werte über 15 % sind meist Modellfehler. Quoten kommen aus football-data.co.uk, ESPN/DraftKings und Bovada; liegen mehrere Quellen vor, nutzt das Modell den Median, die App zeigt zusätzlich die beste Quote. Der Backtest zeigt, dass das reine Modell Pinnacle-Preise nicht schlägt.</p>`)}
  ${fold("Nicht enthalten", `<p>Keine Quelle gefunden für: Startaufstellungen und Ausfälle außerhalb der Premier League, Schiedsrichter, Aufstellungsqualität, Beide-treffen-Quoten und Spieler-Props, Valkyrie und Valhalla Cup (TipManager sperrt Abrufe). The Odds API, football-data.org und API-Football hätten breitere Märkte, bräuchten aber einen (kostenlosen) API-Key – hier nicht hinterlegt. Zeitzonen liegen vor, haben aber kein belegtes Gewicht und fließen nicht ins Modell ein. Eigene Fits (Analyse › Werkzeuge › Eigener Fit) laufen weiterhin daneben; die Pipeline-Ratings stammen aus demselben Verfahren, automatisch über alle Ligen.</p>`)}</div>`;
}

/* ============================ Live, Import, Export ============================ */
async function liveRefresh(manual) {
  if (S.busy) return; if (!navigator.onLine) { S.online = false; if (manual) toast("Offline: Stand bleibt unverändert"); render(); return; }
  S.busy = true; render();
  try {
    const r = await LV.liveUpdate({ fetchFn: (u, o) => fetch(u, o), snapshot: S.snap, now: new Date(), overrides: S.ov, model: M, progress: (st) => { S.liveStatus = st; } });
    S.liveStatus = r.status; const prev = S.live && Date.parse(S.live.fetchedAt) >= Date.parse(S.snap.generatedAt) ? S.live : null;
    if (r.fix || r.nfl) { S.live = { fetchedAt: r.fetchedAt, status: r.status, fix: r.fix || (prev && prev.fix) || null, nfl: r.nfl || (prev && prev.nfl) || null, liveComps: r.liveComps || [], unmapped: r.unmapped || [] }; await S.store.set("live", S.live); rebuild(); const bad = r.status.filter((x) => !x.ok).length; toast(bad ? "Aktualisiert, " + bad + " Quelle(n) ohne Antwort" : "Live-Daten aktualisiert"); }
    else toast("Keine Live-Quelle erreichbar. Der Stand bleibt.");
    await loadAuto(); await T.mergeServerLog(S.auto.predlog); const rc = await T.afterLive(r.results); rebuild(); await T.logAll(topRows()); if (rc.n) toast(rc.n + " gespeicherte Prognose(n) mit Ergebnis abgeglichen", 3600);
  } catch (e) { toast("Aktualisierung fehlgeschlagen: " + String((e && e.message) || e).slice(0, 80)); }
  finally { S.busy = false; render(); }
}
async function importCsv(file) {
  const out = $("#csvres"); try {
    const rows = LV.parseCsv(await file.text()); if (!rows.length || !("HomeTeam" in rows[0])) throw new Error("Keine football-data-CSV (Spalte HomeTeam fehlt)");
    const bl = S.snap.blNames || {}; const rev = {}; Object.keys(bl).forEach((k) => { rev[bl[k]] = k; }); const nv = (x) => { const v = parseFloat(x); return isFinite(v) && v > 1 ? v : null; }; let n = 0, hit = 0; const keys = new Set(S.data.FB_FIX.map((f) => f[1] + "|" + f[2] + "|" + f[3]));
    for (const r of rows) {
      let o = [nv(r.AvgH), nv(r.AvgD), nv(r.AvgA)]; if (o.includes(null)) o = [nv(r.B365H), nv(r.B365D), nv(r.B365A)]; if (o.includes(null)) continue;
      const div = r.Div; const comp = div === "D1" ? "BL1" : div === "D2" ? "BL2" : div; const hn = comp.startsWith("BL") ? rev[r.HomeTeam] || r.HomeTeam : r.HomeTeam, an = comp.startsWith("BL") ? rev[r.AwayTeam] || r.AwayTeam : r.AwayTeam;
      const key = comp + "|" + comp + "|" + hn + "|" + comp + "|" + an; S.ov[key] = o.map((x) => x.toFixed(2)).join("/"); n++; if (keys.has(key)) hit++;
    }
    await S.store.set("oddsOverrides", S.ov); rebuild(); S.ui.csvMsg = n + " Quoten gelesen, " + hit + " davon passen zu anstehenden Spielen."; toast(hit + " Quoten zugeordnet"); render();
  } catch (e) { S.ui.csvMsg = "Import fehlgeschlagen: " + e.message; out.textContent = S.ui.csvMsg; }
}
async function importSnapshot(file) {
  const out = $("#snapres"); try {
    const o = JSON.parse(await file.text()); if (!o || o.schema !== 1 || !o.FB_FIX || !o.FB_T || !o.NFL_PRE) throw new Error("Keine gültige snapshot.json");
    if (Date.parse(o.generatedAt) <= Date.parse(S.snap.generatedAt)) { S.ui.snapMsg = "Die Datei (" + o.STAND_T + ") ist nicht neuer als der aktuelle Stand (" + S.snap.STAND_T + ")."; out.textContent = S.ui.snapMsg; return; }
    S.snap = o; S.snapSrc = "importiert"; S.snapImp = o; await S.store.set("snapshotImport", o); rebuild(); S.ui.snapMsg = "Snapshot " + o.STAND_T + " geladen."; toast("Snapshot " + o.STAND_T + " geladen"); render();
  } catch (e) { S.ui.snapMsg = "Import fehlgeschlagen: " + e.message; out.textContent = S.ui.snapMsg; }
}
function download(name, text) { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type: "application/json" })); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000); }

/* ============================ Rendering und Routing ============================ */
function parseRoute() { const h = (location.hash || "").replace(/^#\/?/, "").split("/"); const area = AREAS.some((a) => a[0] === h[0]) ? h[0] : "heute"; const subs = SUBS[area]; const sub = subs ? (subs.some((x) => x[0] === h[1]) ? h[1] : S.lastSub[area] || subs[0][0]) : ""; S.route = { area, sub, arg: h[2] || "" }; if (sub) S.lastSub[area] = sub; }
function nav(hash) { if (location.hash === hash) render(); else location.hash = hash; }
function drawTabbar() { const tb = $("#tabbar"); tb.hidden = false; tb.innerHTML = `<div class="in">${AREAS.map(([a, l]) => `<button type="button" data-act="area" data-v="${a}" aria-label="${l}" ${S.route.area === a ? 'aria-current="page"' : ""}><svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[a]}</svg><span>${l}</span></button>`).join("")}</div>`; }
let scrollKey = "";
async function render() {
  const { area, sub } = S.route; const key = area + "/" + sub; const y = window.scrollY; if (scrollKey) S.scroll[scrollKey] = y;
  let html = "";
  try {
    if (area === "heute") html = viewHeute(); else if (area === "tipps") html = viewTipps(); else if (area === "experte") html = X.view(sub);
    else if (area === "analyse") html = sub === "spiel" ? viewSpiel() : sub === "fussball" ? viewFussball() : sub === "nfl" ? viewNflFree() : sub === "teams" ? viewTeams() : await viewWerkzeuge();
    else if (area === "quoten") html = sub === "rechner" ? viewRechner() : sub === "tracker" ? await viewTracker() : await viewLog();
    else html = sub === "anleitung" ? viewAnleitung() : sub === "daten" ? viewDaten() : viewMethodik();
  } catch (e) { console.error(e); html = `<div class="empty"><div>Anzeige fehlgeschlagen: ${esc(e.message)}</div><button class="btn" data-act="reset">Zurück zu „Heute“</button></div>`; }
  const app = $("#app"); app.innerHTML = html; animateBars(app); drawTabbar(); if (area === "quoten" && sub === "rechner") calcUpdate();
  if (scrollKey !== key) { scrollKey = key; window.scrollTo(0, S.scroll[key] || 0); } else window.scrollTo(0, y);
  document.title = "Analysetool · " + (AREAS.find((a) => a[0] === area) || [])[1]; app.dataset.view = key;
}
function applyTheme() { const t = S.settings.theme || "auto"; if (t === "auto") document.documentElement.removeAttribute("data-theme"); else document.documentElement.setAttribute("data-theme", t); }
async function persistSettings() { await S.store.set("settings", S.settings); }
const idOf = (el) => Number(el.dataset.id);

async function onClick(e) {
  const b = e.target.closest("[data-act]"); if (!b) return; const act = b.dataset.act, v = b.dataset.v; const u = S.ui;
  switch (act) {
    case "area": { const sub = S.lastSub[v]; nav("#/" + v + (sub ? "/" + sub : "")); break; }
    case "sub": nav("#/" + S.route.area + "/" + v + (S.route.area === "analyse" && v === "spiel" && S.route.arg ? "/" + S.route.arg : "")); break;
    case "refresh": liveRefresh(true); break;
    case "toggle": { const id = idOf(b); if (S.open.has(id)) S.open.delete(id); else S.open.add(id); const el = b.closest(".card"); const c = S.ctx.get(id); if (c && el) { const t = document.createElement("div"); t.innerHTML = cardHtml(...c); const n = t.firstElementChild; el.replaceWith(n); animateBars(n); n.querySelector("[data-act=toggle]").focus({ preventScroll: true }); } break; }
    case "open": nav("#/analyse/spiel/" + idOf(b)); break;
    case "fav": { S.settings.favs = PL.toggleFav(favs(), v); await S.store.set("settings", S.settings); toast(favs().includes(v) ? "Als Favorit gemerkt" : "Favorit entfernt"); render(); break; }
    case "day": u.day = v; render(); break;
    case "dshift": { const days = gameDays(); const i = days.indexOf(u.day); const j = clamp((i < 0 ? 0 : i) + Number(v), 0, days.length - 1); u.day = days[j]; render(); break; }
    case "dsort": u.dsort = v; render(); break; case "tsort": u.tsort = v; render(); break; case "trange": u.trange = v; render(); break; case "tsp": u.tsp = v; render(); break; case "pday": u.pickDay = v; render(); break;
    case "tn": u.tn = v; render(); break; case "tside": u.tside = v; render(); break; case "tmsp": u.tmSp = v; render(); break;
    case "reloadApp": location.reload(); break;
    case "hideInstall": u.installHide = true; render(); break;
    case "theme": S.settings.theme = v; applyTheme(); await persistSettings(); render(); break;
    case "reset": nav("#/heute"); break;
    case "logMore": S.ui.logN = (S.ui.logN || 40) + 60; render(); break;
    case "savePred": { const c = S.cur; if (!c) break; await S.store.preds.put({ saved: new Date().toISOString(), sp: c.sp, comp: c.comp, h: c.h, a: c.a, hn: c.hn, an: c.an, ts: c.ts, p: c.p, key: c.key, praw: c.praw || c.p, mk: c.mk || null, names: c.names, result: null, out: null }); toast("Prognose gespeichert (Quoten › Prognose-Log)"); break; }
    case "saveOdds": { const sr = selRow(); if (!sr) break; const g = sr.g; const o = [1, 2, 3].map((i) => num($("#o" + i).value, NaN)); if (o.some((x) => !(x > 1))) { toast("Bitte drei Quoten über 1 eingeben"); break; } S.ov[g.comp + "|" + g.h + "|" + g.a] = o.map((x) => x.toFixed(2)).join("/"); await S.store.set("oddsOverrides", S.ov); rebuild(); toast("Quoten gespeichert"); render(); break; }
    case "clearOdds": { const sr = selRow(); const g = sr && sr.g; if (g) { delete S.ov[g.comp + "|" + g.h + "|" + g.a]; await S.store.set("oddsOverrides", S.ov); rebuild(); render(); } break; }
    case "addBet": { const st = num($("#b-s").value, NaN), od = num($("#b-o").value, NaN); if (!(st > 0) || !(od > 1)) { toast("Einsatz und Quote (über 1) eingeben"); break; } await S.store.bets.put({ ts: new Date().toISOString(), desc: $("#b-d").value.trim(), stake: st, odds: od, result: "open" }); S.foldState.betform = false; render(); break; }
    case "betRes": { const all = await S.store.bets.all(); const o = all.find((x) => x.id === idOf(b)); if (o) { o.result = v; await S.store.bets.put(o); render(); } break; }
    case "betDel": await S.store.bets.del(idOf(b)); render(); break;
    case "logRes": { const inp = $(`.logres[data-id="${idOf(b)}"]`); const m = (inp.value || "").match(/^\s*(\d{1,3})\s*[:\-–]\s*(\d{1,3})\s*$/); if (!m) { toast("Ergebnis als 2:1 eintragen"); break; } const all = await S.store.preds.all(); const p = all.find((x) => x.id === idOf(b)); const hg = +m[1], ag = +m[2]; p.result = hg + ":" + ag; p.out = p.sp === "fb" ? (hg > ag ? 0 : hg === ag ? 1 : 2) : (hg > ag ? 0 : 1); p.resolved = new Date().toISOString(); await S.store.preds.put(p); if (await T.relearn()) rebuild(); render(); break; }
    case "logDel": await S.store.preds.del(idOf(b)); if (await T.relearn()) rebuild(); render(); break;
    case "logClear": if (confirm("Alle gespeicherten Prognosen löschen?")) { await S.store.preds.clear(); await T.relearn(); rebuild(); render(); } break;
    case "export": download("analysetool-sicherung-" + new Date().toISOString().slice(0, 10) + ".json", JSON.stringify(await S.store.exportAll(), null, 1)); break;
    default: if (!(await X.act(act, b, v))) await T.act(act, b, v); break;
    case "wipe": if (confirm("Prognosen, Wetten, eigene Quoten und gespeicherte Live-Daten von diesem Gerät löschen?")) { await S.store.clearAll(); S.ov = {}; S.live = null; S.settings = { theme: "auto" }; applyTheme(); await T.load(); rebuild(); toast("Lokale Daten gelöscht"); render(); } break;
  }
}
async function onChange(e) {
  const t = e.target, id = t.id, u = S.ui;
  if (t.matches && t.matches("details")) return;
  if (await T.onChange(e)) return;
  if (await X.onChange(e)) return;
  const map = { "f-dcomp": () => { u.dcomp = t.value; }, "f-ddate": () => { if (t.value) u.day = t.value; }, "f-dgroup": () => { u.dgroup = t.checked; }, "f-tcomp": () => { u.tcomp = t.value; }, "f-tmin": () => { u.tmin = t.value; }, "f-tline": () => { u.tline = t.value; }, "f-tclean": () => { u.tclean = t.checked; }, "f-pdate": () => { if (t.value) u.pickDay = t.value; }, "x-pdate": () => { if (t.value) u.pickDay = t.value; }, "f-fbh": () => { u.fbH = t.value; }, "f-fba": () => { u.fbA = t.value; }, "f-fbc": () => { u.fbCmp = t.value; }, "f-nh": () => { u.nflH = t.value; }, "f-na": () => { u.nflA = t.value; }, "f-tmlg": () => { u.tmLg = t.value; } };
  if (map[id]) { map[id](); render(); return; }
  if (id === "f-tpick" || id === "f-pick") { if (t.value !== "") nav("#/analyse/spiel/" + t.value); return; }
  if (id === "csvfile" && t.files[0]) importCsv(t.files[0]); if (id === "snapfile" && t.files[0]) importSnapshot(t.files[0]);
  if (id === "impfile" && t.files[0]) { try { await S.store.importAll(JSON.parse(await t.files[0].text())); S.ov = await S.store.get("oddsOverrides", {}); S.settings = await S.store.get("settings", { theme: "auto" }); applyTheme(); await T.load(); await T.relearn(); rebuild(); toast("Sicherung importiert"); render(); } catch (err) { toast("Import fehlgeschlagen: " + err.message); } }
}

/* ============================ Start ============================ */
/* ---------- Datenladen (Tempo): Stand aus dem lokalen Speicher sofort anzeigen, frische Daten parallel holen (stale-while-revalidate) ---------- */
const DATA_FILES = ["snapshot", "auto", "results", "learn", "predlog", "expert_bt", "fb_team"];
/** Abruf einer Datendatei; index.html startet alle Abrufe schon beim Laden (window.__pre), damit sie parallel zu den Skripten laufen. Ergebnis {j, stamp} oder null (offline). */
function netGet(f) {
  const pre = window.__pre; if (pre && pre[f]) { const p = pre[f]; delete pre[f]; return p; }
  return fetch("data/" + f + ".json", { cache: "no-cache" }).then((r) => (r.ok ? r.json().then((j) => ({ j, stamp: r.headers.get("etag") || r.headers.get("last-modified") || null })) : null)).catch(() => null);
}
const netPs = {}; for (const k of DATA_FILES) netPs[k] = netGet(k); // alle Abrufe laufen sofort los
const fetchAll = async () => { const rs = await Promise.all(DATA_FILES.map((k) => netPs[k])); const o = {}; DATA_FILES.forEach((k, i) => { o[k] = rs[i]; }); return o; };
/** Gebündelten Snapshot übernehmen (ein neuerer, importierter gewinnt wie bisher). */
function applySnap(bundled) {
  const imp = S.snapImp;
  if (bundled && imp && Date.parse(imp.generatedAt) > Date.parse(bundled.generatedAt)) { S.snap = imp; S.snapSrc = "importiert"; } else if (bundled) { S.snap = bundled; S.snapSrc = "gebündelt"; } else if (imp) { S.snap = imp; S.snapSrc = "importiert"; } else throw new Error("Snapshot nicht ladbar (offline und noch nie geöffnet)");
}
/** Auto-Daten der Pipeline (Faktoren, Ergebnisse, Prognose-Log, Lernstand) aus Netz-Antwort und lokalem Stand zusammenführen. Je Datei gewinnt das Netz, sonst der zuletzt gespeicherte Stand. */
function applyAuto(net, cache) {
  const g = (k) => (net && net[k] ? net[k].j : null), c = cache || {}, st = { ...(c.stamps || {}) }; for (const k of DATA_FILES) if (net && net[k]) st[k] = net[k].stamp;
  const now = { auto: g("auto") || c.auto || null, results: (g("results") && g("results").results) || c.results || [], learn: g("learn") || c.learn || null, predlog: (g("predlog") && g("predlog").preds) || c.predlog || [], expertBt: g("expert_bt") || c.expertBt || null, fresh: !!g("auto"), stamps: st };
  S.auto = now; TU.setTune((now.auto && now.auto.tune) || (now.learn && now.learn.tune) || null); S.autoFx = {}; if (now.auto) { for (const [k, v] of Object.entries(now.auto.fb || {})) S.autoFx["fb|" + k] = v; for (const [k, v] of Object.entries(now.auto.nfl || {})) S.autoFx["nfl|" + k] = v; }
  if (g("fb_team")) S.fbTeam = g("fb_team"); return now;
}
/** Welche Dateien sind gegenüber dem lokalen Stand neu? Ohne ETag (z. B. lokaler Testserver) gilt „neu“. */
function changedFiles(net, cache, snapC) {
  const out = []; for (const k of DATA_FILES) { if (!net[k]) continue; const old = k === "snapshot" ? snapC && snapC.stamp : cache && cache.stamps && cache.stamps[k]; if (!net[k].stamp || net[k].stamp !== old) out.push(k); } return out;
}
/** Auto-Daten neu holen (Knopf „Aktualisieren“): ohne Snapshot, sonst wie beim Start. */
async function loadAuto() {
  const o = {}; await Promise.all(DATA_FILES.filter((k) => k !== "snapshot").map(async (k) => { o[k] = await netGet(k); }));
  const cache = await S.store.get("autoCache", null); const now = applyAuto(o, cache); await persistData(o, null, now);
}
async function persistData(net, snapC, now, fbChanged) {
  try { if (net.snapshot && net.snapshot.j) await S.store.set("snapCache", { j: net.snapshot.j, stamp: net.snapshot.stamp }); } catch (e) { /* Speicher voll */ }
  try { if (net.auto) await S.store.set("autoCache", { auto: now.auto, results: now.results, learn: now.learn, predlog: now.predlog, expertBt: now.expertBt, stamps: now.stamps }); } catch (e) { /* Speicher voll */ }
  try { if (net.fb_team && net.fb_team.j) await S.store.set("fbTeamCache", net.fb_team.j); } catch (e) { /* Speicher voll */ }
}
/** Frische Daten nachladen, nachdem die Ansicht schon steht. Zeichnet nur neu, wenn sich etwas geändert hat. */
async function refreshData(netP, cache, snapC) {
  const net = await netP; const ch = changedFiles(net, cache, snapC); let again = false;
  if (ch.length) {
    if (net.snapshot && net.snapshot.j && ch.includes("snapshot")) applySnap(net.snapshot.j);
    const now = applyAuto(net, cache); await persistData(net, snapC, now);
  }
  const stamps = S.auto && S.auto.stamps || {}; const key = ["predlog", "results", "auto"].map((k) => stamps[k]).join("|"); const known = ["predlog", "results", "auto"].every((k) => stamps[k]);
  const last = await S.store.get("syncStamp", null);
  if (ch.length || !known || key !== last) { const r = await T.syncAuto(); again = r.merged > 0 || r.n > 0 || r.changed; if (known) await S.store.set("syncStamp", key); }
  if (ch.length || again) { rebuild(); X.warm(); }
  await T.logAll(topRows());
  if (ch.length || again) { const a = document.activeElement; if (!(a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) await render(); }
}
async function boot() {
  try {
    S.store = await openStore({ forceFallback: Q.has("nostore") }); S.settings = { theme: "auto", ...(await S.store.get("settings", {})) }; S.ov = await S.store.get("oddsOverrides", {}); applyTheme(); await T.load();
    S.snapImp = await S.store.get("snapshotImport", null); const netP = fetchAll(); const snapC = await S.store.get("snapCache", null), cache = await S.store.get("autoCache", null), fbC = await S.store.get("fbTeamCache", null);
    const fast = !!(snapC && snapC.j && cache && cache.auto && fbC); // Warmstart: gespeicherter Stand sofort, Netz im Hintergrund
    if (fast) { applySnap(snapC.j); applyAuto(null, cache); S.fbTeam = fbC; S.live = await S.store.get("live", null); S.liveStatus = S.live ? S.live.status || [] : []; rebuild(); }
    else { // Erststart: nur Snapshot und Auto-Daten abwarten, den Rest (Log, Lernstand, Ergebnisse) im Hintergrund nachladen
      const [sn, au] = await Promise.all([netPs.snapshot, netPs.auto]); applySnap(sn && sn.j ? sn.j : snapC && snapC.j); applyAuto({ snapshot: sn, auto: au }, cache); S.fbTeam = fbC || null; S.live = await S.store.get("live", null); S.liveStatus = S.live ? S.live.status || [] : []; rebuild(); }
    parseRoute();
    await render(); const bg = refreshData(netP, cache, snapC).catch((e) => console.warn("Aktualisierung:", e)).then(() => { document.documentElement.dataset.bg = "1"; }); window.__app = { S, M, LV, C, T, render, liveRefresh, version: APP_VERSION, bg }; document.documentElement.dataset.ready = "1"; setTimeout(() => X.warm(), 300);
  } catch (e) { $("#app").innerHTML = `<div class="empty"><h2>Start fehlgeschlagen</h2><div>${esc(e.message)}</div><button class="btn primary" onclick="location.reload()">Neu laden</button></div>`; console.error(e); return; }
  $("#app").addEventListener("click", onClick); $("#tabbar").addEventListener("click", onClick); document.addEventListener("change", onChange);
  document.addEventListener("input", (e) => { if (e.target.id === "f-tsearch") { S.ui.tq = e.target.value; const el = document.getElementById("tsres"); if (el) el.innerHTML = teamSearchHtml(); return; } if (T.onInput(e)) return; if (/^(cv|mg|kl|cb)-/.test(e.target.id || "")) calcUpdate(); });
  document.addEventListener("toggle", (e) => { const d = e.target; if (d.matches && d.matches("details[data-fold]")) S.foldState[d.dataset.fold] = d.open; }, true);
  window.addEventListener("hashchange", () => { parseRoute(); render(); });
  window.addEventListener("online", () => { S.online = true; render(); }); window.addEventListener("offline", () => { S.online = false; render(); });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") { const t = LV.berlinToday(); if (t !== S.today) { rebuild(); T.logAll(topRows()); render(); } const age = S.live ? Date.now() - Date.parse(S.live.fetchedAt) : 1e12; if (age > 30 * 60e3 && !Q.has("nolive")) liveRefresh(false); } });
  if ("serviceWorker" in navigator && !Q.has("nosw")) { try { const reg = await navigator.serviceWorker.register("sw.js"); reg.addEventListener("updatefound", () => { const w = reg.installing; if (w) w.addEventListener("statechange", () => { if (w.state === "installed" && navigator.serviceWorker.controller) { S.swUpdate = true; render(); toast("Neue Version verfügbar – oben auf „Jetzt neu laden“ tippen."); } }); }); document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") reg.update().catch(() => {}); }); } catch (e) { console.warn("Service Worker:", e); } }
  const age = S.live ? Date.now() - Date.parse(S.live.fetchedAt) : 1e12; if (!Q.has("nolive") && navigator.onLine !== false && age > 20 * 60e3) liveRefresh(false);
}
const T = createTools({ S, esc, fold, field, sel, seg, pill, toast, probBar, render: () => render(), patch, rebuild: () => rebuild(), animate: animateBars });
const X = createExpert({ S, esc, fold, field, sel, seg, pill, toast, render: () => render(), topRows: () => topRows(), header, subnav: () => subnav("experte"), gTitle, rgHint, datePicker, gameDays, gDay, pickResolved, inPick });
boot();
