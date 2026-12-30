/* home.js — Ana sayfa: "kaldığın yerden devam" hero'su + yatay raflar
 *
 *  renderHomePage() → ana sayfayı gösterir ve güncel verilerle baştan çizer (router çağırır)
 *  initHome()       → favori değişince Favoriler rafını tazeler
 */

import { state }                    from './state.js';
import { api, thumbToUrl, esc }     from './utils.js';
import { icon }                     from './icons.js';
import { showHome }                 from './views.js';
import { topFolders }               from './tree.js';
import { openPlayerFrom }           from './transition.js';
import { destroyViewer }            from './gallery.js';
import { onFilterChange }           from './tags.js';
import { index, stripExt, videoCard, fmtLeft,
         folderCard, allVideosCard } from './cards.js';

const HERO_KEY = 'mediago.heroMin';
let _token = 0;          // eşzamansız çizimlerde eski sonucu atmak için

// ── Yardımcılar ───────────────────────────────────────────────────────────
const $home = () => document.getElementById('home');

function lsGet(k)    { try { return localStorage.getItem(k); } catch (_) { return null; } }
function lsSet(k, v) { try { localStorage.setItem(k, v); }     catch (_) {} }


// ── Raf: sürükleme + oklar + kenar solması ────────────────────────────────
function makeShelf(title, cards, emptyText, href) {
  const sec = document.createElement('section');
  sec.className = 'shelf';
  sec.innerHTML = href
    ? `<h2><a class="shelf-link" href="#${href}">${esc(title)} ${icon('chevron-right', { size: 16 })}</a></h2>`
    : `<h2>${esc(title)}</h2>`;

  if (!cards.length) {
    const p = document.createElement('div');
    p.className = 'shelf-empty';
    p.textContent = emptyText || '';
    sec.appendChild(p);
    return sec;
  }

  const wrap = document.createElement('div');
  wrap.className = 'shelf-wrap';
  wrap.innerHTML = `
    <button class="arr l off" aria-label="Sola">${icon('chevron-left', { size: 18 })}</button>
    <div class="row"></div>
    <button class="arr r off" aria-label="Sağa">${icon('chevron-right', { size: 18 })}</button>`;
  const row = wrap.querySelector('.row');
  cards.forEach(c => row.appendChild(c));
  sec.appendChild(wrap);
  enableShelf(wrap);
  return sec;
}

function enableShelf(wrap) {
  const row = wrap.querySelector('.row');
  const L = wrap.querySelector('.arr.l'), R = wrap.querySelector('.arr.r');

  const upd = () => {
    const max = row.scrollWidth - row.clientWidth, x = row.scrollLeft;
    row.style.setProperty('--fl', x > 4 ? '44px' : '0px');
    row.style.setProperty('--fr', x < max - 4 ? '44px' : '0px');
    L.classList.toggle('off', x <= 4);
    R.classList.toggle('off', x >= max - 4);
  };
  row.addEventListener('scroll', upd, { passive: true });
  if ('ResizeObserver' in window) new ResizeObserver(upd).observe(row);
  requestAnimationFrame(upd);

  L.addEventListener('click', () => row.scrollBy({ left: -row.clientWidth * 0.8, behavior: 'smooth' }));
  R.addEventListener('click', () => row.scrollBy({ left:  row.clientWidth * 0.8, behavior: 'smooth' }));

  // Fareyle sürükleme (atalet dahil). Dokunmatik/kalem: tarayıcının kendi kaydırması.
  let down = false, moved = false, sx = 0, sl = 0, lx = 0, lt = 0, v = 0, raf = 0;

  row.addEventListener('pointerdown', e => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    cancelAnimationFrame(raf);
    down = true; moved = false; v = 0;
    sx = lx = e.clientX; sl = row.scrollLeft; lt = performance.now();
  });
  window.addEventListener('pointermove', e => {
    if (!down) return;
    const dx = e.clientX - sx;
    if (!moved && Math.abs(dx) > 5) { moved = true; row.classList.add('drag'); }
    if (!moved) return;
    row.scrollLeft = sl - dx;
    v = lx - e.clientX; lx = e.clientX; lt = performance.now();
  });
  const end = () => {
    if (!down) return;
    down = false;
    row.classList.remove('drag');
    if (!moved) return;
    if (performance.now() - lt > 80) v = 0;     // durup bıraktıysa atalet yok
    const step = () => {
      if (Math.abs(v) < 0.4) return;
      const before = row.scrollLeft;
      row.scrollLeft += v;
      if (row.scrollLeft === before) return;     // uca ulaştı
      v *= 0.94;
      raf = requestAnimationFrame(step);
    };
    step();
  };
  window.addEventListener('pointerup', end);
  window.addEventListener('pointercancel', end);

  // Sürükleme sonrası oluşan tıklamayı yut
  row.addEventListener('click', e => {
    if (moved) { e.stopPropagation(); e.preventDefault(); moved = false; }
  }, true);
}

// ── Hero ──────────────────────────────────────────────────────────────────
function makeHero(items) {
  const idx = items.findIndex(f => f.position > 5 && f.progress < 0.95);
  if (idx < 0) return null;
  const f = items[idx];

  const hero = document.createElement('div');
  hero.className = 'hero' + (lsGet(HERO_KEY) === '1' ? ' min' : '');
  const bg = f.thumb_jpg
    ? `<img class="hbg" src="${thumbToUrl(f.thumb_jpg)}" draggable="false" alt=""/>`
    : '<div class="hbg"></div>';
  const left = f.duration > 0 ? fmtLeft(f.duration - f.position) : '';
  hero.innerHTML = `
    ${bg}
    <button class="hx" title="Küçült / aç" aria-label="Küçült / aç">${icon('chevron-up', { size: 16 })}</button>
    <div class="hc">
      <span class="hlabel">Kaldığın yerden devam et</span>
      <b title="${esc(f.name)}">${esc(stripExt(f.name))}</b>
      <span class="hsub">${esc(f.folder || '')}${left ? ' · ' + left : ''}</span>
      <div class="hbar"><i style="width:${(f.progress * 100).toFixed(1)}%"></i></div>
      <button class="hbtn">${icon('play', { size: 14, fill: true })} Devam et</button>
    </div>`;

  hero.querySelector('.hx').addEventListener('click', e => {
    e.stopPropagation();
    hero.classList.toggle('min');
    lsSet(HERO_KEY, hero.classList.contains('min') ? '1' : '0');
  });
  hero.addEventListener('click', () => openPlayerFrom(hero.querySelector('.hbg'), items, idx));
  return hero;
}

// ── Boş / erişilemez durumlar ─────────────────────────────────────────────
function emptyState(kind) {
  const box = document.createElement('div');
  box.className = 'home-empty';
  if (kind === 'unavailable') {
    const list = state.unavailable.map(p => `<li>${esc(p)}</li>`).join('');
    box.innerHTML = `
      ${icon('hard-drive', { size: 34 })}
      <h3>Klasörlere ulaşılamıyor</h3>
      <p>Disk bağlı mı? İzlenen klasörler şu an okunamıyor:</p>
      <ul>${list}</ul>
      <button class="btn-accent" data-a="retry">${icon('refresh-cw', { size: 14 })} Tekrar dene</button>`;
  } else {
    box.innerHTML = `
      ${icon('folder', { size: 34 })}
      <h3>Henüz klasör eklenmedi</h3>
      <p>Ayarlar'dan izlenecek bir klasör ekleyin.</p>
      <button class="btn-accent" data-a="settings">${icon('settings', { size: 14 })} Ayarlar</button>`;
  }
  box.addEventListener('click', e => {
    const a = e.target.closest('button')?.dataset.a;
    if (a === 'retry')    document.getElementById('btnRefresh').click();
    if (a === 'settings') document.getElementById('btnSettings').click();
  });
  return box;
}

function missingNote() {
  const n = state.unavailable.length;
  const el = document.createElement('div');
  el.className = 'home-note';
  el.title = state.unavailable.join('\n');
  el.innerHTML = `${icon('hard-drive', { size: 14 })} ${n} izlenen klasöre ulaşılamıyor`;
  return el;
}

// ── Klasörler rafı için kartlar ───────────────────────────────────────────
function folderCards() {
  return [allVideosCard(), ...topFolders(state.tree).map(n => folderCard(n))];
}

// ── Ana çizim ─────────────────────────────────────────────────────────────
async function renderHome() {
  const root = $home();
  if (!root) return;
  const token = ++_token;

  if (!state.tree.length) {
    root.innerHTML = '';
    root.appendChild(emptyState(state.unavailable.length ? 'unavailable' : 'none'));
    return;
  }

  const [recent, added, favs] = await Promise.all([
    api('/api/watch/recent?limit=24').catch(() => ({ items: [] })),
    api('/api/recent/added?limit=24&type=video').catch(() => ({ items: [] })),
    api('/api/favorites').catch(() => ({ favorites: [] })),
  ]);
  if (token !== _token) return;                   // daha yeni bir çizim başladı

  const { byPath } = index();
  const recItems = (recent.items || []).filter(f => f.type === 'video');
  const addItems = (added.items  || []).filter(f => f.type === 'video');
  const favItems = (favs.favorites || [])
    .map(p => byPath.get(p)).filter(f => f && f.type === 'video').slice(0, 24);

  root.innerHTML = '';
  const inner = document.createElement('div');
  inner.className = 'home-inner';
  root.appendChild(inner);

  if (state.unavailable.length) inner.appendChild(missingNote());

  const hero = makeHero(recItems);
  if (hero) inner.appendChild(hero);

  if (recItems.length) {
    inner.appendChild(makeShelf('Son izlenenler', recItems.map((f, i) => videoCard(f, recItems, i)), '', 'izlenenler'));
  }
  const favShelf = makeShelf('Favoriler', favItems.map((f, i) => videoCard(f, favItems, i)),
                             'Henüz favori yok. Bir kartın üstündeki yıldıza tıklayın.', 'favoriler');
  favShelf.id = 'shelfFav';
  inner.appendChild(favShelf);
  if (addItems.length) {
    inner.appendChild(makeShelf('Son eklenenler', addItems.map((f, i) => videoCard(f, addItems, i)), '', 'yeni'));
  }
  inner.appendChild(makeShelf('Klasörler', folderCards(), '', 'klasorler'));
}

// Favori değişince yalnızca Favoriler rafını tazele (hero/kaydırma konumu bozulmasın)
async function refreshFavShelf() {
  const old = document.getElementById('shelfFav');
  if (!old) return;
  const favs = await api('/api/favorites').catch(() => ({ favorites: [] }));
  const { byPath } = index();
  const items = (favs.favorites || [])
    .map(p => byPath.get(p)).filter(f => f && f.type === 'video').slice(0, 24);
  const fresh = makeShelf('Favoriler', items.map((f, i) => videoCard(f, items, i)),
                          'Henüz favori yok. Bir kartın üstündeki yıldıza tıklayın.', 'favoriler');
  fresh.id = 'shelfFav';
  const x = old.querySelector('.row')?.scrollLeft || 0;
  old.replaceWith(fresh);
  const row = fresh.querySelector('.row');
  if (row) row.scrollLeft = x;
}

/** Ana sayfayı göster ve güncel verilerle çiz (router çağırır; logo/dock "Ana sayfa" → go('')). */
export function renderHomePage() {
  state.currentNode = null;
  state.navStack    = [];
  destroyViewer();
  showHome();
  renderHome();
  const h = $home();
  if (h) h.scrollTop = 0;
}

export function initHome() {
  // Favori değişince yalnızca Favoriler rafını tazele (hero/kaydırma konumu bozulmasın)
  onFilterChange(() => { if (document.getElementById('main').dataset.view !== 'view') refreshFavShelf(); });
}
