const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const ico = n => `<svg class="i" aria-hidden="true"><use href="#i-${n}"/></svg>`;
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem('cimaise.' + k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('cimaise.' + k, JSON.stringify(v)); } catch { } }
};
const pad = n => String(n).padStart(2, '0');
const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const at = s => new Date(s + 'T12:00');
const plus = (s, n) => { const d = at(s); d.setDate(d.getDate() + n); return iso(d); };
let today = iso(new Date());
const nice = (s, year) => at(s).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', ...(year || (s.slice(0, 4) !== today.slice(0, 4) && Data.days(today, s) > 300) ? { year: 'numeric' } : {}) }).replace(/^1 /, '1er ');
const short = s => at(s).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }).replace(/^1 /, '1er ');
const cap = s => s ? s[0].toUpperCase() + s.slice(1) : '';

const none = () => ({ free: false, open: false, acts: false, place: [], theme: [], arr: [] });
const S = { view: 'home', tab: null, day: today, q: '', sort: null, f: none(), mapTab: 'now', cal: 'big', mine: 'todo' };
const TABS = { all: 'Tout', now: 'En cours', last: 'Derniers jours', next: 'À venir' };
const SORTS = { big: 'Grands lieux d’abord', end: 'Fin la plus proche', new: 'Ouverture récente', soon: 'Ouverture prochaine', near: 'Près de moi', title: 'Titre A–Z' };
const PLACES = { big: 'Musées et grands lieux', gal: 'Galeries', lib: 'Bibliothèques', other: 'Autres lieux' };
let events = [], shown = [], drawn = 0, here = null, saved = store.get('saved', {}), map, layer, current = null;

/* ---- données ---- */
const CACHE = 'cimaise-data';
async function readCache() { try { const r = await (await caches.open(CACHE)).match('events'); return r ? await r.json() : null; } catch { return null; } }
async function writeCache(d) { try { await (await caches.open(CACHE)).put('events', new Response(JSON.stringify(d))); } catch { } }
let raw = null, busy = false;
function use(d) {
  raw = d; events = Data.merge(d.paris || [], d.agenda || []); draw();
  $('fresh').textContent = 'Mis à jour le ' + new Date(d.at).toLocaleString('fr-FR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) + '.';
}
const warn = t => { $('notice').textContent = t; $('notice').hidden = !t; };
async function refresh() {
  if (busy) return;
  busy = true; $('refresh').disabled = true; $('refresh').textContent = 'Chargement…'; warn('');
  const [p, a] = await Promise.allSettled([Data.load.paris(), Data.load.agenda()]);
  busy = false; $('refresh').disabled = false; $('refresh').textContent = 'Actualiser';
  const ok = r => r.status === 'fulfilled' && r.value.length;
  if (ok(p) || ok(a)) {
    const d = { paris: ok(p) ? p.value : raw?.paris || [], agenda: ok(a) ? a.value : raw?.agenda || [], at: ok(p) ? Date.now() : raw?.at || Date.now() };
    use(d); writeCache(d);
  } else if (!raw) draw();
  if (!ok(p) || !ok(a)) {
    console.warn('Sources', p, a);
    warn((!ok(p) && !ok(a) ? 'Les deux sources ne répondent pas' : !ok(p) ? 'La source de la Ville de Paris ne répond pas' : 'La source OpenAgenda ne répond pas') + (raw ? '. Les dernières données enregistrées restent affichées.' : '. Vérifiez la connexion, puis touchez « Actualiser » en bas de page.'));
  }
}

/* ---- sélection ---- */
const big = e => e.place === 'big';
const running = e => e.start <= today && e.end >= today;
const inTab = {
  all: e => e.end >= today, now: running, next: e => e.start > today,
  last: e => running(e) && !e.perm && Data.days(today, e.end) <= 14,
  day: e => e.start <= S.day && e.end >= S.day && Data.openOn(e, S.day) !== false
};
const words = () => Data.plain(S.q).split(/\s+/).filter(Boolean);
const match = (e, q) => q.every(w => (e.find || Data.plain(e.title + ' ' + e.venue)).includes(w));
function pass(e, f = S.f) {
  return (f.acts || e.kind === 'expo') && (!f.free || e.price === 'gratuit') && (!f.open || (running(e) && Data.openOn(e, today) !== false))
    && (!f.place.length || f.place.includes(e.place)) && (!f.arr.length || f.arr.includes(e.arr)) && (!f.theme.length || e.tags.some(t => f.theme.includes(t)));
}
const active = () => (S.f.free + S.f.open + S.f.acts) + S.f.place.length + S.f.theme.length + S.f.arr.length;
const mode = () => S.tab || (S.q ? 'all' : 'now');
const pick = (tab, f) => { const q = words(); return events.filter(e => inTab[tab](e) && match(e, q) && pass(e, f)); };
const far = e => here && e.lat ? Math.hypot((e.lat - here.lat) * 111, (e.lon - here.lon) * 73) : 1e6;
const by = {
  end: (a, b) => !!a.perm - !!b.perm || a.end.localeCompare(b.end), new: (a, b) => b.start.localeCompare(a.start), soon: (a, b) => a.start.localeCompare(b.start),
  title: (a, b) => a.title.localeCompare(b.title, 'fr'), near: (a, b) => far(a) - far(b), big: (a, b) => big(b) - big(a) || by.end(a, b)
};
const sortFor = () => S.sort || ({ last: 'end', next: 'soon' })[mode()] || 'big';

/* ---- morceaux ---- */
function when(e) {
  if (e.end < today) return ['Terminée le ' + nice(e.end)];
  if (e.start > today) {
    const d = Data.days(today, e.start);
    if (e.start === e.end) return ['Le ' + nice(e.start)];
    return [`Dès le ${nice(e.start)}`, 0, d === 1 ? 'Demain' : short(e.start)];
  }
  if (e.perm) return ['Exposition permanente', 0, 'Permanente'];
  const d = Data.days(today, e.end);
  if (d === 0) return ['Dernier jour', 1, 'Dernier jour'];
  if (d <= 14) return [d === 1 ? 'Jusqu’à demain' : `Encore ${d} jours`, 1, d + (d > 1 ? ' jours' : ' jour')];
  return ['Jusqu’au ' + nice(e.end), 0, 'Au ' + short(e.end)];
}
const where = e => [e.venue || 'Plusieurs lieux', e.arr && e.arr !== 'hors' ? (e.arr === '1' ? '1er' : e.arr + 'e') : e.city && e.city !== 'Paris' ? e.city : ''].filter(Boolean).join(', ');
// Affiche typographique quand la fiche n'a pas de visuel (ou qu'il ne charge pas).
const INKS = [['#d2281e', '#fff'], ['#f2b705', '#14171f'], ['#0b6b4a', '#fff'], ['#f7a9bc', '#14171f'], ['#2f5fd0', '#fff'], ['#3b4152', '#fff'], ['#8fc7e8', '#14171f'], ['#8b3576', '#fff']];
const inks = e => INKS[[...e.id].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7) % INKS.length];
function pic(e, lazy = 1) {
  const word = e.title.replace(/[«»"]/g, '').trim().replace(/^expo(sition)?s?\b\s*[:–-]?\s*(de |d['’])?/i, '').split(/[.:,!(–]| - /)[0].trim() || e.venue;
  const [bg, fg] = inks(e);
  return `<span class="plate" aria-hidden="true" style="background:${bg};color:${fg}">${esc(word)}</span>${e.img ? `<img src="${esc(e.img)}" alt="${lazy ? '' : esc(e.alt)}" ${lazy ? 'loading="lazy"' : ''} decoding="async" referrerpolicy="no-referrer">` : ''}`;
}
const opener = e => `<button class="open" data-open="${esc(e.id)}">${esc(e.title)}</button>`;
const mark = (e, cls = 'save') => { const on = !!saved[e.id]; return `<button class="${cls}" data-save="${esc(e.id)}" aria-pressed="${on}" aria-label="${on ? 'Retirer de' : 'Ajouter à'} ma liste : ${esc(e.title)}">${ico('mark')}</button>`; };
function card(e) {
  const [w, hot] = when(e), km = sortFor() === 'near' && far(e) < 1e5 ? far(e) : null;
  const info = [cap(e.price), e.kind === 'act' ? 'Atelier ou visite' : '', km !== null ? (km < 1 ? Math.round(km * 20) * 50 + ' m' : km.toFixed(1).replace('.', ',') + ' km') : '', saved[e.id]?.seen ? 'Vue' : ''].filter(Boolean).join(' · ');
  return `<li class="card"><div class="pic">${pic(e)}</div><div class="txt"><h3>${opener(e)}</h3><p>${esc(where(e))}</p><p class="when${hot ? ' hot' : ''}">${esc(w)}</p>${info ? `<p>${esc(info)}</p>` : ''}</div>${mark(e)}</li>`;
}
const tile = e => `<article class="tile"><div class="pic">${pic(e)}<span class="tag">${esc(when(e)[2] || when(e)[0])}</span></div><h3>${opener(e)}</h3><p>${esc(where(e))}</p></article>`;
const heroCard = e => `<article class="hero"><div class="pic">${pic(e)}</div><div class="t"><h3>${opener(e)}</h3><p>${esc(where(e))}. ${esc(when(e)[0])}</p></div></article>`;
const rail = (title, l, go) => l.length ? `<section class="block"><div class="head"><h2>${title}</h2>${go ? `<button class="link" data-tab="${go}">Tout voir</button>` : ''}</div><div class="rail">${l.slice(0, 12).map(tile).join('')}</div></section>` : '';
function strip() {
  const l = Array.from({ length: 14 }, (_, k) => plus(today, k)), out = !l.includes(S.day);
  return `<div class="rail days" role="group" aria-label="Choisir un jour">${l.map((d, k) => `<button class="day" data-day="${d}" aria-pressed="${S.day === d}" aria-label="${at(d).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}">${k ? cap(at(d).toLocaleDateString('fr-FR', { weekday: 'short' })) : 'Auj.'}<b>${at(d).getDate()}</b></button>`).join('')}
<label class="day other" ${out ? 'style="background:var(--on);color:var(--onink)"' : ''}>${out ? esc(short(S.day)) : `${ico('cal')}Autre`}<input type="date" id="day" aria-label="Autre date" value="${S.day}" min="${today}"></label></div>`;
}
const seg = (key, opts, cur) => `<div class="seg" role="group">${Object.entries(opts).map(([k, l]) => `<button data-${key}="${k}" aria-pressed="${k === cur}">${l}</button>`).join('')}</div>`;
const listBox = l => { shown = l; drawn = 0; return '<ul id="list"></ul><div id="more"></div>'; };
const empty = (t, s) => `<div class="empty"><b>${t}</b>${s}</div>`;

/* ---- écrans ---- */
function home() {
  const now = pick('now'), days = Math.floor(at(today) / 864e5);
  // À la une : grands lieux dont la fin approche sans être imminente ; la sélection tourne chaque jour.
  const pool = now.filter(e => big(e) && !e.perm && e.img && !/^on a (vu|test)/i.test(e.title) && Data.days(e.start, e.end) > 30 && Data.days(today, e.end) >= 7 && Data.days(today, e.end) <= 60).sort(by.end);
  const top = [], venues = new Set();
  for (let k = 0; k < pool.length && top.length < 6; k++) { const e = pool[(days * 5 + k) % pool.length]; if (!top.includes(e) && !venues.has(e.venue)) { top.push(e); venues.add(e.venue); } }
  const skip = e => !top.includes(e);
  return strip() + `<div class="rail heroes">${top.map(heroCard).join('')}</div>`
    + rail('Dernière chance', pick('last').filter(skip).sort(by.big), 'last')
    + rail('Ça ouvre bientôt', pick('next').sort((a, b) => big(b) - big(a) || by.soon(a, b)), 'next')
    + rail('Ça vient d’ouvrir', now.filter(e => skip(e) && Data.days(e.start, today) <= 30).sort((a, b) => big(b) - big(a) || by.new(a, b)))
    + rail('Gratuites en ce moment', now.filter(e => skip(e) && e.price === 'gratuit' && e.place !== 'lib').sort(by.big), 'free')
    + `<section class="block"><button class="go" style="width:100%" data-tab="now">Voir les ${now.length} expos en cours</button></section>`;
}
function results() {
  const m = mode(), l = pick(m).sort(by[sortFor()]);
  const title = m === 'day' ? cap(at(S.day).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })) : S.q ? 'Résultats' : m === 'all' ? 'Toutes les expos' : { now: 'En cours', last: 'Derniers jours', next: 'À venir' }[m];
  return (m === 'day' ? strip() : '') + `<div class="title"><button class="round" data-back aria-label="Retour à l’accueil">${ico('back')}</button><h2>${title}</h2></div>${m === 'day' ? '' : seg('seg', TABS, m)}
<div class="bar"><p role="status">${l.length} ${S.f.acts ? 'résultat' : 'expo'}${l.length > 1 ? 's' : ''}</p><select id="sort" aria-label="Trier">${Object.entries(SORTS).map(([k, t]) => `<option value="${k}"${k === sortFor() ? ' selected' : ''}>${t}</option>`).join('')}</select></div>
${active() ? '<button class="link" data-clear>Effacer les filtres</button>' : ''}${l.length ? '' : empty('Aucun résultat', 'Essayez un autre mot, une autre période ou moins de filtres.')}` + listBox(l);
}
let calFrom, calSpan;
const pc = d => Math.max(0, Math.min(100, Data.days(calFrom, d) / calSpan * 100));
function calRow(e) {
  if (e.head) return `<h3>${e.head}</h3>`;
  const a = pc(e.start), b = pc(plus(e.end, 1));
  return `<button class="row" data-open="${esc(e.id)}"><i class="${saved[e.id] ? 'on' : ''}" style="margin-left:min(${a}%,calc(100% - 14px));width:${b - a}%;background:${inks(e)[0]}"></i><span style="margin-left:calc(${pc(today)}% + 9px)"><b>${esc(e.title)}</b><em>${e.start > today ? short(e.start) + ' au ' + short(e.end) : 'au ' + short(e.end)}</em></span></button>`;
}
function calendar() {
  calFrom = today.slice(0, 8) + '01';
  const d = at(calFrom), months = [];
  for (let k = 0; k < 8; k++) { months.push([d.toLocaleDateString('fr-FR', { month: 'short' }), iso(d)]); d.setMonth(d.getMonth() + 1); }
  calSpan = Data.days(calFrom, iso(d));
  const q = words(), base = S.cal === 'mine' ? mineList().filter(e => e.end >= today && match(e, q)) : pick('all').filter(e => S.cal === 'all' || big(e));
  const l = base.filter(e => !e.perm && e.start < iso(d)), a = l.filter(running).sort(by.end), b = l.filter(e => e.start > today).sort(by.soon);
  shown = [...(a.length ? [{ head: 'En cours' }, ...a] : []), ...(b.length ? [{ head: 'À venir' }, ...b] : [])]; drawn = 0;
  return `<div class="title"><h2>Que voir, et jusqu’à quand</h2></div>${seg('cal', { big: 'Grands lieux', all: 'Toutes', mine: 'Ma liste' }, S.cal)}
<div class="calhead"><div>${months.map(([n, s]) => `<span style="left:${pc(s)}%">${n}</span>`).join('')}</div></div>
${shown.length ? '' : empty('Rien à afficher', S.cal === 'mine' ? 'Ajoutez des expos à votre liste avec le marque-page.' : 'Essayez moins de filtres.')}<div id="cal"><div id="now" style="left:${pc(today)}%"></div></div><div id="more"></div>`;
}
const mineList = () => { const live = new Map(events.map(e => [e.id, e])); return Object.values(saved).map(s => live.get(s.e.id) || s.e); };
function mine() {
  const q = words(), all = mineList().filter(e => match(e, q)), seen = e => !!saved[e.id]?.seen;
  const l = all.filter(e => seen(e) === (S.mine === 'seen')).sort((a, b) => (a.end < today) - (b.end < today) || by.end(a, b));
  return `<div class="title"><h2>Ma liste</h2></div>${seg('mine', { todo: `À voir (${all.filter(e => !seen(e)).length})`, seen: `Déjà vues (${all.filter(seen).length})` }, S.mine)}
${l.length ? '' : S.mine === 'seen' ? empty('Aucune expo vue', 'Dans une fiche, touchez « J’y suis allé » pour la retrouver ici.') : empty('Votre liste est vide', 'Touchez le marque-page d’une expo pour la garder ici.')}` + listBox(l);
}
function more() {
  const box = $('list') || $('cal'); if (!box || drawn >= shown.length) return;
  box.insertAdjacentHTML('beforeend', shown.slice(drawn, drawn + 40).map($('cal') ? calRow : card).join('')); drawn += 40;
}
const watch = new IntersectionObserver(x => { if (x.some(i => i.isIntersecting)) more(); }, { rootMargin: '900px' });

function draw() {
  const n = Object.values(saved).filter(s => !s.seen).length;
  $('nav').innerHTML = [['home', 'Accueil', 'home'], ['map', 'Carte', 'map'], ['cal', 'Calendrier', 'cal'], ['mine', 'Ma liste' + (n ? ` (${n})` : ''), 'mark']].map(([v, l, i]) => `<button data-view="${v}"${v === S.view ? ' aria-current="page"' : ''}>${ico(i)}${l}</button>`).join('');
  $('badge').hidden = !active(); $('badge').textContent = active(); $('filterBtn').hidden = S.view === 'mine';
  const isMap = S.view === 'map';
  $('mapView').hidden = !isMap; $('main').hidden = isMap; $('foot').hidden = isMap;
  watch.disconnect();
  if (isMap) return drawMap();
  const keep = [...$('main').querySelectorAll('.rail')].map(r => r.scrollLeft), was = $('main').dataset.k, k = S.view + S.tab;
  const wait = !events.length && S.view !== 'mine';
  $('main').innerHTML = wait ? (busy || !raw && !$('notice').textContent ? '<div class="list" aria-label="Chargement des expositions">' + '<div class="ghostcard"></div>'.repeat(5) + '</div>' : '') :
    S.view === 'cal' ? calendar() : S.view === 'mine' ? mine() : S.tab || S.q || active() ? results() : home();
  $('main').dataset.k = k;
  if (was === k) $('main').querySelectorAll('.rail').forEach((r, i) => { if (keep[i]) r.scrollLeft = keep[i]; });
  more(); if ($('more')) watch.observe($('more'));
}
document.addEventListener('error', e => { if (e.target.tagName === 'IMG' && !e.target.closest('#map')) e.target.remove(); }, true);

/* ---- carte ---- */
let spotKey = null;
async function drawMap() {
  $('mapChips').innerHTML = ['now', 'last', 'next'].map(k => `<button class="chip" data-maptab="${k}" aria-pressed="${S.mapTab === k}">${TABS[k]}</button>`).join('');
  if (!window.L) {
    try {
      await new Promise((ok, no) => {
        const c = document.createElement('link'); c.rel = 'stylesheet'; c.href = 'vendor/leaflet.css'; document.head.append(c);
        const s = document.createElement('script'); s.src = 'vendor/leaflet.js'; s.onload = ok; s.onerror = no; document.head.append(s);
      });
    } catch { $('map').textContent = 'La carte n’a pas pu se charger.'; return; }
  }
  if (S.view !== 'map') return;
  if (!map) {
    map = L.map('map', { zoomControl: false, attributionControl: false }).setView([48.8606, 2.3376], 12);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(map);
    L.control.attribution({ position: 'topleft' }).addTo(map); layer = L.layerGroup().addTo(map); map.on('click', () => spot(null));
  }
  map.invalidateSize(); layer.clearLayers();
  const spots = new Map();
  for (const e of pick(S.mapTab).sort(by.big)) if (e.lat) { const k = e.lat.toFixed(4) + ',' + e.lon.toFixed(4); spots.has(k) ? spots.get(k).push(e) : spots.set(k, [e]); }
  for (const [k, l] of spots) {
    const on = k === spotKey;
    const m = L.circleMarker([l[0].lat, l[0].lon], { radius: on ? 16 : Math.min(8 + l.length, 14), color: on ? '#14171f' : '#fff', weight: on ? 4 : 2, fillColor: l.some(e => saved[e.id]) ? '#d2281e' : '#20408a', fillOpacity: .95, bubblingMouseEvents: false })
      .on('click', () => { spotKey = k; spot(l); drawMap(); }).addTo(layer);
    if (on) m.bringToFront();
  }
  if (spotKey) spot(spots.get(spotKey) || null);
}
function spot(l) {
  const was = $('spot').scrollLeft, same = l && $('spot').dataset.k === spotKey;
  if (!l) { const had = spotKey; spotKey = null; $('spot').hidden = true; $('spot').innerHTML = ''; $('spot').dataset.k = ''; if (had) drawMap(); return; }
  $('spot').hidden = false; $('spot').innerHTML = l.map(card).join(''); $('spot').dataset.k = spotKey; $('spot').scrollLeft = same ? was : 0;
}
function locate(done) {
  const fail = () => { warn('Position indisponible. Autorisez la localisation pour voir ce qui est près de vous.'); draw(); };
  if (!navigator.geolocation) return fail();
  navigator.geolocation.getCurrentPosition(p => { here = { lat: p.coords.latitude, lon: p.coords.longitude }; warn(''); done(); }, fail, { timeout: 10000, maximumAge: 300000 });
}

/* ---- fiche ---- */
const byId = id => events.find(e => e.id === id) || saved[id]?.e;
function sheet(e) {
  const seen = !!saved[e.id]?.seen, addr = [e.street, [e.zip, e.city].filter(Boolean).join(' ')].filter(Boolean).join('\n');
  const go = e.lat || addr ? 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent([e.venue, addr.replace('\n', ', ')].filter(Boolean).join(', ') || e.lat + ',' + e.lon) : '';
  const a = (u, t) => `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${t}</a>`;
  const h = running(e) ? Data.hoursOn(e, today) : null, range = /de ([\d,.]+) à ([\d,.]+) ?(?:€|euros)/i.exec(e.priceText || '');
  const cost = e.price === 'gratuit' ? 'Gratuit' : range ? `${range[1]} à ${range[2]} €` : cap(e.price) || 'À vérifier';
  const facts = [
    e.perm ? ['Durée', 'Permanente'] : e.end < today ? ['Terminée', short(e.end)] : e.start > today ? ['Dès le', short(e.start)] : ['Jusqu’au', short(e.end)],
    running(e) ? ['Aujourd’hui', h === false ? 'Fermé' : h || 'À vérifier'] : e.start === e.end ? ['Durée', 'Un jour'] : ['Jusqu’au', short(e.end)],
    ['Tarif', cost]];
  const line = (k, v) => v ? `<div class="line"><small>${k}</small>${v}</div>` : '';
  const site = e.book || e.site || e.url;
  $('sheet').innerHTML = `<button class="fab l" data-close aria-label="Fermer">${ico('back')}</button>${navigator.share && e.url ? `<button class="fab r" data-share aria-label="Partager">${ico('share')}</button>` : ''}
<div class="pic">${pic(e, 0)}</div><div class="in"><h2 id="sheetTitle">${esc(e.title)}</h2><p class="sub">${esc(where(e))}</p>
<div class="facts">${facts.map(([k, v]) => `<div>${k}<b>${esc(v)}</b></div>`).join('')}</div>${e.lead ? `<p class="lead">${esc(e.lead)}</p>` : ''}
${e.hours ? `<details class="line"${e.hours.length < 170 ? ' open' : ''}><summary>Dates et horaires</summary><p>${esc(e.hours)}</p></details>` : line('Dates', esc(e.start === e.end ? nice(e.start, 1) : `Du ${nice(e.start, 1)} au ${nice(e.end, 1)}`))}
${addr || e.venue ? `<div class="line two"><span>${esc([e.venue, addr].filter(Boolean).join('\n'))}</span>${go ? a(go, 'Itinéraire') : ''}</div>` : ''}
${line('Tarif', e.priceText && !(range && e.priceText.length < 26) ? esc(e.priceText) : '')}${line('Réservation', e.needBook ? 'Obligatoire' : '')}${line('Public', e.audience && e.audience !== 'Tout public.' ? esc(e.audience) : '')}
${e.desc ? `<details class="line"><summary>En savoir plus</summary>${e.desc.split(/\n{2,}/).filter(Boolean).map(p => `<p>${esc(p)}</p>`).join('')}</details>` : ''}
${line('Transports', esc(e.transport))}${line('Accessibilité', esc(cap((e.access || []).join(', '))))}${line('Thèmes', esc((e.tags || []).join(', ')))}${line('Contact', esc([e.phone, e.mail].filter(Boolean).join('\n')))}
${line('Source', [e.url ? a(e.url, esc(e.src)) : esc(e.src), ...(e.also || []).map(x => a(x.url, esc(x.src)))].join('\n'))}
<button class="seen" data-seen="${esc(e.id)}" aria-pressed="${seen}">${seen ? ico('check') + 'Déjà vue' : 'J’y suis allé'}</button>${e.img && e.credit ? `<p class="credit">Visuel : ${esc(e.credit)}</p>` : ''}</div>
<div class="cta">${mark(e, '')}${site ? `<a class="go" href="${esc(site)}" target="_blank" rel="noopener noreferrer">${e.book && e.needBook && e.end >= today ? 'Réserver' : 'Voir le site'}</a>` : ''}</div>`;
}

/* ---- filtres ---- */
function filters() {
  const f = S.f, n = {}; for (const e of events) if (e.end >= today) for (const t of e.tags) n[t] = (n[t] || 0) + 1;
  const themes = Object.keys(n).filter(t => n[t] > 2 || f.theme.includes(t)).sort((a, b) => a.localeCompare(b, 'fr'));
  const sw = (k, l) => `<button class="switch" role="switch" aria-checked="${f[k]}" data-flip="${k}">${l}<i></i></button>`;
  const chips = (k, l) => l.map(([v, t]) => `<button class="chip" data-f="${k}" data-v="${esc(v)}" aria-pressed="${f[k].includes(v)}">${esc(t)}</button>`).join('');
  const y = $('filters').querySelector('.body')?.scrollTop || 0;
  const tab = S.view === 'map' ? S.mapTab : S.view === 'cal' ? 'all' : mode(), c = (S.view === 'cal' && S.cal === 'big' ? pick(tab).filter(big) : pick(tab)).length;
  $('filters').innerHTML = `<div class="body"><div class="head"><h2 id="filtersTitle">Filtrer</h2><button class="link" data-clear>Tout effacer</button></div>
${sw('free', 'Gratuites seulement')}${sw('open', 'Ouvertes aujourd’hui')}${sw('acts', 'Inclure ateliers et visites')}
<h3>Lieux</h3><div class="chips">${chips('place', Object.entries(PLACES))}</div><h3>Thèmes</h3><div class="chips">${chips('theme', themes.map(t => [t, t]))}</div>
<h3>Arrondissement</h3><div class="arr">${chips('arr', Array.from({ length: 20 }, (_, i) => [String(i + 1), i ? i + 1 + 'e' : '1er']))}</div><div class="chips" style="margin:8px 0 12px">${chips('arr', [['hors', 'Hors Paris']])}</div></div>
<div class="end"><button class="go" data-close>${c ? `Voir ${c} ${f.acts ? 'résultat' : 'expo'}${c > 1 ? 's' : ''}` : 'Aucun résultat'}</button></div>`;
  $('filters').querySelector('.body').scrollTop = y;
}

/* ---- navigation : le bouton retour d'Android ferme la fiche ou revient à l'écran précédent ---- */
const snap = x => ({ view: S.view, tab: S.tab, day: S.day, ...x });
function go(p) { Object.assign(S, p); history.pushState(snap(), ''); draw(); scrollTo(0, 0); }
function show(d) { $(d).showModal(); $(d).scrollTop = 0; document.body.style.overflow = 'hidden'; history.pushState(snap({ d }), ''); }
function shut() { for (const d of ['sheet', 'filters']) if ($(d).open) $(d).close(); document.body.style.overflow = ''; current = null; }
history.replaceState(snap(), '');
addEventListener('popstate', ev => {
  const st = ev.state || { view: 'home', tab: null, day: today }, was = $('sheet').open || $('filters').open;
  shut();
  if (st.view !== S.view || st.tab !== S.tab || st.day !== S.day) { Object.assign(S, { view: st.view, tab: st.tab, day: st.day < today ? today : st.day, sort: null }); draw(); }
  else if (was) { const y = scrollY; draw(); scrollTo(0, y); }
});
for (const d of ['sheet', 'filters']) {
  $(d).addEventListener('cancel', e => { e.preventDefault(); history.back(); });
  $(d).addEventListener('click', e => { if (e.target === $(d)) { const r = $(d).getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) history.back(); } });
}
const wipe = () => { S.q = $('q').value = ''; S.f = none(); };

function keep(id, seen) {
  const e = byId(id); if (!e) return;
  if (seen) { if (saved[id]?.seen) saved[id].seen = false; else saved[id] = { e: slim(e), seen: true }; }
  else if (saved[id]) delete saved[id]; else saved[id] = { e: slim(e), seen: false };
  store.set('saved', saved);
}
// Copie conservée pour que la liste survive au retrait de la fiche d'origine.
const slim = ({ T, V, find, desc, ...e }) => ({ ...e, desc: (desc || '').slice(0, 1200) });

/* ---- actions ---- */
document.addEventListener('click', ev => {
  const b = ev.target.closest('button'); if (!b) return;
  const d = b.dataset;
  if (d.view) { if (d.view === 'home') wipe(); go({ view: d.view, tab: null, day: today, sort: null }); }
  else if (d.tab) { if (d.tab === 'free') { S.f = { ...none(), free: true }; go({ tab: 'now', sort: null }); } else go({ tab: d.tab, sort: null }); }
  else if (d.seg) { S.tab = d.seg; S.sort = null; history.replaceState(snap(), ''); draw(); }
  else if (d.day) { if (d.day === today) { wipe(); go({ tab: null, day: today }); } else go({ tab: 'day', day: d.day, sort: null }); }
  else if ('back' in d) { wipe(); go({ view: 'home', tab: null, day: today, sort: null }); }
  else if (d.cal) { S.cal = d.cal; draw(); }
  else if (d.mine) { S.mine = d.mine; draw(); }
  else if (d.maptab) { S.mapTab = d.maptab; drawMap(); }
  else if (d.open) { const e = byId(d.open); if (e) { current = e; sheet(e); show('sheet'); } }
  else if ('close' in d) history.back();
  else if ('share' in d) navigator.share({ title: current.title, text: `${current.title}, ${where(current)}`, url: current.url }).catch(() => { });
  else if (d.flip) { S.f[d.flip] = !S.f[d.flip]; filters(); }
  else if (d.f) { const l = S.f[d.f]; S.f[d.f] = l.includes(d.v) ? l.filter(x => x !== d.v) : [...l, d.v]; filters(); }
  else if ('clear' in d) { S.f = none(); if ($('filters').open) filters(); else draw(); }
  else if (d.save || d.seen) {
    const id = d.save || d.seen, y = scrollY; keep(id, !!d.seen);
    if ($('sheet').open) { const t = $('sheet').scrollTop; sheet(current); $('sheet').scrollTop = t; $('sheet').querySelector(d.seen ? '[data-seen]' : '[data-save]').focus({ preventScroll: true }); return; }
    if (S.view === 'mine') { draw(); scrollTo(0, y); return; }
    document.querySelectorAll(`[data-save="${CSS.escape(id)}"]`).forEach(x => x.setAttribute('aria-pressed', !!saved[id]));
    const n = Object.values(saved).filter(s => !s.seen).length; $('nav').lastElementChild.lastChild.textContent = 'Ma liste' + (n ? ` (${n})` : '');
    if (S.view === 'map') drawMap();
  }
});
let typing; $('q').addEventListener('input', () => { clearTimeout(typing); typing = setTimeout(() => { S.q = $('q').value.trim(); draw(); scrollTo(0, 0); }, 160); });
$('q').addEventListener('keydown', e => { if (e.key === 'Enter') e.target.blur(); });
document.addEventListener('change', e => {
  if (e.target.id === 'day' && e.target.value >= today) go({ tab: e.target.value === today ? null : 'day', day: e.target.value, sort: null });
  if (e.target.id === 'sort') { if (e.target.value === 'near' && !here) locate(() => { S.sort = 'near'; draw(); }); else { S.sort = e.target.value; draw(); } }
});
$('filterBtn').onclick = () => { filters(); show('filters'); $('filters').querySelector('.body').scrollTop = 0; };
$('refresh').onclick = refresh;
$('locate').onclick = () => locate(() => { map?.setView([here.lat, here.lon], 14); if (window.L) { drawMap._me?.remove(); drawMap._me = L.circleMarker([here.lat, here.lon], { radius: 7, color: '#fff', weight: 3, fillColor: '#14171f', fillOpacity: 1, interactive: false }).addTo(map); } });
const stale = () => !raw || Date.now() - raw.at > 3 * 36e5;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  const free = !$('sheet').open && !$('filters').open, t = iso(new Date());
  if (t !== today) { if (S.day === today || S.day < t) { S.day = t; if (S.tab === 'day') S.tab = null; } today = t; if (free) draw(); }
  if (stale() && free) refresh();
});

(async () => {
  draw();
  const c = await readCache(); if (c) use(c);
  if (stale()) refresh();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => { });
})();
