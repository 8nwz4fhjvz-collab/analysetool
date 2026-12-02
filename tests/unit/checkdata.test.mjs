import test from "node:test"; import assert from "node:assert/strict"; import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import { spawnSync } from "node:child_process";
const run = (mut) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), "cd-")); for (const f of fs.readdirSync("tests/fixtures/data")) fs.copyFileSync("tests/fixtures/data/" + f, path.join(d, f)); fs.copyFileSync("data/venues.json", path.join(d, "venues.json")); if (mut) mut(d); const r = spawnSync("node", ["tools/check_data.mjs"], { env: { ...process.env, DATA_DIR: d, CHECK_NOW: "2026-12-02T17:30:00Z" }, encoding: "utf8" }); fs.rmSync(d, { recursive: true }); return r; };
const edit = (d, f, fn) => { const j = JSON.parse(fs.readFileSync(path.join(d, f), "utf8")); fn(j); fs.writeFileSync(path.join(d, f), JSON.stringify(j)); };
test("Datenprüfung: eingefrorene Testdaten sind ok; Duplikate, schlechte Zeitformate und unplausible Ergebnisse brechen ab", () => {
  const ok = run(); assert.equal(ok.status, 0, ok.stdout + ok.stderr); assert.match(ok.stdout, /Daten ok/);
  const dupe = run((d) => edit(d, "snapshot.json", (s) => { s.FB_FIX.push(s.FB_FIX[0]); })); assert.equal(dupe.status, 1); assert.match(dupe.stdout, /doppelte Fußballspiele/);
  const ts = run((d) => edit(d, "snapshot.json", (s) => { s.FB_FIX[0][0] = "02.12.2026 21:00"; })); assert.equal(ts.status, 1); assert.match(ts.stdout, /Anstoßzeit/);
  const res = run((d) => edit(d, "results.json", (r) => { r.results.push({ ...r.results[0], hg: 99 }); })); assert.equal(res.status, 1); assert.match(res.stdout, /unplausibles Ergebnis/);
  const dr = run((d) => edit(d, "results.json", (r) => { r.results.push({ ...r.results[0] }); })); assert.equal(dr.status, 1); assert.match(dr.stdout, /doppelte Ergebnisse/);
});
