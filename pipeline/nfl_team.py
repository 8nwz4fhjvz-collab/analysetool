#!/usr/bin/env python3
"""NFL-Teamvergleich (nur Anzeige, geht nicht ins Modell): Saison-Kennzahlen je Team aus nflverse.
Quellen: games.csv (Punkte, Bilanz, Heim/Auswaerts, ATS, Over/Under, Form, Bye, Head-to-Head), stats_team_week (Yards, Turnover, Sacks, Strafen),
play_by_play (EPA/Play, Success Rate, 3rd Down, Red Zone, Ballbesitzzeit; Offense und Defense).
Schreibt work/nfl_team.json. Fehlende Quellen -> die betreffenden Felder fehlen (nie erfunden)."""
import csv, gzip, json, os, datetime, collections
ROOT = os.path.dirname(os.path.abspath(__file__)); RAW = ROOT + '/data/raw'; W = ROOT + '/work'
NOW = datetime.datetime.now()
def fl(x):
    try: return float(x)
    except Exception: return None
G = list(csv.DictReader(open(f'{RAW}/games.csv', encoding='utf-8')))
season = max(int(g['season']) for g in G if g['gameday'] <= (NOW + datetime.timedelta(days=60)).strftime('%Y-%m-%d'))
cur = [g for g in G if int(g['season']) == season and g['game_type'] == 'REG']
done = sorted([g for g in cur if g['home_score'] != ''], key=lambda g: (g['gameday'], g['week']))
teams = sorted({g['home_team'] for g in cur} | {g['away_team'] for g in cur})
T = {t: {} for t in teams}
def rec(lst):  # lst: (pf, pa)
    w = sum(1 for a, b in lst if a > b); l = sum(1 for a, b in lst if a < b); t = len(lst) - w - l
    return dict(g=len(lst), w=w, l=l, t=t, pf=round(sum(a for a, b in lst) / len(lst), 1) if lst else None, pa=round(sum(b for a, b in lst) / len(lst), 1) if lst else None)
for t in teams:
    gl = []  # chronologisch: dict
    for g in done:
        if t not in (g['home_team'], g['away_team']): continue
        home = g['home_team'] == t; hs, as_ = int(g['home_score']), int(g['away_score'])
        pf, pa = (hs, as_) if home else (as_, hs)
        sp = fl(g['spread_line']); tl = fl(g['total_line'])
        ats = ou = None
        if sp is not None:
            m = hs - as_; c = m - sp  # >0: Heim deckt
            ats = 0 if c == 0 else (1 if (c > 0) == home else -1)
        if tl is not None: ou = 0 if hs + as_ == tl else (1 if hs + as_ > tl else -1)  # 1 = Over
        gl.append(dict(week=int(g['week']), home=home, pf=pf, pa=pa, ats=ats, ou=ou, opp=g['away_team'] if home else g['home_team']))
    if not gl: continue
    d = T[t]; d['season'] = season
    d['all'] = rec([(x['pf'], x['pa']) for x in gl])
    d['all']['diff'] = round(d['all']['pf'] - d['all']['pa'], 1); d['all']['tot'] = round(d['all']['pf'] + d['all']['pa'], 1)
    l5 = gl[-5:]; d['l5'] = rec([(x['pf'], x['pa']) for x in l5]); d['l5']['diff'] = round(d['l5']['pf'] - d['l5']['pa'], 1); d['l5']['tot'] = round(d['l5']['pf'] + d['l5']['pa'], 1)
    d['home'] = rec([(x['pf'], x['pa']) for x in gl if x['home']]) if any(x['home'] for x in gl) else None
    d['away'] = rec([(x['pf'], x['pa']) for x in gl if not x['home']]) if any(not x['home'] for x in gl) else None
    a = [x['ats'] for x in gl if x['ats'] is not None]; o = [x['ou'] for x in gl if x['ou'] is not None]
    d['ats'] = dict(w=a.count(1), l=a.count(-1), p=a.count(0)); d['ou'] = dict(o=o.count(1), u=o.count(-1), p=o.count(0))
    a5 = [x['ats'] for x in l5 if x['ats'] is not None]; d['ats5'] = dict(w=a5.count(1), l=a5.count(-1), p=a5.count(0))
    d['form'] = ''.join('W' if x['pf'] > x['pa'] else 'L' if x['pf'] < x['pa'] else 'T' for x in l5)
    weeks = {x['week'] for x in gl}; sched = sorted({int(g['week']) for g in cur if t in (g['home_team'], g['away_team'])})
    allw = range(1, max(int(g['week']) for g in cur) + 1); bye = [w for w in allw if w not in sched]
    d['bye'] = bye[0] if bye else None; d['byeDone'] = bool(bye) and bye[0] < max(weeks)
# --- Yards, Turnover, Sacks, Strafen (stats_team_week) ---
SW = RAW + '/nfl_stats_week.csv'
if os.path.exists(SW):
    rows = [r for r in csv.DictReader(open(SW, encoding='utf-8')) if r['season_type'] == 'REG']
    f = lambda r, k: fl(r.get(k)) or 0.0
    by = {(r['game_id'], r['team']): r for r in rows}
    agg = collections.defaultdict(lambda: collections.defaultdict(float)); n = collections.Counter()
    for (gid, t), r in by.items():
        o = by.get((gid, r['opponent_team']))
        if not o or t not in T: continue
        a = agg[t]; n[t] += 1
        a['py'] += f(r, 'passing_yards'); a['ry'] += f(r, 'rushing_yards'); a['pya'] += f(o, 'passing_yards'); a['rya'] += f(o, 'rushing_yards')
        give = lambda x: f(x, 'passing_interceptions') + f(x, 'rushing_fumbles_lost') + f(x, 'receiving_fumbles_lost') + f(x, 'sack_fumbles_lost')
        a['give'] += give(r); a['take'] += give(o); a['sk_t'] += f(r, 'sacks_suffered'); a['sk_m'] += f(r, 'def_sacks'); a['pen'] += f(r, 'penalties'); a['peny'] += f(r, 'penalty_yards')
    for t, a in agg.items():
        k = n[t]; r1 = lambda v: round(v / k, 1)
        T[t]['yds'] = dict(pass_=r1(a['py']), rush=r1(a['ry']), tot=r1(a['py'] + a['ry']), pass_a=r1(a['pya']), rush_a=r1(a['rya']), tot_a=r1(a['pya'] + a['rya']))
        T[t]['to'] = dict(give=r1(a['give']), take=r1(a['take']), diff=int(a['take'] - a['give']))
        T[t]['sacks'] = dict(made=r1(a['sk_m']), taken=r1(a['sk_t'])); T[t]['pen'] = dict(n=r1(a['pen']), yds=r1(a['peny']))
# --- Play-by-Play: EPA, Success Rate, 3rd Down, Red Zone, Ballbesitz ---
PB = RAW + '/nfl_pbp.csv.gz'
if os.path.exists(PB):
    ps = collections.defaultdict(lambda: collections.defaultdict(float)); drives = {}; games = collections.defaultdict(set)
    for r in csv.DictReader(gzip.open(PB, 'rt', encoding='utf-8')):
        if r['season_type'] != 'REG' or not r['posteam'] or r['play_deleted'] == '1': continue
        po, de = r['posteam'], r['defteam']
        if po not in T or de not in T: continue
        games[po].add(r['game_id']); games[de].add(r['game_id'])
        if r['play_type'] in ('pass', 'run') and r['epa'] not in ('', 'NA') and r['special'] != '1':
            e = fl(r['epa']); s = fl(r['success'])
            for tm, side in ((po, 'o'), (de, 'd')):
                x = ps[tm]; x[side + 'n'] += 1; x[side + 'epa'] += e; x[side + 'sr'] += s or 0
            if r['down'] == '3' and r['third_down_converted'] + r['third_down_failed'] != '' and (r['third_down_converted'] == '1' or r['third_down_failed'] == '1'):
                for tm, side in ((po, 'o'), (de, 'd')):
                    ps[tm][side + '3n'] += 1; ps[tm][side + '3c'] += 1 if r['third_down_converted'] == '1' else 0
        dk = (r['game_id'], r['fixed_drive'], po)
        if dk not in drives and r['fixed_drive'] != '':
            tp = r['drive_time_of_possession']; sec = None
            if ':' in tp:
                try: m_, s_ = tp.split(':'); sec = int(m_) * 60 + int(s_)
                except Exception: sec = None
            drives[dk] = dict(de=de, rz=False, td=False, sec=sec)
        if dk in drives:
            if r['drive_inside20'] == '1': drives[dk]['rz'] = True
            if r['fixed_drive_result'] == 'Touchdown': drives[dk]['td'] = True
    for (gid, _, po), dv in drives.items():
        if dv['sec'] is not None: ps[po]['top'] += dv['sec']
        if dv['rz']:
            ps[po]['orz'] += 1; ps[po]['otd'] += 1 if dv['td'] else 0; ps[dv['de']]['drz'] += 1; ps[dv['de']]['dtd'] += 1 if dv['td'] else 0
    for t, x in ps.items():
        if t not in T or x['on'] < 100: continue
        k = len(games[t]); sf = lambda a, b, d=3: round(a / b, d) if b else None
        T[t]['pbp'] = dict(n=int(k), epa_o=sf(x['oepa'], x['on']), epa_d=sf(x['depa'], x['dn']), sr_o=sf(100 * x['osr'], x['on'], 1), sr_d=sf(100 * x['dsr'], x['dn'], 1),
            third_o=sf(100 * x['o3c'], x['o3n'], 1), third_d=sf(100 * x['d3c'], x['d3n'], 1), rz_o=sf(100 * x['otd'], x['orz'], 1), rz_d=sf(100 * x['dtd'], x['drz'], 1), rz_n=int(x['orz']),
            top=round(x['top'] / k / 60, 1) if x['top'] else None)
# --- Head-to-Head (alle Saisons, alle Spieltypen) fuer die anstehenden Paarungen ---
h2h = {}
try: fix = json.load(open(W + '/nfl_fix.json'))
except Exception: fix = []
allg = sorted([g for g in G if g['home_score'] != ''], key=lambda g: g['gameday'])
for f_ in fix:
    a_, h_ = f_[1], f_[2]; k = '|'.join(sorted([a_, h_]))
    ms = [g for g in allg if {g['home_team'], g['away_team']} == {a_, h_}][-6:]
    h2h[k] = [dict(d=g['gameday'], s=int(g['season']), w=g['week'], t=g['game_type'], h=g['home_team'], a=g['away_team'], hs=int(g['home_score']), as_=int(g['away_score'])) for g in reversed(ms)]
out = dict(schema=1, generatedAt=datetime.datetime.now().astimezone().isoformat(timespec='seconds'), season=season, week=max((int(g['week']) for g in done), default=0), teams={t: v for t, v in T.items() if v}, h2h=h2h,
           src=dict(games='nflverse games.csv', stats=os.path.exists(SW), pbp=os.path.exists(PB)))
json.dump(out, open(W + '/nfl_team.json', 'w'), ensure_ascii=False, separators=(',', ':'))
print('NFL-Teamvergleich:', len(out['teams']), 'Teams, Saison', season, ', yds', sum('yds' in v for v in T.values()), ', pbp', sum('pbp' in v for v in T.values()), ', h2h', len(h2h))
