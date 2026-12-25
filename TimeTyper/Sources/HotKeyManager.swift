import Foundation
import Carbon

/// Manages macOS global hotkeys using Carbon RegisterEventHotKey.
/// Does not require Input Monitoring permission; works reliably across all apps.
final class HotKeyManager {
    static let shared = HotKeyManager()

    private let signature: OSType = 0x54545950 // 'TTYP'
    private var eventHandlerRef: EventHandlerRef?
    private var insertHotKeyRef: EventHotKeyRef?
    private var cycleHotKeyRef: EventHotKeyRef?

    var onInsertTriggered: (() -> Void)?
    var onCycleTriggered: (() -> Void)?

    private init() {
        installEventHandler()
    }

    private func installEventHandler() {
        var eventSpec = EventTypeSpec(
            eventClass: OSType(kEventClassKeyboard),
            eventKind: UInt32(kEventHotKeyPressed)
        )

        let callback: EventHandlerUPP = { _, eventRef, _ -> OSStatus in
            guard let eventRef else { return OSStatus(eventNotHandledErr) }
            var hotKeyID = EventHotKeyID()
            let status = GetEventParameter(
                eventRef,
                EventParamName(kEventParamDirectObject),
                EventParamType(typeEventHotKeyID),
                nil,
                MemoryLayout<EventHotKeyID>.size,
                nil,
                &hotKeyID
            )
            guard status == noErr else { return status }

            let id = hotKeyID.id
            DispatchQueue.main.async {
                if id == 1 {
                    HotKeyManager.shared.onInsertTriggered?()
                } else if id == 2 {
                    HotKeyManager.shared.onCycleTriggered?()
                }
            }
            return noErr
        }

        InstallEventHandler(
            GetApplicationEventTarget(),
            callback,
            1,
            &eventSpec,
            nil,
            &eventHandlerRef
        )
    }

    func unregisterAll() {
        if let ref = insertHotKeyRef {
            UnregisterEventHotKey(ref)
            insertHotKeyRef = nil
        }
        if let ref = cycleHotKeyRef {
            UnregisterEventHotKey(ref)
            cycleHotKeyRef = nil
        }
    }

    /// Re-registers hotkeys according to current configuration.
    /// Returns an error description if registration failed.
    @discardableResult
    func updateRegistrations(
        enabled: Bool,
        insertCombo: KeyCombo,
        enableCycle: Bool,
        cycleCombo: KeyCombo
    ) -> String? {
        unregisterAll()
        guard enabled else { return nil }

        let insertID = EventHotKeyID(signature: signature, id: 1)
        let status1 = RegisterEventHotKey(
            insertCombo.keyCode,
            insertCombo.modifiers,
            insertID,
            GetApplicationEventTarget(),
            0,
            &insertHotKeyRef
        )

        if status1 != noErr {
            return "全局快捷键 \(insertCombo.readableString) 注册失败（可能已被其他软件占用，错误码 \(status1)）"
        }

        if enableCycle && cycleCombo != insertCombo {
            let cycleID = EventHotKeyID(signature: signature, id: 2)
            let status2 = RegisterEventHotKey(
                cycleCombo.keyCode,
                cycleCombo.modifiers,
                cycleID,
                GetApplicationEventTarget(),
                0,
                &cycleHotKeyRef
            )
            if status2 != noErr {
                return "切换格式快捷键 \(cycleCombo.readableString) 注册失败（可能已被其他软件占用）"
            }
        }

        return nil
    }
}
