import AppKit
import Carbon
import SwiftUI

// MARK: - 截图工具栏功能项（已隐藏确认与取消按钮：单击选区内快速确认，Esc 快速取消；全部支持自定义排序）

public enum CaptureToolType: String, CaseIterable, Codable, Identifiable, Hashable {
    case rectangle
    case ellipse
    case arrow
    case pen
    case text
    case aspectRatio
    case ocr
    case translate

    public var id: String { rawValue }

    public var displayName: String {
        switch self {
        case .rectangle: return "矩形标注"
        case .ellipse: return "圆形标注"
        case .arrow: return "箭头标注"
        case .pen: return "画笔标注"
        case .text: return "添加文字"
        case .aspectRatio: return "固定此区域（下次默认该尺寸）"
        case .ocr: return "提取文字 (OCR)"
        case .translate: return "原位英译中（再次点击切回原文）"
        }
    }

    public var systemImage: String {
        switch self {
        case .rectangle: return "rectangle"
        case .ellipse: return "circle"
        case .arrow: return "arrow.up.right"
        case .pen: return "scribble.variable"
        case .text: return "textformat"
        case .aspectRatio: return "pin"
        case .ocr: return "text.viewfinder"
        case .translate: return "translate"
        }
    }

    public var isDrawingTool: Bool {
        switch self {
        case .rectangle, .ellipse, .arrow, .pen, .text: return true
        default: return false
        }
    }

    /// 默认顺序（极简 8 图标）
    public static var defaultOrder: [CaptureToolType] {
        [.rectangle, .ellipse, .arrow, .pen, .text, .aspectRatio, .ocr, .translate]
    }
}

// MARK: - 持久化矩形（用于记忆固定选区大小与位置）

public struct CodableRect: Codable, Equatable {
    public var x: Double
    public var y: Double
    public var width: Double
    public var height: Double

    public init(rect: CGRect) {
        self.x = rect.origin.x
        self.y = rect.origin.y
        self.width = rect.size.width
        self.height = rect.size.height
    }

    public var cgRect: CGRect {
        CGRect(x: x, y: y, width: width, height: height)
    }
}

// MARK: - 标注数据结构

public enum AnnotationToolKind: String, Codable {
    case rectangle
    case ellipse
    case arrow
    case pen
    case text
}

public struct AnnotationItem: Identifiable, Equatable {
    public let id: UUID
    public var kind: AnnotationToolKind
    /// 对于几何/画笔是关键点；对于 `.text`，`points[0]` 为文字块左上角坐标（AppKit 左下原点坐标系）
    public var points: [CGPoint]
    public var color: NSColor
    public var lineWidth: CGFloat
    public var text: String?
    public var fontSize: CGFloat

    public init(
        id: UUID = UUID(),
        kind: AnnotationToolKind,
        points: [CGPoint],
        color: NSColor,
        lineWidth: CGFloat,
        text: String? = nil,
        fontSize: CGFloat = 20.0
    ) {
        self.id = id
        self.kind = kind
        self.points = points
        self.color = color
        self.lineWidth = lineWidth
        self.text = text
        self.fontSize = fontSize
    }

    public var boundingRect: CGRect {
        guard let first = points.first, let last = points.last else { return .zero }
        return CGRect(
            x: min(first.x, last.x),
            y: min(first.y, last.y),
            width: abs(last.x - first.x),
            height: abs(last.y - first.y)
        )
    }
}

// MARK: - 固定比例预设（保留用于设置兼容）

public enum AspectRatioPreset: String, CaseIterable, Codable, Identifiable, Hashable {
    case free
    case r16x9
    case r4x3
    case r1x1
    case r3x2
    case r9x16
    case custom

    public var id: String { rawValue }

    public var title: String {
        switch self {
        case .free: return "自由"
        case .r16x9: return "16:9"
        case .r4x3: return "4:3"
        case .r1x1: return "1:1"
        case .r3x2: return "3:2"
        case .r9x16: return "9:16"
        case .custom: return "自定义"
        }
    }

    public func ratio(customWidth: Double, customHeight: Double) -> CGFloat? {
        switch self {
        case .free: return nil
        case .r16x9: return 16.0 / 9.0
        case .r4x3: return 4.0 / 3.0
        case .r1x1: return 1.0
        case .r3x2: return 3.0 / 2.0
        case .r9x16: return 9.0 / 16.0
        case .custom:
            guard customWidth > 0, customHeight > 0 else { return 16.0 / 9.0 }
            return CGFloat(customWidth / customHeight)
        }
    }
}

// MARK: - 全局快捷键配置

public struct HotKeyConfig: Codable, Equatable {
    public var keyCode: UInt32
    public var carbonModifiers: UInt32

    public static let defaultCapture = HotKeyConfig(
        keyCode: UInt32(kVK_ANSI_A),
        carbonModifiers: UInt32(controlKey)
    )

    public init(keyCode: UInt32, carbonModifiers: UInt32) {
        self.keyCode = keyCode
        self.carbonModifiers = carbonModifiers
    }

    public var displayString: String {
        var parts: [String] = []
        if carbonModifiers & UInt32(controlKey) != 0 { parts.append("⌃") }
        if carbonModifiers & UInt32(optionKey) != 0 { parts.append("⌥") }
        if carbonModifiers & UInt32(shiftKey) != 0 { parts.append("⇧") }
        if carbonModifiers & UInt32(cmdKey) != 0 { parts.append("⌘") }
        parts.append(KeyCodeMapper.string(for: keyCode))
        return parts.joined(separator: " ")
    }

    public var readableDescription: String {
        var parts: [String] = []
        if carbonModifiers & UInt32(controlKey) != 0 { parts.append("Control") }
        if carbonModifiers & UInt32(optionKey) != 0 { parts.append("Option") }
        if carbonModifiers & UInt32(shiftKey) != 0 { parts.append("Shift") }
        if carbonModifiers & UInt32(cmdKey) != 0 { parts.append("Command") }
        parts.append(KeyCodeMapper.string(for: keyCode))
        return parts.joined(separator: " + ")
    }

    public static func carbonModifiers(from flags: NSEvent.ModifierFlags) -> UInt32 {
        var mods: UInt32 = 0
        if flags.contains(.control) { mods |= UInt32(controlKey) }
        if flags.contains(.option) { mods |= UInt32(optionKey) }
        if flags.contains(.shift) { mods |= UInt32(shiftKey) }
        if flags.contains(.command) { mods |= UInt32(cmdKey) }
        return mods
    }
}

public enum KeyCodeMapper {
    public static func string(for keyCode: UInt32) -> String {
        switch Int(keyCode) {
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
        case kVK_Space: return "Space"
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

// MARK: - 仓库图片记录

public enum VaultSourceType: String, Codable {
    case screenshot
    case continuous
    case translated

    public var label: String {
        switch self {
        case .screenshot: return "普通截图"
        case .continuous: return "固定区连拍"
        case .translated: return "翻译截图"
        }
    }
}

public struct VaultItem: Identifiable, Codable, Equatable, Hashable {
    public let id: UUID
    public let createdAt: Date
    public let filename: String
    public let thumbnailFilename: String
    public let pixelWidth: Int
    public let pixelHeight: Int
    public let fileSizeBytes: Int64
    public let sourceType: VaultSourceType

    public init(
        id: UUID = UUID(),
        createdAt: Date = Date(),
        filename: String,
        thumbnailFilename: String,
        pixelWidth: Int,
        pixelHeight: Int,
        fileSizeBytes: Int64,
        sourceType: VaultSourceType
    ) {
        self.id = id
        self.createdAt = createdAt
        self.filename = filename
        self.thumbnailFilename = thumbnailFilename
        self.pixelWidth = pixelWidth
        self.pixelHeight = pixelHeight
        self.fileSizeBytes = fileSizeBytes
        self.sourceType = sourceType
    }

    public func remainingDays(retentionDays: Int, now: Date = Date()) -> Int {
        let expireDate = createdAt.addingTimeInterval(TimeInterval(retentionDays * 86_400))
        let seconds = expireDate.timeIntervalSince(now)
        return max(0, Int(ceil(seconds / 86_400)))
    }

    public func isExpired(retentionDays: Int, now: Date = Date()) -> Bool {
        let expireDate = createdAt.addingTimeInterval(TimeInterval(retentionDays * 86_400))
        return now >= expireDate
    }
}

// MARK: - 翻译引擎模式

public enum TranslationEngineMode: String, CaseIterable, Codable, Identifiable {
    case auto
    case appleOffline
    case onlineFree
    case customAPI

    public var id: String { rawValue }

    public var title: String {
        switch self {
        case .auto: return "自动（优先系统离线 + 免费在线兜底）"
        case .appleOffline: return "仅 macOS 系统离线翻译"
        case .onlineFree: return "免费在线翻译（免配置）"
        case .customAPI: return "自定义大模型 / OpenAI 兼容 API"
        }
    }
}

// MARK: - OCR 文本块

public struct RecognizedTextBlock: Identifiable, Equatable {
    public let id: UUID
    public let text: String
    /// Vision 归一化坐标（左下角为原点，0...1）
    public let normalizedBox: CGRect
    public var translatedText: String?

    public init(
        id: UUID = UUID(),
        text: String,
        normalizedBox: CGRect,
        translatedText: String? = nil
    ) {
        self.id = id
        self.text = text
        self.normalizedBox = normalizedBox
        self.translatedText = translatedText
    }
}
