var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/main.ts
var main_exports = {};
__export(main_exports, {
  default: () => VaultXMindPlugin
});
module.exports = __toCommonJS(main_exports);
var import_obsidian4 = require("obsidian");

// src/fileOps.ts
var import_obsidian = require("obsidian");
var INVALID_CHARS_RE = /[\\/:*?"<>|]/;
function joinVaultPath(parentPath, name) {
  const cleanName = name.trim();
  if (!parentPath || parentPath === "/") {
    return (0, import_obsidian.normalizePath)(cleanName);
  }
  return (0, import_obsidian.normalizePath)(`${parentPath}/${cleanName}`);
}
function validateItemName(rawName) {
  const trimmed = rawName.trim();
  if (!trimmed) {
    return "\u540D\u79F0\u4E0D\u80FD\u4E3A\u7A7A";
  }
  if (trimmed === "." || trimmed === "..") {
    return "\u540D\u79F0\u4E0D\u80FD\u4E3A . \u6216 ..";
  }
  if (INVALID_CHARS_RE.test(trimmed)) {
    return '\u540D\u79F0\u4E0D\u80FD\u5305\u542B \\ / : * ? " < > |';
  }
  return null;
}
function getParentPath(filePath) {
  const idx = filePath.lastIndexOf("/");
  return idx === -1 ? "" : filePath.slice(0, idx);
}
function isDescendantPath(ancestorPath, candidatePath) {
  if (!ancestorPath) return true;
  if (ancestorPath === candidatePath) return true;
  return candidatePath.startsWith(`${ancestorPath}/`);
}
async function createNoteInFolder(app, parentPath, rawName) {
  const err = validateItemName(rawName);
  if (err) {
    new import_obsidian.Notice(err);
    return null;
  }
  let fileName = rawName.trim();
  if (!fileName.includes(".")) {
    fileName = `${fileName}.md`;
  }
  const targetPath = joinVaultPath(parentPath, fileName);
  if (app.vault.getAbstractFileByPath(targetPath)) {
    new import_obsidian.Notice(`\u5DF2\u5B58\u5728\u540C\u540D\u6587\u4EF6\uFF1A${fileName}`);
    return null;
  }
  try {
    const created = await app.vault.create(targetPath, "");
    new import_obsidian.Notice(`\u5DF2\u65B0\u5EFA\u7B14\u8BB0\uFF1A${created.basename}`);
    return created;
  } catch (error) {
    console.error("[Vault XMind] createNoteInFolder error:", error);
    new import_obsidian.Notice(`\u65B0\u5EFA\u7B14\u8BB0\u5931\u8D25\uFF1A${String(error)}`);
    return null;
  }
}
async function createFolderInFolder(app, parentPath, rawName) {
  const err = validateItemName(rawName);
  if (err) {
    new import_obsidian.Notice(err);
    return null;
  }
  const folderName = rawName.trim();
  const targetPath = joinVaultPath(parentPath, folderName);
  if (app.vault.getAbstractFileByPath(targetPath)) {
    new import_obsidian.Notice(`\u5DF2\u5B58\u5728\u540C\u540D\u6587\u4EF6\u5939\uFF1A${folderName}`);
    return null;
  }
  try {
    await app.vault.createFolder(targetPath);
    const created = app.vault.getAbstractFileByPath(targetPath);
    new import_obsidian.Notice(`\u5DF2\u65B0\u5EFA\u6587\u4EF6\u5939\uFF1A${folderName}`);
    return created instanceof import_obsidian.TFolder ? created : null;
  } catch (error) {
    console.error("[Vault XMind] createFolderInFolder error:", error);
    new import_obsidian.Notice(`\u65B0\u5EFA\u6587\u4EF6\u5939\u5931\u8D25\uFF1A${String(error)}`);
    return null;
  }
}
async function renameAbstractFile(app, target, rawNewName) {
  const err = validateItemName(rawNewName);
  if (err) {
    new import_obsidian.Notice(err);
    return null;
  }
  let nextName = rawNewName.trim();
  if (target instanceof import_obsidian.TFile && target.extension && !nextName.includes(".")) {
    nextName = `${nextName}.${target.extension}`;
  }
  const parentPath = target.parent ? target.parent.path : "";
  const normalizedParent = parentPath === "/" ? "" : parentPath;
  const newPath = joinVaultPath(normalizedParent, nextName);
  if (newPath === target.path) {
    return target.path;
  }
  if (app.vault.getAbstractFileByPath(newPath)) {
    new import_obsidian.Notice(`\u540C\u76EE\u5F55\u4E0B\u5DF2\u5B58\u5728\u300C${nextName}\u300D`);
    return null;
  }
  try {
    await app.fileManager.renameFile(target, newPath);
    new import_obsidian.Notice(`\u5DF2\u91CD\u547D\u540D\u4E3A\uFF1A${nextName}`);
    return newPath;
  } catch (error) {
    console.error("[Vault XMind] renameAbstractFile error:", error);
    new import_obsidian.Notice(`\u91CD\u547D\u540D\u5931\u8D25\uFF1A${String(error)}`);
    return null;
  }
}
function canMoveToFolder(source, targetFolderPath) {
  const normalizedTarget = targetFolderPath === "/" ? "" : targetFolderPath;
  const currentParent = source.parent ? source.parent.path === "/" ? "" : source.parent.path : "";
  if (currentParent === normalizedTarget) {
    return { ok: false, reason: "\u5DF2\u5728\u8BE5\u6587\u4EF6\u5939\u5185" };
  }
  if (source instanceof import_obsidian.TFolder) {
    if (source.path === normalizedTarget || isDescendantPath(source.path, normalizedTarget)) {
      return { ok: false, reason: "\u4E0D\u80FD\u5C06\u6587\u4EF6\u5939\u79FB\u52A8\u5230\u81EA\u8EAB\u6216\u5176\u5B50\u6587\u4EF6\u5939\u4E2D" };
    }
  }
  return { ok: true };
}
async function moveAbstractFile(app, source, targetFolderPath) {
  const check = canMoveToFolder(source, targetFolderPath);
  if (!check.ok) {
    if (check.reason) new import_obsidian.Notice(check.reason);
    return null;
  }
  const normalizedTarget = targetFolderPath === "/" ? "" : targetFolderPath;
  const destPath = joinVaultPath(normalizedTarget, source.name);
  if (app.vault.getAbstractFileByPath(destPath)) {
    new import_obsidian.Notice(`\u76EE\u6807\u6587\u4EF6\u5939\u4E2D\u5DF2\u5B58\u5728\u300C${source.name}\u300D`);
    return null;
  }
  try {
    await app.fileManager.renameFile(source, destPath);
    const destLabel = normalizedTarget || app.vault.getName();
    new import_obsidian.Notice(`\u5DF2\u79FB\u52A8\u300C${source.name}\u300D\u2192\u300C${destLabel}\u300D`);
    return destPath;
  } catch (error) {
    console.error("[Vault XMind] moveAbstractFile error:", error);
    new import_obsidian.Notice(`\u79FB\u52A8\u5931\u8D25\uFF1A${String(error)}`);
    return null;
  }
}
async function openNoteFromMindMap(app, file, mindMapLeaf, preferSplit) {
  const existingLeaves = app.workspace.getLeavesOfType("markdown");
  for (const leaf2 of existingLeaves) {
    const viewState = leaf2.getViewState();
    if (viewState?.state?.file === file.path) {
      app.workspace.setActiveLeaf(leaf2, { focus: true });
      return;
    }
  }
  if (preferSplit) {
    const otherLeaf = existingLeaves.find((leaf2) => leaf2 !== mindMapLeaf);
    if (otherLeaf) {
      await otherLeaf.openFile(file, { active: true });
      app.workspace.setActiveLeaf(otherLeaf, { focus: true });
      return;
    }
    const newLeaf = app.workspace.getLeaf("split", "vertical");
    await newLeaf.openFile(file, { active: true });
    app.workspace.setActiveLeaf(newLeaf, { focus: true });
    return;
  }
  const leaf = app.workspace.getLeaf("tab");
  await leaf.openFile(file, { active: true });
  app.workspace.setActiveLeaf(leaf, { focus: true });
}
function revealInFileExplorer(app, target) {
  const fileExplorerLeaves = app.workspace.getLeavesOfType("file-explorer");
  if (fileExplorerLeaves.length > 0) {
    const explorerView = fileExplorerLeaves[0].view;
    if (typeof explorerView?.revealInFolder === "function") {
      explorerView.revealInFolder(target);
      app.workspace.revealLeaf(fileExplorerLeaves[0]);
      return;
    }
  }
  new import_obsidian.Notice("\u672A\u627E\u5230\u5DE6\u4FA7\u6587\u4EF6\u5217\u8868\u9762\u677F");
}
var ConfirmTrashModal = class extends import_obsidian.Modal {
  constructor(app, target, onConfirm) {
    super(app);
    this.targetName = target.name;
    this.isFolder = target instanceof import_obsidian.TFolder;
    this.onConfirm = onConfirm;
  }
  onOpen() {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("vx-confirm-modal");
    contentEl.createEl("h3", {
      text: this.isFolder ? "\u79FB\u5165\u5E9F\u7EB8\u7BD3\uFF08\u6587\u4EF6\u5939\uFF09" : "\u79FB\u5165\u5E9F\u7EB8\u7BD3\uFF08\u7B14\u8BB0\uFF09"
    });
    contentEl.createEl("p", {
      text: this.isFolder ? `\u786E\u5B9A\u8981\u5C06\u6587\u4EF6\u5939\u300C${this.targetName}\u300D\u53CA\u5176\u5185\u90E8\u6240\u6709\u5185\u5BB9\u79FB\u5165\u5E9F\u7EB8\u7BD3\u5417\uFF1F\u4F60\u53EF\u4EE5\u5728\u7CFB\u7EDF\u5E9F\u7EB8\u7BD3\u4E2D\u6062\u590D\u3002` : `\u786E\u5B9A\u8981\u5C06\u300C${this.targetName}\u300D\u79FB\u5165\u5E9F\u7EB8\u7BD3\u5417\uFF1F\u4F60\u53EF\u4EE5\u5728\u7CFB\u7EDF\u5E9F\u7EB8\u7BD3\u4E2D\u6062\u590D\u3002`
    });
    const btnRow = contentEl.createDiv({ cls: "vx-confirm-actions" });
    const cancelBtn = btnRow.createEl("button", { text: "\u53D6\u6D88" });
    cancelBtn.addEventListener("click", () => this.close());
    const confirmBtn = btnRow.createEl("button", {
      text: "\u79FB\u5165\u5E9F\u7EB8\u7BD3",
      cls: "mod-warning"
    });
    confirmBtn.addEventListener("click", async () => {
      confirmBtn.disabled = true;
      await this.onConfirm();
      this.close();
    });
  }
  onClose() {
    this.contentEl.empty();
  }
};

// src/types.ts
var DEFAULT_SETTINGS = {
  layoutMode: "right",
  filterMode: "markdown",
  lastRootPath: "",
  openInSplit: true,
  pageSize: 60,
  autoCollapseThreshold: 35,
  excludedNames: [".obsidian", ".git", ".trash", ".agents", ".DS_Store", "node_modules"],
  collapsedPaths: [],
  expandedPaths: [],
  customOrder: {},
  showShortcutHint: true,
  escToggleFocus: true,
  autoHotReload: true
};

// src/view.ts
var import_obsidian3 = require("obsidian");

// src/layout.ts
var BRANCH_COLORS = [
  "#4F6EF7",
  // 靛蓝
  "#10B981",
  // 翠绿
  "#F59E0B",
  // 琥珀橙
  "#EC4899",
  // 玫红
  "#8B5CF6",
  // 紫罗兰
  "#06B6D4",
  // 青碧
  "#EF4444",
  // 珊瑚红
  "#6366F1"
  // 蓝紫
];
var LEVEL_GAP_X = 54;
var SIBLING_GAP_Y = 12;
var ROOT_BRANCH_GAP_Y = 18;
var measureCtx = null;
var cachedFontFamily = null;
function getUiFontFamily() {
  if (cachedFontFamily) return cachedFontFamily;
  try {
    const computed = window.getComputedStyle(document.body).fontFamily;
    cachedFontFamily = computed || '-apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif';
  } catch {
    cachedFontFamily = '-apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif';
  }
  return cachedFontFamily;
}
function measureExactTextWidth(text, fontSize, fontWeight) {
  if (!text) return 0;
  if (!measureCtx && typeof document !== "undefined") {
    const canvas = document.createElement("canvas");
    measureCtx = canvas.getContext("2d");
  }
  if (measureCtx) {
    measureCtx.font = `${fontWeight} ${fontSize}px ${getUiFontFamily()}`;
    const measured = measureCtx.measureText(text).width;
    return Math.ceil(measured * 1.03);
  }
  let width = 0;
  for (const ch of text) {
    width += ch.charCodeAt(0) > 255 ? fontSize * 1.05 : fontSize * 0.62;
  }
  return Math.ceil(width);
}
function measureNodeSize(node) {
  if (node.kind === "draft") {
    return { width: 236, height: 36 };
  }
  if (node.kind === "more") {
    const textW2 = measureExactTextWidth(node.displayName, 12, 400);
    return {
      width: Math.max(120, textW2 + 28),
      height: 30
    };
  }
  const baseChromeW = 56;
  if (node.depth === 0) {
    const textW2 = measureExactTextWidth(node.displayName, 15.5, 700);
    return {
      width: Math.max(96, textW2 + baseChromeW + 12),
      height: 48
    };
  }
  const badgeText = node.kind === "folder" ? String(node.totalChildrenCount) : "";
  const badgeW = node.kind === "folder" ? Math.max(22, measureExactTextWidth(badgeText, 11, 500) + 14) + 8 : 0;
  if (node.depth === 1) {
    const textW2 = measureExactTextWidth(node.displayName, 13.8, 600);
    return {
      width: Math.max(76, textW2 + baseChromeW + badgeW),
      height: 38
    };
  }
  const fontWeight = node.kind === "folder" ? 550 : 400;
  const textW = measureExactTextWidth(node.displayName, 13, fontWeight);
  return {
    width: Math.max(68, textW + baseChromeW + badgeW),
    height: 33
  };
}
function measureSubtree(node) {
  const { width, height } = measureNodeSize(node);
  const childEntries = node.children.map(measureSubtree);
  if (childEntries.length === 0) {
    return { node, width, height, subtreeHeight: height, children: [] };
  }
  const gap = node.depth === 0 ? ROOT_BRANCH_GAP_Y : SIBLING_GAP_Y;
  const childrenTotalH = childEntries.reduce((sum, c) => sum + c.subtreeHeight, 0) + gap * (childEntries.length - 1);
  return {
    node,
    width,
    height,
    subtreeHeight: Math.max(height, childrenTotalH),
    children: childEntries
  };
}
function buildCurvePath(from, to) {
  const side = to.side;
  const startX = side === 1 ? from.x + from.width : from.x;
  const startY = from.y + from.height / 2;
  const endX = side === 1 ? to.x : to.x + to.width;
  const endY = to.y + to.height / 2;
  const dx = Math.abs(endX - startX);
  const cpOffset = Math.max(24, dx * 0.52);
  const cp1X = startX + side * cpOffset;
  const cp2X = endX - side * cpOffset;
  return `M ${startX} ${startY} C ${cp1X} ${startY}, ${cp2X} ${endY}, ${endX} ${endY}`;
}
function computeMindMapLayout(root, mode) {
  const rootMeasure = measureSubtree(root);
  const nodes = [];
  const edges = [];
  const nodeMap = /* @__PURE__ */ new Map();
  const rootX = -rootMeasure.width / 2;
  const rootY = -rootMeasure.height / 2;
  const rootPos = {
    node: root,
    x: rootX,
    y: rootY,
    width: rootMeasure.width,
    height: rootMeasure.height,
    side: 1,
    branchIndex: -1,
    color: "#3B82F6",
    parentId: null
  };
  nodes.push(rootPos);
  nodeMap.set(root.id, rootPos);
  function layoutSubtree(entry, parentPos, anchorX, topY, side, branchIndex, color) {
    const nodeY = topY + (entry.subtreeHeight - entry.height) / 2;
    const nodeX = side === 1 ? anchorX : anchorX - entry.width;
    const pos = {
      node: entry.node,
      x: nodeX,
      y: nodeY,
      width: entry.width,
      height: entry.height,
      side,
      branchIndex,
      color,
      parentId: parentPos.node.id
    };
    nodes.push(pos);
    nodeMap.set(entry.node.id, pos);
    edges.push({
      id: `${parentPos.node.id}->${entry.node.id}`,
      fromId: parentPos.node.id,
      toId: entry.node.id,
      pathData: buildCurvePath(parentPos, pos),
      color,
      depth: entry.node.depth
    });
    if (entry.children.length === 0) return;
    const gap = SIBLING_GAP_Y;
    const totalChildrenH = entry.children.reduce((sum, c) => sum + c.subtreeHeight, 0) + gap * (entry.children.length - 1);
    let cursorY = topY + (entry.subtreeHeight - totalChildrenH) / 2;
    const nextAnchorX = side === 1 ? nodeX + entry.width + LEVEL_GAP_X : nodeX - LEVEL_GAP_X;
    let subFolderColorIdx = 0;
    for (const child of entry.children) {
      let childColor = color;
      if (child.node.depth === 2 && child.node.kind === "folder") {
        childColor = BRANCH_COLORS[(branchIndex + subFolderColorIdx) % BRANCH_COLORS.length];
        subFolderColorIdx += 1;
      }
      layoutSubtree(child, pos, nextAnchorX, cursorY, side, branchIndex, childColor);
      cursorY += child.subtreeHeight + gap;
    }
  }
  function layoutRootSide(entries, side) {
    if (entries.length === 0) return;
    const gap = ROOT_BRANCH_GAP_Y;
    const totalH = entries.reduce((sum, item) => sum + item.entry.subtreeHeight, 0) + gap * (entries.length - 1);
    let cursorY = -totalH / 2;
    const anchorX = side === 1 ? rootX + rootMeasure.width + LEVEL_GAP_X + 10 : rootX - LEVEL_GAP_X - 10;
    for (const { entry, branchIndex } of entries) {
      const color = BRANCH_COLORS[branchIndex % BRANCH_COLORS.length];
      layoutSubtree(entry, rootPos, anchorX, cursorY, side, branchIndex, color);
      cursorY += entry.subtreeHeight + gap;
    }
  }
  if (mode === "right" || rootMeasure.children.length <= 2) {
    const rightList = rootMeasure.children.map((entry, idx) => ({ entry, branchIndex: idx }));
    layoutRootSide(rightList, 1);
  } else {
    const rightList = [];
    const leftList = [];
    let rightH = 0;
    let leftH = 0;
    rootMeasure.children.forEach((entry, idx) => {
      if (rightH <= leftH) {
        rightList.push({ entry, branchIndex: idx });
        rightH += entry.subtreeHeight + ROOT_BRANCH_GAP_Y;
      } else {
        leftList.push({ entry, branchIndex: idx });
        leftH += entry.subtreeHeight + ROOT_BRANCH_GAP_Y;
      }
    });
    layoutRootSide(rightList, 1);
    layoutRootSide(leftList, -1);
  }
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const n of nodes) {
    minX = Math.min(minX, n.x);
    maxX = Math.max(maxX, n.x + n.width);
    minY = Math.min(minY, n.y);
    maxY = Math.max(maxY, n.y + n.height);
  }
  if (!Number.isFinite(minX)) {
    minX = -100;
    maxX = 100;
    minY = -50;
    maxY = 50;
  }
  return {
    nodes,
    edges,
    nodeMap,
    bounds: {
      minX,
      maxX,
      minY,
      maxY,
      width: maxX - minX,
      height: maxY - minY
    }
  };
}

// src/tree.ts
var import_obsidian2 = require("obsidian");
var DRAFT_NODE_ID = "__vx_draft__";
var zhCollator = new Intl.Collator("zh-CN", { numeric: true, sensitivity: "base" });
function isExcluded(item, excludedNames) {
  if (item.name.startsWith(".")) return true;
  if (excludedNames.has(item.name)) return true;
  return false;
}
function shouldIncludeFile(file, filterMode) {
  if (filterMode === "folders") return false;
  if (filterMode === "markdown") return file.extension.toLowerCase() === "md";
  return true;
}
function defaultCompare(a, b) {
  const aIsFolder = a instanceof import_obsidian2.TFolder ? 0 : 1;
  const bIsFolder = b instanceof import_obsidian2.TFolder ? 0 : 1;
  if (aIsFolder !== bIsFolder) return aIsFolder - bIsFolder;
  return zhCollator.compare(a.name, b.name);
}
function sortChildrenWithCustomOrder(items, customNames) {
  if (!customNames || customNames.length === 0) {
    return [...items].sort(defaultCompare);
  }
  const rankMap = /* @__PURE__ */ new Map();
  customNames.forEach((name, idx) => rankMap.set(name, idx));
  return [...items].sort((a, b) => {
    const rankA = rankMap.get(a.name);
    const rankB = rankMap.get(b.name);
    if (rankA !== void 0 && rankB !== void 0) {
      return rankA - rankB;
    }
    if (rankA !== void 0) return -1;
    if (rankB !== void 0) return 1;
    return defaultCompare(a, b);
  });
}
function resolveRootFolder(app, rootPath) {
  if (!rootPath || rootPath === "/") {
    return app.vault.getRoot();
  }
  const found = app.vault.getAbstractFileByPath(rootPath);
  if (found instanceof import_obsidian2.TFolder) {
    return found;
  }
  return app.vault.getRoot();
}
function buildMindTree(options) {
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
  function isFolderCollapsed(folderPath, depth, childCount) {
    if (depth === 0) return false;
    if (draft && draft.parentPath === folderPath) return false;
    if (expandedSet.has(folderPath)) return false;
    if (collapsedSet.has(folderPath)) return true;
    if (depth >= 2) return true;
    if (childCount > settings.autoCollapseThreshold) return true;
    return false;
  }
  function convertFolder(folder, depth, parentPath) {
    const normalizedPath = folder.path === "/" ? "" : folder.path;
    const customNames = settings.customOrder?.[normalizedPath];
    const visibleItems = sortChildrenWithCustomOrder(
      folder.children.filter((child) => {
        if (isExcluded(child, excludedSet)) return false;
        if (child instanceof import_obsidian2.TFolder) return true;
        if (child instanceof import_obsidian2.TFile) return shouldIncludeFile(child, settings.filterMode);
        return false;
      }),
      customNames
    );
    const collapsed = isFolderCollapsed(normalizedPath, depth, visibleItems.length);
    const children = [];
    if (!collapsed) {
      const limit = folderPageLimits.get(normalizedPath) ?? settings.pageSize;
      const sliced = visibleItems.slice(0, limit);
      for (const item of sliced) {
        if (item instanceof import_obsidian2.TFolder) {
          children.push(convertFolder(item, depth + 1, normalizedPath));
        } else if (item instanceof import_obsidian2.TFile) {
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
      if (draft && draft.parentPath === normalizedPath) {
        const draftNode = {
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
          name: `+ \u663E\u793A\u66F4\u591A\uFF08\u5269\u4F59 ${remaining} \u9879\uFF09`,
          displayName: `+ \u663E\u793A\u66F4\u591A\uFF08\u5269\u4F59 ${remaining} \u9879\uFF09`,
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

// src/view.ts
var VIEW_TYPE_VAULT_XMIND = "vault-xmind-view";
var VaultXMindView = class extends import_obsidian3.ItemView {
  constructor(leaf, plugin) {
    super(leaf);
    this.folderPageLimits = /* @__PURE__ */ new Map();
    this.currentTree = null;
    this.currentLayout = null;
    this.selectedId = null;
    this.renamingId = null;
    this.draftState = null;
    this.cutSourcePath = null;
    this.searchQuery = "";
    this.searchMatches = [];
    this.searchIndex = -1;
    // 画布变换参数
    this.scale = 1;
    this.panX = 0;
    this.panY = 0;
    this.hasInitialFit = false;
    // 平移 / 拖拽状态
    this.isPanning = false;
    this.panStartX = 0;
    this.panStartY = 0;
    this.panOriginX = 0;
    this.panOriginY = 0;
    this.dragState = null;
    this.suppressNextClick = false;
    this.refreshTimer = null;
    this.pendingSelectPath = null;
    this.plugin = plugin;
    this.rootPath = plugin.settings.lastRootPath || "";
    this.collapsedSet = new Set(plugin.settings.collapsedPaths || []);
    this.expandedSet = new Set(plugin.settings.expandedPaths || []);
  }
  getViewType() {
    return VIEW_TYPE_VAULT_XMIND;
  }
  getDisplayText() {
    if (!this.rootPath) {
      return `XMind \xB7 ${this.app.vault.getName()}`;
    }
    const parts = this.rootPath.split("/");
    return `XMind \xB7 ${parts[parts.length - 1]}`;
  }
  getIcon() {
    return "git-fork";
  }
  async setState(state, result) {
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
  getState() {
    return {
      rootPath: this.rootPath
    };
  }
  setRootFolder(folderPath) {
    const normalized = folderPath === "/" ? "" : folderPath;
    this.rootPath = normalized;
    this.hasInitialFit = false;
    this.selectedId = null;
    this.draftState = null;
    this.renamingId = null;
    this.plugin.settings.lastRootPath = normalized;
    void this.plugin.saveSettings();
    this.leaf.updateHeader?.();
    this.renderTree(true);
  }
  focusFromNote(activeFilePath) {
    if (activeFilePath && this.currentLayout?.nodeMap.has(activeFilePath)) {
      this.selectNode(activeFilePath, true);
    }
    window.requestAnimationFrame(() => {
      this.viewportEl?.focus();
    });
  }
  hasActiveInputOrOverlay() {
    if (this.draftState || this.renamingId) return true;
    const activeEl = document.activeElement;
    if (activeEl && this.rootEl?.contains(activeEl)) {
      const tag = activeEl.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return true;
    }
    return false;
  }
  tryConsumeEscapeInternally() {
    if (this.hasActiveInputOrOverlay()) return true;
    if (this.cutSourcePath) {
      this.cutSourcePath = null;
      new import_obsidian3.Notice("\u5DF2\u53D6\u6D88\u526A\u5207");
      this.renderTree(false);
      return true;
    }
    return false;
  }
  getSelectedFile() {
    const selected = this.getSelectedPositionedNode();
    if (!selected || selected.node.kind !== "file") return null;
    const f = this.app.vault.getAbstractFileByPath(selected.node.path);
    return f instanceof import_obsidian3.TFile ? f : null;
  }
  async onOpen() {
    this.contentEl.empty();
    this.contentEl.addClass("vx-view-content");
    this.rootEl = this.contentEl.createDiv({ cls: "vx-root" });
    this.buildToolbar();
    this.buildViewport();
    this.buildShortcutHint();
    this.registerVaultListeners();
    this.registerInteractionEvents();
    window.requestAnimationFrame(() => {
      this.renderTree(true);
    });
  }
  async onClose() {
    if (this.refreshTimer !== null) {
      window.clearTimeout(this.refreshTimer);
      this.refreshTimer = null;
    }
    this.cleanupDrag();
    this.contentEl.empty();
  }
  // ======================== 工具栏 ========================
  buildToolbar() {
    this.toolbarEl = this.rootEl.createDiv({ cls: "vx-toolbar" });
    const leftGroup = this.toolbarEl.createDiv({ cls: "vx-toolbar-left" });
    const homeBtn = leftGroup.createEl("button", {
      cls: "vx-icon-btn",
      attr: { "aria-label": "\u67E5\u770B\u6574\u4E2A\u7B14\u8BB0\u5E93" }
    });
    (0, import_obsidian3.setIcon)(homeBtn, "home");
    homeBtn.addEventListener("click", () => this.setRootFolder(""));
    this.breadcrumbEl = leftGroup.createDiv({ cls: "vx-breadcrumb" });
    const searchGroup = this.toolbarEl.createDiv({ cls: "vx-search-box" });
    const searchIcon = searchGroup.createSpan({ cls: "vx-search-icon" });
    (0, import_obsidian3.setIcon)(searchIcon, "search");
    this.searchInputEl = searchGroup.createEl("input", {
      type: "text",
      cls: "vx-search-input",
      placeholder: "\u641C\u7D22\u7B14\u8BB0\u6216\u6587\u4EF6\u5939\u2026 (\u2318F)"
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
    const rightGroup = this.toolbarEl.createDiv({ cls: "vx-toolbar-right" });
    const newNoteBtn = rightGroup.createEl("button", {
      cls: "vx-btn vx-btn-primary",
      attr: { "aria-label": "\u5728\u5F53\u524D\u9009\u4E2D\u6587\u4EF6\u5939\u4E0B\u65B0\u5EFA\u7B14\u8BB0 (Tab)" }
    });
    (0, import_obsidian3.setIcon)(newNoteBtn.createSpan({ cls: "vx-btn-ico" }), "file-plus-2");
    newNoteBtn.createSpan({ text: "\u65B0\u5EFA\u7B14\u8BB0" });
    newNoteBtn.addEventListener("click", () => this.startInlineCreate("file", "child"));
    const newFolderBtn = rightGroup.createEl("button", {
      cls: "vx-btn",
      attr: { "aria-label": "\u5728\u5F53\u524D\u9009\u4E2D\u6587\u4EF6\u5939\u4E0B\u65B0\u5EFA\u5B50\u6587\u4EF6\u5939 (Shift+Tab)" }
    });
    (0, import_obsidian3.setIcon)(newFolderBtn.createSpan({ cls: "vx-btn-ico" }), "folder-plus");
    newFolderBtn.createSpan({ text: "\u65B0\u5EFA\u6587\u4EF6\u5939" });
    newFolderBtn.addEventListener("click", () => this.startInlineCreate("folder", "child"));
    rightGroup.createDiv({ cls: "vx-divider" });
    const layoutBtn = rightGroup.createEl("button", {
      cls: "vx-btn",
      attr: { "aria-label": "\u5207\u6362\u5E03\u5C40\uFF1A\u5411\u53F3\u903B\u8F91\u56FE / \u53CC\u5411\u601D\u7EF4\u5BFC\u56FE" }
    });
    const updateLayoutBtn = () => {
      layoutBtn.empty();
      const isRight = this.plugin.settings.layoutMode === "right";
      (0, import_obsidian3.setIcon)(layoutBtn.createSpan({ cls: "vx-btn-ico" }), isRight ? "network" : "git-fork");
      layoutBtn.createSpan({ text: isRight ? "\u903B\u8F91\u56FE" : "\u53CC\u5411\u5BFC\u56FE" });
    };
    updateLayoutBtn();
    layoutBtn.addEventListener("click", async () => {
      const next = this.plugin.settings.layoutMode === "right" ? "mindmap" : "right";
      this.plugin.settings.layoutMode = next;
      await this.plugin.saveSettings();
      updateLayoutBtn();
      this.renderTree(true);
    });
    const filterBtn = rightGroup.createEl("button", {
      cls: "vx-btn",
      attr: { "aria-label": "\u5207\u6362\u663E\u793A\u5185\u5BB9\uFF1A\u4EC5\u7B14\u8BB0 / \u5168\u90E8\u6587\u4EF6 / \u4EC5\u6587\u4EF6\u5939" }
    });
    const filterLabels = {
      markdown: "\u7B14\u8BB0+\u76EE\u5F55",
      all: "\u5168\u90E8\u6587\u4EF6",
      folders: "\u4EC5\u6587\u4EF6\u5939"
    };
    const updateFilterBtn = () => {
      filterBtn.empty();
      (0, import_obsidian3.setIcon)(filterBtn.createSpan({ cls: "vx-btn-ico" }), "filter");
      filterBtn.createSpan({ text: filterLabels[this.plugin.settings.filterMode] });
    };
    updateFilterBtn();
    filterBtn.addEventListener("click", async () => {
      const order = ["markdown", "all", "folders"];
      const idx = order.indexOf(this.plugin.settings.filterMode);
      this.plugin.settings.filterMode = order[(idx + 1) % order.length];
      await this.plugin.saveSettings();
      updateFilterBtn();
      this.renderTree(false);
    });
    rightGroup.createDiv({ cls: "vx-divider" });
    const collapseAllBtn = rightGroup.createEl("button", {
      cls: "vx-btn",
      attr: { "aria-label": "\u4E00\u952E\u6536\u8D77\u6240\u6709\u5B50\u76EE\u5F55\uFF0C\u53EA\u4FDD\u7559\u7B2C 1 \u5C42 (\u5FEB\u6377\u952E C)" }
    });
    (0, import_obsidian3.setIcon)(collapseAllBtn.createSpan({ cls: "vx-btn-ico" }), "fold-horizontal");
    collapseAllBtn.createSpan({ text: "\u4E00\u952E\u6536\u8D77" });
    collapseAllBtn.addEventListener("click", () => this.collapseToFirstLevel());
    const expandAllBtn = rightGroup.createEl("button", {
      cls: "vx-btn",
      attr: { "aria-label": "\u4E00\u952E\u5C55\u5F00\u5F53\u524D\u6240\u6709\u76EE\u5F55 (\u5FEB\u6377\u952E E)" }
    });
    (0, import_obsidian3.setIcon)(expandAllBtn.createSpan({ cls: "vx-btn-ico" }), "unfold-horizontal");
    expandAllBtn.createSpan({ text: "\u4E00\u952E\u5C55\u5F00" });
    expandAllBtn.addEventListener("click", () => this.expandAllVisibleFolders());
    const zoomOutBtn = rightGroup.createEl("button", {
      cls: "vx-icon-btn",
      attr: { "aria-label": "\u7F29\u5C0F (\u2318-)" }
    });
    (0, import_obsidian3.setIcon)(zoomOutBtn, "minus");
    zoomOutBtn.addEventListener("click", () => this.zoomByFactor(0.85));
    this.zoomLabelEl = rightGroup.createSpan({ cls: "vx-zoom-label", text: "100%" });
    this.zoomLabelEl.setAttribute("aria-label", "\u70B9\u51FB\u9002\u914D\u753B\u5E03\u5C45\u4E2D (\u23180)");
    this.zoomLabelEl.addEventListener("click", () => this.fitToViewport());
    const zoomInBtn = rightGroup.createEl("button", {
      cls: "vx-icon-btn",
      attr: { "aria-label": "\u653E\u5927 (\u2318+)" }
    });
    (0, import_obsidian3.setIcon)(zoomInBtn, "plus");
    zoomInBtn.addEventListener("click", () => this.zoomByFactor(1.18));
    const fitBtn = rightGroup.createEl("button", {
      cls: "vx-icon-btn",
      attr: { "aria-label": "\u5C45\u4E2D\u9002\u914D\u753B\u5E03 (\u23180)" }
    });
    (0, import_obsidian3.setIcon)(fitBtn, "maximize-2");
    fitBtn.addEventListener("click", () => this.fitToViewport());
    const reloadBtn = rightGroup.createEl("button", {
      cls: "vx-icon-btn",
      attr: { "aria-label": "\u4E00\u952E\u70ED\u91CD\u8F7D\u63D2\u4EF6\uFF08\u8FED\u4EE3\u66F4\u65B0\u540E\u65E0\u9700\u8FDB\u8BBE\u7F6E\u5F00\u5173\uFF09" }
    });
    (0, import_obsidian3.setIcon)(reloadBtn, "refresh-cw");
    reloadBtn.addEventListener("click", () => void this.plugin.reloadSelfPlugin());
  }
  renderBreadcrumb() {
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
  buildViewport() {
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
  buildShortcutHint() {
    this.hintEl = this.rootEl.createDiv({ cls: "vx-shortcut-bar" });
    this.renderShortcutHint();
  }
  renderShortcutHint() {
    this.hintEl.empty();
    if (!this.plugin.settings.showShortcutHint) {
      this.hintEl.addClass("is-collapsed");
      const showBtn = this.hintEl.createEl("button", {
        cls: "vx-hint-toggle",
        text: "\u5FEB\u6377\u952E"
      });
      showBtn.addEventListener("click", async () => {
        this.plugin.settings.showShortcutHint = true;
        await this.plugin.saveSettings();
        this.renderShortcutHint();
      });
      return;
    }
    this.hintEl.removeClass("is-collapsed");
    const items = [
      ["\u5355\u51FB\u76EE\u5F55", "\u5C55\u5F00/\u6536\u8D77"],
      ["\u5355\u51FB\u7B14\u8BB0", "\u6253\u5F00"],
      ["C / E", "\u5168\u6536/\u5168\u5C55"],
      ["Tab", "\u5B50\u7B14\u8BB0"],
      ["Enter", "\u540C\u7EA7\u7B14\u8BB0"],
      ["\u62D6\u62FD", "\u6392\u5E8F/\u79FB\u52A8"],
      ["\u2325\u2191\u2193", "\u8C03\u987A\u5E8F"],
      ["F2", "\u91CD\u547D\u540D"],
      ["Esc", "\u5BFC\u56FE\u21C4\u7B14\u8BB0"]
    ];
    for (const [key, desc] of items) {
      const chip = this.hintEl.createSpan({ cls: "vx-hint-item" });
      chip.createEl("kbd", { text: key });
      chip.createSpan({ text: desc });
    }
    const closeBtn = this.hintEl.createEl("button", {
      cls: "vx-hint-close",
      text: "\xD7",
      attr: { "aria-label": "\u9690\u85CF\u5FEB\u6377\u952E\u680F" }
    });
    closeBtn.addEventListener("click", async () => {
      this.plugin.settings.showShortcutHint = false;
      await this.plugin.saveSettings();
      this.renderShortcutHint();
    });
  }
  // ======================== 文件变更实时同步 ========================
  registerVaultListeners() {
    const schedule = () => this.scheduleRefresh();
    this.registerEvent(this.app.vault.on("create", schedule));
    this.registerEvent(this.app.vault.on("delete", schedule));
    this.registerEvent(this.app.vault.on("rename", schedule));
  }
  scheduleRefresh() {
    if (this.refreshTimer !== null) {
      window.clearTimeout(this.refreshTimer);
    }
    this.refreshTimer = window.setTimeout(() => {
      this.refreshTimer = null;
      if (this.draftState || this.renamingId) return;
      this.renderTree(false);
    }, 120);
  }
  // ======================== 渲染主流程 ========================
  renderTree(shouldFit) {
    if (this.rootPath) {
      const check = this.app.vault.getAbstractFileByPath(this.rootPath);
      if (!(check instanceof import_obsidian3.TFolder)) {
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
    if (!this.selectedId || !layout.nodeMap.has(this.selectedId)) {
      this.selectedId = tree.id;
    }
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
  renderEdges(layout) {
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
  renderNodes(layout) {
    this.nodesLayerEl.empty();
    const matchedSet = new Set(this.searchMatches);
    const activeMatchId = this.searchIndex >= 0 && this.searchIndex < this.searchMatches.length ? this.searchMatches[this.searchIndex] : null;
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
      if (node.kind === "draft") {
        this.renderDraftInput(el, node);
        continue;
      }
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
      if (this.renamingId === node.id) {
        this.renderRenameInput(el, node);
        continue;
      }
      const iconSpan = el.createSpan({ cls: "vx-node-icon" });
      if (node.kind === "folder") {
        (0, import_obsidian3.setIcon)(iconSpan, node.collapsed ? "folder" : "folder-open");
      } else if (node.extension === "md") {
        (0, import_obsidian3.setIcon)(iconSpan, "file-text");
      } else {
        (0, import_obsidian3.setIcon)(iconSpan, "file");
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
      if (node.kind === "folder" && node.depth > 0 && node.totalChildrenCount > 0) {
        const toggleBtn = el.createEl("button", {
          cls: `vx-collapse-btn ${node.collapsed ? "is-collapsed" : ""}`,
          attr: {
            "aria-label": node.collapsed ? `\u5C55\u5F00\uFF08${node.totalChildrenCount} \u9879\uFF09` : "\u6298\u53E0\u76EE\u5F55"
          }
        });
        toggleBtn.textContent = node.collapsed ? String(node.totalChildrenCount) : "\u2212";
        toggleBtn.addEventListener("pointerdown", (e) => e.stopPropagation());
        toggleBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          this.toggleFolderCollapse(node.path, node.collapsed);
        });
      }
      this.bindNodeEvents(el, pos);
    }
  }
  renderDraftInput(el, node) {
    const isFolder = node.draftKind === "folder";
    const iconSpan = el.createSpan({ cls: "vx-node-icon" });
    (0, import_obsidian3.setIcon)(iconSpan, isFolder ? "folder-plus" : "file-plus-2");
    const input = el.createEl("input", {
      type: "text",
      cls: "vx-inline-input",
      placeholder: isFolder ? "\u8F93\u5165\u6587\u4EF6\u5939\u540D\uFF0C\u56DE\u8F66\u521B\u5EFA" : "\u8F93\u5165\u7B14\u8BB0\u540D\uFF0C\u56DE\u8F66\u521B\u5EFA",
      value: this.draftState?.draftText ?? ""
    });
    const toggleBadge = el.createEl("button", {
      cls: "vx-draft-type-badge",
      text: isFolder ? "\u76EE\u5F55" : "\u7B14\u8BB0",
      attr: { "aria-label": "\u70B9\u51FB\u5207\u6362\u65B0\u5EFA\u7C7B\u578B\uFF08\u7B14\u8BB0 / \u6587\u4EF6\u5939\uFF09" }
    });
    toggleBadge.addEventListener("mousedown", (e) => {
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
      let createdPath = null;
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
  renderRenameInput(el, node) {
    const iconSpan = el.createSpan({ cls: "vx-node-icon" });
    (0, import_obsidian3.setIcon)(iconSpan, node.kind === "folder" ? "folder" : "file-text");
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
  bindNodeEvents(el, pos) {
    const { node } = pos;
    el.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      this.viewportEl.focus();
      if (this.selectedId !== node.id) {
        this.selectNode(node.id, false);
      }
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
      if (node.kind === "folder" && node.depth > 0 && node.totalChildrenCount > 0) {
        this.toggleFolderCollapse(node.path, node.collapsed);
      } else if (node.kind === "file") {
        const file = this.app.vault.getAbstractFileByPath(node.path);
        if (file instanceof import_obsidian3.TFile) {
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
  registerInteractionEvents() {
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
    this.registerDomEvent(window, "pointermove", (e) => {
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
    this.viewportEl.addEventListener("dblclick", (e) => {
      if (e.target === this.viewportEl || e.target === this.stageEl || e.target === this.nodesLayerEl) {
        this.fitToViewport();
      }
    });
    this.viewportEl.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        const rect = this.viewportEl.getBoundingClientRect();
        const cursorX = e.clientX - rect.left;
        const cursorY = e.clientY - rect.top;
        if (e.ctrlKey || e.metaKey) {
          const factor = Math.exp(-e.deltaY * 8e-3);
          this.zoomAtPoint(cursorX, cursorY, this.scale * factor);
        } else {
          this.panX -= e.deltaX;
          this.panY -= e.deltaY;
          this.applyStageTransform();
        }
      },
      { passive: false }
    );
    this.viewportEl.addEventListener("keydown", (e) => {
      const activeTag = document.activeElement?.tagName;
      if (activeTag === "INPUT" || activeTag === "TEXTAREA") return;
      if (this.draftState || this.renamingId) return;
      const isMod = e.metaKey || e.ctrlKey;
      if (isMod && e.key.toLowerCase() === "f") {
        e.preventDefault();
        this.searchInputEl.focus();
        this.searchInputEl.select();
        return;
      }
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
      if (isMod && e.key === "Enter") {
        e.preventDefault();
        this.openSelectedNote();
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        if (this.cutSourcePath) {
          this.cutSourcePath = null;
          new import_obsidian3.Notice("\u5DF2\u53D6\u6D88\u526A\u5207");
          this.renderTree(false);
          return;
        }
        if (this.plugin.settings.escToggleFocus) {
          const selected = this.getSelectedPositionedNode();
          const fallbackFile = selected?.node.kind === "file" ? this.app.vault.getAbstractFileByPath(selected.node.path) : null;
          void this.plugin.focusNoteFromMindMap(
            fallbackFile instanceof import_obsidian3.TFile ? fallbackFile : null,
            this.leaf
          );
        }
        return;
      }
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
      if (e.key === "F2") {
        e.preventDefault();
        this.startInlineRename();
        return;
      }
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
      if (e.key === " ") {
        e.preventDefault();
        this.toggleSelectedFolderCollapse();
        return;
      }
      if (e.key === "Backspace" || e.key === "Delete") {
        e.preventDefault();
        this.requestTrashSelected();
        return;
      }
      if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
        e.preventDefault();
        void this.nudgeSelectedOrder(e.key === "ArrowUp" ? -1 : 1);
        return;
      }
      if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key)) {
        e.preventDefault();
        this.navigateByArrow(e.key);
      }
    });
  }
  // ======================== 拖拽移动逻辑 ========================
  handleDragMove(e) {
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
      const displayLabel = drag.sourceIsFolder ? drag.sourceName : drag.sourceName.replace(/\.md$/i, "");
      titleRow.textContent = `${drag.sourceIsFolder ? "\u{1F4C1}" : "\u{1F4C4}"} ${displayLabel}`;
      const statusRow = document.createElement("div");
      statusRow.className = "vx-drag-ghost-status";
      statusRow.textContent = "\u62D6\u5230\u8282\u70B9\u4E0A\u4E0B\u8C03\u987A\u5E8F\uFF0C\u62D6\u5230\u6587\u4EF6\u5939\u4E2D\u95F4\u79FB\u5165";
      ghost.appendChild(titleRow);
      ghost.appendChild(statusRow);
      document.body.appendChild(ghost);
      drag.ghostEl = ghost;
      const srcEl = this.nodesLayerEl.querySelector(`[data-node-path="${CSS.escape(drag.sourcePath)}"]`);
      srcEl?.classList.add("is-drag-source");
    }
    if (drag.ghostEl) {
      drag.ghostEl.style.left = `${e.clientX + 14}px`;
      drag.ghostEl.style.top = `${e.clientY + 14}px`;
    }
    this.clearDropHighlights();
    this.hideDropLine();
    drag.dropMode = null;
    drag.targetFolderPath = null;
    drag.targetAnchorName = null;
    drag.targetHighlightId = null;
    drag.targetValid = false;
    drag.targetMessage = "\u62D6\u5230\u8282\u70B9\u4E0A\u4E0B\u8C03\u987A\u5E8F\uFF0C\u62D6\u5230\u6587\u4EF6\u5939\u4E2D\u95F4\u79FB\u5165";
    const hitElements = document.elementsFromPoint(e.clientX, e.clientY);
    const hitNodeEl = hitElements.find((el) => el.classList.contains("vx-node"));
    if (hitNodeEl) {
      const hitKind = hitNodeEl.dataset.nodeKind;
      const hitPath = hitNodeEl.dataset.nodePath ?? "";
      const hitId = hitNodeEl.dataset.nodeId ?? "";
      if ((hitKind === "folder" || hitKind === "file") && hitPath !== drag.sourcePath) {
        const hitPos = this.currentLayout?.nodeMap.get(hitId);
        const sourceFile = this.app.vault.getAbstractFileByPath(drag.sourcePath);
        if (hitPos && sourceFile) {
          const rect = hitNodeEl.getBoundingClientRect();
          const ratio = (e.clientY - rect.top) / Math.max(rect.height, 1);
          let mode;
          let targetParentPath;
          let anchorName = null;
          if (hitKind === "folder") {
            if (hitPos.node.depth === 0) {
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
            mode = ratio < 0.5 ? "before" : "after";
            targetParentPath = hitPos.node.parentPath ?? "";
            anchorName = hitPos.node.name;
          }
          const sourceParentPath = sourceFile.parent ? sourceFile.parent.path === "/" ? "" : sourceFile.parent.path : "";
          let valid = false;
          let message = "";
          if (mode === "inside") {
            const check = canMoveToFolder(sourceFile, targetParentPath);
            valid = check.ok;
            const targetLabel = targetParentPath ? targetParentPath.split("/").pop() || targetParentPath : this.app.vault.getName();
            message = check.ok ? `\u677E\u5F00\u79FB\u5165\u6587\u4EF6\u5939\u300C${targetLabel}\u300D` : check.reason || "\u65E0\u6CD5\u79FB\u5165\u6B64\u5904";
          } else {
            if (sourceParentPath === targetParentPath) {
              valid = true;
              message = `\u677E\u5F00\u8C03\u5E8F\uFF1A\u6392\u5728\u300C${hitPos.node.displayName}\u300D${mode === "before" ? "\u4E0A\u65B9" : "\u4E0B\u65B9"}`;
            } else {
              const check = canMoveToFolder(sourceFile, targetParentPath);
              valid = check.ok;
              const parentLabel = targetParentPath ? targetParentPath.split("/").pop() || targetParentPath : this.app.vault.getName();
              message = check.ok ? `\u677E\u5F00\u79FB\u5165\u300C${parentLabel}\u300D\u5E76\u6392\u5728\u300C${hitPos.node.displayName}\u300D${mode === "before" ? "\u4E0A\u65B9" : "\u4E0B\u65B9"}` : check.reason || "\u65E0\u6CD5\u79FB\u52A8\u5230\u6B64\u5904";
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
  async handleDragEnd() {
    const drag = this.dragState;
    if (!drag) return;
    const wasDragged = drag.active;
    const shouldApply = drag.active && drag.targetValid && drag.dropMode !== null && drag.targetFolderPath !== null;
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
    const sourceParentPath = sourceFile.parent ? sourceFile.parent.path === "/" ? "" : sourceFile.parent.path : "";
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
  showDropLine(targetPos, mode) {
    const lineY = mode === "before" ? targetPos.y - 6 : targetPos.y + targetPos.height + 6;
    this.dropLineEl.style.left = `${targetPos.x}px`;
    this.dropLineEl.style.top = `${lineY}px`;
    this.dropLineEl.style.width = `${Math.max(targetPos.width, 110)}px`;
    this.dropLineEl.addClass("is-visible");
  }
  hideDropLine() {
    this.dropLineEl?.removeClass("is-visible");
  }
  async applyCustomOrderInFolder(folderPath, movingName, anchorName, position) {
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
  async nudgeSelectedOrder(delta) {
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
  clearDropHighlights() {
    this.nodesLayerEl.querySelectorAll(".is-drop-valid, .is-drop-invalid").forEach((el) => el.classList.remove("is-drop-valid", "is-drop-invalid"));
  }
  cleanupDrag() {
    if (this.dragState?.ghostEl) {
      this.dragState.ghostEl.remove();
    }
    this.dragState = null;
    this.hideDropLine();
    this.viewportEl?.removeClass("is-dragging-node");
    this.nodesLayerEl?.querySelectorAll(".is-drag-source, .is-drop-valid, .is-drop-invalid").forEach(
      (el) => el.classList.remove("is-drag-source", "is-drop-valid", "is-drop-invalid")
    );
  }
  // ======================== 核心节点操作 ========================
  getSelectedPositionedNode() {
    if (!this.currentLayout || !this.selectedId) return null;
    return this.currentLayout.nodeMap.get(this.selectedId) ?? null;
  }
  selectNode(nodeId, scrollIntoView) {
    this.selectedId = nodeId;
    this.nodesLayerEl.querySelectorAll(".vx-node.is-selected").forEach((el) => el.classList.remove("is-selected"));
    const nextEl = this.nodesLayerEl.querySelector(`[data-node-id="${CSS.escape(nodeId)}"]`);
    nextEl?.classList.add("is-selected");
    if (scrollIntoView) {
      const pos = this.currentLayout?.nodeMap.get(nodeId);
      if (pos) this.ensureNodeVisible(pos);
    }
  }
  startInlineCreate(kind, relation) {
    const selected = this.getSelectedPositionedNode();
    let targetParentPath = this.rootPath;
    let insertAfterPath;
    if (selected && selected.node.kind !== "more" && selected.node.kind !== "draft") {
      if (relation === "child") {
        if (selected.node.kind === "folder") {
          targetParentPath = selected.node.path;
        } else {
          targetParentPath = selected.node.parentPath ?? this.rootPath;
          insertAfterPath = selected.node.path;
        }
      } else {
        if (selected.node.depth === 0) {
          targetParentPath = selected.node.path;
        } else {
          targetParentPath = selected.node.parentPath ?? this.rootPath;
          insertAfterPath = selected.node.path;
        }
      }
    }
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
  startInlineRename() {
    const selected = this.getSelectedPositionedNode();
    if (!selected) return;
    if (selected.node.depth === 0 || selected.node.kind === "more" || selected.node.kind === "draft") {
      new import_obsidian3.Notice("\u6839\u8282\u70B9\u4E0D\u652F\u6301\u5728\u6B64\u76F4\u63A5\u91CD\u547D\u540D");
      return;
    }
    this.draftState = null;
    this.renamingId = selected.node.id;
    this.renderTree(false);
  }
  openSelectedNote() {
    const selected = this.getSelectedPositionedNode();
    if (!selected || selected.node.kind !== "file") return;
    const file = this.app.vault.getAbstractFileByPath(selected.node.path);
    if (file instanceof import_obsidian3.TFile) {
      void openNoteFromMindMap(this.app, file, this.leaf, this.plugin.settings.openInSplit);
    }
  }
  cutSelectedNode() {
    const selected = this.getSelectedPositionedNode();
    if (!selected || selected.node.depth === 0 || selected.node.kind === "more") {
      return;
    }
    this.cutSourcePath = selected.node.path;
    new import_obsidian3.Notice(`\u5DF2\u526A\u5207\u300C${selected.node.displayName}\u300D\uFF0C\u9009\u4E2D\u76EE\u6807\u6587\u4EF6\u5939\u6309 \u2318V \u79FB\u52A8`);
    this.renderTree(false);
  }
  async pasteCutNodeToSelected() {
    if (!this.cutSourcePath) {
      new import_obsidian3.Notice("\u5F53\u524D\u6CA1\u6709\u5DF2\u526A\u5207\u7684\u8282\u70B9\uFF0C\u8BF7\u5148\u6309 \u2318X \u526A\u5207");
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
  requestTrashSelected() {
    const selected = this.getSelectedPositionedNode();
    if (!selected || selected.node.depth === 0 || selected.node.kind === "more") return;
    const target = this.app.vault.getAbstractFileByPath(selected.node.path);
    if (!target) return;
    new ConfirmTrashModal(this.app, target, async () => {
      try {
        await this.app.vault.trash(target, true);
        new import_obsidian3.Notice(`\u5DF2\u79FB\u5165\u5E9F\u7EB8\u7BD3\uFF1A${target.name}`);
        this.renderTree(false);
      } catch (err) {
        new import_obsidian3.Notice(`\u5220\u9664\u5931\u8D25\uFF1A${String(err)}`);
      }
    }).open();
  }
  // ======================== 折叠 / 展开 ========================
  toggleFolderCollapse(folderPath, currentlyCollapsed) {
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
  toggleSelectedFolderCollapse() {
    const selected = this.getSelectedPositionedNode();
    if (!selected || selected.node.kind !== "folder" || selected.node.depth === 0) return;
    if (selected.node.totalChildrenCount === 0) return;
    this.toggleFolderCollapse(selected.node.path, selected.node.collapsed);
  }
  collapseToFirstLevel() {
    const rootFolder = resolveRootFolder(this.app, this.rootPath);
    this.expandedSet.clear();
    const walk = (folder, depth) => {
      const p = folder.path === "/" ? "" : folder.path;
      if (depth >= 1) {
        this.collapsedSet.add(p);
      }
      for (const child of folder.children) {
        if (child instanceof import_obsidian3.TFolder && !child.name.startsWith(".")) {
          walk(child, depth + 1);
        }
      }
    };
    walk(rootFolder, 0);
    void this.persistCollapseState();
    this.renderTree(true);
  }
  expandAllVisibleFolders() {
    const rootFolder = resolveRootFolder(this.app, this.rootPath);
    this.collapsedSet.clear();
    const walk = (folder, depth) => {
      const p = folder.path === "/" ? "" : folder.path;
      if (depth >= 1) {
        this.expandedSet.add(p);
      }
      if (depth >= 8) return;
      for (const child of folder.children) {
        if (child instanceof import_obsidian3.TFolder && !child.name.startsWith(".")) {
          walk(child, depth + 1);
        }
      }
    };
    walk(rootFolder, 0);
    void this.persistCollapseState();
    this.renderTree(true);
  }
  async persistCollapseState() {
    this.plugin.settings.collapsedPaths = Array.from(this.collapsedSet);
    this.plugin.settings.expandedPaths = Array.from(this.expandedSet);
    await this.plugin.saveSettings();
  }
  // ======================== 键盘方向键导航 ========================
  navigateByArrow(key) {
    if (!this.currentLayout || !this.currentTree) return;
    const current = this.getSelectedPositionedNode() ?? this.currentLayout.nodeMap.get(this.currentTree.id);
    if (!current) return;
    const { node } = current;
    if (key === "ArrowUp" || key === "ArrowDown") {
      if (!current.parentId) return;
      const parentPos = this.currentLayout.nodeMap.get(current.parentId);
      if (!parentPos) return;
      const siblings = parentPos.node.children.map((c) => this.currentLayout?.nodeMap.get(c.id)).filter((p) => Boolean(p && p.side === current.side)).sort((a, b) => a.y - b.y);
      const idx = siblings.findIndex((s) => s.node.id === node.id);
      if (idx === -1) return;
      const nextIdx = key === "ArrowUp" ? Math.max(0, idx - 1) : Math.min(siblings.length - 1, idx + 1);
      this.selectNode(siblings[nextIdx].node.id, true);
      return;
    }
    if (node.depth === 0) {
      const targetSide = key === "ArrowRight" ? 1 : -1;
      const candidates = node.children.map((c) => this.currentLayout?.nodeMap.get(c.id)).filter((p) => Boolean(p && p.side === targetSide)).sort((a, b) => a.y - b.y);
      if (candidates.length > 0) {
        this.selectNode(candidates[0].node.id, true);
      }
      return;
    }
    const goToChild = current.side === 1 && key === "ArrowRight" || current.side === -1 && key === "ArrowLeft";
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
  openNodeContextMenu(e, node) {
    const menu = new import_obsidian3.Menu();
    const abstractFile = node.path ? this.app.vault.getAbstractFileByPath(node.path) : this.app.vault.getRoot();
    if (node.kind === "file" && abstractFile instanceof import_obsidian3.TFile) {
      menu.addItem(
        (item) => item.setTitle("\u5728\u53F3\u4FA7\u5206\u5C4F\u6253\u5F00\u7B14\u8BB0").setIcon("columns-2").onClick(() => void openNoteFromMindMap(this.app, abstractFile, this.leaf, true))
      );
      menu.addItem(
        (item) => item.setTitle("\u5728\u65B0\u6807\u7B7E\u9875\u6253\u5F00\u7B14\u8BB0").setIcon("file-text").onClick(() => void openNoteFromMindMap(this.app, abstractFile, this.leaf, false))
      );
      menu.addSeparator();
    }
    if (node.kind === "folder") {
      if (node.depth > 0) {
        menu.addItem(
          (item) => item.setTitle("\u4EE5\u6B64\u6587\u4EF6\u5939\u4E3A\u6839\u8282\u70B9\u805A\u7126").setIcon("crosshair").onClick(() => this.setRootFolder(node.path))
        );
        menu.addItem(
          (item) => item.setTitle(node.collapsed ? "\u5C55\u5F00\u6B64\u6587\u4EF6\u5939" : "\u6298\u53E0\u6B64\u6587\u4EF6\u5939").setIcon(node.collapsed ? "folder-open" : "folder").onClick(() => this.toggleFolderCollapse(node.path, node.collapsed))
        );
        menu.addSeparator();
      }
      menu.addItem(
        (item) => item.setTitle("\u5728\u6B64\u65B0\u5EFA\u7B14\u8BB0 (Tab)").setIcon("file-plus-2").onClick(() => this.startInlineCreate("file", "child"))
      );
      menu.addItem(
        (item) => item.setTitle("\u5728\u6B64\u65B0\u5EFA\u5B50\u6587\u4EF6\u5939 (\u21E7Tab)").setIcon("folder-plus").onClick(() => this.startInlineCreate("folder", "child"))
      );
      if (this.plugin.settings.customOrder?.[node.path]?.length) {
        menu.addItem(
          (item) => item.setTitle("\u6062\u590D\u672C\u76EE\u5F55\u9ED8\u8BA4\u540D\u79F0\u6392\u5E8F").setIcon("arrow-up-down").onClick(async () => {
            delete this.plugin.settings.customOrder[node.path];
            await this.plugin.saveSettings();
            new import_obsidian3.Notice("\u5DF2\u6062\u590D\u672C\u76EE\u5F55\u9ED8\u8BA4\u6392\u5E8F");
            this.renderTree(false);
          })
        );
      }
    } else {
      menu.addItem(
        (item) => item.setTitle("\u65B0\u5EFA\u540C\u7EA7\u7B14\u8BB0 (Enter)").setIcon("file-plus-2").onClick(() => this.startInlineCreate("file", "sibling"))
      );
      menu.addItem(
        (item) => item.setTitle("\u65B0\u5EFA\u540C\u7EA7\u6587\u4EF6\u5939 (\u21E7Enter)").setIcon("folder-plus").onClick(() => this.startInlineCreate("folder", "sibling"))
      );
    }
    if (this.cutSourcePath) {
      menu.addSeparator();
      menu.addItem(
        (item) => item.setTitle("\u7C98\u8D34\u79FB\u5165\u6B64\u5904 (\u2318V)").setIcon("clipboard-paste").onClick(() => void this.pasteCutNodeToSelected())
      );
    }
    if (node.depth > 0 && abstractFile) {
      menu.addSeparator();
      menu.addItem(
        (item) => item.setTitle("\u91CD\u547D\u540D (F2)").setIcon("pencil").onClick(() => this.startInlineRename())
      );
      menu.addItem(
        (item) => item.setTitle("\u526A\u5207\u4EE5\u79FB\u52A8 (\u2318X)").setIcon("scissors").onClick(() => this.cutSelectedNode())
      );
      menu.addItem(
        (item) => item.setTitle("\u5728\u5DE6\u4FA7\u6587\u4EF6\u5217\u8868\u4E2D\u5B9A\u4F4D").setIcon("folder-search").onClick(() => revealInFileExplorer(this.app, abstractFile))
      );
      menu.addSeparator();
      menu.addItem(
        (item) => item.setTitle("\u79FB\u5165\u5E9F\u7EB8\u7BD3").setIcon("trash-2").onClick(() => this.requestTrashSelected())
      );
    }
    menu.showAtMouseEvent(e);
  }
  // ======================== 搜索（支持自动展开折叠中的匹配项） ========================
  runSearch(step, delta = 1) {
    const q = this.searchQuery.toLowerCase();
    if (!q) {
      this.searchMatches = [];
      this.searchIndex = -1;
      this.searchCountEl.setText("");
      this.updateSearchHighlights();
      return;
    }
    const rootFolder = resolveRootFolder(this.app, this.rootPath);
    const excluded = new Set(this.plugin.settings.excludedNames);
    const matchedPaths = [];
    const walk = (folder) => {
      for (const child of folder.children) {
        if (child.name.startsWith(".") || excluded.has(child.name)) continue;
        if (child instanceof import_obsidian3.TFolder) {
          if (child.name.toLowerCase().includes(q)) {
            matchedPaths.push(child.path);
          }
          walk(child);
        } else if (child instanceof import_obsidian3.TFile) {
          if (this.plugin.settings.filterMode === "folders") continue;
          if (this.plugin.settings.filterMode === "markdown" && child.extension.toLowerCase() !== "md") {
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
  revealAndCenterPath(targetPath) {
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
      const currentLimit = this.folderPageLimits.get(accum) ?? this.plugin.settings.pageSize;
      if (currentLimit < 2e3) {
        this.folderPageLimits.set(accum, 2e3);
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
  updateSearchHighlights() {
    const matchedSet = new Set(this.searchMatches);
    const activeId = this.searchIndex >= 0 && this.searchIndex < this.searchMatches.length ? this.searchMatches[this.searchIndex] : null;
    this.nodesLayerEl.querySelectorAll(".vx-node").forEach((el) => {
      const id = el.dataset.nodeId ?? "";
      el.classList.toggle("is-search-match", matchedSet.has(id));
      el.classList.toggle("is-search-active", id === activeId);
    });
  }
  // ======================== 视口缩放与居中 ========================
  applyStageTransform() {
    this.stageEl.style.transform = `translate3d(${this.panX}px, ${this.panY}px, 0) scale(${this.scale})`;
    this.zoomLabelEl.setText(`${Math.round(this.scale * 100)}%`);
  }
  zoomAtPoint(viewportX, viewportY, nextScaleRaw) {
    const nextScale = Math.max(0.22, Math.min(2.4, nextScaleRaw));
    const worldX = (viewportX - this.panX) / this.scale;
    const worldY = (viewportY - this.panY) / this.scale;
    this.scale = nextScale;
    this.panX = viewportX - worldX * this.scale;
    this.panY = viewportY - worldY * this.scale;
    this.applyStageTransform();
  }
  zoomByFactor(factor) {
    const rect = this.viewportEl.getBoundingClientRect();
    this.zoomAtPoint(rect.width / 2, rect.height / 2, this.scale * factor);
  }
  fitToViewport() {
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
  centerOnNode(pos) {
    const rect = this.viewportEl.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const cx = pos.x + pos.width / 2;
    const cy = pos.y + pos.height / 2;
    this.panX = rect.width / 2 - cx * this.scale;
    this.panY = rect.height / 2 - cy * this.scale;
    this.applyStageTransform();
  }
  ensureNodeVisible(pos) {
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
};

// src/main.ts
var VaultXMindPlugin = class extends import_obsidian4.Plugin {
  constructor() {
    super(...arguments);
    this.settings = { ...DEFAULT_SETTINGS };
    this.lastMarkdownLeaf = null;
    this.hotReloadWatcher = null;
    this.hotReloadTimer = null;
    this.isReloading = false;
  }
  async onload() {
    await this.loadSettings();
    this.registerView(VIEW_TYPE_VAULT_XMIND, (leaf) => new VaultXMindView(leaf, this));
    this.registerEvent(
      this.app.workspace.on("active-leaf-change", (leaf) => {
        if (leaf && leaf.view instanceof import_obsidian4.MarkdownView) {
          this.lastMarkdownLeaf = leaf;
        }
      })
    );
    this.registerEvent(
      this.app.vault.on("rename", (file, oldPath) => {
        void this.syncCustomOrderOnRename(file, oldPath);
      })
    );
    this.registerDomEvent(
      window,
      "keydown",
      (e) => {
        if (!this.settings.escToggleFocus) return;
        if (e.key !== "Escape" || e.isComposing || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) {
          return;
        }
        if (this.hasBlockingObsidianOverlay()) return;
        const activeView = this.app.workspace.getActiveViewOfType(import_obsidian4.MarkdownView);
        const activeMindMap = this.app.workspace.getActiveViewOfType(VaultXMindView);
        if (activeView && !activeMindMap) {
          const mindMapLeaves = this.app.workspace.getLeavesOfType(VIEW_TYPE_VAULT_XMIND);
          if (mindMapLeaves.length === 0) return;
          const activeEl = document.activeElement;
          if (activeEl && (activeEl.tagName === "INPUT" || activeEl.tagName === "TEXTAREA")) {
            return;
          }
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
        if (activeMindMap) {
          if (activeMindMap.hasActiveInputOrOverlay()) {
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
    this.addRibbonIcon("git-fork", "\u6253\u5F00\u6587\u4EF6\u601D\u7EF4\u5BFC\u56FE (Vault XMind)", () => {
      void this.activateView(this.settings.lastRootPath || "");
    });
    this.addCommand({
      id: "open-vault-xmind",
      name: "\u6253\u5F00\u6587\u4EF6\u601D\u7EF4\u5BFC\u56FE\uFF08\u6574\u4E2A\u7B14\u8BB0\u5E93\uFF09",
      callback: () => void this.activateView("")
    });
    this.addCommand({
      id: "open-current-folder-xmind",
      name: "\u4EE5\u601D\u7EF4\u5BFC\u56FE\u6253\u5F00\u5F53\u524D\u7B14\u8BB0\u6240\u5728\u6587\u4EF6\u5939",
      callback: () => {
        const activeFile = this.app.workspace.getActiveFile();
        const folderPath = activeFile?.parent?.path ?? "";
        void this.activateView(folderPath === "/" ? "" : folderPath);
      }
    });
    this.addCommand({
      id: "toggle-mindmap-note-focus",
      name: "\u5728\u601D\u7EF4\u5BFC\u56FE\u4E0E\u7B14\u8BB0\u4E4B\u95F4\u5207\u6362\u7126\u70B9",
      callback: () => void this.toggleBetweenMindMapAndNote()
    });
    this.addCommand({
      id: "reload-vault-xmind-plugin",
      name: "\u4E00\u952E\u70ED\u91CD\u8F7D Vault XMind \u63D2\u4EF6",
      callback: () => void this.reloadSelfPlugin()
    });
    this.addCommand({
      id: "collapse-all-mindmap",
      name: "\u4E00\u952E\u6536\u8D77\u5BFC\u56FE\u5168\u90E8\u5B50\u76EE\u5F55",
      callback: () => {
        const view = this.app.workspace.getActiveViewOfType(VaultXMindView);
        if (view) view.collapseToFirstLevel();
      }
    });
    this.addCommand({
      id: "expand-all-mindmap",
      name: "\u4E00\u952E\u5C55\u5F00\u5BFC\u56FE\u5168\u90E8\u76EE\u5F55",
      callback: () => {
        const view = this.app.workspace.getActiveViewOfType(VaultXMindView);
        if (view) view.expandAllVisibleFolders();
      }
    });
    this.registerEvent(
      this.app.workspace.on("file-menu", (menu, file) => {
        if (file instanceof import_obsidian4.TFolder) {
          menu.addItem((item) => {
            item.setTitle("\u4EE5 XMind \u601D\u7EF4\u5BFC\u56FE\u6253\u5F00").setIcon("git-fork").onClick(() => {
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
  onunload() {
    this.stopHotReloadWatcher();
  }
  syncHotReloadWatcher() {
    this.stopHotReloadWatcher();
    if (!this.settings.autoHotReload) return;
    try {
      const nodeRequire = window.require;
      if (!nodeRequire) return;
      const fs = nodeRequire("fs");
      const path = nodeRequire("path");
      const adapter = this.app.vault.adapter;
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
        if (!filename || filename !== "main.js" && filename !== "styles.css") return;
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
          }
        }, 450);
      });
    } catch {
    }
  }
  stopHotReloadWatcher() {
    if (this.hotReloadTimer !== null) {
      window.clearTimeout(this.hotReloadTimer);
      this.hotReloadTimer = null;
    }
    if (this.hotReloadWatcher) {
      try {
        this.hotReloadWatcher.close();
      } catch {
      }
      this.hotReloadWatcher = null;
    }
  }
  async reloadSelfPlugin(isAuto = false) {
    if (this.isReloading) return;
    this.isReloading = true;
    this.stopHotReloadWatcher();
    const appAny = this.app;
    const plugins = appAny.plugins;
    if (!plugins) {
      this.isReloading = false;
      new import_obsidian4.Notice("\u5F53\u524D\u73AF\u5883\u4E0D\u652F\u6301\u4E00\u952E\u91CD\u8F7D\uFF0C\u8BF7\u5728\u63D2\u4EF6\u8BBE\u7F6E\u4E2D\u624B\u52A8\u5F00\u5173");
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
      new import_obsidian4.Notice(isAuto ? "Vault XMind \u5DF2\u68C0\u6D4B\u5230\u66F4\u65B0\u5E76\u81EA\u52A8\u91CD\u8F7D" : "Vault XMind \u5DF2\u70ED\u91CD\u8F7D\u5B8C\u6210");
    } catch (err) {
      console.error("[Vault XMind] reloadSelfPlugin error:", err);
      new import_obsidian4.Notice(`\u70ED\u91CD\u8F7D\u5931\u8D25\uFF1A${String(err)}`);
    } finally {
      this.isReloading = false;
    }
  }
  async loadSettings() {
    const saved = await this.loadData();
    this.settings = Object.assign({}, DEFAULT_SETTINGS, saved);
  }
  async saveSettings() {
    await this.saveData(this.settings);
  }
  async syncCustomOrderOnRename(file, oldPath) {
    const orderMap = this.settings.customOrder;
    if (!orderMap || Object.keys(orderMap).length === 0) return;
    const oldParent = getParentPath(oldPath);
    const oldName = oldPath.split("/").pop() || "";
    const newParent = getParentPath(file.path);
    const newName = file.name;
    let changed = false;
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
    if (file instanceof import_obsidian4.TFolder) {
      const nextMap = {};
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
  hasBlockingObsidianOverlay() {
    const selectors = [
      ".modal-container",
      ".menu",
      ".suggestion-container",
      ".prompt",
      ".document-search-container"
    ];
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (el && el.offsetParent !== null) {
        return true;
      }
    }
    return false;
  }
  focusMindMapLeaf(leaf, activeFilePath) {
    this.app.workspace.setActiveLeaf(leaf, { focus: true });
    this.app.workspace.revealLeaf(leaf);
    if (leaf.view instanceof VaultXMindView) {
      leaf.view.focusFromNote(activeFilePath);
    }
  }
  async focusNoteFromMindMap(fallbackSelectedFile, mindMapLeaf) {
    const markdownLeaves = this.app.workspace.getLeavesOfType("markdown");
    let targetLeaf = null;
    if (this.lastMarkdownLeaf && markdownLeaves.includes(this.lastMarkdownLeaf)) {
      targetLeaf = this.lastMarkdownLeaf;
    } else if (markdownLeaves.length > 0) {
      targetLeaf = markdownLeaves[0];
    }
    if (targetLeaf) {
      this.app.workspace.setActiveLeaf(targetLeaf, { focus: true });
      this.app.workspace.revealLeaf(targetLeaf);
      if (targetLeaf.view instanceof import_obsidian4.MarkdownView) {
        window.requestAnimationFrame(() => {
          targetLeaf.view.editor?.focus();
        });
      }
      return;
    }
    if (fallbackSelectedFile) {
      await openNoteFromMindMap(
        this.app,
        fallbackSelectedFile,
        mindMapLeaf,
        this.settings.openInSplit
      );
      return;
    }
    new import_obsidian4.Notice("\u5F53\u524D\u6CA1\u6709\u5DF2\u6253\u5F00\u7684\u7B14\u8BB0\uFF0C\u8BF7\u5148\u5355\u51FB\u4E00\u7BC7\u7B14\u8BB0\u6253\u5F00");
  }
  async toggleBetweenMindMapAndNote() {
    const activeMindMap = this.app.workspace.getActiveViewOfType(VaultXMindView);
    if (activeMindMap) {
      await this.focusNoteFromMindMap(null, activeMindMap.leaf);
      return;
    }
    const activeMarkdown = this.app.workspace.getActiveViewOfType(import_obsidian4.MarkdownView);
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
  async activateView(rootPath) {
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
};
var VaultXMindSettingTab = class extends import_obsidian4.PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }
  display() {
    const { containerEl } = this;
    containerEl.empty();
    containerEl.createEl("h2", { text: "Vault XMind \u6587\u4EF6\u601D\u7EF4\u5BFC\u56FE\u8BBE\u7F6E" });
    new import_obsidian4.Setting(containerEl).setName("\u81EA\u52A8\u70ED\u91CD\u8F7D\uFF08\u8FED\u4EE3\u5F00\u53D1\u6A21\u5F0F\uFF09").setDesc("\u5F00\u542F\u540E\uFF0C\u6BCF\u6B21\u66F4\u65B0\u7F16\u8BD1\u63D2\u4EF6\u6587\u4EF6\uFF0CObsidian \u4F1A\u81EA\u52A8\u70ED\u91CD\u8F7D\u5E76\u6062\u590D\u5BFC\u56FE\u89C6\u56FE\uFF0C\u65E0\u9700\u624B\u52A8\u5F00\u5173\u63D2\u4EF6\u3002").addToggle(
      (toggle) => toggle.setValue(this.plugin.settings.autoHotReload).onChange(async (val) => {
        this.plugin.settings.autoHotReload = val;
        await this.plugin.saveSettings();
        this.plugin.syncHotReloadWatcher();
      })
    );
    new import_obsidian4.Setting(containerEl).setName("\u542F\u7528 Esc \u5728\u5BFC\u56FE\u4E0E\u7B14\u8BB0\u4E4B\u95F4\u5FEB\u901F\u5207\u6362").setDesc("\u5728\u7B14\u8BB0\u91CC\u6309 Esc \u76F4\u63A5\u8FD4\u56DE\u5BFC\u56FE\u5E76\u5B9A\u4F4D\u8BE5\u7B14\u8BB0\uFF1B\u5728\u5BFC\u56FE\u91CC\u6309 Esc \u7ACB\u523B\u5207\u56DE\u7B14\u8BB0\u7EE7\u7EED\u7F16\u8F91\uFF08\u4E0D\u5E72\u6270\u5F39\u7A97\u548C\u884C\u5185\u8F93\u5165\u53D6\u6D88\uFF09\u3002").addToggle(
      (toggle) => toggle.setValue(this.plugin.settings.escToggleFocus).onChange(async (val) => {
        this.plugin.settings.escToggleFocus = val;
        await this.plugin.saveSettings();
      })
    );
    new import_obsidian4.Setting(containerEl).setName("\u9ED8\u8BA4\u5BFC\u56FE\u5E03\u5C40").setDesc("\u903B\u8F91\u56FE\u9002\u5408\u957F\u4E2D\u6587\u6807\u9898\u7BA1\u7406\uFF0C\u53CC\u5411\u5BFC\u56FE\u4E3A\u7ECF\u5178 XMind \u5DE6\u53F3\u5E73\u8861\u6837\u5F0F\u3002").addDropdown(
      (dd) => dd.addOption("right", "\u5411\u53F3\u903B\u8F91\u56FE").addOption("mindmap", "\u53CC\u5411\u5E73\u8861\u5BFC\u56FE").setValue(this.plugin.settings.layoutMode).onChange(async (val) => {
        this.plugin.settings.layoutMode = val;
        await this.plugin.saveSettings();
      })
    );
    new import_obsidian4.Setting(containerEl).setName("\u9ED8\u8BA4\u663E\u793A\u8303\u56F4").setDesc("\u63A7\u5236\u5BFC\u56FE\u4E2D\u663E\u793A\u7684\u8282\u70B9\u7C7B\u578B\u3002").addDropdown(
      (dd) => dd.addOption("markdown", "\u6587\u4EF6\u5939 + Markdown \u7B14\u8BB0").addOption("all", "\u6587\u4EF6\u5939 + \u5168\u90E8\u6587\u4EF6\uFF08\u542B\u9644\u4EF6\uFF09").addOption("folders", "\u4EC5\u663E\u793A\u6587\u4EF6\u5939").setValue(this.plugin.settings.filterMode).onChange(async (val) => {
        this.plugin.settings.filterMode = val;
        await this.plugin.saveSettings();
      })
    );
    new import_obsidian4.Setting(containerEl).setName("\u5355\u51FB\u7B14\u8BB0\u65F6\u5728\u53F3\u4FA7\u5206\u5C4F\u6253\u5F00").setDesc("\u5F00\u542F\u540E\uFF0C\u5DE6\u8FB9\u4FDD\u6301\u5BFC\u56FE\u3001\u53F3\u8FB9\u7F16\u8F91\u7B14\u8BB0\uFF0C\u4E14\u4F1A\u81EA\u52A8\u590D\u7528\u53F3\u4FA7\u7F16\u8F91\u533A\u4E0D\u91CD\u590D\u5F00\u5206\u5C4F\u3002").addToggle(
      (toggle) => toggle.setValue(this.plugin.settings.openInSplit).onChange(async (val) => {
        this.plugin.settings.openInSplit = val;
        await this.plugin.saveSettings();
      })
    );
    new import_obsidian4.Setting(containerEl).setName("\u5355\u76EE\u5F55\u521D\u59CB\u663E\u793A\u4E0A\u9650").setDesc("\u5927\u6587\u4EF6\u5939\uFF08\u5982\u4E0A\u767E\u7BC7\u7D20\u6750\uFF09\u9ED8\u8BA4\u5148\u5C55\u793A\u524D N \u9879\uFF0C\u8D85\u51FA\u90E8\u5206\u6298\u53E0\u4E3A\u300C\u663E\u793A\u66F4\u591A\u300D\u9632\u5361\u987F\u3002").addText(
      (text) => text.setPlaceholder("60").setValue(String(this.plugin.settings.pageSize)).onChange(async (val) => {
        const parsed = Number.parseInt(val, 10);
        if (!Number.isNaN(parsed) && parsed >= 10 && parsed <= 1e3) {
          this.plugin.settings.pageSize = parsed;
          await this.plugin.saveSettings();
        }
      })
    );
    new import_obsidian4.Setting(containerEl).setName("\u5FFD\u7565\u7684\u6587\u4EF6\u6216\u6587\u4EF6\u5939\u540D\u79F0").setDesc("\u7528\u82F1\u6587\u9017\u53F7\u5206\u9694\uFF08\u4EE5 . \u5F00\u5934\u7684\u9690\u85CF\u6587\u4EF6\u5939\u9ED8\u8BA4\u5DF2\u81EA\u52A8\u5FFD\u7565\uFF09\u3002").addText(
      (text) => text.setValue(this.plugin.settings.excludedNames.join(", ")).onChange(async (val) => {
        this.plugin.settings.excludedNames = val.split(",").map((s) => s.trim()).filter(Boolean);
        await this.plugin.saveSettings();
      })
    );
  }
};
