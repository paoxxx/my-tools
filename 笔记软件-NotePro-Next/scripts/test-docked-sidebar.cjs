// 一体化固定外置侧边栏 + 底部可拉伸控制器 + 白板末层 ESC 不关闭侧边栏端到端测试
const { app, BrowserWindow, ipcMain } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const outDir = path.join(root, 'work', 'docked-sidebar-test');
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });
app.setPath('userData', outDir);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const MOCK_STATE = {
  docTitle: '测试笔记',
  docMargin: 'narrow',
  tool: 'pen1',
  recState: 'idle',
  tools: [
    { id: 'pen1', name: '钢笔', icon: 'ti-ballpen', kbd: '1', color: '#000000' },
    { id: 'exam', name: '考场场景', icon: 'ti-video', kbd: '2', color: '' },
    { id: 'note', name: '批注', icon: 'ti-text-plus', kbd: '3', color: '#FF0000' },
    { id: 'hl', name: '混合标记', icon: 'ti-highlight', kbd: '4', color: '#FFFF00' },
    { id: 'laser', name: '镭射', icon: 'ti-point', kbd: '5', color: '#FF0000' },
    { id: 'hand', name: '导航', icon: 'ti-hand-finger', kbd: 'Q', color: '' },
    { id: 'eraser', name: '橡皮擦', icon: 'ti-eraser', kbd: 'W', color: '' },
    { id: 'anno', name: '标注', icon: 'ti-scribble', kbd: 'E', color: '#FF0000' },
    { id: 'straight', name: '拉直笔', icon: 'ti-line', kbd: 'R', color: '#0066FF' },
    { id: 'action-mind-space', name: '思维导图', icon: 'ti-hierarchy-2', action: 'toggleMindSpace', kbd: 'T', color: '' },
    { id: 'action-browser', name: '浏览器', icon: 'ti-world', action: 'toggleBrowser', kbd: 'A', color: '' },
    { id: 'action-pdf', name: 'PDF 资料库', icon: 'ti-file-type-pdf', action: 'pdfLibrary', kbd: 'S', color: '' },
    { id: 'action-wechat', name: '课后分享', icon: 'ti-upload', action: 'sendWechat', kbd: 'D', color: '' },
    { id: 'action-record', name: '视频采集', icon: 'ti-circle-dot', action: 'toggleRecord', kbd: 'F', color: '' },
    { id: 'action-player', name: '视频播放器', icon: 'ti-player-play', action: 'openPlayer', kbd: 'G', color: '' },
  ],
  keySlots: ['1', '2', '3', '4', '5', 'Q', 'W', 'E', 'R', 'T', 'A', 'S', 'D', 'F', 'G', 'Z', 'X', 'C', 'V', 'B'],
  fixedTools: [
    { id: 'action-new-note', name: '新建笔记', icon: 'ti-file-plus', action: 'newNote', kbd: '' },
  ],
  fixedSlots: 3,
  hiddenTools: [],
  canCopyHl: true,
  cfg: {
    pen1: { c: '#000000', si: 6, w: 0 },
    note: { c: '#FF0000', si: 0, s: 1, f: 'qingsong' },
    hl: { a: 0, w: 1 },
    anno: { c: '#FF0000', si: 0, w: 1, m: 'line' },
  },
  slots: {
    pen1: ['#FF0000', '#0066FF', '#00A651', '#FF9900', '#9933FF', '#FF00FF', '#000000', '#808080'],
  },
  hlPresets: [],
  hlPresets2: [],
  hlLevels: [1, 0.6, 0.35],
  standardColors: { hl: ['#FFFF00'], tool: ['#FF0000', '#000000'] },
  settings: { autoEraser: true, showCount: true, winRatio: false, mindWm: false, snapImages: true, imageGap: 16, stepX: 0, stepY: 0 },
  exportOpts: { format: 'pdf', ratio: 'a4', wm: { on: false, text: '', style: 'corner' } },
  margins: [{ id: 'narrow', name: '窄' }, { id: 'normal', name: '普通' }],
  fonts: [{ id: 'sans', name: '思源黑体' }],
  mindSkins: [],
  mindSpace: { active: false },
  browserOpen: false,
  videoPlayer: { active: false },
  examMode: false,
  sidebar: {
    tab: 'transcripts',
    curNoteId: 'n1',
    notes: [
      { id: 'n1', title: '笔记 2026年12月27日 00.40', dateText: '12-27 00:40' },
      { id: 'n2', title: '综合分析专题示范', dateText: '12-26 21:10' },
    ],
    videos: [],
    audios: [
      { id: 'a1', name: 'audio 2026-12-26 14_56_41', duration: 30, sizeBytes: 361000, hasTranscript: true, transcriptSnippet: '你准备好，咱们点一个幸运歌迷。哈哈，小美女是从哪里来到现场的人呢？', isCurrentNote: true },
      { id: 'a2', name: 'audio 2026-12-26 13_27_32', duration: 25, sizeBytes: 299000, hasTranscript: true, transcriptSnippet: '学习你就记得更清楚，1. 点。那么。在。讲。毛泽东。思想。', isCurrentNote: false },
    ],
    recDir: { dir: '/tmp/recordings', isCustomDir: false },
    audioDir: { dir: '/tmp/audios', isCustomDir: false },
    recState: 'idle',
    recMode: '',
    activeAudioId: '',
  },
  shortcuts: [{ g: '显示', id: 'toggleSidebar', label: '笔记列表', combo: 'Alt+Mod+S', def: 'Alt+Mod+S', defLabel: '⌥⌘S', labelText: '⌥⌘S' }],
};

app.whenReady().then(async () => {
  let savedDockHeight = 380;
  let upperOpen = true;
  let win = null;

  ipcMain.handle('ctrl:status', () => ({
    connected: true,
    state: MOCK_STATE,
    pinned: false,
    upperOpen,
    dockHeight: savedDockHeight,
  }));
  ipcMain.handle('ctrl:cmd', () => ({ ok: true }));
  ipcMain.handle('ctrl:rpc', () => ({ ok: true, config: { configured: true, fontSize: 15 } }));
  ipcMain.handle('ctrl:setDockHeight', (_e, h) => { savedDockHeight = h; return h; });
  ipcMain.handle('ctrl:setHeight', () => {});
  ipcMain.handle('ctrl:setPinned', (_e, on) => !!on);
  let escapeForwardedCount = 0;
  let sidebarToggleCalls = [];
  let winCloseCalls = 0;
  let winMinCalls = 0;
  ipcMain.handle('ctrl:sidebarToggle', (_e, force) => {
    sidebarToggleCalls.push(force);
    upperOpen = typeof force === 'boolean' ? force : !upperOpen;
    if (win && !win.isDestroyed()) {
      win.webContents.send('ctrl:dockState', { upperOpen, dockHeight: savedDockHeight });
      if (upperOpen) win.show();
      else win.hide();
    }
    return upperOpen;
  });
  ipcMain.handle('ctrl:sidebarClose', () => {
    upperOpen = false;
    if (win && !win.isDestroyed()) win.hide();
    return false;
  });
  ipcMain.handle('ctrl:winClose', () => {
    winCloseCalls += 1;
    upperOpen = false;
    if (win && !win.isDestroyed()) win.hide();
    return false;
  });
  ipcMain.handle('ctrl:winMinimize', () => {
    winMinCalls += 1;
    upperOpen = false;
    if (win && !win.isDestroyed()) win.hide();
    return false;
  });
  ipcMain.handle('ctrl:escape', () => {
    escapeForwardedCount += 1;
    return { ok: true };
  });

  win = new BrowserWindow({
    width: 360,
    height: 820,
    show: true,
    frame: false,
    transparent: true,
    webPreferences: {
      preload: path.join(root, 'controller/preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });

  const errors = [];
  win.webContents.on('console-message', (_e, level, msg, line, src) => {
    if (level >= 3) { errors.push(msg); console.error('CONSOLE ERR:', msg, line, src); }
  });
  await win.loadFile(path.join(root, 'controller/sidebar.html'));
  await sleep(300);

  const run = (code) => win.webContents.executeJavaScript(code);
  const init = await run(`({
    docked: document.body.classList.contains('docked-controller'),
    upperH: Math.round(document.getElementById('sb-upper').getBoundingClientRect().height),
    splitRect: document.getElementById('sb-ctrl-splitter').getBoundingClientRect().toJSON(),
    dockH: Math.round(document.getElementById('sb-ctrl-dock').getBoundingClientRect().height),
    toolsCount: document.querySelectorAll('#tools .tool').length,
    clockText: document.getElementById('clock-now').textContent,
  })`);

  assert.equal(init.docked, true);
  assert.ok(init.upperH >= 200, 'Upper sidebar area should be visible and unblocked, got ' + init.upperH);
  assert.ok(init.dockH >= 350 && init.dockH <= 410, 'Initial dock height should be around 380px, got ' + init.dockH);
  assert.ok(init.toolsCount >= 20, 'All toolbar slots must render inside docked controller');
  assert.match(init.clockText, /^\d{2}:\d{2}:\d{2}$/, 'Clock must run inside docked controller');

  fs.writeFileSync(path.join(outDir, 'docked-default.png'), (await win.webContents.capturePage()).toPNG());

  // 真实拖动中间分隔条向上 110px -> 底部控制器增高 ~110px，上方列表自动收缩
  const sx = Math.round(init.splitRect.left + init.splitRect.width / 2);
  const sy = Math.round(init.splitRect.top + init.splitRect.height / 2);
  win.webContents.sendInputEvent({ type: 'mouseMove', x: sx, y: sy });
  await sleep(20);
  win.webContents.sendInputEvent({ type: 'mouseDown', x: sx, y: sy, button: 'left', clickCount: 1 });
  await sleep(20);
  win.webContents.sendInputEvent({ type: 'mouseMove', x: sx, y: sy - 110, button: 'left' });
  await sleep(40);
  win.webContents.sendInputEvent({ type: 'mouseUp', x: sx, y: sy - 110, button: 'left', clickCount: 1 });
  await sleep(120);

  const afterDragUp = await run(`Math.round(document.getElementById('sb-ctrl-dock').getBoundingClientRect().height)`);
  assert.ok(afterDragUp >= init.dockH + 85, `Dragging splitter up should grow dock height: ${init.dockH} -> ${afterDragUp}`);
  assert.ok(savedDockHeight >= init.dockH + 85, 'Persisted dockHeight must update on pointerup');

  // 拖动向下 180px -> 底部控制器变矮
  const split2 = await run(`document.getElementById('sb-ctrl-splitter').getBoundingClientRect().toJSON()`);
  const sy2 = Math.round(split2.top + split2.height / 2);
  win.webContents.sendInputEvent({ type: 'mouseMove', x: sx, y: sy2 });
  await sleep(20);
  win.webContents.sendInputEvent({ type: 'mouseDown', x: sx, y: sy2, button: 'left', clickCount: 1 });
  await sleep(20);
  win.webContents.sendInputEvent({ type: 'mouseMove', x: sx, y: sy2 + 180, button: 'left' });
  await sleep(40);
  win.webContents.sendInputEvent({ type: 'mouseUp', x: sx, y: sy2 + 180, button: 'left', clickCount: 1 });
  await sleep(120);

  const afterDragDown = await run(`Math.round(document.getElementById('sb-ctrl-dock').getBoundingClientRect().height)`);
  assert.ok(afterDragDown <= afterDragUp - 140, `Dragging splitter down should shrink dock height: ${afterDragUp} -> ${afterDragDown}`);

  // 验证左上角 macOS 窗口按钮（红叉、黄色收起有效；第三位为空灰禁用圆点且位于标签栏左侧）
  const winBtnUi = await run(`(() => {
    const closeBtn = document.getElementById('btn-win-close');
    const minBtn = document.getElementById('btn-win-min');
    const zoomBtn = document.getElementById('btn-win-zoom');
    const winBtnsRect = document.querySelector('.sb-win-btns').getBoundingClientRect();
    const tabsRect = document.querySelector('.sb-tabs').getBoundingClientRect();
    return {
      hasClose: !!closeBtn && !closeBtn.disabled,
      hasMin: !!minBtn && !minBtn.disabled,
      hasZoomDisabled: !!zoomBtn && !!zoomBtn.disabled && zoomBtn.getAttribute('aria-disabled') === 'true',
      isTopLeft: winBtnsRect.right <= tabsRect.left + 2,
      topAppRegion: getComputedStyle(document.querySelector('.sb-top')).webkitAppRegion || getComputedStyle(document.querySelector('.sb-top')).appRegion || '',
      upperCollapsed: document.body.classList.contains('upper-collapsed'),
    };
  })()`);
  assert.equal(winBtnUi.hasClose, true, 'Red close button must be present and enabled');
  assert.equal(winBtnUi.hasMin, true, 'Yellow minimize button must be present and enabled');
  assert.equal(winBtnUi.hasZoomDisabled, true, 'Third zoom button must be present and disabled');
  assert.equal(winBtnUi.isTopLeft, true, 'Traffic lights must be placed at top-left before tabs');
  assert.notEqual(winBtnUi.topAppRegion, 'drag', 'Sidebar top bar must not detach by drag');
  assert.equal(winBtnUi.upperCollapsed, false, 'Sidebar upper list must start expanded');

  // 1) 按 ESC 不应误收起侧边栏，而是透传 ui:escape 给主窗口
  await run(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }))`);
  await sleep(60);
  assert.equal(win.isVisible(), true, 'Escape in sidebar must never hide sidebar');
  assert.equal(escapeForwardedCount, 1, 'Escape in sidebar should forward ui:escape to main whiteboard');

  // 2) 恢复快捷键 ⌥⌘S 收起与再按展开切换
  await run(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 's', code: 'KeyS', altKey: true, metaKey: true, bubbles: true, cancelable: true }))`);
  await sleep(80);
  assert.equal(sidebarToggleCalls.length, 1, 'Alt+Cmd+S should invoke toggleSidebar');
  assert.equal(sidebarToggleCalls[0], undefined, 'Alt+Cmd+S should toggle rather than force true');
  assert.equal(win.isVisible(), false, 'First Alt+Cmd+S should hide sidebar to Dock');
  await run(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 's', code: 'KeyS', altKey: true, metaKey: true, bubbles: true, cancelable: true }))`);
  await sleep(80);
  assert.equal(win.isVisible(), true, 'Second Alt+Cmd+S should restore sidebar from Dock');

  // 3) 点击右上角红叉、黄色收起有效；点击绿色放大无任何反应
  await run(`document.getElementById('btn-win-zoom').click(); true`);
  await sleep(40);
  assert.equal(win.isVisible(), true, 'Green zoom button click must have no effect');
  await run(`document.getElementById('btn-win-min').click(); true`);
  await sleep(60);
  assert.equal(winMinCalls, 1, 'Yellow button must invoke winMinimize');
  assert.equal(win.isVisible(), false, 'Yellow button must hide controller to Dock');
  win.show();
  upperOpen = true;
  await sleep(40);
  await run(`document.getElementById('btn-win-close').click(); true`);
  await sleep(60);
  assert.equal(winCloseCalls, 1, 'Red close button must invoke winClose');
  assert.equal(win.isVisible(), false, 'Red close button must hide controller to Dock');

  // 主白板真实端到端验证：逐层 ESC 正常回退（如镭射/导图），到达白板最后一层级再按 ESC 绝不关闭侧边栏
  const mainToggleCalls = [];
  ipcMain.handle('notes:list', () => []);
  ipcMain.handle('notes:load', () => null);
  ipcMain.handle('notes:save', () => true);
  ipcMain.on('notes:saveSync', (e) => { e.returnValue = true; });
  ipcMain.handle('notes:remove', () => true);
  ipcMain.handle('notes:getDir', () => ({ dir: outDir, shortName: 'NotePro-Next', isCustomDir: false }));
  ipcMain.handle('minds:list', () => []);
  ipcMain.handle('minds:load', () => null);
  ipcMain.handle('minds:save', (_e, d) => d);
  ipcMain.on('minds:saveSync', (e) => { e.returnValue = true; });
  ipcMain.handle('minds:remove', () => true);
  ipcMain.handle('minds:getDir', () => ({ dir: outDir, shortName: 'minds', isCustomDir: false }));
  ipcMain.handle('fonts:list', () => []);
  ipcMain.handle('scenes:list', () => []);
  ipcMain.handle('pdf:list', () => []);
  ipcMain.handle('app:stale', () => false);
  ipcMain.handle('win:ratio', () => false);
  ipcMain.handle('rec:status', () => ({ state: 'idle', mode: '', dir: outDir, isCustomDir: false, audioDir: outDir, isCustomAudioDir: false }));
  ipcMain.handle('rec:list', () => []);
  ipcMain.handle('rec:getDir', () => ({ dir: outDir, isCustomDir: false }));
  ipcMain.handle('audio:list', () => []);
  ipcMain.handle('audio:getDir', () => ({ dir: outDir, isCustomDir: false }));
  ipcMain.handle('clip:text', () => '');
  ipcMain.handle('clip:pdfFiles', () => []);
  ipcMain.on('keys:set', () => {});
  ipcMain.on('ctrl:state', () => {});
  ipcMain.on('vp:time', () => {});
  ipcMain.handle('ctrl:toggleSidebar', (_e, force) => {
    mainToggleCalls.push(force);
    return { ok: true, external: true };
  });

  const mainWin = new BrowserWindow({
    width: 1000,
    height: 700,
    show: false,
    webPreferences: {
      preload: path.join(root, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });
  mainWin.webContents.on('console-message', (_e, level, msg, line, src) => {
    if (level >= 3) { errors.push(msg); console.error('MAIN CONSOLE ERR:', msg, line, src); }
  });
  await mainWin.loadFile(path.join(root, 'src/index.html'));
  await sleep(500);
  const runMain = (code) => mainWin.webContents.executeJavaScript(code);

  // 告知白板外置固定侧边栏已连接开启
  await runMain(`window.App.handleControllerCommand({ type: 'sidebar:externalState', open: true })`);
  // 1) 白板开镭射后按 ESC：应关闭镭射（返回 true），但不关闭侧边栏
  await runMain(`window.App.setTool('laser')`);
  const escLaser = await runMain(`window.App.handleEscape()`);
  assert.equal(escLaser, true, 'ESC should still exit laser tool on whiteboard');
  assert.equal(await runMain(`window.App.S.tool !== 'laser'`), true, 'Laser tool should exit on ESC');
  // 2) 已在白板最后一层级，再连按两次 ESC：返回 false，绝不调用 toggleExternalSidebar(false)
  const escBottom1 = await runMain(`window.App.handleEscape()`);
  const escBottom2 = await runMain(`window.App.handleEscape()`);
  assert.equal(escBottom1, false, 'ESC at bottom whiteboard layer must return false and not close sidebar');
  assert.equal(escBottom2, false, 'Repeated ESC at bottom whiteboard layer must keep sidebar intact');
  assert.deepEqual(mainToggleCalls, [], 'ESC at bottom whiteboard layer must never call toggleExternalSidebar(false)');

  // 3) 即使处于内置兜底侧边栏打开态，白板末层 ESC 也不应关闭内置侧边栏
  await runMain(`document.getElementById('sidebar').classList.add('open')`);
  const escFallback = await runMain(`window.App.handleEscape()`);
  assert.equal(escFallback, false, 'ESC at bottom whiteboard layer must not close fallback sidebar either');
  assert.equal(await runMain(`document.getElementById('sidebar').classList.contains('open')`), true, 'Fallback sidebar must remain open on bottom-layer ESC');
  // 4) 主窗口工具栏/快捷键 toggleSidebar 调用透传切换（不强制写死 true）
  await runMain(`window.App.doAction('toggleSidebar')`);
  await sleep(60);
  assert.deepEqual(mainToggleCalls, [undefined], 'Main toolbar/shortcut toggleSidebar must toggle visibility');
  mainWin.destroy();

  // 静态核验 controller/main.js 与 main.js：平时与主界面共生、收起回 Dock 释放左侧预留空间、Dock 单击显隐切换、红黄按钮收起
  const ctrlMainSrc = fs.readFileSync(path.join(root, 'controller/main.js'), 'utf8');
  const appMainSrc = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
  assert.ok(/let userHidden = false;/.test(ctrlMainSrc), 'controller/main.js must track userHidden for Dock hide/show');
  assert.ok(/function syncRaiseCompanionsForMain\(\)\s*\{\s*if \(userHidden\) return;/.test(ctrlMainSrc), 'mainFocus must respect userHidden while raising normally when coexisting');
  assert.ok(/function hideToDock/.test(ctrlMainSrc), 'controller/main.js must implement hideToDock');
  assert.ok(/ipcMain\.handle\('ctrl:winClose',\s*\(\)\s*=>\s*hideToDock/.test(ctrlMainSrc), 'ctrl:winClose must hide to Dock');
  assert.ok(/ipcMain\.handle\('ctrl:winMinimize',\s*\(\)\s*=>\s*hideToDock/.test(ctrlMainSrc), 'ctrl:winMinimize must hide to Dock');
  assert.ok(/app\.on\('activate',[\s\S]{0,220}toggleSidebarVisibility\(null\)/.test(ctrlMainSrc), 'Dock icon click (activate) must toggle controller hide/show');
  assert.ok(/type:\s*'sidebar:dockSync'/.test(ctrlMainSrc), 'Sidebar must sync its width (and 0 when hidden) with main window');
  assert.ok(/if \(Number\.isFinite\(num\) && num <= 0\)/.test(appMainSrc), 'Main process must release left reservation when controller hides to Dock');

  assert.deepEqual(errors, [], 'Zero console errors expected');
  console.log('PASS docked sidebar toggle + Dock click hide/show + traffic lights + ESC bottom-layer protection');
  app.quit();
}).catch((err) => {
  console.error('TEST FAILED:', err);
  app.exit(1);
});
