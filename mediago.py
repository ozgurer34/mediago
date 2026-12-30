#!/usr/bin/env python3
"""
mediago.py — Yerel Medya Galerisi
Kullanım: python3 mediago.py
"""
 
import os, json, time, hashlib, subprocess, threading, mimetypes, sqlite3, platform, shutil, unicodedata
from pathlib import Path
from contextlib import contextmanager
from flask import Flask, jsonify, send_file, request, send_from_directory, abort, Response
 
app = Flask(__name__, static_folder="static")
 
BASE_DIR    = Path(__file__).parent
CONFIG_FILE = BASE_DIR / "config.json"
CACHE_FILE  = BASE_DIR / "cache.json"
STATIC_DIR    = BASE_DIR / "static"
DB_FILE       = BASE_DIR / "mediago.db"
 
STATIC_DIR.mkdir(exist_ok=True)
 
THUMB_DIRNAME = ".thumbnails"   # Her kök dizinde gizli klasör adı
SPRITE_FRAMES = 30              # Sprite sheet kare sayısı
SPRITE_W      = 320             # Her karenin genişliği (px)  [eskiden 160; kart üstü hover önizleme için büyütüldü]
SPRITE_H      = 180             # Her karenin yüksekliği (px)
JPG_W         = 320             # Kart önizleme JPG'sinin genişliği (px) — sprite boyutundan bağımsız
 
# Dönüşüm ayarları
CONVERT_DIRNAME  = "_converted"   # Dönüştürülen dosyalar klasörü (orijinalin yanında)
# Tarayıcıda sorunlu formatlar — dönüşüm gerektirir
CONVERT_FORMATS  = {".avi", ".flv", ".wmv", ".vob", ".mkv", ".mov",
                    ".rm", ".rmvb", ".asf", ".divx", ".3gp", ".ogv"}
 
VIDEO_EXT    = {".mp4",".mkv",".avi",".mov",".webm",".m4v",".flv",".ts",".wmv",".vid"}
IMAGE_EXT    = {".jpg",".jpeg",".png",".gif",".webp",".bmp",".svg",".tiff",".avif"}
AUDIO_EXT    = {".mp3",".flac",".ogg",".wav",".aac",".m4a",".opus",".wma"}
SUBTITLE_EXT = {".vtt",".srt",".ass",".ssa",".sub"}
 
# Renk paleti — tag renkleri buradan atanır
TAG_COLORS = [
    "#e05c5c",  # kırmızı
    "#e08c3c",  # turuncu
    "#d4b84a",  # sarı
    "#5cb85c",  # yeşil
    "#4ab8a0",  # teal
    "#4a90d9",  # mavi
    "#7c5cbf",  # mor
    "#c45cb8",  # pembe
    "#888888",  # gri
    "#c47a3c",  # kahve
]
 
mimetypes.add_type("video/mp2t", ".ts")
 
# ── GIF kuyruğu state ────────────────────────────────────────────────────
gif_queue_state = {
    "running":   False,
    "total":     0,
    "done":      0,
    "current":   "",
    "errors":    0,
}
gif_queue_lock = threading.Lock()
 
# ── Dönüşüm kuyruğu ──────────────────────────────────────────────────────
# path → {"status": "running"|"done"|"error", "progress": 0-100, "output": str, "error": str}
convert_jobs  = {}
convert_lock  = threading.Lock()
convert_procs = {}   # path → çalışan ffmpeg süreci (uygulama kapatılırken durdurmak için)
 
# ════════════════════════════════════════════════════════════════════════
# VERİTABANI
# ════════════════════════════════════════════════════════════════════════
 
@contextmanager
def get_db():
    """Thread-safe SQLite bağlantısı döndürür."""
    conn = sqlite3.connect(str(DB_FILE), check_same_thread=False)
    conn.row_factory = sqlite3.Row          # sözlük gibi erişim
    conn.execute("PRAGMA journal_mode=WAL") # eşzamanlı okuma/yazma
    conn.execute("PRAGMA foreign_keys=ON")
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()
 
 
def init_db():
    """Tüm tabloları oluşturur (yoksa). Uygulama başında bir kez çağrılır."""
    with get_db() as db:
 
        # ── Etiketler ────────────────────────────────────────────────
        db.execute("""
            CREATE TABLE IF NOT EXISTS tags (
                id        INTEGER PRIMARY KEY AUTOINCREMENT,
                name      TEXT    NOT NULL UNIQUE COLLATE NOCASE,
                color     TEXT    NOT NULL DEFAULT '#888888'
            )
        """)
 
        # ── Dosya ↔ Etiket ilişkisi ──────────────────────────────────
        db.execute("""
            CREATE TABLE IF NOT EXISTS file_tags (
                file_path TEXT NOT NULL,
                tag_id    INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
                PRIMARY KEY (file_path, tag_id)
            )
        """)
 
        # ── Favoriler ────────────────────────────────────────────────
        db.execute("""
            CREATE TABLE IF NOT EXISTS favorites (
                file_path TEXT    PRIMARY KEY,
                added_at  INTEGER NOT NULL DEFAULT 0
            )
        """)
 
        # ── İzleme geçmişi (kaldığın yerden devam) ──────────────────
        db.execute("""
            CREATE TABLE IF NOT EXISTS watch_history (
                file_path  TEXT    PRIMARY KEY,
                position   REAL    NOT NULL DEFAULT 0,
                duration   REAL    NOT NULL DEFAULT 0,
                updated_at INTEGER NOT NULL DEFAULT 0
            )
        """)
 
        # ── Video marker'ları ────────────────────────────────────────
        db.execute("""
            CREATE TABLE IF NOT EXISTS markers (
                id        INTEGER PRIMARY KEY AUTOINCREMENT,
                file_path TEXT    NOT NULL,
                position  REAL    NOT NULL,
                label     TEXT    NOT NULL DEFAULT '',
                created_at INTEGER NOT NULL DEFAULT 0
            )
        """)
        db.execute("""
            CREATE INDEX IF NOT EXISTS idx_markers_path
            ON markers(file_path)
        """)
        db.execute("""
            CREATE INDEX IF NOT EXISTS idx_file_tags_path
            ON file_tags(file_path)
        """)
 
    print("[DB] mediago.db hazır.")
 
 
# ── Tag yardımcıları ──────────────────────────────────────────────────────
 
def _next_tag_color(db):
    """Mevcut tag sayısına göre palettten sıradaki rengi döndürür."""
    row = db.execute("SELECT COUNT(*) as c FROM tags").fetchone()
    return TAG_COLORS[row["c"] % len(TAG_COLORS)]
 
 
def _fold(s: str) -> str:
    """Karşılaştırma anahtarı: harf büyüklüğü, ı/i ve aksan farkı yok sayılır."""
    s = unicodedata.normalize("NFD", s.replace("ı", "i").casefold())
    return " ".join("".join(c for c in s if not unicodedata.combining(c)).split())


def get_or_create_tag(db, name: str, color: str = None) -> dict:
    """Tag'i getirir; yoksa oluşturur. Renk verilmezse otomatik atanır."""
    name = name.strip()
    # Aynı etiket farklı yazımla ikinci kez oluşmasın (Michael / Mıchael / MİCHAEL)
    for row in db.execute("SELECT * FROM tags").fetchall():
        if _fold(row["name"]) == _fold(name):
            return dict(row)
    chosen_color = color or _next_tag_color(db)
    db.execute(
        "INSERT INTO tags (name, color) VALUES (?, ?)",
        (name, chosen_color)
    )
    row = db.execute("SELECT * FROM tags WHERE name = ?", (name,)).fetchone()
    return dict(row)
 
 
def tags_for_file(db, file_path: str) -> list:
    """Bir dosyaya ait tüm tag'leri döndürür."""
    rows = db.execute("""
        SELECT t.id, t.name, t.color
        FROM   tags t
        JOIN   file_tags ft ON ft.tag_id = t.id
        WHERE  ft.file_path = ?
        ORDER  BY t.name
    """, (file_path,)).fetchall()
    return [dict(r) for r in rows]
 
 
# ════════════════════════════════════════════════════════════════════════
# CONFIG
# ════════════════════════════════════════════════════════════════════════
 
_config_cache = (None, None)   # (mtime_ns, içerik): tarama sırasında binlerce kez okunmasın

def load_config():
    global _config_cache
    default = {"watched_dirs":[],"excluded_dirs":[],"port":8090,"card_size":200}
    try:
        stamp = CONFIG_FILE.stat().st_mtime_ns
        if _config_cache[0] != stamp:
            with open(CONFIG_FILE) as f:
                _config_cache = (stamp, {**default, **json.load(f)})
        return dict(_config_cache[1])
    except Exception:
        return default
 
def save_config(cfg):
    with open(CONFIG_FILE,"w") as f:
        json.dump(cfg, f, indent=2, ensure_ascii=False)
 
# ════════════════════════════════════════════════════════════════════════
# TARAMA
# ════════════════════════════════════════════════════════════════════════
 
def file_type(path):
    ext = path.suffix.lower()
    if ext in VIDEO_EXT: return "video"
    if ext in IMAGE_EXT: return "image"
    if ext in AUDIO_EXT: return "audio"
    return "other"
 
def dir_fingerprint(root, excluded):
    h = hashlib.md5()
    try:
        for p in sorted(root.rglob("*")):
            if any(str(p).startswith(str(e)) for e in excluded): continue
            if p.is_file():
                h.update(f"{p}{p.stat().st_mtime}{p.stat().st_size}".encode())
    except Exception:
        pass
    return h.hexdigest()
 
def subtitle_files(folder):
    return [f for f in folder.iterdir() if f.suffix.lower() in SUBTITLE_EXT]

def find_subtitles(video, candidates=None):
    """candidates: klasörün altyazı dosyaları (tarama sırasında klasör başına bir kez listelenir)."""
    stem, subs = video.stem, []
    for f in subtitle_files(video.parent) if candidates is None else candidates:
        if f.stem.startswith(stem):
            subs.append({
                "name": f.name, "path": str(f),
                "ext":  f.suffix.lower(),
                "lang": _guess_lang(f.stem, stem),
            })
    return sorted(subs, key=lambda x: x["name"])
 
def _guess_lang(stem, video_stem):
    suffix = stem[len(video_stem):].strip("._- ").lower()
    lang_map = {
        "tr":"Türkçe","tur":"Türkçe",
        "en":"İngilizce","eng":"İngilizce",
        "de":"Almanca","deu":"Almanca",
        "fr":"Fransızca","fra":"Fransızca",
        "es":"İspanyolca","spa":"İspanyolca",
        "ar":"Arapça","ara":"Arapça",
        "ru":"Rusça","rus":"Rusça",
    }
    return lang_map.get(suffix, suffix.upper() if suffix else "Varsayılan")
 
def file_info(entry, ftype=None, subs=None):
    """Tek dosya için ağaç düğümü. scan_directory ve 'son' API'leri ortak kullanır."""
    ftype = ftype or file_type(entry)
    st = entry.stat()
    finfo = {
        "name":  entry.name, "path": str(entry),
        "type":  ftype,      "size": st.st_size,
        "mtime": st.st_mtime, "ext": entry.suffix.lower(),
    }
    if ftype == "video":
        jpg    = jpg_path_for(entry)
        sprite = sprite_path_for(entry)
        vtt    = vtt_path_for(entry)
        # Thumbnail yolları mutlak — BASE_DIR dışında olabilir
        finfo["thumb_jpg"]    = str(jpg)    if jpg.exists()    else None
        finfo["thumb_sprite"] = str(sprite) if sprite.exists() else None
        finfo["thumb_vtt"]    = str(vtt)    if vtt.exists()    else None
        finfo["subtitles"]    = find_subtitles(entry, subs)
    return finfo

def _is_visible_path(p):
    """Dosya izlenen klasörlerden birinin içinde mi ve hariç tutulanlarda değil mi?"""
    cfg = load_config()
    s = str(p)
    def inside(root):
        root = str(root).rstrip(os.sep)
        return s == root or s.startswith(root + os.sep)
    if not any(inside(d) for d in cfg.get("watched_dirs", [])): return False
    return not any(inside(e) for e in cfg.get("excluded_dirs", []))

def scan_directory(root, excluded_paths, rel_root=None):
    if rel_root is None: rel_root = root
    node = {
        "name": root.name, "path": str(root),
        "rel":  str(root.relative_to(rel_root.parent)),
        "type": "folder", "children": [], "files": []
    }
    try:
        entries = sorted(root.iterdir(), key=lambda p:(p.is_file(), p.name.lower()))
    except PermissionError:
        return node
    subs = [e for e in entries if e.suffix.lower() in SUBTITLE_EXT]
    for entry in entries:
        if entry in excluded_paths or str(entry) in {str(e) for e in excluded_paths}: continue
        if entry.name.startswith("."): continue
        if entry.name == THUMB_DIRNAME: continue  # gizli thumbnail klasörünü atla
        if entry.is_dir():
            node["children"].append(scan_directory(entry, excluded_paths, rel_root))
        elif entry.is_file():
            ftype = file_type(entry)
            if ftype == "other": continue
            finfo = file_info(entry, ftype, subs)
            node["files"].append(finfo)
    return node
 
def build_tree():
    cfg = load_config()
    excluded = {Path(e) for e in cfg.get("excluded_dirs",[])}
    tree = []
    for d in cfg.get("watched_dirs",[]):
        p = Path(d)
        if p.exists() and p.is_dir():
            tree.append(scan_directory(p, excluded))
    return tree
 
# ════════════════════════════════════════════════════════════════════════
# ÖNBELLEK
# ════════════════════════════════════════════════════════════════════════
 
def load_cache():
    if CACHE_FILE.exists():
        try:
            with open(CACHE_FILE) as f: return json.load(f)
        except Exception: pass
    return {}
 
def save_cache(data):
    with open(CACHE_FILE,"w") as f: json.dump(data, f, ensure_ascii=False)
 
def get_tree_cached():
    cfg      = load_config()
    cache    = load_cache()
    excluded = {Path(e) for e in cfg.get("excluded_dirs",[])}
    fp = ""
    for d in cfg.get("watched_dirs",[]):
        p = Path(d)
        if p.exists(): fp += dir_fingerprint(p, excluded)
    if cache.get("fingerprint") == fp and "tree" in cache:
        return cache["tree"]
    tree = build_tree()
    save_cache({"fingerprint": fp, "tree": tree, "ts": time.time()})
    return tree
 
# ════════════════════════════════════════════════════════════════════════
# THUMBNAIL YOLLARI — Video başına dinamik .thumbnails klasörü
# ════════════════════════════════════════════════════════════════════════
 
def _thumb_dir_for(video: Path) -> Path:
    """Video'nun ait olduğu watched_dir içindeki .thumbnails klasörünü döndürür."""
    cfg     = load_config()
    video_s = str(video)
    for d in cfg.get("watched_dirs", []):
        if video_s.startswith(d):
            td = Path(d) / THUMB_DIRNAME
            td.mkdir(exist_ok=True)
            return td
    # Fallback: video'nun kendi klasöründe
    td = video.parent / THUMB_DIRNAME
    td.mkdir(exist_ok=True)
    return td
 
def _thumb_hash(video: Path) -> str:
    return hashlib.md5(str(video).encode()).hexdigest()
 
def jpg_path_for(video: Path) -> Path:
    return _thumb_dir_for(video) / f"{_thumb_hash(video)}.jpg"
 
def sprite_path_for(video: Path) -> Path:
    return _thumb_dir_for(video) / f"{_thumb_hash(video)}.sprite.jpg"
 
def vtt_path_for(video: Path) -> Path:
    return _thumb_dir_for(video) / f"{_thumb_hash(video)}.vtt"
 
def _get_duration(video: Path) -> float:
    try:
        r = subprocess.run([
            "ffprobe", "-v", "error",
            "-show_entries", "format=duration",
            "-of", "default=noprint_wrappers=1:nokey=1",
            str(video)
        ], capture_output=True, text=True, timeout=15)
        return float(r.stdout.strip() or "0")
    except Exception:
        return 0.0
 
# ════════════════════════════════════════════════════════════════════════
# THUMBNAIL ÜRETİMİ — JPG önizleme + Sprite Sheet + VTT
# ════════════════════════════════════════════════════════════════════════
 
def generate_thumbs(video: Path, force: bool = False) -> bool:
    """
    Bir video için şunları üretir:
      1. .jpg      — kart önizleme resmi (tek kare)
      2. .sprite.jpg — 30 kare yan yana sprite sheet
      3. .vtt      — Vidstack için WebVTT zamanlama dosyası
    """
    jpg_out    = jpg_path_for(video)
    sprite_out = sprite_path_for(video)
    vtt_out    = vtt_path_for(video)
 
    if jpg_out.exists() and sprite_out.exists() and vtt_out.exists() and not force:
        return True
 
    duration = _get_duration(video)
    if duration <= 0:
        print(f"[THUMB] Süre alınamadı: {video.name}")
        return False
 
    try:
        # 1. JPG kart önizlemesi
        if not jpg_out.exists() or force:
            start = max(0, duration * 0.3)
            subprocess.run([
                "ffmpeg", "-y", "-ss", str(start),
                "-i", str(video),
                "-frames:v", "1",
                "-vf", f"scale={JPG_W}:-1",
                str(jpg_out)
            ], capture_output=True, timeout=30)
 
        # 2. Sprite sheet (30 kare, tek satır)
        if not sprite_out.exists() or force:
            fps_val = SPRITE_FRAMES / duration
            vf = (
                f"fps={fps_val:.6f},"
                f"scale={SPRITE_W}:{SPRITE_H}:force_original_aspect_ratio=decrease,"
                f"pad={SPRITE_W}:{SPRITE_H}:(ow-iw)/2:(oh-ih)/2,"
                f"tile={SPRITE_FRAMES}x1"
            )
            subprocess.run([
                "ffmpeg", "-y",
                "-i", str(video),
                "-vf", vf,
                "-frames:v", "1",
                "-q:v", "3",
                str(sprite_out)
            ], capture_output=True, timeout=120)
 
        # 3. VTT dosyası
        if not vtt_out.exists() or force:
            _generate_vtt(vtt_out, sprite_out, duration)
 
        return sprite_out.exists() and jpg_out.exists()
 
    except Exception as e:
        print(f"[THUMB] Hata: {video.name} → {e}")
        return False
 
 
def _fmt_vtt_time(s: float) -> str:
    h  = int(s // 3600)
    m  = int((s % 3600) // 60)
    se = s % 60
    return f"{h:02d}:{m:02d}:{se:06.3f}"
 
 
def _generate_vtt(vtt_out: Path, sprite_out: Path, duration: float):
    """Sprite sheet için WebVTT dosyası üretir (Vidstack uyumlu)."""
    interval   = duration / SPRITE_FRAMES
    #sprite_url = f"/thumb-sprite?path={sprite_out}"
    sprite_url = f"/thumb-file?path={sprite_out}"
   # sprite_url = f"/media?path={sprite_out}"
    lines      = ["WEBVTT", ""]
 
    for i in range(SPRITE_FRAMES):
        t_start = i * interval
        t_end   = min((i + 1) * interval, duration)
        x_off   = i * SPRITE_W
        lines.append(f"{_fmt_vtt_time(t_start)} --> {_fmt_vtt_time(t_end)}")
        lines.append(f"{sprite_url}#xywh={x_off},0,{SPRITE_W},{SPRITE_H}")
        lines.append("")
 
    vtt_out.write_text("\n".join(lines), encoding="utf-8")
 
 
def generate_thumbs_bg(video: Path):
    threading.Thread(target=generate_thumbs, args=(video,), daemon=True).start()
 
 
def collect_all_videos():
    cfg      = load_config()
    excluded = {Path(e) for e in cfg.get("excluded_dirs", [])}
    videos   = []
    for d in cfg.get("watched_dirs", []):
        root = Path(d)
        if not root.exists(): continue
        for p in root.rglob("*"):
            if not p.is_file(): continue
            if p.suffix.lower() not in VIDEO_EXT: continue
            if any(str(p).startswith(str(e)) for e in excluded): continue
            if THUMB_DIRNAME in p.parts: continue
            videos.append(p)
    return videos
 
 
def run_bulk_thumb_queue(videos: list, delete_first: bool = False):
    global gif_queue_state
    with gif_queue_lock:
        if gif_queue_state["running"]:
            return
        gif_queue_state.update({
            "running": True, "total": len(videos),
            "done": 0, "current": "", "errors": 0
        })
 
    def worker():
        for v in videos:
            with gif_queue_lock:
                gif_queue_state["current"] = v.name
            if delete_first:
                for p in [jpg_path_for(v), sprite_path_for(v), vtt_path_for(v)]:
                    try:
                        if p.exists(): p.unlink()
                    except Exception:
                        pass
            ok = generate_thumbs(v, force=delete_first)
            with gif_queue_lock:
                gif_queue_state["done"] += 1
                if not ok: gif_queue_state["errors"] += 1
        with gif_queue_lock:
            gif_queue_state["running"] = False
            gif_queue_state["current"] = ""
 
    threading.Thread(target=worker, daemon=True).start()
 
run_bulk_gif_queue = run_bulk_thumb_queue  # Geriye dönük uyumluluk
 
# ════════════════════════════════════════════════════════════════════════
# FORMAT DÖNÜŞÜMÜ
# ════════════════════════════════════════════════════════════════════════
 
def _get_video_codec(video: Path) -> str:
    """ffprobe ile video codec adını döndürür."""
    try:
        r = subprocess.run([
            "ffprobe", "-v", "error",
            "-select_streams", "v:0",
            "-show_entries", "stream=codec_name",
            "-of", "default=noprint_wrappers=1:nokey=1",
            str(video)
        ], capture_output=True, text=True, timeout=10)
        return r.stdout.strip().lower()
    except Exception:
        return ""
 
def _get_audio_codec(video: Path) -> str:
    """ffprobe ile ses codec adını döndürür."""
    try:
        r = subprocess.run([
            "ffprobe", "-v", "error",
            "-select_streams", "a:0",
            "-show_entries", "stream=codec_name",
            "-of", "default=noprint_wrappers=1:nokey=1",
            str(video)
        ], capture_output=True, text=True, timeout=10)
        return r.stdout.strip().lower()
    except Exception:
        return ""
 
def _collect_vob_group(vob: Path) -> list:
    """
    DVD VOB dosyalarını toplar.
    VTS_01_1.VOB, VTS_01_2.VOB, ... → sıralı liste döndürür.
    """
    stem  = vob.stem   # örn: VTS_01_1
    parts = stem.rsplit("_", 1)
    if len(parts) != 2: return [vob]
    prefix = parts[0]  # örn: VTS_01
 
    siblings = sorted([
        p for p in vob.parent.iterdir()
        if p.suffix.upper() == ".VOB"
        and p.stem.startswith(prefix)
        and "_0." not in p.name  # VTS_01_0.VOB menü dosyası — atla
    ])
    return siblings if siblings else [vob]
 
def _convert_output_path(video: Path) -> Path:
    """Dönüştürülmüş dosya yolunu döndürür: film.avi → film_converted.mp4"""
    return video.parent / f"{video.stem}_converted.mp4"
 
def _convert_video(video: Path) -> bool:
    """
    Akıllı dönüşüm:
    - VOB → tüm parçaları birleştir + transcode
    - H.264 video + AC3/sorunlu ses → sadece ses dönüştür (hızlı)
    - Diğerleri → tam transcode (H.264 + AAC)
    """
    output = _convert_output_path(video)
    ext    = video.suffix.lower()
 
    with convert_lock:
        convert_jobs[str(video)] = {"status": "running", "progress": 0, "output": str(output)}
 
    def update_progress(pct: int):
        with convert_lock:
            if str(video) in convert_jobs:
                convert_jobs[str(video)]["progress"] = pct
 
    try:
        if ext == ".vob":
            # VOB: tüm parçaları birleştir
            vob_files = _collect_vob_group(video)
            if len(vob_files) > 1:
                # concat demuxer için dosya listesi oluştur
                concat_list = video.parent / f".concat_{video.stem}.txt"
                concat_list.write_text(
                    "\n".join(f"file '{v}'" for v in vob_files),
                    encoding="utf-8"
                )
                cmd = [
                    "ffmpeg", "-y",
                    "-f", "concat", "-safe", "0",
                    "-i", str(concat_list),
                    "-c:v", "libx264", "-preset", "fast", "-crf", "20",
                    "-c:a", "aac", "-b:a", "192k",
                    "-movflags", "+faststart",
                    str(output)
                ]
            else:
                cmd = [
                    "ffmpeg", "-y", "-i", str(video),
                    "-c:v", "libx264", "-preset", "fast", "-crf", "20",
                    "-c:a", "aac", "-b:a", "192k",
                    "-movflags", "+faststart",
                    str(output)
                ]
        else:
            video_codec = _get_video_codec(video)
            audio_codec = _get_audio_codec(video)
 
            # H.264 video + sadece ses sorunluysa → -c:v copy
            BROWSER_SAFE_VIDEO = {"h264", "hevc", "h265", "vp8", "vp9", "av1"}
            BROWSER_SAFE_AUDIO = {"aac", "mp3", "opus", "vorbis", "flac"}
 
            video_ok = video_codec in BROWSER_SAFE_VIDEO
            audio_ok = audio_codec in BROWSER_SAFE_AUDIO
 
            if video_ok and audio_ok and ext in {".mkv", ".mov"}:
                # Sadece container değişimi (remux) — çok hızlı
                cmd = [
                    "ffmpeg", "-y", "-i", str(video),
                    "-c", "copy",
                    "-movflags", "+faststart",
                    str(output)
                ]
            elif video_ok and not audio_ok:
                # Video iyi, ses sorunlu (AC3, DTS vs) → sadece ses dönüştür
                cmd = [
                    "ffmpeg", "-y", "-i", str(video),
                    "-c:v", "copy",
                    "-c:a", "aac", "-b:a", "192k",
                    "-movflags", "+faststart",
                    str(output)
                ]
            else:
                # Tam transcode
                cmd = [
                    "ffmpeg", "-y", "-i", str(video),
                    "-c:v", "libx264", "-preset", "fast", "-crf", "20",
                    "-c:a", "aac", "-b:a", "192k",
                    "-movflags", "+faststart",
                    str(output)
                ]
 
        # ffmpeg'i çalıştır ve ilerlemeyi izle
        duration = _get_duration(video)
        process  = subprocess.Popen(
            cmd + ["-progress", "pipe:1", "-nostats"],
            stdout=subprocess.PIPE, stderr=subprocess.PIPE,
            text=True, bufsize=1
        )
        with convert_lock:
            convert_procs[str(video)] = process
 
        for line in process.stdout:
            line = line.strip()
            if line.startswith("out_time_ms="):
                try:
                    ms  = int(line.split("=")[1])
                    pct = min(99, int((ms / 1_000_000) / duration * 100)) if duration else 0
                    update_progress(pct)
                except Exception:
                    pass
 
        process.wait()
        with convert_lock:
            convert_procs.pop(str(video), None)
 
        # concat temp dosyasını temizle
        concat_tmp = video.parent / f".concat_{video.stem}.txt"
        if concat_tmp.exists():
            try: concat_tmp.unlink()
            except: pass
 
        if process.returncode == 0 and output.exists():
            with convert_lock:
                convert_jobs[str(video)] = {
                    "status":      "done",
                    "progress":    100,
                    "output":      str(output),
                    "output_name": output.name,
                }
            # Cache'i geçersiz kıl — yeni dosya taramada görünsün
            if CACHE_FILE.exists():
                try: CACHE_FILE.unlink()
                except: pass
            return True
        else:
            err = process.stderr.read() if process.stderr else "Bilinmeyen hata"
            with convert_lock:
                convert_jobs[str(video)] = {
                    "status": "error", "progress": 0,
                    "error": err[-200:] if err else "ffmpeg hatası",
                }
            return False
 
    except Exception as e:
        with convert_lock:
            convert_jobs[str(video)] = {"status": "error", "progress": 0, "error": str(e)}
        return False
 
 
def _convert_video_bg(video: Path):
    """Dönüşümü arka planda başlatır."""
    threading.Thread(target=_convert_video, args=(video,), daemon=True).start()
 
# ════════════════════════════════════════════════════════════════════════
# ALTYAZI
# ════════════════════════════════════════════════════════════════════════
 
def _srt_to_vtt(srt):
    import re
    return "WEBVTT\n\n" + re.sub(r"(\d{2}:\d{2}:\d{2}),(\d{3})", r"\1.\2", srt)
 
def _ass_to_vtt(ass):
    import re
    lines = ["WEBVTT\n"]
    for m in re.finditer(
        r"Dialogue:[^,]*,(\d+:\d+:\d+\.\d+),(\d+:\d+:\d+\.\d+),[^,]*,[^,]*,[^,]*,[^,]*,[^,]*,[^,]*,(.*)",
        ass
    ):
        start, end, text = m.group(1), m.group(2), m.group(3)
        def fmt(t):
            h,mn,s = t.split(":")
            s = s.replace(".","")
            return f"{int(h):02d}:{mn}:{s[:2]}.{s[2:]}0"
        text = re.sub(r"\{[^}]*\}","",text).replace("\\N","\n")
        lines.append(f"{fmt(start)} --> {fmt(end)}\n{text}\n")
    return "\n".join(lines)
 
# ════════════════════════════════════════════════════════════════════════
# API ROTALARI — Mevcut
# ════════════════════════════════════════════════════════════════════════
 
@app.route("/")
def index():
    return send_from_directory(STATIC_DIR, "index.html")
 
@app.route("/static/<path:filename>")
def static_files(filename):
    return send_from_directory(STATIC_DIR, filename)
 
@app.route("/api/tree")
def api_tree():
    force = request.args.get("force","0") == "1"
    if force:
        tree = build_tree()
        cfg  = load_config()
        excluded = {Path(e) for e in cfg.get("excluded_dirs",[])}
        fp = ""
        for d in cfg.get("watched_dirs",[]):
            p = Path(d)
            if p.exists(): fp += dir_fingerprint(p, excluded)
        save_cache({"fingerprint": fp, "tree": tree, "ts": time.time()})
    else:
        tree = get_tree_cached()
    # Bağlı olmayan / silinmiş izlenen klasörler (harici disk takılı değil vb.)
    cfg = load_config()
    unavailable = []
    for d in cfg.get("watched_dirs", []):
        try:
            if not Path(d).is_dir(): unavailable.append(d)
        except OSError:
            unavailable.append(d)
    return jsonify({"tree": tree, "unavailable": unavailable})
 
@app.route("/api/config", methods=["GET"])
def api_config_get():
    return jsonify(load_config())
 
@app.route("/api/config", methods=["POST"])
def api_config_set():
    data = request.get_json()
    cfg  = load_config()
    for k in ("watched_dirs","excluded_dirs","card_size"):
        if k in data: cfg[k] = data[k]
    save_config(cfg)
    if CACHE_FILE.exists(): CACHE_FILE.unlink()
    return jsonify({"ok": True})
 
@app.route("/api/search")
def api_search():
    q = request.args.get("q","").lower().strip()
    if not q: return jsonify({"results":[]})
    tree, results = get_tree_cached(), []
    def search_node(node):
        for f in node.get("files",[]):
            if q in f["name"].lower():
                results.append({**f,"folder":node["name"],"folder_path":node["path"]})
        for child in node.get("children",[]):
            search_node(child)
    for root_node in tree: search_node(root_node)
    return jsonify({"results": results[:200]})
 
# ── Thumbnail API ─────────────────────────────────────────────────────────
 
@app.route("/api/thumb", methods=["POST"])
def api_thumb():
    data = request.get_json()
    path = data.get("path","")
    p    = Path(path)
    if not p.exists() or file_type(p) != "video":
        return jsonify({"ok":False,"error":"Geçersiz dosya"}), 400
    generate_thumbs_bg(p)
    return jsonify({
        "ok":    True,
        "jpg":   str(jpg_path_for(p)),
        "sprite":str(sprite_path_for(p)),
        "vtt":   str(vtt_path_for(p)),
    })
 
@app.route("/api/thumb/bulk", methods=["POST"])
def api_thumb_bulk():
    with gif_queue_lock:
        if gif_queue_state["running"]:
            return jsonify({"ok":False,"error":"Zaten çalışıyor"}), 400
    videos = collect_all_videos()
    run_bulk_thumb_queue(videos, delete_first=False)
    return jsonify({"ok":True,"total":len(videos)})
 
@app.route("/api/thumb/progress")
def api_thumb_progress():
    with gif_queue_lock:
        return jsonify(dict(gif_queue_state))
 
@app.route("/api/thumb/delete", methods=["POST"])
def api_thumb_delete():
    data  = request.get_json() or {}
    path  = data.get("path")
    count = 0
    if path:
        p = Path(path)
        for thumb in [jpg_path_for(p), sprite_path_for(p), vtt_path_for(p)]:
            if thumb.exists():
                thumb.unlink(); count += 1
        return jsonify({"ok":True,"deleted":count})
    # Tüm watched_dir'lerdeki .thumbnails klasörlerini temizle
    cfg = load_config()
    for d in cfg.get("watched_dirs", []):
        td = Path(d) / THUMB_DIRNAME
        if td.exists():
            for f in td.iterdir():
                if f.is_file():
                    f.unlink(); count += 1
    return jsonify({"ok":True,"deleted":count})
 
@app.route("/api/thumb/delete-and-rebuild", methods=["POST"])
def api_thumb_delete_rebuild():
    with gif_queue_lock:
        if gif_queue_state["running"]:
            return jsonify({"ok":False,"error":"Zaten çalışıyor"}), 400
    videos = collect_all_videos()
    run_bulk_thumb_queue(videos, delete_first=True)
    return jsonify({"ok":True,"total":len(videos)})
 
@app.route("/api/thumb/missing", methods=["POST"])
def api_thumb_missing():
    """
    Thumbnail'ı eksik olan videoları tespit edip kuyruğa alır.
    JPG, sprite veya VTT'si olmayan her video işlenir.
    Mevcutlara dokunmaz (force=False).
    """
    with gif_queue_lock:
        if gif_queue_state["running"]:
            return jsonify({"ok":False,"error":"Zaten çalışıyor"}), 400
 
    all_videos = collect_all_videos()
    missing = [
        v for v in all_videos
        if not jpg_path_for(v).exists()
        or not sprite_path_for(v).exists()
        or not vtt_path_for(v).exists()
    ]
 
    if not missing:
        return jsonify({"ok":True,"total":0,"message":"Eksik thumbnail yok"})
 
    run_bulk_thumb_queue(missing, delete_first=False)
    return jsonify({"ok":True,"total":len(missing),"all":len(all_videos)})
 
 
@app.route("/api/thumb/clean-orphans", methods=["POST"])
def api_thumb_clean_orphans():
    """
    Artık var olmayan videolara ait thumbnail dosyalarını siler.
    Mevcut video hash'leri ile .thumbnails klasörlerini karşılaştırır.
    """
    all_videos  = collect_all_videos()
    valid_hashes = {_thumb_hash(v) for v in all_videos}
 
    cfg   = load_config()
    count = 0
    freed = 0  # byte
 
    for d in cfg.get("watched_dirs", []):
        td = Path(d) / THUMB_DIRNAME
        if not td.exists():
            continue
        for f in td.iterdir():
            if not f.is_file():
                continue
            # Dosya adı: <hash>.jpg | <hash>.sprite.jpg | <hash>.vtt
            stem = f.name.split('.')[0]   # ilk nokta öncesi = hash
            if stem not in valid_hashes:
                try:
                    freed += f.stat().st_size
                    f.unlink()
                    count += 1
                except Exception:
                    pass
 
    freed_mb = round(freed / 1048576, 1)
    return jsonify({"ok":True,"deleted":count,"freed_mb":freed_mb})
 
 
@app.route("/api/convert", methods=["POST"])
def api_convert():
    """
    Bir video dosyasını MP4'e dönüştür.
    Body: { "path": "/tam/yol/film.avi" }
    """
    data = request.get_json()
    path = data.get("path", "").strip()
    p    = Path(path)
 
    if not p.exists() or file_type(p) != "video":
        return jsonify({"ok": False, "error": "Geçersiz dosya"}), 400
 
    ext = p.suffix.lower()
    if ext not in CONVERT_FORMATS and ext != ".mp4":
        return jsonify({"ok": False, "error": "Bu format dönüşüm gerektirmiyor"}), 400
 
    # MP4 ise sadece AC3 sesi olanlar dönüştürülür
    if ext == ".mp4":
        audio_codec = _get_audio_codec(p)
        SAFE_AUDIO  = {"aac", "mp3", "opus", "vorbis", "flac"}
        if audio_codec in SAFE_AUDIO:
            return jsonify({"ok": False, "error": "Bu MP4 zaten tarayıcı uyumlu"}), 400
 
    # Zaten dönüştürülmüş mü?
    output = _convert_output_path(p)
    if output.exists():
        return jsonify({"ok": True, "status": "already_done", "output": str(output)})
 
    # Zaten çalışıyor mu?
    with convert_lock:
        job = convert_jobs.get(str(p))
        if job and job["status"] == "running":
            return jsonify({"ok": True, "status": "already_running"})
 
    _convert_video_bg(p)
    return jsonify({"ok": True, "status": "started"})
 
 
@app.route("/api/convert/status")
def api_convert_status():
    """
    Dönüşüm durumunu sorgula.
    Query: ?path=/tam/yol/film.avi
    """
    path = request.args.get("path", "").strip()
    if not path:
        return jsonify({"ok": False, "error": "path zorunlu"}), 400
 
    p      = Path(path)
    output = _convert_output_path(p)
 
    # Tamamlanmış ama convert_jobs'ta yoksa disk kontrolü
    if output.exists():
        with convert_lock:
            job = convert_jobs.get(str(p), {})
        return jsonify({
            "ok":         True,
            "status":     job.get("status", "done"),
            "progress":   job.get("progress", 100),
            "output":     str(output),
            "output_name":output.name,
        })
 
    with convert_lock:
        job = convert_jobs.get(str(p))
 
    if not job:
        return jsonify({"ok": True, "status": "not_started", "progress": 0})
 
    return jsonify({
        "ok":       True,
        "status":   job["status"],
        "progress": job.get("progress", 0),
        "error":    job.get("error", ""),
        "output_name": Path(job.get("output", "")).name,
    })
 
 
@app.route("/api/convert/clean", methods=["POST"])
def api_convert_clean():
    """
    Dönüştürülmüş dosyaları sil (orijinaller korunur).
    """
    cfg   = load_config()
    count = 0
    freed = 0
 
    for d in cfg.get("watched_dirs", []):
        root = Path(d)
        if not root.exists(): continue
        for p in root.rglob("*_converted.mp4"):
            try:
                freed += p.stat().st_size
                p.unlink()
                count += 1
            except Exception:
                pass
 
    if CACHE_FILE.exists():
        try: CACHE_FILE.unlink()
        except: pass
 
    return jsonify({"ok": True, "deleted": count, "freed_mb": round(freed / 1048576, 1)})
 
 
@app.route("/api/open-folder", methods=["POST"])
def api_open_folder():
    data = request.get_json()
    path = data.get("path","")
    p    = Path(path)
    if not p.exists():
        return jsonify({"ok":False,"error":"Klasör bulunamadı"}), 404
    try:
        subprocess.Popen(["xdg-open", str(p)])
        return jsonify({"ok":True})
    except Exception as e:
        return jsonify({"ok":False,"error":str(e)}), 500
 
@app.route("/media")
def serve_media():
    path = request.args.get("path","")
    p    = Path(path)
    if not p.exists() or not p.is_file(): abort(404)
    cfg     = load_config()
    allowed = [Path(d) for d in cfg.get("watched_dirs",[])]
    if not any(str(p).startswith(str(a)) for a in allowed): abort(403)
    mime, _ = mimetypes.guess_type(str(p))
    return send_file(p, mimetype=mime or "application/octet-stream", conditional=True)
 
@app.route("/subtitle")
def serve_subtitle():
    path = request.args.get("path","")
    p    = Path(path)
    if not p.exists() or not p.is_file(): abort(404)
    cfg     = load_config()
    allowed = [Path(d) for d in cfg.get("watched_dirs",[])]
    if not any(str(p).startswith(str(a)) for a in allowed): abort(403)
    ext = p.suffix.lower()
    if ext == ".srt":
        return Response(_srt_to_vtt(p.read_text(errors="replace")), mimetype="text/vtt; charset=utf-8")
    elif ext in {".ass",".ssa"}:
        return Response(_ass_to_vtt(p.read_text(errors="replace")), mimetype="text/vtt; charset=utf-8")
    return send_file(p, mimetype="text/vtt")
 
@app.route("/thumb-sprite")
def serve_thumb_sprite():
    """Sprite sheet veya herhangi bir thumbnail dosyasını servis et."""
    path = request.args.get("path", "")
    p    = Path(path)
    if not p.exists() or not p.is_file(): abort(404)
    # Güvenlik: sadece .thumbnails klasörlerinden servis et
    if THUMB_DIRNAME not in p.parts: abort(403)
    mime, _ = mimetypes.guess_type(str(p))
    return send_file(p, mimetype=mime or "image/jpeg")
 
@app.route("/thumb-file")
def serve_thumb_file():
    """JPG thumbnail dosyasını servis et (kart önizlemeleri için)."""
    path = request.args.get("path", "")
    p    = Path(path)
    if not p.exists() or not p.is_file(): abort(404)
    if THUMB_DIRNAME not in p.parts: abort(403)
    return send_file(p, mimetype="image/jpeg")
 
@app.route("/thumb-vtt")
def serve_thumb_vtt():
    """VTT dosyasını servis et (Vidstack timeline preview için)."""
    path = request.args.get("path", "")
    p    = Path(path)
    if not p.exists() or not p.is_file(): abort(404)
    if THUMB_DIRNAME not in p.parts: abort(403)
    content = p.read_text(encoding="utf-8")
    return Response(content, mimetype="text/vtt; charset=utf-8")
 
# ════════════════════════════════════════════════════════════════════════
# API ROTALARI — Etiket (Tag) Sistemi
# ════════════════════════════════════════════════════════════════════════
 
@app.route("/api/tags", methods=["GET"])
def api_tags_list():
    """Tüm tag'leri listele."""
    with get_db() as db:
        rows = db.execute("SELECT * FROM tags ORDER BY name").fetchall()
    return jsonify([dict(r) for r in rows])
 
 
@app.route("/api/file-tags", methods=["GET"])
def api_file_tags():
    """Tüm dosya-etiket bağları tek istekte: {"files": {yol: [etiket_id, ...]}}."""
    with get_db() as db:
        rows = db.execute("SELECT file_path, tag_id FROM file_tags").fetchall()
    files = {}
    for r in rows:
        files.setdefault(r["file_path"], []).append(r["tag_id"])
    return jsonify({"files": files})


@app.route("/api/tags", methods=["POST"])
def api_tags_add():
    """
    Bir dosyaya tag ekle. Yeni tag ise oluşturur.
    Body: { "file_path": "...", "name": "...", "color": "#hex" (opsiyonel) }
    """
    data      = request.get_json()
    file_path = data.get("file_path","").strip()
    name      = data.get("name","").strip()
    color     = data.get("color", None)
 
    if not file_path or not name:
        return jsonify({"ok":False,"error":"file_path ve name zorunlu"}), 400
 
    with get_db() as db:
        tag = get_or_create_tag(db, name, color)
        db.execute(
            "INSERT OR IGNORE INTO file_tags (file_path, tag_id) VALUES (?,?)",
            (file_path, tag["id"])
        )
        tags = tags_for_file(db, file_path)
 
    return jsonify({"ok": True, "tag": tag, "file_tags": tags})
 
 
@app.route("/api/tags/remove", methods=["POST"])
def api_tags_remove():
    """
    Bir dosyadan tag kaldır.
    Body: { "file_path": "...", "tag_id": 5 }
    """
    data      = request.get_json()
    file_path = data.get("file_path","").strip()
    tag_id    = data.get("tag_id")
 
    if not file_path or tag_id is None:
        return jsonify({"ok":False,"error":"file_path ve tag_id zorunlu"}), 400
 
    with get_db() as db:
        db.execute(
            "DELETE FROM file_tags WHERE file_path=? AND tag_id=?",
            (file_path, tag_id)
        )
        tags = tags_for_file(db, file_path)
 
    return jsonify({"ok": True, "file_tags": tags})
 
 
@app.route("/api/tags/update", methods=["POST"])
def api_tags_update():
    """
    Tag'in adını veya rengini güncelle.
    Body: { "id": 5, "name": "...", "color": "#hex" }
    """
    data  = request.get_json()
    tag_id = data.get("id")
    if tag_id is None:
        return jsonify({"ok":False,"error":"id zorunlu"}), 400
 
    with get_db() as db:
        if "name" in data:
            db.execute("UPDATE tags SET name=? WHERE id=?", (data["name"].strip(), tag_id))
        if "color" in data:
            db.execute("UPDATE tags SET color=? WHERE id=?", (data["color"], tag_id))
        row = db.execute("SELECT * FROM tags WHERE id=?", (tag_id,)).fetchone()
 
    return jsonify({"ok": True, "tag": dict(row) if row else None})
 
 
@app.route("/api/tags/delete", methods=["POST"])
def api_tags_delete():
    """
    Tag'i tamamen sil (tüm dosya bağlantıları da silinir).
    Body: { "id": 5 }
    """
    data   = request.get_json()
    tag_id = data.get("id")
    if tag_id is None:
        return jsonify({"ok":False,"error":"id zorunlu"}), 400
 
    with get_db() as db:
        db.execute("DELETE FROM tags WHERE id=?", (tag_id,))
 
    return jsonify({"ok": True})
 
 
@app.route("/api/media/tags", methods=["GET"])
def api_media_tags():
    """
    Bir dosyanın tag'lerini getir.
    Query: ?path=...
    """
    file_path = request.args.get("path","").strip()
    if not file_path:
        return jsonify({"ok":False,"error":"path zorunlu"}), 400
 
    with get_db() as db:
        tags = tags_for_file(db, file_path)
 
    return jsonify({"ok": True, "tags": tags})
 
 
@app.route("/api/media/by-tag", methods=["GET"])
def api_media_by_tag():
    """
    Belirli tag'lere sahip dosya yollarını getir.
    Query: ?tag_id=3  veya  ?tag_id=3&tag_id=7 (AND mantığı)
    """
    tag_ids = request.args.getlist("tag_id", type=int)
    if not tag_ids:
        return jsonify({"ok":False,"error":"en az bir tag_id gerekli"}), 400
 
    with get_db() as db:
        placeholders = ",".join("?" * len(tag_ids))
        rows = db.execute(f"""
            SELECT   file_path, COUNT(*) as match_count
            FROM     file_tags
            WHERE    tag_id IN ({placeholders})
            GROUP BY file_path
            HAVING   match_count = ?
        """, (*tag_ids, len(tag_ids))).fetchall()
 
    return jsonify({"ok": True, "paths": [r["file_path"] for r in rows]})
 
 
# ════════════════════════════════════════════════════════════════════════
# API ROTALARI — Favoriler
# ════════════════════════════════════════════════════════════════════════
 
@app.route("/api/favorites", methods=["GET"])
def api_favorites_list():
    """Tüm favorileri listele."""
    with get_db() as db:
        rows = db.execute(
            "SELECT file_path, added_at FROM favorites ORDER BY added_at DESC"
        ).fetchall()
    return jsonify({"ok": True, "favorites": [r["file_path"] for r in rows]})
 
 
@app.route("/api/favorite", methods=["POST"])
def api_favorite_toggle():
    """
    Favori ekle/kaldır (toggle).
    Body: { "file_path": "..." }
    Döner: { "ok": true, "favorited": true/false }
    """
    data      = request.get_json()
    file_path = data.get("file_path","").strip()
    if not file_path:
        return jsonify({"ok":False,"error":"file_path zorunlu"}), 400
 
    with get_db() as db:
        exists = db.execute(
            "SELECT 1 FROM favorites WHERE file_path=?", (file_path,)
        ).fetchone()
        if exists:
            db.execute("DELETE FROM favorites WHERE file_path=?", (file_path,))
            favorited = False
        else:
            db.execute(
                "INSERT INTO favorites (file_path, added_at) VALUES (?,?)",
                (file_path, int(time.time()))
            )
            favorited = True
 
    return jsonify({"ok": True, "favorited": favorited})
 
 
@app.route("/api/favorite/status", methods=["GET"])
def api_favorite_status():
    """
    Bir dosyanın favori durumunu sorgula.
    Query: ?path=...
    """
    file_path = request.args.get("path","").strip()
    with get_db() as db:
        exists = db.execute(
            "SELECT 1 FROM favorites WHERE file_path=?", (file_path,)
        ).fetchone()
    return jsonify({"ok": True, "favorited": bool(exists)})
 
 
# ════════════════════════════════════════════════════════════════════════
# API ROTALARI — İzleme Geçmişi (Resume)
# ════════════════════════════════════════════════════════════════════════
 
@app.route("/api/watch/position", methods=["POST"])
def api_watch_save():
    """
    Oynatma pozisyonunu kaydet.
    Body: { "file_path": "...", "position": 123.4, "duration": 3600.0 }
    """
    data      = request.get_json()
    file_path = data.get("file_path","").strip()
    position  = float(data.get("position", 0))
    duration  = float(data.get("duration", 0))
 
    if not file_path:
        return jsonify({"ok":False,"error":"file_path zorunlu"}), 400
 
    # Videonun sonuna yakınsa (>%95) pozisyonu sıfırla
    if duration > 0 and position / duration > 0.95:
        position = 0
 
    with get_db() as db:
        db.execute("""
            INSERT INTO watch_history (file_path, position, duration, updated_at)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(file_path) DO UPDATE SET
                position   = excluded.position,
                duration   = excluded.duration,
                updated_at = excluded.updated_at
        """, (file_path, position, duration, int(time.time())))
 
    return jsonify({"ok": True})
 
 
@app.route("/api/watch/position", methods=["GET"])
def api_watch_get():
    """
    Kaydedilmiş pozisyonu getir.
    Query: ?path=...
    """
    file_path = request.args.get("path","").strip()
    with get_db() as db:
        row = db.execute(
            "SELECT position, duration FROM watch_history WHERE file_path=?",
            (file_path,)
        ).fetchone()
    if row:
        return jsonify({"ok": True, "position": row["position"], "duration": row["duration"]})
    return jsonify({"ok": True, "position": 0, "duration": 0})
 
 
@app.route("/api/watch/recent", methods=["GET"])
def api_watch_recent():
    """
    Son izlenenler (en yeni başta). Ağaçtaki dosya düğümüyle aynı alanlar +
    position, duration, progress (0-1), updated_at, folder.
    Query: ?limit=24 (en çok 100)
    """
    try:    limit = max(1, min(int(request.args.get("limit", 24)), 100))
    except ValueError: limit = 24
    with get_db() as db:
        rows = db.execute(
            "SELECT file_path, position, duration, updated_at FROM watch_history "
            "WHERE updated_at > 0 ORDER BY updated_at DESC LIMIT ?", (limit * 4,)
        ).fetchall()
    items = []
    for r in rows:
        p = Path(r["file_path"])
        try:
            if not p.is_file() or not _is_visible_path(p): continue   # silinmiş/taşınmış/hariç
            ftype = file_type(p)
            if ftype == "other": continue
            info = file_info(p, ftype)
        except OSError:
            continue
        dur, pos = r["duration"] or 0, r["position"] or 0
        info.update(position=pos, duration=dur,
                    progress=round(min(1.0, pos / dur), 4) if dur > 0 else 0,
                    updated_at=r["updated_at"], folder=p.parent.name)
        items.append(info)
        if len(items) >= limit: break
    return jsonify({"ok": True, "items": items})
 
 
_dur_cache = {}   # vtt_yolu -> (mtime, saniye)

def _vtt_duration(vtt_path):
    """Önizleme VTT'sinin son kesit bitişi = video süresi (ffprobe gerekmez)."""
    try:
        mt = os.path.getmtime(vtt_path)
        hit = _dur_cache.get(vtt_path)
        if hit and hit[0] == mt:
            return hit[1]
        with open(vtt_path, "rb") as f:
            f.seek(0, os.SEEK_END)
            f.seek(max(0, f.tell() - 600))
            tail = f.read().decode("utf-8", "ignore")
        import re
        ends = re.findall(r"-->\s*(\d+):(\d{2}):(\d{2}(?:\.\d+)?)", tail)
        if not ends:
            return 0
        h, m, sec = ends[-1]
        dur = int(h) * 3600 + int(m) * 60 + float(sec)
        _dur_cache[vtt_path] = (mt, dur)
        return dur
    except OSError:
        return 0


# ── Dosya yöneticisinde göster ───────────────────────────────────────────────
def _reveal_commands(path, is_dir):
    """Dosya/klasörü sistemin dosya yöneticisinde gösterecek komut adayları (sırayla denenir).
    Her aday: (komut_listesi, bekle). bekle=True → bitmesini bekle ve çıkış kodunu denetle."""
    system = platform.system()
    p = str(path)
    if system == "Darwin":
        return [(["open", p] if is_dir else ["open", "-R", p], False)]
    if system == "Windows":
        return [(["explorer", p] if is_dir else ["explorer", "/select,", p], False)]
    cmds = []
    # freedesktop standardı: Dolphin, Nautilus, Nemo, Thunar vb. hepsi destekler; dosyayı seçili açar
    if shutil.which("dbus-send"):
        method = "ShowFolders" if is_dir else "ShowItems"
        cmds.append(([
            "dbus-send", "--session", "--print-reply",
            "--dest=org.freedesktop.FileManager1", "/org/freedesktop/FileManager1",
            f"org.freedesktop.FileManager1.{method}",
            f"array:string:{Path(p).as_uri()}", "string:mediago",
        ], True))
    if not is_dir:
        if shutil.which("dolphin"):  cmds.append((["dolphin", "--select", p], False))
        if shutil.which("nautilus"): cmds.append((["nautilus", "--select", p], False))
    cmds.append((["xdg-open", p if is_dir else str(Path(p).parent)], False))
    return cmds


def _run_reveal(path, is_dir):
    """(ok, hata_metni). Ağ yok, kabuk yok: komut listesi doğrudan çalıştırılır."""
    last_err = "Dosya yöneticisi bulunamadı"
    for cmd, wait in _reveal_commands(path, is_dir):
        try:
            if wait:
                try:
                    r = subprocess.run(cmd, capture_output=True, timeout=8)
                except subprocess.TimeoutExpired:
                    return True, ""        # D-Bus ile yöneticisi başlatılıyor olabilir
                if r.returncode == 0:
                    return True, ""
                last_err = (r.stderr or b"").decode("utf-8", "ignore").strip()[:200] or "D-Bus çağrısı başarısız"
            else:
                subprocess.Popen(cmd, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                                 stderr=subprocess.DEVNULL, start_new_session=True)
                return True, ""
        except FileNotFoundError:
            last_err = f"{cmd[0]} bulunamadı"
        except OSError as e:
            last_err = str(e)
    return False, last_err


@app.route("/api/reveal", methods=["POST"])
def api_reveal():
    """İzlenen klasörlerdeki bir dosyayı/klasörü dosya yöneticisinde göster.
    Dosya → klasörü açılır ve dosya seçilir; klasör → klasörün kendisi açılır.
    Güvenlik: yalnızca JSON (çapraz site formları engellenir), yalnızca yerel Host,
    yalnızca izlenen (ve hariç tutulmayan) klasörlerin altındaki mevcut yollar."""
    host = (request.host or "").rsplit(":", 1)[0].strip("[]")
    if host not in ("localhost", "127.0.0.1", "::1"):
        return jsonify({"ok": False, "error": "Yalnızca yerel erişim"}), 403
    if not request.is_json:
        return jsonify({"ok": False, "error": "JSON gerekli"}), 415
    raw = (request.get_json(silent=True) or {}).get("path")
    if not isinstance(raw, str) or not os.path.isabs(raw):
        return jsonify({"ok": False, "error": "Geçersiz yol"}), 400
    path = Path(os.path.normpath(raw))
    if not _is_visible_path(path):
        return jsonify({"ok": False, "error": "Bu yol izlenen klasörlerde değil"}), 403
    if not path.exists():
        return jsonify({"ok": False, "error": "Dosya bulunamadı (disk bağlı mı?)"}), 404
    ok, err = _run_reveal(path, path.is_dir())
    if not ok:
        return jsonify({"ok": False, "error": err}), 500
    return jsonify({"ok": True})


@app.route("/api/durations", methods=["GET"])
def api_durations():
    """{path: saniye} — önizlemesi (VTT) olan tüm videolar. 'Süreye göre' sıralama ve süre rozeti için."""
    out = {}
    def walk(n):
        for f in n.get("files", []):
            if f.get("type") == "video" and f.get("thumb_vtt"):
                d = _vtt_duration(f["thumb_vtt"])
                if d > 0:
                    out[f["path"]] = round(d, 1)
        for c in n.get("children", []):
            walk(c)
    for n in get_tree_cached():
        walk(n)
    return jsonify({"ok": True, "durations": out})


@app.route("/api/recent/added", methods=["GET"])
def api_recent_added():
    """
    Son eklenenler: dosya değişiklik tarihine göre en yeniler (önbellekli ağaçtan).
    Query: ?limit=24&type=video|image|audio|all
    """
    try:    limit = max(1, min(int(request.args.get("limit", 24)), 100))
    except ValueError: limit = 24
    kind = request.args.get("type", "video")
    if kind not in ("video", "image", "audio", "all"): kind = "video"
    found, stack = [], list(get_tree_cached())
    while stack:
        node = stack.pop()
        stack.extend(node.get("children", []))
        for f in node.get("files", []):
            if kind == "all" or f.get("type") == kind:
                found.append((f.get("mtime", 0), f, node["name"]))
    found.sort(key=lambda t: t[0], reverse=True)
    return jsonify({"ok": True, "total": len(found),
                    "items": [{**f, "folder": fn} for _, f, fn in found[:limit]]})
 

# ════════════════════════════════════════════════════════════════════════
# API ROTALARI — Marker'lar
# ════════════════════════════════════════════════════════════════════════
 
@app.route("/api/markers", methods=["GET"])
def api_markers_list():
    """
    Bir dosyanın marker'larını getir.
    Query: ?path=...
    """
    file_path = request.args.get("path","").strip()
    if not file_path:
        return jsonify({"ok":False,"error":"path zorunlu"}), 400
 
    with get_db() as db:
        rows = db.execute(
            "SELECT id, position, label, created_at FROM markers WHERE file_path=? ORDER BY position",
            (file_path,)
        ).fetchall()
 
    return jsonify({"ok": True, "markers": [dict(r) for r in rows]})
 
 
@app.route("/api/markers", methods=["POST"])
def api_markers_add():
    """
    Marker ekle.
    Body: { "file_path": "...", "position": 45.2, "label": "Harika sahne" }
    """
    data      = request.get_json()
    file_path = data.get("file_path","").strip()
    position  = float(data.get("position", 0))
    label     = data.get("label","").strip()
 
    if not file_path:
        return jsonify({"ok":False,"error":"file_path zorunlu"}), 400
 
    with get_db() as db:
        db.execute(
            "INSERT INTO markers (file_path, position, label, created_at) VALUES (?,?,?,?)",
            (file_path, position, label, int(time.time()))
        )
        row = db.execute(
            "SELECT id, position, label, created_at FROM markers WHERE file_path=? ORDER BY id DESC LIMIT 1",
            (file_path,)
        ).fetchone()
 
    return jsonify({"ok": True, "marker": dict(row)})
 
 
@app.route("/api/markers/delete", methods=["POST"])
def api_markers_delete():
    """
    Marker sil.
    Body: { "id": 12 }
    """
    data = request.get_json()
    mid  = data.get("id")
    if mid is None:
        return jsonify({"ok":False,"error":"id zorunlu"}), 400
 
    with get_db() as db:
        db.execute("DELETE FROM markers WHERE id=?", (mid,))
 
    return jsonify({"ok": True})
 
 
# ════════════════════════════════════════════════════════════════════════
# KAPATMA
# ════════════════════════════════════════════════════════════════════════

def _stop_server():
    """Yarım kalan dönüşümleri durdurup yarım çıktıyı siler, sonra süreci sonlandırır."""
    with convert_lock:
        running = list(convert_procs.items())
    for path, proc in running:
        if proc.poll() is None:
            proc.kill()
            proc.wait()
            _convert_output_path(Path(path)).unlink(missing_ok=True)
    os._exit(0)


@app.route("/api/shutdown", methods=["POST"])
def api_shutdown():
    """Arayüzdeki "Kapat" düğmesi. Body: { "force": bool }
    Güvenlik: yalnızca JSON ve yerel Host (başka siteler uygulamayı kapatamasın)."""
    host = (request.host or "").rsplit(":", 1)[0].strip("[]")
    if host not in ("localhost", "127.0.0.1", "::1"):
        return jsonify({"ok": False, "error": "Yalnızca yerel erişim"}), 403
    if not request.is_json:
        return jsonify({"ok": False, "error": "JSON gerekli"}), 415
    with convert_lock:
        busy = any(j["status"] == "running" for j in convert_jobs.values())
    with gif_queue_lock:
        busy = busy or gif_queue_state["running"]
    if busy and not (request.get_json(silent=True) or {}).get("force"):
        return jsonify({"ok": False, "busy": True}), 409
    threading.Timer(0.5, _stop_server).start()     # önce yanıt gitsin
    return jsonify({"ok": True})


# ════════════════════════════════════════════════════════════════════════
# BAŞLAT
# ════════════════════════════════════════════════════════════════════════
 
if __name__ == "__main__":
    init_db()   # DB tabloları oluştur
    cfg  = load_config()
    port = cfg.get("port", 8090)
    print(f"""
╔══════════════════════════════════════════╗
║          mediago.py başlatıldı           ║
║  Tarayıcıda aç: http://localhost:{port}    ║
║  Durdurmak için: Ctrl+C                  ║
╚══════════════════════════════════════════╝
""")
    if not cfg.get("watched_dirs"):
        print("⚠  Henüz izlenen klasör yok.\n   Ayarlar sayfasından klasör ekleyin.\n")
    # Menü kısayolu tarayıcıyı kendisi açar; iki pencere açılmasın diye bunu atlatır.
    if not os.environ.get("MEDIAGO_NO_BROWSER"):
        import webbrowser
        threading.Timer(1.0, lambda: webbrowser.open(f"http://localhost:{port}")).start()
    app.run(host="127.0.0.1", port=port, debug=False, threaded=True)
