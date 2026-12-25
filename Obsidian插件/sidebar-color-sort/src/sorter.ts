import { App, Notice, TAbstractFile, TFile, TFolder, WorkspaceLeaf } from "obsidian";
import { DropPosition, SidebarColorSortSettings } from "./types";

interface ExplorerTreeItem {
  file: TAbstractFile;
}

interface InternalFileExplorerView {
  containerEl: HTMLElement;
  sortOrder?: string;
  requestSort?: () => void;
  sort?: () => void;
  getSortedFolderItems?: (folder: TFolder) => ExplorerTreeItem[];
}

export function normalizeFolderPath(folderPath: string | null | undefined): string {
  if (!folderPath || folderPath === "/") return "";
  return folderPath.replace(/^\/+|\/+$/g, "");
}

function splitParentAndName(fullPath: string): { parent: string; name: string } {
  const clean = fullPath.replace(/^\/+|\/+$/g, "");
  const lastSlash = clean.lastIndexOf("/");
  if (lastSlash === -1) {
    return { parent: "", name: clean };
  }
  return {
    parent: clean.slice(0, lastSlash),
    name: clean.slice(lastSlash + 1)
  };
}

function isDescendantPath(ancestorPath: string, candidatePath: string): boolean {
  const a = normalizeFolderPath(ancestorPath);
  const c = normalizeFolderPath(candidatePath);
  if (!a) return c.length > 0;
  return c === a || c.startsWith(`${a}/`);
}

/**
 * 原生侧边栏自定义排序与拖拽控制器：
 * 1. 安全包装 FileExplorerView.prototype.getSortedFolderItems，确保每次排序/展开/刷新都严格按自定义顺序渲染。
 * 2. 通过捕获阶段三段热区拖拽，实现上/下插入排序与中间移入文件夹，不破坏拖拽到编辑区生成双链。
 */
export class SidebarSorter {
  private app: App;
  private getSettings: () => SidebarColorSortSettings;
  private saveSettings: () => Promise<void>;
  private onChanged: () => void;

  private patchedProto: InternalFileExplorerView | null = null;
  private origGetSortedFolderItems:
    | ((this: InternalFileExplorerView, folder: TFolder) => ExplorerTreeItem[])
    | null = null;

  private boundContainers: Map<
    HTMLElement,
    {
      dragstart: (e: DragEvent) => void;
      dragover: (e: DragEvent) => void;
      dragleave: (e: DragEvent) => void;
      drop: (e: DragEvent) => void;
      dragend: (e: DragEvent) => void;
    }
  > = new Map();

  private draggedPath: string | null = null;
  private currentHoverEl: HTMLElement | null = null;
  private currentHoverPath: string | null = null;
  private currentDropPos: DropPosition | null = null;
  private mixHintShown = false;

  constructor(
    app: App,
    getSettings: () => SidebarColorSortSettings,
    saveSettings: () => Promise<void>,
    onChanged: () => void
  ) {
    this.app = app;
    this.getSettings = getSettings;
    this.saveSettings = saveSettings;
    this.onChanged = onChanged;
  }

  public start(): void {
    this.tryPatchExplorerPrototype();
    this.attachDragListeners();
    this.requestSortAll();
  }

  public stop(): void {
    this.clearDragIndicator();
    this.detachDragListeners();
    this.unpatchExplorerPrototype();
    this.requestSortAll();
  }

  public ensureAttached(): void {
    this.tryPatchExplorerPrototype();
    this.attachDragListeners();
  }

  /**
   * 尝试安全地包装 FileExplorerView 原型上的 getSortedFolderItems
   */
  public tryPatchExplorerPrototype(): boolean {
    if (this.patchedProto) return true;

    const leaves = this.app.workspace.getLeavesOfType("file-explorer");
    for (const leaf of leaves) {
      const view = leaf.view as unknown as InternalFileExplorerView;
      if (!view) continue;
      const proto = Object.getPrototypeOf(view) as InternalFileExplorerView;
      if (proto && typeof proto.getSortedFolderItems === "function") {
        this.patchedProto = proto;
        this.origGetSortedFolderItems = proto.getSortedFolderItems;
        const sorter = this;

        proto.getSortedFolderItems = function (
          this: InternalFileExplorerView,
          folder: TFolder
        ): ExplorerTreeItem[] {
          const original = sorter.origGetSortedFolderItems!.call(this, folder);
          return sorter.applyCustomOrderToTreeItems(folder, original);
        };
        return true;
      }
    }
    return false;
  }

  private unpatchExplorerPrototype(): void {
    if (this.patchedProto && this.origGetSortedFolderItems) {
      this.patchedProto.getSortedFolderItems = this.origGetSortedFolderItems;
    }
    this.patchedProto = null;
    this.origGetSortedFolderItems = null;
  }

  /**
   * 返回与文件列表视图完全一致的排序后子项列表（供着色引擎与排序操作共同调用）
   */
  public getSortedChildren(folder: TFolder): TAbstractFile[] {
    const view = this.getFirstExplorerView();
    if (view && typeof view.getSortedFolderItems === "function") {
      try {
        const items = view.getSortedFolderItems(folder);
        if (Array.isArray(items)) {
          return items.map((item) => item.file).filter(Boolean);
        }
      } catch {
        // 回退至内置排序计算
      }
    }

    const baseSorted = [...folder.children].sort((a, b) => {
      const aIsFolder = a instanceof TFolder ? 0 : 1;
      const bIsFolder = b instanceof TFolder ? 0 : 1;
      if (aIsFolder !== bIsFolder) return aIsFolder - bIsFolder;
      return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });
    });

    return this.applyCustomOrderToFiles(folder, baseSorted);
  }

  private applyCustomOrderToTreeItems(
    folder: TFolder,
    items: ExplorerTreeItem[]
  ): ExplorerTreeItem[] {
    const settings = this.getSettings();
    if (!settings.enableCustomSort || items.length <= 1) {
      return items;
    }

    const folderKey = normalizeFolderPath(folder.path);
    const customList = settings.customOrder[folderKey];
    if (!customList || customList.length === 0) {
      return items;
    }

    const rankMap = new Map<string, number>();
    customList.forEach((name, idx) => rankMap.set(name, idx));

    const indexed = items.map((item, originalIdx) => ({
      item,
      originalIdx,
      isFolder: item.file instanceof TFolder,
      rank: rankMap.has(item.file.name)
        ? rankMap.get(item.file.name)!
        : Number.MAX_SAFE_INTEGER
    }));

    indexed.sort((a, b) => {
      if (!settings.allowMixFoldersAndFiles && a.isFolder !== b.isFolder) {
        return a.isFolder ? -1 : 1;
      }
      if (a.rank !== b.rank) {
        return a.rank - b.rank;
      }
      return a.originalIdx - b.originalIdx;
    });

    return indexed.map((entry) => entry.item);
  }

  private applyCustomOrderToFiles(
    folder: TFolder,
    files: TAbstractFile[]
  ): TAbstractFile[] {
    const wrapped = files.map((file) => ({ file }));
    return this.applyCustomOrderToTreeItems(folder, wrapped).map((x) => x.file);
  }

  public requestSortAll(): void {
    const leaves = this.app.workspace.getLeavesOfType("file-explorer");
    for (const leaf of leaves) {
      const view = leaf.view as unknown as InternalFileExplorerView;
      if (!view) continue;
      if (typeof view.requestSort === "function") {
        view.requestSort();
      } else if (typeof view.sort === "function") {
        view.sort();
      }
    }
  }

  /**
   * 编程式 / 拖拽移动某个文件或文件夹到目标项的前/后/内部
   */
  public async moveItem(
    sourcePath: string,
    targetPath: string,
    position: DropPosition
  ): Promise<boolean> {
    if (!sourcePath || !targetPath || sourcePath === targetPath) return false;

    const sourceFile = this.app.vault.getAbstractFileByPath(sourcePath);
    const targetFile = this.app.vault.getAbstractFileByPath(targetPath);
    if (!sourceFile || !targetFile) return false;

    // 防止把父文件夹移入自身或子孙文件夹
    if (sourceFile instanceof TFolder && isDescendantPath(sourceFile.path, targetFile.path)) {
      new Notice("不能把文件夹移动到它自己的子目录中");
      return false;
    }

    const settings = this.getSettings();

    // 情况 1：拖入目标文件夹内部
    if (position === "inside") {
      if (!(targetFile instanceof TFolder)) return false;
      const targetDirPath = normalizeFolderPath(targetFile.path);
      const sourceParentPath = normalizeFolderPath(sourceFile.parent?.path);
      if (sourceParentPath === targetDirPath) return false;

      const destPath = targetDirPath ? `${targetDirPath}/${sourceFile.name}` : sourceFile.name;
      if (this.app.vault.getAbstractFileByPath(destPath)) {
        new Notice(`目标文件夹已存在同名项：${sourceFile.name}`);
        return false;
      }

      await this.app.fileManager.renameFile(sourceFile, destPath);

      // 若目标目录已有自定义排序，则追加到末尾
      if (settings.customOrder[targetDirPath]) {
        const list = settings.customOrder[targetDirPath].filter((n) => n !== sourceFile.name);
        list.push(sourceFile.name);
        settings.customOrder[targetDirPath] = list;
        await this.saveSettings();
      }

      this.requestSortAll();
      this.onChanged();
      return true;
    }

    // 情况 2：插入目标项上方或下方
    const targetParent = targetFile.parent ?? this.app.vault.getRoot();
    const targetParentKey = normalizeFolderPath(targetParent.path);
    const sourceParentKey = normalizeFolderPath(sourceFile.parent?.path);

    // 如果跨目录拖拽，先执行 Obsidian 文件移动（自动维护双链）
    let activeSource = sourceFile;
    if (sourceParentKey !== targetParentKey) {
      const destPath = targetParentKey
        ? `${targetParentKey}/${sourceFile.name}`
        : sourceFile.name;
      if (this.app.vault.getAbstractFileByPath(destPath)) {
        new Notice(`目标文件夹已存在同名项：${sourceFile.name}`);
        return false;
      }
      await this.app.fileManager.renameFile(sourceFile, destPath);
      const moved = this.app.vault.getAbstractFileByPath(destPath);
      if (!moved) return false;
      activeSource = moved;
    }

    // 检查是否跨类型（文件夹 vs 笔记）排序
    const sourceIsFolder = activeSource instanceof TFolder;
    const targetIsFolder = targetFile instanceof TFolder;
    if (!settings.allowMixFoldersAndFiles && sourceIsFolder !== targetIsFolder) {
      if (!this.mixHintShown) {
        this.mixHintShown = true;
        new Notice("当前为“文件夹在前、笔记在后”模式，可在插件设置中开启“允许文件夹与笔记混排”");
      }
    }

    // 基于当前渲染顺序生成完整列表，确保未拖拽的其他项保持原位不跳动
    const currentOrderedNames = this.getSortedChildren(targetParent).map((f) => f.name);
    const withoutSource = currentOrderedNames.filter((name) => name !== activeSource.name);
    const targetIdx = withoutSource.indexOf(targetFile.name);
    if (targetIdx === -1) {
      withoutSource.push(activeSource.name);
    } else {
      const insertIdx = position === "before" ? targetIdx : targetIdx + 1;
      withoutSource.splice(insertIdx, 0, activeSource.name);
    }

    settings.customOrder[targetParentKey] = withoutSource;
    await this.saveSettings();
    this.requestSortAll();
    this.onChanged();
    return true;
  }

  /**
   * 在当前目录内按步长移动（支持右键菜单“上移/下移/置顶/置底”）
   */
  public async shiftItemInParent(
    file: TAbstractFile,
    action: "up" | "down" | "top" | "bottom"
  ): Promise<boolean> {
    const parent = file.parent ?? this.app.vault.getRoot();
    const parentKey = normalizeFolderPath(parent.path);
    const settings = this.getSettings();

    const ordered = this.getSortedChildren(parent);
    const isFolder = file instanceof TFolder;

    // 如果未开启混排，只在同类子集中移动，体验更直觉
    const names = ordered.map((f) => f.name);
    const currentIdx = names.indexOf(file.name);
    if (currentIdx === -1) return false;

    const peerIndices = settings.allowMixFoldersAndFiles
      ? ordered.map((_, i) => i)
      : ordered
          .map((item, i) => ({ item, i }))
          .filter((x) => (x.item instanceof TFolder) === isFolder)
          .map((x) => x.i);

    const posInPeers = peerIndices.indexOf(currentIdx);
    if (posInPeers === -1) return false;

    let targetPeerPos = posInPeers;
    if (action === "up") targetPeerPos = Math.max(0, posInPeers - 1);
    if (action === "down") targetPeerPos = Math.min(peerIndices.length - 1, posInPeers + 1);
    if (action === "top") targetPeerPos = 0;
    if (action === "bottom") targetPeerPos = peerIndices.length - 1;

    if (targetPeerPos === posInPeers) return false;

    const targetIdx = peerIndices[targetPeerPos];
    const nextNames = [...names];
    const [removed] = nextNames.splice(currentIdx, 1);
    nextNames.splice(targetIdx, 0, removed);

    settings.customOrder[parentKey] = nextNames;
    await this.saveSettings();
    this.requestSortAll();
    this.onChanged();
    return true;
  }

  public async setFolderOrder(parentPath: string, orderedNames: string[]): Promise<void> {
    const key = normalizeFolderPath(parentPath);
    const settings = this.getSettings();
    settings.customOrder[key] = [...orderedNames];
    await this.saveSettings();
    this.requestSortAll();
    this.onChanged();
  }

  public async resetFolderOrder(parentPath?: string): Promise<void> {
    const settings = this.getSettings();
    if (parentPath === undefined) {
      settings.customOrder = {};
    } else {
      delete settings.customOrder[normalizeFolderPath(parentPath)];
    }
    await this.saveSettings();
    this.requestSortAll();
    this.onChanged();
  }

  public getFolderOrder(parentPath = ""): string[] {
    const key = normalizeFolderPath(parentPath);
    const folder = key
      ? this.app.vault.getAbstractFileByPath(key)
      : this.app.vault.getRoot();
    if (folder instanceof TFolder) {
      return this.getSortedChildren(folder).map((f) => f.name);
    }
    return [...(this.getSettings().customOrder[key] ?? [])];
  }

  /**
   * 重命名或移动文件/文件夹时，同步更新 customOrder 与 folderColorOverrides，保证顺序与配色不丢失
   */
  public async handleVaultRename(file: TAbstractFile, oldPath: string): Promise<void> {
    const settings = this.getSettings();
    const oldInfo = splitParentAndName(oldPath);
    const newInfo = splitParentAndName(file.path);
    let dirty = false;

    if (oldInfo.parent === newInfo.parent) {
      // 同目录原地改名：保留原位
      const list = settings.customOrder[oldInfo.parent];
      if (list) {
        const idx = list.indexOf(oldInfo.name);
        if (idx !== -1) {
          list[idx] = newInfo.name;
          dirty = true;
        }
      }
    } else {
      // 跨目录移动：从旧父目录移除
      const oldList = settings.customOrder[oldInfo.parent];
      if (oldList) {
        const next = oldList.filter((n) => n !== oldInfo.name);
        if (next.length !== oldList.length) {
          settings.customOrder[oldInfo.parent] = next;
          dirty = true;
        }
      }
    }

    // 如果是文件夹改名或移动，迁移其自身及所有后代目录的排序键和单文件夹颜色覆盖
    if (file instanceof TFolder) {
      const oldPrefix = normalizeFolderPath(oldPath);
      const newPrefix = normalizeFolderPath(file.path);

      const migratedOrder: Record<string, string[]> = {};
      for (const [k, v] of Object.entries(settings.customOrder)) {
        if (k === oldPrefix) {
          migratedOrder[newPrefix] = v;
          dirty = true;
        } else if (oldPrefix && k.startsWith(`${oldPrefix}/`)) {
          migratedOrder[`${newPrefix}${k.slice(oldPrefix.length)}`] = v;
          dirty = true;
        } else {
          migratedOrder[k] = v;
        }
      }
      settings.customOrder = migratedOrder;

      const migratedColors: Record<string, string> = {};
      for (const [k, v] of Object.entries(settings.folderColorOverrides)) {
        if (k === oldPrefix) {
          migratedColors[newPrefix] = v;
          dirty = true;
        } else if (oldPrefix && k.startsWith(`${oldPrefix}/`)) {
          migratedColors[`${newPrefix}${k.slice(oldPrefix.length)}`] = v;
          dirty = true;
        } else {
          migratedColors[k] = v;
        }
      }
      settings.folderColorOverrides = migratedColors;
    }

    if (dirty) {
      await this.saveSettings();
      this.requestSortAll();
    }
    this.onChanged();
  }

  public async handleVaultDelete(file: TAbstractFile): Promise<void> {
    const settings = this.getSettings();
    const { parent, name } = splitParentAndName(file.path);
    let dirty = false;

    const list = settings.customOrder[parent];
    if (list) {
      const next = list.filter((n) => n !== name);
      if (next.length !== list.length) {
        settings.customOrder[parent] = next;
        dirty = true;
      }
    }

    if (file instanceof TFolder) {
      const prefix = normalizeFolderPath(file.path);
      for (const key of Object.keys(settings.customOrder)) {
        if (key === prefix || (prefix && key.startsWith(`${prefix}/`))) {
          delete settings.customOrder[key];
          dirty = true;
        }
      }
      for (const key of Object.keys(settings.folderColorOverrides)) {
        if (key === prefix || (prefix && key.startsWith(`${prefix}/`))) {
          delete settings.folderColorOverrides[key];
          dirty = true;
        }
      }
    }

    if (dirty) {
      await this.saveSettings();
    }
    this.onChanged();
  }

  /**
   * 绑定原生文件列表的捕获阶段拖拽事件
   */
  public attachDragListeners(): void {
    const containers = this.getFileExplorerContainers();
    const activeSet = new Set(containers);

    for (const [el, handlers] of this.boundContainers.entries()) {
      if (!activeSet.has(el)) {
        this.unbindContainer(el, handlers);
        this.boundContainers.delete(el);
      }
    }

    for (const container of containers) {
      if (this.boundContainers.has(container)) continue;

      const onDragStart = (e: DragEvent) => {
        if (!this.getSettings().enableCustomSort) return;
        const target = e.target as HTMLElement | null;
        const titleEl = target?.closest<HTMLElement>(
          ".nav-file-title[data-path], .nav-folder-title[data-path]"
        );
        const path = titleEl?.getAttribute("data-path");
        if (!path) {
          this.draggedPath = null;
          return;
        }
        this.draggedPath = path;
        titleEl?.classList.add("scs-dragging");
      };

      const onDragOver = (e: DragEvent) => {
        if (!this.getSettings().enableCustomSort || !this.draggedPath) return;

        const target = e.target as HTMLElement | null;
        const titleEl = target?.closest<HTMLElement>(
          ".nav-file-title[data-path], .nav-folder-title[data-path]"
        );
        if (!titleEl) {
          this.clearDragIndicator();
          return;
        }

        const targetPath = titleEl.getAttribute("data-path");
        if (!targetPath || targetPath === this.draggedPath) {
          this.clearDragIndicator();
          return;
        }

        // 不允许父文件夹拖到自己的子孙节点上
        const draggedAbstract = this.app.vault.getAbstractFileByPath(this.draggedPath);
        if (
          draggedAbstract instanceof TFolder &&
          isDescendantPath(this.draggedPath, targetPath)
        ) {
          this.clearDragIndicator();
          return;
        }

        const rect = titleEl.getBoundingClientRect();
        const relY = rect.height > 0 ? (e.clientY - rect.top) / rect.height : 0.5;
        const isTargetFolder = titleEl.classList.contains("nav-folder-title");

        let pos: DropPosition;
        if (isTargetFolder) {
          if (relY < 0.28) pos = "before";
          else if (relY > 0.72) pos = "after";
          else pos = "inside";
        } else {
          pos = relY < 0.5 ? "before" : "after";
        }

        // 阻止默认行为以允许自定义 drop，并抑制原生在 before/after 时错误触发父文件夹高亮
        e.preventDefault();
        if (pos === "before" || pos === "after") {
          e.stopPropagation();
        }
        if (e.dataTransfer) {
          e.dataTransfer.dropEffect = "move";
        }

        this.setDragIndicator(titleEl, targetPath, pos);
      };

      const onDragLeave = (e: DragEvent) => {
        if (!this.draggedPath) return;
        const related = e.relatedTarget as Node | null;
        if (!related || !container.contains(related)) {
          this.clearDragIndicator();
        }
      };

      const onDrop = (e: DragEvent) => {
        if (!this.getSettings().enableCustomSort || !this.draggedPath) return;
        if (!this.currentHoverPath || !this.currentDropPos) return;

        const sourcePath = this.draggedPath;
        const targetPath = this.currentHoverPath;
        const dropPos = this.currentDropPos;

        e.preventDefault();
        e.stopImmediatePropagation();

        this.resetDragState();
        void this.moveItem(sourcePath, targetPath, dropPos);
      };

      const onDragEnd = () => {
        this.resetDragState();
      };

      container.addEventListener("dragstart", onDragStart, true);
      container.addEventListener("dragover", onDragOver, true);
      container.addEventListener("dragleave", onDragLeave, true);
      container.addEventListener("drop", onDrop, true);
      container.addEventListener("dragend", onDragEnd, true);

      this.boundContainers.set(container, {
        dragstart: onDragStart,
        dragover: onDragOver,
        dragleave: onDragLeave,
        drop: onDrop,
        dragend: onDragEnd
      });
    }
  }

  private detachDragListeners(): void {
    for (const [el, handlers] of this.boundContainers.entries()) {
      this.unbindContainer(el, handlers);
    }
    this.boundContainers.clear();
  }

  private unbindContainer(
    el: HTMLElement,
    handlers: {
      dragstart: (e: DragEvent) => void;
      dragover: (e: DragEvent) => void;
      dragleave: (e: DragEvent) => void;
      drop: (e: DragEvent) => void;
      dragend: (e: DragEvent) => void;
    }
  ): void {
    el.removeEventListener("dragstart", handlers.dragstart, true);
    el.removeEventListener("dragover", handlers.dragover, true);
    el.removeEventListener("dragleave", handlers.dragleave, true);
    el.removeEventListener("drop", handlers.drop, true);
    el.removeEventListener("dragend", handlers.dragend, true);
  }

  private setDragIndicator(
    el: HTMLElement,
    targetPath: string,
    pos: DropPosition
  ): void {
    if (this.currentHoverEl && this.currentHoverEl !== el) {
      this.currentHoverEl.removeAttribute("data-scs-drop");
    }
    el.setAttribute("data-scs-drop", pos);
    this.currentHoverEl = el;
    this.currentHoverPath = targetPath;
    this.currentDropPos = pos;
  }

  private clearDragIndicator(): void {
    if (this.currentHoverEl) {
      this.currentHoverEl.removeAttribute("data-scs-drop");
    }
    this.currentHoverEl = null;
    this.currentHoverPath = null;
    this.currentDropPos = null;
  }

  private resetDragState(): void {
    this.clearDragIndicator();
    this.draggedPath = null;
    document.querySelectorAll(".scs-dragging").forEach((el) => {
      el.classList.remove("scs-dragging");
    });
  }

  private getFirstExplorerView(): InternalFileExplorerView | null {
    const leaves: WorkspaceLeaf[] = this.app.workspace.getLeavesOfType("file-explorer");
    return leaves.length > 0
      ? (leaves[0].view as unknown as InternalFileExplorerView)
      : null;
  }

  private getFileExplorerContainers(): HTMLElement[] {
    const leaves = this.app.workspace.getLeavesOfType("file-explorer");
    const result: HTMLElement[] = [];
    for (const leaf of leaves) {
      const view = leaf.view as unknown as InternalFileExplorerView;
      const el = view?.containerEl?.querySelector<HTMLElement>(".nav-files-container");
      if (el) result.push(el);
    }
    return result;
  }
}
