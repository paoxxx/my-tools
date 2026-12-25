#!/bin/bash
set -eu
cd "$(dirname "$0")/.."
mkdir -p work
target="work/np-paste-$(uname -m)"
/usr/bin/swiftc -O src/recorder/paste.swift \
  -framework Foundation \
  -framework CoreGraphics \
  -o "$target.$$"
mv -f "$target.$$" "$target"
echo "已编译纯净粘贴组件：$target"
