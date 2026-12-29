/* 笔记软件 核心：常量、排版、墨迹几何、共用渲染（编辑器和导出共用） */
(function () {
  const MM = 96 / 25.4;
  // 页面：A4 竖版，页边距按 WPS“普通”：上下 2.54cm，左右 3.18cm
  const PAGE = { w: 210 * MM, h: 297 * MM, mx: 31.8 * MM, my: 25.4 * MM };
  // 页边距预设（同 WPS）：普通、适中、窄
  const MARGINS = {
    normal: { name: '普通', x: 31.8, y: 25.4 },
    moderate: { name: '适中', x: 19.1, y: 25.4 },
    narrow: { name: '窄', x: 12.7, y: 12.7 },
  };
  function setMargin(key) {
    const m = MARGINS[key] || MARGINS.narrow;
    PAGE.mx = m.x * MM;
    PAGE.my = m.y * MM;
    PAGE.cw = PAGE.w - 2 * PAGE.mx;
    PAGE.ch = PAGE.h - 2 * PAGE.my;
    PAGE.margin = MARGINS[key] ? key : 'narrow';
  }
  setMargin('normal');

  const FONTS = {
    sans: { name: '思源黑体', css: "'Noto Sans SC'" },
    serif: { name: '思源宋体', css: "'Noto Serif SC'" },
    kai: { name: '霞鹜文楷', css: "'LXGW WenKai'" },
    smiley: { name: '得意黑', css: "'Smiley Sans'" },
    qingsong: { name: '清松手写体', css: "'Qingsong Shouxie'" },
    longcang: { name: '龙藏体', css: "'Long Cang'" },
    zhimang: { name: '志莽行书', css: "'Zhi Mang Xing'" },
  };
  const HAS_BOLD = { sans: 1, serif: 1, kai: 1 };
  // 我的字体：从软件字体库按需加载，只在本软件里用
  const customLoaded = {};
  let customLoader = null;
  function setCustomFonts(list, loader) {
    customLoader = loader;
    Object.keys(FONTS).forEach((k) => { if (FONTS[k].custom) delete FONTS[k]; });
    (list || []).forEach((f) => { FONTS['u:' + f.id] = { name: f.name, css: `'BJU-${f.id}'`, custom: f.id }; });
  }
  function loadCustomFont(key) {
    const f = FONTS[key];
    if (!f || !f.custom || !customLoader) return Promise.resolve();
    if (!customLoaded[key]) {
      customLoaded[key] = (async () => {
        const buf = await customLoader(f.custom);
        if (!buf) return;
        const ff = new FontFace('BJU-' + f.custom, buf);
        await ff.load();
        document.fonts.add(ff);
      })().catch(() => {});
    }
    return customLoaded[key];
  }
  const ROW_H = window.NoteSpacing.single;   // 行框高度 = 字号 × 1.4
  const ROW_GAP = 0.4; // 默认行间小距离 = 字号 × 0.4（批注带的起始高度）

  // 标准色预设（参照 Office 常用色与荧光笔色），固定色板不会被用户颜色槽覆盖
  // 用户指定的前 6 个荧光笔主色槽；第 7、8 档保留原来的荧光蓝、荧光紫
  const HL_COLORS = ['#FFFF00', '#FFA500', '#FF1493', '#21DED5', '#40E0CD', '#FFFACD', '#0099FF', '#9933FF'];
  const HL_STANDARD_COLORS = [
    '#FFFF00', '#FFA500', '#FF1493', '#21DED5', '#40E0CD', '#FFFACD', '#0099FF', '#9933FF', '#FF0000', '#0000FF',
    '#00B0F0', '#92D050', '#FFC000', '#7030A0', '#C00000', '#FF6600', '#00B050', '#0070C0', '#002060', '#000000',
  ];
  // 钢笔、批注、文字、镭射统一的 8 色顺序；黑色放第 7 档，和工具栏显示保持一致。
  const PEN_COLORS = ['#FF0000', '#0066FF', '#00A651', '#FF9900', '#9933FF', '#FF00FF', '#000000', '#808080'];
  const TOOL_STANDARD_COLORS = [
    ...PEN_COLORS, '#FFFF00', '#FFA500', '#FF1493', '#21DED5', '#40E0CD', '#FFFACD', '#00B0F0', '#92D050',
    '#FFC000', '#7030A0', '#C00000', '#0070C0',
  ];
  const HL_LEVELS = [1, 0.6, 0.35]; // 强度三档：浓、中、淡
  function hexA(c, a) {
    c = String(c).slice(0, 7);
    if (a == null || a >= 1) return c.toUpperCase();
    return (c + Math.round(a * 255).toString(16).padStart(2, '0')).toUpperCase();
  }
  const PEN_WIDTHS = [1.8, 3, 5];
  const HL_WIDTHS = [12, 18, 26];

  const NO_START = new Set(Array.from('，。、；：？！）》」』”’〉】〕…—～·%,.;:?!)]}>'));
  const NO_END = new Set(Array.from('（《「『“‘〈【〔([{<'));
  const isWordChar = (c) => /[A-Za-z0-9]/.test(c);

  function fontCss(font, size, bold) {
    return `${bold ? 700 : 400} ${size}px ${(FONTS[font] || FONTS.sans).css}, sans-serif`;
  }

  function uid() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }
  const r2 = (v) => Math.round(v * 100) / 100;

  // 字数：所有非空白字符各算 1 个（标点算，空格、全角空格、换行不算）
  function countChars(str) {
    const m = String(str || '').match(/\S/gu);
    return m ? m.length : 0;
  }

  let _mctx = null;
  function measureCtx() {
    if (!_mctx) _mctx = document.createElement('canvas').getContext('2d');
    return _mctx;
  }

  function normalizeText(t) {
    return String(t || '').replace(/\r\n?/g, '\n').replace(/\t/g, '  ').replace(/ /g, ' ');
  }

  async function ensureFont(font, size, text) {
    if (FONTS[font] && FONTS[font].custom) { await loadCustomFont(font); return; }
    if (!document.fonts || !document.fonts.load) return;
    const sample = text && text.length ? text : '字';
    try {
      await document.fonts.load(fontCss(font, size, false), sample);
      if (HAS_BOLD[font]) await document.fonts.load(fontCss(font, size, true), sample);
    } catch (e) { /* 忽略 */ }
  }

  /* ---------- 字符样式：一段文字里可以有不同字号、加粗、颜色 ----------
     编辑态存 runs：[{n, s, b, c}]（n 个字符同一样式），锁定后存 pal（样式表）+ cst（每个字用第几个样式） */
  function baseStyle(it) { return { s: it.size || 16, b: it.bold ? 1 : 0, c: it.color || null }; }
  function charStyles(it) {
    const n = Array.from(normalizeText(it.text)).length;
    const out = [];
    if (it.runs && it.runs.length) {
      for (const r of it.runs) for (let i = 0; i < r.n && out.length < n; i++) out.push({ h: r.h, f: r.f, s: r.s, b: r.b ? 1 : 0, c: r.c || null });
    }
    const last = out.length ? out[out.length - 1] : baseStyle(it);
    while (out.length < n) out.push(Object.assign({}, last));
    return out;
  }
  const sameStyle = (a, b) => a.h === b.h && a.f === b.f && a.s === b.s && (a.b ? 1 : 0) === (b.b ? 1 : 0) && (a.c || null) === (b.c || null);
  function stylesToRuns(arr) {
    const runs = [];
    for (const st of arr) {
      const l = runs[runs.length - 1];
      if (l && sameStyle(l, st)) l.n++;
      else runs.push({ n: 1, h: st.h, f: st.f, s: st.s, b: st.b ? 1 : 0, c: st.c || null });
    }
    return runs;
  }
  function lockedStyle(it, i) {
    if (it.pal && it.cst) return it.pal[it.cst[i]] || it.pal[0];
    return { s: it.size, b: it.bold ? 1 : 0, c: null };
  }
  function lineSize(it, k) {
    const L = it.lines[k];
    return (L && L.sz) || it.size;
  }

  /* 把文字排成固定的字块：每个字、标点、字母、数字各占一块
     返回 chars / xs / ws / lines（每行记下最大字号 sz），锁定时写进文档，之后不再变化 */
  function layoutChars(text, font, styles, width) {
    const chars = Array.from(normalizeText(text));
    const ctx = measureCtx();
    const cache = {};
    const ws = chars.map((c, i) => {
      if (c === '\n') return 0;
      const st = styles[i];
      const key = [st.h,st.f,st.s,st.b].join('|') + '|' + c;
      if (cache[key] == null) { ctx.font = fontCss(st.f || font, st.s, !!st.b); cache[key] = r2(ctx.measureText(c).width); }
      return cache[key];
    });
    const paras = [];
    let start = 0;
    for (let k = 0; k <= chars.length; k++) {
      if (k === chars.length || chars[k] === '\n') { paras.push([start, k]); start = k + 1; }
    }
    const lines = [];
    paras.forEach(([s, e], pi) => {
      if (s === e) { lines.push({ s, e, p: pi, last: true }); return; }
      let ls = s;
      while (ls < e) {
        let w = 0, k = ls;
        while (k < e && w + ws[k] <= width + 0.01) { w += ws[k]; k++; }
        if (k === ls) k = ls + 1;
        if (k < e) {
          while (k < e && chars[k] === ' ') k++;
          if (k < e) {
            if (isWordChar(chars[k]) && isWordChar(chars[k - 1])) {
              let b = k;
              while (b > ls && isWordChar(chars[b - 1])) b--;
              if (b > ls) k = b;
            }
            let guard = 0;
            while (k - 1 > ls && NO_START.has(chars[k]) && guard++ < 3) k--;
            while (k - 1 > ls && NO_END.has(chars[k - 1])) k--;
          }
        }
        lines.push({ s: ls, e: k, p: pi, last: k >= e });
        ls = k;
      }
    });
    const xs = new Array(chars.length).fill(0);
    for (const L of lines) {
      let sz = 0;
      for (let k = L.s; k < L.e; k++) sz = Math.max(sz, styles[k].s);
      if (!sz) sz = (styles[L.s] || styles[L.s - 1] || { s: 16 }).s;
      L.sz = sz;
      const cnt = L.e - L.s;
      let natural = 0;
      for (let k = L.s; k < L.e; k++) natural += ws[k];
      let extra = 0;
      if (!L.last && cnt > 1) {
        const slack = width - natural;
        if (slack > 0 && slack < sz * 4) extra = slack / (cnt - 1);
      }
      let x = 0;
      for (let k = L.s; k < L.e; k++) { xs[k] = r2(x); x += ws[k] + extra; }
    }
    return { chars, xs, ws, lines };
  }

  function lockBlockData(block) {
    const styles = charStyles(block);
    const d = layoutChars(block.text, block.font, styles, PAGE.cw);
    const pal = [], idx = {};
    block.cst = styles.map((st) => {
      const key = [st.h,st.f,st.s,st.b].join('|') + '|' + (st.c || '');
      if (idx[key] == null) { idx[key] = pal.length; pal.push({ h: st.h, f: st.f, s: st.s, b: st.b, c: st.c || null }); }
      return idx[key];
    });
    block.pal = pal.length ? pal : [baseStyle(block)];
    block.chars = d.chars;
    block.xs = d.xs;
    block.ws = d.ws;
    block.lines = d.lines;
    block.marks = block.marks || {};
    block.rowGaps = block.rowGaps || {};
    block.locked = true;
    return block;
  }

  function lsOf(block) {
    const size = block.size || 16;
    return window.NoteSpacing.height(block.ls,size) / size;
  }
  // 编辑器的行框上下均分留白，锁定后使用同一规则。保留原字符框，供批改命中检测。
  function leading(block,k) {
    if (block.grid || typeof block.ls !== 'object' || !block.ls) return 0;
    const size = lineSize(block,k);
    const height = window.NoteSpacing.height(block.ls,Math.max(block.size,size));
    return (height - size*ROW_H)/2;
  }

  /* ---------- 标注（⌘9）：字块下面的直线、波浪线、着重号 ----------
     marks[i].ln = 'line' | 'wave' | 'dot'，lc 颜色，lw 粗细档（0～2）。
     g：{ top, unit, yLine, yWave, yDot } 这一行的几何（普通文字按字号，格子纸按格子） */
  const ANNO_W = [0.065, 0.095, 0.13];
  const PUNCT_RE = /[\s，。、；：？！“”‘’（）《》〈〉【】〔〕…—～·,.;:?!'"()\[\]<>]/;
  function drawAnnoRuns(it, line, marks, layer, g) {
    let k = line.s;
    while (k < line.e) {
      const m = marks[k];
      if (!(m && m.ln)) { k++; continue; }
      let j = k;
      while (j + 1 < line.e && marks[j + 1] && marks[j + 1].ln === m.ln && marks[j + 1].lc === m.lc && (marks[j + 1].lw || 0) === (m.lw || 0)) j++;
      const c = m.lc || '#FF1E1E';
      const th = Math.max(1.5, g.unit * ANNO_W[m.lw || 0]);
      const x0 = PAGE.mx + it.xs[k] + g.inset, x1 = PAGE.mx + it.xs[j] + it.ws[j] - g.inset;
      if (m.ln === 'line') {
        const d = document.createElement('div');
        d.className = 'an';
        d.style.cssText = `position:absolute;left:${x0}px;width:${Math.max(2, x1 - x0)}px;top:${g.yLine - th / 2}px;height:${th}px;background:${c};border-radius:${th / 2}px`;
        layer.appendChild(d);
      } else if (m.ln === 'wave') {
        const amp = Math.max(1.6, g.unit * 0.085), wl = Math.max(6, g.unit * 0.42);
        const w = Math.max(4, x1 - x0), h = amp * 2 + th + 2;
        const n = Math.max(1, Math.round(w / (wl / 2)));
        const step = w / n;
        let dpath = `M0 ${h / 2}`;
        for (let q = 0; q < n; q++) dpath += ` Q${r2(step * q + step / 2)} ${r2(q % 2 ? h / 2 + amp * 2 : h / 2 - amp * 2)} ${r2(step * (q + 1))} ${r2(h / 2)}`;
        const svg = document.createElementNS(SVGNS, 'svg');
        svg.setAttribute('width', w); svg.setAttribute('height', h);
        svg.style.cssText = `position:absolute;left:${x0}px;top:${g.yWave - h / 2}px;overflow:visible`;
        const p = document.createElementNS(SVGNS, 'path');
        p.setAttribute('d', dpath); p.setAttribute('fill', 'none'); p.setAttribute('stroke', c);
        p.setAttribute('stroke-width', th); p.setAttribute('stroke-linecap', 'round'); p.setAttribute('stroke-linejoin', 'round');
        svg.appendChild(p);
        layer.appendChild(svg);
      } else if (m.ln === 'dot') {
        const dd = Math.max(2.6, g.unit * [0.13, 0.17, 0.22][m.lw || 0]);
        for (let q = k; q <= j; q++) {
          if (PUNCT_RE.test(it.chars[q] || ' ')) continue;
          const d = document.createElement('div');
          d.className = 'an';
          d.style.cssText = `position:absolute;left:${PAGE.mx + it.xs[q] + it.ws[q] / 2 - dd / 2}px;top:${g.yDot - dd / 2}px;width:${dd}px;height:${dd}px;border-radius:50%;background:${c}`;
          layer.appendChild(d);
        }
      }
      k = j + 1;
    }
  }
  function rowGap(block, k) {
    const extra = (block.rowGaps && block.rowGaps[k]) || 0;
    if (block.grid) return block.grid.cell * GRID_GAP + extra;
    if (block.ls && typeof block.ls === 'object') {
      const next = k+1 < block.lines.length ? leading(block,k+1) : 0;
      return leading(block,k) + next + extra;
    }
    return lineSize(block, k) * (lsOf(block) - ROW_H) + extra;
  }

  /* ---------- 格子纸皮肤（申论答题纸）：锁定后的文字块可以换成格子 ----------
     每个字、标点各占一格，字母和数字两个一格；每行 cols 格（默认 25），换段另起一行；
     格子之间的空隙照样是批注分栏，标记、橡皮擦都和普通文字一样（xs/ws 换成格子位置）。
     原来的排版存在 block.plain 里，取消格子就还原 */
  const GRID_COLOR = '#E8336D';
  const GRID_GAP = 0.42; // 行与行之间的空隙 = 格子边长 × 0.42
  const isHalfCell = (c) => /[A-Za-z0-9]/.test(c);
  function gridLayout(block, cols) {
    const cell = r2(PAGE.cw / cols);
    const chars = block.chars || [];
    const xs = new Array(chars.length).fill(0), ws = new Array(chars.length).fill(0);
    const lines = [];
    const sz = r2(cell / ROW_H);
    let s = 0, col = 0, half = false, p = 0;
    const close = (e, last) => { lines.push({ s, e, p, last, sz }); };
    for (let i = 0; i < chars.length; i++) {
      const c = chars[i];
      if (c === '\n') { close(i, true); p++; s = i + 1; col = 0; half = false; continue; }
      if (half && isHalfCell(c)) { xs[i] = r2((col - 1) * cell + cell / 2); ws[i] = r2(cell / 2); half = false; continue; }
      // 行满了又遇到句号逗号这类不能放行首的标点：和上一行最后一个字挤在同一格（答题纸的写法）
      if (col >= cols && NO_START.has(c) && i > s) { xs[i] = r2(cols * cell - cell * 0.42); ws[i] = r2(cell * 0.42); half = false; continue; }
      if (col >= cols) { close(i, false); s = i; col = 0; }
      xs[i] = r2(col * cell);
      if (isHalfCell(c)) { ws[i] = r2(cell / 2); half = true; } else { ws[i] = cell; half = false; }
      col++;
    }
    close(chars.length, true);
    // 落单的字母或数字（后面没有配对的）占满一格，居中
    for (let i = 0; i < chars.length; i++) {
      const onEdge = (x) => Math.abs(x / cell - Math.round(x / cell)) < 0.01;
      if (isHalfCell(chars[i]) && ws[i] < cell && onEdge(xs[i]) && !(i + 1 < chars.length && isHalfCell(chars[i + 1]) && Math.abs(xs[i + 1] - xs[i] - cell / 2) < 0.05)) ws[i] = cell;
    }
    return { xs, ws, lines, cell };
  }
  function applyGrid(block, cols) {
    cols = cols || 25;
    if (!block.locked) return block;
    if (!block.plain) block.plain = { xs: block.xs, ws: block.ws, lines: block.lines };
    const g = gridLayout(block, cols);
    block.xs = g.xs; block.ws = g.ws; block.lines = g.lines;
    block.grid = { cols, cell: g.cell };
    return block;
  }
  function removeGrid(block) {
    if (block.plain) { block.xs = block.plain.xs; block.ws = block.plain.ws; block.lines = block.plain.lines; }
    delete block.plain; delete block.grid;
    return block;
  }
  function renderGridBlock(it, L, container, opt) {
    const offY = opt.offsetY || 0;
    const marks = opt.marks || it.marks || {};
    const g = it.grid, cell = g.cell, cols = g.cols, W = r2(cell * cols);
    const gs = r2(cell * 0.66);
    const frag = document.createDocumentFragment();
    const gridLayer = document.createElement('div');
    gridLayer.className = 'grid-layer';
    gridLayer.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none';
    const bgLayer = document.createElement('div');
    bgLayer.className = 'mk-layer';
    const txLayer = document.createElement('div');
    txLayer.className = 'tx-layer';
    txLayer.style.fontFamily = (FONTS[it.font] || FONTS.sans).css + ', sans-serif';
    const add = (layer, css) => { const d = document.createElement('div'); d.style.cssText = 'position:absolute;box-sizing:border-box;' + css; layer.appendChild(d); return d; };
    const rows = L.rows.filter((r) => opt.page == null || Math.floor(r.y / PAGE.h) === opt.page);
    // 黑色总外框：每一页上的格子各框一个
    const pages = new Map();
    for (const r of rows) { const pg = Math.floor(r.y / PAGE.h); const v = pages.get(pg) || [Infinity, -Infinity]; v[0] = Math.min(v[0], r.y); v[1] = Math.max(v[1], r.y + r.h); pages.set(pg, v); }
    const pad = r2(cell * 0.5);
    for (const [, [t, b]] of pages) {
      add(gridLayer, `left:${PAGE.mx - pad}px;top:${t + offY - pad}px;width:${W + pad * 2}px;height:${b - t + pad * 2 + cell * 0.3}px;border:1px solid #222`);
    }
    for (const r of rows) {
      const top = r.y + offY;
      const line = it.lines[r.k];
      // 一行格子：外边一圈加竖线
      add(gridLayer, `left:${PAGE.mx}px;top:${top}px;width:${W}px;height:${cell}px;border:1px solid ${GRID_COLOR};` +
        `background-image:linear-gradient(to right, transparent calc(100% - 1px), ${GRID_COLOR} calc(100% - 1px));background-size:${cell}px 100%;background-origin:border-box;background-repeat:repeat-x`);
      // 每满 100 格标一次（整块累计）
      const cum = (r.k + 1) * cols;
      if (cum % 100 === 0) {
        const lb = add(gridLayer, `left:${PAGE.mx + W - 60}px;top:${top + cell + 1}px;width:60px;text-align:right;font-size:${Math.max(8, r2(cell * 0.34))}px;line-height:1.2;color:#333;font-family:-apple-system,'PingFang SC',sans-serif`);
        lb.textContent = cum + '字';
      }
      // 高亮：整格涂色
      let k = line.s;
      while (k < line.e) {
        const m = marks[k];
        if (m && m.bg) {
          let j = k;
          while (j + 1 < line.e && marks[j + 1] && marks[j + 1].bg === m.bg) j++;
          const el = document.createElement('div');
          el.className = 'mk';
          el.style.left = (PAGE.mx + it.xs[k] + 1.5) + 'px';
          el.style.width = (it.xs[j] + it.ws[j] - it.xs[k] - 3) + 'px';
          el.style.top = (top + 1.5) + 'px';
          el.style.height = (cell - 3) + 'px';
          el.style.background = m.bg;
          el.style.borderRadius = '2px';
          bgLayer.appendChild(el);
          k = j + 1;
        } else k++;
      }
      // 下划线
      k = line.s;
      while (k < line.e) {
        const m = marks[k];
        if (m && m.u) {
          let j = k;
          while (j + 1 < line.e && marks[j + 1] && marks[j + 1].u) j++;
          const el = document.createElement('div');
          el.className = 'ul';
          el.style.left = (PAGE.mx + it.xs[k] + 2) + 'px';
          el.style.width = (it.xs[j] + it.ws[j] - it.xs[k] - 4) + 'px';
          el.style.top = (top + cell - cell * 0.14) + 'px';
          el.style.height = Math.max(1.4, cell * 0.06) + 'px';
          txLayer.appendChild(el);
          k = j + 1;
        } else k++;
      }
      drawAnnoRuns(it, line, marks, txLayer, { unit: cell * 0.72, inset: 2, yLine: top + cell - cell * 0.1, yWave: top + cell - cell * 0.12, yDot: top + cell - cell * 0.1 });
      // 字：在格子里居中
      for (let i = line.s; i < line.e; i++) {
        const c = it.chars[i];
        if (/\s/.test(c)) continue;
        const st = lockedStyle(it, i);
        const sp = document.createElement('span');
        sp.className = 'ch' + ((marks[i] && marks[i].b) || st.b ? ' b' : '');
        if (FONTS[st.f]) sp.style.fontFamily = FONTS[st.f].css + ', sans-serif';
        sp.textContent = c;
        sp.style.left = (PAGE.mx + it.xs[i]) + 'px';
        sp.style.top = (top + (cell - gs * ROW_H) / 2) + 'px';
        sp.style.width = it.ws[i] + 'px';
        sp.style.fontSize = (isHalfCell(c) ? r2(gs * 0.92) : gs) + 'px';
        sp.style.lineHeight = gs * ROW_H + 'px';
        if (st.c) sp.style.color = st.c;
        txLayer.appendChild(sp);
      }
    }
    frag.appendChild(gridLayer);
    frag.appendChild(bgLayer);
    frag.appendChild(txLayer);
    container.appendChild(frag);
  }

  /* 整体排版：文字块按顺序往下排，每一行不跨页；输出所有“锚点”（墨迹挂靠用） */
  function computeLayout(doc, opts) {
    opts = opts || {};
    const pageH = PAGE.h;
    const anchors = [{ key: 'top', y: 0 }];
    const items = {};
    const fit = (y, h) => {
      let pg = Math.floor(y / pageH);
      let top = pg * pageH + PAGE.my;
      let bot = pg * pageH + pageH - PAGE.my;
      if (y < top) y = top;
      if (y + h > bot + 0.01 && h <= PAGE.ch) { pg++; y = pg * pageH + PAGE.my; }
      return y;
    };
    // 段间图排在下文之前。编辑、锁定、导出共用同一套分页规则。
    const flow = new Map(), flowTops = new Map();
    for (const im of doc.images || []) {
      if (!im.beforeId) continue;
      if (!flow.has(im.beforeId)) flow.set(im.beforeId, []);
      flow.get(im.beforeId).push(im);
    }
    let prevBottom = PAGE.my;
    for (const it of doc.items) {
      const figures = flow.get(it.id);
      let space = it.spaceBefore || 0;
      let previousGap = 0;
      for (const im of figures || []) {
        const gap = im.gap ?? 16;
        // 段首插图沿用该段的起点，相邻图片仅计算一次间距。
        const y = fit(prevBottom + Math.max(space, gap - previousGap), im.h);
        space = 0;
        previousGap = gap;
        flowTops.set(im.id,r2(y));
        prevBottom = y + im.h + gap;
      }
      if (it.type === 'mind') {
        const m = mindLayout(it);
        const h = (it.h || 420) + 8;
        const yy = fit(prevBottom + space, Math.min(h, PAGE.ch));
        anchors.push({ key: 'i:' + it.id, y: yy });
        items[it.id] = { top: yy, bottom: yy + h, rows: null, h, prevBottom, mind: m };
        prevBottom = yy + h;
        continue;
      }
      if (it.type !== 'text') continue;
      const top = prevBottom + space;
      const rowH = it.size * ROW_H;
      if (it.locked) {
        const rowHk = (k) => lineSize(it, k) * ROW_H;
        const rows = [];
        const inset = leading(it,0);
        const blockTop = fit(top, rowHk(0)+2*inset);
        let yy = blockTop;
        anchors.push({ key: 'i:' + it.id, y: blockTop });
        it.lines.forEach((L, k) => {
          const rh = rowHk(k), pad = leading(it,k);
          const y = fit(yy, rh+2*pad)+pad;
          rows.push({ y, h: rh, k });
          anchors.push({ key: `r:${it.id}:${k}`, y });
          const nextPad = k+1 < it.lines.length ? leading(it,k+1) : 0;
          yy = y + rh + rowGap(it,k) - nextPad;
        });
        items[it.id] = { top: blockTop, bottom: yy, rows, prevBottom };
        prevBottom = yy;
      } else {
        const h = Math.max(rowH, opts.editHeight ? opts.editHeight(it) : it.size * lsOf(it) * Math.max(1, it.text.split('\n').length));
        const yy = fit(top, Math.min(h, PAGE.ch));
        anchors.push({ key: 'i:' + it.id, y: yy });
        items[it.id] = { top: yy, bottom: yy + h, rows: null, h, prevBottom };
        prevBottom = yy + h;
      }
    }
    anchors.sort((a, b) => a.y - b.y);
    const amap = new Map();
    anchors.forEach((a) => amap.set(a.key, a.y));
    return { anchors, amap, items, flowTops, figureTargets: new Set(flow.keys()), contentBottom: prevBottom };
  }

  function findAnchor(layout, y) {
    const A = layout.anchors;
    let lo = 0, hi = A.length - 1, best = 0;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (A[mid].y <= y) { best = mid; lo = mid + 1; } else hi = mid - 1;
    }
    return A[best];
  }

  function strokeAnchorY(layout, s) {
    const y = layout.amap.get(s.a);
    return y == null ? (s.ay || 0) : y;
  }

  // 把墨迹从绝对坐标挂到它中心所在的那一行
  function anchorStroke(layout, s, absPts) {
    let minY = Infinity, maxY = -Infinity;
    for (const p of absPts) { if (p[1] < minY) minY = p[1]; if (p[1] > maxY) maxY = p[1]; }
    const a = findAnchor(layout, (minY + maxY) / 2);
    s.a = a.key;
    s.ay = r2(a.y);
    s.pts = absPts.map((p) => [r2(p[0]), r2(p[1] - a.y), r2(p[2])]);
    return s;
  }

  function absPoints(layout, s) {
    const ay = strokeAnchorY(layout, s);
    return s.pts.map((p) => [p[0], p[1] + ay, p[2]]);
  }

  // 图片也挂在行上：按中心找锚点，存相对位置
  function anchorImage(layout, img, absTop) {
    const a = findAnchor(layout, absTop + img.h / 2);
    img.a = a.key;
    img.ay = r2(a.y);
    img.dy = r2(absTop - a.y);
    return img;
  }
  function imageTop(layout, img) {
    if (img.beforeId && layout.flowTops?.has(img.id)) return layout.flowTops.get(img.id);
    const y = layout.amap.get(img.a);
    return (y == null ? (img.ay || 0) : y) + img.dy;
  }

  // 批注文字框：同样挂在行上，跟着行走
  function anchorNote(layout, n, absTop) {
    const a = findAnchor(layout, absTop + n.s * 0.65);
    n.a = a.key;
    n.ay = r2(a.y);
    n.dy = r2(absTop - a.y);
    return n;
  }
  function noteTop(layout, n) {
    const y = layout.amap.get(n.a);
    return (y == null ? (n.ay || 0) : y) + n.dy;
  }
  function renderNote(n, container, top) {
    const d = document.createElement('div');
    d.className = 'pnote';
    d.dataset.id = n.id;
    d.style.left = n.x + 'px';
    d.style.top = top + 'px';
    d.style.fontSize = n.s + 'px';
    d.style.color = n.c;
    if (n.b) d.style.fontWeight = 700;
    if (n.w) { d.style.width = n.w + 'px'; d.style.whiteSpace = 'pre-wrap'; d.style.wordBreak = 'break-all'; }
    if (n.h) d.style.minHeight = n.h + 'px';
    d.style.fontFamily = (FONTS[n.f] || FONTS.qingsong).css + ', sans-serif';
    d.textContent = n.text;
    container.appendChild(d);
    return d;
  }

  // 锚点消失（比如文字块被删）的墨迹，按原位置重新挂靠
  function repairAnchors(doc, layout) {
    for (const n of doc.notes || []) {
      if (!layout.amap.has(n.a)) anchorNote(layout, n, (n.ay || 0) + n.dy);
      else n.ay = r2(layout.amap.get(n.a));
    }
    for (const im of doc.images || []) {
      if (im.beforeId && layout.flowTops?.has(im.id)) {
        im.a = 'top'; im.ay = 0; im.dy = layout.flowTops.get(im.id);
      } else if (!layout.amap.has(im.a)) anchorImage(layout, im, (im.ay || 0) + im.dy);
      else im.ay = r2(layout.amap.get(im.a));
    }
    for (const s of doc.strokes) {
      if (!layout.amap.has(s.a)) {
        const abs = s.pts.map((p) => [p[0], p[1] + (s.ay || 0), p[2]]);
        anchorStroke(layout, s, abs);
      } else {
        s.ay = r2(layout.amap.get(s.a));
      }
    }
  }

  function strokeOptions(s, last) {
    if (s.t === 'hl') {
      return { size: s.w, thinning: 0, smoothing: 0.5, streamline: 0.35, simulatePressure: false, last };
    }
    return { size: s.w, thinning: 0.62, smoothing: 0.5, streamline: 0.32, simulatePressure: !!s.sim, last,
      easing: (t) => t };
  }

  const avg = (a, b) => (a + b) / 2;
  function outlineToPath(points) {
    const len = points.length;
    if (len < 4) return '';
    let a = points[0], b = points[1];
    const c = points[2];
    let d = `M${a[0].toFixed(2)},${a[1].toFixed(2)} Q${b[0].toFixed(2)},${b[1].toFixed(2)} ${avg(b[0], c[0]).toFixed(2)},${avg(b[1], c[1]).toFixed(2)} T`;
    for (let i = 2, max = len - 1; i < max; i++) {
      a = points[i]; b = points[i + 1];
      d += `${avg(a[0], b[0]).toFixed(2)},${avg(a[1], b[1]).toFixed(2)} `;
    }
    return d + 'Z';
  }

  function pressureCurve(p) {
    p = Math.max(0.04, Math.min(1, p));
    return Math.pow(p, 0.85);
  }

  function strokePathD(s, pts, last) {
    if (s.t === 'sketch') return Sketch.path(s);
    if (s.t === 'mk' && s.shape === 'arrow') return arrowPathD(pts);
    if (s.t === 'mk') return pts.map((p, i) => (i ? 'L' : 'M') + r2(p[0]) + ' ' + r2(p[1])).join(' ');
    const input = pts.map((p) => [p[0], p[1], s.sim ? 0.5 : pressureCurve(p[2])]);
    if (input.length === 1) input.push([input[0][0] + 0.1, input[0][1] + 0.1, input[0][2]]);
    return outlineToPath(window.PF.getStroke(input, strokeOptions(s, last !== false)));
  }

  /* 箭头（像微信截图里的）：尾巴细、越往前越粗，实心三角箭头；大小固定，只随长短方向变 */
  function arrowPathD(pts) {
    if (!pts || pts.length < 2) return '';
    const a = pts[0], b = pts[pts.length - 1];
    const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1;
    const ux = dx / len, uy = dy / len, nx = -uy, ny = ux;
    const k = Math.min(1, len / 40); // 很短的箭头整体缩小
    const hl = 22 * k, hw = 20 * k, w0 = 1.6, w1 = 6.5 * k, notch = hl * 0.78;
    const P = (x, y) => r2(x) + ' ' + r2(y);
    const bx = b[0] - ux * hl, by = b[1] - uy * hl;      // 箭头两翼的位置
    const nkx = b[0] - ux * notch, nky = b[1] - uy * notch; // 杆子接到箭头的位置（略往里收，像微信那样）
    return 'M' + P(a[0] + nx * w0 / 2, a[1] + ny * w0 / 2) +
      ' L' + P(nkx + nx * w1 / 2, nky + ny * w1 / 2) +
      ' L' + P(bx + nx * hw / 2, by + ny * hw / 2) +
      ' L' + P(b[0], b[1]) +
      ' L' + P(bx - nx * hw / 2, by - ny * hw / 2) +
      ' L' + P(nkx - nx * w1 / 2, nky - ny * w1 / 2) +
      ' L' + P(a[0] - nx * w0 / 2, a[1] - ny * w0 / 2) + ' Z';
  }
  const SVGNS = 'http://www.w3.org/2000/svg';
  function makeStrokeEl(s, d) {
    const el = document.createElementNS(SVGNS, 'path');
    el.setAttribute('d', d);
    if (s.t === 'mk' && s.shape === 'arrow') {
      el.setAttribute('fill', s.c);
      el.setAttribute('stroke', s.c);
      el.setAttribute('stroke-width', '1');
      el.setAttribute('stroke-linejoin', 'round');
      return el;
    }
    if (s.t === 'mk' || s.t === 'sketch') {
      el.setAttribute('fill', 'none');
      el.setAttribute('stroke', s.c);
      el.setAttribute('stroke-width', s.w);
      el.setAttribute('stroke-linecap', 'round');
      el.setAttribute('stroke-linejoin', 'round');
      return el;
    }
    el.setAttribute('fill', s.c);
    if (s.t === 'hl') {
      el.setAttribute('fill-opacity', String(s.o != null ? s.o : 0.55));
      el.style.mixBlendMode = 'multiply';
    }
    return el;
  }

  function pagesNeeded(doc, layout) {
    let maxY = layout.contentBottom;
    for (const s of doc.strokes) {
      const ay = strokeAnchorY(layout, s);
      for (const p of s.pts) if (p[1] + ay > maxY) maxY = p[1] + ay;
    }
    for (const im of doc.images || []) maxY = Math.max(maxY, imageTop(layout, im) + im.h);
    for (const n of doc.notes || []) maxY = Math.max(maxY, noteTop(layout, n) + n.s * 1.3 * Math.max(1, String(n.text).split('\n').length));
    return Math.max(doc.minPages || 1, Math.ceil((maxY + 1) / PAGE.h));
  }

  /* 渲染一个锁定文字块（或其中某一页的行）
     opt.offsetY：整体纵向偏移；opt.page：只画这一页；opt.preview：临时 marks */
  function renderLockedBlock(it, L, container, opt) {
    opt = opt || {};
    if (it.grid) return renderGridBlock(it, L, container, opt);
    const offY = opt.offsetY || 0;
    const marks = opt.marks || it.marks || {};
    const frag = document.createDocumentFragment();
    const bgLayer = document.createElement('div');
    bgLayer.className = 'mk-layer';
    const txLayer = document.createElement('div');
    txLayer.className = 'tx-layer';
    txLayer.style.fontFamily = (FONTS[it.font] || FONTS.sans).css + ', sans-serif';
    for (const r of L.rows) {
      if (opt.page != null && Math.floor(r.y / PAGE.h) !== opt.page) continue;
      const line = it.lines[r.k];
      const top = r.y + offY;
      const rowH = r.h;
      const lsz = rowH / ROW_H;
      const cTop = (i) => top + rowH - lockedStyle(it, i).s * ROW_H; // 同一行不同字号底部对齐
      // 高亮底色
      let k = line.s;
      while (k < line.e) {
        const m = marks[k];
        if (m && m.bg) {
          let j = k;
          while (j + 1 < line.e && marks[j + 1] && marks[j + 1].bg === m.bg) j++;
          let ms = 0;
          for (let q = k; q <= j; q++) ms = Math.max(ms, lockedStyle(it, q).s);
          const pad = Math.max(1.5, ms * 0.12);
          const el = document.createElement('div');
          el.className = 'mk';
          el.style.left = (PAGE.mx + it.xs[k] - pad) + 'px';
          el.style.width = (it.xs[j] + it.ws[j] - it.xs[k] + pad * 2) + 'px';
          el.style.top = (top + rowH - ms * ROW_H + ms * 0.08) + 'px';
          el.style.height = (ms * ROW_H - ms * 0.16) + 'px';
          el.style.background = m.bg;
          el.style.borderRadius = Math.max(2, ms * 0.22) + 'px';
          bgLayer.appendChild(el);
          k = j + 1;
        } else k++;
      }
      // 下划线
      k = line.s;
      while (k < line.e) {
        const m = marks[k];
        if (m && m.u) {
          let j = k;
          while (j + 1 < line.e && marks[j + 1] && marks[j + 1].u) j++;
          const el = document.createElement('div');
          el.className = 'ul';
          el.style.left = (PAGE.mx + it.xs[k]) + 'px';
          el.style.width = (it.xs[j] + it.ws[j] - it.xs[k]) + 'px';
          el.style.top = (top + rowH - lsz * ROW_H * 0.1) + 'px';
          el.style.height = Math.max(1.4, lsz * 0.08) + 'px';
          txLayer.appendChild(el);
          k = j + 1;
        } else k++;
      }
      // 标注：直线、波浪线、着重号
      drawAnnoRuns(it, line, marks, txLayer, { unit: lsz, inset: 0, yLine: top + rowH - lsz * 0.02, yWave: top + rowH + lsz * 0.02, yDot: top + rowH + lsz * 0.03 });
      // 字块
      for (let i = line.s; i < line.e; i++) {
        const c = it.chars[i];
        if (/\s/.test(c)) continue;
        const st = lockedStyle(it, i);
        const sp = document.createElement('span');
        sp.className = 'ch' + ((marks[i] && marks[i].b) || st.b ? ' b' : '');
        if (FONTS[st.f]) sp.style.fontFamily = FONTS[st.f].css + ', sans-serif';
        sp.textContent = c;
        sp.style.left = (PAGE.mx + it.xs[i]) + 'px';
        sp.style.top = cTop(i) + 'px';
        sp.style.width = it.ws[i] + 'px';
        sp.style.fontSize = st.s + 'px';
        sp.style.lineHeight = st.s * ROW_H + 'px';
        if (st.c) sp.style.color = st.c;
        txLayer.appendChild(sp);
      }
    }
    frag.appendChild(bgLayer);
    frag.appendChild(txLayer);
    container.appendChild(frag);
  }

  // 图片：外框 w×h，内部按裁剪区域放大
  function layoutImageBox(box, img, offsetY) {
    const c = img.crop || { l: 0, t: 0, r: 0, b: 0 };
    box.style.left = img.x + 'px';
    box.style.top = (img._top + (offsetY || 0)) + 'px';
    box.style.width = img.w + 'px';
    box.style.height = img.h + 'px';
    const el = box.firstChild;
    const fw = img.w / (1 - c.l - c.r), fh = img.h / (1 - c.t - c.b);
    el.style.width = fw + 'px';
    el.style.height = fh + 'px';
    el.style.left = -c.l * fw + 'px';
    el.style.top = -c.t * fh + 'px';
  }
  function renderImage(img, src, container, offsetY) {
    const box = document.createElement('div');
    box.className = 'img';
    box.dataset.id = img.id;
    const el = document.createElement('img');
    el.draggable = false;
    if (src) el.src = src;
    box.appendChild(el);
    layoutImageBox(box, img, offsetY);
    container.appendChild(box);
    return box;
  }


  /* ---------- 思维导图（逻辑图，从左往右展开） ---------- */
  const MIND_SKINS = {
    sketch: { name: '手绘', sketch: true, rootText: '#202531', branches: ['#2463B6', '#D64E44', '#15856A', '#8851B2', '#BA6A18'], strip: ['#202531', '#2463B6', '#D64E44', '#15856A', '#8851B2', '#BA6A18'] },
    vital: { name: '活力', root: '#2541D9', rootText: '#FFFFFF', l1: '#111111', l1Text: '#FFFFFF', line: '#2541D9', strip: ['#FFFFFF', '#E6E6E6', '#E8332A', '#F2B705', '#2541D9', '#111111'] },
    dawn: { name: '晨曦', root: '#3A3A3A', rootText: '#FFFFFF', branches: ['#F76B6B', '#F9A06B', '#7FCBB0', '#5FCFCB', '#4FB8EC', '#D987E3'], l1Text: '#FFFFFF', strip: ['#F76B6B', '#F9A06B', '#97D3B9', '#7DD9D5', '#60C4F1', '#DB89E5'] },
    rainbow: { name: '彩虹', root: '#222222', rootText: '#FFFFFF', branches: ['#E8453C', '#F5A300', '#7CB342', '#1E88E5', '#8E24AA', '#00ACC1'], l1Text: '#FFFFFF', strip: ['#E8453C', '#F5A300', '#7CB342', '#1E88E5', '#8E24AA', '#00ACC1'] },
    dance: { name: '舞动', root: '#4E5BE0', rootText: '#FFFFFF', branches: ['#E84A5F', '#A3122A', '#4E5BE0', '#3B2F2A'], l1Text: '#FFFFFF', strip: ['#4E5BE0', '#E84A5F', '#FFFFFF', '#FBF5E1', '#A3122A', '#3B2F2A'] },
    code: { name: '代码', root: '#2A2D34', rootText: '#FFFFFF', branches: ['#F7EBA6', '#C3F5B0', '#D99AF0', '#8BB8F5'], l1Text: '#2A2D34', strip: ['#F8EBA9', '#C3F5B0', '#FFFFFF', '#D99AF0', '#8BB8F5', '#2A2D34'] },
    wafu: { name: '和风', root: '#1E1F6B', rootText: '#FFFFFF', branches: ['#F2A0A0', '#F27A2B', '#8FB0F5', '#4C55D9'], l1Text: '#FFFFFF', strip: ['#FFFFFF', '#F7A8A8', '#F68B3C', '#8FB3F5', '#4C55D9', '#1E1F6B'] },
    island: { name: '岛屿', root: '#6C7158', rootText: '#FFFFFF', branches: ['#C99A80', '#A9A688', '#D9B9A2', '#8D917A'], l1Text: '#FFFFFF', strip: ['#FDE3D3', '#DDB9A2', '#C99A80', '#B9B7A2', '#A0A088', '#6C7158'] },
    rose: { name: '玫瑰', root: '#A0153E', rootText: '#FFFFFF', branches: ['#E85A7E', '#C71E50', '#F49BB3', '#A0153E'], l1Text: '#FFFFFF', strip: ['#FDECEF', '#F9C6D1', '#F49BB3', '#E85A7E', '#C71E50', '#A0153E'] },
    mint: { name: '薄荷', root: '#0A6A63', rootText: '#FFFFFF', branches: ['#14B3A6', '#5FD0C8', '#0A8F86', '#0A6A63'], l1Text: '#FFFFFF', strip: ['#FFFFFF', '#B9F3EF', '#97E3E0', '#5FD0C8', '#14B3A6', '#0A6A63'] },
    greentea: { name: '绿茶', root: '#1F3A26', rootText: '#FFFFFF', branches: ['#5A9367', '#6B7347', '#256C3A', '#B5AE88'], l1Text: '#FFFFFF', strip: ['#D9D9C5', '#B5AE88', '#5A9367', '#6B7347', '#256C3A', '#1F3A26'] },
    classic: { name: '经典', root: '#FFFFFF', rootText: '#111111', rootBorder: '#111111', l1: '#FFFFFF', l1Text: '#111111', l1Border: '#111111', line: '#111111', strip: ['#FFFFFF', '#FFFFFF', '#111111', '#FFFFFF', '#111111', '#111111'] },
  };
  const MIND_LV = [
    { size: 22, bold: 1, px: 18, py: 11, r: 8 },
    { size: 16, bold: 1, px: 14, py: 8, r: 6 },
    { size: 14, bold: 0, px: 6, py: 4, r: 6 },
  ];
  function mindLvStyle(level) { return MIND_LV[Math.min(level, 2)]; }
  const SKETCH_LV = [
    { size: 28, bold: 0, px: 16, py: 10, r: 10 },
    { size: 22, bold: 0, px: 9, py: 5, r: 6 },
    { size: 19, bold: 0, px: 5, py: 4, r: 6 },
  ];
  // 换回其他皮肤时保留导图原有的字体设置。
  const mindFont = it => it.skin === 'sketch' ? 'qingsong' : (it.font || 'sans');
  const mindCache = new Map();
  function mindLayout(it) {
    const key = JSON.stringify([it.root, it.skin, it.font, PAGE.cw]);
    const hit = mindCache.get(it.id);
    if (hit && hit.key === key) return hit.m;
    const skin = MIND_SKINS[it.skin] || MIND_SKINS.vital;
    const ctx = measureCtx();
    const boxes = [], links = [];
    const measure = (node, level) => {
      const st = skin.sketch ? SKETCH_LV[Math.min(level,2)] : mindLvStyle(level);
      ctx.font = fontCss(mindFont(it), st.size, !!st.bold);
      const lines = String(node.text || ' ').split('\n');
      const tw = Math.max(st.size, ...lines.map((l) => ctx.measureText(l || ' ').width));
      const lh = st.size * 1.35;
      return { w: Math.ceil(tw + st.px * 2), h: Math.ceil(lines.length * lh + st.py * 2), st, lh };
    };
    const place = (node, level, x, yTop, color) => {
      const m = measure(node, level);
      const kids = node.collapsed ? [] : (node.children || []);
      const vgap = level === 0 ? 18 : level === 1 ? 12 : 8;
      const hgap = skin.sketch ? (level === 0 ? 64 : 40) : (level === 0 ? 48 : 34);
      // 先量子树高度
      const sub = kids.map((c, i) => subtreeH(c, level + 1));
      const subH = sub.reduce((a, b) => a + b, 0) + Math.max(0, kids.length - 1) * vgap;
      const blockH = Math.max(m.h, subH);
      const y = yTop + (blockH - m.h) / 2;
      const box = { id: node.id, text: node.text, level, x, y, w: m.w, h: m.h, st: m.st, lh: m.lh, color };
      boxes.push(box);
      let cy = yTop + (blockH - subH) / 2;
      kids.forEach((c, i) => {
        const cc = level === 0 && skin.branches ? skin.branches[i % skin.branches.length] : color;
        const cb = place(c, level + 1, x + m.w + hgap, cy, cc);
        links.push({ from: box, to: cb, color: level === 0 && skin.branches ? cc : (skin.branches ? color : skin.line) });
        cy += sub[i] + vgap;
      });
      return box;
    };
    const hcache = new Map();
    const subtreeH = (node, level) => {
      if (hcache.has(node)) return hcache.get(node);
      const m = measure(node, level);
      const kids = node.collapsed ? [] : (node.children || []);
      const vgap = level === 0 ? 18 : level === 1 ? 12 : 8;
      const subH = kids.reduce((a, c) => a + subtreeH(c, level + 1), 0) + Math.max(0, kids.length - 1) * vgap;
      const h = Math.max(m.h, subH);
      hcache.set(node, h);
      return h;
    };
    place(it.root, 0, 0, 0, skin.line || '#333');
    let w = 0, h = 0;
    for (const b of boxes) { w = Math.max(w, b.x + b.w); h = Math.max(h, b.y + b.h); }
    const m = { boxes, links, w, h, scale: 1, skin };
    mindCache.set(it.id, { key, m });
    return m;
  }
  // 视角：没设过就按“适应”放到中间
  // 新导图第一次显示：最大只放到 0.75 倍，给以后加主题留出空间；“适应”按钮最大 1.2 倍
  function mindFitView(it, m, maxZ) {
    const W = PAGE.cw, H = it.h || 420, pad = 24;
    const z = Math.min(maxZ || 1.2, (W - pad * 2) / Math.max(1, m.w), (H - pad * 2) / Math.max(1, m.h));
    return { x: Math.round((W - m.w * z) / 2), y: Math.round((H - m.h * z) / 2), z };
  }
  function mindView(it, m) {
    if (!it.view) it.view = mindFitView(it, m, m.skin.sketch ? 1.05 : 0.75);
    return it.view;
  }
  // 连线：中心到分支用平滑曲线；分支往下用圆角括号线；粗细统一、两端贴住节点中线
  function mindLinkPath(a, b) {
    const sx = a.x + a.w, sy = a.y + a.h / 2, ex = b.x, ey = b.y + b.h / 2;
    if (a.level === 0) {
      const mx = sx + (ex - sx) * 0.45;
      return `M${sx},${sy} C${mx},${sy} ${mx},${ey} ${ex},${ey}`;
    }
    const spx = sx + 12;
    const dy = ey - sy;
    if (Math.abs(dy) < 1) return `M${sx},${sy} H${ex}`;
    const r = Math.min(7, Math.abs(dy) / 2, (ex - spx) / 2);
    const sg = dy > 0 ? 1 : -1;
    return `M${sx},${sy} H${spx} V${ey - sg * r} Q${spx},${ey} ${spx + r},${ey} H${ex}`;
  }
  function renderSketchMind(svg, m) {
    const draw = (d, id, color, width) => {
      const path = makeStrokeEl({t:'sketch', c:color, w:width}, Sketch.inkPath(d,id,.92));
      svg.appendChild(path);
    };
    const groups = new Map();
    for (const {from,to} of m.links) {
      if (!groups.has(from)) groups.set(from,[]);
      groups.get(from).push(to);
    }
    for (const b of m.boxes) {
      const {x,y,w,h,id,color,level} = b;
      const right = x+w, bottom = y+h, mid = y+h/2;
      if (level===1) {
        draw(`M${x+5} ${bottom-2} L${right-5} ${bottom-3}`,id,color,2.1);
      }
      const kids = groups.get(b);
      if (!kids) continue;
      if (kids.length>1) {
        // 所有层级共用一个大括号，首尾贴近分类，尖端对齐父主题中线。
        const first = kids[0], last = kids[kids.length-1];
        const edge = first.x-7, top = first.y+4, end = last.y+last.h-4;
        const brace = Sketch.brace([edge,top],[edge,end],[right+6,mid],(mid-top)/(end-top));
        draw(brace,id+'brace',level ? color : m.skin.rootText,level ? 1.7 : 2);
      } else {
        const child = kids[0];
        const end = [child.x-3,child.y+child.h/2], cx = (right+end[0])/2;
        draw(Sketch.arrow([right+2,mid],end,[cx,mid],[cx,end[1]],1.6),child.id+'link',child.color,1.65);
      }
    }
  }
  function renderMind(it, L, container, top, opt) {
    opt = opt || {};
    const m = L.mind || mindLayout(it);
    const skin = m.skin;
    const v = mindView(it, m);
    const wrap = document.createElement('div');
    wrap.className = skin.sketch ? 'mind mind-sketch' : 'mind';
    wrap.dataset.id = it.id;
    wrap.style.left = PAGE.mx + 'px';
    wrap.style.top = top + 'px';
    wrap.style.width = PAGE.cw + 'px';
    wrap.style.height = (it.h || 420) + 'px';
    wrap.style.overflow = 'hidden';
    const inner = document.createElement('div');
    inner.className = 'mind-in';
    inner.style.width = m.w + 'px';
    inner.style.height = m.h + 'px';
    inner.style.transform = `translate(${v.x}px, ${v.y}px) scale(${v.z})`;
    inner.style.fontFamily = (FONTS[mindFont(it)] || FONTS.sans).css + ', sans-serif';
    const svg = document.createElementNS(SVGNS, 'svg');
    svg.setAttribute('width', Math.max(1, m.w));
    svg.setAttribute('height', Math.max(1, m.h));
    svg.style.position = 'absolute';
    svg.style.left = '0';
    svg.style.top = '0';
    svg.style.overflow = 'visible';
    if (skin.sketch) renderSketchMind(svg,m);
    else for (const l of m.links) {
      const p = document.createElementNS(SVGNS, 'path');
      p.setAttribute('d', mindLinkPath(l.from, l.to));
      p.setAttribute('fill', 'none');
      p.setAttribute('stroke', l.color);
      p.setAttribute('stroke-width', 2);
      p.setAttribute('stroke-linejoin', 'round');
      svg.appendChild(p);
    }
    inner.appendChild(svg);
    for (const b of m.boxes) {
      const d = document.createElement('div');
      d.className = 'mn lv' + Math.min(b.level, 2) + (opt.sel === b.id ? ' sel' : '');
      d.dataset.nid = b.id;
      d.style.left = b.x + 'px';
      d.style.top = b.y + 'px';
      d.style.minWidth = b.w + 'px';
      d.style.height = b.h + 'px';
      d.style.padding = `${b.st.py}px ${b.st.px}px`;
      d.style.fontSize = b.st.size + 'px';
      d.style.lineHeight = b.lh + 'px';
      d.style.fontWeight = b.st.bold ? 700 : 400;
      d.style.borderRadius = b.st.r + 'px';
      if (skin.sketch) {
        d.style.color = b.level === 1 ? b.color : skin.rootText;
      } else if (b.level === 0) {
        d.style.background = skin.root; d.style.color = skin.rootText;
        if (skin.rootBorder) d.style.boxShadow = `inset 0 0 0 2px ${skin.rootBorder}`;
      } else if (b.level === 1) {
        d.style.background = skin.branches ? b.color : skin.l1; d.style.color = skin.l1Text;
        if (skin.l1Border) d.style.boxShadow = `inset 0 0 0 1.5px ${skin.l1Border}`;
      } else {
        d.style.color = '#222';
      }
      d.textContent = b.text;
      inner.appendChild(d);
    }
    wrap.appendChild(inner);
    container.appendChild(wrap);
    return wrap;
  }
  // 导图输入只生成节点数据，不执行代码块，也不渲染粘贴的 HTML。
  function parseMindOutline(input) {
    let lines = normalizeText(input).replace(/^\uFEFF/, '').split('\n').filter(l => l.trim());
    if (!lines.length) return null;
    const fence = lines[0].trim().match(/^(`{3,}|~{3,})\s*([\w-]*)\s*$/);
    const lang = fence?.[2].toLowerCase() || '';
    if (fence) {
      if (!['','md','markdown','markmap','mermaid','mindmap'].includes(lang) ||
          lines.at(-1).trim() !== fence[1]) return null;
      lines = lines.slice(1,-1);
    }
    if (lines.some(l => /^\s*(?:```|~~~)/.test(l))) return null;
    if (lines[0]?.trim()==='---') {
      const end = lines.findIndex((l,i)=>i>0 && l.trim()==='---');
      if (end>0 && lines.slice(1,end).some(l=>/^\s*\w[\w-]*:\s*/.test(l))) lines = lines.slice(end+1);
    }
    const directive = /^(?:mermaid\s+)?mindmap\s*$/i.test(lines[0]?.trim());
    if (lang==='mermaid' && !directive) return null;
    const mermaid = directive || lang==='mindmap';
    if (directive) lines.shift();
    if (mermaid) lines = lines.filter(l => !/^\s*(?:%%|::)/.test(l));
    const tokens = [];
    for (const raw of lines) {
      const indent = raw.search(/\S/);
      let text = raw.trim(), type = 'text', rank = 7+indent;
      if (mermaid) {
        text = text.replace(/\s*:::[\w-]+.*$/, '').trim();
        const shape = text.match(/^(?:[\w-]+)?(\(\(|\(\[|\(|\[|\{\{|\)\)|\))([\s\S]+?)(\)\)|\]\)|\)|\]|\}\}|\(\(|\()$/);
        if (shape) text = shape[2].trim();
        text = text.replace(/^"([\s\S]*)"$/, '$1');
      } else {
        const head = text.match(/^(#{1,6})\s+(.+)$/);
        const bullet = text.match(/^(?:(?:[-+*]|\d+[.)])\s+|(?:[•◦▪]|\d+[、）])\s*)(.+)$/);
        if (head) {
          type = 'head';
          rank = head[1].length;
          text = head[2].replace(/\s+#+$/, '');
        } else if (bullet) {
          type = 'item';
          text = bullet[1].replace(/^\[[ xX]\]\s+/, '');
        } else if (/^(?:---+|___+|\*\*\*+)$/.test(text)) continue;
      }
      // 主题文本保留标点、内嵌换行和转义字符，清理常见的行内样式。
      text = text.replace(/!?\[([^\]]+)\]\([^)]*\)/g,'$1')
        .replace(/(\*\*|__|~~|`)(.+?)\1/g,'$2')
        .replace(/^([*_])(.+)\1$/,'$2')
        .replace(/<br\s*\/?>/gi,'\n')
        .replace(/\\([\\*_`~\[\]<>])/g,'$1').trim();
      if (text) tokens.push({text,rank,type,indent});
    }
    if (!tokens.length) return null;
    const heads = tokens.filter(t=>t.type==='head');
    const items = tokens.filter(t=>t.type==='item');
    const plain = tokens.filter(t=>t.type==='text');
    // 复制的提纲常以一行无 # 的总标题开头，后接同列的列表或二级标题。
    const title = !mermaid && tokens[0].type==='text' && tokens.length>1 &&
      (tokens[1].type==='item' || (tokens[1].type==='head' && tokens[1].rank>1));
    if (title) tokens[0].rank = 0;
    const nested = tokens.some(t=>t.indent>tokens[0].indent);
    const explicit = mermaid || lang==='markmap';
    const outline = tokens.length>1 && (heads.length>0 || items.length>0 || nested);
    const auto = explicit || (outline && plain.length===(title?1:0) && (title || heads.length>0 || nested));
    const root = {id:uid(),text:'中心主题',children:[]};
    const stack = [{node:root,rank:-1}];
    for (const {text,rank} of tokens) {
      while (stack.at(-1).rank>=rank) stack.pop();
      const node = {id:uid(),text,children:[]};
      stack.at(-1).node.children.push(node);
      stack.push({node,rank});
    }
    const roots = root.children;
    return {tree:roots.length===1 ? roots[0] : root, roots, auto, structured:explicit || !!outline || !!items.length || !!heads.length};
  }
  function mdToTree(text) { return parseMindOutline(text)?.tree || null; }
  function looksLikeMarkdown(text) { return !!parseMindOutline(text)?.structured; }
  function mindMarkdown(root) {
    const lines = [];
    function visit(node,depth) {
      const prefix = depth ? '  '.repeat(depth-1)+'- ' : '# ';
      const label = node.text.replace(/[\\*_`~\[\]<>]/g,'\\$&').replace(/\n/g,'<br>');
      lines.push(prefix+label);
      for (const child of node.children || []) visit(child,depth+1);
    }
    visit(root,0);
    return lines.join('\n');
  }
  function newMind() {
    const nid = () => uid();
    return { id: uid(), type: 'mind', skin: 'vital', font: 'sans', spaceBefore: 24, h: 420,
      root: { id: nid(), text: '中心主题', children: [1, 2, 3, 4].map((i) => ({ id: nid(), text: '分支主题 ' + i, children: [] })) } };
  }

  /* ---------- 独立全屏类 XMind 思维导图引擎（画布与竖版高清 PDF 共用） ---------- */
  const FULL_MIND_LV = [
    { size: 22, bold: 1, px: 16, py: 10, r: 9, maxW: 320, minW: 16 },
    { size: 15.5, bold: 1, px: 12, py: 7, r: 7, maxW: 260, minW: 14 },
    { size: 14, bold: 0, px: 5, py: 3, r: 5, maxW: 298, minW: 8 },
  ];
  const FULL_MIND_SKETCH_LV = [
    { size: 26, bold: 0, px: 14, py: 9, r: 9, maxW: 340, minW: 18 },
    { size: 20, bold: 0, px: 8, py: 5, r: 6, maxW: 280, minW: 14 },
    { size: 17, bold: 0, px: 5, py: 3, r: 5, maxW: 360, minW: 8 },
  ];
  function newFullMind() {
    const nid = () => uid();
    return {
      skin: 'vital',
      structure: 'right', // 'right' 向右逻辑图 | 'balanced' 左右思维导图
      alignSiblings: false, // 默认取消同级主题对齐：子节点紧跟各自父节点宽度展开
      font: 'sans',
      relations: [],
      root: {
        id: nid(),
        text: '中心主题',
        children: [1, 2, 3, 4].map((i) => ({ id: nid(), text: '分支主题 ' + i, children: [] })),
      },
    };
  }
  function isDefaultFullMind(mind) {
    if (!mind || !mind.root) return true;
    if (Array.isArray(mind.relations) && mind.relations.length > 0) return false;
    const r = mind.root;
    if (r.text !== '中心主题') return false;
    const ch = r.children || [];
    if (ch.length !== 4) return false;
    return ch.every((c, i) => c.text === '分支主题 ' + (i + 1) && (!c.children || !c.children.length));
  }
  function hasFullMindContent(mind) {
    return !!(mind && mind.root && !isDefaultFullMind(mind));
  }
  function countMindDescendants(node) {
    let n = 0;
    for (const c of (node && node.children) || []) n += 1 + countMindDescendants(c);
    return n;
  }
  function wrapMindLines(text, ctx, maxW) {
    const rawLines = String(text == null ? '' : text).replace(/\r\n?/g, '\n').split('\n');
    const out = [];
    for (const raw of rawLines) {
      if (!raw) { out.push(''); continue; }
      if (!maxW || ctx.measureText(raw).width <= maxW) { out.push(raw); continue; }
      let cur = '';
      for (const ch of Array.from(raw)) {
        const next = cur + ch;
        if (cur && ctx.measureText(next).width > maxW) {
          out.push(cur);
          cur = ch;
        } else {
          cur = next;
        }
      }
      if (cur) out.push(cur);
    }
    return out.length ? out : [' '];
  }
  function fullMindLinkPath(a, b, dir) {
    const right = dir !== -1;
    const sx = right ? a.x + a.w : a.x;
    const sy = a.y + a.h / 2;
    const ex = right ? b.x : b.x + b.w;
    const ey = b.y + b.h / 2;
    if (a.level === 0) {
      // 原版 XMind 高直度逻辑连线：短平柄汇聚 → 挺拔直斜线 → 紧凑圆角拐弯 → 水平入线
      const sgX = right ? 1 : -1;
      const stub = 8;
      const tx = sx + sgX * stub;
      const dy = ey - sy;
      if (Math.abs(dy) < 0.8) return `M${r2(sx)},${r2(sy)} H${r2(ex)}`;
      const spanX = Math.abs(ex - tx);
      const bendDx = Math.max(12, spanX * 0.56);
      const bx = tx + sgX * bendDx;
      const entryDx = Math.abs(ex - bx);
      const vx = bx - tx;
      const vy = ey - sy;
      const segLen = Math.hypot(vx, vy);
      const rad = Math.min(22, segLen * 0.38, entryDx * 0.88, Math.abs(dy) * 0.72);
      const p1x = bx - (vx / segLen) * rad;
      const p1y = ey - (vy / segLen) * rad;
      const p2x = bx + sgX * rad;
      return `M${r2(sx)},${r2(sy)} L${r2(tx)},${r2(sy)} L${r2(p1x)},${r2(p1y)} Q${r2(bx)},${r2(ey)} ${r2(p2x)},${r2(ey)} L${r2(ex)},${r2(ey)}`;
    }
    const stem = right ? 13 : -13;
    const spx = sx + stem;
    const dy = ey - sy;
    if (Math.abs(dy) < 0.8) return `M${r2(sx)},${r2(sy)} H${r2(ex)}`;
    const availX = Math.abs(ex - spx);
    const rad = Math.min(8, Math.abs(dy) / 2, availX / 2);
    const sgY = dy > 0 ? 1 : -1;
    const sgX = right ? 1 : -1;
    return `M${r2(sx)},${r2(sy)} H${r2(spx)} V${r2(ey - sgY * rad)} Q${r2(spx)},${r2(ey)} ${r2(spx + sgX * rad)},${r2(ey)} H${r2(ex)}`;
  }

  // 计算矩形中心沿方向 (tx, ty) 射出与外扩边界的交点（用于原版 XMind 联系锚点自动贴边）
  function boxEdgePoint(box, tx, ty, pad = 2) {
    const cx = box.x + box.w / 2;
    const cy = box.y + box.h / 2;
    const hw = box.w / 2 + pad;
    const hh = box.h / 2 + pad;
    const dx = tx - cx;
    const dy = ty - cy;
    if (Math.abs(dx) < 0.001 && Math.abs(dy) < 0.001) return { x: r2(cx + hw), y: r2(cy) };
    const sx = Math.abs(dx) > 0.001 ? hw / Math.abs(dx) : Infinity;
    const sy = Math.abs(dy) > 0.001 ? hh / Math.abs(dy) : Infinity;
    const t = Math.min(sx, sy);
    return { x: r2(cx + dx * t), y: r2(cy + dy * t) };
  }

  // 计算主题间「联系」三次贝塞尔曲线几何（支持钢笔双控制柄自定义曲度）
  function computeRelationGeometry(rel, boxMap) {
    if (!rel || !boxMap) return null;
    const a = boxMap.get(rel.fromId);
    const b = boxMap.get(rel.toId);
    if (!a || !b || a.id === b.id) return null;
    const acx = a.x + a.w / 2, acy = a.y + a.h / 2;
    const bcx = b.x + b.w / 2, bcy = b.y + b.h / 2;
    const vdx = bcx - acx, vdy = bcy - acy;
    const dist = Math.max(1, Math.hypot(vdx, vdy));
    const ux = vdx / dist, uy = vdy / dist;
    // 默认给出自然优美的弯弧偏移，贴合原版 XMind 初始联系形态
    const arc = Math.max(38, Math.min(110, dist * 0.32));
    const nx = -uy, ny = ux;
    const hasCp1 = rel.cp1 && Number.isFinite(rel.cp1.dx) && Number.isFinite(rel.cp1.dy);
    const hasCp2 = rel.cp2 && Number.isFinite(rel.cp2.dx) && Number.isFinite(rel.cp2.dy);
    const cp1Off = hasCp1
      ? { dx: rel.cp1.dx, dy: rel.cp1.dy }
      : { dx: r2(ux * dist * 0.28 + nx * arc), dy: r2(uy * dist * 0.28 + ny * arc) };
    const cp2Off = hasCp2
      ? { dx: rel.cp2.dx, dy: rel.cp2.dy }
      : { dx: r2(-ux * dist * 0.28 + nx * arc), dy: r2(-uy * dist * 0.28 + ny * arc) };

    const p0 = boxEdgePoint(a, acx + cp1Off.dx, acy + cp1Off.dy, 2);
    const p3 = boxEdgePoint(b, bcx + cp2Off.dx, bcy + cp2Off.dy, 4);
    const c1 = { x: r2(p0.x + cp1Off.dx), y: r2(p0.y + cp1Off.dy) };
    const c2 = { x: r2(p3.x + cp2Off.dx), y: r2(p3.y + cp2Off.dy) };
    const d = `M${p0.x},${p0.y} C${c1.x},${c1.y} ${c2.x},${c2.y} ${p3.x},${p3.y}`;
    // 三次贝塞尔中点 t = 0.5
    const mid = {
      x: r2(0.125 * p0.x + 0.375 * c1.x + 0.375 * c2.x + 0.125 * p3.x),
      y: r2(0.125 * p0.y + 0.375 * c1.y + 0.375 * c2.y + 0.125 * p3.y),
    };
    // 末端切线方向（用于绘制箭头）
    let tx = p3.x - c2.x, ty = p3.y - c2.y;
    if (Math.hypot(tx, ty) < 1) { tx = p3.x - p0.x; ty = p3.y - p0.y; }
    const tlen = Math.max(0.001, Math.hypot(tx, ty));
    const ax = tx / tlen, ay = ty / tlen;
    const alen = 9.5, aw = 5.2;
    const bx1 = r2(p3.x - ax * alen + (-ay) * aw), by1 = r2(p3.y - ay * alen + ax * aw);
    const bx2 = r2(p3.x - ax * alen - (-ay) * aw), by2 = r2(p3.y - ay * alen - ax * aw);
    const arrowD = `M${bx1},${by1} L${p3.x},${p3.y} L${bx2},${by2}`;
    return { p0, p3, c1, c2, cp1Off, cp2Off, d, mid, arrowD };
  }
  function layoutFullMind(mind) {
    const data = mind && mind.root ? mind : newFullMind();
    const skin = MIND_SKINS[data.skin] || MIND_SKINS.vital;
    const structure = data.structure === 'balanced' ? 'balanced' : 'right';
    const fontKey = mindFont(data);
    const ctx = measureCtx();
    const boxes = [];
    const links = [];
    const mcache = new Map();
    const measure = (node, level) => {
      if (mcache.has(node)) return mcache.get(node);
      const st = skin.sketch ? FULL_MIND_SKETCH_LV[Math.min(level, 2)] : FULL_MIND_LV[Math.min(level, 2)];
      const isBold = node.bold != null ? !!node.bold : !!st.bold;
      ctx.font = fontCss(fontKey, st.size, isBold);
      const minW = Math.max(8, st.minW || 8);
      const customW = Number.isFinite(node.maxW) && node.maxW >= minW ? Math.min(1600, Math.round(node.maxW)) : 0;
      const effMaxW = customW || st.maxW;
      const lines = wrapMindLines(node.text || ' ', ctx, effMaxW);
      // 始终按实际文字自适应宽度（最小为默认 minW），绝不留多余空框，严格遵循取消同级主题对齐
      const tw = Math.max(minW, ...lines.map((l) => ctx.measureText(l || ' ').width));
      const lh = r2(st.size * 1.4);
      // 预留 2px 亚像素渲染余量，避免 DOM 与 Canvas 测宽微小差异导致文字贴边
      const res = {
        w: Math.ceil(tw + st.px * 2 + 2),
        h: Math.ceil(lines.length * lh + st.py * 2),
        st,
        lh,
        lines,
        isBold,
        effMaxW,
        customW,
        textW: Math.ceil(tw),
      };
      mcache.set(node, res);
      return res;
    };
    const vgapOf = (level) => (level === 0 ? 20 : level === 1 ? 11 : 6);
    const hgapOf = (level) => (skin.sketch ? (level === 0 ? 72 : level === 1 ? 38 : 30) : (level === 0 ? 68 : level === 1 ? 30 : 24));
    const hcache = new Map();
    const subtreeH = (node, level) => {
      if (hcache.has(node)) return hcache.get(node);
      const m = measure(node, level);
      const kids = node.collapsed ? [] : (node.children || []);
      const vgap = vgapOf(level);
      const subH = kids.reduce((a, c) => a + subtreeH(c, level + 1), 0) + Math.max(0, kids.length - 1) * vgap;
      const h = Math.max(m.h, subH);
      hcache.set(node, h);
      return h;
    };
    const placeBranch = (node, level, anchorX, yTop, color, dir, parentId) => {
      const m = measure(node, level);
      const kids = node.collapsed ? [] : (node.children || []);
      const vgap = vgapOf(level);
      const hgap = hgapOf(level);
      const sub = kids.map((c) => subtreeH(c, level + 1));
      const subH = sub.reduce((a, b) => a + b, 0) + Math.max(0, kids.length - 1) * vgap;
      const blockH = Math.max(m.h, subH);
      const y = yTop + (blockH - m.h) / 2;
      const x = dir === 1 ? anchorX : anchorX - m.w;
      const hasChildren = !!(node.children && node.children.length);
      const box = {
        id: node.id, parentId, node, text: node.text, lines: m.lines, level, dir,
        x: r2(x), y: r2(y), w: m.w, h: m.h, st: m.st, lh: m.lh, isBold: m.isBold,
        effMaxW: m.effMaxW, customW: m.customW, textW: m.textW,
        color, collapsed: !!node.collapsed, hasChildren,
        hiddenCount: node.collapsed ? countMindDescendants(node) : 0,
      };
      boxes.push(box);
      let cy = yTop + (blockH - subH) / 2;
      const nextAnchor = dir === 1 ? x + m.w + hgap : x - hgap;
      kids.forEach((c, i) => {
        const cb = placeBranch(c, level + 1, nextAnchor, cy, color, dir, node.id);
        links.push({ from: box, to: cb, dir, color: skin.branches ? color : (skin.line || '#2541D9') });
        cy += sub[i] + vgap;
      });
      return box;
    };

    const root = data.root;
    const rm = measure(root, 0);
    const rootKids = root.collapsed ? [] : (root.children || []);
    const rightKids = [];
    const leftKids = [];
    if (structure === 'balanced' && rootKids.length > 1) {
      const split = Math.ceil(rootKids.length / 2);
      rootKids.forEach((c, i) => {
        if (c.side === 'left') leftKids.push({ node: c, idx: i });
        else if (c.side === 'right') rightKids.push({ node: c, idx: i });
        else if (i < split) rightKids.push({ node: c, idx: i });
        else leftKids.push({ node: c, idx: i });
      });
    } else {
      rootKids.forEach((c, i) => rightKids.push({ node: c, idx: i }));
    }

    const vgap0 = vgapOf(0);
    const hgap0 = hgapOf(0);
    const sumSideH = (arr) => arr.reduce((a, item) => a + subtreeH(item.node, 1), 0) + Math.max(0, arr.length - 1) * vgap0;
    const rightH = sumSideH(rightKids);
    const leftH = sumSideH(leftKids);
    const totalH = Math.max(rm.h, rightH, leftH);
    const rootBox = {
      id: root.id, parentId: null, node: root, text: root.text, lines: rm.lines, level: 0, dir: 0,
      x: 0, y: r2((totalH - rm.h) / 2), w: rm.w, h: rm.h, st: rm.st, lh: rm.lh, isBold: rm.isBold,
      effMaxW: rm.effMaxW, customW: rm.customW, textW: rm.textW,
      color: skin.line || '#2541D9', collapsed: !!root.collapsed,
      hasChildren: !!(root.children && root.children.length),
      hiddenCount: root.collapsed ? countMindDescendants(root) : 0,
    };
    boxes.push(rootBox);

    let ry = (totalH - rightH) / 2;
    for (const item of rightKids) {
      const cc = skin.branches ? skin.branches[item.idx % skin.branches.length] : (skin.line || '#2541D9');
      const cb = placeBranch(item.node, 1, rootBox.x + rootBox.w + hgap0, ry, cc, 1, root.id);
      links.push({ from: rootBox, to: cb, dir: 1, color: cc });
      ry += subtreeH(item.node, 1) + vgap0;
    }

    let ly = (totalH - leftH) / 2;
    for (const item of leftKids) {
      const cc = skin.branches ? skin.branches[item.idx % skin.branches.length] : (skin.line || '#2541D9');
      const cb = placeBranch(item.node, 1, rootBox.x - hgap0, ly, cc, -1, root.id);
      links.push({ from: rootBox, to: cb, dir: -1, color: cc });
      ly += subtreeH(item.node, 1) + vgap0;
    }

    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const b of boxes) {
      minX = Math.min(minX, b.x);
      minY = Math.min(minY, b.y);
      maxX = Math.max(maxX, b.x + b.w);
      maxY = Math.max(maxY, b.y + b.h);
    }
    if (!Number.isFinite(minX)) { minX = 0; minY = 0; maxX = 200; maxY = 80; }
    const ox = -minX, oy = -minY;
    for (const b of boxes) { b.x = r2(b.x + ox); b.y = r2(b.y + oy); }
    return { boxes, links, w: Math.ceil(maxX - minX), h: Math.ceil(maxY - minY), skin, structure, fontKey };
  }
  function renderFullMind(mind, container, opt) {
    opt = opt || {};
    const m = opt.layout || layoutFullMind(mind);
    const skin = m.skin;
    const selSet = opt.selIds instanceof Set ? opt.selIds : new Set(opt.sel ? [opt.sel] : []);
    const stage = document.createElement('div');
    stage.className = 'fm-stage' + (skin.sketch ? ' fm-sketch' : '');
    stage.style.width = m.w + 'px';
    stage.style.height = m.h + 'px';
    stage.style.fontFamily = (FONTS[m.fontKey] || FONTS.sans).css + ', sans-serif';

    const svg = document.createElementNS(SVGNS, 'svg');
    svg.setAttribute('width', Math.max(1, m.w));
    svg.setAttribute('height', Math.max(1, m.h));
    svg.className.baseVal = 'fm-links';
    svg.style.cssText = 'position:absolute;left:0;top:0;overflow:visible;pointer-events:none';
    if (skin.sketch) {
      renderSketchMind(svg, m);
    } else {
      for (const l of m.links) {
        const p = document.createElementNS(SVGNS, 'path');
        p.setAttribute('d', fullMindLinkPath(l.from, l.to, l.dir));
        p.setAttribute('fill', 'none');
        p.setAttribute('stroke', l.color);
        p.setAttribute('stroke-width', l.from.level === 0 ? '2.2' : '1.8');
        p.setAttribute('stroke-linecap', 'round');
        p.setAttribute('stroke-linejoin', 'round');
        svg.appendChild(p);
      }
    }
    stage.appendChild(svg);

    for (const b of m.boxes) {
      const d = document.createElement('div');
      const isSel = !opt.exportMode && selSet.has(b.id);
      d.className = 'fmn lv' + Math.min(b.level, 2) + (isSel ? ' sel' : '') + (b.dir === -1 ? ' dir-left' : '');
      d.dataset.nid = b.id;
      d.dataset.level = String(b.level);
      d.style.left = b.x + 'px';
      d.style.top = b.y + 'px';
      d.style.width = b.w + 'px';
      d.style.minHeight = b.h + 'px';
      d.style.padding = `${b.st.py}px ${b.st.px}px`;
      d.style.fontSize = b.st.size + 'px';
      d.style.lineHeight = b.lh + 'px';
      d.style.fontWeight = b.isBold ? 700 : 400;
      d.style.borderRadius = b.st.r + 'px';

      if (skin.sketch) {
        d.style.color = b.node.color || (b.level === 1 ? b.color : skin.rootText);
        if (b.node.bg) d.style.background = b.node.bg;
      } else if (b.level === 0) {
        d.style.background = b.node.bg || skin.root;
        d.style.color = b.node.color || skin.rootText;
        if (skin.rootBorder) d.style.boxShadow = `inset 0 0 0 2px ${skin.rootBorder}`;
      } else if (b.level === 1) {
        d.style.background = b.node.bg || (skin.branches ? b.color : skin.l1);
        d.style.color = b.node.color || skin.l1Text;
        if (skin.l1Border) d.style.boxShadow = `inset 0 0 0 1.5px ${skin.l1Border}`;
      } else {
        d.style.color = b.node.color || '#1A1A1A';
        if (b.node.bg) d.style.background = b.node.bg;
      }
      d.textContent = b.lines.join('\n');
      stage.appendChild(d);

      // 选中单个主题时显示左右边缘伸缩把手（任意主题均可拖动扩大或缩小宽度，双击恢复自动宽度）
      if (!opt.exportMode && isSel && selSet.size === 1) {
        for (const side of ['l', 'r']) {
          const rz = document.createElement('div');
          rz.className = 'fm-rz fm-rz-' + side;
          rz.dataset.rzNid = b.id;
          rz.dataset.rzSide = side;
          rz.title = '左右拖动调整主题宽度 · 双击恢复默认';
          rz.style.left = r2(side === 'l' ? b.x - 5 : b.x + b.w - 3) + 'px';
          rz.style.top = r2(b.y) + 'px';
          rz.style.height = r2(b.h) + 'px';
          stage.appendChild(rz);
        }
      }

      if (!opt.exportMode && b.hasChildren && b.level >= 1) {
        const fold = document.createElement('button');
        fold.type = 'button';
        fold.className = 'fm-fold' + (b.collapsed ? ' collapsed' : '');
        fold.dataset.foldNid = b.id;
        fold.title = b.collapsed ? `展开 ${b.hiddenCount} 个子主题 (⌘/)` : '折叠子主题 (⌘/)';
        fold.textContent = b.collapsed ? String(b.hiddenCount) : '−';
        const fx = b.dir === -1 ? b.x - 21 : b.x + b.w + 3;
        fold.style.left = r2(fx) + 'px';
        fold.style.top = r2(b.y + b.h / 2 - 9) + 'px';
        fold.style.borderColor = b.color || '#2541D9';
        fold.style.color = b.collapsed ? '#FFFFFF' : (b.color || '#2541D9');
        if (b.collapsed) fold.style.background = b.color || '#2541D9';
        stage.appendChild(fold);
      }
    }

    // 主题间「联系（Relationship）」图层（位于主题上方，支持虚线箭头、选中光晕、原版钢笔双控制柄与标签文字）
    const rels = Array.isArray(mind && mind.relations) ? mind.relations : [];
    if (rels.length) {
      const boxMap = new Map(m.boxes.map((b) => [b.id, b]));
      const selRelId = !opt.exportMode ? (opt.selRelId || '') : '';
      const relSvg = document.createElementNS(SVGNS, 'svg');
      relSvg.setAttribute('width', Math.max(1, m.w));
      relSvg.setAttribute('height', Math.max(1, m.h));
      relSvg.className.baseVal = 'fm-rel-svg';
      relSvg.style.cssText = 'position:absolute;left:0;top:0;overflow:visible;pointer-events:none;z-index:8';

      for (const rel of rels) {
        const geo = computeRelationGeometry(rel, boxMap);
        if (!geo) continue;
        const isSel = !opt.exportMode && selRelId === rel.id;
        const strokeCol = rel.color || '#4A90E2';
        const g = document.createElementNS(SVGNS, 'g');
        g.setAttribute('class', 'fm-rel-group' + (isSel ? ' sel' : ''));
        g.dataset.relId = rel.id;

        // 选中态外层浅蓝柔光带（1:1 复刻原版 XMind 选中联系效果）
        if (isSel) {
          const halo = document.createElementNS(SVGNS, 'path');
          halo.setAttribute('class', 'fm-rel-halo');
          halo.setAttribute('d', geo.d);
          halo.setAttribute('fill', 'none');
          halo.setAttribute('stroke', 'rgba(76, 166, 255, 0.36)');
          halo.setAttribute('stroke-width', '11');
          halo.setAttribute('stroke-linecap', 'round');
          g.appendChild(halo);
        }

        // 透明加宽命中热区（方便点击选中与双击改字）
        if (!opt.exportMode) {
          const hit = document.createElementNS(SVGNS, 'path');
          hit.setAttribute('class', 'fm-rel-hit');
          hit.dataset.relId = rel.id;
          hit.setAttribute('d', geo.d);
          hit.setAttribute('fill', 'none');
          hit.setAttribute('stroke', 'transparent');
          hit.setAttribute('stroke-width', '16');
          hit.setAttribute('stroke-linecap', 'round');
          hit.style.pointerEvents = 'stroke';
          hit.style.cursor = 'pointer';
          g.appendChild(hit);
        }

        const line = document.createElementNS(SVGNS, 'path');
        line.setAttribute('class', 'fm-rel-line');
        line.setAttribute('d', geo.d);
        line.setAttribute('fill', 'none');
        line.setAttribute('stroke', isSel ? '#4CA6FF' : strokeCol);
        line.setAttribute('stroke-width', '2.2');
        line.setAttribute('stroke-dasharray', '6.5 4.5');
        line.setAttribute('stroke-linecap', 'round');
        g.appendChild(line);

        const arrow = document.createElementNS(SVGNS, 'path');
        arrow.setAttribute('class', 'fm-rel-arrow');
        arrow.setAttribute('d', geo.arrowD);
        arrow.setAttribute('fill', 'none');
        arrow.setAttribute('stroke', isSel ? '#4CA6FF' : strokeCol);
        arrow.setAttribute('stroke-width', '2.2');
        arrow.setAttribute('stroke-linecap', 'round');
        arrow.setAttribute('stroke-linejoin', 'round');
        g.appendChild(arrow);

        // 选中时显示原版钢笔控制柄（切线 + 起终点圆点 + 双蓝色小方块曲度手柄）
        if (isSel) {
          const tan1 = document.createElementNS(SVGNS, 'line');
          tan1.setAttribute('class', 'fm-rel-tan fm-rel-tan1');
          tan1.setAttribute('x1', geo.p0.x); tan1.setAttribute('y1', geo.p0.y);
          tan1.setAttribute('x2', geo.c1.x); tan1.setAttribute('y2', geo.c1.y);
          tan1.setAttribute('stroke', '#58B4FF');
          tan1.setAttribute('stroke-width', '1.4');
          g.appendChild(tan1);

          const tan2 = document.createElementNS(SVGNS, 'line');
          tan2.setAttribute('class', 'fm-rel-tan fm-rel-tan2');
          tan2.setAttribute('x1', geo.p3.x); tan2.setAttribute('y1', geo.p3.y);
          tan2.setAttribute('x2', geo.c2.x); tan2.setAttribute('y2', geo.c2.y);
          tan2.setAttribute('stroke', '#58B4FF');
          tan2.setAttribute('stroke-width', '1.4');
          g.appendChild(tan2);

          for (const [cls, pt] of [['fm-rel-end1', geo.p0], ['fm-rel-end2', geo.p3]]) {
            const dot = document.createElementNS(SVGNS, 'circle');
            dot.setAttribute('class', 'fm-rel-end ' + cls);
            dot.setAttribute('cx', pt.x); dot.setAttribute('cy', pt.y); dot.setAttribute('r', '4.8');
            dot.setAttribute('fill', '#4CA6FF');
            dot.setAttribute('stroke', '#FFFFFF');
            dot.setAttribute('stroke-width', '2');
            g.appendChild(dot);
          }

          for (const [which, pt] of [['cp1', geo.c1], ['cp2', geo.c2]]) {
            const sq = document.createElementNS(SVGNS, 'rect');
            sq.setAttribute('class', 'fm-rel-cp fm-rel-' + which);
            sq.dataset.relId = rel.id;
            sq.dataset.cp = which;
            sq.setAttribute('x', r2(pt.x - 5));
            sq.setAttribute('y', r2(pt.y - 5));
            sq.setAttribute('width', '10');
            sq.setAttribute('height', '10');
            sq.setAttribute('rx', '1.5');
            sq.setAttribute('fill', '#4CA6FF');
            sq.setAttribute('stroke', '#FFFFFF');
            sq.setAttribute('stroke-width', '2');
            sq.style.pointerEvents = 'all';
            sq.style.cursor = 'grab';
            g.appendChild(sq);
          }
        }

        relSvg.appendChild(g);

        // 联系中点文字标签（默认留空不显示，用户主动输入文字时才展示）
        const textVal = rel.text == null ? '' : String(rel.text);
        if (textVal.trim()) {
          const lb = document.createElement('div');
          lb.className = 'fm-rel-label' + (isSel ? ' sel' : '');
          lb.dataset.relId = rel.id;
          lb.style.cssText = `position:absolute;left:${geo.mid.x}px;top:${geo.mid.y}px;transform:translate(-50%,-50%);z-index:9;padding:2px 7px;border-radius:5px;font-size:13px;font-weight:500;line-height:1.3;color:#1A1A1A;white-space:nowrap;`;
          lb.textContent = textVal;
          stage.appendChild(lb);
        }
      }
      stage.appendChild(relSvg);
    }

    if (container) container.appendChild(stage);
    return { stage, layout: m };
  }

  function newTitle(existing) {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const base = `笔记 ${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 ${pad(d.getHours())}.${pad(d.getMinutes())}`;
    const set = new Set(existing || []);
    if (!set.has(base)) return base;
    let i = 1;
    while (set.has(`${base}（${i}）`)) i++;
    return `${base}（${i}）`;
  }
  function newDoc(existingTitles, margin) {
    return { format: 1, id: uid(), title: newTitle(existingTitles), created: Date.now(), modified: Date.now(), minPages: 1, margin: margin || 'narrow', items: [], strokes: [], images: [], notes: [] };
  }

  window.Core = {
    MM, PAGE, FONTS, ROW_H, ROW_GAP, applyGrid, removeGrid, GRID_COLOR, HL_COLORS, HL_STANDARD_COLORS, PEN_COLORS, TOOL_STANDARD_COLORS, PEN_WIDTHS, HL_WIDTHS, HL_LEVELS, hexA,
    fontCss, uid, r2, countChars, normalizeText, ensureFont, layoutChars, lockBlockData, rowGap, lsOf,
    charStyles, stylesToRuns, lockedStyle, lineSize, baseStyle,
    computeLayout, findAnchor, strokeAnchorY, anchorStroke, absPoints, repairAnchors,
    strokePathD, makeStrokeEl, pagesNeeded, renderLockedBlock, newDoc, SVGNS,
    setCustomFonts, loadCustomFont, MIND_SKINS, mindFont, mindLayout, renderMind, newMind, mindFitView, mindView, mdToTree, looksLikeMarkdown, parseMindOutline, mindMarkdown,
    newFullMind, isDefaultFullMind, hasFullMindContent, countMindDescendants, layoutFullMind, renderFullMind, computeRelationGeometry,
    MARGINS, setMargin, anchorImage, imageTop, renderImage, layoutImageBox, anchorNote, noteTop, renderNote,
  };
})();
