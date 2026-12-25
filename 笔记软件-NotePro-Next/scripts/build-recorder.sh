#!/bin/bash
set -eu
cd "$(dirname "$0")/.."
mkdir -p work
target="work/meeting-recorder-$(uname -m)"
/usr/bin/swiftc -O -parse-as-library src/recorder/capture.swift \
  -framework Foundation \
  -framework AppKit \
  -framework ScreenCaptureKit \
  -framework AVFoundation \
  -framework CoreMedia \
  -framework CoreVideo \
  -framework CoreGraphics \
  -framework CoreImage \
  -framework ImageIO \
  -framework UniformTypeIdentifiers \
  -o "$target.$$"
mv -f "$target.$$" "$target"
