import AppKit
import Foundation
import UniformTypeIdentifiers

final class AppIconCache {
    static let shared = AppIconCache()

    private let appIconCache = NSCache<NSString, NSImage>()
    private let thumbCache = NSCache<NSString, NSImage>()
    private let fileIconCache = NSCache<NSString, NSImage>()

    private init() {
        appIconCache.countLimit = 100
        thumbCache.countLimit = 250
        fileIconCache.countLimit = 150
    }

    func appIcon(forBundleID bundleID: String?) -> NSImage? {
        guard let bundleID = bundleID, !bundleID.isEmpty else { return nil }
        let key = bundleID as NSString
        if let cached = appIconCache.object(forKey: key) {
            return cached
        }
        if let appURL = NSWorkspace.shared.urlForApplication(withBundleIdentifier: bundleID) {
            let icon = NSWorkspace.shared.icon(forFile: appURL.path)
            icon.size = NSSize(width: 32, height: 32)
            appIconCache.setObject(icon, forKey: key)
            return icon
        }
        return nil
    }

    func thumbnailImage(forFileName fileName: String?) -> NSImage? {
        guard let fileName = fileName, !fileName.isEmpty else { return nil }
        let key = fileName as NSString
        if let cached = thumbCache.object(forKey: key) {
            return cached
        }
        guard let url = ClipboardDatabase.shared.mediaURL(for: fileName),
              let image = NSImage(contentsOf: url) else {
            return nil
        }
        thumbCache.setObject(image, forKey: key)
        return image
    }

    func fullImage(forFileName fileName: String?) -> NSImage? {
        guard let url = ClipboardDatabase.shared.mediaURL(for: fileName) else { return nil }
        return NSImage(contentsOf: url)
    }

    func fileIcon(forPath path: String) -> NSImage {
        let key = path as NSString
        if let cached = fileIconCache.object(forKey: key) {
            return cached
        }
        let icon: NSImage
        if FileManager.default.fileExists(atPath: path) {
            icon = NSWorkspace.shared.icon(forFile: path)
        } else {
            let ext = (path as NSString).pathExtension
            let utType = ext.isEmpty ? UTType.data : (UTType(filenameExtension: ext) ?? .data)
            icon = NSWorkspace.shared.icon(for: utType)
        }
        fileIconCache.setObject(icon, forKey: key)
        return icon
    }

    func clearThumbnails() {
        thumbCache.removeAllObjects()
    }
}
