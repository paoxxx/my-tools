import { App, PluginSettingTab, Setting } from "obsidian";
import type CursorBeaconPlugin from "./main";
import { BlinkStyle, COLOR_PRESETS, DEFAULT_SETTINGS } from "./types";

export class CursorBeaconSettingTab extends PluginSettingTab {
  plugin: CursorBeaconPlugin;

  constructor(app: App, plugin: CursorBeaconPlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();
    containerEl.addClass("cursor-beacon-settings");

    containerEl.createEl("h2", { text: "Cursor Beacon 光标信标设置" });

    // 实时预览卡片
    this.renderPreviewCard(containerEl);

    // ===== 1. 光标高亮与闪烁 =====
    containerEl.createEl("h3", { text: "光标高亮与闪烁" });

    new Setting(containerEl)
      .setName("启用光标高亮闪烁")
      .setDesc("高亮并增强编辑区主光标的可见度，支持自定义颜色、粗细与闪烁动画。")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.enableCursorHighlight)
          .onChange(async (value) => {
            this.plugin.settings.enableCursorHighlight = value;
            await this.plugin.saveSettings();
          })
      );

    const colorSetting = new Setting(containerEl)
      .setName("光标颜色")
      .setDesc("点击色块自定义任意颜色，或点击下方常用醒目预设色快速切换。")
      .addColorPicker((picker) =>
        picker
          .setValue(this.plugin.settings.cursorColor)
          .onChange(async (value) => {
            this.plugin.settings.cursorColor = value;
            await this.plugin.saveSettings();
            this.updatePresetSelection(presetRow, value);
          })
      );

    // 预设色块行
    const presetRow = colorSetting.descEl.createDiv({
      cls: "cursor-beacon-preset-row",
    });
    for (const preset of COLOR_PRESETS) {
      const swatch = presetRow.createEl("button", {
        cls: "cursor-beacon-preset-swatch",
        attr: {
          type: "button",
          title: `${preset.name} (${preset.hex})`,
          "data-hex": preset.hex.toLowerCase(),
        },
      });
      swatch.style.backgroundColor = preset.hex;
      swatch.addEventListener("click", async () => {
        this.plugin.settings.cursorColor = preset.hex;
        await this.plugin.saveSettings();
        this.display();
      });
    }
    this.updatePresetSelection(presetRow, this.plugin.settings.cursorColor);

    new Setting(containerEl)
      .setName("光标粗细")
      .setDesc(`当前：${this.plugin.settings.cursorWidth} px（推荐 2.5 - 4 px）`)
      .addSlider((slider) =>
        slider
          .setLimits(2, 6, 0.5)
          .setValue(this.plugin.settings.cursorWidth)
          .setDynamicTooltip()
          .onChange(async (value) => {
            this.plugin.settings.cursorWidth = value;
            await this.plugin.saveSettings();
            this.refreshDesc(slider.sliderEl, `当前：${value} px（推荐 2.5 - 4 px）`);
          })
      );

    new Setting(containerEl)
      .setName("外发光强度")
      .setDesc(`当前：${this.plugin.settings.cursorGlow} px（设为 0 关闭发光）`)
      .addSlider((slider) =>
        slider
          .setLimits(0, 16, 1)
          .setValue(this.plugin.settings.cursorGlow)
          .setDynamicTooltip()
          .onChange(async (value) => {
            this.plugin.settings.cursorGlow = value;
            await this.plugin.saveSettings();
            this.refreshDesc(slider.sliderEl, `当前：${value} px（设为 0 关闭发光）`);
          })
      );

    new Setting(containerEl)
      .setName("闪烁模式")
      .setDesc("选择光标的闪烁动画风格。")
      .addDropdown((dropdown) =>
        dropdown
          .addOption("pulse", "呼吸高亮闪烁（推荐，打字不跟丢）")
          .addOption("classic", "经典明暗闪烁（更醒目）")
          .addOption("solid", "常亮不闪烁")
          .setValue(this.plugin.settings.blinkStyle)
          .onChange(async (value) => {
            this.plugin.settings.blinkStyle = value as BlinkStyle;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("闪烁周期")
      .setDesc(`当前：${this.plugin.settings.blinkSpeed.toFixed(1)} 秒（数值越小闪烁越快）`)
      .addSlider((slider) =>
        slider
          .setLimits(0.5, 2.4, 0.1)
          .setValue(this.plugin.settings.blinkSpeed)
          .setDynamicTooltip()
          .onChange(async (value) => {
            const rounded = Math.round(value * 10) / 10;
            this.plugin.settings.blinkSpeed = rounded;
            await this.plugin.saveSettings();
            this.refreshDesc(
              slider.sliderEl,
              `当前：${rounded.toFixed(1)} 秒（数值越小闪烁越快）`
            );
          })
      );

    // ===== 2. 增强定位效果 =====
    containerEl.createEl("h3", { text: "增强定位效果" });

    new Setting(containerEl)
      .setName("启用当前行淡色高亮")
      .setDesc("为光标所在行添加与光标同色系的淡色底纹和左侧微光提示。")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.enableActiveLineHighlight)
          .onChange(async (value) => {
            this.plugin.settings.enableActiveLineHighlight = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("当前行高亮透明度")
      .setDesc(`当前：${this.plugin.settings.activeLineOpacity}%`)
      .addSlider((slider) =>
        slider
          .setLimits(3, 25, 1)
          .setValue(this.plugin.settings.activeLineOpacity)
          .setDynamicTooltip()
          .onChange(async (value) => {
            this.plugin.settings.activeLineOpacity = value;
            await this.plugin.saveSettings();
            this.refreshDesc(slider.sliderEl, `当前：${value}%`);
          })
      );

    new Setting(containerEl)
      .setName("跳回光标时显示扩散光圈")
      .setDesc("点击提醒气泡跳回光标，或执行「定位当前光标位置」命令时，在光标处播放扩散脉冲光圈。")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.enablePulseRing)
          .onChange(async (value) => {
            this.plugin.settings.enablePulseRing = value;
            await this.plugin.saveSettings();
          })
      );

    // ===== 3. 滚出视野气泡提醒 =====
    containerEl.createEl("h3", { text: "滚出视野气泡提醒" });

    new Setting(containerEl)
      .setName("启用“光标在上面 / 下面”气泡提醒")
      .setDesc("滚动页面使光标离开可视区域时，在编辑区顶部或底部居中显示提醒气泡，点击可平滑跳回光标。")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.enableOffscreenBubble)
          .onChange(async (value) => {
            this.plugin.settings.enableOffscreenBubble = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("气泡跟随光标颜色")
      .setDesc("开启后，提醒气泡的光点与描边自动匹配你设置的光标颜色；关闭则使用当前主题强调色。")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.bubbleFollowColor)
          .onChange(async (value) => {
            this.plugin.settings.bubbleFollowColor = value;
            await this.plugin.saveSettings();
          })
      );

    // ===== 恢复默认 =====
    new Setting(containerEl)
      .setName("恢复默认设置")
      .setDesc("将所有颜色、动画和提醒选项重置为默认配置。")
      .addButton((btn) =>
        btn.setButtonText("恢复默认").onClick(async () => {
          this.plugin.settings = { ...DEFAULT_SETTINGS };
          await this.plugin.saveSettings();
          this.display();
        })
      );
  }

  private renderPreviewCard(containerEl: HTMLElement): void {
    const preview = containerEl.createDiv({ cls: "cursor-beacon-preview-card" });

    const topBadge = preview.createDiv({ cls: "cursor-beacon-preview-bubble" });
    topBadge.createSpan({ cls: "cursor-beacon-bubble-dot" });
    topBadge.createSpan({ cls: "cursor-beacon-bubble-arrow", text: "↑" });
    topBadge.createSpan({ cls: "cursor-beacon-bubble-label", text: "光标在上面" });

    const editorMock = preview.createDiv({ cls: "cursor-beacon-preview-editor" });
    editorMock.createDiv({
      cls: "cursor-beacon-preview-line is-muted",
      text: "这是上下文普通文本行，用于对比高亮效果。",
    });

    const activeLine = editorMock.createDiv({
      cls: "cursor-beacon-preview-line is-active",
    });
    activeLine.createSpan({ text: "当前光标就在这里" });
    activeLine.createSpan({ cls: "cursor-beacon-preview-caret" });
    activeLine.createSpan({ text: " 实时预览高亮闪烁与当前行底色。" });

    editorMock.createDiv({
      cls: "cursor-beacon-preview-line is-muted",
      text: "向上或向下滚动离开光标视野时，会显示顶部或底部提醒气泡。",
    });
  }

  private updatePresetSelection(presetRow: HTMLElement, currentHex: string): void {
    const normalized = currentHex.trim().toLowerCase();
    presetRow.querySelectorAll<HTMLElement>(".cursor-beacon-preset-swatch").forEach((el) => {
      el.classList.toggle("is-selected", el.dataset.hex === normalized);
    });
  }

  private refreshDesc(sliderEl: HTMLInputElement, text: string): void {
    const item = sliderEl.closest(".setting-item");
    const desc = item?.querySelector(".setting-item-description");
    if (desc) {
      desc.textContent = text;
    }
  }
}
