import AppKit
import SwiftUI

public enum VaultViewMode: String, CaseIterable, Identifiable {
    case grid
    case list

    public var id: String { rawValue }
    public var title: String {
        switch self {
        case .grid: return "缩略图"
        case .list: return "列表"
        }
    }
    public var icon: String {
        switch self {
        case .grid: return "square.grid.2x2"
        case .list: return "list.bullet"
        }
    }
}

/// 原生 AppKit 仓库画布包装：完整支持缩略图/列表双视图、空白处拖拽框选、类 iPhone 滑动多选、Ctrl+C / Cmd+C 快捷复制
public struct VaultCanvasRepresentable: NSViewRepresentable {
    public let items: [VaultItem]
    public let viewMode: VaultViewMode
    public let thumbnailScale: CGFloat
    public let retentionDays: Int
    @Binding public var selectedIDs: Set<UUID>
    public var scrollToBottomTrigger: Int

    public var onCopySelected: () -> Void
    public var onDeleteSelected: () -> Void
    public var onPreviewItem: (VaultItem) -> Void
    public var onTranslateItem: (VaultItem) -> Void
    public var onOCRItem: (VaultItem) -> Void

    public func makeNSView(context: Context) -> NSScrollView {
        let scrollView = NSScrollView()
        scrollView.hasVerticalScroller = true
        scrollView.hasHorizontalScroller = false
        scrollView.autohidesScrollers = true
        scrollView.drawsBackground = true
        scrollView.backgroundColor = NSColor.windowBackgroundColor

        let docView = VaultInteractiveDocumentView(frame: .zero)
        docView.onSelectionChanged = { ids in
            DispatchQueue.main.async {
                self.selectedIDs = ids
            }
        }
        docView.onCopyRequested = onCopySelected
        docView.onDeleteRequested = onDeleteSelected
        docView.onDoubleClickItem = onPreviewItem
        docView.onTranslateItem = onTranslateItem
        docView.onOCRItem = onOCRItem

        scrollView.documentView = docView
        context.coordinator.scrollView = scrollView
        context.coordinator.documentView = docView
        return scrollView
    }

    public func updateNSView(_ scrollView: NSScrollView, context: Context) {
        guard let docView = context.coordinator.documentView else { return }
        docView.onCopyRequested = onCopySelected
        docView.onDeleteRequested = onDeleteSelected
        docView.onDoubleClickItem = onPreviewItem
        docView.onTranslateItem = onTranslateItem
        docView.onOCRItem = onOCRItem

        docView.updateContent(
            items: items,
            viewMode: viewMode,
            thumbnailScale: thumbnailScale,
            retentionDays: retentionDays,
            selectedIDs: selectedIDs,
            availableWidth: scrollView.contentSize.width
        )

        if context.coordinator.lastScrollTrigger != scrollToBottomTrigger {
            context.coordinator.lastScrollTrigger = scrollToBottomTrigger
            DispatchQueue.main.async {
                docView.scrollToBottom()
            }
        }
    }

    public func makeCoordinator() -> Coordinator {
        Coordinator()
    }

    public final class Coordinator {
        weak var scrollView: NSScrollView?
        weak var documentView: VaultInteractiveDocumentView?
        var lastScrollTrigger: Int = -1
    }
}

/// 高性能 AppKit 翻转坐标文档视图：负责从旧到新排版、橡皮筋框选、滑动多选与快捷键响应
@MainActor
public final class VaultInteractiveDocumentView: NSView {
    private var items: [VaultItem] = []
    private var viewMode: VaultViewMode = .grid
    private var thumbnailScale: CGFloat = 1.0
    private var retentionDays: Int = 7
    private var selectedIDs: Set<UUID> = []
    private var lastClickedIndex: Int? = nil

    private var itemFrames: [UUID: CGRect] = [:]
    private var orderedFrames: [(item: VaultItem, frame: CGRect, index: Int)] = []

    // 交互状态
    private enum InteractionMode {
        case none
        case marquee(start: CGPoint, current: CGPoint, baseSelection: Set<UUID>)
        case swipeSelect(startPoint: CGPoint, targetSelected: Bool, baseSelection: Set<UUID>, visited: Set<UUID>, hasDragged: Bool)
    }
    private var interactionMode: InteractionMode = .none

    public var onSelectionChanged: ((Set<UUID>) -> Void)?
    public var onCopyRequested: (() -> Void)?
    public var onDeleteRequested: (() -> Void)?
    public var onDoubleClickItem: ((VaultItem) -> Void)?
    public var onTranslateItem: ((VaultItem) -> Void)?
    public var onOCRItem: ((VaultItem) -> Void)?

    private static let dateFormatter: DateFormatter = {
        let f = DateFormatter()
        f.dateFormat = "MM-dd HH:mm:ss"
        return f
    }()

    public override var isFlipped: Bool { true }
    public override var acceptsFirstResponder: Bool { true }

    public func updateContent(
        items: [VaultItem],
        viewMode: VaultViewMode,
        thumbnailScale: CGFloat,
        retentionDays: Int,
        selectedIDs: Set<UUID>,
        availableWidth: CGFloat
    ) {
        self.items = items
        self.viewMode = viewMode
        self.thumbnailScale = thumbnailScale
        self.retentionDays = retentionDays
        self.selectedIDs = selectedIDs
        relayout(forWidth: max(320, availableWidth))
        needsDisplay = true
    }

    public override func viewDidEndLiveResize() {
        super.viewDidEndLiveResize()
        if let width = enclosingScrollView?.contentSize.width {
            relayout(forWidth: max(320, width))
            needsDisplay = true
        }
    }

    public func scrollToBottom() {
        guard let scrollView = enclosingScrollView else { return }
        let maxY = max(0, frame.height - scrollView.contentSize.height)
        scrollView.contentView.scroll(to: CGPoint(x: 0, y: maxY))
        scrollView.reflectScrolledClipView(scrollView.contentView)
    }

    private func relayout(forWidth width: CGFloat) {
        itemFrames.removeAll(keepingCapacity: true)
        orderedFrames.removeAll(keepingCapacity: true)

        let padding: CGFloat = 18
        let usableWidth = max(200, width - padding * 2)
        var totalHeight: CGFloat = padding

        switch viewMode {
        case .grid:
            let spacing: CGFloat = 14
            let targetCardW = 148 * thumbnailScale
            let columns = max(1, Int(floor((usableWidth + spacing) / (targetCardW + spacing))))
            let cardW = floor((usableWidth - CGFloat(columns - 1) * spacing) / CGFloat(columns))
            let cardH = floor(cardW * 0.78 + 44)

            for (idx, item) in items.enumerated() {
                let row = idx / columns
                let col = idx % columns
                let x = padding + CGFloat(col) * (cardW + spacing)
                let y = padding + CGFloat(row) * (cardH + spacing)
                let rect = CGRect(x: x, y: y, width: cardW, height: cardH)
                itemFrames[item.id] = rect
                orderedFrames.append((item, rect, idx))
            }

            let rowCount = items.isEmpty ? 0 : ((items.count - 1) / columns + 1)
            totalHeight = padding * 2 + CGFloat(rowCount) * cardH + CGFloat(max(0, rowCount - 1)) * spacing

        case .list:
            let rowH: CGFloat = 68
            let spacing: CGFloat = 8
            for (idx, item) in items.enumerated() {
                let y = padding + CGFloat(idx) * (rowH + spacing)
                let rect = CGRect(x: padding, y: y, width: usableWidth, height: rowH)
                itemFrames[item.id] = rect
                orderedFrames.append((item, rect, idx))
            }
            totalHeight = padding * 2 + CGFloat(items.count) * rowH + CGFloat(max(0, items.count - 1)) * spacing
        }

        let minHeight = enclosingScrollView?.contentSize.height ?? 420
        let finalHeight = max(minHeight, totalHeight)
        if abs(frame.width - width) > 0.5 || abs(frame.height - finalHeight) > 0.5 {
            frame = CGRect(x: 0, y: 0, width: width, height: finalHeight)
        }
    }

    // MARK: - Drawing

    public override func draw(_ dirtyRect: NSRect) {
        if let scrollW = enclosingScrollView?.contentSize.width, abs(scrollW - bounds.width) > 2 {
            relayout(forWidth: max(320, scrollW))
        }

        NSColor.windowBackgroundColor.setFill()
        dirtyRect.fill()

        if items.isEmpty {
            drawEmptyState()
            return
        }

        for entry in orderedFrames {
            guard entry.frame.intersects(dirtyRect) else { continue }
            let isSelected = selectedIDs.contains(entry.item.id)
            switch viewMode {
            case .grid:
                drawGridCard(item: entry.item, in: entry.frame, isSelected: isSelected)
            case .list:
                drawListRow(item: entry.item, in: entry.frame, isSelected: isSelected)
            }
        }

        // 绘制空白处框选的橡皮筋蓝色选框
        if case .marquee(let start, let current, _) = interactionMode {
            let rect = normalizedRect(from: start, to: current)
            NSColor.controlAccentColor.withAlphaComponent(0.16).setFill()
            let path = NSBezierPath(roundedRect: rect, xRadius: 4, yRadius: 4)
            path.fill()
            NSColor.controlAccentColor.withAlphaComponent(0.85).setStroke()
            path.lineWidth = 1.4
            path.stroke()
        }
    }

    private func drawEmptyState() {
        let title = "截图仓库还是空的"
        let sub = "按下全局快捷键 \(AppSettings.shared.captureHotKey.readableDescription) 开始截图，7 天内的截图与连拍都会自动按时间从旧到新保存在这里"
        let titleAttrs: [NSAttributedString.Key: Any] = [
            .font: NSFont.systemFont(ofSize: 16, weight: .semibold),
            .foregroundColor: NSColor.secondaryLabelColor
        ]
        let subAttrs: [NSAttributedString.Key: Any] = [
            .font: NSFont.systemFont(ofSize: 12.5),
            .foregroundColor: NSColor.tertiaryLabelColor
        ]
        let tSize = (title as NSString).size(withAttributes: titleAttrs)
        let sSize = (sub as NSString).size(withAttributes: subAttrs)
        let cy = bounds.height * 0.42
        (title as NSString).draw(at: CGPoint(x: (bounds.width - tSize.width) / 2, y: cy), withAttributes: titleAttrs)
        (sub as NSString).draw(at: CGPoint(x: max(20, (bounds.width - sSize.width) / 2), y: cy + 28), withAttributes: subAttrs)
    }

    private func drawGridCard(item: VaultItem, in rect: CGRect, isSelected: Bool) {
        let cardPath = NSBezierPath(roundedRect: rect, xRadius: 10, yRadius: 10)
        (isSelected ? NSColor.controlAccentColor.withAlphaComponent(0.14) : NSColor.controlBackgroundColor).setFill()
        cardPath.fill()

        let borderColor = isSelected ? NSColor.controlAccentColor : NSColor.separatorColor.withAlphaComponent(0.55)
        borderColor.setStroke()
        cardPath.lineWidth = isSelected ? 2.4 : 1.0
        cardPath.stroke()

        // 缩略图区域
        let imgRect = CGRect(x: rect.minX + 6, y: rect.minY + 6, width: rect.width - 12, height: rect.height - 48)
        let imgClip = NSBezierPath(roundedRect: imgRect, xRadius: 7, yRadius: 7)
        NSGraphicsContext.saveGraphicsState()
        imgClip.addClip()
        NSColor.black.withAlphaComponent(0.06).setFill()
        imgRect.fill()

        if let thumb = VaultStore.shared.thumbnailImage(for: item) {
            drawAspectFit(image: thumb, in: imgRect)
        }
        NSGraphicsContext.restoreGraphicsState()

        // 右上角勾选圆标
        let checkRect = CGRect(x: rect.maxX - 24, y: rect.minY + 10, width: 16, height: 16)
        if isSelected {
            NSColor.controlAccentColor.setFill()
            NSBezierPath(ovalIn: checkRect).fill()
            drawCheckmark(in: checkRect, color: .white)
        } else {
            NSColor.black.withAlphaComponent(0.22).setFill()
            NSBezierPath(ovalIn: checkRect).fill()
            NSColor.white.withAlphaComponent(0.8).setStroke()
            let ring = NSBezierPath(ovalIn: checkRect.insetBy(dx: 0.75, dy: 0.75))
            ring.lineWidth = 1.2
            ring.stroke()
        }

        // 左上角来源小标签（连拍/翻译）
        if item.sourceType != .screenshot {
            let badgeText = item.sourceType.label
            let bAttrs: [NSAttributedString.Key: Any] = [
                .font: NSFont.systemFont(ofSize: 9.5, weight: .semibold),
                .foregroundColor: NSColor.white
            ]
            let bSize = (badgeText as NSString).size(withAttributes: bAttrs)
            let bRect = CGRect(x: rect.minX + 10, y: rect.minY + 10, width: bSize.width + 10, height: 16)
            let bg = item.sourceType == .continuous ? NSColor.systemGreen.withAlphaComponent(0.88) : NSColor.systemBlue.withAlphaComponent(0.88)
            bg.setFill()
            NSBezierPath(roundedRect: bRect, xRadius: 4, yRadius: 4).fill()
            (badgeText as NSString).draw(at: CGPoint(x: bRect.minX + 5, y: bRect.minY + 2), withAttributes: bAttrs)
        }

        // 底部元数据（时间 + 尺寸 + 剩余天数）
        let timeStr = Self.dateFormatter.string(from: item.createdAt)
        let remDays = item.remainingDays(retentionDays: retentionDays)
        let titleAttrs: [NSAttributedString.Key: Any] = [
            .font: NSFont.monospacedDigitSystemFont(ofSize: 11, weight: .medium),
            .foregroundColor: NSColor.labelColor
        ]
        let subAttrs: [NSAttributedString.Key: Any] = [
            .font: NSFont.systemFont(ofSize: 10),
            .foregroundColor: NSColor.secondaryLabelColor
        ]
        (timeStr as NSString).draw(at: CGPoint(x: rect.minX + 8, y: rect.maxY - 36), withAttributes: titleAttrs)
        let meta = "\(item.pixelWidth)×\(item.pixelHeight) · 剩\(remDays)天"
        (meta as NSString).draw(at: CGPoint(x: rect.minX + 8, y: rect.maxY - 20), withAttributes: subAttrs)
    }

    private func drawListRow(item: VaultItem, in rect: CGRect, isSelected: Bool) {
        let rowPath = NSBezierPath(roundedRect: rect, xRadius: 8, yRadius: 8)
        (isSelected ? NSColor.controlAccentColor.withAlphaComponent(0.15) : NSColor.controlBackgroundColor).setFill()
        rowPath.fill()

        let borderColor = isSelected ? NSColor.controlAccentColor : NSColor.separatorColor.withAlphaComponent(0.45)
        borderColor.setStroke()
        rowPath.lineWidth = isSelected ? 2.0 : 0.8
        rowPath.stroke()

        // 左侧复选框圆标
        let checkRect = CGRect(x: rect.minX + 12, y: rect.midY - 9, width: 18, height: 18)
        if isSelected {
            NSColor.controlAccentColor.setFill()
            NSBezierPath(ovalIn: checkRect).fill()
            drawCheckmark(in: checkRect, color: .white)
        } else {
            NSColor.tertiaryLabelColor.setStroke()
            let ring = NSBezierPath(ovalIn: checkRect.insetBy(dx: 0.75, dy: 0.75))
            ring.lineWidth = 1.2
            ring.stroke()
        }

        // 缩略小图
        let thumbRect = CGRect(x: rect.minX + 40, y: rect.minY + 8, width: 82, height: rect.height - 16)
        let clip = NSBezierPath(roundedRect: thumbRect, xRadius: 5, yRadius: 5)
        NSGraphicsContext.saveGraphicsState()
        clip.addClip()
        NSColor.black.withAlphaComponent(0.06).setFill()
        thumbRect.fill()
        if let thumb = VaultStore.shared.thumbnailImage(for: item) {
            drawAspectFit(image: thumb, in: thumbRect)
        }
        NSGraphicsContext.restoreGraphicsState()

        // 文本信息
        let textX = thumbRect.maxX + 14
        let timeStr = Self.dateFormatter.string(from: item.createdAt)
        let sizeStr = ByteCountFormatter.string(fromByteCount: item.fileSizeBytes, countStyle: .file)
        let remDays = item.remainingDays(retentionDays: retentionDays)

        let nameAttrs: [NSAttributedString.Key: Any] = [
            .font: NSFont.systemFont(ofSize: 13, weight: .medium),
            .foregroundColor: NSColor.labelColor
        ]
        let detailAttrs: [NSAttributedString.Key: Any] = [
            .font: NSFont.monospacedDigitSystemFont(ofSize: 11.5, weight: .regular),
            .foregroundColor: NSColor.secondaryLabelColor
        ]

        ("\(timeStr)  ·  \(item.sourceType.label)" as NSString).draw(
            at: CGPoint(x: textX, y: rect.minY + 14),
            withAttributes: nameAttrs
        )
        ("\(item.pixelWidth) × \(item.pixelHeight) px   |   \(sizeStr)   |   剩余 \(remDays) 天自动过期" as NSString).draw(
            at: CGPoint(x: textX, y: rect.minY + 38),
            withAttributes: detailAttrs
        )
    }

    private func drawAspectFit(image: NSImage, in rect: CGRect) {
        let size = image.size
        guard size.width > 0, size.height > 0 else { return }
        let scale = min(rect.width / size.width, rect.height / size.height)
        let drawW = size.width * scale
        let drawH = size.height * scale
        let drawRect = CGRect(
            x: rect.minX + (rect.width - drawW) / 2,
            y: rect.minY + (rect.height - drawH) / 2,
            width: drawW,
            height: drawH
        )
        image.draw(in: drawRect, from: .zero, operation: .sourceOver, fraction: 1.0, respectFlipped: true, hints: nil)
    }

    private func drawCheckmark(in rect: CGRect, color: NSColor) {
        let path = NSBezierPath()
        path.move(to: CGPoint(x: rect.minX + rect.width * 0.27, y: rect.minY + rect.height * 0.52))
        path.line(to: CGPoint(x: rect.minX + rect.width * 0.44, y: rect.minY + rect.height * 0.70))
        path.line(to: CGPoint(x: rect.minX + rect.width * 0.74, y: rect.minY + rect.height * 0.34))
        color.setStroke()
        path.lineWidth = 1.8
        path.lineCapStyle = .round
        path.lineJoinStyle = .round
        path.stroke()
    }

    // MARK: - 鼠标交互（空白处框选 + 滑动多选 + Cmd/Shift 多选 + 双击预览）

    public override func mouseDown(with event: NSEvent) {
        window?.makeFirstResponder(self)
        let pt = convert(event.locationInWindow, from: nil)
        let flags = event.modifierFlags

        if let hit = hitTestItem(at: pt) {
            if event.clickCount == 2 {
                onDoubleClickItem?(hit.item)
                return
            }

            if flags.contains(.shift), let anchorIdx = lastClickedIndex {
                let lo = min(anchorIdx, hit.index)
                let hi = max(anchorIdx, hit.index)
                var next = selectedIDs
                for i in lo...hi where i < items.count {
                    next.insert(items[i].id)
                }
                applySelection(next)
                return
            }

            if flags.contains(.command) {
                var next = selectedIDs
                if next.contains(hit.item.id) {
                    next.remove(hit.item.id)
                } else {
                    next.insert(hit.item.id)
                }
                lastClickedIndex = hit.index
                applySelection(next)
                return
            }

            // 落在卡片上：支持点击选中，也支持按住直接滑动经过多张卡片完成“滑动多选”
            let currentlySelected = selectedIDs.contains(hit.item.id)
            let targetSelect = !currentlySelected
            let base = selectedIDs
            lastClickedIndex = hit.index
            interactionMode = .swipeSelect(
                startPoint: pt,
                targetSelected: targetSelect,
                baseSelection: base,
                visited: [hit.item.id],
                hasDragged: false
            )
            // 先立即响应单选视觉，如果用户开始拖动则切入滑动多选（保留原已选项并连续增/删）
            if !currentlySelected {
                applySelection([hit.item.id])
            }
        } else {
            // 落在空白处：启动橡皮筋框选（Marquee）
            let base = flags.contains(.command) ? selectedIDs : Set<UUID>()
            if !flags.contains(.command) {
                applySelection([])
            }
            interactionMode = .marquee(start: pt, current: pt, baseSelection: base)
            needsDisplay = true
        }
    }

    public override func mouseDragged(with event: NSEvent) {
        let pt = convert(event.locationInWindow, from: nil)
        autoscroll(with: event)

        switch interactionMode {
        case .none:
            break

        case .marquee(let start, _, let base):
            interactionMode = .marquee(start: start, current: pt, baseSelection: base)
            let rect = normalizedRect(from: start, to: pt)
            var next = base
            for entry in orderedFrames where entry.frame.intersects(rect) {
                next.insert(entry.item.id)
            }
            applySelection(next)
            needsDisplay = true

        case .swipeSelect(let startPoint, let targetSelected, let base, var visited, var hasDragged):
            if !hasDragged && hypot(pt.x - startPoint.x, pt.y - startPoint.y) >= 6 {
                hasDragged = true
            }
            if hasDragged {
                if let hit = hitTestItem(at: pt) {
                    visited.insert(hit.item.id)
                }
                var next = base
                for id in visited {
                    if targetSelected {
                        next.insert(id)
                    } else {
                        next.remove(id)
                    }
                }
                interactionMode = .swipeSelect(
                    startPoint: startPoint,
                    targetSelected: targetSelected,
                    baseSelection: base,
                    visited: visited,
                    hasDragged: true
                )
                applySelection(next)
            }
        }
    }

    public override func mouseUp(with event: NSEvent) {
        if case .swipeSelect(_, _, _, let visited, let hasDragged) = interactionMode, !hasDragged, let onlyID = visited.first {
            // 只是普通单击已选中项 -> 聚焦单选该项
            applySelection([onlyID])
        }
        interactionMode = .none
        needsDisplay = true
    }

    // MARK: - 键盘快捷键（同时支持 Ctrl+C 与 Cmd+C 复制，Cmd+A 全选，Delete 删除）

    public override func keyDown(with event: NSEvent) {
        let flags = event.modifierFlags.intersection(.deviceIndependentFlagsMask)
        let key = event.charactersIgnoringModifiers?.lowercased() ?? ""

        // Ctrl + C 或 Cmd + C 快捷复制！
        if key == "c", (flags == .control || flags == .command) {
            onCopyRequested?()
            return
        }

        // Cmd + A 或 Ctrl + A 在仓库内全选
        if key == "a", flags == .command {
            applySelection(Set(items.map(\.id)))
            return
        }

        // Backspace / Forward Delete 删除选中项
        if event.keyCode == 51 || event.keyCode == 117 {
            if !selectedIDs.isEmpty {
                onDeleteRequested?()
                return
            }
        }

        // Escape 取消选择
        if event.keyCode == 53 {
            applySelection([])
            return
        }

        super.keyDown(with: event)
    }

    // MARK: - 右键菜单

    public override func menu(for event: NSEvent) -> NSMenu? {
        let pt = convert(event.locationInWindow, from: nil)
        let hit = hitTestItem(at: pt)
        if let hit, !selectedIDs.contains(hit.item.id) {
            applySelection([hit.item.id])
        }
        guard !selectedIDs.isEmpty else { return nil }

        let menu = NSMenu()

        let copyItem = NSMenuItem(
            title: "复制选中的 \(selectedIDs.count) 张图片 (Ctrl+C / ⌘C)",
            action: #selector(menuCopy),
            keyEquivalent: ""
        )
        copyItem.target = self
        menu.addItem(copyItem)

        if selectedIDs.count == 1, let single = hit?.item ?? items.first(where: { selectedIDs.contains($0.id) }) {
            let previewItem = NSMenuItem(title: "查看大图", action: #selector(menuPreview(_:)), keyEquivalent: "")
            previewItem.representedObject = single
            previewItem.target = self
            menu.addItem(previewItem)

            let translateItem = NSMenuItem(title: "原位英译中贴图", action: #selector(menuTranslate(_:)), keyEquivalent: "")
            translateItem.representedObject = single
            translateItem.target = self
            menu.addItem(translateItem)

            let ocrItem = NSMenuItem(title: "提取图片文字 (OCR)", action: #selector(menuOCR(_:)), keyEquivalent: "")
            ocrItem.representedObject = single
            ocrItem.target = self
            menu.addItem(ocrItem)
        }

        menu.addItem(.separator())

        let deleteItem = NSMenuItem(title: "删除选中项", action: #selector(menuDelete), keyEquivalent: "")
        deleteItem.target = self
        menu.addItem(deleteItem)

        return menu
    }

    @objc private func menuCopy() { onCopyRequested?() }
    @objc private func menuDelete() { onDeleteRequested?() }
    @objc private func menuPreview(_ sender: NSMenuItem) {
        if let item = sender.representedObject as? VaultItem { onDoubleClickItem?(item) }
    }
    @objc private func menuTranslate(_ sender: NSMenuItem) {
        if let item = sender.representedObject as? VaultItem { onTranslateItem?(item) }
    }
    @objc private func menuOCR(_ sender: NSMenuItem) {
        if let item = sender.representedObject as? VaultItem { onOCRItem?(item) }
    }

    // MARK: - Helpers

    private func hitTestItem(at pt: CGPoint) -> (item: VaultItem, frame: CGRect, index: Int)? {
        orderedFrames.first { $0.frame.contains(pt) }
    }

    private func normalizedRect(from a: CGPoint, to b: CGPoint) -> CGRect {
        CGRect(x: min(a.x, b.x), y: min(a.y, b.y), width: abs(b.x - a.x), height: abs(b.y - a.y))
    }

    private func applySelection(_ next: Set<UUID>) {
        guard next != selectedIDs else { return }
        selectedIDs = next
        onSelectionChanged?(next)
        needsDisplay = true
    }
}
