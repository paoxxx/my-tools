#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
app="work/答完切回.app"
mkdir -p work/cache work/AppIcon.iconset "$app/Contents/"{MacOS,Resources}
compile() {
    xcrun swiftc -target arm64-apple-macosx14.0 -module-cache-path work/cache "$@"
}
cp 源码/MakeIcon.swift.in work/main.swift
compile 源码/Icon.swift work/main.swift -o work/icon
work/icon
cp work/AppIcon.icns "$app/Contents/Resources/AppIcon.icns"
cp 源码/Info.plist "$app/Contents/"
compile -O 源码/*.swift -o "$app/Contents/MacOS/AnswerBack"
codesign --force --sign - "$app"
codesign --verify --strict "$app"
echo "$PWD/$app"
