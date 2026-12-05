// Fußball-Teamvergleich (nur Anzeige): Tabelle, Form, Tore, xG, Schüsse, Ecken, Karten, Fouls, Halbzeit, Elo, Kontext, Direktvergleich.
// Datenquelle: data/fb_team.json (pipeline/fb_team.py aus football-data.co.uk und OpenLigaDB). Ränge "#n von N" innerhalb der eigenen Liga (1 = beste).
// Rein und ohne DOM-Zugriff, damit unit-testbar. Das Modell wird hier nicht berührt; fehlende Werte bleiben leer (nie erfunden).
import { D, SG } from "./model.js";

const ok = (x) => typeof x === "number" && isFinite(x);
const d1 = (x) => (ok(x) ? D(x, 1) : null);
const d2 = (x) => (ok(x) ? D(x, 2) : null);
const pc = (x) => (ok(x) ? Math.round(x * 100) + " %" : null);
const rec = (b) => (b && ok(b.w) ? `${b.w}-${b.d}-${b.l}` : null);
const l5 = (v, f = d1) => (ok(v) ? "letzte 5: " + f(v) : null);
const sub = (a, b) => (ok(a) && ok(b) ? a - b : null);
export const LG_NAME = { BL1: "Bundesliga", BL2: "2. Bundesliga", BL3: "3. Liga", E0: "Premier League", E1: "Championship", E2: "League One", E3: "League Two", SC0: "Premiership", SP1: "La Liga", SP2: "La Liga 2", I1: "Serie A", I2: "Serie B", F1: "Ligue 1", F2: "Ligue 2", N1: "Eredivisie", B1: "Pro League", P1: "Primeira Liga", T1: "Süper Lig", G1: "Super League" };

/** Tabellensituation (vereinfacht: Platz 4 als Europa-/Aufstiegsgrenze, letzte 2–3 Plätze als Abstiegszone). */
export function tableSituation(t, L) {
  if (!t || !L || !ok(t.pos)) return null; const parts = [];
  if (t.pos <= 4) parts.push(`${t.pts - L.p5} Pkt. vor Platz 5`); else parts.push(`${L.p4 - t.pts} Pkt. hinter Platz 4`);
  if (t.pos > L.n - L.relN) parts.push(`${L.safe - t.pts} Pkt. hinter dem rettenden Platz`); else parts.push(`${t.pts - L.rel} Pkt. vor der Abstiegszone`);
  const pl = ok(t.g) && L.games ? Math.round((t.g / L.games) * 100) : null;
  return { txt: parts.join(", "), sub: pl !== null ? `Saison zu ${pl} % gespielt` : null };
}

/** Zeilenkatalog. dir: "hi" höher ist besser, "lo" niedriger ist besser, null = kein Vorteil/Rang. num = Vergleichswert, txt = Anzeige, sub = Zusatzzeile. */
export const GROUPS = [
  { id: "tab", title: "Tabelle und Form", rows: [
    { id: "pos", label: "Tabelle: Punkte (Platz)", dir: "hi", num: (t) => t.ppg, txt: (t) => (ok(t.pts) ? t.pts + " Pkt." : null), sub: (t) => (ok(t.g) ? `${t.g} Spiele` : null), rankFn: (t) => (ok(t.pos) ? [t.pos, t.n] : null) },
    { id: "ppg", label: "Punkte pro Spiel", dir: "hi", num: (t) => t.ppg, txt: (t) => d2(t.ppg), sub: (t) => l5(t.l5 && t.l5.ppg, d2) },
    { id: "rec", label: "Bilanz (S-U-N)", dir: null, txt: (t) => rec(t) },
    { id: "form", label: "Form, letzte 5", dir: "hi", num: (t) => (t.l5 ? t.l5.pts : null), form: true, txt: (t) => t.form || null },
    { id: "gd", label: "Tordifferenz", dir: "hi", num: (t) => (ok(t.gd) && t.g ? t.gd / t.g : null), txt: (t) => (ok(t.gd) ? SG(t.gd, 0) : null), sub: (t) => (ok(t.gd) && t.g ? SG(t.gd / t.g, 2) + " pro Spiel" : null) },
    { id: "elo", label: "Elo-Rating", dir: "hi", num: (t) => t.elo, txt: (t) => (ok(t.elo) ? String(t.elo) : null) },
    { id: "str", label: "Modellstärke Angriff / Abwehr", dir: "hi", num: (t) => (ok(t.ma) && ok(t.md) ? t.ma / t.md : null), txt: (t) => (ok(t.ma) ? `${D(t.ma, 2)} / ${D(t.md, 2)}` : null), sub: () => "1,00 = Ligaschnitt" },
  ] },
  { id: "tore", title: "Tore", rows: [
    { id: "gf", label: "Tore pro Spiel", dir: "hi", num: (t) => t.gf, txt: (t) => d2(t.gf), sub: (t) => l5(t.l5 && t.l5.gf) },
    { id: "ga", label: "Gegentore pro Spiel", dir: "lo", num: (t) => t.ga, txt: (t) => d2(t.ga), sub: (t) => l5(t.l5 && t.l5.ga) },
    { id: "home", label: "Heimspiele: Bilanz, Tore", dir: "hi", num: (t) => (t.home ? t.home.ppg : null), txt: (t) => (t.home ? `${rec(t.home)} · ${d1(t.home.gf)}:${d1(t.home.ga)}` : null), rel: "h" },
    { id: "away", label: "Auswärtsspiele: Bilanz, Tore", dir: "hi", num: (t) => (t.away ? t.away.ppg : null), txt: (t) => (t.away ? `${rec(t.away)} · ${d1(t.away.gf)}:${d1(t.away.ga)}` : null), rel: "a" },
    { id: "cs", label: "Zu-null-Spiele", dir: "hi", num: (t) => t.cs, txt: (t) => pc(t.cs) },
    { id: "fts", label: "Ohne eigenes Tor", dir: "lo", num: (t) => t.fts, txt: (t) => pc(t.fts) },
    { id: "o25", label: "Spiele mit über 2,5 Toren", dir: null, txt: (t) => pc(t.o25) },
    { id: "btts", label: "Beide treffen", dir: null, txt: (t) => pc(t.btts) },
  ] },
  { id: "xg", title: "Expected Goals und Schüsse", rows: [
    { id: "xgf", label: "xG pro Spiel", dir: "hi", num: (t) => t.xgf, txt: (t) => d2(t.xgf), sub: (t) => l5(t.xg5, d2) },
    { id: "xga", label: "xG gegen pro Spiel", dir: "lo", num: (t) => t.xga, txt: (t) => d2(t.xga), sub: (t) => l5(t.xga5, d2) },
    { id: "xgd", label: "xG-Differenz pro Spiel", dir: "hi", num: (t) => sub(t.xgf, t.xga), txt: (t) => (ok(sub(t.xgf, t.xga)) ? SG(sub(t.xgf, t.xga), 2) : null) },
    { id: "eff", label: "Tore minus xG (Abschlussglück)", dir: null, txt: (t) => (ok(sub(t.gf, t.xgf)) ? SG(sub(t.gf, t.xgf), 2) : null), sub: (t) => (ok(sub(t.gf, t.xgf)) ? (Math.abs(t.gf - t.xgf) < 0.15 ? "im Rahmen" : t.gf > t.xgf ? "über Erwartung" : "unter Erwartung") : null) },
    { id: "sf", label: "Schüsse pro Spiel", dir: "hi", num: (t) => t.sf, txt: (t) => d1(t.sf), sub: (t) => l5(t.s5) },
    { id: "stf", label: "Schüsse aufs Tor", dir: "hi", num: (t) => t.stf, txt: (t) => d1(t.stf) },
    { id: "sa", label: "Schüsse zugelassen", dir: "lo", num: (t) => t.sa, txt: (t) => d1(t.sa) },
    { id: "sta", label: "Aufs Tor zugelassen", dir: "lo", num: (t) => t.sta, txt: (t) => d1(t.sta) },
    { id: "conv", label: "Chancenverwertung (Tore je Schuss aufs Tor)", dir: "hi", num: (t) => (ok(t.stf) && t.stf > 0 ? t.gf / t.stf : null), txt: (t) => (ok(t.stf) && t.stf > 0 ? pc(t.gf / t.stf) : null) },
  ] },
  { id: "disc", title: "Ecken, Karten, Fouls", rows: [
    { id: "cf", label: "Ecken pro Spiel", dir: "hi", num: (t) => t.cf, txt: (t) => d1(t.cf), sub: (t) => l5(t.c5) },
    { id: "ca", label: "Ecken gegen", dir: "lo", num: (t) => t.ca, txt: (t) => d1(t.ca) },
    { id: "ctot", label: "Ecken im Spiel (beide Teams)", dir: null, txt: (t) => (ok(t.cf) && ok(t.ca) ? d1(t.cf + t.ca) : null) },
    { id: "yf", label: "Gelbe Karten pro Spiel", dir: "lo", num: (t) => t.yf, txt: (t) => d1(t.yf), sub: (t) => (ok(t.rf) ? "Rot: " + D(t.rf, 2) : null) },
    { id: "ff", label: "Fouls pro Spiel", dir: "lo", num: (t) => t.ff, txt: (t) => d1(t.ff), sub: (t) => (ok(t.fa) ? "gefoult: " + d1(t.fa) : null) },
  ] },
  { id: "ht", title: "Halbzeit", rows: [
    { id: "hlead", label: "Führung zur Pause", dir: "hi", num: (t) => t.ht && t.ht.lead, txt: (t) => pc(t.ht && t.ht.lead), sub: (t) => (t.ht ? `Remis ${pc(t.ht.draw)} · hinten ${pc(t.ht.behind)}` : null) },
    { id: "hconv", label: "Pausenführung → Sieg", dir: "hi", num: (t) => (t.ht && t.ht.nlead >= 3 ? t.ht.conv : null), txt: (t) => (t.ht && t.ht.nlead ? pc(t.ht.conv) : null), sub: (t) => (t.ht && t.ht.nlead ? `aus ${t.ht.nlead} Spielen` : null) },
    { id: "hcb", label: "Pausenrückstand → noch gepunktet", dir: "hi", num: (t) => (t.ht && t.ht.nbeh >= 3 ? t.ht.comeback : null), txt: (t) => (t.ht && t.ht.nbeh ? pc(t.ht.comeback) : null), sub: (t) => (t.ht && t.ht.nbeh ? `aus ${t.ht.nbeh} Spielen` : null) },
    { id: "hgf", label: "Tore 1. Halbzeit pro Spiel", dir: "hi", num: (t) => t.ht && t.ht.hgf, txt: (t) => d2(t.ht && t.ht.hgf) },
    { id: "hga", label: "Gegentore 1. Halbzeit", dir: "lo", num: (t) => t.ht && t.ht.hga, txt: (t) => d2(t.ht && t.ht.hga) },
    { id: "g2", label: "Anteil eigener Tore nach der Pause", dir: null, txt: (t) => pc(t.ht && t.ht.g2) },
  ] },
  { id: "ctx", title: "Spielkontext", rows: [
    { id: "rest", label: "Ruhetage bis zum Spiel", dir: "hi", ctx: "rest", num: (t, c) => (ok(c) ? Math.min(c, 7) : null), txt: (t, c) => (ok(c) ? c + " Tage" : null) },
    { id: "mot", label: "Tabellensituation", dir: null, ctx: "mot", txt: (t, c) => (c ? c.txt : null), sub: (t, c) => (c ? c.sub : null), wide: true },
  ] },
];

/** Teamdaten: Pipeline-Werte plus Modellstärke (a/d) aus dem Snapshot (FB_T: [lg, name, a, d, g]). */
export function mergeTeams(fbTeam, fbT) {
  const out = {}; for (const [k, v] of Object.entries((fbTeam && fbTeam.teams) || {})) out[k] = { ...v };
  for (const r of fbT || []) { const k = r[0] + "|" + r[1]; if (!out[k]) { if (/Sonstiger/.test(r[1])) continue; out[k] = { lg: r[0] }; } out[k].ma = r[2]; out[k].md = r[3]; }
  return out;
}
/** Rang (1 = beste) innerhalb der eigenen Liga; gleiche Werte teilen sich den Rang. */
export function rankIn(teams, get, dir, key) {
  const me = teams[key]; if (!dir || !me) return null; const mv = get(me); if (!ok(mv)) return null; const r6 = (v) => Math.round(v * 1e6) / 1e6; let n = 0, better = 0;
  for (const t of Object.values(teams)) { if (t.lg !== me.lg) continue; const v = get(t); if (!ok(v)) continue; n++; if (dir === "hi" ? r6(v) > r6(mv) : r6(v) < r6(mv)) better++; }
  return n >= 4 ? [better + 1, n] : null;
}
const adv = (dir, a, b) => { if (!dir || !ok(a) || !ok(b)) return null; const x = Math.round(a * 1000), y = Math.round(b * 1000); if (x === y) return null; return (dir === "hi" ? x > y : x < y) ? 1 : 2; };
/** Vergleichsmodell. h = Heimteam, a = Gastteam (Schlüssel "LG|Name"). ctx: {rest:{h,a}, mot:{h,a}} */
export function buildCompare(teams, h, a, ctx = {}) {
  const th = teams[h] || {}, ta = teams[a] || {}; let n = 0, advH = 0, advA = 0;
  const groups = GROUPS.map((gr) => ({ id: gr.id, title: gr.title, rows: gr.rows.map((r) => {
    const ch = r.ctx && ctx[r.ctx] ? ctx[r.ctx].h : undefined, ca = r.ctx && ctx[r.ctx] ? ctx[r.ctx].a : undefined;
    const side = (t, c, key) => { const v = r.num ? r.num(t, c) : null; return { txt: r.txt(t, c), sub: r.sub ? r.sub(t, c) : null, rank: r.rankFn ? r.rankFn(t) : r.dir && r.num && !r.ctx ? rankIn(teams, (x) => r.num(x), r.dir, key) : null, num: ok(v) ? v : null }; };
    const H = side(th, ch, h), A = side(ta, ca, a); const w = adv(r.dir, H.num, A.num);
    const lead = w === 1 ? "h" : w === 2 ? "a" : null; if (H.txt !== null || A.txt !== null) n++; if (lead === "h") advH++; if (lead === "a") advA++;
    return { id: r.id, label: r.label, h: H, a: A, lead, form: !!r.form, rel: r.rel || null, wide: !!r.wide };
  }).filter((r) => r.h.txt !== null || r.a.txt !== null) })).filter((g) => g.rows.length);
  return { h, a, groups, n, advH, advA };
}
/** Erwartete Tore aus einer Ergebnismatrix gr[i][j] (i = Heimtore). */
export function expGoals(gr) {
  if (!gr) return null; let h = 0, a = 0, s = 0; for (let i = 0; i < gr.length; i++) for (let j = 0; j < gr[i].length; j++) { h += i * gr[i][j]; a += j * gr[i][j]; s += gr[i][j]; }
  return s > 0 ? { h: h / s, a: a / s } : null;
}
/** Direktvergleich aus Sicht von Heim (hn) und Gast (an), Namen wie in der Datenquelle. */
export function h2hSummary(list, hn, an) {
  if (!list || !list.length) return null; let wh = 0, wa = 0, d = 0, gh = 0, ga = 0;
  for (const g of list) { const x = g.h === hn ? g.hg : g.ag, y = g.h === hn ? g.ag : g.hg; gh += x; ga += y; if (x > y) wh++; else if (y > x) wa++; else d++; }
  return { n: list.length, wh, wa, d, gh, ga, list };
}
/** Was es für dieses Spiel nicht gibt (ehrlich benannt). */
export function missing(th, ta, o = {}) {
  const out = ["Ballbesitz, Passquoten, Großchancen, Zweikampfwerte: keine freie, zuverlässige Quelle"];
  const noDet = [th, ta].filter((t) => t && t.lg && !ok(t.sf)).map((t) => LG_NAME[t.lg] || t.lg);
  if (noDet.length) out.push(`xG, Schüsse, Ecken, Karten, Fouls für ${[...new Set(noDet)].join(", ")}: keine freie Quelle (football-data.co.uk deckt diese Liga nicht ab)`);
  if ([th, ta].some((t) => !t || ok(t.ma) && !ok(t.g))) out.push("Ein Team ohne Ligadaten in den Quellen (unterklassig oder Ausland): nur Modellwerte");
  if (!o.inj) out.push("Ausfälle und Sperren: nur für die Premier League frei verfügbar (Fantasy Premier League)");
  if (!o.wx) out.push("Wetter: kein Spielort oder keine Vorhersage");
  if (!o.h2h) out.push("Direktvergleich: keine Duelle in den geladenen Saisons (seit 2023/24)");
  return out;
}

const STAT = { i: "verletzt", s: "gesperrt", d: "fraglich", n: "nicht verfügbar", u: "nicht verfügbar" };
/** Ausfallliste (FPL) als Text. */
export const injTxt = (arr) => (arr && arr.length ? arr.map((x) => `${x.n} (${STAT[x.s] || x.s})`).join("; ") : "keine gemeldet");
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const formChips = (f) => (f ? [...f].map((c) => `<i class="fc ${c === "W" ? "w" : c === "L" ? "l" : "t"}">${c === "W" ? "S" : c === "L" ? "N" : "U"}</i>`).join("") : "–");
const cell = (s, cls, form) => `<div class="cv ${cls}"><b>${form ? formChips(s.txt) : s.txt === null ? "–" : esc(s.txt)}</b>${s.sub || s.rank ? `<small>${[s.rank ? `#${s.rank[0]} von ${s.rank[1]}` : null, s.sub].filter(Boolean).map(esc).join(" · ")}</small>` : ""}</div>`;
/** HTML (handytauglich: Heim links, Gast rechts, Vorteil grün). o: {names:{h,a}, exp:{model,market,raw}, wx, inj:{h,a}, h2h, miss:[...], meta} */
export function compareHtml(cmp, o) {
  const { names, exp, wx, inj, h2h, miss, meta } = o;
  const row = (r) => (r.wide ? `<div class="cmp-row"><div class="cv txt"><span>${esc(r.h.txt || "–")}</span>${r.h.sub ? `<small>${esc(r.h.sub)}</small>` : ""}</div><div class="cl">${esc(r.label)}</div><div class="cv txt"><span>${esc(r.a.txt || "–")}</span>${r.a.sub ? `<small>${esc(r.a.sub)}</small>` : ""}</div></div>`
    : `<div class="cmp-row${r.rel ? " fbrel-" + r.rel : ""}">${cell(r.h, r.lead === "h" ? "adv" : "", r.form)}<div class="cl">${esc(r.label)}</div>${cell(r.a, r.lead === "a" ? "adv" : "", r.form)}</div>`);
  const pt = (label, p) => (p ? `<div class="cmp-row"><div class="cv ${p.h > p.a ? "adv" : ""}"><b>${D(p.h, 2)}</b></div><div class="cl">${esc(label)}</div><div class="cv ${p.a > p.h ? "adv" : ""}"><b>${D(p.a, 2)}</b></div></div>` : "");
  const expHtml = exp && (exp.model || exp.market || exp.raw) ? `<div class="cmp-grp"><h3>Erwartete Tore in diesem Spiel</h3>${pt("Modell (mit Markt gemischt)", exp.model)}${pt("Markt (1X2-Quoten, Torsumme vom Modell)", exp.market)}${pt("Reines Modell (ohne Markt)", exp.raw)}</div>` : "";
  const txtRow = (label, l, r) => (l || r ? `<div class="cmp-row"><div class="cv txt"><span>${esc(l || "–")}</span></div><div class="cl">${esc(label)}</div><div class="cv txt"><span>${esc(r || "–")}</span></div></div>` : "");
  const extra = (inj ? txtRow("Ausfälle (Fantasy Premier League)", inj.h, inj.a) : "") + (wx ? `<p class="cmp-h2h"><b>Wetter am Spielort:</b> ${esc(wx)}</p>` : "");
  const hs = h2h ? `<div class="cmp-grp"><h3>Direktvergleich</h3><p class="cmp-h2h"><b>${h2h.n} letzte Duelle:</b> ${esc(names.h)} ${h2h.wh} Siege, ${h2h.d} Remis, ${esc(names.a)} ${h2h.wa} Siege · Tore ${h2h.gh}:${h2h.ga}</p><ul class="cmp-list">${h2h.list.map((g) => `<li>${esc(g.d.split("-").reverse().join("."))}: ${esc(g.h)} – ${esc(g.a)} ${g.hg}:${g.ag}</li>`).join("")}</ul></div>` : "";
  const ms = miss && miss.length ? `<div class="cmp-grp"><h3>Nicht verfügbar</h3><ul class="cmp-list">${miss.map((m) => `<li>${esc(m)}</li>`).join("")}</ul></div>` : "";
  return `<div class="cmp fb"><div class="cmp-head"><b>${esc(names.h)}<small>Heim</small></b><span>Vorteil: ${cmp.advH} – ${cmp.advA}</span><b>${esc(names.a)}<small>Gast</small></b></div>${expHtml}${cmp.groups.map((g) => `<div class="cmp-grp"><h3>${esc(g.title)}</h3>${g.rows.map(row).join("")}${g.id === "ctx" ? extra : ""}</div>`).join("")}${hs}${ms}<p class="hint">${esc(meta || "")}</p></div>`;
}
