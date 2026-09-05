# medyago — Proje Tanıtım Promptu

## Proje Hakkında

**medyago**, yerel klasörlerdeki video, resim ve ses dosyalarını modern bir web arayüzünden
gezmeye, oynatmaya ve yönetmeye yarayan bir yerel medya galerisi uygulamasıdır.
Python + Flask tabanlı bir yerel sunucu üzerinde çalışır; tarayıcıda `http://localhost:8090`
adresinden erişilir. Masaüstü entegrasyonu için `.desktop` dosyası mevcuttur.

---

## Teknik Yığın

| Katman      | Teknoloji                                      |
|-------------|------------------------------------------------|
| Backend     | Python 3 + Flask                               |
| Video oynatıcı | Vidstack (CDN) + mpegts.js (.ts desteği)    |
| Resim galerisi | Viewer.js (zoom, pan, tam ekran, önceki/sonraki) |
| Thumbnail   | ffmpeg (GIF + JPG)                             |
| Frontend    | Vanilla JS — ES Modules (build tool yok)       |
| Tema        | Koyu/modern, CSS custom properties, Syne font  |

---

## Dosya Yapısı

```
/mediago/                        ← Proje kök klasörü
├── medyago.py                   ← Flask backend (ana sunucu)
├── config.json                  ← Kullanıcı ayarları (otomatik oluşur)
├── cache.json                   ← Klasör tarama önbelleği
├── thumbnails/                  ← ffmpeg ile üretilen GIF + JPG önizlemeler
│   ├── <hash>.gif
│   └── <hash>.jpg
├── kur.sh                       ← Kurulum scripti (pip + .desktop)
├── README.md
└── static/
    ├── index.html               ← Tek sayfa uygulama
    ├── style.css                ← Tüm stiller
    ├── app.js                   ← Ana giriş (ES Module, sadece başlatma)
    ├── state.js                 ← Paylaşılan uygulama durumu
    ├── utils.js                 ← Ortak yardımcılar (fmt_size, toast, api…)
    ├── tree.js                  ← Ağaç yükleme + sidebar navigasyonu
    ├── content.js               ← Klasör görüntüleme + medya kartları
    ├── player.js                ← Video/ses oynatıcı + yan liste
    ├── gallery.js               ← Viewer.js resim galerisi
    ├── search.js                ← Arama
    └── settings.js              ← Ayarlar paneli + toplu thumbnail işlemleri
```

---

## Backend (medyago.py) — Temel API Rotaları

```
GET  /                          → index.html
GET  /api/tree?force=0|1        → Klasör ağacını döndürür (önbellekli)
GET  /api/config                → Ayarları döndürür
POST /api/config                → Ayarları kaydeder {watched_dirs, excluded_dirs, card_size}
GET  /api/search?q=...          → Dosya/klasör adına göre arama
GET  /media?path=...            → Medya dosyasını güvenli şekilde sunar
GET  /subtitle?path=...         → Altyazıyı sunar (.srt → .vtt otomatik dönüşümü)
GET  /thumbnails/<filename>     → GIF veya JPG thumbnail sunar

POST /api/thumb                 → Tek video için GIF+JPG üretir (arka planda)
POST /api/thumb/bulk            → Tüm videolar için GIF+JPG kuyruğunu başlatır
POST /api/thumb/delete          → GIF+JPG siler (tek video veya tümü)
POST /api/thumb/delete-and-rebuild → Tümünü sil + yeniden oluştur
GET  /api/thumb/progress        → Toplu işlem ilerleme durumu {running, total, done, current}

POST /api/open-folder           → xdg-open ile Dolphin/dosya yöneticisi açar
```

---

## Frontend Modülleri — Sorumluluklar

### state.js
```js
export const state = { tree, currentNode, navStack }
```
Uygulama genelinde paylaşılan tek durum nesnesi.

### utils.js
`fmt_size`, `fmt_date`, `ext_label`, `esc`, `hashId`, `thumbToUrl`,
`count_files`, `toast`, `api`

### tree.js
- `loadTree(force)` → `/api/tree` çeker, sidebar'ı oluşturur
- `buildSideNav()` → özyinelemeli nav ağacı
- `buildStackFor()` → breadcrumb için yığın hesaplar
- Her klasör öğesinde `⤴` butonu → `/api/open-folder` çağırır

### content.js
- `showFolder(node, stack)` → klasör içeriğini render eder
- `renderContent(node)` → alt klasörler + video/resim/ses bölümleri
- `renderMediaSection(container, title, files, type)` → grid oluşturur
- `makeMediaCard(f, type)` → tekil medya kartı üretir
- `setCardSize(px)` → tüm grid'lerin `minmax` değerini günceller
- `cardSize` export edilir (varsayılan: 200px)
- **Hover GIF sistemi:** statik `.thumb-static` (JPG) gösterilir,
  `mouseenter`'da `<img class="thumb-gif-hover">` oluşturulup src atanır,
  `mouseleave`'de opacity 0 yapılır. GIF tarayıcıya sadece hover'da yüklenir.

### player.js
- `openPlayer(list, index)` → overlay'i açar, listeyi ayarlar
- `closePlayer()` → durdurur, temizler
- `initPlayerNav()` → prev/next butonları + backdrop tıklama
- `playerKeyHandler(e)` → ← → klavye navigasyonu
- **Yan video listesi:** `player-with-list` layout'u ile sol=player, sağ=liste.
  Liste öğelerinde hover GIF (content.js ile aynı teknik).
- Altyazı çubuğu: `.srt/.ass` → `/subtitle` API → Vidstack `<track>` elementi

### gallery.js
- `renderImageSection(container, images)` → Viewer.js galerisi
- `destroyViewer()` → sayfa değişiminde temizlik
- Viewer.js config: zoom, pan, tam ekran, döndürme, önceki/sonraki, klavye

### search.js
- `initSearch()` → 350ms debounce ile `/api/search` çağırır
- Sonuçlar video/resim/ses olarak ayrı bölümlerde gösterilir

### settings.js
- `initSettings()` → tüm ayar event'larını bağlar
- İzlenen/muaf klasörler ekleme/çıkarma
- Kart boyutu: range slider (120–400px) + 4 preset (Liste/Küçük/Normal/Büyük)
- Thumbnail toplu işlemler: Tümünü Oluştur / Sil & Yeniden Oluştur / Tümünü Sil
- `startProgressPolling()` → 1.5 sn aralıkla `/api/thumb/progress` sorgular

### app.js (giriş noktası)
- `type="module"` ile yüklenir
- Sidebar toggle (CSS `collapsed` class + `⤴` butonu, transition ile kayar)
- Global `keydown`: ESC → player/settings kapat, ← → → player navigasyonu
- Başlangıçta `api('/api/config')` ile `card_size` okunur ve uygulanır

---

## CSS Mimarisi (style.css)

CSS custom properties ile tema:
```css
--bg, --bg2, --bg3, --bg4       /* Arka plan katmanları */
--border                         /* Kenarlık rengi */
--accent, --accent2              /* Sarı vurgu (#e8c547) */
--text, --text2, --text3         /* Metin tonları */
--video, --image, --audio        /* Tip renkleri */
--sidebar-w: 260px
```

Önemli CSS sınıfları:
- `.media-grid` → `repeat(auto-fill, minmax(Xpx, 1fr))` — JS ile dinamik
- `.video-thumb` → hover GIF sistemi için pozisyon konteynerı
- `.thumb-static` / `.thumb-gif-hover` → opacity geçişi ile GIF/JPG değişimi
- `.player-with-list` → flex layout (sol: player, sağ: liste 220px)
- `.plist-item` / `.plist-thumb` / `.plist-info` → yan liste öğeleri
- `#sidebar.collapsed` → `width: 0` ile kayar, toggle butonu pozisyon güncellenir

---

## Desteklenen Formatlar

- **Video:** `.mp4`, `.mkv`, `.avi`, `.mov`, `.webm`, `.m4v`, `.flv`, `.ts`, `.wmv`
- **Resim:** `.jpg`, `.jpeg`, `.png`, `.gif`, `.webp`, `.bmp`, `.svg`, `.tiff`, `.avif`
- **Ses:** `.mp3`, `.flac`, `.ogg`, `.wav`, `.aac`, `.m4a`, `.opus`, `.wma`
- **Altyazı:** `.vtt`, `.srt` (otomatik dönüşüm), `.ass`, `.ssa`, `.sub`

---

## Thumbnail Sistemi

Her video için iki dosya üretilir:
```
thumbnails/<md5(video_path)>.jpg   ← İlk kare, statik gösterim
thumbnails/<md5(video_path)>.gif   ← 3 sn, 10fps, 320px geniş, hover'da oynar
```

`scan_directory()` her video dosyası için `thumb_gif` ve `thumb_jpg` alanlarını
JSON ağacına ekler. Frontend bu alanları kontrol ederek kart HTML'ini oluşturur.

Toplu üretimde `gif_queue_state` dict'i thread-safe (Lock ile) ilerleme tutar.

---

## Geliştirici Notları

- **Önbellek:** Klasör parmak izi (dosya yolu + mtime + size MD5) değişmemişse
  `cache.json`'dan okunur, yeniden tarama yapılmaz.
- **Güvenlik:** `/media` ve `/subtitle` rotaları yalnızca `watched_dirs` içindeki
  yollara izin verir, dışına `403` döner.
- **`.ts` desteği:** Tarayıcının native video elementi `.ts` çalamaz.
  `provider-change` event'ında `mpegts.js` video elementine bağlanır.
- **Altyazı dil tespiti:** `film.tr.srt` → stem farkı `tr` → `lang_map`'ten "Türkçe"
- **ES Modules:** Hiçbir build tool (webpack, vite vb.) kullanılmaz.
  Flask doğrudan `static/` klasörünü sunar.
- **xdg-open:** `/api/open-folder` `subprocess.Popen(["xdg-open", path])` çağırır.
  Kubuntu/KDE'de Dolphin açılır.

---

## Kurulum (Özet)

```bash
# Bağımlılıklar
pip3 install flask --break-system-packages
sudo apt install ffmpeg

# Başlatma
cd /path/to/mediago
python3 medyago.py
# → http://localhost:8090
```

---

## Kullanıcı Ortamı

- **İşletim Sistemi:** Kubuntu 25.10 (KDE Plasma 6.4.5, Wayland)
- **CPU:** AMD Ryzen 7 7700 (16 çekirdek)
- **RAM:** 16 GiB
- **GPU:** NVIDIA GeForce RTX 5070
- **Port:** 8090 (8080 başka uygulama tarafından kullanılıyor)
- **Proje yolu:** `/media/veracrypt2/mediago/`
- **Kullanıcı:** Acemi düzeyde kod yazıyor, açıklamalı ve adım adım anlatım tercih eder
