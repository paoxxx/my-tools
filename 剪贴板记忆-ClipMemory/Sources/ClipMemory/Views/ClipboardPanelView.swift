import AppKit
import SwiftUI

struct ClipboardPanelView: View {
    @ObservedObject var store: ClipboardStore
    @ObservedObject var settings = AppSettings.shared
    @FocusState private var searchFocused: Bool

    var body: some View {
        VStack(spacing: 0) {
            topSearchBar
            Divider().opacity(0.6)

            // Main Split Area
            HStack(spacing: 0) {
                leftListPane
                    .frame(width: 318)

                Divider().opacity(0.6)

                rightDetailPane
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
            .frame(maxHeight: .infinity)

            Divider().opacity(0.6)
            bottomStatusBar
        }
        .frame(width: 860, height: 560)
        .background(
            VisualEffectView(material: .hudWindow, blendingMode: .behindWindow, state: .active)
        )
        .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 14, style: .continuous)
                .stroke(Color.primary.opacity(0.14), lineWidth: 1)
        )
        .onAppear {
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.03) {
                searchFocused = true
            }
        }
        .onReceive(NotificationCenter.default.publisher(for: .clipMemoryPanelDidShow)) { _ in
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.03) {
                searchFocused = true
            }
        }
    }

    // MARK: - Top Search & Filter Bar

    private var topSearchBar: some View {
        HStack(spacing: 10) {
            Image(systemName: "magnifyingglass")
                .font(.system(size: 16, weight: .medium))
                .foregroundColor(.secondary)

            TextField("搜索剪贴板记忆（文字、文件名、来源应用）...", text: $store.searchText)
                .textFieldStyle(.plain)
                .font(.system(size: 15))
                .focused($searchFocused)

            if !store.searchText.isEmpty {
                Button {
                    store.searchText = ""
                } label: {
                    Image(systemName: "xmark.circle.fill")
                        .foregroundColor(.secondary)
                }
                .buttonStyle(.plain)
            }

            // Type Filter Picker
            Picker("", selection: $store.selectedFilter) {
                ForEach(ClipFilter.allCases) { filter in
                    Text(filter.displayName).tag(filter)
                }
            }
            .labelsHidden()
            .pickerStyle(.menu)
            .frame(width: 112)
            .help("按类型筛选 (⌘P)")

            // Settings Button
            Button {
                store.onOpenSettings?()
            } label: {
                Image(systemName: "gearshape")
                    .font(.system(size: 14, weight: .medium))
                    .foregroundColor(.secondary)
                    .frame(width: 28, height: 28)
                    .background(Color.primary.opacity(0.06))
                    .clipShape(RoundedRectangle(cornerRadius: 7, style: .continuous))
            }
            .buttonStyle(.plain)
            .help("偏好设置 (⌘,)")
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 12)
    }

    // MARK: - Left History List

    private var leftListPane: some View {
        Group {
            if store.filteredItems.isEmpty {
                VStack(spacing: 10) {
                    Image(systemName: store.searchText.isEmpty ? "doc.on.clipboard" : "magnifyingglass")
                        .font(.system(size: 32))
                        .foregroundColor(.secondary.opacity(0.6))
                    Text(store.searchText.isEmpty ? "暂无剪贴板记忆" : "未找到匹配的记录")
                        .font(.system(size: 13, weight: .medium))
                        .foregroundColor(.secondary)
                    if store.searchText.isEmpty {
                        Text("复制文字、截图或文件后会自动记录")
                            .font(.caption)
                            .foregroundColor(.secondary.opacity(0.8))
                    }
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                ScrollViewReader { proxy in
                    ScrollView {
                        LazyVStack(alignment: .leading, spacing: 2) {
                            ForEach(store.groupedSections) { section in
                                Text(section.title)
                                    .font(.system(size: 11, weight: .semibold))
                                    .foregroundColor(.secondary)
                                    .padding(.horizontal, 12)
                                    .padding(.top, 10)
                                    .padding(.bottom, 4)

                                ForEach(section.items) { item in
                                    ClipRowView(
                                        item: item,
                                        isSelected: store.selectedItem?.id == item.id,
                                        onSelect: {
                                            store.selectedItemID = item.id
                                        },
                                        onDoubleClick: {
                                            store.paste(item: item)
                                        }
                                    )
                                    .id(item.id)
                                    .contextMenu {
                                        itemContextMenu(for: item)
                                    }
                                }
                            }
                        }
                        .padding(.horizontal, 8)
                        .padding(.bottom, 10)
                    }
                    .onChange(of: store.selectedItemID) { _, newID in
                        if let id = newID {
                            withAnimation(.easeOut(duration: 0.1)) {
                                proxy.scrollTo(id, anchor: .center)
                            }
                        }
                    }
                }
            }
        }
    }

    // MARK: - Right Preview Pane

    private var rightDetailPane: some View {
        Group {
            if let selected = store.selectedItem {
                PreviewPaneView(item: selected)
                    .id(selected.id)
            } else {
                VStack(spacing: 8) {
                    Image(systemName: "rectangle.and.text.magnifyingglass")
                        .font(.system(size: 30))
                        .foregroundColor(.secondary.opacity(0.5))
                    Text("选择左侧记录以预览详情")
                        .font(.system(size: 13))
                        .foregroundColor(.secondary)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
    }

    // MARK: - Bottom Status Bar (with Target App Icon & Name)

    private var bottomStatusBar: some View {
        HStack(spacing: 10) {
            // Left: App Identity + Status / Permission Hint
            HStack(spacing: 7) {
                ZStack {
                    RoundedRectangle(cornerRadius: 6, style: .continuous)
                        .fill(
                            LinearGradient(
                                colors: [Color(red: 0.99, green: 0.45, blue: 0.42), Color(red: 0.89, green: 0.27, blue: 0.35)],
                                startPoint: .topLeading,
                                endPoint: .bottomTrailing
                            )
                        )
                        .frame(width: 20, height: 20)
                    Image(systemName: "doc.on.clipboard.fill")
                        .font(.system(size: 11, weight: .semibold))
                        .foregroundColor(.white)
                }

                Text("剪贴板记忆")
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundColor(.primary.opacity(0.85))

                if store.isPaused {
                    Text("已暂停监听")
                        .font(.system(size: 10, weight: .medium))
                        .foregroundColor(.orange)
                        .padding(.horizontal, 6)
                        .padding(.vertical, 2)
                        .background(Color.orange.opacity(0.14))
                        .clipShape(Capsule())
                } else if settings.directPasteOnConfirm && !store.isAccessibilityTrusted {
                    Button {
                        AccessibilityHelper.requestPrompt()
                        AccessibilityHelper.openAccessibilitySettings()
                    } label: {
                        HStack(spacing: 4) {
                            Image(systemName: "exclamationmark.triangle.fill")
                                .font(.system(size: 10))
                            Text("点此授权辅助功能以启用自动粘贴")
                                .font(.system(size: 11, weight: .medium))
                        }
                        .foregroundColor(.orange)
                        .padding(.horizontal, 8)
                        .padding(.vertical, 3)
                        .background(Color.orange.opacity(0.14))
                        .clipShape(Capsule())
                    }
                    .buttonStyle(.plain)
                } else {
                    Text("· 共 \(store.cacheStats.totalCount) 条 · \(store.cacheStats.formattedTotalSize)")
                        .font(.system(size: 11))
                        .foregroundColor(.secondary)
                }
            }

            Spacer()

            // Right: Prominent Target App Confirmation + Primary Paste Button
            Button {
                store.pasteSelected()
            } label: {
                HStack(spacing: 6) {
                    if settings.directPasteOnConfirm, let target = store.targetApp {
                        Text("粘贴到")
                            .font(.system(size: 12, weight: .medium))
                            .foregroundColor(.secondary)

                        if let icon = target.icon {
                            Image(nsImage: icon)
                                .resizable()
                                .aspectRatio(contentMode: .fit)
                                .frame(width: 17, height: 17)
                                .clipShape(RoundedRectangle(cornerRadius: 4, style: .continuous))
                        }

                        Text(target.name)
                            .font(.system(size: 12.5, weight: .semibold))
                            .foregroundColor(.primary)
                            .lineLimit(1)
                    } else {
                        Text("复制到剪贴板")
                            .font(.system(size: 12.5, weight: .semibold))
                            .foregroundColor(.primary)
                    }

                    keyCap("↵")
                }
                .padding(.horizontal, 9)
                .padding(.vertical, 4)
                .background(Color.primary.opacity(0.07))
                .clipShape(RoundedRectangle(cornerRadius: 7, style: .continuous))
            }
            .buttonStyle(.plain)
            .disabled(store.selectedItem == nil)
            .help("双击列表项或按回车直接粘贴到当前目标应用")

            Divider()
                .frame(height: 16)
                .opacity(0.5)

            // Actions Menu Button (⌘K)
            Button {
                store.showActionsMenu.toggle()
            } label: {
                HStack(spacing: 5) {
                    Text("操作")
                        .font(.system(size: 12, weight: .medium))
                        .foregroundColor(.secondary)
                    keyCap("⌘")
                    keyCap("K")
                }
                .padding(.horizontal, 6)
                .padding(.vertical, 4)
            }
            .buttonStyle(.plain)
            .popover(isPresented: $store.showActionsMenu, arrowEdge: .top) {
                actionsPopoverView
            }
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 9)
        .background(Color.primary.opacity(0.03))
    }

    private var actionsPopoverView: some View {
        VStack(alignment: .leading, spacing: 2) {
            if let item = store.selectedItem {
                actionRow(title: targetPasteLabel, shortcut: "↵", icon: "doc.on.clipboard") {
                    store.paste(item: item)
                }
                actionRow(title: "以纯文本粘贴", shortcut: "⇧↵", icon: "text.alignleft") {
                    store.paste(item: item, plainTextOnly: true)
                }
                actionRow(title: "仅复制到剪贴板", shortcut: "⌘C", icon: "square.on.square") {
                    store.copyOnly(item: item)
                }

                Divider().padding(.vertical, 4)

                actionRow(
                    title: item.isPinned ? "取消置顶" : "置顶此条（永不自动清理）",
                    shortcut: "⌘⇧P",
                    icon: item.isPinned ? "pin.slash" : "pin"
                ) {
                    store.showActionsMenu = false
                    store.togglePin(item)
                }

                if item.type == .link {
                    actionRow(title: "在浏览器中打开链接", shortcut: "⌘O", icon: "safari") {
                        store.showActionsMenu = false
                        store.openItemExternally(item)
                    }
                } else if item.type == .file {
                    actionRow(title: "在访达中显示文件", shortcut: "⌘O", icon: "folder") {
                        store.showActionsMenu = false
                        store.openItemExternally(item)
                    }
                }

                Divider().padding(.vertical, 4)

                actionRow(title: "删除此条记录", shortcut: "⌃X", icon: "trash", isDestructive: true) {
                    store.showActionsMenu = false
                    store.delete(item)
                }
            }

            actionRow(title: "清空所有未置顶记录", shortcut: "", icon: "trash.slash", isDestructive: true) {
                store.showActionsMenu = false
                store.clearUnpinned()
            }

            Divider().padding(.vertical, 4)

            actionRow(title: "打开偏好设置...", shortcut: "⌘,", icon: "gearshape") {
                store.showActionsMenu = false
                store.onOpenSettings?()
            }
        }
        .padding(8)
        .frame(width: 260)
    }

    private var targetPasteLabel: String {
        if settings.directPasteOnConfirm, let target = store.targetApp {
            return "粘贴到 \(target.name)"
        }
        return "复制到剪贴板"
    }

    private func actionRow(
        title: String,
        shortcut: String,
        icon: String,
        isDestructive: Bool = false,
        action: @escaping () -> Void
    ) -> some View {
        Button(action: action) {
            HStack(spacing: 8) {
                Image(systemName: icon)
                    .font(.system(size: 12))
                    .frame(width: 16)
                    .foregroundColor(isDestructive ? .red : .secondary)
                Text(title)
                    .font(.system(size: 12.5))
                    .foregroundColor(isDestructive ? .red : .primary)
                Spacer()
                if !shortcut.isEmpty {
                    Text(shortcut)
                        .font(.system(size: 11, design: .monospaced))
                        .foregroundColor(.secondary)
                }
            }
            .padding(.horizontal, 8)
            .padding(.vertical, 6)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    @ViewBuilder
    private func itemContextMenu(for item: ClipItem) -> some View {
        Button(targetPasteLabel) {
            store.paste(item: item)
        }
        Button("以纯文本粘贴") {
            store.paste(item: item, plainTextOnly: true)
        }
        Button("仅复制到剪贴板") {
            store.copyOnly(item: item)
        }
        Divider()
        Button(item.isPinned ? "取消置顶" : "置顶") {
            store.togglePin(item)
        }
        if item.type == .link {
            Button("在浏览器中打开") {
                store.openItemExternally(item)
            }
        } else if item.type == .file {
            Button("在访达中显示") {
                store.openItemExternally(item)
            }
        }
        Divider()
        Button("删除此条", role: .destructive) {
            store.delete(item)
        }
    }

    private func keyCap(_ text: String) -> some View {
        Text(text)
            .font(.system(size: 11, weight: .semibold, design: .rounded))
            .foregroundColor(.secondary)
            .padding(.horizontal, 5)
            .padding(.vertical, 2)
            .background(Color.primary.opacity(0.08))
            .clipShape(RoundedRectangle(cornerRadius: 4, style: .continuous))
    }
}

// MARK: - Single Row View

struct ClipRowView: View {
    let item: ClipItem
    let isSelected: Bool
    let onSelect: () -> Void
    let onDoubleClick: () -> Void

    @State private var isHovering = false

    var body: some View {
        HStack(spacing: 10) {
            leadingIcon
                .frame(width: 24, height: 24)

            Text(item.title)
                .font(.system(size: 13, weight: isSelected ? .medium : .regular))
                .foregroundColor(.primary)
                .lineLimit(1)
                .truncationMode(.tail)

            Spacer(minLength: 4)

            if item.isPinned {
                Image(systemName: "pin.fill")
                    .font(.system(size: 10))
                    .foregroundColor(.orange)
            }
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 7)
        .background(
            RoundedRectangle(cornerRadius: 8, style: .continuous)
                .fill(backgroundColor)
        )
        .contentShape(Rectangle())
        .onHover { hovering in
            isHovering = hovering
        }
        .onTapGesture(count: 2) {
            onSelect()
            onDoubleClick()
        }
        .simultaneousGesture(
            TapGesture(count: 1).onEnded {
                onSelect()
            }
        )
    }

    private var backgroundColor: Color {
        if isSelected {
            return Color.primary.opacity(0.12)
        } else if isHovering {
            return Color.primary.opacity(0.05)
        }
        return Color.clear
    }

    @ViewBuilder
    private var leadingIcon: some View {
        switch item.type {
        case .image:
            if let thumb = AppIconCache.shared.thumbnailImage(forFileName: item.thumbnailFileName ?? item.imageFileName) {
                Image(nsImage: thumb)
                    .resizable()
                    .aspectRatio(contentMode: .fill)
                    .frame(width: 22, height: 22)
                    .clipShape(RoundedRectangle(cornerRadius: 5, style: .continuous))
                    .overlay(
                        RoundedRectangle(cornerRadius: 5, style: .continuous)
                            .stroke(Color.primary.opacity(0.12), lineWidth: 0.5)
                    )
            } else {
                Image(systemName: "photo")
                    .font(.system(size: 14))
                    .foregroundColor(.secondary)
            }

        case .file:
            if let first = item.filePaths.first {
                Image(nsImage: AppIconCache.shared.fileIcon(forPath: first))
                    .resizable()
                    .aspectRatio(contentMode: .fit)
                    .frame(width: 22, height: 22)
            } else {
                Image(systemName: "doc")
                    .font(.system(size: 14))
                    .foregroundColor(.secondary)
            }

        case .color:
            let nsColor = item.parsedNSColor ?? .gray
            Circle()
                .fill(Color(nsColor: nsColor))
                .frame(width: 18, height: 18)
                .overlay(Circle().stroke(Color.primary.opacity(0.2), lineWidth: 1))

        case .link:
            Image(systemName: "link")
                .font(.system(size: 13, weight: .medium))
                .foregroundColor(.accentColor)

        case .text:
            Image(systemName: "doc.text")
                .font(.system(size: 14))
                .foregroundColor(.secondary)
        }
    }
}

extension Notification.Name {
    static let clipMemoryPanelDidShow = Notification.Name("clipMemoryPanelDidShow")
}
