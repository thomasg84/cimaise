#!/usr/bin/env python3
"""Contrôle lyon/expos.json avant publication. Usage : python3 lyon/verifier.py
Compare avec la version du dernier commit et refuse une liste abîmée."""
import datetime as D, json, pathlib, subprocess, sys

ICI = pathlib.Path(__file__).parent
CLES = {'id', 'title', 'start', 'end', 'venue', 'street', 'zip', 'city', 'lat', 'lon', 'place', 'phone', 'week', 'hours', 'shut', 'shutHol',
        'shutFrom', 'shutTo', 'special', 'price', 'priceText', 'url', 'src', 'site', 'tags', 'kind', 'perm', 'year', 'word', 'about', 'vu'}
err = []
new = json.loads((ICI / 'expos.json').read_text('utf-8'))
old = json.loads(subprocess.run(['git', 'show', 'HEAD:lyon/expos.json'], cwd=ICI, capture_output=True, text=True, check=True).stdout)
D.date.fromisoformat(new['updated'])
ids = [e.get('id') for e in new['expos']]
if len(ids) != len(set(ids)): err.append('identifiants en double')
for e in new['expos']:
    n = e.get('id', '?')
    for k in ('id', 'title', 'start', 'end', 'venue', 'place', 'tags', 'url', 'src'):
        if k not in e: err.append(f'{n} : {k} manquant')
    if set(e) - CLES: err.append(f'{n} : clés inconnues {sorted(set(e) - CLES)}')
    try:
        if D.date.fromisoformat(e['start']) > D.date.fromisoformat(e['end']): err.append(f'{n} : dates inversées')
    except (KeyError, ValueError): err.append(f'{n} : date invalide')
    if e.get('place') not in ('big', 'gal', 'lib', 'other'): err.append(f'{n} : place invalide')
    if e.get('price', '') not in ('', 'gratuit', 'payant'): err.append(f'{n} : price invalide')
    if 'lat' in e and not (45.4 < e['lat'] < 46.1 and 4.3 < e.get('lon', 0) < 5.3): err.append(f'{n} : coordonnées hors de la région')
    if 'week' in e and len(e['week']) != 7: err.append(f'{n} : week doit avoir 7 valeurs, dimanche en premier')
    for k in ('url', 'site'):
        if e.get(k) and not e[k].startswith(('https://', 'http://')): err.append(f'{n} : {k} invalide')
jour = new['updated']
vives = lambda l: {e['id'] for e in l if e['end'] >= jour}
a, b = vives(old['expos']), vives(new['expos'])
if len(b) < 0.7 * len(a): err.append(f'trop de disparitions : {len(a)} expos avant, {len(b)} après')
print('Ajoutées :', sorted(set(ids) - {e['id'] for e in old['expos']}) or 'aucune')
print('Retirées :', sorted({e['id'] for e in old['expos']} - set(ids)) or 'aucune')
print(len(ids), 'fiches,', len(b), 'non terminées')
if err: print('REFUS\n- ' + '\n- '.join(err)); sys.exit(1)
print('OK')
