import AppKit
import SwiftUI
import UniformTypeIdentifiers

struct SettingsView: View {
    @ObservedObject var settings = AppSettings.shared
    @ObservedObject var hotKeyManager = GlobalHotKeyManager.shared
    @ObservedObject var store: ClipboardStore

    @State private var isAccessibilityTrusted = AccessibilityHelper.isTrusted
    @State private var showClearConfirm = false
    @State private var pruneFeedback: String?

    private let trustTimer = Timer.publish(every: 1.2, on: .main, in: .common).autoconnect()

    var body: some View {
        TabView {
            generalTab
                .tabItem {
                    Label("通用", systemImage: "gearshape")
                }

            storageTab
                .tabItem {
                    Label("存储与缓存", systemImage: "internaldrive")
                }

            privacyTab
                .tabItem {
                    Label("隐私排除", systemImage: "hand.raised")
                }
        }
        .padding(20)
        .frame(width: 540, height: 420)
        .onReceive(trustTimer) { _ in
            isAccessibilityTrusted = AccessibilityHelper.isTrusted
        }
        .onAppear {
            isAccessibilityTrusted = AccessibilityHelper.isTrusted
            settings.refreshLaunchAtLoginStatus()
            store.refreshStats()
        }
    }

    private var generalTab: some View {
        Form {
            Section {
                Toggle("开机自动启动「剪贴板记忆」", isOn: $settings.launchAtLogin)
                if !settings.launchAtLoginStatusMessage.isEmpty {
                    HStack {
                        Text(settings.launchAtLoginStatusMessage)
                            .font(.caption)
                            .foregroundColor(.secondary)
                        Spacer()
                        Button("查看系统登录项") {
                            AccessibilityHelper.openLoginItemsSettings()
                        }
                        .controlSize(.small)
                    }
                }
            } header: {
                Text("启动行为")
            }

            Section {
                HStack {
                    Text("唤起快捷键")
                    Spacer()
                    HotKeyRecorderView(combo: $settings.hotKey)
                }

                HStack(alignment: .top, spacing: 6) {
                    Image(systemName: hotKeyManager.isRegistered ? "checkmark.circle.fill" : "exclamationmark.triangle.fill")
                        .foregroundColor(hotKeyManager.isRegistered ? .green : .orange)
                        .font(.system(size: 12))
                        .padding(.top, 2)
                    VStack(alignment: .leading, spacing: 3) {
                        Text(hotKeyManager.registrationMessage)
                            .font(.caption)
                            .foregroundColor(.secondary)
                        if settings.hotKey == .defaultCombo {
                            Text("提示：⌘ ~ 在 macOS 中默认也是同应用切换窗口快捷键。若被系统抢占，可在「系统设置 → 键盘 → 键盘快捷键 → 键盘」关闭“将焦点移到下一个窗口”。")
                                .font(.caption2)
                                .foregroundColor(.secondary)
                        }
                    }
                    Spacer()
                    if settings.hotKey == .defaultCombo {
                        Button("键盘设置") {
                            AccessibilityHelper.openKeyboardShortcutsSettings()
                        }
                        .controlSize(.small)
                    }
                }
            } header: {
                Text("全局快捷键")
            }

            Section {
                Toggle("双击或按回车时直接粘贴到当前应用窗口", isOn: $settings.directPasteOnConfirm)

                HStack {
                    Image(systemName: isAccessibilityTrusted ? "checkmark.shield.fill" : "exclamationmark.shield.fill")
                        .foregroundColor(isAccessibilityTrusted ? .green : .orange)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(isAccessibilityTrusted ? "辅助功能权限已授权，支持一键直接粘贴" : "尚未授予辅助功能权限（一键自动粘贴必需）")
                            .font(.system(size: 12, weight: .medium))
                        if !isAccessibilityTrusted {
                            Text("授权后，双击或按回车即可直接粘贴进微信、文档等输入框")
                                .font(.caption2)
                                .foregroundColor(.secondary)
                        }
                    }
                    Spacer()
                    if !isAccessibilityTrusted {
                        Button("立即授权") {
                            AccessibilityHelper.requestPrompt()
                            AccessibilityHelper.openAccessibilitySettings()
                        }
                        .controlSize(.small)
                    }
                }
            } header: {
                Text("粘贴与权限")
            }
        }
        .formStyle(.grouped)
    }

    private var storageTab: some View {
        Form {
            Section {
                Picker("历史记录保留时长", selection: $settings.retentionPeriod) {
                    ForEach(RetentionPeriod.allCases) { period in
                        Text(period.displayName).tag(period)
                    }
                }

                Picker("图片本地缓存上限", selection: $settings.maxMediaCacheMB) {
                    ForEach(CacheLimitMB.allCases) { limit in
                        Text(limit.displayName).tag(limit)
                    }
                }

                Text("参考 Raycast 机制：所有记录仅保存在本机，不上传云端；已置顶条目永不自动清理；文件仅保存路径引用，不重复拷贝大文件。")
                    .font(.caption)
                    .foregroundColor(.secondary)
            } header: {
                Text("保留策略")
            }

            Section {
                LabeledContent("总记录条数") {
                    Text("\(store.cacheStats.totalCount) 条（文本 \(store.cacheStats.textCount) · 图片 \(store.cacheStats.imageCount) · 文件 \(store.cacheStats.fileCount) · 置顶 \(store.cacheStats.pinnedCount)）")
                        .foregroundColor(.secondary)
                }
                LabeledContent("当前占用空间") {
                    Text("\(store.cacheStats.formattedTotalSize)（数据库 \(store.cacheStats.formattedDatabaseSize) + 图片缓存 \(store.cacheStats.formattedMediaSize)）")
                        .foregroundColor(.secondary)
                }

                HStack(spacing: 10) {
                    Button("打开数据目录") {
                        NSWorkspace.shared.activateFileViewerSelecting([ClipboardDatabase.shared.databaseURL])
                    }
                    Button("立即清理过期缓存") {
                        let count = store.pruneNow()
                        pruneFeedback = count > 0 ? "已清理 \(count) 条过期或超限记录" : "当前无需清理，缓存状态良好"
                    }
                    Spacer()
                    Button("清空未置顶记录", role: .destructive) {
                        showClearConfirm = true
                    }
                }

                if let feedback = pruneFeedback {
                    Text(feedback)
                        .font(.caption)
                        .foregroundColor(.accentColor)
                }
            } header: {
                Text("本地缓存统计")
            }
        }
        .formStyle(.grouped)
        .alert("确认清空未置顶记录？", isPresented: $showClearConfirm) {
            Button("取消", role: .cancel) {}
            Button("确认清空", role: .destructive) {
                store.clearUnpinned()
                pruneFeedback = "已清空所有未置顶记录"
            }
        } message: {
            Text("已置顶的常用内容会被保留，其余历史记录与对应图片缓存将被永久删除。")
        }
    }

    private var privacyTab: some View {
        VStack(alignment: .leading, spacing: 12) {
            Toggle("自动忽略密码管理器等敏感/临时剪贴板内容", isOn: $settings.ignoreConcealedContent)
                .font(.system(size: 13, weight: .medium))

            Text("以下应用的复制操作将被自动忽略，不会写入剪贴板历史：")
                .font(.caption)
                .foregroundColor(.secondary)

            List {
                ForEach(settings.ignoredBundleIDs, id: \.self) { bundleID in
                    HStack(spacing: 8) {
                        if let icon = AppIconCache.shared.appIcon(forBundleID: bundleID) {
                            Image(nsImage: icon)
                                .resizable()
                                .frame(width: 18, height: 18)
                        } else {
                            Image(systemName: "app.dashed")
                                .frame(width: 18, height: 18)
                                .foregroundColor(.secondary)
                        }
                        VStack(alignment: .leading, spacing: 1) {
                            Text(displayName(for: bundleID))
                                .font(.system(size: 12, weight: .medium))
                            Text(bundleID)
                                .font(.caption2)
                                .foregroundColor(.secondary)
                        }
                        Spacer()
                        Button {
                            settings.ignoredBundleIDs.removeAll { $0 == bundleID }
                        } label: {
                            Image(systemName: "minus.circle.fill")
                                .foregroundColor(.secondary)
                        }
                        .buttonStyle(.plain)
                    }
                    .padding(.vertical, 2)
                }
            }
            .clipShape(RoundedRectangle(cornerRadius: 8))
            .overlay(RoundedRectangle(cornerRadius: 8).stroke(Color.secondary.opacity(0.2)))

            HStack {
                Button("添加忽略应用...") {
                    pickAppToIgnore()
                }
                Spacer()
                Button("恢复默认列表") {
                    settings.ignoredBundleIDs = AppSettings.defaultIgnoredBundleIDs
                }
            }
        }
    }

    private func displayName(for bundleID: String) -> String {
        if let url = NSWorkspace.shared.urlForApplication(withBundleIdentifier: bundleID),
           let bundle = Bundle(url: url),
           let name = (bundle.localizedInfoDictionary?["CFBundleDisplayName"] as? String)
            ?? (bundle.infoDictionary?["CFBundleDisplayName"] as? String)
            ?? (bundle.infoDictionary?["CFBundleName"] as? String) {
            return name
        }
        return bundleID.components(separatedBy: ".").last ?? bundleID
    }

    private func pickAppToIgnore() {
        let panel = NSOpenPanel()
        panel.title = "选择要忽略的应用程序"
        panel.allowedContentTypes = [.application]
        panel.directoryURL = URL(fileURLWithPath: "/Applications")
        panel.allowsMultipleSelection = false
        if panel.runModal() == .OK, let url = panel.url,
           let bundle = Bundle(url: url),
           let bid = bundle.bundleIdentifier,
           !settings.ignoredBundleIDs.contains(bid) {
            settings.ignoredBundleIDs.append(bid)
        }
    }
}
