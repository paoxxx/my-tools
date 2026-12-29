/* NotePro-Next 控制器 —— 独立伴生应用主进程（一体化左侧边栏 + 底部可拉伸控制器，独立进程防腾讯会议采屏） */
const { app, BrowserWindow, ipcMain, screen, clipboard } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const http = require('node:http');
const { execFile } = require('node:child_process');

app.setName('NotePro-Next 控制器');
app.setPath('userData', path.join(app.getPath('appData'), 'NotePro-Next-Controller'));

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
  process.exit(0);
}

const MAIN_APP_PATH = '/Applications/NotePro-Next.app';
const BRIDGE_FILE = process.env.NP_CONTROLLER_BRIDGE || path.join(app.getPath('appData'), 'NotePro-Next', 'controller-bridge.json');
const CFG_FILE = () => path.join(app.getPath('userData'), 'controller-config.json');

function readCfg() {
  try { return JSON.parse(fs.readFileSync(CFG_FILE(), 'utf8')); } catch { return {}; }
}
function writeCfg(c) {
  try { fs.writeFileSync(CFG_FILE(), JSON.stringify(c)); } catch {}
}

const MIN_W = 240;
const MAX_W = 720;
const DEF_W = 360;
const MIN_H = 190;
const MAX_H = 1400;
const DEF_DOCK_H = 380;
const MIN_DOCK_H = 0;

let win = null;
let sidebarOpen = true; // 平时与 NotePro-Next 主界面相联系共生，支持快捷键/工具栏/Dock 单击/窗口红黄按钮收起回 Dock
let userHidden = false; // 用户主动收起回 Dock 后为 true，主窗口聚焦/移动不强行弹出
let quitting = false;
let dockHeight = DEF_DOCK_H;
let hiddenWithMain = false;
let mainBounds = null;
let bridge = null;
let sseReq = null;
let reconnectTimer = null;
let connected = false;
let currentState = null;
let programmaticUntil = 0;
let syncRaiseUntil = 0;
const bootAt = Date.now();
let lastToggleAt = 0;

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, Math.round(Number(v) || 0)));
}

function getEffectivePinned() {
  const c = readCfg();
  if (!c.pinDefaultV225) {
    c.pinned = false;
    c.pinDefaultV225 = 1;
    writeCfg(c);
  }
  return !!c.pinned;
}

function getSidebarWidth() {
  const c = readCfg();
  return clamp(c.sidebarWidth || DEF_W, MIN_W, MAX_W);
}

function loadDockPrefs() {
  const c = readCfg();
  if (!c.dockedV232) {
    c.sidebarWidth = clamp(c.sidebarWidth || DEF_W, MIN_W, MAX_W);
    c.dockHeight = clamp(Number.isFinite(c.dockHeight) ? c.dockHeight : DEF_DOCK_H, MIN_DOCK_H, 720);
    c.sidebarUpperOpen = true;
    c.dockedV232 = 1;
    writeCfg(c);
  }
  // 侧边栏整体固定并与白板主界面同步同屏显示，始终展开不收起
  sidebarOpen = true;
  dockHeight = clamp(Number.isFinite(c.dockHeight) ? c.dockHeight : DEF_DOCK_H, MIN_DOCK_H, 760);
}

function markProgrammatic(ms = 220) {
  programmaticUntil = Math.max(programmaticUntil, Date.now() + ms);
}
function isProgrammatic() {
  return Date.now() < programmaticUntil;
}

function getWorkAreaForBounds(b) {
  try {
    const disp = b && Number.isFinite(b.x) && Number.isFinite(b.y)
      ? screen.getDisplayMatching({ x: b.x, y: b.y, width: Math.max(1, b.width || DEF_W), height: Math.max(1, b.height || 640) })
      : screen.getPrimaryDisplay();
    return (disp && disp.workArea) || screen.getPrimaryDisplay().workArea;
  } catch {
    return screen.getPrimaryDisplay().workArea;
  }
}

function applyPinnedState(targetWin, pinned) {
  if (!targetWin || targetWin.isDestroyed()) return;
  const on = !!pinned;
  if (process.platform === 'darwin') {
    targetWin.setVisibleOnAllWorkspaces(false, { visibleOnFullScreen: false });
    targetWin.setAlwaysOnTop(on, on ? 'floating' : 'normal');
  } else {
    targetWin.setAlwaysOnTop(on);
  }
}

function raiseInNormalLayer(targetWin) {
  if (!targetWin || targetWin.isDestroyed() || !targetWin.isVisible()) return;
  try {
    if (process.platform === 'darwin') {
      targetWin.setVisibleOnAllWorkspaces(false, { visibleOnFullScreen: false });
      targetWin.setAlwaysOnTop(true, 'floating');
      targetWin.moveTop();
      targetWin.setAlwaysOnTop(false, 'normal');
    } else {
      targetWin.moveTop();
    }
  } catch { /* 忽略 */ }
}

function syncRaiseCompanionsForMain() {
  if (userHidden) return;
  syncRaiseUntil = Date.now() + 320;
  const pinned = getEffectivePinned();
  if (!win || win.isDestroyed()) {
    createWindow();
  }
  if (win && !win.isDestroyed()) {
    if (win.isMinimized()) win.restore();
    if (mainBounds && !mainBounds.minimized && mainBounds.visible !== false) {
      syncDockedBounds();
    }
    if (hiddenWithMain || !win.isVisible()) {
      hiddenWithMain = false;
      win.showInactive();
    }
    if (!pinned && win.isVisible()) raiseInNormalLayer(win);
  }
}

function syncMainForCompanionFocus(focusedWin) {
  if (Date.now() < syncRaiseUntil) return;
  syncRaiseUntil = Date.now() + 320;
  postCommand({ type: 'raise:main' }).then(() => {
    setTimeout(() => {
      const pinned = getEffectivePinned();
      if (focusedWin && !focusedWin.isDestroyed()) {
        if (pinned) focusedWin.moveTop();
        else raiseInNormalLayer(focusedWin);
      }
    }, 35);
  });
}

function calcDockedBounds(mb) {
  const w = getSidebarWidth();
  const ref = mb && Number.isFinite(mb.x) && Number.isFinite(mb.width)
    ? mb
    : (win && !win.isDestroyed() ? win.getBounds() : null);
  const wa = getWorkAreaForBounds(ref);
  const h = ref && Number.isFinite(ref.height) && ref.height >= 360
    ? clamp(ref.height, 400, Math.max(400, wa.height - 12))
    : Math.min(820, Math.max(520, wa.height - 32));
  // 固定紧贴主窗口左侧并排显示，与主窗口等高、顶底对齐
  const rawX = ref && Number.isFinite(ref.x) ? Math.round(ref.x - w - 8) : (wa.x + 6);
  const x = Math.max(wa.x + 6, rawX);
  const rawTop = ref && Number.isFinite(ref.y) ? Math.round(ref.y) : (wa.y + 18);
  const y = Math.max(wa.y + 6, Math.min(wa.y + wa.height - h - 6, rawTop));
  return { x, y, width: w, height: h };
}

function syncDockedBounds() {
  if (!win || win.isDestroyed() || userHidden) return;
  if (mainBounds && (mainBounds.minimized || mainBounds.visible === false)) {
    if (!getEffectivePinned() && win.isVisible()) {
      hiddenWithMain = true;
      win.hide();
    }
    return;
  }
  const b = calcDockedBounds(mainBounds);
  const cur = win.getBounds();
  if (cur.x !== b.x || cur.y !== b.y || cur.width !== b.width || cur.height !== b.height) {
    markProgrammatic();
    win.setBounds(b, false);
  }
  if (hiddenWithMain || !win.isVisible()) {
    hiddenWithMain = false;
    win.showInactive();
  }
}

function pushDockState() {
  if (win && !win.isDestroyed()) {
    win.webContents.send('ctrl:dockState', {
      upperOpen: !userHidden,
      dockHeight,
      pinned: getEffectivePinned(),
    });
  }
}

function notifyMainSidebarState() {
  postCommand({ type: 'sidebar:externalState', open: !userHidden }).catch(() => {});
}

function requestMainDockSync() {
  const width = userHidden ? 0 : getSidebarWidth();
  postCommand({ type: 'sidebar:dockSync', width }).catch(() => {});
}

function hideToDock({ refocusMain = true } = {}) {
  lastToggleAt = Date.now();
  userHidden = true;
  sidebarOpen = false;
  hiddenWithMain = false;
  notifyMainSidebarState();
  requestMainDockSync();
  if (win && !win.isDestroyed()) {
    if (win.isVisible()) win.hide();
  }
  if (refocusMain) {
    postCommand({ type: 'focus:main' }).catch(() => {});
  }
  return false;
}

function ensureSidebarVisible(nextMainBounds, opts = {}) {
  lastToggleAt = Date.now();
  if (nextMainBounds) mainBounds = nextMainBounds;
  userHidden = false;
  sidebarOpen = true;
  hiddenWithMain = false;
  notifyMainSidebarState();
  requestMainDockSync();
  if (!win || win.isDestroyed()) {
    createWindow();
  }
  if (win && !win.isDestroyed()) {
    if (win.isMinimized()) win.restore();
    const b = calcDockedBounds(mainBounds);
    markProgrammatic();
    win.setBounds(b, false);
    pushDockState();
    win.show();
    if (opts.raiseMain) {
      postCommand({ type: 'raise:main' }).catch(() => {});
    }
    if (opts.focus !== false) win.focus();
  }
  const nextTab = (currentState && currentState.sidebar && ['minds', 'notes', 'videos', 'transcripts'].includes(currentState.sidebar.tab))
    ? currentState.sidebar.tab
    : 'videos';
  if (currentState && currentState.sidebar) currentState.sidebar.tab = nextTab;
  postCommand({ type: 'sidebar:tab', tab: nextTab }).catch(() => {});
  return true;
}

function isControllerShown() {
  return !!(win && !win.isDestroyed() && win.isVisible() && !win.isMinimized() && !userHidden);
}

function toggleSidebarVisibility(nextMainBounds, force) {
  if (typeof force === 'boolean') {
    return force
      ? ensureSidebarVisible(nextMainBounds, { focus: true, raiseMain: true })
      : hideToDock({ refocusMain: true });
  }
  if (isControllerShown()) {
    return hideToDock({ refocusMain: true });
  }
  return ensureSidebarVisible(nextMainBounds, { focus: true, raiseMain: true });
}

function readBridgeFile() {
  try {
    if (!fs.existsSync(BRIDGE_FILE)) return null;
    const data = JSON.parse(fs.readFileSync(BRIDGE_FILE, 'utf8'));
    if (data && data.port && data.token) return data;
  } catch {}
  return null;
}

function pushConnectionStatus() {
  if (win && !win.isDestroyed()) {
    win.webContents.send('ctrl:conn', { connected, state: currentState });
  }
}

function scheduleReconnect(delay = 1000) {
  if (reconnectTimer) return;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connectBridge();
  }, delay);
}

function disconnectBridge() {
  if (sseReq) {
    try { sseReq.destroy(); } catch {}
    sseReq = null;
  }
  connected = false;
}

function connectBridge() {
  disconnectBridge();
  bridge = readBridgeFile();
  if (!bridge) {
    pushConnectionStatus();
    scheduleReconnect(1000);
    return;
  }
  const req = http.request({
    hostname: '127.0.0.1',
    port: bridge.port,
    path: '/events',
    method: 'GET',
    headers: { 'x-np-token': bridge.token, Accept: 'text/event-stream' },
  }, (res) => {
    if (res.statusCode !== 200) {
      res.resume();
      scheduleReconnect(1200);
      return;
    }
    connected = true;
    if (win && !win.isDestroyed() && win._checkReload) win._checkReload();
    pushConnectionStatus();
    notifyMainSidebarState();
    requestMainDockSync();
    let buf = '';
    res.setEncoding('utf8');
    res.on('data', (chunk) => {
      buf += chunk;
      let idx;
      while ((idx = buf.indexOf('\n\n')) >= 0) {
        const frame = buf.slice(0, idx);
        buf = buf.slice(idx + 2);
        let ev = 'message', dataStr = '';
        for (const line of frame.split('\n')) {
          if (line.startsWith('event:')) ev = line.slice(6).trim();
          else if (line.startsWith('data:')) dataStr += line.slice(5).trim();
        }
        if (!dataStr) continue;
        let payload = null;
        try { payload = JSON.parse(dataStr); } catch { continue; }
        if (ev === 'state') {
          currentState = payload;
          if (win && !win.isDestroyed()) win.webContents.send('ctrl:state', payload);
        } else if (ev === 'mainBounds') {
          mainBounds = payload;
          syncDockedBounds();
        } else if (ev === 'mainFocus') {
          if (payload && payload.mainBounds) {
            mainBounds = payload.mainBounds;
            syncDockedBounds();
          }
          syncRaiseCompanionsForMain();
        } else if (ev === 'mainVisibility') {
          if (payload && payload.mainBounds) mainBounds = payload.mainBounds;
          if (payload && payload.visible === false) {
            if (!userHidden && !getEffectivePinned() && win && !win.isDestroyed() && win.isVisible()) {
              hiddenWithMain = true;
              win.hide();
            }
          } else if (payload && payload.visible === true) {
            if (!userHidden && win && !win.isDestroyed()) {
              hiddenWithMain = false;
              syncDockedBounds();
              if (!win.isVisible()) win.showInactive();
            }
          }
        } else if (ev === 'sidebarToggle') {
          const forceArg = payload && typeof payload.force === 'boolean' ? payload.force : undefined;
          toggleSidebarVisibility(payload && payload.mainBounds, forceArg);
        } else if (ev === 'toast') {
          if (win && !win.isDestroyed()) win.webContents.send('ctrl:toast', payload);
        } else if (ev === 'transcriptLive') {
          if (win && !win.isDestroyed()) win.webContents.send('ctrl:transcriptLive', payload);
        } else if (ev === 'vpTime') {
          if (win && !win.isDestroyed()) win.webContents.send('ctrl:vpTime', payload);
        } else if (ev === 'shutdown') {
          quitting = true;
          app.quit();
        }
      }
    });
    res.on('end', () => {
      connected = false;
      pushConnectionStatus();
      scheduleReconnect(1000);
    });
  });
  req.on('error', () => {
    connected = false;
    pushConnectionStatus();
    scheduleReconnect(1000);
  });
  req.end();
  sseReq = req;
}

function postCommand(cmd) {
  return new Promise((resolve) => {
    const b = bridge || readBridgeFile();
    if (!b) return resolve({ ok: false, error: '未连接 NotePro-Next' });
    const body = JSON.stringify(cmd || {});
    const req = http.request({
      hostname: '127.0.0.1',
      port: b.port,
      path: '/cmd',
      method: 'POST',
      headers: {
        'x-np-token': b.token,
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(body),
      },
      timeout: 5000,
    }, (res) => {
      let out = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { out += c; });
      res.on('end', () => {
        try { resolve(JSON.parse(out)); } catch { resolve({ ok: res.statusCode === 200 }); }
      });
    });
    req.on('error', (err) => resolve({ ok: false, error: err.message }));
    req.write(body);
    req.end();
  });
}

function postRpc(method, params) {
  return new Promise((resolve) => {
    const b = bridge || readBridgeFile();
    if (!b) return resolve({ ok: false, error: '未连接 NotePro-Next' });
    const body = JSON.stringify({ method, params: params || {} });
    const req = http.request({
      hostname: '127.0.0.1',
      port: b.port,
      path: '/rpc',
      method: 'POST',
      headers: {
        'x-np-token': b.token,
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(body),
      },
      timeout: 60000,
    }, (res) => {
      let out = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { out += c; });
      res.on('end', () => {
        try { resolve(JSON.parse(out)); } catch { resolve({ ok: false, error: '响应解析失败' }); }
      });
    });
    req.on('error', (err) => resolve({ ok: false, error: err.message }));
    req.write(body);
    req.end();
  });
}

function createWindow() {
  loadDockPrefs();
  const pinned = getEffectivePinned();
  const b = calcDockedBounds(mainBounds);
  win = new BrowserWindow({
    width: b.width,
    height: b.height,
    x: b.x,
    y: b.y,
    minWidth: MIN_W,
    maxWidth: MAX_W,
    minHeight: MIN_H,
    maxHeight: MAX_H,
    frame: false,
    transparent: true,
    resizable: true,
    hasShadow: true,
    alwaysOnTop: pinned,
    backgroundColor: '#00000000',
    title: 'NotePro-Next 控制器',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });
  applyPinnedState(win, pinned);
  win.loadFile(path.join(__dirname, 'sidebar.html'));

  const watchFiles = ['sidebar.html', 'sidebar.css', 'sidebar.js', 'lessons.js', 'controller.css', 'controller.js'];
  const stamp = () => {
    try { return watchFiles.map((f) => fs.statSync(path.join(__dirname, f)).mtimeMs).join(','); }
    catch { return ''; }
  };
  let loadedStamp = '';
  win.webContents.on('did-finish-load', () => {
    loadedStamp = stamp();
    pushDockState();
    pushConnectionStatus();
    if (currentState) win.webContents.send('ctrl:state', currentState);
  });
  win.on('focus', () => {
    const now = stamp();
    if (loadedStamp && now && now !== loadedStamp) {
      loadedStamp = now;
      win.webContents.reload();
    }
    if (!getEffectivePinned()) syncMainForCompanionFocus(win);
  });
  win._checkReload = () => {
    const now = stamp();
    if (loadedStamp && now && now !== loadedStamp) {
      loadedStamp = now;
      win.webContents.reload();
    }
  };
  let resizeTimer = 0;
  win.on('resize', () => {
    if (isProgrammatic() || !win || win.isDestroyed()) return;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (!win || win.isDestroyed()) return;
      const cur = win.getBounds();
      const c = readCfg();
      c.sidebarWidth = clamp(cur.width, MIN_W, MAX_W);
      writeCfg(c);
      requestMainDockSync();
      if (mainBounds) syncDockedBounds();
    }, 180);
  });
  let moveSnapTimer = 0;
  win.on('move', () => {
    if (isProgrammatic() || !win || win.isDestroyed() || !mainBounds) return;
    clearTimeout(moveSnapTimer);
    moveSnapTimer = setTimeout(() => {
      if (!isProgrammatic() && win && !win.isDestroyed() && mainBounds) {
        syncDockedBounds();
      }
    }, 120);
  });
  win.on('close', (e) => {
    if (!quitting) {
      e.preventDefault();
      hideToDock({ refocusMain: true });
    }
  });
  win.on('closed', () => { win = null; });
}

ipcMain.handle('ctrl:cmd', (e, cmd) => postCommand(cmd));
ipcMain.handle('ctrl:rpc', (e, method, params) => postRpc(method, params));
ipcMain.handle('ctrl:status', () => ({
  connected,
  state: currentState,
  pinned: getEffectivePinned(),
  upperOpen: !!sidebarOpen,
  dockHeight,
  bounds: win && !win.isDestroyed() ? win.getBounds() : null,
}));
ipcMain.handle('ctrl:getBounds', () => {
  if (!win || win.isDestroyed()) return null;
  const b = win.getBounds();
  return {
    ...b,
    minWidth: MIN_W,
    minHeight: MIN_H,
    maxWidth: MAX_W,
    maxHeight: MAX_H,
    workArea: getWorkAreaForBounds(b),
  };
});
ipcMain.handle('ctrl:setBounds', (e, next) => {
  if (!win || win.isDestroyed() || !next) return null;
  const cur = win.getBounds();
  const width = clamp(next.width ?? cur.width, MIN_W, MAX_W);
  const height = clamp(next.height ?? cur.height, MIN_H, MAX_H);
  const x = Number.isFinite(next.x) ? Math.round(next.x) : cur.x;
  const y = Number.isFinite(next.y) ? Math.round(next.y) : cur.y;
  markProgrammatic();
  win.setBounds({ x, y, width, height }, false);
  return win.getBounds();
});
ipcMain.handle('ctrl:setDockHeight', (e, h) => {
  const raw = Number.isFinite(Number(h)) ? Number(h) : DEF_DOCK_H;
  const next = clamp(raw, MIN_DOCK_H, 760);
  dockHeight = next;
  const c = readCfg();
  c.dockHeight = next;
  writeCfg(c);
  return dockHeight;
});
ipcMain.handle('ctrl:setHeight', () => {
  // 固定侧边栏整体高度始终与白板主界面同步，底部控制器高度由中间分隔条调节
});
ipcMain.handle('ctrl:setPinned', (e, on) => {
  const pinned = !!on;
  const c = readCfg();
  c.pinned = pinned;
  writeCfg(c);
  applyPinnedState(win, pinned);
  pushDockState();
  return pinned;
});
ipcMain.handle('ctrl:sidebarToggle', (_e, force) => toggleSidebarVisibility(null, typeof force === 'boolean' ? force : undefined));
ipcMain.handle('ctrl:sidebarClose', () => hideToDock({ refocusMain: true }));
ipcMain.handle('ctrl:winClose', () => hideToDock({ refocusMain: true }));
ipcMain.handle('ctrl:winMinimize', () => hideToDock({ refocusMain: true }));
ipcMain.handle('ctrl:escape', async () => {
  const res = await postCommand({ type: 'ui:escape', refocusMain: true });
  return { ok: !!(res && res.ok) };
});
ipcMain.handle('ctrl:copyFiles', (e, filePaths) => {
  const list = Array.isArray(filePaths)
    ? filePaths.filter((p) => typeof p === 'string' && p.length > 0 && fs.existsSync(p))
    : [];
  if (!list.length) return { ok: false, count: 0 };
  if (process.platform === 'darwin') {
    const items = list.map((f) => `<string>${f.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</string>`).join('');
    const plist = `<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd"><plist version="1.0"><array>${items}</array></plist>`;
    try {
      clipboard.clear();
      clipboard.writeBuffer('NSFilenamesPboardType', Buffer.from(plist));
      return { ok: true, count: list.length };
    } catch (err) {
      return { ok: false, count: 0, error: err.message };
    }
  }
  clipboard.writeText(list.join('\n'));
  return { ok: true, count: list.length };
});
ipcMain.handle('ctrl:openMain', () => {
  if (process.platform === 'darwin' && fs.existsSync(MAIN_APP_PATH)) {
    execFile('open', ['-a', MAIN_APP_PATH], () => {});
    return true;
  }
  return false;
});
ipcMain.on('ctrl:hide', () => hideToDock({ refocusMain: true }));

app.on('second-instance', () => {
  if (Date.now() - lastToggleAt < 250) return;
  toggleSidebarVisibility(null);
});

app.whenReady().then(() => {
  createWindow();
  connectBridge();
  app.on('activate', () => {
    // 忽略冷启动 700ms 内的系统首次 activate，之后单击 Dock 图标切换收起/显示
    if (Date.now() - bootAt < 700 || Date.now() - lastToggleAt < 250) return;
    toggleSidebarVisibility(null);
  });
});

app.on('before-quit', () => { quitting = true; disconnectBridge(); });
app.on('window-all-closed', () => { app.quit(); });
