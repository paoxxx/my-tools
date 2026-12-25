"use strict";

const { Plugin, PluginSettingTab, Setting, Notice, Platform, TFolder } = require("obsidian");
const nodePath = require("path");

const DEFAULT_SETTINGS = {
  enableInFileExplorer: true,
  enableInNonEditView: true,
  pathFormat: "raw", // "raw" | "quoted" | "escaped"
  showNotice: true,
  showContextMenu: true
};

const MODIFIER_KEYS = new Set([
  "Meta",
  "Control",
  "Shift",
  "Alt",
  "AltGraph",
  "CapsLock"
]);

const EXPLORER_NAV_KEYS = new Set([
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Home",
  "End",
  "PageUp",
  "PageDown"
]);

const SAFE_NON_EDIT_VIEW_TYPES = new Set([
  "image",
  "pdf",
  "audio",
  "video"
]);

class CopyAbsolutePathPlugin extends Plugin {
  async onload() {
    await this.loadSettings();

    this.sidebarActive = false;
    this.lastClickedPath = null;
    this.lastClickedTabHeader = false;
    this.lastHandledCopyAt = 0;
    this.lastCopiedText = "";

    // Track clicks in File Explorer, Tab Headers, and elsewhere
    this.registerDomEvent(
      window,
      "mousedown",
      (e) => this.handleMouseDown(e),
      { capture: true }
    );

    // Intercept Command+C / Ctrl+C cleanly when appropriate
    this.registerDomEvent(
      window,
      "keydown",
      (e) => this.handleKeyDown(e),
      { capture: true }
    );

    // Guard immediate native copy event on macOS Electron so clipboard isn't overwritten
    this.registerDomEvent(
      window,
      "copy",
      (e) => {
        if (Date.now() - this.lastHandledCopyAt < 200 && this.lastCopiedText) {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          if (e.clipboardData) {
            e.clipboardData.setData("text/plain", this.lastCopiedText);
          }
        }
      },
      { capture: true }
    );

    // Top-level context menu item for single file or folder
    this.registerEvent(
      this.app.workspace.on("file-menu", (menu, file) => {
        if (!this.settings.showContextMenu || !file) return;
        menu.addItem((item) => {
          item
            .setTitle("复制绝对路径")
            .setIcon("copy")
            .onClick(() => {
              this.copyRelativePaths([file.path]);
            });
        });
      })
    );

    // Top-level context menu item for multiple selected files/folders
    this.registerEvent(
      this.app.workspace.on("files-menu", (menu, files) => {
        if (!this.settings.showContextMenu || !files || files.length === 0) return;
        menu.addItem((item) => {
          item
            .setTitle(`复制绝对路径 (${files.length} 项)`)
            .setIcon("copy")
            .onClick(() => {
              this.copyRelativePaths(files.map((f) => f.path));
            });
        });
      })
    );

    // Commands for Command Palette or custom hotkeys inside editor
    this.addCommand({
      id: "copy-active-file-absolute-path",
      name: "复制当前笔记的绝对路径",
      checkCallback: (checking) => {
        const file = this.app.workspace.getActiveFile();
        if (!file) return false;
        if (!checking) {
          this.copyRelativePaths([file.path]);
        }
        return true;
      }
    });

    this.addCommand({
      id: "copy-active-folder-absolute-path",
      name: "复制当前笔记所在文件夹的绝对路径",
      checkCallback: (checking) => {
        const file = this.app.workspace.getActiveFile();
        if (!file) return false;
        if (!checking) {
          const folderPath = file.parent ? file.parent.path : "";
          this.copyRelativePaths([folderPath]);
        }
        return true;
      }
    });

    this.addSettingTab(new CopyAbsolutePathSettingTab(this.app, this));
  }

  onunload() {
    this.resetSelectionState();
  }

  resetSelectionState() {
    this.sidebarActive = false;
    this.lastClickedPath = null;
    this.lastClickedTabHeader = false;
  }

  isStrictlyEditable(el) {
    if (!el || !(el instanceof HTMLElement)) return false;
    const tag = el.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
      return true;
    }
    if (el.closest(".is-being-renamed")) {
      return true;
    }
    if (el.closest(".inline-title") || el.closest(".metadata-container")) {
      return true;
    }
    // Any other contenteditable element outside CodeMirror editor
    if (el.isContentEditable && !el.closest(".cm-editor")) {
      return true;
    }
    return false;
  }

  hasWindowSelection() {
    const sel = window.getSelection();
    return Boolean(sel && sel.toString().length > 0);
  }

  handleMouseDown(e) {
    if (e.button !== 0) return;
    const target = e.target;
    if (!(target instanceof HTMLElement)) return;

    // 1. Click inside File Explorer
    const explorerContainer = target.closest(
      '.workspace-leaf-content[data-type="file-explorer"]'
    );
    if (explorerContainer) {
      if (target.closest(".is-being-renamed") || this.isStrictlyEditable(target)) {
        this.resetSelectionState();
        return;
      }

      const titleEl = target.closest(
        ".nav-file-title[data-path], .nav-folder-title[data-path]"
      );
      if (titleEl) {
        this.sidebarActive = true;
        this.lastClickedPath = titleEl.getAttribute("data-path");
        this.lastClickedTabHeader = false;
        return;
      }

      // Clicking root folder title if it doesn't carry data-path
      const rootTitle = target.closest(".nav-folder.mod-root > .nav-folder-title");
      if (rootTitle) {
        this.sidebarActive = true;
        this.lastClickedPath = "";
        this.lastClickedTabHeader = false;
        return;
      }

      // Clicking toolbar buttons inside File Explorer resets target
      if (target.closest(".nav-header, .nav-buttons-container")) {
        this.resetSelectionState();
      }
      return;
    }

    // 2. Click on a Tab Header
    const tabHeader = target.closest(".workspace-tab-header");
    if (tabHeader && !target.closest(".workspace-tab-header-close-button")) {
      this.sidebarActive = false;
      this.lastClickedPath = null;
      this.lastClickedTabHeader = true;
      return;
    }

    // 3. Click anywhere else (editor, reading view, modals, etc.)
    this.resetSelectionState();
  }

  handleKeyDown(e) {
    // Ignore pure modifier presses (e.g. pressing Cmd before C)
    if (MODIFIER_KEYS.has(e.key)) {
      return;
    }

    const target = e.target instanceof HTMLElement ? e.target : null;
    const inExplorer = Boolean(
      (target && target.closest('.workspace-leaf-content[data-type="file-explorer"]')) ||
        (document.activeElement instanceof HTMLElement &&
          document.activeElement.closest('.workspace-leaf-content[data-type="file-explorer"]'))
    );

    // Arrow/Home/End navigation inside File Explorer keeps sidebar active
    if (inExplorer && EXPLORER_NAV_KEYS.has(e.key) && !this.isStrictlyEditable(target)) {
      this.sidebarActive = true;
      this.lastClickedPath = null;
      this.lastClickedTabHeader = false;
      return;
    }

    const isPrimaryMod = Platform.isMacOS
      ? e.metaKey && !e.ctrlKey
      : e.ctrlKey && !e.metaKey;
    const isCopyShortcut =
      isPrimaryMod &&
      !e.altKey &&
      !e.shiftKey &&
      (e.code === "KeyC" || (typeof e.key === "string" && e.key.toLowerCase() === "c"));

    if (!isCopyShortcut) {
      // Any other key (typing, Cmd+A, Enter, F2, Escape, etc.) exits quick-copy mode
      this.resetSelectionState();
      return;
    }

    // Never intercept when a modal, prompt, command palette, or quick switcher is open
    if (document.querySelector(".modal-container, .prompt")) {
      return;
    }

    const activeEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (this.isStrictlyEditable(activeEl) || this.isStrictlyEditable(target)) {
      return;
    }

    // Branch A: File Explorer (files, folders, multi-select, keyboard navigation)
    if (this.settings.enableInFileExplorer && (this.sidebarActive || inExplorer)) {
      const targetPaths = this.getExplorerTargetPaths();
      if (targetPaths.length > 0) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        this.copyRelativePaths(targetPaths);
        return;
      }
    }

    // Branch B: Tab header or non-editing view (Reading view, PDF, Image) with no text selection
    if (this.settings.enableInNonEditView && !this.hasWindowSelection()) {
      const activeFile = this.app.workspace.getActiveFile();
      if (!activeFile) return;

      if (this.lastClickedTabHeader) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        this.copyRelativePaths([activeFile.path]);
        return;
      }

      // Do not intercept inside CodeMirror editor (keeps native copy-line behavior)
      if (
        (activeEl && activeEl.closest(".cm-editor")) ||
        (target && target.closest(".cm-editor"))
      ) {
        return;
      }

      const activeLeaf = this.app.workspace.activeLeaf;
      const view = activeLeaf ? activeLeaf.view : null;
      const viewType = view && typeof view.getViewType === "function" ? view.getViewType() : "";

      const isMarkdownReadingView =
        viewType === "markdown" &&
        typeof view.getMode === "function" &&
        view.getMode() === "preview";

      if (isMarkdownReadingView || SAFE_NON_EDIT_VIEW_TYPES.has(viewType)) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        this.copyRelativePaths([activeFile.path]);
      }
    }
  }

  getExplorerTargetPaths() {
    const leaves = this.app.workspace.getLeavesOfType("file-explorer");
    if (!leaves || leaves.length === 0) return [];

    const explorerLeaf = leaves[0];
    const explorerView = explorerLeaf.view;
    const container = explorerView && explorerView.containerEl;
    if (!container) return [];

    // 1. Multi-selected items in visual DOM order
    const selectedEls = Array.from(
      container.querySelectorAll(
        ".nav-file-title.is-selected[data-path], .nav-folder-title.is-selected[data-path]"
      )
    );
    const selectedPaths = [];
    for (const el of selectedEls) {
      const p = el.getAttribute("data-path");
      if (p !== null && !selectedPaths.includes(p)) {
        selectedPaths.push(p);
      }
    }

    if (selectedPaths.length > 1) {
      return selectedPaths.filter((p) => this.isValidVaultPath(p));
    }

    if (
      selectedPaths.length === 1 &&
      (this.lastClickedPath === null || this.lastClickedPath === selectedPaths[0])
    ) {
      if (this.isValidVaultPath(selectedPaths[0])) {
        return [selectedPaths[0]];
      }
    }

    // 2. Last clicked item in File Explorer (covers single-click on folders and files)
    if (this.lastClickedPath !== null && this.isValidVaultPath(this.lastClickedPath)) {
      return [this.lastClickedPath];
    }

    // 3. Keyboard-focused item in File Explorer
    const focusedEl = container.querySelector(
      ".nav-file-title.has-focus[data-path], .nav-folder-title.has-focus[data-path]"
    );
    if (focusedEl) {
      const p = focusedEl.getAttribute("data-path");
      if (p !== null && this.isValidVaultPath(p)) {
        return [p];
      }
    }

    if (explorerView && explorerView.activeDom && explorerView.activeDom.file) {
      const p = explorerView.activeDom.file.path;
      if (this.isValidVaultPath(p)) {
        return [p];
      }
    }

    // 4. Fallback to active file highlighted in File Explorer
    const activeEl = container.querySelector(".nav-file-title.is-active[data-path]");
    if (activeEl) {
      const p = activeEl.getAttribute("data-path");
      if (p !== null && this.isValidVaultPath(p)) {
        return [p];
      }
    }

    return [];
  }

  isValidVaultPath(relPath) {
    if (relPath === "" || relPath === "/") return true;
    return Boolean(this.app.vault.getAbstractFileByPath(relPath));
  }

  getBasePath() {
    const adapter = this.app.vault.adapter;
    if (adapter && typeof adapter.getBasePath === "function") {
      return adapter.getBasePath();
    }
    return "";
  }

  toAbsolutePath(relativePath) {
    const basePath = this.getBasePath();
    if (!basePath) return relativePath || "";
    if (!relativePath || relativePath === "/") {
      return basePath;
    }
    const cleanRel = relativePath.replace(/^\/+/, "");
    return nodePath.join(basePath, cleanRel);
  }

  formatPath(absPath) {
    switch (this.settings.pathFormat) {
      case "quoted":
        return `"${absPath.replace(/"/g, '\\"')}"`;
      case "escaped":
        return absPath.replace(/(["\s'$`\\()&;|<>!#*?\[\]{}~])/g, "\\$1");
      case "raw":
      default:
        return absPath;
    }
  }

  async copyRelativePaths(relativePaths) {
    if (!relativePaths || relativePaths.length === 0) return;

    const absPaths = relativePaths.map((rel) => this.formatPath(this.toAbsolutePath(rel)));
    const textToCopy = absPaths.join("\n");

    const ok = await this.writeClipboard(textToCopy);
    if (!ok) {
      new Notice("复制绝对路径失败，请检查剪贴板权限。", 3000);
      return;
    }

    if (this.settings.showNotice) {
      if (absPaths.length === 1) {
        const rel = relativePaths[0];
        const abstractFile =
          rel === "" || rel === "/"
            ? this.app.vault.getRoot()
            : this.app.vault.getAbstractFileByPath(rel);
        const label = abstractFile instanceof TFolder ? "文件夹" : "文件";
        new Notice(`已复制${label}绝对路径：\n${absPaths[0]}`, 2800);
      } else {
        new Notice(`已复制 ${absPaths.length} 个绝对路径`, 2500);
      }
    }
  }

  async writeClipboard(text) {
    this.lastCopiedText = text;
    this.lastHandledCopyAt = Date.now();

    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (_) {
      // Fallback to Electron clipboard
    }

    try {
      const electron = require("electron");
      if (electron && electron.clipboard && typeof electron.clipboard.writeText === "function") {
        electron.clipboard.writeText(text);
        return true;
      }
    } catch (_) {
      // Fallback to execCommand
    }

    try {
      const textarea = document.createElement("textarea");
      textarea.value = text;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      textarea.style.pointerEvents = "none";
      document.body.appendChild(textarea);
      textarea.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(textarea);
      return ok;
    } catch (_) {
      return false;
    }
  }

  async loadSettings() {
    this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
  }

  async saveSettings() {
    await this.saveData(this.settings);
  }
}

class CopyAbsolutePathSettingTab extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display() {
    const { containerEl } = this;
    containerEl.empty();

    containerEl.createEl("h2", { text: "Copy Absolute Path 设置" });

    new Setting(containerEl)
      .setName("在文件列表启用 Command+C / Ctrl+C 复制路径")
      .setDesc("点击或用方向键选中左侧文件列表中的笔记或文件夹（支持多选）后，直接按 Command+C 即可复制绝对路径。")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.enableInFileExplorer)
          .onChange(async (value) => {
            this.plugin.settings.enableInFileExplorer = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("在非编辑视图 / 标签页标题启用 Command+C 复制路径")
      .setDesc("点击标签页标题，或在阅读视图、图片、PDF 页面且未选中任何文字时，按 Command+C 复制当前打开文件的绝对路径。不影响编辑区正常复制文本。")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.enableInNonEditView)
          .onChange(async (value) => {
            this.plugin.settings.enableInNonEditView = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("复制路径格式")
      .setDesc("默认输出原始系统绝对路径（与 macOS 路径格式一致）。")
      .addDropdown((dropdown) =>
        dropdown
          .addOption("raw", "原始绝对路径（默认）")
          .addOption("quoted", "带双引号（适合终端粘贴）")
          .addOption("escaped", "Shell 反斜杠转义空格")
          .setValue(this.plugin.settings.pathFormat)
          .onChange(async (value) => {
            this.plugin.settings.pathFormat = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("复制后显示弹窗提示")
      .setDesc("成功复制绝对路径后，在右上角显示确认提示。")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.showNotice)
          .onChange(async (value) => {
            this.plugin.settings.showNotice = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("在右键菜单顶部显示「复制绝对路径」")
      .setDesc("将复制绝对路径直接放到文件/文件夹右键一级菜单中，无需展开下级菜单。")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.showContextMenu)
          .onChange(async (value) => {
            this.plugin.settings.showContextMenu = value;
            await this.plugin.saveSettings();
          })
      );
  }
}

module.exports = CopyAbsolutePathPlugin;
