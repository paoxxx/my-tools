/* NotePro-Next 侧边栏「教案」提词模块
   - 仿 Obsidian 文件夹 → 笔记树逻辑，默认读取上级目录（Obsidian Notes），支持自由更改文件夹位置；
   - 严格单层级视图：列表视图与笔记详情视图互斥切换，详情页左上角常驻「← 列表」返回菜单；
   - 支持提词字体自由放大/缩小（12-32px + ⌘+/⌘-/⌘0）、完整 Markdown 渲染转换（含 YAML/表格/Callout/高亮/任务复选框/[[#标题]]双链跳转）以及在线编辑保存（⌘E 切换 / ⌘S 保存）。 */
(function () {
  const $ = (s) => document.querySelector(s);
  const api = window.ctrlApi;

  const LS_FONT_KEY = 'np_ls_font_size';
  const LS_EXPAND_KEY = 'np_ls_expanded_v1';
  const LS_LAST_PATH_KEY = 'np_ls_last_path';
  const LS_LOCK_KEY = 'np_ls_readonly_lock';

  let treeData = [];
  let rootInfo = { dir: '', shortName: 'Notes', isCustomDir: false };
  let loadedOnce = false;
  let searchQuery = '';
  let expandedDirs = (() => {
    try {
      const raw = JSON.parse(localStorage.getItem(LS_EXPAND_KEY) || 'null');
      return Array.isArray(raw) ? new Set(raw) : null;
    } catch { return null; }
  })();

  let openLesson = null; // { relPath, name, title, ext, folder, content, mtimeMs }
  let editMode = false;
  let dirty = false;
  let saving = false;
  let tocOpen = false;
  let historyOpen = false;
  let conflictState = null; // { diskMtimeMs, diskContent, pendingContent }
  let readonlyLock = (() => {
    try { return localStorage.getItem(LS_LOCK_KEY) === '1'; } catch { return false; }
  })();
  let renamingRelPath = '';
  let currentHeadings = []; // { id, level, text }
  let notifyToast = () => {};

  let fontSize = (() => {
    try {
      const v = Number(localStorage.getItem(LS_FONT_KEY));
      return Number.isFinite(v) && v >= 12 && v <= 32 ? Math.round(v) : 16;
    } catch { return 16; }
  })();

  async function rpc(method, params) {
    if (!api || !api.rpc) return { ok: false, error: '请重启软件以启用教案服务' };
    const res = await api.rpc(method, params || {});
    // 兼容 bridge 统一包装 { ok, data }，同时防止任何旧版/双层包装导致取值失败
    if (res && res.ok && res.data && typeof res.data === 'object' && typeof res.data.ok === 'boolean' && 'data' in res.data) {
      return res.data;
    }
    return res;
  }

  function saveExpandedDirs() {
    if (!expandedDirs) return;
    try { localStorage.setItem(LS_EXPAND_KEY, JSON.stringify([...expandedDirs])); } catch { /* 忽略 */ }
  }

  function applyFontSize(size, persist = false) {
    const next = Math.max(12, Math.min(32, Math.round(Number(size) || 16)));
    fontSize = next;
    const prev = $('#ls-preview');
    const ed = $('#ls-editor');
    if (prev) prev.style.setProperty('--ls-fs', next + 'px');
    if (ed) ed.style.setProperty('--ls-fs', next + 'px');
    const val = $('#ls-fs-val');
    if (val) val.textContent = String(next);
    if (persist) {
      try { localStorage.setItem(LS_FONT_KEY, String(next)); } catch { /* 忽略 */ }
    }
  }

  function escHtml(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function normalizeHeadingKey(text) {
    return String(text || '')
      .replace(/<[^>]+>/g, '')
      .replace(/[*_`~]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  }

  function renderInline(raw) {
    const codes = [];
    let s = String(raw || '').replace(/`([^`\n]+)`/g, (_m, c) => {
      const idx = codes.length;
      codes.push(`<code>${escHtml(c)}</code>`);
      return `\u0000CODE${idx}\u0000`;
    });
    s = escHtml(s);
    // Obsidian 双链：[[#标题]] / [[笔记名|别名]] / [[笔记名#标题|别名]]
    s = s.replace(/\[\[([^\]\n]+)\]\]/g, (_m, inner) => {
      const parts = inner.split('|');
      const target = (parts[0] || '').trim();
      const label = (parts[1] || target.replace(/^#/, '')).trim() || target;
      return `<a class="ls-wikilink" data-wiki="${escHtml(target)}">${label}</a>`;
    });
    // Markdown 链接 [text](url)
    s = s.replace(/\[([^\]\n]+)\]\(([^)\n]+)\)/g, (_m, label, url) => {
      const safeUrl = url.trim();
      if (/^https?:\/\//i.test(safeUrl)) {
        return `<a class="ls-wikilink" data-ext="${escHtml(safeUrl)}">${label}</a>`;
      }
      return `<a class="ls-wikilink" data-filelink="${escHtml(safeUrl)}">${label}</a>`;
    });
    // 高亮 ==text==
    s = s.replace(/==([^=\n]+)==/g, '<mark>$1</mark>');
    // 粗斜体 / 粗体 / 斜体 / 删除线
    s = s.replace(/\*\*\*([^*\n]+)\*\*\*/g, '<strong><em>$1</em></strong>');
    s = s.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>');
    s = s.replace(/~~([^~\n]+)~~/g, '<del>$1</del>');
    s = s.replace(/\u0000CODE(\d+)\u0000/g, (_m, i) => codes[Number(i)] || '');
    return s;
  }

  function parseTableRow(line) {
    const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
    return trimmed.split('|').map((c) => c.trim());
  }

  function isTableSep(line) {
    const t = line.trim();
    if (!t.includes('|')) return false;
    const cells = parseTableRow(t);
    return cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c));
  }

  function renderMarkdown(mdText) {
    const raw = String(mdText || '').replace(/\r\n/g, '\n');
    const lines = raw.split('\n');
    const headings = [];
    const out = [];
    let i = 0;

    // 1. YAML Frontmatter
    if (lines[0] && lines[0].trim() === '---') {
      let end = -1;
      for (let j = 1; j < Math.min(lines.length, 60); j += 1) {
        if (lines[j].trim() === '---') { end = j; break; }
      }
      if (end > 0) {
        const yamlText = lines.slice(1, end).join('\n').trim();
        if (yamlText) {
          out.push(`<details class="ls-frontmatter"><summary>笔记属性</summary><pre>${escHtml(yamlText)}</pre></details>`);
        }
        i = end + 1;
      }
    }

    const flushPara = (buf) => {
      if (!buf.length) return;
      out.push(`<p>${buf.map((l) => renderInline(l)).join('<br>')}</p>`);
      buf.length = 0;
    };

    const paraBuf = [];
    while (i < lines.length) {
      const line = lines[i];
      const trimmed = line.trim();

      if (!trimmed) {
        flushPara(paraBuf);
        i += 1;
        continue;
      }

      // 围栏代码块
      const fence = trimmed.match(/^(`{3,}|~{3,})(.*)$/);
      if (fence) {
        flushPara(paraBuf);
        const mark = fence[1][0];
        const len = fence[1].length;
        const codeLines = [];
        i += 1;
        while (i < lines.length) {
          const t = lines[i].trim();
          if (t.startsWith(mark.repeat(len)) && t.replace(new RegExp(`^${mark}+`), '').trim() === '') {
            i += 1;
            break;
          }
          codeLines.push(lines[i]);
          i += 1;
        }
        out.push(`<pre><code>${escHtml(codeLines.join('\n'))}</code></pre>`);
        continue;
      }

      // 标题
      const hm = line.match(/^\s*(#{1,6})\s+(.+?)\s*#*$/);
      if (hm) {
        flushPara(paraBuf);
        const level = hm[1].length;
        const rawTitle = hm[2].trim();
        const hid = 'ls-h-' + headings.length;
        headings.push({ id: hid, level, text: rawTitle.replace(/[*_`~]/g, ''), key: normalizeHeadingKey(rawTitle) });
        out.push(`<h${level} id="${hid}" data-hkey="${escHtml(normalizeHeadingKey(rawTitle))}">${renderInline(rawTitle)}</h${level}>`);
        i += 1;
        continue;
      }

      // 分割线
      if (/^(\*{3,}|-{3,}|_{3,})$/.test(trimmed)) {
        flushPara(paraBuf);
        out.push('<hr>');
        i += 1;
        continue;
      }

      // 表格
      if (line.includes('|') && i + 1 < lines.length && isTableSep(lines[i + 1])) {
        flushPara(paraBuf);
        const headers = parseTableRow(line);
        i += 2;
        const rows = [];
        while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
          rows.push(parseTableRow(lines[i]));
          i += 1;
        }
        const thead = `<thead><tr>${headers.map((h) => `<th>${renderInline(h)}</th>`).join('')}</tr></thead>`;
        const tbody = `<tbody>${rows.map((r) => `<tr>${headers.map((_h, idx) => `<td>${renderInline(r[idx] || '')}</td>`).join('')}</tr>`).join('')}</tbody>`;
        out.push(`<table>${thead}${tbody}</table>`);
        continue;
      }

      // 引用块 / Obsidian Callout
      if (/^\s*>\s?/.test(line)) {
        flushPara(paraBuf);
        const qLines = [];
        while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
          qLines.push(lines[i].replace(/^\s*>\s?/, ''));
          i += 1;
        }
        const calloutMatch = qLines[0] && qLines[0].match(/^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION|INFO|ABSTRACT|QUOTE)\]\s*(.*)$/i);
        if (calloutMatch) {
          const kind = calloutMatch[1].toLowerCase();
          const titleMap = { note: '说明', tip: '提示', important: '要点', warning: '注意', caution: '警示', info: '信息', abstract: '摘要', quote: '引用' };
          const title = (calloutMatch[2] || '').trim() || titleMap[kind] || calloutMatch[1];
          const bodyHtml = qLines.slice(1).filter((l, idx, arr) => !(idx === 0 && !l.trim() && arr.length > 1))
            .map((l) => (l.trim() ? `<p>${renderInline(l)}</p>` : '')).join('');
          out.push(`<div class="ls-callout ${kind}"><div class="ls-callout-title">${renderInline(title)}</div>${bodyHtml}</div>`);
        } else {
          const inner = qLines.map((l) => (l.trim() ? `<p>${renderInline(l)}</p>` : '')).join('');
          out.push(`<blockquote>${inner}</blockquote>`);
        }
        continue;
      }

      // 无序列表 / 任务清单
      if (/^\s*[-*+]\s+/.test(line)) {
        flushPara(paraBuf);
        const items = [];
        while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
          const lineIdx = i;
          const content = lines[i].replace(/^\s*[-*+]\s+/, '');
          const task = content.match(/^\[( |x|X)\]\s+(.*)$/);
          if (task) {
            const checked = task[1].toLowerCase() === 'x';
            items.push(`<li class="ls-task${checked ? ' checked' : ''}"><input type="checkbox" data-line="${lineIdx}"${checked ? ' checked' : ''}><span>${renderInline(task[2])}</span></li>`);
          } else {
            items.push(`<li>${renderInline(content)}</li>`);
          }
          i += 1;
        }
        out.push(`<ul>${items.join('')}</ul>`);
        continue;
      }

      // 有序列表
      if (/^\s*\d+[.)]\s+/.test(line)) {
        flushPara(paraBuf);
        const items = [];
        while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) {
          items.push(`<li>${renderInline(lines[i].replace(/^\s*\d+[.)]\s+/, ''))}</li>`);
          i += 1;
        }
        out.push(`<ol>${items.join('')}</ol>`);
        continue;
      }

      paraBuf.push(line);
      i += 1;
    }
    flushPara(paraBuf);

    return { html: out.join('\n'), headings };
  }

  function findNodeByName(nodes, targetStem) {
    const want = String(targetStem || '').trim().toLowerCase();
    if (!want) return null;
    let fallback = null;
    const walk = (arr) => {
      for (const n of arr) {
        if (n.type === 'file') {
          if (n.title.toLowerCase() === want || n.name.toLowerCase() === want) return n;
          if (!fallback && n.relPath.toLowerCase().endsWith('/' + want + '.md')) fallback = n;
        } else if (n.children) {
          const found = walk(n.children);
          if (found) return found;
        }
      }
      return null;
    };
    return walk(nodes) || fallback;
  }

  function collectAllDirPaths(nodes, out = []) {
    for (const n of nodes) {
      if (n.type === 'dir') {
        out.push(n.relPath);
        if (n.children) collectAllDirPaths(n.children, out);
      }
    }
    return out;
  }

  function updateDirHeader() {
    const nameEl = $('#sb-ls-dir-name');
    if (nameEl) {
      nameEl.textContent = rootInfo.shortName || 'Notes';
      nameEl.dataset.tip = rootInfo.dir || '';
    }
    const resetBtn = $('#btn-ls-reset');
    if (resetBtn) resetBtn.hidden = !rootInfo.isCustomDir;
  }

  function filterNodes(nodes, q) {
    if (!q) return nodes;
    const kw = q.toLowerCase();
    const res = [];
    for (const n of nodes) {
      if (n.type === 'dir') {
        const nameMatch = n.name.toLowerCase().includes(kw);
        const sub = nameMatch ? n.children : filterNodes(n.children || [], q);
        if (nameMatch || sub.length > 0) {
          res.push({ ...n, children: sub, _forceOpen: true });
        }
      } else if (n.title.toLowerCase().includes(kw) || n.name.toLowerCase().includes(kw)) {
        res.push(n);
      }
    }
    return res;
  }

  function renderTree() {
    const box = $('#ls-tree');
    if (!box) return;
    box.innerHTML = '';

    const nodes = filterNodes(treeData, searchQuery.trim());
    if (!nodes.length) {
      const empty = document.createElement('div');
      empty.className = 'ls-empty';
      empty.innerHTML = searchQuery.trim()
        ? '<i class="ti ti-search-off"></i>没有找到匹配的教案或文件夹'
        : '<i class="ti ti-book-2"></i>当前文件夹暂无 Markdown / TXT 教案<br>可点上方「新建」或「更改文件夹位置」';
      box.appendChild(empty);
      return;
    }

    const frag = document.createDocumentFragment();
    const renderLevel = (list, depth) => {
      for (const n of list) {
        const row = document.createElement('div');
        row.style.paddingLeft = `${6 + depth * 14}px`;

        if (n.type === 'dir') {
          const isOpen = !!n._forceOpen || !!(expandedDirs && expandedDirs.has(n.relPath));
          row.className = 'ls-row dir' + (isOpen ? ' open' : '');
          row.dataset.dir = n.relPath;
          row.innerHTML = `<span class="ls-caret"><i class="ti ti-chevron-right"></i></span><i class="ti ${isOpen ? 'ti-folder-open' : 'ti-folder'} ls-ico"></i><span class="ls-name"></span><span class="ls-count">${n.noteCount || 0}</span><span class="ls-row-acts"><button type="button" class="ls-act-btn ls-add-in" title="在此文件夹新建教案"><i class="ti ti-plus"></i></button><button type="button" class="ls-act-btn ls-reveal-in" title="在访达中打开文件夹"><i class="ti ti-folder-open"></i></button></span>`;
          row.querySelector('.ls-name').textContent = n.name;
          row.onclick = (e) => {
            if (e.target.closest('.ls-act-btn')) return;
            if (!expandedDirs) expandedDirs = new Set();
            if (expandedDirs.has(n.relPath)) expandedDirs.delete(n.relPath);
            else expandedDirs.add(n.relPath);
            saveExpandedDirs();
            renderTree();
          };
          row.querySelector('.ls-add-in').onclick = (e) => {
            e.stopPropagation();
            createLessonIn(n.relPath);
          };
          row.querySelector('.ls-reveal-in').onclick = (e) => {
            e.stopPropagation();
            rpc('lesson:reveal', { relPath: n.relPath });
          };
          frag.appendChild(row);
          if (isOpen && n.children && n.children.length) {
            renderLevel(n.children, depth + 1);
          }
        } else {
          const isCur = !!(openLesson && openLesson.relPath === n.relPath);
          row.className = 'ls-row file' + (isCur ? ' active' : '');
          row.dataset.rel = n.relPath;
          if (renamingRelPath === n.relPath) {
            row.innerHTML = `<span class="ls-caret"></span><i class="ti ti-file-text ls-ico"></i><input class="ls-rename-input" type="text">`;
            const inp = row.querySelector('.ls-rename-input');
            inp.value = n.title;
            let finished = false;
            const done = async (ok) => {
              if (finished) return;
              finished = true;
              const nextTitle = inp.value.trim();
              renamingRelPath = '';
              if (ok && nextTitle && nextTitle !== n.title) {
                const res = await rpc('lesson:rename', { relPath: n.relPath, newTitle: nextTitle });
                if (res && res.ok) {
                  notifyToast('已重命名教案', 1200);
                  await refreshTree();
                  return;
                }
                notifyToast((res && res.error) || '重命名失败', 1800);
              }
              renderTree();
            };
            inp.addEventListener('keydown', (e) => {
              e.stopPropagation();
              if (e.key === 'Enter') { e.preventDefault(); done(true); }
              else if (e.key === 'Escape') { e.preventDefault(); done(false); }
            });
            inp.addEventListener('blur', () => done(true));
            setTimeout(() => { inp.focus(); inp.select(); }, 0);
          } else {
            row.innerHTML = `<span class="ls-caret"></span><i class="ti ti-file-text ls-ico"></i><span class="ls-name"></span><span class="ls-row-acts"><button type="button" class="ls-act-btn ls-rn" title="重命名"><i class="ti ti-pencil"></i></button><button type="button" class="ls-act-btn ls-rv" title="在访达中显示"><i class="ti ti-folder-open"></i></button></span>`;
            row.querySelector('.ls-name').textContent = n.title;
            row.onclick = (e) => {
              if (e.target.closest('.ls-act-btn')) return;
              openFile(n.relPath);
            };
            row.querySelector('.ls-rn').onclick = (e) => {
              e.stopPropagation();
              renamingRelPath = n.relPath;
              renderTree();
            };
            row.querySelector('.ls-rv').onclick = (e) => {
              e.stopPropagation();
              rpc('lesson:reveal', { relPath: n.relPath });
            };
          }
          frag.appendChild(row);
        }
      }
    };
    renderLevel(nodes, 0);
    box.appendChild(frag);
  }

  async function refreshTree() {
    const res = await rpc('lesson:tree');
    if (!res || !res.ok || !res.data) {
      notifyToast((res && res.error) || '读取教案目录失败', 1800);
      return false;
    }
    loadedOnce = true;
    rootInfo = {
      dir: res.data.dir || '',
      shortName: res.data.shortName || 'Notes',
      isCustomDir: !!res.data.isCustomDir,
    };
    treeData = Array.isArray(res.data.tree) ? res.data.tree : [];
    // 首次打开无历史展开记录时，默认展开 100-Gemini（如存在）或第一个目录，方便直达教案
    if (expandedDirs === null) {
      expandedDirs = new Set();
      const preferred = treeData.find((n) => n.type === 'dir' && /gemini|教案|逐字稿/i.test(n.name));
      if (preferred) expandedDirs.add(preferred.relPath);
      saveExpandedDirs();
    }
    updateDirHeader();
    renderTree();
    return true;
  }

  function syncDirtyUI() {
    const dot = $('#ls-dirty-dot');
    if (dot) dot.hidden = !dirty;
    const saveBtn = $('#btn-ls-save');
    if (saveBtn) {
      saveBtn.hidden = !editMode;
      saveBtn.classList.toggle('clean', !dirty);
      const span = saveBtn.querySelector('span');
      if (span) span.textContent = saving ? '保存中…' : (dirty ? '保存' : '已保存');
    }
  }

  function renderToc() {
    const pop = $('#ls-toc-pop');
    const btn = $('#btn-ls-toc');
    if (!pop) return;
    if (btn) btn.disabled = !currentHeadings.length;
    if (!tocOpen || !currentHeadings.length) {
      pop.hidden = true;
      return;
    }
    pop.innerHTML = '';
    for (const h of currentHeadings) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ls-toc-item lv' + Math.min(4, h.level);
      b.textContent = h.text;
      b.onclick = () => {
        tocOpen = false;
        pop.hidden = true;
        if (editMode) setEditMode(false);
        const el = document.getElementById(h.id);
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      };
      pop.appendChild(b);
    }
    pop.hidden = false;
  }

  function fmtBackupTime(ts) {
    if (!ts) return '';
    const d = new Date(ts);
    const pad = (n) => String(n).padStart(2, '0');
    return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  }

  function syncLockUI() {
    const lockBtn = $('#btn-ls-lock');
    if (lockBtn) {
      lockBtn.classList.toggle('locked', readonlyLock);
      lockBtn.innerHTML = readonlyLock ? '<i class="ti ti-lock"></i>' : '<i class="ti ti-lock-open"></i>';
      lockBtn.dataset.tip = readonlyLock
        ? '只读防误改已锁定（点击解锁后可编辑）'
        : '点击开启只读防误改锁（上课提词防手滑改坏原稿）';
    }
    const modeBtn = $('#btn-ls-mode');
    if (modeBtn) modeBtn.disabled = !!(readonlyLock && !editMode);
    const prev = $('#ls-preview');
    if (prev) {
      prev.querySelectorAll('input[type="checkbox"][data-line]').forEach((cb) => {
        cb.disabled = readonlyLock;
      });
    }
  }

  function syncConflictUI() {
    const bar = $('#ls-conflict-bar');
    if (bar) bar.hidden = !conflictState;
  }

  async function renderHistoryPop() {
    const pop = $('#ls-history-pop');
    if (!pop) return;
    if (!historyOpen || !openLesson) {
      pop.hidden = true;
      return;
    }
    pop.innerHTML = '<div class="ls-his-head"><span>历史留底快照</span><button type="button" class="vid-dir-btn ls-his-open-dir" title="在访达中打开备份文件夹"><i class="ti ti-folder-open"></i></button></div><div class="ls-his-list"><div class="ls-his-empty">正在读取快照…</div></div>';
    pop.hidden = false;
    pop.querySelector('.ls-his-open-dir').onclick = () => rpc('lesson:openBackupsDir', { relPath: openLesson.relPath });
    const res = await rpc('lesson:backups', { relPath: openLesson.relPath });
    if (!historyOpen || !openLesson) return;
    const listEl = pop.querySelector('.ls-his-list');
    if (!listEl) return;
    const items = (res && res.ok && res.data && Array.isArray(res.data.items)) ? res.data.items : [];
    if (!items.length) {
      listEl.innerHTML = '<div class="ls-his-empty">暂无历史快照<br>每次在本软件修改保存前，会自动留底原稿</div>';
      return;
    }
    listEl.innerHTML = '';
    for (const item of items) {
      const card = document.createElement('div');
      card.className = 'ls-his-item';
      card.innerHTML = `<div class="ls-his-row"><span class="ls-his-time">${escHtml(fmtBackupTime(item.savedAt))}</span><span class="ls-his-tag">${escHtml(item.reason || '自动留底')}</span><button type="button" class="ls-his-restore">恢复</button></div><div class="ls-his-preview"></div>`;
      card.querySelector('.ls-his-preview').textContent = item.preview || '（空白内容）';
      card.querySelector('.ls-his-restore').onclick = async () => {
        if (!openLesson) return;
        const r = await rpc('lesson:restoreBackup', { relPath: openLesson.relPath, backupId: item.id });
        if (r && r.ok && r.data) {
          openLesson = r.data;
          dirty = false;
          conflictState = null;
          historyOpen = false;
          pop.hidden = true;
          syncConflictUI();
          syncDetailModeUI();
          notifyToast('已恢复该历史版本（当前稿已自动留底）', 1800);
        } else {
          notifyToast((r && r.error) || '恢复失败', 1800);
        }
      };
      listEl.appendChild(card);
    }
  }

  function renderPreview() {
    const prev = $('#ls-preview');
    if (!prev || !openLesson) return;
    const { html, headings } = renderMarkdown(openLesson.content || '');
    currentHeadings = headings;
    prev.innerHTML = html || '<div class="ls-empty"><i class="ti ti-notes"></i>空白教案，点击右上角「编辑」开始撰写</div>';
    applyFontSize(fontSize, false);
    renderToc();
    syncLockUI();
  }

  function syncDetailModeUI() {
    const dv = $('#ls-detail-view');
    const prev = $('#ls-preview');
    const ed = $('#ls-editor');
    const modeBtn = $('#btn-ls-mode');
    if (dv) dv.classList.toggle('is-editing', editMode);
    if (prev) prev.hidden = editMode;
    if (ed) ed.hidden = !editMode;
    if (modeBtn) {
      modeBtn.classList.toggle('editing', editMode);
      modeBtn.innerHTML = editMode
        ? '<i class="ti ti-eye"></i><span>预览</span>'
        : '<i class="ti ti-edit"></i><span>编辑</span>';
    }
    syncDirtyUI();
    syncLockUI();
    syncConflictUI();
    if (editMode && ed) {
      ed.value = openLesson ? (openLesson.content || '') : '';
      applyFontSize(fontSize, false);
      ed.focus();
    } else {
      renderPreview();
    }
  }

  async function saveCurrent({ silent = false, force = false, reason = '' } = {}) {
    if (!openLesson || (!dirty && !force) || saving) return true;
    const ed = $('#ls-editor');
    const nextContent = editMode && ed ? ed.value : openLesson.content;
    saving = true;
    syncDirtyUI();
    const res = await rpc('lesson:write', {
      relPath: openLesson.relPath,
      content: nextContent,
      expectedMtimeMs: openLesson.mtimeMs || 0,
      force: !!force,
      reason,
    });
    saving = false;
    if (res && res.ok && res.data && res.data.conflict) {
      conflictState = {
        diskMtimeMs: res.data.diskMtimeMs,
        diskContent: res.data.diskContent,
        pendingContent: nextContent,
      };
      syncDirtyUI();
      syncConflictUI();
      notifyToast('检测到 Obsidian 已更新此教案，请选择处理方式', 2200);
      return false;
    }
    if (res && res.ok && res.data) {
      openLesson.content = nextContent;
      if (res.data.mtimeMs) openLesson.mtimeMs = res.data.mtimeMs;
      dirty = false;
      conflictState = null;
      syncDirtyUI();
      syncConflictUI();
      if (!silent) notifyToast(res.data.backupId ? '教案已保存（原稿已自动留底）' : '教案已保存', 1400);
      return true;
    }
    syncDirtyUI();
    notifyToast((res && res.error) || '保存失败', 1800);
    return false;
  }

  async function setEditMode(next) {
    const target = !!next;
    if (editMode === target) return;
    if (target && readonlyLock) {
      notifyToast('已开启只读防误改锁，请先点小锁图标解锁', 1600);
      return;
    }
    tocOpen = false;
    historyOpen = false;
    renderToc();
    renderHistoryPop();
    if (!target && dirty) {
      const ok = await saveCurrent({ silent: false });
      if (!ok) return; // 出现冲突时停在编辑页让用户决定，绝不悄悄丢稿
    }
    editMode = target;
    syncDetailModeUI();
  }

  function showDetailView() {
    const lv = $('#ls-list-view');
    const dv = $('#ls-detail-view');
    if (lv) lv.hidden = true;
    if (dv) dv.hidden = false;
  }

  async function showListView({ skipSave = false } = {}) {
    tocOpen = false;
    historyOpen = false;
    renderToc();
    renderHistoryPop();
    if (!skipSave && openLesson && dirty) {
      const ok = await saveCurrent({ silent: false });
      if (!ok) return; // 发生冲突时拦截离开，让用户先处理冲突
    }
    editMode = false;
    dirty = false;
    conflictState = null;
    syncConflictUI();
    const lv = $('#ls-list-view');
    const dv = $('#ls-detail-view');
    if (dv) dv.hidden = true;
    if (lv) lv.hidden = false;
    openLesson = null;
    try { localStorage.removeItem(LS_LAST_PATH_KEY); } catch { /* 忽略 */ }
    renderTree();
  }

  async function openFile(relPath, { startEdit = false } = {}) {
    if (!relPath) return false;
    if (openLesson && dirty) {
      const ok = await saveCurrent({ silent: true });
      if (!ok) return false;
    }
    const res = await rpc('lesson:read', { relPath });
    if (!res || !res.ok || !res.data) {
      notifyToast((res && res.error) || '打开教案失败', 1800);
      return false;
    }
    openLesson = res.data;
    dirty = false;
    conflictState = null;
    editMode = !!startEdit && !readonlyLock;
    tocOpen = false;
    historyOpen = false;

    const titleEl = $('#ls-detail-title');
    const subEl = $('#ls-detail-sub');
    if (titleEl) {
      titleEl.textContent = openLesson.title || openLesson.name;
      titleEl.dataset.tip = openLesson.relPath;
    }
    if (subEl) subEl.textContent = openLesson.folder || rootInfo.shortName || '根目录';

    showDetailView();
    syncDetailModeUI();
    const prev = $('#ls-preview');
    if (prev) prev.scrollTop = 0;
    try { localStorage.setItem(LS_LAST_PATH_KEY, openLesson.relPath); } catch { /* 忽略 */ }
    return true;
  }

  async function createLessonIn(folderRel) {
    const res = await rpc('lesson:create', { folderRel: folderRel || '' });
    if (!res || !res.ok || !res.data) {
      notifyToast((res && res.error) || '新建教案失败', 1800);
      return;
    }
    if (folderRel) {
      if (!expandedDirs) expandedDirs = new Set();
      expandedDirs.add(folderRel);
      saveExpandedDirs();
    }
    await refreshTree();
    await openFile(res.data.relPath, { startEdit: true });
    notifyToast(`已新建：${res.data.title}`, 1400);
  }

  function scrollToHeadingByKey(targetKey) {
    const want = normalizeHeadingKey(targetKey);
    const hit = currentHeadings.find((h) => h.key === want) || currentHeadings.find((h) => h.key.includes(want));
    if (!hit) return false;
    const el = document.getElementById(hit.id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return true;
    }
    return false;
  }

  function bindEvents() {
    $('#btn-ls-refresh')?.addEventListener('click', () => refreshTree());
    $('#btn-ls-new')?.addEventListener('click', () => createLessonIn(''));
    $('#btn-ls-fold-all')?.addEventListener('click', () => {
      const allDirs = collectAllDirPaths(treeData);
      if (!expandedDirs) expandedDirs = new Set();
      if (expandedDirs.size > 0) {
        expandedDirs.clear();
        notifyToast('已收起全部文件夹', 900);
      } else {
        allDirs.forEach((d) => expandedDirs.add(d));
        notifyToast('已展开全部文件夹', 900);
      }
      saveExpandedDirs();
      renderTree();
    });
    $('#btn-ls-dir')?.addEventListener('click', async () => {
      const res = await rpc('lesson:chooseDir');
      if (res && res.ok && res.data && !res.data.canceled) {
        rootInfo = { dir: res.data.dir, shortName: res.data.shortName, isCustomDir: !!res.data.isCustomDir };
        treeData = Array.isArray(res.data.tree) ? res.data.tree : [];
        expandedDirs = new Set();
        saveExpandedDirs();
        updateDirHeader();
        await showListView({ skipSave: true });
        notifyToast(`已切换教案目录：${rootInfo.shortName}`, 1500);
      }
    });
    $('#btn-ls-open')?.addEventListener('click', () => rpc('lesson:reveal', {}));
    $('#btn-ls-reset')?.addEventListener('click', async () => {
      const res = await rpc('lesson:resetDir');
      if (res && res.ok && res.data) {
        rootInfo = { dir: res.data.dir, shortName: res.data.shortName, isCustomDir: !!res.data.isCustomDir };
        treeData = Array.isArray(res.data.tree) ? res.data.tree : [];
        expandedDirs = null;
        try { localStorage.removeItem(LS_EXPAND_KEY); } catch { /* 忽略 */ }
        await refreshTree();
        await showListView({ skipSave: true });
        notifyToast(`已恢复默认目录：${rootInfo.shortName}`, 1500);
      }
    });

    const searchInp = $('#ls-search');
    const clearBtn = $('#btn-ls-search-clear');
    if (searchInp) {
      searchInp.addEventListener('input', () => {
        searchQuery = searchInp.value || '';
        if (clearBtn) clearBtn.hidden = !searchQuery;
        renderTree();
      });
      searchInp.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && searchQuery) {
          e.preventDefault();
          e.stopPropagation();
          searchQuery = '';
          searchInp.value = '';
          if (clearBtn) clearBtn.hidden = true;
          renderTree();
        }
      });
    }
    if (clearBtn) {
      clearBtn.addEventListener('click', () => {
        searchQuery = '';
        if (searchInp) { searchInp.value = ''; searchInp.focus(); }
        clearBtn.hidden = true;
        renderTree();
      });
    }

    // 详情页按钮
    $('#btn-ls-back')?.addEventListener('click', () => showListView());
    $('#btn-ls-fs-dec')?.addEventListener('click', () => applyFontSize(fontSize - 1, true));
    $('#btn-ls-fs-inc')?.addEventListener('click', () => applyFontSize(fontSize + 1, true));
    $('#ls-fs-val')?.addEventListener('click', () => applyFontSize(16, true));
    $('#btn-ls-lock')?.addEventListener('click', async () => {
      if (!readonlyLock && editMode && dirty) {
        const ok = await saveCurrent({ silent: false });
        if (!ok) return;
      }
      readonlyLock = !readonlyLock;
      try { localStorage.setItem(LS_LOCK_KEY, readonlyLock ? '1' : '0'); } catch { /* 忽略 */ }
      if (readonlyLock && editMode) {
        editMode = false;
      }
      syncDetailModeUI();
      notifyToast(readonlyLock ? '已锁定只读，放心上课提词' : '已解锁，可编辑修改教案', 1300);
    });
    $('#btn-ls-mode')?.addEventListener('click', () => setEditMode(!editMode));
    $('#btn-ls-save')?.addEventListener('click', () => saveCurrent({ silent: false }));
    $('#btn-ls-toc')?.addEventListener('click', (e) => {
      e.stopPropagation();
      historyOpen = false;
      renderHistoryPop();
      tocOpen = !tocOpen;
      renderToc();
    });
    $('#btn-ls-history')?.addEventListener('click', (e) => {
      e.stopPropagation();
      tocOpen = false;
      renderToc();
      historyOpen = !historyOpen;
      renderHistoryPop();
    });
    $('#btn-ls-cf-load')?.addEventListener('click', async () => {
      if (!openLesson || !conflictState) return;
      await rpc('lesson:saveDraftBackup', {
        relPath: openLesson.relPath,
        content: conflictState.pendingContent,
        reason: '冲突保留草稿',
      });
      conflictState = null;
      dirty = false;
      await openFile(openLesson.relPath, { startEdit: false });
      notifyToast('已加载 Obsidian 最新版（你的草稿已留底）', 1800);
    });
    $('#btn-ls-cf-force')?.addEventListener('click', async () => {
      if (!openLesson || !conflictState) return;
      await saveCurrent({ silent: false, force: true, reason: '冲突覆盖前原稿' });
    });
    $('#btn-ls-cf-cancel')?.addEventListener('click', () => {
      conflictState = null;
      syncConflictUI();
    });
    $('#btn-ls-reload')?.addEventListener('click', async () => {
      if (!openLesson) return;
      if (dirty) {
        const ok = await saveCurrent({ silent: true });
        if (!ok) return;
      }
      await openFile(openLesson.relPath, { startEdit: editMode });
      notifyToast('已刷新教案内容', 1000);
    });
    $('#btn-ls-reveal')?.addEventListener('click', () => {
      if (openLesson) rpc('lesson:reveal', { relPath: openLesson.relPath });
    });

    // 编辑器输入与 Tab 缩进
    const ed = $('#ls-editor');
    if (ed) {
      ed.addEventListener('input', () => {
        if (!openLesson) return;
        dirty = ed.value !== openLesson.content;
        syncDirtyUI();
      });
      ed.addEventListener('keydown', (e) => {
        if (e.key === 'Tab') {
          e.preventDefault();
          const start = ed.selectionStart;
          const end = ed.selectionEnd;
          ed.value = ed.value.slice(0, start) + '  ' + ed.value.slice(end);
          ed.selectionStart = ed.selectionEnd = start + 2;
          dirty = ed.value !== (openLesson ? openLesson.content : '');
          syncDirtyUI();
        }
      });
    }

    // 预览区交互：任务清单勾选直接保存 + Obsidian [[#标题]]/[[笔记名]] 跳转
    const prev = $('#ls-preview');
    if (prev) {
      prev.addEventListener('change', async (e) => {
        const cb = e.target && e.target.closest ? e.target.closest('input[type="checkbox"][data-line]') : null;
        if (!cb || !openLesson) return;
        if (readonlyLock) {
          cb.checked = !cb.checked;
          notifyToast('已开启只读锁，无法修改任务状态', 1300);
          return;
        }
        const lineIdx = Number(cb.dataset.line);
        const lines = String(openLesson.content || '').replace(/\r\n/g, '\n').split('\n');
        if (!Number.isInteger(lineIdx) || lineIdx < 0 || lineIdx >= lines.length) return;
        lines[lineIdx] = lines[lineIdx].replace(/^(\s*[-*+]\s+\[)( |x|X)(\])/, (_m, p1, _mark, p3) => `${p1}${cb.checked ? 'x' : ' '}${p3}`);
        const prevContent = openLesson.content;
        openLesson.content = lines.join('\n');
        dirty = true;
        const ok = await saveCurrent({ silent: true, reason: '勾选任务前自动留底' });
        if (!ok) {
          openLesson.content = prevContent;
          dirty = false;
        }
        renderPreview();
      });

      prev.addEventListener('click', async (e) => {
        const a = e.target && e.target.closest ? e.target.closest('a.ls-wikilink') : null;
        if (!a) return;
        e.preventDefault();
        const wiki = a.dataset.wiki;
        if (wiki) {
          if (wiki.startsWith('#')) {
            if (!scrollToHeadingByKey(wiki.slice(1))) notifyToast('未找到对应标题', 1100);
            return;
          }
          const [notePart, headingPart] = wiki.split('#');
          const found = findNodeByName(treeData, notePart);
          if (found) {
            await openFile(found.relPath);
            if (headingPart) setTimeout(() => scrollToHeadingByKey(headingPart), 30);
          } else {
            notifyToast(`未找到笔记：${notePart}`, 1400);
          }
          return;
        }
        const filelink = a.dataset.filelink;
        if (filelink && !/^https?:\/\//i.test(filelink)) {
          const clean = decodeURIComponent(filelink).replace(/^file:\/\//i, '');
          const base = clean.split('#')[0].split('/').pop().replace(/\.md$/i, '');
          const found = findNodeByName(treeData, base);
          if (found) await openFile(found.relPath);
        }
      });
    }

    document.addEventListener('pointerdown', (e) => {
      if (tocOpen && !e.target.closest('#ls-toc-pop') && !e.target.closest('#btn-ls-toc')) {
        tocOpen = false;
        renderToc();
      }
      if (historyOpen && !e.target.closest('#ls-history-pop') && !e.target.closest('#btn-ls-history')) {
        historyOpen = false;
        renderHistoryPop();
      }
    }, true);
  }

  function handleKeydown(e) {
    if (renamingRelPath) return false;
    const mod = e.metaKey || e.ctrlKey;
    if (openLesson) {
      if (mod && (e.key === '=' || e.key === '+')) {
        e.preventDefault();
        e.stopImmediatePropagation();
        applyFontSize(fontSize + 1, true);
        return true;
      }
      if (mod && e.key === '-') {
        e.preventDefault();
        e.stopImmediatePropagation();
        applyFontSize(fontSize - 1, true);
        return true;
      }
      if (mod && e.key === '0') {
        e.preventDefault();
        e.stopImmediatePropagation();
        applyFontSize(16, true);
        return true;
      }
      if (mod && e.key.toLowerCase() === 's') {
        e.preventDefault();
        e.stopImmediatePropagation();
        saveCurrent({ silent: false });
        return true;
      }
      if (mod && e.key.toLowerCase() === 'e') {
        e.preventDefault();
        e.stopImmediatePropagation();
        setEditMode(!editMode);
        return true;
      }
      if (e.key === 'Escape' && !e.isComposing) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (historyOpen) {
          historyOpen = false;
          renderHistoryPop();
        } else if (tocOpen) {
          tocOpen = false;
          renderToc();
        } else if (conflictState) {
          conflictState = null;
          syncConflictUI();
        } else if (editMode) {
          setEditMode(false);
        } else {
          showListView();
        }
        return true;
      }
    }
    return false;
  }

  function init({ toast } = {}) {
    if (typeof toast === 'function') notifyToast = toast;
    applyFontSize(fontSize, false);
    bindEvents();
  }

  async function onActivate() {
    if (!loadedOnce) {
      await refreshTree();
    } else if (!openLesson) {
      refreshTree();
    }
  }

  window.LessonPane = {
    init,
    onActivate,
    refreshTree,
    openFile,
    showListView,
    setEditMode,
    saveCurrent,
    applyFontSize,
    handleKeydown,
    isDetailOpen: () => !!openLesson,
    isEditing: () => !!(openLesson && editMode),
    isRenaming: () => !!renamingRelPath,
    getDebugState: () => ({
      rootInfo,
      treeCount: treeData.length,
      openRelPath: openLesson ? openLesson.relPath : '',
      editMode,
      dirty,
      readonlyLock,
      hasConflict: !!conflictState,
      historyOpen,
      fontSize,
      listHidden: !!$('#ls-list-view')?.hidden,
      detailHidden: !!$('#ls-detail-view')?.hidden,
    }),
  };
})();
