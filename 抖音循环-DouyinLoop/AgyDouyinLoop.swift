import Cocoa
import ApplicationServices
import IOKit.pwr_mgt
import Darwin

// MARK: - Constants

private let kAntigravityBundleID = "com.google.antigravity"
private let kDouyinBundleID = "com.bytedance.douyin.desktop"
private let kAntigravityAppURL = URL(fileURLWithPath: "/Applications/Antigravity.app")
private let kDouyinAppURL = URL(fileURLWithPath: "/Applications/抖音.app")
private let kSocketPath = "/tmp/agy_douyin_loop.sock"
private let kLogPath = "/tmp/agy_douyin_loop.log"

private func appendLog(_ message: String) {
    let formatter = ISO8601DateFormatter()
    let line = "[\(formatter.string(from: Date()))] \(message)\n"
    if let data = line.data(using: .utf8) {
        if FileManager.default.fileExists(atPath: kLogPath) {
            if let fh = try? FileHandle(forWritingTo: URL(fileURLWithPath: kLogPath)) {
                fh.seekToEndOfFile()
                fh.write(data)
                try? fh.close()
            }
        } else {
            try? data.write(to: URL(fileURLWithPath: kLogPath))
        }
    }
}

// Virtual key codes (US ANSI layout)
private let kKeyCodeD: Int64 = 2
private let kKeyCodeSpace: CGKeyCode = 49

// MARK: - Dynamic Dock Icon Renderer

private func renderDockIcon(isOn: Bool) -> NSImage {
    let size: CGFloat = 256
    let img = NSImage(size: NSSize(width: size, height: size))
    img.lockFocus()
    guard let ctx = NSGraphicsContext.current?.cgContext else {
        img.unlockFocus()
        return img
    }

    let rect = CGRect(x: 0, y: 0, width: size, height: size)
    let inset = size * 0.08
    let cardRect = rect.insetBy(dx: inset, dy: inset)
    let radius = size * 0.22

    let path = NSBezierPath(roundedRect: cardRect, xRadius: radius, yRadius: radius)
    ctx.saveGState()
    path.addClip()

    let bgColors: CFArray = isOn
        ? [
            NSColor(calibratedRed: 0.09, green: 0.14, blue: 0.16, alpha: 1.0).cgColor,
            NSColor(calibratedRed: 0.04, green: 0.07, blue: 0.09, alpha: 1.0).cgColor
        ] as CFArray
        : [
            NSColor(calibratedRed: 0.16, green: 0.17, blue: 0.20, alpha: 1.0).cgColor,
            NSColor(calibratedRed: 0.09, green: 0.10, blue: 0.12, alpha: 1.0).cgColor
        ] as CFArray

    if let grad = CGGradient(colorsSpace: CGColorSpaceCreateDeviceRGB(), colors: bgColors, locations: [0.0, 1.0]) {
        ctx.drawLinearGradient(
            grad,
            start: CGPoint(x: cardRect.midX, y: cardRect.maxY),
            end: CGPoint(x: cardRect.midX, y: cardRect.minY),
            options: []
        )
    }

    if isOn {
        let glowColors = [
            NSColor(calibratedRed: 0.20, green: 0.88, blue: 0.56, alpha: 0.34).cgColor,
            NSColor(calibratedRed: 0.20, green: 0.88, blue: 0.56, alpha: 0.0).cgColor
        ] as CFArray
        if let rad = CGGradient(colorsSpace: CGColorSpaceCreateDeviceRGB(), colors: glowColors, locations: [0.0, 1.0]) {
            ctx.drawRadialGradient(
                rad,
                startCenter: CGPoint(x: cardRect.midX, y: cardRect.maxY * 0.72),
                startRadius: 0,
                endCenter: CGPoint(x: cardRect.midX, y: cardRect.maxY * 0.72),
                endRadius: size * 0.52,
                options: []
            )
        }
    }
    ctx.restoreGState()

    let borderColor = isOn
        ? NSColor(calibratedRed: 0.22, green: 0.86, blue: 0.56, alpha: 0.55)
        : NSColor(white: 1.0, alpha: 0.14)
    borderColor.setStroke()
    path.lineWidth = size * 0.015
    path.stroke()

    let pillW = size * 0.56
    let pillH = size * 0.27
    let pillRect = CGRect(
        x: (size - pillW) / 2,
        y: size * 0.44,
        width: pillW,
        height: pillH
    )
    let pillPath = NSBezierPath(roundedRect: pillRect, xRadius: pillH / 2, yRadius: pillH / 2)

    if isOn {
        ctx.saveGState()
        pillPath.addClip()
        let pillColors = [
            NSColor(calibratedRed: 0.18, green: 0.86, blue: 0.53, alpha: 1.0).cgColor,
            NSColor(calibratedRed: 0.07, green: 0.68, blue: 0.58, alpha: 1.0).cgColor
        ] as CFArray
        if let pillGrad = CGGradient(colorsSpace: CGColorSpaceCreateDeviceRGB(), colors: pillColors, locations: [0.0, 1.0]) {
            ctx.drawLinearGradient(
                pillGrad,
                start: CGPoint(x: pillRect.minX, y: pillRect.maxY),
                end: CGPoint(x: pillRect.maxX, y: pillRect.minY),
                options: []
            )
        }
        ctx.restoreGState()
    } else {
        NSColor(white: 1.0, alpha: 0.16).setFill()
        pillPath.fill()
        NSColor(white: 1.0, alpha: 0.28).setStroke()
        pillPath.lineWidth = size * 0.012
        pillPath.stroke()
    }

    let knobMargin = pillH * 0.13
    let knobD = pillH - knobMargin * 2
    let knobX = isOn ? (pillRect.maxX - knobMargin - knobD) : (pillRect.minX + knobMargin)
    let knobRect = CGRect(x: knobX, y: pillRect.minY + knobMargin, width: knobD, height: knobD)
    (isOn ? NSColor.white : NSColor(white: 0.82, alpha: 1.0)).setFill()
    NSBezierPath(ovalIn: knobRect).fill()

    let labelStr = isOn ? "LOOP" : "OFF"
    let font = NSFont.systemFont(ofSize: size * 0.16, weight: .heavy)
    let attrs: [NSAttributedString.Key: Any] = [
        .font: font,
        .foregroundColor: isOn
            ? NSColor(calibratedRed: 0.35, green: 0.96, blue: 0.68, alpha: 1.0)
            : NSColor(white: 0.72, alpha: 0.95),
        .kern: size * 0.012
    ]
    let str = NSAttributedString(string: labelStr, attributes: attrs)
    let textSize = str.size()
    str.draw(at: NSPoint(x: (size - textSize.width) / 2, y: size * 0.18))

    img.unlockFocus()
    return img
}

// MARK: - Floating HUD (Non-activating subtle toast)

final class HUDPanel {
    private var panel: NSPanel?
    private var hideWorkItem: DispatchWorkItem?

    func show(message: String, duration: TimeInterval = 1.1) {
        DispatchQueue.main.async {
            self.hideWorkItem?.cancel()

            let panel: NSPanel
            if let existing = self.panel {
                panel = existing
            } else {
                let p = NSPanel(
                    contentRect: NSRect(x: 0, y: 0, width: 250, height: 48),
                    styleMask: [.borderless, .nonactivatingPanel],
                    backing: .buffered,
                    defer: false
                )
                p.isFloatingPanel = true
                p.level = .statusBar
                p.backgroundColor = .clear
                p.isOpaque = false
                p.hasShadow = true
                p.ignoresMouseEvents = true
                p.collectionBehavior = [.canJoinAllSpaces, .transient, .ignoresCycle]
                self.panel = p
                panel = p
            }

            let container = NSVisualEffectView(frame: NSRect(x: 0, y: 0, width: 250, height: 48))
            container.material = .hudWindow
            container.blendingMode = .behindWindow
            container.state = .active
            container.wantsLayer = true
            container.layer?.cornerRadius = 12
            container.layer?.masksToBounds = true

            let label = NSTextField(labelWithString: message)
            label.font = NSFont.systemFont(ofSize: 14, weight: .semibold)
            label.textColor = .labelColor
            label.alignment = .center
            label.sizeToFit()

            let width = max(200, label.frame.width + 36)
            let height: CGFloat = 44
            panel.setContentSize(NSSize(width: width, height: height))
            container.frame = NSRect(x: 0, y: 0, width: width, height: height)
            label.frame = NSRect(
                x: 0,
                y: (height - label.frame.height) / 2 - 1,
                width: width,
                height: label.frame.height + 2
            )
            container.addSubview(label)
            panel.contentView = container

            if let screen = NSScreen.main {
                let visible = screen.visibleFrame
                let x = visible.midX - width / 2
                let y = visible.maxY - height - 36
                panel.setFrameOrigin(NSPoint(x: x, y: y))
            }

            panel.alphaValue = 1.0
            panel.orderFrontRegardless()

            let work = DispatchWorkItem { [weak self] in
                NSAnimationContext.runAnimationGroup({ ctx in
                    ctx.duration = 0.25
                    self?.panel?.animator().alphaValue = 0.0
                }, completionHandler: {
                    self?.panel?.orderOut(nil)
                })
            }
            self.hideWorkItem = work
            DispatchQueue.main.asyncAfter(deadline: .now() + duration, execute: work)
        }
    }
}

// MARK: - Unix Domain Socket Server (Pure Event-Driven, 0% Idle CPU)

final class SocketServer {
    private let path: String
    private var serverFD: Int32 = -1
    private var running = false
    private let queue = DispatchQueue(label: "com.local.agy-douyin-loop.socket", qos: .userInteractive)
    private let onCommand: (String) -> Void

    init(path: String, onCommand: @escaping (String) -> Void) {
        self.path = path
        self.onCommand = onCommand
    }

    func start() {
        queue.async {
            unlink(self.path)

            let fd = socket(AF_UNIX, SOCK_STREAM, 0)
            guard fd >= 0 else { return }

            var addr = sockaddr_un()
            addr.sun_family = sa_family_t(AF_UNIX)
            let maxLen = MemoryLayout.size(ofValue: addr.sun_path)
            _ = self.path.withCString { cstr in
                strncpy(&addr.sun_path.0, cstr, maxLen - 1)
            }

            let addrLen = socklen_t(MemoryLayout<sockaddr_un>.size)
            let bindResult = withUnsafePointer(to: &addr) { ptr in
                ptr.withMemoryRebound(to: sockaddr.self, capacity: 1) { sockPtr in
                    bind(fd, sockPtr, addrLen)
                }
            }
            guard bindResult == 0 else {
                close(fd)
                return
            }

            chmod(self.path, 0o600)

            guard listen(fd, 16) == 0 else {
                close(fd)
                unlink(self.path)
                return
            }

            self.serverFD = fd
            self.running = true

            var buffer = [UInt8](repeating: 0, count: 512)
            while self.running {
                let clientFD = accept(fd, nil, nil)
                if clientFD < 0 {
                    if !self.running { break }
                    continue
                }
                let n = read(clientFD, &buffer, buffer.count - 1)
                close(clientFD)
                if n > 0 {
                    if let raw = String(bytes: buffer[0..<n], encoding: .utf8) {
                        let cmds = raw
                            .split(whereSeparator: \.isNewline)
                            .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
                            .filter { !$0.isEmpty }
                        for cmd in cmds {
                            DispatchQueue.main.async {
                                self.onCommand(cmd)
                            }
                        }
                    }
                }
            }
        }
    }

    func stop() {
        running = false
        if serverFD >= 0 {
            close(serverFD)
            serverFD = -1
        }
        unlink(path)
    }
}

// MARK: - Status Bar Icon Renderer (18x18 compact toggle pill)

private func renderStatusBarIcon(isOn: Bool) -> NSImage {
    let size = NSSize(width: 18, height: 18)
    let img = NSImage(size: size)
    img.lockFocus()

    let pillW: CGFloat = 16
    let pillH: CGFloat = 10
    let pillRect = NSRect(x: (size.width - pillW) / 2, y: (size.height - pillH) / 2, width: pillW, height: pillH)
    let pillPath = NSBezierPath(roundedRect: pillRect, xRadius: pillH / 2, yRadius: pillH / 2)

    let knobMargin: CGFloat = 1.6
    let knobD = pillH - knobMargin * 2

    if isOn {
        NSColor(calibratedRed: 0.14, green: 0.80, blue: 0.48, alpha: 1.0).setFill()
        pillPath.fill()

        let knobRect = NSRect(
            x: pillRect.maxX - knobMargin - knobD,
            y: pillRect.minY + knobMargin,
            width: knobD,
            height: knobD
        )
        NSColor.white.setFill()
        NSBezierPath(ovalIn: knobRect).fill()
    } else {
        NSColor.black.setStroke()
        pillPath.lineWidth = 1.4
        pillPath.stroke()

        let knobRect = NSRect(
            x: pillRect.minX + knobMargin,
            y: pillRect.minY + knobMargin,
            width: knobD,
            height: knobD
        )
        NSColor.black.setFill()
        NSBezierPath(ovalIn: knobRect).fill()
    }

    img.unlockFocus()
    img.isTemplate = !isOn
    return img
}

// MARK: - AppDelegate & Minimal Control Panel

final class AppDelegate: NSObject, NSApplicationDelegate, NSWindowDelegate {
    private let hud = HUDPanel()
    private var socketServer: SocketServer?
    private var statusItem: NSStatusItem?

    private var eventTap: CFMachPort?
    private var eventTapSource: CFRunLoopSource?
    private var axPollTimer: Timer?
    private var uiRefreshTimer: Timer?

    // Control Panel Window & Controls
    private var mainWindow: NSWindow?
    private var masterSwitch: NSSwitch?
    private var masterTitleLabel: NSTextField?
    private var agyStatusLabel: NSTextField?
    private var douyinStatusLabel: NSTextField?
    private var axStatusLabel: NSTextField?
    private var axGrantButton: NSButton?
    private var pauseCheck: NSButton?
    private var resumeCheck: NSButton?
    private var onlyDouyinCheck: NSButton?

    // Runtime states
    private var isEnabled: Bool = false
    private var isThinking: Bool = false
    private var pausedByUs: Bool = false
    private var lastSwitchTime: Date = .distantPast

    // Preferences
    private let defaults = UserDefaults.standard
    private var pauseDouyinOnReturn: Bool {
        get { defaults.object(forKey: "pauseDouyinOnReturn") as? Bool ?? true }
        set { defaults.set(newValue, forKey: "pauseDouyinOnReturn") }
    }
    private var autoResumeDouyin: Bool {
        get { defaults.object(forKey: "autoResumeDouyin") as? Bool ?? true }
        set { defaults.set(newValue, forKey: "autoResumeDouyin") }
    }
    private var onlySwitchBackFromDouyin: Bool {
        get { defaults.object(forKey: "onlySwitchBackFromDouyin") as? Bool ?? true }
        set { defaults.set(newValue, forKey: "onlySwitchBackFromDouyin") }
    }

    // MARK: Lifecycle

    func applicationDidFinishLaunching(_ notification: Notification) {
        if let myBundleID = Bundle.main.bundleIdentifier {
            let others = NSRunningApplication.runningApplications(withBundleIdentifier: myBundleID)
                .filter { $0.processIdentifier != ProcessInfo.processInfo.processIdentifier }
            if let existing = others.first {
                existing.activate()
                NSApp.terminate(nil)
                return
            }
        }

        setupMainMenu()
        setupStatusBarItem()
        setupControlWindow()
        setupSocketServer()
        updateAllVisualStates()

        appendLog("launched v2.4 (Antigravity-only Menu Bar Accessory App) bundle=\(Bundle.main.bundlePath) trusted=\(AXIsProcessTrusted())")

        // 后台静默启动（不自动弹出控制面板；点击顶部菜单栏图标或再次打开应用时唤出控制面板）
        setupEventTapIfTrusted(prompt: false)

        // 仅在未授辅助功能权限时短暂轮询，一旦授权立刻停止定时器（此后后台 0 定时器）
        if eventTap == nil {
            axPollTimer = Timer.scheduledTimer(withTimeInterval: 2.0, repeats: true) { [weak self] timer in
                guard let self = self else {
                    timer.invalidate()
                    return
                }
                if self.eventTap == nil && AXIsProcessTrusted() {
                    self.setupEventTapIfTrusted(prompt: false)
                    self.updateAllVisualStates()
                }
                if self.eventTap != nil {
                    timer.invalidate()
                    self.axPollTimer = nil
                }
            }
        }
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        showControlWindow(activate: true)
        return true
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        return false
    }

    func applicationWillTerminate(_ notification: Notification) {
        uiRefreshTimer?.invalidate()
        axPollTimer?.invalidate()
        socketServer?.stop()
        if let source = eventTapSource {
            CFRunLoopRemoveSource(CFRunLoopGetCurrent(), source, .commonModes)
        }
        if let tap = eventTap {
            CGEvent.tapEnable(tap: tap, enable: false)
        }
    }

    // MARK: Menus

    private func setupMainMenu() {
        let mainMenu = NSMenu()
        let appMenuItem = NSMenuItem()
        let appMenu = NSMenu()
        appMenu.addItem(withTitle: "打开控制面板", action: #selector(menuShowWindow), keyEquivalent: ",")
        appMenu.addItem(withTitle: "切换循环开关", action: #selector(menuToggleLoop), keyEquivalent: "t")
        appMenu.addItem(.separator())
        appMenu.addItem(withTitle: "关闭窗口（保持后台运行）", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        appMenu.addItem(.separator())
        appMenu.addItem(withTitle: "退出抖音循环 Loop", action: #selector(quitApp), keyEquivalent: "q")
        appMenuItem.submenu = appMenu
        mainMenu.addItem(appMenuItem)
        NSApp.mainMenu = mainMenu
    }

    private func setupStatusBarItem() {
        let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        if let button = item.button {
            button.image = renderStatusBarIcon(isOn: isEnabled)
            button.imagePosition = .imageOnly
            button.toolTip = "抖音循环 Loop"
        }
        self.statusItem = item
        rebuildStatusBarMenu()
    }

    private func rebuildStatusBarMenu() {
        guard let statusItem = statusItem else { return }
        let menu = NSMenu()

        let stateText = isEnabled
            ? (isThinking ? "状态：已开启（反重力思考中）" : "状态：已开启（等待发送）")
            : "状态：已关闭"
        let statusLine = NSMenuItem(title: stateText, action: nil, keyEquivalent: "")
        statusLine.isEnabled = false
        menu.addItem(statusLine)

        menu.addItem(.separator())

        let toggleItem = NSMenuItem(
            title: isEnabled ? "关闭抖音循环（⌃D）" : "开启抖音循环（⌃D）",
            action: #selector(menuToggleLoop),
            keyEquivalent: ""
        )
        toggleItem.target = self
        toggleItem.state = isEnabled ? .on : .off
        menu.addItem(toggleItem)

        let openItem = NSMenuItem(title: "打开控制面板…", action: #selector(menuShowWindow), keyEquivalent: "")
        openItem.target = self
        menu.addItem(openItem)

        menu.addItem(.separator())

        let quitItem = NSMenuItem(title: "退出抖音循环 Loop", action: #selector(quitApp), keyEquivalent: "")
        quitItem.target = self
        menu.addItem(quitItem)

        statusItem.menu = menu
    }

    func applicationDockMenu(_ sender: NSApplication) -> NSMenu? {
        let menu = NSMenu()

        let stateText = isEnabled
            ? (isThinking ? "状态：已开启（反重力思考中）" : "状态：已开启（等待发送）")
            : "状态：已关闭"
        let statusLine = NSMenuItem(title: stateText, action: nil, keyEquivalent: "")
        statusLine.isEnabled = false
        menu.addItem(statusLine)

        let toggleItem = NSMenuItem(
            title: isEnabled ? "关闭抖音循环" : "开启抖音循环",
            action: #selector(menuToggleLoop),
            keyEquivalent: ""
        )
        toggleItem.target = self
        menu.addItem(toggleItem)

        let openItem = NSMenuItem(title: "打开控制面板...", action: #selector(menuShowWindow), keyEquivalent: "")
        openItem.target = self
        menu.addItem(openItem)

        return menu
    }

    // MARK: Control Panel Window

    private func setupControlWindow() {
        let width: CGFloat = 390
        let height: CGFloat = 392

        let window = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: width, height: height),
            styleMask: [.titled, .closable, .miniaturizable],
            backing: .buffered,
            defer: false
        )
        window.title = "抖音循环 Loop"
        window.isReleasedWhenClosed = false
        window.delegate = self
        window.center()

        let root = NSView(frame: NSRect(x: 0, y: 0, width: width, height: height))

        // 1. Header Card
        let headerCard = makeCardBox(frame: NSRect(x: 18, y: height - 92, width: width - 36, height: 74))

        let titleLabel = NSTextField(labelWithString: "抖音循环：已关闭")
        titleLabel.font = NSFont.systemFont(ofSize: 17, weight: .bold)
        titleLabel.frame = NSRect(x: 16, y: 38, width: 240, height: 24)
        headerCard.addSubview(titleLabel)
        self.masterTitleLabel = titleLabel

        let subLabel = NSTextField(labelWithString: "仅监听反重力 · 在反重力前台按 ⌃D 快捷开关")
        subLabel.font = NSFont.systemFont(ofSize: 11.5)
        subLabel.textColor = .secondaryLabelColor
        subLabel.frame = NSRect(x: 16, y: 14, width: 260, height: 18)
        headerCard.addSubview(subLabel)

        let toggle = NSSwitch(frame: NSRect(x: headerCard.frame.width - 58, y: 24, width: 42, height: 26))
        toggle.target = self
        toggle.action = #selector(masterSwitchChanged(_:))
        headerCard.addSubview(toggle)
        self.masterSwitch = toggle

        root.addSubview(headerCard)

        // 2. Status Card
        let statusCard = makeCardBox(frame: NSRect(x: 18, y: height - 196, width: width - 36, height: 92))

        let agyLbl = NSTextField(labelWithString: "反重力状态：空闲")
        agyLbl.font = NSFont.systemFont(ofSize: 12.5, weight: .medium)
        agyLbl.frame = NSRect(x: 14, y: 64, width: 320, height: 18)
        statusCard.addSubview(agyLbl)
        self.agyStatusLabel = agyLbl

        let dyLbl = NSTextField(labelWithString: "抖音播放状态：检测中...")
        dyLbl.font = NSFont.systemFont(ofSize: 12)
        dyLbl.textColor = .secondaryLabelColor
        dyLbl.frame = NSRect(x: 14, y: 38, width: 320, height: 18)
        statusCard.addSubview(dyLbl)
        self.douyinStatusLabel = dyLbl

        let axLbl = NSTextField(labelWithString: "辅助功能权限：检测中...")
        axLbl.font = NSFont.systemFont(ofSize: 12, weight: .medium)
        axLbl.frame = NSRect(x: 14, y: 12, width: 220, height: 18)
        statusCard.addSubview(axLbl)
        self.axStatusLabel = axLbl

        let axBtn = NSButton(title: "前往授权", target: self, action: #selector(requestAccessibilityPermission))
        axBtn.bezelStyle = .rounded
        axBtn.controlSize = .small
        axBtn.frame = NSRect(x: statusCard.frame.width - 92, y: 9, width: 78, height: 24)
        statusCard.addSubview(axBtn)
        self.axGrantButton = axBtn

        root.addSubview(statusCard)

        // 3. Preferences Card
        let prefCard = makeCardBox(frame: NSRect(x: 18, y: height - 308, width: width - 36, height: 100))

        let pBtn = NSButton(checkboxWithTitle: "切回反重力时自动暂停抖音", target: self, action: #selector(togglePauseOnReturn))
        pBtn.frame = NSRect(x: 14, y: 68, width: 320, height: 20)
        prefCard.addSubview(pBtn)
        self.pauseCheck = pBtn

        let rBtn = NSButton(checkboxWithTitle: "切去抖音时自动继续播放", target: self, action: #selector(toggleAutoResume))
        rBtn.frame = NSRect(x: 14, y: 40, width: 320, height: 20)
        prefCard.addSubview(rBtn)
        self.resumeCheck = rBtn

        let oBtn = NSButton(checkboxWithTitle: "仅在前台是抖音时切回（防打扰）", target: self, action: #selector(toggleOnlyFromDouyin))
        oBtn.frame = NSRect(x: 14, y: 12, width: 320, height: 20)
        prefCard.addSubview(oBtn)
        self.onlyDouyinCheck = oBtn

        root.addSubview(prefCard)

        // 4. Test Buttons & Footer
        let b1 = NSButton(title: "测试：切去抖音", target: self, action: #selector(testSwitchToDouyin))
        b1.bezelStyle = .rounded
        b1.frame = NSRect(x: 18, y: 42, width: 170, height: 28)
        root.addSubview(b1)

        let b2 = NSButton(title: "测试：暂停并回反重力", target: self, action: #selector(testSwitchToAntigravity))
        b2.bezelStyle = .rounded
        b2.frame = NSRect(x: 202, y: 42, width: 170, height: 28)
        root.addSubview(b2)

        let footHint = NSTextField(labelWithString: "关闭窗口后在顶部菜单栏静默待命（不占程序坞）；点击顶部图标可快捷开关")
        footHint.font = NSFont.systemFont(ofSize: 10.5)
        footHint.textColor = .tertiaryLabelColor
        footHint.alignment = .center
        footHint.frame = NSRect(x: 10, y: 14, width: width - 20, height: 16)
        root.addSubview(footHint)

        window.contentView = root
        self.mainWindow = window
    }

    private func makeCardBox(frame: NSRect) -> NSView {
        let view = NSView(frame: frame)
        view.wantsLayer = true
        view.layer?.cornerRadius = 10
        view.layer?.backgroundColor = NSColor.controlBackgroundColor.cgColor
        view.layer?.borderColor = NSColor.separatorColor.cgColor
        view.layer?.borderWidth = 1
        return view
    }

    private func showControlWindow(activate: Bool) {
        guard let window = mainWindow else { return }
        updateControlWindowUI()
        startUIRefreshTimer()
        if activate {
            NSApp.activate(ignoringOtherApps: true)
            window.makeKeyAndOrderFront(nil)
        } else {
            window.orderFront(nil)
        }
    }

    func windowWillClose(_ notification: Notification) {
        // 窗口关闭立刻销毁 UI 刷新定时器，后台零消耗
        stopUIRefreshTimer()
    }

    private func startUIRefreshTimer() {
        guard uiRefreshTimer == nil else { return }
        uiRefreshTimer = Timer.scheduledTimer(withTimeInterval: 1.5, repeats: true) { [weak self] _ in
            guard let self = self else { return }
            if self.mainWindow?.isVisible == true {
                self.updateControlWindowUI()
            } else {
                self.stopUIRefreshTimer()
            }
        }
    }

    private func stopUIRefreshTimer() {
        uiRefreshTimer?.invalidate()
        uiRefreshTimer = nil
    }

    private func updateControlWindowUI() {
        masterSwitch?.state = isEnabled ? .on : .off
        masterTitleLabel?.stringValue = isEnabled ? "抖音循环：已开启" : "抖音循环：已关闭"
        masterTitleLabel?.textColor = isEnabled ? .systemGreen : .labelColor

        agyStatusLabel?.stringValue = isThinking ? "反重力状态：思考中..." : "反重力状态：空闲"
        agyStatusLabel?.textColor = isThinking ? .systemBlue : .labelColor

        douyinStatusLabel?.stringValue = isDouyinPlaying() ? "抖音播放状态：正在播放" : "抖音播放状态：已暂停 / 未播放"

        let trusted = AXIsProcessTrusted()
        axStatusLabel?.stringValue = trusted ? "辅助功能权限：已授权" : "辅助功能权限：未授权（需勾选）"
        axStatusLabel?.textColor = trusted ? .systemGreen : .systemOrange
        axGrantButton?.isHidden = trusted

        pauseCheck?.state = pauseDouyinOnReturn ? .on : .off
        resumeCheck?.state = autoResumeDouyin ? .on : .off
        onlyDouyinCheck?.state = onlySwitchBackFromDouyin ? .on : .off
    }

    private func updateAllVisualStates() {
        if let button = statusItem?.button {
            button.image = renderStatusBarIcon(isOn: isEnabled)
            button.toolTip = isEnabled ? "抖音循环 Loop：已开启" : "抖音循环 Loop：已关闭"
        }
        rebuildStatusBarMenu()

        if mainWindow?.isVisible == true {
            updateControlWindowUI()
        }
    }

    // MARK: Actions

    @objc private func menuShowWindow() {
        showControlWindow(activate: true)
    }

    @objc private func masterSwitchChanged(_ sender: NSSwitch) {
        setLoopEnabled(sender.state == .on)
    }

    @objc private func menuToggleLoop() {
        toggleLoop()
    }

    @objc private func togglePauseOnReturn() {
        pauseDouyinOnReturn.toggle()
        updateAllVisualStates()
    }

    @objc private func toggleAutoResume() {
        autoResumeDouyin.toggle()
        updateAllVisualStates()
    }

    @objc private func toggleOnlyFromDouyin() {
        onlySwitchBackFromDouyin.toggle()
        updateAllVisualStates()
    }

    @objc private func requestAccessibilityPermission() {
        let options = [kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: true] as CFDictionary
        _ = AXIsProcessTrustedWithOptions(options)
        if let url = URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility") {
            NSWorkspace.shared.open(url)
        }
    }

    @objc private func testSwitchToDouyin() {
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.15) {
            self.switchToDouyin(force: true)
        }
    }

    @objc private func testSwitchToAntigravity() {
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.15) {
            self.pauseDouyinAndSwitchToAntigravity(force: true)
        }
    }

    @objc private func quitApp() {
        NSApp.terminate(nil)
    }

    // MARK: Core Toggle & Hook Commands

    private func toggleLoop() {
        setLoopEnabled(!isEnabled)
    }

    private func setLoopEnabled(_ enabled: Bool) {
        isEnabled = enabled
        updateAllVisualStates()

        if isEnabled {
            if !AXIsProcessTrusted() {
                hud.show(message: "抖音循环已开启（请先授辅助功能权限）", duration: 2.0)
            } else {
                hud.show(message: "抖音循环：已开启", duration: 1.1)
            }
            if isThinking && frontmostBundleID() == kAntigravityBundleID {
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.15) {
                    self.switchToDouyin(force: false)
                }
            }
        } else {
            pausedByUs = false
            hud.show(message: "抖音循环：已关闭", duration: 1.1)
        }
    }

    private func setupSocketServer() {
        socketServer = SocketServer(path: kSocketPath) { [weak self] command in
            self?.handleSocketCommand(command)
        }
        socketServer?.start()
    }

    private func handleSocketCommand(_ rawCmd: String) {
        // 兼容 agy: 前缀与无前缀命令
        let cmd = rawCmd.hasPrefix("agy:") ? String(rawCmd.dropFirst(4)) : rawCmd
        appendLog("cmd=\(cmd) enabled=\(isEnabled) front=\(frontmostBundleID() ?? "nil") trusted=\(AXIsProcessTrusted())")

        switch cmd {
        case "thinking_start":
            isThinking = true
            updateAllVisualStates()
            guard isEnabled else { return }
            if frontmostBundleID() == kAntigravityBundleID {
                switchToDouyin(force: false)
            }

        case "thinking_end":
            isThinking = false
            updateAllVisualStates()
            guard isEnabled else { return }
            pauseDouyinAndSwitchToAntigravity(force: false)

        case "thinking_canceled":
            isThinking = false
            updateAllVisualStates()

        case "need_attention":
            guard isEnabled else { return }
            pauseDouyinAndSwitchToAntigravity(force: false)

        case "toggle":
            toggleLoop()

        case "quit":
            NSApp.terminate(nil)

        default:
            break
        }
    }

    // MARK: Window Switching & Douyin Spacebar Control

    private func frontmostBundleID() -> String? {
        return NSWorkspace.shared.frontmostApplication?.bundleIdentifier
    }

    /// 仅在切换瞬间按需查询一次 IOKit 音频播放断言，平时零调用
    private func isDouyinPlaying() -> Bool {
        var unmanagedDict: Unmanaged<CFDictionary>?
        let status = IOPMCopyAssertionsByProcess(&unmanagedDict)
        guard status == kIOReturnSuccess,
              let dict = unmanagedDict?.takeRetainedValue() as? [NSNumber: [[String: Any]]] else {
            return false
        }

        let douyinPIDs = Set(
            NSRunningApplication.runningApplications(withBundleIdentifier: kDouyinBundleID)
                .map { $0.processIdentifier }
        )

        for (pidNum, assertions) in dict {
            let pid = pidNum.int32Value
            let matchesPID = douyinPIDs.contains(pid)

            for assertion in assertions {
                let procName = (assertion["Process Name"] as? String) ?? ""
                let isDouyinProc = matchesPID
                    || procName == "抖音"
                    || procName.localizedCaseInsensitiveContains("douyin")
                guard isDouyinProc else { continue }

                let assertName = (assertion["AssertName"] as? String) ?? ""
                if assertName == "Playing audio" {
                    return true
                }
            }
        }
        return false
    }

    private func switchToDouyin(force: Bool) {
        let now = Date()
        if !force && now.timeIntervalSince(lastSwitchTime) < 0.8 {
            return
        }
        lastSwitchTime = now

        activateApp(appURL: kDouyinAppURL) {
            if self.autoResumeDouyin && self.pausedByUs {
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.30) {
                    let stillPaused = !self.isDouyinPlaying()
                    appendLog("autoResume check front=\(self.frontmostBundleID() ?? "nil") stillPaused=\(stillPaused)")
                    if self.frontmostBundleID() == kDouyinBundleID && stillPaused {
                        self.sendSpaceKey()
                    }
                    self.pausedByUs = false
                }
            }
        }
    }

    private func pauseDouyinAndSwitchToAntigravity(force: Bool) {
        let now = Date()
        if !force && now.timeIntervalSince(lastSwitchTime) < 0.8 {
            return
        }

        let current = frontmostBundleID()
        if !force {
            if current == kAntigravityBundleID {
                return
            }
            if onlySwitchBackFromDouyin && current != kDouyinBundleID {
                return
            }
        }

        lastSwitchTime = now

        let playing = isDouyinPlaying()
        if current == kDouyinBundleID && pauseDouyinOnReturn && AXIsProcessTrusted() {
            if playing {
                appendLog("Douyin is playing -> sending Space to pause, then switching to Antigravity")
                sendSpaceKey {
                    self.pausedByUs = true
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) {
                        self.activateApp(appURL: kAntigravityAppURL, completion: nil)
                    }
                }
            } else {
                appendLog("Douyin is already paused -> skip Space, directly switching to Antigravity")
                pausedByUs = false
                activateApp(appURL: kAntigravityAppURL, completion: nil)
            }
        } else {
            appendLog("switching to Antigravity without pause (current=\(current ?? "nil") playing=\(playing) pauseOnReturn=\(pauseDouyinOnReturn) trusted=\(AXIsProcessTrusted()))")
            if current == kDouyinBundleID && pauseDouyinOnReturn && !AXIsProcessTrusted() {
                hud.show(message: "未授辅助功能权限，无法暂停抖音", duration: 2.0)
            }
            activateApp(appURL: kAntigravityAppURL, completion: nil)
        }
    }

    private func activateApp(appURL: URL, completion: (() -> Void)?) {
        let config = NSWorkspace.OpenConfiguration()
        config.activates = true
        NSWorkspace.shared.openApplication(at: appURL, configuration: config) { _, _ in
            if let completion = completion {
                DispatchQueue.main.async {
                    completion()
                }
            }
        }
    }

    private func sendSpaceKey(completion: (() -> Void)? = nil) {
        guard AXIsProcessTrusted() else {
            completion?()
            return
        }
        guard let src = CGEventSource(stateID: .hidSystemState),
              let keyDown = CGEvent(keyboardEventSource: src, virtualKey: kKeyCodeSpace, keyDown: true),
              let keyUp = CGEvent(keyboardEventSource: src, virtualKey: kKeyCodeSpace, keyDown: false)
        else {
            completion?()
            return
        }
        keyDown.flags = []
        keyUp.flags = []
        keyDown.post(tap: .cghidEventTap)
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.04) {
            keyUp.post(tap: .cghidEventTap)
            completion?()
        }
    }

    // MARK: Antigravity-Scoped Shortcut (Control + D, NOT Global)

    private func setupEventTapIfTrusted(prompt: Bool) {
        if prompt {
            let options = [kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: true] as CFDictionary
            guard AXIsProcessTrustedWithOptions(options) else { return }
        } else {
            guard AXIsProcessTrusted() else { return }
        }

        guard eventTap == nil else { return }

        let mask = CGEventMask(1 << CGEventType.keyDown.rawValue)
        let refcon = Unmanaged.passUnretained(self).toOpaque()

        let callback: CGEventTapCallBack = { _, type, event, userInfo in
            guard let userInfo = userInfo else {
                return Unmanaged.passUnretained(event)
            }
            let delegate = Unmanaged<AppDelegate>.fromOpaque(userInfo).takeUnretainedValue()

            if type == .tapDisabledByTimeout || type == .tapDisabledByUserInput {
                if let tap = delegate.eventTap {
                    CGEvent.tapEnable(tap: tap, enable: true)
                }
                return Unmanaged.passUnretained(event)
            }

            guard type == .keyDown else {
                return Unmanaged.passUnretained(event)
            }

            guard NSWorkspace.shared.frontmostApplication?.bundleIdentifier == kAntigravityBundleID else {
                return Unmanaged.passUnretained(event)
            }

            if event.getIntegerValueField(.keyboardEventAutorepeat) != 0 {
                return Unmanaged.passUnretained(event)
            }

            let keyCode = event.getIntegerValueField(.keyboardEventKeycode)
            let flags = event.flags.intersection([.maskCommand, .maskControl, .maskAlternate, .maskShift])

            if keyCode == kKeyCodeD && flags == [.maskControl] {
                DispatchQueue.main.async {
                    delegate.toggleLoop()
                }
                return nil
            }

            return Unmanaged.passUnretained(event)
        }

        guard let tap = CGEvent.tapCreate(
            tap: .cgSessionEventTap,
            place: .headInsertEventTap,
            options: .defaultTap,
            eventsOfInterest: mask,
            callback: callback,
            userInfo: refcon
        ) else {
            return
        }

        let source = CFMachPortCreateRunLoopSource(kCFAllocatorDefault, tap, 0)
        CFRunLoopAddSource(CFRunLoopGetCurrent(), source, .commonModes)
        CGEvent.tapEnable(tap: tap, enable: true)

        self.eventTap = tap
        self.eventTapSource = source
    }
}

// MARK: - Main Entry

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.accessory)
app.run()
