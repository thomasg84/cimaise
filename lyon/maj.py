#!/usr/bin/env python3
"""Met à jour lyon/expos.json depuis l'agenda de Visiter Lyon (faits seulement : titre, dates, lieu, liens).
python3 lyon/maj.py --essai : affiche les changements sans rien écrire."""
import datetime as D, html.parser, json, pathlib, re, sys, time, unicodedata, urllib.error, urllib.parse, urllib.request
from zoneinfo import ZoneInfo

OT = 'https://www.visiterlyon.com'
LISTE = '/sortir/l-agenda/expositions'
FICHIER = pathlib.Path(__file__).parent / 'expos.json'
DATES = re.compile(r'^(?:Du|Le) (\d\d)/(\d\d)/(\d{4})(?: au (\d\d)/(\d\d)/(\d{4}))?$')
ADRESSE = re.compile(r'^(.+?)\s+-\s+(\d{5})\s+(.+?)(?:\s+\d+(?:er|e|[èe]me))?$')
LIEU = ('venue', 'street', 'zip', 'city', 'lat', 'lon', 'place', 'phone', 'week', 'hours', 'shut', 'shutHol', 'special')


def lire(url, essais=3):
    r = urllib.request.Request(url, headers={'User-Agent': 'CimaiseLyon/1.0 (+https://github.com/thomasg84/cimaise)', 'Accept-Language': 'fr'})
    for k in range(essais):
        try:
            with urllib.request.urlopen(r, timeout=40) as f:
                return f.read().decode('utf-8', 'replace')
        except urllib.error.HTTPError as e:
            if e.code < 500 or k == essais - 1: raise
        except OSError:
            if k == essais - 1: raise
        time.sleep(5 * (k + 1))


class Page(html.parser.HTMLParser):
    """Suite d'éléments ('h2', ''), ('lien', url) et ('texte', mots), sans scripts ni styles."""
    def __init__(self, source):
        super().__init__(convert_charrefs=True)
        self.suite, self.muet = [], 0
        self.feed(source)
        self.close()
    def handle_starttag(self, tag, attrs):
        if tag in ('script', 'style', 'noscript', 'svg'): self.muet += 1
        if tag == 'h2': self.suite.append(('h2', ''))
        if tag == 'a' and dict(attrs).get('href'): self.suite.append(('lien', dict(attrs)['href'].strip()))
    def handle_endtag(self, tag):
        if tag in ('script', 'style', 'noscript', 'svg') and self.muet: self.muet -= 1
    def handle_data(self, d):
        d = ' '.join(d.split())
        if d and not self.muet: self.suite.append(('texte', d))


def slug(url):
    p = urllib.parse.unquote(urllib.parse.urlsplit(url).path).rstrip('/')
    return p[len(LISTE) + 1:] if p.startswith(LISTE + '/') else ''


def fiches(source):
    """Une fiche commence à un titre h2 qui mène à une page de l'agenda."""
    s, debuts, out = Page(source).suite, [], []
    for i, (t, _) in enumerate(s):
        if t == 'h2' and any(a == 'lien' and slug(b) for a, b in s[max(0, i - 1):i + 3]): debuts.append(i)
    for i, fin in zip(debuts, debuts[1:] + [len(s)]):
        bloc = s[max(0, i - 1):fin]
        f = {'slug': next(slug(b) for a, b in bloc if a == 'lien' and slug(b)), 'titre': next((b for a, b in s[i:fin] if a == 'texte'), '')}
        for a, b in bloc:
            if a == 'texte' and (m := DATES.match(b)) and 'debut' not in f:
                f['debut'] = f'{m[3]}-{m[2]}-{m[1]}'
                f['fin'] = f'{m[6]}-{m[5]}-{m[4]}' if m[4] else f['debut']
            if a == 'texte' and (m := ADRESSE.match(b)) and 'rue' not in f: f.update(rue=m[1], cp=m[2], ville=m[3])
            if a == 'lien' and b.startswith('tel:'): f.setdefault('tel', b[4:])
            if a == 'lien' and b.startswith('http') and 'visiterlyon.com' not in b: f.setdefault('site', b)
        out.append(f)
    return out


def agenda():
    vues, total = {}, None
    for n in range(1, 16):
        source = lire(OT + LISTE + (f'?page={n}' if n > 1 else ''))
        if total is None:
            m = re.search(r'(\d+) résultats?', ' '.join(b for a, b in Page(source).suite if a == 'texte'))
            total = int(m[1]) if m else 0
        nouvelles = [f for f in fiches(source) if f['slug'] not in vues]
        vues.update((f['slug'], f) for f in nouvelles)
        if not nouvelles or len(vues) >= total: break
        time.sleep(2)
    bonnes = {k: f for k, f in vues.items() if f['titre'] and 'debut' in f}
    print(f'Agenda : {len(vues)} fiches lues sur {total} annoncées, {len(bonnes)} complètes')
    if total < 10 or len(bonnes) < total - 1: sys.exit('ARRÊT : agenda illisible ou incomplet, rien n’est modifié.')
    return bonnes


sobre = lambda t: ' '.join(re.sub(r'[^a-z0-9]+', ' ', unicodedata.normalize('NFD', t.lower().replace('œ', 'oe')).encode('ascii', 'ignore').decode()).split())


def genre_lieu(nom):
    n = sobre(nom)
    if re.search(r'bibliotheque|mediatheque|archives', n): return 'lib'
    if 'galerie' in n: return 'gal'
    return 'big' if re.search(r'\bmusee|sucriere|planetarium|fondation|institut lumiere', n) else 'other'


def nouvelle(f, connues):
    e = {'id': re.sub(r'\s', '-', sobre(f['slug']))[:48].strip('-'), 'title': f['titre'], 'start': f['debut'], 'end': f['fin']}
    while any(x['id'] == e['id'] for x in connues): e['id'] += '-2'
    meme = [x for x in connues if f.get('rue') and x.get('zip') == f['cp'] and sobre(x.get('street', '')) == sobre(f['rue'])]
    if meme: e.update({k: meme[0][k] for k in LIEU if k in meme[0]})
    else:
        rue, cp, ville = f.get('rue', ''), f.get('cp', ''), f.get('ville', 'Lyon')
        lieu = rue or 'Lieu à préciser'
        try:  # sur la fiche détaillée, le nom du lieu précède l'adresse
            t = [b for a, b in Page(lire(f'{OT}{LISTE}/{urllib.parse.quote(f["slug"], safe="!.-")}')).suite if a == 'texte']
            for i, b in enumerate(t[1:], 1):
                m, nom = ADRESSE.match(b), t[i - 1]
                if m and m[2] == cp and sobre(m[1]) == sobre(rue) and 3 < len(nom) < 70 and sobre(nom) not in (sobre(f['titre']), 'expositions'): lieu = nom; break
        except OSError: pass
        e.update(venue=lieu, street=rue, zip=cp, city=ville, place=genre_lieu(lieu))
        if f.get('tel'): e['phone'] = f['tel']
        if rue and 'divers' not in rue.lower():
            try:
                g = json.loads(lire('https://data.geopf.fr/geocodage/search?' + urllib.parse.urlencode({'q': f'{rue} {cp} {ville}', 'limit': 1})))['features'][0]
                (lon, lat), p = g['geometry']['coordinates'], g['properties']
                if p['score'] > .6 and p.get('postcode') == cp and 45.4 < lat < 46.1 and 4.3 < lon < 5.3: e.update(lat=round(lat, 6), lon=round(lon, 6))
            except (OSError, KeyError, IndexError, ValueError): print('  adresse non localisée :', rue)
    t = sobre(f['titre'])
    e.update(url=f'{OT}{LISTE}/{f["slug"]}', src='Visiter Lyon')
    if f.get('site'): e['site'] = f['site']
    e['tags'] = ['Photo'] if 'photo' in t else []
    if re.search(r'portes ouvertes|\bateliers?\b|\bvisites?\b|\bbalade', t): e['kind'] = 'act'
    if (f['debut'][5:], f['fin'][5:]) == ('01-01', '12-31'): e['year'] = 1
    return e


def principal():
    essai = '--essai' in sys.argv
    jour = D.datetime.now(ZoneInfo('Europe/Paris')).date().isoformat()
    base = json.loads(FICHIER.read_text('utf-8'))
    vues, garde, notes = agenda(), [], []
    for e in base['expos']:
        cle = slug(e['url']) if e['url'].startswith(OT) else ''
        f = vues.pop(cle, None)
        if f:
            # « vu » : dates lues la dernière fois. Une date corrigée d'après le site du lieu n'est
            # remplacée que si l'agenda change vraiment.
            vu = f['debut'] + '/' + f['fin']
            if e.get('vu', vu) != vu and not e.get('perm'):
                notes.append(f'Dates : {e["title"]}, {e["start"]}/{e["end"]} devient {vu}')
                e['start'], e['end'] = f['debut'], f['fin']
                e.pop('about', None)
                if (f['debut'][5:], f['fin'][5:]) != ('01-01', '12-31'): e.pop('year', None)
            e['vu'] = vu
        elif cle and e['end'] >= jour:
            try: lire(f'{OT}{LISTE}/{urllib.parse.quote(cle, safe="!.-")}')
            except urllib.error.HTTPError as x:
                if x.code in (404, 410): notes.append(f'Retirée par l’agenda : {e["title"]}'); continue
        if e['end'] < jour: notes.append(f'Terminée : {e["title"]}'); continue
        garde.append(e)
    for f in vues.values():
        if f['fin'] < jour or 'journees europeennes' in sobre(f['titre']): continue
        e = nouvelle(f, garde)
        e['vu'] = f['debut'] + '/' + f['fin']
        garde.append(e)
        notes.append(f'Nouvelle : {e["title"]} | {e["start"]}/{e["end"]} | {e["venue"]}, {e["zip"]} {e["city"]} | {"localisée" if "lat" in e else "sans position"}')
    print('\n'.join(notes) or 'Aucun changement de contenu')
    if essai: return print('Essai : rien n’est écrit.')
    FICHIER.write_text('{"updated":"%s","expos":[\n%s\n]}\n' % (jour, ',\n'.join(json.dumps(e, ensure_ascii=False) for e in garde)), 'utf-8')


if __name__ == '__main__': principal()
