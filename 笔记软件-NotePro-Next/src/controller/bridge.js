/* NotePro-Next 主进程伴生控制器通信桥（仅本机 127.0.0.1 + 随机 Token，零第三方依赖） */
const http = require('node:http');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { spawn, execFile } = require('node:child_process');

const CONTROLLER_APP_PATH = '/Applications/NotePro-Next 控制器.app';

function createBridge({ app, ipcMain }, getWin, rootDir, opts = {}) {
  const onSidebarDockSync = typeof opts.onSidebarDockSync === 'function' ? opts.onSidebarDockSync : null;
  const token = crypto.randomBytes(24).toString('hex');
  const bridgeFile = path.join(app.getPath('userData'), 'controller-bridge.json');
  const clients = new Set();
  const rpcHandlers = new Map();
  let lastState = null;
  let server = null;
  let port = 0;
  let devChild = null;
  let shuttingDown = false;

  function registerRpc(method, handler) {
    if (typeof method === 'string' && typeof handler === 'function') {
      rpcHandlers.set(method, handler);
    }
  }

  function sendSSE(res, event, data) {
    try {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    } catch { /* 忽略已断开连接 */ }
  }

  function broadcast(event, data) {
    for (const res of [...clients]) {
      if (res.writableEnded || res.destroyed) { clients.delete(res); continue; }
      sendSSE(res, event, data);
    }
  }

  function getMainBounds() {
    const w = getWin();
    if (!w || w.isDestroyed()) return null;
    try {
      return {
        ...w.getBounds(),
        minimized: w.isMinimized(),
        visible: w.isVisible(),
        fullScreen: w.isFullScreen(),
      };
    } catch { return null; }
  }

  let boundsTimer = 0;
  function pushMainBounds(immediate) {
    const emit = () => {
      boundsTimer = 0;
      const b = getMainBounds();
      if (b) broadcast('mainBounds', b);
    };
    if (immediate) {
      clearTimeout(boundsTimer);
      emit();
      return;
    }
    if (boundsTimer) return;
    boundsTimer = setTimeout(emit, 16);
  }

  function hasClients() {
    for (const res of [...clients]) {
      if (res.writableEnded || res.destroyed) clients.delete(res);
    }
    return clients.size > 0;
  }

  function toggleExternalSidebar(force) {
    if (!hasClients()) {
      launchController(true);
      return true;
    }
    const b = getMainBounds();
    // 支持工具栏与快捷键切换收起/展开（force 为 boolean 时按指定方向，否则切换显隐）
    broadcast('sidebarToggle', {
      force: typeof force === 'boolean' ? force : null,
      mainBounds: b,
    });
    return true;
  }

  function focusMainWindow() {
    const w = getWin();
    if (!w || w.isDestroyed()) return;
    try {
      if (w.isMinimized()) w.restore();
      w.show();
      w.focus();
      if (process.platform === 'darwin') app.focus({ steal: true });
    } catch { /* 忽略 */ }
  }

  // 同层联动：点击伴生控制器/侧边栏时把被压住的主窗口同步带到当前图层，不抢走伴生窗口焦点
  let lastRaiseAt = 0;
  function raiseMainInactive() {
    const now = Date.now();
    if (now - lastRaiseAt < 180) return;
    lastRaiseAt = now;
    const w = getWin();
    if (!w || w.isDestroyed()) return;
    try {
      if (w.isMinimized()) w.restore();
      if (!w.isVisible()) w.showInactive();
      if (process.platform === 'darwin') {
        w.setAlwaysOnTop(true, 'floating');
        w.moveTop();
        w.setAlwaysOnTop(false, 'normal');
      } else {
        w.moveTop();
      }
    } catch { /* 忽略 */ }
  }

  function notifyMainFocus() {
    const b = getMainBounds();
    broadcast('mainFocus', { mainBounds: b, ts: Date.now() });
  }

  function notifyMainVisibility(visible) {
    const b = getMainBounds();
    broadcast('mainVisibility', { visible: !!visible, mainBounds: b });
  }

  function writeBridgeFile() {
    try {
      fs.mkdirSync(path.dirname(bridgeFile), { recursive: true });
      fs.writeFileSync(bridgeFile, JSON.stringify({ port, token, pid: process.pid, rootDir }), { mode: 0o600 });
    } catch { /* 忽略 */ }
  }

  function removeBridgeFile() {
    try {
      if (fs.existsSync(bridgeFile)) {
        const cur = JSON.parse(fs.readFileSync(bridgeFile, 'utf8'));
        if (cur && cur.pid === process.pid) fs.unlinkSync(bridgeFile);
      }
    } catch { /* 忽略 */ }
  }

  function start() {
    shuttingDown = false;
    if (server && server.listening) {
      if (!fs.existsSync(bridgeFile)) writeBridgeFile();
      return Promise.resolve({ port, token });
    }
    server = null;
    port = 0;
    return new Promise((resolve, reject) => {
      server = http.createServer((req, res) => {
        const url = new URL(req.url || '/', 'http://127.0.0.1');
        const auth = req.headers['x-np-token'] || url.searchParams.get('token') || '';
        if (auth !== token) {
          res.writeHead(403, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: false, error: 'forbidden' }));
          return;
        }
        if (req.method === 'GET' && url.pathname === '/events') {
          res.writeHead(200, {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache, no-transform',
            Connection: 'keep-alive',
          });
          res.write(': connected\n\n');
          clients.add(res);
          const mb = getMainBounds();
          if (mb) sendSSE(res, 'mainBounds', mb);
          if (lastState) sendSSE(res, 'state', lastState);
          else {
            const w = getWin();
            if (w && !w.isDestroyed()) w.webContents.send('ctrl:cmd', { type: 'state:request' });
          }
          req.on('close', () => clients.delete(res));
          return;
        }
        if (req.method === 'GET' && url.pathname === '/state') {
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ ok: true, state: lastState }));
          return;
        }
        if (req.method === 'POST' && url.pathname === '/rpc') {
          let body = '';
          req.on('data', (chunk) => { body += chunk; if (body.length > 2 * 1024 * 1024) req.destroy(); });
          req.on('end', async () => {
            let payload = null;
            try { payload = JSON.parse(body || '{}'); } catch {
              res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
              res.end(JSON.stringify({ ok: false, error: 'bad json' }));
              return;
            }
            const method = payload && typeof payload.method === 'string' ? payload.method : '';
            const handler = rpcHandlers.get(method);
            if (!handler) {
              res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
              res.end(JSON.stringify({ ok: false, error: 'unknown rpc: ' + method }));
              return;
            }
            try {
              const data = await handler(payload.params || {});
              res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
              res.end(JSON.stringify({ ok: true, data }));
            } catch (err) {
              res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
              res.end(JSON.stringify({ ok: false, error: err?.message || 'rpc failed' }));
            }
          });
          return;
        }
        if (req.method === 'POST' && url.pathname === '/cmd') {
          let body = '';
          req.on('data', (chunk) => { body += chunk; if (body.length > 512 * 1024) req.destroy(); });
          req.on('end', () => {
            let cmd = null;
            try { cmd = JSON.parse(body || '{}'); } catch {
              res.writeHead(400, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ ok: false, error: 'bad json' }));
              return;
            }
            if (cmd.type === 'focus:main') {
              focusMainWindow();
            } else if (cmd.type === 'raise:main') {
              raiseMainInactive();
            } else if (cmd.type === 'sidebar:dockSync') {
              if (onSidebarDockSync) {
                try { onSidebarDockSync(cmd.width, cmd); } catch { /* 忽略 */ }
              }
              pushMainBounds(true);
            } else {
              if (cmd.refocusMainBefore) {
                focusMainWindow();
              }
              const w = getWin();
              if (w && !w.isDestroyed()) {
                w.webContents.send('ctrl:cmd', cmd);
              }
              if (cmd.refocusMain) {
                setTimeout(() => focusMainWindow(), 20);
              }
            }
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ ok: true }));
          });
          return;
        }
        res.writeHead(404);
        res.end();
      });
      server.on('error', reject);
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        port = addr && typeof addr === 'object' ? addr.port : 0;
        writeBridgeFile();
        resolve({ port, token });
      });
    });
  }

  function launchController(force) {
    if (!force && process.env.NP_NO_CONTROLLER === '1') return false;
    if (hasClients()) {
      if (force) {
        broadcast('sidebarToggle', { force: true, mainBounds: getMainBounds() });
      }
      return true;
    }
    // 若已安装独立伴生 App，直接通过 macOS open 唤起（独立 Dock 图标、独立进程、不被腾讯会议采到）
    if (process.platform === 'darwin' && fs.existsSync(CONTROLLER_APP_PATH)) {
      execFile('open', ['-a', CONTROLLER_APP_PATH], () => {});
      return true;
    }
    // 开发模式未装 .app 时，直接用同一 Electron 进程起独立子进程窗口
    if (devChild && !devChild.killed) return true;
    const ctrlEntry = path.join(rootDir, 'controller');
    if (!fs.existsSync(path.join(ctrlEntry, 'main.js'))) return false;
    try {
      devChild = spawn(process.execPath, [ctrlEntry], {
        detached: false,
        stdio: 'ignore',
        env: Object.assign({}, process.env, { NP_CONTROLLER_BRIDGE: bridgeFile }),
      });
      devChild.on('exit', () => { devChild = null; });
      return true;
    } catch { return false; }
  }

  async function ensureRunning() {
    if (server && server.listening) {
      if (!fs.existsSync(bridgeFile)) writeBridgeFile();
      return { port, token };
    }
    return start();
  }

  ipcMain.on('ctrl:state', (e, state) => {
    lastState = state;
    broadcast('state', state);
  });
  ipcMain.on('vp:time', (e, payload) => {
    broadcast('vpTime', payload || {});
  });
  ipcMain.handle('ctrl:open', async () => {
    await ensureRunning().catch(() => {});
    return launchController(true);
  });
  ipcMain.handle('ctrl:toggleSidebar', async (e, force) => {
    await ensureRunning().catch(() => {});
    const ok = toggleExternalSidebar(force);
    return { ok, external: ok };
  });

  function sendToast(msg, ms) {
    const w = getWin();
    if (w && !w.isDestroyed()) w.webContents.send('ui:toast', msg, ms || 900);
    broadcast('toast', { msg, ms: ms || 900 });
  }

  function shutdown() {
    if (shuttingDown) return;
    shuttingDown = true;
    broadcast('shutdown', { reason: 'main-quit' });
    removeBridgeFile();
    if (devChild && !devChild.killed) {
      try { devChild.kill('SIGTERM'); } catch {}
      devChild = null;
    }
    if (server) {
      try { server.close(); } catch {}
      server = null;
    }
  }

  return {
    start,
    ensureRunning,
    launchController,
    sendToast,
    broadcast,
    registerRpc,
    pushMainBounds,
    notifyMainFocus,
    notifyMainVisibility,
    toggleExternalSidebar,
    hasClients,
    getBridgeInfo: () => ({ port, token, bridgeFile }),
    shutdown,
  };
}

module.exports = { createBridge, CONTROLLER_APP_PATH };
