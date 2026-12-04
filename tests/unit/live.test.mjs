import test from "node:test"; import assert from "node:assert/strict";
import { snapshot as S, localFetch, NOW } from "./helpers.mjs";
import * as L from "../../js/live.js"; import * as M from "../../js/model.js";

test("Zeitfunktionen: Berlin/New York/Sommerzeit", () => {
  assert.equal(L.berlinTs(new Date("2026-12-02T17:00:00Z")), "2026-12-02 18:00");
  assert.equal(L.berlinTs(new Date("2026-07-02T16:00:00Z")), "2026-07-02 18:00");
  assert.equal(L.berlinTs(L.zonedToInstant("2026-12-03", "20:15", L.NY)), "2026-12-04 02:15");
  assert.equal(L.berlinTs(L.zonedToInstant("2026-09-13", "13:00", L.NY)), "2026-09-13 19:00");
  assert.deepEqual(L.windowOf(NOW), { from: "2026-12-02 00:00", to: "2026-12-09 00:00", today: "2026-12-02" });
});
test("CSV-Parser: Anführungszeichen, Leerfelder, CRLF", () => {
  const r = L.parseCsv('a,b,c\r\n1,"x,y",\r\n2,"he said ""hi""",z\r\n');
  assert.deepEqual(r, [{ a: "1", b: "x,y", c: "" }, { a: "2", b: 'he said "hi"', c: "z" }]);
});
test("Live-Lauf mit lokalen Rohdaten reproduziert den Snapshot (Fußball-Spielplan)", async () => {
  const r = await L.liveUpdate({ fetchFn: localFetch(), snapshot: S, now: NOW, model: M });
  assert.ok(r.fix, "Fixtures vorhanden");
  const key = (f) => f.slice(0, 4).join("|"); const a = new Set(r.fix.map(key)), b = new Set(S.FB_FIX.map(key));
  const only = [...a].filter((x) => !b.has(x)), miss = [...b].filter((x) => !a.has(x));
  assert.equal(only.length, 0, "nur live: " + only.slice(0, 3)); assert.equal(miss.length, 0, "nur Snapshot: " + miss.slice(0, 3));
  assert.equal(r.fix.length, S.FB_FIX.length);
  const oddsLive = r.fix.filter((f) => f[4]).length, oddsSnap = S.FB_FIX.filter((f) => f[4]).length; assert.equal(oddsLive, oddsSnap, "Quoten aus dem Snapshot übernommen");
});
test("Live-Lauf: NFL-Elo, Spielplan, Verletzungen stimmen mit der Pipeline überein", async () => {
  const r = await L.liveUpdate({ fetchFn: localFetch(), snapshot: S, now: NOW, model: M }); const n = r.nfl; assert.ok(n);
  assert.equal(n.pre, S.NFL_PRE, "NFL_PRE (Elo:Spiele:PF:PA) identisch");
  assert.ok(n.fix.every((f) => /^(REG|WC|DIV|CON|SB)\*?$/.test(f[9])), "Spieltyp (K.o./neutral) je NFL-Spiel: " + n.fix.map((f) => f[9]).join(","));
  assert.deepEqual(n.fix.map((f) => [f[0], f[1], f[2], f[3], f[4], f[7]]), S.NFL_FIX.map((f) => [f[0], f[1], f[2], f[3] === null ? null : f[3], f[4], f[7]]));
  assert.deepEqual(n.inj, S.NFL_INJ, "ESPN-Verletzungen identisch");
  assert.equal(n.lastRes, "2026-11-30");
});
test("Quelle fällt aus: Snapshot bleibt, Status meldet den Fehler", async () => {
  const f = localFetch(); const broken = async (u) => (/openligadb/.test(u) || /nfldata/.test(u) ? { ok: false, status: 503, json: async () => ({}), text: async () => "" } : f(u));
  const r = await L.liveUpdate({ fetchFn: broken, snapshot: S, now: NOW, model: M });
  assert.ok(r.status.filter((s) => !s.ok).length >= 5); assert.equal(r.nfl, undefined, "NFL nicht ersetzt");
  assert.ok(!r.liveComps.includes("BL1") && r.liveComps.includes("E0"));
  assert.ok(r.fix.some((f) => f[1] === "BL1"), "Bundesliga-Spiele aus dem Snapshot bleiben erhalten");
});
test("Wetter: Anstoß-Fenster und Regencode", () => {
  const time = []; for (let h = 0; h < 48; h++) time.push(new Date(Date.UTC(2026, 11, 6, 0, 0) + h * 3600e3).toISOString().slice(0, 16));
  const f = { hourly: { time, temperature_2m: time.map(() => 40), wind_speed_10m: time.map(() => 14.4), precipitation: time.map(() => 0.3), snowfall: time.map(() => 0) } };
  assert.deepEqual(L.weatherFromForecast(f, "2026-12-06 19:00"), [14, 40, 1, 0.3]);
  assert.equal(L.weatherFromForecast(f, "2026-12-20 19:00"), null);
});
test("Quoten-Overrides haben Vorrang", () => {
  const fix = [["2026-12-02 20:00", "E0", "E0|A", "E0|B", "", ""]]; assert.equal(L.attachOdds(fix, [], { "E0|E0|A|E0|B": "2.00/3.30/3.80" })[0][4], "2.00/3.30/3.80");
});
test("Live-Lauf liefert abgeschlossene Ergebnisse (für den Abgleich der Prognosen)", async () => {
  const r = await L.liveUpdate({ fetchFn: localFetch(), snapshot: S, now: NOW, model: M }); const res = r.results; assert.ok(Array.isArray(res));
  const fb = res.filter((x) => x.sp === "fb"), nfl = res.filter((x) => x.sp === "nfl"); assert.ok(fb.length > 30, "Fußball-Ergebnisse " + fb.length); assert.ok(nfl.length >= 6, "NFL-Ergebnisse " + nfl.length);
  for (const x of res) { assert.ok(Number.isInteger(x.hg) && Number.isInteger(x.ag) && x.hg >= 0, JSON.stringify(x)); assert.ok(/^\d{4}-\d\d-\d\d/.test(x.ts)); assert.ok(x.ts.slice(0, 10) >= "2026-10-18" && x.ts.slice(0, 10) <= "2026-12-02", x.ts); }
  const rated = new Set(S.FB_T.map((t) => t[0] + "|" + t[1])); const known = fb.filter((x) => rated.has(x.h) && rated.has(x.a)); assert.ok(known.length / fb.length > 0.6, "Teamschlüssel passen zum Rating-Schlüssel: " + known.length + "/" + fb.length);
  assert.ok(nfl.every((x) => S.NFL_NAMES[x.h] && S.NFL_NAMES[x.a]), "NFL-Kürzel"); assert.equal(new Set(res.map((x) => x.sp + x.ts.slice(0, 10) + x.h + x.a)).size, res.length - (res.length - new Set(res.map((x) => x.sp + x.ts.slice(0, 10) + x.h + x.a)).size), "eindeutig oder dedupliziert");
});

test("gameDay: Berliner Kalendertag, NFL nach Mitternacht, Sommer- und Winterzeit", () => {
  assert.equal(L.gameDay("2026-12-08 02:15"), "2026-12-08", "gespeicherte Berlin-Zeit nach Mitternacht");
  assert.equal(L.gameDay("2026-12-07 23:59"), "2026-12-07");
  assert.equal(L.gameDay("2026-12-08T01:15:00Z"), "2026-12-08", "UTC 01:15 = 02:15 MEZ");
  assert.equal(L.gameDay(new Date("2026-12-07T01:15:00Z")), "2026-12-07");
  assert.equal(L.gameDay("2026-11-30T23:15:00Z"), "2026-12-01", "Winter: 00:15 MEZ ist der Folgetag");
  assert.equal(L.gameDay("2026-06-07T22:15:00Z"), "2026-06-08", "Sommer: 00:15 MESZ ist der Folgetag");
  assert.equal(L.gameDay("2026-06-07T21:59:00Z"), "2026-06-07", "Sommer: 23:59 MESZ bleibt der gleiche Tag");
  assert.equal(L.zonedToInstant("2026-12-07", "20:15", L.NY).toISOString().slice(0, 16), "2026-12-08T01:15");
  assert.equal(L.gameDay(L.zonedToInstant("2026-12-07", "20:15", L.NY)), "2026-12-08", "NFL So 20:15 ET → Mo 02:15 MEZ");
  assert.equal(L.gameDay(L.zonedToInstant("2026-09-13", "13:00", L.NY)), "2026-09-13", "NFL nachmittags ET bleibt derselbe Berliner Tag");
  // Zeitumstellung 2026: 29.03. 02:00 → 03:00, 25.10. 03:00 → 02:00
  assert.equal(L.gameDay("2026-03-28T23:30:00Z"), "2026-03-29", "00:30 MEZ vor dem Sprung");
  assert.equal(L.gameDay("2026-03-29T01:00:00Z"), "2026-03-29", "03:00 MESZ nach dem Sprung");
  assert.equal(L.gameDay("2026-10-24T23:30:00Z"), "2026-10-25", "01:30 MESZ vor der Umstellung");
  assert.equal(L.gameDay("2026-10-25T00:30:00Z"), "2026-10-25", "02:30 MESZ (erste)");
  assert.equal(L.gameDay("2026-10-25T01:30:00Z"), "2026-10-25", "02:30 MEZ (zweite)");
  assert.equal(L.gameDay("2026-10-25T23:00:00Z"), "2026-10-26", "00:00 MEZ ist der Folgetag");
  assert.equal(L.dayLabel("2026-12-02", "2026-12-02"), "Heute");
  assert.equal(L.dayLabel("2026-12-03", "2026-12-02"), "Morgen");
  assert.equal(L.dayLabel("2026-12-05", "2026-12-02"), "Sa 05.12.");
  assert.equal(L.dayName("2026-12-05"), "Sa 05.12.");
});
test("resolvePickDay: Standard Heute, Sprung wenn leer, gewählter leerer Tag bleibt, Alle, Morgen", () => {
  const days = ["2026-12-02", "2026-12-03", "2026-12-05"];
  const today = L.resolvePickDay("2026-12-02", days, null);
  assert.equal(today.day, "2026-12-02"); assert.equal(today.jumped, false); assert.equal(today.all, false);
  const j = L.resolvePickDay("2026-12-01", days, null);
  assert.equal(j.day, "2026-12-02"); assert.equal(j.jumped, true); assert.match(j.hint, /Heute keine Spiele.*Mi 02\.12/);
  const j2 = L.resolvePickDay("2026-12-01", days, "today");
  assert.equal(j2.jumped, true); assert.equal(j2.day, "2026-12-02");
  const empty = L.resolvePickDay("2026-12-02", days, "2026-12-04");
  assert.equal(empty.day, "2026-12-04"); assert.equal(empty.jumped, false); assert.match(empty.hint, /keine Spiele/);
  const all = L.resolvePickDay("2026-12-02", days, "all");
  assert.equal(all.all, true); assert.equal(all.jumped, false);
  assert.equal(L.resolvePickDay("2026-12-02", days, "tomorrow").day, "2026-12-03");
  const no = L.resolvePickDay("2026-12-10", [], null);
  assert.equal(no.day, "2026-12-10"); assert.match(no.hint, /Heute keine Spiele/);
});
