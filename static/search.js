/* search.js — Arama */
 
import { state }                            from './state.js';
import { api, esc }                         from './utils.js';
import { renderMediaSection, showWelcome }  from './content.js';
import { renderImageSection }               from './gallery.js';
 
let searchTimer = null;
 
export function initSearch() {
  document.getElementById('searchInput').addEventListener('input', e => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => doSearch(e.target.value), 350);
  });
}
 
async function doSearch(q) {
  if (!q.trim()) {
    if (state.currentNode) {
      // content.js'ten renderContent'i çağır
      const { renderContent } = await import('./content.js');
      renderContent(state.currentNode);
    } else {
      showWelcome();
    }
    document.getElementById('breadcrumb').innerHTML = '';
    return;
  }
 
  const data    = await api(`/api/search?q=${encodeURIComponent(q)}`);
  const content = document.getElementById('content');
 
  document.getElementById('breadcrumb').innerHTML =
    `<span class="bc-current">🔍 "${esc(q)}"</span>`;
  content.innerHTML = '';
 
  if (!data.results?.length) {
    content.innerHTML = `
      <div class="welcome">
        <p style="color:var(--text2)">Sonuç bulunamadı.</p>
      </div>`;
    return;
  }
 
  const hdr = document.createElement('div');
  hdr.className = 'search-results-header';
  hdr.innerHTML = `<strong>${data.results.length}</strong> sonuç`;
  content.appendChild(hdr);
 
  const videos = data.results.filter(f => f.type === 'video');
  const images = data.results.filter(f => f.type === 'image');
  const audios = data.results.filter(f => f.type === 'audio');
 
  if (videos.length) renderMediaSection(content, 'Videolar', videos, 'video');
  if (images.length) renderImageSection(content, images);
  if (audios.length) renderMediaSection(content, 'Ses',      audios, 'audio');
}
 
