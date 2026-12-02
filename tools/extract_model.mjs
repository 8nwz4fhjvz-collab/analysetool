// Erzeugt js/model.js aus dem Rechenkern der Canvas-Page (gleiche Formeln, nur ohne UI/Typen).
// Aufruf: node tools/extract_model.mjs [pfad/zu/canvas-quelle.tsx]
import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url"; import { transformSync } from "esbuild";
const here = path.dirname(fileURLToPath(import.meta.url)); const root = path.resolve(here, "..");
const inp = process.argv[2] || "/workspace/analysetool-update/canvas/current.tsx";
const L = fs.readFileSync(inp, "utf8").split("\n");
const find = (re, from = 0) => { for (let i = from; i < L.length; i++) if (re.test(L[i])) return i; throw new Error("Marker fehlt: " + re); };
const slice = (a, b) => L.slice(a, b).join("\n");
// 1) reine Hilfsfunktionen und Mathematik-Kern
const h0 = find(/^const D = /), h1 = find(/^function ls\(/);
const m0 = find(/Mathematik-Kern/), m1 = find(/Eingebettete Daten \(Stand/);
const fa0 = find(/^type Fac = /), fa1 = find(/^\/\* =+ Eigene Visuals/);
const pure = slice(h0, h1) + "\n" + slice(m0, m1) + "\n" + slice(fa0, fa1);
// 2) datenabhängiger Teil
const t0 = find(/^const FB_LGM/), t1 = find(/^type Lam/);
const teamPart = slice(t0, t1);
const f0 = t1, f1 = find(/^function dayOf/);
const lamPart = slice(f0, f1);
const d0 = f1, d1 = find(/^function todayIso/);
const datePart = slice(d0, d1);
const g0 = find(/^const GAMES: Game\[\]/), g1 = find(/^\}\)\(\);/, g0);
const gamesPart = slice(g0, g1 + 1);
const n0 = find(/^const NFL_PRESETS/);
const nflPart = L[n0];
const c0 = find(/^const COMP_PRI/), c1 = find(/^\/\* =+ Einflussfaktoren/, c0);
let topPart = slice(c0, c1);
// Einhängepunkte für Einflussfaktoren und Lernschleife (siehe js/calc.js): ohne Hooks identisch zur Canvas-Page
const rep = (a, b) => { if (!topPart.includes(a)) throw new Error("Patch-Anker fehlt: " + a); topPart = topPart.replace(a, b); };
rep('const lam = fbLam(g.h, g.a, "auto");', 'const lam = fbLam(g.h, g.a, "auto"); if (HK.fb) { const f = HK.fb(g); if (f) { lam.lh *= f[0]; lam.la *= f[1]; } }');
rep("const m = (ph.elo - pa.elo) / epp", "let m = (ph.elo - pa.elo) / epp"); rep("const t = avgT + (fOn", "let t = avgT + (fOn");
rep("const pm = marginPmf(m, sdM, key); let pw = 0, pl = 0;", "if (HK.nfl) { const f = HK.nfl(g, m, t); if (f) { m += f[0]; t += f[1]; } } const pm = marginPmf(m, sdM, key); let pw = 0, pl = 0;");
rep("  return rows;\n}", "  return HK.post ? HK.post(rows, { fbNm, NFL_NAMES }) : rows;\n}");
const names = ["D","P","SG","num","clamp","odd","decOfAm","amOfDec","pAm","isoOf","deDate","lineList","rng","gauss","erf","Phi","poisArr","grid","outcome","overP","bttsP","totDist","ahProb","devigProp","devigPower","devigShin","implied","KEY","marginPmf","totPmf","cover","overT","wilson","toDay","parseResults","fitDC","lambdasOf","runElo","ensWeights","evalBT","backtest","scoreOf","footEloRun","eloProbs","boot","mcFoot","FF","NFF"];
const src = `${pure}
export { ${names.join(", ")} };
type Data = any;
export function createModel(data: Data, nowIso?: string, hooks?: any) {
  const HK: any = hooks || {};
  const { FB_CMP, FB_LGS, FB_T, FB_FIX, NFL_FIX, NFL_NAMES, NFL_WX, NFL_INJ, NFL_PRE, COMP_NAME, CUP_COMPS } = data as Record<string, any>;
  type FbLg = any; type FbTeam = any; type Game = any;
${teamPart}
${lamPart}
${datePart}
${gamesPart}
${nflPart}
${topPart}
  return { FB_LGM, FB_TM, fbTeam, fbNm, compName, fbLam, dayOf, fmtTs, GAMES, NFL_PRESETS, wxT, compPri, topRows, CUP_COMPS, NFL_NAMES };
}
`;
const js = transformSync(src, { loader: "ts", target: "es2020" }).code;
const out = "// GENERIERT von tools/extract_model.mjs aus der Canvas-Quelle (" + path.basename(inp) + "). Nicht von Hand ändern.\n" + js;
fs.writeFileSync(path.join(root, "js/model.js"), out);
console.log("js/model.js", (out.length / 1024).toFixed(0), "KB");
