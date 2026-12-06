// Automatische Faktor-Herleitung (reine Funktionen, ohne DOM): wird von der Pipeline (pipeline/auto/run.mjs) und den Tests benutzt.
// Alle Zeiten Europe/Berlin als "YYYY-MM-DD HH:MM". Mannschaftsschlüssel wie im Modell: "LIGA|Name".
import { parseCsv } from "./live.js";
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)); const r2 = (x) => Math.round(x * 100) / 100;
export const dayNum = (ts) => Date.UTC(+ts.slice(0, 4), +ts.slice(5, 7) - 1, +ts.slice(8, 10)) / 864e5;

/* ---------- Geografie ---------- */
export function haversine(la1, lo1, la2, lo2) { const R = 6371, t = Math.PI / 180, dLa = (la2 - la1) * t, dLo = (lo2 - lo1) * t; const a = Math.sin(dLa / 2) ** 2 + Math.cos(la1 * t) * Math.cos(la2 * t) * Math.sin(dLo / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(a)); }

/* ---------- Spielhistorie aus den Rohdaten ---------- */
/** football-data-CSV (Saison) -> Spiele. Nur Zeilen mit Ergebnis. Datum dd/mm/yy(yy), Zeit ist britische Ortszeit (nur zur Sortierung). */
export function matchesFromFd(text, div) {
  const out = []; for (const r of parseCsv(text)) {
    if (r.FTHG === "" || r.FTHG === undefined || !r.Date) continue; const d = r.Date.split("/"); const y = d[2].length === 2 ? "20" + d[2] : d[2]; const day = `${y}-${d[1].padStart(2, "0")}-${d[0].padStart(2, "0")}`;
    out.push({ day, ts: day + " " + (r.Time || "12:00").slice(0, 5), comp: div, h: div + "|" + r.HomeTeam, a: div + "|" + r.AwayTeam, hg: +r.FTHG, ag: +r.FTAG, src: "football-data" });
  } return out;
}
let BPF = null; // Formatter einmal anlegen (Erzeugung ist teuer)
export function berlinParts(date) { const f = BPF || (BPF = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })); return f.format(date).replace(",", ""); }
/** Berlin-Zeitstempel -> UTC-Date (Sommer-/Winterzeit korrekt). */
export function berlinToUtc(ts) { const guess = new Date(ts.replace(" ", "T") + ":00Z"); for (const off of [1, 2]) { const d = new Date(guess.getTime() - off * 3600e3); if (berlinParts(d) === ts) return d; } return new Date(guess.getTime() - 3600e3); }
export function matchesFromOpenLiga(json, comp, keyOf) {
  const out = []; for (const m of json) { if (!m.matchIsFinished) continue; const rs = m.matchResults || []; const r2_ = rs.find((r) => r.resultTypeID === 2), r3 = rs.find((r) => r.resultTypeID === 3); const fin = r3 || r2_; if (!fin) continue; const ts = String(m.matchDateTime).replace("T", " ").slice(0, 16);
    out.push({ day: ts.slice(0, 10), ts, comp, h: keyOf(m.team1.teamName, comp), a: keyOf(m.team2.teamName, comp), hg: fin.pointsTeam1, ag: fin.pointsTeam2, src: "OpenLigaDB", et: !!(r3 || rs.some((r) => r.resultTypeID === 5)) || undefined }); } return out;
}
export function matchesFromEspn(json, comp, keyOf) {
  const out = []; for (const e of json.events || []) { const st = e.status.type; if (!st.completed) continue; const c = e.competitions[0].competitors; const H = c.find((x) => x.homeAway === "home"), A = c.find((x) => x.homeAway === "away"); const hg = parseInt(H.score, 10), ag = parseInt(A.score, 10); if (!isFinite(hg) || !isFinite(ag)) continue;
    const ts = berlinParts(new Date(e.date)); out.push({ day: ts.slice(0, 10), ts, comp, h: keyOf(H.team.displayName), a: keyOf(A.team.displayName), hg, ag, src: "ESPN", et: /AET|PEN/.test(st.name || "") || undefined }); } return out;
}
/** Listen zusammenführen; ein Spiel gilt als doppelt, wenn dieselbe Paarung innerhalb von ±1 Tag schon da ist (frühere Liste hat Vorrang). */
export function mergeMatches(...lists) {
  const seen = new Map(); const out = []; for (const l of lists) for (const m of l) { const k = m.h + "|" + m.a; const dn = dayNum(m.day); const arr = seen.get(k) || []; if (arr.some((d) => Math.abs(d - dn) <= 1)) continue; arr.push(dn); seen.set(k, arr); out.push(m); }
  return out.sort((x, y) => (x.ts < y.ts ? -1 : x.ts > y.ts ? 1 : 0));
}
export function schedOf(matches) { const m = new Map(); for (const x of matches) for (const [k, home] of [[x.h, 1], [x.a, 0]]) { if (!m.has(k)) m.set(k, []); m.get(k).push({ ...x, home }); } return m; }

/* ---------- Faktoren ---------- */
/** Ruhetage: Kalendertage seit dem letzten Spiel aller Wettbewerbe (nur Spiele vor dem Anstoß). */
export function restDays(sched, key, ts) { const l = (sched.get(key) || []).filter((m) => m.ts < ts); if (!l.length) return null; const d = dayNum(ts) - dayNum(l[l.length - 1].day); return d >= 0 && d <= 21 ? d : null; }
/** Form: gewichtete letzte n Spiele, gemessen als Abweichung der Tordifferenz von der Erwartung laut Rating (−2 … +2). expGd(match) = erwartete Tordifferenz Heim − Gast. */
export function formValue(sched, key, ts, expGd, n = 5) {
  const l = (sched.get(key) || []).filter((m) => m.ts < ts).slice(-n); if (l.length < 3) return null; let sw = 0, s = 0;
  l.forEach((m, i) => { const w = i + 1; const eg = expGd(m); if (eg === null || eg === undefined || !isFinite(eg)) return; const gd = m.hg - m.ag; const resid = m.home ? gd - eg : -(gd - eg); s += w * resid; sw += w; });
  return sw ? r2(clamp(s / sw / 0.8, -2, 2)) : null;
}
/** Direktvergleich: mittlere Tordifferenz aus Sicht des Heimteams der letzten bis zu 3 Begegnungen (mindestens 2), −2 … +2. */
export function h2hValue(matches, h, a, ts) {
  const l = matches.filter((m) => m.ts < ts && ((m.h === h && m.a === a) || (m.h === a && m.a === h))).slice(-3); if (l.length < 2) return null;
  const gd = l.map((m) => (m.h === h ? m.hg - m.ag : m.ag - m.hg)); return r2(clamp(gd.reduce((x, y) => x + y, 0) / gd.length, -2, 2));
}
/** Tabelle einer Liga aus den Ligaspielen (comp) mit Datum ab seasonStart. */
export function leagueTable(matches, comp, seasonStart, before = "9999") {
  const t = new Map(); const row = (k) => { if (!t.has(k)) t.set(k, { k, p: 0, gd: 0, g: 0 }); return t.get(k); };
  for (const m of matches) { if (m.comp !== comp || m.day < seasonStart || m.ts >= before) continue; const H = row(m.h), A = row(m.a); H.g++; A.g++; H.gd += m.hg - m.ag; A.gd += m.ag - m.hg; if (m.hg > m.ag) H.p += 3; else if (m.hg < m.ag) A.p += 3; else { H.p++; A.p++; } }
  return [...t.values()].sort((x, y) => y.p - x.p || y.gd - x.gd);
}
/** Motivation aus der Tabelle: erst ab 70 % der Saison aktiv. +1 = Kampf um Titel/Europa (≤ 3 Punkte an der Zonengrenze) oder Abstieg, −1 = nichts mehr zu gewinnen (> 9 Punkte von beiden Zonen). */
export function motivation(table, key) {
  const n = table.length; if (n < 12) return null; const me = table.findIndex((x) => x.k === key); if (me < 0) return null; const games = 2 * (n - 1); const g = table[me].g; if (g / games < 0.7) return 0;
  const topN = 4, relN = n >= 16 ? 3 : 2; const pTop = (i) => table[Math.min(n - 1, i)].p; const lines = [{ top: true, p: (pTop(topN - 1) + pTop(topN)) / 2 }, { top: false, p: (pTop(n - relN - 1) + pTop(n - relN)) / 2 }];
  const d = Math.min(...lines.map((l) => Math.abs(table[me].p - l.p))); if (d <= 3) return 1; if (d > 9) return -1; return 0;
}
/** Wetterklassen aus Temperatur (°C), Wind (km/h, 10 m) und Niederschlag (mm/h). */
export function wxClasses({ t, wind, rain }) { return { rain: rain >= 3 ? 3 : rain >= 1 ? 2 : rain >= 0.2 ? 1 : 0, wind: wind >= 45 ? 3 : wind >= 35 ? 2 : wind >= 25 ? 1 : 0, temp: t <= -2 || t >= 33 ? 2 : t < 5 || t > 28 ? 1 : 0 }; }
/** Derby: gleiche Stadt oder höchstens 30 km Abstand der Heimstadien. */
export function isDerby(vh, va) { if (!vh || !va) return null; if (vh.city && vh.city === va.city && vh.country === va.country) return 1; return haversine(vh.lat, vh.lon, va.lat, va.lon) <= 30 ? 1 : 0; }

/* ---------- Verletzungen / Sperren (Premier League über die Fantasy-API) ---------- */
const FPL_ALIAS = { "Man Utd": "Man United", Spurs: "Tottenham", "Nott'm Forest": "Nott'm Forest", Wolves: "Wolves" };
/** FPL bootstrap-static -> je Verein (Schlüssel E0|Name) Ausfälle. Stammspieler = mindestens 55 % der möglichen Minuten. */
export function fplImpact(bs, rated) {
  const gw = Math.max(1, (bs.events || []).filter((e) => e.finished).length); const teams = new Map(); const out = {}; const unmatched = [];
  for (const t of bs.teams) { const nm = FPL_ALIAS[t.name] || t.name; const k = "E0|" + nm; if (rated.has(k)) teams.set(t.id, k); else unmatched.push(t.name); }
  for (const k of teams.values()) out[k] = { absA: 0, absD: 0, gk: 0, susp: 0, list: [] };
  for (const p of bs.elements) {
    const k = teams.get(p.team); if (!k) continue; const share = p.minutes / (90 * gw); if (share < 0.55) continue; const st = p.status; if (st === "a" || st === "u") continue;
    const chance = p.chance_of_playing_next_round; const out_p = st === "s" || st === "n" || st === "i" ? (chance === null || chance === undefined ? 1 : 1 - chance / 100) : chance === null || chance === undefined ? 0.5 : 1 - chance / 100; if (out_p <= 0) continue;
    const o = out[k]; if (p.element_type === 1) o.gk = Math.max(o.gk, out_p); else if (st === "s") o.susp += out_p; else if (p.element_type === 2) o.absD += out_p; else o.absA += out_p;
    o.list.push({ n: p.web_name, pos: ["", "TW", "AB", "MF", "ST"][p.element_type], s: st, c: chance === undefined ? null : chance, ms: r2(share), news: (p.news || "").slice(0, 90) });
  }
  for (const o of Object.values(out)) { o.absA = r2(clamp(o.absA, 0, 3)); o.absD = r2(clamp(o.absD, 0, 3)); o.gk = r2(o.gk); o.susp = r2(clamp(o.susp, 0, 3)); o.list.sort((x, y) => y.ms - x.ms); o.list = o.list.slice(0, 8); }
  return { teams: out, gw, unmatched };
}

/* ---------- Quoten aus ESPN (DraftKings) ---------- */
const amer = (s) => { const v = parseFloat(String(s).replace("+", "")); if (!isFinite(v) || v === 0) return null; return v > 0 ? 1 + v / 100 : 1 + 100 / Math.abs(v); };
/** ESPN-Event -> [Heim, Remis, Gast] dezimal (aktueller Preis) oder null. */
export function espnOdds(ev) {
  const o = ev.competitions && ev.competitions[0] && ev.competitions[0].odds && ev.competitions[0].odds[0]; if (!o) return null;
  const pick = (side) => { const s = o.moneyline && o.moneyline[side]; const v = s && (s.close || s.open) && (s.close || s.open).odds; return amer(v); };
  let h = pick("home"), a = pick("away"), d = pick("draw");
  if (!d && o.drawOdds && o.drawOdds.moneyLine) d = amer(o.drawOdds.moneyLine.close ?? o.drawOdds.moneyLine.open ?? o.drawOdds.moneyLine);
  if (!h || !d || !a) return null; return [r2(h), r2(d), r2(a)];
}
export function validDec(x) { const v = +x; return isFinite(v) && v > 1 && v < 100 ? v : null; }
/** Median dezimaler Quoten (ungerade: mittlerer Wert, gerade: Mittel der beiden mittleren). */
export function medianOdds(xs) {
  const a = xs.map(validDec).filter((x) => x !== null).sort((x, y) => x - y); if (!a.length) return null;
  const n = a.length, m = n >> 1; return n % 2 ? a[m] : r2((a[m - 1] + a[m]) / 2);
}
export function bestOdds(xs) { const a = xs.map(validDec).filter((x) => x !== null); return a.length ? Math.max(...a) : null; }
/**
 * Mehrere 1X2-Quellen zu einer Modellquote mergen: Median je Ausgang, dazu beste Quote und Extramärkte (OU/AH).
 * sources: [{ src, o:[h,d,a], ou?, ah? }]
 */
export function mergeFbOdds(sources) {
  const list = (sources || []).filter((s) => s && s.o && s.o.length === 3 && s.o.every((x) => validDec(x)));
  if (!list.length) return null;
  const o = [0, 1, 2].map((i) => medianOdds(list.map((s) => s.o[i]))); if (o.some((x) => x == null)) return null;
  const best = [0, 1, 2].map((i) => bestOdds(list.map((s) => s.o[i])));
  const bestSrc = [0, 1, 2].map((i) => {
    const want = best[i];
    return [...new Set(list.filter((s) => Math.abs(validDec(s.o[i]) - want) < 1e-6).map((s) => s.src))];
  });
  const names = [...new Set(list.map((s) => s.src))];
  const src = names.length === 1 ? names[0] : "Konsens (" + names.join(", ") + ")";
  const ouS = list.find((s) => s.ou && validDec(s.ou.over) && validDec(s.ou.under) && isFinite(+s.ou.line));
  const ahS = list.find((s) => s.ah && validDec(s.ah.home) && validDec(s.ah.away) && isFinite(+s.ah.line));
  const wrap = (s, rec) => rec ? { ...rec, src: rec.src || s.src } : null;
  return { o: o.map((x) => r2(x)), src, sources: list.map((s) => ({ src: s.src, o: s.o.map((x) => r2(+x)), ou: s.ou || null, ah: s.ah || null })), best: best.map((x) => r2(x)), bestSrc, ou: ouS ? wrap(ouS, ouS.ou) : null, ah: ahS ? wrap(ahS, ahS.ah) : null };
}

/* ---------- NFL ---------- */
const QB_STATUS = [[/injured reserve|\bir\b|out|suspend/i, 1], [/doubtful/i, 0.75], [/questionable/i, 0.25], [/day-to-day/i, 0.15]];
export const qbProb = (status) => { if (!status) return 0; for (const [re, v] of QB_STATUS) if (re.test(status)) return v; return 0; };
/** ESPN-Depthchart -> { name, id, status } des ersten Quarterbacks (Formation mit qb-Position). */
export function qbFromDepth(dc) { for (const f of dc.depthchart || []) { const q = f.positions && f.positions.qb; if (q && q.athletes && q.athletes.length) { const a = q.athletes[0]; const inj = (a.injuries || [])[0]; return { name: a.displayName, id: String(a.id), status: inj ? inj.status || inj.type || "" : "" }; } } return null; }
/** nflverse stats_team_week -> je Team: Netto-EPA/Play, Plays/Spiel, Turnover-Differenz/Spiel (letzte n Spiele, nur Hauptsaison). */
export function nflTeamStats(rows, n = 8) {
  const g = new Map(); const num = (x) => (x === "" || x === undefined ? 0 : +x); for (const r of rows) { if (r.season_type !== "REG") continue; const plays = num(r.attempts) + num(r.carries) + num(r.sacks_suffered); const epa = num(r.passing_epa) + num(r.rushing_epa); const give = num(r.passing_interceptions) + num(r.rushing_fumbles_lost) + num(r.receiving_fumbles_lost) + num(r.sack_fumbles_lost);
    g.set(r.game_id + "|" + r.team, { team: r.team, opp: r.opponent_team, week: +r.week, game: r.game_id, plays, epa, give }); }
  const by = new Map(); for (const x of g.values()) { const opp = g.get(x.game + "|" + x.opp); if (!opp) continue; if (!by.has(x.team)) by.set(x.team, []); by.get(x.team).push({ week: x.week, plays: x.plays, epa: x.epa, allowedEpa: opp.epa, oppPlays: opp.plays, give: x.give, take: opp.give }); }
  const out = {}; for (const [t, l] of by) { l.sort((a, b) => a.week - b.week); const w = l.slice(-n); if (w.length < 4) continue; const sum = (f) => w.reduce((s, x) => s + f(x), 0); out[t] = { epa: r2(sum((x) => x.epa) / sum((x) => x.plays) - sum((x) => x.allowedEpa) / sum((x) => x.oppPlays)), plays: r2(sum((x) => x.plays) / w.length), to: r2((sum((x) => x.take) - sum((x) => x.give)) / w.length), n: w.length }; }
  return out;
}

/* ---------- Zusatzmärkte je Buchmacher: Markt-ID → Preis (gleiche IDs wie js/expert.js) ---------- */
const lineOk = (x) => isFinite(+x);
const nice = (x) => String(Math.round(+x * 100) / 100);
const isHalf = (x) => Math.abs(Math.abs(+x) % 1 - 0.5) < 1e-9;
/** Bovada-Fußball (Total/Handicap der Hauptlinie, 1X2) in Markt-IDs. Ganze und Viertellinien bleiben draußen (Push/Halbgewinn sind nicht abgebildet). */
export function bovadaFbToM(bv) {
  const m = {}; if (!bv) return m;
  if (bv.odds && bv.odds.length === 3) bv.odds.forEach((x, i) => { if (validDec(x)) m["1x2:" + i] = +x; });
  if (bv.ou && lineOk(bv.ou.line) && isHalf(bv.ou.line) && validDec(bv.ou.over) && validDec(bv.ou.under)) { m["ou:" + nice(bv.ou.line) + ":o"] = +bv.ou.over; m["ou:" + nice(bv.ou.line) + ":u"] = +bv.ou.under; }
  if (bv.ah && lineOk(bv.ah.line) && isHalf(bv.ah.line) && validDec(bv.ah.home) && validDec(bv.ah.away)) { m["ah:h:" + nice(bv.ah.line)] = +bv.ah.home; m["ah:a:" + nice(-bv.ah.line)] = +bv.ah.away; }
  return m;
}
/** Bovada-NFL (Moneyline, Spread, Total) in Markt-IDs. Viertellinien bleiben draußen. */
export function bovadaNflToM(r) {
  const m = {}; if (!r) return m; const q = (x) => Math.abs((+x * 4) % 1) < 1e-9 && Math.abs((+x * 2) % 1) < 1e-9;
  if (r.ml && validDec(r.ml.home) && validDec(r.ml.away)) { m["ml:h"] = +r.ml.home; m["ml:a"] = +r.ml.away; }
  if (r.spread && lineOk(r.spread.line) && q(r.spread.line) && validDec(r.spread.home) && validDec(r.spread.away)) { m["ah:h:" + nice(r.spread.line)] = +r.spread.home; m["ah:a:" + nice(-r.spread.line)] = +r.spread.away; }
  if (r.tot && lineOk(r.tot.line) && q(r.tot.line) && validDec(r.tot.over) && validDec(r.tot.under)) { m["ou:" + nice(r.tot.line) + ":o"] = +r.tot.over; m["ou:" + nice(r.tot.line) + ":u"] = +r.tot.under; }
  return m;
}
/** Nur Linien behalten, die der Tippexperte überhaupt bewertet (hält auto.json klein). Fußball: nur .5-Linien; NFL: Spread bis ±14,5. */
export function keepMarket(id, sp) {
  const p = String(id).split(":"), t = p[0];
  if (sp === "fb") {
    if (t === "1x2" || t === "dc" || t === "btts") return true;
    if (t === "ou") return isHalf(p[1]) && +p[1] >= 0.5 && +p[1] <= 5.5;
    if (t === "ah") return isHalf(p[2]) && Math.abs(+p[2]) <= 2.5;
    if (t === "tt") return isHalf(p[2]) && +p[2] >= 0.5 && +p[2] <= 3.5;
    if (t === "co") return isHalf(p[1]) && +p[1] >= 7.5 && +p[1] <= 12.5;
    if (t === "yc") return isHalf(p[1]) && +p[1] >= 2.5 && +p[1] <= 5.5;
    return false;
  }
  if (t === "ml") return true;
  if (t === "ah") return Math.abs(+p[2]) <= 14.5;
  if (t === "ou") return +p[1] >= 30 && +p[1] <= 65;
  return false;
}
/** books: [{src, m:{id:Preis}}] → {id: [Median, Bestpreis, "Buch1, Buch2" (Anbieter des Bestpreises), Anzahl Bücher]}. Ungültige Preise werden ignoriert. */
export function mergeBookMarkets(books, sp = "fb") {
  const by = {};
  for (const b of books || []) { if (!b || !b.m) continue; for (const [id, v] of Object.entries(b.m)) { if (!validDec(v) || !keepMarket(id, sp)) continue; (by[id] = by[id] || []).push({ src: b.src, v: +v }); } }
  const out = {};
  for (const [id, xs] of Object.entries(by)) { const med = medianOdds(xs.map((x) => x.v)), best = bestOdds(xs.map((x) => x.v)); if (med == null || best == null) continue;
    out[id] = [r2(med), r2(best), [...new Set(xs.filter((x) => Math.abs(x.v - best) < 1e-6).map((x) => x.src))].join(", "), new Set(xs.map((x) => x.src)).size]; }
  return out;
}
