#!/bin/zsh
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")" && pwd)"
DIST_DIR="$ROOT_DIR/dist"
APP_NAME="多巴胺排课表.app"
APP_PATH="$DIST_DIR/$APP_NAME"
ICONSET_DIR="$DIST_DIR/AppIcon.iconset"
INSTALL_PATH="/Applications/$APP_NAME"

echo "1) 清理旧构建产物..."
rm -rf "$DIST_DIR"
mkdir -p "$APP_PATH/Contents/MacOS" "$APP_PATH/Contents/Resources"

echo "2) 编译 Swift 原生 macOS 壳..."
swiftc \
  -O \
  -framework Cocoa \
  -framework WebKit \
  -framework UniformTypeIdentifiers \
  "$ROOT_DIR/macos/main.swift" \
  -o "$APP_PATH/Contents/MacOS/DopamineSchedule"

echo "3) 生成多巴胺炫彩图标 (.icns)..."
swift "$ROOT_DIR/icon_gen.swift" "$ICONSET_DIR"
iconutil -c icns "$ICONSET_DIR" -o "$APP_PATH/Contents/Resources/AppIcon.icns"
rm -rf "$ICONSET_DIR"

echo "4) 复制 Info.plist 与模块化 Web 资源..."
cp "$ROOT_DIR/macos/Info.plist" "$APP_PATH/Contents/Info.plist"
cp -R "$ROOT_DIR/web" "$APP_PATH/Contents/Resources/web"

echo "5) 安装到 /Applications 并清理扩展属性..."
rm -rf "$INSTALL_PATH"
cp -R "$APP_PATH" "$INSTALL_PATH"
xattr -cr "$INSTALL_PATH"

echo "6) 对应用进行本地签名（Ad-hoc）..."
codesign --force --deep --sign - "$INSTALL_PATH"

echo "✅ 构建并安装完成：$INSTALL_PATH"
