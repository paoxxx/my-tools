import AppKit
import Foundation
import SwiftUI
import Translation

public enum TranslationError: LocalizedError {
    case emptyInput
    case appleTranslationUnavailable(String)
    case apiConfigurationMissing
    case networkFailed(String)

    public var errorDescription: String? {
        switch self {
        case .emptyInput:
            return "未检测到需要翻译的文字。"
        case .appleTranslationUnavailable(let reason):
            return "系统离线翻译不可用：\(reason)"
        case .apiConfigurationMissing:
            return "尚未在设置中填写自定义翻译 API Key。"
        case .networkFailed(let reason):
            return "在线翻译请求失败：\(reason)"
        }
    }
}

/// 隐藏的 macOS 15 SwiftUI Translation 框架桥接窗口，支持无弹窗免配置离线英译中
@MainActor
public final class AppleTranslationBridge: ObservableObject {
    public static let shared = AppleTranslationBridge()

    fileprivate struct PendingJob {
        let texts: [String]
        let continuation: CheckedContinuation<[String], Error>
    }

    @Published fileprivate var configuration: TranslationSession.Configuration?
    fileprivate var pendingJob: PendingJob?
    private var hostWindow: NSWindow?

    private init() {}

    public func ensureHostMounted() {
        guard hostWindow == nil else { return }
        let window = NSWindow(
            contentRect: CGRect(x: -5000, y: -5000, width: 10, height: 10),
            styleMask: [.borderless],
            backing: .buffered,
            defer: false
        )
        window.isOpaque = false
        window.backgroundColor = .clear
        window.ignoresMouseEvents = true
        window.isReleasedWhenClosed = false
        window.contentView = NSHostingView(rootView: AppleTranslationHostView(bridge: self))
        window.orderBack(nil)
        self.hostWindow = window
    }

    public func translateEnToZhHans(_ texts: [String]) async throws -> [String] {
        guard !texts.isEmpty else { return [] }
        ensureHostMounted()

        // 先检测离线语言包是否已就绪，避免在后台默默卡死等待系统下载弹窗
        let availability = LanguageAvailability()
        let status = await availability.status(
            from: Locale.Language(identifier: "en"),
            to: Locale.Language(identifier: "zh-Hans")
        )
        guard status == .installed else {
            throw TranslationError.appleTranslationUnavailable("尚未下载 macOS 英语-简体中文离线语言包（可在系统设置 → 通用 → 语言与地区 → 翻译语言 中下载，当前自动切换在线兜底）")
        }

        return try await withCheckedThrowingContinuation { continuation in
            self.pendingJob = PendingJob(texts: texts, continuation: continuation)
            if self.configuration == nil {
                self.configuration = TranslationSession.Configuration(
                    source: Locale.Language(identifier: "en"),
                    target: Locale.Language(identifier: "zh-Hans")
                )
            } else {
                self.configuration?.invalidate()
            }
        }
    }
}

private struct AppleTranslationHostView: View {
    @ObservedObject var bridge: AppleTranslationBridge

    var body: some View {
        Color.clear
            .frame(width: 2, height: 2)
            .translationTask(bridge.configuration) { session in
                guard let job = await MainActor.run(body: { () -> AppleTranslationBridge.PendingJob? in
                    let current = bridge.pendingJob
                    bridge.pendingJob = nil
                    return current
                }) else { return }

                do {
                    let requests = job.texts.enumerated().map { idx, text in
                        TranslationSession.Request(sourceText: text, clientIdentifier: "\(idx)")
                    }
                    let responses = try await session.translations(from: requests)
                    var results = Array(repeating: "", count: job.texts.count)
                    for resp in responses {
                        if let idxStr = resp.clientIdentifier, let idx = Int(idxStr), idx < results.count {
                            results[idx] = resp.targetText
                        }
                    }
                    job.continuation.resume(returning: results)
                } catch {
                    job.continuation.resume(throwing: error)
                }
            }
    }
}

/// 统一多引擎翻译服务：自动（系统离线 + 免费在线兜底） / 仅系统离线 / 免费在线 / 自定义 OpenAI 兼容 API
@MainActor
public final class TranslationService {
    public static let shared = TranslationService()

    private let session: URLSession = {
        let cfg = URLSessionConfiguration.default
        cfg.timeoutIntervalForRequest = 15
        cfg.timeoutIntervalForResource = 25
        return URLSession(configuration: cfg)
    }()

    private init() {}

    public func translateBlocksToSimplifiedChinese(_ blocks: [RecognizedTextBlock]) async throws -> [RecognizedTextBlock] {
        guard !blocks.isEmpty else { throw TranslationError.emptyInput }
        let sourceTexts = blocks.map(\.text)
        let translatedTexts = try await translateBatch(sourceTexts)
        return zip(blocks, translatedTexts).map { block, zh in
            var copy = block
            copy.translatedText = zh.isEmpty ? block.text : zh
            return copy
        }
    }

    public func translateBatch(_ texts: [String]) async throws -> [String] {
        guard !texts.isEmpty else { return [] }
        let settings = AppSettings.shared

        switch settings.translationEngineMode {
        case .customAPI:
            return try await translateWithCustomAPI(
                texts,
                baseURL: settings.customAPIBaseURL,
                apiKey: settings.customAPIKey,
                model: settings.customAPIModel
            )

        case .appleOffline:
            return try await AppleTranslationBridge.shared.translateEnToZhHans(texts)

        case .onlineFree:
            return try await translateOnlineFree(texts)

        case .auto:
            // 如果用户已填写自定义 Key 且切换到自动，仍优先按“系统离线 → 免费在线兜底”实现零成本免配置
            do {
                return try await AppleTranslationBridge.shared.translateEnToZhHans(texts)
            } catch {
                return try await translateOnlineFree(texts)
            }
        }
    }

    // MARK: - 免费在线免配置翻译（Google Translate 公开接口 + MyMemory 备用）

    private func translateOnlineFree(_ texts: [String]) async throws -> [String] {
        // 并发翻译各文本块，保持顺序
        return try await withThrowingTaskGroup(of: (Int, String).self) { group in
            for (index, text) in texts.enumerated() {
                group.addTask {
                    let translated = try await self.translateSingleFree(text)
                    return (index, translated)
                }
            }

            var results = Array(repeating: "", count: texts.count)
            for try await (idx, value) in group {
                results[idx] = value
            }
            return results
        }
    }

    private func translateSingleFree(_ text: String) async throws -> String {
        // 如果本身已经是纯中文或纯数字标点，直接保留原文
        if isLikelyAlreadyChineseOrNumeric(text) {
            return text
        }

        // 首选 Google Translate 免费 Web 端点
        if let googleResult = try? await translateViaGoogleGTX(text), !googleResult.isEmpty {
            return googleResult
        }

        // 备选 MyMemory 免费接口
        if let myMemoryResult = try? await translateViaMyMemory(text), !myMemoryResult.isEmpty {
            return myMemoryResult
        }

        throw TranslationError.networkFailed("免费在线翻译服务暂不可达，请检查网络连接或在设置中配置自定义 API。")
    }

    private func translateViaGoogleGTX(_ text: String) async throws -> String {
        var components = URLComponents(string: "https://translate.googleapis.com/translate_a/single")!
        components.queryItems = [
            URLQueryItem(name: "client", value: "gtx"),
            URLQueryItem(name: "sl", value: "auto"),
            URLQueryItem(name: "tl", value: "zh-CN"),
            URLQueryItem(name: "dt", value: "t"),
            URLQueryItem(name: "q", value: text)
        ]
        guard let url = components.url else { throw TranslationError.networkFailed("URL 构造失败") }

        var request = URLRequest(url: url)
        request.setValue("Mozilla/5.0", forHTTPHeaderField: "User-Agent")

        let (data, response) = try await session.data(for: request)
        guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            throw TranslationError.networkFailed("HTTP 状态异常")
        }

        guard let json = try JSONSerialization.jsonObject(with: data) as? [Any],
              let segments = json.first as? [Any] else {
            throw TranslationError.networkFailed("响应格式解析失败")
        }

        var output = ""
        for seg in segments {
            if let arr = seg as? [Any], let piece = arr.first as? String {
                output += piece
            }
        }
        return output.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private func translateViaMyMemory(_ text: String) async throws -> String {
        var components = URLComponents(string: "https://api.mymemory.translated.net/get")!
        components.queryItems = [
            URLQueryItem(name: "q", value: text),
            URLQueryItem(name: "langpair", value: "en|zh-CN")
        ]
        guard let url = components.url else { throw TranslationError.networkFailed("URL 构造失败") }

        let (data, response) = try await session.data(from: url)
        guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            throw TranslationError.networkFailed("MyMemory HTTP 状态异常")
        }

        struct Resp: Decodable {
            struct DataObj: Decodable { let translatedText: String }
            let responseData: DataObj
        }
        let decoded = try JSONDecoder().decode(Resp.self, from: data)
        return decoded.responseData.translatedText.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    // MARK: - 自定义 OpenAI 兼容 API（支持 DeepSeek / OpenAI / 硅基流动 / 火山等）

    private func translateWithCustomAPI(
        _ texts: [String],
        baseURL: String,
        apiKey: String,
        model: String
    ) async throws -> [String] {
        let trimmedKey = apiKey.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmedKey.isEmpty else { throw TranslationError.apiConfigurationMissing }
        guard let url = URL(string: baseURL.trimmingCharacters(in: .whitespacesAndNewlines)) else {
            throw TranslationError.networkFailed("自定义 API URL 无效")
        }

        let inputJSON = String(data: try JSONEncoder().encode(texts), encoding: .utf8) ?? "[]"
        let systemPrompt = """
        You are a precise UI and document translator. Translate each English string in the input JSON array into concise, natural Simplified Chinese.
        Return ONLY a JSON object with a single key "translations" containing an array of strings with the exact same length and order as the input. No markdown fences.
        """

        let body: [String: Any] = [
            "model": model.isEmpty ? "deepseek-chat" : model,
            "temperature": 0.1,
            "messages": [
                ["role": "system", "content": systemPrompt],
                ["role": "user", "content": inputJSON]
            ]
        ]

        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("Bearer \(trimmedKey)", forHTTPHeaderField: "Authorization")
        request.httpBody = try JSONSerialization.data(withJSONObject: body)

        let (data, response) = try await session.data(for: request)
        guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            let msg = String(data: data, encoding: .utf8) ?? "HTTP 错误"
            throw TranslationError.networkFailed(msg)
        }

        struct ChatResp: Decodable {
            struct Choice: Decodable {
                struct Message: Decodable { let content: String }
                let message: Message
            }
            let choices: [Choice]
        }

        let decoded = try JSONDecoder().decode(ChatResp.self, from: data)
        guard var content = decoded.choices.first?.message.content.trimmingCharacters(in: .whitespacesAndNewlines) else {
            throw TranslationError.networkFailed("API 返回内容为空")
        }

        // 剥离可能残留的 markdown 代码块包裹
        if content.hasPrefix("```") {
            content = content
                .replacingOccurrences(of: "```json", with: "")
                .replacingOccurrences(of: "```", with: "")
                .trimmingCharacters(in: .whitespacesAndNewlines)
        }

        struct Payload: Decodable { let translations: [String] }
        if let jsonData = content.data(using: .utf8),
           let parsed = try? JSONDecoder().decode(Payload.self, from: jsonData),
           parsed.translations.count == texts.count {
            return parsed.translations
        }

        // 若模型直接返回数组
        if let jsonData = content.data(using: .utf8),
           let array = try? JSONDecoder().decode([String].self, from: jsonData),
           array.count == texts.count {
            return array
        }

        throw TranslationError.networkFailed("无法解析自定义 API 返回的翻译数组")
    }

    private func isLikelyAlreadyChineseOrNumeric(_ text: String) -> Bool {
        var latinCount = 0
        var cjkCount = 0
        for scalar in text.unicodeScalars {
            if (0x41...0x5A).contains(scalar.value) || (0x61...0x7A).contains(scalar.value) {
                latinCount += 1
            } else if (0x4E00...0x9FFF).contains(scalar.value) {
                cjkCount += 1
            }
        }
        return latinCount == 0 || (cjkCount > latinCount * 2)
    }
}
