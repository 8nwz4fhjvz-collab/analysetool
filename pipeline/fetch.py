#!/usr/bin/env python3
"""Schritt 1: Rohdaten per curl holen. Gueltige neue Datei ersetzt die alte, sonst bleibt die alte (Fallback).
Schreibt work/fetch_log.json (Quelle, URL, Status, Abrufzeit Europe/Berlin)."""
import subprocess, json, os, sys, datetime, csv, io, time
from zoneinfo import ZoneInfo
BER = ZoneInfo('Europe/Berlin')
ROOT = os.path.dirname(os.path.abspath(__file__)); RAW = ROOT + '/data/raw'; os.makedirs(RAW + '/esp', exist_ok=True); os.makedirs(ROOT + '/work', exist_ok=True)
NOW = datetime.datetime.now(BER); log = []
def curl(url, out, kind, name, minlen=200):
    tmp = out + '.tmp'
    for attempt in range(3):
        r = subprocess.run(['curl', '-sS', '-L', '--compressed', '-m', '60', '-A', 'Mozilla/5.0 (analysetool-update)', '-o', tmp, '-w', '%{http_code}', url], capture_output=True, text=True)
        if r.stdout.strip() in ('200', '400', '404', '403'): break   # endgültig; 000/429/5xx/Zeitüberschreitung: Wiederholung mit Wartezeit
        if attempt < 2: time.sleep(3 * (attempt + 1))
    code = r.stdout.strip(); ok = False; note = ''
    try:
        if code == '200' and os.path.getsize(tmp) >= minlen:
            raw = open(tmp, 'rb').read()
            if kind == 'json': json.loads(raw)
            elif kind == 'csv':
                t = raw.decode('utf-8-sig', 'replace'); assert t.count('\n') > 3 and ',' in t.split('\n')[0]
            ok = True
        else: note = f'http {code} size {os.path.getsize(tmp) if os.path.exists(tmp) else 0} {r.stderr[:100]}'
    except Exception as e: note = 'invalid: ' + str(e)[:100]
    if ok: os.replace(tmp, out)
    elif os.path.exists(tmp): os.remove(tmp)
    log.append(dict(source=name, url=url, file=os.path.relpath(out, ROOT), ok=ok, kept_old=(not ok) and os.path.exists(out), note=note, fetched=NOW.strftime('%Y-%m-%d %H:%M') if ok else None, at=datetime.datetime.now(BER).strftime('%Y-%m-%d %H:%M:%S')))
    print(('OK  ' if ok else 'FAIL'), name, url.split('//')[1][:90], note, flush=True)
    return ok
y = NOW.year; mon = NOW.strftime('%Y%m')
# 1) OpenLigaDB: DFB-Pokal + 3 Ligen, Saison 2025 (=2025/26) und 2026 (=2026/27)
for lg in ('dfb', 'bl1', 'bl2', 'bl3'):
    for s in ('2025', '2026'):
        curl(f'https://api.openligadb.de/getmatchdata/{lg}/{s}', f'{RAW}/{lg}_{s}.json', 'json', 'OpenLigaDB', 1000)
# 2) football-data.co.uk: Saison-CSVs + Fixtures (Quoten)
FD = ['E0', 'E1', 'E2', 'E3', 'SC0', 'SP1', 'SP2', 'I1', 'I2', 'F1', 'F2', 'N1', 'B1', 'P1', 'T1', 'G1']
for lg in FD:
    for s in ('2526', '2627'):
        curl(f'https://www.football-data.co.uk/mmz4281/{s}/{lg}.csv', f'{RAW}/fd_{lg}_{s}.csv', 'csv', 'football-data.co.uk', 500)
for s in ('2526', '2627'):
    curl(f'https://www.football-data.co.uk/mmz4281/{s}/D1.csv', f'{RAW}/fd_D1_{s}.csv', 'csv', 'football-data.co.uk', 500)
# 2b) Historische Saisons nur für den Quoten-Backtest (Eröffnungs-/Schlusskurse); ändern sich nicht mehr, daher nur einmal laden
import os
for lg in FD + ['D1', 'D2']:
    for s in ('2324', '2425'):
        if not os.path.exists(f'{RAW}/fdbt_{lg}_{s}.csv'):
            curl(f'https://www.football-data.co.uk/mmz4281/{s}/{lg}.csv', f'{RAW}/fdbt_{lg}_{s}.csv', 'csv', 'football-data.co.uk (Historie Backtest)', 500)
curl('https://www.football-data.co.uk/fixtures.csv', f'{RAW}/fx.csv', 'csv', 'football-data.co.uk (fixtures/Quoten)', 200)
# 3) ESPN-Scoreboard Fussball: Ligen nur laufender + Vormonat, Pokale/Europa alle Monate der Saison
LG = ['eng.1', 'eng.2', 'eng.3', 'eng.4', 'sco.1', 'esp.1', 'esp.2', 'ita.1', 'ita.2', 'fra.1', 'fra.2', 'ned.1', 'bel.1', 'por.1', 'tur.1', 'gre.1', 'ger.1', 'ger.2']
CUP = ['eng.fa', 'eng.league_cup', 'esp.copa_del_rey', 'ita.coppa_italia', 'fra.coupe_de_france', 'uefa.champions', 'uefa.europa', 'uefa.europa.conf']
prev = (NOW.replace(day=1) - datetime.timedelta(days=1)).strftime('%Y%m'); nxt = (NOW.replace(day=28) + datetime.timedelta(days=8)).strftime('%Y%m')
months = ['202508', '202509', '202510', '202511', '202512', '202601', '202602', '202603', '202604', '202605', '202608', '202609', '202610', '202611', '202612', '202701', '202702', '202703', '202704', '202705']
for s in LG:
    for m in sorted({prev, mon, nxt}):
        curl(f'https://site.api.espn.com/apis/site/v2/sports/soccer/{s}/scoreboard?dates={m}&limit=500', f'{RAW}/esp/{s}_{m}.json', 'json', 'ESPN Scoreboard', 40)
for s in CUP:
    for m in months:
        if m > max(mon, nxt): continue
        if m < '202508' : continue
        # alte Monate nur holen, wenn Datei fehlt oder Monat >= Vormonat (spart Abrufe)
        f = f'{RAW}/esp/{s}_{m}.json'
        if os.path.exists(f) and m < prev: continue
        curl(f'https://site.api.espn.com/apis/site/v2/sports/soccer/{s}/scoreboard?dates={m}&limit=500', f, 'json', 'ESPN Scoreboard', 40)
# 4) NFL: nflverse games.csv, ESPN Scoreboard + Injuries
curl('https://raw.githubusercontent.com/nflverse/nfldata/master/data/games.csv', f'{RAW}/games.csv', 'csv', 'nflverse (nfldata games.csv)', 100000)
# ESPN NFL-Scoreboard je Woche (Datumsbereiche liefern 400): aktuelle Woche = erste Woche mit offenem Spiel im nflverse-Plan
try:
    G = list(csv.DictReader(open(f'{RAW}/games.csv', encoding='utf-8')))
    season = max(int(g['season']) for g in G if g['gameday'] <= (NOW + datetime.timedelta(days=60)).strftime('%Y-%m-%d'))
    open_w = sorted({int(g['week']) for g in G if int(g['season']) == season and g['game_type'] == 'REG' and g['home_score'] == ''})
    w0 = open_w[0] if open_w else 18
    # Teamvergleich (Anzeige): Wochenstatistik je Team und Play-by-Play der laufenden Saison (nflverse-data Releases)
    curl(f'https://github.com/nflverse/nflverse-data/releases/download/stats_team/stats_team_week_{season}.csv', f'{RAW}/nfl_stats_week.csv', 'csv', 'nflverse stats_team_week', 5000)
    curl(f'https://github.com/nflverse/nflverse-data/releases/download/pbp/play_by_play_{season}.csv.gz', f'{RAW}/nfl_pbp.csv.gz', 'bin', 'nflverse play_by_play', 200000)
    for w in (w0 - 1, w0, w0 + 1):
        if 1 <= w <= 18: curl(f'https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard?dates={season}&seasontype=2&week={w}', f'{RAW}/espn_nfl_scoreboard_w{w}.json', 'json', 'ESPN NFL Scoreboard', 200)
    # Playoffs (seasontype 3), falls schon im Plan
    if any(g['game_type'] != 'REG' and int(g['season']) == season and g['home_score'] == '' for g in G):
        curl(f'https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard?dates={season}&seasontype=3', f'{RAW}/espn_nfl_scoreboard_post.json', 'json', 'ESPN NFL Scoreboard (Playoffs)', 200)
except Exception as e: print('NFL-Scoreboard uebersprungen:', e)
curl('https://site.api.espn.com/apis/site/v2/sports/football/nfl/injuries', f'{RAW}/espn_nfl_injuries.json', 'json', 'ESPN NFL Injuries', 200)
json.dump(dict(run=NOW.strftime('%Y-%m-%d %H:%M'), items=log), open(ROOT + '/work/fetch_log.json', 'w'), ensure_ascii=False, indent=1)
print('ok', sum(1 for l in log if l['ok']), 'fail', sum(1 for l in log if not l['ok']))
