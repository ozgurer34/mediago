#!/bin/bash
# medyago — Kurulum scripti
# Kullanım: bash kur.sh
 
set -e
 
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DESKTOP_FILE="$HOME/.local/share/applications/medyago.desktop"
 
echo ""
echo "╔══════════════════════════════════════════╗"
echo "║        medyago Kurulum Scripti           ║"
echo "╚══════════════════════════════════════════╝"
echo ""
 
# 1. Python bağımlılıkları
echo "▶ Python bağımlılıkları kuruluyor..."
pip3 install flask watchdog --quiet --break-system-packages
echo "  ✓ flask, watchdog"
 
# 2. ffmpeg kontrolü
if command -v ffmpeg &>/dev/null; then
  echo "  ✓ ffmpeg zaten kurulu"
else
  echo ""
  echo "  ⚠ ffmpeg bulunamadı. GIF önizlemeler için:"
  echo "    sudo apt install ffmpeg"
  echo ""
fi
 
# 3. .desktop dosyası oluştur
mkdir -p "$HOME/.local/share/applications"
cat > "$DESKTOP_FILE" << EOF
[Desktop Entry]
Name=medyago
Comment=Yerel Medya Galerisi
Exec=bash -c 'cd "$SCRIPT_DIR" && python3 medyago.py'
Icon=multimedia-player
Terminal=false
Type=Application
Categories=AudioVideo;Video;Audio;
StartupNotify=true
EOF
 
chmod +x "$DESKTOP_FILE"
echo "  ✓ .desktop dosyası oluşturuldu"
 
# 4. KDE önbelleğini güncelle
if command -v kbuildsycoca6 &>/dev/null; then
  kbuildsycoca6 --quiet 2>/dev/null || true
elif command -v kbuildsycoca5 &>/dev/null; then
  kbuildsycoca5 --quiet 2>/dev/null || true
fi
 
echo ""
echo "╔══════════════════════════════════════════╗"
echo "║  Kurulum tamamlandı!                     ║"
echo "║                                          ║"
echo "║  Başlatmak için:                         ║"
echo "║    python3 medyago.py                    ║"
echo "║                                          ║"
echo "║  Veya uygulama menüsünde 'medyago'       ║"
echo "║  arayın ve çift tıklayın.                ║"
echo "╚══════════════════════════════════════════╝"
echo ""
