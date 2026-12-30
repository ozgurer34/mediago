
/* settings.js — Ayarlar paneli + kart boyutu + önizleme işlemleri */
 
import { api, esc, toast }  from './utils.js';
import { loadTree }         from './tree.js';
import { setCardSize, savedCardSize } from './content.js';
import { confirmDialog }    from './dialog.js';
import { icon }             from './icons.js';
import { state }            from './state.js';
import { flowInto }         from './numbers.js';
import { go }              from './router.js';
import { welcomeEnabled, setWelcomeEnabled } from './prefs.js';
 
let cfg = { watched_dirs: [], excluded_dirs: [], card_size: 200 };
let progressTimer = null;
let dirty = false;                       // klasör listelerinde kaydedilmemiş değişiklik

const $ = id => document.getElementById(id);

function setDirty(v) {
  dirty = v;
  $('settingsDirty').hidden = !v;
}

export function initSettings() {
  const overlay = $('settingsOverlay');

  // data-icon="…" taşıyan düğmelere Lucide ikonu ekle
  overlay.querySelectorAll('[data-icon]').forEach(el => {
    el.insertAdjacentHTML('afterbegin', icon(el.dataset.icon, { size: el.classList.contains('btn-close') ? 18 : 14 }));
  });

  $('btnSettings').addEventListener('click', openSettings);
  $('closeSettings').addEventListener('click', requestCloseSettings);
  $('btnCancelSettings').addEventListener('click', requestCloseSettings);
  $('btnSaveSettings').addEventListener('click', saveSettings);
  overlay.addEventListener('mousedown', e => { if (e.target === overlay) requestCloseSettings(); });

  $('btnAddWatched').addEventListener('click', () => addDir('watched'));
  $('btnAddExcluded').addEventListener('click', () => addDir('excluded'));
  $('newWatchedDir').addEventListener('keydown',  e => e.key === 'Enter' && addDir('watched'));
  $('newExcludedDir').addEventListener('keydown', e => e.key === 'Enter' && addDir('excluded'));

  // Önizleme işlemleri
  $('btnMissingThumbs').addEventListener('click', buildMissingThumbs);
  $('btnBuildAllThumbs').addEventListener('click', buildAllThumbs);
  $('btnRebuildAllThumbs').addEventListener('click', rebuildAllThumbs);
  $('btnCleanOrphans').addEventListener('click', cleanOrphanThumbs);
  $('btnDeleteAllThumbs').addEventListener('click', deleteAllThumbs);
  const cleanConvBtn = $('btnCleanConverted');
  if (cleanConvBtn) cleanConvBtn.addEventListener('click', cleanConverted);

  // Açılış: karşılama sayfası (anında etkili, kaydetmeye gerek yok)
  $('welcomeToggle').addEventListener('change', e => setWelcomeEnabled(e.target.checked));
  document.addEventListener('prefs:welcome', e => { $('welcomeToggle').checked = e.detail; });
  $('btnShowWelcome').addEventListener('click', async () => {
    await requestCloseSettings();
    if ($('settingsOverlay').classList.contains('hidden')) go('karsilama');
  });

  // Kart boyutu: setCardSize ana çubuk, bu panel ve ön ayar vurgusunu senkron tutar
  $('cardSizeSlider')?.addEventListener('input', e => setCardSize(parseInt(e.target.value, 10)));
  document.querySelectorAll('.size-preset').forEach(btn => {
    btn.addEventListener('click', () => setCardSize(parseInt(btn.dataset.px, 10)));
  });
}

async function openSettings() {
  cfg = await api('/api/config');
  setDirty(false);
  $('welcomeToggle').checked = welcomeEnabled();
  renderList('watchedList',  cfg.watched_dirs,  'watched');
  renderList('excludedList', cfg.excluded_dirs, 'excluded');
 
  // Panel, ana çubukta seçili güncel boyutu göstersin (yoksa config'teki)
  const curSize = savedCardSize() || cfg.card_size;
  if (curSize) setCardSize(curSize, false);
 
  $('settingsOverlay').classList.remove('hidden');
}
 
function closeSettings() {
  $('settingsOverlay').classList.add('hidden');
}

/** Kapat (X, Vazgeç, arka plan, Esc): kaydedilmemiş liste değişikliği varsa onay ister. */
export async function requestCloseSettings() {
  if ($('settingsOverlay').classList.contains('hidden')) return;
  if (dirty && !await confirmDialog({
    title: 'Değişiklikler atılsın mı?',
    description: 'Klasör listelerinde kaydedilmemiş değişiklikler var.',
    confirmText: 'Kapat ve at',
    destructive: true,
  })) return;
  setDirty(false);
  closeSettings();
}

function renderList(ulId, arr, kind) {
  const ul = $(ulId);
  ul.innerHTML = '';
  if (!arr.length) {
    ul.innerHTML = '<li class="empty">Henüz eklenmedi.</li>';
    return;
  }
  arr.forEach((dir, i) => {
    const missing = kind === 'watched' && state.unavailable.includes(dir);
    const li = document.createElement('li');
    li.innerHTML = `
      <span class="dir-ic">${icon(missing ? 'hard-drive' : 'folder', { size: 15 })}</span>
      <span class="dir-path" title="${esc(dir)}">${esc(dir)}</span>
      ${missing ? `<span class="dir-badge" title="Klasör şu an okunamıyor (disk bağlı mı?)">${icon('circle-alert', { size: 12 })}Ulaşılamıyor</span>` : ''}
      <button class="dir-rm" title="Listeden kaldır" aria-label="Listeden kaldır">${icon('trash-2', { size: 14 })}</button>`;
    li.querySelector('.dir-rm').addEventListener('click', () => {
      arr.splice(i, 1);
      setDirty(true);
      renderList(ulId, arr, kind);
    });
    ul.appendChild(li);
  });
}
 
function addDir(kind) {
  const inp = $(kind === 'watched' ? 'newWatchedDir' : 'newExcludedDir');
  const val = inp.value.trim();
  if (!val) return;
  const arr = kind === 'watched' ? cfg.watched_dirs : cfg.excluded_dirs;
  const norm = d => d.replace(/\/+$/, '');
  if (arr.some(d => norm(d) === norm(val))) { toast('Bu klasör zaten listede'); return; }
  arr.push(val);
  setDirty(true);
  renderList(kind === 'watched' ? 'watchedList' : 'excludedList', arr, kind);
  inp.value = '';
}
 
async function saveSettings() {
  const slider = $('cardSizeSlider');
  if (slider) cfg.card_size = parseInt(slider.value, 10);
 
  await api('/api/config', {
    method:  'POST',
    headers: { 'Content-Type': 'application/json' },
    body:    JSON.stringify(cfg),
  });
  setDirty(false);
  closeSettings();
  toast('Ayarlar kaydedildi, yenileniyor…');
  if (slider) setCardSize(cfg.card_size);
  await loadTree(true);
}
 
// ── Thumbnail işlemleri ───────────────────────────────────────────────────
 
async function buildMissingThumbs() {
  const res = await api('/api/thumb/missing', {
    method:  'POST',
    headers: { 'Content-Type': 'application/json' },
    body:    '{}',
  });
  if (!res.ok) { toast('⚠ ' + (res.error || 'Hata')); return; }
  if (res.total === 0) {
    toast('✓ Tüm thumbnaillar zaten mevcut');
    return;
  }
  toast(`${res.total} eksik video için işlem başladı…`, 4000);
  startProgressPolling();
}
 
async function buildAllThumbs() {
  const res = await api('/api/thumb/bulk', {
    method:  'POST',
    headers: { 'Content-Type': 'application/json' },
    body:    '{}',
  });
  if (!res.ok) { toast('⚠ ' + (res.error || 'Hata')); return; }
  toast(`${res.total} video için işlem başladı…`, 4000);
  startProgressPolling();
}
 
async function rebuildAllThumbs() {
  if (!await confirmDialog({
    title: 'Önizlemeler yeniden oluşturulsun mu?',
    description: 'Tüm önizlemeler silinip baştan oluşturulacak. Video sayısına göre bu işlem uzun sürebilir.',
    confirmText: 'Yeniden oluştur',
  })) return;
  const res = await api('/api/thumb/delete-and-rebuild', {
    method:  'POST',
    headers: { 'Content-Type': 'application/json' },
    body:    '{}',
  });
  if (!res.ok) { toast('⚠ ' + (res.error || 'Hata')); return; }
  toast(`${res.total} video yeniden işlenecek…`, 4000);
  startProgressPolling();
}
 
async function cleanOrphanThumbs() {
  if (!await confirmDialog({
    title: 'Yetim önizlemeler temizlensin mi?',
    description: 'Silinmiş veya taşınmış videolara ait önizleme dosyaları kaldırılacak.',
    confirmText: 'Temizle',
  })) return;
  const res = await api('/api/thumb/clean-orphans', {
    method:  'POST',
    headers: { 'Content-Type': 'application/json' },
    body:    '{}',
  });
  if (!res.ok) { toast('⚠ ' + (res.error || 'Hata')); return; }
  if (res.deleted === 0) {
    toast('✓ Yetim thumbnail bulunamadı');
  } else {
    toast(`✓ ${res.deleted} yetim dosya silindi (${res.freed_mb} MB boşaltıldı)`);
  }
}
 
async function deleteAllThumbs() {
  if (!await confirmDialog({
    title: 'Tüm önizlemeler silinsin mi?',
    description: 'İzlenen klasörlerdeki .thumbnails içindeki dosyalar silinecek. Videolarının kendisine dokunulmaz; önizlemeleri sonra yeniden oluşturabilirsin.',
    confirmText: 'Tümünü sil',
    destructive: true,
  })) return;
  const res = await api('/api/thumb/delete', {
    method:  'POST',
    headers: { 'Content-Type': 'application/json' },
    body:    '{}',
  });
  toast(`${res.deleted || 0} dosya silindi.`);
}
 
async function cleanConverted() {
  if (!await confirmDialog({
    title: 'Dönüştürülen dosyalar silinsin mi?',
    description: 'Tüm "_converted.mp4" dosyaları silinecek. Orijinal videolar korunur.',
    confirmText: 'Sil',
    destructive: true,
  })) return;
  const res = await api('/api/convert/clean', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
  });
  if (!res.ok) { toast('⚠ Hata'); return; }
  if (res.deleted === 0) toast('Silinecek dönüştürülmüş dosya bulunamadı');
  else toast(`✓ ${res.deleted} dosya silindi (${res.freed_mb} MB boşaltıldı)`);
}
 
function startProgressPolling() {
  clearInterval(progressTimer);
  const bar  = document.getElementById('thumbProgress');
  const info = document.getElementById('thumbProgressInfo');
  if (bar) bar.style.display = 'block';
 
  progressTimer = setInterval(async () => {
    const s = await api('/api/thumb/progress');
    if (info) {
      if (!info.querySelector('[data-k="done"]')) {
        info.innerHTML = '<span data-k="done"></span> / <span data-k="total"></span> tamamlandı<span data-k="cur"></span>';
      }
      flowInto(info.querySelector('[data-k="done"]'),  s.done);
      flowInto(info.querySelector('[data-k="total"]'), s.total);
      info.querySelector('[data-k="cur"]').textContent = s.current ? ' — ' + s.current : '';
    }
    const pct  = s.total ? Math.round(s.done / s.total * 100) : 0;
    const fill = document.getElementById('thumbProgressFill');
    if (fill) fill.style.width = pct + '%';
 
    if (!s.running) {
      clearInterval(progressTimer);
      toast(`✓ ${s.done} thumbnail tamamlandı${s.errors ? ', ' + s.errors + ' hata' : ''}`);
      if (bar) bar.style.display = 'none';
    }
  }, 1500);
}
