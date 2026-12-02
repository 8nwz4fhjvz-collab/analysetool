// Erzeugt data/snapshot.json aus dem Datenblock der Pipeline (/workspace/analysetool-update).
// Aufruf: node tools/build_snapshot.mjs [pfad/zu/datenblock-oder-canvas.tsx] [pipeline-verzeichnis]
// Der Block beginnt mit "/* === Eingebettete Daten" und endet mit der Zeile "const DFB_ALIVE ...".
import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url"; import { transformSync } from "esbuild";
const here = path.dirname(fileURLToPath(import.meta.url)); const root = path.resolve(here, "..");
const PIPE = process.argv[3] || process.env.PIPELINE_DIR || path.resolve(here, "../pipeline");
const inp = process.argv[2] || path.join(PIPE, "out/data_block.txt");
const text = fs.readFileSync(inp, "utf8").split("\n");
const a = text.findIndex((l) => l.startsWith("/* ") && l.includes("Eingebettete Daten"));
const b = text.findIndex((l, i) => i > a && l.startsWith("const DFB_ALIVE"));
if (a < 0 || b < 0) throw new Error("Datenblock nicht gefunden in " + inp);
const block = text.slice(a, b + 1).join("\n");
const names = [...block.matchAll(/^const ([A-Z_0-9]+)\b/gm)].map((m) => m[1]);
const js = transformSync(block, { loader: "ts" }).code;
const out = new Function(js + "\nreturn {" + names.join(",") + "};")();
let meta = {}; try { meta = JSON.parse(fs.readFileSync(path.join(PIPE, "out/meta.json"), "utf8")); } catch (e) { /* optional */ }
let espnMap = {}; try { espnMap = JSON.parse(fs.readFileSync(path.join(PIPE, "data/mapping_final.json"), "utf8")); } catch (e) { console.warn("mapping_final.json fehlt"); }
let blNames = {}; try { blNames = JSON.parse(fs.readFileSync(path.join(PIPE, "bl_names.json"), "utf8")); } catch (e) { /* optional */ }
const m = out.STAND_T.match(/^(\d\d)\.(\d\d)\.(\d{4}), (\d\d):(\d\d)/);
const generatedAt = m ? `${m[3]}-${m[2]}-${m[1]}T${m[4]}:${m[5]}:00+01:00` : new Date().toISOString();
const snap = { schema: 1, generatedAt, meta, ...out, espnMap, blNames, source: path.basename(inp) };
fs.mkdirSync(path.join(root, "data"), { recursive: true });
fs.writeFileSync(path.join(root, "data/snapshot.json"), JSON.stringify(snap));
console.log("snapshot.json:", Object.keys(snap).length, "Felder,", (JSON.stringify(snap).length / 1024).toFixed(0), "KB, Stand", out.STAND_T, "| Spiele FB", out.FB_FIX.length, "NFL", out.NFL_FIX.length);
