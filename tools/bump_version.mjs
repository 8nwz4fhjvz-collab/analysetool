// Erhöht die App-Version in sw.js (Cache-Schlüssel) und js/app.js. Nötig, wenn sich App-Dateien (nicht nur data/snapshot.json) ändern,
// weil die App-Shell cache-first ausgeliefert wird. Aufruf: node tools/bump_version.mjs 1.0.1
import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."); const v = process.argv[2]; if (!/^\d+\.\d+\.\d+$/.test(v || "")) { console.error("Aufruf: node tools/bump_version.mjs 1.2.3"); process.exit(1); }
for (const [f, re, rep] of [["sw.js", /const VERSION = "[^"]+"/, `const VERSION = "v${v}"`], ["js/app.js", /const APP_VERSION = "[^"]+"/, `const APP_VERSION = "${v}"`]]) { const p = path.join(root, f); const s = fs.readFileSync(p, "utf8"); if (!re.test(s)) throw new Error("Muster nicht gefunden in " + f); fs.writeFileSync(p, s.replace(re, rep)); }
console.log("Version", v, "gesetzt (sw.js, js/app.js)");
