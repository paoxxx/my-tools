#!/bin/bash
# 把 NotePro-Next 装进“应用程序”。不会删除或覆盖 Note Pro 原版。
set -e
DIR="$(cd "$(dirname "$0")/.." && pwd)"
APP="/Applications/NotePro-Next.app"
ZIP="$(ls "$DIR"/build/electron-v*-darwin-arm64.zip 2>/dev/null | head -1)"
SRC_APP="$DIR/node_modules/electron/dist/Electron.app"

echo "正在安装到：$APP"
# 覆盖 .app 前先优雅退出正在运行的旧 NotePro-Next 与伴生控制器，避免旧主进程与新页面/新控制器混跑假死（严禁触碰原版 Note Pro）
osascript -e 'tell application "NotePro-Next" to quit' -e 'tell application "NotePro-Next 控制器" to quit' 2>/dev/null || true
for _ in 1 2 3 4 5; do
  if ! pgrep -f '/Applications/NotePro-Next\.app/Contents/MacOS/NotePro-Next' >/dev/null 2>&1 \
     && ! pgrep -f '/Applications/NotePro-Next 控制器\.app/Contents/MacOS/NotePro-Next-Controller' >/dev/null 2>&1; then
    break
  fi
  sleep 0.35
done
pkill -9 -f '/Applications/NotePro-Next 控制器\.app/Contents/MacOS/NotePro-Next-Controller' 2>/dev/null || true
pkill -9 -f '/Applications/NotePro-Next\.app/Contents/MacOS/NotePro-Next' 2>/dev/null || true
sleep 0.2
rm -rf "$APP"
if [ -n "$ZIP" ]; then
  TMPX="$(mktemp -d)"
  ditto -xk "$ZIP" "$TMPX"
  mv "$TMPX/Electron.app" "$APP"
  rm -rf "$TMPX"
elif [ -d "$SRC_APP" ]; then
  cp -R "$SRC_APP" "$APP"
else
  echo "没找到 Electron 运行库，请把这段提示发给 Claude"
  exit 1
fi
mv "$APP/Contents/MacOS/Electron" "$APP/Contents/MacOS/NotePro-Next"

PL="$APP/Contents/Info.plist"
plutil -replace CFBundleExecutable -string "NotePro-Next" "$PL"
plutil -replace CFBundleName -string "NotePro-Next" "$PL"
plutil -replace CFBundleDisplayName -string "NotePro-Next" "$PL"
/usr/libexec/PlistBuddy -c "Set :CFBundleIdentifier com.laobob.notepro-next" "$PL"

# 让访达“打开方式”里出现 NotePro-Next：字体文件、zip 压缩包（只是备选，不改系统默认）
PB=/usr/libexec/PlistBuddy
$PB -c "Delete :CFBundleDocumentTypes" "$PL" 2>/dev/null || true
$PB -c "Add :CFBundleDocumentTypes array" "$PL"
$PB -c "Add :CFBundleDocumentTypes:0 dict" "$PL"
$PB -c "Add :CFBundleDocumentTypes:0:CFBundleTypeName string 字体文件" "$PL"
$PB -c "Add :CFBundleDocumentTypes:0:CFBundleTypeRole string Viewer" "$PL"
$PB -c "Add :CFBundleDocumentTypes:0:LSHandlerRank string Alternate" "$PL"
$PB -c "Add :CFBundleDocumentTypes:0:LSItemContentTypes array" "$PL"
i=0
for t in public.font public.truetype-ttf-font public.opentype-font public.truetype-collection-font org.w3.woff org.w3.woff2 com.pkware.zip-archive public.zip-archive; do
  $PB -c "Add :CFBundleDocumentTypes:0:LSItemContentTypes:$i string $t" "$PL"
  i=$((i+1))
done

# 启动入口：指向本文件夹的代码
mkdir -p "$APP/Contents/Resources/app"
cat > "$APP/Contents/Resources/app/package.json" <<EOF
{ "name": "notepro-next", "productName": "NotePro-Next", "main": "boot.js" }
EOF
cat > "$APP/Contents/Resources/app/boot.js" <<EOF
require("$DIR/main.js");
EOF
rm -f "$APP/Contents/Resources/default_app.asar"

# 图标
if [ -f "$DIR/build/icon.png" ]; then
  TMP="$(mktemp -d)/icon.iconset"
  mkdir -p "$TMP"
  for s in 16 32 128 256 512; do
    sips -z $s $s "$DIR/build/icon.png" --out "$TMP/icon_${s}x${s}.png" >/dev/null
    d=$((s*2))
    sips -z $d $d "$DIR/build/icon.png" --out "$TMP/icon_${s}x${s}@2x.png" >/dev/null
  done
  iconutil -c icns "$TMP" -o "$APP/Contents/Resources/electron.icns"
fi

# 重新签名（Apple 芯片必须有签名才能打开）
codesign --force --deep --sign - "$APP"
xattr -cr "$APP" 2>/dev/null || true
touch "$APP"
/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "$APP" 2>/dev/null || true

# 同步安装独立伴生应用「NotePro-Next 控制器.app」
if [ -f "$DIR/scripts/install-controller-app.sh" ]; then
  bash "$DIR/scripts/install-controller-app.sh"
fi

# 让程序坞、访达马上换成新图标
killall Dock 2>/dev/null || true
echo "装好了！在“应用程序”里双击“NotePro-Next”就能打开（自动联动伴生控制器）。"
