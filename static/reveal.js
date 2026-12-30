/* reveal.js — "Dosya yöneticisinde göster" (dosya → klasörü açıp seçer; klasör → klasörü açar)
 *
 *  revealInFileManager(path)           → sunucuya sorar, sonucu toast ile bildirir
 *  revealButton(path, {dir, cls, label}) → kartlara eklenen küçük düğme (tıklama kartı tetiklemez)
 */

import { api, toast } from './utils.js';
import { icon }       from './icons.js';

export async function revealInFileManager(path) {
  try {
    const r = await api('/api/reveal', {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ path }),
    });
    if (r.ok) { toast('Dosya yöneticisinde açıldı'); return true; }
    toast('⚠ ' + (r.error || 'Dosya yöneticisi açılamadı'));
  } catch (_) {
    toast('⚠ Dosya yöneticisi açılamadı');
  }
  return false;
}

export function revealButton(path, { dir = false, cls = 'hreveal', label = '' } = {}) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = cls;
  b.title = dir ? 'Klasörü dosya yöneticisinde aç' : 'Dosya yöneticisinde göster';
  b.setAttribute('aria-label', b.title);
  b.innerHTML = icon('folder-open', { size: 15 }) + (label ? `<span>${label}</span>` : '');
  b.addEventListener('click', e => {
    e.stopPropagation();          // kart / oynatıcı / klasör tıklaması tetiklenmesin
    e.preventDefault();
    revealInFileManager(path);
  });
  return b;
}
