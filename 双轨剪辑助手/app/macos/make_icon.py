#!/usr/bin/env python3
"""Generate a clean macOS .icns app icon for 双轨剪辑助手 using CoreGraphics/Quartz or pure PNG."""
import os
import subprocess
import sys

def generate_icon(out_icns: str):
    # Use Swift + AppKit to render a crisp 1024x1024 macOS rounded-squircle icon with dual audio waveforms!
    swift_code = r'''
import Cocoa

let size = CGFloat(1024)
let rep = NSBitmapImageRep(
    bitmapDataPlanes: nil,
    pixelsWide: Int(size),
    pixelsHigh: Int(size),
    bitsPerSample: 8,
    samplesPerPixel: 4,
    hasAlpha: true,
    isPlanar: false,
    colorSpaceName: .calibratedRGB,
    bytesPerRow: 0,
    bitsPerPixel: 0
)!

NSGraphicsContext.saveGraphicsState()
NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)

let rect = NSRect(x: 64, y: 64, width: 896, height: 896)
let bgPath = NSBezierPath(roundedRect: rect, xRadius: 200, yRadius: 200)

// Deep slate gradient background
let bgGrad = NSGradient(colors: [
    NSColor(calibratedRed: 0.08, green: 0.10, blue: 0.16, alpha: 1.0),
    NSColor(calibratedRed: 0.13, green: 0.16, blue: 0.25, alpha: 1.0)
])!
bgGrad.draw(in: bgPath, angle: 90)

// Subtle inner border
NSColor(calibratedWhite: 1.0, alpha: 0.12).setStroke()
bgPath.lineWidth = 8
bgPath.stroke()

// Helper to draw a track lane + waveform bars
func drawTrack(yCenter: CGFloat, barHeights: [CGFloat], startColor: NSColor, endColor: NSColor) {
    let laneRect = NSRect(x: 150, y: yCenter - 110, width: 724, height: 220)
    let lanePath = NSBezierPath(roundedRect: laneRect, xRadius: 44, yRadius: 44)
    NSColor(calibratedWhite: 1.0, alpha: 0.06).setFill()
    lanePath.fill()
    startColor.withAlphaComponent(0.38).setStroke()
    lanePath.lineWidth = 5
    lanePath.stroke()

    let grad = NSGradient(starting: startColor, ending: endColor)!
    let count = barHeights.count
    let spacing: CGFloat = 34
    let barW: CGFloat = 20
    let totalW = CGFloat(count - 1) * spacing + barW
    let startX = 512 - totalW / 2

    for i in 0..<count {
        let h = barHeights[i]
        let bx = startX + CGFloat(i) * spacing
        let barRect = NSRect(x: bx, y: yCenter - h / 2, width: barW, height: h)
        let barPath = NSBezierPath(roundedRect: barRect, xRadius: barW / 2, yRadius: barW / 2)
        grad.draw(in: barPath, angle: 90)
    }
}

// Top Track (Teacher - Blue): active on left, silent on right
let teacherBars: [CGFloat] = [28, 76, 130, 162, 118, 152, 86, 48, 22, 16, 16, 16, 16, 16, 16, 16, 16, 16]
drawTrack(
    yCenter: 650,
    barHeights: teacherBars,
    startColor: NSColor(calibratedRed: 0.23, green: 0.51, blue: 0.96, alpha: 1.0),
    endColor: NSColor(calibratedRed: 0.38, green: 0.78, blue: 0.98, alpha: 1.0)
)

// Bottom Track (Student - Amber): silent on left, active on right
let studentBars: [CGFloat] = [16, 16, 16, 16, 16, 16, 16, 16, 16, 36, 98, 156, 128, 166, 114, 72, 42, 20]
drawTrack(
    yCenter: 374,
    barHeights: studentBars,
    startColor: NSColor(calibratedRed: 0.96, green: 0.62, blue: 0.04, alpha: 1.0),
    endColor: NSColor(calibratedRed: 0.99, green: 0.79, blue: 0.24, alpha: 1.0)
)

// Center vertical split scissor/playhead line
let lineRect = NSRect(x: 506, y: 170, width: 12, height: 684)
let linePath = NSBezierPath(roundedRect: lineRect, xRadius: 6, yRadius: 6)
NSColor(calibratedWhite: 1.0, alpha: 0.85).setFill()
linePath.fill()

NSGraphicsContext.restoreGraphicsState()

let pngData = rep.representation(using: .png, properties: [:])!
let outPath = CommandLine.arguments[1]
try! pngData.write(to: URL(fileURLWithPath: outPath))
'''
    base_dir = os.path.dirname(os.path.abspath(out_icns))
    iconset = os.path.join(base_dir, "AppIcon.iconset")
    os.makedirs(iconset, exist_ok=True)
    png_1024 = os.path.join(base_dir, "icon_1024.png")
    swift_file = os.path.join(base_dir, "_render_icon.swift")
    with open(swift_file, "w") as f:
        f.write(swift_code)
    subprocess.run(["swift", swift_file, png_1024], check=True)

    sizes = [
        ("icon_16x16.png", 16),
        ("icon_16x16@2x.png", 32),
        ("icon_32x32.png", 32),
        ("icon_32x32@2x.png", 64),
        ("icon_128x128.png", 128),
        ("icon_128x128@2x.png", 256),
        ("icon_256x256.png", 256),
        ("icon_256x256@2x.png", 512),
        ("icon_512x512.png", 512),
        ("icon_512x512@2x.png", 1024),
    ]
    for fname, px in sizes:
        subprocess.run(
            ["sips", "-z", str(px), str(px), png_1024, "--out", os.path.join(iconset, fname)],
            check=True,
            stdout=subprocess.DEVNULL,
        )
    subprocess.run(["iconutil", "-c", "icns", iconset, "-o", out_icns], check=True)
    os.remove(swift_file)
    print(f"Generated {out_icns}")

if __name__ == "__main__":
    generate_icon(sys.argv[1])
