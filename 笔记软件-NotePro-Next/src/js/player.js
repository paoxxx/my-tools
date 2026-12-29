/* Apple QuickTime 风格隐私视频播放器 + 无极逐帧快进退 + 双指缩放 + 微信风帧上标注画板 */
(() => {
  const RATES = [0.75, 1, 1.25, 1.5, 2];
  const FRAME_SEC = 1 / 30;
  const SVGNS = 'http://www.w3.org/2000/svg';
  const DRAW_WIDTHS = [3, 5, 8];
  const TEXT_SIZES = [20, 28, 38];
  const DEFAULT_COLORS = ['#FF1E1E', '#0099FF', '#00D26A', '#FFD400', '#FF8800', '#B24BFF', '#FFFFFF', '#111111'];
  const DEFAULT_VP_TOOLS = ['arrow', 'pen', 'hand', 'rect', 'circle', 'text'];

  const root = document.getElementById('video-player');
  if (!root) return;

  const $ = (s) => root.querySelector(s);
  const stage = $('.vp-stage');
  const canvas = $('#vp-canvas');
  const video = $('#vp-video');
  const drawSvg = $('#vp-draw-svg');
  const drawTextLayer = $('#vp-draw-text');
  const scrollXEl = $('.vp-scroll-x');
  const scrollXBar = scrollXEl ? scrollXEl.querySelector('span') : null;
  const scrollYEl = $('.vp-scroll-y');
  const scrollYBar = scrollYEl ? scrollYEl.querySelector('span') : null;
  const posterImg = $('#vp-poster-img');
  const bigPlay = $('.vp-big-play');
  const playBtn = $('[data-vp="play"]');
  const backBtn = $('[data-vp="back"]');
  const fwdBtn = $('[data-vp="fwd"]');
  const muteBtn = $('[data-vp="mute"]');
  const volInput = $('#vp-volume');
  const rateBtn = $('[data-vp="rate"]');
  const rateMenu = $('.vp-rate-menu');
  const closeBtns = root.querySelectorAll('[data-vp="close"]');
  const scrub = $('.vp-scrub');
  const fillEl = $('.vp-fill');
  const bufEl = $('.vp-buf');
  const thumbEl = $('.vp-thumb');
  const hoverTip = $('.vp-hover-tip');
  const curEl = $('#vp-cur');
  const durEl = $('#vp-dur');
  const hud = $('.vp-hud');

  let currentItem = null;
  let cachedLatest = null;
  let preloadedPoster = '';
  let state = 'ready'; // 'ready' | 'playing' | 'paused'
  let dragging = false;
  let wasPlayingBeforeDrag = false;
  let hudTimer = 0;
  let hudSticky = false; // 点击暂停 / 空格暂停 / 勾画轻点时保持控制栏常显，落笔或续播后解除
  let pointerInBottomZone = false;
  let lastVolume = 1;
  let playbackRate = Number(window.Store && window.Store.pref('vpRate')) || 1;
  if (!RATES.includes(playbackRate)) playbackRate = 1;
  let stateChangeCb = null;
  let pendingSeekSec = null;
  let pendingAutoPlay = false;
  let lastVpTimePushAt = 0;

  function pushTimeToSidebar(force) {
    if (!window.api || !window.api.pushVpTime) return;
    const now = performance.now();
    if (!force && now - lastVpTimePushAt < 120) return;
    lastVpTimePushAt = now;
    window.api.pushVpTime({
      active: !!root.open,
      videoId: currentItem ? currentItem.id : '',
      currentTime: Number.isFinite(video.currentTime) ? video.currentTime : 0,
      duration: videoDuration(),
      playing: state === 'playing',
    });
  }

  // 双指缩放与平移状态（画面与标注一体锁定同步）
  let view = { x: 0, y: 0, z: 1 };
  let scrollBarTimer = 0;

  function loadVpPrefs() {
    const raw = (window.Store && window.Store.pref('vpPrefsV1')) || {};
    const validTools = new Set(DEFAULT_VP_TOOLS);
    const savedOrder = Array.isArray(raw.toolOrder) ? raw.toolOrder.filter((id, i, a) => validTools.has(id) && a.indexOf(id) === i) : [];
    const toolOrder = savedOrder.concat(DEFAULT_VP_TOOLS.filter((id) => !savedOrder.includes(id)));
    const colors = Array.isArray(raw.colors) && raw.colors.length >= 6
      ? raw.colors.slice(0, 8).map((c, i) => (typeof c === 'string' && c.startsWith('#') ? c : DEFAULT_COLORS[i]))
      : DEFAULT_COLORS.slice();
    while (colors.length < DEFAULT_COLORS.length) colors.push(DEFAULT_COLORS[colors.length]);
    const tool = validTools.has(raw.tool) ? raw.tool : toolOrder[0];
    const color = typeof raw.color === 'string' && raw.color.startsWith('#') ? raw.color : colors[0];
    const widthIdx = [0, 1, 2].includes(raw.widthIdx) ? raw.widthIdx : 1;
    const textSizeIdx = [0, 1, 2].includes(raw.textSizeIdx) ? raw.textSizeIdx : 1;
    return { toolOrder, tool, color, colors, widthIdx, textSizeIdx };
  }

  const initPrefs = loadVpPrefs();

  // 帧上标注状态（持久化记住颜色、笔刷粗细、字号、工具顺序与上次所选工具）
  const anno = {
    active: false,
    tool: initPrefs.tool, // 默认优先 'arrow'，按偏好记忆
    toolOrder: initPrefs.toolOrder,
    color: initPrefs.color,
    widthIdx: initPrefs.widthIdx,
    textSizeIdx: initPrefs.textSizeIdx,
    colors: initPrefs.colors,
    items: [], // { kind:'svg', el } | { kind:'text', el }
  };

  function saveVpPrefs() {
    if (!window.Store || !window.Store.pref) return;
    window.Store.pref('vpPrefsV1', {
      toolOrder: anno.toolOrder.slice(),
      tool: anno.tool,
      color: anno.color,
      colors: anno.colors.slice(),
      widthIdx: anno.widthIdx,
      textSizeIdx: anno.textSizeIdx,
    });
  }
  let drawingAct = null;
  let editingTxtEl = null;
  let suppressNextStageClick = false;

  // 无刷电机式逐帧无极快进退状态
  const shuttle = {
    dir: 0, // -1 | 0 | 1
    raf: 0,
    startedAt: 0,
    lastFrameAt: 0,
    lastSeekAt: 0,
    targetTime: 0,
  };

  function emitState() {
    if (typeof stateChangeCb === 'function') stateChangeCb();
  }

  function fmtTime(sec, precise) {
    if (!Number.isFinite(sec) || sec < 0) return '00:00';
    const s = Math.floor(sec);
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    const pad = (n) => String(n).padStart(2, '0');
    const base = h > 0 ? `${h}:${pad(m)}:${pad(r)}` : `${pad(m)}:${pad(r)}`;
    if (precise) {
      const tenth = Math.floor((sec - s) * 10);
      return `${base}.${tenth}`;
    }
    return base;
  }

  function videoDuration() {
    if (Number.isFinite(video.duration) && video.duration > 0) return video.duration;
    return (currentItem && currentItem.duration) || 0;
  }

  function flashScrollbars() {
    if (view.z <= 1.01) {
      root.classList.remove('vp-scrolling');
      clearTimeout(scrollBarTimer);
      return;
    }
    root.classList.add('vp-scrolling');
    clearTimeout(scrollBarTimer);
    scrollBarTimer = setTimeout(() => root.classList.remove('vp-scrolling'), 780);
  }

  function applyView() {
    if (!canvas) return;
    const W = stage.clientWidth || window.innerWidth || 1;
    const H = stage.clientHeight || window.innerHeight || 1;
    if (view.z <= 1.005) {
      view = { x: 0, y: 0, z: 1 };
    } else {
      const minX = W - W * view.z;
      const minY = H - H * view.z;
      view.x = Math.max(minX, Math.min(0, view.x));
      view.y = Math.max(minY, Math.min(0, view.y));
    }
    canvas.style.transform = `translate(${view.x.toFixed(1)}px, ${view.y.toFixed(1)}px) scale(${view.z.toFixed(4)})`;
    root.classList.toggle('vp-pannable', !anno.active && view.z > 1.01);

    const zoomed = view.z > 1.01;
    if (scrollXEl && scrollXBar) {
      scrollXEl.classList.toggle('visible', zoomed);
      if (zoomed) {
        const wPct = Math.max(12, Math.min(100, (100 / view.z)));
        const maxPanX = Math.max(1, W * view.z - W);
        const ratioX = Math.max(0, Math.min(1, -view.x / maxPanX));
        scrollXBar.style.width = wPct.toFixed(1) + '%';
        scrollXBar.style.left = (ratioX * (100 - wPct)).toFixed(1) + '%';
      }
    }
    if (scrollYEl && scrollYBar) {
      scrollYEl.classList.toggle('visible', zoomed);
      if (zoomed) {
        const hPct = Math.max(12, Math.min(100, (100 / view.z)));
        const maxPanY = Math.max(1, H * view.z - H);
        const ratioY = Math.max(0, Math.min(1, -view.y / maxPanY));
        scrollYBar.style.height = hPct.toFixed(1) + '%';
        scrollYBar.style.top = (ratioY * (100 - hPct)).toFixed(1) + '%';
      }
    }
  }

  function resetZoom() {
    view = { x: 0, y: 0, z: 1 };
    applyView();
    emitState();
  }

  function screenToCanvas(clientX, clientY) {
    const r = stage.getBoundingClientRect();
    return {
      x: (clientX - r.left - view.x) / view.z,
      y: (clientY - r.top - view.y) / view.z,
    };
  }

  function bottomHotZoneHeight() {
    const h = (stage && stage.clientHeight) || window.innerHeight || 720;
    return Math.max(180, Math.round(h * 0.22));
  }

  function isInBottomZone(clientY) {
    if (!stage || !Number.isFinite(clientY)) return false;
    const r = stage.getBoundingClientRect();
    if (!r.height) return false;
    return (r.bottom - clientY) <= bottomHotZoneHeight();
  }

  function hideHud() {
    clearTimeout(hudTimer);
    hudSticky = false;
    root.classList.add('hud-hidden');
  }

  function syncAnnotateClasses() {
    root.classList.toggle('annotating', anno.active);
    root.classList.toggle('anno-text', anno.active && anno.tool === 'text');
    root.classList.toggle('vp-pannable', !anno.active && view.z > 1.01);
    if (anno.active) {
      hideHud();
    } else if (state !== 'playing') {
      revealHud({ sticky: true });
    } else {
      scheduleHideHud(1400);
    }
    emitState();
  }

  function finishEditingText() {
    if (!editingTxtEl) return;
    const el = editingTxtEl;
    editingTxtEl = null;
    el.contentEditable = 'false';
    el.classList.remove('editing');
    const txt = (el.innerText || '').replace(/\s+$/, '');
    if (!txt) {
      el.remove();
      anno.items = anno.items.filter((it) => it.el !== el);
      emitState();
    }
  }

  function clearAnnotations() {
    finishEditingText();
    if (drawSvg) drawSvg.innerHTML = '';
    if (drawTextLayer) drawTextLayer.innerHTML = '';
    anno.items = [];
    emitState();
  }

  function undoAnnotation() {
    finishEditingText();
    const last = anno.items.pop();
    if (last && last.el) last.el.remove();
    emitState();
  }

  function enterAnnotate(tool) {
    if (!root.open || !currentItem) return;
    stopShuttle();
    if (tool === 'hand') {
      exitAnnotate(false);
      return;
    }
    // 无论当前是在播放、暂停还是待播放模糊态，切入画板标注立即暂停定格当前帧
    if (state === 'ready') {
      setState('paused', { hideHud: true });
    } else if (state === 'playing') {
      video.pause();
      setState('paused', { hideHud: true });
    }
    if (tool) anno.tool = tool;
    else if (anno.tool === 'hand') anno.tool = anno.toolOrder.find((id) => id !== 'hand') || 'arrow';
    anno.active = true;
    saveVpPrefs();
    syncAnnotateClasses();
    if (!editingTxtEl) root.focus({ preventScroll: true });
  }

  function exitAnnotate(clearAll) {
    finishEditingText();
    anno.active = false;
    anno.tool = 'hand';
    saveVpPrefs();
    if (clearAll) clearAnnotations();
    syncAnnotateClasses();
  }

  // 自动清屏：换帧或继续播放时清空上一帧勾画，同时保留用户当前选中的画笔工具（下次直接在画面一划即自动定格绘制）
  function autoClearOnMotion() {
    if (anno.items.length || editingTxtEl) clearAnnotations();
  }

  function setState(next, opts = {}) {
    state = next;
    root.dataset.state = next;
    const playing = next === 'playing';
    playBtn.querySelector('i').className = 'ti ' + (playing ? 'ti-player-pause' : 'ti-player-play');
    playBtn.title = playing ? '暂停（空格）' : '播放（空格）';
    if (next === 'ready') {
      clearTimeout(hudTimer);
      hudSticky = true;
      root.classList.remove('hud-hidden');
    } else if (!playing) {
      clearTimeout(hudTimer);
      if (opts.hideHud) {
        hudSticky = false;
        root.classList.add('hud-hidden');
      } else if (opts.keepHud !== false) {
        hudSticky = true;
        root.classList.remove('hud-hidden');
      }
    } else {
      hudSticky = false;
      scheduleHideHud(1500);
    }
    emitState();
  }

  function revealHud(opts = {}) {
    if (!root.open) return;
    clearTimeout(hudTimer);
    if (opts.sticky) hudSticky = true;
    root.classList.remove('hud-hidden');
    if (!hudSticky) {
      scheduleHideHud(opts.delay || 1200);
    }
  }

  function scheduleHideHud(delay = 1200) {
    clearTimeout(hudTimer);
    if (state === 'ready' || dragging || !rateMenu.hidden || hudSticky || pointerInBottomZone) return;
    if (state !== 'playing' && !anno.active) return;
    hudTimer = setTimeout(() => {
      if (
        state !== 'ready' &&
        !dragging &&
        rateMenu.hidden &&
        !hudSticky &&
        !pointerInBottomZone &&
        !hud.matches(':hover') &&
        (state === 'playing' || anno.active)
      ) {
        root.classList.add('hud-hidden');
      }
    }, delay);
  }

  function updateProgress(forceTime, precise) {
    const dur = videoDuration();
    const cur = forceTime !== undefined ? forceTime : (video.currentTime || 0);
    const pct = dur > 0 ? Math.max(0, Math.min(100, (cur / dur) * 100)) : 0;
    fillEl.style.width = pct + '%';
    thumbEl.style.left = pct + '%';
    curEl.textContent = fmtTime(cur, precise);
    durEl.textContent = fmtTime(dur, false);

    if (video.buffered && video.buffered.length && dur > 0) {
      const end = video.buffered.end(video.buffered.length - 1);
      bufEl.style.width = Math.max(0, Math.min(100, (end / dur) * 100)) + '%';
    }
  }

  function syncVolumeUI() {
    const muted = video.muted || video.volume === 0;
    volInput.value = muted ? '0' : String(video.volume);
    muteBtn.querySelector('i').className = 'ti ' + (muted ? 'ti-volume-off' : (video.volume < 0.5 ? 'ti-volume-2' : 'ti-volume'));
    muteBtn.title = muted ? '取消静音' : '静音';
  }

  function applyRate(r) {
    playbackRate = RATES.includes(r) ? r : 1;
    video.playbackRate = playbackRate;
    rateBtn.textContent = (playbackRate === 1 ? '1x' : playbackRate + 'x');
    rateMenu.querySelectorAll('.vp-rate-opt').forEach((b) => {
      b.classList.toggle('on', Number(b.dataset.rate) === playbackRate);
    });
    if (window.Store) window.Store.pref('vpRate', playbackRate);
  }

  function renderRateMenu() {
    rateMenu.innerHTML = RATES.map((r) => `<button type="button" class="vp-rate-opt${r === playbackRate ? ' on' : ''}" data-rate="${r}">${r}x</button>`).join('');
    rateMenu.querySelectorAll('.vp-rate-opt').forEach((b) => {
      b.onclick = (e) => {
        e.stopPropagation();
        applyRate(Number(b.dataset.rate));
        rateMenu.hidden = true;
        scheduleHideHud();
      };
    });
    applyRate(playbackRate);
  }

  function applyPoster(url) {
    posterImg.classList.remove('loaded');
    if (!url) {
      posterImg.removeAttribute('src');
      return;
    }
    posterImg.onload = () => posterImg.classList.add('loaded');
    posterImg.src = url;
    if (posterImg.complete && posterImg.naturalWidth > 0) posterImg.classList.add('loaded');
  }

  function warmCache(item) {
    cachedLatest = item || null;
    if (item && item.posterUrl && item.posterUrl !== preloadedPoster) {
      preloadedPoster = item.posterUrl;
      const img = new Image();
      img.src = item.posterUrl;
    }
  }

  /* ---------- 无刷电机式逐帧无极快进快退引擎 ---------- */
  function commitSeek(t) {
    const dur = videoDuration();
    if (dur <= 0) return;
    const clamped = Math.max(0, Math.min(dur, t));
    if (typeof video.fastSeek === 'function' && Math.abs(clamped - video.currentTime) > 1.2) {
      video.currentTime = clamped;
    } else {
      video.currentTime = clamped;
    }
    updateProgress(clamped, true);
  }

  function shuttleTick(now) {
    if (!shuttle.dir || !root.open || !currentItem) {
      shuttle.raf = 0;
      return;
    }
    const dur = videoDuration();
    if (dur <= 0) { shuttle.raf = 0; return; }
    const dt = Math.min(0.05, Math.max(0.001, (now - shuttle.lastFrameAt) / 1000));
    shuttle.lastFrameAt = now;
    const held = (now - shuttle.startedAt) / 1000;

    // 前 0.18 秒保持轻点单帧手感；持续按住后无极丝滑加速（0.8x -> 14x）
    if (held > 0.18) {
      const ramp = held - 0.18;
      const speed = Math.min(14, 0.8 + Math.pow(ramp * 3.2, 1.6));
      shuttle.targetTime = Math.max(0, Math.min(dur, shuttle.targetTime + shuttle.dir * speed * dt));
      updateProgress(shuttle.targetTime, true);
      if (!video.seeking || (now - shuttle.lastSeekAt) > 55) {
        shuttle.lastSeekAt = now;
        video.currentTime = shuttle.targetTime;
      }
    }
    shuttle.raf = requestAnimationFrame(shuttleTick);
  }

  function startShuttle(dir) {
    if (!currentItem) return;
    if (shuttle.dir === dir && shuttle.raf) return;
    stopShuttle();
    autoClearOnMotion();
    if (state === 'ready' || state === 'playing') {
      video.pause();
      setState('paused', { keepHud: false });
    }
    const dur = videoDuration();
    if (dur <= 0) return;
    const now = performance.now();
    shuttle.dir = dir;
    shuttle.startedAt = now;
    shuttle.lastFrameAt = now;
    shuttle.lastSeekAt = now;
    // 按下瞬间精确步进恰好 1 帧（1/30 秒）
    shuttle.targetTime = Math.max(0, Math.min(dur, (video.currentTime || 0) + dir * FRAME_SEC));
    commitSeek(shuttle.targetTime);
    revealHud({ delay: 1400 });
    shuttle.raf = requestAnimationFrame(shuttleTick);
  }

  function stopShuttle() {
    if (!shuttle.dir && !shuttle.raf) return;
    if (shuttle.raf) { cancelAnimationFrame(shuttle.raf); shuttle.raf = 0; }
    const finalT = shuttle.targetTime;
    const hadDir = shuttle.dir !== 0;
    shuttle.dir = 0;
    if (hadDir && currentItem && Number.isFinite(finalT)) {
      commitSeek(finalT);
    }
  }

  /* ---------- 微信截图风矢量标注绘制（画笔 / 箭头 / 矩形 / 圆形 / 文字） ---------- */
  function arrowPathD(x0, y0, x1, y1, w) {
    const dx = x1 - x0, dy = y1 - y0, len = Math.hypot(dx, dy) || 1;
    const ux = dx / len, uy = dy / len, nx = -uy, ny = ux;
    const scale = Math.min(1.3, Math.max(0.45, len / 42)) * (0.75 + w * 0.08);
    const hl = 20 * scale, hw = 18 * scale, w0 = Math.max(1.5, w * 0.4), w1 = Math.max(4, w * 1.45), notch = hl * 0.78;
    const P = (x, y) => x.toFixed(1) + ' ' + y.toFixed(1);
    const bx = x1 - ux * hl, by = y1 - uy * hl;
    const nkx = x1 - ux * notch, nky = y1 - uy * notch;
    return `M${P(x0 + nx * w0 / 2, y0 + ny * w0 / 2)} L${P(nkx + nx * w1 / 2, nky + ny * w1 / 2)} L${P(bx + nx * hw / 2, by + ny * hw / 2)} L${P(x1, y1)} L${P(bx - nx * hw / 2, by - ny * hw / 2)} L${P(nkx - nx * w1 / 2, nky - ny * w1 / 2)} L${P(x0 - nx * w0 / 2, y0 - ny * w0 / 2)} Z`;
  }

  function spawnTextNode(x, y) {
    finishEditingText();
    const div = document.createElement('div');
    div.className = 'vp-txt editing';
    div.style.left = Math.round(x) + 'px';
    div.style.top = Math.round(y) + 'px';
    div.style.color = anno.color;
    div.style.fontSize = TEXT_SIZES[anno.textSizeIdx] + 'px';
    div.contentEditable = 'plaintext-only';
    drawTextLayer.appendChild(div);
    anno.items.push({ kind: 'text', el: div });
    editingTxtEl = div;
    div.focus({ preventScroll: true });

    div.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape' || (e.key === 'Enter' && !e.shiftKey)) {
        e.preventDefault();
        finishEditingText();
      }
    });
    div.addEventListener('blur', () => {
      if (editingTxtEl === div) finishEditingText();
    });
    div.addEventListener('pointerdown', (e) => {
      if (!anno.active || div.classList.contains('editing')) { e.stopPropagation(); return; }
      e.preventDefault();
      e.stopPropagation();
      const x0 = e.clientX, y0 = e.clientY;
      const l0 = parseFloat(div.style.left) || 0, t0 = parseFloat(div.style.top) || 0;
      let moved = false;
      const mv = (ev) => {
        if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 4) return;
        moved = true;
        div.style.left = Math.round(l0 + (ev.clientX - x0) / view.z) + 'px';
        div.style.top = Math.round(t0 + (ev.clientY - y0) / view.z) + 'px';
      };
      const up = () => {
        window.removeEventListener('pointermove', mv);
        window.removeEventListener('pointerup', up);
      };
      window.addEventListener('pointermove', mv);
      window.addEventListener('pointerup', up);
    });
    div.addEventListener('dblclick', (e) => {
      if (!anno.active) return;
      e.stopPropagation();
      finishEditingText();
      editingTxtEl = div;
      div.classList.add('editing');
      div.contentEditable = 'plaintext-only';
      div.focus({ preventScroll: true });
    });
    emitState();
  }

  stage.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || state === 'ready') return;
    if (e.target.closest('.vp-hud, .vp-top-close, .vp-rate-menu')) return;
    if (!rateMenu.hidden) { rateMenu.hidden = true; return; }
    if (e.target.closest('.vp-txt')) return;

    // 观看/手掌模式：放大后支持三指拖移 / 鼠标左键像图片一样自由拖拽画面位置
    if (!anno.active) {
      if (view.z <= 1.01) return;
      e.preventDefault();
      const x0 = e.clientX, y0 = e.clientY, vx0 = view.x, vy0 = view.y;
      let moved = false;
      try { stage.setPointerCapture(e.pointerId); } catch {}
      const onPanMove = (ev) => {
        if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 4) return;
        moved = true;
        root.classList.add('vp-panning');
        view.x = vx0 + (ev.clientX - x0);
        view.y = vy0 + (ev.clientY - y0);
        applyView();
      };
      const onPanUp = () => {
        window.removeEventListener('pointermove', onPanMove);
        window.removeEventListener('pointerup', onPanUp);
        window.removeEventListener('pointercancel', onPanUp);
        root.classList.remove('vp-panning');
        try { stage.releasePointerCapture(e.pointerId); } catch {}
        if (moved) suppressNextStageClick = true;
      };
      window.addEventListener('pointermove', onPanMove);
      window.addEventListener('pointerup', onPanUp);
      window.addEventListener('pointercancel', onPanUp);
      return;
    }

    // 画板标注模式：落笔瞬间先隐藏控制栏不挡画布；若正在播放则立即定格当前帧
    const wasPlayingOnDown = state === 'playing';
    if (wasPlayingOnDown) {
      video.pause();
      setState('paused', { hideHud: true });
    } else {
      hideHud();
    }
    e.preventDefault();
    e.stopPropagation();
    const p0 = screenToCanvas(e.clientX, e.clientY);

    if (anno.tool === 'text') {
      if (editingTxtEl) { finishEditingText(); return; }
      spawnTextNode(p0.x, p0.y);
      return;
    }

    finishEditingText();
    const sw = DRAW_WIDTHS[anno.widthIdx] || 5;
    const col = anno.color;
    let el = null;
    const pts = [p0];

    if (anno.tool === 'pen') {
      el = document.createElementNS(SVGNS, 'path');
      el.setAttribute('fill', 'none');
      el.setAttribute('stroke', col);
      el.setAttribute('stroke-width', String(sw));
      el.setAttribute('stroke-linecap', 'round');
      el.setAttribute('stroke-linejoin', 'round');
      el.setAttribute('d', `M${p0.x.toFixed(1)} ${p0.y.toFixed(1)}`);
    } else if (anno.tool === 'arrow') {
      el = document.createElementNS(SVGNS, 'path');
      el.setAttribute('fill', col);
      el.setAttribute('stroke', col);
      el.setAttribute('stroke-width', '1');
      el.setAttribute('stroke-linejoin', 'round');
    } else if (anno.tool === 'rect') {
      el = document.createElementNS(SVGNS, 'rect');
      el.setAttribute('fill', 'none');
      el.setAttribute('stroke', col);
      el.setAttribute('stroke-width', String(sw));
      el.setAttribute('rx', '4');
      el.setAttribute('x', p0.x.toFixed(1));
      el.setAttribute('y', p0.y.toFixed(1));
      el.setAttribute('width', '0');
      el.setAttribute('height', '0');
    } else if (anno.tool === 'circle') {
      el = document.createElementNS(SVGNS, 'ellipse');
      el.setAttribute('fill', 'none');
      el.setAttribute('stroke', col);
      el.setAttribute('stroke-width', String(sw));
      el.setAttribute('cx', p0.x.toFixed(1));
      el.setAttribute('cy', p0.y.toFixed(1));
      el.setAttribute('rx', '0');
      el.setAttribute('ry', '0');
    }
    if (!el) return;
    drawSvg.appendChild(el);
    drawingAct = { tool: anno.tool, el, p0, pts, sw, moved: false };
    try { stage.setPointerCapture(e.pointerId); } catch {}

    const onMove = (ev) => {
      if (!drawingAct) return;
      const p = screenToCanvas(ev.clientX, ev.clientY);
      if (!drawingAct.moved && Math.hypot(p.x - p0.x, p.y - p0.y) < 3) return;
      drawingAct.moved = true;
      if (anno.tool === 'pen') {
        const last = pts[pts.length - 1];
        if (Math.hypot(p.x - last.x, p.y - last.y) >= 2) {
          pts.push(p);
          let d = `M${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
          for (let i = 1; i < pts.length - 1; i++) {
            const mx = (pts[i].x + pts[i + 1].x) / 2;
            const my = (pts[i].y + pts[i + 1].y) / 2;
            d += ` Q${pts[i].x.toFixed(1)} ${pts[i].y.toFixed(1)} ${mx.toFixed(1)} ${my.toFixed(1)}`;
          }
          const tail = pts[pts.length - 1];
          d += ` L${tail.x.toFixed(1)} ${tail.y.toFixed(1)}`;
          el.setAttribute('d', d);
        }
      } else if (anno.tool === 'arrow') {
        el.setAttribute('d', arrowPathD(p0.x, p0.y, p.x, p.y, sw));
      } else if (anno.tool === 'rect') {
        let w = p.x - p0.x, h = p.y - p0.y;
        if (ev.shiftKey) { const s = Math.max(Math.abs(w), Math.abs(h)); w = Math.sign(w || 1) * s; h = Math.sign(h || 1) * s; }
        el.setAttribute('x', Math.min(p0.x, p0.x + w).toFixed(1));
        el.setAttribute('y', Math.min(p0.y, p0.y + h).toFixed(1));
        el.setAttribute('width', Math.abs(w).toFixed(1));
        el.setAttribute('height', Math.abs(h).toFixed(1));
      } else if (anno.tool === 'circle') {
        let w = p.x - p0.x, h = p.y - p0.y;
        if (ev.shiftKey) { const s = Math.max(Math.abs(w), Math.abs(h)); w = Math.sign(w || 1) * s; h = Math.sign(h || 1) * s; }
        el.setAttribute('cx', (p0.x + w / 2).toFixed(1));
        el.setAttribute('cy', (p0.y + h / 2).toFixed(1));
        el.setAttribute('rx', (Math.abs(w) / 2).toFixed(1));
        el.setAttribute('ry', (Math.abs(h) / 2).toFixed(1));
      }
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      try { stage.releasePointerCapture(e.pointerId); } catch {}
      const didDraw = !!(drawingAct && drawingAct.moved);
      if (didDraw) {
        anno.items.push({ kind: 'svg', el });
        emitState();
      } else {
        if (el) el.remove();
        // 勾画态下轻点画面（未拖动绘制）：视为暂停/唤出底部控制栏
        revealHud({ sticky: true });
      }
      drawingAct = null;
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  });

  // 双指捏合放大缩小（1x ~ 6x）与放大态双指上下左右滑动平移（带迷你横纵标尺，与三指画笔零冲突）
  root.addEventListener('wheel', (e) => {
    if (!root.open || state === 'ready') return;
    if (e.target.closest('.vp-hud, .vp-rate-menu')) return;
    if (e.ctrlKey) {
      e.preventDefault();
      e.stopPropagation();
      const r = stage.getBoundingClientRect();
      const px = e.clientX - r.left;
      const py = e.clientY - r.top;
      const nz = Math.max(1, Math.min(6, view.z * Math.exp(-e.deltaY * 0.012)));
      view = {
        x: px - (px - view.x) * (nz / view.z),
        y: py - (py - view.y) * (nz / view.z),
        z: nz,
      };
      applyView();
      flashScrollbars();
      emitState();
      return;
    }
    if (view.z > 1.01) {
      e.preventDefault();
      e.stopPropagation();
      view.x -= e.deltaX * 1.15;
      view.y -= e.deltaY * 1.15;
      applyView();
      flashScrollbars();
    }
  }, { passive: false });

  function openItem(item) {
    if (!item || !item.url) return false;
    pendingSeekSec = null;
    pendingAutoPlay = false;
    currentItem = item;
    rateMenu.hidden = true;
    dragging = false;
    pointerInBottomZone = false;
    scrub.classList.remove('dragging');
    stopShuttle();
    // 沿用用户记住的标注工具偏好（默认箭头/画笔，进入视频开播后可直接三指勾画，无需切手型）
    anno.active = false;
    clearAnnotations();
    resetZoom();

    // 先重置视频源并进入严格高斯模糊待播放态，绝不露出清晰首帧
    video.pause();
    video.removeAttribute('src');
    video.load();
    applyPoster(item.posterUrl || '');
    setState('ready');
    bufEl.style.width = '0%';
    fillEl.style.width = '0%';
    thumbEl.style.left = '0%';
    curEl.textContent = '00:00';
    durEl.textContent = fmtTime(item.duration || 0);

    video.preload = 'auto';
    video.src = item.url;
    video.playbackRate = playbackRate;
    video.load();
    syncVolumeUI();

    if (!root.open) root.showModal();
    root.focus({ preventScroll: true });
    syncAnnotateClasses();

    if (!item.posterUrl && window.api && window.api.recPoster) {
      const targetId = item.id;
      window.api.recPoster(targetId).then((url) => {
        if (url && currentItem && currentItem.id === targetId) {
          currentItem.posterUrl = url;
          applyPoster(url);
        }
      }).catch(() => {});
    }
    return true;
  }

  function openAndSeek(item, seconds, autoPlay = true) {
    if (!item || !item.url) return false;
    const targetSec = Math.max(0, Number(seconds) || 0);
    // 已打开同一视频：直接精准跳转并播放，不重载不闪烁
    if (root.open && currentItem && currentItem.id === item.id && video.readyState >= 1) {
      stopShuttle();
      autoClearOnMotion();
      const dur = videoDuration();
      const clamped = dur > 0 ? Math.min(Math.max(0, dur - 0.05), targetSec) : targetSec;
      if (state === 'ready') setState('paused');
      video.currentTime = clamped;
      updateProgress(clamped, true);
      if (autoPlay) play();
      pushTimeToSidebar(true);
      return true;
    }
    openItem(item);
    pendingSeekSec = targetSec;
    pendingAutoPlay = !!autoPlay;
    if (video.readyState >= 1) {
      const dur = videoDuration();
      const clamped = dur > 0 ? Math.min(Math.max(0, dur - 0.05), targetSec) : targetSec;
      pendingSeekSec = null;
      const shouldPlay = pendingAutoPlay;
      pendingAutoPlay = false;
      setState('paused');
      video.currentTime = clamped;
      updateProgress(clamped, true);
      if (shouldPlay) play();
      pushTimeToSidebar(true);
    }
    return true;
  }

  function close() {
    if (!root.open) return;
    pendingSeekSec = null;
    pendingAutoPlay = false;
    stopShuttle();
    clearTimeout(hudTimer);
    clearTimeout(scrollBarTimer);
    hudSticky = false;
    pointerInBottomZone = false;
    rateMenu.hidden = true;
    dragging = false;
    scrub.classList.remove('dragging');
    anno.active = false;
    clearAnnotations();
    resetZoom();
    root.classList.remove('annotating', 'anno-text', 'vp-pannable', 'vp-panning', 'vp-scrolling');
    video.pause();
    video.removeAttribute('src');
    video.load();
    posterImg.classList.remove('loaded');
    posterImg.removeAttribute('src');
    currentItem = null;
    root.close();
    emitState();
    pushTimeToSidebar(true);
    if (window.MindSpace?.isActive()) {
      document.getElementById('mindspace')?.focus({ preventScroll: true });
    }
  }

  function handleEscape() {
    if (!root.open) return false;
    if (editingTxtEl) {
      finishEditingText();
      root.focus({ preventScroll: true });
      return true;
    }
    close();
    return true;
  }

  function play() {
    if (!currentItem) return;
    stopShuttle();
    autoClearOnMotion();
    // 沿用用户偏好：若上次用的是箭头/画笔等标注工具，开播后自动就绪可直接三指勾画
    if (anno.tool && anno.tool !== 'hand' && !anno.active) {
      anno.active = true;
      root.classList.add('annotating');
      root.classList.toggle('anno-text', anno.tool === 'text');
      root.classList.remove('vp-pannable');
    }
    video.playbackRate = playbackRate;
    const p = video.play();
    setState('playing');
    if (p && typeof p.catch === 'function') {
      p.catch(() => setState('paused'));
    }
  }

  function pause() {
    stopShuttle();
    video.pause();
    if (state === 'playing') setState('paused');
  }

  function togglePlay() {
    if (state === 'playing') pause();
    else play();
  }

  function seekBy(delta) {
    if (!currentItem) return;
    stopShuttle();
    autoClearOnMotion();
    const dur = videoDuration();
    if (dur <= 0) return;
    const next = Math.max(0, Math.min(dur, (video.currentTime || 0) + delta));
    if (state === 'ready') setState('paused');
    video.currentTime = next;
    updateProgress(next);
    revealHud();
  }

  function timeFromClientX(clientX) {
    const rect = scrub.getBoundingClientRect();
    const ratio = rect.width > 0 ? Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)) : 0;
    const dur = videoDuration();
    return { ratio, time: ratio * dur, dur };
  }

  function seekToClientX(clientX) {
    const { ratio, time, dur } = timeFromClientX(clientX);
    hoverTip.style.left = (ratio * 100) + '%';
    hoverTip.textContent = fmtTime(time);
    if (dur <= 0) return;
    autoClearOnMotion();
    if (state === 'ready') setState('paused');
    video.currentTime = time;
    updateProgress(time);
  }

  scrub.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    stopShuttle();
    dragging = true;
    wasPlayingBeforeDrag = state === 'playing';
    if (wasPlayingBeforeDrag) video.pause();
    scrub.classList.add('dragging');
    try { scrub.setPointerCapture(e.pointerId); } catch {}
    seekToClientX(e.clientX);
    revealHud();
  });
  scrub.addEventListener('pointermove', (e) => {
    const { ratio, time } = timeFromClientX(e.clientX);
    hoverTip.style.left = (ratio * 100) + '%';
    hoverTip.textContent = fmtTime(time);
    if (dragging) {
      e.preventDefault();
      seekToClientX(e.clientX);
    }
  });
  const endDrag = (e) => {
    if (!dragging) return;
    dragging = false;
    scrub.classList.remove('dragging');
    try { scrub.releasePointerCapture(e.pointerId); } catch {}
    if (wasPlayingBeforeDrag) play();
    else scheduleHideHud();
  };
  scrub.addEventListener('pointerup', endDrag);
  scrub.addEventListener('pointercancel', endDrag);

  bigPlay.onclick = (e) => { e.stopPropagation(); play(); };
  playBtn.onclick = (e) => { e.stopPropagation(); togglePlay(); };
  backBtn.onclick = (e) => { e.stopPropagation(); seekBy(-5); };
  fwdBtn.onclick = (e) => { e.stopPropagation(); seekBy(5); };
  closeBtns.forEach((b) => { b.onclick = (e) => { e.stopPropagation(); close(); }; });

  muteBtn.onclick = (e) => {
    e.stopPropagation();
    if (video.muted || video.volume === 0) {
      video.muted = false;
      video.volume = lastVolume > 0.05 ? lastVolume : 1;
    } else {
      lastVolume = video.volume;
      video.muted = true;
    }
    syncVolumeUI();
  };

  volInput.addEventListener('input', (e) => {
    e.stopPropagation();
    const v = Math.max(0, Math.min(1, Number(volInput.value)));
    video.muted = v === 0;
    video.volume = v;
    if (v > 0) lastVolume = v;
    syncVolumeUI();
  });

  rateBtn.onclick = (e) => {
    e.stopPropagation();
    rateMenu.hidden = !rateMenu.hidden;
    revealHud();
  };

  stage.addEventListener('click', (e) => {
    if (suppressNextStageClick) { suppressNextStageClick = false; return; }
    if (anno.active) return;
    if (e.target.closest('.vp-hud, .vp-top-close, .vp-rate-menu')) return;
    if (!rateMenu.hidden) { rateMenu.hidden = true; return; }
    togglePlay();
  });

  root.addEventListener('pointermove', (e) => {
    if (!root.open || state === 'ready' || drawingAct) return;
    const inBottom = isInBottomZone(e.clientY);
    const wasInBottom = pointerInBottomZone;
    pointerInBottomZone = inBottom;
    if (inBottom) {
      revealHud({ delay: 1200 });
    } else if (wasInBottom && !hudSticky) {
      scheduleHideHud(1000);
    }
  });
  root.addEventListener('pointerleave', () => {
    pointerInBottomZone = false;
    if (!hudSticky) scheduleHideHud(900);
  });
  hud.addEventListener('pointerenter', () => {
    pointerInBottomZone = true;
    clearTimeout(hudTimer);
    root.classList.remove('hud-hidden');
  });
  hud.addEventListener('pointerleave', (e) => {
    pointerInBottomZone = isInBottomZone(e.clientY);
    if (!pointerInBottomZone && !hudSticky) scheduleHideHud(1100);
  });
  root.addEventListener('cancel', (e) => {
    e.preventDefault();
    close();
  });

  video.addEventListener('loadedmetadata', () => {
    video.playbackRate = playbackRate;
    if (pendingSeekSec !== null) {
      const dur = videoDuration();
      const clamped = dur > 0 ? Math.min(Math.max(0, dur - 0.05), pendingSeekSec) : pendingSeekSec;
      const shouldPlay = pendingAutoPlay;
      pendingSeekSec = null;
      pendingAutoPlay = false;
      setState('paused');
      video.currentTime = clamped;
      updateProgress(clamped, true);
      if (shouldPlay) play();
      pushTimeToSidebar(true);
      return;
    }
    updateProgress();
  });
  video.addEventListener('timeupdate', () => {
    if (!dragging && !shuttle.dir) updateProgress();
    pushTimeToSidebar(false);
  });
  video.addEventListener('seeked', () => pushTimeToSidebar(true));
  video.addEventListener('play', () => pushTimeToSidebar(true));
  video.addEventListener('pause', () => pushTimeToSidebar(true));
  video.addEventListener('progress', () => updateProgress());
  video.addEventListener('ended', () => {
    setState('paused');
    updateProgress();
    pushTimeToSidebar(true);
  });

  // 播放器内快捷键挂到 document（仅 root.open 时生效，防止控制器回传焦点到 body 时漏键）
  document.addEventListener('keydown', (e) => {
    if (!root.open) return;
    if (editingTxtEl && e.target === editingTxtEl) return;
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
      if (anno.items.length) { e.preventDefault(); e.stopImmediatePropagation(); undoAnnotation(); }
      return;
    }
    if ((e.metaKey || e.ctrlKey) && e.key === '0') {
      e.preventDefault(); e.stopImmediatePropagation();
      resetZoom();
      return;
    }
    if (e.key === 'Escape' && !e.isComposing) {
      e.preventDefault(); e.stopImmediatePropagation();
      handleEscape();
      return;
    }
    if (e.code === 'Space') { e.preventDefault(); e.stopImmediatePropagation(); togglePlay(); return; }
    if (e.key === 'ArrowLeft') { e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat) startShuttle(-1); return; }
    if (e.key === 'ArrowRight') { e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat) startShuttle(1); return; }
    if (e.key === 'ArrowUp') {
      e.preventDefault(); e.stopImmediatePropagation();
      video.muted = false;
      video.volume = Math.min(1, Math.round((video.volume + 0.1) * 10) / 10);
      lastVolume = video.volume;
      syncVolumeUI();
      revealHud();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault(); e.stopImmediatePropagation();
      video.volume = Math.max(0, Math.round((video.volume - 0.1) * 10) / 10);
      if (video.volume === 0) video.muted = true;
      syncVolumeUI();
      revealHud();
    }
  }, true);
  window.addEventListener('keyup', (e) => {
    if ((e.key === 'ArrowLeft' && shuttle.dir === -1) || (e.key === 'ArrowRight' && shuttle.dir === 1)) {
      stopShuttle();
    }
  });
  window.addEventListener('blur', () => stopShuttle());
  window.addEventListener('resize', () => { if (root.open) applyView(); });

  renderRateMenu();

  function handleCommand(cmd) {
    if (!cmd || !root.open) return;
    switch (cmd.type) {
      case 'vp:tool':
        if (cmd.tool === 'hand' || (anno.active && anno.tool === cmd.tool && !cmd.forceOn)) exitAnnotate(false);
        else enterAnnotate(cmd.tool);
        break;
      case 'vp:reorder': {
        const from = anno.toolOrder.indexOf(cmd.fromId);
        const to = anno.toolOrder.indexOf(cmd.toId);
        if (from >= 0 && to >= 0 && from !== to) {
          const [moved] = anno.toolOrder.splice(from, 1);
          anno.toolOrder.splice(from < to ? to - 1 : to, 0, moved);
          saveVpPrefs();
          emitState();
        }
        break;
      }
      case 'vp:color':
        if (cmd.color) {
          anno.color = cmd.color;
          if (typeof cmd.index === 'number' && anno.colors[cmd.index]) anno.colors[cmd.index] = cmd.color;
          if (editingTxtEl) editingTxtEl.style.color = anno.color;
          saveVpPrefs();
        }
        if (!anno.active) enterAnnotate(anno.tool === 'hand' ? (anno.toolOrder.find((id) => id !== 'hand') || 'arrow') : anno.tool);
        else emitState();
        break;
      case 'vp:width':
        if (anno.tool === 'text') {
          anno.textSizeIdx = Math.max(0, Math.min(2, Number(cmd.value) || 0));
          if (editingTxtEl) editingTxtEl.style.fontSize = TEXT_SIZES[anno.textSizeIdx] + 'px';
        } else {
          anno.widthIdx = Math.max(0, Math.min(2, Number(cmd.value) || 0));
        }
        saveVpPrefs();
        emitState();
        break;
      case 'vp:undo': undoAnnotation(); break;
      case 'vp:clear': clearAnnotations(); break;
      case 'vp:resetZoom': resetZoom(); break;
      case 'vp:exitAnno': exitAnnotate(false); break;
    }
  }

  function getState() {
    return {
      active: root.open,
      playState: state,
      annotating: anno.active,
      tool: anno.tool,
      toolOrder: anno.toolOrder.slice(),
      color: anno.color,
      colors: anno.colors.slice(),
      widthIdx: anno.widthIdx,
      textSizeIdx: anno.textSizeIdx,
      drawCount: anno.items.length,
      zoom: Math.round(view.z * 100),
    };
  }

  window.VideoPlayer = {
    active: () => root.open,
    openItem,
    openAndSeek,
    close,
    handleEscape,
    warmCache,
    getCachedLatest: () => cachedLatest,
    getState,
    handleCommand,
    enterAnnotate,
    exitAnnotate,
    undoAnnotation,
    clearAnnotations,
    resetZoom,
    stepFrame: (dir) => {
      if (!currentItem) return;
      autoClearOnMotion();
      if (state === 'ready' || state === 'playing') { video.pause(); setState('paused'); }
      commitSeek((video.currentTime || 0) + (dir >= 0 ? 1 : -1) * FRAME_SEC);
    },
    onStateChange: (cb) => { stateChangeCb = cb; },
    async toggleLatest() {
      if (root.open) { close(); return { ok: true, closed: true }; }
      let latest = cachedLatest;
      if (window.api && window.api.recLatest) {
        try {
          latest = await window.api.recLatest();
          warmCache(latest);
        } catch {}
      }
      if (!latest) return { ok: false, empty: true };
      openItem(latest);
      return { ok: true, item: latest };
    },
  };
})();
