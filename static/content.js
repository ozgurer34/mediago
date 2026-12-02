/* content.js — Klasör görüntüleme, breadcrumb, medya kartları */
 
import { state }                                    from './state.js';
import { showHome, showView }                       from './views.js';
import { icon }                                     from './icons.js';
import { buildStackFor, topFolders }                   from './tree.js';
import { esc, fmt_size, fmt_date, ext_label,
         thumbToUrl, hashId, count_files, api, toast } from './utils.js';
import { renderImageSection, destroyViewer }        from './gallery.js';
import { renderCardExtras, applyFilters, collectGlobalFiltered,
         onFilterChange, initTagSystem }            from './tags.js';
import { openPlayer, openAudioPlayer } from './player.js';
         
// ── Kart boyutu (px) ──────────────────────────────────────────────────────
export let cardSize = 200;
export function setCardSize(px) {
  cardSize = px;
  document.querySelectorAll('.media-grid').forEach(g => {
    g.style.gridTemplateColumns = `repeat(auto-fill, minmax(${px}px, 1fr))`;
  });
  document.querySelectorAll('.folders-grid').forEach(g => {
    g.style.gridTemplateColumns = `repeat(auto-fill, minmax(${Math.max(120, px * 0.7)}px, 1fr))`;
  });
}
 
// ── Tag sistemi başlat ────────────────────────────────────────────────────
initTagSystem().then(() => {
  onFilterChange(async () => {
    // Filtre aktifse tüm ağaçta ara, yoksa mevcut klasörü göster
    const globalResults = await collectGlobalFiltered(state.tree);
    if (globalResults !== null) {
      _showGlobalFilterResults(globalResults);
    } else if (state.currentNode) {
      renderContent(state.currentNode);
    } else if (document.getElementById('main').dataset.view === 'view') {
      showHome();   // filtre kalktı, açık klasör yok → ana sayfaya dön
    }
  });
});
 
// ── Klasör Göster ─────────────────────────────────────────────────────────
export function showFolder(node, stack = null) {
  state.currentNode = node;
  state.navStack    = stack ?? buildStackFor(node, state.tree) ?? [];
  showView('folder');
  renderBreadcrumb();
  renderContent(node);
}
 
// ── Global filtre sonuçlarını göster ─────────────────────────────────────
async function _showGlobalFilterResults(files, opts = {}) {
  const { title = 'Filtre sonuçları', page = 'tags',
          empty = 'Filtre koşuluna uyan dosya bulunamadı.' } = opts;
  showView(page);
  destroyViewer();
  const content = document.getElementById('content');
  content.innerHTML = '';
 
  // Breadcrumb
  const bc = document.getElementById('breadcrumb');
  bc.innerHTML = `<span class="bc-current">${esc(title)}</span>`;
 
  if (!files.length) {
    content.innerHTML = `
      <div class="welcome">
        <div class="welcome-icon">${icon('star', { size: 40 })}</div>
        <p style="color:var(--text2)">${esc(empty)}</p>
      </div>`;
    return;
  }
 
  const hdr = document.createElement('div');
  hdr.className = 'search-results-header';
  hdr.innerHTML = `<strong>${files.length}</strong> dosya bulundu`;
  content.appendChild(hdr);
 
  const videos = files.filter(f => f.type === 'video');
  const images = files.filter(f => f.type === 'image');
  const audios = files.filter(f => f.type === 'audio');
 
  if (videos.length) renderMediaSection(content, 'Videolar', videos, 'video');
  if (images.length) renderImageSection(content, images);
  if (audios.length) renderMediaSection(content, 'Ses', audios, 'audio');
}
 
// Eski ad korunuyor: karşılama artık ana sayfa.
export function showWelcome() { showHome(); }

// Tüm videolar (geçici düz liste; P4'te tam sayfa ızgaraya dönüşecek)
export function showAllVideos() {
  const vids = [];
  const walk = n => { (n.files || []).forEach(f => f.type === 'video' && vids.push(f)); (n.children || []).forEach(walk); };
  state.tree.forEach(walk);
  vids.sort((a, b) => a.name.localeCompare(b.name, 'tr'));
  state.currentNode = null;
  state.navStack    = [];
  destroyViewer();
  showView('all');
  document.getElementById('breadcrumb').innerHTML = '<span class="bc-current">Tüm videolar</span>';
  const content = document.getElementById('content');
  content.innerHTML = '';
  renderMediaSection(content, 'Videolar', vids, 'video');
}

// Tüm klasörler (geçici; P4'te #klasorler sayfası olacak)
export function showFolders() {
  const nodes = topFolders(state.tree);
  state.currentNode = null;
  // Tek kökte alt klasörlere inerken yol çubuğunda kök de görünsün
  state.navStack = state.tree.length === 1 ? [state.tree[0]] : [];
  showView('folders');
  document.getElementById('breadcrumb').innerHTML = '<span class="bc-current">Klasörler</span>';
  renderContent({ children: nodes, files: [] });
}

// Favoriler (geçici düz liste; P4'te #favoriler sayfası olacak)
export async function showFavorites() {
  const res = await api('/api/favorites').catch(() => ({ favorites: [] }));
  const byPath = new Map();
  const walk = n => { (n.files || []).forEach(f => byPath.set(f.path, f)); (n.children || []).forEach(walk); };
  state.tree.forEach(walk);
  const files = (res.favorites || []).map(p => byPath.get(p)).filter(Boolean);
  state.currentNode = null;
  state.navStack    = [];
  _showGlobalFilterResults(files, {
    title: 'Favoriler', page: 'favorites',
    empty: 'Henüz favori yok. Bir kartın üstündeki yıldıza tıklayın.',
  });
}

// Etiket / favori filtresi (üst şeritteki "Etiketler" düğmesi)
export async function showFilters() {
  const results = await collectGlobalFiltered(state.tree);
  if (results !== null) { _showGlobalFilterResults(results); return; }
  state.currentNode = null;
  state.navStack    = [];
  destroyViewer();
  showView('tags');
  document.getElementById('breadcrumb').innerHTML = '<span class="bc-current">Etiketler</span>';
  document.getElementById('content').innerHTML = `
    <div class="welcome">
      <div class="welcome-icon">${icon('tag', { size: 40 })}</div>
      <p style="color:var(--text2)">Yukarıdaki filtre çubuğundan bir etiket veya favori seçin.</p>
    </div>`;
}

// ── Breadcrumb ────────────────────────────────────────────────────────────
function renderBreadcrumb() {
  const bc = document.getElementById('breadcrumb');
  bc.innerHTML = '';
  (state.navStack || []).forEach((n, i) => {
    const last = i === state.navStack.length - 1;
    const span = document.createElement('span');
    if (last) {
      span.className   = 'bc-current';
      span.textContent = n.name;
    } else {
      span.className   = 'bc-item';
      span.textContent = n.name;
      span.addEventListener('click', () =>
        showFolder(n, state.navStack.slice(0, i + 1)));
    }
    bc.appendChild(span);
    if (!last) {
      const sep = document.createElement('span');
      sep.className   = 'bc-sep';
      sep.textContent = ' / ';
      bc.appendChild(sep);
    }
  });
}
 
// ── İçerik Render ─────────────────────────────────────────────────────────
export function renderContent(node) {
  destroyViewer();
  const content = document.getElementById('content');
  content.innerHTML = '';
 
  // Alt klasörler
  if (node.children?.length) {
    const sec    = document.createElement('div');
    const header = document.createElement('div');
    header.className = 'section-header';
    header.innerHTML = `
      <span class="section-title">Klasörler</span>
      <span class="section-count">${node.children.length}</span>`;
    sec.appendChild(header);
 
    const grid = document.createElement('div');
    grid.className = 'folders-grid';
    grid.style.gridTemplateColumns =
      `repeat(auto-fill, minmax(${Math.max(120, cardSize * 0.7)}px, 1fr))`;
 
    node.children.forEach(child => {
      const card = document.createElement('div');
      card.className = 'folder-card';
      card.innerHTML = `
        <div class="folder-icon">${icon('folder', { size: 22 })}</div>
        <div class="folder-name">${esc(child.name)}</div>
        <div class="folder-meta">${count_files(child)} öğe</div>`;
      card.addEventListener('click', () =>
        showFolder(child, [...(state.navStack || []), child]));
      grid.appendChild(card);
    });
    sec.appendChild(grid);
    content.appendChild(sec);
  }
 
  // Filtrele
  const allFiles = node.files || [];
  const filtered = applyFilters(allFiles);
 
  const videos = filtered.filter(f => f.type === 'video');
  const images = filtered.filter(f => f.type === 'image');
  const audios = filtered.filter(f => f.type === 'audio');
 
  // Filtre aktifse bilgi satırı göster
  const totalFiles = allFiles.length;
  const shownFiles = filtered.length;
  if (totalFiles !== shownFiles) {
    const info = document.createElement('div');
    info.className = 'filter-info';
    info.innerHTML = `<span>${shownFiles} / ${totalFiles} dosya gösteriliyor</span>`;
    content.appendChild(info);
  }
 
  if (videos.length) renderMediaSection(content, 'Videolar', videos, 'video');
  if (images.length) renderImageSection(content, images);
  if (audios.length) renderAudioList(content, audios);
 
  if (!node.children?.length && !filtered.length) {
    const isEmpty = !allFiles.length;
    content.innerHTML += `
      <div class="welcome">
        <div class="welcome-icon">○</div>
        <p style="color:var(--text2)">
          ${isEmpty ? 'Bu klasör boş.' : 'Filtreyle eşleşen dosya bulunamadı.'}
        </p>
      </div>`;
  }
}
 
// ── Video / Ses Bölümü ────────────────────────────────────────────────────
export function renderMediaSection(container, title, files, type) {
  const sec    = document.createElement('div');
  const header = document.createElement('div');
  header.className = 'section-header';
  header.innerHTML = `
    <span class="section-title">${title}</span>
    <span class="section-count">${files.length}</span>`;
  sec.appendChild(header);
 
  const grid = document.createElement('div');
  grid.className = 'media-grid';
  grid.style.gridTemplateColumns =
    `repeat(auto-fill, minmax(${cardSize}px, 1fr))`;
 
  files.forEach((f, i) => {
    const card = makeMediaCard(f, type);
    card.addEventListener('click', () => {
    if (type === 'audio') openAudioPlayer(files, i);
    else openPlayer(files, i);
  });
    grid.appendChild(card);
  });
 
  sec.appendChild(grid);
  container.appendChild(sec);
  
}
 
// ── Medya Kartı ───────────────────────────────────────────────────────────
export function makeMediaCard(f, type) {
  const card = document.createElement('div');
  card.className = 'media-card';
 
  let thumbHtml = '';
 
  if (type === 'video') {
    const hasJpg    = !!f.thumb_jpg;
    const hasSprite = !!f.thumb_sprite;
 
    if (hasJpg || hasSprite) {
      const jpgSrc = hasJpg ? thumbToUrl(f.thumb_jpg) : thumbToUrl(f.thumb_sprite);
      thumbHtml = `
        <div class="media-thumb video-thumb" data-jpg="${jpgSrc}">
          <img class="thumb-static" src="${jpgSrc}" loading="lazy"/>
          <div class="thumb-play-icon">▶</div>
        </div>`;
    } else {
      thumbHtml = `
        <div class="media-thumb video-thumb no-thumb" id="thumb-${hashId(f.path)}">
          <span class="thumb-icon">▶</span>
        </div>`;
    }
  } else if (type === 'image') {
    thumbHtml = `
      <div class="media-thumb">
        <img src="/media?path=${encodeURIComponent(f.path)}"
             loading="lazy" alt="${esc(f.name)}"/>
      </div>`;
  } else {
    thumbHtml = `<div class="media-thumb"><span class="thumb-icon">♪</span></div>`;
  }
 
  card.innerHTML = `
    <span class="media-badge badge-${type}">${ext_label(f)}</span>
    ${thumbHtml}
    <div class="media-info">
      <div class="media-name" title="${esc(f.name)}">${esc(f.name)}</div>
      <div class="media-meta">
        <span>${fmt_size(f.size)}</span>
        <span>${fmt_date(f.mtime)}</span>
      </div>
    </div>`;
 
  // ── Tag + Favori ekle ──
  renderCardExtras(card, f);
 
  // ── Hover: Sprite (statik — sadece JPG göster, sprite kart üzerinde gerek yok) ──
  // Sprite sheet timeline preview için kullanılıyor, kart hover'ında JPG yeterli
  const vthumb = card.querySelector('.video-thumb[data-jpg]');
  if (vthumb) {
    const staticImg = vthumb.querySelector('.thumb-static');
    vthumb.addEventListener('mouseenter', () => {
      if (staticImg) staticImg.style.opacity = '0.85';
    });
    vthumb.addEventListener('mouseleave', () => {
      if (staticImg) staticImg.style.opacity = '1';
    });
  }
 
  // ── Dönüştür butonu (sorunlu formatlar için) ──
  if (type === 'video') _addConvertBtn(card, f);
 
  return card;
}
 
// ── Sorunlu formatlar için dönüştür butonu ───────────────────────────────
// Bu formatlar tarayıcıda güvenilir oynatılamaz
const CONVERT_FORMATS = new Set([
  '.avi', '.flv', '.wmv', '.vob', '.mkv', '.mov', '.rm', '.rmvb',
  '.asf', '.divx', '.xvid', '.3gp', '.ogv', '.ts'
]);
 
// AC3 ses içeren MP4'ler için de dönüşüm gerekebilir — backend kontrol eder
 
function _addConvertBtn(card, f) {
  const ext = (f.ext || '').toLowerCase();
  const hasConverted = !!f.converted_path;

  if (hasConverted) return;
  if (!CONVERT_FORMATS.has(ext)) return;

  const btn = document.createElement('button');
  btn.className = 'btn-convert';
  btn.title = `${ext.toUpperCase()} formatını MP4'e dönüştür`;
  btn.innerHTML = `<span class="convert-icon">⟳</span> MP4'e Dönüştür`;

  btn.addEventListener('click', async e => {
    e.stopPropagation();
    btn.disabled = true;
    btn.innerHTML = '<span class="convert-icon spinning">⟳</span> Dönüştürülüyor…';

    try {
      const res = await api('/api/convert', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: f.path }),
      });

      if (res.ok) {
        toast(`Dönüşüm başladı: ${f.name}`, 3000);
        _pollConvertProgress(btn, f.path, card);
      } else {
        toast(`⚠ ${res.error || 'Dönüşüm başlatılamadı'}`);
        btn.disabled = false;
        btn.innerHTML = `<span class="convert-icon">⟳</span> MP4'e Dönüştür`;
      }
    } catch (err) {
      toast('⚠ Bağlantı hatası');
      btn.disabled = false;
      btn.innerHTML = `<span class="convert-icon">⟳</span> MP4'e Dönüştür`;
    }
  });

  card.appendChild(btn);
}
 
async function _pollConvertProgress(btn, filePath, card) {
  const interval = setInterval(async () => {
    try {
      const res = await api(`/api/convert/status?path=${encodeURIComponent(filePath)}`);
      if (!res.ok) { clearInterval(interval); return; }
 
      if (res.status === 'done') {
        clearInterval(interval);
        btn.remove();
        // Kart rozet rengini güncelle — artık MP4
        const badge = card.querySelector('.media-badge');
        if (badge) { badge.textContent = 'MP4'; }
        toast(`✓ Dönüşüm tamamlandı: ${res.output_name}`);
      } else if (res.status === 'error') {
        clearInterval(interval);
        btn.disabled = false;
        btn.innerHTML = '<span class="convert-icon">⟳</span> Tekrar Dene';
        toast(`⚠ Dönüşüm hatası: ${res.error || ''}`);
      } else if (res.progress !== undefined) {
        btn.innerHTML = `<span class="convert-icon spinning">⟳</span> %${res.progress}`;
      }
    } catch (_) { clearInterval(interval); }
  }, 2000);
}
// ── Ses Dosyaları — Liste Görünümü ────────────────────────────────────────
export function renderAudioList(container, files) {
  const sec = document.createElement('div');

  const header = document.createElement('div');
  header.className = 'section-header';
  header.innerHTML = `
    <span class="section-title">Ses</span>
    <span class="section-count">${files.length}</span>`;
  sec.appendChild(header);

  const list = document.createElement('div');
  list.className = 'audio-list';

  files.forEach((f, i) => {
    const row = document.createElement('div');
    row.className = 'audio-list-row';
    row.innerHTML = `
      <div class="al-icon">♪</div>
      <div class="al-info">
        <span class="al-name">${esc(f.name)}</span>
        <span class="al-ext">${ext_label(f)}</span>
      </div>
      <div class="al-meta">
        <span>${fmt_size(f.size)}</span>
        <span>${fmt_date(f.mtime)}</span>
      </div>
      <div class="al-extras"></div>`;

    // Tag + favori
    renderCardExtras(row.querySelector('.al-extras'), f);

    row.addEventListener('click', (e) => {
      if (e.target.closest('.al-extras')) return;
      openAudioPlayer(files, i);
    });

    list.appendChild(row);
  });

  sec.appendChild(list);
  container.appendChild(sec);
}