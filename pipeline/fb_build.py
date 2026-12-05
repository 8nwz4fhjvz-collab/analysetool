#!/usr/bin/env python3
"""Fussball-Spielplan (naechste 7 Tage ab heute 00:00 Berlin), Quoten, DFB-Pokal-Restfeld.
Quellen: OpenLigaDB (DFB, BL1-3), ESPN Scoreboard (Ligen/Europa/Pokale), football-data.co.uk fixtures.csv (Quoten).
Schreibt work/fixtures.json, work/dfb_alive.json, work/fb_report.json."""
import json, glob, csv, datetime, collections, os, sys
from zoneinfo import ZoneInfo
from odds_names import match_name, build_index, FD_DIV
BER = ZoneInfo('Europe/Berlin')
ROOT = os.path.dirname(os.path.abspath(__file__)); RAW = ROOT + '/data/raw'; W = ROOT + '/work'
NOW = datetime.datetime.now(BER); T0 = NOW.replace(hour=0, minute=0, second=0, microsecond=0); T1 = T0 + datetime.timedelta(days=7)
fits = json.load(open(W + '/fits.json')); fin = json.load(open(ROOT + '/data/mapping_final.json'))
rated = {(k, t['n']) for k, l in fits['leagues'].items() for t in l['teams']}
k2 = lambda lg, n: f'{lg}|{n}'
fix = []; unmapped = collections.Counter(); rep = collections.Counter()
def ol(f, comp):
    for m in json.load(open(f)):
        if m['matchIsFinished']: continue
        t = datetime.datetime.fromisoformat(m['matchDateTime']).replace(tzinfo=BER)
        if not (T0 <= t < T1): continue
        def key(n):
            n = n.strip()
            for lg in ('BL1', 'BL2', 'BL3'):
                if (lg, n) in rated: return k2(lg, n)
            return k2('AM', n)
        if comp == 'DFB': h, a = key(m['team1']['teamName']), key(m['team2']['teamName'])
        else:
            h, a = k2(comp, m['team1']['teamName'].strip()), k2(comp, m['team2']['teamName'].strip())
            for x in (h, a):
                if (comp, x.split('|')[1]) not in rated: unmapped[(comp, x)] += 1
        fix.append([t, comp, h, a, m['group']['groupName'] if comp == 'DFB' else '']); rep['OpenLigaDB ' + comp] += 1
ol(RAW + '/dfb_2026.json', 'DFB')
for c in ('bl1', 'bl2', 'bl3'): ol(f'{RAW}/{c}_2026.json', c.upper())
LEAGUE_OF = {'eng.1': 'E0', 'eng.2': 'E1', 'eng.3': 'E2', 'eng.4': 'E3', 'sco.1': 'SC0', 'esp.1': 'SP1', 'esp.2': 'SP2', 'ita.1': 'I1', 'ita.2': 'I2', 'fra.1': 'F1', 'fra.2': 'F2', 'ned.1': 'N1', 'bel.1': 'B1', 'por.1': 'P1', 'tur.1': 'T1', 'gre.1': 'G1'}
CUPS = {'eng.fa': 'FA', 'eng.league_cup': 'LC', 'esp.copa_del_rey': 'CDR', 'ita.coppa_italia': 'CI', 'fra.coupe_de_france': 'CF', 'uefa.champions': 'CL', 'uefa.europa': 'EL', 'uefa.europa.conf': 'ECL'}
grp = lambda s: 'OU' if s.startswith('uefa') else 'AE' if s.startswith('eng') else 'AS' if s.startswith('esp') else 'AI' if s.startswith('ita') else 'AF'
seen = set()
for slug, comp in list(LEAGUE_OF.items()) + list(CUPS.items()):
    for f in sorted(glob.glob(f'{RAW}/esp/{slug}_2*.json')):
        try: d = json.load(open(f))
        except Exception: continue
        for e in d.get('events', []):
            st = e['status']['type']
            if st['completed'] or st['state'] not in ('pre', 'in'): continue
            t = datetime.datetime.fromisoformat(e['date'].replace('Z', '+00:00')).astimezone(BER)
            if not (T0 <= t < T1): continue
            c = e['competitions'][0]['competitors']; H = [x for x in c if x['homeAway'] == 'home'][0]['team']['displayName']; A = [x for x in c if x['homeAway'] == 'away'][0]['team']['displayName']
            def key(n):
                v = fin.get(f'{slug}|{n}')
                if v: return k2(*v)
                if slug in LEAGUE_OF: unmapped[(slug, n)] += 1
                return k2(grp(slug), n)
            h, a = key(H), key(A)
            if (comp, h, a) in seen: continue
            seen.add((comp, h, a)); fix.append([t, comp, h, a, '']); rep['ESPN ' + comp] += 1
odds = {}
def fl(x):
    try: return float(x)
    except Exception: return None
for r in csv.DictReader(open(RAW + '/fx.csv', encoding='utf-8-sig')):
    o = [fl(r.get('AvgH')), fl(r.get('AvgD')), fl(r.get('AvgA'))]
    if None in o: o = [fl(r.get('B365H')), fl(r.get('B365D')), fl(r.get('B365A'))]
    if None in o: continue
    odds[(r['Div'], r['HomeTeam'], r['AwayTeam'])] = o
# D1/D2 -> BL1/BL2 (football-data nutzt andere Div-Kürzel und oft andere Klubnamen)
idx_bl = {lg: build_index(t['n'] for t in fits['leagues'][lg]['teams']) for lg in ('BL1', 'BL2') if lg in fits['leagues']}
for (div, h, a), o in list(odds.items()):
    lg = FD_DIV.get(div)
    if lg in idx_bl:
        mh, _ = match_name(idx_bl[lg], h)
        ma, _ = match_name(idx_bl[lg], a)
        if mh and ma:
            odds[(lg, mh, ma)] = o
out = []
for t, comp, h, a, extra in sorted(fix, key=lambda x: (x[0], x[1], x[2])):
    o = odds.get((comp, h.split('|')[1], a.split('|')[1])) if comp in ('BL1', 'BL2', 'E0', 'E1', 'E2', 'E3', 'SC0', 'SP1', 'SP2', 'I1', 'I2', 'F1', 'F2', 'N1', 'B1', 'P1', 'T1', 'G1') else None
    out.append([t.strftime('%Y-%m-%d %H:%M'), comp, h, a, ('%.2f/%.2f/%.2f' % tuple(o)) if o else '', extra])
json.dump(out, open(W + '/fixtures.json', 'w'), ensure_ascii=False)
# BL1/BL2-Quoten: fixtures.csv (D1/D2) per Namensabgleich (odds_names) zugeordnet; BL3 hat bei football-data keine Quoten.
# DFB-Pokal: Restfeld = Sieger der abgeschlossenen + Teilnehmer der offenen Spiele der aktuellen Runde
d = json.load(open(RAW + '/dfb_2026.json')); rounds = collections.defaultdict(list)
for m in d: rounds[m['matchDateTime'][:10] if False else m['group']['groupOrderID']].append(m)
cur = max(r for r, ms in rounds.items() if any(not m['matchIsFinished'] for m in ms)) if any(not m['matchIsFinished'] for m in d) else max(rounds)
def key(n):
    n = n.strip()
    for lg in ('BL1', 'BL2', 'BL3'):
        if (lg, n) in rated: return k2(lg, n)
    return k2('AM', n)
alive = []
for m in rounds[cur]:
    if m['matchIsFinished']:
        r = [x for x in m['matchResults'] if x['resultTypeID'] == 2][0]
        if r['pointsTeam1'] != r['pointsTeam2']: alive.append(key(m['team1']['teamName'] if r['pointsTeam1'] > r['pointsTeam2'] else m['team2']['teamName']))
        else: rep['DFB unentschieden ohne Elfmeter-Info'] += 1
    else: alive += [key(m['team1']['teamName']), key(m['team2']['teamName'])]
json.dump(alive, open(W + '/dfb_alive.json', 'w'), ensure_ascii=False)
json.dump(dict(counts=rep, n=len(out), with_odds=sum(1 for o in out if o[4]), unmapped=[list(k) + [v] for k, v in unmapped.items()], dfb_round=rounds[cur][0]['group']['groupName']), open(W + '/fb_report.json', 'w'), ensure_ascii=False, indent=1)
print('Fixtures', len(out), 'mit Quoten', sum(1 for o in out if o[4]), dict(rep), 'nicht zugeordnet:', dict(unmapped), 'DFB-Runde', rounds[cur][0]['group']['groupName'], 'alive', len(alive))
