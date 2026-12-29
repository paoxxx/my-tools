/* 全屏 Chrome 风格多标签持久化浏览器前端控制（含小红书收藏直达 + 万能 ESC 返回思维导图） */
(function () {
  const $ = (s) => document.querySelector(s);
  const CHROME_H = 78;
  let isOpen = false;
  let onStateChange = null;
  let progressTimer = 0;
  let curState = {
    open: false,
    activeTabId: null,
    tabs: [],
    url: '',
    title: '',
    loading: false,
    canGoBack: false,
    canGoForward: false,
    zoom: 1,
  };

  function rootEl() { return $('#browser-space'); }
  function urlInput() { return $('#br-url'); }

  function measureChromeHeight() {
    const chrome = rootEl()?.querySelector('.br-chrome');
    const h = chrome ? Math.round(chrome.getBoundingClientRect().height) : 0;
    return h > 20 ? h : CHROME_H;
  }

  function updateClearBtn() {
    const inp = urlInput();
    const clearBtn = $('#br-clear');
    if (!inp || !clearBtn) return;
    clearBtn.hidden = !(document.activeElement === inp && inp.value.length > 0);
  }

  function updateSiteIcon(url) {
    const ic = $('#br-site-icon');
    if (!ic) return;
    const isHttps = /^https:\/\//i.test(String(url || ''));
    ic.className = 'ti ' + (isHttps ? 'ti-lock' : 'ti-search') + ' br-site-icon';
  }

  function updateProgress(loading) {
    const bar = $('#br-progress');
    if (!bar) return;
    clearTimeout(progressTimer);
    if (loading) {
      bar.classList.remove('done');
      bar.classList.add('loading');
    } else if (bar.classList.contains('loading')) {
      bar.classList.remove('loading');
      bar.classList.add('done');
      progressTimer = setTimeout(() => { bar.classList.remove('done'); }, 240);
    }
  }

  function renderTabs(tabs) {
    const list = $('#br-tabs');
    if (!list) return;
    const items = Array.isArray(tabs) ? tabs : [];
    list.replaceChildren();
    for (const t of items) {
      const tabEl = document.createElement('div');
      tabEl.className = 'br-tab' + (t.active ? ' active' : '');
      tabEl.setAttribute('role', 'tab');
      tabEl.setAttribute('aria-selected', t.active ? 'true' : 'false');
      tabEl.dataset.tabId = t.id;
      tabEl.title = t.title || t.url || '新标签页';

      const ico = document.createElement('span');
      ico.className = 'br-tab-ico' + (t.loading ? ' spinning' : '');
      if (t.loading) {
        ico.innerHTML = '<i class="ti ti-loader-2"></i>';
      } else if (t.favicon) {
        const img = document.createElement('img');
        img.src = t.favicon;
        img.alt = '';
        img.onerror = () => { ico.innerHTML = '<i class="ti ti-world"></i>'; };
        ico.appendChild(img);
      } else {
        ico.innerHTML = '<i class="ti ti-world"></i>';
      }

      const title = document.createElement('span');
      title.className = 'br-tab-title';
      title.textContent = t.title || '新标签页';

      const closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'br-tab-close';
      closeBtn.title = '关闭标签页（⌘W）';
      closeBtn.setAttribute('aria-label', '关闭标签页');
      closeBtn.innerHTML = '<i class="ti ti-x"></i>';
      closeBtn.onclick = (e) => {
        e.stopPropagation();
        window.api?.browserCloseTab?.(t.id);
      };

      tabEl.onclick = () => {
        if (!t.active) window.api?.browserSwitchTab?.(t.id);
      };
      tabEl.onauxclick = (e) => {
        if (e.button === 1) {
          e.preventDefault();
          window.api?.browserCloseTab?.(t.id);
        }
      };

      tabEl.append(ico, title, closeBtn);
      list.appendChild(tabEl);
    }
    const activeEl = list.querySelector('.br-tab.active');
    if (activeEl) activeEl.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  function applyState(st) {
    curState = Object.assign({
      open: false,
      activeTabId: null,
      tabs: [],
      url: '',
      title: '',
      loading: false,
      canGoBack: false,
      canGoForward: false,
      zoom: 1,
    }, st || {});
    const wasOpen = isOpen;
    isOpen = !!curState.open;
    const root = rootEl();
    if (root) root.hidden = !isOpen;
    document.body.classList.toggle('browser-open', isOpen);
    renderTabs(curState.tabs);

    const backBtn = $('#br-back');
    const fwdBtn = $('#br-fwd');
    const reloadBtn = $('#br-reload');
    const zoomBtn = $('#br-zoom');
    const inp = urlInput();
    if (backBtn) backBtn.disabled = !curState.canGoBack;
    if (fwdBtn) fwdBtn.disabled = !curState.canGoForward;
    if (reloadBtn) {
      reloadBtn.innerHTML = `<i class="ti ${curState.loading ? 'ti-x' : 'ti-refresh'}"></i>`;
      reloadBtn.title = curState.loading ? '停止加载' : '刷新（⌘R）';
    }
    if (zoomBtn) {
      const pct = Math.round((curState.zoom || 1) * 100);
      zoomBtn.textContent = pct + '%';
      zoomBtn.hidden = pct === 100;
    }
    updateProgress(!!curState.loading);
    updateSiteIcon(curState.url);
    if (inp && document.activeElement !== inp) {
      inp.value = curState.url || '';
    }
    updateClearBtn();
    if (wasOpen !== isOpen && typeof onStateChange === 'function') {
      onStateChange(isOpen);
    }
  }

  async function open(url) {
    if (!window.api?.browserOpen) {
      window.App?.toast?.('请重启桌面版以使用内置浏览器');
      return false;
    }
    const root = rootEl();
    if (root) root.hidden = false;
    document.body.classList.add('browser-open');
    await window.api.browserOpen(url || '', measureChromeHeight());
    isOpen = true;
    if (typeof onStateChange === 'function') onStateChange(true);
    return true;
  }

  async function close() {
    if (!isOpen && rootEl()?.hidden) return;
    isOpen = false;
    const root = rootEl();
    if (root) root.hidden = true;
    document.body.classList.remove('browser-open');
    updateProgress(false);
    if (window.api?.browserClose) await window.api.browserClose();
    if (typeof onStateChange === 'function') onStateChange(false);
  }

  async function newTab(url, opts) {
    if (!window.api?.browserNewTab) return;
    if (!isOpen) await open();
    await window.api.browserNewTab(url || '', opts || {});
  }

  async function switchTab(id) {
    if (!window.api?.browserSwitchTab) return;
    await window.api.browserSwitchTab(id);
  }

  async function closeTab(id) {
    if (!window.api?.browserCloseTab) return;
    await window.api.browserCloseTab(id);
  }

  async function openXhsCollect() {
    if (!window.api?.browserOpenXhsCollect) return;
    if (!isOpen) {
      const root = rootEl();
      if (root) root.hidden = false;
      document.body.classList.add('browser-open');
      if (window.api.browserSetTop) await window.api.browserSetTop(measureChromeHeight());
    }
    await window.api.browserOpenXhsCollect();
  }

  async function navigate(raw) {
    if (!window.api?.browserNavigate) return;
    await window.api.browserNavigate(raw);
  }

  function zoom(action) {
    if (window.api?.browserZoom) window.api.browserZoom(action);
  }

  function init(opts) {
    onStateChange = opts && typeof opts.onStateChange === 'function' ? opts.onStateChange : null;
    const backBtn = $('#br-back');
    const fwdBtn = $('#br-fwd');
    const reloadBtn = $('#br-reload');
    const newTabBtn = $('#br-newtab');
    const xhsBtn = $('#br-xhs');
    const clearBtn = $('#br-clear');
    const zoomBtn = $('#br-zoom');
    const inp = urlInput();

    if (backBtn) backBtn.onclick = () => window.api?.browserBack?.();
    if (fwdBtn) fwdBtn.onclick = () => window.api?.browserForward?.();
    if (reloadBtn) reloadBtn.onclick = () => window.api?.browserReload?.();
    if (newTabBtn) newTabBtn.onclick = () => newTab('', { focusUrl: true });
    if (xhsBtn) xhsBtn.onclick = () => openXhsCollect();
    if (zoomBtn) zoomBtn.onclick = () => zoom('reset');
    if (clearBtn) {
      clearBtn.onmousedown = (e) => e.preventDefault();
      clearBtn.onclick = () => {
        if (!inp) return;
        inp.value = '';
        inp.focus();
        updateClearBtn();
      };
    }

    if (inp) {
      inp.addEventListener('focus', () => { inp.select(); updateClearBtn(); });
      inp.addEventListener('blur', () => {
        if (!inp.value.trim() && curState.url) inp.value = curState.url;
        updateClearBtn();
      });
      inp.addEventListener('input', updateClearBtn);
      inp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          const val = inp.value.trim();
          inp.blur();
          navigate(val);
        } else if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          inp.blur();
          close();
        }
      });
    }

    if (window.api?.onBrowserState) {
      window.api.onBrowserState((st) => applyState(st));
    }
    if (window.api?.onBrowserFocusUrl) {
      window.api.onBrowserFocusUrl(() => {
        const el = urlInput();
        if (el) { el.focus(); el.select(); updateClearBtn(); }
      });
    }
  }

  window.IncognitoBrowser = {
    init,
    open,
    close,
    newTab,
    switchTab,
    closeTab,
    openXhsCollect,
    navigate,
    zoom,
    getState: () => curState,
    active: () => isOpen,
    handleEscape: () => {
      if (!isOpen) return false;
      close();
      return true;
    },
  };
})();
