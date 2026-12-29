import AppKit
import Foundation

let projectDir = "/Users/apple/Documents/VideoTranscript"
let port = 18765
let baseURLString = "http://127.0.0.1:\(port)"
let healthURL = URL(string: "\(baseURLString)/api/health")!
let appURL = URL(string: baseURLString)!

func isServerHealthy(timeout: TimeInterval = 0.8) -> Bool {
    let sem = DispatchSemaphore(value: 0)
    var ok = false
    var req = URLRequest(url: healthURL)
    req.timeoutInterval = timeout
    req.cachePolicy = .reloadIgnoringLocalAndRemoteCacheData

    let task = URLSession.shared.dataTask(with: req) { _, resp, err in
        if err == nil, let http = resp as? HTTPURLResponse, http.statusCode == 200 {
            ok = true
        }
        sem.signal()
    }
    task.resume()
    _ = sem.wait(timeout: .now() + timeout + 0.3)
    return ok
}

func startBackendServer() -> String? {
    let uvicornPath = "\(projectDir)/.venv/bin/uvicorn"
    let logDir = "\(projectDir)/logs"
    let logPath = "\(logDir)/server.log"

    let fm = FileManager.default
    if !fm.fileExists(atPath: uvicornPath) {
        return "找不到后端运行环境：\(uvicornPath)"
    }
    try? fm.createDirectory(atPath: logDir, withIntermediateDirectories: true)

    let cmd = "export PATH=\"/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$PATH\"; cd \"\(projectDir)\" && nohup \"\(uvicornPath)\" backend.main:app --host 127.0.0.1 --port \(port) > \"\(logPath)\" 2>&1 < /dev/null &"
    let proc = Process()
    proc.executableURL = URL(fileURLWithPath: "/bin/zsh")
    proc.arguments = ["-c", cmd]
    do {
        try proc.run()
        proc.waitUntilExit()
        return nil
    } catch {
        return "启动后台服务进程失败：\(error.localizedDescription)"
    }
}

func openBrowser() {
    let config = NSWorkspace.OpenConfiguration()
    config.activates = true
    let sem = DispatchSemaphore(value: 0)
    NSWorkspace.shared.open(appURL, configuration: config) { _, _ in
        sem.signal()
    }
    _ = sem.wait(timeout: .now() + 3.0)
}

func showError(_ message: String) {
    let app = NSApplication.shared
    app.setActivationPolicy(.regular)
    app.activate(ignoringOtherApps: true)
    let alert = NSAlert()
    alert.messageText = "视频转文字启动失败"
    alert.informativeText = message
    alert.alertStyle = .warning
    alert.addButton(withTitle: "好")
    alert.runModal()
}

if isServerHealthy() {
    openBrowser()
    exit(0)
}

if let errMsg = startBackendServer() {
    showError(errMsg)
    exit(1)
}

var ready = false
for _ in 0..<45 {
    Thread.sleep(forTimeInterval: 0.25)
    if isServerHealthy(timeout: 0.6) {
        ready = true
        break
    }
}

if ready {
    openBrowser()
    exit(0)
} else {
    showError("本地服务在 10 秒内未能响应，请检查日志文件：\n\(projectDir)/logs/server.log")
    exit(1)
}
