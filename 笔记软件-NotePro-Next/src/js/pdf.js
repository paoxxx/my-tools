/* Same-window PDF library, page contact sheet and classroom reader. */
(() => {
  const root = document.getElementById('pdf');
  const $ = selector => root.querySelector(selector);
  const $$ = selector => [...root.querySelectorAll(selector)];
  const button = name => $('[data-pdf="' + name + '"]');
  const scroll = $('#pdf-scroll'), grid = $('#pdf-grid'), empty = $('#pdf-empty');
  const reader = $('#pdf-reader'), view = $('#pdf-view'), sheetWrap = $('#pdf-sheet');
  const sheet = $('#pdf-sheet img'), pageInput = $('#pdf-page');
  const slider = $('#pdf-slider'), search = $('#pdf-filter input'), status = $('#pdf-status');
  const hud = $('.pdf-hud'), hudPage = $('#pdf-hud-page'), hudTotal = $('#pdf-hud-total');
  const hudRange = $('#pdf-hud-range'), hudScrub = $('#pdf-hud-scrub'), badge = $('#pdf-badge');
  const overviewJump = $('#pdf-overview-jump'), overviewPage = $('#pdf-overview-page'), overviewTotal = $('#pdf-overview-total');
  const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
  const positionKey = () => 'pdf-page-' + doc.id;
  let docs = [], filtered = [], doc, page, importing = false, statusTimer;
  let mode, cols, rowHeight, total, frame, libraryTop = 0;
  let ratio = 1, generation = 0, zoom = 1, wide = false, quality = 0, zoomTimer, drag;
  let swipe = null, swipeSnapTimer, turnAnimTimer, badgeTimer, hudIdleTimer;
  let draggingRange = false, pendingTurnDir = '';
  const wheelState = {
    acc: 0, lastAt: 0, locked: false, overflow: false, atLeft: false, atRight: false,
    resetTimer: null, lockTimer: null
  };
  const cells = new Map();
  const landscape = new Set();
  let thumbnailBusy = false, detailBusy = false, warmTimer;
  const nearby = new Map();
  let stateChangeListener = null;

  function emitState(openFlag) {
    if (typeof stateChangeListener === 'function') {
      try { stateChangeListener(!!openFlag); } catch { /* 忽略 */ }
    }
  }
  function isInputFocused() {
    const a = document.activeElement;
    return a === pageInput || a === search || a === hudPage || a === overviewPage;
  }
  // The drawer floats over all three views without changing the page fit or scroll position.
  const { hide: hideDrawer, reveal: revealDrawer } = window.createTopDrawer(
    $('.pdf-header'), root, () => !drag && !swipe?.active, isInputFocused
  );
  function message(text, duration = 3000) {
    clearTimeout(statusTimer);
    status.textContent = text;
    status.hidden = !text;
    if (duration) statusTimer = setTimeout(() => status.hidden = true, duration);
  }
  function showBadge(text, duration = 1100) {
    if (!badge) return;
    clearTimeout(badgeTimer);
    badge.textContent = text;
    badge.hidden = !text;
    if (text && duration) {
      badgeTimer = setTimeout(() => { badge.hidden = true; }, duration);
    }
  }
  function wakeHud() {
    if (mode !== 'reading' || !reader) return;
    reader.classList.remove('hud-idle');
    clearTimeout(hudIdleTimer);
    hudIdleTimer = setTimeout(() => {
      if (mode !== 'reading') return;
      if (hud?.matches(':hover') || document.activeElement === hudPage || document.activeElement === hudRange || draggingRange) return;
      reader.classList.add('hud-idle');
    }, 3600);
  }
  function setSwipeOffset(px) {
    clearTimeout(swipeSnapTimer);
    sheetWrap.classList.remove('snap-back', 'turn-next', 'turn-prev');
    sheetWrap.classList.add('swiping');
    sheetWrap.style.transform = px ? `translate3d(${Math.round(px)}px,0,0)` : '';
  }
  function clearSwipeOffset(animate) {
    clearTimeout(swipeSnapTimer);
    sheetWrap.classList.remove('swiping');
    if (animate && sheetWrap.style.transform) {
      sheetWrap.classList.add('snap-back');
      sheetWrap.style.transform = '';
      swipeSnapTimer = setTimeout(() => sheetWrap.classList.remove('snap-back'), 200);
    } else {
      sheetWrap.classList.remove('snap-back');
      sheetWrap.style.transform = '';
    }
  }
  function playTurnAnim(dir) {
    clearTimeout(turnAnimTimer);
    sheetWrap.classList.remove('swiping', 'snap-back', 'turn-next', 'turn-prev');
    sheetWrap.style.transform = '';
    if (!dir) return;
    void sheetWrap.offsetWidth;
    const cls = dir === 'next' ? 'turn-next' : 'turn-prev';
    sheetWrap.classList.add(cls);
    turnAnimTimer = setTimeout(() => sheetWrap.classList.remove(cls), 180);
  }
  function resetWheelSwipe() {
    clearTimeout(wheelState.resetTimer);
    clearTimeout(wheelState.lockTimer);
    wheelState.acc = 0;
    wheelState.lastAt = 0;
    wheelState.locked = false;
    wheelState.overflow = false;
    wheelState.atLeft = false;
    wheelState.atRight = false;
  }
  function lockWheelSwipe() {
    wheelState.acc = 0;
    wheelState.locked = true;
    clearTimeout(wheelState.resetTimer);
    clearTimeout(wheelState.lockTimer);
    wheelState.lockTimer = setTimeout(() => {
      wheelState.locked = false;
      wheelState.acc = 0;
    }, 260);
  }
  function hasHorizontalOverflow() {
    return view.scrollWidth > view.clientWidth + 2;
  }
  function canPanView() {
    return zoom > 1.001 && (view.scrollWidth > view.clientWidth + 2 || view.scrollHeight > view.clientHeight + 2);
  }

  function reset(next) {
    if (next !== mode) hideDrawer();
    mode = next;
    generation++;
    clearTimeout(zoomTimer);
    clearTimeout(warmTimer);
    clearTimeout(swipeSnapTimer);
    clearTimeout(turnAnimTimer);
    clearTimeout(badgeTimer);
    clearTimeout(hudIdleTimer);
    resetWheelSwipe();
    if (next !== 'reading') nearby.clear();
    cancelAnimationFrame(frame);
    cells.clear();
    grid.replaceChildren();
    sheet.removeAttribute('src');
    sheet.hidden = true;
    sheetWrap.classList.remove('swiping', 'snap-back', 'turn-next', 'turn-prev');
    sheetWrap.style.transform = '';
    root.className = next;
    drag = null;
    swipe = null;
    draggingRange = false;
    pendingTurnDir = '';
    view.classList.remove('panning', 'swiping-ptr');
    reader?.classList.remove('hud-idle');
    if (badge) badge.hidden = true;
    if (!importing) message('');
  }
  async function open() {
    if (!root.open) {
      root.showModal();
      search.value = '';
      libraryTop = 0;
      window.App?.Laser?.syncSurface?.();
      emitState(true);
    }
    if (docs.length) { showLibrary(); return; }
    showLibrary();
    const token = generation;
    try {
      docs = await api.pdfList();
      if (token === generation) showLibrary();
    } catch { message('资料库读取失败，请重启后再试'); }
  }
  function close() {
    const wasOpen = root.open;
    reset('');
    root.close();
    window.App?.Laser?.syncSurface?.();
    if (wasOpen) emitState(false);
  }
  function back() {
    if (mode === 'reading') overview(doc);
    else if (mode === 'overview') showLibrary();
    else close();
  }
  function showLibrary() {
    reset('library');
    doc = null;
    $('#pdf-name').textContent = 'PDF 资料库';
    $('#pdf-name').title = '';
    root.classList.toggle('blank', !docs.length);
    filter();
    scroll.scrollTop = libraryTop;
    scroll.focus({ preventScroll: true });
    paint();
  }
  function filter() {
    const q = search.value.trim().toLowerCase();
    filtered = docs.filter(d => (d.name + ' ' + d.group).toLowerCase().includes(q));
    total = filtered.length;
    $('#pdf-count').textContent = total + ' 份';
    empty.hidden = total > 0;
    $('#pdf-empty h2').textContent = docs.length ? '没有匹配的资料' : '把课堂资料拖到这里';
    $('#pdf-empty p').textContent = docs.length ? '换一个文件名或资料包名称试试' : '支持多份 PDF、文件夹和 ZIP 资料包';
    button('choose').hidden = !!docs.length;
    grid.replaceChildren();
    cells.clear();
    scroll.scrollTop = 0;
    layout();
  }
  function overview(item) {
    if (mode === 'library') libraryTop = scroll.scrollTop;
    reset('overview');
    doc = item;
    total = doc.pages;
    page = clamp(Number(Store.pref(positionKey())) || 1, 1, total);
    root.classList.toggle('single-page', total <= 1);
    $('#pdf-name').textContent = $('#pdf-name').title = doc.name;
    $('#pdf-count').textContent = total + ' 页';
    button('resume').textContent = page === 1 ? '从首页预览' : '继续第 ' + page + ' 页';
    if (overviewPage) {
      overviewPage.value = '';
      overviewPage.placeholder = '1–' + total;
    }
    if (overviewTotal) overviewTotal.textContent = total;
    empty.hidden = true;
    scroll.focus({ preventScroll: true });
    layout(page - 1, true);
  }

  // Only mount visible rows and one spare row on each side. Queue at most three
  // IPC calls, dropping offscreen work before it reaches the native renderer.
  let inFlight = 0;
  function pump() {
    if (!root.open || mode === 'reading') return;
    const waiting = [...cells.values()].filter(c => !c.started);
    waiting.sort((a, b) => a.distance - b.distance);
    while (inFlight < 3 && waiting.length) {
      const c = waiting.shift();
      c.started = true;
      inFlight++;
      api.pdfImage(c.id, c.number, 480).then(url => {
        if (c.el.isConnected) c.img.src = url;
      }).catch(() => { c.img.alt = '预览失败'; }).finally(() => { inFlight--; pump(); });
    }
  }
  function createCell(index) {
    const cover = mode === 'library', d = cover ? filtered[index] : doc;
    const number = cover ? 1 : index + 1;
    const el = document.createElement('div');
    el.className = 'pdf-cell';
    el.innerHTML = '<button class="pdf-tile"><span class="pdf-cover"><img alt="" draggable="false"></span><span class="pdf-caption"></span></button>';
    const tile = el.firstChild, img = tile.querySelector('img');
    tile.querySelector('.pdf-caption').textContent = cover ? d.name : number;
    tile.title = cover ? d.name + ' · ' + d.pages + ' 页' : '预览第 ' + number + ' 页';
    tile.onclick = () => cover ? overview(d) : read(number, img.src);
    img.onload = () => {
      if (!el.isConnected || img.naturalWidth <= img.naturalHeight || landscape.has(d.id)) return;
      if (number !== 1 && index !== page - 1) return;
      landscape.add(d.id);
      if (!cover) layout(page - 1, true);
    };
    if (cover) {
      const sub = document.createElement('span');
      sub.className = 'pdf-sub';
      sub.textContent = d.pages + ' 页' + (d.group ? ' · ' + d.group : '');
      tile.append(sub);
      const remove = document.createElement('button');
      remove.className = 'pdf-delete';
      remove.title = '从资料库移除';
      remove.innerHTML = '<i class="ti ti-trash"></i>';
      remove.onclick = async () => {
        if (importing) return;
        try {
          if (!await api.pdfRemove(d.id)) return;
          Store.pref('pdf-page-' + d.id, null);
          docs = docs.filter(x => x.id !== d.id);
          libraryTop = scroll.scrollTop;
          if (!docs.length) search.value = '';
          showLibrary();
        } catch { message('无法移除这份资料'); }
      };
      el.append(remove);
    } else if (number === page) tile.classList.add('current');
    grid.append(el);
    return { el, img, id: d.id, number };
  }
  function layout(anchor, center = false) {
    const w = scroll.clientWidth;
    slider.value = Store.pref('pdf-size-' + mode) || (mode === 'library' ? 204 : 174);
    cols = Math.max(1, Math.round((w - 24) / (+slider.value + 18)));
    const width = (w - 24) / cols;
    const horizontal = mode === 'overview' && landscape.has(doc.id);
    rowHeight = Math.round((width - 26) * (horizontal ? 0.69 : 1.28)) + (mode === 'library' ? 86 : 62);
    grid.style.height = total ? (Math.ceil(total / cols) * rowHeight + 22) + 'px' : '0';
    $('#pdf-cols').textContent = cols + ' 列';
    button('out').disabled = cols >= Math.round((w - 24) / (+slider.min + 18));
    button('in').disabled = cols <= Math.max(1, Math.round((w - 24) / (+slider.max + 18)));
    if (anchor != null) scroll.scrollTop = Math.floor(anchor / cols) * rowHeight - (center ? Math.max(0, (scroll.clientHeight - rowHeight) / 2) : 0);
    paint();
  }
  function paint() {
    if (!root.open || mode === 'reading') return;
    const first = Math.max(0, Math.floor(scroll.scrollTop / rowHeight) - 1) * cols;
    const end = Math.min(total, (Math.ceil((scroll.scrollTop + scroll.clientHeight) / rowHeight) + 1) * cols);
    const width = (scroll.clientWidth - 24) / cols;
    for (const [i, c] of cells) {
      if (i < first || i >= end) { c.el.remove(); cells.delete(i); }
    }
    for (let i = first; i < end; i++) {
      if (!cells.has(i)) cells.set(i, createCell(i));
      const c = cells.get(i), y = Math.floor(i / cols) * rowHeight;
      c.distance = Math.abs(y + rowHeight / 2 - scroll.scrollTop - scroll.clientHeight / 2);
      Object.assign(c.el.style, { left: 25 + (i % cols) * width + 'px', top: y + 24 + 'px', width: width - 26 + 'px', height: rowHeight - 32 + 'px' });
    }
    pump();
  }
  const topIndex = () => Math.floor(scroll.scrollTop / rowHeight) * cols;
  function scaleGrid(value) {
    const size = clamp(value, +slider.min, +slider.max);
    Store.pref('pdf-size-' + mode, size);
    slider.value = size;
    const next = Math.max(1, Math.round((scroll.clientWidth - 24) / (+slider.value + 18)));
    if (next === cols) return;
    const middle = Math.floor((scroll.scrollTop + scroll.clientHeight / 2) / rowHeight) * cols + Math.floor(cols / 2);
    if (scroll.scrollTop < 5) layout(0);
    else layout(Math.min(total - 1, middle), true);
  }
  scroll.onscroll = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(paint); };
  slider.oninput = () => scaleGrid(+slider.value);
  search.oninput = filter;

  function syncReaderUI() {
    if (!doc) return;
    pageInput.value = page;
    $('#pdf-total').textContent = doc.pages;
    if (hudPage && document.activeElement !== hudPage) hudPage.value = page;
    if (hudTotal) hudTotal.textContent = doc.pages;
    if (hudRange) {
      hudRange.max = doc.pages;
      if (!draggingRange) hudRange.value = page;
    }
    if (hudScrub) hudScrub.hidden = doc.pages <= 1;
    const isFirst = page <= 1, isLast = page >= doc.pages;
    button('prev').disabled = isFirst;
    button('next').disabled = isLast;
    for (const el of $$('[data-pdf-hud="prev"]')) el.disabled = isFirst;
    for (const el of $$('[data-pdf-hud="next"]')) el.disabled = isLast;
    syncZoomUI();
  }
  function syncZoomUI() {
    const label = (!wide && Math.abs(zoom - 1) < 0.01) ? '整页' : Math.round(zoom * 100) + '%';
    button('fit').textContent = label;
    for (const el of $$('[data-pdf-hud="fit"]')) el.textContent = label;
    for (const el of $$('[data-pdf-hud="wide"]')) el.classList.toggle('active', wide);
  }

  // Keep the thumbnail visible during a high-resolution render. Ignore stale
  // completions after a page turn, close, or switch to a different document.
  function read(number, thumbnail, dir = '') {
    const start = mode !== 'reading';
    const keepWheelLock = wheelState.locked;
    reset('reading');
    if (keepWheelLock) lockWheelSwipe();
    page = clamp(Math.round(number) || 1, 1, doc.pages);
    Store.pref(positionKey(), page);
    quality = 0;
    if (start) { wide = false; zoom = 1; }
    pendingTurnDir = dir;
    syncReaderUI();
    wakeHud();
    view.focus({ preventScroll: true });
    const preview = thumbnail || nearby.get(page);
    if (preview) display(Promise.resolve(preview), 480);
    else requestThumbnail();
    // A held arrow key should not enqueue a full-size render for every skipped page.
    zoomTimer = setTimeout(requestQuality, 85);
    warmTimer = setTimeout(warmNeighbors, 380);
  }
  async function requestThumbnail() {
    if (thumbnailBusy || quality || mode !== 'reading') return;
    thumbnailBusy = true;
    const token = generation;
    await display(api.pdfImage(doc.id, page, 480), 480);
    thumbnailBusy = false;
    if (token !== generation) requestThumbnail();
  }
  async function warmNeighbors() {
    const token = generation;
    nearby.clear();
    for (const n of [page + 1, page - 1]) {
      if (n < 1 || n > doc.pages) continue;
      try {
        const url = await api.pdfImage(doc.id, n, 480);
        if (generation !== token) return;
        nearby.set(n, url);
      } catch { return; }
    }
  }
  async function display(result, size) {
    const token = generation;
    try {
      const url = await result;
      if (generation !== token || quality >= size) return;
      const img = new Image();
      img.src = url;
      await img.decode();
      if (generation !== token || quality >= size) return;
      const first = !quality;
      quality = size;
      ratio = img.naturalWidth / img.naturalHeight;
      sheet.src = url;
      sheet.hidden = false;
      resizePage(first);
      if (first && pendingTurnDir) {
        const dir = pendingTurnDir;
        pendingTurnDir = '';
        playTurnAnim(dir);
      }
    } catch {
      if (generation === token && size > 480) message('这一页预览失败，请重新打开或切换页面');
    }
  }
  async function requestQuality() {
    if (detailBusy || mode !== 'reading') return;
    const token = generation;
    const need = (quality ? Math.max(sheet.width, sheet.height) : Math.max(view.clientWidth, view.clientHeight)) * Math.max(1, devicePixelRatio);
    const size = need <= 1600 ? 1600 : need <= 2560 ? 2560 : need <= 4096 ? 4096 : 6144;
    if (quality >= size) return;
    detailBusy = true;
    await display(api.pdfImage(doc.id, page, size), size);
    detailBusy = false;
    if (token !== generation) requestQuality();
  }
  function resizePage(first = false, focus) {
    if (!quality) return;
    const w = view.clientWidth, h = view.clientHeight;
    if (!w || !h) return;
    const x = focus?.x ?? w / 2, y = focus?.y ?? h / 2;
    const rx = (view.scrollLeft + x - Math.max(0, (w - sheet.width) / 2)) / Math.max(1, sheet.width);
    const ry = (view.scrollTop + y - Math.max(0, (h - sheet.height) / 2)) / Math.max(1, sheet.height);
    const fit = Math.min(w, h * ratio);
    if (wide) zoom = w / fit;
    sheet.style.width = Math.round(fit * zoom) + 'px';
    sheet.style.height = Math.round(fit * zoom / ratio) + 'px';
    view.scrollLeft = first ? Math.max(0, (sheet.width - w) / 2) : rx * sheet.width - x;
    view.scrollTop = first ? 0 : ry * sheet.height - y;
    view.classList.toggle('zoomed', zoom > 1.001);
    syncZoomUI();
    clearTimeout(zoomTimer);
    zoomTimer = setTimeout(requestQuality, first && quality === 480 ? 65 : 160);
  }
  function magnify(value, focus, announce = false) {
    wide = value === 'wide';
    if (!wide) zoom = clamp(value, 0.5, 6);
    resizePage(wide, focus);
    wakeHud();
    if (announce) {
      const label = wide ? '适合宽度 · ' + Math.round(zoom * 100) + '%'
        : Math.abs(zoom - 1) < 0.01 ? '整页显示' : Math.round(zoom * 100) + '%';
      showBadge(label, 950);
    }
  }
  function step(direction) {
    if (mode === 'reading') magnify(zoom * (direction > 0 ? 1.25 : 0.8), null, true);
    else {
      const next = Math.max(1, cols - direction);
      scaleGrid(Math.floor((scroll.clientWidth - 24) / next) - 18);
    }
  }
  function turn(n, dir = '') {
    if (!doc) return;
    if (n >= 1 && n <= doc.pages && n !== page) {
      read(n, null, dir);
    }
  }
  function parsePageInput(raw) {
    const cleaned = String(raw ?? '').trim();
    if (!/^\d+$/.test(cleaned)) return null;
    const n = Number(cleaned);
    return Number.isSafeInteger(n) ? n : null;
  }
  function commitPageInput(inputEl) {
    if (!doc || mode !== 'reading') return;
    const parsed = parsePageInput(inputEl.value);
    if (parsed == null) {
      inputEl.value = page;
      showBadge('请输入 1–' + doc.pages + ' 的页码', 1300);
      return;
    }
    const target = clamp(parsed, 1, doc.pages);
    if (target !== parsed) showBadge('已跳转至第 ' + target + ' 页（共 ' + doc.pages + ' 页）', 1300);
    inputEl.value = target;
    if (target !== page) turn(target, target > page ? 'next' : 'prev');
    else syncReaderUI();
  }
  function commitOverviewJump() {
    if (!doc || mode !== 'overview' || !overviewPage) return;
    const parsed = parsePageInput(overviewPage.value);
    if (parsed == null) {
      overviewPage.focus();
      overviewPage.select();
      message('请输入 1–' + doc.pages + ' 的页码', 2000);
      return;
    }
    const target = clamp(parsed, 1, doc.pages);
    overviewPage.value = '';
    read(target);
  }
  function focusPageJump() {
    if (!doc) return;
    if (mode === 'reading' && hudPage) {
      wakeHud();
      hudPage.focus();
      hudPage.select();
    } else if (mode === 'overview' && doc.pages > 1 && overviewPage) {
      overviewPage.focus();
      overviewPage.select();
    }
  }

  // 双击在光标位置放大至 200% 或还原整页
  view.ondblclick = e => {
    if (mode !== 'reading' || !quality) return;
    const rect = view.getBoundingClientRect();
    magnify((zoom > 1.02 || wide) ? 1 : 2, { x: e.clientX - rect.left, y: e.clientY - rect.top }, true);
  };
  // 放大态拖拽平移；未放大态左右拖拽滑动切换上一张 / 下一张
  view.onpointerdown = e => {
    if (mode !== 'reading' || e.button) return;
    wakeHud();
    if (canPanView()) {
      drag = { x: e.clientX + view.scrollLeft, y: e.clientY + view.scrollTop };
      view.setPointerCapture(e.pointerId);
      view.classList.add('panning');
      return;
    }
    swipe = {
      id: e.pointerId, startX: e.clientX, startY: e.clientY,
      startTime: performance.now(), dx: 0, active: false, canceled: false
    };
  };
  view.onpointermove = e => {
    if (mode === 'reading') wakeHud();
    if (drag) {
      view.scrollTo(drag.x - e.clientX, drag.y - e.clientY);
      return;
    }
    if (!swipe || e.pointerId !== swipe.id || swipe.canceled) return;
    const dx = e.clientX - swipe.startX;
    const dy = e.clientY - swipe.startY;
    if (!swipe.active) {
      if (Math.abs(dy) > 14 && Math.abs(dy) > Math.abs(dx)) {
        swipe.canceled = true;
        return;
      }
      if (Math.abs(dx) >= 8 && Math.abs(dx) > Math.abs(dy) * 1.15) {
        swipe.active = true;
        try { view.setPointerCapture(e.pointerId); } catch { /* 忽略 */ }
        view.classList.add('swiping-ptr');
      } else {
        return;
      }
    }
    swipe.dx = dx;
    const wantNext = dx < 0;
    const blocked = wantNext ? page >= doc.pages : page <= 1;
    setSwipeOffset(clamp(dx * (blocked ? 0.22 : 0.72), -140, 140));
  };
  function finishPointerSwipe(canceled) {
    if (drag) {
      drag = null;
      view.classList.remove('panning');
    }
    if (!swipe) return;
    const cur = swipe;
    swipe = null;
    view.classList.remove('swiping-ptr');
    if (!cur.active) return;
    if (canceled) {
      clearSwipeOffset(true);
      return;
    }
    const dx = cur.dx;
    const dt = Math.max(16, performance.now() - cur.startTime);
    const velocity = Math.abs(dx) / dt;
    const triggered = Math.abs(dx) >= 64 || (Math.abs(dx) >= 28 && velocity >= 0.35);
    if (!triggered) {
      clearSwipeOffset(true);
      return;
    }
    const wantNext = dx < 0;
    const blocked = wantNext ? page >= doc.pages : page <= 1;
    if (blocked) {
      clearSwipeOffset(true);
      showBadge(wantNext ? '已是最后一页' : '已是第一页', 900);
      return;
    }
    clearSwipeOffset(false);
    turn(wantNext ? page + 1 : page - 1, wantNext ? 'next' : 'prev');
  }
  view.onpointerup = e => { if (drag || swipe?.id === e.pointerId) finishPointerSwipe(false); };
  view.onpointercancel = e => { if (drag || swipe?.id === e.pointerId) finishPointerSwipe(true); };
  view.onlostpointercapture = () => finishPointerSwipe(false);

  // 触控板双指左右滑动切换上一张 / 下一张（带防惯性连翻锁与放大贴边保护）
  view.addEventListener('wheel', e => {
    if (mode !== 'reading' || e.ctrlKey || e.metaKey) return;
    const absX = Math.abs(e.deltaX), absY = Math.abs(e.deltaY);
    if (absX <= 1.2 || absX <= absY * 1.15) return;
    const now = performance.now();
    if (wheelState.locked) {
      if (!hasHorizontalOverflow()) e.preventDefault();
      clearTimeout(wheelState.lockTimer);
      wheelState.lockTimer = setTimeout(() => {
        wheelState.locked = false;
        wheelState.acc = 0;
      }, 180);
      return;
    }
    if (now - wheelState.lastAt > 160) {
      wheelState.acc = 0;
      wheelState.overflow = hasHorizontalOverflow();
      wheelState.atLeft = view.scrollLeft <= 2;
      wheelState.atRight = view.scrollLeft + view.clientWidth >= view.scrollWidth - 2;
    }
    wheelState.lastAt = now;
    const allowTurn = !wheelState.overflow ||
      (wheelState.atLeft && e.deltaX < 0) ||
      (wheelState.atRight && e.deltaX > 0);
    if (!allowTurn) return;

    e.preventDefault();
    wakeHud();
    wheelState.acc += e.deltaX;
    const wantNext = wheelState.acc > 0;
    const blocked = wantNext ? page >= doc.pages : page <= 1;
    const visual = clamp(-wheelState.acc * (blocked ? 0.16 : 0.45), -76, 76);
    setSwipeOffset(visual);

    clearTimeout(wheelState.resetTimer);
    const threshold = wheelState.overflow ? 96 : 54;
    if (Math.abs(wheelState.acc) >= threshold) {
      lockWheelSwipe();
      if (blocked) {
        clearSwipeOffset(true);
        showBadge(wantNext ? '已是最后一页' : '已是第一页', 900);
      } else {
        clearSwipeOffset(false);
        turn(wantNext ? page + 1 : page - 1, wantNext ? 'next' : 'prev');
      }
      return;
    }
    wheelState.resetTimer = setTimeout(() => {
      wheelState.acc = 0;
      clearSwipeOffset(true);
    }, 160);
  }, { passive: false });

  root.addEventListener('wheel', e => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    const factor = Math.exp(-e.deltaY * 0.012);
    if (mode === 'reading') {
      const rect = view.getBoundingClientRect();
      magnify(zoom * factor, { x: e.clientX - rect.left, y: e.clientY - rect.top }, true);
    } else scaleGrid(+slider.value * factor);
  }, { passive: false });

  pageInput.onfocus = () => pageInput.select();
  pageInput.onchange = () => commitPageInput(pageInput);
  if (hudPage) {
    hudPage.onfocus = () => { wakeHud(); hudPage.select(); };
    hudPage.onchange = () => commitPageInput(hudPage);
  }
  if (hudRange) {
    hudRange.onpointerdown = () => { draggingRange = true; wakeHud(); };
    hudRange.oninput = () => {
      draggingRange = true;
      wakeHud();
      const target = clamp(+hudRange.value, 1, doc?.pages || 1);
      if (hudPage) hudPage.value = target;
      showBadge('第 ' + target + ' / ' + (doc?.pages || 1) + ' 页', 900);
    };
    hudRange.onchange = () => {
      draggingRange = false;
      const target = clamp(+hudRange.value, 1, doc?.pages || 1);
      if (doc && target !== page) turn(target, target > page ? 'next' : 'prev');
      else syncReaderUI();
      view.focus({ preventScroll: true });
    };
  }
  if (overviewJump) {
    overviewJump.onsubmit = e => { e.preventDefault(); commitOverviewJump(); };
  }
  if (hud) {
    hud.addEventListener('pointerenter', () => { clearTimeout(hudIdleTimer); reader?.classList.remove('hud-idle'); });
    hud.addEventListener('pointerleave', () => wakeHud());
  }

  async function add(paths) {
    if (importing) return;
    importing = true;
    button('add').disabled = button('choose').disabled = true;
    message('正在导入课堂资料…', 0);
    try {
      const result = await api.pdfAdd(paths);
      if (!result) { message(''); return; }
      docs = await api.pdfList();
      if (!root.open) return;
      search.value = '';
      libraryTop = 0;
      showLibrary();
      const { added, errors, duplicates } = result;
      if (added.length === 1) overview(docs.find(d => d.id === added[0]));
      const info = [];
      if (added.length > duplicates) info.push('新增 ' + (added.length - duplicates) + ' 份');
      if (duplicates) info.push('已在库中 ' + duplicates + ' 份');
      if (errors.length) info.push(errors.length + ' 份未导入，' + errors[0]);
      message(info.join(' · ') || '没有找到 PDF 文件', errors.length ? 8000 : 2500);
    } catch { message('导入失败，请检查文件或剩余空间'); }
    finally { importing = false; button('add').disabled = button('choose').disabled = false; }
  }
  window.addEventListener('drop', e => {
    if (!root.open || !window.api?.pdfAdd) return;
    const files = [...(e.dataTransfer?.files || [])];
    if (!files.length) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const paths = files.map(f => api.pathForFile(f)).filter(Boolean);
    if (!paths.length) return;
    add(paths);
  }, true);

  const commands = {
    back, close, add: () => add(), choose: () => add(), resume: () => read(page), grid: back,
    prev: () => turn(page - 1, 'prev'), next: () => turn(page + 1, 'next'),
    fit: () => magnify(1, null, true), wide: () => magnify('wide', null, true),
    smaller: () => step(-1), larger: () => step(1), in: () => step(1), out: () => step(-1)
  };
  for (const [key, fn] of Object.entries(commands)) button(key).onclick = fn;

  const hudCommands = {
    grid: back,
    prev: () => turn(page - 1, 'prev'),
    next: () => turn(page + 1, 'next'),
    jump: () => { if (hudPage) { commitPageInput(hudPage); view.focus({ preventScroll: true }); } },
    smaller: () => step(-1),
    larger: () => step(1),
    fit: () => magnify(1, null, true),
    wide: () => magnify('wide', null, true),
  };
  for (const [key, fn] of Object.entries(hudCommands)) {
    for (const el of $$('[data-pdf-hud="' + key + '"]')) el.onclick = fn;
  }

  function action(key) {
    if (key === 'pdfLibrary') close();
    if (key === 'zoomIn' || key === 'zoomOut') step(key === 'zoomIn' ? 1 : -1);
    if (key === 'zoomFit') mode === 'reading' ? magnify('wide', null, true) : scaleGrid(mode === 'library' ? 204 : 174);
  }
  root.oncancel = e => { e.preventDefault(); back(); };
  window.addEventListener('keydown', e => {
    if (!root.open) return;
    if (window.VideoPlayer?.active()) return;
    const inPdfInput = e.target === search || e.target === pageInput || e.target === hudPage || e.target === overviewPage;
    if (!e.isComposing && window.App?.handleSurfaceKeydown?.(e, inPdfInput)) {
      return;
    }
    if (!e.isComposing && window.App?.matchSidebarShortcut?.(e, inPdfInput)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat) window.App.doAction('toggleSidebar');
      return;
    }
    e.stopImmediatePropagation();
    if (e.isComposing) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      if (e.target === hudPage || e.target === pageInput) {
        syncReaderUI();
        view.focus({ preventScroll: true });
        return;
      }
      if (e.target === overviewPage) {
        overviewPage.value = '';
        scroll.focus({ preventScroll: true });
        return;
      }
      back();
      return;
    }
    if (e.key === 'Tab') revealDrawer();
    if (inPdfInput) {
      if (e.key === 'Enter' && e.target === search) { e.preventDefault(); scroll.focus(); }
      if (e.key === 'Enter' && (e.target === pageInput || e.target === hudPage)) {
        e.preventDefault();
        commitPageInput(e.target);
        view.focus({ preventScroll: true });
      }
      if (e.key === 'Enter' && e.target === overviewPage) {
        e.preventDefault();
        commitOverviewJump();
      }
      return;
    }
    if (e.metaKey || e.ctrlKey) {
      if (e.code === 'KeyO') { e.preventDefault(); close(); }
      else if (e.code === 'KeyF' && mode === 'library' && docs.length) { e.preventDefault(); revealDrawer(); search.focus(); }
      else if (e.code === 'KeyG' && (mode === 'reading' || (mode === 'overview' && doc?.pages > 1))) {
        e.preventDefault();
        focusPageJump();
      }
      else if (['Equal', 'Minus', 'Digit0'].includes(e.code)) {
        e.preventDefault();
        action(e.code === 'Equal' ? 'zoomIn' : e.code === 'Minus' ? 'zoomOut' : 'zoomFit');
      }
      return;
    }
    if (e.key === 'g' || e.key === 'G') {
      if (mode === 'reading' || (mode === 'overview' && doc?.pages > 1)) {
        e.preventDefault();
        focusPageJump();
        return;
      }
    }
    if (['+', '=', '-', '0'].includes(e.key)) {
      e.preventDefault();
      if (e.key === '0') mode === 'reading' ? magnify(1, null, true) : action('zoomFit');
      else step(e.key === '-' ? -1 : 1);
    } else if (mode === 'reading') {
      const next = {
        ArrowLeft: [page - 1, 'prev'],
        ArrowRight: [page + 1, 'next'],
        PageUp: [page - 1, 'prev'],
        PageDown: [page + 1, 'next'],
        Home: [1, 'prev'],
        End: [doc.pages, 'next']
      };
      if (e.key in next) { e.preventDefault(); turn(next[e.key][0], next[e.key][1]); }
    }
  }, true);
  for (const type of ['paste', 'copy', 'cut', 'keyup']) window.addEventListener(type, e => {
    if (root.open) e.stopImmediatePropagation();
  }, true);
  window.addEventListener('resize', () => {
    if (!root.open) return;
    if (mode === 'reading') resizePage();
    else layout(topIndex());
  });
  window.PdfPreview = {
    open, close, back,
    handleEscape: () => { if (!root.open) return false; back(); return true; },
    active: () => root.open,
    action,
    onStateChange: (fn) => { stateChangeListener = typeof fn === 'function' ? fn : null; }
  };
})();
