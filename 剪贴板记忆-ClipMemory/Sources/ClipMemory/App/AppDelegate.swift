import AppKit
import SwiftUI

final class AppDelegate: NSObject, NSApplicationDelegate, NSMenuDelegate {
    private var statusItem: NSStatusItem!
    private var store: ClipboardStore!
    private var panelController: FloatingPanelController!
    private var settingsWindow: NSWindow?

    private var openMenuItem: NSMenuItem?
    private var pauseMenuItem: NSMenuItem?

    func applicationDidFinishLaunching(_ notification: Notification) {
        NSApp.setActivationPolicy(.accessory)

        store = ClipboardStore()
        panelController = FloatingPanelController(store: store)

        store.onOpenSettings = { [weak self] in
            self?.openSettingsWindow()
        }

        setupMenuBar()
        setupGlobalHotKey()

        // Show panel once on very first launch; stay quiet in menu bar on future login launches
        let shownKey = "clipmemory.hasShownFirstLaunchPanel"
        if !UserDefaults.standard.bool(forKey: shownKey) {
            UserDefaults.standard.set(true, forKey: shownKey)
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) { [weak self] in
                self?.panelController.show()
            }
        }
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        panelController.show()
        return true
    }

    func applicationWillTerminate(_ notification: Notification) {
        GlobalHotKeyManager.shared.unregister()
        store.monitor.stop()
    }

    // MARK: - Menu Bar

    private func setupMenuBar() {
        statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        if let button = statusItem.button {
            let config = NSImage.SymbolConfiguration(pointSize: 14, weight: .medium)
            let img = NSImage(systemSymbolName: "doc.on.clipboard", accessibilityDescription: "剪贴板记忆")?
                .withSymbolConfiguration(config)
            img?.isTemplate = true
            button.image = img
            button.toolTip = "剪贴板记忆（\(AppSettings.shared.hotKey.displayString)）"
        }

        let menu = NSMenu()
        menu.delegate = self

        let openItem = NSMenuItem(
            title: "打开剪贴板记忆（\(AppSettings.shared.hotKey.displayString)）",
            action: #selector(handleOpenPanel),
            keyEquivalent: ""
        )
        openItem.target = self
        menu.addItem(openItem)
        self.openMenuItem = openItem

        let pauseItem = NSMenuItem(
            title: "暂停监听剪贴板",
            action: #selector(handleTogglePause),
            keyEquivalent: ""
        )
        pauseItem.target = self
        menu.addItem(pauseItem)
        self.pauseMenuItem = pauseItem

        menu.addItem(.separator())

        let settingsItem = NSMenuItem(
            title: "偏好设置...",
            action: #selector(handleOpenSettings),
            keyEquivalent: ","
        )
        settingsItem.target = self
        menu.addItem(settingsItem)

        let clearItem = NSMenuItem(
            title: "清空未置顶记录",
            action: #selector(handleClearUnpinned),
            keyEquivalent: ""
        )
        clearItem.target = self
        menu.addItem(clearItem)

        menu.addItem(.separator())

        let quitItem = NSMenuItem(
            title: "退出剪贴板记忆",
            action: #selector(handleQuit),
            keyEquivalent: "q"
        )
        quitItem.target = self
        menu.addItem(quitItem)

        statusItem.menu = menu
    }

    func menuWillOpen(_ menu: NSMenu) {
        openMenuItem?.title = "打开剪贴板记忆（\(AppSettings.shared.hotKey.displayString)）"
        pauseMenuItem?.title = store.isPaused ? "恢复监听剪贴板" : "暂停监听剪贴板"
        statusItem.button?.toolTip = "剪贴板记忆（\(AppSettings.shared.hotKey.displayString)）"
    }

    // MARK: - Global HotKey

    private func setupGlobalHotKey() {
        let hotKeyManager = GlobalHotKeyManager.shared
        hotKeyManager.onTrigger = { [weak self] in
            self?.panelController.toggle()
        }
        hotKeyManager.register(AppSettings.shared.hotKey)

        AppSettings.shared.onHotKeyChanged = { [weak self] newCombo in
            hotKeyManager.register(newCombo)
            self?.statusItem.button?.toolTip = "剪贴板记忆（\(newCombo.displayString)）"
        }
    }

    // MARK: - Actions

    @objc private func handleOpenPanel() {
        panelController.toggle()
    }

    @objc private func handleTogglePause() {
        store.isPaused.toggle()
    }

    @objc private func handleOpenSettings() {
        openSettingsWindow()
    }

    @objc private func handleClearUnpinned() {
        let alert = NSAlert()
        alert.messageText = "确认清空未置顶记录？"
        alert.informativeText = "已置顶的常用条目将被保留，其余历史记录与对应图片缓存会被永久删除。"
        alert.alertStyle = .warning
        alert.addButton(withTitle: "确认清空")
        alert.addButton(withTitle: "取消")
        NSApp.activate(ignoringOtherApps: true)
        if alert.runModal() == .alertFirstButtonReturn {
            store.clearUnpinned()
        }
    }

    @objc private func handleQuit() {
        NSApp.terminate(nil)
    }

    func openSettingsWindow() {
        panelController.hide(restorePreviousApp: false)

        if let win = settingsWindow {
            NSApp.activate(ignoringOtherApps: true)
            win.makeKeyAndOrderFront(nil)
            return
        }

        let settingsView = SettingsView(store: store)
        let hostingController = NSHostingController(rootView: settingsView)
        let window = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 540, height: 420),
            styleMask: [.titled, .closable, .miniaturizable],
            backing: .buffered,
            defer: false
        )
        window.title = "剪贴板记忆 · 偏好设置"
        window.contentViewController = hostingController
        window.isReleasedWhenClosed = false
        window.center()

        settingsWindow = window
        NSApp.activate(ignoringOtherApps: true)
        window.makeKeyAndOrderFront(nil)
    }
}
