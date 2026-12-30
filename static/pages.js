/* pages.js — Sayfa yönlendirici + tam sayfa listeler
 *
 *  renderRoute(hash) → router.js'in çağırdığı tek giriş noktası (app.js bağlar)
 *    ""           ana sayfa
 *    izlenenler   Son izlenenler (Bugün / Dün / Bu hafta / Daha eski)
 *    favoriler    Favoriler
 *    yeni         Son eklenenler
 *    tum          Tüm videolar
 *    klasorler    Tüm klasörler
 *    etiketler    Etiket / favori filtresi
 *    karsilama    Karşılama sayfası (açılışta, tercih açıksa)
 *    k-<slug>     Klasör sayfası (alt klasör kartları + içerik)
 */

import { state }                      from './state.js';
import { api, esc }                   from './utils.js';
import { icon }                       from './icons.js';
import { showView }                   from './views.js';
import { destroyViewer }              from './gallery.js';
import { go, nodeForSlug }            from './router.js';
import { topFolders }                from './tree.js';
import { index, videoCard, folderCard, getDurations,
         allVideosCard, videoCount }  from './cards.js';
import { renderHomePage }             from './home.js';
import { openFolder, showFilters }    from './content.js';
import { flowInto }                  from './numbers.js';
import { renderWelcome }             from './welcome.js';

let _token = 0;                      // hızlı gezinmede eski asenkron sonuçları atmak için

// ── Koleksiyon tanımları ──────────────────────────────────────────────────
const COLL = {
  izlenenler: { title: 'Son izlenenler', empty: 'Henüz izlenen video yok.' },
  favoriler:  { title: 'Favoriler',      empty: 'Henüz favori yok. Bir kartın üstündeki yıldıza tıklayın.' },
  yeni:       { title: 'Son eklenenler', empty: 'Video bulunamadı.' },
  tum:        { title: 'Tüm videolar',   empty: 'Video bulunamadı.' },
};

async function loadItems(kind) {
  const { byPath, allVideos } = index();
  if (kind === 'izlenenler') {
    const r = await api('/api/watch/recent?limit=100').catch(() => ({ items: [] }));
    return (r.items || []).filter(f => f.type === 'video');
  }
  if (kind === 'favoriler') {
    const r = await api('/api/favorites').catch(() => ({ favorites: [] }));
    return (r.favorites || []).map(p => byPath.get(p)).filter(f => f && f.type === 'video');
  }
  if (kind === 'yeni') return [...allVideos].sort((a, b) => b.mtime - a.mtime);
  return [...allVideos];
}

// ── Sıralama / gruplama ───────────────────────────────────────────────────
const tr = (a, b) => a.localeCompare(b, 'tr', { numeric: true, sensitivity: 'base' });

function sortItems(items, mode) {
  const a = [...items];
  if (mode === 'ad')   a.sort((x, y) => tr(x.name, y.name));
  if (mode === 'sure') a.sort((x, y) => (y.duration || 0) - (x.duration || 0) || tr(x.name, y.name));
  return a;
}

function dayGroup(ts) {
  const d0 = new Date(); d0.setHours(0, 0, 0, 0);
  const d  = new Date(ts * 1000); d.setHours(0, 0, 0, 0);
  const diff = Math.round((d0 - d) / 86400000);
  if (diff <= 0) return 'Bugün';
  if (diff === 1) return 'Dün';
  if (diff <= 6) return 'Bu hafta';
  return 'Daha eski';
}

// ── Ortak sayfa iskeleti ──────────────────────────────────────────────────
function pageShell(page, title, count, unit, sortOptions, onSort) {
  state.currentNode = null;
  state.navStack    = [];
  destroyViewer();
  showView(page);
  document.getElementById('breadcrumb').innerHTML = '';
  const content = document.getElementById('content');
  content.innerHTML = '';

  const head = document.createElement('div');
  head.className = 'page-head';
  head.innerHTML = `
    <h1>${esc(title)}</h1>
    <span class="page-count"></span>
    <span class="sp"></span>
    <label class="sort">Sırala
      <select>${sortOptions.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select>
    </label>`;
  const body = document.createElement('div');
  body.className = 'page-body';
  content.append(head, body);
  flowInto(head.querySelector('.page-count'), count, { suffix: ' ' + unit, from: 0 });
  head.querySelector('select').addEventListener('change', e => onSort(e.target.value));
  return body;
}

function emptyBlock(text, ic = 'film') {
  const d = document.createElement('div');
  d.className = 'page-empty';
  d.innerHTML = `${icon(ic, { size: 34 })}<p>${esc(text)}</p>`;
  return d;
}

// ── Koleksiyon sayfası ────────────────────────────────────────────────────
async function collectionPage(kind, token) {
  const cfg = COLL[kind];
  const content = document.getElementById('content');
  state.currentNode = null; state.navStack = [];
  destroyViewer();
  showView(kind);
  document.getElementById('breadcrumb').innerHTML = '';
  content.innerHTML = '<div class="page-empty"><p>Yükleniyor…</p></div>';

  const [items, durs, watched] = await Promise.all([
    loadItems(kind),
    getDurations(),
    kind === 'izlenenler' ? Promise.resolve(null)
                          : api('/api/watch/recent?limit=100').catch(() => ({ items: [] })),
  ]);
  if (token !== _token) return;                    // bu arada başka sayfaya geçildi

  const wm = new Map(((watched && watched.items) || []).map(f => [f.path, f]));
  const list = items.map(f => {
    const w = wm.get(f.path);
    return {
      ...f,
      duration: f.duration > 0 ? f.duration : (durs[f.path] || 0),
      progress: f.progress ?? (w ? w.progress : 0),
    };
  });

  const grouped = kind === 'izlenenler';
  const draw = body => mode => {
    body.innerHTML = '';
    if (!list.length) { body.appendChild(emptyBlock(cfg.empty)); return; }
    const sorted = (grouped && mode === 'default') ? list : sortItems(list, mode);
    const grid = document.createElement('div');
    grid.className = 'page-grid vid-grid';
    if (grouped && mode === 'default') {
      let last = null;
      sorted.forEach((f, i) => {
        const g = dayGroup(f.updated_at);
        if (g !== last) {
          const h = document.createElement('h3');
          h.className = 'grp';
          h.textContent = g;
          grid.appendChild(h);
          last = g;
        }
        grid.appendChild(videoCard(f, sorted, i));
      });
    } else {
      sorted.forEach((f, i) => grid.appendChild(videoCard(f, sorted, i)));
    }
    body.appendChild(grid);
  };

  let render;
  const body = pageShell(kind, cfg.title, list.length, 'video',
    [['default', 'Varsayılan'], ['ad', 'Ada göre'], ['sure', 'Süreye göre']],
    v => render(v));
  render = draw(body);
  render('default');
}

// ── Klasörler sayfası ─────────────────────────────────────────────────────
function foldersPage() {
  const nodes = topFolders(state.tree);
  let render;
  const body = pageShell('klasorler', 'Klasörler', nodes.length, 'klasör',
    [['default', 'Varsayılan'], ['ad', 'Ada göre'], ['sayi', 'Video sayısına göre']],
    v => render(v));
  render = mode => {
    body.innerHTML = '';
    let arr = [...nodes];
    if (mode === 'ad')   arr.sort((a, b) => tr(a.name, b.name));
    if (mode === 'sayi') arr.sort((a, b) => videoCount(b) - videoCount(a) || tr(a.name, b.name));
    const grid = document.createElement('div');
    grid.className = 'page-grid fold-grid';
    grid.appendChild(allVideosCard());
    arr.forEach(n => grid.appendChild(folderCard(n)));
    body.appendChild(grid);
  };
  render('default');
}


// ── Bulunamayan klasör ────────────────────────────────────────────────────
function missingPage() {
  state.currentNode = null; state.navStack = [];
  destroyViewer();
  showView('folder');
  document.getElementById('breadcrumb').innerHTML = '';
  const content = document.getElementById('content');
  content.innerHTML = '';
  const box = emptyBlock(state.unavailable.length
    ? 'Bu klasör bulunamadı. Disk bağlı mı?' : 'Bu klasör bulunamadı.', 'folder');
  const b = document.createElement('button');
  b.className = 'btn-accent';
  b.textContent = 'Ana sayfa';
  b.addEventListener('click', () => go(''));
  box.appendChild(b);
  content.appendChild(box);
}

// ── Yönlendirici girişi ───────────────────────────────────────────────────
export function renderRoute(h) {
  const token = ++_token;
  state.currentNode = null;
  document.getElementById('content').scrollTop = 0;

  // Karşılama sayfası: üst şerit ve dock gizlenir (body.welcome-mode)
  document.body.classList.toggle('welcome-mode', h === 'karsilama');
  if (h === 'karsilama') { renderWelcome(); return; }

  // Ağaç boşsa (disk bağlı değil / klasör yok) ana sayfa uygun mesajı gösterir
  if (!h || !state.tree.length) { renderHomePage(); return; }

  if (COLL[h])           { collectionPage(h, token); return; }
  if (h === 'klasorler') { foldersPage(); return; }
  if (h === 'etiketler') { showFilters(); return; }
  if (h.startsWith('k-')) {
    const n = nodeForSlug(h);
    if (n) openFolder(n); else missingPage();
    return;
  }
  renderHomePage();                                // bilinmeyen adres → ana sayfa
}
