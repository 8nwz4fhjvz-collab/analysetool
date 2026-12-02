#!/usr/bin/env python3
"""Erzeugt out/data_block.txt (eingebetteter Datenblock der Page) und out/meta.json aus work/*.json."""
def fc(x): return f'{x:.2f}'.replace('.', ',')
import json, csv, re, datetime, os, glob
from zoneinfo import ZoneInfo
BER = ZoneInfo('Europe/Berlin')
ROOT = os.path.dirname(os.path.abspath(__file__)); W = ROOT + '/work'; RAW = ROOT + '/data/raw'; OUT = ROOT + '/out'; os.makedirs(OUT, exist_ok=True)
NOW = datetime.datetime.now(BER); de = lambda d: d.strftime('%d.%m.%Y')
fits = json.load(open(W + '/fits.json')); off = json.load(open(W + '/off.json')); fx = json.load(open(W + '/fixtures.json')); nf = json.load(open(W + '/nfl_fix.json'))
alive = json.load(open(W + '/dfb_alive.json')); nex = json.load(open(W + '/nfl_extra.json')); elo = json.load(open(W + '/nfl_elo.json'))
wx = json.load(open(W + '/nfl_wx.json')); inj = json.load(open(W + '/nfl_inj.json')); flog = json.load(open(W + '/fetch_log.json')); dif = json.load(open(W + '/diff.json')); last = json.load(open(ROOT + '/data/last_run.json')); xlog = json.load(open(W + '/extras_log.json'))
ORDER = ['BL1', 'BL2', 'BL3', 'E0', 'E1', 'E2', 'E3', 'SC0', 'SP1', 'SP2', 'I1', 'I2', 'F1', 'F2', 'N1', 'B1', 'P1', 'T1', 'G1']
GROUPS = {'AM': 'Verein ohne Rating (DFB-Pokal, unterklassig)', 'OU': 'Verein ohne Rating (Europapokal)', 'AE': 'Verein ohne Rating (England, Pokal)', 'AS': 'Verein ohne Rating (Spanien, Pokal)', 'AI': 'Verein ohne Rating (Italien, Pokal)', 'AF': 'Verein ohne Rating (Frankreich, Pokal)'}
lgs = []
for k in ORDER:
    l = fits['leagues'][k]; o = off['off'][k]
    lgs.append(dict(k=k, n=l['name'], b=l['base'], h=l['hf'], r=l['rho'], N=l['n'], last=l['last'], off=o['d'], se=o['se'], on=o['n']))
for k, n in GROUPS.items():
    o = off['off'][k]; lgs.append(dict(k=k, n=n, b=0, h=0, r=-0.05, N=0, last='', off=o['d'], se=o['se'], on=o['n'], g=True))
T = []
for k in ORDER:
    for t in sorted(fits['leagues'][k]['teams'], key=lambda t: t['n']): T.append([k, t['n'], t['a'], t['d'], t['g']])
for k, n in GROUPS.items(): T.append([k, 'Sonstiger Verein (kein Rating)', 1, 1, 0])
J = lambda x: json.dumps(x, ensure_ascii=False, separators=(',', ':'))
cmp = {k: dict(b=off[k]['b'], h=off[k]['h'], n=off[k]['n']) for k in ('u', 'd', 'k')}
NAMES = json.load(open(ROOT + '/nfl_names.json'))
# --- Beispiel-Daten Fit-Tab (football-data) ---
def exrows(lg):
    rows = []
    for f in (f'{RAW}/fd_{lg}_2526.csv', f'{RAW}/fd_{lg}_2627.csv'):
        for r in csv.DictReader(open(f, encoding='utf-8-sig', errors='replace')):
            if r.get('FTHG') in (None, '') or not r.get('HomeTeam'): continue
            d, m, y = r['Date'].split('/'); y = int(y); y = 2000 + y if y < 100 else y
            rows.append((datetime.date(y, int(m), int(d)), r['HomeTeam'], r['AwayTeam'], int(r['FTHG']), int(r['FTAG'])))
    teams = sorted({r[1] for r in rows} | {r[2] for r in rows}); ix = {t: i for i, t in enumerate(teams)}; b = datetime.date(2025, 8, 1)
    rows.sort(key=lambda r: r[0])
    return '|'.join(teams), ';'.join(f'{(r[0]-b).days},{ix[r[1]]},{ix[r[2]]},{r[3]},{r[4]}' for r in rows), max(r[0] for r in rows)
PLT, PLR, PLlast = exrows('E0'); BLT, BLR, BLlast = exrows('D1')
# --- BL_UP (naechster Bundesliga-Spieltag aus OpenLigaDB; Namen auf football-data-Namen der Beispieldaten abgebildet) ---
bl_up = []; bl_dates = []; bl_md = None
BLN = json.load(open(ROOT + '/bl_names.json'))
try:
    ol = json.load(open(RAW + '/bl1_2026.json')); opn = [m for m in ol if not m['matchIsFinished']]
    bl_md = min(m['group']['groupOrderID'] for m in opn)
    for m in sorted([m for m in opn if m['group']['groupOrderID'] == bl_md], key=lambda m: m['matchDateTime']):
        h, a = m['team1']['teamName'].strip(), m['team2']['teamName'].strip()
        if h in BLN and a in BLN: bl_up.append(BLN[h] + ',' + BLN[a]); bl_dates.append(datetime.date.fromisoformat(m['matchDateTime'][:10]))
        else: print('BL_UP: Name nicht in bl_names.json:', h, a)
except Exception as e: print('BL_UP Fehler', e)
BLUP = ';'.join(bl_up)
rng = lambda ds: (f"{min(ds).strftime('%d.')}–{max(ds).strftime('%d.%m.%Y')}" if ds else '')
BL_UP_H = 'Bundesliga' + (f', {bl_md}. Spieltag' if bl_md else '') + (f' ({rng(bl_dates)})' if bl_dates else '')
nfl_rows = open(W + '/nfl_rows.txt').read(); nfl_up = open(W + '/nfl_up.txt').read()
nfl_start = ','.join(f'{k}:{v}' for k, v in sorted(json.load(open(ROOT + '/nfl_start.json')).items()))
nfl_pre = ' '.join(f"{t}:{elo[t]}:{nex['ppg'][t][0]}:{nex['ppg'][t][1]}:{nex['ppg'][t][2]}" for t in sorted(elo))
bl_day = int(datetime.datetime.combine(min(bl_dates) if bl_dates else NOW.date(), datetime.time(), tzinfo=datetime.timezone.utc).timestamp() // 86400)
first_nfl = min([x[0][:10] for x in nf]) if nf else NOW.strftime('%Y-%m-%d')
nfl_day = int(datetime.datetime.strptime(first_nfl, '%Y-%m-%d').replace(tzinfo=datetime.timezone.utc).timestamp() // 86400) - 1  # US-Datum des ersten Spiels (Anstoss steht in MEZ)
nfl_wk = (f"{'Woche ' + str(nex['week'])}" if nex.get('gtype') == 'REG' else f"{nex.get('gtype')} (Woche {nex.get('week')})") if nex.get('week') else 'Spielplan'
dates_all = [x[0][:10] for x in fx] + [x[0][:10] for x in nf]
span_a, span_b = (min(dates_all), max(dates_all)) if dates_all else ('', '')
fmt = lambda s: datetime.datetime.strptime(s, '%Y-%m-%d').strftime('%d.%m.%Y')
stand_d = de(NOW); stand_t = NOW.strftime('%d.%m.%Y, %H:%M') + ' Uhr (' + ('MESZ' if NOW.dst() else 'MEZ') + ')'
last_res = max(l['last'] for l in lgs if l.get('last'))
# --- Quellentabelle: je Quelle Abrufzeit (Berlin) und Datenstand ---
def src_time(name):
    ts = [i['at'] for i in flog['items'] if i['source'].startswith(name) and i['ok']]
    return (min(ts)[8:10] + '.' + min(ts)[5:7] + '. ' + min(ts)[11:16] + '–' + max(ts)[11:16]) if ts else 'nicht abgerufen (alte Daten)'
failed = [i for i in flog['items'] if not i['ok']]
ol_last = max([m['matchDateTime'][:10] for f in glob.glob(RAW + '/bl?_2026.json') + [RAW + '/dfb_2026.json'] for m in json.load(open(f)) if m['matchIsFinished']] or [''])
SRC = [
 ['football-data.co.uk (CSV, 2025/26 + 2026/27, 16 Ligen; fixtures.csv mit Quoten)', 'Teamwerte und Ligaschnitte (Dixon-Coles), Marktquoten, Beispiel-Daten Bundesliga/Premier League', f"Abruf {src_time('football-data')} MEZ, Spiele bis {fmt(last_res)}"],
 ['ESPN Scoreboard (Fußball, inoffiziell)', 'Spielplan Europa/Ligen/Pokale, Pokal- und Europapokal-Ergebnisse (Ligenstärken), Liga-Ergebnisse, die football-data noch nicht hat', f"Abruf {src_time('ESPN Scoreboard')} MEZ"],
 ['OpenLigaDB', 'Spielplan und Ergebnisse DFB-Pokal, 1./2./3. Liga', f"Abruf {src_time('OpenLigaDB')} MEZ, Ergebnisse bis {fmt(ol_last) if ol_last else '–'}"],
 ['nflverse/nfldata games.csv', 'NFL-Ergebnisse, Spielplan, Marktlinien, Rest/Dach/Division, Elo', f"Abruf {src_time('nflverse')} MEZ, Ergebnisse bis {fmt(nex['last_result'])}"],
 ['ESPN NFL (Scoreboard, Injuries)', 'Spielorte (Wetter-Zuordnung), Ergebnis-Abgleich, Verletzungsmeldungen (nur Info, nicht im Modell)', f"Abruf {src_time('ESPN NFL')} MEZ"],
 ['Open-Meteo (Forecast, Geocoding)', f"Wetterprognose für {len(wx)} Freiluft-Spiele der NFL (Wind, Temperatur, Niederschlag zum Anstoß)", f"Abruf {xlog['fetched'][8:10]}.{xlog['fetched'][5:7]}. {xlog['fetched'][11:16]} MEZ"],
]

# --- Hinweise zum Lauf (Methodik & Daten) ---
today_iso = NOW.strftime('%Y-%m-%d'); n_today = sum(1 for x in fx if x[0][:10] == today_iso) + sum(1 for x in nf if x[0][:10] == today_iso)
bykeys = ', '.join(f'{k} {v}' for k, v in sorted(dif['by'].items(), key=lambda kv: -kv[1]))
ex_txt = '; '.join(dif['examples'][:12])
notes = [
 f"Lauf vom {stand_t}. Seit dem vorigen Lauf ({last['stand_t']}) gibt es {dif['new_results']} neue Ergebnisse" + (f" ({bykeys})" if dif['new_results'] else '') + ". " + ('Beispiele: ' + ex_txt + '.' if dif['new_results'] else ''),
 f"Davon {fits.get('extra_from_espn', 0)} Liga-Ergebnisse, die football-data.co.uk noch nicht hatte (die CSVs hinken etwa einen Tag hinterher) und die aus dem ESPN-Scoreboard ergänzt wurden. Neue NFL-Ergebnisse: {dif['by'].get('NFL', 0)} (nflverse bis {fmt(nex['last_result'])}).",
 f"Spielliste: {fmt(span_a)} bis {fmt(span_b)} ({len(fx)} Fußballspiele, {len(nf)} NFL-Spiele), davon heute {n_today}. Neu gegenüber dem vorigen Lauf: {dif['fixtures_new']} Spiele, entfallen: {dif['fixtures_gone']}.",
 f"Ratings neu gerechnet (Dixon-Coles je Liga, Ligenstärken aus Pokal-/Europapokalspielen): bei {dif['teams_changed']} von {len(T) - len(GROUPS)} Teams haben sich Angriff/Abwehr verändert" + (f", am stärksten bei {dif['top_changes'][0][2]} (Angriff {fc(dif['top_changes'][0][3])}→{fc(dif['top_changes'][0][4])}, Abwehr {fc(dif['top_changes'][0][5])}→{fc(dif['top_changes'][0][6])})" if dif['top_changes'] else '') + ".",
 f"NFL: Elo mit allen Ergebnissen bis {fmt(nex['last_result'])} fortgeschrieben; Marktlinien aktualisiert (bei {len(dif['nfl_line_changes'])} Spielen geändert" + (': ' + '; '.join(dif['nfl_line_changes'][:4]) if dif['nfl_line_changes'] else '') + ").",
 f"Wetter (Open-Meteo): {len(wx)} von {len(nf)} NFL-Spielen. Ort per ESPN-Venue und Geocoding (Bundesstaat muss übereinstimmen), Mittel über Anstoß bis +3 Stunden; Wind/Temperatur/Regen sind im Modell als Faktoren vorbelegt (Wind −0,32 Pkt./mph ab 8 mph, Kälte −0,08 Pkt./°F unter 50 °F, Regen −1,5 Pkt. je Stufe auf den Total). Spiele mit geschlossenem Dach/Dome oder verschließbarem Dach mit unbekanntem Status bekommen kein Wetter. Für Fußball wird kein Wetter geholt (Spielorte nicht zuverlässig zuordenbar).",
 f"Verletzungen (ESPN, {len(inj)} Teams der Spielwoche): nur als Info an den NFL-Karten, nicht im Modell. ESPN liefert nur die jeweils 25 jüngsten Meldungen je Team, die Liste ist unvollständig.",
 "Quellenausfälle: " + ('keine, alle Abrufe erfolgreich.' if not failed else '; '.join(f"{i['source']} ({i['note'][:60]}), alte Daten behalten" for i in failed)),
]
meta = dict(stand_d=stand_d, stand_t=stand_t, span=f"{fmt(span_a)} bis {fmt(span_b)}" if span_a else '', n_fb=len(fx), n_nfl=len(nf), last_res=fmt(last_res), nfl_last=fmt(nex['last_result']), bl_up_h=BL_UP_H, nfl_wk=nfl_wk, failed=[[i['source'], i['url'], i['note']] for i in failed], extra_espn=fits.get('extra_from_espn', 0), n_wx=len(wx))
code = f'''/* ============================ Eingebettete Daten (Stand {stand_d}) ============================ */
const PL_TEAMS = "{PLT}";
const PL_ROWS = "{PLR}";
const BL_TEAMS = "{BLT}";
const BL_ROWS = "{BLR}";
const BL_UP = "{BLUP}";
const NFL_ROWS = "{nfl_rows}";
const NFL_START = "{nfl_start}";
const NFL_PRE = "{nfl_pre}";
const NFL_UP = "{nfl_up}";
/* ============================ Mannschaften, Ratings und Spielplan (eingebettet) ============================ */
type FbLg = {{ k: string; n: string; b: number; h: number; r: number; N: number; last: string; off: number; se: number; on: number; g?: boolean }};
type FbTeam = {{ lg: string; n: string; a: number; d: number; g: number; un: boolean }};
type Game = {{ id: number; sp: "fb" | "nfl"; ts: string; day: number; comp: string; h: string; a: string; odds: number[] | null; extra: string; mk: number | null; tot: number | null; rh: number; ra: number; roof: string; div: boolean }};
const FB_CMP: Record<string, {{ b: number; h: number; n: number }}> = {J(cmp)};
const FB_LGS: FbLg[] = {J(lgs)};
const FB_T: [string, string, number, number, number][] = {J(T)};
const FB_FIX: [string, string, string, string, string, string][] = {J(fx)};
const NFL_FIX: [string, string, string, number | null, number | null, string, string, string, string, string?][] = {J(nf)};
const NFL_NAMES: Record<string, string> = {J(NAMES)};
const NFL_WX: Record<string, number[]> = {J(wx)};
const NFL_INJ: Record<string, string> = {J(inj)};
const COMP_NAME: Record<string, string> = {{ DFB: "DFB-Pokal", CL: "Champions League", EL: "Europa League", ECL: "Conference League", FA: "FA Cup", LC: "EFL Cup", CDR: "Copa del Rey", CI: "Coppa Italia", CF: "Coupe de France", NFL: "NFL" }};
const CUP_COMPS = ["DFB", "FA", "LC", "CDR", "CI", "CF"];
const FB_STAND = "{stand_d}";
const STAND_T = "{stand_t}";
const SPAN_TXT = "{meta['span']}";
const BL_UP_H = "{BL_UP_H}";
const NFL_UP_H = "{nfl_wk}";
const NFL_UP_DAY = {nfl_day};
const BL_UP_DAY = {bl_day};
const LAST_RES = "{fmt(last_res)}";
const NFL_ELO_STAND = "Ergebnisse bis {fmt(nex['last_result'])}";
const SRC_ROWS: string[][] = {J(SRC)};
const UPD_NOTES: string[] = {J(notes)};
const NEW_RES = {dif['new_results']};
const DFB_ALIVE: string[] = {J(alive)};
'''
open(OUT + '/data_block.txt', 'w').write(code); json.dump(meta, open(OUT + '/meta.json', 'w'), ensure_ascii=False, indent=1)
print(len(code), 'Zeichen;', len(lgs), 'Ligen/Gruppen;', len(T), 'Teams;', len(fx), 'Fussballspiele;', len(nf), 'NFL;', meta['span'])
print(json.dumps(meta, ensure_ascii=False)[:900])
