#!/bin/bash
set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
APP_NAME="ClipMemory"
DISPLAY_NAME="剪贴板记忆"
BUNDLE_ID="com.appleuser.clipmemory"
BUILD_DIR="$PROJECT_DIR/.build/release"
DIST_APP="$PROJECT_DIR/dist/${APP_NAME}.app"
INSTALL_APP="/Applications/${APP_NAME}.app"

cd "$PROJECT_DIR"

echo "==> 1. 生成应用图标..."
if [ ! -f "$PROJECT_DIR/Resources/AppIcon.icns" ]; then
    swift "$PROJECT_DIR/Scripts/generate_icon.swift" "$PROJECT_DIR/Resources"
fi

echo "==> 2. 编译 Release 版本..."
swift build -c release

echo "==> 3. 组装 ${APP_NAME}.app..."
rm -rf "$DIST_APP"
mkdir -p "$DIST_APP/Contents/MacOS"
mkdir -p "$DIST_APP/Contents/Resources/zh-Hans.lproj"

cp "$BUILD_DIR/$APP_NAME" "$DIST_APP/Contents/MacOS/$APP_NAME"
cp "$PROJECT_DIR/Resources/AppIcon.icns" "$DIST_APP/Contents/Resources/AppIcon.icns"

cat > "$DIST_APP/Contents/Info.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>CFBundleDevelopmentRegion</key>
    <string>zh-Hans</string>
    <key>CFBundleDisplayName</key>
    <string>${DISPLAY_NAME}</string>
    <key>CFBundleExecutable</key>
    <string>${APP_NAME}</string>
    <key>CFBundleIconFile</key>
    <string>AppIcon</string>
    <key>CFBundleIdentifier</key>
    <string>${BUNDLE_ID}</string>
    <key>CFBundleInfoDictionaryVersion</key>
    <string>6.0</string>
    <key>CFBundleLocalizations</key>
    <array>
        <string>zh-Hans</string>
    </array>
    <key>CFBundleName</key>
    <string>${DISPLAY_NAME}</string>
    <key>CFBundlePackageType</key>
    <string>APPL</string>
    <key>CFBundleShortVersionString</key>
    <string>1.0.0</string>
    <key>CFBundleVersion</key>
    <string>1</string>
    <key>LSMinimumSystemVersion</key>
    <string>14.0</string>
    <key>LSUIElement</key>
    <true/>
    <key>NSHighResolutionCapable</key>
    <true/>
    <key>NSHumanReadableCopyright</key>
    <string>Copyright © 2026 ClipMemory</string>
</dict>
</plist>
EOF

cat > "$DIST_APP/Contents/Resources/zh-Hans.lproj/InfoPlist.strings" <<EOF
CFBundleDisplayName = "${DISPLAY_NAME}";
CFBundleName = "${DISPLAY_NAME}";
EOF

echo "==> 4. 本地代码签名 (ad-hoc)..."
codesign --force --deep --sign - "$DIST_APP"

echo "==> 5. 安装到 /Applications..."
pkill -x "$APP_NAME" 2>/dev/null || true
sleep 0.3
rm -rf "$INSTALL_APP"
cp -R "$DIST_APP" "$INSTALL_APP"

echo "==> 完成！已安装至: $INSTALL_APP"
