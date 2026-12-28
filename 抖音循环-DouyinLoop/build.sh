#!/bin/bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
APP_DIR="$SCRIPT_DIR/AgyDouyinLoop.app"
CONTENTS_DIR="$APP_DIR/Contents"
MACOS_DIR="$CONTENTS_DIR/MacOS"
RESOURCES_DIR="$CONTENTS_DIR/Resources"

mkdir -p "$MACOS_DIR" "$RESOURCES_DIR"
cp "$SCRIPT_DIR/Info.plist" "$CONTENTS_DIR/Info.plist"
if [ -f "$SCRIPT_DIR/AppIcon.icns" ]; then
  cp "$SCRIPT_DIR/AppIcon.icns" "$RESOURCES_DIR/AppIcon.icns"
fi

mkdir -p /tmp/swift-module-cache
TMPDIR=/tmp swiftc \
  -O \
  -module-cache-path /tmp/swift-module-cache \
  -framework Cocoa \
  -framework ApplicationServices \
  -framework IOKit \
  "$SCRIPT_DIR/AgyDouyinLoop.swift" \
  -o "$MACOS_DIR/AgyDouyinLoop"

chmod +x "$MACOS_DIR/AgyDouyinLoop" "$SCRIPT_DIR/hook.py"

codesign --force --deep --sign - "$APP_DIR" >/dev/null 2>&1 || true

echo "编译完成：$APP_DIR"
