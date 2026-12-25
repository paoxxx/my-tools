import AppKit
import CoreGraphics

guard CommandLine.arguments.count >= 2 else {
    fputs("Usage: swift generate_icon.swift <output.png>\n", stderr)
    exit(1)
}
let outputPath = CommandLine.arguments[1]

let size: CGFloat = 1024
let rep = NSBitmapImageRep(
    bitmapDataPlanes: nil,
    pixelsWide: Int(size),
    pixelsHigh: Int(size),
    bitsPerSample: 8,
    samplesPerPixel: 4,
    hasAlpha: true,
    isPlanar: false,
    colorSpaceName: .deviceRGB,
    bytesPerRow: 0,
    bitsPerPixel: 0
)!

NSGraphicsContext.saveGraphicsState()
let ctx = NSGraphicsContext(bitmapImageRep: rep)!
NSGraphicsContext.current = ctx
let cg = ctx.cgContext

// Outer macOS squircle padding (standard Apple icon grid ~100px margin)
let inset: CGFloat = 96
let iconRect = CGRect(x: inset, y: inset, width: size - inset * 2, height: size - inset * 2)
let radius: CGFloat = 188

// Drop shadow
cg.saveGState()
cg.setShadow(offset: CGSize(width: 0, height: -18), blur: 36, color: NSColor(white: 0, alpha: 0.22).cgColor)
let bgPath = NSBezierPath(roundedRect: iconRect, xRadius: radius, yRadius: radius)
NSColor.white.setFill()
bgPath.fill()
cg.restoreGState()

// Clip to rounded icon
cg.saveGState()
bgPath.addClip()

// Clean warm paper white background
NSColor(calibratedRed: 0.992, green: 0.992, blue: 0.985, alpha: 1.0).setFill()
cg.fill(iconRect)

// Signature iOS Notes yellow header band
let headerHeight: CGFloat = 228
let headerRect = CGRect(x: iconRect.minX, y: iconRect.maxY - headerHeight, width: iconRect.width, height: headerHeight)
let gradient = NSGradient(
    starting: NSColor(calibratedRed: 0.98, green: 0.80, blue: 0.16, alpha: 1.0),
    ending: NSColor(calibratedRed: 0.93, green: 0.69, blue: 0.06, alpha: 1.0)
)!
gradient.draw(in: headerRect, angle: -90)

// Subtle perforated separator line below yellow header
let sepY = iconRect.maxY - headerHeight
NSColor(calibratedWhite: 0.82, alpha: 0.9).setStroke()
let sepPath = NSBezierPath()
sepPath.lineWidth = 4
sepPath.setLineDash([12, 12], count: 2, phase: 0)
sepPath.move(to: CGPoint(x: iconRect.minX + 36, y: sepY - 12))
sepPath.line(to: CGPoint(x: iconRect.maxX - 36, y: sepY - 12))
sepPath.stroke()

// Subtle ruled note lines
NSColor(calibratedWhite: 0.88, alpha: 0.9).setStroke()
for i in 1...4 {
    let y = sepY - CGFloat(i) * 124
    let line = NSBezierPath()
    line.lineWidth = 3.5
    line.move(to: CGPoint(x: iconRect.minX + 68, y: y))
    line.line(to: CGPoint(x: iconRect.maxX - 68, y: y))
    line.stroke()
}

// Simulated bold Chinese title & body bars
NSColor(calibratedWhite: 0.18, alpha: 0.9).setFill()
NSBezierPath(roundedRect: CGRect(x: iconRect.minX + 86, y: sepY - 94, width: 390, height: 34), xRadius: 17, yRadius: 17).fill()

NSColor(calibratedWhite: 0.45, alpha: 0.65).setFill()
NSBezierPath(roundedRect: CGRect(x: iconRect.minX + 86, y: sepY - 216, width: 540, height: 22), xRadius: 11, yRadius: 11).fill()
NSBezierPath(roundedRect: CGRect(x: iconRect.minX + 86, y: sepY - 340, width: 460, height: 22), xRadius: 11, yRadius: 11).fill()
NSBezierPath(roundedRect: CGRect(x: iconRect.minX + 86, y: sepY - 464, width: 320, height: 22), xRadius: 11, yRadius: 11).fill()

// Xiaohongshu signature coral-red 3:4 crop badge in bottom-right corner
let badgeW: CGFloat = 248
let badgeH: CGFloat = 290
let badgeRect = CGRect(x: iconRect.maxX - badgeW - 56, y: iconRect.minY + 56, width: badgeW, height: badgeH)

cg.saveGState()
cg.setShadow(offset: CGSize(width: 0, height: -10), blur: 24, color: NSColor(calibratedRed: 0.95, green: 0.14, blue: 0.26, alpha: 0.35).cgColor)
let badgePath = NSBezierPath(roundedRect: badgeRect, xRadius: 46, yRadius: 46)
let badgeGrad = NSGradient(
    starting: NSColor(calibratedRed: 1.0, green: 0.22, blue: 0.34, alpha: 1.0),
    ending: NSColor(calibratedRed: 0.89, green: 0.10, blue: 0.22, alpha: 1.0)
)!
badgeGrad.draw(in: badgePath, angle: -60)
cg.restoreGState()

// Draw crisp "3:4" label + crop corner brackets inside badge
let bracketInset: CGFloat = 34
let bLen: CGFloat = 34
let bRect = badgeRect.insetBy(dx: bracketInset, dy: bracketInset)
NSColor.white.withAlphaComponent(0.92).setStroke()
let bPath = NSBezierPath()
bPath.lineWidth = 10
bPath.lineCapStyle = .round
bPath.lineJoinStyle = .round
// Top-left
bPath.move(to: CGPoint(x: bRect.minX, y: bRect.maxY - bLen))
bPath.line(to: CGPoint(x: bRect.minX, y: bRect.maxY))
bPath.line(to: CGPoint(x: bRect.minX + bLen, y: bRect.maxY))
// Top-right
bPath.move(to: CGPoint(x: bRect.maxX - bLen, y: bRect.maxY))
bPath.line(to: CGPoint(x: bRect.maxX, y: bRect.maxY))
bPath.line(to: CGPoint(x: bRect.maxX, y: bRect.maxY - bLen))
// Bottom-left
bPath.move(to: CGPoint(x: bRect.minX, y: bRect.minY + bLen))
bPath.line(to: CGPoint(x: bRect.minX, y: bRect.minY))
bPath.line(to: CGPoint(x: bRect.minX + bLen, y: bRect.minY))
// Bottom-right
bPath.move(to: CGPoint(x: bRect.maxX - bLen, y: bRect.minY))
bPath.line(to: CGPoint(x: bRect.maxX, y: bRect.minY))
bPath.line(to: CGPoint(x: bRect.maxX, y: bRect.minY + bLen))
bPath.stroke()

let textAttrs: [NSAttributedString.Key: Any] = [
    .font: NSFont.systemFont(ofSize: 82, weight: .heavy),
    .foregroundColor: NSColor.white
]
let label = "3:4" as NSString
let tSize = label.size(withAttributes: textAttrs)
label.draw(
    at: CGPoint(x: badgeRect.midX - tSize.width / 2, y: badgeRect.midY - tSize.height / 2 + 2),
    withAttributes: textAttrs
)

cg.restoreGState()

// Subtle inner rim highlight
NSColor(white: 0.0, alpha: 0.08).setStroke()
bgPath.lineWidth = 3
bgPath.stroke()

NSGraphicsContext.restoreGraphicsState()

let pngData = rep.representation(using: .png, properties: [:])!
try pngData.write(to: URL(fileURLWithPath: outputPath))
print("Generated app icon -> \(outputPath)")
