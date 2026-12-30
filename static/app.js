/* app.js — Ana giriş noktası (ES Module) */
 
import { loadTree }                         from './tree.js';
import { initPlayerNav, closePlayer,
         playerKeyHandler }                 from './player.js';
import { initSettings, requestCloseSettings } from './settings.js';
import { api }                              from './utils.js';
import { initAudioPlayer, audioKeyHandler } from './audio-player.js';
import { icon }                             from './icons.js';
import { go, initRouter, currentRoute }     from './router.js';
import { welcomeEnabled, setCardSize,
         savedCardSize }                    from './prefs.js';
import { showWelcomeSkeleton }              from './welcome.js';
import { renderRoute }                      from './pages.js';
import { initLibrary }                      from './library.js';
import { quitApp }                          from './quit.js';
import { initPalette }                      from './palette.js';

// ── Üst çubuk ─────────────────────────────────────────────────────────────
const withIcon = (id, name, label) => {
  const b = document.getElementById(id);
  b.innerHTML = icon(name, { size: 15 }) + `<span>${label}</span>`;
  return b;
};
document.querySelector('.logo-mark').innerHTML = icon('play', { size: 12, fill: true });
document.getElementById('btnLogo').addEventListener('click', () => go(''));
withIcon('btnOverview', 'layers', 'Özet').addEventListener('click', () => go('karsilama'));
withIcon('btnRefresh', 'refresh-cw', 'Yenile').addEventListener('click', () => loadTree(true));
withIcon('btnSettings', 'settings', 'Ayarlar');       // tıklamayı settings.js bağlar
withIcon('btnQuit', 'power', 'Kapat').addEventListener('click', () => quitApp());

// ── Modülleri başlat ──────────────────────────────────────────────────────
// Açılışta (adres çubuğunda hash yokken) ve tercih açıksa karşılama sayfası.
// replaceState: geri tuşuyla boş bir kayda dönülmesin; skeleton: ağaç yüklenirken yalnızca selam görünür.
if (!currentRoute() && welcomeEnabled()) {
  history.replaceState(null, '', location.pathname + location.search + '#karsilama');
  showWelcomeSkeleton();
}
initRouter(renderRoute);   // 'tree:loaded' ve hash değişince sayfayı çizer
initLibrary();
initPalette();
initPlayerNav();
initAudioPlayer();
initSettings();

// ── Başlangıç kart boyutu ─────────────────────────────────────────────────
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
