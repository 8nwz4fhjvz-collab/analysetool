// Elo fortschreiben: liest work/nfl_rows.txt, schreibt work/nfl_elo.json (Rating je Team nach allen Ergebnissen)
import type { Match } from './lib.ts';
import { runElo } from './lib.ts';
import fs from 'fs';
const W = process.argv[2] || 'work';
const S = fs.readFileSync(W + '/nfl_rows_all.txt', 'utf8').split(';'); const b = Date.UTC(2025, 8, 1) / 864e5;
const ms: Match[] = S.map((r) => { const p = r.split(','); return { day: b + +p[0], h: p[1], a: p[2], hg: +p[3], ag: +p[4], odds: [+p[5]] }; });
const start: Record<string, number> = JSON.parse(fs.readFileSync('nfl_start.json', 'utf8'));
const { rating } = runElo(ms, { k: 20, hfa: 1.9, epp: 25, regress: 1 / 3, sd: 13.5, mov: true }, start);
fs.writeFileSync(W + '/nfl_elo.json', JSON.stringify(Object.fromEntries(Object.entries(rating).map(([k, v]) => [k, Math.round(v)]))));
console.log('Elo fuer', Object.keys(rating).length, 'Teams');
