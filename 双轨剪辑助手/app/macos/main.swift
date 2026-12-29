import Cocoa
import WebKit
import Foundation

class AppDelegate: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKScriptMessageHandler, WKUIDelegate {
    var window: NSWindow!
    var webView: WKWebView!
    var backendProcess: Process?
    var serverPort: Int = 18923
    var isShuttingDown = false

    let appRoot = NSHomeDirectory() + "/Documents/双轨剪辑助手/app"
    let docsRoot = NSHomeDirectory() + "/Documents/双轨剪辑助手"

    func applicationDidFinishLaunching(_ notification: Notification) {
        setupMainMenu()
        createWindow()
        showSplashHTML()
        findFreePort()
        startBackend()
        waitForBackendAndLoad()
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        return true
    }

    func applicationWillTerminate(_ notification: Notification) {
        isShuttingDown = true
        stopBackend()
    }

    func setupMainMenu() {
        let mainMenu = NSMenu()

        // App menu
        let appMenuItem = NSMenuItem()
        mainMenu.addItem(appMenuItem)
        let appMenu = NSMenu()
        appMenu.addItem(withTitle: "关于 双轨剪辑助手", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
        appMenu.addItem(NSMenuItem.separator())
        appMenu.addItem(withTitle: "隐藏 双轨剪辑助手", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        appMenu.addItem(NSMenuItem.separator())
        appMenu.addItem(withTitle: "退出 双轨剪辑助手", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        appMenuItem.submenu = appMenu

        // Edit menu (enables Cmd+C/V/X/A/Z in WKWebView inputs)
        let editMenuItem = NSMenuItem()
        mainMenu.addItem(editMenuItem)
        let editMenu = NSMenu(title: "编辑")
        editMenu.addItem(withTitle: "撤销", action: Selector(("undo:")), keyEquivalent: "z")
        editMenu.addItem(withTitle: "重做", action: Selector(("redo:")), keyEquivalent: "Z")
        editMenu.addItem(NSMenuItem.separator())
        editMenu.addItem(withTitle: "剪切", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        editMenu.addItem(withTitle: "拷贝", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        editMenu.addItem(withTitle: "粘贴", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        editMenu.addItem(withTitle: "全选", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        editMenuItem.submenu = editMenu

        // View menu
        let viewMenuItem = NSMenuItem()
        mainMenu.addItem(viewMenuItem)
        let viewMenu = NSMenu(title: "显示")
        let reloadItem = NSMenuItem(title: "重新加载界面", action: #selector(reloadWebView), keyEquivalent: "r")
        reloadItem.target = self
        viewMenu.addItem(reloadItem)
        viewMenu.addItem(NSMenuItem.separator())
        viewMenu.addItem(withTitle: "进入全屏", action: #selector(NSWindow.toggleFullScreen(_:)), keyEquivalent: "f")
        viewMenuItem.submenu = viewMenu

        // Window menu
        let windowMenuItem = NSMenuItem()
        mainMenu.addItem(windowMenuItem)
        let windowMenu = NSMenu(title: "窗口")
        windowMenu.addItem(withTitle: "最小化", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
        windowMenu.addItem(withTitle: "缩放", action: #selector(NSWindow.performZoom(_:)), keyEquivalent: "")
        windowMenu.addItem(NSMenuItem.separator())
        windowMenu.addItem(withTitle: "关闭窗口", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        windowMenuItem.submenu = windowMenu

        NSApp.mainMenu = mainMenu
    }

    @objc func reloadWebView() {
        if let url = URL(string: "http://127.0.0.1:\(serverPort)/") {
            webView.load(URLRequest(url: url))
        }
    }

    func createWindow() {
        let screenRect = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
        let width = min(1400, screenRect.width * 0.92)
        let height = min(880, screenRect.height * 0.90)
        let x = screenRect.origin.x + (screenRect.width - width) / 2
        let y = screenRect.origin.y + (screenRect.height - height) / 2

        window = NSWindow(
            contentRect: NSRect(x: x, y: y, width: width, height: height),
            styleMask: [.titled, .closable, .miniaturizable, .resizable],
            backing: .buffered,
            defer: false
        )
        window.title = "双轨剪辑助手"
        window.minSize = NSSize(width: 1080, height: 680)
        window.backgroundColor = NSColor(calibratedRed: 0.07, green: 0.08, blue: 0.10, alpha: 1.0)
        window.isReleasedWhenClosed = false

        let config = WKWebViewConfiguration()
        config.mediaTypesRequiringUserActionForPlayback = []
        config.preferences.setValue(true, forKey: "developerExtrasEnabled")
        let contentController = WKUserContentController()
        contentController.add(self, name: "native")
        config.userContentController = contentController

        webView = WKWebView(frame: window.contentView!.bounds, configuration: config)
        webView.autoresizingMask = [.width, .height]
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.setValue(false, forKey: "drawsBackground")

        window.contentView?.addSubview(webView)
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    func showSplashHTML() {
        let html = """
        <!DOCTYPE html>
        <html lang="zh-CN">
        <head>
        <meta charset="utf-8" />
        <style>
          body {
            margin: 0; height: 100vh; display: flex; flex-direction: column;
            align-items: center; justify-content: center;
            background: #111318; color: #e5e7eb;
            font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif;
            user-select: none;
          }
          .logo {
            width: 68px; height: 68px; border-radius: 18px;
            background: linear-gradient(135deg, #3b82f6, #f59e0b);
            display: flex; align-items: center; justify-content: center;
            box-shadow: 0 12px 32px rgba(59,130,246,0.28);
            margin-bottom: 20px; font-size: 30px; font-weight: 700; color: #fff;
          }
          h2 { margin: 0 0 8px 0; font-size: 20px; font-weight: 600; }
          p { margin: 0; font-size: 13px; color: #9ca3af; }
          .spinner {
            margin-top: 22px; width: 26px; height: 26px;
            border: 3px solid rgba(255,255,255,0.12);
            border-top-color: #60a5fa; border-radius: 50%;
            animation: spin 0.8s linear infinite;
          }
          @keyframes spin { to { transform: rotate(360deg); } }
        </style>
        </head>
        <body>
          <div class="logo">双</div>
          <h2>双轨剪辑助手</h2>
          <p>正在启动本地音视频处理引擎...</p>
          <div class="spinner"></div>
        </body>
        </html>
        """
        webView.loadHTMLString(html, baseURL: nil)
    }

    func findFreePort() {
        for port in 18923...18960 {
            let sock = socket(AF_INET, SOCK_STREAM, 0)
            if sock < 0 { continue }
            var addr = sockaddr_in()
            addr.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
            addr.sin_family = sa_family_t(AF_INET)
            addr.sin_port = in_port_t(port).bigEndian
            addr.sin_addr.s_addr = inet_addr("127.0.0.1")
            let bindResult = withUnsafePointer(to: &addr) {
                $0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                    Darwin.bind(sock, $0, socklen_t(MemoryLayout<sockaddr_in>.size))
                }
            }
            close(sock)
            if bindResult == 0 {
                serverPort = port
                return
            }
        }
    }

    func startBackend() {
        let pythonPath = appRoot + "/.venv/bin/python"
        let serverScript = appRoot + "/backend/server.py"
        let logPath = appRoot + "/cache/backend.log"

        let process = Process()
        process.executableURL = URL(fileURLWithPath: pythonPath)
        process.arguments = [serverScript, "--port", "\(serverPort)"]
        process.currentDirectoryURL = URL(fileURLWithPath: appRoot)

        var env = ProcessInfo.processInfo.environment
        env["PATH"] = "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
        env["PYTHONUNBUFFERED"] = "1"
        env["DUALTRACK_DOCS_DIR"] = docsRoot
        process.environment = env

        FileManager.default.createFile(atPath: logPath, contents: nil, attributes: nil)
        if let logHandle = FileHandle(forWritingAtPath: logPath) {
            process.standardOutput = logHandle
            process.standardError = logHandle
        }

        do {
            try process.run()
            backendProcess = process
        } catch {
            DispatchQueue.main.async {
                self.showErrorHTML("无法启动本地后端服务：\(error.localizedDescription)\n请检查 \(pythonPath) 是否存在。")
            }
        }
    }

    func stopBackend() {
        guard let proc = backendProcess, proc.isRunning else { return }
        proc.terminate()
        DispatchQueue.global().asyncAfter(deadline: .now() + 1.5) {
            if proc.isRunning {
                kill(proc.processIdentifier, SIGKILL)
            }
        }
    }

    func waitForBackendAndLoad() {
        let healthURL = URL(string: "http://127.0.0.1:\(serverPort)/api/health")!
        DispatchQueue.global(qos: .userInitiated).async {
            for _ in 0..<80 {
                if self.isShuttingDown { return }
                let semaphore = DispatchSemaphore(value: 0)
                var ready = false
                let task = URLSession.shared.dataTask(with: healthURL) { _, response, _ in
                    if let http = response as? HTTPURLResponse, http.statusCode == 200 {
                        ready = true
                    }
                    semaphore.signal()
                }
                task.resume()
                _ = semaphore.wait(timeout: .now() + 0.5)
                if ready {
                    DispatchQueue.main.async {
                        let url = URL(string: "http://127.0.0.1:\(self.serverPort)/")!
                        self.webView.load(URLRequest(url: url))
                    }
                    return
                }
                Thread.sleep(forTimeInterval: 0.25)
            }
            DispatchQueue.main.async {
                self.showErrorHTML("本地服务启动超时，请查看日志：\(self.appRoot)/cache/backend.log")
            }
        }
    }

    func showErrorHTML(_ message: String) {
        let escaped = message.replacingOccurrences(of: "\n", with: "<br>")
        let html = """
        <!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><style>
        body{background:#111318;color:#fca5a5;font-family:-apple-system,sans-serif;padding:48px;line-height:1.7;}
        </style></head><body><h3>启动异常</h3><p>\(escaped)</p></body></html>
        """
        webView.loadHTMLString(html, baseURL: nil)
    }

    // Native bridge from JS: window.webkit.messageHandlers.native.postMessage({action: ...})
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any],
              let action = body["action"] as? String else { return }

        if action == "pickVideo" {
            DispatchQueue.main.async {
                let panel = NSOpenPanel()
                panel.title = "选择待剪辑的视频文件"
                panel.canChooseFiles = true
                panel.canChooseDirectories = false
                panel.allowsMultipleSelection = false
                if let startDir = body["dir"] as? String, FileManager.default.fileExists(atPath: startDir) {
                    panel.directoryURL = URL(fileURLWithPath: startDir)
                } else {
                    panel.directoryURL = URL(fileURLWithPath: NSHomeDirectory() + "/Downloads")
                }
                panel.allowedFileTypes = ["mp4", "mov", "mkv", "m4v", "webm", "wav", "mp3", "m4a"]
                if panel.runModal() == .OK, let url = panel.url {
                    let pathData = try? JSONSerialization.data(withJSONObject: ["path": url.path], options: [])
                    let jsonStr = String(data: pathData ?? Data(), encoding: .utf8) ?? "{}"
                    self.webView.evaluateJavaScript("window.onNativeVideoPicked && window.onNativeVideoPicked(\(jsonStr));", completionHandler: nil)
                }
            }
        } else if action == "pickTranscript" {
            DispatchQueue.main.async {
                let panel = NSOpenPanel()
                panel.title = "选择腾讯会议逐字稿（.md / .txt / .srt）"
                panel.canChooseFiles = true
                panel.canChooseDirectories = false
                panel.allowsMultipleSelection = false
                let dlDir = NSHomeDirectory() + "/Downloads"
                if FileManager.default.fileExists(atPath: dlDir) {
                    panel.directoryURL = URL(fileURLWithPath: dlDir)
                } else {
                    panel.directoryURL = URL(fileURLWithPath: self.docsRoot + "/01-放入待剪视频")
                }
                panel.allowedFileTypes = ["md", "txt", "srt"]
                if panel.runModal() == .OK, let url = panel.url {
                    let pathData = try? JSONSerialization.data(withJSONObject: ["path": url.path], options: [])
                    let jsonStr = String(data: pathData ?? Data(), encoding: .utf8) ?? "{}"
                    self.webView.evaluateJavaScript("window.onNativeTranscriptPicked && window.onNativeTranscriptPicked(\(jsonStr));", completionHandler: nil)
                }
            }
        } else if action == "openPath" {
            if let path = body["path"] as? String {
                DispatchQueue.main.async {
                    let url = URL(fileURLWithPath: path)
                    var isDir: ObjCBool = false
                    if FileManager.default.fileExists(atPath: path, isDirectory: &isDir) {
                        if isDir.boolValue {
                            NSWorkspace.shared.open(url)
                        } else {
                            NSWorkspace.shared.activateFileViewerSelecting([url])
                        }
                    }
                }
            }
        }
    }

    // Support JS alert/confirm in WKWebView
    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let alert = NSAlert()
        alert.messageText = "双轨剪辑助手"
        alert.informativeText = message
        alert.addButton(withTitle: "好的")
        alert.runModal()
        completionHandler()
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let alert = NSAlert()
        alert.messageText = "双轨剪辑助手"
        alert.informativeText = message
        alert.addButton(withTitle: "确定")
        alert.addButton(withTitle: "取消")
        let response = alert.runModal()
        completionHandler(response == .alertFirstButtonReturn)
    }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
