import AppKit
import SwiftUI

/// 截图交互画布：
/// - 鼠标移动自动识别并吸附当前应用窗口（单击锁定窗口，按住拖拽自由框选）
/// - 选框内直接原位英译中（保留绿框与底部工具栏，不另开贴图窗，按 Esc 返回原界面）
/// - 标注工具：矩形、圆形、箭头、画笔、可多行编辑与拖拽移位的文字块
/// - 快捷确认：未启用标注工具时，单击选区内任意位置直接确认保存并复制（按住拖动平移选区）
/// - 固定区域记忆：点击图钉后下次截图自动复现相同尺寸与位置
@MainActor
public final class CaptureCanvasView: NSView, NSTextViewDelegate {
    public let fullScreenImage: CGImage
    public let screenSize: CGSize
    public let windowDetector: WindowSnapDetector

    public var smartSnapEnabled: Bool = AppSettings.shared.smartSnapEnabled

    public var selectionRect: CGRect = .zero {
        didSet {
            if selectionRect.width > 1 && selectionRect.height > 1 {
                hoveredWindow = nil
            }
            if oldValue.size != selectionRect.size || oldValue.origin != selectionRect.origin {
                if translatedRegionImage != nil || translationStatusMessage != nil {
                    translatedRegionImage = nil
                    showTranslatedImage = false
                    translationStatusMessage = nil
                    onTranslationCleared?()
                }
            }
            needsDisplay = true
            onSelectionChanged?(selectionRect)
        }
    }

    public var translatedRegionImage: CGImage? {
        didSet { needsDisplay = true }
    }
    public var showTranslatedImage: Bool = false {
        didSet { needsDisplay = true }
    }
    public var translationStatusMessage: String? {
        didSet { needsDisplay = true }
    }

    public var activeTool: AnnotationToolKind? {
        didSet {
            if activeTool != .text {
                commitActiveTextEditor()
            }
            updateCursor()
        }
    }

    public var strokeColor: NSColor = AppSettings.shared.currentAnnotationNSColor {
        didSet { applyLiveStyleToActiveTextEditor() }
    }
    public var strokeWidth: CGFloat = AppSettings.shared.annotationLineWidth
    public var fontSize: CGFloat = AppSettings.shared.annotationFontSize {
        didSet { applyLiveStyleToActiveTextEditor() }
    }

    public private(set) var annotations: [AnnotationItem] = []
    private var draftAnnotation: AnnotationItem?

    // 正在编辑的文字块状态
    private var activeTextContainer: TextEditorContainerView?
    private var activeTextView: InlineAnnotationTextView?
    private var activeTextTopLeft: CGPoint = .zero
    public var isEditingText: Bool { activeTextView != nil }

    // 悬停窗口吸附状态
    private var hoveredWindow: DetectedWindowInfo?
    private var trackingAreaRef: NSTrackingArea?

    public var onSelectionChanged: ((CGRect) -> Void)?
    public var onQuickConfirmSelection: (() -> Void)?
    public var onAnnotationsChanged: ((Int) -> Void)?
    public var onTranslationCleared: (() -> Void)?

    private enum DragMode {
        case none
        case pendingHoverClickOrDrag(anchor: CGPoint, windowRect: CGRect)
        case pendingConfirmOrMove(anchor: CGPoint, offset: CGPoint)
        case creatingSelection(anchor: CGPoint)
        case movingSelection(offset: CGPoint)
        case movingTextAnnotation(index: Int, offset: CGPoint)
        case resizingHandle(HandlePosition, originalRect: CGRect, startPoint: CGPoint)
        case drawingAnnotation
    }

    private enum HandlePosition: CaseIterable {
        case topLeft, top, topRight, right, bottomRight, bottom, bottomLeft, left
    }

    private var dragMode: DragMode = .none
    private let handleHitRadius: CGFloat = 10

    public init(
        frame: CGRect,
        image: CGImage,
        screenSize: CGSize,
        windows: [DetectedWindowInfo]
    ) {
        self.fullScreenImage = image
        self.screenSize = screenSize
        self.windowDetector = WindowSnapDetector(windows: windows)
        super.init(frame: frame)
        wantsLayer = true
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    public override var acceptsFirstResponder: Bool { true }

    public override func updateTrackingAreas() {
        super.updateTrackingAreas()
        if let existing = trackingAreaRef {
            removeTrackingArea(existing)
        }
        let area = NSTrackingArea(
            rect: bounds,
            options: [.mouseMoved, .activeAlways, .inVisibleRect],
            owner: self,
            userInfo: nil
        )
        addTrackingArea(area)
        trackingAreaRef = area
    }

    public func refreshHoverAtCurrentMouseLocation() {
        guard selectionRect.width <= 1, smartSnapEnabled, let window else { return }
        let globalMouse = NSEvent.mouseLocation
        let winPt = window.convertPoint(fromScreen: globalMouse)
        let localPt = convert(winPt, from: nil)
        if bounds.contains(localPt) {
            updateHoverWindow(at: localPt)
        }
    }

    public func undoLastAnnotation() {
        if isEditingText {
            cancelActiveTextEditor()
            return
        }
        guard !annotations.isEmpty else { return }
        annotations.removeLast()
        needsDisplay = true
        onAnnotationsChanged?(annotations.count)
    }

    public func clearAnnotations() {
        cancelActiveTextEditor()
        annotations.removeAll()
        draftAnnotation = nil
        needsDisplay = true
        onAnnotationsChanged?(0)
    }

    public func renderCleanSelectionImage() -> CGImage? {
        AnnotationRenderer.renderFinalImage(
            fullScreenImage: fullScreenImage,
            screenSize: screenSize,
            selectionRect: selectionRect,
            annotations: []
        )
    }

    public func renderFinalSelectedImage() -> CGImage? {
        commitActiveTextEditor()
        if showTranslatedImage, let translated = translatedRegionImage {
            return AnnotationRenderer.renderAnnotations(
                onRegionImage: translated,
                selectionRect: selectionRect,
                annotations: annotations
            )
        }
        return AnnotationRenderer.renderFinalImage(
            fullScreenImage: fullScreenImage,
            screenSize: screenSize,
            selectionRect: selectionRect,
            annotations: annotations
        )
    }

    // MARK: - 文字块编辑生命周期

    private func beginTextEditing(
        at topLeft: CGPoint,
        initialText: String = "",
        color: NSColor? = nil,
        size: CGFloat? = nil
    ) {
        commitActiveTextEditor()

        let textColor = color ?? strokeColor
        let textFontSize = size ?? fontSize
        let clampedTopLeft = CGPoint(
            x: max(selectionRect.minX + 4, min(selectionRect.maxX - 48, topLeft.x)),
            y: max(selectionRect.minY + textFontSize + 14, min(selectionRect.maxY - 4, topLeft.y))
        )
        activeTextTopLeft = clampedTopLeft

        let container = TextEditorContainerView(frame: .zero)
        let tv = InlineAnnotationTextView(frame: .zero)
        tv.delegate = self
        tv.isRichText = false
        tv.importsGraphics = false
        tv.drawsBackground = false
        tv.isFieldEditor = false
        tv.allowsUndo = true
        tv.isAutomaticQuoteSubstitutionEnabled = false
        tv.isAutomaticDashSubstitutionEnabled = false
        tv.textContainerInset = NSSize(width: 4, height: 3)
        tv.textContainer?.lineFragmentPadding = 2
        tv.textContainer?.widthTracksTextView = false
        tv.textContainer?.containerSize = NSSize(width: max(80, selectionRect.maxX - clampedTopLeft.x - 10), height: CGFloat.greatestFiniteMagnitude)
        tv.string = initialText
        tv.onCommitShortcut = { [weak self] in
            self?.commitActiveTextEditor()
        }
        tv.onCancelShortcut = { [weak self] in
            guard let self else { return }
            let trimmed = self.activeTextView?.string.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
            if trimmed.isEmpty {
                self.cancelActiveTextEditor()
            } else {
                self.commitActiveTextEditor()
            }
        }

        applyTypingStyle(to: tv, color: textColor, fontSize: textFontSize)
        container.addSubview(tv)
        addSubview(container)

        activeTextContainer = container
        activeTextView = tv
        resizeActiveTextEditorToFit()

        window?.makeFirstResponder(tv)
        tv.setSelectedRange(NSRange(location: (tv.string as NSString).length, length: 0))
    }

    private func applyLiveStyleToActiveTextEditor() {
        guard let tv = activeTextView else { return }
        applyTypingStyle(to: tv, color: strokeColor, fontSize: fontSize)
        resizeActiveTextEditorToFit()
    }

    private func applyTypingStyle(to tv: NSTextView, color: NSColor, fontSize: CGFloat) {
        let attrs = AnnotationRenderer.textAttributes(color: color, fontSize: fontSize)
        tv.font = attrs[.font] as? NSFont
        tv.textColor = color
        tv.insertionPointColor = color
        tv.typingAttributes = attrs
        if let storage = tv.textStorage, storage.length > 0 {
            storage.setAttributes(attrs, range: NSRange(location: 0, length: storage.length))
        }
    }

    private func resizeActiveTextEditorToFit() {
        guard let container = activeTextContainer, let tv = activeTextView else { return }
        let maxAvailW = max(90, selectionRect.maxX - activeTextTopLeft.x - 4)
        let maxAvailH = max(fontSize + 18, activeTextTopLeft.y - selectionRect.minY - 4)

        let text = tv.string.isEmpty ? "输入文字" : tv.string
        let attrs = AnnotationRenderer.textAttributes(color: strokeColor, fontSize: fontSize)
        let measured = (text as NSString).boundingRect(
            with: CGSize(width: maxAvailW - 12, height: CGFloat.greatestFiniteMagnitude),
            options: [.usesLineFragmentOrigin, .usesFontLeading],
            attributes: attrs
        )

        let boxW = min(maxAvailW, max(96, ceil(measured.width) + 24))
        let boxH = min(maxAvailH, max(fontSize + 14, ceil(measured.height) + 12))
        let rect = CGRect(x: activeTextTopLeft.x, y: activeTextTopLeft.y - boxH, width: boxW, height: boxH)

        container.frame = rect.integral
        tv.frame = container.bounds
        tv.textContainer?.containerSize = NSSize(width: boxW - 10, height: CGFloat.greatestFiniteMagnitude)
    }

    public func textDidChange(_ notification: Notification) {
        resizeActiveTextEditorToFit()
    }

    public func commitActiveTextEditor() {
        guard let tv = activeTextView else { return }
        let text = tv.string.trimmingCharacters(in: .whitespacesAndNewlines)
        let topLeft = activeTextTopLeft
        let color = tv.textColor ?? strokeColor
        let size = tv.font?.pointSize ?? fontSize

        cleanupTextEditorViews()

        if !text.isEmpty {
            let item = AnnotationItem(
                kind: .text,
                points: [topLeft],
                color: color,
                lineWidth: 1,
                text: text,
                fontSize: size
            )
            annotations.append(item)
            onAnnotationsChanged?(annotations.count)
            needsDisplay = true
        }
    }

    public func cancelActiveTextEditor() {
        guard activeTextView != nil else { return }
        cleanupTextEditorViews()
        needsDisplay = true
    }

    private func cleanupTextEditorViews() {
        activeTextView?.removeFromSuperview()
        activeTextContainer?.removeFromSuperview()
        activeTextView = nil
        activeTextContainer = nil
        window?.makeFirstResponder(self)
    }

    private func hitTestTextAnnotation(at pt: CGPoint) -> Int? {
        for idx in annotations.indices.reversed() {
            let item = annotations[idx]
            guard item.kind == .text else { continue }
            let rect = AnnotationRenderer.textBoundingRect(for: item).insetBy(dx: -4, dy: -4)
            if rect.contains(pt) {
                return idx
            }
        }
        return nil
    }

    private func updateHoverWindow(at pt: CGPoint) {
        guard smartSnapEnabled, selectionRect.width <= 1 else { return }
        let hit = windowDetector.detectWindow(at: pt)
        if hit != hoveredWindow {
            hoveredWindow = hit
            needsDisplay = true
        }
    }

    // MARK: - Drawing

    public override func draw(_ dirtyRect: NSRect) {
        guard let ctx = NSGraphicsContext.current?.cgContext else { return }

        ctx.interpolationQuality = .high
        ctx.draw(fullScreenImage, in: bounds)

        let hasSelection = selectionRect.width > 1 && selectionRect.height > 1
        let displayHighlightRect: CGRect? = hasSelection ? selectionRect : hoveredWindow?.localRect

        ctx.saveGState()
        ctx.setFillColor(NSColor.black.withAlphaComponent(0.42).cgColor)
        if let cutout = displayHighlightRect, cutout.width > 1, cutout.height > 1 {
            let path = CGMutablePath()
            path.addRect(bounds)
            path.addRect(cutout)
            ctx.addPath(path)
            ctx.fillPath(using: .evenOdd)
        } else {
            ctx.fill(bounds)
        }
        ctx.restoreGState()

        let accent = NSColor(srgbRed: 0.09, green: 0.72, blue: 0.42, alpha: 1.0)

        if hasSelection {
            ctx.saveGState()
            ctx.clip(to: selectionRect)

            if showTranslatedImage, let translated = translatedRegionImage {
                ctx.interpolationQuality = .high
                ctx.draw(translated, in: selectionRect)
            }

            for item in annotations {
                AnnotationRenderer.draw(item, in: ctx)
            }
            if let draft = draftAnnotation {
                AnnotationRenderer.draw(draft, in: ctx)
            }
            ctx.restoreGState()

            ctx.saveGState()
            ctx.setStrokeColor(accent.cgColor)
            ctx.setLineWidth(1.8)
            ctx.stroke(selectionRect.insetBy(dx: -0.9, dy: -0.9))

            for pos in HandlePosition.allCases {
                let pt = handlePoint(for: pos, in: selectionRect)
                let handleRect = CGRect(x: pt.x - 3.5, y: pt.y - 3.5, width: 7, height: 7)
                ctx.setFillColor(accent.cgColor)
                ctx.fillEllipse(in: handleRect)
                ctx.setStrokeColor(NSColor.white.cgColor)
                ctx.setLineWidth(1.0)
                ctx.strokeEllipse(in: handleRect)
            }
            ctx.restoreGState()

            var tags: [String] = []
            if let msg = translationStatusMessage {
                tags.append(msg)
            } else if showTranslatedImage {
                tags.append("已译为中文")
            }
            if AppSettings.shared.isFixedRegionEnabled {
                tags.append("已固定")
            }
            drawSizeBadge(for: selectionRect, extraTag: tags.isEmpty ? nil : tags.joined(separator: " · "))
        } else if let win = hoveredWindow {
            ctx.saveGState()
            ctx.setStrokeColor(accent.cgColor)
            ctx.setLineWidth(2.2)
            ctx.stroke(win.localRect.insetBy(dx: -1.1, dy: -1.1))
            ctx.restoreGState()

            let name = win.displayName
            let shortName = name.count > 24 ? String(name.prefix(24)) + "…" : name
            drawSizeBadge(for: win.localRect, extraTag: shortName)
        } else {
            drawCenterHint()
        }
    }

    private func drawSizeBadge(for rect: CGRect, extraTag: String?) {
        let scale = window?.backingScaleFactor ?? 2.0
        let pxW = Int(round(rect.width * scale))
        let pxH = Int(round(rect.height * scale))
        var text = "\(pxW) × \(pxH)"
        if let extraTag, !extraTag.isEmpty {
            text += "  \(extraTag)"
        }

        let attrs: [NSAttributedString.Key: Any] = [
            .font: NSFont.monospacedDigitSystemFont(ofSize: 11.5, weight: .medium),
            .foregroundColor: NSColor.white
        ]
        let nsText = text as NSString
        let size = nsText.size(withAttributes: attrs)
        let padX: CGFloat = 7
        let padY: CGFloat = 3
        let badgeW = size.width + padX * 2
        let badgeH = size.height + padY * 2

        var badgeX = rect.minX
        var badgeY = rect.maxY + 6
        if badgeY + badgeH > bounds.height - 6 {
            badgeY = rect.maxY - badgeH - 6
        }
        badgeX = max(6, min(bounds.width - badgeW - 6, badgeX))

        let bgRect = CGRect(x: badgeX, y: badgeY, width: badgeW, height: badgeH)
        let path = NSBezierPath(roundedRect: bgRect, xRadius: 5, yRadius: 5)
        NSColor.black.withAlphaComponent(0.68).setFill()
        path.fill()

        nsText.draw(at: CGPoint(x: badgeX + padX, y: badgeY + padY), withAttributes: attrs)
    }

    private func drawCenterHint() {
        let hint = "移动鼠标吸附应用窗口 · 单击选中 · 拖拽框选 · 点选区内即保存 · Esc 退出"
        let attrs: [NSAttributedString.Key: Any] = [
            .font: NSFont.systemFont(ofSize: 13, weight: .medium),
            .foregroundColor: NSColor.white.withAlphaComponent(0.92)
        ]
        let nsText = hint as NSString
        let size = nsText.size(withAttributes: attrs)
        let bgRect = CGRect(
            x: (bounds.width - size.width - 24) / 2,
            y: bounds.height - 72,
            width: size.width + 24,
            height: size.height + 12
        )
        let path = NSBezierPath(roundedRect: bgRect, xRadius: 8, yRadius: 8)
        NSColor.black.withAlphaComponent(0.65).setFill()
        path.fill()
        nsText.draw(at: CGPoint(x: bgRect.minX + 12, y: bgRect.minY + 6), withAttributes: attrs)
    }

    // MARK: - Mouse Events

    public override func mouseMoved(with event: NSEvent) {
        let pt = convert(event.locationInWindow, from: nil)
        updateHoverWindow(at: pt)
    }

    public override func mouseDown(with event: NSEvent) {
        let pt = convert(event.locationInWindow, from: nil)

        // 如果正在编辑文字，点击输入框外部 -> 先提交文字块
        if isEditingText {
            if let container = activeTextContainer, container.frame.contains(pt) {
                return
            }
            commitActiveTextEditor()
            // 如果是文字工具且还在选区内，允许用户立刻在别处开启新文字块；如果点的是其他工具状态，先完成提交即可
            if activeTool != .text {
                return
            }
        }

        // 1. 文字工具模式：点击已有文字块支持拖动移位 / 双击重新编辑；点击空白处新建文字块
        if activeTool == .text, selectionRect.contains(pt), selectionRect.width > 5 {
            if let hitIndex = hitTestTextAnnotation(at: pt) {
                let item = annotations[hitIndex]
                if event.clickCount == 2, let topLeft = item.points.first {
                    annotations.remove(at: hitIndex)
                    onAnnotationsChanged?(annotations.count)
                    needsDisplay = true
                    beginTextEditing(
                        at: topLeft,
                        initialText: item.text ?? "",
                        color: item.color,
                        size: item.fontSize
                    )
                    return
                }
                if let topLeft = item.points.first {
                    let offset = CGPoint(x: pt.x - topLeft.x, y: pt.y - topLeft.y)
                    dragMode = .movingTextAnnotation(index: hitIndex, offset: offset)
                    return
                }
            }

            beginTextEditing(at: CGPoint(x: pt.x, y: pt.y + fontSize * 0.55))
            return
        }

        // 2. 其他几何/画笔标注工具
        if let tool = activeTool, tool != .text, selectionRect.contains(pt), selectionRect.width > 5 {
            dragMode = .drawingAnnotation
            draftAnnotation = AnnotationItem(
                kind: tool,
                points: [pt, pt],
                color: strokeColor,
                lineWidth: strokeWidth
            )
            needsDisplay = true
            return
        }

        // 3. 命中 8 个控制点调整选区
        if selectionRect.width > 5, let handle = hitTestHandle(at: pt) {
            dragMode = .resizingHandle(handle, originalRect: selectionRect, startPoint: pt)
            return
        }

        // 4. 未选标注工具时，点击选区内部：单击即确认保存，按住拖动则平移选区
        if selectionRect.width > 5, selectionRect.contains(pt) {
            let offset = CGPoint(x: pt.x - selectionRect.origin.x, y: pt.y - selectionRect.origin.y)
            dragMode = .pendingConfirmOrMove(anchor: pt, offset: offset)
            return
        }

        // 5. 悬停吸附窗口
        if selectionRect.width <= 1, let win = hoveredWindow {
            dragMode = .pendingHoverClickOrDrag(anchor: pt, windowRect: win.localRect)
            return
        }

        // 6. 选区外部重新开始自由拖拽框选
        annotations.removeAll()
        onAnnotationsChanged?(0)
        dragMode = .creatingSelection(anchor: pt)
        selectionRect = CGRect(origin: pt, size: .zero)
    }

    public override func mouseDragged(with event: NSEvent) {
        let pt = clampToBounds(convert(event.locationInWindow, from: nil))

        switch dragMode {
        case .none:
            break

        case .pendingHoverClickOrDrag(let anchor, _):
            if hypot(pt.x - anchor.x, pt.y - anchor.y) >= 5 {
                dragMode = .creatingSelection(anchor: anchor)
                updateSelectionForCreation(anchor: anchor, current: pt)
            }

        case .pendingConfirmOrMove(let anchor, let offset):
            if hypot(pt.x - anchor.x, pt.y - anchor.y) >= 5 {
                dragMode = .movingSelection(offset: offset)
                moveSelection(to: pt, offset: offset)
            }

        case .creatingSelection(let anchor):
            updateSelectionForCreation(anchor: anchor, current: pt)

        case .movingSelection(let offset):
            moveSelection(to: pt, offset: offset)

        case .movingTextAnnotation(let index, let offset):
            guard annotations.indices.contains(index) else { break }
            let newX = max(selectionRect.minX + 2, min(selectionRect.maxX - 24, pt.x - offset.x))
            let newY = max(selectionRect.minY + 20, min(selectionRect.maxY - 2, pt.y - offset.y))
            annotations[index].points = [CGPoint(x: newX, y: newY)]
            needsDisplay = true

        case .resizingHandle(let handle, let original, _):
            selectionRect = computeResizedRect(handle: handle, original: original, currentPoint: pt)

        case .drawingAnnotation:
            guard var draft = draftAnnotation else { return }
            let clampedPt = CGPoint(
                x: max(selectionRect.minX, min(selectionRect.maxX, pt.x)),
                y: max(selectionRect.minY, min(selectionRect.maxY, pt.y))
            )
            if draft.kind == .pen {
                if let last = draft.points.last, hypot(clampedPt.x - last.x, clampedPt.y - last.y) >= 1.5 {
                    draft.points.append(clampedPt)
                }
            } else {
                if draft.points.count >= 2 {
                    draft.points[1] = clampedPt
                } else {
                    draft.points.append(clampedPt)
                }
            }
            draftAnnotation = draft
            needsDisplay = true
        }
    }

    public override func mouseUp(with event: NSEvent) {
        switch dragMode {
        case .pendingHoverClickOrDrag(_, let windowRect):
            if windowRect.width >= 10, windowRect.height >= 10 {
                selectionRect = windowRect.integral
            }

        case .pendingConfirmOrMove:
            dragMode = .none
            onQuickConfirmSelection?()
            return

        case .drawingAnnotation:
            if let draft = draftAnnotation {
                let isValid = draft.kind == .pen
                    ? draft.points.count >= 2
                    : (draft.boundingRect.width >= 3 || draft.boundingRect.height >= 3)
                if isValid {
                    annotations.append(draft)
                    onAnnotationsChanged?(annotations.count)
                }
                draftAnnotation = nil
                needsDisplay = true
            }

        default:
            break
        }
        dragMode = .none
    }

    // MARK: - Helpers

    private func moveSelection(to pt: CGPoint, offset: CGPoint) {
        var newOrigin = CGPoint(x: pt.x - offset.x, y: pt.y - offset.y)
        newOrigin.x = max(0, min(bounds.width - selectionRect.width, newOrigin.x))
        newOrigin.y = max(0, min(bounds.height - selectionRect.height, newOrigin.y))
        let dx = newOrigin.x - selectionRect.origin.x
        let dy = newOrigin.y - selectionRect.origin.y
        if dx != 0 || dy != 0 {
            annotations = annotations.map { item in
                var copy = item
                copy.points = item.points.map { CGPoint(x: $0.x + dx, y: $0.y + dy) }
                return copy
            }
        }
        selectionRect = CGRect(origin: newOrigin, size: selectionRect.size).integral
    }

    private func updateSelectionForCreation(anchor: CGPoint, current pt: CGPoint) {
        let rect = CGRect(
            x: min(anchor.x, pt.x),
            y: min(anchor.y, pt.y),
            width: abs(pt.x - anchor.x),
            height: abs(pt.y - anchor.y)
        )
        selectionRect = rect.integral
    }

    private func clampToBounds(_ pt: CGPoint) -> CGPoint {
        CGPoint(
            x: max(0, min(bounds.width, pt.x)),
            y: max(0, min(bounds.height, pt.y))
        )
    }

    private func handlePoint(for pos: HandlePosition, in rect: CGRect) -> CGPoint {
        switch pos {
        case .topLeft: return CGPoint(x: rect.minX, y: rect.maxY)
        case .top: return CGPoint(x: rect.midX, y: rect.maxY)
        case .topRight: return CGPoint(x: rect.maxX, y: rect.maxY)
        case .right: return CGPoint(x: rect.maxX, y: rect.midY)
        case .bottomRight: return CGPoint(x: rect.maxX, y: rect.minY)
        case .bottom: return CGPoint(x: rect.midX, y: rect.minY)
        case .bottomLeft: return CGPoint(x: rect.minX, y: rect.minY)
        case .left: return CGPoint(x: rect.minX, y: rect.midY)
        }
    }

    private func hitTestHandle(at pt: CGPoint) -> HandlePosition? {
        for pos in HandlePosition.allCases {
            let hp = handlePoint(for: pos, in: selectionRect)
            if hypot(pt.x - hp.x, pt.y - hp.y) <= handleHitRadius {
                return pos
            }
        }
        return nil
    }

    private func computeResizedRect(handle: HandlePosition, original: CGRect, currentPoint: CGPoint) -> CGRect {
        var minX = original.minX
        var maxX = original.maxX
        var minY = original.minY
        var maxY = original.maxY

        switch handle {
        case .topLeft:
            minX = min(currentPoint.x, maxX - 16)
            maxY = max(currentPoint.y, minY + 16)
        case .top:
            maxY = max(currentPoint.y, minY + 16)
        case .topRight:
            maxX = max(currentPoint.x, minX + 16)
            maxY = max(currentPoint.y, minY + 16)
        case .right:
            maxX = max(currentPoint.x, minX + 16)
        case .bottomRight:
            maxX = max(currentPoint.x, minX + 16)
            minY = min(currentPoint.y, maxY - 16)
        case .bottom:
            minY = min(currentPoint.y, maxY - 16)
        case .bottomLeft:
            minX = min(currentPoint.x, maxX - 16)
            minY = min(currentPoint.y, maxY - 16)
        case .left:
            minX = min(currentPoint.x, maxX - 16)
        }

        return CGRect(x: minX, y: minY, width: maxX - minX, height: maxY - minY).integral
    }

    private func updateCursor() {
        switch activeTool {
        case .text:
            NSCursor.iBeam.set()
        case .some:
            NSCursor.crosshair.set()
        case .none:
            NSCursor.arrow.set()
        }
    }
}

/// 文字块输入外框（清晰虚线边框 + 轻度半透明底，方便看清正在输入的位置）
private final class TextEditorContainerView: NSView {
    override func draw(_ dirtyRect: NSRect) {
        let rect = bounds.insetBy(dx: 0.75, dy: 0.75)
        let path = NSBezierPath(roundedRect: rect, xRadius: 4, yRadius: 4)
        NSColor.black.withAlphaComponent(0.14).setFill()
        path.fill()
        NSColor(srgbRed: 0.09, green: 0.78, blue: 0.45, alpha: 0.95).setStroke()
        path.lineWidth = 1.2
        path.setLineDash([4, 3], count: 2, phase: 0)
        path.stroke()
    }
}

/// 支持中文输入法、Cmd+Enter 确认、Esc 结束编辑的原生内联文本输入框
private final class InlineAnnotationTextView: NSTextView {
    var onCommitShortcut: (() -> Void)?
    var onCancelShortcut: (() -> Void)?

    override func keyDown(with event: NSEvent) {
        // 如果中文输入法正在组合拼音（markedText），所有按键交给输入法处理！
        if hasMarkedText() {
            super.keyDown(with: event)
            return
        }
        if event.keyCode == 53 { // Esc
            onCancelShortcut?()
            return
        }
        if (event.keyCode == 36 || event.keyCode == 76) && event.modifierFlags.contains(.command) {
            onCommitShortcut?()
            return
        }
        super.keyDown(with: event)
    }
}
