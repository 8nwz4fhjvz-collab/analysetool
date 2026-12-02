#!/usr/bin/env python3
"""Vergleicht den neuen Stand mit dem vorigen Lauf: neue Ergebnisse, geaenderte Team-Ratings, geaenderte NFL-Linien/Quoten. Schreibt work/diff.json."""
import json, os, collections, datetime
ROOT = os.path.dirname(os.path.abspath(__file__)); W = ROOT + '/work'; D = ROOT + '/data'
prev = set(json.load(open(D + '/results_index_prev.json'))); new = set(json.load(open(W + '/results_index_new.json')))
added = sorted(new - prev)
LGN = {k: v['name'] for k, v in json.load(open(W + '/fits.json'))['leagues'].items()}
by = collections.Counter(); ex = []
for x in added:
    p = x.split('|'); key = (LGN.get(p[1]) if p[0] == 'fd' else {'ol': 'OpenLigaDB ' + p[1], 'cup': p[1], 'nfl': 'NFL'}.get(p[0], p[0])) or p[1]
    by[key] += 1
    if p[0] == 'fd': ex.append(f'{p[2]} {p[4].replace("-", ":")} {p[3]}')
    elif p[0] == 'nfl': ex.append(f'{p[4]} @ {p[3]}: {p[5].replace("-", ":")} (NFL)')
    else: ex.append(f'{p[2]} {p[4].replace("-", ":")} {p[3]} ({p[1]})')
pf = json.load(open(D + '/prev_fits.json'))['leagues']; nf = json.load(open(W + '/fits.json'))['leagues']
chg = 0; big = []
for k in nf:
    po = {t['n']: t for t in pf.get(k, {}).get('teams', [])}
    for t in nf[k]['teams']:
        o = po.get(t['n'])
        if o and (abs(o['a'] - t['a']) > 0.0005 or abs(o['d'] - t['d']) > 0.0005):
            chg += 1; big.append((abs(o['a'] - t['a']) + abs(o['d'] - t['d']), k, t['n'], o['a'], t['a'], o['d'], t['d']))
big.sort(reverse=True)
po = {(x[0], x[1], x[2]): x for x in json.load(open(D + '/prev_nfl_fix.json'))}; pn = json.load(open(W + '/nfl_fix.json'))
line_chg = []
for x in pn:
    o = po.get((x[0], x[1], x[2]))
    if o and (o[3] != x[3] or o[4] != x[4]):
        parts = ([f'Spread {o[3]}→{x[3]}'.replace('.', ',')] if o[3] != x[3] else []) + ([f'Total {o[4]}→{x[4]}'.replace('.', ',')] if o[4] != x[4] else [])
        line_chg.append(f'{x[1]} @ {x[2]}: ' + ', '.join(parts))
pfx = {tuple(x[:4]): x[4] for x in json.load(open(D + '/prev_fixtures.json'))}; nfx = {tuple(x[:4]): x[4] for x in json.load(open(W + '/fixtures.json'))}
odds_chg = sum(1 for k in nfx if k in pfx and pfx[k] != nfx[k]); new_games = len(set(nfx) - set(pfx)); gone = len(set(pfx) - set(nfx))
json.dump(dict(new_results=len(added), by=dict(by), examples=ex, teams_changed=chg, top_changes=big[:6], nfl_line_changes=line_chg, odds_changed=odds_chg, fixtures_new=new_games, fixtures_gone=gone), open(W + '/diff.json', 'w'), ensure_ascii=False, indent=1)
print('neue Ergebnisse', len(added), dict(by), '| Teams mit geaenderten Ratings', chg, '| NFL-Linien geaendert', len(line_chg), '| Quoten geaendert', odds_chg, '| Spiele neu/entfallen', new_games, gone)
