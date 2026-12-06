// Live-Datenabruf (nur Quellen mit CORS) und Umrechnung ins Snapshot-Format.
// Reine Funktionen (parse*/build*) laufen in Browser und Node; fetch wird injiziert (Tests nutzen lokale Dateien).
export const BER = "Europe/Berlin", NY = "America/New_York";
export const LEAGUE_OF = { "eng.1": "E0", "eng.2": "E1", "eng.3": "E2", "eng.4": "E3", "sco.1": "SC0", "esp.1": "SP1", "esp.2": "SP2", "ita.1": "I1", "ita.2": "I2", "fra.1": "F1", "fra.2": "F2", "ned.1": "N1", "bel.1": "B1", "por.1": "P1", "tur.1": "T1", "gre.1": "G1" };
export const CUPS = { "eng.fa": "FA", "eng.league_cup": "LC", "esp.copa_del_rey": "CDR", "ita.coppa_italia": "CI", "fra.coupe_de_france": "CF", "uefa.champions": "CL", "uefa.europa": "EL", "uefa.europa.conf": "ECL" };
export const ST = { AL: "Alabama", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado", CT: "Connecticut", DE: "Delaware", FL: "Florida", GA: "Georgia", IL: "Illinois", IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana", MD: "Maryland", MA: "Massachusetts", MI: "Michigan", MN: "Minnesota", MO: "Missouri", NV: "Nevada", NJ: "New Jersey", NY: "New York", NC: "North Carolina", OH: "Ohio", OR: "Oregon", PA: "Pennsylvania", SC: "South Carolina", TN: "Tennessee", TX: "Texas", UT: "Utah", VA: "Virginia", WA: "Washington", WI: "Wisconsin", DC: "District of Columbia" };
const grp = (s) => (s.startsWith("uefa") ? "OU" : s.startsWith("eng") ? "AE" : s.startsWith("esp") ? "AS" : s.startsWith("ita") ? "AI" : "AF");

/* ---------- Zeit ---------- */
const DTF = new Map(); // Intl.DateTimeFormat ist teuer in der Erzeugung: je Zeitzone einmal anlegen
function parts(date, tz) { let f = DTF.get(tz); if (!f) { f = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }); DTF.set(tz, f); } const o = {}; for (const p of f.formatToParts(date)) o[p.type] = p.value; return o; }
export function tzOffsetMs(date, tz) { const p = parts(date, tz); return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(date.getTime() / 1000) * 1000; }
/** Ortszeit (YYYY-MM-DD, HH:MM) in tz -> Date (Instant) */
export function zonedToInstant(day, time, tz) { const [y, m, d] = day.split("-").map(Number); const [hh, mm] = time.split(":").map(Number); const guess = Date.UTC(y, m - 1, d, hh, mm); let t = guess - tzOffsetMs(new Date(guess), tz); t = guess - tzOffsetMs(new Date(t), tz); return new Date(t); }
export function berlinTs(date) { const p = parts(date, BER); return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`; }
export function berlinToday(now = new Date()) { const p = parts(now, BER); return `${p.year}-${p.month}-${p.day}`; }
export function addDays(iso, n) { return new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) + n * 864e5).toISOString().slice(0, 10); }
const WD = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];
/** Wochentag + Datum, z. B. „Sa 05.12.“ (ohne Heute/Morgen). */
export function dayName(iso) { return WD[new Date(iso + "T12:00:00Z").getUTCDay()] + " " + iso.slice(8, 10) + "." + iso.slice(5, 7) + "."; }
/** „Heute“ / „Morgen“ / „Sa 05.12.“ relativ zu today (YYYY-MM-DD, Berlin). */
export function dayLabel(iso, today) { if (iso === today) return "Heute"; if (iso === addDays(today, 1)) return "Morgen"; return dayName(iso); }
/** Berliner Kalendertag der Anstoßzeit. Snapshot-Zeiten („YYYY-MM-DD HH:MM“) sind bereits Berlin-Ortszeit;
 *  ISO-Zeiten mit Z/Offset und Date-Objekte werden nach Europe/Berlin umgerechnet. NFL nach Mitternacht zählt zum neuen Berliner Tag. */
const GD = new Map(); // Anstoßzeit-Text -> Berliner Tag (wird je Ansicht tausendfach gefragt)
export function gameDay(ts) {
  if (ts instanceof Date) return berlinToday(ts);
  if (typeof ts === "string") { let v = GD.get(ts); if (v === undefined) { v = gameDay0(ts); if (GD.size > 5000) GD.clear(); GD.set(ts, v); } return v; }
  return gameDay0(ts);
}
function gameDay0(ts) {
  const s = String(ts || "").trim(); if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const naive = s.match(/^(\d{4}-\d{2}-\d{2})[ T]\d{2}:\d{2}/); const tail = s.slice(10).replace(/^\.\d+/, "");
  if (naive && !/[zZ]$/.test(tail) && !/[+-]\d{2}:?\d{2}$/.test(tail)) return naive[1];
  const d = Date.parse(s); return isFinite(d) ? berlinToday(new Date(d)) : null;
}
/** Datumsauswahl: pick ist null/„today“ (Standard), „tomorrow“, „all“ oder ein Kalendertag.
 *  Ist „Heute“ leer, sprung zum nächsten Tag mit Spielen (jumped + Hinweis). Ein ausdrücklich gewählter leerer Tag bleibt stehen. */
export function resolvePickDay(today, days, pick) {
  const ds = (days || []).slice().sort();
  if (pick === "all") return { day: "all", all: true, jumped: false, hint: "" };
  const want = (!pick || pick === "today") ? today : pick === "tomorrow" ? addDays(today, 1) : pick;
  if (ds.includes(want)) return { day: want, all: false, jumped: false, hint: "" };
  const isDefault = !pick || pick === "today" || pick === today;
  if (isDefault) {
    const next = ds.find((d) => d > today) || ds[0] || null;
    if (next) return { day: next, all: false, jumped: true, hint: "Heute keine Spiele – gezeigt wird " + dayName(next) };
    return { day: today, all: false, jumped: false, hint: "Heute keine Spiele." };
  }
  return { day: want, all: false, jumped: false, hint: "An diesem Tag stehen keine Spiele im Plan." };
}
export function windowOf(now = new Date()) { const t = berlinToday(now); return { from: t + " 00:00", to: addDays(t, 7) + " 00:00", today: t }; }

/* ---------- CSV ---------- */
export function parseCsv(text) {
  const t = text.replace(/^\uFEFF/, ""); const rows = []; let row = [], cell = "", q = false;
  for (let i = 0; i < t.length; i++) { const c = t[i];
    if (q) { if (c === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true; else if (c === ",") { row.push(cell); cell = ""; } else if (c === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; } else if (c !== "\r") cell += c; }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  const head = rows.shift() || []; return rows.filter((r) => r.length > 1).map((r) => { const o = {}; head.forEach((h, i) => { o[h] = r[i] === undefined ? "" : r[i]; }); return o; });
}

/* ---------- Fußball ---------- */
export function ratedSet(FB_T) { const s = new Set(); FB_T.forEach((t) => s.add(t[0] + "|" + t[1])); return s; }
/** OpenLigaDB-Antwort (Array) -> Fixtures; comp = 'DFB' | 'BL1' | 'BL2' | 'BL3' */
export function fixturesFromOpenLiga(json, comp, rated, win) {
  const out = [], unmapped = [];
  const key = (n) => { n = n.trim(); for (const lg of ["BL1", "BL2", "BL3"]) if (rated.has(lg + "|" + n)) return lg + "|" + n; return "AM|" + n; };
  for (const m of json) {
    if (m.matchIsFinished) continue; const ts = String(m.matchDateTime).replace("T", " ").slice(0, 16);
    if (!(ts >= win.from && ts < win.to)) continue;
    let h, a; if (comp === "DFB") { h = key(m.team1.teamName); a = key(m.team2.teamName); } else { h = comp + "|" + m.team1.teamName.trim(); a = comp + "|" + m.team2.teamName.trim(); [h, a].forEach((x) => { if (!rated.has(x)) unmapped.push(x); }); }
    out.push([ts, comp, h, a, "", comp === "DFB" ? (m.group && m.group.groupName) || "" : ""]);
  }
  return { fix: out, unmapped };
}
/** ESPN-Soccer-Scoreboard -> Fixtures. seen: Set gegen Doppelte (comp|h|a) */
export function fixturesFromEspn(json, slug, espnMap, win, seen = new Set()) {
  const comp = LEAGUE_OF[slug] || CUPS[slug]; const out = [], unmapped = [];
  for (const e of json.events || []) {
    const st = e.status.type; if (st.completed || !(st.state === "pre" || st.state === "in")) continue;
    const ts = berlinTs(new Date(e.date)); if (!(ts >= win.from && ts < win.to)) continue;
    const c = e.competitions[0].competitors; const H = c.find((x) => x.homeAway === "home").team.displayName, A = c.find((x) => x.homeAway === "away").team.displayName;
    const key = (n) => { const v = espnMap[slug + "|" + n]; if (v) return v[0] + "|" + v[1]; if (LEAGUE_OF[slug]) unmapped.push(slug + "|" + n); return grp(slug) + "|" + n; };
    const h = key(H), a = key(A); const k = comp + "|" + h + "|" + a; if (seen.has(k)) continue; seen.add(k); out.push([ts, comp, h, a, "", ""]);
  }
  return { fix: out, unmapped };
}
/** Abgeschlossene OpenLigaDB-Spiele ab Datum since -> Ergebnisse. Mit Verlängerung/Elfmeterschießen: et = true (nach 90 Minuten stand es unentschieden),
 *  pen = [Heim, Gast] beim Elfmeterschießen, adv = 'h' | 'a' (wer weiterkommt). hg/ag = Endstand inkl. Verlängerung. */
export function resultsFromOpenLiga(json, comp, rated, since) {
  const out = []; const key = (n) => { n = n.trim(); for (const lg of ["BL1", "BL2", "BL3"]) if (rated.has(lg + "|" + n)) return lg + "|" + n; return "AM|" + n; };
  for (const m of json) {
    if (!m.matchIsFinished) continue; const ts = String(m.matchDateTime).replace("T", " ").slice(0, 16); if (ts.slice(0, 10) < since) continue;
    const rs = m.matchResults || []; const r2 = rs.find((r) => r.resultTypeID === 2), r3 = rs.find((r) => r.resultTypeID === 3), r5 = rs.find((r) => r.resultTypeID === 5); const fin = r3 || r2; if (!fin) continue;
    const h = comp === "DFB" ? key(m.team1.teamName) : comp + "|" + m.team1.teamName.trim(), a = comp === "DFB" ? key(m.team2.teamName) : comp + "|" + m.team2.teamName.trim();
    const o = { sp: "fb", ts, comp, h, a, hg: fin.pointsTeam1, ag: fin.pointsTeam2, src: "OpenLigaDB" };
    if (r3 || r5) { o.et = true; o.pen = r5 ? [r5.pointsTeam1, r5.pointsTeam2] : null; const d = r5 ? r5.pointsTeam1 - r5.pointsTeam2 : fin.pointsTeam1 - fin.pointsTeam2; o.adv = d > 0 ? "h" : d < 0 ? "a" : null; }
    out.push(o);
  }
  return out;
}
/** Abgeschlossene ESPN-Soccer-Spiele ab Datum since. Verlängerung (AET) und Elfmeterschießen (PEN) werden erkannt (et, pen, adv wie oben). */
export function resultsFromEspn(json, slug, espnMap, since) {
  const comp = LEAGUE_OF[slug] || CUPS[slug]; const out = [];
  for (const e of json.events || []) {
    const st = e.status.type; const nm = st.name || ""; if (!st.completed) continue; const ts = berlinTs(new Date(e.date)); if (ts.slice(0, 10) < since) continue; const c = e.competitions[0].competitors; const H = c.find((x) => x.homeAway === "home"), A = c.find((x) => x.homeAway === "away");
    const key = (n) => { const v = espnMap[slug + "|" + n]; if (v) return v[0] + "|" + v[1]; return grp(slug) + "|" + n; }; const hg = parseInt(H.score, 10), ag = parseInt(A.score, 10); if (!isFinite(hg) || !isFinite(ag)) continue;
    const o = { sp: "fb", ts, comp, h: key(H.team.displayName), a: key(A.team.displayName), hg, ag, src: "ESPN" };
    const pens = /PEN|SHOOTOUT/i.test(nm) || /Pens/i.test(st.shortDetail || ""), aet = /AET|EXTRA/i.test(nm) || /AET/i.test(st.shortDetail || "");
    if (pens || aet) { o.et = true; o.pen = pens && H.shootoutScore !== undefined ? [Number(H.shootoutScore), Number(A.shootoutScore)] : null; o.adv = H.winner ? "h" : A.winner ? "a" : null; }
    out.push(o);
  }
  return out;
}
export function resultsFromNfl(rowsAll, since) { return rowsAll.filter((r) => r.day >= since).map((r) => ({ sp: "nfl", ts: r.day, comp: "NFL", h: r.h, a: r.a, hg: r.hs, ag: r.as, src: "nflverse" })); }
export function sortFix(fix) { return fix.slice().sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : x[1] < y[1] ? -1 : x[1] > y[1] ? 1 : x[2] < y[2] ? -1 : x[2] > y[2] ? 1 : 0)); }
/** Quoten aus dem Snapshot (football-data, nicht live abrufbar) auf Live-Fixtures übertragen; Overrides = Import */
export function attachOdds(fix, snapFix, overrides = {}) {
  const idx = {}; snapFix.forEach((f) => { if (f[4]) idx[f[1] + "|" + f[2] + "|" + f[3]] = f[4]; });
  return fix.map((f) => { const k = f[1] + "|" + f[2] + "|" + f[3]; const o = overrides[k] || (f[4] ? f[4] : idx[k] || ""); return [f[0], f[1], f[2], f[3], o, f[5]]; });
}
/** Zusammenführen: Live-Fixtures ersetzen die Snapshot-Spiele der Wettbewerbe, deren Quelle geantwortet hat. */
export function mergeFix(snapFix, liveFix, liveComps, win, nowTs) {
  const keep = snapFix.filter((f) => !liveComps.has(f[1]) && f[0] >= win.from && f[0] < win.to);
  return sortFix(keep.concat(liveFix));
}

/* ---------- NFL ---------- */
const base0 = Date.UTC(2025, 8, 1) / 864e5;
export function espnNflEvents(jsonList, byName) {
  const m = new Map();
  for (const d of jsonList) for (const e of d.events || []) {
    const c = e.competitions[0], cs = c.competitors; const H = cs.find((x) => x.homeAway === "home"), A = cs.find((x) => x.homeAway === "away");
    const h = byName[H.team.displayName], a = byName[A.team.displayName]; if (!h || !a) continue; const v = c.venue || {}; const done = !!e.status.type.completed;
    m.set(h + "|" + a, { date: e.date, done, hs: done ? parseInt(H.score || "0", 10) : null, as: done ? parseInt(A.score || "0", 10) : null, venue: v.fullName, city: (v.address || {}).city, state: (v.address || {}).state, indoor: v.indoor });
  }
  return m;
}
export function nflSeason(G, now) { const lim = addDays(berlinToday(now), 60); return Math.max(...G.filter((g) => g.gameday <= lim).map((g) => +g.season)); }
function kick(g) { if (!g.gametime) return null; return zonedToInstant(g.gameday, g.gametime, NY); }
/** nflverse games.csv (Text) + ESPN-Events -> Ergebnisse, Spielplan (7 Tage), Punkteschnitt */
export function buildNfl(gamesCsv, espn, now = new Date()) {
  const G = parseCsv(gamesCsv); const season = nflSeason(G, now); const win = windowOf(now);
  const rows = []; let extra = 0;
  for (const g of G) {
    if (+g.season < 2025) continue; let hs = g.home_score, as = g.away_score;
    if (hs === "") { const e = espn.get(g.home_team + "|" + g.away_team); if (e && e.done && e.hs !== null) { hs = String(e.hs); as = String(e.as); extra++; } else continue; }
    if (g.spread_line === "") continue;
    rows.push({ d: Math.round(Date.UTC(+g.gameday.slice(0, 4), +g.gameday.slice(5, 7) - 1, +g.gameday.slice(8, 10)) / 864e5 - base0), h: g.home_team, a: g.away_team, hs: +hs, as: +as, sp: -parseFloat(g.spread_line), season: g.season, day: g.gameday, type: g.game_type });
  }
  rows.sort((x, y) => x.d - y.d);
  const reg = rows.filter((r) => r.type === "REG");
  const fix = [];
  for (const g of G) {
    if (+g.season !== season || g.home_score !== "") continue; const e = espn.get(g.home_team + "|" + g.away_team); if (e && e.done) continue;
    const t = kick(g); if (!t) continue; const ts = berlinTs(t); if (!(ts >= win.from && ts < win.to)) continue;
    const sp = g.spread_line; const spv = sp === "" ? null : -parseFloat(sp);
    fix.push([ts, g.away_team, g.home_team, spv === 0 ? 0 : spv, g.total_line ? parseFloat(g.total_line) : null, g.away_rest, g.home_rest, g.roof, g.div_game, (g.game_type || "REG") + (g.location === "Neutral" ? "*" : "")]);
  }
  fix.sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0));
  const ppg = {};
  for (const r of reg) { if (r.season !== String(season)) continue; for (const [t, f, a] of [[r.h, r.hs, r.as], [r.a, r.as, r.hs]]) { const x = ppg[t] || (ppg[t] = [0, 0, 0]); x[0]++; x[1] += f; x[2] += a; } }
  const q = (pf, n) => (Math.floor((20 * pf + n) / (2 * n)) / 10).toFixed(1);
  const ppgOut = {}; for (const t of Object.keys(ppg)) ppgOut[t] = [ppg[t][0], q(ppg[t][1], ppg[t][0]), q(ppg[t][2], ppg[t][0])];
  const lastRes = rows.length ? rows.reduce((m, r) => (r.day > m ? r.day : m), "") : "";
  return { rowsAll: rows, season, fix, ppg: ppgOut, extra, lastRes, G };
}
export function eloInput(rowsAll) { return rowsAll.map((r) => ({ day: base0 + r.d, h: r.h, a: r.a, hg: r.hs, ag: r.as, odds: [r.sp] })); }
export function parseStart(s) { const o = {}; s.split(",").forEach((x) => { const p = x.split(":"); o[p[0]] = +p[1]; }); return o; }
export function presetString(ratings, ppg) { return Object.keys(ratings).sort().map((t) => (ppg[t] ? `${t}:${Math.round(ratings[t])}:${ppg[t][0]}:${ppg[t][1]}:${ppg[t][2]}` : null)).filter(Boolean).join(" "); }
/** Offene Spielwoche: erste Woche mit offenem Spiel (für ESPN-Wochenabruf) */
export function openWeeks(G, season) { return [...new Set(G.filter((g) => +g.season === season && g.game_type === "REG" && g.home_score === "").map((g) => +g.week))].sort((a, b) => a - b); }
export function hasOpenPost(G, season) { return G.some((g) => g.game_type !== "REG" && +g.season === season && g.home_score === ""); }
/** ESPN-Injuries -> Text je Team (nur Teams mit Spiel im Fenster) */
export function injuriesFromEspn(d, byName, teams) {
  const inj = {};
  for (const tm of d.injuries || []) {
    const code = byName[tm.displayName]; if (!code || !teams.has(code)) continue; const cnt = {}; const qb = [];
    for (const i of tm.injuries || []) { const s = i.status; const a = i.athlete || {}; let pos = a.position; pos = pos && typeof pos === "object" ? pos.abbreviation : pos;
      if (["Out", "Doubtful", "Questionable", "Injured Reserve", "Suspension"].includes(s)) { cnt[s] = (cnt[s] || 0) + 1; if (pos === "QB") qb.push(`${a.displayName} (${s})`); } }
    const p = []; if (qb.length) p.push("QB: " + qb.join(", ")); p.push(`Out ${cnt.Out || 0}, Doubtful ${cnt.Doubtful || 0}, Questionable ${cnt.Questionable || 0}, IR ${cnt["Injured Reserve"] || 0}`); inj[code] = p.join("; ");
  }
  return inj;
}
/** Wettervorhersage (Open-Meteo, UTC-Stunden) -> [Wind mph, Temp °F, Regen 0-2, mm/h] für den Anstoß (Berlin-Zeit ts) */
export function weatherFromForecast(f, ts) {
  if (!f || !f.hourly) return null; const ko = zonedToInstant(ts.slice(0, 10), ts.slice(11, 16), BER).getTime(); const H = f.hourly;
  const idx = []; H.time.forEach((x, i) => { const t = Date.parse(x + ":00Z"); if (t >= ko - 30 * 60e3 && t < ko + 210 * 60e3) idx.push(i); });
  if (idx.length < 3) return null; const m = (k) => idx.reduce((s, i) => s + (H[k][i] || 0), 0) / idx.length;
  const wind = m("wind_speed_10m"), temp = m("temperature_2m"), pr = m("precipitation"), sn = m("snowfall"); const rain = pr > 2.0 || sn >= 0.5 ? 2 : pr >= 0.2 ? 1 : 0;
  return [Math.round(wind), Math.round(temp), rain, Math.round(pr * 10) / 10];
}

/* ---------- Abruf ---------- */
async function getJson(fetchFn, url, ms = 25000) { const ac = typeof AbortController !== "undefined" ? new AbortController() : null; const t = ac ? setTimeout(() => ac.abort(), ms) : null; try { const r = await fetchFn(url, ac ? { signal: ac.signal } : undefined); if (!r.ok) throw new Error("HTTP " + r.status); return await r.json(); } finally { if (t) clearTimeout(t); } }
async function getText(fetchFn, url, ms = 40000) { const ac = typeof AbortController !== "undefined" ? new AbortController() : null; const t = ac ? setTimeout(() => ac.abort(), ms) : null; try { const r = await fetchFn(url, ac ? { signal: ac.signal } : undefined); if (!r.ok) throw new Error("HTTP " + r.status); return await r.text(); } finally { if (t) clearTimeout(t); } }
async function pool(items, n, fn) { const res = new Array(items.length); let i = 0; await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; res[k] = await fn(items[k], k); } })); return res; }
const monthsOf = (win) => { const a = win.from.slice(0, 7).replace("-", ""), b = win.to.slice(0, 7).replace("-", ""); return a === b ? [a] : [a, b]; };

/**
 * Kompletter Live-Lauf. ctx: { fetchFn, snapshot, now, overrides?, progress? }
 * Rückgabe: { fetchedAt, status: [{id,name,ok,note,n,ms}], fix?, nfl?: {fix, pre, wx, inj, ...} } – fehlende Teile = Quelle nicht erreichbar, Snapshot bleibt.
 */
export async function liveUpdate(ctx) {
  const { fetchFn, snapshot: S, now = new Date(), progress = () => {} } = ctx; const win = windowOf(now); const status = []; const rated = ratedSet(S.FB_T);
  const rec = async (id, name, fn) => { const t0 = Date.now(); try { const v = await fn(); status.push({ id, name, ok: true, n: v && v.n !== undefined ? v.n : 0, note: (v && v.note) || "", ms: Date.now() - t0 }); progress(status.slice()); return v; } catch (e) { status.push({ id, name, ok: false, n: 0, note: String((e && e.message) || e).slice(0, 120), ms: Date.now() - t0 }); progress(status.slice()); return null; } };
  const out = { fetchedAt: new Date().toISOString(), win, status, results: [] }; const since = addDays(win.today, -45);
  // 1) OpenLigaDB
  const olComps = ["DFB", "BL1", "BL2", "BL3"]; const olRes = {};
  await pool(olComps, 4, async (c) => { const season = String(+win.today.slice(0, 4) - (+win.today.slice(5, 7) < 7 ? 1 : 0)); const v = await rec("oldb_" + c, "OpenLigaDB " + c, async () => { const j = await getJson(fetchFn, `https://api.openligadb.de/getmatchdata/${c.toLowerCase()}/${season}`); const r = fixturesFromOpenLiga(j, c, rated, win); out.results.push(...resultsFromOpenLiga(j, c, rated, since)); return { ...r, n: r.fix.length }; }); if (v) olRes[c] = v; });
  // 2) ESPN Fußball
  const slugs = Object.keys(LEAGUE_OF).concat(Object.keys(CUPS)); const espnRes = {}; const jobs = []; slugs.forEach((s) => monthsOf(win).forEach((m) => jobs.push([s, m])));
  const bySlug = {};
  await pool(jobs, 6, async ([s, m]) => { const v = await rec("espn_" + s + "_" + m, "ESPN " + s + " " + m, async () => { const j = await getJson(fetchFn, `https://site.api.espn.com/apis/site/v2/sports/soccer/${s}/scoreboard?dates=${m}&limit=500`); (bySlug[s] = bySlug[s] || []).push(j); return { n: (j.events || []).length }; }); if (v) espnRes[s + m] = true; });
  const seen = new Set(); const espnFix = []; const unm = []; const espnComps = new Set();
  for (const s of slugs) { if (!bySlug[s]) continue; espnComps.add(LEAGUE_OF[s] || CUPS[s]); for (const j of bySlug[s]) { const r = fixturesFromEspn(j, s, S.espnMap || {}, win, seen); espnFix.push(...r.fix); unm.push(...r.unmapped); out.results.push(...resultsFromEspn(j, s, S.espnMap || {}, since)); } }
  const liveComps = new Set(Object.keys(olRes)); espnComps.forEach((c) => liveComps.add(c));
  if (liveComps.size) { const lf = []; Object.values(olRes).forEach((r) => lf.push(...r.fix)); lf.push(...espnFix); out.fix = attachOdds(mergeFix(S.FB_FIX, lf, liveComps, win), S.FB_FIX, ctx.overrides || {}); out.liveComps = [...liveComps]; out.unmapped = [...new Set(unm)]; }
  // 3) NFL
  const names = S.NFL_NAMES; const byName = {}; Object.keys(names).forEach((k) => { byName[names[k]] = k; });
  const csv = await rec("nflverse", "nflverse games.csv", async () => { const t = await getText(fetchFn, "https://raw.githubusercontent.com/nflverse/nfldata/master/data/games.csv"); if (t.split("\n").length < 100) throw new Error("zu kurz"); return { text: t, n: t.split("\n").length - 1 }; });
  if (csv) {
    const G0 = parseCsv(csv.text); const season = nflSeason(G0, now); const weeks = openWeeks(G0, season); const w0 = weeks.length ? weeks[0] : 18; const evs = [];
    await pool([w0 - 1, w0, w0 + 1].filter((w) => w >= 1 && w <= 18), 3, async (w) => { const v = await rec("espn_nfl_w" + w, "ESPN NFL Woche " + w, async () => { const j = await getJson(fetchFn, `https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard?dates=${season}&seasontype=2&week=${w}`); evs[w] = j; return { n: (j.events || []).length }; }); return v; });
    if (hasOpenPost(G0, season)) await rec("espn_nfl_post", "ESPN NFL Playoffs", async () => { const j = await getJson(fetchFn, `https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard?dates=${season}&seasontype=3`); evs[99] = j; return { n: (j.events || []).length }; });
    const espn = espnNflEvents(evs.filter(Boolean), byName); const nf = buildNfl(csv.text, espn, now); out.results.push(...resultsFromNfl(nf.rowsAll, since));
    const { runElo } = ctx.model; const start = parseStart(S.NFL_START);
    const { rating } = runElo(eloInput(nf.rowsAll), { k: 20, hfa: 1.9, epp: 25, regress: 1 / 3, sd: 13.5, mov: true }, start);
    const preOld = {}; S.NFL_PRE.split(" ").forEach((s) => { const p = s.split(":"); preOld[p[0]] = p; });
    const ppg = { ...nf.ppg }; Object.keys(rating).forEach((t) => { if (!ppg[t] && preOld[t]) ppg[t] = [preOld[t][2], preOld[t][3], preOld[t][4]]; });
    const nfl = { fix: nf.fix, pre: presetString(rating, ppg), season, lastRes: nf.lastRes, extra: nf.extra, wx: {}, inj: null, weeks: [w0 - 1, w0, w0 + 1] };
    // Verletzungen
    const teams = new Set(); nf.fix.forEach((f) => { teams.add(f[1]); teams.add(f[2]); });
    const ij = await rec("espn_inj", "ESPN NFL Verletzungen", async () => { const j = await getJson(fetchFn, "https://site.api.espn.com/apis/site/v2/sports/football/nfl/injuries"); const r = injuriesFromEspn(j, byName, teams); return { r, n: Object.keys(r).length }; });
    if (ij) nfl.inj = ij.r;
    // Wetter (nur Freiluft, Stadt eindeutig)
    const wxGames = nf.fix.filter((f) => f[7] === "outdoors"); const geo = {};
    await pool(wxGames, 3, async (f) => { const info = espn.get(f[2] + "|" + f[1]); const key = f[0] + "|" + f[2];
      if (!info || !info.city || !ST[info.state]) return; const ck = info.city + "," + info.state;
      try { if (!(ck in geo)) { const g = await getJson(fetchFn, "https://geocoding-api.open-meteo.com/v1/search?name=" + encodeURIComponent(info.city) + "&count=10&language=en&format=json&countryCode=US"); const c = (g.results || []).filter((x) => x.admin1 === ST[info.state]); geo[ck] = c.length ? c.reduce((m, x) => ((x.population || 0) > (m.population || 0) ? x : m)) : null; }
        const gg = geo[ck]; if (!gg) return;
        const fc = await getJson(fetchFn, `https://api.open-meteo.com/v1/forecast?latitude=${gg.latitude}&longitude=${gg.longitude}&hourly=temperature_2m,wind_speed_10m,precipitation,snowfall&temperature_unit=fahrenheit&wind_speed_unit=mph&timezone=UTC&forecast_days=10`);
        const w = weatherFromForecast(fc, f[0]); if (w) nfl.wx[key] = w; } catch (e) { /* Wetter ist optional */ } });
    status.push({ id: "openmeteo", name: "Open-Meteo Wetter", ok: wxGames.length === 0 || Object.keys(nfl.wx).length > 0, n: Object.keys(nfl.wx).length, note: Object.keys(nfl.wx).length + " von " + wxGames.length + " Freiluftspielen", ms: 0 }); progress(status.slice());
    out.nfl = nfl;
  }
  return out;
}
