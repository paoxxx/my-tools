import Cocoa

// 使用原生 CoreGraphics 绘制高亮炫彩多巴胺风格 macOS 应用图标（全套 Retina iconset）
func drawIcon(pixelSize: Int, to url: URL) {
    let s = CGFloat(pixelSize)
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
    ) else { return }

    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
    let ctx = NSGraphicsContext.current!.cgContext

    // 1. macOS 图标标准留白 + 圆角超椭圆底板
    let inset = s * 0.08
    let cardRect = CGRect(x: inset, y: inset, width: s - inset * 2, height: s - inset * 2)
    let cornerR = cardRect.width * 0.225
    let outerPath = NSBezierPath(roundedRect: cardRect, xRadius: cornerR, yRadius: cornerR)

    // 亮丽多巴胺彩虹渐变底（粉 -> 紫 -> 晴空青）
    ctx.saveGState()
    outerPath.addClip()
    let colors = [
        NSColor(calibratedRed: 1.00, green: 0.24, blue: 0.55, alpha: 1.0).cgColor,
        NSColor(calibratedRed: 1.00, green: 0.54, blue: 0.18, alpha: 1.0).cgColor,
        NSColor(calibratedRed: 0.55, green: 0.36, blue: 0.96, alpha: 1.0).cgColor,
        NSColor(calibratedRed: 0.00, green: 0.78, blue: 0.92, alpha: 1.0).cgColor
    ] as CFArray
    let grad = CGGradient(colorsSpace: CGColorSpaceCreateDeviceRGB(), colors: colors, locations: [0.0, 0.35, 0.72, 1.0])!
    ctx.drawLinearGradient(
        grad,
        start: CGPoint(x: cardRect.minX, y: cardRect.maxY),
        end: CGPoint(x: cardRect.maxX, y: cardRect.minY),
        options: []
    )
    ctx.restoreGState()

    // 2. 内部洁白圆角日程表卡片
    let innerPad = s * 0.165
    let boardRect = CGRect(x: innerPad, y: innerPad, width: s - innerPad * 2, height: s - innerPad * 2)
    let boardPath = NSBezierPath(roundedRect: boardRect, xRadius: s * 0.11, yRadius: s * 0.11)
    ctx.saveGState()
    ctx.setShadow(offset: CGSize(width: 0, height: -s * 0.02), blur: s * 0.04, color: NSColor(white: 0, alpha: 0.18).cgColor)
    NSColor(white: 1.0, alpha: 0.96).setFill()
    boardPath.fill()
    ctx.restoreGState()

    // 3. 顶部日程小横条 + 两个圆润装订扣
    ctx.saveGState()
    boardPath.addClip()
    let headerH = boardRect.height * 0.25
    let headerRect = CGRect(x: boardRect.minX, y: boardRect.maxY - headerH, width: boardRect.width, height: headerH)
    let headerColors = [
        NSColor(calibratedRed: 1.00, green: 0.24, blue: 0.55, alpha: 1.0).cgColor,
        NSColor(calibratedRed: 1.00, green: 0.48, blue: 0.16, alpha: 1.0).cgColor
    ] as CFArray
    let headerGrad = CGGradient(colorsSpace: CGColorSpaceCreateDeviceRGB(), colors: headerColors, locations: [0, 1])!
    ctx.drawLinearGradient(headerGrad, start: CGPoint(x: headerRect.minX, y: headerRect.midY), end: CGPoint(x: headerRect.maxX, y: headerRect.midY), options: [])

    // 顶部白色小点装饰
    let dotR = s * 0.024
    for i in 0..<3 {
        let dx = headerRect.minX + boardRect.width * (0.24 + CGFloat(i) * 0.26)
        let dy = headerRect.midY
        NSColor(white: 1.0, alpha: 0.92).setFill()
        NSBezierPath(ovalIn: CGRect(x: dx - dotR, y: dy - dotR, width: dotR * 2, height: dotR * 2)).fill()
    }

    // 4. 课表内部的 5 块炫彩多巴胺课程积木
    let contentTop = headerRect.minY - boardRect.height * 0.07
    let padX = boardRect.width * 0.08
    let gap = boardRect.width * 0.05
    let colW = (boardRect.width - padX * 2 - gap * 2) / 3.0
    let bodyH = contentTop - (boardRect.minY + boardRect.height * 0.08)

    struct Block {
        let col: Int
        let yFrac: CGFloat // 从上往下 0..1
        let hFrac: CGFloat
        let color: NSColor
    }

    let blocks: [Block] = [
        Block(col: 0, yFrac: 0.00, hFrac: 0.50, color: NSColor(calibratedRed: 1.00, green: 0.24, blue: 0.55, alpha: 1)), // 粉
        Block(col: 0, yFrac: 0.58, hFrac: 0.42, color: NSColor(calibratedRed: 1.00, green: 0.74, blue: 0.00, alpha: 1)), // 黄
        Block(col: 1, yFrac: 0.14, hFrac: 0.62, color: NSColor(calibratedRed: 0.00, green: 0.74, blue: 0.92, alpha: 1)), // 青
        Block(col: 2, yFrac: 0.00, hFrac: 0.38, color: NSColor(calibratedRed: 0.00, green: 0.80, blue: 0.58, alpha: 1)), // 薄荷绿
        Block(col: 2, yFrac: 0.46, hFrac: 0.54, color: NSColor(calibratedRed: 0.55, green: 0.36, blue: 0.96, alpha: 1)), // 香芋紫
    ]

    for b in blocks {
        let bx = boardRect.minX + padX + CGFloat(b.col) * (colW + gap)
        let bh = bodyH * b.hFrac
        let by = contentTop - bodyH * b.yFrac - bh
        let rect = CGRect(x: bx, y: by, width: colW, height: bh)
        b.color.setFill()
        NSBezierPath(roundedRect: rect, xRadius: s * 0.032, yRadius: s * 0.032).fill()
    }
    ctx.restoreGState()

    NSGraphicsContext.restoreGraphicsState()

    if let png = rep.representation(using: .png, properties: [:]) {
        try? png.write(to: url)
    }
}

let outDir = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true)
try? FileManager.default.createDirectory(at: outDir, withIntermediateDirectories: true)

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
    ("icon_512x512@2x.png", 1024),
]

for (name, px) in specs {
    drawIcon(pixelSize: px, to: outDir.appendingPathComponent(name))
}
print("Iconset generated at \(outDir.path)")
