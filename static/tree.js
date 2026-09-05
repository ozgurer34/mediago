/* tree.js — Klasör ağacı yükleme, sidebar navigasyonu, xdg-open */
 
import { state }      from './state.js';
import { api, toast } from './utils.js';
import { showFolder } from './content.js';
 
export async function loadTree(force = false) {
  document.getElementById('sideNav').innerHTML =
    '<div class="nav-loading">Taranıyor…</div>';
  const data = await api(`/api/tree${force ? '?force=1' : ''}`);
  state.tree = data.tree || [];
  buildSideNav();
  if (force) toast('Klasörler yenilendi ✓');
}
 
export function buildSideNav() {
  const nav = document.getElementById('sideNav');
  if (!state.tree.length) {
    nav.innerHTML =
      '<div class="nav-loading">Klasör eklenmedi.<br>Ayarlar\'dan ekleyin.</div>';
    return;
  }
  const ul = document.createElement('ul');
  ul.className = 'nav-root';
  state.tree.forEach(node => ul.appendChild(buildNavItem(node, 0)));
  nav.innerHTML = '';
  nav.appendChild(ul);
}
 
function buildNavItem(node, depth) {
  const li          = document.createElement('li');
  const hasChildren = !!(node.children && node.children.length);
 
  const item = document.createElement('div');
  item.className = 'nav-item';
  item.style.paddingLeft = 16 + depth * 16 + 'px';
 
  const arrow = document.createElement('span');
  arrow.className   = 'nav-arrow';
  arrow.textContent  = hasChildren ? '▶' : ' ';
 
  const icon = document.createElement('span');
  icon.className   = 'nav-icon';
  icon.textContent  = '◫';
 
  const label = document.createElement('span');
  label.textContent = node.name;
  label.style.cssText =
    'overflow:hidden;text-overflow:ellipsis;flex:1;min-width:0';
 
  // Dosya yöneticisi aç butonu
  const openBtn = document.createElement('button');
  openBtn.className = 'btn-open-folder';
  openBtn.title     = 'Dosya yöneticisinde aç';
  openBtn.textContent = '⤴';
  openBtn.addEventListener('click', async e => {
    e.stopPropagation();
    const res = await api('/api/open-folder', {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ path: node.path }),
    });
    if (res.ok) toast('Dolphin açılıyor…');
    else toast('⚠ Klasör açılamadı');
  });
 
  item.append(arrow, icon, label, openBtn);
  li.appendChild(item);
 
  let childUl = null;
  if (hasChildren) {
    childUl = document.createElement('ul');
    childUl.className = 'nav-children';
    node.children.forEach(c => childUl.appendChild(buildNavItem(c, depth + 1)));
    li.appendChild(childUl);
  }
 
  item.addEventListener('click', e => {
    if (e.target === openBtn) return;
    e.stopPropagation();
    if (hasChildren) {
      item.classList.toggle('open');
      childUl.classList.toggle('open');
    }
    document.querySelectorAll('.nav-item.active')
      .forEach(x => x.classList.remove('active'));
    item.classList.add('active');
    showFolder(node);
  });
 
  return li;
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
