/* scrub.js — Kartta fareyle gezinirken sprite karelerini tarama
 *
 *  attachScrub(thumbEl, file)
 *    thumbEl : kartın görsel kutusu (position: relative; overflow: hidden)
 *    file    : { thumb_vtt, thumb_sprite, ... }  — thumb_vtt yoksa hiçbir şey yapmaz
 *
 *  Sprite ve VTT SADECE ilk hover'da (kısa bir gecikmeden sonra) yüklenir ve önbelleğe alınır.
 *  Fare X konumu → video zamanı → VTT'deki xywh karesi. Alt kenarda ince ilerleme çizgisi,
 *  süre rozeti de anlık zamanı gösterir; çıkınca eski haline döner.
 */

import { thumbToUrl } from './utils.js';

const T_LINE = /^(\d+):(\d{2}):(\d{2}(?:\.\d+)?)\s+-->\s+(\d+):(\d{2}):(\d{2}(?:\.\d+)?)/;
const XYWH   = /^(.*?)#xywh=(\d+),(\d+),(\d+),(\d+)/;
const HOVER_DELAY = 120;   // ms — fare kartın üstünden hızla geçerken yükleme yapma

const _loading = new Map();   // vtt yolu → Promise<data|null>
const _ready   = new Map();   // vtt yolu → data (yüklenmişse eşzamanlı erişim)

function fmt(s) {
  s = Math.max(0, Math.floor(s));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}`
           : `${m}:${String(x).padStart(2, '0')}`;
}

export function parseVtt(text) {
  const lines = text.split(/\r?\n/), cues = [];
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(T_LINE);
    if (!m) continue;
    const next = (lines[i + 1] || '').trim().match(XYWH);
    if (!next) continue;
    cues.push({
      start: +m[1] * 3600 + +m[2] * 60 + parseFloat(m[3]),
      end:   +m[4] * 3600 + +m[5] * 60 + parseFloat(m[6]),
      url:   next[1], x: +next[2], y: +next[3], w: +next[4], h: +next[5],
    });
  }
  return cues;
}

function load(f) {
  const key = f.thumb_vtt;
  if (_loading.has(key)) return _loading.get(key);
  const p = fetch(`/thumb-vtt?path=${encodeURIComponent(key)}`)
    .then(r => (r.ok ? r.text() : Promise.reject(new Error('vtt'))))
    .then(txt => {
      const cues = parseVtt(txt);
      if (!cues.length) return null;
      let sheetW = 0, sheetH = 0;
      for (const c of cues) { sheetW = Math.max(sheetW, c.x + c.w); sheetH = Math.max(sheetH, c.y + c.h); }
      const url = f.thumb_sprite ? thumbToUrl(f.thumb_sprite) : cues[0].url.split('#')[0];
      return new Promise(res => {                       // sprite tamamen inene kadar bekle (titreme olmasın)
        const img = new Image();
        img.onload  = () => res({ cues, dur: cues[cues.length - 1].end, sheetW, sheetH, url });
        img.onerror = () => res(null);
        img.src = url;
      });
    })
    .catch(() => null)
    .then(d => {
      if (d) _ready.set(key, d); else _loading.delete(key);   // başarısızsa sonra tekrar denenebilsin
      return d;
    });
  _loading.set(key, p);
  return p;
}

function cueAt(cues, t) {                                // ikili arama: start <= t < end
  let lo = 0, hi = cues.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (cues[mid].start <= t) lo = mid; else hi = mid - 1;
  }
  return cues[lo];
}

export function attachScrub(thumb, f) {
  if (!thumb || !f || !f.thumb_vtt) return;

  let active = false, timer = 0, data = null, lastX = 0;
  let layer = null, line = null, lineFill = null, badge = null, badgeMade = false, badgeBase = '';

  const ensureDom = () => {
    if (layer) return;
    layer = document.createElement('div');
    layer.className = 'hscrub';
    line = document.createElement('div');
    line.className = 'hline';
    lineFill = document.createElement('i');
    line.appendChild(lineFill);
    thumb.append(layer, line);
  };

  const update = x => {
    if (!data || !layer) return;
    const r = thumb.getBoundingClientRect();
    if (!r.width) return;
    const frac  = Math.min(1, Math.max(0, (x - r.left) / r.width));
    const t     = frac * data.dur;
    const cue   = cueAt(data.cues, t);
    const scale = r.width / cue.w;
    layer.style.backgroundImage    = `url("${data.url}")`;
    layer.style.backgroundSize     = `${data.sheetW * scale}px ${data.sheetH * scale}px`;
    layer.style.backgroundPosition = `${-cue.x * scale}px ${-cue.y * scale}px`;
    lineFill.style.width = `${(frac * 100).toFixed(2)}%`;
    if (badge) badge.textContent = fmt(t);
  };

  const show = () => {
    ensureDom();
    badge = thumb.querySelector('.htm');
    badgeMade = !badge;
    if (badgeMade) { badge = document.createElement('span'); badge.className = 'htm'; thumb.appendChild(badge); }
    badgeBase = badge.textContent;
    thumb.classList.add('scrub');
    update(lastX);
  };

  const hide = () => {
    thumb.classList.remove('scrub');
    if (badge) {
      if (badgeMade) badge.remove(); else badge.textContent = badgeBase;
      badge = null; badgeMade = false;
    }
  };

  thumb.addEventListener('pointerenter', e => {
    if (e.pointerType && e.pointerType !== 'mouse') return;   // dokunmatikte yok
    active = true; lastX = e.clientX;
    clearTimeout(timer);
    const ready = _ready.get(f.thumb_vtt);
    if (ready) { data = ready; show(); return; }
    timer = setTimeout(async () => {
      const d = await load(f);
      if (!active || !d) return;
      data = d; show();
    }, HOVER_DELAY);
  });

  thumb.addEventListener('pointermove', e => {
    if (!active) return;
    lastX = e.clientX;
    if (thumb.classList.contains('scrub')) update(lastX);
  });

  const leave = () => { active = false; clearTimeout(timer); hide(); };
  thumb.addEventListener('pointerleave', leave);
  thumb.addEventListener('pointercancel', leave);
}
