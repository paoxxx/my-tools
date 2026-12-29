/* 计时器：亚克力外壳＋LED 数字，悬浮在 Note Pro 窗口内。界面只用图标，不写中文
   点数字窗口输入时间（像微波炉：依次按 3、0、0 就是 03:00，回车确定，Esc 取消）；
   四个图标：开始／暂停、归零、倒计时／正计时、分圈 */
(function () {
  const SHELLS = ['#111214'];
  const LIGHTS = ['#FF2D2D', '#FFFFFF', '#FFB020', '#38D9FF'];
  const LAYOUT_SCALE = 0.75;
  const saved = (window.Store && window.Store.pref('timer')) || {};
  const cfg = Object.assign({ shell: SHELLS[0], light: LIGHTS[0], mode: 'down', dur: 600, remindMin: 5, v: 3 }, saved);
  const previousVersion = cfg.v;
  if (previousVersion < 2) {
    cfg.shell = SHELLS[0];
    cfg.light = LIGHTS.includes(cfg.light) ? cfg.light : LIGHTS[0];
    if (cfg.dur === 180) cfg.dur = 600;
  }
  // v3 只执行一次：将用户已保存的计时器尺寸同比缩小，并保持原中心位置。
  if (previousVersion === 2 && window.Store) {
    const layout = window.Store.pref('float:timer');
    if (layout && [layout.fx, layout.fy, layout.fw, layout.fh].every(Number.isFinite)) {
      window.Store.pref('float:timer', Object.assign({}, layout, {
        fx: layout.fx + layout.fw * (1 - LAYOUT_SCALE) / 2,
        fy: layout.fy + layout.fh * (1 - LAYOUT_SCALE) / 2,
        fw: layout.fw * LAYOUT_SCALE,
        fh: layout.fh * LAYOUT_SCALE,
      }));
    }
  }
  cfg.v = 3;
  if (!SHELLS.includes(cfg.shell)) cfg.shell = SHELLS[0];
  if (!LIGHTS.includes(cfg.light)) cfg.light = LIGHTS[0];
  cfg.remindMin = Math.max(1, Math.min(99, Math.round(Number(cfg.remindMin) || 5)));
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)).join(',');
  const persist = () => { if (window.Store) window.Store.pref('timer', cfg); };
  const NS = 'http://www.w3.org/2000/svg';
  const svgEl = (n, a) => { const e = document.createElementNS(NS, n); for (const k in a) e.setAttribute(k, a[k]); return e; };

  /* ---------- 七段数码管 ---------- */
  const T = 8, W = 40;
  const hseg = (x1, x2, y) => `${x1},${y} ${x1 + T / 2},${y - T / 2} ${x2 - T / 2},${y - T / 2} ${x2},${y} ${x2 - T / 2},${y + T / 2} ${x1 + T / 2},${y + T / 2}`;
  const vseg = (x, y1, y2) => `${x},${y1} ${x + T / 2},${y1 + T / 2} ${x + T / 2},${y2 - T / 2} ${x},${y2} ${x - T / 2},${y2 - T / 2} ${x - T / 2},${y1 + T / 2}`;
  const SEGS = { a: hseg(8, 32, 4), b: vseg(36, 8, 36), c: vseg(36, 44, 72), d: hseg(8, 32, 76), e: vseg(4, 44, 72), f: vseg(4, 8, 36), g: hseg(8, 32, 40) };
  const MAP = ['abcdef', 'bc', 'abdeg', 'abcdg', 'bcfg', 'acdfg', 'acdefg', 'abc', 'abcdefg', 'abcdfg'];
  const DX = [0, 48, 118, 166];

  const root = document.createElement('div');
  root.className = 'tm';
  root.innerHTML = `
    <section class="tm-laps" data-nodrag hidden>
      <div class="tm-laps-head" hidden>
        <span class="tm-laps-count"></span>
        <button type="button" class="tm-laps-copy" title="复制分段计时纯文字（可粘贴到白板或微信）" aria-label="复制分段计时纯文字"><i class="ti ti-copy"></i></button>
      </div>
      <div class="tm-laps-list"></div>
    </section>
    <button class="tm-laps-toggle" data-nodrag hidden title="展开分圈记录" aria-label="展开分圈记录"><i class="ti ti-chevron-up"></i></button>
    <div class="tm-lcd"><svg class="tm-svg" viewBox="0 0 220 80" preserveAspectRatio="xMidYMid meet"></svg><input class="tm-in" inputmode="numeric" autocomplete="off" spellcheck="false"></div>
    <div class="tm-bar">
      <button class="tm-b tm-go"><i class="ti ti-player-play"></i></button>
      <button class="tm-b tm-rs"><i class="ti ti-rotate"></i></button>
      <button class="tm-b tm-md"><i class="ti ti-hourglass-high"></i></button>
      <button class="tm-b tm-lp" title="记录分圈"><i class="ti ti-flag"></i></button>
    </div>
    <div class="tm-reminder" data-nodrag role="status" aria-live="polite" hidden></div>`;
  const $ = (s) => root.querySelector(s);
  const lcd = $('.tm-lcd'), svg = $('.tm-svg'), inp = $('.tm-in'), reminder = $('.tm-reminder');

  /* ---------- 右键设置菜单：后续计时器设置继续作为一级项目加入这里 ---------- */
  const settingsMenu = document.createElement('section');
  settingsMenu.className = 'tm-settings-menu';
  settingsMenu.setAttribute('role', 'menu');
  settingsMenu.setAttribute('aria-label', '计时器设置');
  settingsMenu.hidden = true;
  settingsMenu.innerHTML = `
    <header><i class="ti ti-settings"></i><span>计时器设置</span></header>
    <div class="tm-settings-item tm-settings-light" role="menuitem">
      <span class="tm-settings-copy"><b>LED 灯光颜色</b><small>选择后立即预览并自动保存</small></span>
      <div class="tm-led-options" role="radiogroup" aria-label="LED 灯光颜色">
        <button class="tm-led-color" data-light="#FF2D2D" role="radio" title="红光"><span style="--led:#FF2D2D"></span>红光</button>
        <button class="tm-led-color" data-light="#FFFFFF" role="radio" title="白光"><span style="--led:#FFFFFF"></span>白光</button>
        <button class="tm-led-color" data-light="#FFB020" role="radio" title="琥珀光"><span style="--led:#FFB020"></span>琥珀</button>
        <button class="tm-led-color" data-light="#38D9FF" role="radio" title="青光"><span style="--led:#38D9FF"></span>青光</button>
      </div>
    </div>
    <label class="tm-settings-item" role="menuitem">
      <span class="tm-settings-copy"><b>剩余时间提醒</b><small>最后几分钟开始逐分钟提醒</small></span>
      <span class="tm-settings-number"><input type="number" min="1" max="99" step="1" inputmode="numeric" aria-label="剩余时间提醒分钟数"><em>分钟</em></span>
    </label>
    <footer>在计时器表面点击右键可再次打开</footer>`;
  document.body.appendChild(settingsMenu);
  const remindInput = settingsMenu.querySelector('input');
  const lightButtons = Array.from(settingsMenu.querySelectorAll('.tm-led-color'));
  function closeSettingsMenu() { settingsMenu.hidden = true; }
  function updateLightChoices() {
    lightButtons.forEach((button) => {
      const selected = button.dataset.light === cfg.light;
      button.classList.toggle('on', selected);
      button.setAttribute('aria-checked', String(selected));
    });
  }
  function saveReminderMinutes() {
    const value = Math.max(1, Math.min(99, Math.round(Number(remindInput.value) || cfg.remindMin)));
    cfg.remindMin = value;
    remindInput.value = String(value);
    persist();
    reminderMinute = 0;
    show(true);
  }
  function openSettingsMenu(e) {
    e.preventDefault();
    e.stopPropagation();
    remindInput.value = String(cfg.remindMin);
    updateLightChoices();
    settingsMenu.hidden = false;
    const rect = settingsMenu.getBoundingClientRect();
    const left = Math.max(8, Math.min(e.clientX + 6, window.innerWidth - rect.width - 8));
    const top = Math.max(8, Math.min(e.clientY + 6, window.innerHeight - rect.height - 8));
    settingsMenu.style.left = left + 'px';
    settingsMenu.style.top = top + 'px';
    remindInput.focus();
    remindInput.select();
  }
  remindInput.addEventListener('change', saveReminderMinutes);
  lightButtons.forEach((button) => button.addEventListener('click', () => {
    cfg.light = button.dataset.light;
    persist();
    apply();
    updateLightChoices();
  }));
  remindInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); saveReminderMinutes(); closeSettingsMenu(); }
    else if (e.key === 'Escape') { e.preventDefault(); closeSettingsMenu(); }
    e.stopPropagation();
  });
  settingsMenu.addEventListener('contextmenu', (e) => e.preventDefault());
  document.addEventListener('pointerdown', (e) => {
    if (!settingsMenu.hidden && !settingsMenu.contains(e.target)) closeSettingsMenu();
  }, true);
  window.addEventListener('blur', closeSettingsMenu);
  const g = svgEl('g', { transform: 'translate(9,0) skewX(-6)' });
  svg.appendChild(g);
  const digits = DX.map((x) => {
    const grp = svgEl('g', { transform: `translate(${x},0)` });
    const segs = {};
    for (const k in SEGS) { const p = svgEl('polygon', { points: SEGS[k], class: 'seg' }); grp.appendChild(p); segs[k] = p; }
    g.appendChild(grp);
    return segs;
  });
  const dots = [28, 52].map((y) => { const c = svgEl('circle', { cx: 103, cy: y, r: 4.6, class: 'seg on' }); g.appendChild(c); return c; });
  function drawDigits(str) {
    digits.forEach((segs, i) => {
      const on = MAP[+str[i]] || '';
      for (const k in segs) segs[k].classList.toggle('on', on.includes(k));
    });
  }

  /* ---------- 计时逻辑 ---------- */
  let running = false, t0 = 0, base = cfg.mode === 'down' ? cfg.dur : 0, timer = null, shown = '', editing = false, doneT = 0, editStartedAt = 0;
  let countdownStarted = false, reminderMinute = 0;
  let laps = [], lapElapsed = 0, lapStarted = 0, lastLapElapsed = 0, lapsOpen = false;
  function notifyChange() {
    document.dispatchEvent(new CustomEvent('notepro-timer-change'));
  }
  const cur = () => {
    if (!running) return base;
    const d = (Date.now() - t0) / 1000;
    return cfg.mode === 'down' ? Math.max(0, base - d) : Math.min(5999, base + d);
  };
  const whole = (v) => (cfg.mode === 'down' ? Math.ceil(v - 1e-6) : Math.floor(v + 1e-6));
  const fmt = (s) => { s = Math.max(0, Math.min(5999, s)); return String(Math.floor(s / 60)).padStart(2, '0') + String(s % 60).padStart(2, '0'); };
  function updateReminder(seconds) {
    const minute = Math.ceil(seconds / 60);
    const visible = cfg.mode === 'down' && countdownStarted && seconds > 0 && minute <= cfg.remindMin;
    if (!visible) {
      reminder.hidden = true;
      root.classList.remove('reminder-pulse');
      reminderMinute = 0;
      return;
    }
    if (minute === reminderMinute) return;
    reminderMinute = minute;
    reminder.hidden = false;
    reminder.textContent = `提示：剩余时间${minute}分钟。`;
    root.classList.remove('reminder-pulse');
    void root.offsetWidth;
    root.classList.add('reminder-pulse');
  }
  root.addEventListener('animationend', (e) => {
    if (e.target !== root || e.animationName !== 'tm-shell-reminder-pulse') return;
    root.classList.remove('reminder-pulse');
    reminder.hidden = true;
  });
  function show(force) {
    if (editing) return;
    const seconds = whole(cur());
    const s = fmt(seconds);
    if (s !== shown || force) { shown = s; drawDigits(s); }
    // 红点跟随显示秒数同步切换：每个亮／灭状态保持完整一秒。
    const blink = running && seconds % 2 === 1;
    dots.forEach((d) => d.classList.toggle('on', !blink));
    updateReminder(seconds);
  }
  function setIcons() {
    $('.tm-go i').className = 'ti ' + (running ? 'ti-player-pause' : 'ti-player-play');
    $('.tm-md i').className = 'ti ' + (cfg.mode === 'down' ? 'ti-hourglass-high' : 'ti-stopwatch');
    updateLapToggle();
  }
  function updateLapToggle() {
    const toggle = $('.tm-laps-toggle');
    toggle.hidden = false;
    toggle.title = lapsOpen ? '收起分圈记录' : '展开分圈记录';
    toggle.setAttribute('aria-label', toggle.title);
    toggle.querySelector('i').className = 'ti ' + (lapsOpen ? 'ti-chevron-down' : 'ti-chevron-up');
  }
  const lapNow = () => lapElapsed + (running ? performance.now() - lapStarted : 0);
  const fmtLap = (ms) => {
    const cs = Math.max(0, Math.floor(ms / 10));
    const min = Math.floor(cs / 6000);
    const sec = Math.floor(cs / 100) % 60;
    return String(min).padStart(2, '0') + ':' + String(sec).padStart(2, '0') + '.' + String(cs % 100).padStart(2, '0');
  };
  function sizeLapPanel() {
    const panel = $('.tm-laps');
    const host = root.closest('.fpanel');
    if (!host || panel.hidden) return;
    const top = host.getBoundingClientRect().top;
    panel.style.setProperty('--lap-max', Math.max(32, top - 20) + 'px');
  }
  function lapExtremes() {
    let shortest = -1, longest = -1;
    if (laps.length > 1) {
      const values = laps.map((lap) => lap.duration);
      shortest = values.indexOf(Math.min(...values));
      longest = values.indexOf(Math.max(...values));
      if (values[shortest] === values[longest]) shortest = longest = -1;
    }
    return { shortest, longest };
  }
  function formatLapsText() {
    if (!laps.length) return '';
    const { shortest, longest } = lapExtremes();
    return laps.map((lap, index) => {
      const tag = index === shortest ? '（最短）' : (index === longest ? '（最长）' : '');
      return `分段 ${index + 1}  ${fmtLap(lap.duration)}${tag}`;
    }).join('\n');
  }
  let copyAckTimer = 0;
  async function copyLapsText() {
    const text = formatLapsText();
    if (!text) return { ok: false, count: 0, text: '' };
    let copied = false;
    try {
      if (window.api && window.api.writeClipText) {
        copied = !!(await window.api.writeClipText(text));
      }
    } catch { /* 回退浏览器剪贴板 */ }
    if (!copied && navigator.clipboard && navigator.clipboard.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        copied = true;
      } catch { /* 忽略 */ }
    }
    if (copied) {
      const btn = $('.tm-laps-copy');
      if (btn) {
        btn.classList.add('copied');
        const ic = btn.querySelector('i');
        if (ic) ic.className = 'ti ti-check';
        clearTimeout(copyAckTimer);
        copyAckTimer = setTimeout(() => {
          btn.classList.remove('copied');
          const icon = btn.querySelector('i');
          if (icon) icon.className = 'ti ti-copy';
        }, 1200);
      }
    }
    return { ok: copied, count: laps.length, text };
  }
  function renderLaps() {
    const list = $('.tm-laps-list');
    const head = $('.tm-laps-head');
    const countEl = $('.tm-laps-count');
    if (head) head.hidden = laps.length === 0;
    if (countEl) countEl.textContent = laps.length ? `共 ${laps.length} 段` : '';
    list.innerHTML = '';
    const { shortest, longest } = lapExtremes();
    laps.forEach((lap, index) => {
      const row = document.createElement('div');
      row.className = 'tm-lap-row';
      const badge = index === shortest ? '<small>最短</small>' : (index === longest ? '<small>最长</small>' : '');
      row.innerHTML = `<span>分段 ${index + 1}${badge}</span><time>${fmtLap(lap.duration)}</time>`;
      list.appendChild(row);
    });
  }
  function setLapsOpen(open) {
    lapsOpen = !!open;
    $('.tm-laps').hidden = !lapsOpen;
    root.classList.toggle('laps-open', lapsOpen);
    $('.tm-lp').classList.toggle('on', lapsOpen);
    updateLapToggle();
    if (lapsOpen) {
      renderLaps();
      requestAnimationFrame(() => { sizeLapPanel(); $('.tm-laps-list').scrollTop = 0; });
    }
    notifyChange();
  }
  function clearLaps() {
    laps = []; lapElapsed = 0; lapStarted = 0; lastLapElapsed = 0;
    setLapsOpen(false); renderLaps();
  }
  function markLap() {
    if (!running) return;
    const total = lapNow();
    const duration = total - lastLapElapsed;
    if (duration < 10) return;
    laps.push({ duration, total });
    lastLapElapsed = total;
    renderLaps();
    updateLapToggle();
    notifyChange();
  }
  function stopTick() { clearInterval(timer); timer = null; }
  function clearDone() { clearTimeout(doneT); lcd.classList.remove('done'); }
  function start() {
    if (editing) endEdit(true);
    if (cfg.mode === 'down' && base <= 0) { base = cfg.dur; clearLaps(); }
    clearDone();
    setLapsOpen(false);
    countdownStarted = cfg.mode === 'down';
    running = true; t0 = Date.now(); lapStarted = performance.now();
    stopTick(); timer = setInterval(tick, 100);
    setIcons(); show(true); notifyChange();
  }
  function pause() { base = cur(); lapElapsed = lapNow(); running = false; stopTick(); setIcons(); show(true); notifyChange(); }
  function reset() {
    if (editing) endEdit(false);
    running = false; stopTick(); clearDone();
    countdownStarted = false;
    base = cfg.mode === 'down' ? cfg.dur : 0;
    clearLaps();
    setIcons(); show(true); notifyChange();
  }
  function tick() {
    if (cfg.mode === 'down' && cur() <= 0) {
      lapElapsed = lapNow(); running = false; countdownStarted = false; base = 0; stopTick(); setIcons(); show(true);
      lcd.classList.add('done');
      doneT = setTimeout(() => lcd.classList.remove('done'), 6000);
      notifyChange();
      return;
    }
    if (cfg.mode === 'up' && cur() >= 5999) { pause(); return; }
    show();
  }

  /* ---------- 输入时间 ---------- */
  function drawTyped() { const v = inp.value; drawDigits(('0000' + v).slice(-4)); }
  function focusEditInput() {
    if (!editing) return;
    try { inp.focus({ preventScroll: true }); } catch { try { inp.focus(); } catch {} }
  }
  function startEdit(opts = {}) {
    if (editing) {
      focusEditInput();
      return;
    }
    // 从侧边栏「设置时间」进入时，无论当前是否正在计时或处于正计时，都自动暂停并切到倒计时待输入态
    if (opts.forceMode || opts.fromRemote) {
      if (running) pause();
      if (cfg.mode !== 'down') {
        cfg.mode = 'down';
        persist();
        countdownStarted = false;
        base = cfg.dur;
        clearLaps();
        setIcons();
      }
      if (window.Float && !window.Float.isVisible('timer')) window.Float.show('timer');
    } else if (running || cfg.mode !== 'down') {
      return;
    }
    clearDone();
    setLapsOpen(false);
    editing = true;
    editStartedAt = performance.now();
    lcd.classList.add('edit');
    root.classList.add('editing');
    dots.forEach((d) => d.classList.add('on'));
    inp.value = '';
    drawTyped();
    focusEditInput();
    requestAnimationFrame(focusEditInput);
    setTimeout(focusEditInput, 60);
    notifyChange();
  }
  function endEdit(ok) {
    if (!editing) return;
    editing = false;
    lcd.classList.remove('edit');
    root.classList.remove('editing');
    const v = inp.value.replace(/\D/g, '').slice(-4);
    inp.value = '';
    if (ok && v) {
      const n = parseInt(v, 10), total = Math.floor(n / 100) * 60 + (n % 100);
      if (total > 0) { cfg.dur = Math.min(5999, total); base = cfg.dur; countdownStarted = false; persist(); }
    }
    show(true);
    notifyChange();
  }
  function handleEditKey(key) {
    if (!editing) return false;
    if (/^[0-9]$/.test(key)) {
      inp.value = (inp.value + key).replace(/\D/g, '').slice(-4);
      drawTyped();
      notifyChange();
      return true;
    }
    if (key === 'Backspace') {
      inp.value = inp.value.slice(0, -1);
      drawTyped();
      notifyChange();
      return true;
    }
    if (key === 'Enter') {
      endEdit(true);
      try { inp.blur(); } catch {}
      return true;
    }
    if (key === 'Escape') {
      endEdit(false);
      try { inp.blur(); } catch {}
      return true;
    }
    return false;
  }
  inp.addEventListener('input', () => {
    inp.value = inp.value.replace(/\D/g, '').slice(-4);
    drawTyped();
    notifyChange();
  });
  inp.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); e.stopImmediatePropagation(); endEdit(true); inp.blur(); return; }
    if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); endEdit(false); inp.blur(); return; }
    e.stopPropagation();
  });
  inp.addEventListener('blur', () => {
    if (!editing) return;
    // 跨窗口聚焦切换瞬间允许短时失焦，避免刚点侧边栏「设置时间」就退出闪动待输入态
    if (performance.now() - editStartedAt < 350) {
      setTimeout(focusEditInput, 20);
      return;
    }
    endEdit(true);
  });
  // 计时器处于待输入时间状态时，在捕获阶段优先接管数字/退格/回车/Esc，防止被工具栏数字快捷键拦截
  document.addEventListener('keydown', (e) => {
    if (!editing || e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.target === inp) return;
    if (handleEditKey(e.key)) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  }, true);
  lcd.addEventListener('click', () => startEdit({ forceMode: false }));

  /* ---------- 按钮 ---------- */
  function toggleMode() {
    if (editing) endEdit(false);
    cfg.mode = cfg.mode === 'down' ? 'up' : 'down';
    persist();
    reset();
  }
  function handleLapAction() {
    if (running) markLap();
    else if (laps.length > 0) setLapsOpen(!lapsOpen);
  }
  $('.tm-go').onclick = () => { if (running) pause(); else start(); };
  $('.tm-rs').onclick = reset;
  $('.tm-md').onclick = toggleMode;
  $('.tm-lp').onclick = markLap;
  $('.tm-laps-copy').onclick = (e) => {
    e.preventDefault();
    e.stopPropagation();
    copyLapsText();
  };
  root.addEventListener('contextmenu', openSettingsMenu);
  // 展开按钮位于可拖动悬浮层的边缘；用整条上沿作为点击热区，避免点击被拖动手势抢走。
  root.addEventListener('click', (e) => {
    if (e.target.closest('.tm-laps')) return;
    const rect = root.getBoundingClientRect();
    const onButton = !!e.target.closest('.tm-laps-toggle');
    const onTopEdge = e.clientY >= rect.top && e.clientY <= rect.top + Math.max(16, rect.height * 0.11);
    if (!onButton && !onTopEdge) return;
    e.preventDefault();
    e.stopPropagation();
    setLapsOpen(!lapsOpen);
  }, true);

  /* ---------- LED 皮肤 ---------- */
  function apply() {
    root.style.setProperty('--sh', rgb(cfg.shell));
    root.style.setProperty('--light', cfg.light);
    root.style.setProperty('--light-rgb', rgb(cfg.light));
    root.classList.toggle('lightshell', cfg.shell === '#FFFFFF' || cfg.shell === '#FFD60A');
  }
  window.addEventListener('resize', sizeLapPanel);

  /* ---------- 对外联动 API（供侧边栏控制器按钮联动） ---------- */
  window.Timer = {
    getState: () => ({
      visible: !!(window.Float && window.Float.isVisible('timer')),
      running,
      mode: cfg.mode,
      dur: cfg.dur,
      editing,
      typed: editing ? inp.value : '',
      lapsOpen,
      lapCount: laps.length,
    }),
    isEditing: () => editing,
    toggleStart: () => { if (running) pause(); else start(); },
    reset,
    toggleMode,
    lap: handleLapAction,
    toggleLaps: () => setLapsOpen(!lapsOpen),
    startEdit: (opts) => startEdit(Object.assign({ forceMode: true }, opts || {})),
    toggleEdit: (opts) => {
      if (editing) {
        if (inp.value) endEdit(true);
        else endEdit(false);
      } else {
        startEdit(Object.assign({ forceMode: true }, opts || {}));
      }
    },
    handleEditKey,
    endEdit,
    getLapsText: formatLapsText,
    copyLapsText,
  };

  /* ---------- 挂到悬浮层 ---------- */
  persist(); apply(); setIcons(); show(true);
  window.Float.create('timer', { content: root, w: 270, aspect: 0.59, minW: 170, em: 32, layer: 10, cls: 'fp-timer', contain: true, outsetBottomRatio: 0.18, onResize: sizeLapPanel, onHide: () => { if (editing) endEdit(false); setLapsOpen(false); closeSettingsMenu(); notifyChange(); }, onShow: () => { notifyChange(); } });
})();
