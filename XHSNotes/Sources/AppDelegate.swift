import AppKit
import WebKit
import PDFKit
import UniformTypeIdentifiers

// MARK: - Custom WKWebView supporting native Cmd+V image interception & drag-drop

final class NotesWebView: WKWebView {
    var onClipboardPasteRequest: (() -> Bool)?

    override func performKeyEquivalent(with event: NSEvent) -> Bool {
        let flags = event.modifierFlags.intersection(.deviceIndependentFlagsMask)
        if flags == .command, event.charactersIgnoringModifiers?.lowercased() == "v" {
            if let handler = onClipboardPasteRequest, handler() {
                return true
            }
        }
        return super.performKeyEquivalent(with: event)
    }
}

// MARK: - Local Bundle & Images Custom Scheme Handler (Zero file:// CORS issues)

final class AppSchemeHandler: NSObject, WKURLSchemeHandler {
    let webRoot: URL
    let imagesRoot: URL

    init(webRoot: URL, imagesRoot: URL) {
        self.webRoot = webRoot
        self.imagesRoot = imagesRoot
    }

    func webView(_ webView: WKWebView, start urlSchemeTask: WKURLSchemeTask) {
        guard let url = urlSchemeTask.request.url else {
            urlSchemeTask.didFailWithError(NSError(domain: "XHSNotes", code: 400))
            return
        }

        let host = url.host ?? ""
        let relPath = url.path.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        let fileURL: URL

        if host == "images" {
            fileURL = imagesRoot.appendingPathComponent(relPath)
        } else {
            let safePath = relPath.isEmpty ? "index.html" : relPath
            fileURL = webRoot.appendingPathComponent(safePath)
        }

        guard let data = try? Data(contentsOf: fileURL) else {
            let resp = HTTPURLResponse(url: url, statusCode: 404, httpVersion: "HTTP/1.1", headerFields: nil)!
            urlSchemeTask.didReceive(resp)
            urlSchemeTask.didFinish()
            return
        }

        let mime = mimeType(for: fileURL.pathExtension.lowercased())
        let resp = HTTPURLResponse(
            url: url,
            statusCode: 200,
            httpVersion: "HTTP/1.1",
            headerFields: [
                "Content-Type": mime,
                "Content-Length": "\(data.count)",
                "Cache-Control": "no-cache"
            ]
        )!
        urlSchemeTask.didReceive(resp)
        urlSchemeTask.didReceive(data)
        urlSchemeTask.didFinish()
    }

    func webView(_ webView: WKWebView, stop urlSchemeTask: WKURLSchemeTask) {}

    private func mimeType(for ext: String) -> String {
        switch ext {
        case "html": return "text/html; charset=utf-8"
        case "css":  return "text/css; charset=utf-8"
        case "js":   return "application/javascript; charset=utf-8"
        case "json": return "application/json; charset=utf-8"
        case "png":  return "image/png"
        case "jpg", "jpeg": return "image/jpeg"
        case "webp": return "image/webp"
        case "gif":  return "image/gif"
        case "svg":  return "image/svg+xml"
        default:     return "application/octet-stream"
        }
    }
}

// MARK: - Offscreen Screen-Accurate Snapshot Exporter (100% identical typography to preview & iPhone screenshot)

final class SliceExporter: NSObject, WKNavigationDelegate {
    private var offscreenWindow: NSWindow?
    private var offscreenWebView: WKWebView?
    private var completion: ((Result<[URL], Error>) -> Void)?
    private var slices: [[String: Double]] = []
    private var targetWidth: Int = 1080
    private var outputDir: URL?
    private var baseFilename: String = "红书备忘录"
    private var copyToClipboard: Bool = false
    private var clipboardBatchDir: URL?
    private var savedURLs: [URL] = []
    private var clipboardPNGDataFirst: Data?

    private let cardW: CGFloat = 364.0
    private let defaultCardH: CGFloat = 364.0 * 4.0 / 3.0 // 485.3333pt

    func export(
        html: String,
        schemeHandler: AppSchemeHandler,
        slices: [[String: Double]],
        targetWidth: Int,
        outputDir: URL?,
        clipboardBatchDir: URL?,
        baseFilename: String,
        copyToClipboard: Bool,
        completion: @escaping (Result<[URL], Error>) -> Void
    ) {
        self.slices = slices
        self.targetWidth = max(720, min(2160, targetWidth))
        self.outputDir = outputDir
        self.clipboardBatchDir = clipboardBatchDir
        self.baseFilename = baseFilename
        self.copyToClipboard = copyToClipboard
        self.completion = completion
        self.savedURLs = []
        self.clipboardPNGDataFirst = nil

        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(schemeHandler, forURLScheme: "xhsnotes")

        let maxCardH = slices.reduce(defaultCardH) { acc, item in
            let ch = CGFloat(item["cardHeight"] ?? Double(defaultCardH))
            return max(acc, ch)
        }
        let winH = max(ceil(maxCardH) + 8, 500)

        let winRect = NSRect(x: -20000, y: -20000, width: cardW, height: winH)
        let win = NSWindow(
            contentRect: winRect,
            styleMask: [.borderless],
            backing: .buffered,
            defer: false
        )
        win.backgroundColor = .white
        win.isOpaque = true
        win.isReleasedWhenClosed = false
        win.ignoresMouseEvents = true

        let wv = WKWebView(frame: NSRect(x: 0, y: 0, width: cardW, height: winH), configuration: config)
        wv.navigationDelegate = self
        win.contentView = wv
        win.orderBack(nil)

        self.offscreenWindow = win
        self.offscreenWebView = wv

        wv.loadHTMLString(html, baseURL: URL(string: "xhsnotes://app/")!)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        let js = """
        (async () => {
            if (document.fonts && document.fonts.ready) { await document.fonts.ready; }
            const imgs = Array.from(document.images);
            await Promise.all(imgs.map(img => img.complete ? Promise.resolve() : new Promise(r => { img.onload = r; img.onerror = r; })));
            await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
            return true;
        })();
        """
        webView.evaluateJavaScript(js) { [weak self] _, _ in
            guard let self = self else { return }
            self.captureSlice(at: 0)
        }
    }

    private func captureSlice(at index: Int) {
        guard let webView = offscreenWebView else { return }
        if index >= slices.count {
            if copyToClipboard {
                writeCapturedImagesToClipboard()
            }
            finish(.success(savedURLs))
            return
        }

        let slice = slices[index]
        let sliceCardH = max(80.0, slice["cardHeight"] ?? Double(defaultCardH))
        let sliceY = slice["y"] ?? 0
        let padTop = slice["padTop"] ?? 0
        let padBottom = slice["padBottom"] ?? 0
        let maxContentH = max(1, sliceCardH - padTop - padBottom)
        let contentH = min(maxContentH, slice["contentHeight"] ?? maxContentH)
        let pixelH = max(100, Int(round(Double(targetWidth) * sliceCardH / Double(cardW))))

        let moveJS = """
        (async () => {
            window.__setSlice(\(sliceY), \(contentH), \(padTop), \(sliceCardH));
            await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
            return true;
        })();
        """

        webView.evaluateJavaScript(moveJS) { [weak self] _, _ in
            guard let self = self else { return }
            let backing = self.offscreenWindow?.backingScaleFactor ?? NSScreen.main?.backingScaleFactor ?? 2.0
            let snapCfg = WKSnapshotConfiguration()
            snapCfg.rect = CGRect(x: 0, y: 0, width: self.cardW, height: CGFloat(sliceCardH))
            snapCfg.afterScreenUpdates = true
            // Request exact native screen-composited pixels matching preview font smoothing
            snapCfg.snapshotWidth = NSNumber(value: Double(self.targetWidth) / Double(backing))

            webView.takeSnapshot(with: snapCfg) { [weak self] image, error in
                guard let self = self else { return }
                if let error = error {
                    self.finish(.failure(error))
                    return
                }
                guard let nsImage = image,
                      let pngData = self.encodeExactPNG(from: nsImage, pixelW: self.targetWidth, pixelH: pixelH) else {
                    self.finish(.failure(NSError(domain: "XHSNotes", code: 102, userInfo: [NSLocalizedDescriptionKey: "截图编码失败"])))
                    return
                }

                if index == 0 {
                    self.clipboardPNGDataFirst = pngData
                }

                let targetDir = self.outputDir ?? self.clipboardBatchDir
                if let dir = targetDir {
                    let cleanBase = self.sanitizeFilename(self.baseFilename)
                    let fileName = String(format: "%@_%02d.png", cleanBase, index + 1)
                    let fileURL = dir.appendingPathComponent(fileName)
                    do {
                        try pngData.write(to: fileURL)
                        self.savedURLs.append(fileURL)
                    } catch {
                        self.finish(.failure(error))
                        return
                    }
                }

                self.captureSlice(at: index + 1)
            }
        }
    }

    /// Writes 1 or multiple exported PNG files to macOS pasteboard so WeChat Cmd+V pastes all of them at once.
    private func writeCapturedImagesToClipboard() {
        let pb = NSPasteboard.general
        pb.clearContents()

        if savedURLs.count == 1, let firstURL = savedURLs.first {
            // Single image: provide both fileURL and PNG data on one pasteboard item for max compatibility (WeChat, Finder, Notes)
            let item = NSPasteboardItem()
            item.setString(firstURL.absoluteString, forType: .fileURL)
            if let png = clipboardPNGDataFirst {
                item.setData(png, forType: .png)
            }
            pb.writeObjects([item])
        } else if savedURLs.count > 1 {
            // Multiple images: write file URLs as NSPasteboardWriting array so WeChat Mac pastes all N images in order!
            let urls = savedURLs.map { $0 as NSURL }
            pb.writeObjects(urls)
        } else if let png = clipboardPNGDataFirst {
            pb.setData(png, forType: .png)
            if let img = NSImage(data: png) {
                pb.writeObjects([img])
            }
        }
    }

    private func encodeExactPNG(from image: NSImage, pixelW: Int, pixelH: Int) -> Data? {
        guard let rep = NSBitmapImageRep(
            bitmapDataPlanes: nil,
            pixelsWide: pixelW,
            pixelsHigh: pixelH,
            bitsPerSample: 8,
            samplesPerPixel: 4,
            hasAlpha: true,
            isPlanar: false,
            colorSpaceName: .calibratedRGB,
            bytesPerRow: 0,
            bitsPerPixel: 0
        ) else { return nil }
        rep.size = NSSize(width: pixelW, height: pixelH)

        NSGraphicsContext.saveGraphicsState()
        guard let ctx = NSGraphicsContext(bitmapImageRep: rep) else { return nil }
        NSGraphicsContext.current = ctx
        ctx.imageInterpolation = .high
        NSColor.white.setFill()
        NSRect(x: 0, y: 0, width: pixelW, height: pixelH).fill()
        image.draw(
            in: NSRect(x: 0, y: 0, width: pixelW, height: pixelH),
            from: NSRect(origin: .zero, size: image.size),
            operation: .sourceOver,
            fraction: 1.0
        )
        NSGraphicsContext.restoreGraphicsState()

        return rep.representation(using: .png, properties: [:])
    }

    private func sanitizeFilename(_ raw: String) -> String {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        let invalid = CharacterSet(charactersIn: "/:\\?%*|\"<>")
        let cleaned = trimmed.components(separatedBy: invalid).joined(separator: "_")
        return cleaned.isEmpty ? "红书备忘录" : String(cleaned.prefix(40))
    }

    private func finish(_ result: Result<[URL], Error>) {
        offscreenWindow?.orderOut(nil)
        offscreenWindow?.contentView = nil
        offscreenWindow = nil
        offscreenWebView = nil
        let cb = completion
        completion = nil
        cb?(result)
    }
}

// MARK: - Main Application Delegate

@main
final class AppDelegate: NSObject, NSApplicationDelegate, WKScriptMessageHandler, WKNavigationDelegate, NSWindowDelegate {
    private var window: NSWindow!
    private var webView: NotesWebView!
    private var activeExporter: SliceExporter?
    private var schemeHandler: AppSchemeHandler!

    private lazy var appSupportDir: URL = {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first!
        let dir = base.appendingPathComponent("XHSNotes", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir
    }()

    private lazy var imagesDir: URL = {
        let dir = appSupportDir.appendingPathComponent("images", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir
    }()

    private lazy var stateFileURL: URL = {
        appSupportDir.appendingPathComponent("data.json")
    }()

    static func main() {
        let app = NSApplication.shared
        let delegate = AppDelegate()
        app.delegate = delegate
        app.setActivationPolicy(.regular)
        app.run()
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        setupMainMenu()
        setupWindow()
        loadWebUI()
        NSApp.activate(ignoringOtherApps: true)
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        return true
    }

    private func setupWindow() {
        let defaultFrame = NSRect(x: 0, y: 0, width: 1260, height: 860)
        window = NSWindow(
            contentRect: defaultFrame,
            styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
            backing: .buffered,
            defer: false
        )
        window.title = "红书备忘录"
        window.titleVisibility = .hidden
        window.titlebarAppearsTransparent = true
        window.isMovableByWindowBackground = false
        window.minSize = NSSize(width: 920, height: 680)
        window.backgroundColor = NSColor(calibratedWhite: 0.96, alpha: 1.0)
        window.delegate = self
        window.setFrameAutosaveName("XHSNotesMainWindow")
        if !window.setFrameUsingName("XHSNotesMainWindow") {
            window.center()
        }

        let webDir = Bundle.main.resourceURL!.appendingPathComponent("web", isDirectory: true)
        schemeHandler = AppSchemeHandler(webRoot: webDir, imagesRoot: imagesDir)

        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(schemeHandler, forURLScheme: "xhsnotes")
        config.preferences.setValue(true, forKey: "developerExtrasEnabled")
        let ucc = WKUserContentController()
        ucc.add(self, name: "native")
        config.userContentController = ucc

        webView = NotesWebView(frame: window.contentView!.bounds, configuration: config)
        webView.autoresizingMask = [.width, .height]
        webView.navigationDelegate = self
        webView.onClipboardPasteRequest = { [weak self] in
            return self?.handleNativePasteIfImage() ?? false
        }

        window.contentView?.addSubview(webView)
        window.makeKeyAndOrderFront(nil)
    }

    private func loadWebUI() {
        webView.load(URLRequest(url: URL(string: "xhsnotes://app/index.html")!))
    }

    // MARK: - Native Menu Bar

    private func setupMainMenu() {
        let mainMenu = NSMenu()

        // App menu
        let appMenuItem = NSMenuItem()
        mainMenu.addItem(appMenuItem)
        let appMenu = NSMenu()
        appMenu.addItem(withTitle: "关于红书备忘录", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
        appMenu.addItem(.separator())
        appMenu.addItem(withTitle: "隐藏红书备忘录", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        let hideOthers = appMenu.addItem(withTitle: "隐藏其他", action: #selector(NSApplication.hideOtherApplications(_:)), keyEquivalent: "h")
        hideOthers.keyEquivalentModifierMask = [.command, .option]
        appMenu.addItem(.separator())
        appMenu.addItem(withTitle: "重新启动红书备忘录", action: #selector(menuRestartApp), keyEquivalent: "r")
        appMenu.addItem(withTitle: "退出红书备忘录", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        appMenuItem.submenu = appMenu

        // File menu
        let fileMenuItem = NSMenuItem()
        mainMenu.addItem(fileMenuItem)
        let fileMenu = NSMenu(title: "文件")
        fileMenu.addItem(withTitle: "新建备忘录", action: #selector(menuNewNote), keyEquivalent: "n")
        fileMenu.addItem(withTitle: "插入图片…", action: #selector(menuInsertImage), keyEquivalent: "i").keyEquivalentModifierMask = [.command, .shift]
        fileMenu.addItem(.separator())
        fileMenu.addItem(withTitle: "3:4 小红书切图导出…", action: #selector(menuOpenExport), keyEquivalent: "e")
        fileMenuItem.submenu = fileMenu

        // Edit menu (standard Cocoa responder actions for seamless editing & IME)
        let editMenuItem = NSMenuItem()
        mainMenu.addItem(editMenuItem)
        let editMenu = NSMenu(title: "编辑")
        editMenu.addItem(withTitle: "撤销", action: #selector(menuUndo), keyEquivalent: "z")
        let redoItem = editMenu.addItem(withTitle: "重做", action: #selector(menuRedo), keyEquivalent: "Z")
        redoItem.keyEquivalentModifierMask = [.command, .shift]
        editMenu.addItem(.separator())
        editMenu.addItem(withTitle: "剪切", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        editMenu.addItem(withTitle: "拷贝", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        editMenu.addItem(withTitle: "粘贴", action: #selector(menuPaste), keyEquivalent: "v")
        editMenu.addItem(withTitle: "全选", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        editMenuItem.submenu = editMenu

        // View menu
        let viewMenuItem = NSMenuItem()
        mainMenu.addItem(viewMenuItem)
        let viewMenu = NSMenu(title: "视图")
        viewMenu.addItem(withTitle: "切换文件夹与列表栏", action: #selector(menuToggleLeftPane), keyEquivalent: "1")
        viewMenu.addItem(withTitle: "切换附件与 Emoji 栏", action: #selector(menuToggleRightPane), keyEquivalent: "2")
        viewMenu.addItem(withTitle: "切换 3:4 分页参考线", action: #selector(menuToggleGuides), keyEquivalent: "g")
        viewMenuItem.submenu = viewMenu

        // Window menu
        let winMenuItem = NSMenuItem()
        mainMenu.addItem(winMenuItem)
        let winMenu = NSMenu(title: "窗口")
        winMenu.addItem(withTitle: "最小化", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
        winMenu.addItem(withTitle: "缩放", action: #selector(NSWindow.performZoom(_:)), keyEquivalent: "")
        winMenuItem.submenu = winMenu

        NSApp.mainMenu = mainMenu
    }

    @objc private func menuNewNote() { dispatchToJS("menu:new-note", payload: [:]) }
    @objc private func menuInsertImage() { pickLocalImages(callbackId: nil) }
    @objc private func menuOpenExport() { dispatchToJS("menu:open-export", payload: [:]) }
    @objc private func menuUndo() { dispatchToJS("menu:undo", payload: [:]) }
    @objc private func menuRedo() { dispatchToJS("menu:redo", payload: [:]) }
    @objc private func menuToggleLeftPane() { dispatchToJS("menu:toggle-left", payload: [:]) }
    @objc private func menuToggleRightPane() { dispatchToJS("menu:toggle-right", payload: [:]) }
    @objc private func menuToggleGuides() { dispatchToJS("menu:toggle-guides", payload: [:]) }

    @objc private func menuRestartApp() {
        // Flush any pending unsaved note edits before restarting
        webView.evaluateJavaScript("window.__flushSaveNow && window.__flushSaveNow();") { [weak self] _, _ in
            guard let self = self else { return }
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.15) {
                self.relaunchApplication()
            }
        }
    }

    private func relaunchApplication() {
        let bundlePath = Bundle.main.bundlePath
        let task = Process()
        task.executableURL = URL(fileURLWithPath: "/bin/zsh")
        task.arguments = ["-c", "sleep 0.35; open \"$1\"", "--", bundlePath]
        try? task.run()
        NSApp.terminate(nil)
    }

    private func activateWeChatIfAvailable() -> Bool {
        let ws = NSWorkspace.shared
        var appURL = ws.urlForApplication(withBundleIdentifier: "com.tencent.xinWeChat")
        if appURL == nil {
            for candidate in ["/Applications/WeChat.app", "/Applications/微信.app"] {
                if FileManager.default.fileExists(atPath: candidate) {
                    appURL = URL(fileURLWithPath: candidate)
                    break
                }
            }
        }
        guard let targetURL = appURL else { return false }
        let config = NSWorkspace.OpenConfiguration()
        config.activates = true
        ws.openApplication(at: targetURL, configuration: config, completionHandler: nil)
        return true
    }

    @objc private func menuPaste() {
        if !handleNativePasteIfImage() {
            NSApp.sendAction(#selector(NSText.paste(_:)), to: nil, from: self)
        }
    }

    // MARK: - Native Clipboard Image Capture (Cmd+V)

    private func handleNativePasteIfImage() -> Bool {
        let pb = NSPasteboard.general

        // 1. Check copied image file URLs (e.g., Cmd+C on an image in Finder)
        if let urls = pb.readObjects(forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true]) as? [URL] {
            var imported: [[String: Any]] = []
            for url in urls {
                if let saved = importImageFile(from: url) {
                    imported.append(saved)
                }
            }
            if !imported.isEmpty {
                dispatchToJS("native:insert-images", payload: ["images": imported])
                return true
            }
        }

        // 2. Check direct image data (e.g., macOS Screenshot, WeChat copy, NotePro-Next copy, browser Copy Image)
        if let image = NSImage(pasteboard: pb) {
            // Avoid intercepting when clipboard primarily holds rich/plain text without real image payload
            let hasExplicitImageType = pb.types?.contains(where: {
                $0 == .png || $0 == .tiff || $0 == NSPasteboard.PasteboardType("public.jpeg") || $0 == NSPasteboard.PasteboardType("public.heic")
            }) ?? false
            if hasExplicitImageType, let saved = saveNSImage(image) {
                dispatchToJS("native:insert-images", payload: ["images": [saved]])
                return true
            }
        }

        return false
    }

    private func importImageFile(from url: URL) -> [String: Any]? {
        let ext = url.pathExtension.lowercased()
        let allowed = Set(["png", "jpg", "jpeg", "webp", "heic", "gif", "bmp", "tiff", "tif"])
        guard allowed.contains(ext), let img = NSImage(contentsOf: url) else { return nil }
        return saveNSImage(img)
    }

    private func saveNSImage(_ image: NSImage) -> [String: Any]? {
        guard let tiff = image.tiffRepresentation,
              let bitmap = NSBitmapImageRep(data: tiff) else { return nil }
        let width = bitmap.pixelsWide
        let height = bitmap.pixelsHigh
        guard width > 0 && height > 0 else { return nil }

        guard let pngData = bitmap.representation(using: .png, properties: [:]) else { return nil }
        let id = UUID().uuidString.lowercased()
        let destURL = imagesDir.appendingPathComponent("\(id).png")
        do {
            try pngData.write(to: destURL)
            let logicalW = image.size.width > 0 ? Int(round(image.size.width)) : width
            let logicalH = image.size.height > 0 ? Int(round(image.size.height)) : height
            return [
                "id": id,
                "src": "xhsnotes://images/\(id).png",
                "width": width,
                "height": height,
                "logicalWidth": logicalW,
                "logicalHeight": logicalH
            ]
        } catch {
            return nil
        }
    }

    private func saveBase64Image(_ dataURL: String) -> [String: Any]? {
        guard let commaIdx = dataURL.firstIndex(of: ",") else { return nil }
        let b64 = String(dataURL[dataURL.index(after: commaIdx)...])
        guard let raw = Data(base64Encoded: b64, options: .ignoreUnknownCharacters),
              let img = NSImage(data: raw) else { return nil }
        return saveNSImage(img)
    }

    // MARK: - JS Bridge (`window.webkit.messageHandlers.native.postMessage`)

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any],
              let action = body["action"] as? String else { return }
        let callbackId = body["callbackId"] as? String
        let payload = body["payload"] as? [String: Any] ?? [:]

        switch action {
        case "loadState":
            if let data = try? Data(contentsOf: stateFileURL),
               let jsonStr = String(data: data, encoding: .utf8) {
                resolveCallback(callbackId, result: ["ok": true, "raw": jsonStr])
            } else {
                resolveCallback(callbackId, result: ["ok": true, "raw": NSNull()])
            }

        case "saveState":
            if let raw = payload["raw"] as? String, let data = raw.data(using: .utf8) {
                do {
                    try data.write(to: stateFileURL, options: .atomic)
                    resolveCallback(callbackId, result: ["ok": true])
                } catch {
                    resolveCallback(callbackId, result: ["ok": false, "error": error.localizedDescription])
                }
            }

        case "pasteClipboardImage":
            let handled = handleNativePasteIfImage()
            resolveCallback(callbackId, result: ["ok": handled])

        case "saveDroppedImage":
            if let dataURL = payload["dataURL"] as? String, let saved = saveBase64Image(dataURL) {
                resolveCallback(callbackId, result: ["ok": true, "image": saved])
            } else {
                resolveCallback(callbackId, result: ["ok": false])
            }

        case "pickLocalImages":
            pickLocalImages(callbackId: callbackId)

        case "exportSlices":
            handleExportSlices(payload: payload, callbackId: callbackId)

        default:
            resolveCallback(callbackId, result: ["ok": false, "error": "Unknown action: \(action)"])
        }
    }

    private func pickLocalImages(callbackId: String?) {
        let panel = NSOpenPanel()
        panel.title = "选择要插入的图片"
        panel.canChooseFiles = true
        panel.canChooseDirectories = false
        panel.allowsMultipleSelection = true
        panel.allowedContentTypes = [.image]
        panel.beginSheetModal(for: window) { [weak self] resp in
            guard let self = self else { return }
            guard resp == .OK else {
                self.resolveCallback(callbackId, result: ["ok": false, "cancelled": true])
                return
            }
            let saved = panel.urls.compactMap { self.importImageFile(from: $0) }
            if let cb = callbackId {
                self.resolveCallback(cb, result: ["ok": true, "images": saved])
            } else if !saved.isEmpty {
                self.dispatchToJS("native:insert-images", payload: ["images": saved])
            }
        }
    }

    private func handleExportSlices(payload: [String: Any], callbackId: String?) {
        guard let html = payload["html"] as? String,
              let slices = payload["slices"] as? [[String: Double]],
              !slices.isEmpty else {
            resolveCallback(callbackId, result: ["ok": false, "error": "没有可导出的页面"])
            return
        }
        let targetWidth = (payload["targetWidth"] as? Int) ?? 1080
        let title = (payload["title"] as? String) ?? "红书备忘录"
        let mode = (payload["mode"] as? String) ?? "folder"

        if mode == "clipboard" {
            let openWeChat = (payload["openWeChat"] as? Bool) ?? true
            let batchDir = prepareClipboardBatchDir()
            runExport(html: html, slices: slices, targetWidth: targetWidth, outputDir: nil, clipboardBatchDir: batchDir, title: title, copyToClipboard: true, openWeChat: openWeChat, callbackId: callbackId)
            return
        }

        let panel = NSOpenPanel()
        panel.title = "选择 3:4 图片保存位置"
        panel.prompt = "导出到这里"
        panel.canChooseFiles = false
        panel.canChooseDirectories = true
        panel.canCreateDirectories = true
        panel.allowsMultipleSelection = false
        panel.beginSheetModal(for: window) { [weak self] resp in
            guard let self = self else { return }
            guard resp == .OK, let dirURL = panel.url else {
                self.resolveCallback(callbackId, result: ["ok": false, "cancelled": true])
                return
            }
            // Create a subfolder if exporting multiple images to keep user's folder clean
            let targetDir: URL
            if slices.count > 1 {
                let df = DateFormatter()
                df.dateFormat = "MMdd_HHmmss"
                let safeTitle = title.trimmingCharacters(in: .whitespacesAndNewlines)
                    .components(separatedBy: CharacterSet(charactersIn: "/:\\?%*|\"<>"))
                    .joined(separator: "_")
                let folderName = "\(safeTitle.isEmpty ? "红书笔记" : String(safeTitle.prefix(24)))_\(df.string(from: Date()))"
                targetDir = dirURL.appendingPathComponent(folderName, isDirectory: true)
                try? FileManager.default.createDirectory(at: targetDir, withIntermediateDirectories: true)
            } else {
                targetDir = dirURL
            }
            self.runExport(html: html, slices: slices, targetWidth: targetWidth, outputDir: targetDir, clipboardBatchDir: nil, title: title, copyToClipboard: false, openWeChat: false, callbackId: callbackId)
        }
    }

    private func prepareClipboardBatchDir() -> URL {
        let root = appSupportDir.appendingPathComponent("clipboard_cache", isDirectory: true)
        try? FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        // Clean up older batches keeping the latest 5 batches so WeChat can always finish reading pasted images
        if let entries = try? FileManager.default.contentsOfDirectory(at: root, includingPropertiesForKeys: [.creationDateKey], options: [.skipsHiddenFiles]) {
            let sorted = entries.sorted { $0.lastPathComponent > $1.lastPathComponent }
            if sorted.count > 5 {
                for old in sorted.dropFirst(5) {
                    try? FileManager.default.removeItem(at: old)
                }
            }
        }
        let batchName = String(format: "batch_%013.0f", Date().timeIntervalSince1970 * 1000)
        let batchDir = root.appendingPathComponent(batchName, isDirectory: true)
        try? FileManager.default.createDirectory(at: batchDir, withIntermediateDirectories: true)
        return batchDir
    }

    private func runExport(
        html: String,
        slices: [[String: Double]],
        targetWidth: Int,
        outputDir: URL?,
        clipboardBatchDir: URL?,
        title: String,
        copyToClipboard: Bool,
        openWeChat: Bool,
        callbackId: String?
    ) {
        let exporter = SliceExporter()
        self.activeExporter = exporter
        exporter.export(
            html: html,
            schemeHandler: schemeHandler,
            slices: slices,
            targetWidth: targetWidth,
            outputDir: outputDir,
            clipboardBatchDir: clipboardBatchDir,
            baseFilename: title,
            copyToClipboard: copyToClipboard
        ) { [weak self] res in
            guard let self = self else { return }
            self.activeExporter = nil
            switch res {
            case .success(let urls):
                if !copyToClipboard, let first = urls.first {
                    NSWorkspace.shared.activateFileViewerSelecting(urls)
                    self.resolveCallback(callbackId, result: [
                        "ok": true,
                        "count": urls.count,
                        "dir": first.deletingLastPathComponent().path
                    ])
                } else {
                    let openedWeChat = (copyToClipboard && openWeChat) ? self.activateWeChatIfAvailable() : false
                    self.resolveCallback(callbackId, result: [
                        "ok": true,
                        "count": slices.count,
                        "copied": copyToClipboard,
                        "openedWeChat": openedWeChat
                    ])
                }
            case .failure(let err):
                self.resolveCallback(callbackId, result: ["ok": false, "error": err.localizedDescription])
            }
        }
    }

    private func resolveCallback(_ callbackId: String?, result: [String: Any]) {
        guard let cbId = callbackId else { return }
        guard let data = try? JSONSerialization.data(withJSONObject: result),
              let json = String(data: data, encoding: .utf8) else { return }
        let js = "window.__nativeResolve && window.__nativeResolve(\(jsonStringLiteral(cbId)), \(json));"
        DispatchQueue.main.async {
            self.webView.evaluateJavaScript(js, completionHandler: nil)
        }
    }

    private func dispatchToJS(_ event: String, payload: [String: Any]) {
        guard let data = try? JSONSerialization.data(withJSONObject: payload),
              let json = String(data: data, encoding: .utf8) else { return }
        let js = "window.__nativeEvent && window.__nativeEvent(\(jsonStringLiteral(event)), \(json));"
        DispatchQueue.main.async {
            self.webView.evaluateJavaScript(js, completionHandler: nil)
        }
    }

    private func jsonStringLiteral(_ str: String) -> String {
        guard let data = try? JSONSerialization.data(withJSONObject: [str]),
              let arr = String(data: data, encoding: .utf8),
              arr.count >= 2 else { return "\"\"" }
        return String(arr.dropFirst().dropLast())
    }
}
