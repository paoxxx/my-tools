import {
  ItemView,
  Menu,
  Notice,
  TAbstractFile,
  TFile,
  TFolder,
  WorkspaceLeaf,
  setIcon
} from "obsidian";
import type VaultXMindPlugin from "./main";
import {
  ConfirmTrashModal,
  canMoveToFolder,
  createFolderInFolder,
  createNoteInFolder,
  getParentPath,
  moveAbstractFile,
  openNoteFromMindMap,
  renameAbstractFile,
  revealInFileExplorer
} from "./fileOps";
import { computeMindMapLayout } from "./layout";
import { DRAFT_NODE_ID, buildMindTree, resolveRootFolder, sortChildrenWithCustomOrder } from "./tree";
import {
  DraftNodeState,
  FilterMode,
  LayoutMode,
  LayoutResult,
  MindNode,
  PositionedNode
} from "./types";

export const VIEW_TYPE_VAULT_XMIND = "vault-xmind-view";

type DropMode = "before" | "after" | "inside";

interface DragState {
  sourcePath: string;
  sourceName: string;
  sourceIsFolder: boolean;
  startClientX: number;
  startClientY: number;
  active: boolean;
  dropMode: DropMode | null;
  targetFolderPath: string | null;
  targetAnchorName: string | null;
  targetHighlightId: string | null;
  targetValid: boolean;
  targetMessage: string;
  ghostEl: HTMLDivElement | null;
}

export class VaultXMindView extends ItemView {
  private readonly plugin: VaultXMindPlugin;

  private rootPath: string;
  private collapsedSet: Set<string>;
  private expandedSet: Set<string>;
  private folderPageLimits: Map<string, number> = new Map();

  private currentTree: MindNode | null = null;
  private currentLayout: LayoutResult | null = null;

  private selectedId: string | null = null;
  private renamingId: string | null = null;
  private draftState: DraftNodeState | null = null;
  private cutSourcePath: string | null = null;

  private searchQuery = "";
  private searchMatches: string[] = [];
  private searchIndex = -1;

  // 画布变换参数
  private scale = 1;
  private panX = 0;
  private panY = 0;
  private hasInitialFit = false;

  // 平移 / 拖拽状态
  private isPanning = false;
  private panStartX = 0;
  private panStartY = 0;
  private panOriginX = 0;
  private panOriginY = 0;
  private dragState: DragState | null = null;
  private suppressNextClick = false;

  // DOM 引用
  private rootEl!: HTMLDivElement;
  private toolbarEl!: HTMLDivElement;
  private breadcrumbEl!: HTMLDivElement;
  private searchInputEl!: HTMLInputElement;
  private searchCountEl!: HTMLSpanElement;
  private zoomLabelEl!: HTMLSpanElement;
  private viewportEl!: HTMLDivElement;
  private stageEl!: HTMLDivElement;
  private svgEl!: SVGSVGElement;
  private nodesLayerEl!: HTMLDivElement;
  private dropLineEl!: HTMLDivElement;
  private hintEl!: HTMLDivElement;

  private refreshTimer: number | null = null;
  private pendingSelectPath: string | null = null;

  constructor(leaf: WorkspaceLeaf, plugin: VaultXMindPlugin) {
    super(leaf);
    this.plugin = plugin;
    this.rootPath = plugin.settings.lastRootPath || "";
    this.collapsedSet = new Set(plugin.settings.collapsedPaths || []);
    this.expandedSet = new Set(plugin.settings.expandedPaths || []);
  }

  getViewType(): string {
    return VIEW_TYPE_VAULT_XMIND;
  }

  getDisplayText(): string {
    if (!this.rootPath) {
      return `XMind · ${this.app.vault.getName()}`;
    }
    const parts = this.rootPath.split("/");
    return `XMind · ${parts[parts.length - 1]}`;
  }

  getIcon(): string {
    return "git-fork";
  }

  async setState(state: Record<string, unknown>, result: { history: boolean }): Promise<void> {
    if (typeof state?.rootPath === "string") {
      this.rootPath = state.rootPath;
      this.hasInitialFit = false;
      this.plugin.settings.lastRootPath = this.rootPath;
      await this.plugin.saveSettings();
      if (this.stageEl) {
        this.renderTree(true);
      }
    }
    await super.setState(state, result);
  }

  getState(): Record<string, unknown> {
    return {
      rootPath: this.rootPath
    };
  }

  public setRootFolder(folderPath: string): void {
    const normalized = folderPath === "/" ? "" : folderPath;
    this.rootPath = normalized;
    this.hasInitialFit = false;
    this.selectedId = null;
    this.draftState = null;
    this.renamingId = null;
    this.plugin.settings.lastRootPath = normalized;
    void this.plugin.saveSettings();
    (this.leaf as unknown as { updateHeader?: () => void }).updateHeader?.();
    this.renderTree(true);
  }

  public focusFromNote(activeFilePath?: string | null): void {
    if (activeFilePath && this.currentLayout?.nodeMap.has(activeFilePath)) {
      this.selectNode(activeFilePath, true);
    }
    window.requestAnimationFrame(() => {
      this.viewportEl?.focus();
    });
  }

  public hasActiveInputOrOverlay(): boolean {
    if (this.draftState || this.renamingId) return true;
    const activeEl = document.activeElement;
    if (activeEl && this.rootEl?.contains(activeEl)) {
      const tag = activeEl.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return true;
    }
    return false;
  }

  public tryConsumeEscapeInternally(): boolean {
    if (this.hasActiveInputOrOverlay()) return true;
    if (this.cutSourcePath) {
      this.cutSourcePath = null;
      new Notice("已取消剪切");
      this.renderTree(false);
      return true;
    }
    return false;
  }

  public getSelectedFile(): TFile | null {
    const selected = this.getSelectedPositionedNode();
    if (!selected || selected.node.kind !== "file") return null;
    const f = this.app.vault.getAbstractFileByPath(selected.node.path);
    return f instanceof TFile ? f : null;
  }

  async onOpen(): Promise<void> {
    this.contentEl.empty();
    this.contentEl.addClass("vx-view-content");

    this.rootEl = this.contentEl.createDiv({ cls: "vx-root" });
    this.buildToolbar();
    this.buildViewport();
    this.buildShortcutHint();
    this.registerVaultListeners();
    this.registerInteractionEvents();

    // 等一帧确保容器尺寸稳定后再首次渲染并居中适配
    window.requestAnimationFrame(() => {
      this.renderTree(true);
    });
  }

  async onClose(): Promise<void> {
    if (this.refreshTimer !== null) {
      window.clearTimeout(this.refreshTimer);
      this.refreshTimer = null;
    }
    this.cleanupDrag();
    this.contentEl.empty();
  }

  // ======================== 工具栏 ========================

  private buildToolbar(): void {
    this.toolbarEl = this.rootEl.createDiv({ cls: "vx-toolbar" });

    // 左侧：根目录面包屑导航
    const leftGroup = this.toolbarEl.createDiv({ cls: "vx-toolbar-left" });
    const homeBtn = leftGroup.createEl("button", {
      cls: "vx-icon-btn",
      attr: { "aria-label": "查看整个笔记库" }
    });
    setIcon(homeBtn, "home");
    homeBtn.addEventListener("click", () => this.setRootFolder(""));

    this.breadcrumbEl = leftGroup.createDiv({ cls: "vx-breadcrumb" });

    // 中间：实时搜索
    const searchGroup = this.toolbarEl.createDiv({ cls: "vx-search-box" });
    const searchIcon = searchGroup.createSpan({ cls: "vx-search-icon" });
    setIcon(searchIcon, "search");
    this.searchInputEl = searchGroup.createEl("input", {
      type: "text",
      cls: "vx-search-input",
      placeholder: "搜索笔记或文件夹… (⌘F)"
    });
    this.searchCountEl = searchGroup.createSpan({ cls: "vx-search-count" });

    this.searchInputEl.addEventListener("input", () => {
      this.searchQuery = this.searchInputEl.value.trim();
      this.runSearch(false);
    });
    this.searchInputEl.addEventListener("keydown", (e) => {
      if (e.isComposing) return;
      if (e.key === "Enter") {
        e.preventDefault();
        this.runSearch(true, e.shiftKey ? -1 : 1);
      } else if (e.key === "Escape") {
        e.preventDefault();
        this.searchQuery = "";
        this.searchInputEl.value = "";
        this.runSearch(false);
        this.viewportEl.focus();
      }
    });

    // 右侧：新建、布局、过滤、展开/折叠、缩放
    const rightGroup = this.toolbarEl.createDiv({ cls: "vx-toolbar-right" });

    // 新建笔记 / 文件夹
    const newNoteBtn = rightGroup.createEl("button", {
      cls: "vx-btn vx-btn-primary",
      attr: { "aria-label": "在当前选中文件夹下新建笔记 (Tab)" }
    });
    setIcon(newNoteBtn.createSpan({ cls: "vx-btn-ico" }), "file-plus-2");
    newNoteBtn.createSpan({ text: "新建笔记" });
    newNoteBtn.addEventListener("click", () => this.startInlineCreate("file", "child"));

    const newFolderBtn = rightGroup.createEl("button", {
      cls: "vx-btn",
      attr: { "aria-label": "在当前选中文件夹下新建子文件夹 (Shift+Tab)" }
    });
    setIcon(newFolderBtn.createSpan({ cls: "vx-btn-ico" }), "folder-plus");
    newFolderBtn.createSpan({ text: "新建文件夹" });
    newFolderBtn.addEventListener("click", () => this.startInlineCreate("folder", "child"));

    rightGroup.createDiv({ cls: "vx-divider" });

    // 布局模式切换
    const layoutBtn = rightGroup.createEl("button", {
      cls: "vx-btn",
      attr: { "aria-label": "切换布局：向右逻辑图 / 双向思维导图" }
    });
    const updateLayoutBtn = () => {
      layoutBtn.empty();
      const isRight = this.plugin.settings.layoutMode === "right";
      setIcon(layoutBtn.createSpan({ cls: "vx-btn-ico" }), isRight ? "network" : "git-fork");
      layoutBtn.createSpan({ text: isRight ? "逻辑图" : "双向导图" });
    };
    updateLayoutBtn();
    layoutBtn.addEventListener("click", async () => {
      const next: LayoutMode = this.plugin.settings.layoutMode === "right" ? "mindmap" : "right";
      this.plugin.settings.layoutMode = next;
      await this.plugin.saveSettings();
      updateLayoutBtn();
      this.renderTree(true);
    });

    // 文件过滤切换
    const filterBtn = rightGroup.createEl("button", {
      cls: "vx-btn",
      attr: { "aria-label": "切换显示内容：仅笔记 / 全部文件 / 仅文件夹" }
    });
    const filterLabels: Record<FilterMode, string> = {
      markdown: "笔记+目录",
      all: "全部文件",
      folders: "仅文件夹"
    };
    const updateFilterBtn = () => {
      filterBtn.empty();
      setIcon(filterBtn.createSpan({ cls: "vx-btn-ico" }), "filter");
      filterBtn.createSpan({ text: filterLabels[this.plugin.settings.filterMode] });
    };
    updateFilterBtn();
    filterBtn.addEventListener("click", async () => {
      const order: FilterMode[] = ["markdown", "all", "folders"];
      const idx = order.indexOf(this.plugin.settings.filterMode);
      this.plugin.settings.filterMode = order[(idx + 1) % order.length];
      await this.plugin.saveSettings();
      updateFilterBtn();
      this.renderTree(false);
    });

    rightGroup.createDiv({ cls: "vx-divider" });

    // 一键收起 / 一键展开（单击或单键 C / E 即可生效）
    const collapseAllBtn = rightGroup.createEl("button", {
      cls: "vx-btn",
      attr: { "aria-label": "一键收起所有子目录，只保留第 1 层 (快捷键 C)" }
    });
    setIcon(collapseAllBtn.createSpan({ cls: "vx-btn-ico" }), "fold-horizontal");
    collapseAllBtn.createSpan({ text: "一键收起" });
    collapseAllBtn.addEventListener("click", () => this.collapseToFirstLevel());

    const expandAllBtn = rightGroup.createEl("button", {
      cls: "vx-btn",
      attr: { "aria-label": "一键展开当前所有目录 (快捷键 E)" }
    });
    setIcon(expandAllBtn.createSpan({ cls: "vx-btn-ico" }), "unfold-horizontal");
    expandAllBtn.createSpan({ text: "一键展开" });
    expandAllBtn.addEventListener("click", () => this.expandAllVisibleFolders());

    // 缩放与适配
    const zoomOutBtn = rightGroup.createEl("button", {
      cls: "vx-icon-btn",
      attr: { "aria-label": "缩小 (⌘-)" }
    });
    setIcon(zoomOutBtn, "minus");
    zoomOutBtn.addEventListener("click", () => this.zoomByFactor(0.85));

    this.zoomLabelEl = rightGroup.createSpan({ cls: "vx-zoom-label", text: "100%" });
    this.zoomLabelEl.setAttribute("aria-label", "点击适配画布居中 (⌘0)");
    this.zoomLabelEl.addEventListener("click", () => this.fitToViewport());

    const zoomInBtn = rightGroup.createEl("button", {
      cls: "vx-icon-btn",
      attr: { "aria-label": "放大 (⌘+)" }
    });
    setIcon(zoomInBtn, "plus");
    zoomInBtn.addEventListener("click", () => this.zoomByFactor(1.18));

    const fitBtn = rightGroup.createEl("button", {
      cls: "vx-icon-btn",
      attr: { "aria-label": "居中适配画布 (⌘0)" }
    });
    setIcon(fitBtn, "maximize-2");
    fitBtn.addEventListener("click", () => this.fitToViewport());

    const reloadBtn = rightGroup.createEl("button", {
      cls: "vx-icon-btn",
      attr: { "aria-label": "一键热重载插件（迭代更新后无需进设置开关）" }
    });
    setIcon(reloadBtn, "refresh-cw");
    reloadBtn.addEventListener("click", () => void this.plugin.reloadSelfPlugin());
  }

  private renderBreadcrumb(): void {
    this.breadcrumbEl.empty();
    const vaultName = this.app.vault.getName();

    const rootItem = this.breadcrumbEl.createSpan({
      cls: `vx-crumb ${!this.rootPath ? "is-current" : ""}`,
      text: vaultName
    });
    if (this.rootPath) {
      rootItem.addEventListener("click", () => this.setRootFolder(""));
    }

    if (!this.rootPath) return;

    const segments = this.rootPath.split("/").filter(Boolean);
    let accum = "";
    segments.forEach((seg, idx) => {
      accum = accum ? `${accum}/${seg}` : seg;
      const targetPath = accum;
      this.breadcrumbEl.createSpan({ cls: "vx-crumb-sep", text: "/" });
      const isLast = idx === segments.length - 1;
      const segEl = this.breadcrumbEl.createSpan({
        cls: `vx-crumb ${isLast ? "is-current" : ""}`,
        text: seg
      });
      if (!isLast) {
        segEl.addEventListener("click", () => this.setRootFolder(targetPath));
      }
    });
  }

  // ======================== 画布与快捷键提示 ========================

  private buildViewport(): void {
    this.viewportEl = this.rootEl.createDiv({
      cls: "vx-viewport",
      attr: { tabindex: "0" }
    });
    this.stageEl = this.viewportEl.createDiv({ cls: "vx-stage" });

    this.svgEl = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    this.svgEl.setAttribute("class", "vx-edges-svg");
    this.stageEl.appendChild(this.svgEl);

    this.nodesLayerEl = this.stageEl.createDiv({ cls: "vx-nodes-layer" });
    this.dropLineEl = this.stageEl.createDiv({ cls: "vx-drop-line" });
  }

  private buildShortcutHint(): void {
    this.hintEl = this.rootEl.createDiv({ cls: "vx-shortcut-bar" });
    this.renderShortcutHint();
  }

  private renderShortcutHint(): void {
    this.hintEl.empty();
    if (!this.plugin.settings.showShortcutHint) {
      this.hintEl.addClass("is-collapsed");
      const showBtn = this.hintEl.createEl("button", {
        cls: "vx-hint-toggle",
        text: "快捷键"
      });
      showBtn.addEventListener("click", async () => {
        this.plugin.settings.showShortcutHint = true;
        await this.plugin.saveSettings();
        this.renderShortcutHint();
      });
      return;
    }

    this.hintEl.removeClass("is-collapsed");
    const items: Array<[string, string]> = [
      ["单击目录", "展开/收起"],
      ["单击笔记", "打开"],
      ["C / E", "全收/全展"],
      ["Tab", "子笔记"],
      ["Enter", "同级笔记"],
      ["拖拽", "排序/移动"],
      ["⌥↑↓", "调顺序"],
      ["F2", "重命名"],
      ["Esc", "导图⇄笔记"]
    ];

    for (const [key, desc] of items) {
      const chip = this.hintEl.createSpan({ cls: "vx-hint-item" });
      chip.createEl("kbd", { text: key });
      chip.createSpan({ text: desc });
    }

    const closeBtn = this.hintEl.createEl("button", {
      cls: "vx-hint-close",
      text: "×",
      attr: { "aria-label": "隐藏快捷键栏" }
    });
    closeBtn.addEventListener("click", async () => {
      this.plugin.settings.showShortcutHint = false;
      await this.plugin.saveSettings();
      this.renderShortcutHint();
    });
  }

  // ======================== 文件变更实时同步 ========================

  private registerVaultListeners(): void {
    const schedule = () => this.scheduleRefresh();
    this.registerEvent(this.app.vault.on("create", schedule));
    this.registerEvent(this.app.vault.on("delete", schedule));
    this.registerEvent(this.app.vault.on("rename", schedule));
  }

  private scheduleRefresh(): void {
    if (this.refreshTimer !== null) {
      window.clearTimeout(this.refreshTimer);
    }
    this.refreshTimer = window.setTimeout(() => {
      this.refreshTimer = null;
      // 如果正在行内新建/重命名，不强行打断输入框
      if (this.draftState || this.renamingId) return;
      this.renderTree(false);
    }, 120);
  }

  // ======================== 渲染主流程 ========================

  private renderTree(shouldFit: boolean): void {
    // 检查当前 rootPath 是否依然存在，若已被删除则回退到父目录或 Vault 根
    if (this.rootPath) {
      const check = this.app.vault.getAbstractFileByPath(this.rootPath);
      if (!(check instanceof TFolder)) {
        this.rootPath = "";
      }
    }

    this.renderBreadcrumb();

    const tree = buildMindTree({
      app: this.app,
      rootPath: this.rootPath,
      settings: this.plugin.settings,
      collapsedSet: this.collapsedSet,
      expandedSet: this.expandedSet,
      folderPageLimits: this.folderPageLimits,
      draft: this.draftState
    });

    const layout = computeMindMapLayout(tree, this.plugin.settings.layoutMode);
    this.currentTree = tree;
    this.currentLayout = layout;

    if (this.pendingSelectPath) {
      if (layout.nodeMap.has(this.pendingSelectPath)) {
        this.selectedId = this.pendingSelectPath;
      }
      this.pendingSelectPath = null;
    }

    // 校验 selectedId 是否仍在当前可见树中
    if (!this.selectedId || !layout.nodeMap.has(this.selectedId)) {
      this.selectedId = tree.id;
    }

    // 校验剪切节点是否仍存在
    if (this.cutSourcePath && !this.app.vault.getAbstractFileByPath(this.cutSourcePath)) {
      this.cutSourcePath = null;
    }

    this.renderEdges(layout);
    this.renderNodes(layout);
    this.applyStageTransform();

    if (shouldFit || !this.hasInitialFit) {
      this.fitToViewport();
      this.hasInitialFit = true;
    }

    if (this.searchQuery) {
      this.updateSearchHighlights();
    }
  }

  private renderEdges(layout: LayoutResult): void {
    while (this.svgEl.firstChild) {
      this.svgEl.removeChild(this.svgEl.firstChild);
    }

    const fragment = document.createDocumentFragment();
    for (const edge of layout.edges) {
      const pathEl = document.createElementNS("http://www.w3.org/2000/svg", "path");
      pathEl.setAttribute("d", edge.pathData);
      pathEl.setAttribute("fill", "none");
      pathEl.setAttribute("stroke", edge.color);
      pathEl.setAttribute("stroke-width", edge.depth === 1 ? "2.6" : "1.8");
      pathEl.setAttribute("stroke-linecap", "round");
      pathEl.setAttribute("class", "vx-edge");
      fragment.appendChild(pathEl);
    }
    this.svgEl.appendChild(fragment);
  }

  private renderNodes(layout: LayoutResult): void {
    this.nodesLayerEl.empty();

    const matchedSet = new Set(this.searchMatches);
    const activeMatchId =
      this.searchIndex >= 0 && this.searchIndex < this.searchMatches.length
        ? this.searchMatches[this.searchIndex]
        : null;

    for (const pos of layout.nodes) {
      const { node } = pos;
      const el = this.nodesLayerEl.createDiv({ cls: "vx-node" });
      el.dataset.nodeId = node.id;
      el.dataset.nodeKind = node.kind;
      el.dataset.nodePath = node.path;

      el.style.left = `${pos.x}px`;
      el.style.top = `${pos.y}px`;
      el.style.width = `${pos.width}px`;
      el.style.height = `${pos.height}px`;
      el.style.setProperty("--vx-branch-color", pos.color);

      if (node.depth === 0) el.addClass("vx-node-root");
      else if (node.depth === 1) el.addClass("vx-node-level1");
      else el.addClass("vx-node-leaf");

      el.addClass(`vx-kind-${node.kind}`);
      if (pos.side === -1) el.addClass("vx-side-left");

      if (node.id === this.selectedId) el.addClass("is-selected");
      if (this.cutSourcePath && node.path === this.cutSourcePath) el.addClass("is-cut");
      if (matchedSet.has(node.id)) el.addClass("is-search-match");
      if (activeMatchId === node.id) el.addClass("is-search-active");

      // 1) 行内新建草稿节点
      if (node.kind === "draft") {
        this.renderDraftInput(el, node);
        continue;
      }

      // 2) 分页“显示更多”虚拟节点
      if (node.kind === "more") {
        el.createSpan({ cls: "vx-more-label", text: node.displayName });
        el.addEventListener("click", (e) => {
          e.stopPropagation();
          const currentLimit = this.folderPageLimits.get(node.path) ?? this.plugin.settings.pageSize;
          this.folderPageLimits.set(node.path, currentLimit + 100);
          this.renderTree(false);
        });
        continue;
      }

      // 3) 正在行内重命名的节点
      if (this.renamingId === node.id) {
        this.renderRenameInput(el, node);
        continue;
      }

      // 4) 普通文件夹 / 文件节点内容
      const iconSpan = el.createSpan({ cls: "vx-node-icon" });
      if (node.kind === "folder") {
        setIcon(iconSpan, node.collapsed ? "folder" : "folder-open");
      } else if (node.extension === "md") {
        setIcon(iconSpan, "file-text");
      } else {
        setIcon(iconSpan, "file");
      }

      const titleSpan = el.createSpan({
        cls: "vx-node-title",
        text: node.displayName
      });
      titleSpan.setAttribute("title", node.path || node.displayName);

      if (node.kind === "folder" && node.depth > 0) {
        el.createSpan({
          cls: "vx-node-count",
          text: String(node.totalChildrenCount)
        });
      }

      // 折叠/展开按钮圆点（仅非根且有子项的文件夹）
      if (node.kind === "folder" && node.depth > 0 && node.totalChildrenCount > 0) {
        const toggleBtn = el.createEl("button", {
          cls: `vx-collapse-btn ${node.collapsed ? "is-collapsed" : ""}`,
          attr: {
            "aria-label": node.collapsed
              ? `展开（${node.totalChildrenCount} 项）`
              : "折叠目录"
          }
        });
        toggleBtn.textContent = node.collapsed ? String(node.totalChildrenCount) : "−";
        toggleBtn.addEventListener("pointerdown", (e) => e.stopPropagation());
        toggleBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          this.toggleFolderCollapse(node.path, node.collapsed);
        });
      }

      // 交互绑定：选中、双击打开/折叠、右键菜单、拖拽移动
      this.bindNodeEvents(el, pos);
    }
  }

  private renderDraftInput(el: HTMLDivElement, node: MindNode): void {
    const isFolder = node.draftKind === "folder";
    const iconSpan = el.createSpan({ cls: "vx-node-icon" });
    setIcon(iconSpan, isFolder ? "folder-plus" : "file-plus-2");

    const input = el.createEl("input", {
      type: "text",
      cls: "vx-inline-input",
      placeholder: isFolder ? "输入文件夹名，回车创建" : "输入笔记名，回车创建",
      value: this.draftState?.draftText ?? ""
    });

    const toggleBadge = el.createEl("button", {
      cls: "vx-draft-type-badge",
      text: isFolder ? "目录" : "笔记",
      attr: { "aria-label": "点击切换新建类型（笔记 / 文件夹）" }
    });
    toggleBadge.addEventListener("mousedown", (e) => {
      // 阻止输入框失焦
      e.preventDefault();
      e.stopPropagation();
      if (this.draftState) {
        this.draftState.draftText = input.value;
        this.draftState.kind = this.draftState.kind === "file" ? "folder" : "file";
        this.renderTree(false);
      }
    });

    let settled = false;
    const commit = async () => {
      if (settled) return;
      settled = true;
      const val = input.value.trim();
      const currentDraft = this.draftState;
      this.draftState = null;

      if (!val || !currentDraft) {
        this.renderTree(false);
        this.viewportEl.focus();
        return;
      }

      let createdPath: string | null = null;
      if (currentDraft.kind === "folder") {
        const folder = await createFolderInFolder(this.app, currentDraft.parentPath, val);
        if (folder) createdPath = folder.path;
      } else {
        const file = await createNoteInFolder(this.app, currentDraft.parentPath, val);
        if (file) createdPath = file.path;
      }

      if (createdPath) {
        this.pendingSelectPath = createdPath;
      }
      this.renderTree(false);
      this.viewportEl.focus();
    };

    const cancel = () => {
      if (settled) return;
      settled = true;
      this.draftState = null;
      this.renderTree(false);
      this.viewportEl.focus();
    };

    input.addEventListener("pointerdown", (e) => e.stopPropagation());
    input.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.isComposing) return;
      if (e.key === "Enter") {
        e.preventDefault();
        void commit();
      } else if (e.key === "Escape") {
        e.preventDefault();
        cancel();
      } else if (e.key === "Tab") {
        e.preventDefault();
        if (this.draftState) {
          this.draftState.draftText = input.value;
          this.draftState.kind = this.draftState.kind === "file" ? "folder" : "file";
          this.renderTree(false);
        }
      }
    });

    input.addEventListener("blur", () => {
      // 稍微延迟，避免点击类型切换按钮时提前触发
      window.setTimeout(() => {
        if (!settled && document.activeElement !== input) {
          if (input.value.trim()) {
            void commit();
          } else {
            cancel();
          }
        }
      }, 60);
    });

    window.requestAnimationFrame(() => {
      input.focus();
      const pos = this.currentLayout?.nodeMap.get(DRAFT_NODE_ID);
      if (pos) this.ensureNodeVisible(pos);
    });
  }

  private renderRenameInput(el: HTMLDivElement, node: MindNode): void {
    const iconSpan = el.createSpan({ cls: "vx-node-icon" });
    setIcon(iconSpan, node.kind === "folder" ? "folder" : "file-text");

    const input = el.createEl("input", {
      type: "text",
      cls: "vx-inline-input",
      value: node.displayName
    });

    let settled = false;
    const commit = async () => {
      if (settled) return;
      settled = true;
      const val = input.value.trim();
      const targetPath = node.path;
      this.renamingId = null;

      if (!val || val === node.displayName) {
        this.renderTree(false);
        this.viewportEl.focus();
        return;
      }

      const target = this.app.vault.getAbstractFileByPath(targetPath);
      if (target) {
        const nextPath = await renameAbstractFile(this.app, target, val);
        if (nextPath) {
          this.pendingSelectPath = nextPath;
        }
      }
      this.renderTree(false);
      this.viewportEl.focus();
    };

    const cancel = () => {
      if (settled) return;
      settled = true;
      this.renamingId = null;
      this.renderTree(false);
      this.viewportEl.focus();
    };

    input.addEventListener("pointerdown", (e) => e.stopPropagation());
    input.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.isComposing) return;
      if (e.key === "Enter") {
        e.preventDefault();
        void commit();
      } else if (e.key === "Escape") {
        e.preventDefault();
        cancel();
      }
    });
    input.addEventListener("blur", () => {
      if (!settled) {
        void commit();
      }
    });

    window.requestAnimationFrame(() => {
      input.focus();
      input.select();
    });
  }

  private bindNodeEvents(el: HTMLDivElement, pos: PositionedNode): void {
    const { node } = pos;

    el.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      this.viewportEl.focus();

      if (this.selectedId !== node.id) {
        this.selectNode(node.id, false);
      }

      // 根节点不允许被拖走，其余节点支持按住拖拽移动
      if (node.depth > 0) {
        this.dragState = {
          sourcePath: node.path,
          sourceName: node.name,
          sourceIsFolder: node.kind === "folder",
          startClientX: e.clientX,
          startClientY: e.clientY,
          active: false,
          dropMode: null,
          targetFolderPath: null,
          targetAnchorName: null,
          targetHighlightId: null,
          targetValid: false,
          targetMessage: "",
          ghostEl: null
        };
      }
    });

    el.addEventListener("click", (e) => {
      e.stopPropagation();
      if (this.suppressNextClick) {
        this.suppressNextClick = false;
        return;
      }
      // 单击文件夹直接展开/收起；单击笔记直接进入笔记内容界面
      if (node.kind === "folder" && node.depth > 0 && node.totalChildrenCount > 0) {
        this.toggleFolderCollapse(node.path, node.collapsed);
      } else if (node.kind === "file") {
        const file = this.app.vault.getAbstractFileByPath(node.path);
        if (file instanceof TFile) {
          void openNoteFromMindMap(this.app, file, this.leaf, this.plugin.settings.openInSplit);
        }
      }
    });

    el.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.selectNode(node.id, false);
      this.openNodeContextMenu(e, node);
    });
  }

  // ======================== 画布交互（平移、缩放、拖拽移动、键盘） ========================

  private registerInteractionEvents(): void {
    // 画布空白处拖拽平移
    this.viewportEl.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 && e.button !== 1) return;
      this.viewportEl.focus();
      this.isPanning = true;
      this.panStartX = e.clientX;
      this.panStartY = e.clientY;
      this.panOriginX = this.panX;
      this.panOriginY = this.panY;
      this.viewportEl.addClass("is-panning");
    });

    // 全局 pointermove / pointerup（同时服务画布平移与节点拖拽移动）
    this.registerDomEvent(window, "pointermove", (e: PointerEvent) => {
      if (this.isPanning) {
        this.panX = this.panOriginX + (e.clientX - this.panStartX);
        this.panY = this.panOriginY + (e.clientY - this.panStartY);
        this.applyStageTransform();
        return;
      }

      if (this.dragState) {
        this.handleDragMove(e);
      }
    });

    this.registerDomEvent(window, "pointerup", () => {
      if (this.isPanning) {
        this.isPanning = false;
        this.viewportEl.removeClass("is-panning");
      }
      if (this.dragState) {
        void this.handleDragEnd();
      }
    });

    // 空白处双击居中
    this.viewportEl.addEventListener("dblclick", (e) => {
      if (e.target === this.viewportEl || e.target === this.stageEl || e.target === this.nodesLayerEl) {
        this.fitToViewport();
      }
    });

    // 滚轮 / Mac 触控板平移与缩放
    this.viewportEl.addEventListener(
      "wheel",
      (e: WheelEvent) => {
        e.preventDefault();
        const rect = this.viewportEl.getBoundingClientRect();
        const cursorX = e.clientX - rect.left;
        const cursorY = e.clientY - rect.top;

        if (e.ctrlKey || e.metaKey) {
          // 捏合手势或 Cmd/Ctrl + 滚轮缩放
          const factor = Math.exp(-e.deltaY * 0.008);
          this.zoomAtPoint(cursorX, cursorY, this.scale * factor);
        } else {
          // 双指滑动平移画布
          this.panX -= e.deltaX;
          this.panY -= e.deltaY;
          this.applyStageTransform();
        }
      },
      { passive: false }
    );

    // XMind 风格键盘操作
    this.viewportEl.addEventListener("keydown", (e: KeyboardEvent) => {
      // 如果当前焦点在输入框中，不拦截
      const activeTag = document.activeElement?.tagName;
      if (activeTag === "INPUT" || activeTag === "TEXTAREA") return;
      if (this.draftState || this.renamingId) return;

      const isMod = e.metaKey || e.ctrlKey;

      // 搜索 ⌘F
      if (isMod && e.key.toLowerCase() === "f") {
        e.preventDefault();
        this.searchInputEl.focus();
        this.searchInputEl.select();
        return;
      }

      // 缩放与居中 ⌘0 / ⌘= / ⌘-
      if (isMod && e.key === "0") {
        e.preventDefault();
        this.fitToViewport();
        return;
      }
      if (isMod && (e.key === "=" || e.key === "+")) {
        e.preventDefault();
        this.zoomByFactor(1.18);
        return;
      }
      if (isMod && e.key === "-") {
        e.preventDefault();
        this.zoomByFactor(0.85);
        return;
      }

      // 剪切 ⌘X / 粘贴移动 ⌘V
      if (isMod && e.key.toLowerCase() === "x") {
        e.preventDefault();
        this.cutSelectedNode();
        return;
      }
      if (isMod && e.key.toLowerCase() === "v") {
        e.preventDefault();
        void this.pasteCutNodeToSelected();
        return;
      }

      // 打开笔记 ⌘Enter
      if (isMod && e.key === "Enter") {
        e.preventDefault();
        this.openSelectedNote();
        return;
      }

      // Esc：先取消剪切状态；普通状态下切回笔记
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        if (this.cutSourcePath) {
          this.cutSourcePath = null;
          new Notice("已取消剪切");
          this.renderTree(false);
          return;
        }
        if (this.plugin.settings.escToggleFocus) {
          const selected = this.getSelectedPositionedNode();
          const fallbackFile =
            selected?.node.kind === "file"
              ? this.app.vault.getAbstractFileByPath(selected.node.path)
              : null;
          void this.plugin.focusNoteFromMindMap(
            fallbackFile instanceof TFile ? fallbackFile : null,
            this.leaf
          );
        }
        return;
      }

      // XMind 核心新建逻辑：Tab 子节点，Enter 同级节点，Shift 切换文件夹
      if (e.key === "Tab") {
        e.preventDefault();
        this.startInlineCreate(e.shiftKey ? "folder" : "file", "child");
        return;
      }
      if (e.key === "Enter") {
        e.preventDefault();
        this.startInlineCreate(e.shiftKey ? "folder" : "file", "sibling");
        return;
      }

      // 重命名 F2
      if (e.key === "F2") {
        e.preventDefault();
        this.startInlineRename();
        return;
      }

      // 单键 C 一键收起全部子目录，单键 E 一键展开全部目录（不与 ⌘C 等组合键冲突）
      if (!isMod && !e.altKey && !e.shiftKey) {
        const lower = e.key.toLowerCase();
        if (lower === "c") {
          e.preventDefault();
          this.collapseToFirstLevel();
          return;
        }
        if (lower === "e") {
          e.preventDefault();
          this.expandAllVisibleFolders();
          return;
        }
      }

      // 折叠/展开 Space
      if (e.key === " ") {
        e.preventDefault();
        this.toggleSelectedFolderCollapse();
        return;
      }

      // 删除 Backspace / Delete
      if (e.key === "Backspace" || e.key === "Delete") {
        e.preventDefault();
        this.requestTrashSelected();
        return;
      }

      // Option/Alt + 上下方向键：直接调整同级顺序
      if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
        e.preventDefault();
        void this.nudgeSelectedOrder(e.key === "ArrowUp" ? -1 : 1);
        return;
      }

      // 方向键导航
      if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key)) {
        e.preventDefault();
        this.navigateByArrow(e.key as "ArrowUp" | "ArrowDown" | "ArrowLeft" | "ArrowRight");
      }
    });
  }

  // ======================== 拖拽移动逻辑 ========================

  private handleDragMove(e: PointerEvent): void {
    const drag = this.dragState;
    if (!drag) return;

    const dx = e.clientX - drag.startClientX;
    const dy = e.clientY - drag.startClientY;

    if (!drag.active) {
      if (Math.hypot(dx, dy) < 6) return;
      drag.active = true;
      this.viewportEl.addClass("is-dragging-node");
      const ghost = document.createElement("div");
      ghost.className = "vx-drag-ghost";
      const titleRow = document.createElement("div");
      titleRow.className = "vx-drag-ghost-title";
      const displayLabel = drag.sourceIsFolder
        ? drag.sourceName
        : drag.sourceName.replace(/\.md$/i, "");
      titleRow.textContent = `${drag.sourceIsFolder ? "📁" : "📄"} ${displayLabel}`;
      const statusRow = document.createElement("div");
      statusRow.className = "vx-drag-ghost-status";
      statusRow.textContent = "拖到节点上下调顺序，拖到文件夹中间移入";
      ghost.appendChild(titleRow);
      ghost.appendChild(statusRow);
      document.body.appendChild(ghost);
      drag.ghostEl = ghost;

      // 标记源节点正在被拖
      const srcEl = this.nodesLayerEl.querySelector(`[data-node-path="${CSS.escape(drag.sourcePath)}"]`);
      srcEl?.classList.add("is-drag-source");
    }

    if (drag.ghostEl) {
      drag.ghostEl.style.left = `${e.clientX + 14}px`;
      drag.ghostEl.style.top = `${e.clientY + 14}px`;
    }

    // 清除旧高亮与插入线
    this.clearDropHighlights();
    this.hideDropLine();
    drag.dropMode = null;
    drag.targetFolderPath = null;
    drag.targetAnchorName = null;
    drag.targetHighlightId = null;
    drag.targetValid = false;
    drag.targetMessage = "拖到节点上下调顺序，拖到文件夹中间移入";

    const hitElements = document.elementsFromPoint(e.clientX, e.clientY);
    const hitNodeEl = hitElements.find((el) => el.classList.contains("vx-node")) as
      | HTMLElement
      | undefined;

    if (hitNodeEl) {
      const hitKind = hitNodeEl.dataset.nodeKind;
      const hitPath = hitNodeEl.dataset.nodePath ?? "";
      const hitId = hitNodeEl.dataset.nodeId ?? "";

      // 悬停在自己身上不触发落点
      if ((hitKind === "folder" || hitKind === "file") && hitPath !== drag.sourcePath) {
        const hitPos = this.currentLayout?.nodeMap.get(hitId);
        const sourceFile = this.app.vault.getAbstractFileByPath(drag.sourcePath);

        if (hitPos && sourceFile) {
          const rect = hitNodeEl.getBoundingClientRect();
          const ratio = (e.clientY - rect.top) / Math.max(rect.height, 1);

          let mode: DropMode;
          let targetParentPath: string;
          let anchorName: string | null = null;

          if (hitKind === "folder") {
            if (hitPos.node.depth === 0) {
              // 根节点只支持移入内部
              mode = "inside";
              targetParentPath = hitPath;
            } else if (ratio < 0.28) {
              mode = "before";
              targetParentPath = hitPos.node.parentPath ?? "";
              anchorName = hitPos.node.name;
            } else if (ratio > 0.72) {
              mode = "after";
              targetParentPath = hitPos.node.parentPath ?? "";
              anchorName = hitPos.node.name;
            } else {
              mode = "inside";
              targetParentPath = hitPath;
            }
          } else {
            // 笔记节点：上半区插上方，下半区插下方
            mode = ratio < 0.5 ? "before" : "after";
            targetParentPath = hitPos.node.parentPath ?? "";
            anchorName = hitPos.node.name;
          }

          const sourceParentPath = sourceFile.parent
            ? sourceFile.parent.path === "/"
              ? ""
              : sourceFile.parent.path
            : "";

          let valid = false;
          let message = "";

          if (mode === "inside") {
            const check = canMoveToFolder(sourceFile, targetParentPath);
            valid = check.ok;
            const targetLabel = targetParentPath
              ? targetParentPath.split("/").pop() || targetParentPath
              : this.app.vault.getName();
            message = check.ok
              ? `松开移入文件夹「${targetLabel}」`
              : check.reason || "无法移入此处";
          } else {
            // before / after 排序落点
            if (sourceParentPath === targetParentPath) {
              valid = true;
              message = `松开调序：排在「${hitPos.node.displayName}」${
                mode === "before" ? "上方" : "下方"
              }`;
            } else {
              const check = canMoveToFolder(sourceFile, targetParentPath);
              valid = check.ok;
              const parentLabel = targetParentPath
                ? targetParentPath.split("/").pop() || targetParentPath
                : this.app.vault.getName();
              message = check.ok
                ? `松开移入「${parentLabel}」并排在「${hitPos.node.displayName}」${
                    mode === "before" ? "上方" : "下方"
                  }`
                : check.reason || "无法移动到此处";
            }
          }

          drag.dropMode = mode;
          drag.targetFolderPath = targetParentPath;
          drag.targetAnchorName = anchorName;
          drag.targetHighlightId = hitId;
          drag.targetValid = valid;
          drag.targetMessage = message;

          if (valid && (mode === "before" || mode === "after")) {
            this.showDropLine(hitPos, mode);
          } else {
            hitNodeEl.classList.add(valid ? "is-drop-valid" : "is-drop-invalid");
          }
        }
      }
    }

    if (drag.ghostEl) {
      const statusEl = drag.ghostEl.querySelector(".vx-drag-ghost-status");
      if (statusEl) {
        statusEl.textContent = drag.targetMessage;
      }
      drag.ghostEl.classList.toggle("is-valid", drag.targetValid);
      drag.ghostEl.classList.toggle(
        "is-invalid",
        drag.targetHighlightId !== null && !drag.targetValid
      );
    }
  }

  private async handleDragEnd(): Promise<void> {
    const drag = this.dragState;
    if (!drag) return;

    const wasDragged = drag.active;
    const shouldApply =
      drag.active &&
      drag.targetValid &&
      drag.dropMode !== null &&
      drag.targetFolderPath !== null;
    const sourcePath = drag.sourcePath;
    const dropMode = drag.dropMode;
    const targetFolderPath = drag.targetFolderPath;
    const targetAnchorName = drag.targetAnchorName;

    this.cleanupDrag();

    if (wasDragged) {
      this.suppressNextClick = true;
      window.setTimeout(() => {
        this.suppressNextClick = false;
      }, 150);
    }

    if (!shouldApply || !dropMode || targetFolderPath === null) return;

    const sourceFile = this.app.vault.getAbstractFileByPath(sourcePath);
    if (!sourceFile) return;

    const sourceParentPath = sourceFile.parent
      ? sourceFile.parent.path === "/"
        ? ""
        : sourceFile.parent.path
      : "";

    // 情况 1：同目录内拖动调整顺序（无需移动真实文件）
    if ((dropMode === "before" || dropMode === "after") && sourceParentPath === targetFolderPath) {
      await this.applyCustomOrderInFolder(
        targetFolderPath,
        sourceFile.name,
        targetAnchorName,
        dropMode
      );
      this.pendingSelectPath = sourceFile.path;
      this.renderTree(false);
      return;
    }

    // 情况 2：跨目录移动（移入文件夹，或跨目录精确插到某节点上下）
    const movedPath = await moveAbstractFile(this.app, sourceFile, targetFolderPath);
    if (movedPath) {
      const movedName = movedPath.split("/").pop() || sourceFile.name;
      if (dropMode === "before" || dropMode === "after") {
        await this.applyCustomOrderInFolder(
          targetFolderPath,
          movedName,
          targetAnchorName,
          dropMode
        );
      } else if (this.plugin.settings.customOrder?.[targetFolderPath]) {
        await this.applyCustomOrderInFolder(targetFolderPath, movedName, null, "append");
      }

      this.expandedSet.add(targetFolderPath);
      this.collapsedSet.delete(targetFolderPath);
      void this.persistCollapseState();
      this.pendingSelectPath = movedPath;
      this.renderTree(false);
    }
  }

  private showDropLine(targetPos: PositionedNode, mode: "before" | "after"): void {
    const lineY = mode === "before" ? targetPos.y - 6 : targetPos.y + targetPos.height + 6;
    this.dropLineEl.style.left = `${targetPos.x}px`;
    this.dropLineEl.style.top = `${lineY}px`;
    this.dropLineEl.style.width = `${Math.max(targetPos.width, 110)}px`;
    this.dropLineEl.addClass("is-visible");
  }

  private hideDropLine(): void {
    this.dropLineEl?.removeClass("is-visible");
  }

  private async applyCustomOrderInFolder(
    folderPath: string,
    movingName: string,
    anchorName: string | null,
    position: "before" | "after" | "append"
  ): Promise<void> {
    const folder = resolveRootFolder(this.app, folderPath);
    const normalizedPath = folder.path === "/" ? "" : folder.path;
    const excluded = new Set(this.plugin.settings.excludedNames);

    const existingOrder = this.plugin.settings.customOrder?.[normalizedPath];
    const sortedChildren = sortChildrenWithCustomOrder(
      folder.children.filter((c) => !c.name.startsWith(".") && !excluded.has(c.name)),
      existingOrder
    );

    const names = sortedChildren.map((c) => c.name).filter((n) => n !== movingName);

    if (position === "append" || !anchorName) {
      names.push(movingName);
    } else {
      const anchorIdx = names.indexOf(anchorName);
      if (anchorIdx === -1) {
        names.push(movingName);
      } else {
        const insertIdx = position === "before" ? anchorIdx : anchorIdx + 1;
        names.splice(insertIdx, 0, movingName);
      }
    }

    if (!this.plugin.settings.customOrder) {
      this.plugin.settings.customOrder = {};
    }
    this.plugin.settings.customOrder[normalizedPath] = names;
    await this.plugin.saveSettings();
  }

  private async nudgeSelectedOrder(delta: -1 | 1): Promise<void> {
    const selected = this.getSelectedPositionedNode();
    if (!selected || selected.node.depth === 0) return;
    if (selected.node.kind !== "folder" && selected.node.kind !== "file") return;

    const parentPath = selected.node.parentPath ?? "";
    const parentPos = selected.parentId ? this.currentLayout?.nodeMap.get(selected.parentId) : null;
    if (!parentPos) return;

    const visibleSiblings = parentPos.node.children.filter(
      (c) => c.kind === "folder" || c.kind === "file"
    );
    const curIdx = visibleSiblings.findIndex((c) => c.id === selected.node.id);
    if (curIdx === -1) return;

    const targetIdx = curIdx + delta;
    if (targetIdx < 0 || targetIdx >= visibleSiblings.length) return;

    const targetSibling = visibleSiblings[targetIdx];
    await this.applyCustomOrderInFolder(
      parentPath,
      selected.node.name,
      targetSibling.name,
      delta === -1 ? "before" : "after"
    );
    this.pendingSelectPath = selected.node.path;
    this.renderTree(false);
  }

  private clearDropHighlights(): void {
    this.nodesLayerEl
      .querySelectorAll(".is-drop-valid, .is-drop-invalid")
      .forEach((el) => el.classList.remove("is-drop-valid", "is-drop-invalid"));
  }

  private cleanupDrag(): void {
    if (this.dragState?.ghostEl) {
      this.dragState.ghostEl.remove();
    }
    this.dragState = null;
    this.hideDropLine();
    this.viewportEl?.removeClass("is-dragging-node");
    this.nodesLayerEl
      ?.querySelectorAll(".is-drag-source, .is-drop-valid, .is-drop-invalid")
      .forEach((el) =>
        el.classList.remove("is-drag-source", "is-drop-valid", "is-drop-invalid")
      );
  }

  // ======================== 核心节点操作 ========================

  private getSelectedPositionedNode(): PositionedNode | null {
    if (!this.currentLayout || !this.selectedId) return null;
    return this.currentLayout.nodeMap.get(this.selectedId) ?? null;
  }

  private selectNode(nodeId: string, scrollIntoView: boolean): void {
    this.selectedId = nodeId;
    this.nodesLayerEl
      .querySelectorAll(".vx-node.is-selected")
      .forEach((el) => el.classList.remove("is-selected"));
    const nextEl = this.nodesLayerEl.querySelector(`[data-node-id="${CSS.escape(nodeId)}"]`);
    nextEl?.classList.add("is-selected");

    if (scrollIntoView) {
      const pos = this.currentLayout?.nodeMap.get(nodeId);
      if (pos) this.ensureNodeVisible(pos);
    }
  }

  private startInlineCreate(kind: "file" | "folder", relation: "child" | "sibling"): void {
    const selected = this.getSelectedPositionedNode();
    let targetParentPath = this.rootPath;
    let insertAfterPath: string | undefined;

    if (selected && selected.node.kind !== "more" && selected.node.kind !== "draft") {
      if (relation === "child") {
        if (selected.node.kind === "folder") {
          targetParentPath = selected.node.path;
        } else {
          // 选中笔记时按 Tab，智能在它所在文件夹下新建（同级末尾），避免无响应
          targetParentPath = selected.node.parentPath ?? this.rootPath;
          insertAfterPath = selected.node.path;
        }
      } else {
        // 同级新建：若选中的是根节点，则直接在根节点内新建
        if (selected.node.depth === 0) {
          targetParentPath = selected.node.path;
        } else {
          targetParentPath = selected.node.parentPath ?? this.rootPath;
          insertAfterPath = selected.node.path;
        }
      }
    }

    // 确保目标父目录处于展开状态
    if (targetParentPath) {
      this.expandedSet.add(targetParentPath);
      this.collapsedSet.delete(targetParentPath);
      void this.persistCollapseState();
    }

    this.renamingId = null;
    this.draftState = {
      parentPath: targetParentPath,
      kind,
      insertAfterPath
    };
    this.renderTree(false);
  }

  private startInlineRename(): void {
    const selected = this.getSelectedPositionedNode();
    if (!selected) return;
    if (selected.node.depth === 0 || selected.node.kind === "more" || selected.node.kind === "draft") {
      new Notice("根节点不支持在此直接重命名");
      return;
    }
    this.draftState = null;
    this.renamingId = selected.node.id;
    this.renderTree(false);
  }

  private openSelectedNote(): void {
    const selected = this.getSelectedPositionedNode();
    if (!selected || selected.node.kind !== "file") return;
    const file = this.app.vault.getAbstractFileByPath(selected.node.path);
    if (file instanceof TFile) {
      void openNoteFromMindMap(this.app, file, this.leaf, this.plugin.settings.openInSplit);
    }
  }

  private cutSelectedNode(): void {
    const selected = this.getSelectedPositionedNode();
    if (!selected || selected.node.depth === 0 || selected.node.kind === "more") {
      return;
    }
    this.cutSourcePath = selected.node.path;
    new Notice(`已剪切「${selected.node.displayName}」，选中目标文件夹按 ⌘V 移动`);
    this.renderTree(false);
  }

  private async pasteCutNodeToSelected(): Promise<void> {
    if (!this.cutSourcePath) {
      new Notice("当前没有已剪切的节点，请先按 ⌘X 剪切");
      return;
    }
    const sourceFile = this.app.vault.getAbstractFileByPath(this.cutSourcePath);
    if (!sourceFile) {
      this.cutSourcePath = null;
      this.renderTree(false);
      return;
    }

    const selected = this.getSelectedPositionedNode();
    let targetFolderPath = this.rootPath;
    if (selected) {
      if (selected.node.kind === "folder") {
        targetFolderPath = selected.node.path;
      } else if (selected.node.kind === "file") {
        targetFolderPath = selected.node.parentPath ?? this.rootPath;
      }
    }

    const movedPath = await moveAbstractFile(this.app, sourceFile, targetFolderPath);
    if (movedPath) {
      this.cutSourcePath = null;
      this.expandedSet.add(targetFolderPath);
      this.collapsedSet.delete(targetFolderPath);
      void this.persistCollapseState();
      this.pendingSelectPath = movedPath;
      this.renderTree(false);
    }
  }

  private requestTrashSelected(): void {
    const selected = this.getSelectedPositionedNode();
    if (!selected || selected.node.depth === 0 || selected.node.kind === "more") return;
    const target = this.app.vault.getAbstractFileByPath(selected.node.path);
    if (!target) return;

    new ConfirmTrashModal(this.app, target, async () => {
      try {
        await this.app.vault.trash(target, true);
        new Notice(`已移入废纸篓：${target.name}`);
        this.renderTree(false);
      } catch (err) {
        new Notice(`删除失败：${String(err)}`);
      }
    }).open();
  }

  // ======================== 折叠 / 展开 ========================

  private toggleFolderCollapse(folderPath: string, currentlyCollapsed: boolean): void {
    if (currentlyCollapsed) {
      this.collapsedSet.delete(folderPath);
      this.expandedSet.add(folderPath);
    } else {
      this.expandedSet.delete(folderPath);
      this.collapsedSet.add(folderPath);
    }
    void this.persistCollapseState();
    this.renderTree(false);
  }

  private toggleSelectedFolderCollapse(): void {
    const selected = this.getSelectedPositionedNode();
    if (!selected || selected.node.kind !== "folder" || selected.node.depth === 0) return;
    if (selected.node.totalChildrenCount === 0) return;
    this.toggleFolderCollapse(selected.node.path, selected.node.collapsed);
  }

  public collapseToFirstLevel(): void {
    const rootFolder = resolveRootFolder(this.app, this.rootPath);
    this.expandedSet.clear();
    const walk = (folder: TFolder, depth: number) => {
      const p = folder.path === "/" ? "" : folder.path;
      if (depth >= 1) {
        this.collapsedSet.add(p);
      }
      for (const child of folder.children) {
        if (child instanceof TFolder && !child.name.startsWith(".")) {
          walk(child, depth + 1);
        }
      }
    };
    walk(rootFolder, 0);
    void this.persistCollapseState();
    this.renderTree(true);
  }

  public expandAllVisibleFolders(): void {
    const rootFolder = resolveRootFolder(this.app, this.rootPath);
    this.collapsedSet.clear();
    const walk = (folder: TFolder, depth: number) => {
      const p = folder.path === "/" ? "" : folder.path;
      if (depth >= 1) {
        this.expandedSet.add(p);
      }
      // 最多一键展开 8 层，兼顾深层目录完整展开与性能安全
      if (depth >= 8) return;
      for (const child of folder.children) {
        if (child instanceof TFolder && !child.name.startsWith(".")) {
          walk(child, depth + 1);
        }
      }
    };
    walk(rootFolder, 0);
    void this.persistCollapseState();
    this.renderTree(true);
  }

  private async persistCollapseState(): Promise<void> {
    this.plugin.settings.collapsedPaths = Array.from(this.collapsedSet);
    this.plugin.settings.expandedPaths = Array.from(this.expandedSet);
    await this.plugin.saveSettings();
  }

  // ======================== 键盘方向键导航 ========================

  private navigateByArrow(key: "ArrowUp" | "ArrowDown" | "ArrowLeft" | "ArrowRight"): void {
    if (!this.currentLayout || !this.currentTree) return;
    const current = this.getSelectedPositionedNode() ?? this.currentLayout.nodeMap.get(this.currentTree.id);
    if (!current) return;

    const { node } = current;

    if (key === "ArrowUp" || key === "ArrowDown") {
      if (!current.parentId) return;
      const parentPos = this.currentLayout.nodeMap.get(current.parentId);
      if (!parentPos) return;
      // 同侧兄弟节点排序（按 y 坐标从上到下）
      const siblings = parentPos.node.children
        .map((c) => this.currentLayout?.nodeMap.get(c.id))
        .filter((p): p is PositionedNode => Boolean(p && p.side === current.side))
        .sort((a, b) => a.y - b.y);
      const idx = siblings.findIndex((s) => s.node.id === node.id);
      if (idx === -1) return;
      const nextIdx = key === "ArrowUp" ? Math.max(0, idx - 1) : Math.min(siblings.length - 1, idx + 1);
      this.selectNode(siblings[nextIdx].node.id, true);
      return;
    }

    // 根节点特殊处理：向右选右侧第一个，向左选左侧第一个
    if (node.depth === 0) {
      const targetSide = key === "ArrowRight" ? 1 : -1;
      const candidates = node.children
        .map((c) => this.currentLayout?.nodeMap.get(c.id))
        .filter((p): p is PositionedNode => Boolean(p && p.side === targetSide))
        .sort((a, b) => a.y - b.y);
      if (candidates.length > 0) {
        this.selectNode(candidates[0].node.id, true);
      }
      return;
    }

    const goToChild =
      (current.side === 1 && key === "ArrowRight") ||
      (current.side === -1 && key === "ArrowLeft");

    if (goToChild) {
      if (node.kind === "folder" && node.collapsed && node.totalChildrenCount > 0) {
        this.toggleFolderCollapse(node.path, true);
        const refreshed = this.currentLayout?.nodeMap.get(node.id);
        if (refreshed && refreshed.node.children.length > 0) {
          this.selectNode(refreshed.node.children[0].id, true);
        }
        return;
      }
      if (node.children.length > 0) {
        this.selectNode(node.children[0].id, true);
      }
    } else if (current.parentId) {
      this.selectNode(current.parentId, true);
    }
  }

  // ======================== 右键菜单 ========================

  private openNodeContextMenu(e: MouseEvent, node: MindNode): void {
    const menu = new Menu();
    const abstractFile = node.path ? this.app.vault.getAbstractFileByPath(node.path) : this.app.vault.getRoot();

    if (node.kind === "file" && abstractFile instanceof TFile) {
      menu.addItem((item) =>
        item
          .setTitle("在右侧分屏打开笔记")
          .setIcon("columns-2")
          .onClick(() => void openNoteFromMindMap(this.app, abstractFile, this.leaf, true))
      );
      menu.addItem((item) =>
        item
          .setTitle("在新标签页打开笔记")
          .setIcon("file-text")
          .onClick(() => void openNoteFromMindMap(this.app, abstractFile, this.leaf, false))
      );
      menu.addSeparator();
    }

    if (node.kind === "folder") {
      if (node.depth > 0) {
        menu.addItem((item) =>
          item
            .setTitle("以此文件夹为根节点聚焦")
            .setIcon("crosshair")
            .onClick(() => this.setRootFolder(node.path))
        );
        menu.addItem((item) =>
          item
            .setTitle(node.collapsed ? "展开此文件夹" : "折叠此文件夹")
            .setIcon(node.collapsed ? "folder-open" : "folder")
            .onClick(() => this.toggleFolderCollapse(node.path, node.collapsed))
        );
        menu.addSeparator();
      }

      menu.addItem((item) =>
        item
          .setTitle("在此新建笔记 (Tab)")
          .setIcon("file-plus-2")
          .onClick(() => this.startInlineCreate("file", "child"))
      );
      menu.addItem((item) =>
        item
          .setTitle("在此新建子文件夹 (⇧Tab)")
          .setIcon("folder-plus")
          .onClick(() => this.startInlineCreate("folder", "child"))
      );

      if (this.plugin.settings.customOrder?.[node.path]?.length) {
        menu.addItem((item) =>
          item
            .setTitle("恢复本目录默认名称排序")
            .setIcon("arrow-up-down")
            .onClick(async () => {
              delete this.plugin.settings.customOrder[node.path];
              await this.plugin.saveSettings();
              new Notice("已恢复本目录默认排序");
              this.renderTree(false);
            })
        );
      }
    } else {
      menu.addItem((item) =>
        item
          .setTitle("新建同级笔记 (Enter)")
          .setIcon("file-plus-2")
          .onClick(() => this.startInlineCreate("file", "sibling"))
      );
      menu.addItem((item) =>
        item
          .setTitle("新建同级文件夹 (⇧Enter)")
          .setIcon("folder-plus")
          .onClick(() => this.startInlineCreate("folder", "sibling"))
      );
    }

    if (this.cutSourcePath) {
      menu.addSeparator();
      menu.addItem((item) =>
        item
          .setTitle("粘贴移入此处 (⌘V)")
          .setIcon("clipboard-paste")
          .onClick(() => void this.pasteCutNodeToSelected())
      );
    }

    if (node.depth > 0 && abstractFile) {
      menu.addSeparator();
      menu.addItem((item) =>
        item
          .setTitle("重命名 (F2)")
          .setIcon("pencil")
          .onClick(() => this.startInlineRename())
      );
      menu.addItem((item) =>
        item
          .setTitle("剪切以移动 (⌘X)")
          .setIcon("scissors")
          .onClick(() => this.cutSelectedNode())
      );
      menu.addItem((item) =>
        item
          .setTitle("在左侧文件列表中定位")
          .setIcon("folder-search")
          .onClick(() => revealInFileExplorer(this.app, abstractFile))
      );
      menu.addSeparator();
      menu.addItem((item) =>
        item
          .setTitle("移入废纸篓")
          .setIcon("trash-2")
          .onClick(() => this.requestTrashSelected())
      );
    }

    menu.showAtMouseEvent(e);
  }

  // ======================== 搜索（支持自动展开折叠中的匹配项） ========================

  private runSearch(step: boolean, delta = 1): void {
    const q = this.searchQuery.toLowerCase();
    if (!q) {
      this.searchMatches = [];
      this.searchIndex = -1;
      this.searchCountEl.setText("");
      this.updateSearchHighlights();
      return;
    }

    // 扫描当前根目录下所有实际匹配的文件/文件夹（即使被折叠也能搜到！）
    const rootFolder = resolveRootFolder(this.app, this.rootPath);
    const excluded = new Set(this.plugin.settings.excludedNames);
    const matchedPaths: string[] = [];

    const walk = (folder: TFolder) => {
      for (const child of folder.children) {
        if (child.name.startsWith(".") || excluded.has(child.name)) continue;
        if (child instanceof TFolder) {
          if (child.name.toLowerCase().includes(q)) {
            matchedPaths.push(child.path);
          }
          walk(child);
        } else if (child instanceof TFile) {
          if (this.plugin.settings.filterMode === "folders") continue;
          if (
            this.plugin.settings.filterMode === "markdown" &&
            child.extension.toLowerCase() !== "md"
          ) {
            continue;
          }
          if (child.basename.toLowerCase().includes(q) || child.name.toLowerCase().includes(q)) {
            matchedPaths.push(child.path);
          }
        }
      }
    };
    walk(rootFolder);

    this.searchMatches = matchedPaths;

    if (matchedPaths.length === 0) {
      this.searchIndex = -1;
      this.searchCountEl.setText("0/0");
      this.updateSearchHighlights();
      return;
    }

    if (!step) {
      this.searchIndex = 0;
    } else {
      this.searchIndex = (this.searchIndex + delta + matchedPaths.length) % matchedPaths.length;
    }

    this.searchCountEl.setText(`${this.searchIndex + 1}/${matchedPaths.length}`);

    const targetPath = matchedPaths[this.searchIndex];
    this.revealAndCenterPath(targetPath);
  }

  private revealAndCenterPath(targetPath: string): void {
    // 自动展开祖先目录路径，确保搜索到的节点可见
    const parts = targetPath.split("/");
    let accum = "";
    let changed = false;
    for (let i = 0; i < parts.length - 1; i++) {
      accum = accum ? `${accum}/${parts[i]}` : parts[i];
      if (!this.expandedSet.has(accum) || this.collapsedSet.has(accum)) {
        this.expandedSet.add(accum);
        this.collapsedSet.delete(accum);
        changed = true;
      }
      // 如果在大目录分页后面，自动放大该目录的 limit
      const currentLimit = this.folderPageLimits.get(accum) ?? this.plugin.settings.pageSize;
      if (currentLimit < 2000) {
        this.folderPageLimits.set(accum, 2000);
        changed = true;
      }
    }

    this.selectedId = targetPath;
    if (changed) {
      this.renderTree(false);
    } else {
      this.updateSearchHighlights();
      this.selectNode(targetPath, false);
    }

    const pos = this.currentLayout?.nodeMap.get(targetPath);
    if (pos) {
      this.centerOnNode(pos);
    }
  }

  private updateSearchHighlights(): void {
    const matchedSet = new Set(this.searchMatches);
    const activeId =
      this.searchIndex >= 0 && this.searchIndex < this.searchMatches.length
        ? this.searchMatches[this.searchIndex]
        : null;

    this.nodesLayerEl.querySelectorAll(".vx-node").forEach((el) => {
      const id = (el as HTMLElement).dataset.nodeId ?? "";
      el.classList.toggle("is-search-match", matchedSet.has(id));
      el.classList.toggle("is-search-active", id === activeId);
    });
  }

  // ======================== 视口缩放与居中 ========================

  private applyStageTransform(): void {
    this.stageEl.style.transform = `translate3d(${this.panX}px, ${this.panY}px, 0) scale(${this.scale})`;
    this.zoomLabelEl.setText(`${Math.round(this.scale * 100)}%`);
  }

  private zoomAtPoint(viewportX: number, viewportY: number, nextScaleRaw: number): void {
    const nextScale = Math.max(0.22, Math.min(2.4, nextScaleRaw));
    const worldX = (viewportX - this.panX) / this.scale;
    const worldY = (viewportY - this.panY) / this.scale;

    this.scale = nextScale;
    this.panX = viewportX - worldX * this.scale;
    this.panY = viewportY - worldY * this.scale;
    this.applyStageTransform();
  }

  private zoomByFactor(factor: number): void {
    const rect = this.viewportEl.getBoundingClientRect();
    this.zoomAtPoint(rect.width / 2, rect.height / 2, this.scale * factor);
  }

  private fitToViewport(): void {
    if (!this.currentLayout) return;
    const rect = this.viewportEl.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;

    const { bounds } = this.currentLayout;
    const padding = 72;
    const availW = Math.max(120, rect.width - padding * 2);
    const availH = Math.max(120, rect.height - padding * 2);

    const scaleX = availW / Math.max(bounds.width, 1);
    const scaleY = availH / Math.max(bounds.height, 1);
    this.scale = Math.max(0.32, Math.min(1.15, Math.min(scaleX, scaleY)));

    const centerX = bounds.minX + bounds.width / 2;
    const centerY = bounds.minY + bounds.height / 2;
    this.panX = rect.width / 2 - centerX * this.scale;
    this.panY = rect.height / 2 - centerY * this.scale;
    this.applyStageTransform();
  }

  private centerOnNode(pos: PositionedNode): void {
    const rect = this.viewportEl.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const cx = pos.x + pos.width / 2;
    const cy = pos.y + pos.height / 2;
    this.panX = rect.width / 2 - cx * this.scale;
    this.panY = rect.height / 2 - cy * this.scale;
    this.applyStageTransform();
  }

  private ensureNodeVisible(pos: PositionedNode): void {
    const rect = this.viewportEl.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;

    const margin = 56;
    const left = pos.x * this.scale + this.panX;
    const right = (pos.x + pos.width) * this.scale + this.panX;
    const top = pos.y * this.scale + this.panY;
    const bottom = (pos.y + pos.height) * this.scale + this.panY;

    let dx = 0;
    let dy = 0;
    if (left < margin) dx = margin - left;
    else if (right > rect.width - margin) dx = rect.width - margin - right;

    if (top < margin) dy = margin - top;
    else if (bottom > rect.height - margin) dy = rect.height - margin - bottom;

    if (dx !== 0 || dy !== 0) {
      this.panX += dx;
      this.panY += dy;
      this.applyStageTransform();
    }
  }
}
