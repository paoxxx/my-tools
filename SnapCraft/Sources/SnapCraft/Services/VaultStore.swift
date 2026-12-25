import AppKit
import Combine
import Foundation
import UniformTypeIdentifiers

/// 7 天截图保存仓库管理（严格按照 iPhone 相册顺序：从旧到新排列）
@MainActor
public final class VaultStore: ObservableObject {
    public static let shared = VaultStore()

    @Published public private(set) var items: [VaultItem] = []
    @Published public private(set) var totalStorageBytes: Int64 = 0
    @Published public var lastStatusBanner: String?

    public let rootDirectory: URL
    private let imagesDirectory: URL
    private let thumbnailsDirectory: URL
    private let indexFileURL: URL
    private let fileManager = FileManager.default
    private var cleanupTimer: Timer?
    private let thumbnailCache = NSCache<NSString, NSImage>()

    public init(baseDirectory: URL? = nil) {
        let base: URL
        if let baseDirectory {
            base = baseDirectory
        } else {
            let appSupport = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first!
            base = appSupport.appendingPathComponent("SnapCraft/Vault", isDirectory: true)
        }
        self.rootDirectory = base
        self.imagesDirectory = base.appendingPathComponent("Images", isDirectory: true)
        self.thumbnailsDirectory = base.appendingPathComponent("Thumbnails", isDirectory: true)
        self.indexFileURL = base.appendingPathComponent("index.json")

        ensureDirectories()
        loadIndex()
        purgeExpiredItems(retentionDays: AppSettings.shared.retentionDays)
        startPeriodicCleanup()
    }

    private func ensureDirectories() {
        try? fileManager.createDirectory(at: rootDirectory, withIntermediateDirectories: true)
        try? fileManager.createDirectory(at: imagesDirectory, withIntermediateDirectories: true)
        try? fileManager.createDirectory(at: thumbnailsDirectory, withIntermediateDirectories: true)
    }

    private func startPeriodicCleanup() {
        cleanupTimer?.invalidate()
        cleanupTimer = Timer.scheduledTimer(withTimeInterval: 3600, repeats: true) { [weak self] _ in
            Task { @MainActor [weak self] in
                self?.purgeExpiredItems(retentionDays: AppSettings.shared.retentionDays)
            }
        }
    }

    public func imageURL(for item: VaultItem) -> URL {
        imagesDirectory.appendingPathComponent(item.filename)
    }

    public func thumbnailURL(for item: VaultItem) -> URL {
        thumbnailsDirectory.appendingPathComponent(item.thumbnailFilename)
    }

    public func thumbnailImage(for item: VaultItem) -> NSImage? {
        let key = item.id.uuidString as NSString
        if let cached = thumbnailCache.object(forKey: key) {
            return cached
        }
        let thumbURL = thumbnailURL(for: item)
        if let image = NSImage(contentsOf: thumbURL) {
            thumbnailCache.setObject(image, forKey: key)
            return image
        }
        let fullURL = imageURL(for: item)
        if let image = NSImage(contentsOf: fullURL) {
            thumbnailCache.setObject(image, forKey: key)
            return image
        }
        return nil
    }

    public func fullImage(for item: VaultItem) -> NSImage? {
        NSImage(contentsOf: imageURL(for: item))
    }

    @discardableResult
    public func saveImage(
        _ cgImage: CGImage,
        sourceType: VaultSourceType = .screenshot,
        createdAt: Date = Date()
    ) -> VaultItem? {
        ensureDirectories()
        let id = UUID()
        let formatter = DateFormatter()
        formatter.dateFormat = "yyyyMMdd_HHmmss"
        let stamp = formatter.string(from: createdAt)
        let shortID = id.uuidString.prefix(6)

        let filename = "Snap_\(stamp)_\(shortID).png"
        let thumbFilename = "Thumb_\(stamp)_\(shortID).jpg"

        let fullURL = imagesDirectory.appendingPathComponent(filename)
        let thumbURL = thumbnailsDirectory.appendingPathComponent(thumbFilename)

        guard let pngData = Self.encodePNG(cgImage) else { return nil }
        do {
            try pngData.write(to: fullURL, options: .atomic)
        } catch {
            return nil
        }

        if let thumbData = Self.encodeThumbnailJPEG(cgImage, maxDimension: 480) {
            try? thumbData.write(to: thumbURL, options: .atomic)
        }

        let item = VaultItem(
            id: id,
            createdAt: createdAt,
            filename: filename,
            thumbnailFilename: thumbFilename,
            pixelWidth: cgImage.width,
            pixelHeight: cgImage.height,
            fileSizeBytes: Int64(pngData.count),
            sourceType: sourceType
        )

        items.append(item)
        // 严格按 iPhone 相册顺序：从旧到新排列
        items.sort { $0.createdAt < $1.createdAt }
        recalculateStorage()
        persistIndex()
        return item
    }

    @discardableResult
    public func purgeExpiredItems(retentionDays: Int = 7, now: Date = Date()) -> Int {
        let expired = items.filter { $0.isExpired(retentionDays: retentionDays, now: now) }
        guard !expired.isEmpty else { return 0 }
        let expiredIDs = Set(expired.map(\.id))
        deleteItems(ids: expiredIDs)
        return expired.count
    }

    public func deleteItems(ids: Set<UUID>) {
        guard !ids.isEmpty else { return }
        let targets = items.filter { ids.contains($0.id) }
        for item in targets {
            try? fileManager.removeItem(at: imageURL(for: item))
            try? fileManager.removeItem(at: thumbnailURL(for: item))
            thumbnailCache.removeObject(forKey: item.id.uuidString as NSString)
        }
        items.removeAll { ids.contains($0.id) }
        recalculateStorage()
        persistIndex()
    }

    public func clearAllCache() {
        let allIDs = Set(items.map(\.id))
        deleteItems(ids: allIDs)
        thumbnailCache.removeAllObjects()
        showBanner("已清空全部仓库缓存")
    }

    /// 快捷复制：单张同时写入图像数据与文件 URL，多张写入全部文件 URL 方便直接批量粘贴
    @discardableResult
    public func copyItemsToPasteboard(ids: Set<UUID>) -> Int {
        let selected = items.filter { ids.contains($0.id) }
        guard !selected.isEmpty else { return 0 }

        let pasteboard = NSPasteboard.general
        pasteboard.clearContents()

        if selected.count == 1, let single = selected.first {
            let fileURL = imageURL(for: single)
            let pbItem = NSPasteboardItem()
            if let pngData = try? Data(contentsOf: fileURL) {
                pbItem.setData(pngData, forType: .png)
                if let img = NSImage(data: pngData), let tiff = img.tiffRepresentation {
                    pbItem.setData(tiff, forType: .tiff)
                }
            }
            pbItem.setString(fileURL.absoluteString, forType: .fileURL)
            pasteboard.writeObjects([pbItem])
        } else {
            let urls = selected.map { imageURL(for: $0) as NSURL }
            pasteboard.writeObjects(urls)
        }

        showBanner("已复制 \(selected.count) 张截图到剪贴板")
        return selected.count
    }

    public func showBanner(_ message: String) {
        lastStatusBanner = message
        Task { @MainActor in
            try? await Task.sleep(for: .seconds(2.2))
            if self.lastStatusBanner == message {
                self.lastStatusBanner = nil
            }
        }
    }

    public var formattedTotalStorage: String {
        ByteCountFormatter.string(fromByteCount: totalStorageBytes, countStyle: .file)
    }

    private func loadIndex() {
        guard let data = try? Data(contentsOf: indexFileURL),
              let decoded = try? JSONDecoder().decode([VaultItem].self, from: data) else {
            items = []
            totalStorageBytes = 0
            return
        }
        // 过滤掉磁盘上已丢失的文件并保持从旧到新排序
        items = decoded
            .filter { fileManager.fileExists(atPath: imageURL(for: $0).path) }
            .sorted { $0.createdAt < $1.createdAt }
        recalculateStorage()
    }

    private func persistIndex() {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
        if let data = try? encoder.encode(items) {
            try? data.write(to: indexFileURL, options: .atomic)
        }
    }

    private func recalculateStorage() {
        totalStorageBytes = items.reduce(0) { $0 + $1.fileSizeBytes }
    }

    // MARK: - 图像编码工具

    public static func encodePNG(_ cgImage: CGImage) -> Data? {
        let rep = NSBitmapImageRep(cgImage: cgImage)
        return rep.representation(using: .png, properties: [:])
    }

    public static func encodeThumbnailJPEG(_ cgImage: CGImage, maxDimension: CGFloat) -> Data? {
        let width = CGFloat(cgImage.width)
        let height = CGFloat(cgImage.height)
        let scale = min(1.0, maxDimension / max(width, height))
        let targetW = max(1, Int(width * scale))
        let targetH = max(1, Int(height * scale))

        guard let colorSpace = cgImage.colorSpace ?? CGColorSpace(name: CGColorSpace.sRGB),
              let ctx = CGContext(
                data: nil,
                width: targetW,
                height: targetH,
                bitsPerComponent: 8,
                bytesPerRow: 0,
                space: colorSpace,
                bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
              ) else {
            return nil
        }
        ctx.interpolationQuality = .high
        ctx.draw(cgImage, in: CGRect(x: 0, y: 0, width: targetW, height: targetH))
        guard let scaled = ctx.makeImage() else { return nil }
        let rep = NSBitmapImageRep(cgImage: scaled)
        return rep.representation(using: .jpeg, properties: [.compressionFactor: 0.82])
    }
}
