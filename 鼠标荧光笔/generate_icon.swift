import AppKit
import Foundation

func renderIcon(size: CGFloat) -> NSImage {
    let image = NSImage(size: NSSize(width: size, height: size))
    image.lockFocus()
    defer { image.unlockFocus() }

    guard let ctx = NSGraphicsContext.current?.cgContext else { return image }
    ctx.setAllowsAntialiasing(true)
    ctx.setShouldAntialias(true)

    let inset = size * 0.09
    let rect = CGRect(x: inset, y: inset, width: size - inset * 2, height: size - inset * 2)
    let cornerRadius = rect.width * 0.225

    // Subtle drop shadow
    ctx.saveGState()
    ctx.setShadow(
        offset: CGSize(width: 0, height: -size * 0.018),
        blur: size * 0.035,
        color: NSColor.black.withAlphaComponent(0.32).cgColor
    )
    let bgPath = CGPath(roundedRect: rect, cornerWidth: cornerRadius, cornerHeight: cornerRadius, transform: nil)
    ctx.addPath(bgPath)
    ctx.setFillColor(NSColor(calibratedRed: 0.12, green: 0.13, blue: 0.16, alpha: 1.0).cgColor)
    ctx.fillPath()
    ctx.restoreGState()

    // Clip to squircle
    ctx.saveGState()
    ctx.addPath(bgPath)
    ctx.clip()

    // Background gradient (sleek dark studio slate)
    let colors = [
        NSColor(calibratedRed: 0.18, green: 0.19, blue: 0.23, alpha: 1.0).cgColor,
        NSColor(calibratedRed: 0.10, green: 0.11, blue: 0.14, alpha: 1.0).cgColor
    ] as CFArray
    if let grad = CGGradient(colorsSpace: CGColorSpaceCreateDeviceRGB(), colors: colors, locations: [0.0, 1.0]) {
        ctx.drawLinearGradient(
            grad,
            start: CGPoint(x: size / 2, y: rect.maxY),
            end: CGPoint(x: size / 2, y: rect.minY),
            options: []
        )
    }

    // Subtle document lines in the background
    let lineColor = NSColor.white.withAlphaComponent(0.14).cgColor
    ctx.setFillColor(lineColor)
    let lineH = size * 0.034
    let lineX = rect.minX + rect.width * 0.14
    let fullLineW = rect.width * 0.72
    let yPositions: [CGFloat] = [0.73, 0.59, 0.45, 0.31, 0.19]
    let widths: [CGFloat] = [0.85, 0.95, 1.0, 0.80, 0.55]
    for (idx, yFrac) in yPositions.enumerated() {
        let y = rect.minY + rect.height * yFrac
        let w = fullLineW * widths[idx]
        let lRect = CGRect(x: lineX, y: y, width: w, height: lineH)
        let lPath = CGPath(roundedRect: lRect, cornerWidth: lineH / 2, cornerHeight: lineH / 2, transform: nil)
        ctx.addPath(lPath)
        ctx.fillPath()
    }

    // Fluorescent yellow highlighter block centered over the middle line
    let hlWidth = rect.width * 0.76
    let hlHeight = rect.height * 0.23
    let hlRect = CGRect(
        x: rect.midX - hlWidth / 2,
        y: rect.minY + rect.height * 0.46 - hlHeight / 2,
        width: hlWidth,
        height: hlHeight
    )
    let hlRadius = hlHeight * 0.26
    let hlPath = CGPath(roundedRect: hlRect, cornerWidth: hlRadius, cornerHeight: hlRadius, transform: nil)

    // Outer fluorescent glow
    ctx.saveGState()
    ctx.setShadow(
        offset: .zero,
        blur: size * 0.075,
        color: NSColor(calibratedRed: 1.0, green: 0.94, blue: 0.05, alpha: 0.80).cgColor
    )
    ctx.addPath(hlPath)
    ctx.setFillColor(NSColor(calibratedRed: 1.0, green: 0.95, blue: 0.12, alpha: 0.95).cgColor)
    ctx.fillPath()
    ctx.restoreGState()

    // Crisp highlight gradient inside block
    ctx.saveGState()
    ctx.addPath(hlPath)
    ctx.clip()
    let hlColors = [
        NSColor(calibratedRed: 1.0, green: 0.98, blue: 0.35, alpha: 1.0).cgColor,
        NSColor(calibratedRed: 1.0, green: 0.90, blue: 0.0, alpha: 1.0).cgColor
    ] as CFArray
    if let hlGrad = CGGradient(colorsSpace: CGColorSpaceCreateDeviceRGB(), colors: hlColors, locations: [0.0, 1.0]) {
        ctx.drawLinearGradient(
            hlGrad,
            start: CGPoint(x: hlRect.midX, y: hlRect.maxY),
            end: CGPoint(x: hlRect.midX, y: hlRect.minY),
            options: []
        )
    }
    ctx.restoreGState()

    // Dark text bar inside highlighter block (shows text legibility)
    let innerBarH = size * 0.036
    let innerBarRect = CGRect(
        x: hlRect.minX + hlRect.width * 0.10,
        y: hlRect.midY - innerBarH / 2,
        width: hlRect.width * 0.52,
        height: innerBarH
    )
    ctx.setFillColor(NSColor(calibratedRed: 0.14, green: 0.14, blue: 0.14, alpha: 0.82).cgColor)
    let innerPath = CGPath(roundedRect: innerBarRect, cornerWidth: innerBarH / 2, cornerHeight: innerBarH / 2, transform: nil)
    ctx.addPath(innerPath)
    ctx.fillPath()

    // Crisp I-beam text cursor right inside the highlighter block
    let ibeamX = hlRect.minX + hlRect.width * 0.72
    let ibeamH = hlHeight * 0.72
    let ibeamY = hlRect.midY - ibeamH / 2
    let strokeW = max(1.5, size * 0.024)
    let capW = size * 0.068

    ctx.setStrokeColor(NSColor(calibratedRed: 0.10, green: 0.10, blue: 0.12, alpha: 1.0).cgColor)
    ctx.setLineWidth(strokeW)
    ctx.setLineCap(.round)

    // Vertical stem
    ctx.move(to: CGPoint(x: ibeamX, y: ibeamY))
    ctx.addLine(to: CGPoint(x: ibeamX, y: ibeamY + ibeamH))
    // Top cap
    ctx.move(to: CGPoint(x: ibeamX - capW / 2, y: ibeamY + ibeamH))
    ctx.addLine(to: CGPoint(x: ibeamX + capW / 2, y: ibeamY + ibeamH))
    // Bottom cap
    ctx.move(to: CGPoint(x: ibeamX - capW / 2, y: ibeamY))
    ctx.addLine(to: CGPoint(x: ibeamX + capW / 2, y: ibeamY))
    ctx.strokePath()

    // Inner subtle border on squircle
    ctx.addPath(bgPath)
    ctx.setStrokeColor(NSColor.white.withAlphaComponent(0.14).cgColor)
    ctx.setLineWidth(max(1.0, size * 0.008))
    ctx.strokePath()

    ctx.restoreGState()
    return image
}

func savePNG(_ image: NSImage, to url: URL, pixelSize: Int) throws {
    guard let rep = NSBitmapImageRep(
        bitmapDataPlanes: nil,
        pixelsWide: pixelSize,
        pixelsHigh: pixelSize,
        bitsPerSample: 8,
        samplesPerPixel: 4,
        hasAlpha: true,
        isPlanar: false,
        colorSpaceName: .calibratedRGB,
        bytesPerRow: 0,
        bitsPerPixel: 0
    ) else { return }
    rep.size = NSSize(width: pixelSize, height: pixelSize)
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
    image.draw(in: NSRect(x: 0, y: 0, width: pixelSize, height: pixelSize))
    NSGraphicsContext.restoreGraphicsState()
    if let data = rep.representation(using: .png, properties: [:]) {
        try data.write(to: url)
    }
}

let iconsetURL = URL(fileURLWithPath: "/Users/apple/Projects/MouseHighlighter/Resources/AppIcon.iconset")
try? FileManager.default.removeItem(at: iconsetURL)
try FileManager.default.createDirectory(at: iconsetURL, withIntermediateDirectories: true)

let specs: [(String, Int)] = [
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

for (name, px) in specs {
    let img = renderIcon(size: CGFloat(px))
    try savePNG(img, to: iconsetURL.appendingPathComponent(name), pixelSize: px)
}
print("Generated iconset successfully.")
