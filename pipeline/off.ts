import fs from 'fs';
const fits = JSON.parse(fs.readFileSync('../../work/fits.json', 'utf8')); const fin = JSON.parse(fs.readFileSync('../mapping_final.json', 'utf8'));
type R = { lg: string; att: number; def: number } ;
const rate: Record<string, R> = {}; // key lg|name
for (const k of Object.keys(fits.leagues)) for (const t of fits.leagues[k].teams) rate[k + '|' + t.n] = { lg: k, att: t.a, def: t.d };
const GRP = (slug: string): string => slug.startsWith('uefa') ? 'OU' : slug.startsWith('eng') ? 'AE' : slug.startsWith('esp') ? 'AS' : slug.startsWith('ita') ? 'AI' : 'AF';
const rows: { c: 'u' | 'd' | 'k'; h: R; a: R; hg: number; ag: number; hn: string; an: string }[] = [];
// UEFA
import { readdirSync } from 'fs';
let miss = 0;
for (const f of readdirSync('esp').filter((x) => /^(uefa|eng\.fa|eng\.league_cup|esp\.copa|ita\.coppa|fra\.coupe)/.test(x))) {
  const slug = f.replace(/_\d+\.json$/, ''); const d = JSON.parse(fs.readFileSync('esp/' + f, 'utf8'));
  for (const e of d.events || []) { if (!e.status.type.completed) continue; const c = e.competitions[0].competitors; const H = c.find((x: any) => x.homeAway === 'home'), A = c.find((x: any) => x.homeAway === 'away');
    const mh = fin[slug + '|' + H.team.displayName], ma = fin[slug + '|' + A.team.displayName];
    const rh = (mh && rate[mh[0] + '|' + mh[1]]) || { lg: GRP(slug), att: 1, def: 1, un: 1 } as any, ra = (ma && rate[ma[0] + '|' + ma[1]]) || { lg: GRP(slug), att: 1, def: 1, un: 1 } as any;
    if (rh.un && ra.un) { miss++; continue; }
    const mhn = mh ? mh[1] : H.team.displayName, man = ma ? ma[1] : A.team.displayName;
    if (rh.lg === ra.lg) continue; rows.push({ c: slug.startsWith('uefa') ? 'u' : 'k', h: rh, a: ra, hg: +H.score, ag: +A.score, hn: mhn, an: man }); }
}
console.log('UEFA cross-league rated matches', rows.length, 'skipped (unrated team)', miss);
// DFB
const DIV = (n: string): R => rate['BL1|' + n] || rate['BL2|' + n] || rate['BL3|' + n] || { lg: 'AM', att: 1, def: 1 };
for (const s of ['2025', '2026']) { const d = JSON.parse(fs.readFileSync(`dfb_${s}.json`, 'utf8')); for (const m of d) { if (!m.matchIsFinished) continue; const r = m.matchResults.find((x: any) => x.resultTypeID === 2); if (!r) continue;
  const h = DIV(m.team1.teamName.trim()), a = DIV(m.team2.teamName.trim()); if (h.lg === a.lg && h.lg !== 'AM') continue; if (h.lg === 'AM' && a.lg === 'AM') continue;
  rows.push({ c: 'd', h, a, hg: r.pointsTeam1, ag: r.pointsTeam2, hn: m.team1.teamName, an: m.team2.teamName }); } }
console.log('total rows', rows.length, 'dfb', rows.filter((r) => r.c === 'd').length);
const lgs = Array.from(new Set(rows.flatMap((r) => [r.h.lg, r.a.lg]))).filter((x) => x !== 'BL1'); const dl: Record<string, number> = { BL1: 0 }; lgs.forEach((l) => (dl[l] = 0));
const par = { lbU: Math.log(1.25), lhU: Math.log(1.2), lbD: Math.log(1.3), lhD: Math.log(1.2), lbK: Math.log(1.3), lhK: Math.log(1.2) } as Record<string, number>;
const PRIOR = 1 / (0.35 * 0.35);
const cnt: Record<string, number> = {}; rows.forEach((r) => { cnt[r.h.lg] = (cnt[r.h.lg] || 0) + 1; cnt[r.a.lg] = (cnt[r.a.lg] || 0) + 1; });
for (let it = 0; it < 400; it++) {
  const lam = rows.map((r) => { const b = Math.exp(par['lb' + r.c.toUpperCase()]), H = Math.exp(par['lh' + r.c.toUpperCase()]); const ex = Math.exp(dl[r.h.lg] - dl[r.a.lg]);
    return [b * H * r.h.att * r.a.def * ex, b * r.a.att * r.h.def / ex]; });
  for (const c of ['u', 'd', 'k']) { // base
    let g = 0, h = 0; rows.forEach((r, i) => { if (r.c !== c) return; g += r.hg - lam[i][0] + r.ag - lam[i][1]; h += lam[i][0] + lam[i][1]; }); par['lb' + c.toUpperCase()] += g / h * 0.8;
    lam.forEach((l, i) => { }); }
  for (const c of ['u', 'd', 'k']) { let g = 0, h = 0; rows.forEach((r, i) => { if (r.c !== c) return; g += r.hg - lam[i][0]; h += lam[i][0]; }); par['lh' + c.toUpperCase()] += g / h * 0.8; }
  for (const l of lgs) { let g = -PRIOR * dl[l], h = PRIOR; rows.forEach((r, i) => { let s = 0; if (r.h.lg === l) s += 1; if (r.a.lg === l) s -= 1; if (!s) return; g += s * (r.hg - lam[i][0]) - s * (r.ag - lam[i][1]); h += lam[i][0] + lam[i][1]; }); dl[l] += g / h * 0.8; }
}
// loglik/SE
const lam = rows.map((r) => { const b = Math.exp(par['lb' + r.c.toUpperCase()]), H = Math.exp(par['lh' + r.c.toUpperCase()]); const ex = Math.exp(dl[r.h.lg] - dl[r.a.lg]); return [b * H * r.h.att * r.a.def * ex, b * r.a.att * r.h.def / ex]; });
const se: Record<string, number> = {};
for (const l of lgs) { let h = PRIOR; rows.forEach((r, i) => { if (r.h.lg === l || r.a.lg === l) h += lam[i][0] + lam[i][1]; }); se[l] = 1 / Math.sqrt(h); }
const pp = (x: number) => +x.toFixed(3);
console.log('base/hf UEFA', pp(Math.exp(par.lbU)), pp(Math.exp(par.lhU)), 'DFB', pp(Math.exp(par.lbD)), pp(Math.exp(par.lhD)), 'KUP', pp(Math.exp(par.lbK)), pp(Math.exp(par.lhK)), rows.filter((r) => r.c === 'k').length);
for (const l of ['BL1', ...lgs]) console.log(l, 'delta', pp(dl[l]), 'se~', se[l] ? pp(se[l]) : '-', 'n', cnt[l] || 0);
// sanity: mean goals fitted vs actual, cup
const act = rows.reduce((s, r) => s + r.hg + r.ag, 0), fit = lam.reduce((s, l) => s + l[0] + l[1], 0); console.log('goals actual', act, 'fit', fit.toFixed(1));
fs.writeFileSync('../../work/off.json', JSON.stringify({ off: Object.fromEntries(['BL1', ...lgs].map((l) => [l, { d: pp(dl[l]), se: se[l] ? pp(se[l]) : 0, n: cnt[l] || 0 }])), u: { b: pp(Math.exp(par.lbU)), h: pp(Math.exp(par.lhU)), n: rows.filter((r) => r.c === 'u').length }, d: { b: pp(Math.exp(par.lbD)), h: pp(Math.exp(par.lhD)), n: rows.filter((r) => r.c === 'd').length }, k: { b: pp(Math.exp(par.lbK)), h: pp(Math.exp(par.lhK)), n: rows.filter((r) => r.c === 'k').length } }));
