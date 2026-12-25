import Foundation
import AppKit
import ScreenCaptureKit
import AVFoundation
import CoreMedia
import CoreVideo
import CoreGraphics
import CoreImage
import ImageIO
import UniformTypeIdentifiers

// MARK: - JSON Output Helper

func emitJSON(_ dict: [String: Any]) {
    if let data = try? JSONSerialization.data(withJSONObject: dict, options: []),
       let line = String(data: data, encoding: .utf8) {
        print(line)
        fflush(stdout)
    }
}

func failAndExit(_ message: String, code: String = "ERROR") -> Never {
    emitJSON(["ok": false, "event": "error", "code": code, "error": message])
    exit(1)
}

// MARK: - Tencent Meeting Window Matcher

struct WindowCandidate {
    let window: SCWindow
    let app: SCRunningApplication
    let score: Double
    let isFloating: Bool
}

func isTencentMeetingApp(_ app: SCRunningApplication?) -> Bool {
    guard let app = app else { return false }
    let bid = app.bundleIdentifier.lowercased()
    let name = app.applicationName.lowercased()
    return bid.contains("tencent.meeting")
        || bid.contains("wemeet")
        || name.contains("腾讯会议")
        || name.contains("tencentmeeting")
        || name.contains("wemeet")
}

func findDisplay(for window: SCWindow, displays: [SCDisplay]) -> SCDisplay? {
    let center = CGPoint(x: window.frame.midX, y: window.frame.midY)
    if let match = displays.first(where: { $0.frame.contains(center) }) {
        return match
    }
    var best: SCDisplay?
    var bestArea: CGFloat = -1
    for d in displays {
        let inter = d.frame.intersection(window.frame)
        let area = inter.isNull ? 0 : inter.width * inter.height
        if area > bestArea {
            bestArea = area
            best = d
        }
    }
    return best ?? displays.first
}

func scoreMeetingWindow(_ w: SCWindow, displays: [SCDisplay]) -> WindowCandidate? {
    guard let app = w.owningApplication, isTencentMeetingApp(app) else { return nil }
    guard w.isOnScreen else { return nil }

    let rect = w.frame
    let width = rect.width
    let height = rect.height
    if width < 150 || height < 110 { return nil }

    let display = findDisplay(for: w, displays: displays)
    let dispW = display?.frame.width ?? 1440
    let dispH = display?.frame.height ?? 900
    let dispArea = max(1, dispW * dispH)
    let areaRatio = (width * height) / dispArea

    // 排除共享屏幕时的全屏绿色边框覆盖层（如 1512x982 Layer=19）
    if width >= dispW * 0.85 && height >= dispH * 0.85 { return nil }
    if areaRatio >= 0.78 && w.windowLayer > 0 { return nil }

    let aspect = width / height
    // 排除顶部细长共享工具条（如 719x118 aspect=6.09）和气泡条（208x60）
    if aspect > 2.8 { return nil }
    // 排除左侧贴边竖长批注栏（如 132x400 aspect=0.33）
    if aspect < 0.45 { return nil }

    // 腾讯会议投屏悬浮视频小窗位于高浮动层（实测 Layer=1001, 282x202）
    let isFloating = w.windowLayer >= 100
    var score: Double = 0

    if isFloating {
        score += 1000
    } else if w.windowLayer == 0 {
        score += 200
    } else {
        // 中间层如 Layer=19/20 往往是辅助工具栏或遮罩
        score += 50
    }

    // 视频小窗常见比例集中在 0.7 ~ 2.0 之间（单人横屏、单人竖屏、双人小窗）
    let idealAspect: CGFloat = 1.45
    let aspectDiff = abs(aspect - idealAspect)
    score += max(0, 120 - Double(aspectDiff) * 80)

    // 投屏小窗面积一般在屏幕的 2% ~ 35% 之间
    if areaRatio >= 0.015 && areaRatio <= 0.45 {
        score += 150
    } else if areaRatio < 0.015 {
        score += 40
    }

    // 稍微偏向较大更清晰的视频窗，但不压过浮动层优先级
    score += min(80, Double(width * height) / 4000.0)

    return WindowCandidate(window: w, app: app, score: score, isFloating: isFloating)
}

func selectTargetWindow(from content: SCShareableContent) -> (WindowCandidate?, [[String: Any]]) {
    let meetingWindows = content.windows.filter { isTencentMeetingApp($0.owningApplication) }
    var candidates: [WindowCandidate] = []
    var rawList: [[String: Any]] = []

    for w in meetingWindows {
        let cand = scoreMeetingWindow(w, displays: content.displays)
        if let cand = cand {
            candidates.append(cand)
        }
        rawList.append([
            "id": Int(w.windowID),
            "title": w.title ?? "",
            "layer": Int(w.windowLayer),
            "onScreen": w.isOnScreen,
            "x": Int(w.frame.origin.x.rounded()),
            "y": Int(w.frame.origin.y.rounded()),
            "width": Int(w.frame.width.rounded()),
            "height": Int(w.frame.height.rounded()),
            "score": cand?.score ?? -1
        ])
    }

    candidates.sort { $0.score > $1.score }
    return (candidates.first, rawList)
}

// MARK: - Meeting Video Viewport Cropper

struct CropInsets {
    let top: CGFloat
    let bottom: CGFloat
    let left: CGFloat
    let right: CGFloat
}

/// 针对腾讯会议投屏悬浮视频小窗，自动识别顶部「正在讲话:」黑栏（含悬停双栏态）与四边细黑框
func detectFloatingVideoCrop(for window: SCWindow) async -> CropInsets {
    // 实测基准：282x202 悬浮小窗的顶部「正在讲话:」栏为 40pt，底框 5pt，左右框各 2pt，余下 278x157 恰好为 16:9 纯净视频
    let defaultTop: CGFloat = 40
    let defaultBottom: CGFloat = 5
    let defaultSide: CGFloat = 2

    let wPt = window.frame.width
    let hPt = window.frame.height
    guard wPt >= 160 && hPt >= 120 else {
        return CropInsets(top: 0, bottom: 0, left: 0, right: 0)
    }

    // 尝试用 SCScreenshotManager 抓一帧（1x 点分辨率）自动确认单栏 (~40pt) 或悬停双栏 (~68-72pt)
    if #available(macOS 14.0, *) {
        let filter = SCContentFilter(desktopIndependentWindow: window)
        let cfg = SCStreamConfiguration()
        cfg.width = max(1, Int(wPt.rounded()))
        cfg.height = max(1, Int(hPt.rounded()))
        cfg.pixelFormat = kCVPixelFormatType_32BGRA
        cfg.colorSpaceName = CGColorSpace.sRGB
        cfg.showsCursor = false
        cfg.ignoreShadowsSingleWindow = true
        cfg.shouldBeOpaque = true

        if let cg = try? await SCScreenshotManager.captureImage(contentFilter: filter, configuration: cfg),
           let data = cg.dataProvider?.data as Data? {
            let imgW = cg.width
            let imgH = cg.height
            let bpp = cg.bitsPerPixel / 8
            let bpr = cg.bytesPerRow
            if imgW >= 150 && imgH >= 110 && bpp >= 3 {
                // 检查某一行是否为腾讯会议顶部深灰/黑栏背景
                func rowDarkRatio(_ y: Int) -> Double {
                    let x0 = imgW / 6
                    let x1 = imgW - imgW / 6
                    var dark = 0
                    var total = 0
                    for x in stride(from: x0, to: x1, by: 2) {
                        let off = y * bpr + x * bpp
                        guard off + 2 < data.count else { continue }
                        let b = Int(data[off])
                        let g = Int(data[off + 1])
                        let r = Int(data[off + 2])
                        let luma = 0.299 * Double(r) + 0.587 * Double(g) + 0.114 * Double(b)
                        let sat = max(r, g, b) - min(r, g, b)
                        if luma < 72 && sat < 22 { dark += 1 }
                        total += 1
                    }
                    return total > 0 ? Double(dark) / Double(total) : 0
                }

                // 顶部扫描范围：28pt ~ min(84pt, 42% 高度)
                let scaleY = CGFloat(imgH) / hPt
                let minY = max(0, Int((28 * scaleY).rounded()))
                let maxY = min(imgH - 40, Int((min(84, hPt * 0.42) * scaleY).rounded()))

                // 从默认 36pt 开始往下找最后一个仍属于深色头栏的行（兼容单栏 ~40pt 和悬停双栏 ~70pt）
                var detectedTopPx: Int? = nil
                var sawDarkHeader = false
                for y in minY..<maxY {
                    let dr = rowDarkRatio(y)
                    if dr >= 0.80 {
                        sawDarkHeader = true
                    } else if sawDarkHeader && dr < 0.65 {
                        // 连续确认下面两行也进入视频区，避免被头栏里的白字误触发
                        let next1 = (y + 2 < imgH) ? rowDarkRatio(y + 2) : 0
                        let next2 = (y + 4 < imgH) ? rowDarkRatio(y + 4) : 0
                        if next1 < 0.65 && next2 < 0.65 {
                            detectedTopPx = y
                            break
                        }
                    }
                }

                if let topPx = detectedTopPx {
                    let topPt = ceil(CGFloat(topPx) / scaleY)
                    // 只有落在合理单栏/双栏范围 (34..78pt) 内才采纳，否则用实测默认 40pt
                    if topPt >= 34 && topPt <= 78 && (hPt - topPt - defaultBottom) >= 80 {
                        return CropInsets(top: topPt, bottom: defaultBottom, left: defaultSide, right: defaultSide)
                    }
                }
            }
        }
    }

    if hPt - defaultTop - defaultBottom >= 80 {
        return CropInsets(top: defaultTop, bottom: defaultBottom, left: defaultSide, right: defaultSide)
    }
    return CropInsets(top: 0, bottom: 0, left: 0, right: 0)
}

// MARK: - Blurred Poster Generator

func saveBlurredPoster(from pixelBuffer: CVPixelBuffer, to path: String) -> Bool {
    let ciImage = CIImage(cvPixelBuffer: pixelBuffer)
    let extent = ciImage.extent
    guard extent.width > 0 && extent.height > 0 else { return false }

    // 先等比缩放到长边 <= 640，提高模糊速度并保持均匀强模糊效果
    let maxSide: CGFloat = 640
    let scale = min(1.0, maxSide / max(extent.width, extent.height))
    let scaled = scale < 1.0
        ? ciImage.transformed(by: CGAffineTransform(scaleX: scale, y: scale))
        : ciImage
    let targetRect = scaled.extent.integral

    guard let blurFilter = CIFilter(name: "CIGaussianBlur") else { return false }
    blurFilter.setValue(scaled.clampedToExtent(), forKey: kCIInputImageKey)
    blurFilter.setValue(28.0, forKey: kCIInputRadiusKey)
    guard let blurred = blurFilter.outputImage?.cropped(to: targetRect) else { return false }

    let colorSpace = CGColorSpace(name: CGColorSpace.sRGB) ?? CGColorSpaceCreateDeviceRGB()
    let context = CIContext(options: [.workingColorSpace: colorSpace])
    guard let cgImage = context.createCGImage(blurred, from: targetRect, format: .RGBA8, colorSpace: colorSpace) else {
        return false
    }

    let url = URL(fileURLWithPath: path)
    guard let dest = CGImageDestinationCreateWithURL(url as CFURL, UTType.jpeg.identifier as CFString, 1, nil) else {
        return false
    }
    let props: [CFString: Any] = [kCGImageDestinationLossyCompressionQuality: 0.82]
    CGImageDestinationAddImage(dest, cgImage, props as CFDictionary)
    return CGImageDestinationFinalize(dest)
}

// MARK: - Recorder Engine

final class MeetingRecorder: NSObject, SCStreamOutput, SCStreamDelegate, @unchecked Sendable {
    private let outputURL: URL
    private let posterPath: String
    private let writerQueue = DispatchQueue(label: "com.laobob.notepro-next.recorder.writer")

    private var videoStream: SCStream?
    private var audioStream: SCStream?
    private var assetWriter: AVAssetWriter?
    private var videoInput: AVAssetWriterInput?
    private var audioInput: AVAssetWriterInput?

    private var encWidth: Int = 640
    private var encHeight: Int = 480
    private var targetWindowID: CGWindowID = 0

    private var sessionStarted = false
    private var firstPTS: CMTime = .invalid
    private var lastVideoPTS: CMTime = .invalid
    private var lastAudioPTS: CMTime = .invalid
    private var videoFramesWritten = 0
    private var posterSavedCount = 0
    private var posterWritten = false

    private var isStopping = false
    private var finishedContinuation: CheckedContinuation<Void, Never>?

    init(outputURL: URL, posterPath: String) {
        self.outputURL = outputURL
        self.posterPath = posterPath
        super.init()
    }

    func start() async throws {
        let content: SCShareableContent
        do {
            content = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: true)
        } catch let err as NSError {
            if err.domain == SCStreamErrorDomain && err.code == -3801 {
                failAndExit("请在系统设置 → 隐私与安全性 → 录屏与系统录音中允许 NotePro-Next", code: "PERMISSION_DENIED")
            }
            throw err
        }

        let (selected, _) = selectTargetWindow(from: content)
        guard let candidate = selected else {
            let hasMeeting = content.applications.contains { isTencentMeetingApp($0) }
            if !hasMeeting {
                failAndExit("未检测到运行中的腾讯会议", code: "MEETING_NOT_RUNNING")
            }
            failAndExit("未找到腾讯会议对方视频小窗，请确认已展开对方视频小窗", code: "WINDOW_NOT_FOUND")
        }

        let targetWindow = candidate.window
        let meetingApp = candidate.app
        targetWindowID = targetWindow.windowID

        guard let display = findDisplay(for: targetWindow, displays: content.displays) else {
            failAndExit("无法定位腾讯会议视频窗口所在的显示器", code: "DISPLAY_NOT_FOUND")
        }

        // 若为腾讯会议投屏悬浮小窗，自动裁掉顶部「正在讲话:」黑栏及四边细黑框，只保留纯净视频画面
        let crop = candidate.isFloating
            ? await detectFloatingVideoCrop(for: targetWindow)
            : CropInsets(top: 0, bottom: 0, left: 0, right: 0)
        let cropW = max(120, targetWindow.frame.width - crop.left - crop.right)
        let cropH = max(80, targetWindow.frame.height - crop.top - crop.bottom)
        let sourceRect = CGRect(x: crop.left, y: crop.top, width: cropW, height: cropH)

        // 计算清晰且紧凑的偶数分辨率（保留 Retina 2x 锐度，长边上限 1280）
        let scale: CGFloat = 2.0
        var w = cropW * scale
        var h = cropH * scale
        let maxLongEdge: CGFloat = 1280
        let longest = max(w, h)
        if longest > maxLongEdge {
            let ratio = maxLongEdge / longest
            w *= ratio
            h *= ratio
        }
        encWidth = max(320, (Int(w.rounded()) / 2) * 2)
        encHeight = max(180, (Int(h.rounded()) / 2) * 2)

        // 清理已存在的目标文件
        try? FileManager.default.removeItem(at: outputURL)
        try FileManager.default.createDirectory(at: outputURL.deletingLastPathComponent(), withIntermediateDirectories: true)

        let writer = try AVAssetWriter(outputURL: outputURL, fileType: .mp4)
        writer.shouldOptimizeForNetworkUse = true

        // 动态清晰紧凑码率（兼顾清亮画质与小体积）
        let pixels = Double(encWidth * encHeight)
        let targetBitrate = Int(min(1_400_000, max(500_000, pixels * 2.2)))

        let videoSettings: [String: Any] = [
            AVVideoCodecKey: AVVideoCodecType.h264,
            AVVideoWidthKey: encWidth,
            AVVideoHeightKey: encHeight,
            AVVideoColorPropertiesKey: [
                AVVideoColorPrimariesKey: AVVideoColorPrimaries_ITU_R_709_2,
                AVVideoTransferFunctionKey: AVVideoTransferFunction_ITU_R_709_2,
                AVVideoYCbCrMatrixKey: AVVideoYCbCrMatrix_ITU_R_709_2
            ],
            AVVideoCompressionPropertiesKey: [
                AVVideoAverageBitRateKey: targetBitrate,
                AVVideoProfileLevelKey: AVVideoProfileLevelH264HighAutoLevel,
                AVVideoMaxKeyFrameIntervalKey: 30,
                AVVideoAllowFrameReorderingKey: false,
                AVVideoExpectedSourceFrameRateKey: 30
            ]
        ]

        let vInput = AVAssetWriterInput(mediaType: .video, outputSettings: videoSettings)
        vInput.expectsMediaDataInRealTime = true
        guard writer.canAdd(vInput) else {
            failAndExit("无法初始化视频编码器", code: "ENCODER_INIT_FAILED")
        }
        writer.add(vInput)

        let audioSettings: [String: Any] = [
            AVFormatIDKey: kAudioFormatMPEG4AAC,
            AVSampleRateKey: 48000,
            AVNumberOfChannelsKey: 2,
            AVEncoderBitRateKey: 96000
        ]
        let aInput = AVAssetWriterInput(mediaType: .audio, outputSettings: audioSettings)
        aInput.expectsMediaDataInRealTime = true
        if writer.canAdd(aInput) {
            writer.add(aInput)
        }

        guard writer.startWriting() else {
            failAndExit("无法开始写入视频文件：\(writer.error?.localizedDescription ?? "未知错误")", code: "WRITER_START_FAILED")
        }

        self.assetWriter = writer
        self.videoInput = vInput
        self.audioInput = aInput

        // 1) 视频流：窗口级独立采集（无视任何窗口遮挡）并按 sourceRect 裁掉顶部黑栏与边框
        let videoFilter = SCContentFilter(desktopIndependentWindow: targetWindow)
        let videoConfig = SCStreamConfiguration()
        videoConfig.sourceRect = sourceRect
        videoConfig.width = encWidth
        videoConfig.height = encHeight
        videoConfig.minimumFrameInterval = CMTime(value: 1, timescale: 30)
        videoConfig.pixelFormat = kCVPixelFormatType_32BGRA
        videoConfig.colorSpaceName = CGColorSpace.sRGB
        videoConfig.scalesToFit = true
        videoConfig.showsCursor = false
        videoConfig.capturesAudio = false
        videoConfig.queueDepth = 4
        if #available(macOS 14.0, *) {
            videoConfig.ignoreShadowsSingleWindow = true
            videoConfig.shouldBeOpaque = true
        }

        let vStream = SCStream(filter: videoFilter, configuration: videoConfig, delegate: self)
        try vStream.addStreamOutput(self, type: .screen, sampleHandlerQueue: writerQueue)
        self.videoStream = vStream

        // 2) 音频流：严格只采集腾讯会议应用的声音（排除老师麦克风及其他应用提示音）
        let audioFilter = SCContentFilter(display: display, including: [meetingApp], exceptingWindows: [])
        let audioConfig = SCStreamConfiguration()
        audioConfig.width = 2
        audioConfig.height = 2
        audioConfig.minimumFrameInterval = CMTime(value: 1, timescale: 1)
        audioConfig.showsCursor = false
        audioConfig.capturesAudio = true
        audioConfig.excludesCurrentProcessAudio = true
        audioConfig.sampleRate = 48000
        audioConfig.channelCount = 2

        let aStream = SCStream(filter: audioFilter, configuration: audioConfig, delegate: self)
        try aStream.addStreamOutput(self, type: .audio, sampleHandlerQueue: writerQueue)
        self.audioStream = aStream

        try await vStream.startCapture()
        do {
            try await aStream.startCapture()
        } catch {
            // 音频流启动失败不阻断视频采集，记录但不中断
            self.audioStream = nil
        }

        emitJSON([
            "event": "started",
            "ok": true,
            "windowId": Int(targetWindowID),
            "width": encWidth,
            "height": encHeight,
            "floating": candidate.isFloating
        ])
    }

    func waitUntilStopped() async {
        await withCheckedContinuation { cont in
            writerQueue.async {
                if self.isStopping {
                    cont.resume()
                } else {
                    self.finishedContinuation = cont
                }
            }
        }
    }

    func requestStop(reason: String = "user") {
        writerQueue.async {
            if self.isStopping { return }
            self.isStopping = true
            Task {
                await self.finishCapture(reason: reason)
            }
        }
    }

    private func finishCapture(reason: String) async {
        if let vStream = self.videoStream {
            try? await vStream.stopCapture()
            self.videoStream = nil
        }
        if let aStream = self.audioStream {
            try? await aStream.stopCapture()
            self.audioStream = nil
        }

        let summary: [String: Any] = await withCheckedContinuation { cont in
            writerQueue.async {
                guard let writer = self.assetWriter else {
                    cont.resume(returning: ["ok": false, "event": "stopped", "error": "编码器未初始化"])
                    return
                }

                if !self.sessionStarted || self.videoFramesWritten == 0 {
                    writer.cancelWriting()
                    try? FileManager.default.removeItem(at: self.outputURL)
                    cont.resume(returning: [
                        "ok": false,
                        "event": "stopped",
                        "code": "NO_FRAMES",
                        "error": "未采集到视频画面，请确认腾讯会议视频小窗处于开启状态"
                    ])
                    return
                }

                let endPTS = self.maxValidPTS()
                if endPTS.isValid && self.firstPTS.isValid && endPTS > self.firstPTS {
                    writer.endSession(atSourceTime: endPTS)
                }

                self.videoInput?.markAsFinished()
                self.audioInput?.markAsFinished()

                writer.finishWriting {
                    let duration: Double
                    if self.firstPTS.isValid && endPTS.isValid && endPTS > self.firstPTS {
                        duration = CMTimeGetSeconds(CMTimeSubtract(endPTS, self.firstPTS))
                    } else {
                        duration = 0
                    }

                    if writer.status == .completed {
                        let attrs = try? FileManager.default.attributesOfItem(atPath: self.outputURL.path)
                        let fileSize = (attrs?[.size] as? NSNumber)?.int64Value ?? 0
                        cont.resume(returning: [
                            "ok": true,
                            "event": "stopped",
                            "reason": reason,
                            "output": self.outputURL.path,
                            "poster": self.posterWritten ? self.posterPath : "",
                            "duration": (duration * 10).rounded() / 10,
                            "width": self.encWidth,
                            "height": self.encHeight,
                            "size": fileSize,
                            "frames": self.videoFramesWritten
                        ])
                    } else {
                        try? FileManager.default.removeItem(at: self.outputURL)
                        cont.resume(returning: [
                            "ok": false,
                            "event": "stopped",
                            "error": writer.error?.localizedDescription ?? "视频封装失败"
                        ])
                    }
                }
            }
        }

        emitJSON(summary)
        writerQueue.async {
            self.finishedContinuation?.resume()
            self.finishedContinuation = nil
        }
    }

    private func maxValidPTS() -> CMTime {
        switch (lastVideoPTS.isValid, lastAudioPTS.isValid) {
        case (true, true):
            return lastVideoPTS >= lastAudioPTS ? lastVideoPTS : lastAudioPTS
        case (true, false):
            return lastVideoPTS
        case (false, true):
            return lastAudioPTS
        default:
            return .invalid
        }
    }

    // MARK: - SCStreamOutput

    func stream(_ stream: SCStream, didOutputSampleBuffer sampleBuffer: CMSampleBuffer, of type: SCStreamOutputType) {
        guard !isStopping, sampleBuffer.isValid else { return }
        guard let writer = assetWriter, writer.status == .writing else { return }

        let pts = CMSampleBufferGetPresentationTimeStamp(sampleBuffer)
        guard pts.isValid else { return }

        if type == .screen {
            guard let attachments = CMSampleBufferGetSampleAttachmentsArray(sampleBuffer, createIfNecessary: false) as? [[SCStreamFrameInfo: Any]],
                  let statusRaw = attachments.first?[.status] as? Int,
                  let status = SCFrameStatus(rawValue: statusRaw),
                  status == .complete else {
                return
            }
            guard let pixelBuffer = CMSampleBufferGetImageBuffer(sampleBuffer) else { return }

            if !sessionStarted {
                writer.startSession(atSourceTime: pts)
                firstPTS = pts
                sessionStarted = true
            }

            if let vInput = videoInput, vInput.isReadyForMoreMediaData {
                if !lastVideoPTS.isValid || pts > lastVideoPTS {
                    if vInput.append(sampleBuffer) {
                        lastVideoPTS = pts
                        videoFramesWritten += 1
                        // 首帧立刻生成模糊封面；第 3 帧再刷新一次以防首帧刚展开未稳定
                        if !posterPath.isEmpty && (videoFramesWritten == 1 || videoFramesWritten == 3) && posterSavedCount < 2 {
                            if saveBlurredPoster(from: pixelBuffer, to: posterPath) {
                                posterWritten = true
                                posterSavedCount += 1
                            }
                        }
                    }
                }
            }
        } else if type == .audio {
            guard sessionStarted else { return }
            if pts < firstPTS { return }
            if let aInput = audioInput, aInput.isReadyForMoreMediaData {
                if !lastAudioPTS.isValid || pts >= lastAudioPTS {
                    if aInput.append(sampleBuffer) {
                        lastAudioPTS = pts
                    }
                }
            }
        }
    }

    // MARK: - SCStreamDelegate

    func stream(_ stream: SCStream, didStopWithError error: Error) {
        if stream === videoStream {
            requestStop(reason: "window_closed")
        }
    }
}

// MARK: - Entry Point

@main
struct MeetingRecorderCLI {
    static func main() async {
        // 初始化 CoreGraphics / WindowServer 连接，避免 macOS 15 CLI 调用 ScreenCaptureKit 触发 CGS_REQUIRE_INIT 断言
        _ = CGMainDisplayID()
        await MainActor.run {
            let app = NSApplication.shared
            app.setActivationPolicy(.prohibited)
        }

        let args = CommandLine.arguments
        if args.contains("--probe") {
            await runProbe()
            return
        }

        guard args.contains("--record") else {
            failAndExit("用法：meeting-recorder --probe | --record --output <mp4> [--poster <jpg>]", code: "INVALID_ARGS")
        }

        func argValue(_ flag: String) -> String? {
            guard let idx = args.firstIndex(of: flag), idx + 1 < args.count else { return nil }
            return args[idx + 1]
        }

        guard let outputPath = argValue("--output"), !outputPath.isEmpty else {
            failAndExit("缺少 --output 参数", code: "INVALID_ARGS")
        }
        let posterPath = argValue("--poster") ?? ""

        let recorder = MeetingRecorder(outputURL: URL(fileURLWithPath: outputPath), posterPath: posterPath)

        // 捕获 SIGTERM / SIGINT 优雅收尾
        signal(SIGINT, SIG_IGN)
        signal(SIGTERM, SIG_IGN)
        let sigintSrc = DispatchSource.makeSignalSource(signal: SIGINT, queue: .global())
        sigintSrc.setEventHandler { recorder.requestStop(reason: "sigint") }
        sigintSrc.resume()
        let sigtermSrc = DispatchSource.makeSignalSource(signal: SIGTERM, queue: .global())
        sigtermSrc.setEventHandler { recorder.requestStop(reason: "sigterm") }
        sigtermSrc.resume()

        // 监听 stdin 的 stop 命令或 EOF
        DispatchQueue.global(qos: .userInitiated).async {
            while let line = readLine() {
                if line.trimmingCharacters(in: .whitespacesAndNewlines) == "stop" {
                    recorder.requestStop(reason: "stdin_stop")
                    return
                }
            }
            recorder.requestStop(reason: "stdin_eof")
        }

        do {
            try await recorder.start()
            await recorder.waitUntilStopped()
            exit(0)
        } catch {
            failAndExit(error.localizedDescription, code: "CAPTURE_FAILED")
        }
    }

    static func runProbe() async {
        do {
            let content = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: true)
            let (selected, rawList) = selectTargetWindow(from: content)
            var result: [String: Any] = [
                "ok": true,
                "meetingRunning": content.applications.contains { isTencentMeetingApp($0) },
                "windows": rawList
            ]
            if let cand = selected {
                result["target"] = [
                    "id": Int(cand.window.windowID),
                    "width": Int(cand.window.frame.width.rounded()),
                    "height": Int(cand.window.frame.height.rounded()),
                    "layer": Int(cand.window.windowLayer),
                    "floating": cand.isFloating,
                    "score": cand.score
                ]
            }
            emitJSON(result)
            exit(0)
        } catch let err as NSError {
            if err.domain == SCStreamErrorDomain && err.code == -3801 {
                failAndExit("请在系统设置 → 隐私与安全性 → 录屏与系统录音中允许 NotePro-Next", code: "PERMISSION_DENIED")
            }
            failAndExit(err.localizedDescription, code: "PROBE_FAILED")
        }
    }
}
