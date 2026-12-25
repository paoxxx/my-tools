#!/bin/zsh
set -eu
cd "$(dirname "$0")"
out=${1:-"$PWD/build"}
cache="$out/modules"
app="$out/轻截.app"
mkdir -p "$cache" "$app/Contents/"{MacOS,Resources}
cp Info.plist "$app/Contents/"
xcrun swiftc -module-cache-path "$cache" -swift-version 5 -target arm64-apple-macos15.0 -O *.swift -o "$app/Contents/MacOS/QingJie"
"$app/Contents/MacOS/QingJie" --icon "$out/Icon.iconset"
iconutil -c icns "$out/Icon.iconset" -o "$app/Contents/Resources/Icon.icns"
# Never silently switch the installed application's signing identity.
codesign --force --timestamp=none -s "${SIGN_IDENTITY:-Apple Development}" "$app"
codesign --verify --deep --strict "$app"
