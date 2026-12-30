/* transition.js — Kart → oynatıcı geçişi (View Transitions API)
 *
 *  openPlayerFrom(fromEl, list, index)
 *    fromEl verilirse kartın görseli oynatıcı kutusuna genişler. API yoksa, hareket azaltma
 *    tercihi açıksa ya da fromEl yoksa doğrudan normal açılır.
 */

import { openPlayer } from './player.js';

const NAME = 'vt-player';

export function openPlayerFrom(fromEl, list, index) {
  const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!fromEl || !fromEl.isConnected || reduce || typeof document.startViewTransition !== 'function') {
    openPlayer(list, index);
    return;
  }

  const box = () => document.querySelector('#playerOverlay .player-box');
  const clear = () => {
    fromEl.style.viewTransitionName = '';
    const b = box();
    if (b) b.style.viewTransitionName = '';
  };

  fromEl.style.viewTransitionName = NAME;
  try {
    const t = document.startViewTransition(() => {
      fromEl.style.viewTransitionName = '';      // aynı ad iki öğede olamaz: kart bırakır, kutu alır
      openPlayer(list, index);
      const b = box();
      if (b) b.style.viewTransitionName = NAME;
    });
    t.finished.then(clear, clear);
  } catch (_) {
    clear();
    openPlayer(list, index);
  }
}
