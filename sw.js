// Service Worker: App-Shell offline (Cache-First mit Versionsschlüssel), Daten (data/*.json) Network-First mit Cache-Fallback.
// Fremde Hosts (ESPN, OpenLigaDB, nflverse, Open-Meteo) werden nicht angefasst: die App behandelt Fehler selbst.
const VERSION = "v1.9.0";
const SHELL = `analysetool-shell-${VERSION}`, DATA = `analysetool-data-${VERSION}`;
const FILES = ["./", "index.html", "css/app.css", "js/app.js", "js/model.js", "js/live.js", "js/store.js", "js/calc.js", "js/tools.js", "js/auto.js", "js/nflcmp.js", "js/fbcmp.js", "js/extra.js", "js/plus.js", "js/expert.js", "js/expertui.js", "js/tune.js", "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png", "icons/icon-maskable-512.png", "icons/apple-touch-icon.png", "icons/favicon-32.png"];
self.addEventListener("install", (e) => { e.waitUntil(caches.open(SHELL).then((c) => c.addAll(FILES)).then(() => caches.open(DATA)).then((c) => c.add("data/snapshot.json")).then(() => self.skipWaiting())); });
self.addEventListener("activate", (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith("analysetool-") && k !== SHELL && k !== DATA).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", (e) => {
  const r = e.request; if (r.method !== "GET") return; const u = new URL(r.url); if (u.origin !== self.location.origin) return;
  if (/\/data\/[\w.-]+\.json$/.test(u.pathname)) { // Daten immer zuerst aus dem Netz (frisch), bei Offline der letzte Stand
    const key = "data/" + u.pathname.split("/data/")[1];
    e.respondWith(fetch(r, { cache: "no-cache" }).then((res) => { if (res.ok) { const cp = res.clone(); caches.open(DATA).then((c) => c.put(key, cp)); } return res; }).catch(() => caches.match(key).then((m) => m || new Response("{}", { status: 503 }))));
    return;
  }
  if (r.mode === "navigate") { e.respondWith(caches.match("index.html").then((m) => m || fetch(r))); return; }
  e.respondWith(caches.match(r, { ignoreSearch: true }).then((m) => m || fetch(r).then((res) => { if (res.ok) { const cp = res.clone(); caches.open(SHELL).then((c) => c.put(r, cp)); } return res; })));
});
