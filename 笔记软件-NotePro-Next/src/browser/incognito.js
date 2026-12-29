/* 内置 Chrome 风格多标签持久化浏览器（主进程 WebContentsView）：
   - 使用 NotePro-Next 独立持久化分区 `persist:np-browser`，长期保留小红书/官媒等网站的 Cookie 与登录态；
   - 支持多标签页新建/切换/关闭、target="_blank" 自动新开标签、Favicon 与标题实时同步、完整 Chrome 快捷键；
   - 内置「小红书收藏」智能直达（自动记忆已登录账号个人主页 ID 并直达 ?tab=collect）；
   - 按万能 ESC 隐藏回白板并完整保留所有已开标签与浏览进度，再次打开瞬间恢复。 */
const fs = require('node:fs');
const path = require('node:path');

const DESKTOP_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const DEFAULT_HOME = 'https://www.baidu.com';
const XHS_EXPLORE = 'https://www.xiaohongshu.com/explore';
const PARTITION = 'persist:np-browser';

function normalizeInputUrl(raw) {
  const s = String(raw || '').trim();
  if (!s) return DEFAULT_HOME;
  if (/^https?:\/\//i.test(s)) return s;
  if (/^about:blank$/i.test(s)) return s;
  if (!/\s/.test(s) && (/^localhost(?::\d+)?(?:\/|$)/i.test(s) || /^[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:[:/?#].*)?$/i.test(s))) {
    return 'https://' + s;
  }
  return 'https://www.baidu.com/s?wd=' + encodeURIComponent(s);
}

function extractXhsProfileId(url) {
  const m = String(url || '').match(/https?:\/\/(?:www\.)?xiaohongshu\.com\/user\/profile\/([a-zA-Z0-9_-]+)/i);
  return m ? m[1] : '';
}

function buildXhsCollectUrl(uid) {
  return uid ? `https://www.xiaohongshu.com/user/profile/${uid}?tab=collect` : XHS_EXPLORE;
}

function register({ app, ipcMain, WebContentsView, session, Menu, clipboard }, getWin) {
  let _electron = null;
  const electronMod = () => (_electron ||= require('electron'));
  const getWCV = () => WebContentsView || electronMod().WebContentsView;
  const getSession = () => session || electronMod().session;
  const getMenu = () => Menu || electronMod().Menu;
  const getClipboard = () => clipboard || electronMod().clipboard;

  const prefsFile = () => path.join(app.getPath('userData'), 'browser-prefs.json');
  function readPrefs() {
    try { return JSON.parse(fs.readFileSync(prefsFile(), 'utf8')) || {}; } catch { return {}; }
  }
  function writePrefs(patch) {
    try {
      const next = Object.assign(readPrefs(), patch || {});
      fs.mkdirSync(path.dirname(prefsFile()), { recursive: true });
      fs.writeFileSync(prefsFile(), JSON.stringify(next, null, 2));
    } catch { /* 忽略 */ }
  }

  let browserSession = null;
  let tabs = [];
  let activeTabId = null;
  let seq = 0;
  let topOffset = 78; // 36px Chrome 标签栏 + 42px 地址导航栏
  let visible = false;
  let attachedWin = null;
  let mountedView = null;
  let resizeBoundWin = null;
  let laserState = { active: false, color: '#FF0000', slotCode: '' };
  let shortcutAccels = {
    returnHome: '',
    toggleExam: 'Shift+CmdOrCtrl+E',
    toggleMindSpace: '',
    toggleBrowser: 'Shift+CmdOrCtrl+B',
    openPlayer: '',
    pdfLibrary: 'CmdOrCtrl+O',
    toggleRecord: '',
    toggleSidebar: 'Alt+CmdOrCtrl+S',
  };

  const CODE_KEY_MAP = { Equal: '=', Minus: '-', BracketLeft: '[', BracketRight: ']', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Backslash: '\\', Backquote: '`' };
  function inputToAccel(input) {
    if (!input || !input.code) return '';
    let k = null;
    if (/^Key[A-Z]$/.test(input.code)) k = input.code.slice(3);
    else if (/^Digit[0-9]$/.test(input.code)) k = input.code.slice(5);
    else if (/^Numpad[0-9]$/.test(input.code)) k = input.code.slice(6);
    else if (/^F([1-9]|1[0-2])$/.test(input.code)) k = input.code;
    else k = CODE_KEY_MAP[input.code] || null;
    if (!k) return '';
    const isMac = process.platform === 'darwin';
    const mod = isMac ? !!input.meta : !!input.control;
    const ctrl = isMac ? !!input.control : false;
    if (!mod && !ctrl && !input.alt && !/^F\d/.test(k)) return '';
    return (ctrl ? 'Control+' : '') + (input.alt ? 'Alt+' : '') + (input.shift ? 'Shift+' : '') + (mod ? 'CmdOrCtrl+' : '') + k;
  }

  function matchBrowserSwitchShortcut(input) {
    const accel = inputToAccel(input);
    if (!accel) return '';
    for (const [id, target] of Object.entries(shortcutAccels)) {
      if (target && target === accel) return id;
    }
    return '';
  }

  function setShortcuts(map) {
    if (!map || typeof map !== 'object') return;
    shortcutAccels = Object.assign({}, shortcutAccels, map);
  }

  function buildBrowserLaserScript(active, color) {
    const safeColor = JSON.stringify(String(color || '#FF0000'));
    if (!active) {
      return `(() => {
        if (window.__npLaserCtrl && typeof window.__npLaserCtrl.destroy === 'function') {
          window.__npLaserCtrl.destroy();
          delete window.__npLaserCtrl;
        }
        const el = document.getElementById('__np_laser_overlay');
        if (el) el.remove();
      })()`;
    }
    return `(() => {
      const COLOR = ${safeColor};
      if (window.__npLaserCtrl && typeof window.__npLaserCtrl.setColor === 'function') {
        window.__npLaserCtrl.setColor(COLOR);
        return;
      }
      const root = document.createElement('div');
      root.id = '__np_laser_overlay';
      root.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;z-index:2147483647;cursor:none;touch-action:none;background:transparent;user-select:none;-webkit-user-select:none;';
      const cv = document.createElement('canvas');
      cv.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;display:block;';
      root.appendChild(cv);
      (document.documentElement || document.body).appendChild(root);
      const ctx = cv.getContext('2d');
      let color = COLOR, down = false, raf = 0, cur = null, dpr = 1, pts = [];
      const LIFE = 450;
      const rgb = () => {
        const h = String(color || '#FF0000').replace('#', '').slice(0, 6);
        return [0, 2, 4].map((n) => parseInt(h.slice(n, n + 2), 16) || 0);
      };
      const resize = () => {
        dpr = window.devicePixelRatio || 1;
        cv.width = Math.round(window.innerWidth * dpr);
        cv.height = Math.round(window.innerHeight * dpr);
      };
      resize();
      const kick = () => { if (!raf) raf = requestAnimationFrame(frame); };
      const tailPath = (list) => {
        ctx.beginPath();
        ctx.moveTo(list[0].x, list[0].y);
        for (let i = 1; i < list.length - 1; i++) {
          const mx = (list[i].x + list[i + 1].x) / 2, my = (list[i].y + list[i + 1].y) / 2;
          ctx.quadraticCurveTo(list[i].x, list[i].y, mx, my);
        }
        const l = list[list.length - 1];
        ctx.lineTo(l.x, l.y);
      };
      function frame() {
        raf = 0;
        const now = performance.now();
        pts = pts.filter((p) => now - p.t < LIFE);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        const [r, g, b] = rgb();
        if (pts.length > 1) {
          const passes = [[0, 2.5, 0.28], [0.45, 4, 0.55], [0.75, 5.5, 0.95]];
          for (const [from, w, al] of passes) {
            const list = pts.filter((p) => (now - p.t) / LIFE <= 1 - from);
            if (list.length < 2) continue;
            ctx.save();
            if (al > 0.9) { ctx.shadowColor = 'rgba(' + r + ',' + g + ',' + b + ',0.8)'; ctx.shadowBlur = 10; }
            ctx.strokeStyle = 'rgba(' + r + ',' + g + ',' + b + ',' + al + ')';
            ctx.lineWidth = w;
            tailPath(list);
            ctx.stroke();
            ctx.restore();
          }
        }
        if (cur) {
          ctx.save();
          ctx.shadowColor = 'rgba(' + r + ',' + g + ',' + b + ',0.95)';
          ctx.shadowBlur = 16;
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.arc(cur.x, cur.y, down ? 6.5 : 5.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
          ctx.fillStyle = 'rgba(255,225,225,0.95)';
          ctx.beginPath();
          ctx.arc(cur.x, cur.y, 2, 0, Math.PI * 2);
          ctx.fill();
        }
        if (pts.length) kick();
      }
      const evName = 'onpointerrawupdate' in window ? 'pointerrawupdate' : 'pointermove';
      const onMove = (e) => {
        const evs = e.getCoalescedEvents && e.getCoalescedEvents().length ? e.getCoalescedEvents() : [e];
        const now = performance.now();
        if (down) for (const ev of evs) pts.push({ x: ev.clientX, y: ev.clientY, t: now });
        const last = evs[evs.length - 1];
        cur = { x: last.clientX, y: last.clientY };
        kick();
      };
      const onDown = (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (e.button !== 0) return;
        down = true;
        cur = { x: e.clientX, y: e.clientY };
        pts.push({ x: e.clientX, y: e.clientY, t: performance.now() });
        try { root.setPointerCapture(e.pointerId); } catch {}
        kick();
      };
      const onUp = (e) => {
        down = false;
        try { if (root.hasPointerCapture(e.pointerId)) root.releasePointerCapture(e.pointerId); } catch {}
        kick();
      };
      const onLeave = () => { cur = null; kick(); };
      const block = (e) => { e.preventDefault(); e.stopPropagation(); };
      root.addEventListener(evName, onMove);
      root.addEventListener('pointerdown', onDown);
      root.addEventListener('pointerup', onUp);
      root.addEventListener('pointercancel', onUp);
      root.addEventListener('pointerleave', onLeave);
      root.addEventListener('click', block);
      root.addEventListener('dblclick', block);
      root.addEventListener('contextmenu', block);
      window.addEventListener('resize', resize);
      window.__npLaserCtrl = {
        setColor(c) { color = c || '#FF0000'; kick(); },
        destroy() {
          if (raf) cancelAnimationFrame(raf);
          window.removeEventListener('resize', resize);
          root.remove();
        },
      };
    })()`;
  }

  function applyLaserToTab(tab, active, color) {
    if (!tab || !tab.view || !tab.view.webContents || tab.view.webContents.isDestroyed()) return;
    const wc = tab.view.webContents;
    wc.executeJavaScript(buildBrowserLaserScript(active, color)).catch(() => {});
  }

  function syncLaserToTabs() {
    const active = getActiveTab();
    for (const t of tabs) {
      const shouldOn = !!(visible && laserState.active && active && t.id === active.id);
      applyLaserToTab(t, shouldOn, laserState.color);
    }
  }

  function notifyHostLaserOff() {
    const win = getWin();
    if (win && !win.isDestroyed()) {
      try { win.webContents.send('browser:laserOff'); } catch { /* 忽略 */ }
    }
  }

  function setLaser(opts = {}) {
    laserState = {
      active: !!opts.active,
      color: typeof opts.color === 'string' && opts.color ? opts.color : laserState.color,
      slotCode: typeof opts.slotCode === 'string' ? opts.slotCode : laserState.slotCode,
    };
    syncLaserToTabs();
    return { active: laserState.active };
  }

  function ensureSession() {
    if (browserSession) return browserSession;
    const ses = getSession().fromPartition(PARTITION);
    ses.setUserAgent(DESKTOP_UA, 'zh-CN,zh;q=0.9,en;q=0.8');
    ses.webRequest.onBeforeSendHeaders((details, callback) => {
      const headers = Object.assign({}, details.requestHeaders);
      if (!headers['Accept-Language'] && !headers['accept-language']) {
        headers['Accept-Language'] = 'zh-CN,zh;q=0.9,en;q=0.8';
      }
      callback({ requestHeaders: headers });
    });
    ses.setPermissionRequestHandler((_wc, perm, cb) => {
      cb(perm === 'fullscreen' || perm === 'clipboard-sanitized-write');
    });
    browserSession = ses;
    return ses;
  }

  function getActiveTab() {
    return tabs.find((t) => t.id === activeTabId) || null;
  }

  function snapshotTabs() {
    return tabs.map((t) => ({
      id: t.id,
      title: t.title || (t.url ? t.url.replace(/^https?:\/\//i, '').slice(0, 32) : '新标签页'),
      url: t.url || '',
      favicon: t.favicon || '',
      loading: !!t.loading,
      active: t.id === activeTabId,
    }));
  }

  function emitState() {
    const win = getWin();
    if (!win || win.isDestroyed()) return;
    const active = getActiveTab();
    const wc = active && active.view && !active.view.webContents.isDestroyed() ? active.view.webContents : null;
    if (active && wc) {
      active.url = wc.getURL() || active.url || '';
      active.title = wc.getTitle() || active.title || '新标签页';
      active.loading = wc.isLoading();
      active.canGoBack = wc.navigationHistory ? wc.navigationHistory.canGoBack() : wc.canGoBack();
      active.canGoForward = wc.navigationHistory ? wc.navigationHistory.canGoForward() : wc.canGoForward();
      active.zoom = Number(wc.getZoomFactor?.() || 1);
    }
    win.webContents.send('browser:state', {
      open: visible,
      activeTabId: active ? active.id : null,
      tabs: snapshotTabs(),
      url: active ? active.url : '',
      title: active ? active.title : '',
      loading: active ? !!active.loading : false,
      canGoBack: active ? !!active.canGoBack : false,
      canGoForward: active ? !!active.canGoForward : false,
      zoom: active ? (active.zoom || 1) : 1,
    });
  }

  function layoutMountedView() {
    const win = attachedWin || getWin();
    if (!win || win.isDestroyed() || !mountedView || !visible) return;
    const [cw, ch] = win.getContentSize();
    const y = Math.max(0, Math.min(ch, Math.round(topOffset)));
    mountedView.setBounds({ x: 0, y, width: Math.max(1, cw), height: Math.max(1, ch - y) });
  }

  function unmountCurrentView() {
    const win = attachedWin || getWin();
    if (win && !win.isDestroyed() && mountedView) {
      try { win.contentView.removeChildView(mountedView); } catch { /* 忽略 */ }
    }
    mountedView = null;
  }

  function mountActiveView() {
    const win = getWin();
    if (!win || win.isDestroyed()) return;
    attachedWin = win;
    bindResize(win);
    if (!visible) {
      unmountCurrentView();
      return;
    }
    const active = getActiveTab();
    if (!active || !active.view || active.view.webContents.isDestroyed()) {
      unmountCurrentView();
      return;
    }
    if (mountedView && mountedView !== active.view) {
      unmountCurrentView();
    }
    if (mountedView !== active.view) {
      try { win.contentView.addChildView(active.view); } catch { /* 忽略 */ }
      mountedView = active.view;
    }
    layoutMountedView();
    syncLaserToTabs();
  }

  function bindResize(win) {
    if (!win || resizeBoundWin === win) return;
    resizeBoundWin = win;
    const onResize = () => layoutMountedView();
    win.on('resize', onResize);
    win.on('enter-full-screen', onResize);
    win.on('leave-full-screen', onResize);
    win.on('closed', () => {
      if (resizeBoundWin === win) resizeBoundWin = null;
      destroyAllTabs();
    });
  }

  function hideBrowser() {
    visible = false;
    if (laserState.active) {
      laserState.active = false;
      for (const t of tabs) applyLaserToTab(t, false, laserState.color);
    }
    unmountCurrentView();
    const win = getWin();
    if (win && !win.isDestroyed()) {
      try { win.webContents.focus(); } catch { /* 忽略 */ }
    }
    emitState();
    return { open: false };
  }

  function destroyAllTabs() {
    visible = false;
    unmountCurrentView();
    for (const t of tabs) {
      if (t.view && t.view.webContents && !t.view.webContents.isDestroyed()) {
        try { t.view.webContents.destroy(); } catch { /* 忽略 */ }
      }
    }
    tabs = [];
    activeTabId = null;
    attachedWin = null;
    emitState();
  }

  function stepZoom(mode) {
    const active = getActiveTab();
    if (!active || !active.view || active.view.webContents.isDestroyed()) return;
    const wc = active.view.webContents;
    const cur = Number(wc.getZoomFactor() || 1);
    let next = 1;
    if (mode === 'in') next = Math.min(2.5, Math.round((cur + 0.15) * 100) / 100);
    else if (mode === 'out') next = Math.max(0.5, Math.round((cur - 0.15) * 100) / 100);
    else next = 1;
    wc.setZoomFactor(next);
    active.zoom = next;
    emitState();
  }

  function switchTabByOffset(delta) {
    if (tabs.length <= 1) return;
    const idx = tabs.findIndex((t) => t.id === activeTabId);
    if (idx < 0) return;
    const nextIdx = (idx + delta + tabs.length) % tabs.length;
    switchTab(tabs[nextIdx].id);
  }

  function switchTab(id) {
    const target = tabs.find((t) => t.id === id);
    if (!target) return false;
    activeTabId = target.id;
    mountActiveView();
    emitState();
    return true;
  }

  function closeTab(id) {
    const idx = tabs.findIndex((t) => t.id === id);
    if (idx < 0) return { open: visible };
    const [removed] = tabs.splice(idx, 1);
    if (mountedView === removed.view) unmountCurrentView();
    if (removed.view && removed.view.webContents && !removed.view.webContents.isDestroyed()) {
      try { removed.view.webContents.destroy(); } catch { /* 忽略 */ }
    }
    if (!tabs.length) {
      activeTabId = null;
      return hideBrowser();
    }
    if (activeTabId === removed.id) {
      const next = tabs[Math.min(idx, tabs.length - 1)];
      activeTabId = next.id;
    }
    mountActiveView();
    emitState();
    return { open: visible };
  }

  async function tryAutoNavigateXhsCollect(tab) {
    if (!tab || !tab.view || tab.view.webContents.isDestroyed()) return;
    const wc = tab.view.webContents;
    const url = wc.getURL() || '';
    const uid = extractXhsProfileId(url);
    if (uid) {
      writePrefs({ xhsProfileId: uid, xhsCollectUrl: buildXhsCollectUrl(uid) });
      if (tab.pendingXhsCollect) {
        tab.pendingXhsCollect = false;
        if (!/[?&]tab=collect(?:&|$)/i.test(url)) {
          wc.loadURL(buildXhsCollectUrl(uid)).catch(() => {});
        } else {
          // 兜底点击页面内的「收藏」标签确保切换成功
          wc.executeJavaScript(`(() => {
            const el = [...document.querySelectorAll('[class*="sub-tab"], [role="tab"], span, div')].find(n => n.childElementCount === 0 && (n.textContent || '').trim() === '收藏');
            if (el) el.click();
          })()`).catch(() => {});
        }
      }
      return;
    }
    if (!tab.pendingXhsCollect || !/xiaohongshu\.com/i.test(url)) return;
    try {
      const found = await wc.executeJavaScript(`(() => {
        const a = document.querySelector('a[href*="/user/profile/"]');
        if (a && a.href) return a.href;
        const navs = [...document.querySelectorAll('a, li, div')];
        for (const el of navs) {
          if (el.tagName === 'A' && /\\/user\\/profile\\//.test(el.getAttribute('href') || '')) return el.href;
        }
        return '';
      })()`);
      const foundUid = extractXhsProfileId(found);
      if (foundUid) {
        const collectUrl = buildXhsCollectUrl(foundUid);
        writePrefs({ xhsProfileId: foundUid, xhsCollectUrl: collectUrl });
        tab.pendingXhsCollect = false;
        wc.loadURL(collectUrl).catch(() => {});
      }
    } catch { /* 忽略 */ }
  }

  function createTab(rawUrl, { activate = true, focusUrl = false, pendingXhsCollect = false } = {}) {
    const win = getWin();
    if (!win || win.isDestroyed()) return null;
    const ses = ensureSession();
    const WCV = getWCV();
    const v = new WCV({
      webPreferences: {
        session: ses,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        spellcheck: false,
        plugins: true,
      },
    });
    v.setBackgroundColor('#FFFFFF');
    const wc = v.webContents;
    wc.setUserAgent(DESKTOP_UA);

    const tab = {
      id: 'tab-' + (++seq),
      view: v,
      url: normalizeInputUrl(rawUrl || DEFAULT_HOME),
      title: '加载中…',
      favicon: '',
      loading: true,
      canGoBack: false,
      canGoForward: false,
      zoom: 1,
      pendingXhsCollect: !!pendingXhsCollect,
    };

    // 还原真实 Chrome：新窗口/新标签链接（小红书帖子、百度结果、官媒文章）直接开新标签页
    wc.setWindowOpenHandler(({ url }) => {
      if (url && /^https?:\/\//i.test(url)) {
        createTab(url, { activate: true });
      }
      return { action: 'deny' };
    });

    wc.on('context-menu', (_e, params) => {
      if (laserState.active) {
        laserState.active = false;
        syncLaserToTabs();
        notifyHostLaserOff();
        return;
      }
      const items = [];
      if (params.selectionText && params.selectionText.trim()) {
        items.push({ label: '复制', role: 'copy' });
      }
      if (params.isEditable) {
        items.push({ label: '剪切', role: 'cut' }, { label: '粘贴', role: 'paste' }, { label: '全选', role: 'selectAll' });
      }
      if (params.mediaType === 'image' && params.srcURL) {
        items.push({ label: '复制图片', click: () => wc.copyImageAt(params.x, params.y) });
      }
      if (params.linkURL) {
        items.push(
          { label: '在新标签页中打开链接', click: () => createTab(params.linkURL, { activate: true }) },
          { label: '在当前页打开链接', click: () => wc.loadURL(params.linkURL).catch(() => {}) },
          { label: '复制链接地址', click: () => { try { getClipboard().writeText(params.linkURL); } catch { /* 忽略 */ } } }
        );
      }
      if (items.length) items.push({ type: 'separator' });
      items.push(
        { label: '后退', enabled: wc.navigationHistory ? wc.navigationHistory.canGoBack() : wc.canGoBack(), click: () => wc.goBack() },
        { label: '前进', enabled: wc.navigationHistory ? wc.navigationHistory.canGoForward() : wc.canGoForward(), click: () => wc.goForward() },
        { label: '重新加载', click: () => wc.reload() }
      );
      getMenu().buildFromTemplate(items).popup({ window: win });
    });

    wc.on('before-input-event', (event, input) => {
      if (input.type !== 'keyDown') return;
      if (laserState.active) {
        if (input.key === 'Escape' && !input.meta && !input.control && !input.alt) {
          event.preventDefault();
          laserState.active = false;
          syncLaserToTabs();
          notifyHostLaserOff();
          return;
        }
        if (laserState.slotCode && input.code === laserState.slotCode && !input.meta && !input.control && !input.alt && !input.shift) {
          event.preventDefault();
          laserState.active = false;
          syncLaserToTabs();
          notifyHostLaserOff();
          return;
        }
      }
      if (input.key === 'Escape' && !input.meta && !input.control && !input.alt) {
        event.preventDefault();
        hideBrowser();
        return;
      }
      // 优先转发全界面切换组合快捷键（考场场景、思维导图、视频、PDF、侧边栏、浏览器等）给主窗口
      const switchId = matchBrowserSwitchShortcut(input);
      if (switchId) {
        event.preventDefault();
        if (switchId === 'toggleBrowser') {
          hideBrowser();
        } else if (win && !win.isDestroyed()) {
          win.webContents.focus();
          win.webContents.send('menu', switchId);
        }
        return;
      }
      if (input.control && input.code === 'Tab') {
        event.preventDefault();
        switchTabByOffset(input.shift ? -1 : 1);
        return;
      }
      const mod = input.meta || input.control;
      if (!mod) return;
      if (input.code === 'KeyT' && !input.shift) {
        event.preventDefault();
        createTab(DEFAULT_HOME, { activate: true, focusUrl: true });
      } else if (input.code === 'KeyW' && !input.shift) {
        event.preventDefault();
        closeTab(tab.id);
      } else if (input.code === 'KeyL') {
        event.preventDefault();
        win.webContents.focus();
        win.webContents.send('browser:focusUrl');
      } else if (input.code === 'KeyR') {
        event.preventDefault();
        wc.reload();
      } else if (input.code === 'BracketLeft') {
        event.preventDefault();
        if (wc.navigationHistory ? wc.navigationHistory.canGoBack() : wc.canGoBack()) wc.goBack();
      } else if (input.code === 'BracketRight') {
        event.preventDefault();
        if (wc.navigationHistory ? wc.navigationHistory.canGoForward() : wc.canGoForward()) wc.goForward();
      } else if (input.code === 'Equal' || input.key === '+') {
        event.preventDefault();
        stepZoom('in');
      } else if (input.code === 'Minus' || input.key === '-') {
        event.preventDefault();
        stepZoom('out');
      } else if (input.code === 'Digit0' && !input.alt) {
        event.preventDefault();
        stepZoom('reset');
      } else if (/^Digit[1-9]$/.test(input.code) && !input.alt && !input.shift) {
        event.preventDefault();
        const n = Number(input.code.slice(5));
        const target = n === 9 ? tabs[tabs.length - 1] : tabs[n - 1];
        if (target) switchTab(target.id);
      } else if (input.shift && input.code === 'KeyB') {
        event.preventDefault();
        hideBrowser();
      }
    });

    const sync = () => {
      if (wc.isDestroyed()) return;
      tab.url = wc.getURL() || tab.url;
      const uid = extractXhsProfileId(tab.url);
      if (uid) writePrefs({ xhsProfileId: uid, xhsCollectUrl: buildXhsCollectUrl(uid) });
      tab.title = wc.getTitle() || tab.title;
      tab.loading = wc.isLoading();
      tab.canGoBack = wc.navigationHistory ? wc.navigationHistory.canGoBack() : wc.canGoBack();
      tab.canGoForward = wc.navigationHistory ? wc.navigationHistory.canGoForward() : wc.canGoForward();
      tab.zoom = Number(wc.getZoomFactor?.() || 1);
      emitState();
    };

    wc.on('did-start-loading', sync);
    wc.on('did-stop-loading', () => { sync(); tryAutoNavigateXhsCollect(tab); });
    wc.on('did-finish-load', () => { sync(); tryAutoNavigateXhsCollect(tab); if (visible && laserState.active && activeTabId === tab.id) applyLaserToTab(tab, true, laserState.color); });
    wc.on('did-navigate', () => { sync(); if (visible && laserState.active && activeTabId === tab.id) applyLaserToTab(tab, true, laserState.color); });
    wc.on('did-navigate-in-page', sync);
    wc.on('page-title-updated', (_e, title) => { tab.title = title || tab.title; emitState(); });
    wc.on('page-favicon-updated', (_e, favicons) => {
      if (Array.isArray(favicons) && favicons.length) {
        tab.favicon = favicons[0];
        emitState();
      }
    });
    wc.on('did-fail-load', (_e, code, _desc, _url, isMainFrame) => {
      if (isMainFrame && code !== -3) sync();
    });

    tabs.push(tab);
    if (activate || !activeTabId) activeTabId = tab.id;
    visible = true;
    mountActiveView();
    wc.loadURL(tab.url).catch(() => {});
    emitState();
    if (focusUrl) {
      win.webContents.focus();
      win.webContents.send('browser:focusUrl');
    }
    return tab;
  }

  function open(url, headerHeight) {
    const win = getWin();
    if (!win || win.isDestroyed()) return { open: false };
    if (Number.isFinite(headerHeight) && headerHeight >= 0) topOffset = headerHeight;
    visible = true;
    if (!tabs.length) {
      createTab(url || DEFAULT_HOME, { activate: true });
    } else {
      mountActiveView();
      if (url) {
        const active = getActiveTab();
        if (active && !active.view.webContents.isDestroyed()) {
          active.view.webContents.loadURL(normalizeInputUrl(url)).catch(() => {});
        }
      }
      emitState();
    }
    return { open: true };
  }

  function openXhsCollect() {
    const win = getWin();
    if (!win || win.isDestroyed()) return { open: false };
    visible = true;
    // 如果已打开小红书收藏页标签，直接切过去
    const existing = tabs.find((t) => /xiaohongshu\.com\/user\/profile\/[^/?#]+.*[?&]tab=collect/i.test(t.url || ''));
    if (existing) {
      switchTab(existing.id);
      return { open: true, reused: true };
    }
    const prefs = readPrefs();
    const targetUrl = prefs.xhsCollectUrl || buildXhsCollectUrl(prefs.xhsProfileId);
    createTab(targetUrl, { activate: true, pendingXhsCollect: true });
    return { open: true, url: targetUrl };
  }

  function navigate(raw) {
    const active = getActiveTab();
    if (!active || !active.view || active.view.webContents.isDestroyed()) {
      return open(raw, topOffset);
    }
    const target = normalizeInputUrl(raw);
    active.pendingXhsCollect = false;
    active.view.webContents.loadURL(target).catch(() => {});
    emitState();
    return { open: true, url: target };
  }

  function setBoundsOffset(headerHeight) {
    if (Number.isFinite(headerHeight) && headerHeight >= 0) topOffset = headerHeight;
    layoutMountedView();
    return true;
  }

  ipcMain.handle('browser:open', (_e, url, headerHeight) => open(url, headerHeight));
  ipcMain.handle('browser:close', () => hideBrowser());
  ipcMain.handle('browser:reset', (_e, url) => {
    destroyAllTabs();
    return open(url || DEFAULT_HOME, topOffset);
  });
  ipcMain.handle('browser:newTab', (_e, url, opts) => {
    const t = createTab(url || DEFAULT_HOME, Object.assign({ activate: true }, opts || {}));
    return { open: visible, id: t ? t.id : null };
  });
  ipcMain.handle('browser:switchTab', (_e, id) => switchTab(id));
  ipcMain.handle('browser:closeTab', (_e, id) => closeTab(id));
  ipcMain.handle('browser:openXhsCollect', () => openXhsCollect());
  ipcMain.handle('browser:navigate', (_e, url) => navigate(url));
  ipcMain.handle('browser:zoom', (_e, mode) => stepZoom(mode));
  ipcMain.handle('browser:back', () => {
    const active = getActiveTab();
    if (active && !active.view.webContents.isDestroyed()) active.view.webContents.goBack();
    emitState();
  });
  ipcMain.handle('browser:forward', () => {
    const active = getActiveTab();
    if (active && !active.view.webContents.isDestroyed()) active.view.webContents.goForward();
    emitState();
  });
  ipcMain.handle('browser:reload', () => {
    const active = getActiveTab();
    if (active && !active.view.webContents.isDestroyed()) {
      if (active.view.webContents.isLoading()) active.view.webContents.stop();
      else active.view.webContents.reload();
    }
    emitState();
  });
  ipcMain.handle('browser:setTop', (_e, h) => setBoundsOffset(h));
  ipcMain.handle('browser:setLaser', (_e, opts) => setLaser(opts));

  app.on('before-quit', () => destroyAllTabs());

  return {
    open,
    close: hideBrowser,
    destroyAll: destroyAllTabs,
    newTab: createTab,
    switchTab,
    closeTab,
    openXhsCollect,
    setLaser,
    setShortcuts,
    isOpen: () => visible,
    getTabCount: () => tabs.length,
  };
}

module.exports = { register, normalizeInputUrl, extractXhsProfileId, buildXhsCollectUrl };
