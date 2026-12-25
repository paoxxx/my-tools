/* NotePro-Next 独立外置左侧侧边栏（完全位于主窗口外部，防止被腾讯会议单窗采屏拍到） */
(function () {
  const $ = (s) => document.querySelector(s);
  const api = window.ctrlApi;
  let state = null;
  let activeTab = 'videos';
  let renamingNoteId = null;
  let renamingVideoId = null;
  let lastNoteClick = null;
  let lastVideoClick = null;
  const selectedVideoIds = new Set();
  let lastSelectedVideoId = null;
  let suppressNextVideoClick = false;
  let toastTimer = 0;

  function showToast(msg, ms = 1500) {
    const el = $('#sb-toast');
    if (!el || !msg) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), ms);
  }

  function updateVideoSelectionUI() {
    const box = $('#sb-videolist');
    if (box) {
      box.querySelectorAll('.vid-item').forEach((row) => {
        row.classList.toggle('selected', selectedVideoIds.has(row.dataset.id));
      });
    }
    const bar = $('#sb-sel-bar');
    const cnt = $('#sb-sel-count');
    if (bar && cnt) {
      const n = selectedVideoIds.size;
      bar.hidden = n === 0;
      cnt.textContent = `已选 ${n} 个视频`;
    }
  }

  function clearVideoSelection() {
    if (!selectedVideoIds.size) return;
    selectedVideoIds.clear();
    lastSelectedVideoId = null;
    updateVideoSelectionUI();
  }

  let lastCopyAt = 0;
  async function copySelectedVideos() {
    const now = performance.now();
    if (now - lastCopyAt < 150) return false;
    lastCopyAt = now;
    const list = (state && state.sidebar && Array.isArray(state.sidebar.videos)) ? state.sidebar.videos : [];
    const chosen = list.filter((v) => selectedVideoIds.has(v.id));
    if (!chosen.length) return false;
    const paths = chosen.map((v) => v.path).filter(Boolean);
    if (!paths.length || !api.copyFiles) return false;
    const res = await api.copyFiles(paths);
    if (res && res.ok && res.count > 0) {
      showToast(`已复制 ${res.count} 个视频，微信 ⌘V 即可发送`, 1700);
      return true;
    }
    showToast('复制失败：未找到本地视频文件', 1800);
    return false;
  }

  function send(cmd) {
    return api.send(cmd);
  }

  function applyTabUI() {
    document.querySelectorAll('.sb-tab').forEach((b) => {
      const on = b.dataset.sb === activeTab;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    $('#sb-notes-pane').hidden = activeTab !== 'notes';
    $('#sb-videos-pane').hidden = activeTab !== 'videos';
  }

  function renderNotes() {
    if (renamingNoteId) return;
    const box = $('#sb-notelist');
    const sb = state && state.sidebar;
    if (!box || !sb) return;
    box.innerHTML = '';
    const notes = Array.isArray(sb.notes) ? sb.notes : [];
    for (const n of notes) {
      const d = document.createElement('div');
      d.className = 'note' + (sb.curNoteId === n.id ? ' on' : '');
      d.dataset.id = n.id;
      d.innerHTML = `<div class="t"></div><div class="d">${n.dateText || ''}</div><button class="del" title="删除笔记"><i class="ti ti-trash"></i></button>`;
      d.querySelector('.t').textContent = n.title || '未命名笔记';
      d.onclick = (e) => {
        if (e.target.closest('.del') || e.target.closest('.rn')) return;
        const now = performance.now();
        const lc = lastNoteClick;
        lastNoteClick = { id: n.id, t: now };
        if (lc && lc.id === n.id && now - lc.t < 450 && e.target.closest('.t')) {
          lastNoteClick = null;
          startNoteRename(n);
          return;
        }
        send({ type: 'sidebar:noteOpen', id: n.id, refocusMain: true });
      };
      d.querySelector('.del').onclick = (e) => {
        e.stopPropagation();
        send({ type: 'sidebar:noteDelete', id: n.id });
      };
      box.appendChild(d);
    }
  }

  function startNoteRename(n) {
    const row = $('#sb-notelist')?.querySelector(`.note[data-id="${CSS.escape(n.id)}"]`);
    if (!row) return;
    renamingNoteId = n.id;
    const t = row.querySelector('.t');
    t.classList.add('renaming');
    t.innerHTML = '<div class="rn"><input><button class="ok" title="确定（回车）"><i class="ti ti-check"></i></button><button class="no" title="取消（Esc）"><i class="ti ti-x"></i></button></div>';
    const inp = t.querySelector('input');
    inp.value = n.title || '';
    inp.focus();
    inp.select();
    let done = false;
    const finish = (ok) => {
      if (done) return;
      done = true;
      const val = inp.value.replace(/\s+/g, ' ').trim();
      renamingNoteId = null;
      if (ok && val && val !== n.title) {
        send({ type: 'sidebar:noteRename', id: n.id, title: val });
      } else {
        renderNotes();
      }
    };
    t.querySelectorAll('button').forEach((b) => b.addEventListener('mousedown', (e) => e.preventDefault()));
    t.querySelector('.ok').onclick = (e) => { e.stopPropagation(); finish(true); };
    t.querySelector('.no').onclick = (e) => { e.stopPropagation(); finish(false); };
    inp.addEventListener('click', (e) => e.stopPropagation());
    inp.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); finish(true); }
      if (e.key === 'Escape') { e.preventDefault(); finish(false); }
    });
    inp.addEventListener('blur', () => setTimeout(() => finish(false), 0));
  }

  function renderVideos() {
    if (renamingVideoId) return;
    const sb = state && state.sidebar;
    if (!sb) return;
    const dir = sb.recDir || {};
    const nameEl = $('#sb-vid-dir-name');
    const resetBtn = $('#btn-sb-vid-reset');
    if (nameEl) {
      nameEl.textContent = dir.shortName || 'recordings';
      nameEl.dataset.tip = dir.dir || 'recordings';
    }
    if (resetBtn) resetBtn.hidden = !dir.isCustomDir;

    const box = $('#sb-videolist');
    if (!box) return;
    box.innerHTML = '';
    const list = Array.isArray(sb.videos) ? sb.videos : [];
    // 清理已不存在的视频选中状态
    const validIds = new Set(list.map((v) => v.id));
    for (const id of [...selectedVideoIds]) {
      if (!validIds.has(id)) selectedVideoIds.delete(id);
    }
    if (!list.length) {
      box.innerHTML = '<div class="vid-empty"><i class="ti ti-movie"></i>暂无已采集的视频<br>在工具栏设置中加入「视频采集」即可快捷采集</div>';
      updateVideoSelectionUI();
      return;
    }
    for (const v of list) {
      const row = document.createElement('div');
      row.className = 'vid-item' + (selectedVideoIds.has(v.id) ? ' selected' : '');
      row.dataset.id = v.id;
      row.innerHTML = `<div class="vid-thumb-wrap"><span class="vid-sel-check"><i class="ti ti-check"></i></span><span class="vid-thumb-ph"><i class="ti ti-movie"></i></span><span class="vid-dur-badge">${v.durText || '00:00'}</span><div class="vid-acts"><button class="vid-act rev" title="在访达中显示"><i class="ti ti-folder-open"></i></button><button class="vid-act del" title="删除视频"><i class="ti ti-trash"></i></button></div></div><div class="vid-meta"><div class="t"></div><div class="d">${v.sizeText || ''}</div></div>`;
      row.querySelector('.t').textContent = v.displayName || v.name;
      if (v.thumbUrl) {
        const wrap = row.querySelector('.vid-thumb-wrap');
        const ph = wrap && wrap.querySelector('.vid-thumb-ph');
        const img = document.createElement('img');
        img.className = 'vid-thumb-img';
        img.alt = '';
        img.loading = 'lazy';
        img.draggable = false;
        img.src = v.thumbUrl;
        img.onerror = () => {
          img.remove();
          if (ph) ph.hidden = false;
        };
        if (ph) {
          ph.hidden = true;
          wrap.insertBefore(img, ph);
        }
      }
      row.onclick = (e) => {
        if (suppressNextVideoClick) { suppressNextVideoClick = false; return; }
        if (e.target.closest('.vid-act') || e.target.closest('.rn')) return;
        // ⌘ + 单击：追加 / 反选该视频
        if (e.metaKey || e.ctrlKey) {
          if (selectedVideoIds.has(v.id)) selectedVideoIds.delete(v.id);
          else selectedVideoIds.add(v.id);
          lastSelectedVideoId = v.id;
          updateVideoSelectionUI();
          return;
        }
        // Shift + 单击：连续区间多选
        if (e.shiftKey && lastSelectedVideoId) {
          const i0 = list.findIndex((x) => x.id === lastSelectedVideoId);
          const i1 = list.findIndex((x) => x.id === v.id);
          if (i0 >= 0 && i1 >= 0) {
            const [lo, hi] = i0 < i1 ? [i0, i1] : [i1, i0];
            for (let i = lo; i <= hi; i++) selectedVideoIds.add(list[i].id);
            updateVideoSelectionUI();
            return;
          }
        }
        const now = performance.now();
        const lc = lastVideoClick;
        lastVideoClick = { id: v.id, t: now };
        if (lc && lc.id === v.id && now - lc.t < 450 && e.target.closest('.t')) {
          lastVideoClick = null;
          startVideoRename(v);
          return;
        }
        clearVideoSelection();
        send({ type: 'sidebar:videoOpen', id: v.id, refocusMain: true });
      };
      row.querySelector('.rev').onclick = (e) => { e.stopPropagation(); send({ type: 'sidebar:videoReveal', id: v.id }); };
      row.querySelector('.del').onclick = (e) => { e.stopPropagation(); send({ type: 'sidebar:videoDelete', id: v.id }); };
      box.appendChild(row);
    }
    updateVideoSelectionUI();
  }

  function startVideoRename(v) {
    const row = $('#sb-videolist')?.querySelector(`.vid-item[data-id="${CSS.escape(v.id)}"]`);
    if (!row) return;
    renamingVideoId = v.id;
    const t = row.querySelector('.t');
    t.classList.add('renaming');
    t.innerHTML = '<div class="rn"><input><button class="ok" title="确定（回车）"><i class="ti ti-check"></i></button><button class="no" title="取消（Esc）"><i class="ti ti-x"></i></button></div>';
    const inp = t.querySelector('input');
    inp.value = v.displayName || v.name || '';
    inp.focus();
    inp.select();
    let done = false;
    const finish = (ok) => {
      if (done) return;
      done = true;
      const val = inp.value.replace(/\s+/g, ' ').trim();
      renamingVideoId = null;
      if (ok && val && val !== (v.displayName || v.name)) {
        send({ type: 'sidebar:videoRename', id: v.id, name: val });
      } else {
        renderVideos();
      }
    };
    t.querySelectorAll('button').forEach((b) => b.addEventListener('mousedown', (e) => e.preventDefault()));
    t.querySelector('.ok').onclick = (e) => { e.stopPropagation(); finish(true); };
    t.querySelector('.no').onclick = (e) => { e.stopPropagation(); finish(false); };
    inp.addEventListener('click', (e) => e.stopPropagation());
    inp.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); finish(true); }
      if (e.key === 'Escape') { e.preventDefault(); finish(false); }
    });
    inp.addEventListener('blur', () => setTimeout(() => finish(false), 0));
  }

  function renderAll() {
    if (!state || !state.sidebar) return;
    if (state.sidebar.tab) activeTab = state.sidebar.tab;
    applyTabUI();
    renderNotes();
    renderVideos();
  }

  document.querySelectorAll('.sb-tab').forEach((b) => {
    b.onclick = () => {
      activeTab = b.dataset.sb === 'videos' ? 'videos' : 'notes';
      applyTabUI();
      send({ type: 'sidebar:tab', tab: activeTab });
      if (activeTab === 'videos') send({ type: 'sidebar:refreshVideos' });
    };
  });
  $('#btn-sb-close').onclick = () => api.closeSidebar();
  $('#btn-sb-new').onclick = () => send({ type: 'sidebar:noteNew', refocusMain: true });
  $('#btn-sb-vid-refresh').onclick = () => send({ type: 'sidebar:refreshVideos' });
  $('#btn-sb-vid-dir').onclick = () => send({ type: 'sidebar:videoChooseDir' });
  $('#btn-sb-vid-open').onclick = () => send({ type: 'sidebar:videoReveal' });
  $('#btn-sb-vid-reset').onclick = () => send({ type: 'sidebar:videoResetDir' });
  $('#btn-sb-copy').onclick = () => copySelectedVideos();
  $('#btn-sb-clear-sel').onclick = () => clearVideoSelection();

  // 三指拖动 / 左键框选多个视频（任意位置拖 >= 6px 自动进入框选，边缘自动滚动）
  const videoListEl = $('#sb-videolist');
  const marqueeEl = $('#sb-marquee');
  if (videoListEl && marqueeEl) {
    videoListEl.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || renamingVideoId) return;
      if (e.target.closest('.vid-act, .rn, button, input')) return;
      const listRect = videoListEl.getBoundingClientRect();
      // 避开最右侧滚动条区
      if (e.clientX > listRect.right - 8) return;
      const startX = e.clientX;
      const startY = e.clientY;
      const startScroll = videoListEl.scrollTop;
      const additive = e.metaKey || e.ctrlKey;
      const baseSel = additive ? new Set(selectedVideoIds) : new Set();
      let active = false;
      let curX = startX;
      let curY = startY;
      let autoScrollRaf = 0;

      const updateSelectionFromBox = () => {
        const lr = videoListEl.getBoundingClientRect();
        const anchorContentY = (startY - lr.top) + startScroll;
        const curContentY = (curY - lr.top) + videoListEl.scrollTop;
        const x1 = Math.min(startX, curX);
        const x2 = Math.max(startX, curX);
        const cy1 = Math.min(anchorContentY, curContentY);
        const cy2 = Math.max(anchorContentY, curContentY);

        // 视口内显示选框矩形
        const vy1 = Math.max(lr.top, Math.min(lr.bottom, Math.min(startY - (videoListEl.scrollTop - startScroll), curY)));
        const vy2 = Math.max(lr.top, Math.min(lr.bottom, Math.max(startY - (videoListEl.scrollTop - startScroll), curY)));
        const vx1 = Math.max(lr.left, x1);
        const vx2 = Math.min(lr.right, x2);
        marqueeEl.hidden = false;
        marqueeEl.style.left = Math.round(vx1) + 'px';
        marqueeEl.style.top = Math.round(vy1) + 'px';
        marqueeEl.style.width = Math.max(2, Math.round(vx2 - vx1)) + 'px';
        marqueeEl.style.height = Math.max(2, Math.round(vy2 - vy1)) + 'px';

        const nextSel = new Set(baseSel);
        videoListEl.querySelectorAll('.vid-item').forEach((row) => {
          const r = row.getBoundingClientRect();
          const rowCy1 = (r.top - lr.top) + videoListEl.scrollTop;
          const rowCy2 = (r.bottom - lr.top) + videoListEl.scrollTop;
          const hit = !(r.right < x1 || r.left > x2 || rowCy2 < cy1 || rowCy1 > cy2);
          if (hit) {
            if (additive && baseSel.has(row.dataset.id)) nextSel.delete(row.dataset.id);
            else nextSel.add(row.dataset.id);
          }
        });
        selectedVideoIds.clear();
        for (const id of nextSel) selectedVideoIds.add(id);
        updateVideoSelectionUI();
      };

      const tickAutoScroll = () => {
        if (!active) { autoScrollRaf = 0; return; }
        const lr = videoListEl.getBoundingClientRect();
        let delta = 0;
        if (curY > lr.bottom - 26) delta = Math.min(14, (curY - (lr.bottom - 26)) * 0.45);
        else if (curY < lr.top + 26) delta = -Math.min(14, ((lr.top + 26) - curY) * 0.45);
        if (delta !== 0) {
          videoListEl.scrollTop += delta;
          updateSelectionFromBox();
        }
        autoScrollRaf = requestAnimationFrame(tickAutoScroll);
      };

      const onMove = (ev) => {
        curX = ev.clientX;
        curY = ev.clientY;
        if (!active && Math.hypot(curX - startX, curY - startY) < 6) return;
        if (!active) {
          active = true;
          hideFastTip();
          try { videoListEl.setPointerCapture(e.pointerId); } catch {}
          autoScrollRaf = requestAnimationFrame(tickAutoScroll);
        }
        updateSelectionFromBox();
      };

      const onUp = () => {
        window.removeEventListener('pointermove', onMove, true);
        window.removeEventListener('pointerup', onUp, true);
        window.removeEventListener('pointercancel', onUp, true);
        if (autoScrollRaf) { cancelAnimationFrame(autoScrollRaf); autoScrollRaf = 0; }
        try { videoListEl.releasePointerCapture(e.pointerId); } catch {}
        marqueeEl.hidden = true;
        if (active) {
          suppressNextVideoClick = true;
          setTimeout(() => { suppressNextVideoClick = false; }, 120);
        }
      };

      window.addEventListener('pointermove', onMove, true);
      window.addEventListener('pointerup', onUp, true);
      window.addEventListener('pointercancel', onUp, true);
    });

    // 点列表空白区域取消多选
    videoListEl.addEventListener('click', (e) => {
      if (suppressNextVideoClick) return;
      if (!e.target.closest('.vid-item') && selectedVideoIds.size) {
        clearVideoSelection();
      }
    });
  }

  const CODE_KEY = { Equal: '=', Minus: '-', BracketLeft: '[', BracketRight: ']', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Backslash: '\\', Backquote: '`' };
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

  document.addEventListener('keydown', (e) => {
    const typing = !!(renamingNoteId || renamingVideoId || (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.isContentEditable)));
    if (matchesSidebarShortcut(e, typing)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat) {
        if (renamingNoteId || renamingVideoId) {
          try { document.activeElement?.blur?.(); } catch {}
        }
        api.closeSidebar();
      }
      return;
    }
    if (renamingNoteId || renamingVideoId) return;
    const mod = e.metaKey || e.ctrlKey;
    if (activeTab === 'videos' && mod && e.key.toLowerCase() === 'c' && selectedVideoIds.size > 0) {
      e.preventDefault();
      e.stopImmediatePropagation();
      copySelectedVideos();
      return;
    }
    if (activeTab === 'videos' && mod && e.key.toLowerCase() === 'a') {
      const list = (state && state.sidebar && Array.isArray(state.sidebar.videos)) ? state.sidebar.videos : [];
      if (list.length) {
        e.preventDefault();
        e.stopImmediatePropagation();
        selectedVideoIds.clear();
        list.forEach((v) => selectedVideoIds.add(v.id));
        updateVideoSelectionUI();
      }
      return;
    }
    if (e.key === 'Escape' && !e.isComposing) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (selectedVideoIds.size > 0) {
        clearVideoSelection();
      } else {
        api.closeSidebar();
      }
    }
  }, true);

  document.addEventListener('copy', (e) => {
    if (renamingNoteId || renamingVideoId) return;
    if (activeTab === 'videos' && selectedVideoIds.size > 0) {
      e.preventDefault();
      copySelectedVideos();
    }
  });

  // 同款极速悬停提示
  const fastTipEl = $('#fast-tip');
  let tipTimer = 0;
  let tipTarget = null;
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
    const r = el.getBoundingClientRect();
    const tw = fastTipEl.offsetWidth || 60;
    const th = fastTipEl.offsetHeight || 22;
    const vw = window.innerWidth || 248;
    const vh = window.innerHeight || 600;
    const left = Math.max(8, Math.min(vw - tw - 8, Math.round(r.left + r.width / 2 - tw / 2)));
    let top = Math.round(r.bottom + 5);
    if (top + th > vh - 6) top = Math.max(6, Math.round(r.top - th - 5));
    fastTipEl.style.left = left + 'px';
    fastTipEl.style.top = top + 'px';
  }
  document.addEventListener('mouseover', (e) => {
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
    if (instant) showFastTipFor(el);
    else tipTimer = setTimeout(() => { tipTimer = 0; if (tipTarget === el) showFastTipFor(el); }, 120);
  }, true);
  document.addEventListener('mouseout', (e) => {
    if (!tipTarget) return;
    const rel = e.relatedTarget;
    if (rel && tipTarget.contains(rel)) return;
    hideFastTip();
  }, true);
  document.addEventListener('pointerdown', hideFastTip, true);

  api.onState((s) => { state = s; renderAll(); });
  api.onConn((p) => { if (p && p.state) { state = p.state; renderAll(); } });
  api.status().then((st) => {
    if (st && st.state) { state = st.state; renderAll(); }
  });
})();
