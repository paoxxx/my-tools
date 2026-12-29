/* NotePro-Next 伴生控制器前端逻辑：20 自定义快捷槽 | 3 固定槽 + 调整按钮 + 杂项 + 导图/书写上下文属性栏 */
(function () {
  const $ = (s) => document.querySelector(s);
  const api = window.ctrlApi;
  const isDocked = document.body.classList.contains('docked-controller');
  let state = null;
  let connected = false;
  let panelMode = null; // null | 'manage' | 'more' | 'export' | 'keys' | 'color' | 'skins' | 'fonts'
  let colorCtx = null;
  let recordingKeyId = null;
  let recordingSlotIdx = -1;
  let draggedToolId = null;
  let draggedPresetId = null;
  let draggedVpToolId = null;
  let toolCtxMenu = null;
  let toastTimer = null;
  let resizing = false;

  const VP_TOOL_DEFS = {
    arrow: { id: 'arrow', icon: 'ti-arrow-up-right', tip: '箭头（拖动换位）' },
    pen: { id: 'pen', icon: 'ti-pencil', tip: '画笔（拖动换位）' },
    hand: { id: 'hand', icon: 'ti-hand-finger', tip: '手型拖动（拖动换位）' },
    rect: { id: 'rect', icon: 'ti-rectangle', tip: '矩形框（拖动换位）' },
    circle: { id: 'circle', icon: 'ti-oval', tip: '圆形 / 椭圆（拖动换位）' },
    text: { id: 'text', icon: 'ti-letter-t', tip: '文字批注（拖动换位）' },
  };
  const DEFAULT_VP_ORDER = ['arrow', 'pen', 'hand', 'rect', 'circle', 'text'];

  function measureNaturalHeight() {
    const clock = $('#clockbar');
    const bar = $('#bar');
    const opt = $('#options');
    const off = $('#offline');
    const panel = $('#panel');
    let h = 26; // #shell 上下 padding (12) + 边框 (2) + 外边距 (12)
    if (clock && !clock.hidden) h += Math.ceil(clock.getBoundingClientRect().height) + 5;
    if (bar) h += Math.ceil(bar.getBoundingClientRect().height);
    if (opt) h += Math.ceil(opt.getBoundingClientRect().height);
    if (off && !off.hidden) h += Math.ceil(off.getBoundingClientRect().height);
    if (panel && !panel.hidden) {
      h += Math.min(490, Math.ceil(panel.scrollHeight)) + 8;
    }
    return h;
  }

  /* ---------- 顶部上下双数字时钟：上系统时间 / 短横线 / 下讲课正计时器（静默冒号、单按钮开始/重置） ---------- */
  const clockNowEl = $('#clock-now');
  const clockElapsedEl = $('#clock-elapsed');
  const clockActionBtn = $('#btn-clock-action');
  let timerRunning = false;
  let timerStartedAt = 0;
  let lastNowText = '';
  let lastElapsedText = '';

  function pad2(n) {
    return String(Math.floor(Math.max(0, n))).padStart(2, '0');
  }
  function formatHMS(totalSeconds) {
    const s = Math.max(0, Math.floor(totalSeconds));
    const hrs = Math.floor(s / 3600);
    const mins = Math.floor((s % 3600) / 60);
    const secs = s % 60;
    return `${pad2(hrs)}:${pad2(mins)}:${pad2(secs)}`;
  }
  function formatSystemNow(d = new Date()) {
    return `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
  }
  function getTimerElapsedMs() {
    return timerRunning ? Math.max(0, Date.now() - timerStartedAt) : 0;
  }
  function syncClockBarVisibility() {
    const bar = $('#clockbar');
    if (!bar) return;
    const show = !!(state && state.settings && state.settings.showClockBar);
    bar.hidden = !show;
    if (show) renderClockDisplay();
  }
  function renderClockDisplay() {
    const bar = $('#clockbar');
    if (bar && bar.hidden) return;
    if (clockNowEl) {
      const nowText = formatSystemNow(new Date());
      if (nowText !== lastNowText) {
        lastNowText = nowText;
        clockNowEl.textContent = nowText;
      }
    }
    if (clockElapsedEl) {
      const elapsedText = formatHMS(getTimerElapsedMs() / 1000);
      if (elapsedText !== lastElapsedText) {
        lastElapsedText = elapsedText;
        clockElapsedEl.textContent = elapsedText;
      }
    }
  }
  function updateClockButton() {
    if (!clockActionBtn) return;
    clockActionBtn.classList.toggle('running', timerRunning);
    clockActionBtn.setAttribute('aria-pressed', timerRunning ? 'true' : 'false');
    const tip = timerRunning ? '重置计时器' : '开始计时';
    clockActionBtn.dataset.tip = tip;
    clockActionBtn.setAttribute('aria-label', tip);
    clockActionBtn.removeAttribute('title');
    clockActionBtn.innerHTML = `<i class="ti ${timerRunning ? 'ti-rotate' : 'ti-player-play'}"></i>`;
  }
  function handleClockAction() {
    if (timerRunning) {
      timerRunning = false;
      timerStartedAt = 0;
    } else {
      timerStartedAt = Date.now();
      timerRunning = true;
    }
    updateClockButton();
    renderClockDisplay();
  }
  if (clockActionBtn) clockActionBtn.onclick = handleClockAction;
  updateClockButton();
  renderClockDisplay();
  setInterval(renderClockDisplay, 200);

  function updatePinButton(pinned) {
    const btn = $('#btn-pin');
    if (!btn) return;
    const on = !!pinned;
    btn.classList.toggle('on', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    const tipText = on ? '已强制置顶（点击切回同层联动）' : '同层联动中（点击强制置顶）';
    btn.dataset.tip = tipText;
    btn.removeAttribute('title');
    btn.innerHTML = `<i class="ti ${on ? 'ti-pinned' : 'ti-pinned-off'}"></i>`;
  }

  const ANNO_MODES = [
    ['line', 'ti-underline', '直线'],
    ['wave', 'ti-wave-sine', '波浪线'],
    ['dot', null, '着重号'],
    ['circle', 'ti-oval', '画圈'],
    ['rect', 'ti-rectangle', '方框'],
    ['arrow', 'ti-arrow-up-right', '箭头'],
    ['text', 'ti-letter-t', '文字'],
  ];
  const SKETCH_MODES = [
    ['arrow', 'ti-arrow-curve-right', '箭头'],
    ['brace', 'ti-braces', '大括号'],
    ['ellipse', 'ti-oval', '椭圆'],
    ['asterisk', 'ti-asterisk', '星号'],
    ['triangle', 'ti-triangle', '三角'],
    ['emphasis', 'ti-sparkles', '重点符'],
  ];
  const MIND_NODE_COLORS = [
    { name: '默认', bg: '', color: '' },
    { name: '亮黄', bg: '#FFF3A8', color: '#1A1A1A' },
    { name: '柔红', bg: '#FFE2E5', color: '#B5172D' },
    { name: '晴蓝', bg: '#E1F0FF', color: '#1748A8' },
    { name: '浅绿', bg: '#E3F7E8', color: '#1B6B38' },
  ];

  function hexA(c, a) {
    c = String(c || '#FFFF00').slice(0, 7);
    if (a == null || a >= 1) return c.toUpperCase();
    return (c + Math.round(a * 255).toString(16).padStart(2, '0')).toUpperCase();
  }
  function parseColorText(raw) {
    const s = String(raw || '').trim();
    const hm = s.match(/^#?([0-9a-fA-F]{6})$/);
    if (hm) return '#' + hm[1].toUpperCase();
    const rm = s.match(/^(?:rgb\s*\()?\s*(\d{1,3})\s*[,\s]\s*(\d{1,3})\s*[,\s]\s*(\d{1,3})\s*\)?$/i);
    if (rm) {
      const clamp = (n) => Math.max(0, Math.min(255, Number(n)));
      return '#' + [rm[1], rm[2], rm[3]].map((n) => clamp(n).toString(16).padStart(2, '0')).join('').toUpperCase();
    }
    return null;
  }

  function showMiniToast(msg, ms) {
    const el = $('#mini-toast');
    if (!el || !msg) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), ms || 800);
  }

  function syncWindowHeight() {
    if (resizing) return;
    requestAnimationFrame(() => {
      if (resizing) return;
      const h = measureNaturalHeight();
      if (isDocked && !document.body.classList.contains('upper-collapsed')) {
        if (window.__npDockHost) {
          window.__npDockHost.setTempHeight(panelMode ? h : null);
        }
        return;
      }
      api.setHeight(h, { panelOpen: !!panelMode });
    });
  }
  window.__npCtrlHooks = {
    isModalOpen: () => !!(toolCtxMenu || panelMode || recordingSlotIdx >= 0 || recordingKeyId || state?.examTimer?.editing),
    measureNaturalHeight,
  };

  function closeToolCtxMenu() {
    if (toolCtxMenu) {
      toolCtxMenu.remove();
      toolCtxMenu = null;
    }
  }

  function openToolCtxMenu(e, t, zone) {
    e.preventDefault();
    e.stopPropagation();
    hideFastTip();
    closeToolCtxMenu();
    if (!state || !t) return;
    const fixedTools = Array.isArray(state.fixedTools) ? state.fixedTools : [];
    const fixedCap = Number(state.fixedSlots) || 3;
    const shortcutCap = (state.keySlots || []).length || 20;
    const canMoveOther = zone === 'shortcut' ? (fixedTools.length < fixedCap) : ((state.tools || []).length < shortcutCap);
    const lapCount = Number(state.examTimer?.lapCount) || 0;
    const showCopyLapsItem = (t.action === 'timerLap' || t.action === 'timerCopyLaps') && lapCount > 0;

    const menu = document.createElement('div');
    menu.className = 'tool-ctx-menu';
    menu.setAttribute('role', 'menu');
    menu.dataset.tid = t.id;
    menu.innerHTML = `
      <div class="tcm-head"><i class="ti ${t.icon}"></i><span>${t.name}</span></div>
      ${showCopyLapsItem ? `<button type="button" class="tcm-item" data-act="copyLaps" role="menuitem"><i class="ti ti-copy"></i><span>复制分段计时纯文字（${lapCount}段）</span></button>` : ''}
      <button type="button" class="tcm-item" data-act="remove" role="menuitem"><i class="ti ti-arrow-bar-down"></i><span>下移至待选工具仓库</span></button>
      ${canMoveOther ? `<button type="button" class="tcm-item" data-act="move" role="menuitem"><i class="ti ${zone === 'shortcut' ? 'ti-arrow-right' : 'ti-arrow-left'}"></i><span>${zone === 'shortcut' ? '移入右侧固定槽' : '移入左侧快捷槽'}</span></button>` : ''}
      <div class="tcm-sep"></div>
      <button type="button" class="tcm-item muted" data-act="manage" role="menuitem"><i class="ti ti-archive"></i><span>打开待选工具仓库</span></button>
    `;

    const cpLapsBtn = menu.querySelector('[data-act="copyLaps"]');
    if (cpLapsBtn) {
      cpLapsBtn.onclick = () => {
        closeToolCtxMenu();
        send({ type: 'timer:action', action: 'copyLaps', refocusMain: false });
        showMiniToast(`已复制 ${lapCount} 条分段计时，可直接 ⌘V 粘贴`, 1500);
      };
    }

    menu.querySelector('[data-act="remove"]').onclick = () => {
      closeToolCtxMenu();
      const all = [...(state.tools || []), ...fixedTools];
      const isWriting = (x) => !!(x && !x.action && x.id !== 'exam');
      if (all.length <= 1) {
        showMiniToast('工具栏至少保留一个工具', 1200);
        return;
      }
      if (isWriting(t) && all.filter(isWriting).length <= 1) {
        showMiniToast('至少保留一个书写工具', 1200);
        return;
      }
      send({ type: 'tool:remove', id: t.id });
      showMiniToast(`已移至待选工具仓库：${t.name}`, 1100);
    };
    const mvBtn = menu.querySelector('[data-act="move"]');
    if (mvBtn) {
      mvBtn.onclick = () => {
        closeToolCtxMenu();
        send({ type: 'tool:move', id: t.id, targetZone: zone === 'shortcut' ? 'fixed' : 'shortcut' });
      };
    }
    menu.querySelector('[data-act="manage"]').onclick = () => {
      closeToolCtxMenu();
      setPanel('manage');
    };

    document.body.appendChild(menu);
    toolCtxMenu = menu;
    const mw = menu.offsetWidth || 176;
    const mh = menu.offsetHeight || 110;
    const vw = window.innerWidth || 360;
    const vh = window.innerHeight || 720;
    const left = Math.max(8, Math.min(vw - mw - 8, Math.round(e.clientX)));
    const top = (e.clientY + mh + 8 <= vh)
      ? Math.max(8, Math.round(e.clientY))
      : Math.max(8, Math.round(e.clientY - mh));
    menu.style.left = left + 'px';
    menu.style.top = top + 'px';
  }

  function send(cmd) {
    return api.send(cmd);
  }

  function setPanel(mode) {
    if (panelMode === mode) panelMode = null;
    else panelMode = mode;
    recordingKeyId = null;
    recordingSlotIdx = -1;
    renderPanel();
    syncWindowHeight();
  }

  function renderTools() {
    const box = $('#tools');
    if (!box || !state) return;
    box.innerHTML = '';
    const mindActive = !!state.mindSpace?.active;
    const vpActive = !!state.videoPlayer?.active;

    const clearDropMarks = () => {
      box.querySelectorAll('.drop-before, .drop-target').forEach((x) => {
        x.classList.remove('drop-before', 'drop-target');
      });
    };

    const makeSlotKeyBtn = (slotIdx, kbd) => {
      const kb = document.createElement('button');
      kb.type = 'button';
      const isRec = recordingSlotIdx === slotIdx;
      kb.className = 'slot-key' + (isRec ? ' rec' : '') + (!isRec && !kbd ? ' none' : '');
      kb.dataset.slotIdx = String(slotIdx);
      kb.textContent = isRec ? '按键' : (kbd || '—');
      kb.title = isRec
        ? '请直接按单键（如 Q/W/E/R/A/S/D/1-9），Delete 清空，Esc 取消'
        : `快捷按键：${kbd || '未设置'} · 点击更改（支持 QWER / WASD / 数字键）`;
      kb.onclick = (e) => {
        e.stopPropagation();
        recordingKeyId = null;
        recordingSlotIdx = recordingSlotIdx === slotIdx ? -1 : slotIdx;
        renderTools();
      };
      return kb;
    };

    const makeToolBtn = (t, zone) => {
      const isBoardBtn = t.action === 'toggleMindSpace' || t.action === 'toggleBoard';
      const isVpBtn = t.action === 'openPlayer';
      const isBrBtn = t.action === 'toggleBrowser';
      const isExamBtn = t.id === 'exam';
      const isLaserBtn = t.id === 'laser';
      const isTimerStartBtn = t.action === 'timerToggleStart';
      const isTimerModeBtn = t.action === 'timerToggleMode';
      const isTimerLapBtn = t.action === 'timerLap';
      const isTimerCopyLapsBtn = t.action === 'timerCopyLaps';
      const isTimerEditBtn = t.action === 'timerEdit';
      const tm = state.examTimer || { running: false, mode: 'down', editing: false, typed: '', lapsOpen: false, lapCount: 0 };
      const brActive = !!state.browserOpen;
      const examActive = !!state.examMode;
      const boardActive = state.boardActive != null ? !!state.boardActive : (!mindActive && !vpActive && !brActive && !examActive);
      const isOn = isLaserBtn
        ? !!state.laserActive
        : (isTimerStartBtn ? !!tm.running
          : (isTimerLapBtn ? !!tm.lapsOpen
            : (isTimerEditBtn ? !!tm.editing
              : (isVpBtn ? vpActive : (isBrBtn ? brActive : (isBoardBtn ? boardActive : (isExamBtn ? examActive : (boardActive && state.tool === t.id))))))));
      const dynIcon = isTimerStartBtn
        ? (tm.running ? 'ti-player-pause' : 'ti-player-play')
        : (isTimerModeBtn ? (tm.mode === 'up' ? 'ti-stopwatch' : 'ti-hourglass-high') : t.icon);
      const dynName = isTimerStartBtn
        ? (tm.running ? '暂停计时' : '开始计时')
        : (isTimerModeBtn
          ? (tm.mode === 'up' ? '正计时（点击切换倒计时）' : '倒计时（点击切换正计时）')
          : (isTimerEditBtn && tm.editing
            ? `待输入时间 ${formatTimerTyped(tm.typed)}（数字输入，回车确定，Esc 取消）`
            : t.name));
      const b = document.createElement('button');
      b.className = 'tool'
        + (zone === 'fixed' ? ' fixed-slot' : '')
        + (isTimerEditBtn && tm.editing ? ' timer-editing' : (isOn ? ((isBoardBtn || isVpBtn || isBrBtn || isExamBtn) ? ' mind-on' : ' on') : ''))
        + (t.id === 'action-record' && (state.recState === 'recording' || state.recState === 'starting') ? ' recording' : '');
      b.dataset.zone = zone;
      b.dataset.tid = t.id;
      b.innerHTML = `<i class="ti ${dynIcon}"></i>`;
      if ((isTimerLapBtn || isTimerCopyLapsBtn) && tm.lapCount > 0) {
        const badge = document.createElement('span');
        badge.className = 'tool-badge';
        badge.textContent = String(tm.lapCount);
        b.appendChild(badge);
      }
      b.title = zone === 'fixed'
        ? `${dynName}（固定按钮 · 拖动调序，右键下移至待选仓库）`
        : `${dynName}${t.kbd ? ` (${t.kbd})` : ''} · 拖动换位，右键下移至待选仓库`;
      b.draggable = true;
      if (t.color) {
        const bar = document.createElement('span');
        bar.className = 'bar';
        bar.style.background = t.color;
        b.appendChild(bar);
      }
      if (t.id === 'laser' && t.color) {
        const ic = b.querySelector('i');
        if (ic) ic.style.color = t.color;
      }
      b.onclick = () => {
        closeToolCtxMenu();
        if (recordingSlotIdx >= 0) { recordingSlotIdx = -1; renderTools(); }
        if (panelMode && panelMode !== 'manage') setPanel(null);
        // 动作型工具（分享、外部 XMind、外置侧边栏、复制分段计时）不强制把焦点抢回主窗口；计时设置时间提前聚焦主窗以便直接打数字回车
        const refocusMain = t.action !== 'sendWechat' && t.action !== 'switchXmind' && t.action !== 'toggleSidebar' && t.action !== 'timerCopyLaps';
        send({ type: 'tool:click', id: t.id, refocusMain, refocusMainBefore: isTimerEditBtn });
        if (isTimerCopyLapsBtn) {
          showMiniToast(tm.lapCount > 0 ? `已复制 ${tm.lapCount} 条分段计时，可直接 ⌘V 粘贴` : '暂无分段计时记录', 1400);
        }
      };
      b.addEventListener('contextmenu', (e) => openToolCtxMenu(e, t, zone));
      b.addEventListener('dragstart', (e) => {
        closeToolCtxMenu();
        draggedToolId = t.id;
        b.classList.add('dragging');
        hideFastTip();
        if (e.dataTransfer) { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', t.id); }
      });
      b.addEventListener('dragover', (e) => {
        if (draggedToolId && draggedToolId !== t.id) {
          e.preventDefault();
          b.classList.add('drop-before');
        }
      });
      b.addEventListener('dragleave', () => b.classList.remove('drop-before'));
      b.addEventListener('drop', (e) => {
        e.preventDefault();
        const id = draggedToolId || (e.dataTransfer && e.dataTransfer.getData('text/plain'));
        if (id && id !== t.id) {
          send({ type: 'tool:move', id, targetZone: zone, targetId: t.id });
        }
        draggedToolId = null;
        clearDropMarks();
      });
      b.addEventListener('dragend', () => {
        draggedToolId = null;
        b.classList.remove('dragging');
        clearDropMarks();
      });
      return b;
    };

    const makeEmptySlot = (zone, kbd) => {
      const empty = document.createElement('button');
      empty.className = 'tool empty' + (zone === 'fixed' ? ' fixed-slot' : '');
      empty.dataset.zone = zone;
      empty.innerHTML = '<i class="ti ti-plus"></i>';
      empty.title = zone === 'fixed'
        ? '固定空槽位（无快捷键）· 可拖入工具或点击添加'
        : `快捷空槽位${kbd ? ` (${kbd})` : ''} · 可拖入工具或点击添加`;
      empty.onclick = () => setPanel('manage');
      empty.addEventListener('dragover', (e) => {
        if (draggedToolId) {
          e.preventDefault();
          empty.classList.add('drop-target');
        }
      });
      empty.addEventListener('dragleave', () => empty.classList.remove('drop-target'));
      empty.addEventListener('drop', (e) => {
        e.preventDefault();
        const id = draggedToolId || (e.dataTransfer && e.dataTransfer.getData('text/plain'));
        if (id) {
          send({ type: 'tool:move', id, targetZone: zone });
        }
        draggedToolId = null;
        clearDropMarks();
      });
      return empty;
    };

    // 1) 左侧：20 个带底部可自定义按键框的快捷槽位
    const slots = state.keySlots || [];
    const scTools = state.tools || [];
    for (let i = 0; i < slots.length; i++) {
      const wrap = document.createElement('div');
      wrap.className = 'tool-slot';
      const t = scTools[i];
      wrap.appendChild(t ? makeToolBtn(t, 'shortcut') : makeEmptySlot('shortcut', slots[i]));
      wrap.appendChild(makeSlotKeyBtn(i, slots[i]));
      box.appendChild(wrap);
    }

    // 2) Dock 风格竖向分割线
    const sep = document.createElement('span');
    sep.className = 'dock-sep';
    sep.setAttribute('aria-hidden', 'true');
    box.appendChild(sep);

    // 3) 右侧：3 个不含快捷键的固定槽位
    const fixedTools = Array.isArray(state.fixedTools) ? state.fixedTools : [];
    const fixedCap = Number(state.fixedSlots) || 3;
    fixedTools.forEach((t) => box.appendChild(makeToolBtn(t, 'fixed')));
    for (let i = fixedTools.length; i < fixedCap; i++) {
      box.appendChild(makeEmptySlot('fixed', ''));
    }
  }

  function makeColorRow(parent, kind, toolId, cfg) {
    const arr = (state.slots && state.slots[kind]) || [];
    arr.forEach((c, idx) => {
      const on = cfg.si === idx;
      const b = document.createElement('button');
      b.className = 'sw' + (on ? ' on' : '');
      b.style.background = c;
      b.title = on ? '再次点击改色或粘贴 RGB' : '选择颜色';
      b.onclick = () => {
        if (on) {
          colorCtx = { mode: 'slot', kind, toolId, index: idx, color: c };
          setPanel('color');
        } else {
          send({ type: 'cfg:colorSlot', kind, toolId, index: idx, refocusMain: true });
        }
      };
      parent.appendChild(b);
    });
  }

  function renderMindOptions(o) {
    const ms = state.mindSpace || {};
    const curSkin = (state.mindSkins || []).find((s) => s.id === ms.skin) || (state.mindSkins || [])[0];

    const boardBtn = document.createElement('button');
    boardBtn.className = 'mbtn';
    boardBtn.innerHTML = '<i class="ti ti-chalkboard"></i>白板';
    boardBtn.title = '切换到上课白板（批改界面）';
    boardBtn.onclick = () => send({ type: 'mind:close', refocusMain: true });
    o.appendChild(boardBtn);

    const skinBtn = document.createElement('button');
    skinBtn.className = 'mbtn';
    skinBtn.innerHTML = `${curSkin ? `<span class="strip">${curSkin.strip.slice(0, 4).map((c) => `<i style="background:${c}"></i>`).join('')}</span>` : ''}${curSkin ? curSkin.name : '皮肤'}`;
    skinBtn.title = '切换导图配色皮肤';
    skinBtn.onclick = () => setPanel('skins');
    o.appendChild(skinBtn);

    const stRight = document.createElement('button');
    stRight.className = 'mbtn' + (ms.structure !== 'balanced' ? ' on' : '');
    stRight.innerHTML = '<i class="ti ti-git-fork"></i>';
    stRight.title = '向右逻辑图';
    stRight.onclick = () => send({ type: 'mind:structure', structure: 'right', refocusMain: true });
    o.appendChild(stRight);

    const stBal = document.createElement('button');
    stBal.className = 'mbtn' + (ms.structure === 'balanced' ? ' on' : '');
    stBal.innerHTML = '<i class="ti ti-binary-tree-2"></i>';
    stBal.title = '左右思维导图';
    stBal.onclick = () => send({ type: 'mind:structure', structure: 'balanced', refocusMain: true });
    o.appendChild(stBal);

    const relBtn = document.createElement('button');
    relBtn.className = 'mbtn' + (ms.relationMode ? ' on' : '');
    relBtn.innerHTML = '<i class="ti ti-vector-spline"></i>联系';
    relBtn.title = ms.relationMode ? '取消联系模式 (Esc)' : '在两个主题间建立联系（可拖蓝方块调曲度）';
    relBtn.onclick = () => send({ type: 'mind:relation', refocusMain: true });
    o.appendChild(relBtn);

    o.appendChild(Object.assign(document.createElement('span'), { className: 'sep' }));

    const foldBtn = document.createElement('button');
    foldBtn.className = 'mbtn' + (ms.selCollapsed ? ' on' : '');
    foldBtn.innerHTML = '<i class="ti ti-fold"></i>';
    foldBtn.title = '折叠 / 展开选中分支 (⌘/)';
    foldBtn.onclick = () => send({ type: 'mind:fold', refocusMain: true });
    o.appendChild(foldBtn);

    const boldBtn = document.createElement('button');
    boldBtn.className = 'mbtn' + (ms.selBold ? ' on' : '');
    boldBtn.innerHTML = '<i class="ti ti-bold"></i>';
    boldBtn.title = '加粗选中节点 (⌘B)';
    boldBtn.onclick = () => send({ type: 'mind:bold', refocusMain: true });
    o.appendChild(boldBtn);

    MIND_NODE_COLORS.forEach((nc) => {
      const sw = document.createElement('button');
      sw.className = 'sw' + ((ms.selBg || '') === nc.bg ? ' on' : '');
      sw.style.background = nc.bg || '#FFFFFF';
      sw.title = '节点强调：' + nc.name;
      sw.onclick = () => send({ type: 'mind:style', patch: { bg: nc.bg, color: nc.color }, refocusMain: true });
      o.appendChild(sw);
    });

    o.appendChild(Object.assign(document.createElement('span'), { className: 'sep' }));

    const fitBtn = document.createElement('button');
    fitBtn.className = 'mbtn';
    fitBtn.innerHTML = '<i class="ti ti-arrows-maximize"></i>';
    fitBtn.title = '适应居中 (⌘0)';
    fitBtn.onclick = () => send({ type: 'mind:fit', refocusMain: true });
    o.appendChild(fitBtn);

    const zp = document.createElement('span');
    zp.className = 'zoom-pill';
    zp.textContent = (ms.zoom || 100) + '%';
    o.appendChild(zp);

    const importBtn = document.createElement('button');
    importBtn.className = 'mbtn';
    importBtn.innerHTML = '<i class="ti ti-file-import"></i>导入';
    importBtn.title = '导入 XMind (.xmind) 或 Markdown (.md) 思维导图';
    importBtn.onclick = () => send({ type: 'mind:import', refocusMain: true });
    o.appendChild(importBtn);

    const pdfBtn = document.createElement('button');
    pdfBtn.className = 'mbtn primary';
    pdfBtn.innerHTML = '<i class="ti ti-file-export"></i>导出';
    pdfBtn.title = '导出导图（PDF / Markdown .md / XMind .xmind）';
    pdfBtn.onclick = () => setPanel('mindExport');
    o.appendChild(pdfBtn);
  }

  function renderVideoOptions(o) {
    const vp = state.videoPlayer || {};
    const order = Array.isArray(vp.toolOrder) && vp.toolOrder.length ? vp.toolOrder : DEFAULT_VP_ORDER;
    order.forEach((id) => {
      const def = VP_TOOL_DEFS[id];
      if (!def) return;
      const isOn = id === 'hand' ? !vp.annotating : (vp.annotating && vp.tool === id);
      const b = document.createElement('button');
      b.className = 'mbtn vp-tool' + (isOn ? ' on' : '');
      b.dataset.vpid = id;
      b.draggable = true;
      b.innerHTML = `<i class="ti ${def.icon}"></i>`;
      b.title = def.tip;
      b.onclick = () => send({ type: 'vp:tool', tool: id, refocusMain: true });
      b.addEventListener('dragstart', (e) => {
        draggedVpToolId = id;
        b.classList.add('dragging');
        hideFastTip();
        if (e.dataTransfer) { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', id); }
      });
      b.addEventListener('dragover', (e) => {
        if (draggedVpToolId && draggedVpToolId !== id) { e.preventDefault(); b.classList.add('drop-before'); }
      });
      b.addEventListener('dragleave', () => b.classList.remove('drop-before'));
      b.addEventListener('drop', (e) => {
        e.preventDefault();
        if (draggedVpToolId && draggedVpToolId !== id) {
          send({ type: 'vp:reorder', fromId: draggedVpToolId, toId: id });
        }
        draggedVpToolId = null;
      });
      b.addEventListener('dragend', () => {
        draggedVpToolId = null;
        b.classList.remove('dragging');
        o.querySelectorAll('.drop-before').forEach((x) => x.classList.remove('drop-before'));
      });
      o.appendChild(b);
    });

    o.appendChild(Object.assign(document.createElement('span'), { className: 'sep' }));

    const colors = (vp.colors || ['#FF1E1E', '#0099FF', '#00D26A', '#FFD400', '#FF8800', '#FFFFFF']).slice(0, 6);
    colors.forEach((c, idx) => {
      const on = String(vp.color || '').toUpperCase() === String(c).toUpperCase();
      const b = document.createElement('button');
      b.className = 'sw' + (on ? ' on' : '');
      b.style.background = c;
      b.title = on ? '再次点击自定义颜色/RGB' : '选择标注颜色';
      b.onclick = () => {
        if (on) {
          colorCtx = { mode: 'vp', index: idx, color: c };
          setPanel('color');
        } else {
          send({ type: 'vp:color', index: idx, color: c, refocusMain: true });
        }
      };
      o.appendChild(b);
    });

    o.appendChild(Object.assign(document.createElement('span'), { className: 'sep' }));

    if (vp.tool === 'text') {
      ['小', '中', '大'].forEach((nm, i) => {
        const b = document.createElement('button');
        b.className = 'mbtn' + ((vp.textSizeIdx ?? 1) === i ? ' on' : '');
        b.textContent = nm;
        b.title = '文字大小：' + nm;
        b.onclick = () => send({ type: 'vp:width', value: i, refocusMain: true });
        o.appendChild(b);
      });
    } else {
      [0, 1, 2].forEach((i) => {
        const b = document.createElement('button');
        b.className = 'wbtn' + ((vp.widthIdx ?? 1) === i ? ' on' : '');
        b.title = ['细', '中', '粗'][i];
        const dot = document.createElement('span');
        dot.style.width = dot.style.height = [4, 7, 11][i] + 'px';
        dot.style.background = vp.color || '#FF1E1E';
        b.appendChild(dot);
        b.onclick = () => send({ type: 'vp:width', value: i, refocusMain: true });
        o.appendChild(b);
      });
    }

    o.appendChild(Object.assign(document.createElement('span'), { className: 'sep' }));

    const undoBtn = document.createElement('button');
    undoBtn.className = 'mbtn';
    undoBtn.innerHTML = '<i class="ti ti-arrow-back-up"></i>';
    undoBtn.title = '撤销上一笔 (⌘Z)';
    undoBtn.disabled = !(vp.drawCount > 0);
    undoBtn.onclick = () => send({ type: 'vp:undo', refocusMain: true });
    o.appendChild(undoBtn);

    const clearBtn = document.createElement('button');
    clearBtn.className = 'mbtn';
    clearBtn.innerHTML = '<i class="ti ti-trash"></i>';
    clearBtn.title = '清空本帧标注';
    clearBtn.disabled = !(vp.drawCount > 0);
    clearBtn.onclick = () => send({ type: 'vp:clear', refocusMain: true });
    o.appendChild(clearBtn);

    if ((vp.zoom || 100) > 100) {
      const zBtn = document.createElement('button');
      zBtn.className = 'mbtn';
      zBtn.textContent = vp.zoom + '%';
      zBtn.title = '复位缩放至 100% (⌘0)';
      zBtn.onclick = () => send({ type: 'vp:resetZoom', refocusMain: true });
      o.appendChild(zBtn);
    }
  }

  function formatTimerTyped(raw) {
    const d = ('0000' + String(raw || '').replace(/\D/g, '')).slice(-4);
    return d.slice(0, 2) + ':' + d.slice(2, 4);
  }

  function renderOptions() {
    const o = $('#options');
    if (!o || !state) return;
    o.innerHTML = '';

    if (state.laserOverlay) {
      makeColorRow(o, 'laser', 'laser', (state.cfg && state.cfg.laser) || {});
      return;
    }

    if (state.videoPlayer?.active) {
      renderVideoOptions(o);
      return;
    }

    if (state.mindSpace?.active) {
      renderMindOptions(o);
      return;
    }

    if (state.examTimer?.editing) {
      const hint = document.createElement('span');
      hint.className = 'timer-edit-hint';
      hint.textContent = `待输入时间 ${formatTimerTyped(state.examTimer.typed)} · 数字输入，回车确定，Esc 取消`;
      o.appendChild(hint);
      return;
    }

    if (state.examMode) {
      return;
    }

    const backHomeBtn = document.createElement('button');
    backHomeBtn.className = 'mbtn';
    backHomeBtn.innerHTML = '<i class="ti ti-arrow-left"></i>导图';
    backHomeBtn.title = '返回思维导图主界面 (Esc)';
    backHomeBtn.onclick = () => send({ type: 'surface:home', refocusMain: true });
    o.appendChild(backHomeBtn);

    const t = state.tool;
    const cfg = state.cfg[t] || {};

    if (t === 'pen1' || t === 'straight') {
      o.appendChild(Object.assign(document.createElement('span'), { className: 'sep' }));
      makeColorRow(o, 'pen', t, cfg);
      o.appendChild(Object.assign(document.createElement('span'), { className: 'sep' }));
      [0, 1, 2].forEach((i) => {
        const b = document.createElement('button');
        b.className = 'wbtn' + (cfg.w === i ? ' on' : '');
        b.title = ['细', '中', '粗'][i];
        const dot = document.createElement('span');
        dot.style.width = dot.style.height = [4, 7, 11][i] + 'px';
        b.appendChild(dot);
        b.onclick = () => send({ type: 'cfg:prop', toolId: t, key: 'w', value: i, refocusMain: true });
        o.appendChild(b);
      });
      return;
    }

    if (t === 'hl' || t === 'hl2') {
      o.appendChild(Object.assign(document.createElement('span'), { className: 'sep' }));
      const list = t === 'hl2' ? state.hlPresets2 : state.hlPresets;
      const activePreset = list.find((p) => p.id === cfg.hp) || list[0];
      list.forEach((p) => {
        const on = activePreset && activePreset.id === p.id;
        const b = document.createElement('button');
        b.className = 'hlpreset' + (on ? ' on' : '');
        b.style.setProperty('--pc', p.c);
        b.draggable = true;
        b.title = p.name + (on ? '（再点改色）' : '');
        if (p.type === 'bg') b.innerHTML = '<span class="hp-fill"></span>';
        else if (p.ln === 'line') b.innerHTML = '<i class="ti ti-underline"></i>';
        else if (p.ln === 'wave') b.innerHTML = '<i class="ti ti-wave-sine"></i>';
        else b.innerHTML = '<span class="hp-dots">···</span>';
        b.onclick = () => {
          if (on) {
            colorCtx = { mode: 'hl', toolId: t, presetId: p.id, color: p.c };
            setPanel('color');
          } else {
            send({ type: 'hl:select', toolId: t, presetId: p.id, refocusMain: true });
          }
        };
        b.addEventListener('dragstart', (e) => {
          draggedPresetId = p.id;
          b.classList.add('dragging');
          if (e.dataTransfer) e.dataTransfer.setData('text/plain', p.id);
        });
        b.addEventListener('dragover', (e) => {
          if (draggedPresetId && draggedPresetId !== p.id) { e.preventDefault(); b.classList.add('drop-before'); }
        });
        b.addEventListener('dragleave', () => b.classList.remove('drop-before'));
        b.addEventListener('drop', (e) => {
          e.preventDefault();
          if (draggedPresetId && draggedPresetId !== p.id) {
            send({ type: 'hl:reorder', toolId: t, fromId: draggedPresetId, toId: p.id });
          }
          draggedPresetId = null;
        });
        b.addEventListener('dragend', () => {
          draggedPresetId = null;
          b.classList.remove('dragging');
          o.querySelectorAll('.drop-before').forEach((x) => x.classList.remove('drop-before'));
        });
        o.appendChild(b);
      });
      o.appendChild(Object.assign(document.createElement('span'), { className: 'sep' }));
      if (activePreset && activePreset.type === 'bg') {
        (state.hlLevels || [1, 0.6, 0.35]).forEach((lv, i) => {
          const b = document.createElement('button');
          b.className = 'lvbtn' + ((cfg.a || 0) === i ? ' on' : '');
          b.title = ['浓', '中', '淡'][i];
          const sw = document.createElement('span');
          sw.style.background = hexA(activePreset.c, lv);
          b.appendChild(sw);
          b.onclick = () => send({ type: 'cfg:prop', toolId: t, key: 'a', value: i, refocusMain: true });
          o.appendChild(b);
        });
        o.appendChild(Object.assign(document.createElement('span'), { className: 'sep' }));
      }
      const wKey = activePreset && activePreset.type === 'bg' ? 'w' : 'lw';
      [0, 1, 2].forEach((i) => {
        const b = document.createElement('button');
        b.className = 'wbtn' + ((cfg[wKey] == null ? 1 : cfg[wKey]) === i ? ' on' : '');
        b.title = ['细', '中', '粗'][i];
        const dot = document.createElement('span');
        const sz = activePreset && activePreset.type === 'bg' ? [8, 12, 16][i] : [4, 7, 11][i];
        dot.style.width = dot.style.height = sz + 'px';
        dot.style.background = activePreset ? activePreset.c : '#222';
        if (activePreset && activePreset.type === 'bg') dot.style.borderRadius = '3px';
        b.appendChild(dot);
        b.onclick = () => send({ type: 'cfg:prop', toolId: t, key: wKey, value: i, refocusMain: true });
        o.appendChild(b);
      });
      return;
    }

    if (t === 'note') {
      o.appendChild(Object.assign(document.createElement('span'), { className: 'sep' }));
      makeColorRow(o, 'note', 'note', cfg);
      o.appendChild(Object.assign(document.createElement('span'), { className: 'sep' }));
      ['小', '中', '大'].forEach((nm, i) => {
        const b = document.createElement('button');
        b.className = 'mbtn' + (cfg.s === i ? ' on' : '');
        b.textContent = nm;
        b.onclick = () => send({ type: 'cfg:prop', toolId: 'note', key: 's', value: i, refocusMain: true });
        o.appendChild(b);
      });
      o.appendChild(Object.assign(document.createElement('span'), { className: 'sep' }));
      const fb = document.createElement('button');
      fb.className = 'mbtn';
      const curFont = (state.fonts || []).find((f) => f.id === cfg.f);
      fb.textContent = curFont ? curFont.name : '字体';
      fb.onclick = () => setPanel('fonts');
      o.appendChild(fb);
      return;
    }

    if (t === 'anno') {
      o.appendChild(Object.assign(document.createElement('span'), { className: 'sep' }));
      makeColorRow(o, 'anno', 'anno', cfg);
      o.appendChild(Object.assign(document.createElement('span'), { className: 'sep' }));
      ANNO_MODES.forEach(([m, ic, nm]) => {
        const b = document.createElement('button');
        b.className = 'mbtn' + (cfg.m === m ? ' on' : '');
        b.innerHTML = ic ? `<i class="ti ${ic}"></i>` : '<span class="dotonly"></span>';
        b.title = nm;
        b.onclick = () => send({ type: 'cfg:prop', toolId: 'anno', key: 'm', value: m, refocusMain: true });
        o.appendChild(b);
      });
      o.appendChild(Object.assign(document.createElement('span'), { className: 'sep' }));
      if (cfg.m === 'text') {
        const cur = cfg.tsz == null ? 1 : cfg.tsz;
        ['小', '中', '大'].forEach((nm, i) => {
          const b = document.createElement('button');
          b.className = 'mbtn' + (cur === i ? ' on' : '');
          b.textContent = nm;
          b.onclick = () => send({ type: 'cfg:prop', toolId: 'anno', key: 'tsz', value: i, refocusMain: true });
          o.appendChild(b);
        });
      } else {
        [0, 1, 2].forEach((i) => {
          const b = document.createElement('button');
          b.className = 'wbtn' + (cfg.w === i ? ' on' : '');
          const dot = document.createElement('span');
          dot.style.width = dot.style.height = [4, 7, 11][i] + 'px';
          b.appendChild(dot);
          b.onclick = () => send({ type: 'cfg:prop', toolId: 'anno', key: 'w', value: i, refocusMain: true });
          o.appendChild(b);
        });
      }
      return;
    }

    if (t === 'sketch') {
      o.appendChild(Object.assign(document.createElement('span'), { className: 'sep' }));
      SKETCH_MODES.forEach(([m, ic, nm]) => {
        const b = document.createElement('button');
        b.className = 'mbtn' + (cfg.m === m ? ' on' : '');
        b.innerHTML = `<i class="ti ${ic}"></i>`;
        b.title = nm;
        b.onclick = () => send({ type: 'cfg:prop', toolId: 'sketch', key: 'm', value: m, refocusMain: true });
        o.appendChild(b);
      });
      o.appendChild(Object.assign(document.createElement('span'), { className: 'sep' }));
      makeColorRow(o, 'sketch', 'sketch', cfg);
      return;
    }

    if (t === 'laser' || t === 'text') {
      o.appendChild(Object.assign(document.createElement('span'), { className: 'sep' }));
      makeColorRow(o, t, t, cfg);
      return;
    }

    o.appendChild(Object.assign(document.createElement('span'), { className: 'sep' }));
    const hint = document.createElement('span');
    hint.textContent = t === 'eraser' ? '擦除笔迹、高亮、批注和标注' : t === 'hand' ? '拖动纸张 · 按住空格也可临时拖动' : (state.docTitle || 'NotePro-Next');
    o.appendChild(hint);
  }

  let lastRenderedPanelMode = null;

  function renderShortcutSettings(container) {
    const tip = document.createElement('div');
    tip.className = 'p-tip';
    tip.textContent = '点右侧按键框后按新组合（支持 ⌘ / ⌃ / ⌥ / ⇧）；Delete 清空，Esc 取消（不含工具栏单键）。';
    container.appendChild(tip);

    const list = (state.shortcuts || []).filter((x) => !x.isTool && !x.archived);
    const groups = [...new Set(list.map((x) => x.g))];
    groups.forEach((g) => {
      const gh = document.createElement('div');
      gh.className = 'kp-g';
      gh.textContent = g;
      container.appendChild(gh);
      list.filter((x) => x.g === g).forEach((x) => {
        const row = document.createElement('div');
        row.className = 'kp-row';
        row.dataset.scId = x.id;
        row.innerHTML = `<span>${x.label}</span><span>${x.changed ? `<button class="kp-reset" title="恢复默认 ${x.defLabel || '无'}"><i class="ti ti-arrow-back-up"></i></button>` : ''}<button class="kp-key${recordingKeyId === x.id ? ' rec' : ''}${x.combo ? '' : ' none'}">${recordingKeyId === x.id ? '请按组合键…' : (x.labelText || '无')}</button></span>`;
        const rs = row.querySelector('.kp-reset');
        if (rs) rs.onclick = () => send({ type: 'key:set', id: x.id, combo: x.def });
        row.querySelector('.kp-key').onclick = () => {
          recordingKeyId = recordingKeyId === x.id ? null : x.id;
          renderPanel();
        };
        container.appendChild(row);
      });
    });
    const allBtn = document.createElement('button');
    allBtn.className = 'tm-reset';
    allBtn.textContent = '全部恢复默认';
    allBtn.onclick = () => { recordingKeyId = null; send({ type: 'key:set', resetAll: true }); };
    container.appendChild(allBtn);
  }

  function renderPanel() {
    const p = $('#panel');
    if (!p) return;
    if (!panelMode || !state) {
      lastRenderedPanelMode = null;
      p.hidden = true;
      p.innerHTML = '';
      syncWindowHeight();
      return;
    }
    const keepScroll = lastRenderedPanelMode === panelMode;
    const prevScroll = keepScroll ? p.scrollTop : 0;
    lastRenderedPanelMode = panelMode;
    p.hidden = false;
    p.innerHTML = '';
    const finishPanel = () => {
      syncWindowHeight();
      if (keepScroll) p.scrollTop = prevScroll;
      else p.scrollTop = 0;
    };

    const head = (title) => {
      const h = document.createElement('div');
      h.className = 'p-head';
      h.innerHTML = `<b>${title}</b><button class="p-close" title="关闭"><i class="ti ti-x"></i></button>`;
      h.querySelector('.p-close').onclick = () => setPanel(null);
      p.appendChild(h);
    };

    if (panelMode === 'manage') {
      const fixedTools = Array.isArray(state.fixedTools) ? state.fixedTools : [];
      const fixedCap = Number(state.fixedSlots) || 3;
      const shortcutCap = (state.keySlots || []).length || 20;
      head(`工具栏设置（${shortcutCap} 快捷槽 | ${fixedCap} 固定槽）`);
      const tip = document.createElement('div');
      tip.className = 'p-tip';
      tip.textContent = `上方竖线左侧为 ${shortcutCap} 个自定义快捷键槽，右侧为 ${fixedCap} 个无快捷键固定槽；所有按钮及下方待选工具均可直接拖动换位或跨区放置，点按钮下方键帽即可录入单键。`;
      p.appendChild(tip);

      const list = document.createElement('div');
      list.className = 'tm-list';

      const t1 = document.createElement('div');
      t1.className = 'tm-sec-title';
      t1.textContent = `快捷工具栏（${state.tools.length}/${shortcutCap} · 自定义裸键）`;
      list.appendChild(t1);
      state.tools.forEach((t) => {
        const row = document.createElement('div');
        row.className = 'tm-row';
        const canToFixed = fixedTools.length < fixedCap;
        row.innerHTML = `<span><i class="ti ${t.icon}"></i><em>${t.kbd || '—'}</em>${t.name}</span><span>${t.id === 'hl' ? `<button class="tm-copy" title="复制混合标记"${state.canCopyHl ? '' : ' disabled'}><i class="ti ti-copy-plus"></i></button>` : ''}${canToFixed ? '<button class="tm-move" title="移入固定槽（无快捷键）"><i class="ti ti-arrow-right"></i></button>' : ''}<button class="tm-remove" title="移回待选仓库"><i class="ti ti-trash"></i></button></span>`;
        const cp = row.querySelector('.tm-copy');
        if (cp) cp.onclick = () => send({ type: 'tool:copyHl' });
        const mv = row.querySelector('.tm-move');
        if (mv) mv.onclick = () => send({ type: 'tool:move', id: t.id, targetZone: 'fixed' });
        row.querySelector('.tm-remove').onclick = () => send({ type: 'tool:remove', id: t.id });
        list.appendChild(row);
      });

      const t2 = document.createElement('div');
      t2.className = 'tm-sec-title';
      t2.textContent = `固定工具栏（${fixedTools.length}/${fixedCap} · 无快捷键）`;
      list.appendChild(t2);
      if (!fixedTools.length) {
        const em = document.createElement('div');
        em.className = 'tm-empty-note';
        em.textContent = '暂无固定按钮，可从上方拖入或从下方待选仓库添加';
        list.appendChild(em);
      } else {
        fixedTools.forEach((t) => {
          const row = document.createElement('div');
          row.className = 'tm-row';
          const canToShortcut = state.tools.length < shortcutCap;
          row.innerHTML = `<span><i class="ti ${t.icon}"></i><em>固定</em>${t.name}</span><span>${canToShortcut ? '<button class="tm-move" title="移入快捷工具栏"><i class="ti ti-arrow-left"></i></button>' : ''}<button class="tm-remove" title="移回待选仓库"><i class="ti ti-trash"></i></button></span>`;
          const mv = row.querySelector('.tm-move');
          if (mv) mv.onclick = () => send({ type: 'tool:move', id: t.id, targetZone: 'shortcut' });
          row.querySelector('.tm-remove').onclick = () => send({ type: 'tool:remove', id: t.id });
          list.appendChild(row);
        });
      }
      p.appendChild(list);

      const hd = document.createElement('div');
      hd.className = 'tm-hidden';
      hd.innerHTML = '<b>待选工具仓库（可拖动至上方快捷槽或固定槽）</b><div class="tm-hidden-list"></div>';
      const hl = hd.querySelector('.tm-hidden-list');
      if (!state.hiddenTools.length) hl.textContent = '无';
      state.hiddenTools.forEach((t) => {
        const wrap = document.createElement('div');
        wrap.className = 'tm-hidden-item';
        wrap.draggable = true;
        wrap.innerHTML = `<button class="tm-add-shortcut" title="点击加入快捷槽，或按住直接拖到上方任意槽位"><i class="ti ti-plus"></i><i class="ti ${t.icon}"></i>${t.name}</button><button class="tm-add-fixed" title="加入右侧固定槽（无快捷键）"><i class="ti ti-pin"></i></button>`;
        wrap.querySelector('.tm-add-shortcut').onclick = () => send({ type: 'tool:add', id: t.id, zone: 'shortcut' });
        wrap.querySelector('.tm-add-fixed').onclick = () => send({ type: 'tool:add', id: t.id, zone: 'fixed' });
        wrap.addEventListener('dragstart', (e) => {
          draggedToolId = t.id;
          wrap.classList.add('dragging');
          hideFastTip();
          if (e.dataTransfer) { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', t.id); }
        });
        wrap.addEventListener('dragend', () => {
          draggedToolId = null;
          wrap.classList.remove('dragging');
          document.querySelectorAll('#tools .drop-before, #tools .drop-target').forEach((x) => x.classList.remove('drop-before', 'drop-target'));
        });
        hl.appendChild(wrap);
      });
      p.appendChild(hd);

      const rs = document.createElement('button');
      rs.className = 'tm-reset';
      rs.innerHTML = '<i class="ti ti-restore"></i> 恢复默认顺序';
      rs.onclick = () => send({ type: 'tool:reset' });
      p.appendChild(rs);

      const rk = document.createElement('button');
      rk.className = 'tm-reset';
      rk.innerHTML = '<i class="ti ti-keyboard-off"></i> 清空全部槽位按键';
      rk.onclick = () => { recordingSlotIdx = -1; send({ type: 'slotKey:set', resetAll: true }); };
      p.appendChild(rk);
      syncWindowHeight();
      return;
    }

    if (panelMode === 'color' && colorCtx) {
      head('修改颜色（支持粘贴 RGB / HEX）');
      const colors = colorCtx.mode === 'hl' ? state.standardColors.hl : state.standardColors.tool;
      const grid = document.createElement('div');
      grid.className = 'scp-grid';
      const applyCol = (c) => {
        if (colorCtx.mode === 'vp') send({ type: 'vp:color', index: colorCtx.index, color: c, refocusMain: true });
        else if (colorCtx.mode === 'hl') send({ type: 'hl:color', toolId: colorCtx.toolId, presetId: colorCtx.presetId, color: c, refocusMain: true });
        else send({ type: 'cfg:colorSlot', kind: colorCtx.kind, toolId: colorCtx.toolId, index: colorCtx.index, color: c, refocusMain: true });
        setPanel(null);
      };
      colors.forEach((c) => {
        const b = document.createElement('button');
        b.className = 'scp-color';
        b.style.background = c;
        b.onclick = () => applyCol(c);
        grid.appendChild(b);
      });
      p.appendChild(grid);
      const rgbRow = document.createElement('div');
      rgbRow.className = 'scp-rgb';
      rgbRow.innerHTML = '<span>RGB/HEX</span><input placeholder="255, 255, 0 或 #FFFF00"><input type="color" style="width:26px;height:22px;border:none;padding:0;background:transparent">';
      const inp = rgbRow.querySelector('input[type="text"], input:not([type])');
      const colIn = rgbRow.querySelector('input[type="color"]');
      inp.value = colorCtx.color || '';
      colIn.value = String(colorCtx.color || '#FF0000').slice(0, 7);
      inp.onkeydown = (e) => {
        if (e.key === 'Enter') {
          const parsed = parseColorText(inp.value);
          if (parsed) applyCol(parsed);
        }
      };
      colIn.onchange = () => applyCol(colIn.value.toUpperCase());
      p.appendChild(rgbRow);
      syncWindowHeight();
      return;
    }

    if (panelMode === 'skins') {
      head('思维导图配色皮肤');
      const grid = document.createElement('div');
      grid.className = 'skin-grid';
      (state.mindSkins || []).forEach((sk) => {
        const b = document.createElement('button');
        b.className = 'skin-item' + (state.mindSpace?.skin === sk.id ? ' on' : '');
        b.innerHTML = `<div class="sname">${sk.name}</div><div class="strip">${sk.strip.map((c) => `<i style="background:${c}"></i>`).join('')}</div>`;
        b.onclick = () => { send({ type: 'mind:skin', skin: sk.id, refocusMain: true }); setPanel(null); };
        grid.appendChild(b);
      });
      p.appendChild(grid);
      syncWindowHeight();
      return;
    }

    if (panelMode === 'fonts') {
      head('批注字体');
      const list = document.createElement('div');
      list.className = 'p-grid2';
      (state.fonts || []).forEach((f) => {
        const b = document.createElement('button');
        b.className = 'p-row act';
        b.textContent = f.name;
        if (state.cfg?.note?.f === f.id) b.style.fontWeight = '700';
        b.onclick = () => { send({ type: 'cfg:prop', toolId: 'note', key: 'f', value: f.id, refocusMain: true }); setPanel(null); };
        list.appendChild(b);
      });
      p.appendChild(list);
      syncWindowHeight();
      return;
    }

    if (panelMode === 'more') {
      head('杂项与设置');
      const st = state.settings || {};
      const sw = (on) => `<button class="switch${on ? ' on' : ''}"></button>`;
      const wrap = document.createElement('div');
      wrap.innerHTML = `
        <div class="p-grid2">
          <button class="p-row act" data-act="toggleSidebar"><i class="ti ti-layout-sidebar-left-expand"></i>侧边栏</button>
          <button class="p-row act" data-act="insertPdfBoard"><i class="ti ti-file-import"></i>插入 PDF 页</button>
          <button class="p-row act" data-act="pdfLibrary"><i class="ti ti-file-type-pdf"></i>PDF 资料库</button>
          <button class="p-row act" data-act="toggleMindSpace"><i class="ti ${state.boardActive ? 'ti-hierarchy-2' : 'ti-chalkboard'}"></i>${state.boardActive ? '返回导图' : '上课白板'}</button>
          <button class="p-row act" data-act="toggleBrowser"><i class="ti ti-world"></i>浏览器</button>
          <button class="p-row act" data-open="export"><i class="ti ti-file-export"></i>导出…</button>
          <button class="p-row act" data-act="sendWechat"><i class="ti ti-upload"></i>课后分享</button>
          <button class="p-row act" data-act="toggleQuestions"><i class="ti ti-clipboard-text"></i>题本</button>
          <button class="p-row act" data-act="toggleTimer"><i class="ti ti-clock"></i>计时器</button>
        </div>
        <div class="p-sep"></div>
        <div class="p-row"><span>橡皮擦、导航自动切回</span>${sw(st.autoEraser)}</div>
        <div class="p-row"><span>字数统计</span>${sw(st.showCount)}</div>
        <div class="p-row"><span>页边距</span><div class="seg mg">${(state.margins || []).map((m) => `<button data-m="${m.id}" class="${state.docMargin === m.id ? 'on' : ''}">${m.name}</button>`).join('')}</div></div>
        <div class="p-row"><span>平板模式</span>${sw(st.winRatio)}</div>
        <div class="p-row"><span>导图 PDF 水印</span>${sw(st.mindWm)}</div>
        <div class="p-row"><span>图片辅助线与吸附</span>${sw(st.snapImages)}</div>
        <div class="p-row"><span>系统时间与讲课计时</span>${sw(st.showClockBar)}</div>
        <div class="ticks">
          <label>图文间距<input type="number" min="0" max="300" data-key="imageGap" value="${st.imageGap ?? 16}"></label>
          <label>横向刻度<input type="number" min="0" max="300" data-key="stepX" value="${st.stepX ?? 0}"></label>
          <label>纵向刻度<input type="number" min="0" max="300" data-key="stepY" value="${st.stepY ?? 0}"></label>
        </div>
        <div class="p-sep"></div>
        <button class="p-row act" data-recdir="1"><span><i class="ti ti-folder-cog"></i>视频保存位置</span><span class="kb">更改</span></button>
        <button class="p-row act" data-act="relaunch"><span><i class="ti ti-refresh"></i>重启软件</span></button>
        <div class="p-sep"></div>
        <div class="kp-section-head"><i class="ti ti-keyboard"></i><span>快捷键设置（不含工具栏）</span></div>
        <div class="kp-section"></div>
      `;
      wrap.querySelectorAll('[data-act]').forEach((b) => {
        b.onclick = () => {
          const a = b.dataset.act;
          setPanel(null);
          send({ type: 'action', action: a, refocusMain: a !== 'sendWechat' && a !== 'toggleSidebar' });
        };
      });
      wrap.querySelectorAll('[data-open]').forEach((b) => { b.onclick = () => setPanel(b.dataset.open); });
      wrap.querySelector('[data-recdir]').onclick = () => { setPanel(null); send({ type: 'setting:recChooseDir' }); };
      const swBtns = wrap.querySelectorAll('.switch');
      const swKeys = ['autoEraser', 'showCount', 'winRatio', 'mindWm', 'snapImages', 'showClockBar'];
      swBtns.forEach((b, i) => {
        b.onclick = () => send({ type: 'setting:set', key: swKeys[i], value: !b.classList.contains('on') });
      });
      wrap.querySelectorAll('.seg.mg button').forEach((b) => {
        b.onclick = () => send({ type: 'setting:set', key: 'margin', value: b.dataset.m });
      });
      wrap.querySelectorAll('.ticks input').forEach((inp) => {
        inp.onchange = () => send({ type: 'setting:set', key: inp.dataset.key, value: Math.max(0, Math.min(300, Math.round(+inp.value))) });
      });
      renderShortcutSettings(wrap.querySelector('.kp-section'));
      p.appendChild(wrap);
      finishPanel();
      return;
    }

    if (panelMode === 'mindExport') {
      head('导图导入与导出');
      const box = document.createElement('div');
      box.innerHTML = `
        <button class="p-row act" data-mexp="pdf"><i class="ti ti-file-type-pdf"></i>导出竖版高清 PDF</button>
        <button class="p-row act" data-mexp="md"><i class="ti ti-markdown"></i>导出 Markdown (.md，AI 可直接识别)</button>
        <button class="p-row act" data-mexp="xmind"><i class="ti ti-hierarchy-2"></i>另存为标准 XMind (.xmind)</button>
        <button class="p-row act" data-mexp="copymd"><i class="ti ti-copy"></i>复制 Markdown 大纲到剪贴板</button>
        <div class="p-sep"></div>
        <button class="p-row act" data-mexp="import"><i class="ti ti-file-import"></i>导入 XMind (.xmind) / Markdown (.md)…</button>
        <div class="p-row"><span>导图 PDF 水印</span><button class="switch${state.settings.mindWm ? ' on' : ''}" data-wm="mind"></button></div>
      `;
      box.querySelectorAll('[data-mexp]').forEach((b) => {
        b.onclick = () => {
          const act = b.dataset.mexp;
          setPanel(null);
          if (act === 'pdf') send({ type: 'mind:exportPdf' });
          else if (act === 'md') send({ type: 'mind:exportMd' });
          else if (act === 'xmind') send({ type: 'mind:exportXmind' });
          else if (act === 'copymd') send({ type: 'mind:copyMd', refocusMain: true });
          else if (act === 'import') send({ type: 'mind:import', refocusMain: true });
        };
      });
      const wmBtn = box.querySelector('[data-wm="mind"]');
      if (wmBtn) wmBtn.onclick = () => send({ type: 'setting:set', key: 'mindWm', value: !state.settings.mindWm });
      p.appendChild(box);
      finishPanel();
      return;
    }

    if (panelMode === 'export') {
      head('导出');
      const o = JSON.parse(JSON.stringify(state.exportOpts || { format: 'pdf', ratio: 'a4', wm: { on: false, text: '', style: 'corner' } }));
      const drawExp = () => {
        p.innerHTML = '';
        head('导出');
        const mindFmt = o.format === 'mind-pdf' || o.format === 'mind-md' || o.format === 'mind-xmind';
        const word = o.format === 'docx';
        const box = document.createElement('div');
        box.innerHTML = `
          <div class="p-row"><span>格式</span><div class="seg" data-k="format">
            ${[['png', '逐页图片'], ['pdf', 'PDF'], ['docx', 'Word'], ['mind-pdf', '导图PDF'], ['mind-md', '导图MD'], ['mind-xmind', 'XMind']].map(([v, l]) => `<button data-v="${v}" class="${o.format === v ? 'on' : ''}">${l}</button>`).join('')}
          </div></div>
          ${o.format === 'mind-pdf' ? `<div class="p-row"><span>导图水印</span><button class="switch${state.settings.mindWm ? ' on' : ''}" data-wm="mind"></button></div>` : (o.format === 'mind-md' || o.format === 'mind-xmind') ? '' : word ? '' : `
          <div class="p-row"><span>页面</span><div class="seg" data-k="ratio">
            ${[['a4', 'A4'], ['34', '3:4']].map(([v, l]) => `<button data-v="${v}" class="${o.ratio === v ? 'on' : ''}">${l}</button>`).join('')}
          </div></div>
          <div class="p-row"><span>水印</span><button class="switch${o.wm?.on ? ' on' : ''}" data-wm="doc"></button></div>
          ${o.wm?.on ? `<div class="p-row"><input class="wmtext" placeholder="水印文字" value="${(o.wm.text || '').replace(/"/g, '&quot;')}"><div class="seg" data-k="wmstyle">${[['corner', '角标'], ['tile', '平铺']].map(([v, l]) => `<button data-v="${v}" class="${o.wm.style === v ? 'on' : ''}">${l}</button>`).join('')}</div></div>` : ''}`}
          <div class="p-row"><span></span><button class="expgo">开始导出</button></div>`;
        box.querySelectorAll('.seg button').forEach((b) => {
          b.onclick = () => {
            const k = b.closest('.seg').dataset.k;
            if (k === 'wmstyle') o.wm.style = b.dataset.v;
            else o[k] = b.dataset.v;
            drawExp();
          };
        });
        const wmBtn = box.querySelector('[data-wm]');
        if (wmBtn) {
          wmBtn.onclick = () => {
            if (wmBtn.dataset.wm === 'mind') {
              send({ type: 'setting:set', key: 'mindWm', value: !state.settings.mindWm });
            } else {
              o.wm.on = !o.wm.on;
              drawExp();
            }
          };
        }
        const tx = box.querySelector('.wmtext');
        if (tx) tx.oninput = () => { o.wm.text = tx.value; };
        box.querySelector('.expgo').onclick = () => {
          setPanel(null);
          send({ type: 'export:run', format: o.format, opts: o });
        };
        p.appendChild(box);
        syncWindowHeight();
      };
      drawExp();
      return;
    }

    if (panelMode === 'keys') {
      head('快捷键设置（不含工具栏）');
      const sec = document.createElement('div');
      sec.className = 'kp-section';
      renderShortcutSettings(sec);
      p.appendChild(sec);
      finishPanel();
    }
  }

  function renderAll() {
    hideFastTip();
    $('#offline').hidden = connected && !!state;
    syncClockBarVisibility();
    if (state) {
      renderTools();
      renderOptions();
      if (panelMode) renderPanel();
    }
    syncWindowHeight();
  }

  // 全按钮极速悬停提示（120ms 快速弹出，按钮间连续滑过 0ms 秒切，自动上下防裁切）
  const fastTipEl = $('#fast-tip');
  let tipTimer = 0;
  let tipTarget = null;
  let tipShownAt = 0;
  let tipLastHideAt = 0;

  function hideFastTip() {
    clearTimeout(tipTimer);
    tipTimer = 0;
    if (fastTipEl && fastTipEl.classList.contains('show')) {
      fastTipEl.classList.remove('show');
      tipLastHideAt = performance.now();
    }
    tipTarget = null;
  }

  function showFastTipFor(el) {
    if (!fastTipEl || !el || !document.contains(el)) return;
    const text = (el.dataset.tip || '').trim();
    if (!text) return;
    fastTipEl.textContent = text;
    fastTipEl.classList.add('show');
    tipShownAt = performance.now();
    const r = el.getBoundingClientRect();
    const tw = fastTipEl.offsetWidth || 60;
    const th = fastTipEl.offsetHeight || 22;
    const vw = window.innerWidth || 590;
    const vh = window.innerHeight || 96;
    let left = Math.round(r.left + r.width / 2 - tw / 2);
    left = Math.max(8, Math.min(vw - tw - 8, left));
    const preferBelow = (r.top + r.height / 2) < vh * 0.52;
    let top = preferBelow ? Math.round(r.bottom + 5) : Math.round(r.top - th - 5);
    if (top + th > vh - 6) top = Math.max(6, Math.round(r.top - th - 5));
    if (top < 6) top = Math.min(vh - th - 6, Math.round(r.bottom + 5));
    fastTipEl.style.left = left + 'px';
    fastTipEl.style.top = top + 'px';
  }

  if (!isDocked) {
    document.addEventListener('mouseover', (e) => {
      if (resizing) return;
      const el = e.target && e.target.closest ? e.target.closest('[title], [data-tip]') : null;
      if (!el || el === tipTarget) return;
      if (el.hasAttribute('title')) {
        const raw = el.getAttribute('title');
        if (raw) el.dataset.tip = raw;
        el.removeAttribute('title');
      }
      const text = (el.dataset.tip || '').trim();
      if (!text) { hideFastTip(); return; }
      tipTarget = el;
      clearTimeout(tipTimer);
      const instant = (fastTipEl && fastTipEl.classList.contains('show')) || (performance.now() - tipLastHideAt < 220);
      if (instant) {
        showFastTipFor(el);
      } else {
        tipTimer = setTimeout(() => {
          tipTimer = 0;
          if (tipTarget === el) showFastTipFor(el);
        }, 120);
      }
    }, true);

    document.addEventListener('mouseout', (e) => {
      if (!tipTarget) return;
      const rel = e.relatedTarget;
      if (rel && tipTarget.contains(rel)) return;
      const next = rel && rel.closest ? rel.closest('[title], [data-tip]') : null;
      if (next && next !== tipTarget) return;
      hideFastTip();
    }, true);
    document.addEventListener('pointerdown', hideFastTip, true);
    document.addEventListener('mouseleave', hideFastTip);
  }

  // 控制器内录制新快捷键（1. 工具槽位单字符裸键 QWER/WASD/数字等；2. 组合快捷键设置）
  const CODE_KEY = { Equal: '=', Minus: '-', BracketLeft: '[', BracketRight: ']', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Backslash: '\\', Backquote: '`' };
  const SLOT_CODE_LABEL = {
    Backquote: '~', Minus: '-', Equal: '+', BracketLeft: '[', BracketRight: ']',
    Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Backslash: '\\',
  };
  function slotKeyLabel(code) {
    if (/^Key[A-Z]$/.test(code)) return code.slice(3);
    if (/^Digit[0-9]$/.test(code)) return code.slice(5);
    if (/^Numpad[0-9]$/.test(code)) return code.slice(6);
    if (/^F([1-9]|1[0-2])$/.test(code)) return code;
    return SLOT_CODE_LABEL[code] || null;
  }
  function codeKey(code) {
    if (/^Key[A-Z]$/.test(code)) return code.slice(3);
    if (/^Digit[0-9]$/.test(code)) return code.slice(5);
    if (/^Numpad[0-9]$/.test(code)) return code.slice(6);
    if (/^F([1-9]|1[0-2])$/.test(code)) return code;
    return CODE_KEY[code] || null;
  }
  function comboOf(e) {
    const k = codeKey(e.code);
    if (!k) return null;
    const isMac = /Mac/i.test(navigator.platform || '');
    const mod = isMac ? e.metaKey : e.ctrlKey;
    const ctrl = isMac ? e.ctrlKey : false;
    if (!mod && !ctrl && !e.altKey && !/^F\d/.test(k)) return null;
    return (ctrl ? 'Ctrl+' : '') + (e.altKey ? 'Alt+' : '') + (e.shiftKey ? 'Shift+' : '') + (mod ? 'Mod+' : '') + k;
  }
  function matchesSidebarShortcut(e, typing) {
    if (!e || e.isComposing) return false;
    const combo = comboOf(e);
    if (combo) {
      const sc = state && Array.isArray(state.shortcuts)
        ? state.shortcuts.find((x) => x.id === 'toggleSidebar')
        : null;
      const targetCombo = sc ? sc.combo : 'Alt+Mod+S';
      if (targetCombo && combo === targetCombo) return true;
    }
    if (typing || e.metaKey || e.ctrlKey || e.altKey) return false;
    if (/^Key[A-Z]$/.test(e.code) && e.shiftKey) return false;
    const tools = state && Array.isArray(state.tools) ? state.tools : [];
    return tools.some((t) => t && t.action === 'toggleSidebar' && t.code && t.code === e.code);
  }
  const CTRL_GLOBAL_SHORTCUT_IDS = new Set([
    'returnHome', 'toggleLaser', 'toggleExam', 'toggleMindSpace', 'toggleBrowser',
    'openPlayer', 'pdfLibrary', 'toggleRecord',
    'toggleTimer', 'toggleQuestions',
    'timerToggleStart', 'timerReset', 'timerToggleMode', 'timerLap', 'timerCopyLaps', 'timerEdit',
    'newNote', 'insertPdfBoard', 'sendWechat', 'exportMindPDF', 'exportPDF', 'exportImages', 'importFonts',
  ]);
  function matchControllerForwardShortcut(e, typing) {
    if (!e || e.isComposing || !state) return null;
    const combo = comboOf(e);
    if (combo) {
      const sc = (state.shortcuts || []).find((x) => CTRL_GLOBAL_SHORTCUT_IDS.has(x.id) && x.combo === combo);
      if (sc) return { kind: 'action', action: sc.id };
    }
    if (typing || e.metaKey || e.ctrlKey || e.altKey) return null;
    if (/^Key[A-Z]$/.test(e.code) && e.shiftKey) return null;
    const tools = Array.isArray(state.tools) ? state.tools : [];
    const hit = tools.find((t) => t && t.code && t.code === e.code && t.action !== 'toggleSidebar');
    if (hit) return { kind: 'tool', tool: hit };
    return null;
  }
  document.addEventListener('pointerdown', (e) => {
    if (toolCtxMenu && (!e.target || !toolCtxMenu.contains(e.target))) {
      closeToolCtxMenu();
    }
    if (recordingSlotIdx >= 0 && (!e.target || !e.target.closest || !e.target.closest('.slot-key'))) {
      recordingSlotIdx = -1;
      renderTools();
    }
  }, true);
  window.addEventListener('blur', closeToolCtxMenu);
  window.addEventListener('resize', closeToolCtxMenu);
  $('#shell-scroll')?.addEventListener('scroll', closeToolCtxMenu, { passive: true });
  document.addEventListener('keydown', (e) => {
    if (recordingSlotIdx >= 0) {
      e.preventDefault();
      e.stopImmediatePropagation();
      const idx = recordingSlotIdx;
      if (e.key === 'Escape') {
        recordingSlotIdx = -1;
        renderTools();
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        recordingSlotIdx = -1;
        send({ type: 'slotKey:set', index: idx, code: '', label: '' });
        showMiniToast('已清空该槽位按键', 800);
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const lbl = slotKeyLabel(e.code);
      if (!lbl) return;
      recordingSlotIdx = -1;
      send({ type: 'slotKey:set', index: idx, code: e.code, label: lbl });
      showMiniToast(`快捷按键已改为 ${lbl}`, 800);
      return;
    }
    if ((panelMode === 'keys' || panelMode === 'more') && recordingKeyId) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.key === 'Escape') { recordingKeyId = null; renderPanel(); return; }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        const id = recordingKeyId;
        recordingKeyId = null;
        send({ type: 'key:set', id, combo: '' });
        return;
      }
      const k = codeKey(e.code);
      if (!k) return;
      const isMac = /Mac/i.test(navigator.platform || '');
      const mod = isMac ? e.metaKey : e.ctrlKey;
      const ctrl = isMac ? e.ctrlKey : false;
      if (!mod && !ctrl && !e.altKey && !/^F\d/.test(k)) return;
      const combo = (ctrl ? 'Ctrl+' : '') + (e.altKey ? 'Alt+' : '') + (e.shiftKey ? 'Shift+' : '') + (mod ? 'Mod+' : '') + k;
      const id = recordingKeyId;
      recordingKeyId = null;
      send({ type: 'key:set', id, combo });
      return;
    }
    if (e.isComposing) return;
    const typing = !!(e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT' || e.target.isContentEditable));
    // 考场计时器处于待输入时间状态时，即使焦点仍在侧边栏窗口，也直接透传数字/退格/回车/Esc 给计时器
    if (!typing && state?.examTimer?.editing && !e.metaKey && !e.ctrlKey && !e.altKey) {
      if (/^[0-9]$/.test(e.key) || e.key === 'Backspace' || e.key === 'Enter' || e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        send({ type: 'timer:key', key: e.key, refocusMain: e.key === 'Enter' || e.key === 'Escape' });
        return;
      }
    }
    const fwd = matchControllerForwardShortcut(e, typing);
    if (fwd) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat) {
        if (fwd.kind === 'action') {
          send({ type: 'action', action: fwd.action, refocusMain: fwd.action !== 'toggleLaser' && fwd.action !== 'toggleRecord' });
        } else if (fwd.kind === 'tool') {
          const t = fwd.tool;
          const refocusMain = t.id !== 'laser' && t.action !== 'sendWechat' && t.action !== 'switchXmind' && t.action !== 'toggleSidebar' && t.action !== 'toggleRecord';
          send({ type: 'tool:click', id: t.id, refocusMain, refocusMainBefore: t.action === 'timerEdit' });
        }
      }
      return;
    }
    if (!isDocked && matchesSidebarShortcut(e, typing)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat && api.toggleSidebar) api.toggleSidebar();
      return;
    }
    if (e.key === 'Escape') {
      if (toolCtxMenu) {
        e.preventDefault();
        e.stopImmediatePropagation();
        closeToolCtxMenu();
      } else if (panelMode) {
        e.preventDefault();
        e.stopImmediatePropagation();
        setPanel(null);
      } else if (state && state.laserOverlay) {
        e.preventDefault();
        e.stopImmediatePropagation();
        send({ type: 'action', action: 'toggleLaser', arg: false, refocusMain: false });
      } else if (!isDocked && api.escape) {
        e.preventDefault();
        e.stopImmediatePropagation();
        api.escape();
      }
    }
  }, true);

  $('#btn-manage').onclick = () => setPanel('manage');
  $('#btn-more').onclick = () => setPanel('more');
  $('#btn-pin').onclick = async () => {
    const next = !$('#btn-pin').classList.contains('on');
    const pinned = await api.setPinned(next);
    updatePinButton(pinned);
    showMiniToast(pinned ? '已强制置顶' : '已切回同层联动', 900);
  };
  $('#btn-launch-main').onclick = () => api.openMain();

  // 8 向窗口边缘与四角自由拉伸（支持上下左右及四边角拖动，自动记忆尺寸）
  document.querySelectorAll('#resize-layer .rz').forEach((handle) => {
    handle.addEventListener('pointerdown', async (e) => {
      if (e.button !== 0) return;
      const dir = handle.dataset.dir || '';
      if (!dir || !api.getBounds || !api.setBounds) return;
      e.preventDefault();
      e.stopPropagation();
      const start = await api.getBounds();
      if (!start) return;
      const sx = e.screenX;
      const sy = e.screenY;
      const hasW = dir.includes('w');
      const hasE = dir.includes('e');
      const hasN = dir.includes('n');
      const hasS = dir.includes('s');
      const onlyHoriz = (hasW || hasE) && !hasN && !hasS;
      const minW = start.minWidth || 210;
      const maxW = start.maxWidth || 1040;
      const minH = start.minHeight || 84;
      const maxH = start.maxHeight || 880;
      const pointerId = e.pointerId;
      try { handle.setPointerCapture(pointerId); } catch {}
      resizing = true;
      let latest = { x: start.x, y: start.y, width: start.width, height: start.height };
      let rafId = 0;

      const compute = (cx, cy) => {
        const dx = cx - sx;
        const dy = cy - sy;
        let x = start.x;
        let y = start.y;
        let w = start.width;
        let h = start.height;
        if (hasE) {
          w = Math.max(minW, Math.min(maxW, Math.round(start.width + dx)));
        } else if (hasW) {
          w = Math.max(minW, Math.min(maxW, Math.round(start.width - dx)));
          x = start.x + (start.width - w);
        }
        if (hasS) {
          h = Math.max(minH, Math.min(maxH, Math.round(start.height + dy)));
        } else if (hasN) {
          h = Math.max(minH, Math.min(maxH, Math.round(start.height - dy)));
          y = start.y + (start.height - h);
        } else if (onlyHoriz) {
          const natH = measureNaturalHeight();
          h = Math.max(minH, Math.min(maxH, Math.max(start.height, natH)));
        }
        return { x, y, width: w, height: h };
      };

      const onMove = (ev) => {
        latest = compute(ev.screenX, ev.screenY);
        if (rafId) return;
        rafId = requestAnimationFrame(() => {
          rafId = 0;
          api.setBounds(latest, {
            saveWidth: hasW || hasE,
            saveHeight: hasN || hasS,
            resetCompact: onlyHoriz,
            panelOpen: !!panelMode,
          });
        });
      };

      const onUp = async (ev) => {
        window.removeEventListener('pointermove', onMove, true);
        window.removeEventListener('pointerup', onUp, true);
        window.removeEventListener('pointercancel', onUp, true);
        try { handle.releasePointerCapture(pointerId); } catch {}
        if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
        latest = compute(ev.screenX, ev.screenY);
        const natH = measureNaturalHeight();
        const isCompact = (hasN || hasS) && !panelMode && latest.height < natH - 4;
        await api.setBounds(latest, {
          saveWidth: hasW || hasE,
          saveHeight: hasN || hasS,
          resetCompact: onlyHoriz,
          compact: isCompact,
          panelOpen: !!panelMode,
          commit: true,
        });
        resizing = false;
        if (onlyHoriz) syncWindowHeight();
      };

      window.addEventListener('pointermove', onMove, true);
      window.addEventListener('pointerup', onUp, true);
      window.addEventListener('pointercancel', onUp, true);
    });
  });

  // 窗口宽度因系统边缘拉伸变化时，自动按折行情况适配高度
  let lastWinW = window.innerWidth;
  window.addEventListener('resize', () => {
    if (resizing) return;
    if (window.innerWidth !== lastWinW) {
      lastWinW = window.innerWidth;
      syncWindowHeight();
    }
  });

  api.onState((s) => { state = s; connected = true; renderAll(); });
  api.onConn((p) => {
    connected = !!p.connected;
    if (p.state) state = p.state;
    renderAll();
  });
  api.onToast((p) => { if (p && p.msg) showMiniToast(p.msg, p.ms); });

  api.status().then((st) => {
    if (!st) return;
    connected = !!st.connected;
    if (st.state) state = st.state;
    updatePinButton(st.pinned !== false);
    renderAll();
  });
})();
