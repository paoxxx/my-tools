import Foundation
import AppKit
import ApplicationServices
import Carbon

/// Injects timestamp text directly at the current cursor position in any app.
/// Carefully waits for the hotkey's physical modifier/key (e.g. Control+S) to be released,
/// then synthesizes a clean Cmd+V sequence (preserving the user's clipboard) or direct Unicode typing.
enum TextInjector {

    private static let injectionQueue = DispatchQueue(label: "com.timetyper.injection", qos: .userInteractive)

    static func isAccessibilityTrusted(prompt: Bool) -> Bool {
        let key = "AXTrustedCheckOptionPrompt" as CFString
        let options = [key: prompt] as CFDictionary
        return AXIsProcessTrustedWithOptions(options)
    }

    static func openAccessibilitySettings() {
        _ = isAccessibilityTrusted(prompt: true)
        if let url = URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility") {
            NSWorkspace.shared.open(url)
        }
    }

    static func copyToClipboard(_ text: String) {
        let pb = NSPasteboard.general
        pb.clearContents()
        pb.setString(text, forType: .string)
    }

    /// Injects text at the active cursor in the frontmost app.
    /// Calls completion on MainActor with (succeeded, note).
    static func inject(
        _ text: String,
        mode: InjectionMode,
        triggerKeyCode: UInt32? = nil,
        completion: @escaping @MainActor (Bool, String?) -> Void
    ) {
        guard isAccessibilityTrusted(prompt: false) else {
            copyToClipboard(text)
            Task { @MainActor in
                completion(false, "未开启「辅助功能」权限，无法自动输入（已暂存到剪贴板，请授权后再试）")
            }
            return
        }

        injectionQueue.async {
            // 1. Wait until the user releases the physical modifier keys (e.g. Control) and trigger key (e.g. S)
            //    so Control does not turn Cmd+V into Ctrl+Cmd+V.
            waitForPhysicalKeysRelease(triggerKeyCode: triggerKeyCode, maxWaitMs: 800)

            // 2. Perform text injection
            switch mode {
            case .pasteAndRestore:
                injectViaPasteAndRestore(text)
            case .directTyping:
                injectViaUnicodeEvents(text)
            }

            Task { @MainActor in
                completion(true, nil)
            }
        }
    }

    private static func waitForPhysicalKeysRelease(triggerKeyCode: UInt32?, maxWaitMs: Int) {
        let relevantFlags: CGEventFlags = [.maskControl, .maskShift, .maskAlternate, .maskCommand]
        let stepMs = 10
        var elapsed = 0

        while elapsed < maxWaitMs {
            let flags = CGEventSource.flagsState(.hidSystemState)
            let modifiersCleared = flags.intersection(relevantFlags).isEmpty
            let triggerCleared: Bool
            if let key = triggerKeyCode {
                triggerCleared = !CGEventSource.keyState(.hidSystemState, key: CGKeyCode(key))
            } else {
                triggerCleared = true
            }

            if modifiersCleared && triggerCleared {
                break
            }
            usleep(useconds_t(stepMs * 1000))
            elapsed += stepMs
        }

        // If user is still holding Control past timeout, explicitly post keyUp for Control keys
        let remainingFlags = CGEventSource.flagsState(.hidSystemState)
        if !remainingFlags.intersection(relevantFlags).isEmpty,
           let src = CGEventSource(stateID: .hidSystemState) {
            let modKeys: [CGKeyCode] = [
                CGKeyCode(kVK_Control),
                CGKeyCode(kVK_RightControl),
                CGKeyCode(kVK_Shift),
                CGKeyCode(kVK_RightShift),
                CGKeyCode(kVK_Option),
                CGKeyCode(kVK_RightOption)
            ]
            for k in modKeys {
                if let up = CGEvent(keyboardEventSource: src, virtualKey: k, keyDown: false) {
                    up.flags = []
                    up.post(tap: .cgSessionEventTap)
                }
            }
        }

        // Short settle pause so the frontmost app finishes processing key release
        usleep(25_000)
    }

    private static func injectViaPasteAndRestore(_ text: String) {
        var snapshot: [[NSPasteboard.PasteboardType: Data]] = []
        var expectedChangeCount = 0

        DispatchQueue.main.sync {
            let pb = NSPasteboard.general
            if let items = pb.pasteboardItems {
                for item in items {
                    var dict: [NSPasteboard.PasteboardType: Data] = [:]
                    for type in item.types {
                        if let data = item.data(forType: type) {
                            dict[type] = data
                        }
                    }
                    if !dict.isEmpty {
                        snapshot.append(dict)
                    }
                }
            }
            pb.clearContents()
            pb.setString(text, forType: .string)
            expectedChangeCount = pb.changeCount
        }

        // Give pasteboard server a tiny moment to publish the new string
        usleep(20_000)

        // Post full Command-down -> V-down -> V-up -> Command-up sequence to cgSessionEventTap
        // (much more reliable across macOS 15 native apps, Electron/Obsidian, WeChat, browsers)
        let source = CGEventSource(stateID: .hidSystemState)
        let cmdKeyCode = CGKeyCode(kVK_Command)
        let vKeyCode = CGKeyCode(kVK_ANSI_V)

        if let cmdDown = CGEvent(keyboardEventSource: source, virtualKey: cmdKeyCode, keyDown: true),
           let vDown = CGEvent(keyboardEventSource: source, virtualKey: vKeyCode, keyDown: true),
           let vUp = CGEvent(keyboardEventSource: source, virtualKey: vKeyCode, keyDown: false),
           let cmdUp = CGEvent(keyboardEventSource: source, virtualKey: cmdKeyCode, keyDown: false) {

            cmdDown.flags = .maskCommand
            vDown.flags = .maskCommand
            vUp.flags = .maskCommand
            cmdUp.flags = []

            cmdDown.post(tap: .cgSessionEventTap)
            usleep(12_000)
            vDown.post(tap: .cgSessionEventTap)
            usleep(18_000)
            vUp.post(tap: .cgSessionEventTap)
            usleep(12_000)
            cmdUp.post(tap: .cgSessionEventTap)
        }

        // Wait 600ms so heavier apps (Electron, browsers, Word) finish reading the pasted timestamp
        // before restoring the user's original clipboard contents.
        let savedSnapshot = snapshot
        let savedCount = expectedChangeCount
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.60) {
            let pb = NSPasteboard.general
            guard pb.changeCount == savedCount else { return }
            pb.clearContents()
            if !savedSnapshot.isEmpty {
                var restoredItems: [NSPasteboardItem] = []
                for dict in savedSnapshot {
                    let item = NSPasteboardItem()
                    for (type, data) in dict {
                        item.setData(data, forType: type)
                    }
                    restoredItems.append(item)
                }
                pb.writeObjects(restoredItems)
            }
        }
    }

    private static func injectViaUnicodeEvents(_ text: String) {
        let source = CGEventSource(stateID: .hidSystemState)
        let utf16 = Array(text.utf16)
        let chunkSize = 12
        var offset = 0

        while offset < utf16.count {
            let end = min(offset + chunkSize, utf16.count)
            var chunk = Array(utf16[offset..<end])
            if let keyDown = CGEvent(keyboardEventSource: source, virtualKey: 0, keyDown: true),
               let keyUp = CGEvent(keyboardEventSource: source, virtualKey: 0, keyDown: false) {
                keyDown.flags = []
                keyUp.flags = []
                keyDown.keyboardSetUnicodeString(stringLength: chunk.count, unicodeString: &chunk)
                keyUp.keyboardSetUnicodeString(stringLength: chunk.count, unicodeString: &chunk)
                keyDown.post(tap: .cgSessionEventTap)
                usleep(10_000)
                keyUp.post(tap: .cgSessionEventTap)
                usleep(10_000)
            }
            offset = end
        }
    }
}
