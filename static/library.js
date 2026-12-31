/* library.js — Kütüphane görünümü: solda kaynaklar, ortada liste/ızgara, sağda detay
 *
 *  renderLibrary(hash)  → router çağırır. Adresler: "" (Tümü) · favoriler · izlenenler · yeni ·
 *                         tum (yalnız video) · t-<etiket id> · k-<klasör slug>
 *
 *  Koleksiyon = izlenen klasörlerden biri. Birden çok klasör bağlıyken sol üstten seçilir;
 *  Tümü, favoriler, etiketler, son izlenenler ve arama yalnızca seçili koleksiyonu gösterir.
 *  initLibrary()        → arama, klavye ve oynatıcı kapanışını bağlar
 *
 *  Uzun listeler CHUNK'lar halinde çizilir (aşağı kaydırdıkça devamı gelir), böylece
 *  binlerce dosyada sayfa takılmaz.
 */

import { state }                      from './state.js';
import { api, esc, fmt_size, fmt_date, thumbToUrl, ext_label, toast } from './utils.js';
import { icon }                       from './icons.js';
import { go, slugFor, nodeForSlug, currentRoute } from './router.js';
import { showLibrary }                from './views.js';
import { stripExt, fmtDur, getDurations } from './cards.js';
import { openAudioPlayer }            from './player.js';
import { openPlayerFrom }             from './transition.js';
import { openImages }                 from './gallery.js';
import { attachScrub }                from './scrub.js';
import { revealButton }               from './reveal.js';
import { cardSize, viewMode, setViewMode } from './prefs.js';
import { tagPicker }                  from './tagpicker.js';

const CHUNK = 100;
const $ = id => document.getElementById(id);

let _tree = null;            // verinin ait olduğu ağaç (yenilenince tekrar yüklenir)
let _files = [];             // ağaçtaki tüm dosyalar
let _tags = [];              // [{id,name,color}]
let _fileTags = new Map();   // yol → [etiket id]
let _favs = new Set();
let _recent = [];
let _durs = {};
let _list = [];              // ekrandaki süzülmüş liste
let _shown = 0;
let _sel = null;             // seçili dosyanın yolu
let _route = '';
let _token = 0;
let _observer = null;
let _root = null;            // seçili koleksiyon (izlenen klasör düğümü)
let _revealed = null;        // ağaçta yolu en son açılan klasör
let _mine = [];              // seçili koleksiyonun dosyaları
const ROOT_KEY = 'mediago.root';
const OPEN_KEY = 'mediago.open';
const TYPE_KEY = 'mediago.type';
const TAB_KEY  = 'mediago.sidetab';
const read  = k => { try { return localStorage.getItem(k); } catch (_) { return null; } };
const write = (k, v) => { try { localStorage.setItem(k, v); } catch (_) {} };

// Tür süzgeci tek seçimdir: tüm klasör, etiket ve koleksiyonlarda geçerli
let _type = read(TYPE_KEY) || '';   // tür süzgeci: '' | video | image | audio
let _tagQuery = '';
const shown = f => !_type || f.type === _type;
const _open = new Set((() => { try { return JSON.parse(read(OPEN_KEY)) || []; } catch (_) { return []; } })());
const _converting = new Map();   // yol → düğme yazısı

const tr = (a, b) => a.localeCompare(b, 'tr', { numeric: true, sensitivity: 'base' });
/** Arama katlaması: büyük/küçük harf, ı/i ve aksan farkı yok sayılır */
export const fold = s => String(s).trim().toLocaleLowerCase('tr')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'i').replace(/\s+/g, ' ');

const post = (url, body) => api(url, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
});

// ── Veri ──────────────────────────────────────────────────────────────────
async function loadRecent() {
  // 100 kayıt: koleksiyona göre süzüldükten sonra da yeterince video kalsın
  const r = await api('/api/watch/recent?limit=100').catch(() => ({ items: [] }));
  _recent = (r.items || []).filter(f => f.type === 'video');
}

async function ensureData() {
  if (_tree === state.tree) return;
  const tree = state.tree;
  const [tags, fileTags, favs] = await Promise.all([
    api('/api/tags').catch(() => []),
    api('/api/file-tags').catch(() => ({ files: {} })),
    api('/api/favorites').catch(() => ({ favorites: [] })),
    loadRecent(),
  ]);
  _tags = Array.isArray(tags) ? tags : [];
  _fileTags = new Map(Object.entries(fileTags.files || {}));
  _favs = new Set(favs.favorites || []);
  _files = [];
  const walk = n => {
    for (const f of n.files || []) _files.push({ ...f, folder: n.name });
    (n.children || []).forEach(walk);
  };
  tree.forEach(walk);
  _durs = {};
  getDurations().then(d => { if (tree === state.tree) { _durs = d; draw(true); } });
  _tree = tree;
}

const tagsOf = path => {
  const ids = new Set(_fileTags.get(path) || []);
  return _tags.filter(t => ids.has(t.id));
};
const chip = (t, removable) =>
  `<span class="chip" style="--c:${esc(t.color)}">${esc(t.name)}${removable
    ? `<button type="button" data-remove="${t.id}" title="Etiketi kaldır">×</button>` : ''}</span>`;

// ── Koleksiyon ────────────────────────────────────────────────────────────
const inside = (path, node) => path.startsWith(node.path.replace(/\/$/, '') + '/');
const recentHere = () => _recent.filter(f => _root && inside(f.path, _root) && shown(f)).slice(0, 20);

/** Seçili koleksiyonu belirle: başka koleksiyondaki bir klasöre gidilirse ona geçilir. */
function pickRoot() {
  const node = _route.startsWith('k-') ? nodeForSlug(_route) : null;
  const wanted = node
    ? state.tree.find(r => r === node || inside(node.path, r))
    : state.tree.find(r => r.path === read(ROOT_KEY));
  _root = wanted || state.tree[0] || null;
  if (_root) write(ROOT_KEY, _root.path);
  _mine = _root ? _files.filter(f => inside(f.path, _root)) : [];
}

/** Seçili koleksiyonda kullanılan etiketler: id → dosya sayısı */
function tagCounts(filter = () => true) {
  const counts = new Map();
  for (const f of _mine.filter(filter)) for (const id of _fileTags.get(f.path) || []) counts.set(id, (counts.get(id) || 0) + 1);
  return counts;
}

// ── Süzme ─────────────────────────────────────────────────────────────────
function scope() {
  const h = _route;
  if (h === 'favoriler')  return { title: 'Favoriler', items: _mine.filter(f => _favs.has(f.path)) };
  if (h === 'izlenenler') {
    const by = new Map(_mine.map(f => [f.path, f]));
    return { title: 'Son izlenenler', items: recentHere().map(f => by.get(f.path)).filter(Boolean) };
  }
  if (h === 'yeni') return { title: 'Son eklenenler', items: [..._mine].sort((a, b) => b.mtime - a.mtime) };
  if (h === 'tum')  return { title: 'Tüm videolar', items: _mine.filter(f => f.type === 'video') };
  if (h.startsWith('t-')) {
    const t = _tags.find(x => x.id === Number(h.slice(2)) && tagCounts().has(x.id));
    if (t) return { title: t.name, items: _mine.filter(f => (_fileTags.get(f.path) || []).includes(t.id)) };
  }
  if (h.startsWith('k-')) {
    const n = nodeForSlug(h);
    if (!n) return { title: 'Klasör bulunamadı', items: [] };
    return { title: n.name, node: n, items: _mine.filter(f => inside(f.path, n)) };
  }
  return { title: 'Tümü', home: true, items: _mine };
}

// ── Sol sütun ─────────────────────────────────────────────────────────────
function drawSide() {
  const side = $('libSide');
  const top = side.scrollTop;
  side.innerHTML = '';
  const head = t => side.insertAdjacentHTML('beforeend', `<h4>${t}</h4>`);
  const row = (route, label, count, { dot, depth = 0, ic, into = side } = {}) => {
    const b = document.createElement('button');
    b.type = 'button';
    const active = route === _route || (route === '' && (_route === 'klasorler' || _route === 'etiketler'));
    b.className = 'side-row' + (active ? ' on' : '');
    b.style.paddingLeft = `${8 + depth * 14}px`;
    b.title = label;
    b.innerHTML = `${dot ? `<i class="dot" style="background:${esc(dot)}"></i>` : ic ? icon(ic, { size: 14 }) : ''}
      <span>${esc(label)}</span><em>${count}</em>`;
    b.addEventListener('click', () => go(route));
    into.appendChild(b);
  };

  if (state.tree.length > 1) {
    head('Koleksiyon');
    const sel = document.createElement('select');
    sel.className = 'root-select';
    sel.setAttribute('aria-label', 'Koleksiyon');
    state.tree.forEach(r => sel.add(new Option(r.name, r.path, false, r === _root)));
    sel.addEventListener('change', () => {
      write(ROOT_KEY, sel.value);
      _sel = null;
      if (_route) go(''); else draw();
    });
    side.appendChild(sel);
  }

  head('Kitaplık');
  row('', 'Tümü', _mine.filter(shown).length, { ic: 'layers' });
  row('favoriler', 'Favoriler', _mine.filter(f => _favs.has(f.path) && shown(f)).length, { ic: 'star' });

  // Klasörler ve etiketler ayrı sekmelerde
  const tab = read(TAB_KEY) === 'tags' ? 'tags' : 'folders';
  const tabs = document.createElement('div');
  tabs.className = 'seg side-tabs';
  tabs.innerHTML = [['folders', 'Klasörler'], ['tags', 'Etiketler']]
    .map(([v, l]) => `<button type="button" data-tab="${v}" class="${tab === v ? 'on' : ''}">${l}</button>`).join('');
  tabs.querySelectorAll('button').forEach(b => b.addEventListener('click', () => { write(TAB_KEY, b.dataset.tab); drawSide(); }));
  side.appendChild(tabs);

  if (tab === 'tags') drawTags(side, row);
  else drawFolders(side, row);
  side.scrollTop = top;
}

function drawTags(side, row) {
  const counts = tagCounts();
  if (!counts.size) { side.insertAdjacentHTML('beforeend', '<p class="side-empty">Henüz etiket yok</p>'); return; }
  const used = _tags.filter(t => counts.has(t.id)).sort((a, b) => tr(a.name, b.name));
  const visible = tagCounts(shown);
  let find = null;
  if (used.length > 8) {
    find = document.createElement('input');
    find.type = 'search';
    find.className = 'tag-find';
    find.placeholder = 'Etiket ara…';
    find.setAttribute('aria-label', 'Etiket ara');
    find.value = _tagQuery;
    side.appendChild(find);
  }
  const box = document.createElement('div');
  side.appendChild(box);
  used.forEach(t => row(`t-${t.id}`, t.name, visible.get(t.id) || 0, { dot: t.color, into: box }));
  const filter = () => {
    const q = fold(_tagQuery);
    box.querySelectorAll('.side-row').forEach(b => { b.hidden = !!q && !fold(b.title).includes(q); });
  };
  if (find) {
    find.addEventListener('input', () => { _tagQuery = find.value; filter(); });
    filter();
  }
}

// Klasör ağacı: alt klasörler kapalı başlar, okla açılır; seçili klasörün yolu hep açıktır
function drawFolders(side, row) {
  if (!_root?.children?.length) {
    side.insertAdjacentHTML('beforeend', '<p class="side-empty">Alt klasör yok</p>');
    return;
  }
  const selected = _route.startsWith('k-') ? nodeForSlug(_route) : null;
  if (_open.size) side.insertAdjacentHTML('beforeend', '<div class="tree-head"><button type="button">Tümünü kapat</button></div>');
  side.querySelector('.tree-head button')?.addEventListener('click', () => {
    _open.clear();
    write(OPEN_KEY, '[]');
    drawSide();
  });

  const count = n => (n.files || []).filter(shown).length + (n.children || []).reduce((a, c) => a + count(c), 0);
  const walk = (n, depth) => {
    const kids = n.children || [];
    const open = _open.has(n.path);
    const line = document.createElement('div');
    line.className = 'tree-line';
    line.style.paddingLeft = `${depth * 12}px`;
    const t = document.createElement('button');
    t.type = 'button';
    t.className = 'twist' + (open ? ' open' : '');
    if (kids.length) {
      t.innerHTML = icon('chevron-right', { size: 13 });
      t.setAttribute('aria-label', `${n.name}: alt klasörleri ${open ? 'kapat' : 'aç'}`);
      t.setAttribute('aria-expanded', String(open));
      t.addEventListener('click', () => {
        if (open) _open.delete(n.path); else _open.add(n.path);
        write(OPEN_KEY, JSON.stringify([..._open]));
        drawSide();
      });
    } else {
      t.disabled = true;
    }
    line.appendChild(t);
    row(slugFor(n), n.name, count(n), { ic: 'folder', into: line });
    side.appendChild(line);
    if (open) kids.forEach(c => walk(c, depth + 1));
  };
  // Başka yoldan (palet, adres) seçilen klasörün üstleri açılır
  if (selected) {
    const reveal = n => {
      if (n === selected) return true;
      const found = (n.children || []).some(reveal);
      if (found && n !== _root) _open.add(n.path);
      return found;
    };
    if (_revealed !== selected.path) { reveal(_root); _revealed = selected.path; }
  } else {
    _revealed = null;
  }
  _root.children.forEach(c => walk(c, 0));
}

// ── Küçük görsel ──────────────────────────────────────────────────────────
function thumb(f, progress = 0) {
  const el = document.createElement('div');
  el.className = 'th';
  const img = f.type === 'video' ? f.thumb_jpg || f.thumb_sprite : null;
  const src = img ? thumbToUrl(img) : f.type === 'image' ? `/media?path=${encodeURIComponent(f.path)}` : '';
  el.innerHTML = src
    ? `<img src="${src}" loading="lazy" draggable="false" alt=""/>`
    : icon(f.type === 'audio' ? 'music' : 'film', { size: 22 });
  const dur = f.duration || _durs[f.path];
  if (dur > 0) el.insertAdjacentHTML('beforeend', `<span class="htm">${fmtDur(dur)}</span>`);
  if (progress > 0 && progress < 0.95) el.insertAdjacentHTML('beforeend', `<i class="prog" style="width:${progress * 100}%"></i>`);
  return el;
}

// ── Açma ──────────────────────────────────────────────────────────────────
function openFile(f, fromEl) {
  const same = _list.filter(x => x.type === f.type);
  let i = same.findIndex(x => x.path === f.path);
  const list = i < 0 ? [f] : same;
  i = Math.max(0, i);
  if (f.type === 'audio') openAudioPlayer(list, i);
  else if (f.type === 'image') openImages(list, i);
  else openPlayerFrom(fromEl, list, i);
}

// ── Son izlenenler (yalnızca "Tümü"de ve arama yokken) ────────────────────
function drawRecent(visible) {
  const box = $('libRecent');
  const scrolled = box.querySelector('.recent')?.scrollLeft || 0;
  box.innerHTML = '';
  const recent = recentHere();
  box.hidden = !visible || !recent.length;
  if (box.hidden) return;
  box.innerHTML = '<h4>Son izlenenler</h4><div class="recent"></div>';
  const strip = box.querySelector('.recent');
  recent.forEach((f, i) => {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'recent-card';
    card.title = f.name;
    const th = thumb(f, f.progress);
    const name = document.createElement('b');
    name.textContent = stripExt(f.name);
    card.append(th, name);
    card.addEventListener('click', () => openPlayerFrom(th, recent, i));
    attachScrub(th, f);
    strip.appendChild(card);
  });
  strip.scrollLeft = scrolled;
  dragScroll(strip);
}

/** Fareyle basılı tutup sürükleyerek yatay kaydırma (dokunmatikte tarayıcı zaten yapar). */
function dragScroll(el) {
  let from = null, moved = false;
  const stop = () => { from = null; el.classList.remove('dragging'); };
  el.addEventListener('pointerdown', e => {
    moved = false;
    if (e.pointerType === 'mouse' && e.button === 0) from = { x: e.clientX, left: el.scrollLeft };
  });
  el.addEventListener('pointermove', e => {
    if (!from) return;
    if (!(e.buttons & 1)) return stop();
    const dx = e.clientX - from.x;
    if (!moved && Math.abs(dx) < 5) return;
    if (!moved) { moved = true; el.setPointerCapture(e.pointerId); el.classList.add('dragging'); }
    el.scrollLeft = from.left - dx;
  });
  el.addEventListener('pointerup', stop);
  el.addEventListener('pointercancel', stop);
  // sürükleme bitince gelen tıklama videoyu açmasın
  el.addEventListener('click', e => { if (moved) { e.stopPropagation(); e.preventDefault(); moved = false; } }, true);
}

// ── Orta sütun ────────────────────────────────────────────────────────────
function item(f) {
  const grid = viewMode() === 'grid';
  const el = document.createElement('div');
  el.className = (grid ? 'card' : 'row') + (f.path === _sel ? ' on' : '');
  el.dataset.path = f.path;
  el.tabIndex = -1;
  const fav = _favs.has(f.path);
  const star = `<button type="button" class="star${fav ? ' on' : ''}" title="Favori">${icon('star', { size: 14, fill: fav })}</button>`;
  const tags = tagsOf(f.path).map(t => chip(t)).join('');
  const th = thumb(f);
  if (grid) {
    el.innerHTML = `<b title="${esc(f.name)}">${esc(stripExt(f.name))}</b>
      <small>${esc(f.folder)} · ${fmt_size(f.size)}</small><div class="chips">${tags}</div>${star}`;
    el.prepend(th);
    attachScrub(th, f);
  } else {
    el.innerHTML = `<b title="${esc(f.name)}">${esc(stripExt(f.name))}</b>
      <div class="chips">${tags}</div><span class="num">${fmt_size(f.size)}</span><span class="num">${fmt_date(f.mtime)}</span>${star}`;
    el.prepend(th);
  }
  const show = revealButton(f.path, { cls: 'reveal' });
  show.addEventListener('dblclick', e => e.stopPropagation());
  el.querySelector('.star').before(show);
  el.addEventListener('click', () => select(f.path));
  el.addEventListener('dblclick', () => openFile(f, th));
  el.querySelector('.star').addEventListener('click', e => { e.stopPropagation(); toggleFav(f.path); });
  el.querySelector('.star').addEventListener('dblclick', e => e.stopPropagation());
  return el;
}

// Satırda en az dört kart (dar pencerede 130px'in altına inmez); ayardaki boyut küçükse daha çok
const gridColumns = () => `repeat(auto-fill, minmax(max(130px, min(${cardSize()}px, calc((100% - 36px) / 4))), 1fr))`;

function appendChunk() {
  const box = $('libList').querySelector('.items');
  if (!box) return;
  const frag = document.createDocumentFragment();
  _list.slice(_shown, _shown + CHUNK).forEach(f => frag.appendChild(item(f)));
  _shown = Math.min(_list.length, _shown + CHUNK);
  box.appendChild(frag);
}

function watchEnd() {
  _observer?.disconnect();
  const end = $('libList').querySelector('.end');
  if (!end) return;
  _observer = new IntersectionObserver(es => {
    if (!es[0].isIntersecting || _shown >= _list.length) return;
    appendChunk();
    watchEnd();                       // uç hâlâ görünüyorsa bir parça daha
  }, { root: $('libMain'), rootMargin: '800px' });
  _observer.observe(end);
}

/** Her şeyi yeniden çiz. keep=true: kaydırma konumu ve yüklenmiş parça sayısı korunur. */
function draw(keep = false) {
  if (!state.loaded || _tree !== state.tree) return;
  const main = $('libMain');
  const top = main.scrollTop;
  const want = keep ? Math.max(_shown, CHUNK) : CHUNK;
  pickRoot();
  const q = fold($('search').value);
  const s = scope();

  let items = s.items.filter(shown);
  if (q) items = items.filter(f => fold(`${f.name} ${f.folder} ${tagsOf(f.path).map(t => t.name).join(' ')}`).includes(q));
  if (_route !== 'yeni' && _route !== 'izlenenler') items = [...items].sort((a, b) => tr(a.name, b.name));
  _list = items;
  if (!_list.some(f => f.path === _sel)) _sel = _list[0]?.path || null;

  drawSide();
  $('libNotice').innerHTML = state.unavailable.length
    ? `<p class="notice" title="${esc(state.unavailable.join('\n'))}">${icon('hard-drive', { size: 14 })}
       ${state.unavailable.length} izlenen klasöre ulaşılamıyor. Disk bağlı mı?</p>` : '';
  drawRecent(s.home && !q);

  const head = $('libHead');
  const mode = viewMode();
  const typeBtn = (v, l) => `<button type="button" data-type="${v}" class="${_type === v ? 'on' : ''}">${l}</button>`;
  head.innerHTML = `<h4>${esc(s.title)} · ${_list.length}</h4>
    <div class="seg">${typeBtn('', 'Hepsi')}${typeBtn('video', 'Video')}${typeBtn('image', 'Resim')}${typeBtn('audio', 'Ses')}</div>
    <span class="sp"></span>
    <div class="seg">
      <button type="button" data-view="list" class="${mode === 'list' ? 'on' : ''}">${icon('list', { size: 14 })} Liste</button>
      <button type="button" data-view="grid" class="${mode === 'grid' ? 'on' : ''}">${icon('layout-grid', { size: 14 })} Izgara</button>
    </div>`;
  if (s.node) head.querySelector('h4').after(revealButton(s.node.path, { dir: true, cls: 'btn-line', label: 'Klasörü aç' }));
  head.querySelectorAll('[data-type]').forEach(b => b.addEventListener('click', () => { _type = b.dataset.type; write(TYPE_KEY, _type); draw(); }));
  head.querySelectorAll('[data-view]').forEach(b => b.addEventListener('click', () => { setViewMode(b.dataset.view); draw(); }));

  const box = $('libList');
  if (!_list.length) {
    box.innerHTML = `<div class="page-empty"><p>${!state.tree.length
      ? 'Henüz klasör yok ya da klasörlere ulaşılamıyor. Ayarlar’dan klasör ekleyebilirsiniz.'
      : _type ? 'Bu türde dosya yok. Üstteki “Hepsi” ile tümünü görebilirsiniz.' : 'Burada gösterilecek dosya yok.'}</p></div>`;
  } else {
    box.innerHTML = `<div class="items ${mode === 'grid' ? 'media-grid' : 'rows'}"></div><div class="end"></div>`;
    if (mode === 'grid') box.firstChild.style.gridTemplateColumns = gridColumns();
    _shown = 0;
    do appendChunk(); while (_shown < Math.min(want, _list.length));
    watchEnd();
  }
  main.scrollTop = keep ? top : 0;
  drawDetail();
}

function select(path) {
  _sel = path;
  $('libList').querySelectorAll('.items > *').forEach(e => e.classList.toggle('on', e.dataset.path === path));
  drawDetail();
}

// ── Sağ sütun ─────────────────────────────────────────────────────────────
function drawDetail() {
  const box = $('libDetail');
  const f = _list.find(x => x.path === _sel);
  if (!f) { box.innerHTML = ''; return; }
  const fav = _favs.has(f.path);
  const dur = _durs[f.path];
  box.innerHTML = `
    <h3>${esc(stripExt(f.name))}</h3>
    <div class="actions">
      <button type="button" class="btn-accent" data-a="open">${icon(f.type === 'image' ? 'maximize' : 'play', { size: 13, fill: f.type !== 'image' })} ${f.type === 'image' ? 'Görüntüle' : 'Oynat'}</button>
      <button type="button" class="btn-line" data-a="fav">${icon('star', { size: 13, fill: fav })} ${fav ? 'Favoride' : 'Favori'}</button>
    </div>
    <h4>Etiketler</h4>
    <div class="chips">${tagsOf(f.path).map(t => chip(t, true)).join('') || '<span class="side-empty">Henüz etiket yok</span>'}</div>
    <div class="picker"></div>
    <dl>
      <dt>Klasör</dt><dd>${esc(f.folder)}</dd>
      <dt>Tür</dt><dd>${esc(ext_label(f))}</dd>
      ${dur ? `<dt>Süre</dt><dd>${fmtDur(dur)}</dd>` : ''}
      <dt>Boyut</dt><dd>${fmt_size(f.size)}</dd>
      <dt>Tarih</dt><dd>${fmt_date(f.mtime)}</dd>
    </dl>
    <div class="actions more"></div>`;

  const th = thumb(f);
  th.classList.add('big');
  box.prepend(th);
  attachScrub(th, f);
  th.addEventListener('click', () => openFile(f, th));
  box.querySelector('[data-a="open"]').addEventListener('click', () => openFile(f, th));
  box.querySelector('[data-a="fav"]').addEventListener('click', () => toggleFav(f.path));
  box.querySelectorAll('[data-remove]').forEach(b => b.addEventListener('click', () => removeTag(f.path, Number(b.dataset.remove))));
  const counts = tagCounts();
  box.querySelector('.picker').appendChild(tagPicker({
    tags: _tags.filter(t => counts.has(t.id)),           // yalnızca bu koleksiyonun etiketleri
    applied: new Set(_fileTags.get(f.path) || []),
    count: id => counts.get(id) || 0,
    onPick: name => addTag(f.path, name),
  }));
  const more = box.querySelector('.more');
  more.appendChild(revealButton(f.path, { cls: 'btn-line', label: 'Dosya yöneticisinde göster' }));
  if (f.type === 'video' && CONVERT_FORMATS.has(f.ext)) more.appendChild(convertButton(f));
}

// ── Favori ve etiket işlemleri ────────────────────────────────────────────
async function toggleFav(path) {
  const res = await post('/api/favorite', { file_path: path });
  if (!res.ok) return;
  if (res.favorited) _favs.add(path); else _favs.delete(path);
  toast(res.favorited ? 'Favorilere eklendi' : 'Favorilerden çıkarıldı');
  draw(true);
}

async function addTag(path, name) {
  const res = await post('/api/tags', { file_path: path, name });
  if (!res.ok) { toast('⚠ Etiket eklenemedi'); return; }
  if (!_tags.some(t => t.id === res.tag.id)) _tags = [..._tags, res.tag].sort((a, b) => tr(a.name, b.name));
  _fileTags.set(path, res.file_tags.map(t => t.id));
  draw(true);
  $('libDetail').querySelector('.picker input')?.focus();
}

async function removeTag(path, id) {
  const res = await post('/api/tags/remove', { file_path: path, tag_id: id });
  if (!res.ok) return;
  _fileTags.set(path, res.file_tags.map(t => t.id));
  draw(true);
}

// ── MP4'e dönüştürme (tarayıcının güvenilir oynatamadığı biçimler) ───────
const CONVERT_FORMATS = new Set(['.avi', '.flv', '.wmv', '.vob', '.mkv', '.mov', '.rm', '.rmvb',
  '.asf', '.divx', '.xvid', '.3gp', '.ogv', '.ts']);

function convertLabel(path, text) {
  if (text) _converting.set(path, text); else _converting.delete(path);
  const b = $('libDetail').querySelector('[data-convert]');
  if (b && b.dataset.convert === path) {
    b.textContent = text || 'MP4’e dönüştür';
    b.disabled = !!text;
  }
}

function convertButton(f) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'btn-line';
  b.dataset.convert = f.path;
  b.textContent = _converting.get(f.path) || 'MP4’e dönüştür';
  b.disabled = _converting.has(f.path);
  b.addEventListener('click', async () => {
    convertLabel(f.path, 'Dönüştürülüyor…');
    const res = await post('/api/convert', { path: f.path }).catch(() => ({ error: 'Bağlantı hatası' }));
    if (!res.ok) { toast(`⚠ ${res.error || 'Dönüşüm başlatılamadı'}`); convertLabel(f.path, ''); return; }
    toast(`Dönüşüm başladı: ${f.name}`);
    const timer = setInterval(async () => {
      const s = await api(`/api/convert/status?path=${encodeURIComponent(f.path)}`).catch(() => null);
      if (s?.status === 'running') { convertLabel(f.path, `Dönüştürülüyor %${s.progress}`); return; }
      clearInterval(timer);
      convertLabel(f.path, '');
      toast(s?.status === 'done' ? `✓ Dönüşüm tamamlandı: ${s.output_name}` : `⚠ Dönüşüm hatası ${s?.error || ''}`);
    }, 2000);
  });
  return b;
}

// ── Yönlendirici girişi ───────────────────────────────────────────────────
export async function renderLibrary(route) {
  const token = ++_token;
  showLibrary();
  if (route !== _route) { _route = route; _sel = null; }
  if (!state.loaded) { $('libList').innerHTML = '<div class="page-empty"><p>Yükleniyor…</p></div>'; return; }
  const fresh = _tree !== state.tree;
  if (fresh) await ensureData();
  if (token !== _token) return;
  draw();
}

export function initLibrary() {
  $('search').addEventListener('input', () => {
    if (currentRoute() === 'karsilama') return;
    draw();
  });

  document.addEventListener('player:closed', () => {
    setTimeout(async () => {          // konum kaydı sunucuya ulaşsın
      await loadRecent();
      if ($('main').dataset.view === 'library') draw(true);
    }, 400);
  });

  document.addEventListener('prefs:cardsize', () => {
    const g = $('libList').querySelector('.media-grid');
    if (g) g.style.gridTemplateColumns = gridColumns();
  });

  // ↑ ↓ seç, Enter aç (oynatıcı, ayarlar, ses çubuğu ya da bir pencere açıkken karışma)
  document.addEventListener('keydown', e => {
    if ($('main').dataset.view !== 'library' || state.player.isOpen) return;
    if (!$('settingsOverlay').classList.contains('hidden') || document.querySelector('dialog[open], .viewer-in')) return;
    if (!$('audioBar').classList.contains('hidden')) return;
    if (e.target.closest('input, select, textarea, button')) return;
    const i = _list.findIndex(f => f.path === _sel);
    if (e.key === 'Enter' && i >= 0) { openFile(_list[i], null); return; }
    const d = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!d) return;
    e.preventDefault();
    const n = Math.max(0, Math.min(_list.length - 1, i + d));
    if (n >= _shown) appendChunk();
    select(_list[n].path);
    $('libList').querySelector('.items > .on')?.scrollIntoView({ block: 'nearest' });
  });
}
