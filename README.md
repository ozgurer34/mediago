# mediago

Python/Flask tabanlı **yerel medya galerisi** (video, resim, ses). `http://localhost:8090` adresinden açılır. Tamamen yerel çalışır, internet gerekmez (Video.js, Viewer.js ve NumberFlow `static/vendor/` altında).

## Çalıştırma

```fish
source venv/bin/activate.fish
python mediago.py
```

Gereksinimler: Python 3, Flask, `ffmpeg` + `ffprobe` (kurulum için `kur.sh`). İzlenen klasörler ilk açılışta Ayarlar'dan eklenir (`config.json`).

Kurulum (`bash kur.sh`) uygulama menüsüne `mediago` kısayolunu ekler. **Kapatmak için** dock'taki ya da açılış sayfasındaki "Kapat" düğmesini kullanın (Ctrl+K → "mediago'yu kapat"); sekmeyi kapatmak sunucuyu durdurmaz.

## Özellikler

- **Karşılama sayfası (`#karsilama`):** açılışta görselsiz, sade bir sayfa: selam, küçük envanter tablosu (tür başına adet ve boyut, yüzde çubukları) ve sayfa kısayolları. "Açılışta bir daha gösterme" ile ya da Ayarlar → Açılış'tan kapatılır/açılır (tarayıcıda saklanır); Ctrl+K paletinden her zaman açılır.
- **Ana sayfa:** "kaldığın yerden devam" hero'su (ince şeride küçülür), yatay raflar (Son izlenenler, Favoriler, Son eklenenler, Klasörler). Raflar fareyle sürüklenir, oklarla kaydırılır.
- **Sayfalar (hash yönlendirme):** `#izlenenler` `#favoriler` `#yeni` `#tum` `#klasorler` `#etiketler` `#k-<slug>`. Geri/ileri tuşu çalışır; sıralama (varsayılan/ad/süre), Son izlenenler Bugün/Dün/Bu hafta gruplu.
- **Klasör sayfası:** tıklanabilir yol çubuğu, önizleme yığınlı alt klasör kartları, video/resim/ses; etiket ve favori filtreleri, kart boyutu çubuğu.
- **Yüzen dock + Ctrl+K paleti:** Ana sayfa, Klasörler, Ara, Favoriler, Etiketler, Ayarlar. Palet video, klasör ve koleksiyonları (Türkçe harf katlamalı) arar.
- **Kart hover önizlemesi:** fare X konumuna göre sprite karelerini tarar (ilk hover'da yüklenir). Kart → oynatıcı geçişi View Transitions ile.
- **Oynatıcı (Video.js):** kaldığın yerden devam, işaretler (1-9 kısayolları), döngü, altyazı, zoom/pan/döndürme, oynatma listesi, sağ tık menüsü.
- **Etiket ve favori sistemi**, **MP4'e dönüştürme** (kodek tespitli), **dosya yöneticisinde göster** (dosya → seçili açar, klasör → açar).

## Dosya yapısı

```
mediago.py            Flask uygulaması (API, tarama, ffmpeg, SQLite)
config.json           izlenen klasörler, port, kart boyutu
mediago.db            SQLite (etiket, favori, izleme geçmişi, işaretler)
static/
  index.html          kabuk: üst şerit, #home, #view, dock, ayarlar, oynatıcı
  app.js              giriş noktası; modülleri başlatır
  router.js           hash yönlendirme + klasör slug'ları
  pages.js            sayfa yönlendirici, koleksiyon ve klasörler sayfaları
  welcome.js          karşılama sayfası (envanter + kısayollar);  prefs.js  tarayıcı tercihleri
  quit.js             arayüzden uygulamayı kapatma
  home.js             ana sayfa: hero + raflar
  cards.js            ortak video/klasör kartları
  content.js          klasör sayfası içeriği, kart boyutu, yol çubuğu
  tags.js             etiket + favori, filtre çubuğu, etiket popup'ı
  gallery.js          resim kartları + Viewer.js
  dock.js, palette.js yüzen dock, Ctrl+K paleti
  scrub.js            kartta sprite tarama
  transition.js       kart → oynatıcı geçişi
  reveal.js           "dosya yöneticisinde göster"
  numbers.js          animasyonlu sayılar (NumberFlow)
  player.js           video oynatıcı;  audio-player.js  ses çubuğu
  settings.js         ayarlar paneli;  dialog.js  onay/giriş penceresi;  toast.js  bildirimler
  state.js, utils.js, tree.js, views.js, icons.js   yardımcılar (icons.js = Lucide)
  css/                variables, layout, components, home, dock, welcome, media-cards, player, panels, dialog, audio-player
  vendor/             video.js, viewerjs, number-flow (yerel kopyalar)
  fonts/              Geist + Geist Mono (yerel)
```

Frontend'de build aracı yok; ES Modules doğrudan tarayıcıda çalışır. Tema: shadcn "zinc" koyu (`css/variables.css`).

## Önizlemeler

Her izlenen klasörün altında `.thumbnails/` oluşur: `{md5}.jpg` (kart görseli, 320 px), `{md5}.sprite.jpg` (30 kare, 320×180) ve `{md5}.vtt`. Servis: `/thumb-file`, `/thumb-sprite`, `/thumb-vtt`. Ayarlar → Önizlemeler'den eksikler tamamlanır ya da baştan oluşturulur.

## API (özet)

| Alan | Rotalar |
| --- | --- |
| Ağaç/ayar | `GET /api/tree` (`unavailable` alanı: bağlı olmayan klasörler), `GET/POST /api/config`, `GET /api/search` (alt dize eşleşmesi; palet kendi aramasını istemcide yapar) |
| Listeler | `GET /api/watch/recent`, `GET /api/recent/added`, `GET /api/durations`, `GET /api/favorites` |
| Etiket/favori | `/api/tags`, `/api/tags/remove`, `/api/tags/update`, `/api/tags/delete`, `/api/media/tags`, `/api/media/by-tag`, `POST /api/favorite` |
| Oynatma | `GET/POST /api/watch/position`, `/api/markers`, `/media` (range), `/subtitle` (SRT/ASS → VTT) |
| Önizleme | `/api/thumb`, `/api/thumb/bulk`, `/api/thumb/missing`, `/api/thumb/progress`, `/api/thumb/delete`, `/api/thumb/delete-and-rebuild`, `/api/thumb/clean-orphans` |
| Dönüşüm | `/api/convert`, `/api/convert/status`, `/api/convert/clean` |
| Kapatma | `POST /api/shutdown` (yalnızca yerel Host, JSON; iş sürerken `force` ister) |
| Dosya yöneticisi | `POST /api/open-folder` (eski, xdg-open), `POST /api/reveal` (yalnızca yerel Host, JSON, izlenen klasörlerin altı; D-Bus `FileManager1` → `dolphin --select` → `xdg-open`) |

## Formatlar

- Video: `.mp4 .mkv .avi .mov .webm .m4v .flv .ts .wmv .vid`; dönüşüm gerektirenler: `.avi .flv .wmv .vob .mkv .mov .rm .rmvb .asf .3gp .ogv .ts`
- VOB parçaları birleştirilip tek MP4 yapılır; AC3 ses + H.264 video yalnızca ses dönüştürmesiyle çözülür.

## Notlar

- Bir videonun %95'inden fazlası izlenince izleme konumu sıfırlanır.
- Z-index: oynatıcı 9999, toast 10000, native `<dialog>` top layer, dock 90.
- Oynatıcı klavye kısayolları (1-9, W, boşluk) palet/diyalog açıkken tetiklenmez (`keydown` `stopPropagation`).
