import AppKit
import CoreGraphics
import Foundation

public struct DetectedWindowInfo: Equatable {
    public let windowID: CGWindowID
    public let ownerName: String
    public let title: String
    /// 相对于当前目标屏幕的 AppKit 局部坐标（左下原点，单位 points）
    public let localRect: CGRect

    public var displayName: String {
        if !title.isEmpty && title != ownerName {
            return "\(ownerName) - \(title)"
        }
        return ownerName.isEmpty ? "应用窗口" : ownerName
    }
}

/// 纯净系统应用窗口吸附器：严格按 Z-order 从前到后匹配鼠标所在的可见应用窗口
public final class WindowSnapDetector {
    public let windows: [DetectedWindowInfo]

    public init(windows: [DetectedWindowInfo]) {
        self.windows = windows
    }

    /// 给定 AppKit 局部鼠标点（左下原点），返回最顶层包含该点的系统应用窗口
    public func detectWindow(at appKitPoint: CGPoint) -> DetectedWindowInfo? {
        windows.first { $0.localRect.contains(appKitPoint) }
    }
}
