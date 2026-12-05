#!/usr/bin/env python3
"""Bovada-Quoten (öffentliche Coupon-JSON, ohne Login) den Modellspielen zuordnen.
Ligen: europäische Kernligen per Länder-Pfad plus NFL. Nur marketFilterId=def (klein, 1X2/Total/Spread).
Bei Fehlern bleibt die letzte work/bovada_odds.json erhalten; Exit immer 0, damit die Pipeline nicht bricht.
"""
import json, os, sys, time, tempfile, subprocess, datetime, traceback
from zoneinfo import ZoneInfo
from odds_names import LG_PATH, match_name, build_index

BER = ZoneInfo('Europe/Berlin')
ROOT = os.path.dirname(os.path.abspath(__file__))
W = ROOT + '/work'
DATA = os.path.dirname(ROOT) + '/data'
OUT = W + '/bovada_odds.json'
UA = 'Mozilla/5.0 (analysetool-update)'
BASE = 'https://www.bovada.lv/services/sports/event/coupon/events/A/description'
PATHS = [
    'soccer/europe/england', 'soccer/europe/germany', 'soccer/europe/spain',
    'soccer/europe/italy', 'soccer/europe/france', 'soccer/europe/netherlands',
    'soccer/europe/belgium', 'soccer/europe/portugal', 'soccer/europe/turkey',
    'soccer/europe/greece', 'soccer/europe/scotland', 'football/nfl',
]
# ~12 Pfade alle 3 Stunden, mit Pause dazwischen.

def fl(x):
    try:
        v = float(x)
        return v if v == v else None
    except Exception:
        return None

def dec(price):
    if not price: return None
    v = fl(price.get('decimal'))
    return v if v is not None and 1 < v < 100 else None

def hline(price):
    """Linie eines Preises. Bei Splitlinien (z. B. 2,5/3,0) steht die zweite Hälfte in handicap2: echte Linie = Mittel (2,75)."""
    if not price: return None
    a = fl(price.get('handicap'))
    b = fl(price.get('handicap2'))
    if a is None: return None
    return round((a + b) / 2, 4) if b is not None else a

def berlin_ts(ms):
    try:
        dt = datetime.datetime.fromtimestamp(int(ms) / 1000, tz=BER)
        return dt.strftime('%Y-%m-%d %H:%M'), dt.strftime('%Y-%m-%d')
    except Exception:
        return None, None

def curl_json(url):
    fd, tmp = tempfile.mkstemp(prefix='bovada_', suffix='.json')
    os.close(fd)
    try:
        r = subprocess.run(
            ['curl', '-sS', '-L', '--http1.1', '--compressed', '-m', '45',
             '-A', UA, '-H', 'Accept: application/json', '-o', tmp, '-w', '%{http_code}', url],
            capture_output=True, text=True)
        code = (r.stdout or '').strip()
        if r.returncode != 0 or code not in ('200', '304'):
            return None, f'HTTP {code or r.returncode} {(r.stderr or "")[:80]}'
        if os.path.getsize(tmp) < 20:
            return None, 'leer'
        try:
            return json.load(open(tmp)), None
        except Exception as e:
            return None, 'JSON: ' + str(e)[:80]
    finally:
        try: os.remove(tmp)
        except Exception: pass

def league_of(group):
    for p in group.get('path') or []:
        if p.get('type') == 'LEAGUE':
            return LG_PATH.get(p.get('description') or ''), p.get('description') or ''
    return '', ''

def parse_markets(ev, nfl):
    ml = ou = ah = None
    for dg in ev.get('displayGroups') or []:
        for m in dg.get('markets') or []:
            per = m.get('period') or {}
            if per.get('live'): continue
            key = m.get('key') or ''
            outs = m.get('outcomes') or []
            if key == '3W-1X2' and not nfl and ml is None:
                by = {o.get('type'): dec(o.get('price')) for o in outs}
                if all(by.get(t) for t in ('H', 'D', 'A')):
                    ml = [round(by['H'], 4), round(by['D'], 4), round(by['A'], 4)]
            elif key == '2W-12' and nfl and ml is None:
                by = {o.get('type'): dec(o.get('price')) for o in outs}
                if by.get('H') and by.get('A'):
                    ml = {'home': round(by['H'], 4), 'away': round(by['A'], 4)}
            elif key == '2W-OU' and ou is None:
                op = next((o for o in outs if o.get('type') == 'O'), None)
                up = next((o for o in outs if o.get('type') == 'U'), None)
                if op and up:
                    line = hline(op.get('price'))
                    ov, un = dec(op.get('price')), dec(up.get('price'))
                    if line is not None and ov and un:
                        ou = {'line': line, 'over': round(ov, 4), 'under': round(un, 4)}
            elif key == '2W-HCAP' and ah is None:
                ho = next((o for o in outs if o.get('type') == 'H'), None)
                ao = next((o for o in outs if o.get('type') == 'A'), None)
                if ho and ao:
                    line = hline(ho.get('price'))
                    hv, av = dec(ho.get('price')), dec(ao.get('price'))
                    if line is not None and hv and av:
                        ah = {'line': line, 'home': round(hv, 4), 'away': round(av, 4)}
    return ml, ou, ah

def home_away(ev):
    comps = ev.get('competitors') or []
    H = next((c for c in comps if c.get('home')), None)
    A = next((c for c in comps if not c.get('home')), None)
    if not H or not A: return None, None
    return H.get('name') or '', A.get('name') or ''

def load_prev():
    try:
        return json.load(open(OUT))
    except Exception:
        return None

def main():
    prev = load_prev()
    try:
        fits = json.load(open(W + '/fits.json'))
        fixtures = json.load(open(W + '/fixtures.json'))
    except Exception as e:
        print('odds_bovada: fixtures/fits fehlen, behalte alten Stand:', e)
        return 0
    idx = {lg: build_index(t['n'] for t in L['teams']) for lg, L in fits.get('leagues', {}).items()}
    snap = {}
    try: snap = json.load(open(DATA + '/snapshot.json'))
    except Exception: pass
    nfl_names = snap.get('NFL_NAMES') or {}
    nfl_by = {v: k for k, v in nfl_names.items()}
    nfl_idx = build_index(list(nfl_names.values())) if nfl_names else []
    nfl_fix = []
    try:
        # [ts, away, home, mk, tot, ...]
        for f in snap.get('NFL_FIX') or []:
            nfl_fix.append({'ts': f[0], 'day': f[0][:10], 'a': f[1], 'h': f[2]})
    except Exception:
        pass
    fb_fix = []
    for f in fixtures:
        fb_fix.append({'ts': f[0], 'day': f[0][:10], 'comp': f[1], 'h': f[2].split('|', 1)[-1] if '|' in f[2] else f[2],
                       'a': f[3].split('|', 1)[-1] if '|' in f[3] else f[3], 'hk': f[2], 'ak': f[3]})

    fetched, errors, ev_n = 0, [], 0
    events = []  # parsed raw
    for path in PATHS:
        url = f'{BASE}/{path}?preMatchOnly=true&marketFilterId=def'
        data, err = curl_json(url)
        if err or not isinstance(data, list):
            errors.append(f'{path}: {err or "kein Array"}')
            time.sleep(0.25)
            continue
        fetched += 1
        nfl = path.endswith('/nfl') or path == 'football/nfl'
        for grp in data:
            lg, lgname = ('NFL', 'NFL') if nfl else league_of(grp)
            for ev in grp.get('events') or []:
                ev_n += 1
                if ev.get('live') or ev.get('status') not in ('U', 'S'): continue
                ts, day = berlin_ts(ev.get('startTime'))
                if not day: continue
                hn, an = home_away(ev)
                if not hn or not an: continue
                ml, ou, ah = parse_markets(ev, nfl)
                if not ml and not ou and not ah: continue
                events.append({'nfl': nfl, 'lg': lg, 'lgname': lgname, 'ts': ts, 'day': day, 'hn': hn, 'an': an,
                               'ml': ml, 'ou': ou, 'ah': ah, 'id': ev.get('id')})
        time.sleep(0.25)

    fb, nfl_out, unmatched, skipped = {}, {}, [], 0
    for ev in events:
        if ev['nfl']:
            if not nfl_idx:
                skipped += 1
                continue
            mh, sh = match_name(nfl_idx, ev['hn'])
            ma, sa = match_name(nfl_idx, ev['an'])
            hab = nfl_by.get(mh) if mh else None
            aab = nfl_by.get(ma) if ma else None
            if not hab or not aab:
                unmatched.append(('NFL', ev['hn'], ev['an']))
                continue
            fx = [x for x in nfl_fix if x['h'] == hab and x['a'] == aab and abs((datetime.date.fromisoformat(x['day']) - datetime.date.fromisoformat(ev['day'])).days) <= 1]
            if not fx:
                unmatched.append(('NFL-fix', ev['hn'], ev['an'], ev['day']))
                continue
            fx = fx[0]
            rec = {'h': hab, 'a': aab, 'ts': fx['ts'], 'src': 'Bovada'}
            if ev['ml']: rec['ml'] = ev['ml']
            if ev['ah']: rec['spread'] = ev['ah']
            if ev['ou']: rec['tot'] = ev['ou']
            nfl_out[fx['ts'] + '|' + hab + '|' + aab] = rec
            continue
        if not ev['lg'] or ev['lg'] not in idx:
            skipped += 1
            continue
        mh, sh = match_name(idx[ev['lg']], ev['hn'])
        ma, sa = match_name(idx[ev['lg']], ev['an'])
        if not mh or not ma:
            unmatched.append((ev['lg'], ev['hn'], ev['an'], ev['day']))
            continue
        cands = [x for x in fb_fix if x['comp'] == ev['lg'] and x['h'] == mh and x['a'] == ma
                 and abs((datetime.date.fromisoformat(x['day']) - datetime.date.fromisoformat(ev['day'])).days) <= 1]
        if not cands:
            unmatched.append((ev['lg'] + '-fix', ev['hn'], ev['an'], ev['day']))
            continue
        fx = cands[0]
        rec = {'h': mh, 'a': ma, 'lg': ev['lg'], 'ts': fx['ts'], 'odds': ev['ml'], 'src': 'Bovada'}
        if ev['ou']: rec['ou'] = ev['ou']
        if ev['ah']: rec['ah'] = ev['ah']
        fb[fx['ts'] + '|' + fx['hk'] + '|' + fx['ak']] = rec

    if fetched == 0 and prev:
        print('odds_bovada: kein Pfad erreichbar, behalte alten Stand.', '; '.join(errors)[:200])
        return 0

    out = {
        'generatedAt': datetime.datetime.now(BER).isoformat(timespec='seconds'),
        'source': 'Bovada',
        'pathsOk': fetched, 'paths': len(PATHS), 'eventsSeen': ev_n,
        'fbN': len(fb), 'nflN': len(nfl_out),
        'unmatched': unmatched[:40], 'unmatchedN': len(unmatched), 'skippedLeague': skipped,
        'errors': errors, 'fb': fb, 'nfl': nfl_out,
    }
    os.makedirs(W, exist_ok=True)
    tmp = OUT + '.tmp'
    json.dump(out, open(tmp, 'w'), ensure_ascii=False)
    os.replace(tmp, OUT)
    print(f"Bovada: {fetched}/{len(PATHS)} Pfade, {len(fb)} Fußball- und {len(nfl_out)} NFL-Spiele zugeordnet, {len(unmatched)} ohne Zuordnung, {skipped} andere Ligen, Fehler {len(errors)}")
    return 0

if __name__ == '__main__':
    try:
        sys.exit(main())
    except Exception:
        traceback.print_exc()
        print('odds_bovada: unerwarteter Fehler, Pipeline geht weiter (alter Stand bleibt, falls vorhanden)')
        sys.exit(0)
