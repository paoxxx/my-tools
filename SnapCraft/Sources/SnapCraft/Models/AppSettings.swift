import AppKit
import Combine
import SwiftUI

@MainActor
public final class AppSettings: ObservableObject {
    public static let shared = AppSettings()

    private let defaults = UserDefaults.standard

    private enum Keys {
        static let captureHotKey = "snapcraft.captureHotKey"
        static let toolOrder = "snapcraft.toolOrder.v4"
        static let retentionDays = "snapcraft.retentionDays"
        static let translationEngineMode = "snapcraft.translationEngineMode"
        static let customAPIBaseURL = "snapcraft.customAPIBaseURL"
        static let customAPIKey = "snapcraft.customAPIKey"
        static let customAPIModel = "snapcraft.customAPIModel"
        static let defaultAspectRatio = "snapcraft.defaultAspectRatio"
        static let customRatioWidth = "snapcraft.customRatioWidth"
        static let customRatioHeight = "snapcraft.customRatioHeight"
        static let annotationColorHex = "snapcraft.annotationColorHex"
        static let annotationLineWidth = "snapcraft.annotationLineWidth"
        static let annotationFontSize = "snapcraft.annotationFontSize"
        static let isFixedRegionEnabled = "snapcraft.isFixedRegionEnabled"
        static let fixedRegionRect = "snapcraft.fixedRegionRect"
        static let smartSnapEnabled = "snapcraft.smartSnapEnabled"
    }

    @Published public var captureHotKey: HotKeyConfig {
        didSet {
            saveCodable(captureHotKey, forKey: Keys.captureHotKey)
            onHotKeyChanged?(captureHotKey)
        }
    }

    @Published public var toolOrder: [CaptureToolType] {
        didSet { saveCodable(toolOrder, forKey: Keys.toolOrder) }
    }

    @Published public var retentionDays: Int {
        didSet { defaults.set(retentionDays, forKey: Keys.retentionDays) }
    }

    @Published public var translationEngineMode: TranslationEngineMode {
        didSet { defaults.set(translationEngineMode.rawValue, forKey: Keys.translationEngineMode) }
    }

    @Published public var customAPIBaseURL: String {
        didSet { defaults.set(customAPIBaseURL, forKey: Keys.customAPIBaseURL) }
    }

    @Published public var customAPIKey: String {
        didSet { defaults.set(customAPIKey, forKey: Keys.customAPIKey) }
    }

    @Published public var customAPIModel: String {
        didSet { defaults.set(customAPIModel, forKey: Keys.customAPIModel) }
    }

    @Published public var defaultAspectRatio: AspectRatioPreset {
        didSet { defaults.set(defaultAspectRatio.rawValue, forKey: Keys.defaultAspectRatio) }
    }

    @Published public var customRatioWidth: Double {
        didSet { defaults.set(customRatioWidth, forKey: Keys.customRatioWidth) }
    }

    @Published public var customRatioHeight: Double {
        didSet { defaults.set(customRatioHeight, forKey: Keys.customRatioHeight) }
    }

    @Published public var annotationColorHex: String {
        didSet { defaults.set(annotationColorHex, forKey: Keys.annotationColorHex) }
    }

    @Published public var annotationLineWidth: CGFloat {
        didSet { defaults.set(Double(annotationLineWidth), forKey: Keys.annotationLineWidth) }
    }

    @Published public var annotationFontSize: CGFloat {
        didSet { defaults.set(Double(annotationFontSize), forKey: Keys.annotationFontSize) }
    }

    /// 是否开启“固定此区域”（下次截图自动默认弹出相同大小的选区）
    @Published public var isFixedRegionEnabled: Bool {
        didSet { defaults.set(isFixedRegionEnabled, forKey: Keys.isFixedRegionEnabled) }
    }

    /// 记住的固定区域（屏幕局部点坐标）
    @Published public var fixedRegionRect: CodableRect? {
        didSet {
            if let fixedRegionRect {
                saveCodable(fixedRegionRect, forKey: Keys.fixedRegionRect)
            } else {
                defaults.removeObject(forKey: Keys.fixedRegionRect)
            }
        }
    }

    /// 是否开启鼠标移动自动吸附系统窗口与颜色边缘区域
    @Published public var smartSnapEnabled: Bool {
        didSet { defaults.set(smartSnapEnabled, forKey: Keys.smartSnapEnabled) }
    }

    public var onHotKeyChanged: ((HotKeyConfig) -> Void)?

    public static let presetColors: [(name: String, hex: String, nsColor: NSColor)] = [
        ("红色", "#FF3B30", NSColor(hex: "#FF3B30")),
        ("橙色", "#FF9500", NSColor(hex: "#FF9500")),
        ("黄色", "#FFCC00", NSColor(hex: "#FFCC00")),
        ("绿色", "#34C759", NSColor(hex: "#34C759")),
        ("蓝色", "#007AFF", NSColor(hex: "#007AFF")),
        ("紫色", "#AF52DE", NSColor(hex: "#AF52DE")),
        ("白色", "#FFFFFF", NSColor(hex: "#FFFFFF")),
        ("黑色", "#1C1C1E", NSColor(hex: "#1C1C1E"))
    ]

    public var currentAnnotationNSColor: NSColor {
        NSColor(hex: annotationColorHex)
    }

    public init() {
        self.captureHotKey = Self.loadCodable(HotKeyConfig.self, forKey: Keys.captureHotKey) ?? .defaultCapture

        let savedOrder = Self.loadCodable([CaptureToolType].self, forKey: Keys.toolOrder)
        if let savedOrder, Set(savedOrder) == Set(CaptureToolType.allCases) {
            self.toolOrder = savedOrder
        } else {
            self.toolOrder = CaptureToolType.defaultOrder
        }

        let savedDays = defaults.integer(forKey: Keys.retentionDays)
        self.retentionDays = savedDays > 0 ? savedDays : 7

        if let rawMode = defaults.string(forKey: Keys.translationEngineMode),
           let mode = TranslationEngineMode(rawValue: rawMode) {
            self.translationEngineMode = mode
        } else {
            self.translationEngineMode = .auto
        }

        self.customAPIBaseURL = defaults.string(forKey: Keys.customAPIBaseURL) ?? "https://api.deepseek.com/v1/chat/completions"
        self.customAPIKey = defaults.string(forKey: Keys.customAPIKey) ?? ""
        self.customAPIModel = defaults.string(forKey: Keys.customAPIModel) ?? "deepseek-chat"

        if let rawRatio = defaults.string(forKey: Keys.defaultAspectRatio),
           let ratio = AspectRatioPreset(rawValue: rawRatio) {
            self.defaultAspectRatio = ratio
        } else {
            self.defaultAspectRatio = .free
        }

        let cw = defaults.double(forKey: Keys.customRatioWidth)
        let ch = defaults.double(forKey: Keys.customRatioHeight)
        self.customRatioWidth = cw > 0 ? cw : 16
        self.customRatioHeight = ch > 0 ? ch : 9

        self.annotationColorHex = defaults.string(forKey: Keys.annotationColorHex) ?? "#FF3B30"
        let savedLineWidth = defaults.double(forKey: Keys.annotationLineWidth)
        self.annotationLineWidth = savedLineWidth > 0 ? CGFloat(savedLineWidth) : 3.0
        let savedFontSize = defaults.double(forKey: Keys.annotationFontSize)
        self.annotationFontSize = savedFontSize > 0 ? CGFloat(savedFontSize) : 20.0

        self.isFixedRegionEnabled = defaults.bool(forKey: Keys.isFixedRegionEnabled)
        self.fixedRegionRect = Self.loadCodable(CodableRect.self, forKey: Keys.fixedRegionRect)

        if defaults.object(forKey: Keys.smartSnapEnabled) == nil {
            self.smartSnapEnabled = true
        } else {
            self.smartSnapEnabled = defaults.bool(forKey: Keys.smartSnapEnabled)
        }
    }

    public func pinFixedRegion(_ rect: CGRect) {
        guard rect.width >= 16, rect.height >= 16 else { return }
        fixedRegionRect = CodableRect(rect: rect.integral)
        isFixedRegionEnabled = true
    }

    public func clearFixedRegion() {
        isFixedRegionEnabled = false
        fixedRegionRect = nil
    }

    public func resetToolOrder() {
        toolOrder = CaptureToolType.defaultOrder
    }

    public func resetHotKey() {
        captureHotKey = .defaultCapture
    }

    private func saveCodable<T: Encodable>(_ value: T, forKey key: String) {
        if let data = try? JSONEncoder().encode(value) {
            defaults.set(data, forKey: key)
        }
    }

    private static func loadCodable<T: Decodable>(_ type: T.Type, forKey key: String) -> T? {
        guard let data = UserDefaults.standard.data(forKey: key) else { return nil }
        return try? JSONDecoder().decode(type, from: data)
    }
}

public extension NSColor {
    convenience init(hex: String) {
        let cleaned = hex.trimmingCharacters(in: CharacterSet.alphanumerics.inverted)
        var int: UInt64 = 0
        Scanner(string: cleaned).scanHexInt64(&int)
        let r, g, b: CGFloat
        if cleaned.count == 6 {
            r = CGFloat((int >> 16) & 0xFF) / 255.0
            g = CGFloat((int >> 8) & 0xFF) / 255.0
            b = CGFloat(int & 0xFF) / 255.0
        } else {
            r = 1; g = 0.23; b = 0.19
        }
        self.init(srgbRed: r, green: g, blue: b, alpha: 1.0)
    }

    var hexString: String {
        guard let rgb = usingColorSpace(.sRGB) else { return "#FF3B30" }
        let r = Int(round(rgb.redComponent * 255))
        let g = Int(round(rgb.greenComponent * 255))
        let b = Int(round(rgb.blueComponent * 255))
        return String(format: "#%02X%02X%02X", r, g, b)
    }
}
