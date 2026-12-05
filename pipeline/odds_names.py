#!/usr/bin/env python3
"""Name- und Liga-Abgleich fuer Buchmacherquoten (Bovada, football-data D1/D2). Rein, ohne Netz."""
import re, unicodedata

LG_PATH = {
    '1. Bundesliga': 'BL1', '2. Bundesliga': 'BL2', '3. Liga': 'BL3',
    'Premier League': 'E0', 'Championship': 'E1', 'League One': 'E2', 'League Two': 'E3',
    'Scottish Premiership': 'SC0', 'Premiership': 'SC0', 'cinch Premiership': 'SC0',
    'La Liga': 'SP1', 'LaLiga': 'SP1', 'LaLiga 2': 'SP2', 'La Liga 2': 'SP2', 'Segunda División': 'SP2',
    'Serie A': 'I1', 'Serie B': 'I2', 'Ligue 1': 'F1', 'Ligue 2': 'F2', 'Eredivisie': 'N1',
    'Belgian Pro League': 'B1', 'Pro League': 'B1', 'Jupiler Pro League': 'B1', 'Jupiler League': 'B1',
    'Primeira Liga': 'P1', 'Liga Portugal': 'P1', 'Super Lig': 'T1', 'Süper Lig': 'T1',
    'Super League': 'G1', 'Greek Super League': 'G1', 'FA Cup': 'FA',
}
# football-data Div -> Modell-Liga
FD_DIV = {'D1': 'BL1', 'D2': 'BL2', 'E0': 'E0', 'E1': 'E1', 'E2': 'E2', 'E3': 'E3', 'SC0': 'SC0',
          'SP1': 'SP1', 'SP2': 'SP2', 'I1': 'I1', 'I2': 'I2', 'F1': 'F1', 'F2': 'F2', 'N1': 'N1',
          'B1': 'B1', 'P1': 'P1', 'T1': 'T1', 'G1': 'G1'}
STOP = set('fc cf sv sc vfl vfb tsv tsg 1 04 07 05 98 96 1846 1899 08 09 dsc the afc club de die den calcio us as ac asd sad'.split())

def fold(s):
    s = str(s or '').replace('ß', 'ss').replace('ẞ', 'ss').lower()
    return unicodedata.normalize('NFKD', s).encode('ascii', 'ignore').decode()

# Aliase in gefalteter Form (beide Seiten). Längere zuerst beim Ersetzen nicht nötig, wir ersetzen nur ganze Namen.
ALIASES = {fold(k): fold(v) for k, v in {
    'bayern munich': 'bayern', 'fc bayern munchen': 'bayern', 'bayern munchen': 'bayern',
    'wolverhampton wanderers': 'wolves', 'wolverhampton': 'wolves',
    'queens park rangers': 'qpr', 'west bromwich albion': 'west brom',
    'manchester united': 'man united', 'manchester utd': 'man united', 'man utd': 'man united',
    'manchester city': 'man city', 'tottenham hotspur': 'tottenham', 'spurs': 'tottenham',
    'nottingham forest': "nott'm forest", 'brighton hove albion': 'brighton',
    'leicester city': 'leicester', 'newcastle united': 'newcastle',
    'west ham united': 'west ham', 'leeds united': 'leeds', 'ipswich town': 'ipswich',
    'sheffield wednesday': 'sheffield wed', 'sheffield united': 'sheffield united',
    'inter milan': 'inter', 'internazionale': 'inter', 'ac milan': 'milan',
    'athletic bilbao': 'ath bilbao', 'athletic club': 'ath bilbao', 'atletico madrid': 'ath madrid',
    'atletico de madrid': 'ath madrid', 'ath madrid': 'ath madrid', 'ath bilbao': 'ath bilbao', 'deportivo la coruna': 'la coruna', 'deportivo': 'la coruna',
    'rceltic': 'celtic', 'celta de vigo': 'celta', 'rcel celta': 'celta',
    'espanyol barcelona': 'espanol', 'espanyol': 'espanol', 'rcd espanyol': 'espanol',
    'real sociedad': 'sociedad', 'real betis': 'betis',
    'paris saint germain': 'paris sg', 'paris sg': 'paris sg', 'psg': 'paris sg',
    'olympique marseille': 'marseille', 'olympique lyonnais': 'lyon',
    'borussia monchengladbach': 'gladbach', "m'gladbach": 'gladbach', 'gladbach': 'gladbach',
    'bayer 04 leverkusen': 'leverkusen', 'bayer leverkusen': 'leverkusen',
    '1 fc koln': 'koln', 'fc koln': 'koln', 'cologne': 'koln',
    '1 fsv mainz 05': 'mainz', 'mainz 05': 'mainz',
    '1 fc union berlin': 'union berlin', 'tsg 1899 hoffenheim': 'hoffenheim', 'tsg hoffenheim': 'hoffenheim',
    'hoffenheim (r)': 'hoffenheim ii', 'tsg 1899 hoffenheim ii': 'hoffenheim ii',
    'sv 07 elversberg': 'elversberg', 'sc paderborn 07': 'paderborn',
    'fc schalke 04': 'schalke', 'schalke 04': 'schalke',
    'sv werder bremen': 'werder bremen', 'sc freiburg': 'freiburg', 'fc augsburg': 'augsburg',
    'sv wehen wiesbaden': 'wehen wiesbaden', 'wehen wiesbaden': 'wehen wiesbaden',
    'preussen munster': 'preussen munster', '1 fc saarbrucken': 'saarbrucken',
    '1 fc nurnberg': 'nurnberg', 'fc nurnberg': 'nurnberg',
    '1 fc heidenheim 1846': 'heidenheim', 'sv darmstadt 98': 'darmstadt',
    'vfl wolfsburg': 'wolfsburg', '1 fc magdeburg': 'magdeburg', 'fc st pauli': 'st pauli',
    'dsc arminia bielefeld': 'arminia bielefeld', '1 fc kaiserslautern': 'kaiserslautern',
    'goztepe': 'goztep', 'goztep': 'goztep', 'istanbul basaksehir': 'buyuksehyr', 'basaksehir': 'buyuksehyr',
    'gaziantep fk': 'gaziantep', 'kasimpasa': 'kasimpasa',
    'stade lavallois': 'laval', 'usl dunkerque': 'dunkerque', 'red star fc': 'red star',
    'levadiakos': 'levadeiakos', 'panaitolikos': 'panetolikos',
    'blackburn rovers': 'blackburn', 'norwich city': 'norwich', 'swansea city': 'swansea',
    'charlton athletic': 'charlton', 'birmingham city': 'birmingham', 'lincoln city': 'lincoln',
    'preston north end': 'preston', 'bolton wanderers': 'bolton', 'cardiff city': 'cardiff',
    'hull city': 'hull', 'coventry city': 'coventry', 'oxford united': 'oxford',
    'plymouth argyle': 'plymouth', 'wigan athletic': 'wigan',
}.items()}

def tokens(s):
    s = ALIASES.get(fold(s), fold(s))
    s = re.sub(r'[^a-z0-9]+', ' ', s)
    return [t for t in s.split() if t and t not in STOP]

def keyish(s):
    return ' '.join(tokens(s))

def build_index(names):
    return [(n, keyish(n), set(tokens(n))) for n in names]

def match_name(index, name):
    """Beste Zuordnung eines Buchmacher-Namens zu Modellnamen. Rückgabe (name, score) oder (None, 0)."""
    if not index or not name: return None, 0
    k, ks = keyish(name), set(tokens(name))
    for n, kk, st in index:
        if kk == k: return n, 1.0
    best = []
    for n, kk, st in index:
        if not ks or not st: continue
        inter = len(ks & st)
        if not inter: continue
        shorter, longer = (ks, st) if len(ks) <= len(st) else (st, ks)
        score = inter / len(ks | st)
        if shorter <= longer: score = max(score, 0.82 + 0.18 * inter / len(longer))
        best.append((score, n))
    best.sort(reverse=True)
    if not best: return None, 0
    if best[0][0] >= 0.6 and (len(best) == 1 or best[0][0] - best[1][0] >= 0.12):
        return best[0][1], best[0][0]
    return None, best[0][0]


def build_fix_index(fixtures):
    """fixtures: Liste [ts, comp, hkey, akey, ...] -> {comp: [{'ts','day','h','a','hk','ak'}]} mit reinen Teamnamen."""
    out = {}
    for f in fixtures:
        nm = lambda k: k.split('|', 1)[1] if '|' in k else k
        out.setdefault(f[1], []).append({'ts': f[0], 'day': f[0][:10], 'h': nm(f[2]), 'a': nm(f[3]), 'hk': f[2], 'ak': f[3], 'comp': f[1]})
    return out

def day_diff(a, b):
    import datetime
    return abs((datetime.date.fromisoformat(a) - datetime.date.fromisoformat(b)).days)

def match_fixture(fixidx, comp, home, away, day):
    """Findet das Modellspiel einer Liga/eines Wettbewerbs zu Buchmachernamen und Berliner Datum (+-1 Tag). Rückgabe Fixture-Dict oder None."""
    rows = [x for x in fixidx.get(comp, []) if day_diff(x['day'], day) <= 1]
    if not rows: return None
    names = {}
    for x in rows:
        names[x['h']] = 1; names[x['a']] = 1
    idx = build_index(list(names))
    mh, _ = match_name(idx, home)
    ma, _ = match_name(idx, away)
    if not mh or not ma: return None
    for x in rows:
        if x['h'] == mh and x['a'] == ma: return x
    return None
