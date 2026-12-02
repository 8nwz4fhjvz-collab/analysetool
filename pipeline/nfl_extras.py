#!/usr/bin/env python3
"""NFL-Zusatzdaten: Wetter (Open-Meteo, Freiluft-Spiele der naechsten 7 Tage) und Verletzungsmeldungen (ESPN).
Wetter nur, wenn Stadt+Bundesstaat eindeutig geocodiert werden (Bundesstaat muss uebereinstimmen) und das Dach laut nflverse offen/Freiluft ist.
Schreibt work/nfl_wx.json ({'ts|HEIM': [wind_mph, temp_f, regen_0_2, niederschlag_mm_h, quelle_stunde]}), work/nfl_inj.json ({'TEAM': text}), work/extras_log.json."""
import json, os, subprocess, datetime, urllib.parse, collections
from zoneinfo import ZoneInfo
BER = ZoneInfo('Europe/Berlin'); UTC = ZoneInfo('UTC')
ROOT = os.path.dirname(os.path.abspath(__file__)); RAW = ROOT + '/data/raw'; W = ROOT + '/work'
NOW = datetime.datetime.now(BER); log = dict(weather=[], skipped=[], fetched=NOW.strftime('%Y-%m-%d %H:%M'))
ST = {'AL':'Alabama','AZ':'Arizona','AR':'Arkansas','CA':'California','CO':'Colorado','CT':'Connecticut','DE':'Delaware','FL':'Florida','GA':'Georgia','IL':'Illinois','IN':'Indiana','IA':'Iowa','KS':'Kansas','KY':'Kentucky','LA':'Louisiana','MD':'Maryland','MA':'Massachusetts','MI':'Michigan','MN':'Minnesota','MO':'Missouri','NV':'Nevada','NJ':'New Jersey','NY':'New York','NC':'North Carolina','OH':'Ohio','OR':'Oregon','PA':'Pennsylvania','SC':'South Carolina','TN':'Tennessee','TX':'Texas','UT':'Utah','VA':'Virginia','WA':'Washington','WI':'Wisconsin','DC':'District of Columbia'}
def get(url):
    for _ in range(3):
        r = subprocess.run(['curl', '-sS', '-L', '--compressed', '-m', '40', url], capture_output=True, text=True)
        try: return json.loads(r.stdout)
        except Exception: pass
    return None
fix = json.load(open(W + '/nfl_fix.json')); ex = json.load(open(W + '/nfl_extra.json'))
wx = {}; geo = {}
for t, away, home, mk, tot, ra, rh, roof, div, *_ in fix:
    key = f'{t}|{home}'; info = ex['espn_info'].get(f'{home}|{away}')
    if roof in ('dome', 'closed'): log['skipped'].append([key, 'Dach geschlossen/Dome']); continue
    if roof not in ('outdoors',): log['skipped'].append([key, 'Dachstatus unbekannt (verschliessbares Dach)']); continue
    if not info or not info.get('city') or info.get('state') not in ST: log['skipped'].append([key, 'Venue/Stadt nicht ermittelbar']); continue
    ck = (info['city'], info['state'])
    if ck not in geo:
        g = get('https://geocoding-api.open-meteo.com/v1/search?name=%s&count=10&language=en&format=json&countryCode=US' % urllib.parse.quote(info['city']))
        c = [x for x in (g or {}).get('results', []) if x.get('admin1') == ST[info['state']]]
        geo[ck] = max(c, key=lambda x: x.get('population') or 0) if c else None
    gg = geo[ck]
    if not gg: log['skipped'].append([key, f"Geocoding ohne eindeutigen Treffer ({info['city']}, {info['state']})"]); continue
    f = get('https://api.open-meteo.com/v1/forecast?latitude=%s&longitude=%s&hourly=temperature_2m,wind_speed_10m,precipitation,snowfall&temperature_unit=fahrenheit&wind_speed_unit=mph&timezone=UTC&forecast_days=10' % (gg['latitude'], gg['longitude']))
    if not f or 'hourly' not in f: log['skipped'].append([key, 'Open-Meteo ohne Daten']); continue
    ko = datetime.datetime.strptime(t, '%Y-%m-%d %H:%M').replace(tzinfo=BER).astimezone(UTC)
    hrs = [datetime.datetime.strptime(x, '%Y-%m-%dT%H:%M').replace(tzinfo=UTC) for x in f['hourly']['time']]
    idx = [i for i, h in enumerate(hrs) if ko - datetime.timedelta(minutes=30) <= h < ko + datetime.timedelta(hours=3, minutes=30)]
    if len(idx) < 3: log['skipped'].append([key, 'Anstoss ausserhalb des Vorhersagefensters']); continue
    H = f['hourly']; m = lambda k: sum(H[k][i] or 0 for i in idx) / len(idx)
    wind, temp, pr, sn = m('wind_speed_10m'), m('temperature_2m'), m('precipitation'), m('snowfall')
    rain = 2 if (pr > 2.0 or sn >= 0.5) else 1 if pr >= 0.2 else 0
    wx[key] = [round(wind), round(temp), rain, round(pr, 1)]
    log['weather'].append(dict(game=key, place=f"{info['city']}, {info['state']} -> {gg['name']} ({gg['latitude']:.2f},{gg['longitude']:.2f})", wind_mph=round(wind, 1), temp_f=round(temp, 1), precip_mm_h=round(pr, 2), snow_cm_h=round(sn, 2), rain_code=rain, hours=len(idx), elevation=f.get('elevation')))
json.dump(wx, open(W + '/nfl_wx.json', 'w'))
# Verletzungen (ESPN): nur Teams mit Spiel im Fenster; Eintraege sind die 25 juengsten Meldungen je Team (keine vollstaendige Liste)
inj = {}
try:
    d = json.load(open(RAW + '/espn_nfl_injuries.json'))
    names = json.load(open(ROOT + '/nfl_names.json')); byname = {v: k for k, v in names.items()}
    teams = {x[1] for x in fix} | {x[2] for x in fix}
    for tm in d['injuries']:
        code = byname.get(tm['displayName'])
        if code not in teams: continue
        cnt = collections.Counter(); qb = []
        for i in tm['injuries']:
            s = i.get('status'); a = i.get('athlete', {}); pos = a.get('position'); pos = pos.get('abbreviation') if isinstance(pos, dict) else pos
            if s in ('Out', 'Doubtful', 'Questionable', 'Injured Reserve', 'Suspension'):
                cnt[s] += 1
                if pos == 'QB': qb.append(f"{a.get('displayName')} ({s})")
        parts = []
        if qb: parts.append('QB: ' + ', '.join(qb))
        parts.append(f"Out {cnt['Out']}, Doubtful {cnt['Doubtful']}, Questionable {cnt['Questionable']}, IR {cnt['Injured Reserve']}")
        inj[code] = '; '.join(parts)
    log['injuries_teams'] = len(inj); log['injuries_timestamp'] = d.get('timestamp')
except Exception as e: log['injuries_error'] = str(e)
json.dump(inj, open(W + '/nfl_inj.json', 'w'), ensure_ascii=False)
json.dump(log, open(W + '/extras_log.json', 'w'), ensure_ascii=False, indent=1)
print('Wetter fuer', len(wx), 'von', len(fix), 'Spielen; uebersprungen:', len(log['skipped']), '; Verletzungen fuer', len(inj), 'Teams')
for w in log['weather']: print(w['game'], w['place'], w['wind_mph'], 'mph', w['temp_f'], 'F', w['precip_mm_h'], 'mm/h rain', w['rain_code'])
for s in log['skipped']: print('skip', s)
print(json.dumps(inj, ensure_ascii=False)[:600])
