import SwiftUI
import AppKit
import Carbon

struct ContentView: View {
    @ObservedObject var state: AppState

    // Example Learner state
    @State private var exampleInput: String = ""
    @State private var learnedCandidates: [LearnedFormatCandidate] = []
    @State private var selectedCandidateIndex: Int = 0
    @State private var customPresetName: String = ""
    @State private var showManualPatternEditor: Bool = false
    @State private var manualPattern: String = ""
    @State private var learnerFeedback: String?

    // Test area & UI state
    @State private var testFieldText: String = ""
    @State private var copiedBanner: Bool = false
    @State private var selectedTab: AppTab = .main

    enum AppTab: String, CaseIterable, Identifiable {
        case main = "格式与学习"
        case settings = "快捷键与设置"
        var id: String { rawValue }
    }

    var body: some View {
        VStack(spacing: 0) {
            heroHeader
            Divider()

            if !state.hasAccessibilityPermission {
                accessibilityBanner
            }

            if let err = state.hotKeyRegistrationError {
                hotKeyErrorBanner(err)
            }

            Picker("", selection: $selectedTab) {
                ForEach(AppTab.allCases) { tab in
                    Text(tab.rawValue).tag(tab)
                }
            }
            .pickerStyle(.segmented)
            .padding(.horizontal, 18)
            .padding(.vertical, 10)

            ScrollView {
                VStack(spacing: 14) {
                    if selectedTab == .main {
                        learnerCard
                        presetsCard
                        quickTestCard
                    } else {
                        hotKeySettingsCard
                        behaviorSettingsCard
                        recentHistoryCard
                    }
                }
                .padding(.horizontal, 18)
                .padding(.bottom, 18)
            }
        }
        .frame(minWidth: 520, idealWidth: 560, minHeight: 650, idealHeight: 720)
        .background(Color(nsColor: .windowBackgroundColor))
    }

    // MARK: - Hero Header

    private var heroHeader: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .center) {
                HStack(spacing: 8) {
                    Image(systemName: "clock.badge.checkmark.fill")
                        .font(.system(size: 20))
                        .foregroundStyle(Color.accentColor)
                    VStack(alignment: .leading, spacing: 1) {
                        Text("快时 TimeTyper")
                            .font(.system(size: 16, weight: .bold))
                        Text("后台静默常驻 · 不占程序坞与菜单栏 · 按 \(state.insertHotKey.readableString) 随时键入")
                            .font(.system(size: 11))
                            .foregroundStyle(.secondary)
                    }
                }

                Spacer()

                Toggle(isOn: $state.isHotKeyEnabled) {
                    Text(state.isHotKeyEnabled ? "监听中" : "已暂停")
                        .font(.system(size: 12, weight: .medium))
                        .foregroundStyle(state.isHotKeyEnabled ? .green : .secondary)
                }
                .toggleStyle(.switch)
                .controlSize(.small)
            }

            // Live timestamp display box
            HStack(alignment: .center, spacing: 12) {
                VStack(alignment: .leading, spacing: 4) {
                    HStack(spacing: 6) {
                        Text("当前激活：\(state.activePreset.name)")
                            .font(.system(size: 11, weight: .medium))
                            .foregroundStyle(.secondary)
                        Text(state.activePreset.pattern)
                            .font(.system(size: 10, design: .monospaced))
                            .padding(.horizontal, 6)
                            .padding(.vertical, 2)
                            .background(Color.accentColor.opacity(0.12), in: RoundedRectangle(cornerRadius: 4))
                            .foregroundStyle(Color.accentColor)
                    }

                    Text(state.currentFormattedTime(date: state.now))
                        .font(.system(size: 26, weight: .bold, design: .monospaced))
                        .textSelection(.enabled)
                        .lineLimit(1)
                        .minimumScaleFactor(0.65)
                }

                Spacer()

                VStack(alignment: .trailing, spacing: 6) {
                    Button {
                        let text = state.currentFormattedTime()
                        TextInjector.copyToClipboard(text)
                        copiedBanner = true
                        DispatchQueue.main.asyncAfter(deadline: .now() + 1.4) {
                            copiedBanner = false
                        }
                    } label: {
                        Label(copiedBanner ? "已复制" : "复制", systemImage: copiedBanner ? "checkmark" : "doc.on.doc")
                            .font(.system(size: 12, weight: .medium))
                    }
                    .buttonStyle(.borderedProminent)
                    .controlSize(.small)

                    Text("全局快捷键 \(state.insertHotKey.displayString)")
                        .font(.system(size: 11, weight: .semibold, design: .monospaced))
                        .padding(.horizontal, 8)
                        .padding(.vertical, 3)
                        .background(Color.primary.opacity(0.07), in: Capsule())
                }
            }
            .padding(14)
            .background(Color(nsColor: .controlBackgroundColor), in: RoundedRectangle(cornerRadius: 12))
            .overlay(
                RoundedRectangle(cornerRadius: 12)
                    .strokeBorder(Color.primary.opacity(0.08), lineWidth: 1)
            )
        }
        .padding(.horizontal, 18)
        .padding(.vertical, 14)
    }

    // MARK: - Banners

    private var accessibilityBanner: some View {
        HStack(spacing: 10) {
            Image(systemName: "hand.raised.fill")
                .foregroundStyle(.orange)
                .font(.system(size: 16))
            VStack(alignment: .leading, spacing: 2) {
                Text("需要开启「辅助功能」权限，才能按 \(state.insertHotKey.readableString) 直接在光标后自动输入")
                    .font(.system(size: 12, weight: .semibold))
                Text("打开 系统设置 > 隐私与安全性 > 辅助功能，勾选「快时 / TimeTyper」（如更新后已勾选但仍提示，请先删掉旧项再重新添加）。")
                    .font(.system(size: 11))
                    .foregroundStyle(.secondary)
            }
            Spacer()
            Button("去授权") {
                TextInjector.openAccessibilitySettings()
            }
            .buttonStyle(.borderedProminent)
            .tint(.orange)
            .controlSize(.small)
        }
        .padding(.horizontal, 18)
        .padding(.vertical, 10)
        .background(Color.orange.opacity(0.12))
    }

    private func hotKeyErrorBanner(_ message: String) -> some View {
        HStack(spacing: 8) {
            Image(systemName: "exclamationmark.triangle.fill")
                .foregroundStyle(.red)
            Text(message)
                .font(.system(size: 12))
                .foregroundStyle(.primary)
            Spacer()
        }
        .padding(.horizontal, 18)
        .padding(.vertical, 8)
        .background(Color.red.opacity(0.12))
    }

    // MARK: - Example Learner Card

    private var learnerCard: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Label("给个例子，让我学会新格式", systemImage: "sparkles")
                    .font(.system(size: 14, weight: .semibold))
                Spacer()
                Button(showManualPatternEditor ? "收起手动模板" : "手动微调模板") {
                    withAnimation(.easeInOut(duration: 0.18)) {
                        showManualPatternEditor.toggle()
                        if showManualPatternEditor && manualPattern.isEmpty {
                            manualPattern = activeLearnedPattern ?? state.activePreset.pattern
                        }
                    }
                }
                .buttonStyle(.link)
                .font(.system(size: 11))
            }

            Text("直接打出一个你想要的时间样式（可带中文、括号、前缀），程序会自动分析结构并学会实时套用：")
                .font(.system(size: 11.5))
                .foregroundStyle(.secondary)

            HStack(spacing: 8) {
                TextField("例如：26-1223-1557、2026年12月23日 15点57分、[261223_1557]", text: $exampleInput)
                    .textFieldStyle(.roundedBorder)
                    .font(.system(size: 13, design: .monospaced))
                    .onChange(of: exampleInput) { _, newValue in
                        runLearning(for: newValue)
                    }

                if !exampleInput.isEmpty {
                    Button {
                        exampleInput = ""
                        learnedCandidates = []
                        manualPattern = ""
                        learnerFeedback = nil
                    } label: {
                        Image(systemName: "xmark.circle.fill")
                            .foregroundStyle(.secondary)
                    }
                    .buttonStyle(.plain)
                }
            }

            // Quick inspiration chips
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 6) {
                    Text("试试例子：")
                        .font(.system(size: 11))
                        .foregroundStyle(.secondary)
                    ForEach([
                        "26-1223-1557",
                        "2026年12月23日 15点57分",
                        "261223_1557",
                        "2026/12/23 周三 15:57",
                        "笔记_26-1223-1557"
                    ], id: \.self) { sample in
                        Button(sample) {
                            exampleInput = sample
                            runLearning(for: sample)
                        }
                        .buttonStyle(.bordered)
                        .controlSize(.mini)
                    }
                }
            }

            // Learned result display
            if let candidate = currentCandidate {
                VStack(alignment: .leading, spacing: 10) {
                    // Token breakdown visualization
                    FlowLayout(spacing: 6) {
                        ForEach(candidate.segments) { seg in
                            HStack(spacing: 3) {
                                Text(seg.rawText)
                                    .font(.system(size: 11.5, weight: .semibold, design: .monospaced))
                                if seg.isField {
                                    Text(seg.label)
                                        .font(.system(size: 10))
                                        .foregroundStyle(.secondary)
                                }
                            }
                            .padding(.horizontal, 7)
                            .padding(.vertical, 3)
                            .background(
                                seg.isField ? Color.accentColor.opacity(0.14) : Color.primary.opacity(0.06),
                                in: RoundedRectangle(cornerRadius: 6)
                            )
                        }
                    }

                    // Live preview of learned pattern
                    HStack {
                        VStack(alignment: .leading, spacing: 2) {
                            Text("学会后，现在按下 \(state.insertHotKey.displayString) 将键入：")
                                .font(.system(size: 11))
                                .foregroundStyle(.secondary)
                            Text(TimeFormatRenderer.render(pattern: effectivePatternToSave, date: state.now))
                                .font(.system(size: 17, weight: .bold, design: .monospaced))
                                .foregroundStyle(Color.accentColor)
                        }
                        Spacer()
                        Text("模板：\(effectivePatternToSave)")
                            .font(.system(size: 10.5, design: .monospaced))
                            .foregroundStyle(.secondary)
                    }
                    .padding(10)
                    .background(Color.accentColor.opacity(0.06), in: RoundedRectangle(cornerRadius: 8))

                    // Alternative candidates when ambiguous
                    if learnedCandidates.count > 1 {
                        VStack(alignment: .leading, spacing: 5) {
                            Text("如果不符合预期，可切换其他理解方式：")
                                .font(.system(size: 11))
                                .foregroundStyle(.secondary)
                            HStack(spacing: 6) {
                                ForEach(Array(learnedCandidates.enumerated()), id: \.offset) { idx, cand in
                                    Button {
                                        selectedCandidateIndex = idx
                                        manualPattern = cand.pattern
                                    } label: {
                                        VStack(alignment: .leading, spacing: 1) {
                                            Text(cand.summary)
                                                .font(.system(size: 10.5, weight: .medium))
                                            Text(cand.pattern)
                                                .font(.system(size: 9.5, design: .monospaced))
                                                .foregroundStyle(.secondary)
                                        }
                                        .padding(.horizontal, 8)
                                        .padding(.vertical, 4)
                                    }
                                    .buttonStyle(.bordered)
                                    .tint(idx == selectedCandidateIndex ? .accentColor : .secondary)
                                    .controlSize(.small)
                                }
                            }
                        }
                    }

                    // Name & Save row
                    HStack(spacing: 8) {
                        TextField("给这个格式起个名字（可选）", text: $customPresetName)
                            .textFieldStyle(.roundedBorder)
                            .font(.system(size: 12))

                        Button {
                            saveLearnedFormat()
                        } label: {
                            Label("学会并设为当前", systemImage: "checkmark.circle.fill")
                        }
                        .buttonStyle(.borderedProminent)
                        .controlSize(.regular)
                    }
                }
                .padding(12)
                .background(Color(nsColor: .textBackgroundColor).opacity(0.65), in: RoundedRectangle(cornerRadius: 10))
                .overlay(
                    RoundedRectangle(cornerRadius: 10)
                        .strokeBorder(Color.accentColor.opacity(0.25), lineWidth: 1)
                )
            } else if !exampleInput.trimmingCharacters(in: .whitespaces).isEmpty {
                Text("未能从这段文本中识别出年月日或时分数字，试试输入包含具体数字的时间例子（如 26-1223-1557）。")
                    .font(.system(size: 11.5))
                    .foregroundStyle(.orange)
            }

            if showManualPatternEditor {
                manualPatternBox
            }

            if let feedback = learnerFeedback {
                HStack(spacing: 6) {
                    Image(systemName: "checkmark.seal.fill")
                        .foregroundStyle(.green)
                    Text(feedback)
                        .font(.system(size: 12))
                        .foregroundStyle(.green)
                }
            }
        }
        .padding(14)
        .background(Color(nsColor: .controlBackgroundColor), in: RoundedRectangle(cornerRadius: 12))
        .overlay(
            RoundedRectangle(cornerRadius: 12)
                .strokeBorder(Color.primary.opacity(0.08), lineWidth: 1)
        )
    }

    private var manualPatternBox: some View {
        VStack(alignment: .leading, spacing: 8) {
            Divider()
            Text("手动编辑 DateFormat 模板（支持 yy / yyyy / MM / dd / HH / mm / ss / EEE / EEEE）")
                .font(.system(size: 11))
                .foregroundStyle(.secondary)
            HStack(spacing: 8) {
                TextField("例如：yy-MMdd-HHmm", text: $manualPattern)
                    .textFieldStyle(.roundedBorder)
                    .font(.system(size: 12.5, design: .monospaced))
                Button("应用并保存") {
                    guard !manualPattern.isEmpty else { return }
                    let name = customPresetName.isEmpty ? "自定义 \(TimeFormatRenderer.render(pattern: manualPattern))" : customPresetName
                    state.addLearnedPreset(name: name, pattern: manualPattern, example: exampleInput.isEmpty ? nil : exampleInput)
                    learnerFeedback = "已保存并切换到格式：\(manualPattern)"
                    customPresetName = ""
                }
                .buttonStyle(.bordered)
                .disabled(manualPattern.isEmpty)
            }
            if !manualPattern.isEmpty {
                Text("实时预览：\(TimeFormatRenderer.render(pattern: manualPattern, date: state.now))")
                    .font(.system(size: 12, weight: .medium, design: .monospaced))
                    .foregroundStyle(Color.accentColor)
            }
        }
    }

    // MARK: - Presets Card

    private var presetsCard: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Label("已保存的格式（点击立即切换）", systemImage: "list.bullet.rectangle")
                    .font(.system(size: 14, weight: .semibold))
                Spacer()
                Text("聚焦搜索「快时」可随时唤出本窗口")
                    .font(.system(size: 11))
                    .foregroundStyle(.secondary)
            }

            VStack(spacing: 6) {
                ForEach(state.presets) { preset in
                    let isSelected = (preset.id == state.selectedPresetId)
                    HStack(spacing: 10) {
                        Image(systemName: isSelected ? "checkmark.circle.fill" : "circle")
                            .foregroundStyle(isSelected ? Color.accentColor : .secondary.opacity(0.5))
                            .font(.system(size: 15))

                        VStack(alignment: .leading, spacing: 2) {
                            HStack(spacing: 6) {
                                Text(preset.render(date: state.now))
                                    .font(.system(size: 14, weight: .semibold, design: .monospaced))
                                    .foregroundStyle(.primary)
                                if !preset.isBuiltIn {
                                    Text("已学习")
                                        .font(.system(size: 9.5, weight: .medium))
                                        .padding(.horizontal, 5)
                                        .padding(.vertical, 1)
                                        .background(Color.purple.opacity(0.15), in: Capsule())
                                        .foregroundStyle(.purple)
                                }
                            }
                            HStack(spacing: 6) {
                                Text(preset.name)
                                    .font(.system(size: 11))
                                    .foregroundStyle(.secondary)
                                Text("·")
                                    .foregroundStyle(.secondary)
                                Text(preset.pattern)
                                    .font(.system(size: 10.5, design: .monospaced))
                                    .foregroundStyle(.secondary)
                            }
                        }

                        Spacer()

                        if state.presets.count > 1 {
                            Button {
                                state.deletePreset(preset)
                            } label: {
                                Image(systemName: "trash")
                                    .font(.system(size: 12))
                                    .foregroundStyle(.secondary)
                            }
                            .buttonStyle(.plain)
                            .help("删除此格式")
                        }
                    }
                    .padding(.horizontal, 10)
                    .padding(.vertical, 8)
                    .background(
                        isSelected ? Color.accentColor.opacity(0.12) : Color(nsColor: .textBackgroundColor).opacity(0.5),
                        in: RoundedRectangle(cornerRadius: 8)
                    )
                    .overlay(
                        RoundedRectangle(cornerRadius: 8)
                            .strokeBorder(isSelected ? Color.accentColor.opacity(0.5) : Color.primary.opacity(0.05), lineWidth: 1)
                    )
                    .contentShape(Rectangle())
                    .onTapGesture {
                        state.selectPreset(preset)
                    }
                }
            }
        }
        .padding(14)
        .background(Color(nsColor: .controlBackgroundColor), in: RoundedRectangle(cornerRadius: 12))
        .overlay(
            RoundedRectangle(cornerRadius: 12)
                .strokeBorder(Color.primary.opacity(0.08), lineWidth: 1)
        )
    }

    // MARK: - Quick Test Card

    private var quickTestCard: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Label("一键自动输入测试区", systemImage: "keyboard")
                    .font(.system(size: 13, weight: .semibold))
                Spacer()
                HStack(spacing: 5) {
                    Circle()
                        .fill(state.hasAccessibilityPermission ? Color.green : Color.orange)
                        .frame(width: 7, height: 7)
                    Text(state.hasAccessibilityPermission ? "已就绪 · 可自动输入" : "未授权 · 暂无法自动输入")
                        .font(.system(size: 11))
                        .foregroundStyle(state.hasAccessibilityPermission ? .green : .orange)
                }
                if !testFieldText.isEmpty {
                    Button("清空") { testFieldText = "" }
                        .buttonStyle(.link)
                        .font(.system(size: 11))
                }
            }
            TextField("点这里放好光标，按下并松开 \(state.insertHotKey.readableString) 即可直接输入时间…", text: $testFieldText)
                .textFieldStyle(.roundedBorder)
                .font(.system(size: 13, design: .monospaced))
        }
        .padding(14)
        .background(Color(nsColor: .controlBackgroundColor), in: RoundedRectangle(cornerRadius: 12))
        .overlay(
            RoundedRectangle(cornerRadius: 12)
                .strokeBorder(Color.primary.opacity(0.08), lineWidth: 1)
        )
    }

    // MARK: - Settings Tab

    private var hotKeySettingsCard: some View {
        VStack(alignment: .leading, spacing: 14) {
            Label("全局快捷键设置", systemImage: "command")
                .font(.system(size: 14, weight: .semibold))

            HStack {
                VStack(alignment: .leading, spacing: 2) {
                    Text("一键键入当前时间")
                        .font(.system(size: 13, weight: .medium))
                    Text("在任意软件的光标处按下，立即输出当前格式时间")
                        .font(.system(size: 11))
                        .foregroundStyle(.secondary)
                }
                Spacer()
                HotKeyRecorderButton(combo: $state.insertHotKey)
                Button("恢复 ⌃S") {
                    state.insertHotKey = .defaultInsert
                }
                .buttonStyle(.bordered)
                .controlSize(.small)
                .disabled(state.insertHotKey == .defaultInsert)
            }

            Divider()

            HStack {
                Toggle(isOn: $state.enableCycleHotKey) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("启用全局快速切换格式快捷键")
                            .font(.system(size: 13, weight: .medium))
                        Text("不切回窗口即可循环切换下一个格式，并通过浮层提示当前样式")
                            .font(.system(size: 11))
                            .foregroundStyle(.secondary)
                    }
                }
                Spacer()
                if state.enableCycleHotKey {
                    HotKeyRecorderButton(combo: $state.cycleHotKey)
                }
            }
        }
        .padding(14)
        .background(Color(nsColor: .controlBackgroundColor), in: RoundedRectangle(cornerRadius: 12))
        .overlay(
            RoundedRectangle(cornerRadius: 12)
                .strokeBorder(Color.primary.opacity(0.08), lineWidth: 1)
        )
    }

    private var behaviorSettingsCard: some View {
        VStack(alignment: .leading, spacing: 12) {
            Label("键入方式与系统集成", systemImage: "gearshape.2")
                .font(.system(size: 14, weight: .semibold))

            VStack(alignment: .leading, spacing: 6) {
                Text("跨应用键入方式")
                    .font(.system(size: 12.5, weight: .medium))
                Picker("", selection: $state.injectionMode) {
                    ForEach(InjectionMode.allCases) { mode in
                        Text(mode.title).tag(mode)
                    }
                }
                .pickerStyle(.radioGroup)
                .labelsHidden()
            }

            Divider()

            Toggle(isOn: $state.showHUD) {
                VStack(alignment: .leading, spacing: 2) {
                    Text("切换格式或未授权时在屏幕底部弹出轻量提示")
                        .font(.system(size: 12.5, weight: .medium))
                    Text("输入成功时保持静默不弹气泡，仅在切换格式或需要授权时提示")
                        .font(.system(size: 11))
                        .foregroundStyle(.secondary)
                }
            }

            Toggle(isOn: Binding(
                get: { state.launchAtLogin },
                set: { state.setLaunchAtLogin($0) }
            )) {
                VStack(alignment: .leading, spacing: 2) {
                    Text("开机自动启动")
                        .font(.system(size: 12.5, weight: .medium))
                    Text("登录 macOS 后自动在后台静默就绪，随时响应 \(state.insertHotKey.readableString)")
                        .font(.system(size: 11))
                        .foregroundStyle(.secondary)
                }
            }

            Divider()

            HStack {
                HStack(spacing: 6) {
                    Circle()
                        .fill(state.hasAccessibilityPermission ? Color.green : Color.orange)
                        .frame(width: 8, height: 8)
                    Text(state.hasAccessibilityPermission ? "辅助功能权限：已授权" : "辅助功能权限：未授权")
                        .font(.system(size: 12))
                }
                Spacer()
                Button("打开系统权限设置") {
                    TextInjector.openAccessibilitySettings()
                }
                .buttonStyle(.bordered)
                .controlSize(.small)

                Button("恢复默认格式库") {
                    state.resetDefaultPresets()
                }
                .buttonStyle(.bordered)
                .controlSize(.small)

                Button("退出快时", role: .destructive) {
                    NSApp.terminate(nil)
                }
                .buttonStyle(.bordered)
                .controlSize(.small)
            }
        }
        .padding(14)
        .background(Color(nsColor: .controlBackgroundColor), in: RoundedRectangle(cornerRadius: 12))
        .overlay(
            RoundedRectangle(cornerRadius: 12)
                .strokeBorder(Color.primary.opacity(0.08), lineWidth: 1)
        )
    }

    private var recentHistoryCard: some View {
        VStack(alignment: .leading, spacing: 8) {
            Label("最近键入记录", systemImage: "clock.arrow.circlepath")
                .font(.system(size: 14, weight: .semibold))

            if state.recentRecords.isEmpty {
                Text("还没有通过快捷键键入过时间。试试按 \(state.insertHotKey.readableString)！")
                    .font(.system(size: 12))
                    .foregroundStyle(.secondary)
                    .padding(.vertical, 6)
            } else {
                ForEach(state.recentRecords) { rec in
                    HStack {
                        Image(systemName: rec.succeeded ? "checkmark.circle.fill" : "exclamationmark.circle.fill")
                            .foregroundStyle(rec.succeeded ? .green : .orange)
                            .font(.system(size: 12))
                        Text(rec.text)
                            .font(.system(size: 12.5, weight: .medium, design: .monospaced))
                        Text("(\(rec.presetName))")
                            .font(.system(size: 11))
                            .foregroundStyle(.secondary)
                        Spacer()
                        Text(TimeFormatRenderer.render(pattern: "HH:mm:ss", date: rec.timestamp))
                            .font(.system(size: 11, design: .monospaced))
                            .foregroundStyle(.secondary)
                    }
                    .padding(.vertical, 2)
                }
            }
        }
        .padding(14)
        .background(Color(nsColor: .controlBackgroundColor), in: RoundedRectangle(cornerRadius: 12))
        .overlay(
            RoundedRectangle(cornerRadius: 12)
                .strokeBorder(Color.primary.opacity(0.08), lineWidth: 1)
        )
    }

    // MARK: - Learner Actions

    private var currentCandidate: LearnedFormatCandidate? {
        guard !learnedCandidates.isEmpty else { return nil }
        let idx = min(selectedCandidateIndex, learnedCandidates.count - 1)
        return learnedCandidates[idx]
    }

    private var activeLearnedPattern: String? {
        currentCandidate?.pattern
    }

    private var effectivePatternToSave: String {
        if showManualPatternEditor && !manualPattern.isEmpty {
            return manualPattern
        }
        return currentCandidate?.pattern ?? manualPattern
    }

    private func runLearning(for input: String) {
        learnerFeedback = nil
        let trimmed = input
        guard !trimmed.trimmingCharacters(in: .whitespaces).isEmpty else {
            learnedCandidates = []
            return
        }
        let candidates = FormatLearner.learn(from: trimmed, referenceDate: state.now)
        learnedCandidates = candidates
        selectedCandidateIndex = 0
        if let first = candidates.first {
            manualPattern = first.pattern
        }
    }

    private func saveLearnedFormat() {
        let pattern = effectivePatternToSave
        guard !pattern.isEmpty else { return }
        let suggestedName = customPresetName.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            ? "学习：\(currentCandidate?.summary ?? pattern)"
            : customPresetName
        state.addLearnedPreset(name: suggestedName, pattern: pattern, example: exampleInput)
        learnerFeedback = "已学会并设为当前格式！现在按 \(state.insertHotKey.readableString) 就会输出「\(TimeFormatRenderer.render(pattern: pattern))」"
        exampleInput = ""
        learnedCandidates = []
        customPresetName = ""
    }
}

// MARK: - HotKey Recorder Button

struct HotKeyRecorderButton: View {
    @Binding var combo: KeyCombo
    @State private var isRecording = false
    @State private var monitor: Any?

    var body: some View {
        Button {
            if isRecording {
                stopRecording()
            } else {
                startRecording()
            }
        } label: {
            Text(isRecording ? "请按下组合键（Esc取消）" : combo.readableString)
                .font(.system(size: 12, weight: .semibold, design: .monospaced))
                .frame(minWidth: 118)
        }
        .buttonStyle(.bordered)
        .tint(isRecording ? .orange : .accentColor)
        .controlSize(.small)
        .onDisappear {
            stopRecording()
        }
    }

    private func startRecording() {
        isRecording = true
        // Temporarily suspend global hotkeys while recording so Control+S doesn't trigger insertion
        HotKeyManager.shared.unregisterAll()
        monitor = NSEvent.addLocalMonitorForEvents(matching: .keyDown) { event in
            if event.keyCode == UInt16(kVK_Escape) {
                stopRecording()
                return nil
            }
            let flags = event.modifierFlags.intersection([.command, .option, .control, .shift])
            guard !flags.isEmpty else {
                NSSound.beep()
                return nil
            }
            let carbonMods = KeyCodeMap.carbonModifiers(from: flags)
            combo = KeyCombo(keyCode: UInt32(event.keyCode), modifiers: carbonMods)
            stopRecording()
            return nil
        }
    }

    private func stopRecording() {
        if let monitor {
            NSEvent.removeMonitor(monitor)
            self.monitor = nil
        }
        isRecording = false
        AppState.shared.onHotKeyConfigChanged?()
    }
}

// MARK: - Simple Flow Layout for Token Badges

struct FlowLayout: Layout {
    var spacing: CGFloat = 6

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let maxWidth = proposal.width ?? 480
        var x: CGFloat = 0
        var y: CGFloat = 0
        var lineHeight: CGFloat = 0

        for subview in subviews {
            let size = subview.sizeThatFits(.unspecified)
            if x + size.width > maxWidth && x > 0 {
                x = 0
                y += lineHeight + spacing
                lineHeight = 0
            }
            x += size.width + spacing
            lineHeight = max(lineHeight, size.height)
        }
        return CGSize(width: maxWidth, height: y + lineHeight)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var x = bounds.minX
        var y = bounds.minY
        var lineHeight: CGFloat = 0

        for subview in subviews {
            let size = subview.sizeThatFits(.unspecified)
            if x + size.width > bounds.maxX && x > bounds.minX {
                x = bounds.minX
                y += lineHeight + spacing
                lineHeight = 0
            }
            subview.place(at: CGPoint(x: x, y: y), proposal: ProposedViewSize(size))
            x += size.width + spacing
            lineHeight = max(lineHeight, size.height)
        }
    }
}
