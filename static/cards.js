/* cards.js — Ortak yardımcılar: ad, süre biçimi ve video süreleri */

import { state } from './state.js';
import { api }   from './utils.js';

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
