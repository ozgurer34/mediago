/* app.js — Ana giriş noktası (ES Module) */
 
import { loadTree }                         from './tree.js';
import { initPlayerNav, closePlayer,
         playerKeyHandler }                 from './player.js';
import { initSearch }                       from './search.js';
import { initSettings }                     from './settings.js';
import { setCardSize, showFilters }         from './content.js';
import { api }                              from './utils.js';
import { initAudioPlayer, audioKeyHandler } from './audio-player.js';
import { icon }                             from './icons.js';
import { initHome, goHome }                 from './home.js';

// ── Üst şerit: ikonlar ve düğmeler ────────────────────────────────────────
document.querySelector('.logo-mark').innerHTML   = icon('play', { size: 12, fill: true });
document.querySelector('.search-icon').innerHTML = icon('search', { size: 15 });
document.getElementById('btnFilters').innerHTML  = icon('tag', { size: 17 });
document.getElementById('btnRefresh').innerHTML  = icon('refresh-cw', { size: 17 });
document.getElementById('btnSettings').innerHTML = icon('settings', { size: 17 });

document.getElementById('btnLogo').addEventListener('click', goHome);
document.getElementById('btnFilters').addEventListener('click', showFilters);
document.getElementById('btnRefresh').addEventListener('click', () => loadTree(true));

// ── Modülleri başlat ──────────────────────────────────────────────────────
initHome();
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

// ── Başlat ────────────────────────────────────────────────────────────────
loadTree();
