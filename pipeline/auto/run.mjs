// Auto-Daten: leitet Faktoren, Aufstellungs-/Verletzungsdaten, Wetter, Quoten und Ergebnisse aus freien Quellen ab und schreibt
//   data/auto.json (Faktoren je Spiel, Abdeckung, Quellen/Frische), data/results.json (Ergebnisse inkl. Verlängerung/Elfmeterschießen),
//   data/venues.json (Stadionorte, Cache), data/esports_battle.json (eSports-Spielliste "Battle", ESportsBattle-API).
// Ohne Netzwerk bleiben die jeweils letzten Dateien erhalten (Quelle wird als "alt" markiert). Es wird nichts veröffentlicht.
import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
import * as M from "../../js/model.js"; import * as A from "../../js/auto.js"; import * as LV from "../../js/live.js";
const here = path.dirname(fileURLToPath(import.meta.url)); const PIPE = path.resolve(here, ".."); const ROOT = path.resolve(PIPE, ".."); const RAW = PIPE + "/data/raw"; const WORK = PIPE + "/work"; const DATA = ROOT + "/data";
const rj = (f, d) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch (e) { return d; } }; const wj = (f, o) => fs.writeFileSync(f, JSON.stringify(o));
const NOW = new Date(); const TODAY = LV.berlinToday(NOW); const srcLog = []; const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const UA = { "user-agent": "Mozilla/5.0 (analysetool-pipeline)", accept: "application/json,text/csv,*/*" };
async function get(url, kind = "json", tries = 2) { for (let i = 0; i < tries; i++) { try { const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(45000) }); if (!r.ok) { if (i + 1 === tries) throw new Error("HTTP " + r.status); continue; } return kind === "json" ? await r.json() : await r.text(); } catch (e) { if (i + 1 === tries) throw e; await sleep(400); } } }
const note = (id, name, ok, detail, n) => { srcLog.push({ id, name, ok, at: new Date().toISOString(), detail, n }); console.log(ok ? "OK  " : "FAIL", name, detail || ""); };
const snap = rj(DATA + "/snapshot.json", null); if (!snap) throw new Error("data/snapshot.json fehlt (erst Pipeline-Schritt Snapshot)");
const old = rj(DATA + "/auto.json", {}); const fin = rj(PIPE + "/data/mapping_final.json", {});
const model = M.createModel(snap); const rated = LV.ratedSet(snap.FB_T);
const LEAGUE_OF = LV.LEAGUE_OF, CUPS = LV.CUPS; const grp = (s) => (s.startsWith("uefa") ? "OU" : s.startsWith("eng") ? "AE" : s.startsWith("esp") ? "AS" : s.startsWith("ita") ? "AI" : "AF");
const FD = ["E0", "E1", "E2", "E3", "SC0", "SP1", "SP2", "I1", "I2", "F1", "F2", "N1", "B1", "P1", "T1", "G1"];

/* ---------- 1) Spielhistorie ---------- */
const olKey = (n) => { n = n.trim(); for (const lg of ["BL1", "BL2", "BL3"]) if (rated.has(lg + "|" + n)) return lg + "|" + n; return "AM|" + n; };
const espnKey = (slug) => (n) => { const v = fin[slug + "|" + n]; return v ? v[0] + "|" + v[1] : grp(slug) + "|" + n; };
const mFd = [], mOl = [], mEs = []; const slugs = Object.keys(LEAGUE_OF).concat(Object.keys(CUPS), ["ger.1", "ger.2"]);
for (const lg of FD) for (const s of ["2526", "2627"]) { const f = `${RAW}/fd_${lg}_${s}.csv`; if (fs.existsSync(f)) mFd.push(...A.matchesFromFd(fs.readFileSync(f, "utf8"), lg)); }
for (const c of ["bl1", "bl2", "bl3", "dfb"]) for (const s of ["2025", "2026"]) { const j = rj(`${RAW}/${c}_${s}.json`, null); if (j) mOl.push(...A.matchesFromOpenLiga(j, c.toUpperCase(), (n, comp) => (comp === "DFB" ? olKey(n) : olKey(n)))); }
const espnFiles = fs.existsSync(RAW + "/esp") ? fs.readdirSync(RAW + "/esp") : [];
for (const f of espnFiles) { const m = f.match(/^(.+)_(\d{6})\.json$/); if (!m) continue; const slug = m[1]; if (slug === "ger.1" || slug === "ger.2") continue; const comp = LEAGUE_OF[slug] || CUPS[slug]; if (!comp) continue; const j = rj(`${RAW}/esp/${f}`, null); if (j) mEs.push(...A.matchesFromEspn(j, comp, espnKey(slug))); }
for (const f of espnFiles) { const m = f.match(/^(ger\.[12])_(\d{6})\.json$/); if (!m) continue; const j = rj(`${RAW}/esp/${f}`, null); if (j) mEs.push(...A.matchesFromEspn(j, m[1] === "ger.1" ? "BL1" : "BL2", (n) => { const v = fin[m[1] + "|" + n]; return v ? v[0] + "|" + v[1] : olKey(n); })); }
const matches = A.mergeMatches(mFd, mOl, mEs); const sched = A.schedOf(matches);
note("history", "Spielhistorie (football-data + OpenLigaDB + ESPN)", matches.length > 1000, `${matches.length} Spiele (fd ${mFd.length}, OpenLigaDB ${mOl.length}, ESPN ${mEs.length}), ${sched.size} Vereine`, matches.length);

/* ---------- 2) Ergebnisse (inkl. Verlängerung/Elfmeterschießen) ---------- */
const since = LV.addDays(TODAY, -60); const res = [];
for (const f of espnFiles) { const m = f.match(/^(.+)_(\d{6})\.json$/); if (!m || !(LEAGUE_OF[m[1]] || CUPS[m[1]])) continue; const j = rj(`${RAW}/esp/${f}`, null); if (j) res.push(...LV.resultsFromEspn(j, m[1], fin, since)); }
for (const c of ["bl1", "bl2", "bl3", "dfb"]) { const j = rj(`${RAW}/${c}_2026.json`, null); if (j) res.push(...LV.resultsFromOpenLiga(j, c.toUpperCase(), rated, since)); }
const asRes = (m) => ({ sp: "fb", ts: m.ts, comp: m.comp, h: m.h, a: m.a, hg: m.hg, ag: m.ag, src: m.src, day: m.day });
const fbRes = A.mergeMatches(res.map((r) => ({ ...r, day: r.ts.slice(0, 10) })), mFd.filter((m) => m.day >= since).map(asRes)).map((r) => { const { day, ...o } = r; return o; });
const nflRes = []; { const csv = LV.parseCsv(fs.existsSync(RAW + "/games.csv") ? fs.readFileSync(RAW + "/games.csv", "utf8") : ""); for (const g of csv) { if (g.home_score === "" || g.gameday < since) continue; nflRes.push({ sp: "nfl", ts: g.gameday, comp: "NFL", h: g.home_team, a: g.away_team, hg: +g.home_score, ag: +g.away_score, src: "nflverse" }); } }
const allRes = fbRes.concat(nflRes).sort((a, b) => (a.ts < b.ts ? 1 : -1)); wj(DATA + "/results.json", { generatedAt: NOW.toISOString(), since, n: allRes.length, et: allRes.filter((r) => r.et).length, results: allRes });
note("results", "Ergebnisse (ESPN, OpenLigaDB, football-data, nflverse)", allRes.length > 50, `${allRes.length} Ergebnisse seit ${since}, davon ${allRes.filter((r) => r.et).length} mit Verlängerung/Elfmeterschießen`, allRes.length);

/* ---------- 3) Stadionorte ---------- */
const venues = rj(DATA + "/venues.json", { teams: {}, geo: {} }); const cnt = new Map();
const addV = (team, city, country, name) => { if (!team || !city) return; const k = team; const m = cnt.get(k) || new Map(); const key = city + "|" + (country || "") + "|" + (name || ""); m.set(key, (m.get(key) || 0) + 1); cnt.set(k, m); };
for (const f of espnFiles) { const m = f.match(/^(.+)_(\d{6})\.json$/); if (!m) continue; const slug = m[1]; if (!LEAGUE_OF[slug] && slug !== "ger.1" && slug !== "ger.2") continue; const j = rj(`${RAW}/esp/${f}`, null); if (!j) continue; const kf = slug === "ger.1" || slug === "ger.2" ? (n) => { const v = fin[slug + "|" + n]; return v ? v[0] + "|" + v[1] : olKey(n); } : espnKey(slug);
  for (const e of j.events || []) { const c = e.competitions[0]; const v = c.venue; if (!v || !v.address || !v.address.city) continue; const H = c.competitors.find((x) => x.homeAway === "home"); if (H) addV(kf(H.team.displayName), v.address.city, v.address.country, v.fullName); } }
for (const c of ["bl3", "bl2", "bl1"]) { const j = rj(`${RAW}/${c}_2026.json`, null) || []; for (const m of j) { const l = m.location; if (l && l.locationCity) addV(olKey(m.team1.teamName), l.locationCity, "Germany", l.locationStadium); } }
const CC = { England: "United Kingdom", Scotland: "United Kingdom", Wales: "United Kingdom", "Northern Ireland": "United Kingdom", USA: "United States", "Türkiye": "Turkey", Czechia: "Czechia", Russia: "Russia" };
let geoNew = 0, geoFail = 0;
for (const [team, m] of cnt) { const best = [...m.entries()].sort((a, b) => b[1] - a[1])[0][0].split("|"); const [city, country, name] = best; const gk = city + "|" + country; if (!(gk in venues.geo)) { try { const j = await get("https://geocoding-api.open-meteo.com/v1/search?count=10&language=en&format=json&name=" + encodeURIComponent(city)); const want = CC[country] || country; const r = (j.results || []).find((x) => x.country === want || x.country_code === want) || null; venues.geo[gk] = r ? { lat: r.latitude, lon: r.longitude, tz: r.timezone } : null; geoNew++; await sleep(120); } catch (e) { geoFail++; continue; } }
  const g = venues.geo[gk]; if (g) venues.teams[team] = { city, country, name, lat: g.lat, lon: g.lon, tz: g.tz }; }
wj(DATA + "/venues.json", venues); note("venues", "Stadionorte (ESPN-Venue + Open-Meteo-Geocoding)", Object.keys(venues.teams).length > 100, `${Object.keys(venues.teams).length} Vereine mit Koordinaten (neu geocodet ${geoNew}, Fehler ${geoFail})`, Object.keys(venues.teams).length);

/* ---------- 4) Verletzungen/Sperren: Premier League (FPL) ---------- */
let fpl = old.fpl || null, fplFresh = false; try { const bs = await get("https://fantasy.premierleague.com/api/bootstrap-static/"); fpl = { ...A.fplImpact(bs, rated), at: new Date().toISOString() }; fplFresh = true; note("fpl", "Fantasy Premier League API (Verletzungen/Sperren E0)", true, `${Object.keys(fpl.teams).length} Vereine, Spieltag ${fpl.gw}${fpl.unmatched.length ? ", nicht zugeordnet: " + fpl.unmatched.join(", ") : ""}`, Object.keys(fpl.teams).length); } catch (e) { note("fpl", "Fantasy Premier League API (Verletzungen/Sperren E0)", false, String(e.message || e)); }

/* ---------- 5) Wetter (Open-Meteo) für Fußball ---------- */
const FBG = model.GAMES.filter((g) => g.sp === "fb"); const wxBy = new Map(); let wxOk = 0, wxFail = 0, wxNo = 0;
const byVenue = new Map(); for (const g of FBG) { const v = venues.teams[g.h]; if (!v) { wxNo++; continue; } const k = v.lat.toFixed(2) + "," + v.lon.toFixed(2); (byVenue.get(k) || byVenue.set(k, { v, games: [] }).get(k)).games.push(g); }
for (const [k, { v, games }] of byVenue) { try { const j = await get(`https://api.open-meteo.com/v1/forecast?latitude=${v.lat}&longitude=${v.lon}&hourly=temperature_2m,precipitation,windspeed_10m&timezone=UTC&forecast_days=9`); const idx = new Map(j.hourly.time.map((t, i) => [t.slice(0, 13), i]));
  for (const g of games) { const u = A.berlinToUtc(g.ts); const i = idx.get(u.toISOString().slice(0, 13)); if (i === undefined) continue; const o = { t: j.hourly.temperature_2m[i], wind: j.hourly.windspeed_10m[i], rain: j.hourly.precipitation[i] }; wxBy.set(g.ts + "|" + g.h + "|" + g.a, o); wxOk++; } await sleep(80); } catch (e) { wxFail += games.length; } }
note("wx_fb", "Wetter Fußball (Open-Meteo, Stadionort)", wxOk > 0, `${wxOk} Spiele mit Prognose, ohne Stadionort ${wxNo}, Abruffehler ${wxFail}`, wxOk);

/* ---------- 6) Quoten: football-data (Snapshot) + ESPN/DraftKings + Bovada ---------- */
const espnOdds = new Map(); let espnN = 0;
for (const f of espnFiles) { const m = f.match(/^(.+)_(\d{6})\.json$/); if (!m || !(LEAGUE_OF[m[1]] || CUPS[m[1]] || /^ger\./.test(m[1]))) continue; const slug = m[1]; const j = rj(`${RAW}/esp/${f}`, null); if (!j) continue; const kf = /^ger\./.test(slug) ? (n) => { const v = fin[slug + "|" + n]; return v ? v[0] + "|" + v[1] : olKey(n); } : espnKey(slug);
  for (const e of j.events || []) { if (e.status.type.state !== "pre") continue; const o = A.espnOdds(e); if (!o) continue; const c = e.competitions[0].competitors; const H = c.find((x) => x.homeAway === "home"), Aw = c.find((x) => x.homeAway === "away"); espnOdds.set(kf(H.team.displayName) + "|" + kf(Aw.team.displayName), o); espnN++; } }

/* ---------- 7) NFL: QB-Status, EPA, Pace, Turnover ---------- */
const NFLG = model.GAMES.filter((g) => g.sp === "nfl"); const nfl = {}; const names = snap.NFL_NAMES; const byName = Object.fromEntries(Object.entries(names).map(([k, v]) => [v, k]));
let depthOk = 0, depthFail = 0, nflStats = null;
try { const txt = await get("https://github.com/nflverse/nflverse-data/releases/download/stats_team/stats_team_week_" + new Date(NOW).getFullYear() + ".csv", "text"); nflStats = A.nflTeamStats(LV.parseCsv(txt)); note("nflstats", "nflverse stats_team_week (EPA, Pace, Turnover)", Object.keys(nflStats).length > 20, `${Object.keys(nflStats).length} Teams`, Object.keys(nflStats).length); } catch (e) { note("nflstats", "nflverse stats_team_week (EPA, Pace, Turnover)", false, String(e.message || e)); nflStats = old.nflStats || null; }
let nflInjIdx = new Map(); { const j = rj(RAW + "/espn_nfl_injuries.json", null); if (j) for (const t of j.injuries || []) for (const i of t.injuries || []) nflInjIdx.set(String(i.athlete && i.athlete.id), i.status); }
const espnTeamId = {}; for (const f of fs.readdirSync(RAW).filter((x) => /^espn_nfl_scoreboard/.test(x))) { const j = rj(RAW + "/" + f, null); for (const e of (j && j.events) || []) for (const c of e.competitions[0].competitors) { const ab = byName[c.team.displayName]; if (ab) espnTeamId[ab] = c.team.id; } }
const qb = {}; for (const ab of new Set(NFLG.flatMap((g) => [g.h, g.a]))) { const id = espnTeamId[ab]; if (!id) { depthFail++; continue; } try { const dc = await get(`https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams/${id}/depthcharts`); const q = A.qbFromDepth(dc); if (q) { const st = nflInjIdx.get(q.id) || q.status; qb[ab] = { name: q.name, status: st || "", p: A.qbProb(st) }; depthOk++; } else depthFail++; await sleep(80); } catch (e) { depthFail++; } }
note("nfl_qb", "ESPN Depthchart + Injuries (QB1-Status)", depthOk > 10, `${depthOk} Teams, Fehler ${depthFail}`, depthOk);

/* ---------- 8) Faktoren je Spiel ---------- */
const expGd = (m) => { try { const l = model.fbLam(m.h, m.a, "auto"); return l.lh - l.la; } catch (e) { return null; } };
const seasonStart = TODAY.slice(5, 7) >= "07" ? TODAY.slice(0, 4) + "-07-01" : (+TODAY.slice(0, 4) - 1) + "-07-01"; const tables = {}; const tab = (comp) => (tables[comp] = tables[comp] || A.leagueTable(matches, comp, seasonStart));
const kmb = rj(WORK + "/kambi_odds.json", null);
if (kmb && (kmb.fbN || kmb.nflN)) note("kambi", "Unibet über Kambi (öffentliche Angebots-API, ohne Login)", true, `${kmb.fbN || 0} Fußball-, ${kmb.nflN || 0} NFL-Spiele, ${kmb.lists || 0} Ligalisten, ${kmb.details || 0} Detailabrufe, ${kmb.extraQuotes || 0} Zusatzquoten, nicht zugeordnet ${kmb.unmatchedN || 0}`, (kmb.fbN || 0) + (kmb.nflN || 0));
else note("kambi", "Unibet über Kambi (öffentliche Angebots-API, ohne Login)", false, kmb ? "keine zugeordneten Spiele" : "Datei fehlt (Pipeline-Schritt odds_kambi.py)");
const bov = rj(WORK + "/bovada_odds.json", null);
if (bov && (bov.fbN || bov.nflN)) note("bovada", "Bovada (öffentliche Coupon-JSON, ohne Login)", true, `${bov.fbN || 0} Fußball-, ${bov.nflN || 0} NFL-Spiele, ${bov.pathsOk || 0}/${bov.paths || 0} Pfade, nicht zugeordnet ${bov.unmatchedN || 0}`, (bov.fbN || 0) + (bov.nflN || 0));
else note("bovada", "Bovada (öffentliche Coupon-JSON, ohne Login)", false, bov ? "keine zugeordneten Spiele" : "Datei fehlt (Pipeline-Schritt odds_bovada.py)");
const fb = {}; const cov = {}; const ensureCov = (c) => (cov[c] = cov[c] || { n: 0, odds: 0, oddsEspn: 0, oddsBovada: 0, oddsUnibet: 0, oddsMulti: 0, mBtts: 0, mCorners: 0, mCards: 0, form: 0, rest: 0, trav: 0, mot: 0, h2h: 0, wx: 0, inj: 0, derby: 0 });
for (const g of FBG) {
  const key = g.ts + "|" + g.h + "|" + g.a; const f = {}; const c = ensureCov(g.comp); c.n++;
  const fh = A.formValue(sched, g.h, g.ts, expGd), fa = A.formValue(sched, g.a, g.ts, expGd); if (fh !== null && fa !== null) { f.form_h = fh; f.form_a = fa; c.form++; }
  const rh = A.restDays(sched, g.h, g.ts), ra = A.restDays(sched, g.a, g.ts); if (rh !== null && ra !== null) { f.rest_h = rh; f.rest_a = ra; c.rest++; }
  const vh = venues.teams[g.h], va = venues.teams[g.a]; if (vh && va) { f.trav_a = Math.round(A.haversine(vh.lat, vh.lon, va.lat, va.lon)); c.trav++; const d = A.isDerby(vh, va); if (d !== null) { f.derby_h = d; if (d) c.derby++; } }
  const lg = /^(BL1|BL2|BL3|E0|E1|E2|E3|SC0|SP1|SP2|I1|I2|F1|F2|N1|B1|P1|T1|G1)$/.test(g.comp) ? g.comp : null; if (lg) { const t = tab(lg); const mh = A.motivation(t, g.h), ma = A.motivation(t, g.a); if (mh !== null && ma !== null) { f.mot_h = mh; f.mot_a = ma; c.mot++; } }
  const hh = A.h2hValue(matches, g.h, g.a, g.ts); if (hh !== null) { f.h2h_h = hh; f.h2h_a = -hh; c.h2h++; }
  const w = wxBy.get(key); let wx = null; if (w) { const k = A.wxClasses(w); f.rain_h = k.rain; f.wind_h = k.wind; f.temp_h = k.temp; wx = { t: Math.round(w.t * 10) / 10, wind: Math.round(w.wind), rain: Math.round(w.rain * 10) / 10 }; c.wx++; }
  let inj = null; if (g.comp === "E0" && fpl) { const ih = fpl.teams[g.h], ia = fpl.teams[g.a]; if (ih && ia) { f.absA_h = ih.absA; f.absA_a = ia.absA; f.absD_h = ih.absD; f.absD_a = ia.absD; f.gk_h = ih.gk; f.gk_a = ia.gk; f.susp_h = ih.susp; f.susp_a = ia.susp; inj = { h: ih.list, a: ia.list, at: fpl.at, fresh: fplFresh }; c.inj++; } }
  const srcs = []; if (g.odds && g.odds.length === 3) srcs.push({ src: "football-data", o: g.odds });
  const e = espnOdds.get(g.h + "|" + g.a); if (e) srcs.push({ src: "ESPN/DraftKings", o: e });
  const bv = bov && bov.fb && bov.fb[key]; if (bv && bv.odds && bv.odds.length === 3) srcs.push({ src: "Bovada", o: bv.odds, ou: bv.ou, ah: bv.ah });
  const kv = kmb && kmb.fb && kmb.fb[key]; if (kv && kv.x12 && kv.x12.length === 3) srcs.push({ src: "Unibet", o: kv.x12 });
  const odds = A.mergeFbOdds(srcs);
  if (odds) { const books = srcs.map((s) => ({ src: s.src, m: Object.fromEntries(s.o.map((x, i) => ["1x2:" + i, x])) })); if (bv) books.push({ src: "Bovada", m: A.bovadaFbToM({ ou: bv.ou, ah: bv.ah }) }); if (kv && kv.m) books.push({ src: "Unibet", m: kv.m });
    const mm = A.mergeBookMarkets(books, "fb"); odds.m = mm; odds.books = [...new Set(books.map((b) => b.src))]; const kinds = new Set(Object.keys(mm).map((i) => i.split(":")[0])); if (kinds.has("btts")) c.mBtts = (c.mBtts || 0) + 1; if (kinds.has("co")) c.mCorners = (c.mCorners || 0) + 1; if (kinds.has("yc")) c.mCards = (c.mCards || 0) + 1; if (kv) c.oddsUnibet = (c.oddsUnibet || 0) + 1; }
  if (odds) { if (odds.sources.some((s) => s.src === "football-data")) c.odds++; if (odds.sources.some((s) => s.src === "ESPN/DraftKings")) c.oddsEspn++; if (odds.sources.some((s) => s.src === "Bovada")) c.oddsBovada++; if (odds.sources.length > 1) c.oddsMulti++; }
  fb[key] = { f, wx, inj, odds, na: Object.keys(f).length };
}
{ const ft = rj(WORK + "/fb_team.json", null); if (ft && ft.teams && Object.keys(ft.teams).length > 50) { wj(DATA + "/fb_team.json", ft); console.log(`fb_team.json: ${Object.keys(ft.teams).length} Teams, H2H ${Object.keys(ft.h2h || {}).length}`); } else console.log("fb_team.json: keine neuen Daten (alter Stand bleibt)"); }
const nflTeam = rj(WORK + "/nfl_team.json", null); { const n = nflTeam ? Object.keys(nflTeam.teams).length : 0; const pb = nflTeam ? Object.values(nflTeam.teams).filter((t) => t.pbp).length : 0; note("nfl_team", "NFL-Teamvergleich (nflverse games.csv, stats_team_week, play_by_play)", n >= 30 && pb >= 30, nflTeam ? `${n} Teams, Play-by-Play-Daten für ${pb}, H2H ${Object.keys(nflTeam.h2h).length} Paarungen, Saison ${nflTeam.season}` : "nicht erzeugt", n); }
const nflOdds = (nk, bno) => { const kn = kmb && kmb.nfl && kmb.nfl[nk]; if (!bno && !kn) return null; const books = []; if (bno) books.push({ src: "Bovada", m: A.bovadaNflToM(bno) }); if (kn && kn.m) books.push({ src: "Unibet", m: kn.m });
  const m = A.mergeBookMarkets(books, "nfl"); const base = bno ? { src: "Bovada", ml: bno.ml || null, spread: bno.spread || null, tot: bno.tot || null } : { src: "Unibet", ml: null, spread: null, tot: null };
  if (!bno && m["ml:h"]) base.ml = { home: m["ml:h"][1], away: m["ml:a"] ? m["ml:a"][1] : null };
  return { ...base, m, books: [...new Set(books.map((b) => b.src))] }; };
const nflOut = {}; for (const g of NFLG) { const f = {}; const st = nflStats; const q1 = qb[g.h], q2 = qb[g.a]; if (q1 && q2) { f.qb_h = q1.p; f.qb_a = q2.p; }
  if (st && st[g.h] && st[g.a]) { f.epa_h = st[g.h].epa; f.epa_a = st[g.a].epa; f.pace_h = r1(st[g.h].plays - 63); f.pace_a = r1(st[g.a].plays - 63); f.to_h = st[g.h].to; f.to_a = st[g.a].to; }
  const nk = g.ts + "|" + g.h + "|" + g.a; const bno = bov && bov.nfl && bov.nfl[nk];
  nflOut[nk] = { f, qb: { h: q1 || null, a: q2 || null }, na: Object.keys(f).length, odds: nflOdds(nk, bno) }; }
function r1(x) { return Math.round(x * 10) / 10; }
if (!qb || !Object.keys(qb).length) console.log("Hinweis: keine QB-Daten");

/* ---------- 9) eSports "Battle" (ESportsBattle, öffentliche API der Website) ---------- */
const esFile = DATA + "/esports_battle.json"; const es = rj(esFile, { done: [], lines: [] }); let esNew = 0, esErr = 0, esTour = 0;
try {
  const EB = "https://football.esportsbattle.com/api"; const days = 5; const doneSet = new Set(es.done); const tours = [];
  for (let d = days; d >= 0; d--) { const day = LV.addDays(TODAY, -d); for (let page = 1; page <= 30; page++) { const j = await get(`${EB}/tournaments?page=${page}&dateFrom=${day}T00:00:00Z&dateTo=${day}T23:59:59Z`); (j.tournaments || []).forEach((t) => tours.push(t)); if (page >= (j.totalPages || 0)) break; } }
  const uniq = new Map(tours.map((t) => [t.id, t])); const todo = [...uniq.values()].filter((t) => t.status_id === 4 && !doneSet.has(t.id) && !/volta|2x6/i.test(t.league.token_international || t.token_international || ""));
  esTour = uniq.size; const lines = []; const done = [];
  for (let i = 0; i < todo.length; i += 4) await Promise.all(todo.slice(i, i + 4).map(async (t) => { try { const ms = await get(`${EB}/tournaments/${t.id}/matches`); for (const m of ms) { const p1 = m.participant1, p2 = m.participant2; if (!p1 || !p2 || p1.score === null || p2.score === null || m.status_id !== 3) continue; const ts = LV.berlinTs(new Date(m.date)); const ht = (p1.prevPeriodsScores || [])[0] !== undefined && (p2.prevPeriodsScores || [])[0] !== undefined ? `${p1.prevPeriodsScores[0]}:${p2.prevPeriodsScores[0]}` : ""; lines.push([ts, `${p1.team.token_international} (${p1.nickname})`, `${p2.team.token_international} (${p2.nickname})`, `${p1.score}:${p2.score}`, ht, t.league.token_international]); } done.push(t.id); esNew += 1; } catch (e) { esErr++; } }));
  const keep = LV.addDays(TODAY, -days - 2); const all = es.lines.concat(lines).filter((l) => l[0].slice(0, 10) >= keep); const seen = new Set(); const dedup = all.filter((l) => { const k = l.slice(0, 4).join("|"); if (seen.has(k)) return false; seen.add(k); return true; }).sort((a, b) => (a[0] < b[0] ? -1 : 1)).slice(-9000);
  wj(esFile, { generatedAt: NOW.toISOString(), source: "football.esportsbattle.com/api (öffentliche API der ESportsBattle-Website)", note: "Battle = ESportsBattle 8-Minuten-Ligen (ohne Volta und 2x6)", done: [...es.done, ...done].slice(-3000), lines: dedup });
  note("esports_battle", "ESportsBattle (eSports „Battle“, 8-Minuten-Ligen)", dedup.length > 0 && esErr === 0, `${dedup.length} Spiele (neue Turniere ${esNew}, Fehler ${esErr}, Turniere im Zeitraum ${esTour})`, dedup.length);
} catch (e) { note("esports_battle", "ESportsBattle (eSports „Battle“, 8-Minuten-Ligen)", false, String(e.message || e)); }

/* ---------- Quellenstatus aus dem Fetch-Log (Pipeline-Abruf) ---------- */
const fl = rj(WORK + "/fetch_log.json", { items: [] }); const bySrc = {}; for (const it of fl.items) { const s = (bySrc[it.source] = bySrc[it.source] || { name: it.source, ok: 0, fail: 0, kept: 0, last: null }); if (it.ok) { s.ok++; s.last = it.fetched || s.last; } else { s.fail++; if (it.kept_old) s.kept++; } }
const fetched = Object.values(bySrc);
const auto = { schema: 1, generatedAt: new Date().toISOString(), today: TODAY, fb, nfl: nflOut, nflTeam, fpl: fpl ? { gw: fpl.gw, at: fpl.at, fresh: fplFresh } : null, nflStats: nflStats || null, coverage: cov, espnOddsN: espnN, sources: srcLog.concat(fetched.map((s) => ({ id: "fetch:" + s.name, name: s.name, ok: s.fail === 0, at: s.last ? s.last.replace(" ", "T") + ":00" : null, detail: `${s.ok} Dateien ok, ${s.fail} Fehler${s.kept ? " (alte Datei behalten: " + s.kept + ")" : ""}`, n: s.ok }))), notes: { fpl_unmatched: fpl ? fpl.unmatched : [] } };
wj(DATA + "/auto.json", auto);
const sum = (k) => Object.values(cov).reduce((s, c) => s + (c[k] || 0), 0); const nOdds = Object.values(fb).filter((x) => x.odds && x.odds.o).length; const nNflO = Object.values(nflOut).filter((x) => x.odds && (x.odds.ml || x.odds.spread || x.odds.tot)).length;
console.log(`auto.json: ${Object.keys(fb).length} Fußball-, ${Object.keys(nflOut).length} NFL-Spiele; Faktoren form ${sum("form")}, rest ${sum("rest")}, trav ${sum("trav")}, mot ${sum("mot")}, h2h ${sum("h2h")}, wx ${sum("wx")}, inj ${sum("inj")}; Quoten ${nOdds}/${Object.keys(fb).length} (fd ${sum("odds")}, ESPN ${sum("oddsEspn")}, Bovada ${sum("oddsBovada")}, Unibet ${sum("oddsUnibet")}, mehrere ${sum("oddsMulti")}); Zusatzmärkte BTTS ${sum("mBtts")}, Ecken ${sum("mCorners")}, Karten ${sum("mCards")}; NFL-Quoten ${nNflO}/${Object.keys(nflOut).length}`);
