/* prefs.js — Bu tarayıcıya özel tercihler (localStorage)
 *
 *  Karşılama sayfası açılışta gösterilsin mi? · liste/ızgara · ızgara kart boyutu
 *  config.json'a yazılmaz: her config kaydı önbelleği silip yeniden taramayı tetikler.
 */

import { flowInto } from './numbers.js';

const WELCOME_KEY = 'mediago.welcome';
const VIEW_KEY    = 'mediago.view';
const SIZE_KEY    = 'mediago.cardSize';

const read  = k => { try { return localStorage.getItem(k); } catch (_) { return null; } };
const write = (k, v) => { try { localStorage.setItem(k, v); } catch (_) {} };

export function welcomeEnabled() { return read(WELCOME_KEY) !== '0'; }
export function setWelcomeEnabled(on) {
  write(WELCOME_KEY, on ? '1' : '0');
  document.dispatchEvent(new CustomEvent('prefs:welcome', { detail: on }));
}

export function viewMode() { return read(VIEW_KEY) === 'grid' ? 'grid' : 'list'; }
export function setViewMode(mode) { write(VIEW_KEY, mode); }

let _size = null;
export function savedCardSize() {
  const v = parseInt(read(SIZE_KEY), 10);
  return v >= 120 && v <= 400 ? v : null;
}
export function cardSize() { return _size || savedCardSize() || 200; }

/** Izgara kart boyutu (px): ayarlar panelindeki kaydırıcı ve ön ayarlar senkron kalır. */
export function setCardSize(px, persist = true) {
  _size = px;
  const slider = document.getElementById('cardSizeSlider');
  if (slider) slider.value = px;
  flowInto(document.getElementById('cardSizeValue'), px, { suffix: 'px' });
  document.querySelectorAll('.size-preset').forEach(b => {
    b.classList.toggle('active', parseInt(b.dataset.px, 10) === px);
  });
  if (persist) write(SIZE_KEY, String(px));
  document.dispatchEvent(new CustomEvent('prefs:cardsize'));
}
