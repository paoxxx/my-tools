import AppKit
import Carbon
import Foundation

final class PasteService {
    private let monitor: ClipboardMonitor

    init(monitor: ClipboardMonitor) {
        self.monitor = monitor
    }

    /// Writes the item back to the system pasteboard.
    @discardableResult
    func copyToPasteboard(_ item: ClipItem, plainTextOnly: Bool = false) -> Bool {
        let pb = NSPasteboard.general
        pb.clearContents()

        var wrote = false
        switch item.type {
        case .text, .link, .color:
            if let text = item.textContent {
                wrote = pb.setString(text, forType: .string)
            }
        case .image:
            if let url = ClipboardDatabase.shared.mediaURL(for: item.imageFileName),
               let pngData = try? Data(contentsOf: url) {
                pb.setData(pngData, forType: .png)
                if let image = NSImage(data: pngData), let tiff = image.tiffRepresentation {
                    pb.setData(tiff, forType: .tiff)
                }
                wrote = true
            }
        case .file:
            if plainTextOnly {
                wrote = pb.setString(item.filePaths.joined(separator: "\n"), forType: .string)
            } else {
                let urls = item.existingFileURLs as [NSURL]
                if !urls.isEmpty {
                    wrote = pb.writeObjects(urls)
                } else {
                    wrote = pb.setString(item.filePaths.joined(separator: "\n"), forType: .string)
                }
            }
        }

        if wrote {
            monitor.markNextChangeAsSelf(expectedChangeCount: pb.changeCount)
            ClipboardDatabase.shared.touchItem(id: item.id)
        }
        return wrote
    }

    /// Copies the item, closes panel via callback, restores target app, and sends ⌘V if authorized.
    func pasteItem(
        _ item: ClipItem,
        to targetApp: TargetAppInfo?,
        plainTextOnly: Bool = false,
        directPaste: Bool,
        hidePanel: () -> Void
    ) {
        let copied = copyToPasteboard(item, plainTextOnly: plainTextOnly)
        hidePanel()

        guard copied else { return }

        let runningApp = targetApp.flatMap { NSRunningApplication(processIdentifier: $0.processIdentifier) }
        runningApp?.activate(options: [])

        guard directPaste else { return }

        guard AccessibilityHelper.isTrusted else {
            // Prompt once if not trusted; content is already on the clipboard for manual ⌘V
            return
        }

        waitAndSendCommandV(for: runningApp, attempt: 0)
    }

    private func waitAndSendCommandV(for app: NSRunningApplication?, attempt: Int) {
        let maxAttempts = 14 // up to ~210ms waiting for app focus
        if let app = app, !app.isActive, attempt < maxAttempts {
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.015) { [weak self] in
                self?.waitAndSendCommandV(for: app, attempt: attempt + 1)
            }
            return
        }

        // Small settle delay so target input control receives the pasted event reliably
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.035) {
            Self.sendCommandV()
        }
    }

    private static func sendCommandV() {
        let source = CGEventSource(stateID: .combinedSessionState)
        let keyV = CGKeyCode(kVK_ANSI_V)

        guard let keyDown = CGEvent(keyboardEventSource: source, virtualKey: keyV, keyDown: true),
              let keyUp = CGEvent(keyboardEventSource: source, virtualKey: keyV, keyDown: false) else {
            return
        }
        keyDown.flags = .maskCommand
        keyUp.flags = .maskCommand

        keyDown.post(tap: .cghidEventTap)
        keyUp.post(tap: .cghidEventTap)
    }
}
