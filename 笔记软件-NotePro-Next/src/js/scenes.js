/* 考场场景：图片/视频仓库、拖入导入、循环播放、左右切换。
   文件复制到 NotePro-Next 独立数据目录，原素材不修改。 */
(function () {
  const root = document.createElement('div');
  root.className = 'sc';
  root.innerHTML = `
    <div class="sc-stage">
      <video muted playsinline loop preload="metadata" disablepictureinpicture></video>
      <img alt="">
      <i class="ti ti-photo-video sc-empty"></i>
    </div>
    <div class="sc-list"></div>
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
  const listEl = root.querySelector('.sc-list');
  const playBtn = root.querySelector('.sc-play');
  const removeBtn = root.querySelector('.sc-remove');
  let removing = false;
  let scenes = [], index = -1, playing = true, drag = null;
  const saved = (window.Store && window.Store.pref('scenes')) || {};
  let sceneOrder = Array.isArray(saved.order) ? saved.order : [];
  const save = () => {
    sceneOrder = scenes.map((item) => item.id);
    if (window.Store) window.Store.pref('scenes', { current: scenes[index] ? scenes[index].id : '', order: sceneOrder });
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
    if (drag) return;
    const overControls = e.target.closest && e.target.closest('.sc-bar, .sc-list');
    const nearBottom = root.getBoundingClientRect().bottom - e.clientY <= CONTROL_TRIGGER_HEIGHT;
    if (nearBottom || overControls) revealControls(); else hideControls();
  }

  function setPlayIcon() { playBtn.querySelector('i').className = 'ti ' + (playing ? 'ti-player-pause' : 'ti-player-play'); }
  function showCurrent() {
    const item = scenes[index];
    video.pause(); video.classList.remove('on'); image.classList.remove('on');
    empty.style.display = item ? 'none' : '';
    root.querySelectorAll('.sc-item').forEach((b, i) => b.classList.toggle('on', i === index));
    root.querySelectorAll('.sc-prev,.sc-next,.sc-play').forEach((b) => { b.disabled = !item; });
    removeBtn.disabled = !item || removing;
    if (!item) {
      releaseVideo();
      image.removeAttribute('src');
      listEl.classList.remove('on');
      root.querySelector('.sc-grid').classList.remove('on');
      save();
      return;
    }
    // 场景关闭时只保留清单，不加载媒体；进入考场后再按需创建解码器。
    if (!window.Float.isVisible('scenes')) { save(); return; }
    if (item.type === 'image') {
      if (video.hasAttribute('src')) releaseVideo();
      image.src = item.url; image.classList.add('on'); playBtn.disabled = true;
    } else {
      image.removeAttribute('src');
      video.src = item.url; video.classList.add('on'); playBtn.disabled = false;
      if (playing && window.Float.isVisible('scenes')) video.play().catch(() => {});
    }
    save();
  }
  function releaseVideo() {
    video.pause();
    video.removeAttribute('src');
    video.load();
  }
  function renderList() {
    endDrag(false);
    listEl.innerHTML = '';
    scenes.forEach((item, i) => {
      const b = document.createElement('button');
      b.className = 'sc-item' + (i === index ? ' on' : '');
      b.title = `${item.name}（拖动可调整顺序）`;
      b.draggable = false;
      b.dataset.id = item.id;
      b.innerHTML = item.type === 'image' ? `<img src="${item.url}" alt="" draggable="false">` : '<i class="ti ti-video"></i>';
      const n = document.createElement('span'); n.className = 'sc-name'; n.textContent = item.name; b.appendChild(n);
      b.onclick = () => { index = i; showCurrent(); };
      listEl.appendChild(b);
    });
  }
  // 仓库内用指针排序，系统文件拖放仍交给导入逻辑。
  function clearMarker() {
    listEl.querySelectorAll('.drop-before,.drop-after').forEach(b => b.classList.remove('drop-before', 'drop-after'));
  }
  function updateDrop() {
    const bounds = listEl.getBoundingClientRect();
    const { x, y } = drag;
    const inside = y >= bounds.top - 12 && y <= bounds.bottom + 12;
    const speed = !inside ? 0 : x < bounds.left + 30 ? -9 : x > bounds.right - 30 ? 9 : 0;
    if (speed) listEl.scrollLeft += speed;
    const cards = [...listEl.children];
    let to = cards.findIndex(b => x < b.getBoundingClientRect().left + b.offsetWidth / 2);
    if (to < 0) to = cards.length;
    if (!inside) to = -1;
    if (drag.to !== to) {
      clearMarker();
      if (to >= 0) (cards[to] || cards[to - 1]).classList.add(cards[to] ? 'drop-before' : 'drop-after');
      drag.to = to;
    }
    if (speed) drag.frame = requestAnimationFrame(updateDrop);
  }
  function endDrag(apply) {
    if (!drag) return;
    const { from, to, frame, button, pointer } = drag;
    drag = null;
    cancelAnimationFrame(frame);
    button.classList.remove('dragging');
    clearMarker();
    if (button.hasPointerCapture(pointer)) button.releasePointerCapture(pointer);
    if (!apply || to == null || to < 0 || to === from || to === from + 1) return;
    const current = scenes[index];
    const [moved] = scenes.splice(from, 1);
    scenes.splice(to > from ? to - 1 : to, 0, moved);
    index = scenes.indexOf(current);
    save();
    renderList();
  }
  listEl.onpointerdown = e => {
    const button = e.target.closest('.sc-item');
    if (!button || drag || e.button !== 0) return;
    const from = scenes.findIndex(item => item.id === button.dataset.id);
    button.setPointerCapture(e.pointerId);
    drag = { from, button, pointer: e.pointerId, start: e.clientX };
    revealControls();
  };
  listEl.onpointermove = e => {
    if (!drag || drag.pointer !== e.pointerId) return;
    if (drag.to == null && Math.abs(e.clientX - drag.start) < 5) return;
    drag.button.classList.add('dragging');
    drag.x = e.clientX;
    drag.y = e.clientY;
    cancelAnimationFrame(drag.frame);
    updateDrop();
  };
  listEl.onpointerup = e => {
    if (drag?.pointer !== e.pointerId) return;
    if (drag.to != null) {
      // 即使放回原位也不要触发切换场景。
      const suppress = event => event.stopImmediatePropagation();
      listEl.addEventListener('click', suppress, { capture: true, once: true });
      setTimeout(() => listEl.removeEventListener('click', suppress, true), 0);
    }
    endDrag(true);
  };
  listEl.onlostpointercapture = e => { if (drag?.pointer === e.pointerId) endDrag(false); };
  function applySavedOrder(next) {
    const rank = new Map(sceneOrder.map((id, i) => [id, i]));
    return next.map((item, original) => ({ item, original })).sort((a, b) => {
      const ar = rank.has(a.item.id) ? rank.get(a.item.id) : Number.MAX_SAFE_INTEGER;
      const br = rank.has(b.item.id) ? rank.get(b.item.id) : Number.MAX_SAFE_INTEGER;
      return ar - br || a.original - b.original;
    }).map((entry) => entry.item);
  }
  function useList(next, added) {
    const old = scenes[index] && scenes[index].id;
    scenes = applySavedOrder(Array.isArray(next) ? next : []);
    const wanted = added && added.length ? added[added.length - 1] : (old || saved.current);
    index = scenes.findIndex((x) => x.id === wanted);
    if (index < 0 && scenes.length) index = 0;
    renderList(); showCurrent();
  }
  async function refresh() {
    if (!window.api || !window.api.sceneList) return useList([]);
    useList(await window.api.sceneList());
  }
  async function choose() {
    if (!window.api || !window.api.sceneChoose) return;
    const r = await window.api.sceneChoose();
    useList(r.scenes, r.added);
    if (r.added && r.added.length) listEl.classList.add('on');
  }
  async function importFiles(files) {
    if (!window.api || !window.api.sceneImport) return;
    const paths = [...files].map((f) => window.api.pathForFile(f)).filter(Boolean);
    if (!paths.length) return;
    const r = await window.api.sceneImport(paths);
    useList(r.scenes, r.added);
    if (scenes.length) listEl.classList.add('on');
  }
  removeBtn.onclick = async () => {
    const item = scenes[index];
    if (!item || removing || !window.api?.sceneRemove) return;
    removing = removeBtn.disabled = true;
    try {
      const next = await window.api.sceneRemove(item.id);
      if (!next) return;
      const current = scenes[index];
      const target = current === item ? scenes[index + 1] || scenes[index - 1] : current;
      useList(next, target ? [target.id] : []);
    } catch (err) {
      window.alert('无法移除场景，请检查场景文件夹权限后重试。');
    } finally {
      removing = false;
      removeBtn.disabled = !scenes[index];
    }
  };
  function move(d) {
    if (!scenes.length) return;
    index = (index + d + scenes.length) % scenes.length;
    showCurrent();
  }

  root.querySelector('.sc-prev').onclick = () => move(-1);
  root.querySelector('.sc-next').onclick = () => move(1);
  root.querySelector('.sc-grid').onclick = (e) => { listEl.classList.toggle('on'); e.currentTarget.classList.toggle('on', listEl.classList.contains('on')); };
  root.querySelector('.sc-add').onclick = choose;
  playBtn.onclick = () => {
    if (!video.classList.contains('on')) return;
    playing = !playing;
    if (playing) video.play().catch(() => {}); else video.pause();
    setPlayIcon();
  };
  root.addEventListener('dragover', (e) => { e.preventDefault(); root.classList.add('drop'); });
  root.addEventListener('dragleave', (e) => { if (!root.contains(e.relatedTarget)) root.classList.remove('drop'); });
  root.addEventListener('drop', (e) => { e.preventDefault(); root.classList.remove('drop'); importFiles(e.dataTransfer.files); });
  // 画面主体只负责展示。鼠标靠近底部控制区时才唤出按钮和待选场景，
  // 避免在考官画面中移动鼠标时反复遮挡内容。
  root.addEventListener('pointermove', handlePointerMove);
  root.addEventListener('pointerleave', () => { if (drag) return; clearTimeout(controlsTimer); root.classList.remove('controls'); });

  setPlayIcon();
  window.Float.create('scenes', {
    content: root, w: window.innerWidth, h: window.innerHeight, full: true, layer: 0, cls: 'fp-scenes',
    onShow: () => { revealControls(); hideControls(1400); refresh(); },
    onHide: () => { endDrag(false); clearTimeout(controlsTimer); root.classList.remove('controls'); releaseVideo(); },
  });
  const examTools = ['scenes', 'questions', 'timer'];
  function isExamActive() {
    return document.body.classList.contains('exam-mode') || !!(window.Float && window.Float.isVisible('scenes'));
  }
  function setExamMode(open) {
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
    if (e && e.target && e.target.closest && e.target.closest('.tm-settings-menu, .tm-input')) return false;
    if (drag) endDrag(false);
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
    handleEscape,
  };
  window.addEventListener('beforeunload', releaseVideo);
  refresh();
})();
