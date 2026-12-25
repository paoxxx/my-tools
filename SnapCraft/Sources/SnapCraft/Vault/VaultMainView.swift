import AppKit
import SwiftUI

/// 点击程序坞图标打开的主界面：7天截图保存仓库（从旧到新排列，支持缩略图/列表、空白框选、滑动多选、Ctrl+C复制、缓存清理）
public struct VaultMainView: View {
    @ObservedObject var vault: VaultStore
    @ObservedObject var settings: AppSettings

    @State private var viewMode: VaultViewMode = .grid
    @State private var thumbnailScale: Double = 1.0
    @State private var selectedIDs: Set<UUID> = []
    @State private var scrollToBottomTrigger: Int = 0
    @State private var previewItem: VaultItem? = nil
    @State private var showClearAllAlert: Bool = false

    public var onStartCapture: () -> Void
    public var onOpenSettings: () -> Void
    public var onTranslateVaultItem: (VaultItem) -> Void
    public var onOCRVaultItem: (VaultItem) -> Void

    public var body: some View {
        VStack(spacing: 0) {
            topToolbar
            Divider()

            ZStack(alignment: .bottom) {
                VaultCanvasRepresentable(
                    items: vault.items,
                    viewMode: viewMode,
                    thumbnailScale: CGFloat(thumbnailScale),
                    retentionDays: settings.retentionDays,
                    selectedIDs: $selectedIDs,
                    scrollToBottomTrigger: scrollToBottomTrigger,
                    onCopySelected: copySelected,
                    onDeleteSelected: deleteSelected,
                    onPreviewItem: { item in previewItem = item },
                    onTranslateItem: onTranslateVaultItem,
                    onOCRItem: onOCRVaultItem
                )

                if let banner = vault.lastStatusBanner {
                    Text(banner)
                        .font(.system(size: 12.5, weight: .medium))
                        .foregroundColor(.white)
                        .padding(.horizontal, 14)
                        .padding(.vertical, 7)
                        .background(Color.black.opacity(0.78), in: Capsule())
                        .padding(.bottom, 16)
                        .transition(.move(edge: .bottom).combined(with: .opacity))
                }
            }

            Divider()
            bottomStatusBar
        }
        .frame(minWidth: 760, minHeight: 520)
        .onAppear {
            scrollToBottomTrigger += 1
        }
        .onChange(of: vault.items.count) { oldVal, newVal in
            // 像 iPhone 相册一样：新增截图在最下方，自动滚到底部查看最新一张
            if newVal > oldVal {
                scrollToBottomTrigger += 1
            }
            // 移除已不存在的选中 ID
            let validIDs = Set(vault.items.map(\.id))
            selectedIDs = selectedIDs.intersection(validIDs)
        }
        .alert("确认清空全部截图缓存？", isPresented: $showClearAllAlert) {
            Button("取消", role: .cancel) {}
            Button("清空全部", role: .destructive) {
                selectedIDs.removeAll()
                vault.clearAllCache()
            }
        } message: {
            Text("将永久删除仓库内的全部 \(vault.items.count) 张截图（共 \(vault.formattedTotalStorage)），此操作无法恢复。")
        }
        .sheet(item: $previewItem) { item in
            VaultPreviewSheet(
                item: item,
                vault: vault,
                onCopy: { vault.copyItemsToPasteboard(ids: [item.id]) },
                onTranslate: {
                    previewItem = nil
                    onTranslateVaultItem(item)
                },
                onOCR: {
                    previewItem = nil
                    onOCRVaultItem(item)
                },
                onDelete: {
                    previewItem = nil
                    vault.deleteItems(ids: [item.id])
                }
            )
        }
    }

    private var topToolbar: some View {
        HStack(spacing: 10) {
            Button(action: onStartCapture) {
                Label("新建截图 (\(settings.captureHotKey.displayString))", systemImage: "camera.viewfinder")
                    .font(.system(size: 12.5, weight: .semibold))
            }
            .buttonStyle(.borderedProminent)
            .controlSize(.regular)

            Divider().frame(height: 18)

            // 缩略图 / 列表切换
            Picker("视图", selection: $viewMode) {
                ForEach(VaultViewMode.allCases) { mode in
                    Label(mode.title, systemImage: mode.icon).tag(mode)
                }
            }
            .pickerStyle(.segmented)
            .labelsHidden()
            .frame(width: 146)

            if viewMode == .grid {
                HStack(spacing: 4) {
                    Image(systemName: "photo")
                        .font(.system(size: 10))
                        .foregroundColor(.secondary)
                    Slider(value: $thumbnailScale, in: 0.75...1.6)
                        .frame(width: 82)
                    Image(systemName: "photo")
                        .font(.system(size: 13))
                        .foregroundColor(.secondary)
                }
                .help("缩放缩略图大小")
            }

            Spacer()

            if !selectedIDs.isEmpty {
                Button(action: copySelected) {
                    Label("复制 (\(selectedIDs.count))", systemImage: "doc.on.doc")
                }
                .help("支持 Ctrl+C 或 Cmd+C 快捷复制")

                Button(role: .destructive, action: deleteSelected) {
                    Label("删除", systemImage: "trash")
                }
            }

            Button {
                if selectedIDs.count == vault.items.count && !vault.items.isEmpty {
                    selectedIDs.removeAll()
                } else {
                    selectedIDs = Set(vault.items.map(\.id))
                }
            } label: {
                Text(selectedIDs.count == vault.items.count && !vault.items.isEmpty ? "取消全选" : "全选")
            }
            .disabled(vault.items.isEmpty)

            Menu {
                Button("清理已超过 \(settings.retentionDays) 天的过期截图") {
                    let count = vault.purgeExpiredItems(retentionDays: settings.retentionDays)
                    vault.showBanner(count > 0 ? "已清理 \(count) 张过期截图" : "当前没有已过期截图")
                }
                Divider()
                Button("清空全部缓存 (\(vault.formattedTotalStorage))", role: .destructive) {
                    showClearAllAlert = true
                }
                .disabled(vault.items.isEmpty)
            } label: {
                Label("清理缓存", systemImage: "trash.circle")
            }
            .menuStyle(.borderedButton)
            .fixedSize()

            Button(action: onOpenSettings) {
                Label("设置", systemImage: "gearshape")
            }
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 10)
        .background(Color(nsColor: .windowBackgroundColor))
    }

    private var bottomStatusBar: some View {
        HStack(spacing: 12) {
            Text("共 \(vault.items.count) 张截图 · 占用 \(vault.formattedTotalStorage)")
            Text("|").foregroundColor(.secondary.opacity(0.5))
            Text("按时间从旧到新排列（iPhone 顺序）· 自动保留 \(settings.retentionDays) 天")
                .foregroundColor(.secondary)
            Spacer()
            Text("空白拖拽可框选 · 划过图片可滑动多选 · Ctrl+C / ⌘C 复制")
                .foregroundColor(.secondary)
        }
        .font(.system(size: 11.5))
        .padding(.horizontal, 14)
        .padding(.vertical, 7)
        .background(Color(nsColor: .controlBackgroundColor))
    }

    private func copySelected() {
        guard !selectedIDs.isEmpty else { return }
        vault.copyItemsToPasteboard(ids: selectedIDs)
    }

    private func deleteSelected() {
        guard !selectedIDs.isEmpty else { return }
        vault.deleteItems(ids: selectedIDs)
        selectedIDs.removeAll()
    }
}

private struct VaultPreviewSheet: View {
    let item: VaultItem
    @ObservedObject var vault: VaultStore
    @Environment(\.dismiss) private var dismiss

    var onCopy: () -> Void
    var onTranslate: () -> Void
    var onOCR: () -> Void
    var onDelete: () -> Void

    var body: some View {
        VStack(spacing: 0) {
            HStack {
                Text("\(item.pixelWidth) × \(item.pixelHeight) · \(item.sourceType.label)")
                    .font(.headline)
                Spacer()
                Button("原位翻译", action: onTranslate)
                Button("提取文字", action: onOCR)
                Button("复制", action: onCopy)
                    .buttonStyle(.borderedProminent)
                Button("删除", role: .destructive, action: onDelete)
                Button("关闭") { dismiss() }
            }
            .padding(14)

            Divider()

            if let image = vault.fullImage(for: item) {
                ScrollView([.horizontal, .vertical]) {
                    Image(nsImage: image)
                        .resizable()
                        .aspectRatio(contentMode: .fit)
                        .frame(maxWidth: 820, maxHeight: 540)
                        .padding(16)
                }
            } else {
                Text("无法加载图片文件")
                    .foregroundColor(.secondary)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .frame(width: 860, height: 620)
    }
}
