import test from "node:test"; import assert from "node:assert/strict"; import fs from "node:fs"; import path from "node:path";
import { root } from "./helpers.mjs"; import { openStore } from "../../js/store.js";
const png = (f) => { const b = fs.readFileSync(path.join(root, f)); assert.equal(b.slice(1, 4).toString(), "PNG"); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };

test("Store (Fallback ohne IndexedDB): Prognosen, Wetten, Einstellungen, Export/Import", async () => {
  const s = await openStore({ forceFallback: true }); assert.equal(s.backend, "memory");
  const id = await s.preds.put({ h: "A", a: "B", p: [0.5, 0.3, 0.2] }); assert.ok(id >= 1); await s.bets.put({ stake: 10, odds: 2, result: "open" }); await s.set("settings", { theme: "dark" });
  const ex = await s.exportAll(); assert.equal(ex.preds.length, 1); assert.equal(ex.settings.theme, "dark");
  await s.clearAll(); assert.equal((await s.preds.all()).length, 0); await s.importAll(ex); assert.equal((await s.preds.all()).length, 1); assert.equal((await s.bets.all()).length, 1);
  const p = (await s.preds.all())[0]; p.result = "1:0"; await s.preds.put(p); assert.equal((await s.preds.all())[0].result, "1:0"); await s.preds.del(p.id); assert.equal((await s.preds.all()).length, 0);
  await assert.rejects(() => s.importAll({ app: "x" }));
});
test("Manifest: Pflichtfelder, Icons existieren in den angegebenen Größen", () => {
  const m = JSON.parse(fs.readFileSync(path.join(root, "manifest.webmanifest"), "utf8"));
  assert.equal(m.display, "standalone"); assert.ok(m.name && m.short_name && m.start_url && m.scope && m.theme_color && m.background_color); assert.equal(m.lang, "de");
  for (const i of m.icons) { const [w, h] = png(i.src); assert.equal(`${w}x${h}`, i.sizes, i.src); }
  assert.ok(m.icons.some((i) => i.purpose === "maskable") && m.icons.some((i) => i.sizes === "192x192") && m.icons.some((i) => i.sizes === "512x512"));
  assert.deepEqual(png("icons/apple-touch-icon.png"), [180, 180]);
});
test("index.html: iOS-Metatags, Manifest, Touch-Icon, Safe-Area", () => {
  const h = fs.readFileSync(path.join(root, "index.html"), "utf8");
  for (const r of [/viewport-fit=cover/, /apple-mobile-web-app-capable" content="yes"/, /apple-mobile-web-app-status-bar-style/, /apple-mobile-web-app-title/, /rel="manifest"/, /rel="apple-touch-icon"/, /theme-color/, /color-scheme/, /lang="de"/]) assert.match(h, r);
  assert.match(fs.readFileSync(path.join(root, "css/app.css"), "utf8"), /env\(safe-area-inset-bottom\)/);
});
test("Service Worker: alle vorab gecachten Dateien existieren", () => {
  const sw = fs.readFileSync(path.join(root, "sw.js"), "utf8"); const files = JSON.parse(sw.match(/const FILES = (\[.*?\]);/s)[1]); assert.ok(files.length > 8);
  for (const f of files) if (f !== "./") assert.ok(fs.existsSync(path.join(root, f)), f); assert.ok(fs.existsSync(path.join(root, "data/snapshot.json"))); assert.match(sw, /skipWaiting/); assert.match(sw, /clients\.claim/);
});
