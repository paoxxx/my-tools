/* 独立思维导图 (.xmind) 存储管理模块
   - 每个导图均以官方 XMind 兼容的 .xmind 文件格式独立存放，可直接用官方 XMind 打开编辑
   - 与笔记完全一致的命名与目录体验：独立文件夹、可更改保存位置、恢复默认、在访达中打开、刷新
   - 支持 .xmind / Markdown (.md) 导入，以及导出为 AI 可识别 Markdown (.md) 与标准 .xmind */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFile } = require('node:child_process');
const normalizeNoteTitle = require('../js/note-title.js');
const codec = require('./xmind-codec.js');

const XMIND_EXT_RE = /\.xmind$/i;
const MD_EXT_RE = /\.(md|markdown|txt)$/i;

function safeMindName(t) {
  const s = String(t || '导图')
    .replace(/[\\/*?"<>|\r\n\t]/g, '_')
    .replace(/^\.+/, '')
    .trim()
    .slice(0, 80);
  return s || '导图';
}

function newMindTitle(existingTitles, now = new Date()) {
  const d = now instanceof Date && Number.isFinite(now.getTime()) ? now : new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const base = `导图 ${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 ${pad(d.getHours())}.${pad(d.getMinutes())}`;
  const set = new Set((existingTitles || []).map((x) => normalizeNoteTitle(String(x || ''))));
  if (!set.has(base)) return base;
  let i = 1;
  while (set.has(`${base}（${i}）`)) i++;
  return `${base}（${i}）`;
}

function fallbackIdForFile(fileName) {
  return 'xm-' + crypto.createHash('sha1').update(String(fileName || '')).digest('hex').slice(0, 14);
}

function createMindStore({ app, ipcMain, dialog, shell, BrowserWindow }, getWin, defaultDataRoot, readCfg, writeCfg, opts = {}) {
  const getExportDir = typeof opts.getExportDir === 'function' ? opts.getExportDir : () => defaultDataRoot();
  const setExportDir = typeof opts.setExportDir === 'function' ? opts.setExportDir : () => {};

  let fileOf = new Map(); // id -> fileName
  const metaCache = new Map(); // fullPath -> { mtimeMs, size, id, created, nodeCount }

  const defaultDir = () => {
    const d = path.join(defaultDataRoot(), 'minds');
    fs.mkdirSync(d, { recursive: true });
    return d;
  };

  const getMindDir = () => {
    const custom = readCfg().mindDir;
    if (custom && typeof custom === 'string' && path.isAbsolute(custom)) {
      try {
        fs.mkdirSync(custom, { recursive: true });
        return custom;
      } catch { /* 回退到默认目录 */ }
    }
    return defaultDir();
  };

  const isCustomDir = () => {
    const custom = readCfg().mindDir;
    return !!(custom && typeof custom === 'string' && path.isAbsolute(custom) && path.resolve(custom) !== path.resolve(defaultDir()));
  };

  const getDirInfo = () => {
    const dir = getMindDir();
    const shortName = dir ? dir.split('/').filter(Boolean).pop() || dir : 'minds';
    return { dir, shortName, isCustomDir: isCustomDir() };
  };

  function readQuickMeta(fullPath, fileName, stat) {
    const cached = metaCache.get(fullPath);
    if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
      return cached;
    }
    let id = '';
    let created = stat.birthtimeMs || stat.mtimeMs;
    let nodeCount = 0;
    try {
      const buf = fs.readFileSync(fullPath);
      const decoded = codec.decodeXmindBuffer(buf, path.basename(fileName, path.extname(fileName)));
      if (decoded) {
        if (decoded.id) id = decoded.id;
        if (decoded.created) created = decoded.created;
        if (decoded.mindMap && decoded.mindMap.root) nodeCount = codec.countNodes(decoded.mindMap.root);
      }
    } catch { /* 若被外部占用或非标准扩展，仍使用文件名兜底 ID */ }
    if (!id) id = fallbackIdForFile(fileName);
    const info = { mtimeMs: stat.mtimeMs, size: stat.size, id, created, nodeCount };
    metaCache.set(fullPath, info);
    return info;
  }

  function scanMinds() {
    const dir = getMindDir();
    const out = [];
    fileOf = new Map();
    let names = [];
    try { names = fs.readdirSync(dir); } catch { return out; }

    for (const f of names) {
      if (!XMIND_EXT_RE.test(f) || f.startsWith('.')) continue;
      const full = path.join(dir, f);
      let st;
      try { st = fs.statSync(full); } catch { continue; }
      if (!st.isFile()) continue;

      const meta = readQuickMeta(full, f, st);
      let id = meta.id;
      const prevFile = fileOf.get(id);
      if (prevFile) {
        // 同一个 id 出现重复副本（例如用户在访达直接复制了 .xmind 文件），为副本生成独立 ID 以免冲突
        const prevItem = out.find((x) => x.id === id);
        if (prevItem) {
          id = fallbackIdForFile(f);
        }
      }
      fileOf.set(id, f);
      const rawTitle = f.replace(XMIND_EXT_RE, '');
      out.push({
        id,
        title: normalizeNoteTitle(rawTitle),
        fileName: f,
        path: full,
        modified: Math.round(st.mtimeMs),
        created: Math.round(meta.created || st.birthtimeMs || st.mtimeMs),
        size: st.size,
        nodeCount: meta.nodeCount || 0,
      });
    }
    return out.sort((a, b) => (b.modified - a.modified) || a.title.localeCompare(b.title, 'zh-CN', { numeric: true }));
  }

  function fileOfMind(id) {
    if (!id) return null;
    const dir = getMindDir();
    if (!fileOf.has(id)) scanMinds();
    const f = fileOf.get(id);
    if (f && fs.existsSync(path.join(dir, f))) return path.join(dir, f);
    scanMinds();
    return fileOf.has(id) ? path.join(dir, fileOf.get(id)) : null;
  }

  function loadMind(id) {
    const full = fileOfMind(id);
    if (!full || !fs.existsSync(full)) return null;
    try {
      const st = fs.statSync(full);
      const fileName = path.basename(full);
      const title = normalizeNoteTitle(fileName.replace(XMIND_EXT_RE, ''));
      const buf = fs.readFileSync(full);
      const decoded = codec.decodeXmindBuffer(buf, title);
      return {
        id: id || decoded.id || fallbackIdForFile(fileName),
        sheetId: decoded.sheetId || '',
        title,
        path: full,
        created: decoded.created || Math.round(st.birthtimeMs || st.mtimeMs),
        modified: Math.round(st.mtimeMs),
        mindMap: codec.normalizeMindMap(decoded.mindMap),
      };
    } catch {
      return null;
    }
  }

  function uniqueXmindFileName(dir, title, curFullPath) {
    const base = safeMindName(normalizeNoteTitle(title));
    let name = base + '.xmind';
    let i = 2;
    while (
      fs.existsSync(path.join(dir, name)) &&
      (!curFullPath || path.join(dir, name).toLowerCase() !== curFullPath.toLowerCase())
    ) {
      name = `${base}（${i++}）.xmind`;
    }
    return name;
  }

  function writeMind(mindDoc, { preserveMtime = false } = {}) {
    if (!mindDoc) return null;
    const dir = getMindDir();
    const id = mindDoc.id ? String(mindDoc.id) : codec.uid();
    const cur = fileOfMind(id);
    let prevMtime = null;
    if (preserveMtime && cur && fs.existsSync(cur)) {
      try { prevMtime = fs.statSync(cur).mtime; } catch { /* 忽略 */ }
    }

    const title = normalizeNoteTitle(mindDoc.title || '导图');
    const name = uniqueXmindFileName(dir, title, cur);
    const actualTitle = normalizeNoteTitle(name.replace(XMIND_EXT_RE, ''));
    const target = path.join(dir, name);
    const docToEncode = {
      id,
      sheetId: mindDoc.sheetId || ('sheet-' + id),
      title: actualTitle,
      created: Number(mindDoc.created) || Date.now(),
      modified: preserveMtime && prevMtime ? prevMtime.getTime() : (Number(mindDoc.modified) || Date.now()),
      mindMap: codec.normalizeMindMap(mindDoc.mindMap),
    };

    const xmindBuf = codec.encodeXmindBuffer(docToEncode);
    const tmp = path.join(dir, '.' + id.replace(/[^\w-]/g, '') + '-' + process.pid + '.tmp.xmind');
    fs.writeFileSync(tmp, xmindBuf);
    if (cur && cur !== target && cur.toLowerCase() === target.toLowerCase() && fs.existsSync(cur)) {
      fs.unlinkSync(cur);
    }
    fs.renameSync(tmp, target);
    if (cur && cur !== target && fs.existsSync(cur)) {
      metaCache.delete(cur);
      fs.unlinkSync(cur);
    }
    if (preserveMtime && prevMtime) {
      try { fs.utimesSync(target, prevMtime, prevMtime); } catch { /* 忽略 */ }
    }
    const st = fs.statSync(target);
    fileOf.set(id, name);
    metaCache.set(target, {
      mtimeMs: st.mtimeMs,
      size: st.size,
      id,
      created: docToEncode.created,
      nodeCount: codec.countNodes(docToEncode.mindMap.root),
    });
    return {
      id,
      sheetId: docToEncode.sheetId,
      title: actualTitle,
      fileName: name,
      path: target,
      created: docToEncode.created,
      modified: Math.round(st.mtimeMs),
      size: st.size,
      nodeCount: codec.countNodes(docToEncode.mindMap.root),
    };
  }

  function renameMind(id, newTitle) {
    const doc = loadMind(id);
    if (!doc) return null;
    const cleaned = normalizeNoteTitle(String(newTitle || '').replace(/\s+/g, ' ').trim());
    if (!cleaned) return null;
    doc.title = cleaned;
    return writeMind(doc, { preserveMtime: true });
  }

  async function removeMind(id) {
    const f = fileOfMind(id);
    if (f && fs.existsSync(f)) {
      await shell.trashItem(f);
      metaCache.delete(f);
    }
    fileOf.delete(id);
    return true;
  }

  async function revealMind(id) {
    if (id) {
      const f = fileOfMind(id);
      if (f && fs.existsSync(f)) {
        shell.showItemInFolder(f);
        return { ok: true, path: f };
      }
    }
    const dir = getMindDir();
    const err = await shell.openPath(dir);
    return { ok: !err, path: dir, error: err || '' };
  }

  async function openInOfficialXmind(id) {
    const f = fileOfMind(id);
    if (!f || !fs.existsSync(f)) return { ok: false, error: '未找到导图文件' };
    if (process.platform === 'darwin') {
      const tryOpen = (appName) => new Promise((resolve) => {
        execFile('open', ['-a', appName, f], (err) => resolve(!err));
      });
      if (await tryOpen('Xmind')) return { ok: true, path: f };
      if (await tryOpen('XMind')) return { ok: true, path: f };
    }
    const err = await shell.openPath(f);
    return { ok: !err, path: f, error: err || '' };
  }

  async function chooseDir(parent) {
    const r = await dialog.showOpenDialog(parent || getWin(), {
      title: '选择思维导图（.xmind）保存位置',
      defaultPath: getMindDir(),
      buttonLabel: '保存到这里',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (r.canceled || !r.filePaths.length) return { canceled: true, ...getDirInfo() };
    const nextDir = r.filePaths[0];
    const cfg = readCfg();
    cfg.mindDir = nextDir;
    writeCfg(cfg);
    fileOf.clear();
    metaCache.clear();
    return { canceled: false, ...getDirInfo() };
  }

  function resetDir() {
    const cfg = readCfg();
    delete cfg.mindDir;
    writeCfg(cfg);
    fileOf.clear();
    metaCache.clear();
    return getDirInfo();
  }

  async function importFiles(parent, inputPaths) {
    let files = Array.isArray(inputPaths) ? inputPaths.filter((p) => typeof p === 'string' && p.trim()) : [];
    if (!files.length) {
      const r = await dialog.showOpenDialog(parent || getWin(), {
        title: '导入思维导图（XMind 或 Markdown）',
        buttonLabel: '导入导图',
        properties: ['openFile', 'multiSelections'],
        filters: [
          { name: '思维导图与 Markdown', extensions: ['xmind', 'md', 'markdown', 'txt'] },
          { name: 'XMind 文件', extensions: ['xmind'] },
          { name: 'Markdown 文件', extensions: ['md', 'markdown', 'txt'] },
        ],
      });
      if (r.canceled || !r.filePaths.length) return { canceled: true, imported: [], errors: [] };
      files = r.filePaths;
    }

    const imported = [];
    const errors = [];
    for (const src of files) {
      try {
        if (!fs.existsSync(src) || !fs.statSync(src).isFile()) {
          errors.push(`${path.basename(src)}：文件不存在`);
          continue;
        }
        const ext = path.extname(src);
        const baseTitle = normalizeNoteTitle(path.basename(src, ext));
        let mindMap = null;
        if (XMIND_EXT_RE.test(src)) {
          const buf = fs.readFileSync(src);
          const decoded = codec.decodeXmindBuffer(buf, baseTitle);
          mindMap = decoded && decoded.mindMap;
        } else if (MD_EXT_RE.test(src)) {
          const text = fs.readFileSync(src, 'utf8');
          mindMap = codec.markdownToMindMap(text, baseTitle);
        } else {
          errors.push(`${path.basename(src)}：仅支持 .xmind 或 .md 文件`);
          continue;
        }
        if (!mindMap || !mindMap.root) {
          errors.push(`${path.basename(src)}：未能解析出导图内容`);
          continue;
        }
        const now = Date.now();
        const saved = writeMind({
          id: codec.uid(),
          title: baseTitle || newMindTitle(scanMinds().map((x) => x.title)),
          created: now,
          modified: now,
          mindMap,
        });
        if (saved) imported.push(saved);
      } catch (err) {
        errors.push(`${path.basename(src)}：${err.message || '解析失败'}`);
      }
    }
    return {
      canceled: false,
      imported,
      lastId: imported.length ? imported[imported.length - 1].id : '',
      errors,
    };
  }

  async function exportMarkdown(parent, mindDoc) {
    if (!mindDoc || !mindDoc.mindMap || !mindDoc.mindMap.root) {
      return { ok: false, msg: '当前没有可导出的思维导图' };
    }
    const stem = safeMindName(normalizeNoteTitle(mindDoc.title || mindDoc.mindMap.root.text || '思维导图'));
    let target = process.env.BJ_MIND_EXPORT_PATH || '';
    if (!target) {
      const r = await dialog.showSaveDialog(parent || getWin(), {
        title: '导出思维导图 Markdown（AI 友好格式）',
        defaultPath: path.join(getExportDir(), stem + '.md'),
        filters: [{ name: 'Markdown (.md)', extensions: ['md'] }],
      });
      if (r.canceled || !r.filePath) return { canceled: true };
      target = r.filePath;
      setExportDir(path.dirname(target));
    }
    const md = codec.mindToMarkdown(mindDoc.mindMap);
    fs.writeFileSync(target, md, 'utf8');
    if (!process.env.BJ_MIND_EXPORT_PATH) shell.showItemInFolder(target);
    return { ok: true, path: target };
  }

  async function exportXmind(parent, mindDoc) {
    if (!mindDoc || !mindDoc.mindMap || !mindDoc.mindMap.root) {
      return { ok: false, msg: '当前没有可导出的思维导图' };
    }
    const stem = safeMindName(normalizeNoteTitle(mindDoc.title || mindDoc.mindMap.root.text || '思维导图'));
    let target = process.env.BJ_MIND_EXPORT_PATH || '';
    if (!target) {
      const r = await dialog.showSaveDialog(parent || getWin(), {
        title: '另存为标准 XMind 文件',
        defaultPath: path.join(getExportDir(), stem + '.xmind'),
        filters: [{ name: 'XMind 思维导图 (.xmind)', extensions: ['xmind'] }],
      });
      if (r.canceled || !r.filePath) return { canceled: true };
      target = r.filePath;
      setExportDir(path.dirname(target));
    }
    const buf = codec.encodeXmindBuffer(mindDoc);
    fs.writeFileSync(target, buf);
    if (!process.env.BJ_MIND_EXPORT_PATH) shell.showItemInFolder(target);
    return { ok: true, path: target };
  }

  const parentOf = (e) => (BrowserWindow && e && e.sender ? BrowserWindow.fromWebContents(e.sender) : null) || getWin();
  function registerIpc() {
    ipcMain.handle('minds:list', () => scanMinds());
    ipcMain.handle('minds:load', (_e, id) => loadMind(id));
    ipcMain.handle('minds:save', (_e, doc) => writeMind(doc));
    ipcMain.on('minds:saveSync', (e, doc) => {
      try { writeMind(doc); } catch { /* 忽略 */ }
      e.returnValue = true;
    });
    ipcMain.handle('minds:rename', (_e, id, title) => renameMind(id, title));
    ipcMain.handle('minds:remove', (_e, id) => removeMind(id));
    ipcMain.handle('minds:getDir', () => getDirInfo());
    ipcMain.handle('minds:chooseDir', (e) => chooseDir(parentOf(e)));
    ipcMain.handle('minds:resetDir', () => resetDir());
    ipcMain.handle('minds:reveal', (_e, id) => revealMind(id));
    ipcMain.handle('minds:openExternal', (_e, id) => openInOfficialXmind(id));
    ipcMain.handle('minds:import', (e, paths) => importFiles(parentOf(e), paths));
    ipcMain.handle('minds:exportMd', (e, doc) => exportMarkdown(parentOf(e), doc));
    ipcMain.handle('minds:exportXmind', (e, doc) => exportXmind(parentOf(e), doc));
  }

  return {
    registerIpc,
    getMindDir,
    getDirInfo,
    scanMinds,
    loadMind,
    writeMind,
    renameMind,
    removeMind,
    revealMind,
    openInOfficialXmind,
    chooseDir,
    resetDir,
    importFiles,
    exportMarkdown,
    exportXmind,
    newMindTitle,
  };
}

module.exports = { createMindStore, newMindTitle, safeMindName };
