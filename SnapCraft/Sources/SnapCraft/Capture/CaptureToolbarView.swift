import SwiftUI

/// 极简紧凑型悬浮工具栏（8 个核心图标）：
/// - 矩形、圆形、箭头、画笔、添加文字、一键固定区域、提取文字、原位英译中
/// - 隐藏确认与取消按钮（单击选区内任意位置直接确认保存，按 Esc 退出）
@MainActor
public final class CaptureToolbarState: ObservableObject {
    @Published public var selectedDrawingTool: AnnotationToolKind? = nil
    @Published public var selectedColorHex: String = AppSettings.shared.annotationColorHex
    @Published public var selectedLineWidth: CGFloat = AppSettings.shared.annotationLineWidth
    @Published public var selectedFontSize: CGFloat = AppSettings.shared.annotationFontSize
    @Published public var annotationCount: Int = 0
    @Published public var isTranslating: Bool = false
    @Published public var isShowingTranslation: Bool = false
}

public struct CaptureToolbarView: View {
    @ObservedObject var state: CaptureToolbarState
    @ObservedObject var settings: AppSettings

    public var onSelectDrawingTool: (AnnotationToolKind?) -> Void
    public var onStyleChanged: (NSColor, CGFloat, CGFloat) -> Void
    public var onUndo: () -> Void
    public var onTogglePinCurrentRegion: () -> Void
    public var onOCR: () -> Void
    public var onToggleTranslate: () -> Void

    private static let fontSizePresets: [(label: String, size: CGFloat)] = [
        ("小", 16),
        ("中", 20),
        ("大", 28)
    ]

    public var body: some View {
        VStack(alignment: .center, spacing: 5) {
            HStack(spacing: 2) {
                ForEach(settings.toolOrder) { tool in
                    toolButton(for: tool)
                }
            }
            .padding(.horizontal, 6)
            .padding(.vertical, 4)
            .background(.ultraThickMaterial, in: RoundedRectangle(cornerRadius: 9, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: 9, style: .continuous)
                    .strokeBorder(Color.white.opacity(0.22), lineWidth: 0.8)
            )
            .shadow(color: .black.opacity(0.28), radius: 10, y: 3)

            // 标注属性子条（图形工具显示线宽，文字工具显示小/中/大字号 + 颜色 + 自定义调色盘 + 撤销）
            if state.selectedDrawingTool != nil {
                annotationStyleBar
                    .transition(.opacity.combined(with: .move(edge: .top)))
            }
        }
        .animation(.easeOut(duration: 0.12), value: state.selectedDrawingTool)
    }

    @ViewBuilder
    private func toolButton(for tool: CaptureToolType) -> some View {
        let isActive = isToolActive(tool)
        Button {
            handleToolTap(tool)
        } label: {
            Group {
                if tool == .translate && state.isTranslating {
                    ProgressView()
                        .controlSize(.small)
                        .scaleEffect(0.72)
                } else if tool == .text {
                    Text("字")
                        .font(.system(size: 13.5, weight: .semibold))
                        .foregroundColor(buttonForeground(for: tool, isActive: isActive))
                } else {
                    Image(systemName: iconName(for: tool))
                        .font(.system(size: 13.5, weight: .medium))
                        .foregroundColor(buttonForeground(for: tool, isActive: isActive))
                }
            }
            .frame(width: 28, height: 26)
            .background(
                RoundedRectangle(cornerRadius: 6, style: .continuous)
                    .fill(buttonBackground(for: tool, isActive: isActive))
            )
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .help(tooltip(for: tool))
    }

    private func iconName(for tool: CaptureToolType) -> String {
        if tool == .aspectRatio {
            return settings.isFixedRegionEnabled ? "pin.fill" : "pin"
        }
        return tool.systemImage
    }

    private func tooltip(for tool: CaptureToolType) -> String {
        switch tool {
        case .aspectRatio:
            return settings.isFixedRegionEnabled
                ? "已固定此区域尺寸（点击取消固定）"
                : "固定此区域（下次截图默认此尺寸）"
        case .translate:
            if state.isTranslating { return "正在原位翻译…" }
            return state.isShowingTranslation ? "已显示中文译文（再点切回原文）" : "原位英译中"
        default:
            return tool.displayName
        }
    }

    private func buttonBackground(for tool: CaptureToolType, isActive: Bool) -> Color {
        if isActive {
            if tool == .aspectRatio { return Color.orange }
            return Color.accentColor
        }
        return Color.clear
    }

    private func buttonForeground(for tool: CaptureToolType, isActive: Bool) -> Color {
        if isActive { return .white }
        if tool == .translate { return .blue }
        return .primary
    }

    private var annotationStyleBar: some View {
        HStack(spacing: 8) {
            if state.selectedDrawingTool == .text {
                // 文字字号选择（小 / 中 / 大）
                HStack(spacing: 3) {
                    ForEach(Self.fontSizePresets, id: \.size) { preset in
                        Button {
                            state.selectedFontSize = preset.size
                            settings.annotationFontSize = preset.size
                            onStyleChanged(NSColor(hex: state.selectedColorHex), state.selectedLineWidth, preset.size)
                        } label: {
                            Text(preset.label)
                                .font(.system(size: 11, weight: .semibold))
                                .padding(.horizontal, 6)
                                .padding(.vertical, 2.5)
                                .background(
                                    RoundedRectangle(cornerRadius: 5)
                                        .fill(state.selectedFontSize == preset.size ? Color.accentColor : Color.primary.opacity(0.08))
                                )
                                .foregroundColor(state.selectedFontSize == preset.size ? .white : .primary)
                        }
                        .buttonStyle(.plain)
                        .help("文字大小：\(Int(preset.size))pt")
                    }
                }
            } else {
                // 线条粗细选择
                HStack(spacing: 5) {
                    ForEach([CGFloat(2.0), CGFloat(3.5), CGFloat(6.0)], id: \.self) { width in
                        Button {
                            state.selectedLineWidth = width
                            settings.annotationLineWidth = width
                            onStyleChanged(NSColor(hex: state.selectedColorHex), width, state.selectedFontSize)
                        } label: {
                            Circle()
                                .fill(state.selectedLineWidth == width ? Color.accentColor : Color.secondary.opacity(0.6))
                                .frame(width: width + 4.5, height: width + 4.5)
                                .frame(width: 18, height: 18)
                        }
                        .buttonStyle(.plain)
                        .help("线条粗细")
                    }
                }
            }

            Divider().frame(height: 14)

            HStack(spacing: 5) {
                ForEach(AppSettings.presetColors, id: \.hex) { preset in
                    Button {
                        state.selectedColorHex = preset.hex
                        settings.annotationColorHex = preset.hex
                        onStyleChanged(preset.nsColor, state.selectedLineWidth, state.selectedFontSize)
                    } label: {
                        Circle()
                            .fill(Color(nsColor: preset.nsColor))
                            .frame(width: 15, height: 15)
                            .overlay(
                                Circle()
                                    .strokeBorder(
                                        state.selectedColorHex == preset.hex ? Color.accentColor : Color.gray.opacity(0.45),
                                        lineWidth: state.selectedColorHex == preset.hex ? 2.0 : 0.8
                                    )
                            )
                    }
                    .buttonStyle(.plain)
                    .help(preset.name)
                }

                ColorPicker("", selection: Binding(
                    get: { Color(nsColor: NSColor(hex: state.selectedColorHex)) },
                    set: { newColor in
                        let ns = NSColor(newColor)
                        state.selectedColorHex = ns.hexString
                        settings.annotationColorHex = ns.hexString
                        onStyleChanged(ns, state.selectedLineWidth, state.selectedFontSize)
                    }
                ), supportsOpacity: false)
                .labelsHidden()
                .frame(width: 22, height: 16)
                .help("自定义颜色")
            }

            Divider().frame(height: 14)

            Button(action: onUndo) {
                Image(systemName: "arrow.uturn.backward")
                    .font(.system(size: 12, weight: .medium))
                    .frame(width: 22, height: 22)
            }
            .buttonStyle(.plain)
            .disabled(state.annotationCount == 0)
            .opacity(state.annotationCount == 0 ? 0.35 : 1.0)
            .help("撤销上一笔 (⌘Z)")
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 5)
        .background(.ultraThickMaterial, in: RoundedRectangle(cornerRadius: 8, style: .continuous))
        .shadow(color: .black.opacity(0.22), radius: 8, y: 2)
    }

    private func isToolActive(_ tool: CaptureToolType) -> Bool {
        switch tool {
        case .rectangle: return state.selectedDrawingTool == .rectangle
        case .ellipse: return state.selectedDrawingTool == .ellipse
        case .arrow: return state.selectedDrawingTool == .arrow
        case .pen: return state.selectedDrawingTool == .pen
        case .text: return state.selectedDrawingTool == .text
        case .aspectRatio: return settings.isFixedRegionEnabled
        case .translate: return state.isShowingTranslation || state.isTranslating
        default: return false
        }
    }

    private func handleToolTap(_ tool: CaptureToolType) {
        switch tool {
        case .rectangle: toggleDrawing(.rectangle)
        case .ellipse: toggleDrawing(.ellipse)
        case .arrow: toggleDrawing(.arrow)
        case .pen: toggleDrawing(.pen)
        case .text: toggleDrawing(.text)
        case .aspectRatio:
            onTogglePinCurrentRegion()
        case .ocr:
            onOCR()
        case .translate:
            onToggleTranslate()
        }
    }

    private func toggleDrawing(_ kind: AnnotationToolKind) {
        if state.selectedDrawingTool == kind {
            state.selectedDrawingTool = nil
            onSelectDrawingTool(nil)
        } else {
            state.selectedDrawingTool = kind
            onSelectDrawingTool(kind)
        }
    }
}
