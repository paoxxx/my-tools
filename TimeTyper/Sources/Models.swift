import Foundation
import Carbon
import ServiceManagement
import SwiftUI

enum InjectionMode: String, Codable, CaseIterable, Identifiable {
    case pasteAndRestore = "pasteAndRestore"
    case directTyping = "directTyping"

    var id: String { rawValue }

    var title: String {
        switch self {
        case .pasteAndRestore: return "瞬时粘贴（自动还原剪贴板，推荐）"
        case .directTyping: return "直接模拟键盘输入（不碰剪贴板）"
        }
    }

    var shortTitle: String {
        switch self {
        case .pasteAndRestore: return "瞬时粘贴"
        case .directTyping: return "直接键入"
        }
    }
}

struct KeyCombo: Codable, Equatable {
    var keyCode: UInt32
    var modifiers: UInt32 // Carbon modifier flags (cmdKey, shiftKey, optionKey, controlKey)

    static let defaultInsert = KeyCombo(
        keyCode: UInt32(kVK_ANSI_S),
        modifiers: UInt32(controlKey)
    )

    static let defaultCycleFormat = KeyCombo(
        keyCode: UInt32(kVK_ANSI_S),
        modifiers: UInt32(controlKey | shiftKey)
    )

    var displayString: String {
        var parts: [String] = []
        if (modifiers & UInt32(controlKey)) != 0 { parts.append("⌃") }
        if (modifiers & UInt32(optionKey)) != 0 { parts.append("⌥") }
        if (modifiers & UInt32(shiftKey)) != 0 { parts.append("⇧") }
        if (modifiers & UInt32(cmdKey)) != 0 { parts.append("⌘") }
        parts.append(KeyCodeMap.name(for: keyCode))
        return parts.joined()
    }

    var readableString: String {
        var parts: [String] = []
        if (modifiers & UInt32(controlKey)) != 0 { parts.append("Control") }
        if (modifiers & UInt32(optionKey)) != 0 { parts.append("Option") }
        if (modifiers & UInt32(shiftKey)) != 0 { parts.append("Shift") }
        if (modifiers & UInt32(cmdKey)) != 0 { parts.append("Command") }
        parts.append(KeyCodeMap.name(for: keyCode))
        return parts.joined(separator: " + ")
    }
}

enum KeyCodeMap {
    static func name(for keyCode: UInt32) -> String {
        let mapping: [UInt32: String] = [
            UInt32(kVK_ANSI_A): "A", UInt32(kVK_ANSI_B): "B", UInt32(kVK_ANSI_C): "C",
            UInt32(kVK_ANSI_D): "D", UInt32(kVK_ANSI_E): "E", UInt32(kVK_ANSI_F): "F",
            UInt32(kVK_ANSI_G): "G", UInt32(kVK_ANSI_H): "H", UInt32(kVK_ANSI_I): "I",
            UInt32(kVK_ANSI_J): "J", UInt32(kVK_ANSI_K): "K", UInt32(kVK_ANSI_L): "L",
            UInt32(kVK_ANSI_M): "M", UInt32(kVK_ANSI_N): "N", UInt32(kVK_ANSI_O): "O",
            UInt32(kVK_ANSI_P): "P", UInt32(kVK_ANSI_Q): "Q", UInt32(kVK_ANSI_R): "R",
            UInt32(kVK_ANSI_S): "S", UInt32(kVK_ANSI_T): "T", UInt32(kVK_ANSI_U): "U",
            UInt32(kVK_ANSI_V): "V", UInt32(kVK_ANSI_W): "W", UInt32(kVK_ANSI_X): "X",
            UInt32(kVK_ANSI_Y): "Y", UInt32(kVK_ANSI_Z): "Z",
            UInt32(kVK_ANSI_0): "0", UInt32(kVK_ANSI_1): "1", UInt32(kVK_ANSI_2): "2",
            UInt32(kVK_ANSI_3): "3", UInt32(kVK_ANSI_4): "4", UInt32(kVK_ANSI_5): "5",
            UInt32(kVK_ANSI_6): "6", UInt32(kVK_ANSI_7): "7", UInt32(kVK_ANSI_8): "8",
            UInt32(kVK_ANSI_9): "9",
            UInt32(kVK_ANSI_Minus): "-", UInt32(kVK_ANSI_Equal): "=",
            UInt32(kVK_ANSI_LeftBracket): "[", UInt32(kVK_ANSI_RightBracket): "]",
            UInt32(kVK_ANSI_Semicolon): ";", UInt32(kVK_ANSI_Quote): "'",
            UInt32(kVK_ANSI_Comma): ",", UInt32(kVK_ANSI_Period): ".",
            UInt32(kVK_ANSI_Slash): "/", UInt32(kVK_ANSI_Backslash): "\\",
            UInt32(kVK_ANSI_Grave): "`",
            UInt32(kVK_Space): "Space", UInt32(kVK_Return): "Return",
            UInt32(kVK_Tab): "Tab", UInt32(kVK_F1): "F1", UInt32(kVK_F2): "F2",
            UInt32(kVK_F3): "F3", UInt32(kVK_F4): "F4", UInt32(kVK_F5): "F5",
            UInt32(kVK_F6): "F6", UInt32(kVK_F7): "F7", UInt32(kVK_F8): "F8",
            UInt32(kVK_F9): "F9", UInt32(kVK_F10): "F10", UInt32(kVK_F11): "F11",
            UInt32(kVK_F12): "F12"
        ]
        return mapping[keyCode] ?? "Key(\(keyCode))"
    }

    static func carbonModifiers(from flags: NSEvent.ModifierFlags) -> UInt32 {
        var carbon: UInt32 = 0
        if flags.contains(.command) { carbon |= UInt32(cmdKey) }
        if flags.contains(.shift) { carbon |= UInt32(shiftKey) }
        if flags.contains(.option) { carbon |= UInt32(optionKey) }
        if flags.contains(.control) { carbon |= UInt32(controlKey) }
        return carbon
    }
}

struct TimeFormatPreset: Identifiable, Codable, Equatable {
    var id: UUID
    var name: String
    var pattern: String
    var sourceExample: String?
    var isBuiltIn: Bool

    init(
        id: UUID = UUID(),
        name: String,
        pattern: String,
        sourceExample: String? = nil,
        isBuiltIn: Bool = false
    ) {
        self.id = id
        self.name = name
        self.pattern = pattern
        self.sourceExample = sourceExample
        self.isBuiltIn = isBuiltIn
    }

    func render(date: Date = Date()) -> String {
        TimeFormatRenderer.render(pattern: pattern, date: date)
    }

    static let defaults: [TimeFormatPreset] = [
        TimeFormatPreset(
            id: UUID(uuidString: "11111111-1111-1111-1111-111111111101")!,
            name: "极简24小时（默认）",
            pattern: "yy-MMdd-HHmm",
            sourceExample: "26-1223-1557",
            isBuiltIn: true
        ),
        TimeFormatPreset(
            id: UUID(uuidString: "11111111-1111-1111-1111-111111111102")!,
            name: "标准日期时间",
            pattern: "yyyy-MM-dd HH:mm",
            sourceExample: "2026-12-23 15:57",
            isBuiltIn: true
        ),
        TimeFormatPreset(
            id: UUID(uuidString: "11111111-1111-1111-1111-111111111103")!,
            name: "紧凑文件名",
            pattern: "yyyyMMdd-HHmm",
            sourceExample: "20261223-1557",
            isBuiltIn: true
        ),
        TimeFormatPreset(
            id: UUID(uuidString: "11111111-1111-1111-1111-111111111104")!,
            name: "中文完整",
            pattern: "yyyy'年'MM'月'dd'日' HH:mm",
            sourceExample: "2026年12月23日 15:57",
            isBuiltIn: true
        ),
        TimeFormatPreset(
            id: UUID(uuidString: "11111111-1111-1111-1111-111111111105")!,
            name: "精确到秒",
            pattern: "yyyy-MM-dd HH:mm:ss",
            sourceExample: "2026-12-23 15:57:30",
            isBuiltIn: true
        ),
        TimeFormatPreset(
            id: UUID(uuidString: "11111111-1111-1111-1111-111111111106")!,
            name: "笔记括号标签",
            pattern: "'['yy-MMdd-HHmm'] '",
            sourceExample: "[26-1223-1557] ",
            isBuiltIn: true
        )
    ]
}

enum TimeFormatRenderer {
    static func render(pattern: String, date: Date = Date()) -> String {
        let formatter = DateFormatter()
        // Use zh_CN for Chinese weekdays/AM-PM when Chinese text or EEEE/EEE is used,
        // while keeping POSIX Gregorian calendar and 24-hour stability.
        formatter.calendar = Calendar(identifier: .gregorian)
        formatter.timeZone = TimeZone.current
        if pattern.contains("a") && !containsChinese(pattern) {
            formatter.locale = Locale(identifier: "en_US_POSIX")
        } else {
            formatter.locale = Locale(identifier: "zh_CN")
        }
        formatter.dateFormat = pattern
        return formatter.string(from: date)
    }

    private static func containsChinese(_ text: String) -> Bool {
        text.unicodeScalars.contains { scalar in
            (0x4E00...0x9FFF).contains(scalar.value)
        }
    }
}

struct InjectionRecord: Identifiable {
    let id = UUID()
    let text: String
    let presetName: String
    let timestamp: Date
    let succeeded: Bool
    let note: String?
}

@MainActor
final class AppState: ObservableObject {
    static let shared = AppState()

    @Published var presets: [TimeFormatPreset] {
        didSet { savePresets() }
    }
    @Published var selectedPresetId: UUID {
        didSet { UserDefaults.standard.set(selectedPresetId.uuidString, forKey: Keys.selectedPresetId) }
    }
    @Published var insertHotKey: KeyCombo {
        didSet {
            saveHotKey(insertHotKey, key: Keys.insertHotKey)
            onHotKeyConfigChanged?()
        }
    }
    @Published var enableCycleHotKey: Bool {
        didSet {
            UserDefaults.standard.set(enableCycleHotKey, forKey: Keys.enableCycleHotKey)
            onHotKeyConfigChanged?()
        }
    }
    @Published var cycleHotKey: KeyCombo {
        didSet {
            saveHotKey(cycleHotKey, key: Keys.cycleHotKey)
            onHotKeyConfigChanged?()
        }
    }
    @Published var isHotKeyEnabled: Bool {
        didSet {
            UserDefaults.standard.set(isHotKeyEnabled, forKey: Keys.isHotKeyEnabled)
            onHotKeyConfigChanged?()
        }
    }
    @Published var injectionMode: InjectionMode {
        didSet { UserDefaults.standard.set(injectionMode.rawValue, forKey: Keys.injectionMode) }
    }
    @Published var showHUD: Bool {
        didSet { UserDefaults.standard.set(showHUD, forKey: Keys.showHUD) }
    }
    @Published var hasAccessibilityPermission: Bool = false
    @Published var launchAtLogin: Bool = false
    @Published var recentRecords: [InjectionRecord] = []
    @Published var now: Date = Date()
    @Published var hotKeyRegistrationError: String?

    var onHotKeyConfigChanged: (() -> Void)?

    private enum Keys {
        static let presets = "timetyper.presets.v1"
        static let selectedPresetId = "timetyper.selectedPresetId.v1"
        static let insertHotKey = "timetyper.insertHotKey.v1"
        static let enableCycleHotKey = "timetyper.enableCycleHotKey.v1"
        static let cycleHotKey = "timetyper.cycleHotKey.v1"
        static let isHotKeyEnabled = "timetyper.isHotKeyEnabled.v1"
        static let injectionMode = "timetyper.injectionMode.v1"
        static let showHUD = "timetyper.showHUD.v1"
    }

    private var clockTimer: Timer?
    private var permissionTimer: Timer?

    private init() {
        let loadedPresets: [TimeFormatPreset]
        if let data = UserDefaults.standard.data(forKey: Keys.presets),
           let decoded = try? JSONDecoder().decode([TimeFormatPreset].self, from: data),
           !decoded.isEmpty {
            loadedPresets = decoded
        } else {
            loadedPresets = TimeFormatPreset.defaults
        }
        self.presets = loadedPresets

        if let idStr = UserDefaults.standard.string(forKey: Keys.selectedPresetId),
           let uuid = UUID(uuidString: idStr),
           loadedPresets.contains(where: { $0.id == uuid }) {
            self.selectedPresetId = uuid
        } else {
            self.selectedPresetId = loadedPresets[0].id
        }

        if let data = UserDefaults.standard.data(forKey: Keys.insertHotKey),
           let combo = try? JSONDecoder().decode(KeyCombo.self, from: data) {
            self.insertHotKey = combo
        } else {
            self.insertHotKey = .defaultInsert
        }

        if let data = UserDefaults.standard.data(forKey: Keys.cycleHotKey),
           let combo = try? JSONDecoder().decode(KeyCombo.self, from: data) {
            self.cycleHotKey = combo
        } else {
            self.cycleHotKey = .defaultCycleFormat
        }

        self.enableCycleHotKey = UserDefaults.standard.object(forKey: Keys.enableCycleHotKey) as? Bool ?? false
        self.isHotKeyEnabled = UserDefaults.standard.object(forKey: Keys.isHotKeyEnabled) as? Bool ?? true

        if let modeRaw = UserDefaults.standard.string(forKey: Keys.injectionMode),
           let mode = InjectionMode(rawValue: modeRaw) {
            self.injectionMode = mode
        } else {
            self.injectionMode = .pasteAndRestore
        }

        self.showHUD = UserDefaults.standard.object(forKey: Keys.showHUD) as? Bool ?? true
        self.hasAccessibilityPermission = TextInjector.isAccessibilityTrusted(prompt: false)
        self.launchAtLogin = (SMAppService.mainApp.status == .enabled)

        startTimers()
    }

    var activePreset: TimeFormatPreset {
        presets.first(where: { $0.id == selectedPresetId }) ?? presets[0]
    }

    func currentFormattedTime(date: Date = Date()) -> String {
        activePreset.render(date: date)
    }

    func selectPreset(_ preset: TimeFormatPreset) {
        selectedPresetId = preset.id
    }

    func cycleToNextPreset() -> TimeFormatPreset {
        guard !presets.isEmpty else { return activePreset }
        let idx = presets.firstIndex(where: { $0.id == selectedPresetId }) ?? 0
        let nextIdx = (idx + 1) % presets.count
        let next = presets[nextIdx]
        selectedPresetId = next.id
        return next
    }

    func addLearnedPreset(name: String, pattern: String, example: String?) {
        let trimmedName = name.trimmingCharacters(in: .whitespacesAndNewlines)
        let finalName = trimmedName.isEmpty ? "学习格式 \(presets.count + 1)" : trimmedName

        // If exact same pattern already exists, select it directly instead of duplicating
        if let existing = presets.first(where: { $0.pattern == pattern }) {
            selectedPresetId = existing.id
            return
        }

        let newPreset = TimeFormatPreset(
            name: finalName,
            pattern: pattern,
            sourceExample: example,
            isBuiltIn: false
        )
        presets.insert(newPreset, at: 0)
        selectedPresetId = newPreset.id
    }

    func deletePreset(_ preset: TimeFormatPreset) {
        guard presets.count > 1 else { return }
        presets.removeAll { $0.id == preset.id }
        if selectedPresetId == preset.id {
            selectedPresetId = presets[0].id
        }
    }

    func resetDefaultPresets() {
        presets = TimeFormatPreset.defaults
        selectedPresetId = presets[0].id
    }

    func recordInjection(text: String, presetName: String, succeeded: Bool, note: String? = nil) {
        let entry = InjectionRecord(
            text: text,
            presetName: presetName,
            timestamp: Date(),
            succeeded: succeeded,
            note: note
        )
        recentRecords.insert(entry, at: 0)
        if recentRecords.count > 12 {
            recentRecords = Array(recentRecords.prefix(12))
        }
    }

    func refreshPermissionStatus() {
        hasAccessibilityPermission = TextInjector.isAccessibilityTrusted(prompt: false)
    }

    func setLaunchAtLogin(_ enabled: Bool) {
        do {
            if enabled {
                try SMAppService.mainApp.register()
            } else {
                try SMAppService.mainApp.unregister()
            }
            launchAtLogin = (SMAppService.mainApp.status == .enabled)
        } catch {
            launchAtLogin = (SMAppService.mainApp.status == .enabled)
        }
    }

    private func startTimers() {
        clockTimer = Timer.scheduledTimer(withTimeInterval: 1.0, repeats: true) { [weak self] _ in
            Task { @MainActor in
                self?.now = Date()
            }
        }
        permissionTimer = Timer.scheduledTimer(withTimeInterval: 1.5, repeats: true) { [weak self] _ in
            Task { @MainActor in
                guard let self else { return }
                let trusted = TextInjector.isAccessibilityTrusted(prompt: false)
                if trusted != self.hasAccessibilityPermission {
                    self.hasAccessibilityPermission = trusted
                }
            }
        }
    }

    private func savePresets() {
        if let data = try? JSONEncoder().encode(presets) {
            UserDefaults.standard.set(data, forKey: Keys.presets)
        }
    }

    private func saveHotKey(_ combo: KeyCombo, key: String) {
        if let data = try? JSONEncoder().encode(combo) {
            UserDefaults.standard.set(data, forKey: key)
        }
    }
}
