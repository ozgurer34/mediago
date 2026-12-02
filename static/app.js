/* app.js — Ana giriş noktası (ES Module) */
 
import { loadTree }                         from './tree.js';
import { initPlayerNav, closePlayer,
         playerKeyHandler }                 from './player.js';
import { initSettings }                     from './settings.js';
import { setCardSize }                      from './content.js';
import { api }                              from './utils.js';
import { initAudioPlayer, audioKeyHandler } from './audio-player.js';
import { icon }                             from './icons.js';
import { initHome, goHome }                 from './home.js';
import { initDock }                         from './dock.js';
import { initPalette }                      from './palette.js';

// ── Üst şerit: logo + yenile ──────────────────────────────────────────────
document.querySelector('.logo-mark').innerHTML   = icon('play', { size: 12, fill: true });
document.getElementById('btnRefresh').innerHTML  = icon('refresh-cw', { size: 17 });
document.getElementById('btnLogo').addEventListener('click', goHome);
document.getElementById('btnRefresh').addEventListener('click', () => loadTree(true));

// ── Modülleri başlat ──────────────────────────────────────────────────────
initHome();
initDock();          // initSettings'ten ÖNCE: Ayarlar düğmesi (#btnSettings) dock'ta
initPalette();
initPlayerNav();
initAudioPlayer();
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
