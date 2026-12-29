#!/bin/bash
set -e

PROJECT_DIR="$(cd "$(dirname "$0")" && pwd)"
APP_NAME="考场视频采集器"
APP_PATH="/Applications/${APP_NAME}.app"
TMP_ICONSET="${PROJECT_DIR}/tmp/AppIcon.iconset"

mkdir -p "${PROJECT_DIR}/logs" "${TMP_ICONSET}"

# 1. 生成高清应用图标（PNG -> icns）
python3 - "${TMP_ICONSET}" <<'PY'
import os, struct, sys, zlib

out_dir = sys.argv[1]

def render_png(size, out_path):
    raw = bytearray()
    # macOS 标准圆角图标留白与圆角半径
    pad = size * 0.08
    inner = size - 2 * pad
    r_corner = inner * 0.23
    cx = size / 2.0
    cy = size / 2.0

    for y in range(size):
        raw.append(0)
        for x in range(size):
            lx = x + 0.5 - pad
            ly = y + 0.5 - pad
            if lx < 0 or ly < 0 or lx > inner or ly > inner:
                raw.extend((0, 0, 0, 0))
                continue
            dx = max(r_corner - lx, 0.0, lx - (inner - r_corner))
            dy = max(r_corner - ly, 0.0, ly - (inner - r_corner))
            dist = (dx * dx + dy * dy) ** 0.5
            if dist > r_corner + 0.6:
                raw.extend((0, 0, 0, 0))
                continue

            alpha = 255
            if dist > r_corner - 0.6:
                alpha = int(max(0.0, min(1.0, (r_corner + 0.6 - dist) / 1.2)) * 255)

            # 蓝青渐变底色
            t = (lx + ly) / max(1.0, 2.0 * inner)
            r = int(37 + (14 - 37) * t)
            g = int(99 + (165 - 99) * t)
            b = int(235 + (233 - 235) * t)

            # 白色居中播放三角
            nx = (x + 0.5 - cx) / inner
            ny = (y + 0.5 - cy) / inner
            if -0.15 <= nx <= 0.24:
                prog = (nx + 0.15) / 0.39
                half_h = 0.23 * (1.0 - prog)
                if abs(ny) <= half_h:
                    r, g, b = 255, 255, 255

            raw.extend((r, g, b, alpha))

    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xffffffff)

    ihdr = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(bytes(raw), 9)) + chunk(b"IEND", b"")
    with open(out_path, "wb") as f:
        f.write(png)

specs = [
    ("icon_16x16.png", 16),
    ("icon_16x16@2x.png", 32),
    ("icon_32x32.png", 32),
    ("icon_32x32@2x.png", 64),
    ("icon_128x128.png", 128),
    ("icon_128x128@2x.png", 256),
    ("icon_256x256.png", 256),
    ("icon_256x256@2x.png", 512),
    ("icon_512x512.png", 512),
]
for fname, sz in specs:
    render_png(sz, os.path.join(out_dir, fname))
PY

# 2. 创建 .app 目录结构
rm -rf "${APP_PATH}"
mkdir -p "${APP_PATH}/Contents/MacOS" "${APP_PATH}/Contents/Resources"

iconutil -c icns "${TMP_ICONSET}" -o "${APP_PATH}/Contents/Resources/AppIcon.icns"
rm -rf "${TMP_ICONSET}"

# 3. 写入 Info.plist
cat > "${APP_PATH}/Contents/Info.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleDevelopmentRegion</key>
  <string>zh_CN</string>
  <key>CFBundleDisplayName</key>
  <string>考场视频采集器</string>
  <key>CFBundleExecutable</key>
  <string>SceneClipper</string>
  <key>CFBundleIconFile</key>
  <string>AppIcon</string>
  <key>CFBundleIdentifier</key>
  <string>com.local.sceneclipper</string>
  <key>CFBundleInfoDictionaryVersion</key>
  <string>6.0</string>
  <key>CFBundleName</key>
  <string>考场视频采集器</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>CFBundleShortVersionString</key>
  <string>1.0.0</string>
  <key>CFBundleVersion</key>
  <string>1</string>
  <key>LSUIElement</key>
  <true/>
  <key>NSHighResolutionCapable</key>
  <true/>
</dict>
</plist>
EOF

# 4. 写入无终端后台启动脚本
cat > "${APP_PATH}/Contents/MacOS/SceneClipper" <<EOF
#!/bin/bash
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:\$PATH"
PROJECT_DIR="${PROJECT_DIR}"
LOG_DIR="\${PROJECT_DIR}/logs"
PORT=17890
URL="http://127.0.0.1:\${PORT}"

mkdir -p "\${LOG_DIR}"

if ! curl -sf "\${URL}/api/health" >/dev/null 2>&1; then
  NODE_BIN="\$(command -v node || echo /opt/homebrew/bin/node)"
  nohup "\${NODE_BIN}" "\${PROJECT_DIR}/server.js" >> "\${LOG_DIR}/server.log" 2>&1 </dev/null &
  for _ in \$(seq 1 25); do
    if curl -sf "\${URL}/api/health" >/dev/null 2>&1; then
      break
    fi
    sleep 0.2
  done
fi

open -a "Google Chrome" "\${URL}" 2>/dev/null || open "\${URL}"
EOF

chmod +x "${APP_PATH}/Contents/MacOS/SceneClipper"
touch "${APP_PATH}"
echo "已成功生成：${APP_PATH}"
