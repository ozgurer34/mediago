/* tree.js — Klasör ağacını yükleme ve yardımcılar */

import { state }      from './state.js';
import { api, toast } from './utils.js';

export async function loadTree(force = false) {
  let data;
  try {
    data = await api(`/api/tree${force ? '?force=1' : ''}`);
  } catch (_) {
    data = { tree: [], unavailable: [] };
    toast('⚠ Sunucuya ulaşılamadı');
  }
  state.tree        = data.tree || [];
  state.unavailable = data.unavailable || [];
  state.loaded      = true;
  if (force) toast('Klasörler yenilendi ✓');
  // Ana sayfa (home.js) bunu dinler; böylece Ayarlar'dan "Kaydet & Yenile" de ana sayfayı tazeler.
  document.dispatchEvent(new CustomEvent('tree:loaded'));
}

export function buildStackFor(target, nodes, stack = []) {
  for (const n of nodes) {
    const s = [...stack, n];
    if (n.path === target.path) return s;
    const found = buildStackFor(target, n.children || [], s);
    if (found) return found;
  }
  return null;
}

/** "Klasörler" rafı / sayfası için üst düzey klasörler.
 *  Tek kök varsa kökün alt klasörleri (kökün kendi videoları varsa kök de başa eklenir);
 *  birden çok kök varsa kökler. */
export function topFolders(tree) {
  if (tree.length === 1) {
    const nodes = [...(tree[0].children || [])];
    if ((tree[0].files || []).some(f => f.type === 'video')) nodes.unshift(tree[0]);
    return nodes;
  }
  return tree;
}
