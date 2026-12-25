import AppKit
import CoreGraphics

/// 截图选区 + 矢量标注（矩形/圆形/箭头/画笔）高精度合成与绘制工具
public enum AnnotationRenderer {
    /// 在当前 AppKit 绘图上下文（左下原点，点坐标）中绘制单个标注
    public static func draw(_ item: AnnotationItem, in context: CGContext) {
        guard !item.points.isEmpty else { return }
        context.saveGState()
        context.setStrokeColor(item.color.cgColor)
        context.setFillColor(item.color.cgColor)
        context.setLineWidth(item.lineWidth)
        context.setLineCap(.round)
        context.setLineJoin(.round)

        switch item.kind {
        case .rectangle:
            let rect = item.boundingRect
            guard rect.width > 0.5, rect.height > 0.5 else { break }
            context.stroke(rect)

        case .ellipse:
            let rect = item.boundingRect
            guard rect.width > 0.5, rect.height > 0.5 else { break }
            context.strokeEllipse(in: rect)

        case .arrow:
            if let start = item.points.first, let end = item.points.last {
                drawArrow(from: start, to: end, lineWidth: item.lineWidth, in: context)
            }

        case .pen:
            guard item.points.count >= 2 else {
                if let p = item.points.first {
                    let r = item.lineWidth / 2
                    context.fillEllipse(in: CGRect(x: p.x - r, y: p.y - r, width: item.lineWidth, height: item.lineWidth))
                }
                break
            }
            context.beginPath()
            context.move(to: item.points[0])
            for i in 1..<item.points.count {
                let prev = item.points[i - 1]
                let curr = item.points[i]
                let mid = CGPoint(x: (prev.x + curr.x) / 2, y: (prev.y + curr.y) / 2)
                context.addQuadCurve(to: mid, control: prev)
            }
            if let last = item.points.last {
                context.addLine(to: last)
            }
            context.strokePath()

        case .text:
            drawTextAnnotation(item, in: context)
        }

        context.restoreGState()
    }

    public static func textAttributes(color: NSColor, fontSize: CGFloat) -> [NSAttributedString.Key: Any] {
        let font = NSFont(name: "PingFangSC-Medium", size: fontSize)
            ?? NSFont.systemFont(ofSize: fontSize, weight: .medium)
        let style = NSMutableParagraphStyle()
        style.lineSpacing = 3
        let shadow = NSShadow()
        shadow.shadowColor = NSColor.black.withAlphaComponent(0.28)
        shadow.shadowOffset = NSSize(width: 0, height: -1)
        shadow.shadowBlurRadius = 2
        return [
            .font: font,
            .foregroundColor: color,
            .paragraphStyle: style,
            .shadow: shadow
        ]
    }

    /// 计算文字块在 AppKit 左下原点坐标系中的外接矩形（供绘制、点击命中和拖拽移位共用）
    public static func textBoundingRect(for item: AnnotationItem) -> CGRect {
        guard item.kind == .text, let topLeft = item.points.first, let text = item.text, !text.isEmpty else {
            return .zero
        }
        let attrs = textAttributes(color: item.color, fontSize: item.fontSize)
        let measured = (text as NSString).boundingRect(
            with: CGSize(width: 1200, height: CGFloat.greatestFiniteMagnitude),
            options: [.usesLineFragmentOrigin, .usesFontLeading],
            attributes: attrs
        )
        let w = max(24, ceil(measured.width) + 10)
        let h = max(item.fontSize + 8, ceil(measured.height) + 6)
        return CGRect(x: topLeft.x, y: topLeft.y - h, width: w, height: h)
    }

    private static func drawTextAnnotation(_ item: AnnotationItem, in context: CGContext) {
        guard let text = item.text, !text.isEmpty else { return }
        let rect = textBoundingRect(for: item)
        guard rect.width > 1, rect.height > 1 else { return }

        let attrs = textAttributes(color: item.color, fontSize: item.fontSize)
        let nsCtx = NSGraphicsContext(cgContext: context, flipped: false)
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = nsCtx
        (text as NSString).draw(
            with: rect.insetBy(dx: 4, dy: 2),
            options: [.usesLineFragmentOrigin, .usesFontLeading],
            attributes: attrs
        )
        NSGraphicsContext.restoreGraphicsState()
    }

    private static func drawArrow(from start: CGPoint, to end: CGPoint, lineWidth: CGFloat, in context: CGContext) {
        let dx = end.x - start.x
        let dy = end.y - start.y
        let length = hypot(dx, dy)
        guard length > 2 else { return }

        let angle = atan2(dy, dx)
        let headLength = max(14, lineWidth * 4.5)
        let headWidth = max(10, lineWidth * 3.2)

        // 箭杆稍微回缩到箭头内部，避免尖端露圆头
        let shaftEnd = CGPoint(
            x: end.x - cos(angle) * (headLength * 0.65),
            y: end.y - sin(angle) * (headLength * 0.65)
        )

        context.beginPath()
        context.move(to: start)
        context.addLine(to: shaftEnd)
        context.strokePath()

        let baseCenter = CGPoint(
            x: end.x - cos(angle) * headLength,
            y: end.y - sin(angle) * headLength
        )
        let perpX = -sin(angle) * (headWidth / 2)
        let perpY = cos(angle) * (headWidth / 2)

        let p1 = CGPoint(x: baseCenter.x + perpX, y: baseCenter.y + perpY)
        let p2 = CGPoint(x: baseCenter.x - perpX, y: baseCenter.y - perpY)

        context.beginPath()
        context.move(to: end)
        context.addLine(to: p1)
        context.addLine(to: p2)
        context.closePath()
        context.fillPath()
    }

    /// 将整屏图像中的选区 + 选区内的全部标注合成为 Retina 高清 CGImage
    public static func renderFinalImage(
        fullScreenImage: CGImage,
        screenSize: CGSize,
        selectionRect: CGRect,
        annotations: [AnnotationItem]
    ) -> CGImage? {
        guard selectionRect.width >= 2, selectionRect.height >= 2,
              screenSize.width > 0, screenSize.height > 0 else {
            return nil
        }

        let scaleX = CGFloat(fullScreenImage.width) / screenSize.width
        let scaleY = CGFloat(fullScreenImage.height) / screenSize.height

        let outWidth = max(1, Int(round(selectionRect.width * scaleX)))
        let outHeight = max(1, Int(round(selectionRect.height * scaleY)))

        // 裁剪选区底图
        let pixelX = max(0, selectionRect.origin.x * scaleX)
        let pixelY = max(0, (screenSize.height - selectionRect.maxY) * scaleY)
        let pixelW = min(CGFloat(fullScreenImage.width) - pixelX, selectionRect.width * scaleX)
        let pixelH = min(CGFloat(fullScreenImage.height) - pixelY, selectionRect.height * scaleY)
        guard let cropped = fullScreenImage.cropping(to: CGRect(x: pixelX, y: pixelY, width: pixelW, height: pixelH).integral) else {
            return nil
        }

        let colorSpace = CGColorSpace(name: CGColorSpace.sRGB)!
        guard let ctx = CGContext(
            data: nil,
            width: outWidth,
            height: outHeight,
            bitsPerComponent: 8,
            bytesPerRow: outWidth * 4,
            space: colorSpace,
            bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
        ) else {
            return cropped
        }

        ctx.interpolationQuality = .high
        ctx.draw(cropped, in: CGRect(x: 0, y: 0, width: outWidth, height: outHeight))

        // 将坐标系映射到与 AppKit 相同的选区点坐标（左下为原点，单位为 points）
        ctx.scaleBy(x: scaleX, y: scaleY)
        ctx.translateBy(x: -selectionRect.origin.x, y: -selectionRect.origin.y)

        for annotation in annotations {
            draw(annotation, in: ctx)
        }

        return ctx.makeImage()
    }

    /// 在已经生成的选区底图（如原位中文翻译图）上叠加标注，导出最终高清图
    public static func renderAnnotations(
        onRegionImage regionImage: CGImage,
        selectionRect: CGRect,
        annotations: [AnnotationItem]
    ) -> CGImage? {
        guard !annotations.isEmpty else { return regionImage }
        guard selectionRect.width >= 2, selectionRect.height >= 2 else { return regionImage }

        let outWidth = regionImage.width
        let outHeight = regionImage.height
        let scaleX = CGFloat(outWidth) / selectionRect.width
        let scaleY = CGFloat(outHeight) / selectionRect.height

        let colorSpace = CGColorSpace(name: CGColorSpace.sRGB)!
        guard let ctx = CGContext(
            data: nil,
            width: outWidth,
            height: outHeight,
            bitsPerComponent: 8,
            bytesPerRow: outWidth * 4,
            space: colorSpace,
            bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
        ) else {
            return regionImage
        }

        ctx.interpolationQuality = .high
        ctx.draw(regionImage, in: CGRect(x: 0, y: 0, width: outWidth, height: outHeight))
        ctx.scaleBy(x: scaleX, y: scaleY)
        ctx.translateBy(x: -selectionRect.origin.x, y: -selectionRect.origin.y)

        for annotation in annotations {
            draw(annotation, in: ctx)
        }
        return ctx.makeImage() ?? regionImage
    }
}
