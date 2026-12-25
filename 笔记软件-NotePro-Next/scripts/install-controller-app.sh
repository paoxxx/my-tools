#!/bin/bash
# 把伴生独立应用「NotePro-Next 控制器」装进“应用程序”（独立 Dock 图标、独立进程，防腾讯会议采屏）。
# 严禁触碰原版 Note Pro。
set -e
DIR="$(cd "$(dirname "$0")/.." && pwd)"
APP="/Applications/NotePro-Next 控制器.app"
ZIP="$(ls "$DIR"/build/electron-v*-darwin-arm64.zip 2>/dev/null | head -1)"
SRC_APP="$DIR/node_modules/electron/dist/Electron.app"

echo "正在安装伴生控制器到：$APP"
rm -rf "$APP"
if [ -n "$ZIP" ]; then
  TMPX="$(mktemp -d)"
  ditto -xk "$ZIP" "$TMPX"
  mv "$TMPX/Electron.app" "$APP"
  rm -rf "$TMPX"
elif [ -d "$SRC_APP" ]; then
  cp -R "$SRC_APP" "$APP"
else
  echo "没找到 Electron 运行库"
  exit 1
fi
mv "$APP/Contents/MacOS/Electron" "$APP/Contents/MacOS/NotePro-Next-Controller"

PL="$APP/Contents/Info.plist"
plutil -replace CFBundleExecutable -string "NotePro-Next-Controller" "$PL"
plutil -replace CFBundleName -string "NotePro-Next 控制器" "$PL"
plutil -replace CFBundleDisplayName -string "NotePro-Next 控制器" "$PL"
/usr/libexec/PlistBuddy -c "Set :CFBundleIdentifier com.laobob.notepro-next.controller" "$PL"

mkdir -p "$APP/Contents/Resources/app"
cat > "$APP/Contents/Resources/app/package.json" <<EOF
{ "name": "notepro-next-controller", "productName": "NotePro-Next 控制器", "main": "boot.js" }
EOF
cat > "$APP/Contents/Resources/app/boot.js" <<EOF
require("$DIR/controller/main.js");
EOF
rm -f "$APP/Contents/Resources/default_app.asar"

ICON_SRC="$DIR/build/controller-icon.png"
if [ ! -f "$ICON_SRC" ]; then ICON_SRC="$DIR/build/icon.png"; fi
if [ -f "$ICON_SRC" ]; then
  TMP="$(mktemp -d)/icon.iconset"
  mkdir -p "$TMP"
  for s in 16 32 128 256 512; do
    sips -z $s $s "$ICON_SRC" --out "$TMP/icon_${s}x${s}.png" >/dev/null
    d=$((s*2))
    sips -z $d $d "$ICON_SRC" --out "$TMP/icon_${s}x${s}@2x.png" >/dev/null
  done
  iconutil -c icns "$TMP" -o "$APP/Contents/Resources/electron.icns"
fi

codesign --force --deep --sign - "$APP"
xattr -cr "$APP" 2>/dev/null || true
touch "$APP"
/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "$APP" 2>/dev/null || true
killall Dock 2>/dev/null || true
echo "伴生控制器已安装：$APP"
