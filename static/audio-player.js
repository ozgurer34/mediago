/* audio-player.js — medyago alt bar audio player
   Bağımlılıklar: jsmediatags (CDN, global), /api/watch/position (backend)
*/
 
import { api, toast, fmt_size } from './utils.js';
 
// ── Sabitler ──────────────────────────────────────────────────────────────
const PREFS_KEY   = 'medyago-audio-prefs';
const SAVE_MS     = 5000;
const RESUME_MIN  = 10;
 
// ── State ─────────────────────────────────────────────────────────────────
let _audio        = null;   // HTMLAudioElement
let _list         = [];     // {path, name, size, ...}
let _index        = 0;
let _loop         = 'all';  // 'all' | 'single' | 'off'
let _shuffle      = false;
let _shuffleOrder = [];
let _saveTimer    = null;
let _seeking      = false;
 
// Web Audio API
let _audioCtx     = null;
let _analyser     = null;
let _source       = null;
let _rafId        = null;
let _specConnected = false;
 
// ── DOM Referansları ──────────────────────────────────────────────────────
let $bar, $cover, $title, $artist,
    $play, $prev, $next, $loop, $shuffle,
    $fill, $thumb, $current, $duration, $track,
    $vol, $spectrum, $playlist, $playlistToggle, $close;
 
// ── Başlatma ──────────────────────────────────────────────────────────────
export function initAudioPlayer() {
  $bar            = document.getElementById('audioBar');
  $cover          = document.getElementById('abCover');
  $title          = document.getElementById('abTitle');
  $artist         = document.getElementById('abArtist');
  $play           = document.getElementById('abPlay');
  $prev           = document.getElementById('abPrev');
  $next           = document.getElementById('abNext');
  $loop           = document.getElementById('abLoop');
  $shuffle        = document.getElementById('abShuffle');
  $fill           = document.getElementById('abProgressFill');
  $thumb          = document.getElementById('abProgressThumb');
  $current        = document.getElementById('abCurrent');
  $duration       = document.getElementById('abDuration');
  $track          = document.getElementById('abProgressTrack');
  $vol            = document.getElementById('abVol');
  $spectrum       = document.getElementById('abSpectrum');
  $playlist       = document.getElementById('abPlaylist');
  $playlistToggle = document.getElementById('abPlaylistToggle');
  $close          = document.getElementById('abClose');
 
  if (!$bar) return;
 
  const prefs = _loadPrefs();
  _loop    = prefs.loop    || 'all';
  _shuffle = prefs.shuffle || false;
  if (prefs.volume !== undefined) $vol.value = prefs.volume;
 
  _updateLoopBtn();
  _updateShuffleBtn();
 
  // Kontrol olayları
  $play.addEventListener('click', _togglePlay);
  $prev.addEventListener('click', _prevTrack);
  $next.addEventListener('click', _nextTrack);
  $loop.addEventListener('click', _cycleLoop);
  $shuffle.addEventListener('click', _toggleShuffle);
  $close.addEventListener('click', closeAudioPlayer);
  $playlistToggle.addEventListener('click', _togglePlaylist);
  $vol.addEventListener('input', () => {
    if (_audio) _audio.volume = +$vol.value;
    _savePrefs({ volume: +$vol.value });
  });
 
  // Progress scrub
  $track.addEventListener('mousedown', _startScrub);
  $track.addEventListener('click',     _scrubClick);

document.getElementById('audioBar').querySelector('.audio-bar-inner')
  .addEventListener('wheel', (e) => {
  e.preventDefault();
  const delta = e.deltaY > 0 ? -0.05 : 0.05;
  $vol.value = Math.max(0, Math.min(1, +$vol.value + delta));
  if (_audio) _audio.volume = +$vol.value;
  _savePrefs({ volume: +$vol.value });
}, { passive: false });


}
 
// ── Public API ────────────────────────────────────────────────────────────
export function openAudioPlayer(list, index) {
  _list  = list;
  _index = index;
 
  _buildShuffleOrder();
  _showBar();
  _loadTrack(index, true);
}
 
export function closeAudioPlayer() {
  _saveNow();
  _stopSpectrum();
  if (_audio) {
    _audio.pause();
    _audio.src = '';
    _audio = null;
  }
  _specConnected = false;
  _hideBar();
  _list  = [];
  _index = 0;
}
 
export function audioKeyHandler(e) {
  if (!$bar || $bar.classList.contains('hidden')) return;
  if (['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
  switch (e.key.toLowerCase()) {
    case ' ':          e.preventDefault(); _togglePlay(); break;
    case 'arrowleft':  e.preventDefault(); if (_audio) _audio.currentTime = Math.max(0, _audio.currentTime - 10); break;
    case 'arrowright': e.preventDefault(); if (_audio) _audio.currentTime = Math.min(_audio.duration || 0, _audio.currentTime + 10); break;
    case 'arrowup':    e.preventDefault(); $vol.value = Math.min(1, +$vol.value + 0.05); if (_audio) _audio.volume = +$vol.value; break;
    case 'arrowdown':  e.preventDefault(); $vol.value = Math.max(0, +$vol.value - 0.05); if (_audio) _audio.volume = +$vol.value; break;
    case 'q':          _prevTrack(); break;
    case 'e':          _nextTrack(); break;
  }
}
 
// ── Parça yükleme ─────────────────────────────────────────────────────────
async function _loadTrack(index, autoplay = false) {
  _index = index;
  const f = _list[index];
  if (!f) return;
 
  _clearSaveTimer();
 
  // Eski audio'yu temizle ama Web Audio bağlantısını koru
  if (_audio) {
    _audio.pause();
    _audio.removeEventListener('timeupdate',  _onTimeUpdate);
    _audio.removeEventListener('ended',       _onEnded);
    _audio.removeEventListener('loadedmetadata', _onMeta);
  }
 
  _audio = new Audio(`/media?path=${encodeURIComponent(f.path)}`);
  _audio.volume = +$vol.value;
  _audio.preload = 'auto';
 
  _audio.addEventListener('timeupdate',     _onTimeUpdate);
  _audio.addEventListener('ended',          _onEnded);
  _audio.addEventListener('loadedmetadata', _onMeta);
  _audio.addEventListener('play',  () => { $play.textContent = '⏸'; $bar.classList.add('playing'); });
  _audio.addEventListener('pause', () => { $play.textContent = '▶'; $bar.classList.remove('playing'); });
 
  // Web Audio API — bağla (ilk açılışta context oluştur)
  _connectWebAudio();
 
  // UI: önce dosya adı göster, ID3 gelince güncelle
  $title.textContent  = f.name.replace(/\.[^.]+$/, '');
  $artist.textContent = '—';
  $cover.innerHTML    = '<span class="ab-cover-icon">♪</span>';
  $fill.style.width   = '0%';
  $thumb.style.left   = '0%';
  $current.textContent = '0:00';
  $duration.textContent = '0:00';
 
  // ID3 tag oku
  _readID3(f.path, f.name);
 
  // Playlist güncelle
  _renderPlaylist();
 
  // Her Parça En baştan başlasın
    if (autoplay) {
    _audio.play().catch(() => {});
    }
}
 
// ── Web Audio API + Spektrum ──────────────────────────────────────────────
function _connectWebAudio() {
  if (!_audio) return;
 
  try {
    if (!_audioCtx) {
      _audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      _analyser = _audioCtx.createAnalyser();
      _analyser.fftSize = 64;
      _analyser.smoothingTimeConstant = 0.78;
      _analyser.connect(_audioCtx.destination);
    }
 
    // Her yeni track için yeni source node
    if (_source) {
      try { _source.disconnect(); } catch(_) {}
    }
    _source = _audioCtx.createMediaElementSource(_audio);
    _source.connect(_analyser);
    _specConnected = true;
 
    if (_audioCtx.state === 'suspended') {
      _audio.addEventListener('play', () => _audioCtx.resume(), { once: true });
    }
  } catch (err) {
    // Web Audio desteklenmiyorsa spektrum olmadan devam et
    _specConnected = false;
  }
 
  _startSpectrum();
}
 
function _startSpectrum() {
  _stopSpectrum();
  if (!$spectrum) return;
 
  const canvas = $spectrum;
  const ctx    = canvas.getContext('2d');
  const W = canvas.width;
  const H = canvas.height;
  const barCount = 24;
  const barW     = Math.floor(W / barCount) - 1;
 
  function draw() {
    _rafId = requestAnimationFrame(draw);
    ctx.clearRect(0, 0, W, H);
 
    if (_specConnected && _analyser && _audio && !_audio.paused) {
      const data = new Uint8Array(_analyser.frequencyBinCount);
      _analyser.getByteFrequencyData(data);
 
      for (let i = 0; i < barCount; i++) {
        const val = data[Math.floor(i * data.length / barCount)] / 255;
        const h   = Math.max(2, val * H);
        const x   = i * (barW + 1);
 
        // Sarı-turuncu gradient: yüksek = parlak
        const alpha = 0.5 + val * 0.5;
        ctx.fillStyle = `rgba(250, 250, 250, ${alpha})`;
        ctx.fillRect(x, H - h, barW, h);
 
        // Üst parlama
        if (h > 4) {
          ctx.fillStyle = `rgba(212, 212, 216, ${alpha * 0.6})`;
          ctx.fillRect(x, H - h, barW, 2);
        }
      }
    } else {
      // Çalmıyorken: küçük titreyen çizgiler
      for (let i = 0; i < barCount; i++) {
        const h = 2 + Math.random() * 1.5;
        ctx.fillStyle = 'rgba(250, 250, 250, 0.14)';
        ctx.fillRect(i * (barW + 1), H - h, barW, h);
      }
    }
  }
  draw();
}
 
function _stopSpectrum() {
  if (_rafId) { cancelAnimationFrame(_rafId); _rafId = null; }
}
 
// ── ID3 Tag okuma ─────────────────────────────────────────────────────────
function _readID3(filePath, fileName) {
  if (typeof window.jsmediatags === 'undefined') return;
 
  window.jsmediatags.read(`/media?path=${encodeURIComponent(filePath)}`, {
    onSuccess(tag) {
      const t = tag.tags;
 
      const title  = t.title  || fileName.replace(/\.[^.]+$/, '');
      const artist = [t.artist, t.album, t.year].filter(Boolean).join(' • ') || '—';
 
      $title.textContent  = title;
      $artist.textContent = artist;
 
      // Kapak resmi
      if (t.picture) {
        const { data, format } = t.picture;
        const bytes = new Uint8Array(data);
        const blob  = new Blob([bytes], { type: format });
        const url   = URL.createObjectURL(blob);
        const img   = document.createElement('img');
        img.src = url;
        img.onload = () => URL.revokeObjectURL(url);
        $cover.innerHTML = '';
        $cover.appendChild(img);
      }
 
      // Playlist'i güncelle (tag bilgisiyle)
      _updatePlaylistItem(_index, title, artist);
    },
    onError() {
      // Tag okunamazsa dosya adı kalır, sorun değil
    }
  });
}
 
// ── Audio Olayları ────────────────────────────────────────────────────────
function _onTimeUpdate() {
  if (_seeking || !_audio) return;
  const pos = _audio.currentTime;
  const dur = _audio.duration || 0;
  const pct = dur > 0 ? (pos / dur) * 100 : 0;
 
  $fill.style.width   = pct + '%';
  $thumb.style.left   = pct + '%';
  $current.textContent = _fmt(pos);
 
  _scheduleSave(_list[_index]?.path);
}
 
function _onMeta() {
  if (!_audio) return;
  $duration.textContent = _fmt(_audio.duration || 0);
}
 
function _onEnded() {
  _clearSaveTimer();
  if (_loop === 'single') {
    _audio.currentTime = 0;
    _audio.play().catch(() => {});
    return;
  }
  const next = _getNextIndex();
  if (next === null) {
    // 'off' modunda liste bitti
    $play.textContent = '▶';
    $bar.classList.remove('playing');
    return;
  }
  _loadTrack(next, true);
}
 
// ── Navigasyon ────────────────────────────────────────────────────────────
function _prevTrack() {
  if (!_audio) return;
  // 3 saniyeden sonraysa başa dön, değilse önceki parça
  if (_audio.currentTime > 3) {
    _audio.currentTime = 0;
    return;
  }
  const prev = _getPrevIndex();
  if (prev !== null) _loadTrack(prev, true);
}
 
function _nextTrack() {
  const next = _getNextIndex();
  if (next !== null) _loadTrack(next, true);
}
 
function _getNextIndex() {
  if (_list.length <= 1) return _loop === 'off' ? null : 0;

  const order = _shuffle ? _shuffleOrder : [...Array(_list.length).keys()];
  const cur   = order.indexOf(_index);

  for (let step = 1; step <= order.length; step++) {
    const ni = (cur + step) % order.length;
    if (ni === 0 && step !== order.length && _loop === 'off') return null;
    if (!_list[order[ni]]._skip) return order[ni];
  }
  return null; // hepsi skip'li
}

function _getPrevIndex() {
  const order = _shuffle ? _shuffleOrder : [...Array(_list.length).keys()];
  const cur   = order.indexOf(_index);

  for (let step = 1; step <= order.length; step++) {
    const pi = (cur - step + order.length) % order.length;
    if (!_list[order[pi]]._skip) return order[pi];
  }
  return _index;
}
 
// ── Kontroller ────────────────────────────────────────────────────────────
function _togglePlay() {
  if (!_audio) return;
  if (_audioCtx?.state === 'suspended') _audioCtx.resume();
  _audio.paused ? _audio.play().catch(() => {}) : _audio.pause();
}
 
function _cycleLoop() {
  const modes = ['all', 'single', 'off'];
  _loop = modes[(modes.indexOf(_loop) + 1) % modes.length];
  _updateLoopBtn();
  _savePrefs({ loop: _loop });
}
 
function _toggleShuffle() {
  _shuffle = !_shuffle;
  _buildShuffleOrder();
  _updateShuffleBtn();
  _savePrefs({ shuffle: _shuffle });
}
 
function _updateLoopBtn() {
  const icons = { all: '↻', single: '🔂', off: '↛' };
  const tips  = { all: 'Tümünü tekrar et', single: 'Bu parçayı tekrar et', off: 'Tekrar kapalı' };
  $loop.textContent       = icons[_loop] || '↻';
  $loop.title             = tips[_loop]  || '';
  $loop.dataset.loop      = _loop;
  $loop.classList.toggle('active', _loop !== 'off');
}
 
function _updateShuffleBtn() {
  $shuffle.classList.toggle('active', _shuffle);
  $shuffle.title = _shuffle ? 'Karıştır: açık' : 'Karıştır: kapalı';
}
 
function _buildShuffleOrder() {
  _shuffleOrder = [...Array(_list.length).keys()];
  for (let i = _shuffleOrder.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [_shuffleOrder[i], _shuffleOrder[j]] = [_shuffleOrder[j], _shuffleOrder[i]];
  }
}
 
// ── Progress Scrub ────────────────────────────────────────────────────────
function _scrubClick(e) {
  if (!_audio || !_audio.duration) return;
  const rect = $track.getBoundingClientRect();
  const pct  = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
  _audio.currentTime = pct * _audio.duration;
}
 
function _startScrub(e) {
  _seeking = true;
  const move = (ev) => {
    const rect = $track.getBoundingClientRect();
    const pct  = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
    $fill.style.width  = pct * 100 + '%';
    $thumb.style.left  = pct * 100 + '%';
    if (_audio?.duration) $current.textContent = _fmt(pct * _audio.duration);
  };
  const up = (ev) => {
    _seeking = false;
    if (_audio?.duration) {
      const rect = $track.getBoundingClientRect();
      const pct  = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
      _audio.currentTime = pct * _audio.duration;
    }
    document.removeEventListener('mousemove', move);
    document.removeEventListener('mouseup',   up);
  };
  document.addEventListener('mousemove', move);
  document.addEventListener('mouseup',   up);
}
 
// ── Playlist UI ───────────────────────────────────────────────────────────
function _togglePlaylist() {
  const isOpen = $playlist.classList.toggle('open');
  $playlistToggle.classList.toggle('active', isOpen);

  // Playlist dışına tıklayınca kapat
  if (isOpen) {
    setTimeout(() => {
      document.addEventListener('click', _outsidePlaylist, { once: true });
    }, 0);
  }
}

function _outsidePlaylist(e) {
  if ($playlist.contains(e.target) || $playlistToggle.contains(e.target)) {
    setTimeout(() => {
      document.addEventListener('click', _outsidePlaylist, { once: true });
    }, 0);
    return;
  }
  // Bar inner üzerindeki tıklamalar (play, prev, next vs.) playlist'i kapatmasın
  if (document.getElementById('audioBar')
        .querySelector('.audio-bar-inner').contains(e.target)) {
    setTimeout(() => {
      document.addEventListener('click', _outsidePlaylist, { once: true });
    }, 0);
    return;
  }
  $playlist.classList.remove('open');
  $playlistToggle.classList.remove('active');
}
 
function _renderPlaylist() {
  const wasOpen = $playlist.classList.contains('open');   
  $playlist.innerHTML = `
    <div class="ab-pl-header">
      <span class="ab-pl-header-title">Playlist — ${_list.length} parça</span>
    </div>`;

  _list.forEach((f, i) => {
    const isSkipped = f._skip || false;
    const item = document.createElement('div');
    item.className = 'ab-pl-item'
      + (i === _index   ? ' active'  : '')
      + (isSkipped      ? ' skipped' : '');
    item.dataset.index = i;
    item.draggable = true;

    item.innerHTML = `
      <span class="ab-pl-drag" title="Sürükle">⠿</span>
      <span class="ab-pl-num">${i + 1}</span>
      <div class="ab-pl-info">
        <div class="ab-pl-name">${f.name.replace(/\.[^.]+$/, '')}</div>
        <div class="ab-pl-sub">${fmt_size(f.size)}</div>
      </div>
      <button class="ab-pl-skip" title="${isSkipped ? 'Atlamayı kaldır' : 'Bu parçayı atla'}">
        ${isSkipped ? '✕' : '⊘'}
      </button>
      <span class="ab-pl-dur" id="ab-pl-dur-${i}"></span>`;

    // Çalmak için tıkla (skip butonu hariç)
    item.addEventListener('click', (e) => {
      if (e.target.closest('.ab-pl-skip') || e.target.closest('.ab-pl-drag')) return;
      _loadTrack(i, true);
    });

    // Skip toggle
    item.querySelector('.ab-pl-skip').addEventListener('click', (e) => {
      e.stopPropagation();
      _list[i]._skip = !_list[i]._skip;
      _renderPlaylist();
    });

    // Sürükle-bırak
    item.addEventListener('dragstart', (e) => {
      e.dataTransfer.setData('text/plain', i);
      item.classList.add('dragging');
    });
    item.addEventListener('dragend',  () => item.classList.remove('dragging'));
    item.addEventListener('dragover', (e) => { e.preventDefault(); item.classList.add('drag-over'); });
    item.addEventListener('dragleave',() => item.classList.remove('drag-over'));
    item.addEventListener('drop',     (e) => {
      e.preventDefault();
      item.classList.remove('drag-over');
      const fromIdx = +e.dataTransfer.getData('text/plain');
      const toIdx   = i;
      if (fromIdx === toIdx) return;

      // Listeyi yeniden sırala
      const moved = _list.splice(fromIdx, 1)[0];
      _list.splice(toIdx, 0, moved);

      // _index'i takip et
      if (fromIdx === _index) _index = toIdx;
      else if (fromIdx < _index && toIdx >= _index) _index--;
      else if (fromIdx > _index && toIdx <= _index) _index++;

      _buildShuffleOrder();
      _renderPlaylist();
    });

    $playlist.appendChild(item);
    if (wasOpen) $playlist.classList.add('open');
  });

  // Aktif parçaya scroll
  setTimeout(() => {
    const active = $playlist.querySelector('.ab-pl-item.active');
    if (active) active.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, 50);
}
 
function _updatePlaylistItem(index, title, artist) {
  const item = $playlist.querySelector(`[data-index="${index}"] .ab-pl-name`);
  if (item) item.textContent = title;
}
 
// ── Bar göster/gizle ──────────────────────────────────────────────────────
function _showBar() {
  $bar.classList.remove('hidden');
  document.body.classList.add('audio-bar-visible');
}
 
function _hideBar() {
  $bar.classList.add('hidden');
  document.body.classList.remove('audio-bar-visible');
  $playlist.classList.remove('open');
}
 
// ── Resume ────────────────────────────────────────────────────────────────
async function _tryResume(filePath) {
  try {
    const res = await api(`/api/watch/position?path=${encodeURIComponent(filePath)}`);
    if (!res.ok || res.position < RESUME_MIN) {
      _audio.play().catch(() => {});
      return false;
    }
    _audio.currentTime = res.position;
    _audio.play().catch(() => {});
    toast(`⏩ Kaldığın yerden devam: ${_fmt(res.position)}`);
    return true;
  } catch (_) {
    _audio.play().catch(() => {});
    return false;
  }
}
 
// ── Konum kaydetme ────────────────────────────────────────────────────────
function _scheduleSave(filePath) {
  if (_saveTimer) return;
  _saveTimer = setTimeout(() => {
    _saveTimer = null;
    if (!_audio || !filePath) return;
    const pos = _audio.currentTime || 0;
    const dur = _audio.duration    || 0;
    if (pos < 1) return;
    api('/api/watch/position', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ file_path: filePath, position: pos, duration: dur }),
    }).catch(() => {});
  }, SAVE_MS);
}
 
function _saveNow() {
  _clearSaveTimer();
  const f = _list[_index];
  if (!f || !_audio) return;
  const pos = _audio.currentTime || 0;
  const dur = _audio.duration    || 0;
  if (pos < 1) return;
  api('/api/watch/position', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ file_path: f.path, position: pos, duration: dur }),
  }).catch(() => {});
}
 
function _clearSaveTimer() {
  if (_saveTimer) { clearTimeout(_saveTimer); _saveTimer = null; }
}
 
// ── Tercihler ─────────────────────────────────────────────────────────────
function _loadPrefs() {
  try { return JSON.parse(localStorage.getItem(PREFS_KEY) || '{}'); } catch { return {}; }
}
function _savePrefs(patch) {
  localStorage.setItem(PREFS_KEY, JSON.stringify({ ..._loadPrefs(), ...patch }));
}
 
// ── Yardımcı ──────────────────────────────────────────────────────────────
function _fmt(sec) {
  const s = Math.floor(sec || 0);
  const m = Math.floor(s / 60);
  const h = Math.floor(m / 60);
  return h > 0
    ? `${h}:${String(m % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
    : `${m}:${String(s % 60).padStart(2, '0')}`;
}
