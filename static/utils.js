/* utils.js — Ortak yardımcı fonksiyonlar */
 
export function fmt_size(bytes) {
  if (bytes < 1024)       return bytes + ' B';
  if (bytes < 1048576)    return (bytes / 1024).toFixed(1) + ' KB';
  if (bytes < 1073741824) return (bytes / 1048576).toFixed(1) + ' MB';
  return (bytes / 1073741824).toFixed(1) + ' GB';
}
 
export function fmt_date(ts) {
  return new Date(ts * 1000).toLocaleDateString('tr-TR');
}
 
export function ext_label(f) {
  return (f.ext || f.type).replace('.', '').toUpperCase();
}
 
export function esc(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;');
}
 
export function hashId(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++)
    h = (Math.imul(31, h) + str.charCodeAt(i)) | 0;
  return Math.abs(h).toString(36);
}
 
export function thumbToUrl(path) {
  if (!path) return '';
  // Çift bölü (//) hatasını önlemek ve mutlak yolu backend'den istemek için:
  return `/thumb-file?path=${encodeURIComponent(path)}`;
}
 
export function count_files(node) {
  let n = node.files ? node.files.length : 0;
  (node.children || []).forEach(c => (n += count_files(c)));
  return n;
}
 
export function toast(msg, dur = 2500) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  setTimeout(() => el.classList.remove('show'), dur);
}
 
export async function api(url, opts = {}) {
  const r = await fetch(url, opts);
  return r.json();
}
