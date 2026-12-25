import { App, Modal, Notice, TAbstractFile, TFile, TFolder, WorkspaceLeaf, normalizePath } from "obsidian";

const INVALID_CHARS_RE = /[\\/:*?"<>|]/;

export function joinVaultPath(parentPath: string, name: string): string {
  const cleanName = name.trim();
  if (!parentPath || parentPath === "/") {
    return normalizePath(cleanName);
  }
  return normalizePath(`${parentPath}/${cleanName}`);
}

export function validateItemName(rawName: string): string | null {
  const trimmed = rawName.trim();
  if (!trimmed) {
    return "名称不能为空";
  }
  if (trimmed === "." || trimmed === "..") {
    return "名称不能为 . 或 ..";
  }
  if (INVALID_CHARS_RE.test(trimmed)) {
    return "名称不能包含 \\ / : * ? \" < > |";
  }
  return null;
}

export function getParentPath(filePath: string): string {
  const idx = filePath.lastIndexOf("/");
  return idx === -1 ? "" : filePath.slice(0, idx);
}

export function isDescendantPath(ancestorPath: string, candidatePath: string): boolean {
  if (!ancestorPath) return true;
  if (ancestorPath === candidatePath) return true;
  return candidatePath.startsWith(`${ancestorPath}/`);
}

export async function createNoteInFolder(
  app: App,
  parentPath: string,
  rawName: string
): Promise<TFile | null> {
  const err = validateItemName(rawName);
  if (err) {
    new Notice(err);
    return null;
  }

  let fileName = rawName.trim();
  if (!fileName.includes(".")) {
    fileName = `${fileName}.md`;
  }

  const targetPath = joinVaultPath(parentPath, fileName);
  if (app.vault.getAbstractFileByPath(targetPath)) {
    new Notice(`已存在同名文件：${fileName}`);
    return null;
  }

  try {
    const created = await app.vault.create(targetPath, "");
    new Notice(`已新建笔记：${created.basename}`);
    return created;
  } catch (error) {
    console.error("[Vault XMind] createNoteInFolder error:", error);
    new Notice(`新建笔记失败：${String(error)}`);
    return null;
  }
}

export async function createFolderInFolder(
  app: App,
  parentPath: string,
  rawName: string
): Promise<TFolder | null> {
  const err = validateItemName(rawName);
  if (err) {
    new Notice(err);
    return null;
  }

  const folderName = rawName.trim();
  const targetPath = joinVaultPath(parentPath, folderName);
  if (app.vault.getAbstractFileByPath(targetPath)) {
    new Notice(`已存在同名文件夹：${folderName}`);
    return null;
  }

  try {
    await app.vault.createFolder(targetPath);
    const created = app.vault.getAbstractFileByPath(targetPath);
    new Notice(`已新建文件夹：${folderName}`);
    return created instanceof TFolder ? created : null;
  } catch (error) {
    console.error("[Vault XMind] createFolderInFolder error:", error);
    new Notice(`新建文件夹失败：${String(error)}`);
    return null;
  }
}

export async function renameAbstractFile(
  app: App,
  target: TAbstractFile,
  rawNewName: string
): Promise<string | null> {
  const err = validateItemName(rawNewName);
  if (err) {
    new Notice(err);
    return null;
  }

  let nextName = rawNewName.trim();
  if (target instanceof TFile && target.extension && !nextName.includes(".")) {
    nextName = `${nextName}.${target.extension}`;
  }

  const parentPath = target.parent ? target.parent.path : "";
  const normalizedParent = parentPath === "/" ? "" : parentPath;
  const newPath = joinVaultPath(normalizedParent, nextName);

  if (newPath === target.path) {
    return target.path;
  }

  if (app.vault.getAbstractFileByPath(newPath)) {
    new Notice(`同目录下已存在「${nextName}」`);
    return null;
  }

  try {
    await app.fileManager.renameFile(target, newPath);
    new Notice(`已重命名为：${nextName}`);
    return newPath;
  } catch (error) {
    console.error("[Vault XMind] renameAbstractFile error:", error);
    new Notice(`重命名失败：${String(error)}`);
    return null;
  }
}

export function canMoveToFolder(
  source: TAbstractFile,
  targetFolderPath: string
): { ok: boolean; reason?: string } {
  const normalizedTarget = targetFolderPath === "/" ? "" : targetFolderPath;
  const currentParent = source.parent ? (source.parent.path === "/" ? "" : source.parent.path) : "";

  if (currentParent === normalizedTarget) {
    return { ok: false, reason: "已在该文件夹内" };
  }

  if (source instanceof TFolder) {
    if (source.path === normalizedTarget || isDescendantPath(source.path, normalizedTarget)) {
      return { ok: false, reason: "不能将文件夹移动到自身或其子文件夹中" };
    }
  }

  return { ok: true };
}

export async function moveAbstractFile(
  app: App,
  source: TAbstractFile,
  targetFolderPath: string
): Promise<string | null> {
  const check = canMoveToFolder(source, targetFolderPath);
  if (!check.ok) {
    if (check.reason) new Notice(check.reason);
    return null;
  }

  const normalizedTarget = targetFolderPath === "/" ? "" : targetFolderPath;
  const destPath = joinVaultPath(normalizedTarget, source.name);

  if (app.vault.getAbstractFileByPath(destPath)) {
    new Notice(`目标文件夹中已存在「${source.name}」`);
    return null;
  }

  try {
    await app.fileManager.renameFile(source, destPath);
    const destLabel = normalizedTarget || app.vault.getName();
    new Notice(`已移动「${source.name}」→「${destLabel}」`);
    return destPath;
  } catch (error) {
    console.error("[Vault XMind] moveAbstractFile error:", error);
    new Notice(`移动失败：${String(error)}`);
    return null;
  }
}

export async function openNoteFromMindMap(
  app: App,
  file: TFile,
  mindMapLeaf: WorkspaceLeaf,
  preferSplit: boolean
): Promise<void> {
  // 如果这个笔记已经在某个标签页打开了，直接激活它
  const existingLeaves = app.workspace.getLeavesOfType("markdown");
  for (const leaf of existingLeaves) {
    const viewState = leaf.getViewState();
    if (viewState?.state?.file === file.path) {
      app.workspace.setActiveLeaf(leaf, { focus: true });
      return;
    }
  }

  if (preferSplit) {
    // 复用非导图视图的已有 markdown 编辑器叶节点，避免无限新增分屏
    const otherLeaf = existingLeaves.find((leaf) => leaf !== mindMapLeaf);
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

export function revealInFileExplorer(app: App, target: TAbstractFile): void {
  const fileExplorerLeaves = app.workspace.getLeavesOfType("file-explorer");
  if (fileExplorerLeaves.length > 0) {
    const explorerView = fileExplorerLeaves[0].view as unknown as {
      revealInFolder?: (file: TAbstractFile) => void;
    };
    if (typeof explorerView?.revealInFolder === "function") {
      explorerView.revealInFolder(target);
      app.workspace.revealLeaf(fileExplorerLeaves[0]);
      return;
    }
  }
  new Notice("未找到左侧文件列表面板");
}

export class ConfirmTrashModal extends Modal {
  private readonly targetName: string;
  private readonly isFolder: boolean;
  private readonly onConfirm: () => Promise<void>;

  constructor(app: App, target: TAbstractFile, onConfirm: () => Promise<void>) {
    super(app);
    this.targetName = target.name;
    this.isFolder = target instanceof TFolder;
    this.onConfirm = onConfirm;
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("vx-confirm-modal");

    contentEl.createEl("h3", {
      text: this.isFolder ? "移入废纸篓（文件夹）" : "移入废纸篓（笔记）"
    });

    contentEl.createEl("p", {
      text: this.isFolder
        ? `确定要将文件夹「${this.targetName}」及其内部所有内容移入废纸篓吗？你可以在系统废纸篓中恢复。`
        : `确定要将「${this.targetName}」移入废纸篓吗？你可以在系统废纸篓中恢复。`
    });

    const btnRow = contentEl.createDiv({ cls: "vx-confirm-actions" });
    const cancelBtn = btnRow.createEl("button", { text: "取消" });
    cancelBtn.addEventListener("click", () => this.close());

    const confirmBtn = btnRow.createEl("button", {
      text: "移入废纸篓",
      cls: "mod-warning"
    });
    confirmBtn.addEventListener("click", async () => {
      confirmBtn.disabled = true;
      await this.onConfirm();
      this.close();
    });
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
