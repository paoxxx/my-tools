import Carbon
import Foundation

final class GlobalHotKeyManager {
    enum Action: UInt32 {
        case toggle = 1
        case taller = 2
        case shorter = 3
        case wider = 4
        case narrower = 5
    }

    private var eventHandler: EventHandlerRef?
    private var hotKeyRefs: [EventHotKeyRef?] = []
    private let onAction: @MainActor (Action) -> Void

    init(onAction: @escaping @MainActor (Action) -> Void) {
        self.onAction = onAction
        installHandler()
        registerAll()
    }

    deinit {
        unregisterAll()
    }

    private func installHandler() {
        var eventType = EventTypeSpec(
            eventClass: OSType(kEventClassKeyboard),
            eventKind: UInt32(kEventHotKeyPressed)
        )

        let selfPtr = Unmanaged.passUnretained(self).toOpaque()
        let callback: EventHandlerUPP = { _, event, userData in
            guard let event, let userData else { return OSStatus(eventNotHandledErr) }
            let manager = Unmanaged<GlobalHotKeyManager>.fromOpaque(userData).takeUnretainedValue()

            var hotKeyID = EventHotKeyID()
            let status = GetEventParameter(
                event,
                EventParamName(kEventParamDirectObject),
                EventParamType(typeEventHotKeyID),
                nil,
                MemoryLayout<EventHotKeyID>.size,
                nil,
                &hotKeyID
            )
            guard status == noErr, let action = Action(rawValue: hotKeyID.id) else {
                return OSStatus(eventNotHandledErr)
            }

            Task { @MainActor in
                manager.onAction(action)
            }
            return noErr
        }

        InstallEventHandler(
            GetApplicationEventTarget(),
            callback,
            1,
            &eventType,
            selfPtr,
            &eventHandler
        )
    }

    private func registerAll() {
        let modifiers = UInt32(optionKey | shiftKey)
        register(keyCode: UInt32(kVK_ANSI_H), modifiers: modifiers, action: .toggle)
        register(keyCode: UInt32(kVK_UpArrow), modifiers: modifiers, action: .taller)
        register(keyCode: UInt32(kVK_DownArrow), modifiers: modifiers, action: .shorter)
        register(keyCode: UInt32(kVK_RightArrow), modifiers: modifiers, action: .wider)
        register(keyCode: UInt32(kVK_LeftArrow), modifiers: modifiers, action: .narrower)
    }

    private func register(keyCode: UInt32, modifiers: UInt32, action: Action) {
        var hotKeyRef: EventHotKeyRef?
        let hotKeyID = EventHotKeyID(signature: OSType(0x4D484C54), id: action.rawValue) // 'MHLT'
        let status = RegisterEventHotKey(
            keyCode,
            modifiers,
            hotKeyID,
            GetApplicationEventTarget(),
            0,
            &hotKeyRef
        )
        if status == noErr {
            hotKeyRefs.append(hotKeyRef)
        }
    }

    func unregisterAll() {
        for ref in hotKeyRefs {
            if let ref {
                UnregisterEventHotKey(ref)
            }
        }
        hotKeyRefs.removeAll()

        if let eventHandler {
            RemoveEventHandler(eventHandler)
            self.eventHandler = nil
        }
    }
}
