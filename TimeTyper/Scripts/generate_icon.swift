import Foundation
import AppKit
import CoreGraphics

// Generates a crisp 1024x1024 macOS app icon PNG for TimeTyper
let outputPath = CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : "icon_1024.png"

let size = CGSize(width: 1024, height: 1024)
let rep = NSBitmapImageRep(
    bitmapDataPlanes: nil,
    pixelsWide: Int(size.width),
    pixelsHigh: Int(size.height),
    bitsPerSample: 8,
    samplesPerPixel: 4,
    hasAlpha: true,
    isPlanar: false,
    colorSpaceName: .deviceRGB,
    bytesPerRow: 0,
    bitsPerPixel: 0
)!

NSGraphicsContext.saveGraphicsState()
let nsCtx = NSGraphicsContext(bitmapImageRep: rep)!
NSGraphicsContext.current = nsCtx
let ctx = nsCtx.cgContext

// Clear background
ctx.clear(CGRect(origin: .zero, size: size))

// macOS icon safe inset (standard ~100px margin on 1024 canvas)
let cardRect = CGRect(x: 92, y: 92, width: 840, height: 840)
let cardPath = CGPath(roundedRect: cardRect, cornerWidth: 192, cornerHeight: 192, transform: nil)

// Outer soft drop shadow
ctx.saveGState()
ctx.setShadow(offset: CGSize(width: 0, height: -18), blur: 36, color: NSColor.black.withAlphaComponent(0.32).cgColor)
ctx.addPath(cardPath)
ctx.setFillColor(NSColor(calibratedRed: 0.14, green: 0.18, blue: 0.42, alpha: 1.0).cgColor)
ctx.fillPath()
ctx.restoreGState()

// Clip inside rounded card for gradient + lighting
ctx.saveGState()
ctx.addPath(cardPath)
ctx.clip()

let colorSpace = CGColorSpaceCreateDeviceRGB()
let bgColors = [
    NSColor(calibratedRed: 0.11, green: 0.15, blue: 0.36, alpha: 1.0).cgColor,
    NSColor(calibratedRed: 0.24, green: 0.30, blue: 0.72, alpha: 1.0).cgColor,
    NSColor(calibratedRed: 0.36, green: 0.25, blue: 0.78, alpha: 1.0).cgColor
] as CFArray
let bgGradient = CGGradient(colorsSpace: colorSpace, colors: bgColors, locations: [0.0, 0.55, 1.0])!
ctx.drawLinearGradient(
    bgGradient,
    start: CGPoint(x: cardRect.minX, y: cardRect.minY),
    end: CGPoint(x: cardRect.maxX, y: cardRect.maxY),
    options: []
)

// Subtle top radial glow
let glowColors = [
    NSColor(calibratedRed: 0.48, green: 0.78, blue: 1.0, alpha: 0.30).cgColor,
    NSColor(calibratedRed: 0.48, green: 0.78, blue: 1.0, alpha: 0.0).cgColor
] as CFArray
let glowGrad = CGGradient(colorsSpace: colorSpace, colors: glowColors, locations: [0.0, 1.0])!
ctx.drawRadialGradient(
    glowGrad,
    startCenter: CGPoint(x: 340, y: 780),
    startRadius: 20,
    endCenter: CGPoint(x: 340, y: 780),
    endRadius: 520,
    options: []
)

// Inner border highlight
ctx.addPath(cardPath)
ctx.setStrokeColor(NSColor.white.withAlphaComponent(0.24).cgColor)
ctx.setLineWidth(10)
ctx.strokePath()
ctx.restoreGState()

// Clock face ring
let center = CGPoint(x: 492, y: 532)
let radius: CGFloat = 258

ctx.saveGState()
ctx.setShadow(offset: CGSize(width: 0, height: -8), blur: 18, color: NSColor.black.withAlphaComponent(0.25).cgColor)
ctx.setStrokeColor(NSColor.white.withAlphaComponent(0.95).cgColor)
ctx.setLineWidth(34)
ctx.addArc(center: center, radius: radius, startAngle: 0, endAngle: .pi * 2, clockwise: false)
ctx.strokePath()
ctx.restoreGState()

// Subtle inner dial fill
ctx.setFillColor(NSColor.white.withAlphaComponent(0.10).cgColor)
ctx.addArc(center: center, radius: radius - 18, startAngle: 0, endAngle: .pi * 2, clockwise: false)
ctx.fillPath()

// 12 hour tick marks
for i in 0..<12 {
    let angle = CGFloat(i) * (.pi / 6.0)
    let isMajor = (i % 3 == 0)
    let innerR: CGFloat = isMajor ? radius - 66 : radius - 48
    let outerR: CGFloat = radius - 30
    let p1 = CGPoint(x: center.x + cos(angle) * innerR, y: center.y + sin(angle) * innerR)
    let p2 = CGPoint(x: center.x + cos(angle) * outerR, y: center.y + sin(angle) * outerR)
    ctx.setStrokeColor(NSColor.white.withAlphaComponent(isMajor ? 0.92 : 0.45).cgColor)
    ctx.setLineWidth(isMajor ? 14 : 8)
    ctx.setLineCap(.round)
    ctx.move(to: p1)
    ctx.addLine(to: p2)
    ctx.strokePath()
}

// Clock hands (10:10 aesthetic)
ctx.setLineCap(.round)
// Hour hand
ctx.setStrokeColor(NSColor.white.cgColor)
ctx.setLineWidth(28)
ctx.move(to: center)
ctx.addLine(to: CGPoint(x: center.x - 102, y: center.y + 72))
ctx.strokePath()

// Minute hand
ctx.setStrokeColor(NSColor(calibratedRed: 0.45, green: 0.92, blue: 1.0, alpha: 1.0).cgColor)
ctx.setLineWidth(22)
ctx.move(to: center)
ctx.addLine(to: CGPoint(x: center.x + 128, y: center.y + 114))
ctx.strokePath()

// Center pivot dot
ctx.setFillColor(NSColor.white.cgColor)
ctx.addArc(center: center, radius: 22, startAngle: 0, endAngle: .pi * 2, clockwise: false)
ctx.fillPath()

// Lightning bolt badge (bottom-right) signifying instant timestamp typing
let badgeCenter = CGPoint(x: 718, y: 304)
let badgeRadius: CGFloat = 128

ctx.saveGState()
ctx.setShadow(offset: CGSize(width: 0, height: -10), blur: 20, color: NSColor.black.withAlphaComponent(0.32).cgColor)
let badgePath = CGPath(ellipseIn: CGRect(x: badgeCenter.x - badgeRadius, y: badgeCenter.y - badgeRadius, width: badgeRadius * 2, height: badgeRadius * 2), transform: nil)
ctx.addPath(badgePath)
ctx.clip()

let badgeColors = [
    NSColor(calibratedRed: 0.08, green: 0.80, blue: 0.72, alpha: 1.0).cgColor,
    NSColor(calibratedRed: 0.14, green: 0.62, blue: 0.98, alpha: 1.0).cgColor
] as CFArray
let badgeGrad = CGGradient(colorsSpace: colorSpace, colors: badgeColors, locations: [0.0, 1.0])!
ctx.drawLinearGradient(
    badgeGrad,
    start: CGPoint(x: badgeCenter.x - badgeRadius, y: badgeCenter.y + badgeRadius),
    end: CGPoint(x: badgeCenter.x + badgeRadius, y: badgeCenter.y - badgeRadius),
    options: []
)
ctx.restoreGState()

// White bolt inside badge
let bolt = CGMutablePath()
bolt.move(to: CGPoint(x: badgeCenter.x + 12, y: badgeCenter.y + 72))
bolt.addLine(to: CGPoint(x: badgeCenter.x - 48, y: badgeCenter.y - 6))
bolt.addLine(to: CGPoint(x: badgeCenter.x - 4, y: badgeCenter.y - 6))
bolt.addLine(to: CGPoint(x: badgeCenter.x - 16, y: badgeCenter.y - 74))
bolt.addLine(to: CGPoint(x: badgeCenter.x + 50, y: badgeCenter.y + 10))
bolt.addLine(to: CGPoint(x: badgeCenter.x + 4, y: badgeCenter.y + 10))
bolt.closeSubpath()

ctx.setFillColor(NSColor.white.cgColor)
ctx.addPath(bolt)
ctx.fillPath()

NSGraphicsContext.restoreGraphicsState()

let pngData = rep.representation(using: .png, properties: [:])!
try pngData.write(to: URL(fileURLWithPath: outputPath))
print("Generated icon PNG at \(outputPath)")
