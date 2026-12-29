import Cocoa
import WebKit
import UniformTypeIdentifiers

// MARK: - 自定义协议处理器（将 Bundle 内 web/ 目录以原生无跨域方式提供给 WKWebView）
final class LocalWebSchemeHandler: NSObject, WKURLSchemeHandler {
    private let webRoot: URL

    init(webRoot: URL) {
        self.webRoot = webRoot
        super.init()
    }

    func webView(_ webView: WKWebView, start urlSchemeTask: WKURLSchemeTask) {
        guard let url = urlSchemeTask.request.url else {
            urlSchemeTask.didFailWithError(NSError(domain: "LocalWeb", code: 400))
            return
        }

        var path = url.path
        if path.isEmpty || path == "/" {
            path = "/index.html"
        }
        let cleanRel = path.hasPrefix("/") ? String(path.dropFirst()) : path
        let fileURL = webRoot.appendingPathComponent(cleanRel).standardizedFileURL

        guard fileURL.path.hasPrefix(webRoot.standardizedFileURL.path),
              let data = try? Data(contentsOf: fileURL) else {
            let notFound = HTTPURLResponse(
                url: url,
                statusCode: 404,
                httpVersion: "HTTP/1.1",
                headerFields: ["Content-Type": "text/plain; charset=utf-8"]
            )!
            urlSchemeTask.didReceive(notFound)
            urlSchemeTask.didReceive(Data("Not Found".utf8))
            urlSchemeTask.didFinish()
            return
        }

        let mime = mimeType(for: fileURL.pathExtension.lowercased())
        let response = HTTPURLResponse(
            url: url,
            statusCode: 200,
            httpVersion: "HTTP/1.1",
            headerFields: [
                "Content-Type": mime,
                "Content-Length": "\(data.count)",
                "Access-Control-Allow-Origin": "*",
                "Cache-Control": "no-cache"
            ]
        )!
        urlSchemeTask.didReceive(response)
        urlSchemeTask.didReceive(data)
        urlSchemeTask.didFinish()
    }

    func webView(_ webView: WKWebView, stop urlSchemeTask: WKURLSchemeTask) {}

    private func mimeType(for ext: String) -> String {
        switch ext {
        case "html": return "text/html; charset=utf-8"
        case "css": return "text/css; charset=utf-8"
        case "js", "mjs": return "application/javascript; charset=utf-8"
        case "json": return "application/json; charset=utf-8"
        case "png": return "image/png"
        case "svg": return "image/svg+xml"
        case "ico": return "image/x-icon"
        default: return "application/octet-stream"
        }
    }
}

// MARK: - 支持原生触控板双指捏合缩放的 WKWebView 子类
final class PinchableWebView: WKWebView {
    override func magnify(with event: NSEvent) {
        let mag = event.magnification
        if abs(mag) > 0.0001 {
            evaluateJavaScript("window.__onNativePinch && window.__onNativePinch(\(mag))")
        }
    }
}

// MARK: - 主应用代理
@MainActor
final class AppDelegate: NSObject, NSApplicationDelegate, WKScriptMessageHandler, NSWindowDelegate {
    private var window: NSWindow!
    private var webView: PinchableWebView!

    private var dataFileURL: URL {
        let appSupport = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first!
        let dir = appSupport.appendingPathComponent("DopamineSchedule", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir.appendingPathComponent("data.json")
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        NSApp.setActivationPolicy(.regular)
        setupMainMenu()
        setupWindowAndWebView()
        NSApp.activate(ignoringOtherApps: true)
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        if !flag {
            window.makeKeyAndOrderFront(nil)
        }
        NSApp.activate(ignoringOtherApps: true)
        return true
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        return false
    }

    private func setupWindowAndWebView() {
        let screenFrame = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
        let width = min(1380, max(1060, screenFrame.width * 0.88))
        let height = min(880, max(680, screenFrame.height * 0.88))
        let originX = screenFrame.midX - width / 2
        let originY = screenFrame.midY - height / 2

        let styleMask: NSWindow.StyleMask = [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView]
        window = NSWindow(
            contentRect: NSRect(x: originX, y: originY, width: width, height: height),
            styleMask: styleMask,
            backing: .buffered,
            defer: false
        )
        window.title = "多巴胺排课表"
        window.titleVisibility = .hidden
        window.titlebarAppearsTransparent = true
        window.minSize = NSSize(width: 960, height: 620)
        window.backgroundColor = NSColor(calibratedRed: 0.98, green: 0.984, blue: 1.0, alpha: 1.0)
        window.setFrameAutosaveName("DopamineScheduleMainWindow")
        window.delegate = self

        let config = WKWebViewConfiguration()
        let contentController = WKUserContentController()
        contentController.add(self, name: "nativeBridge")
        config.userContentController = contentController

        let webRoot = Bundle.main.resourceURL!.appendingPathComponent("web", isDirectory: true)
        let schemeHandler = LocalWebSchemeHandler(webRoot: webRoot)
        config.setURLSchemeHandler(schemeHandler, forURLScheme: "dopamine")

        webView = PinchableWebView(frame: window.contentView!.bounds, configuration: config)
        webView.autoresizingMask = [.width, .height]
        webView.allowsMagnification = false
        webView.setValue(false, forKey: "drawsBackground")

        window.contentView?.addSubview(webView)
        window.makeKeyAndOrderFront(nil)

        if let url = URL(string: "dopamine://app/index.html") {
            webView.load(URLRequest(url: url))
        }
    }

    private func setupMainMenu() {
        let mainMenu = NSMenu()

        let appItem = NSMenuItem()
        mainMenu.addItem(appItem)
        let appMenu = NSMenu()
        appMenu.addItem(withTitle: "关于多巴胺排课表", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
        appMenu.addItem(.separator())
        appMenu.addItem(withTitle: "隐藏多巴胺排课表", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        appMenu.addItem(withTitle: "退出多巴胺排课表", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        appItem.submenu = appMenu

        let fileItem = NSMenuItem()
        mainMenu.addItem(fileItem)
        let fileMenu = NSMenu(title: "排课")
        fileMenu.addItem(withTitle: "快速排新课", action: #selector(menuNewLesson), keyEquivalent: "n")
        fileMenu.addItem(withTitle: "回到本周", action: #selector(menuGoToday), keyEquivalent: "t")
        fileMenu.addItem(.separator())
        fileMenu.addItem(withTitle: "关闭窗口", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        fileItem.submenu = fileMenu

        let editItem = NSMenuItem()
        mainMenu.addItem(editItem)
        let editMenu = NSMenu(title: "编辑")
        editMenu.addItem(withTitle: "撤销", action: #selector(menuUndo), keyEquivalent: "z")
        editMenu.addItem(.separator())
        editMenu.addItem(withTitle: "剪切", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        editMenu.addItem(withTitle: "复制", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        editMenu.addItem(withTitle: "粘贴", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        editMenu.addItem(withTitle: "全选", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        editItem.submenu = editMenu

        let winItem = NSMenuItem()
        mainMenu.addItem(winItem)
        let winMenu = NSMenu(title: "窗口")
        winMenu.addItem(withTitle: "最小化", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
        winMenu.addItem(withTitle: "缩放", action: #selector(NSWindow.performZoom(_:)), keyEquivalent: "")
        winItem.submenu = winMenu

        NSApp.mainMenu = mainMenu
    }

    @objc private func menuNewLesson() {
        webView.evaluateJavaScript("window.__triggerNewLesson && window.__triggerNewLesson()")
    }

    @objc private func menuGoToday() {
        webView.evaluateJavaScript("window.__triggerGoToday && window.__triggerGoToday()")
    }

    @objc private func menuUndo() {
        webView.evaluateJavaScript("""
        (function(){
          var el = document.activeElement;
          if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) {
            document.execCommand('undo');
          } else if (window.__triggerUndo) {
            window.__triggerUndo();
          }
        })()
        """)
    }

    // MARK: - JS Bridge
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any],
              let action = body["action"] as? String else { return }
        let requestId = body["requestId"] as? String ?? ""
        let payload = body["payload"] as? [String: Any] ?? [:]

        switch action {
        case "dragWindow":
            if let event = NSApp.currentEvent {
                window.performDrag(with: event)
            }

        case "hapticTick":
            let style = payload["style"] as? String ?? "alignment"
            let pattern: NSHapticFeedbackManager.FeedbackPattern
            switch style {
            case "levelChange": pattern = .levelChange
            case "generic": pattern = .generic
            default: pattern = .alignment
            }
            NSHapticFeedbackManager.defaultPerformer.perform(pattern, performanceTime: .now)

        case "loadData":
            if let content = try? String(contentsOf: dataFileURL, encoding: .utf8) {
                reply(requestId: requestId, obj: ["ok": true, "data": content])
            } else {
                reply(requestId: requestId, obj: ["ok": true, "data": NSNull()])
            }

        case "saveData":
            if let content = payload["data"] as? String {
                do {
                    try content.write(to: dataFileURL, atomically: true, encoding: .utf8)
                    reply(requestId: requestId, obj: ["ok": true])
                } catch {
                    reply(requestId: requestId, obj: ["ok": false, "error": error.localizedDescription])
                }
            }

        case "savePng":
            let filename = payload["filename"] as? String ?? "多巴胺排课表.png"
            let base64 = payload["base64"] as? String ?? ""
            guard let pngData = Data(base64Encoded: base64) else {
                reply(requestId: requestId, obj: ["ok": false, "error": "invalid png"])
                return
            }
            let panel = NSSavePanel()
            panel.nameFieldStringValue = filename
            panel.allowedContentTypes = [.png]
            panel.beginSheetModal(for: window) { [weak self] resp in
                if resp == .OK, let dest = panel.url {
                    do {
                        try pngData.write(to: dest)
                        self?.reply(requestId: requestId, obj: ["ok": true, "path": dest.path])
                    } catch {
                        self?.reply(requestId: requestId, obj: ["ok": false, "error": error.localizedDescription])
                    }
                } else {
                    self?.reply(requestId: requestId, obj: ["ok": false, "canceled": true])
                }
            }

        case "saveJson":
            let filename = payload["filename"] as? String ?? "多巴胺排课表备份.json"
            let content = payload["content"] as? String ?? "{}"
            let panel = NSSavePanel()
            panel.nameFieldStringValue = filename
            panel.allowedContentTypes = [.json]
            panel.beginSheetModal(for: window) { [weak self] resp in
                if resp == .OK, let dest = panel.url {
                    do {
                        try content.write(to: dest, atomically: true, encoding: .utf8)
                        self?.reply(requestId: requestId, obj: ["ok": true, "path": dest.path])
                    } catch {
                        self?.reply(requestId: requestId, obj: ["ok": false, "error": error.localizedDescription])
                    }
                } else {
                    self?.reply(requestId: requestId, obj: ["ok": false, "canceled": true])
                }
            }

        case "openJson":
            let panel = NSOpenPanel()
            panel.allowedContentTypes = [.json]
            panel.allowsMultipleSelection = false
            panel.beginSheetModal(for: window) { [weak self] resp in
                if resp == .OK, let src = panel.url,
                   let content = try? String(contentsOf: src, encoding: .utf8) {
                    self?.reply(requestId: requestId, obj: ["ok": true, "content": content])
                } else {
                    self?.reply(requestId: requestId, obj: ["ok": false, "canceled": true])
                }
            }

        case "saveCsv":
            let filename = payload["filename"] as? String ?? "多巴胺排课账本.csv"
            let content = payload["content"] as? String ?? ""
            let panel = NSSavePanel()
            panel.nameFieldStringValue = filename
            panel.allowedContentTypes = [.commaSeparatedText]
            panel.beginSheetModal(for: window) { [weak self] resp in
                if resp == .OK, let dest = panel.url {
                    do {
                        let bomContent = "\u{FEFF}" + content
                        try bomContent.write(to: dest, atomically: true, encoding: .utf8)
                        self?.reply(requestId: requestId, obj: ["ok": true, "path": dest.path])
                    } catch {
                        self?.reply(requestId: requestId, obj: ["ok": false, "error": error.localizedDescription])
                    }
                } else {
                    self?.reply(requestId: requestId, obj: ["ok": false, "canceled": true])
                }
            }

        case "copyText":
            let text = payload["text"] as? String ?? ""
            let pb = NSPasteboard.general
            pb.clearContents()
            let ok = pb.setString(text, forType: .string)
            reply(requestId: requestId, obj: ["ok": ok])

        default:
            reply(requestId: requestId, obj: ["ok": false, "error": "unknown action"])
        }
    }

    private func reply(requestId: String, obj: [String: Any]) {
        guard !requestId.isEmpty,
              let jsonData = try? JSONSerialization.data(withJSONObject: obj),
              let jsonStr = String(data: jsonData, encoding: .utf8) else { return }
        let js = "window.__nativeCallback && window.__nativeCallback(\"\(requestId)\", \(jsonStr));"
        webView.evaluateJavaScript(js)
    }
}

MainActor.assumeIsolated {
    let app = NSApplication.shared
    let delegate = AppDelegate()
    app.delegate = delegate
    app.run()
}
