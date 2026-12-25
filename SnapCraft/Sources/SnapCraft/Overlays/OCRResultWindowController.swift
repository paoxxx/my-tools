import AppKit
import SwiftUI

private final class NonActivatingOCRPanel: NSPanel {
    override var canBecomeKey: Bool { true }
    override var canBecomeMain: Bool { false }
}

/// 提取文字（OCR）轻悬浮面板：保留原图换行/分段/缩进排版，且弹出时绝不把后台仓库主界面翻到前台
@MainActor
public final class OCRResultWindowController {
    private var panel: NonActivatingOCRPanel?

    public func presentOCR(for cgImage: CGImage) {
        let vm = OCRResultViewModel(image: cgImage)

        let panel = NonActivatingOCRPanel(
            contentRect: CGRect(x: 0, y: 0, width: 600, height: 440),
            styleMask: [.titled, .closable, .resizable, .utilityWindow, .nonactivatingPanel],
            backing: .buffered,
            defer: false
        )
        panel.title = "提取文字 (OCR)"
        panel.level = .floating
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
        panel.center()
        panel.isReleasedWhenClosed = false
        panel.contentView = NSHostingView(rootView: OCRResultView(viewModel: vm))
        panel.makeKeyAndOrderFront(nil)
        self.panel = panel

        vm.runOCR()
    }
}

@MainActor
private final class OCRResultViewModel: ObservableObject {
    let image: CGImage
    let previewNSImage: NSImage
    @Published var recognizedText: String = ""
    @Published var isProcessing: Bool = true
    @Published var statusTip: String = "正在本地离线识别文字…"

    init(image: CGImage) {
        self.image = image
        self.previewNSImage = NSImage(cgImage: image, size: NSSize(width: image.width, height: image.height))
    }

    func runOCR() {
        isProcessing = true
        statusTip = "正在本地离线识别文字…"
        Task { @MainActor in
            do {
                let text = try await OCRService.extractPlainText(from: image)
                self.recognizedText = text
                self.isProcessing = false
                if text.isEmpty {
                    self.statusTip = "未检测到文字（选区像素：\(image.width)×\(image.height)）"
                } else {
                    let lineCount = text.components(separatedBy: .newlines).count
                    self.statusTip = "识别完成（\(lineCount) 行，共 \(text.count) 字，已保留原分段位置）"
                }
            } catch {
                self.isProcessing = false
                self.statusTip = "识别失败：\(error.localizedDescription)"
            }
        }
    }

    func translateExtractedText() {
        guard !recognizedText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return }
        isProcessing = true
        statusTip = "正在翻译为简体中文…"
        let rawLines = recognizedText.components(separatedBy: "\n")
        let nonEmptyIndices = rawLines.indices.filter { !rawLines[$0].trimmingCharacters(in: .whitespaces).isEmpty }
        let textsToTranslate = nonEmptyIndices.map { rawLines[$0] }

        Task { @MainActor in
            do {
                let translated = try await TranslationService.shared.translateBatch(textsToTranslate)
                var merged = rawLines
                for (offset, lineIdx) in nonEmptyIndices.enumerated() where offset < translated.count {
                    // 保留原行首缩进空格
                    let leadingSpaces = rawLines[lineIdx].prefix { $0 == " " }
                    merged[lineIdx] = String(leadingSpaces) + translated[offset]
                }
                self.recognizedText = merged.joined(separator: "\n")
                self.isProcessing = false
                self.statusTip = "已翻译为简体中文（保留原排版分段）"
            } catch {
                self.isProcessing = false
                self.statusTip = "翻译失败：\(error.localizedDescription)"
            }
        }
    }

    func copyAll() {
        let pb = NSPasteboard.general
        pb.clearContents()
        pb.setString(recognizedText, forType: .string)
        statusTip = "已复制全部文字到剪贴板"
    }
}

private struct OCRResultView: View {
    @ObservedObject var viewModel: OCRResultViewModel

    var body: some View {
        VStack(spacing: 10) {
            HStack(spacing: 8) {
                if viewModel.isProcessing {
                    ProgressView().controlSize(.small)
                }
                Text(viewModel.statusTip)
                    .font(.system(size: 12))
                    .foregroundColor(.secondary)
                    .lineLimit(1)
                Spacer()

                Button("重试") {
                    viewModel.runOCR()
                }
                .disabled(viewModel.isProcessing)

                Button("英译中") {
                    viewModel.translateExtractedText()
                }
                .disabled(viewModel.isProcessing || viewModel.recognizedText.isEmpty)

                Button("复制全部") {
                    viewModel.copyAll()
                }
                .buttonStyle(.borderedProminent)
                .disabled(viewModel.recognizedText.isEmpty)
            }
            .padding(.horizontal, 14)
            .padding(.top, 12)

            HStack {
                Image(nsImage: viewModel.previewNSImage)
                    .resizable()
                    .aspectRatio(contentMode: .fit)
                    .frame(maxHeight: 88)
                    .cornerRadius(6)
                    .overlay(
                        RoundedRectangle(cornerRadius: 6)
                            .stroke(Color.secondary.opacity(0.2), lineWidth: 0.8)
                    )
                Spacer()
            }
            .padding(.horizontal, 14)

            TextEditor(text: $viewModel.recognizedText)
                .font(.system(size: 13, design: .monospaced))
                .padding(6)
                .background(Color(nsColor: .textBackgroundColor))
                .clipShape(RoundedRectangle(cornerRadius: 8))
                .overlay(
                    RoundedRectangle(cornerRadius: 8)
                        .stroke(Color.secondary.opacity(0.25), lineWidth: 1)
                )
                .padding(.horizontal, 14)
                .padding(.bottom, 14)
        }
        .frame(minWidth: 480, minHeight: 350)
    }
}
