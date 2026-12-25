import { App, Modal, Notice, PluginSettingTab, Setting } from "obsidian";
import { pickPaletteColorForSibling } from "./colorizer";
import type SidebarColorSortPlugin from "./main";
import { computeFolderTone, computeNoteTone, getActivePaletteColors, getAllPalettes } from "./palettes";
import {
  ActiveNoteHighlightStyle,
  ColorAssignmentMode,
  FolderRainbowScope,
  GradientDirection,
  GuideLineStyle,
  NoteStyleMode
} from "./types";

/**
 * 右键单文件夹快捷调色弹窗
 */
export class FolderColorPickerModal extends Modal {
  private folderPath: string;
  private currentColor: string;
  private presetColors: string[];
  private onPick: (hex: string | null) => Promise<void>;

  constructor(
    app: App,
    folderPath: string,
    currentColor: string,
    presetColors: string[],
    onPick: (hex: string | null) => Promise<void>
  ) {
    super(app);
    this.folderPath = folderPath;
    this.currentColor = currentColor;
    this.presetColors = presetColors;
    this.onPick = onPick;
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("scs-color-modal");

    contentEl.createEl("h3", { text: "设置文件夹专属颜色" });
    contentEl.createEl("p", {
      text: `目标路径：${this.folderPath}`,
      cls: "scs-modal-subtitle"
    });

    // 快捷色块面板
    const swatchWrap = contentEl.createDiv({ cls: "scs-modal-swatches" });
    for (const color of this.presetColors) {
      const btn = swatchWrap.createEl("button", { cls: "scs-swatch-btn" });
      btn.style.backgroundColor = color;
      btn.title = color;
      if (color.toLowerCase() === this.currentColor.toLowerCase()) {
        btn.addClass("is-selected");
      }
      btn.addEventListener("click", async () => {
        await this.onPick(color);
        this.close();
      });
    }

    // 自由取色器 + 十六进制输入
    let chosenHex = this.currentColor || "#7C8A97";
    const customRow = contentEl.createDiv({ cls: "scs-modal-custom-row" });
    const colorInput = customRow.createEl("input", {
      type: "color",
      value: chosenHex,
      cls: "scs-color-input"
    });
    const textInput = customRow.createEl("input", {
      type: "text",
      value: chosenHex,
      cls: "scs-hex-input"
    });

    colorInput.addEventListener("input", () => {
      chosenHex = colorInput.value;
      textInput.value = chosenHex;
    });
    textInput.addEventListener("input", () => {
      if (/^#[0-9a-fA-F]{6}$/.test(textInput.value.trim())) {
        chosenHex = textInput.value.trim();
        colorInput.value = chosenHex;
      }
    });

    const footer = contentEl.createDiv({ cls: "scs-modal-footer" });
    const resetBtn = footer.createEl("button", { text: "恢复默认跟随配色" });
    resetBtn.addEventListener("click", async () => {
      await this.onPick(null);
      this.close();
    });

    const applyBtn = footer.createEl("button", {
      text: "应用颜色",
      cls: "mod-cta"
    });
    applyBtn.addEventListener("click", async () => {
      await this.onPick(chosenHex);
      this.close();
    });
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

export class SidebarColorSortSettingTab extends PluginSettingTab {
  private plugin: SidebarColorSortPlugin;

  constructor(app: App, plugin: SidebarColorSortPlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();
    containerEl.addClass("scs-settings");

    containerEl.createEl("h2", { text: "Sidebar Color & Sort · 左侧栏配色与拖拽排序" });

    // ==================== 一、配色方案 ====================
    containerEl.createEl("h3", { text: "一、配色方案与序号渐变" });

    new Setting(containerEl)
      .setName("启用左侧栏多彩着色")
      .setDesc("开启后，文件夹呈现圆角彩色分层卡片，并区分笔记与文件夹边界。")
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.enableColors).onChange(async (val) => {
          this.plugin.settings.enableColors = val;
          await this.plugin.saveAndRefresh();
          this.display();
        })
      );

    // 可视化色卡选择器
    const paletteSection = containerEl.createDiv({ cls: "scs-palette-grid" });
    const allPalettes = getAllPalettes(this.plugin.settings);
    for (const palette of allPalettes) {
      const card = paletteSection.createDiv({
        cls: `scs-palette-card ${
          this.plugin.settings.paletteId === palette.id ? "is-active" : ""
        }`
      });
      const header = card.createDiv({ cls: "scs-palette-card-header" });
      header.createEl("span", { text: palette.name, cls: "scs-palette-card-title" });
      if (this.plugin.settings.paletteId === palette.id) {
        header.createEl("span", { text: "当前使用", cls: "scs-palette-badge" });
      }
      card.createDiv({ text: palette.description, cls: "scs-palette-card-desc" });

      const strip = card.createDiv({ cls: "scs-palette-strip" });
      palette.colors.slice(0, 16).forEach((hex) => {
        const dot = strip.createDiv({ cls: "scs-palette-dot" });
        dot.style.backgroundColor = hex;
      });

      card.addEventListener("click", async () => {
        this.plugin.settings.paletteId = palette.id;
        await this.plugin.saveAndRefresh();
        this.display();
      });
    }

    // 实时序号渐变预览条
    this.renderGradientPreview(containerEl);

    if (this.plugin.settings.paletteId === "vivid-rainbow") {
      new Setting(containerEl)
        .setName("跳过首项深炭黑")
        .setDesc("高饱和彩虹默认第 1 个文件夹为深炭黑（参考图 0.收集箱风格），开启后直接从红色开始。")
        .addToggle((toggle) =>
          toggle
            .setValue(this.plugin.settings.skipLeadingDarkColor)
            .onChange(async (val) => {
              this.plugin.settings.skipLeadingDarkColor = val;
              await this.plugin.saveAndRefresh();
              this.display();
            })
        );
    }

    if (this.plugin.settings.paletteId === "custom") {
      this.renderCustomPaletteEditor(containerEl);
    }

    new Setting(containerEl)
      .setName("文件夹下笔记与子目录的渐变方向")
      .setDesc("按当前排序顺序让文件夹内的笔记/子目录递变深浅（拖拽改顺序后会即时重算渐变）。")
      .addDropdown((dd) =>
        dd
          .addOption("dark-to-light", "由深到浅（推荐 · 第1条最深，往下逐条变浅）")
          .addOption("light-to-dark", "由浅到深（第1条最浅，往下逐条加深）")
          .addOption("alternating", "奇偶交替（偶数列由深到浅、奇数列由浅到深）")
          .addOption("by-depth", "按嵌套深度逐层变浅（同层同色）")
          .addOption("flat", "纯色同系（关闭阶梯渐变）")
          .setValue(this.plugin.settings.gradientDirection)
          .onChange(async (val) => {
            this.plugin.settings.gradientDirection = val as GradientDirection;
            await this.plugin.saveAndRefresh();
            this.display();
          })
      );

    new Setting(containerEl)
      .setName("渐变跨度强度")
      .setDesc(`数值越大，第一篇与最后一篇笔记的深浅对比越明显（当前 ${Math.round(this.plugin.settings.gradientIntensity * 100)}%）。`)
      .addSlider((slider) =>
        slider
          .setLimits(0.3, 0.95, 0.05)
          .setValue(this.plugin.settings.gradientIntensity)
          .setDynamicTooltip()
          .onChange(async (val) => {
            this.plugin.settings.gradientIntensity = val;
            await this.plugin.saveAndRefresh();
            this.refreshPreviewInPlace(containerEl);
          })
      );

    new Setting(containerEl)
      .setName("统一文件夹与笔记标题为纯白字")
      .setDesc("开启后，所有彩色文件夹与渐变笔记统一使用纯白字（自动压实浅端底色确保清晰可读，不再黑白跳变）。")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.forceWhiteText)
          .onChange(async (val) => {
            this.plugin.settings.forceWhiteText = val;
            await this.plugin.saveAndRefresh();
            this.refreshPreviewInPlace(containerEl);
          })
      );

    new Setting(containerEl)
      .setName("文件夹彩虹分色范围")
      .setDesc("默认每一级文件夹（包括顶层与所有下一级子文件夹）各自呈现彩虹色，并自动避开与父目录撞色；文件夹内的笔记继承直属文件夹颜色渐变。")
      .addDropdown((dd) =>
        dd
          .addOption("every-level", "每一级文件夹都分彩虹色（推荐 · 含所有下一级子文件夹）")
          .addOption("level1-inherit", "前两级文件夹分彩虹，第 3 层及更深保留父色")
          .addOption("level0-inherit", "仅第 1 层分彩虹，所有子文件夹保留父色")
          .addOption("auto-inherit", "智能识别大板块分彩虹，深层子文件夹保留父色")
          .setValue(this.plugin.settings.folderRainbowScope)
          .onChange(async (val) => {
            this.plugin.settings.folderRainbowScope = val as FolderRainbowScope;
            await this.plugin.saveAndRefresh();
            this.refreshPreviewInPlace(containerEl);
          })
      );

    new Setting(containerEl)
      .setName("同级目录自动铺满完整彩虹光谱")
      .setDesc("开启后，即使某一级只有 2–8 个文件夹，也会自动拉开完整彩虹色差，不会挤在相近红橙色。")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.spreadFullRainbow)
          .onChange(async (val) => {
            this.plugin.settings.spreadFullRainbow = val;
            await this.plugin.saveAndRefresh();
            this.refreshPreviewInPlace(containerEl);
          })
      );

    new Setting(containerEl)
      .setName("顶层颜色分配方式")
      .setDesc("“按排列顺序”会跟随拖拽顺序顺排颜色；“按名称稳定绑定”在移动顶级目录后仍保持各自原色。")
      .addDropdown((dd) =>
        dd
          .addOption("order", "按当前排列顺序顺排颜色（推荐）")
          .addOption("hash", "按文件夹路径稳定绑定颜色")
          .setValue(this.plugin.settings.colorAssignmentMode)
          .onChange(async (val) => {
            this.plugin.settings.colorAssignmentMode = val as ColorAssignmentMode;
            await this.plugin.saveAndRefresh();
          })
      );

    // ==================== 二、边界与层级引导线 ====================
    containerEl.createEl("h3", { text: "二、层级引导线与笔记边界" });

    new Setting(containerEl)
      .setName("文件夹下笔记的视觉样式")
      .setDesc("决定展开文件夹后，里面的笔记如何呈现颜色与层次边界。")
      .addDropdown((dd) =>
        dd
          .addOption("card-gradient", "由深到浅圆角渐变卡片（推荐 · 每篇笔记独立递变）")
          .addOption("solid-block", "整块彩虹糖彩色卡片包裹（图1同款 · 整组连成一块）")
          .addOption("clean-border", "素净底色 + 左侧同色微标（清爽边界）")
          .addOption("minimal", "极简纯素白（仅靠彩色引导线区分）")
          .addOption("subtle-gradient", "极浅半透明微渐变（轻量化排队感）")
          .setValue(this.plugin.settings.noteStyle)
          .onChange(async (val) => {
            this.plugin.settings.noteStyle = val as NoteStyleMode;
            await this.plugin.saveAndRefresh();
            this.refreshPreviewInPlace(containerEl);
          })
      );

    new Setting(containerEl)
      .setName("显示彩色层级引导线")
      .setDesc("在展开的文件夹左侧显示同色纵向引导线，鼠标悬停时自动高亮所属层级。")
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.showGuideLines).onChange(async (val) => {
          this.plugin.settings.showGuideLines = val;
          await this.plugin.saveAndRefresh();
        })
      );

    new Setting(containerEl)
      .setName("引导线按层级由粗到细递减（主干粗、分支细）")
      .setDesc("一级目录主干最粗（1.5倍）→ 二级中等（1倍）→ 三级偏细（0.7倍）→ 更深层最细（1px），同时透明度逐层柔和。")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.guideLineTaperByDepth)
          .onChange(async (val) => {
            this.plugin.settings.guideLineTaperByDepth = val;
            await this.plugin.saveAndRefresh();
            this.refreshPreviewInPlace(containerEl);
          })
      );

    new Setting(containerEl)
      .setName("引导线样式与粗细")
      .setDesc("调整层级引导线的线型（实线/虚线/点线）与像素宽度。")
      .addDropdown((dd) =>
        dd
          .addOption("solid", "实线 (solid)")
          .addOption("dashed", "虚线 (dashed)")
          .addOption("dotted", "点线 (dotted)")
          .setValue(this.plugin.settings.guideLineStyle)
          .onChange(async (val) => {
            this.plugin.settings.guideLineStyle = val as GuideLineStyle;
            await this.plugin.saveAndRefresh();
          })
      )
      .addSlider((slider) =>
        slider
          .setLimits(1, 3, 0.5)
          .setValue(this.plugin.settings.guideLineWidth)
          .setDynamicTooltip()
          .onChange(async (val) => {
            this.plugin.settings.guideLineWidth = val;
            await this.plugin.saveAndRefresh();
          })
      );

    new Setting(containerEl)
      .setName("引导线透明度")
      .setDesc("调节平时状态的引导线深浅（悬停时会自动加深高亮）。")
      .addSlider((slider) =>
        slider
          .setLimits(0.2, 0.95, 0.05)
          .setValue(this.plugin.settings.guideLineOpacity)
          .setDynamicTooltip()
          .onChange(async (val) => {
            this.plugin.settings.guideLineOpacity = val;
            await this.plugin.saveAndRefresh();
          })
      );

    new Setting(containerEl)
      .setName("文件夹卡片圆角与间距")
      .setDesc("微调每个文件夹色块的圆角半径与上下缝隙，增强卡片边界感。")
      .addSlider((slider) =>
        slider
          .setLimits(0, 12, 1)
          .setValue(this.plugin.settings.folderBorderRadius)
          .setDynamicTooltip()
          .onChange(async (val) => {
            this.plugin.settings.folderBorderRadius = val;
            await this.plugin.saveAndRefresh();
          })
      )
      .addSlider((slider) =>
        slider
          .setLimits(1, 8, 1)
          .setValue(this.plugin.settings.folderGap)
          .setDynamicTooltip()
          .onChange(async (val) => {
            this.plugin.settings.folderGap = val;
            await this.plugin.saveAndRefresh();
          })
      );

    // ==================== 三、当前打开笔记高亮提示 ====================
    containerEl.createEl("h3", { text: "三、当前窗口打开的笔记高亮提示" });

    new Setting(containerEl)
      .setName("高亮提示当前窗口打开的笔记")
      .setDesc("在左侧栏醒目标记你当前正在编辑/阅读的笔记，切换标签页或分屏窗口时即时跟随。")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.highlightActiveNote)
          .onChange(async (val) => {
            this.plugin.settings.highlightActiveNote = val;
            await this.plugin.saveAndRefresh();
            this.refreshPreviewInPlace(containerEl);
          })
      );

    new Setting(containerEl)
      .setName("高亮提示外观风格")
      .setDesc("所有风格均带双层白+彩发光描边与左侧亮白条，右侧可按喜好切换提示形态。")
      .addDropdown((dd) =>
        dd
          .addOption("glow-badge", "双层发光边框 + 右侧「当前」微标签（推荐）")
          .addOption("glow-dot", "双层发光边框 + 右侧纯白发光圆点（极简）")
          .addOption("bold-outline", "仅醒目双层发光描边 + 加粗")
          .setValue(this.plugin.settings.activeNoteStyle)
          .onChange(async (val) => {
            this.plugin.settings.activeNoteStyle = val as ActiveNoteHighlightStyle;
            await this.plugin.saveAndRefresh();
            this.refreshPreviewInPlace(containerEl);
          })
      );

    new Setting(containerEl)
      .setName("开启柔和呼吸微光动效")
      .setDesc("让当前打开笔记的外圈光晕以缓慢节奏柔和呼吸，在长列表中一眼锁定位置。")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.activeNotePulse)
          .onChange(async (val) => {
            this.plugin.settings.activeNotePulse = val;
            await this.plugin.saveAndRefresh();
          })
      );

    new Setting(containerEl)
      .setName("父文件夹指示点与引导线联动高亮")
      .setDesc("当前笔记所在的父级文件夹右侧显示纯白小圆点（折叠也能定位），且左侧引导线同步满亮。")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.highlightActiveAncestors)
          .onChange(async (val) => {
            this.plugin.settings.highlightActiveAncestors = val;
            await this.plugin.saveAndRefresh();
          })
      );

    // ==================== 四、拖拽排序 ====================
    containerEl.createEl("h3", { text: "四、自由拖拽排序" });

    new Setting(containerEl)
      .setName("启用原生左侧栏拖拽排序")
      .setDesc("拖到目标项上半/下半区调整顺序（显示横线），拖到文件夹正中移入该文件夹；同时支持右键上移/下移。")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.enableCustomSort)
          .onChange(async (val) => {
            this.plugin.settings.enableCustomSort = val;
            await this.plugin.saveAndRefresh(true);
          })
      );

    new Setting(containerEl)
      .setName("允许文件夹与笔记自由混排")
      .setDesc("关闭时保持“文件夹在上、笔记在下”的清晰分组；开启后可将任意笔记拖到文件夹之间。")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.allowMixFoldersAndFiles)
          .onChange(async (val) => {
            this.plugin.settings.allowMixFoldersAndFiles = val;
            await this.plugin.saveAndRefresh(true);
          })
      );

    new Setting(containerEl)
      .setName("重置所有自定义排序")
      .setDesc("清空全部目录的手动排序记录，恢复 Obsidian 默认排序（不会删除任何笔记）。")
      .addButton((btn) =>
        btn
          .setButtonText("清空全部排序")
          .setWarning()
          .onClick(async () => {
            await this.plugin.sorter.resetFolderOrder();
            new Notice("已重置全部自定义排序");
          })
      );

    const overrideCount = Object.keys(this.plugin.settings.folderColorOverrides).length;
    if (overrideCount > 0) {
      new Setting(containerEl)
        .setName(`清除单文件夹自定义颜色（当前 ${overrideCount} 项）`)
        .setDesc("取消所有右键单独指定的文件夹颜色，全部回归当前配色方案。")
        .addButton((btn) =>
          btn.setButtonText("全部恢复默认").onClick(async () => {
            this.plugin.settings.folderColorOverrides = {};
            await this.plugin.saveAndRefresh();
            this.display();
            new Notice("已清除所有单独指定的文件夹颜色");
          })
        );
    }

    // ==================== 五、开发者与脚本调用说明 ====================
    containerEl.createEl("h3", { text: "五、外部调用与配置管理" });

    const apiBox = containerEl.createDiv({ cls: "scs-api-info" });
    apiBox.createEl("div", {
      text: "开放调用接口已挂载至 window.sidebarColorSort（支持 DataviewJS、Templater 或控制台直接调用）：",
      cls: "scs-api-title"
    });
    apiBox.createEl("code", {
      text:
        'window.sidebarColorSort.setPalette("morandi")\n' +
        'window.sidebarColorSort.setFolderColor("01-真题与考情", "#C48A8A")\n' +
        'window.sidebarColorSort.setFolderOrder("", ["02-教学框架", "01-真题与考情"])\n' +
        'window.sidebarColorSort.moveItem("a.md", "b.md", "before")',
      cls: "scs-api-code"
    });

    new Setting(containerEl)
      .setName("复制当前完整配置 JSON")
      .setDesc("可用于备份配色与排序表，或直接发给我进行批量修改。")
      .addButton((btn) =>
        btn.setButtonText("复制 JSON").onClick(async () => {
          await navigator.clipboard.writeText(
            JSON.stringify(this.plugin.settings, null, 2)
          );
          new Notice("配置 JSON 已复制到剪贴板");
        })
      );
  }

  private refreshPreviewInPlace(containerEl: HTMLElement): void {
    const existing = containerEl.querySelector<HTMLElement>(".scs-preview-box");
    if (!existing) return;
    const temp = document.createElement("div");
    this.renderGradientPreview(temp);
    const nextBox = temp.firstElementChild;
    if (nextBox) {
      existing.replaceWith(nextBox);
    }
  }

  private renderGradientPreview(containerEl: HTMLElement): void {
    const isDark = document.body.classList.contains("theme-dark");
    const activeColors = getActivePaletteColors(this.plugin.settings);
    const parentHex = activeColors[0] ?? "#D92B48";
    const subFoldersUseRainbow =
      this.plugin.settings.folderRainbowScope === "every-level" ||
      this.plugin.settings.folderRainbowScope === "level1-inherit" ||
      this.plugin.settings.folderRainbowScope === "auto-inherit";

    const box = containerEl.createDiv({ cls: "scs-preview-box" });
    box.createDiv({
      text: subFoldersUseRainbow
        ? "实时预览：顶层文件夹 + 下一级子文件夹彩虹分色 + 笔记顺序渐变"
        : "实时预览：顶层彩虹文件夹 + 子文件夹继承父色 + 笔记顺序渐变",
      cls: "scs-preview-label"
    });

    const parentTone = computeFolderTone({
      baseHex: parentHex,
      rootIndex: 0,
      depth: 0,
      siblingIndex: 0,
      siblingCount: 1,
      direction: "flat",
      intensity: this.plugin.settings.gradientIntensity,
      opacity: this.plugin.settings.folderOpacity,
      guideOpacity: this.plugin.settings.guideLineOpacity,
      isDarkTheme: isDark,
      forceWhiteText: this.plugin.settings.forceWhiteText
    });

    const wrapper = box.createDiv();
    if (this.plugin.settings.noteStyle === "solid-block") {
      wrapper.style.backgroundColor = parentTone.bgCss;
      wrapper.style.borderRadius = `${this.plugin.settings.folderBorderRadius + 2}px`;
      wrapper.style.padding = "4px 6px 6px";
    }

    const parentEl = wrapper.createDiv({ cls: "scs-preview-row is-parent" });
    parentEl.textContent = "▾ 01. 主板块（顶层文件夹）";
    parentEl.style.backgroundColor =
      this.plugin.settings.noteStyle === "solid-block" ? "transparent" : parentTone.bgCss;
    parentEl.style.color = parentTone.fgCss;
    parentEl.style.borderRadius = `${this.plugin.settings.folderBorderRadius}px`;

    const childrenWrap = wrapper.createDiv({ cls: "scs-preview-children" });
    const guideColor =
      this.plugin.settings.noteStyle === "solid-block"
        ? "rgba(255,255,255,0.45)"
        : parentTone.guideCss;
    childrenWrap.style.borderLeft = `${this.plugin.settings.guideLineWidth}px ${this.plugin.settings.guideLineStyle} ${guideColor}`;

    const subFolderLabels = [
      "▸ 1.1 下一级子文件夹 A",
      "▸ 1.2 下一级子文件夹 B",
      "▾ 1.3 下一级子文件夹 C"
    ];

    let expandedSubHex = parentHex;
    subFolderLabels.forEach((label, idx) => {
      const subHex = subFoldersUseRainbow
        ? pickPaletteColorForSibling(
            activeColors,
            idx,
            subFolderLabels.length,
            `preview/sub-${idx}`,
            this.plugin.settings.colorAssignmentMode,
            this.plugin.settings.spreadFullRainbow,
            parentHex
          )
        : parentHex;
      if (idx === subFolderLabels.length - 1) {
        expandedSubHex = subHex;
      }

      const subTone = computeFolderTone({
        baseHex: subHex,
        rootIndex: 0,
        depth: 0,
        siblingIndex: idx,
        siblingCount: subFolderLabels.length,
        direction: "flat",
        intensity: this.plugin.settings.gradientIntensity,
        opacity: this.plugin.settings.folderOpacity,
        guideOpacity: this.plugin.settings.guideLineOpacity,
        isDarkTheme: isDark,
        forceWhiteText: this.plugin.settings.forceWhiteText
      });

      const subRow = childrenWrap.createDiv({ cls: "scs-preview-row" });
      subRow.textContent = label;
      subRow.style.backgroundColor = subTone.bgCss;
      subRow.style.color = subTone.fgCss;
      subRow.style.borderRadius = `${this.plugin.settings.folderBorderRadius}px`;
    });

    const subNotesWrap = childrenWrap.createDiv({ cls: "scs-preview-children" });
    const subParentTone = computeFolderTone({
      baseHex: expandedSubHex,
      rootIndex: 0,
      depth: 0,
      siblingIndex: 0,
      siblingCount: 1,
      direction: "flat",
      intensity: this.plugin.settings.gradientIntensity,
      opacity: this.plugin.settings.folderOpacity,
      guideOpacity: this.plugin.settings.guideLineOpacity,
      isDarkTheme: isDark,
      forceWhiteText: this.plugin.settings.forceWhiteText
    });
    subNotesWrap.style.borderLeft = `${Math.max(1, this.plugin.settings.guideLineWidth * 0.8)}px ${this.plugin.settings.guideLineStyle} ${
      this.plugin.settings.noteStyle === "solid-block"
        ? "rgba(255,255,255,0.4)"
        : subParentTone.guideCss
    }`;

    const noteLabels = [
      "1.3.1 日记（第1篇·最深）",
      "1.3.2 周记（第2篇·当前打开）",
      "1.3.3 月记（第3篇·最浅）"
    ];

    noteLabels.forEach((label, idx) => {
      const noteTone = computeNoteTone({
        baseHex: expandedSubHex,
        rootIndex: 0,
        noteIndex: idx,
        noteCount: noteLabels.length,
        direction: this.plugin.settings.gradientDirection,
        intensity: this.plugin.settings.gradientIntensity,
        opacity: this.plugin.settings.folderOpacity,
        guideOpacity: this.plugin.settings.guideLineOpacity,
        isDarkTheme: isDark,
        forceWhiteText: this.plugin.settings.forceWhiteText
      });

      const noteRow = subNotesWrap.createDiv({ cls: "scs-preview-note" });
      noteRow.style.borderRadius = `${Math.max(2, this.plugin.settings.folderBorderRadius - 1)}px`;

      const isPreviewActive = this.plugin.settings.highlightActiveNote && idx === 1;
      if (isPreviewActive) {
        noteRow.style.display = "flex";
        noteRow.style.alignItems = "center";
        noteRow.style.justifyContent = "space-between";
        noteRow.style.borderLeft = "4px solid #ffffff";
        noteRow.style.boxShadow = `0 0 0 2px #ffffff, 0 0 0 4px ${noteTone.accentCss}`;
        noteRow.style.fontWeight = "700";
        noteRow.createSpan({ text: label });
        if (this.plugin.settings.activeNoteStyle === "glow-badge") {
          const badge = noteRow.createSpan({ text: "当前" });
          badge.style.fontSize = "10.5px";
          badge.style.fontWeight = "700";
          badge.style.padding = "2px 6px";
          badge.style.borderRadius = "999px";
          badge.style.backgroundColor = "rgba(255,255,255,0.95)";
          badge.style.color = noteTone.accentCss;
        } else if (this.plugin.settings.activeNoteStyle === "glow-dot") {
          const dot = noteRow.createSpan();
          dot.style.width = "8px";
          dot.style.height = "8px";
          dot.style.borderRadius = "50%";
          dot.style.backgroundColor = "#ffffff";
          dot.style.boxShadow = "0 0 0 3px rgba(255,255,255,0.35)";
        }
      } else {
        noteRow.textContent = label;
      }

      if (this.plugin.settings.noteStyle === "card-gradient") {
        noteRow.style.backgroundColor = noteTone.bgCss;
        noteRow.style.color = noteTone.fgCss;
        if (!isPreviewActive) noteRow.style.fontWeight = "500";
      } else if (this.plugin.settings.noteStyle === "solid-block") {
        noteRow.style.color = parentTone.fgCss;
      } else if (this.plugin.settings.noteStyle === "clean-border") {
        if (!isPreviewActive) {
          noteRow.style.borderLeft = `3px solid ${noteTone.accentCss}`;
        } else {
          noteRow.style.backgroundColor = noteTone.accentCss;
          noteRow.style.color = "#ffffff";
        }
      } else if (this.plugin.settings.noteStyle === "subtle-gradient") {
        noteRow.style.backgroundColor = noteTone.subtleBgCss;
        if (!isPreviewActive) noteRow.style.borderLeft = `2px solid ${noteTone.guideCss}`;
      } else if (isPreviewActive) {
        noteRow.style.backgroundColor = noteTone.accentCss;
        noteRow.style.color = "#ffffff";
      }
    });
  }

  private renderCustomPaletteEditor(containerEl: HTMLElement): void {
    const wrap = containerEl.createDiv({ cls: "scs-custom-palette-editor" });
    wrap.createDiv({
      text: "自定义配色槽（点击色块即可改色，顶层文件夹按此顺序循环取色）：",
      cls: "scs-custom-palette-title"
    });

    const row = wrap.createDiv({ cls: "scs-custom-palette-row" });
    this.plugin.settings.customPaletteColors.forEach((hex, idx) => {
      const slot = row.createDiv({ cls: "scs-custom-slot" });
      const picker = slot.createEl("input", {
        type: "color",
        value: hex,
        cls: "scs-slot-picker"
      });
      picker.addEventListener("change", async () => {
        this.plugin.settings.customPaletteColors[idx] = picker.value;
        await this.plugin.saveAndRefresh();
        this.display();
      });

      if (this.plugin.settings.customPaletteColors.length > 2) {
        const delBtn = slot.createEl("button", {
          text: "×",
          cls: "scs-slot-del"
        });
        delBtn.title = "删除此色槽";
        delBtn.addEventListener("click", async () => {
          this.plugin.settings.customPaletteColors.splice(idx, 1);
          await this.plugin.saveAndRefresh();
          this.display();
        });
      }
    });

    const addBtn = row.createEl("button", {
      text: "+ 新增颜色",
      cls: "scs-slot-add"
    });
    addBtn.addEventListener("click", async () => {
      this.plugin.settings.customPaletteColors.push("#6B8EC9");
      await this.plugin.saveAndRefresh();
      this.display();
    });
  }
}
