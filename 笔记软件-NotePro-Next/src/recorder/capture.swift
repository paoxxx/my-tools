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

let jsonQueue = DispatchQueue(label: "com.laobob.notepro-next.recorder.json")

func emitJSON(_ dict: [String: Any]) {
    jsonQueue.sync {
        if let data = try? JSONSerialization.data(withJSONObject: dict, options: []),
           let line = String(data: data, encoding: .utf8) {
            print(line)
            fflush(stdout)
        }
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

func isSelfOrCompanionApp(_ app: SCRunningApplication) -> Bool {
    let bid = app.bundleIdentifier.lowercased()
    if app.processID == ProcessInfo.processInfo.processIdentifier { return true }
    return bid == "com.laobob.notepro-next"
        || bid == "com.laobob.notepro-next.controller"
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

    // 严格只匹配腾讯会议投屏悬浮视频小窗（高浮动层 Layer >= 100），
    // 绝不误录 Layer=0 的待开始会议大厅、登录框或主面板窗口。
    guard w.windowLayer >= 100 else { return nil }

    let rect = w.frame
    let width = rect.width
    let height = rect.height
    if width < 150 || height < 110 { return nil }

    let display = findDisplay(for: w, displays: displays)
    let dispW = display?.frame.width ?? 1440
    let dispH = display?.frame.height ?? 900
    let dispArea = max(1, dispW * dispH)
    let areaRatio = (width * height) / dispArea

    // 排除共享屏幕时的全屏覆盖层
    if width >= dispW * 0.85 && height >= dispH * 0.85 { return nil }
    if areaRatio >= 0.78 { return nil }

    let aspect = width / height
    // 排除顶部细长共享工具条（如 719x118 aspect=6.09）和气泡条（208x60）
    if aspect > 2.8 { return nil }
    // 排除左侧贴边竖长批注栏（如 132x400 aspect=0.33）
    if aspect < 0.45 { return nil }

    let isFloating = true
    var score: Double = 1000

    let idealAspect: CGFloat = 1.45
    let aspectDiff = abs(aspect - idealAspect)
    score += max(0, 120 - Double(aspectDiff) * 80)

    if areaRatio >= 0.015 && areaRatio <= 0.45 {
        score += 150
    } else if areaRatio < 0.015 {
        score += 40
    }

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

func detectFloatingVideoCrop(for window: SCWindow) async -> CropInsets {
    let defaultTop: CGFloat = 40
    let defaultBottom: CGFloat = 5
    let defaultSide: CGFloat = 2

    let wPt = window.frame.width
    let hPt = window.frame.height
    guard wPt >= 160 && hPt >= 120 else {
        return CropInsets(top: 0, bottom: 0, left: 0, right: 0)
    }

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

                let scaleY = CGFloat(imgH) / hPt
                let minY = max(0, Int((28 * scaleY).rounded()))
                let maxY = min(imgH - 40, Int((min(84, hPt * 0.42) * scaleY).rounded()))

                var detectedTopPx: Int? = nil
                var sawDarkHeader = false
                for y in minY..<maxY {
                    let dr = rowDarkRatio(y)
                    if dr >= 0.80 {
                        sawDarkHeader = true
                    } else if sawDarkHeader && dr < 0.65 {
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

// MARK: - 16kHz Mono Int16 PCM Downsampler (for Realtime Streaming ASR)

final class PCMResampler {
    private let targetFormat: AVAudioFormat
    private var converter: AVAudioConverter?
    private var cachedSrcKey: String = ""

    init() {
        self.targetFormat = AVAudioFormat(
            commonFormat: .pcmFormatInt16,
            sampleRate: 16000,
            channels: 1,
            interleaved: true
        )!
    }

    /// Converts an incoming ScreenCaptureKit audio CMSampleBuffer into 16kHz 16-bit mono PCM Data + RMS level.
    func convert(_ sampleBuffer: CMSampleBuffer) -> (Data, Double)? {
        guard let fmtDesc = CMSampleBufferGetFormatDescription(sampleBuffer),
              let asbdPtr = CMAudioFormatDescriptionGetStreamBasicDescription(fmtDesc) else {
            return nil
        }
        let numFrames = CMSampleBufferGetNumSamples(sampleBuffer)
        guard numFrames > 0 else { return nil }

        let asbd = asbdPtr.pointee
        let channels = max(1, Int(asbd.mChannelsPerFrame))
        let isNonInterleaved = (asbd.mFormatFlags & kAudioFormatFlagIsNonInterleaved) != 0
        let maxBuffers = isNonInterleaved ? channels : 1

        var blockBuffer: CMBlockBuffer?
        let ablPtr = AudioBufferList.allocate(maximumBuffers: maxBuffers)
        defer { free(ablPtr.unsafeMutablePointer) }

        let status = CMSampleBufferGetAudioBufferListWithRetainedBlockBuffer(
            sampleBuffer,
            bufferListSizeNeededOut: nil,
            bufferListOut: ablPtr.unsafeMutablePointer,
            bufferListSize: AudioBufferList.sizeInBytes(maximumBuffers: maxBuffers),
            blockBufferAllocator: nil,
            blockBufferMemoryAllocator: nil,
            flags: kCMSampleBufferFlag_AudioBufferList_Assure16ByteAlignment,
            blockBufferOut: &blockBuffer
        )
        guard status == noErr else { return nil }

        var localAsbd = asbd
        guard let srcFormat = AVAudioFormat(streamDescription: &localAsbd) else { return nil }

        let srcKey = "\(localAsbd.mSampleRate)-\(localAsbd.mChannelsPerFrame)-\(localAsbd.mFormatFlags)-\(localAsbd.mBitsPerChannel)"
        if converter == nil || cachedSrcKey != srcKey {
            converter = AVAudioConverter(from: srcFormat, to: targetFormat)
            cachedSrcKey = srcKey
        }
        guard let converter = converter else { return nil }

        guard let srcBuffer = AVAudioPCMBuffer(pcmFormat: srcFormat, frameCapacity: AVAudioFrameCount(numFrames)) else {
            return nil
        }
        srcBuffer.frameLength = AVAudioFrameCount(numFrames)
        let dstAbl = UnsafeMutableAudioBufferListPointer(srcBuffer.mutableAudioBufferList)
        let copyCount = min(dstAbl.count, ablPtr.count)
        for i in 0..<copyCount {
            guard let srcData = ablPtr[i].mData, let dstData = dstAbl[i].mData else { continue }
            let byteCount = min(Int(ablPtr[i].mDataByteSize), Int(dstAbl[i].mDataByteSize))
            memcpy(dstData, srcData, byteCount)
            dstAbl[i].mDataByteSize = UInt32(byteCount)
        }

        let ratio = targetFormat.sampleRate / max(1.0, srcFormat.sampleRate)
        let outCap = max(64, AVAudioFrameCount(ceil(Double(numFrames) * ratio)) + 32)
        guard let outBuffer = AVAudioPCMBuffer(pcmFormat: targetFormat, frameCapacity: outCap) else {
            return nil
        }

        var provided = false
        var convError: NSError?
        let convStatus = converter.convert(to: outBuffer, error: &convError) { _, outStatus in
            if provided {
                outStatus.pointee = .noDataNow
                return nil
            }
            provided = true
            outStatus.pointee = .haveData
            return srcBuffer
        }
        guard convError == nil, convStatus != .error, outBuffer.frameLength > 0,
              let int16Ptr = outBuffer.int16ChannelData?[0] else {
            return nil
        }

        let count = Int(outBuffer.frameLength)
        var sumSq: Double = 0
        for i in 0..<count {
            let v = Double(int16Ptr[i]) / 32768.0
            sumSq += v * v
        }
        let rms = sqrt(sumSq / Double(max(1, count)))
        let byteLen = count * MemoryLayout<Int16>.size
        let data = Data(bytes: int16Ptr, count: byteLen)
        return (data, rms)
    }
}

// MARK: - Recorder Engine

struct RecorderOptions {
    let videoOutputURL: URL?
    let audioOutputURL: URL?
    let posterPath: String
    let audioOnly: Bool
    let audioSource: String // "system" | "meeting"
    let pcmFd: Int32?
    let emitLevel: Bool
}

final class MeetingRecorder: NSObject, SCStreamOutput, SCStreamDelegate, @unchecked Sendable {
    private let opts: RecorderOptions
    private let writerQueue = DispatchQueue(label: "com.laobob.notepro-next.recorder.writer")

    private var videoStream: SCStream?
    private var audioStream: SCStream?

    // 视频+音频合并封装器（仅 hasVideo == true 时启用）
    private var videoWriter: AVAssetWriter?
    private var videoInput: AVAssetWriterInput?
    private var videoAudioInput: AVAssetWriterInput?

    // 独立纯音频封装器（始终启用，用于无损落盘并转 MP3，确保与视频 0.000s 精确对齐）
    private var audioWriter: AVAssetWriter?
    private var standaloneAudioInput: AVAssetWriterInput?

    private var pcmHandle: FileHandle?
    private var pcmClosed = false
    private let resampler = PCMResampler()

    private var hasVideo = false
    private var effectiveAudioSource = "system"
    private var encWidth: Int = 640
    private var encHeight: Int = 480
    private var targetWindowID: CGWindowID = 0

    private var captureStartedAt = Date()
    private var sessionStarted = false
    private var videoSessionStarted = false
    private var audioSessionStarted = false
    private var firstPTS: CMTime = .invalid
    private var firstAudioPTS: CMTime = .invalid
    private var lastVideoPTS: CMTime = .invalid
    private var lastAudioPTS: CMTime = .invalid
    private var videoFramesWritten = 0
    private var audioFramesWritten = 0
    private var posterSavedCount = 0
    private var posterWritten = false
    private var lastLevelEmitAt: TimeInterval = 0

    private var isStopping = false
    private var finishedContinuation: CheckedContinuation<Void, Never>?

    init(options: RecorderOptions) {
        self.opts = options
        if let fd = options.pcmFd, fd >= 0 {
            self.pcmHandle = FileHandle(fileDescriptor: fd, closeOnDealloc: false)
        }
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

        // 1) 若未指定 --audio-only 且给了视频输出路径，则自动尝试匹配腾讯会议视频小窗；找不到时优雅降级为纯系统内录
        var selectedCandidate: WindowCandidate? = nil
        if !opts.audioOnly && opts.videoOutputURL != nil {
            let (selected, _) = selectTargetWindow(from: content)
            selectedCandidate = selected
        }

        let display: SCDisplay
        if let cand = selectedCandidate, let matched = findDisplay(for: cand.window, displays: content.displays) {
            display = matched
        } else if let firstDisp = content.displays.first {
            display = firstDisp
        } else {
            failAndExit("无法定位可用于系统录音的显示器", code: "DISPLAY_NOT_FOUND")
        }

        // 2) 初始化视频流与 MP4 封装器（仅当检测到腾讯会议视频小窗时）
        if let candidate = selectedCandidate, let videoURL = opts.videoOutputURL {
            do {
                try await setupVideoCapture(candidate: candidate, videoURL: videoURL)
                self.hasVideo = true
            } catch {
                // 视频采集初始化失败时降级为纯音频采集，保证不丢语音
                self.hasVideo = false
                self.videoStream = nil
                self.videoWriter = nil
                self.videoInput = nil
                self.videoAudioInput = nil
                try? FileManager.default.removeItem(at: videoURL)
            }
        }

        // 3) 初始化独立音频封装器（m4a AAC 48kHz 立体声，后续转 MP3 速度快且音质清晰）
        if let audioURL = opts.audioOutputURL {
            try? FileManager.default.removeItem(at: audioURL)
            try FileManager.default.createDirectory(at: audioURL.deletingLastPathComponent(), withIntermediateDirectories: true)
            let aWriter = try AVAssetWriter(outputURL: audioURL, fileType: .m4a)
            let aSettings: [String: Any] = [
                AVFormatIDKey: kAudioFormatMPEG4AAC,
                AVSampleRateKey: 48000,
                AVNumberOfChannelsKey: 2,
                AVEncoderBitRateKey: 128000
            ]
            let aInput = AVAssetWriterInput(mediaType: .audio, outputSettings: aSettings)
            aInput.expectsMediaDataInRealTime = true
            guard aWriter.canAdd(aInput) else {
                failAndExit("无法初始化音频编码器", code: "AUDIO_ENCODER_INIT_FAILED")
            }
            aWriter.add(aInput)
            guard aWriter.startWriting() else {
                failAndExit("无法开始写入音频文件：\(aWriter.error?.localizedDescription ?? "未知错误")", code: "AUDIO_WRITER_START_FAILED")
            }
            self.audioWriter = aWriter
            self.standaloneAudioInput = aInput
        }

        // 4) 初始化音频流：默认全系统内录（只录电脑播放的声音，自动排除本软件与伴生控制器）；可选锁定腾讯会议
        let audioFilter: SCContentFilter
        if opts.audioSource == "meeting",
           let meetingApp = selectedCandidate?.app ?? content.applications.first(where: { isTencentMeetingApp($0) }) {
            audioFilter = SCContentFilter(display: display, including: [meetingApp], exceptingWindows: [])
            effectiveAudioSource = "meeting"
        } else {
            let excluded = content.applications.filter { isSelfOrCompanionApp($0) }
            audioFilter = SCContentFilter(display: display, excludingApplications: excluded, exceptingWindows: [])
            effectiveAudioSource = "system"
        }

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

        captureStartedAt = Date()

        // 先启动视频流（若有），再启动系统内录音频流
        if let vStream = self.videoStream {
            do {
                try await vStream.startCapture()
            } catch {
                // 视频流启动失败时自动退回纯录音模式
                self.hasVideo = false
                self.videoStream = nil
                self.videoWriter?.cancelWriting()
                self.videoWriter = nil
                self.videoInput = nil
                self.videoAudioInput = nil
                if let vURL = opts.videoOutputURL {
                    try? FileManager.default.removeItem(at: vURL)
                }
            }
        }

        do {
            try await aStream.startCapture()
        } catch {
            if !self.hasVideo {
                failAndExit("无法启动系统内录音频采集：\(error.localizedDescription)", code: "AUDIO_CAPTURE_FAILED")
            }
            self.audioStream = nil
        }

        let mode = self.hasVideo ? "video+audio" : "audio-only"
        var startedPayload: [String: Any] = [
            "event": "started",
            "ok": true,
            "mode": mode,
            "hasVideo": self.hasVideo,
            "hasAudio": self.audioStream != nil,
            "audioSource": effectiveAudioSource
        ]
        if self.hasVideo {
            startedPayload["windowId"] = Int(targetWindowID)
            startedPayload["width"] = encWidth
            startedPayload["height"] = encHeight
            startedPayload["floating"] = selectedCandidate?.isFloating ?? false
        }
        emitJSON(startedPayload)
    }

    private func setupVideoCapture(candidate: WindowCandidate, videoURL: URL) async throws {
        let targetWindow = candidate.window
        targetWindowID = targetWindow.windowID

        let crop = candidate.isFloating
            ? await detectFloatingVideoCrop(for: targetWindow)
            : CropInsets(top: 0, bottom: 0, left: 0, right: 0)
        let cropW = max(120, targetWindow.frame.width - crop.left - crop.right)
        let cropH = max(80, targetWindow.frame.height - crop.top - crop.bottom)
        let sourceRect = CGRect(x: crop.left, y: crop.top, width: cropW, height: cropH)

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

        try? FileManager.default.removeItem(at: videoURL)
        try FileManager.default.createDirectory(at: videoURL.deletingLastPathComponent(), withIntermediateDirectories: true)

        let writer = try AVAssetWriter(outputURL: videoURL, fileType: .mp4)
        writer.shouldOptimizeForNetworkUse = true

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
            throw NSError(domain: "Recorder", code: -1, userInfo: [NSLocalizedDescriptionKey: "无法初始化视频编码器"])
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
            throw NSError(domain: "Recorder", code: -2, userInfo: [NSLocalizedDescriptionKey: writer.error?.localizedDescription ?? "无法写入视频"])
        }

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

        self.videoWriter = writer
        self.videoInput = vInput
        self.videoAudioInput = aInput
        self.videoStream = vStream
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

    private func closePCMIfNeeded() {
        if !pcmClosed, let h = pcmHandle {
            pcmClosed = true
            try? h.close()
        }
    }

    private func finishVideoWriter() async -> (ok: Bool, duration: Double, size: Int64, error: String?) {
        guard let videoURL = self.opts.videoOutputURL else {
            return (false, 0, 0, nil)
        }
        return await withCheckedContinuation { cont in
            writerQueue.async {
                guard let writer = self.videoWriter else {
                    cont.resume(returning: (false, 0, 0, nil))
                    return
                }
                if !self.videoSessionStarted || self.videoFramesWritten == 0 {
                    writer.cancelWriting()
                    try? FileManager.default.removeItem(at: videoURL)
                    cont.resume(returning: (false, 0, 0, "未采集到视频画面"))
                    return
                }
                let endPTS = self.maxValidPTS()
                if endPTS.isValid && self.firstPTS.isValid && endPTS > self.firstPTS {
                    writer.endSession(atSourceTime: endPTS)
                }
                self.videoInput?.markAsFinished()
                self.videoAudioInput?.markAsFinished()
                writer.finishWriting {
                    let duration: Double
                    if self.firstPTS.isValid && endPTS.isValid && endPTS > self.firstPTS {
                        duration = CMTimeGetSeconds(CMTimeSubtract(endPTS, self.firstPTS))
                    } else {
                        duration = 0
                    }
                    if writer.status == .completed {
                        let attrs = try? FileManager.default.attributesOfItem(atPath: videoURL.path)
                        let fileSize = (attrs?[.size] as? NSNumber)?.int64Value ?? 0
                        cont.resume(returning: (true, (duration * 10).rounded() / 10, fileSize, nil))
                    } else {
                        try? FileManager.default.removeItem(at: videoURL)
                        cont.resume(returning: (false, 0, 0, writer.error?.localizedDescription ?? "视频封装失败"))
                    }
                }
            }
        }
    }

    private func finishAudioWriter() async -> (ok: Bool, duration: Double, size: Int64, error: String?) {
        guard let audioURL = self.opts.audioOutputURL else {
            return (false, 0, 0, nil)
        }
        return await withCheckedContinuation { cont in
            writerQueue.async {
                guard let writer = self.audioWriter else {
                    cont.resume(returning: (false, 0, 0, nil))
                    return
                }
                if !self.audioSessionStarted || self.audioFramesWritten == 0 {
                    writer.cancelWriting()
                    try? FileManager.default.removeItem(at: audioURL)
                    cont.resume(returning: (false, 0, 0, "未采集到系统声音，请确认电脑正在播放音频或已授权系统录音"))
                    return
                }
                let startPTS = self.firstAudioPTS.isValid ? self.firstAudioPTS : self.firstPTS
                if self.lastAudioPTS.isValid && startPTS.isValid && self.lastAudioPTS > startPTS {
                    writer.endSession(atSourceTime: self.lastAudioPTS)
                }
                self.standaloneAudioInput?.markAsFinished()
                writer.finishWriting {
                    let duration: Double
                    if startPTS.isValid && self.lastAudioPTS.isValid && self.lastAudioPTS > startPTS {
                        duration = CMTimeGetSeconds(CMTimeSubtract(self.lastAudioPTS, startPTS))
                    } else {
                        duration = 0
                    }
                    if writer.status == .completed {
                        let attrs = try? FileManager.default.attributesOfItem(atPath: audioURL.path)
                        let fileSize = (attrs?[.size] as? NSNumber)?.int64Value ?? 0
                        cont.resume(returning: (true, (duration * 10).rounded() / 10, fileSize, nil))
                    } else {
                        try? FileManager.default.removeItem(at: audioURL)
                        cont.resume(returning: (false, 0, 0, writer.error?.localizedDescription ?? "音频封装失败"))
                    }
                }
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
        writerQueue.sync {
            self.closePCMIfNeeded()
        }

        let vRes = await finishVideoWriter()
        let aRes = await finishAudioWriter()

        let overallOk = vRes.ok || aRes.ok
        let mode = vRes.ok ? "video+audio" : "audio-only"
        var summary: [String: Any] = [
            "ok": overallOk,
            "event": "stopped",
            "reason": reason,
            "mode": mode,
            "hasVideo": vRes.ok,
            "hasAudio": aRes.ok,
            "audioSource": effectiveAudioSource,
            "output": vRes.ok ? (opts.videoOutputURL?.path ?? "") : "",
            "audioOutput": aRes.ok ? (opts.audioOutputURL?.path ?? "") : "",
            "poster": (vRes.ok && posterWritten) ? opts.posterPath : "",
            "duration": vRes.ok ? vRes.duration : aRes.duration,
            "audioDuration": aRes.duration,
            "width": vRes.ok ? encWidth : 0,
            "height": vRes.ok ? encHeight : 0,
            "size": vRes.size,
            "audioSize": aRes.size,
            "frames": videoFramesWritten,
            "audioFrames": audioFramesWritten
        ]
        if !overallOk {
            summary["code"] = hasVideo ? "NO_FRAMES" : "NO_AUDIO"
            summary["error"] = vRes.error ?? aRes.error ?? "未采集到有效的视频或音频内容"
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

        let pts = CMSampleBufferGetPresentationTimeStamp(sampleBuffer)
        guard pts.isValid else { return }

        if type == .screen {
            guard let writer = videoWriter, writer.status == .writing else { return }
            guard let attachments = CMSampleBufferGetSampleAttachmentsArray(sampleBuffer, createIfNecessary: false) as? [[SCStreamFrameInfo: Any]],
                  let statusRaw = attachments.first?[.status] as? Int,
                  let status = SCFrameStatus(rawValue: statusRaw),
                  status == .complete else {
                return
            }
            guard let pixelBuffer = CMSampleBufferGetImageBuffer(sampleBuffer) else { return }

            if !videoSessionStarted {
                writer.startSession(atSourceTime: pts)
                firstPTS = pts
                videoSessionStarted = true
                sessionStarted = true
                // 同步以完全相同的 firstPTS 启动独立音频封装器，保证音频/转写与视频 0.000s 精确对齐
                if let aWriter = audioWriter, aWriter.status == .writing, !audioSessionStarted {
                    aWriter.startSession(atSourceTime: pts)
                    firstAudioPTS = pts
                    audioSessionStarted = true
                }
            }

            if let vInput = videoInput, vInput.isReadyForMoreMediaData {
                if !lastVideoPTS.isValid || pts > lastVideoPTS {
                    if vInput.append(sampleBuffer) {
                        lastVideoPTS = pts
                        videoFramesWritten += 1
                        if !opts.posterPath.isEmpty && (videoFramesWritten == 1 || videoFramesWritten == 3) && posterSavedCount < 2 {
                            if saveBlurredPoster(from: pixelBuffer, to: opts.posterPath) {
                                posterWritten = true
                                posterSavedCount += 1
                            }
                        }
                    }
                }
            }
        } else if type == .audio {
            // 有视频模式：等待首帧视频（通常 <33ms）确定统一基准时间；若超过 1.5s 仍未出首帧则先启音频保底
            if hasVideo && !sessionStarted {
                if Date().timeIntervalSince(captureStartedAt) < 1.5 {
                    return
                }
                firstPTS = pts
                sessionStarted = true
            }

            if !sessionStarted {
                firstPTS = pts
                sessionStarted = true
            }

            if firstPTS.isValid && pts < firstPTS { return }

            // 1) 写入独立音频封装器（m4a）
            if let aWriter = audioWriter, aWriter.status == .writing {
                if !audioSessionStarted {
                    let startAt = firstPTS.isValid ? firstPTS : pts
                    aWriter.startSession(atSourceTime: startAt)
                    firstAudioPTS = startAt
                    audioSessionStarted = true
                }
                if let saInput = standaloneAudioInput, saInput.isReadyForMoreMediaData {
                    if !lastAudioPTS.isValid || pts >= lastAudioPTS {
                        if saInput.append(sampleBuffer) {
                            audioFramesWritten += 1
                        }
                    }
                }
            } else {
                audioFramesWritten += 1
            }

            // 2) 若有视频封装器且视频会话已开始，同步写入 MP4 音轨
            if videoSessionStarted, let vWriter = videoWriter, vWriter.status == .writing,
               let vaInput = videoAudioInput, vaInput.isReadyForMoreMediaData {
                if !lastAudioPTS.isValid || pts >= lastAudioPTS {
                    _ = vaInput.append(sampleBuffer)
                }
            }

            if !lastAudioPTS.isValid || pts >= lastAudioPTS {
                lastAudioPTS = pts
            }

            // 3) 若开启实时 PCM 推流或音量监听，实时重采样到 16kHz 16-bit 单声道 PCM
            if (!pcmClosed && pcmHandle != nil) || opts.emitLevel {
                if let (pcmData, rms) = resampler.convert(sampleBuffer) {
                    if !pcmClosed, let h = pcmHandle, !pcmData.isEmpty {
                        do {
                            try h.write(contentsOf: pcmData)
                        } catch {
                            pcmClosed = true
                        }
                    }
                    if opts.emitLevel {
                        let now = Date().timeIntervalSinceReferenceDate
                        if now - lastLevelEmitAt >= 0.14 {
                            lastLevelEmitAt = now
                            emitJSON(["event": "level", "rms": (rms * 1000).rounded() / 1000])
                        }
                    }
                }
            }
        }
    }

    // MARK: - SCStreamDelegate

    func stream(_ stream: SCStream, didStopWithError error: Error) {
        if stream === videoStream {
            if audioStream != nil {
                // 学生中途关了视频小窗：保留已录画面，继续纯系统内录音频不中断答题
                self.videoStream = nil
                emitJSON(["event": "video_ended", "reason": "window_closed"])
            } else {
                requestStop(reason: "window_closed")
            }
        } else if stream === audioStream {
            if videoStream == nil {
                requestStop(reason: "audio_stream_stopped")
            } else {
                self.audioStream = nil
            }
        }
    }
}

// MARK: - Entry Point

@main
struct MeetingRecorderCLI {
    static func main() async {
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
            failAndExit("用法：meeting-recorder --probe | --record [--output <mp4>] [--audio-output <m4a>] [--poster <jpg>] [--audio-only] [--audio-source system|meeting] [--pcm-fd <fd>] [--emit-level]", code: "INVALID_ARGS")
        }

        func argValue(_ flag: String) -> String? {
            guard let idx = args.firstIndex(of: flag), idx + 1 < args.count else { return nil }
            return args[idx + 1]
        }

        let outputPath = argValue("--output")
        let audioOutputPath = argValue("--audio-output")
        let posterPath = argValue("--poster") ?? ""
        let audioOnly = args.contains("--audio-only")
        let audioSource = (argValue("--audio-source") ?? "system").lowercased()
        let pcmFd = argValue("--pcm-fd").flatMap { Int32($0) }
        let emitLevel = args.contains("--emit-level")

        if (outputPath == nil || outputPath!.isEmpty) && (audioOutputPath == nil || audioOutputPath!.isEmpty) {
            failAndExit("至少需要提供 --output 或 --audio-output 参数", code: "INVALID_ARGS")
        }

        let options = RecorderOptions(
            videoOutputURL: (outputPath != nil && !outputPath!.isEmpty) ? URL(fileURLWithPath: outputPath!) : nil,
            audioOutputURL: (audioOutputPath != nil && !audioOutputPath!.isEmpty) ? URL(fileURLWithPath: audioOutputPath!) : nil,
            posterPath: posterPath,
            audioOnly: audioOnly,
            audioSource: audioSource == "meeting" ? "meeting" : "system",
            pcmFd: pcmFd,
            emitLevel: emitLevel
        )

        let recorder = MeetingRecorder(options: options)

        signal(SIGINT, SIG_IGN)
        signal(SIGTERM, SIG_IGN)
        let sigintSrc = DispatchSource.makeSignalSource(signal: SIGINT, queue: .global())
        sigintSrc.setEventHandler { recorder.requestStop(reason: "sigint") }
        sigintSrc.resume()
        let sigtermSrc = DispatchSource.makeSignalSource(signal: SIGTERM, queue: .global())
        sigtermSrc.setEventHandler { recorder.requestStop(reason: "sigterm") }
        sigtermSrc.resume()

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
                "displaysCount": content.displays.count,
                "canRecordAudioOnly": !content.displays.isEmpty,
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
