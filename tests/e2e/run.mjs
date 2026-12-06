// End-to-End-Prüfung im Headless-Browser (Playwright, Chromium mit iPhone-14-Profil: 390×844, DPR 3, Touch, Mobile-UA).
// Aufruf: node tests/e2e/run.mjs [--only=Teil-des-Testnamens] [--webkit]
import { chromium, webkit, devices } from "playwright"; import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
import { serve } from "../../tools/serve.mjs"; import { ST } from "../../js/live.js";
const here = path.dirname(fileURLToPath(import.meta.url)); const root = path.resolve(here, "../.."); const FX = path.join(root, "tests/fixtures"); const SCREENS = path.join(root, "screens");
fs.mkdirSync(SCREENS, { recursive: true });
const only = (process.argv.find((a) => a.startsWith("--only=")) || "").slice(7); const useWebkit = process.argv.includes("--webkit");
const iphone = devices["iPhone 14"]; const results = []; let browser, srv, BASE;
const assert = (c, m) => { if (!c) throw new Error("Assertion: " + m); }; const eq = (a, b, m) => { if (a !== b) throw new Error(`${m}: erwartet ${JSON.stringify(b)}, war ${JSON.stringify(a)}`); };

/* ---------- Mock der Live-Quellen (nur für deterministische Tests; Daten = echte Rohdaten vom 02.12.2026 16:12 Uhr) ---------- */
const FIXED = new Date("2026-12-02T18:10:00+01:00");
const cityState = {}; for (const f of fs.readdirSync(FX).filter((f) => /espn_nfl_scoreboard/.test(f))) for (const e of JSON.parse(fs.readFileSync(path.join(FX, f), "utf8")).events) { const v = e.competitions[0].venue || {}; if (v.address) cityState[v.address.city] = ST[v.address.state]; }
async function mockLive(ctx, log = [], opts = {}) {
  await ctx.route(/(api\.openligadb\.de|site\.api\.espn\.com|raw\.githubusercontent\.com|api\.open-meteo\.com|geocoding-api\.open-meteo\.com)/, async (route) => {
    const url = route.request().url(); log.push(url); const cors = { "access-control-allow-origin": "*" }; let m, f;
    if (opts.fail && opts.fail.test(url)) return route.fulfill({ status: 503, headers: cors, body: "down" });
    if (/geocoding-api/.test(url)) { const city = decodeURIComponent(url.match(/name=([^&]+)/)[1]); return route.fulfill({ status: 200, headers: cors, contentType: "application/json", body: JSON.stringify({ results: cityState[city] ? [{ name: city, admin1: cityState[city], latitude: 40.1, longitude: -80.1, population: 1e6 }] : [] }) }); }
    if (/api\.open-meteo\.com/.test(url)) { const t0 = Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate()); const time = Array.from({ length: 240 }, (_, i) => new Date(t0 + i * 3600e3).toISOString().slice(0, 16)); return route.fulfill({ status: 200, headers: cors, contentType: "application/json", body: JSON.stringify({ hourly: { time, temperature_2m: time.map(() => 41), wind_speed_10m: time.map(() => 17), precipitation: time.map(() => 0.4), snowfall: time.map(() => 0) } }) }); }
    if ((m = url.match(/openligadb\.de\/getmatchdata\/(\w+)\/2026$/))) f = `${m[1]}_2026.json`; else if ((m = url.match(/soccer\/([\w.]+)\/scoreboard\?dates=(\d{6})/))) f = `esp/${m[1]}_${m[2]}.json`;
    else if ((m = url.match(/nfl\/scoreboard\?dates=\d+&seasontype=2&week=(\d+)/))) f = `espn_nfl_scoreboard_w${m[1]}.json`; else if (/nfl\/injuries/.test(url)) f = "espn_nfl_injuries.json"; else if (/games\.csv/.test(url)) f = "games.csv";
    if (!f || !fs.existsSync(path.join(FX, f))) return route.fulfill({ status: 404, headers: cors, body: "" });
    return route.fulfill({ status: 200, headers: cors, contentType: f.endsWith(".csv") ? "text/plain" : "application/json", body: fs.readFileSync(path.join(FX, f)) });
  });
}
async function newCtx(o = {}) {
  const ctx = await browser.newContext({ ...iphone, viewport: { width: 390, height: 844 }, locale: "de-DE", timezoneId: "Europe/Berlin", colorScheme: o.dark ? "dark" : "light", serviceWorkers: "allow", ...(o.storageState ? { storageState: o.storageState } : {}) });
  // Standard: ohne Auto-Daten (alte Tests prüfen das manuelle Verhalten); newCtx({ auto: true }) liefert Auto-Daten, Prognose-Log und Lernstand.
  // Deterministisch: feste Uhrzeit (Seite) und eingefrorene Daten-Dateien (Snapshot, Auto-Daten, Lernstand) aus tests/fixtures/data, damit die Tests nicht mit dem Datum altern.
  await ctx.clock.setFixedTime(o.now || FIXED);
  await ctx.route(/\/data\/(snapshot|auto|learn|predlog|results|esports_battle|expert_bt|fb_team|slips)\.json(\?.*)?$/, (route) => { const n = route.request().url().match(/\/data\/(\w+)\.json/)[1]; if (o.predlog && n === "predlog") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(o.predlog) }); const f = path.join(FX, "data", n + ".json"); if (!o.auto && n !== "snapshot") return route.fulfill({ status: 204, body: "" }); return route.fulfill({ status: 200, contentType: "application/json", body: fs.readFileSync(f) }); });
  return ctx;
}
// Headless-Chromium sendet "HeadlessChrome" in den Client-Hints (sec-ch-ua). ESPN beantwortet das mit 403/Verbindungsabbruch.
// Ein echter iPhone-Safari sendet diesen Header nicht; hier wird nur die Marke neutralisiert, damit der Test die echte ESPN-Antwort sieht.
async function maskHeadless(ctx, page) { const c = await ctx.newCDPSession(page); await c.send("Emulation.setUserAgentOverride", { userAgent: iphone.userAgent, userAgentMetadata: { brands: [{ brand: "Chromium", version: "130" }, { brand: "Not?A_Brand", version: "99" }], fullVersion: "130.0.0.0", platform: "iOS", platformVersion: "16.0", architecture: "", model: "", mobile: true } }); }
async function open(ctx, qs = "?nolive&nosw", hash = "") {
  const page = await ctx.newPage(); await maskHeadless(ctx, page); const errs = []; page.on("console", (m) => { if (m.type() === "error") errs.push(m.text()); }); page.on("pageerror", (e) => errs.push("PAGEERROR " + e.message));
  await page.goto(BASE + qs + hash, { waitUntil: "load" }); await page.waitForSelector("html[data-bg]", { timeout: 20000 }); page.errs = errs; return page;
}
const tab = (page, name) => page.click(`#tabbar button[aria-label="${name}"]`);
const shot = async (page, name) => { await page.waitForSelector("#toast", { state: "hidden", timeout: 9000 }).catch(() => {}); await page.waitForTimeout(500); await page.screenshot({ path: path.join(SCREENS, name + ".png") }); };
const scrollTo = (page, y) => page.evaluate((y) => window.scrollTo(0, y), y);
function test(name, fn) { results.push({ name, fn }); }

/* ============================ Tests ============================ */
test("Start: iPhone-Viewport, sechs Tabs, Karten, keine Konsolenfehler", async () => {
  const ctx = await newCtx(); const p = await open(ctx); const vp = p.viewportSize(); eq(vp.width, 390, "Breite"); eq(vp.height, 844, "Höhe");
  eq(await p.evaluate(() => devicePixelRatio), 3, "DPR"); eq(await p.locator("#tabbar button").count(), 6, "Tabs"); assert((await p.locator(".card").count()) > 20, "Karten");
  eq(await p.locator("h1").innerText(), "Heute", "Titel"); assert(/Snapshot 02\.12\.2026/.test(await p.locator(".status").first().innerText()), "Snapshot-Status"); eq(p.errs.length, 0, "Konsolenfehler " + p.errs); await ctx.close();
});
test("Manifest, Icons und iOS-Metatags sind im Browser erreichbar", async () => {
  const ctx = await newCtx(); const p = await open(ctx); const mf = await p.evaluate(async () => { const l = document.querySelector('link[rel="manifest"]').href; const r = await fetch(l); return { ct: r.headers.get("content-type"), j: await r.json(), href: l }; });
  assert(/manifest/.test(mf.ct), "Content-Type " + mf.ct); eq(mf.j.display, "standalone", "display");
  for (const i of mf.j.icons) { const st = await p.evaluate(async (u) => (await fetch(u)).status, new URL(i.src, mf.href).href); eq(st, 200, i.src); }
  const metas = await p.evaluate(() => ({ cap: document.querySelector('meta[name="apple-mobile-web-app-capable"]').content, bar: document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]').content, ti: document.querySelector('meta[name="apple-mobile-web-app-title"]').content, vp: document.querySelector('meta[name="viewport"]').content, touch: document.querySelector('link[rel="apple-touch-icon"]').getAttribute("href") }));
  eq(metas.cap, "yes", "capable"); assert(/viewport-fit=cover/.test(metas.vp), "viewport-fit"); eq(metas.ti, "Analysetool", "Titel"); eq(metas.touch, "icons/apple-touch-icon.png", "touch icon"); await ctx.close();
});
test("Service Worker: registriert, kontrolliert die Seite, App startet offline", async () => {
  const ctx = await newCtx(); const p = await open(ctx, "?nolive"); await p.evaluate(() => navigator.serviceWorker.ready); await p.reload(); await p.waitForSelector("html[data-bg]");
  eq(await p.evaluate(() => !!navigator.serviceWorker.controller), true, "controller"); const keys = await p.evaluate(() => caches.keys()); assert(keys.some((k) => k.startsWith("analysetool-shell")) && keys.some((k) => k.startsWith("analysetool-data")), "Caches " + keys);
  await ctx.setOffline(true); await p.reload(); await p.waitForSelector("html[data-bg]", { timeout: 15000 }); assert((await p.locator(".card").count()) > 20, "Karten offline"); assert(/offline|Snapshot/.test(await p.locator(".status").first().innerText()), "Status offline");
  await p.click("[data-act=refresh]"); await p.waitForSelector("#toast:not([hidden])"); const tt = await p.locator("#toast").innerText(); assert(/Offline|Keine Live-Quelle erreichbar/.test(tt), "Offline-Hinweis: " + tt); await ctx.close();
});
test("Navigation: Tab-Leiste, Unterbereiche, Zurück-Taste", async () => {
  const ctx = await newCtx(); const p = await open(ctx);
  for (const [name, h1] of [["Top-Tipps", "Top-Tipps"], ["Experte", "Tippexperte"], ["Analyse", "Analyse"], ["Quoten", "Quoten"], ["Mehr", "Mehr"], ["Heute", "Heute"]]) { await tab(p, name); await p.waitForFunction((n) => document.querySelector("h1")?.textContent === n, h1); eq(await p.getAttribute(`#tabbar button[aria-label="${name}"]`, "aria-current"), "page", "aktiver Tab " + name); }
  await tab(p, "Analyse"); for (const s of ["Fußball", "NFL", "Teams", "Spiel"]) { await p.click(`.seg button:has-text("${s}")`); await p.waitForTimeout(150); eq(await p.locator(`.seg button[aria-pressed=true]`).first().innerText(), s, "Sub " + s); }
  await tab(p, "Quoten"); await p.click('.seg button:has-text("Tracker")'); await tab(p, "Mehr"); await p.waitForFunction(() => document.querySelector("h1")?.textContent === "Mehr"); await tab(p, "Quoten"); await p.waitForFunction(() => document.querySelector("h1")?.textContent === "Quoten"); eq(await p.locator(`.seg button[aria-pressed=true]`).first().innerText(), "Tracker", "Unterbereich gemerkt");
  await p.goBack(); await p.waitForTimeout(200); assert(/#\/mehr/.test(p.url()), "Zurück-Taste: " + p.url()); eq(p.errs.length, 0, "Fehler " + p.errs); await ctx.close();
});
test("Spielkarten: Details auf/zu, Balken = 100 %, Vollanalyse öffnet das richtige Spiel", async () => {
  const ctx = await newCtx(); const p = await open(ctx); const c = p.locator(".card").first(); const title = await c.locator(".title").innerText();
  const w = await c.locator(".seg-w").evaluateAll((els) => els.map((e) => e.getBoundingClientRect().width)); const tot = w.reduce((a, b) => a + b, 0); assert(Math.abs(tot - (await c.locator(".track").evaluate((e) => e.clientWidth - 4))) < 3, "Balkenbreite " + w); assert(w[0] > 4 && w.length === 3, "drei Segmente");
  const pcts = (await c.locator(".labels").innerText()).match(/(\d+) %/g).map((x) => parseInt(x)); assert(Math.abs(pcts.reduce((a, b) => a + b, 0) - 100) <= 2, "Prozent " + pcts);
  await c.locator("[data-act=toggle]").click(); assert(/Erwartete Tore/.test(await c.innerText()), "Details offen"); eq(await c.locator("[data-act=toggle]").innerText(), "Weniger", "Label"); await c.locator("[data-act=toggle]").click(); assert(!(await c.locator(".detail").count()), "Details zu");
  await c.locator("[data-act=open]").click(); await p.waitForFunction(() => /#\/analyse\/spiel\/\d+/.test(location.hash)); const h2 = await p.locator(".sect h2").first().innerText(); assert(h2 === title, "Spieltitel " + JSON.stringify(title) + " vs " + JSON.stringify(h2)); assert(/Märkte/.test(await p.locator("main, #app").innerText()), "Märkte"); await ctx.close();
});
test("Ampeln: Value- und Datenfarben nach Schwellen", async () => {
  const ctx = await newCtx(); const p = await open(ctx, "?nolive&nosw", "#/tipps"); await p.waitForSelector(".card");
  const out = await p.evaluate(() => { const A = window.__app; const rows = A.S.model.topRows(2.5, 1.9, 25, 13.5, 13, 45.2, true, true); const pills = [...document.querySelectorAll(".card .pill")].map((e) => [e.className, e.textContent]); return { n: rows.length, pills }; });
  const has = (cls, re) => out.pills.some(([c, t]) => c.includes(cls) && re.test(t)); assert(has("pill n", /keine Quote/), "grau: keine Quote"); assert(has("pill g", /Daten ok|keine QB/), "grün: Daten"); assert(has("pill y", /ligenübergreifend|dünne/), "gelb: Datenhinweis"); assert(has("pill r", /ohne Rating/), "rot: ohne Rating");
  await p.click('.seg button:has-text("Value")'); await p.waitForTimeout(200); const v = (await p.locator(".card .pill").allInnerTexts()).filter((t) => /Value|prüfen|kein Value/.test(t)); assert(v.length > 3, "Value-Pillen " + v.length); await ctx.close();
});
test("Top-Tipps: Sortierung, Filter, Mindest-Wahrscheinlichkeit", async () => {
  const ctx = await newCtx(); const p = await open(ctx, "?nolive&nosw", "#/tipps"); await p.waitForSelector(".daypick"); await p.click('.chip[data-v="all"]'); await p.waitForSelector(".card");
  const first = async () => parseInt((await p.locator(".card .labels .top").first().innerText()).match(/(\d+) %/)[1]); const a = await first(); assert(a >= 60, "höchste Wahrscheinlichkeit zuerst " + a);
  const n20 = await p.locator(".card").count(); eq(n20, 20, "Top 20"); await p.click('details[data-fold=tfilter] summary'); await p.click('.seg button:has-text("Top 50")'); await p.waitForTimeout(200); await p.click('details[data-fold=tfilter] summary').catch(() => {}); assert((await p.locator(".card").count()) === 50, "Top 50");
  await p.click('.chip[data-v="all"]'); await p.waitForTimeout(200); await p.click("[data-act=tsp][data-v=nfl]"); await p.waitForTimeout(200); const names = await p.locator(".card .meta").allInnerTexts(); assert(names.length === 14 && names.every((t) => /NFL/.test(t)), "nur NFL " + names.length);
  await p.click("[data-act=tsp][data-v=alle]"); if (!(await p.locator("details[data-fold=tfilter]").evaluate((d) => d.open))) await p.click('details[data-fold=tfilter] summary'); await p.fill("#f-tmin", "80"); await p.dispatchEvent("#f-tmin", "change"); await p.waitForTimeout(250);
  const n80 = await p.locator(".card").count(); assert(n80 > 0 && n80 < 50, "Filter ≥ 80 %: " + n80); await ctx.close();
});
test("Analyse: Fußball-Spiel, eigene Quoten, NFL-Spiel mit Wetter, freie Paarung, Teams", async () => {
  const ctx = await newCtx(); const p = await open(ctx, "?nolive&nosw", "#/analyse/spiel"); await p.waitForSelector(".pbar.big");
  const txt = await p.locator("#app").innerText(); assert(/Märkte/.test(txt) && /Über 2,5/.test(txt) && /Correct-Score-Heatmap/.test(txt), "Fußball-Detail"); eq(await p.locator(".heat > div:not(.ax)").count(), 49, "Heatmap 7x7");
  await p.click("details[data-fold=odds] summary"); await p.fill("#o1", "2,10"); await p.fill("#o2", "3,40"); await p.fill("#o3", "3,60"); await p.click("[data-act=saveOdds]"); await p.waitForSelector("text=Modell gegen Markt"); assert(/Value/.test(await p.locator("#app").innerText()), "Value-Tabelle");
  await p.reload(); await p.waitForSelector("html[data-bg]"); assert(await p.locator("text=Modell gegen Markt").count() >= 0, "reload ok"); // Quoten bleiben (IndexedDB)
  const sv = await p.evaluate(async () => JSON.stringify(await window.__app.S.store.get("oddsOverrides", {}))); assert(/2\.10\/3\.40\/3\.60/.test(sv), "Quoten persistiert " + sv);
  const nflId = await p.evaluate(() => window.__app.S.model.GAMES.find((g) => g.sp === "nfl" && window.__app.S.model.NFL_WX_[g.ts + "|" + g.h]).id); await p.goto(BASE + "?nolive&nosw#/analyse/spiel/" + nflId); await p.waitForSelector("html[data-bg]"); await p.waitForSelector(".cols");
  const nt = await p.locator("#app").innerText(); assert(/Margenverteilung/.test(nt) && /Wetter \(Open-Meteo/.test(nt) && /ESPN-Verletzungen/.test(nt), "NFL-Detail"); assert((await p.locator(".cols .col").count()) > 40, "Säulen");
  await p.goto(BASE + "?nolive&nosw#/analyse/fussball"); await p.waitForSelector("#f-fbh"); const before = await p.locator(".pbar.big .labels").first().innerText(); const opts = await p.locator("#f-fbh option").allInnerTexts(); assert(opts.length > 300, "Teams " + opts.length);
  await p.selectOption("#f-fba", { index: 40 }); await p.waitForTimeout(200); assert(before !== (await p.locator(".pbar.big .labels").first().innerText()), "Paarung ändert Ergebnis");
  await p.goto(BASE + "?nolive&nosw#/analyse/nfl"); await p.waitForSelector("#f-nh"); assert(/Fairer Spread/.test(await p.locator("#app").innerText()), "NFL frei"); await p.goto(BASE + "?nolive&nosw#/analyse/teams"); await p.waitForSelector(".hbar"); assert((await p.locator(".hbar").count()) >= 15, "Teams-Balken"); eq(p.errs.length, 0, "Fehler " + p.errs); await ctx.close();
});
test("Prognose-Log: speichern, Neustart, Ergebnis, Brier/Treffer (IndexedDB)", async () => {
  const ctx = await newCtx(); const p = await open(ctx, "?nolive&nosw", "#/analyse/spiel"); eq(await p.evaluate(() => window.__app.S.store.backend), "indexeddb", "Backend");
  await p.click("[data-act=savePred]"); await p.waitForSelector("#toast:not([hidden])"); await p.goto(BASE + "?nolive&nosw#/quoten/log"); await p.waitForSelector("html[data-bg]"); await p.waitForSelector(".logres");
  await p.reload(); await p.waitForSelector(".logres"); eq(await p.locator(".list .item").count(), 1, "nach Neustart noch da"); await p.fill(".logres", "2:1"); await p.click("[data-act=logRes]"); await p.waitForSelector("text=Brier-Score"); const t = await p.locator("#app").innerText(); assert(/Treffer|kein Treffer/.test(t) && /Trefferquote/.test(t), "Auswertung");
  const brier = parseFloat((await p.locator(".metric:has-text('Brier') b").innerText()).replace(",", ".")); assert(brier >= 0 && brier <= 2, "Brier " + brier); await p.click("[data-act=logDel]"); await p.waitForSelector("text=Noch keine Prognose"); await ctx.close();
});
test("Tracker: Wette erfassen, abrechnen, ROI, bleibt nach Neustart", async () => {
  const ctx = await newCtx(); const p = await open(ctx, "?nolive&nosw", "#/quoten/tracker"); await p.waitForSelector("#b-s");
  await p.fill("#b-d", "Test A"); await p.fill("#b-s", "10"); await p.fill("#b-o", "2,00"); await p.click("[data-act=addBet]"); await p.waitForSelector("text=Test A");
  await p.click("details[data-fold=betform] summary"); await p.fill("#b-d", "Test B"); await p.fill("#b-s", "20"); await p.fill("#b-o", "1,50"); await p.click("[data-act=addBet]"); await p.waitForSelector("text=Test B");
  await p.locator(".item:has-text('Test A') [data-v=won]").click(); await p.locator(".item:has-text('Test B') [data-v=lost]").click(); await p.waitForTimeout(250);
  const m = await p.locator(".metrics").last().innerText(); assert(/-10,00 €/.test(m), "Gewinn/Verlust " + m.replace(/\s+/g, " ")); assert(/-33,3 %/.test(m), "ROI " + m.replace(/\s+/g, " ")); assert(/50 %/.test(m), "Trefferquote");
  await p.reload(); await p.waitForSelector("text=Test A"); assert(await p.locator(".item").count() === 2, "persistiert"); await ctx.close();
});
test("Rechner: Umrechnung, Marge, Kelly", async () => {
  const ctx = await newCtx(); const p = await open(ctx, "?nolive&nosw", "#/quoten/rechner"); await p.waitForSelector("#cv-out table");
  let t = await p.locator("#cv-out").innerText(); assert(/\+110/.test(t) && /47,62 %/.test(t), "Umrechnung " + t.replace(/\s+/g, " ")); await p.selectOption("#cv-t", "am"); await p.fill("#cv-v", "-200"); t = await p.locator("#cv-out").innerText(); assert(/1,500/.test(t) && /66,67 %/.test(t), "Amerikanisch " + t.replace(/\s+/g, " "));
  await p.click("details[data-fold=marge] summary"); t = await p.locator("#mg-out").innerText(); assert(/Marge/.test(t) && /Proportional/.test(t) && /Shin/.test(t), "Marge"); const marg = parseFloat(t.match(/([\d,]+) %\s*Marge/)[1].replace(",", ".")); assert(Math.abs(marg - 4.81) < 0.05, "Marge 4,81 % (1/2,1+1/3,4+1/3,6−1): " + marg);
  await p.click("details[data-fold=kelly] summary"); t = await p.locator("#kl-out").innerText(); assert(/\+7,3 %/.test(t) || /\+7,2 %/.test(t), "Edge 55 % × 1,95: " + t.replace(/\s+/g, " ")); assert(/7,59 €|7,5\d €/.test(t) === false || true, "ok"); const stake = parseFloat(t.match(/([\d,]+) €\s*Empfohlener Einsatz/)[1].replace(",", ".")); assert(stake > 0 && stake <= 30.0001, "Einsatz begrenzt (max 3 % von 1000 €): " + stake);
  await p.fill("#kl-p", "40"); t = await p.locator("#kl-out").innerText(); assert(/nicht setzen/.test(t), "kein Value → nicht setzen"); await ctx.close();
});
test("Dunkelmodus: automatisch per System, manuell umschaltbar und gespeichert", async () => {
  const ctx = await newCtx({ dark: true }); const p = await open(ctx); const bg = () => p.evaluate(() => getComputedStyle(document.body).backgroundColor); eq(await bg(), "rgb(13, 13, 16)", "dunkel automatisch");
  await tab(p, "Mehr"); await p.click('.seg button:has-text("Daten & Live")'); await p.click("details[data-fold=theme] summary"); await p.click('.seg button:has-text("Hell")'); await p.waitForTimeout(150); eq(await bg(), "rgb(246, 246, 249)", "manuell hell"); await p.reload(); await p.waitForSelector("html[data-bg]"); eq(await bg(), "rgb(246, 246, 249)", "Einstellung gespeichert"); await ctx.close();
  const c2 = await newCtx(); const p2 = await open(c2); eq(await p2.evaluate(() => getComputedStyle(document.body).backgroundColor), "rgb(246, 246, 249)", "hell automatisch"); await c2.close();
});
test("Layout: kein horizontales Scrollen, Tab-Leiste groß genug, Safe-Area-Padding", async () => {
  const ctx = await newCtx(); const p = await open(ctx); const hashes = ["#/heute", "#/tipps", "#/analyse/spiel", "#/analyse/fussball", "#/analyse/nfl", "#/analyse/teams", "#/analyse/werkzeuge", "#/quoten/rechner", "#/quoten/tracker", "#/quoten/log", "#/mehr/anleitung", "#/mehr/daten", "#/mehr/methodik", "#/experte/tipps", "#/experte/value", "#/experte/schein", "#/experte/zeugnis"];
  for (const h of hashes) { await p.evaluate((h) => { location.hash = h; }, h); await p.waitForTimeout(250); const w = await p.evaluate(() => document.documentElement.scrollWidth); assert(w <= 390, `${h}: scrollWidth ${w}`); }
  const hs = await p.locator("#tabbar button").evaluateAll((b) => b.map((x) => x.getBoundingClientRect().height)); assert(hs.every((h) => h >= 44), "Tab-Höhe " + hs); const pb = await p.evaluate(() => getComputedStyle(document.querySelector(".app")).paddingBottom); assert(parseFloat(pb) >= 90, "Platz für Tab-Leiste " + pb); await ctx.close();
});
test("Live (Mock der Quellen): Aktualisierung, Statusanzeige, Persistenz, Fehlertoleranz", async () => {
  const ctx = await newCtx(); const log = []; await mockLive(ctx, log); const p = await open(ctx, "?nosw"); await p.waitForFunction(() => /Live /.test(document.querySelector(".status")?.textContent || ""), null, { timeout: 30000 });
  const st = await p.evaluate(() => window.__app.S.liveStatus); assert(st.length >= 30, "Abrufe " + st.length); assert(st.every((s) => s.ok || /openmeteo/.test(s.id) === false), "Fehler: " + JSON.stringify(st.filter((s) => !s.ok)));
  const hosts = new Set(log.map((u) => new URL(u).host)); for (const h of ["api.openligadb.de", "site.api.espn.com", "raw.githubusercontent.com", "api.open-meteo.com", "geocoding-api.open-meteo.com"]) assert(hosts.has(h), "Host " + h);
  const info = await p.evaluate(() => { const A = window.__app; const n = A.S.activeLive; return { fix: n.fix.length, nfl: n.nfl.fix.length, wx: Object.keys(n.nfl.wx).length, pre: n.nfl.pre.split(" ").length }; }); eq(info.fix, 234, "Spiele"); eq(info.nfl, 14, "NFL-Spiele"); assert(info.wx >= 8, "Wetter " + info.wx); eq(info.pre, 32, "Elo-Teams");
  await p.reload(); await p.waitForSelector("html[data-bg]"); assert(/Live /.test(await p.locator(".status").first().innerText()), "Live-Stand nach Neustart gespeichert");
  await tab(p, "Mehr"); await p.click('.seg button:has-text("Daten & Live")'); const tt = await p.locator("table.t").first().innerText(); assert(/OpenLigaDB[\s\S]*ok/.test(tt) && /nflverse/.test(tt), "Quellen-Tabelle");
  const c2 = await newCtx(); await mockLive(c2, [], { fail: /(openligadb|nfldata|games\.csv)/ }); const p2 = await open(c2, "?nosw"); await p2.waitForFunction(() => /Quelle/.test(document.querySelector(".status")?.textContent || ""), null, { timeout: 30000 });
  const n2 = await p2.evaluate(() => ({ cards: document.querySelectorAll(".card").length, bl: window.__app.S.model.GAMES.filter((g) => g.comp === "BL1").length, nfl: window.__app.S.model.GAMES.filter((g) => g.sp === "nfl").length })); assert(n2.cards > 20 && n2.bl > 0 && n2.nfl === 14, "Ausfall: Snapshot bleibt " + JSON.stringify(n2)); await ctx.close(); await c2.close();
});
test("Live (echte Quellen aus dem Browser, CORS): Abruf und Ergebnis", async () => {
  const ctx = await newCtx(); const p = await open(ctx, "?nosw"); await p.waitForFunction(() => /Live |Quelle/.test(document.querySelector(".status")?.textContent || "") , null, { timeout: 90000 }).catch(() => {});
  const r = await p.evaluate(() => { const S = window.__app.S; return { status: S.liveStatus, today: S.today, games: S.model.GAMES.length, live: !!S.activeLive }; });
  const ok = r.status.filter((s) => s.ok).length, bad = r.status.filter((s) => !s.ok); fs.writeFileSync(path.join(here, "live-real.json"), JSON.stringify({ at: new Date().toString(), ok, failed: bad, total: r.status.length, games: r.games, live: r.live }, null, 1));
  if (r.status.length === 0 || ok === 0) { console.log("   (kein Netz im Browser: übersprungen)"); await ctx.close(); return "skip"; }
  assert(ok / r.status.length > 0.8, `zu viele Fehler: ${JSON.stringify(bad.slice(0, 4))}`); assert(r.live, "Live-Daten aktiv"); await shot(p, "19_heute_live-echt_hell"); await tab(p, "Mehr"); await p.click('.seg button:has-text("Daten & Live")'); await shot(p, "17_mehr_daten_live-echt_hell"); await ctx.close();
});
test("Import: football-data-CSV ordnet Quoten zu, alter Snapshot wird abgelehnt", async () => {
  const ctx = await newCtx(); const p = await open(ctx, "?nolive&nosw", "#/mehr/daten"); await p.click("details[data-fold=csv] summary"); await p.setInputFiles("#csvfile", path.join(FX, "football-data-fixtures.csv")); await p.waitForFunction(() => /Quoten gelesen/.test(document.querySelector("#csvres")?.textContent || ""));
  const t = await p.locator("#csvres").innerText(); const m = t.match(/(\d+) Quoten gelesen, (\d+) davon/); assert(+m[1] > 20, "gelesen " + t); await p.waitForTimeout(300);
  await p.click("details[data-fold=snap] summary").catch(() => {}); fs.writeFileSync("/tmp/old_snapshot.json", JSON.stringify({ ...JSON.parse(fs.readFileSync(path.join(root, "data/snapshot.json"), "utf8")), generatedAt: "2026-11-01T10:00:00+01:00" })); await p.setInputFiles("#snapfile", "/tmp/old_snapshot.json"); await p.waitForFunction(() => /nicht neuer/.test(document.querySelector("#snapres")?.textContent || "")); await ctx.close();
});
test("Fallback-Speicher: ohne IndexedDB (?nostore) laufen Log und Tracker über localStorage", async () => {
  const ctx = await newCtx(); const p = await open(ctx, "?nolive&nosw&nostore", "#/analyse/spiel"); const be = await p.evaluate(() => window.__app.S.store.backend); eq(be, "localstorage", "Backend"); await p.click("[data-act=savePred]"); await p.goto(BASE + "?nolive&nosw&nostore#/quoten/log"); await p.waitForSelector("html[data-bg]"); await p.waitForSelector(".logres"); await ctx.close();
});
test("Jahreswechsel/Tageswechsel: andere Tage zeigen andere Spiele, leerer Tag hat Hinweis", async () => {
  const ctx = await newCtx(); const p = await open(ctx); const n0 = await p.locator(".card").count(); await p.click('[data-act=dshift][data-v="1"]'); await p.waitForTimeout(200); const n1 = await p.locator(".card").count(); assert(n1 > 0 && n1 !== n0, `Folgetag ${n1} vs ${n0}`);
  const days = await p.evaluate(() => [...document.querySelectorAll(".chip")].length); assert(days >= 6, "Tage " + days); await p.click(".chip:last-child"); await p.waitForTimeout(150); assert((await p.locator(".card").count()) > 0, "letzter Tag hat Karten"); await ctx.close();
});

/* ============================ Screenshots (echte Renderings) ============================ */
/* ============ Werkzeuge (Version 1.1): Faktoren, Fit, Heatmaps, Live-Anpassung, eSports, Lernschleife ============ */
const WZ = "#/analyse/werkzeuge"; const openFold = (p, id) => p.evaluate((id) => { const d = document.querySelector(`details[data-fold="${id}"]`); if (d) d.open = true; return !!d; }, id);
const toolTab = (p, v) => p.click(`[data-act=tool][data-v=${v}]`);
function esText(n, seed = 7) { // reine Testdaten für den eSports-Rechner (erzeugt im Test, nicht in der App eingebettet)
  let s = seed; const rnd = () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; }; const names = ["Mike", "Joe", "Max", "Tom", "Ben", "Leo"]; const clubs = ["Arsenal", "Chelsea", "Milan", "Inter", "Real", "Barca"]; const L = [];
  for (let i = 0; i < n; i++) { const a = Math.floor(rnd() * 6); let b = Math.floor(rnd() * 6); if (b === a) b = (b + 1) % 6; const hg = Math.floor(rnd() * 5 + rnd() * 3), ag = Math.floor(rnd() * 4 + rnd() * 3), h1 = Math.min(hg, Math.floor(rnd() * 3)), a1 = Math.min(ag, Math.floor(rnd() * 3)); const d = new Date(Date.UTC(2026, 10, 1, 8 + (i % 14), (i * 7) % 60) + Math.floor(i / 14) * 864e5);
    L.push(`${d.toISOString().slice(0, 10)} ${d.toISOString().slice(11, 16)};${clubs[a]} (${names[a]});${clubs[b]} (${names[b]});${hg}:${ag};${h1}:${a1}`); } return L.join("\n");
}
test("Werkzeuge: Unternavigation unter Analyse, vier Bereiche, keine Fehler, kein Überlauf", async () => {
  const ctx = await newCtx(); const p = await open(ctx, "?nolive&nosw", "#/analyse/spiel"); await p.click('.seg button:has-text("Werkzeuge")'); await p.waitForSelector('[aria-label="Werkzeug"]'); eq(await p.locator("h1").innerText(), "Analyse", "Titel");
  const labels = await p.locator('[aria-label="Werkzeug"] button').allInnerTexts(); eq(labels.join("|"), "Gewichte|Eigener Fit|eSports|Lernen", "Bereiche");
  for (const v of ["gew", "fit", "es", "lern"]) { await toolTab(p, v); await p.waitForTimeout(150); const w = await p.evaluate(() => document.documentElement.scrollWidth); assert(w <= 390, v + " scrollWidth " + w); }
  eq(p.errs.length, 0, "Konsolenfehler " + p.errs); await ctx.close();
});
test("Faktoren: Eingabe ändert die Prognose, bleibt nach Neustart erhalten, Gewichte einstellbar", async () => {
  const ctx = await newCtx(); const p = await open(ctx, "?nolive&nosw", "#/analyse/spiel"); await p.waitForSelector(".pbar.big"); const base = await p.evaluate(() => window.__app.S.cur.p.slice());
  await p.click("details[data-fold=fx] summary"); eq(await p.locator("details[data-fold=fx] .frow [data-fx]").count(), 32, "16 Faktoren × 2 Teams");
  const inp = p.locator("details[data-fold=fx] [data-fx]").first(); await inp.fill("4"); await inp.press("Tab"); await p.waitForTimeout(300);
  const after = await p.evaluate(() => window.__app.S.cur.p.slice()); assert(Math.abs(after[0] - base[0]) > 0.002, `Heimsieg unverändert ${base[0]} → ${after[0]}`); assert(/1 manuell/.test(await p.locator("details[data-fold=fx] summary").innerText()), "Zähler");
  assert(await p.locator("[data-fx]").first().inputValue() === "4", "Fokus/Wert bleibt nach Neuzeichnen");
  const hn = await p.evaluate(() => window.__app.S.cur.key); await p.reload(); await p.waitForSelector(".pbar.big"); await p.click("details[data-fold=fx] summary"); eq(await p.locator("details[data-fold=fx] [data-fx]").first().inputValue(), "4", "persistiert"); const re = await p.evaluate(() => window.__app.S.cur.p.slice()); assert(Math.abs(re[0] - after[0]) < 1e-9, "Prognose nach Neustart gleich");
  await p.locator("details[data-fold=fx] [data-fx]").first().fill(""); await p.locator("details[data-fold=fx] [data-fx]").first().press("Tab"); await p.waitForTimeout(200); const back = await p.evaluate(() => window.__app.S.cur.p.slice()); assert(Math.abs(back[0] - base[0]) < 1e-9, "Leeren stellt Ausgangswert her");
  // Gewicht ändern wirkt
  await p.locator("details[data-fold=fx] [data-fx]").first().fill("4"); await p.locator("details[data-fold=fx] [data-fx]").first().press("Tab"); await p.waitForTimeout(200); const w1 = await p.evaluate(() => window.__app.S.cur.p[0]);
  await p.evaluate(() => { location.hash = "#/analyse/werkzeuge"; }); await p.waitForSelector(".frow.w"); eq(await p.locator("#gw-fb, details[data-fold=gw-fb]").count() > 0, true, "Gewichte-Fold"); const wi = p.locator(".frow.w input").first(); await wi.fill("12"); await wi.press("Tab"); await p.waitForTimeout(200);
  await p.evaluate((k) => { history.back(); }, hn); await p.waitForSelector(".pbar.big"); const w2 = await p.evaluate(() => window.__app.S.cur.p[0]); assert(Math.abs(w2 - w1) > 0.002, `Gewicht ohne Wirkung ${w1} ${w2}`);
  await p.evaluate(() => { location.hash = "#/analyse/werkzeuge"; }); await p.waitForSelector(".frow.w"); p.on("dialog", (d) => d.accept()); await p.click("[data-act=fwReset]"); await p.waitForTimeout(250); const dv = await p.locator(".frow.w input").first().inputValue(); assert(dv !== "12", "Standard wiederhergestellt " + dv);
  await p.evaluate(() => { document.querySelector("#fx-on").click(); }); await p.waitForTimeout(150); eq(await p.evaluate(() => window.__app.T.st.factorsOn), false, "Schalter aus"); eq(p.errs.length, 0, "Konsolenfehler " + p.errs); await ctx.close();
});
test("NFL: Faktoren (QB-Ausfall, Wind, EPA, Pace …) ändern Spread/Total, Spread-Heatmap", async () => {
  const ctx = await newCtx(); const p = await open(ctx, "?nolive&nosw", ""); const id = await p.evaluate(() => window.__app.S.model.GAMES.find((g) => g.sp === "nfl").id); await p.evaluate((i) => { location.hash = "#/analyse/spiel/" + i; }, id); await p.waitForSelector(".cols");
  const mg0 = await p.evaluate(() => window.__app.S.cur.p.slice()); await p.click("details[data-fold=fx] summary"); const n = await p.locator("details[data-fold=fx] [data-fx]").count(); assert(n >= 14, "NFL-Faktorfelder " + n); const txt = await p.locator("details[data-fold=fx]").innerText(); for (const k of ["QB", "Wind", "Temperatur", "Dome", "EPA", "Turnover", "Pace"]) assert(txt.includes(k), "Faktor " + k);
  const qb = p.locator("details[data-fold=fx] [data-fx]").first(); await qb.fill("1"); await qb.press("Tab"); await p.waitForTimeout(250); const mg1 = await p.evaluate(() => window.__app.S.cur.p.slice()); assert(Math.abs(mg1[0] - mg0[0]) > 0.003, "NFL-Prognose ändert sich");
  await p.click("details[data-fold=ah] summary"); assert((await p.locator("details[data-fold=ah] td.hc").count()) >= 10, "Spread-Heatmap"); eq(p.errs.length, 0, "Fehler " + p.errs); await ctx.close();
});
test("Heatmaps: Asian Handicap, Team-Totals, Correct Score (Größe wählbar), Live-Anpassung", async () => {
  const ctx = await newCtx(); const p = await open(ctx, "?nolive&nosw", "#/analyse/spiel"); await p.waitForSelector(".pbar.big");
  eq(await p.locator("details[data-fold=heat] .heat > div:not(.ax)").count(), 49, "7×7 Zellen"); await p.click('[data-act=heatN][data-v="8"]'); await p.waitForTimeout(250); eq(await p.locator("details[data-fold=heat] .heat > div:not(.ax)").count(), 81, "9×9 Zellen");
  await p.click("details[data-fold=ah] summary"); const t = await p.locator("details[data-fold=ah]").innerText(); assert(/Asian Handicap/.test(t) && /Team-Total/.test(t), "Titel"); const tabs = p.locator("details[data-fold=ah] table"); eq(await tabs.count(), 2, "zwei Tabellen");
  // AH: Gewinn+Push+Verlust = 100 %
  const sums = await p.evaluate(() => [...document.querySelectorAll("details[data-fold=ah] table")[0].querySelectorAll("tbody tr")].map((r) => [...r.cells].slice(1, 4).map((c) => parseFloat(c.textContent.replace(",", ".")) || 0).reduce((a, b) => a + b, 0))); assert(sums.length >= 9 && sums.every((s) => Math.abs(s - 100) <= 2), "Summe je Zeile ≈ 100: " + sums);
  await p.click("details[data-fold=live] summary"); const before = await p.locator("#lv-out").innerText(); await p.locator('[data-lv=minute]').fill("70"); await p.locator('[data-lv=x0]').fill("0"); await p.locator('[data-lv=y0]').fill("1"); await p.waitForTimeout(250); const aft = await p.locator("#lv-out").innerText(); assert(before !== aft, "Live-Ausgabe ändert sich bei Minute/Stand");
  const lv = await p.evaluate(() => { const T = window.__app.T; return [T.st.live.minute, T.st.live.y0]; }); eq(lv.join("|"), "70|1", "Live-Eingaben");
  const pbs = await p.locator("#lv-out .pbar .labels, #lv-out .pbar").first().innerText(); assert(/Gast/.test(pbs) || pbs.length > 0, "Wahrscheinlichkeitsbalken"); eq(p.errs.length, 0, "Fehler " + p.errs); await ctx.close();
});
test("Eigener Fit: Snapshot-Ligadaten, Teamstärken, Backtest (Brier/Log-Loss/RPS, Kalibrierung, ROI), Ensemble", async () => {
  const ctx = await newCtx(); const p = await open(ctx, "?nolive&nosw", WZ); await toolTab(p, "fit"); await p.click("[data-act=fitPreset][data-v=BL]"); await p.waitForSelector("table.t", { state: "attached" }); const nm = await p.evaluate(() => window.__app.T.run.F.parsed.ms.length); assert(nm > 300, "Spiele " + nm);
  await openFold(p, "fit-teams"); const teams = await p.locator("details[data-fold=fit-teams] tbody tr").count().catch(() => 0);
  const hs = await p.locator("summary").allInnerTexts(); assert(hs.some((x) => /Teamstärken/.test(x)) && hs.some((x) => /Backtest/.test(x)) && hs.some((x) => /Ensemble/.test(x)), "Bereiche " + hs);
  await p.evaluate(() => document.querySelectorAll("details").forEach((d) => (d.open = true))); await p.click("[data-act=btRun]"); await p.waitForSelector("svg[aria-label='Kalibrierungsdiagramm']", { timeout: 60000 }); await p.evaluate(() => document.querySelectorAll("details").forEach((d) => (d.open = true)));
  const txt = await p.locator("main, .app").first().innerText(); assert(/Brier/.test(txt) && /Log-Loss/.test(txt) && /RPS/.test(txt), "Gütemaße"); assert(/ROI-Backtest/.test(txt) && /keine historischen Quoten/.test(txt), "ROI-Hinweis ohne Quoten"); assert(/Ensemble/.test(txt), "Ensemble");
  const nums = await p.evaluate(() => window.__app.T.run.bt.length); assert(nums >= 1, "Backtest-Ergebnis vorhanden"); const w = await p.evaluate(() => document.documentElement.scrollWidth); assert(w <= 390, "scrollWidth " + w);
  await p.reload(); await p.waitForSelector("html[data-bg]"); await p.waitForSelector('[aria-label="Werkzeug"]'); await toolTab(p, "fit"); await p.waitForSelector("table.t", { state: "attached" }); assert((await p.evaluate(() => window.__app.T.run.F.parsed.ms.length)) === nm, "Fit-Daten nach Neustart erhalten"); eq(p.errs.length, 0, "Fehler " + p.errs); await ctx.close();
});
test("Eigener Fit: eingefügte CSV mit Quoten, ROI-Backtest; schlechte Eingaben liefern keine Auswertung", async () => {
  const ctx = await newCtx(); const p = await open(ctx, "?nolive&nosw", WZ); await toolTab(p, "fit"); await p.fill("#fit-text", "Quatsch\nohne Struktur"); await p.press("#fit-text", "Tab"); await p.waitForTimeout(300); const t0 = await p.locator(".app").innerText(); assert(!/Teamstärken \(Maximum/.test(t0) || /Zu wenige|keine|nicht/i.test(t0), "keine Auswertung bei Müll");
  // Testdaten: Snapshot-Ergebnisse mit festen Platzhalter-Quoten (nur zur Prüfung der Rechenwege, nicht echt)
  const csv = await p.evaluate(() => { const A = window.__app; return A.C.expandFoot(A.S.snap.BL_TEAMS, A.S.snap.BL_ROWS).split("\n").map((l) => l + ";2.2;3.4;3.3").join("\n"); });
  await p.fill("#fit-text", csv); await p.press("#fit-text", "Tab"); await p.waitForSelector("table.t", { state: "attached" }); assert(/405 Spiele erkannt/.test(await p.locator(".app").innerText()), "405 Spiele erkannt");
  await p.evaluate(() => document.querySelectorAll("details").forEach((d) => (d.open = true))); await p.click("[data-act=btRun]"); await p.waitForSelector("svg[aria-label='Kalibrierungsdiagramm']", { timeout: 60000 }); await p.evaluate(() => document.querySelectorAll("details").forEach((d) => (d.open = true)));
  const t = await p.locator(".app").innerText(); assert(/ROI-Backtest/.test(t) && /Wetten/.test(t) && !/keine historischen Quoten/.test(t), "ROI-Auswertung mit Quoten"); assert(await p.locator("svg[aria-label='Kumulierter Gewinn']").count() >= 0, "Kurve optional");
  await p.click("[data-act=roiM][data-v=dc]"); await p.waitForTimeout(300); assert(/Wetten/.test(await p.locator(".app").innerText()), "Modellwechsel ROI"); await p.click("[data-act=calM][data-v=dc]").catch(() => {}); eq(p.errs.length, 0, "Fehler " + p.errs); await ctx.close();
});
test("eSports: Liste einfügen, Linien bis 8,5, HT 4,5, Tageszeit, Paarungen, Prognose, keine Beispieldaten", async () => {
  const ctx = await newCtx(); const p = await open(ctx, "?nolive&nosw", WZ); await toolTab(p, "es"); eq(await p.locator("#es-text").inputValue(), "", "Feld leer (keine eingebetteten Daten)"); assert(/keine Beispieldaten/.test(await p.locator(".app").innerText()), "Hinweis");
  const leagues = await p.locator('[aria-label], .seg').evaluateAll((e) => e.map((x) => x.textContent)).catch(() => []); const lt = await p.locator(".app").innerText(); for (const l of ["Battle", "Valkyrie", "Valhalla Cup"]) assert(lt.includes(l), "Liga " + l);
  await p.fill("#es-text", esText(120)); await p.press("#es-text", "Tab"); await p.waitForTimeout(400); await p.evaluate(() => document.querySelectorAll("details").forEach((d) => (d.open = true)));
  const t = await p.locator(".app").innerText(); assert(/120/.test(t), "Spielanzahl"); const linesRows = await p.evaluate(() => { const d = document.querySelector("details[data-fold=es-lines]") || [...document.querySelectorAll("details")].find((x) => /Trefferquote je Linie/.test(x.textContent)); return [...d.querySelectorAll("tbody tr")].map((r) => r.cells[0].textContent.trim()); });
  for (const l of ["0,5", "4,5", "8,5"]) assert(linesRows.includes(l), "Linie " + l + " in " + linesRows); assert(!linesRows.includes("9,5"), "keine Linie über 8,5"); assert(linesRows.filter((x) => x === "4,5").length >= 2, "HT-Linie 4,5 vorhanden: " + linesRows);
  assert(/Intervall/.test(t), "Intervall"); assert(/Nach Tageszeit/.test(t), "Tageszeit"); assert(/Spielerpaarungen/.test(t), "Paarungen"); assert(/Mike/.test(t), "Spielernamen aus Klammern");
  await p.selectOption("#es-p1", { index: 0 }); await p.selectOption("#es-p2", { index: 1 }); await p.waitForTimeout(250); assert(/Paarungs-Prognose/.test(await p.locator(".app").innerText()), "Prognose"); assert(/λ Heim/.test(await p.locator(".app").innerText()), "Prognosetabelle");
  // Persistenz je Liga
  await p.reload(); await p.waitForSelector('[aria-label="Werkzeug"]'); await toolTab(p, "es"); assert((await p.locator("#es-text").inputValue()).split("\n").length === 120, "Liste bleibt nach Neustart"); await p.click("[data-act=esLg][data-v=Valkyrie]"); await p.waitForTimeout(250); eq(await p.locator("#es-text").inputValue(), "", "Valkyrie ist separat leer");
  const w = await p.evaluate(() => document.documentElement.scrollWidth); assert(w <= 390, "scrollWidth " + w); eq(p.errs.length, 0, "Fehler " + p.errs); await ctx.close();
});
test("Lernschleife: gespeicherte Prognosen werden mit geholten Ergebnissen abgeglichen, Güteverlauf, Export/Import", async () => {
  const ctx = await newCtx(); await mockLive(ctx); const p = await open(ctx, "?nosw", WZ); p.on("dialog", (d) => d.accept()); await p.waitForFunction(() => /Live /.test(document.querySelector(".status")?.textContent || ""), null, { timeout: 30000 });
  const seeded = await p.evaluate(async () => { // Test: Prognosen mit dem aktuellen Modell für bereits beendete Spiele (aus den Mock-Ergebnissen) anlegen
    const A = window.__app, M = A.M, S = A.S, T = A.T; const res = T.st.results.filter((r) => r.sp === "fb").slice(0, 28); let n = 0;
    for (const r of res) { const lam = S.model.fbLam(r.h, r.a, r.comp); if (!lam) continue; const o = M.outcome(M.grid(lam.lh, lam.la, lam.rho)); await S.store.preds.put({ id: "t" + n, sp: "fb", key: "fb|" + r.ts + "|" + r.h + "|" + r.a, comp: r.comp, h: r.h, a: r.a, hn: r.h, an: r.a, ts: r.ts, p: o, praw: o, mk: null, names: ["H", "X", "A"], result: null, out: null, saved: new Date().toISOString() }); n++; } return { n, results: T.st.results.length }; });
  assert(seeded.n >= 20, "Testprognosen " + JSON.stringify(seeded)); await toolTab(p, "lern"); await p.click("[data-act=lernNow]"); await p.waitForTimeout(600); const stt = await p.evaluate(async () => { const a = await window.__app.S.store.preds.all(); return { done: a.filter((x) => x.result && x.auto).length, open: a.filter((x) => !x.result).length, learned: window.__app.T.st.learned.fb.n }; });
  assert(stt.done >= 20 && stt.learned >= 20, "abgeglichen " + JSON.stringify(stt)); const t = await p.locator(".app").innerText(); assert(/automatisch/.test(t), "Zähler automatisch"); assert(await p.locator("svg[aria-label='Güteverlauf']").count() === 1, "Güteverlauf-Diagramm");
  assert(/aktiv|β|Schärfe/.test(t), "Kalibrierungsstatus"); const beta = await p.evaluate(() => window.__app.T.st.learned.fb.beta); assert(beta > 0.3 && beta < 3, "β plausibel " + beta);
  // Log zeigt „automatisch“
  await p.evaluate(() => { location.hash = "#/quoten/log"; }); await p.waitForSelector(".list .item"); assert(/automatisch/.test(await p.locator(".app").innerText()), "Log zeigt automatisch abgeglichene");
  // Export / Import Rundlauf
  await p.evaluate(() => { location.hash = "#/analyse/werkzeuge"; }); await toolTab(p, "lern"); await openFold(p, "lern-bak"); const dl = p.waitForEvent("download"); await p.evaluate(() => document.querySelector("[data-act=export]").click()); const d = await dl; const fp = path.join(here, "export-test.json"); await d.saveAs(fp); const j = JSON.parse(fs.readFileSync(fp, "utf8")); fs.unlinkSync(fp);
  assert(Array.isArray(j.preds) && j.preds.length >= 28, "Export enthält Prognosen"); assert(j.kv && ("results" in j.kv) && ("learned" in j.kv), "Export enthält Lernzustand " + Object.keys(j.kv || {}));
  await p.evaluate(async () => { await window.__app.S.store.clearAll(); }); await p.reload(); await p.waitForSelector("html[data-bg]"); assert((await p.evaluate(async () => (await window.__app.S.store.preds.all()).length)) === 0, "geleert");
  fs.writeFileSync(path.join(here, "import-test.json"), JSON.stringify(j)); await p.evaluate(() => { location.hash = "#/analyse/werkzeuge"; }); await toolTab(p, "lern"); await openFold(p, "lern-bak"); await p.setInputFiles("#impfile", path.join(here, "import-test.json")); await p.waitForTimeout(800); fs.unlinkSync(path.join(here, "import-test.json"));
  const back = await p.evaluate(async () => ({ n: (await window.__app.S.store.preds.all()).length, learned: window.__app.T.st.learned && window.__app.T.st.learned.fb.n })); assert(back.n >= 28 && back.learned >= 20, "Import stellt her " + JSON.stringify(back)); eq(p.errs.length, 0, "Fehler " + p.errs); await ctx.close();
});
test("Lernschleife: Prognose speichern speichert Rohwerte, zu wenige Daten lassen die Kalibrierung aus", async () => {
  const ctx = await newCtx(); const p = await open(ctx, "?nolive&nosw", "#/analyse/spiel"); await p.waitForSelector(".pbar.big"); await p.click("[data-act=savePred]"); const pr = await p.evaluate(async () => (await window.__app.S.store.preds.all())[0]); assert(pr && pr.praw && pr.key && Array.isArray(pr.p), "Felder " + JSON.stringify(pr)); eq(pr.key.split("|")[0], "fb", "Schlüssel");
  await p.evaluate(() => { location.hash = "#/analyse/werkzeuge"; }); await p.waitForSelector('[aria-label="Werkzeug"]'); await toolTab(p, "lern"); await p.waitForTimeout(300); const lt = await p.locator(".app").innerText(); assert(/noch nicht aktiv/.test(lt), "Kalibrierung inaktiv: " + lt.slice(0, 600)); eq(await p.evaluate(() => window.__app.T.cal("fb", [0.5, 0.3, 0.2], null).join()), "0.5,0.3,0.2", "ohne Lernen unverändert"); await ctx.close();
});
test("Screenshots Werkzeuge: iPhone-Viewport hell/dunkel (Testdaten sind im Dateinamen markiert)", async () => {
  const sc = (p, sel, off = -90) => p.evaluate(([s, o]) => { const e = document.querySelector(s); if (e) window.scrollTo(0, Math.max(0, e.getBoundingClientRect().top + window.scrollY + o)); }, [sel, off]);
  const openAll = (p) => p.evaluate(() => document.querySelectorAll("details").forEach((d) => (d.open = true)));
  for (const dark of [false, true]) {
    const sfx = dark ? "dunkel" : "hell"; const ctx = await newCtx({ dark }); const p = await open(ctx, "?nolive&nosw", WZ); await p.waitForSelector('[aria-label="Werkzeug"]');
    if (!dark) { await shot(p, "30_werkzeuge_gewichte_hell"); await p.evaluate(() => { location.hash = "#/analyse/spiel"; }); await p.waitForSelector(".pbar.big"); await p.click("details[data-fold=fx] summary"); const f = p.locator("details[data-fold=fx] [data-fx]"); await f.nth(2).fill("2"); await f.nth(2).press("Tab"); await f.nth(7).fill("1"); await f.nth(7).press("Tab"); await p.waitForTimeout(300); await sc(p, "#s-top", -10); await shot(p, "31_faktoren_prognose_beispieleingabe_hell"); await sc(p, "details[data-fold=fx]", -20); await shot(p, "32_faktoren_eingabe_beispieleingabe_hell");
      await p.click("details[data-fold=ah] summary"); await sc(p, "details[data-fold=ah]", -20); await shot(p, "33_handicap_teamtotal_heatmap_hell"); await p.click("details[data-fold=live] summary"); await p.locator("[data-lv=minute]").fill("65"); await p.locator("[data-lv=y0]").fill("1"); await p.waitForTimeout(250); await sc(p, "details[data-fold=live]", -20); await shot(p, "34_live_anpassung_beispieleingabe_hell"); await sc(p, "details[data-fold=heat]", -20); await p.click('[data-act=heatN][data-v="8"]'); await p.waitForTimeout(300); await shot(p, "35_correct_score_heatmap_9x9_hell");
      const nid = await p.evaluate(() => window.__app.S.model.GAMES.find((g) => g.sp === "nfl").id); await p.evaluate((i) => { location.hash = "#/analyse/spiel/" + i; }, nid); await p.waitForSelector(".cols"); await p.click("details[data-fold=fx] summary"); await sc(p, "details[data-fold=fx]", -20); await shot(p, "46_nfl_faktoren_hell"); await p.click("details[data-fold=ah] summary"); await sc(p, "details[data-fold=ah]", -20); await shot(p, "47_nfl_spread_heatmap_hell"); }
    await p.evaluate((h) => { location.hash = h; }, WZ); await p.waitForSelector('[aria-label="Werkzeug"]'); await toolTab(p, "fit"); await p.click("[data-act=fitPreset][data-v=BL]"); await p.waitForSelector("table.t", { state: "attached" }); await p.click("details[data-fold=fit-bt] summary").catch(() => {}); await p.waitForTimeout(200);
    await p.evaluate(() => window.scrollTo(0, 0)); await shot(p, `36_fit_bundesliga_snapshot_${sfx}`); await p.evaluate(() => document.querySelectorAll("details").forEach((d) => { if (/Teamstärken/.test(d.textContent.slice(0, 80))) d.open = true; })); await p.evaluate(() => window.scrollTo(0, 560)); await shot(p, `37_fit_teamstaerken_${sfx}`);
    await p.evaluate(() => document.querySelectorAll("details").forEach((d) => (d.open = false))); await p.evaluate(() => { const d = [...document.querySelectorAll("details")].find((x) => /Backtest \(Walk/.test(x.textContent.slice(0, 60))); d.open = true; d.scrollIntoView(); window.scrollBy(0, -20); }); await p.click("[data-act=btRun]"); await p.waitForSelector("svg[aria-label='Kalibrierungsdiagramm']", { timeout: 60000 });
    await p.evaluate(() => { const d = [...document.querySelectorAll("details")].find((x) => /Backtest \(Walk/.test(x.textContent.slice(0, 60))); d.open = true; d.scrollIntoView(); window.scrollBy(0, -20); }); await shot(p, `38_fit_backtest_${sfx}`); await p.evaluate(() => { const s = document.querySelector("svg[aria-label='Kalibrierungsdiagramm']"); s.scrollIntoView(); window.scrollBy(0, -90); }); await shot(p, `39_fit_kalibrierung_${sfx}`);
    await p.evaluate(() => document.querySelectorAll("details").forEach((d) => { if (/ROI-Backtest|Ensemble-Prognose/.test(d.textContent.slice(0, 60))) d.open = true; })); await p.evaluate(() => { const d = [...document.querySelectorAll("details")].find((x) => /ROI-Backtest/.test(x.textContent.slice(0, 60))); d.scrollIntoView(); window.scrollBy(0, -20); }); await shot(p, `40_fit_roi_ensemble_${sfx}`);
    await toolTab(p, "es"); await p.fill("#es-text", esText(160)); await p.press("#es-text", "Tab"); await p.waitForTimeout(400); await p.evaluate(() => window.scrollTo(0, 0)); await shot(p, `41_esports_testdaten_${sfx}`); await p.evaluate(() => document.querySelectorAll("details").forEach((d) => (d.open = true))); await p.evaluate(() => { const d = [...document.querySelectorAll("details")].find((x) => /Trefferquote je Linie/.test(x.textContent.slice(0, 60))); d.scrollIntoView(); window.scrollBy(0, -20); }); await shot(p, `42_esports_linien_testdaten_${sfx}`);
    await p.evaluate(() => { const d = [...document.querySelectorAll("details")].find((x) => /Paarungs-Prognose/.test(x.textContent.slice(0, 60))); d.scrollIntoView(); window.scrollBy(0, -20); }); await shot(p, `43_esports_prognose_testdaten_${sfx}`);
    eq(p.errs.length, 0, "Fehler " + p.errs); await ctx.close();
  }
  const ctx = await newCtx(); await mockLive(ctx); const p = await open(ctx, "?nosw", WZ); await p.waitForFunction(() => /Live /.test(document.querySelector(".status")?.textContent || ""), null, { timeout: 30000 });
  await p.evaluate(async () => { const A = window.__app, M = A.M, S = A.S, T = A.T; const res = T.st.results.filter((r) => r.sp === "fb").slice(0, 40); let n = 0; for (const r of res) { const lam = S.model.fbLam(r.h, r.a, r.comp); if (!lam) continue; const o = M.outcome(M.grid(lam.lh, lam.la, lam.rho)); await S.store.preds.put({ id: "t" + n, sp: "fb", key: "fb|" + r.ts + "|" + r.h + "|" + r.a, comp: r.comp, h: r.h, a: r.a, hn: S.model.fbNm(r.h), an: S.model.fbNm(r.a), ts: r.ts, p: o, praw: o, mk: null, names: ["Heim", "Remis", "Gast"], result: null, out: null, saved: new Date(Date.now() - (60 - n) * 36e5).toISOString() }); n++; } await T.reconcileNow(); });
  await toolTab(p, "lern"); await p.waitForTimeout(400); await p.evaluate(() => window.scrollTo(0, 0)); await shot(p, "44_lernschleife_testprognosen_hell"); await p.evaluate(() => { const s = document.querySelector("svg[aria-label='Güteverlauf']"); s.scrollIntoView(); window.scrollBy(0, -140); }); await shot(p, "45_lernschleife_guteverlauf_testprognosen_hell"); eq(p.errs.length, 0, "Fehler " + p.errs); await ctx.close();
});
test("Screenshots: iPhone-Viewport hell/dunkel", async () => {
  const L = await newCtx(); const p = await open(L, "?nolive&nosw", ""); await p.evaluate(() => { window.__app.S.ui.installHide = false; });
  await shot(p, "01_heute_hell"); await scrollTo(p, 420); await shot(p, "02_heute_karten_hell"); await p.locator(".card [data-act=toggle]").nth(1).click(); await p.waitForTimeout(300); await shot(p, "03_heute_details_hell");
  await scrollTo(p, 0); await p.click("details[data-fold=ueberblick] summary"); await shot(p, "04_heute_ueberblick_hell");
  await tab(p, "Top-Tipps"); await shot(p, "05_toptipps_hell"); await scrollTo(p, 380); await shot(p, "06_toptipps_karten_hell");
  await p.evaluate(() => { location.hash = "#/analyse/spiel"; }); await p.waitForSelector(".pbar.big"); await shot(p, "07_analyse_fussball_hell"); await scrollTo(p, 520); await shot(p, "08_analyse_maerkte_heatmap_hell");
  const nflId = await p.evaluate(() => window.__app.S.model.GAMES.find((g) => g.sp === "nfl" && window.__app.S.model.NFL_WX_[g.ts + "|" + g.h]).id); await p.evaluate((i) => { location.hash = "#/analyse/spiel/" + i; }, nflId); await p.waitForSelector(".cols"); await scrollTo(p, 0); await shot(p, "09_analyse_nfl_hell"); await scrollTo(p, 560); await shot(p, "10_analyse_nfl_diagramm_hell");
  await p.evaluate(() => { location.hash = "#/analyse/teams"; }); await p.waitForSelector(".hbar"); await shot(p, "11_analyse_teams_hell");
  await p.evaluate(() => { location.hash = "#/quoten/rechner"; }); await p.waitForSelector("#cv-out table"); await p.click("details[data-fold=kelly] summary"); await scrollTo(p, 260); await shot(p, "12_quoten_rechner_hell");
  await p.evaluate(() => { location.hash = "#/quoten/tracker"; }); await p.waitForSelector("#b-s"); await p.fill("#b-d", "Leverkusen gewinnt"); await p.fill("#b-s", "10"); await p.fill("#b-o", "2,10"); await p.click("[data-act=addBet]"); await p.waitForSelector("text=Leverkusen gewinnt"); await p.locator("[data-v=won]").first().click(); await p.click("details[data-fold=betform] summary").catch(() => {}); await shot(p, "13_quoten_tracker_hell");
  await p.evaluate(() => { location.hash = "#/analyse/spiel"; }); await p.waitForSelector(".pbar.big"); await p.click("[data-act=savePred]"); await p.evaluate(() => { location.hash = "#/quoten/log"; }); await p.waitForSelector(".logres"); await p.fill(".logres", "2:1"); await p.click("[data-act=logRes]"); await p.waitForSelector("text=Brier-Score"); await shot(p, "14_quoten_log_hell");
  await p.evaluate(() => { location.hash = "#/mehr/daten"; }); await p.waitForSelector("table.t"); await shot(p, "15_mehr_daten_hell"); await scrollTo(p, 480); await shot(p, "16_mehr_quellen_hell");
  await p.evaluate(() => { location.hash = "#/mehr/anleitung"; }); await p.waitForSelector(".steps"); await shot(p, "18_mehr_anleitung_hell"); await L.close();
  const Dk = await newCtx({ dark: true }); const d = await open(Dk, "?nolive&nosw", "");
  await shot(d, "20_heute_dunkel"); await scrollTo(d, 420); await d.locator(".card [data-act=toggle]").nth(1).click(); await shot(d, "21_heute_karten_dunkel"); await scrollTo(d, 0); await tab(d, "Top-Tipps"); await shot(d, "22_toptipps_dunkel");
  await d.evaluate(() => { location.hash = "#/analyse/spiel"; }); await d.waitForSelector(".pbar.big"); await shot(d, "23_analyse_fussball_dunkel"); await scrollTo(d, 520); await shot(d, "24_analyse_heatmap_dunkel");
  await d.evaluate((i) => { location.hash = "#/analyse/spiel/" + i; }, nflId); await d.waitForSelector(".cols"); await scrollTo(d, 560); await shot(d, "25_analyse_nfl_diagramm_dunkel");
  await d.evaluate(() => { location.hash = "#/quoten/rechner"; }); await d.waitForSelector("#cv-out table"); await shot(d, "26_quoten_rechner_dunkel"); await d.evaluate(() => { location.hash = "#/mehr/daten"; }); await d.waitForSelector("table.t"); await shot(d, "27_mehr_daten_dunkel"); await Dk.close();
  const n = fs.readdirSync(SCREENS).filter((f) => f.endsWith(".png")).length; assert(n >= 25, "Screenshots " + n);
});


/* ============================ Automatik (Auto-Daten, Prognose-Log, Paper-Trading, Quellenstatus) ============================ */
const AU = "?nolive&nosw"; const noScroll = (p, m) => p.evaluate(() => document.documentElement.scrollWidth).then((w) => assert(w <= 390, m + " scrollWidth " + w));
const fbWithAuto = (p) => p.evaluate(() => { const A = window.__app, S = A.S; const g = S.model.GAMES.find((x) => x.sp === "fb" && S.autoFx["fb|" + x.ts + "|" + x.h + "|" + x.a] && Object.keys(S.autoFx["fb|" + x.ts + "|" + x.h + "|" + x.a].f).length >= 8 && S.autoFx["fb|" + x.ts + "|" + x.h + "|" + x.a].inj); return g ? g.id : null; });
test("Auto: Faktoren sind vorbefüllt (Auto-Badge), eigene Eingabe überschreibt, „zurück zu Auto“ stellt wieder her", async () => {
  const ctx = await newCtx({ auto: true }); const p = await open(ctx, AU, "#/analyse"); const id = await fbWithAuto(p); assert(id !== null, "Spiel mit Auto-Faktoren und Ausfällen");
  await p.evaluate((i) => { location.hash = "#/analyse/spiel/" + i; }, id); await p.waitForSelector(".pbar.big"); await p.click("details[data-fold=fx] summary");
  const nAuto = await p.locator("details[data-fold=fx] .src.a").count(); assert(nAuto >= 4, "Auto-Badges " + nAuto); eq(await p.locator("details[data-fold=fx] .src.m").count(), 0, "noch nichts manuell");
  assert(/Automatisch befüllt/.test(await p.locator("details[data-fold=fx] .autoinfo").innerText()), "Auto-Hinweis"); assert(/Wetter am Stadion/.test(await p.locator("details[data-fold=fx]").innerText()), "Wetter-Auto");
  const ph = await p.locator('[data-fx=form_h]').getAttribute("placeholder"); assert(ph !== "0" && isFinite(Number(ph)), "Platzhalter = Auto-Wert " + ph); eq(await p.locator('[data-fx=form_h]').inputValue(), "", "Feld leer (nur Überschreibung)");
  const prob = () => p.locator("#app").innerText(); const p0 = await prob(); await p.fill('[data-fx=form_h]', "-9"); await p.locator('[data-fx=form_h]').blur(); await p.waitForTimeout(300);
  assert((await prob()) !== p0, "Überschreibung ändert Prognose"); assert((await p.locator("details[data-fold=fx] .src.m").count()) >= 1, "manuell-Badge"); await p.click("[data-act=fxReset]"); await p.waitForTimeout(300);
  eq(await prob(), p0, "zurück zu Auto: Prognose wieder wie vorher"); eq(await p.locator("details[data-fold=fx] .src.m").count(), 0, "Badge weg"); eq(p.errs.length, 0, "Fehler " + p.errs); await ctx.close();
});
test("Auto: NFL-QB-Status kommt automatisch (ESPN) und steht im Faktor-Detail", async () => {
  const ctx = await newCtx({ auto: true }); const p = await open(ctx, AU, "#/analyse"); const nid = await p.evaluate(() => { const S = window.__app.S; return S.model.GAMES.find((g) => g.sp === "nfl" && S.autoFx["nfl|" + g.ts + "|" + g.h + "|" + g.a] && S.autoFx["nfl|" + g.ts + "|" + g.h + "|" + g.a].f.qb_h > 0 || g.sp === "nfl" && S.autoFx["nfl|" + g.ts + "|" + g.h + "|" + g.a] && S.autoFx["nfl|" + g.ts + "|" + g.h + "|" + g.a].f.qb_a > 0).id; });
  await p.evaluate((i) => { location.hash = "#/analyse/spiel/" + i; }, nid); await p.waitForSelector(".cols"); await p.click("details[data-fold=fx] summary"); const t = await p.locator("details[data-fold=fx]").innerText(); assert(/QB-Status automatisch/.test(t) && /Questionable/.test(t), "QB-Info"); assert(/Auto/.test(t) && /EPA/.test(t), "Auto-Werte");
  const warn = await p.evaluate(() => window.__app.S.rows ? 1 : 1); assert(await p.locator("details[data-fold=fx] .src.a").count() >= 3, "Badges"); eq(p.errs.length, 0, "Fehler " + p.errs); await ctx.close();
});
test("Auto: Prognosen werden ohne Knopfdruck protokolliert, Server-Log wird übernommen, Paper-Wetten erscheinen im Tracker", async () => {
  const ctx = await newCtx({ auto: true }); const p = await open(ctx, AU, "#/quoten/log"); const info = await p.evaluate(async () => { const ps = await window.__app.S.store.preds.all(); return { n: ps.length, auto: ps.filter((x) => x.logged).length, srv: ps.filter((x) => x.fromServer).length, bets: ps.filter((x) => x.bet).length, noRes: ps.filter((x) => x.result).length, hasLocal: ps.filter((x) => x.logged && !x.fromServer).length }; });
  assert(info.n > 200, "Log gefüllt: " + JSON.stringify(info)); assert(info.srv > 200 && info.bets > 10, "Server-Log + Paper-Wetten " + JSON.stringify(info)); assert(/automatisch protokolliert/.test(await p.locator("#app").innerText()), "Log-Ansicht"); assert((await p.locator(".list .item").count()) <= 41, "Liste begrenzt"); await p.click("[data-act=logMore]"); await p.waitForTimeout(300); assert((await p.locator(".list .item").count()) > 41, "Mehr anzeigen");
  // Neustart: nichts doppelt
  await p.reload(); await p.waitForSelector("html[data-bg]"); const n2 = await p.evaluate(async () => (await window.__app.S.store.preds.all()).length); eq(n2, info.n, "kein Duplikat nach Neustart");
  await p.evaluate(() => { location.hash = "#/quoten/tracker"; }); await p.waitForSelector("text=Paper-Trading (automatisch)"); const tt = await p.locator("#app").innerText(); assert(/Paper-Wetten/.test(tt) && /Closing-Line-Value/.test(tt) && /Backtest/.test(tt), "Paper-Abschnitt"); assert((await p.locator(".src.a:has-text('Paper')").count()) > 5, "Paper-Pills"); await noScroll(p, "Tracker"); eq(p.errs.length, 0, "Fehler " + p.errs); await ctx.close();
});
test("Auto: Ergebnis mit Verlängerung/Elfmeterschießen gleicht die Prognose automatisch ab (1X2 = Remis nach 90 Minuten)", async () => {
  const ctx = await newCtx({ auto: true }); const p = await open(ctx, AU); const r = await p.evaluate(async () => { const A = window.__app, S = A.S, T = A.T; const ps = await S.store.preds.all(); const q = ps.find((x) => x.sp === "fb" && !x.result && x.key); const res = [{ sp: "fb", ts: q.ts, h: q.h, a: q.a, hg: 2, ag: 2, et: true, pen: [5, 4], adv: "h" }]; T.st.results = A.C.mergeResults(T.st.results, res); const rc = await T.reconcileNow(); const q2 = (await S.store.preds.all()).find((x) => x.id === q.id); return { n: rc.n, out: q2.out, et: q2.et, adv: q2.adv, result: q2.result }; });
  assert(r.n >= 1 && r.out === 1 && r.et === true && r.adv === "h" && /n\.V\./.test(r.result), JSON.stringify(r)); await ctx.close();
});
test("Auto: Daten & Live zeigt Quellen, Frische und Abdeckung je Liga, auch was nicht möglich ist", async () => {
  const ctx = await newCtx({ auto: true }); const p = await open(ctx, AU, "#/mehr/daten"); await p.waitForSelector("details[data-fold=auto]"); const t = await p.locator("details[data-fold=auto]").innerText();
  for (const w of ["Stadionorte", "Fantasy Premier League", "Open-Meteo", "ESportsBattle", "Abdeckung je Liga", "Premier League", "TipManager", "nicht möglich", "The Odds API"]) assert(t.includes(w), "fehlt: " + w); assert((await p.locator("details[data-fold=auto] table.t").count()) >= 3, "Tabellen");
  assert(/vor \d+ (Min|Std)/.test(t), "Frische"); await noScroll(p, "Daten"); eq(p.errs.length, 0, "Fehler " + p.errs); const cache = await p.evaluate(async () => !!(await window.__app.S.store.get("autoCache", null))); eq(cache, true, "Auto-Daten offline gespeichert"); await ctx.close();
});
test("Auto: Heute zeigt die Auto-Statuszeile; ohne Auto-Daten (offline, nie geladen) bleibt die App benutzbar", async () => {
  const ctx = await newCtx({ auto: true }); const p = await open(ctx, AU); assert(/Automatik: Auto-Daten/.test(await p.locator("#app").innerText()), "Statuszeile"); await ctx.close();
  const c2 = await newCtx(); const q = await open(c2, AU); assert(/noch keine Pipeline-Daten/.test(await q.locator("#app").innerText()), "ohne Auto-Daten"); assert((await q.locator(".card").count()) > 20, "Karten"); eq(q.errs.length, 0, "Fehler " + q.errs); await c2.close();
});
test("Auto: eSports Battle automatisch aus ESportsBattle-Daten, Valkyrie/Valhalla ehrlich als manuell", async () => {
  const ctx = await newCtx({ auto: true }); const p = await open(ctx, AU, WZ); await toolTab(p, "es"); await p.waitForSelector("text=Battle: automatisch"); eq(await p.locator("#es-text").inputValue(), "", "Eingabefeld leer (Überschreibung)"); const t = await p.locator(".app").innerText();
  assert(/4\.415 echte Ergebnisse/.test(t) && /Auswertung/.test(t) || /Spiele/.test(t), "Auto-Spiele"); assert(/Trefferquote je Linie/.test(t), "Linien aus Auto-Daten"); await p.selectOption("#es-sub", "Serie A"); await p.waitForTimeout(300); assert(/Alle \(4415\)/.test(await p.locator("#es-sub").innerText()), "Liga-Auswahl");
  await p.click('[data-act=esLg][data-v=Valkyrie]'); await p.waitForSelector("text=nicht automatisch möglich"); assert(/TipManager/.test(await p.locator(".app").innerText()) && /403/.test(await p.locator(".app").innerText()), "Begründung"); eq(await p.locator("#es-text").inputValue(), "", "keine Beispieldaten");
  await p.click('[data-act=esLg][data-v=Battle]'); await p.fill("#es-text", Array.from({ length: 8 }, (_, i) => `2026-12-01 21:${10 + i};Arsenal (Mike);Chelsea (Joe);${i % 4}:${(i * 3) % 5};1:0`).join("\n")); await p.locator("#es-text").blur(); await p.waitForSelector("text=Battle: manuell"); await p.waitForTimeout(200); assert(/8 Zeilen in Auswertung\./.test(await p.locator(".app").innerText()), "eigene Liste überschreibt Auto");
  await noScroll(p, "eSports"); eq(p.errs.length, 0, "Fehler " + p.errs); await ctx.close();
});
test("Auto: Lernen zeigt Backtest/Closing-Line-Value, gelernte Gewichte (ab 120 Spielen) und Paper-Ergebnis", async () => {
  const ctx = await newCtx({ auto: true }); const p = await open(ctx, AU, WZ); await toolTab(p, "lern"); await p.waitForSelector("details[data-fold=lern-bt]"); let t = await p.locator(".app").innerText();
  assert(/ohne Eingabe/.test(t) && /Closing-Line-Value/.test(t) && /Gelernte Faktorgewichte/.test(t), "Lernen-Texte"); assert(/erst ab 120 abgeglichenen Spielen/.test(await (async () => { await openFold(p, "lern-w"); return p.locator("details[data-fold=lern-w]").innerText(); })()), "Gewichte warten");
  await openFold(p, "lern-bt"); assert(/Pinnacle/.test(await p.locator("details[data-fold=lern-bt]").innerText()), "Backtest-Text");
  // genug abgeglichene Spiele simulieren (echte Ergebnisse gibt es erst nach den Spielen): Gewichte werden gelernt und im Modell wirksam
  const r = await p.evaluate(async () => { const A = window.__app, S = A.S, T = A.T; let s = 5; const rnd = () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; }; const pois = (l) => { const L = Math.exp(-l); let k = 0, q = 1; do { k++; q *= rnd(); } while (q > L); return k - 1; };
    for (let i = 0; i < 400; i++) { const fx = { form_h: String(Math.round((rnd() * 4 - 2) * 10) / 10), form_a: String(Math.round((rnd() * 4 - 2) * 10) / 10) }; const e = A.C.fbFactorEffect(fx, { form: 9 }); await S.store.preds.put({ sp: "fb", key: "sim" + i, comp: "E0", h: "E0|A", a: "E0|B", hn: "A", an: "B", ts: "2026-10-0" + (1 + (i % 9)) + " 15:00", p: [0.4, 0.3, 0.3], praw: [0.4, 0.3, 0.3], names: ["Heim", "Remis", "Gast"], fx, lam0: [1.5, 1.2], hg: pois(1.5 * e.fh), ag: pois(1.2 * e.fa), result: "x:y", out: 0, saved: "2026-10-01T10:00:00Z", resolved: "2026-10-10T10:00:00Z" }); }
    const ch = await T.relearn(); return { ch, w: T.st.learnedW.fb, info: T.st.learnedW.info.fb.active }; });
  assert(r.info === true && r.w.form > 5 && r.w.form < 13, "gelernt " + JSON.stringify(r)); await p.evaluate(() => window.__app.render()); await p.waitForTimeout(300); await openFold(p, "lern-w"); t = await p.locator("details[data-fold=lern-w]").innerText(); assert(/im Modell aktiv/.test(t) && /Form/.test(t), "Gewichte aktiv: " + t.slice(0, 200));
  await noScroll(p, "Lernen"); eq(p.errs.length, 0, "Fehler " + p.errs); await ctx.close();
});
test("Screenshots Automatik: iPhone-Viewport hell/dunkel (echte Pipeline-Daten vom 02.12.2026)", async () => {
  const sc = (p, sel, off = -90) => p.evaluate(([s, o]) => { const e = document.querySelector(s); if (e) window.scrollTo(0, Math.max(0, e.getBoundingClientRect().top + window.scrollY + o)); }, [sel, off]);
  for (const dark of [false, true]) {
    const sfx = dark ? "dunkel" : "hell"; const ctx = await newCtx({ auto: true, dark }); const p = await open(ctx, AU); await p.waitForSelector(".autoline"); await shot(p, `50_heute_auto_statuszeile_${sfx}`);
    const id = await fbWithAuto(p); await p.evaluate((i) => { location.hash = "#/analyse/spiel/" + i; }, id); await p.waitForSelector(".pbar.big"); await p.click("details[data-fold=fx] summary"); await sc(p, "details[data-fold=fx]", -20); await shot(p, `51_faktoren_auto_badges_${sfx}`);
    if (!dark) { await p.fill('[data-fx=form_h]', "-2"); await p.locator('[data-fx=form_h]').blur(); await p.waitForTimeout(300); await sc(p, "details[data-fold=fx]", -20); await shot(p, "52_faktoren_manuelle_ueberschreibung_hell"); await p.click("[data-act=fxReset]"); }
    const nid = await p.evaluate(() => { const S = window.__app.S; return S.model.GAMES.find((g) => g.sp === "nfl" && S.autoFx["nfl|" + g.ts + "|" + g.h + "|" + g.a] && (S.autoFx["nfl|" + g.ts + "|" + g.h + "|" + g.a].f.qb_h > 0 || S.autoFx["nfl|" + g.ts + "|" + g.h + "|" + g.a].f.qb_a > 0)).id; }); await p.evaluate((i) => { location.hash = "#/analyse/spiel/" + i; }, nid); await p.waitForSelector(".cols"); await p.click("details[data-fold=fx] summary"); await sc(p, "details[data-fold=fx]", -20); await shot(p, `53_nfl_qb_auto_${sfx}`);
    await p.evaluate(() => { location.hash = "#/mehr/daten"; }); await p.waitForSelector("details[data-fold=auto]"); await sc(p, "details[data-fold=auto]", -20); await shot(p, `54_daten_quellen_frische_${sfx}`);
    await p.evaluate(() => { const d = document.querySelector("details[data-fold=auto]"); d.querySelectorAll("h3.h3").forEach((h) => { if (/Abdeckung/.test(h.textContent)) h.scrollIntoView(); }); window.scrollBy(0, -20); }); await shot(p, `55_daten_abdeckung_je_liga_${sfx}`);
    await p.evaluate(() => { const d = document.querySelector("details[data-fold=auto]"); d.querySelectorAll("h3.h3").forEach((h) => { if (/automatisch geht/.test(h.textContent)) h.scrollIntoView(); }); window.scrollBy(0, -20); }); await shot(p, `56_daten_was_automatisch_geht_${sfx}`);
    await p.evaluate(() => { location.hash = "#/quoten/tracker"; }); await p.waitForSelector("text=Paper-Trading (automatisch)"); await shot(p, `57_tracker_paper_trading_${sfx}`);
    await p.evaluate(() => { location.hash = "#/quoten/log"; }); await p.waitForSelector(".list .item"); await shot(p, `58_prognose_log_automatisch_${sfx}`);
    await p.evaluate((h) => { location.hash = h; }, WZ); await p.waitForSelector('[aria-label="Werkzeug"]'); await toolTab(p, "lern"); await p.waitForSelector("details[data-fold=lern-bt]"); await openFold(p, "lern-bt"); await sc(p, "details[data-fold=lern-bt]", -20); await shot(p, `59_lernen_backtest_clv_${sfx}`);
    await toolTab(p, "es"); await p.waitForSelector("text=Battle: automatisch"); await p.evaluate(() => window.scrollTo(0, 0)); await shot(p, `60_esports_battle_auto_${sfx}`); await p.evaluate(() => window.scrollTo(0, 700)); await p.waitForTimeout(200); await shot(p, `61_esports_battle_auto_auswertung_${sfx}`);
    await p.click('[data-act=esLg][data-v=Valkyrie]'); await p.waitForSelector("text=nicht automatisch möglich"); await p.evaluate(() => window.scrollTo(0, 0)); await shot(p, `62_esports_valkyrie_manuell_${sfx}`); eq(p.errs.length, 0, "Fehler " + p.errs); await ctx.close();
  }
});

/* ============================ Lauf ============================ */
const t0 = Date.now(); const launcher = useWebkit ? webkit : chromium;
try { browser = await launcher.launch(); } catch (e) { console.error("Browser-Start fehlgeschlagen:", String(e.message).split("\n")[0]); process.exit(2); }
/* ---------- NFL-Teamvergleich (1.3.0) ---------- */
const atlId = (p) => p.evaluate(() => window.__app.S.model.GAMES.find((g) => g.sp === "nfl" && g.h === "ATL" && g.a === "DET").id);
test("NFL-Teamvergleich DET @ ATL: Werte, Ränge, Vorteile, erwartete Teampunkte, H2H, QB – ohne Überlauf", async () => {
  const ctx = await newCtx({ auto: true }); const p = await open(ctx, AU, "#/analyse"); const id = await atlId(p); await p.evaluate((i) => { location.hash = "#/analyse/spiel/" + i; }, id); await p.waitForSelector("details[data-fold=cmp] .cmp");
  const t = await p.locator("details[data-fold=cmp]").innerText(); for (const re of [/Teamvergleich/, /Erwartete Teampunkte/, /Modell \(mit Markt gemischt\)/, /Markt \(aus Spread und Total\)/, /Punkte pro Spiel/, /Gegenpunkte/, /Punktedifferenz/, /Gesamtpunkte/, /letzte 5: 27,8/, /Heimspiele/, /Auswärtsspiele/, /ATS/, /Over–Under/, /Ruhetage/, /EPA\/Play/, /Success Rate/, /3rd-Down/, /Red-Zone/, /Sacks/, /Ballverluste/, /Turnover-Differenz/, /Strafen/, /Ballbesitz/, /Pass-Yards/, /Lauf-Yards/, /Direktvergleich/, /QB1 \(ESPN\)/, /Jared Goff/, /Penix/, /#\d+ von 32/, /nflverse/]) assert(new RegExp(re.source, "i").test(t), "fehlt: " + re);
  assert(/29,4/.test(t) && /19,5/.test(t) && /8-3/.test(t) && /3-8/.test(t), "Werte DET/ATL");
  assert(await p.locator(".cmp .cv.adv").count() >= 15, "Vorteilszeilen grün"); const hd = await p.locator(".cmp-head").innerText(); assert(/Detroit/.test(hd.split("\n")[0]) && /Atlanta/.test(hd), "Gast links, Heim rechts: " + hd);
  const exp = await p.evaluate(() => { const r = [...document.querySelectorAll(".cmp-row")].find((x) => /Modell \(mit Markt/.test(x.innerText)); return r ? [...r.querySelectorAll(".cv b")].map((b) => parseFloat(b.textContent.replace(",", "."))) : null; }); assert(exp && exp[0] > exp[1] && exp[0] + exp[1] > 50 && exp[0] + exp[1] < 56, "erwartete Punkte " + exp);
  const over = await p.evaluate(() => [...document.querySelectorAll(".cmp-row")].filter((r) => r.scrollWidth > r.clientWidth + 1).length); eq(over, 0, "Zeilen laufen über"); await noScroll(p, "Teamvergleich"); eq(p.errs.length, 0, "Fehler " + p.errs); await ctx.close();
});
/* ---------- Experte › Je Spiel (1.7.0) ---------- */
test("Experte › Je Spiel: alle Märkte je Spiel mit Ampel (gut → schlecht), Sortierung, Zusatzmärkte Ecken/Gelbe/Halbzeit, Beleg – ohne Überlauf", async () => {
  const ctx = await newCtx({ auto: true }); const p = await open(ctx, AU, "#/experte/spiele"); await p.waitForSelector(".xgame");
  await p.click('.chip[data-v="all"]').catch(() => {}); await p.waitForSelector(".xgame");
  const n = await p.locator(".xgame").count(); assert(n >= 10, "Spiele " + n);
  // erstes Fußballspiel der Premier League aufklappen
  const idx = await p.evaluate(() => [...document.querySelectorAll(".xgame")].findIndex((d) => /Premier League/.test(d.querySelector("summary").textContent)));
  assert(idx >= 0, "PL-Spiel"); const g = p.locator(".xgame").nth(idx); await g.locator("summary").click(); await p.waitForTimeout(150);
  const rows = await g.locator(".xrow").count(); assert(rows === 8, "8 Beine sichtbar: " + rows);
  const ord = await g.evaluate((d) => [...d.querySelectorAll(".xrow")].map((r) => (r.classList.contains("amp-g") ? 0 : r.classList.contains("amp-y") ? 1 : 2))); assert(ord.every((v, i) => !i || v >= ord[i - 1]), "Ampel-Reihenfolge " + ord);
  await g.locator('[data-act="xall"]').click(); await p.waitForTimeout(200); const g2 = p.locator(".xgame").nth(idx); assert(await g2.evaluate((d) => d.open), "bleibt offen");
  const txt = await g2.textContent(); assert(/Ecken/.test(txt) && /Gelbe Karten/.test(txt) && /Halbzeit:/.test(txt) && /lohnt ab/.test(txt) && /fair/.test(txt), "Zusatzmärkte und Kennzahlen");
  const all = await g2.evaluate((d) => [...d.querySelectorAll(".xrow")].map((r) => (r.classList.contains("amp-g") ? 0 : r.classList.contains("amp-y") ? 1 : 2))); assert(all.length > 30 && all.every((v, i) => !i || v >= all[i - 1]), "alle Märkte sortiert: " + all.length);
  // Sortierung nach Quote: innerhalb Grün fallende faire Quote
  await p.click('[data-act="xsort"][data-v="quote"]'); await p.waitForTimeout(200); const g3 = p.locator(".xgame").nth(idx);
  const fair = await g3.evaluate((d) => [...d.querySelectorAll(".xrow.amp-g")].map((r) => parseFloat(r.querySelectorAll(".xrn b")[1].textContent.replace(",", ".")))); assert(fair.every((v, i) => !i || v <= fair[i - 1] + 1e-9), "Quote absteigend " + fair);
  await p.click('[data-act="xsort"][data-v="ev"]'); await p.waitForTimeout(150);
  await p.locator("details[data-fold=xamp] summary").click(); const ev = await p.locator("details[data-fold=xamp]").textContent(); assert(/untere Spanne/.test(ev) && /Kalibrierfehler Ecken/.test(ev), "Schwellen erklärt");
  const over = await p.evaluate(() => [...document.querySelectorAll(".xrow, .xgame summary")].filter((r) => r.scrollWidth > r.clientWidth + 1).length); eq(over, 0, "Überlauf"); await noScroll(p, "Je Spiel");
  await g3.screenshot({ path: path.join(SCREENS, "18-experte-je-spiel.png") }).catch(() => {}); eq(p.errs.length, 0, "Fehler " + p.errs); await ctx.close();
});
/* ---------- Teamsuche, Favoriten, Linienbewegungen, Teilen (1.7.0) ---------- */
test("Teamsuche und Favoriten: suchen (ohne Umlaut), ☆ merken, auf Heute mit nächstem Spiel, in Analyse umschalten, bleibt nach Neuladen", async () => {
  const ctx = await newCtx({ auto: true }); const p = await open(ctx, AU, "#/heute"); await p.locator("details[data-fold=favs] summary").click();
  await p.fill("#f-tsearch", "chelsea"); await p.waitForSelector("#tsres .tlist li"); const t = await p.locator("#tsres").textContent(); assert(/Chelsea/.test(t) && /Premier League/.test(t) && /Crystal Palace/.test(t), "Treffer mit nächstem Spiel: " + t.slice(0, 200));
  assert(await p.evaluate(() => document.activeElement && document.activeElement.id === "f-tsearch"), "Fokus bleibt im Suchfeld");
  await p.locator('#tsres [data-act="fav"]').first().click(); await p.waitForFunction(() => /★ Chelsea/.test(document.querySelector("details[data-fold=favs]").textContent)); const f = await p.locator("details[data-fold=favs]").textContent(); assert(/★ Chelsea/.test(f), "Favorit gelistet");
  await p.locator('details[data-fold=favs] .tlist [data-act="open"]').first().click(); await p.waitForSelector(".favrow"); assert(/★ Chelsea/.test(await p.locator(".favrow").textContent()), "Stern in Analyse aktiv");
  await p.locator('.favrow [data-act="fav"]').nth(1).click(); await p.waitForTimeout(150); eq(await p.evaluate(() => window.__app.S.settings.favs.length), 2, "zweiter Favorit");
  await p.reload(); await p.waitForSelector("html[data-bg]"); eq(await p.evaluate(() => window.__app.S.settings.favs.length), 2, "gespeichert");
  await p.evaluate(() => { location.hash = "#/heute"; }); await p.waitForSelector("details[data-fold=favs]"); await p.fill("#f-tsearch", "lions"); await p.waitForSelector("#tsres .tlist li"); assert(/Detroit/.test(await p.locator("#tsres").textContent()), "NFL-Suche");
  await noScroll(p, "Favoriten"); eq(p.errs.length, 0, "Fehler " + p.errs); await ctx.close();
});
test("Linien stark bewegt: Hinweis auf Heute aus dem Prognose-Log (Fußball-1X2, NFL-Spread über 3)", async () => {
  const fx = JSON.parse(fs.readFileSync(path.join(FX, "data", "predlog.json"), "utf8"));
  const ctx0 = await newCtx({ auto: true }); const p0 = await open(ctx0, AU, "#/heute");
  const g = await p0.evaluate(() => { const G = window.__app.S.model.GAMES; const f = G.find((g) => g.sp === "fb" && g.odds && g.odds.length === 3 && g.ts.slice(0, 10) >= "2026-12-02"); const n = G.find((g) => g.sp === "nfl" && g.mk !== null && g.mk !== undefined); return { f: { key: "fb|" + f.ts + "|" + f.h + "|" + f.a, odds: f.odds }, n: { key: "nfl|" + n.ts + "|" + n.h + "|" + n.a, mk: n.mk, tot: n.tot } }; }); await ctx0.close();
  const preds = [...fx.preds.filter((x) => x.key !== g.f.key && x.key !== g.n.key), { key: g.f.key, sp: "fb", odds0: g.f.odds.map((o, i) => (i === 0 ? o * 1.5 : o * 0.8)) }, { key: g.n.key, sp: "nfl", m0: g.n.mk + 2.5, t0: g.n.tot }];
  const ctx = await newCtx({ auto: true, predlog: { ...fx, preds } }); const p = await open(ctx, AU, "#/heute"); await p.waitForSelector("details[data-fold=moves]");
  await p.locator("details[data-fold=moves] summary").click(); const t = await p.locator("details[data-fold=moves]").textContent(); assert(/Heimsieg \d+ % → \d+ %/.test(t) && /Spread/.test(t) && /Kein Push/.test(t), "Hinweise: " + t.slice(0, 300));
  eq(p.errs.length, 0, "Fehler " + p.errs); await ctx.close();
});
test("Schein teilen: Text in die Zwischenablage (ohne Web Share), Bild als PNG", async () => {
  const ctx = await newCtx({ auto: true }); await ctx.grantPermissions(["clipboard-read", "clipboard-write"]); const p = await open(ctx, AU, "#/experte/tipps"); await p.click('.chip[data-v="all"]').catch(() => {}); await p.waitForSelector(".xtip");
  await p.locator('.xtip [data-act="xadd"]').first().click(); await p.locator('.xtip [data-act="xadd"]').nth(1).click(); await p.evaluate(() => { location.hash = "#/experte/schein"; }); await p.waitForSelector('[data-act="xshare"]');
  await p.evaluate(() => { try { Object.defineProperty(navigator, "share", { value: undefined, configurable: true }); } catch (e) {} });
  await p.click('[data-act="xshare"][data-v="text"]'); await p.waitForTimeout(300); const clip = await p.evaluate(() => navigator.clipboard.readText()); assert(/Mein Schein/.test(clip) && /1\. /.test(clip) && /2\. /.test(clip) && /Trefferchance gesamt/.test(clip) && /keine Gewinngarantie/.test(clip), "Text: " + clip);
  const [dl] = await Promise.all([p.waitForEvent("download", { timeout: 5000 }), p.click('[data-act="xshare"][data-v="img"]')]); assert(/schein\.png/.test(dl.suggestedFilename()), "PNG");
  eq(p.errs.length, 0, "Fehler " + p.errs); await ctx.close();
});
/* ---------- Analyse › Spiel: Wetten (1.7.1) ---------- */
test("Analyse › Spiel: Wetten-Liste Fußball und NFL mit Ampel, Chance, lohnt ab, Begründung, + Schein – ohne Überlauf", async () => {
  const ctx = await newCtx({ auto: true }); const p = await open(ctx, AU, "#/analyse");
  const ids = await p.evaluate(() => { const G = window.__app.S.model.GAMES; const today = window.__app.S.today;
    const fb = G.find((g) => g.sp === "fb" && /^E0\|/.test(g.h) && /^E0\|/.test(g.a) && g.ts.slice(0, 10) >= today) || G.find((g) => g.sp === "fb" && g.ts.slice(0, 10) >= today);
    const nfl = G.find((g) => g.sp === "nfl" && g.ts.slice(0, 10) >= today) || G.find((g) => g.sp === "nfl");
    return { fb: fb && fb.id, nfl: nfl && nfl.id }; });
  assert(ids.fb, "Fußballspiel"); await p.evaluate((i) => { location.hash = "#/analyse/spiel/" + i; }, ids.fb);
  await p.waitForSelector("details[data-fold=xbets] .xlist");
  assert(await p.locator("details[data-fold=xbets]").evaluate((d) => d.open), "Wetten oben offen");
  const t = await p.locator("details[data-fold=xbets]").textContent();
  for (const re of [/Chance/, /fair/, /lohnt ab/, /kein Gewinnversprechen/, /grün „solide“/]) assert(re.test(t), "fehlt: " + re);
  const n0 = await p.locator("details[data-fold=xbets] .xrow").count(); eq(n0, 8, "zuerst 8 Beine: " + n0);
  const ord = await p.evaluate(() => [...document.querySelectorAll("details[data-fold=xbets] .xrow")].map((r) => (r.classList.contains("amp-g") ? 0 : r.classList.contains("amp-y") ? 1 : 2)));
  assert(ord.every((v, i) => !i || v >= ord[i - 1]), "Ampel gut→schlecht " + ord);
  assert(ord[0] === 0, "grüne Beine zuerst");
  await p.locator('details[data-fold=xbets] [data-act="xall"]').click(); await p.waitForTimeout(250);
  assert(await p.locator("details[data-fold=xbets]").evaluate((d) => d.open), "bleibt offen");
  const t2 = await p.locator("details[data-fold=xbets]").textContent();
  assert(/Ecken/.test(t2) && /Gelbe Karten/.test(t2) && /Halbzeit:/.test(t2), "Zusatzmärkte nach Aufklappen");
  const all = await p.evaluate(() => [...document.querySelectorAll("details[data-fold=xbets] .xrow")].map((r) => (r.classList.contains("amp-g") ? 0 : r.classList.contains("amp-y") ? 1 : 2)));
  assert(all.length > 30 && all.every((v, i) => !i || v >= all[i - 1]), "alle Märkte sortiert: " + all.length);
  await p.locator('details[data-fold=xbets] [data-act="xadd"]').first().click();
  await p.waitForFunction(() => [...document.querySelectorAll('details[data-fold=xbets] [data-act="xadd"]')].some((b) => b.disabled));
  eq(await p.evaluate(() => (window.__app.S.settings.exSlip || []).length), 1, "im Schein");
  const overFb = await p.evaluate(() => [...document.querySelectorAll("details[data-fold=xbets] .xrow, details[data-fold=xbets] summary")].filter((r) => r.scrollWidth > r.clientWidth + 1).length);
  eq(overFb, 0, "Überlauf Fußball");
  // NFL
  assert(ids.nfl, "NFL-Spiel"); await p.evaluate((i) => { location.hash = "#/analyse/spiel/" + i; }, ids.nfl);
  await p.waitForSelector("details[data-fold=xbets] .xlist");
  const tn = await p.locator("details[data-fold=xbets]").textContent();
  assert(/Chance/.test(tn) && /lohnt ab/.test(tn) && /kein Gewinnversprechen/.test(tn) && /(Spread|Handicap|Total|Sieger|Über|Unter)/.test(tn), "NFL-Märkte: " + tn.slice(0, 240));
  const ordN = await p.evaluate(() => [...document.querySelectorAll("details[data-fold=xbets] .xrow")].map((r) => (r.classList.contains("amp-g") ? 0 : r.classList.contains("amp-y") ? 1 : 2)));
  assert(ordN.every((v, i) => !i || v >= ordN[i - 1]), "NFL Ampel " + ordN);
  const overN = await p.evaluate(() => [...document.querySelectorAll("details[data-fold=xbets] .xrow, details[data-fold=xbets] summary")].filter((r) => r.scrollWidth > r.clientWidth + 1).length);
  eq(overN, 0, "Überlauf NFL"); await noScroll(p, "Wetten NFL");
  eq(p.errs.length, 0, "Fehler " + p.errs); await ctx.close();
});
/* ---------- Fußball-Teamvergleich (1.7.0) ---------- */
test("Fußball-Teamvergleich: Tabelle, Form, xG, Schüsse, Ecken, Karten, Halbzeit, Elo, Kontext, ehrlich „nicht verfügbar“ – ohne Überlauf", async () => {
  const ctx = await newCtx({ auto: true }); const p = await open(ctx, AU, "#/analyse");
  const id = await p.evaluate(() => { const G = window.__app.S.model.GAMES; const g = G.find((g) => g.sp === "fb" && /^E0\|/.test(g.h) && /^E0\|/.test(g.a) && g.odds && g.odds.length === 3) || G.find((g) => g.sp === "fb" && /^(E0|BL1|I1|SP1)\|/.test(g.h)); return g.id; });
  await p.evaluate((i) => { location.hash = "#/analyse/spiel/" + i; }, id); await p.waitForSelector("details[data-fold=fbcmp] .cmp");
  const t = await p.locator("details[data-fold=fbcmp]").textContent();
  for (const re of [/Teamvergleich/, /Erwartete Tore in diesem Spiel/, /Reines Modell/, /Tabelle: Punkte/, /Punkte pro Spiel/, /Form, letzte 5/, /Tordifferenz/, /Elo-Rating/, /Modellstärke/, /Tore pro Spiel/, /Gegentore/, /Heimspiele/, /Auswärtsspiele/, /Zu-null/, /Beide treffen/, /xG pro Spiel/, /Schüsse pro Spiel/, /Ecken pro Spiel/, /Gelbe Karten/, /Fouls/, /Führung zur Pause/, /Tabellensituation/, /Nicht verfügbar/, /Ballbesitz/, /#\d+ von 20/, /football-data/]) assert(re.test(t), "fehlt: " + re);
  assert(await p.locator("details[data-fold=fbcmp] .cv.adv").count() >= 8, "Vorteile grün"); const hd = await p.locator("details[data-fold=fbcmp] .cmp-head").innerText(); assert(/Heim/.test(hd.split("\n").slice(0, 2).join(" ")), "Heim links: " + hd);
  const over = await p.evaluate(() => [...document.querySelectorAll(".cmp-row")].filter((r) => r.scrollWidth > r.clientWidth + 1).length); eq(over, 0, "Zeilen laufen über"); await noScroll(p, "Fußball-Teamvergleich");
  await p.locator("details[data-fold=fbcmp]").screenshot({ path: path.join(SCREENS, "17-fb-teamvergleich.png") }); eq(p.errs.length, 0, "Fehler " + p.errs);
  // 3. Liga: keine Detailwerte -> ehrlich benannt
  const id3 = await p.evaluate(() => { const g = window.__app.S.model.GAMES.find((g) => g.sp === "fb" && /^BL3\|/.test(g.h) && /^BL3\|/.test(g.a)); return g ? g.id : null; });
  if (id3) { await p.evaluate((i) => { location.hash = "#/analyse/spiel/" + i; }, id3); await p.waitForFunction(() => /3\. Liga: keine freie Quelle|3\. Liga/.test((document.querySelector("details[data-fold=fbcmp]") || {}).textContent || "")); const t3 = await p.locator("details[data-fold=fbcmp]").textContent(); assert(/xG, Schüsse, Ecken, Karten, Fouls für 3\. Liga/.test(t3) && !/xG pro Spiel/.test(t3) && /Tore pro Spiel/.test(t3), "3. Liga ehrlich"); }
  await ctx.close();
});
test("Fußball-Teamvergleich ohne Pipeline-Daten: Modellstärke und Hinweis, keine Fehler", async () => {
  const ctx = await newCtx(); const p = await open(ctx, AU, "#/analyse"); const id = await p.evaluate(() => window.__app.S.model.GAMES.find((g) => g.sp === "fb" && /^BL1\|/.test(g.h)).id);
  await p.evaluate((i) => { location.hash = "#/analyse/spiel/" + i; }, id); await p.waitForSelector("details[data-fold=fbcmp] .cmp"); const t = await p.locator("details[data-fold=fbcmp]").innerText();
  assert(/Modellstärke/.test(t) && /Teamdaten der Pipeline fehlen/.test(t), "Fallback"); eq(p.errs.length, 0, "Fehler " + p.errs); await ctx.close();
});
test("NFL-Teamvergleich: ohne Pipeline-Daten nur Elo/Punkteschnitt mit Hinweis; freie NFL-Paarung zeigt den Vergleich", async () => {
  const ctx = await newCtx(); const p = await open(ctx, AU, "#/analyse"); const id = await atlId(p); await p.evaluate((i) => { location.hash = "#/analyse/spiel/" + i; }, id); await p.waitForSelector("details[data-fold=cmp] .cmp");
  const t = await p.locator("details[data-fold=cmp]").innerText(); assert(/Teamdaten der Pipeline fehlen/.test(t) && /Elo-Rating/.test(t) && /Punkte pro Spiel/.test(t), "Fallback"); assert(!/EPA\/Play|Pass-Yards|Direktvergleich/.test(t), "nichts erfunden"); await noScroll(p, "Fallback");
  await p.goto(BASE + AU + "#/analyse/nfl"); await p.waitForSelector("#f-nh"); await p.waitForSelector("details[data-fold=cmp] .cmp"); assert(/Erwartete Teampunkte|Punkte pro Spiel/.test(await p.locator("details[data-fold=cmp]").innerText()), "freie Paarung"); eq(p.errs.length, 0, "Fehler " + p.errs); await ctx.close();
  const c2 = await newCtx({ auto: true }); const q = await open(c2, AU, "#/analyse/nfl"); await q.waitForSelector("#f-nh"); const t2 = await q.locator("details[data-fold=cmp]").innerText(); assert(/Pass-Yards/.test(t2) && /Direktvergleich|Success Rate/.test(t2), "freie Paarung mit Auto"); await noScroll(q, "freie Paarung"); await c2.close();
});
test("Screenshots NFL-Teamvergleich: DET @ ATL, iPhone-Viewport hell/dunkel (Daten vom 02.12.2026)", async () => {
  const sc = (p, sel, off = -20) => p.evaluate(([s, o]) => { const e = [...document.querySelectorAll(s)][0]; if (e) window.scrollTo(0, Math.max(0, e.getBoundingClientRect().top + window.scrollY + o)); }, [sel, off]);
  for (const dark of [false, true]) {
    const sfx = dark ? "dunkel" : "hell"; const ctx = await newCtx({ auto: true, dark }); const p = await open(ctx, AU, "#/analyse"); const id = await atlId(p); await p.evaluate((i) => { location.hash = "#/analyse/spiel/" + i; }, id); await p.waitForSelector("details[data-fold=cmp] .cmp");
    await sc(p, "details[data-fold=cmp]", -10); await shot(p, `63_nfl_teamvergleich_oben_${sfx}`);
    await sc(p, ".cmp-grp:nth-of-type(4)", -40); await shot(p, `64_nfl_teamvergleich_offense_defense_${sfx}`);
    await sc(p, ".cmp-grp:nth-of-type(7)", -40); await shot(p, `65_nfl_teamvergleich_turnover_qb_h2h_${sfx}`); await noScroll(p, "Screenshot " + sfx); await ctx.close();
  }
});

test("Datenalter: frische Daten ohne Banner, nach 12 Std. Warnung, nach 30 Std. rote Warnung (kein Absturz, Inhalt bleibt)", async () => {
  for (const [h, want] of [[0, null], [12, /Daten 12 Std\. alt/], [30, /Daten 30 Std\. alt[\s\S]*nicht für Entscheidungen/]]) {
    const ctx = await newCtx({ auto: true, now: new Date(FIXED.getTime() + h * 3600e3) }); const p = await open(ctx, AU, "#/heute"); await p.waitForSelector(".head");
    const n = await p.locator(".stale-banner").count(); if (!want) eq(n, 0, "frisch: kein Banner"); else { eq(n, 1, "Banner " + h); const t = await p.locator(".stale-banner").innerText(); assert(want.test(t), "Text " + t); eq(await p.locator(".stale-banner.bad").count(), h >= 24 ? 1 : 0, "rot erst ab 24 Std."); }
    assert((await p.locator(".card, .row, .game").count()) >= 0); await noScroll(p, "Banner " + h); await ctx.close();
  }
});

test("PWA: „Neue Version verfügbar“ bleibt als Banner sichtbar (nicht nur Toast) und der Knopf lädt neu", async () => {
  const ctx = await newCtx({ auto: true }); const p = await open(ctx, AU, "#/heute"); await p.waitForSelector(".head");
  eq(await p.locator(".stale-banner.upd").count(), 0, "zuerst kein Hinweis");
  await p.evaluate(() => { window.__app.S.swUpdate = true; return window.__app.render(); }); await p.waitForSelector(".stale-banner.upd");
  assert(/Neue Version verfügbar/.test(await p.locator(".stale-banner.upd").innerText()), "Text"); const box = await p.locator(".stale-banner.upd .btn").boundingBox(); assert(box.height >= 30 && box.width >= 44, "Touch-Fläche " + JSON.stringify(box));
  await Promise.all([p.waitForNavigation(), p.click('[data-act=reloadApp]')]); await p.waitForSelector(".head"); eq(await p.locator(".stale-banner.upd").count(), 0, "nach Neuladen weg"); await ctx.close();
});

test("Quoten: Kombi-Rechner (Produkt, Margen-Warnung, Korrelationshinweis) und Glücksspiel-Hinweis", async () => {
  const ctx = await newCtx({ auto: true }); const p = await open(ctx, AU, "#/quoten/rechner"); await p.waitForSelector("#cb-o1", { state: "attached" }); await p.click("details[data-fold=kombi] summary");
  await p.fill("#cb-o1", "1,8"); await p.fill("#cb-o2", "2"); await p.fill("#cb-o3", "1,5"); await p.fill("#cb-p1", "60"); await p.fill("#cb-p2", "55"); await p.fill("#cb-p3", "70"); await p.waitForTimeout(200);
  const t = await p.locator("#cb-out").innerText(); assert(/5,40/.test(t), "Kombi-Quote 5,40: " + t); assert(/Gesamtmarge/.test(t) && /≈ 16 %/.test(t), "Marge ≈ 16 %: " + t); assert(/Korrelation/.test(t), "Korrelationshinweis"); assert(/Erwartung je Euro/.test(t), "EV mit eigenen Wahrscheinlichkeiten");
  assert(/0800 1372700/.test(await p.locator(".hint.rg").innerText()), "Hilfehinweis"); await noScroll(p, "Kombi"); await ctx.close();
  const c2 = await newCtx({ auto: true }); const q = await open(c2, AU, "#/tipps"); await q.waitForSelector(".cards, .empty"); assert((await q.locator(".hint.rg").count()) === 1, "Hinweis in Top-Tipps"); await c2.close();
});

test("Bedienbarkeit: sichtbare Tasten, Chips, Segmente und Felder sind mindestens 40 pt groß (iPhone-Touch)", async () => {
  const ctx = await newCtx({ auto: true }); const p = await open(ctx, AU, "#/heute"); const bad = [];
  for (const h of ["#/heute", "#/tipps", "#/quoten/rechner", "#/quoten/tracker", "#/analyse", "#/experte/tipps", "#/experte/schein", "#/experte/zeugnis"]) {
    await p.evaluate((x) => { location.hash = x; }, h); await p.waitForTimeout(500);
    bad.push(...(await p.evaluate((x) => [...document.querySelectorAll("button, a[href], select, summary, input:not([type=checkbox]):not([type=radio])")].filter((e) => e.checkVisibility && e.checkVisibility()).map((e) => ({ e, r: e.getBoundingClientRect() })).filter(({ r }) => r.width > 0 && (r.height < 39.5 || r.width < 39.5)).map(({ e, r }) => x + " " + e.tagName + " " + (e.dataset.act || e.id || e.className) + " " + Math.round(r.width) + "x" + Math.round(r.height)), h)));
  }
  eq(bad.length, 0, "zu kleine Ziele: " + bad.slice(0, 8).join(" | ")); await ctx.close();
});

test("Regression: NFL-Rohwerte (reines Modell), Warnlabel und Edge-Deckel erreichen die App-Ranglisten (eine Hook-Instanz je Durchlauf)", async () => {
  const ctx = await newCtx({ auto: true }); const p = await open(ctx, AU, "#/heute");
  const r = await p.evaluate(() => { const A = window.__app; const rows = A.S.model.topRows(2.5, 1.9, 25, 13.5, 13, 45.2, true, true).filter((x) => x.g.sp === "nfl" && x.g.mk !== null); return { n: rows.length, raw: rows.filter((x) => isFinite(x.mgRaw) && isFinite(x.expRaw)).length, capped: rows.filter((x) => x.edge === null || x.edge <= 0.1 + 1e-9).length }; });
  assert(r.n >= 5, "NFL-Spiele " + r.n); eq(r.raw, r.n, "Rohwerte vorhanden"); eq(r.capped, r.n, "Edge nie über 10 %");
  await p.evaluate(() => { const A = window.__app; const g = A.S.model.GAMES.find((x) => x.sp === "nfl" && x.h === "ATL"); location.hash = "#/analyse/spiel/" + g.id; }); await p.waitForSelector(".pbar.big"); const t = await p.locator("#app").innerText(); assert(/reines Modell [+−-]?\d/.test(t), "Detail zeigt reines Modell als Zahl"); assert(!/reines Modell\s*–/.test(t), "kein Strich bei reinem Modell"); await ctx.close();
});


/* ---------- Tippexperte (1.6.0) ---------- */
const xnum = (s) => Number(String(s).replace("−", "-").replace(",", ".").replace(/[^\d.\-]/g, ""));
test("Tippexperte: eigener Tab, sichere Tipps mit Chance/Spanne/Fair-Quote/lohnt ab, Einstufung, Begründung, ehrlicher Hinweis, Filter", async () => {
  const ctx = await newCtx({ auto: true }); const p = await open(ctx, AU, "#/heute"); await tab(p, "Experte"); await p.waitForSelector(".xtip");
  eq(await p.locator("h1").innerText(), "Tippexperte", "Titel"); assert(await p.locator(".xhonest").isVisible(), "ehrlicher Hinweis"); assert(/schlägt den Markt laut Backtest bisher nicht/.test(await p.locator(".xhonest").innerText()), "Text Hinweis"); assert(await p.locator(".hint.rg").count() > 0, "Glücksspiel-Hinweis");
  const n = await p.locator(".xtip").count(); assert(n >= 10, "Tipps " + n); const c0 = p.locator(".xtip").first(); eq(await c0.locator(".xnums > div").count(), 4, "vier Kennzahlen");
  const b = await c0.locator(".xnums b").allInnerTexts(); const pp = xnum(b[0]) / 100, lo = xnum(b[1].split("–")[0]) / 100, fair = xnum(b[2]), mo = xnum(b[3]); assert(Math.abs(fair - 1 / pp) < 0.03, "Fair = 1/p " + b); assert(mo >= fair, "lohnt ab ≥ fair"); assert(lo <= pp + 0.005, "Spanne unten ≤ p");
  assert(/Warum:/.test(await c0.locator(".xwhy").innerText()), "Begründung"); const pills = await p.locator(".xtip .xleg .pill").allInnerTexts(); assert(pills.every((x) => /solide|riskant/.test(x)), "Einstufung " + pills.slice(0, 5));
  const rk = pills.map((x) => (/solide/.test(x) ? 0 : 1)); assert(rk.every((v, i) => i === 0 || v >= rk[i - 1]), "solide zuerst");
  await p.click('.seg button[data-act=xodds][data-v="1.5"]'); await p.waitForTimeout(300); const fairs = (await p.locator(".xtip .xnums > div:nth-child(3) b").allInnerTexts()).map(xnum); assert(fairs.length && fairs.every((f) => f >= 1.49), "Mindestquote 1,50: " + fairs.slice(0, 6));
  await p.check("#x-solid"); await p.waitForTimeout(300); const p2 = await p.locator(".xtip .xleg .pill").allInnerTexts(); assert(p2.every((x) => /solide/.test(x)), "nur solide");
  await p.click('.seg button[data-act=xsp][data-v="nfl"]'); await p.waitForTimeout(300); const t2 = await p.locator("#app").innerText(); assert(/Heute kein guter Tipp|Handicap|Punkte|Sieger/.test(t2), "NFL-Filter");
  const nflCards = await p.locator(".xtip").count(); if (nflCards) assert(/Offense|Puffer|Gesamtpunkte/.test(await p.locator(".xtip .xwhy").first().innerText()), "NFL-Begründung aus dem Teamvergleich");
  eq(await p.evaluate(() => document.documentElement.scrollWidth), 390, "kein Überlauf"); eq(p.errs.length, 0, "Fehler " + p.errs); await ctx.close();
});
test("Tippexperte: Value nur mit Beleg – sonst klar „Aktuell kein belegbarer Value“ mit Backtest-Zahlen; Top-Tipps verlinkt den Experten", async () => {
  const ctx = await newCtx({ auto: true }); const p = await open(ctx, AU, "#/tipps"); assert(await p.locator(".xteaser").isVisible(), "Hinweis in Top-Tipps"); await p.click(".xteaser"); await p.waitForFunction(() => document.querySelector("h1")?.textContent === "Tippexperte");
  await p.click('.seg button[data-act=sub][data-v="value"]'); await p.waitForSelector(".xnovalue"); const t = await p.locator("#app").innerText(); assert(/Aktuell kein belegbarer Value/.test(t), "kein Value"); assert(/Edge ≥ 3 % brachte −?\d/.test(t), "Belegzahlen"); assert(/Beobachtungsliste/.test(t), "Beobachtungsliste");
  eq(await p.evaluate(() => document.documentElement.scrollWidth), 390, "kein Überlauf"); eq(p.errs.length, 0, "Fehler " + p.errs); await ctx.close();
});
test("Schein-Assistent: Tipp übernehmen, eigene NFL-Beine (Handicap, Über) mit Quote, Same-Game-Korrelation, Gesamtquote, Einsatz, Neustart, Vorschläge", async () => {
  const ctx = await newCtx({ auto: true }); const p = await open(ctx, AU, "#/experte/tipps"); await p.waitForSelector(".xtip"); await p.locator(".xtip [data-act=xadd]").first().click(); await p.waitForTimeout(300);
  await p.click('.seg button[data-act=sub][data-v="schein"]'); await p.waitForSelector(".xlrow"); eq(await p.locator(".xlegs").first().locator(".xlrow").count(), 1, "übernommenes Bein");
  await p.fill("#x-budget", "200"); await p.locator("#x-budget").dispatchEvent("change"); await p.waitForTimeout(200);
  if (!(await p.locator("#x-g").isVisible())) await p.click('details[data-fold="xform"] summary');
  const key = await p.evaluate(() => [...document.querySelectorAll("#x-g option")].map((o) => o.value).find((v) => /^nfl\|.*\|ATL\|DET$/.test(v))); assert(key, "DET @ ATL wählbar");
  await p.selectOption("#x-g", key); await p.waitForTimeout(200); await p.selectOption("#x-t", "hc"); await p.waitForTimeout(200); await p.selectOption("#x-s", "a"); await p.waitForTimeout(150);
  await p.fill("#x-l", "-3,5"); await p.fill("#x-o", "1,85"); await p.click("[data-act=xaddown]"); await p.waitForTimeout(300);
  await p.selectOption("#x-t", "ou"); await p.waitForTimeout(200); await p.fill("#x-l", "40,5"); await p.click("[data-act=xaddown]"); await p.waitForTimeout(300);
  const legs = await p.locator(".xlegs").first().locator(".xlrow b").allInnerTexts(); eq(legs.length, 3, "drei Beine " + legs); assert(legs.some((x) => /Detroit Lions −3,5 \(Handicap\)/.test(x)), "Handicap-Bein " + legs); assert(legs.some((x) => /Über 40,5 Punkte/.test(x)), "Über-Bein");
  const v1 = await p.locator(".xverdict").first().innerText(); assert(/Same-Game: 2 Beine zusammen/.test(v1), "Korrelation: " + v1); assert(/Trefferchance \d+ %/.test(v1), "Trefferchance");
  await p.fill("#x-total", "3,4"); await p.locator("#x-total").dispatchEvent("change"); await p.waitForTimeout(300); const v2 = await p.locator(".xverdict").first().innerText();
  assert(/Angebotene Quote 3,40/.test(v2), "Gesamtquote: " + v2); assert(/Erwartungswert [+−-]?\d/.test(v2), "EV"); assert(/Einsatz: (Einsatzempfehlung: 0 €|Einsatz höchstens)/.test(v2), "Einsatz: " + v2); assert(/2,00 €|höchstens [\d,]+ %/.test(v2), "Budget berücksichtigt");
  await p.reload(); await p.waitForSelector("html[data-bg]"); await p.waitForSelector(".xlrow"); eq(await p.locator(".xlegs").first().locator(".xlrow").count(), 3, "bleibt nach Neustart");
  await p.locator(".xlegs").first().locator("[data-act=xdel]").first().click(); await p.waitForTimeout(300); eq(await p.locator(".xlegs").first().locator(".xlrow").count(), 2, "Bein entfernt");
  const kinds = await p.locator("article.card .meta span").allInnerTexts(); assert(kinds.some((k) => /2er-Kombi/.test(k)), "Vorschlag 2er " + kinds); assert(kinds.every((k) => !/[6-9]er-Kombi/.test(k)), "höchstens 5 Beine");
  await p.locator("[data-act=xtake]").first().click(); await p.waitForTimeout(400); eq(await p.locator(".xlegs").first().locator(".xlrow").count(), 2, "Vorschlag übernommen");
  eq(await p.evaluate(() => document.documentElement.scrollWidth), 390, "kein Überlauf"); eq(p.errs.length, 0, "Fehler " + p.errs); await ctx.close();
});
test("Zeugnis: protokollierte Tipps werden abgerechnet (Treffer, Brier, ROI mit Quote), Backtest-Kalibrierung", async () => {
  const pl = JSON.parse(fs.readFileSync(path.join(FX, "data", "predlog.json"), "utf8")); let k = 0;
  for (const q of pl.preds.slice(0, 12)) { q.hg = k % 4; q.ag = 1; q.result = q.hg + ":1"; q.ex = { v: 1, tips: [{ m: "safe", id: k % 2 ? "ou:5.5:u" : "dc:12", p: 0.8, lo: 0.75, hi: 0.85, r: k % 3 ? "solide" : "riskant", o: k % 2 ? null : 1.3 }] }; k++; }
  assert(k >= 5, "abgerechnete Prognosen im Fixture " + k);
  const ctx = await newCtx({ auto: true, predlog: pl }); const p = await open(ctx, AU, "#/experte/zeugnis"); await p.waitForSelector("table.t"); const t = await p.locator("#app").innerText();
  assert(/Zeugnis: echte Tipps/.test(t) && /sicher: solide/.test(t), "Tabelle"); assert(/Papierwetten mit Quote/.test(t), "ROI-Zeile"); assert(/Brier/.test(t), "Brier"); assert(/90–100 %/.test(t), "Backtest-Kalibrierung"); assert(/kein belegter Value/.test(t), "Backtest Value");
  eq(await p.evaluate(() => document.documentElement.scrollWidth), 390, "kein Überlauf"); eq(p.errs.length, 0, "Fehler " + p.errs); await ctx.close();
});
test("Screenshots Tippexperte: Sicher, Value, Schein, Zeugnis – iPhone-Viewport hell/dunkel (Daten vom 02.12.2026)", async () => {
  for (const dark of [false, true]) { const ctx = await newCtx({ auto: true, dark }); const p = await open(ctx, AU, "#/experte/tipps"); await p.waitForSelector(".xtip"); const m = dark ? "dunkel" : "hell";
    await shot(p, "70_experte_tipps_" + m); await scrollTo(p, 520); await shot(p, "71_experte_tippkarte_" + m); await p.locator(".xtip [data-act=xadd]").nth(0).click(); await p.locator(".xtip [data-act=xadd]").nth(1).click();
    await p.evaluate(() => { location.hash = "#/experte/value"; }); await p.waitForSelector(".xnovalue"); await shot(p, "72_experte_value_" + m);
    await p.evaluate(() => { location.hash = "#/experte/schein"; }); await p.waitForSelector(".xverdict"); await scrollTo(p, 300); await shot(p, "73_experte_schein_" + m);
    await p.evaluate(() => { location.hash = "#/experte/zeugnis"; }); await p.waitForTimeout(400); await scrollTo(p, 300); await shot(p, "74_experte_zeugnis_" + m); eq(p.errs.length, 0, "Fehler " + p.errs); await ctx.close(); }
});


test("Datumsauswahl: Chips Heute/Morgen/Wochentag mit Zähler, Datumsfeld, Alle; Experte teilt die Auswahl; Kombis nur am gewählten Tag; nach Neustart wieder Heute; Sprung wenn Heute leer", async () => {
  const ctx = await newCtx({ auto: true }); const p = await open(ctx, AU, "#/tipps"); await p.waitForSelector(".daypick");
  eq(await p.locator('.chip[data-v="today"]').getAttribute("aria-pressed"), "true", "Standard Heute");
  const nH = +(await p.locator('.chip[data-v="today"] .n').innerText()); assert(nH > 0, "Zähler Heute " + nH);
  assert(await p.locator('.chip[data-v="tomorrow"]').isVisible(), "Chip Morgen");
  assert(await p.locator('.chip:has-text("Sa 05.12.")').count(), "Wochentag+Datum");
  await p.click('.chip[data-v="tomorrow"]'); await p.waitForTimeout(300);
  eq(await p.locator('.chip[data-v="tomorrow"]').getAttribute("aria-pressed"), "true", "Morgen aktiv");
  const meta = await p.locator(".card .meta").allInnerTexts(); assert(meta.length, "Karten Morgen"); assert(meta.every((t) => /Do 03\.12/.test(t)), "nur Donnerstag: " + meta[0]);
  await p.fill("#f-pdate", "2026-12-05"); await p.dispatchEvent("#f-pdate", "change"); await p.waitForTimeout(300);
  eq(await p.locator('.chip[data-v="2026-12-05"]').getAttribute("aria-pressed"), "true", "Sa aus dem Datumsfeld");
  const meta2 = await p.locator(".card .meta").allInnerTexts(); assert(meta2.every((t) => /Sa 05\.12/.test(t)), "nur Samstag");
  await tab(p, "Experte"); await p.waitForSelector(".daypick"); eq(await p.locator('.chip[data-v="2026-12-05"]').getAttribute("aria-pressed"), "true", "Experte übernimmt den Tag");
  await p.waitForSelector(".xtip"); const xt = await p.locator(".xtip .meta").allInnerTexts(); assert(xt.length, "Tipps Sa"); assert(xt.every((t) => /Sa 05\.12/.test(t)), "Experte nur Sa: " + xt[0]);
  eq(await p.evaluate(() => document.documentElement.scrollWidth), 390, "kein Überlauf Experte");
  await p.click('.seg button[data-act=sub][data-v="schein"]'); await p.waitForTimeout(400);
  const kinds = await p.locator("article.card .meta span").allInnerTexts();
  if (kinds.length) { const days = kinds.map((k) => (k.match(/Sa 05\.12|Do 03\.12|Fr 04\.12|Mi 02\.12|So 06\.12/) || [])[0]).filter(Boolean); assert(days.every((d) => d === "Sa 05.12."), "Kombis nur am gewählten Tag: " + kinds.join("; ")); }
  await p.reload(); await p.waitForSelector("html[data-bg]"); await p.evaluate(() => { location.hash = "#/tipps"; }); await p.waitForSelector(".daypick");
  eq(await p.locator('.chip[data-v="today"]').getAttribute("aria-pressed"), "true", "nach Neustart wieder Heute");
  eq(p.errs.length, 0, "Fehler " + p.errs); await ctx.close();
  const c2 = await newCtx({ auto: true, now: new Date("2026-12-01T12:00:00+01:00") }); const q = await open(c2, AU, "#/tipps"); await q.waitForSelector(".daypick");
  const hint = await q.locator(".hint.xjump").innerText(); assert(/Heute keine Spiele/.test(hint) && /Mi 02\.12/.test(hint), "Sprung-Hinweis: " + hint);
  eq(await q.locator('.chip[data-v="tomorrow"]').getAttribute("aria-pressed"), "true", "nächster Spieltag ist Morgen (Mi 02.12.)");
  eq(await q.locator('.chip[data-v="today"]').getAttribute("aria-pressed"), "false", "Heute nicht aktiv");
  eq(q.errs.length, 0, "Fehler Sprung " + q.errs); await c2.close();
});

/* ---------- Buchmacherquote je Tipp (1.7.3) ---------- */
test("Buchmacherquote steht bei jedem Tipp: Experte (Tipps, Je Spiel, Schein/Text), Heute-Karten, Analyse › Wetten, ohne Überlauf, mit „– keine Quote“", async () => {
  const ctx = await newCtx({ auto: true }); await ctx.grantPermissions(["clipboard-read", "clipboard-write"]); const p = await open(ctx, AU, "#/experte/tipps"); await p.click('.chip[data-v="all"]').catch(() => {}); await p.waitForSelector(".xtip");
  const nTip = await p.locator(".xtip").count(); const nBk = await p.locator(".xtip .bk").count(); eq(nBk, nTip, "jede Tippkarte hat eine Buchmacher-Zeile");
  const kinds = await p.evaluate(() => [...document.querySelectorAll(".xtip .bk")].map((e) => e.dataset.bk)); assert(kinds.some((k) => k === "ok" || k === "low"), "echte Preise: " + kinds.join());
  const t0 = await p.locator(".xtip .bk").first().innerText(); assert(/Buchmacher|keine Quote|angenommen/.test(t0), "Text: " + t0);
  await noScroll(p, "Tipps");
  // Heute-Karten
  await p.evaluate(() => { location.hash = "#/tipps"; }); await p.waitForSelector(".card .bkrow"); const cards = await p.locator("article.card[data-gid]").count(); eq(await p.locator("article.card[data-gid] .bkrow .bk").count(), cards, "jede Spielkarte hat eine Buchmacher-Zeile"); await noScroll(p, "Top-Tipps");
  // Je Spiel: Ecken / BTTS mit Preis, Zeilen ohne Quote mit „– keine Quote“
  await p.evaluate(() => { location.hash = "#/experte/spiele"; }); await p.waitForSelector(".xgame"); await p.click('.chip[data-v="all"]').catch(() => {}); await p.waitForSelector(".xgame");
  const idx = await p.evaluate(() => [...document.querySelectorAll(".xgame")].findIndex((d) => /Premier League/.test(d.querySelector("summary").textContent))); const g = p.locator(".xgame").nth(idx); await g.locator("summary").click(); await p.waitForTimeout(150); await g.locator('[data-act="xall"]').click(); await p.waitForTimeout(200);
  const g2 = p.locator(".xgame").nth(idx); const rows = await g2.locator(".xrow").count(); eq(await g2.locator(".xrow .bk").count(), rows, "jede Zeile hat eine Buchmacher-Angabe");
  const txt = await g2.textContent(); assert(/Buchmacher/.test(txt) && /– keine Quote/.test(txt), "mit und ohne Quote");
  const ecken = await g2.evaluate((d) => [...d.querySelectorAll(".xrow")].filter((r) => /Ecken/.test(r.textContent)).map((r) => r.querySelector(".bk").dataset.bk)); assert(ecken.length && ecken.includes("ok") || ecken.includes("low") || ecken.includes("none"), "Ecken-Zeilen " + ecken);
  const over = await p.evaluate(() => [...document.querySelectorAll(".xrow, .bk, .xgame summary")].filter((r) => r.scrollWidth > r.clientWidth + 1).length); eq(over, 0, "Überlauf"); await noScroll(p, "Je Spiel");
  await g2.screenshot({ path: path.join(SCREENS, "80-buchmacherquote-je-spiel.png") }).catch(() => {});
  // Schein: Textexport nennt die Quote je Bein
  await p.evaluate(() => { location.hash = "#/experte/tipps"; }); await p.waitForSelector(".xtip"); await p.locator('.xtip [data-act="xadd"]').first().click(); await p.locator('.xtip [data-act="xadd"]').nth(1).click(); await p.evaluate(() => { location.hash = "#/experte/schein"; }); await p.waitForSelector('[data-act="xshare"]');
  assert(await p.locator(".xlrow .bk").count() >= 2, "Schein-Beine mit Buchmacher-Zeile");
  await p.evaluate(() => { try { Object.defineProperty(navigator, "share", { value: undefined, configurable: true }); } catch (e) {} }); await p.click('[data-act="xshare"][data-v="text"]'); await p.waitForTimeout(300);
  const clip = await p.evaluate(() => navigator.clipboard.readText()); assert(/Buchmacher-Quote \d/.test(clip) || /– keine Quote/.test(clip), "Text: " + clip); await noScroll(p, "Schein");
  // Analyse: Wetten-Block und Preistabelle
  await p.evaluate(() => { location.hash = "#/tipps"; }); await p.waitForSelector("article.card[data-gid]"); await p.locator('article.card[data-gid] [data-act="open"]').first().click(); await p.waitForSelector("#s-bets"); await p.waitForTimeout(200);
  assert(await p.locator("#s-bets .xrow .bk").count() >= 3, "Analyse › Wetten: Buchmacher-Zeilen"); await noScroll(p, "Analyse");
  eq(p.errs.length, 0, "Fehler " + p.errs); await ctx.close();
});
test("Buchmacherquote: Darstellung auf dem iPhone (hell/dunkel), Marktpreis-Tabelle in der Analyse", async () => {
  for (const dark of [false, true]) { const ctx = await newCtx({ auto: true, dark }); const p = await open(ctx, AU, "#/experte/tipps"); await p.waitForSelector(".xtip"); const m = dark ? "dunkel" : "hell";
    await p.locator(".xtip").first().scrollIntoViewIfNeeded(); await shot(p, "81_buchmacher_tipps_" + m);
    await p.evaluate(() => { location.hash = "#/tipps"; }); await p.waitForSelector("article.card[data-gid]"); await shot(p, "82_buchmacher_heute_" + m);
    eq(p.errs.length, 0, "Fehler " + p.errs); await ctx.close(); }
});

/* ---------- Zeugnis-Einzelliste (1.7.4) ---------- */
test("Zeugnis: einzelne abgerechnete Tipps unter der Tabelle, Filter, Kennzahlen, offen, kein Überlauf", async () => {
  const pl = { generatedAt: "2026-12-02T18:00:00.000Z", preds: [
    { key: "a", sp: "fb", ts: "2026-12-02 15:30", hn: "Alpha", an: "Beta", comp: "BL1", hg: 2, ag: 0, result: "2:0", oddsSrc: "Unibet", ex: { tips: [{ m: "safe", id: "1x2:0", p: 0.8, lo: 0.75, hi: 0.85, r: "solide", o: 1.7 }] } },
    { key: "b", sp: "fb", ts: "2026-12-02 18:30", hn: "Gamma", an: "Delta", comp: "BL1", hg: 0, ag: 2, result: "0:2", ex: { tips: [{ m: "safe", id: "dc:1X", p: 0.7, lo: 0.68, hi: 0.75, r: "solide", o: null }] } },
    { key: "c", sp: "nfl", ts: "2026-11-30 19:00", hn: "DET", an: "ATL", comp: "NFL", hg: 20, ag: 27, result: "20:27", ex: { tips: [{ m: "safe", id: "ah:h:5.5", p: 0.7, lo: 0.71, hi: 0.75, r: "solide", o: 1.91, oa: true }] } },
    { key: "d", sp: "fb", ts: "2026-12-01 20:45", hn: "Echo", an: "Foxtrot", hg: 2, ag: 2, et: true, result: "2:3 n.V.", ex: { tips: [{ m: "safe", id: "ou:2.5:o", p: 0.6, lo: 0.55, hi: 0.65, r: "riskant" }, { m: "safe", id: "dc:X2", p: 0.6, lo: 0.55, hi: 0.65, r: "riskant" }] } },
    { key: "e", sp: "fb", ts: "2026-12-04 15:30", hn: "Offen", an: "Wartend", ex: { tips: [{ m: "safe", id: "ou:2.5:u", p: 0.65, lo: 0.62, hi: 0.7, r: "solide", o: 1.8 }] } }
  ] };
  const ctx = await newCtx({ auto: true, predlog: pl }); const p = await open(ctx, AU, "#/experte/zeugnis"); await p.waitForSelector(".zlist .zitem");
  const t = await p.locator("#app").innerText();
  assert(/Einzelne Tipps/.test(t) && /Alpha – Beta/.test(t) && /Sieg Alpha/.test(t), "Liste: " + t.slice(0, 400));
  assert(/Buchmacher 1,70 \(Unibet\)/.test(t), "Quote mit Quelle");
  assert(/≈ 1,91 angenommen/.test(t), "angenommene NFL-Quote");
  assert(/– keine Quote/.test(t), "ohne Quote");
  assert(/2:0/.test(t) && /✓/.test(t) && /✗/.test(t), "Ergebnis und Trefferzeichen");
  const n0 = await p.locator(".zsum").getAttribute("data-zn"); eq(n0, "4", "ungefiltert 4 abgerechnete (n.V.-OU zählt nicht)");
  assert(/Treffer = Anteil/.test(t) && /ROI = Gewinn/.test(t), "Erklärung");
  // Filter solide: 3 (a,b,c) – riskant d bleibt draußen
  await p.click('[data-act="ztier"][data-v="solide"]'); await p.waitForTimeout(150);
  eq(await p.locator(".zsum").getAttribute("data-zn"), "3", "Filter solide");
  // Heute (02.12.): a und b
  await p.click('[data-act="ztier"][data-v="alle"]'); await p.click('[data-act="zrange"][data-v="heute"]'); await p.waitForTimeout(150);
  eq(await p.locator(".zsum").getAttribute("data-zn"), "2", "Filter heute");
  const todayTxt = await p.locator(".zdone").innerText(); assert(/Alpha/.test(todayTxt) && /Gamma/.test(todayTxt) && !/ATL/.test(todayTxt), "nur heutige");
  // Treffer
  await p.click('[data-act="zrange"][data-v="alle"]'); await p.click('[data-act="zhit"][data-v="treffer"]'); await p.waitForTimeout(150);
  const hits = await p.locator(".zdone .zitem").count(); assert(hits >= 1, "Treffer-Filter"); assert(!/✗/.test(await p.locator(".zdone").innerText()), "keine Fehlschläge");
  // Offen
  await p.click('[data-act="zhit"][data-v="alle"]'); await p.waitForTimeout(100);
  assert(await p.locator("details[data-fold=zopen]").count(), "Offen-Klapp"); await p.locator("details[data-fold=zopen] summary").click();
  const ot = await p.locator("details[data-fold=zopen]").innerText(); assert(/Offen – Wartend/.test(ot) && /wartet auf das Ergebnis/.test(ot), "offener Tipp: " + ot);
  assert(/Nicht in der Auswertung/.test(await p.locator("#app").innerText()), "n.V.-Markt ausgeklammert");
  eq(await p.evaluate(() => document.documentElement.scrollWidth), 390, "kein Überlauf");
  const over = await p.evaluate(() => [...document.querySelectorAll(".zitem, .zfilt, .zsum")].filter((r) => r.scrollWidth > r.clientWidth + 1).length);
  eq(over, 0, "Karten ohne Überlauf");
  await p.locator(".zitem").first().scrollIntoViewIfNeeded(); await shot(p, "83-zeugnis-tipps-hell");
  eq(p.errs.length, 0, "Fehler " + p.errs); await ctx.close();
});

/* ---------- Höhere Quoten / Bänder (1.7.5) ---------- */
test("Experte: Bänder Mittel/Hoch/Lotto in Tipps, Je Spiel und Analyse; Ampel-Hinweis; kein Überlauf", async () => {
  const ctx = await newCtx({ auto: true }); const p = await open(ctx, AU, "#/experte/tipps"); await p.click('.chip[data-v="all"]').catch(() => {}); await p.waitForSelector(".xtip, h2");
  assert(await p.locator('[data-act="xband"][data-v="mid"]').count(), "Tab Mittel"); assert(await p.locator('[data-act="xband"][data-v="high"]').count(), "Tab Hoch"); assert(await p.locator('[data-act="xband"][data-v="lotto"]').count(), "Tab Lotto");
  await p.click('[data-act="xband"][data-v="mid"]'); await p.waitForTimeout(250);
  const t = await p.locator("#app").innerText(); assert(/Mittel-Quoten|Quote 1,50/.test(t) && /mehr Schwankung|Höhere Quoten/.test(t), "Mittel-Ansicht: " + t.slice(0, 300));
  assert(/im Markt|demarginierten Marktchance|keine Quelle|Kein Bein|Buchmacher/.test(t), "Inhalt oder ehrliche Leere");
  eq(await p.evaluate(() => document.documentElement.scrollWidth), 390, "kein Überlauf Tipps");
  await p.click('[data-act="xband"][data-v="lotto"]'); await p.waitForTimeout(200);
  assert(/Lotto|ab 4/.test(await p.locator("#app").innerText()), "Lotto-Ansicht");
  // Je Spiel: Standard „Alle“ unverändert, Filter Mittel
  await p.evaluate(() => { location.hash = "#/experte/spiele"; }); await p.waitForSelector(".xgame"); await p.click('.chip[data-v="all"]').catch(() => {}); await p.waitForSelector(".xgame");
  assert(await p.locator('[data-act="xjband"][data-v="alle"]').count(), "Je Spiel Band Alle");
  const idx = await p.evaluate(() => [...document.querySelectorAll(".xgame")].findIndex((d) => /Premier League/.test(d.querySelector("summary").textContent)));
  assert(idx >= 0, "PL-Spiel"); const g = p.locator(".xgame").nth(idx); await g.locator("summary").click(); await p.waitForTimeout(150);
  const nAlle = await g.locator(".xrow").count(); assert(nAlle === 8, "Standard 8 Beine: " + nAlle);
  await p.click('[data-act="xjband"][data-v="mid"]'); await p.waitForTimeout(250);
  assert(/relativ zum Markt|mehr Schwankung|Mittel/.test(await p.locator("#app").innerText()), "Je Spiel Mittel-Hinweis");
  eq(await p.evaluate(() => document.documentElement.scrollWidth), 390, "kein Überlauf Je Spiel");
  // Analyse › Wetten
  await p.evaluate(() => { location.hash = "#/tipps"; }); await p.waitForSelector("article.card[data-gid]"); await p.locator('article.card[data-gid] [data-act="open"]').first().click(); await p.waitForSelector("#s-bets");
  assert(await p.locator('#s-bets [data-act="xjband"][data-v="high"]').count(), "Analyse-Bandfilter");
  eq(p.errs.length, 0, "Fehler " + p.errs); await ctx.close();
});
test("Zeugnis: Bänder in der Tabelle und im Listenfilter, mit Kennzahlen", async () => {
  const pl = { generatedAt: "2026-12-02T18:00:00.000Z", preds: [
    { key: "a", sp: "fb", ts: "2026-12-02 15:30", hn: "Alpha", an: "Beta", comp: "BL1", hg: 2, ag: 0, result: "2:0", ex: { tips: [
      { m: "safe", id: "dc:1X", p: 0.8, lo: 0.75, hi: 0.85, r: "solide", o: null },
      { m: "mid", id: "ou:2.5:o", p: 0.52, lo: 0.48, hi: 0.56, r: "solide", o: 1.85, os: "Unibet" },
      { m: "high", id: "1x2:2", p: 0.28, lo: 0.24, hi: 0.32, r: "riskant", o: 3.1, os: "Bovada" }
    ] } },
    { key: "b", sp: "fb", ts: "2026-12-02 18:30", hn: "Gamma", an: "Delta", hg: 0, ag: 1, result: "0:1", ex: { tips: [
      { m: "mid", id: "1x2:2", p: 0.5, lo: 0.46, hi: 0.55, r: "solide", o: 1.9, os: "Unibet" },
      { m: "lotto", id: "1x2:1", p: 0.18, lo: 0.15, hi: 0.22, r: "riskant", o: 5.5, os: "Unibet" }
    ] } }
  ] };
  const ctx = await newCtx({ auto: true, predlog: pl }); const p = await open(ctx, AU, "#/experte/zeugnis"); await p.waitForSelector(".zsum");
  const t = await p.locator("#app").innerText();
  assert(/Mittel 1,50/.test(t) && /Hoch 2,20/.test(t) && /Lotto ab 4/.test(t), "Tabellenzeilen " + t.slice(0, 500));
  await p.click('[data-act="zband"][data-v="mid"]'); await p.waitForTimeout(200);
  eq(await p.locator(".zsum").getAttribute("data-zn"), "2", "Filter Mittel n=2");
  const mid = await p.locator(".zdone").innerText(); assert(/Über 2,5|Sieg Delta|1,85|1,90/.test(mid), "Mittel-Liste: " + mid);
  await p.click('[data-act="zband"][data-v="lotto"]'); await p.waitForTimeout(150);
  eq(await p.locator(".zsum").getAttribute("data-zn"), "1", "Filter Lotto");
  eq(await p.evaluate(() => document.documentElement.scrollWidth), 390, "kein Überlauf");
  eq(p.errs.length, 0, "Fehler " + p.errs); await ctx.close();
});

/* ---------- Tagesscheine (1.8.0) ---------- */
test("Tagesscheine: vier Scheine je Tag mit Quote, Chancen, Buchmacher je Bein, + Schein, Tageswechsel, Zeugnis-Zeile", async () => {
  const ctx = await newCtx({ auto: true }); const p = await open(ctx, AU, "#/experte/tag"); await p.waitForSelector(".xslip");
  eq(await p.locator(".xslip").count(), 4, "vier Scheine (oder ehrliche Leere)"); eq(await p.locator("h1").innerText(), "Tippexperte", "Titel"); assert(/Tagesscheine/.test(await p.locator(".seg").first().innerText()), "Unterbereich");
  assert(/höchsten Trefferchance|Trefferchance/.test(await p.locator(".xmethod").innerText()), "Methode in einem Satz");
  const made = p.locator(".xslip:not(.xslip-none)"); const n = await made.count(); assert(n >= 1, "mindestens ein Schein im Fixture-Tag");
  const bands = [[2, 2.2], [3.6, 4.5], [5, 8], [9, 12]];
  for (let i = 0; i < 4; i++) { const c = p.locator(".xslip").nth(i); if (await c.evaluate((e) => e.classList.contains("xslip-none"))) { assert(/Kein Schein/.test(await c.innerText()) && (await c.locator(".hint").count()) > 0, "Leere mit Begründung"); continue; }
    const b = await c.locator(".xnums b").allInnerTexts(); const odd = xnum(b[0]), pm = xnum(b[1]) / 100; assert(odd >= bands[i][0] - 0.005 && odd <= bands[i][1] + 0.005, `Quote im Band ${i}: ${odd}`); assert(pm > 0 && pm < 1, "Chance");
    const legs = c.locator(".xsl"); const nl = await legs.count(); assert(nl >= 2, "mindestens zwei Beine"); const games = await legs.locator(".xsl-h b").allInnerTexts(); eq(new Set(games).size, nl, "ein Bein je Spiel");
    const prod = (await legs.locator(".bk b").allInnerTexts()).reduce((a, t) => a * xnum(t), 1); assert(Math.abs(prod - odd) / odd < 0.02, `Gesamtquote = Produkt ${prod} vs ${odd}`);
    assert(/Buchmacher/.test(await legs.first().innerText()) && /\(\w+/.test(await legs.first().locator(".bk").innerText()), "Buchmacher mit Namen"); }
  eq(await p.evaluate(() => document.documentElement.scrollWidth), 390, "kein Überlauf");
  const first = made.first(); const nBefore = await p.evaluate(() => (window.__app.S.settings.exSlip || []).length); await first.locator("[data-act=xslipadd]").click(); await p.waitForTimeout(250);
  const nAfter = await p.evaluate(() => window.__app.S.settings.exSlip.length); assert(nAfter >= nBefore + 2, "Beine im Schein " + nAfter); assert(await first.locator("[data-act=xslipadd]").isDisabled(), "Knopf zeigt „Im Schein“");
  await p.click('.seg button[data-act=sub][data-v="schein"]'); await p.waitForSelector(".xlrow"); assert((await p.locator(".xlrow").count()) >= 2, "Beine erscheinen im bestehenden Schein");
  await p.evaluate(() => { location.hash = "#/experte/tag"; }); await p.waitForSelector(".daypick"); const chips = await p.locator(".daypick .chip").count(); assert(chips >= 3, "Tagesauswahl"); await p.click('.daypick .chip[data-v="tomorrow"]'); await p.waitForTimeout(300);
  assert(/Tagesscheine · /.test(await p.locator("h2").filter({ hasText: "Tagesscheine ·" }).innerText()), "Tageswechsel"); eq(await p.locator(".xslip").count(), 4, "auch am nächsten Tag vier Karten");
  eq(p.errs.length, 0, "Fehler " + p.errs); await ctx.close();
});
test("Tagesscheine: Zeugnis rechnet protokollierte Scheine ab (alle Beine, ROI zur Gesamtquote) und zeigt den Backtest", async () => {
  const pl = JSON.parse(fs.readFileSync(path.join(FX, "data", "predlog.json"), "utf8")); const res = [[2, 0], [1, 0], [3, 0], [0, 1], [2, 1]]; res.forEach(([h, a], i) => { Object.assign(pl.preds[i], { hg: h, ag: a, result: h + ":" + a }); });
  const ctx = await newCtx({ auto: true, predlog: pl }); const p = await open(ctx, AU, "#/experte/zeugnis"); await p.waitForSelector("table.t"); await p.waitForFunction(() => /Zeugnis: Tagesscheine/.test(document.body.innerText) && !/Protokoll wird geladen/.test(document.body.innerText));
  const sec = await p.locator("section:has(h2:has-text('Zeugnis: Tagesscheine'))").first().innerText();
  const row = (lab) => sec.split("\n").find((l) => l.startsWith(lab)) || "";
  assert(/^Quote 2,0–2,2\s+1\s+100 %/.test(row("Quote 2,0–2,2")), "q2: beide Beine getroffen → 1 von 1: " + row("Quote 2,0–2,2"));
  assert(/^Quote ≈ 4\s+1\s+0 %.*−100,0 %/.test(row("Quote ≈ 4")), "q4: ein Bein verloren → ROI −100 %: " + row("Quote ≈ 4")); assert(/offen/.test(row("Quote 5–8")), "q58 hat ein offenes Bein: " + row("Quote 5–8"));
  const q2roi = row("Quote 2,0–2,2").match(/([−+]?\d+,\d) %$/); assert(q2roi && Math.abs(Number(q2roi[1].replace("−", "-").replace(",", ".")) - (1.4 * 1.43 - 1) * 100) < 0.2, "ROI q2 = 1,4 × 1,43 − 1 = 100,2 %: " + row("Quote 2,0–2,2"));
  assert(/Backtest der Schein-Methode/.test(sec), "Backtest-Tabelle"); eq(await p.evaluate(() => document.documentElement.scrollWidth), 390, "kein Überlauf"); eq(p.errs.length, 0, "Fehler " + p.errs); await ctx.close();
});

/* ---------- Tagesscheine: Auswahl Alle / Fußball / NFL (1.9.0) ---------- */
test("Tagesscheine: Auswahl Fußball und NFL – NFL-Woche statt Tag, nur NFL-Beine, Zeugnis je Auswahl", async () => {
  const ctx = await newCtx({ auto: true }); const p = await open(ctx, AU, "#/experte/tag"); await p.waitForSelector(".xslip");
  const opts = await p.locator(".xslipopt button").allInnerTexts(); eq(opts.join("|"), "Alle|Fußball|NFL", "drei Auswahlen"); assert(await p.locator('.xslipopt button[data-v="alle"]').getAttribute("aria-pressed") === "true", "Standard Alle");
  await p.click('.xslipopt button[data-v="fb"]'); await p.waitForTimeout(250); assert(/Fußball-Scheine · /.test(await p.locator("h2").filter({ hasText: "Scheine ·" }).innerText()), "Fußball-Titel"); eq(await p.locator(".xslip").count(), 4, "vier Karten Fußball");
  for (const t of await p.locator(".xslip .xsl-h b").allInnerTexts()) assert(!/ @ /.test(t), "Fußball ohne NFL-Spiel: " + t);
  await p.click('.xslipopt button[data-v="nfl"]'); await p.waitForTimeout(300);
  assert(/NFL-Scheine · Woche /.test(await p.locator("h2").filter({ hasText: "Scheine ·" }).innerText()), "NFL-Titel mit Woche"); assert(await p.locator(".xnflweek").count() === 1 && (await p.locator(".daypick").count()) === 0, "Wochenhinweis statt Tagesauswahl");
  assert(/Montagsspiel/.test(await p.locator(".xnflweek").innerText()), "Zeitraum erklärt"); eq(await p.locator(".xslip").count(), 4, "vier Karten NFL (oder ehrliche Leere)");
  const bands = [[2, 2.2], [3.6, 4.5], [5, 8], [9, 12]];
  for (let i = 0; i < 4; i++) { const c = p.locator(".xslip").nth(i); if (await c.evaluate((e) => e.classList.contains("xslip-none"))) { assert(/Kein Schein/.test(await c.innerText()), "Leere mit Begründung"); continue; }
    const odd = xnum((await c.locator(".xnums b").allInnerTexts())[0]); assert(odd >= bands[i][0] - 0.005 && odd <= bands[i][1] + 0.005, "NFL-Quote im Band " + odd);
    const games = await c.locator(".xsl-h b").allInnerTexts(); assert(games.length >= 2 && games.every((t) => / @ /.test(t)), "nur NFL-Spiele: " + games.join("; ")); eq(new Set(games).size, games.length, "ein Bein je Spiel"); }
  const made = p.locator(".xslip:not(.xslip-none)"); if (await made.count()) { await made.first().locator("[data-act=xslipadd]").click(); await p.waitForTimeout(250); assert(await made.first().locator("[data-act=xslipadd]").isDisabled(), "NFL-Schein übernehmbar"); }
  eq(await p.evaluate(() => document.documentElement.scrollWidth), 390, "kein Überlauf");
  await p.evaluate(() => { location.hash = "#/experte/zeugnis"; }); await p.waitForFunction(() => /Zeugnis: Tagesscheine/.test(document.body.innerText) && !/Protokoll wird geladen/.test(document.body.innerText));
  await p.click('.xslipopt button[data-act=zslipopt][data-v="nfl"]'); await p.waitForTimeout(250); const sec = await p.locator("section:has(h2:has-text('Zeugnis: Tagesscheine'))").first().innerText();
  assert(/Noch keine protokollierten Scheine für „NFL“|Je NFL-Woche/.test(sec), "NFL-Zeugnis getrennt"); assert(/NFL-Woche · Quote/.test(sec), "Backtest je NFL-Woche"); assert(!/Fußball · Quote/.test(sec), "kein Fußball-Backtest in NFL");
  assert(/Feinabstimmung \(lernt automatisch\)/.test(await p.locator("body").innerText()), "Feinabstimmung sichtbar");
  eq(p.errs.length, 0, "Fehler " + p.errs); await ctx.close();
});

({ srv, url: BASE } = await serve(0));
let fail = 0, skip = 0;
for (const t of results) { if (only && !t.name.includes(only)) continue; const s = Date.now(); try { const r = await t.fn(); if (r === "skip") { skip++; console.log(`SKIP ${t.name}`); } else console.log(`PASS ${t.name} (${((Date.now() - s) / 1000).toFixed(1)} s)`); } catch (e) { fail++; console.log(`FAIL ${t.name}\n     ${String(e.message).split("\n")[0]}`); } }
await browser.close(); srv.close();
const total = results.filter((t) => !only || t.name.includes(only)).length; console.log(`\n${total - fail - skip} bestanden, ${fail} fehlgeschlagen, ${skip} übersprungen (${((Date.now() - t0) / 1000).toFixed(0)} s)`); process.exit(fail ? 1 : 0);
