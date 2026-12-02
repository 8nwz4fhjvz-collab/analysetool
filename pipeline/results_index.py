#!/usr/bin/env python3
"""Index aller abgeschlossenen Ergebnisse (fuer die Zaehlung 'neue Ergebnisse seit dem letzten Lauf').
Aufruf: results_index.py <raw-dir> <out.json> [espn_results.json]   Layout wie data/raw (alt: /workspace/analyse/v2)."""
import json, glob, csv, sys, os, datetime
from zoneinfo import ZoneInfo
BER = ZoneInfo('Europe/Berlin')
raw, out = sys.argv[1], sys.argv[2]; extra = sys.argv[3] if len(sys.argv) > 3 else None
ix = set()
for f in glob.glob(raw + '/fd_*_2627.csv') + glob.glob(raw + '/fd_*_2526.csv'):
    lg = os.path.basename(f).split('_')[1]
    if lg == 'D1': continue  # nur Beispieldaten im Tool, nicht im Fit
    for r in csv.DictReader(open(f, encoding='utf-8-sig', errors='replace')):
        if r.get('FTHG') not in (None, '') and r.get('HomeTeam'): ix.add(f"fd|{lg}|{r['HomeTeam']}|{r['AwayTeam']}|{r['FTHG']}-{r['FTAG']}")
if extra and os.path.exists(extra):
    for lg, rs in json.load(open(extra)).items():
        for d, h, a, hg, ag in rs: ix.add(f'fd|{lg}|{h}|{a}|{hg}-{ag}')
for f in glob.glob(raw + '/bl?_20*.json') + glob.glob(raw + '/dfb_20*.json'):
    for m in json.load(open(f)):
        if m['matchIsFinished']:
            r = [x for x in m['matchResults'] if x['resultTypeID'] == 2]
            if r: ix.add(f"ol|{os.path.basename(f)[:3]}|{m['team1']['teamName']}|{m['team2']['teamName']}|{r[0]['pointsTeam1']}-{r[0]['pointsTeam2']}")
CUP = ('uefa', 'eng.fa', 'eng.league_cup', 'esp.copa', 'ita.coppa', 'fra.coupe')
for f in glob.glob(raw + '/esp/*.json'):
    slug = os.path.basename(f).rsplit('_', 1)[0]
    if not slug.startswith(CUP): continue
    try: d = json.load(open(f))
    except Exception: continue
    for e in d.get('events', []):
        if e['status']['type']['completed']:
            c = e['competitions'][0]['competitors']; H = [x for x in c if x['homeAway'] == 'home'][0]; A = [x for x in c if x['homeAway'] == 'away'][0]
            ix.add(f"cup|{slug}|{H['team']['displayName']}|{A['team']['displayName']}|{H.get('score')}-{A.get('score')}")
for g in csv.DictReader(open(raw + '/games.csv', encoding='utf-8')):
    if int(g['season']) >= 2025 and g['home_score'] != '': ix.add(f"nfl|{g['season']}|{g['game_type']}|{g['home_team']}|{g['away_team']}|{g['home_score']}-{g['away_score']}")
json.dump(sorted(ix), open(out, 'w'), ensure_ascii=False)
print(len(ix), 'Ergebnisse indiziert')
