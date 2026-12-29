import AppKit
import SwiftUI

struct PreviewPaneView: View {
    let item: ClipItem

    var body: some View {
        VStack(spacing: 0) {
            // Top: Content Preview Area
            previewContent
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .padding(14)

            Divider()
                .opacity(0.6)

            // Bottom: Metadata / Information Area (Raycast-inspired)
            metadataSection
                .padding(.horizontal, 16)
                .padding(.vertical, 12)
        }
    }

    @ViewBuilder
    private var previewContent: some View {
        switch item.type {
        case .image:
            imagePreview
        case .color:
            colorPreview
        case .file:
            filePreview
        case .link:
            linkPreview
        case .text:
            textPreview
        }
    }

    private var imagePreview: some View {
        ZStack {
            RoundedRectangle(cornerRadius: 10, style: .continuous)
                .fill(Color.primary.opacity(0.04))

            if let image = AppIconCache.shared.fullImage(forFileName: item.imageFileName) {
                Image(nsImage: image)
                    .resizable()
                    .aspectRatio(contentMode: .fit)
                    .clipShape(RoundedRectangle(cornerRadius: 6, style: .continuous))
                    .shadow(color: Color.black.opacity(0.12), radius: 6, x: 0, y: 2)
                    .padding(10)
            } else {
                VStack(spacing: 6) {
                    Image(systemName: "photo.badge.exclamationmark")
                        .font(.system(size: 28))
                        .foregroundColor(.secondary)
                    Text("图片缓存文件不存在")
                        .font(.caption)
                        .foregroundColor(.secondary)
                }
            }
        }
    }

    private var colorPreview: some View {
        let nsColor = item.parsedNSColor ?? .gray
        return VStack(spacing: 14) {
            RoundedRectangle(cornerRadius: 16, style: .continuous)
                .fill(Color(nsColor: nsColor))
                .frame(width: 140, height: 140)
                .overlay(
                    RoundedRectangle(cornerRadius: 16, style: .continuous)
                        .stroke(Color.primary.opacity(0.15), lineWidth: 1)
                )
                .shadow(color: Color(nsColor: nsColor).opacity(0.35), radius: 12, x: 0, y: 4)

            Text(item.textContent ?? "")
                .font(.system(size: 16, weight: .semibold, design: .monospaced))
                .textSelection(.enabled)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    private var linkPreview: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 8) {
                Image(systemName: "globe")
                    .font(.system(size: 16, weight: .medium))
                    .foregroundColor(.accentColor)
                Text(item.parsedURL?.host ?? "网页链接")
                    .font(.system(size: 13, weight: .semibold))
                    .foregroundColor(.primary)
                Spacer()
                if let url = item.parsedURL {
                    Button {
                        NSWorkspace.shared.open(url)
                    } label: {
                        Label("在浏览器打开", systemImage: "arrow.up.right.square")
                            .font(.system(size: 11, weight: .medium))
                    }
                    .buttonStyle(.bordered)
                    .controlSize(.small)
                }
            }

            ScrollView {
                Text(item.textContent ?? "")
                    .font(.system(size: 13, design: .monospaced))
                    .foregroundColor(.accentColor)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .textSelection(.enabled)
            }
            .padding(10)
            .background(
                RoundedRectangle(cornerRadius: 8, style: .continuous)
                    .fill(Color.primary.opacity(0.04))
            )
        }
    }

    private var textPreview: some View {
        ScrollView {
            Text(item.textContent ?? "")
                .font(.system(size: 13))
                .lineSpacing(4)
                .foregroundColor(.primary)
                .frame(maxWidth: .infinity, alignment: .leading)
                .textSelection(.enabled)
                .padding(12)
        }
        .background(
            RoundedRectangle(cornerRadius: 10, style: .continuous)
                .fill(Color.primary.opacity(0.04))
        )
    }

    private var filePreview: some View {
        let firstPath = item.filePaths.first ?? ""
        let exists = FileManager.default.fileExists(atPath: firstPath)
        let imageExts: Set<String> = ["png", "jpg", "jpeg", "gif", "webp", "heic", "bmp", "tiff"]
        let isSingleImageFile = item.filePaths.count == 1
            && exists
            && imageExts.contains((firstPath as NSString).pathExtension.lowercased())

        return VStack(spacing: 10) {
            if isSingleImageFile, let img = NSImage(contentsOfFile: firstPath) {
                Image(nsImage: img)
                    .resizable()
                    .aspectRatio(contentMode: .fit)
                    .frame(maxHeight: 165)
                    .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
                    .shadow(color: Color.black.opacity(0.1), radius: 5, x: 0, y: 2)
            } else {
                Image(nsImage: AppIconCache.shared.fileIcon(forPath: firstPath))
                    .resizable()
                    .aspectRatio(contentMode: .fit)
                    .frame(width: 72, height: 72)
            }

            if item.filePaths.count == 1 {
                VStack(spacing: 4) {
                    Text(URL(fileURLWithPath: firstPath).lastPathComponent)
                        .font(.system(size: 13, weight: .semibold))
                        .lineLimit(2)
                        .multilineTextAlignment(.center)
                    Text(firstPath)
                        .font(.system(size: 11, design: .monospaced))
                        .foregroundColor(.secondary)
                        .lineLimit(2)
                        .truncationMode(.middle)
                        .multilineTextAlignment(.center)
                    if !exists {
                        Label("原文件已被移动或删除", systemImage: "exclamationmark.triangle.fill")
                            .font(.caption2)
                            .foregroundColor(.orange)
                    }
                }
            } else {
                ScrollView {
                    VStack(alignment: .leading, spacing: 6) {
                        ForEach(item.filePaths, id: \.self) { path in
                            HStack(spacing: 8) {
                                Image(nsImage: AppIconCache.shared.fileIcon(forPath: path))
                                    .resizable()
                                    .frame(width: 18, height: 18)
                                VStack(alignment: .leading, spacing: 1) {
                                    Text(URL(fileURLWithPath: path).lastPathComponent)
                                        .font(.system(size: 12, weight: .medium))
                                        .lineLimit(1)
                                    Text(path)
                                        .font(.system(size: 10, design: .monospaced))
                                        .foregroundColor(.secondary)
                                        .lineLimit(1)
                                        .truncationMode(.middle)
                                }
                                Spacer()
                            }
                            .padding(.horizontal, 8)
                            .padding(.vertical, 4)
                            .background(Color.primary.opacity(0.04))
                            .clipShape(RoundedRectangle(cornerRadius: 6))
                        }
                    }
                }
                .frame(maxHeight: 140)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .padding(10)
        .background(
            RoundedRectangle(cornerRadius: 10, style: .continuous)
                .fill(Color.primary.opacity(0.04))
        )
    }

    private var metadataSection: some View {
        VStack(alignment: .leading, spacing: 7) {
            HStack {
                Text("详细信息")
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundColor(.secondary)
                Spacer()
                if item.isPinned {
                    Label("已置顶", systemImage: "pin.fill")
                        .font(.system(size: 10, weight: .semibold))
                        .foregroundColor(.orange)
                        .padding(.horizontal, 6)
                        .padding(.vertical, 2)
                        .background(Color.orange.opacity(0.14))
                        .clipShape(Capsule())
                }
            }

            Divider().opacity(0.35)

            // Source app
            infoRow(label: "来源应用") {
                HStack(spacing: 6) {
                    if let icon = AppIconCache.shared.appIcon(forBundleID: item.sourceAppBundleID) {
                        Image(nsImage: icon)
                            .resizable()
                            .frame(width: 15, height: 15)
                    } else {
                        Image(systemName: "app.fill")
                            .font(.system(size: 11))
                            .foregroundColor(.secondary)
                    }
                    Text(item.sourceAppName ?? "未知应用")
                        .font(.system(size: 12, weight: .medium))
                        .foregroundColor(.primary)
                        .lineLimit(1)
                }
            }

            Divider().opacity(0.25)

            // Content type
            infoRow(label: "内容类型") {
                Text(item.type.displayName)
                    .font(.system(size: 12, weight: .medium))
                    .foregroundColor(.primary)
            }

            Divider().opacity(0.25)

            // Type-specific metric
            if item.type == .image, let dims = item.formattedDimensions {
                infoRow(label: "图片尺寸") {
                    Text(dims)
                        .font(.system(size: 12, weight: .medium, design: .monospaced))
                        .foregroundColor(.primary)
                }
                Divider().opacity(0.25)
            } else if item.type == .text || item.type == .link || item.type == .color {
                infoRow(label: "字数统计") {
                    Text("\(item.charCount) 字符 · \(item.lineCount) 行")
                        .font(.system(size: 12, weight: .medium))
                        .foregroundColor(.primary)
                }
                Divider().opacity(0.25)
            } else if item.type == .file {
                infoRow(label: "文件数量") {
                    Text("\(item.filePaths.count) 个项目")
                        .font(.system(size: 12, weight: .medium))
                        .foregroundColor(.primary)
                }
                Divider().opacity(0.25)
            }

            // Size
            infoRow(label: item.type == .image ? "图片大小" : "占用大小") {
                Text(item.formattedByteSize)
                    .font(.system(size: 12, weight: .medium))
                    .foregroundColor(.primary)
            }

            Divider().opacity(0.25)

            // Copied time & count
            infoRow(label: "复制时间") {
                HStack(spacing: 6) {
                    Text(item.formattedCopiedTime)
                        .font(.system(size: 12, weight: .medium))
                        .foregroundColor(.primary)
                    if item.copyCount > 1 {
                        Text("(\(item.copyCount)次)")
                            .font(.system(size: 11))
                            .foregroundColor(.secondary)
                    }
                }
            }
        }
    }

    private func infoRow<Content: View>(label: String, @ViewBuilder value: () -> Content) -> some View {
        HStack {
            Text(label)
                .font(.system(size: 12))
                .foregroundColor(.secondary)
            Spacer()
            value()
        }
    }
}
