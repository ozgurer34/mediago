/* toast.js — Sonner tarzı bildirimler (bağımlılık yok)
 *
 * Eski kullanım aynen çalışır:  toast('✓ Kaydedildi', 3000)
 *   • '✓' ile başlayan mesaj → başarı ikonu
 *   • '⚠' ile başlayan mesaj → hata ikonu (en az 4 sn görünür)
 * Yeni kısayollar:  toast.success('..')  toast.error('..')  toast.info('..')
 */

const MAX_VISIBLE = 4;
const ICONS = {
  success: '<svg viewBox="0 0 20 20" fill="currentColor"><path fill-rule="evenodd" d="M10 18a8 8 0 1 0 0-16 8 8 0 0 0 0 16Zm3.86-9.64a.75.75 0 0 0-1.22-.88l-3.2 4.43-1.9-1.9a.75.75 0 1 0-1.06 1.07l2.5 2.5a.75.75 0 0 0 1.14-.1l3.74-5.12Z" clip-rule="evenodd"/></svg>',
  error:   '<svg viewBox="0 0 20 20" fill="currentColor"><path fill-rule="evenodd" d="M10 18a8 8 0 1 0 0-16 8 8 0 0 0 0 16ZM10 5.75a.75.75 0 0 1 .75.75v4a.75.75 0 0 1-1.5 0v-4A.75.75 0 0 1 10 5.75Zm0 8.5a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z" clip-rule="evenodd"/></svg>',
};

let _host = null;
function _getHost() {
  if (_host && _host.isConnected) return _host;
  _host = document.createElement('ol');
  _host.className = 'toaster';
  _host.setAttribute('role', 'region');
  _host.setAttribute('aria-live', 'polite');
  _host.setAttribute('aria-label', 'Bildirimler');
  document.body.appendChild(_host);
  return _host;
}

function _dismiss(el) {
  if (!el || el.dataset.leaving) return;
  el.dataset.leaving = '1';
  clearTimeout(el._timer);
  el.classList.remove('in');
  el.classList.add('out');
  const done = () => el.remove();
  el.addEventListener('transitionend', done, { once: true });
  setTimeout(done, 400); // transitionend gelmezse (reduced-motion vb.)
}

function _show(msg, dur, type) {
  msg = String(msg ?? '');

  // Mesajın başındaki ✓ / ⚠ işaretini ikona çevir
  if (!type) {
    if (/^\s*✓/.test(msg))      type = 'success';
    else if (/^\s*⚠/.test(msg)) type = 'error';
  }
  if (type) msg = msg.replace(/^\s*[✓⚠]\uFE0F?\s*/, '');
  if (type === 'error') dur = Math.max(dur, 4000);

  const host = _getHost();
  const el = document.createElement('li');
  el.className = 'toast-item' + (type ? ` toast-${type}` : '');
  el.setAttribute('role', type === 'error' ? 'alert' : 'status');

  if (type && ICONS[type]) {
    const ic = document.createElement('span');
    ic.className = 'toast-icon';
    ic.innerHTML = ICONS[type];
    el.appendChild(ic);
  }
  const txt = document.createElement('span');
  txt.className = 'toast-text';
  txt.textContent = msg;               // textContent: dosya adlarındaki < > güvenli
  el.appendChild(txt);

  // Üzerine gelince süre durur, çıkınca kalan süreyle devam eder
  let remaining = dur, started = 0;
  const start = () => { started = Date.now(); el._timer = setTimeout(() => _dismiss(el), remaining); };
  const pause = () => { clearTimeout(el._timer); remaining -= Date.now() - started; };
  el.addEventListener('mouseenter', pause);
  el.addEventListener('mouseleave', () => { remaining = Math.max(remaining, 1200); start(); });
  el.addEventListener('click', () => _dismiss(el));

  host.appendChild(el);
  // Fazla toast birikirse en eskileri kapat
  const live = [...host.children].filter(c => !c.dataset.leaving);
  live.slice(0, Math.max(0, live.length - MAX_VISIBLE)).forEach(_dismiss);

  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('in')));
  start();
  return el;
}

export function toast(msg, dur = 3000) { return _show(msg, dur, null); }
toast.success = (msg, dur = 3000) => _show(msg, dur, 'success');
toast.error   = (msg, dur = 4500) => _show(msg, dur, 'error');
toast.info    = (msg, dur = 3000) => _show(msg, dur, null);
toast.dismissAll = () => _host && [..._host.children].forEach(_dismiss);
