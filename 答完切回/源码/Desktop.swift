import Cocoa
import IOKit.pwr_mgt

let douyinID = "com.bytedance.douyin.desktop"
let aiIDs = ["com.openai.codex", "com.openai.chat"]
var foreground: NSRunningApplication? { NSWorkspace.shared.frontmostApplication }

func attribute(_ element: AXUIElement, _ key: String) -> CFTypeRef? {
    var result: CFTypeRef?
    guard AXUIElementCopyAttributeValue(element, key as CFString, &result) == .success else { return nil }
    return result
}

func axElement(_ element: AXUIElement, _ key: String) -> AXUIElement? {
    guard let raw = attribute(element,key), CFGetTypeID(raw) == AXUIElementGetTypeID() else { return nil }
    return (raw as! AXUIElement)
}

struct Destination {
    let app: NSRunningApplication
    let window: AXUIElement?
    init(_ source: NSRunningApplication) {
        app = source
        let element = AXUIElementCreateApplication(app.processIdentifier)
        AXUIElementSetMessagingTimeout(element, 0.2)
        window = axElement(element, kAXFocusedWindowAttribute)
    }
    var visible: Bool {
        guard !app.isTerminated, foreground?.processIdentifier==app.processIdentifier else {return false}
        guard let windows=CGWindowListCopyWindowInfo([.optionOnScreenOnly,.excludeDesktopElements],kCGNullWindowID) as? [[String:Any]] else {return app.isActive}
        for w in windows {
            guard (w[kCGWindowLayer as String] as? Int)==0,
                  let b=w[kCGWindowBounds as String] as? [String:Any],
                  (b["Width"] as? Double ?? 0)>280,(b["Height"] as? Double ?? 0)>200 else {continue}
            return (w[kCGWindowOwnerPID as String] as? Int32)==app.processIdentifier
        }
        return app.isActive
    }
    func restore(attempt:Int) {
        guard !app.isTerminated else {return}
        app.unhide()
        if let url=app.bundleURL, attempt==0 || attempt==2 {
            let config=NSWorkspace.OpenConfiguration()
            config.activates=true
            config.createsNewApplicationInstance=false
            NSWorkspace.shared.openApplication(at:url,configuration:config) { _,error in
                if error != nil {Trace.write("系统激活请求失败")}
            }
        }
        _ = app.activate(options:[])
        guard AXIsProcessTrusted() else {return}
        let element=AXUIElementCreateApplication(app.processIdentifier)
        AXUIElementSetMessagingTimeout(element,0.18)
        if attempt>0 { AXUIElementSetAttributeValue(element,kAXFrontmostAttribute as CFString,kCFBooleanTrue) }
        if let win=window ?? axElement(element,kAXMainWindowAttribute) {
            AXUIElementSetMessagingTimeout(win,0.18)
            AXUIElementSetAttributeValue(win,kAXMinimizedAttribute as CFString,kCFBooleanFalse)
            AXUIElementSetAttributeValue(win,kAXMainAttribute as CFString,kCFBooleanTrue)
            AXUIElementPerformAction(win,kAXRaiseAction as CFString)
        }
    }
}

enum Player {
    enum State { case playing, quiet, unknown }
    static func state(_ pid:pid_t, recentlyPaused:Bool=false) -> State {
        var raw:Unmanaged<CFDictionary>?
        guard IOPMCopyAssertionsByProcess(&raw)==kIOReturnSuccess,
              let map=raw?.takeRetainedValue() as? [NSNumber:[[String:Any]]] else {return .unknown}
        let names=(map[NSNumber(value:pid)] ?? []).compactMap { $0["AssertName"] as? String }
        if names.contains("Video Wake Lock") {return .playing}
        // Audio can linger for 2-3 s. Only discount it after our own pause,
        // and only when the video assertion has actually disappeared.
        if recentlyPaused {return .quiet}
        return names.contains("Playing audio") ? .playing : .quiet
    }
    @discardableResult static func toggle(_ app: NSRunningApplication) -> Bool {
        guard AXIsProcessTrusted(), app.bundleIdentifier == douyinID, !app.isTerminated else { return false }
        let element = AXUIElementCreateApplication(app.processIdentifier)
        AXUIElementSetMessagingTimeout(element, 0.15)
        if let focus = axElement(element,kAXFocusedUIElementAttribute),
           let role = attribute(focus,kAXRoleAttribute) as? String,
           ["AXTextField","AXTextArea","AXComboBox","AXSearchField"].contains(role) { return false }
        guard let source = CGEventSource(stateID: .privateState),
              let down = CGEvent(keyboardEventSource: source, virtualKey: 49, keyDown: true),
              let up = CGEvent(keyboardEventSource: source, virtualKey: 49, keyDown: false),
              foreground?.processIdentifier == app.processIdentifier else { return false }
        down.flags = []
        up.flags = []
        down.postToPid(app.processIdentifier)
        up.postToPid(app.processIdentifier)
        return true
    }
}

// For desktop chats without a local rollout, look for a precisely named stop
// control. Never read AXValue or search message contents.
final class StopControl {
    private let queue = DispatchQueue(label: "local.answerback.button", qos: .utility)
    private var busy = false
    private let labels: Set<String> = ["stop generating", "stop streaming", "stop response", "stop answering", "stop generation", "停止生成", "停止回答", "停止回复", "停止响应", "停止输出", "停止生成回复", "停止生成内容"]
    private func search(_ win: AXUIElement) -> Bool? {
        AXUIElementSetMessagingTimeout(win, 0.12)
        let predicate = ["AXSearchKey":"AXButtonSearchKey","AXDirection":"AXDirectionPrevious","AXResultsLimit":48] as [String:Any]
        var raw: CFTypeRef?
        let status = AXUIElementCopyParameterizedAttributeValue(win, "AXUIElementsForSearchPredicate" as CFString, predicate as CFDictionary, &raw)
        guard status == .success, let items = raw as? [AXUIElement], !items.isEmpty else { return nil }
        for item in items {
            for field in [kAXTitleAttribute, kAXDescriptionAttribute, kAXIdentifierAttribute] {
                if let name = attribute(item,field) as? String,
                   labels.contains(name.lowercased()) || name == "stop-button" { return true }
            }
        }
        return false
    }
    func poll(_ window: AXUIElement, completion: @escaping (Bool?) -> Void) {
        guard !busy else { return }
        busy = true
        queue.async {
            let value = self.search(window)
            DispatchQueue.main.async { self.busy = false; completion(value) }
        }
    }
}
