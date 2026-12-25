import AppKit
import Combine
import SwiftUI

public enum CaptureOverlayAction {
    case cancel
    case copyAndSaveFinish(image: CGImage, isFixedRegionShot: Bool, isTranslated: Bool)
    case ocr(image: CGImage, globalRect: CGRect)
}

/// 截图专用全屏无边框非激活面板：
/// - canBecomeKey = true（接收 Esc / Tab / Return / Cmd+Z 键盘事件）
/// - canBecomeMain = false（绝不触发激活整个 App，绝不把软件仓库主窗口翻到前台！）
private final class CaptureOverlayPanel: NSPanel {
    var onKeyDown: ((NSEvent) -> Bool)?

    override var canBecomeKey: Bool { true }
    override var canBecomeMain: Bool { false }

    override func keyDown(with event: NSEvent) {
        if onKeyDown?(event) == true {
            return
        }
        super.keyDown(with: event)
    }
}

/// 截图交互总控：
/// - 全程不激活/不弹出软件主窗口
/// - 翻译直接在当前绿框内原位把英文替换为简体中文，保留底部工具栏，按 Esc 直接返回原应用
/// - 单击选区内任意位置快捷确认保存；点击图钉一键固定/取消固定下次默认选区尺寸
@MainActor
public final class CaptureOverlayController {
    private var panel: CaptureOverlayPanel?
    private var canvasView: CaptureCanvasView?
    private var toolbarHostingView: NSHostingView<CaptureToolbarView>?
    private var toolbarState = CaptureToolbarState()
    private var toolbarCancellables: Set<AnyCancellable> = []
    private var translationTask: Task<Void, Never>?
    private var targetScreen: NSScreen?
    private var completion: ((CaptureOverlayAction) -> Void)?

    public var isPresenting: Bool { panel != nil }

    public func present(
        snapshot: CapturedScreenSnapshot,
        onAction: @escaping (CaptureOverlayAction) -> Void
    ) {
        dismiss()
        self.targetScreen = snapshot.screen
        self.completion = onAction

        let screenFrame = snapshot.screen.frame
        let panel = CaptureOverlayPanel(
            contentRect: screenFrame,
            styleMask: [.borderless, .nonactivatingPanel],
            backing: .buffered,
            defer: false
        )
        panel.level = .screenSaver
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary]
        panel.isOpaque = true
        panel.hasShadow = false
        panel.backgroundColor = .black
        panel.ignoresMouseEvents = false
        panel.hidesOnDeactivate = false
        panel.acceptsMouseMovedEvents = true

        let canvas = CaptureCanvasView(
            frame: CGRect(origin: .zero, size: screenFrame.size),
            image: snapshot.image,
            screenSize: screenFrame.size,
            windows: snapshot.windows
        )

        toolbarState = CaptureToolbarState()
        let settings = AppSettings.shared
        canvas.smartSnapEnabled = settings.smartSnapEnabled

        let toolbarView = CaptureToolbarView(
            state: toolbarState,
            settings: settings,
            onSelectDrawingTool: { [weak canvas] tool in
                canvas?.activeTool = tool
            },
            onStyleChanged: { [weak canvas] color, width, fontSize in
                canvas?.strokeColor = color
                canvas?.strokeWidth = width
                canvas?.fontSize = fontSize
            },
            onUndo: { [weak canvas] in
                canvas?.undoLastAnnotation()
            },
            onTogglePinCurrentRegion: { [weak self] in
                self?.togglePinCurrentRegion()
            },
            onOCR: { [weak self] in
                self?.triggerOCR()
            },
            onToggleTranslate: { [weak self] in
                self?.toggleInlineTranslation()
            }
        )

        let hosting = NSHostingView(rootView: toolbarView)
        hosting.isHidden = true
        canvas.addSubview(hosting)

        // 标注属性条展开/收起时同步重算工具栏容器高度，避免裁切
        toolbarCancellables.removeAll()
        toolbarState.$selectedDrawingTool
            .receive(on: DispatchQueue.main)
            .sink { [weak self] _ in
                guard let self, let rect = self.canvasView?.selectionRect else { return }
                self.repositionToolbar(for: rect)
            }
            .store(in: &toolbarCancellables)

        canvas.onSelectionChanged = { [weak self] rect in
            self?.repositionToolbar(for: rect)
            if AppSettings.shared.isFixedRegionEnabled, rect.width >= 16, rect.height >= 16 {
                AppSettings.shared.pinFixedRegion(rect)
            }
        }
        canvas.onQuickConfirmSelection = { [weak self] in
            self?.triggerCopyAndFinish()
        }
        canvas.onAnnotationsChanged = { [weak self] count in
            self?.toolbarState.annotationCount = count
        }
        canvas.onTranslationCleared = { [weak self] in
            self?.translationTask?.cancel()
            self?.translationTask = nil
            self?.toolbarState.isTranslating = false
            self?.toolbarState.isShowingTranslation = false
        }

        panel.onKeyDown = { [weak self] event in
            guard let self else { return false }
            // 正在输入文字块时，所有键盘事件交还给文字输入框（含 Return 换行、Esc 结束文字输入、输入法选词）
            if self.canvasView?.isEditingText == true {
                return false
            }
            if event.keyCode == 53 { // Escape 直接返回原界面
                self.finish(.cancel)
                return true
            }
            if event.modifierFlags.contains(.command), event.charactersIgnoringModifiers?.lowercased() == "z" {
                self.canvasView?.undoLastAnnotation()
                return true
            }
            if event.keyCode == 36 || event.keyCode == 76 { // Return / Enter 确认保存
                self.triggerCopyAndFinish()
                return true
            }
            return false
        }

        panel.contentView = canvas
        panel.setFrame(screenFrame, display: true)
        // 关键：仅让 nonactivatingPanel 成为当前按键面板，绝不调用 NSApp.activate()，因此绝不会弹出后台仓库主界面！
        panel.makeKeyAndOrderFront(nil)
        panel.makeFirstResponder(canvas)

        self.panel = panel
        self.canvasView = canvas
        self.toolbarHostingView = hosting

        // 若已开启一键固定区域，直接按上次固定的尺寸与位置默认框出
        if settings.isFixedRegionEnabled, let saved = settings.fixedRegionRect?.cgRect {
            let clamped = clampRectToScreen(saved, screenSize: screenFrame.size)
            if clamped.width >= 16, clamped.height >= 16 {
                canvas.selectionRect = clamped
            } else {
                canvas.refreshHoverAtCurrentMouseLocation()
            }
        } else {
            canvas.refreshHoverAtCurrentMouseLocation()
        }
    }

    public func dismiss() {
        translationTask?.cancel()
        translationTask = nil
        toolbarCancellables.removeAll()
        panel?.orderOut(nil)
        panel = nil
        canvasView = nil
        toolbarHostingView = nil
        completion = nil
    }

    // MARK: - 选框内原位翻译（仿微信：不新建贴图窗、保留底部工具栏、按 Esc 返回）

    private func toggleInlineTranslation() {
        guard let canvas = canvasView else { return }

        // 正在翻译中时忽略重复点击
        if toolbarState.isTranslating { return }

        // 已有翻译结果 -> 点击在“显示中文译文 ↔ 显示原英文”之间即时切换
        if canvas.translatedRegionImage != nil {
            canvas.showTranslatedImage.toggle()
            toolbarState.isShowingTranslation = canvas.showTranslatedImage
            return
        }

        guard let cleanImg = canvas.renderCleanSelectionImage() else { return }
        let targetRect = canvas.selectionRect

        toolbarState.isTranslating = true
        canvas.translationStatusMessage = "正在原位翻译…"

        translationTask?.cancel()
        translationTask = Task { @MainActor [weak self, weak canvas] in
            guard let self, let canvas else { return }
            do {
                let blocks = try await OCRService.recognizeTextBlocks(in: cleanImg, mergeParagraphs: true)
                if Task.isCancelled || self.panel == nil || canvas.selectionRect != targetRect { return }

                if blocks.isEmpty {
                    self.toolbarState.isTranslating = false
                    canvas.translationStatusMessage = "未识别到可翻译文字"
                    return
                }

                let translatedBlocks = try await TranslationService.shared.translateBlocksToSimplifiedChinese(blocks)
                if Task.isCancelled || self.panel == nil || canvas.selectionRect != targetRect { return }

                let rendered = InPlaceTranslationRenderer.renderTranslatedImage(
                    original: cleanImg,
                    blocks: translatedBlocks
                )
                canvas.translatedRegionImage = rendered
                canvas.showTranslatedImage = true
                canvas.translationStatusMessage = nil
                self.toolbarState.isTranslating = false
                self.toolbarState.isShowingTranslation = true
            } catch {
                if Task.isCancelled { return }
                self.toolbarState.isTranslating = false
                self.toolbarState.isShowingTranslation = false
                canvas.translationStatusMessage = "翻译失败，请检查网络或设置"
            }
        }
    }

    // MARK: - 一键固定/取消固定当前选区

    private func togglePinCurrentRegion() {
        let settings = AppSettings.shared
        if settings.isFixedRegionEnabled {
            settings.clearFixedRegion()
        } else if let rect = canvasView?.selectionRect, rect.width >= 16, rect.height >= 16 {
            settings.pinFixedRegion(rect)
        }
        canvasView?.needsDisplay = true
    }

    private func clampRectToScreen(_ rect: CGRect, screenSize: CGSize) -> CGRect {
        let w = min(rect.width, screenSize.width)
        let h = min(rect.height, screenSize.height)
        let x = max(0, min(screenSize.width - w, rect.origin.x))
        let y = max(0, min(screenSize.height - h, rect.origin.y))
        return CGRect(x: x, y: y, width: w, height: h).integral
    }

    private func repositionToolbar(for rect: CGRect) {
        guard let hosting = toolbarHostingView, let canvas = canvasView else { return }
        guard rect.width >= 12 && rect.height >= 12 else {
            hosting.isHidden = true
            return
        }
        hosting.isHidden = false
        hosting.layoutSubtreeIfNeeded()
        let fitting = hosting.fittingSize
        let width = max(fitting.width, 220)
        let height = max(fitting.height, 34)

        var x = rect.maxX - width
        if x < 10 { x = rect.minX }
        x = max(10, min(canvas.bounds.width - width - 10, x))

        var y = rect.minY - height - 8
        if y < 10 {
            if rect.maxY + height + 8 < canvas.bounds.height - 10 {
                y = rect.maxY + 8
            } else {
                y = max(10, rect.minY + 10)
            }
        }

        hosting.frame = CGRect(x: x, y: y, width: width, height: height)
    }

    private func currentGlobalSelectionRect() -> CGRect {
        guard let canvas = canvasView, let screen = targetScreen else { return .zero }
        let local = canvas.selectionRect
        return CGRect(
            x: screen.frame.origin.x + local.origin.x,
            y: screen.frame.origin.y + local.origin.y,
            width: local.width,
            height: local.height
        )
    }

    private func triggerCopyAndFinish() {
        guard let canvas = canvasView, let img = canvas.renderFinalSelectedImage() else {
            finish(.cancel)
            return
        }
        let isFixed = AppSettings.shared.isFixedRegionEnabled
        let isTranslated = canvas.showTranslatedImage && canvas.translatedRegionImage != nil
        finish(.copyAndSaveFinish(image: img, isFixedRegionShot: isFixed, isTranslated: isTranslated))
    }

    private func triggerOCR() {
        guard let img = canvasView?.renderCleanSelectionImage() else { return }
        let rect = currentGlobalSelectionRect()
        finish(.ocr(image: img, globalRect: rect))
    }

    private func finish(_ action: CaptureOverlayAction) {
        let cb = completion
        dismiss()
        cb?(action)
    }
}
