import AppKit
import SwiftUI

/// 原位翻译贴图悬浮窗口：翻译完成后直接替换原英文为简体中文并隐藏全部截图 UI，方便无遮挡观看
/// 交互：按 Esc 或双击关闭 · 按住 Space 临时对比原图 · 拖动可移位 · 右键菜单提供复制/保存/切换原图
@MainActor
public final class TranslatedOverlayController {
    private var activePanels: [TranslatedOverlayPanel] = []

    public func presentTranslation(originalImage: CGImage, globalRect: CGRect) {
        let panel = TranslatedOverlayPanel(
            contentRect: globalRect,
            styleMask: [.borderless, .nonactivatingPanel],
            backing: .buffered,
            defer: false
        )
        panel.level = .floating
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.hasShadow = true
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
        panel.isMovableByWindowBackground = true

        let contentView = TranslatedImageView(
            frame: CGRect(origin: .zero, size: globalRect.size),
            originalImage: originalImage
        )
        contentView.onCloseRequested = { [weak self, weak panel] in
            guard let panel else { return }
            self?.close(panel: panel)
        }

        panel.contentView = contentView
        panel.onEscape = { [weak self, weak panel] in
            guard let panel else { return }
            self?.close(panel: panel)
        }
        panel.onSpaceStateChanged = { [weak contentView] isPressed in
            contentView?.showingOriginalTemporarily = isPressed
        }

        panel.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
        activePanels.append(panel)

        // 异步执行 Vision OCR + 翻译 + 原位中文替换渲染
        Task { @MainActor in
            do {
                let blocks = try await OCRService.recognizeTextBlocks(in: originalImage, mergeParagraphs: true)
                if blocks.isEmpty {
                    contentView.showTransientError("未识别到可翻译文字（按 Esc 或双击关闭）")
                    return
                }
                let translatedBlocks = try await TranslationService.shared.translateBlocksToSimplifiedChinese(blocks)
                let rendered = InPlaceTranslationRenderer.renderTranslatedImage(
                    original: originalImage,
                    blocks: translatedBlocks
                )
                let fullChineseText = translatedBlocks.compactMap(\.translatedText).joined(separator: "\n")
                contentView.applyTranslationResult(translatedImage: rendered, translatedText: fullChineseText)
            } catch {
                contentView.showTransientError("翻译失败：\(error.localizedDescription)")
            }
        }
    }

    public func closeAll() {
        for panel in activePanels {
            panel.orderOut(nil)
        }
        activePanels.removeAll()
    }

    private func close(panel: TranslatedOverlayPanel) {
        panel.orderOut(nil)
        activePanels.removeAll { $0 === panel }
    }
}

private final class TranslatedOverlayPanel: NSPanel {
    var onEscape: (() -> Void)?
    var onSpaceStateChanged: ((Bool) -> Void)?

    override var canBecomeKey: Bool { true }
    override var canBecomeMain: Bool { true }

    override func keyDown(with event: NSEvent) {
        if event.keyCode == 53 { // Escape
            onEscape?()
            return
        }
        if event.keyCode == 49 && !event.isARepeat { // Space
            onSpaceStateChanged?(true)
            return
        }
        super.keyDown(with: event)
    }

    override func keyUp(with event: NSEvent) {
        if event.keyCode == 49 { // Space
            onSpaceStateChanged?(false)
            return
        }
        super.keyUp(with: event)
    }
}

/// 纯净无 UI 贴图视图（翻译完成后彻底隐藏全部按钮和指示器，仅展示原位中文贴图）
@MainActor
private final class TranslatedImageView: NSView {
    let originalImage: CGImage
    private(set) var translatedImage: CGImage?
    private(set) var translatedPlainText: String = ""

    private var isLoading: Bool = true
    private var showOriginalToggle: Bool = false
    private var errorMessage: String?
    private var transientToast: String?

    var showingOriginalTemporarily: Bool = false {
        didSet { needsDisplay = true }
    }

    var onCloseRequested: (() -> Void)?

    init(frame: CGRect, originalImage: CGImage) {
        self.originalImage = originalImage
        super.init(frame: frame)
        wantsLayer = true
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    func applyTranslationResult(translatedImage: CGImage, translatedText: String) {
        self.translatedImage = translatedImage
        self.translatedPlainText = translatedText
        self.isLoading = false
        self.errorMessage = nil
        // 翻译完成：不显示常驻 UI，直接展现纯净替换后的贴图
        needsDisplay = true
    }

    func showTransientError(_ message: String) {
        self.isLoading = false
        self.errorMessage = message
        needsDisplay = true
    }

    private func flashToast(_ text: String) {
        transientToast = text
        needsDisplay = true
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.4) { [weak self] in
            if self?.transientToast == text {
                self?.transientToast = nil
                self?.needsDisplay = true
            }
        }
    }

    override func draw(_ dirtyRect: NSRect) {
        guard let ctx = NSGraphicsContext.current?.cgContext else { return }

        let displayImage: CGImage
        if showingOriginalTemporarily || showOriginalToggle || translatedImage == nil {
            displayImage = originalImage
        } else {
            displayImage = translatedImage!
        }

        ctx.interpolationQuality = .high
        ctx.draw(displayImage, in: bounds)

        // 仅在“翻译中”时显示极小角落提示，完成后完全隐藏任何 UI 遮挡
        if isLoading {
            drawPillBadge(text: "正在英译中…", color: NSColor.black.withAlphaComponent(0.68))
        } else if let errorMessage {
            drawPillBadge(text: errorMessage, color: NSColor.systemRed.withAlphaComponent(0.86))
        } else if let toast = transientToast {
            drawPillBadge(text: toast, color: NSColor.black.withAlphaComponent(0.72))
        }
    }

    private func drawPillBadge(text: String, color: NSColor) {
        let attrs: [NSAttributedString.Key: Any] = [
            .font: NSFont.systemFont(ofSize: 12, weight: .medium),
            .foregroundColor: NSColor.white
        ]
        let nsText = text as NSString
        let size = nsText.size(withAttributes: attrs)
        let padX: CGFloat = 10
        let padY: CGFloat = 5
        let w = min(bounds.width - 12, size.width + padX * 2)
        let h = size.height + padY * 2
        let rect = CGRect(x: 8, y: bounds.height - h - 8, width: w, height: h)
        let path = NSBezierPath(roundedRect: rect, xRadius: 7, yRadius: 7)
        color.setFill()
        path.fill()
        nsText.draw(in: rect.insetBy(dx: padX, dy: padY), withAttributes: attrs)
    }

    override func mouseDown(with event: NSEvent) {
        if event.clickCount == 2 {
            onCloseRequested?()
            return
        }
        super.mouseDown(with: event)
    }

    override func menu(for event: NSEvent) -> NSMenu? {
        let menu = NSMenu()

        let toggleItem = NSMenuItem(
            title: showOriginalToggle ? "切换为中文译文图" : "切换为原英文图对比（也可按住空格）",
            action: #selector(toggleOriginalComparison),
            keyEquivalent: ""
        )
        toggleItem.target = self
        menu.addItem(toggleItem)

        let copyImgItem = NSMenuItem(title: "复制译文贴图", action: #selector(copyTranslatedImage), keyEquivalent: "")
        copyImgItem.target = self
        menu.addItem(copyImgItem)

        let saveVaultItem = NSMenuItem(title: "保存到 7 天仓库", action: #selector(saveToVault), keyEquivalent: "")
        saveVaultItem.target = self
        menu.addItem(saveVaultItem)

        if !translatedPlainText.isEmpty {
            let copyTextItem = NSMenuItem(title: "复制译文纯文本", action: #selector(copyTranslatedText), keyEquivalent: "")
            copyTextItem.target = self
            menu.addItem(copyTextItem)
        }

        menu.addItem(.separator())

        let closeItem = NSMenuItem(title: "关闭贴图 (Esc / 双击)", action: #selector(closeOverlay), keyEquivalent: "")
        closeItem.target = self
        menu.addItem(closeItem)

        return menu
    }

    @objc private func toggleOriginalComparison() {
        showOriginalToggle.toggle()
        needsDisplay = true
    }

    @objc private func copyTranslatedImage() {
        let target = translatedImage ?? originalImage
        guard let png = VaultStore.encodePNG(target) else { return }
        let pb = NSPasteboard.general
        pb.clearContents()
        let item = NSPasteboardItem()
        item.setData(png, forType: .png)
        if let nsImg = NSImage(data: png), let tiff = nsImg.tiffRepresentation {
            item.setData(tiff, forType: .tiff)
        }
        pb.writeObjects([item])
        flashToast("已复制译文图片")
    }

    @objc private func saveToVault() {
        let target = translatedImage ?? originalImage
        VaultStore.shared.saveImage(target, sourceType: .translated)
        flashToast("已存入 7 天仓库")
    }

    @objc private func copyTranslatedText() {
        let pb = NSPasteboard.general
        pb.clearContents()
        pb.setString(translatedPlainText, forType: .string)
        flashToast("已复制中文文本")
    }

    @objc private func closeOverlay() {
        onCloseRequested?()
    }
}
