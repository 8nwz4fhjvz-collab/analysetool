#!/usr/bin/env python3
"""NFL: Ergebnisse (nflverse + ESPN-Ergebnisse, die nflverse noch fehlen), Spielplan der naechsten 7 Tage, Marktlinien.
Schreibt work/nfl_rows.txt (fuer Elo), work/nfl_fix.json, work/nfl_up.txt, work/nfl_extra.json."""
import csv, json, glob, os, datetime, sys
from zoneinfo import ZoneInfo
BER = ZoneInfo('Europe/Berlin'); ET = ZoneInfo('America/New_York')
ROOT = os.path.dirname(os.path.abspath(__file__)); RAW = ROOT + '/data/raw'; W = ROOT + '/work'
NOW = datetime.datetime.now(BER); T0 = NOW.replace(hour=0, minute=0, second=0, microsecond=0); T1 = T0 + datetime.timedelta(days=7)
NAMES = json.load(open(ROOT + '/nfl_names.json'))  # Kuerzel -> Name
BYNAME = {v: k for k, v in NAMES.items()}
G = list(csv.DictReader(open(f'{RAW}/games.csv', encoding='utf-8')))
season = max(int(g['season']) for g in G if g['gameday'] <= (NOW + datetime.timedelta(days=60)).strftime('%Y-%m-%d'))
def kick(g):
    if not g['gametime']: return None
    return datetime.datetime.strptime(g['gameday'] + ' ' + g['gametime'], '%Y-%m-%d %H:%M').replace(tzinfo=ET).astimezone(BER)
# ESPN-Scoreboards: Ergebnisse und Venue/Indoor je Event
espn = {}
for f in sorted(glob.glob(RAW + '/espn_nfl_scoreboard*.json')):
    try: d = json.load(open(f))
    except Exception: continue
    for e in d.get('events', []):
        c = e['competitions'][0]; cs = c['competitors']
        H = [x for x in cs if x['homeAway'] == 'home'][0]; A = [x for x in cs if x['homeAway'] == 'away'][0]
        h = BYNAME.get(H['team']['displayName']); a = BYNAME.get(A['team']['displayName'])
        if not h or not a: continue
        v = c.get('venue', {}) or {}
        espn[(h, a)] = dict(date=e['date'], done=e['status']['type']['completed'], hs=int(H.get('score') or 0) if e['status']['type']['completed'] else None, as_=int(A.get('score') or 0) if e['status']['type']['completed'] else None, venue=v.get('fullName'), city=(v.get('address') or {}).get('city'), state=(v.get('address') or {}).get('state'), indoor=v.get('indoor'), state_name=e['status']['type']['name'])
# Ergebnis-Zeilen 2025..laufende Saison (Format wie bisher: Tag ab 2025-09-01, Heim, Gast, Heimtore, Gasttore, Heim-Spread)
base = datetime.date(2025, 9, 1); rows = []; extra_res = 0
allres = []
for g in G:
    se = int(g['season'])
    if se < 2025: continue
    hs, as_ = g['home_score'], g['away_score']
    if hs == '':
        e = espn.get((g['home_team'], g['away_team']))
        if e and e['done'] and e['hs'] is not None: hs, as_ = str(e['hs']), str(e['as_']); extra_res += 1
        else: continue
    if g['spread_line'] == '': continue
    d = (datetime.date.fromisoformat(g['gameday']) - base).days
    rows.append((d, g['home_team'], g['away_team'], int(hs), int(as_), -float(g['spread_line']), g['season'], g['gameday'], g['game_type']))
rows.sort(key=lambda r: r[0])
# Elo-Eingabe: alle Spieltypen (Playoffs inklusive); Anzeige/Beispiel-Daten im Tool: nur REG
open(W + '/nfl_rows_all.txt', 'w').write(';'.join(f'{r[0]},{r[1]},{r[2]},{r[3]},{r[4]},{("%g" % r[5])}' for r in rows))
rows = [r for r in rows if r[8] == 'REG']
def fmt(x): return ('%g' % x)
open(W + '/nfl_rows.txt', 'w').write(';'.join(f'{r[0]},{r[1]},{r[2]},{r[3]},{r[4]},{fmt(r[5])}' for r in rows))
# Spielplan naechste 7 Tage (alle Spieltypen)
fix = []; up = []
for g in G:
    if int(g['season']) != season or g['home_score'] != '': continue
    e = espn.get((g['home_team'], g['away_team']))
    if e and e['done']: continue
    t = kick(g)
    if t is None or not (T0 <= t < T1): continue
    sp = g['spread_line']
    fix.append([t.strftime('%Y-%m-%d %H:%M'), g['away_team'], g['home_team'], (-float(sp)) if sp else None, float(g['total_line']) if g['total_line'] else None, g['away_rest'], g['home_rest'], g['roof'], g['div_game'], g['game_type'] + ('*' if g.get('location') == 'Neutral' else '')])
fix.sort(key=lambda x: x[0])
json.dump(fix, open(W + '/nfl_fix.json', 'w'))
# NFL_UP = naechste Spielwoche (Heim,Gast,Heim-Spread,Total)
wk = None; wkrows = []
for g in G:
    if int(g['season']) == season and g['home_score'] == '' and (not espn.get((g['home_team'], g['away_team'])) or not espn[(g['home_team'], g['away_team'])]['done']):
        w = (g['game_type'], int(g['week']))
        if wk is None or (w[1] < wk[1]): wk = w
wkrows = [g for g in G if int(g['season']) == season and (g['game_type'], int(g['week'])) == wk and g['home_score'] == '' and kick(g) and T0 <= kick(g) < T1]
wkrows.sort(key=lambda g: kick(g))
up = ';'.join(f"{g['home_team']},{g['away_team']},{fmt(-float(g['spread_line'])) if g['spread_line'] else ''},{g['total_line']}" for g in wkrows if g['spread_line'] and g['total_line'])
open(W + '/nfl_up.txt', 'w').write(up)
# Punkteschnitt der laufenden Saison (REG, abgeschlossene Spiele inkl. ESPN-ergaenzter)
from decimal import Decimal, ROUND_HALF_UP
ppg = {}
for r in rows:
    if r[6] != str(season): continue
    for t, f, a in ((r[1], r[3], r[4]), (r[2], r[4], r[3])):
        x = ppg.setdefault(t, [0, 0, 0]); x[0] += 1; x[1] += f; x[2] += a
q = lambda v: str(Decimal(v).quantize(Decimal('0.1'), rounding=ROUND_HALF_UP))
ppg = {t: [n, q(pf / n), q(pa / n)] for t, (n, pf, pa) in ppg.items()}
json.dump(dict(ppg=ppg, week=wk[1] if wk else None, gtype=wk[0] if wk else None, season=season, extra_results_from_espn=extra_res, n_rows=len(rows), espn_events=len(espn),
  espn_info={f'{h}|{a}': dict(venue=v['venue'], city=v['city'], state=v['state'], indoor=v['indoor'], date=v['date']) for (h, a), v in espn.items() if not v['done']},
  last_result=max(r[7] for r in rows)), open(W + '/nfl_extra.json', 'w'), ensure_ascii=False, indent=1)
print('NFL rows', len(rows), 'ESPN-ergaenzte Ergebnisse', extra_res, 'Spielplan', len(fix), 'Woche', wk, 'letztes Ergebnis', max(r[7] for r in rows))
