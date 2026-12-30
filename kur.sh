#!/bin/bash
# mediago — Kurulum scripti
# Kullanım: bash kur.sh   (klasör taşınırsa yeniden çalıştırın)

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LAUNCHER="$HOME/.local/bin/mediago-baslat"
DESKTOP_FILE="$HOME/.local/share/applications/mediago.desktop"
ICON_DIR="$HOME/.local/share/icons/hicolor/scalable/apps"

# 1. Sanal ortam ve Python bağımlılıkları
[ -x "$SCRIPT_DIR/venv/bin/python" ] || python3 -m venv "$SCRIPT_DIR/venv"
"$SCRIPT_DIR/venv/bin/python" -c 'import flask' 2>/dev/null || "$SCRIPT_DIR/venv/bin/python" -m pip install --quiet flask
echo "✓ Python ortamı hazır"

# 2. ffmpeg kontrolü
if command -v ffmpeg &>/dev/null && command -v ffprobe &>/dev/null; then
  echo "✓ ffmpeg kurulu"
else
  echo "⚠ ffmpeg bulunamadı (önizleme ve dönüştürme için gerekli): sudo pacman -S ffmpeg"
fi

# 3. Başlatıcı: sunucu çalışmıyorsa başlatır, tarayıcıyı yalnızca BİR kez açar
mkdir -p "$(dirname "$LAUNCHER")" "$(dirname "$DESKTOP_FILE")" "$ICON_DIR"
cat > "$LAUNCHER" << EOF
#!/bin/bash
cd "$SCRIPT_DIR" || exit 1
if ! ss -ltn | grep -q ':8090 '; then
  MEDIAGO_NO_BROWSER=1 nohup "$SCRIPT_DIR/venv/bin/python" mediago.py >/tmp/mediago.log 2>&1 &
  for i in \$(seq 1 40); do
    ss -ltn | grep -q ':8090 ' && break
    sleep 0.5
  done
fi
xdg-open http://localhost:8090
EOF
chmod +x "$LAUNCHER"

# 4. Uygulama menüsü kaydı ve simge
cp "$SCRIPT_DIR/static/img/mediago.svg" "$ICON_DIR/mediago.svg"
cat > "$DESKTOP_FILE" << EOF
[Desktop Entry]
Name=mediago
Comment=Yerel Medya Galerisi
Exec=$LAUNCHER
Icon=mediago
Terminal=false
Type=Application
Categories=AudioVideo;Video;Audio;
StartupNotify=true
EOF

command -v kbuildsycoca6 &>/dev/null && kbuildsycoca6 >/dev/null 2>&1 || true
echo "✓ Kurulum tamam. Uygulama menüsünde 'mediago' adıyla açabilirsiniz."
