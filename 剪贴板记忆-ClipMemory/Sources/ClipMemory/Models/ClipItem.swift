import AppKit
import Foundation
import SwiftUI

enum ClipContentType: String, CaseIterable, Codable, Identifiable {
    case text
    case image
    case file
    case link
    case color

    var id: String { rawValue }

    var displayName: String {
        switch self {
        case .text: return "文本"
        case .image: return "图片"
        case .file: return "文件"
        case .link: return "链接"
        case .color: return "颜色"
        }
    }

    var symbolName: String {
        switch self {
        case .text: return "doc.text"
        case .image: return "photo"
        case .file: return "doc"
        case .link: return "link"
        case .color: return "paintpalette"
        }
    }
}

enum ClipFilter: String, CaseIterable, Identifiable {
    case all
    case pinned
    case text
    case image
    case file
    case link
    case color

    var id: String { rawValue }

    var displayName: String {
        switch self {
        case .all: return "全部类型"
        case .pinned: return "已置顶"
        case .text: return "文本"
        case .image: return "图片"
        case .file: return "文件"
        case .link: return "链接"
        case .color: return "颜色"
        }
    }

    func matches(_ item: ClipItem) -> Bool {
        switch self {
        case .all: return true
        case .pinned: return item.isPinned
        case .text: return item.type == .text
        case .image: return item.type == .image
        case .file: return item.type == .file
        case .link: return item.type == .link
        case .color: return item.type == .color
        }
    }
}

struct ClipItem: Identifiable, Equatable, Hashable {
    let id: Int64
    let type: ClipContentType
    let contentHash: String
    let title: String
    let textContent: String?
    let filePaths: [String]
    let imageFileName: String?
    let thumbnailFileName: String?
    let imageWidth: Int
    let imageHeight: Int
    let byteSize: Int64
    let charCount: Int
    let lineCount: Int
    let sourceAppName: String?
    let sourceAppBundleID: String?
    let createdAt: Date
    let lastCopiedAt: Date
    let copyCount: Int
    let isPinned: Bool

    var formattedByteSize: String {
        ByteCountFormatter.string(fromByteCount: max(0, byteSize), countStyle: .file)
    }

    var formattedDimensions: String? {
        guard imageWidth > 0 && imageHeight > 0 else { return nil }
        return "\(imageWidth) × \(imageHeight)"
    }

    var formattedCopiedTime: String {
        let cal = Calendar.current
        let timeFmt = DateFormatter()
        timeFmt.locale = Locale(identifier: "zh_CN")
        if cal.isDateInToday(lastCopiedAt) {
            timeFmt.dateFormat = "今天 HH:mm:ss"
        } else if cal.isDateInYesterday(lastCopiedAt) {
            timeFmt.dateFormat = "昨天 HH:mm:ss"
        } else if cal.component(.year, from: lastCopiedAt) == cal.component(.year, from: Date()) {
            timeFmt.dateFormat = "M月d日 HH:mm"
        } else {
            timeFmt.dateFormat = "yyyy年M月d日 HH:mm"
        }
        return timeFmt.string(from: lastCopiedAt)
    }

    var dateSectionTitle: String {
        if isPinned { return "已置顶" }
        let cal = Calendar.current
        if cal.isDateInToday(lastCopiedAt) { return "今天" }
        if cal.isDateInYesterday(lastCopiedAt) { return "昨天" }
        if let sevenDaysAgo = cal.date(byAdding: .day, value: -7, to: cal.startOfDay(for: Date())),
           lastCopiedAt >= sevenDaysAgo {
            return "最近 7 天"
        }
        return "更早"
    }

    var parsedURL: URL? {
        guard type == .link, let text = textContent?.trimmingCharacters(in: .whitespacesAndNewlines) else {
            return nil
        }
        return URL(string: text)
    }

    var parsedNSColor: NSColor? {
        guard type == .color, let raw = textContent?.trimmingCharacters(in: .whitespacesAndNewlines) else {
            return nil
        }
        return ColorParser.parse(raw)
    }

    var existingFileURLs: [URL] {
        filePaths.compactMap { path in
            let url = URL(fileURLWithPath: path)
            return FileManager.default.fileExists(atPath: path) ? url : nil
        }
    }

    var allFileURLs: [URL] {
        filePaths.map { URL(fileURLWithPath: $0) }
    }
}

struct TargetAppInfo: Equatable {
    let name: String
    let bundleIdentifier: String?
    let processIdentifier: pid_t
    let icon: NSImage?

    static func == (lhs: TargetAppInfo, rhs: TargetAppInfo) -> Bool {
        lhs.processIdentifier == rhs.processIdentifier &&
        lhs.bundleIdentifier == rhs.bundleIdentifier &&
        lhs.name == rhs.name
    }
}

struct CacheStats: Equatable {
    var totalCount: Int = 0
    var textCount: Int = 0
    var imageCount: Int = 0
    var fileCount: Int = 0
    var pinnedCount: Int = 0
    var databaseBytes: Int64 = 0
    var mediaBytes: Int64 = 0

    var totalBytes: Int64 { databaseBytes + mediaBytes }

    var formattedTotalSize: String {
        ByteCountFormatter.string(fromByteCount: totalBytes, countStyle: .file)
    }

    var formattedDatabaseSize: String {
        ByteCountFormatter.string(fromByteCount: databaseBytes, countStyle: .file)
    }

    var formattedMediaSize: String {
        ByteCountFormatter.string(fromByteCount: mediaBytes, countStyle: .file)
    }
}

enum ColorParser {
    static func parse(_ string: String) -> NSColor? {
        let trimmed = string.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.hasPrefix("#") {
            let hex = String(trimmed.dropFirst())
            var value: UInt64 = 0
            guard Scanner(string: hex).scanHexInt64(&value) else { return nil }
            switch hex.count {
            case 3:
                let r = CGFloat((value & 0xF00) >> 8) / 15.0
                let g = CGFloat((value & 0x0F0) >> 4) / 15.0
                let b = CGFloat(value & 0x00F) / 15.0
                return NSColor(calibratedRed: r, green: g, blue: b, alpha: 1.0)
            case 6:
                let r = CGFloat((value & 0xFF0000) >> 16) / 255.0
                let g = CGFloat((value & 0x00FF00) >> 8) / 255.0
                let b = CGFloat(value & 0x0000FF) / 255.0
                return NSColor(calibratedRed: r, green: g, blue: b, alpha: 1.0)
            case 8:
                let r = CGFloat((value & 0xFF000000) >> 24) / 255.0
                let g = CGFloat((value & 0x00FF0000) >> 16) / 255.0
                let b = CGFloat((value & 0x0000FF00) >> 8) / 255.0
                let a = CGFloat(value & 0x000000FF) / 255.0
                return NSColor(calibratedRed: r, green: g, blue: b, alpha: a)
            default:
                return nil
            }
        }

        let lower = trimmed.lowercased()
        if lower.hasPrefix("rgb(") || lower.hasPrefix("rgba("), lower.hasSuffix(")") {
            let inner = lower
                .replacingOccurrences(of: "rgba(", with: "")
                .replacingOccurrences(of: "rgb(", with: "")
                .dropLast()
            let parts = inner.split(separator: ",").map { $0.trimmingCharacters(in: .whitespaces) }
            guard parts.count == 3 || parts.count == 4,
                  let r = Double(parts[0]), let g = Double(parts[1]), let b = Double(parts[2]),
                  r >= 0, r <= 255, g >= 0, g <= 255, b >= 0, b <= 255 else {
                return nil
            }
            let a = parts.count == 4 ? (Double(parts[3]) ?? 1.0) : 1.0
            guard a >= 0, a <= 1 else { return nil }
            return NSColor(calibratedRed: r / 255.0, green: g / 255.0, blue: b / 255.0, alpha: a)
        }
        return nil
    }
}
