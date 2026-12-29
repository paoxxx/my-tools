import AppKit
import CryptoKit
import Foundation
import SQLite3

final class ClipboardDatabase {
    static let shared = ClipboardDatabase()

    let appSupportURL: URL
    let mediaDirectoryURL: URL
    let databaseURL: URL

    private var db: OpaquePointer?
    private let queue = DispatchQueue(label: "com.appleuser.clipmemory.db", qos: .userInitiated)
    private let transient = unsafeBitCast(-1, to: sqlite3_destructor_type.self)

    private init() {
        let fm = FileManager.default
        let base = fm.urls(for: .applicationSupportDirectory, in: .userDomainMask).first!
        self.appSupportURL = base.appendingPathComponent("ClipMemory", isDirectory: true)
        self.mediaDirectoryURL = appSupportURL.appendingPathComponent("Media", isDirectory: true)
        self.databaseURL = appSupportURL.appendingPathComponent("history.sqlite")

        try? fm.createDirectory(at: appSupportURL, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
        try? fm.createDirectory(at: mediaDirectoryURL, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])

        openDatabase()
        createTables()
    }

    deinit {
        if let db = db {
            sqlite3_close(db)
        }
    }

    private func openDatabase() {
        if sqlite3_open(databaseURL.path, &db) != SQLITE_OK {
            let msg = db.flatMap { String(cString: sqlite3_errmsg($0)) } ?? "Unknown error"
            fputs("SQLite open failed: \(msg)\n", stderr)
            return
        }
        try? FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: databaseURL.path)
        execute("PRAGMA journal_mode = WAL;")
        execute("PRAGMA synchronous = NORMAL;")
        execute("PRAGMA temp_store = MEMORY;")
    }

    private func createTables() {
        let sql = """
        CREATE TABLE IF NOT EXISTS clip_items (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            type TEXT NOT NULL,
            content_hash TEXT NOT NULL UNIQUE,
            title TEXT NOT NULL,
            text_content TEXT,
            file_paths_json TEXT,
            image_file_name TEXT,
            thumbnail_file_name TEXT,
            image_width INTEGER DEFAULT 0,
            image_height INTEGER DEFAULT 0,
            byte_size INTEGER DEFAULT 0,
            char_count INTEGER DEFAULT 0,
            line_count INTEGER DEFAULT 0,
            source_app_name TEXT,
            source_app_bundle_id TEXT,
            created_at REAL NOT NULL,
            last_copied_at REAL NOT NULL,
            copy_count INTEGER DEFAULT 1,
            is_pinned INTEGER DEFAULT 0
        );
        CREATE INDEX IF NOT EXISTS idx_clip_order ON clip_items (is_pinned DESC, last_copied_at DESC);
        CREATE INDEX IF NOT EXISTS idx_clip_hash ON clip_items (content_hash);
        """
        execute(sql)
    }

    private func execute(_ sql: String) {
        guard let db = db else { return }
        var errMsg: UnsafeMutablePointer<CChar>?
        if sqlite3_exec(db, sql, nil, nil, &errMsg) != SQLITE_OK {
            if let errMsg = errMsg {
                fputs("SQLite exec error: \(String(cString: errMsg))\n", stderr)
                sqlite3_free(errMsg)
            }
        }
    }

    // MARK: - Media File Helpers

    func mediaURL(for fileName: String?) -> URL? {
        guard let fileName = fileName, !fileName.isEmpty else { return nil }
        return mediaDirectoryURL.appendingPathComponent(fileName)
    }

    func saveImageData(_ pngOrJpegData: Data, hash: String) -> (imageFileName: String, thumbFileName: String, width: Int, height: Int, byteSize: Int64)? {
        guard let image = NSImage(data: pngOrJpegData) else { return nil }
        guard let cgImage = image.cgImage(forProposedRect: nil, context: nil, hints: nil) else { return nil }

        let width = cgImage.width
        let height = cgImage.height

        let imageFileName = "\(hash).png"
        let thumbFileName = "\(hash)_thumb.png"
        let imageURL = mediaDirectoryURL.appendingPathComponent(imageFileName)
        let thumbURL = mediaDirectoryURL.appendingPathComponent(thumbFileName)

        let fm = FileManager.default
        var finalBytes = Int64(pngOrJpegData.count)

        if !fm.fileExists(atPath: imageURL.path) {
            let rep = NSBitmapImageRep(cgImage: cgImage)
            if let encoded = rep.representation(using: .png, properties: [:]) {
                try? encoded.write(to: imageURL, options: .atomic)
                try? fm.setAttributes([.posixPermissions: 0o600], ofItemAtPath: imageURL.path)
                finalBytes = Int64(encoded.count)
            } else {
                try? pngOrJpegData.write(to: imageURL, options: .atomic)
            }
        } else if let attrs = try? fm.attributesOfItem(atPath: imageURL.path),
                  let size = attrs[.size] as? NSNumber {
            finalBytes = size.int64Value
        }

        if !fm.fileExists(atPath: thumbURL.path) {
            if let thumbData = makeThumbnailPNG(from: cgImage, maxDimension: 120) {
                try? thumbData.write(to: thumbURL, options: .atomic)
                try? fm.setAttributes([.posixPermissions: 0o600], ofItemAtPath: thumbURL.path)
            }
        }

        return (imageFileName, thumbFileName, width, height, finalBytes)
    }

    private func makeThumbnailPNG(from cgImage: CGImage, maxDimension: CGFloat) -> Data? {
        let w = CGFloat(cgImage.width)
        let h = CGFloat(cgImage.height)
        guard w > 0 && h > 0 else { return nil }
        let scale = min(1.0, maxDimension / max(w, h))
        let targetW = max(1, Int(w * scale))
        let targetH = max(1, Int(h * scale))

        guard let rep = NSBitmapImageRep(
            bitmapDataPlanes: nil,
            pixelsWide: targetW,
            pixelsHigh: targetH,
            bitsPerSample: 8,
            samplesPerPixel: 4,
            hasAlpha: true,
            isPlanar: false,
            colorSpaceName: .deviceRGB,
            bytesPerRow: 0,
            bitsPerPixel: 0
        ) else { return nil }

        NSGraphicsContext.saveGraphicsState()
        guard let ctx = NSGraphicsContext(bitmapImageRep: rep) else { return nil }
        NSGraphicsContext.current = ctx
        ctx.imageInterpolation = .high
        ctx.cgContext.draw(cgImage, in: CGRect(x: 0, y: 0, width: targetW, height: targetH))
        NSGraphicsContext.restoreGraphicsState()
        return rep.representation(using: .png, properties: [:])
    }

    // MARK: - CRUD

    struct NewClipInput {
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
    }

    func upsert(_ input: NewClipInput) -> ClipItem? {
        queue.sync {
            guard let db = db else { return nil }
            let now = Date().timeIntervalSince1970

            // Check if hash exists
            var existingID: Int64?
            let checkSQL = "SELECT id FROM clip_items WHERE content_hash = ? LIMIT 1;"
            var checkStmt: OpaquePointer?
            if sqlite3_prepare_v2(db, checkSQL, -1, &checkStmt, nil) == SQLITE_OK {
                sqlite3_bind_text(checkStmt, 1, input.contentHash, -1, transient)
                if sqlite3_step(checkStmt) == SQLITE_ROW {
                    existingID = sqlite3_column_int64(checkStmt, 0)
                }
            }
            sqlite3_finalize(checkStmt)

            if let id = existingID {
                let updateSQL = """
                UPDATE clip_items
                SET last_copied_at = ?,
                    copy_count = copy_count + 1,
                    source_app_name = COALESCE(?, source_app_name),
                    source_app_bundle_id = COALESCE(?, source_app_bundle_id)
                WHERE id = ?;
                """
                var stmt: OpaquePointer?
                if sqlite3_prepare_v2(db, updateSQL, -1, &stmt, nil) == SQLITE_OK {
                    sqlite3_bind_double(stmt, 1, now)
                    bindOptionalText(stmt, index: 2, value: input.sourceAppName)
                    bindOptionalText(stmt, index: 3, value: input.sourceAppBundleID)
                    sqlite3_bind_int64(stmt, 4, id)
                    sqlite3_step(stmt)
                }
                sqlite3_finalize(stmt)
                return fetchItemLocked(id: id)
            } else {
                let filePathsJSON: String?
                if !input.filePaths.isEmpty,
                   let data = try? JSONEncoder().encode(input.filePaths),
                   let str = String(data: data, encoding: .utf8) {
                    filePathsJSON = str
                } else {
                    filePathsJSON = nil
                }

                let insertSQL = """
                INSERT INTO clip_items (
                    type, content_hash, title, text_content, file_paths_json,
                    image_file_name, thumbnail_file_name, image_width, image_height,
                    byte_size, char_count, line_count, source_app_name, source_app_bundle_id,
                    created_at, last_copied_at, copy_count, is_pinned
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0);
                """
                var stmt: OpaquePointer?
                if sqlite3_prepare_v2(db, insertSQL, -1, &stmt, nil) == SQLITE_OK {
                    sqlite3_bind_text(stmt, 1, input.type.rawValue, -1, transient)
                    sqlite3_bind_text(stmt, 2, input.contentHash, -1, transient)
                    sqlite3_bind_text(stmt, 3, input.title, -1, transient)
                    bindOptionalText(stmt, index: 4, value: input.textContent)
                    bindOptionalText(stmt, index: 5, value: filePathsJSON)
                    bindOptionalText(stmt, index: 6, value: input.imageFileName)
                    bindOptionalText(stmt, index: 7, value: input.thumbnailFileName)
                    sqlite3_bind_int(stmt, 8, Int32(input.imageWidth))
                    sqlite3_bind_int(stmt, 9, Int32(input.imageHeight))
                    sqlite3_bind_int64(stmt, 10, input.byteSize)
                    sqlite3_bind_int(stmt, 11, Int32(input.charCount))
                    sqlite3_bind_int(stmt, 12, Int32(input.lineCount))
                    bindOptionalText(stmt, index: 13, value: input.sourceAppName)
                    bindOptionalText(stmt, index: 14, value: input.sourceAppBundleID)
                    sqlite3_bind_double(stmt, 15, now)
                    sqlite3_bind_double(stmt, 16, now)
                    if sqlite3_step(stmt) == SQLITE_DONE {
                        let newID = sqlite3_last_insert_rowid(db)
                        sqlite3_finalize(stmt)
                        return fetchItemLocked(id: newID)
                    }
                }
                sqlite3_finalize(stmt)
                return nil
            }
        }
    }

    func fetchAll(limit: Int = 800) -> [ClipItem] {
        queue.sync {
            guard let db = db else { return [] }
            let sql = """
            SELECT id, type, content_hash, title, text_content, file_paths_json,
                   image_file_name, thumbnail_file_name, image_width, image_height,
                   byte_size, char_count, line_count, source_app_name, source_app_bundle_id,
                   created_at, last_copied_at, copy_count, is_pinned
            FROM clip_items
            ORDER BY is_pinned DESC, last_copied_at DESC
            LIMIT ?;
            """
            var stmt: OpaquePointer?
            var items: [ClipItem] = []
            if sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK {
                sqlite3_bind_int(stmt, 1, Int32(limit))
                while sqlite3_step(stmt) == SQLITE_ROW {
                    if let item = parseRow(stmt) {
                        items.append(item)
                    }
                }
            }
            sqlite3_finalize(stmt)
            return items
        }
    }

    func touchItem(id: Int64) {
        queue.sync {
            guard let db = db else { return }
            let sql = "UPDATE clip_items SET last_copied_at = ?, copy_count = copy_count + 1 WHERE id = ?;"
            var stmt: OpaquePointer?
            if sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK {
                sqlite3_bind_double(stmt, 1, Date().timeIntervalSince1970)
                sqlite3_bind_int64(stmt, 2, id)
                sqlite3_step(stmt)
            }
            sqlite3_finalize(stmt)
        }
    }

    func setPinned(id: Int64, pinned: Bool) {
        queue.sync {
            guard let db = db else { return }
            let sql = "UPDATE clip_items SET is_pinned = ? WHERE id = ?;"
            var stmt: OpaquePointer?
            if sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK {
                sqlite3_bind_int(stmt, 1, pinned ? 1 : 0)
                sqlite3_bind_int64(stmt, 2, id)
                sqlite3_step(stmt)
            }
            sqlite3_finalize(stmt)
        }
    }

    func deleteItem(id: Int64) {
        queue.sync {
            guard let db = db else { return }
            if let existing = fetchItemLocked(id: id) {
                removeMediaFiles(for: existing)
            }
            let sql = "DELETE FROM clip_items WHERE id = ?;"
            var stmt: OpaquePointer?
            if sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK {
                sqlite3_bind_int64(stmt, 1, id)
                sqlite3_step(stmt)
            }
            sqlite3_finalize(stmt)
        }
    }

    func clearUnpinned() {
        queue.sync {
            guard let db = db else { return }
            let selectSQL = "SELECT image_file_name, thumbnail_file_name FROM clip_items WHERE is_pinned = 0 AND image_file_name IS NOT NULL;"
            var stmt: OpaquePointer?
            if sqlite3_prepare_v2(db, selectSQL, -1, &stmt, nil) == SQLITE_OK {
                while sqlite3_step(stmt) == SQLITE_ROW {
                    let img = optionalText(stmt, index: 0)
                    let thumb = optionalText(stmt, index: 1)
                    removeMediaFile(named: img)
                    removeMediaFile(named: thumb)
                }
            }
            sqlite3_finalize(stmt)

            execute("DELETE FROM clip_items WHERE is_pinned = 0;")
            execute("VACUUM;")
        }
    }

    /// Prunes expired unpinned entries (Raycast-style retention) and enforces media cache size cap.
    @discardableResult
    func pruneCache(retention: RetentionPeriod, maxMediaBytes: Int64?) -> Int {
        queue.sync {
            guard let db = db else { return 0 }
            var removedCount = 0

            // 1. Prune by retention time (unpinned only)
            if let interval = retention.timeInterval {
                let cutoff = Date().timeIntervalSince1970 - interval
                let selectSQL = "SELECT id, image_file_name, thumbnail_file_name FROM clip_items WHERE is_pinned = 0 AND last_copied_at < ?;"
                var stmt: OpaquePointer?
                var idsToDelete: [Int64] = []
                if sqlite3_prepare_v2(db, selectSQL, -1, &stmt, nil) == SQLITE_OK {
                    sqlite3_bind_double(stmt, 1, cutoff)
                    while sqlite3_step(stmt) == SQLITE_ROW {
                        idsToDelete.append(sqlite3_column_int64(stmt, 0))
                        removeMediaFile(named: optionalText(stmt, index: 1))
                        removeMediaFile(named: optionalText(stmt, index: 2))
                    }
                }
                sqlite3_finalize(stmt)

                if !idsToDelete.isEmpty {
                    let delSQL = "DELETE FROM clip_items WHERE is_pinned = 0 AND last_copied_at < ?;"
                    var delStmt: OpaquePointer?
                    if sqlite3_prepare_v2(db, delSQL, -1, &delStmt, nil) == SQLITE_OK {
                        sqlite3_bind_double(delStmt, 1, cutoff)
                        sqlite3_step(delStmt)
                    }
                    sqlite3_finalize(delStmt)
                    removedCount += idsToDelete.count
                }
            }

            // 2. Enforce max media disk cap (oldest unpinned images first)
            if let cap = maxMediaBytes {
                var currentMediaBytes = calculateDirectorySize(mediaDirectoryURL)
                if currentMediaBytes > cap {
                    let oldestSQL = """
                    SELECT id, image_file_name, thumbnail_file_name, byte_size
                    FROM clip_items
                    WHERE is_pinned = 0 AND type = 'image'
                    ORDER BY last_copied_at ASC;
                    """
                    var stmt: OpaquePointer?
                    var idsToDelete: [Int64] = []
                    if sqlite3_prepare_v2(db, oldestSQL, -1, &stmt, nil) == SQLITE_OK {
                        while sqlite3_step(stmt) == SQLITE_ROW && currentMediaBytes > cap {
                            let id = sqlite3_column_int64(stmt, 0)
                            let img = optionalText(stmt, index: 1)
                            let thumb = optionalText(stmt, index: 2)
                            let bytes = sqlite3_column_int64(stmt, 3)
                            idsToDelete.append(id)
                            removeMediaFile(named: img)
                            removeMediaFile(named: thumb)
                            currentMediaBytes = max(0, currentMediaBytes - bytes)
                        }
                    }
                    sqlite3_finalize(stmt)

                    for id in idsToDelete {
                        let delSQL = "DELETE FROM clip_items WHERE id = ?;"
                        var delStmt: OpaquePointer?
                        if sqlite3_prepare_v2(db, delSQL, -1, &delStmt, nil) == SQLITE_OK {
                            sqlite3_bind_int64(delStmt, 1, id)
                            sqlite3_step(delStmt)
                        }
                        sqlite3_finalize(delStmt)
                        removedCount += 1
                    }
                }
            }

            // 3. Clean orphan media files
            cleanupOrphanMediaFilesLocked()
            return removedCount
        }
    }

    func computeCacheStats() -> CacheStats {
        queue.sync {
            guard let db = db else { return CacheStats() }
            var stats = CacheStats()

            let sql = """
            SELECT
                COUNT(*),
                SUM(CASE WHEN type IN ('text', 'link', 'color') THEN 1 ELSE 0 END),
                SUM(CASE WHEN type = 'image' THEN 1 ELSE 0 END),
                SUM(CASE WHEN type = 'file' THEN 1 ELSE 0 END),
                SUM(CASE WHEN is_pinned = 1 THEN 1 ELSE 0 END)
            FROM clip_items;
            """
            var stmt: OpaquePointer?
            if sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK {
                if sqlite3_step(stmt) == SQLITE_ROW {
                    stats.totalCount = Int(sqlite3_column_int(stmt, 0))
                    stats.textCount = Int(sqlite3_column_int(stmt, 1))
                    stats.imageCount = Int(sqlite3_column_int(stmt, 2))
                    stats.fileCount = Int(sqlite3_column_int(stmt, 3))
                    stats.pinnedCount = Int(sqlite3_column_int(stmt, 4))
                }
            }
            sqlite3_finalize(stmt)

            let fm = FileManager.default
            var dbBytes: Int64 = 0
            for suffix in ["", "-wal", "-shm"] {
                let path = databaseURL.path + suffix
                if let attrs = try? fm.attributesOfItem(atPath: path),
                   let size = attrs[.size] as? NSNumber {
                    dbBytes += size.int64Value
                }
            }
            stats.databaseBytes = dbBytes
            stats.mediaBytes = calculateDirectorySize(mediaDirectoryURL)
            return stats
        }
    }

    // MARK: - Private Helpers

    private func fetchItemLocked(id: Int64) -> ClipItem? {
        guard let db = db else { return nil }
        let sql = """
        SELECT id, type, content_hash, title, text_content, file_paths_json,
               image_file_name, thumbnail_file_name, image_width, image_height,
               byte_size, char_count, line_count, source_app_name, source_app_bundle_id,
               created_at, last_copied_at, copy_count, is_pinned
        FROM clip_items WHERE id = ? LIMIT 1;
        """
        var stmt: OpaquePointer?
        var item: ClipItem?
        if sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK {
            sqlite3_bind_int64(stmt, 1, id)
            if sqlite3_step(stmt) == SQLITE_ROW {
                item = parseRow(stmt)
            }
        }
        sqlite3_finalize(stmt)
        return item
    }

    private func parseRow(_ stmt: OpaquePointer?) -> ClipItem? {
        guard let stmt = stmt else { return nil }
        let id = sqlite3_column_int64(stmt, 0)
        let typeStr = optionalText(stmt, index: 1) ?? "text"
        let type = ClipContentType(rawValue: typeStr) ?? .text
        let hash = optionalText(stmt, index: 2) ?? ""
        let title = optionalText(stmt, index: 3) ?? ""
        let textContent = optionalText(stmt, index: 4)
        let filePathsJSON = optionalText(stmt, index: 5)
        var filePaths: [String] = []
        if let json = filePathsJSON, let data = json.data(using: .utf8),
           let decoded = try? JSONDecoder().decode([String].self, from: data) {
            filePaths = decoded
        }
        let imageFileName = optionalText(stmt, index: 6)
        let thumbnailFileName = optionalText(stmt, index: 7)
        let imageWidth = Int(sqlite3_column_int(stmt, 8))
        let imageHeight = Int(sqlite3_column_int(stmt, 9))
        let byteSize = sqlite3_column_int64(stmt, 10)
        let charCount = Int(sqlite3_column_int(stmt, 11))
        let lineCount = Int(sqlite3_column_int(stmt, 12))
        let sourceAppName = optionalText(stmt, index: 13)
        let sourceAppBundleID = optionalText(stmt, index: 14)
        let createdAt = Date(timeIntervalSince1970: sqlite3_column_double(stmt, 15))
        let lastCopiedAt = Date(timeIntervalSince1970: sqlite3_column_double(stmt, 16))
        let copyCount = Int(sqlite3_column_int(stmt, 17))
        let isPinned = sqlite3_column_int(stmt, 18) != 0

        return ClipItem(
            id: id,
            type: type,
            contentHash: hash,
            title: title,
            textContent: textContent,
            filePaths: filePaths,
            imageFileName: imageFileName,
            thumbnailFileName: thumbnailFileName,
            imageWidth: imageWidth,
            imageHeight: imageHeight,
            byteSize: byteSize,
            charCount: charCount,
            lineCount: lineCount,
            sourceAppName: sourceAppName,
            sourceAppBundleID: sourceAppBundleID,
            createdAt: createdAt,
            lastCopiedAt: lastCopiedAt,
            copyCount: copyCount,
            isPinned: isPinned
        )
    }

    private func bindOptionalText(_ stmt: OpaquePointer?, index: Int32, value: String?) {
        if let value = value {
            sqlite3_bind_text(stmt, index, value, -1, transient)
        } else {
            sqlite3_bind_null(stmt, index)
        }
    }

    private func optionalText(_ stmt: OpaquePointer?, index: Int32) -> String? {
        guard let cStr = sqlite3_column_text(stmt, index) else { return nil }
        return String(cString: cStr)
    }

    private func removeMediaFiles(for item: ClipItem) {
        removeMediaFile(named: item.imageFileName)
        removeMediaFile(named: item.thumbnailFileName)
    }

    private func removeMediaFile(named name: String?) {
        guard let url = mediaURL(for: name) else { return }
        try? FileManager.default.removeItem(at: url)
    }

    private func cleanupOrphanMediaFilesLocked() {
        guard let db = db else { return }
        var referenced = Set<String>()
        let sql = "SELECT image_file_name, thumbnail_file_name FROM clip_items WHERE image_file_name IS NOT NULL OR thumbnail_file_name IS NOT NULL;"
        var stmt: OpaquePointer?
        if sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK {
            while sqlite3_step(stmt) == SQLITE_ROW {
                if let img = optionalText(stmt, index: 0) { referenced.insert(img) }
                if let thumb = optionalText(stmt, index: 1) { referenced.insert(thumb) }
            }
        }
        sqlite3_finalize(stmt)

        let fm = FileManager.default
        if let files = try? fm.contentsOfDirectory(atPath: mediaDirectoryURL.path) {
            for file in files where !referenced.contains(file) {
                try? fm.removeItem(at: mediaDirectoryURL.appendingPathComponent(file))
            }
        }
    }

    private func calculateDirectorySize(_ url: URL) -> Int64 {
        let fm = FileManager.default
        guard let enumerator = fm.enumerator(at: url, includingPropertiesForKeys: [.fileSizeKey]) else {
            return 0
        }
        var total: Int64 = 0
        for case let fileURL as URL in enumerator {
            if let values = try? fileURL.resourceValues(forKeys: [.fileSizeKey]),
               let size = values.fileSize {
                total += Int64(size)
            }
        }
        return total
    }

    static func sha256Hex(_ data: Data) -> String {
        let digest = SHA256.hash(data: data)
        return digest.map { String(format: "%02x", $0) }.joined()
    }
}
