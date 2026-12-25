import AppKit

enum DockIconRenderer {
    static func render(isEnabled: Bool, highlightColor: NSColor) -> NSImage {
        let size: CGFloat = 256
        let image = NSImage(size: NSSize(width: size, height: size))
        image.lockFocus()
        defer { image.unlockFocus() }

        guard let ctx = NSGraphicsContext.current?.cgContext else { return image }
        ctx.setAllowsAntialiasing(true)
        ctx.setShouldAntialias(true)

        let inset = size * 0.09
        let rect = CGRect(x: inset, y: inset, width: size - inset * 2, height: size - inset * 2)
        let cornerRadius = rect.width * 0.225
        let bgPath = CGPath(roundedRect: rect, cornerWidth: cornerRadius, cornerHeight: cornerRadius, transform: nil)

        ctx.saveGState()
        ctx.setShadow(
            offset: CGSize(width: 0, height: -size * 0.018),
            blur: size * 0.035,
            color: NSColor.black.withAlphaComponent(0.32).cgColor
        )
        ctx.addPath(bgPath)
        ctx.setFillColor(NSColor(calibratedRed: 0.12, green: 0.13, blue: 0.16, alpha: 1.0).cgColor)
        ctx.fillPath()
        ctx.restoreGState()

        ctx.saveGState()
        ctx.addPath(bgPath)
        ctx.clip()

        let topColor = isEnabled
            ? NSColor(calibratedRed: 0.18, green: 0.19, blue: 0.23, alpha: 1.0)
            : NSColor(calibratedRed: 0.20, green: 0.21, blue: 0.24, alpha: 1.0)
        let bottomColor = isEnabled
            ? NSColor(calibratedRed: 0.10, green: 0.11, blue: 0.14, alpha: 1.0)
            : NSColor(calibratedRed: 0.14, green: 0.15, blue: 0.17, alpha: 1.0)

        let colors = [topColor.cgColor, bottomColor.cgColor] as CFArray
        if let grad = CGGradient(colorsSpace: CGColorSpaceCreateDeviceRGB(), colors: colors, locations: [0.0, 1.0]) {
            ctx.drawLinearGradient(
                grad,
                start: CGPoint(x: size / 2, y: rect.maxY),
                end: CGPoint(x: size / 2, y: rect.minY),
                options: []
            )
        }

        // Document lines
        ctx.setFillColor(NSColor.white.withAlphaComponent(isEnabled ? 0.15 : 0.10).cgColor)
        let lineH = size * 0.034
        let lineX = rect.minX + rect.width * 0.14
        let fullLineW = rect.width * 0.72
        let yPositions: [CGFloat] = [0.73, 0.59, 0.45, 0.31, 0.19]
        let widths: [CGFloat] = [0.85, 0.95, 1.0, 0.80, 0.55]
        for (idx, yFrac) in yPositions.enumerated() {
            let y = rect.minY + rect.height * yFrac
            let lRect = CGRect(x: lineX, y: y, width: fullLineW * widths[idx], height: lineH)
            let lPath = CGPath(roundedRect: lRect, cornerWidth: lineH / 2, cornerHeight: lineH / 2, transform: nil)
            ctx.addPath(lPath)
            ctx.fillPath()
        }

        // Highlighter block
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

        if isEnabled {
            ctx.saveGState()
            ctx.setShadow(
                offset: .zero,
                blur: size * 0.075,
                color: highlightColor.withAlphaComponent(0.85).cgColor
            )
            ctx.addPath(hlPath)
            ctx.setFillColor(highlightColor.withAlphaComponent(0.95).cgColor)
            ctx.fillPath()
            ctx.restoreGState()
        } else {
            ctx.addPath(hlPath)
            ctx.setFillColor(NSColor(calibratedWhite: 0.46, alpha: 0.45).cgColor)
            ctx.fillPath()
            ctx.addPath(hlPath)
            ctx.setStrokeColor(NSColor(calibratedWhite: 0.65, alpha: 0.45).cgColor)
            ctx.setLineWidth(2.0)
            ctx.strokePath()
        }

        // Text bar inside block
        let innerBarH = size * 0.036
        let innerBarRect = CGRect(
            x: hlRect.minX + hlRect.width * 0.10,
            y: hlRect.midY - innerBarH / 2,
            width: hlRect.width * 0.52,
            height: innerBarH
        )
        ctx.setFillColor(
            isEnabled
                ? NSColor(calibratedRed: 0.12, green: 0.12, blue: 0.12, alpha: 0.82).cgColor
                : NSColor(calibratedWhite: 0.75, alpha: 0.45).cgColor
        )
        let innerPath = CGPath(roundedRect: innerBarRect, cornerWidth: innerBarH / 2, cornerHeight: innerBarH / 2, transform: nil)
        ctx.addPath(innerPath)
        ctx.fillPath()

        // I-beam cursor inside block
        let ibeamX = hlRect.minX + hlRect.width * 0.72
        let ibeamH = hlHeight * 0.72
        let ibeamY = hlRect.midY - ibeamH / 2
        let strokeW = max(2.0, size * 0.024)
        let capW = size * 0.068

        ctx.setStrokeColor(
            isEnabled
                ? NSColor(calibratedRed: 0.10, green: 0.10, blue: 0.12, alpha: 1.0).cgColor
                : NSColor(calibratedWhite: 0.85, alpha: 0.65).cgColor
        )
        ctx.setLineWidth(strokeW)
        ctx.setLineCap(.round)

        ctx.move(to: CGPoint(x: ibeamX, y: ibeamY))
        ctx.addLine(to: CGPoint(x: ibeamX, y: ibeamY + ibeamH))
        ctx.move(to: CGPoint(x: ibeamX - capW / 2, y: ibeamY + ibeamH))
        ctx.addLine(to: CGPoint(x: ibeamX + capW / 2, y: ibeamY + ibeamH))
        ctx.move(to: CGPoint(x: ibeamX - capW / 2, y: ibeamY))
        ctx.addLine(to: CGPoint(x: ibeamX + capW / 2, y: ibeamY))
        ctx.strokePath()

        // Subtle status dot at bottom-right
        let dotDiameter = size * 0.13
        let dotRect = CGRect(
            x: rect.maxX - dotDiameter - size * 0.06,
            y: rect.minY + size * 0.06,
            width: dotDiameter,
            height: dotDiameter
        )
        ctx.setFillColor(
            isEnabled
                ? NSColor(calibratedRed: 0.24, green: 0.86, blue: 0.42, alpha: 1.0).cgColor
                : NSColor(calibratedWhite: 0.45, alpha: 0.90).cgColor
        )
        ctx.fillEllipse(in: dotRect)
        ctx.setStrokeColor(NSColor.black.withAlphaComponent(0.35).cgColor)
        ctx.setLineWidth(2.0)
        ctx.strokeEllipse(in: dotRect)

        // Squircle border
        ctx.addPath(bgPath)
        ctx.setStrokeColor(NSColor.white.withAlphaComponent(0.14).cgColor)
        ctx.setLineWidth(2.0)
        ctx.strokePath()

        ctx.restoreGState()
        return image
    }
}
