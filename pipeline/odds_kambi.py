#!/usr/bin/env python3
"""Unibet-Quoten über die öffentliche Kambi-Angebots-API (kein Login, kein Schlüssel, ohne Personenbezug).
Fußball: 1X2, Über/Unter Tore, Beide treffen, Doppelte Chance, Teamtore, Asiatisches Handicap, Ecken, Karten (Unibet zählt Gelb 1, Rot 2).
NFL: Moneyline, Spread, Total (inkl. Alternativlinien). Schreibt work/kambi_odds.json; bei Fehlern bleibt die alte Datei, Exit immer 0.
Abrufvolumen: je Wettbewerb 1 Listen-Abruf (klein, gzip) + je Spiel in den nächsten Tagen 1 Detail-Abruf (ca. 9 KB gzip), Obergrenze MAXDET, Pausen dazwischen."""
import json, os, sys, time, tempfile, subprocess, datetime, traceback
from zoneinfo import ZoneInfo
from odds_names import match_name, build_index, build_fix_index, match_fixture

BER = ZoneInfo('Europe/Berlin')
ROOT = os.path.dirname(os.path.abspath(__file__))
W = ROOT + '/work'; DATA = os.path.dirname(ROOT) + '/data'
OUT = W + '/kambi_odds.json'
OP = 'ub'  # Unibet
BASE = f'https://eu-offering-api.kambicdn.com/offering/v2018/{OP}'
Q = 'lang=de_DE&market=DE&client_id=2&channel_id=1&ncid=1'
UA = 'Mozilla/5.0 (analysetool-update)'
SRC = 'Unibet (Kambi)'
PATHS = {
    'BL1': 'germany/bundesliga', 'BL2': 'germany/2__bundesliga', 'BL3': 'germany/3__liga', 'DFB': 'germany/dfb_pokal',
    'E0': 'england/premier_league', 'E1': 'england/the_championship', 'E2': 'england/league_one', 'E3': 'england/league_two',
    'FA': 'england/fa_cup', 'LC': 'england/efl_cup', 'SC0': 'scotland/scottish_premiership',
    'SP1': 'spain/la_liga', 'SP2': 'spain/la_liga_2', 'CDR': 'spain/copa_del_rey',
    'I1': 'italy/serie_a', 'I2': 'italy/serie_b', 'CI': 'italy/coppa_italia',
    'F1': 'france/ligue_1', 'F2': 'france/ligue_2', 'CF': 'france/coupe_de_france',
    'N1': 'netherlands/eredivisie', 'B1': 'belgium/jupiler_pro_league', 'P1': 'portugal/primeira_liga',
    'T1': 'turkey/super_lig', 'G1': 'greece/super_league',
    'CL': 'champions_league', 'EL': 'europa_league', 'ECL': 'conference_league',
}
MAXDET = int(os.environ.get('KAMBI_MAXDET', '110'))
HORIZON_H = 96

def curl_json(url, tries=2):
    err = ''
    for i in range(tries):
        fd, tmp = tempfile.mkstemp(prefix='kambi_', suffix='.json'); os.close(fd)
        try:
            r = subprocess.run(['curl', '-sS', '-L', '--compressed', '-m', '40', '-A', UA, '-H', 'Accept: application/json', '-o', tmp, '-w', '%{http_code}', url], capture_output=True, text=True)
            code = (r.stdout or '').strip()
            if r.returncode == 0 and code == '200':
                try: return json.load(open(tmp)), None
                except Exception as e: err = 'JSON ' + str(e)[:60]
            else: err = f'HTTP {code or r.returncode}'
        finally:
            try: os.remove(tmp)
            except Exception: pass
        time.sleep(0.6)
    return None, err

def price(o):
    v = o.get('odds')
    if v is None or o.get('status') not in (None, 'OPEN'): return None
    v = v / 1000.0
    return round(v, 3) if 1.0 < v < 200 else None

def is_half(x):
    return abs(x * 2 - round(x * 2)) < 1e-9

def fmt(x):
    return str(int(x)) if abs(x - round(x)) < 1e-9 else str(x)

def parse_fb(offers, hn, an):
    """-> (x12 [h,d,a] | None, markets {id: price})"""
    x12 = None; m = {}
    def put(i, v):
        if v: m[i] = v
    for b in offers:
        tags = b.get('tags') or []
        if 'OFFERED_PREMATCH' not in tags and 'MAIN_LINE' not in tags and b.get('betOfferType', {}).get('englishName') != 'Match': pass
        lab = (b.get('criterion') or {}).get('englishLabel') or ''
        lg = (b.get('criterion') or {}).get('label') or ''
        outs = b.get('outcomes') or []
        by = {o.get('label'): o for o in outs}
        if lab == 'Full Time' and x12 is None:
            h, d, a = by.get('1'), by.get('X'), by.get('2')
            if h and d and a and all(price(z) for z in (h, d, a)): x12 = [price(h), price(d), price(a)]
        elif lab == 'Total Goals' or lab == 'Total Corners' or lab == 'Total Cards':
            pre = {'Total Goals': 'ou', 'Total Corners': 'co', 'Total Cards': 'yc'}[lab]
            ov = next((o for o in outs if o.get('label') in ('Über', 'Over')), None); un = next((o for o in outs if o.get('label') in ('Unter', 'Under')), None)
            if ov and un and ov.get('line') is not None:
                L = ov['line'] / 1000.0
                if is_half(L) and not float(L).is_integer():
                    put(f'{pre}:{fmt(L)}:o', price(ov)); put(f'{pre}:{fmt(L)}:u', price(un))
        elif lab == 'Both Teams To Score':
            put('btts:y', price(by['Ja']) if 'Ja' in by else None); put('btts:n', price(by['Nein']) if 'Nein' in by else None)
        elif lab == 'Double Chance':
            for k in ('1X', 'X2', '12'):
                if k in by: put(f'dc:{k}', price(by[k]))
        elif lab.startswith('Total Goals by ') and ' - ' not in lab and '1st' not in lab and '2nd' not in lab:
            side = 'h' if lg.endswith(' von ' + hn) else 'a' if lg.endswith(' von ' + an) else None
            ov = next((o for o in outs if o.get('label') in ('Über', 'Over')), None); un = next((o for o in outs if o.get('label') in ('Unter', 'Under')), None)
            if side and ov and un and ov.get('line') is not None:
                L = ov['line'] / 1000.0
                if is_half(L) and not float(L).is_integer():
                    put(f'tt:{side}:{fmt(L)}:o', price(ov)); put(f'tt:{side}:{fmt(L)}:u', price(un))
        elif lab == 'Asian Handicap':
            ho = next((o for o in outs if o.get('participant') == hn), None); ao = next((o for o in outs if o.get('participant') == an), None)
            if ho and ao and ho.get('line') is not None:
                L = ho['line'] / 1000.0
                if is_half(L):
                    put(f'ah:h:{fmt(L)}', price(ho)); put(f'ah:a:{fmt(-L)}', price(ao))
    return x12, m

def parse_nfl(offers, hn, an):
    m = {}
    for b in offers:
        lab = (b.get('criterion') or {}).get('englishLabel') or ''
        outs = b.get('outcomes') or []
        if lab.startswith('Moneyline'):
            ho = next((o for o in outs if o.get('participant') == hn), None); ao = next((o for o in outs if o.get('participant') == an), None)
            if ho and ao:
                if price(ho): m['ml:h'] = price(ho)
                if price(ao): m['ml:a'] = price(ao)
        elif lab.startswith('Point Spread'):
            ho = next((o for o in outs if o.get('participant') == hn), None); ao = next((o for o in outs if o.get('participant') == an), None)
            if ho and ao and ho.get('line') is not None and price(ho) and price(ao):
                L = ho['line'] / 1000.0
                if is_half(L):
                    m[f'ah:h:{fmt(L)}'] = price(ho); m[f'ah:a:{fmt(-L)}'] = price(ao)
        elif lab.startswith('Total Points') and 'Team' not in lab:
            ov = next((o for o in outs if o.get('label') in ('Über', 'Over')), None); un = next((o for o in outs if o.get('label') in ('Unter', 'Under')), None)
            if ov and un and ov.get('line') is not None and price(ov) and price(un):
                L = ov['line'] / 1000.0
                if is_half(L):
                    m[f'ou:{fmt(L)}:o'] = price(ov); m[f'ou:{fmt(L)}:u'] = price(un)
    return m

def berlin(iso):
    dt = datetime.datetime.fromisoformat(iso.replace('Z', '+00:00')).astimezone(BER)
    return dt.strftime('%Y-%m-%d %H:%M'), dt.strftime('%Y-%m-%d'), dt

def main():
    prev = None
    try: prev = json.load(open(OUT))
    except Exception: pass
    try:
        fixtures = json.load(open(W + '/fixtures.json'))
    except Exception as e:
        print('odds_kambi: fixtures.json fehlt, alter Stand bleibt:', e); return 0
    fixidx = build_fix_index(fixtures)
    snap = {}
    try: snap = json.load(open(DATA + '/snapshot.json'))
    except Exception: pass
    nfl_names = snap.get('NFL_NAMES') or {}; nfl_by = {v: k for k, v in nfl_names.items()}; nfl_idx = build_index(list(nfl_names.values())) if nfl_names else []
    nfl_fix = [{'ts': f[0], 'day': f[0][:10], 'a': f[1], 'h': f[2]} for f in (snap.get('NFL_FIX') or [])]
    now = datetime.datetime.now(BER); horizon = now + datetime.timedelta(hours=HORIZON_H)
    errors = []; lists = 0; todo = []; unmatched = []; listed = 0
    comps = [c for c in PATHS if c in fixidx]
    for comp in comps:
        d, err = curl_json(f'{BASE}/listView/football/{PATHS[comp]}.json?{Q}&useCombined=true')
        time.sleep(0.2)
        if err or not isinstance(d, dict): errors.append(f'{comp}: {err}'); continue
        lists += 1
        for e in d.get('events') or []:
            ev = e.get('event') or {}
            if ev.get('state') != 'NOT_STARTED' or not ev.get('start'): continue
            listed += 1
            ts, day, dt = berlin(ev['start'])
            fx = match_fixture(fixidx, comp, ev.get('homeName') or '', ev.get('awayName') or '', day)
            if not fx:
                unmatched.append((comp, ev.get('homeName'), ev.get('awayName'), day)); continue
            x12, m = parse_fb(e.get('betOffers') or [], ev.get('homeName'), ev.get('awayName'))
            todo.append({'id': ev['id'], 'fx': fx, 'dt': dt, 'x12': x12, 'm': m, 'hn': ev.get('homeName'), 'an': ev.get('awayName')})
    # NFL
    nfl_out = {}
    if nfl_idx:
        d, err = curl_json(f'{BASE}/listView/american_football/nfl.json?{Q}&useCombined=true'); time.sleep(0.2)
        if err or not isinstance(d, dict): errors.append(f'NFL: {err}')
        else:
            lists += 1
            for e in d.get('events') or []:
                ev = e.get('event') or {}
                if ev.get('state') != 'NOT_STARTED' or not ev.get('start'): continue
                ts, day, dt = berlin(ev['start'])
                mh, _ = match_name(nfl_idx, ev.get('homeName') or ''); ma, _ = match_name(nfl_idx, ev.get('awayName') or '')
                hab, aab = nfl_by.get(mh), nfl_by.get(ma)
                if not hab or not aab: unmatched.append(('NFL', ev.get('homeName'), ev.get('awayName'), day)); continue
                from odds_names import day_diff
                fx = next((x for x in nfl_fix if x['h'] == hab and x['a'] == aab and day_diff(x['day'], day) <= 1), None)
                if not fx: continue
                m = parse_nfl(e.get('betOffers') or [], ev.get('homeName'), ev.get('awayName'))
                d2, err2 = curl_json(f"{BASE}/betoffer/event/{ev['id']}.json?{Q}"); time.sleep(0.25)
                if d2 and not err2:
                    m.update(parse_nfl(d2.get('betOffers') or [], ev.get('homeName'), ev.get('awayName')))
                if m: nfl_out[f"{fx['ts']}|{hab}|{aab}"] = {'h': hab, 'a': aab, 'ts': fx['ts'], 'src': SRC, 'm': m}
    # Details für Fußballspiele in den nächsten Tagen (ältere zuerst)
    todo.sort(key=lambda x: x['dt'])
    det = 0; fb = {}
    for t in todo:
        fx = t['fx']; m = dict(t['m']); x12 = t['x12']
        if t['dt'] <= horizon and t['dt'] > now and det < MAXDET:
            d, err = curl_json(f"{BASE}/betoffer/event/{t['id']}.json?{Q}"); time.sleep(0.25); det += 1
            if d and not err:
                x2, m2 = parse_fb(d.get('betOffers') or [], t['hn'], t['an'])
                if x2 and not x12: x12 = x2
                m.update(m2)
            elif err: errors.append(f"event {t['id']}: {err}")
        if x12 or m:
            fb[f"{fx['ts']}|{fx['hk']}|{fx['ak']}"] = {'h': fx['h'], 'a': fx['a'], 'lg': fx['comp'], 'ts': fx['ts'], 'src': SRC, 'x12': x12, 'm': m}
    if lists == 0 and prev:
        print('odds_kambi: keine Liste erreichbar, alter Stand bleibt.', '; '.join(errors)[:200]); return 0
    out = {'generatedAt': now.isoformat(timespec='seconds'), 'source': SRC, 'lists': lists, 'comps': len(comps), 'listed': listed, 'details': det, 'extraQuotes': sum(len(v['m']) for v in fb.values()) + sum(len(v['m']) for v in nfl_out.values()),
           'fbN': len(fb), 'nflN': len(nfl_out), 'unmatchedN': len(unmatched), 'unmatched': unmatched[:30], 'errors': errors[:20], 'fb': fb, 'nfl': nfl_out}
    os.makedirs(W, exist_ok=True); tmp = OUT + '.tmp'; json.dump(out, open(tmp, 'w'), ensure_ascii=False); os.replace(tmp, OUT)
    nm = sum(len(v['m']) for v in fb.values())
    print(f"Unibet/Kambi: {lists} Listen, {len(fb)} Fußball- und {len(nfl_out)} NFL-Spiele zugeordnet, {det} Detail-Abrufe, {nm} Zusatzquoten, {len(unmatched)} ohne Zuordnung, Fehler {len(errors)}")
    return 0

if __name__ == '__main__':
    try: sys.exit(main())
    except Exception:
        traceback.print_exc(); print('odds_kambi: unerwarteter Fehler, Pipeline geht weiter (alter Stand bleibt)'); sys.exit(0)
