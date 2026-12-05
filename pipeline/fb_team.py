#!/usr/bin/env python3
"""Fussball-Teamvergleich (nur Anzeige, geht nicht ins Modell): Saison-Kennzahlen je Team.
Quellen: football-data.co.uk (fd_*_2627.csv: Tore, Halbzeit, xG, Schuesse, Ecken, Karten, Fouls; fdbt/fd aeltere Saisons fuer Elo und Direktvergleich),
OpenLigaDB (BL1-3, DFB: Tore, Halbzeit; Direktvergleich). Bundesliga-Detailwerte (xG, Schuesse ...) ueber football-data D1 per Ergebnisabgleich zugeordnet.
Schreibt work/fb_team.json. Fehlende Quellen -> Felder fehlen (nie erfunden)."""
import csv, json, os, datetime, collections
from zoneinfo import ZoneInfo
ROOT = os.path.dirname(os.path.abspath(__file__)); RAW = ROOT + '/data/raw'; W = ROOT + '/work'
FD = ['B1', 'E0', 'E1', 'E2', 'E3', 'F1', 'F2', 'G1', 'I1', 'I2', 'N1', 'P1', 'SC0', 'SP1', 'SP2', 'T1']
def fl(x):
    try: return float(x)
    except Exception: return None
def it(x):
    try: return int(float(x))
    except Exception: return None
def fdd(s):  # dd/mm/yy(yy)
    d, m, y = s.split('/'); y = int(y); y = y + 2000 if y < 100 else y
    return f'{y:04d}-{int(m):02d}-{int(d):02d}'
def rd(p):
    try: return list(csv.DictReader(open(p, encoding='utf-8-sig', errors='replace')))
    except Exception: return []
def fd_games(path):
    out = []
    for r in rd(path):
        hg, ag = it(r.get('FTHG')), it(r.get('FTAG'))
        if hg is None or ag is None or not r.get('HomeTeam'): continue
        g = dict(d=fdd(r['Date']), h=r['HomeTeam'].strip(), a=r['AwayTeam'].strip(), hg=hg, ag=ag, hth=it(r.get('HTHG')), hta=it(r.get('HTAG')))
        for k, (hk, ak) in dict(xg=('HxG', 'AxG'), s=('HS', 'AS'), st=('HST', 'AST'), c=('HC', 'AC'), f=('HF', 'AF'), y=('HY', 'AY'), r=('HR', 'AR')).items():
            g[k] = (fl(r.get(hk)), fl(r.get(ak)))
        out.append(g)
    return sorted(out, key=lambda g: g['d'])
def ol_games(path):
    out = []
    try: L = json.load(open(path))
    except Exception: return out
    for m in L:
        if not m.get('matchIsFinished'): continue
        res = {x.get('resultTypeID'): x for x in m.get('matchResults') or []}
        ft = res.get(2); ht = res.get(1)
        if not ft: continue
        out.append(dict(d=m['matchDateTime'][:10], h=m['team1']['teamName'].strip(), a=m['team2']['teamName'].strip(), hg=ft['pointsTeam1'], ag=ft['pointsTeam2'],
                        hth=ht['pointsTeam1'] if ht else None, hta=ht['pointsTeam2'] if ht else None))
    return sorted(out, key=lambda g: g['d'])

# --- Bundesliga: football-data D1 -> OpenLigaDB-Namen per Ergebnisabgleich (Datum +-1 Tag, gleiches Ergebnis) ---
def map_names(fdg, olg):
    vote = collections.defaultdict(collections.Counter)
    idx = collections.defaultdict(list)
    for o in olg: idx[(o['hg'], o['ag'])].append(o)
    for g in fdg:
        for o in idx[(g['hg'], g['ag'])]:
            dd = abs((datetime.date.fromisoformat(g['d']) - datetime.date.fromisoformat(o['d'])).days)
            if dd <= 1: vote[g['h']][o['h']] += 1; vote[g['a']][o['a']] += 1
    m = {}
    for k, c in vote.items():
        (best, n), = c.most_common(1)
        if n >= 2 and n >= 0.6 * sum(c.values()): m[k] = best
    return m

LEAGUES = {}   # lg -> (games current season, source label, detail?)
for lg in FD:
    g = fd_games(f'{RAW}/fd_{lg}_2627.csv')
    if g: LEAGUES[lg] = (g, 'football-data.co.uk', True)
mapped = {}
for lg, ol, fdc in (('BL1', 'bl1', 'D1'), ('BL2', 'bl2', 'D2'), ('BL3', 'bl3', None)):
    olg = ol_games(f'{RAW}/{ol}_2026.json')
    if not olg: continue
    det = False
    if fdc and os.path.exists(f'{RAW}/fd_{fdc}_2627.csv'):
        fdg = fd_games(f'{RAW}/fd_{fdc}_2627.csv'); nm = map_names(fdg, olg); mapped[lg] = len(nm)
        byk = {(g['d'], nm.get(g['h']), nm.get(g['a'])): g for g in fdg}
        hit = 0
        for o in olg:
            g = None
            for dd in (0, -1, 1):
                d = (datetime.date.fromisoformat(o['d']) + datetime.timedelta(days=dd)).isoformat()
                g = byk.get((d, o['h'], o['a']))
                if g: break
            if g and g['hg'] == o['hg'] and g['ag'] == o['ag']:
                hit += 1
                for k in ('xg', 's', 'st', 'c', 'f', 'y', 'r'): o[k] = g[k]
        det = hit >= 0.8 * len(olg)
        if not det:  # unvollstaendig zugeordnet -> Detailwerte lieber weglassen
            for o in olg:
                for k in ('xg', 's', 'st', 'c', 'f', 'y', 'r'): o.pop(k, None)
    LEAGUES[lg] = (olg, 'OpenLigaDB' + (' + football-data.co.uk (D1)' if det else ''), det)

# --- Elo (je Liga, ueber mehrere Saisons; K=20, Heimvorteil 60, Saisonwechsel 1/3 Richtung 1500) ---
def hist(lg):
    if lg in ('BL1', 'BL2', 'BL3'):
        s = lg.lower(); return [ol_games(f'{RAW}/{s}_2025.json'), LEAGUES[lg][0]]
    return [fd_games(f'{RAW}/fdbt_{lg}_2324.csv'), fd_games(f'{RAW}/fdbt_{lg}_2425.csv'), fd_games(f'{RAW}/fd_{lg}_2526.csv'), LEAGUES[lg][0]]
def elo(seasons):
    R = {}
    for gs in seasons:
        R = {k: 1500 + (v - 1500) * 2 / 3 for k, v in R.items()}
        for g in gs:
            rh, ra = R.get(g['h'], 1450), R.get(g['a'], 1450)
            e = 1 / (1 + 10 ** ((ra - rh - 60) / 400)); s = 1 if g['hg'] > g['ag'] else 0.5 if g['hg'] == g['ag'] else 0
            gd = abs(g['hg'] - g['ag']); k = 20 * (1 if gd <= 1 else 1.5 if gd == 2 else (11 + gd) / 8)
            R[g['h']] = rh + k * (s - e); R[g['a']] = ra - k * (s - e)
    return R

def per(lst, f, nd=2):
    v = [f(x) for x in lst]; v = [x for x in v if x is not None]
    return round(sum(v) / len(v), nd) if v and len(v) >= max(1, 0.8 * len(lst)) else None
def share(lst, f):
    return round(sum(1 for x in lst if f(x)) / len(lst), 3) if lst else None
def rows_for(games, t):
    out = []
    for g in games:
        if t not in (g['h'], g['a']): continue
        H = g['h'] == t; i, j = (0, 1) if H else (1, 0)
        r = dict(d=g['d'], home=H, opp=g['a'] if H else g['h'], gf=g['hg'] if H else g['ag'], ga=g['ag'] if H else g['hg'])
        if g.get('hth') is not None: r['hf'], r['ha'] = (g['hth'], g['hta']) if H else (g['hta'], g['hth'])
        for k in ('xg', 's', 'st', 'c', 'f', 'y', 'r'):
            if k in g and g[k][i] is not None: r[k + 'f'], r[k + 'a'] = g[k][i], g[k][j]
        out.append(r)
    return out
def res(r): return 'W' if r['gf'] > r['ga'] else 'L' if r['gf'] < r['ga'] else 'D'
def block(L):
    if not L: return None
    w = sum(1 for r in L if res(r) == 'W'); d = sum(1 for r in L if res(r) == 'D')
    return dict(g=len(L), w=w, d=d, l=len(L) - w - d, pts=3 * w + d, ppg=round((3 * w + d) / len(L), 2), gf=per(L, lambda r: r['gf']), ga=per(L, lambda r: r['ga']))
teams = {}; tables = {}; srcs = {}
for lg, (games, src, det) in LEAGUES.items():
    srcs[lg] = src
    names = sorted({g['h'] for g in games} | {g['a'] for g in games})
    R = elo(hist(lg))
    tab = []
    for t in names:
        L = rows_for(games, t); b = block(L)
        tab.append((b['pts'], sum(r['gf'] - r['ga'] for r in L), sum(r['gf'] for r in L), t))
    tab.sort(reverse=True); N = len(tab); pos = {t: i + 1 for i, (_, _, _, t) in enumerate(tab)}
    pts = [p for p, _, _, _ in tab]; relN = 3 if N >= 16 else 2
    dg = [g for g in games if g.get('c') and g['c'][0] is not None and g['c'][1] is not None and g.get('y') and g['y'][0] is not None and g['y'][1] is not None]
    det_avg = dict(nDet=len(dg), chH=round(sum(g['c'][0] for g in dg) / len(dg), 3), chA=round(sum(g['c'][1] for g in dg) / len(dg), 3), yH=round(sum(g['y'][0] for g in dg) / len(dg), 3), yA=round(sum(g['y'][1] for g in dg) / len(dg), 3)) if det and len(dg) >= 40 else {}
    if N >= 8: tables[lg] = dict(**det_avg, n=N, p1=pts[0], p4=pts[3], p5=pts[4], safe=pts[N - relN - 1], rel=pts[N - relN], relN=relN, gp=round(len(games) * 2 / N, 1), games=2 * (N - 1))
    for t in names:
        L = rows_for(games, t); b = block(L); l5 = L[-5:]; hm = [r for r in L if r['home']]; aw = [r for r in L if not r['home']]
        T = dict(lg=lg, n=N, pos=pos[t], **b, gd=sum(r['gf'] - r['ga'] for r in L), form=''.join(res(r) for r in l5),
                 l5=block(l5), home=block(hm), away=block(aw),
                 cs=share(L, lambda r: r['ga'] == 0), fts=share(L, lambda r: r['gf'] == 0),
                 o25=share(L, lambda r: r['gf'] + r['ga'] > 2.5), btts=share(L, lambda r: r['gf'] > 0 and r['ga'] > 0),
                 elo=round(R[t]) if t in R else None,
                 )
        HT = [r for r in L if 'hf' in r]
        if len(HT) >= 0.8 * len(L) and HT:
            lead = [r for r in HT if r['hf'] > r['ha']]; beh = [r for r in HT if r['hf'] < r['ha']]
            g2 = sum(r['gf'] - r['hf'] for r in HT); gall = sum(r['gf'] for r in HT)
            T['ht'] = dict(lead=share(HT, lambda r: r['hf'] > r['ha']), draw=share(HT, lambda r: r['hf'] == r['ha']), behind=share(HT, lambda r: r['hf'] < r['ha']),
                           conv=share(lead, lambda r: r['gf'] > r['ga']) if lead else None, nlead=len(lead),
                           comeback=share(beh, lambda r: r['gf'] >= r['ga']) if beh else None, nbeh=len(beh),
                           g2=round(g2 / gall, 3) if gall else None, hgf=per(HT, lambda r: r['hf']), hga=per(HT, lambda r: r['ha']))
        if det:
            for k in ('xg', 's', 'st', 'c', 'f', 'y', 'r'):
                vf = per(L, lambda r: r.get(k + 'f')); va = per(L, lambda r: r.get(k + 'a'))
                if vf is not None: T[k + 'f'], T[k + 'a'] = vf, va
            if 'xgf' in T:
                T['xg5'] = per(l5, lambda r: r.get('xgf')); T['xga5'] = per(l5, lambda r: r.get('xga'))
            if 'yf' in T and 'rf' in T: T['cards'] = round(T['yf'] + 2 * T['rf'], 2)  # Kartenpunkte (Gelb 1, Rot 2)
            T['s5'] = per(l5, lambda r: r.get('sf')); T['c5'] = per(l5, lambda r: r.get('cf'))
        teams[f'{lg}|{t}'] = T

# --- Direktvergleich fuer anstehende Spiele (gleiche Datenquelle beider Teams noetig) ---
def hist_all(lg):
    if lg in ('BL1', 'BL2', 'BL3'):
        out = []
        for s in ('bl1', 'bl2', 'bl3', 'dfb'):
            for y in ('2025', '2026'): out += ol_games(f'{RAW}/{s}_{y}.json')
        return out
    return [g for s in hist(lg) for g in s]
H2H = {}; cache = {}
try: fix = json.load(open(W + '/fixtures.json'))
except Exception: fix = []
for f in fix:
    h, a = f[2], f[3]; lh, nh = h.split('|', 1); la, na = a.split('|', 1)
    grp = lambda l: 'DE' if l in ('BL1', 'BL2', 'BL3') else l
    if grp(lh) != grp(la) or (lh not in LEAGUES and grp(lh) != 'DE'): continue
    key = grp(lh)
    if key not in cache: cache[key] = hist_all(lh)
    seen = set(); L = []
    for g in sorted(cache[key], key=lambda g: g['d'], reverse=True):
        if {g['h'], g['a']} == {nh, na} and (g['d'], g['h']) not in seen:
            seen.add((g['d'], g['h'])); L.append(dict(d=g['d'], h=g['h'], a=g['a'], hg=g['hg'], ag=g['ag']))
        if len(L) >= 6: break
    if L: H2H[f'{h}#{a}'] = L
out = dict(generatedAt=datetime.datetime.now(ZoneInfo('Europe/Berlin')).strftime('%Y-%m-%d %H:%M'), src=srcs, mappedBL=mapped, leagues=tables, teams=teams, h2h=H2H)
json.dump(out, open(W + '/fb_team.json', 'w'), ensure_ascii=False, separators=(',', ':'))
print(f'Fussball-Teamvergleich: {len(teams)} Teams in {len(LEAGUES)} Ligen, Detailwerte (xG/Schuesse/Ecken/Karten) fuer {sum(1 for t in teams.values() if "sf" in t)} Teams, H2H fuer {len(H2H)} Spiele, BL-Zuordnung {mapped}')
