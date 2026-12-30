/* app.js — Ana giriş noktası (ES Module) */
 
import { loadTree }                         from './tree.js';
import { initPlayerNav, closePlayer,
         playerKeyHandler }                 from './player.js';
import { initSettings, requestCloseSettings } from './settings.js';
import { setCardSize, savedCardSize }       from './content.js';
import { api }                              from './utils.js';
import { initAudioPlayer, audioKeyHandler } from './audio-player.js';
import { icon }                             from './icons.js';
import { initHome }                         from './home.js';
import { go, initRouter, currentRoute }     from './router.js';
import { welcomeEnabled }                   from './prefs.js';
import { showWelcomeSkeleton }              from './welcome.js';
import { renderRoute }                      from './pages.js';
import { initDock }                         from './dock.js';
import { initPalette }                      from './palette.js';

// ── Üst şerit: logo + yenile ──────────────────────────────────────────────
document.querySelector('.logo-mark').innerHTML   = icon('play', { size: 12, fill: true });
document.getElementById('btnRefresh').innerHTML  = icon('refresh-cw', { size: 17 });
document.getElementById('btnLogo').addEventListener('click', () => go(''));
document.getElementById('btnRefresh').addEventListener('click', () => loadTree(true));

// ── Modülleri başlat ──────────────────────────────────────────────────────
// Açılışta (adres çubuğunda hash yokken) ve tercih açıksa karşılama sayfası.
// replaceState: geri tuşuyla boş bir kayda dönülmesin; skeleton: ağaç yüklenirken yalnızca selam görünür.
if (!currentRoute() && welcomeEnabled()) {
  history.replaceState(null, '', location.pathname + location.search + '#karsilama');
  showWelcomeSkeleton();
}
initRouter(renderRoute);   // 'tree:loaded' ve hash değişince sayfayı çizer
initHome();
initDock();          // initSettings'ten ÖNCE: Ayarlar düğmesi (#btnSettings) dock'ta
initPalette();
initPlayerNav();
initAudioPlayer();
initSettings();

// ── Başlangıç kart boyutu ─────────────────────────────────────────────────
// Ana çubuktaki boyut düğmeleri: Lucide ikonlar (ayarlar panelindeki metin düğmeleri etkilenmez)
const SIZE_ICONS = { 130: 'list', 180: 'grid-3x3', 240: 'layout-grid', 320: 'square' };
document.querySelectorAll('#cardSizeBar .size-preset').forEach(b => {
  b.innerHTML = icon(SIZE_ICONS[b.dataset.px] || 'layout-grid', { size: 15 });
});

// Boyut: önce bu tarayıcıda seçilen, yoksa config.json'daki değer
const _saved = savedCardSize();
if (_saved) setCardSize(_saved, false);
api('/api/config').then(cfg => {
  if (!_saved && cfg.card_size) setCardSize(cfg.card_size, false);
});

// ── Global klavye ─────────────────────────────────────────────────────────
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    const playerOpen   = !document.getElementById('playerOverlay').classList.contains('hidden');
    const settingsOpen = !document.getElementById('settingsOverlay').classList.contains('hidden');
    if (playerOpen)   closePlayer();
    if (settingsOpen) requestCloseSettings();
    return;
  }
  playerKeyHandler(e);
  audioKeyHandler(e);
});

// ── Başlat ────────────────────────────────────────────────────────────────
loadTree();
