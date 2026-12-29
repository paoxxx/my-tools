/* 考场场景：图片/视频仓库、拖入导入、循环播放、左右切换。
   文件复制到 NotePro-Next 独立数据目录，原素材不修改。 */
(function () {
  const root = document.createElement('div');
  root.className = 'sc';
  root.innerHTML = `
    <div class="sc-stage">
      <video muted autoplay playsinline loop preload="auto" disablepictureinpicture></video>
      <img alt="">
      <i class="ti ti-photo-video sc-empty"></i>
    </div>
    <div class="sc-warehouse" aria-hidden="true">
      <div class="sc-wh-head">
        <div class="sc-wh-title" aria-hidden="true">
          <i class="ti ti-layout-grid"></i>
        </div>
        <div class="sc-wh-actions">
          <button class="sc-wh-btn sc-wh-folder" type="button" aria-label="打开场景文件夹"><i class="ti ti-folder-open"></i></button>
          <button class="sc-wh-btn sc-wh-refresh" type="button" aria-label="刷新场景仓库"><i class="ti ti-refresh"></i></button>
          <button class="sc-wh-btn sc-wh-add" type="button" aria-label="添加场景"><i class="ti ti-plus"></i></button>
          <button class="sc-wh-btn sc-wh-close" type="button" aria-label="关闭场景仓库"><i class="ti ti-x"></i></button>
        </div>
      </div>
      <div class="sc-wh-body">
        <div class="sc-wh-sections">
          <section class="sc-section sc-section-video" data-type="video" hidden>
            <div class="sc-sec-head" aria-hidden="true">
              <i class="ti ti-video"></i>
            </div>
            <div class="sc-list sc-list-video" data-type="video"></div>
          </section>
          <section class="sc-section sc-section-image" data-type="image" hidden>
            <div class="sc-sec-head" aria-hidden="true">
              <i class="ti ti-photo"></i>
            </div>
            <div class="sc-list sc-list-image" data-type="image"></div>
          </section>
        </div>
        <div class="sc-wh-empty" hidden>
          <i class="ti ti-photo-video"></i>
        </div>
      </div>
    </div>
    <div class="sc-bar">
      <button class="sc-btn sc-prev" title="上一个"><i class="ti ti-chevron-left"></i></button>
      <button class="sc-btn sc-play" title="播放／暂停"><i class="ti ti-player-play"></i></button>
      <button class="sc-btn sc-next" title="下一个"><i class="ti ti-chevron-right"></i></button>
      <button class="sc-btn sc-grid" title="场景仓库"><i class="ti ti-layout-grid"></i></button>
      <button class="sc-btn sc-add" title="添加场景"><i class="ti ti-plus"></i></button>
      <button class="sc-btn sc-remove" title="移除当前场景" disabled><i class="ti ti-minus"></i></button>
    </div>`;

  const video = root.querySelector('video');
  const image = root.querySelector('img');
  const empty = root.querySelector('.sc-empty');
  const warehouseEl = root.querySelector('.sc-warehouse');
  const whBody = root.querySelector('.sc-wh-body');
  const whEmpty = root.querySelector('.sc-wh-empty');
  const videoSec = root.querySelector('.sc-section-video');
  const imageSec = root.querySelector('.sc-section-image');
  const videoListEl = root.querySelector('.sc-list-video');
  const imageListEl = root.querySelector('.sc-list-image');
  const gridBtn = root.querySelector('.sc-grid');
  const whRefreshBtn = root.querySelector('.sc-wh-refresh');
  const playBtn = root.querySelector('.sc-play');
  const removeBtn = root.querySelector('.sc-remove');
  let removing = false;
  let refreshing = false;
  let warehouseOpen = false;
  let scenes = [], index = -1, playing = true, drag = null;
  let pendingCanPlay = null;
  const saved = (window.Store && window.Store.pref('scenes')) || {};
  // 仅当用户在分类内手动拖拽排序后才记录 manualOrder，默认严格遵循「视频在上、图片在下、由旧到新」。
  let manualOrder = saved.sortVersion === 2 && Array.isArray(saved.manualOrder) ? saved.manualOrder : [];
  const save = () => {
    if (window.Store) {
      window.Store.pref('scenes', {
        current: scenes[index] ? scenes[index].id : '',
        sortVersion: 2,
        manualOrder,
      });
    }
  };
  let controlsTimer = 0;
  const CONTROL_TRIGGER_HEIGHT = 80;
  const CONTROL_HIDE_DELAY = 0;
  function revealControls() {
    clearTimeout(controlsTimer);
    root.classList.add('controls');
  }
  function hideControls(delay = CONTROL_HIDE_DELAY) {
    clearTimeout(controlsTimer);
    if (delay <= 0) {
      root.classList.remove('controls');
      return;
    }
    controlsTimer = setTimeout(() => root.classList.remove('controls'), delay);
  }
  function handlePointerMove(e) {
    if (drag || warehouseOpen) return;
    const overControls = e.target.closest && e.target.closest('.sc-bar');
    const nearBottom = root.getBoundingClientRect().bottom - e.clientY <= CONTROL_TRIGGER_HEIGHT;
    if (nearBottom || overControls) revealControls(); else hideControls();
  }

  function setPlayIcon() { playBtn.querySelector('i').className = 'ti ' + (playing ? 'ti-player-pause' : 'ti-player-play'); }
  function clearPendingCanPlay() {
    if (pendingCanPlay) {
      video.removeEventListener('canplay', pendingCanPlay);
      pendingCanPlay = null;
    }
  }
  function playStageVideo() {
    if (!video.classList.contains('on') || !video.getAttribute('src')) return;
    clearPendingCanPlay();
    video.muted = true;
    video.autoplay = true;
    video.loop = true;
    const p = video.play();
    if (p && typeof p.catch === 'function') {
      p.catch(() => {
        if (!playing || warehouseOpen || !window.Float.isVisible('scenes')) return;
        pendingCanPlay = () => {
          pendingCanPlay = null;
          if (playing && !warehouseOpen && window.Float.isVisible('scenes') && video.classList.contains('on')) {
            video.play().catch(() => {});
          }
        };
        video.addEventListener('canplay', pendingCanPlay, { once: true });
      });
    }
  }
  function releaseThumbVideos() {
    warehouseEl.querySelectorAll('.sc-list video').forEach((v) => {
      try {
        v.pause();
        v.removeAttribute('src');
        v.load();
      } catch {}
    });
  }
  function setWarehouseOpen(open, skipResume = false) {
    const next = !!open;
    warehouseOpen = next;
    warehouseEl.classList.toggle('on', next);
    warehouseEl.setAttribute('aria-hidden', next ? 'false' : 'true');
    root.classList.toggle('warehouse-open', next);
    document.body.classList.toggle('exam-warehouse-open', next && isExamActive());
    gridBtn.classList.toggle('on', next);
    if (next) {
      clearTimeout(controlsTimer);
      root.classList.remove('controls');
      clearPendingCanPlay();
      if (video.classList.contains('on')) video.pause();
      renderList();
      requestAnimationFrame(() => {
        const cur = warehouseEl.querySelector('.sc-item.on');
        if (cur && cur.scrollIntoView) cur.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      });
    } else {
      endDrag(false);
      releaseThumbVideos();
      if (!skipResume && isExamActive() && playing && video.classList.contains('on')) playStageVideo();
    }
  }
  function showCurrent(forceAutoPlay = false) {
    const item = scenes[index];
    if (forceAutoPlay) {
      playing = true;
      setPlayIcon();
    }
    clearPendingCanPlay();
    video.classList.remove('on');
    image.classList.remove('on');
    empty.style.display = item ? 'none' : '';
    const activeId = item ? item.id : '';
    warehouseEl.querySelectorAll('.sc-item').forEach((b) => b.classList.toggle('on', b.dataset.id === activeId));
    root.querySelectorAll('.sc-prev,.sc-next,.sc-play').forEach((b) => { b.disabled = !item; });
    removeBtn.disabled = !item || removing;
    if (!item) {
      releaseVideo();
      image.removeAttribute('src');
      save();
      return;
    }
    // 场景关闭时只保留清单，不加载媒体；进入考场后再按需创建解码器。
    if (!window.Float.isVisible('scenes')) {
      video.pause();
      save();
      return;
    }
    if (item.type === 'image') {
      if (video.hasAttribute('src')) releaseVideo();
      image.src = item.url;
      image.classList.add('on');
      playBtn.disabled = true;
    } else {
      image.removeAttribute('src');
      const changed = video.getAttribute('src') !== item.url;
      if (changed) {
        video.pause();
        video.src = item.url;
      }
      video.classList.add('on');
      playBtn.disabled = false;
      if (playing && !warehouseOpen && window.Float.isVisible('scenes')) {
        playStageVideo();
      } else {
        video.pause();
      }
    }
    save();
  }
  function releaseVideo() {
    clearPendingCanPlay();
    video.pause();
    video.removeAttribute('src');
    video.load();
  }
  function createSceneCard(item, globalIndex) {
    const card = document.createElement('div');
    card.className = 'sc-item' + (globalIndex === index ? ' on' : '');
    card.setAttribute('role', 'button');
    card.tabIndex = 0;
    card.draggable = false;
    card.dataset.id = item.id;
    card.dataset.type = item.type;

    const thumb = document.createElement('div');
    thumb.className = 'sc-thumb';
    let vidEl = null;
    if (item.type === 'image') {
      const imgEl = document.createElement('img');
      imgEl.src = item.url;
      imgEl.alt = '';
      imgEl.loading = 'lazy';
      imgEl.decoding = 'async';
      imgEl.draggable = false;
      thumb.appendChild(imgEl);
    } else {
      const iconFallback = document.createElement('i');
      iconFallback.className = 'ti ti-video sc-vid-fallback';
      thumb.appendChild(iconFallback);
      vidEl = document.createElement('video');
      vidEl.src = item.url + '#t=0.1';
      vidEl.muted = true;
      vidEl.playsInline = true;
      vidEl.loop = true;
      vidEl.preload = 'metadata';
      vidEl.disablePictureInPicture = true;
      thumb.appendChild(vidEl);
      const typeBadge = document.createElement('span');
      typeBadge.className = 'sc-type-badge';
      typeBadge.innerHTML = '<i class="ti ti-video"></i>';
      thumb.appendChild(typeBadge);
    }

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'sc-item-del';
    delBtn.setAttribute('aria-label', '移除该场景');
    delBtn.innerHTML = '<i class="ti ti-trash"></i>';
    delBtn.onclick = (e) => {
      e.stopPropagation();
      removeSceneById(item.id);
    };
    thumb.appendChild(delBtn);

    card.appendChild(thumb);
    if (vidEl) {
      card.addEventListener('pointerenter', () => {
        if (!drag) vidEl.play().catch(() => {});
      });
      card.addEventListener('pointerleave', () => {
        try { vidEl.pause(); } catch {}
      });
    }
    const activate = () => {
      index = globalIndex;
      setWarehouseOpen(false, true);
      showCurrent(true);
    };
    card.onclick = (e) => {
      if (e.target.closest('.sc-item-del')) return;
      activate();
    };
    card.onkeydown = (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        activate();
      }
    };
    return card;
  }
  function renderList() {
    endDrag(false);
    releaseThumbVideos();
    videoListEl.innerHTML = '';
    imageListEl.innerHTML = '';
    const videos = [];
    const images = [];
    scenes.forEach((item, globalIndex) => {
      if (item.type === 'video') videos.push({ item, globalIndex });
      else images.push({ item, globalIndex });
    });
    whEmpty.hidden = scenes.length > 0;
    videoSec.hidden = videos.length === 0;
    imageSec.hidden = images.length === 0;
    if (!warehouseOpen) return;
    videos.forEach(({ item, globalIndex }) => {
      videoListEl.appendChild(createSceneCard(item, globalIndex));
    });
    images.forEach(({ item, globalIndex }) => {
      imageListEl.appendChild(createSceneCard(item, globalIndex));
    });
  }
  // 仓库内分栏 4 列网格支持各自栏内 2D 拖拽排序与上下自动滚动，系统文件拖放仍交给导入逻辑。
  function clearMarker() {
    warehouseEl.querySelectorAll('.drop-before,.drop-after').forEach(b => b.classList.remove('drop-before', 'drop-after'));
  }
  function findGridDropIndex(cards, x, y) {
    if (!cards.length) return -1;
    const rects = cards.map((el, i) => {
      const r = el.getBoundingClientRect();
      return { i, r, cy: r.top + r.height / 2 };
    });
    const rows = [];
    for (const item of rects) {
      let row = rows.find((g) => Math.abs(g.cy - item.cy) < item.r.height * 0.55);
      if (!row) {
        row = { top: item.r.top, bottom: item.r.bottom, cy: item.cy, items: [] };
        rows.push(row);
      }
      row.top = Math.min(row.top, item.r.top);
      row.bottom = Math.max(row.bottom, item.r.bottom);
      row.items.push(item);
    }
    let targetRow = rows.find((row) => y >= row.top - 12 && y <= row.bottom + 12);
    if (!targetRow) {
      if (y < rows[0].top) return 0;
      if (y > rows[rows.length - 1].bottom) return cards.length;
      targetRow = rows.reduce((best, row) => Math.abs(row.cy - y) < Math.abs(best.cy - y) ? row : best, rows[0]);
    }
    for (const cell of targetRow.items) {
      if (x < cell.r.left + cell.r.width / 2) return cell.i;
    }
    return targetRow.items[targetRow.items.length - 1].i + 1;
  }
  function updateDrop() {
    const bounds = whBody.getBoundingClientRect();
    const { x, y, gridEl } = drag;
    const inside = x >= bounds.left - 16 && x <= bounds.right + 16 && y >= bounds.top - 16 && y <= bounds.bottom + 16;
    const speed = !inside ? 0 : y < bounds.top + 46 ? -11 : y > bounds.bottom - 46 ? 11 : 0;
    if (speed) whBody.scrollTop += speed;
    const cards = [...gridEl.children];
    const to = inside ? findGridDropIndex(cards, x, y) : -1;
    if (drag.to !== to) {
      clearMarker();
      if (to >= 0 && cards.length) {
        if (cards[to]) cards[to].classList.add('drop-before');
        else cards[cards.length - 1].classList.add('drop-after');
      }
      drag.to = to;
    }
    if (speed) drag.frame = requestAnimationFrame(updateDrop);
  }
  function endDrag(apply) {
    if (!drag) return;
    const { from, to, frame, button, pointer, type } = drag;
    drag = null;
    cancelAnimationFrame(frame);
    button.classList.remove('dragging');
    clearMarker();
    if (button.hasPointerCapture(pointer)) button.releasePointerCapture(pointer);
    if (!apply || to == null || to < 0 || to === from || to === from + 1) return;
    const current = scenes[index];
    const videos = scenes.filter((s) => s.type === 'video');
    const images = scenes.filter((s) => s.type !== 'video');
    const group = type === 'video' ? videos : images;
    if (from < 0 || from >= group.length) return;
    const [moved] = group.splice(from, 1);
    group.splice(to > from ? to - 1 : to, 0, moved);
    scenes = [...videos, ...images];
    manualOrder = scenes.map((s) => s.id);
    index = scenes.indexOf(current);
    save();
    renderList();
  }
  function bindGridDrag(gridEl, type) {
    gridEl.onpointerdown = e => {
      if (e.target.closest('.sc-item-del')) return;
      const button = e.target.closest('.sc-item');
      if (!button || drag || e.button !== 0) return;
      const cards = [...gridEl.children];
      const from = cards.indexOf(button);
      if (from < 0) return;
      button.setPointerCapture(e.pointerId);
      drag = { from, button, gridEl, type, pointer: e.pointerId, startX: e.clientX, startY: e.clientY, moved: false };
    };
    gridEl.onpointermove = e => {
      if (!drag || drag.pointer !== e.pointerId) return;
      if (!drag.moved && Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) < 6) return;
      drag.moved = true;
      drag.button.classList.add('dragging');
      drag.x = e.clientX;
      drag.y = e.clientY;
      cancelAnimationFrame(drag.frame);
      updateDrop();
    };
    gridEl.onpointerup = e => {
      if (drag?.pointer !== e.pointerId) return;
      if (drag.moved) {
        // 即使放回原位也不要触发切换场景。
        const suppress = event => event.stopImmediatePropagation();
        gridEl.addEventListener('click', suppress, { capture: true, once: true });
        setTimeout(() => gridEl.removeEventListener('click', suppress, true), 0);
      }
      endDrag(drag.moved);
    };
    gridEl.onlostpointercapture = e => { if (drag?.pointer === e.pointerId) endDrag(false); };
  }
  bindGridDrag(videoListEl, 'video');
  bindGridDrag(imageListEl, 'image');

  function compareOldToNew(a, b) {
    const da = Number(a.modified || a.created || 0);
    const db = Number(b.modified || b.created || 0);
    if (da !== db) return da - db;
    return String(a.name || '').localeCompare(String(b.name || ''), 'zh-CN', { numeric: true });
  }
  function sortScenes(next) {
    const list = Array.isArray(next) ? next.slice() : [];
    const videos = list.filter((item) => item.type === 'video');
    const images = list.filter((item) => item.type !== 'video');
    const rank = manualOrder.length ? new Map(manualOrder.map((id, i) => [id, i])) : null;
    const sortGroup = (group) => group.sort((a, b) => {
      if (rank) {
        const ar = rank.has(a.id) ? rank.get(a.id) : Number.MAX_SAFE_INTEGER;
        const br = rank.has(b.id) ? rank.get(b.id) : Number.MAX_SAFE_INTEGER;
        if (ar !== br) return ar - br;
      }
      return compareOldToNew(a, b);
    });
    return [...sortGroup(videos), ...sortGroup(images)];
  }
  function useList(next, added) {
    const old = scenes[index] && scenes[index].id;
    scenes = sortScenes(next);
    const hasAdded = !!(added && added.length);
    const wanted = hasAdded ? added[added.length - 1] : (old || saved.current);
    index = scenes.findIndex((x) => x.id === wanted);
    if (index < 0 && scenes.length) index = 0;
    renderList();
    showCurrent(hasAdded);
  }
  async function refresh() {
    if (!window.api || !window.api.sceneList) return useList([]);
    useList(await window.api.sceneList());
  }
  async function manualRefresh() {
    if (refreshing) return;
    refreshing = true;
    whRefreshBtn.disabled = true;
    whRefreshBtn.classList.add('spinning');
    try {
      await refresh();
    } finally {
      setTimeout(() => {
        whRefreshBtn.classList.remove('spinning');
        whRefreshBtn.disabled = false;
        refreshing = false;
      }, 360);
    }
  }
  async function choose() {
    if (!window.api || !window.api.sceneChoose) return;
    const r = await window.api.sceneChoose();
    useList(r.scenes, r.added);
    if (!warehouseOpen && r.added && r.added.length > 1) setWarehouseOpen(true);
  }
  async function importFiles(files) {
    if (!window.api || !window.api.sceneImport) return;
    const paths = [...files].map((f) => window.api.pathForFile(f)).filter(Boolean);
    if (!paths.length) return;
    const r = await window.api.sceneImport(paths);
    useList(r.scenes, r.added);
    if (!warehouseOpen && r.added && r.added.length > 1) setWarehouseOpen(true);
  }
  async function removeSceneById(id) {
    const targetIdx = scenes.findIndex((s) => s.id === id);
    const item = scenes[targetIdx];
    if (!item || removing || !window.api?.sceneRemove) return;
    removing = removeBtn.disabled = true;
    try {
      const next = await window.api.sceneRemove(item.id);
      if (!next) return;
      const current = scenes[index];
      const fallback = current === item ? scenes[targetIdx + 1] || scenes[targetIdx - 1] : current;
      useList(next, fallback ? [fallback.id] : []);
    } catch (err) {
      window.alert('无法移除场景，请检查场景文件夹权限后重试。');
    } finally {
      removing = false;
      removeBtn.disabled = !scenes[index];
    }
  }
  removeBtn.onclick = () => {
    const item = scenes[index];
    if (item) removeSceneById(item.id);
  };
  function move(d) {
    if (!scenes.length) return;
    index = (index + d + scenes.length) % scenes.length;
    showCurrent(true);
  }

  // 考场界面任意窗口尺寸下：双指左右滑动切换上下场景（带 macOS 触控板惯性防连跳）
  let swipeAccX = 0;
  let swipeLocked = false;
  let swipeLastAt = 0;
  let swipeTriggeredAt = 0;
  let swipeLastAbsX = 0;
  let swipeLastSign = 0;
  let swipeIdleTimer = 0;
  let pinchAccY = 0;
  let pinchLocked = false;
  let pinchLastAt = 0;
  let pinchLastSign = 0;
  let pinchIdleTimer = 0;
  function resetPinch() {
    pinchAccY = 0;
    pinchLocked = false;
    pinchLastSign = 0;
    clearTimeout(pinchIdleTimer);
    pinchIdleTimer = 0;
  }
  function resetSwipe() {
    swipeAccX = 0;
    swipeLocked = false;
    swipeLastAbsX = 0;
    swipeLastSign = 0;
    clearTimeout(swipeIdleTimer);
    swipeIdleTimer = 0;
    resetPinch();
  }
  // 双指捏合（deltaY > 0）进入全屏场景仓库，双指放大（deltaY < 0）回到考场场景（类 macOS 四指捏合进启动台）
  const PINCH_THRESHOLD = 20;
  window.addEventListener('wheel', (e) => {
    if (!e.ctrlKey) return;
    if (!isExamActive()) return;
    if (window.VideoPlayer?.active?.() || window.PdfPreview?.active?.() || window.MindSpace?.isActive?.() || window.IncognitoBrowser?.active?.()) return;
    e.preventDefault();
    e.stopPropagation();
    const dy = Number(e.deltaY) || 0;
    if (Math.abs(dy) < 0.5) return;
    const now = Date.now();
    const sign = dy > 0 ? 1 : -1;
    if (now - pinchLastAt > 260) {
      pinchAccY = 0;
      pinchLocked = false;
      pinchLastSign = 0;
    }
    clearTimeout(pinchIdleTimer);
    pinchIdleTimer = setTimeout(resetPinch, 260);
    if (pinchLocked) {
      if (pinchLastSign !== 0 && sign !== pinchLastSign) {
        pinchLocked = false;
        pinchAccY = 0;
      } else {
        pinchLastAt = now;
        return;
      }
    }
    if (pinchAccY !== 0 && Math.sign(pinchAccY) !== sign) pinchAccY = 0;
    pinchAccY += dy;
    pinchLastAt = now;
    pinchLastSign = sign;
    if (!warehouseOpen && pinchAccY >= PINCH_THRESHOLD) {
      pinchAccY = 0;
      pinchLocked = true;
      setWarehouseOpen(true);
    } else if (warehouseOpen && pinchAccY <= -PINCH_THRESHOLD) {
      pinchAccY = 0;
      pinchLocked = true;
      setWarehouseOpen(false);
    }
  }, { passive: false, capture: true });
  root.addEventListener('wheel', (e) => {
    if (!isExamActive() || warehouseOpen || scenes.length <= 1) return;
    if (e.ctrlKey || e.metaKey) return;
    const dx = Number(e.deltaX) || 0;
    const dy = Number(e.deltaY) || 0;
    const absX = Math.abs(dx);
    const absY = Math.abs(dy);
    if (absX < 1.5 || absX <= absY * 1.25) return;
    e.preventDefault();
    const now = Date.now();
    const sign = dx > 0 ? 1 : -1;
    if (now - swipeLastAt > 240) {
      swipeAccX = 0;
      swipeLocked = false;
      swipeLastAbsX = 0;
    }
    clearTimeout(swipeIdleTimer);
    swipeIdleTimer = setTimeout(resetSwipe, 240);
    if (swipeLocked) {
      const reversed = swipeLastSign !== 0 && sign !== swipeLastSign && absX >= 8;
      const freshFlick = absX > swipeLastAbsX + 18 && (now - swipeTriggeredAt > 220);
      if (reversed || freshFlick) {
        swipeLocked = false;
        swipeAccX = 0;
      } else {
        swipeLastAt = now;
        swipeLastAbsX = absX;
        swipeLastSign = sign;
        return;
      }
    }
    if (swipeAccX !== 0 && Math.sign(swipeAccX) !== sign) swipeAccX = 0;
    swipeAccX += dx;
    swipeLastAt = now;
    swipeLastAbsX = absX;
    swipeLastSign = sign;
    const threshold = Math.max(36, Math.min(55, (root.clientWidth || window.innerWidth) * 0.05));
    if (Math.abs(swipeAccX) >= threshold) {
      const dir = swipeAccX > 0 ? 1 : -1;
      swipeAccX = 0;
      swipeLocked = true;
      swipeTriggeredAt = now;
      move(dir);
    }
  }, { passive: false });

  root.querySelector('.sc-prev').onclick = () => move(-1);
  root.querySelector('.sc-next').onclick = () => move(1);
  gridBtn.onclick = () => setWarehouseOpen(!warehouseOpen);
  root.querySelector('.sc-add').onclick = choose;
  root.querySelector('.sc-wh-folder').onclick = () => {
    if (window.api && window.api.sceneOpenDir) window.api.sceneOpenDir().catch(() => {});
  };
  whRefreshBtn.onclick = manualRefresh;
  root.querySelector('.sc-wh-add').onclick = choose;
  root.querySelector('.sc-wh-close').onclick = () => setWarehouseOpen(false);
  playBtn.onclick = () => {
    if (!video.classList.contains('on')) return;
    playing = !playing;
    if (playing) playStageVideo(); else { clearPendingCanPlay(); video.pause(); }
    setPlayIcon();
  };
  root.addEventListener('dragover', (e) => { e.preventDefault(); root.classList.add('drop'); });
  root.addEventListener('dragleave', (e) => { if (!root.contains(e.relatedTarget)) root.classList.remove('drop'); });
  root.addEventListener('drop', (e) => { e.preventDefault(); root.classList.remove('drop'); importFiles(e.dataTransfer.files); });
  // 画面主体只负责展示。鼠标靠近底部控制区时才唤出按钮，
  // 避免在考官画面中移动鼠标时反复遮挡内容。
  root.addEventListener('pointermove', handlePointerMove);
  root.addEventListener('pointerleave', () => { if (drag) return; clearTimeout(controlsTimer); root.classList.remove('controls'); });

  setPlayIcon();
  window.Float.create('scenes', {
    content: root, w: window.innerWidth, h: window.innerHeight, full: true, layer: 0, cls: 'fp-scenes',
    onShow: () => { resetSwipe(); playing = true; setPlayIcon(); setWarehouseOpen(false); revealControls(); hideControls(1400); refresh(); },
    onHide: () => { resetSwipe(); setWarehouseOpen(false); clearTimeout(controlsTimer); root.classList.remove('controls'); releaseVideo(); },
  });
  const examTools = ['scenes', 'questions', 'timer'];
  function isExamActive() {
    return document.body.classList.contains('exam-mode') || !!(window.Float && window.Float.isVisible('scenes'));
  }
  function setExamMode(open) {
    if (!open) setWarehouseOpen(false);
    document.body.classList.toggle('exam-mode', open);
    examTools.forEach((id) => open ? window.Float.show(id) : window.Float.hide(id));
    if (!open) {
      const ae = document.activeElement;
      if (ae && ae.closest && ae.closest('#fp-scenes, #fp-questions, #fp-timer')) {
        try { ae.blur(); } catch {}
      }
    }
    document.dispatchEvent(new CustomEvent('notepro-exam-change', { detail: { open: !!open } }));
  }
  function handleEscape(e) {
    if (!isExamActive()) return false;
    if (window.VideoPlayer?.active() || window.PdfPreview?.active() || window.MindSpace?.isActive()) return false;
    if (window.Timer?.isEditing?.()) return false;
    if (e && e.target && e.target.closest && e.target.closest('.tm-settings-menu, .tm-in')) return false;
    if (drag) endDrag(false);
    else if (warehouseOpen) setWarehouseOpen(false);
    else setExamMode(false);
    return true;
  }
  document.addEventListener('notepro-exam', () => setExamMode(true));
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.isComposing) return;
    if (handleEscape(e)) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  }, true);
  window.ExamScene = {
    isActive: isExamActive,
    open: () => setExamMode(true),
    close: () => setExamMode(false),
    isWarehouseOpen: () => warehouseOpen,
    openWarehouse: () => setWarehouseOpen(true),
    closeWarehouse: () => setWarehouseOpen(false),
    toggleWarehouse: () => setWarehouseOpen(!warehouseOpen),
    refreshScenes: refresh,
    handleEscape,
  };
  window.addEventListener('beforeunload', () => { releaseThumbVideos(); releaseVideo(); });
  refresh();
})();
