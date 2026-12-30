/* welcome.js — Karşılama sayfası (#karsilama): görselsiz, sade; küçük envanter tablosu + yönlendirmeler
 *
 *  renderWelcome()          → sayfayı çizer (router çağırır)
 *  showWelcomeSkeleton()    → ağaç yüklenirken yalnızca selamı gösterir (açılışta)
 *  greetingFor(saat)        → saate göre selam
 *  Açılışta yalnızca adres çubuğunda hash yokken ve tercih açıkken gösterilir (app.js).
 */

import { state }                   from './state.js';
import { api, esc, fmt_size }      from './utils.js';
import { icon }                    from './icons.js';
import { showWelcome }             from './views.js';
import { destroyViewer }           from './gallery.js';
import { go }                      from './router.js';
import { stripExt, fmtLeft }       from './cards.js';
import { topFolders }              from './tree.js';
import { openPlayerFrom }          from './transition.js';
import { flowInto }                from './numbers.js';
import { welcomeEnabled, setWelcomeEnabled } from './prefs.js';
import { quitApp }                 from './quit.js';

let _token = 0;
const root = () => document.getElementById('welcome');

// ── Selam ve tarih ────────────────────────────────────────────────────────
export function greetingFor(hour) {
  if (hour < 5)  return 'İyi geceler';
  if (hour < 12) return 'Günaydın';
  if (hour < 18) return 'İyi günler';
  if (hour < 23) return 'İyi akşamlar';
  return 'İyi geceler';
}

function headHtml(now = new Date()) {
  const date = now.toLocaleDateString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  return `
    <div class="w-greet">${greetingFor(now.getHours())}</div>
    <div class="w-date">${esc(date)}</div>
    <h1 class="w-title">mediago</h1>`;
}

function prepare() {
  document.body.classList.add('welcome-mode');
  state.currentNode = null;
  state.navStack    = [];
  destroyViewer();
  showWelcome();
}

export function showWelcomeSkeleton() {
  prepare();
  root().innerHTML = `<div class="w-inner">${headHtml()}<p class="w-muted">Yükleniyor…</p></div>`;
}

// ── Envanter: tür başına adet ve boyut ────────────────────────────────────
let _inv = null;
function inventory() {
  if (_inv && _inv.tree === state.tree) return _inv.t;
  const t = { video: { n: 0, size: 0 }, image: { n: 0, size: 0 }, audio: { n: 0, size: 0 } };
  const walk = n => {
    for (const f of n.files || []) {
      const b = t[f.type];
      if (b) { b.n++; b.size += f.size || 0; }
    }
    (n.children || []).forEach(walk);
  };
  state.tree.forEach(walk);
  _inv = { tree: state.tree, t };
  return t;
}

function pct(part, total) { return total > 0 ? (part / total) * 100 : 0; }
function pctText(p) { return p <= 0 ? '%0' : p < 1 ? '%<1' : `%${Math.round(p)}`; }

const TYPES = [
  { key: 'video', label: 'Video', ic: 'film',  color: 'var(--video)' },
  { key: 'image', label: 'Resim', ic: 'images', color: 'var(--image)' },
  { key: 'audio', label: 'Ses',   ic: 'music', color: 'var(--audio)' },
];

function inventoryHtml() {
  const t = inventory();
  const totN    = TYPES.reduce((a, x) => a + t[x.key].n, 0);
  const totSize = TYPES.reduce((a, x) => a + t[x.key].size, 0);

  const rows = TYPES.map(x => {
    const d = t[x.key], pn = pct(d.n, totN), ps = pct(d.size, totSize);
    return `
      <div class="inv-row${d.n ? '' : ' zero'}" style="--c:${x.color}" data-type="${x.key}">
        <div class="inv-label"><span class="inv-ic">${icon(x.ic, { size: 15 })}</span>${x.label}</div>
        <div class="inv-cell">
          <div class="inv-top"><b class="inv-n" data-n="${d.n}">${d.n}</b><span class="inv-pct">${pctText(pn)}</span></div>
          <div class="inv-bar"><i data-w="${pn.toFixed(2)}"></i></div>
        </div>
        <div class="inv-cell">
          <div class="inv-top"><b class="inv-size">${fmt_size(d.size)}</b><span class="inv-pct">${pctText(ps)}</span></div>
          <div class="inv-bar"><i data-w="${ps.toFixed(2)}"></i></div>
        </div>
      </div>`;
  }).join('');

  return `
    <div class="w-label">Envanter</div>
    <div class="inv">
      <div class="inv-row inv-head"><span></span><span>Adet</span><span>Boyut</span></div>
      ${rows}
      <div class="inv-row inv-total">
        <div class="inv-label">Toplam</div>
        <div class="inv-cell"><b class="inv-n" data-n="${totN}">${totN}</b></div>
        <div class="inv-cell"><b class="inv-size">${fmt_size(totSize)}</b></div>
      </div>
    </div>`;
}

// ── Yönlendirme listesi ───────────────────────────────────────────────────
function linkHtml(href, ic, label, count) {
  return `<a class="w-link" href="#${href}">
    <span class="w-ic">${icon(ic, { size: 16 })}</span><span>${label}</span>
    ${count === undefined ? '' : `<span class="w-count">${count}</span>`}
    <span class="w-chev">${icon('chevron-right', { size: 15 })}</span></a>`;
}

// ── Boş / erişilemez durumlar ─────────────────────────────────────────────
function emptyHtml() {
  if (state.unavailable.length) {
    return `
      <div class="w-state">
        ${icon('hard-drive', { size: 28 })}
        <h2>Klasörlere ulaşılamıyor</h2>
        <p>Disk bağlı mı? İzlenen klasörler şu an okunamıyor.</p>
        <ul>${state.unavailable.map(p => `<li>${esc(p)}</li>`).join('')}</ul>
        <div class="w-state-actions">
          <button class="btn-accent" data-a="retry">${icon('refresh-cw', { size: 14 })} Tekrar dene</button>
          <button class="btn-outline" data-a="settings">${icon('settings', { size: 14 })} Ayarlar</button>
          <button class="btn-outline" data-a="quit">${icon('power', { size: 14 })} Kapat</button>
        </div>
      </div>`;
  }
  return `
    <div class="w-state">
      ${icon('folder', { size: 28 })}
      <h2>Başlamak için bir klasör ekle</h2>
      <p>mediago izlediğin klasörlerdeki video, resim ve sesleri listeler.</p>
      <div class="w-state-actions">
        <button class="btn-accent" data-a="settings">${icon('settings', { size: 14 })} Ayarlar</button>
        <button class="btn-outline" data-a="quit">${icon('power', { size: 14 })} Kapat</button>
      </div>
    </div>`;
}

// ── Ana çizim ─────────────────────────────────────────────────────────────
export async function renderWelcome() {
  const token = ++_token;
  prepare();
  const el = root();

  if (!state.loaded) { showWelcomeSkeleton(); return; }

  // Klasör yok / erişilemiyor: yalnızca selam + durum mesajı
  if (!state.tree.length) {
    el.innerHTML = `<div class="w-inner">${headHtml()}${emptyHtml()}</div>`;
    el.querySelector('[data-a="retry"]')?.addEventListener('click', () => document.getElementById('btnRefresh').click());
    el.querySelector('[data-a="settings"]')?.addEventListener('click', () => document.getElementById('btnSettings').click());
    el.querySelector('[data-a="quit"]').addEventListener('click', () => quitApp());
    return;
  }

  const [recent, favs] = await Promise.all([
    api('/api/watch/recent?limit=100').catch(() => ({ items: [] })),
    api('/api/favorites').catch(() => ({ favorites: [] })),
  ]);
  if (token !== _token) return;                       // bu arada başka sayfaya geçildi

  const recItems = (recent.items || []).filter(f => f.type === 'video');
  const resumeIdx = recItems.findIndex(f => f.position > 5 && f.progress < 0.95);
  const resume = resumeIdx >= 0 ? recItems[resumeIdx] : null;
  const t = inventory();

  const resumeHtml = resume ? `
    <button class="w-link w-resume" type="button">
      <span class="w-ic">${icon('play', { size: 14, fill: true })}</span>
      <span class="w-rt"><b>Devam et</b><em title="${esc(resume.name)}">${esc(stripExt(resume.name))} · %${Math.round(resume.progress * 100)}${resume.duration > 0 ? ' · ' + fmtLeft(resume.duration - resume.position) : ''}</em></span>
      <span class="w-chev">${icon('chevron-right', { size: 15 })}</span>
    </button>` : '';

  const missing = state.unavailable.length
    ? `<div class="w-note" title="${esc(state.unavailable.join('\n'))}">${icon('hard-drive', { size: 13 })} ${state.unavailable.length} izlenen klasöre ulaşılamıyor</div>` : '';

  el.innerHTML = `
    <div class="w-inner">
      ${headHtml()}
      ${inventoryHtml()}
      ${missing}
      <nav class="w-nav" aria-label="Sayfalar">
        ${resumeHtml}
        ${linkHtml('izlenenler', 'history',  'Son izlenenler', recItems.length)}
        ${linkHtml('favoriler',  'star',     'Favoriler',      (favs.favorites || []).length)}
        ${linkHtml('yeni',       'sparkles', 'Son eklenenler')}
        ${linkHtml('klasorler',  'folder',   'Klasörler',      topFolders(state.tree).length)}
        ${linkHtml('tum',        'layers',   'Tüm videolar',   t.video.n)}
      </nav>
      <div class="w-actions">
        <button class="btn-accent w-go" type="button">Ana sayfaya geç <kbd>Enter</kbd></button>
        <button class="btn-outline w-quit" type="button">${icon('power', { size: 14 })} Kapat</button>
        <span class="w-hint">Ara <kbd>Ctrl</kbd> <kbd>K</kbd></span>
      </div>
      <label class="w-check">
        <input type="checkbox" id="welcomeNever"${welcomeEnabled() ? '' : ' checked'}/>
        <span class="w-box">${icon('check', { size: 12 })}</span>
        Açılışta bir daha gösterme
      </label>
    </div>`;

  // Sayılar 0'dan sayarak gelir; çubuklar genişleyerek dolar
  el.querySelectorAll('.inv-n').forEach(n => flowInto(n, n.dataset.n, { from: 0 }));
  requestAnimationFrame(() => requestAnimationFrame(() => {
    el.querySelectorAll('.inv-bar i').forEach(i => { i.style.width = i.dataset.w + '%'; });
  }));

  el.querySelector('.w-resume')?.addEventListener('click', () => openPlayerFrom(null, recItems, resumeIdx));
  el.querySelector('.w-go').addEventListener('click', () => go(''));
  el.querySelector('.w-quit').addEventListener('click', () => quitApp());
  el.querySelector('#welcomeNever').addEventListener('change', e => setWelcomeEnabled(!e.target.checked));
  el.querySelector('.w-go').focus({ preventScroll: true });     // Enter ile ana sayfaya geçilir
  el.scrollTop = 0;
}

// Ayarlar'daki anahtar değişince bu sayfadaki kutu da güncellensin
document.addEventListener('prefs:welcome', e => {
  const cb = document.getElementById('welcomeNever');
  if (cb) cb.checked = !e.detail;
});
