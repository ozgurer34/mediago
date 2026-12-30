/* quit.js — Uygulamayı arayüzden kapatma (sunucuyu durdurur)
 *
 *  quitApp() → onay ister, POST /api/shutdown; ardından "kapatıldı" ekranı gösterir.
 *  Sekmeyi kapatmak sunucuyu durdurmaz. Tarayıcı, betiğin açmadığı sekmeyi
 *  kapatmaya izin vermediği için sekmeyi kullanıcı kapatır.
 */

import { confirmDialog } from './dialog.js';
import { toast }         from './toast.js';

const send = force => fetch('/api/shutdown', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ force }),
});

export async function quitApp() {
  const ok = await confirmDialog({
    title: 'mediago kapatılsın mı?',
    description: 'Arka plandaki sunucu durur. Yeniden açmak için uygulama menüsünden mediago\'yu çalıştırın.',
    confirmText: 'Kapat',
  });
  if (!ok) return;

  try {
    let res = await send(false);
    if (res.status === 409) {
      const force = await confirmDialog({
        title: 'Devam eden bir işlem var',
        description: 'Dönüştürme veya önizleme üretimi sürüyor. Kapatılırsa yarıda kalır.',
        confirmText: 'Yine de kapat',
        destructive: true,
      });
      if (!force) return;
      res = await send(true);
    }
    if (!res.ok) throw new Error(res.status);
  } catch (_) {
    toast('⚠ Kapatılamadı');
    return;
  }
  showClosed();
}

function showClosed() {
  document.title = 'mediago kapatıldı';
  const box = document.createElement('dialog');     // top layer: her şeyin üstünde
  box.className = 'ui-dialog quit-screen';
  box.innerHTML = '<h2>mediago kapatıldı</h2><p>Bu sekmeyi kapatabilirsiniz.</p>';
  box.addEventListener('cancel', e => e.preventDefault());
  box.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape') e.preventDefault(); });
  // Sayfadaki her şeyi (oynatıcı, ses) kaldır, yalnızca bu ekran kalsın
  document.querySelectorAll('video, audio').forEach(m => m.pause());
  document.body.appendChild(box);
  box.showModal();
}
