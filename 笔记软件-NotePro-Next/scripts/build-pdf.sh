#!/bin/bash
set -eu
cd "$(dirname "$0")/.."
mkdir -p work
target="work/pdf-preview-$(uname -m)"
/usr/bin/clang -O2 -fobjc-arc -Wall src/pdf/preview.m -framework Foundation -framework PDFKit -framework CoreGraphics -framework ImageIO -larchive -o "$target.$$"
mv -f "$target.$$" "$target"
