# mediago

Python/Flask tabanlı **yerel medya galerisi** (video, resim, ses). `http://localhost:8090` adresinden açılır. Tamamen yerel çalışır, internet gerekmez (Video.js, Viewer.js ve NumberFlow `static/vendor/` altında).

![mediago kütüphane görünümü: solda klasör ve etiketler, ortada son izlenenler ve dosya listesi, sağda seçilen dosyanın detayı](docs/ekran-goruntusu.png)

## Çalıştırma

```fish
source venv/bin/activate.fish
python mediago.py
```

Gereksinimler: Python 3, Flask, `ffmpeg` + `ffprobe` (kurulum için `kur.sh`). İzlenen klasörler ilk açılışta Ayarlar'dan eklenir (`config.json`).

Kurulum (`bash kur.sh`) uygulama menüsüne `mediago` kısayolunu ekler. **Kapatmak için** üst çubuktaki ya da açılış sayfasındaki "Kapat" düğmesini kullanın (Ctrl+K → "mediago'yu kapat"); sekmeyi kapatmak sunucuyu durdurmaz.

## Özellikler

- **Kütüphane (üç panel):** solda Tümü, Favoriler, etiketler ve klasör ağacı; ortada liste ya da ızgara; sağda seçilenin detayı. Çift tıklama ya da Enter açar. Uzun listeler kaydırdıkça parça parça yüklenir.
- **Koleksiyonlar:** birden çok klasör izlenirken sol üstten seçilir; etiketler, favoriler, son izlenenler ve arama yalnızca seçili koleksiyonu gösterir. Klasörler ve etiketler ayrı sekmelerdedir; alt klasörler okla açılır. Tür süzgeci (Hepsi/Video/Resim/Ses) her yerde geçerlidir ve görünüm tercihleri sonraki açılışta hatırlanır.
- **Son izlenenler:** yalnızca "Tümü"de, en üstte; karta tıklayınca video doğrudan açılır.
- **Etiketler:** mevcut etiketlerden seçilir; yazım farkıyla (ı/i, büyük/küçük) kopya oluşmaz, benzer yazımda mevcut etiket önerilir.
- **Karşılama sayfası (`#karsilama`):** envanter tablosu ve kısayollar; üstteki "Özet" düğmesiyle her zaman açılır.
- **Ctrl+K paleti**, **hover önizlemesi**, **oynatıcı (Video.js)** (kaldığın yerden devam, işaretler, altyazı), ses çubuğu, resim görüntüleyici, MP4'e dönüştürme, dosya yöneticisinde gösterme.

## Dosya yapısı

```
mediago.py            Flask uygulaması (API, tarama, ffmpeg, SQLite)
config.json           izlenen klasörler, port, kart boyutu
mediago.db            SQLite (etiket, favori, izleme geçmişi, işaretler)
static/
  index.html          kabuk: üst çubuk, #welcome, #library, ayarlar, oynatıcı
  app.js              giriş noktası; modülleri başlatır
  router.js           hash yönlendirme + klasör slug'ları
  pages.js            karşılama / kütüphane seçimi
  library.js          üç panelli kütüphane;  tagpicker.js  etiket seçici
  welcome.js          karşılama sayfası;  prefs.js  tarayıcı tercihleri
  quit.js             arayüzden uygulamayı kapatma
  cards.js            ad / süre yardımcıları
  gallery.js          Viewer.js ile resim görüntüleme
  palette.js          Ctrl+K paleti
  scrub.js            kartta sprite tarama
  transition.js       kart → oynatıcı geçişi
  reveal.js           "dosya yöneticisinde göster"
  numbers.js          animasyonlu sayılar (NumberFlow)
  player.js           video oynatıcı;  audio-player.js  ses çubuğu
  settings.js         ayarlar paneli;  dialog.js  onay/giriş penceresi;  toast.js  bildirimler
  state.js, utils.js, tree.js, views.js, icons.js   yardımcılar (icons.js = Lucide)
  css/                variables, layout, components, library, welcome, player, panels, dialog, audio-player
  vendor/             video.js, viewerjs, number-flow (yerel kopyalar)
  fonts/              Geist + Geist Mono (yerel)
```

Frontend'de build aracı yok; ES Modules doğrudan tarayıcıda çalışır. Tema: yumuşak koyu gri (`css/variables.css`).

## Önizlemeler

Her izlenen klasörün altında `.thumbnails/` oluşur: `{md5}.jpg` (kart görseli, 320 px), `{md5}.sprite.jpg` (30 kare, 320×180) ve `{md5}.vtt`. Servis: `/thumb-file`, `/thumb-sprite`, `/thumb-vtt`. Ayarlar → Önizlemeler'den eksikler tamamlanır ya da baştan oluşturulur.

## API (özet)

| Alan | Rotalar |
| --- | --- |
| Ağaç/ayar | `GET /api/tree` (`unavailable` alanı: bağlı olmayan klasörler), `GET/POST /api/config`, `GET /api/search` (alt dize eşleşmesi; palet kendi aramasını istemcide yapar) |
| Listeler | `GET /api/watch/recent`, `GET /api/recent/added`, `GET /api/durations`, `GET /api/favorites` |
| Etiket/favori | `/api/tags`, `/api/file-tags`, `/api/tags/remove`, `/api/tags/update`, `/api/tags/delete`, `/api/media/tags`, `/api/media/by-tag`, `POST /api/favorite` |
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
- Z-index: oynatıcı 9999, toast 10000, native `<dialog>` top layer.
- Oynatıcı klavye kısayolları (1-9, W, boşluk) palet/diyalog açıkken tetiklenmez (`keydown` `stopPropagation`).
