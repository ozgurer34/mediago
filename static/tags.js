/* tags.js — Tag ve Favori yönetimi
 *
 * Dışa aktarılanlar:
 *  - initTagSystem()          → uygulama başında bir kez çağrılır
 *  - renderCardExtras(card, f) → her medya kartına tag + favori ekler
 *  - getActiveFilters()        → { tags: Set<id>, favOnly: bool }
 *  - onFilterChange(cb)        → filtre değişince callback
 */

import { api, esc, toast } from './utils.js';
import { icon }            from './icons.js';

// ── Uygulama geneli cache ─────────────────────────────────────────────────
let _allTags    = [];   // [ {id, name, color}, ... ]
let _favorites  = new Set();  // favori path'leri
let _fileTags   = new Map();  // path → [ {id,name,color} ]

// ── Filtre state ──────────────────────────────────────────────────────────
let _activeTagIds = new Set();
let _favOnly      = false;
let _filterCbs    = [];

// ═════════════════════════════════════════════════════════════════════════
// INIT
// ═════════════════════════════════════════════════════════════════════════

export async function initTagSystem() {
  await Promise.all([_loadAllTags(), _loadFavorites()]);
  _renderFilterBar();
}

async function _loadAllTags() {
  try {
    const res = await api('/api/tags');
    _allTags = Array.isArray(res) ? res : [];
  } catch (_) { _allTags = []; }
}

async function _loadFavorites() {
  try {
    const res = await api('/api/favorites');
    _favorites = new Set(res.favorites || []);
  } catch (_) { _favorites = new Set(); }
}

// ═════════════════════════════════════════════════════════════════════════
// KART EKSTRALARI (favori düğmesi + etiket çipleri + etiket ekle)
// ═════════════════════════════════════════════════════════════════════════

export function renderCardExtras(card, f) {
  // ── Favori düğmesi ──
  const favBtn = document.createElement('button');
  favBtn.className = 'card-fav-btn';
  favBtn.title     = 'Favorilere ekle / çıkar';
  const paintFav = () => {
    const on = _favorites.has(f.path);
    favBtn.classList.toggle('active', on);
    favBtn.innerHTML = icon('star', { size: 14, fill: on });
  };
  paintFav();
  favBtn.addEventListener('click', async e => {
    e.stopPropagation();
    const on = await toggleFavorite(f.path);   // toast + filtre bildirimi orada
    if (on !== null) paintFav();
  });
  card.appendChild(favBtn);

  // ── Etiket alanı ──
  const tagArea = document.createElement('div');
  tagArea.className = 'card-tag-area';
  card.appendChild(tagArea);

  const cached = _fileTags.get(f.path);
  if (cached) {
    _renderTagChips(tagArea, cached, f);
  } else {
    api(`/api/media/tags?path=${encodeURIComponent(f.path)}`).then(res => {
      if (!res.ok) return;
      _fileTags.set(f.path, res.tags);
      _renderTagChips(tagArea, res.tags, f);
    }).catch(() => {});
  }

  // ── Etiket ekle ──
  const addTagBtn = document.createElement('button');
  addTagBtn.className = 'card-tag-add';
  addTagBtn.title     = 'Etiket ekle';
  addTagBtn.innerHTML = icon('tag', { size: 13 });
  addTagBtn.addEventListener('click', e => {
    e.stopPropagation();
    _openTagPopup(addTagBtn, f.path, tagArea, f);
  });
  card.appendChild(addTagBtn);
}

// ── Etiket çiplerini çiz (nokta + ad + hover'da ×) ───────────────────────
function _renderTagChips(tagArea, tags, f) {
  tagArea.innerHTML = '';
  tags.forEach(t => {
    const chip = document.createElement('span');
    chip.className = 'tag-chip';
    chip.title     = 'Etiketi kaldır';
    chip.style.setProperty('--tag-color', t.color);
    chip.innerHTML = `<i class="tag-dot"></i><span>${esc(t.name)}</span>${icon('x', { size: 11, cls: 'tag-x' })}`;

    chip.addEventListener('click', async e => {
      e.stopPropagation();
      const res = await api('/api/tags/remove', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ file_path: f.path, tag_id: t.id }),
      });
      if (!res.ok) return;
      _fileTags.set(f.path, res.file_tags);
      _renderTagChips(tagArea, res.file_tags, f);
      _notifyFilterChange();
    });
    tagArea.appendChild(chip);
  });
}

// ═════════════════════════════════════════════════════════════════════════
// ETİKET POPUP'I (etiket seç / yeni etiket oluştur)
// ═════════════════════════════════════════════════════════════════════════

let _activePopup = null;
let _popupAnchor = null;

function _closePopup() {
  if (!_activePopup) return;
  _activePopup.remove();
  _activePopup = null;
  _popupAnchor = null;
  document.removeEventListener('click',   _popupOutside, true);
  document.removeEventListener('keydown', _popupKey,     true);
  document.removeEventListener('scroll',  _closePopup,   true);
  window.removeEventListener('resize',    _closePopup);
}
function _popupOutside(e) {
  if (_activePopup && !_activePopup.contains(e.target) && !_popupAnchor.contains(e.target)) _closePopup();
}
function _popupKey(e) {
  if (e.key === 'Escape') { e.stopPropagation(); _closePopup(); }
}

function _openTagPopup(anchor, filePath, tagArea, f) {
  if (_activePopup) { const same = _popupAnchor === anchor; _closePopup(); if (same) return; }

  const popup = document.createElement('div');
  popup.className = 'tag-popup';
  popup.setAttribute('role', 'dialog');
  popup.setAttribute('aria-label', 'Etiketler');
  _activePopup = popup;
  _popupAnchor = anchor;

  const list = document.createElement('div');
  list.className = 'tag-popup-list';

  const currentIds = new Set((_fileTags.get(filePath) || []).map(t => t.id));

  const post = (url, body) => api(url, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });

  // Listeyi (yerinde) yeniden çiz: seçili satırlarda ✓
  const buildRows = () => {
    list.innerHTML = '';
    if (!_allTags.length) {
      list.innerHTML = '<div class="tag-popup-empty">Henüz etiket yok. Aşağıdan oluştur.</div>';
      return;
    }
    _allTags.forEach(t => {
      const sel = currentIds.has(t.id);
      const row = document.createElement('div');
      row.className = 'tag-popup-row' + (sel ? ' selected' : '');
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', sel ? 'true' : 'false');
      row.innerHTML = `<i class="tag-dot" style="background:${esc(t.color)}"></i>
        <span class="tag-popup-name">${esc(t.name)}</span>${sel ? icon('check', { size: 14, cls: 'tag-check' }) : ''}`;

      row.addEventListener('click', async e => {
        e.stopPropagation();
        const res = sel
          ? await post('/api/tags/remove', { file_path: filePath, tag_id: t.id })
          : await post('/api/tags',        { file_path: filePath, name: t.name });
        if (!res.ok) return;
        _fileTags.set(filePath, res.file_tags);
        _renderTagChips(tagArea, res.file_tags, f);
        if (sel) currentIds.delete(t.id); else currentIds.add(t.id);
        buildRows();
        _notifyFilterChange();
      });
      list.appendChild(row);
    });
  };
  buildRows();

  // Yeni etiket
  const newRow = document.createElement('div');
  newRow.className = 'tag-popup-new';
  const input = document.createElement('input');
  input.type = 'text'; input.placeholder = 'Yeni etiket adı…';
  input.className = 'tag-popup-input'; input.maxLength = 32;
  const addBtn = document.createElement('button');
  addBtn.className = 'tag-popup-add'; addBtn.title = 'Oluştur ve ekle';
  addBtn.innerHTML = icon('plus', { size: 15 });

  const createTag = async () => {
    const name = input.value.trim();
    if (!name) return;
    const res = await post('/api/tags', { file_path: filePath, name });
    if (!res.ok) return;
    _fileTags.set(filePath, res.file_tags);
    _renderTagChips(tagArea, res.file_tags, f);
    if (!_allTags.find(t => t.id === res.tag.id)) _allTags.push(res.tag);
    currentIds.add(res.tag.id);
    input.value = '';
    toast(`"${res.tag.name}" eklendi`);
    buildRows();
    list.scrollTop = list.scrollHeight;
    _notifyFilterChange();
    _renderFilterBar();
  };
  addBtn.addEventListener('click', e => { e.stopPropagation(); createTag(); });
  input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.stopPropagation(); createTag(); } });

  newRow.append(input, addBtn);
  popup.append(list, newRow);
  document.body.appendChild(popup);

  // Konum: görünüm penceresine göre (fixed); yer yoksa düğmenin üstüne çevir
  const r  = anchor.getBoundingClientRect();
  const ph = popup.offsetHeight || 220, pw = popup.offsetWidth || 220;
  const below = r.bottom + 6 + ph <= window.innerHeight - 8;
  popup.style.top  = `${Math.max(8, below ? r.bottom + 6 : r.top - ph - 6)}px`;
  popup.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - pw - 8))}px`;

  document.addEventListener('click',   _popupOutside, true);
  document.addEventListener('keydown', _popupKey,     true);
  document.addEventListener('scroll',  _closePopup,   true);   // içerik kayınca kapan (konum sapmasın)
  window.addEventListener('resize',    _closePopup);
  input.focus();
}

// ═════════════════════════════════════════════════════════════════════════
// FİLTRE ÇUBUĞU (favori + etiket filtreleri)
// ═════════════════════════════════════════════════════════════════════════

function _renderFilterBar() {
  const bar = document.getElementById('filterBar');
  if (!bar) return;
  bar.innerHTML = '';

  const mk = (cls, html) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = cls;
    b.innerHTML = html;
    return b;
  };

  // Yalnızca favoriler
  const favBtn = mk('filter-btn' + (_favOnly ? ' active' : ''),
    `${icon('star', { size: 13, fill: _favOnly })}<span>Favoriler</span>`);
  favBtn.setAttribute('aria-pressed', String(_favOnly));
  favBtn.addEventListener('click', () => {
    _favOnly = !_favOnly;
    favBtn.classList.toggle('active', _favOnly);
    favBtn.setAttribute('aria-pressed', String(_favOnly));
    favBtn.innerHTML = `${icon('star', { size: 13, fill: _favOnly })}<span>Favoriler</span>`;
    _notifyFilterChange();
  });
  bar.appendChild(favBtn);

  // Etiketler
  _allTags.forEach(t => {
    const on  = _activeTagIds.has(t.id);
    const btn = mk('filter-btn filter-tag-btn' + (on ? ' active' : ''), `<i class="tag-dot"></i><span>${esc(t.name)}</span>`);
    btn.style.setProperty('--tag-color', t.color);
    btn.setAttribute('aria-pressed', String(on));
    btn.addEventListener('click', () => {
      if (_activeTagIds.has(t.id)) _activeTagIds.delete(t.id); else _activeTagIds.add(t.id);
      btn.classList.toggle('active', _activeTagIds.has(t.id));
      btn.setAttribute('aria-pressed', String(_activeTagIds.has(t.id)));
      _notifyFilterChange();
    });
    bar.appendChild(btn);
  });

  // Temizle (filtre varsa)
  if (_favOnly || _activeTagIds.size > 0) {
    const clearBtn = mk('filter-clear', `${icon('x', { size: 13 })}<span>Temizle</span>`);
    clearBtn.addEventListener('click', () => {
      _favOnly = false;
      _activeTagIds.clear();
      _renderFilterBar();
      _notifyFilterChange();
    });
    bar.appendChild(clearBtn);
  }
}

// ═════════════════════════════════════════════════════════════════════════
// FİLTRE API (content.js tarafından kullanılır)
// ═════════════════════════════════════════════════════════════════════════

export function getActiveFilters() {
  return { tagIds: new Set(_activeTagIds), favOnly: _favOnly };
}

export function isFavorite(path) {
  return _favorites.has(path);
}

/** Favori aç/kapat (ana sayfa kartları için). Yeni durumu döner (true=favori), hata → null. */
export async function toggleFavorite(path) {
  const res = await api('/api/favorite', {
    method:  'POST',
    headers: { 'Content-Type': 'application/json' },
    body:    JSON.stringify({ file_path: path }),
  });
  if (!res.ok) return null;
  if (res.favorited) { _favorites.add(path);    toast('Favorilere eklendi'); }
  else               { _favorites.delete(path); toast('Favorilerden çıkarıldı'); }
  _notifyFilterChange();
  return !!res.favorited;
}

export function onFilterChange(cb) {
  _filterCbs.push(cb);
}

export function applyFilters(files) {
  const { tagIds, favOnly } = getActiveFilters();
  const noFilter = !favOnly && tagIds.size === 0;
  if (noFilter) return files;

  return files.filter(f => {
    if (favOnly && !_favorites.has(f.path)) return false;
    if (tagIds.size > 0) {
      const ft = _fileTags.get(f.path) || [];
      const ftIds = new Set(ft.map(t => t.id));
      for (const id of tagIds) {
        if (!ftIds.has(id)) return false;
      }
    }
    return true;
  });
}

/**
 * Tüm ağaçtan (tree) filtre koşuluna uyan dosyaları toplar.
 * Filtre aktif değilse boş dizi döner.
 */
export async function collectGlobalFiltered(tree) {
  const { tagIds, favOnly } = getActiveFilters();
  if (!favOnly && tagIds.size === 0) return null; // filtre yok

  // Tag'li dosyalar için önce dosya yollarını backend'den çek
  let tagPaths = null;
  if (tagIds.size > 0) {
    const params = [...tagIds].map(id => `tag_id=${id}`).join('&');
    try {
      const res = await fetch(`/api/media/by-tag?${params}`);
      const data = await res.json();
      tagPaths = new Set(data.paths || []);
    } catch (_) { tagPaths = new Set(); }
  }

  const results = [];
  function walk(node) {
    for (const f of (node.files || [])) {
      if (favOnly && !_favorites.has(f.path)) continue;
      if (tagPaths !== null && !tagPaths.has(f.path)) continue;
      results.push({ ...f, _folderName: node.name, _folderPath: node.path });
    }
    for (const child of (node.children || [])) walk(child);
  }
  for (const root of tree) walk(root);
  return results;
}

function _notifyFilterChange() {
  _renderFilterBar();
  _filterCbs.forEach(cb => cb());
}