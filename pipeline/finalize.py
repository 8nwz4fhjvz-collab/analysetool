#!/usr/bin/env python3
"""Nach erfolgreicher Veroeffentlichung der Page: aktuellen Lauf als Basis fuer den naechsten Lauf speichern."""
import json, shutil, os
R = os.path.dirname(os.path.abspath(__file__)); W = R + '/work'; D = R + '/data'; O = R + '/out'
meta = json.load(open(O + '/meta.json'))
for src, dst in [(W + '/results_index_new.json', D + '/results_index_prev.json'), (W + '/fits.json', D + '/prev_fits.json'),
                 (W + '/nfl_fix.json', D + '/prev_nfl_fix.json'), (W + '/fixtures.json', D + '/prev_fixtures.json')]:
    shutil.copy(src, dst)
import datetime
json.dump(dict(stand_t=meta['stand_t'], iso=datetime.datetime.now().strftime('%Y-%m-%dT%H:%M')), open(D + '/last_run.json', 'w'))
print('Basis aktualisiert:', meta['stand_t'])
