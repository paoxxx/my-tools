import AppKit
import CoreGraphics
import ScreenCaptureKit

public struct CapturedScreenSnapshot {
    public let image: CGImage
    public let screen: NSScreen
    public let backingScaleFactor: CGFloat
    public let windows: [DetectedWindowInfo]
}

public enum ScreenCaptureError: LocalizedError {
    case permissionDenied
    case displayNotFound
    case captureFailed(String)

    public var errorDescription: String? {
        switch self {
        case .permissionDenied:
            return "未获得“录屏与系统录音”权限。请在 系统设置 → 隐私与安全性 → 录屏与系统录音 (Screen & System Audio Recording) 中勾选 SnapCraft 后重试。"
        case .displayNotFound:
            return "未能找到当前鼠标所在的显示器。"
        case .captureFailed(let reason):
            return "屏幕截取失败：\(reason)"
        }
    }
}

/// 基于 macOS 15 ScreenCaptureKit 的高清 Retina 屏幕截图引擎
@MainActor
public final class ScreenCaptureService {
    public static let shared = ScreenCaptureService()

    private init() {}

    public func hasScreenCapturePermission() -> Bool {
        CGPreflightScreenCaptureAccess()
    }

    public func requestPermissionIfNeeded() -> Bool {
        if CGPreflightScreenCaptureAccess() {
            return true
        }
        return CGRequestScreenCaptureAccess()
    }

    /// 获取当前鼠标光标所在的屏幕，找不到则返回主屏幕
    public func activeScreenForMouse() -> NSScreen {
        let mouseLocation = NSEvent.mouseLocation
        return NSScreen.screens.first(where: { NSMouseInRect(mouseLocation, $0.frame, false) })
            ?? NSScreen.main
            ?? NSScreen.screens[0]
    }

    /// 截取指定屏幕的完整高清静态图（可排除指定窗口 ID，如连拍取景框）
    public func captureScreen(
        _ targetScreen: NSScreen? = nil,
        excludingWindowNumbers: Set<Int> = []
    ) async throws -> CapturedScreenSnapshot {
        let screen = targetScreen ?? activeScreenForMouse()
        guard let displayID = screen.displayID else {
            throw ScreenCaptureError.displayNotFound
        }

        let content: SCShareableContent
        do {
            content = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: true)
        } catch {
            if !CGPreflightScreenCaptureAccess() {
                CGRequestScreenCaptureAccess()
                throw ScreenCaptureError.permissionDenied
            }
            throw ScreenCaptureError.captureFailed(error.localizedDescription)
        }

        guard let scDisplay = content.displays.first(where: { $0.displayID == displayID }) ?? content.displays.first else {
            throw ScreenCaptureError.displayNotFound
        }

        let excludedWindows = content.windows.filter { excludingWindowNumbers.contains(Int($0.windowID)) }
        let filter = SCContentFilter(display: scDisplay, excludingWindows: excludedWindows)

        let scale = screen.backingScaleFactor
        let config = SCStreamConfiguration()
        config.width = Int(screen.frame.width * scale)
        config.height = Int(screen.frame.height * scale)
        config.showsCursor = false
        config.scalesToFit = true
        config.captureResolution = .best
        config.pixelFormat = kCVPixelFormatType_32BGRA

        do {
            let cgImage = try await SCScreenshotManager.captureImage(contentFilter: filter, configuration: config)
            let detectedWindows = Self.visibleWindows(on: screen, excludingWindowNumbers: excludingWindowNumbers)
            return CapturedScreenSnapshot(
                image: cgImage,
                screen: screen,
                backingScaleFactor: scale,
                windows: detectedWindows
            )
        } catch {
            if !CGPreflightScreenCaptureAccess() {
                CGRequestScreenCaptureAccess()
                throw ScreenCaptureError.permissionDenied
            }
            throw ScreenCaptureError.captureFailed(error.localizedDescription)
        }
    }

    /// 实时截取全局屏幕坐标 rect（AppKit 坐标系，左下角原点）中的区域图像
    public func captureRegion(
        globalRect: CGRect,
        excludingWindowNumbers: Set<Int> = []
    ) async throws -> CGImage {
        let center = CGPoint(x: globalRect.midX, y: globalRect.midY)
        let screen = NSScreen.screens.first(where: { NSMouseInRect(center, $0.frame, false) })
            ?? activeScreenForMouse()

        let snapshot = try await captureScreen(screen, excludingWindowNumbers: excludingWindowNumbers)
        let localRect = CGRect(
            x: globalRect.origin.x - screen.frame.origin.x,
            y: globalRect.origin.y - screen.frame.origin.y,
            width: globalRect.width,
            height: globalRect.height
        )
        return cropImage(snapshot.image, appKitLocalRect: localRect, screenSize: screen.frame.size)
            ?? snapshot.image
    }

    /// 从整屏 CGImage 中裁剪 AppKit 局部坐标矩形（左下原点）
    public func cropImage(_ fullImage: CGImage, appKitLocalRect: CGRect, screenSize: CGSize) -> CGImage? {
        guard screenSize.width > 0, screenSize.height > 0 else { return nil }
        let scaleX = CGFloat(fullImage.width) / screenSize.width
        let scaleY = CGFloat(fullImage.height) / screenSize.height

        // AppKit 原点在左下角，CGImage 原点在左上角
        let pixelX = max(0, appKitLocalRect.origin.x * scaleX)
        let pixelY = max(0, (screenSize.height - appKitLocalRect.maxY) * scaleY)
        let pixelW = min(CGFloat(fullImage.width) - pixelX, appKitLocalRect.width * scaleX)
        let pixelH = min(CGFloat(fullImage.height) - pixelY, appKitLocalRect.height * scaleY)

        guard pixelW >= 1, pixelH >= 1 else { return nil }
        let cropRect = CGRect(x: pixelX, y: pixelY, width: pixelW, height: pixelH).integral
        return fullImage.cropping(to: cropRect)
    }

    /// 采集指定屏幕中所有可见的正常层级窗口（严格按 Z-order 从前到后排列，转换为目标屏幕 AppKit 局部坐标）
    public static func visibleWindows(
        on screen: NSScreen,
        excludingWindowNumbers: Set<Int> = []
    ) -> [DetectedWindowInfo] {
        guard let rawList = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] else {
            return []
        }

        // CGWindowBounds 的坐标系原点位于主屏（origin == (0,0)）的左上角
        let primaryScreenHeight = NSScreen.screens.first(where: { $0.frame.origin == .zero })?.frame.height
            ?? NSScreen.screens.first?.frame.height
            ?? screen.frame.height
        let screenBoundsLocal = CGRect(origin: .zero, size: screen.frame.size)
        let ownPID = ProcessInfo.processInfo.processIdentifier

        var results: [DetectedWindowInfo] = []
        for dict in rawList {
            let layer = (dict[kCGWindowLayer as String] as? Int) ?? -1
            guard layer == 0 else { continue }

            let alpha = (dict[kCGWindowAlpha as String] as? Double) ?? 1.0
            guard alpha > 0.01 else { continue }

            let winNum = (dict[kCGWindowNumber as String] as? Int) ?? 0
            if excludingWindowNumbers.contains(winNum) { continue }

            let ownerPID = (dict[kCGWindowOwnerPID as String] as? pid_t) ?? -1
            let title = (dict[kCGWindowName as String] as? String) ?? ""
            let owner = (dict[kCGWindowOwnerName as String] as? String) ?? ""
            // 跳过空尺寸或隐藏的 SnapCraft 覆盖面板，但保留仓库主窗口
            if ownerPID == ownPID && title.isEmpty { continue }

            guard let boundsDict = dict[kCGWindowBounds as String] as? NSDictionary,
                  let cgRect = CGRect(dictionaryRepresentation: boundsDict) else {
                continue
            }
            guard cgRect.width >= 40, cgRect.height >= 36 else { continue }

            // CG 左上原点 -> AppKit 全局左下原点 -> 目标屏幕局部左下原点
            let appKitGlobalY = primaryScreenHeight - cgRect.origin.y - cgRect.height
            let localRect = CGRect(
                x: cgRect.origin.x - screen.frame.origin.x,
                y: appKitGlobalY - screen.frame.origin.y,
                width: cgRect.width,
                height: cgRect.height
            )
            let clipped = localRect.intersection(screenBoundsLocal)
            guard !clipped.isNull, clipped.width >= 40, clipped.height >= 36 else { continue }

            results.append(DetectedWindowInfo(
                windowID: CGWindowID(winNum),
                ownerName: owner,
                title: title,
                localRect: clipped.integral
            ))
        }
        return results
    }
}

public extension NSScreen {
    var displayID: CGDirectDisplayID? {
        deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? CGDirectDisplayID
    }
}
