/* dock.js — Yüzen dock (altta ortada, buğulu cam; macOS tarzı büyüme)
 *
 *  initDock()  → #dock'u kurar. Ayarlar düğmesi id="btnSettings" taşır; settings.js ona bağlanır,
 *                bu yüzden initSettings()'ten ÖNCE çağrılmalı.
 */

import { icon }                                from './icons.js';
import { goHome }                              from './home.js';
import { showFolders, showFavorites,
         showFilters }                         from './content.js';
import { openPalette }                         from './palette.js';

const ITEMS = [
  { id: 'home',      label: 'Ana sayfa', ic: 'house',    run: goHome },
  { id: 'folders',   label: 'Klasörler', ic: 'folder',   run: showFolders },
  { id: 'search',    label: 'Ara',       ic: 'search',   run: openPalette, title: 'Ara (Ctrl+K)' },
  { id: 'favorites', label: 'Favoriler', ic: 'star',     run: showFavorites },
  'sep',
  { id: 'tags',      label: 'Etiketler', ic: 'tag',      run: showFilters },
  { id: 'settings',  label: 'Ayarlar',   ic: 'settings', run: null, domId: 'btnSettings' },
];

export function initDock() {
  const dock = document.getElementById('dock');
  dock.setAttribute('role', 'toolbar');
  dock.setAttribute('aria-label', 'Ana gezinme');

  const btns = [];
  for (const it of ITEMS) {
    if (it === 'sep') {
      const s = document.createElement('div');
      s.className = 'dk-sep';
      dock.appendChild(s);
      continue;
    }
    const b = document.createElement('button');
    b.className = 'dk-btn';
    b.dataset.id = it.id;
    if (it.domId) b.id = it.domId;
    b.title = it.title || it.label;
    b.innerHTML = `<span class="dk-ic">${icon(it.ic, { size: 20 })}</span><span class="dk-lb">${it.label}</span>`;
    if (it.run) b.addEventListener('click', () => it.run());
    dock.appendChild(b);
    btns.push(b);
  }

  // Açık sayfaya göre vurgu (views.js data-view / data-page yazar)
  const main = document.getElementById('main');
  const PAGE_TO_ID = { folder: 'folders', folders: 'folders', favorites: 'favorites', tags: 'tags' };
  const mark = () => {
    const id = main.dataset.view === 'home' ? 'home' : (PAGE_TO_ID[main.dataset.page] || '');
    btns.forEach(b => b.classList.toggle('active', b.dataset.id === id));
  };
  new MutationObserver(mark).observe(main, { attributes: true, attributeFilter: ['data-view', 'data-page'] });
  mark();

  // macOS tarzı büyüme (yalnızca fare; hareket azaltma tercihinde kapalı)
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  let raf = 0;
  dock.addEventListener('pointermove', e => {
    if (e.pointerType !== 'mouse' || reduce.matches) return;
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => {
      for (const b of btns) {
        const ic = b.firstElementChild, r = b.getBoundingClientRect();
        const d = Math.abs(e.clientX - (r.left + r.width / 2));
        const k = Math.max(0, 1 - d / 140);
        ic.style.transform = k ? `translateY(${(-7 * k).toFixed(1)}px) scale(${(1 + 0.45 * k).toFixed(3)})` : '';
      }
    });
  });
  dock.addEventListener('pointerleave', () => {
    cancelAnimationFrame(raf);
    btns.forEach(b => { b.firstElementChild.style.transform = ''; });
  });
}
