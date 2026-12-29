#!/usr/bin/env swift
import AppKit
import Foundation

let fm = FileManager.default
let outputDir = CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : "Resources"
let iconsetPath = (outputDir as NSString).appendingPathComponent("AppIcon.iconset")
let icnsPath = (outputDir as NSString).appendingPathComponent("AppIcon.icns")

try? fm.removeItem(atPath: iconsetPath)
try fm.createDirectory(atPath: iconsetPath, withIntermediateDirectories: true)

func renderIcon(pixelSize: Int) -> Data? {
    let size = CGFloat(pixelSize)
    guard let rep = NSBitmapImageRep(
        bitmapDataPlanes: nil,
        pixelsWide: pixelSize,
        pixelsHigh: pixelSize,
        bitsPerSample: 8,
        samplesPerPixel: 4,
        hasAlpha: true,
        isPlanar: false,
        colorSpaceName: .deviceRGB,
        bytesPerRow: 0,
        bitsPerPixel: 0
    ) else { return nil }

    NSGraphicsContext.saveGraphicsState()
    guard let ctx = NSGraphicsContext(bitmapImageRep: rep) else { return nil }
    NSGraphicsContext.current = ctx
    let cg = ctx.cgContext

    cg.clear(CGRect(x: 0, y: 0, width: size, height: size))
    cg.setAllowsAntialiasing(true)
    cg.setShouldAntialias(true)

    let inset = size * 0.08
    let cardRect = CGRect(x: inset, y: inset, width: size - inset * 2, height: size - inset * 2)
    let cornerRadius = cardRect.width * 0.225

    // Subtle drop shadow
    cg.saveGState()
    cg.setShadow(offset: CGSize(width: 0, height: -size * 0.018), blur: size * 0.045, color: NSColor.black.withAlphaComponent(0.35).cgColor)
    let bgPath = NSBezierPath(roundedRect: cardRect, xRadius: cornerRadius, yRadius: cornerRadius)
    NSColor(calibratedRed: 0.10, green: 0.11, blue: 0.15, alpha: 1.0).setFill()
    bgPath.fill()
    cg.restoreGState()

    // Gradient background clipped to rounded squircle
    cg.saveGState()
    bgPath.addClip()
    let colors = [
        NSColor(calibratedRed: 0.16, green: 0.19, blue: 0.28, alpha: 1.0).cgColor,
        NSColor(calibratedRed: 0.08, green: 0.09, blue: 0.14, alpha: 1.0).cgColor
    ] as CFArray
    if let grad = CGGradient(colorsSpace: CGColorSpaceCreateDeviceRGB(), colors: colors, locations: [0.0, 1.0]) {
        cg.drawLinearGradient(
            grad,
            start: CGPoint(x: size * 0.2, y: size * 0.95),
            end: CGPoint(x: size * 0.85, y: size * 0.08),
            options: []
        )
    }

    // Soft coral/indigo glow in top-right
    let glowColors = [
        NSColor(calibratedRed: 1.0, green: 0.39, blue: 0.39, alpha: 0.38).cgColor,
        NSColor(calibratedRed: 1.0, green: 0.39, blue: 0.39, alpha: 0.0).cgColor
    ] as CFArray
    if let radial = CGGradient(colorsSpace: CGColorSpaceCreateDeviceRGB(), colors: glowColors, locations: [0.0, 1.0]) {
        cg.drawRadialGradient(
            radial,
            startCenter: CGPoint(x: size * 0.72, y: size * 0.76),
            startRadius: 0,
            endCenter: CGPoint(x: size * 0.72, y: size * 0.76),
            endRadius: size * 0.45,
            options: []
        )
    }
    cg.restoreGState()

    // Rim stroke
    let rimPath = NSBezierPath(roundedRect: cardRect.insetBy(dx: size * 0.008, dy: size * 0.008), xRadius: cornerRadius * 0.96, yRadius: cornerRadius * 0.96)
    rimPath.lineWidth = max(1.0, size * 0.016)
    NSColor(calibratedRed: 1.0, green: 0.44, blue: 0.42, alpha: 0.55).setStroke()
    rimPath.stroke()

    // Clipboard board shape
    let boardW = size * 0.44
    let boardH = size * 0.52
    let boardX = (size - boardW) / 2
    let boardY = size * 0.19
    let boardRect = CGRect(x: boardX, y: boardY, width: boardW, height: boardH)
    let boardPath = NSBezierPath(roundedRect: boardRect, xRadius: size * 0.06, yRadius: size * 0.06)

    cg.saveGState()
    cg.setShadow(offset: CGSize(width: 0, height: -size * 0.015), blur: size * 0.03, color: NSColor.black.withAlphaComponent(0.35).cgColor)
    let boardGradColors = [
        NSColor(calibratedRed: 0.99, green: 0.46, blue: 0.42, alpha: 1.0).cgColor,
        NSColor(calibratedRed: 0.90, green: 0.27, blue: 0.35, alpha: 1.0).cgColor
    ] as CFArray
    boardPath.addClip()
    if let boardGrad = CGGradient(colorsSpace: CGColorSpaceCreateDeviceRGB(), colors: boardGradColors, locations: [0.0, 1.0]) {
        cg.drawLinearGradient(
            boardGrad,
            start: CGPoint(x: boardX, y: boardY + boardH),
            end: CGPoint(x: boardX + boardW, y: boardY),
            options: []
        )
    }
    cg.restoreGState()

    // Inner white paper card
    let paperInset = size * 0.05
    let paperRect = CGRect(
        x: boardX + paperInset,
        y: boardY + paperInset,
        width: boardW - paperInset * 2,
        height: boardH - paperInset * 2.2
    )
    let paperPath = NSBezierPath(roundedRect: paperRect, xRadius: size * 0.032, yRadius: size * 0.032)
    NSColor.white.withAlphaComponent(0.95).setFill()
    paperPath.fill()

    // Top metal clip
    let clipW = size * 0.21
    let clipH = size * 0.088
    let clipRect = CGRect(
        x: (size - clipW) / 2,
        y: boardY + boardH - clipH * 0.52,
        width: clipW,
        height: clipH
    )
    let clipPath = NSBezierPath(roundedRect: clipRect, xRadius: clipH * 0.45, yRadius: clipH * 0.45)
    NSColor(calibratedRed: 0.96, green: 0.97, blue: 0.99, alpha: 1.0).setFill()
    clipPath.fill()
    clipPath.lineWidth = max(1.0, size * 0.012)
    NSColor(calibratedRed: 0.88, green: 0.30, blue: 0.36, alpha: 0.65).setStroke()
    clipPath.stroke()

    // Memory lines inside paper
    let lineX = paperRect.minX + paperRect.width * 0.16
    let lineH = max(1.5, size * 0.028)
    let lineYs = [0.64, 0.46, 0.28]
    let lineWs = [0.68, 0.52, 0.40]
    for (idx, relY) in lineYs.enumerated() {
        let ly = paperRect.minY + paperRect.height * relY
        let lw = paperRect.width * lineWs[idx]
        let lr = CGRect(x: lineX, y: ly, width: lw, height: lineH)
        let lp = NSBezierPath(roundedRect: lr, xRadius: lineH / 2, yRadius: lineH / 2)
        if idx == 0 {
            NSColor(calibratedRed: 0.94, green: 0.36, blue: 0.38, alpha: 0.92).setFill()
        } else {
            NSColor(calibratedRed: 0.28, green: 0.32, blue: 0.42, alpha: 0.45).setFill()
        }
        lp.fill()
    }

    NSGraphicsContext.restoreGraphicsState()
    return rep.representation(using: .png, properties: [:])
}

let entries: [(String, Int)] = [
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

for (filename, px) in entries {
    if let data = renderIcon(pixelSize: px) {
        let fileURL = URL(fileURLWithPath: iconsetPath).appendingPathComponent(filename)
        try data.write(to: fileURL)
    }
}

let proc = Process()
proc.executableURL = URL(fileURLWithPath: "/usr/bin/iconutil")
proc.arguments = ["-c", "icns", iconsetPath, "-o", icnsPath]
try proc.run()
proc.waitUntilExit()
if proc.terminationStatus == 0 {
    try? fm.removeItem(atPath: iconsetPath)
    print("Generated \(icnsPath)")
} else {
    fputs("iconutil failed with status \(proc.terminationStatus)\n", stderr)
    exit(1)
}
