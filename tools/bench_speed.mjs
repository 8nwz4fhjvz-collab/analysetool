// Messung der App-Geschwindigkeit (Playwright/Chromium, gedrosseltes Mobilprofil). Aufruf: node tools/bench_speed.mjs [--label=vorher] [--url=http://...] [--cpu=4] [--out=datei.json]
// Lokaler Server liefert gzip wie GitHub Pages (Cache-Control: max-age=600). Misst Kaltstart (leerer Cache), Warmstart (Service Worker + HTTP-Cache), Tabwechsel.
import http from "node:http"; import fs from "node:fs"; import path from "node:path"; import zlib from "node:zlib"; import { fileURLToPath } from "node:url"; import { chromium, devices } from "playwright";
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith("--" + k + "=")); return a ? a.slice(k.length + 3) : d; };
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."); const label = arg("label", "lauf"); const cpu = Number(arg("cpu", "4")); const outFile = arg("out", "");
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".webmanifest": "application/manifest+json", ".png": "image/png" };
const gz = new Map();
const srv = http.createServer((req, res) => { let p = decodeURIComponent(new URL(req.url, "http://x").pathname); if (p.endsWith("/")) p += "index.html"; const f = path.join(root, p);
  if (!f.startsWith(root) || /\/(tests|node_modules|tools|pipeline|\.git)\//.test(p) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { res.writeHead(404); res.end("nf"); return; }
  const ext = path.extname(f); const raw = fs.readFileSync(f); const h = { "Content-Type": TYPES[ext] || "application/octet-stream", "Cache-Control": "max-age=600", ETag: '"' + raw.length + "-" + fs.statSync(f).mtimeMs + '"' };
  if (req.headers["if-none-match"] === h.ETag) { res.writeHead(304, h); res.end(); return; }
  if (/\.(html|js|css|json|webmanifest)$/.test(ext) && /gzip/.test(req.headers["accept-encoding"] || "")) { let z = gz.get(f + raw.length); if (!z) { z = zlib.gzipSync(raw, { level: 6 }); gz.set(f + raw.length, z); } res.writeHead(200, { ...h, "Content-Encoding": "gzip", "Content-Length": z.length }); res.end(z); } else { res.writeHead(200, h); res.end(raw); } });
await new Promise((ok) => srv.listen(0, "127.0.0.1", ok)); const BASE = arg("url", "http://127.0.0.1:" + srv.address().port + "/");
const browser = await chromium.launch(); const iphone = devices["iPhone 13"]; const FIXED = new Date(arg("now", "2026-12-06T11:30:00+01:00"));
async function ctxOf() { const ctx = await browser.newContext({ ...iphone, locale: "de-DE", timezoneId: "Europe/Berlin", serviceWorkers: "allow" }); return ctx; }
async function throttle(page) { const c = await page.context().newCDPSession(page); await c.send("Network.enable"); await c.send("Network.emulateNetworkConditions", { offline: false, latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 }); await c.send("Emulation.setCPUThrottlingRate", { rate: cpu }); return c; }
async function mask(ctx, page) { const c = await ctx.newCDPSession(page); await c.send("Emulation.setUserAgentOverride", { userAgent: iphone.userAgent, userAgentMetadata: { brands: [{ brand: "Chromium", version: "130" }, { brand: "Not?A_Brand", version: "99" }], platform: "iOS", platformVersion: "17.0", mobile: true, model: "iPhone", architecture: "", bitness: "" } }).catch(() => {}); }
async function load(page, hash, sw) { const reqs = []; page.on("response", async (r) => { const u = r.url(); if (!u.startsWith(BASE)) return; const hd = r.headers(); reqs.push({ url: u.slice(BASE.length), status: r.status(), enc: hd["content-length"] ? +hd["content-length"] : 0, sw: r.fromServiceWorker() }); });
  const t0 = performance.now(); await page.goto(BASE + "?nolive" + (sw ? "" : "&nosw") + hash, { waitUntil: "commit" }); await page.waitForSelector("html[data-ready]", { timeout: 120000 }); const ready = Math.round(performance.now() - t0);
  const nav = await page.evaluate(() => { const n = performance.getEntriesByType("navigation")[0]; const fcp = performance.getEntriesByName("first-contentful-paint")[0]; const res = performance.getEntriesByType("resource").map((r) => ({ n: r.name.split("/").slice(-2).join("/").split("?")[0], enc: r.encodedBodySize, dec: r.decodedBodySize, dur: Math.round(r.duration) })); return { dcl: Math.round(n.domContentLoadedEventEnd), load: Math.round(n.loadEventEnd), fcp: fcp ? Math.round(fcp.startTime) : null, res, heap: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1e6) : null }; });
  return { ready, nav, reqs }; }
// Zeit bis die Ansicht nach einer Aktion fertig gezeichnet ist: Start bei Klick, Ende bei zwei Animationsframes nach der letzten DOM-Änderung (max. 15 s)
async function timeAction(page, fn, settleMs = 120) { return await page.evaluate(async ({ fnSrc, settleMs }) => { const app = document.getElementById("app"); const t0 = performance.now(); let last = t0; const mo = new MutationObserver(() => { last = performance.now(); }); mo.observe(document.body, { childList: true, subtree: true, attributes: false }); (0, eval)("(" + fnSrc + ")")(); await new Promise((ok) => { const tick = () => { if (performance.now() - last > settleMs || performance.now() - t0 > 15000) ok(); else setTimeout(tick, 16); }; setTimeout(tick, 16); }); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); mo.disconnect(); return Math.round(last - t0); }, { fnSrc: fn.toString(), settleMs }); }
const out = { label, cpu, base: BASE, at: new Date().toISOString() };
// 1) Kaltstart ohne Service Worker (erste Seite, leerer Cache)
{ const ctx = await ctxOf(); const p = await ctx.newPage(); await mask(ctx, p); await throttle(p); out.cold = await load(p, "#/heute", false); await ctx.close(); }
// 2) Kaltstart mit Service Worker (Installation lädt Shell), danach Warmstart (zweiter Besuch)
{ const ctx = await ctxOf(); const p = await ctx.newPage(); await mask(ctx, p); await throttle(p); out.coldSw = await load(p, "#/heute", true); await p.waitForTimeout(2500); await p.close();
  const p2 = await ctx.newPage(); await mask(ctx, p2); await throttle(p2); out.warm = await load(p2, "#/heute", true);
  await p2.waitForTimeout(Number(arg("wait", "0"))); out.bgDone = await p2.evaluate(() => !!document.documentElement.dataset.bg);
  // Tabwechsel und Ansichten im warmen Zustand
  const tabs = {}; const go = async (name, hash, sel) => { tabs[name] = await timeAction(p2, "() => { location.hash = " + JSON.stringify(hash) + "; }"); };
  await go("tipps", "#/tipps"); await go("experte_tipps", "#/experte/tipps"); await go("experte_tag", "#/experte/tag"); await go("experte_spiele", "#/experte/spiele"); await go("experte_value", "#/experte/value"); await go("experte_schein", "#/experte/schein"); await go("experte_zeugnis", "#/experte/zeugnis");
  await go("analyse_spiel", "#/analyse/spiel"); await go("analyse_fussball", "#/analyse/fussball"); await go("analyse_nfl", "#/analyse/nfl"); await go("quoten", "#/quoten/rechner"); await go("mehr", "#/mehr"); await go("heute", "#/heute");
  out.tabs = tabs;
  // Interaktionen: Band-Tab, Sortierung, Filter
  out.act = {}; await p2.evaluate(() => { location.hash = "#/experte/tipps"; }); await p2.waitForTimeout(600);
  out.act.band_mid = await timeAction(p2, "() => document.querySelector('[data-act=xband][data-v=mid]').click()"); out.act.sp_fb = await timeAction(p2, "() => document.querySelector('[data-act=xsp][data-v=fb]').click()");
  await ctx.close(); }
// Speicher/Dateien
out.files = Object.fromEntries(["index.html", "css/app.css", "js/app.js", "js/model.js", "js/live.js", "js/store.js", "js/calc.js", "js/tools.js", "js/auto.js", "js/nflcmp.js", "js/fbcmp.js", "js/extra.js", "js/plus.js", "js/expert.js", "js/expertui.js", ...fs.readdirSync(path.join(root, "data")).filter((f) => f.endsWith(".json")).map((f) => "data/" + f)].filter((f) => fs.existsSync(path.join(root, f))).map((f) => { const raw = fs.readFileSync(path.join(root, f)); return [f, { raw: raw.length, gz: zlib.gzipSync(raw, { level: 6 }).length }]; }));
const sum = (r) => ({ ready: r.ready, fcp: r.nav.fcp, dcl: r.nav.dcl, files: r.nav.res.length, wireKB: Math.round(r.nav.res.reduce((a, x) => a + x.enc, 0) / 1024), decKB: Math.round(r.nav.res.reduce((a, x) => a + x.dec, 0) / 1024) });
console.log(JSON.stringify({ label, cpu, bgDone: out.bgDone, cold: sum(out.cold), coldSw: sum(out.coldSw), warm: sum(out.warm), tabs: out.tabs, act: out.act }, null, 1));
if (outFile) fs.writeFileSync(outFile, JSON.stringify(out, null, 1));
await browser.close(); srv.close();
