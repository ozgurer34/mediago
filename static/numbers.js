/* numbers.js — Animasyonlu sayılar (NumberFlow, yerel kopya: vendor/number-flow)
 *
 *  flowInto(container, değer, { suffix, prefix, from })
 *    container içinde <number-flow> kurar/günceller. `from` verilirse önce o değerden
 *    başlayıp değere sayarak gelir (sayfa açılışında "sayma" efekti).
 *    Özel öğe kurulamazsa ya da hareket azaltma açıksa düz metne düşer.
 *  hydrateCounts(root)
 *    root altındaki [data-count] öğelerini 0'dan değerine sayan sayılara çevirir.
 */

import './vendor/number-flow/number-flow.js';     // <number-flow> özel öğesini tanımlar

const FLOW = typeof customElements !== 'undefined' && !!customElements.get('number-flow');

export function flowInto(container, value, { suffix = '', prefix = '', from } = {}) {
  if (!container) return;
  value = Number(value);
  const plain = () => { container.textContent = `${prefix}${value}${suffix}`; };
  if (!FLOW || !Number.isFinite(value)) { plain(); return; }

  let el = container.querySelector(':scope > number-flow');
  if (!el) {
    try {
      el = document.createElement('number-flow');
      el.numberPrefix = prefix;
      el.numberSuffix = suffix;
      container.textContent = '';
      container.appendChild(el);
      if (from !== undefined && from !== value) {
        el.update(from);
        requestAnimationFrame(() => el.update(value));   // bağlandıktan sonra güncelle → animasyon
        return;
      }
    } catch (_) { plain(); return; }
  }
  try { el.update(value); } catch (_) { plain(); }
}

export function hydrateCounts(root = document) {
  root.querySelectorAll('[data-count]').forEach(el => {
    flowInto(el, el.dataset.count, { from: 0 });
    el.removeAttribute('data-count');
  });
}
