/* 题本：每次上课手动粘贴一题或整套题；支持 Markdown 自动识别渲染，字号可调，一键清空。
   内容保留到主动清空，避免软件意外重启时丢题；界面按钮只用图标。 */
(function () {
  const SIZES = [12, 14, 16, 18, 20, 22, 24, 28, 32, 36, 42, 48, 56];
  const saved = (window.Store && window.Store.pref('questions')) || {};
  const cfg = { text: typeof saved.text === 'string' ? saved.text : '', size: SIZES.includes(saved.size) ? saved.size : 28 };
  const persist = () => { if (window.Store) window.Store.pref('questions', cfg); };

  /* ---------- 轻量零依赖 Markdown 渲染器（兼容中文标点紧贴加粗与 Obsidian 语法） ---------- */
  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function renderInline(raw) {
    let s = escapeHtml(raw);
    const tokens = [];
    const hold = (html) => {
      const idx = tokens.length;
      tokens.push(html);
      return `\u0000${idx}\u0000`;
    };

    // 1) 行内代码优先保护，避免内部星号/下划线被误解析
    s = s.replace(/`([^`\n]+)`/g, (_m, code) => hold(`<code class="qb-code">${code}</code>`));

    // 2) 反斜杠转义符号（\* \# \_ \~ 等）还原为纯字符
    s = s.replace(/\\([\\`*_{}\[\]()#+\-.!~=|<>])/g, (_m, ch) => hold(ch));

    // 3) 图片与链接（仅保留可读文字，去除 Markdown 语法括号与路径）
    s = s.replace(/!\[([^\]]*)\]\([^)\n]+\)/g, (_m, alt) => hold(alt ? `<span class="qb-link">${alt}</span>` : ''));
    s = s.replace(/\[([^\]]+)\]\([^)\n]+\)/g, (_m, label) => hold(`<span class="qb-link">${renderInline(label)}</span>`));
    // Obsidian 双链 [[目标|别名]] / [[目标]]
    s = s.replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, (_m, _t, alias) => hold(`<span class="qb-link">${alias}</span>`));
    s = s.replace(/\[\[([^\]]+)\]\]/g, (_m, target) => hold(`<span class="qb-link">${target}</span>`));

    // 4) 粗斜体 / 加粗 / 斜体 / 删除线 / Obsidian 高亮
    s = s.replace(/\*\*\*([^\n*]+?)\*\*\*/g, '<strong><em>$1</em></strong>');
    s = s.replace(/___([^\n_]+?)___/g, '<strong><em>$1</em></strong>');
    s = s.replace(/\*\*([^\n]+?)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/__([^\n]+?)__/g, '<strong>$1</strong>');
    s = s.replace(/==([^\n=]+?)==/g, '<mark class="qb-mark-hl">$1</mark>');
    s = s.replace(/~~([^\n~]+?)~~/g, '<del>$1</del>');
    // 单星号斜体：要求起止星号紧贴非空白字符，避免误伤 "3 * 5" 等算式
    s = s.replace(/(^|[^\w*])\*([^\s*](?:[^\n*]*?[^\s*])?)\*(?!\*)/g, '$1<em>$2</em>');
    // 单下划线斜体：前后不能为字母数字，避免误伤 snake_case 变量名
    s = s.replace(/(^|[^\w_])_([^\s_](?:[^\n_]*?[^\s_])?)_(?![\w_])/g, '$1<em>$2</em>');

    return s.replace(/\u0000(\d+)\u0000/g, (_m, i) => tokens[Number(i)] || '');
  }

  function isTableSep(line) {
    return /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(line);
  }
  function splitTableRow(line) {
    const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
    return trimmed.split('|').map((c) => c.trim());
  }

  function renderMarkdownToHtml(input) {
    let src = String(input || '').replace(/\r\n?/g, '\n');
    // 若误粘入整篇 Obsidian 笔记开头的 YAML frontmatter，自动剥离不外露
    src = src.replace(/^---\n(?:[^\n]*:[^\n]*\n)+---\n*/, '');
    if (!src.trim()) return '';

    const lines = src.split('\n');
    const out = [];
    let i = 0;

    const isBlockStart = (line, nextLine) => {
      if (!line.trim()) return true;
      if (/^\s*(?:```|~~~)/.test(line)) return true;
      if (/^\s*#{1,6}\s+/.test(line)) return true;
      if (/^\s*(?:[-*_]\s*){3,}$/.test(line)) return true;
      if (/^\s*>\s?/.test(line)) return true;
      if (/^\s*[-*+]\s+/.test(line)) return true;
      if (/^\s*\d+\.\s+/.test(line)) return true;
      if (line.includes('|') && typeof nextLine === 'string' && isTableSep(nextLine)) return true;
      return false;
    };

    while (i < lines.length) {
      const line = lines[i];

      if (!line.trim()) {
        i += 1;
        continue;
      }

      // 围栏代码块
      const fence = line.match(/^\s*(```|~~~)/);
      if (fence) {
        const mark = fence[1];
        const codeLines = [];
        i += 1;
        while (i < lines.length && !new RegExp(`^\\s*${mark}\\s*$`).test(lines[i])) {
          codeLines.push(lines[i]);
          i += 1;
        }
        if (i < lines.length) i += 1;
        out.push(`<pre class="qb-pre"><code>${escapeHtml(codeLines.join('\n'))}</code></pre>`);
        continue;
      }

      // 标题（# ~ ######）
      const h = line.match(/^\s*(#{1,6})\s+(.*?)(?:\s+#+\s*)?$/);
      if (h) {
        const lvl = h[1].length;
        out.push(`<h${lvl} class="qb-h qb-h${lvl}">${renderInline(h[2])}</h${lvl}>`);
        i += 1;
        continue;
      }

      // 分割线
      if (/^\s*(?:[-*_]\s*){3,}$/.test(line)) {
        out.push('<hr class="qb-hr">');
        i += 1;
        continue;
      }

      // 表格
      if (line.includes('|') && i + 1 < lines.length && isTableSep(lines[i + 1])) {
        const headers = splitTableRow(line);
        i += 2;
        const rows = [];
        while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
          rows.push(splitTableRow(lines[i]));
          i += 1;
        }
        const thead = `<thead><tr>${headers.map((c) => `<th>${renderInline(c)}</th>`).join('')}</tr></thead>`;
        const tbody = rows.length
          ? `<tbody>${rows.map((r) => `<tr>${headers.map((_h, idx) => `<td>${renderInline(r[idx] || '')}</td>`).join('')}</tr>`).join('')}</tbody>`
          : '';
        out.push(`<div class="qb-table-wrap"><table class="qb-table">${thead}${tbody}</table></div>`);
        continue;
      }

      // 引用块（兼容 Obsidian [!NOTE] / [!IMPORTANT] 等 Callout 语法）
      if (/^\s*>\s?/.test(line)) {
        const qLines = [];
        while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
          qLines.push(lines[i].replace(/^\s*>\s?/, ''));
          i += 1;
        }
        let calloutTitle = '';
        if (qLines.length) {
          const cm = qLines[0].match(/^\[!([A-Za-z0-9_-]+)\][+-]?\s*(.*)$/);
          if (cm) {
            calloutTitle = (cm[2] || '').trim();
            qLines.shift();
          }
        }
        const inner = renderMarkdownToHtml(qLines.join('\n'));
        const headHtml = calloutTitle ? `<div class="qb-quote-title">${renderInline(calloutTitle)}</div>` : '';
        out.push(`<blockquote class="qb-quote">${headHtml}${inner}</blockquote>`);
        continue;
      }

      // 无序列表（含任务清单 - [ ] / - [x]）
      if (/^\s*[-*+]\s+/.test(line)) {
        const items = [];
        while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
          const rawItem = lines[i].replace(/^\s*[-*+]\s+/, '');
          const task = rawItem.match(/^\[( |x|X)\]\s+(.*)$/);
          if (task) {
            const checked = task[1].toLowerCase() === 'x';
            items.push(`<li class="qb-task${checked ? ' done' : ''}"><i class="ti ${checked ? 'ti-checkbox' : 'ti-square'}"></i><span>${renderInline(task[2])}</span></li>`);
          } else {
            items.push(`<li>${renderInline(rawItem)}</li>`);
          }
          i += 1;
        }
        out.push(`<ul class="qb-ul">${items.join('')}</ul>`);
        continue;
      }

      // 有序列表
      const olFirst = line.match(/^\s*(\d+)\.\s+(.*)$/);
      if (olFirst) {
        const startNum = Math.max(1, parseInt(olFirst[1], 10) || 1);
        const items = [];
        while (i < lines.length) {
          const m = lines[i].match(/^\s*\d+\.\s+(.*)$/);
          if (!m) break;
          items.push(`<li>${renderInline(m[1])}</li>`);
          i += 1;
        }
        const startAttr = startNum > 1 ? ` start="${startNum}"` : '';
        out.push(`<ol class="qb-ol"${startAttr}>${items.join('')}</ol>`);
        continue;
      }

      // 普通段落（保留段内软换行）
      const para = [];
      while (i < lines.length && !isBlockStart(lines[i], lines[i + 1])) {
        para.push(renderInline(lines[i]));
        i += 1;
      }
      if (para.length) {
        out.push(`<p class="qb-p">${para.join('<br>')}</p>`);
      } else {
        out.push(`<p class="qb-p">${renderInline(line)}</p>`);
        i += 1;
      }
    }

    return out.join('');
  }

  /* ---------- DOM 结构：Markdown 渲染展示层 + 原位编辑输入层 ---------- */
  const root = document.createElement('div');
  root.className = 'qb';
  root.innerHTML = `
    <div class="qb-bar">
      <i class="ti ti-clipboard-text qb-mark"></i>
      <button class="qb-btn qb-sm" title="缩小"><i class="ti ti-minus"></i></button>
      <span class="qb-size"></span>
      <button class="qb-btn qb-lg" title="放大"><i class="ti ti-plus"></i></button>
      <button class="qb-btn qb-edit" title="编辑题目原文"><i class="ti ti-edit"></i></button>
      <button class="qb-btn qb-clear" title="清空"><i class="ti ti-trash"></i></button>
    </div>
    <div class="qb-stage">
      <div class="qb-view"></div>
      <textarea class="qb-text" data-nodrag placeholder="⌘V" spellcheck="false"></textarea>
    </div>`;

  const view = root.querySelector('.qb-view');
  const text = root.querySelector('.qb-text');
  const sizeLabel = root.querySelector('.qb-size');
  const editBtn = root.querySelector('.qb-edit');
  text.value = cfg.text;
  let saveTimer = 0;
  let firstShow = true;
  let editing = false;

  function renderView() {
    const raw = text.value || '';
    if (!raw.trim()) {
      view.innerHTML = '<div class="qb-placeholder">⌘V</div>';
      view.classList.add('empty');
    } else {
      view.innerHTML = renderMarkdownToHtml(raw);
      view.classList.remove('empty');
    }
  }

  function setEditing(on, { focus = false } = {}) {
    const next = !!on;
    if (editing !== next) {
      const scroll = next ? view.scrollTop : text.scrollTop;
      editing = next;
      root.classList.toggle('editing', editing);
      editBtn.classList.toggle('on', editing);
      editBtn.title = editing ? '完成编辑（查看排版）' : '编辑题目原文';
      editBtn.querySelector('i').className = 'ti ' + (editing ? 'ti-eye' : 'ti-edit');
      if (!editing) {
        renderView();
        view.scrollTop = scroll;
      } else {
        text.scrollTop = scroll;
      }
    } else if (!editing) {
      renderView();
    }
    if (editing && focus) {
      text.focus();
    }
  }

  function applySize() {
    root.style.setProperty('--qsize', cfg.size + 'px');
    sizeLabel.textContent = cfg.size;
  }
  function step(delta) {
    const index = Math.max(0, SIZES.indexOf(cfg.size));
    cfg.size = SIZES[Math.max(0, Math.min(SIZES.length - 1, index + delta))];
    applySize();
    persist();
    if (editing) {
      text.focus();
      text.scrollLeft = 0;
    }
  }
  function saveText(immediate) {
    clearTimeout(saveTimer);
    if (immediate) {
      cfg.text = text.value;
      persist();
      renderView();
      return;
    }
    saveTimer = setTimeout(() => {
      cfg.text = text.value;
      persist();
      if (!editing) renderView();
    }, 180);
  }

  root.querySelector('.qb-sm').onclick = () => step(-1);
  root.querySelector('.qb-lg').onclick = () => step(1);
  editBtn.onclick = () => {
    if (editing) {
      saveText(true);
      setEditing(false);
      try { text.blur(); } catch {}
    } else {
      setEditing(true, { focus: true });
    }
  };
  root.querySelector('.qb-clear').onclick = () => {
    clearTimeout(saveTimer);
    text.value = '';
    cfg.text = '';
    persist();
    renderView();
    setEditing(false);
    try { text.blur(); } catch {}
  };

  // 浏览态整块内容区支持全域拖动定位（点击空题本或双击已有内容再切入原文编辑）
  view.addEventListener('click', () => {
    if (!text.value.trim()) setEditing(true, { focus: true });
  });
  view.addEventListener('dblclick', () => {
    setEditing(true, { focus: true });
  });

  text.addEventListener('focus', () => {
    if (!editing) setEditing(true);
  });
  text.addEventListener('blur', () => {
    saveText(true);
    setEditing(false);
  });
  text.addEventListener('input', () => saveText(false));
  // 在编辑态粘贴含 Markdown 的题目后，自动落盘并切回渲染排版视图，避免星号等符号外露
  text.addEventListener('paste', () => {
    setTimeout(() => {
      saveText(true);
      if (text.value.trim()) {
        setEditing(false);
        try { text.blur(); } catch {}
      }
    }, 0);
  });
  text.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !e.isComposing) return;
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      saveText(true);
      setEditing(false);
      try { text.blur(); } catch {}
      return;
    }
    if (window.App?.matchSidebarShortcut?.(e, true)) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    e.stopPropagation();
  });
  text.addEventListener('pointerdown', (e) => e.stopPropagation());
  window.addEventListener('beforeunload', () => { clearTimeout(saveTimer); cfg.text = text.value; persist(); });

  // 考场场景未聚焦输入框时直接按 ⌘V，在捕获阶段优先贴进题本并直接以 Markdown 排版呈现（不抢焦点、不外露星号、不被底层白板截走）
  document.addEventListener('paste', (e) => {
    if (!window.ExamScene?.isActive?.() || !window.Float?.isVisible?.('questions')) return;
    const ae = document.activeElement;
    if (ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.isContentEditable)) return;
    const pasted = e.clipboardData && e.clipboardData.getData('text/plain');
    if (!pasted) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    text.value = text.value ? (text.value + '\n' + pasted) : pasted;
    saveText(true);
    setEditing(false);
  }, true);

  applySize();
  renderView();
  window.Questions = {
    getText: () => text.value,
    setText: (val) => {
      text.value = String(val || '');
      saveText(true);
      setEditing(false);
    },
    renderMarkdown: renderMarkdownToHtml,
    isEditing: () => editing,
    setEditing,
  };
  window.Float.create('questions', {
    content: root, w: 460, h: 320, minW: 90, minH: 44, contain: true, edgeInset: 4, maxFull: true, edgeResize: true, layer: 10, cls: 'fp-questions',
    onShow: () => setTimeout(() => {
      renderView();
      setEditing(false);
      view.scrollLeft = 0;
      text.scrollLeft = 0;
      if (firstShow) { view.scrollTop = 0; text.scrollTop = 0; text.setSelectionRange(0, 0); firstShow = false; }
      // 仅独立打开空题本时自动聚焦；进入完整考场场景时不抢焦点，保持全部单键快捷键直通与纯净排版
      if (!window.ExamScene?.isActive?.() && !text.value.trim()) setEditing(true, { focus: true });
    }, 0),
    onHide: () => {
      if (editing) {
        saveText(true);
        setEditing(false);
      }
    },
  });
})();
