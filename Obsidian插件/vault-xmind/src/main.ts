import {
  App,
  MarkdownView,
  Notice,
  Plugin,
  PluginSettingTab,
  Setting,
  TAbstractFile,
  TFile,
  TFolder,
  WorkspaceLeaf
} from "obsidian";
import { getParentPath, openNoteFromMindMap } from "./fileOps";
import { DEFAULT_SETTINGS, FilterMode, LayoutMode, VaultXMindSettings } from "./types";
import { VIEW_TYPE_VAULT_XMIND, VaultXMindView } from "./view";

export default class VaultXMindPlugin extends Plugin {
  settings: VaultXMindSettings = { ...DEFAULT_SETTINGS };
  private lastMarkdownLeaf: WorkspaceLeaf | null = null;
  private hotReloadWatcher: { close: () => void } | null = null;
  private hotReloadTimer: number | null = null;
  private isReloading = false;

  async onload(): Promise<void> {
    await this.loadSettings();

    this.registerView(VIEW_TYPE_VAULT_XMIND, (leaf) => new VaultXMindView(leaf, this));

    // 跟踪用户最近编辑/浏览的 Markdown 笔记标签页，便于 Esc 秒切回
    this.registerEvent(
      this.app.workspace.on("active-leaf-change", (leaf) => {
        if (leaf && leaf.view instanceof MarkdownView) {
          this.lastMarkdownLeaf = leaf;
        }
      })
    );

    // 同步维护文件/文件夹重命名与移动后的自定义排序表
    this.registerEvent(
      this.app.vault.on("rename", (file: TAbstractFile, oldPath: string) => {
        void this.syncCustomOrderOnRename(file, oldPath);
      })
    );

    // 全局 Esc 监听（捕获阶段，确保实时预览/阅读模式/导图均 100% 灵敏响应）
    this.registerDomEvent(
      window,
      "keydown",
      (e: KeyboardEvent) => {
        if (!this.settings.escToggleFocus) return;
        if (e.key !== "Escape" || e.isComposing || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) {
          return;
        }

        // 若存在弹窗、命令面板、右键菜单、自动补全或页内搜索栏，优先让 Obsidian 原生关闭它们
        if (this.hasBlockingObsidianOverlay()) return;

        const activeView = this.app.workspace.getActiveViewOfType(MarkdownView);
        const activeMindMap = this.app.workspace.getActiveViewOfType(VaultXMindView);

        // 场景 1：当前在 Markdown 笔记中 → 返回已打开的 Vault XMind 导图
        if (activeView && !activeMindMap) {
          const mindMapLeaves = this.app.workspace.getLeavesOfType(VIEW_TYPE_VAULT_XMIND);
          if (mindMapLeaves.length === 0) return;

          // 如果当前焦点在非正文输入框（如属性输入框、页内搜索等），不抢占
          const activeEl = document.activeElement as HTMLElement | null;
          if (activeEl && (activeEl.tagName === "INPUT" || activeEl.tagName === "TEXTAREA")) {
            return;
          }
          // 如果文档内有选中文本，优先让用户按 Esc 取消选区，再按一次切回导图
          const selection = window.getSelection();
          if (selection && !selection.isCollapsed && selection.toString().length > 0) {
            return;
          }

          e.preventDefault();
          e.stopPropagation();
          this.lastMarkdownLeaf = activeView.leaf;
          const currentFilePath = activeView.file?.path ?? null;
          this.focusMindMapLeaf(mindMapLeaves[0], currentFilePath);
          return;
        }

        // 场景 2：当前在 Vault XMind 导图内 → 若无输入框/剪切待取消，切回刚才的笔记
        if (activeMindMap) {
          if (activeMindMap.hasActiveInputOrOverlay()) {
            // 交给导图内部的输入框/搜索框自行取消
            return;
          }
          e.preventDefault();
          e.stopPropagation();
          if (activeMindMap.tryConsumeEscapeInternally()) {
            return;
          }
          void this.focusNoteFromMindMap(activeMindMap.getSelectedFile(), activeMindMap.leaf);
        }
      },
      { capture: true }
    );

    // 左侧功能栏图标：一键打开 Vault XMind
    this.addRibbonIcon("git-fork", "打开文件思维导图 (Vault XMind)", () => {
      void this.activateView(this.settings.lastRootPath || "");
    });

    // 命令面板命令
    this.addCommand({
      id: "open-vault-xmind",
      name: "打开文件思维导图（整个笔记库）",
      callback: () => void this.activateView("")
    });

    this.addCommand({
      id: "open-current-folder-xmind",
      name: "以思维导图打开当前笔记所在文件夹",
      callback: () => {
        const activeFile = this.app.workspace.getActiveFile();
        const folderPath = activeFile?.parent?.path ?? "";
        void this.activateView(folderPath === "/" ? "" : folderPath);
      }
    });

    this.addCommand({
      id: "toggle-mindmap-note-focus",
      name: "在思维导图与笔记之间切换焦点",
      callback: () => void this.toggleBetweenMindMapAndNote()
    });

    this.addCommand({
      id: "reload-vault-xmind-plugin",
      name: "一键热重载 Vault XMind 插件",
      callback: () => void this.reloadSelfPlugin()
    });

    this.addCommand({
      id: "collapse-all-mindmap",
      name: "一键收起导图全部子目录",
      callback: () => {
        const view = this.app.workspace.getActiveViewOfType(VaultXMindView);
        if (view) view.collapseToFirstLevel();
      }
    });

    this.addCommand({
      id: "expand-all-mindmap",
      name: "一键展开导图全部目录",
      callback: () => {
        const view = this.app.workspace.getActiveViewOfType(VaultXMindView);
        if (view) view.expandAllVisibleFolders();
      }
    });

    // 左侧文件列表右键菜单：右键任意文件夹直接以思维导图打开
    this.registerEvent(
      this.app.workspace.on("file-menu", (menu, file: TAbstractFile) => {
        if (file instanceof TFolder) {
          menu.addItem((item) => {
            item
              .setTitle("以 XMind 思维导图打开")
              .setIcon("git-fork")
              .onClick(() => {
                const targetPath = file.path === "/" ? "" : file.path;
                void this.activateView(targetPath);
              });
          });
        }
      })
    );

    this.addSettingTab(new VaultXMindSettingTab(this.app, this));
    this.syncHotReloadWatcher();
  }

  onunload(): void {
    this.stopHotReloadWatcher();
  }

  public syncHotReloadWatcher(): void {
    this.stopHotReloadWatcher();
    if (!this.settings.autoHotReload) return;

    try {
      const nodeRequire = (window as unknown as { require?: (mod: string) => unknown }).require;
      if (!nodeRequire) return;
      const fs = nodeRequire("fs") as typeof import("fs");
      const path = nodeRequire("path") as typeof import("path");
      const adapter = this.app.vault.adapter as unknown as { getBasePath?: () => string };
      const basePath = adapter?.getBasePath?.();
      if (!basePath || !this.manifest.dir) return;

      const pluginAbsDir = path.join(basePath, this.manifest.dir);
      const mainJsPath = path.join(pluginAbsDir, "main.js");
      const stylesCssPath = path.join(pluginAbsDir, "styles.css");
      if (!fs.existsSync(mainJsPath)) return;

      const getLatestMtime = () => {
        const m1 = fs.existsSync(mainJsPath) ? fs.statSync(mainJsPath).mtimeMs : 0;
        const m2 = fs.existsSync(stylesCssPath) ? fs.statSync(stylesCssPath).mtimeMs : 0;
        return Math.max(m1, m2);
      };
      const initialMtime = getLatestMtime();

      this.hotReloadWatcher = fs.watch(pluginAbsDir, (_eventType, filename) => {
        if (!filename || (filename !== "main.js" && filename !== "styles.css")) return;
        if (this.isReloading) return;

        if (this.hotReloadTimer !== null) {
          window.clearTimeout(this.hotReloadTimer);
        }
        this.hotReloadTimer = window.setTimeout(() => {
          this.hotReloadTimer = null;
          try {
            if (!fs.existsSync(mainJsPath)) return;
            const mainStat = fs.statSync(mainJsPath);
            if (mainStat.size > 100 && getLatestMtime() > initialMtime + 300) {
              void this.reloadSelfPlugin(true);
            }
          } catch {
            // 忽略文件写入瞬间的读取竞争
          }
        }, 450);
      });
    } catch {
      // 非桌面端或受限环境静默跳过
    }
  }

  private stopHotReloadWatcher(): void {
    if (this.hotReloadTimer !== null) {
      window.clearTimeout(this.hotReloadTimer);
      this.hotReloadTimer = null;
    }
    if (this.hotReloadWatcher) {
      try {
        this.hotReloadWatcher.close();
      } catch {
        // ignore
      }
      this.hotReloadWatcher = null;
    }
  }

  public async reloadSelfPlugin(isAuto = false): Promise<void> {
    if (this.isReloading) return;
    this.isReloading = true;
    this.stopHotReloadWatcher();

    const appAny = this.app as unknown as {
      plugins?: {
        disablePlugin: (id: string) => Promise<void>;
        enablePlugin: (id: string) => Promise<void>;
        plugins?: Record<string, { activateView?: (rootPath: string) => Promise<void> }>;
      };
    };

    const plugins = appAny.plugins;
    if (!plugins) {
      this.isReloading = false;
      new Notice("当前环境不支持一键重载，请在插件设置中手动开关");
      return;
    }

    const pluginId = this.manifest.id;
    const savedRootPath = this.settings.lastRootPath || "";
    const hadViewOpen = this.app.workspace.getLeavesOfType(VIEW_TYPE_VAULT_XMIND).length > 0;

    try {
      await plugins.disablePlugin(pluginId);
      await plugins.enablePlugin(pluginId);

      if (hadViewOpen) {
        const nextInstance = plugins.plugins?.[pluginId];
        if (nextInstance?.activateView) {
          await nextInstance.activateView(savedRootPath);
        }
      }
      new Notice(isAuto ? "Vault XMind 已检测到更新并自动重载" : "Vault XMind 已热重载完成");
    } catch (err) {
      console.error("[Vault XMind] reloadSelfPlugin error:", err);
      new Notice(`热重载失败：${String(err)}`);
    } finally {
      this.isReloading = false;
    }
  }

  async loadSettings(): Promise<void> {
    const saved = await this.loadData();
    this.settings = Object.assign({}, DEFAULT_SETTINGS, saved);
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
  }

  private async syncCustomOrderOnRename(file: TAbstractFile, oldPath: string): Promise<void> {
    const orderMap = this.settings.customOrder;
    if (!orderMap || Object.keys(orderMap).length === 0) return;

    const oldParent = getParentPath(oldPath);
    const oldName = oldPath.split("/").pop() || "";
    const newParent = getParentPath(file.path);
    const newName = file.name;

    let changed = false;

    // 1) 更新旧父目录数组中的文件名（原地改名则原位替换，跨目录移动则移除）
    if (orderMap[oldParent]) {
      const idx = orderMap[oldParent].indexOf(oldName);
      if (idx !== -1) {
        if (oldParent === newParent) {
          orderMap[oldParent][idx] = newName;
        } else {
          orderMap[oldParent].splice(idx, 1);
        }
        changed = true;
      }
    }

    // 2) 如果是文件夹被改名或移动，同步迁移它自身和子孙目录的 key 前缀
    if (file instanceof TFolder) {
      const nextMap: Record<string, string[]> = {};
      for (const [k, v] of Object.entries(orderMap)) {
        if (k === oldPath) {
          nextMap[file.path] = v;
          changed = true;
        } else if (k.startsWith(`${oldPath}/`)) {
          nextMap[`${file.path}${k.slice(oldPath.length)}`] = v;
          changed = true;
        } else {
          nextMap[k] = v;
        }
      }
      if (changed) {
        this.settings.customOrder = nextMap;
      }
    }

    if (changed) {
      await this.saveSettings();
    }
  }

  private hasBlockingObsidianOverlay(): boolean {
    const selectors = [
      ".modal-container",
      ".menu",
      ".suggestion-container",
      ".prompt",
      ".document-search-container"
    ];
    for (const sel of selectors) {
      const el = document.querySelector(sel) as HTMLElement | null;
      if (el && el.offsetParent !== null) {
        return true;
      }
    }
    return false;
  }

  private focusMindMapLeaf(leaf: WorkspaceLeaf, activeFilePath?: string | null): void {
    this.app.workspace.setActiveLeaf(leaf, { focus: true });
    this.app.workspace.revealLeaf(leaf);
    if (leaf.view instanceof VaultXMindView) {
      leaf.view.focusFromNote(activeFilePath);
    }
  }

  public async focusNoteFromMindMap(
    fallbackSelectedFile: TFile | null,
    mindMapLeaf: WorkspaceLeaf
  ): Promise<void> {
    const markdownLeaves = this.app.workspace.getLeavesOfType("markdown");

    // 优先回到最近正在编辑的那篇笔记
    let targetLeaf: WorkspaceLeaf | null = null;
    if (this.lastMarkdownLeaf && markdownLeaves.includes(this.lastMarkdownLeaf)) {
      targetLeaf = this.lastMarkdownLeaf;
    } else if (markdownLeaves.length > 0) {
      targetLeaf = markdownLeaves[0];
    }

    if (targetLeaf) {
      this.app.workspace.setActiveLeaf(targetLeaf, { focus: true });
      this.app.workspace.revealLeaf(targetLeaf);
      if (targetLeaf.view instanceof MarkdownView) {
        window.requestAnimationFrame(() => {
          (targetLeaf!.view as MarkdownView).editor?.focus();
        });
      }
      return;
    }

    // 如果当前没有已打开的笔记，但导图正好选中了一篇笔记，顺手分屏打开它
    if (fallbackSelectedFile) {
      await openNoteFromMindMap(
        this.app,
        fallbackSelectedFile,
        mindMapLeaf,
        this.settings.openInSplit
      );
      return;
    }

    new Notice("当前没有已打开的笔记，请先单击一篇笔记打开");
  }

  public async toggleBetweenMindMapAndNote(): Promise<void> {
    const activeMindMap = this.app.workspace.getActiveViewOfType(VaultXMindView);
    if (activeMindMap) {
      await this.focusNoteFromMindMap(null, activeMindMap.leaf);
      return;
    }

    const activeMarkdown = this.app.workspace.getActiveViewOfType(MarkdownView);
    if (activeMarkdown) {
      this.lastMarkdownLeaf = activeMarkdown.leaf;
    }

    const mindMapLeaves = this.app.workspace.getLeavesOfType(VIEW_TYPE_VAULT_XMIND);
    if (mindMapLeaves.length > 0) {
      this.focusMindMapLeaf(mindMapLeaves[0], activeMarkdown?.file?.path ?? null);
    } else {
      await this.activateView(this.settings.lastRootPath || "");
    }
  }

  async activateView(rootPath: string): Promise<void> {
    const { workspace } = this.app;
    const existing = workspace.getLeavesOfType(VIEW_TYPE_VAULT_XMIND);

    let leaf = existing[0];
    if (!leaf) {
      leaf = workspace.getLeaf("tab");
      await leaf.setViewState({
        type: VIEW_TYPE_VAULT_XMIND,
        active: true,
        state: { rootPath }
      });
    } else {
      const view = leaf.view;
      if (view instanceof VaultXMindView) {
        view.setRootFolder(rootPath);
      }
    }

    workspace.revealLeaf(leaf);
  }
}

class VaultXMindSettingTab extends PluginSettingTab {
  private readonly plugin: VaultXMindPlugin;

  constructor(app: App, plugin: VaultXMindPlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();

    containerEl.createEl("h2", { text: "Vault XMind 文件思维导图设置" });

    new Setting(containerEl)
      .setName("自动热重载（迭代开发模式）")
      .setDesc("开启后，每次更新编译插件文件，Obsidian 会自动热重载并恢复导图视图，无需手动开关插件。")
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.autoHotReload).onChange(async (val) => {
          this.plugin.settings.autoHotReload = val;
          await this.plugin.saveSettings();
          this.plugin.syncHotReloadWatcher();
        })
      );

    new Setting(containerEl)
      .setName("启用 Esc 在导图与笔记之间快速切换")
      .setDesc("在笔记里按 Esc 直接返回导图并定位该笔记；在导图里按 Esc 立刻切回笔记继续编辑（不干扰弹窗和行内输入取消）。")
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.escToggleFocus).onChange(async (val) => {
          this.plugin.settings.escToggleFocus = val;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName("默认导图布局")
      .setDesc("逻辑图适合长中文标题管理，双向导图为经典 XMind 左右平衡样式。")
      .addDropdown((dd) =>
        dd
          .addOption("right", "向右逻辑图")
          .addOption("mindmap", "双向平衡导图")
          .setValue(this.plugin.settings.layoutMode)
          .onChange(async (val) => {
            this.plugin.settings.layoutMode = val as LayoutMode;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("默认显示范围")
      .setDesc("控制导图中显示的节点类型。")
      .addDropdown((dd) =>
        dd
          .addOption("markdown", "文件夹 + Markdown 笔记")
          .addOption("all", "文件夹 + 全部文件（含附件）")
          .addOption("folders", "仅显示文件夹")
          .setValue(this.plugin.settings.filterMode)
          .onChange(async (val) => {
            this.plugin.settings.filterMode = val as FilterMode;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("单击笔记时在右侧分屏打开")
      .setDesc("开启后，左边保持导图、右边编辑笔记，且会自动复用右侧编辑区不重复开分屏。")
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.openInSplit).onChange(async (val) => {
          this.plugin.settings.openInSplit = val;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName("单目录初始显示上限")
      .setDesc("大文件夹（如上百篇素材）默认先展示前 N 项，超出部分折叠为「显示更多」防卡顿。")
      .addText((text) =>
        text
          .setPlaceholder("60")
          .setValue(String(this.plugin.settings.pageSize))
          .onChange(async (val) => {
            const parsed = Number.parseInt(val, 10);
            if (!Number.isNaN(parsed) && parsed >= 10 && parsed <= 1000) {
              this.plugin.settings.pageSize = parsed;
              await this.plugin.saveSettings();
            }
          })
      );

    new Setting(containerEl)
      .setName("忽略的文件或文件夹名称")
      .setDesc("用英文逗号分隔（以 . 开头的隐藏文件夹默认已自动忽略）。")
      .addText((text) =>
        text
          .setValue(this.plugin.settings.excludedNames.join(", "))
          .onChange(async (val) => {
            this.plugin.settings.excludedNames = val
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean);
            await this.plugin.saveSettings();
          })
      );
  }
}
