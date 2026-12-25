/* NotePro-Next 控制器 —— 独立伴生应用主进程（独立 Dock 图标、不被腾讯会议主窗采集拍到） */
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

const MIN_W = 220;
const MAX_W = 1200;
const MIN_H = 168;
const MAX_H = 880;
const DEF_W = 796;
const DEF_H = 306;
const SIDEBAR_DEF_W = 264;
const SIDEBAR_MIN_W = 216;
const SIDEBAR_MAX_W = 460;

let win = null;
let sidebarWin = null;
let sidebarOpen = false;
let hiddenWithMain = false;
let mainBounds = null;
let bridge = null;
let sseReq = null;
let reconnectTimer = null;
let connected = false;
let currentState = null;
let userSize = { width: DEF_W, height: DEF_H };
let allowCompactHeight = false;
let prePanelBounds = null;
let programmaticUntil = 0;
let syncRaiseUntil = 0;

function getEffectivePinned() {
  const c = readCfg();
  // 2.25 升级：默认改为与主界面同一普通图层联动（仍保留右上角图钉手动置顶开关）
  if (!c.pinDefaultV225) {
    c.pinned = false;
    c.pinDefaultV225 = 1;
    writeCfg(c);
  }
  return !!c.pinned;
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
  syncRaiseUntil = Date.now() + 320;
  const pinned = getEffectivePinned();
  if (win && !win.isDestroyed()) {
    if (hiddenWithMain) {
      hiddenWithMain = false;
      win.showInactive();
    }
    if (!pinned) raiseInNormalLayer(win);
  }
  if (sidebarOpen && sidebarWin && !sidebarWin.isDestroyed()) {
    if (!sidebarWin.isVisible()) sidebarWin.showInactive();
    raiseInNormalLayer(sidebarWin);
  }
}

function syncMainForCompanionFocus(focusedWin) {
  if (Date.now() < syncRaiseUntil) return;
  syncRaiseUntil = Date.now() + 320;
  postCommand({ type: 'raise:main' }).then(() => {
    setTimeout(() => {
      const pinned = getEffectivePinned();
      if (sidebarOpen && sidebarWin && !sidebarWin.isDestroyed() && sidebarWin !== focusedWin) {
        raiseInNormalLayer(sidebarWin);
      }
      if (win && !win.isDestroyed() && win !== focusedWin && !pinned) {
        raiseInNormalLayer(win);
      }
      if (focusedWin && !focusedWin.isDestroyed()) {
        if (focusedWin === win && pinned) {
          focusedWin.moveTop();
        } else {
          raiseInNormalLayer(focusedWin);
        }
      }
    }, 35);
  });
}

function markProgrammatic(ms = 220) {
  programmaticUntil = Math.max(programmaticUntil, Date.now() + ms);
}
function isProgrammatic() {
  return Date.now() < programmaticUntil;
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, Math.round(Number(v) || 0)));
}

function getWorkAreaForBounds(b) {
  try {
    const disp = b && Number.isFinite(b.x) && Number.isFinite(b.y)
      ? screen.getDisplayMatching({ x: b.x, y: b.y, width: Math.max(1, b.width || DEF_W), height: Math.max(1, b.height || DEF_H) })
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
    // 无论置顶开或关，都不跟进其他应用的全屏视频空间
    targetWin.setVisibleOnAllWorkspaces(false, { visibleOnFullScreen: false });
    targetWin.setAlwaysOnTop(on, on ? 'floating' : 'normal');
  } else {
    targetWin.setAlwaysOnTop(on);
  }
}

let saveTimer = 0;
function scheduleSaveBounds() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    if (!win || win.isDestroyed()) return;
    const b = win.getBounds();
    const c = readCfg();
    c.pos = { x: b.x, y: b.y };
    c.size = { width: userSize.width, height: userSize.height };
    c.allowCompactHeight = !!allowCompactHeight;
    writeCfg(c);
  }, 220);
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
  if (sidebarWin && !sidebarWin.isDestroyed()) {
    sidebarWin.webContents.send('ctrl:conn', { connected, state: currentState });
  }
}

function calcSidebarBounds(mb) {
  const cfg = readCfg();
  const w = clamp(cfg.sidebarWidth || SIDEBAR_DEF_W, SIDEBAR_MIN_W, SIDEBAR_MAX_W);
  const ref = mb && Number.isFinite(mb.x) && Number.isFinite(mb.width)
    ? mb
    : (win && !win.isDestroyed() ? win.getBounds() : null);
  const wa = getWorkAreaForBounds(ref);
  const h = ref && Number.isFinite(ref.height)
    ? clamp(ref.height, 360, Math.max(360, wa.height - 16))
    : Math.min(760, Math.max(360, wa.height - 40));
  // 严格在主窗口左侧独立探出（绝不自动跳到右侧）
  const rawX = ref && Number.isFinite(ref.x) ? Math.round(ref.x - w - 8) : (wa.x + 8);
  const x = Math.max(wa.x + 6, rawX);
  const rawY = ref && Number.isFinite(ref.y) ? Math.round(ref.y) : (wa.y + 18);
  const y = Math.max(wa.y + 6, Math.min(wa.y + wa.height - h - 6, rawY));
  return { x, y, width: w, height: h };
}

function syncSidebarBounds() {
  if (!sidebarWin || sidebarWin.isDestroyed() || !sidebarOpen) return;
  if (mainBounds && mainBounds.minimized) {
    if (sidebarWin.isVisible()) sidebarWin.hide();
    return;
  }
  const b = calcSidebarBounds(mainBounds);
  sidebarWin.setBounds(b, false);
  if (!sidebarWin.isVisible()) sidebarWin.showInactive();
}

function ensureSidebarWindow() {
  if (sidebarWin && !sidebarWin.isDestroyed()) return sidebarWin;
  const b = calcSidebarBounds(mainBounds);
  sidebarWin = new BrowserWindow({
    width: b.width,
    height: b.height,
    x: b.x,
    y: b.y,
    minWidth: SIDEBAR_MIN_W,
    maxWidth: SIDEBAR_MAX_W,
    minHeight: 320,
    frame: false,
    transparent: true,
    resizable: true,
    hasShadow: true,
    skipTaskbar: true,
    show: false,
    alwaysOnTop: false,
    backgroundColor: '#00000000',
    title: 'NotePro-Next 侧边栏',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });
  applyPinnedState(sidebarWin, false);
  sidebarWin.loadFile(path.join(__dirname, 'sidebar.html'));
  const sbStamp = () => {
    try { return ['sidebar.html', 'sidebar.css', 'sidebar.js'].map((f) => fs.statSync(path.join(__dirname, f)).mtimeMs).join(','); }
    catch { return ''; }
  };
  let loadedSbStamp = '';
  sidebarWin.webContents.on('did-finish-load', () => {
    loadedSbStamp = sbStamp();
    if (currentState) sidebarWin.webContents.send('ctrl:state', currentState);
  });
  sidebarWin.on('focus', () => {
    const now = sbStamp();
    if (loadedSbStamp && now && now !== loadedSbStamp) {
      loadedSbStamp = now;
      sidebarWin.webContents.reload();
    }
    syncMainForCompanionFocus(sidebarWin);
  });
  let sbResizeT = 0;
  sidebarWin.on('resize', () => {
    if (!sidebarWin || sidebarWin.isDestroyed()) return;
    clearTimeout(sbResizeT);
    sbResizeT = setTimeout(() => {
      if (!sidebarWin || sidebarWin.isDestroyed()) return;
      const cur = sidebarWin.getBounds();
      const c = readCfg();
      c.sidebarWidth = clamp(cur.width, SIDEBAR_MIN_W, SIDEBAR_MAX_W);
      writeCfg(c);
    }, 200);
  });
  sidebarWin.on('closed', () => { sidebarWin = null; sidebarOpen = false; notifyMainSidebarState(); });
  return sidebarWin;
}

function notifyMainSidebarState() {
  postCommand({ type: 'sidebar:externalState', open: !!sidebarOpen }).catch(() => {});
}

function setExternalSidebarOpen(open, nextMainBounds, opts = {}) {
  if (nextMainBounds) mainBounds = nextMainBounds;
  const target = !!open;
  const wasFocused = !!(sidebarWin && !sidebarWin.isDestroyed() && sidebarWin.isFocused());
  sidebarOpen = target;
  if (!target) {
    if (sidebarWin && !sidebarWin.isDestroyed() && sidebarWin.isVisible()) sidebarWin.hide();
    notifyMainSidebarState();
    if (opts.refocusMain === true || (opts.refocusMain !== false && wasFocused)) {
      postCommand({ type: 'focus:main' });
    }
    return false;
  }
  const sw = ensureSidebarWindow();
  const b = calcSidebarBounds(mainBounds);
  sw.setBounds(b, false);
  applyPinnedState(sw, false);
  // 每次进入侧边栏默认打开视频栏并刷新视频列表
  if (currentState && currentState.sidebar) currentState.sidebar.tab = 'videos';
  if (currentState) sw.webContents.send('ctrl:state', currentState);
  postCommand({ type: 'sidebar:tab', tab: 'videos' });
  notifyMainSidebarState();
  sw.show();
  sw.focus();
  return true;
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
          if (sidebarWin && !sidebarWin.isDestroyed()) sidebarWin.webContents.send('ctrl:state', payload);
        } else if (ev === 'mainBounds') {
          mainBounds = payload;
          syncSidebarBounds();
        } else if (ev === 'mainFocus') {
          if (payload && payload.mainBounds) {
            mainBounds = payload.mainBounds;
            syncSidebarBounds();
          }
          syncRaiseCompanionsForMain();
        } else if (ev === 'mainVisibility') {
          if (payload && payload.mainBounds) mainBounds = payload.mainBounds;
          if (payload && payload.visible === false) {
            if (!getEffectivePinned() && win && !win.isDestroyed() && win.isVisible()) {
              hiddenWithMain = true;
              win.hide();
            }
            if (sidebarWin && !sidebarWin.isDestroyed() && sidebarWin.isVisible()) {
              sidebarWin.hide();
            }
          } else if (payload && payload.visible === true) {
            if (hiddenWithMain && win && !win.isDestroyed()) {
              hiddenWithMain = false;
              win.showInactive();
            }
            syncSidebarBounds();
          }
        } else if (ev === 'sidebarToggle') {
          const next = payload && typeof payload.force === 'boolean' ? payload.force : !sidebarOpen;
          setExternalSidebarOpen(next, payload && payload.mainBounds, { refocusMain: !next });
        } else if (ev === 'toast') {
          if (win && !win.isDestroyed()) win.webContents.send('ctrl:toast', payload);
        } else if (ev === 'shutdown') {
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

function createWindow() {
  const cfg = readCfg();
  // 2.29.1 升级：上方双时钟改为上下大字号排列，首次升级取消旧紧缩高度以便完整露出
  if (!cfg.clockBarV2291) {
    cfg.allowCompactHeight = false;
    cfg.clockBarV2291 = 1;
    writeCfg(cfg);
  }
  const wa = screen.getPrimaryDisplay().workArea;
  const initW = cfg.size && Number.isFinite(cfg.size.width) ? clamp(cfg.size.width, MIN_W, Math.min(MAX_W, wa.width)) : DEF_W;
  const initH = cfg.size && Number.isFinite(cfg.size.height) ? clamp(cfg.size.height, MIN_H, Math.min(MAX_H, wa.height)) : DEF_H;
  userSize = { width: initW, height: initH };
  allowCompactHeight = !!cfg.allowCompactHeight;
  let x = Math.round(wa.x + (wa.width - initW) / 2);
  let y = Math.round(wa.y + 18);
  if (cfg.pos && Number.isFinite(cfg.pos.x) && Number.isFinite(cfg.pos.y)) {
    const posWa = getWorkAreaForBounds({ x: cfg.pos.x, y: cfg.pos.y, width: initW, height: initH });
    const visible = cfg.pos.x > posWa.x - initW + 60 && cfg.pos.x < posWa.x + posWa.width - 60 && cfg.pos.y >= posWa.y - 10 && cfg.pos.y < posWa.y + posWa.height - 40;
    if (visible) { x = cfg.pos.x; y = cfg.pos.y; }
  }
  const pinned = getEffectivePinned();
  win = new BrowserWindow({
    width: initW,
    height: initH,
    x,
    y,
    minWidth: MIN_W,
    minHeight: MIN_H,
    maxWidth: MAX_W,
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
  win.loadFile(path.join(__dirname, 'index.html'));
  // 前端代码更新时切回焦点或重连自动刷新，避免残留旧界面
  const ctrlStamp = () => {
    try { return ['index.html', 'controller.css', 'controller.js'].map((f) => fs.statSync(path.join(__dirname, f)).mtimeMs).join(','); }
    catch { return ''; }
  };
  let loadedCtrlStamp = '';
  win.webContents.on('did-finish-load', () => { loadedCtrlStamp = ctrlStamp(); });
  win.on('focus', () => {
    const now = ctrlStamp();
    if (loadedCtrlStamp && now && now !== loadedCtrlStamp) {
      loadedCtrlStamp = now;
      win.webContents.reload();
    }
    if (!getEffectivePinned()) syncMainForCompanionFocus(win);
  });
  win._checkReload = () => {
    const now = ctrlStamp();
    if (loadedCtrlStamp && now && now !== loadedCtrlStamp) {
      loadedCtrlStamp = now;
      win.webContents.reload();
    }
  };
  win.on('move', () => {
    if (isProgrammatic()) return;
    if (!prePanelBounds) scheduleSaveBounds();
  });
  win.on('resize', () => {
    if (isProgrammatic() || !win || win.isDestroyed()) return;
    const b = win.getBounds();
    userSize.width = clamp(b.width, MIN_W, MAX_W);
    if (!prePanelBounds) {
      userSize.height = clamp(b.height, MIN_H, MAX_H);
    }
    scheduleSaveBounds();
  });
  win.on('closed', () => { win = null; });
}

ipcMain.handle('ctrl:cmd', (e, cmd) => postCommand(cmd));
ipcMain.handle('ctrl:status', () => ({
  connected,
  state: currentState,
  pinned: getEffectivePinned(),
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
ipcMain.handle('ctrl:setBounds', (e, next, opts = {}) => {
  if (!win || win.isDestroyed() || !next) return null;
  const cur = win.getBounds();
  const width = clamp(next.width ?? cur.width, MIN_W, MAX_W);
  const height = clamp(next.height ?? cur.height, MIN_H, MAX_H);
  const x = Number.isFinite(next.x) ? Math.round(next.x) : cur.x;
  const y = Number.isFinite(next.y) ? Math.round(next.y) : cur.y;
  markProgrammatic();
  win.setBounds({ x, y, width, height }, false);
  if (opts.saveWidth) userSize.width = width;
  if (opts.resetCompact) allowCompactHeight = false;
  if (opts.saveHeight && !opts.panelOpen) {
    userSize.height = height;
    allowCompactHeight = !!opts.compact;
  }
  if (opts.commit) scheduleSaveBounds();
  return win.getBounds();
});
ipcMain.handle('ctrl:setHeight', (e, h, opts = {}) => {
  if (!win || win.isDestroyed()) return;
  const b = win.getBounds();
  const wa = getWorkAreaForBounds(b);
  const maxFitH = Math.max(MIN_H, Math.min(MAX_H, wa.height - 20));
  const neededH = clamp(h || DEF_H, MIN_H, maxFitH);
  const panelOpen = !!opts.panelOpen;

  if (panelOpen) {
    if (!prePanelBounds) prePanelBounds = { x: b.x, y: b.y, height: userSize.height };
    const targetH = clamp(Math.max(userSize.height, neededH), MIN_H, maxFitH);
    let targetY = b.y;
    if (targetY + targetH > wa.y + wa.height - 6) {
      targetY = Math.max(wa.y + 6, wa.y + wa.height - targetH - 6);
    }
    if (b.height !== targetH || b.y !== targetY) {
      markProgrammatic();
      win.setBounds({ x: b.x, y: targetY, width: b.width, height: targetH }, false);
    }
    return;
  }

  let targetY = b.y;
  if (prePanelBounds) {
    targetY = prePanelBounds.y;
    prePanelBounds = null;
  }
  const baseH = clamp(userSize.height, MIN_H, maxFitH);
  const targetH = allowCompactHeight ? baseH : clamp(Math.max(baseH, neededH), MIN_H, maxFitH);
  if (targetY + targetH > wa.y + wa.height - 6) {
    targetY = Math.max(wa.y + 6, wa.y + wa.height - targetH - 6);
  }
  if (b.height !== targetH || b.y !== targetY) {
    markProgrammatic();
    win.setBounds({ x: b.x, y: targetY, width: b.width, height: targetH }, false);
  }
});
ipcMain.handle('ctrl:setPinned', (e, on) => {
  const pinned = !!on;
  const c = readCfg();
  c.pinned = pinned;
  writeCfg(c);
  applyPinnedState(win, pinned);
  return pinned;
});
ipcMain.handle('ctrl:sidebarToggle', (e, force) => {
  const next = typeof force === 'boolean' ? force : !sidebarOpen;
  return setExternalSidebarOpen(next, null, { refocusMain: !next });
});
ipcMain.handle('ctrl:sidebarClose', () => setExternalSidebarOpen(false, null, { refocusMain: true }));
ipcMain.handle('ctrl:escape', async () => {
  if (sidebarOpen) {
    setExternalSidebarOpen(false, null, { refocusMain: true });
    return { ok: true, closedSidebar: true };
  }
  const res = await postCommand({ type: 'ui:escape', refocusMain: true });
  return { ok: !!(res && res.ok), closedSidebar: false };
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
ipcMain.on('ctrl:hide', () => { if (win && !win.isDestroyed()) win.minimize(); });

app.on('second-instance', () => {
  if (win && !win.isDestroyed()) {
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  }
});

app.whenReady().then(() => {
  createWindow();
  connectBridge();
  app.on('activate', () => {
    if (!win || win.isDestroyed()) createWindow();
    else { win.show(); win.focus(); }
  });
});

app.on('before-quit', () => {
  disconnectBridge();
  if (sidebarWin && !sidebarWin.isDestroyed()) {
    try { sidebarWin.destroy(); } catch {}
    sidebarWin = null;
  }
});
app.on('window-all-closed', () => { app.quit(); });
