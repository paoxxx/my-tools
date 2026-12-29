import AppKit
import Foundation
import SwiftUI

final class ClipboardStore: ObservableObject {
    @Published var allItems: [ClipItem] = []
    @Published var searchText: String = "" {
        didSet { ensureValidSelection() }
    }
    @Published var selectedFilter: ClipFilter = .all {
        didSet { ensureValidSelection() }
    }
    @Published var selectedItemID: Int64?
    @Published var targetApp: TargetAppInfo?
    @Published var isPaused: Bool = false {
        didSet { monitor.isPaused = isPaused }
    }
    @Published var cacheStats: CacheStats = CacheStats()
    @Published var showActionsMenu: Bool = false
    @Published var isAccessibilityTrusted: Bool = AccessibilityHelper.isTrusted

    let monitor = ClipboardMonitor()
    lazy var pasteService = PasteService(monitor: monitor)

    var onHidePanel: (() -> Void)?
    var onOpenSettings: (() -> Void)?

    struct ItemSection: Identifiable {
        let title: String
        let items: [ClipItem]
        var id: String { title }
    }

    var filteredItems: [ClipItem] {
        let query = searchText.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        return allItems.filter { item in
            guard selectedFilter.matches(item) else { return false }
            if query.isEmpty { return true }
            if item.title.lowercased().contains(query) { return true }
            if let text = item.textContent, text.lowercased().contains(query) { return true }
            if let app = item.sourceAppName, app.lowercased().contains(query) { return true }
            if item.filePaths.contains(where: { $0.lowercased().contains(query) }) { return true }
            if item.type.displayName.contains(query) { return true }
            return false
        }
    }

    var groupedSections: [ItemSection] {
        let order = ["已置顶", "今天", "昨天", "最近 7 天", "更早"]
        var dict: [String: [ClipItem]] = [:]
        for item in filteredItems {
            let key = item.dateSectionTitle
            dict[key, default: []].append(item)
        }
        return order.compactMap { key in
            guard let list = dict[key], !list.isEmpty else { return nil }
            return ItemSection(title: key, items: list)
        }
    }

    var selectedItem: ClipItem? {
        if let id = selectedItemID, let found = filteredItems.first(where: { $0.id == id }) {
            return found
        }
        return filteredItems.first
    }

    init() {
        monitor.onNewItem = { [weak self] _ in
            self?.reloadFromDatabase(preserveSelection: false)
        }

        AppSettings.shared.onStoragePolicyChanged = { [weak self] in
            _ = self?.pruneNow()
        }

        reloadFromDatabase(preserveSelection: false)
        _ = pruneNow()
        monitor.start()

        // Periodic cache maintenance every 30 minutes
        Timer.scheduledTimer(withTimeInterval: 1800, repeats: true) { [weak self] _ in
            _ = self?.pruneNow()
        }
    }

    func reloadFromDatabase(preserveSelection: Bool = true) {
        let currentSelected = selectedItemID
        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            let items = ClipboardDatabase.shared.fetchAll(limit: 800)
            let stats = ClipboardDatabase.shared.computeCacheStats()
            DispatchQueue.main.async {
                guard let self = self else { return }
                self.allItems = items
                self.cacheStats = stats
                if preserveSelection, let currentSelected, self.filteredItems.contains(where: { $0.id == currentSelected }) {
                    self.selectedItemID = currentSelected
                } else {
                    self.selectedItemID = self.filteredItems.first?.id
                }
            }
        }
    }

    func refreshStats() {
        DispatchQueue.global(qos: .utility).async { [weak self] in
            let stats = ClipboardDatabase.shared.computeCacheStats()
            DispatchQueue.main.async {
                self?.cacheStats = stats
            }
        }
    }

    func prepareForShow(targetApp: TargetAppInfo?) {
        self.targetApp = targetApp
        self.searchText = ""
        self.selectedFilter = .all
        self.showActionsMenu = false
        self.isAccessibilityTrusted = AccessibilityHelper.isTrusted
        self.reloadFromDatabase(preserveSelection: false)
    }

    func ensureValidSelection() {
        let items = filteredItems
        if let current = selectedItemID, items.contains(where: { $0.id == current }) {
            return
        }
        selectedItemID = items.first?.id
    }

    func moveSelection(delta: Int) {
        let items = filteredItems
        guard !items.isEmpty else {
            selectedItemID = nil
            return
        }
        guard let currentID = selectedItemID,
              let idx = items.firstIndex(where: { $0.id == currentID }) else {
            selectedItemID = items.first?.id
            return
        }
        let nextIndex = max(0, min(items.count - 1, idx + delta))
        selectedItemID = items[nextIndex].id
    }

    func cycleFilter() {
        let all = ClipFilter.allCases
        guard let idx = all.firstIndex(of: selectedFilter) else { return }
        selectedFilter = all[(idx + 1) % all.count]
    }

    func pasteSelected(plainTextOnly: Bool = false) {
        guard let item = selectedItem else { return }
        paste(item: item, plainTextOnly: plainTextOnly)
    }

    func pasteItemAtIndex(_ index: Int) {
        let items = filteredItems
        guard index >= 0 && index < items.count else { return }
        paste(item: items[index], plainTextOnly: false)
    }

    func paste(item: ClipItem, plainTextOnly: Bool = false) {
        showActionsMenu = false
        let direct = AppSettings.shared.directPasteOnConfirm
        pasteService.pasteItem(
            item,
            to: targetApp,
            plainTextOnly: plainTextOnly,
            directPaste: direct
        ) { [weak self] in
            self?.onHidePanel?()
        }
        // Refresh list order asynchronously so next open shows it at top
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.15) { [weak self] in
            self?.reloadFromDatabase(preserveSelection: false)
        }
    }

    func copyOnly(item: ClipItem, plainTextOnly: Bool = false) {
        showActionsMenu = false
        pasteService.copyToPasteboard(item, plainTextOnly: plainTextOnly)
        onHidePanel?()
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.15) { [weak self] in
            self?.reloadFromDatabase(preserveSelection: false)
        }
    }

    func togglePin(_ item: ClipItem) {
        ClipboardDatabase.shared.setPinned(id: item.id, pinned: !item.isPinned)
        reloadFromDatabase(preserveSelection: true)
    }

    func delete(_ item: ClipItem) {
        let items = filteredItems
        var nextSelection: Int64?
        if let idx = items.firstIndex(where: { $0.id == item.id }) {
            if idx + 1 < items.count {
                nextSelection = items[idx + 1].id
            } else if idx - 1 >= 0 {
                nextSelection = items[idx - 1].id
            }
        }
        ClipboardDatabase.shared.deleteItem(id: item.id)
        selectedItemID = nextSelection
        reloadFromDatabase(preserveSelection: true)
    }

    func clearUnpinned() {
        ClipboardDatabase.shared.clearUnpinned()
        AppIconCache.shared.clearThumbnails()
        reloadFromDatabase(preserveSelection: false)
    }

    @discardableResult
    func pruneNow() -> Int {
        let settings = AppSettings.shared
        let removed = ClipboardDatabase.shared.pruneCache(
            retention: settings.retentionPeriod,
            maxMediaBytes: settings.maxMediaCacheMB.maxBytes
        )
        if removed > 0 {
            reloadFromDatabase(preserveSelection: true)
        } else {
            refreshStats()
        }
        return removed
    }

    func openItemExternally(_ item: ClipItem) {
        if item.type == .link, let url = item.parsedURL {
            onHidePanel?()
            NSWorkspace.shared.open(url)
        } else if item.type == .file, !item.existingFileURLs.isEmpty {
            onHidePanel?()
            NSWorkspace.shared.activateFileViewerSelecting(item.existingFileURLs)
        }
    }
}
