/* 笔记软件 编辑器 */
(function () {
  const C = window.Core;
  const spacing = window.NoteSpacing;
  const { PAGE } = C;
  const $ = (s) => document.querySelector(s);
  function el(tag, cls, html) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html != null) e.innerHTML = html;
    return e;
  }

  const scroller = $('#scroller'), sizer = $('#sizer'), paper = $('#paper'), pagesEl = $('#pages');
  const topbar = $('#topbar');
  // 主工具栏已外置至独立伴生「NotePro-Next 控制器」，主窗口不再使用顶部悬浮抽屉，仅常驻侧边栏与「…」杂项。
  const noteDrawer = { hide() {}, scheduleHide() {}, show() {} };

  const textLayer = $('#textlayer'), ink = $('#inklayer'), overlay = $('#overlay'), ui = $('#uilayer');

  // 主工具栏 25 个快捷槽位，每个槽位均可自定义为任意单字符裸键（如 QWER / WASD / 数字键等），未编辑的默认为空，文字输入时不拦截。
  const TOOL_SLOT_COUNT = 25;
  const LEGACY_DEFAULT_13_KEYS = [
    ['Backquote', '~'], ['Digit1', '1'], ['Digit2', '2'], ['Digit3', '3'], ['Digit4', '4'], ['Digit5', '5'], ['Digit6', '6'],
    ['Digit7', '7'], ['Digit8', '8'], ['Digit9', '9'], ['Digit0', '0'], ['Minus', '-'], ['Equal', '+'],
  ];
  const DEFAULT_TOOL_KEY_SLOTS = Array.from({ length: TOOL_SLOT_COUNT }, () => ['', '']);
  const TOOL_KEY_SLOTS = (() => {
    const saved = Store.pref('toolSlotKeysV1');
    const slots = DEFAULT_TOOL_KEY_SLOTS.map((p) => p.slice());
    const hadSaved = Array.isArray(saved) && saved.length > 0;
    if (hadSaved) {
      const n = Math.min(saved.length, TOOL_SLOT_COUNT);
      for (let i = 0; i < n; i += 1) {
        const pair = saved[i];
        if (Array.isArray(pair) && typeof pair[0] === 'string' && typeof pair[1] === 'string') {
          slots[i] = [pair[0], pair[1].slice(0, 4)];
        }
      }
    }
    // 2.27 升级：从 13 槽平滑扩至 20 槽；保留用户已改键位（如 QWERASDFZXC），清空前 13 槽仍为旧默认 ~ 1-0 - + 的未编辑键位，新增 7 槽默认为空
    if (!Store.pref('slotKeysExpandV227')) {
      if (hadSaved) {
        for (let i = 0; i < Math.min(LEGACY_DEFAULT_13_KEYS.length, TOOL_SLOT_COUNT); i += 1) {
          if (slots[i][0] && slots[i][0] === LEGACY_DEFAULT_13_KEYS[i][0]) {
            slots[i] = ['', ''];
          }
        }
      }
      Store.pref('toolSlotKeysV1', slots.map((p) => [p[0], p[1]]));
      Store.pref('slotKeysExpandV227', 1);
    }
    return slots;
  })();
  function saveSlotKeys() {
    Store.pref('toolSlotKeysV1', TOOL_KEY_SLOTS.map((p) => [p[0], p[1]]));
    if (typeof syncKeys === 'function') syncKeys();
  }
  function setSlotKey(index, code, label) {
    const idx = Number(index);
    if (!Number.isInteger(idx) || idx < 0 || idx >= TOOL_KEY_SLOTS.length) return;
    const nextCode = typeof code === 'string' ? code.trim() : '';
    const nextLabel = nextCode ? String(label || '').trim().slice(0, 4) : '';
    if (nextCode) {
      for (let i = 0; i < TOOL_KEY_SLOTS.length; i += 1) {
        if (i !== idx && TOOL_KEY_SLOTS[i][0] === nextCode) {
          TOOL_KEY_SLOTS[i] = ['', ''];
        }
      }
    }
    TOOL_KEY_SLOTS[idx] = [nextCode, nextLabel];
    saveSlotKeys();
    renderTools();
  }
  function resetSlotKeys() {
    for (let i = 0; i < DEFAULT_TOOL_KEY_SLOTS.length; i += 1) {
      TOOL_KEY_SLOTS[i] = DEFAULT_TOOL_KEY_SLOTS[i].slice();
    }
    saveSlotKeys();
    renderTools();
  }
  function matchToolSlotIndex(e) {
    if (!e || e.metaKey || e.ctrlKey || e.altKey) return -1;
    // 字母键要求未按 Shift，防止干扰需要 Shift 的操作；符号/数字键保持兼容
    if (/^Key[A-Z]$/.test(e.code) && e.shiftKey) return -1;
    return TOOL_KEY_SLOTS.findIndex(([code]) => code && code === e.code);
  }
  const TOOL_DEFS = [
    { id: 'pen1', name: '钢笔', icon: 'ti-ballpen' },
    { id: 'exam', name: '考场场景', icon: 'ti-video' },
    { id: 'note', name: '批注', icon: 'ti-text-plus' },
    { id: 'hl', name: '混合标记', icon: 'ti-highlight' },
    { id: 'hl2', name: '混合标记副本', icon: 'ti-highlight', cloneOf: 'hl' },
    { id: 'laser', name: '镭射', icon: 'ti-point' },
    { id: 'hand', name: '导航', icon: 'ti-hand-finger' },
    { id: 'eraser', name: '橡皮擦', icon: 'ti-eraser' },
    { id: 'text', name: '文本', icon: 'ti-typography' },
    { id: 'anno', name: '标注', icon: 'ti-scribble' },
    { id: 'straight', name: '拉直笔', icon: 'ti-line' },
    { id: 'action-mind-space', name: '上课白板', icon: 'ti-chalkboard', action: 'toggleMindSpace' },
    { id: 'action-browser', name: '浏览器', icon: 'ti-world', action: 'toggleBrowser' },
    { id: 'action-new-note', name: '新建笔记', icon: 'ti-file-plus', action: 'newNote' },
    { id: 'action-pdf', name: 'PDF 资料库', icon: 'ti-file-type-pdf', action: 'pdfLibrary' },
    { id: 'action-wechat', name: '课后分享', icon: 'ti-upload', action: 'sendWechat' },
    { id: 'action-record', name: '视频采集', icon: 'ti-circle-dot', action: 'toggleRecord' },
    { id: 'action-player', name: '视频播放器', icon: 'ti-player-play', action: 'openPlayer' },
    { id: 'action-timer-start', name: '计时开始/暂停', icon: 'ti-player-play', action: 'timerToggleStart' },
    { id: 'action-timer-reset', name: '计时归零', icon: 'ti-rotate', action: 'timerReset' },
    { id: 'action-timer-mode', name: '倒计时/正计时', icon: 'ti-hourglass-high', action: 'timerToggleMode' },
    { id: 'action-timer-lap', name: '计时分圈', icon: 'ti-flag', action: 'timerLap' },
    { id: 'action-timer-copy-laps', name: '复制分段计时', icon: 'ti-clipboard-copy', action: 'timerCopyLaps' },
    { id: 'action-timer-edit', name: '计时设置时间', icon: 'ti-clock-edit', action: 'timerEdit' },
    { id: 'action-sidebar', name: '侧边栏', icon: 'ti-layout-sidebar-left-expand', action: 'toggleSidebar' },
    { id: 'sketch', name: '手绘画板（封存）', icon: 'ti-vector-bezier' },
    { id: 'action-inline-mind', name: '页内导图块（封存）', icon: 'ti-sitemap', action: 'insertMind' },
    { id: 'action-xmind', name: '打开外部 XMind', icon: 'ti-bulb', action: 'switchXmind' },
  ];
  // 固定 20 个自定义快捷键槽位 + 3 个固定槽位 + 调整按钮；手绘画板、旧页内导图块（封存）与混合标记副本不自动上栏。
  const sketchTool = TOOL_DEFS.find((x) => x.id === 'sketch');
  const EXCLUDED_AUTO_FILL_TOOLS = new Set(['sketch', 'action-inline-mind', 'hl2']);
  const DEFAULT_TOOL_ORDER = ['pen1', 'exam', 'note', 'hl', 'laser', 'hand', 'eraser', 'anno'];
  const defaultFullToolOrder = () => {
    const base = DEFAULT_TOOL_ORDER.slice();
    for (const def of TOOL_DEFS) {
      if (EXCLUDED_AUTO_FILL_TOOLS.has(def.id) || base.includes(def.id)) continue;
      if (base.length >= TOOL_KEY_SLOTS.length) break;
      base.push(def.id);
    }
    return base;
  };
  const toolDef = (id) => TOOL_DEFS.find((x) => x.id === id);
  const savedToolOrder = Store.pref('toolOrderV1');
  let cleanedToolOrder = Array.isArray(savedToolOrder) ? savedToolOrder.filter((id, i, a) => toolDef(id) && a.indexOf(id) === i).slice(0, TOOL_KEY_SLOTS.length) : [];
  let initialToolOrder = cleanedToolOrder.length ? cleanedToolOrder : defaultFullToolOrder();
  // 首次升级到裸键工具栏时，把文字工具移入隐藏区；双击空白仍能直接新建文字块。
  if (!Store.pref('hideTextToolV1')) {
    initialToolOrder = initialToolOrder.filter((id) => id !== 'text');
    Store.pref('toolOrderV1', initialToolOrder);
    Store.pref('hideTextToolV1', 1);
  }
  // 2.18 升级：移除已合并到分享体系的旧「提取录制链接」槽位（如原工具栏有占位则平滑替换为「思维导图」）
  if (!Store.pref('toolbarMergeV218')) {
    if (Array.isArray(savedToolOrder) && savedToolOrder.includes('action-meeting-link')) {
      const migrated = savedToolOrder
        .map((id) => (id === 'action-meeting-link' ? 'action-mind-space' : id))
        .filter((id, i, a) => toolDef(id) && a.indexOf(id) === i)
        .slice(0, TOOL_KEY_SLOTS.length);
      if (migrated.length) initialToolOrder = migrated;
      Store.pref('toolOrderV1', initialToolOrder);
    }
    Store.pref('toolbarMergeV218', 1);
  }
  const FIXED_TOOL_SLOTS = 3;
  const TOOLS = initialToolOrder.map(toolDef);
  const savedFixedOrder = Store.pref('fixedToolOrderV1');
  const initialFixedOrder = Array.isArray(savedFixedOrder)
    ? savedFixedOrder
      .filter((id, i, a) => toolDef(id) && a.indexOf(id) === i && !TOOLS.some((t) => t.id === id))
      .slice(0, FIXED_TOOL_SLOTS)
    : [];
  const FIXED_TOOLS = initialFixedOrder.map(toolDef);
  // 2.27 升级：保留已有快捷栏与固定栏排序，将待选仓库中的未封存常规按钮自动依次补进 20 快捷槽空位
  if (!Store.pref('autoFillToolsV227')) {
    for (const def of TOOL_DEFS) {
      if (EXCLUDED_AUTO_FILL_TOOLS.has(def.id)) continue;
      if (TOOLS.some((t) => t.id === def.id) || FIXED_TOOLS.some((t) => t.id === def.id)) continue;
      if (TOOLS.length >= TOOL_KEY_SLOTS.length) break;
      TOOLS.push(def);
    }
    Store.pref('toolOrderV1', TOOLS.map((x) => x.id));
    Store.pref('autoFillToolsV227', 1);
  }
  // 2.30 升级：若快捷槽仍有空位，自动将「无痕浏览器」加入工具栏方便一键开启
  if (!Store.pref('autoFillBrowserV230')) {
    const brDef = toolDef('action-browser');
    if (brDef && !TOOLS.some((t) => t.id === brDef.id) && !FIXED_TOOLS.some((t) => t.id === brDef.id) && TOOLS.length < TOOL_KEY_SLOTS.length) {
      TOOLS.push(brDef);
      Store.pref('toolOrderV1', TOOLS.map((x) => x.id));
    }
    Store.pref('autoFillBrowserV230', 1);
  }
  // 2.40 升级：将 5 个考场计时器联动按钮作为标准工具栏按钮自动补入快捷槽（保留原顺序与键位）
  if (!Store.pref('autoFillExamTimerV240')) {
    const timerToolIds = ['action-timer-start', 'action-timer-reset', 'action-timer-mode', 'action-timer-lap', 'action-timer-edit'];
    let changed = false;
    for (const tid of timerToolIds) {
      const def = toolDef(tid);
      if (!def || TOOLS.some((t) => t.id === def.id) || FIXED_TOOLS.some((t) => t.id === def.id)) continue;
      if (TOOLS.length >= TOOL_KEY_SLOTS.length) break;
      TOOLS.push(def);
      changed = true;
    }
    if (changed) Store.pref('toolOrderV1', TOOLS.map((x) => x.id));
    Store.pref('autoFillExamTimerV240', 1);
  }
  // 2.43 升级：自动将「复制分段计时」补入工具栏空槽（已有顺序与键位不变）
  if (!Store.pref('autoFillTimerCopyLapsV243')) {
    const def = toolDef('action-timer-copy-laps');
    if (def && !TOOLS.some((t) => t.id === def.id) && !FIXED_TOOLS.some((t) => t.id === def.id) && TOOLS.length < TOOL_KEY_SLOTS.length) {
      TOOLS.push(def);
      Store.pref('toolOrderV1', TOOLS.map((x) => x.id));
    }
    Store.pref('autoFillTimerCopyLapsV243', 1);
  }
  const saveToolOrder = () => {
    Store.pref('toolOrderV1', TOOLS.map((x) => x.id));
    Store.pref('fixedToolOrderV1', FIXED_TOOLS.map((x) => x.id));
    if (typeof syncKeys === 'function') syncKeys();
  };
  // 标注的五种：直线、波浪线、着重号（落在锁定文字上按字块吸附）、画圈、方框
  const ANNO_MODES = [['line', 'ti-underline', '直线'], ['wave', 'ti-wave-sine', '波浪线'], ['dot', null, '着重号'], ['circle', 'ti-oval', '画圈'], ['rect', 'ti-rectangle', '方框'], ['arrow', 'ti-arrow-up-right', '箭头'], ['text', 'ti-letter-t', '文字']];
  const ANNO_LINE_W = [2, 3, 4.5];
  const ANNO_TEXT_SIZES = [18, 24, 32]; // 标注文字：小、中、大
  const PEN_TOOLS = ['pen1', 'straight'];
  const HL_TOOLS = ['hl', 'hl2'];
  const NOTE_SIZES = [13, 17, 23];
  const DEFAULT_CFG = {
    pen1: { c: '#000000', si: 6, w: 0 },
    sketch: { c: '#000000', si: 6, w: 1, m: 'arrow' },
    straight: { c: '#000000', si: 6, w: 0 },
    note: { c: '#FF0000', si: 0, s: 1, f: 'qingsong' },
    hl: { c: '#FFFF00', a: 0, w: 1, mode: 'bg' },
    hl2: { c: '#FFA500', a: 0, w: 1, mode: 'bg' },
    laser: { c: '#FF0000', si: 0 },
    text: { font: 'sans', size: 16, ls: spacing.normal, c: '#000000', si: 6 },
    anno: { c: '#FF0000', si: 0, w: 1, m: 'line' },
  };
  const DEFAULT_HL_PRESETS = [
    { id: 'hl-yellow', type: 'bg', c: '#FFFF00', name: '荧光黄' },
    { id: 'hl-orange', type: 'bg', c: '#FFA500', name: '荧光橙' },
    { id: 'hl-pink', type: 'bg', c: '#FF1493', name: '荧光粉' },
    { id: 'line', type: 'ln', ln: 'line', c: '#FF0000', name: '横线' },
    { id: 'wave', type: 'ln', ln: 'wave', c: '#FF0000', name: '波浪线' },
    { id: 'dot', type: 'ln', ln: 'dot', c: '#FF0000', name: '加下点' },
  ];

  const S = {
    doc: null, layout: null, tool: 'pen1', lastTool: 'pen1', zoom: 1, autoFit: true,
    history: [], future: [], cfg: JSON.parse(JSON.stringify(DEFAULT_CFG)),
    showCount: false, editH: {}, edEls: {}, blockSig: {}, chips: {}, inkEls: new Map(), bbox: new Map(),
    sel: null, pageCount: 0, totalH: PAGE.h, saveTimer: null, notes: [],
    mindDoc: null, minds: [], mindHistory: [], mindFuture: [], mindSaveTimer: null,
    slots: Object.assign({ sketch: C.PEN_COLORS.slice(), pen: C.PEN_COLORS.slice(), hl: C.HL_COLORS.slice(), text: C.PEN_COLORS.slice(), note: C.PEN_COLORS.slice(), anno: C.PEN_COLORS.slice(), laser: C.PEN_COLORS.slice() }, Store.pref('slots') || {}),
    hlPresets: [], hlPresets2: [],
  };
  const savedCfg = Store.pref('toolcfg2');
  if (savedCfg) Object.keys(DEFAULT_CFG).forEach((k) => { if (savedCfg[k]) S.cfg[k] = Object.assign({}, DEFAULT_CFG[k], savedCfg[k]); });
  const savedHlPresets = Store.pref('hlPresetsV1');
  S.hlPresets = (Array.isArray(savedHlPresets) && savedHlPresets.length ? savedHlPresets : DEFAULT_HL_PRESETS.map((p, i) => Object.assign({}, p, i < 3 && S.slots.hl[i] ? { c: S.slots.hl[i] } : {})))
    .filter((p, i, a) => p && p.id && ['bg', 'ln'].includes(p.type) && a.findIndex((x) => x.id === p.id) === i).slice(0, 9);
  if (S.hlPresets.length < 6) S.hlPresets = DEFAULT_HL_PRESETS.map((p) => Object.assign({}, p));
  S.slots.hlmix = S.hlPresets.map((p) => p.c);
  if (!S.hlPresets.find((p) => p.id === S.cfg.hl.hp)) S.cfg.hl.hp = S.hlPresets[0].id;
  const firstHlPreset = S.hlPresets.find((p) => p.id === S.cfg.hl.hp) || S.hlPresets[0];
  Object.assign(S.cfg.hl, { c: firstHlPreset.c, mode: firstHlPreset.type === 'bg' ? 'bg' : 'ln', ln: firstHlPreset.ln || null });
  Store.pref('hlPresetsV1', S.hlPresets);
  const savedHlPresets2 = Store.pref('hlPresets2V1');
  S.hlPresets2 = (Array.isArray(savedHlPresets2) && savedHlPresets2.length ? savedHlPresets2 : S.hlPresets.map((p) => Object.assign({}, p)))
    .filter((p, i, a) => p && p.id && ['bg', 'ln'].includes(p.type) && a.findIndex((x) => x.id === p.id) === i).slice(0, 9);
  if (S.hlPresets2.length < 6) S.hlPresets2 = DEFAULT_HL_PRESETS.map((p) => Object.assign({}, p));
  S.slots.hlmix2 = S.hlPresets2.map((p) => p.c);
  if (!S.hlPresets2.find((p) => p.id === S.cfg.hl2.hp)) S.cfg.hl2.hp = S.hlPresets2[1] ? S.hlPresets2[1].id : S.hlPresets2[0].id;
  const firstHlPreset2 = S.hlPresets2.find((p) => p.id === S.cfg.hl2.hp) || S.hlPresets2[0];
  Object.assign(S.cfg.hl2, { c: firstHlPreset2.c, mode: firstHlPreset2.type === 'bg' ? 'bg' : 'ln', ln: firstHlPreset2.ln || null });
  Store.pref('hlPresets2V1', S.hlPresets2);
  // 2.8.5：把已经保存过的旧荧光笔一次性迁移为新 8 色顺序。
  if (!Store.pref('hlPaletteRgb8v2')) {
    S.slots.hl = C.HL_COLORS.slice();
    S.cfg.hl.c = S.slots.hl[0];
    S.cfg.hl.si = 0;
    Store.pref('slots', S.slots);
    Store.pref('toolcfg2', S.cfg);
    Store.pref('hlPaletteRgb8v2', 1);
  }
  // 2.8.7：所有常规颜色工具统一 8 色顺序；荧光笔保留自己的专用 8 色顺序。
  if (!Store.pref('toolPaletteRgb8v1')) {
    ['pen', 'note', 'text', 'anno', 'laser'].forEach((k) => { S.slots[k] = C.PEN_COLORS.slice(); });
    Object.assign(S.cfg.pen1, { c: '#000000', si: 6 });
    Object.assign(S.cfg.note, { c: '#FF0000', si: 0 });
    Object.assign(S.cfg.text, { c: '#000000', si: 6 });
    Object.assign(S.cfg.anno, { c: '#FF0000', si: 0 });
    Object.assign(S.cfg.laser, { c: '#FF0000', si: 0 });
    Store.pref('slots', S.slots);
    Store.pref('toolcfg2', S.cfg);
    Store.pref('toolPaletteRgb8v1', 1);
  }
  // 只替换旧版默认值，已排版的文字块和用户设置的其他数值保持原样。
  if (!Store.pref('lineSpacingV3')) {
    if (!S.cfg.text.ls || S.cfg.text.ls === 2.4 || S.cfg.text.ls.multiple === 1.5) S.cfg.text.ls = spacing.normal;
    Store.pref('toolcfg2', S.cfg);
    Store.pref('lineSpacingV3', 1);
  }
  S.showCount = !!Store.pref('showCount');
  S.settings = Object.assign({ snapImages: true, imageGap: 16, stepX: 0, stepY: 0, autoEraser: true, margin: 'narrow', mindWm: false, showClockBar: false }, Store.pref('settings') || {});
  if (!C.MARGINS[S.settings.margin]) S.settings.margin = 'narrow';
  if (typeof S.settings.mindWm !== 'boolean') S.settings.mindWm = false;
  if (typeof S.settings.showClockBar !== 'boolean') S.settings.showClockBar = false;
  S.assets = {};
  S.imgSel = null;
  S.lastTap = null;
  const saveSettings = () => { Store.pref('settings', S.settings); if (typeof scheduleControllerSync === 'function') scheduleControllerSync(); };

  const isEditor = (x) => !!(x && x.classList && x.classList.contains('ced'));
  const activeEditor = () => (isEditor(document.activeElement) ? document.activeElement : null);

  /* ---------- 撤销 / 保存 ---------- */
  const snap = () => JSON.stringify(S.doc);
  const snapMind = () => JSON.stringify(S.mindDoc);
  function commit(before) {
    if (before != null) {
      S.history.push(before);
      if (S.history.length > 80) S.history.shift();
      S.future = [];
    }
    touch();
    S.lastSnap = snap();
  }
  function commitMind(before) {
    if (!S.mindDoc) return;
    if (before != null) {
      S.mindHistory.push(before);
      if (S.mindHistory.length > 80) S.mindHistory.shift();
      S.mindFuture = [];
    }
    touchMind();
  }
  function touch() {
    S.doc.modified = Date.now();
    scheduleSave();
  }
  function touchMind() {
    if (!S.mindDoc) return;
    S.mindDoc.modified = Date.now();
    scheduleMindSave();
  }
  // 自动保存：第一次改动后 0.5 秒内一定落盘（连续操作也不会一直往后拖）
  function scheduleSave() {
    if (S.saveTimer) return;
    S.saveTimer = setTimeout(saveNow, 500);
  }
  function scheduleMindSave() {
    if (S.mindSaveTimer) return;
    S.mindSaveTimer = setTimeout(saveMindNow, 500);
  }
  async function saveMindNow() {
    clearTimeout(S.mindSaveTimer);
    S.mindSaveTimer = null;
    if (!S.mindDoc) return;
    const saved = await Store.mindSave(S.mindDoc);
    if (saved && typeof saved === 'object') {
      if (saved.title) S.mindDoc.title = saved.title;
      if (saved.path) S.mindDoc.path = saved.path;
      if (saved.modified) S.mindDoc.modified = saved.modified;
    }
    const existing = S.minds.find((x) => x.id === S.mindDoc.id);
    if (existing) {
      existing.title = S.mindDoc.title;
      existing.modified = S.mindDoc.modified;
      if (saved && saved.path) existing.path = saved.path;
      if (saved && Number.isFinite(saved.nodeCount)) existing.nodeCount = saved.nodeCount;
    } else {
      S.minds.unshift({
        id: S.mindDoc.id,
        title: S.mindDoc.title,
        path: S.mindDoc.path || '',
        created: S.mindDoc.created || Date.now(),
        modified: S.mindDoc.modified || Date.now(),
        nodeCount: (saved && saved.nodeCount) || 0,
      });
    }
    renderMindList();
  }
  async function saveNow() {
    clearTimeout(S.saveTimer);
    S.saveTimer = null;
    if (!S.doc) return;
    await Store.save(S.doc);
    const n = S.notes.find((x) => x.id === S.doc.id);
    if (n) { n.title = S.doc.title; n.modified = S.doc.modified; } else S.notes.unshift({ id: S.doc.id, title: S.doc.title, modified: S.doc.modified });
    renderNoteList();
    if (window.api && window.api.recStatus) {
      window.api.recStatus().then((st) => {
        if (!st) return;
        recState = st.state || 'idle';
        recDirInfo = { dir: st.dir || '', isCustomDir: !!st.isCustomDir };
        syncRecIndicator();
        updateRecDirUI();
        if (st.latest && window.VideoPlayer) window.VideoPlayer.warmCache(st.latest);
      }).catch(() => {});
    }
  }
  function undo() {
    if (window.MindSpace?.isActive()) {
      window.MindSpace.finishEdit();
      if (!S.mindDoc || !S.mindHistory.length) return;
      S.mindFuture.push(snapMind());
      S.mindDoc = JSON.parse(S.mindHistory.pop());
      window.MindSpace.syncDoc(false);
      touchMind();
      scheduleControllerSync();
      return;
    }
    if (S.editNote) finishNoteEdit();
    if (S.mind && S.mind.editing) finishMindEdit();
    const ed = activeEditor();
    if (ed) flushTyping();
    if (!S.history.length) return;
    S.future.push(snap());
    S.doc = JSON.parse(S.history.pop());
    afterHistory();
  }
  function redo() {
    if (window.MindSpace?.isActive()) {
      window.MindSpace.finishEdit();
      if (!S.mindDoc || !S.mindFuture.length) return;
      S.mindHistory.push(snapMind());
      S.mindDoc = JSON.parse(S.mindFuture.pop());
      window.MindSpace.syncDoc(false);
      touchMind();
      scheduleControllerSync();
      return;
    }
    if (S.editNote) finishNoteEdit();
    if (S.mind?.editing) finishMindEdit();
    const ed = activeEditor();
    if (ed) flushTyping();
    if (!S.future.length) return;
    S.history.push(snap());
    S.doc = JSON.parse(S.future.pop());
    afterHistory();
  }
  function afterHistory() {
    mindRootPos.clear();
    if (S.mind) {
      const it = mindById(S.mind.id);
      if (it && !findNode(it.root,S.mind.sel)) S.mind.sel = it.root.id;
    }
    const ed = activeEditor();
    const keepId = ed ? ed.dataset.id : null;
    renderAll();
    if (window.MindSpace) window.MindSpace.syncDoc(false);
    if (keepId && S.edEls[keepId]) focusEnd(S.edEls[keepId].ce);
    touch();
  }

  /* ---------- 提示、弹窗 ---------- */
  let toastT = null;
  function toast(msg, ms) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastT);
    toastT = setTimeout(() => t.classList.remove('show'), ms || 2200);
  }

  /* ---------- 工具栏 ---------- */
  function saveCfg() { Store.pref('toolcfg2', S.cfg); }
  const currentHlTool = () => HL_TOOLS.includes(S.tool) ? S.tool : 'hl';
  const hlPresetList = (tool = currentHlTool()) => tool === 'hl2' ? S.hlPresets2 : S.hlPresets;
  const hlSlotKind = (tool = currentHlTool()) => tool === 'hl2' ? 'hlmix2' : 'hlmix';
  function saveHlPresets(tool = currentHlTool()) {
    const list = hlPresetList(tool), kind = hlSlotKind(tool);
    S.slots[kind] = list.map((p) => p.c);
    Store.pref(tool === 'hl2' ? 'hlPresets2V1' : 'hlPresetsV1', list);
    saveSlots();
  }
  const activeHlPreset = (tool = currentHlTool()) => {
    const list = hlPresetList(tool);
    return list.find((p) => p.id === S.cfg[tool].hp) || list[0];
  };
  function applyHlPreset(id, redraw = true, tool = currentHlTool()) {
    const list = hlPresetList(tool), p = list.find((x) => x.id === id) || list[0], cfg = S.cfg[tool];
    cfg.hp = p.id;
    cfg.c = p.c;
    cfg.mode = p.type === 'bg' ? 'bg' : 'ln';
    cfg.ln = p.ln || null;
    saveCfg();
    if (redraw) renderTools();
  }
  function hlMarkCfg(tool = currentHlTool()) {
    const p = activeHlPreset(tool), cfg = S.cfg[tool];
    return p.type === 'bg'
      ? { mode: 'bg', c: C.hexA(p.c, C.HL_LEVELS[cfg.a || 0]) }
      : { mode: 'ln', ln: p.ln, c: p.c, w: cfg.lw == null ? 1 : cfg.lw };
  }
  const hlColor = (tool = currentHlTool()) => {
    const p = activeHlPreset(tool), cfg = S.cfg[tool];
    return p.type === 'bg' ? C.hexA(p.c, C.HL_LEVELS[cfg.a || 0]) : p.c;
  };
  let boardMode = false;
  let surfaceSwitchDepth = 0;
  function hasActiveSecondarySurface() {
    return !!(
      window.IncognitoBrowser?.active?.() ||
      window.VideoPlayer?.active?.() ||
      window.PdfPreview?.active?.() ||
      window.ExamScene?.isActive?.()
    );
  }
  function hasOverlaySurface() {
    return !!(hasActiveSecondarySurface() || window.MindSpace?.isActive?.());
  }
  function isBoardActive() {
    return !window.MindSpace?.isActive?.() && !hasActiveSecondarySurface();
  }
  function handleSecondarySurfaceClosed() {
    if (surfaceSwitchDepth > 0 || boardMode) return;
    if (!window.MindSpace?.isActive?.() && !hasActiveSecondarySurface() && S.doc) {
      if (Laser.isOverlay()) Laser.setOverlay(false);
      window.MindSpace?.open?.();
    }
  }
  function laserSlotCode() {
    const i = TOOLS.findIndex((t) => t.id === 'laser');
    return i >= 0 && TOOL_KEY_SLOTS[i] ? (TOOL_KEY_SLOTS[i][0] || '') : '';
  }
  function toggleLaserAction(force) {
    if (hasOverlaySurface()) {
      const next = typeof force === 'boolean' ? force : !Laser.isOverlay();
      Laser.setOverlay(next);
      scheduleControllerSync();
      return next;
    }
    const wantOn = typeof force === 'boolean' ? force : (S.tool !== 'laser');
    if (wantOn) {
      if (S.tool !== 'laser') setTool('laser');
      else Laser.active(true);
      scheduleControllerSync();
      return true;
    }
    if (S.tool === 'laser') {
      const back = (S.lastTool && S.lastTool !== 'laser' && S.lastTool !== 'exam' && (S.lastTool === 'sketch' || allBarTools().some((t) => t.id === S.lastTool)))
        ? S.lastTool
        : firstUsableTool().id;
      setTool(back === 'laser' ? 'pen1' : back);
    } else {
      Laser.active(false);
    }
    scheduleControllerSync();
    return false;
  }
  async function closeOtherSurfaces(keep) {
    surfaceSwitchDepth++;
    try {
      boardMode = (keep === 'board' || keep === null);
      if (Laser.isOverlay()) Laser.setOverlay(false);
      closeSettings(); closeToolManager(); closeExport(); closeKeys();
      if (S.editNote) finishNoteEdit();
      if (S.mind && S.mind.editing) finishMindEdit();
      if (activeEditor()) { try { activeEditor().blur(); } catch {} flushTyping(); }
      if (keep !== 'browser' && window.IncognitoBrowser?.active?.()) {
        await window.IncognitoBrowser.close();
      }
      if (keep !== 'player' && window.VideoPlayer?.active?.()) {
        window.VideoPlayer.close?.();
      }
      if (keep !== 'pdf' && window.PdfPreview?.active?.()) {
        window.PdfPreview.close?.();
      }
      if (keep !== 'mind' && window.MindSpace?.isActive?.()) {
        window.MindSpace.close();
      }
      if (keep !== 'exam' && window.ExamScene?.isActive?.()) {
        window.ExamScene.close?.();
      }
    } finally {
      surfaceSwitchDepth = Math.max(0, surfaceSwitchDepth - 1);
    }
  }
  async function returnToHome() {
    surfaceSwitchDepth++;
    try {
      boardMode = false;
      if (Laser.isOverlay()) Laser.setOverlay(false);
      if (S.tool === 'laser') Laser.active(false);
      closeSettings(); closeToolManager(); closeExport(); closeKeys(); closeMenu();
      if (S.editNote) finishNoteEdit();
      if (S.mind && S.mind.editing) finishMindEdit();
      if (activeEditor()) { try { activeEditor().blur(); } catch {} flushTyping(); }
      if (window.IncognitoBrowser?.active?.()) await window.IncognitoBrowser.close();
      if (window.VideoPlayer?.active?.()) window.VideoPlayer.close?.();
      if (window.PdfPreview?.active?.()) window.PdfPreview.close?.();
      if (window.ExamScene?.isActive?.()) window.ExamScene.close?.();
      if ((S.mindDoc || S.doc) && window.MindSpace && !window.MindSpace.isActive()) {
        window.MindSpace.open();
      }
    } finally {
      surfaceSwitchDepth = Math.max(0, surfaceSwitchDepth - 1);
    }
    Laser.syncSurface();
    scheduleControllerSync();
  }
  async function openBoardSurface() {
    await closeOtherSurfaces('board');
    Laser.syncSurface();
    scheduleControllerSync();
  }
  async function toggleExamAction() {
    const isTopExam = !!(
      window.ExamScene?.isActive?.() &&
      !window.IncognitoBrowser?.active?.() &&
      !window.VideoPlayer?.active?.() &&
      !window.PdfPreview?.active?.() &&
      !window.MindSpace?.isActive?.()
    );
    if (isTopExam) {
      if (Laser.isOverlay()) Laser.setOverlay(false);
      boardMode = false;
      window.ExamScene.close?.();
      handleSecondarySurfaceClosed();
      scheduleControllerSync();
      return;
    }
    surfaceSwitchDepth++;
    try {
      await closeOtherSurfaces('exam');
      if (window.ExamScene?.open) window.ExamScene.open();
      else document.dispatchEvent(new Event('notepro-exam'));
    } finally {
      surfaceSwitchDepth = Math.max(0, surfaceSwitchDepth - 1);
    }
    scheduleControllerSync();
  }
  async function togglePdfLibraryAction() {
    if (window.PdfPreview?.active?.()) {
      if (Laser.isOverlay()) Laser.setOverlay(false);
      boardMode = false;
      window.PdfPreview.close?.();
      handleSecondarySurfaceClosed();
      scheduleControllerSync();
      return;
    }
    if (!window.api?.pdfList) return toast('请重启桌面版以使用 PDF 资料库');
    surfaceSwitchDepth++;
    try {
      await closeOtherSurfaces('pdf');
      await window.PdfPreview.open();
    } finally {
      surfaceSwitchDepth = Math.max(0, surfaceSwitchDepth - 1);
    }
    scheduleControllerSync();
  }
  function setTool(id, opts) {
    const def = id === 'sketch' ? sketchTool : (TOOLS.find((t) => t.id === id) || toolDef(id));
    if (!def || def.action) return;
    if (id === 'laser' && !opts?.keepSurface && hasOverlaySurface()) {
      toggleLaserAction();
      return;
    }
    if (id === 'exam') {
      toggleExamAction();
      return;
    }
    if (!opts?.keepSurface) closeOtherSurfaces('board');
    if (S.tool==='sketch' && id!=='sketch') {
      if (act?.cancel) { act.cancel(); act = null; }
      S.sketchId = null;
      sketchUI.remove();
      overlay.style.cursor = '';
    }
    if (id==='sketch' && S.mind) deactivateMind();
    if (id !== S.tool) { S.lastTool = S.tool; S.tool = id; }
    if (id !== 'text') S.textSession = null;
    document.body.className = document.body.className.replace(/\btool-\S+/g, '').trim() + ' tool-' + id;
    if (id !== 'lasso') clearSel();
    if (id !== 'note' && S.editNote) finishNoteEdit();
    if (id !== 'note' && typeof hideDivider === 'function') hideDivider();
    Laser.active(id === 'laser' && !opts?.keepSurface);
    renderTools();
    Store.pref('tool', id);
  }
  let toolManager = null, draggedTool = null, suppressToolClick = false;
  function closeToolManager() { if (toolManager) { toolManager.remove(); toolManager = null; noteDrawer.scheduleHide(); } }
  function activateToolbarItem(t) {
    if (t && t.action) {
      const dispatch = window.App && window.App.doAction ? window.App.doAction : doAction;
      dispatch(t.action);
    } else if (t && t.id === 'laser') {
      toggleLaserAction();
    } else if (t) setTool(t.id);
  }
  function allBarTools() { return TOOLS.concat(FIXED_TOOLS); }
  function isWritingTool(t) { return !!(t && !t.action && t.id !== 'exam'); }
  function firstUsableTool() { return allBarTools().find(isWritingTool) || toolDef('pen1'); }
  function removeToolbarTool(id) {
    const all = allBarTools();
    if (all.length <= 1) return toast('工具栏至少保留一个工具');
    const def = toolDef(id);
    if (isWritingTool(def) && all.filter(isWritingTool).length <= 1) return toast('至少保留一个书写工具');
    const si = TOOLS.findIndex((x) => x.id === id);
    const fi = FIXED_TOOLS.findIndex((x) => x.id === id);
    if (si >= 0) TOOLS.splice(si, 1);
    else if (fi >= 0) FIXED_TOOLS.splice(fi, 1);
    else return;
    saveToolOrder();
    if (S.tool === id) setTool(firstUsableTool().id); else renderTools();
    openToolManager(true);
  }
  function addToolbarTool(id, zone = 'shortcut') {
    const def = toolDef(id);
    if (!def || allBarTools().some((x) => x.id === id)) return;
    const isFixed = zone === 'fixed';
    const arr = isFixed ? FIXED_TOOLS : TOOLS;
    const cap = isFixed ? FIXED_TOOL_SLOTS : TOOL_KEY_SLOTS.length;
    if (arr.length >= cap) return toast(isFixed ? `固定槽位已满（最多 ${FIXED_TOOL_SLOTS} 个）` : `快捷键槽位已满（最多 ${TOOL_KEY_SLOTS.length} 个）`);
    arr.push(def);
    saveToolOrder();
    renderTools();
    openToolManager(true);
  }
  function moveToolbarTool({ id, targetZone, targetId } = {}) {
    const def = toolDef(id);
    if (!def) return;
    const toFixed = targetZone === 'fixed';
    const dst = toFixed ? FIXED_TOOLS : TOOLS;
    const dstCap = toFixed ? FIXED_TOOL_SLOTS : TOOL_KEY_SLOTS.length;
    const si = TOOLS.findIndex((x) => x.id === id);
    const fi = FIXED_TOOLS.findIndex((x) => x.id === id);
    const src = si >= 0 ? TOOLS : (fi >= 0 ? FIXED_TOOLS : null);
    const srcIdx = si >= 0 ? si : fi;

    // 1) 同区内调序
    if (src === dst) {
      if (targetId && targetId === id) return;
      const toIdx = targetId ? dst.findIndex((x) => x.id === targetId) : dst.length;
      if (toIdx < 0) return;
      const [moved] = dst.splice(srcIdx, 1);
      const insertAt = targetId ? (srcIdx < toIdx ? toIdx - 1 : toIdx) : dst.length;
      dst.splice(Math.max(0, Math.min(dst.length, insertAt)), 0, moved);
      saveToolOrder();
      renderTools();
      return;
    }

    // 2) 跨区移动（快捷栏 <-> 固定栏）
    if (src) {
      if (dst.length < dstCap) {
        const [moved] = src.splice(srcIdx, 1);
        const toIdx = targetId ? dst.findIndex((x) => x.id === targetId) : -1;
        if (toIdx >= 0) dst.splice(toIdx, 0, moved);
        else dst.push(moved);
      } else {
        // 目标区已满：若拖到具体工具上则双向互换槽位
        const toIdx = targetId ? dst.findIndex((x) => x.id === targetId) : -1;
        if (toIdx < 0) {
          toast(toFixed ? '固定槽位已满（可拖到已有固定按钮上互换）' : '快捷键槽位已满（可拖到已有按钮上互换）');
          return;
        }
        const swapped = dst[toIdx];
        dst[toIdx] = src[srcIdx];
        src[srcIdx] = swapped;
      }
      saveToolOrder();
      renderTools();
      return;
    }

    // 3) 从待选仓库（隐藏区）拖入快捷栏或固定栏
    if (dst.length < dstCap) {
      const toIdx = targetId ? dst.findIndex((x) => x.id === targetId) : -1;
      if (toIdx >= 0) dst.splice(toIdx, 0, def);
      else dst.push(def);
    } else {
      const toIdx = targetId ? dst.findIndex((x) => x.id === targetId) : -1;
      if (toIdx < 0) {
        toast(toFixed ? `固定槽位已满（最多 ${FIXED_TOOL_SLOTS} 个）` : `快捷键槽位已满（最多 ${TOOL_KEY_SLOTS.length} 个）`);
        return;
      }
      const replaced = dst[toIdx];
      const remainingWriting = allBarTools().filter((x) => x.id !== replaced.id && isWritingTool(x)).length + (isWritingTool(def) ? 1 : 0);
      if (remainingWriting < 1) {
        toast('至少保留一个书写工具');
        return;
      }
      dst[toIdx] = def;
      if (S.tool === replaced.id) setTool(firstUsableTool().id);
    }
    saveToolOrder();
    renderTools();
  }
  function duplicateToolbarTool(id) {
    if (id !== 'hl' || allBarTools().some((x) => x.id === 'hl2')) return;
    const zone = TOOLS.length < TOOL_KEY_SLOTS.length ? 'shortcut' : (FIXED_TOOLS.length < FIXED_TOOL_SLOTS ? 'fixed' : null);
    if (!zone) return;
    S.cfg.hl2 = JSON.parse(JSON.stringify(S.cfg.hl));
    S.hlPresets2 = S.hlPresets.map((p) => Object.assign({}, p));
    saveHlPresets('hl2'); saveCfg();
    addToolbarTool('hl2', zone);
  }
  function resetToolbarTools() {
    TOOLS.splice(0, TOOLS.length, ...defaultFullToolOrder().map(toolDef));
    FIXED_TOOLS.splice(0, FIXED_TOOLS.length);
    saveToolOrder();
    renderTools();
    openToolManager(true);
  }
  function openToolManager(force) {
    if (toolManager && !force) { closeToolManager(); return; }
    closeToolManager();
    toolManager = el('div', 'toolmanager');
    const hidden = TOOL_DEFS.filter((x) => !TOOLS.find((t) => t.id === x.id));
    toolManager.innerHTML = `<div class="tm-title"><b>工具栏设置</b><button class="tm-close"><i class="ti ti-x"></i></button></div>
      <div class="tm-tip">直接拖动上方图标调整顺序；波浪键、1～0、-、+ 按键盘顺序自动跟随位置。输入文字时这些键仍正常打字。</div>
      <div class="tm-list"></div>
      <div class="tm-hidden"><b>已隐藏工具</b><div></div></div>
      <button class="tm-reset"><i class="ti ti-restore"></i> 恢复默认顺序</button>`;
    const list = toolManager.querySelector('.tm-list');
    TOOLS.forEach((t, i) => {
      const canCopy = t.id === 'hl' && !TOOLS.find((x) => x.id === 'hl2') && TOOLS.length < TOOL_KEY_SLOTS.length;
      const row = el('div', 'tm-row', `<span><i class="ti ${t.icon}"></i><em>${TOOL_KEY_SLOTS[i] ? TOOL_KEY_SLOTS[i][1] : ''}</em>${t.name}</span><span class="tm-actions">${t.id === 'hl' ? `<button class="tm-copy" title="复制一个独立的混合标记"${canCopy ? '' : ' disabled'}><i class="ti ti-copy-plus"></i></button>` : ''}<button class="tm-remove" title="从工具栏移除"><i class="ti ti-trash"></i></button></span>`);
      const copy = row.querySelector('.tm-copy');
      if (copy) copy.onclick = () => duplicateToolbarTool(t.id);
      row.querySelector('.tm-remove').onclick = () => removeToolbarTool(t.id);
      list.appendChild(row);
    });
    const hiddenBox = toolManager.querySelector('.tm-hidden > div');
    if (!hidden.length) hiddenBox.textContent = '无';
    hidden.forEach((t) => {
      const b = el('button', '', `<i class="ti ti-plus"></i><i class="ti ${t.icon}"></i>${t.name}`);
      b.onclick = () => addToolbarTool(t.id);
      hiddenBox.appendChild(b);
    });
    toolManager.querySelector('.tm-close').onclick = closeToolManager;
    toolManager.querySelector('.tm-reset').onclick = resetToolbarTools;
    document.body.appendChild(toolManager);
    const anchor = $('#tools .manage');
    const r = anchor ? anchor.getBoundingClientRect() : { left: innerWidth / 2, bottom: 50, width: 0 };
    toolManager.style.left = Math.max(8, Math.min(innerWidth - toolManager.offsetWidth - 8, r.left + r.width - toolManager.offsetWidth)) + 'px';
    toolManager.style.top = (r.bottom + 8) + 'px';
  }
  function toggleSketch() {
    const previous = TOOLS.find(t=>t.id===S.lastTool && !t.action && t.id!=='exam') || firstUsableTool();
    setTool(S.tool==='sketch' ? previous.id : 'sketch');
  }
  function renderTools() {
    if (typeof closeSlotColorPop === 'function') closeSlotColorPop();
    const tools = $('#tools');
    if (!tools) {
      if (typeof scheduleControllerSync === 'function') scheduleControllerSync();
      return;
    }
    tools.innerHTML = '';
    TOOLS.forEach((t, pos) => {
      const b = el('button', 'tool' + (S.tool === t.id ? ' on' : ''), `<i class="ti ${t.icon}"></i><span class="kbd">${toolKbd(t.id)}</span>`);
      b.title = `${t.name}  直接按 ${TOOL_KEY_SLOTS[pos] ? TOOL_KEY_SLOTS[pos][1] : ''}（拖动可换位）`;
      b.draggable = true;
      b.dataset.tool = t.id;
      if (t.action) b.dataset.action = t.action;
      if (t.id === 'action-record' && recState === 'recording') b.classList.add('recording');
      const cfg = S.cfg[t.id];
      if (cfg && cfg.c) {
        const bar = el('span', 'bar');
        bar.style.background = HL_TOOLS.includes(t.id) ? hlColor(t.id) : cfg.c;
        b.appendChild(bar);
      }
      if (t.id === 'laser') b.querySelector('i').style.color = S.cfg.laser.c;
      b.onclick = () => { if (suppressToolClick) { suppressToolClick = false; return; } activateToolbarItem(t); };
      b.addEventListener('dragstart', (e) => {
        draggedTool = t.id;
        b.classList.add('dragging');
        if (e.dataTransfer) { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', t.id); }
      });
      b.addEventListener('dragover', (e) => { if (draggedTool && draggedTool !== t.id) { e.preventDefault(); b.classList.add('drop-before'); } });
      b.addEventListener('dragleave', () => b.classList.remove('drop-before'));
      b.addEventListener('drop', (e) => {
        e.preventDefault();
        const from = TOOLS.findIndex((x) => x.id === draggedTool), to = TOOLS.findIndex((x) => x.id === t.id);
        if (from >= 0 && to >= 0 && from !== to) {
          const [moved] = TOOLS.splice(from, 1);
          TOOLS.splice(from < to ? to - 1 : to, 0, moved);
          saveToolOrder();
        }
        suppressToolClick = true;
        setTimeout(() => { suppressToolClick = false; }, 0);
        draggedTool = null;
        renderTools();
      });
      b.addEventListener('dragend', () => { draggedTool = null; b.classList.remove('dragging'); tools.querySelectorAll('.drop-before').forEach((x) => x.classList.remove('drop-before')); });
      tools.appendChild(b);
    });
    // 未分配的位置也保持可见，让整条键盘数字行（含 0 右侧的 -、+）都有明确槽位。
    for (let pos = TOOLS.length; pos < TOOL_KEY_SLOTS.length; pos += 1) {
      const key = TOOL_KEY_SLOTS[pos][1];
      const empty = el('button', 'tool empty', `<i class="ti ti-plus"></i><span class="kbd">${key}</span>`);
      empty.title = key ? `空工具槽 · 直接按 ${key}（点击添加工具）` : '空工具槽（点击添加工具）';
      empty.onclick = (e) => { e.stopPropagation(); openToolManager(); };
      tools.appendChild(empty);
    }
    // 严格固定为 20 个快捷槽位 + 1 个调整按钮（手绘画板与旧页内导图已封存入隐藏区）
    const manage = el('button', 'tool manage', '<i class="ti ti-adjustments-horizontal"></i>');
    manage.title = '调整、删除或恢复工具';
    manage.onclick = (e) => { e.stopPropagation(); openToolManager(); };
    tools.appendChild(manage);
    renderOptions();
    if (typeof scheduleControllerSync === 'function') scheduleControllerSync();
  }
  document.addEventListener('pointerdown', (e) => { if (toolManager && !toolManager.contains(e.target) && !e.target.closest('.tool.manage')) closeToolManager(); }, true);
  // 颜色：8 个颜色槽，点选中的那个槽可以改它的颜色（系统调色盘）
  const lightColor = (c) => {
    const h = String(c).replace('#', '');
    const r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
    return 0.299 * r + 0.587 * g + 0.114 * b > 170;
  };
  function saveSlots() { Store.pref('slots', S.slots); }
  let slotColorPop = null;
  function closeSlotColorPop() {
    if (!slotColorPop) return;
    slotColorPop.remove();
    slotColorPop = null;
    noteDrawer.scheduleHide();
  }
  function rgbValue(c) {
    const h = String(c || '').replace('#', '').slice(0, 6).padEnd(6, '0');
    return [0, 2, 4].map((n) => parseInt(h.slice(n, n + 2), 16) || 0).join(', ');
  }
  function parseColorText(text) {
    const s = String(text || '').trim();
    const hm = s.match(/#?([0-9a-f]{6}|[0-9a-f]{3})\b/i);
    if (hm) {
      let h = hm[1];
      if (h.length === 3) h = Array.from(h).map((x) => x + x).join('');
      return '#' + h.toUpperCase();
    }
    const nums = s.match(/\d+(?:\.\d+)?/g);
    if (!nums || nums.length < 3) return null;
    const rgb = nums.slice(0, 3).map((x) => Math.round(Number(x)));
    if (rgb.some((x) => !Number.isFinite(x) || x < 0 || x > 255)) return null;
    return '#' + rgb.map((x) => x.toString(16).padStart(2, '0')).join('').toUpperCase();
  }
  function openSlotColorPop(anchor, kind, i, onPick) {
    closeSlotColorPop();
    const pop = el('div', 'slotcolorpop');
    slotColorPop = pop;
    pop.innerHTML = '<div class="scp-title">标准色</div><div class="scp-grid"></div><label class="scp-rgb"><span>RGB</span><input aria-label="RGB 值，可直接粘贴" placeholder="255, 255, 0"><kbd>⌘V</kbd></label><button class="scp-more"><i class="ti ti-color-picker"></i> 自定义颜色<input type="color"></button>';
    const grid = pop.querySelector('.scp-grid'), rgbInp = pop.querySelector('.scp-rgb input');
    const showRgb = (c) => { rgbInp.value = rgbValue(c); };
    showRgb(S.slots[kind][i]);
    const applyText = (text) => {
      const c = parseColorText(text);
      if (!c) { toast('无法识别颜色，示例：255, 255, 0'); return false; }
      S.slots[kind][i] = c;
      saveSlots();
      onPick(c, false);
      toast(`已应用 RGB：${rgbValue(c)}`, 1400);
      return true;
    };
    pop._pasteRgb = async () => {
      const text = window.api && window.api.clipText ? await window.api.clipText() : '';
      applyText(text);
    };
    rgbInp.addEventListener('focus', () => rgbInp.select());
    rgbInp.addEventListener('paste', (e) => {
      const text = e.clipboardData && e.clipboardData.getData('text/plain');
      if (!text) return;
      e.preventDefault();
      applyText(text);
    });
    rgbInp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); applyText(rgbInp.value); }
    });
    const standardColors = kind === 'hl' ? C.HL_STANDARD_COLORS : C.TOOL_STANDARD_COLORS;
    standardColors.forEach((c, n) => {
      const b = el('button', 'scp-color');
      b.style.background = c;
      b.title = `标准色 ${n + 1}：${c}`;
      b.onmouseenter = () => showRgb(c);
      b.onmouseleave = () => showRgb(S.slots[kind][i]);
      b.onclick = () => {
        S.slots[kind][i] = c;
        saveSlots();
        closeSlotColorPop();
        onPick(c, false);
      };
      grid.appendChild(b);
    });
    const more = pop.querySelector('.scp-more'), inp = more.querySelector('input');
    inp.value = S.slots[kind][i].slice(0, 7).toLowerCase();
    more.onclick = (e) => { if (e.target !== inp) inp.click(); };
    inp.addEventListener('input', () => {
      S.slots[kind][i] = inp.value.toUpperCase();
      showRgb(S.slots[kind][i]);
      onPick(inp.value.toUpperCase(), true);
    });
    inp.addEventListener('change', () => {
      S.slots[kind][i] = inp.value.toUpperCase();
      saveSlots();
      onPick(inp.value.toUpperCase(), false);
      closeSlotColorPop();
    });
    document.body.appendChild(pop);
    const r = anchor.getBoundingClientRect();
    const w = pop.offsetWidth, h = pop.offsetHeight;
    pop.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2)) + 'px';
    pop.style.top = Math.max(8, Math.min(innerHeight - h - 8, r.bottom + 8)) + 'px';
  }
  function slotButton(kind, i, isOn, onPick) {
    const c = S.slots[kind][i];
    const b = el('button', 'sw' + (isOn ? ' on' : ''));
    b.style.background = c;
    b.title = (isOn ? '再点一次修改这个颜色' : c) + (kind === 'hl' ? `（数字键 ${i + 1}）` : '');
    if (isOn) {
      b.innerHTML = `<i class="ti ti-pencil" style="color:${lightColor(c) ? '#333' : '#fff'}"></i>`;
    }
    b.onclick = (e) => {
      if (e.target.tagName === 'INPUT') return;
      if (isOn) openSlotColorPop(b, kind, i, onPick);
      else onPick(c, false, i);
    };
    return b;
  }
  document.addEventListener('pointerdown', (e) => {
    if (slotColorPop && !slotColorPop.contains(e.target) && !e.target.closest('.sw')) closeSlotColorPop();
  }, true);
  function colorRow(o, kind, cfg, onPick) {
    S.slots[kind].forEach((c, i) => {
      const isOn = cfg.si != null ? cfg.si === i : c.toUpperCase() === String(cfg.c).toUpperCase();
      o.appendChild(slotButton(kind, i, isOn, (cc, live, idx) => { if (idx != null) cfg.si = idx; else if (cfg.si == null) cfg.si = i; onPick(cc, live); }));
    });
  }
  let draggedHlPreset = null, suppressHlClick = false;
  function hlPresetButton(p, i, tool) {
    const on = activeHlPreset(tool).id === p.id;
    const icon = p.type === 'bg'
      ? '<span class="hp-fill"></span>'
      : p.ln === 'wave' ? '<i class="ti ti-wave-sine"></i>'
        : p.ln === 'dot' ? '<span class="hp-dots">•••</span>' : '<i class="ti ti-minus"></i>';
    const b = el('button', `hlpreset ${p.type}${on ? ' on' : ''}`, `${icon}<span class="hp-num">${i + 1}</span>`);
    b.style.setProperty('--pc', p.c);
    b.title = `${i + 1}. ${p.name}；拖动调整顺序${on ? '；再点一次编辑颜色' : ''}`;
    b.draggable = true;
    b.onclick = () => {
      if (suppressHlClick) { suppressHlClick = false; return; }
      if (!on) return applyHlPreset(p.id, true, tool);
      openSlotColorPop(b, hlSlotKind(tool), i, (c, live) => {
        p.c = c;
        S.cfg[tool].c = c;
        saveHlPresets(tool); saveCfg();
        if (live) {
          b.style.setProperty('--pc', c);
          const bar = $('#tools .tool.on .bar');
          if (bar) bar.style.background = hlColor(tool);
        } else renderTools();
      });
    };
    b.addEventListener('dragstart', (e) => {
      draggedHlPreset = p.id; b.classList.add('dragging');
      if (e.dataTransfer) { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', p.id); }
    });
    b.addEventListener('dragover', (e) => { if (draggedHlPreset && draggedHlPreset !== p.id) { e.preventDefault(); b.classList.add('drop-before'); } });
    b.addEventListener('dragleave', () => b.classList.remove('drop-before'));
    b.addEventListener('drop', (e) => {
      e.preventDefault();
      const list = hlPresetList(tool);
      const from = list.findIndex((x) => x.id === draggedHlPreset), to = list.findIndex((x) => x.id === p.id);
      if (from >= 0 && to >= 0 && from !== to) {
        const [moved] = list.splice(from, 1);
        list.splice(from < to ? to - 1 : to, 0, moved);
        saveHlPresets(tool);
      }
      suppressHlClick = true;
      setTimeout(() => { suppressHlClick = false; }, 0);
      draggedHlPreset = null; renderTools();
    });
    b.addEventListener('dragend', () => { draggedHlPreset = null; b.classList.remove('dragging'); });
    return b;
  }
  function renderOptions() {
    const o = $('#options');
    if (!o) {
      if (typeof scheduleControllerSync === 'function') scheduleControllerSync();
      return;
    }
    o.innerHTML = '';
    const t = S.tool;
    if (t === 'sketch') return sketchOptions(o);
    if (t === 'note') {
      // 批注：颜色、字号（小中大）、字体；正在写的批注会跟着改
      const cfg = S.cfg.note;
      const applyToEditing = () => {
        const n = S.editNote && noteById(S.editNote.id);
        if (n) { n.c = cfg.c; n.s = NOTE_SIZES[cfg.s]; n.f = cfg.f; renderNotes(); }
      };
      colorRow(o, 'note', cfg, (c, live) => { cfg.c = c; saveCfg(); applyToEditing(); if (!live) renderTools(); });
      o.appendChild(el('span', 'sep'));
      ['小', '中', '大'].forEach((nm, i) => {
        const b = el('button', 'mbtn' + (cfg.s === i ? ' on' : ''), `<span style="font-size:${12 + i * 2}px">${nm}</span>`);
        b.onclick = () => { cfg.s = i; saveCfg(); applyToEditing(); renderOptions(); };
        o.appendChild(b);
      });
      o.appendChild(el('span', 'sep'));
      const fb = el('button', 'fontbtn', '字体');
      if (C.FONTS[cfg.f]?.custom) C.loadCustomFont(cfg.f);
      fb.onclick = () => openFontPicker(fb, cfg.f, (k) => { cfg.f = k; saveCfg(); C.ensureFont(k, 16, '批注').then(applyToEditing); });
      o.appendChild(fb);
      o.querySelectorAll('button').forEach((b) => b.addEventListener('mousedown', (e) => e.preventDefault()));
      return;
    }
    if (t === 'anno') {
      const cfg = S.cfg.anno;
      colorRow(o, 'anno', cfg, (c, live) => {
        cfg.c = c; saveCfg();
        if (live) { const bar = $('#tools .tool.on .bar'); if (bar) bar.style.background = c; } else renderTools();
      });
      o.appendChild(el('span', 'sep'));
      ANNO_MODES.forEach(([m, ic, nm]) => {
        const b = el('button', 'mbtn' + (cfg.m === m ? ' on' : ''), ic ? `<i class="ti ${ic}"></i>` : '<span class="dotonly"></span>');
        b.title = nm + (['line', 'wave', 'dot'].includes(m) ? '（落在锁定文字上按字吸附）' : m === 'text' ? '（点一下写字，拖右下角改框宽，拖顶上把手挪位置）' : '');
        b.onclick = () => { cfg.m = m; saveCfg(); renderOptions(); };
        o.appendChild(b);
      });
      o.appendChild(el('span', 'sep'));
      if (cfg.m === 'text') {
        // 文字：小中大三档，正在写的那个也跟着变
        const cur = cfg.tsz == null ? 1 : cfg.tsz;
        ['小', '中', '大'].forEach((nm, i) => {
          const b = el('button', 'mbtn' + (cur === i ? ' on' : ''), `<span style="font-size:${12 + i * 2}px">${nm}</span>`);
          b.onclick = () => {
            cfg.tsz = i; saveCfg();
            const n = S.editNote && noteById(S.editNote.id);
            if (n) { n.s = ANNO_TEXT_SIZES[i]; renderNotes(); const d = noteEls.get(n.id); if (d) d.focus(); }
            renderOptions();
          };
          b.addEventListener('mousedown', (e) => e.preventDefault());
          o.appendChild(b);
        });
        return;
      }
      [0, 1, 2].forEach((i) => {
        const b = el('button', 'wbtn' + (cfg.w === i ? ' on' : ''));
        const dot = el('span');
        dot.style.width = dot.style.height = [4, 7, 11][i] + 'px';
        b.appendChild(dot);
        b.title = ['细', '中', '粗'][i];
        b.onclick = () => { cfg.w = i; saveCfg(); renderOptions(); };
        o.appendChild(b);
      });
      return;
    }
    if (t === 'laser') {
      const cfg = S.cfg.laser;
      colorRow(o, 'laser', cfg, (c, live) => {
        cfg.c = c; saveCfg();
        Laser.syncColor();
        if (live) {
          const btn = $('#tools .tool.on');
          const bar = btn && btn.querySelector('.bar');
          const icon = btn && btn.querySelector('i');
          if (bar) bar.style.background = c;
          if (icon) icon.style.color = c;
        } else renderTools();
      });
      return;
    }
    if (t === 'text') {
      const cfg = S.cfg.text;
      colorRow(o, 'text', cfg, (c, live) => {
        cfg.c = c; saveCfg();
        if (live) { const bar = $('#tools .tool.on .bar'); if (bar) bar.style.background = c; } else renderTools();
      });
      return;
    }
    if (HL_TOOLS.includes(t)) {
      const cfg = S.cfg[t], preset = activeHlPreset(t);
      hlPresetList(t).forEach((p, i) => o.appendChild(hlPresetButton(p, i, t)));
      o.appendChild(el('span', 'sep'));
      if (preset.type === 'bg') {
        C.HL_LEVELS.forEach((lv, i) => {
          const b = el('button', 'lvbtn' + ((cfg.a || 0) === i ? ' on' : ''));
          const sw = el('span');
          sw.style.background = C.hexA(preset.c, lv);
          b.appendChild(sw);
          b.title = ['浓', '中', '淡'][i];
          b.onclick = () => { cfg.a = i; saveCfg(); renderTools(); };
          o.appendChild(b);
        });
        o.appendChild(el('span', 'sep'));
      }
      [0, 1, 2].forEach((i) => {
        const widthKey = preset.type === 'bg' ? 'w' : 'lw';
        const b = el('button', 'wbtn' + ((cfg[widthKey] == null ? 1 : cfg[widthKey]) === i ? ' on' : ''));
        const dot = el('span');
        const d = preset.type === 'bg' ? [8, 12, 16][i] : [4, 7, 11][i];
        dot.style.width = dot.style.height = d + 'px';
        dot.style.background = preset.c;
        if (preset.type === 'bg') dot.style.borderRadius = '3px';
        b.appendChild(dot);
        b.title = ['细', '中', '粗'][i];
        b.onclick = () => { cfg[widthKey] = i; saveCfg(); renderOptions(); };
        o.appendChild(b);
      });
      return;
    }
    if (PEN_TOOLS.includes(t)) {
      const cfg = S.cfg[t];
      colorRow(o, 'pen', cfg, (c, live) => {
        cfg.c = c; saveCfg();
        if (live) { const bar = $('#tools .tool.on .bar'); if (bar) bar.style.background = c; } else renderTools();
      });
      o.appendChild(el('span', 'sep'));
      [0, 1, 2].forEach((i) => {
        const b = el('button', 'wbtn' + (cfg.w === i ? ' on' : ''));
        const dot = el('span');
        dot.style.width = dot.style.height = [4, 7, 11][i] + 'px';
        b.appendChild(dot);
        b.title = ['细', '中', '粗'][i];
        b.onclick = () => { cfg.w = i; saveCfg(); renderOptions(); };
        o.appendChild(b);
      });
    }
  }

  /* ---------- 缩放 ---------- */
  function applyZoom() {
    const z = S.zoom;
    sizer.style.width = PAGE.w * z + 'px';
    sizer.style.height = S.totalH * z + 'px';
    paper.style.width = PAGE.w + 'px';
    paper.style.height = S.totalH + 'px';
    paper.style.transform = `scale(${z})`;
    if (S.editNote) placeGrip();   // 缩放后把手大小跟着调
    ink.setAttribute('width', PAGE.w);
    ink.setAttribute('height', S.totalH);
    drawSketchHandles();
  }
  function fitZoom() {
    const w = scroller.clientWidth - 64;
    S.zoom = Math.max(0.5, Math.min(1.8, w / PAGE.w));
    S.autoFit = true;
    applyZoom();
    if (S.doc) drawImgSel();
    saveView();
  }
  // 记住缩放（适合宽度还是固定倍数）和每篇笔记看到的位置，下次打开还是这样
  let viewT = 0;
  function saveView() {
    clearTimeout(viewT);
    viewT = setTimeout(() => {
      Store.pref('view', { autoFit: S.autoFit, zoom: Math.round(S.zoom * 1000) / 1000 });
      if (S.doc) Store.pref('scroll', { id: S.doc.id, top: Math.round(scroller.scrollTop), left: Math.round(scroller.scrollLeft) });
    }, 300);
  }
  function restoreView() {
    const v = Store.pref('view');
    if (v && v.zoom > 0) { S.zoom = Math.max(0.3, Math.min(6, v.zoom)); S.autoFit = false; applyZoom(); if (S.doc) drawImgSel(); }
    else fitZoom();
    const sp = Store.pref('scroll');
    if (sp && S.doc && sp.id === S.doc.id) { scroller.scrollTop = sp.top || 0; scroller.scrollLeft = sp.left || 0; }
  }
  scroller.addEventListener('scroll', () => saveView(), { passive: true });
  function setZoom(z, cx, cy) {
    z = Math.max(0.3, Math.min(6, z));
    const r = scroller.getBoundingClientRect();
    if (cx == null) { cx = r.left + r.width / 2; cy = r.top + r.height / 2; }
    const pr = paper.getBoundingClientRect();
    const px = (cx - pr.left) / S.zoom, py = (cy - pr.top) / S.zoom;
    S.zoom = z;
    S.autoFit = false;
    applyZoom();
    const pr2 = paper.getBoundingClientRect();
    scroller.scrollLeft += pr2.left + px * z - cx;
    scroller.scrollTop += pr2.top + py * z - cy;
    drawImgSel();
    saveView();
  }
  // 捏合缩放：每帧最多缩放一次；缩放过程中先按位图放大，停下 0.2 秒后再清晰重绘
  let zTarget = null, zAt = null, zRaf = 0, zIdle = 0;
  scroller.addEventListener('wheel', (e) => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    zTarget = Math.max(0.3, Math.min(6, (zTarget || S.zoom) * Math.exp(-e.deltaY * 0.012)));
    zAt = [e.clientX, e.clientY];
    paper.classList.add('zooming');
    if (!zRaf) zRaf = requestAnimationFrame(() => { zRaf = 0; if (zTarget) setZoom(zTarget, zAt[0], zAt[1]); zTarget = null; });
    clearTimeout(zIdle);
    zIdle = setTimeout(() => paper.classList.remove('zooming'), 200);
  }, { passive: false });
  // 窗口大小和画布缩放是两回事：拉窗口不改缩放，缩放只用 ⌘＋／⌘－、捏合或“适合宽度”自己调

  function toPaper(e) {
    const r = paper.getBoundingClientRect();
    return { x: (e.clientX - r.left) / S.zoom, y: (e.clientY - r.top) / S.zoom };
  }

  /* ---------- 渲染 ---------- */
  function measureEdit(it) {
    const E = S.edEls[it.id];
    if (!E) return;
    const h = Math.max(E.ce.offsetHeight, it.size * C.lsOf(it));
    S.editH[it.id] = h;
  }
  function renderAll() {
    closeLsPop();
    hideLock();
    textLayer.innerHTML = '';
    ink.innerHTML = '';
    if (S.sketchId) selectSketch(selectedSketch());
    Object.values(S.edEls).forEach((E) => E.bar.remove());
    Object.values(S.chips).forEach((c) => c.remove());
    S.edEls = {}; S.blockSig = {}; S.chips = {};
    S.inkEls = new Map(); S.bbox = new Map();
    clearSel();
    closeMenu();
    C.setMargin(S.doc.margin);
    if (S.imgSel && !imgById(S.imgSel.id)) S.imgSel = null;
    clearGuides();
    for (const it of S.doc.items) if (it.type !== 'mind' && !it.locked) createEditEl(it);
    for (const it of S.doc.items) if (it.type !== 'mind' && !it.locked) measureEdit(it);
    relayout();
    renderTitle();
  }
  function relayout() {
    const doc = S.doc;
    S.layout = C.computeLayout(doc, { editHeight: (it) => S.editH[it.id] || it.size * C.lsOf(it) });
    C.repairAnchors(doc, S.layout);
    const n = C.pagesNeeded(doc, S.layout);
    if (n !== S.pageCount) renderPages(n);
    S.pageCount = n;
    S.totalH = n * PAGE.h;
    applyZoom();
    const live = new Set();
    for (const it of doc.items) {
      live.add(it.id);
      if (it.type === 'mind') continue;
      if (it.locked) {
        const li = S.layout.items[it.id];
        const sig = li.rows.map((r) => r.y.toFixed(1)).join(',') + '|' + it.size + '|' + (it.grid ? 'g' + it.grid.cols + ':' + it.grid.cell : '');
        if (S.blockSig[it.id] !== sig) { renderLocked(it); S.blockSig[it.id] = sig; }
      } else positionEdit(it);
    }
    textLayer.querySelectorAll('.lblock').forEach((b) => { if (!live.has(b.dataset.id)) b.remove(); });
    syncInk();
    drawSketchHandles();
    renderImages();
    renderNotes();
    renderMinds();
    renderChrome();
    updateCount();
    if (S.sel) drawSel();
  }
  function renderPages(n) {
    pagesEl.innerHTML = '';
    for (let i = 0; i < n; i++) {
      const p = el('div', 'page');
      p.style.top = i * PAGE.h + 'px';
      p.style.width = PAGE.w + 'px';
      p.style.height = PAGE.h + 'px';
      if (i > 0) p.style.borderTop = '1px solid #e4e4de';
      p.appendChild(el('div', 'page-no', `${i + 1} / ${n}`));
      pagesEl.appendChild(p);
    }
  }
  function renderLocked(it, marks) {
    let host = textLayer.querySelector(`.lblock[data-id="${it.id}"]`);
    if (!host) { host = el('div', 'lblock'); host.dataset.id = it.id; textLayer.appendChild(host); }
    host.innerHTML = '';
    C.renderLockedBlock(it, S.layout.items[it.id], host, { marks });
  }
  function syncInk() {
    const seen = new Set();
    for (const s of S.doc.strokes) {
      seen.add(s.id);
      let e = S.inkEls.get(s.id);
      if (!e) {
        e = C.makeStrokeEl(s, C.strokePathD(s, s.pts));
        e.dataset.id = s.id;
        ink.appendChild(e);
        S.inkEls.set(s.id, e);
      }
      const ay = C.strokeAnchorY(S.layout, s);
      if (e._ay !== ay) { e.setAttribute('transform', `translate(0 ${ay})`); e._ay = ay; S.bbox.delete(s.id); }
    }
    for (const [id, e] of S.inkEls) if (!seen.has(id)) { e.remove(); S.inkEls.delete(id); S.bbox.delete(id); }
  }
  function refreshStroke(s) {
    const e = S.inkEls.get(s.id);
    if (e) { e.remove(); S.inkEls.delete(s.id); }
    S.bbox.delete(s.id);
  }

  /* ---------- 编辑中的文字块 ---------- */
  /* 编辑态：富文本（只允许纯文字输入，样式由工具条控制），可以选中一部分单独设字号、加粗、颜色 */
  const rgbHex = (c) => {
    if (!c) return null;
    const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(c);
    if (!m) return c.toUpperCase();
    return '#' + [m[1], m[2], m[3]].map((v) => (+v).toString(16).padStart(2, '0')).join('').toUpperCase();
  };
  function buildEditorDOM(ce, it) {
    const chars = Array.from(C.normalizeText(it.text));
    const styles = C.charStyles(it);
    ce.innerHTML = '';
    let i = 0;
    for (const r of C.stylesToRuns(styles)) {
      const sp = document.createElement('span');
      sp.style.fontSize = r.s + 'px';
      if (r.h) sp.dataset.level = r.h;
      if (C.FONTS[r.f]) {
        sp.dataset.font = r.f;
        sp.style.fontFamily = C.FONTS[r.f].css + ', sans-serif';
        if (C.FONTS[r.f].custom) C.loadCustomFont(r.f);
      }
      sp.style.fontWeight = r.b ? '700' : '400';
      if (r.c) sp.style.color = r.c;
      sp.textContent = chars.slice(i, i + r.n).join('');
      i += r.n;
      ce.appendChild(sp);
    }
    if (!chars.length) {
      const sp = document.createElement('span');
      const b = C.baseStyle(it);
      sp.style.fontSize = b.s + 'px';
      if (b.b) sp.style.fontWeight = '700';
      if (b.c) sp.style.color = b.c;
      ce.appendChild(sp);
    }
    if (chars[chars.length - 1] === '\n') ce.lastChild.textContent += '\n'; // 末尾换行的占位
  }
  function readEditor(ce, it) {
    const chars = [], styles = [];
    let cur = C.baseStyle(it);
    const walk = (node, st) => {
      for (const n of node.childNodes) {
        if (n.nodeType === 3) {
          for (const ch of Array.from(n.nodeValue)) { chars.push(ch); styles.push(st); }
        } else if (n.nodeType === 1) {
          if (n.tagName === 'BR') { chars.push('\n'); styles.push(st); continue; }
          // 浏览器偶尔把行包成 div／p：按换行处理
          if ((n.tagName === 'DIV' || n.tagName === 'P') && chars.length && chars[chars.length - 1] !== '\n') { chars.push('\n'); styles.push(st); }
          const ns = Object.assign({}, st);
          if (n.dataset.level) ns.h = +n.dataset.level;
          if (n.dataset.font) ns.f = n.dataset.font;
          if (n.style.fontSize) ns.s = Math.round(parseFloat(n.style.fontSize) * 10) / 10;
          if (n.style.fontWeight) ns.b = (n.style.fontWeight === '700' || n.style.fontWeight === 'bold') ? 1 : 0;
          if (n.style.color) ns.c = rgbHex(n.style.color);
          walk(n, ns);
        }
      }
    };
    walk(ce, cur);
    if (chars[chars.length - 1] === '\n') { chars.pop(); styles.pop(); }
    return { text: chars.join(''), styles };
  }
  // 在光标处插入纯文字（沿用光标前一个字的样式）
  const headings = Store.pref('headingStyles') || {};
  function preset(level) {
    if (!level) return S.cfg.text;
    return headings[level] || { font: S.cfg.text.font, size: [0,36,30,26,22,19,17][level], bold: true, ls: spacing.normal, c: '#1A1A1A' };
  }
  function richStyle(base, rich, i) {
    const h = rich.levels && rich.levels[i];
    if (h) {
      const v = preset(h);
      return { h, f: v.font, s: v.size, b: +!!v.bold, c: v.c };
    }
    return rich.bold[i] ? { ...base, b: 1 } : base;
  }
  // 批改标记以 Unicode 字符编号保存。保留修改区两侧的标记。
  function updateText(it, text) {
    if (it.text === text) return;
    if (Object.keys(it.marks || {}).length) {
      const a = Array.from(it.text), b = Array.from(text);
      let l = 0, r = 0;
      while (l < a.length && a[l] === b[l]) l++;
      while (r < Math.min(a.length,b.length)-l && a[a.length-1-r] === b[b.length-1-r]) r++;
      const marks = {};
      for (const [k,v] of Object.entries(it.marks)) {
        if (+k < l) marks[k] = v;
        else if (+k >= a.length-r) marks[+k+b.length-a.length] = v;
      }
      it.marks = marks;
    }
    it.text = text;
  }
  function insertPlain(it, E, text, rich) {
    flushTyping();
    const before = snap();
    syncFromEditor(it, E);
    const chars = Array.from(it.text || '');
    const styles = C.charStyles(it);
    const r = getSelOffsets(E.ce) || { a: chars.length, b: chars.length };
    const st = styles[r.a - 1] || styles[r.a] || C.baseStyle(it);
    const add = Array.from(text);
    if (rich && !chars.length && rich.levels?.[0] && !text.includes('\n')) {
      const level = rich.levels[0], v = preset(level);
      Object.assign(it,{ level, font: v.font, size: v.size, bold: !!v.bold, color: v.c, ls: v.ls });
      E.bar.querySelector('.heading').value = level;
      applyEditStyle(it,E);
    }
    const base = it.level ? st : C.baseStyle(it);
    const inserted = add.map((_,i) => rich ? richStyle(base,rich,i) : st);
    updateText(it, chars.slice(0,r.a).join('') + text + chars.slice(r.b).join(''));
    it.runs = C.stylesToRuns(styles.slice(0,r.a).concat(inserted,styles.slice(r.b)));
    buildEditorDOM(E.ce, it);
    E.ce.focus();
    setSelOffsets(E.ce, r.a + add.length, r.a + add.length);
    measureEdit(it);
    relayout();
    commit(before);
  }
  function syncFromEditor(it, E) {
    const r = readEditor(E.ce, it);
    updateText(it, r.text);
    it.runs = C.stylesToRuns(r.styles);
  }
  function cpOffset(root, node, off) {
    const r = document.createRange();
    r.setStart(root, 0);
    try { r.setEnd(node, off); } catch (e) { return 0; }
    return Array.from(r.toString()).length;
  }
  function getSelOffsets(ce) {
    const sel = getSelection();
    if (!sel.rangeCount) return null;
    const rg = sel.getRangeAt(0);
    if (!ce.contains(rg.startContainer)) return null;
    const a = cpOffset(ce, rg.startContainer, rg.startOffset), b = cpOffset(ce, rg.endContainer, rg.endOffset);
    return { a: Math.min(a, b), b: Math.max(a, b) };
  }
  function setSelOffsets(ce, a, b) {
    const find = (off) => {
      const tw = document.createTreeWalker(ce, NodeFilter.SHOW_TEXT);
      let n, left = off;
      while ((n = tw.nextNode())) {
        const cps = Array.from(n.nodeValue);
        if (left <= cps.length) return [n, cps.slice(0, left).join('').length];
        left -= cps.length;
      }
      return [ce, ce.childNodes.length];
    };
    const [sn, so] = find(a), [en, eo] = find(b);
    const r = document.createRange();
    r.setStart(sn, so);
    r.setEnd(en, eo);
    const sel = getSelection();
    sel.removeAllRanges();
    sel.addRange(r);
  }
  function focusEnd(ce) {
    ce.focus();
    const r = document.createRange();
    r.selectNodeContents(ce);
    r.collapse(false);
    const sel = getSelection();
    sel.removeAllRanges();
    sel.addRange(r);
  }
  // 打字的撤销：停顿 0.7 秒记一次
  let typing = null;
  function flushTyping() {
    if (!typing) return;
    clearTimeout(typing.t);
    const tp = typing;
    typing = null;
    if (snap() !== tp.before) commit(tp.before);
  }
  function applyEditStyle(it, E) {
    E.ce.style.fontFamily = (C.FONTS[it.font] || C.FONTS.sans).css + ', sans-serif';
    E.ce.style.setProperty('--paragraph-height', spacing.css(it.ls));
    E.ce.style.fontSize = it.size + 'px';
    E.ce.style.fontWeight = it.bold ? '700' : '400';
    E.ce.style.color = it.color || '#1a1a1a';
    if (E.lsBtn) E.lsBtn.querySelector('span').textContent = spacing.label(it.ls);
    if (C.FONTS[it.font]?.custom) C.loadCustomFont(it.font);
    refreshEditBar(it, E);
  }
  function refreshEditBar(it, E) {
    const styles = C.charStyles(it);
    const range = E.lastSel && E.lastSel.b > E.lastSel.a ? E.lastSel : null;
    const st = (range ? styles[range.a] : styles[0]) || C.baseStyle(it);
    if (document.activeElement !== E.sz) E.sz.value = st.s;
    const part = range ? styles.slice(range.a, range.b) : styles;
    E.bold.classList.toggle('on', part.length ? part.every((x) => x.b) : !!it.bold);
    E.colorBar.style.background = st.c || '#1a1a1a';
  }
  function blockMarkdown(it) {
    const styles = C.charStyles(it);
    let out = '', strong = false, start = true, level = 0;
    Array.from(it.text).forEach((ch,i) => {
      if (ch === '\n') {
        out += strong ? '**\n' : '\n';
        strong = false; start = true; return;
      }
      if (start) {
        level = it.level || styles[i].h || 0;
        if (level) out += '#'.repeat(level)+' ';
        start = false;
      }
      const bold = !level && !!styles[i].b;
      if (bold !== strong) out += '**';
      strong = bold;
      out += ch;
    });
    return out + (strong ? '**' : '');
  }
  function createEditEl(it) {
    const wrap = el('div', 'eblock');
    wrap.dataset.id = it.id;
    wrap.style.left = PAGE.mx + 'px';
    wrap.style.width = PAGE.cw + 'px';
    const ce = el('div', 'ced');
    ce.dataset.id = it.id;
    ce.contentEditable = 'plaintext-only';
    ce.spellcheck = false;
    wrap.appendChild(ce);
    textLayer.appendChild(wrap);
    buildEditorDOM(ce, it);
    const bar = el('div', 'ebar');
    bar.innerHTML = `
      <button class="grip" title="按住上下拖动，调整位置"><i class="ti ti-grip-horizontal"></i></button>
      <select class="heading" title="整块样式 · 每级标题单独记忆"><option value="0">正文</option>${[1,2,3,4,5,6].map(n => `<option value="${n}">标题 ${n}</option>`).join('')}</select>
      <button class="fontbtn">字体</button>
      <button class="dec" title="字号减小（先选中文字就只改选中的）"><i class="ti ti-minus"></i></button>
      <input class="szin" type="number" min="8" max="160" step="1" title="字号（可直接输入）">
      <button class="inc" title="字号增大"><i class="ti ti-plus"></i></button>
      <button class="boldbtn" title="加粗"><i class="ti ti-bold"></i></button>
      <button class="colorbtn" title="文字颜色"><i class="ti ti-letter-a"></i><span class="cbar"></span></button>
      <button class="lsbtn" title="行距"><i class="ti ti-line-height"></i><span></span></button>
      <button hidden class="copy-md" title="复制整块为 Markdown">MD</button>
      <button class="danger del" title="删除文字块"><i class="ti ti-trash"></i></button>`;
    ui.appendChild(bar);
    const E = { wrap, ce, bar, sz: bar.querySelector('.szin'), fontBtn: bar.querySelector('.fontbtn'), lsBtn: bar.querySelector('.lsbtn'), bold: bar.querySelector('.boldbtn'), colorBar: bar.querySelector('.cbar'), lastSel: null };
    bar.querySelector('.copy-md').onclick = async () => {
      try { await navigator.clipboard.writeText(blockMarkdown(it)); toast('已复制 Markdown'); }
      catch { toast('无法写入剪贴板'); }
    };
    const heading = bar.querySelector('.heading');
    heading.value = it.level || 0;
    heading.onchange = () => {
      flushTyping();
      const before = snap();
      it.level = +heading.value;
      const v = preset(it.level);
      Object.assign(it, { font: v.font, size: v.size, bold: !!v.bold, color: v.c, ls: v.ls });
      delete it.runs;
      buildEditorDOM(ce, it);
      applyEditStyle(it, E);
      measureEdit(it); relayout(); commit(before); focusEnd(ce);
    };
    S.edEls[it.id] = E;
    applyEditStyle(it, E);
    // 工具条按钮不抢输入框的焦点和选区
    bar.querySelectorAll('button').forEach((b) => b.addEventListener('mousedown', (e) => e.preventDefault()));
    ce.addEventListener('focus', () => { if (!typing) S.lastSnap = snap(); S.textSession = it.id; });
    ce.addEventListener('blur', () => { flushTyping(); });
    ce.addEventListener('focusout', (e) => {
      if (!(e.relatedTarget && bar.contains(e.relatedTarget)) && !E.keepSel) E.lastSel = null;
    });
    ce.addEventListener('input', () => {
      if (!typing) typing = { before: S.lastSnap || snap(), t: 0 };
      syncFromEditor(it, E);
      const old = S.editH[it.id];
      measureEdit(it);
      if (old !== S.editH[it.id]) relayout(); else updateCount();
      clearTimeout(typing.t);
      typing.t = setTimeout(flushTyping, 700);
      touch();
    });
    ce.addEventListener('keydown', e => {
      if (e.key !== 'Enter' || e.isComposing || e.shiftKey || e.altKey || e.metaKey || e.ctrlKey) return;
      const pos = getSelOffsets(ce);
      if (!pos || pos.a !== pos.b) return;
      const chars = Array.from(it.text);
      if (pos.a < chars.length && chars[pos.a] !== '\n') return;
      const line = chars.slice(0,pos.a).join('').split('\n').pop();
      const rich = parseMarkdown(line);
      if (!rich || !rich.text) return;
      e.preventDefault();
      setSelOffsets(ce,pos.a-Array.from(line).length,pos.a);
      insertPlain(it,E,rich.text+'\n',rich);
    });
    ce.addEventListener('paste', (e) => {
      const cd = e.clipboardData;
      const picture = Array.from(cd?.items || []).find(x => x.kind === 'file' && x.type.startsWith('image/'))?.getAsFile();
      if (picture && (!cd.getData('text/plain').trim() || /^https?:\/\/\S+$/.test(cd.getData('text/plain').trim()))) {
        e.preventDefault();
        const pos = getSelOffsets(ce);
        const target = { it, pos, text: it.text };
        fileToDataURL(picture).then(url => insertImage(url, null, target));
        return;
      }
      // 带加粗的（Claude 对话、Obsidian 的 **加粗**）：按加粗插进去
      const rich = cd && richFromClipboard(cd);
      if (rich && rich.text) { e.preventDefault(); insertPlain(it, E, rich.text, rich); return; }
      const text = cd && cd.getData('text/plain');
      if (text) return; // 纯文字照常粘贴，沿用光标处的样式
      e.preventDefault();
      const ins = (t) => insertPlain(it, E, C.normalizeText(t));
      const html = cd && cd.getData('text/html');
      const ht = html && htmlToText(html);
      if (ht && ht.trim()) { ins(ht); return; }
      clipRichText().then((rt) => {
        if (rt && rt.trim()) ins(rt);
      });
    });
    // 改样式：有选中文字就只改选中的，没选就改整块
    const restyle = (fn) => {
      flushTyping();
      const b = snap();
      let styles = C.charStyles(it);
      const range = E.lastSel && E.lastSel.b > E.lastSel.a ? E.lastSel : null;
      if (!styles.length) {
        // 空文字块：改的是以后输入文字的默认样式
        const base = [C.baseStyle(it)];
        fn(base, 0, 1);
        it.size = base[0].s; it.bold = !!base[0].b; it.color = base[0].c || null;
      } else {
        const lo = range ? range.a : 0, hi = range ? range.b : styles.length;
        fn(styles, lo, hi);
        it.runs = C.stylesToRuns(styles);
        if (!range) it.size = styles[0].s;
        if (!range) { it.bold = !!styles[0].b; it.color = styles[0].c || null; }
      }
      buildEditorDOM(ce, it);
      if (range) { ce.focus(); setSelOffsets(ce, range.a, range.b); E.lastSel = range; }
      applyEditStyle(it, E);
      measureEdit(it);
      relayout();
      commit(b);
      if (!range && (it.level || (it.size <= 40 && !it.bold))) rememberText(it);
    };
    const setSize = (fnSize) => restyle((st, lo, hi) => { for (let i = lo; i < hi; i++) st[i] = Object.assign({}, st[i], { s: Math.max(8, Math.min(160, fnSize(st[i].s))) }); });
    E.fontBtn.onclick = () => openFontPicker(E.fontBtn, it.font, async (k) => {
      await C.ensureFont(k, it.size, it.text);
      const b = snap(); it.font = k;
      if (it.runs?.some(r => r.f)) {
        it.runs.forEach(r => delete r.f);
        buildEditorDOM(ce,it);
      }
      applyEditStyle(it, E); measureEdit(it); relayout(); commit(b);
      rememberText(it);
    });
    bar.querySelector('.dec').onclick = () => setSize((v) => v - 1);
    bar.querySelector('.inc').onclick = () => setSize((v) => v + 1);
    E.sz.addEventListener('focus', () => { E.keepSel = true; });
    const applySize = () => {
      const v = Math.round(parseFloat(E.sz.value));
      E.keepSel = false;
      if (!v) { refreshEditBar(it, E); return; }
      setSize(() => v);
    };
    E.sz.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); applySize(); } if (ev.key === 'Escape') { E.keepSel = false; refreshEditBar(it, E); E.sz.blur(); } });
    E.sz.addEventListener('blur', () => { E.keepSel = false; });
    E.bold.onclick = () => restyle((st, lo, hi) => {
      const all = st.slice(lo, hi).every((x) => x.b);
      for (let i = lo; i < hi; i++) st[i] = Object.assign({}, st[i], { b: all ? 0 : 1 });
    });
    bar.querySelector('.colorbtn').onclick = (e) => openColorPop(bar.querySelector('.colorbtn'), E, (c) => restyle((st, lo, hi) => {
      for (let i = lo; i < hi; i++) st[i] = Object.assign({}, st[i], { c: c === '#000000' || c === '#1A1A1A' ? null : c });
    }));
    bar.querySelector('.del').onclick = () => deleteBlock(it);
    E.lsBtn.onclick = () => openLsPop(E.lsBtn, it, () => { applyEditStyle(it, E); measureEdit(it); relayout(); });
    bindSpaceDrag(bar.querySelector('.grip'), it, null);
  }
  // 文字颜色弹层：8 个颜色槽，点一下给文字上色，再点同一个就修改这个槽的颜色
  let colorPop = null;
  function closeColorPop() { if (colorPop) { colorPop.remove(); colorPop = null; } }
  function openColorPop(anchor, E, onPick) {
    if (colorPop) { closeColorPop(); return; }
    colorPop = el('div', 'colorpop');
    colorPop.addEventListener('mousedown', (e) => { if (e.target.tagName !== 'INPUT') e.preventDefault(); });
    let cur = E.textSlot != null ? E.textSlot : -1;
    const draw = () => {
      colorPop.innerHTML = '';
      S.slots.text.forEach((c, i) => {
        colorPop.appendChild(slotButton('text', i, i === cur, (cc, live) => {
          if (i !== cur) { cur = i; E.textSlot = i; draw(); }
          if (!live) { E.keepSel = false; onPick(cc); }
        }));
      });
      const inp = colorPop.querySelector('input');
      if (inp) inp.addEventListener('click', () => { E.keepSel = true; });
    };
    draw();
    const r = anchor.getBoundingClientRect();
    colorPop.style.left = r.left + 'px';
    colorPop.style.top = (r.bottom + 6) + 'px';
    document.body.appendChild(colorPop);
  }
  document.addEventListener('pointerdown', (e) => { if (colorPop && !colorPop.contains(e.target) && !e.target.closest('.colorbtn') && !e.target.closest('.slotcolorpop')) closeColorPop(); }, true);
  document.addEventListener('selectionchange', () => {
    const ce = activeEditor();
    if (!ce) return;
    const E = S.edEls[ce.dataset.id];
    const it = S.doc.items.find((x) => x.id === ce.dataset.id);
    if (!E || !it) return;
    E.lastSel = getSelOffsets(ce);
    refreshEditBar(it, E);
  });
  function positionEdit(it) {
    const E = S.edEls[it.id];
    if (!E) return;
    const li = S.layout.items[it.id];
    E.wrap.style.left = PAGE.mx + 'px';
    E.wrap.style.top = li.top + 'px';
    E.wrap.style.width = PAGE.cw + 'px';
    E.bar.style.left = PAGE.mx + 'px';
    const followsImage = S.layout.figureTargets.has(it.id);
    E.bar.style.top = (followsImage && S.doc.items.at(-1) === it && li.bottom+50 <= S.totalH ? li.bottom + 10 : li.top - 42) + 'px';
  }
  async function lockBlock(it) {
    if (it.locked || !it.text.trim()) return;
    const ae = activeEditor();
    if (ae) { const E0 = S.edEls[ae.dataset.id]; if (E0) syncFromEditor(S.doc.items.find((x) => x.id === ae.dataset.id) || it, E0); ae.blur(); }
    await C.ensureFont(it.font, it.size, it.text);
    for (const f of new Set((it.runs || []).map(r => r.f).filter(Boolean))) await C.ensureFont(f,it.size,it.text);
    if (!S.doc.items.includes(it) || it.locked) return;
    const before = snap();
    C.lockBlockData(it);
    commit(before);
    renderAll();
    textDone();
  }
  function deleteBlock(it) {
    const before = snap();
    const doc = S.doc;
    const idx = doc.items.indexOf(it);
    const li = S.layout.items[it.id];
    const next = doc.items[idx + 1];
    if (next && li) {
      const nl = S.layout.items[next.id];
      if (nl) next.spaceBefore = Math.max(0, nl.top - li.prevBottom);
    }
    for (const im of doc.images) if (im.beforeId === it.id) {
      if (next) { im.beforeId = next.id; next.spaceBefore = 0; }
      else delete im.beforeId;
    }
    doc.items.splice(idx, 1);
    delete S.editH[it.id];
    commit(before);
    renderAll();
  }
  // 拖动调整文字块和上一块之间的空白
  function bindSpaceDrag(handle, it, onClick) {
    handle.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      handle.setPointerCapture(e.pointerId);
      const y0 = e.clientY, sb0 = it.spaceBefore || 0;
      const before = snap();
      let moved = false, raf = 0;
      const mv = (ev) => {
        const dy = (ev.clientY - y0) / S.zoom;
        if (Math.abs(dy) > 3) moved = true;
        if (!moved) return;
        it.spaceBefore = Math.max(0, sb0 + dy);
        if (!raf) raf = requestAnimationFrame(() => { raf = 0; relayout(); });
      };
      const up = (ev) => {
        handle.removeEventListener('pointermove', mv);
        handle.removeEventListener('pointerup', up);
        handle.removeEventListener('pointercancel', up);
        if (moved) { relayout(); commit(before); } else if (onClick && ev.type === 'pointerup') onClick();
      };
      handle.addEventListener('pointermove', mv);
      handle.addEventListener('pointerup', up);
      handle.addEventListener('pointercancel', up);
    });
  }
  // 文字块习惯：最后一次整块设置的字体、字号、行距，新文字块沿用（跨笔记）
  function rememberText(it) {
    if (it.level) {
      headings[it.level] = { font: it.font, size: it.size, bold: it.bold, c: it.color, ls: it.ls || 1.8 };
      Store.pref('headingStyles', headings);
      return;
    }
    const o = Object.assign({}, S.cfg.text, { font: it.font, ls: it.ls || 1.8 });
    if (it.size <= 40) o.size = it.size;
    S.cfg.text = o; saveCfg();
  }
  const annotationSize = () => NOTE_SIZES[S.cfg.note.s] || 17;
  const wideSpacing = () => ({gap:C.r2(annotationSize()*1.3)});
  function createBlockAt(y, text, focus, bold) {
    const doc = S.doc, L = S.layout;
    const before = snap();
    let idx = 0, prevBottom = PAGE.my;
    doc.items.forEach((it, i) => {
      const li = L.items[it.id];
      if (li && li.top < y) { idx = i + 1; prevBottom = li.bottom; }
    });
    const cfg = S.cfg.text;
    const baseColor = cfg.c === '#000000' || cfg.c === '#1A1A1A' ? null : cfg.c;
    const it = { id: C.uid(), type: 'text', locked: false, text: C.normalizeText(text || ''), font: C.FONTS[cfg.font] ? cfg.font : 'sans', size: cfg.size || 16, bold: !!cfg.bold, color: baseColor, ls: cfg.ls?.gap ? wideSpacing() : cfg.ls || spacing.normal, spaceBefore: Math.max(0, y - prevBottom), marks: {}, rowGaps: {} };
    if (bold) {
      const rich = Array.isArray(bold) ? { bold } : bold;
      it.runs = C.stylesToRuns(Array.from(it.text, (_,i) => richStyle(C.baseStyle(it),rich,i)));
      const level = rich.levels?.[0];
      if (level && !it.text.includes('\n')) {
        const v = preset(level);
        Object.assign(it, { level, size: v.size, font: v.font, ls: v.ls, bold: !!v.bold, color: v.c });
      }
    }
    const next = doc.items[idx];
    if (next) {
      const nl = L.items[next.id];
      const estH = it.size * C.lsOf(it) * Math.max(1, it.text.split('\n').length);
      next.spaceBefore = Math.max(16, nl.top - (y + estH));
    }
    doc.items.splice(idx, 0, it);
    commit(before);
    renderAll();
    if (focus !== false) {
      const E = S.edEls[it.id];
      if (E) focusEnd(E.ce);
    }
    return it;
  }
  function pasteAsBlock(text, bold) {
    if (!bold) {
      const rich = parseMarkdown(text);
      if (rich) { text = rich.text; bold = rich; }
    }
    text = C.normalizeText(text).replace(/\s+$/, '');
    if (!text.trim()) return;
    const L = S.layout;
    let y = PAGE.my;
    if (S.doc.items.length) y = L.contentBottom + 28;
    const it = createBlockAt(y, text, true, bold);
    setTool('text');
    const li = S.layout.items[it.id];
    if (li) scroller.scrollTop = Math.max(0, li.top * S.zoom - 120);
  }
  // 网页常把 Markdown 渲染成标题和列表，纯文本剪贴板会丢掉缩进。
  function htmlMindOutline(html) {
    const template = document.createElement('template');
    template.innerHTML = html;
    const fragment = template.content;
    fragment.querySelectorAll('style,script,head,button,noscript,svg').forEach(n=>n.remove());
    if (!fragment.querySelector('li,h1,h2,h3,h4,h5,h6,pre')) return null;
    const lines = [];
    function walk(node,depth) {
      for (const child of node.childNodes) {
        if (child.nodeType===3) {
          if (child.textContent.trim()) lines.push(child.textContent.trim());
          continue;
        }
        if (child.nodeType!==1) continue;
        const tag = child.tagName;
        if (tag==='PRE') lines.push(child.textContent);
        else if (/^H[1-6]$/.test(tag)) lines.push('#'.repeat(+tag[1])+' '+child.textContent.trim());
        else if (tag==='LI') {
          const copy = child.cloneNode(true);
          copy.querySelectorAll('ul,ol').forEach(list=>list.remove());
          const title = copy.textContent.trim().replace(/\s+/g,' ');
          if (title) lines.push('  '.repeat(depth)+'- '+title);
          for (const list of child.querySelectorAll('ul,ol')) {
            if (list.closest('li')===child) walk(list,depth+1);
          }
        } else if (/^(P|DIV|SPAN)$/.test(tag) && !child.querySelector('li,h1,h2,h3,h4,h5,h6,pre,p,div')) {
          if (child.textContent.trim()) lines.push(child.textContent.trim());
        } else walk(child,depth);
      }
    }
    walk(fragment,0);
    return C.parseMindOutline(lines.join('\n'));
  }
  document.addEventListener('copy', e => {
    if (!S.mind?.editing?.armed || !e.target.closest?.('.mn.armed') || !e.clipboardData) return;
    const node = findNode(mindById(S.mind.id).root,S.mind.sel)?.node;
    if (!node?.children?.length) return;
    e.clipboardData.setData('text/plain',C.mindMarkdown(node));
    e.preventDefault();
  });
  document.addEventListener('paste', (e) => {
    const t = e.target;
    const nodeSelected = t?.classList?.contains('mn') && (S.mind?.editing?.armed || newMindPlaceholder());
    if (e.defaultPrevented || t?.matches?.('textarea,input,select') || (t?.isContentEditable && !nodeSelected)) return;
    if (window.ExamScene?.isActive?.() || window.MindSpace?.isActive() || window.PdfPreview?.active() || window.VideoPlayer?.active() || window.IncognitoBrowser?.active?.()) return;
    const cd = e.clipboardData;
    if (!cd) return;
    // 优先检测粘贴的 PDF 文件（访达 ⌘C 复制 PDF 时剪贴板常附带文件名文本，须优先识别为 PDF 内页插入）
    const directPdfs = Array.from(cd.files || [])
      .filter((f) => /\.pdf$/i.test(f.name) || f.type === 'application/pdf')
      .map((f) => (window.api?.pathForFile ? window.api.pathForFile(f) : ''))
      .filter(Boolean);
    if (directPdfs.length) {
      e.preventDefault();
      insertPdfFiles(directPdfs);
      return;
    }
    const html = cd.getData('text/html');
    const plain = cd.getData('text/markdown') || cd.getData('text/plain');
    const text = plain.trim() ? plain : html ? htmlToText(html) : '';
    // 若剪贴板疑似来自 Finder 文件复制（纯文本为 *.pdf 文件名或无文本且有系统文件剪贴板），异步向主进程确认
    const maybeFinderPdf = !html && (!text.trim() || /^\S[^\n]*\.pdf$/i.test(text.trim()));
    if (maybeFinderPdf && window.api?.clipPdfFiles) {
      e.preventDefault();
      const imageFile = Array.from(cd.items || []).filter((x) => x.kind === 'file' && /^image\//.test(x.type)).map((x) => x.getAsFile())[0];
      window.api.clipPdfFiles().then((pdfPaths) => {
        if (pdfPaths && pdfPaths.length) {
          insertPdfFiles(pdfPaths);
          return;
        }
        if (text && text.trim()) { pasteAsBlock(text); return; }
        clipRichText().then((rt) => {
          if (rt && rt.trim()) pasteAsBlock(rt);
          else if (imageFile) fileToDataURL(imageFile).then((u) => insertImage(u));
        });
      }).catch(() => {
        if (text && text.trim()) pasteAsBlock(text);
        else if (imageFile) fileToDataURL(imageFile).then((u) => insertImage(u));
      });
      return;
    }
    let parsed = C.parseMindOutline(plain);
    if (html && !parsed?.auto) {
      const rich = htmlMindOutline(html);
      if (rich?.structured && (rich.auto || !parsed?.structured || S.mind)) parsed = rich;
    }
    if (!parsed && !plain.trim() && text) parsed = C.parseMindOutline(text);
    if (S.mind) {
      // 双击或正在打字时由文本编辑器接管，单击选中时粘贴整棵分支。
      if (!parsed || (nodeSelected && !parsed.structured && !text.trim().includes('\n'))) return;
      e.preventDefault();
      pasteIntoMind(parsed);
      return;
    }
    if (parsed?.auto) {
      e.preventDefault();
      insertMind(undefined,parsed.tree);
      return;
    }
    // 普通文章、单层列表和图片沿用原来的图文粘贴。
    const rich = richFromClipboard(cd);
    if (rich && rich.text.trim()) { e.preventDefault(); pasteAsBlock(rich.text, rich); return; }
    if (text && text.trim()) { e.preventDefault(); pasteAsBlock(text); return; }
    const file = Array.from(cd.items || []).filter((x) => x.kind === 'file' && /^image\//.test(x.type)).map((x) => x.getAsFile())[0];
    e.preventDefault();
    clipRichText().then((rt) => {
      if (rt && rt.trim()) pasteAsBlock(rt);
      else if (file) fileToDataURL(file).then((u) => insertImage(u));
    });
  });
  /* 剪贴板富文本：按 Unicode 字符记录粗体和标题级别
     1）纯文字里的 Markdown：**加粗**、# 标题（Obsidian 编辑模式、Claude 的复制按钮）
     2）网页格式里的加粗：<strong>、<b>、标题、粗体样式（Claude 对话里选中复制、Obsidian 阅读模式） */
  function richFromClipboard(cd) {
    const plain = cd.getData('text/plain') || '';
    const html = cd.getData('text/html') || '';
    const md = parseMarkdown(plain);
    if (md) return md;
    if (html && /<(b|strong|h[1-6])[\s>]|font-weight\s*:\s*(bold|[6-9]00)/i.test(html)) {
      const r = htmlBold(html);
      if (r && (r.bold.some(Boolean) || r.levels.some(Boolean))) return r;
    }
    return null;
  }
  function segsToRich(segs) {
    const text = [], bold = [], levels = [];
    for (const [t, b, h] of segs) for (const ch of C.normalizeText(t)) {
      text.push(ch); bold.push(!!b); levels.push(h || 0);
    }
    return { text: text.join(''), bold, levels };
  }
  function parseMarkdown(src) {
    if (!/\*\*[^*\n]+\*\*|__[^_\n]+__|^ {0,3}#{1,6}[ \t]/m.test(src)) return null;
    const segs = [];
    let fenced = false, changed = false;
    for (let line of C.normalizeText(src).split('\n')) {
      if (/^\s*```/.test(line)) fenced = !fenced;
      if (fenced || /^\s*```/.test(line)) { segs.push([line+'\n']); continue; }
      const hm = /^ {0,3}(#{1,6})[ \t]+/.exec(line);
      const h = hm ? hm[1].length : 0;
      if (h) { line = line.slice(hm[0].length); changed = true; }
      const re = /`[^`]*`|(?<!\\)(\*\*|__)(.+?)\1/g;
      let last = 0, m;
      while ((m = re.exec(line))) {
        if (!m[1]) continue;
        segs.push([line.slice(last,m.index), !!h, h], [m[2], true, h]);
        last = re.lastIndex; changed = true;
      }
      segs.push([line.slice(last), !!h, h], ['\n']);
    }
    segs.pop();
    return changed ? segsToRich(segs) : null;
  }
  function htmlBold(html) {
    try {
      const d = new DOMParser().parseFromString(html, 'text/html');
      d.querySelectorAll('style,script,head').forEach((n) => n.remove());
      const segs = [];
      const endsNL = () => { for (let i = segs.length - 1; i >= 0; i--) { if (segs[i][0]) return segs[i][0].endsWith('\n'); } return true; };
      const BLOCK = /^(P|DIV|LI|H[1-6]|TR|BLOCKQUOTE|PRE|SECTION|ARTICLE|TABLE|UL|OL)$/;
      const isBold = (n, inherit) => {
        if (/^(B|STRONG|H[1-6])$/.test(n.tagName)) inherit = true;
        const fw = n.style && n.style.fontWeight;
        if (fw) { if (/bold|bolder/.test(fw) || parseInt(fw, 10) >= 600) inherit = true; else if (/normal|lighter/.test(fw) || parseInt(fw, 10) < 600) inherit = false; }
        return inherit;
      };
      const walk = (n, b, level = 0) => {
        let idx = 0;
        for (const c of n.childNodes) {
          if (c.nodeType === 3) segs.push([c.nodeValue.replace(/[\r\n]+/g, '').replace(/\u00a0/g, ' '), b, level]);
          else if (c.nodeType === 1) {
            if (c.tagName === 'BR') { segs.push(['\n', false]); continue; }
            const blk = BLOCK.test(c.tagName);
            if (blk && !endsNL()) segs.push(['\n', false]);
            if (c.tagName === 'LI') { idx++; segs.push([n.tagName === 'OL' ? idx + '. ' : '· ', false]); }
            walk(c, isBold(c, b), /^H[1-6]$/.test(c.tagName) ? +c.tagName[1] : level);
            if (blk && !endsNL()) segs.push(['\n', false]);
          }
        }
      };
      walk(d.body, false);
      if (segs.at(-1)?.[0] === '\n') segs.pop();
      return segsToRich(segs);
    } catch (err) { return null; }
  }
  // 网页格式转纯文字：段落、换行、列表各占一行
  function htmlToText(html) {
    try {
      const d = new DOMParser().parseFromString(html, 'text/html');
      d.querySelectorAll('style,script,head').forEach((n) => n.remove());
      let out = '';
      const BLOCK = /^(P|DIV|LI|H[1-6]|TR|BLOCKQUOTE|PRE|SECTION|ARTICLE|TABLE|UL|OL)$/;
      const walk = (n) => {
        for (const c of n.childNodes) {
          if (c.nodeType === 3) out += c.nodeValue.replace(/[\r\n]+/g, '');
          else if (c.nodeType === 1) {
            if (c.tagName === 'BR') { out += '\n'; continue; }
            const blk = BLOCK.test(c.tagName);
            if (blk && out && !out.endsWith('\n')) out += '\n';
            walk(c);
            if (blk && out && !out.endsWith('\n')) out += '\n';
          }
        }
      };
      walk(d.body);
      return out.replace(/\u00a0/g, ' ').replace(/\n{3,}/g, '\n\n').replace(/^\n+|\s+$/g, '');
    } catch (err) { return ''; }
  }
  // 剪贴板里只有 RTF（WPS、Pages 等）时，让主进程转成纯文字
  async function clipRichText() {
    try { return (window.api && window.api.clipText) ? await window.api.clipText() : ''; } catch (err) { return ''; }
  }
  textLayer.addEventListener('pointerdown', (e) => {
    if (S.tool !== 'text') return;
    if (e.target.closest('.eblock')) return;
    const pt = toPaper(e);
    const hdv = DIV_TOOLS.has(S.tool) && hitDivider(pt);
    if (hdv) {
      e.preventDefault();
      textLayer.setPointerCapture(e.pointerId);
      act = startDividerDrag(hdv, pt, () => {});
      act.pid = e.pointerId;
      return;
    }
    const him = hitImage(pt);
    if (him) { e.preventDefault(); selectImage(him.id); return; }
    if (S.imgSel) { selectImage(null); e.preventDefault(); return; }
    const hm = hitMind(pt);
    if (hm) { e.preventDefault(); activateMind(hm.it.id, hm.node); return; }
    const ae = activeEditor();
    if (ae || (S.textSession && S.doc.items.some((x) => x.id === S.textSession))) { e.preventDefault(); if (ae) ae.blur(); textDone(); return; }
    for (const it of S.doc.items) {
      const li = S.layout.items[it.id];
      if (li && pt.y >= li.top - 6 && pt.y <= li.bottom) return;
    }
    e.preventDefault();
    const size = S.cfg.text.size || 16;
    createBlockAt(pt.y - size * 0.9, '', true);
  });
  // 文本工具是一次性的：一个文字框写完（点外面、Esc、锁定）就回到上一个工具，空文字框直接消失
  function textDone() {
    S.textSession = null;
    cleanEmptyBlocks();
    if (S.tool === 'text' && S.lastTool && S.lastTool !== 'text') setTool(S.lastTool);
  }
  function cleanEmptyBlocks() {
    const ae = activeEditor();
    const empty = S.doc.items.filter((x) => x.type === 'text' && !x.locked && !S.doc.images.some(im => im.beforeId === x.id) && !(x.text || '').trim() && !(ae && ae.dataset.id === x.id));
    if (!empty.length) return;
    S.doc.items = S.doc.items.filter((x) => !empty.includes(x));
    empty.forEach((x) => delete S.editH[x.id]);
    renderAll();
  }

  /* 行距：编辑中和已锁定的文字块都能调（锁定后只改上下间距，不改每行的字） */
  const LS_OPTIONS = [1, 1.5, 2, 2.5, 3];
  let lsPop = null;
  function closeLsPop() { if (lsPop) { lsPop.remove(); lsPop = null; } }
  function openLsPop(anchor, it, after) {
    if (lsPop) { closeLsPop(); return; }
    const pop = lsPop = el('div', 'lspop');
    const apply = ls => {
      if (!S.doc.items.includes(it)) return closeLsPop();
      flushTyping();
      const before = snap();
      it.ls = ls;
      if (it.level) rememberText(it);
      else { S.cfg.text = { ...S.cfg.text, ls }; saveCfg(); }
      closeLsPop();
      if (after) after(); else relayout();
      commit(before);
    };
    pop.addEventListener('mousedown', e => { if (e.target.tagName !== 'INPUT') e.preventDefault(); });
    function option(ls, title, hint, active) {
      const button = el('button', active ? 'on' : '');
      button.innerHTML = `<span>${title}</span><small>${hint}</small>`;
      button.onclick = () => apply(ls);
      pop.appendChild(button);
    }
    for (const multiple of LS_OPTIONS) {
      option({multiple}, multiple.toFixed(1), multiple === spacing.normal.multiple ? '默认' : '', it.ls?.multiple === multiple);
    }
    option(wideSpacing(),'宽','',!!it.ls?.gap);
    const custom = el('form','ls-custom',`<input type="number" min="1" max="5" step="0.05" aria-label="自定义行距倍数" required><button type="submit">应用</button>`);
    const input = custom.querySelector('input');
    input.value = it.ls?.multiple || Math.max(1,Math.round(C.lsOf(it)/C.ROW_H*20)/20);
    custom.onsubmit = e => { e.preventDefault(); apply({multiple:input.valueAsNumber}); };
    pop.appendChild(custom);
    if (typeof it.ls !== 'object') pop.prepend(el('div','ls-legacy',`原行距 ${spacing.label(it.ls)} 倍字号`));
    const r = anchor.getBoundingClientRect();
    document.body.appendChild(pop);
    pop.style.left = Math.max(8,Math.min(r.left,innerWidth-pop.offsetWidth-8))+'px';
    pop.style.top = Math.max(8,r.bottom+pop.offsetHeight+14 <= innerHeight ? r.bottom+6 : r.top-pop.offsetHeight-6)+'px';
  }
  document.addEventListener('pointerdown', (e) => { if (lsPop && !lsPop.contains(e.target) && !(e.target.closest && e.target.closest('.lsbtn'))) closeLsPop(); }, true);

  /* ---------- 锁头、段落字数 ---------- */
  let menuEl = null;
  function closeMenu() { if (menuEl) { menuEl.remove(); menuEl = null; } }
  function unlockBlock(it, y) {
    if (!it.locked || !S.doc.items.includes(it)) return;
    flushTyping();
    const before = snap();
    const rows = S.layout.items[it.id].rows;
    const row = rows.reduce((best,r) => Math.abs(r.y+r.h/2-y) < Math.abs(best.y+best.h/2-y) ? r : best);
    const offset = it.lines[row.k].s;
    if (it.grid) C.removeGrid(it);
    if (it.cst) it.runs = C.stylesToRuns(it.cst.map((_,i) => C.lockedStyle(it,i)));
    for (const key of ['cst','pal','chars','xs','ws','lines']) delete it[key];
    it.locked = false;
    setTool('text'); renderAll(); commit(before);
    const ce = S.edEls[it.id].ce;
    ce.focus({preventScroll:true});
    setSelOffsets(ce,offset,offset);
    const caret = getSelection().getRangeAt(0).getBoundingClientRect();
    const viewport = scroller.getBoundingClientRect();
    if (caret.height && (caret.top < viewport.top+80 || caret.bottom > viewport.bottom)) {
      scroller.scrollTop += caret.top - viewport.top - viewport.height/2;
    }
  }
  function openBlockMenu(it, x, y) {
    closeMenu();
    menuEl = el('div', 'menu');
    menuEl.style.left = x + 'px';
    menuEl.style.top = y + 'px';
    menuEl.innerHTML = `<button class="unlock"><i class="ti ti-lock-open"></i>解锁编辑</button><button class="gridbtn${it.grid ? ' on' : ''}"><i class="gridico"></i>格子纸${it.grid ? '<i class="ti ti-check gchk"></i>' : ''}</button>` +
      (it.grid ? '' : `<button class="lsbtn"><i class="ti ti-line-height"></i>行距 ${spacing.label(it.ls)}</button>`) +
      `<button class="danger del"><i class="ti ti-trash"></i>删除文字块</button>`;
    menuEl.querySelector('.unlock').onclick = () => unlockBlock(it, y-30);
    menuEl.querySelector('.del').onclick = () => { closeMenu(); deleteBlock(it); };
    // 格子纸：申论答题纸的样子，再点一次还原
    menuEl.querySelector('.gridbtn').onclick = () => {
      const before = snap();
      if (it.grid) C.removeGrid(it); else C.applyGrid(it, 25);
      closeMenu();
      relayout();
      commit(before);
    };
    const lb = menuEl.querySelector('.lsbtn');
    if (lb) lb.onclick = () => openLsPop(lb, it, () => { closeMenu(); relayout(); });
    ui.appendChild(menuEl);
  }
  document.addEventListener('pointerdown', (e) => { if (menuEl && !menuEl.contains(e.target) && !(e.target.closest && (e.target.closest('.lockchip') || e.target.closest('.lspop')))) closeMenu(); }, true);

  function renderChrome() {
    const live = new Set();
    ui.querySelectorAll('.bcount').forEach((p) => p.remove());
    for (const it of S.doc.items) {
      const li = S.layout.items[it.id];
      if (it.type === 'mind') {
        const key = it.id + ':M';
        live.add(key);
        let chip = S.chips[key];
        if (!chip) {
          chip = el('div', 'lockchip locked', '<i class="ti ti-sitemap"></i>');
          chip.title = '思维导图（拖动调位置，点击编辑）';
          S.chips[key] = chip;
          ui.appendChild(chip);
          bindSpaceDrag(chip, it, () => activateMind(it.id));
        }
        chip.style.left = (PAGE.mx - 40) + 'px';
        chip.style.top = (li.top + 4) + 'px';
        continue;
      }
      const key = it.id + (it.locked ? ':L' : ':E');
      live.add(key);
      let chip = S.chips[key];
      if (!chip) {
        chip = el('div', 'lockchip hover' + (it.locked ? ' locked' : ''), `<i class="ti ${it.locked ? 'ti-lock' : 'ti-lock-open'}"></i>`);
        chip.style.display = 'none';
        chip.title = it.locked ? '单击解锁编辑 · 右键更多选项 · 拖动调位置' : '单击锁定 · 拖动调位置';
        S.chips[key] = chip;
        ui.appendChild(chip);
        bindSpaceDrag(chip, it, () => {
          const y = parseFloat(chip.style.top)+13;
          hideLock();
          if (it.locked) unlockBlock(it, y);
          else lockBlock(it);
        });
        if (it.locked) chip.oncontextmenu = e => {
          e.preventDefault(); e.stopPropagation();
          const x = Math.min(PAGE.w-175,parseFloat(chip.style.left));
          openBlockMenu(it,x,parseFloat(chip.style.top)+30);
        };
      }
      const rowH = it.locked && li.rows?.length ? li.rows.at(-1).h : it.size * C.ROW_H;
      if (S.showCount) {
        // 字数只统计整个文字块，显示在文字块右下角
        const p = el('div', 'bcount', `${C.countChars(it.text)} 字`);
        p.dataset.id = it.id;
        p.style.left = (PAGE.w - PAGE.mx) + 'px';
        const bottom = it.locked ? li.rows[li.rows.length - 1].y + rowH : li.bottom;
        // 格子纸：放到黑色外框下面，不和“100字”标记重叠
        p.style.top = (it.grid ? bottom + it.grid.cell * 0.8 + 8 : bottom + 4) + 'px';
        ui.appendChild(p);
      }
    }
    Object.keys(S.chips).forEach((id) => { if (!live.has(id)) { S.chips[id].remove(); delete S.chips[id]; } });
  }
  function updateCount() {
    if (!S.showCount) return;
    ui.querySelectorAll('.bcount').forEach((p) => {
      const it = S.doc.items.find((x) => x.id === p.dataset.id);
      if (it) p.textContent = `${C.countChars(it.text)} 字`;
    });
  }

  // 只在纸张左缘触发，进入同一文字块的边栏后固定位置，离开后再定位。
  let visibleLock = null;
  function hideLock() {
    if (visibleLock) visibleLock.style.display = 'none';
    visibleLock = null;
  }
  scroller.addEventListener('pointerleave', hideLock);
  scroller.addEventListener('scroll', hideLock, { passive:true });
  window.addEventListener('blur', hideLock);
  scroller.addEventListener('pointermove', e => {
    if (e.buttons || !S.layout || e.target.closest('.lockchip.hover')) return;
    const pt = toPaper(e);
    if (pt.x < 0 || pt.x > 36 || e.target.closest('.menu,.ebar,.ibar')) return hideLock();
    const it = S.doc.items.find(item => {
      const li = S.layout.items[item.id];
      return item.type === 'text' && li && pt.y >= li.top && pt.y <= li.bottom;
    });
    const chip = it && S.chips[it.id+(it.locked ? ':L' : ':E')];
    if (visibleLock === chip) return;
    hideLock();
    if (!chip) return;
    const li = S.layout.items[it.id];
    visibleLock = chip;
    chip.style.left = '5px';
    chip.style.top = Math.max(li.top,Math.min(li.bottom-26,pt.y-13))+'px';
    chip.style.display = 'flex';
  });

  /* ---------- 墨迹工具 ---------- */
  let act = null;
  let hlDoubleBase = null;
  overlay.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    closeMenu();
    if (activeEditor() && S.tool !== 'text') {
      // 在文字框外落笔：保持输入框内容，结束编辑
      document.activeElement.blur();
    }
    let tool = S.tool;
    const penEraser = e.pointerType === 'pen' && (e.button === 5 || (e.buttons & 32));
    if (penEraser) tool = 'eraser';
    const pt = toPaper(e);
    e.preventDefault();
    if (tool==='sketch') {
      if (act) return;
      if (S.editNote) finishNoteEdit();
      if (S.imgSel) selectImage(null);
      S.lastTap = hlDoubleBase = null;
      overlay.setPointerCapture(e.pointerId);
      act = startSketch(pt);
      act.pid = e.pointerId;
      return;
    }
    // 触控板双击：撤回第一击可能产生的单字高亮，改为一次批注插入。
    if (e.pointerType === 'mouse' && e.button === 0 && (!hlDoubleBase || performance.now() - hlDoubleBase.t >= 650)) {
      hlDoubleBase = { t: performance.now(), doc: snap(), historyLen: S.history.length, future: S.future.slice() };
    }
    // 图片：点空白处取消选中；导航工具单击选中；任何工具双击选中
    const him = hitImage(pt);
    const hmd = him ? null : hitMind(pt);
    if (S.imgSel) { selectImage(null); return; }
    // 图片、思维导图：导航工具单击选中，其他工具双击选中（第一下点出的小墨点会撤掉）
    const tgt = him ? { k: 'img', id: him.id } : hmd ? { k: 'mind', id: hmd.it.id, node: hmd.node } : null;
    if (tgt) {
      const now = performance.now();
      const pick = () => { if (tgt.k === 'img') selectImage(tgt.id); else activateMind(tgt.id, tgt.node); };
      if (tool === 'hand') { pick(); return; }
      if (S.lastTap && S.lastTap.img === tgt.id && now - S.lastTap.t < 450) {
        if (S.lastTap.stroke) {
          S.doc.strokes = S.doc.strokes.filter((x) => x.id !== S.lastTap.stroke);
          S.history.pop();
          relayout();
        }
        S.lastTap = null;
        pick();
        return;
      }
      S.lastTap = { img: tgt.id, t: now, stroke: null };
    } else S.lastTap = null;
    overlay.setPointerCapture(e.pointerId);
    const toolAct = () => {
      if (tool === 'straight') return startStraightInk(e, pt);
      if (PEN_TOOLS.includes(tool)) return startInk(e, pt, tool);
      if (HL_TOOLS.includes(tool)) {
        // 触控板/鼠标按当前混合预设滑选；数位笔仅在荧光色预设下保留空白处手绘。
        const h = hitChar(pt);
        if (h) return startMark(h, hlMarkCfg(tool));
        if (e.pointerType === 'pen' && activeHlPreset(tool).type === 'bg') return startInk(e, pt, tool);
        return null;
      }
      if (tool === 'eraser') return startErase(pt, !penEraser);
      if (tool === 'note') return startNote(pt);
      if (tool === 'laser') return Laser.press();
      if (tool === 'hand') return startPan(e);
      if (tool === 'anno') {
        const cfg = S.cfg.anno;
        const hs = hitShape(pt);
        if (hs) return startShapeDrag(hs, pt);
        // 文字（像微信截图里的）：点文字就改字（顶上出现拖动把手、右下角出现改框宽的把手）；点空白处新建，正在写的时候点空白处就是写完
        const hn = hitNote(pt);
        if (hn) { if (!(S.editNote && S.editNote.id === hn.id)) editNote(hn.id); return null; }
        if (cfg.m === 'text') {
          if (S.editNote) { finishNoteEdit(); return null; }
          createNote(pt, { c: cfg.c, s: ANNO_TEXT_SIZES[cfg.tsz == null ? 1 : cfg.tsz], f: 'sans', b: 1 });
          return null;
        }
        if (S.editNote) finishNoteEdit();
        if (cfg.m === 'circle' || cfg.m === 'rect' || cfg.m === 'arrow') return startShape(pt, cfg.m);
        // 直线、波浪线、着重号：落在锁定文字上按字块吸附，别处正常手绘
        const h = hitChar(pt);
        if (h) return startMark(h, { mode: 'ln', ln: cfg.m, c: cfg.c, w: cfg.w });
        return startInk(e, pt, 'anno');
      }
      return null;
    };
    // 隐藏分栏：除橡皮擦、镭射外任何工具都能按住上下拖（横着划出去就还是原来的工具）
    const hd = DIV_TOOLS.has(tool) && tool !== 'note' && !hitNote(pt) && hitDivider(pt);
    act = hd ? startDividerOr(hd, pt, toolAct) : toolAct();
    if (act) act.pid = e.pointerId;
  });
  // 分栏只在批注工具（⌘3）下能拖，其他工具不碰分栏，避免写字时误触
  const DIV_TOOLS = new Set(['note']);
  function startDividerOr(hd, pt, fallback) {
    const dd = startDividerDrag(hd, pt, () => {});
    let inner = null;
    return {
      move(evs) {
        if (!inner) {
          const p = toPaper(evs[evs.length - 1]);
          const dx = Math.abs(p.x - pt.x), dy = Math.abs(p.y - pt.y);
          if (Math.max(dx, dy) < 3) return;
          if (dx > dy * 1.3) { dd.cancel(); inner = fallback() || { move() {}, end() {} }; } else inner = dd;
        }
        inner.move(evs);
      },
      end() { (inner || dd).end(); },
    };
  }
  overlay.addEventListener('pointermove', (e) => {
    if (!act || e.pointerId !== act.pid) return;
    const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
    act.move(evs.length ? evs : [e]);
  });
  const endAct = (e) => {
    if (!act || e.pointerId !== act.pid) return;
    const a = act;
    act = null;
    if (e.type==='pointercancel' && a.cancel) a.cancel();
    else a.end(e);
    if (pendingBack) { const b = pendingBack; pendingBack = null; setTool(b); }
  };
  overlay.addEventListener('pointerup', endAct);
  overlay.addEventListener('pointercancel', endAct);
  overlay.addEventListener('dblclick', (e) => {
    if (e.button !== 0 || S.tool==='sketch') return;
    const pt = toPaper(e);
    // 只在真正的空白处新建文字块；双击图片、导图、批注或锁定文字仍交给各自逻辑。
    if (hitImage(pt) || hitMind(pt) || hitNote(pt) || hitChar(pt)) return;
    e.preventDefault();
    e.stopPropagation();
    if (hlDoubleBase && performance.now() - hlDoubleBase.t < 900) {
      S.doc = JSON.parse(hlDoubleBase.doc);
      S.history.length = hlDoubleBase.historyLen;
      S.future = hlDoubleBase.future;
      renderAll();
    }
    hlDoubleBase = null;
    createBlockAt(pt.y, '', true);
  });
  // macOS 触控板“双指轻点”会产生 contextmenu；混合标记和拉直笔都用它插入小型文字批注。
  overlay.addEventListener('contextmenu', (e) => {
    if (S.tool==='sketch') {
      e.preventDefault();
      e.stopPropagation();
      const pt = toPaper(e);
      if (S.editNote) finishNoteEdit();
      selectSketch(null);
      const n = hitNote(pt);
      if (n) editNote(n.id);
      else createNote(pt,{c:S.cfg.sketch.c,s:NOTE_SIZES[S.cfg.note.s]||17,f:'qingsong'});
      return;
    }
    if (!HL_TOOLS.includes(S.tool) && S.tool !== 'straight') return;
    e.preventDefault();
    e.stopPropagation();
    const pt = toPaper(e);
    if (S.editNote) finishNoteEdit();
    createNote(pt);
  });
  textLayer.addEventListener('pointermove', (e) => { if (act && e.pointerId === act.pid) act.move([e]); });
  textLayer.addEventListener('pointerup', endAct);
  textLayer.addEventListener('pointercancel', endAct);

  // 直线工具：从按下开始就只显示“起点 → 当前点”的直线，松手立即保存。
  function startStraightInk(e, pt) {
    const cfg = S.cfg.straight;
    const s = { id: C.uid(), t: 'pen', c: cfg.c, w: C.PEN_WIDTHS[cfg.w], sim: e.pointerType === 'pen' ? 0 : 1, pts: [] };
    const pressure = s.sim ? 0.5 : (e.pressure || 0.5);
    const start = [pt.x, pt.y, pressure];
    let end = start.slice(), raf = 0;
    const pathEl = C.makeStrokeEl(s, '');
    ink.appendChild(pathEl);
    const straightPoints = () => {
      const dist = Math.hypot(end[0] - start[0], end[1] - start[1]);
      if (dist < 0.5) return [start];
      const n = Math.max(2, Math.min(80, Math.ceil(dist / 6)));
      return Array.from({ length: n + 1 }, (_, i) => {
        const q = i / n;
        return [C.r2(start[0] + (end[0] - start[0]) * q), C.r2(start[1] + (end[1] - start[1]) * q), 0.5];
      });
    };
    const draw = () => { raf = 0; pathEl.setAttribute('d', C.strokePathD(s, straightPoints(), false)); };
    draw();
    return {
      move(evs) {
        const ev = evs[evs.length - 1], p = toPaper(ev);
        end = [p.x, p.y, s.sim ? 0.5 : (ev.pressure || 0.5)];
        if (!raf) raf = requestAnimationFrame(draw);
      },
      end() {
        cancelAnimationFrame(raf);
        pathEl.remove();
        const finalPts = straightPoints();
        const before = snap();
        s.snap = 'line';
        C.anchorStroke(S.layout, s, finalPts);
        S.doc.strokes.push(s);
        relayout();
        commit(before);
      },
    };
  }

  function startInk(e, pt, tool) {
    const cfg = S.cfg[tool];
    const isHl = HL_TOOLS.includes(tool);
    const s = { id: C.uid(), t: isHl ? 'hl' : 'pen', c: cfg.c, w: (isHl ? C.HL_WIDTHS : C.PEN_WIDTHS)[cfg.w], sim: e.pointerType === 'pen' ? 0 : 1, pts: [] };
    if (isHl) s.o = C.HL_LEVELS[cfg.a || 0];
    const pts = [];
    const pathEl = C.makeStrokeEl(s, '');
    ink.appendChild(pathEl);
    let raf = 0;
    const add = (ev) => {
      const p = toPaper(ev);
      const pr = s.sim ? 0.5 : (ev.pressure || 0.5);
      const last = pts[pts.length - 1];
      if (last && Math.hypot(p.x - last[0], p.y - last[1]) < 0.35 / S.zoom) { last[2] = Math.max(last[2], pr); return; }
      pts.push([p.x, p.y, pr]);
    };
    const draw = () => { raf = 0; pathEl.setAttribute('d', C.strokePathD(s, pts, false)); };
    add(e);
    draw();
    return {
      move(evs) { evs.forEach(add); if (!raf) raf = requestAnimationFrame(draw); },
      end() {
        cancelAnimationFrame(raf);
        pathEl.remove();
        if (!pts.length) return;
        const before = snap();
        C.anchorStroke(S.layout, s, pts);
        S.doc.strokes.push(s);
        relayout();
        commit(before);
        if (S.lastTap && !S.lastTap.stroke && performance.now() - S.lastTap.t < 450) {
          let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
          for (const q of pts) { x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]); }
          if (x1 - x0 < 6 && y1 - y0 < 6) S.lastTap.stroke = s.id;
        }
      },
    };
  }

  /* 画圈、方框：按住拖出来（从一角拖到对角），边拖边看到形状；和墨迹一样挂在行上，能擦能撤销 */
  function shapePts(kind, x0, y0, x1, y1) {
    if (kind === 'arrow') return [[C.r2(x0), C.r2(y0), 0.5], [C.r2(x1), C.r2(y1), 0.5]]; // 箭头：起点到终点
    const L = Math.min(x0, x1), R = Math.max(x0, x1), T = Math.min(y0, y1), B = Math.max(y0, y1);
    if (kind === 'rect') return [[L, T, 0.5], [R, T, 0.5], [R, B, 0.5], [L, B, 0.5], [L, T, 0.5]];
    const cx = (L + R) / 2, cy = (T + B) / 2, rx = (R - L) / 2, ry = (B - T) / 2;
    const out = [];
    for (let i = 0; i <= 72; i++) { const a = (i / 72) * Math.PI * 2; out.push([C.r2(cx + rx * Math.cos(a)), C.r2(cy + ry * Math.sin(a)), 0.5]); }
    return out;
  }
  /* 手绘画板：拖动期间只更新预览，松手后才写入笔记。 */
  const sketchWidths = [1.25, 2, 3.5];
  const sketchUI = document.createElementNS(C.SVGNS, 'g');
  sketchUI.classList.add('sketch-handles');
  const selectedSketch = () => S.sketchId && S.doc?.strokes.find(s => s.id === S.sketchId && s.t === 'sketch');
  const sketchGeo = s => Sketch.geometry(s, C.strokeAnchorY(S.layout,s));
  function selectSketch(s) {
    S.sketchId = s?.id;
    if (s) {
      const cfg = S.cfg.sketch;
      cfg.m = s.shape;
      cfg.c = s.c;
      cfg.si = S.slots.sketch.indexOf(s.c);
      cfg.w = sketchWidths.indexOf(s.w);
    }
    drawSketchHandles();
    renderTools();
  }
  function sketchOptions(o) {
    const cfg = S.cfg.sketch;
    const modes = [
      ['arrow','arrow-curve-right','箭头 · 拖两端调方向和长度，拖中点或两侧小点调曲线'],
      ['brace','braces','大括号 · 拖两端调方向，拖尖端改深度或翻转开口'],
      ['ellipse','oval','椭圆 · 按住 Shift 画正圆，拖上方圆点旋转'],
      ['asterisk',null,'星号 · 单击放置，拖动调整大小，按 Shift 保持比例'],
      ['triangle',null,'三角 · 单击放置，拖动调整大小，按 Shift 画等边三角形'],
      ['emphasis',null,'重点符 · 单击放置，拖动调整大小，拖上方圆点旋转'],
    ];
    for (const [mode,icon,title] of modes) {
      const glyph = icon ? `<i class="ti ti-${icon}"></i>` :
        `<svg width="19" height="19" viewBox="0 0 24 24" aria-hidden="true"><path d="${Sketch.markIcon(mode)}" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
      const b = el('button','mbtn sketch-mode'+(cfg.m===mode?' on':''),glyph);
      b.dataset.mode = mode;
      b.title = title;
      b.setAttribute('aria-label',title);
      b.onclick = () => { cfg.m = mode; saveCfg(); selectSketch(null); };
      o.appendChild(b);
    }
    const mind = el('button','mbtn sketch-mind','<i class="ti ti-hierarchy-2"></i>');
    mind.title = '插入手绘思维导图 · Tab 加子主题，回车加同级';
    mind.setAttribute('aria-label',mind.title);
    mind.onclick = () => insertMind(undefined,undefined,'sketch');
    o.appendChild(mind);
    o.appendChild(el('span','sep'));
    function styleSelection() {
      const s = selectedSketch(), width = sketchWidths[cfg.w];
      if (s && (s.c!==cfg.c || s.w!==width)) {
        const before = snap();
        s.c = cfg.c;
        s.w = width;
        Sketch.store(S.layout,s,sketchGeo(s));
        refreshStroke(s);
        relayout();
        commit(before);
      }
      saveCfg();
      renderTools();
    }
    colorRow(o,'sketch',cfg,(color,live) => {
      if (live) return;
      cfg.c = color;
      styleSelection();
    });
    o.appendChild(el('span','sep'));
    sketchWidths.forEach((width,i) => {
      const b = el('button','wbtn'+(cfg.w===i?' on':''),'<span></span>');
      b.firstChild.style.width = b.firstChild.style.height = [4,7,11][i]+'px';
      b.title = ['细','中','粗'][i];
      b.onclick = () => { cfg.w = i; styleSelection(); };
      o.appendChild(b);
    });
  }
  function drawSketchHandles(s=selectedSketch(),g) {
    sketchUI.remove();
    if (S.tool!=='sketch' || !s) return;
    sketchUI.replaceChildren();
    const z = S.zoom, h = Sketch.handles(s.shape,g||sketchGeo(s),z);
    const svg = (tag,attrs) => {
      const e = document.createElementNS(C.SVGNS,tag);
      for (const [k,v] of Object.entries(attrs)) e.setAttribute(k,v);
      sketchUI.appendChild(e);
    };
    const guides = s.shape==='arrow' ? [[h.a,h.c],[h.b,h.d]] :
      h.rotate ? [[h.top,h.rotate]] : [[h.a,h.b]];
    for (const [a,b] of guides) svg('path',{d:`M${a} L${b}`,stroke:'#5480d2','stroke-width':1/z,'stroke-dasharray':`${4/z} ${3/z}`});
    for (const [name,[cx,cy]] of Object.entries(h)) {
      const control = ['c','d','tip','rotate'].includes(name);
      svg('circle',{'data-part':name,cx,cy,r:(control?3.6:4.3)/z,fill:control?'#4475d4':'white',stroke:control?'white':'#4475d4','stroke-width':1.5/z});
    }
    ink.appendChild(sketchUI);
  }
  function sketchHit(pt) {
    const s = selectedSketch();
    if (s) {
      let part, best = 9/S.zoom;
      for (const [key,[x,y]] of Object.entries(Sketch.handles(s.shape,sketchGeo(s),S.zoom))) {
        const dist = Math.hypot(x-pt.x,y-pt.y);
        if (dist<best) { part = key; best = dist; }
      }
      if (part) return {s,part};
    }
    return {s:hitShape(pt,'sketch'),part:'move'};
  }
  function deleteSketch() {
    const s = selectedSketch();
    if (!s) return;
    const before = snap();
    S.doc.strokes = S.doc.strokes.filter(item => item!==s);
    selectSketch(null);
    relayout();
    commit(before);
  }
  function startSketch(pt) {
    const doc = S.doc, cfg = S.cfg.sketch, start = [pt.x,pt.y];
    const {s:existing,part} = sketchHit(pt);
    const s = existing || {id:C.uid(),t:'sketch',shape:cfg.m,c:cfg.c,w:sketchWidths[cfg.w]};
    const original = existing && sketchGeo(s);
    if (existing?.id!==S.sketchId) selectSketch(existing);
    const old = S.inkEls.get(s.id), draft = C.makeStrokeEl(s,'');
    let g = null;
    const cancel = () => {
      draft.remove();
      if (old) old.style.visibility = '';
      drawSketchHandles();
    };
    function move(evs) {
      if (S.doc!==doc || S.tool!=='sketch') return;
      const ev = evs[evs.length-1], p = toPaper(ev);
      const delta = [p.x-pt.x,p.y-pt.y];
      if (Math.hypot(...delta)<(existing?1:6)/S.zoom) {
        if (g) { g = null; cancel(); }
        return;
      }
      g = existing ? Sketch.edit(s.shape,original,part,delta,ev.shiftKey,S.zoom)
        : Sketch.create(s.shape,start,[p.x,p.y],ev.shiftKey);
      if (old) old.style.visibility = 'hidden';
      if (!draft.isConnected) ink.appendChild(draft);
      draft.setAttribute('d',Sketch.path(s,g));
      drawSketchHandles(s,g);
    }
    return {
      move, cancel,
      end(e) {
        if (S.doc!==doc || S.tool!=='sketch') return cancel();
        move([e]);
        cancel();
        if (!g) {
          const note = !existing && hitNote(pt);
          if (note) return editNote(note.id);
          const hit = !existing && hitMind(pt);
          if (hit?.node) return activateMind(hit.it.id,hit.node);
          if (existing || !Sketch.isMark(s.shape)) return;
          g = Sketch.stamp(s.shape,start);
        }
        const before = snap();
        Sketch.store(S.layout,s,g);
        if (existing) refreshStroke(s); else doc.strokes.push(s);
        S.sketchId = s.id;
        relayout();
        commit(before);
      },
    };
  }
  function hitShape(pt,type='mk') {
    const lim0 = 7 / Math.min(1.5, S.zoom);
    for (let n = S.doc.strokes.length - 1; n >= 0; n--) {
      const s = S.doc.strokes[n];
      if (s.t !== type) continue;
      const b = strokeBBox(s);
      if (pt.x < b.x0 - lim0 || pt.x > b.x1 + lim0 || pt.y < b.y0 - lim0 || pt.y > b.y1 + lim0) continue;
      const ay = C.strokeAnchorY(S.layout, s), lim = lim0 + s.w / 2;
      for (let i = 1; i < s.pts.length; i++) {
        if (s.breaks?.includes(i)) continue;
        const a = s.pts[i - 1], c = s.pts[i];
        if (segDist(pt.x, pt.y, a[0], a[1] + ay, c[0], c[1] + ay) < lim) return s;
      }
    }
    return null;
  }
  function startShapeDrag(s, pt) {
    const before = snap();
    const ay = C.strokeAnchorY(S.layout, s);
    const abs = s.pts.map((q) => [q[0], q[1] + ay, q[2]]);
    const e = S.inkEls.get(s.id);
    let dx = 0, dy = 0, moved = false;
    document.body.classList.add('dragging-shape');
    return {
      move(evs) {
        const p = toPaper(evs[evs.length - 1]);
        dx = p.x - pt.x; dy = p.y - pt.y;
        if (!moved && Math.hypot(dx, dy) < 2) return;
        moved = true;
        if (e) e.setAttribute('transform', `translate(${dx} ${ay + dy})`);
      },
      end() {
        document.body.classList.remove('dragging-shape');
        if (!moved) return;
        C.anchorStroke(S.layout, s, abs.map((q) => [q[0] + dx, q[1] + dy, q[2]]));
        S.bbox.delete(s.id);
        if (e) e._ay = null;
        refreshStroke(s);
        relayout();
        commit(before);
      },
    };
  }
  function startShape(pt, kind) {
    const cfg = S.cfg.anno;
    const s = { id: C.uid(), t: 'mk', shape: kind === 'circle' ? 'ellipse' : kind, c: cfg.c, w: ANNO_LINE_W[cfg.w] || 3, pts: [] };
    const draft = C.makeStrokeEl(s, '');
    draft.setAttribute(kind === 'arrow' ? 'fill-opacity' : 'stroke-opacity', '0.75');
    ink.appendChild(draft);
    const trail = [[pt.x, pt.y]];
    let last = pt;
    const draw = () => draft.setAttribute('d', C.strokePathD(s, shapePts(kind, pt.x, pt.y, last.x, last.y)));
    return {
      move(evs) {
        for (const ev of evs) { const p = toPaper(ev); last = p; trail.push([p.x, p.y]); }
        draw();
      },
      end() {
        draft.remove();
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        x0 = Math.min(pt.x, last.x); x1 = Math.max(pt.x, last.x); y0 = Math.min(pt.y, last.y); y1 = Math.max(pt.y, last.y);
        if (x1 - x0 < 6 && y1 - y0 < 6) return; // 只点了一下：不画
        const before = snap();
        C.anchorStroke(S.layout, s, kind === 'arrow' ? shapePts('arrow', pt.x, pt.y, last.x, last.y) : shapePts(kind, x0, y0, x1, y1));
        S.doc.strokes.push(s);
        relayout();
        commit(before);
      },
    };
  }
  function strokeBBox(s) {
    let b = S.bbox.get(s.id);
    if (b) return b;
    const ay = C.strokeAnchorY(S.layout, s);
    b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    for (const p of s.pts) {
      if (p[0] < b.x0) b.x0 = p[0]; if (p[0] > b.x1) b.x1 = p[0];
      if (p[1] + ay < b.y0) b.y0 = p[1] + ay; if (p[1] + ay > b.y1) b.y1 = p[1] + ay;
    }
    const pad = s.w / 2 + 1;
    b.x0 -= pad; b.y0 -= pad; b.x1 += pad; b.y1 += pad;
    S.bbox.set(s.id, b);
    return b;
  }
  function segDist(px, py, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay;
    const l2 = dx * dx + dy * dy;
    let t = l2 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
  }
  function startErase(pt, auto) {
    const before = snap();
    const removed = new Set();
    const R = 7 / Math.min(1.5, S.zoom);
    const test = (p) => {
      for (const s of S.doc.strokes) {
        if (removed.has(s.id)) continue;
        const b = strokeBBox(s);
        if (p.x < b.x0 - R || p.x > b.x1 + R || p.y < b.y0 - R || p.y > b.y1 + R) continue;
        const ay = C.strokeAnchorY(S.layout, s);
        const lim = R + s.w / 2;
        let hit = false;
        if (s.pts.length === 1) hit = Math.hypot(p.x - s.pts[0][0], p.y - s.pts[0][1] - ay) < lim;
        for (let i = 1; i < s.pts.length && !hit; i++) {
          if (s.breaks?.includes(i)) continue;
          const a = s.pts[i - 1], c = s.pts[i];
          if (segDist(p.x, p.y, a[0], a[1] + ay, c[0], c[1] + ay) < lim) hit = true;
        }
        if (hit) {
          removed.add(s.id);
          const e = S.inkEls.get(s.id);
          if (e) e.style.display = 'none';
        }
      }
      // 被标记笔标过的字块：橡皮擦碰到就把标记（高亮、下划线、加粗）擦掉
      const hc = hitChar(p);
      if (hc && hc.it.marks && hc.it.marks[hc.idx]) {
        delete hc.it.marks[hc.idx];
        markTouched.add(hc.it);
        renderLocked(hc.it);
      }
      for (const n of S.doc.notes) {
        if (removedNotes.has(n.id)) continue;
        const r = noteRect(n);
        if (p.x >= r.x0 - R && p.x <= r.x1 + R && p.y >= r.y0 - R && p.y <= r.y1 + R) {
          removedNotes.add(n.id);
          const d = noteEls.get(n.id);
          if (d) d.style.display = 'none';
        }
      }
    };
    const removedNotes = new Set();
    const markTouched = new Set();
    test(pt);
    return {
      move(evs) { evs.forEach((ev) => test(toPaper(ev))); },
      end() {
        // 擦除后自动切回上一个工具（设置里可关）；快捷键还按着就继续保持
        if (auto) springAfterUse('eraser');
        if (!removed.size && !removedNotes.size && !markTouched.size) return;
        S.doc.strokes = S.doc.strokes.filter((s) => !removed.has(s.id));
        S.doc.notes = S.doc.notes.filter((n) => !removedNotes.has(n.id));
        relayout();
        commit(before);
      },
    };
  }

  /* 套索 */
  let lassoSvg = null;
  function clearSel() {
    S.sel = null;
    ui.querySelectorAll('.selbox,.selbar').forEach((x) => x.remove());
  }
  function pointInPoly(x, y, poly) {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const xi = poly[i][0], yi = poly[i][1], xj = poly[j][0], yj = poly[j][1];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }
  function selBBox() {
    const b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    for (const s of S.doc.strokes) {
      if (!S.sel.ids.has(s.id)) continue;
      const bb = strokeBBox(s);
      b.x0 = Math.min(b.x0, bb.x0); b.y0 = Math.min(b.y0, bb.y0); b.x1 = Math.max(b.x1, bb.x1); b.y1 = Math.max(b.y1, bb.y1);
    }
    return b;
  }
  function drawSel(dx, dy) {
    ui.querySelectorAll('.selbox,.selbar').forEach((x) => x.remove());
    if (!S.sel) return;
    const b = selBBox();
    if (!isFinite(b.x0)) { S.sel = null; return; }
    dx = dx || 0; dy = dy || 0;
    const box = el('div', 'selbox');
    box.style.left = (b.x0 - 6 + dx) + 'px';
    box.style.top = (b.y0 - 6 + dy) + 'px';
    box.style.width = (b.x1 - b.x0 + 12) + 'px';
    box.style.height = (b.y1 - b.y0 + 12) + 'px';
    box.style.pointerEvents = 'none';
    ui.appendChild(box);
    const bar = el('div', 'selbar', `<button class="del"><i class="ti ti-trash"></i>删除</button>`);
    bar.style.left = (b.x0 - 6 + dx) + 'px';
    bar.style.top = (b.y0 - 44 + dy) + 'px';
    bar.querySelector('.del').onclick = deleteSel;
    ui.appendChild(bar);
    S.sel.box = b;
  }
  function deleteSel() {
    if (!S.sel) return;
    const before = snap();
    const ids = S.sel.ids;
    S.doc.strokes = S.doc.strokes.filter((s) => !ids.has(s.id));
    clearSel();
    relayout();
    commit(before);
  }
  function startLasso(pt) {
    if (S.sel && S.sel.box) {
      const b = S.sel.box;
      if (pt.x >= b.x0 - 6 && pt.x <= b.x1 + 6 && pt.y >= b.y0 - 6 && pt.y <= b.y1 + 6) return startMoveSel(pt);
    }
    clearSel();
    const poly = [[pt.x, pt.y]];
    if (!lassoSvg) {
      lassoSvg = document.createElementNS(C.SVGNS, 'svg');
      lassoSvg.style.cssText = 'position:absolute;left:0;top:0;overflow:visible;pointer-events:none';
      lassoSvg.setAttribute('width', '1');
      lassoSvg.setAttribute('height', '1');
    }
    ui.appendChild(lassoSvg);
    lassoSvg.innerHTML = '';
    const line = document.createElementNS(C.SVGNS, 'polygon');
    line.setAttribute('class', 'lasso-line');
    lassoSvg.appendChild(line);
    const draw = () => line.setAttribute('points', poly.map((p) => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' '));
    return {
      move(evs) { evs.forEach((ev) => { const p = toPaper(ev); poly.push([p.x, p.y]); }); draw(); },
      end() {
        lassoSvg.remove();
        if (poly.length < 3) return;
        const ids = new Set();
        for (const s of S.doc.strokes) {
          const ay = C.strokeAnchorY(S.layout, s);
          let inside = 0, total = 0;
          const step = Math.max(1, Math.floor(s.pts.length / 40));
          for (let i = 0; i < s.pts.length; i += step) { total++; if (pointInPoly(s.pts[i][0], s.pts[i][1] + ay, poly)) inside++; }
          if (total && inside / total >= 0.5) ids.add(s.id);
        }
        if (ids.size) { S.sel = { ids }; drawSel(); }
      },
    };
  }
  function startMoveSel(pt) {
    const before = snap();
    const ids = S.sel.ids;
    let dx = 0, dy = 0;
    return {
      move(evs) {
        const p = toPaper(evs[evs.length - 1]);
        dx = p.x - pt.x; dy = p.y - pt.y;
        for (const id of ids) {
          const e = S.inkEls.get(id);
          if (e) e.setAttribute('transform', `translate(${dx} ${e._ay + dy})`);
        }
        drawSel(dx, dy);
      },
      end() {
        if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) { drawSel(); return; }
        for (const s of S.doc.strokes) {
          if (!ids.has(s.id)) continue;
          const abs = C.absPoints(S.layout, s).map((p) => [p[0] + dx, p[1] + dy, p[2]]);
          C.anchorStroke(S.layout, s, abs);
          refreshStroke(s);
        }
        relayout();
        commit(before);
        drawSel();
      },
    };
  }

  /* 字块高亮：点击或按住滑动 */
  function hitChar(pt, onlyIt) {
    const L = S.layout;
    for (const it of S.doc.items) {
      if (!it.locked) continue;
      if (onlyIt && it !== onlyIt) continue;
      const li = L.items[it.id];
      if (!li || !li.rows.length) continue;
      const clamp = !!onlyIt;
      if (!clamp && (pt.y < li.top - 2 || pt.y > li.bottom)) continue;
      const gap = it.size * C.ROW_GAP;
      let row = null, bestD = Infinity;
      for (const r of li.rows) {
        if (pt.y >= r.y - gap / 2 && pt.y <= r.y + r.h + gap / 2) { row = r; bestD = 0; break; }
        const d = Math.abs(pt.y - (r.y + r.h / 2));
        if (d < bestD) { bestD = d; row = r; }
      }
      if (!row || (!clamp && bestD > 0)) continue;
      const line = it.lines[row.k];
      if (line.e === line.s) { if (clamp) return { it, idx: line.s }; continue; }
      const x = pt.x - PAGE.mx;
      const endX = it.xs[line.e - 1] + it.ws[line.e - 1];
      if (!clamp && (x < -8 || x > endX + 8)) continue;
      let idx = line.s;
      for (let k = line.s; k < line.e; k++) {
        const prevEnd = k > line.s ? it.xs[k - 1] + it.ws[k - 1] : it.xs[k];
        const boundary = (prevEnd + it.xs[k]) / 2;
        if (x >= boundary) idx = k;
      }
      return { it, idx };
    }
    return null;
  }
  function applyMarks(it, base, a, b, cfg) {
    const m = JSON.parse(JSON.stringify(base || {}));
    let lo = Math.min(a, b), hi = Math.max(a, b);
    // 滑动起点、终点落在空格上时不算进去（比如段首缩进）
    const blank = (k) => /\s/.test(it.chars[k] || '');
    while (lo < hi && blank(lo)) lo++;
    while (hi > lo && blank(hi)) hi--;
    const anchor = (base && base[a]) || {};
    let remove = false;
    if (cfg.mode === 'bg') remove = anchor.bg === cfg.c;
    else if (cfg.mode === 'b') remove = !!anchor.b;
    else if (cfg.mode === 'u') remove = !!anchor.u;
    else if (cfg.mode === 'ln') remove = anchor.ln === cfg.ln && anchor.lc === cfg.c;
    for (let k = lo; k <= hi; k++) {
      const c = it.chars[k];
      if (c === '\n' || c == null) continue;
      if (cfg.mode === 'clear') { delete m[k]; continue; }
      const cur = Object.assign({}, m[k] || {});
      if (cfg.mode === 'bg') { if (remove) delete cur.bg; else cur.bg = cfg.c; }
      if (cfg.mode === 'b') { if (remove) delete cur.b; else cur.b = 1; }
      if (cfg.mode === 'u') { if (remove) delete cur.u; else cur.u = 1; }
      if (cfg.mode === 'ln') { if (remove) { delete cur.ln; delete cur.lc; delete cur.lw; } else { cur.ln = cfg.ln; cur.lc = cfg.c; cur.lw = cfg.w; } }
      if (Object.keys(cur).length) m[k] = cur; else delete m[k];
    }
    return m;
  }
  function startMark(h, annoCfg) {
    const it = h.it;
    const base = it.marks || {};
    const cfg = annoCfg || hlMarkCfg();
    let cur = h.idx;
    let m = applyMarks(it, base, h.idx, cur, cfg);
    renderLocked(it, m);
    return {
      move(evs) {
        const p = toPaper(evs[evs.length - 1]);
        const hh = hitChar(p, it);
        if (!hh || hh.idx === cur) return;
        cur = hh.idx;
        m = applyMarks(it, base, h.idx, cur, cfg);
        renderLocked(it, m);
      },
      end() {
        const before = snap();
        it.marks = m;
        renderLocked(it);
        commit(before);
      },
    };
  }

  // 导航：拖一下移动画布，抬笔后自动回到上一个工具（像 PS 里按住空格拖动）
  function startPan(e) {
    const x0 = e.clientX, y0 = e.clientY, sl = scroller.scrollLeft, st = scroller.scrollTop;
    document.body.style.cursor = 'grabbing';
    return {
      move(evs) { const ev = evs[evs.length - 1]; scroller.scrollLeft = sl - (ev.clientX - x0); scroller.scrollTop = st - (ev.clientY - y0); },
      end() {
        document.body.style.cursor = '';
        if (!spacePan) springAfterUse('hand');
      },
    };
  }
  let spacePan = null;
  /* 弹簧工具：用快捷键（比如笔上的按键）切到橡皮擦或导航时，
     按键还按着 → 抬笔后继续保持；按键松开 → 回到上一个工具。
     如果只是点了一下快捷键，就用完一次自动切回。 */
  let spring = null;
  function springAfterUse(tool) {
    if (S.tool !== tool || S.lastTool === tool) return;
    if (spring && spring.tool === tool && spring.held) { spring.used = true; return; }
    if (S.settings.autoEraser) setTool(S.lastTool);
  }
  function springKeyUp(e) {
    if (!spring || !spring.held) return;
    if (e.code !== spring.code && e.key !== 'Meta' && e.key !== 'Control') return;
    spring.held = false;
    if (spring.used && S.tool === spring.tool && S.lastTool !== spring.tool) {
      if (act) pendingBack = S.lastTool; else setTool(S.lastTool);
    }
    spring = null;
  }
  document.addEventListener('keyup', springKeyUp);
  window.addEventListener('blur', () => { if (spring) spring.held = false; });
  document.addEventListener('keydown', (e) => {
    if (e.code !== 'Space' || e.repeat || e.metaKey || e.ctrlKey) return;
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
    e.preventDefault();
    if (!spacePan && S.tool !== 'hand') { spacePan = S.tool; setTool('hand'); }
  });
  document.addEventListener('keyup', (e) => {
    if (e.code !== 'Space' || !spacePan) return;
    const back = spacePan;
    spacePan = null;
    if (act) return void (pendingBack = back);
    setTool(back);
  });
  let pendingBack = null;


  /* ---------- 镭射：悬空只有光点，按下时才有尾迹；不写进笔记，支持穿透覆盖所有界面 ---------- */
  const Laser = (() => {
    const stage = document.createElement('div');
    stage.id = 'laser-stage';
    try { stage.setAttribute('popover', 'manual'); } catch {}
    const cv = document.createElement('canvas');
    cv.id = 'laser';
    stage.appendChild(cv);
    document.body.appendChild(stage);
    const ctx = cv.getContext('2d');
    let boardOn = false, overlayOn = false, down = false, raf = 0, cur = null, dpr = 1;
    let pts = [];
    let browserLaserSent = false;
    const LIFE = 450;

    function isActive() {
      return overlayOn || (boardOn && !hasOverlaySurface());
    }
    function rgb() {
      const h = String(S.cfg.laser.c || '#FF0000').replace('#', '').slice(0, 6);
      return [0, 2, 4].map((n) => parseInt(h.slice(n, n + 2), 16) || 0);
    }
    function resize() {
      dpr = window.devicePixelRatio || 1;
      cv.width = Math.round(innerWidth * dpr);
      cv.height = Math.round(innerHeight * dpr);
    }
    resize();
    window.addEventListener('resize', resize);

    function clearCanvas() {
      pts = [];
      cur = null;
      down = false;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, cv.width, cv.height);
    }

    function showTopLayer() {
      if (typeof stage.showPopover !== 'function') return;
      try {
        if (stage.matches(':popover-open')) stage.hidePopover();
      } catch {}
      try { stage.showPopover(); } catch {}
    }

    function hideTopLayer() {
      if (typeof stage.hidePopover !== 'function') return;
      try {
        if (stage.matches(':popover-open')) stage.hidePopover();
      } catch {}
    }

    function syncBrowserLaser() {
      const brActive = !!(window.IncognitoBrowser && window.IncognitoBrowser.active && window.IncognitoBrowser.active());
      const wantBrowser = !!(overlayOn && brActive);
      if (wantBrowser || browserLaserSent) {
        browserLaserSent = wantBrowser;
        window.api?.browserSetLaser?.({
          active: wantBrowser,
          color: S.cfg.laser.c || '#FF0000',
          slotCode: laserSlotCode(),
        }).catch?.(() => {});
      }
    }

    function syncVisualState() {
      const brActive = !!(window.IncognitoBrowser && window.IncognitoBrowser.active && window.IncognitoBrowser.active());
      const domOverlay = !!(overlayOn && !brActive);
      document.body.classList.toggle('laser-overlay', domOverlay);
      if (isActive()) {
        showTopLayer();
      } else {
        clearCanvas();
        hideTopLayer();
      }
      syncBrowserLaser();
    }

    function kick() { if (!raf) raf = requestAnimationFrame(frame); }
    // 一整条平滑路径一次画完，避免分段叠加出现小圆点
    function tailPath(list) {
      ctx.beginPath();
      ctx.moveTo(list[0].x, list[0].y);
      for (let i = 1; i < list.length - 1; i++) {
        const mx = (list[i].x + list[i + 1].x) / 2, my = (list[i].y + list[i + 1].y) / 2;
        ctx.quadraticCurveTo(list[i].x, list[i].y, mx, my);
      }
      const l = list[list.length - 1];
      ctx.lineTo(l.x, l.y);
    }
    function frame() {
      raf = 0;
      const now = performance.now();
      pts = pts.filter((p) => now - p.t < LIFE);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, innerWidth, innerHeight);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      const [r, g, b] = rgb();
      if (pts.length > 1) {
        const passes = [[0, 2.5, 0.28], [0.45, 4, 0.55], [0.75, 5.5, 0.95]];
        for (const [from, w, al] of passes) {
          const list = pts.filter((p) => (now - p.t) / LIFE <= 1 - from);
          if (list.length < 2) continue;
          ctx.save();
          if (al > 0.9) { ctx.shadowColor = `rgba(${r},${g},${b},0.8)`; ctx.shadowBlur = 10; }
          ctx.strokeStyle = `rgba(${r},${g},${b},${al})`;
          ctx.lineWidth = w;
          tailPath(list);
          ctx.stroke();
          ctx.restore();
        }
      }
      if (cur) {
        ctx.save();
        ctx.shadowColor = `rgba(${r},${g},${b},0.95)`;
        ctx.shadowBlur = 16;
        ctx.fillStyle = S.cfg.laser.c;
        ctx.beginPath();
        ctx.arc(cur.x, cur.y, down ? 6.5 : 5.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        ctx.fillStyle = 'rgba(255,225,225,0.95)';
        ctx.beginPath();
        ctx.arc(cur.x, cur.y, 2, 0, Math.PI * 2);
        ctx.fill();
      }
      if (pts.length) kick();
    }

    const evName = 'onpointerrawupdate' in window ? 'pointerrawupdate' : 'pointermove';
    const isDomOverlayActive = () => !!(overlayOn && !(window.IncognitoBrowser?.active?.()));

    window.addEventListener(evName, (e) => {
      if (!isActive()) return;
      // 白板模式下仅追踪工作区，覆盖模式下全屏追踪并阻止底层 hover 误弹出控制栏
      if (!overlayOn && !scroller.contains(e.target)) return;
      const evs = e.getCoalescedEvents && e.getCoalescedEvents().length ? e.getCoalescedEvents() : [e];
      const now = performance.now();
      if (down) for (const ev of evs) pts.push({ x: ev.clientX, y: ev.clientY, t: now });
      const last = evs[evs.length - 1];
      cur = { x: last.clientX, y: last.clientY };
      if (isDomOverlayActive()) e.stopImmediatePropagation();
      kick();
    }, true);
    if (evName !== 'pointermove') {
      window.addEventListener('pointermove', (e) => {
        if (!isDomOverlayActive()) return;
        // 阻止考官/视频播放器等底部控制栏因鼠标划过弹出
        e.stopImmediatePropagation();
      }, true);
    }

    window.addEventListener('pointerdown', (e) => {
      if (!isDomOverlayActive()) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.button === 2) {
        setOverlay(false);
        scheduleControllerSync();
        return;
      }
      if (e.button !== 0) return;
      down = true;
      cur = { x: e.clientX, y: e.clientY };
      pts.push({ x: e.clientX, y: e.clientY, t: performance.now() });
      kick();
    }, true);

    const endOverlayPress = (e) => {
      if (!isDomOverlayActive()) return;
      if (down) { down = false; kick(); }
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    window.addEventListener('pointerup', endOverlayPress, true);
    window.addEventListener('pointercancel', endOverlayPress, true);

    const blockOverlayClick = (e) => {
      if (!isDomOverlayActive()) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    window.addEventListener('click', blockOverlayClick, true);
    window.addEventListener('dblclick', blockOverlayClick, true);
    window.addEventListener('contextmenu', blockOverlayClick, true);

    document.documentElement.addEventListener('pointerleave', () => {
      if (!isActive()) return;
      cur = null;
      down = false;
      kick();
    });
    window.addEventListener('blur', () => {
      if (!isActive()) return;
      cur = null;
      down = false;
      kick();
    });

    function setOverlay(v) {
      const next = !!v && hasOverlaySurface();
      if (overlayOn === next) {
        if (next) syncVisualState();
        return;
      }
      overlayOn = next;
      if (overlayOn) {
        // 开启覆盖层镭射时清掉题本等输入框的闪烁光标，画面更干净
        const ae = document.activeElement;
        if (ae && ae.closest && ae.closest('#fp-questions, #fp-timer')) {
          try { ae.blur(); } catch {}
        }
      } else {
        clearCanvas();
      }
      syncVisualState();
      if (overlayOn) kick();
    }

    if (window.api?.onBrowserLaserOff) {
      window.api.onBrowserLaserOff(() => {
        if (overlayOn) {
          setOverlay(false);
          scheduleControllerSync();
        }
      });
    }

    return {
      active(v) {
        boardOn = !!v;
        if (!boardOn && !overlayOn) clearCanvas();
        syncVisualState();
      },
      setOverlay,
      isOverlay: () => overlayOn,
      isActive,
      syncColor() {
        syncBrowserLaser();
        if (isActive()) kick();
      },
      syncSurface() {
        if (overlayOn && !hasOverlaySurface()) {
          overlayOn = false;
          clearCanvas();
        }
        syncVisualState();
      },
      raiseTopLayer() {
        if (isActive()) showTopLayer();
      },
      press() {
        down = true;
        if (cur) pts.push({ x: cur.x, y: cur.y, t: performance.now() });
        kick();
        return { move() {}, end() { down = false; kick(); } };
      },
      getDebugState() {
        let popoverOpen = false;
        try { popoverOpen = stage.matches(':popover-open'); } catch {}
        return {
          active: isActive(),
          overlay: overlayOn,
          board: boardOn,
          down,
          cur,
          ptsCount: pts.length,
          popoverOpen,
          color: S.cfg.laser.c,
        };
      },
    };
  })();

  /* ---------- 图片 ---------- */
  const imgLayer = $('#imglayer');
  function imgById(id) { return (S.doc.images || []).find((x) => x.id === id); }
  function fileToDataURL(file) {
    return new Promise((resolve) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.readAsDataURL(file); });
  }
  const imgEls = new Map();
  function renderImages() {
    const list = S.doc.images || [];
    const live = new Set();
    list.forEach((im) => {
      live.add(im.id);
      im._top = C.imageTop(S.layout, im);
      let box = imgEls.get(im.id);
      if (!box || box._ref !== im.ref) {
        if (box) box.remove();
        box = C.renderImage(im, S.assets[im.ref], imgLayer);
        box._ref = im.ref;
        imgEls.set(im.id, box);
      } else C.layoutImageBox(box, im);
      imgLayer.appendChild(box); // 保持图层顺序
    });
    for (const [id, box] of imgEls) if (!live.has(id)) { box.remove(); imgEls.delete(id); }
    drawImgSel();
  }
  function hitImage(pt) {
    const list = S.doc.images || [];
    for (let i = list.length - 1; i >= 0; i--) {
      const im = list[i];
      const top = C.imageTop(S.layout, im);
      if (pt.x >= im.x && pt.x <= im.x + im.w && pt.y >= top && pt.y <= top + im.h) return im;
    }
    return null;
  }
  function viewCenter() {
    const r = scroller.getBoundingClientRect(), pr = paper.getBoundingClientRect();
    return { x: (r.left + r.width / 2 - pr.left) / S.zoom, y: (r.top + r.height / 2 - pr.top) / S.zoom };
  }
  // 每张段间图绑定后一个文字块，在编辑或导出重新排版时占位。
  function splitForFigure(im, target) {
    const { it, pos } = target;
    const chars = Array.from(it.text), styles = C.charStyles(it);
    let left = Math.min(chars.length, pos?.a ?? chars.length);
    let right = Math.min(chars.length, pos?.b ?? left);
    if (chars[left-1] === '\n') left--;
    if (chars[right] === '\n') right++;
    const part = (start, end) => {
      const marks = {};
      for (const [k,v] of Object.entries(it.marks || {})) {
        if (+k >= start && +k < end) marks[+k-start] = v;
      }
      return { text: chars.slice(start,end).join(''), runs: C.stylesToRuns(styles.slice(start,end)), marks };
    };
    let after = it;
    const tail = part(right, chars.length);
    if (left > 0) {
      after = { ...it, id: C.uid(), spaceBefore: 0, rowGaps: {} };
      Object.assign(it, part(0,left));
      S.doc.items.splice(S.doc.items.indexOf(it)+1,0,after);
    }
    Object.assign(after, tail);
    if (!tail.text && after.level) {
      const v = S.cfg.text;
      Object.assign(after, { level: 0, font: v.font, size: v.size, color: v.c, bold: !!v.bold, ls: v.ls });
    }
    im.beforeId = after.id;
    im.gap = S.settings.imageGap;
    return after;
  }
  async function insertImage(url, at, target) {
    const doc = S.doc;
    const dim = await new Promise((resolve) => { const i = new Image(); i.onload = () => resolve({ w: i.naturalWidth, h: i.naturalHeight }); i.onerror = () => resolve(null); i.src = url; });
    if (!dim || !dim.w || doc !== S.doc) return;
    const ref = C.uid();
    S.assets[ref] = url;
    await Store.saveAsset(ref, url);
    if (doc !== S.doc) return;
    if (target && (!doc.items.includes(target.it) || target.it.locked || target.it.text !== target.text)) {
      toast('插入位置已变化，请重新粘贴图片'); return;
    }
    let w = dim.w >= 600 ? dim.w / 2 : dim.w; // Retina 截图按一半尺寸放
    w = Math.min(w, PAGE.cw, target ? PAGE.ch * dim.w / dim.h : Infinity);
    const h = w * dim.h / dim.w;
    const c = at || viewCenter();
    const x = Math.max(0, Math.min(PAGE.w - w, (at ? c.x : PAGE.w / 2) - w / 2));
    const top = Math.max(0, c.y - h / 2);
    const im = { id: C.uid(), ref, nw: dim.w, nh: dim.h, x: C.r2(x), w: C.r2(w), h: C.r2(h), crop: { l: 0, t: 0, r: 0, b: 0 } };
    flushTyping();
    const before = snap();
    const after = target && splitForFigure(im, target);
    if (!after) Object.assign(im, { a: 'top', ay: 0, dy: C.r2(top) });
    S.doc.images.push(im);
    if (after) {
      renderAll();
      const ce = S.edEls[after.id].ce;
      ce.focus({ preventScroll: true }); setSelOffsets(ce,0,0);
      const rect = ce.getBoundingClientRect(), viewport = scroller.getBoundingClientRect();
      if (rect.top > viewport.bottom-60) scroller.scrollTop += rect.top-viewport.bottom+100;
    } else relayout();
    commit(before);
    selectImage(im.id);
  }
  function selectImage(id, crop) {
    if (S.imgSel && S.imgSel.id) S.lastSelId = S.imgSel.id;
    S.imgSel = id ? { id, crop: !!crop } : null;
    selKey = '#';
    drawImgSel();
  }
  let selKey = null, selEls = null;
  const HPOS = { nw: [0, 0], n: [0.5, 0], ne: [1, 0], e: [1, 0.5], se: [1, 1], s: [0.5, 1], sw: [0, 1], w: [0, 0.5] };
  function drawImgSel() {
    const im = S.imgSel ? imgById(S.imgSel.id) : null;
    if (S.imgSel && !im) S.imgSel = null;
    const crop = !!(im && S.imgSel.crop && !im.locked);
    const key = im ? [im.id, crop, !!im.locked, im.beforeId, S.zoom].join('|') : null;
    if (key !== selKey || (im && selEls?.image !== im)) {
      if (selEls) selEls.all.forEach((x) => x.remove());
      selEls = null;
      selKey = key;
      if (!im) return;
      selEls = buildSel(im, crop);
    }
    if (selEls) positionSel(im, crop);
  }
  function buildSel(im, crop) {
    const z = S.zoom;
    const E = { all: [], hs: {}, image: im };
    const add = (x) => { ui.appendChild(x); E.all.push(x); return x; };
    if (crop) E.ghost = add(el('div', 'ighost', `<img src="${S.assets[im.ref] || ''}">`));
    E.frame = add(el('div', 'imgsel' + (im.locked ? ' locked' : '') + (crop ? ' crop' : '')));
    E.frame.style.borderWidth = (1.5 / z) + 'px';
    if (!im.locked) {
      bindImgDrag(E.frame, im, 'move');
      E.grip = add(el('div', 'igrip', '<i class="ti ti-grip-horizontal"></i>'));
      E.grip.title = im.beforeId ? '左右对齐 · 转为自由图片后可上下移动' : '移动图片 · 按住 Option 暂停吸附';
      E.grip.style.transform = `translate(-50%,-100%) scale(${1 / z})`;
      E.grip.style.transformOrigin = '50% 100%';
      bindImgDrag(E.grip, im, 'move');
      for (const k of crop ? Object.keys(HPOS) : ['nw', 'ne', 'se', 'sw']) {
        const hd = add(el('div', 'ih ' + k));
        hd.style.transform = `translate(-50%,-50%) scale(${1 / z})`;
        bindImgDrag(hd, im, (crop ? 'crop-' : 'size-') + k);
        E.hs[k] = hd;
      }
    }
    const bar = add(el('div', 'ibar'));
    const btns = crop ? [['done', 'ti-check', '完成裁剪']] : [
      ...(im.beforeId ? [['float', 'ti-stack-pop', '转为自由图片，取消段间占位']] : []),
      ['crop', 'ti-crop', '裁剪'], ['dup', 'ti-copy-plus', '复制一份'], ['cut', 'ti-cut', '剪切'],
      ['lock', im.locked ? 'ti-lock' : 'ti-lock-open', im.locked ? '解锁' : '锁定'],
      ['up', 'ti-stack-pop', '上移一层'], ['down', 'ti-stack-push', '下移一层'], ['del', 'ti-trash', '删除'],
    ];
    for (const [k, ic, nm] of btns) {
      const b = el('button', k === 'del' ? 'danger' : '', `<i class="ti ${ic}"></i>`);
      b.title = nm;
      if (k === 'float') { b.textContent = '浮动'; b.classList.add('float-picture'); }
      if (im.locked && (k === 'float' || k === 'crop' || k === 'cut')) b.disabled = true;
      b.onpointerdown = (ev) => ev.stopPropagation();
      b.onclick = () => imgAction(k, im);
      bar.appendChild(b);
    }
    bar.style.transform = `translate(-50%,-100%) scale(${1 / z})`;
    bar.style.transformOrigin = '50% 100%';
    E.bar = bar;
    return E;
  }
  function positionSel(im, crop) {
    const E = selEls, z = S.zoom;
    const top = C.imageTop(S.layout, im);
    const box = (x, l, t, w, h) => { x.style.left = l + 'px'; x.style.top = t + 'px'; if (w != null) { x.style.width = w + 'px'; x.style.height = h + 'px'; } };
    if (E.ghost) {
      const c = im.crop, fw = im.w / (1 - c.l - c.r), fh = im.h / (1 - c.t - c.b);
      box(E.ghost, im.x - c.l * fw, top - c.t * fh, fw, fh);
    }
    box(E.frame, im.x, top, im.w, im.h);
    if (E.grip) box(E.grip, im.x + im.w / 2, top);
    for (const k in E.hs) box(E.hs[k], im.x + HPOS[k][0] * im.w, top + HPOS[k][1] * im.h);
    const half = Math.min(PAGE.w/2,E.bar.offsetWidth / (2*z));
    const barX = Math.max(half, Math.min(PAGE.w-half, im.x+im.w/2));
    const barY = top - (im.locked ? 12 : 30) / z;
    box(E.bar, barX, barY < 44/z ? top + 48/z : barY);
  }
  // 所有坐标均为纸面单位，命中半径则保持为屏幕像素。
  function snapFigure(im, x, y, w, h, show) {
    const page = Math.max(0, Math.floor((y+h/2)/PAGE.h))*PAGE.h;
    const gap = S.settings.imageGap;
    for (const vertical of [true,false]) {
      const step = vertical ? S.settings.stepX : S.settings.stepY;
      if (!step || (!vertical && im.beforeId)) continue;
      const ticks = el('div','snap-guide ticks-guide');
      const period = step*Math.max(1,Math.ceil(4/(step*S.zoom)));
      Object.assign(ticks.style, {
        top: page+'px', left: '0', width: (vertical ? PAGE.w : 8/S.zoom)+'px',
        height: (vertical ? 8/S.zoom : PAGE.h)+'px',
        background: `repeating-linear-gradient(to ${vertical ? 'right' : 'bottom'}, #ad5586 0 ${1/S.zoom}px, transparent ${1/S.zoom}px ${period}px)`
      });
      ui.appendChild(ticks);
    }
    const axis = (v, size, start, length, margin, step) => {
      let best = null;
      function offer(value, line, label = '', radius = 6/S.zoom) {
        const dist = Math.abs(v-value);
        if (dist <= radius && (!best || dist < best.dist)) best = { value, line, label, dist };
      }
      function edges(lo, hi) {
        offer(lo, lo);
        offer(hi-size, hi);
        offer((lo+hi-size)/2, (lo+hi)/2);
      }
      edges(start,start+length);
      edges(start+margin,start+length-margin);
      return {
        neighbor(lo,hi,overlap) {
          edges(lo,hi);
          if (overlap) {
            offer(hi+gap,hi+gap,gap+' px');
            offer(lo-gap-size,lo-gap,gap+' px');
          }
        },
        result(vertical) {
          if (!best && step > 0) {
            const tick = Math.round((v-start)/step)*step;
            offer(start+tick,start+tick,tick+' px',Math.min(step*.4,5/S.zoom));
          }
          if (best) show(vertical,best.line,best.label,page);
          return best ? best.value : v;
        }
      };
    };
    const X = axis(x,w,0,PAGE.w,PAGE.mx,S.settings.stepX);
    const Y = axis(y,h,page,PAGE.h,PAGE.my,S.settings.stepY);
    if (!im.beforeId) {
      for (const li of Object.values(S.layout.items)) {
        if (li.bottom >= page && li.top < page+PAGE.h) Y.neighbor(li.top,li.bottom,true);
      }
      for (const other of S.doc.images) {
        if (other === im) continue;
        const top = C.imageTop(S.layout,other);
        if (top+other.h < page || top >= page+PAGE.h) continue;
        X.neighbor(other.x,other.x+other.w,y+h > top && y < top+other.h);
        Y.neighbor(top,top+other.h,x+w > other.x && x < other.x+other.w);
      }
    }
    return [X.result(true), im.beforeId ? y : Y.result(false)];
  }
  function showGuide(vertical,line,label,page) {
    const guide = el('div','snap-guide');
    Object.assign(guide.style, {
      left: (vertical ? line : 0)+'px', top: (vertical ? page : line)+'px',
      width: (vertical ? 1/S.zoom : PAGE.w)+'px', height: (vertical ? PAGE.h : 1/S.zoom)+'px'
    });
    if (label) {
      const tag = el('span'); tag.textContent = label;
      tag.style.transform = 'scale('+(1/S.zoom)+')';
      guide.appendChild(tag);
    }
    ui.appendChild(guide);
  }
  function clearGuides() { ui.querySelectorAll('.snap-guide').forEach(g => g.remove()); }
  function bindImgDrag(handle, im, mode) {
    handle.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      e.preventDefault();
      e.stopPropagation();
      handle.setPointerCapture(e.pointerId);
      const p0 = toPaper(e);
      const before = snap();
      const top0 = C.imageTop(S.layout, im);
      const g = { x: im.x, top: top0, w: im.w, h: im.h, crop: Object.assign({}, im.crop) };
      const aspect = g.w / g.h;
      let moved = false, raf = 0, cur = null;
      const apply = () => {
        raf = 0;
        const p = cur, dx = p.x - p0.x, dy = p.y - p0.y;
        let x = g.x, top = g.top, w = g.w, h = g.h;
        const c = Object.assign({}, g.crop);
        if (mode === 'move') {
          clearGuides();
          x += dx;
          if (!im.beforeId) top += dy;
          if (S.settings.snapImages && !cur.alt) [x,top] = snapFigure(im,x,top,w,h,showGuide);
          x = Math.max(0,Math.min(PAGE.w-w,x)); top = Math.max(0,top);
        }
        else if (mode.startsWith('size-')) {
          const k = mode.slice(5);
          const sx = k.includes('e') ? 1 : -1, sy = k.includes('s') ? 1 : -1;
          const fx = sx > 0 ? g.x : g.x + g.w, fy = sy > 0 ? g.top : g.top + g.h;
          w = Math.max(24, sx * (p.x - fx), sy * (p.y - fy) * aspect);
          h = w / aspect;
          x = sx > 0 ? fx : fx - w;
          top = sy > 0 ? fy : fy - h;
        } else if (mode.startsWith('crop-')) {
          const k = mode.slice(5);
          const fw = g.w / (1 - g.crop.l - g.crop.r), fh = g.h / (1 - g.crop.t - g.crop.b);
          const L0 = g.x - g.crop.l * fw, T0 = g.top - g.crop.t * fh;
          let left = g.x, right = g.x + g.w, tp = g.top, bt = g.top + g.h;
          if (k.includes('w')) left = Math.max(L0, Math.min(right - 20, g.x + dx));
          if (k.includes('e')) right = Math.min(L0 + fw, Math.max(left + 20, g.x + g.w + dx));
          if (k.includes('n')) tp = Math.max(T0, Math.min(bt - 20, g.top + dy));
          if (k.includes('s')) bt = Math.min(T0 + fh, Math.max(tp + 20, g.top + g.h + dy));
          x = left; w = right - left; top = tp; h = bt - tp;
          c.l = (left - L0) / fw; c.r = (L0 + fw - right) / fw; c.t = (tp - T0) / fh; c.b = (T0 + fh - bt) / fh;
        }
        im.x = C.r2(x); im.w = C.r2(w); im.h = C.r2(h); im.crop = c;
        if (im.beforeId) {
          if (mode.startsWith('size-')) {
            const ratio = Math.min(1,PAGE.ch/h,PAGE.w/w);
            im.w = C.r2(w*ratio); im.h = C.r2(h*ratio);
            im.x = C.r2(Math.max(0,Math.min(PAGE.w-im.w,mode.endsWith('w') ? g.x+g.w-im.w : x)));
          }
          relayout();
        } else {
          Object.assign(im, { a: 'top', ay: 0, dy: C.r2(top) });
          renderImages();
        }
      };
      const mv = (ev) => {
        cur = { ...toPaper(ev), alt: ev.altKey };
        if (!moved && Math.hypot(cur.x - p0.x, cur.y - p0.y) < 2) return;
        moved = true;
        if (!raf) raf = requestAnimationFrame(apply);
      };
      const up = (ev) => {
        handle.removeEventListener('pointermove', mv);
        handle.removeEventListener('pointerup', up);
        handle.removeEventListener('pointercancel', up);
        if (raf) cancelAnimationFrame(raf);
        if (moved && ev.type === 'pointerup') {
          cur = { ...toPaper(ev), alt: ev.altKey }; apply();
        }
        clearGuides();
        if (moved) { relayout(); commit(before); }
      };
      handle.addEventListener('pointermove', mv);
      handle.addEventListener('pointerup', up);
      handle.addEventListener('pointercancel', up);
    });
  }
  function croppedDataURL(im) {
    return new Promise((resolve) => {
      const i = new Image();
      i.onload = () => {
        const c = im.crop;
        const sw = i.naturalWidth * (1 - c.l - c.r), sh = i.naturalHeight * (1 - c.t - c.b);
        const cv = document.createElement('canvas');
        cv.width = Math.max(1, Math.round(sw)); cv.height = Math.max(1, Math.round(sh));
        cv.getContext('2d').drawImage(i, i.naturalWidth * c.l, i.naturalHeight * c.t, sw, sh, 0, 0, cv.width, cv.height);
        resolve(cv.toDataURL('image/png'));
      };
      i.src = S.assets[im.ref];
    });
  }
  async function copyImage(im) {
    const url = await croppedDataURL(im);
    if (window.api && window.api.copyImage) window.api.copyImage(url);
    else {
      try { const blob = await (await fetch(url)).blob(); await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]); } catch (e) { /* 忽略 */ }
    }
  }
  async function imgAction(k, im) {
    const list = S.doc.images;
    const i = list.indexOf(im);
    const before = snap();
    if (k === 'float' && !im.locked) delete im.beforeId;
    if (k === 'crop') { selectImage(im.id, true); return; }
    if (k === 'done') { selectImage(im.id, false); return; }
    if (k === 'dup') {
      const top = C.imageTop(S.layout, im);
      const cp = JSON.parse(JSON.stringify(im));
      delete cp.beforeId;
      cp.id = C.uid(); cp.x = Math.min(PAGE.w - cp.w, cp.x + 20); cp.locked = false;
      Object.assign(cp, { a: 'top', ay: 0, dy: top + 20 });
      list.splice(i + 1, 0, cp);
      relayout(); commit(before); selectImage(cp.id); return;
    }
    if (k === 'cut') { await copyImage(im); list.splice(i, 1); S.imgSel = null; relayout(); commit(before); return; }
    if (k === 'lock') { im.locked = !im.locked; }
    if (k === 'up' && i < list.length - 1) { list.splice(i, 1); list.splice(i + 1, 0, im); }
    if (k === 'down' && i > 0) { list.splice(i, 1); list.splice(i - 1, 0, im); }
    if (k === 'del') { list.splice(i, 1); S.imgSel = null; }
    relayout();
    commit(before);
  }
  let insertingPdfBoard = false;
  function nextBlankPageIndexForPdf(doc) {
    let maxY = -1;
    for (const it of doc.items || []) {
      const li = S.layout?.items?.[it.id];
      const hasContent = it.type === 'mind' || (it.type === 'text' && String(it.text || '').trim().length > 0);
      if (hasContent && li && li.bottom > maxY) maxY = li.bottom;
    }
    for (const im of doc.images || []) {
      const top = C.imageTop(S.layout, im);
      if (top + im.h > maxY) maxY = top + im.h;
    }
    for (const s of doc.strokes || []) {
      const ay = C.strokeAnchorY(S.layout, s);
      for (const p of s.pts || []) if (p[1] + ay > maxY) maxY = p[1] + ay;
    }
    for (const n of doc.notes || []) {
      if (!String(n.text || '').trim()) continue;
      const nt = C.noteTop(S.layout, n);
      if (nt + n.s * 1.4 > maxY) maxY = nt + n.s * 1.4;
    }
    if (maxY < 0) return 0;
    return Math.floor(maxY / PAGE.h) + 1;
  }
  async function insertPdfFiles(paths) {
    if (!window.api?.pdfInsertBoard) return toast('请重启桌面版以支持插入 PDF 内页');
    if (insertingPdfBoard) return toast('正在导入 PDF 内页，请稍候…');
    const doc = S.doc;
    if (!doc) return;
    insertingPdfBoard = true;
    toast('正在解析 PDF 页面…', 0);
    try {
      const res = await window.api.pdfInsertBoard(paths);
      if (!res || res.canceled) { toast(''); return; }
      if (doc !== S.doc) return;
      const pages = Array.isArray(res.pages) ? res.pages : [];
      if (!pages.length) {
        toast((res.errors && res.errors[0]) || '未找到可插入的 PDF 页面', 3500);
        return;
      }
      flushTyping();
      const before = snap();
      const startPage = nextBlankPageIndexForPdf(doc);
      doc.images = doc.images || [];
      pages.forEach((pg, idx) => {
        S.assets[pg.ref] = pg.dataUrl;
        const nw = Math.max(1, Number(pg.nw) || 1240);
        const nh = Math.max(1, Number(pg.nh) || 1754);
        const scale = Math.min(PAGE.w / nw, PAGE.h / nh);
        const w = C.r2(nw * scale);
        const h = C.r2(nh * scale);
        const x = C.r2((PAGE.w - w) / 2);
        const pageIndex = startPage + idx;
        const top = C.r2(pageIndex * PAGE.h + (PAGE.h - h) / 2);
        doc.images.push({
          id: C.uid(),
          ref: pg.ref,
          nw,
          nh,
          x,
          w,
          h,
          crop: { l: 0, t: 0, r: 0, b: 0 },
          a: 'top',
          ay: 0,
          dy: top,
          locked: true,
          pdfPage: true,
          pdfName: pg.fileName || '',
          pdfPageNo: pg.pageNo || (idx + 1),
        });
      });
      doc.minPages = Math.max(doc.minPages || 1, startPage + pages.length);
      selectImage(null);
      relayout();
      commit(before);
      const targetScroll = Math.max(0, startPage * PAGE.h * S.zoom);
      scroller.scrollTo({ top: targetScroll, behavior: 'smooth' });
      const msg = res.truncated > 0
        ? `已插入 PDF 共 ${pages.length} 页（超出上限跳过 ${res.truncated} 页）`
        : res.errors && res.errors.length
          ? `已插入 ${pages.length} 页，${res.errors.length} 处失败`
          : `已插入 PDF 内页，共 ${pages.length} 页`;
      toast(msg, 2400);
    } catch (err) {
      toast('插入 PDF 失败：' + (err?.message || '未知错误'), 3500);
    } finally {
      insertingPdfBoard = false;
    }
  }
  paper.addEventListener('dragover', (e) => { e.preventDefault(); });
  paper.addEventListener('drop', (e) => {
    if (window.PdfPreview?.active() || window.MindSpace?.isActive() || window.VideoPlayer?.active() || window.IncognitoBrowser?.active?.()) return;
    e.preventDefault();
    const allFiles = Array.from(e.dataTransfer.files || []);
    const pdfPaths = allFiles
      .filter((f) => /\.pdf$/i.test(f.name) || f.type === 'application/pdf')
      .map((f) => (window.api?.pathForFile ? window.api.pathForFile(f) : ''))
      .filter(Boolean);
    const imgFiles = allFiles.filter((f) => /^image\//.test(f.type));
    if (pdfPaths.length) insertPdfFiles(pdfPaths);
    const pt = toPaper(e);
    imgFiles.forEach((f, k) => fileToDataURL(f).then((u) => insertImage(u, { x: pt.x + k * 20, y: pt.y + k * 20 })));
  });


  /* ---------- 批注：行间分栏 + 插入彩色文字（像微信图片编辑里加文字） ---------- */
  const noteLayer = $('#notelayer');
  const noteEls = new Map();
  S.editNote = null;
  function noteById(id) { return (S.doc.notes || []).find((x) => x.id === id); }
  function styleNoteEl(d, n, top) {
    d.style.left = n.x + 'px';
    d.style.top = top + 'px';
    d.style.fontSize = n.s + 'px';
    d.style.color = n.c;
    d.style.fontWeight = n.b ? 700 : '';
    d.style.width = n.w ? n.w + 'px' : '';
    d.style.minHeight = n.h ? n.h + 'px' : '';
    d.style.whiteSpace = n.w ? 'pre-wrap' : '';
    d.style.wordBreak = n.w ? 'break-all' : '';
    d.style.fontFamily = (C.FONTS[n.f] || C.FONTS.qingsong).css + ', sans-serif';
  }
  /* 标注文字正在写的时候：顶上一个把手拖动位置（和图片一样），右下角小方块拖宽窄（字自动换成两三行）；写完就都不显示 */
  const sizeGrip = el('div', 'tgrip');
  const moveGrip = el('div', 'igrip tmove', '<i class="ti ti-grip-horizontal"></i>');
  sizeGrip.style.display = moveGrip.style.display = 'none';
  function placeGrip() {
    const ed = S.editNote && noteById(S.editNote.id);
    const d = ed && noteEls.get(ed.id);
    if (!ed || !d || !['anno', 'note', 'straight', 'sketch'].includes(S.tool)) { sizeGrip.style.display = moveGrip.style.display = 'none'; return; }
    if (!sizeGrip.parentNode) { ui.appendChild(sizeGrip); ui.appendChild(moveGrip); }
    // 直接按文字框当前实际的位置摆把手（和图片一样贴在框顶上），拖动时每一帧都跟着走
    const z = S.zoom || 1;
    const x0 = parseFloat(d.style.left) || 0, y0 = parseFloat(d.style.top) || 0;
    const x1 = x0 + Math.max(d.offsetWidth, ed.s * 0.6), y1 = y0 + Math.max(d.offsetHeight, ed.s * 1.3);
    moveGrip.style.display = '';
    sizeGrip.style.display = S.tool === 'anno' ? '' : 'none';   // 批注工具和拉直笔快捷批注只有顶上的移动把手
    moveGrip.style.transform = `translate(-50%,-100%) scale(${1 / z})`;
    moveGrip.style.transformOrigin = '50% 100%';
    moveGrip.style.left = ((x0 + x1) / 2) + 'px';
    moveGrip.style.top = (y0 - 4) + 'px';                         // 虚线框外扩 3px，把手正好压在虚线上
    sizeGrip.style.transform = `scale(${1 / z})`;
    sizeGrip.style.left = (x1 + 3) + 'px';
    sizeGrip.style.top = (y1 + 3) + 'px';
  }
  const gripDrag = (grip, onMove) => grip.addEventListener('pointerdown', (e) => {
    const n = S.editNote && noteById(S.editNote.id);
    if (!n) return;
    e.preventDefault(); e.stopPropagation();
    grip.setPointerCapture(e.pointerId);
    const p0 = toPaper(e), r0 = noteRect(n), x0 = n.x;
    let top = r0.y0;
    const mv = (ev) => {
      const p = toPaper(ev);
      top = onMove(n, p, p0, r0, x0);
      const d = noteEls.get(n.id);
      if (d) styleNoteEl(d, n, top);
      placeGrip();
    };
    const up = () => {
      grip.removeEventListener('pointermove', mv); grip.removeEventListener('pointerup', up);
      C.anchorNote(S.layout, n, top);
      relayout();
      const d = noteEls.get(n.id);
      if (d) d.focus();
    };
    grip.addEventListener('pointermove', mv);
    grip.addEventListener('pointerup', up);
  });
  // 右下角：横着拖改宽度、竖着拖改高度，字号不变；框窄了字自动折行，窄到一个字宽就是竖排
  gripDrag(sizeGrip, (n, p, p0, r0) => {
    n.w = C.r2(Math.max(n.s * 1.08, p.x - r0.x0 - 2));
    const d = noteEls.get(n.id);
    if (d) { d.style.width = n.w + 'px'; d.style.whiteSpace = 'pre-wrap'; d.style.wordBreak = 'break-all'; d.style.minHeight = ''; }
    const need = d ? d.scrollHeight : n.s * 1.3;           // 这个宽度下文字本身要多高
    const want = p.y - r0.y0 - 2;
    n.h = want > need + 2 ? C.r2(want) : 0;                  // 拖得比文字高才留出空白，否则贴着文字
    return r0.y0;
  });
  // 顶上把手：拖动位置
  gripDrag(moveGrip, (n, p, p0, r0, x0) => { n.x = C.r2(x0 + p.x - p0.x); return r0.y0 + p.y - p0.y; });
  function renderNotes() {
    const live = new Set();
    for (const n of S.doc.notes || []) {
      live.add(n.id);
      const top = C.noteTop(S.layout, n);
      let d = noteEls.get(n.id);
      if (!d) { d = C.renderNote(n, noteLayer, top); noteEls.set(n.id, d); }
      else {
        styleNoteEl(d, n, top);
        if (!(S.editNote && S.editNote.id === n.id) && d.textContent !== n.text) d.textContent = n.text;
        d.style.display = '';
      }
    }
    for (const [id, d] of noteEls) if (!live.has(id)) { d.remove(); noteEls.delete(id); }
    placeGrip();
  }
  function noteRect(n) {
    const d = noteEls.get(n.id);
    const top = C.noteTop(S.layout, n);
    const w = d ? d.offsetWidth : n.s, h = d ? d.offsetHeight : n.s * 1.3;
    return { x0: n.x, y0: top, x1: n.x + Math.max(w, n.s * 0.6), y1: top + Math.max(h, n.s * 1.3) };
  }
  function hitNote(pt) {
    const list = S.doc.notes || [];
    for (let i = list.length - 1; i >= 0; i--) {
      const r = noteRect(list[i]);
      if (pt.x >= r.x0 - 4 && pt.x <= r.x1 + 4 && pt.y >= r.y0 - 4 && pt.y <= r.y1 + 4) return list[i];
    }
    return null;
  }
  // 隐藏分栏：每一行下方空隙的底边（紧挨下一行的上方）
  function hitDivider(pt) {
    if (pt.x < PAGE.mx - 14 || pt.x > PAGE.mx + PAGE.cw + 14) return null;
    for (const it of S.doc.items) {
      if (!it.locked) continue;
      const li = S.layout.items[it.id];
      if (!li || pt.y < li.top || pt.y > li.bottom + 6) continue;
      for (const r of li.rows) {
        const gb = r.y + r.h + C.rowGap(it, r.k);
        if (pt.y >= gb - 7 && pt.y <= gb + 3) return { it, k: r.k, y: gb };
      }
    }
    return null;
  }
  function readNoteText(d) {
    let t = '';
    const walk = (node) => { for (const c of node.childNodes) { if (c.nodeType === 3) t += c.nodeValue; else if (c.tagName === 'BR') t += '\n'; else walk(c); } };
    walk(d);
    return t.replace(/\n$/, '');
  }
  function editNote(id, before) {
    if (S.editNote && S.editNote.id !== id) finishNoteEdit();
    const n = noteById(id), d = noteEls.get(id);
    if (!n || !d) return;
    S.editNote = { id, before: before || snap(), json: before ? '' : JSON.stringify(n) };
    d.contentEditable = 'plaintext-only';
    d.classList.add('editing');
    d.focus();
    const r = document.createRange();
    r.selectNodeContents(d);
    r.collapse(false);
    const sel = getSelection();
    sel.removeAllRanges();
    sel.addRange(r);
    placeGrip();
    if (!d._bound) {
      d._bound = true;
      d.addEventListener('input', () => { const nn = noteById(d.dataset.id); if (nn) { nn.text = readNoteText(d); touch(); placeGrip(); } });
      d.addEventListener('blur', () => { if (S.editNote && S.editNote.id === d.dataset.id) finishNoteEdit(); });
      d.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); d.blur(); } });
    }
  }
  function finishNoteEdit() {
    const ed = S.editNote;
    if (!ed) return;
    S.editNote = null;
    placeGrip();
    const n = noteById(ed.id), d = noteEls.get(ed.id);
    if (d) { d.contentEditable = 'false'; d.classList.remove('editing'); if (document.activeElement === d) d.blur(); }
    if (!n) return;
    n.text = (d ? readNoteText(d) : n.text).replace(/\s+$/, '');
    if (!n.text.trim()) {
      S.doc.notes = S.doc.notes.filter((x) => x !== n);
      relayout();
      if (!ed.json) return; // 新建后什么都没写，直接消失，不进撤销记录
      commit(ed.before);
      return;
    }
    if (JSON.stringify(n) !== ed.json) { relayout(); commit(ed.before); }
  }
  function createNote(pt, opt) {
    const before = snap();
    const cfg = S.cfg.note;
    const n = opt ? Object.assign({ id: C.uid(), x: C.r2(pt.x), text: '' }, opt) : { id: C.uid(), x: C.r2(pt.x), text: '', c: cfg.c, s: NOTE_SIZES[cfg.s] || 17, f: cfg.f || 'qingsong' };
    let center = pt.y;
    // 只吸附到「宽」的行间空白。跨页和手动撑开的批注区保留自由放置。
    if (pt.x >= PAGE.mx && pt.x <= PAGE.w-PAGE.mx) {
      for (const it of S.doc.items) {
        if (!it.locked || it.grid || !it.ls?.gap) continue;
        const li = S.layout.items[it.id];
        if (pt.y < li.top || pt.y > li.bottom) continue;
        for (const r of li.rows) {
          const next = li.rows[r.k+1];
          if (!next || it.rowGaps?.[r.k] || Math.floor(r.y/PAGE.h) !== Math.floor(next.y/PAGE.h)) continue;
          const bottom = r.y+r.h;
          if (pt.y >= bottom && pt.y <= next.y && next.y-bottom+0.01 >= n.s*1.3) {
            center = (bottom+next.y)/2;
            break;
          }
        }
        break;
      }
    }
    C.anchorNote(S.layout, n, center - n.s * 0.65);
    S.doc.notes.push(n);
    renderNotes();
    editNote(n.id, before);
  }
  function startNote(pt) {
    const hn = hitNote(pt);
    if (hn) return startNoteDrag(hn, pt);
    const hd = hitDivider(pt);
    if (hd) return startDividerDrag(hd, pt);
    if (S.editNote) { finishNoteEdit(); return null; }
    createNote(pt);
    return null;
  }
  function startNoteDrag(n, pt) {
    const before = snap();
    const top0 = C.noteTop(S.layout, n), x0 = n.x;
    let moved = false;
    return {
      move(evs) {
        const p = toPaper(evs[evs.length - 1]);
        if (!moved && Math.hypot(p.x - pt.x, p.y - pt.y) < 3) return;
        moved = true;
        n.x = C.r2(x0 + p.x - pt.x);
        C.anchorNote(S.layout, n, top0 + p.y - pt.y);
        const d = noteEls.get(n.id);
        if (d) styleNoteEl(d, n, C.noteTop(S.layout, n));
        placeGrip();
      },
      end() {
        if (moved) {
          relayout();
          if (S.editNote && S.editNote.id === n.id) return;
          commit(before);
        } else editNote(n.id);
      },
    };
  }
  // 拖分栏：撑开这一行下面的空间，下面所有行整体下沉，墨迹、批注、图片跟着走
  function startDividerDrag(hd, pt, onTap) {
    const it = hd.it, k = hd.k;
    it.rowGaps = it.rowGaps || {};
    const g0 = it.rowGaps[k] || 0;
    const before = snap();
    let moved = false, raf = 0, last = pt;
    showDivider(hd.y);
    return {
      move(evs) {
        last = toPaper(evs[evs.length - 1]);
        if (!moved && Math.abs(last.y - pt.y) < 3) return;
        moved = true;
        it.rowGaps[k] = Math.max(0, C.r2(g0 + last.y - pt.y));
        if (!raf) raf = requestAnimationFrame(() => {
          raf = 0;
          relayout();
          const li = S.layout.items[it.id], r = li.rows[k];
          showDivider(r.y + r.h + C.rowGap(it, k));
        });
      },
      cancel() { if (raf) cancelAnimationFrame(raf); hideDivider(); },
      end() {
        if (raf) { cancelAnimationFrame(raf); relayout(); }
        hideDivider();
        if (moved) { if (!it.rowGaps[k]) delete it.rowGaps[k]; commit(before); return; }
        if (onTap) { onTap(); return; }
        if (S.editNote) { finishNoteEdit(); return; }
        createNote(pt);
      },
    };
  }
  const divLine = el('div', 'rowdiv');
  divLine.style.display = 'none';
  // 分栏不画线，只把鼠标变成上下箭头
  function showDivider() { document.body.classList.add('on-divider'); }
  function hideDivider() { divLine.style.display = 'none'; document.body.classList.remove('on-divider'); }
  scroller.addEventListener('pointermove', (e) => {
    if (S.tool==='sketch' && !e.buttons && S.doc) {
      const {s,part} = sketchHit(toPaper(e));
      overlay.style.cursor = !s ? 'crosshair' : part==='move' ? 'move' : part==='rotate' ? 'grab' : 'pointer';
    }
    if (S.tool === 'anno' && !e.buttons) document.body.classList.toggle('on-shape', !!hitShape(toPaper(e)));
    if (!DIV_TOOLS.has(S.tool) || e.buttons) { if (!e.buttons) hideDivider(); return; }
    const pt = toPaper(e);
    const hd = !hitNote(pt) && hitDivider(pt);
    if (hd) { showDivider(hd.y); document.body.classList.add('on-divider'); }
    else hideDivider();
  });


  /* ---------- 字体选择（带预览）和我的字体 ---------- */
  let fontPop = null;
  function closeFontPicker() { if (fontPop) { fontPop.remove(); fontPop = null; noteDrawer.scheduleHide(); } }
  function openFontPicker(anchor, cur, onPick) {
    if (fontPop) { closeFontPicker(); return; }
    fontPop = el('div', 'fontpop');
    fontPop.addEventListener('mousedown', (e) => e.preventDefault());
    const draw = () => {
      fontPop.innerHTML = '';
      const builtIn = Object.entries(C.FONTS).filter(([, f]) => !f.custom);
      const mine = Object.entries(C.FONTS).filter(([, f]) => f.custom);
      const item = (k, f) => {
        const r = el('div', 'fitem' + (k === cur ? ' on' : ''));
        r.innerHTML = `<span class="fname" style="font-family:${f.css}, sans-serif">${f.name}</span>` + (f.custom ? '<button class="fdel" title="从软件里删除这个字体"><i class="ti ti-x"></i></button>' : '');
        r.onclick = (e) => { if (e.target.closest('.fdel')) return; closeFontPicker(); onPick(k); };
        const del = r.querySelector('.fdel');
        if (del) del.onclick = async () => { await window.api.fontRemove(f.custom); await refreshFonts(); draw(); };
        if (f.custom) C.loadCustomFont(k);
        fontPop.appendChild(r);
      };
      builtIn.forEach(([k, f]) => item(k, f));
      fontPop.appendChild(el('div', 'fhead', '我的字体'));
      mine.forEach(([k, f]) => item(k, f));
      const imp = el('div', 'fitem fimport', '<i class="ti ti-plus"></i> 导入字体…');
      imp.onclick = async () => { const added = await importFonts(); if (added && added.length) draw(); };
      fontPop.appendChild(imp);
    };
    draw();
    const r = anchor.getBoundingClientRect();
    fontPop.style.left = r.left + 'px';
    fontPop.style.top = (r.bottom + 6) + 'px';
    document.body.appendChild(fontPop);
  }
  document.addEventListener('pointerdown', (e) => { if (fontPop && !fontPop.contains(e.target) && !e.target.closest('.fontbtn')) closeFontPicker(); }, true);
  async function refreshFonts() {
    if (!window.api || !window.api.fontList) return;
    C.setCustomFonts(await window.api.fontList(), (id) => window.api.fontData(id));
  }
  async function importFonts(paths) {
    if (!window.api || !window.api.fontImport) return [];
    const added = await window.api.fontImport(paths || []);
    await refreshFonts();
    if (added && added.length) toastFonts(added);
    return added;
  }
  function toastFonts(added) {
    // 导入成功不弹窗，只在字体菜单里出现；导入失败才提示
    if (!added.length) toast('没有在文件里找到字体');
  }
  if (window.api && window.api.onFontsChanged) window.api.onFontsChanged(async () => { await refreshFonts(); });
  // 字体文件或压缩包直接拖进窗口也能导入；白板状态下拖入 PDF 直接插入白板内页
  document.addEventListener('dragover', (e) => e.preventDefault());
  document.addEventListener('drop', (e) => {
    if (window.PdfPreview?.active() || window.MindSpace?.isActive() || window.VideoPlayer?.active() || window.IncognitoBrowser?.active?.()) return;
    const files = Array.from((e.dataTransfer && e.dataTransfer.files) || []);
    const pdfs = files.filter((f) => /\.pdf$/i.test(f.name) || f.type === 'application/pdf');
    if (pdfs.length) {
      e.preventDefault();
      e.stopPropagation();
      const paths = pdfs.map((f) => (window.api && window.api.pathForFile ? window.api.pathForFile(f) : '')).filter(Boolean);
      if (paths.length) insertPdfFiles(paths);
      return;
    }
    const fonts = files.filter((f) => /\.(ttf|otf|ttc|woff2?|zip)$/i.test(f.name));
    if (!fonts.length) return;
    e.preventDefault();
    e.stopPropagation();
    const paths = fonts.map((f) => (window.api && window.api.pathForFile ? window.api.pathForFile(f) : '')).filter(Boolean);
    if (paths.length) importFonts(paths);
  }, true);
  async function ensureDocFonts(doc) {
    const keys = new Set();
    doc.items.forEach((it) => {
      keys.add(it.font);
      for (const r of it.runs || []) if (r.f) keys.add(r.f);
    });
    (doc.notes || []).forEach((n) => keys.add(n.f));
    await Promise.all(Array.from(keys).filter((k) => C.FONTS[k] && C.FONTS[k].custom).map((k) => C.loadCustomFont(k)));
  }
  if (document.fonts) document.fonts.addEventListener('loadingdone', () => {
    if (!S.doc) return;
    let changed = false;
    for (const it of S.doc.items) if (!it.locked && S.edEls[it.id]) { const o = S.editH[it.id]; measureEdit(it); if (o !== S.editH[it.id]) changed = true; }
    if (changed) relayout(); else renderNotes();
  });


  /* ---------- 思维导图块：XMind 的快捷键，从左往右展开 ---------- */
  const mindLayer = $('#mindlayer');
  S.mind = null; // { id, sel, editing }
  const mindSigs = {};
  const mindRootPos = new Map();
  function mindById(id) { return S.doc.items.find((x) => x.id === id && x.type === 'mind'); }
  function findNode(root, id, parent) {
    if (root.id === id) return { node: root, parent };
    for (const c of root.children || []) { const r = findNode(c, id, root); if (r) return r; }
    return null;
  }
  function renderMinds() {
    const live = new Set();
    for (const it of S.doc.items) {
      if (it.type !== 'mind') continue;
      live.add(it.id);
      const li = S.layout.items[it.id];
      const act = S.mind && S.mind.id === it.id;
      const sig = JSON.stringify([it.root, it.skin, it.font, li.top, act && S.mind.sel, act, PAGE.cw, it.view, it.h]);
      if (mindSigs[it.id] === sig && mindLayer.querySelector(`.mind[data-id="${it.id}"]`)) continue;
      // 待输入的选区可重建，只有真实输入（含输入法组词）需要保护。
      if (act && S.mind.editing) {
        if (!S.mind.editing.armed) continue;
        cancelArm();
      }
      mindSigs[it.id] = sig;
      // 加减主题时让中心主题在画面里不动（和 XMind 一样）
      const rb = li.mind && li.mind.boxes[0];
      const prev = mindRootPos.get(it.id);
      if (rb && prev && it.view && (prev.x !== rb.x || prev.y !== rb.y)) {
        it.view.x = Math.round(it.view.x - (rb.x - prev.x) * it.view.z);
        it.view.y = Math.round(it.view.y - (rb.y - prev.y) * it.view.z);
      }
      if (rb) mindRootPos.set(it.id, { x: rb.x, y: rb.y });
      const old = mindLayer.querySelector(`.mind[data-id="${it.id}"]`);
      if (old) old.remove();
      const w = C.renderMind(it, li, mindLayer, li.top, { sel: act ? S.mind.sel : null });
      if (act) w.classList.add('active');
    }
    mindLayer.querySelectorAll('.mind').forEach((w) => { if (!live.has(w.dataset.id)) { w.remove(); delete mindSigs[w.dataset.id]; } });
    if (S.mind && !mindById(S.mind.id)) deactivateMind();
    drawMindBar();
    armSelected();
  }
  function hitMind(pt) {
    for (const it of S.doc.items) {
      if (it.type !== 'mind') continue;
      const li = S.layout.items[it.id];
      const m = li.mind;
      if (!m || pt.y < li.top || pt.y > li.top + (it.h || 420) || pt.x < PAGE.mx || pt.x > PAGE.mx + PAGE.cw) continue;
      const v = C.mindView(it, m);
      const ix = (pt.x - PAGE.mx - v.x) / v.z, iy = (pt.y - li.top - v.y) / v.z;
      const b = m.boxes.find((bx) => ix >= bx.x - 4 && ix <= bx.x + bx.w + 4 && iy >= bx.y - 4 && iy <= bx.y + bx.h + 4);
      return { it, node: b ? b.id : null };
    }
    return null;
  }
  function activateMind(id, nodeId) {
    const it = mindById(id);
    if (!it) return;
    if (S.mind && S.mind.editing) finishMindEdit();
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    S.mind = { id, sel: nodeId || it.root.id, editing: false };
    document.body.classList.add('mind-active');
    renderMinds();
  }
  function deactivateMind() {
    if (!S.mind) return;
    if (S.mind.editing) finishMindEdit();
    S.mind = null;
    document.body.classList.remove('mind-active');
    closeSkinPop();
    renderMinds();
  }
  function selectMindNode(nid) { if (!S.mind) return; S.mind.sel = nid; renderMinds(); }
  function mindNodeEl(nid) { return mindLayer.querySelector(`.mind.active .mn[data-nid="${nid}"]`); }
  /* 选中主题时就进入“待输入”状态（像 XMind）：直接打字＝整个替换；空格＝接着原文字往后改 */
  function editMindNode(nid, before, selectAll, armed) {
    const it = mindById(S.mind.id);
    const d = mindNodeEl(nid);
    if (!it || !d) return;
    S.mind.sel = nid;
    S.mind.editing = { nid, before: before || snap(), armed: !!armed, fresh: !!before && selectAll };
    d.classList.add('sel', armed ? 'armed' : 'editing');
    if (!armed) d.style.height = 'auto';
    d.contentEditable = 'plaintext-only';
    d.focus({ preventScroll: true });
    const r = document.createRange();
    r.selectNodeContents(d);
    if (!selectAll) r.collapse(false);
    const sel = getSelection();
    sel.removeAllRanges();
    sel.addRange(r);
    if (d._mindBound) return;
    d._mindBound = true;
    const toEditing = (collapse) => {
      const ed = S.mind && S.mind.editing;
      if (!ed || !ed.armed) return;
      ed.armed = false;
      d.classList.remove('armed');
      d.classList.add('editing');
      d.style.height = 'auto';
      if (collapse) {
        const rr = document.createRange();
        rr.selectNodeContents(d);
        rr.collapse(false);
        const ss = getSelection();
        ss.removeAllRanges();
        ss.addRange(rr);
      }
    };
    d.addEventListener('compositionstart', () => toEditing(false));
    d.addEventListener('input', () => {
      if (S.mind?.editing) S.mind.editing.fresh = false;
      toEditing(false);
    });
    d.addEventListener('keydown', (e) => {
      if (e.isComposing) return;
      const ed = S.mind && S.mind.editing;
      if (!ed || ed.nid !== d.dataset.nid) return;
      if (ed.armed) {
        if (e.metaKey || e.ctrlKey) return;
        const k = e.key;
        if (k === ' ' || k === 'F2') { e.preventDefault(); toEditing(true); return; }
        if (k === 'Enter') { e.preventDefault(); cancelArm(); mindAction(e.shiftKey ? 'before' : 'after'); return; }
        if (k === 'Tab') { e.preventDefault(); cancelArm(); mindAction('child'); return; }
        if (k === 'Delete' || k === 'Backspace') { e.preventDefault(); cancelArm(); mindAction('delete'); return; }
        if (k.startsWith('Arrow')) { e.preventDefault(); cancelArm(); mindNav(k); return; }
        if (k === 'Escape') { e.preventDefault(); cancelArm(); deactivateMind(); return; }
        return; // 其他键：直接打字，替换整个主题
      }
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); finishMindEdit(); }
      else if (e.key === 'Tab') { e.preventDefault(); finishMindEdit(); mindAction('child'); }
      else if (e.key === 'Escape') { e.preventDefault(); finishMindEdit(); }
    });
    d.addEventListener('blur', () => {
      const ed = S.mind && S.mind.editing;
      if (!ed || ed.nid !== d.dataset.nid) return;
      if (ed.armed) cancelArm(); else finishMindEdit();
    });
  }
  function cancelArm() {
    const ed = S.mind && S.mind.editing;
    if (!ed || !ed.armed) return;
    S.mind.editing = false;
    const d = mindNodeEl(ed.nid);
    if (d) { d.contentEditable = 'false'; d.classList.remove('armed'); }
  }
  function armSelected() {
    if (!S.mind || S.mind.editing) return;
    const d = mindNodeEl(S.mind.sel);
    if (d) editMindNode(S.mind.sel, null, true, true);
  }
  function finishMindEdit() {
    if (!S.mind || !S.mind.editing) return;
    if (S.mind.editing.armed) { cancelArm(); return; }
    const ed = S.mind.editing;
    S.mind.editing = false;
    const it = mindById(S.mind.id);
    const d = mindNodeEl(ed.nid);
    if (it && d) {
      const f = findNode(it.root, ed.nid);
      if (f) f.node.text = readNoteText(d).replace(/\s+$/, '');
    }
    relayout();
    if (snap() !== ed.before) commit(ed.before);
  }
  function mindAction(a) {
    if (!S.mind) return;
    const it = mindById(S.mind.id);
    if (!it) return;
    const f = findNode(it.root, S.mind.sel);
    if (!f) return;
    const before = snap();
    const depthOf = (id) => { let d = 0, cur = findNode(it.root, id); while (cur && cur.parent) { d++; cur = findNode(it.root, cur.parent.id); } return d; };
    const mk = (lvl) => ({ id: C.uid(), text: lvl <= 1 ? '分支主题' : '子主题', children: [] });
    if (a === 'child') {
      const n = mk(depthOf(f.node.id) + 1);
      (f.node.children = f.node.children || []).push(n);
      f.node.collapsed = false;
      S.mind.sel = n.id;
      relayout();
      cancelArm();
      editMindNode(n.id, before, true);
      return;
    }
    if (a === 'after' || a === 'before') {
      if (!f.parent) return mindAction('child');
      const n = mk(depthOf(f.node.id));
      const arr = f.parent.children;
      arr.splice(arr.indexOf(f.node) + (a === 'after' ? 1 : 0), 0, n);
      S.mind.sel = n.id;
      relayout();
      cancelArm();
      editMindNode(n.id, before, true);
      return;
    }
    if (a === 'delete') {
      if (!f.parent) { const idx = S.doc.items.indexOf(it); deactivateMind(); S.doc.items.splice(idx, 1); renderAll(); commit(before); return; }
      const arr = f.parent.children, i = arr.indexOf(f.node);
      arr.splice(i, 1);
      S.mind.sel = (arr[i] || arr[i - 1] || f.parent).id;
      relayout();
      commit(before);
    }
  }
  function mindNav(key) {
    const it = mindById(S.mind.id);
    const f = findNode(it.root, S.mind.sel);
    if (!f) return;
    if (key === 'ArrowLeft' && f.parent) selectMindNode(f.parent.id);
    else if (key === 'ArrowRight' && f.node.children && f.node.children.length) selectMindNode(f.node.children[Math.floor((f.node.children.length - 1) / 2)].id);
    else if (key === 'ArrowUp' || key === 'ArrowDown') {
      // 和 XMind 一样按画面位置走：跨主题也能移到上面／下面最近的那个
      const boxes = C.mindLayout(it).boxes;
      const cur = boxes.find((b) => b.id === f.node.id);
      if (!cur) return;
      const up = key === 'ArrowUp', cy = cur.y + cur.h / 2;
      let best = null, bestScore = Infinity;
      for (const b of boxes) {
        if (b.id === cur.id) continue;
        const by = b.y + b.h / 2;
        const dy = up ? cy - by : by - cy;
        if (dy <= 1) continue;
        const dx = Math.max(0, Math.max(b.x, cur.x) - Math.min(b.x + b.w, cur.x + cur.w)); // 左右不重叠时的间隔
        const score = dy + dx * 0.6 + Math.abs(b.level - cur.level) * 4;
        if (score < bestScore) { bestScore = score; best = b; }
      }
      if (best) selectMindNode(best.id);
    }
  }
  // 节点上点一下选中，双击编辑
  // 导图内部视角：触控板捏合缩放、双指滑动平移、在空白处按住拖动平移
  function setMindView(it, v, w) {
    const minZ = Math.min(0.15,C.mindFitView(it,S.layout.items[it.id].mind).z);
    it.view = { x: Math.round(v.x), y: Math.round(v.y), z: Math.max(minZ, Math.min(4, v.z)) };
    const inner = w && w.querySelector('.mind-in');
    if (inner) inner.style.transform = `translate(${it.view.x}px, ${it.view.y}px) scale(${it.view.z})`;
    const li = S.layout.items[it.id];
    mindSigs[it.id] = JSON.stringify([it.root, it.skin, it.font, li.top, S.mind && S.mind.sel, !!S.mind, PAGE.cw, it.view, it.h]);
    touch();
  }
  mindLayer.addEventListener('wheel', (e) => {
    const w = e.target.closest('.mind.active');
    if (!w) return;
    e.preventDefault();
    e.stopPropagation();
    const it = mindById(w.dataset.id);
    const li = S.layout.items[it.id];
    const v = C.mindView(it, li.mind);
    if (e.ctrlKey) {
      const r = w.getBoundingClientRect();
      const px = (e.clientX - r.left) / S.zoom, py = (e.clientY - r.top) / S.zoom;
      const nz = Math.max(Math.min(0.15,C.mindFitView(it,li.mind).z), Math.min(4, v.z * Math.exp(-e.deltaY * 0.012)));
      setMindView(it, { x: px - (px - v.x) * nz / v.z, y: py - (py - v.y) * nz / v.z, z: nz }, w);
    } else {
      setMindView(it, { x: v.x - e.deltaX / S.zoom, y: v.y - e.deltaY / S.zoom, z: v.z }, w);
    }
  }, { passive: false });
  mindLayer.addEventListener('pointerdown', (e) => {
    const w = e.target.closest('.mind.active');
    if (!w) return;
    const n = e.target.closest('.mn');
    if (!n) {
      if (e.target.closest('.mindgrip')) return;
      e.preventDefault();
      if (S.mind.editing) finishMindEdit();
      const it = mindById(w.dataset.id);
      const v0 = Object.assign({}, C.mindView(it, S.layout.items[it.id].mind));
      const x0 = e.clientX, y0 = e.clientY;
      w.setPointerCapture(e.pointerId);
      w.classList.add('panning');
      let moved = false;
      const mv = (ev) => {
        if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 4) return;
        moved = true;
        setMindView(it, { x: v0.x + (ev.clientX - x0) / S.zoom, y: v0.y + (ev.clientY - y0) / S.zoom, z: v0.z }, w);
      };
      const up = () => {
        w.removeEventListener('pointermove', mv); w.removeEventListener('pointerup', up); w.classList.remove('panning');
        // 点一下空白处：取消选中主题（导图仍在编辑状态，方向键重新从中心主题开始）
        if (!moved && S.mind && S.mind.sel) { cancelArm(); if (document.activeElement && document.activeElement.classList.contains('mn')) document.activeElement.blur(); S.mind.sel = null; renderMinds(); }
      };
      w.addEventListener('pointermove', mv);
      w.addEventListener('pointerup', up);
      return;
    }
    if (n.classList.contains('editing') || n.classList.contains('armed')) return;
    e.preventDefault();
    if (S.mind.editing) finishMindEdit();
    selectMindNode(n.dataset.nid);
  });
  mindLayer.addEventListener('dblclick', (e) => {
    const n = e.target.closest('.mind.active .mn');
    if (!n || !S.mind) return;
    if (S.mind.editing && S.mind.editing.armed && S.mind.editing.nid === n.dataset.nid) {
      // 双击：接着原文字往后改
      const ed = S.mind.editing;
      ed.armed = false;
      n.classList.remove('armed'); n.classList.add('editing'); n.style.height = 'auto';
      const rr = document.createRange(); rr.selectNodeContents(n); rr.collapse(false);
      const ss = getSelection(); ss.removeAllRanges(); ss.addRange(rr);
    } else if (!S.mind.editing) editMindNode(n.dataset.nid, null, false);
  });
  document.addEventListener('pointerdown', (e) => {
    if (!S.mind) return;
    const t = e.target && e.target.closest ? e.target : null;
    if (t && (t.closest('.mind.active') || t.closest('.mindbar') || t.closest('.mindgrip') || t.closest('.skinpop') || t.closest('.lockchip') || t.closest('.ctxmenu'))) return;
    deactivateMind(); // 点导图外面：退出导图，这一下照常生效（画笔、批注、拖分栏都不受影响）
  }, true);
  document.addEventListener('keydown', (e) => {
    if (!S.mind || S.mind.editing || e.isComposing) return;
    if (e.target && e.target.classList && e.target.classList.contains('mn')) return;
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || (t.isContentEditable && !t.classList.contains('mn')))) return;
    if (e.metaKey || e.ctrlKey) return;
    if (!S.mind.sel) {
      // 没有选中主题：方向键选中心主题，Esc 退出，其他键不动导图
      const it0 = mindById(S.mind.id);
      if (e.key.startsWith('Arrow') && it0) { e.preventDefault(); e.stopImmediatePropagation(); selectMindNode(it0.root.id); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); deactivateMind(); }
      else if (['Tab', 'Enter', ' ', 'F2', 'Delete', 'Backspace'].includes(e.key)) { e.preventDefault(); e.stopImmediatePropagation(); }
      return;
    }
    let used = true;
    if (e.key === 'Tab') mindAction('child');
    else if (e.key === 'Enter') mindAction(e.shiftKey ? 'before' : 'after');
    else if (e.key === ' ' || e.key === 'F2') editMindNode(S.mind.sel, null, true);
    else if (e.key === 'Delete' || e.key === 'Backspace') mindAction('delete');
    else if (e.key.startsWith('Arrow')) mindNav(e.key);
    else if (e.key === 'Escape') deactivateMind();
    else used = false;
    if (used) { e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);
  // 选中导图时上方的小工具条：皮肤、删除
  let mindBar = null, skinPop = null;
  function closeSkinPop() { if (skinPop) { skinPop.remove(); skinPop = null; } }
  function drawMindBar() {
    if (mindBar) { if (mindBar._grip) mindBar._grip.remove(); mindBar.remove(); mindBar = null; }
    if (!S.mind) return;
    const it = mindById(S.mind.id);
    const li = it && S.layout.items[it.id];
    if (!li) return;
    const sk = C.MIND_SKINS[it.skin] || C.MIND_SKINS.vital;
    mindBar = el('div', 'mindbar');
    mindBar.innerHTML = `<button class="skinbtn" title="皮肤"><span class="strip">${sk.strip.map((c) => `<i style="background:${c}"></i>`).join('')}</span>${sk.name}</button><button class="mfit" title="适应：整张导图放到中间"><i class="ti ti-arrows-maximize"></i>适应</button><button class="mdel" title="删除导图"><i class="ti ti-trash"></i></button>`;
    const action = (cls,icon,title,handler) => {
      const b = el('button',cls,`<i class="ti ti-${icon}"></i>`);
      b.title = title;
      b.setAttribute('aria-label',title);
      b.onclick = handler;
      mindBar.insertBefore(b,mindBar.querySelector('.mfit'));
    };
    const sketch = it.skin==='sketch';
    action('mswitch',sketch?'palette':'brush',sketch?'切回常规皮肤':'切换到手绘皮肤',
      () => changeMindSkin(it,sketch ? (it.regularSkin || 'vital') : 'sketch'));
    action('mpaste','clipboard-plus','粘贴 Markdown 提纲到当前主题 · ⌘V',() => importMindClipboard(it));
    action('mcopy','markdown','复制当前分支为 Markdown · 选中中心主题可复制整张导图',() => copyMindMarkdown(it));
    mindBar.addEventListener('mousedown',e=>e.preventDefault());
    mindBar.style.left = PAGE.mx + 'px';
    mindBar.style.top = (li.top - 46) + 'px';
    mindBar.style.transform = `scale(${1 / Math.max(0.6, S.zoom)})`;
    mindBar.style.transformOrigin = 'left bottom';
    mindBar.querySelector('.skinbtn').onclick = () => openSkinPop(it, mindBar.querySelector('.skinbtn'));
    mindBar.querySelector('.mdel').onclick = () => {
      if (S.mind.editing) finishMindEdit();
      S.mind.sel = it.root.id;
      mindAction('delete');
    };
    mindBar.querySelector('.mfit').onclick = () => { setMindView(it, C.mindFitView(it, li.mind), mindLayer.querySelector(`.mind[data-id="${it.id}"]`)); };
    ui.appendChild(mindBar);
    // 底边拖动：调整导图块高度
    const grip = el('div', 'mindgrip');
    grip.style.left = (PAGE.mx + PAGE.cw / 2) + 'px';
    grip.style.top = (li.top + (it.h || 420)) + 'px';
    grip.title = '上下拖动调整导图高度';
    mindBar._grip = grip;
    ui.appendChild(grip);
    grip.addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation();
      grip.setPointerCapture(e.pointerId);
      const y0 = e.clientY, h0 = it.h || 420, before = snap();
      let raf = 0;
      const mv = (ev) => { it.h = Math.max(140, Math.round(h0 + (ev.clientY - y0) / S.zoom)); if (!raf) raf = requestAnimationFrame(() => { raf = 0; relayout(); }); };
      const up = () => { grip.removeEventListener('pointermove', mv); grip.removeEventListener('pointerup', up); relayout(); commit(before); };
      grip.addEventListener('pointermove', mv);
      grip.addEventListener('pointerup', up);
    });
  }
  function openSkinPop(it, anchor) {
    if (skinPop) { closeSkinPop(); return; }
    skinPop = el('div', 'skinpop');
    for (const [k, sk] of Object.entries(C.MIND_SKINS)) {
      const b = el('button', 'skin' + (it.skin === k ? ' on' : ''), `<div class="sname">${sk.name}</div><div class="strip">${sk.strip.map((c) => `<i style="background:${c}"></i>`).join('')}</div>`);
      b.dataset.skin = k;
      b.onmousedown = e => e.preventDefault();
      b.onclick = () => changeMindSkin(it,k);
      skinPop.appendChild(b);
    }
    const r = anchor.getBoundingClientRect();
    document.body.appendChild(skinPop);
    skinPop.style.left = Math.max(8,Math.min(r.left,innerWidth-skinPop.offsetWidth-8))+'px';
    skinPop.style.top = Math.max(8,Math.min(r.bottom+6,innerHeight-skinPop.offsetHeight-8))+'px';
  }
  function fitMind(it) {
    mindRootPos.delete(it.id);
    it.view = C.mindFitView(it,C.mindLayout(it));
  }
  function changeMindSkin(it,skin) {
    if (S.mind?.editing) finishMindEdit();
    closeSkinPop();
    if (it.skin===skin || !C.MIND_SKINS[skin]) return;
    const before = snap();
    if (skin==='sketch') it.regularSkin = it.skin;
    const fit = skin==='sketch' || it.skin==='sketch';
    it.skin = skin;
    if (fit) fitMind(it);
    relayout();
    commit(before);
  }
  async function importMindClipboard(it) {
    const target = S.mind.sel, doc = S.doc;
    let text;
    try { text = window.api?.clipText ? await clipRichText() : await navigator.clipboard.readText(); }
    catch { return toast('未能读取剪贴板，请选中主题后按 ⌘V'); }
    if (S.doc!==doc || S.mind?.id!==it.id || S.mind.sel!==target) return;
    const parsed = C.parseMindOutline(text);
    if (!parsed) return toast('请先复制 Markdown 提纲或 mindmap 代码');
    pasteIntoMind(parsed);
  }
  async function copyMindMarkdown(it) {
    if (S.mind?.editing) finishMindEdit();
    const node = findNode(it.root,S.mind.sel)?.node || it.root;
    try {
      await navigator.clipboard.writeText(C.mindMarkdown(node));
      toast(node===it.root ? '整张导图已复制为 Markdown' : '当前分支已复制为 Markdown');
    } catch { toast('复制失败，请选中主题后按 ⌘C'); }
  }
  function insertMind(atY,tree,skin=S.tool==='sketch'?'sketch':'vital') {
    if (!S.doc || !S.layout) return;
    if (S.mind) deactivateMind();
    if (S.editNote) finishNoteEdit();
    if (S.sketchId) selectSketch(null);
    if (S.imgSel) selectImage(null);
    if (activeEditor()) { activeEditor().blur(); flushTyping(); }
    const insertionY = atY ?? viewCenter().y;
    const y0 = atY ?? (insertionY-120);
    const doc = S.doc, L = S.layout;
    const before = snap();
    const it = C.newMind();
    it.skin = skin;
    if (tree) { it.root = tree; fitMind(it); }
    let idx = 0, prevBottom = PAGE.my;
    doc.items.forEach((x, i) => {
      const li = L.items[x.id];
      if (li && li.top <= insertionY) { idx = i + 1; prevBottom = li.bottom; }
    });
    it.spaceBefore = Math.max(16, y0 - prevBottom);
    const next = doc.items[idx];
    if (next) next.spaceBefore = Math.max(16,next.spaceBefore || 0);
    doc.items.splice(idx,0,it);
    renderAll();
    commit(before);
    activateMind(it.id);
    const bounds = mindLayer.querySelector('.mind.active').getBoundingClientRect();
    const viewport = scroller.getBoundingClientRect();
    const target = viewport.top + 152;
    if (bounds.top < target || bounds.bottom > viewport.bottom-20) scroller.scrollTop += bounds.top-target;
  }
  function newMindPlaceholder() {
    const ed = S.mind?.editing;
    const el = ed?.fresh && mindNodeEl(ed.nid);
    return el && document.activeElement===el && getSelection().toString()===el.textContent;
  }
  function pasteIntoMind(parsed) {
    const it = mindById(S.mind.id);
    if (!it) return;
    const replacement = newMindPlaceholder() && findNode(it.root,S.mind.sel);
    if (replacement?.parent) {
      // 把 Tab / 回车新建的占位主题和粘贴合并成一次撤销。
      const before = S.mind.editing.before;
      S.mind.editing = false;
      const siblings = replacement.parent.children;
      siblings.splice(siblings.indexOf(replacement.node),1,...parsed.roots);
      S.mind.sel = parsed.roots[0].id;
      fitMind(it);
      relayout();
      commit(before);
      return;
    }
    if (S.mind.editing) finishMindEdit();
    const before = snap();
    const node = findNode(it.root,S.mind.sel)?.node || it.root;
    const empty = it.root.text==='中心主题' && it.root.children?.length===4 &&
      it.root.children.every((c,i)=>c.text==='分支主题 '+(i+1) && !c.children?.length);
    if (node===it.root && empty) {
      it.root = parsed.tree;
      S.mind.sel = it.root.id;
    } else {
      node.collapsed = false;
      (node.children ||= []).push(...parsed.roots);
      S.mind.sel = node.id;
    }
    fitMind(it);
    relayout();
    commit(before);
  }
  /* ---------- 笔记列表 ---------- */
  function fmtDate(t) {
    const d = new Date(t), pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
  function renderNoteList() {
    if (S.renaming) return; // 正在改名：不重画列表，免得输入框被冲掉
    const box = $('#notelist');
    box.innerHTML = '';
    S.notes.sort((a, b) => b.modified - a.modified);
    for (const n of S.notes) {
      const d = el('div', 'note' + (S.doc && n.id === S.doc.id ? ' on' : ''));
      d.innerHTML = `<div class="t"></div><div class="d">${fmtDate(n.modified)}</div><button class="del" title="删除笔记"><i class="ti ti-trash"></i></button>`;
      d.querySelector('.t').textContent = n.title;
      d.dataset.id = n.id;
      // 单击打开；双击笔记名进入改名（打开会重画列表，所以按两次点击的间隔判断）
      d.onclick = (e) => {
        if (e.target.closest('.del') || e.target.closest('.rn')) return;
        const now = performance.now(), lc = S.lastNoteClick;
        S.lastNoteClick = { id: n.id, t: now };
        if (lc && lc.id === n.id && now - lc.t < 450 && e.target.closest('.t')) { S.lastNoteClick = null; startRename(n.id); return; }
        if (!S.doc || S.doc.id !== n.id) openNote(n.id);
      };
      d.querySelector('.del').onclick = async () => {
        await Store.remove(n.id);
        S.notes = S.notes.filter((x) => x.id !== n.id);
        if (S.doc && S.doc.id === n.id) {
          if (S.notes.length) await openNote(S.notes[0].id, true); else await newNote();
        }
        renderNoteList();
      };
      box.appendChild(d);
    }
    scheduleControllerSync();
  }
  // 侧栏改名：输入框＋对号（确定）＋叉（取消）；回车＝对号，Esc 或点别处＝叉
  function startRename(id) {
    const row = $('#notelist').querySelector(`.note[data-id="${id}"]`);
    const n = S.notes.find((x) => x.id === id);
    if (!row || !n) return;
    S.renaming = id;
    const t = row.querySelector('.t');
    t.classList.add('renaming');
    t.innerHTML = '<div class="rn"><input><button class="ok" title="确定（回车）"><i class="ti ti-check"></i></button><button class="no" title="取消（Esc）"><i class="ti ti-x"></i></button></div>';
    const inp = t.querySelector('input');
    inp.value = n.title;
    inp.focus(); inp.select();
    let finished = false;
    const finish = async (ok) => {
      if (finished) return;
      finished = true;
      const v = inp.value.replace(/\s+/g, ' ').trim();
      S.renaming = null;
      if (ok && v && v !== n.title) await renameNote(id, v);
      renderNoteList();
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
  // 改名：改笔记里的标题并存盘（文件名跟着变），修改时间不变，列表顺序不跳
  async function renameNote(id, title) {
    title = window.normalizeNoteTitle(title);
    if (S.doc && S.doc.id === id) {
      S.doc.title = title;
      renderTitle();
      clearTimeout(S.saveTimer); S.saveTimer = null;
      await Store.save(S.doc);
    } else {
      const d = await Store.load(id);
      if (!d) return;
      d.title = title;
      await Store.save(d);
    }
    const n = S.notes.find((x) => x.id === id);
    if (n) n.title = title;
  }
  function migrate(doc) {
    doc.items = doc.items || [];
    doc.strokes = doc.strokes || [];
    doc.minPages = doc.minPages || 1;
    doc.images = doc.images || [];
    // 页边距：最早的笔记（标题带秒，1.2 之前）按普通；其他缺了的（1.8.5 的 bug 把它弄丢了）恢复成窄
    if (!C.MARGINS[doc.margin]) doc.margin = /\d:\d\d:\d\d/.test(doc.title || '') ? 'normal' : 'narrow';
    doc.notes = doc.notes || [];
    return doc;
  }
  async function loadAssets(doc) {
    for (const im of doc.images) {
      if (!S.assets[im.ref]) { const u = await Store.loadAsset(im.ref); if (u) S.assets[im.ref] = u; }
    }
  }
  function activeMindMap() {
    if (S.mindDoc && S.mindDoc.mindMap && S.mindDoc.mindMap.root) return S.mindDoc.mindMap;
    if (S.doc && S.doc.mindMap && S.doc.mindMap.root) return S.doc.mindMap;
    return null;
  }

  /* ---------- 独立思维导图 (.xmind) 列表与存取 ---------- */
  let mindDirInfo = { dir: '', shortName: 'minds', isCustomDir: false };
  let notesDirInfo = { dir: '', shortName: 'NotePro-Next', isCustomDir: false };
  let mindRenaming = null;
  let lastMindClick = null;

  function newMindTitleLocal(existing) {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const base = `导图 ${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 ${pad(d.getHours())}.${pad(d.getMinutes())}`;
    const set = new Set((existing || []).map((x) => window.normalizeNoteTitle(String(x || ''))));
    if (!set.has(base)) return base;
    let i = 1;
    while (set.has(`${base}（${i}）`)) i++;
    return `${base}（${i}）`;
  }

  function updateNotesDirUI() {
    const nameEl = $('#note-dir-name');
    const resetBtn = $('#btn-note-reset');
    if (nameEl) {
      const full = notesDirInfo.dir || '';
      const shortName = notesDirInfo.shortName || (full ? full.split('/').filter(Boolean).pop() || full : 'NotePro-Next');
      nameEl.textContent = shortName;
      nameEl.title = full || shortName;
    }
    if (resetBtn) resetBtn.hidden = !notesDirInfo.isCustomDir;
  }

  function updateMindDirUI() {
    const nameEl = $('#mind-dir-name');
    const resetBtn = $('#btn-mind-reset');
    if (nameEl) {
      const full = mindDirInfo.dir || '';
      const shortName = mindDirInfo.shortName || (full ? full.split('/').filter(Boolean).pop() || full : 'minds');
      nameEl.textContent = shortName;
      nameEl.title = full || shortName;
    }
    if (resetBtn) resetBtn.hidden = !mindDirInfo.isCustomDir;
  }

  async function refreshNotesList() {
    try {
      const [list, dirInfo] = await Promise.all([
        Store.list(),
        window.api?.notesGetDir ? window.api.notesGetDir() : Promise.resolve(notesDirInfo),
      ]);
      S.notes = Array.isArray(list) ? list : [];
      if (dirInfo && dirInfo.dir) notesDirInfo = dirInfo;
      updateNotesDirUI();
      renderNoteList();
    } catch { /* 忽略 */ }
  }

  async function refreshMindList() {
    try {
      const [list, dirInfo] = await Promise.all([
        Store.mindList(),
        window.api?.mindGetDir ? window.api.mindGetDir() : Promise.resolve(mindDirInfo),
      ]);
      S.minds = Array.isArray(list) ? list : [];
      if (dirInfo && dirInfo.dir) mindDirInfo = dirInfo;
      updateMindDirUI();
      renderMindList();
    } catch { /* 忽略 */ }
  }

  function renderMindList() {
    if (mindRenaming) return;
    const box = $('#mindlist');
    if (box) {
      box.innerHTML = '';
      S.minds.sort((a, b) => (b.modified || 0) - (a.modified || 0));
      for (const m of S.minds) {
        const d = el('div', 'note' + (S.mindDoc && m.id === S.mindDoc.id ? ' on' : ''));
        d.innerHTML = `<div class="t"></div><div class="d">${fmtDate(m.modified || Date.now())}</div><button class="del" title="删除导图"><i class="ti ti-trash"></i></button>`;
        d.querySelector('.t').textContent = m.title || '未命名导图';
        d.dataset.id = m.id;
        d.onclick = (e) => {
          if (e.target.closest('.del') || e.target.closest('.rn')) return;
          const now = performance.now(), lc = lastMindClick;
          lastMindClick = { id: m.id, t: now };
          if (lc && lc.id === m.id && now - lc.t < 450 && e.target.closest('.t')) {
            lastMindClick = null;
            startMindRename(m.id);
            return;
          }
          openMind(m.id);
        };
        d.querySelector('.del').onclick = async (e) => {
          e.stopPropagation();
          await deleteMindDoc(m.id);
        };
        box.appendChild(d);
      }
    }
    scheduleControllerSync();
  }

  function startMindRename(id) {
    const row = $('#mindlist')?.querySelector(`.note[data-id="${id}"]`);
    const m = S.minds.find((x) => x.id === id);
    if (!row || !m) return;
    mindRenaming = id;
    const t = row.querySelector('.t');
    t.classList.add('renaming');
    t.innerHTML = '<div class="rn"><input><button class="ok" title="确定（回车）"><i class="ti ti-check"></i></button><button class="no" title="取消（Esc）"><i class="ti ti-x"></i></button></div>';
    const inp = t.querySelector('input');
    inp.value = m.title || '';
    inp.focus(); inp.select();
    let finished = false;
    const finish = async (ok) => {
      if (finished) return;
      finished = true;
      const v = inp.value.replace(/\s+/g, ' ').trim();
      mindRenaming = null;
      if (ok && v && v !== m.title) await renameMindDoc(id, v);
      renderMindList();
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

  async function openMind(id, { skipSave = false, staySurface = false } = {}) {
    if (!id) return false;
    if (window.MindSpace?.isActive()) window.MindSpace.finishEdit();
    if (!skipSave && S.mindSaveTimer) await saveMindNow();
    const d = await Store.mindLoad(id);
    if (!d) return false;
    if (!d.mindMap || !d.mindMap.root) d.mindMap = C.newFullMind();
    S.mindDoc = d;
    S.mindHistory = [];
    S.mindFuture = [];
    Store.pref('lastMind', d.id);
    if (window.MindSpace) window.MindSpace.syncDoc(true);
    if (!staySurface) await returnToHome();
    renderMindList();
    scheduleControllerSync();
    return true;
  }

  async function newMindDoc({ initialMindMap = null, customTitle = '', staySurface = false } = {}) {
    if (window.MindSpace?.isActive()) window.MindSpace.finishEdit();
    if (S.mindSaveTimer) await saveMindNow();
    const now = Date.now();
    const title = customTitle
      ? window.normalizeNoteTitle(customTitle)
      : newMindTitleLocal(S.minds.map((x) => x.title));
    S.mindDoc = {
      id: C.uid(),
      title,
      created: now,
      modified: now,
      mindMap: initialMindMap ? JSON.parse(JSON.stringify(initialMindMap)) : C.newFullMind(),
    };
    S.mindHistory = [];
    S.mindFuture = [];
    await saveMindNow();
    Store.pref('lastMind', S.mindDoc.id);
    if (window.MindSpace) window.MindSpace.syncDoc(true);
    if (!staySurface) await returnToHome();
    scheduleControllerSync();
    return S.mindDoc;
  }

  async function renameMindDoc(id, title) {
    const cleaned = window.normalizeNoteTitle(String(title || '').replace(/\s+/g, ' ').trim());
    if (!cleaned) return;
    if (S.mindDoc && S.mindDoc.id === id) {
      if (S.mindSaveTimer) await saveMindNow();
      S.mindDoc.title = cleaned;
    }
    const res = await Store.mindRename(id, cleaned);
    if (res && S.mindDoc && S.mindDoc.id === id) {
      if (res.title) S.mindDoc.title = res.title;
      if (res.path) S.mindDoc.path = res.path;
    }
    await refreshMindList();
  }

  async function deleteMindDoc(id) {
    if (!id) return;
    await Store.mindRemove(id);
    S.minds = S.minds.filter((x) => x.id !== id);
    if (S.mindDoc && S.mindDoc.id === id) {
      clearTimeout(S.mindSaveTimer);
      S.mindSaveTimer = null;
      if (S.minds.length) await openMind(S.minds[0].id, { skipSave: true, staySurface: !window.MindSpace?.isActive() });
      else await newMindDoc({ staySurface: !window.MindSpace?.isActive() });
    }
    renderMindList();
  }

  async function importMindFiles(paths) {
    if (!window.api?.mindImport) return toast('当前调试模式不支持导入导图文件');
    const res = await window.api.mindImport(paths);
    if (!res || res.canceled) return;
    await refreshMindList();
    if (res.lastId) {
      await openMind(res.lastId);
      const count = (res.imported && res.imported.length) || 1;
      const errNote = res.errors && res.errors.length ? `（${res.errors.length} 个失败）` : '';
      toast(`已导入 ${count} 份导图并保存为 .xmind${errNote}`, 2200);
    } else if (res.errors && res.errors.length) {
      toast('导入失败：' + res.errors[0], 3000);
    }
  }

  async function exportMindMarkdown() {
    if (!window.api?.mindExportMd) return toast('当前调试模式不支持导出 Markdown');
    if (window.MindSpace?.isActive()) window.MindSpace.finishEdit();
    if (!S.mindDoc || !S.mindDoc.mindMap?.root) return toast('当前暂无思维导图');
    await saveMindNow();
    const res = await window.api.mindExportMd(S.mindDoc);
    if (res && res.ok) toast('导图 Markdown (.md) 已导出', 1800);
    else if (res && !res.canceled && res.msg) toast(res.msg, 2600);
  }

  async function exportMindXmind() {
    if (!window.api?.mindExportXmind) return toast('当前调试模式不支持导出 XMind');
    if (window.MindSpace?.isActive()) window.MindSpace.finishEdit();
    if (!S.mindDoc || !S.mindDoc.mindMap?.root) return toast('当前暂无思维导图');
    await saveMindNow();
    const res = await window.api.mindExportXmind(S.mindDoc);
    if (res && res.ok) toast('标准 XMind (.xmind) 文件已导出', 1800);
    else if (res && !res.canceled && res.msg) toast(res.msg, 2600);
  }

  async function chooseNotesDir() {
    const res = await window.api?.notesChooseDir?.();
    if (res && !res.canceled) {
      notesDirInfo = { dir: res.dir, shortName: res.shortName, isCustomDir: !!res.isCustomDir };
      updateNotesDirUI();
      await refreshNotesList();
      if (S.notes.length && (!S.doc || !S.notes.some((x) => x.id === S.doc.id))) {
        await openNote(S.notes[0].id, true);
      }
      toast('笔记保存位置已更新', 1600);
    }
  }

  async function resetNotesDir() {
    const res = await window.api?.notesResetDir?.();
    if (res && res.dir) {
      notesDirInfo = { dir: res.dir, shortName: res.shortName, isCustomDir: false };
      updateNotesDirUI();
      await refreshNotesList();
      toast('已恢复默认笔记保存位置', 1600);
    }
  }

  async function chooseMindDir() {
    const res = await window.api?.mindChooseDir?.();
    if (res && !res.canceled) {
      mindDirInfo = { dir: res.dir, shortName: res.shortName, isCustomDir: !!res.isCustomDir };
      updateMindDirUI();
      await refreshMindList();
      if (S.minds.length && (!S.mindDoc || !S.minds.some((x) => x.id === S.mindDoc.id))) {
        await openMind(S.minds[0].id, { skipSave: true, staySurface: !window.MindSpace?.isActive() });
      }
      toast('导图保存位置已更新', 1600);
    }
  }

  async function resetMindDir() {
    const res = await window.api?.mindResetDir?.();
    if (res && res.dir) {
      mindDirInfo = { dir: res.dir, shortName: res.shortName, isCustomDir: false };
      updateMindDirUI();
      await refreshMindList();
      toast('已恢复默认导图保存位置', 1600);
    }
  }

  async function openNote(id, skipSave) {
    if (window.MindSpace?.isActive()) window.MindSpace.finishEdit();
    if (!skipSave && S.saveTimer) await saveNow();
    const d = await Store.load(id);
    if (!d) return;
    S.doc = migrate(d);
    await loadAssets(S.doc);
    await ensureDocFonts(S.doc);
    S.history = []; S.future = []; S.editH = {}; S.imgSel = null;
    renderAll();
    scroller.scrollTop = 0;
    renderNoteList();
    Store.pref('lastNote', id);
    scheduleControllerSync();
  }
  async function newNote() {
    if (window.MindSpace?.isActive()) window.MindSpace.finishEdit();
    if (S.saveTimer) await saveNow();
    S.doc = C.newDoc(S.notes.map((n) => n.title), S.settings.margin);
    S.history = []; S.future = []; S.editH = {}; S.imgSel = null;
    renderAll();
    await saveNow();
    scroller.scrollTop = 0;
    Store.pref('lastNote', S.doc.id);
    await returnToHome();
    scheduleControllerSync();
  }
  function renderTitle() {
    const t = $('#title');
    t.textContent = S.doc.title;
    document.title = 'NotePro-Next · ' + S.doc.title;
  }
  $('#title').addEventListener('dblclick', () => {
    const t = $('#title');
    const inp = el('input');
    inp.value = S.doc.title;
    t.innerHTML = '';
    t.appendChild(inp);
    inp.focus();
    inp.select();
    const done = (save) => {
      if (save && inp.value.trim() && inp.value.trim() !== S.doc.title) { S.doc.title = window.normalizeNoteTitle(inp.value.trim()); touch(); }
      renderTitle();
    };
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); inp.blur(); } if (e.key === 'Escape') { inp.value = S.doc.title; inp.blur(); } });
    inp.addEventListener('blur', () => done(true));
  });

  /* ---------- 导出 ---------- */
  let exporting = false;
  async function exportPDF(mode) {
    if (exporting) return toast('正在生成文件，请稍候');
    if (window.MindSpace?.isActive()) window.MindSpace.finishEdit();
    const isMindOnly = mode === 'mind-pdf';
    const curMind = activeMindMap();
    const baseOpts = mode === 'wechat' ? S.shareOpts : mode === 'images' ? S.imageOpts : S.exportOpts;
    const opts = isMindOnly
      ? {
          format: 'pdf',
          kind: 'mind-pdf',
          wm: S.settings.mindWm && baseOpts.wm?.text?.trim()
            ? { on: true, text: baseOpts.wm.text, style: baseOpts.wm.style || 'corner' }
            : { on: false },
        }
      : Object.assign({}, baseOpts, mode === 'wechat'
        ? {
            includeMind: C.hasFullMindContent(curMind),
            mindWm: S.settings.mindWm && S.shareOpts.wm?.text?.trim()
              ? { on: true, text: S.shareOpts.wm.text, style: S.shareOpts.wm.style || 'corner' }
              : { on: false },
          }
        : {});
    if (isMindOnly && !curMind) return toast('当前暂无思维导图');
    if (!isMindOnly && opts.format !== 'docx' && opts.wm?.on && !opts.wm.text?.trim()) return toast('请填写水印文字或关闭水印');
    document.activeElement?.blur();
    const doc = S.doc;
    exporting = true;
    try {
      await saveNow();
      if (S.mindSaveTimer) await saveMindNow();
      if (S.doc !== doc) return;
      const assets = {};
      if (!isMindOnly) {
        for (const im of doc.images || []) if (S.assets[im.ref]) assets[im.ref] = S.assets[im.ref];
      }
      // 构造导出快照并附带当前独立思维导图（仅用于生成竖版 PDF，万能分享绝不附带 .xmind 原文件）
      const exportDoc = JSON.parse(JSON.stringify(doc));
      exportDoc.mindMap = curMind ? JSON.parse(JSON.stringify(curMind)) : null;
      if (isMindOnly && S.mindDoc && S.mindDoc.title) exportDoc.title = S.mindDoc.title;
      if (!isMindOnly && S.layout) {
        for (const it of exportDoc.items || []) {
          const li = S.layout.items?.[it.id];
          if (li && Number.isFinite(li.top)) it._exportY = li.top;
        }
        for (const im of exportDoc.images || []) {
          const y = C.imageTop(S.layout, im);
          if (Number.isFinite(y)) im._exportY = y;
        }
      }
      const r = await Store.exportPDF(exportDoc, assets, mode || 'dialog', opts);
      if (r && !r.ok && !r.canceled) toast(r.msg || '导出失败');
      if (r?.ok && opts.format === 'png') toast('已导出图片文件夹，共 ' + r.files.length + ' 张');
      if (r?.ok && isMindOnly) toast('导图 PDF 已导出', 1600);
      if (r?.ok && mode === 'wechat') toast('已复制', 900);
    } catch (err) {
      toast('导出失败：' + err.message, 4000);
    } finally { exporting = false; }
  }

  /* ---------- 侧边栏视频栏与腾讯会议小窗采集 ---------- */
  var recState = 'idle'; // 'idle' | 'starting' | 'recording' | 'saving'
  let sidebarTab = 'videos';
  let videos = [];
  let videoRenaming = null;
  let lastVideoClick = null;
  let recDirInfo = { dir: '', isCustomDir: false };
  let audios = [];
  let audioDirInfo = { dir: '', isCustomDir: false };
  let recMode = '';
  let activeAudioId = '';
  const recDotEl = $('#rec-dot');

  function fmtDur(sec) {
    if (!Number.isFinite(sec) || sec <= 0) return '00:00';
    const s = Math.round(sec);
    const m = Math.floor(s / 60), r = s % 60;
    return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  }
  function fmtBytes(b) {
    if (!b || b < 1024) return (b || 0) + ' B';
    if (b < 1024 * 1024) return (b / 1024).toFixed(0) + ' KB';
    return (b / (1024 * 1024)).toFixed(1) + ' MB';
  }
  function syncRecIndicator() {
    // 取消主窗口左上角录制红灯呼吸灯，避免干扰学生答题注意力
    if (recDotEl) {
      recDotEl.classList.remove('recording', 'busy');
    }
    const recBtn = document.querySelector('#tools .tool[data-tool="action-record"]');
    if (recBtn) recBtn.classList.toggle('recording', recState === 'recording');
  }
  function updateRecDirUI() {
    const nameEl = $('#vid-dir-name');
    const resetBtn = $('#btn-vid-reset');
    if (nameEl) {
      const full = recDirInfo.dir || '';
      const shortName = full ? full.split('/').filter(Boolean).pop() || full : 'recordings';
      nameEl.textContent = shortName;
      nameEl.title = full;
    }
    if (resetBtn) resetBtn.hidden = !recDirInfo.isCustomDir;
  }
  async function refreshVideoList() {
    if (!window.api || !window.api.recList) return;
    try {
      const [list, dirInfo] = await Promise.all([
        window.api.recList(),
        window.api.recGetDir ? window.api.recGetDir() : Promise.resolve(recDirInfo),
      ]);
      videos = Array.isArray(list) ? list : [];
      if (dirInfo && dirInfo.dir) recDirInfo = dirInfo;
      updateRecDirUI();
      renderVideoList();
    } catch { /* 忽略 */ }
  }
  async function refreshAudioList() {
    if (!window.api || !window.api.audioList) return;
    try {
      const [list, dirInfo] = await Promise.all([
        window.api.audioList(),
        window.api.audioGetDir ? window.api.audioGetDir() : Promise.resolve(audioDirInfo),
      ]);
      audios = Array.isArray(list) ? list : [];
      if (dirInfo && dirInfo.dir) audioDirInfo = dirInfo;
      scheduleControllerSync();
    } catch { /* 忽略 */ }
  }
  function renderVideoList() {
    if (videoRenaming) return;
    const box = $('#videolist');
    if (!box) return;
    box.innerHTML = '';
    if (!videos.length) {
      box.innerHTML = '<div class="vid-empty"><i class="ti ti-movie"></i>暂无已采集的视频<br>在工具栏设置中加入「视频采集」即可快捷采集</div>';
      return;
    }
    for (const v of videos) {
      const row = el('div', 'vid-item');
      row.dataset.id = v.id;
      row.innerHTML = `<div class="t"></div><div class="d">${fmtDur(v.duration)} · ${fmtBytes(v.size)}</div><div class="vid-acts"><button class="vid-act rev" title="在访达中显示"><i class="ti ti-folder-open"></i></button><button class="vid-act del" title="删除视频"><i class="ti ti-trash"></i></button></div>`;
      row.querySelector('.t').textContent = v.displayName || v.name;
      row.onclick = async (e) => {
        if (e.target.closest('.vid-act') || e.target.closest('.rn')) return;
        const now = performance.now(), lc = lastVideoClick;
        lastVideoClick = { id: v.id, t: now };
        if (lc && lc.id === v.id && now - lc.t < 450 && e.target.closest('.t')) {
          lastVideoClick = null;
          startVideoRename(v.id);
          return;
        }
        if (window.VideoPlayer) {
          surfaceSwitchDepth++;
          try {
            await closeOtherSurfaces('player');
            window.VideoPlayer.openItem(v);
          } finally {
            surfaceSwitchDepth = Math.max(0, surfaceSwitchDepth - 1);
          }
        }
      };
      row.querySelector('.rev').onclick = (e) => { e.stopPropagation(); window.api?.recReveal?.(v.id); };
      row.querySelector('.del').onclick = async (e) => {
        e.stopPropagation();
        await window.api?.recRemove?.(v.id);
        videos = videos.filter((x) => x.id !== v.id);
        renderVideoList();
        if (window.api?.recLatest && window.VideoPlayer) {
          window.api.recLatest().then((latest) => window.VideoPlayer.warmCache(latest)).catch(() => {});
        }
      };
      box.appendChild(row);
    }
    scheduleControllerSync();
  }
  function startVideoRename(id) {
    const row = $('#videolist')?.querySelector(`.vid-item[data-id="${CSS.escape(id)}"]`);
    const v = videos.find((x) => x.id === id);
    if (!row || !v) return;
    videoRenaming = id;
    const t = row.querySelector('.t');
    t.classList.add('renaming');
    t.innerHTML = '<div class="rn"><input><button class="ok" title="确定（回车）"><i class="ti ti-check"></i></button><button class="no" title="取消（Esc）"><i class="ti ti-x"></i></button></div>';
    const inp = t.querySelector('input');
    inp.value = v.displayName || v.name;
    inp.focus(); inp.select();
    let finished = false;
    const finish = async (ok) => {
      if (finished) return;
      finished = true;
      const val = inp.value.replace(/\s+/g, ' ').trim();
      videoRenaming = null;
      if (ok && val && val !== (v.displayName || v.name) && window.api?.recRename) {
        const res = await window.api.recRename(id, val);
        if (res && res.ok) await refreshVideoList();
        else renderVideoList();
      } else {
        renderVideoList();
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
  function switchSidebarTab(tab) {
    sidebarTab = (tab === 'minds' || tab === 'videos' || tab === 'transcripts') ? tab : 'notes';
    document.querySelectorAll('.sb-tab').forEach((b) => {
      const on = b.dataset.sb === sidebarTab;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    const mindPane = $('#mindpane'), notePane = $('#notepane'), videoPane = $('#videopane');
    if (mindPane) mindPane.hidden = sidebarTab !== 'minds';
    if (notePane) notePane.hidden = sidebarTab !== 'notes';
    if (videoPane) videoPane.hidden = sidebarTab !== 'videos';
    if (sidebarTab === 'minds') refreshMindList();
    if (sidebarTab === 'notes') refreshNotesList();
    if (sidebarTab === 'videos') refreshVideoList();
    if (sidebarTab === 'transcripts') refreshAudioList();
    scheduleControllerSync();
  }
  document.querySelectorAll('.sb-tab').forEach((b) => {
    b.onclick = () => switchSidebarTab(b.dataset.sb);
  });
  if ($('#btn-new-mind')) $('#btn-new-mind').onclick = () => newMindDoc();
  if ($('#btn-import-mind')) $('#btn-import-mind').onclick = () => importMindFiles();
  if ($('#btn-mind-refresh')) $('#btn-mind-refresh').onclick = () => refreshMindList();
  if ($('#btn-mind-dir')) $('#btn-mind-dir').onclick = () => chooseMindDir();
  if ($('#btn-mind-open')) $('#btn-mind-open').onclick = () => window.api?.mindReveal?.();
  if ($('#btn-mind-reset')) $('#btn-mind-reset').onclick = () => resetMindDir();
  if ($('#btn-note-refresh')) $('#btn-note-refresh').onclick = () => refreshNotesList();
  if ($('#btn-note-dir')) $('#btn-note-dir').onclick = () => chooseNotesDir();
  if ($('#btn-note-open')) $('#btn-note-open').onclick = () => window.api?.notesReveal?.();
  if ($('#btn-note-reset')) $('#btn-note-reset').onclick = () => resetNotesDir();
  if ($('#btn-vid-refresh')) $('#btn-vid-refresh').onclick = () => refreshVideoList();
  if ($('#btn-vid-dir')) {
    $('#btn-vid-dir').onclick = async () => {
      const res = await window.api?.recChooseDir?.();
      if (res && !res.canceled) {
        recDirInfo = { dir: res.dir, isCustomDir: !!res.isCustomDir };
        updateRecDirUI();
        refreshVideoList();
      }
    };
  }
  if ($('#btn-vid-open')) $('#btn-vid-open').onclick = () => window.api?.recReveal?.();
  if ($('#btn-vid-reset')) {
    $('#btn-vid-reset').onclick = async () => {
      const res = await window.api?.recResetDir?.();
      if (res && res.dir) {
        recDirInfo = { dir: res.dir, isCustomDir: false };
        updateRecDirUI();
        refreshVideoList();
      }
    };
  }
  async function toggleRecord() {
    if (!window.api || !window.api.recStart) return toast('请重启桌面版以使用视频采集');
    if (recState === 'starting' || recState === 'saving') return;
    if (recState === 'recording') {
      recState = 'saving';
      syncRecIndicator();
      scheduleControllerSync();
      const res = await window.api.recStop();
      if (res && !res.ok && res.error) toast(res.error, 3500);
      if (res && res.ok && res.item && window.VideoPlayer) window.VideoPlayer.warmCache(res.item);
      return;
    }
    recState = 'starting';
    syncRecIndicator();
    scheduleControllerSync();
    const res = await window.api.recStart({ noteId: S.doc ? S.doc.id : '' });
    if (res && !res.ok) {
      recState = 'idle';
      syncRecIndicator();
      scheduleControllerSync();
      if (res.code === 'PERMISSION_DENIED') {
        toast('请在系统设置中允许 NotePro-Next「录屏与系统录音」', 4500);
        window.api.recOpenPermission?.();
      } else {
        toast(res.error || '未能启动录制', 3500);
      }
    }
  }
  async function openPlayerAction() {
    if (!window.VideoPlayer) return;
    if (window.VideoPlayer.active()) {
      if (Laser.isOverlay()) Laser.setOverlay(false);
      boardMode = false;
      window.VideoPlayer.close?.();
      handleSecondarySurfaceClosed();
      scheduleControllerSync();
      return;
    }
    surfaceSwitchDepth++;
    try {
      const res = await window.VideoPlayer.toggleLatest();
      if (res && !res.ok && res.empty) {
        toast('暂无已采集的视频');
        return;
      }
      await closeOtherSurfaces('player');
    } finally {
      surfaceSwitchDepth = Math.max(0, surfaceSwitchDepth - 1);
    }
    scheduleControllerSync();
  }
  let fetchingMeetingLink = false;
  async function fetchMeetingLinkAction() {
    closeSettings(); closeToolManager(); closeExport(); closeKeys();
    if (!window.api || !window.api.fetchMeetingLink) return toast('请重启桌面版以提取录制链接');
    if (fetchingMeetingLink) { toast('正在提取最新录制链接…'); return; }
    fetchingMeetingLink = true;
    toast('正在获取最新云录制链接…', 2200);
    try {
      const res = await window.api.fetchMeetingLink();
      if (res && res.ok && (res.text || res.url)) {
        const preview = (res.text || res.url).split('\n')[0];
        toast('已复制录制信息：' + preview, 3800);
      } else if (res && !res.canceled && res.error) {
        toast(res.error, 3800);
      }
    } catch (err) {
      toast('提取失败：' + err.message, 3500);
    } finally {
      fetchingMeetingLink = false;
    }
  }
  if (window.api && window.api.onMeetingLinkState) {
    window.api.onMeetingLinkState((payload) => {
      if (payload && payload.message) toast(payload.message, 3800);
    });
  }
  if (window.api && window.api.onRecState) {
    window.api.onRecState((payload) => {
      if (!payload) return;
      if (payload.state) recState = payload.state;
      if (payload.mode !== undefined) recMode = payload.mode || '';
      if (payload.activeAudioId !== undefined) activeAudioId = payload.activeAudioId || '';
      if (payload.dir) recDirInfo = { dir: payload.dir, isCustomDir: !!payload.isCustomDir };
      if (payload.audioDir) audioDirInfo = { dir: payload.audioDir, isCustomDir: !!payload.isCustomAudioDir };
      syncRecIndicator();
      updateRecDirUI();
      if (payload.latest && window.VideoPlayer) window.VideoPlayer.warmCache(payload.latest);
      if (payload.event === 'stopped' || payload.event === 'list-changed' || payload.event === 'dir-changed') {
        refreshVideoList();
        refreshAudioList();
        if (!payload.latest && window.api.recLatest && window.VideoPlayer) {
          window.api.recLatest().then((latest) => window.VideoPlayer.warmCache(latest)).catch(() => {});
        }
      } else if (payload.event === 'audio-list-changed' || payload.event === 'audio-dir-changed') {
        refreshAudioList();
      } else {
        scheduleControllerSync();
      }
      if (payload.event === 'stopped' && payload.error) toast(payload.error, 3500);
    });
  }

  /* ---------- 按钮、快捷键 ---------- */
  let externalSidebarOpen = false;
  async function toggleSidebarAction(force) {
    if (window.api?.toggleExternalSidebar) {
      try {
        // 恢复工具栏与快捷键切换收起/展开独立外置侧边栏控制器
        const arg = typeof force === 'boolean' ? force : undefined;
        const res = await window.api.toggleExternalSidebar(arg);
        if (res && res.external) {
          // 伴生外置左侧侧边栏已接管：确保主窗口内部侧边栏收起防腾讯会议采屏
          $('#sidebar').classList.remove('open');
          Store.pref('sidebar', false);
          refreshMindList();
          refreshNotesList();
          refreshVideoList();
          refreshAudioList();
          scheduleControllerSync();
          return;
        }
      } catch { /* 回退内置侧边栏 */ }
    }
    const willOpen = typeof force === 'boolean' ? force : !$('#sidebar').classList.contains('open');
    if (willOpen) switchSidebarTab('videos');
    $('#sidebar').classList.toggle('open', willOpen);
    Store.pref('sidebar', $('#sidebar').classList.contains('open'));
  }
  if ($('#btn-sidebar')) $('#btn-sidebar').onclick = () => { toggleSidebarAction(); };
  $('#btn-new').onclick = () => newNote();
  function toggleCount() { S.showCount = !S.showCount; Store.pref('showCount', S.showCount); renderChrome(); }
  window.addEventListener('resize', () => { if (setEl && setEl._onResize) setEl._onResize(); });
  // 设置菜单：擦除后切回、字数统计、页边距
  let setEl = null;
  function closeSettings() { if (setEl) { setEl.remove(); setEl = null; noteDrawer.scheduleHide(); } }
  function openSettings() {
    if (setEl) { closeSettings(); return; }
    setEl = el('div', 'setmenu');
    const sw = (on) => `<button class="switch${on ? ' on' : ''}"></button>`;
    setEl.innerHTML = `
      <button class="row act" id="btn-pdf"><span><i class="ti ti-file-type-pdf"></i> PDF 资料库</span><span class="kb">${comboLabel(keyOf('pdfLibrary'))}</span></button>
      <div class="misc-actions">
        <button class="row act" id="btn-export"><i class="ti ti-file-export"></i>导出</button>
        <button class="row act" id="btn-wechat"><i class="ti ti-upload"></i>分享</button>
        <button class="row act" id="btn-questions"><i class="ti ti-clipboard-text"></i>题本</button>
        <button class="row act" id="btn-timer"><i class="ti ti-clock"></i>计时器</button>
      </div>
      <div class="sepline"></div>
      <div class="row">橡皮擦、导航用完自动切回上一个工具 ${sw(S.settings.autoEraser)}</div>
      <div class="row">字数统计 ${sw(S.showCount)}</div>
      <div class="row">页边距 <div class="seg mg">${Object.entries(C.MARGINS).map(([k, m]) => `<button data-m="${k}" class="${S.doc.margin === k ? 'on' : ''}">${m.name}</button>`).join('')}</div></div>
      <div class="sub">页边距对新排的文字生效，已锁定的文字块保持原样</div>
      <div class="row">平板模式 ${sw(false)}</div>
      <div class="row mindwm-row">导图 PDF 水印 ${sw(S.settings.mindWm)}</div>
      <div class="sepline"></div>
      <div class="row guides">图片辅助线与吸附 ${sw(S.settings.snapImages)}</div>
      <div class="sub">按住 Option 自由移动 · 单位 px</div>
      <div class="ticks">${[['imageGap','图文间距'],['stepX','横向刻度'],['stepY','纵向刻度']].map(([key,label]) =>
        `<label>${label}<input type="number" min="0" max="300" data-key="${key}" value="${S.settings[key]}"></label>`).join('')}</div>
      <div class="sub">刻度设为 0 关闭网格吸附</div>
      <div class="sepline"></div>
      <button class="row act ctrlopenbtn"><span><i class="ti ti-adjustments-horizontal"></i> 打开独立控制器</span><span class="kb">伴生</span></button>
      <button class="row act recdirbtn"><span><i class="ti ti-folder-cog"></i> 视频保存位置</span><span class="kb">更改</span></button>
      <button class="row act keysbtn"><span><i class="ti ti-keyboard"></i> 快捷键设置</span><span class="kb"></span></button>
      <button class="row act relaunch"><span><i class="ti ti-refresh"></i> 重启软件</span><span class="kb">${comboLabel(keyOf('relaunch'))}</span></button>`;
    setEl.querySelector('#btn-pdf').onclick = () => doAction('pdfLibrary');
    setEl.querySelector('#btn-export').onclick = openExport;
    setEl.querySelector('#btn-wechat').onclick = quickShare;
    for (const id of ['questions', 'timer']) {
      setEl.querySelector('#btn-' + id).onclick = () => {
        closeSettings();
        // 考场模式下题本和计时器保持可见。
        if (window.Float.isVisible('scenes')) window.Float.show(id);
        else window.Float.toggle(id);
      };
    }
    const guides = setEl.querySelector('.guides .switch');
    guides.onclick = () => { S.settings.snapImages = guides.classList.toggle('on'); saveSettings(); };
    setEl.querySelectorAll('.ticks input').forEach(input => {
      input.onchange = () => {
        const value = Math.max(0, Math.min(300, Math.round(+input.value)));
        input.value = value; S.settings[input.dataset.key] = value; saveSettings();
        if (input.dataset.key === 'imageGap') {
          const before = snap();
          for (const im of S.doc.images) if (im.beforeId && !im.locked) im.gap = value;
          if (before !== snap()) { relayout(); commit(before); }
        }
      };
    });
    setEl.querySelector('.relaunch').onclick = relaunchApp;
    const ratioSw = setEl.querySelectorAll('.switch')[2];
    if (ratioSw && window.api && window.api.winRatio) {
      window.api.winRatio(null).then((on) => ratioSw.classList.toggle('on', !!on)).catch(() => {});
      ratioSw.onclick = async () => {
        const on = !ratioSw.classList.contains('on');
        try { await window.api.winRatio(on); ratioSw.classList.toggle('on', on); }
        catch (err) { relaunchApp(); } // 主进程还是旧的：先整个重启
      };
    }
    const mindWmSw = setEl.querySelector('.mindwm-row .switch');
    if (mindWmSw) {
      mindWmSw.onclick = () => {
        S.settings.mindWm = mindWmSw.classList.toggle('on');
        saveSettings();
      };
    }
    setEl.querySelector('.ctrlopenbtn').onclick = () => { closeSettings(); window.api?.openController?.(); };
    setEl.querySelector('.recdirbtn').onclick = async () => {
      closeSettings();
      const res = await window.api?.recChooseDir?.();
      if (res && !res.canceled) {
        recDirInfo = { dir: res.dir, isCustomDir: !!res.isCustomDir };
        updateRecDirUI();
        if (sidebarTab === 'videos') refreshVideoList();
      }
    };
    setEl.querySelector('.keysbtn').onclick = () => openKeys();
    const [a, b] = setEl.querySelectorAll('.switch');
    a.onclick = () => { S.settings.autoEraser = !S.settings.autoEraser; saveSettings(); a.classList.toggle('on', S.settings.autoEraser); };
    b.onclick = () => { toggleCount(); b.classList.toggle('on', S.showCount); };
    setEl.querySelectorAll('.seg.mg button').forEach((bt) => {
      bt.onclick = () => {
        const m = bt.dataset.m;
        if (!C.MARGINS[m]) return;
        S.settings.margin = m; saveSettings();
        if (S.doc.margin !== m) { const before = snap(); S.doc.margin = m; renderAll(); commit(before); }
        setEl.querySelectorAll('.seg.mg button').forEach((x) => x.classList.toggle('on', x === bt));
      };
    });
    $('#topbar').appendChild(setEl);
  }
  if ($('#btn-more')) $('#btn-more').onclick = (e) => { e.stopPropagation(); openSettings(); };
  // 重启软件：先把当前笔记和导图存好，再整个退出、自动重新打开（改了代码后用）
  function relaunchApp() {
    try { if (window.MindSpace?.isActive()) window.MindSpace.finishEdit(); } catch (err) { /* 忽略 */ }
    try { if (S.mind && S.mind.editing) finishMindEdit(); } catch (err) { /* 忽略 */ }
    try { if (S.editNote) finishNoteEdit(); } catch (err) { /* 忽略 */ }
    try { if (window.api && window.api.saveSync) window.api.saveSync(S.doc); } catch (err) { /* 忽略 */ }
    try { if (S.mindDoc && window.api && window.api.mindSaveSync) window.api.mindSaveSync(S.mindDoc); } catch (err) { /* 忽略 */ }
    if (window.api && window.api.relaunch) {
      window.api.relaunch();
      // 2 秒后还在：说明后台是很旧的版本，不认识重启，只能手动退出一次
      setTimeout(() => toast('请按 ⌘Q 退出后重新打开一次（后台还是旧版本，自动重启不了）', 6000), 2000);
    } else location.reload();
  }
  document.addEventListener('pointerdown', (e) => { if (setEl && !setEl.contains(e.target) && !e.target.closest('#btn-more')) closeSettings(); }, true);

  // 禅模式已取消：保留空方法防外部旧引用，并清除历史残留状态
  function setZen() {
    document.body.classList.remove('zen');
    if (Store.pref('zen')) Store.pref('zen', false);
  }
  // 旧版共用一个配置。迁移时保留原快捷分享，逐页图片独立记忆。
  const legacyExport = Store.pref('exportOpts') || {};
  const original = { format:'pdf', ratio:'a4', ...legacyExport,
    wm:{ on:false, text:'真实面试·老Bob', style:'corner', ...legacyExport.wm } };
  S.shareOpts = { ...structuredClone(original), ...Store.pref('quickShareV1'), format:'pdf' };
  if (!S.shareOpts.wm.text?.trim()) S.shareOpts.wm.on = false;
  S.imageOpts = Store.pref('pageImagesV1') || {
    format:'png', ratio:original.ratio, wm:{ ...original.wm, on:true }
  };
  const otherExport = Store.pref('documentExportV1') || {
    ...original, format:original.format === 'docx' ? 'docx' : 'pdf'
  };
  S.exportOpts = Store.pref('lastLocalExportV1') === 'document' ? otherExport : S.imageOpts;
  function saveExportOpts() {
    const image = S.exportOpts === S.imageOpts;
    Store.pref(image ? 'pageImagesV1' : 'documentExportV1',S.exportOpts);
    Store.pref('lastLocalExportV1',image ? 'image' : 'document');
  }
  let expEl = null;
  function closeExport() { if (expEl) { expEl.remove(); expEl = null; noteDrawer.scheduleHide(); } }
  function openExport() {
    if (expEl?.classList.contains('exppop')) return closeExport();
    closeExport();
    closeSettings();
    expEl = el('div', 'setmenu exppop');
    const draw = () => {
      const o = S.exportOpts;
      const seg = (name, items, cur) => `<div class="seg" data-k="${name}">${items.map(([v, t]) => `<button data-v="${v}" class="${cur === v ? 'on' : ''}">${t}</button>`).join('')}</div>`;
      const word = o.format === 'docx';
      const mindFmt = o.format === 'mind-pdf' || o.format === 'mind-md' || o.format === 'mind-xmind';
      expEl.innerHTML = `
        <div class="row">格式 ${seg('format', [['png', '逐页图片'], ['pdf', 'PDF'], ['docx', 'Word'], ['mind-pdf', '导图PDF'], ['mind-md', '导图MD'], ['mind-xmind', 'XMind']], o.format)}</div>
        ${o.format === 'png' ? '<div class="sub">按笔记名新建文件夹，每页一张 PNG，按页码排序</div>' : ''}
        ${o.format === 'mind-pdf' ? '<div class="sub">单页自适应竖版高清矢量导图 PDF，默认无水印</div><div class="row">水印 <button class="switch' + (S.settings.mindWm ? ' on' : '') + '"></button></div>' : ''}
        ${o.format === 'mind-md' ? '<div class="sub">导出标准多级 Markdown (.md)，适合直接发给 AI 工具整理与分析</div>' : ''}
        ${o.format === 'mind-xmind' ? '<div class="sub">另存为官方 XMind 兼容的标准 .xmind 文件</div>' : ''}
        ${word ? '<div class="sub">Word 只导出文字（保留字号、颜色、高亮、加粗、下划线），批注变成 Word 批注</div>' : mindFmt ? '' : `
        <div class="row">页面 ${seg('ratio', [['a4', 'A4'], ['34', '3:4']], o.ratio)}</div>
        <div class="row">水印 <button class="switch${o.wm.on ? ' on' : ''}"></button></div>
        ${o.wm.on ? `<div class="row wmrow"><input class="wmtext" maxlength="80" placeholder="水印文字">${seg('wmstyle', [['corner', '角标'], ['tile', '平铺']], o.wm.style)}</div>` : ''}`}
        <div class="row"><span></span><button class="expgo"><i class="ti ti-file-export"></i> 导出</button></div>`;
      expEl.querySelectorAll('.seg').forEach((sg) => sg.querySelectorAll('button').forEach((b) => {
        b.onclick = () => {
          const k = sg.dataset.k, v = b.dataset.v;
          if (k === 'format') {
            S.exportOpts = v === 'png' ? S.imageOpts : otherExport;
            S.exportOpts.format = v;
          } else if (k === 'wmstyle') o.wm.style = v;
          else o[k] = v;
          saveExportOpts(); draw();
        };
      }));
      const sw = expEl.querySelector('.switch');
      if (sw) sw.onclick = () => {
        if (o.format === 'mind-pdf') { S.settings.mindWm = !S.settings.mindWm; saveSettings(); draw(); }
        else { o.wm.on = !o.wm.on; saveExportOpts(); draw(); }
      };
      const tx = expEl.querySelector('.wmtext');
      if (tx) tx.value = o.wm.text;
      if (tx) tx.oninput = () => { o.wm.text = tx.value; saveExportOpts(); };
      const go = expEl.querySelector('.expgo');
      if (o.format === 'png') go.textContent = '导出图片文件夹';
      else if (o.format === 'mind-pdf') go.textContent = '导出导图 PDF';
      else if (o.format === 'mind-md') go.textContent = '导出 Markdown (.md)';
      else if (o.format === 'mind-xmind') go.textContent = '另存为 XMind (.xmind)';
      go.onclick = () => {
        if (o.format === 'mind-pdf') { closeExport(); exportPDF('mind-pdf'); return; }
        if (o.format === 'mind-md') { closeExport(); exportMindMarkdown(); return; }
        if (o.format === 'mind-xmind') { closeExport(); exportMindXmind(); return; }
        if (tx && !tx.value.trim()) { tx.focus(); toast('请填写水印文字或关闭水印'); return; }
        closeExport(); exportPDF('dialog');
      };
    };
    draw();
    $('#topbar').appendChild(expEl);
  }
  function quickShare() {
    closeExport();
    closeSettings();
    return exportPDF('wechat');
  }
  document.addEventListener('pointerdown', e => {
    if (expEl && !expEl.contains(e.target)) closeExport();
  }, true);
  $('#btn-addpage').onclick = () => {
    const before = snap();
    S.doc.minPages = Math.max(S.doc.minPages || 1, S.pageCount) + 1;
    relayout();
    commit(before);
    scroller.scrollTop = scroller.scrollHeight;
  };


  /* ---------- 快捷键：一张表管所有常用快捷键，可在“杂项与设置”里改 ---------- */
  var SHORTCUTS = [
    { g: '工具', id: 'tool:pen1', label: '钢笔', def: '' },
    { g: '工具', id: 'tool:exam', label: '考场场景', def: '' },
    { g: '工具', id: 'tool:note', label: '批注', def: '' },
    { g: '工具', id: 'tool:hl', label: '混合标记', def: '' },
    { g: '工具', id: 'tool:hl2', label: '混合标记副本', def: '' },
    { g: '工具', id: 'tool:laser', label: '镭射', def: '' },
    { g: '工具', id: 'tool:hand', label: '导航', def: '' },
    { g: '工具', id: 'tool:eraser', label: '橡皮擦', def: '' },
    { g: '工具', id: 'tool:text', label: '文本', def: '' },
    { g: '工具', id: 'tool:anno', label: '标注', def: '' },
    { g: '工具', id: 'tool:straight', label: '拉直笔', def: '' },
    { g: '工具', id: 'toggleSketch', label: '手绘画板（封存）', def: '', archived: true },
    { g: '工具', id: 'insertMind', label: '插入页内导图块（封存）', def: '', archived: true },
    { g: '界面', id: 'returnHome', label: '返回思维导图', def: '' },
    { g: '界面', id: 'toggleMindSpace', label: '切换上课白板', def: '' },
    { g: '界面', id: 'toggleExam', label: '切换考场场景', def: 'Shift+Mod+E' },
    { g: '界面', id: 'toggleBrowser', label: '浏览器', def: 'Shift+Mod+B' },
    { g: '界面', id: 'pdfLibrary', label: 'PDF 资料库', def: 'Mod+O' },
    { g: '界面', id: 'openPlayer', label: '视频播放器', def: '' },
    { g: '界面', id: 'toggleRecord', label: '视频采集（开始/停止）', def: '' },
    { g: '界面', id: 'toggleLaser', label: '镭射开关（全局）', def: 'Alt+L' },
    { g: '界面', id: 'toggleSidebar', label: '侧边栏（笔记列表）', def: 'Alt+Mod+S' },
    { g: '界面', id: 'toggleTimer', label: '显示/隐藏计时器', def: 'Alt+Mod+T' },
    { g: '界面', id: 'toggleQuestions', label: '显示/隐藏题本', def: '' },
    { g: '界面', id: 'lastTool', label: '上一个工具', def: 'Mod+0' },
    { g: '计时', id: 'timerToggleStart', label: '计时开始/暂停', def: '' },
    { g: '计时', id: 'timerReset', label: '计时归零', def: '' },
    { g: '计时', id: 'timerToggleMode', label: '切换倒计时/正计时', def: '' },
    { g: '计时', id: 'timerLap', label: '计时分圈', def: '' },
    { g: '计时', id: 'timerCopyLaps', label: '复制分段计时', def: '' },
    { g: '计时', id: 'timerEdit', label: '计时设置时间', def: '' },
    { g: '笔记', id: 'newNote', label: '新建笔记', def: 'Mod+N' },
    { g: '笔记', id: 'insertPdfBoard', label: '插入 PDF 到白板内页', def: '' },
    { g: '笔记', id: 'sendWechat', label: '课后分享（PDF+Word+导图+录音TXT+视频）', def: '' },
    { g: '笔记', id: 'pasteMeetingLink', label: '粘贴会议链接（全局）', def: 'Ctrl+V' },
    { g: '笔记', id: 'exportMindPDF', label: '导出导图竖版 PDF', def: '' },
    { g: '笔记', id: 'exportImages', label: '导出图片文件夹', def: 'Mod+P' },
    { g: '笔记', id: 'exportPDF', label: '导出（按上次的设置）', def: 'Shift+Mod+P' },
    { g: '笔记', id: 'lockBlock', label: '锁定文字块', def: 'Mod+L' },
    { g: '笔记', id: 'undo', label: '撤销', def: 'Mod+Z' },
    { g: '笔记', id: 'redo', label: '重做', def: 'Shift+Mod+Z' },
    { g: '显示', id: 'zoomIn', label: '放大', def: 'Mod+=' },
    { g: '显示', id: 'zoomOut', label: '缩小', def: 'Mod+-' },
    { g: '显示', id: 'zoomFit', label: '适应居中 / 适合宽度', def: 'Alt+Mod+0' },
    { g: '显示', id: 'toggleCount', label: '字数统计', def: 'Shift+Mod+C' },
    { g: '软件', id: 'importFonts', label: '导入字体', def: '' },
    { g: '软件', id: 'switchXmind', label: '外部 XMind（全局）', def: '' },
    { g: '软件', id: 'relaunch', label: '重启软件', def: 'Mod+R' },
    { g: '软件', id: 'reload', label: '刷新页面', def: 'Shift+Mod+R' },
  ];
  // 系统和编辑常用的，不让占用
  var RESERVED = new Set(['Mod+C', 'Mod+V', 'Mod+X', 'Mod+A', 'Mod+Q', 'Mod+W', 'Mod+H', 'Mod+M', 'Alt+Mod+H', 'Mod+,', 'Shift+Mod+V']);
  var KEYS = {}; // id → 组合（空字符串表示不用快捷键）
  const keyOf = (id) => {
    if (id.startsWith('tool:')) return '';
    return id in KEYS ? KEYS[id] : (SHORTCUTS.find((x) => x.id === id) || {}).def || '';
  };
  function loadKeys() {
    KEYS = Object.assign({}, Store.pref('keys') || {});
    if (!Store.pref('imageFolderShortcutV1')) {
      for (const [id,combo] of Object.entries(KEYS)) {
        if (combo === 'Mod+P' && id !== 'exportImages') KEYS[id] = '';
      }
      Store.pref('keys',KEYS);
      Store.pref('imageFolderShortcutV1',true);
    }
    // 2.18 迁移：释放原外部 XMind 占用的 Mod+`
    if (!Store.pref('mindSpaceShortcutV218')) {
      if (KEYS.switchXmind === 'Mod+`') delete KEYS.switchXmind;
      Store.pref('keys', KEYS);
      Store.pref('mindSpaceShortcutV218', 1);
    }
    // 2.51 迁移：彻底取消默认 Mod+`（⌘`）快捷键，避免占用 macOS 窗口切换
    if (!Store.pref('clearCmdBackquoteV251')) {
      if (KEYS.toggleMindSpace === 'Mod+`') delete KEYS.toggleMindSpace;
      Store.pref('keys', KEYS);
      Store.pref('clearCmdBackquoteV251', 1);
    }
  }
  function saveKeys() { Store.pref('keys', KEYS); syncKeys(); }
  var CODE_KEY = { Equal: '=', Minus: '-', BracketLeft: '[', BracketRight: ']', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Backslash: '\\', Backquote: '`' };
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
    if (!mod && !ctrl && !e.altKey && !/^F\d/.test(k)) return null; // 单个字母不当快捷键，免得打字时误触
    return (ctrl ? 'Ctrl+' : '') + (e.altKey ? 'Alt+' : '') + (e.shiftKey ? 'Shift+' : '') + (mod ? 'Mod+' : '') + k;
  }
  // 显示成 Mac 的写法：⌃⌥⇧⌘P
  function comboLabel(c) {
    if (!c) return '';
    const p = c.split('+'), k = p.pop();
    return (p.includes('Ctrl') ? '⌃' : '') + (p.includes('Alt') ? '⌥' : '') + (p.includes('Shift') ? '⇧' : '') + (p.includes('Mod') ? '⌘' : '') + k;
  }
  // 给菜单与全局快捷键用的写法（Electron accelerator）
  const comboAccel = (c) => c ? c.split('+').map((t) => (t === 'Mod' ? 'CmdOrCtrl' : t === 'Ctrl' ? 'Control' : t)).join('+') : '';
  function syncKeys() {
    if (window.api && window.api.setKeys) window.api.setKeys(Object.fromEntries(SHORTCUTS.map((x) => [x.id, comboAccel(keyOf(x.id))])));
    if (typeof renderTools === 'function') renderTools();
    if (typeof scheduleControllerSync === 'function') scheduleControllerSync();
  }
  // 工具栏图标右上角显示数字行的裸键位置。
  function toolKbd(id) {
    const i = TOOLS.findIndex((t) => t.id === id);
    return i >= 0 && TOOL_KEY_SLOTS[i] ? TOOL_KEY_SLOTS[i][1] : '';
  }
  function findShortcut(combo) {
    if (!combo) return null;
    return SHORTCUTS.find((x) => keyOf(x.id) === combo) || null;
  }
  function runShortcut(sc) {
    if (sc.id.startsWith('tool:')) doAction('tool', sc.id.slice(5));
    else doAction(sc.id);
  }
  loadKeys();
  syncKeys();

  // 快捷键设置面板：点右边的按键框，按下新的组合就改好；同一个组合原来的主人自动清空
  let keysEl = null, recording = null;
  function closeKeys() { if (keysEl) { keysEl.remove(); keysEl = null; recording = null; noteDrawer.scheduleHide(); } }
  function openKeys() {
    closeSettings();
    if (keysEl) { closeKeys(); return; }
    keysEl = el('div', 'keyspanel');
    const draw = () => {
      const visibleShortcuts = SHORTCUTS.filter((x) => !x.id.startsWith('tool:') && !x.archived);
      const groups = [...new Set(visibleShortcuts.map((x) => x.g))];
      keysEl.innerHTML = `<div class="kp-head"><b>快捷键设置（不含工具栏）</b><span class="kp-tip">点右边的按键框，再按新的组合；Delete 清空，Esc 取消</span><button class="kp-x" title="关闭"><i class="ti ti-x"></i></button></div>
        <div class="kp-body">${groups.map((g) => `<div class="kp-g">${g}</div>` + visibleShortcuts.filter((x) => x.g === g).map((x) => {
          const c = keyOf(x.id), changed = c !== x.def;
          return `<div class="kp-row"><span>${x.label}</span><span class="kp-r">${changed ? `<button class="kp-reset" data-id="${x.id}" title="恢复默认 ${comboLabel(x.def) || '无'}"><i class="ti ti-arrow-back-up"></i></button>` : ''}<button class="kp-key${recording === x.id ? ' rec' : ''}${c ? '' : ' none'}" data-id="${x.id}">${recording === x.id ? '按下新快捷键…' : (comboLabel(c) || '无')}</button></span></div>`;
        }).join('')).join('')}</div>
        <div class="kp-foot"><button class="kp-all">全部恢复默认</button></div>`;
      keysEl.querySelector('.kp-x').onclick = closeKeys;
      keysEl.querySelectorAll('.kp-key').forEach((b) => { b.onclick = () => { recording = recording === b.dataset.id ? null : b.dataset.id; draw(); }; });
      keysEl.querySelectorAll('.kp-reset').forEach((b) => { b.onclick = () => { const sc = SHORTCUTS.find((x) => x.id === b.dataset.id); setKey(sc.id, sc.def); draw(); }; });
      keysEl.querySelector('.kp-all').onclick = () => { KEYS = {}; recording = null; saveKeys(); draw(); };
    };
    keysEl._draw = draw;
    draw();
    document.body.appendChild(keysEl);
  }
  function setKey(id, combo) {
    if (id.startsWith('tool:')) return;
    // 同一个组合只能给一个功能：原来用它的那个清空
    if (combo) SHORTCUTS.forEach((x) => { if (x.id !== id && keyOf(x.id) === combo) KEYS[x.id] = ''; });
    const sc = SHORTCUTS.find((x) => x.id === id);
    if (sc && combo === sc.def) delete KEYS[id]; else KEYS[id] = combo;
    saveKeys();
  }
  // 录新快捷键（捕获阶段，抢在其他快捷键前面）
  document.addEventListener('keydown', (e) => {
    if (!keysEl || !recording) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (e.key === 'Escape') { recording = null; keysEl._draw(); return; }
    if (e.key === 'Delete' || e.key === 'Backspace') { setKey(recording, ''); recording = null; keysEl._draw(); return; }
    const c = comboOf(e);
    if (!c) return; // 只按了修饰键，或者是不带 ⌘／⌥／⌃ 的普通键：继续等
    const btn = keysEl.querySelector('.kp-key.rec');
    if (RESERVED.has(c)) { if (btn) { btn.classList.add('bad'); btn.textContent = comboLabel(c) + ' 是系统常用键'; } return; }
    setKey(recording, c); recording = null; keysEl._draw();
  }, true);
  document.addEventListener('pointerdown', (e) => { if (keysEl && !keysEl.contains(e.target) && !e.target.closest('#btn-more') && !e.target.closest('.setmenu')) closeKeys(); }, true);

  async function toggleMindSpaceAction() {
    if (isBoardActive()) {
      await returnToHome();
      return;
    }
    await openBoardSurface();
  }

  async function toggleBrowserAction() {
    if (!window.IncognitoBrowser) return;
    if (window.IncognitoBrowser.active()) {
      if (Laser.isOverlay()) Laser.setOverlay(false);
      boardMode = false;
      await window.IncognitoBrowser.close();
      handleSecondarySurfaceClosed();
      scheduleControllerSync();
      return;
    }
    surfaceSwitchDepth++;
    try {
      await closeOtherSurfaces('browser');
      await window.IncognitoBrowser.open();
    } finally {
      surfaceSwitchDepth = Math.max(0, surfaceSwitchDepth - 1);
    }
    scheduleControllerSync();
  }

  function matchSidebarShortcut(e, typing) {
    if (!e || e.isComposing) return false;
    const sc = findShortcut(comboOf(e));
    if (sc && sc.id === 'toggleSidebar') return true;
    if (typing) return false;
    const toolPos = matchToolSlotIndex(e);
    return toolPos >= 0 && !!(TOOLS[toolPos] && TOOLS[toolPos].action === 'toggleSidebar');
  }

  function handleUniversalEscape(e) {
    if (keysEl && recording) {
      recording = null;
      keysEl._draw();
      return true;
    }
    if (Laser.isOverlay()) {
      Laser.setOverlay(false);
      scheduleControllerSync();
      return true;
    }
    if (window.IncognitoBrowser?.active?.()) {
      return !!window.IncognitoBrowser.handleEscape?.();
    }
    if (window.VideoPlayer?.active()) {
      return !!window.VideoPlayer.handleEscape?.();
    }
    if (window.PdfPreview?.active()) {
      return !!window.PdfPreview.handleEscape?.();
    }
    if (window.Timer?.isEditing?.()) {
      window.Timer.endEdit(false);
      return true;
    }
    if (window.ExamScene?.isActive()) {
      return !!window.ExamScene.handleEscape?.(e);
    }
    if (slotColorPop) { closeSlotColorPop(); return true; }
    if (lsPop) { closeLsPop(); return true; }
    if (expEl) { closeExport(); return true; }
    if (toolManager) { closeToolManager(); return true; }
    if (setEl) { closeSettings(); return true; }
    if (keysEl) { closeKeys(); return true; }
    const modalRoot = $('#modal-root');
    if (modalRoot && modalRoot.children.length) {
      const cancelBtn = modalRoot.querySelector('button[data-cancel], .modal-cancel, .btn-cancel');
      if (cancelBtn) cancelBtn.click();
      else modalRoot.innerHTML = '';
      return true;
    }
    // 主界面（思维导图）：按 ESC 只清内部状态（退出编辑 / 取消选中 / 关独立浮窗），永不退出导图
    if (window.MindSpace?.isActive()) {
      if (window.MindSpace.handleEscape?.()) return true;
      const target = (e && e.target) || document.activeElement;
      const typing = !!(target && (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.isContentEditable) && !(target.classList && target.classList.contains('armed')));
      if (typing) {
        const inQuestions = !!(target.closest && target.closest('#fp-questions'));
        try { target.blur(); } catch {}
        if (inQuestions && window.Float?.isVisible('questions') && !window.ExamScene?.isActive()) {
          window.Float.hide('questions');
        }
        return true;
      }
      if (window.Float) {
        if (window.Float.isVisible('questions')) { window.Float.hide('questions'); return true; }
        if (window.Float.isVisible('timer')) { window.Float.hide('timer'); return true; }
      }
      return false;
    }
    if (S.tool === 'sketch') {
      if (act?.cancel) { act.cancel(); act = null; return true; }
      if (S.sketchId) { selectSketch(null); return true; }
    }
    if (S.mind) {
      if (S.mind.editing) finishMindEdit();
      else deactivateMind();
      return true;
    }
    const target = (e && e.target) || document.activeElement;
    const typing = !!(target && (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.isContentEditable) && !(target.classList && target.classList.contains('armed')));
    if (S.editNote) { finishNoteEdit(); return true; }
    if (typing) {
      const inQuestions = !!(target.closest && target.closest('#fp-questions'));
      const wasBlock = !!(target.classList && target.classList.contains('ced'));
      try { target.blur(); } catch {}
      if (wasBlock) textDone();
      if (inQuestions && window.Float?.isVisible('questions') && !window.ExamScene?.isActive()) {
        window.Float.hide('questions');
      }
      return true;
    }
    let handled = false;
    if (menuEl) { closeMenu(); handled = true; }
    if (S.sel) { clearSel(); handled = true; }
    if (S.imgSel) { selectImage(S.imgSel.crop ? S.imgSel.id : null); handled = true; }
    if (handled) return true;
    if (window.Float) {
      if (window.Float.isVisible('questions')) { window.Float.hide('questions'); return true; }
      if (window.Float.isVisible('timer')) { window.Float.hide('timer'); return true; }
    }
    if (!hasOverlaySurface() && S.tool === 'laser') {
      toggleLaserAction(false);
      return true;
    }
    // 上课白板（批改界面）在内部状态全部清理完毕后，按 ESC 返回思维导图主界面
    if (isBoardActive() && S.doc && window.MindSpace) {
      returnToHome();
      return true;
    }
    return false;
  }

  function matchLaserSlotKey(e) {
    if (!e || e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return false;
    if (/^Key[A-Z]$/.test(e.code) && e.shiftKey) return false;
    const code = laserSlotCode();
    return !!(code && e.code === code);
  }

  function handleLaserKeydown(e, forceTyping) {
    if (!e || e.isComposing) return false;
    if (keysEl && recording) return false;
    const sc = findShortcut(comboOf(e));
    if (sc && sc.id === 'toggleLaser') {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat) toggleLaserAction();
      return true;
    }
    if (Laser.isOverlay()) {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (!e.repeat) {
          Laser.setOverlay(false);
          scheduleControllerSync();
        }
        return true;
      }
      if (matchLaserSlotKey(e)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (!e.repeat) toggleLaserAction(false);
        return true;
      }
      return false;
    }
    if (window.Timer?.isEditing?.()) return false;
    if (!matchLaserSlotKey(e)) return false;
    const target = e.target;
    const typing = typeof forceTyping === 'boolean'
      ? forceTyping
      : !!(target && (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.isContentEditable) && !(target.classList && target.classList.contains('armed')));
    if (typing) return false;
    // 思维导图选中节点处于待输入态时，放行单键给节点打字，避免与中文输入冲突；未选中节点或全局组合键可直接触发
    if (window.MindSpace?.isActive?.()) {
      const msArmed = !!(target && target.classList && target.classList.contains('fmn'));
      if (msArmed || (window.MindSpace.getState().selCount > 0)) return false;
    }
    if (window.VideoPlayer?.active?.() && target && target.closest && target.closest('.vp-txt.editing')) {
      return false;
    }
    e.preventDefault();
    e.stopImmediatePropagation();
    if (!e.repeat) toggleLaserAction();
    return true;
  }

  // 在任何界面下都允许直接切换/调出的全局组合快捷键集合
  const GLOBAL_SURFACE_SHORTCUTS = new Set([
    'returnHome', 'toggleLaser', 'toggleExam', 'toggleMindSpace', 'toggleBrowser',
    'openPlayer', 'pdfLibrary', 'toggleRecord', 'toggleSidebar',
    'toggleTimer', 'toggleQuestions',
    'timerToggleStart', 'timerReset', 'timerToggleMode', 'timerLap', 'timerCopyLaps', 'timerEdit',
    'insertPdfBoard', 'newNote', 'sendWechat', 'exportMindPDF', 'exportPDF', 'exportImages', 'importFonts',
    'pasteMeetingLink', 'relaunch', 'reload',
  ]);

  function handleSurfaceKeydown(e, forceTyping) {
    if (!e || e.isComposing) return false;
    if (keysEl && recording) return false;
    // 1) 优先处理镭射全局开关与覆盖态 Esc / 槽位单键
    if (handleLaserKeydown(e, forceTyping)) return true;

    // 2) 全界面组合快捷键（无论当前在考场、题本输入框、导图、视频、PDF、浏览器或白板，均可直接调出/切换）
    const sc = findShortcut(comboOf(e));
    if (sc && GLOBAL_SURFACE_SHORTCUTS.has(sc.id)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat) runShortcut(sc);
      return true;
    }

    // 3) 非白板覆盖界面（考场场景 / 视频播放器 / PDF 资料库 / 思维导图 / 浏览器顶部栏）下的槽位单键直达
    if (!hasOverlaySurface()) return false;
    if (window.Timer?.isEditing?.()) return false;
    const target = e.target;
    const typing = typeof forceTyping === 'boolean'
      ? forceTyping
      : !!(target && (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.isContentEditable) && !(target.classList && target.classList.contains('armed')));
    if (typing) return false;
    if (window.MindSpace?.isActive?.()) {
      const msArmed = !!(target && target.classList && target.classList.contains('fmn'));
      if (msArmed || (window.MindSpace.getState().selCount > 0)) return false;
    }
    if (window.VideoPlayer?.active?.() && target && target.closest && target.closest('.vp-txt.editing')) {
      return false;
    }
    const toolPos = matchToolSlotIndex(e);
    if (toolPos < 0 || !TOOLS[toolPos]) return false;
    const item = TOOLS[toolPos];
    e.preventDefault();
    e.stopImmediatePropagation();
    if (!e.repeat) activateToolbarItem(item);
    return true;
  }

  // 在最高捕获阶段优先拦截全界面快捷键与镭射覆盖态按键，彻底打破考场/导图/视频/PDF/浏览器的切换壁垒
  window.addEventListener('keydown', (e) => {
    handleSurfaceKeydown(e);
  }, true);

  function doAction(a, arg) {
    if (a === 'toggleLaser') return toggleLaserAction(typeof arg === 'boolean' ? arg : undefined);
    if (a === 'tool' && arg === 'laser') return toggleLaserAction();
    if (a === 'toggleExam' || (a === 'tool' && arg === 'exam')) return toggleExamAction();
    if (a === 'toggleMindSpace' || a === 'toggleBoard') return toggleMindSpaceAction();
    if (a === 'returnHome') return returnToHome();
    if (a === 'toggleBrowser') return toggleBrowserAction();
    if (a === 'openPlayer') return openPlayerAction();
    if (a === 'pdfLibrary') return togglePdfLibraryAction();
    if (a === 'toggleRecord') return toggleRecord();
    if (a === 'toggleSidebar') return toggleSidebarAction();
    if (a === 'timerToggleStart') {
      if (window.Float && !window.Float.isVisible('timer')) window.Float.show('timer');
      window.Timer?.toggleStart();
      scheduleControllerSync();
      return;
    }
    if (a === 'timerReset') {
      if (window.Float && !window.Float.isVisible('timer')) window.Float.show('timer');
      window.Timer?.reset();
      scheduleControllerSync();
      return;
    }
    if (a === 'timerToggleMode') {
      if (window.Float && !window.Float.isVisible('timer')) window.Float.show('timer');
      window.Timer?.toggleMode();
      scheduleControllerSync();
      return;
    }
    if (a === 'timerLap') {
      if (window.Float && !window.Float.isVisible('timer')) window.Float.show('timer');
      window.Timer?.lap();
      scheduleControllerSync();
      return;
    }
    if (a === 'timerCopyLaps') {
      Promise.resolve(window.Timer?.copyLapsText?.()).then((res) => {
        if (res && res.ok && res.count > 0) {
          toast(`已复制 ${res.count} 条分段计时，可 ⌘V 粘贴到白板或微信`, 2000);
        } else {
          toast('暂无分段计时记录', 1500);
        }
      });
      return;
    }
    if (a === 'timerEdit') {
      if (window.Float && !window.Float.isVisible('timer')) window.Float.show('timer');
      window.Timer?.toggleEdit({ fromRemote: true });
      scheduleControllerSync();
      return;
    }
    if (a === 'fetchMeetingLink' || a === 'pasteMeetingLink') {
      if (window.api?.pasteMeetingLink) return window.api.pasteMeetingLink();
      return fetchMeetingLinkAction();
    }
    if (a === 'newMind') { closeExport(); closeSettings(); return newMindDoc(); }
    if (a === 'importMind') { closeExport(); closeSettings(); return importMindFiles(); }
    if (a === 'exportMindMd') { closeExport(); closeSettings(); return exportMindMarkdown(); }
    if (a === 'exportMindXmind') { closeExport(); closeSettings(); return exportMindXmind(); }
    if (a === 'exportMindPDF') { closeExport(); closeSettings(); return exportPDF('mind-pdf'); }
    if (a === 'openController') { window.api?.openController?.(); return; }
    if (a === 'relaunch') return relaunchApp();
    if (a === 'reload') return location.reload();
    if (a === 'switchXmind') { if (window.api && window.api.openXmind) window.api.openXmind(); return; }
    if (a === 'tool') return setTool(arg);
    if (a === 'insertPdfBoard') {
      closeOtherSurfaces('board');
      return insertPdfFiles();
    }
    if (window.IncognitoBrowser?.active?.()) {
      if (a === 'zoomIn') return window.IncognitoBrowser.zoom('in');
      if (a === 'zoomOut') return window.IncognitoBrowser.zoom('out');
      if (a === 'zoomFit') return window.IncognitoBrowser.zoom('reset');
      return !!window.IncognitoBrowser.handleEscape?.();
    }
    if (window.VideoPlayer?.active()) {
      return;
    }
    if (window.PdfPreview?.active()) {
      return window.PdfPreview.action(a);
    }
    switch (a) {
      case 'insertMind': closeOtherSurfaces('board'); insertMind(undefined,undefined,'vital'); break;
      case 'toggleSketch': closeOtherSurfaces('board'); toggleSketch(); break;
      case 'lastTool': setTool(S.lastTool); break;
      case 'undo': undo(); break;
      case 'redo': redo(); break;
      case 'zoomIn': if (window.MindSpace?.isActive()) window.MindSpace.zoomBy(1.18); else setZoom(S.zoom * 1.15); break;
      case 'zoomOut': if (window.MindSpace?.isActive()) window.MindSpace.zoomBy(1 / 1.18); else setZoom(S.zoom / 1.15); break;
      case 'zoomFit': if (window.MindSpace?.isActive()) window.MindSpace.fitView(); else fitZoom(); break;
      case 'newNote': newNote(); break;
      case 'exportPDF': exportPDF('dialog'); break;
      case 'exportImages': closeExport(); closeSettings(); exportPDF('images'); break;
      case 'sendWechat': quickShare(); break;
      case 'toggleCount': toggleCount(); break;
      case 'importFonts': importFonts(); break;
      case 'keys': openKeys(); break;
      case 'toggleTimer': if (window.Float) window.Float.toggle('timer'); break;
      case 'toggleQuestions': if (window.Float) window.Float.toggle('questions'); break;
      case 'lockBlock': {
        const ae = document.activeElement;
        const blk = ae && ae.closest && ae.closest('.eblock');
        const it = blk ? S.doc.items.find((x) => x.id === blk.dataset.id) : S.doc.items.filter((x) => !x.locked && x.type !== 'mind').pop();
        if (it) lockBlock(it);
        break;
      }
    }
  }
  if (window.api && window.api.onMenu) window.api.onMenu((a, arg) => doAction(a, arg));

  document.addEventListener('keydown', (e) => {
    const typing = e.target && (e.target.tagName === 'TEXTAREA' || e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT' || e.target.isContentEditable) && !(e.target.classList && e.target.classList.contains('armed'));
    if (window.IncognitoBrowser?.active?.()) {
      if (e.key === 'Escape') {
        e.preventDefault();
        window.IncognitoBrowser.close();
        return;
      }
      const mod = e.metaKey || e.ctrlKey;
      if (mod && !e.altKey && !e.shiftKey) {
        if (e.code === 'KeyT') { e.preventDefault(); window.IncognitoBrowser.newTab('', { focusUrl: true }); return; }
        if (e.code === 'KeyW') {
          e.preventDefault();
          const st = window.IncognitoBrowser.getState?.();
          if (st?.activeTabId) window.IncognitoBrowser.closeTab(st.activeTabId);
          return;
        }
        if (e.code === 'KeyL') {
          e.preventDefault();
          const inp = document.getElementById('br-url');
          if (inp) { inp.focus(); inp.select(); }
          return;
        }
      }
      const sc = findShortcut(comboOf(e));
      if (sc && ['toggleBrowser', 'toggleMindSpace', 'toggleRecord', 'openPlayer', 'toggleSidebar', 'pdfLibrary', 'zoomIn', 'zoomOut', 'zoomFit', 'relaunch', 'reload'].includes(sc.id)) {
        e.preventDefault();
        if (!e.repeat) runShortcut(sc);
      }
      return;
    }
    if (window.VideoPlayer?.active()) {
      const sc = findShortcut(comboOf(e));
      if (sc && (sc.id === 'openPlayer' || sc.id === 'toggleRecord' || sc.id === 'toggleSidebar')) {
        e.preventDefault();
        if (!e.repeat) runShortcut(sc);
        return;
      }
      if (!typing) {
        const toolPos = matchToolSlotIndex(e);
        if (toolPos >= 0 && TOOLS[toolPos] && (TOOLS[toolPos].action === 'openPlayer' || TOOLS[toolPos].action === 'toggleRecord' || TOOLS[toolPos].action === 'toggleSidebar')) {
          e.preventDefault();
          if (!e.repeat) activateToolbarItem(TOOLS[toolPos]);
        }
      }
      return;
    }
    // 全屏思维导图主界面打开时：优先放行导图快捷键与文字输入，但允许全局应用快捷键与万能 ESC 收口
    if (window.MindSpace?.isActive()) {
      if (e.key === 'Escape' && !e.isComposing) {
        if (handleUniversalEscape(e)) e.preventDefault();
        return;
      }
      const sc = findShortcut(comboOf(e));
      if (sc && ['toggleMindSpace', 'toggleBrowser', 'undo', 'redo', 'newNote', 'sendWechat', 'exportMindPDF', 'exportPDF', 'exportImages', 'toggleTimer', 'zoomFit', 'toggleRecord', 'openPlayer', 'toggleSidebar', 'relaunch', 'reload', 'pdfLibrary', 'pasteMeetingLink'].includes(sc.id)) {
        if ((sc.id === 'undo' || sc.id === 'redo') && typing) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        runShortcut(sc);
        return;
      }
      // 导图里未选中任何节点且未在编辑文字时，槽位裸键可用于快速切工具或动作
      const msArmed = e.target && e.target.classList && (e.target.classList.contains('fmn'));
      if (!typing && !msArmed && !(window.MindSpace.getState().selCount > 0)) {
        const toolPos = matchToolSlotIndex(e);
        if (toolPos >= 0 && TOOLS[toolPos]) {
          e.preventDefault();
          activateToolbarItem(TOOLS[toolPos]);
        }
      }
      return;
    }
    if (S.tool==='sketch' && !typing && !S.mind && !e.isComposing && !expEl && !keysEl) {
      if (e.key==='Escape' && act?.cancel) { act.cancel(); act = null; return; }
      if (e.key==='Escape' && S.sketchId) { selectSketch(null); return; }
      if (!act && S.sketchId && ['Delete','Backspace'].includes(e.key)) { e.preventDefault(); deleteSketch(); return; }
    }
    if (e.key === 'Escape' && !e.isComposing) {
      if (handleUniversalEscape(e)) e.preventDefault();
      return;
    }
    if (e.key === 'Enter' && S.imgSel && S.imgSel.crop && !typing) { e.preventDefault(); selectImage(S.imgSel.id); return; }
    const mod = e.metaKey || e.ctrlKey;
    if (slotColorPop && mod && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'v') {
      e.preventDefault();
      slotColorPop._pasteRgb();
      return;
    }
    const sc = findShortcut(comboOf(e));
    if (sc) {
      // 在普通输入框里打字时，撤销／重做交给输入框自己
      if ((sc.id === 'undo' || sc.id === 'redo') && typing && !activeEditor()) return;
      e.preventDefault();
      if (e.repeat && (sc.id.startsWith('tool:') || sc.id === 'lastTool')) return;
      runShortcut(sc);
      // 橡皮擦、导航：按住快捷键就一直保持，松开回到上一个工具
      if (sc.id === 'tool:eraser' || sc.id === 'tool:hand') spring = { tool: sc.id.slice(5), code: e.code, held: true, used: false };
      else if (sc.id.startsWith('tool:')) spring = null;
      return;
    }
    if (typing) return;
    // 非文字编辑状态：自定义槽位裸键（默认数字行，可自由改为 QWER / WASD 等）直接切换工具；文字输入时提前 return 照常打字。
    const toolPos = matchToolSlotIndex(e);
    if (toolPos >= 0 && TOOLS[toolPos]) {
      e.preventDefault();
      if (e.repeat) return;
      const t = TOOLS[toolPos];
      activateToolbarItem(t);
      if (t.id === 'eraser' || t.id === 'hand') spring = { tool: t.id, code: e.code, held: true, used: false };
      else spring = null;
      return;
    }
    if (mod && e.key === '+' && keyOf('zoomIn') === 'Mod+=') { e.preventDefault(); doAction('zoomIn'); return; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && S.imgSel) { e.preventDefault(); const im = imgById(S.imgSel.id); if (im) imgAction('del', im); return; }
    if (mod && !e.shiftKey && e.key.toLowerCase() === 'c' && S.imgSel) { e.preventDefault(); const im = imgById(S.imgSel.id); if (im) copyImage(im); return; }
  });
  window.addEventListener('beforeunload', () => {
    if (S.saveTimer && window.api && window.api.saveSync) window.api.saveSync(S.doc);
    if (S.mindSaveTimer && S.mindDoc && window.api && window.api.mindSaveSync) window.api.mindSaveSync(S.mindDoc);
  });

  /* ---------- 伴生独立控制器双向实时同步 ---------- */
  var ctrlSyncTimer = null;
  var cachedWinRatio = false;
  if (window.api?.winRatio) {
    window.api.winRatio(null).then((on) => { cachedWinRatio = !!on; scheduleControllerSync(); }).catch(() => {});
  }
  function getControllerState() {
    const fonts = Object.entries(C.FONTS).map(([k, v]) => ({ id: k, name: v.name, custom: !!v.custom }));
    const mindSkins = Object.entries(C.MIND_SKINS).map(([k, v]) => ({ id: k, name: v.name, strip: v.strip }));
    const shortcuts = SHORTCUTS.map((x) => {
      const c = keyOf(x.id);
      const isTool = x.id.startsWith('tool:');
      const tid = isTool ? x.id.slice(5) : '';
      return {
        g: x.g, id: x.id, label: x.label, def: x.def, defLabel: comboLabel(x.def),
        combo: c, labelText: comboLabel(c), changed: c !== x.def,
        isTool,
        archived: !!x.archived,
        followKey: isTool ? toolKbd(tid) : '',
        inBar: isTool ? TOOLS.some((t) => t.id === tid) : false,
        inFixed: isTool ? FIXED_TOOLS.some((t) => t.id === tid) : false,
      };
    });
    return {
      docTitle: S.doc ? S.doc.title : '',
      docMargin: S.doc ? S.doc.margin : 'narrow',
      tool: S.tool,
      recState,
      tools: TOOLS.map((t, i) => ({
        id: t.id, name: t.name, icon: t.icon, action: t.action || '',
        code: TOOL_KEY_SLOTS[i] ? TOOL_KEY_SLOTS[i][0] : '',
        kbd: TOOL_KEY_SLOTS[i] ? TOOL_KEY_SLOTS[i][1] : '',
        color: S.cfg[t.id]?.c ? (HL_TOOLS.includes(t.id) ? hlColor(t.id) : S.cfg[t.id].c) : '',
      })),
      keySlots: TOOL_KEY_SLOTS.map((s) => s[1]),
      fixedTools: FIXED_TOOLS.map((t) => ({
        id: t.id, name: t.name, icon: t.icon, action: t.action || '',
        kbd: '',
        color: S.cfg[t.id]?.c ? (HL_TOOLS.includes(t.id) ? hlColor(t.id) : S.cfg[t.id].c) : '',
      })),
      fixedSlots: FIXED_TOOL_SLOTS,
      hiddenTools: TOOL_DEFS.filter((x) => !TOOLS.some((t) => t.id === x.id) && !FIXED_TOOLS.some((t) => t.id === x.id)).map((t) => ({ id: t.id, name: t.name, icon: t.icon })),
      canCopyHl: !allBarTools().some((x) => x.id === 'hl2') && (TOOLS.length < TOOL_KEY_SLOTS.length || FIXED_TOOLS.length < FIXED_TOOL_SLOTS),
      cfg: S.cfg,
      slots: S.slots,
      hlPresets: S.hlPresets,
      hlPresets2: S.hlPresets2,
      hlLevels: C.HL_LEVELS,
      standardColors: { hl: C.HL_STANDARD_COLORS, tool: C.TOOL_STANDARD_COLORS },
      settings: Object.assign({}, S.settings, { showCount: S.showCount, winRatio: cachedWinRatio }),
      exportOpts: S.exportOpts,
      imageOpts: S.imageOpts,
      margins: Object.entries(C.MARGINS).map(([k, v]) => ({ id: k, name: v.name })),
      fonts,
      mindSkins,
      mindSpace: window.MindSpace ? window.MindSpace.getState() : { active: false },
      boardActive: isBoardActive(),
      browserOpen: !!(window.IncognitoBrowser && window.IncognitoBrowser.active()),
      videoPlayer: window.VideoPlayer ? window.VideoPlayer.getState() : { active: false },
      examMode: document.body.classList.contains('exam-mode'),
      examTimer: window.Timer ? window.Timer.getState() : null,
      laserActive: Laser.isActive(),
      laserOverlay: Laser.isOverlay(),
      sidebar: {
        tab: sidebarTab,
        curMindId: S.mindDoc ? S.mindDoc.id : '',
        minds: S.minds.slice().sort((a, b) => (b.modified || 0) - (a.modified || 0)).map((m) => ({
          id: m.id,
          title: m.title,
          path: m.path || '',
          modified: m.modified || 0,
          dateText: fmtDate(m.modified || Date.now()),
          nodeCount: m.nodeCount || 0,
        })),
        mindDir: {
          dir: mindDirInfo.dir || '',
          shortName: mindDirInfo.shortName || (mindDirInfo.dir ? mindDirInfo.dir.split('/').filter(Boolean).pop() || mindDirInfo.dir : 'minds'),
          isCustomDir: !!mindDirInfo.isCustomDir,
        },
        curNoteId: S.doc ? S.doc.id : '',
        notes: S.notes.slice().sort((a, b) => b.modified - a.modified).map((n) => ({
          id: n.id,
          title: n.title,
          modified: n.modified,
          dateText: fmtDate(n.modified),
        })),
        notesDir: {
          dir: notesDirInfo.dir || '',
          shortName: notesDirInfo.shortName || (notesDirInfo.dir ? notesDirInfo.dir.split('/').filter(Boolean).pop() || notesDirInfo.dir : 'NotePro-Next'),
          isCustomDir: !!notesDirInfo.isCustomDir,
        },
        videos: videos.map((v) => ({
          id: v.id,
          name: v.name,
          displayName: v.displayName || v.name,
          path: v.path || '',
          thumbUrl: v.thumbUrl || '',
          duration: v.duration || 0,
          durText: fmtDur(v.duration),
          sizeText: fmtBytes(v.size),
          created: v.created || v.modified || 0,
          modified: v.modified || 0,
          noteId: v.noteId || '',
          shareInclude: v.shareInclude !== false,
        })),
        recDir: {
          dir: recDirInfo.dir || '',
          shortName: recDirInfo.dir ? recDirInfo.dir.split('/').filter(Boolean).pop() || recDirInfo.dir : 'recordings',
          isCustomDir: !!recDirInfo.isCustomDir,
        },
        audios: audios.map((a) => ({
          id: a.id,
          name: a.name,
          displayName: a.displayName || a.name,
          path: a.path || '',
          url: a.url || '',
          txtPath: a.txtPath || '',
          duration: a.duration || 0,
          durText: fmtDur(a.duration),
          sizeText: fmtBytes(a.size),
          mode: a.mode || 'audio-only',
          hasVideo: !!a.hasVideo,
          videoId: a.videoId || '',
          noteId: a.noteId || '',
          shareInclude: a.shareInclude !== false,
          transcriptStatus: a.transcriptStatus || 'none',
          preview: a.preview || '',
          hasTranscript: !!a.hasTranscript,
        })),
        audioDir: {
          dir: audioDirInfo.dir || '',
          shortName: audioDirInfo.dir ? audioDirInfo.dir.split('/').filter(Boolean).pop() || audioDirInfo.dir : 'audios',
          isCustomDir: !!audioDirInfo.isCustomDir,
        },
        recState,
        recMode,
        activeAudioId,
      },
      shortcuts,
    };
  }
  function scheduleControllerSync() {
    if (!window.api?.pushControllerState) return;
    if (ctrlSyncTimer) return;
    ctrlSyncTimer = setTimeout(() => {
      ctrlSyncTimer = null;
      try { window.api.pushControllerState(getControllerState()); } catch {}
    }, 16);
  }
  async function handleControllerCommand(cmd) {
    if (!cmd || !cmd.type) return { ok: false };
    switch (cmd.type) {
      case 'tool:click': {
        const t = allBarTools().find((x) => x.id === cmd.id) || toolDef(cmd.id);
        if (t) activateToolbarItem(t);
        break;
      }
      case 'tool:reorder': {
        moveToolbarTool({ id: cmd.fromId, targetZone: cmd.targetZone || 'shortcut', targetId: cmd.toId });
        break;
      }
      case 'tool:move': {
        moveToolbarTool({ id: cmd.id, targetZone: cmd.targetZone || 'shortcut', targetId: cmd.targetId || '' });
        break;
      }
      case 'tool:add': addToolbarTool(cmd.id, cmd.zone || 'shortcut'); closeToolManager(); break;
      case 'tool:remove': removeToolbarTool(cmd.id); closeToolManager(); break;
      case 'tool:copyHl': duplicateToolbarTool('hl'); closeToolManager(); break;
      case 'tool:reset': resetToolbarTools(); closeToolManager(); break;
      case 'slotKey:set':
        if (cmd.resetAll) resetSlotKeys();
        else setSlotKey(cmd.index, cmd.code || '', cmd.label || '');
        break;
      case 'cfg:colorSlot': {
        const { kind, toolId, index, color } = cmd;
        const cfg = S.cfg[toolId];
        if (!cfg) break;
        if (color && S.slots[kind]) { S.slots[kind][index] = color; saveSlots(); }
        cfg.si = index;
        cfg.c = (S.slots[kind] && S.slots[kind][index]) || color || cfg.c;
        saveCfg();
        if (toolId === 'note' && S.editNote) {
          const n = noteById(S.editNote.id);
          if (n) { n.c = cfg.c; renderNotes(); }
        }
        if (toolId === 'sketch') {
          const s = selectedSketch();
          if (s) { const b = snap(); s.c = cfg.c; refreshStroke(s); relayout(); commit(b); }
        }
        if (toolId === 'laser') {
          Laser.syncColor();
        }
        renderTools();
        break;
      }
      case 'cfg:prop': {
        const { toolId, key, value } = cmd;
        const cfg = S.cfg[toolId];
        if (!cfg) break;
        cfg[key] = value;
        saveCfg();
        if (toolId === 'note' && S.editNote) {
          const n = noteById(S.editNote.id);
          if (n) { n.s = NOTE_SIZES[cfg.s]; n.f = cfg.f; C.ensureFont(cfg.f, 16, '批注').then(renderNotes); }
        }
        if (toolId === 'anno' && key === 'tsz' && S.editNote) {
          const n = noteById(S.editNote.id);
          if (n) { n.s = ANNO_TEXT_SIZES[value]; renderNotes(); }
        }
        if (toolId === 'sketch' && key === 'w') {
          const s = selectedSketch();
          if (s) { const b = snap(); s.w = sketchWidths[value]; Sketch.store(S.layout, s, sketchGeo(s)); refreshStroke(s); relayout(); commit(b); }
        }
        if (toolId === 'laser') {
          Laser.syncColor();
        }
        renderTools();
        break;
      }
      case 'hl:select': applyHlPreset(cmd.presetId, true, cmd.toolId || currentHlTool()); break;
      case 'hl:color': {
        const t = cmd.toolId || currentHlTool();
        const list = hlPresetList(t);
        const p = list.find((x) => x.id === cmd.presetId);
        if (p && cmd.color) {
          p.c = cmd.color;
          saveHlPresets(t);
          if (S.cfg[t].hp === p.id) applyHlPreset(p.id, true, t);
          else renderTools();
        }
        break;
      }
      case 'hl:reorder': {
        const t = cmd.toolId || currentHlTool();
        const list = hlPresetList(t);
        const from = list.findIndex((x) => x.id === cmd.fromId);
        const to = list.findIndex((x) => x.id === cmd.toId);
        if (from >= 0 && to >= 0 && from !== to) {
          const [m] = list.splice(from, 1);
          list.splice(from < to ? to - 1 : to, 0, m);
          saveHlPresets(t);
          renderTools();
        }
        break;
      }
      case 'mind:skin': window.MindSpace?.setSkin(cmd.skin); break;
      case 'mind:structure': window.MindSpace?.setStructure(cmd.structure); break;
      case 'mind:fit': window.MindSpace?.fitView(); break;
      case 'mind:zoom': window.MindSpace?.zoomBy(cmd.factor || 1.15); break;
      case 'mind:resetZoom': window.MindSpace?.resetZoom(); break;
      case 'mind:fold': window.MindSpace?.foldSelected(); break;
      case 'mind:bold': window.MindSpace?.toggleBold(); break;
      case 'mind:style': window.MindSpace?.setNodeStyle(cmd.patch || {}); break;
      case 'mind:insert': window.MindSpace?.insertAction(cmd.action); break;
      case 'mind:relation': window.MindSpace?.toggleRelationMode?.(); break;
      case 'mind:copyMd': window.MindSpace?.copyMarkdown(); break;
      case 'mind:pasteMd': window.MindSpace?.pasteMarkdown(); break;
      case 'mind:import': await importMindFiles(cmd.paths); break;
      case 'mind:exportPdf': exportPDF('mind-pdf'); break;
      case 'mind:exportMd': await exportMindMarkdown(); break;
      case 'mind:exportXmind': await exportMindXmind(); break;
      case 'mind:close': await openBoardSurface(); break;
      case 'board:close':
      case 'surface:home': await returnToHome(); break;
      case 'vp:tool':
        if (cmd.tool && cmd.tool !== 'hand' && Laser.isOverlay()) Laser.setOverlay(false);
      case 'vp:reorder':
      case 'vp:color':
      case 'vp:width':
      case 'vp:undo':
      case 'vp:clear':
      case 'vp:resetZoom':
      case 'vp:exitAnno':
        window.VideoPlayer?.handleCommand?.(cmd);
        break;
      case 'sidebar:tab':
        switchSidebarTab(cmd.tab);
        break;
      case 'sidebar:mindNew':
        await newMindDoc();
        break;
      case 'sidebar:mindOpen':
        if (cmd.id) await openMind(cmd.id);
        break;
      case 'sidebar:mindRename':
        if (cmd.id && cmd.title) {
          await renameMindDoc(cmd.id, cmd.title);
        }
        break;
      case 'sidebar:mindDelete':
        if (cmd.id) await deleteMindDoc(cmd.id);
        break;
      case 'sidebar:mindReveal':
        window.api?.mindReveal?.(cmd.id || undefined);
        break;
      case 'sidebar:mindOpenExternal':
        if (cmd.id && window.api?.mindOpenExternal) {
          const r = await window.api.mindOpenExternal(cmd.id);
          if (r && !r.ok && r.error) toast(r.error, 2600);
        }
        break;
      case 'sidebar:mindImport':
        await importMindFiles(cmd.paths);
        break;
      case 'sidebar:mindChooseDir':
        await chooseMindDir();
        break;
      case 'sidebar:mindResetDir':
        await resetMindDir();
        break;
      case 'sidebar:refreshMinds':
        await refreshMindList();
        break;
      case 'sidebar:refreshNotes':
        await refreshNotesList();
        break;
      case 'sidebar:noteChooseDir':
        await chooseNotesDir();
        break;
      case 'sidebar:noteResetDir':
        await resetNotesDir();
        break;
      case 'sidebar:noteReveal':
        window.api?.notesReveal?.(cmd.id || undefined);
        break;
      case 'sidebar:noteNew':
        await newNote();
        break;
      case 'sidebar:noteOpen':
        if (cmd.id && (!S.doc || S.doc.id !== cmd.id)) await openNote(cmd.id);
        break;
      case 'sidebar:noteRename':
        if (cmd.id && cmd.title) {
          const v = String(cmd.title).replace(/\s+/g, ' ').trim();
          const n = S.notes.find((x) => x.id === cmd.id);
          if (v && n && v !== n.title) {
            await renameNote(cmd.id, v);
            renderNoteList();
          }
        }
        break;
      case 'sidebar:noteDelete':
        if (cmd.id) {
          await Store.remove(cmd.id);
          S.notes = S.notes.filter((x) => x.id !== cmd.id);
          if (S.doc && S.doc.id === cmd.id) {
            if (S.notes.length) await openNote(S.notes[0].id, true); else await newNote();
          }
          renderNoteList();
        }
        break;
      case 'sidebar:videoOpen': {
        const v = videos.find((x) => x.id === cmd.id);
        if (v && window.VideoPlayer) {
          surfaceSwitchDepth++;
          try {
            await closeOtherSurfaces('player');
            window.VideoPlayer.openItem(v);
          } finally {
            surfaceSwitchDepth = Math.max(0, surfaceSwitchDepth - 1);
          }
        }
        break;
      }
      case 'sidebar:videoRename':
        if (cmd.id && cmd.name && window.api?.recRename) {
          const val = String(cmd.name).replace(/\s+/g, ' ').trim();
          if (val) {
            await window.api.recRename(cmd.id, val);
            await refreshVideoList();
          }
        }
        break;
      case 'sidebar:videoReveal':
        window.api?.recReveal?.(cmd.id || undefined);
        break;
      case 'sidebar:videoDelete':
        if (cmd.id && window.api?.recRemove) {
          await window.api.recRemove(cmd.id);
          videos = videos.filter((x) => x.id !== cmd.id);
          renderVideoList();
          if (window.api?.recLatest && window.VideoPlayer) {
            window.api.recLatest().then((latest) => window.VideoPlayer.warmCache(latest)).catch(() => {});
          }
        }
        break;
      case 'sidebar:videoChooseDir': {
        const res = await window.api?.recChooseDir?.();
        if (res && !res.canceled) {
          recDirInfo = { dir: res.dir, isCustomDir: !!res.isCustomDir };
          updateRecDirUI();
          await refreshVideoList();
        }
        break;
      }
      case 'sidebar:videoResetDir': {
        const res = await window.api?.recResetDir?.();
        if (res && res.dir) {
          recDirInfo = { dir: res.dir, isCustomDir: false };
          updateRecDirUI();
          await refreshVideoList();
        }
        break;
      }
      case 'sidebar:refreshVideos':
        await refreshVideoList();
        break;
      case 'sidebar:refreshAudios':
        await refreshAudioList();
        break;
      case 'sidebar:toggleRecord':
        await toggleRecord();
        break;
      case 'sidebar:seekVideo': {
        if (!cmd.videoId || !window.VideoPlayer) break;
        let v = videos.find((x) => x.id === cmd.videoId);
        if (!v) {
          await refreshVideoList();
          v = videos.find((x) => x.id === cmd.videoId);
        }
        if (v) {
          surfaceSwitchDepth++;
          try {
            await closeOtherSurfaces('player');
            window.VideoPlayer.openAndSeek(v, Number(cmd.seconds) || 0, cmd.autoPlay !== false);
          } finally {
            surfaceSwitchDepth = Math.max(0, surfaceSwitchDepth - 1);
          }
        }
        break;
      }
      case 'sidebar:audioRename':
        if (cmd.id && cmd.name && window.api?.audioRename) {
          const val = String(cmd.name).replace(/\s+/g, ' ').trim();
          if (val) {
            await window.api.audioRename(cmd.id, val);
            await refreshAudioList();
          }
        }
        break;
      case 'sidebar:audioReveal':
        window.api?.audioReveal?.(cmd.id || undefined);
        break;
      case 'sidebar:audioDelete':
        if (cmd.id && window.api?.audioRemove) {
          await window.api.audioRemove(cmd.id);
          await refreshAudioList();
        }
        break;
      case 'sidebar:audioChooseDir': {
        const res = await window.api?.audioChooseDir?.();
        if (res && !res.canceled) {
          audioDirInfo = { dir: res.dir, isCustomDir: !!res.isCustomDir };
          await refreshAudioList();
        }
        break;
      }
      case 'sidebar:audioResetDir': {
        const res = await window.api?.audioResetDir?.();
        if (res && res.dir) {
          audioDirInfo = { dir: res.dir, isCustomDir: false };
          await refreshAudioList();
        }
        break;
      }
      case 'action': doAction(cmd.action, cmd.arg); break;
      case 'setting:set': {
        const { key, value } = cmd;
        if (key === 'showCount') { S.showCount = !!value; Store.pref('showCount', S.showCount); renderChrome(); }
        else if (key === 'winRatio' && window.api?.winRatio) {
          cachedWinRatio = !!(await window.api.winRatio(!!value));
        } else if (key === 'margin' && C.MARGINS[value]) {
          S.settings.margin = value; saveSettings();
          if (S.doc.margin !== value) { const b = snap(); S.doc.margin = value; renderAll(); commit(b); }
        } else if (key in S.settings) {
          S.settings[key] = value; saveSettings();
          if (key === 'imageGap') {
            const b = snap();
            for (const im of S.doc.images) if (im.beforeId && !im.locked) im.gap = value;
            if (b !== snap()) { relayout(); commit(b); }
          }
        }
        scheduleControllerSync();
        break;
      }
      case 'setting:recChooseDir': {
        const res = await window.api?.recChooseDir?.();
        if (res && !res.canceled) {
          recDirInfo = { dir: res.dir, isCustomDir: !!res.isCustomDir };
          updateRecDirUI();
          if (sidebarTab === 'videos') refreshVideoList();
        }
        break;
      }
      case 'export:run': {
        if (cmd.format === 'mind-pdf') { exportPDF('mind-pdf'); break; }
        if (cmd.format === 'mind-md') { await exportMindMarkdown(); break; }
        if (cmd.format === 'mind-xmind') { await exportMindXmind(); break; }
        if (cmd.opts) {
          if (cmd.opts.format === 'png') {
            Object.assign(S.imageOpts, cmd.opts);
            S.exportOpts = S.imageOpts;
          } else {
            Object.assign(otherExport, cmd.opts);
            S.exportOpts = otherExport;
          }
          saveExportOpts();
        }
        exportPDF('dialog');
        break;
      }
      case 'key:set': {
        if (cmd.resetAll) { KEYS = {}; saveKeys(); }
        else if (cmd.id) {
          if (cmd.combo && RESERVED.has(cmd.combo)) return { ok: false, reserved: true };
          setKey(cmd.id, cmd.combo || '');
        }
        break;
      }
      case 'timer:action': {
        if (!window.Timer) break;
        if (cmd.action === 'toggleStart') window.Timer.toggleStart();
        else if (cmd.action === 'reset') window.Timer.reset();
        else if (cmd.action === 'toggleMode') window.Timer.toggleMode();
        else if (cmd.action === 'lap') window.Timer.lap();
        else if (cmd.action === 'copyLaps') doAction('timerCopyLaps');
        else if (cmd.action === 'edit') window.Timer.toggleEdit({ fromRemote: true });
        break;
      }
      case 'timer:key': {
        if (window.Timer?.isEditing?.()) {
          window.Timer.handleEditKey(cmd.key);
        }
        break;
      }
      case 'sidebar:externalState':
        externalSidebarOpen = !!cmd.open;
        if (externalSidebarOpen) {
          $('#sidebar')?.classList.remove('open');
          Store.pref('sidebar', false);
        }
        return { ok: true };
      case 'ui:escape':
        handleUniversalEscape();
        break;
      case 'state:request': break;
    }
    scheduleControllerSync();
    return { ok: true, state: getControllerState() };
  }
  if (window.api?.onControllerCmd) {
    window.api.onControllerCmd((cmd) => { handleControllerCommand(cmd); });
  }
  if (window.api?.onToast) {
    window.api.onToast((msg, ms) => toast(msg, ms));
  }

  /* ---------- 启动 ---------- */
  async function boot() {
    // 优先检测主进程/preload 是否已更新：若主进程仍是旧版本，立即整包重启，避免旧 preload 与新页面混跑导致假死
    try {
      const stale = window.api && window.api.isStale ? await window.api.isStale() : false;
      if (stale) { relaunchApp(); return; }
    } catch (err) {
      if (window.api && window.api.relaunch) { relaunchApp(); return; }
    }
    if (window.MindSpace) {
      window.MindSpace.init({
        getDoc: () => S.mindDoc,
        snap: snapMind,
        commit: commitMind,
        touch: touchMind,
        toast,
        importFiles: importMindFiles,
        onStateChange: () => { Laser.syncSurface(); scheduleControllerSync(); },
      });
    }
    if (window.VideoPlayer && window.VideoPlayer.onStateChange) {
      window.VideoPlayer.onStateChange(() => {
        if (!window.VideoPlayer.active()) handleSecondarySurfaceClosed();
        Laser.syncSurface();
        scheduleControllerSync();
      });
    }
    if (window.PdfPreview && window.PdfPreview.onStateChange) {
      window.PdfPreview.onStateChange((openFlag) => {
        if (!openFlag) handleSecondarySurfaceClosed();
        Laser.syncSurface();
        scheduleControllerSync();
      });
    }
    if (document.fonts && document.fonts.load) {
      try { await Promise.all(['sans', 'serif', 'kai', 'smiley', 'qingsong'].map((f) => C.ensureFont(f, 16, '字'))); } catch (e) { /* 忽略 */ }
    }
    if (Store.pref('sidebar')) $('#sidebar').classList.add('open');
    await refreshFonts();
    const savedTool = Store.pref('tool');
    setTool(savedTool==='sketch' || allBarTools().some(t=>t.id===savedTool) ? savedTool : firstUsableTool().id, { keepSurface: true });
    if (window.api?.notesGetDir) {
      try {
        const nd = await window.api.notesGetDir();
        if (nd && nd.dir) notesDirInfo = nd;
      } catch { /* 忽略 */ }
    }
    if (window.api?.mindGetDir) {
      try {
        const md = await window.api.mindGetDir();
        if (md && md.dir) mindDirInfo = md;
      } catch { /* 忽略 */ }
    }
    updateNotesDirUI();
    updateMindDirUI();
    S.notes = await Store.list();
    const last = Store.pref('lastNote');
    if (last && S.notes.find((n) => n.id === last)) await openNote(last, true);
    else if (S.notes.length) await openNote(S.notes[0].id, true);
    else await newNote();

    // 加载独立思维导图 (.xmind) 列表；若目录为空且老笔记含实质导图，无损提取为首份 .xmind
    S.minds = await Store.mindList();
    const lastMind = Store.pref('lastMind');
    let mindLoaded = false;
    if (lastMind && S.minds.find((m) => m.id === lastMind)) {
      mindLoaded = await openMind(lastMind, { skipSave: true, staySurface: true });
    }
    if (!mindLoaded && S.minds.length) {
      mindLoaded = await openMind(S.minds[0].id, { skipSave: true, staySurface: true });
    }
    if (!mindLoaded) {
      const legacyMind = S.doc && C.hasFullMindContent(S.doc.mindMap) ? S.doc.mindMap : null;
      await newMindDoc({
        initialMindMap: legacyMind,
        customTitle: legacyMind && S.doc?.title ? S.doc.title : '',
        staySurface: true,
      });
    }
    renderMindList();

    if (Store.pref('zen')) setZen(false);
    restoreView();
    // 默认主界面为思维导图（上课白板作为批改二级界面）
    boardMode = false;
    if (window.MindSpace && !window.MindSpace.isActive()) window.MindSpace.open();
    const pw = Store.pref('pendingWin');
    if (pw && window.api && window.api.setWinSize) { Store.pref('pendingWin', null); try { await window.api.setWinSize(pw[0], pw[1]); } catch (err) { /* 忽略 */ } }
    renderNoteList();
    if (window.api && window.api.recStatus) {
      window.api.recStatus().then((st) => {
        if (!st) return;
        recState = st.state || 'idle';
        recMode = st.mode || '';
        recDirInfo = { dir: st.dir || '', isCustomDir: !!st.isCustomDir };
        audioDirInfo = { dir: st.audioDir || '', isCustomDir: !!st.isCustomAudioDir };
        syncRecIndicator();
        updateRecDirUI();
        refreshVideoList();
        refreshAudioList();
        scheduleControllerSync();
        if (st.latest && window.VideoPlayer) window.VideoPlayer.warmCache(st.latest);
      }).catch(() => {});
    }
    if (window.IncognitoBrowser) {
      window.IncognitoBrowser.init({
        onStateChange: (openFlag) => {
          if (!openFlag) handleSecondarySurfaceClosed();
          Laser.syncSurface();
          scheduleControllerSync();
        },
      });
    }
    scheduleControllerSync();
  }
  document.addEventListener('notepro-exam-change', (ev) => {
    if (ev?.detail?.open) {
      boardMode = false;
      if (window.MindSpace?.isActive?.()) window.MindSpace.close();
    } else {
      handleSecondarySurfaceClosed();
    }
    Laser.syncSurface();
    scheduleControllerSync();
  });
  document.addEventListener('notepro-timer-change', () => { scheduleControllerSync(); });
  window.App = { S, Laser, toggleLaser: toggleLaserAction, toggleExam: toggleExamAction, toggleBoard: toggleMindSpaceAction, returnToHome, openBoard: openBoardSurface, isBoardActive, handleLaserKeydown, handleSurfaceKeydown, insertMind, activateMind, mindAction, insertImage, insertPdfFiles, selectImage, imgAction, setZen, setTool, pasteAsBlock, createBlockAt, lockBlock, relayout, renderAll, undo, redo, exportPDF, saveNow, saveMindNow, newMindDoc, openMind, importMindFiles, exportMindMarkdown, exportMindXmind, doAction, matchSidebarShortcut, handleEscape: handleUniversalEscape, getControllerState, handleControllerCommand };
  boot();
})();
