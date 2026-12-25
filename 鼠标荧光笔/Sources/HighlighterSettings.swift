import AppKit
import Combine
import SwiftUI

enum HighlightColorPreset: String, CaseIterable, Identifiable {
    case neonYellow
    case lemonYellow
    case neonGreen
    case neonPink
    case neonOrange
    case neonCyan
    case custom

    var id: String { rawValue }

    static var selectablePresets: [HighlightColorPreset] {
        [.neonYellow, .lemonYellow, .neonGreen, .neonPink, .neonOrange, .neonCyan]
    }

    var title: String {
        switch self {
        case .neonYellow: return "荧光黄"
        case .lemonYellow: return "荧光柠黄"
        case .neonGreen: return "荧光绿"
        case .neonPink: return "荧光粉"
        case .neonOrange: return "荧光橙"
        case .neonCyan: return "荧光蓝"
        case .custom: return "自定义"
        }
    }

    /// Base Hue (0...1) for high-vibrancy Display P3 neon fluorescent colors
    var baseHue: CGFloat {
        switch self {
        case .neonYellow: return 0.160   // 纯正高亮荧光黄
        case .lemonYellow: return 0.195  // 荧光笔经典柠黄
        case .neonGreen: return 0.315    // 亮荧光绿
        case .neonPink: return 0.905     // 亮荧光粉红
        case .neonOrange: return 0.088   // 亮荧光橙
        case .neonCyan: return 0.525     // 亮荧光青蓝
        case .custom: return 0.160
        }
    }

    func previewNSColor(saturation: CGFloat = 1.0, brightness: CGFloat = 1.0) -> NSColor {
        HighlightColorMath.displayP3Color(hue: baseHue, saturation: saturation, brightness: brightness, alpha: 1.0)
    }

    var swiftUIColor: Color {
        Color(nsColor: previewNSColor())
    }
}

enum HighlightColorMath {
    static func hsbToRGB(hue: CGFloat, saturation: CGFloat, brightness: CGFloat) -> (r: CGFloat, g: CGFloat, b: CGFloat) {
        let h = ((hue.truncatingRemainder(dividingBy: 1.0)) + 1.0).truncatingRemainder(dividingBy: 1.0)
        let s = min(max(saturation, 0), 1)
        let v = min(max(brightness, 0), 1)

        if s == 0 {
            return (v, v, v)
        }

        let sector = h * 6.0
        let i = Int(floor(sector)) % 6
        let f = sector - floor(sector)
        let p = v * (1.0 - s)
        let q = v * (1.0 - s * f)
        let t = v * (1.0 - s * (1.0 - f))

        switch i {
        case 0: return (v, t, p)
        case 1: return (q, v, p)
        case 2: return (p, v, t)
        case 3: return (p, q, v)
        case 4: return (t, p, v)
        default: return (v, p, q)
        }
    }

    static func displayP3Color(hue: CGFloat, saturation: CGFloat, brightness: CGFloat, alpha: CGFloat) -> NSColor {
        let rgb = hsbToRGB(hue: hue, saturation: saturation, brightness: brightness)
        return NSColor(displayP3Red: rgb.r, green: rgb.g, blue: rgb.b, alpha: alpha)
    }

    static func extractHue(from nsColor: NSColor) -> CGFloat {
        guard let rgb = nsColor.usingColorSpace(.displayP3) ?? nsColor.usingColorSpace(.sRGB) else {
            return 0.160
        }
        var h: CGFloat = 0
        var s: CGFloat = 0
        var b: CGFloat = 0
        var a: CGFloat = 0
        rgb.getHue(&h, saturation: &s, brightness: &b, alpha: &a)
        return h
    }
}

enum HighlightCornerStyle: String, CaseIterable, Identifiable {
    case rounded
    case capsule
    case sharp

    var id: String { rawValue }

    var title: String {
        switch self {
        case .rounded: return "圆角块"
        case .capsule: return "胶囊条"
        case .sharp: return "直角块"
        }
    }

    func radius(for height: CGFloat) -> CGFloat {
        switch self {
        case .rounded: return min(10, height * 0.26)
        case .capsule: return height / 2.0
        case .sharp: return 0.0
        }
    }
}

enum HighlightAnchorMode: String, CaseIterable, Identifiable {
    case center
    case rightOfCursor

    var id: String { rawValue }

    var title: String {
        switch self {
        case .center: return "居中跟随"
        case .rightOfCursor: return "指针右侧"
        }
    }
}

struct HighlightSizePreset: Identifiable, Equatable {
    let id: String
    let title: String
    let subtitle: String
    let width: CGFloat
    let height: CGFloat

    static let all: [HighlightSizePreset] = [
        HighlightSizePreset(id: "compact", title: "小字文献", subtitle: "双栏论文", width: 90, height: 22),
        HighlightSizePreset(id: "standard", title: "标准阅读", subtitle: "日常文档", width: 140, height: 30),
        HighlightSizePreset(id: "large", title: "大字号", subtitle: "放大/笔记", width: 185, height: 44),
        HighlightSizePreset(id: "line", title: "整行阅读条", subtitle: "长行扫读", width: 480, height: 30)
    ]
}

@MainActor
final class HighlighterSettings: ObservableObject {
    static let shared = HighlighterSettings()

    /// Emits AFTER property mutations (in didSet) so subscribers always read up-to-date values.
    let didChange = PassthroughSubject<Void, Never>()
    let enabledDidChange = PassthroughSubject<Bool, Never>()

    private enum Keys {
        static let isEnabled = "mh.isEnabled"
        static let width = "mh.width"
        static let height = "mh.height"
        static let opacity = "mh.opacity"
        static let saturation = "mh.saturation"
        static let brightness = "mh.brightness"
        static let customHue = "mh.customHue"
        static let showBorder = "mh.showBorder"
        static let colorPreset = "mh.colorPreset"
        static let cornerStyle = "mh.cornerStyle"
        static let anchorMode = "mh.anchorMode"
    }

    static let widthRange: ClosedRange<CGFloat> = 24...800
    static let heightRange: ClosedRange<CGFloat> = 14...120
    static let opacityRange: ClosedRange<Double> = 0.15...0.85
    static let saturationRange: ClosedRange<Double> = 0.30...1.00
    static let brightnessRange: ClosedRange<Double> = 0.55...1.00

    @Published var isEnabled: Bool {
        didSet {
            UserDefaults.standard.set(isEnabled, forKey: Keys.isEnabled)
            enabledDidChange.send(isEnabled)
            didChange.send()
        }
    }

    @Published var width: CGFloat {
        didSet {
            UserDefaults.standard.set(Double(width), forKey: Keys.width)
            didChange.send()
        }
    }

    @Published var height: CGFloat {
        didSet {
            UserDefaults.standard.set(Double(height), forKey: Keys.height)
            didChange.send()
        }
    }

    @Published var opacity: Double {
        didSet {
            UserDefaults.standard.set(opacity, forKey: Keys.opacity)
            didChange.send()
        }
    }

    @Published var saturation: Double {
        didSet {
            UserDefaults.standard.set(saturation, forKey: Keys.saturation)
            didChange.send()
        }
    }

    @Published var brightness: Double {
        didSet {
            UserDefaults.standard.set(brightness, forKey: Keys.brightness)
            didChange.send()
        }
    }

    @Published var customHue: Double {
        didSet {
            UserDefaults.standard.set(customHue, forKey: Keys.customHue)
            didChange.send()
        }
    }

    @Published var showBorder: Bool {
        didSet {
            UserDefaults.standard.set(showBorder, forKey: Keys.showBorder)
            didChange.send()
        }
    }

    @Published var colorPreset: HighlightColorPreset {
        didSet {
            UserDefaults.standard.set(colorPreset.rawValue, forKey: Keys.colorPreset)
            didChange.send()
        }
    }

    @Published var cornerStyle: HighlightCornerStyle {
        didSet {
            UserDefaults.standard.set(cornerStyle.rawValue, forKey: Keys.cornerStyle)
            didChange.send()
        }
    }

    @Published var anchorMode: HighlightAnchorMode {
        didSet {
            UserDefaults.standard.set(anchorMode.rawValue, forKey: Keys.anchorMode)
            didChange.send()
        }
    }

    var activeHue: CGFloat {
        colorPreset == .custom ? CGFloat(customHue) : colorPreset.baseHue
    }

    var solidHighlightNSColor: NSColor {
        HighlightColorMath.displayP3Color(
            hue: activeHue,
            saturation: CGFloat(saturation),
            brightness: CGFloat(brightness),
            alpha: 1.0
        )
    }

    var fillHighlightNSColor: NSColor {
        HighlightColorMath.displayP3Color(
            hue: activeHue,
            saturation: CGFloat(saturation),
            brightness: CGFloat(brightness),
            alpha: CGFloat(opacity)
        )
    }

    var borderHighlightNSColor: NSColor {
        // Luminous neon edge: keeps full vibrancy without turning brownish/muddy
        HighlightColorMath.displayP3Color(
            hue: activeHue,
            saturation: min(1.0, CGFloat(saturation) + 0.05),
            brightness: min(1.0, CGFloat(brightness)),
            alpha: min(0.95, CGFloat(opacity) + 0.35)
        )
    }

    var solidHighlightSwiftUIColor: Color {
        Color(nsColor: solidHighlightNSColor)
    }

    var customColorBinding: Binding<Color> {
        Binding(
            get: { self.solidHighlightSwiftUIColor },
            set: { newColor in
                let ns = NSColor(newColor)
                if let p3 = ns.usingColorSpace(.displayP3) ?? ns.usingColorSpace(.sRGB) {
                    var h: CGFloat = 0
                    var s: CGFloat = 0
                    var b: CGFloat = 0
                    var a: CGFloat = 0
                    p3.getHue(&h, saturation: &s, brightness: &b, alpha: &a)
                    self.customHue = Double(h)
                    self.saturation = min(max(Double(s), Self.saturationRange.lowerBound), Self.saturationRange.upperBound)
                    self.brightness = min(max(Double(b), Self.brightnessRange.lowerBound), Self.brightnessRange.upperBound)
                    self.colorPreset = .custom
                }
            }
        )
    }

    private init() {
        let ud = UserDefaults.standard

        if ud.object(forKey: Keys.isEnabled) != nil {
            self.isEnabled = ud.bool(forKey: Keys.isEnabled)
        } else {
            self.isEnabled = true
        }

        let savedW = ud.double(forKey: Keys.width)
        self.width = savedW > 0 ? Self.clamp(CGFloat(savedW), to: Self.widthRange) : 140

        let savedH = ud.double(forKey: Keys.height)
        self.height = savedH > 0 ? Self.clamp(CGFloat(savedH), to: Self.heightRange) : 30

        let savedOpacity = ud.double(forKey: Keys.opacity)
        self.opacity = savedOpacity > 0
            ? min(max(savedOpacity, Self.opacityRange.lowerBound), Self.opacityRange.upperBound)
            : 0.45

        let savedSaturation = ud.double(forKey: Keys.saturation)
        self.saturation = savedSaturation > 0
            ? min(max(savedSaturation, Self.saturationRange.lowerBound), Self.saturationRange.upperBound)
            : 1.00

        let savedBrightness = ud.double(forKey: Keys.brightness)
        self.brightness = savedBrightness > 0
            ? min(max(savedBrightness, Self.brightnessRange.lowerBound), Self.brightnessRange.upperBound)
            : 1.00

        let savedHue = ud.object(forKey: Keys.customHue) != nil ? ud.double(forKey: Keys.customHue) : 0.160
        self.customHue = min(max(savedHue, 0.0), 1.0)

        if ud.object(forKey: Keys.showBorder) != nil {
            self.showBorder = ud.bool(forKey: Keys.showBorder)
        } else {
            self.showBorder = true
        }

        if let rawColor = ud.string(forKey: Keys.colorPreset),
           let parsed = HighlightColorPreset(rawValue: rawColor) {
            self.colorPreset = parsed
        } else {
            self.colorPreset = .neonYellow
        }

        if let rawCorner = ud.string(forKey: Keys.cornerStyle),
           let parsed = HighlightCornerStyle(rawValue: rawCorner) {
            self.cornerStyle = parsed
        } else {
            self.cornerStyle = .rounded
        }

        if let rawAnchor = ud.string(forKey: Keys.anchorMode),
           let parsed = HighlightAnchorMode(rawValue: rawAnchor) {
            self.anchorMode = parsed
        } else {
            self.anchorMode = .center
        }
    }

    func toggle() {
        isEnabled.toggle()
    }

    func applyPreset(_ preset: HighlightSizePreset) {
        width = preset.width
        height = preset.height
    }

    func adjustHeight(by delta: CGFloat) {
        height = Self.clamp(height + delta, to: Self.heightRange)
    }

    func adjustWidth(by delta: CGFloat) {
        width = Self.clamp(width + delta, to: Self.widthRange)
    }

    func resetDefaults() {
        width = 140
        height = 30
        opacity = 0.45
        saturation = 1.00
        brightness = 1.00
        showBorder = true
        colorPreset = .neonYellow
        cornerStyle = .rounded
        anchorMode = .center
    }

    private static func clamp(_ value: CGFloat, to range: ClosedRange<CGFloat>) -> CGFloat {
        min(max(value, range.lowerBound), range.upperBound)
    }
}
