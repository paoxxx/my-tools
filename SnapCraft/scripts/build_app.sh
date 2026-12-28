#!/bin/bash
set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$PROJECT_DIR"

echo "==> 1. 编译 Release 可执行文件..."
swift build -c release

BIN_PATH="$(swift build -c release --show-bin-path)/SnapCraft"
APP_DIR="$PROJECT_DIR/dist/SnapCraft.app"
CONTENTS="$APP_DIR/Contents"
MACOS_DIR="$CONTENTS/MacOS"
RES_DIR="$CONTENTS/Resources"

echo "==> 2. 组装标准 macOS Bundle: $APP_DIR"
rm -rf "$APP_DIR"
mkdir -p "$MACOS_DIR" "$RES_DIR"
cp "$BIN_PATH" "$MACOS_DIR/SnapCraft"
chmod +x "$MACOS_DIR/SnapCraft"

cat > "$CONTENTS/Info.plist" << 'EOF'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>CFBundleDevelopmentRegion</key>
    <string>zh_CN</string>
    <key>CFBundleDisplayName</key>
    <string>SnapCraft 截图翻译</string>
    <key>CFBundleExecutable</key>
    <string>SnapCraft</string>
    <key>CFBundleIconFile</key>
    <string>AppIcon</string>
    <key>CFBundleIdentifier</key>
    <string>com.snapcraft.macos</string>
    <key>CFBundleInfoDictionaryVersion</key>
    <string>6.0</string>
    <key>CFBundleName</key>
    <string>SnapCraft</string>
    <key>CFBundlePackageType</key>
    <string>APPL</string>
    <key>CFBundleShortVersionString</key>
    <string>1.0.0</string>
    <key>CFBundleVersion</key>
    <string>1</string>
    <key>LSMinimumSystemVersion</key>
    <string>15.0</string>
    <key>LSUIElement</key>
    <true/>
    <key>NSHighResolutionCapable</key>
    <true/>
    <key>NSScreenCaptureUsageDescription</key>
    <string>SnapCraft 需要录屏权限用于截取屏幕画面、提取文字及原位英译中贴图。</string>
</dict>
</plist>
EOF

echo "==> 3. 生成应用图标 AppIcon.icns..."
ICONSET="$PROJECT_DIR/dist/AppIcon.iconset"
rm -rf "$ICONSET"
mkdir -p "$ICONSET"

swift - "$ICONSET" << 'SWIFT_EOF'
import AppKit

let outDir = CommandLine.arguments[1]
let sizes = [16, 32, 64, 128, 256, 512, 1024]

func renderIcon(px: Int) -> Data? {
    let size = CGSize(width: px, height: px)
    let rep = NSBitmapImageRep(
        bitmapDataPlanes: nil,
        pixelsWide: px,
        pixelsHigh: px,
        bitsPerSample: 8,
        samplesPerPixel: 4,
        hasAlpha: true,
        isPlanar: false,
        colorSpaceName: .deviceRGB,
        bytesPerRow: 0,
        bitsPerPixel: 0
    )!
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)

    let rect = CGRect(origin: .zero, size: size)
    let inset = rect.insetBy(dx: CGFloat(px) * 0.06, dy: CGFloat(px) * 0.06)
    let corner = CGFloat(px) * 0.22
    let bgPath = NSBezierPath(roundedRect: inset, xRadius: corner, yRadius: corner)
    let gradient = NSGradient(
        starting: NSColor(srgbRed: 0.07, green: 0.72, blue: 0.45, alpha: 1.0),
        ending: NSColor(srgbRed: 0.04, green: 0.46, blue: 0.78, alpha: 1.0)
    )!
    gradient.draw(in: bgPath, angle: -45)

    // 简洁取景框四角 + 译字标识
    let frameInset = rect.insetBy(dx: CGFloat(px) * 0.23, dy: CGFloat(px) * 0.23)
    let strokeW = max(2.0, CGFloat(px) * 0.055)
    let arm = CGFloat(px) * 0.14
    NSColor.white.setStroke()

    let corners: [(CGPoint, CGPoint, CGPoint)] = [
        (CGPoint(x: frameInset.minX, y: frameInset.maxY - arm), CGPoint(x: frameInset.minX, y: frameInset.maxY), CGPoint(x: frameInset.minX + arm, y: frameInset.maxY)),
        (CGPoint(x: frameInset.maxX - arm, y: frameInset.maxY), CGPoint(x: frameInset.maxX, y: frameInset.maxY), CGPoint(x: frameInset.maxX, y: frameInset.maxY - arm)),
        (CGPoint(x: frameInset.minX, y: frameInset.minY + arm), CGPoint(x: frameInset.minX, y: frameInset.minY), CGPoint(x: frameInset.minX + arm, y: frameInset.minY)),
        (CGPoint(x: frameInset.maxX - arm, y: frameInset.minY), CGPoint(x: frameInset.maxX, y: frameInset.minY), CGPoint(x: frameInset.maxX, y: frameInset.minY + arm))
    ]
    for (p1, p2, p3) in corners {
        let p = NSBezierPath()
        p.lineWidth = strokeW
        p.lineCapStyle = .round
        p.lineJoinStyle = .round
        p.move(to: p1); p.line(to: p2); p.line(to: p3)
        p.stroke()
    }

    let font = NSFont.systemFont(ofSize: CGFloat(px) * 0.30, weight: .bold)
    let attrs: [NSAttributedString.Key: Any] = [
        .font: font,
        .foregroundColor: NSColor.white
    ]
    let glyph = "译" as NSString
    let gSize = glyph.size(withAttributes: attrs)
    glyph.draw(
        at: CGPoint(x: (CGFloat(px) - gSize.width) / 2, y: (CGFloat(px) - gSize.height) / 2),
        withAttributes: attrs
    )

    NSGraphicsContext.restoreGraphicsState()
    return rep.representation(using: .png, properties: [:])
}

let mapping: [(String, Int)] = [
    ("icon_16x16.png", 16),
    ("icon_16x16@2x.png", 32),
    ("icon_32x32.png", 32),
    ("icon_32x32@2x.png", 64),
    ("icon_128x128.png", 128),
    ("icon_128x128@2x.png", 256),
    ("icon_256x256.png", 256),
    ("icon_256x256@2x.png", 512),
    ("icon_512x512.png", 512),
    ("icon_512x512@2x.png", 1024)
]

for (name, px) in mapping {
    if let data = renderIcon(px: px) {
        try data.write(to: URL(fileURLWithPath: outDir).appendingPathComponent(name))
    }
}
SWIFT_EOF

iconutil -c icns "$ICONSET" -o "$RES_DIR/AppIcon.icns"
rm -rf "$ICONSET"

echo "==> 4. 执行本地 ad-hoc 签名以稳定保留录屏权限..."
codesign --force --deep --sign - "$APP_DIR"

echo "✅ 打包完成：$APP_DIR"
