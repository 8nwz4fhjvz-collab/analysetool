#!/usr/bin/env python3
"""Abgeschlossene Liga-Spiele laut ESPN, die in den football-data-CSVs (hinken ca. 1 Tag hinterher) noch fehlen.
Schreibt work/espn_results.json: {Liga: [[YYYY-MM-DD, Heim, Gast, HT, AT]]} mit football-data-Namen (ueber data/mapping_final.json)."""
import json, glob, csv, os, datetime, collections
from zoneinfo import ZoneInfo
BER = ZoneInfo('Europe/Berlin'); ROOT = os.path.dirname(os.path.abspath(__file__)); RAW = ROOT + '/data/raw'
fin = json.load(open(ROOT + '/data/mapping_final.json'))
LEAGUE_OF = {'eng.1': 'E0', 'eng.2': 'E1', 'eng.3': 'E2', 'eng.4': 'E3', 'sco.1': 'SC0', 'esp.1': 'SP1', 'esp.2': 'SP2', 'ita.1': 'I1', 'ita.2': 'I2', 'fra.1': 'F1', 'fra.2': 'F2', 'ned.1': 'N1', 'bel.1': 'B1', 'por.1': 'P1', 'tur.1': 'T1', 'gre.1': 'G1'}
out = collections.defaultdict(list); unm = collections.Counter(); seen = set()
for slug, lg in LEAGUE_OF.items():
    fd = set()
    for s in ('2526', '2627'):
        for r in csv.DictReader(open(f'{RAW}/fd_{lg}_{s}.csv', encoding='utf-8-sig', errors='replace')):
            if r.get('FTHG') not in (None, ''): fd.add((r['HomeTeam'], r['AwayTeam'], r['Date'][-2:] if False else ''))
    fdp = {(h, a) for h, a, _ in fd}
    for f in sorted(glob.glob(f'{RAW}/esp/{slug}_2*.json')):
        d = json.load(open(f))
        for e in d.get('events', []):
            if not e['status']['type']['completed']: continue
            t = datetime.datetime.fromisoformat(e['date'].replace('Z', '+00:00')).astimezone(BER)
            if t < datetime.datetime(2026, 7, 1, tzinfo=BER): continue   # nur Saison 2026/27
            c = e['competitions'][0]['competitors']; H = [x for x in c if x['homeAway'] == 'home'][0]; A = [x for x in c if x['homeAway'] == 'away'][0]
            h = fin.get(f"{slug}|{H['team']['displayName']}"); a = fin.get(f"{slug}|{A['team']['displayName']}")
            if not h or not a or h[0] != lg or a[0] != lg: unm[(slug, H['team']['displayName'], A['team']['displayName'])] += 1; continue
            if (h[1], a[1]) in fdp or (lg, h[1], a[1]) in seen: continue
            try: hg, ag = int(H['score']), int(A['score'])
            except Exception: continue
            seen.add((lg, h[1], a[1])); out[lg].append([t.strftime('%Y-%m-%d'), h[1], a[1], hg, ag])
json.dump(out, open(ROOT + '/work/espn_results.json', 'w'), ensure_ascii=False)
print('ESPN-Ergebnisse, die in football-data fehlen:', sum(len(v) for v in out.values()), {k: len(v) for k, v in out.items()}, 'nicht zuordenbar:', len(unm))
