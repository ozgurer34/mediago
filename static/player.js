/* player.js — Video.js + YouTube-style Skin + Kısayollar + Marker + Resume */
 
import { state } from './state.js';
import { esc, thumbToUrl, fmt_size, api, toast } from './utils.js';
import { promptDialog } from './dialog.js';
import { icon }                    from './icons.js';
import { revealInFileManager }     from './reveal.js';
 
const SAVE_MS          = 5000;
const RESUME_MIN       = 10;
const RESUME_THRESHOLD = 0.05;
const PREFS_KEY        = 'mediago-player-prefs';
 
let _player     = null;
let _markers    = [];
let _resumePill = null;
 
// ── Kalıcı Ayarlar ───────────────────────────────────────────────
function _loadPrefs() {
  try { return JSON.parse(localStorage.getItem(PREFS_KEY) || '{}'); } catch { return {}; }
}
function _savePrefs(patch) {
  localStorage.setItem(PREFS_KEY, JSON.stringify({ ..._loadPrefs(), ...patch }));
}
 
// ── Public API ───────────────────────────────────────────────────
export function openPlayer(list, index) {
  state.player.list   = list;
  state.player.index  = index;
  state.player.isOpen = true;
  document.getElementById('playerOverlay').classList.remove('hidden');
  _render(false);
}
 
export function closePlayer() {
  _saveNow();
  _clearSaveTimer();
  if (_player) {
    _savePrefs({ volume: _player.volume(), muted: _player.muted() });
    _player.dispose();
    _player = null;
  }
  state.player.isOpen = false;
  document.getElementById('playerOverlay').classList.add('hidden');
  document.getElementById('playerBody').innerHTML = '';
  state.player.list  = [];
  state.player.index = 0;
  _markers = [];
  document.removeEventListener('click', _outsideClickHandler);
  document.dispatchEvent(new CustomEvent('player:closed'));
}
 
export function initPlayerNav() {
  document.getElementById('playerBackdrop')
    ?.addEventListener('click', closePlayer);
}
 
export function playerKeyHandler(e) {
  if (!state.player.isOpen) return;
  if (['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
 
  const f = state.player.list[state.player.index];
 
  switch (e.key.toLowerCase()) {
    case 'escape':  closePlayer(); break;
    case ' ':
    case 'k':       e.preventDefault(); _player?.paused() ? _player.play() : _player.pause(); break;
    case 'm':       if (_player) _player.muted(!_player.muted()); break;
    case 'w':       e.preventDefault(); _askForMarker(f?.path); break;   // preventDefault: 'w' harfi diyalog kutusuna yazılmasın
    case 'q':       _jumpMarker(-1); break;
    case 'e':       _jumpMarker(+1); break;
    case 'p':       _togglePanel(); break;
    case 'b':       _toggleSubtitle(); break;
    case 's':       _player?.getChild('controlBar')?.getChild('SubsCapsButton')?.handleClick(); break;
    case 'arrowleft':  e.preventDefault(); _skip(-10); break;
    case 'arrowright': e.preventDefault(); _skip(+10); break;
    case 'arrowup':    e.preventDefault(); if (_player) _player.volume(Math.min(1, _player.volume() + 0.1)); break;
    case 'arrowdown':  e.preventDefault(); if (_player) _player.volume(Math.max(0, _player.volume() - 0.1)); break;
  }
}
 
// ── Render ───────────────────────────────────────────────────────
async function _render(autoplay = false) {
  const f = state.player.list[state.player.index];
  if (!f) return;
 
  _clearSaveTimer();
  _markers = [];
 
  const body = document.getElementById('playerBody');
  body.innerHTML = '';
 
  const wrapper = document.createElement('div');
  wrapper.className = 'vjs-wrapper';
  body.appendChild(wrapper);
 
  const mediaArea = document.createElement('div');
  mediaArea.className = 'vjs-media-area';
  wrapper.appendChild(mediaArea);
 
  const videoEl = document.createElement('video');
  videoEl.id        = 'vjsPlayer';
  videoEl.className = 'video-js';
  videoEl.setAttribute('playsinline', '');
  mediaArea.appendChild(videoEl);
 
  const sidePanel = document.createElement('div');
  sidePanel.className = 'side-panel closed';
  sidePanel.id        = 'sidePanel';
  wrapper.appendChild(sidePanel);
 
  // Sağ tık — kısayol menüsü
  mediaArea.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    _showContextMenu(e.clientX, e.clientY);
  });
 
  _initVideoJS(f, videoEl, sidePanel, autoplay);
  await _loadMarkers(f.path);
}
 
// ── Video.js Başlatma ────────────────────────────────────────────
function _initVideoJS(f, videoEl, sidePanel, autoplay) {
  const vjs     = window.videojs;
  const isAudio = f.type === 'audio';
  const prefs   = _loadPrefs();
 
  const tracks = (f.subtitles || []).map((sub, i) => ({
    src:     `/subtitle?path=${encodeURIComponent(sub.path)}`,
    kind:    'subtitles',
    label:   sub.lang || sub.name,
    srclang: sub.lang || 'tr',
    default: i === 0,
  }));
 
  _player = vjs(videoEl, {
    controls:      true,
    fluid:         false,
    fill:          true,
    autoplay,
    preload:       'auto',
    playbackRates: [0.5, 0.75, 1, 1.25, 1.5, 2],
    sources:       [{ src: `/media?path=${encodeURIComponent(f.path)}`, type: isAudio ? 'audio/mpeg' : 'video/mp4' }],
    tracks,
    controlBar: {
      children: [
        'playToggle',
        'volumePanel',
        'currentTimeDisplay',
        'timeDivider',
        'durationDisplay',
        'customControlSpacer',
        'progressControl',
        'customControlSpacer',
      ],
    },
  });
 
  if (f.thumb_jpg && !isAudio) _player.poster(thumbToUrl(f.thumb_jpg));

  // Başlık çubuğu: dosya adı + klasörü (kontroller gizlenince birlikte kaybolur)
  const tb = document.createElement('div');
  tb.className = 'mg-title-bar';
  tb.innerHTML = `<b>${esc(f.name.replace(/\.[^.]+$/, ''))}</b><span>${esc(f.path.split('/').slice(-2, -1)[0] || '')}</span>`;
  _player.el().appendChild(tb);
  _addBigToggle(_player);
  if (prefs.volume !== undefined) _player.volume(prefs.volume);
  if (prefs.muted  !== undefined) _player.muted(prefs.muted);
 
  // VTT track'leri
  if (f.thumb_vtt) {
    const vttUrl = `/media?path=${encodeURIComponent(f.thumb_vtt)}`;
    _player.addRemoteTextTrack({ src: vttUrl, kind: 'chapters', label: 'Bölümler', default: true }, false);
  }
 
  _buildControlBar(f, sidePanel);
  _buildSidePanel(sidePanel, f.path);
  _applySubtitlePrefs();
 
  _player.ready(() => {
    if (f.thumb_vtt) _initThumbnailPreview(f.thumb_vtt);
    _handleResume(f.path, _player.el());

    // ── Altyazı modalı: Done butonu ve dışarı tıklama ile kapat ──
    const checkModal = setInterval(() => {
      const modal = _player.el().querySelector('.vjs-text-track-settings');
      if (!modal) return;
      clearInterval(checkModal);

      // Done butonuna tıklayınca kapat
      const doneBtn = modal.querySelector('.vjs-done-button');
      doneBtn?.addEventListener('click', () => {
        modal.classList.add('vjs-hidden');
      });

      // Modal dışına tıklayınca kapat
      _player.el().addEventListener('click', (e) => {
        if (modal.classList.contains('vjs-hidden')) return;
        if (e.target.closest('.vjs-subs-settings-btn')) return; 
        if (!modal.contains(e.target)) {
          modal.classList.add('vjs-hidden');
        }
      });
    }, 300);
  });
 
  _player.on('timeupdate',     () => _scheduleSave(f.path));
  _player.on('volumechange',   () => _savePrefs({ volume: _player.volume(), muted: _player.muted() }));
  _player.on('texttrackchange',() => _persistSubtitlePrefs());
  _player.on('loadedmetadata', () => _renderChapterMarkers());
 
  // Tam ekran: paneli player içine/dışına taşı
  _player.on('fullscreenchange', () => {
    const panel = document.getElementById('sidePanel');
    if (!panel) return;
    if (_player.isFullscreen()) {
      _player.el().appendChild(panel);
    } else {
      document.querySelector('.vjs-wrapper')?.appendChild(panel);
    }
  });
}
 
// Ortadaki büyük oynat/durdur düğmesi: durunca hep, oynarken fare üstündeyken görünür
function _addBigToggle(player) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'mg-big';
  b.title = 'Oynat / durdur [Boşluk]';
  const paint = () => { b.innerHTML = icon(player.paused() ? 'play' : 'pause', { size: 34 }); };
  b.addEventListener('click', e => {
    e.stopPropagation();
    b.blur();                       // boşluk tuşu düğmeyi ikinci kez tetiklemesin
    player.paused() ? player.play() : player.pause();
  });
  player.on(['play', 'pause', 'ended'], paint);
  paint();
  player.el().appendChild(b);
}
 
function _skip(sec) {
  if (!_player) return;
  _player.currentTime(Math.max(0, Math.min(_player.duration() || 0, _player.currentTime() + sec)));
}
 
// ── Kontrol Çubuğu ───────────────────────────────────────────────
function _buildControlBar(f, sidePanel) {
  const vjs = window.videojs;
  const cb  = _player.getChild('controlBar');
  const Btn = vjs.getComponent('Button');
 
  // ── Orta grup wrapper ────────────────────────────────────────
  class CenterGroup extends vjs.getComponent('Component') {
    createEl() {
      const el = super.createEl('div', { className: 'vjs-center-group' });
      return el;
    }
  }
  vjs.registerComponent('CenterGroup', CenterGroup);
  const centerGroup = cb.addChild('CenterGroup', {});
 
  // 10 sn geri (←)
  class BackBtn extends Btn {
    buildCSSClass() { return `vjs-back-btn vjs-ctrl-btn ${super.buildCSSClass()}`; }
    handleClick()   { _skip(-10); }
    createEl()      {
      const el = super.createEl('button', {}, { title: '10 sn geri [←]' });
      el.innerHTML = icon('rotate-ccw', { size: 20 });
      return el;
    }
  }
  vjs.registerComponent('BackBtn', BackBtn);
  centerGroup.addChild('BackBtn', {});
 
  // İşaret ekle (W)
  class MarkerBtn extends Btn {
    buildCSSClass() { return `vjs-marker-btn vjs-ctrl-btn ${super.buildCSSClass()}`; }
    handleClick()   { _askForMarker(state.player.list[state.player.index]?.path); }
    createEl()      {
      const el = super.createEl('button', {}, { title: 'İşaret Ekle [W]' });
      el.innerHTML = icon('map-pin', { size: 20 });
      return el;
    }
  }
  vjs.registerComponent('MarkerBtn', MarkerBtn);
  centerGroup.addChild('MarkerBtn', {});
 
  // 10 sn ileri (→)
  class ForwardBtn extends Btn {
    buildCSSClass() { return `vjs-forward-btn vjs-ctrl-btn ${super.buildCSSClass()}`; }
    handleClick()   { _skip(+10); }
    createEl()      {
      const el = super.createEl('button', {}, { title: '10 sn ileri [→]' });
      el.innerHTML = icon('rotate-cw', { size: 20 });
      return el;
    }
  }
  vjs.registerComponent('ForwardBtn', ForwardBtn);
  centerGroup.addChild('ForwardBtn', {});
 
  // ── Sağ grup wrapper ─────────────────────────────────────────
  class RightGroup extends vjs.getComponent('Component') {
    createEl() { return super.createEl('div', { className: 'vjs-right-group' }); }
  }
  vjs.registerComponent('RightGroup', RightGroup);
  const rightGroup = cb.addChild('RightGroup', {});
 
  // Oynatma hızı: tıkladıkça değişir
  class SpeedBtn extends Btn {
    buildCSSClass() { return `vjs-speed-btn vjs-ctrl-btn ${super.buildCSSClass()}`; }
    handleClick()   {
      const rates = [1, 1.25, 1.5, 2, 0.5, 0.75];
      _player.playbackRate(rates[(rates.indexOf(_player.playbackRate()) + 1) % rates.length]);
    }
    createEl()      {
      const el = super.createEl('button', {}, { title: 'Oynatma hızı' });
      el.innerHTML = '<span class="vjs-speed-label">1x</span>';
      return el;
    }
  }
  vjs.registerComponent('SpeedBtn', SpeedBtn);
  rightGroup.addChild('SpeedBtn', {});
  _player.on('ratechange', () => {
    const label = _player.el().querySelector('.vjs-speed-label');
    if (label) label.textContent = `${_player.playbackRate()}x`;
  });
 
  // Altyazı toggle (B)
  class SubtitleBtn extends Btn {
    buildCSSClass() { return `vjs-subtitle-btn vjs-ctrl-btn ${super.buildCSSClass()}`; }
    handleClick()   { _toggleSubtitle(); }
    createEl()      {
      const el = super.createEl('button', {}, { title: 'Altyazı [B]' });
      el.innerHTML = icon('captions', { size: 20 });
      return el;
    }
  }
  vjs.registerComponent('SubtitleBtn', SubtitleBtn);
  rightGroup.addChild('SubtitleBtn', {});
 
 
  // Altyazı ayarları (S)
  class SubsSettingsBtn extends Btn {
    buildCSSClass() { return `vjs-subs-settings-btn vjs-ctrl-btn ${super.buildCSSClass()}`; }
    handleClick() {
      const modal = _player.el().querySelector('.vjs-text-track-settings');
      if (!modal) return;
      if (modal.classList.contains('vjs-hidden')) {
        modal.classList.remove('vjs-hidden');
      } else {
        modal.classList.add('vjs-hidden');
      }
    }
    createEl()      {
      const el = super.createEl('button', {}, { title: 'Altyazı Ayarları [S]' });
      el.innerHTML = icon('settings', { size: 20 });
      return el;
    }
  }
  vjs.registerComponent('SubsSettingsBtn', SubsSettingsBtn);
  rightGroup.addChild('SubsSettingsBtn', {});
 
  // Dosya yöneticisinde göster
  class RevealBtn extends Btn {
    buildCSSClass() { return `vjs-reveal-btn vjs-ctrl-btn ${super.buildCSSClass()}`; }
    handleClick()   {
      const cur = state.player.list[state.player.index];
      if (cur) revealInFileManager(cur.path);
    }
    createEl()      {
      const el = super.createEl('button', {}, { title: 'Dosya yöneticisinde göster' });
      el.innerHTML = icon('folder-open', { size: 20 });
      return el;
    }
  }
  vjs.registerComponent('RevealBtn', RevealBtn);
  rightGroup.addChild('RevealBtn', {});

  // Playlist toggle (P)
  class PlaylistBtn extends Btn {
    buildCSSClass() { return `vjs-playlist-btn vjs-ctrl-btn ${super.buildCSSClass()}`; }
    handleClick()   { _togglePanel(); }
    createEl()      {
      const el = super.createEl('button', {}, { title: 'Playlist [P]' });
      el.innerHTML = icon('list-video', { size: 20 });
      return el;
    }
  }
  vjs.registerComponent('PlaylistBtn', PlaylistBtn);
  rightGroup.addChild('PlaylistBtn', {});
 
  // Tam ekran — EN SAĞDA (F11)
  class FullscreenBtn extends Btn {
    buildCSSClass() { return `vjs-fullscreen-ctrl-btn vjs-ctrl-btn ${super.buildCSSClass()}`; }
    handleClick()   {
      _player.isFullscreen() ? _player.exitFullscreen() : _player.requestFullscreen();
    }
    createEl()      {
      const el = super.createEl('button', {}, { title: 'Tam Ekran [F11]' });
      el.innerHTML = icon('maximize', { size: 20, cls: 'icon-expand' }) + icon('minimize', { size: 20, cls: 'icon-compress', style: 'display:none' });
      return el;
    }
  }
  vjs.registerComponent('FullscreenBtn', FullscreenBtn);
  rightGroup.addChild('FullscreenBtn', {});
 
  // Tam ekran ikonunu güncelle
  _player.on('fullscreenchange', () => {
    const expand   = _player.el().querySelector('.icon-expand');
    const compress = _player.el().querySelector('.icon-compress');
    if (expand && compress) {
      expand.style.display   = _player.isFullscreen() ? 'none' : '';
      compress.style.display = _player.isFullscreen() ? '' : 'none';
    }
  });
}
 
// ── Yan Panel ────────────────────────────────────────────────────
function _buildSidePanel(panel, filePath) {
  panel.innerHTML = `
    <div class="side-panel-inner">
      <div class="side-tabs">
        <div class="side-tab active" data-t="sp-pl">Liste</div>
        <div class="side-tab" data-t="sp-mk">İşaretler</div>
      </div>
      <div class="side-content active" id="sp-pl"></div>
      <div class="side-content" id="sp-mk"></div>
    </div>`;
 
  panel.querySelectorAll('.side-tab').forEach(tab => {
    tab.addEventListener('click', () => {
      panel.querySelectorAll('.side-tab, .side-content').forEach(x => x.classList.remove('active'));
      tab.classList.add('active');
      panel.querySelector('#' + tab.dataset.t).classList.add('active');
    });
  });
 
  const plistEl = panel.querySelector('#sp-pl');
  if (state.player.list.length > 1) {
    state.player.list.forEach((f, i) => {
      const item = document.createElement('div');
      item.className = 'plist-item' + (i === state.player.index ? ' active' : '');
      item.innerHTML = `
        <div class="plist-thumb">
          ${f.thumb_jpg ? `<img src="${thumbToUrl(f.thumb_jpg)}"/>` : `<span class="plist-thumb-icon">${icon('play', { size: 16 })}</span>`}
        </div>
        <div class="plist-info">
          <div class="plist-name" title="${esc(f.name)}">${esc(f.name)}</div>
          <div class="plist-meta">${fmt_size(f.size)}</div>
        </div>`;
      item.addEventListener('click', () => {
        if (i !== state.player.index) { _saveNow(); state.player.index = i; _render(true); }
      });
      plistEl.appendChild(item);
    });
  } else {
    plistEl.innerHTML = '<div class="plist-empty">Başka medya yok</div>';
  }
}
 
// ── Panel Aç/Kapat ────────────────────────────────────────────────
// Panel videonun üstüne kayar; video yerinden oynamaz.
function _togglePanel() {
  const panel = document.getElementById('sidePanel');
  if (!panel) return;
  const open = !panel.classList.toggle('closed');
  document.removeEventListener('click', _outsideClickHandler);
  // açan tıklama paneli hemen geri kapatmasın diye dinleyici sonraki turda eklenir
  if (open) setTimeout(() => document.addEventListener('click', _outsideClickHandler), 0);
}
 
function _outsideClickHandler(e) {
  const panel = document.getElementById('sidePanel');
  if (panel && (panel.contains(e.target) || e.target.closest('.vjs-playlist-btn'))) return;
  panel?.classList.add('closed');
  document.removeEventListener('click', _outsideClickHandler);
}
 
// ── Marker İşlemleri ─────────────────────────────────────────────
async function _loadMarkers(filePath) {
  try {
    const res = await api(`/api/markers?path=${encodeURIComponent(filePath)}`);
    if (res.ok) {
      _markers = res.markers || [];
      _renderSideMarkers(filePath);
      _renderChapterMarkers();
    }
  } catch (_) {}
}
 
async function _askForMarker(filePath) {
  if (!_player || !filePath) return;
  const pos = _player.currentTime() || 0;
  _player.pause();
  const label = await promptDialog({
    title: 'İşaret ekle',
    description: `Süre: ${_fmt(pos)}`,
    label: 'Bu noktaya isim verin',
    placeholder: 'ör. Sahne başlangıcı',
    confirmText: 'Ekle',
  });
  if (!label) { _player.play(); return; }
  try {
    const res = await api('/api/markers', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ file_path: filePath, position: pos, label: label.trim() }),
    });
    if (res.ok) { _markers.push(res.marker); toast('İşaret eklendi!'); _renderSideMarkers(filePath); _renderChapterMarkers(); }
  } catch (_) { toast('Eklenemedi.'); }
  _player.play();
}
 
function _jumpMarker(dir) {
  if (!_player || !_markers.length) return;
  const cur    = _player.currentTime();
  const sorted = [..._markers].sort((a, b) => a.position - b.position);
  let target;
  if (dir > 0) {
    target = sorted.find(m => m.position > cur + 0.5);
  } else {
    target = [...sorted].reverse().find(m => m.position < cur - 0.5);
  }
  if (target) _player.currentTime(target.position);
}
 
function _renderSideMarkers(filePath) {
  const tab = document.getElementById('sp-mk');
  if (!tab) return;
  tab.innerHTML = '';
  if (!_markers.length) { tab.innerHTML = '<div class="plist-empty">İşaret eklenmedi.</div>'; return; }
  [..._markers].sort((a, b) => a.position - b.position).forEach((m, i) => {
    const row = document.createElement('div');
    row.className = 'marker-panel-row';
    row.innerHTML = `
      <span class="marker-num">${i + 1}</span>
      <span class="marker-ts">${_fmt(m.position)}</span>
      <span class="marker-lbl">${esc(m.label || '—')}</span>
      <button class="marker-del-btn" title="Sil">${icon('x', { size: 13 })}</button>`;
    row.querySelector('.marker-del-btn').addEventListener('click', async e => {
      e.stopPropagation();
      await api('/api/markers/delete', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: m.id }) }).catch(() => {});
      _markers = _markers.filter(x => x.id !== m.id);
      _renderSideMarkers(filePath); _renderChapterMarkers(); toast('İşaret silindi.');
    });
    row.addEventListener('click', () => { if (_player) _player.currentTime(m.position); });
    tab.appendChild(row);
  });
}
 
function _renderChapterMarkers() {
  if (!_player) return;
  _player.el().querySelectorAll('.vjs-marker-dot').forEach(d => d.remove());
  const dur = _player.duration() || 0;
  if (!dur) { _player.one('loadedmetadata', _renderChapterMarkers); return; }
  const progressEl = _player.el().querySelector('.vjs-progress-holder');
  if (!progressEl) return;
  _markers.forEach(m => {
    const dot = document.createElement('div');
    dot.className = 'vjs-marker-dot';
    dot.style.left = `${(m.position / dur) * 100}%`;
    dot.title = m.label || '';
    dot.addEventListener('click', e => { e.stopPropagation(); _player.currentTime(m.position); });
    progressEl.appendChild(dot);
  });
}
 
// ── Altyazı ──────────────────────────────────────────────────────
function _toggleSubtitle() {
  if (!_player) return;
  const tracks = Array.from(_player.textTracks()).filter(t => t.kind === 'subtitles');
  if (!tracks.length) return;
  const active = tracks.find(t => t.mode === 'showing');
  if (active) {
    active.mode = 'hidden';
  } else {
    tracks[0].mode = 'showing';
  }
}
 
function _applySubtitlePrefs() {
  const prefs = _loadPrefs();
  if (!prefs.subtitleSettings) return;
  try { const tts = _player.textTrackSettings; if (tts) { tts.setValues(prefs.subtitleSettings); tts.updateDisplay(); } } catch (_) {}
}
 
function _persistSubtitlePrefs() {
  try { const tts = _player.textTrackSettings; if (tts) _savePrefs({ subtitleSettings: tts.getValues() }); } catch (_) {}
}
 
// ── Thumbnail Önizleme ────────────────────────────────────────────
async function _initThumbnailPreview(vttPath) {
  const vttUrl = `/media?path=${encodeURIComponent(vttPath)}`;
  let cues = [];
  try { cues = _parseVttCues(await fetch(vttUrl).then(r => r.text())); } catch (_) { return; }
  if (!cues.length) return;
 
  const preview = document.createElement('div');
  preview.className = 'vjs-thumb-preview';
  const img = document.createElement('img');
  preview.appendChild(img);
 
  const timeLabel = document.createElement('div');
  timeLabel.className = 'vjs-thumb-time';
  preview.appendChild(timeLabel);
 
  const progressCtrl = _player.el().querySelector('.vjs-progress-control');
  if (!progressCtrl) return;
  progressCtrl.appendChild(preview);
 
  const progressEl = _player.el().querySelector('.vjs-progress-holder');
  progressEl.addEventListener('mousemove', (e) => {
    const rect  = progressEl.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const time  = ratio * (_player.duration() || 0);
    const cue   = cues.find(c => time >= c.start && time < c.end) || cues[0];
    if (!cue) return;
 
    img.src = cue.url.split('#')[0];
    if (cue.xywh) {
      const [x, y, w, h] = cue.xywh;
      img.style.objectFit      = 'none';
      img.style.objectPosition = `-${x}px -${y}px`;
      img.style.width          = `${w}px`;
      img.style.height         = `${h}px`;
      preview.style.width      = `${w}px`;
    }
    timeLabel.textContent = _fmt(time);
 
    const leftPx = e.clientX - rect.left;
    const hw     = (cue.xywh?.[2] || 160) / 2;
    const maxL   = rect.width - (cue.xywh?.[2] || 160);
    preview.style.left    = `${Math.max(0, Math.min(maxL, leftPx - hw))}px`;
    preview.style.display = 'flex';
  });
  progressEl.addEventListener('mouseleave', () => { preview.style.display = 'none'; });
}
 
function _parseVttCues(text) {
  return text.split(/\n\n+/).reduce((acc, block) => {
    const lines    = block.trim().split('\n');
    const timeLine = lines.find(l => l.includes('-->'));
    if (!timeLine) return acc;
    const urlLine  = lines[lines.indexOf(timeLine) + 1];
    if (!urlLine) return acc;
    const [s, e]   = timeLine.split('-->').map(s => s.trim());
    const hashIdx  = urlLine.indexOf('#xywh=');
    acc.push({
      start: _vttTimeToSec(s), end: _vttTimeToSec(e),
      url:   hashIdx > -1 ? urlLine.slice(0, hashIdx) : urlLine.trim(),
      xywh:  hashIdx > -1 ? urlLine.slice(hashIdx + 6).split(',').map(Number) : null,
    });
    return acc;
  }, []);
}
 
function _vttTimeToSec(t) {
  const p = t.split(':').map(parseFloat);
  return p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p[0] * 60 + p[1];
}
 
// ── Sağ Tık Kısayol Menüsü ───────────────────────────────────────
function _showContextMenu(x, y) {
  document.querySelector('.vjs-context-menu')?.remove();
  const menu = document.createElement('div');
  menu.className = 'vjs-context-menu';
  menu.innerHTML = `
    <div class="ctx-title">Kısayollar</div>
    <div class="ctx-row"><span>Space / K</span><span>Oynat / Durdur</span></div>
    <div class="ctx-row"><span>← →</span><span>10sn geri / ileri</span></div>
    <div class="ctx-row"><span>↑ ↓</span><span>Ses artır / azalt</span></div>
    <div class="ctx-row"><span>M</span><span>Ses kapat</span></div>
    <div class="ctx-sep"></div>
    <div class="ctx-row"><span>W</span><span>İşaret ekle</span></div>
    <div class="ctx-row"><span>Q / E</span><span>Önceki / sonraki işaret</span></div>
    <div class="ctx-sep"></div>
    <div class="ctx-row"><span>P</span><span>Playlist</span></div>
    <div class="ctx-row"><span>B</span><span>Altyazı aç/kapat</span></div>
    <div class="ctx-row"><span>S</span><span>Altyazı ayarları</span></div>
    <div class="ctx-row"><span>F11</span><span>Tam ekran</span></div>`;
 
  menu.style.cssText = `position:fixed;left:${x}px;top:${y}px;z-index:99999`;
  document.body.appendChild(menu);
 
  // Ekran taşmasını önle
  const rect = menu.getBoundingClientRect();
  if (rect.right  > window.innerWidth)  menu.style.left = `${x - rect.width}px`;
  if (rect.bottom > window.innerHeight) menu.style.top  = `${y - rect.height}px`;
 
  const close = (e) => { if (!menu.contains(e.target)) { menu.remove(); document.removeEventListener('click', close); } };
  setTimeout(() => document.addEventListener('click', close), 0);
}
 
// ── Resume ───────────────────────────────────────────────────────
async function _handleResume(filePath, containerEl) {
  try {
    const res = await api(`/api/watch/position?path=${encodeURIComponent(filePath)}`);
    if (!res.ok || res.position < RESUME_MIN) return;
    const dur = _player.duration() || res.duration || 0;
    if (dur > 0 && res.position / dur < RESUME_THRESHOLD) return;
    _resumePill?.remove();
    const pill = document.createElement('div');
    pill.className = 'resume-pill';
    pill.innerHTML = `<span class="resume-text">Kaldığın yer: <strong>${_fmt(res.position)}</strong></span>
      <button class="resume-go">${icon('play', { size: 11, fill: true })} Devam</button><button class="resume-x">${icon('x', { size: 14 })}</button>`;
    pill.querySelector('.resume-go').addEventListener('click', () => { _player.currentTime(res.position); _player.play(); pill.remove(); });
    pill.querySelector('.resume-x').addEventListener('click',  () => pill.remove());
    containerEl.appendChild(pill);
    _resumePill = pill;
    setTimeout(() => pill?.remove(), 10000);
  } catch (_) {}
}
 
// ── Kaydetme ─────────────────────────────────────────────────────
function _scheduleSave(filePath) {
  if (state.player.saveTimer) return;
  state.player.saveTimer = setTimeout(() => {
    state.player.saveTimer = null;
    const pos = _player?.currentTime() || 0, dur = _player?.duration() || 0;
    if (pos < 1) return;
    api('/api/watch/position', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ file_path: filePath, position: pos, duration: dur }) }).catch(() => {});
  }, SAVE_MS);
}
 
function _saveNow() {
  _clearSaveTimer();
  const f = state.player.list[state.player.index];
  if (!f || !_player) return;
  const pos = _player.currentTime() || 0, dur = _player.duration() || 0;
  if (pos < 1) return;
  api('/api/watch/position', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ file_path: f.path, position: pos, duration: dur }) }).catch(() => {});
}
 
function _clearSaveTimer() {
  if (state.player.saveTimer) { clearTimeout(state.player.saveTimer); state.player.saveTimer = null; }
}
 
// ── Yardımcı ─────────────────────────────────────────────────────
function _fmt(sec) {
  const s = Math.floor(sec || 0), m = Math.floor(s / 60), h = Math.floor(m / 60);
  return h > 0
    ? `${h}:${String(m % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
    : `${m}:${String(s % 60).padStart(2, '0')}`;
}
export { openAudioPlayer } from './audio-player.js';
