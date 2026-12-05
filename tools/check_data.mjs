// Plausibilitätsprüfung der Pipeline-Ausgabe (läuft in der CI vor dem Veröffentlichen). Exit 1 = nicht veröffentlichen.
import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
const D = process.env.DATA_DIR || path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../data"); const bad = []; const ok = (c, m) => { if (!c) bad.push(m); };
const rd = (f) => { try { return JSON.parse(fs.readFileSync(path.join(D, f), "utf8")); } catch (e) { bad.push(f + " nicht lesbar: " + e.message); return null; } };
const ok_ = (x) => typeof x === "number" && isFinite(x);
const NOW = process.env.CHECK_NOW ? Date.parse(process.env.CHECK_NOW) : Date.now(); const age = (iso) => (NOW - Date.parse(iso)) / 3600e3;
const ft = rd("fb_team.json"), s = rd("snapshot.json"), a = rd("auto.json"), r = rd("results.json"), l = rd("learn.json"), p = rd("predlog.json"), e = rd("esports_battle.json"), v = rd("venues.json");
if (s) { ok(s.FB_FIX && s.FB_FIX.length > 20, "Snapshot: zu wenige Fußballspiele"); ok(s.NFL_FIX && s.NFL_FIX.length > 0, "Snapshot: keine NFL-Spiele"); ok(age(s.generatedAt) < 6, "Snapshot älter als 6 h"); ok(s.FB_T && s.FB_T.length > 300, "Snapshot: zu wenige Teamratings"); }
if (a) { ok(a.schema >= 1 && Object.keys(a.fb).length > 20, "auto.json: zu wenige Fußballspiele"); ok(age(a.generatedAt) < 6, "auto.json älter als 6 h"); ok(a.nflTeam && Object.keys(a.nflTeam.teams).length >= 30, "auto.json: NFL-Teamvergleich fehlt"); const f = Object.values(a.fb).filter((x) => x.na >= 4).length; ok(f > 0.5 * Object.keys(a.fb).length, "auto.json: weniger als die Hälfte der Spiele mit Auto-Faktoren (" + f + ")"); }
if (ft) { const n = Object.keys(ft.teams || {}).length; ok(n >= 200, "fb_team.json: zu wenige Teams (" + n + ")"); ok(Object.values(ft.teams || {}).filter((t) => ok_(t.xgf) || ok_(t.sf)).length >= 150, "fb_team.json: Detailwerte (xG/Schüsse) fehlen"); }
if (r) ok(Array.isArray(r.results) && r.results.length > 100, "results.json: zu wenige Ergebnisse");
if (p) ok(Array.isArray(p.preds) && p.preds.length > 0, "predlog.json leer");
if (l) ok(l.backtest && l.backtest.n > 1000, "learn.json: Backtest fehlt");
if (e) ok(e.lines && e.lines.length > 100, "esports_battle.json: zu wenige Spiele");
if (v) ok(Object.keys(v.teams).length > 100, "venues.json: zu wenige Stadionorte");

// --- Konsistenz: Duplikate, Zeitformat (Berlin-Ortszeit "JJJJ-MM-TT HH:MM"), überfällige offene Spiele, Abdeckung, Saisonwechsel ---
const warn = []; const TS = /^\d{4}-\d\d-\d\d \d\d:\d\d$/; const dup = (arr, kf) => { const seen = new Set(); let d = 0; for (const x of arr) { const k = kf(x); if (seen.has(k)) d++; seen.add(k); } return d; };
const berlinNow = new Date(NOW).toLocaleString("sv-SE", { timeZone: "Europe/Berlin" }).slice(0, 16);
if (s && s.FB_FIX) {
  ok(dup(s.FB_FIX, (f) => f[0] + "|" + f[2] + "|" + f[3]) === 0, "Snapshot: doppelte Fußballspiele (" + dup(s.FB_FIX, (f) => f[0] + "|" + f[2] + "|" + f[3]) + ")");
  ok(s.FB_FIX.every((f) => TS.test(f[0])), "Snapshot: Fußball-Anstoßzeit mit ungültigem Format");
  const overdue = s.FB_FIX.filter((f) => f[0] < new Date(NOW - 6 * 3600e3).toLocaleString("sv-SE", { timeZone: "Europe/Berlin" }).slice(0, 16)).length; if (overdue > 15) warn.push(overdue + " Fußballspiele liegen > 6 h zurück und sind noch offen (Ergebnisquellen prüfen)");
  const by = {}; for (const f of s.FB_FIX) by[f[1]] = (by[f[1]] || 0) + 1; console.log("Abdeckung Fußball (offene Spiele je Wettbewerb):", Object.entries(by).sort().map(([k, v]) => k + " " + v).join(", "));
}
if (s && s.NFL_FIX) { ok(dup(s.NFL_FIX, (f) => f[0] + "|" + f[1] + "|" + f[2]) === 0, "Snapshot: doppelte NFL-Spiele"); ok(s.NFL_FIX.every((f) => TS.test(f[0])), "Snapshot: NFL-Anstoßzeit mit ungültigem Format"); }
if (r && Array.isArray(r.results)) { const dd = dup(r.results, (x) => x.sp + "|" + x.ts + "|" + x.h + "|" + x.a); ok(dd === 0, "results.json: " + dd + " doppelte Ergebnisse"); ok(r.results.every((x) => Number.isInteger(x.hg) && Number.isInteger(x.ag) && x.hg >= 0 && x.ag >= 0 && x.hg < (x.sp === "nfl" ? 90 : 40) && x.ag < (x.sp === "nfl" ? 90 : 40) && (x.sp === "nfl" ? /^\d{4}-\d\d-\d\d/ : TS).test(x.ts)), "results.json: unplausibles Ergebnis oder Zeitformat"); }
// Saisonwechsel: Saisonkürzel (2627 / 2026) sind in pipeline/*.py, *.ts und auto/run.mjs festgelegt (README, „Saisonwechsel“)
if (berlinNow >= "2027-06-15") { const raw = path.resolve(D, "../pipeline/data/raw"); const has = fs.existsSync(raw) && fs.readdirSync(raw).some((f) => /_2728\.csv$/.test(f)); if (!has) warn.push("Saisonwechsel 2027/28: Saisonkürzel in der Pipeline noch nicht angepasst (README › Saisonwechsel)"); }
if (warn.length) console.log("::warning::" + warn.join("; "));
console.log(bad.length ? "FEHLER:\n- " + bad.join("\n- ") : `Daten ok: ${s ? s.FB_FIX.length : "?"} Fußball-, ${s ? s.NFL_FIX.length : "?"} NFL-Spiele, Auto ${a ? Object.keys(a.fb).length : "?"}, Ergebnisse ${r ? r.results.length : "?"}, Prognose-Log ${p ? p.preds.length : "?"}`);
process.exit(bad.length ? 1 : 0);
