/* app.js — Ana giriş noktası (ES Module) */
 
import { loadTree }                         from './tree.js';
import { initPlayerNav, closePlayer,
         playerKeyHandler }                 from './player.js';
import { initSearch }                       from './search.js';
import { initSettings }                     from './settings.js';
import { showWelcome, setCardSize }         from './content.js';
import { api }                              from './utils.js';
import { initAudioPlayer, audioKeyHandler } from './audio-player.js';


// ── Sidebar toggle ────────────────────────────────────────────────────────
const sidebar    = document.getElementById('sidebar');
const toggleBtn  = document.getElementById('btnSidebarToggle');
let sidebarOpen  = true;
 
toggleBtn.addEventListener('click', () => {
  sidebarOpen = !sidebarOpen;
  sidebar.classList.toggle('collapsed', !sidebarOpen);
  toggleBtn.textContent = sidebarOpen ? '◀' : '▶';
});
 
// ── Modülleri başlat ──────────────────────────────────────────────────────
initPlayerNav();
initAudioPlayer();
initSearch();
initSettings();
 
// ── Başlangıç kart boyutu ─────────────────────────────────────────────────
api('/api/config').then(cfg => {
  if (cfg.card_size) setCardSize(cfg.card_size);
});
 
// ── Global klavye ─────────────────────────────────────────────────────────
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    const playerOpen   = !document.getElementById('playerOverlay').classList.contains('hidden');
    const settingsOpen = !document.getElementById('settingsOverlay').classList.contains('hidden');
    if (playerOpen)   closePlayer();
    if (settingsOpen) document.getElementById('settingsOverlay').classList.add('hidden');
    return;
  }
  playerKeyHandler(e);
  audioKeyHandler(e);
});
 
// ── Yenile butonu ─────────────────────────────────────────────────────────
document.getElementById('btnRefresh')
  .addEventListener('click', () => loadTree(true));
 
// ── Başlat ────────────────────────────────────────────────────────────────
loadTree();
