import SwiftUI

struct ControlPanelView: View {
    @ObservedObject var settings: HighlighterSettings

    var body: some View {
        ScrollView {
            VStack(spacing: 13) {
                headerToggleCard
                readingPreviewCard
                presetsCard
                sizeCard
                colorAndStyleCard
                shortcutsFooter
            }
            .padding(16)
        }
        .frame(width: 420, height: 680)
        .background(Color(nsColor: .windowBackgroundColor))
    }

    private var headerToggleCard: some View {
        HStack(spacing: 12) {
            ZStack {
                RoundedRectangle(cornerRadius: 10, style: .continuous)
                    .fill(
                        settings.isEnabled
                            ? settings.solidHighlightSwiftUIColor.opacity(0.35)
                            : Color.secondary.opacity(0.14)
                    )
                    .frame(width: 42, height: 42)
                Image(systemName: settings.isEnabled ? "highlighter" : "pause.circle")
                    .font(.system(size: 20, weight: .semibold))
                    .foregroundStyle(settings.isEnabled ? Color.primary : Color.secondary)
            }

            VStack(alignment: .leading, spacing: 2) {
                Text(settings.isEnabled ? "荧光笔已开启" : "荧光笔已关闭")
                    .font(.system(size: 15, weight: .semibold))
                Text("鼠标指针与文本光标（I 型）均可实时跟随")
                    .font(.system(size: 11.5))
                    .foregroundStyle(.secondary)
            }

            Spacer()

            Toggle("", isOn: $settings.isEnabled)
                .toggleStyle(.switch)
                .labelsHidden()
                .controlSize(.large)
        }
        .padding(12)
        .background(
            RoundedRectangle(cornerRadius: 12, style: .continuous)
                .fill(Color(nsColor: .controlBackgroundColor))
        )
        .overlay(
            RoundedRectangle(cornerRadius: 12, style: .continuous)
                .stroke(
                    settings.isEnabled
                        ? settings.solidHighlightSwiftUIColor.opacity(0.85)
                        : Color.secondary.opacity(0.18),
                    lineWidth: 1.4
                )
        )
    }

    private var readingPreviewCard: some View {
        let previewHeight = min(max(settings.height, 18), 46)
        let previewWidth = min(max(settings.width, 60), 340)
        let previewRadius = settings.cornerStyle.radius(for: previewHeight)

        return VStack(alignment: .leading, spacing: 7) {
            HStack {
                Text("实时效果预览（下方文字可移入光标测试）")
                    .font(.system(size: 11.5, weight: .medium))
                    .foregroundStyle(.secondary)
                Spacer()
                Text("\(Int(settings.width)) × \(Int(settings.height)) px")
                    .font(.system(size: 11, design: .monospaced))
                    .foregroundStyle(.secondary)
            }

            VStack(alignment: .leading, spacing: 8) {
                ZStack(alignment: .leading) {
                    Text("摘要：在阅读长篇学术文献与密集排版论文时保持视线聚焦。")
                        .font(.system(size: 13))
                        .foregroundStyle(Color.black.opacity(0.88))
                        .padding(.horizontal, 4)

                    RoundedRectangle(cornerRadius: previewRadius, style: .continuous)
                        .fill(Color(nsColor: settings.fillHighlightNSColor))
                        .frame(width: previewWidth, height: previewHeight)
                        .overlay(
                            RoundedRectangle(cornerRadius: previewRadius, style: .continuous)
                                .stroke(
                                    settings.showBorder ? Color(nsColor: settings.borderHighlightNSColor) : Color.clear,
                                    lineWidth: 1.5
                                )
                        )
                        .shadow(
                            color: settings.showBorder ? settings.solidHighlightSwiftUIColor.opacity(0.45) : .clear,
                            radius: 4
                        )
                        .allowsHitTesting(false)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .frame(minHeight: 30)

                Text("移动鼠标到本行可选择文字上，感受 I 型光标模式下的真实高亮跟随。")
                    .font(.system(size: 13))
                    .foregroundStyle(Color.black.opacity(0.82))
                    .padding(.horizontal, 4)
                    .textSelection(.enabled)
            }
            .padding(10)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(
                RoundedRectangle(cornerRadius: 9, style: .continuous)
                    .fill(Color.white)
            )
            .overlay(
                RoundedRectangle(cornerRadius: 9, style: .continuous)
                    .stroke(Color.secondary.opacity(0.22), lineWidth: 1)
            )
        }
    }

    private var presetsCard: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("快捷尺寸预设")
                .font(.system(size: 12, weight: .semibold))
                .foregroundStyle(.secondary)

            LazyVGrid(columns: [GridItem(.flexible(), spacing: 8), GridItem(.flexible(), spacing: 8)], spacing: 8) {
                ForEach(HighlightSizePreset.all) { preset in
                    let isSelected = abs(settings.width - preset.width) < 1 && abs(settings.height - preset.height) < 1
                    Button {
                        settings.applyPreset(preset)
                        if !settings.isEnabled {
                            settings.isEnabled = true
                        }
                    } label: {
                        HStack {
                            VStack(alignment: .leading, spacing: 1) {
                                Text(preset.title)
                                    .font(.system(size: 12.5, weight: .medium))
                                    .foregroundStyle(.primary)
                                Text("\(preset.subtitle) · \(Int(preset.width))×\(Int(preset.height))")
                                    .font(.system(size: 10.5))
                                    .foregroundStyle(.secondary)
                            }
                            Spacer()
                        }
                        .padding(.horizontal, 10)
                        .padding(.vertical, 8)
                        .frame(maxWidth: .infinity)
                        .background(
                            RoundedRectangle(cornerRadius: 8, style: .continuous)
                                .fill(
                                    isSelected
                                        ? settings.solidHighlightSwiftUIColor.opacity(0.28)
                                        : Color(nsColor: .controlBackgroundColor)
                                )
                        )
                        .overlay(
                            RoundedRectangle(cornerRadius: 8, style: .continuous)
                                .stroke(isSelected ? Color.accentColor : Color.secondary.opacity(0.18), lineWidth: isSelected ? 1.5 : 1)
                        )
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                }
            }
        }
    }

    private var sizeCard: some View {
        VStack(spacing: 10) {
            sliderRow(
                title: "高度（适配字体）",
                valueText: "\(Int(settings.height)) px",
                value: $settings.height,
                range: HighlighterSettings.heightRange,
                onMinus: { settings.adjustHeight(by: -2) },
                onPlus: { settings.adjustHeight(by: 2) }
            )

            sliderRow(
                title: "宽度（覆盖字数）",
                valueText: "\(Int(settings.width)) px",
                value: $settings.width,
                range: HighlighterSettings.widthRange,
                onMinus: { settings.adjustWidth(by: -10) },
                onPlus: { settings.adjustWidth(by: 10) }
            )
        }
        .padding(12)
        .background(
            RoundedRectangle(cornerRadius: 12, style: .continuous)
                .fill(Color(nsColor: .controlBackgroundColor))
        )
        .overlay(
            RoundedRectangle(cornerRadius: 12, style: .continuous)
                .stroke(Color.secondary.opacity(0.15), lineWidth: 1)
        )
    }

    private var colorAndStyleCard: some View {
        VStack(spacing: 12) {
            // Color presets + custom ColorPicker
            VStack(alignment: .leading, spacing: 8) {
                HStack {
                    Text("荧光颜色")
                        .font(.system(size: 12.5, weight: .medium))
                    Text("（\(settings.colorPreset.title)）")
                        .font(.system(size: 11.5))
                        .foregroundStyle(.secondary)
                    Spacer()
                    ColorPicker("自定义", selection: settings.customColorBinding, supportsOpacity: false)
                        .labelsHidden()
                        .help("自定义任意荧光颜色")
                }

                HStack(spacing: 10) {
                    ForEach(HighlightColorPreset.selectablePresets) { preset in
                        let isSelected = settings.colorPreset == preset
                        Button {
                            settings.colorPreset = preset
                        } label: {
                            ZStack {
                                Circle()
                                    .fill(Color(nsColor: preset.previewNSColor(saturation: CGFloat(settings.saturation), brightness: CGFloat(settings.brightness))))
                                    .frame(width: 24, height: 24)
                                    .shadow(color: isSelected ? Color(nsColor: preset.previewNSColor()).opacity(0.65) : .clear, radius: 4)
                                Circle()
                                    .stroke(isSelected ? Color.primary : Color.secondary.opacity(0.35), lineWidth: isSelected ? 2.2 : 1)
                                    .frame(width: 28, height: 28)
                            }
                            .frame(width: 30, height: 30)
                            .contentShape(Circle())
                        }
                        .buttonStyle(.plain)
                        .help(preset.title)
                    }
                    Spacer()
                }
            }

            Divider()

            // Color adjustment sliders: Opacity, Saturation, Brightness
            doubleSliderRow(
                title: "不透明度（浓淡）",
                valueText: "\(Int(round(settings.opacity * 100)))%",
                value: $settings.opacity,
                range: HighlighterSettings.opacityRange
            )

            doubleSliderRow(
                title: "饱和度（荧光鲜艳度）",
                valueText: "\(Int(round(settings.saturation * 100)))%",
                value: $settings.saturation,
                range: HighlighterSettings.saturationRange
            )

            doubleSliderRow(
                title: "亮度（发光感）",
                valueText: "\(Int(round(settings.brightness * 100)))%",
                value: $settings.brightness,
                range: HighlighterSettings.brightnessRange
            )

            Divider()

            // Shape selector (explicit buttons for reliable hit testing)
            HStack {
                Text("荧光块形状")
                    .font(.system(size: 12.5, weight: .medium))
                Spacer()
                HStack(spacing: 4) {
                    ForEach(HighlightCornerStyle.allCases) { style in
                        let selected = settings.cornerStyle == style
                        Button {
                            settings.cornerStyle = style
                        } label: {
                            Text(style.title)
                                .font(.system(size: 11.5, weight: selected ? .semibold : .regular))
                                .padding(.horizontal, 10)
                                .padding(.vertical, 5)
                                .background(
                                    RoundedRectangle(cornerRadius: 6, style: .continuous)
                                        .fill(selected ? Color.accentColor : Color.secondary.opacity(0.12))
                                )
                                .foregroundStyle(selected ? Color.white : Color.primary)
                                .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                    }
                }
            }

            // Anchor selector
            HStack {
                Text("跟随位置")
                    .font(.system(size: 12.5, weight: .medium))
                Spacer()
                HStack(spacing: 4) {
                    ForEach(HighlightAnchorMode.allCases) { mode in
                        let selected = settings.anchorMode == mode
                        Button {
                            settings.anchorMode = mode
                        } label: {
                            Text(mode.title)
                                .font(.system(size: 11.5, weight: selected ? .semibold : .regular))
                                .padding(.horizontal, 12)
                                .padding(.vertical, 5)
                                .background(
                                    RoundedRectangle(cornerRadius: 6, style: .continuous)
                                        .fill(selected ? Color.accentColor : Color.secondary.opacity(0.12))
                                )
                                .foregroundStyle(selected ? Color.white : Color.primary)
                                .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                    }
                }
            }

            // Border + Glow toggle
            HStack {
                Text("荧光边缘发光描边")
                    .font(.system(size: 12.5, weight: .medium))
                Spacer()
                Toggle("", isOn: $settings.showBorder)
                    .toggleStyle(.switch)
                    .labelsHidden()
                    .controlSize(.small)
            }
        }
        .padding(12)
        .background(
            RoundedRectangle(cornerRadius: 12, style: .continuous)
                .fill(Color(nsColor: .controlBackgroundColor))
        )
        .overlay(
            RoundedRectangle(cornerRadius: 12, style: .continuous)
                .stroke(Color.secondary.opacity(0.15), lineWidth: 1)
        )
    }

    private func sliderRow(
        title: String,
        valueText: String,
        value: Binding<CGFloat>,
        range: ClosedRange<CGFloat>,
        onMinus: @escaping () -> Void,
        onPlus: @escaping () -> Void
    ) -> some View {
        VStack(spacing: 4) {
            HStack {
                Text(title)
                    .font(.system(size: 12.5, weight: .medium))
                Spacer()
                Text(valueText)
                    .font(.system(size: 12, design: .monospaced))
                    .foregroundStyle(.secondary)
            }
            HStack(spacing: 8) {
                Button(action: onMinus) {
                    Image(systemName: "minus")
                        .font(.system(size: 10, weight: .bold))
                        .frame(width: 22, height: 22)
                }
                .buttonStyle(.bordered)

                Slider(
                    value: Binding(
                        get: { Double(value.wrappedValue) },
                        set: { value.wrappedValue = CGFloat($0) }
                    ),
                    in: Double(range.lowerBound)...Double(range.upperBound)
                )

                Button(action: onPlus) {
                    Image(systemName: "plus")
                        .font(.system(size: 10, weight: .bold))
                        .frame(width: 22, height: 22)
                }
                .buttonStyle(.bordered)
            }
        }
    }

    private func doubleSliderRow(
        title: String,
        valueText: String,
        value: Binding<Double>,
        range: ClosedRange<Double>
    ) -> some View {
        VStack(spacing: 3) {
            HStack {
                Text(title)
                    .font(.system(size: 12, weight: .medium))
                Spacer()
                Text(valueText)
                    .font(.system(size: 11.5, design: .monospaced))
                    .foregroundStyle(.secondary)
            }
            Slider(value: value, in: range)
        }
    }

    private var shortcutsFooter: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text("全局快捷键（无需切换窗口）")
                    .font(.system(size: 11.5, weight: .semibold))
                    .foregroundStyle(.secondary)
                Spacer()
                Button("恢复默认") {
                    settings.resetDefaults()
                }
                .font(.system(size: 11.5))
                .buttonStyle(.link)

                Text("·")
                    .font(.system(size: 11.5))
                    .foregroundStyle(.tertiary)

                Button("退出程序") {
                    NSApp.terminate(nil)
                }
                .font(.system(size: 11.5))
                .foregroundStyle(.red)
                .buttonStyle(.link)
            }

            HStack(spacing: 8) {
                shortcutBadge(keys: "⌥⇧H", label: "开关")
                shortcutBadge(keys: "⌥⇧↑↓", label: "调高度")
                shortcutBadge(keys: "⌥⇧←→", label: "调宽度")
            }

            Text("提示：应用在后台静默运行（不占程序坞与菜单栏），关闭此窗口后荧光笔依然有效；需要调设置时，用聚焦搜索“鼠标荧光笔”即可再次打开。")
                .font(.system(size: 11))
                .foregroundStyle(.secondary)
                .fixedSize(horizontal: false, vertical: true)
        }
        .padding(.horizontal, 4)
    }

    private func shortcutBadge(keys: String, label: String) -> some View {
        HStack(spacing: 4) {
            Text(keys)
                .font(.system(size: 11, weight: .semibold, design: .monospaced))
                .padding(.horizontal, 5)
                .padding(.vertical, 2)
                .background(
                    RoundedRectangle(cornerRadius: 4, style: .continuous)
                        .fill(Color.secondary.opacity(0.16))
                )
            Text(label)
                .font(.system(size: 11))
                .foregroundStyle(.secondary)
        }
    }
}
