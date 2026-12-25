import AppKit
import Carbon
import XCTest
@testable import SnapCraft

@MainActor
final class SnapCraftTests: XCTestCase {
    private func makeSolidCGImage(width: Int = 200, height: Int = 120, color: NSColor = .white) -> CGImage {
        let cs = CGColorSpace(name: CGColorSpace.sRGB)!
        let ctx = CGContext(
            data: nil,
            width: width,
            height: height,
            bitsPerComponent: 8,
            bytesPerRow: width * 4,
            space: cs,
            bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
        )!
        ctx.setFillColor(color.cgColor)
        ctx.fill(CGRect(x: 0, y: 0, width: width, height: height))
        return ctx.makeImage()!
    }

    private func makeTextCGImage(text: String, width: Int, height: Int, fontSize: CGFloat) -> CGImage {
        let rep = NSBitmapImageRep(
            bitmapDataPlanes: nil,
            pixelsWide: width,
            pixelsHigh: height,
            bitsPerSample: 8,
            samplesPerPixel: 4,
            hasAlpha: true,
            isPlanar: false,
            colorSpaceName: .deviceRGB,
            bytesPerRow: 0,
            bitsPerPixel: 0
        )!
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
        NSColor.white.setFill()
        NSRect(x: 0, y: 0, width: width, height: height).fill()
        let attrs: [NSAttributedString.Key: Any] = [
            .font: NSFont.systemFont(ofSize: fontSize, weight: .regular),
            .foregroundColor: NSColor.black
        ]
        (text as NSString).draw(at: NSPoint(x: 12, y: 12), withAttributes: attrs)
        NSGraphicsContext.restoreGraphicsState()
        return rep.cgImage!
    }

    func testDefaultHotKeyIsControlA() {
        let hk = HotKeyConfig.defaultCapture
        XCTAssertEqual(hk.keyCode, UInt32(kVK_ANSI_A))
        XCTAssertEqual(hk.carbonModifiers, UInt32(controlKey))
        XCTAssertEqual(hk.displayString, "⌃ A")
        XCTAssertEqual(hk.readableDescription, "Control + A")
    }

    func testToolbarOrderHidesConfirmAndCancelWithEightCompactToolsIncludingText() {
        let order = CaptureToolType.defaultOrder
        XCTAssertEqual(order.count, 8)
        XCTAssertEqual(order, [.rectangle, .ellipse, .arrow, .pen, .text, .aspectRatio, .ocr, .translate])
    }

    func testOCRLayoutReconstructionPreservesParagraphsAndColumns() {
        // 模拟两段文字 + 同行左右两列 + 第二段带缩进
        let blocks: [RecognizedTextBlock] = [
            // 第一行（左右两列）
            RecognizedTextBlock(text: "Title", normalizedBox: CGRect(x: 0.05, y: 0.85, width: 0.12, height: 0.06)),
            RecognizedTextBlock(text: "2026-12-25", normalizedBox: CGRect(x: 0.60, y: 0.85, width: 0.24, height: 0.06)),
            // 第二行（紧接第一行）
            RecognizedTextBlock(text: "Line 2 content", normalizedBox: CGRect(x: 0.05, y: 0.76, width: 0.32, height: 0.06)),
            // 第三行（有明显段落大间距 + 向右缩进）
            RecognizedTextBlock(text: "Indented paragraph", normalizedBox: CGRect(x: 0.20, y: 0.50, width: 0.40, height: 0.06))
        ]

        let text = OCRService.reconstructLayoutText(from: blocks)
        let lines = text.components(separatedBy: "\n")
        // 第一行保留左右两列空格分隔
        XCTAssertTrue(lines[0].contains("Title") && lines[0].contains("2026-12-25"))
        XCTAssertTrue(lines[0].contains("  "), "同行左右分栏应保留多空格间隔，实际: \(lines[0])")
        // 第二行独立成行
        XCTAssertEqual(lines[1], "Line 2 content")
        // 第二行与第三行之间有明显空行分段
        XCTAssertTrue(text.contains("\n\n"), "大垂直间距应保留分段空行，实际:\n\(text)")
        // 最后一段保留行首缩进
        XCTAssertTrue(lines.last?.hasPrefix("  ") == true, "缩进段落应保留行首空格，实际: \(lines.last ?? "")")
    }

    func testVaultOrdersOldestToNewestAndPurgesAfter7Days() throws {
        let tempDir = FileManager.default.temporaryDirectory.appendingPathComponent("SnapCraftTest_\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: tempDir) }

        let store = VaultStore(baseDirectory: tempDir)
        let now = Date()
        let tenDaysAgo = now.addingTimeInterval(-10 * 86_400)
        let twoDaysAgo = now.addingTimeInterval(-2 * 86_400)
        let oneHourAgo = now.addingTimeInterval(-3600)

        let img = makeSolidCGImage()
        let oldExpired = store.saveImage(img, sourceType: .screenshot, createdAt: tenDaysAgo)
        let newest = store.saveImage(img, sourceType: .continuous, createdAt: oneHourAgo)
        let middle = store.saveImage(img, sourceType: .translated, createdAt: twoDaysAgo)

        XCTAssertNotNil(oldExpired)
        XCTAssertNotNil(middle)
        XCTAssertNotNil(newest)

        XCTAssertEqual(store.items.map(\.id), [oldExpired!.id, middle!.id, newest!.id])

        let purgedCount = store.purgeExpiredItems(retentionDays: 7, now: now)
        XCTAssertEqual(purgedCount, 1)
        XCTAssertEqual(store.items.map(\.id), [middle!.id, newest!.id])

        store.clearAllCache()
        XCTAssertTrue(store.items.isEmpty)
        XCTAssertEqual(store.totalStorageBytes, 0)
    }

    func testOCRExtractsEnglishAndChineseAndTinyText() async throws {
        let mixedImg = makeTextCGImage(text: "Hello SnapCraft 提取文字测试", width: 520, height: 84, fontSize: 28)
        let mixedText = try await OCRService.extractPlainText(from: mixedImg)
        XCTAssertTrue(mixedText.contains("Hello") || mixedText.contains("SnapCraft"), "应能识别英文，实际: \(mixedText)")
        XCTAssertTrue(mixedText.contains("提取文字") || mixedText.contains("测试"), "应能识别中文，实际: \(mixedText)")

        let tinyImg = makeTextCGImage(text: "Tiny Label 123", width: 140, height: 32, fontSize: 12)
        let tinyText = try await OCRService.extractPlainText(from: tinyImg)
        XCTAssertFalse(tinyText.isEmpty, "小图单行文字也应被稳定识别")
    }

    func testWindowSnapDetectorPicksFrontmostWindowByZOrder() {
        let frontWindow = DetectedWindowInfo(
            windowID: 10,
            ownerName: "WeChat",
            title: "聊天",
            localRect: CGRect(x: 100, y: 100, width: 300, height: 260)
        )
        let backWindow = DetectedWindowInfo(
            windowID: 20,
            ownerName: "Safari",
            title: "Docs",
            localRect: CGRect(x: 20, y: 20, width: 560, height: 360)
        )
        let detector = WindowSnapDetector(windows: [frontWindow, backWindow])

        // 重叠区域优先吸附最顶层应用窗口 WeChat
        XCTAssertEqual(detector.detectWindow(at: CGPoint(x: 200, y: 200)), frontWindow)
        // 非重叠区域吸附下层应用窗口 Safari
        XCTAssertEqual(detector.detectWindow(at: CGPoint(x: 50, y: 50)), backWindow)
        // 空白处返回 nil
        XCTAssertNil(detector.detectWindow(at: CGPoint(x: 595, y: 395)))
    }

    func testAnnotationRendererProducesRetinaCroppedImage() {
        let full = makeSolidCGImage(width: 800, height: 600, color: .white)
        let annotations: [AnnotationItem] = [
            AnnotationItem(kind: .rectangle, points: [CGPoint(x: 60, y: 60), CGPoint(x: 140, y: 120)], color: .red, lineWidth: 3),
            AnnotationItem(kind: .ellipse, points: [CGPoint(x: 70, y: 70), CGPoint(x: 130, y: 110)], color: .blue, lineWidth: 2),
            AnnotationItem(kind: .arrow, points: [CGPoint(x: 60, y: 60), CGPoint(x: 150, y: 140)], color: .green, lineWidth: 3),
            AnnotationItem(kind: .pen, points: [CGPoint(x: 65, y: 65), CGPoint(x: 90, y: 85), CGPoint(x: 120, y: 75)], color: .orange, lineWidth: 4),
            AnnotationItem(kind: .text, points: [CGPoint(x: 70, y: 130)], color: .red, lineWidth: 1, text: "标注文字\n第二行", fontSize: 20)
        ]

        let textRect = AnnotationRenderer.textBoundingRect(for: annotations.last!)
        XCTAssertGreaterThan(textRect.width, 20)
        XCTAssertGreaterThan(textRect.height, 20)

        let rendered = AnnotationRenderer.renderFinalImage(
            fullScreenImage: full,
            screenSize: CGSize(width: 400, height: 300),
            selectionRect: CGRect(x: 50, y: 50, width: 150, height: 100),
            annotations: annotations
        )
        XCTAssertNotNil(rendered)
        XCTAssertEqual(rendered?.width, 300)
        XCTAssertEqual(rendered?.height, 200)
    }

    func testInPlaceTranslationRendererReplacesTextWithoutCrash() {
        let original = makeSolidCGImage(width: 400, height: 200, color: .white)
        let blocks = [
            RecognizedTextBlock(
                text: "Hello World",
                normalizedBox: CGRect(x: 0.1, y: 0.5, width: 0.5, height: 0.2),
                translatedText: "你好，世界"
            )
        ]
        let rendered = InPlaceTranslationRenderer.renderTranslatedImage(original: original, blocks: blocks)
        XCTAssertEqual(rendered.width, 400)
        XCTAssertEqual(rendered.height, 200)
    }
}
