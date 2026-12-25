import { App, TAbstractFile, TFile, TFolder, WorkspaceLeaf } from "obsidian";
import {
  computeFolderTone,
  computeNoteTone,
  getActivePaletteColors,
  hashString,
  hexToRgb,
  rgbaString,
  rgbToHsl
} from "./palettes";
import { SidebarColorSortSettings } from "./types";

interface FileExplorerLikeView {
  containerEl: HTMLElement;
  fileItems?: Record<string, { el?: HTMLElement; selfEl?: HTMLElement }>;
}

function findNearestPaletteIndex(paletteColors: string[], hex: string): number {
  const target = hexToRgb(hex);
  let bestIdx = 0;
  let bestDist = Number.POSITIVE_INFINITY;
  for (let i = 0; i < paletteColors.length; i++) {
    const c = hexToRgb(paletteColors[i]);
    const dr = c.r - target.r;
    const dg = c.g - target.g;
    const db = c.b - target.b;
    const dist = dr * dr + dg * dg + db * db;
    if (dist < bestDist) {
      bestDist = dist;
      bestIdx = i;
    }
  }
  return bestIdx;
}

/**
 * 在色盘中为同级文件夹取色：
 * 1. 当为子级文件夹（传入 parentHex）时，自动跳过首项无彩色炭黑，并避开与父文件夹撞色；
 * 2. 当开启 spreadFullRainbow 时：
 *    - 只有 1 个子文件夹：沿彩虹色盘跨步前移取色，避免与父文件夹同色；
 *    - 有 2 个同级文件夹：拉开冷暖彩虹反差（如红+蓝 / 橙+蓝 / 红+绿），避免两个挤在相近粉红；
 *    - 有 3 ~ len-1 个同级文件夹：在完整彩虹光谱中均匀跨步铺满红→橙→黄→绿→青→蓝→紫！
 */
export function pickPaletteColorForSibling(
  paletteColors: string[],
  siblingIndex: number,
  siblingCount: number,
  folderPath: string,
  mode: "order" | "hash",
  spreadFullRainbow: boolean,
  parentHex?: string
): string {
  if (paletteColors.length === 0) return "#E0314B";

  // 子级文件夹自动跳过首位纯黑/无彩色（如高饱和彩虹的炭黑首项），保证子级呈现明快彩虹
  const effectivePalette =
    parentHex && paletteColors.length > 2 && rgbToHsl(hexToRgb(paletteColors[0])).s < 10
      ? paletteColors.slice(1)
      : paletteColors;

  const len = effectivePalette.length;
  const parentIdx = parentHex ? findNearestPaletteIndex(effectivePalette, parentHex) : -1;

  if (mode === "hash") {
    let idx = hashString(folderPath) % len;
    if (parentIdx >= 0 && len > 2 && idx === parentIdx) {
      idx = (idx + Math.max(2, Math.floor(len / 4))) % len;
    }
    return effectivePalette[idx];
  }

  if (siblingCount <= 1) {
    if (parentIdx >= 0 && len > 2) {
      const step = Math.max(2, Math.round(len / 3));
      return effectivePalette[(parentIdx + step) % len];
    }
    return effectivePalette[0];
  }

  if (siblingCount === 2 && spreadFullRainbow && len >= 4) {
    let idxA = 0;
    let idxB = Math.round((len - 1) * 0.67);
    if (parentIdx >= 0) {
      if (parentIdx <= 1) {
        idxA = Math.min(len - 2, Math.max(2, Math.round((len - 1) * 0.22)));
        idxB = Math.round((len - 1) * 0.72);
      } else if (Math.abs(parentIdx - idxB) <= 1) {
        idxA = 0;
        idxB = Math.round((len - 1) * 0.46);
      }
    }
    return effectivePalette[siblingIndex === 0 ? idxA : idxB];
  }

  if (spreadFullRainbow && siblingCount >= 3 && siblingCount < len) {
    // 若父文件夹恰好是首色（红），子文件夹顺延两格从珊瑚橙起排到玫紫，形成连贯瀑布彩虹
    const startIdx = parentIdx === 0 && len >= 6 ? 2 : 0;
    const endIdx = len - 1;
    const mappedIdx =
      startIdx + Math.round((siblingIndex / (siblingCount - 1)) * (endIdx - startIdx));
    return effectivePalette[Math.max(0, Math.min(len - 1, mappedIdx))];
  }

  const startIdx = parentIdx === 0 && len > 2 ? 2 : 0;
  return effectivePalette[(startIdx + siblingIndex) % len];
}

/**
 * 侧边栏着色与层级引导线引擎：
 * 直接基于真实文件路径与排序位置写入精确 CSS 变量，不依赖易闪烁的 :nth-child。
 */
export class SidebarColorizer {
  private app: App;
  private getSettings: () => SidebarColorSortSettings;
  private getSortedChildren: (folder: TFolder) => TAbstractFile[];
  private observers: Map<HTMLElement, MutationObserver> = new Map();
  private rafId: number | null = null;

  constructor(
    app: App,
    getSettings: () => SidebarColorSortSettings,
    getSortedChildren: (folder: TFolder) => TAbstractFile[]
  ) {
    this.app = app;
    this.getSettings = getSettings;
    this.getSortedChildren = getSortedChildren;
  }

  public start(): void {
    this.attachObservers();
    this.scheduleRefresh();
  }

  public stop(): void {
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.detachObservers();
    this.clearAllStyles();
  }

  public attachObservers(): void {
    const containers = this.getFileExplorerContainers();
    const activeSet = new Set(containers);

    for (const [el, obs] of this.observers.entries()) {
      if (!activeSet.has(el)) {
        obs.disconnect();
        this.observers.delete(el);
      }
    }

    for (const container of containers) {
      if (this.observers.has(container)) continue;
      const obs = new MutationObserver(() => {
        this.scheduleRefresh();
      });
      obs.observe(container, {
        childList: true,
        subtree: true
      });
      this.observers.set(container, obs);
    }
  }

  private detachObservers(): void {
    for (const obs of this.observers.values()) {
      obs.disconnect();
    }
    this.observers.clear();
  }

  public scheduleRefresh(): void {
    if (this.rafId !== null) return;
    this.rafId = window.requestAnimationFrame(() => {
      this.rafId = null;
      this.applyNow();
    });
  }

  public applyNow(): void {
    const settings = this.getSettings();
    const body = document.body;

    body.toggleClass("scs-enabled", settings.enableColors);
    body.toggleClass("scs-guides-on", settings.enableColors && settings.showGuideLines);
    body.toggleClass(
      "scs-guides-taper",
      settings.enableColors && settings.showGuideLines && settings.guideLineTaperByDepth
    );
    body.toggleClass("scs-white-text", settings.enableColors && settings.forceWhiteText);
    body.toggleClass("scs-active-highlight", settings.highlightActiveNote);
    body.toggleClass(
      "scs-active-pulse",
      settings.highlightActiveNote && settings.activeNotePulse
    );
    body.toggleClass(
      "scs-active-ancestors",
      settings.highlightActiveNote && settings.highlightActiveAncestors
    );
    body.setAttribute("data-scs-note-style", settings.noteStyle);
    body.setAttribute("data-scs-guide-style", settings.guideLineStyle);
    body.setAttribute("data-scs-active-style", settings.activeNoteStyle);

    body.style.setProperty("--scs-folder-radius", `${settings.folderBorderRadius}px`);
    body.style.setProperty("--scs-folder-gap", `${settings.folderGap}px`);
    body.style.setProperty("--scs-guide-width", `${settings.guideLineWidth}px`);
    body.style.setProperty("--scs-guide-style", settings.guideLineStyle);

    // 即使关闭彩色主题，也依然支持“当前打开笔记高亮提示”独立生效
    if (!settings.enableColors) {
      this.clearItemAttributes();
      if (settings.highlightActiveNote) {
        this.attachObservers();
        this.applyActiveHighlightOnly();
      }
      return;
    }

    this.attachObservers();

    const isDarkTheme = body.classList.contains("theme-dark");
    const paletteColors = getActivePaletteColors(settings);

    const rootFolder = this.app.vault.getRoot();
    const sortedRootItems = this.getSortedChildren(rootFolder);
    const topFolders = sortedRootItems.filter(
      (item): item is TFolder => item instanceof TFolder
    );

    // 决定哪些层级作为彩虹分色层：
    // every-level（默认）：顶层及每一级子文件夹全部启用彩虹分色；
    // level1-inherit：前两级（depth 0 和 1）分彩虹，第 3 层及更深保留父色；
    // level0-inherit：仅第 1 层（depth 0）分彩虹，所有子文件夹保留父色；
    // auto-inherit：若根目录只有 1~2 个总容器，则前两级分彩虹，否则仅第 1 层分彩虹。
    const isFolderRainbowLayer = (d: number): boolean => {
      switch (settings.folderRainbowScope) {
        case "every-level":
          return true;
        case "level0-inherit":
          return d === 0;
        case "level1-inherit":
          return d <= 1;
        case "auto-inherit":
        default:
          return topFolders.length <= 2 ? d <= 1 : d === 0;
      }
    };

    const folderStyleMap = new Map<
      string,
      {
        bgCss: string;
        fgCss: string;
        accentCss: string;
        guideCss: string;
        guideGradientCss: string;
        subtleBgCss: string;
        isDarkBg: boolean;
        depth: number;
      }
    >();

    const fileStyleMap = new Map<
      string,
      {
        bgCss: string;
        fgCss: string;
        accentCss: string;
        guideCss: string;
        hoverBgCss: string;
        subtleGradCss: string;
        isDarkBg: boolean;
        depth: number;
      }
    >();

    const walkFolder = (
      folder: TFolder,
      rootIndex: number,
      inheritedBaseHex: string,
      depth: number,
      siblingIndex: number,
      siblingCount: number
    ) => {
      const selfOverride = settings.folderColorOverrides[folder.path];

      // 颜色归属逻辑：
      // 1. 若有右键单文件夹覆盖色，优先使用覆盖色；
      // 2. 处于彩虹分色层（默认每一级均开启）或顶层目录：按同级彩虹序取色，并自动避开与父目录撞色；
      // 3. 若用户切换为“子文件夹保留父色”模式：超出分色层后继承上一个父文件夹的颜色。
      let effectiveBaseHex: string;
      if (selfOverride) {
        effectiveBaseHex = selfOverride;
      } else if (isFolderRainbowLayer(depth) || depth === 0) {
        effectiveBaseHex = pickPaletteColorForSibling(
          paletteColors,
          siblingIndex,
          siblingCount,
          folder.path,
          settings.colorAssignmentMode,
          settings.spreadFullRainbow,
          depth > 0 ? inheritedBaseHex : undefined
        );
      } else {
        effectiveBaseHex = inheritedBaseHex;
      }

      // 按层级逐级降低引导线透明度（一级主干最粗最醒目，深层分支更轻盈）
      const depthGuideAlphaFactor =
        depth === 0 ? 1.0 : depth === 1 ? 0.88 : depth === 2 ? 0.72 : 0.56;
      const effectiveGuideOpacity = Math.max(
        0.24,
        Math.min(0.95, settings.guideLineOpacity * depthGuideAlphaFactor)
      );

      // 文件夹统一使用饱满主色（大文件夹与其下小文件夹保留一模一样的家族主色，不再跳跃变色）
      const tone = computeFolderTone({
        baseHex: effectiveBaseHex,
        rootIndex,
        depth: 0,
        siblingIndex,
        siblingCount,
        direction: "flat",
        intensity: settings.gradientIntensity,
        opacity: settings.folderOpacity,
        guideOpacity: effectiveGuideOpacity,
        isDarkTheme,
        forceWhiteText: settings.forceWhiteText
      });

      // 先算出直接子文件夹的颜色序列，供“主干彩虹渐变引导线”使用
      const children = this.getSortedChildren(folder);
      const childFolders = children.filter(
        (c): c is TFolder => c instanceof TFolder
      );
      const childFiles = children.filter((c): c is TFile => c instanceof TFile);

      // 计算本层引导线的彩色渐变：
      // 1. 若它的下一层恰好是彩虹分色层且有 >=2 个子文件夹（例如 100-Gemini 展开出 00~07），主干引导线自动呈现彩虹渐变！
      // 2. 否则（具体大板块及其内部所有小文件夹），引导线统一跟随当前主色，由深到浅呼应内部笔记！
      let guideGradientCss: string;
      const guideAlpha = Math.max(
        0.42,
        Math.min(0.95, settings.guideLineOpacity * (depth === 0 ? 1.0 : depth === 1 ? 0.9 : 0.78))
      );

      if (isFolderRainbowLayer(depth + 1) && childFolders.length >= 2) {
        const stops = childFolders.map((sub, subIdx) => {
          const subHex =
            settings.folderColorOverrides[sub.path] ??
            pickPaletteColorForSibling(
              paletteColors,
              subIdx,
              childFolders.length,
              sub.path,
              settings.colorAssignmentMode,
              settings.spreadFullRainbow,
              effectiveBaseHex
            );
          return rgbaString(hexToRgb(subHex), guideAlpha);
        });
        if (childFiles.length > 0) {
          stops.push(
            rgbaString(hexToRgb(tone.accentCss), Math.max(0.28, guideAlpha * 0.55))
          );
        }
        guideGradientCss = `linear-gradient(180deg, ${stops.join(", ")})`;
      } else if (isFolderRainbowLayer(depth + 1) && childFolders.length === 1) {
        const sub = childFolders[0];
        const subHex =
          settings.folderColorOverrides[sub.path] ??
          pickPaletteColorForSibling(
            paletteColors,
            0,
            1,
            sub.path,
            settings.colorAssignmentMode,
            settings.spreadFullRainbow,
            effectiveBaseHex
          );
        const topColor = rgbaString(hexToRgb(subHex), guideAlpha);
        const bottomColor = rgbaString(
          hexToRgb(childFiles.length > 0 ? tone.accentCss : subHex),
          Math.max(0.26, guideAlpha * 0.45)
        );
        guideGradientCss = `linear-gradient(180deg, ${topColor} 0%, ${bottomColor} 100%)`;
      } else {
        const strongColor = rgbaString(hexToRgb(tone.accentCss), guideAlpha);
        const softColor = rgbaString(
          hexToRgb(tone.accentCss),
          Math.max(0.22, guideAlpha * 0.35)
        );
        guideGradientCss =
          settings.gradientDirection === "light-to-dark"
            ? `linear-gradient(180deg, ${softColor} 0%, ${strongColor} 100%)`
            : `linear-gradient(180deg, ${strongColor} 0%, ${softColor} 100%)`;
      }

      folderStyleMap.set(folder.path, {
        bgCss: tone.bgCss,
        fgCss: tone.fgCss,
        accentCss: tone.accentCss,
        guideCss: rgbaString(hexToRgb(tone.accentCss), guideAlpha),
        guideGradientCss,
        subtleBgCss: tone.subtleBgCss,
        isDarkBg: tone.isDarkBg,
        depth
      });

      childFolders.forEach((subFolder, subIdx) => {
        walkFolder(
          subFolder,
          rootIndex,
          effectiveBaseHex,
          depth + 1,
          subIdx,
          childFolders.length
        );
      });

      // 文件夹下的每一篇笔记：继承当前直属文件夹的彩虹主色，按笔记顺序由深到浅渐变，统一纯白字！
      childFiles.forEach((file, fileIdx) => {
        const noteTone = computeNoteTone({
          baseHex: effectiveBaseHex,
          rootIndex,
          noteIndex: fileIdx,
          noteCount: childFiles.length,
          direction: settings.gradientDirection,
          intensity: settings.gradientIntensity,
          opacity: settings.folderOpacity,
          guideOpacity: effectiveGuideOpacity,
          isDarkTheme,
          forceWhiteText: settings.forceWhiteText
        });

        fileStyleMap.set(file.path, {
          bgCss: noteTone.bgCss,
          fgCss: noteTone.fgCss,
          accentCss: noteTone.accentCss,
          guideCss: noteTone.guideCss,
          hoverBgCss: noteTone.hoverBgCss,
          subtleGradCss: noteTone.subtleBgCss,
          isDarkBg: noteTone.isDarkBg,
          depth: depth + 1
        });
      });
    };

    topFolders.forEach((folder, idx) => {
      const topHex = pickPaletteColorForSibling(
        paletteColors,
        idx,
        topFolders.length,
        folder.path,
        settings.colorAssignmentMode,
        settings.spreadFullRainbow
      );
      walkFolder(folder, idx, topHex, 0, idx, topFolders.length);
    });

    // 根目录下的散落笔记
    const rootFiles = sortedRootItems.filter((item): item is TFile => item instanceof TFile);
    const neutralRgb = hexToRgb("#8892A0");
    rootFiles.forEach((file) => {
      fileStyleMap.set(file.path, {
        bgCss: "transparent",
        fgCss: "var(--nav-item-color)",
        accentCss: "#8892A0",
        guideCss: rgbaString(neutralRgb, settings.guideLineOpacity * 0.6),
        hoverBgCss: rgbaString(neutralRgb, isDarkTheme ? 0.14 : 0.08),
        subtleGradCss: "transparent",
        isDarkBg: isDarkTheme,
        depth: 0
      });
    });

    const { activeFilePath, openFilePaths, activeAncestorPaths } =
      this.getActiveWindowFileInfo();

    const containers = this.getFileExplorerContainers();
    for (const container of containers) {
      const folderTitles = container.querySelectorAll<HTMLElement>(".nav-folder-title[data-path]");
      folderTitles.forEach((titleEl) => {
        const folderPath = titleEl.getAttribute("data-path");
        if (!folderPath) return;
        const style = folderStyleMap.get(folderPath);
        const folderWrapper = titleEl.closest<HTMLElement>(".nav-folder, .tree-item");
        const containsActive =
          settings.highlightActiveNote &&
          settings.highlightActiveAncestors &&
          activeAncestorPaths.has(folderPath);

        if (containsActive) {
          titleEl.setAttribute("data-scs-contains-active", "true");
          if (folderWrapper) folderWrapper.setAttribute("data-scs-contains-active", "true");
        } else {
          titleEl.removeAttribute("data-scs-contains-active");
          if (folderWrapper) folderWrapper.removeAttribute("data-scs-contains-active");
        }

        if (!style) {
          titleEl.removeAttribute("data-scs-colored");
          if (folderWrapper) folderWrapper.removeAttribute("data-scs-depth");
          return;
        }

        titleEl.setAttribute("data-scs-colored", "true");
        titleEl.setAttribute("data-scs-dark-bg", style.isDarkBg ? "true" : "false");
        titleEl.setAttribute("data-scs-depth", String(style.depth));
        titleEl.style.setProperty("--scs-bg", style.bgCss);
        titleEl.style.setProperty("--scs-fg", style.fgCss);
        titleEl.style.setProperty("--scs-accent", style.accentCss);

        if (folderWrapper) {
          folderWrapper.setAttribute("data-scs-depth", String(style.depth));
          folderWrapper.setAttribute("data-scs-dark-bg", style.isDarkBg ? "true" : "false");
          folderWrapper.style.setProperty("--scs-guide", style.guideCss);
          folderWrapper.style.setProperty("--scs-guide-gradient", style.guideGradientCss);
          folderWrapper.style.setProperty("--scs-accent", style.accentCss);
          folderWrapper.style.setProperty("--scs-block-bg", style.bgCss);
          folderWrapper.style.setProperty("--scs-block-fg", style.fgCss);
          folderWrapper.style.setProperty("--nav-indentation-guide-color", style.guideCss);
        }
      });

      const fileTitles = container.querySelectorAll<HTMLElement>(".nav-file-title[data-path]");
      fileTitles.forEach((fileEl) => {
        const filePath = fileEl.getAttribute("data-path");
        if (!filePath) return;

        const isActive =
          settings.highlightActiveNote &&
          activeFilePath !== null &&
          filePath === activeFilePath;
        const isOtherOpen =
          settings.highlightActiveNote &&
          !isActive &&
          openFilePaths.has(filePath);

        if (isActive) {
          fileEl.setAttribute("data-scs-active", "true");
        } else {
          fileEl.removeAttribute("data-scs-active");
        }

        if (isOtherOpen) {
          fileEl.setAttribute("data-scs-open", "true");
        } else {
          fileEl.removeAttribute("data-scs-open");
        }

        const style = fileStyleMap.get(filePath);
        if (!style) {
          fileEl.removeAttribute("data-scs-file");
          return;
        }
        fileEl.setAttribute("data-scs-file", "true");
        fileEl.setAttribute("data-scs-depth", String(style.depth));
        fileEl.setAttribute("data-scs-dark-bg", style.isDarkBg ? "true" : "false");
        fileEl.style.setProperty("--scs-file-bg", style.bgCss);
        fileEl.style.setProperty("--scs-file-fg", style.fgCss);
        fileEl.style.setProperty("--scs-accent", style.accentCss);
        fileEl.style.setProperty("--scs-guide", style.guideCss);
        fileEl.style.setProperty("--scs-file-hover", style.hoverBgCss);
        fileEl.style.setProperty("--scs-file-grad", style.subtleGradCss);
      });
    }
  }

  /**
   * 采集当前激活窗口正在打开的笔记路径、其他已打开分屏标签页路径，以及所有祖先文件夹路径
   */
  private getActiveWindowFileInfo(): {
    activeFilePath: string | null;
    openFilePaths: Set<string>;
    activeAncestorPaths: Set<string>;
  } {
    const activeFile = this.app.workspace.getActiveFile();
    const activeFilePath = activeFile?.path ?? null;

    const openFilePaths = new Set<string>();
    this.app.workspace.iterateAllLeaves((leaf) => {
      const viewFile = (leaf.view as unknown as { file?: TFile })?.file;
      if (viewFile?.path) {
        openFilePaths.add(viewFile.path);
      }
    });

    const activeAncestorPaths = new Set<string>();
    if (activeFile?.parent) {
      let cur: TFolder | null = activeFile.parent;
      while (cur && cur.path) {
        activeAncestorPaths.add(cur.path);
        cur = cur.parent;
      }
    }

    return { activeFilePath, openFilePaths, activeAncestorPaths };
  }

  private applyActiveHighlightOnly(): void {
    const settings = this.getSettings();
    const { activeFilePath, openFilePaths, activeAncestorPaths } =
      this.getActiveWindowFileInfo();
    const containers = this.getFileExplorerContainers();
    for (const container of containers) {
      container.querySelectorAll<HTMLElement>(".nav-folder-title[data-path]").forEach((titleEl) => {
        const folderPath = titleEl.getAttribute("data-path");
        const folderWrapper = titleEl.closest<HTMLElement>(".nav-folder, .tree-item");
        const contains =
          Boolean(folderPath) &&
          settings.highlightActiveAncestors &&
          activeAncestorPaths.has(folderPath!);
        if (contains) {
          titleEl.setAttribute("data-scs-contains-active", "true");
          if (folderWrapper) folderWrapper.setAttribute("data-scs-contains-active", "true");
        } else {
          titleEl.removeAttribute("data-scs-contains-active");
          if (folderWrapper) folderWrapper.removeAttribute("data-scs-contains-active");
        }
      });
      container.querySelectorAll<HTMLElement>(".nav-file-title[data-path]").forEach((fileEl) => {
        const filePath = fileEl.getAttribute("data-path");
        const isActive = Boolean(filePath) && filePath === activeFilePath;
        const isOtherOpen = Boolean(filePath) && !isActive && openFilePaths.has(filePath!);
        if (isActive) fileEl.setAttribute("data-scs-active", "true");
        else fileEl.removeAttribute("data-scs-active");
        if (isOtherOpen) fileEl.setAttribute("data-scs-open", "true");
        else fileEl.removeAttribute("data-scs-open");
      });
    }
  }

  private getFileExplorerContainers(): HTMLElement[] {
    const leaves: WorkspaceLeaf[] = this.app.workspace.getLeavesOfType("file-explorer");
    const result: HTMLElement[] = [];
    for (const leaf of leaves) {
      const view = leaf.view as unknown as FileExplorerLikeView;
      const filesContainer = view?.containerEl?.querySelector<HTMLElement>(".nav-files-container");
      if (filesContainer) {
        result.push(filesContainer);
      }
    }
    return result;
  }

  private clearItemAttributes(): void {
    const containers = this.getFileExplorerContainers();
    for (const container of containers) {
      container.querySelectorAll<HTMLElement>("[data-scs-colored]").forEach((el) => {
        el.removeAttribute("data-scs-colored");
        el.removeAttribute("data-scs-dark-bg");
        el.removeAttribute("data-scs-depth");
        el.style.removeProperty("--scs-bg");
        el.style.removeProperty("--scs-fg");
        el.style.removeProperty("--scs-accent");
      });
      container.querySelectorAll<HTMLElement>("[data-scs-depth]").forEach((el) => {
        el.removeAttribute("data-scs-depth");
        el.removeAttribute("data-scs-dark-bg");
        el.style.removeProperty("--scs-guide");
        el.style.removeProperty("--scs-guide-gradient");
        el.style.removeProperty("--scs-accent");
        el.style.removeProperty("--scs-block-bg");
        el.style.removeProperty("--scs-block-fg");
        el.style.removeProperty("--nav-indentation-guide-color");
      });
      container.querySelectorAll<HTMLElement>("[data-scs-file]").forEach((el) => {
        el.removeAttribute("data-scs-file");
        el.removeAttribute("data-scs-depth");
        el.removeAttribute("data-scs-dark-bg");
        el.style.removeProperty("--scs-file-bg");
        el.style.removeProperty("--scs-file-fg");
        el.style.removeProperty("--scs-accent");
        el.style.removeProperty("--scs-guide");
        el.style.removeProperty("--scs-file-hover");
        el.style.removeProperty("--scs-file-grad");
      });
      container.querySelectorAll<HTMLElement>("[data-scs-active], [data-scs-open], [data-scs-contains-active]").forEach((el) => {
        el.removeAttribute("data-scs-active");
        el.removeAttribute("data-scs-open");
        el.removeAttribute("data-scs-contains-active");
      });
      container.querySelectorAll<SVGSVGElement>("svg.scs-flow-svg").forEach((svg) => {
        svg.remove();
      });
    }
  }

  private clearAllStyles(): void {
    const body = document.body;
    body.removeClass("scs-enabled");
    body.removeClass("scs-guides-on");
    body.removeClass("scs-guides-taper");
    body.removeClass("scs-white-text");
    body.removeClass("scs-active-highlight");
    body.removeClass("scs-active-pulse");
    body.removeClass("scs-active-ancestors");
    body.removeAttribute("data-scs-note-style");
    body.removeAttribute("data-scs-guide-style");
    body.removeAttribute("data-scs-active-style");
    body.removeAttribute("data-scs-flow-style");
    body.style.removeProperty("--scs-flow-conic");
    body.style.removeProperty("--scs-flow-linear");
    body.style.removeProperty("--scs-flow-glow");
    body.style.removeProperty("--scs-flow-spin-duration");
    body.style.removeProperty("--scs-flow-sweep-duration");
    body.style.removeProperty("--scs-flow-border");
    body.style.removeProperty("--scs-folder-radius");
    body.style.removeProperty("--scs-folder-gap");
    body.style.removeProperty("--scs-guide-width");
    body.style.removeProperty("--scs-guide-style");
    this.clearItemAttributes();
  }
}
