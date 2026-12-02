/* tags.js — Tag ve Favori yönetimi
 *
 * Dışa aktarılanlar:
 *  - initTagSystem()          → uygulama başında bir kez çağrılır
 *  - renderCardExtras(card, f) → her medya kartına tag + favori ekler
 *  - getActiveFilters()        → { tags: Set<id>, favOnly: bool }
 *  - onFilterChange(cb)        → filtre değişince callback
 */

import { api, esc, toast } from './utils.js';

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
// KART EKSTRALARı (tag chip'leri + favori butonu)
// ═════════════════════════════════════════════════════════════════════════

export function renderCardExtras(card, f) {
  // ── Favori butonu ──
  const favBtn = document.createElement('button');
  favBtn.className = 'card-fav-btn' + (_favorites.has(f.path) ? ' active' : '');
  favBtn.title     = 'Favorilere ekle / çıkar';
  favBtn.innerHTML = '★';
  favBtn.addEventListener('click', async e => {
    e.stopPropagation();
    const res = await api('/api/favorite', {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ file_path: f.path }),
    });
    if (!res.ok) return;
    if (res.favorited) {
      _favorites.add(f.path);
      favBtn.classList.add('active');
      toast('Favorilere eklendi ★');
    } else {
      _favorites.delete(f.path);
      favBtn.classList.remove('active');
      toast('Favorilerden çıkarıldı');
    }
    _notifyFilterChange();
  });
  card.appendChild(favBtn);

  // ── Tag alanı ──
  const tagArea = document.createElement('div');
  tagArea.className = 'card-tag-area';
  card.appendChild(tagArea);

  // Cachedeki tag'leri hemen göster, sonra API'den güncelle
  const cached = _fileTags.get(f.path);
  if (cached) {
    _renderTagChips(tagArea, cached, f);
  } else {
    // İlk yükleme — API'den çek
    api(`/api/media/tags?path=${encodeURIComponent(f.path)}`).then(res => {
      if (!res.ok) return;
      _fileTags.set(f.path, res.tags);
      _renderTagChips(tagArea, res.tags, f);
    }).catch(() => {});
  }

  // ── Tag ekle butonu ──
  const addTagBtn = document.createElement('button');
  addTagBtn.className = 'card-tag-add btn-ghost-sm';
  addTagBtn.title     = 'Tag ekle';
  addTagBtn.innerHTML = '＋';
  addTagBtn.addEventListener('click', e => {
    e.stopPropagation();
    _openTagPopup(addTagBtn, f.path, tagArea, f);
  });
  card.appendChild(addTagBtn);
}

// ── Tag chip'lerini render et ─────────────────────────────────────────────

function _renderTagChips(tagArea, tags, f) {
  tagArea.innerHTML = '';
  tags.forEach(t => {
    const chip = document.createElement('span');
    chip.className   = 'tag-chip';
    chip.style.setProperty('--tag-color', t.color);
    chip.textContent = t.name;

    // Chip'e tıklayınca tag'i kaldır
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
// TAG POPUP (tag ekle / yeni tag oluştur)
// ═════════════════════════════════════════════════════════════════════════

let _activePopup = null;

function _openTagPopup(anchor, filePath, tagArea, f) {
  // Varsa kapat
  if (_activePopup) { _activePopup.remove(); _activePopup = null; return; }

  const popup = document.createElement('div');
  popup.className = 'tag-popup';
  _activePopup = popup;

  // Mevcut tag'ler listesi
  const list = document.createElement('div');
  list.className = 'tag-popup-list';

  const currentTags = _fileTags.get(filePath) || [];
  const currentIds  = new Set(currentTags.map(t => t.id));

  if (_allTags.length === 0) {
    list.innerHTML = '<div class="tag-popup-empty">Henüz tag yok</div>';
  } else {
    _allTags.forEach(t => {
      const row = document.createElement('div');
      row.className = 'tag-popup-row' + (currentIds.has(t.id) ? ' selected' : '');

      const dot = document.createElement('span');
      dot.className = 'tag-dot';
      dot.style.background = t.color;

      const name = document.createElement('span');
      name.className   = 'tag-popup-name';
      name.textContent = t.name;

      row.appendChild(dot);
      row.appendChild(name);

      row.addEventListener('click', async e => {
        e.stopPropagation();
        if (currentIds.has(t.id)) {
          // Kaldır
          const res = await api('/api/tags/remove', {
            method:  'POST',
            headers: { 'Content-Type': 'application/json' },
            body:    JSON.stringify({ file_path: filePath, tag_id: t.id }),
          });
          if (res.ok) {
            _fileTags.set(filePath, res.file_tags);
            _renderTagChips(tagArea, res.file_tags, f);
            currentIds.delete(t.id);
            row.classList.remove('selected');
            _notifyFilterChange();
          }
        } else {
          // Ekle
          const res = await api('/api/tags', {
            method:  'POST',
            headers: { 'Content-Type': 'application/json' },
            body:    JSON.stringify({ file_path: filePath, name: t.name }),
          });
          if (res.ok) {
            _fileTags.set(filePath, res.file_tags);
            _renderTagChips(tagArea, res.file_tags, f);
            currentIds.add(t.id);
            row.classList.add('selected');
            _notifyFilterChange();
          }
        }
      });

      list.appendChild(row);
    });
  }

  // Yeni tag oluştur
  const newRow = document.createElement('div');
  newRow.className = 'tag-popup-new';

  const newInput = document.createElement('input');
  newInput.type        = 'text';
  newInput.placeholder = 'Yeni tag adı…';
  newInput.className   = 'tag-popup-input';
  newInput.maxLength   = 32;

  const newBtn = document.createElement('button');
  newBtn.className   = 'btn-accent';
  newBtn.textContent = '＋';
  newBtn.style.padding = '4px 8px';
  newBtn.style.fontSize = '13px';

  const createTag = async () => {
    const name = newInput.value.trim();
    if (!name) return;
    const res = await api('/api/tags', {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ file_path: filePath, name }),
    });
    if (!res.ok) return;

    // Cache güncelle
    _fileTags.set(filePath, res.file_tags);
    _renderTagChips(tagArea, res.file_tags, f);

    // allTags cache'e ekle
    if (!_allTags.find(t => t.id === res.tag.id)) {
      _allTags.push(res.tag);
    }

    newInput.value = '';
    toast(`"${res.tag.name}" eklendi`);
    _notifyFilterChange();
    _renderFilterBar(); // Filtre çubuğunu güncelle

    // Popup listesini güncelle
    popup.remove();
    _activePopup = null;
    _openTagPopup(anchor, filePath, tagArea, f);
  };

  newBtn.addEventListener('click', e => { e.stopPropagation(); createTag(); });
  newInput.addEventListener('keydown', e => { if (e.key === 'Enter') { e.stopPropagation(); createTag(); } });

  newRow.appendChild(newInput);
  newRow.appendChild(newBtn);

  popup.appendChild(list);
  popup.appendChild(newRow);

  // Popup konumlandır — anchor'ın altına
  document.body.appendChild(popup);
  const rect = anchor.getBoundingClientRect();
  popup.style.top  = `${rect.bottom + window.scrollY + 4}px`;
  popup.style.left = `${Math.min(rect.left, window.innerWidth - 200)}px`;

  // Dışarı tıklayınca kapat
  const closeOnOut = e => {
    if (!popup.contains(e.target) && e.target !== anchor) {
      popup.remove();
      _activePopup = null;
      document.removeEventListener('click', closeOnOut);
    }
  };
  setTimeout(() => document.addEventListener('click', closeOnOut), 10);
}

// ═════════════════════════════════════════════════════════════════════════
// FİLTRE ÇUBUĞU (tag + favori filtreleme)
// ═════════════════════════════════════════════════════════════════════════

function _renderFilterBar() {
  let bar = document.getElementById('filterBar');
  if (!bar) return; // index.html'de yoksa sessizce geç

  bar.innerHTML = '';

  // Sadece favoriler toggle
  const favBtn = document.createElement('button');
  favBtn.className   = 'filter-btn' + (_favOnly ? ' active' : '');
  favBtn.innerHTML   = '★ Favoriler';
  favBtn.addEventListener('click', () => {
    _favOnly = !_favOnly;
    favBtn.classList.toggle('active', _favOnly);
    _notifyFilterChange();
  });
  bar.appendChild(favBtn);

  // Tag filtreleri
  _allTags.forEach(t => {
    const btn = document.createElement('button');
    btn.className = 'filter-btn filter-tag-btn' + (_activeTagIds.has(t.id) ? ' active' : '');
    btn.style.setProperty('--tag-color', t.color);
    btn.textContent = t.name;
    btn.addEventListener('click', () => {
      if (_activeTagIds.has(t.id)) _activeTagIds.delete(t.id);
      else _activeTagIds.add(t.id);
      btn.classList.toggle('active', _activeTagIds.has(t.id));
      _notifyFilterChange();
    });
    bar.appendChild(btn);
  });

  // Filtreyi temizle butonu (aktif filtre varsa)
  if (_favOnly || _activeTagIds.size > 0) {
    const clearBtn = document.createElement('button');
    clearBtn.className   = 'filter-clear btn-ghost-sm';
    clearBtn.textContent = '✕ Temizle';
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