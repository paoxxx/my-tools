export type GradientDirection = "dark-to-light" | "light-to-dark" | "alternating" | "by-depth" | "flat";

export type NoteStyleMode =
  | "card-gradient"
  | "solid-block"
  | "clean-border"
  | "minimal"
  | "subtle-gradient";

export type GuideLineStyle = "solid" | "dashed" | "dotted";

export type ColorAssignmentMode = "order" | "hash";

export type FolderRainbowScope =
  | "auto-inherit"
  | "level0-inherit"
  | "level1-inherit"
  | "every-level";

export type DropPosition = "before" | "inside" | "after";

export type ActiveNoteHighlightStyle = "glow-badge" | "glow-dot" | "bold-outline";

export interface ColorPalette {
  id: string;
  name: string;
  description: string;
  colors: string[];
}

export const CURRENT_CONFIG_VERSION = 2;

export interface SidebarColorSortSettings {
  // 配置版本（用于平滑迁移历史默认设置）
  configVersion: number;
  // 着色总开关
  enableColors: boolean;
  // 当前配色方案 ID
  paletteId: string;
  // 自定义配色板（用于 paletteId === "custom"）
  customPaletteColors: string[];
  // 额外通过 API 注册的配色方案
  extraPalettes: ColorPalette[];
  // 顶层颜色分配模式：按当前排列顺序 / 按路径哈希稳定绑定
  colorAssignmentMode: ColorAssignmentMode;
  // 文件夹彩虹分色范围：自动识别大板块层并让子文件夹继承父色 / 手动指定层级 / 每层分色
  folderRainbowScope: FolderRainbowScope;
  // 同级文件夹较少时是否自动跨步铺满完整红→紫彩虹光谱
  spreadFullRainbow: boolean;
  // 统一所有彩色文件夹与笔记使用纯白字体（自动控制浅端明度确保白字清晰）
  forceWhiteText: boolean;
  // 是否跳过参考图风格的首项黑色（仅影响内置高饱和彩虹）
  skipLeadingDarkColor: boolean;
  // 子文件夹与笔记的序号渐变方向
  gradientDirection: GradientDirection;
  // 渐变跨度强度（0.35 ~ 0.95）
  gradientIntensity: number;
  // 文件夹圆角像素
  folderBorderRadius: number;
  // 卡片间距像素
  folderGap: number;
  // 文件夹底色不透明度（0.65 ~ 1.0）
  folderOpacity: number;
  // 普通笔记外观风格
  noteStyle: NoteStyleMode;
  // 是否显示左侧层级引导线
  showGuideLines: boolean;
  // 引导线宽度（1 ~ 3 px，作为基准宽度，若开启层级递减则顶层最粗逐层变细）
  guideLineWidth: number;
  // 引导线是否按层级由粗到细递减（主干粗、分支细）
  guideLineTaperByDepth: boolean;
  // 引导线样式
  guideLineStyle: GuideLineStyle;
  // 引导线透明度（0.2 ~ 0.9）
  guideLineOpacity: number;
  // 单文件夹自定义颜色映射（folderPath -> #RRGGBB）
  folderColorOverrides: Record<string, string>;

  // 当前窗口打开的笔记高亮提示
  highlightActiveNote: boolean;
  // 高亮样式：发光描边+“当前”微标签 / 发光描边+亮白圆点 / 纯双层描边
  activeNoteStyle: ActiveNoteHighlightStyle;
  // 是否开启柔和呼吸微光动画
  activeNotePulse: boolean;
  // 是否同步在所属父文件夹显示指示小点并高亮对应引导线
  highlightActiveAncestors: boolean;

  // 拖拽排序开关
  enableCustomSort: boolean;
  // 是否允许文件夹与笔记自由混排（false = 文件夹始终在前，各自排序）
  allowMixFoldersAndFiles: boolean;
  // 自定义顺序表：parentFolderPath (根目录为 "") -> 按顺序排列的子项名称数组（item.name）
  customOrder: Record<string, string[]>;
}

export const DEFAULT_SETTINGS: SidebarColorSortSettings = {
  configVersion: CURRENT_CONFIG_VERSION,
  enableColors: true,
  paletteId: "candy-rainbow",
  customPaletteColors: [
    "#D9234B",
    "#E5637C",
    "#EF8D4B",
    "#EBB368",
    "#3D9E63",
    "#439DB0",
    "#5BB5E5",
    "#4C6FE8"
  ],
  extraPalettes: [],
  colorAssignmentMode: "order",
  folderRainbowScope: "every-level",
  spreadFullRainbow: true,
  forceWhiteText: true,
  skipLeadingDarkColor: false,
  gradientDirection: "dark-to-light",
  gradientIntensity: 0.78,
  folderBorderRadius: 6,
  folderGap: 3,
  folderOpacity: 0.98,
  noteStyle: "card-gradient",
  showGuideLines: true,
  guideLineWidth: 2,
  guideLineTaperByDepth: true,
  guideLineStyle: "solid",
  guideLineOpacity: 0.85,
  folderColorOverrides: {},

  highlightActiveNote: true,
  activeNoteStyle: "glow-badge",
  activeNotePulse: true,
  highlightActiveAncestors: true,

  enableCustomSort: true,
  allowMixFoldersAndFiles: false,
  customOrder: {}
};

export interface SidebarColorSortAPI {
  version: string;
  getSettings(): SidebarColorSortSettings;
  updateSettings(partial: Partial<SidebarColorSortSettings>): Promise<void>;
  listPalettes(): ColorPalette[];
  setPalette(paletteId: string): Promise<void>;
  addCustomPalette(palette: ColorPalette): Promise<void>;
  setFolderColor(folderPath: string, hexColor: string): Promise<void>;
  clearFolderColor(folderPath: string): Promise<void>;
  getFolderOrder(parentPath?: string): string[];
  setFolderOrder(parentPath: string, orderedNames: string[]): Promise<void>;
  resetFolderOrder(parentPath?: string): Promise<void>;
  moveItem(sourcePath: string, targetPath: string, position: DropPosition): Promise<boolean>;
  refresh(): void;
}
