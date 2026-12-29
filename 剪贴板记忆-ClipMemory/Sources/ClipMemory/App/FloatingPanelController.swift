import AppKit
import Carbon
import SwiftUI

final class ClipFloatingPanel: NSPanel {
    override var canBecomeKey: Bool { true }
    override var canBecomeMain: Bool { true }
}

final class FloatingPanelController: NSObject, NSWindowDelegate {
    private let panel: ClipFloatingPanel
    private let store: ClipboardStore
    private var keyMonitor: Any?
    private var isVisible = false

    init(store: ClipboardStore) {
        self.store = store
        self.panel = ClipFloatingPanel(
            contentRect: NSRect(x: 0, y: 0, width: 860, height: 560),
            styleMask: [.borderless, .fullSizeContentView],
            backing: .buffered,
            defer: false
        )
        super.init()

        panel.delegate = self
        panel.level = .floating
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.hasShadow = true
        panel.isMovableByWindowBackground = true
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .transient]
        panel.hidesOnDeactivate = false

        let rootView = ClipboardPanelView(store: store)
        let hostingView = NSHostingView(rootView: rootView)
        hostingView.frame = panel.contentView?.bounds ?? NSRect(x: 0, y: 0, width: 860, height: 560)
        hostingView.autoresizingMask = [.width, .height]
        panel.contentView = hostingView

        store.onHidePanel = { [weak self] in
            self?.hide(restorePreviousApp: false)
        }
    }

    func toggle() {
        if isVisible && panel.isVisible {
            hide(restorePreviousApp: true)
        } else {
            show()
        }
    }

    func show() {
        // Capture active target application BEFORE activating ClipMemory
        let targetApp = captureFrontmostApp()
        store.prepareForShow(targetApp: targetApp)

        positionOnActiveScreen()
        isVisible = true
        NSApp.activate(ignoringOtherApps: true)
        panel.makeKeyAndOrderFront(nil)
        installKeyMonitor()
        NotificationCenter.default.post(name: .clipMemoryPanelDidShow, object: nil)
    }

    func hide(restorePreviousApp: Bool) {
        removeKeyMonitor()
        isVisible = false
        store.showActionsMenu = false
        panel.orderOut(nil)

        if restorePreviousApp, let target = store.targetApp {
            NSRunningApplication(processIdentifier: target.processIdentifier)?.activate(options: [])
        }
    }

    private func captureFrontmostApp() -> TargetAppInfo? {
        guard let front = NSWorkspace.shared.frontmostApplication else { return nil }
        if front.bundleIdentifier == Bundle.main.bundleIdentifier {
            return store.targetApp
        }
        return TargetAppInfo(
            name: front.localizedName ?? "当前应用",
            bundleIdentifier: front.bundleIdentifier,
            processIdentifier: front.processIdentifier,
            icon: front.icon
        )
    }

    private func positionOnActiveScreen() {
        let mouseLocation = NSEvent.mouseLocation
        let screen = NSScreen.screens.first(where: { NSMouseInRect(mouseLocation, $0.frame, false) }) ?? NSScreen.main
        guard let visibleFrame = screen?.visibleFrame else {
            panel.center()
            return
        }
        let panelSize = panel.frame.size
        let x = visibleFrame.midX - panelSize.width / 2
        let y = visibleFrame.midY - panelSize.height / 2 + visibleFrame.height * 0.06
        panel.setFrameOrigin(NSPoint(x: round(x), y: round(y)))
    }

    // MARK: - Window Delegate

    func windowDidResignKey(_ notification: Notification) {
        if isVisible {
            hide(restorePreviousApp: false)
        }
    }

    // MARK: - Keyboard Navigation Monitor

    private func installKeyMonitor() {
        removeKeyMonitor()
        keyMonitor = NSEvent.addLocalMonitorForEvents(matching: [.keyDown]) { [weak self] event in
            guard let self = self, self.isVisible, event.window === self.panel else {
                return event
            }
            return self.handleKeyDown(event)
        }
    }

    private func removeKeyMonitor() {
        if let monitor = keyMonitor {
            NSEvent.removeMonitor(monitor)
            keyMonitor = nil
        }
    }

    private func handleKeyDown(_ event: NSEvent) -> NSEvent? {
        // Respect Chinese / Japanese IME composition before intercepting Return/Arrow/Esc
        if let fieldEditor = panel.firstResponder as? NSTextView, fieldEditor.hasMarkedText() {
            return event
        }

        let flags = event.modifierFlags.intersection([.command, .shift, .option, .control])
        let keyCode = Int(event.keyCode)

        // Down arrow
        if keyCode == kVK_DownArrow && flags.isEmpty {
            store.moveSelection(delta: 1)
            return nil
        }

        // Up arrow
        if keyCode == kVK_UpArrow && flags.isEmpty {
            store.moveSelection(delta: -1)
            return nil
        }

        // Return / Enter -> Paste directly
        if (keyCode == kVK_Return || keyCode == kVK_ANSI_KeypadEnter) && (flags.isEmpty || flags == .shift) {
            store.pasteSelected(plainTextOnly: flags == .shift)
            return nil
        }

        // Escape -> clear search first, then close
        if keyCode == kVK_Escape {
            if store.showActionsMenu {
                store.showActionsMenu = false
                return nil
            }
            if !store.searchText.isEmpty {
                store.searchText = ""
                return nil
            }
            hide(restorePreviousApp: true)
            return nil
        }

        // ⌘K -> toggle actions menu
        if keyCode == kVK_ANSI_K && flags == .command {
            store.showActionsMenu.toggle()
            return nil
        }

        // ⌘P -> cycle type filter
        if keyCode == kVK_ANSI_P && flags == .command {
            store.cycleFilter()
            return nil
        }

        // ⌘⇧P -> pin/unpin selected item
        if keyCode == kVK_ANSI_P && flags == [.command, .shift] {
            if let item = store.selectedItem {
                store.togglePin(item)
            }
            return nil
        }

        // ⌃X -> delete selected item
        if keyCode == kVK_ANSI_X && flags == .control {
            if let item = store.selectedItem {
                store.delete(item)
            }
            return nil
        }

        // ⌘O -> open link / reveal file
        if keyCode == kVK_ANSI_O && flags == .command {
            if let item = store.selectedItem {
                store.openItemExternally(item)
            }
            return nil
        }

        // ⌘C -> copy selected item without auto-pasting (only when search field has no text selection)
        if keyCode == kVK_ANSI_C && flags == .command {
            let hasTextSelection = (panel.firstResponder as? NSTextView)?.selectedRange().length ?? 0 > 0
            if !hasTextSelection, let item = store.selectedItem {
                store.copyOnly(item: item)
                return nil
            }
        }

        // ⌘, -> open Settings
        if keyCode == kVK_ANSI_Comma && flags == .command {
            hide(restorePreviousApp: false)
            store.onOpenSettings?()
            return nil
        }

        // ⌘1 .. ⌘9 -> instant paste top 9 items
        if flags == .command {
            let numberKeys = [
                kVK_ANSI_1, kVK_ANSI_2, kVK_ANSI_3, kVK_ANSI_4, kVK_ANSI_5,
                kVK_ANSI_6, kVK_ANSI_7, kVK_ANSI_8, kVK_ANSI_9
            ]
            if let idx = numberKeys.firstIndex(of: keyCode) {
                store.pasteItemAtIndex(idx)
                return nil
            }
        }

        return event
    }
}
