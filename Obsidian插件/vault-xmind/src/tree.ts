import { App, TAbstractFile, TFile, TFolder } from "obsidian";
import { DraftNodeState, FilterMode, MindNode, VaultXMindSettings } from "./types";

export const DRAFT_NODE_ID = "__vx_draft__";

export interface BuildTreeOptions {
  app: App;
  rootPath: string;
  settings: VaultXMindSettings;
  collapsedSet: Set<string>;
  expandedSet: Set<string>;
  folderPageLimits: Map<string, number>;
  draft: DraftNodeState | null;
}

const zhCollator = new Intl.Collator("zh-CN", { numeric: true, sensitivity: "base" });

function isExcluded(item: TAbstractFile, excludedNames: Set<string>): boolean {
  if (item.name.startsWith(".")) return true;
  if (excludedNames.has(item.name)) return true;
  return false;
}

function shouldIncludeFile(file: TFile, filterMode: FilterMode): boolean {
  if (filterMode === "folders") return false;
  if (filterMode === "markdown") return file.extension.toLowerCase() === "md";
  return true;
}

function defaultCompare(a: TAbstractFile, b: TAbstractFile): number {
  const aIsFolder = a instanceof TFolder ? 0 : 1;
  const bIsFolder = b instanceof TFolder ? 0 : 1;
  if (aIsFolder !== bIsFolder) return aIsFolder - bIsFolder;
  return zhCollator.compare(a.name, b.name);
}

export function sortChildrenWithCustomOrder(
  items: TAbstractFile[],
  customNames?: string[]
): TAbstractFile[] {
  if (!customNames || customNames.length === 0) {
    return [...items].sort(defaultCompare);
  }
  const rankMap = new Map<string, number>();
  customNames.forEach((name, idx) => rankMap.set(name, idx));

  return [...items].sort((a, b) => {
    const rankA = rankMap.get(a.name);
    const rankB = rankMap.get(b.name);
    if (rankA !== undefined && rankB !== undefined) {
      return rankA - rankB;
    }
    if (rankA !== undefined) return -1;
    if (rankB !== undefined) return 1;
    return defaultCompare(a, b);
  });
}

export function resolveRootFolder(app: App, rootPath: string): TFolder {
  if (!rootPath || rootPath === "/") {
    return app.vault.getRoot();
  }
  const found = app.vault.getAbstractFileByPath(rootPath);
  if (found instanceof TFolder) {
    return found;
  }
  return app.vault.getRoot();
}

export function buildMindTree(options: BuildTreeOptions): MindNode {
  const {
    app,
    rootPath,
    settings,
    collapsedSet,
    expandedSet,
    folderPageLimits,
    draft
  } = options;

  const excludedSet = new Set(settings.excludedNames);
  const rootFolder = resolveRootFolder(app, rootPath);
  const isVaultRoot = rootFolder.path === "/" || rootFolder.path === "";

  function isFolderCollapsed(folderPath: string, depth: number, childCount: number): boolean {
    if (depth === 0) return false;
    // 如果正在该文件夹下创建草稿节点，必须强制展开
    if (draft && draft.parentPath === folderPath) return false;
    if (expandedSet.has(folderPath)) return false;
    if (collapsedSet.has(folderPath)) return true;
    // 默认保护：第 2 层及以下，或直属子项非常多的目录，默认折叠保持画面整洁
    if (depth >= 2) return true;
    if (childCount > settings.autoCollapseThreshold) return true;
    return false;
  }

  function convertFolder(folder: TFolder, depth: number, parentPath: string | null): MindNode {
    const normalizedPath = folder.path === "/" ? "" : folder.path;
    const customNames = settings.customOrder?.[normalizedPath];
    const visibleItems = sortChildrenWithCustomOrder(
      folder.children.filter((child) => {
        if (isExcluded(child, excludedSet)) return false;
        if (child instanceof TFolder) return true;
        if (child instanceof TFile) return shouldIncludeFile(child, settings.filterMode);
        return false;
      }),
      customNames
    );

    const collapsed = isFolderCollapsed(normalizedPath, depth, visibleItems.length);
    const children: MindNode[] = [];

    if (!collapsed) {
      const limit = folderPageLimits.get(normalizedPath) ?? settings.pageSize;
      const sliced = visibleItems.slice(0, limit);

      for (const item of sliced) {
        if (item instanceof TFolder) {
          children.push(convertFolder(item, depth + 1, normalizedPath));
        } else if (item instanceof TFile) {
          children.push({
            id: item.path,
            path: item.path,
            parentPath: normalizedPath,
            name: item.name,
            displayName: item.extension.toLowerCase() === "md" ? item.basename : item.name,
            kind: "file",
            extension: item.extension.toLowerCase(),
            depth: depth + 1,
            collapsed: false,
            totalChildrenCount: 0,
            children: []
          });
        }
      }

      // 如果正在这个目录里行内新建，按指定位置插入草稿节点
      if (draft && draft.parentPath === normalizedPath) {
        const draftNode: MindNode = {
          id: DRAFT_NODE_ID,
          path: DRAFT_NODE_ID,
          parentPath: normalizedPath,
          name: "",
          displayName: "",
          kind: "draft",
          draftKind: draft.kind,
          depth: depth + 1,
          collapsed: false,
          totalChildrenCount: 0,
          children: []
        };

        if (draft.insertAfterPath) {
          const idx = children.findIndex((c) => c.path === draft.insertAfterPath);
          if (idx !== -1) {
            children.splice(idx + 1, 0, draftNode);
          } else {
            children.push(draftNode);
          }
        } else {
          // 文件夹新建插到文件夹区末尾，笔记新建插到末尾
          if (draft.kind === "folder") {
            let lastFolderIdx = -1;
            for (let i = 0; i < children.length; i++) {
              if (children[i].kind === "folder") lastFolderIdx = i;
            }
            children.splice(lastFolderIdx + 1, 0, draftNode);
          } else {
            children.push(draftNode);
          }
        }
      }

      const remaining = visibleItems.length - sliced.length;
      if (remaining > 0) {
        children.push({
          id: `__vx_more__:${normalizedPath}`,
          path: normalizedPath,
          parentPath: normalizedPath,
          name: `+ 显示更多（剩余 ${remaining} 项）`,
          displayName: `+ 显示更多（剩余 ${remaining} 项）`,
          kind: "more",
          depth: depth + 1,
          collapsed: false,
          totalChildrenCount: remaining,
          hiddenChildrenCount: remaining,
          children: []
        });
      }
    }

    return {
      id: normalizedPath || "__vx_root__",
      path: normalizedPath,
      parentPath,
      name: isVaultRoot && depth === 0 ? app.vault.getName() : folder.name,
      displayName: isVaultRoot && depth === 0 ? app.vault.getName() : folder.name,
      kind: "folder",
      depth,
      collapsed,
      totalChildrenCount: visibleItems.length,
      children
    };
  }

  return convertFolder(rootFolder, 0, null);
}
