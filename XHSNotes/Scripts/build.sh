#!/bin/zsh
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
BUILD_DIR="$PROJECT_DIR/build"
WEB_DIR="$PROJECT_DIR/Resources/web"
APP_NAME="XHSNotes"
INSTALL_PATH="/Applications/$APP_NAME.app"

echo "==> 1. 准备目录与生成官方最新 Emoji 图库"
mkdir -p "$BUILD_DIR" "$WEB_DIR"
swift "$SCRIPT_DIR/generate_emoji.swift" "$WEB_DIR/emoji-data.json"

echo "==> 2. 生成高清应用图标 (.icns)"
ICON_PNG="$BUILD_DIR/icon_1024.png"
ICONSET_DIR="$BUILD_DIR/AppIcon.iconset"
ICNS_PATH="$BUILD_DIR/AppIcon.icns"

swift "$SCRIPT_DIR/generate_icon.swift" "$ICON_PNG"
rm -rf "$ICONSET_DIR"
mkdir -p "$ICONSET_DIR"

sips -z 16 16     "$ICON_PNG" --out "$ICONSET_DIR/icon_16x16.png" >/dev/null
sips -z 32 32     "$ICON_PNG" --out "$ICONSET_DIR/icon_16x16@2x.png" >/dev/null
sips -z 32 32     "$ICON_PNG" --out "$ICONSET_DIR/icon_32x32.png" >/dev/null
sips -z 64 64     "$ICON_PNG" --out "$ICONSET_DIR/icon_32x32@2x.png" >/dev/null
sips -z 128 128   "$ICON_PNG" --out "$ICONSET_DIR/icon_128x128.png" >/dev/null
sips -z 256 256   "$ICON_PNG" --out "$ICONSET_DIR/icon_128x128@2x.png" >/dev/null
sips -z 256 256   "$ICON_PNG" --out "$ICONSET_DIR/icon_256x256.png" >/dev/null
sips -z 512 512   "$ICON_PNG" --out "$ICONSET_DIR/icon_256x256@2x.png" >/dev/null
sips -z 512 512   "$ICON_PNG" --out "$ICONSET_DIR/icon_512x512.png" >/dev/null
cp "$ICON_PNG"    "$ICONSET_DIR/icon_512x512@2x.png"

iconutil -c icns "$ICONSET_DIR" -o "$ICNS_PATH"

echo "==> 3. 编译原生 Swift 桌面壳 (arm64 macOS 14+)"
if pgrep -x "$APP_NAME" >/dev/null 2>&1; then
  pkill -x "$APP_NAME" || true
  sleep 0.5
fi

rm -rf "$INSTALL_PATH"
mkdir -p "$INSTALL_PATH/Contents/MacOS"
mkdir -p "$INSTALL_PATH/Contents/Resources/web"
mkdir -p "$INSTALL_PATH/Contents/Resources/zh_CN.lproj"

swiftc \
  -O \
  -target arm64-apple-macosx14.0 \
  -parse-as-library \
  -framework AppKit \
  -framework WebKit \
  -framework PDFKit \
  -framework UniformTypeIdentifiers \
  "$PROJECT_DIR/Sources/AppDelegate.swift" \
  -o "$INSTALL_PATH/Contents/MacOS/$APP_NAME"

echo "==> 4. 复制前端资源、本地化名称与图标"
cp -X "$ICNS_PATH" "$INSTALL_PATH/Contents/Resources/AppIcon.icns"
cp -R "$WEB_DIR/." "$INSTALL_PATH/Contents/Resources/web/"

cat > "$INSTALL_PATH/Contents/Resources/zh_CN.lproj/InfoPlist.strings" << 'EOF'
"CFBundleDisplayName" = "红书备忘录";
"CFBundleName" = "红书备忘录";
EOF

cat > "$INSTALL_PATH/Contents/Info.plist" << 'EOF'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>CFBundleDevelopmentRegion</key>
    <string>zh_CN</string>
    <key>CFBundleDisplayName</key>
    <string>红书备忘录</string>
    <key>CFBundleExecutable</key>
    <string>XHSNotes</string>
    <key>CFBundleIconFile</key>
    <string>AppIcon</string>
    <key>CFBundleIdentifier</key>
    <string>com.local.xhsnotes</string>
    <key>CFBundleInfoDictionaryVersion</key>
    <string>6.0</string>
    <key>CFBundleName</key>
    <string>红书备忘录</string>
    <key>CFBundlePackageType</key>
    <string>APPL</string>
    <key>CFBundleShortVersionString</key>
    <string>1.0.0</string>
    <key>CFBundleVersion</key>
    <string>1</string>
    <key>LSMinimumSystemVersion</key>
    <string>14.0</string>
    <key>LSUIElement</key>
    <false/>
    <key>NSHighResolutionCapable</key>
    <true/>
    <key>NSPrincipalClass</key>
    <string>NSApplication</string>
</dict>
</plist>
EOF

echo "==> 5. 清理扩展属性并 ad-hoc 签名"
xattr -cr "$INSTALL_PATH"
codesign --force --deep --sign - "$INSTALL_PATH"

echo "✅ 构建并安装完成：$INSTALL_PATH"
