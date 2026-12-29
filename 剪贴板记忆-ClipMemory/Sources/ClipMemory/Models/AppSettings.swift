import AppKit
import Carbon
import Foundation
import ServiceManagement

enum RetentionPeriod: String, CaseIterable, Identifiable, Codable {
    case oneDay
    case oneWeek
    case oneMonth
    case threeMonths
    case sixMonths
    case oneYear
    case unlimited

    var id: String { rawValue }

    var displayName: String {
        switch self {
        case .oneDay: return "1 天"
        case .oneWeek: return "7 天"
        case .oneMonth: return "1 个月"
        case .threeMonths: return "3 个月（默认）"
        case .sixMonths: return "6 个月"
        case .oneYear: return "1 年"
        case .unlimited: return "永久保留"
        }
    }

    var timeInterval: TimeInterval? {
        switch self {
        case .oneDay: return 86_400
        case .oneWeek: return 7 * 86_400
        case .oneMonth: return 30 * 86_400
        case .threeMonths: return 90 * 86_400
        case .sixMonths: return 180 * 86_400
        case .oneYear: return 365 * 86_400
        case .unlimited: return nil
        }
    }
}

enum CacheLimitMB: Int, CaseIterable, Identifiable, Codable {
    case mb200 = 200
    case mb500 = 500
    case gb1 = 1024
    case gb2 = 2048
    case unlimited = 0

    var id: Int { rawValue }

    var displayName: String {
        switch self {
        case .mb200: return "200 MB"
        case .mb500: return "500 MB（默认）"
        case .gb1: return "1 GB"
        case .gb2: return "2 GB"
        case .unlimited: return "不限制"
        }
    }

    var maxBytes: Int64? {
        rawValue == 0 ? nil : Int64(rawValue) * 1024 * 1024
    }
}

struct HotKeyCombo: Codable, Equatable {
    var keyCode: UInt32
    var carbonModifiers: UInt32

    static let defaultCombo = HotKeyCombo(
        keyCode: UInt32(kVK_ANSI_Grave),
        carbonModifiers: UInt32(cmdKey)
    )

    var displayString: String {
        var parts: [String] = []
        if carbonModifiers & UInt32(controlKey) != 0 { parts.append("⌃") }
        if carbonModifiers & UInt32(optionKey) != 0 { parts.append("⌥") }
        if carbonModifiers & UInt32(shiftKey) != 0 { parts.append("⇧") }
        if carbonModifiers & UInt32(cmdKey) != 0 { parts.append("⌘") }
        parts.append(Self.keyName(for: keyCode))
        return parts.joined(separator: " ")
    }

    static func carbonModifiers(from flags: NSEvent.ModifierFlags) -> UInt32 {
        var mods: UInt32 = 0
        if flags.contains(.command) { mods |= UInt32(cmdKey) }
        if flags.contains(.shift) { mods |= UInt32(shiftKey) }
        if flags.contains(.option) { mods |= UInt32(optionKey) }
        if flags.contains(.control) { mods |= UInt32(controlKey) }
        return mods
    }

    static func keyName(for keyCode: UInt32) -> String {
        switch Int(keyCode) {
        case kVK_ANSI_Grave: return "~"
        case kVK_ANSI_A: return "A"
        case kVK_ANSI_B: return "B"
        case kVK_ANSI_C: return "C"
        case kVK_ANSI_D: return "D"
        case kVK_ANSI_E: return "E"
        case kVK_ANSI_F: return "F"
        case kVK_ANSI_G: return "G"
        case kVK_ANSI_H: return "H"
        case kVK_ANSI_I: return "I"
        case kVK_ANSI_J: return "J"
        case kVK_ANSI_K: return "K"
        case kVK_ANSI_L: return "L"
        case kVK_ANSI_M: return "M"
        case kVK_ANSI_N: return "N"
        case kVK_ANSI_O: return "O"
        case kVK_ANSI_P: return "P"
        case kVK_ANSI_Q: return "Q"
        case kVK_ANSI_R: return "R"
        case kVK_ANSI_S: return "S"
        case kVK_ANSI_T: return "T"
        case kVK_ANSI_U: return "U"
        case kVK_ANSI_V: return "V"
        case kVK_ANSI_W: return "W"
        case kVK_ANSI_X: return "X"
        case kVK_ANSI_Y: return "Y"
        case kVK_ANSI_Z: return "Z"
        case kVK_ANSI_0: return "0"
        case kVK_ANSI_1: return "1"
        case kVK_ANSI_2: return "2"
        case kVK_ANSI_3: return "3"
        case kVK_ANSI_4: return "4"
        case kVK_ANSI_5: return "5"
        case kVK_ANSI_6: return "6"
        case kVK_ANSI_7: return "7"
        case kVK_ANSI_8: return "8"
        case kVK_ANSI_9: return "9"
        case kVK_ANSI_Minus: return "-"
        case kVK_ANSI_Equal: return "="
        case kVK_ANSI_LeftBracket: return "["
        case kVK_ANSI_RightBracket: return "]"
        case kVK_ANSI_Backslash: return "\\"
        case kVK_ANSI_Semicolon: return ";"
        case kVK_ANSI_Quote: return "'"
        case kVK_ANSI_Comma: return ","
        case kVK_ANSI_Period: return "."
        case kVK_ANSI_Slash: return "/"
        case kVK_Space: return "Space"
        case kVK_Return: return "↵"
        case kVK_Tab: return "⇥"
        case kVK_Delete: return "⌫"
        case kVK_Escape: return "Esc"
        case kVK_F1: return "F1"
        case kVK_F2: return "F2"
        case kVK_F3: return "F3"
        case kVK_F4: return "F4"
        case kVK_F5: return "F5"
        case kVK_F6: return "F6"
        case kVK_F7: return "F7"
        case kVK_F8: return "F8"
        case kVK_F9: return "F9"
        case kVK_F10: return "F10"
        case kVK_F11: return "F11"
        case kVK_F12: return "F12"
        default: return "Key(\(keyCode))"
        }
    }
}

final class AppSettings: ObservableObject {
    static let shared = AppSettings()

    private let defaults = UserDefaults.standard

    private enum Keys {
        static let hasInitialized = "clipmemory.hasInitialized"
        static let launchAtLogin = "clipmemory.launchAtLogin"
        static let hotKey = "clipmemory.hotKey"
        static let retentionPeriod = "clipmemory.retentionPeriod"
        static let maxMediaCacheMB = "clipmemory.maxMediaCacheMB"
        static let directPasteOnConfirm = "clipmemory.directPasteOnConfirm"
        static let ignoreConcealedContent = "clipmemory.ignoreConcealedContent"
        static let ignoredBundleIDs = "clipmemory.ignoredBundleIDs"
    }

    static let defaultIgnoredBundleIDs: [String] = [
        "com.apple.keychainaccess",
        "com.1password.1password",
        "com.agilebits.onepassword7",
        "com.bitwarden.desktop",
        "org.keepassxc.keepassxc",
        "com.lastpass.LastPass",
        "in.sinew.Enpass-Desktop"
    ]

    @Published var launchAtLogin: Bool {
        didSet {
            defaults.set(launchAtLogin, forKey: Keys.launchAtLogin)
            applyLaunchAtLogin(launchAtLogin)
        }
    }

    @Published var launchAtLoginStatusMessage: String = ""

    @Published var hotKey: HotKeyCombo {
        didSet {
            if let data = try? JSONEncoder().encode(hotKey) {
                defaults.set(data, forKey: Keys.hotKey)
            }
            onHotKeyChanged?(hotKey)
        }
    }

    @Published var retentionPeriod: RetentionPeriod {
        didSet {
            defaults.set(retentionPeriod.rawValue, forKey: Keys.retentionPeriod)
            onStoragePolicyChanged?()
        }
    }

    @Published var maxMediaCacheMB: CacheLimitMB {
        didSet {
            defaults.set(maxMediaCacheMB.rawValue, forKey: Keys.maxMediaCacheMB)
            onStoragePolicyChanged?()
        }
    }

    @Published var directPasteOnConfirm: Bool {
        didSet {
            defaults.set(directPasteOnConfirm, forKey: Keys.directPasteOnConfirm)
        }
    }

    @Published var ignoreConcealedContent: Bool {
        didSet {
            defaults.set(ignoreConcealedContent, forKey: Keys.ignoreConcealedContent)
        }
    }

    @Published var ignoredBundleIDs: [String] {
        didSet {
            defaults.set(ignoredBundleIDs, forKey: Keys.ignoredBundleIDs)
        }
    }

    var onHotKeyChanged: ((HotKeyCombo) -> Void)?
    var onStoragePolicyChanged: (() -> Void)?

    private init() {
        let isFirstLaunch = !defaults.bool(forKey: Keys.hasInitialized)
        if isFirstLaunch {
            defaults.set(true, forKey: Keys.hasInitialized)
            defaults.set(true, forKey: Keys.launchAtLogin)
            defaults.set(true, forKey: Keys.directPasteOnConfirm)
            defaults.set(true, forKey: Keys.ignoreConcealedContent)
            defaults.set(Self.defaultIgnoredBundleIDs, forKey: Keys.ignoredBundleIDs)
        }

        self.launchAtLogin = defaults.object(forKey: Keys.launchAtLogin) as? Bool ?? true

        if let data = defaults.data(forKey: Keys.hotKey),
           let decoded = try? JSONDecoder().decode(HotKeyCombo.self, from: data) {
            self.hotKey = decoded
        } else {
            self.hotKey = .defaultCombo
        }

        if let raw = defaults.string(forKey: Keys.retentionPeriod),
           let period = RetentionPeriod(rawValue: raw) {
            self.retentionPeriod = period
        } else {
            self.retentionPeriod = .threeMonths
        }

        if let rawMB = defaults.object(forKey: Keys.maxMediaCacheMB) as? Int,
           let limit = CacheLimitMB(rawValue: rawMB) {
            self.maxMediaCacheMB = limit
        } else {
            self.maxMediaCacheMB = .mb500
        }

        self.directPasteOnConfirm = defaults.object(forKey: Keys.directPasteOnConfirm) as? Bool ?? true
        self.ignoreConcealedContent = defaults.object(forKey: Keys.ignoreConcealedContent) as? Bool ?? true
        self.ignoredBundleIDs = defaults.stringArray(forKey: Keys.ignoredBundleIDs) ?? Self.defaultIgnoredBundleIDs

        if isFirstLaunch && self.launchAtLogin {
            applyLaunchAtLogin(true)
        } else {
            refreshLaunchAtLoginStatus()
        }
    }

    func applyLaunchAtLogin(_ enabled: Bool) {
        let service = SMAppService.mainApp
        do {
            if enabled {
                if service.status != .enabled {
                    try service.register()
                }
            } else {
                if service.status == .enabled || service.status == .requiresApproval {
                    try service.unregister()
                }
            }
            refreshLaunchAtLoginStatus()
        } catch {
            launchAtLoginStatusMessage = "自启动设置提示：\(error.localizedDescription)"
        }
    }

    func refreshLaunchAtLoginStatus() {
        switch SMAppService.mainApp.status {
        case .enabled:
            launchAtLoginStatusMessage = "已开启开机自启动"
        case .requiresApproval:
            launchAtLoginStatusMessage = "需要在「系统设置 → 通用 → 登录项」中允许"
        case .notRegistered:
            launchAtLoginStatusMessage = "未开启开机自启动"
        case .notFound:
            launchAtLoginStatusMessage = "请将应用放入「应用程序」文件夹后生效"
        @unknown default:
            launchAtLoginStatusMessage = ""
        }
    }
}
