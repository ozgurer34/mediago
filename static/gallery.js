/* gallery.js — Viewer.js ile resim görüntüleme (zoom, pan, tam ekran, önceki/sonraki) */

let viewerInstance = null;
let holder = null;
const AROUND = 50;   // seçilenin iki yanında en çok bu kadar resim yüklenir (büyük klasörlerde takılmasın)

export function openImages(images, index) {
  if (!window.Viewer) return;
  destroyViewer();
  const start = Math.max(0, index - AROUND);
  const part = images.slice(start, index + AROUND + 1);

  holder = document.createElement('ul');
  holder.style.display = 'none';
  for (const f of part) {
    const li = document.createElement('li');
    const img = document.createElement('img');
    img.src = `/media?path=${encodeURIComponent(f.path)}`;
    img.alt = f.name;
    li.appendChild(img);
    holder.appendChild(li);
  }
  document.body.appendChild(holder);

  const many = part.length > 1 ? 1 : 0;
  viewerInstance = new Viewer(holder, {
    zoomRatio: 0.3, minZoomRatio: 0.1, maxZoomRatio: 10,
    toolbar: { zoomIn: 1, zoomOut: 1, oneToOne: 1, reset: 1, prev: many, play: 0, next: many,
               rotateLeft: 1, rotateRight: 1, flipHorizontal: 0, flipVertical: 0 },
    hidden: () => destroyViewer(),
  });
  viewerInstance.view(index - start);
}

export function destroyViewer() {
  const v = viewerInstance;
  viewerInstance = null;
  if (v) { try { v.destroy(); } catch (_) {} }
  holder?.remove();
  holder = null;
}
