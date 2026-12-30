/* cards.js — Ana sayfa raflarının ve tam sayfa listelerin ortak kartları */

import { state }                from './state.js';
import { thumbToUrl, esc, api } from './utils.js';
import { icon }                 from './icons.js';
import { go, slugFor }          from './router.js';
import { openPlayerFrom }       from './transition.js';
import { attachScrub }          from './scrub.js';
import { revealButton }         from './reveal.js';
import { isFavorite, toggleFavorite } from './tags.js';

export function stripExt(name) { return name.replace(/\.[^.]+$/, ''); }

export function fmtDur(s) {
  s = Math.max(0, Math.floor(s || 0));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}`
           : `${m}:${String(x).padStart(2, '0')}`;
}

export function fmtLeft(s) {
  const m = Math.max(1, Math.round(s / 60));
  if (m < 60) return `${m} dk kaldı`;
  const h = Math.floor(m / 60), r = m % 60;
  return r ? `${h} sa ${r} dk kaldı` : `${h} sa kaldı`;
}

// ── Süreler (ağaçta yok; önizleme VTT'sinden /api/durations) ─────────────
let _durP = null, _durTree = null;
export function getDurations() {
  if (_durP && _durTree === state.tree) return _durP;
  _durTree = state.tree;
  _durP = api('/api/durations').then(r => r.durations || {}).catch(() => ({}));
  return _durP;
}

// ── Ağaç gezintisi (ağaç yenilenince sıfırlanır) ─────────────────────────
let _idx = null;
export function index() {
  if (_idx && _idx.tree === state.tree) return _idx;
  const byPath = new Map(), allVideos = [];
  const walk = n => {
    for (const f of n.files || []) {
      byPath.set(f.path, f);
      if (f.type === 'video') allVideos.push(f);
    }
    (n.children || []).forEach(walk);
  };
  state.tree.forEach(walk);
  _idx = { tree: state.tree, byPath, allVideos, vcount: new WeakMap() };
  return _idx;
}

export function videoCount(node) {
  const m = index().vcount;
  if (m.has(node)) return m.get(node);
  let n = (node.files || []).filter(f => f.type === 'video').length;
  (node.children || []).forEach(c => { n += videoCount(c); });
  m.set(node, n);
  return n;
}

// Klasör önizleme yığını için en çok `max` video görseli (derinlik öncelikli)
export function previewThumbs(node, max = 3, out = []) {
  for (const f of node.files || []) {
    if (out.length >= max) return out;
    if (f.type === 'video' && f.thumb_jpg) out.push(f.thumb_jpg);
  }
  for (const c of node.children || []) {
    if (out.length >= max) break;
    previewThumbs(c, max, out);
  }
  return out;
}

// ── Video kartı ───────────────────────────────────────────────────────────
export function videoCard(f, list, i) {
  const el = document.createElement('div');
  el.className = 'hcard';
  const img = f.thumb_jpg
    ? `<img src="${thumbToUrl(f.thumb_jpg)}" loading="lazy" draggable="false" alt=""/>`
    : `<div class="hph">${icon('film', { size: 26 })}</div>`;
  const prog = f.progress > 0 && f.progress < 0.95
    ? `<div class="hpg"><i style="width:${(f.progress * 100).toFixed(1)}%"></i></div>` : '';
  const dur = f.duration > 0 ? `<span class="htm">${fmtDur(f.duration)}</span>` : '';
  el.innerHTML = `
    <div class="hth">
      ${img}
      <button class="hfav${isFavorite(f.path) ? ' on' : ''}" title="Favori" aria-label="Favori">${icon('star', { size: 15, fill: isFavorite(f.path) })}</button>
      ${dur}${prog}
    </div>
    <p title="${esc(f.name)}">${esc(stripExt(f.name))}</p>`;

  const fav = el.querySelector('.hfav');
  fav.addEventListener('click', async e => {
    e.stopPropagation();
    const on = await toggleFavorite(f.path);
    if (on === null) return;
    fav.classList.toggle('on', on);
    fav.innerHTML = icon('star', { size: 15, fill: on });
  });
  const th = el.querySelector('.hth');
  th.appendChild(revealButton(f.path));
  attachScrub(th, f);
  th.addEventListener('click', () => openPlayerFrom(th, list, i));
  return el;
}

// ── Klasör kartı (üst üste binmiş önizleme yığını) ───────────────────────
export function folderCard(node, label) {
  const el = document.createElement('div');
  el.className = 'hfold';
  const thumbs = previewThumbs(node);
  const stack = thumbs.length
    ? thumbs.map(t => `<img src="${thumbToUrl(t)}" loading="lazy" draggable="false" alt=""/>`).join('')
    : `<div class="hph">${icon('folder', { size: 28 })}</div>`;
  el.innerHTML = `
    <div class="hstack">${stack}</div>
    <div class="hmeta"><b title="${esc(label || node.name)}">${esc(label || node.name)}</b><span>${videoCount(node)} video</span></div>`;
  el.addEventListener('click', () => go(slugFor(node)));
  el.appendChild(revealButton(node.path, { dir: true, cls: 'hreveal fold' }));
  return el;
}

export function allVideosCard() {
  const el = document.createElement('div');
  el.className = 'hfold all';
  el.innerHTML = `
    <div class="hstack">${icon('layers', { size: 30 })}</div>
    <div class="hmeta"><b>Tüm videolar</b><span>${index().allVideos.length} video</span></div>`;
  el.addEventListener('click', () => go('tum'));
  return el;
}
