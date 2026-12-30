/* gallery.js — Viewer.js ile resim galerisi (zoom, pan, tam ekran, önceki/sonraki) */
 
import { esc, fmt_size, fmt_date, ext_label } from './utils.js';
import { revealButton }                        from './reveal.js';
 
let viewerInstance = null;
 
// ── Ana giriş noktası ─────────────────────────────────────────────────────
export function renderImageSection(container, images) {
  const sec = document.createElement('div');
 
  const header = document.createElement('div');
  header.className = 'section-header';
  header.innerHTML = `
    <span class="section-title">Görseller</span>
    <span class="section-count" data-count="${images.length}">${images.length}</span>`;
  sec.appendChild(header);
 
  const grid = document.createElement('div');
  grid.className = 'media-grid';
  grid.id = 'viewer-gallery-' + Date.now();
 
  images.forEach(f => {
    const card = makeImageCard(f);
    grid.appendChild(card);
  });
 
  sec.appendChild(grid);
  container.appendChild(sec);
 
  // Viewer.js'i kısa bir gecikme ile başlat (DOM'a eklensin)
  requestAnimationFrame(() => initViewer(grid, images));
}
 
// ── Viewer.js başlatma ────────────────────────────────────────────────────
function initViewer(grid, images) {
  if (!window.Viewer) return;
 
  // Önceki instance'ı temizle
  if (viewerInstance) {
    try { viewerInstance.destroy(); } catch (e) {}
    viewerInstance = null;
  }
 
  // Viewer.js için resim listesi — gizli <ul> + <img> yapısı
  const ul = document.createElement('ul');
  ul.style.display = 'none';
  ul.id = grid.id + '-imgs';
 
  images.forEach(f => {
    const li  = document.createElement('li');
    const img = document.createElement('img');
    img.src              = `/media?path=${encodeURIComponent(f.path)}`;
    img.alt              = f.name;
    img.dataset.originalUrl = `/media?path=${encodeURIComponent(f.path)}`;
    li.appendChild(img);
    ul.appendChild(li);
  });
 
  grid.parentElement.appendChild(ul);
 
  viewerInstance = new Viewer(ul, {
    inline:     false,
    viewed:     false,
    zoomRatio:  0.3,
    minZoomRatio: 0.1,
    maxZoomRatio: 10,
    scalable:   true,
    rotatable:  true,
    movable:    true,
    fullscreen: true,
    keyboard:   true,
    navbar:     true,
    title:      true,
    toolbar: {
      zoomIn:   1,
      zoomOut:  1,
      oneToOne: 1,
      reset:    1,
      prev:     images.length > 1 ? 1 : 0,
      play:     0,
      next:     images.length > 1 ? 1 : 0,
      rotateLeft:  1,
      rotateRight: 1,
      flipHorizontal: 0,
      flipVertical:   0,
    },
    // Koyu tema uyumu
    transition: true,
    tooltip:    true,
    backdrop:   true,
  });
 
  // Kart tıklamalarını Viewer.js index'ine bağla
  const cards = grid.querySelectorAll('.media-card');
  cards.forEach((card, i) => {
    card.style.cursor = 'zoom-in';
    card.addEventListener('click', () => {
      viewerInstance.view(i);
      viewerInstance.show();
    });
  });
}
 
// ── Resim Kartı ───────────────────────────────────────────────────────────
function makeImageCard(f) {
  const card = document.createElement('div');
  card.className = 'media-card';
 
  card.innerHTML = `
    <div class="media-thumb">
      <img src="/media?path=${encodeURIComponent(f.path)}"
           loading="lazy" alt="${esc(f.name)}"/>
    </div>
    <div class="media-info">
      <div class="media-name" title="${esc(f.name)}">${esc(f.name)}</div>
      <div class="media-meta">
        <span class="media-badge badge-image">${ext_label(f)}</span>
        <span>${fmt_size(f.size)}</span>
        <span>${fmt_date(f.mtime)}</span>
      </div>
    </div>`;
 
  card.querySelector('.media-thumb').appendChild(revealButton(f.path, { cls: 'hreveal bl' }));
  return card;
}
 
// ── Temizlik (sayfa değiştiğinde çağrılır) ────────────────────────────────
export function destroyViewer() {
  if (viewerInstance) {
    try { viewerInstance.destroy(); } catch (e) {}
    viewerInstance = null;
  }
}
