## 

```bash
source venv/bin/activate
```

```bash
python3 medyago.py
```



## medyago — Proje Devam Promptu

**Proje:** medyago — Python/Flask tabanlı yerel medya galerisi. `http://localhost:8090` adresinden erişilir. İnternet bağlantısı gerektirmez, tamamen yerel çalışır.

**Sistem:** Kubuntu 25.10, KDE Plasma 6.4.5, Python 3.13, Firefox (dikey sekmeli), Wayland

---

### Teknik Yığın

| Katman         | Teknoloji                                                   |
| -------------- | ----------------------------------------------------------- |
| Backend        | Python 3 + Flask                                            |
| Video Player   | **Video.js 8.23.7** (CDN) — *geçiş aşamasındayız*           |
| Resim galerisi | Viewer.js (CDN)                                             |
| Thumbnail      | ffmpeg — sprite sheet (30 kare) + VTT + JPG                 |
| Veritabanı     | SQLite (`medyago.db`)                                       |
| Frontend       | Vanilla JS — ES Modules (build tool yok)                    |
| Tema           | Koyu/modern, CSS custom properties, Syne + DM Mono fontları |

---

### Dosya Yapısı

```
~/mediago/
├── medyago.py          # Ana Flask uygulaması
├── medyago.db          # SQLite veritabanı
├── config.json         # İzlenen klasörler, port, kart boyutu
├── cache.json          # Klasör tarama önbelleği
├── static/
│   ├── app.js          # Ana giriş noktası
│   ├── state.js        # Global state (tree, currentNode, player{})
│   ├── player.js       # Video oynatıcı — YENİDEN YAZILACAK
│   ├── content.js      # Klasör görüntüleme, medya kartları
│   ├── tags.js         # Tag + favori sistemi
│   ├── gallery.js      # Viewer.js resim galerisi
│   ├── search.js       # Arama
│   ├── settings.js     # Ayarlar paneli
│   ├── tree.js         # Sidebar klasör ağacı
│   ├── utils.js        # Yardımcı fonksiyonlar
│   ├── ui.js           # UI yardımcıları
│   ├── index.html      # Ana HTML — CDN linkleri değişecek
│   ├── style.css       # @import ile tüm CSS'leri toplar
│   └── css/
│       ├── variables.css     # CSS değişkenleri ve reset
│       ├── layout.css
│       ├── components.css    # Butonlar, form elemanları
│       ├── sidebar.css
│       ├── media-cards.css   # Medya kartları, tag chip, favori, dönüştür butonu
│       ├── player.css        # Player stilleri — YENİDEN YAZILACAK
│       └── panels.css
```

---

### CSS Değişkenleri (variables.css)

```css
--bg: #0d0d0f;  --bg2: #131316;  --bg3: #1a1a1f;  --bg4: #222228;
--border: #2a2a32;
--accent: #e8c547;  --accent2: #c9a82e;
--text: #e8e8f0;  --text2: #9090a8;  --text3: #5a5a72;
--danger: #e05555;
--video: #5b8dee;  --image: #55c98a;  --audio: #c47be8;
--radius: 10px;  --sidebar-w: 260px;
--font-main: 'Syne', sans-serif;  --font-mono: 'DM Mono', monospace;
--transition: 0.18s ease;
```

---

### Backend — medyago.py Özellikleri

**SQLite tabloları:** `tags`, `file_tags`, `favorites`, `watch_history`, `markers`

**Thumbnail sistemi:**

- Her `watched_dir` altında `.thumbnails/` gizli klasörü
- Video hash'i ile adlandırma: `{md5}.jpg`, `{md5}.sprite.jpg`, `{md5}.vtt`
- 30 kare sprite sheet, 160×90px her kare
- Servis rotaları: `/thumb-file?path=`, `/thumb-sprite?path=`, `/thumb-vtt?path=`

**API rotaları:**

- `/api/tree` — klasör ağacı (önbellekli)
- `/api/config` GET/POST — ayarlar
- `/api/search` — rapidfuzz ile fuzzy search
- `/api/tags` GET/POST, `/api/tags/remove`, `/api/tags/update`, `/api/tags/delete`
- `/api/media/tags`, `/api/media/by-tag`
- `/api/favorites` GET, `/api/favorite` POST (toggle), `/api/favorite/status`
- `/api/watch/position` GET/POST — resume (kaldığın yerden devam)
- `/api/markers` GET/POST, `/api/markers/delete`
- `/api/thumb` POST, `/api/thumb/bulk`, `/api/thumb/missing`, `/api/thumb/progress`
- `/api/thumb/delete`, `/api/thumb/delete-and-rebuild`, `/api/thumb/clean-orphans`
- `/api/convert` POST, `/api/convert/status`, `/api/convert/clean`
- `/api/open-folder` POST — xdg-open ile Dolphin açar
- `/media` — video/resim/ses servis (range request destekli)
- `/subtitle` — SRT/ASS → VTT dönüşümü

**Format desteği:**

- Video: `.mp4 .mkv .avi .mov .webm .m4v .flv .ts .wmv .vid`
- Dönüşüm gerektiren: `.avi .flv .wmv .vob .mkv .mov .rm .rmvb .asf .3gp .ogv .ts`
- VOB: tüm parçalar otomatik birleştirilip tek MP4 yapılır
- AC3 ses + H.264 video → sadece ses dönüşümü (hızlı)

---

### Frontend Özellikleri (Tamamlananlar)

**Tag Sistemi:**

- Her medya kartında hover'da `＋` butonu → popup ile tag ekle/kaldır
- Yeni tag oluşturma, otomatik renk atama (10 renk paleti)
- Filtre çubuğu (`#filterBar`) — tag ve favori filtresi
- **Global filtre:** Filtre aktifken tüm ağaçta arar (sadece aktif klasör değil)

**Favori Sistemi:**

- Her kartta `★` butonu, toggle
- "★ Favoriler" filtresi — tüm watched_dir'larda arar

**Video Player (Mevcut — Plyr tabanlı, YENİDEN YAZILACAK):**

- Kaldığın yerden devam (resume) — `can-play` olayında banner
- Marker sistemi — timeline üzerinde ince çizgiler, yan panelde liste
- Chapter track — Blob VTT ile Plyr'a enjekte edilir
- Döngü — iki marker arası `timeupdate` ile kontrol
- Zoom/Pan/Rotate — `<video>` elementine CSS transform
- Marker kısayolları: `1`-`9` tuşları
- Sprite sheet timeline preview (VTT tabanlı)
- `.ts` desteği: mpegts.js ile

**Dönüşüm Sistemi:**

- Kart hover'ında `⟳ MP4'e Dönüştür` butonu (sorunlu formatlarda)
- Akıllı codec tespiti: remux / ses dönüşümü / tam transcode
- Gerçek zamanlı ilerleme takibi (`%45` gibi)
- Ayarlar panelinde `🗑 Dönüştürülenleri Sil`

---

Video.js Geçişi yapıldı.
ama küçük düzenlemeler gerekiyor.
