import type { Match } from './lib.ts';
import { fitDC } from './lib.ts';
import fs from 'fs';
const TI = (process.env.TODAY_ISO || new Date().toISOString().slice(0, 10)).split('-').map(Number); const TODAY = Date.UTC(TI[0], TI[1] - 1, TI[2]) / 864e5;
function fd(file: string): Match[] { const L = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/); const hd = L[0].split(','); const c = (n: string) => hd.indexOf(n); const out: Match[] = [];
  for (const l of L.slice(1)) { const t = l.split(','); if (t.length < 20 || t[c('FTHG')] === '' || t[c('FTHG')] === undefined) continue; const [d, m, y] = t[c('Date')].split('/').map(Number); out.push({ day: Date.UTC(y < 100 ? 2000 + y : y, m - 1, d) / 864e5, h: t[c('HomeTeam')], a: t[c('AwayTeam')], hg: +t[c('FTHG')], ag: +t[c('FTAG')], odds: [] }); } return out; }
function ol(file: string): Match[] { const d = JSON.parse(fs.readFileSync(file, 'utf8')); const out: Match[] = [];
  for (const m of d) { if (!m.matchIsFinished) continue; const r = m.matchResults.find((x: any) => x.resultTypeID === 2); if (!r) continue; const dt = new Date(m.matchDateTime.slice(0, 10)); out.push({ day: dt.getTime() / 864e5, h: m.team1.teamName.trim(), a: m.team2.teamName.trim(), hg: r.pointsTeam1, ag: r.pointsTeam2, odds: [] }); } return out; }
const LG: Record<string, { name: string; src: string }> = {
  BL1: { name: 'Bundesliga', src: 'OpenLigaDB bl1' }, BL2: { name: '2. Bundesliga', src: 'OpenLigaDB bl2' }, BL3: { name: '3. Liga', src: 'OpenLigaDB bl3' },
  E0: { name: 'Premier League', src: 'football-data E0' }, E1: { name: 'Championship', src: '' }, E2: { name: 'League One', src: '' }, E3: { name: 'League Two', src: '' },
  SC0: { name: 'Scottish Premiership', src: '' }, SP1: { name: 'La Liga', src: '' }, SP2: { name: 'La Liga 2', src: '' }, I1: { name: 'Serie A', src: '' }, I2: { name: 'Serie B', src: '' },
  F1: { name: 'Ligue 1', src: '' }, F2: { name: 'Ligue 2', src: '' }, N1: { name: 'Eredivisie', src: '' }, B1: { name: 'Pro League (BE)', src: '' }, P1: { name: 'Primeira Liga', src: '' }, T1: { name: 'Süper Lig', src: '' }, G1: { name: 'Super League (GR)', src: '' } };
const out: any = { leagues: {}, matches: {} }; let extraN = 0;
for (const k of Object.keys(LG)) {
  let ms: Match[] = []; let cur: Match[] = [];
  if (k.startsWith('BL')) { const l = k.toLowerCase(); ms = [...ol(`${l.replace('bl', 'bl')}_2025.json`.replace('bl1', 'bl1')), ...ol(`${l}_2026.json`)]; cur = ol(`${l}_2026.json`); }
  else { ms = [...fd(`fd_${k}_2526.csv`), ...fd(`fd_${k}_2627.csv`)]; cur = fd(`fd_${k}_2627.csv`); }
  if (!k.startsWith('BL') && fs.existsSync('../../work/espn_results.json')) { const ex = JSON.parse(fs.readFileSync('../../work/espn_results.json', 'utf8'))[k] || []; for (const r of ex) { const m: Match = { day: Date.parse(r[0] + 'T00:00:00Z') / 864e5, h: r[1], a: r[2], hg: r[3], ag: r[4], odds: [] }; ms.push(m); cur.push(m); } extraN += ex.length; }
  ms.sort((a, b) => a.day - b.day);
  const curTeams = new Set<string>(); cur.forEach((m) => { curTeams.add(m.h); curTeams.add(m.a); });
  const f = fitDC(ms, 270, 5, TODAY, 300);
  const cnt: Record<string, number> = {}; ms.forEach((m) => { cnt[m.h] = (cnt[m.h] || 0) + 1; cnt[m.a] = (cnt[m.a] || 0) + 1; });
  const teams = f.teams.filter((t) => curTeams.has(t)).map((t) => ({ n: t, a: +f.att[f.idx[t]].toFixed(3), d: +f.def[f.idx[t]].toFixed(3), g: cnt[t] }));
  // renormalise att/def over current teams so mean=1
  const ma = teams.reduce((s, t) => s + t.a, 0) / teams.length, md = teams.reduce((s, t) => s + t.d, 0) / teams.length;
  teams.forEach((t) => { t.a = +(t.a / ma).toFixed(3); t.d = +(t.d / md).toFixed(3); });
  const lastDay = Math.max(...ms.map((m) => m.day)); const first = Math.min(...ms.map((m) => m.day));
  const avg = ms.reduce((s, m) => s + m.hg + m.ag, 0) / ms.length;
  out.leagues[k] = { name: LG[k].name, base: +(f.base * ma * md).toFixed(3), hf: +f.hf.toFixed(3), rho: f.rho, n: ms.length, avg: +avg.toFixed(2), last: new Date(lastDay * 864e5).toISOString().slice(0, 10), first: new Date(first * 864e5).toISOString().slice(0, 10), teams };
  out.matches[k] = ms;
  console.log(k, LG[k].name, 'n', ms.length, 'cur teams', teams.length, 'base', out.leagues[k].base, 'hf', out.leagues[k].hf, 'rho', f.rho, 'avg', avg.toFixed(2), 'last', out.leagues[k].last);
}
out.extra_from_espn = extraN; fs.writeFileSync('../../work/fits.json', JSON.stringify(out));
console.log('zusaetzliche ESPN-Ergebnisse im Fit:', extraN);
