/* tagpicker.js — Etiket seçici: mevcut etiketlerden seçilir, yazım hatasıyla kopya oluşmasın
 *
 *  tagPicker({ tags, applied, count, onPick }) → DOM öğesi
 *    Aynı yazılış (büyük/küçük harf, ı/i, aksan farkı dahil) için "yeni etiket" sunulmaz;
 *    benzer yazılış varsa önce o önerilir ("bunu mu demek istediniz?").
 */

import { esc }  from './utils.js';
import { fold } from './library.js';

// Düzenleme uzaklığı (harf ekle / sil / değiştir)
function distance(a, b) {
  let prev = [...Array(b.length + 1).keys()];
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] !== b[j - 1]));
    }
    prev = cur;
  }
  return prev[b.length];
}

function similar(name, q) {
  if (q.length < 3) return false;
  const limit = q.length > 5 ? 2 : 1;
  return [fold(name), ...fold(name).split(' ')].some(part => distance(part, q) <= limit);
}

export function tagPicker({ tags, applied, count, onPick }) {
  const box = document.createElement('div');
  box.innerHTML = `<input type="text" placeholder="+ Etiket seç veya ara…" maxlength="32"
    autocomplete="off" spellcheck="false" aria-label="Etiket ekle"/><div class="suggest" hidden></div>`;
  const input = box.querySelector('input');
  const list = box.querySelector('.suggest');
  let options = [], active = 0;

  const show = () => {
    const raw = input.value.trim().replace(/\s+/g, ' ');
    const q = fold(raw);
    options = tags
      .filter(t => !applied.has(t.id) && (fold(t.name).includes(q) || similar(t.name, q)))
      .map(t => ({
        name: t.name, color: t.color,
        note: q && !fold(t.name).includes(q) ? 'bunu mu demek istediniz?' : `${count(t.id)} dosya`,
      }));
    if (q && !tags.some(t => fold(t.name) === q)) options.push({ name: raw, note: 'yeni etiket oluştur' });
    active = Math.max(0, Math.min(active, options.length - 1));

    list.innerHTML = options.length ? '' :
      `<p>${q ? 'Bu etiket zaten ekli' : tags.length ? 'Tüm etiketler ekli' : 'Yazıp Enter’a basın'}</p>`;
    options.forEach((o, i) => {
      const row = document.createElement('div');
      row.className = i === active ? 'on' : '';
      row.innerHTML = `<span>${o.color ? `<i class="dot" style="background:${esc(o.color)}"></i>` : '＋ '}${esc(o.name)}</span><em>${o.note}</em>`;
      row.addEventListener('mousedown', e => { e.preventDefault(); onPick(o.name); });
      list.appendChild(row);
    });
    list.hidden = false;
    list.scrollIntoView({ block: 'nearest' });
  };

  input.addEventListener('focus', show);
  input.addEventListener('input', () => { active = 0; show(); });
  input.addEventListener('blur', () => { list.hidden = true; });
  input.addEventListener('keydown', e => {
    e.stopPropagation();
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      active += e.key === 'ArrowDown' ? 1 : -1;
      show();
    } else if (e.key === 'Enter' && options[active]) {
      e.preventDefault();
      onPick(options[active].name);
    } else if (e.key === 'Escape') {
      input.blur();
    }
  });
  return box;
}
