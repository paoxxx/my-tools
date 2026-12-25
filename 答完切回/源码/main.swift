import Cocoa

final class AppDelegate: NSObject, NSApplicationDelegate {
    private let loop = Loop()
    private let panel = NSWindow(contentRect:NSRect(x:0,y:0,width:408,height:312),styleMask:[.titled,.closable,.miniaturizable,.fullSizeContentView],backing:.buffered,defer:false)
    private let power = NSSwitch()
    private let logo = NSImageView()
    private let state = NSTextField(labelWithString:"")
    private let access = NSButton()
    private let demo = NSButton()
    private let subtitle = NSTextField(labelWithString:"")
    private let permission = NSTextField(labelWithString:"")
    private let indicator = NSImageView()
    private let images = [false:icon(false),true:icon(true)]
    private var lastMode: Bool?
    private var lastTrust: Bool?

    func applicationDidFinishLaunching(_ note: Notification) {
        if let id = Bundle.main.bundleIdentifier, let other = NSRunningApplication.runningApplications(withBundleIdentifier:id).first(where: { $0 != .current }) {
            _ = other.activate(options: [])
            NSApp.terminate(nil)
            return
        }
        let menu = NSMenu()
        let appItem = NSMenuItem()
        menu.addItem(appItem)
        let sub = NSMenu()
        appItem.submenu = sub
        sub.addItem(withTitle:"显示控制面板", action:#selector(show), keyEquivalent:"0").target = self
        sub.addItem(withTitle:"关闭窗口", action:#selector(NSWindow.performClose(_:)), keyEquivalent:"w")
        sub.addItem(.separator())
        sub.addItem(withTitle:"退出答完切回", action:#selector(NSApplication.terminate(_:)),keyEquivalent:"q")
        NSApp.mainMenu = menu
        buildWindow()
        loop.refresh = { [weak self] in self?.refresh() }
        loop.start()
        if CommandLine.arguments.contains("--test-return") {
            loop.testDesktop()
        } else { show() }
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { false }
    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        show()
        return true
    }
    func applicationDockMenu(_ sender: NSApplication) -> NSMenu? {
        let menu = NSMenu()
        menu.addItem(withTitle:loop.enabled ? "关闭自动切换" : "开启自动切换",action:#selector(toggle),keyEquivalent:"").target = self
        menu.addItem(withTitle:"显示控制面板",action:#selector(show),keyEquivalent:"").target = self
        if !loop.trusted {
            menu.addItem(withTitle:"设置辅助功能权限…",action:#selector(grant),keyEquivalent:"").target = self
        }
        return menu
    }
    private func buildWindow() {
        panel.title = "答完切回"
        panel.titlebarAppearsTransparent = true
        panel.titleVisibility = .hidden
        panel.isMovableByWindowBackground = true
        panel.isReleasedWhenClosed = false
        panel.standardWindowButton(.zoomButton)?.isHidden = true
        panel.center()
        let root = panel.contentView!
        func add(_ view: NSView, _ x:Int, _ y:Int, _ w:Int, _ h:Int) {
            view.frame = NSRect(x:x,y:y,width:w,height:h)
            root.addSubview(view)
        }
        func label(_ text:String,_ x:Int,_ y:Int,_ width:Int,_ height:Int,_ size:CGFloat,_ weight:NSFont.Weight,_ color:NSColor = .labelColor,_ field:NSTextField = NSTextField(labelWithString:"")) {
            field.stringValue = text
            field.font = .systemFont(ofSize:size,weight:weight)
            field.textColor = color
            field.lineBreakMode = .byTruncatingTail
            add(field,x,y,width,height)
        }
        add(logo,19,215,64,64)
        logo.imageScaling = .scaleProportionallyUpOrDown
        label("答完切回",91,247,215,26,21,.bold)
        label("",92,222,227,20,13,.medium,.secondaryLabelColor,state)
        power.target = self
        power.action = #selector(toggle)
        power.controlSize = .large
        power.setAccessibilityLabel("自动切换")
        add(power,332,231,50,32)
        let box = NSBox()
        box.boxType = .custom
        box.fillColor = .controlBackgroundColor
        box.cornerRadius = 14
        box.borderColor = .separatorColor
        box.borderWidth = 0.5
        add(box,24,82,360,119)
        for (y, symbol, title, detail) in [(152,"play.fill","发送问题后","切到抖音，继续播放"),(99,"arrow.uturn.backward","回答完成后","暂停抖音，返回提问窗口")] {
            let image = NSImageView(image:NSImage(systemSymbolName:symbol,accessibilityDescription:nil)!)
            image.contentTintColor = .systemBlue
            image.symbolConfiguration = .init(pointSize:16,weight:.semibold)
            add(image,39,y+8,29,24)
            label(title,78,y+19,194,19,13,.semibold)
            label(detail,78,y-1,240,18,12,.regular,.secondaryLabelColor)
        }
        demo.title = "试切换"
        demo.bezelStyle = .rounded
        demo.target = self
        demo.action = #selector(test)
        demo.toolTip = "切到抖音，5 秒后暂停并返回本面板"
        add(demo,282,127,89,32)
        indicator.image = NSImage(systemSymbolName:"checkmark.circle.fill",accessibilityDescription:nil)
        add(indicator,25,48,18,18)
        label("",49,46,222,21,13,.medium,.labelColor,permission)
        label("",25,18,360,19,12,.regular,.secondaryLabelColor,subtitle)
        access.title = "前往授权…"
        access.bezelStyle = .rounded
        access.target = self
        access.action = #selector(grant)
        add(access,277,41,111,32)
    }
    private func refresh() {
        let on = loop.enabled
        let trusted = loop.trusted
        if lastMode != on || lastTrust != trusted {
            lastMode = on
            lastTrust = trusted
            NSApp.applicationIconImage = images[on]
            NSApp.dockTile.badgeLabel = on && !trusted ? "!" : nil
            NSApp.dockTile.display()
            logo.image = images[on]
        }
        power.state = on ? .on : .off
        state.stringValue = loop.status
        state.toolTip = loop.status
        state.textColor = !on ? .secondaryLabelColor : !trusted ? .systemOrange : .systemBlue
        demo.isEnabled = on && loop.round == nil
        indicator.image = NSImage(systemSymbolName:trusted ? "checkmark.circle.fill" : "exclamationmark.circle.fill",accessibilityDescription:nil)
        indicator.contentTintColor = trusted ? .systemGreen : .systemOrange
        permission.stringValue = trusted ? "辅助功能已授权" : "需要辅助功能权限"
        subtitle.stringValue = trusted ? "关闭窗口后仍在 Dock 运行，右键图标可开关。" : "在系统设置中打开「答完切回」，用于控制抖音播放。"
        access.isHidden = trusted
    }
    @objc func show() {
        if panel.isMiniaturized { panel.deminiaturize(nil) }
        NSApp.activate(ignoringOtherApps:true)
        panel.makeKeyAndOrderFront(nil)
    }
    @objc func toggle() { loop.setEnabled(!loop.enabled) }
    @objc func test() { loop.test() }
    @objc func grant() {
        let options = [kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: true] as CFDictionary
        if !AXIsProcessTrustedWithOptions(options) {
            NSWorkspace.shared.open(URL(string:"x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility")!)
        }
    }
}

let app = NSApplication.shared
app.setActivationPolicy(.regular)
let delegate = AppDelegate()
app.delegate = delegate
app.run()
