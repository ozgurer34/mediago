/* content.js — Klasör görüntüleme, breadcrumb, medya kartları */
 
import { state }                                    from './state.js';
import { showView }                                  from './views.js';
import { icon }                                     from './icons.js';
import { buildStackFor }                             from './tree.js';
import { go, slugFor, rerender, currentRoute }      from './router.js';
import { folderCard, getDurations, fmtDur }          from './cards.js';
import { esc, fmt_size, fmt_date, ext_label,
         thumbToUrl, hashId, count_files, api, toast } from './utils.js';
import { renderImageSection, destroyViewer }        from './gallery.js';
import { renderCardExtras, applyFilters, collectGlobalFiltered,
         onFilterChange, initTagSystem }            from './tags.js';
import { openAudioPlayer }              from './player.js';
import { openPlayerFrom }               from './transition.js';
import { attachScrub }                  from './scrub.js';
import { revealButton }                 from './reveal.js';
import { flowInto, hydrateCounts }      from './numbers.js';
         
// ── Kart boyutu (px) ──────────────────────────────────────────────────────
export let cardSize = 200;
const SIZE_KEY = 'mediago.cardSize';

export function savedCardSize() {
  try { const v = parseInt(localStorage.getItem(SIZE_KEY), 10); return v >= 120 && v <= 400 ? v : null; }
  catch (_) { return null; }
}

/** Kart boyutunu uygula; ana çubuk, ayarlar paneli ve ön ayar düğmeleri senkron kalır. */
export function setCardSize(px, persist = true) {
  cardSize = px;
  document.querySelectorAll('.media-grid').forEach(g => {
    g.style.gridTemplateColumns = `repeat(auto-fill, minmax(${px}px, 1fr))`;
  });
  for (const id of ['mainCardSizeSlider', 'cardSizeSlider']) {
    const el = document.getElementById(id);
    if (el) el.value = px;
  }
  for (const id of ['mainCardSizeValue', 'cardSizeValue']) {
    flowInto(document.getElementById(id), px, { suffix: 'px' });
  }
  document.querySelectorAll('.size-preset').forEach(b => {
    b.classList.toggle('active', parseInt(b.dataset.px, 10) === px);
  });
  if (persist) { try { localStorage.setItem(SIZE_KEY, String(px)); } catch (_) {} }
}

// Ana çubuktaki kaydırıcı (önceden hiçbir şeye bağlı değildi)
document.getElementById('mainCardSizeSlider')?.addEventListener('input', e => {
  setCardSize(parseInt(e.target.value, 10));
});
 
// ── Tag sistemi başlat ────────────────────────────────────────────────────
initTagSystem().then(() => {
  onFilterChange(async () => {
    // Yalnızca filtre çubuğunun göründüğü sayfalarda tepki ver (klasör sayfası, #etiketler).
    // Ana sayfa ve koleksiyon sayfalarındaki yıldızlar kendi kartlarını günceller.
    const route = currentRoute();
    if (!route.startsWith('k-') && route !== 'etiketler') return;
    const globalResults = await collectGlobalFiltered(state.tree);
    if (currentRoute() !== route) return;       // beklerken başka sayfaya geçildi: geri çekme
    if (globalResults !== null || route === 'etiketler') go('etiketler');   // sonuçlar / ipucu
    else rerender();                                                        // filtre kalktı: klasörü yeniden çiz
  });
});

// ── Klasör Göster ─────────────────────────────────────────────────────────
/** Klasör sayfasına git (adres: #k-<slug>). */
export function showFolder(node) { go(slugFor(node)); }

/** Klasör sayfasını çiz (yönlendirici çağırır). */
export function openFolder(node) {
  state.currentNode = node;
  state.navStack    = buildStackFor(node, state.tree) || [node];
  showView('folder');
  renderBreadcrumb();
  renderContent(node);
}

// ── Global filtre sonuçlarını göster ─────────────────────────────────────
async function _showGlobalFilterResults(files, opts = {}) {
  const { title = 'Filtre sonuçları', page = 'etiketler',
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
  hdr.innerHTML = `<strong data-count="${files.length}">${files.length}</strong> dosya bulundu`;
  content.appendChild(hdr);
 
  const videos = files.filter(f => f.type === 'video');
  const images = files.filter(f => f.type === 'image');
  const audios = files.filter(f => f.type === 'audio');
 
  if (videos.length) renderMediaSection(content, 'Videolar', videos, 'video');
  if (images.length) renderImageSection(content, images);
  if (audios.length) renderMediaSection(content, 'Ses', audios, 'audio');
  hydrateCounts(content);
}
 
// Etiket / favori filtresi (üst şeritteki "Etiketler" düğmesi)
export async function showFilters() {
  const route   = currentRoute();
  const results = await collectGlobalFiltered(state.tree);
  if (currentRoute() !== route) return;        // beklerken başka sayfaya geçildi: üstüne çizme
  if (results !== null) { _showGlobalFilterResults(results); return; }
  state.currentNode = null;
  state.navStack    = [];
  destroyViewer();
  showView('etiketler');
  document.getElementById('breadcrumb').innerHTML = '<span class="bc-current">Etiketler</span>';
  document.getElementById('content').innerHTML = `
    <div class="welcome">
      <div class="welcome-icon">${icon('tag', { size: 40 })}</div>
      <p style="color:var(--text2)">Yukarıdaki filtre çubuğundan bir etiket veya favori seçin.</p>
    </div>`;
}

// ── Breadcrumb (tıklanabilir yol: Klasörler › Tatiller › 2024 › Yaz) ────
function renderBreadcrumb() {
  const bc   = document.getElementById('breadcrumb');
  const path = state.navStack || [];
  // Tek izlenen kökte kökün kendisi gizlenir (yalnızca kök sayfasının kendisinde görünür)
  const nodes = state.tree.length === 1 && path.length > 1 ? path.slice(1) : path;
  const crumbs = [{ label: 'Klasörler', go: 'klasorler' },
                  ...nodes.map(n => ({ label: n.name, go: slugFor(n) }))];
  bc.innerHTML = '';
  crumbs.forEach((c, i) => {
    const last = i === crumbs.length - 1;
    const span = document.createElement('span');
    span.className   = last ? 'bc-current' : 'bc-item';
    span.textContent = c.label;
    if (!last) span.addEventListener('click', () => go(c.go));
    bc.appendChild(span);
    if (!last) {
      const sep = document.createElement('span');
      sep.className = 'bc-sep';
      sep.innerHTML = icon('chevron-right', { size: 14 });
      bc.appendChild(sep);
    }
  });
  // Geçerli klasörü dosya yöneticisinde aç
  const cur = path[path.length - 1];
  if (cur) bc.appendChild(revealButton(cur.path, { dir: true, cls: 'bc-reveal', label: 'Dosya yöneticisinde aç' }));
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
      <span class="section-count" data-count="${node.children.length}">${node.children.length}</span>`;
    sec.appendChild(header);
 
    const grid = document.createElement('div');
    grid.className = 'page-grid fold-grid';
    node.children.forEach(child => grid.appendChild(folderCard(child)));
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
        <div class="welcome-icon">${icon('folder-open', { size: 40 })}</div>
        <p style="color:var(--text2)">
          ${isEmpty ? 'Bu klasör boş.' : 'Filtreyle eşleşen dosya bulunamadı.'}
        </p>
      </div>`;
  }
  hydrateCounts(content);
}
 
// ── Video / Ses Bölümü ────────────────────────────────────────────────────
export function renderMediaSection(container, title, files, type) {
  const sec    = document.createElement('div');
  const header = document.createElement('div');
  header.className = 'section-header';
  header.innerHTML = `
    <span class="section-title">${title}</span>
    <span class="section-count" data-count="${files.length}">${files.length}</span>`;
  sec.appendChild(header);
 
  const grid = document.createElement('div');
  grid.className = 'media-grid';
  grid.style.gridTemplateColumns =
    `repeat(auto-fill, minmax(${cardSize}px, 1fr))`;
 
  files.forEach((f, i) => {
    const card = makeMediaCard(f, type);
    card.addEventListener('click', () => {
      if (type === 'audio') openAudioPlayer(files, i);
      else openPlayerFrom(card.querySelector('.video-thumb'), files, i);
    });
    grid.appendChild(card);
  });

  // Video kartlarına süre rozeti (önizlemesi olanlar için /api/durations)
  if (type === 'video') {
    getDurations().then(d => {
      grid.querySelectorAll('.media-card').forEach((card, i) => {
        const sec = d[files[i]?.path];
        const th  = card.querySelector('.video-thumb');
        if (!sec || !th || th.querySelector('.htm')) return;
        const b = document.createElement('span');
        b.className   = 'htm';
        b.textContent = fmtDur(sec);
        th.appendChild(b);
      });
    });
  }
 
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
          <img class="thumb-static" src="${jpgSrc}" loading="lazy" draggable="false" alt=""/>
          <div class="thumb-play-icon">${icon('play', { size: 18, fill: true })}</div>
        </div>`;
    } else {
      thumbHtml = `
        <div class="media-thumb video-thumb no-thumb" id="thumb-${hashId(f.path)}">
          <span class="thumb-icon">${icon('film', { size: 28 })}</span>
        </div>`;
    }
  } else if (type === 'image') {
    thumbHtml = `
      <div class="media-thumb">
        <img src="/media?path=${encodeURIComponent(f.path)}"
             loading="lazy" alt="${esc(f.name)}"/>
      </div>`;
  } else {
    thumbHtml = `<div class="media-thumb"><span class="thumb-icon">${icon('music', { size: 28 })}</span></div>`;
  }
 
  card.innerHTML = `
    ${thumbHtml}
    <div class="media-info">
      <div class="media-name" title="${esc(f.name)}">${esc(f.name)}</div>
      <div class="media-meta">
        <span class="media-badge badge-${type}">${ext_label(f)}</span>
        <span>${fmt_size(f.size)}</span>
        <span>${fmt_date(f.mtime)}</span>
      </div>
    </div>`;
 
  // ── Dosya yöneticisinde göster (sol alt, kart üstüne gelince) ──
  card.querySelector('.media-thumb')?.appendChild(revealButton(f.path, { cls: 'hreveal bl' }));

  // ── Tag + Favori ekle ──
  renderCardExtras(card, f);
 
  // ── Hover: fareyle gezinirken sprite karelerini tara (ilk hover'da yüklenir) ──
  if (type === 'video') attachScrub(card.querySelector('.video-thumb'), f);
 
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
  btn.innerHTML = `${icon('refresh-cw', { size: 12, cls: 'convert-icon' })} MP4'e Dönüştür`;

  btn.addEventListener('click', async e => {
    e.stopPropagation();
    btn.disabled = true;
    btn.innerHTML = `${icon('refresh-cw', { size: 12, cls: 'convert-icon spinning' })} Dönüştürülüyor…`;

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
        btn.innerHTML = `${icon('refresh-cw', { size: 12, cls: 'convert-icon' })} MP4'e Dönüştür`;
      }
    } catch (err) {
      toast('⚠ Bağlantı hatası');
      btn.disabled = false;
      btn.innerHTML = `${icon('refresh-cw', { size: 12, cls: 'convert-icon' })} MP4'e Dönüştür`;
    }
  });

  (card.querySelector('.media-thumb') || card).appendChild(btn);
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
        btn.innerHTML = `${icon('refresh-cw', { size: 12, cls: 'convert-icon' })} Tekrar Dene`;
        toast(`⚠ Dönüşüm hatası: ${res.error || ''}`);
      } else if (res.progress !== undefined) {
        btn.innerHTML = `${icon('refresh-cw', { size: 12, cls: 'convert-icon spinning' })} %${res.progress}`;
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
    <span class="section-count" data-count="${files.length}">${files.length}</span>`;
  sec.appendChild(header);

  const list = document.createElement('div');
  list.className = 'audio-list';

  files.forEach((f, i) => {
    const row = document.createElement('div');
    row.className = 'audio-list-row';
    row.innerHTML = `
      <div class="al-icon">${icon('music', { size: 16 })}</div>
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