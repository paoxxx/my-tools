#!/bin/zsh
set -euo pipefail

PROJECT_DIR="/Users/apple/Projects/MouseHighlighter"
APP_NAME="鼠标荧光笔.app"
APP_BUNDLE="/Applications/${APP_NAME}"
BUILD_DIR="${PROJECT_DIR}/build"

rm -rf "${BUILD_DIR}"
mkdir -p "${BUILD_DIR}/${APP_NAME}/Contents/MacOS" "${BUILD_DIR}/${APP_NAME}/Contents/Resources"

echo "Compiling MouseHighlighter..."
swiftc \
  -O \
  -target arm64-apple-macosx13.0 \
  -framework AppKit \
  -framework SwiftUI \
  -framework Combine \
  -framework Carbon \
  "${PROJECT_DIR}/Sources/HighlighterSettings.swift" \
  "${PROJECT_DIR}/Sources/OverlayController.swift" \
  "${PROJECT_DIR}/Sources/GlobalHotKeyManager.swift" \
  "${PROJECT_DIR}/Sources/DockIconRenderer.swift" \
  "${PROJECT_DIR}/Sources/ControlPanelView.swift" \
  "${PROJECT_DIR}/Sources/AppDelegate.swift" \
  "${PROJECT_DIR}/Sources/main.swift" \
  -o "${BUILD_DIR}/${APP_NAME}/Contents/MacOS/MouseHighlighter"

cp "${PROJECT_DIR}/Resources/Info.plist" "${BUILD_DIR}/${APP_NAME}/Contents/Info.plist"
cp "${PROJECT_DIR}/Resources/AppIcon.icns" "${BUILD_DIR}/${APP_NAME}/Contents/Resources/AppIcon.icns"

# Ad-hoc sign so macOS treats the bundle cleanly
codesign --force --deep --sign - "${BUILD_DIR}/${APP_NAME}"

# Replace existing installation if present
pkill -x MouseHighlighter 2>/dev/null || true
rm -rf "${APP_BUNDLE}"
cp -R "${BUILD_DIR}/${APP_NAME}" "${APP_BUNDLE}"

echo "Installed to ${APP_BUNDLE}"
