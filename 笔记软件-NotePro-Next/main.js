/* 笔记软件 主进程 */
const { app, BrowserWindow, WebContentsView, session, ipcMain, dialog, Menu, shell, clipboard, nativeImage, globalShortcut } = require('electron');
const path = require('path');
const normalizeNoteTitle = require('./src/js/note-title.js');
const fs = require('fs');
const { pathToFileURL, fileURLToPath } = require('url');
const { execFile } = require('child_process');

app.setName('NotePro-Next');
// 新版与原版完全隔离：不读取、不迁移、不覆盖原版设置。
app.setPath('userData', path.join(app.getPath('appData'), 'NotePro-Next'));
const SRC = path.join(__dirname, 'src');
const defaultNotesDir = () => {
  const d = path.join(app.getPath('documents'), 'NotePro-Next');
  fs.mkdirSync(d, { recursive: true });
  return d;
};
const notesDir = () => {
  const custom = readCfg().notesDir;
  if (custom && typeof custom === 'string' && path.isAbsolute(custom)) {
    try {
      fs.mkdirSync(custom, { recursive: true });
      return custom;
    } catch { /* 回退到默认目录 */ }
  }
  return defaultNotesDir();
};
const getNotesDirInfo = () => {
  const dir = notesDir();
  const def = defaultNotesDir();
  const custom = readCfg().notesDir;
  const isCustomDir = !!(custom && typeof custom === 'string' && path.isAbsolute(custom) && path.resolve(custom) !== path.resolve(def));
  const shortName = dir ? dir.split('/').filter(Boolean).pop() || dir : 'NotePro-Next';
  return { dir, shortName, isCustomDir };
};
// 文稿/上课留存：集中存放每次「课后分享」独立打包文件夹与软件可清理缓存，保持「下载」干净且便于后续一键清理
const classArchiveDir = () => {
  const d = path.join(app.getPath('documents'), '上课留存');
  fs.mkdirSync(d, { recursive: true });
  return d;
};
const classShareRootDir = () => {
  const d = path.join(classArchiveDir(), '课后分享');
  fs.mkdirSync(d, { recursive: true });
  return d;
};
const classCacheRootDir = () => {
  const d = path.join(classArchiveDir(), '软件缓存');
  fs.mkdirSync(d, { recursive: true });
  return d;
};

let win = null;
const pdfLib = require('./src/pdf/library.js');
pdfLib.register({ app, ipcMain, dialog }, () => win, defaultNotesDir, classCacheRootDir);
const controllerBridge = require('./src/controller/bridge.js').createBridge({ app, ipcMain }, () => win, __dirname, {
  onSidebarDockSync: (sidebarWidth) => reserveLeftSpaceForSidebar(sidebarWidth),
});
const recorder = require('./src/recorder/manager.js').register({ app, ipcMain, dialog, shell, clipboard }, () => win, defaultNotesDir, readCfg, writeCfg, {
  cacheRootDir: classCacheRootDir,
  notifyCompanion: (msg, ms) => controllerBridge.broadcast('toast', { msg, ms: ms || 1800 }),
  broadcastLive: (payload) => controllerBridge.broadcast('transcriptLive', payload),
});
recorder.registerBridgeRpc(controllerBridge);
const mindStore = require('./src/mind/store.js').createMindStore(
  { app, ipcMain, dialog, shell, BrowserWindow },
  () => win,
  defaultNotesDir,
  readCfg,
  writeCfg,
  {
    getExportDir: () => exportDir(),
    setExportDir: (d) => { const c = readCfg(); c.exportDir = d; writeCfg(c); },
  }
);
mindStore.registerIpc();
// 教案功能（src/lesson/manager.js）已封存，保留源码按需随时可恢复启用
const meetingLink = require('./src/recorder/meeting-link.js').register({ app, ipcMain, clipboard }, () => win, (msg, ms) => controllerBridge.sendToast(msg, ms));
const incognitoBrowser = require('./src/browser/incognito.js').register({ app, ipcMain, WebContentsView, session, Menu, clipboard }, () => win);

// 窗口大小和位置：记住上次退出时的样子（屏幕换了、位置跑到屏幕外就只保留大小）
function savedBounds() {
  const b = readCfg().win;
  if (!b || !(b.width > 300) || !(b.height > 200)) return null;
  try {
    const { screen } = require('electron');
    const wa = screen.getDisplayMatching(b).workArea;
    const visible = b.x < wa.x + wa.width - 60 && b.x + b.width > wa.x + 60 && b.y >= wa.y - 10 && b.y < wa.y + wa.height - 40;
    return visible ? b : { width: Math.min(b.width, wa.width), height: Math.min(b.height, wa.height) };
  } catch (e) { return { width: b.width, height: b.height }; }
}
function rememberBounds(w) {
  let t = 0;
  const save = () => {
    if (!w || w.isDestroyed() || w.isFullScreen() || w.isMinimized()) return;
    const c = readCfg(); c.win = w.getBounds(); writeCfg(c);
  };
  const later = () => { clearTimeout(t); t = setTimeout(save, 400); };
  w.on('resize', later);
  w.on('move', later);
  w.on('close', () => { clearTimeout(t); save(); });
}
// 为左侧固定侧边栏预留同屏并排空间，确保侧边栏与白板主界面同步同屏、互不遮挡
const SIDEBAR_EDGE = 6;
const SIDEBAR_GAP = 8;
let connectedSidebarWidth = 0;
let adjustingMainForSidebar = false;

function reserveLeftSpaceForSidebar(rawWidth, { force = false } = {}) {
  const w = win;
  const num = Number(rawWidth);
  if (Number.isFinite(num) && num <= 0) {
    connectedSidebarWidth = 0;
    return false;
  }
  const sw = Math.max(240, Math.min(720, Math.round(num || 0)));
  if (sw > 0) connectedSidebarWidth = sw;
  const sidebarW = connectedSidebarWidth;
  if (!sidebarW || !w || w.isDestroyed() || w.isFullScreen() || w.isMinimized()) return false;
  const { screen } = require('electron');
  const b = w.getBounds();
  const wa = screen.getDisplayMatching(b).workArea;
  const minMainX = wa.x + SIDEBAR_EDGE + sidebarW + SIDEBAR_GAP;
  const maxRight = wa.x + wa.width - SIDEBAR_EDGE;
  const availW = maxRight - minMainX;
  const neededX = availW >= 640
    ? minMainX
    : Math.max(wa.x + SIDEBAR_EDGE, maxRight - Math.min(b.width, Math.max(640, wa.width - SIDEBAR_EDGE * 2)));
  if (!force && b.x >= neededX && b.x + b.width <= maxRight + 2) return false;
  let nextX = Math.max(b.x, neededX);
  let nextW = b.width;
  let nextH = b.height;
  let nextY = b.y;
  if (nextX + nextW > maxRight) {
    nextW = Math.max(640, Math.min(nextW, maxRight - nextX));
    if (nextX + nextW > maxRight) {
      nextX = Math.max(wa.x + SIDEBAR_EDGE, maxRight - nextW);
    }
  }
  if (readCfg().winRatio && nextW !== b.width) {
    nextH = Math.max(400, Math.min(wa.height - SIDEBAR_EDGE * 2, Math.round(nextW / IPAD_RATIO)));
    if (nextY + nextH > wa.y + wa.height - SIDEBAR_EDGE) {
      nextY = Math.max(wa.y + SIDEBAR_EDGE, wa.y + wa.height - SIDEBAR_EDGE - nextH);
    }
  }
  if (nextX === b.x && nextY === b.y && nextW === b.width && nextH === b.height) return false;
  adjustingMainForSidebar = true;
  try {
    w.setBounds({ x: Math.round(nextX), y: Math.round(nextY), width: Math.round(nextW), height: Math.round(nextH) }, false);
  } finally {
    setTimeout(() => { adjustingMainForSidebar = false; }, 160);
  }
  controllerBridge.pushMainBounds(true);
  return true;
}

// 录课窗口：按 16:9 设成正好的录制像素（Retina 屏 960×540 就是 1920×1080）
ipcMain.handle('win:size', (e, pw, ph) => {
  const w = BrowserWindow.fromWebContents(e.sender);
  if (!w) return null;
  if (w.isFullScreen()) w.setFullScreen(false);
  const { screen } = require('electron');
  const d = screen.getDisplayMatching(w.getBounds());
  const sf = d.scaleFactor || 1, wa = d.workArea;
  const minX = connectedSidebarWidth > 0 ? Math.min(wa.x + wa.width - 640, wa.x + SIDEBAR_EDGE + connectedSidebarWidth + SIDEBAR_GAP) : wa.x;
  const maxW = Math.max(640, wa.x + wa.width - SIDEBAR_EDGE - minX);
  const cw = Math.round(pw / sf), ch = Math.round(ph / sf);
  w.setContentSize(Math.min(cw, maxW), Math.min(ch, wa.height));
  const b = w.getBounds();
  w.setPosition(Math.max(minX, Math.min(b.x, wa.x + wa.width - b.width)), Math.max(wa.y, Math.min(b.y, wa.y + wa.height - b.height)));
  controllerBridge.pushMainBounds(true);
  return { sf, w: cw, h: ch, fit: cw <= maxW && ch <= wa.height };
});

// iPad 比例：窗口锁定成 iPad Pro 11 屏幕的长宽比（2388:1668），拉大缩小都保持这个比例，
// 放到 iPad 副屏上或共享给学生时能铺满，没有黑边
const IPAD_RATIO = 2388 / 1668;
function applyRatio(w, on, resize) {
  if (!w || w.isDestroyed()) return;
  w.setAspectRatio(on ? IPAD_RATIO : 0);
  if (!on || !resize || w.isFullScreen()) return;
  const { screen } = require('electron');
  const wa = screen.getDisplayMatching(w.getBounds()).workArea;
  const minX = connectedSidebarWidth > 0 ? Math.min(wa.x + wa.width - 640, wa.x + SIDEBAR_EDGE + connectedSidebarWidth + SIDEBAR_GAP) : wa.x;
  const maxW = Math.max(640, wa.x + wa.width - SIDEBAR_EDGE - minX);
  const [cw] = w.getContentSize();
  let nw = Math.min(cw, maxW), nh = Math.round(nw / IPAD_RATIO);
  if (nh > wa.height) { nh = wa.height; nw = Math.round(nh * IPAD_RATIO); }
  if (nw > maxW) { nw = maxW; nh = Math.round(nw / IPAD_RATIO); }
  w.setContentSize(nw, nh);
  const b = w.getBounds();
  w.setPosition(Math.max(minX, Math.min(b.x, wa.x + wa.width - b.width)), Math.max(wa.y, Math.min(b.y, wa.y + wa.height - b.height)));
  controllerBridge.pushMainBounds(true);
}
ipcMain.handle('win:ratio', (e, on) => {
  const c = readCfg();
  if (on === undefined || on === null) return !!c.winRatio;
  c.winRatio = !!on; writeCfg(c);
  applyRatio(BrowserWindow.fromWebContents(e.sender), !!on, true);
  return !!on;
});

function createWindow() {
  const sb = savedBounds();
  win = new BrowserWindow({
    width: 1360, height: 960, ...(sb || {}), minWidth: 640, minHeight: 400,
    title: 'NotePro-Next',
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 18, y: 20 },
    backgroundColor: '#F3F4EF',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, spellcheck: false },
  });
  win.loadFile(path.join(SRC, 'index.html'));
  win.on('closed', () => { win = null; });
  trafficLights(win);
  rememberBounds(win);
  win.on('move', () => controllerBridge.pushMainBounds(false));
  win.on('moved', () => {
    if (!adjustingMainForSidebar && connectedSidebarWidth > 0) reserveLeftSpaceForSidebar(connectedSidebarWidth);
    controllerBridge.pushMainBounds(true);
  });
  win.on('resize', () => controllerBridge.pushMainBounds(false));
  win.on('resized', () => {
    if (!adjustingMainForSidebar && connectedSidebarWidth > 0) reserveLeftSpaceForSidebar(connectedSidebarWidth);
    controllerBridge.pushMainBounds(true);
  });
  win.on('enter-full-screen', () => controllerBridge.pushMainBounds(true));
  win.on('leave-full-screen', () => {
    if (connectedSidebarWidth > 0) reserveLeftSpaceForSidebar(connectedSidebarWidth);
    controllerBridge.pushMainBounds(true);
  });
  win.on('focus', () => controllerBridge.notifyMainFocus());
  win.on('minimize', () => { controllerBridge.pushMainBounds(true); controllerBridge.notifyMainVisibility(false); });
  win.on('hide', () => controllerBridge.notifyMainVisibility(false));
  win.on('restore', () => { controllerBridge.pushMainBounds(true); controllerBridge.notifyMainVisibility(true); controllerBridge.notifyMainFocus(); });
  win.on('show', () => { controllerBridge.pushMainBounds(true); controllerBridge.notifyMainVisibility(true); controllerBridge.notifyMainFocus(); });
  if (readCfg().winRatio) applyRatio(win, true, false);
  // 页面代码更新了：切回软件窗口时自动刷新（刷新前会存盘），不用手动 ⌘R
  const srcStamp = () => { try { return ['index.html', 'css/app.css', 'css/tools.css', 'css/player.css', 'css/mindspace.css', 'css/browser.css', 'js/app.js', 'js/core.js', 'js/mindspace.js', 'js/browser.js', 'js/store.js', 'js/float.js', 'js/timer.js', 'js/questions.js', 'js/scenes.js', 'js/pdf.js', 'css/pdf.css', 'js/drawer.js', 'js/player.js'].map((f) => fs.statSync(path.join(SRC, f)).mtimeMs).join(','); } catch (e) { return ''; } };
  let loadedStamp = '';
  win.webContents.on('did-finish-load', () => { loadedStamp = srcStamp(); });
  win.on('focus', () => { const now = srcStamp(); if (loadedStamp && now && now !== loadedStamp) { loadedStamp = now; win.webContents.reload(); } });
}

// 红绿灯平时隐藏：鼠标移到窗口左上角才出现（全屏时交给系统，鼠标移到顶上自然出现）
function trafficLights(w) {
  if (process.platform !== 'darwin' || !w.setWindowButtonVisibility) return;
  const { screen } = require('electron');
  let shown = true;
  const set = (v) => { if (v !== shown && !w.isDestroyed()) { shown = v; w.setWindowButtonVisibility(v); } };
  set(false);
  const t = setInterval(() => {
    if (w.isDestroyed()) { clearInterval(t); return; }
    if (w.isFullScreen()) { set(true); return; }
    const p = screen.getCursorScreenPoint(), b = w.getContentBounds();
    const x = p.x - b.x, y = p.y - b.y;
    // 进入 96×40 的角落就显示，离开 130×60 才收起，避免边缘闪烁
    if (x >= 0 && y >= -30 && x <= 96 && y <= 40) set(true);
    else if (!(x >= 0 && y >= -30 && x <= 130 && y <= 60)) set(false);
  }, 120);
  w.on('leave-full-screen', () => { shown = true; set(false); });
}

function send(action, arg) {
  const w = BrowserWindow.getFocusedWindow() || win;
  if (w) w.webContents.send('menu', action, arg);
}

// 快捷键：以页面里“快捷键设置”为准，页面启动和改动时发过来，菜单跟着重建
let KEYMAP = null;
const DEF_KEYS = {
  pdfLibrary: 'CmdOrCtrl+O', lastTool: 'CmdOrCtrl+0', newNote: 'CmdOrCtrl+N', exportImages: 'CmdOrCtrl+P', exportPDF: 'Shift+CmdOrCtrl+P', lockBlock: 'CmdOrCtrl+L',
  undo: 'CmdOrCtrl+Z', redo: 'Shift+CmdOrCtrl+Z', zoomIn: 'CmdOrCtrl+=', zoomOut: 'CmdOrCtrl+-', zoomFit: 'Alt+CmdOrCtrl+0', toggleCount: 'Shift+CmdOrCtrl+C', toggleSidebar: 'Alt+CmdOrCtrl+S',
  returnHome: '', toggleExam: 'Shift+CmdOrCtrl+E', toggleMindSpace: '', toggleBrowser: 'Shift+CmdOrCtrl+B', toggleLaser: 'Alt+L', pasteMeetingLink: 'Control+V', exportMindPDF: '',
  toggleTimer: 'Alt+CmdOrCtrl+T', toggleQuestions: '', timerToggleStart: '', timerReset: '', timerToggleMode: '', timerLap: '', timerCopyLaps: '', timerEdit: '',
  insertPdfBoard: '', importFonts: '', sendWechat: '',
  relaunch: 'CmdOrCtrl+R', reload: 'Shift+CmdOrCtrl+R', switchXmind: '', toggleRecord: '', openPlayer: '',
};
const acc = (id) => { const v = KEYMAP && id in KEYMAP ? KEYMAP[id] : DEF_KEYS[id]; return v || undefined; };
function syncBrowserShortcuts() {
  if (!incognitoBrowser || typeof incognitoBrowser.setShortcuts !== 'function') return;
  const ids = ['returnHome', 'toggleExam', 'toggleMindSpace', 'toggleBrowser', 'openPlayer', 'pdfLibrary', 'toggleRecord', 'toggleSidebar'];
  const map = {};
  for (const id of ids) map[id] = acc(id) || '';
  incognitoBrowser.setShortcuts(map);
}
ipcMain.on('keys:set', (e, map) => { KEYMAP = map || null; try { buildMenu(); } catch (err) { /* 忽略 */ } registerGlobalKeys(); syncBrowserShortcuts(); });

// 全局快捷键：1) Control+V 随时粘贴/复制最新腾讯会议录制纯链接；2) 镭射全局开关；3) 可选外部 XMind 切换
let swKey = '';
let linkKey = '';
let laserKey = '';
function registerGlobalKeys() {
  const nextSw = acc('switchXmind') || '';
  if (nextSw !== swKey) {
    try { if (swKey) globalShortcut.unregister(swKey); } catch (e) { /* 忽略 */ }
    swKey = '';
    if (nextSw) {
      try { if (globalShortcut.register(nextSw, toggleXmind)) swKey = nextSw; } catch (e) { /* 组合不合法或被系统占用 */ }
    }
  }
  const nextLink = acc('pasteMeetingLink') || '';
  if (nextLink !== linkKey) {
    try { if (linkKey) globalShortcut.unregister(linkKey); } catch (e) { /* 忽略 */ }
    linkKey = '';
    if (nextLink) {
      try {
        if (globalShortcut.register(nextLink, () => { meetingLink.pasteOrCopyMeetingLink().catch(() => {}); })) {
          linkKey = nextLink;
        }
      } catch (e) { /* 组合不合法或被系统占用 */ }
    }
  }
  const nextLaser = acc('toggleLaser') || '';
  if (nextLaser !== laserKey) {
    try { if (laserKey) globalShortcut.unregister(laserKey); } catch (e) { /* 忽略 */ }
    laserKey = '';
    if (nextLaser) {
      try {
        if (globalShortcut.register(nextLaser, () => { send('toggleLaser'); })) {
          laserKey = nextLaser;
        }
      } catch (e) { /* 组合不合法或被系统占用 */ }
    }
  }
}
function openXmind() {
  if (process.platform !== 'darwin') return;
  const names = ['Xmind', 'XMind'];
  const next = (i) => { if (i < names.length) execFile('open', ['-a', names[i]], (err) => { if (err) next(i + 1); }); };
  next(0);
}
function showNotePro() {
  if (!win || win.isDestroyed()) { createWindow(); return; }
  if (win.isMinimized()) win.restore();
  win.show(); win.focus();
  if (process.platform === 'darwin') app.focus({ steal: true });
}
function toggleXmind() { if (BrowserWindow.getFocusedWindow()) openXmind(); else showNotePro(); }
ipcMain.on('xmind:open', () => openXmind());

function buildMenu() {
  const toolNames = ['钢笔', '考场场景', '批注', '混合标记', '混合标记副本', '镭射', '导航', '橡皮擦', '文本', '标注', '拉直笔'];
  const toolIds = ['pen1', 'exam', 'note', 'hl', 'hl2', 'laser', 'hand', 'eraser', 'text', 'anno', 'straight'];
  const template = [
    { label: 'NotePro-Next', submenu: [{ role: 'about', label: '关于 NotePro-Next' }, { type: 'separator' }, { role: 'hide', label: '隐藏' }, { role: 'hideOthers', label: '隐藏其他' }, { type: 'separator' }, { role: 'quit', label: '退出 NotePro-Next' }] },
    { label: '文件', submenu: [
      { label: '新建导图 (.xmind)', click: () => send('newMind') },
      { label: '导入导图 (.xmind / .md)…', click: () => send('importMind') },
      { label: '导出导图 Markdown (.md)…', click: () => send('exportMindMd') },
      { label: '另存为 XMind (.xmind)…', click: () => send('exportMindXmind') },
      { type: 'separator' },
      { label: '新建笔记', accelerator: acc('newNote'), click: () => send('newNote') },
      { label: '切换考场场景', accelerator: acc('toggleExam'), click: () => send('toggleExam') },
      { label: '返回思维导图', accelerator: acc('returnHome'), click: () => send('returnHome') },
      { label: '切换上课白板', accelerator: acc('toggleMindSpace'), click: () => send('toggleMindSpace') },
      { label: '浏览器', accelerator: acc('toggleBrowser'), click: () => send('toggleBrowser') },
      { label: '插入 PDF 到白板内页…', accelerator: acc('insertPdfBoard'), click: () => send('insertPdfBoard') },
      { label: 'PDF 资料库', accelerator: acc('pdfLibrary'), click: () => send('pdfLibrary') },
      { label: '导出图片文件夹', accelerator: acc('exportImages'), click: () => send('exportImages') },
      { label: '课后分享（PDF + Word + 导图 + 录音TXT + 视频）', accelerator: acc('sendWechat'), click: () => send('sendWechat') },
      { label: '导出导图竖版 PDF', accelerator: acc('exportMindPDF'), click: () => send('exportMindPDF') },
      { label: '导出（按上次的设置）…', accelerator: acc('exportPDF'), click: () => send('exportPDF') },
      { type: 'separator' },
      { label: '打开独立控制器', click: () => controllerBridge.launchController(true) },
      { label: '导入字体…', accelerator: acc('importFonts'), click: () => send('importFonts') },
      { label: '打开「上课留存」文件夹', click: () => shell.openPath(classArchiveDir()) },
      { label: '打开导图文件夹', click: () => shell.openPath(mindStore.getMindDir()) },
      { label: '打开笔记文件夹', click: () => shell.openPath(notesDir()) },
    ] },
    { label: '编辑', submenu: [
      { label: '撤销', accelerator: acc('undo'), click: () => send('undo') },
      { label: '重做', accelerator: acc('redo'), click: () => send('redo') },
      { label: '锁定文字块', accelerator: acc('lockBlock'), click: () => send('lockBlock') },
      { type: 'separator' },
      { role: 'cut', label: '剪切' }, { role: 'copy', label: '拷贝' }, { role: 'paste', label: '粘贴' }, { role: 'selectAll', label: '全选' },
    ] },
    { label: '工具', submenu: [
      ...toolIds.map((id, i) => ({ label: `${toolNames[i]}`, accelerator: acc('tool:' + id), click: () => send('tool', id) })),
      { type: 'separator' },
      { label: '镭射开关（全局）', accelerator: acc('toggleLaser'), click: () => send('toggleLaser') },
      { label: '选择最后一个工具', accelerator: acc('lastTool'), click: () => send('lastTool') },
    ] },
    { label: '显示', submenu: [
      { label: '放大', accelerator: acc('zoomIn'), click: () => send('zoomIn') },
      { label: '缩小', accelerator: acc('zoomOut'), click: () => send('zoomOut') },
      { label: '适合宽度', accelerator: acc('zoomFit'), click: () => send('zoomFit') },
      { type: 'separator' },
      { label: '字数统计', accelerator: acc('toggleCount'), click: () => send('toggleCount') },
      { label: '笔记列表', accelerator: acc('toggleSidebar'), click: () => send('toggleSidebar') },
      { type: 'separator' },
      { label: '快捷键设置…', click: () => send('keys') },
      { label: '重启软件', accelerator: acc('relaunch'), click: () => send('relaunch') },
      { label: '刷新页面', accelerator: acc('reload'), click: (item, win) => { const w = win || BrowserWindow.getFocusedWindow(); if (w) w.webContents.reload(); } },
      { role: 'toggleDevTools', label: '开发者工具' },
      { role: 'togglefullscreen', label: '全屏' },
    ] },
    { role: 'windowMenu', label: '窗口' },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

/* 笔记存取 */
// 笔记文件用标题命名（“笔记 2026年10月27日 18.57.json”），在访达里一眼能认出来；
// 改名后文件跟着改名，同名的加（2）（3）。文件里的 id 才是笔记的身份
const safeName = (t) => (String(t || '笔记').replace(/[\\/*?"<>|\r\n\t]/g, '_').replace(/^\.+/, '').trim().slice(0, 80)) || '笔记';
let fileOf = new Map(); // id → 文件名
function scanNotes() {
  const out = [];
  fileOf = new Map();
  for (const f of fs.readdirSync(notesDir())) {
    if (!f.endsWith('.json')) continue;
    try {
      const d = JSON.parse(fs.readFileSync(path.join(notesDir(), f), 'utf8'));
      if (!d || !d.id) continue;
      const prev = fileOf.get(d.id);
      // 同一个 id 有两个文件（改名中途断电之类）：留修改时间新的
      if (prev) { const p = out.find((x) => x.id === d.id); if (p && p.modified >= (d.modified || 0)) continue; if (p) out.splice(out.indexOf(p), 1); }
      fileOf.set(d.id, f);
      out.push({ id: d.id, title: normalizeNoteTitle(d.title), modified: d.modified, created: d.created });
    } catch (e) { /* 跳过损坏文件 */ }
  }
  return out;
}
function fileOfNote(id) {
  if (!fileOf.has(id)) scanNotes();
  const f = fileOf.get(id);
  if (f && fs.existsSync(path.join(notesDir(), f))) return path.join(notesDir(), f);
  scanNotes();
  return fileOf.has(id) ? path.join(notesDir(), fileOf.get(id)) : null;
}
ipcMain.handle('notes:list', () => scanNotes().sort((a, b) => b.modified - a.modified));
// 老笔记文件（按 id 命名的）启动时一次性改成按标题命名，内容和修改时间不变
function renameOldNoteFiles() {
  try {
    scanNotes();
    for (const [id, f] of [...fileOf.entries()]) {
      if (/^[\w-]+\.json$/.test(f) && f === String(id).replace(/[^\w-]/g, '') + '.json') {
        const d = JSON.parse(fs.readFileSync(path.join(notesDir(), f), 'utf8'));
        if (d && d.title) writeNote(d);
      }
    }
  } catch (e) { /* 忽略 */ }
}
ipcMain.handle('notes:load', (e, id) => {
  try {
    const f = fileOfNote(id);
    if (!f) return null;
    const doc = JSON.parse(fs.readFileSync(f, 'utf8'));
    doc.title = normalizeNoteTitle(doc.title);
    return doc;
  } catch (err) { return null; }
});
function writeNote(doc) {
  doc.title = normalizeNoteTitle(doc.title);
  const dir = notesDir();
  const cur = fileOfNote(doc.id);
  const base = safeName(doc.title);
  let name = base + '.json', i = 2;
  while (fs.existsSync(path.join(dir, name)) && (!cur || path.join(dir, name).toLowerCase() !== cur.toLowerCase())) name = `${base}（${i++}）.json`;
  const f = path.join(dir, name);
  const tmp = path.join(dir, '.' + String(doc.id).replace(/[^\w-]/g, '') + '.tmp');
  fs.writeFileSync(tmp, JSON.stringify(doc));
  if (cur && cur !== f && cur.toLowerCase() === f.toLowerCase()) fs.unlinkSync(cur); // 只改了大小写
  fs.renameSync(tmp, f);
  if (cur && cur !== f && fs.existsSync(cur)) fs.unlinkSync(cur);
  fileOf.set(doc.id, name);
  return true;
}
ipcMain.handle('notes:save', (e, doc) => writeNote(doc));
ipcMain.handle('notes:getDir', () => getNotesDirInfo());
ipcMain.handle('notes:chooseDir', async (e) => {
  const parent = BrowserWindow.fromWebContents(e.sender) || win;
  const r = await dialog.showOpenDialog(parent, {
    title: '选择笔记保存位置',
    defaultPath: notesDir(),
    buttonLabel: '保存到这里',
    properties: ['openDirectory', 'createDirectory'],
  });
  if (r.canceled || !r.filePaths.length) return { canceled: true, ...getNotesDirInfo() };
  const c = readCfg();
  c.notesDir = r.filePaths[0];
  writeCfg(c);
  fileOf = new Map();
  return { canceled: false, ...getNotesDirInfo() };
});
ipcMain.handle('notes:resetDir', () => {
  const c = readCfg();
  delete c.notesDir;
  writeCfg(c);
  fileOf = new Map();
  return getNotesDirInfo();
});
ipcMain.handle('notes:reveal', async (e, id) => {
  if (id) {
    const f = fileOfNote(id);
    if (f && fs.existsSync(f)) {
      shell.showItemInFolder(f);
      return { ok: true, path: f };
    }
  }
  const d = notesDir();
  const err = await shell.openPath(d);
  return { ok: !err, path: d, error: err || '' };
});
// 重启软件：先优雅关闭伴生控制器，再退出并自动重新打开（主进程和控制器代码改了都会生效）
ipcMain.on('app:relaunch', () => {
  try { controllerBridge.shutdown(); } catch (err) { /* 忽略 */ }
  app.relaunch();
  app.exit(0);
});
// 主进程代码是不是旧的：启动后 main.js／preload.js 被更新过，就该整个重启
const BOOT_MTIME = (() => { try { return ['main.js', 'preload.js', 'share-files.js', 'docx.js', 'src/mind/xmind-codec.js', 'src/mind/store.js', 'src/pdf/library.js', 'src/browser/incognito.js', 'src/lesson/manager.js', 'src/recorder/manager.js', 'src/recorder/doubao-asr.js', 'src/recorder/transcript.js', 'src/recorder/meeting-link.js', 'src/controller/bridge.js'].map((f) => fs.statSync(path.join(__dirname, f)).mtimeMs).join(','); } catch (e) { return ''; } })();
ipcMain.handle('app:stale', () => {
  try { return ['main.js', 'preload.js', 'share-files.js', 'docx.js', 'src/mind/xmind-codec.js', 'src/mind/store.js', 'src/pdf/library.js', 'src/browser/incognito.js', 'src/lesson/manager.js', 'src/recorder/manager.js', 'src/recorder/doubao-asr.js', 'src/recorder/transcript.js', 'src/recorder/meeting-link.js', 'src/controller/bridge.js'].map((f) => fs.statSync(path.join(__dirname, f)).mtimeMs).join(',') !== BOOT_MTIME; } catch (e) { return false; }
});
ipcMain.on('notes:saveSync', (e, doc) => { try { writeNote(doc); } catch (err) { /* 忽略 */ } e.returnValue = true; });
ipcMain.handle('notes:remove', async (e, id) => {
  const f = fileOfNote(id);
  if (f && fs.existsSync(f)) await shell.trashItem(f);
  fileOf.delete(id);
  return true;
});

/* 图片素材：存在 当前笔记目录/assets，读取时兼容兜底默认目录 */
const assetDir = () => { const d = path.join(notesDir(), 'assets'); fs.mkdirSync(d, { recursive: true }); return d; };
const defaultAssetDir = () => path.join(defaultNotesDir(), 'assets');
const assetFile = (ref) => path.join(assetDir(), String(ref).replace(/[^\w-]/g, ''));
const defaultAssetFile = (ref) => path.join(defaultAssetDir(), String(ref).replace(/[^\w-]/g, ''));
ipcMain.handle('asset:save', (e, ref, url) => {
  const m = /^data:([^;]+);base64,(.*)$/.exec(url || '');
  if (!m) return false;
  fs.writeFileSync(assetFile(ref) + '.' + (m[1].split('/')[1] || 'png').replace('jpeg', 'jpg'), Buffer.from(m[2], 'base64'));
  return true;
});
ipcMain.handle('asset:load', (e, ref) => {
  const bases = [assetFile(ref), defaultAssetFile(ref)];
  for (const base of bases) {
    for (const ext of ['png', 'jpg', 'gif', 'webp', 'bmp', 'tiff']) {
      const f = base + '.' + ext;
      if (fs.existsSync(f)) {
        const mime = ext === 'jpg' ? 'image/jpeg' : 'image/' + ext;
        return `data:${mime};base64,` + fs.readFileSync(f).toString('base64');
      }
    }
  }
  return null;
});
ipcMain.handle('clip:writeText', (e, text) => {
  try {
    clipboard.writeText(String(text || ''));
    return true;
  } catch {
    return false;
  }
});
// 剪贴板里没有纯文字、只有 RTF（WPS、Pages 等复制）时，转成纯文字
ipcMain.handle('clip:text', async () => {
  try {
    const t = clipboard.readText();
    if (t && t.trim()) return t;
    const rtf = clipboard.readRTF();
    if (!rtf) return '';
    if (process.platform !== 'darwin') return '';
    const { spawnSync } = require('child_process');
    const r = spawnSync('/usr/bin/textutil', ['-stdin', '-stdout', '-format', 'rtf', '-convert', 'txt'], { input: rtf, encoding: 'utf8', timeout: 5000 });
    return (r.stdout || '').replace(/\r\n?/g, '\n').replace(/\uFFFC/g, '');
  } catch (err) { return ''; }
});
// 从系统剪贴板读取复制的 PDF 文件路径（支持 Finder 单选/多选 ⌘C 复制 PDF 后在白板 ⌘V 直接插入内页）
ipcMain.handle('clip:pdfFiles', () => {
  const out = [];
  const pushIfPdf = (p) => {
    try {
      if (typeof p !== 'string' || !/\.pdf$/i.test(p)) return;
      if (!fs.existsSync(p) || !fs.statSync(p).isFile()) return;
      if (!out.includes(p)) out.push(p);
    } catch { /* 忽略 */ }
  };
  try {
    if (process.platform === 'darwin') {
      const raw = clipboard.readBuffer('NSFilenamesPboardType');
      if (raw && raw.length) {
        const xml = raw.toString('utf8');
        const re = /<string>([\s\S]*?)<\/string>/g;
        let m;
        while ((m = re.exec(xml))) {
          const decoded = m[1]
            .replace(/&amp;/g, '&')
            .replace(/&lt;/g, '<')
            .replace(/&gt;/g, '>')
            .replace(/&quot;/g, '"')
            .replace(/&apos;/g, "'");
          pushIfPdf(decoded);
        }
      }
      if (!out.length) {
        const urlBuf = clipboard.readBuffer('public.file-url');
        const urlStr = urlBuf ? urlBuf.toString('utf8').replace(/\0+$/, '').trim() : '';
        if (urlStr.startsWith('file://')) {
          try { pushIfPdf(fileURLToPath(urlStr)); } catch { /* 忽略 */ }
        }
      }
    }
  } catch { /* 忽略 */ }
  return out;
});
// 将外部 PDF 高清渲染并保存进当前白板资产库，供白板按页直接插入
ipcMain.handle('pdf:insertBoard', async (e, paths) => {
  const parent = BrowserWindow.fromWebContents(e.sender) || win;
  let files = Array.isArray(paths) ? paths.filter((p) => typeof p === 'string' && /\.pdf$/i.test(p)) : [];
  if (!files.length) {
    const r = await dialog.showOpenDialog(parent, {
      title: '插入 PDF 到白板内页',
      buttonLabel: '插入内页',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'PDF 文件', extensions: ['pdf'] }],
    });
    if (r.canceled || !r.filePaths.length) return { canceled: true, pages: [], errors: [], truncated: 0 };
    files = r.filePaths;
  }
  const readImageSize = (filePath) => {
    try {
      const sz = nativeImage.createFromPath(filePath).getSize();
      return sz && sz.width > 0 && sz.height > 0 ? sz : null;
    } catch { return null; }
  };
  return pdfLib.renderPdfPagesToAssets(files, assetDir(), { size: 1800, maxPages: 120, readImageSize });
});
ipcMain.on('clip:image', (e, url) => { try { clipboard.writeImage(nativeImage.createFromDataURL(url)); } catch (err) { /* 忽略 */ } });

/* 考场场景仓库：视频和图片复制到新版独立数据目录，不改原文件 */
const sceneDir = () => { const d = path.join(defaultNotesDir(), 'scenes'); fs.mkdirSync(d, { recursive: true }); return d; };
const SCENE_EXT = new Set(['.mp4', '.mov', '.m4v', '.webm', '.png', '.jpg', '.jpeg', '.webp']);
const sceneType = (f) => ['.png', '.jpg', '.jpeg', '.webp'].includes(path.extname(f).toLowerCase()) ? 'image' : 'video';
function sceneList() {
  return fs.readdirSync(sceneDir()).filter((f) => SCENE_EXT.has(path.extname(f).toLowerCase())).map((f) => {
    const full = path.join(sceneDir(), f), st = fs.statSync(full);
    return {
      id: f,
      name: path.basename(f, path.extname(f)),
      type: sceneType(f),
      url: pathToFileURL(full).href + '?v=' + Math.round(st.mtimeMs),
      modified: st.mtimeMs,
      created: st.birthtimeMs || st.mtimeMs,
    };
  }).sort((a, b) => {
    const ta = a.type === 'video' ? 0 : 1;
    const tb = b.type === 'video' ? 0 : 1;
    if (ta !== tb) return ta - tb;
    const da = Number(a.modified || a.created || 0);
    const db = Number(b.modified || b.created || 0);
    if (da !== db) return da - db;
    return a.name.localeCompare(b.name, 'zh-CN', { numeric: true });
  });
}
function importScenes(paths) {
  const added = [];
  const baseTs = Date.now();
  let seq = 0;
  for (const src of Array.isArray(paths) ? paths : []) {
    try {
      if (!src || !fs.statSync(src).isFile()) continue;
      const ext = path.extname(src).toLowerCase();
      if (!SCENE_EXT.has(ext)) continue;
      const base = safeName(path.basename(src, path.extname(src)).replace(/:/g, '：'));
      let name = base + ext, i = 2;
      while (fs.existsSync(path.join(sceneDir(), name))) name = `${base}（${i++}）${ext}`;
      const dst = path.join(sceneDir(), name);
      fs.copyFileSync(src, dst);
      try {
        const ts = new Date(baseTs + (seq++) * 5);
        fs.utimesSync(dst, ts, ts);
      } catch { /* 忽略时间戳微调失败 */ }
      added.push(name);
    } catch (err) { /* 跳过无法读取的文件 */ }
  }
  return { added, scenes: sceneList() };
}
ipcMain.handle('scenes:list', () => sceneList());
ipcMain.handle('scenes:import', (e, paths) => importScenes(paths));
ipcMain.handle('scenes:openDir', async () => {
  const err = await shell.openPath(sceneDir());
  return { ok: !err, error: err || '' };
});
ipcMain.handle('scenes:remove', async (e, id) => {
  // 只接受场景仓库中的文件名，绝不使用导入时的源路径。
  const item = sceneList().find(scene => scene.id === id);
  if (!item) return sceneList();
  const parent = BrowserWindow.fromWebContents(e.sender);
  const { response } = await dialog.showMessageBox(parent, {
    type: 'question', buttons: ['取消', '移除'], defaultId: 0, cancelId: 0,
    message: `移除场景“${item.name}”？`,
    detail: '只移除考场仓库中的副本，原始图片或视频会保留。',
  });
  if (response !== 1) return null;
  try {
    fs.unlinkSync(path.join(sceneDir(), item.id));
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  return sceneList();
});
ipcMain.handle('scenes:choose', async (e) => {
  const parent = BrowserWindow.fromWebContents(e.sender);
  const r = await dialog.showOpenDialog(parent, {
    title: '添加场景', properties: ['openFile', 'multiSelections'],
    filters: [{ name: '视频和图片', extensions: ['mp4', 'mov', 'm4v', 'webm', 'png', 'jpg', 'jpeg', 'webp'] }],
  });
  return r.canceled ? { added: [], scenes: sceneList() } : importScenes(r.filePaths);
});


/* ---------- 我的字体：导入后只在本软件里用，不装进系统 ----------
   存在 文稿/NotePro-Next/fonts，索引 fonts.json：[{id, name, file}] */
const fontDir = () => { const d = path.join(defaultNotesDir(), 'fonts'); fs.mkdirSync(d, { recursive: true }); return d; };
const fontIndexFile = () => path.join(fontDir(), 'fonts.json');
function readFontIndex() { try { return JSON.parse(fs.readFileSync(fontIndexFile(), 'utf8')); } catch (e) { return []; } }
function writeFontIndex(list) { fs.writeFileSync(fontIndexFile(), JSON.stringify(list, null, 1)); }

// 从字体文件的 name 表读出字体名（优先简体中文名）
function readFontName(buf) {
  try {
    let base = 0;
    if (buf.toString('latin1', 0, 4) === 'ttcf') base = buf.readUInt32BE(12);
    const tag0 = buf.toString('latin1', base, base + 4);
    if (tag0 === 'wOFF' || tag0 === 'wOF2') return null;
    const numTables = buf.readUInt16BE(base + 4);
    let nameOff = -1;
    for (let i = 0; i < numTables; i++) {
      const rec = base + 12 + i * 16;
      if (buf.toString('latin1', rec, rec + 4) === 'name') { nameOff = buf.readUInt32BE(rec + 8); break; }
    }
    if (nameOff < 0) return null;
    const count = buf.readUInt16BE(nameOff + 2), strOff = nameOff + buf.readUInt16BE(nameOff + 4);
    const names = [];
    for (let i = 0; i < count; i++) {
      const r = nameOff + 6 + i * 12;
      const pid = buf.readUInt16BE(r), lang = buf.readUInt16BE(r + 4), nid = buf.readUInt16BE(r + 6);
      const len = buf.readUInt16BE(r + 8), off = buf.readUInt16BE(r + 10);
      if (nid !== 1 && nid !== 2 && nid !== 4) continue;
      const raw = buf.slice(strOff + off, strOff + off + len);
      let str;
      if (pid === 3 || pid === 0) { const sw = Buffer.from(raw); sw.swap16(); str = sw.toString('utf16le'); }
      else str = raw.toString('latin1');
      names.push({ pid, lang, nid, str: str.replace(/\0/g, '').trim() });
    }
    const pick = (nid, langs) => {
      for (const l of langs) { const f = names.find((n) => n.nid === nid && n.pid === 3 && n.lang === l && n.str); if (f) return f.str; }
      return null;
    };
    const zh = [0x0804, 0x0404, 0x0c04, 0x1004, 0x1404];
    let fam = pick(1, zh) || pick(1, [0x0409]) || (names.find((n) => n.nid === 1 && n.str) || {}).str;
    const sub = pick(2, [0x0409]) || '';
    if (!fam) return null;
    if (sub && !/^(regular|normal|book|roman|常规)$/i.test(sub)) fam += ' ' + sub;
    return fam;
  } catch (e) { return null; }
}
function walkFonts(dir, out) {
  for (const f of fs.readdirSync(dir)) {
    if (f === '__MACOSX' || f.startsWith('._')) continue;
    const p = path.join(dir, f);
    const st = fs.statSync(p);
    if (st.isDirectory()) walkFonts(p, out);
    else if (/\.(ttf|otf|ttc|woff2?)$/i.test(f)) out.push(p);
  }
  return out;
}
async function importFontPaths(paths) {
  const list = readFontIndex();
  const added = [];
  const tmpRoot = fs.mkdtempSync(path.join(app.getPath('temp'), 'bjfont-'));
  let files = [];
  for (const p of paths) {
    if (/\.zip$/i.test(p)) {
      const out = path.join(tmpRoot, String(files.length) + '-' + Date.now());
      fs.mkdirSync(out, { recursive: true });
      const ok = await new Promise((resolve) => execFile(process.platform === 'darwin' ? 'ditto' : 'unzip', process.platform === 'darwin' ? ['-x', '-k', p, out] : ['-q', p, '-d', out], (err) => resolve(!err)));
      if (ok) files = files.concat(walkFonts(out, []));
    } else if (/\.(ttf|otf|ttc|woff2?)$/i.test(p)) files.push(p);
  }
  for (const f of files) {
    const buf = fs.readFileSync(f);
    const ext = path.extname(f).toLowerCase();
    const name = readFontName(buf) || path.basename(f, ext);
    if (list.find((x) => x.name === name && x.size === buf.length)) continue; // 已经导入过
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    fs.writeFileSync(path.join(fontDir(), id + ext), buf);
    const item = { id, name, file: id + ext, size: buf.length };
    list.push(item);
    added.push(item);
  }
  try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch (e) { /* 忽略 */ }
  writeFontIndex(list);
  return added;
}
ipcMain.handle('fonts:list', () => readFontIndex());
ipcMain.handle('fonts:data', (e, id) => {
  const f = readFontIndex().find((x) => x.id === id);
  if (!f) return null;
  try { return fs.readFileSync(path.join(fontDir(), f.file)); } catch (err) { return null; }
});
ipcMain.handle('fonts:import', async (e, paths) => {
  if (!paths || !paths.length) {
    const r = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender), {
      title: '导入字体（字体文件或压缩包）',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: '字体或压缩包', extensions: ['ttf', 'otf', 'ttc', 'woff', 'woff2', 'zip'] }],
    });
    if (r.canceled) return [];
    paths = r.filePaths;
  }
  return importFontPaths(paths);
});
ipcMain.handle('fonts:remove', (e, id) => {
  const list = readFontIndex();
  const f = list.find((x) => x.id === id);
  if (f) { try { fs.unlinkSync(path.join(fontDir(), f.file)); } catch (err) { /* 忽略 */ } }
  writeFontIndex(list.filter((x) => x.id !== id));
  return true;
});
// 在访达里对字体文件或压缩包选“打开方式 → 笔记软件”
const pendingOpen = [];
app.on('open-file', (e, p) => {
  e.preventDefault();
  if (!/\.(ttf|otf|ttc|woff2?|zip)$/i.test(p)) return;
  if (!app.isReady() || !win) { pendingOpen.push(p); return; }
  importFontPaths([p]).then((added) => { if (win) win.webContents.send('fonts:changed', added); });
});

/* 导出 PDF：隐藏窗口里按页排好，再用 Chromium 打印成矢量 PDF */
// 记住上次导出的文件夹（第一次默认“下载”）
const cfgFile = () => path.join(app.getPath('userData'), 'config.json');
function readCfg() { try { return JSON.parse(fs.readFileSync(cfgFile(), 'utf8')); } catch (e) { return {}; } }
function writeCfg(c) { try { fs.writeFileSync(cfgFile(), JSON.stringify(c)); } catch (e) { /* 忽略 */ } }
function exportDir() {
  const d = readCfg().exportDir;
  return d && fs.existsSync(d) ? d : classArchiveDir();
}
// 导出：PDF / 图片（每页一张 PNG）/ 可编辑 Word；分享时文件放进剪贴板并交给微信
const EXT = { pdf: 'pdf', png: 'png', docx: 'docx' };
const FMT_NAME = { pdf: 'PDF', png: '图片 PNG', docx: 'Word 文档' };
function filesToClipboard(files) {
  if (process.platform !== 'darwin') return;
  const items = files.map((f) => `<string>${f.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</string>`).join('');
  const plist = `<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd"><plist version="1.0"><array>${items}</array></plist>`;
  try { clipboard.writeBuffer('NSFilenamesPboardType', Buffer.from(plist)); } catch (err) { /* 忽略 */ }
}
async function renderInWindow(doc, assets, opts, offscreen) {
  const ew = new BrowserWindow({
    show: false, width: 900, height: 1200,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, offscreen: !!offscreen },
  });
  const ready = new Promise((resolve, reject) => {
    const t = setTimeout(() => { ipcMain.removeListener('export:ready', onReady); reject(new Error('排版超时')); }, 90000);
    const onReady = (ev, info) => {
      if (ev.sender !== ew.webContents) return;
      clearTimeout(t);
      ipcMain.removeListener('export:ready', onReady);
      resolve(info);
    };
    ipcMain.on('export:ready', onReady);
  });
  await ew.loadFile(path.join(SRC, 'export.html'));
  ew.webContents.send('export:doc', doc, assets || {}, opts || {});
  const info = await ready;
  return { ew, info };
}
async function renderMindPdfBuffer(doc, wm) {
  let mw = null;
  try {
    const r = await renderInWindow(doc, {}, { kind: 'mind-pdf', wm: wm || { on: false } }, false);
    mw = r.ew;
    return await mw.webContents.printToPDF({ printBackground: true, preferCSSPageSize: true, margins: { marginType: 'none' } });
  } finally {
    if (mw && (!mw.isDestroyed || !mw.isDestroyed())) mw.destroy();
  }
}
function noteExportStem(now = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `笔记 ${now.getFullYear()}年${now.getMonth() + 1}月${now.getDate()}日 ${pad(now.getHours())}_${pad(now.getMinutes())}_${pad(now.getSeconds())}`;
}
function xmindExportStem(now = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `XMind ${now.getFullYear()}年${now.getMonth() + 1}月${now.getDate()}日 ${pad(now.getHours())}_${pad(now.getMinutes())}_${pad(now.getSeconds())}`;
}
function loadDocAssetsForDocx(doc, passedAssets) {
  const out = {};
  const imgs = Array.isArray(doc && doc.images) ? doc.images : [];
  for (const im of imgs) {
    const ref = im && im.ref;
    if (!ref || out[ref]) continue;
    const raw = passedAssets && passedAssets[ref];
    if (typeof raw === 'string') {
      const m = /^data:image\/([a-z0-9+.-]+);base64,([\s\S]+)$/i.exec(raw);
      if (m) {
        const ext = m[1].toLowerCase().replace('jpeg', 'jpg');
        if (ext === 'jpg' || ext === 'png' || ext === 'gif') {
          out[ref] = { buffer: Buffer.from(m[2], 'base64'), ext };
          continue;
        }
        try {
          const ni = nativeImage.createFromDataURL(raw);
          if (!ni.isEmpty()) { out[ref] = { buffer: ni.toPNG(), ext: 'png' }; continue; }
        } catch { /* 忽略 */ }
      }
    }
    let foundAsset = false;
    for (const base of [assetFile(ref), defaultAssetFile(ref)]) {
      for (const ext of ['jpg', 'png', 'gif', 'webp', 'bmp', 'tiff']) {
        const f = base + '.' + ext;
        if (!fs.existsSync(f)) continue;
        if (ext === 'jpg' || ext === 'png' || ext === 'gif') {
          out[ref] = { buffer: fs.readFileSync(f), ext };
        } else {
          try {
            const ni = nativeImage.createFromPath(f);
            if (!ni.isEmpty()) out[ref] = { buffer: ni.toPNG(), ext: 'png' };
          } catch { /* 忽略 */ }
        }
        foundAsset = true;
        break;
      }
      if (foundAsset) break;
    }
  }
  return out;
}
ipcMain.handle('export:pdf', async (e, doc, assets, mode, opts) => {
  opts = Object.assign({ format: 'pdf', ratio: 'a4', wm: { on: false } }, opts || {});
  const sharing = mode === 'wechat';
  const mindOnly = mode === 'mind-pdf' || opts.kind === 'mind-pdf';
  const fmt = (sharing || mindOnly) ? 'pdf' : mode === 'images' ? 'png' : EXT[opts.format] ? opts.format : 'pdf';
  if (fmt === 'docx') opts.wm = { on: false };
  const parent = BrowserWindow.fromWebContents(e.sender);
  doc.title = normalizeNoteTitle(doc.title);
  const safe = safeName(doc.title);
  const now = new Date();
  const boardStem = noteExportStem(now);
  const mindStem = xmindExportStem(now);
  let target;
  let shareBundleDir = '';
  if (process.env.BJ_EXPORT_PATH) target = process.env.BJ_EXPORT_PATH.replace(/\.\w+$/, '.' + EXT[fmt]);
  else if (sharing) {
    shareBundleDir = require('./share-files.js').createShareBundleFolder(classShareRootDir(), now, doc.title);
    target = path.join(shareBundleDir, boardStem + '.pdf');
  }
  else if (mindOnly) {
    const r = await dialog.showSaveDialog(parent, {
      title: '导出思维导图 PDF',
      defaultPath: path.join(exportDir(), mindStem + '.pdf'),
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
    });
    if (r.canceled || !r.filePath) return { canceled: true };
    target = r.filePath;
    const c = readCfg(); c.exportDir = path.dirname(target); writeCfg(c);
  }
  else if (fmt === 'png') {
    let parentDir = exportDir();
    if (mode !== 'images') {
      const r = await dialog.showOpenDialog(parent, {
        title: '选择图片文件夹的保存位置', defaultPath: parentDir,
        buttonLabel: '导出到这里', properties: ['openDirectory', 'createDirectory'],
      });
      if (r.canceled || !r.filePaths.length) return { canceled: true };
      parentDir = r.filePaths[0];
      const c = readCfg(); c.exportDir = parentDir; writeCfg(c);
    }
    target = path.join(parentDir, safe + '.png');
  }
  else {
    const r = await dialog.showSaveDialog(parent, {
      title: '导出' + FMT_NAME[fmt],
      defaultPath: path.join(exportDir(), boardStem + '.' + EXT[fmt]),
      filters: [{ name: FMT_NAME[fmt], extensions: [EXT[fmt]] }],
    });
    if (r.canceled || !r.filePath) return { canceled: true };
    target = r.filePath;
    const c = readCfg(); c.exportDir = path.dirname(target); writeCfg(c);
  }
  let files = [];
  let ew = null;
  try {
    if (mindOnly) {
      const mindPdf = await renderMindPdfBuffer(doc, opts.wm);
      fs.writeFileSync(target, mindPdf);
      files = [target];
    } else if (fmt === 'docx') {
      const { buildDocx } = require('./docx.js');
      const docxAssets = loadDocAssetsForDocx(doc, assets);
      fs.writeFileSync(target, buildDocx(doc, opts.transcript ? [] : readFontIndex(), { transcript: !!opts.transcript, assets: docxAssets }));
      files = [target];
    } else if (fmt === 'pdf') {
      if (sharing) {
        // 后台并行静默预抓最新腾讯会议录制纯链接（只存内存缓存，绝不提前覆盖剪贴板）
        meetingLink.prefetchLatestLink();
      }
      const noteTask = (async () => {
        const r = await renderInWindow(doc, assets, opts, false);
        ew = r.ew;
        return await ew.webContents.printToPDF({ printBackground: true, preferCSSPageSize: true, margins: { marginType: 'none' } });
      })();
      const mindTask = (sharing && opts.includeMind && doc.mindMap && doc.mindMap.root)
        ? renderMindPdfBuffer(doc, opts.mindWm).catch(() => null)
        : Promise.resolve(null);
      const [pdf, mindPdf, audioEntries, videoEntries] = await Promise.all([
        noteTask,
        mindTask,
        sharing && doc && doc.id ? recorder.getNoteShareRecordings(doc.id).catch(() => []) : Promise.resolve([]),
        sharing && doc && doc.id ? recorder.getNoteShareVideos(doc.id).catch(() => []) : Promise.resolve([]),
      ]);
      if (sharing) {
        const mindTarget = path.join(path.dirname(target), mindStem + '.pdf');
        const docxAssets = loadDocAssetsForDocx(doc, assets);
        files = require('./share-files.js').saveShareFiles(target, pdf, doc, mindPdf, mindTarget, audioEntries, docxAssets, videoEntries);
      } else {
        fs.writeFileSync(target, pdf);
        files = [target];
      }
    } else {
      // 图片：2 倍清晰度，逐页截图
      const ZOOM = 2;
      const r = await renderInWindow(doc, assets, opts, true);
      ew = r.ew;
      const pw = Math.round(210 * 96 / 25.4 * ZOOM), ph = Math.round((opts.ratio === '34' ? 280 : 297) * 96 / 25.4 * ZOOM);
      ew.setContentSize(pw, ph);
      const { createImageFolder } = require('./share-files.js');
      const { folder, pagePath } = createImageFolder(path.dirname(target), path.basename(target, '.png'), r.info.pages);
      target = folder;
      for (let i = 0; i < r.info.pages; i++) {
        await ew.webContents.executeJavaScript(`window.showPage(${i}, ${ZOOM})`);
        await new Promise((res) => setTimeout(res, 120));
        const img = await ew.webContents.capturePage({ x: 0, y: 0, width: pw, height: ph });
        if (img.isEmpty()) throw new Error('第 ' + (i+1) + ' 页图片为空');
        const f = pagePath(i);
        fs.writeFileSync(f, img.toPNG(), { flag: 'wx' });
        files.push(f);
      }
    }
    if (sharing) {
      filesToClipboard(files);
      const ok = await new Promise((resolve) => execFile('open', ['-a', 'WeChat'], (err) => resolve(!err)));
      if (!ok) return { ok: false, msg: '无法打开分享应用，文件已保存在：' + path.dirname(files[0]) };
    } else if (!process.env.BJ_EXPORT_PATH) shell.showItemInFolder(fmt === 'png' ? target : files[0]);
    return { ok: true, path: fmt === 'png' ? target : files[0], files };
  } catch (err) {
    if (shareBundleDir) {
      try { if (fs.readdirSync(shareBundleDir).length === 0) fs.rmdirSync(shareBundleDir); } catch { /* 忽略 */ }
    }
    return { ok: false, msg: '导出失败：' + err.message };
  } finally {
    if (ew && (!ew.isDestroyed || !ew.isDestroyed())) ew.destroy();
  }
});

app.whenReady().then(async () => {
  renameOldNoteFiles();
  try { classShareRootDir(); classCacheRootDir(); } catch { /* 忽略 */ }
  buildMenu();
  await controllerBridge.start().catch(() => {});
  createWindow();
  registerGlobalKeys();
  syncBrowserShortcuts();
  // 打开 NotePro-Next 时自动一起启动伴生独立「NotePro-Next 控制器」
  setTimeout(() => controllerBridge.launchController(false), 350);
  if (pendingOpen.length) {
    win.webContents.once('did-finish-load', () => {
      importFontPaths(pendingOpen.splice(0)).then((added) => { if (win) win.webContents.send('fonts:changed', added); });
    });
  }
  app.on('activate', async () => {
    await controllerBridge.ensureRunning().catch(() => {});
    if (!BrowserWindow.getAllWindows().length) createWindow();
    controllerBridge.launchController(false);
    controllerBridge.pushMainBounds(true);
  });
});
let quittingAfterRecorder = false;
app.on('before-quit', (e) => {
  if (quittingAfterRecorder) return;
  quittingAfterRecorder = true;
  e.preventDefault();
  controllerBridge.shutdown();
  meetingLink.shutdown();
  Promise.race([
    recorder.shutdown().catch(() => {}),
    new Promise((resolve) => setTimeout(resolve, 6000)),
  ]).finally(() => app.quit());
});
app.on('will-quit', () => { try { globalShortcut.unregisterAll(); } catch (e) { /* 忽略 */ } });
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
