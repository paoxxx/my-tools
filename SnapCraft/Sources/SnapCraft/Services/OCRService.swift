import AppKit
import CoreGraphics
import Foundation
import Vision

/// 基于 Apple Vision 的本地离线高精度 OCR 识别与智能段落聚合
/// 内置：标准 sRGB 预处理、边缘留白与小图放大增强、自动语言检测、零小字过滤阈值及双级兜底识别
public enum OCRService {
    /// 识别图像中的文字块（带精确 Vision 归一化坐标，左下角原点，已自动反算回原图坐标系）
    public static func recognizeTextBlocks(
        in cgImage: CGImage,
        languages: [String] = ["zh-Hans", "en-US", "zh-Hant"],
        mergeParagraphs: Bool = true
    ) async throws -> [RecognizedTextBlock] {
        try await withCheckedThrowingContinuation { continuation in
            DispatchQueue.global(qos: .userInitiated).async {
                do {
                    // 1. 预处理图像：标准化 sRGB + 添加适当留白 + 小图自动放大，大幅提升边缘/单行/小字识别率
                    let prepared = prepareImageForVision(cgImage)

                    // 2. 首选高精度识别
                    var rawBlocks = try performVisionOCR(
                        on: prepared.image,
                        level: .accurate,
                        languages: languages,
                        contentNormalizedRect: prepared.contentNormalizedRect
                    )

                    // 3. 若高精度未识别出结果，自动使用快速模式 + 高对比反相/灰度图兜底重试
                    if rawBlocks.isEmpty {
                        rawBlocks = (try? performVisionOCR(
                            on: prepared.image,
                            level: .fast,
                            languages: languages,
                            contentNormalizedRect: prepared.contentNormalizedRect
                        )) ?? []
                    }

                    if rawBlocks.isEmpty, let boosted = makeHighContrastImage(prepared.image) {
                        rawBlocks = (try? performVisionOCR(
                            on: boosted,
                            level: .accurate,
                            languages: languages,
                            contentNormalizedRect: prepared.contentNormalizedRect
                        )) ?? []
                    }

                    let finalBlocks = mergeParagraphs ? groupIntoParagraphs(rawBlocks) : sortTopToBottom(rawBlocks)
                    continuation.resume(returning: finalBlocks)
                } catch {
                    continuation.resume(throwing: error)
                }
            }
        }
    }

    /// 按原图视觉位置、缩进、左右列间距与段落空行重建文本（绝不将多行或分段强行挤在一起）
    public static func extractPlainText(from cgImage: CGImage) async throws -> String {
        let rawBlocks = try await recognizeTextBlocks(in: cgImage, mergeParagraphs: false)
        return reconstructLayoutText(from: rawBlocks)
    }

    /// 布局保留重建算法：还原行内左右列距、行首缩进、原始换行以及段落间空行
    public static func reconstructLayoutText(from blocks: [RecognizedTextBlock]) -> String {
        guard !blocks.isEmpty else { return "" }

        // 1. 按垂直中心从上到下排序，再按视觉重叠聚合成水平“视觉行”
        let sortedByY = blocks.sorted { $0.normalizedBox.midY > $1.normalizedBox.midY }

        struct VisualLine {
            var items: [RecognizedTextBlock]
            var minY: CGFloat
            var maxY: CGFloat
            var avgHeight: CGFloat { max(0.001, maxY - minY) }
            var minX: CGFloat { items.map(\.normalizedBox.minX).min() ?? 0 }
        }

        var lines: [VisualLine] = []
        for block in sortedByY {
            let b = block.normalizedBox
            var placed = false
            for i in lines.indices {
                let overlap = min(lines[i].maxY, b.maxY) - max(lines[i].minY, b.minY)
                let minH = min(lines[i].avgHeight, b.height)
                if minH > 0 && (overlap / minH) >= 0.42 {
                    lines[i].items.append(block)
                    lines[i].minY = min(lines[i].minY, b.minY)
                    lines[i].maxY = max(lines[i].maxY, b.maxY)
                    placed = true
                    break
                }
            }
            if !placed {
                lines.append(VisualLine(items: [block], minY: b.minY, maxY: b.maxY))
            }
        }

        // 每行内部按从左到右排序，整体行按从上到下排序
        for i in lines.indices {
            lines[i].items.sort { $0.normalizedBox.minX < $1.normalizedBox.minX }
        }
        lines.sort { ($0.minY + $0.maxY) / 2 > ($1.minY + $1.maxY) / 2 }

        // 2. 估算全局单半角字符宽度，用于准确换算缩进与列间空格数
        var charWidths: [CGFloat] = []
        for block in blocks {
            let eqLen = equivalentCharCount(of: block.text)
            if eqLen > 0, block.normalizedBox.width > 0.001 {
                charWidths.append(block.normalizedBox.width / eqLen)
            }
        }
        charWidths.sort()
        let unitCharWidth: CGFloat = charWidths.isEmpty
            ? 0.012
            : max(0.004, charWidths[charWidths.count / 2])

        let globalMinX = lines.map(\.minX).min() ?? 0

        // 3. 逐行输出：保留缩进、保留列间空格、保留原始换行和段落间空行
        var output = ""
        for idx in lines.indices {
            let line = lines[idx]

            // 垂直间距：判断是否插入段落空行
            if idx > 0 {
                let prev = lines[idx - 1]
                let vGap = prev.minY - line.maxY
                let refH = (prev.avgHeight + line.avgHeight) / 2
                if vGap >= refH * 1.9 {
                    output += "\n\n\n"
                } else if vGap >= refH * 0.72 {
                    output += "\n\n"
                } else {
                    output += "\n"
                }
            }

            // 行首缩进空格
            let leadingGap = line.minX - globalMinX
            if leadingGap > unitCharWidth * 1.8 {
                let indentSpaces = min(24, max(2, Int(round(leadingGap / unitCharWidth))))
                output += String(repeating: " ", count: indentSpaces)
            }

            // 行内各片段水平拼装（保留分栏/表格空隙）
            for (itemIdx, item) in line.items.enumerated() {
                if itemIdx > 0 {
                    let prevItem = line.items[itemIdx - 1]
                    let hGap = item.normalizedBox.minX - prevItem.normalizedBox.maxX
                    if hGap > unitCharWidth * 1.4 {
                        let spaces = min(16, max(2, Int(round(hGap / unitCharWidth))))
                        output += String(repeating: " ", count: spaces)
                    } else {
                        output += " "
                    }
                }
                output += item.text
            }
        }

        return output
    }

    private static func equivalentCharCount(of text: String) -> CGFloat {
        var total: CGFloat = 0
        for scalar in text.unicodeScalars {
            // 中日韩宽字符按 2 个半角宽度计，拉丁/数字/空格按 1 个计
            if (0x4E00...0x9FFF).contains(scalar.value)
                || (0x3000...0x303F).contains(scalar.value)
                || (0xFF00...0xFFEF).contains(scalar.value) {
                total += 2.0
            } else {
                total += 1.0
            }
        }
        return total
    }

    // MARK: - 内部 Vision 执行与坐标映射

    private struct PreparedImage {
        let image: CGImage
        /// 原图在留白图中的归一化区域（左下角原点）
        let contentNormalizedRect: CGRect
    }

    private static func prepareImageForVision(_ original: CGImage) -> PreparedImage {
        let origW = original.width
        let origH = original.height
        guard origW > 0, origH > 0 else {
            return PreparedImage(image: original, contentNormalizedRect: CGRect(x: 0, y: 0, width: 1, height: 1))
        }

        // 小图自动放大至足够清晰分辨率，防止单行小字被 Vision 忽略
        let scale: Int
        if min(origW, origH) < 80 {
            scale = 3
        } else if min(origW, origH) < 220 {
            scale = 2
        } else {
            scale = 1
        }

        let scaledW = origW * scale
        let scaledH = origH * scale
        let pad = max(24, min(60, min(scaledW, scaledH) / 6))
        let totalW = scaledW + pad * 2
        let totalH = scaledH + pad * 2

        let sRGB = CGColorSpace(name: CGColorSpace.sRGB)!
        guard let ctx = CGContext(
            data: nil,
            width: totalW,
            height: totalH,
            bitsPerComponent: 8,
            bytesPerRow: totalW * 4,
            space: sRGB,
            bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
        ) else {
            return PreparedImage(image: original, contentNormalizedRect: CGRect(x: 0, y: 0, width: 1, height: 1))
        }

        // 用原图四角平均亮度决定留白底色（深色截图配深色留白，浅色截图配白色留白，避免刺眼边缘伪影）
        let bgColor = sampleCornerColor(of: original)
        ctx.setFillColor(bgColor)
        ctx.fill(CGRect(x: 0, y: 0, width: totalW, height: totalH))
        ctx.interpolationQuality = .high
        ctx.draw(original, in: CGRect(x: pad, y: pad, width: scaledW, height: scaledH))

        guard let out = ctx.makeImage() else {
            return PreparedImage(image: original, contentNormalizedRect: CGRect(x: 0, y: 0, width: 1, height: 1))
        }

        let normRect = CGRect(
            x: CGFloat(pad) / CGFloat(totalW),
            y: CGFloat(pad) / CGFloat(totalH),
            width: CGFloat(scaledW) / CGFloat(totalW),
            height: CGFloat(scaledH) / CGFloat(totalH)
        )
        return PreparedImage(image: out, contentNormalizedRect: normRect)
    }

    private static func sampleCornerColor(of image: CGImage) -> CGColor {
        let sRGB = CGColorSpace(name: CGColorSpace.sRGB)!
        var pixel: [UInt8] = [255, 255, 255, 255]
        if let ctx = CGContext(
            data: &pixel,
            width: 1,
            height: 1,
            bitsPerComponent: 8,
            bytesPerRow: 4,
            space: sRGB,
            bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
        ) {
            ctx.draw(image, in: CGRect(x: 0, y: 0, width: 1, height: 1))
        }
        return CGColor(
            srgbRed: CGFloat(pixel[0]) / 255.0,
            green: CGFloat(pixel[1]) / 255.0,
            blue: CGFloat(pixel[2]) / 255.0,
            alpha: 1.0
        )
    }

    private static func makeHighContrastImage(_ image: CGImage) -> CGImage? {
        let width = image.width
        let height = image.height
        let graySpace = CGColorSpaceCreateDeviceGray()
        guard let ctx = CGContext(
            data: nil,
            width: width,
            height: height,
            bitsPerComponent: 8,
            bytesPerRow: width,
            space: graySpace,
            bitmapInfo: CGImageAlphaInfo.none.rawValue
        ) else { return nil }
        ctx.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
        return ctx.makeImage()
    }

    private static func performVisionOCR(
        on image: CGImage,
        level: VNRequestTextRecognitionLevel,
        languages: [String],
        contentNormalizedRect: CGRect
    ) throws -> [RecognizedTextBlock] {
        let request = VNRecognizeTextRequest()
        request.recognitionLevel = level
        request.usesLanguageCorrection = true
        request.automaticallyDetectsLanguage = true
        request.minimumTextHeight = 0.0

        if let supported = try? request.supportedRecognitionLanguages() {
            let valid = languages.filter { supported.contains($0) }
            if !valid.isEmpty {
                request.recognitionLanguages = valid
            }
        }

        let handler = VNImageRequestHandler(cgImage: image, options: [:])
        try handler.perform([request])

        let observations = request.results ?? []
        return observations.compactMap { obs in
            guard let candidate = obs.topCandidates(1).first else { return nil }
            let trimmed = candidate.string.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !trimmed.isEmpty else { return nil }

            // 将留白图像中的归一化坐标精确反算回原图 [0, 1] 归一化坐标
            let b = obs.boundingBox
            let mappedX = (b.origin.x - contentNormalizedRect.origin.x) / max(contentNormalizedRect.width, 0.0001)
            let mappedY = (b.origin.y - contentNormalizedRect.origin.y) / max(contentNormalizedRect.height, 0.0001)
            let mappedW = b.width / max(contentNormalizedRect.width, 0.0001)
            let mappedH = b.height / max(contentNormalizedRect.height, 0.0001)

            let clamped = CGRect(
                x: max(0, min(1, mappedX)),
                y: max(0, min(1, mappedY)),
                width: max(0, min(1 - max(0, mappedX), mappedW)),
                height: max(0, min(1 - max(0, mappedY), mappedH))
            )
            guard clamped.width > 0.001, clamped.height > 0.001 else { return nil }
            return RecognizedTextBlock(text: trimmed, normalizedBox: clamped)
        }
    }

    /// 从上到下（maxY 降序）、同行从左到右（minX 升序）排序
    public static func sortTopToBottom(_ blocks: [RecognizedTextBlock]) -> [RecognizedTextBlock] {
        blocks.sorted { a, b in
            let verticalOverlap = min(a.normalizedBox.maxY, b.normalizedBox.maxY) - max(a.normalizedBox.minY, b.normalizedBox.minY)
            let minHeight = min(a.normalizedBox.height, b.normalizedBox.height)
            if minHeight > 0 && verticalOverlap / minHeight > 0.5 {
                return a.normalizedBox.minX < b.normalizedBox.minX
            }
            return a.normalizedBox.maxY > b.normalizedBox.maxY
        }
    }

    /// 智能段落聚合：将视觉上属于同一段落的相邻行合并，避免英文句子被拆碎导致翻译失真，同时不跨栏合并
    public static func groupIntoParagraphs(_ blocks: [RecognizedTextBlock]) -> [RecognizedTextBlock] {
        let sorted = sortTopToBottom(blocks)
        guard !sorted.isEmpty else { return [] }

        var groups: [[RecognizedTextBlock]] = []

        for block in sorted {
            var matchedIndex: Int? = nil
            for idx in groups.indices {
                guard let last = groups[idx].last else { continue }
                if shouldMerge(upper: last, lower: block) {
                    matchedIndex = idx
                    break
                }
            }
            if let idx = matchedIndex {
                groups[idx].append(block)
            } else {
                groups.append([block])
            }
        }

        return groups.map { group in
            let combinedText = group.map(\.text).joined(separator: " ")
            let unionRect = group.reduce(group[0].normalizedBox) { $0.union($1.normalizedBox) }
            return RecognizedTextBlock(text: combinedText, normalizedBox: unionRect)
        }
    }

    private static func shouldMerge(upper: RecognizedTextBlock, lower: RecognizedTextBlock) -> Bool {
        let u = upper.normalizedBox
        let l = lower.normalizedBox

        let heightRatio = max(u.height, l.height) / max(min(u.height, l.height), 0.0001)
        guard heightRatio <= 1.45 else { return false }

        let verticalGap = u.minY - l.maxY
        let avgHeight = (u.height + l.height) / 2
        guard verticalGap >= -avgHeight * 0.25 && verticalGap <= avgHeight * 0.9 else { return false }

        let horizontalOverlap = min(u.maxX, l.maxX) - max(u.minX, l.minX)
        let minWidth = min(u.width, l.width)
        let leftAligned = abs(u.minX - l.minX) <= max(avgHeight * 2.5, 0.03)
        let hasHorizontalOverlap = minWidth > 0 && (horizontalOverlap / minWidth) >= 0.45

        return leftAligned || hasHorizontalOverlap
    }
}
