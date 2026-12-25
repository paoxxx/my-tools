import AppKit
import Carbon
import SwiftUI

/// 设置界面：全局快捷键自定义、截图工具栏功能排序、翻译引擎配置、仓库保留策略
public struct SettingsView: View {
    @ObservedObject var settings: AppSettings
    @State private var selectedTab: SettingsTab = .general

    enum SettingsTab: String, CaseIterable, Identifiable {
        case general = "快捷键与通用"
        case toolbar = "工具栏排序"
        case translation = "翻译引擎"
        var id: String { rawValue }
    }

    public var body: some View {
        VStack(spacing: 0) {
            Picker("", selection: $selectedTab) {
                ForEach(SettingsTab.allCases) { tab in
                    Text(tab.rawValue).tag(tab)
                }
            }
            .pickerStyle(.segmented)
            .padding(.horizontal, 18)
            .padding(.top, 14)
            .padding(.bottom, 10)

            Divider()

            Group {
                switch selectedTab {
                case .general:
                    generalTab
                case .toolbar:
                    toolbarOrderTab
                case .translation:
                    translationTab
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
        .frame(width: 560, height: 470)
    }

    // MARK: - 1. 快捷键与通用

    private var generalTab: some View {
        Form {
            Section("截图全局快捷键") {
                HStack {
                    Text("启动截图")
                    Spacer()
                    HotKeyRecorderView(hotKey: $settings.captureHotKey)
                    Button("恢复默认") {
                        settings.resetHotKey()
                    }
                    .controlSize(.small)
                }
                Text("默认快捷键为 Control + A（⌃ A），点击右侧按键框后直接按下新的组合键即可修改。")
                    .font(.caption)
                    .foregroundColor(.secondary)
            }

            Section("窗口吸附与固定区域") {
                Toggle("鼠标移动自动吸附应用窗口", isOn: $settings.smartSnapEnabled)

                HStack {
                    if settings.isFixedRegionEnabled, let rect = settings.fixedRegionRect {
                        Text("已固定区域：\(Int(rect.width)) × \(Int(rect.height)) pt（下次截图默认该大小）")
                            .font(.callout)
                    } else {
                        Text("未固定区域（可在截图工具栏点击图钉图标固定当前选区）")
                            .font(.callout)
                            .foregroundColor(.secondary)
                    }
                    Spacer()
                    if settings.isFixedRegionEnabled {
                        Button("取消固定") {
                            settings.clearFixedRegion()
                        }
                        .controlSize(.small)
                    }
                }
            }

            Section("截图仓库（默认自动保存）") {
                Stepper(value: $settings.retentionDays, in: 1...30) {
                    HStack {
                        Text("仓库图片保留期限")
                        Spacer()
                        Text("\(settings.retentionDays) 天（过期自动清理）")
                            .foregroundColor(.secondary)
                    }
                }
            }

            Section("系统权限") {
                HStack {
                    let granted = ScreenCaptureService.shared.hasScreenCapturePermission()
                    Image(systemName: granted ? "checkmark.shield.fill" : "exclamationmark.triangle.fill")
                        .foregroundColor(granted ? .green : .orange)
                    Text(granted ? "已获取录屏权限，可正常截图" : "尚未获取“录屏与系统录音”权限")
                    Spacer()
                    Button("前往系统设置") {
                        if let url = URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture") {
                            NSWorkspace.shared.open(url)
                        }
                    }
                }
            }
        }
        .formStyle(.grouped)
    }

    // MARK: - 2. 截图工具栏排序

    private var toolbarOrderTab: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                VStack(alignment: .leading, spacing: 2) {
                    Text("自定义截图工具栏按钮顺序")
                        .font(.headline)
                    Text("拖拽列表项或点击上下箭头，截图悬浮条将立刻按此处顺序显示。")
                        .font(.caption)
                        .foregroundColor(.secondary)
                }
                Spacer()
                Button("恢复默认顺序") {
                    settings.resetToolOrder()
                }
            }
            .padding(.horizontal, 18)
            .padding(.top, 14)

            List {
                ForEach(Array(settings.toolOrder.enumerated()), id: \.element.id) { index, tool in
                    HStack(spacing: 10) {
                        Image(systemName: "line.3.horizontal")
                            .foregroundColor(.secondary)
                        Text("\(index + 1).")
                            .font(.monospacedDigit(.caption)())
                            .foregroundColor(.secondary)
                            .frame(width: 22, alignment: .trailing)
                        if tool == .text {
                            Text("字")
                                .font(.system(size: 13, weight: .semibold))
                                .frame(width: 20)
                                .foregroundColor(.accentColor)
                        } else {
                            Image(systemName: tool.systemImage)
                                .frame(width: 20)
                                .foregroundColor(.accentColor)
                        }
                        Text(tool.displayName)
                            .font(.system(size: 13, weight: .medium))
                        Spacer()

                        Button {
                            moveTool(at: index, by: -1)
                        } label: {
                            Image(systemName: "chevron.up")
                        }
                        .buttonStyle(.borderless)
                        .disabled(index == 0)

                        Button {
                            moveTool(at: index, by: 1)
                        } label: {
                            Image(systemName: "chevron.down")
                        }
                        .buttonStyle(.borderless)
                        .disabled(index == settings.toolOrder.count - 1)
                    }
                    .padding(.vertical, 3)
                }
                .onMove { indices, newOffset in
                    settings.toolOrder.move(fromOffsets: indices, toOffset: newOffset)
                }
            }
            .listStyle(.inset(alternatesRowBackgrounds: true))
            .clipShape(RoundedRectangle(cornerRadius: 8))
            .padding(.horizontal, 18)
            .padding(.bottom, 14)
        }
    }

    private func moveTool(at index: Int, by delta: Int) {
        let target = index + delta
        guard settings.toolOrder.indices.contains(index),
              settings.toolOrder.indices.contains(target) else { return }
        settings.toolOrder.swapAt(index, target)
    }

    // MARK: - 3. 翻译引擎设置

    private var translationTab: some View {
        Form {
            Section("英译中翻译引擎") {
                Picker("工作模式", selection: $settings.translationEngineMode) {
                    ForEach(TranslationEngineMode.allCases) { mode in
                        Text(mode.title).tag(mode)
                    }
                }

                Text("默认“自动”模式优先调用 macOS 15 本地离线翻译（免配置、无联网延迟）；若未下载系统语言包则自动平滑使用免费在线翻译兜底。")
                    .font(.caption)
                    .foregroundColor(.secondary)
            }

            Section("自定义大模型 / OpenAI 兼容 API（可选）") {
                TextField("API 地址 (Chat Completions)", text: $settings.customAPIBaseURL)
                SecureField("API Key", text: $settings.customAPIKey)
                TextField("模型名称 (如 deepseek-chat / gpt-4o-mini)", text: $settings.customAPIModel)

                Text("切换到上方“自定义大模型 / OpenAI 兼容 API”模式后生效，支持 DeepSeek、OpenAI、硅基流动等任意兼容接口。")
                    .font(.caption)
                    .foregroundColor(.secondary)
            }
        }
        .formStyle(.grouped)
    }
}

/// 原生快捷键录制控件：点击进入录制态，按下修饰键+字母/数字/功能键即保存
public struct HotKeyRecorderView: NSViewRepresentable {
    @Binding public var hotKey: HotKeyConfig

    public func makeNSView(context: Context) -> HotKeyRecorderButton {
        let btn = HotKeyRecorderButton()
        btn.hotKey = hotKey
        btn.onRecorded = { newConfig in
            DispatchQueue.main.async {
                self.hotKey = newConfig
            }
        }
        return btn
    }

    public func updateNSView(_ nsView: HotKeyRecorderButton, context: Context) {
        if !nsView.isRecording {
            nsView.hotKey = hotKey
        }
    }
}

public final class HotKeyRecorderButton: NSButton {
    public var hotKey: HotKeyConfig = .defaultCapture {
        didSet { updateTitle() }
    }
    public var onRecorded: ((HotKeyConfig) -> Void)?
    public private(set) var isRecording = false

    private var keyMonitor: Any?

    public override init(frame frameRect: NSRect) {
        super.init(frame: frameRect)
        bezelStyle = .rounded
        target = self
        action = #selector(toggleRecording)
        updateTitle()
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    deinit {
        stopMonitoring()
    }

    private func updateTitle() {
        title = isRecording ? "请按下新快捷键… (Esc取消)" : "  \(hotKey.displayString)  "
    }

    @objc private func toggleRecording() {
        if isRecording {
            stopRecording()
        } else {
            startRecording()
        }
    }

    private func startRecording() {
        isRecording = true
        updateTitle()
        stopMonitoring()

        keyMonitor = NSEvent.addLocalMonitorForEvents(matching: .keyDown) { [weak self] event in
            guard let self else { return event }
            if event.keyCode == 53 { // Escape 取消录制
                self.stopRecording()
                return nil
            }
            let flags = event.modifierFlags.intersection(.deviceIndependentFlagsMask)
            let carbonMods = HotKeyConfig.carbonModifiers(from: flags)
            // 要求至少包含一个修饰键（Control / Option / Command / Shift），防止误把普通打字键占掉
            guard carbonMods != 0 else {
                NSSound.beep()
                return nil
            }
            let config = HotKeyConfig(keyCode: UInt32(event.keyCode), carbonModifiers: carbonMods)
            self.hotKey = config
            self.stopRecording()
            self.onRecorded?(config)
            return nil
        }
    }

    private func stopRecording() {
        isRecording = false
        stopMonitoring()
        updateTitle()
    }

    private func stopMonitoring() {
        if let keyMonitor {
            NSEvent.removeMonitor(keyMonitor)
            self.keyMonitor = nil
        }
    }
}
