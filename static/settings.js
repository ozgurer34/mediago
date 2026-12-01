
/* settings.js — Ayarlar paneli + kart boyutu + thumbnail işlemleri */
 
import { api, esc, toast }  from './utils.js';
import { loadTree }         from './tree.js';
import { setCardSize }      from './content.js';
import { confirmDialog }    from './dialog.js';
 
let cfg = { watched_dirs: [], excluded_dirs: [], card_size: 200 };
let progressTimer = null;
 
export function initSettings() {
  document.getElementById('btnSettings')
    .addEventListener('click', openSettings);
  document.getElementById('closeSettings')
    .addEventListener('click', closeSettings);
  document.getElementById('btnSaveSettings')
    .addEventListener('click', saveSettings);
  document.getElementById('btnAddWatched')
    .addEventListener('click', () => addDir('watched'));
  document.getElementById('btnAddExcluded')
    .addEventListener('click', () => addDir('excluded'));
  document.getElementById('newWatchedDir')
    .addEventListener('keydown', e => e.key === 'Enter' && addDir('watched'));
  document.getElementById('newExcludedDir')
    .addEventListener('keydown', e => e.key === 'Enter' && addDir('excluded'));
 
  // Thumbnail işlemleri
  document.getElementById('btnMissingThumbs')
    .addEventListener('click', buildMissingThumbs);
  document.getElementById('btnBuildAllThumbs')
    .addEventListener('click', buildAllThumbs);
  document.getElementById('btnRebuildAllThumbs')
    .addEventListener('click', rebuildAllThumbs);
  document.getElementById('btnCleanOrphans')
    .addEventListener('click', cleanOrphanThumbs);
  document.getElementById('btnDeleteAllThumbs')
    .addEventListener('click', deleteAllThumbs);
 
  // Dönüşüm işlemleri
  const cleanConvBtn = document.getElementById('btnCleanConverted');
  if (cleanConvBtn) cleanConvBtn.addEventListener('click', cleanConverted);
 
  // Kart boyutu slider
  const slider  = document.getElementById('cardSizeSlider');
  const sizeVal = document.getElementById('cardSizeValue');
  if (slider) {
    slider.addEventListener('input', () => {
      sizeVal.textContent = slider.value + 'px';
      setCardSize(parseInt(slider.value));
    });
  }
 
  // Preset butonları
  document.querySelectorAll('.size-preset').forEach(btn => {
    btn.addEventListener('click', () => {
      const px = parseInt(btn.dataset.px);
      if (slider) { slider.value = px; sizeVal.textContent = px + 'px'; }
      setCardSize(px);
    });
  });
}
 
async function openSettings() {
  cfg = await api('/api/config');
  renderList('watchedList',  cfg.watched_dirs,  'watched');
  renderList('excludedList', cfg.excluded_dirs, 'excluded');
 
  const slider  = document.getElementById('cardSizeSlider');
  const sizeVal = document.getElementById('cardSizeValue');
  if (slider && cfg.card_size) {
    slider.value        = cfg.card_size;
    sizeVal.textContent = cfg.card_size + 'px';
  }
 
  document.getElementById('settingsOverlay').classList.remove('hidden');
}
 
function closeSettings() {
  document.getElementById('settingsOverlay').classList.add('hidden');
}
 
function renderList(ulId, arr, kind) {
  const ul = document.getElementById(ulId);
  ul.innerHTML = '';
  if (!arr.length) {
    ul.innerHTML = '<li class="empty">Henüz eklenmedi.</li>';
    return;
  }
  arr.forEach((dir, i) => {
    const li = document.createElement('li');
    li.innerHTML = `<span>${esc(dir)}</span><button title="Kaldır">✕</button>`;
    li.querySelector('button').addEventListener('click', () => {
      arr.splice(i, 1);
      renderList(ulId, arr, kind);
    });
    ul.appendChild(li);
  });
}
 
function addDir(kind) {
  const id  = kind === 'watched' ? 'newWatchedDir' : 'newExcludedDir';
  const inp = document.getElementById(id);
  const val = inp.value.trim();
  if (!val) return;
  if (kind === 'watched') cfg.watched_dirs.push(val);
  else cfg.excluded_dirs.push(val);
  renderList(
    kind === 'watched' ? 'watchedList' : 'excludedList',
    kind === 'watched' ? cfg.watched_dirs : cfg.excluded_dirs,
    kind
  );
  inp.value = '';
}
 
async function saveSettings() {
  const slider = document.getElementById('cardSizeSlider');
  if (slider) cfg.card_size = parseInt(slider.value);
 
  await api('/api/config', {
    method:  'POST',
    headers: { 'Content-Type': 'application/json' },
    body:    JSON.stringify(cfg),
  });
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
    if (info) info.textContent =
      `${s.done} / ${s.total} tamamlandı${s.current ? ' — ' + s.current : ''}`;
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
