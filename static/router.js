/* router.js — Hash yönlendirme + klasör slug'ları (yalnızca state'e bağımlı)
 *
 *  Adresler: ""(ana sayfa) · izlenenler · favoriler · yeni · tum · klasorler · etiketler · k-<slug>
 *  go(hash)        → o sayfaya git (geri tuşu çalışır)
 *  initRouter(fn)  → fn(hash) sayfayı çizer; hashchange/popstate ve 'tree:loaded' ile tekrar çağrılır
 */

import { state } from './state.js';

// ── Slug'lar ──────────────────────────────────────────────────────────────
export function slugify(s) {
  return String(s).toLocaleLowerCase('tr')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/ı/g, 'i')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'klasor';
}

let _slugs = null;   // { tree, bySlug: Map, byNode: Map }
function slugs() {
  if (_slugs && _slugs.tree === state.tree) return _slugs;
  const bySlug = new Map(), byNode = new Map();
  const walk = (n, parts) => {
    const segs = [...parts, slugify(n.name)];
    let slug = 'k-' + segs.join('~'), k = 2;
    while (bySlug.has(slug)) slug = `k-${segs.join('~')}-${k++}`;   // aynı ada düşenler için
    bySlug.set(slug, n); byNode.set(n, slug);
    (n.children || []).forEach(c => walk(c, segs));
  };
  state.tree.forEach(n => walk(n, []));
  _slugs = { tree: state.tree, bySlug, byNode };
  return _slugs;
}

export function slugFor(node)    { return slugs().byNode.get(node) || ''; }
export function nodeForSlug(slg) { return slugs().bySlug.get(slg) || null; }

// ── Yönlendirme ───────────────────────────────────────────────────────────
let _handler = null, _last = null;

export function currentRoute() { return decodeURIComponent(location.hash.replace(/^#/, '')); }

function _render() {
  if (_handler) _handler(currentRoute());
}

function _onChange() {
  const h = currentRoute();
  if (h === _last) return;            // hashchange + popstate çift tetiklenmesini ele
  _last = h;
  _render();
}

/** Mevcut sayfayı yeniden çiz (ağaç yenilenince, filtre değişince). */
export function rerender() { _render(); }

export function go(h = '') {
  h = String(h).replace(/^#/, '');
  if (h === currentRoute()) { _last = h; _render(); return; }   // aynı sayfa: yeniden çiz
  _last = h;
  if (h) {
    location.hash = h;                // geçmişe yeni kayıt; hashchange sonra _onChange'e düşer (dedupe)
  } else {
    history.pushState(null, '', location.pathname + location.search);
  }
  _render();
}

export function initRouter(handler) {
  _handler = handler;
  _last = currentRoute();
  window.addEventListener('hashchange', _onChange);
  window.addEventListener('popstate', _onChange);
  document.addEventListener('tree:loaded', _render);
}
