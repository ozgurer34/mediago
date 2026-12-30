/* palette.js — Ctrl+K komut paleti (native <dialog>)
 *
 *  openPalette() / closePalette() / initPalette()
 *  Arama istemcide, bellekteki ağaç üzerinde yapılır (Türkçe harf katlamalı: "sinema" → "Sinema").
 */

import { state }                      from './state.js';
import { api, esc }                   from './utils.js';
import { icon }                       from './icons.js';
import { go, slugFor }                from './router.js';
import { openPlayer }                 from './player.js';
import { quitApp }                    from './quit.js';

let dlg, input, list, active = 0, rows = [], recent = [], _idx = null, closing = false;

// ── Yardımcılar ───────────────────────────────────────────────────────────
export function fold(s) {
  return String(s).toLocaleLowerCase('tr')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/ı/g, 'i');
}

function stripExt(n) { return n.replace(/\.[^.]+$/, ''); }

// Eşleşme puanı: hepsi bulunmalı; baştan eşleşme > kelime başı > içinde geçme
function score(hay, tokens) {
  let total = 0;
  for (const t of tokens) {
    const i = hay.indexOf(t);
    if (i < 0) return -1;
    total += i === 0 ? 30 : /[\s._\-\[\(]/.test(hay[i - 1]) ? 20 : 10;
  }
  return total - hay.length * 0.01;
}

function index() {
  if (_idx && _idx.tree === state.tree) return _idx;
  const folders = [], videos = [];
  const walk = (n, isRoot) => {
    folders.push({ node: n, fold: fold(n.name) });
    for (const f of n.files || []) {
      if (f.type === 'video') videos.push({ file: f, fold: fold(stripExt(f.name)), folder: n.name });
    }
    (n.children || []).forEach(c => walk(c, false));
  };
  state.tree.forEach(n => walk(n, true));
  _idx = { tree: state.tree, folders, videos };
  return _idx;
}

function countVideos(n) {
  let c = (n.files || []).filter(f => f.type === 'video').length;
  (n.children || []).forEach(k => { c += countVideos(k); });
  return c;
}

// ── Koleksiyonlar (dock ile aynı hedefler) ───────────────────────────────
const COLLECTIONS = [
  { label: 'Ana sayfa',      ic: 'house',  run: () => go('') },
  { label: 'Son izlenenler', ic: 'film',   run: () => go('izlenenler') },
  { label: 'Son eklenenler', ic: 'film',   run: () => go('yeni') },
  { label: 'Favoriler',      ic: 'star',   run: () => go('favoriler') },
  { label: 'Tüm videolar',   ic: 'layers', run: () => go('tum') },
  { label: 'Klasörler',      ic: 'folder', run: () => go('klasorler') },
  { label: 'Etiketler',      ic: 'tag',    run: () => go('etiketler') },
  { label: 'Karşılama sayfası', ic: 'sparkles', run: () => go('karsilama') },
  { label: "mediago'yu kapat", ic: 'power', run: () => quitApp() },
  { label: 'Ayarlar',        ic: 'settings', run: () => document.getElementById('btnSettings')?.click() },
];

// ── Sonuçları hesapla ─────────────────────────────────────────────────────
function compute(q) {
  const tokens = fold(q).split(/\s+/).filter(Boolean);
  const sections = [];

  if (!tokens.length) {
    sections.push({ title: 'Koleksiyonlar', items: COLLECTIONS.map(c => ({
      ic: c.ic, title: c.label, hint: 'Koleksiyon', run: c.run })) });
    if (recent.length) {
      sections.push({ title: 'Son izlenenler', items: recent.map((f, i) => ({
        ic: 'film', title: stripExt(f.name), hint: f.folder || '',
        run: () => openPlayer(recent, i) })) });
    }
    return sections;
  }

  const cols = COLLECTIONS
    .map(c => ({ c, s: score(fold(c.label), tokens) })).filter(x => x.s >= 0)
    .sort((a, b) => b.s - a.s);
  if (cols.length) sections.push({ title: 'Koleksiyonlar', items: cols.map(({ c }) => ({
    ic: c.ic, title: c.label, hint: 'Koleksiyon', run: c.run })) });

  const { folders, videos } = index();
  const fm = folders.map(f => ({ f, s: score(f.fold, tokens) })).filter(x => x.s >= 0)
    .sort((a, b) => b.s - a.s).slice(0, 5);
  if (fm.length) sections.push({ title: 'Klasörler', items: fm.map(({ f }) => ({
    ic: 'folder', title: f.node.name, hint: `${countVideos(f.node)} video`,
    run: () => go(slugFor(f.node)) })) });

  const vm = videos.map(v => ({ v, s: score(v.fold, tokens) })).filter(x => x.s >= 0)
    .sort((a, b) => b.s - a.s).slice(0, 8);
  if (vm.length) {
    const files = vm.map(x => x.v.file);
    sections.push({ title: 'Videolar', items: vm.map(({ v }, i) => ({
      ic: 'film', title: stripExt(v.file.name), hint: v.folder,
      run: () => openPlayer(files, i) })) });
  }
  return sections;
}

// ── Çizim ─────────────────────────────────────────────────────────────────
function render() {
  const sections = compute(input.value);
  rows = [];
  list.innerHTML = '';
  if (!sections.length) {
    list.innerHTML = '<div class="cmdk-empty">Sonuç bulunamadı.</div>';
    return;
  }
  for (const sec of sections) {
    const h = document.createElement('div');
    h.className = 'cmdk-group';
    h.textContent = sec.title;
    list.appendChild(h);
    for (const it of sec.items) {
      const el = document.createElement('div');
      el.className = 'cmdk-item';
      el.setAttribute('role', 'option');
      el.id = `cmdk-opt-${rows.length}`;
      el.innerHTML = `${icon(it.ic, { size: 16 })}<span class="cmdk-t">${esc(it.title)}</span><span class="cmdk-h">${esc(it.hint || '')}</span>`;
      const i = rows.length;
      el.addEventListener('mousemove', () => { if (active !== i) setActive(i, false); });
      el.addEventListener('click', () => runAt(i));
      list.appendChild(el);
      rows.push({ el, it });
    }
  }
  setActive(0);
}

function setActive(i, scroll = true) {
  active = Math.max(0, Math.min(i, rows.length - 1));
  rows.forEach((r, k) => {
    r.el.classList.toggle('active', k === active);
    r.el.setAttribute('aria-selected', k === active ? 'true' : 'false');
  });
  const cur = rows[active]?.el;
  if (cur) {
    input.setAttribute('aria-activedescendant', cur.id);
    if (scroll) cur.scrollIntoView({ block: 'nearest' });
  }
}

function runAt(i) {
  const r = rows[i];
  if (!r) return;
  closePalette(() => r.it.run());
}

// ── Aç / kapat ────────────────────────────────────────────────────────────
export async function openPalette() {
  if (!dlg || dlg.open) return;
  closing = false;
  input.value = '';
  dlg.showModal();
  render();
  input.focus();
  // "Son izlenenler" önerisi (yalnızca boş sorguda görünür); gelince yeniden çiz
  try {
    const r = await api('/api/watch/recent?limit=5');
    recent = (r.items || []).filter(f => f.type === 'video');
    if (dlg.open && !input.value) render();
  } catch (_) { recent = []; }
}

export function closePalette(after) {
  if (!dlg || !dlg.open || closing) { after?.(); return; }
  closing = true;
  dlg.dataset.closing = '';
  setTimeout(() => {
    dlg.close();
    delete dlg.dataset.closing;
    closing = false;
    after?.();
  }, 110);
}

export function initPalette() {
  dlg = document.createElement('dialog');
  dlg.className = 'ui-dialog cmdk';
  dlg.setAttribute('aria-label', 'Komut paleti');
  dlg.innerHTML = `
    <div class="cmdk-top">${icon('search', { size: 16 })}
      <input class="cmdk-input" type="text" placeholder="Video, klasör veya koleksiyon ara…"
             autocomplete="off" spellcheck="false" role="combobox"
             aria-expanded="true" aria-controls="cmdkList"/>
      <kbd>Esc</kbd>
    </div>
    <div class="cmdk-list" id="cmdkList" role="listbox"></div>
    <div class="cmdk-foot"><span><kbd>↑</kbd><kbd>↓</kbd> gezin</span><span><kbd>Enter</kbd> aç</span></div>`;
  document.body.appendChild(dlg);
  input = dlg.querySelector('.cmdk-input');
  list  = dlg.querySelector('.cmdk-list');

  input.addEventListener('input', render);

  // Palet açıkken hiçbir tuş oynatıcı/ses kısayollarına ulaşmasın
  dlg.addEventListener('keydown', e => {
    e.stopPropagation();
    if (e.key === 'ArrowDown')      { e.preventDefault(); setActive(active + 1); }
    else if (e.key === 'ArrowUp')   { e.preventDefault(); setActive(active - 1); }
    else if (e.key === 'Home' && e.target !== input) { e.preventDefault(); setActive(0); }
    else if (e.key === 'Enter')     { e.preventDefault(); runAt(active); }
  });
  dlg.addEventListener('cancel', e => { e.preventDefault(); closePalette(); });   // Esc
  dlg.addEventListener('click', e => { if (e.target === dlg) closePalette(); });   // arka plan

  // Ctrl+K / Cmd+K — Firefox'un kendi Ctrl+K'sını da engeller
  document.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      e.stopPropagation();
      dlg.open ? closePalette() : openPalette();
    }
  }, true);
}
