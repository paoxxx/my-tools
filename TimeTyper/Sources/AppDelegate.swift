import AppKit
import SwiftUI

@main
@MainActor
final class TimeTyperAppDelegate: NSObject, NSApplicationDelegate, NSWindowDelegate {
    private var mainWindow: NSWindow?
    private let state = AppState.shared

    static func main() {
        let app = NSApplication.shared
        let delegate = TimeTyperAppDelegate()
        app.delegate = delegate
        app.run()
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        // Explicit regular Dock application — never relies on the top menu bar!
        NSApp.setActivationPolicy(.regular)

        setupMainMenu()
        createMainWindow()
        bindHotKeys()

        mainWindow?.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        // Keep running in the Dock when window is closed so Control+S works anytime
        return false
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        if !flag {
            showMainWindow()
        } else {
            mainWindow?.makeKeyAndOrderFront(nil)
        }
        NSApp.activate(ignoringOtherApps: true)
        return true
    }

    func windowShouldClose(_ sender: NSWindow) -> Bool {
        // Hide instead of destroying so clicking the Dock icon brings it back instantly
        sender.orderOut(nil)
        return false
    }

    // MARK: - Dock Right-Click Menu (Full control right from the Dock!)

    func applicationDockMenu(_ sender: NSApplication) -> NSMenu? {
        let menu = NSMenu()

        let previewItem = NSMenuItem(
            title: "当前时间：\(state.currentFormattedTime())",
            action: #selector(dockCopyCurrentTime),
            keyEquivalent: ""
        )
        previewItem.target = self
        menu.addItem(previewItem)

        let copyItem = NSMenuItem(
            title: "立即复制当前时间",
            action: #selector(dockCopyCurrentTime),
            keyEquivalent: ""
        )
        copyItem.target = self
        menu.addItem(copyItem)

        menu.addItem(.separator())

        let header = NSMenuItem(title: "切换时间格式", action: nil, keyEquivalent: "")
        header.isEnabled = false
        menu.addItem(header)

        for (index, preset) in state.presets.enumerated() {
            let item = NSMenuItem(
                title: "\(preset.render())  —  \(preset.name)",
                action: #selector(dockSelectPreset(_:)),
                keyEquivalent: ""
            )
            item.target = self
            item.tag = index
            item.state = (preset.id == state.selectedPresetId) ? .on : .off
            menu.addItem(item)
        }

        menu.addItem(.separator())

        let toggleTitle = state.isHotKeyEnabled
            ? "暂停全局快捷键（\(state.insertHotKey.displayString)）"
            : "恢复全局快捷键（\(state.insertHotKey.displayString)）"
        let toggleItem = NSMenuItem(title: toggleTitle, action: #selector(dockToggleHotKey), keyEquivalent: "")
        toggleItem.target = self
        menu.addItem(toggleItem)

        let openItem = NSMenuItem(title: "打开主窗口", action: #selector(showMainWindow), keyEquivalent: "")
        openItem.target = self
        menu.addItem(openItem)

        return menu
    }

    @objc private func dockCopyCurrentTime() {
        let text = state.currentFormattedTime()
        TextInjector.copyToClipboard(text)
        if state.showHUD {
            HUDController.shared.show(icon: "doc.on.doc.fill", title: text, subtitle: "已复制到剪贴板")
        }
    }

    @objc private func dockSelectPreset(_ sender: NSMenuItem) {
        let idx = sender.tag
        guard idx >= 0 && idx < state.presets.count else { return }
        let preset = state.presets[idx]
        state.selectPreset(preset)
        if state.showHUD {
            HUDController.shared.show(
                icon: "arrow.triangle.2.circlepath",
                title: preset.render(),
                subtitle: "已切换格式：\(preset.name)",
                accent: .purple
            )
        }
    }

    @objc private func dockToggleHotKey() {
        state.isHotKeyEnabled.toggle()
        if state.showHUD {
            HUDController.shared.show(
                icon: state.isHotKeyEnabled ? "bolt.fill" : "pause.circle.fill",
                title: state.isHotKeyEnabled ? "快捷键已开启" : "快捷键已暂停",
                subtitle: state.insertHotKey.readableString,
                accent: state.isHotKeyEnabled ? .green : .secondary
            )
        }
    }

    @objc private func showMainWindow() {
        if mainWindow == nil {
            createMainWindow()
        }
        mainWindow?.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    // MARK: - Window & Standard Menu Setup

    private func createMainWindow() {
        let contentView = ContentView(state: state)
        let hostingController = NSHostingController(rootView: contentView)

        let window = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 560, height: 720),
            styleMask: [.titled, .closable, .miniaturizable, .resizable],
            backing: .buffered,
            defer: false
        )
        window.title = "快时 TimeTyper"
        window.contentViewController = hostingController
        window.delegate = self
        window.center()
        window.isReleasedWhenClosed = false
        window.setFrameAutosaveName("TimeTyperMainWindow")

        self.mainWindow = window
    }

    private func setupMainMenu() {
        let mainMenu = NSMenu()

        // App menu
        let appMenuItem = NSMenuItem()
        let appMenu = NSMenu(title: "快时")
        appMenu.addItem(withTitle: "打开主窗口", action: #selector(showMainWindow), keyEquivalent: "0")
        appMenu.addItem(.separator())
        appMenu.addItem(withTitle: "隐藏快时", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        appMenu.addItem(.separator())
        appMenu.addItem(withTitle: "退出快时", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        appMenuItem.submenu = appMenu
        mainMenu.addItem(appMenuItem)

        // Edit menu (enables Cmd+C/V/X/A/Z in text fields!)
        let editMenuItem = NSMenuItem()
        let editMenu = NSMenu(title: "编辑")
        editMenu.addItem(withTitle: "撤销", action: Selector(("undo:")), keyEquivalent: "z")
        editMenu.addItem(withTitle: "重做", action: Selector(("redo:")), keyEquivalent: "Z")
        editMenu.addItem(.separator())
        editMenu.addItem(withTitle: "剪切", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        editMenu.addItem(withTitle: "拷贝", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        editMenu.addItem(withTitle: "粘贴", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        editMenu.addItem(withTitle: "全选", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        editMenuItem.submenu = editMenu
        mainMenu.addItem(editMenuItem)

        // Window menu
        let windowMenuItem = NSMenuItem()
        let windowMenu = NSMenu(title: "窗口")
        windowMenu.addItem(withTitle: "关闭窗口", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        windowMenu.addItem(withTitle: "最小化", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
        windowMenuItem.submenu = windowMenu
        mainMenu.addItem(windowMenuItem)

        NSApp.mainMenu = mainMenu
    }

    // MARK: - HotKey Binding

    private func bindHotKeys() {
        HotKeyManager.shared.onInsertTriggered = { [weak self] in
            Task { @MainActor in
                self?.handleInsertHotKey()
            }
        }

        HotKeyManager.shared.onCycleTriggered = { [weak self] in
            Task { @MainActor in
                self?.handleCycleHotKey()
            }
        }

        state.onHotKeyConfigChanged = { [weak self] in
            Task { @MainActor in
                self?.syncHotKeyRegistration()
            }
        }

        syncHotKeyRegistration()
    }

    private func syncHotKeyRegistration() {
        let error = HotKeyManager.shared.updateRegistrations(
            enabled: state.isHotKeyEnabled,
            insertCombo: state.insertHotKey,
            enableCycle: state.enableCycleHotKey,
            cycleCombo: state.cycleHotKey
        )
        state.hotKeyRegistrationError = error
    }

    private func handleInsertHotKey() {
        let preset = state.activePreset
        let text = preset.render(date: Date())
        let mode = state.injectionMode
        let triggerKey = state.insertHotKey.keyCode

        TextInjector.inject(text, mode: mode, triggerKeyCode: triggerKey) { [weak self] succeeded, note in
            guard let self else { return }
            self.state.recordInjection(
                text: text,
                presetName: preset.name,
                succeeded: succeeded,
                note: note
            )
            if !succeeded && self.state.showHUD {
                HUDController.shared.show(
                    icon: "hand.raised.fill",
                    title: "未授权自动输入（已暂存剪贴板）",
                    subtitle: "请在系统设置 > 辅助功能中勾选「快时 / TimeTyper」",
                    accent: .orange
                )
            }
        }
    }

    private func handleCycleHotKey() {
        let next = state.cycleToNextPreset()
        if state.showHUD {
            HUDController.shared.show(
                icon: "arrow.triangle.2.circlepath",
                title: next.render(),
                subtitle: "已切换至：\(next.name)",
                accent: .purple
            )
        }
    }
}
