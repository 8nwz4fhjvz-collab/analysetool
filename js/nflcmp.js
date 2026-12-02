// NFL-Teamvergleich (nur Anzeige): Kennzahlen beider Teams, Ränge, Vorteil je Zeile, erwartete Teampunkte, Head-to-Head.
// Datenquelle: data/auto.json › nflTeam (pipeline/nfl_team.py aus nflverse games.csv, stats_team_week, play_by_play); ohne diese Daten bleiben Elo und Punkteschnitt aus dem Snapshot.
// Rein und ohne DOM-Zugriff, damit unit-testbar. Das Modell (NFL_BLEND, Marktschrumpfung) wird hier nicht berührt.
import { D, SG } from "./model.js";

const ok = (x) => typeof x === "number" && isFinite(x);
const wp = (r) => (r && r.g && ok(r.w) ? (r.w + 0.5 * r.t) / r.g : null);
const rec = (r) => (r && ok(r.w) ? `${r.w}-${r.l}${r.t ? "-" + r.t : ""}` : null);
const pc = (x) => (ok(x) ? D(x, 1) + " %" : null);
const d1 = (x) => (ok(x) ? D(x, 1) : null);
const e2 = (x) => (ok(x) ? SG(Math.round(x * 100) / 100, 2) : null);

/** Zeilenkatalog. dir: "hi" höher ist besser, "lo" niedriger ist besser, null = kein Vorteil/Rang. num = Vergleichswert, txt = Anzeige, sub = Zusatzzeile. */
export const GROUPS = [
  { id: "bilanz", title: "Bilanz und Form", rows: [
    { id: "rec", label: "Bilanz (S–N)", dir: "hi", num: (t) => wp(t.all), txt: (t) => rec(t.all) },
    { id: "form", label: "Form, letzte 5", dir: "hi", num: (t) => (t.form ? [...t.form].filter((c) => c === "W").length + 0.5 * [...t.form].filter((c) => c === "T").length : null), form: true, txt: (t) => t.form || null },
    { id: "ats", label: "ATS (gegen den Spread)", dir: "hi", num: (t) => (t.ats && t.ats.w + t.ats.l ? t.ats.w / (t.ats.w + t.ats.l) : null), txt: (t) => (t.ats ? `${t.ats.w}-${t.ats.l}${t.ats.p ? "-" + t.ats.p : ""}` : null), sub: (t) => (t.ats5 && t.ats5.w + t.ats5.l + t.ats5.p ? `letzte 5: ${t.ats5.w}-${t.ats5.l}${t.ats5.p ? "-" + t.ats5.p : ""}` : null) },
    { id: "ou", label: "Over–Under (Saison)", dir: null, txt: (t) => (t.ou ? `${t.ou.o}–${t.ou.u}${t.ou.p ? "–" + t.ou.p : ""}` : null) },
    { id: "rest", label: "Ruhetage bis zum Spiel", dir: "hi", ctx: "rest", num: (t, c) => (ok(c) ? c : null), txt: (t, c) => (ok(c) ? c + " Tage" : null), sub: (t) => (t.bye ? (t.byeDone ? `Bye in Woche ${t.bye} schon gehabt` : `Bye in Woche ${t.bye} steht noch aus`) : null) },
    { id: "elo", label: "Elo-Rating", dir: "hi", num: (t) => t.elo, txt: (t) => (ok(t.elo) ? String(Math.round(t.elo)) : null) },
  ] },
  { id: "punkte", title: "Punkte", rows: [
    { id: "pf", label: "Punkte pro Spiel", dir: "hi", num: (t) => t.all && t.all.pf, txt: (t) => d1(t.all && t.all.pf), sub: (t) => (t.l5 && ok(t.l5.pf) ? "letzte 5: " + d1(t.l5.pf) : null) },
    { id: "pa", label: "Gegenpunkte pro Spiel", dir: "lo", num: (t) => t.all && t.all.pa, txt: (t) => d1(t.all && t.all.pa), sub: (t) => (t.l5 && ok(t.l5.pa) ? "letzte 5: " + d1(t.l5.pa) : null) },
    { id: "diff", label: "Punktedifferenz pro Spiel", dir: "hi", num: (t) => t.all && t.all.diff, txt: (t) => (t.all && ok(t.all.diff) ? SG(t.all.diff, 1) : null), sub: (t) => (t.l5 && ok(t.l5.diff) ? "letzte 5: " + SG(t.l5.diff, 1) : null) },
    { id: "tot", label: "Gesamtpunkte pro Spiel", dir: null, num: (t) => t.all && t.all.tot, txt: (t) => d1(t.all && t.all.tot), sub: (t) => (t.l5 && ok(t.l5.tot) ? "letzte 5: " + d1(t.l5.tot) : null) },
    { id: "home", label: "Heimspiele: Bilanz, Punkte", dir: "hi", num: (t) => (t.home && ok(t.home.pf) ? t.home.pf - t.home.pa : null), txt: (t) => (t.home ? `${rec(t.home)} · ${d1(t.home.pf)}:${d1(t.home.pa)}` : null), rel: "h" },
    { id: "away", label: "Auswärtsspiele: Bilanz, Punkte", dir: "hi", num: (t) => (t.away && ok(t.away.pf) ? t.away.pf - t.away.pa : null), txt: (t) => (t.away ? `${rec(t.away)} · ${d1(t.away.pf)}:${d1(t.away.pa)}` : null), rel: "a" },
  ] },
  { id: "off", title: "Offense", rows: [
    { id: "py", label: "Pass-Yards pro Spiel", dir: "hi", num: (t) => t.yds && t.yds.pass_, txt: (t) => d1(t.yds && t.yds.pass_) },
    { id: "ry", label: "Lauf-Yards pro Spiel", dir: "hi", num: (t) => t.yds && t.yds.rush, txt: (t) => d1(t.yds && t.yds.rush) },
    { id: "ty", label: "Gesamt-Yards pro Spiel", dir: "hi", num: (t) => t.yds && t.yds.tot, txt: (t) => d1(t.yds && t.yds.tot) },
    { id: "epao", label: "EPA/Play", dir: "hi", num: (t) => t.pbp && t.pbp.epa_o, txt: (t) => e2(t.pbp && t.pbp.epa_o) },
    { id: "sro", label: "Success Rate", dir: "hi", num: (t) => t.pbp && t.pbp.sr_o, txt: (t) => pc(t.pbp && t.pbp.sr_o) },
    { id: "t3o", label: "3rd-Down-Quote", dir: "hi", num: (t) => t.pbp && t.pbp.third_o, txt: (t) => pc(t.pbp && t.pbp.third_o) },
    { id: "rzo", label: "Red-Zone-TD-Quote", dir: "hi", num: (t) => t.pbp && t.pbp.rz_o, txt: (t) => pc(t.pbp && t.pbp.rz_o) },
    { id: "skt", label: "Sacks hingenommen pro Spiel", dir: "lo", num: (t) => t.sacks && t.sacks.taken, txt: (t) => d1(t.sacks && t.sacks.taken) },
  ] },
  { id: "def", title: "Defense (zugelassen)", rows: [
    { id: "pya", label: "Pass-Yards zugelassen", dir: "lo", num: (t) => t.yds && t.yds.pass_a, txt: (t) => d1(t.yds && t.yds.pass_a) },
    { id: "rya", label: "Lauf-Yards zugelassen", dir: "lo", num: (t) => t.yds && t.yds.rush_a, txt: (t) => d1(t.yds && t.yds.rush_a) },
    { id: "tya", label: "Gesamt-Yards zugelassen", dir: "lo", num: (t) => t.yds && t.yds.tot_a, txt: (t) => d1(t.yds && t.yds.tot_a) },
    { id: "epad", label: "EPA/Play zugelassen", dir: "lo", num: (t) => t.pbp && t.pbp.epa_d, txt: (t) => e2(t.pbp && t.pbp.epa_d) },
    { id: "srd", label: "Success Rate zugelassen", dir: "lo", num: (t) => t.pbp && t.pbp.sr_d, txt: (t) => pc(t.pbp && t.pbp.sr_d) },
    { id: "t3d", label: "3rd-Down-Quote zugelassen", dir: "lo", num: (t) => t.pbp && t.pbp.third_d, txt: (t) => pc(t.pbp && t.pbp.third_d) },
    { id: "rzd", label: "Red-Zone-TD-Quote zugelassen", dir: "lo", num: (t) => t.pbp && t.pbp.rz_d, txt: (t) => pc(t.pbp && t.pbp.rz_d) },
    { id: "skm", label: "Sacks pro Spiel", dir: "hi", num: (t) => t.sacks && t.sacks.made, txt: (t) => d1(t.sacks && t.sacks.made) },
  ] },
  { id: "to", title: "Turnover und Disziplin", rows: [
    { id: "give", label: "Ballverluste pro Spiel", dir: "lo", num: (t) => t.to && t.to.give, txt: (t) => d1(t.to && t.to.give) },
    { id: "take", label: "Ballgewinne pro Spiel", dir: "hi", num: (t) => t.to && t.to.take, txt: (t) => d1(t.to && t.to.take) },
    { id: "todiff", label: "Turnover-Differenz (Saison)", dir: "hi", num: (t) => t.to && t.to.diff, txt: (t) => (t.to && ok(t.to.diff) ? SG(t.to.diff, 0) : null) },
    { id: "pen", label: "Strafen pro Spiel", dir: "lo", num: (t) => t.pen && t.pen.n, txt: (t) => d1(t.pen && t.pen.n), sub: (t) => (t.pen && ok(t.pen.yds) ? d1(t.pen.yds) + " Yards" : null) },
    { id: "top", label: "Ballbesitz (Min. pro Spiel)", dir: "hi", num: (t) => t.pbp && t.pbp.top, txt: (t) => d1(t.pbp && t.pbp.top) },
  ] },
];

/** Teamdaten aller Teams: Pipeline-Daten über dem Snapshot-Fallback (Elo, Punkteschnitt je Spiel aus NFL_PRE). */
export function mergeTeams(nflTeam, presets) {
  const out = {}; for (const p of presets || []) { out[p.t] = { elo: p.elo }; if (p.n > 0 && ok(p.pf) && ok(p.pa)) out[p.t].all = { g: p.n, pf: p.pf, pa: p.pa, diff: Math.round((p.pf - p.pa) * 10) / 10, tot: Math.round((p.pf + p.pa) * 10) / 10 }; }
  if (nflTeam && nflTeam.teams) for (const [t, v] of Object.entries(nflTeam.teams)) out[t] = { ...(out[t] || {}), ...v };
  return out;
}
/** Rang (1 = beste) über alle Teams mit Wert; gleiche Werte teilen sich den Rang. */
export function rankOf(teams, get, dir, team) {
  if (!dir) return null; const vals = []; for (const [k, t] of Object.entries(teams)) { const v = get(t); if (ok(v)) vals.push([k, Math.round(v * 1e6) / 1e6]); } const me = vals.find((x) => x[0] === team); if (!me) return null;
  const better = vals.filter((x) => (dir === "hi" ? x[1] > me[1] : x[1] < me[1])).length; return [better + 1, vals.length];
}
const adv = (dir, a, b, dp) => { if (!dir || !ok(a) || !ok(b)) return null; const f = 10 ** dp, x = Math.round(a * f), y = Math.round(b * f); if (x === y) return null; return (dir === "hi" ? x > y : x < y) ? 1 : 2; };

/** Vergleichsmodell. a = Gastteam, h = Heimteam. ctx: {rest:{h,a}, qb:{h,a}, inj:{h,a}} */
export function buildCompare(teams, h, a, ctx = {}) {
  const th = teams[h] || {}, ta = teams[a] || {}; let n = 0, advH = 0, advA = 0;
  const groups = GROUPS.map((gr) => ({ id: gr.id, title: gr.title, rows: gr.rows.map((r) => {
    const ch = r.ctx && ctx[r.ctx] ? ctx[r.ctx].h : undefined, ca = r.ctx && ctx[r.ctx] ? ctx[r.ctx].a : undefined;
    const side = (t, c, key) => { const v = r.num ? r.num(t, c) : null; const txt = r.txt(t, c); return { txt, sub: r.sub ? r.sub(t, c) : null, rank: r.dir && r.num && !r.ctx ? rankOf(teams, (x) => r.num(x), r.dir, key) : null, num: ok(v) ? v : null }; };
    const H = side(th, ch, h), A = side(ta, ca, a);
    const dp = r.id === "epao" || r.id === "epad" ? 2 : r.id === "rec" || r.id === "ats" ? 3 : 1; const w = adv(r.dir, H.num, A.num, dp); // 1 = Heim vorn, 2 = Gast vorn
    const lead = w === 1 ? "h" : w === 2 ? "a" : null; if (H.txt !== null || A.txt !== null) n++; if (lead === "h") advH++; if (lead === "a") advA++;
    return { id: r.id, label: r.label, h: H, a: A, lead, form: !!r.form, rel: r.rel || null };
  }).filter((r) => r.h.txt !== null || r.a.txt !== null) })).filter((g) => g.rows.length);
  return { h, a, groups, n, advH, advA };
}
/** Erwartete Teampunkte aus Heimmarge m (Heim − Gast) und Total t. Markt: Spread mk (Heimspread, negativ = Heim favorisiert) und Marktotal. */
export function expectedPoints({ mg, exp, mgRaw, expRaw, mk, tot }) {
  const pts = (m, t) => (ok(m) && ok(t) ? { h: (t + m) / 2, a: (t - m) / 2 } : null);
  return { model: pts(mg, exp), raw: ok(mgRaw) ? pts(mgRaw, expRaw) : null, market: ok(mk) && ok(tot) ? pts(-mk, tot) : null };
}
/** Head-to-Head aus Sicht der beiden Teams (Liste neueste zuerst). */
export function h2hSummary(list, h, a) {
  if (!list || !list.length) return null; let wh = 0, wa = 0, t = 0, mh = 0; for (const g of list) { const hh = g.h === h ? g.hs : g.as_, aa = g.h === h ? g.as_ : g.hs; if (hh > aa) wh++; else if (aa > hh) wa++; else t++; mh += hh - aa; }
  return { n: list.length, wh, wa, t, avgMarginH: mh / list.length, list };
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const formChips = (f) => (f ? [...f].map((c) => `<i class="fc ${c === "W" ? "w" : c === "L" ? "l" : "t"}">${c === "W" ? "S" : c === "L" ? "N" : "U"}</i>`).join("") : "–");
const cell = (s, cls, form) => `<div class="cv ${cls}"><b>${form ? formChips(s.txt) : s.txt === null ? "–" : esc(s.txt)}</b>${s.sub || s.rank ? `<small>${[s.rank ? `#${s.rank[0]} von ${s.rank[1]}` : null, s.sub].filter(Boolean).map(esc).join(" · ")}</small>` : ""}</div>`;
/** HTML (handytauglich: Gast links, Heim rechts, Vorteil grün). names: {h, a} Kurznamen. */
export function compareHtml(cmp, o) {
  const { names, exp, qb, inj, h2h, meta } = o; const row = (r) => `<div class="cmp-row${r.rel ? " rel-" + r.rel : ""}">${cell(r.a, r.lead === "a" ? "adv" : "", r.form)}<div class="cl">${esc(r.label)}</div>${cell(r.h, r.lead === "h" ? "adv" : "", r.form)}</div>`;
  const pt = (label, p) => (p ? `<div class="cmp-row">${`<div class="cv ${p.a > p.h ? "adv" : ""}"><b>${D(p.a, 1)}</b></div>`}<div class="cl">${esc(label)}</div>${`<div class="cv ${p.h > p.a ? "adv" : ""}"><b>${D(p.h, 1)}</b></div>`}</div>` : "");
  const expHtml = exp && (exp.model || exp.market) ? `<div class="cmp-grp"><h3>Erwartete Teampunkte</h3>${pt("Modell (mit Markt gemischt)", exp.model)}${pt("Markt (aus Spread und Total)", exp.market)}${pt("Reines Modell (ohne Markt)", exp.raw)}</div>` : "";
  const txtRow = (label, l, r) => (l || r ? `<div class="cmp-row"><div class="cv txt"><span>${esc(l || "–")}</span></div><div class="cl">${esc(label)}</div><div class="cv txt"><span>${esc(r || "–")}</span></div></div>` : "");
  const qbLine = (x) => (x && x.name ? `${x.name}${x.status ? " (" + x.status + ")" : ", keine Meldung"}` : null);
  const med = `<div class="cmp-grp"><h3>QB und Verletzungen</h3>${txtRow("QB1 (ESPN)", qbLine(qb && qb.a), qbLine(qb && qb.h))}${txtRow("Meldungen (ESPN)", inj && inj.a, inj && inj.h)}</div>`;
  const hs = h2h ? `<div class="cmp-grp"><h3>Direktvergleich</h3><p class="cmp-h2h"><b>${h2h.n} letzte Duelle:</b> ${esc(names.h)} ${h2h.wh}–${h2h.wa}${h2h.t ? "–" + h2h.t : ""} ${esc(names.a)} · Ø Marge ${esc(names.h)} ${SG(h2h.avgMarginH, 1)}</p><ul class="cmp-list">${h2h.list.map((g) => `<li>${esc(g.d)}${g.t !== "REG" ? " (Playoffs)" : ""}: ${esc(g.a)} ${g.as_} @ ${esc(g.h)} ${g.hs}</li>`).join("")}</ul></div>` : "";
  return `<div class="cmp"><div class="cmp-head"><b>${esc(names.a)}<small>Gast</small></b><span>Vorteil: ${cmp.advA} – ${cmp.advH}</span><b>${esc(names.h)}<small>Heim</small></b></div>${expHtml}${cmp.groups.map((g) => `<div class="cmp-grp"><h3>${esc(g.title)}</h3>${g.rows.map(row).join("")}</div>`).join("")}${med}${hs}<p class="hint">${esc(meta || "")}</p></div>`;
}
