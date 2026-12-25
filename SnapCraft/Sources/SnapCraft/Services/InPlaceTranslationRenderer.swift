import AppKit
import CoreGraphics
import Foundation

/// 原位文字替换渲染器：智能采样原图背景色擦除英文，再自适应字号在原位置精准排版简体中文
public enum InPlaceTranslationRenderer {
    public static func renderTranslatedImage(
        original: CGImage,
        blocks: [RecognizedTextBlock]
    ) -> CGImage {
        let width = original.width
        let height = original.height
        guard width > 0, height > 0, !blocks.isEmpty else { return original }

        let colorSpace = CGColorSpace(name: CGColorSpace.sRGB)!
        let bytesPerPixel = 4
        let bytesPerRow = width * bytesPerPixel
        var pixelBuffer = [UInt8](repeating: 0, count: height * bytesPerRow)

        guard let ctx = CGContext(
            data: &pixelBuffer,
            width: width,
            height: height,
            bitsPerComponent: 8,
            bytesPerRow: bytesPerRow,
            space: colorSpace,
            bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
        ) else {
            return original
        }

        ctx.interpolationQuality = .high
        ctx.draw(original, in: CGRect(x: 0, y: 0, width: width, height: height))

        // 采样原始像素副本用于准确的边缘背景色估计（避免后续绘制污染相邻块采样）
        let originalPixels = pixelBuffer

        // 绑定 AppKit 图形上下文，方便使用高质量 NSAttributedString 中文断行与排版
        let nsContext = NSGraphicsContext(cgContext: ctx, flipped: false)
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = nsContext

        for block in blocks {
            guard let zh = block.translatedText?.trimmingCharacters(in: .whitespacesAndNewlines),
                  !zh.isEmpty else { continue }

            // Vision normalizedBox 原点在左下角，与未翻转的 CGContext 坐标系完全一致！
            let rawRect = CGRect(
                x: block.normalizedBox.origin.x * CGFloat(width),
                y: block.normalizedBox.origin.y * CGFloat(height),
                width: block.normalizedBox.width * CGFloat(width),
                height: block.normalizedBox.height * CGFloat(height)
            )

            // 适度外扩一点，彻底覆盖英文字母的上下延展部分
            let padX = max(3.0, min(8.0, rawRect.height * 0.14))
            let padY = max(2.0, min(6.0, rawRect.height * 0.12))
            let box = rawRect.insetBy(dx: -padX, dy: -padY)
                .intersection(CGRect(x: 0, y: 0, width: CGFloat(width), height: CGFloat(height)))
            guard box.width >= 4, box.height >= 4 else { continue }

            // 1. 采样矩形四边外缘主背景色
            let bgColor = sampleEdgeBackgroundColor(
                pixels: originalPixels,
                imageWidth: width,
                imageHeight: height,
                cgRectBottomLeft: box
            )

            // 2. 用带轻微圆角的背景色平滑覆盖原英文
            let cornerRadius = min(6.0, box.height * 0.22)
            let bgPath = NSBezierPath(roundedRect: box, xRadius: cornerRadius, yRadius: cornerRadius)
            bgColor.setFill()
            bgPath.fill()

            // 3. 自动依据背景明暗选择高对比度中文文字色
            let textColor = contrastingTextColor(for: bgColor)

            // 4. 自适应字号，确保翻译后的简体中文完整排版于原区域内不溢出
            let textInsetX = max(2.0, padX * 0.5)
            let textInsetY = max(1.0, padY * 0.35)
            let textArea = box.insetBy(dx: textInsetX, dy: textInsetY)
            drawFittedChineseText(zh, in: textArea, color: textColor)
        }

        NSGraphicsContext.restoreGraphicsState()
        return ctx.makeImage() ?? original
    }

    // MARK: - 边缘背景色中位数采样

    private static func sampleEdgeBackgroundColor(
        pixels: [UInt8],
        imageWidth: Int,
        imageHeight: Int,
        cgRectBottomLeft rect: CGRect
    ) -> NSColor {
        // CGContext 内存布局中 row 0 对应图像顶部（y = imageHeight - 1）
        let left = max(0, Int(floor(rect.minX)) - 2)
        let right = min(imageWidth - 1, Int(ceil(rect.maxX)) + 2)
        let topRow = max(0, imageHeight - 1 - Int(ceil(rect.maxY)) - 2)
        let bottomRow = min(imageHeight - 1, imageHeight - 1 - Int(floor(rect.minY)) + 2)

        var rs: [UInt8] = []
        var gs: [UInt8] = []
        var bs: [UInt8] = []

        func collect(x: Int, row: Int) {
            guard x >= 0, x < imageWidth, row >= 0, row < imageHeight else { return }
            let offset = (row * imageWidth + x) * 4
            guard offset + 2 < pixels.count else { return }
            rs.append(pixels[offset])
            gs.append(pixels[offset + 1])
            bs.append(pixels[offset + 2])
        }

        let stepX = max(1, (right - left) / 16)
        for x in stride(from: left, through: right, by: stepX) {
            collect(x: x, row: topRow)
            collect(x: x, row: bottomRow)
        }

        let stepY = max(1, (bottomRow - topRow) / 10)
        for row in stride(from: topRow, through: bottomRow, by: stepY) {
            collect(x: left, row: row)
            collect(x: right, row: row)
        }

        guard !rs.isEmpty else { return NSColor.white }
        rs.sort(); gs.sort(); bs.sort()
        let mid = rs.count / 2
        return NSColor(
            srgbRed: CGFloat(rs[mid]) / 255.0,
            green: CGFloat(gs[mid]) / 255.0,
            blue: CGFloat(bs[mid]) / 255.0,
            alpha: 1.0
        )
    }

    private static func contrastingTextColor(for background: NSColor) -> NSColor {
        guard let rgb = background.usingColorSpace(.sRGB) else { return .black }
        let luminance = 0.299 * rgb.redComponent + 0.587 * rgb.greenComponent + 0.114 * rgb.blueComponent
        if luminance < 0.52 {
            return NSColor(srgbRed: 0.96, green: 0.97, blue: 0.98, alpha: 1.0)
        } else {
            return NSColor(srgbRed: 0.08, green: 0.09, blue: 0.11, alpha: 1.0)
        }
    }

    // MARK: - 自适应字号中文排版

    private static func drawFittedChineseText(_ text: String, in rect: CGRect, color: NSColor) {
        guard rect.width >= 4, rect.height >= 4 else { return }

        let paragraphStyle = NSMutableParagraphStyle()
        paragraphStyle.lineBreakMode = .byCharWrapping
        paragraphStyle.alignment = .left
        paragraphStyle.lineSpacing = 1.5

        let maxFontSize = max(12.0, min(rect.height * 0.88, 72.0))
        let minFontSize: CGFloat = 10.0

        var bestFont = NSFont(name: "PingFangSC-Regular", size: minFontSize) ?? NSFont.systemFont(ofSize: minFontSize)
        var bestTextHeight: CGFloat = rect.height

        var low = minFontSize
        var high = maxFontSize

        // 二分查找能完整放进目标矩形的最大字号
        for _ in 0..<10 {
            let mid = (low + high) / 2
            let font = NSFont(name: "PingFangSC-Regular", size: mid) ?? NSFont.systemFont(ofSize: mid, weight: .regular)
            let attrs: [NSAttributedString.Key: Any] = [
                .font: font,
                .foregroundColor: color,
                .paragraphStyle: paragraphStyle
            ]
            let bounding = (text as NSString).boundingRect(
                with: CGSize(width: rect.width, height: .greatestFiniteMagnitude),
                options: [.usesLineFragmentOrigin, .usesFontLeading],
                attributes: attrs
            )
            if bounding.height <= rect.height * 1.04 && bounding.width <= rect.width * 1.02 {
                bestFont = font
                bestTextHeight = bounding.height
                low = mid
            } else {
                high = mid
            }
        }

        let finalAttrs: [NSAttributedString.Key: Any] = [
            .font: bestFont,
            .foregroundColor: color,
            .paragraphStyle: paragraphStyle
        ]

        // 垂直居中绘制（AppKit 非翻转坐标系中，从底向上计算）
        let drawHeight = min(rect.height, bestTextHeight + 2)
        let yOffset = (rect.height - drawHeight) / 2
        let drawRect = CGRect(
            x: rect.origin.x,
            y: rect.origin.y + yOffset,
            width: rect.width,
            height: drawHeight
        )
        (text as NSString).draw(
            with: drawRect,
            options: [.usesLineFragmentOrigin, .usesFontLeading],
            attributes: finalAttrs
        )
    }
}
