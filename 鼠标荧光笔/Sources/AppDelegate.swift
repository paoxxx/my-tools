import AppKit
import Combine
import SwiftUI

@MainActor
final class AppDelegate: NSObject, NSApplicationDelegate {
    private let settings = HighlighterSettings.shared
    private var overlayController: OverlayController?
    private var hotKeyManager: GlobalHotKeyManager?
    private var controlWindow: NSWindow?
    private var cancellables: Set<AnyCancellable> = []

    func applicationDidFinishLaunching(_ notification: Notification) {
        // Pure background accessory application (zero Dock icon & zero top menu bar icon)
        NSApp.setActivationPolicy(.accessory)
        setupMainMenu()

        overlayController = OverlayController(settings: settings)
        hotKeyManager = GlobalHotKeyManager { [weak self] action in
            guard let self else { return }
            switch action {
            case .toggle:
                self.settings.toggle()
            case .taller:
                self.settings.adjustHeight(by: 4)
            case .shorter:
                self.settings.adjustHeight(by: -4)
            case .wider:
                self.settings.adjustWidth(by: 20)
            case .narrower:
                self.settings.adjustWidth(by: -20)
            }
        }

        // Subscribe to didSet-backed didChange so Dock icon always reflects current state & color
        settings.didChange
            .sink { [weak self] in
                guard let self else { return }
                self.updateDockIcon(
                    isEnabled: self.settings.isEnabled,
                    color: self.settings.solidHighlightNSColor
                )
            }
            .store(in: &cancellables)

        updateDockIcon(isEnabled: settings.isEnabled, color: settings.solidHighlightNSColor)
        // 后台静默启动（不自动弹出设置面板；再次通过聚焦搜索或双击应用即可打开设置面板）
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        false
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        showControlWindow()
        return true
    }

    func applicationWillTerminate(_ notification: Notification) {
        hotKeyManager?.unregisterAll()
        overlayController?.shutdown()
    }

    func applicationDockMenu(_ sender: NSApplication) -> NSMenu? {
        let menu = NSMenu()

        let toggleItem = NSMenuItem(
            title: settings.isEnabled ? "关闭荧光笔（⌥⇧H）" : "开启荧光笔（⌥⇧H）",
            action: #selector(toggleHighlighter),
            keyEquivalent: ""
        )
        toggleItem.target = self
        toggleItem.state = settings.isEnabled ? .on : .off
        menu.addItem(toggleItem)

        menu.addItem(.separator())

        for (index, preset) in HighlightSizePreset.all.enumerated() {
            let item = NSMenuItem(
                title: "\(preset.title)（\(Int(preset.width))×\(Int(preset.height))）",
                action: #selector(selectPreset(_:)),
                keyEquivalent: ""
            )
            item.target = self
            item.tag = index
            if abs(settings.width - preset.width) < 1 && abs(settings.height - preset.height) < 1 {
                item.state = .on
            }
            menu.addItem(item)
        }

        menu.addItem(.separator())

        let showPanelItem = NSMenuItem(
            title: "打开设置面板",
            action: #selector(showControlWindow),
            keyEquivalent: ""
        )
        showPanelItem.target = self
        menu.addItem(showPanelItem)

        return menu
    }

    @objc private func toggleHighlighter() {
        settings.toggle()
    }

    @objc private func selectPreset(_ sender: NSMenuItem) {
        guard HighlightSizePreset.all.indices.contains(sender.tag) else { return }
        settings.applyPreset(HighlightSizePreset.all[sender.tag])
        if !settings.isEnabled {
            settings.isEnabled = true
        }
    }

    @objc func showControlWindow() {
        if controlWindow == nil {
            let hostingController = NSHostingController(rootView: ControlPanelView(settings: settings))
            let window = NSWindow(contentViewController: hostingController)
            window.title = "鼠标荧光笔"
            window.styleMask = [.titled, .closable, .miniaturizable]
            window.isReleasedWhenClosed = false
            window.center()
            window.setFrameAutosaveName("MouseHighlighterControlPanelV2")
            controlWindow = window
        }

        controlWindow?.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    private func updateDockIcon(isEnabled: Bool, color: NSColor) {
        NSApp.applicationIconImage = DockIconRenderer.render(isEnabled: isEnabled, highlightColor: color)
    }

    private func setupMainMenu() {
        let mainMenu = NSMenu()

        let appMenuItem = NSMenuItem()
        let appMenu = NSMenu()

        let toggleItem = NSMenuItem(title: "开启 / 关闭荧光笔", action: #selector(toggleHighlighter), keyEquivalent: "t")
        toggleItem.target = self
        appMenu.addItem(toggleItem)

        appMenu.addItem(.separator())
        appMenu.addItem(NSMenuItem(title: "隐藏鼠标荧光笔", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h"))
        appMenu.addItem(NSMenuItem(title: "退出鼠标荧光笔", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q"))

        appMenuItem.submenu = appMenu
        mainMenu.addItem(appMenuItem)

        let windowMenuItem = NSMenuItem()
        let windowMenu = NSMenu(title: "窗口")
        windowMenu.addItem(NSMenuItem(title: "关闭窗口", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w"))
        windowMenu.addItem(NSMenuItem(title: "最小化", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m"))
        let showItem = NSMenuItem(title: "显示设置面板", action: #selector(showControlWindow), keyEquivalent: "1")
        showItem.target = self
        windowMenu.addItem(showItem)

        windowMenuItem.submenu = windowMenu
        mainMenu.addItem(windowMenuItem)

        NSApp.mainMenu = mainMenu
    }
}
