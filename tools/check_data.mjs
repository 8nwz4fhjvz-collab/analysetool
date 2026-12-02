// Plausibilitätsprüfung der Pipeline-Ausgabe (läuft in der CI vor dem Veröffentlichen). Exit 1 = nicht veröffentlichen.
import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
const D = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../data"); const bad = []; const ok = (c, m) => { if (!c) bad.push(m); };
const rd = (f) => { try { return JSON.parse(fs.readFileSync(path.join(D, f), "utf8")); } catch (e) { bad.push(f + " nicht lesbar: " + e.message); return null; } };
const age = (iso) => (Date.now() - Date.parse(iso)) / 3600e3;
const s = rd("snapshot.json"), a = rd("auto.json"), r = rd("results.json"), l = rd("learn.json"), p = rd("predlog.json"), e = rd("esports_battle.json"), v = rd("venues.json");
if (s) { ok(s.FB_FIX && s.FB_FIX.length > 20, "Snapshot: zu wenige Fußballspiele"); ok(s.NFL_FIX && s.NFL_FIX.length > 0, "Snapshot: keine NFL-Spiele"); ok(age(s.generatedAt) < 6, "Snapshot älter als 6 h"); ok(s.FB_T && s.FB_T.length > 300, "Snapshot: zu wenige Teamratings"); }
if (a) { ok(a.schema >= 1 && Object.keys(a.fb).length > 20, "auto.json: zu wenige Fußballspiele"); ok(age(a.generatedAt) < 6, "auto.json älter als 6 h"); ok(a.nflTeam && Object.keys(a.nflTeam.teams).length >= 30, "auto.json: NFL-Teamvergleich fehlt"); const f = Object.values(a.fb).filter((x) => x.na >= 4).length; ok(f > 0.5 * Object.keys(a.fb).length, "auto.json: weniger als die Hälfte der Spiele mit Auto-Faktoren (" + f + ")"); }
if (r) ok(Array.isArray(r.results) && r.results.length > 100, "results.json: zu wenige Ergebnisse");
if (p) ok(Array.isArray(p.preds) && p.preds.length > 0, "predlog.json leer");
if (l) ok(l.backtest && l.backtest.n > 1000, "learn.json: Backtest fehlt");
if (e) ok(e.lines && e.lines.length > 100, "esports_battle.json: zu wenige Spiele");
if (v) ok(Object.keys(v.teams).length > 100, "venues.json: zu wenige Stadionorte");
console.log(bad.length ? "FEHLER:\n- " + bad.join("\n- ") : `Daten ok: ${s ? s.FB_FIX.length : "?"} Fußball-, ${s ? s.NFL_FIX.length : "?"} NFL-Spiele, Auto ${a ? Object.keys(a.fb).length : "?"}, Ergebnisse ${r ? r.results.length : "?"}, Prognose-Log ${p ? p.preds.length : "?"}`);
process.exit(bad.length ? 1 : 0);
