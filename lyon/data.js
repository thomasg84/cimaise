// Liste relevée (expos.json) complétée en direct par DATAtourisme.
const Data = (() => {
  const OPEN = 'https://tabular-api.data.gouv.fr/api/resources/5b3c2cee-44b7-48bd-b4e8-439a03ff6cd2/data/?' + new URLSearchParams({
    Categories_de_POI__contains: 'Exhibition', Periodes_regroupees__contains: '202', Latitude__greater: 45.5, Latitude__less: 45.9, Longitude__greater: 4.5, Longitude__less: 5.15, page_size: 50
  });
  async function get(url, opt) {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 20000);
    try { const r = await fetch(url, { ...opt, signal: ctl.signal }); if (!r.ok) throw new Error('HTTP ' + r.status); return await r.json(); } finally { clearTimeout(t); }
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
  const days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
  const BRIGNAIS = { lat: 45.6747, lon: 4.7548 };
  const km = e => e.lat ? Math.hypot((e.lat - BRIGNAIS.lat) * 111, (e.lon - BRIGNAIS.lon) * 77.7) : null;
  const arr = z => /^6900[1-9]$/.test(z || '') ? z[4] : z ? 'hors' : '';

  function fromOpen(r) {
    const runs = (r.Periodes_regroupees || '').split('|').map(p => p.split('<->')).filter(p => /^\d{4}-\d\d-\d\d$/.test(p[0]) && /^\d{4}-\d\d-\d\d$/.test(p[1])).sort((a, b) => a[0].localeCompare(b[0]));
    if (!r.Nom_du_POI || !runs.length) return null;
    const [zip, town] = (r.Code_postal_et_commune || '').split('#'), a = text(r.Adresse_postale), k = a.search(/(mus[ée]e|galerie|gallerie|m[ée]diath[èe]que|biblioth[èe]que|ch[âa]teau|espace|maison) /i);
    const venue = k > 0 ? a.slice(k) : /^\d/.test(a) ? '' : a, n = plain(venue);
    return {
      id: 'd' + r.URI_ID_du_POI.split('/').pop(), src: 'DATAtourisme, ' + text(r.Createur_de_la_donnee), url: '', title: text(r.Nom_du_POI), lead: text(r.Description),
      start: runs[0][0], end: runs[runs.length - 1][1], venue: venue || a, street: k > 0 ? a.slice(0, k).trim() : a, zip, city: /^Lyon/.test(town) ? 'Lyon' : town || '',
      lat: r.Latitude, lon: r.Longitude, site: link((r.Contacts_du_POI || '').split('#').find(u => /^http/.test(u))), tags: [],
      place: /musee/.test(n) ? 'big' : /galerie/.test(n) ? 'gal' : /theque/.test(n) ? 'lib' : 'other'
    };
  }
  const STOP = new Set('lyon exposition expositions expo expos galerie musee paris les des une the and aux avec sur dans par pour est son ses autour droit entree collection collections permanentes billet billets'.split(' '));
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
  function merge(list, open) {
    const out = [];
    for (const [set, min] of [[list, 2], [open, .6]]) for (const x of set) {
      const e = { kind: 'expo', tags: [], ...x };
      e.arr = arr(e.zip); e.km = km(e); e.fixed = !!e.perm; e.perm = !!(e.perm || e.year);
      e.V = words(e.venue); e.T = words(e.title); for (const w of e.V) e.T.delete(w);
      e.find = plain([e.title, e.venue, e.lead, e.street, e.city, e.tags.join(' ')].join(' '));
      const twin = min < 2 && out.find(o => same(o, e, min));
      if (twin) { if (!twin.lead) twin.lead = e.lead; if (!twin.site) twin.site = e.site; twin.find += ' ' + e.find; (twin.also ||= []).push({ src: e.src, url: '' }); continue; }
      out.push(e);
    }
    return out;
  }
  // false : fermé ce jour-là ; null : inconnu ; texte : horaires. Jours fériés non précisés : inconnu.
  function hoursOn(e, d) {
    if (e.shut?.includes(d) || (e.shutFrom && e.shutFrom <= d && d <= e.shutTo)) return false;
    if (e.special?.[d]) return e.special[d];
    if (/-(01-01|05-01|05-08|07-14|08-15|11-01|11-11|12-25)$/.test(d)) return e.shutHol ? false : null;
    const h = e.week?.[new Date(d + 'T12:00').getDay()];
    return h === '' ? false : h || null;
  }
  const openOn = (e, d) => hoursOn(e, d) !== false;
  const load = {
    list: () => get('expos.json', { cache: 'no-cache' }),
    open: async () => {
      let url = OPEN, rows = [];
      for (let k = 0; url && k < 5; k++) { const p = await get(url); rows.push(...p.data); url = p.links?.next; }
      return rows.map(fromOpen).filter(Boolean);
    }
  };
  return { load, merge, plain, days, hoursOn, openOn, BRIGNAIS };
})();
