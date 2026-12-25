#!/usr/bin/env python3
"""Met à jour lyon/expos.json depuis l'agenda de la Ville de Lyon, le musée des Confluences et le macLYON.
Faits seulement : titre, dates, lieu, horaires, tarif, liens. --essai affiche les changements sans rien écrire."""
import datetime as D, html.parser, json, pathlib, re, sys, time, unicodedata, urllib.error, urllib.parse, urllib.request
from zoneinfo import ZoneInfo

VILLE, CONF, MAC = 'https://www.lyon.fr', 'https://museedesconfluences.fr', 'https://www.mac-lyon.com'
FICHIER = pathlib.Path(__file__).parent / 'expos.json'
LIEU = ('venue', 'street', 'zip', 'city', 'lat', 'lon', 'place', 'phone', 'week', 'hours', 'shut', 'shutHol', 'special')
MOIS = ['janvier', 'fevrier', 'mars', 'avril', 'mai', 'juin', 'juillet', 'aout', 'septembre', 'octobre', 'novembre', 'decembre']
JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi']
IGNORER = {VILLE + '/evenement/exposition/musee-dhistoire-de-lyon'}  # résumé d'expositions déjà listées une à une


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


def nu(t):
    """Minuscules sans accents."""
    return unicodedata.normalize('NFD', t.lower().replace('œ', 'oe').replace('’', "'")).encode('ascii', 'ignore').decode()


def sobre(t):
    return ' '.join(re.sub(r'[^a-z0-9]+', ' ', nu(t)).split())


def dates(t):
    """« Du 22 au 31 décembre 2026 », « Du 30 décembre 2026 au 2 janvier 2027 », « Le 4 janvier 2027 »."""
    m = re.fullmatch(r'(?:du|le) (\d+)(?:er)?(?: ([a-z]+))?(?: (\d{4}))?(?: au (\d+)(?:er)? ([a-z]+) (\d{4}))?', sobre(t))
    if not m: return None
    j1, m1, a1, j2, m2, a2 = m.groups()
    if m1 == 'au': return None
    debut_mois, fin_mois = m1 or m2, m2 or m1
    if debut_mois not in MOIS or fin_mois not in MOIS or not (a1 or a2): return None
    n1, n2 = MOIS.index(debut_mois) + 1, MOIS.index(fin_mois) + 1
    an = a1 or (str(int(a2) - 1) if n1 > n2 else a2)
    debut = f'{an}-{n1:02}-{int(j1):02}'
    return debut, f'{a2}-{n2:02}-{int(j2):02}' if j2 else debut


def semaine(t):
    """« du mercredi au samedi de 14h à 18h » donne sept horaires, dimanche en premier. Rien si le texte est plus complexe."""
    n = nu(t)
    m = re.findall(r'du (\w+) au (\w+),? de (\d+h\d*) a (\d+h\d*)', n)
    if len(m) != 1 or len(re.findall(r'\d+ ?h', n)) != 2 or 'ferme' in n: return None
    a, b, h1, h2 = m[0]
    if a not in JOURS or b not in JOURS: return None
    i, k = JOURS.index(a), JOURS.index(b)
    ouverts = {(i + x) % 7 for x in range((k - i) % 7 + 1)}
    return [f'{h1} à {h2}' if x in ouverts else '' for x in range(7)]


def tarif(t):
    if re.search(r'€|\d euros?', t): return 'payant'
    n = sobre(t)
    return 'gratuit' if re.search(r'entree (libre|gratuite)|^gratuit|acces libre', n) and 'billet' not in n else ''


# ---- sources ----
BLOCS = ('Equipement', 'Infos adresse supplémentaire', 'Infos dates / horaires supplémentaires', 'Tarif / Infos pratiques supplémentaires', 'Aller plus loin')


def fiche_ville(url):
    s = Page(lire(url)).suite
    t = [b for a, b in s if a == 'texte']
    k = next(i for i, b in enumerate(t) if b == 'Agenda' and t[i + 1] == t[i + 2])  # fil d'Ariane, puis titre
    f = {'url': url, 'src': 'Ville de Lyon', 'titre': t[k + 1]}
    for i in range(k + 3, k + 10):
        if 'debut' not in f and dates(t[i]): f['debut'], f['fin'] = dates(t[i])
        if t[i] in ('Lieu Edito', 'Equipement'): f['lieu'] = t[i + 1]; break
    blocs, nom = {}, ''
    p = max((i for i, x in enumerate(s) if x == ('texte', 'Infos pratiques')), default=len(s))
    for a, b in s[p + 1:]:
        if b == 'Bloc recherche - Agenda': break
        if a == 'texte' and b in BLOCS: nom = b
        elif a == 'texte' and nom: blocs.setdefault(nom, []).append(b)
        elif a == 'lien' and nom == 'Aller plus loin' and b.startswith('http'): f.setdefault('site', b)
    for nom in BLOCS[:2]:
        l = blocs.get(nom, [])
        for i, b in enumerate(l):
            m = re.match(r'^(\d{5}) (.+)$', b)
            if m and i and 'cp' not in f:
                f.update(rue=l[i - 1], cp=m[1], ville=m[2])
                if i > 1: f['lieu'] = f.get('lieu') or l[0]
    h, p = '\n'.join(blocs.get(BLOCS[2], [])), '\n'.join(blocs.get(BLOCS[3], []))
    if re.search(r'\d ?h', h) and len(h) < 260: f['heures'] = h[0].upper() + h[1:]
    if p and len(p) < 260: f['tarif'] = p
    return f


def agenda_ville():
    vus = []
    for n in range(60):
        suite = Page(lire(f'{VILLE}/agenda?page={n}')).suite
        l = [VILLE + b.split('?')[0] for a, b in suite if a == 'lien' and b.startswith('/evenement/')]
        if not l: break
        for u in l:
            if u not in vus: vus.append(u)
        time.sleep(1)
    expos = [u for u in vus if '/exposition/' in u and u not in IGNORER]
    print(f'Ville de Lyon : {len(vus)} événements, {len(expos)} expositions')
    if len(vus) < 25 or len(expos) < 5: sys.exit('ARRÊT : agenda de la Ville illisible ou incomplet, rien n’est modifié.')
    out = []
    for u in expos:
        try: f = fiche_ville(u)
        except (StopIteration, IndexError, OSError) as x: print('  fiche illisible :', u, type(x).__name__); continue
        if 'debut' in f: out.append(f)
        else: print('  dates illisibles :', u)
        time.sleep(1)
    if len(out) < .8 * len(expos): sys.exit('ARRÊT : trop de fiches illisibles, rien n’est modifié.')
    return out


def mois_court(t):
    n = sobre(t)
    if n in ('jui', 'jul') or n.startswith('juil'): return 7
    if n.startswith('jun') or n == 'juin': return 6
    return next(i for i, m in enumerate(MOIS, 1) if n and m.startswith(n[:3]))


def confluences():
    out = {}
    for q in ('', '?state=163'):
        s = Page(lire(CONF + '/fr/expositions/expositions-temporaires' + q)).suite
        for i, (a, b) in enumerate(s):
            if a != 'lien' or '/expositions-temporaires/' not in b: continue
            t = [y for x, y in s[i + 1:i + 9] if x == 'texte']
            try:
                bornes = []
                for jour, reste in ((t[0], t[1]), (t[2], t[3])):
                    mois, an = reste.split()
                    bornes.append(f'{int(an)}-{mois_court(mois):02}-{int(jour):02}')
                u = urllib.parse.urljoin(CONF, b)
                out[u] = dict(url=u, site=u, src='Musée des Confluences', titre=t[5], debut=bornes[0], fin=bornes[1],
                              lieu='Musée des Confluences', rue='86 quai Perrache', cp='69002', ville='Lyon')
            except (ValueError, IndexError, StopIteration): continue
    return list(out.values())


def maclyon():
    s, out = Page(lire(MAC + '/fr/expositions')).suite, []
    for i, (a, b) in enumerate(s[:-1]):
        if a != 'lien' or '/fr/programmation/' not in b or s[i + 1][0] != 'h2': continue
        t = [y for x, y in s[i + 2:i + 6] if x == 'texte']
        d = next((dates(x) for x in t[1:] if dates(x)), None)
        if d and not any('Hors les murs' in x for x in t):
            u = urllib.parse.urljoin(MAC, b)
            out.append(dict(url=u, site=u, src='macLYON', titre=t[0], debut=d[0], fin=d[1],
                            lieu='macLYON', rue='81 quai Charles de Gaulle', cp='69006', ville='Lyon'))
    return out


# ---- rapprochement avec la liste ----
VIDES = set('exposition expositions expo expos lyon musee les des une the avec sur dans par pour est son ses que quand art contemporain collection'.split())


def mots(t):
    return {m for m in sobre(t).split() if len(m) > 2 and m not in VIDES}


def meme(e, f):
    if e['start'] > f['fin'] or f['debut'] > e['end']: return False
    a, b = mots(e['title']), mots(f['titre'])
    n, m = len(a & b), min(len(a), len(b))
    if not (n >= 2 or (n == m == 1 and (len(a) == len(b) or e['end'] == f['fin']))) or n / m < .6: return False
    return e.get('zip') == f.get('cp') or not f.get('cp') or not e.get('zip')


def genre_lieu(nom):
    n = sobre(nom)
    if re.search(r'bibliotheque|mediatheque|archives', n): return 'lib'
    if 'galerie' in n: return 'gal'
    return 'big' if re.search(r'\bmusee|sucriere|planetarium|fondation|institut lumiere|centre d histoire', n) else 'other'


def nouvelle(f, connues):
    e = {'id': sobre(f['url'].rsplit('/', 1)[1]).replace(' ', '-')[:40].strip('-'), 'title': f['titre'], 'start': f['debut'], 'end': f['fin']}
    while any(x['id'] == e['id'] for x in connues): e['id'] += '-2'
    ici = [x for x in connues if f.get('rue') and x.get('zip') == f['cp'] and sobre(x.get('street', '')) == sobre(f['rue'])]
    if ici:
        e.update({k: ici[0][k] for k in LIEU if k in ici[0]})
    else:
        rue, cp, ville = f.get('rue', ''), f.get('cp', ''), f.get('ville', 'Lyon')
        lieu = f.get('lieu') or rue or 'Lieu à préciser'
        e.update(venue=lieu, street=rue, zip=cp, city=ville, place=genre_lieu(lieu))
        if rue:
            try:
                q = urllib.parse.urlencode({'q': f'{rue} {cp} {ville}', 'limit': 1})
                g = json.loads(lire('https://data.geopf.fr/geocodage/search?' + q))['features'][0]
                (lon, lat), p = g['geometry']['coordinates'], g['properties']
                if p['score'] > .6 and p.get('postcode') == cp and 45.4 < lat < 46.1 and 4.3 < lon < 5.3:
                    e.update(lat=round(lat, 6), lon=round(lon, 6))
            except (OSError, KeyError, IndexError, ValueError): print('  adresse non localisée :', rue)
    e.update(url=f['url'], src=f['src'], tags=['Photo'] if 'photo' in sobre(f['titre']) else [])
    if f.get('site'): e['site'] = f['site']
    if f['fin'].endswith('-12-31') and int(f['fin'][:4]) - D.date.today().year >= 3: e['perm'] = 1
    return e


def completer(e, f):
    """Horaires et tarif : seulement s'ils manquent."""
    if f.get('heures') and not e.get('hours') and not e.get('week'):
        e['hours'] = f['heures']
        if semaine(f['heures']): e['week'] = semaine(f['heures'])
    if f.get('tarif') and not e.get('price') and not e.get('priceText'):
        e['priceText'] = f['tarif']
        if tarif(f['tarif']): e['price'] = tarif(f['tarif'])


def principal():
    essai = '--essai' in sys.argv
    jour = D.datetime.now(ZoneInfo('Europe/Paris')).date().isoformat()
    expos, notes = json.loads(FICHIER.read_text('utf-8'))['expos'], []
    lues = agenda_ville()
    for nom, source in (('Musée des Confluences', confluences), ('macLYON', maclyon)):
        try: l = source()
        except OSError as x: l = []; print(f'{nom} : illisible ({x})')
        print(f'{nom} : {len(l)} expositions')
        lues += l
    for f in lues:
        if f['fin'] < jour: continue
        vu = f['debut'] + '/' + f['fin']
        e = next((e for e in expos if f['url'] == e['url'] or f['url'] in e.get('vu', {})), None) or next((e for e in expos if meme(e, f)), None)
        if not e:
            e = nouvelle(f, expos)
            expos.append(e)
            notes.append(f'Nouvelle : {e["title"]} | {vu} | {e["venue"]}, {e["zip"]} | {"localisée" if "lat" in e else "sans position"}')
        elif not e.get('perm'):
            avant = e.get('vu', {}).get(f['url'])
            if avant and avant != vu:  # la source a changé ses dates depuis la dernière lecture
                notes.append(f'Dates : {e["title"]}, {e["start"]}/{e["end"]} devient {vu}')
                e['start'], e['end'] = f['debut'], f['fin']
                e.pop('about', None)
            elif not avant and vu != e['start'] + '/' + e['end']:
                notes.append(f'Écart à vérifier : {e["title"]}, liste {e["start"]}/{e["end"]}, {f["src"]} {vu}')
        e.setdefault('vu', {})[f['url']] = vu
        completer(e, f)
    garde, lus = [], {f['url'] for f in lues}
    for e in expos:
        if e['end'] < jour:
            notes.append(f'Terminée : {e["title"]}')
            continue
        if e['url'].startswith(VILLE) and e['url'] not in lus:
            try: lire(e['url'])
            except urllib.error.HTTPError as x:
                if x.code in (404, 410):
                    notes.append(f'Retirée par la source : {e["title"]}')
                    continue
            except OSError: pass
        garde.append(e)
    print('\n'.join(notes) or 'Aucun changement de contenu')
    if essai:
        for e in garde:
            if e['title'] in ' '.join(n for n in notes if n.startswith('Nouvelle')): print('  ', json.dumps(e, ensure_ascii=False))
        return print('Essai : rien n’est écrit.')
    FICHIER.write_text('{"updated":"%s","expos":[\n%s\n]}\n' % (jour, ',\n'.join(json.dumps(e, ensure_ascii=False) for e in garde)), 'utf-8')


if __name__ == '__main__': principal()
