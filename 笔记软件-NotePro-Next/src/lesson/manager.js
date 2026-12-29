/* 教案提词文件管理（Obsidian 风格文件夹/笔记树 + Markdown 读写 + 自定义根目录）
   - 默认指向用户 Obsidian 笔记库上级目录（~/Library/Mobile Documents/iCloud~md~obsidian/Documents/Notes），
     若该目录不存在则自动回退到 NotePro-Next 独立数据目录下的 lessons/；
   - 所有读写操作严格校验位于当前根目录边界内，绝不越界，不触碰原版 Note Pro 数据。 */
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');

const ALLOWED_EXTS = new Set(['.md', '.markdown', '.txt']);
const IGNORED_NAMES = new Set(['node_modules', '.DS_Store', '.obsidian', '.git', '.trash', '.agents', '.claude', '.claudian']);
const MAX_DEPTH = 10;
const MAX_NODES = 30000;
const MAX_BACKUPS_PER_FILE = 30;

const collator = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' });

function defaultObsidianNotesDir() {
  return path.join(os.homedir(), 'Library', 'Mobile Documents', 'iCloud~md~obsidian', 'Documents', 'Notes');
}

function isHiddenOrIgnored(name) {
  if (!name) return true;
  if (name.startsWith('.')) return true;
  return IGNORED_NAMES.has(name);
}

function sanitizeFileName(raw) {
  return String(raw || '')
    .replace(/[\\/*?"<>|:\r\n\t]/g, '_')
    .replace(/^\.+/, '')
    .trim()
    .slice(0, 120);
}

function resolveInside(rootDir, relPath) {
  const root = path.resolve(rootDir);
  const cleaned = String(relPath || '').replace(/^[/\\]+/, '');
  const full = path.resolve(root, cleaned);
  const rel = path.relative(root, full);
  if (rel.startsWith('..') || path.isAbsolute(rel)) return null;
  return { root, full, rel: rel.split(path.sep).join('/') };
}

function scanDirectoryTree(rootDir) {
  let count = 0;
  function walk(absDir, relDir, depth) {
    if (depth > MAX_DEPTH || count >= MAX_NODES) return [];
    let entries;
    try {
      entries = fs.readdirSync(absDir, { withFileTypes: true });
    } catch {
      return [];
    }
    const dirs = [];
    const files = [];
    for (const ent of entries) {
      if (count >= MAX_NODES) break;
      const name = ent.name;
      if (isHiddenOrIgnored(name)) continue;
      const absPath = path.join(absDir, name);
      const relPath = relDir ? `${relDir}/${name}` : name;
      let isDir = ent.isDirectory();
      let isFile = ent.isFile();
      if (ent.isSymbolicLink()) {
        try {
          const st = fs.statSync(absPath);
          isDir = st.isDirectory();
          isFile = st.isFile();
        } catch {
          continue;
        }
      }
      if (isDir) {
        count += 1;
        const children = walk(absPath, relPath, depth + 1);
        const noteCount = children.reduce((acc, c) => acc + (c.type === 'dir' ? c.noteCount : 1), 0);
        // 若文件夹既没有教案文件也没有包含教案的子文件夹，仍保留空目录但排在含教案目录内正常展示；跳过纯附件二进制目录（如 assets/images 无任何 md）
        let hasOtherOnly = false;
        if (children.length === 0) {
          try {
            const rawNames = fs.readdirSync(absPath).filter((x) => !isHiddenOrIgnored(x));
            if (rawNames.length > 0) hasOtherOnly = true;
          } catch { /* 忽略 */ }
        }
        if (hasOtherOnly) continue;
        dirs.push({
          type: 'dir',
          name,
          relPath,
          noteCount,
          children,
        });
      } else if (isFile) {
        const ext = path.extname(name).toLowerCase();
        if (!ALLOWED_EXTS.has(ext)) continue;
        let mtimeMs = 0;
        let size = 0;
        try {
          const st = fs.statSync(absPath);
          mtimeMs = st.mtimeMs || 0;
          size = st.size || 0;
        } catch { /* 忽略 */ }
        count += 1;
        files.push({
          type: 'file',
          name,
          title: name.slice(0, name.length - ext.length),
          ext,
          relPath,
          mtimeMs,
          size,
        });
      }
    }
    dirs.sort((a, b) => collator.compare(a.name, b.name));
    files.sort((a, b) => collator.compare(a.name, b.name));
    return dirs.concat(files);
  }
  return walk(rootDir, '', 0);
}

function register({ app, ipcMain, dialog, shell }, getWin, fallbackBaseDir) {
  const prefsPath = () => path.join(app.getPath('userData'), 'lesson-prefs.json');
  const backupsRootDir = () => {
    const d = path.join(app.getPath('userData'), 'lesson-backups');
    try { fs.mkdirSync(d, { recursive: true }); } catch { /* 忽略 */ }
    return d;
  };
  const backupBucketDir = (absPath) => {
    const key = crypto.createHash('sha1').update(path.resolve(absPath)).digest('hex').slice(0, 16);
    const d = path.join(backupsRootDir(), key);
    try { fs.mkdirSync(d, { recursive: true }); } catch { /* 忽略 */ }
    return d;
  };
  function makePreviewSnippet(text) {
    return String(text || '')
      .replace(/^---[\s\S]*?---\s*/, '')
      .replace(/[#>*`~\[\]]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 68);
  }
  function createBackupSnapshot(absPath, relPath, content, reason) {
    try {
      const dir = backupBucketDir(absPath);
      const now = Date.now();
      const rand = crypto.randomBytes(2).toString('hex');
      const id = `${now}_${rand}`;
      const payload = {
        id,
        relPath,
        absPath: path.resolve(absPath),
        title: path.basename(absPath),
        reason: reason || '修改前自动留底',
        savedAt: now,
        size: Buffer.byteLength(String(content || ''), 'utf8'),
        preview: makePreviewSnippet(content),
        content: String(content || ''),
      };
      fs.writeFileSync(path.join(dir, `${id}.json`), JSON.stringify(payload), 'utf8');
      // 每个教案保留最近 MAX_BACKUPS_PER_FILE 份快照
      const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
      if (files.length > MAX_BACKUPS_PER_FILE) {
        const drop = files.slice(0, files.length - MAX_BACKUPS_PER_FILE);
        for (const f of drop) {
          try { fs.unlinkSync(path.join(dir, f)); } catch { /* 忽略 */ }
        }
      }
      return id;
    } catch {
      return '';
    }
  }

  function readPrefs() {
    try {
      if (fs.existsSync(prefsPath())) {
        return JSON.parse(fs.readFileSync(prefsPath(), 'utf8')) || {};
      }
    } catch { /* 忽略 */ }
    return {};
  }

  function writePrefs(patch) {
    try {
      const next = Object.assign(readPrefs(), patch || {});
      fs.mkdirSync(path.dirname(prefsPath()), { recursive: true });
      fs.writeFileSync(prefsPath(), JSON.stringify(next, null, 2));
      return next;
    } catch {
      return readPrefs();
    }
  }

  function defaultRootDir() {
    const obsidianDir = defaultObsidianNotesDir();
    try {
      if (fs.existsSync(obsidianDir) && fs.statSync(obsidianDir).isDirectory()) {
        return obsidianDir;
      }
    } catch { /* 忽略 */ }
    const base = typeof fallbackBaseDir === 'function' ? fallbackBaseDir() : path.join(app.getPath('userData'), 'lessons');
    const dir = path.join(base, '教案');
    try { fs.mkdirSync(dir, { recursive: true }); } catch { /* 忽略 */ }
    return dir;
  }

  function getRootInfo() {
    const prefs = readPrefs();
    const defDir = defaultRootDir();
    let dir = defDir;
    let isCustomDir = false;
    if (prefs.customDir && typeof prefs.customDir === 'string') {
      try {
        if (fs.existsSync(prefs.customDir) && fs.statSync(prefs.customDir).isDirectory()) {
          dir = prefs.customDir;
          isCustomDir = path.resolve(dir) !== path.resolve(defDir);
        }
      } catch { /* 忽略 */ }
    }
    const shortName = path.basename(dir) || dir;
    return { dir, shortName, isCustomDir, defaultDir: defDir };
  }

  function getTree() {
    const info = getRootInfo();
    // 明确检测根目录读取权限，避免权限不足时被吞成空列表
    try {
      fs.readdirSync(info.dir);
    } catch (err) {
      const code = err && err.code ? ` (${err.code})` : '';
      throw new Error(`无法读取教案目录${code}，请点击「更改教案文件夹位置」重新授权选择`);
    }
    const tree = scanDirectoryTree(info.dir);
    return { ...info, tree };
  }

  function readFile({ relPath } = {}) {
    const info = getRootInfo();
    const target = resolveInside(info.dir, relPath);
    if (!target || !target.rel) throw new Error('无效的教案路径');
    const ext = path.extname(target.full).toLowerCase();
    if (!ALLOWED_EXTS.has(ext)) throw new Error('仅支持读取 Markdown 或 TXT 教案文件');
    if (!fs.existsSync(target.full)) throw new Error('文件不存在或已移动');
    const st = fs.statSync(target.full);
    if (!st.isFile()) throw new Error('目标不是文本文件');
    if (st.size > 5 * 1024 * 1024) throw new Error('文件超过 5MB，暂不支持在侧边栏直接打开');
    const content = fs.readFileSync(target.full, 'utf8');
    const name = path.basename(target.full);
    const folder = path.dirname(target.rel) === '.' ? '' : path.dirname(target.rel);
    return {
      relPath: target.rel,
      name,
      title: name.slice(0, name.length - ext.length),
      ext,
      folder,
      content,
      mtimeMs: st.mtimeMs || Date.now(),
      size: st.size || content.length,
    };
  }

  function writeFile({ relPath, content, expectedMtimeMs, force = false, reason = '' } = {}) {
    const info = getRootInfo();
    const target = resolveInside(info.dir, relPath);
    if (!target || !target.rel) throw new Error('无效的教案路径');
    const ext = path.extname(target.full).toLowerCase();
    if (!ALLOWED_EXTS.has(ext)) throw new Error('仅支持保存 Markdown 或 TXT 教案文件');
    const text = typeof content === 'string' ? content : '';

    let prevContent = null;
    if (fs.existsSync(target.full)) {
      const curSt = fs.statSync(target.full);
      prevContent = fs.readFileSync(target.full, 'utf8');
      // 双向编辑冲突保护：磁盘文件比打开时的时间戳更新（容忍 50ms 文件系统抖动）
      const exp = Number(expectedMtimeMs);
      if (!force && Number.isFinite(exp) && exp > 0 && (curSt.mtimeMs - exp) > 50 && prevContent !== text) {
        return {
          conflict: true,
          relPath: target.rel,
          diskMtimeMs: curSt.mtimeMs,
          diskContent: prevContent,
        };
      }
    }

    let backupId = '';
    if (prevContent !== null && prevContent !== text) {
      backupId = createBackupSnapshot(
        target.full,
        target.rel,
        prevContent,
        force ? '冲突覆盖前原稿' : (reason || '修改前自动留底')
      );
    }

    fs.mkdirSync(path.dirname(target.full), { recursive: true });
    fs.writeFileSync(target.full, text, 'utf8');
    const st = fs.statSync(target.full);
    return {
      conflict: false,
      relPath: target.rel,
      mtimeMs: st.mtimeMs || Date.now(),
      size: st.size || text.length,
      backupId,
    };
  }

  function saveDraftBackup({ relPath, content, reason = '冲突保留草稿' } = {}) {
    const info = getRootInfo();
    const target = resolveInside(info.dir, relPath);
    if (!target || !target.rel) throw new Error('无效的教案路径');
    const id = createBackupSnapshot(target.full, target.rel, typeof content === 'string' ? content : '', reason);
    return { backupId: id };
  }

  function listBackups({ relPath } = {}) {
    const info = getRootInfo();
    const target = resolveInside(info.dir, relPath);
    if (!target || !target.rel) throw new Error('无效的教案路径');
    const dir = backupBucketDir(target.full);
    const items = [];
    try {
      const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort().reverse();
      for (const f of files) {
        try {
          const obj = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
          if (!obj || !obj.id) continue;
          items.push({
            id: obj.id,
            reason: obj.reason || '自动留底',
            savedAt: obj.savedAt || 0,
            size: obj.size || 0,
            preview: obj.preview || '',
          });
        } catch { /* 跳过损坏快照 */ }
      }
    } catch { /* 忽略 */ }
    return { relPath: target.rel, backupsDir: dir, items };
  }

  function restoreBackup({ relPath, backupId } = {}) {
    const info = getRootInfo();
    const target = resolveInside(info.dir, relPath);
    if (!target || !target.rel) throw new Error('无效的教案路径');
    const safeId = String(backupId || '').replace(/[^a-zA-Z0-9_-]/g, '');
    if (!safeId) throw new Error('无效的历史快照 ID');
    const dir = backupBucketDir(target.full);
    const snapPath = path.join(dir, `${safeId}.json`);
    if (!fs.existsSync(snapPath)) throw new Error('未找到该历史快照');
    const snap = JSON.parse(fs.readFileSync(snapPath, 'utf8'));
    if (!snap || typeof snap.content !== 'string') throw new Error('快照内容无效');
    if (fs.existsSync(target.full)) {
      const curContent = fs.readFileSync(target.full, 'utf8');
      if (curContent !== snap.content) {
        createBackupSnapshot(target.full, target.rel, curContent, '恢复历史前当前稿');
      }
    }
    fs.mkdirSync(path.dirname(target.full), { recursive: true });
    fs.writeFileSync(target.full, snap.content, 'utf8');
    return readFile({ relPath: target.rel });
  }

  function openBackupsDir({ relPath } = {}) {
    const info = getRootInfo();
    if (relPath) {
      const target = resolveInside(info.dir, relPath);
      if (target && target.rel) {
        shell.openPath(backupBucketDir(target.full));
        return { opened: true };
      }
    }
    shell.openPath(backupsRootDir());
    return { opened: true };
  }

  function createFile({ folderRel = '', title = '', content = '' } = {}) {
    const info = getRootInfo();
    const folderTarget = folderRel ? resolveInside(info.dir, folderRel) : { root: info.dir, full: info.dir, rel: '' };
    if (!folderTarget) throw new Error('无效的目标文件夹');
    const cleanBase = sanitizeFileName(title) || `新教案 ${new Date().toISOString().slice(0, 10)}`;
    const hasExt = ALLOWED_EXTS.has(path.extname(cleanBase).toLowerCase());
    const ext = hasExt ? path.extname(cleanBase).toLowerCase() : '.md';
    const stem = hasExt ? cleanBase.slice(0, -ext.length) : cleanBase;
    fs.mkdirSync(folderTarget.full, { recursive: true });
    let fileName = stem + ext;
    let abs = path.join(folderTarget.full, fileName);
    let idx = 2;
    while (fs.existsSync(abs) && idx < 200) {
      fileName = `${stem} ${idx}${ext}`;
      abs = path.join(folderTarget.full, fileName);
      idx += 1;
    }
    const initial = typeof content === 'string' && content.length ? content : `# ${stem}\n\n`;
    fs.writeFileSync(abs, initial, 'utf8');
    const rel = path.relative(info.dir, abs).split(path.sep).join('/');
    return readFile({ relPath: rel });
  }

  function renameFile({ relPath, newTitle } = {}) {
    const info = getRootInfo();
    const target = resolveInside(info.dir, relPath);
    if (!target || !target.rel || !fs.existsSync(target.full)) throw new Error('原文件不存在');
    const origExt = path.extname(target.full).toLowerCase();
    if (!ALLOWED_EXTS.has(origExt)) throw new Error('不支持重命名该类型文件');
    const clean = sanitizeFileName(newTitle);
    if (!clean) throw new Error('文件名不能为空');
    const newExt = ALLOWED_EXTS.has(path.extname(clean).toLowerCase()) ? path.extname(clean).toLowerCase() : origExt;
    const stem = ALLOWED_EXTS.has(path.extname(clean).toLowerCase()) ? clean.slice(0, -newExt.length) : clean;
    const nextAbs = path.join(path.dirname(target.full), stem + newExt);
    if (path.resolve(nextAbs) === path.resolve(target.full)) {
      return { relPath: target.rel, name: path.basename(target.full), title: stem };
    }
    if (fs.existsSync(nextAbs)) throw new Error('同名文件已存在');
    fs.renameSync(target.full, nextAbs);
    const nextRel = path.relative(info.dir, nextAbs).split(path.sep).join('/');
    return { relPath: nextRel, name: path.basename(nextAbs), title: stem };
  }

  async function chooseDir() {
    const info = getRootInfo();
    const win = typeof getWin === 'function' ? getWin() : null;
    const opts = {
      title: '选择教案文件夹',
      defaultPath: info.dir,
      properties: ['openDirectory', 'createDirectory'],
    };
    const r = win && !win.isDestroyed() ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
    if (!r || r.canceled || !r.filePaths || !r.filePaths[0]) {
      return { canceled: true, ...info };
    }
    const chosen = r.filePaths[0];
    writePrefs({ customDir: chosen });
    return getTree();
  }

  function resetDir() {
    writePrefs({ customDir: '' });
    return getTree();
  }

  function reveal({ relPath } = {}) {
    const info = getRootInfo();
    if (relPath) {
      const target = resolveInside(info.dir, relPath);
      if (target && fs.existsSync(target.full)) {
        shell.showItemInFolder(target.full);
        return { revealed: true };
      }
    }
    shell.openPath(info.dir);
    return { revealed: true };
  }

  function setCustomDirDirect(dir) {
    if (!dir) {
      writePrefs({ customDir: '' });
      return getTree();
    }
    writePrefs({ customDir: path.resolve(dir) });
    return getTree();
  }

  const rpcMethods = {
    'lesson:tree': () => getTree(),
    'lesson:read': (p) => readFile(p),
    'lesson:write': (p) => writeFile(p),
    'lesson:saveDraftBackup': (p) => saveDraftBackup(p),
    'lesson:backups': (p) => listBackups(p),
    'lesson:restoreBackup': (p) => restoreBackup(p),
    'lesson:openBackupsDir': (p) => openBackupsDir(p),
    'lesson:create': (p) => createFile(p),
    'lesson:rename': (p) => renameFile(p),
    'lesson:chooseDir': () => chooseDir(),
    'lesson:resetDir': () => resetDir(),
    'lesson:reveal': (p) => reveal(p),
  };

  if (ipcMain) {
    for (const [m, fn] of Object.entries(rpcMethods)) {
      ipcMain.handle(m, (_e, params) => fn(params || {}));
    }
  }

  return {
    getRootInfo,
    getTree,
    readFile,
    writeFile,
    saveDraftBackup,
    listBackups,
    restoreBackup,
    openBackupsDir,
    createFile,
    renameFile,
    chooseDir,
    resetDir,
    reveal,
    setCustomDirDirect,
    backupsRootDir,
    registerBridgeRpc(bridge) {
      if (!bridge || typeof bridge.registerRpc !== 'function') return;
      for (const [m, fn] of Object.entries(rpcMethods)) {
        bridge.registerRpc(m, fn);
      }
    },
  };
}

module.exports = { register, scanDirectoryTree, defaultObsidianNotesDir, resolveInside };
