/* NotePro-Next 独立外置左侧侧边栏（完全位于主窗口外部，防止被腾讯会议单窗采屏拍到） */
(function () {
  const $ = (s) => document.querySelector(s);
  const api = window.ctrlApi;
  let state = null;
  let activeTab = 'videos';
  let renamingMindId = null;
  let renamingNoteId = null;
  let renamingVideoId = null;
  let renamingAudioId = null;
  let lastMindClick = null;
  let lastNoteClick = null;
  let lastVideoClick = null;
  let lastAudioClick = null;
  const selectedVideoIds = new Set();
  let lastSelectedVideoId = null;
  const selectedAudioIds = new Set();
  let lastSelectedAudioId = null;
  let suppressNextVideoClick = false;
  let toastTimer = 0;

  // 转录详情 & 实时转写状态
  let openTranscriptId = '';
  let openTranscriptData = null; // { audioItem, doc, txt, live }
  let liveCache = null; // { audioId, videoId, live, doc }
  let prevRecState = 'idle';
  let lastAutoLiveAudioId = '';
  let asrConfigCache = null;
  let settingsOpen = false;
  let localAudioDragging = false;
  let lastActiveUttIdx = -1;
  let trFontSize = (() => {
    try {
      const v = Number(localStorage.getItem('np_tr_font_size'));
      return Number.isFinite(v) && v >= 12 && v <= 26 ? Math.round(v) : 15;
    } catch { return 15; }
  })();
  let trFsSaveTimer = 0;

  function applyTrFontSize(size, persist = false) {
    const next = Math.max(12, Math.min(26, Math.round(Number(size) || 15)));
    trFontSize = next;
    const body = $('#tr-body');
    if (body) body.style.setProperty('--tr-fs', next + 'px');
    const valEl = $('#tr-fs-val');
    if (valEl) valEl.textContent = String(next);
    if (persist) {
      try { localStorage.setItem('np_tr_font_size', String(next)); } catch {}
      clearTimeout(trFsSaveTimer);
      trFsSaveTimer = setTimeout(() => {
        rpc('asr:saveConfig', { fontSize: next }).catch(() => {});
      }, 240);
    }
  }

  function showToast(msg, ms = 1700) {
    const el = $('#sb-toast');
    if (!el || !msg) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), ms);
  }

  function fmtMs(ms) {
    const s = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  }

  function fmtSec(sec) {
    return fmtMs((Number(sec) || 0) * 1000);
  }

  function send(cmd) {
    return api.send(cmd);
  }

  async function rpc(method, params) {
    if (!api.rpc) return { ok: false, error: '请重启软件以启用转录服务' };
    return api.rpc(method, params || {});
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

  function updateAudioSelectionUI() {
    const box = $('#sb-trlist');
    if (box) {
      box.querySelectorAll('.tr-item').forEach((row) => {
        row.classList.toggle('selected', selectedAudioIds.has(row.dataset.id));
      });
    }
    const bar = $('#tr-sel-bar');
    const cnt = $('#tr-sel-count');
    if (bar && cnt) {
      const n = selectedAudioIds.size;
      bar.hidden = n === 0;
      cnt.textContent = `已选 ${n} 条`;
    }
  }

  function clearAudioSelection() {
    if (!selectedAudioIds.size) return;
    selectedAudioIds.clear();
    lastSelectedAudioId = null;
    updateAudioSelectionUI();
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

  async function copySelectedAudiosAndTxt() {
    const now = performance.now();
    if (now - lastCopyAt < 150) return false;
    lastCopyAt = now;
    const list = (state && state.sidebar && Array.isArray(state.sidebar.audios)) ? state.sidebar.audios : [];
    const chosen = list.filter((a) => selectedAudioIds.has(a.id));
    if (!chosen.length || !api.copyFiles) return false;
    const paths = [];
    for (const a of chosen) {
      if (a.path) paths.push(a.path);
      if (a.txtPath) {
        paths.push(a.txtPath);
      } else if (a.hasTranscript) {
        const ex = await rpc('transcript:exportTxt', { audioId: a.id });
        if (ex && ex.ok && ex.data && ex.data.txtPath) paths.push(ex.data.txtPath);
      }
    }
    if (!paths.length) return false;
    const res = await api.copyFiles(paths);
    if (res && res.ok && res.count > 0) {
      showToast(`已复制 ${res.count} 个文件（MP3/TXT），微信 ⌘V 即可发送`, 1900);
      return true;
    }
    showToast('复制失败：未找到本地音频文件', 1800);
    return false;
  }

  function applyTabUI() {
    document.querySelectorAll('.sb-tab').forEach((b) => {
      const on = b.dataset.sb === activeTab;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    const mindsPane = $('#sb-minds-pane');
    if (mindsPane) mindsPane.hidden = activeTab !== 'minds';
    $('#sb-notes-pane').hidden = activeTab !== 'notes';
    $('#sb-videos-pane').hidden = activeTab !== 'videos';
    $('#sb-transcripts-pane').hidden = activeTab !== 'transcripts';
    const lsPane = $('#sb-lessons-pane');
    if (lsPane) lsPane.hidden = activeTab !== 'lessons';
  }

  function formatDisplayNoteTitle(title) {
    if (typeof title !== 'string') return '';
    return title.replace(/(^|[^0-9])([01]?\d|2[0-3])[._]([0-5]\d)(?:[._]([0-5]\d))?(?!\d)/g,
      (_, prefix, h, m, s) => `${prefix}${h}:${m}${s ? ':' + s : ''}`);
  }

  /* ---------- 导图列表 (.xmind) ---------- */
  function renderMinds() {
    if (renamingMindId) return;
    const sb = state && state.sidebar;
    if (!sb) return;
    const dir = sb.mindDir || {};
    const nameEl = $('#sb-mind-dir-name');
    const resetBtn = $('#btn-sb-mind-reset');
    if (nameEl) {
      nameEl.textContent = dir.shortName || 'minds';
      nameEl.dataset.tip = dir.dir || 'minds';
    }
    if (resetBtn) resetBtn.hidden = !dir.isCustomDir;

    const box = $('#sb-mindlist');
    if (!box) return;
    box.innerHTML = '';
    const minds = Array.isArray(sb.minds) ? sb.minds : [];
    if (!minds.length) {
      box.innerHTML = '<div class="vid-empty"><i class="ti ti-hierarchy-2"></i>暂无思维导图 (.xmind)<br>点击上方「新建导图」或「导入」创建与整理导图</div>';
      return;
    }
    for (const m of minds) {
      const d = document.createElement('div');
      d.className = 'note mind-item' + (sb.curMindId === m.id ? ' on' : '');
      d.dataset.id = m.id;
      const metaParts = [m.dateText || ''];
      if (m.nodeCount > 0) metaParts.push(`${m.nodeCount} 节点`);
      d.innerHTML = `
        <div class="t"></div>
        <div class="d">${metaParts.filter(Boolean).join(' · ')}</div>
        <div class="note-acts">
          <button class="note-act ext" title="用官方 XMind 打开"><i class="ti ti-external-link"></i></button>
          <button class="note-act rev" title="在访达中显示 .xmind"><i class="ti ti-folder-open"></i></button>
          <button class="note-act del" title="删除导图"><i class="ti ti-trash"></i></button>
        </div>
      `;
      const shownTitle = formatDisplayNoteTitle(m.title || '未命名导图');
      d.querySelector('.t').textContent = shownTitle;
      d.querySelector('.t').title = shownTitle;
      d.onclick = (e) => {
        if (e.target.closest('.note-act') || e.target.closest('.rn')) return;
        const now = performance.now();
        const lc = lastMindClick;
        lastMindClick = { id: m.id, t: now };
        if (lc && lc.id === m.id && now - lc.t < 450 && e.target.closest('.t')) {
          lastMindClick = null;
          startMindRename(m);
          return;
        }
        send({ type: 'sidebar:mindOpen', id: m.id, refocusMain: true });
      };
      d.querySelector('.ext').onclick = (e) => {
        e.stopPropagation();
        send({ type: 'sidebar:mindOpenExternal', id: m.id });
      };
      d.querySelector('.rev').onclick = (e) => {
        e.stopPropagation();
        send({ type: 'sidebar:mindReveal', id: m.id });
      };
      d.querySelector('.del').onclick = (e) => {
        e.stopPropagation();
        send({ type: 'sidebar:mindDelete', id: m.id });
      };
      box.appendChild(d);
    }
  }

  function startMindRename(m) {
    const row = $('#sb-mindlist')?.querySelector(`.note[data-id="${CSS.escape(m.id)}"]`);
    if (!row) return;
    renamingMindId = m.id;
    const t = row.querySelector('.t');
    t.classList.add('renaming');
    t.innerHTML = '<div class="rn"><input><button class="ok" title="确定（回车）"><i class="ti ti-check"></i></button><button class="no" title="取消（Esc）"><i class="ti ti-x"></i></button></div>';
    const inp = t.querySelector('input');
    inp.value = m.title || '';
    inp.focus();
    inp.select();
    let done = false;
    const finish = (ok) => {
      if (done) return;
      done = true;
      const val = inp.value.replace(/\s+/g, ' ').trim();
      renamingMindId = null;
      if (ok && val && val !== m.title) {
        send({ type: 'sidebar:mindRename', id: m.id, title: val });
      } else {
        renderMinds();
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

  /* ---------- 笔记列表 ---------- */
  function renderNotes() {
    if (renamingNoteId) return;
    const sb = state && state.sidebar;
    if (!sb) return;
    const dir = sb.notesDir || {};
    const nameEl = $('#sb-note-dir-name');
    const resetBtn = $('#btn-sb-note-reset');
    if (nameEl) {
      nameEl.textContent = dir.shortName || 'NotePro-Next';
      nameEl.dataset.tip = dir.dir || 'NotePro-Next';
    }
    if (resetBtn) resetBtn.hidden = !dir.isCustomDir;

    const box = $('#sb-notelist');
    if (!box) return;
    box.innerHTML = '';
    const notes = Array.isArray(sb.notes) ? sb.notes : [];
    for (const n of notes) {
      const d = document.createElement('div');
      d.className = 'note note-item' + (sb.curNoteId === n.id ? ' on' : '');
      d.dataset.id = n.id;
      d.innerHTML = `
        <div class="t"></div>
        <div class="d">${n.dateText || ''}</div>
        <div class="note-acts">
          <button class="note-act rev" title="在访达中显示笔记"><i class="ti ti-folder-open"></i></button>
          <button class="note-act del" title="删除笔记"><i class="ti ti-trash"></i></button>
        </div>
      `;
      const shownTitle = formatDisplayNoteTitle(n.title || '未命名笔记');
      d.querySelector('.t').textContent = shownTitle;
      d.querySelector('.t').title = shownTitle;
      d.onclick = (e) => {
        if (e.target.closest('.note-act') || e.target.closest('.del') || e.target.closest('.rn')) return;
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
      d.querySelector('.rev').onclick = (e) => {
        e.stopPropagation();
        send({ type: 'sidebar:noteReveal', id: n.id });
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

  /* ---------- 视频列表（按笔记分栏 + 两列紧凑缩略图网格 + 从新到旧） ---------- */
  function buildVideoGroups(videos, notes, curNoteId) {
    const noteMap = new Map();
    for (const n of (Array.isArray(notes) ? notes : [])) {
      if (n && n.id) noteMap.set(n.id, n);
    }
    // 严格按最新录制时间从新到旧排序
    const sorted = videos.slice().sort((a, b) => {
      const ta = Number(a.created || a.modified || 0);
      const tb = Number(b.created || b.modified || 0);
      if (tb !== ta) return tb - ta;
      return String(b.id || '').localeCompare(String(a.id || ''));
    });

    const groups = [];
    const groupByKey = new Map();
    for (const v of sorted) {
      const nid = v.noteId || '';
      const key = nid ? `note:${nid}` : 'unassigned';
      let g = groupByKey.get(key);
      if (!g) {
        const note = nid ? noteMap.get(nid) : null;
        let title = '未归属笔记';
        if (nid) {
          if (note && note.title) title = formatDisplayNoteTitle(note.title);
          else title = '历史课程（笔记已移除）';
        }
        g = {
          key,
          noteId: nid,
          title,
          isCurrent: !!(curNoteId && nid && nid === curNoteId),
          latestTime: Number(v.created || v.modified || 0),
          items: [],
        };
        groupByKey.set(key, g);
        groups.push(g);
      }
      g.items.push(v);
    }
    return groups;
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
    const validIds = new Set(list.map((v) => v.id));
    for (const id of [...selectedVideoIds]) {
      if (!validIds.has(id)) selectedVideoIds.delete(id);
    }
    if (!list.length) {
      box.innerHTML = '<div class="vid-empty"><i class="ti ti-movie"></i>暂无已采集的视频<br>有腾讯会议视频小窗时按录制键会自动保存</div>';
      updateVideoSelectionUI();
      return;
    }

    const groups = buildVideoGroups(list, sb.notes, sb.curNoteId);
    // 记录与界面展示顺序完全一致的扁平序列，确保 Shift 连选按视觉顺序生效
    const flatOrdered = [];
    for (const g of groups) flatOrdered.push(...g.items);

    for (const g of groups) {
      const sec = document.createElement('section');
      sec.className = 'vid-group' + (g.isCurrent ? ' current' : '') + (!g.noteId ? ' unassigned' : '');
      if (g.noteId) sec.dataset.noteId = g.noteId;

      const head = document.createElement('div');
      head.className = 'vid-group-head';
      head.innerHTML = `<span class="vid-group-title"></span><span class="vid-group-meta">${g.isCurrent ? '<span class="vid-group-cur">当前</span>' : ''}<span class="vid-group-count">${g.items.length}</span></span>`;
      const titleEl = head.querySelector('.vid-group-title');
      titleEl.textContent = g.title;
      titleEl.title = g.title;
      sec.appendChild(head);

      const grid = document.createElement('div');
      grid.className = 'vid-grid';

      for (const v of g.items) {
        const row = document.createElement('div');
        row.className = 'vid-item' + (selectedVideoIds.has(v.id) ? ' selected' : '');
        row.dataset.id = v.id;
        const isCurNote = !!(sb.curNoteId && v.noteId && v.noteId === sb.curNoteId);
        const shareOn = v.shareInclude !== false;
        const sharePill = isCurNote
          ? `<button type="button" class="tr-share-pill vid-share-pill${shareOn ? '' : ' off'}" title="${shareOn ? '点击取消随本笔记「课后分享」一起发出' : '点击加入本笔记「课后分享」'}">${shareOn ? '分享' : '不发'}</button>`
          : '';
        row.innerHTML = `<div class="vid-thumb-wrap"><span class="vid-sel-check"><i class="ti ti-check"></i></span><span class="vid-thumb-ph"><i class="ti ti-movie"></i></span><span class="vid-dur-badge">${v.durText || '00:00'}</span><div class="vid-acts"><button class="vid-act rev" title="在访达中显示"><i class="ti ti-folder-open"></i></button><button class="vid-act del" title="删除视频"><i class="ti ti-trash"></i></button></div></div><div class="vid-meta"><div class="t"></div><div class="d"><span class="vid-sz">${v.sizeText || ''}</span>${sharePill}</div></div>`;
        const tEl = row.querySelector('.t');
        const label = v.displayName || v.name;
        tEl.textContent = label;
        tEl.title = label;
        const shareBtn = row.querySelector('.tr-share-pill');
        if (shareBtn) {
          shareBtn.onclick = async (e) => {
            e.stopPropagation();
            const res = await rpc('video:toggleShare', { videoId: v.id });
            if (res && res.ok && res.data) {
              showToast(res.data.shareInclude ? '视频已加入本笔记「课后分享」' : '视频已从本笔记「课后分享」移除', 1500);
            }
          };
        }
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
          if (e.target.closest('.vid-act') || e.target.closest('.tr-share-pill') || e.target.closest('.rn')) return;
          if (e.metaKey || e.ctrlKey) {
            if (selectedVideoIds.has(v.id)) selectedVideoIds.delete(v.id);
            else selectedVideoIds.add(v.id);
            lastSelectedVideoId = v.id;
            updateVideoSelectionUI();
            return;
          }
          if (e.shiftKey && lastSelectedVideoId) {
            const i0 = flatOrdered.findIndex((x) => x.id === lastSelectedVideoId);
            const i1 = flatOrdered.findIndex((x) => x.id === v.id);
            if (i0 >= 0 && i1 >= 0) {
              const [lo, hi] = i0 < i1 ? [i0, i1] : [i1, i0];
              for (let i = lo; i <= hi; i++) selectedVideoIds.add(flatOrdered[i].id);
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
        grid.appendChild(row);
      }

      sec.appendChild(grid);
      box.appendChild(sec);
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

  /* ---------- 转录栏：列表 + 实时/历史纵向转写 + 视频/音频精准定位 ---------- */
  function enterLiveTranscriptView(audioId, payload) {
    const targetId = String(
      audioId
      || (payload && payload.audioId)
      || (liveCache && liveCache.audioId)
      || (state && state.sidebar && state.sidebar.activeAudioId)
      || ''
    ).trim();
    if (settingsOpen) closeAsrSettings();
    if (activeTab !== 'transcripts') {
      activeTab = 'transcripts';
      applyTabUI();
      send({ type: 'sidebar:tab', tab: 'transcripts' });
    }
    if (!targetId) return;
    lastAutoLiveAudioId = targetId;
    const doc = (payload && payload.doc)
      || (liveCache && liveCache.audioId === targetId ? liveCache.doc : null)
      || { status: 'live', utterances: [], paragraphs: [], fullText: '' };
    const videoId = (payload && payload.videoId)
      || (liveCache && liveCache.audioId === targetId ? liveCache.videoId : '')
      || '';
    openTranscriptId = targetId;
    openTranscriptData = {
      live: true,
      audioItem: {
        id: targetId,
        displayName: targetId.replace(/\.[^.]+$/, ''),
        hasVideo: !!videoId,
        videoId,
      },
      doc,
      txt: '',
    };
    $('#tr-list-view').hidden = true;
    $('#tr-detail-view').hidden = false;
    setupDetailPlayer();
    renderTranscriptDetail();
  }

  function syncRecControls() {
    const sb = state && state.sidebar;
    const recState = sb ? (sb.recState || 'idle') : 'idle';
    const recMode = sb ? (sb.recMode || '') : '';
    const activeAudioId = sb ? (sb.activeAudioId || '') : '';
    const recBtn = $('#btn-tr-rec');
    if (recBtn) {
      recBtn.classList.toggle('recording', recState === 'recording');
      recBtn.classList.toggle('busy', recState === 'starting' || recState === 'saving');
      recBtn.dataset.tip = recState === 'recording' ? '停止录制与实时转文字' : '开始录制（有小窗双录，无小窗纯内录）';
    }
    const banner = $('#tr-live-banner');
    if (banner) {
      const showLive = recState === 'recording';
      banner.hidden = !showLive;
      if (showLive) {
        const titleEl = $('#tr-live-title');
        if (titleEl) {
          titleEl.textContent = recMode === 'video+audio' ? '正在音视频同步录制' : '正在纯语音系统内录';
        }
        const snipEl = $('#tr-live-snippet');
        if (snipEl) {
          const liveText = liveCache && liveCache.live && liveCache.doc ? (liveCache.doc.fullText || '').trim() : '';
          if (liveText) {
            snipEl.textContent = liveText.length > 72 ? '…' + liveText.slice(-72) : liveText;
          } else if (asrConfigCache && !asrConfigCache.configured) {
            snipEl.textContent = '录音中（点右上角齿轮填豆包 App ID/Token 可实时转文字）';
          } else {
            snipEl.textContent = '豆包实时识别已就绪，等待语音输入…';
          }
        }
        banner.onclick = () => {
          const targetId = (liveCache && liveCache.audioId) || activeAudioId;
          if (targetId) openTranscriptDetail(targetId, true);
        };
      }
    }
    // 开始录制时（无论当前在笔记/视频/转录哪个分页），自动切至转录页并直接打开正在转文字的实时转写窗口
    if (recState === 'recording') {
      const targetId = (liveCache && liveCache.live && liveCache.audioId) || activeAudioId;
      if (prevRecState !== 'recording' || (targetId && lastAutoLiveAudioId !== targetId)) {
        enterLiveTranscriptView(targetId, liveCache && liveCache.audioId === targetId ? liveCache : null);
      }
    } else if (recState === 'idle') {
      lastAutoLiveAudioId = '';
    }
    prevRecState = recState;
  }

  function statusBadgeHtml(st) {
    if (st === 'done') return '<span class="tr-badge done">已转录</span>';
    if (st === 'live') return '<span class="tr-badge live">转录中…</span>';
    if (st === 'error') return '<span class="tr-badge err">转录失败</span>';
    return '<span class="tr-badge none">未转录</span>';
  }

  function renderTranscriptList() {
    if (renamingAudioId) return;
    const sb = state && state.sidebar;
    if (!sb) return;
    syncRecControls();

    const dir = sb.audioDir || {};
    const nameEl = $('#sb-tr-dir-name');
    const resetBtn = $('#btn-tr-reset');
    if (nameEl) {
      nameEl.textContent = dir.shortName || 'audios';
      nameEl.dataset.tip = dir.dir || 'audios';
    }
    if (resetBtn) resetBtn.hidden = !dir.isCustomDir;

    const box = $('#sb-trlist');
    if (!box) return;
    box.innerHTML = '';
    const list = Array.isArray(sb.audios) ? sb.audios : [];
    const validIds = new Set(list.map((a) => a.id));
    for (const id of [...selectedAudioIds]) {
      if (!validIds.has(id)) selectedAudioIds.delete(id);
    }

    if (!list.length) {
      box.innerHTML = '<div class="vid-empty"><i class="ti ti-microphone"></i>暂无录音与转录记录<br>点击上方红点或工具栏「视频采集」即可录制系统声音并实时转文字</div>';
      updateAudioSelectionUI();
      return;
    }

    for (const a of list) {
      const row = document.createElement('div');
      row.className = 'tr-item' + (selectedAudioIds.has(a.id) ? ' selected' : '');
      row.dataset.id = a.id;
      const modeBadge = a.hasVideo
        ? '<span class="tr-badge vid">联动视频</span>'
        : '<span class="tr-badge aud">纯语音</span>';
      const isCurNote = !!(sb.curNoteId && a.noteId && a.noteId === sb.curNoteId);
      const shareOn = a.shareInclude !== false;
      const sharePill = isCurNote
        ? `<button type="button" class="tr-share-pill${shareOn ? '' : ' off'}" title="${shareOn ? '点击取消随本笔记「课后分享」一起发出' : '点击加入本笔记「课后分享」'}">${shareOn ? '本课分享' : '不分享'}</button>`
        : '';
      row.innerHTML = `
        <div class="tr-item-head">
          <div class="t"></div>
          <div class="tr-acts">
            <button class="tr-act retrans" title="豆包转文字 / 重新转录"><i class="ti ti-sparkles"></i></button>
            <button class="tr-act rev" title="在访达中显示 MP3"><i class="ti ti-folder-open"></i></button>
            <button class="tr-act del" title="删除录音与转录"><i class="ti ti-trash"></i></button>
          </div>
        </div>
        <div class="tr-item-meta">
          <span>${a.durText || '00:00'}</span>
          <span>·</span>
          <span>${a.sizeText || ''}</span>
          ${modeBadge}
          ${statusBadgeHtml(a.transcriptStatus)}
          ${sharePill}
        </div>
        ${a.preview ? '<div class="tr-item-preview"></div>' : ''}
      `;
      row.querySelector('.t').textContent = a.displayName || a.name;
      if (a.preview) row.querySelector('.tr-item-preview').textContent = a.preview;
      const shareBtn = row.querySelector('.tr-share-pill');
      if (shareBtn) {
        shareBtn.onclick = async (e) => {
          e.stopPropagation();
          const res = await rpc('audio:toggleShare', { audioId: a.id });
          if (res && res.ok && res.data) {
            showToast(res.data.shareInclude ? '已加入本笔记「课后分享」' : '已从本笔记「课后分享」移除', 1500);
          }
        };
      }

      row.onclick = (e) => {
        if (e.target.closest('.tr-act') || e.target.closest('.tr-share-pill') || e.target.closest('.rn')) return;
        if (e.metaKey || e.ctrlKey) {
          if (selectedAudioIds.has(a.id)) selectedAudioIds.delete(a.id);
          else selectedAudioIds.add(a.id);
          lastSelectedAudioId = a.id;
          updateAudioSelectionUI();
          return;
        }
        if (e.shiftKey && lastSelectedAudioId) {
          const i0 = list.findIndex((x) => x.id === lastSelectedAudioId);
          const i1 = list.findIndex((x) => x.id === a.id);
          if (i0 >= 0 && i1 >= 0) {
            const [lo, hi] = i0 < i1 ? [i0, i1] : [i1, i0];
            for (let i = lo; i <= hi; i++) selectedAudioIds.add(list[i].id);
            updateAudioSelectionUI();
            return;
          }
        }
        const now = performance.now();
        const lc = lastAudioClick;
        lastAudioClick = { id: a.id, t: now };
        if (lc && lc.id === a.id && now - lc.t < 450 && e.target.closest('.t')) {
          lastAudioClick = null;
          startAudioRename(a);
          return;
        }
        clearAudioSelection();
        openTranscriptDetail(a.id, false);
      };
      row.querySelector('.retrans').onclick = (e) => {
        e.stopPropagation();
        triggerTranscribe(a.id, true);
      };
      row.querySelector('.rev').onclick = (e) => {
        e.stopPropagation();
        send({ type: 'sidebar:audioReveal', id: a.id });
      };
      row.querySelector('.del').onclick = (e) => {
        e.stopPropagation();
        send({ type: 'sidebar:audioDelete', id: a.id });
      };
      box.appendChild(row);
    }
    updateAudioSelectionUI();
  }

  function startAudioRename(a) {
    const row = $('#sb-trlist')?.querySelector(`.tr-item[data-id="${CSS.escape(a.id)}"]`);
    if (!row) return;
    renamingAudioId = a.id;
    const t = row.querySelector('.t');
    t.classList.add('renaming');
    t.innerHTML = '<div class="rn"><input><button class="ok" title="确定（回车）"><i class="ti ti-check"></i></button><button class="no" title="取消（Esc）"><i class="ti ti-x"></i></button></div>';
    const inp = t.querySelector('input');
    inp.value = a.displayName || a.name || '';
    inp.focus();
    inp.select();
    let done = false;
    const finish = (ok) => {
      if (done) return;
      done = true;
      const val = inp.value.replace(/\s+/g, ' ').trim();
      renamingAudioId = null;
      if (ok && val && val !== (a.displayName || a.name)) {
        send({ type: 'sidebar:audioRename', id: a.id, name: val });
      } else {
        renderTranscriptList();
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

  function stopLocalAudio() {
    const el = $('#tr-audio-el');
    if (el) {
      el.pause();
      el.removeAttribute('src');
      el.load();
    }
    updateLocalAudioUI();
  }

  function updateLocalAudioUI() {
    const el = $('#tr-audio-el');
    const btn = $('#btn-tr-play');
    const scrub = $('#tr-scrub');
    const curEl = $('#tr-cur-time');
    const durEl = $('#tr-dur-time');
    if (!el || !btn) return;
    const playing = !el.paused && !el.ended;
    btn.innerHTML = `<i class="ti ${playing ? 'ti-player-pause' : 'ti-player-play'}"></i>`;
    const dur = Number.isFinite(el.duration) && el.duration > 0
      ? el.duration
      : ((openTranscriptData && openTranscriptData.audioItem && openTranscriptData.audioItem.duration) || 0);
    const cur = Number.isFinite(el.currentTime) ? el.currentTime : 0;
    if (scrub && !localAudioDragging) {
      scrub.max = dur > 0 ? String(dur) : '100';
      scrub.value = String(Math.min(dur || 100, cur));
    }
    if (curEl) curEl.textContent = fmtSec(cur);
    if (durEl) durEl.textContent = fmtSec(dur);
  }

  function showTranscriptListView() {
    openTranscriptId = '';
    openTranscriptData = null;
    lastActiveUttIdx = -1;
    stopLocalAudio();
    $('#tr-list-view').hidden = false;
    $('#tr-detail-view').hidden = true;
    renderTranscriptList();
  }

  async function openTranscriptDetail(audioId, isLive) {
    if (!audioId) return;
    openTranscriptId = audioId;
    lastActiveUttIdx = -1;
    $('#tr-list-view').hidden = true;
    $('#tr-detail-view').hidden = false;

    const body = $('#tr-body');
    if (body) body.innerHTML = '<div class="tr-empty-box"><i class="ti ti-loader-2"></i>正在加载转录内容…</div>';

    const res = await rpc('transcript:get', { audioId });
    if (openTranscriptId !== audioId) return;
    if (!res || !res.ok || !res.data || !res.data.ok) {
      if (isLive && liveCache && liveCache.audioId === audioId) {
        openTranscriptData = {
          live: true,
          audioItem: { id: audioId, displayName: audioId.replace(/\.[^.]+$/, ''), hasVideo: !!(liveCache.videoId), videoId: liveCache.videoId || '' },
          doc: liveCache.doc,
          txt: '',
        };
      } else {
        openTranscriptData = null;
        if (body) body.innerHTML = `<div class="tr-empty-box"><i class="ti ti-alert-circle"></i>加载失败：${(res && res.error) || '请重试'}</div>`;
        return;
      }
    } else {
      openTranscriptData = res.data;
    }

    setupDetailPlayer();
    renderTranscriptDetail();
  }

  function setupDetailPlayer() {
    const playerBox = $('#tr-player');
    const audioEl = $('#tr-audio-el');
    const openVidBtn = $('#btn-tr-open-vid');
    const item = openTranscriptData && openTranscriptData.audioItem;
    const live = !!(openTranscriptData && openTranscriptData.live);

    if (!item || live || !item.url) {
      if (playerBox) playerBox.hidden = true;
      stopLocalAudio();
      return;
    }
    if (playerBox) playerBox.hidden = false;
    if (openVidBtn) {
      openVidBtn.hidden = !(item.hasVideo && item.videoId);
      openVidBtn.onclick = () => {
        if (audioEl && !audioEl.paused) audioEl.pause();
        send({ type: 'sidebar:seekVideo', videoId: item.videoId, seconds: audioEl ? audioEl.currentTime : 0, autoPlay: true });
      };
    }
    if (audioEl && audioEl.dataset.audioId !== item.id) {
      audioEl.pause();
      audioEl.dataset.audioId = item.id;
      audioEl.src = item.url;
      audioEl.load();
    }
    updateLocalAudioUI();
  }

  function seekToMs(ms) {
    const item = openTranscriptData && openTranscriptData.audioItem;
    if (!item || (openTranscriptData && openTranscriptData.live)) {
      showToast('录音结束后即可点击精准定位', 1500);
      return;
    }
    const sec = Math.max(0, (Number(ms) || 0) / 1000);
    // 有对应视频：联动主窗视频播放器直接跳到该秒数并立即播放
    if (item.hasVideo && item.videoId) {
      const audioEl = $('#tr-audio-el');
      if (audioEl && !audioEl.paused) audioEl.pause();
      send({ type: 'sidebar:seekVideo', videoId: item.videoId, seconds: sec, autoPlay: true });
      highlightAtMs(ms, false);
      return;
    }
    // 纯音频：在侧边栏内置播放器直接精准跳转并播放
    const audioEl = $('#tr-audio-el');
    if (audioEl && item.url) {
      if (audioEl.dataset.audioId !== item.id) {
        audioEl.dataset.audioId = item.id;
        audioEl.src = item.url;
      }
      const playAt = () => {
        const dur = Number.isFinite(audioEl.duration) && audioEl.duration > 0 ? audioEl.duration : 0;
        audioEl.currentTime = dur > 0 ? Math.min(Math.max(0, dur - 0.05), sec) : sec;
        audioEl.play().catch(() => {});
        updateLocalAudioUI();
        highlightAtMs(ms, false);
      };
      if (audioEl.readyState >= 1) playAt();
      else audioEl.addEventListener('loadedmetadata', playAt, { once: true });
    }
  }

  function renderTranscriptDetail() {
    if (!openTranscriptId || !openTranscriptData) return;
    const item = openTranscriptData.audioItem || {};
    const doc = openTranscriptData.doc || null;
    const live = !!openTranscriptData.live;

    const titleEl = $('#tr-detail-title');
    const subEl = $('#tr-detail-sub');
    if (titleEl) titleEl.textContent = item.displayName || item.name || openTranscriptId;
    if (subEl) {
      const modeLabel = item.hasVideo ? '点击文字联动主窗视频' : '点击文字定位播放 MP3';
      const durStr = item.durText || (item.duration ? fmtSec(item.duration) : '');
      subEl.textContent = live ? '实时录制转写中…' : [durStr, modeLabel].filter(Boolean).join(' · ');
    }

    const statusEl = $('#tr-detail-status');
    if (statusEl) {
      if (live) {
        statusEl.hidden = false;
        statusEl.className = 'tr-detail-status';
        statusEl.textContent = '豆包语音大模型实时识别中，文字会随答题自动分段刷新…';
      } else if (doc && doc.status === 'error' && doc.error) {
        statusEl.hidden = false;
        statusEl.className = 'tr-detail-status err';
        statusEl.textContent = '转录提示：' + doc.error;
      } else {
        statusEl.hidden = true;
      }
    }

    const body = $('#tr-body');
    if (!body) return;
    const wasNearBottom = live && (body.scrollHeight - body.scrollTop - body.clientHeight < 60);

    const utterances = (doc && Array.isArray(doc.utterances)) ? doc.utterances : [];
    const paragraphs = (doc && Array.isArray(doc.paragraphs)) ? doc.paragraphs : [];

    if (!utterances.length && !(doc && doc.fullText)) {
      const configured = asrConfigCache ? asrConfigCache.configured : true;
      if (live) {
        body.innerHTML = `<div class="tr-empty-box"><i class="ti ti-ear"></i>${configured ? '正在监听系统播放的声音，学生开口后文字会实时出现…' : '正在系统内录 MP3（尚未填写豆包 App ID / Token，可随时配置后一键补转）'}</div>`;
      } else if (!configured) {
        body.innerHTML = `<div class="tr-empty-box"><i class="ti ti-key"></i>尚未配置豆包语音大模型凭证<br>配置 App ID 与 Token 后，可实时转文字或对此录音一键补转<div class="tr-empty-acts"><button type="button" class="tr-btn-primary" id="btn-tr-empty-cfg">填写豆包设置</button></div></div>`;
        $('#btn-tr-empty-cfg').onclick = () => openAsrSettings();
      } else {
        body.innerHTML = `<div class="tr-empty-box"><i class="ti ti-file-text"></i>这条录音还没有转录文字<div class="tr-empty-acts"><button type="button" class="tr-btn-primary" id="btn-tr-empty-run">用豆包转文字</button></div></div>`;
        $('#btn-tr-empty-run').onclick = () => triggerTranscribe(openTranscriptId, false);
      }
      return;
    }

    body.innerHTML = '';
    const groups = paragraphs.length
      ? paragraphs
      : [{ index: 0, startMs: utterances[0]?.startMs || 0, utteranceIndices: utterances.map((_, i) => i) }];

    for (const p of groups) {
      const idxs = (p.utteranceIndices || []).filter((i) => utterances[i]);
      if (!idxs.length) continue;
      const para = document.createElement('p');
      para.className = 'tr-para';

      const tsBtn = document.createElement('button');
      tsBtn.type = 'button';
      tsBtn.className = 'tr-ts-inline';
      tsBtn.textContent = fmtMs(p.startMs);
      tsBtn.dataset.tip = `跳到本段开头 ${fmtMs(p.startMs)}`;
      tsBtn.onclick = () => seekToMs(p.startMs);
      para.appendChild(tsBtn);

      for (const uIdx of idxs) {
        const u = utterances[uIdx];
        const uSpan = document.createElement('span');
        uSpan.className = 'tr-utt' + (u.definite === false && live ? ' tentative' : '');
        uSpan.dataset.uidx = String(uIdx);
        uSpan.dataset.start = String(u.startMs || 0);
        uSpan.dataset.end = String(u.endMs || u.startMs || 0);

        if (Array.isArray(u.words) && u.words.length > 0) {
          for (const w of u.words) {
            const wSpan = document.createElement('span');
            wSpan.className = 'tr-w';
            wSpan.textContent = w.text;
            wSpan.dataset.ms = String(w.startMs ?? u.startMs ?? 0);
            wSpan.dataset.end = String(w.endMs ?? w.startMs ?? u.endMs ?? 0);
            wSpan.onclick = (ev) => {
              ev.stopPropagation();
              seekToMs(Number(wSpan.dataset.ms) || 0);
            };
            uSpan.appendChild(wSpan);
          }
        } else {
          uSpan.classList.add('tr-utt-clickable');
          uSpan.textContent = u.text;
          uSpan.onclick = () => seekToMs(u.startMs || 0);
        }
        para.appendChild(uSpan);
      }

      body.appendChild(para);
    }

    if (wasNearBottom) {
      body.scrollTop = body.scrollHeight;
    }
  }

  function highlightAtMs(ms, autoScroll) {
    if (!openTranscriptId || !openTranscriptData || openTranscriptData.live) return;
    const body = $('#tr-body');
    if (!body) return;
    const t = Math.max(0, Number(ms) || 0);

    let activeUtt = null;
    let activeUttIdx = -1;
    const utts = body.querySelectorAll('.tr-utt');
    for (const el of utts) {
      const s = Number(el.dataset.start) || 0;
      const e = Number(el.dataset.end) || s;
      const hit = t >= Math.max(0, s - 80) && t <= e + 180;
      el.classList.toggle('active', hit);
      if (hit && !activeUtt) {
        activeUtt = el;
        activeUttIdx = Number(el.dataset.uidx);
      }
    }

    body.querySelectorAll('.tr-w.active-word').forEach((w) => w.classList.remove('active-word'));
    if (activeUtt) {
      const words = activeUtt.querySelectorAll('.tr-w');
      for (const w of words) {
        const ws = Number(w.dataset.ms) || 0;
        const we = Number(w.dataset.end) || ws;
        if (t >= Math.max(0, ws - 40) && t <= we + 120) {
          w.classList.add('active-word');
          break;
        }
      }
      if (autoScroll && activeUttIdx !== lastActiveUttIdx) {
        lastActiveUttIdx = activeUttIdx;
        const br = body.getBoundingClientRect();
        const er = activeUtt.getBoundingClientRect();
        if (er.top < br.top + 24 || er.bottom > br.bottom - 24) {
          activeUtt.scrollIntoView({ block: 'center', behavior: 'smooth' });
        }
      }
    }
  }

  async function triggerTranscribe(audioId, openAfter) {
    if (!audioId) return;
    if (openAfter) openTranscriptDetail(audioId, false);
    showToast('正在用豆包语音大模型转录…', 2200);
    const res = await rpc('transcript:transcribe', { audioId });
    if (!res || !res.ok || !res.data || !res.data.ok) {
      const data = res && res.data;
      const err = (data && data.error) || (res && res.error) || '转录失败';
      showToast(err, 2800);
      if (data && data.code === 'NO_CONFIG') openAsrSettings();
      return;
    }
    showToast('转录完成，已自动分段并生成 TXT', 2000);
    await loadAsrConfigSilently();
    if (openTranscriptId === audioId) {
      await openTranscriptDetail(audioId, false);
    }
  }

  /* ---------- 豆包语音设置面板 ---------- */
  async function loadAsrConfigSilently() {
    const res = await rpc('asr:getConfig');
    if (res && res.ok && res.data) {
      asrConfigCache = res.data;
      const dot = $('#tr-cfg-dot');
      if (dot) dot.hidden = !!asrConfigCache.configured;
      if (Number.isFinite(Number(asrConfigCache.fontSize))) {
        applyTrFontSize(asrConfigCache.fontSize, false);
      }
    }
  }

  function updateUsageBarPreview() {
    const used = Math.max(0, Number($('#inp-asr-used')?.value) || 0);
    const quota = Math.max(0.01, Number($('#inp-asr-quota')?.value) || 20);
    const pct = Math.max(0, Math.min(100, (used / quota) * 100));
    const fill = $('#tr-usage-fill');
    if (fill) fill.style.width = pct.toFixed(1) + '%';
  }

  function showSetMsg(msg, isOk) {
    const el = $('#tr-set-msg');
    if (!el) return;
    if (!msg) { el.hidden = true; return; }
    el.hidden = false;
    el.className = 'tr-set-msg ' + (isOk ? 'ok' : 'err');
    el.textContent = msg;
  }

  async function openAsrSettings() {
    settingsOpen = true;
    showSetMsg('', true);
    const mask = $('#tr-settings-mask');
    if (mask) mask.hidden = false;
    const res = await rpc('asr:getConfig');
    const cfg = (res && res.ok && res.data) ? res.data : (asrConfigCache || {});
    asrConfigCache = cfg;

    $('#inp-asr-appid').value = cfg.appId || '';
    $('#inp-asr-token').value = cfg.token || '';
    $('#inp-asr-token').type = 'password';
    $('#btn-asr-eye').innerHTML = '<i class="ti ti-eye"></i>';

    const resId = cfg.resourceId || 'volc.seedasr.sauc.duration';
    const sel = $('#sel-asr-res');
    const customInp = $('#inp-asr-res-custom');
    const hasPreset = [...sel.options].some((o) => o.value === resId && o.value !== '__custom__');
    if (hasPreset) {
      sel.value = resId;
      customInp.hidden = true;
      customInp.value = '';
    } else {
      sel.value = '__custom__';
      customInp.hidden = false;
      customInp.value = resId;
    }

    $('#sel-asr-source').value = cfg.audioSource === 'meeting' ? 'meeting' : 'system';
    $('#inp-asr-used').value = String(cfg.usedHours ?? 0);
    $('#inp-asr-quota').value = String(cfg.quotaHours ?? 20);
    $('#chk-asr-keepfillers').checked = cfg.keepFillers !== false;
    $('#chk-asr-autopara').checked = cfg.autoParagraph !== false;
    updateUsageBarPreview();
  }

  function closeAsrSettings() {
    settingsOpen = false;
    const mask = $('#tr-settings-mask');
    if (mask) mask.hidden = true;
  }

  function collectAsrForm() {
    const selVal = $('#sel-asr-res').value;
    const resourceId = selVal === '__custom__'
      ? ($('#inp-asr-res-custom').value.trim() || 'volc.seedasr.sauc.duration')
      : selVal;
    return {
      appId: $('#inp-asr-appid').value.trim(),
      token: $('#inp-asr-token').value.trim(),
      resourceId,
      audioSource: $('#sel-asr-source').value === 'meeting' ? 'meeting' : 'system',
      usedHours: Math.max(0, Number($('#inp-asr-used').value) || 0),
      quotaHours: Math.max(1, Number($('#inp-asr-quota').value) || 20),
      keepFillers: !!$('#chk-asr-keepfillers').checked,
      autoParagraph: !!$('#chk-asr-autopara').checked,
    };
  }

  function renderAll() {
    if (!state || !state.sidebar) return;
    if (state.sidebar.tab && ['minds', 'notes', 'videos', 'transcripts'].includes(state.sidebar.tab)) {
      activeTab = state.sidebar.tab;
    } else if (activeTab === 'lessons') {
      activeTab = 'videos';
    }
    applyTabUI();
    renderMinds();
    renderNotes();
    renderVideos();
    if (!openTranscriptId) {
      renderTranscriptList();
    } else {
      syncRecControls();
      // 若详情页打开的音频元数据已更新（如完成转录），同步音频项信息
      const list = Array.isArray(state.sidebar.audios) ? state.sidebar.audios : [];
      const found = list.find((a) => a.id === openTranscriptId);
      if (found && openTranscriptData && !openTranscriptData.live) {
        openTranscriptData.audioItem = found;
        setupDetailPlayer();
      }
    }
  }

  /* ---------- 顶部标签与按钮绑定 ---------- */
  document.querySelectorAll('.sb-tab').forEach((b) => {
    b.onclick = () => {
      const t = b.dataset.sb;
      activeTab = (t === 'minds' || t === 'videos' || t === 'transcripts') ? t : 'notes';
      applyTabUI();
      send({ type: 'sidebar:tab', tab: activeTab });
      if (activeTab === 'minds') send({ type: 'sidebar:refreshMinds' });
      if (activeTab === 'notes') send({ type: 'sidebar:refreshNotes' });
      if (activeTab === 'videos') send({ type: 'sidebar:refreshVideos' });
      if (activeTab === 'transcripts') {
        send({ type: 'sidebar:refreshAudios' });
        loadAsrConfigSilently();
      }
    };
  });

  if ($('#btn-sb-close')) $('#btn-sb-close').onclick = () => api.toggleSidebar && api.toggleSidebar(false);
  // 右上角红黄绿窗口控制按钮：红叉与黄色收起有效，绿色放大无效禁用
  if ($('#btn-win-close')) $('#btn-win-close').onclick = () => {
    if (api.winClose) api.winClose();
    else if (api.closeSidebar) api.closeSidebar();
  };
  if ($('#btn-win-min')) $('#btn-win-min').onclick = () => {
    if (api.winMinimize) api.winMinimize();
    else if (api.closeSidebar) api.closeSidebar();
  };
  // 导图栏按钮
  if ($('#btn-sb-mind-new')) $('#btn-sb-mind-new').onclick = () => send({ type: 'sidebar:mindNew', refocusMain: true });
  if ($('#btn-sb-mind-import')) $('#btn-sb-mind-import').onclick = () => send({ type: 'sidebar:mindImport', refocusMain: true });
  if ($('#btn-sb-mind-refresh')) $('#btn-sb-mind-refresh').onclick = () => send({ type: 'sidebar:refreshMinds' });
  if ($('#btn-sb-mind-dir')) $('#btn-sb-mind-dir').onclick = () => send({ type: 'sidebar:mindChooseDir' });
  if ($('#btn-sb-mind-open')) $('#btn-sb-mind-open').onclick = () => send({ type: 'sidebar:mindReveal' });
  if ($('#btn-sb-mind-reset')) $('#btn-sb-mind-reset').onclick = () => send({ type: 'sidebar:mindResetDir' });
  const mindListEl = $('#sb-mindlist');
  if (mindListEl) {
    mindListEl.addEventListener('dragover', (e) => {
      if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files')) {
        e.preventDefault();
        mindListEl.classList.add('drop-hover');
      }
    });
    mindListEl.addEventListener('dragleave', () => mindListEl.classList.remove('drop-hover'));
    mindListEl.addEventListener('drop', (e) => {
      mindListEl.classList.remove('drop-hover');
      if (!e.dataTransfer || !e.dataTransfer.files || !e.dataTransfer.files.length) return;
      const paths = [];
      for (const f of e.dataTransfer.files) {
        const p = api.pathForFile ? api.pathForFile(f) : (f.path || '');
        if (p && /\.(xmind|md|markdown|txt)$/i.test(p)) paths.push(p);
      }
      if (!paths.length) return;
      e.preventDefault();
      e.stopPropagation();
      send({ type: 'sidebar:mindImport', paths, refocusMain: true });
    });
  }
  // 笔记栏按钮
  if ($('#btn-sb-note-refresh')) $('#btn-sb-note-refresh').onclick = () => send({ type: 'sidebar:refreshNotes' });
  if ($('#btn-sb-note-dir')) $('#btn-sb-note-dir').onclick = () => send({ type: 'sidebar:noteChooseDir' });
  if ($('#btn-sb-note-open')) $('#btn-sb-note-open').onclick = () => send({ type: 'sidebar:noteReveal' });
  if ($('#btn-sb-note-reset')) $('#btn-sb-note-reset').onclick = () => send({ type: 'sidebar:noteResetDir' });
  $('#btn-sb-new').onclick = () => send({ type: 'sidebar:noteNew', refocusMain: true });
  $('#btn-sb-vid-refresh').onclick = () => send({ type: 'sidebar:refreshVideos' });
  $('#btn-sb-vid-dir').onclick = () => send({ type: 'sidebar:videoChooseDir' });
  $('#btn-sb-vid-open').onclick = () => send({ type: 'sidebar:videoReveal' });
  $('#btn-sb-vid-reset').onclick = () => send({ type: 'sidebar:videoResetDir' });
  $('#btn-sb-copy').onclick = () => copySelectedVideos();
  $('#btn-sb-clear-sel').onclick = () => clearVideoSelection();

  // 转录栏按钮
  $('#btn-tr-rec').onclick = () => send({ type: 'sidebar:toggleRecord' });
  $('#btn-tr-refresh').onclick = () => { send({ type: 'sidebar:refreshAudios' }); loadAsrConfigSilently(); };
  $('#btn-tr-dir').onclick = () => send({ type: 'sidebar:audioChooseDir' });
  $('#btn-tr-open').onclick = () => send({ type: 'sidebar:audioReveal' });
  $('#btn-tr-reset').onclick = () => send({ type: 'sidebar:audioResetDir' });
  $('#btn-tr-settings').onclick = () => openAsrSettings();
  $('#btn-tr-detail-settings').onclick = () => openAsrSettings();
  $('#btn-tr-back').onclick = () => showTranscriptListView();
  $('#btn-tr-fs-dec').onclick = () => applyTrFontSize(trFontSize - 1, true);
  $('#btn-tr-fs-inc').onclick = () => applyTrFontSize(trFontSize + 1, true);
  $('#btn-tr-copy-files').onclick = () => copySelectedAudiosAndTxt();
  $('#btn-tr-clear-sel').onclick = () => clearAudioSelection();

  $('#btn-tr-copy-txt').onclick = async () => {
    if (!openTranscriptId) return;
    const res = await rpc('transcript:copyText', { audioId: openTranscriptId });
    if (res && res.ok && res.data && res.data.ok) {
      showToast('已复制分段转写文字', 1600);
    } else {
      showToast((res && res.data && res.data.error) || '暂无可复制的文字', 1800);
    }
  };
  $('#btn-tr-retrans').onclick = () => {
    if (openTranscriptId) triggerTranscribe(openTranscriptId, false);
  };

  // 侧边栏本地 MP3 播放条事件
  const localAudio = $('#tr-audio-el');
  const localScrub = $('#tr-scrub');
  if ($('#btn-tr-play') && localAudio) {
    $('#btn-tr-play').onclick = () => {
      if (!localAudio.src) return;
      if (localAudio.paused) localAudio.play().catch(() => {});
      else localAudio.pause();
      updateLocalAudioUI();
    };
    localAudio.addEventListener('timeupdate', () => {
      updateLocalAudioUI();
      if (!localAudio.paused) highlightAtMs(localAudio.currentTime * 1000, true);
    });
    localAudio.addEventListener('loadedmetadata', updateLocalAudioUI);
    localAudio.addEventListener('play', updateLocalAudioUI);
    localAudio.addEventListener('pause', updateLocalAudioUI);
    localAudio.addEventListener('ended', updateLocalAudioUI);
  }
  if (localScrub && localAudio) {
    localScrub.addEventListener('pointerdown', () => { localAudioDragging = true; });
    localScrub.addEventListener('input', () => {
      const v = Number(localScrub.value) || 0;
      $('#tr-cur-time').textContent = fmtSec(v);
    });
    const commitScrub = () => {
      if (!localAudioDragging) return;
      localAudioDragging = false;
      const v = Number(localScrub.value) || 0;
      localAudio.currentTime = v;
      highlightAtMs(v * 1000, false);
      updateLocalAudioUI();
    };
    localScrub.addEventListener('pointerup', commitScrub);
    localScrub.addEventListener('change', commitScrub);
  }

  // 豆包设置表单交互
  $('#btn-tr-set-close').onclick = () => closeAsrSettings();
  $('#tr-settings-mask').onclick = (e) => {
    if (e.target === $('#tr-settings-mask')) closeAsrSettings();
  };
  $('#btn-asr-eye').onclick = () => {
    const inp = $('#inp-asr-token');
    const isPwd = inp.type === 'password';
    inp.type = isPwd ? 'text' : 'password';
    $('#btn-asr-eye').innerHTML = `<i class="ti ${isPwd ? 'ti-eye-off' : 'ti-eye'}"></i>`;
  };
  $('#sel-asr-res').onchange = () => {
    $('#inp-asr-res-custom').hidden = $('#sel-asr-res').value !== '__custom__';
  };
  $('#inp-asr-used').addEventListener('input', updateUsageBarPreview);
  $('#inp-asr-quota').addEventListener('input', updateUsageBarPreview);
  $('#btn-asr-reset-usage').onclick = () => {
    $('#inp-asr-used').value = '0';
    updateUsageBarPreview();
  };
  $('#btn-asr-test').onclick = async () => {
    const btn = $('#btn-asr-test');
    btn.disabled = true;
    btn.textContent = '测试中…';
    showSetMsg('', true);
    try {
      const res = await rpc('asr:test', collectAsrForm());
      const d = res && res.data;
      if (res && res.ok && d && d.ok) {
        showSetMsg(d.message || '连接成功，豆包语音凭证有效', true);
      } else {
        showSetMsg((d && d.error) || (res && res.error) || '连接测试失败', false);
      }
    } finally {
      btn.disabled = false;
      btn.textContent = '测试连接';
    }
  };
  $('#btn-asr-save').onclick = async () => {
    const btn = $('#btn-asr-save');
    btn.disabled = true;
    try {
      const res = await rpc('asr:saveConfig', collectAsrForm());
      if (res && res.ok && res.data) {
        asrConfigCache = res.data;
        const dot = $('#tr-cfg-dot');
        if (dot) dot.hidden = !!asrConfigCache.configured;
        showToast('豆包语音设置已保存', 1600);
        closeAsrSettings();
        if (openTranscriptId) renderTranscriptDetail();
      } else {
        showSetMsg((res && res.error) || '保存失败', false);
      }
    } finally {
      btn.disabled = false;
    }
  };

  /* ---------- 实时转写推送 + 主窗视频播放进度双向跟随 ---------- */
  if (api.onTranscriptLive) {
    api.onTranscriptLive((payload) => {
      if (!payload || !payload.audioId) return;
      liveCache = payload;
      syncRecControls();
      // 开始录制时无论侧边栏当前在笔记/视频还是转录页，均自动切至转录页并直接打开正在转文字的实时转写窗口
      if (payload.event === 'started') {
        enterLiveTranscriptView(payload.audioId, payload);
        return;
      }
      if (openTranscriptId === payload.audioId) {
        if (payload.live) {
          openTranscriptData = Object.assign({}, openTranscriptData || {}, {
            live: true,
            doc: payload.doc,
          });
          renderTranscriptDetail();
        } else {
          // 录制或离线转写完成，拉取最新完整音频信息与分段 TXT
          openTranscriptDetail(payload.audioId, false);
          send({ type: 'sidebar:refreshAudios' });
        }
      }
    });
  }

  if (api.onVpTime) {
    api.onVpTime((payload) => {
      if (!payload || !payload.active || !payload.videoId) return;
      if (!openTranscriptId || !openTranscriptData || openTranscriptData.live) return;
      const item = openTranscriptData.audioItem;
      if (!item || item.videoId !== payload.videoId) return;
      highlightAtMs((Number(payload.currentTime) || 0) * 1000, !!payload.playing);
    });
  }

  /* ---------- 三指拖动 / 左键框选多个视频 ---------- */
  const videoListEl = $('#sb-videolist');
  const marqueeEl = $('#sb-marquee');
  if (videoListEl && marqueeEl) {
    videoListEl.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || renamingVideoId) return;
      if (e.target.closest('.vid-act, .rn, button, input')) return;
      const listRect = videoListEl.getBoundingClientRect();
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

    videoListEl.addEventListener('click', (e) => {
      if (suppressNextVideoClick) return;
      if (!e.target.closest('.vid-item') && selectedVideoIds.size) {
        clearVideoSelection();
      }
    });
  }

  const trListEl = $('#sb-trlist');
  if (trListEl) {
    trListEl.addEventListener('click', (e) => {
      if (!e.target.closest('.tr-item') && selectedAudioIds.size) {
        clearAudioSelection();
      }
    });
  }

  /* ---------- 快捷键 ---------- */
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
    const typing = !!(renamingMindId || renamingNoteId || renamingVideoId || renamingAudioId || (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT' || e.target.isContentEditable)));
    if (!typing && state?.examTimer?.editing && !e.metaKey && !e.ctrlKey && !e.altKey) {
      if (/^[0-9]$/.test(e.key) || e.key === 'Backspace' || e.key === 'Enter') return;
    }
    if (matchesSidebarShortcut(e, typing)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat) {
        if (renamingMindId || renamingNoteId || renamingVideoId || renamingAudioId) {
          try { document.activeElement?.blur?.(); } catch {}
        }
        // 恢复侧边栏快捷键收起/展开切换
        if (api.toggleSidebar) api.toggleSidebar();
      }
      return;
    }
    if (settingsOpen) {
      if (e.key === 'Escape' && !e.isComposing) {
        e.preventDefault();
        e.stopImmediatePropagation();
        closeAsrSettings();
      }
      return;
    }
    if (renamingMindId || renamingNoteId || renamingVideoId || renamingAudioId) return;
    if (activeTab === 'lessons' && window.LessonPane?.handleKeydown?.(e)) return;
    const mod = e.metaKey || e.ctrlKey;
    if (activeTab === 'videos' && mod && e.key.toLowerCase() === 'c' && selectedVideoIds.size > 0) {
      e.preventDefault();
      e.stopImmediatePropagation();
      copySelectedVideos();
      return;
    }
    if (activeTab === 'transcripts' && openTranscriptId && mod) {
      if (e.key === '=' || e.key === '+') {
        e.preventDefault();
        e.stopImmediatePropagation();
        applyTrFontSize(trFontSize + 1, true);
        return;
      }
      if (e.key === '-') {
        e.preventDefault();
        e.stopImmediatePropagation();
        applyTrFontSize(trFontSize - 1, true);
        return;
      }
      if (e.key === '0') {
        e.preventDefault();
        e.stopImmediatePropagation();
        applyTrFontSize(15, true);
        return;
      }
    }
    if (activeTab === 'transcripts' && !openTranscriptId && mod && e.key.toLowerCase() === 'c' && selectedAudioIds.size > 0) {
      e.preventDefault();
      e.stopImmediatePropagation();
      copySelectedAudiosAndTxt();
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
      if (window.__npCtrlHooks?.isModalOpen?.()) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (openTranscriptId) {
        showTranscriptListView();
      } else if (selectedVideoIds.size > 0) {
        clearVideoSelection();
      } else if (selectedAudioIds.size > 0) {
        clearAudioSelection();
      } else if (api.escape) {
        api.escape();
      }
    }
  }, true);

  document.addEventListener('copy', (e) => {
    if (renamingMindId || renamingNoteId || renamingVideoId || renamingAudioId || settingsOpen) return;
    if (activeTab === 'videos' && selectedVideoIds.size > 0) {
      e.preventDefault();
      copySelectedVideos();
    } else if (activeTab === 'transcripts' && !openTranscriptId && selectedAudioIds.size > 0) {
      e.preventDefault();
      copySelectedAudiosAndTxt();
    }
  });

  /* ---------- 极速悬停提示 ---------- */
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
    const vw = window.innerWidth || 264;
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

  /* ---------- 底部控制器高度拖拽拉伸（支持单排紧凑高度与折叠成底线，双击展开/折叠） ---------- */
  const dockEl = $('#sb-ctrl-dock');
  const splitterEl = $('#sb-ctrl-splitter');
  const expandUpperBtn = $('#btn-expand-upper');
  const sbShellEl = $('#sb-shell');
  const SINGLE_ROW_DOCK_H = 62;
  const COLLAPSE_SNAP_H = 26;
  let userDockHeight = 380;
  let lastExpandedDockHeight = 220;
  let tempDockHeight = null;

  function clampDockHeight(h) {
    const shellH = sbShellEl ? sbShellEl.clientHeight : window.innerHeight;
    const maxH = Math.max(180, Math.min(760, shellH - 124));
    const n = Number(h);
    const val = Number.isFinite(n) ? Math.round(n) : 380;
    return Math.max(0, Math.min(maxH, val));
  }

  function applyDockHeight(h, { isTemp = false } = {}) {
    if (!dockEl) return;
    const next = clampDockHeight(h);
    if (isTemp) tempDockHeight = next;
    else {
      tempDockHeight = null;
      userDockHeight = next;
      if (next >= SINGLE_ROW_DOCK_H - 8) lastExpandedDockHeight = next;
    }
    const collapsed = next <= 0;
    document.body.classList.toggle('ctrl-dock-collapsed', collapsed);
    if (splitterEl) {
      const tip = collapsed ? '双击展开底部控制器，或向上拖动' : '拖动可缩至单排或折成底线 · 双击折叠';
      splitterEl.dataset.tip = tip;
      splitterEl.removeAttribute('title');
    }
    dockEl.style.setProperty('--ctrl-dock-h', next + 'px');
  }

  function applyUpperOpen() {
    // 侧边栏整体固定常显，不进入 upper-collapsed 折叠态
    document.body.classList.remove('upper-collapsed');
    if (expandUpperBtn) expandUpperBtn.hidden = true;
    applyDockHeight(tempDockHeight != null ? tempDockHeight : userDockHeight, { isTemp: tempDockHeight != null });
  }

  window.__npDockHost = {
    getUserHeight: () => userDockHeight,
    setTempHeight: (h) => {
      if (document.body.classList.contains('upper-collapsed')) return;
      if (h == null) {
        tempDockHeight = null;
        applyDockHeight(userDockHeight);
      } else {
        applyDockHeight(Math.max(userDockHeight, h), { isTemp: true });
      }
    },
  };

  if (expandUpperBtn) {
    expandUpperBtn.onclick = () => api.toggleSidebar && api.toggleSidebar(true);
  }

  if (splitterEl && dockEl) {
    splitterEl.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || document.body.classList.contains('upper-collapsed')) return;
      e.preventDefault();
      e.stopPropagation();
      const startY = e.clientY;
      const startH = userDockHeight;
      let latest = startH;
      let moved = false;
      splitterEl.classList.add('dragging');
      document.body.classList.add('dock-resizing');
      try { splitterEl.setPointerCapture(e.pointerId); } catch {}
      const onMove = (ev) => {
        if (Math.abs(startY - ev.clientY) >= 3) moved = true;
        latest = clampDockHeight(startH + (startY - ev.clientY));
        applyDockHeight(latest);
      };
      const onUp = () => {
        window.removeEventListener('pointermove', onMove, true);
        window.removeEventListener('pointerup', onUp, true);
        window.removeEventListener('pointercancel', onUp, true);
        try { splitterEl.releasePointerCapture(e.pointerId); } catch {}
        splitterEl.classList.remove('dragging');
        document.body.classList.remove('dock-resizing');
        if (!moved) return;
        // 拖至接近底线时吸附折叠为 0px；介于 26~58px 之间时对齐单排清晰高度，避免半截裁切
        if (latest < COLLAPSE_SNAP_H) latest = 0;
        else if (latest < SINGLE_ROW_DOCK_H) latest = SINGLE_ROW_DOCK_H;
        applyDockHeight(latest);
        if (api.setDockHeight) api.setDockHeight(latest);
      };
      window.addEventListener('pointermove', onMove, true);
      window.addEventListener('pointerup', onUp, true);
      window.addEventListener('pointercancel', onUp, true);
    });
    splitterEl.addEventListener('dblclick', () => {
      if (document.body.classList.contains('upper-collapsed')) return;
      if (userDockHeight <= 0) {
        const nat = window.__npCtrlHooks?.measureNaturalHeight?.();
        const next = clampDockHeight(lastExpandedDockHeight >= SINGLE_ROW_DOCK_H ? lastExpandedDockHeight : (nat || 220));
        applyDockHeight(next);
        if (api.setDockHeight) api.setDockHeight(next);
      } else {
        lastExpandedDockHeight = userDockHeight;
        applyDockHeight(0);
        if (api.setDockHeight) api.setDockHeight(0);
      }
    });
  }

  window.addEventListener('resize', () => {
    if (!document.body.classList.contains('upper-collapsed')) {
      applyDockHeight(tempDockHeight != null ? tempDockHeight : userDockHeight, { isTemp: tempDockHeight != null });
    }
  });

  if (api.onDockState) {
    api.onDockState((p) => {
      if (!p) return;
      if (Number.isFinite(p.dockHeight)) userDockHeight = p.dockHeight;
      if (typeof p.upperOpen === 'boolean') applyUpperOpen(p.upperOpen);
      else applyDockHeight(userDockHeight);
    });
  }

  applyTrFontSize(trFontSize, false);
  if (window.LessonPane) window.LessonPane.init({ toast: showToast });
  api.onState((s) => { state = s; renderAll(); });
  api.onConn((p) => {
    if (p && p.state) { state = p.state; renderAll(); }
    if (p && p.connected) {
      loadAsrConfigSilently();
      if (activeTab === 'lessons' && window.LessonPane) window.LessonPane.onActivate();
    }
  });
  api.status().then((st) => {
    if (st && st.state) { state = st.state; renderAll(); }
    if (st && Number.isFinite(st.dockHeight)) userDockHeight = st.dockHeight;
    if (st && typeof st.upperOpen === 'boolean') applyUpperOpen(st.upperOpen);
    else applyDockHeight(userDockHeight);
    loadAsrConfigSilently();
  });
})();
