import AppKit
import SwiftUI

@main
@MainActor
public final class SnapCraftApp: NSObject, NSApplicationDelegate {
    private var statusItem: NSStatusItem?
    private var vaultWindow: NSWindow?
    private var settingsWindow: NSWindow?

    private let captureOverlay = CaptureOverlayController()
    private let translatedOverlay = TranslatedOverlayController()
    private let ocrWindowController = OCRResultWindowController()

    public static func main() {
        let app = NSApplication.shared
        let delegate = SnapCraftApp()
        app.delegate = delegate
        app.setActivationPolicy(.accessory) // 隐藏程序坞（Dock）图标，常驻顶部菜单栏与后台监听快捷键
        app.run()
    }

    public func applicationDidFinishLaunching(_ notification: Notification) {
        setupMainMenu()
        setupStatusBarItem()
        AppleTranslationBridge.shared.ensureHostMounted()

        // 注册全局截图快捷键（默认 Control + A）并监听设置变更
        let settings = AppSettings.shared
        GlobalHotKeyManager.shared.register(config: settings.captureHotKey) { [weak self] in
            self?.handleGlobalHotKeyTriggered()
        }
        settings.onHotKeyChanged = { [weak self] newConfig in
            GlobalHotKeyManager.shared.update(config: newConfig)
            self?.statusItem?.menu?.items.first?.title = "开始截图 (\(newConfig.displayString))"
        }

        // 后台静默启动（不自动弹出主窗口；点击顶部菜单栏图标或再次打开应用时唤出 7 天截图仓库）

        // 首次启动柔和检查录屏权限
        if !ScreenCaptureService.shared.hasScreenCapturePermission() {
            _ = ScreenCaptureService.shared.requestPermissionIfNeeded()
        }
    }

    public func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        // 关闭仓库窗口后应用保持在后台监听全局快捷键 Control+A
        return false
    }

    public func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        // 点击程序坞（Dock）图标时重新打开/聚焦图片仓库窗口
        showVaultWindow()
        return true
    }

    public func applicationWillTerminate(_ notification: Notification) {
        GlobalHotKeyManager.shared.unregisterAll()
    }

    // MARK: - 菜单栏与程序菜单

    private func setupMainMenu() {
        let mainMenu = NSMenu()

        let appMenuItem = NSMenuItem()
        mainMenu.addItem(appMenuItem)
        let appMenu = NSMenu()
        appMenu.addItem(withTitle: "打开 7 天截图仓库", action: #selector(menuOpenVault), keyEquivalent: "1")
        appMenu.addItem(withTitle: "新建截图", action: #selector(menuStartCapture), keyEquivalent: "n")
        appMenu.addItem(.separator())
        appMenu.addItem(withTitle: "偏好设置…", action: #selector(menuOpenSettings), keyEquivalent: ",")
        appMenu.addItem(.separator())
        appMenu.addItem(withTitle: "退出 SnapCraft", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        appMenuItem.submenu = appMenu

        let editMenuItem = NSMenuItem()
        mainMenu.addItem(editMenuItem)
        let editMenu = NSMenu(title: "编辑")
        editMenu.addItem(withTitle: "撤销", action: Selector(("undo:")), keyEquivalent: "z")
        editMenu.addItem(withTitle: "复制", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        editMenu.addItem(withTitle: "粘贴", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        editMenu.addItem(withTitle: "全选", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        editMenuItem.submenu = editMenu

        NSApp.mainMenu = mainMenu
    }

    private func setupStatusBarItem() {
        let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        if let button = item.button {
            button.image = NSImage(systemSymbolName: "camera.viewfinder", accessibilityDescription: "SnapCraft 截图")
            button.image?.isTemplate = true
        }

        let menu = NSMenu()
        menu.addItem(withTitle: "开始截图 (\(AppSettings.shared.captureHotKey.displayString))", action: #selector(menuStartCapture), keyEquivalent: "")
        menu.addItem(withTitle: "打开 7 天截图仓库", action: #selector(menuOpenVault), keyEquivalent: "")
        menu.addItem(.separator())
        menu.addItem(withTitle: "关闭所有翻译贴图", action: #selector(menuCloseAllOverlays), keyEquivalent: "")
        menu.addItem(withTitle: "偏好设置…", action: #selector(menuOpenSettings), keyEquivalent: "")
        menu.addItem(.separator())
        menu.addItem(withTitle: "退出 SnapCraft", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "")

        item.menu = menu
        self.statusItem = item
    }

    // MARK: - 窗口管理

    public func showVaultWindow() {
        if let existing = vaultWindow {
            existing.makeKeyAndOrderFront(nil)
            NSApp.activate(ignoringOtherApps: true)
            return
        }

        let rootView = VaultMainView(
            vault: VaultStore.shared,
            settings: AppSettings.shared,
            onStartCapture: { [weak self] in self?.startInteractiveCapture() },
            onOpenSettings: { [weak self] in self?.showSettingsWindow() },
            onTranslateVaultItem: { [weak self] item in self?.translateVaultItem(item) },
            onOCRVaultItem: { [weak self] item in self?.ocrVaultItem(item) }
        )

        let window = NSWindow(
            contentRect: CGRect(x: 0, y: 0, width: 920, height: 640),
            styleMask: [.titled, .closable, .miniaturizable, .resizable],
            backing: .buffered,
            defer: false
        )
        window.title = "SnapCraft · 7天截图仓库"
        window.center()
        window.isReleasedWhenClosed = false
        window.contentView = NSHostingView(rootView: rootView)
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
        self.vaultWindow = window
    }

    public func showSettingsWindow() {
        if let existing = settingsWindow {
            existing.makeKeyAndOrderFront(nil)
            NSApp.activate(ignoringOtherApps: true)
            return
        }

        let window = NSWindow(
            contentRect: CGRect(x: 0, y: 0, width: 560, height: 470),
            styleMask: [.titled, .closable],
            backing: .buffered,
            defer: false
        )
        window.title = "SnapCraft 偏好设置"
        window.center()
        window.isReleasedWhenClosed = false
        window.contentView = NSHostingView(rootView: SettingsView(settings: AppSettings.shared))
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
        self.settingsWindow = window
    }

    // MARK: - 核心业务流

    private func handleGlobalHotKeyTriggered() {
        startInteractiveCapture()
    }

    public func startInteractiveCapture() {
        if captureOverlay.isPresenting {
            captureOverlay.dismiss()
            return
        }

        Task { @MainActor in
            do {
                let snapshot = try await ScreenCaptureService.shared.captureScreen()
                self.captureOverlay.present(snapshot: snapshot) { [weak self] action in
                    self?.handleCaptureAction(action)
                }
            } catch {
                self.showPermissionOrCaptureAlert(error: error)
            }
        }
    }

    private func handleCaptureAction(_ action: CaptureOverlayAction) {
        switch action {
        case .cancel:
            break

        case .copyAndSaveFinish(let image, let isFixedRegionShot, let isTranslated):
            copyCGImageToPasteboard(image)
            let source: VaultSourceType = isTranslated ? .translated : (isFixedRegionShot ? .continuous : .screenshot)
            VaultStore.shared.saveImage(image, sourceType: source)
            VaultStore.shared.showBanner(
                isTranslated
                    ? "中文翻译截图已复制并存入 7 天仓库"
                    : (isFixedRegionShot ? "固定区域截图已复制并存入 7 天仓库" : "截图已复制并自动存入 7 天仓库")
            )

        case .ocr(let image, _):
            ocrWindowController.presentOCR(for: image)
        }
    }

    private func translateVaultItem(_ item: VaultItem) {
        guard let nsImage = VaultStore.shared.fullImage(for: item),
              let cgImage = nsImage.cgImage(forProposedRect: nil, context: nil, hints: nil) else { return }

        let screen = ScreenCaptureService.shared.activeScreenForMouse()
        let scale = screen.backingScaleFactor
        let maxW = screen.visibleFrame.width * 0.78
        let maxH = screen.visibleFrame.height * 0.78
        var w = CGFloat(cgImage.width) / scale
        var h = CGFloat(cgImage.height) / scale
        let fit = min(1.0, min(maxW / max(1, w), maxH / max(1, h)))
        w *= fit; h *= fit

        let rect = CGRect(
            x: screen.visibleFrame.midX - w / 2,
            y: screen.visibleFrame.midY - h / 2,
            width: w,
            height: h
        ).integral

        translatedOverlay.presentTranslation(originalImage: cgImage, globalRect: rect)
    }

    private func ocrVaultItem(_ item: VaultItem) {
        guard let nsImage = VaultStore.shared.fullImage(for: item),
              let cgImage = nsImage.cgImage(forProposedRect: nil, context: nil, hints: nil) else { return }
        ocrWindowController.presentOCR(for: cgImage)
    }

    private func copyCGImageToPasteboard(_ cgImage: CGImage) {
        guard let pngData = VaultStore.encodePNG(cgImage) else { return }
        let pb = NSPasteboard.general
        pb.clearContents()
        let item = NSPasteboardItem()
        item.setData(pngData, forType: .png)
        if let nsImg = NSImage(data: pngData), let tiff = nsImg.tiffRepresentation {
            item.setData(tiff, forType: .tiff)
        }
        pb.writeObjects([item])
    }

    private func showPermissionOrCaptureAlert(error: Error) {
        let alert = NSAlert()
        alert.messageText = "无法开始截图"
        alert.informativeText = error.localizedDescription
        alert.alertStyle = .warning
        alert.addButton(withTitle: "打开系统隐私设置")
        alert.addButton(withTitle: "取消")
        if alert.runModal() == .alertFirstButtonReturn {
            if let url = URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture") {
                NSWorkspace.shared.open(url)
            }
        }
    }

    @objc private func menuStartCapture() { startInteractiveCapture() }
    @objc private func menuOpenVault() { showVaultWindow() }
    @objc private func menuOpenSettings() { showSettingsWindow() }
    @objc private func menuCloseAllOverlays() { translatedOverlay.closeAll() }
}
