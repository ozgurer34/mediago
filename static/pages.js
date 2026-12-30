/* pages.js — Sayfa yönlendirici: karşılama sayfası ya da kütüphane görünümü
 *
 *  renderRoute(hash) → router.js'in çağırdığı tek giriş noktası (app.js bağlar)
 */

import { destroyViewer } from './gallery.js';
import { renderLibrary } from './library.js';
import { renderWelcome } from './welcome.js';

export function renderRoute(h) {
  // Karşılama sayfası: üst çubuk gizlenir (body.welcome-mode)
  document.body.classList.toggle('welcome-mode', h === 'karsilama');
  if (h === 'karsilama') { renderWelcome(); return; }
  destroyViewer();
  renderLibrary(h);
}
