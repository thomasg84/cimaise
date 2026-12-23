const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem('cimaise.' + k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('cimaise.' + k, JSON.stringify(v)); } catch { } }
};
const pad = n => String(n).padStart(2, '0');
const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
let today = iso(new Date());
const nice = (s, year) => new Date(s + 'T12:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', ...(year || s.slice(0, 4) !== today.slice(0, 4) ? { year: 'numeric' } : {}) });

const TABS = [['now', 'En cours'], ['last', 'Derniers jours'], ['next', 'À venir'], ['day', 'Date'], ['mine', 'Ma liste']];
const SORTS = { now: 'big', last: 'end', next: 'soon', day: 'big', mine: 'end' };
const PLACES = [['', 'Tous les lieux'], ['big', 'Musées et grands lieux'], ['gal', 'Galeries'], ['lib', 'Bibliothèques'], ['other', 'Autres lieux']];
const blank = { free: false, place: '', arr: '', theme: '', acts: false };
const S = { tab: 'now', q: '', day: today, sort: 'big', map: false, ...blank, ...store.get('filters', {}) };
let events = [], shown = [], drawn = 0, here = null, saved = store.get('saved', {}), map, layer, current = null;

/* ---- données ---- */
const CACHE = 'cimaise-data';
async function readCache() { try { const r = await (await caches.open(CACHE)).match('events'); return r ? await r.json() : null; } catch { return null; } }
async function writeCache(d) { try { await (await caches.open(CACHE)).put('events', new Response(JSON.stringify(d))); } catch { } }
let raw = null, busy = false;
function use(d) { raw = d; events = Data.merge(d.paris || [], d.agenda || []); options(); draw(); fresh(); }
function fresh() {
  if (raw?.at) $('fresh').textContent = 'Mis à jour le ' + new Date(raw.at).toLocaleString('fr-FR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) + '.';
}
async function refresh() {
  if (busy) return;
  busy = true; $('refresh').disabled = true; $('refresh').textContent = 'Chargement…'; $('notice').hidden = true;
  if (!events.length) $('count').textContent = 'Chargement des expositions…';
  const [p, a] = await Promise.allSettled([Data.load.paris(), Data.load.agenda()]);
  busy = false; $('refresh').disabled = false; $('refresh').textContent = 'Actualiser';
  const ok = r => r.status === 'fulfilled' && r.value.length;
  if (ok(p) || ok(a)) {
    const d = { paris: ok(p) ? p.value : raw?.paris || [], agenda: ok(a) ? a.value : raw?.agenda || [], at: ok(p) ? Date.now() : raw?.at || Date.now() };
    use(d); writeCache(d);
  }
  if (!ok(p) || !ok(a)) {
    console.warn('Sources', p, a);
    const who = !ok(p) && !ok(a) ? 'Les deux sources ne répondent pas' : !ok(p) ? 'La source de la Ville de Paris ne répond pas' : 'La source OpenAgenda ne répond pas';
    $('notice').textContent = who + (raw ? '. Les dernières données enregistrées restent affichées.' : '. Vérifiez la connexion, puis touchez « Actualiser ».');
    $('notice').hidden = false;
    if (!raw) $('count').textContent = '';
  }
}

/* ---- filtres ---- */
function options() {
  const n = {}; for (const e of events) for (const t of e.tags) n[t] = (n[t] || 0) + 1;
  const themes = Object.keys(n).filter(t => n[t] > 1 || t === S.theme).sort((a, b) => a.localeCompare(b, 'fr'));
  if (S.theme && !themes.includes(S.theme)) themes.push(S.theme);
  $('theme').innerHTML = '<option value="">Tous les thèmes</option>' + themes.map(t => `<option>${esc(t)}</option>`).join('');
  $('theme').value = S.theme;
}
$('place').innerHTML = PLACES.map(([v, l]) => `<option value="${v}">${l}</option>`).join('');
$('arr').innerHTML = '<option value="">Tout Paris</option>' + Array.from({ length: 20 }, (_, i) => `<option value="${i + 1}">${i ? i + 1 + 'e' : '1er'} arr.</option>`).join('') + '<option value="hors">Hors Paris</option>';

function listFor() {
  if (S.tab === 'mine') {
    const live = new Map(events.map(e => [e.id, e]));
    return Object.values(saved).map(s => live.get(s.e.id) || { ...s.e, T: 0 });
  }
  return events.filter(e => {
    if (S.tab === 'next') return e.start > today;
    if (S.tab === 'day') return e.start <= S.day && e.end >= S.day;
    if (e.start > today || e.end < today) return false;
    return S.tab === 'now' || (!e.perm && Data.days(today, e.end) <= 14);
  });
}
function select() {
  const q = Data.plain(S.q).split(/\s+/).filter(Boolean);
  let l = listFor().filter(e =>
    q.every(w => (e.find || Data.plain(e.title + ' ' + e.venue)).includes(w)) &&
    (S.tab === 'mine' || ((S.acts || e.kind === 'expo') && (!S.free || e.price === 'gratuit') && (!S.place || e.place === S.place) && (!S.arr || e.arr === S.arr) && (!S.theme || e.tags.includes(S.theme)))));
  const by = {
    end: (a, b) => a.end.localeCompare(b.end), new: (a, b) => b.start.localeCompare(a.start), soon: (a, b) => a.start.localeCompare(b.start),
    title: (a, b) => a.title.localeCompare(b.title, 'fr'), near: (a, b) => far(a) - far(b),
    big: (a, b) => (b.place === 'big') - (a.place === 'big') || !!a.perm - !!b.perm || a.end.localeCompare(b.end)
  };
  l.sort(by[S.sort]);
  if (S.tab === 'mine') l.sort((a, b) => rank(a) - rank(b));
  return l;
}
const rank = e => saved[e.id]?.seen ? 2 : e.end < today ? 1 : 0;
const far = e => here && e.lat ? Math.hypot((e.lat - here.lat) * 111, (e.lon - here.lon) * 73) : 1e6;

/* ---- affichage ---- */
function when(e) {
  if (e.end < today) return ['Terminée le ' + nice(e.end)];
  if (e.start > today) {
    const d = Data.days(today, e.start);
    if (e.start === e.end) return ['Le ' + nice(e.start)];
    return [`Dès le ${nice(e.start)}${d <= 60 ? d === 1 ? ' (demain)' : ` (dans ${d} jours)` : ''}`];
  }
  if (e.perm) return ['Exposition permanente'];
  const d = Data.days(today, e.end);
  if (d === 0) return ['Dernier jour', 1];
  if (d <= 14) return [d === 1 ? 'Jusqu’à demain' : `Encore ${d} jours`, 1];
  return ['Jusqu’au ' + nice(e.end)];
}
const where = e => [e.venue || 'Plusieurs lieux', e.arr && e.arr !== 'hors' ? (e.arr === '1' ? '1er' : e.arr + 'e') : e.city && e.city !== 'Paris' ? e.city : ''].filter(Boolean).join(', ');
const cap = s => s ? s[0].toUpperCase() + s.slice(1) : '';
// Affiche typographique quand la fiche n'a pas de visuel (ou qu'il ne charge pas).
const INKS = [['#d7261e', '#fff'], ['#f2b705', '#14171f'], ['#0f6b5c', '#fff'], ['#f4a6b8', '#14171f'], ['#2f5fd0', '#fff'], ['#14171f', '#f4e9d8'], ['#8fc7e8', '#14171f'], ['#7a2e4d', '#ffd9c2']];
function plate(e, cls = '') {
  const word = e.title.replace(/[«»"]/g, '').trim().replace(/^expo(sition)?s?\b\s*[:–-]?\s*(de |d['’])?/i, '').split(/[.:,!(–]| - /)[0].trim() || e.venue;
  const [bg, fg] = INKS[[...e.id].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7) % INKS.length];
  return `<div class="plate ${cls}" aria-hidden="true" style="background:${bg};color:${fg}"><span>${esc(word)}</span></div>`;
}
function card(e) {
  const [w, hot] = when(e), on = !!saved[e.id], seen = saved[e.id]?.seen, km = S.sort === 'near' && far(e) < 1e5 ? far(e) : null;
  const info = [cap(e.price), e.kind === 'act' ? 'Atelier ou visite' : '', km !== null ? (km < 1 ? Math.round(km * 1000 / 50) * 50 + ' m' : km.toFixed(1).replace('.', ',') + ' km') : '', seen ? 'Vue' : ''].filter(Boolean).join(' · ');
  return `<li class="card"><div class="pic">${plate(e)}${e.img ? `<img src="${esc(e.img)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : ''}</div>
<div class="txt"><h2><button class="open" data-open="${esc(e.id)}">${esc(e.title)}</button></h2><p>${esc(where(e))}</p><p class="when${hot ? ' urgent' : ''}">${esc(w)}</p>${info ? `<p>${esc(info)}</p>` : ''}</div>
<button class="save" data-save="${esc(e.id)}" aria-pressed="${on}" aria-label="${on ? 'Retirer de' : 'Ajouter à'} ma liste : ${esc(e.title)}"><i></i></button></li>`;
}
function draw() {
  $('tabs').innerHTML = TABS.map(([k, l]) => `<button data-tab="${k}" aria-current="${k === S.tab}">${l}${k === 'mine' && Object.keys(saved).length ? ` (${Object.keys(saved).length})` : ''}</button>`).join('');
  const mine = S.tab === 'mine';
  $('filters').hidden = mine; $('dateBox').hidden = S.tab !== 'day'; $('day').value = S.day;
  $('free').setAttribute('aria-pressed', S.free); $('acts').setAttribute('aria-pressed', S.acts); $('mapBtn').setAttribute('aria-pressed', S.map);
  for (const k of ['place', 'arr', 'theme']) { $(k).value = S[k]; $(k).classList.toggle('on', !!S[k]); }
  $('reset').hidden = !Object.keys(blank).some(k => S[k] !== blank[k]);
  $('sort').value = S.sort;
  store.set('filters', { free: S.free, place: S.place, arr: S.arr, theme: S.theme, acts: S.acts });
  shown = select(); drawn = 0; $('list').innerHTML = '';
  if (events.length || mine) $('count').textContent = shown.length + (S.acts || mine ? ' résultat' : ' exposition') + (shown.length > 1 ? 's' : '');
  $('list').hidden = S.map; $('map').hidden = !S.map;
  if (S.map) return drawMap();
  if (!shown.length && (events.length || mine)) $('list').innerHTML = `<li class="empty">${mine && !S.q ? '<b>Votre liste est vide</b>Touchez le rond d’une exposition pour y coller une pastille rouge et la retrouver ici.' : '<b>Aucun résultat</b>Essayez un autre mot, une autre période ou effacez les filtres.'}</li>`;
  more();
}
function more() {
  if (S.map || drawn >= shown.length) return;
  $('list').insertAdjacentHTML('beforeend', shown.slice(drawn, drawn + 40).map(card).join(''));
  drawn += 40;
}
new IntersectionObserver(x => { if (x[0].isIntersecting) more(); }, { rootMargin: '900px' }).observe($('more'));
document.addEventListener('error', e => { if (e.target.tagName === 'IMG' && !e.target.closest('#map')) e.target.remove(); }, true);

/* ---- carte ---- */
async function drawMap() {
  if (!window.L) {
    try {
      await new Promise((ok, no) => {
        const c = document.createElement('link'); c.rel = 'stylesheet'; c.href = 'vendor/leaflet.css'; document.head.append(c);
        const s = document.createElement('script'); s.src = 'vendor/leaflet.js'; s.onload = ok; s.onerror = no; document.head.append(s);
      });
    } catch { $('map').textContent = 'La carte n’a pas pu se charger.'; return; }
  }
  if (!S.map) return;
  if (!map) {
    map = L.map('map').setView([48.8606, 2.3376], 12);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(map);
    layer = L.layerGroup().addTo(map);
  }
  map.invalidateSize(); layer.clearLayers();
  const spots = new Map();
  for (const e of shown) if (e.lat) { const k = e.lat.toFixed(4) + e.lon.toFixed(4); spots.has(k) ? spots.get(k).push(e) : spots.set(k, [e]); }
  for (const l of spots.values()) L.circleMarker([l[0].lat, l[0].lon], { radius: Math.min(7 + l.length, 14), color: '#fff', weight: 2, fillColor: l.some(e => saved[e.id]) ? '#d7261e' : '#20408a', fillOpacity: .95 })
    .bindPopup(`<b>${esc(l[0].venue)}</b>` + l.map(e => `<button class="pop" data-open="${esc(e.id)}">${esc(e.title)}<br><small>${esc(when(e)[0])}</small></button>`).join('')).addTo(layer);
}

/* ---- fiche ---- */
const byId = id => events.find(e => e.id === id) || saved[id]?.e;
function sheet(e) {
  const on = !!saved[e.id], seen = !!saved[e.id]?.seen, addr = [e.street, [e.zip, e.city].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  const go = e.lat || addr ? 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent([e.venue, addr].filter(Boolean).join(', ') || e.lat + ',' + e.lon) : '';
  const site = e.book || e.site || e.url;
  const row = (k, v) => v ? `<div><dt>${k}</dt><dd>${v}</dd></div>` : '';
  const a = (u, t) => `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${t}</a>`;
  $('sheetBody').innerHTML = `<div class="shut"><button data-close>Fermer</button>${navigator.share && e.url ? '<button data-share>Partager</button>' : ''}</div>
${e.img ? `<img class="hero" src="${esc(e.img)}" alt="${esc(e.alt)}" referrerpolicy="no-referrer">` : plate(e, 'wide')}${e.img && e.credit ? `<p class="credit">${esc(e.credit)}</p>` : ''}
<div class="in"><h2 id="sheetTitle">${esc(e.title)}</h2><p class="${when(e)[1] ? 'urgent' : ''}">${esc(when(e)[0])}</p>
<div class="act">${site ? `<a class="main" href="${esc(site)}" target="_blank" rel="noopener noreferrer">${e.book ? 'Réserver' : 'Voir le site'}</a>` : ''}
<button data-save="${esc(e.id)}" aria-pressed="${on}"><i></i>${on ? 'Dans ma liste' : 'À voir'}</button><button data-seen="${esc(e.id)}" aria-pressed="${seen}"><i></i>${seen ? 'Vue' : 'Déjà vue ?'}</button></div>
${e.lead ? `<p class="lead">${esc(e.lead)}</p>` : ''}
<dl>${row('Dates', esc(e.start === e.end ? nice(e.start, 1) : `Du ${nice(e.start, 1)} au ${nice(e.end, 1)}`))}${row('Horaires', esc(e.hours))}
${row('Lieu', esc([e.venue, addr].filter(Boolean).join('\n')) + (go ? '\n' + a(go, 'Itinéraire') : ''))}${row('Tarif', esc([cap(e.price), e.priceText].filter(Boolean).join('\n')))}
${row('Réservation', e.needBook ? 'Obligatoire' : '')}${row('Public', esc(e.audience))}${row('Accès', esc(e.transport))}${row('Accessibilité', esc(cap((e.access || []).join(', '))))}
${row('Thèmes', esc((e.tags || []).join(', ')))}${row('Contact', esc([e.phone, e.mail].filter(Boolean).join('\n')))}
${row('Source', [e.url ? a(e.url, esc(e.src)) : esc(e.src), ...(e.also || []).map(x => a(x.url, esc(x.src)))].join('\n'))}</dl>
${(e.desc || '').split(/\n{2,}/).filter(Boolean).map(p => `<p class="desc">${esc(p).replace(/\n/g, '<br>')}</p>`).join('')}</div>`;
}
function open(id) {
  const e = byId(id); if (!e) return;
  current = e; sheet(e); $('sheet').showModal(); $('sheet').scrollTop = 0; document.body.style.overflow = 'hidden';
  history.pushState({ sheet: 1 }, '');
}
// Le bouton retour d'Android ferme la fiche au lieu de quitter l'appli.
addEventListener('popstate', () => { if ($('sheet').open) $('sheet').close(); });
$('sheet').addEventListener('close', () => { document.body.style.overflow = ''; current = null; if (history.state?.sheet) history.back(); });
$('sheet').addEventListener('click', e => { if (e.target === $('sheet')) $('sheet').close(); });
if (history.state?.sheet) history.replaceState(null, '');

function keep(id, change) {
  const e = byId(id); if (!e) return;
  if (change === 'seen') { if (saved[id]?.seen) saved[id].seen = false; else saved[id] = { ...saved[id], e: slim(e), seen: true }; }
  else if (saved[id]) delete saved[id]; else saved[id] = { e: slim(e), seen: false };
  store.set('saved', saved);
}
// Copie conservée pour que la liste survive au retrait de la fiche d'origine.
const slim = ({ T, V, find, desc, ...e }) => ({ ...e, desc: (desc || '').slice(0, 1200) });

/* ---- actions ---- */
document.addEventListener('click', ev => {
  const b = ev.target.closest('button'); if (!b) return;
  const d = b.dataset;
  if (d.tab) { S.tab = d.tab; S.sort = SORTS[d.tab]; draw(); }
  else if (d.open) open(d.open);
  else if ('close' in d) $('sheet').close();
  else if ('share' in d) navigator.share({ title: current.title, text: `${current.title}, ${where(current)}`, url: current.url }).catch(() => { });
  else if (d.save || d.seen) {
    const id = d.save || d.seen, e = byId(id), inSheet = !!b.closest('dialog'), y = scrollY;
    keep(id, d.seen ? 'seen' : 'save');
    if (inSheet) { sheet(e); $('sheetBody').querySelector(d.seen ? '[data-seen]' : '[data-save]').focus({ preventScroll: true }); }
    if (S.tab === 'mine' || S.map) draw();
    else {
      const c = $('list').querySelector(`[data-save="${CSS.escape(id)}"]`)?.closest('li');
      if (c) { const n = document.createElement('ul'); n.innerHTML = card(e); c.replaceWith(n.firstElementChild); }
      const k = Object.keys(saved).length; $('tabs').lastElementChild.textContent = 'Ma liste' + (k ? ` (${k})` : '');
      if (!inSheet) $('list').querySelector(`[data-save="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
    }
    scrollTo(0, y);
  }
});
let typing; $('q').addEventListener('input', () => { clearTimeout(typing); typing = setTimeout(() => { S.q = $('q').value; draw(); }, 150); });
$('q').addEventListener('keydown', e => { if (e.key === 'Enter') e.target.blur(); });
for (const k of ['place', 'arr', 'theme']) $(k).addEventListener('change', () => { S[k] = $(k).value; draw(); });
$('day').addEventListener('change', () => { S.day = $('day').value || today; draw(); });
$('free').onclick = () => { S.free = !S.free; draw(); };
$('acts').onclick = () => { S.acts = !S.acts; draw(); };
$('mapBtn').onclick = () => { S.map = !S.map; draw(); };
$('reset').onclick = () => { Object.assign(S, blank); draw(); };
$('refresh').onclick = refresh;
$('sort').addEventListener('change', () => {
  const v = $('sort').value;
  if (v !== 'near' || here) { S.sort = v; return draw(); }
  const fail = () => { $('notice').textContent = 'Position indisponible. Autorisez la localisation pour trier par distance.'; $('notice').hidden = false; $('sort').value = S.sort; };
  if (!navigator.geolocation) return fail();
  navigator.geolocation.getCurrentPosition(p => { here = { lat: p.coords.latitude, lon: p.coords.longitude }; S.sort = 'near'; $('notice').hidden = true; draw(); }, fail, { timeout: 10000, maximumAge: 300000 });
});
const stale = () => !raw || Date.now() - raw.at > 3 * 36e5;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  const t = iso(new Date()); if (t !== today) { if (S.day === today) S.day = t; today = t; if (!$('sheet').open) draw(); }
  if (stale() && !$('sheet').open) refresh();
});

(async () => {
  options(); draw();
  const c = await readCache(); if (c) use(c);
  if (stale()) refresh();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => { });
})();
