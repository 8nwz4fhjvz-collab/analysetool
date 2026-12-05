// Zusatzfunktionen 1.7.0 (rein, ohne DOM): Linienbewegungen (aus dem Prognose-Log der Pipeline), Teamsuche, Favoriten, Schein als Text.
import * as M from "./model.js";
import { bookView } from "./expert.js";

/** Schwellen für „stark bewegt“: Fußball 1X2-Wahrscheinlichkeit (ohne Marge) ≥ 5 pp; NFL Spread ≥ 1,5 Punkte oder über 3/7, Total ≥ 2 Punkte. */
export const MOVE = { fbPp: 0.05, nflSpread: 1.5, nflTotal: 2, keys: [3, 7] };
const ok = (x) => typeof x === "number" && isFinite(x);
const crosses = (a, b, k) => (Math.abs(a) < k && Math.abs(b) > k) || (Math.abs(a) > k && Math.abs(b) < k);
/** Bewegungen je Spiel: Erstwert aus dem Log (odds0 bzw. m0/t0) gegen den aktuellen Stand im Modell (g.odds bzw. g.mk/g.tot). rows: [{g}] */
export function lineMoves(preds, rows, names = {}) {
  const byKey = new Map(); for (const p of preds || []) if (p && p.key) byKey.set(p.key, p); const out = [];
  for (const r of rows || []) { const g = r.g; const key = r.key; const p = byKey.get(key); if (!p) continue;
    if (g.sp === "fb" && Array.isArray(p.odds0) && p.odds0.length === 3 && Array.isArray(g.odds) && g.odds.length === 3 && p.odds0.every((x) => x > 1) && g.odds.every((x) => x > 1)) {
      const a = M.devigProp(p.odds0), b = M.devigProp(g.odds); let bi = 0; for (let i = 1; i < 3; i++) if (Math.abs(b[i] - a[i]) > Math.abs(b[bi] - a[bi])) bi = i; const d = b[bi] - a[bi];
      if (Math.abs(d) >= MOVE.fbPp) out.push({ key, g, sp: "fb", size: Math.abs(d) / MOVE.fbPp, txt: `${["Heimsieg", "Remis", "Auswärtssieg"][bi]} ${M.D(a[bi] * 100, 0)} % → ${M.D(b[bi] * 100, 0)} % (Quote ${M.D(p.odds0[bi], 2)} → ${M.D(g.odds[bi], 2)})`, up: d > 0 });
    }
    if (g.sp === "nfl") { const parts = []; let size = 0;
      if (ok(p.m0) && ok(g.mk) && (Math.abs(g.mk - p.m0) >= MOVE.nflSpread || MOVE.keys.some((k) => crosses(p.m0, g.mk, k)))) { parts.push(`Spread ${names[g.h] || g.h} ${M.SG(p.m0, 1)} → ${M.SG(g.mk, 1)}${MOVE.keys.some((k) => crosses(p.m0, g.mk, k)) ? " (über eine Schlüsselzahl)" : ""}`); size = Math.max(size, Math.abs(g.mk - p.m0) / MOVE.nflSpread, 1); }
      if (ok(p.t0) && ok(g.tot) && Math.abs(g.tot - p.t0) >= MOVE.nflTotal) { parts.push(`Total ${M.D(p.t0, 1)} → ${M.D(g.tot, 1)}`); size = Math.max(size, Math.abs(g.tot - p.t0) / MOVE.nflTotal); }
      if (parts.length) out.push({ key, g, sp: "nfl", size, txt: parts.join(" · ") }); }
  }
  return out.sort((a, b) => b.size - a.size);
}
const norm = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ß/g, "ss").replace(/[^a-z0-9]+/g, " ").trim();
/** Teamsuche über Fußball (FB_TM: key → {n, lg}) und NFL (Kürzel → Name). Treffer am Wortanfang zuerst. */
export function searchTeams(q, fbTm, nflNames, lgName = (x) => x, max = 12) {
  const nq = norm(q); if (nq.length < 2) return []; const out = [];
  for (const [k, t] of Object.entries(fbTm || {})) { if (/Sonstiger/.test(t.n)) continue; const n = norm(t.n); const i = n.indexOf(nq); if (i >= 0) out.push({ fav: "fb:" + k, sp: "fb", key: k, name: t.n, sub: lgName(t.lg), s: (i === 0 ? 0 : n[i - 1] === " " ? 1 : 2) }); }
  for (const [k, n0] of Object.entries(nflNames || {})) { const n = norm(n0 + " " + k); const i = n.indexOf(nq); if (i >= 0) out.push({ fav: "nfl:" + k, sp: "nfl", key: k, name: n0, sub: "NFL", s: (i === 0 ? 0 : n[i - 1] === " " ? 1 : 2) }); }
  return out.sort((a, b) => a.s - b.s || a.name.localeCompare(b.name, "de")).slice(0, max);
}
/** Nächste Spiele eines Teams (fav = "fb:LG|Name" oder "nfl:KÜRZEL") ab Tag today. */
export function gamesOf(fav, games, today, dayOf = (g) => g.ts.slice(0, 10)) {
  const [sp, ...rest] = String(fav).split(":"); const key = rest.join(":");
  return (games || []).filter((g) => g.sp === sp && (g.h === key || g.a === key) && dayOf(g) >= today).sort((a, b) => (a.ts < b.ts ? -1 : 1));
}
export const toggleFav = (list, fav) => (list.includes(fav) ? list.filter((x) => x !== fav) : [...list, fav]);
/** Schein als teilbarer Klartext (ohne persönliche Daten). legs: [{label, p, fair, odds, g:{ts}}], title(g), ev: slipEval-Ergebnis */
export function slipText(legs, ev, title, fmtTs) {
  const L = ["Mein Schein (Analysetool)"]; legs.forEach((l, i) => L.push(`${i + 1}. ${title(l.g)} (${fmtTs(l.g.ts)} MEZ): ${l.label} – Chance ${M.D(l.p * 100, 0)} %, fair ${M.D(l.fair, 2)}${l.odds ? ", eigene Quote " + M.D(l.odds, 2) : ""}${l.bk !== undefined ? ", " + bookView(l.bk).text.replace("Buchmacher ", "Buchmacher-Quote ") : ""}`));
  if (ev) L.push(`Trefferchance gesamt ${M.D(ev.P * 100, ev.P < 0.1 ? 1 : 0)} %, faire Gesamtquote ${M.D(ev.fair, 2)}${ev.odds ? ", angeboten " + M.D(ev.odds, 2) : ""}.`);
  L.push("Wahrscheinlichkeiten, keine Gewinngarantie. Glücksspiel kann süchtig machen – Hilfe: check-dein-spiel.de, Tel. 0800 1 37 27 00.");
  return L.join("\n");
}
