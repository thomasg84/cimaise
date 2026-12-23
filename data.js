// Récupération, nettoyage et dédoublonnage des données ouvertes.
const Data = (() => {
  const PARIS = 'https://opendata.paris.fr/api/explore/v2.1/catalog/datasets/que-faire-a-paris-/records';
  const AGENDA = 'https://public.opendatasoft.com/api/explore/v2.1/catalog/datasets/evenements-publics-openagenda/records';
  const PARIS_Q = {
    select: 'id,url,title,lead_text,description,date_start,date_end,date_description,cover_url,cover_alt,cover_credit,address_name,address_street,address_zipcode,address_city,lat_lon,pmr,blind,deaf,sign_language,mental,transport,contact_url,contact_phone,contact_mail,price_type,price_detail,access_type,access_link,audience,qfap_tags',
    where: 'date_end>=now() and (qfap_tags like "Expo" or title like "exposition" or title like "expo")',
    order_by: 'id'
  };
  const AGENDA_Q = {
    select: 'uid,canonicalurl,title_fr,description_fr,longdescription_fr,conditions_fr,keywords_fr,image,imagecredits,daterange_fr,firstdate_begin,lastdate_end,accessibility_label_fr,location_coordinates,location_name,location_address,location_postalcode,location_city,location_phone,location_website,originagenda_title',
    where: 'location_department="Paris" and lastdate_end>=now() and (title_fr like "exposition" or keywords_fr like "exposition")',
    order_by: 'uid'
  };

  async function page(base, q, offset) {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 25000);
    try {
      const r = await fetch(base + '?' + new URLSearchParams({ ...q, limit: 100, offset }), { signal: ctl.signal });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return await r.json();
    } finally { clearTimeout(t); }
  }
  async function all(base, q) {
    const first = await page(base, q, 0), rest = [];
    for (let o = 100; o < Math.min(first.total_count, 3000); o += 100) rest.push(page(base, q, o));
    return [first, ...await Promise.all(rest)].flatMap(p => p.results);
  }

  const plain = s => (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  // HTML d'origine vers texte simple : aucune balise externe n'atteint la page.
  function text(html) {
    if (!html) return '';
    const s = String(html).replace(/<br\s*\/?>/gi, '\n').replace(/<li[^>]*>/gi, '• ').replace(/<\/(p|div|li|h\d|ul|ol)>/gi, '\n\n');
    return new DOMParser().parseFromString(s, 'text/html').body.textContent
      .replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  }
  const link = u => /^https?:\/\//i.test(u || '') ? u : '';
  const fmtParis = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' });
  const parisDay = iso => iso ? fmtParis.format(new Date(iso)) : '';
  const days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);

  const ACT = /\bvisites?\b|\bateliers?\b|vernissage|table[- ]ronde|\brencontres? (avec|de|autour)|^spectacle|^concert|\bstage\b|nuits? de la lecture|reading party|\bperformance d|marche de noel|^taxitram|conference inaugurale|^renverser la table|nocturnes? exceptionnel/;
  function kind(title, start, end) {
    const t = plain(title).replace(/l[’' ]?atelier des lumieres/g, '').replace(/^[^a-z0-9]+/, '');
    if (days(start, end) < 1) return 'act';
    if (/^expo/.test(t) && !/visites? guidees?$/.test(t.trim())) return 'expo';
    return ACT.test(t) ? 'act' : 'expo';
  }
  function place(name) {
    const n = plain(name);
    if (/bibliotheque francois.mitterrand|bnf|bibliotheque nationale/.test(n)) return 'big';
    if (/bibliotheque|mediatheque/.test(n)) return 'lib';
    if (/galerie|gallery/.test(n) && !/galerie nationale/.test(n)) return 'gal';
    if (/musee|museum|grand palais|petit palais|palais (de tokyo|galliera)|fondation|bourse de commerce|jeu de paume|cite de l.architecture|cite des sciences|institut du monde arabe|maison europeenne de la photo|pantheon|cinematheque|atelier des lumieres|memorial de la shoah|le bal$|pompidou|hotel de la marine|catacombes|lafayette anticipations|philharmonie|conciergerie|archives nationales|monnaie de paris|chateau de vincennes/.test(n)) return 'big';
    return 'other';
  }
  function arr(zip) {
    const z = String(zip || '');
    if (z === '75116') return '16';
    if (/^750(0[1-9]|1\d|20)$/.test(z)) return String(+z.slice(3));
    return z ? 'hors' : '';
  }

  function fromParis(r) {
    const tags = (r.qfap_tags || '').split(';').map(s => s.trim()).filter(Boolean);
    if (!tags.includes('Expo') && !/\bexpo(s|sitions?)?\b/.test(plain(r.title).replace(/paris expo/g, ''))) return null;
    // Les heures de ce jeu sont locales malgré leur suffixe +00:00 : on garde la date telle quelle.
    const start = (r.date_start || '').slice(0, 10), end = (r.date_end || '').slice(0, 10);
    if (!r.title || !end) return null;
    const yes = v => +v === 1;
    return {
      id: 'p' + r.id, src: 'Que faire à Paris', url: link(r.url), title: text(r.title), lead: text(r.lead_text), desc: text(r.description),
      start: start || end, end, hours: text(r.date_description).replace(/ ?: ?$/, ''),
      img: link(r.cover_url), alt: text(r.cover_alt), credit: text(r.cover_credit),
      venue: text(r.address_name), street: text(r.address_street), zip: r.address_zipcode || '', city: r.address_city || '',
      lat: r.lat_lon?.lat, lon: r.lat_lon?.lon,
      access: [yes(r.pmr) && 'mobilité réduite', yes(r.blind) && 'déficience visuelle', yes(r.deaf) && 'déficience auditive', yes(r.sign_language) && 'langue des signes', yes(r.mental) && 'handicap mental ou psychique'].filter(Boolean),
      transport: text(r.transport).split('\n').filter(l => l && !/^Calculez/.test(l)).map(l => l.replace(' -> ', ' ')).join('\n'),
      site: link(r.contact_url), phone: text(r.contact_phone), mail: text(r.contact_mail), book: link(r.access_link), needBook: r.access_type === 'obligatoire',
      price: r.price_type || '', priceText: text(r.price_detail), audience: text(r.audience),
      tags: tags.filter(t => t !== 'Expo')
    };
  }
  function fromAgenda(r) {
    const cond = text(r.conditions_fr), c = plain(cond), kw = [].concat(r.keywords_fr || []), title = text(r.title_fr);
    if (!title || !r.lastdate_end) return null;
    if (!/expo/.test(plain(title)) && !kw.some(k => /^expositions?$/.test(plain(k)))) return null;
    if (/virtuelle/.test(plain(title))) return null;
    const photo = /photo/.test(plain(title + ' ' + kw.join(' ') + ' ' + (r.originagenda_title || '')));
    return {
      id: 'o' + r.uid, src: 'OpenAgenda' + (r.originagenda_title ? ' (' + r.originagenda_title + ')' : ''), url: link(r.canonicalurl), title,
      lead: text(r.description_fr), desc: text(r.longdescription_fr), start: parisDay(r.firstdate_begin), end: parisDay(r.lastdate_end), hours: '',
      img: link(r.image), alt: '', credit: text(r.imagecredits),
      venue: text(r.location_name), street: text(r.location_address), zip: r.location_postalcode || '', city: r.location_city || 'Paris',
      lat: r.location_coordinates?.lat, lon: r.location_coordinates?.lon,
      access: [].concat(r.accessibility_label_fr || []), transport: '', site: link(r.location_website), phone: text(r.location_phone), mail: '', book: '', needBook: false,
      price: /payant/.test(c) ? 'payant' : /gratuit|entree libre|acces libre/.test(c) ? 'gratuit' : /\d ?€|\d euros?/.test(c) ? 'payant' : '',
      priceText: cond, audience: '', tags: photo ? ['Photo'] : []
    };
  }

  const STOP = new Set('exposition expositions expo expos galerie musee paris les des une the and aux avec sur dans par pour est son ses autour droit entree collection collections permanentes billet billets'.split(' '));
  const words = s => new Set(plain(s).split(/[^a-z0-9]+/).filter(w => w.length > 2 && !STOP.has(w)));
  const common = (a, b) => { let n = 0; for (const w of a) if (b.has(w)) n++; return n; };
  const close = (a, b) => a.lat && b.lat && Math.hypot((a.lat - b.lat) * 111, (a.lon - b.lon) * 73) < .15;
  function same(a, b, min) {
    const n = common(a.T, b.T), m = Math.min(a.T.size, b.T.size);
    if (!m) return false;
    const enough = n >= 2 || (n === 1 && a.T.size === 1 && b.T.size === 1);
    if (common(a.V, b.V) || close(a, b)) return enough && n / m >= min;
    return min < .8 && n >= 3 && n / m >= .8; // même titre, lieu écrit autrement
  }
  function merge(paris, agenda) {
    const out = [];
    const prep = e => {
      e.kind = kind(e.title, e.start, e.end); e.place = place(e.venue); e.perm = /(exposition|collections?) permanentes?/.test(plain(e.title)); e.arr = arr(e.zip);
      e.V = words(e.venue); e.T = words(e.title); for (const w of e.V) e.T.delete(w);
      e.find = plain([e.title, e.venue, e.lead, e.street, e.tags.join(' ')].join(' '));
      return e;
    };
    for (const [set, min] of [[paris, .8], [agenda, .6]]) for (const x of set) {
      const e = prep({ ...x });
      const twin = out.find(o => o.kind === e.kind && (
        (o.title === e.title && o.venue === e.venue && o.start === e.start && o.end === e.end) || (e.kind === 'expo' && same(o, e, min))));
      if (twin) { // on complète la fiche gardée avec ce qui lui manque
        for (const k of ['img', 'desc', 'lead', 'priceText', 'site', 'phone', 'price']) if (!twin[k] && e[k]) twin[k] = e[k];
        if (e.url && e.url !== twin.url) (twin.also ||= []).push({ src: e.src, url: e.url });
        continue;
      }
      // Billet générique d'un musée déjà présent (« Collections permanentes + Exposition »)
      if (!e.T.size && set === agenda && out.some(o => common(o.V, e.V))) continue;
      out.push(e);
    }
    return out;
  }
  // Jours et heures d'ouverture tirés du texte « Dates et horaires » de la Ville de Paris.
  const WD = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
  const MO = ['janvier', 'fevrier', 'mars', 'avril', 'mai', 'juin', 'juillet', 'aout', 'septembre', 'octobre', 'novembre', 'decembre'];
  function rules(e) {
    if (e._r) return e._r;
    const D = '(?:\\w+ )?(\\d{1,2})(?:er)? (\\w+) (\\d{4})', r = [], shut = [];
    const day = (d, m, y) => { const k = MO.indexOf(m); return k < 0 ? '' : `${y}-${String(k + 1).padStart(2, '0')}-${d.padStart(2, '0')}`; };
    let from = '', to = '9999', last = null, m;
    for (const line of plain(e.hours).split('\n').map(s => s.trim()).filter(Boolean)) {
      if (m = line.match(new RegExp('^du ' + D + ' au ' + D))) { from = day(m[1], m[2], m[3]); to = day(m[4], m[5], m[6]) || '9999'; last = null; }
      else if (m = line.match(new RegExp('^ferme.* ' + D))) shut.push(day(m[1], m[2], m[3]));
      else if (m = line.match(new RegExp('^le ' + D))) { const d = day(m[1], m[2], m[3]); r.push(last = { from: d, to: d, days: WD, h: [] }); }
      else if (/^(dimanche|lundi|mardi|mercredi|jeudi|vendredi|samedi)(, ?\w+)*$/.test(line)) r.push(last = { from, to, days: line.split(/, ?/), h: [] });
      else if (last && (m = line.match(/^de (\d{1,2})h(\d{2}) a (\d{1,2})h(\d{2})/))) { const t = (h, n) => +h + 'h' + (n === '00' ? '' : n); last.h.push(t(m[1], m[2]) + ' à ' + t(m[3], m[4])); }
    }
    const out = { r, shut };
    Object.defineProperty(e, '_r', { value: out, enumerable: false });
    return out;
  }
  // false : fermé ce jour-là ; null : inconnu ; texte : horaires.
  function hoursOn(e, d) {
    const { r, shut } = rules(e);
    if (shut.includes(d)) return false;
    if (!r.length) return null;
    const w = WD[new Date(d + 'T12:00').getDay()], hit = r.filter(x => x.from <= d && d <= x.to && x.days.includes(w));
    return hit.length ? [...new Set(hit.flatMap(x => x.h))].slice(0, 2).join(', ') || null : false;
  }
  const openOn = (e, d) => hoursOn(e, d) === false ? false : true;
  const load = {
    paris: async () => (await all(PARIS, PARIS_Q)).map(fromParis).filter(Boolean),
    agenda: async () => (await all(AGENDA, AGENDA_Q)).map(fromAgenda).filter(Boolean)
  };
  return { load, merge, plain, days, hoursOn, openOn };
})();
