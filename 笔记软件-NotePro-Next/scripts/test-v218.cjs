// 2.18 隔离测试：全屏类 XMind 导图空间、竖版矢量导图 PDF 导出、分享 2 PDF+1 Word、独立控制器通信桥与全局 Control+V 检测
const { app, BrowserWindow, globalShortcut, ipcMain } = require('electron');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const http = require('node:http');

const root = path.resolve(__dirname, '..');
const profile = path.join(root, 'work/v218-test');
fs.rmSync(profile, { recursive: true, force: true });
fs.mkdirSync(profile, { recursive: true });
app.setPath('userData', profile);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  // 1) 验证全局快捷键 Control+V 在 macOS 上可注册且无冲突
  const regOk = globalShortcut.register('Control+V', () => {});
  assert.equal(regOk, true, 'globalShortcut Control+V should register without conflict');
  globalShortcut.unregister('Control+V');
  console.log('PASS globalShortcut Control+V available (no conflict)');

  // 2) 测试 share-files.js 打包 2 PDF + 1 Word（统一命名：笔记/XMind 年月日 时_分_秒 + video YYYY-MM-DD HH_MM_SS）
  const { saveShareFiles } = require(path.join(root, 'share-files.js'));
  const shareDir = path.join(profile, 'share-out');
  fs.mkdirSync(shareDir, { recursive: true });
  const fakeDoc = {
    title: '笔记 2026年12月23日 20.19',
    items: [{ id: 't1', type: 'text', text: '这是一段示范逐字稿正文内容。', font: 'sans', size: 16 }],
  };
  const boardTarget = path.join(shareDir, '笔记 2026年12月23日 20_19_05.pdf');
  const mindTarget = path.join(shareDir, 'XMind 2026年12月23日 20_19_05.pdf');
  const files1 = saveShareFiles(boardTarget, Buffer.from('%PDF-1.4 note'), fakeDoc, Buffer.from('%PDF-1.4 mind'), mindTarget);
  assert.equal(files1.length, 3, 'should output note pdf + word + mind pdf');
  assert.ok(files1[0].endsWith('笔记 2026年12月23日 20_19_05.pdf'));
  assert.ok(files1[1].endsWith('笔记 2026年12月23日 20_19_05.docx'));
  assert.ok(files1[2].endsWith('XMind 2026年12月23日 20_19_05.pdf'));
  const files2 = saveShareFiles(boardTarget, Buffer.from('%PDF-1.4 note2'), fakeDoc, Buffer.from('%PDF-1.4 mind2'), mindTarget);
  assert.ok(files2[0].endsWith('笔记 2026年12月23日 20_19_05 (2).pdf'));
  assert.ok(files2[2].endsWith('XMind 2026年12月23日 20_19_05 (2).pdf'), 'second share should increment suffix independently');
  console.log('PASS share-files 2 PDF + 1 Word & collision numbering');

  // 2b) 测试腾讯会议录制完整分享信息提取与格式化（保留 录制/日期/录制文件 三行完整信息防复制错场次）
  const { formatMeetingShareText, extractRowMetaFromCells, extractPureMeetingUrl } = require(path.join(root, 'src/recorder/meeting-link.js'));
  const rawFull = '录制: 777的快速会议\n日期: 2026-12-23 17:42:10\n录制文件：https://meeting.tencent.com/crm/2p7vAQpgd0';
  assert.equal(formatMeetingShareText(rawFull), rawFull, 'preserves full 3-line Tencent Meeting share format verbatim');
  assert.equal(extractPureMeetingUrl(rawFull), 'https://meeting.tencent.com/crm/2p7vAQpgd0');
  const parsedMeta = extractRowMetaFromCells(['777的快速会议\n会议号：123 456 789', '2026/12/23 17:42:10', '00:35:10', '128.4 MB']);
  assert.deepEqual(parsedMeta, { title: '777的快速会议', date: '2026-12-23 17:42:10' }, 'extracts title and normalized date from table cells');
  assert.equal(
    formatMeetingShareText('https://meeting.tencent.com/crm/2p7vAQpgba', parsedMeta),
    '录制: 777的快速会议\n日期: 2026-12-23 17:42:10\n录制文件：https://meeting.tencent.com/crm/2p7vAQpgba',
    'builds full 3-line info from pure URL + table row metadata'
  );
  const withPass = formatMeetingShareText(rawFull + '\n访问密码：8899');
  assert.equal(withPass, rawFull + '\n访问密码：8899', 'preserves password line if present');
  console.log('PASS meeting-link full 3-line info extraction & table fallback');

  // 3) 启动真实主窗口 + 控制器通信桥验证
  let win = null;
  const bridge = require(path.join(root, 'src/controller/bridge.js')).createBridge({ app, ipcMain }, () => win, root);
  const bInfo = await bridge.start();
  assert.ok(bInfo.port > 0 && bInfo.token.length >= 32, 'controller bridge started on 127.0.0.1');

  win = new BrowserWindow({
    show: false,
    width: 1200,
    height: 820,
    webPreferences: {
      preload: path.join(root, 'preload.js'),
      partition: 'v218-test',
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });
  const errors = [];
  win.webContents.on('console-message', (_, level, msg, line, src) => {
    if (level >= 3) { errors.push(`${msg} (${src}:${line})`); console.error(msg, src, line); }
  });

  // 最小模拟 IPC 防止未注册 handler 报错
  const noopHandlers = [
    ['notes:list', () => []],
    ['notes:load', () => null],
    ['notes:save', () => true],
    ['notes:remove', () => true],
    ['fonts:list', () => []],
    ['scenes:list', () => []],
    ['pdf:list', () => []],
    ['rec:list', () => ([{
      id: 'video 2026-12-23 20_00_00.mp4',
      name: 'video 2026-12-23 20_00_00',
      displayName: 'video 2026-12-23 20_00_00',
      path: '/tmp/video-1.mp4',
      url: 'file:///tmp/video-1.mp4',
      thumbUrl: 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIzMjAiIGhlaWdodD0iMTgwIj48cmVjdCB3aWR0aD0iMzIwIiBoZWlnaHQ9IjE4MCIgZmlsbD0iIzI1NDFkOSIvPjwvc3ZnPg==',
      duration: 95,
      size: 1024 * 1024 * 3.2,
    }, {
      id: 'video 2026-12-23 20_05_00.mp4',
      name: 'video 2026-12-23 20_05_00',
      displayName: 'video 2026-12-23 20_05_00',
      path: '/tmp/video-2.mp4',
      url: 'file:///tmp/video-2.mp4',
      thumbUrl: 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIzMjAiIGhlaWdodD0iMTgwIj48cmVjdCB3aWR0aD0iMzIwIiBoZWlnaHQ9IjE4MCIgZmlsbD0iIzRlN2ExZSIvPjwvc3ZnPg==',
      duration: 62,
      size: 1024 * 1024 * 2.1,
    }])],
    ['rec:getDir', () => ({ dir: profile, isCustomDir: false })],
    ['rec:poster', () => ''],
    ['rec:thumb', () => ''],
    ['ctrl:toggleSidebar', () => ({ ok: false, external: false })],
    ['win:ratio', () => false],
    ['app:stale', () => false],
    ['rec:status', () => ({ state: 'idle', dir: profile, isCustomDir: false })],
  ];
  for (const [ch, fn] of noopHandlers) {
    try { ipcMain.handle(ch, fn); } catch {}
  }

  await win.loadFile(path.join(root, 'src/index.html'));
  const run = (code) => win.webContents.executeJavaScript(code);
  for (let i = 0; i < 120; i++) {
    if (await run('!!window.App?.S.doc && !!window.MindSpace')) break;
    await sleep(50);
  }

  // 主窗口界面洁净度：无中间 #toolpill，无右上角 #btn-more，无左上角 #btn-sidebar（终极纯净画布）
  const uiCheck = await run(`({
    hasToolpill: !!document.querySelector('#toolpill'),
    hasSidebarBtn: !!document.querySelector('#btn-sidebar'),
    hasMoreBtn: !!document.querySelector('#btn-more'),
  })`);
  assert.equal(uiCheck.hasToolpill, false, 'main window should not render inline #toolpill');
  assert.equal(uiCheck.hasSidebarBtn, false, 'main window top-left sidebar button hidden/removed');
  assert.equal(uiCheck.hasMoreBtn, false, 'main window top-right three-dots button removed');
  console.log('PASS main window completely clean (zero floating buttons on canvas)');

  // 检查工具栏状态：20 个自定义快捷槽位（默认未编辑键位全为空）、18 个未封存常规工具自动上栏（后留 2 个空槽），无 action-meeting-link，sketch 与 action-inline-mind 仍封存在隐藏区，toggleMindSpace 默认 Mod+`，pasteMeetingLink 默认 Ctrl+V
  const st0 = await run('App.getControllerState()');
  assert.equal(st0.keySlots.length, 20, '20 custom key slots');
  assert.equal(st0.keySlots.every((k) => k === ''), true, 'all unedited slot keys default to empty');
  assert.equal(st0.tools.length, 19, 'all 19 non-archived regular tools auto-placed into 20 slots');
  assert.ok(!st0.tools.some((t) => t.id === 'action-meeting-link'), 'action-meeting-link removed');
  assert.ok(!st0.hiddenTools.some((t) => t.id === 'action-meeting-link'), 'action-meeting-link not in hidden');
  assert.ok(!st0.tools.some((t) => t.id === 'sketch' || t.id === 'action-inline-mind' || t.id === 'hl2'), 'archived tools & hl2 not auto-filled');
  assert.ok(st0.hiddenTools.some((t) => t.id === 'sketch'), 'sketch archived in hidden');
  assert.ok(st0.hiddenTools.some((t) => t.id === 'action-inline-mind'), 'inline mind archived in hidden');
  assert.ok(st0.tools.some((t) => t.id === 'action-mind-space'), 'mind space auto-placed on toolbar');
  assert.ok(st0.tools.some((t) => t.id === 'action-sidebar'), 'sidebar auto-placed on toolbar');
  assert.ok(Array.isArray(st0.sidebar?.notes), 'controller state includes external sidebar notes snapshot');
  const scMind = st0.shortcuts.find((s) => s.id === 'toggleMindSpace');
  const scLink = st0.shortcuts.find((s) => s.id === 'pasteMeetingLink');
  const scSidebar = st0.shortcuts.find((s) => s.id === 'toggleSidebar');
  assert.equal(scMind.combo, 'Mod+`');
  assert.equal(scLink.combo, 'Ctrl+V');
  assert.equal(scLink.labelText, '⌃V');
  assert.equal(scSidebar.combo, 'Alt+Mod+S');
  console.log('PASS toolbar 20 slots, auto-filled regular tools, archived tools kept hidden, shortcuts (⌘` & ⌃V)');

  // 4) 全屏类 XMind 导图空间交互测试
  await run('App.doAction("toggleMindSpace")');
  await sleep(60);
  assert.equal(await run('MindSpace.isActive()'), true, 'mind space opened');
  assert.equal(await run('MindSpace.getState().selCount'), 0, 'opening mind space selects no node by default');
  assert.equal(await run('MindSpace.getState().skin'), 'vital', 'default blue/black vital skin');
  assert.equal(await run('MindSpace.getState().structure'), 'right', 'default right logic structure');

  // 切回板书再切回导图，仍然不选中任何节点
  await run('App.doAction("toggleMindSpace")');
  assert.equal(await run('MindSpace.isActive()'), false);
  await run('App.doAction("toggleMindSpace")');
  assert.equal(await run('MindSpace.getState().selCount'), 0, 're-entering mind space still selects no node');

  // 粘贴 Markdown 框架（含长文本自动折行 + 短节点紧贴字宽、取消同级主题对齐）
  const md = `# 1
## 1
- 细分主题 1
- 1
  - 细分主题 3
  - 细分主题 1
## 分支主题 2
- 看问法：问啥答啥，特殊问法注意，到底问了几个问题，避免漏答跑题，同时注意紧扣题干关键词层层展开不要泛泛而谈`;
  await run(`(()=>{
    const dt = new DataTransfer();
    dt.setData('text/plain', ${JSON.stringify(md)});
    document.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt }));
  })()`);
  await sleep(60);
  const ms1 = await run('MindSpace.getState()');
  assert.equal(ms1.hasContent, true);
  assert.ok(ms1.nodeCount >= 7, 'markdown parsed into full mind tree');

  // 验证短节点紧贴字宽且取消同级主题对齐（分支“1”的子节点 x 明显小于更宽分支“分支主题 2”的子节点 x）
  const alignCheck = await run(`(()=>{
    const m = Core.layoutFullMind(App.S.doc.mindMap);
    const rootB = m.boxes.find(b => b.level === 0);
    const shortL1 = m.boxes.find(b => b.level === 1 && b.text === '1');
    const longL1 = m.boxes.find(b => b.level === 1 && b.text === '分支主题 2');
    const shortL2 = m.boxes.find(b => b.parentId === shortL1.id);
    const longL2 = m.boxes.find(b => b.parentId === longL1.id);
    return { rootW: rootB.w, shortW: shortL1.w, longW: longL1.w, shortChildX: shortL2.x, longChildX: longL2.x };
  })()`);
  assert.ok(alignCheck.rootW < 60, 'single-char root fits tightly: ' + alignCheck.rootW);
  assert.ok(alignCheck.shortW < alignCheck.longW - 30, 'short branch is much narrower than long branch');
  assert.ok(alignCheck.shortChildX < alignCheck.longChildX - 30, 'sibling alignment disabled: children follow own parent width');

  // 测试 Cmd+Enter 插入上级主题、折叠、切左右思维导图结构、撤销
  await run(`(()=>{
    const firstBranch = App.S.doc.mindMap.root.children[0].id;
    document.querySelector('.fmn[data-nid="'+firstBranch+'"]').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }));
    window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0 }));
    MindSpace.insertAction('parent');
    MindSpace.finishEdit();
  })()`);
  const afterParentCount = await run('MindSpace.getState().nodeCount');
  assert.equal(afterParentCount, ms1.nodeCount + 1, 'Cmd+Enter parent insert works');

  await run('MindSpace.setStructure("balanced")');
  assert.equal(await run('MindSpace.getState().structure'), 'balanced');
  await run('MindSpace.setStructure("right")');

  // 测试长文本自动折行（至少折成 2 行）+ lv2 小主题默认最大宽度精确校准为 298px（21 个汉字单行，22 字折行）
  const wrappedCheck = await run(`(()=>{
    const m = Core.layoutFullMind(App.S.doc.mindMap);
    const lv2Box = m.boxes.find((b) => b.level >= 2);
    const probe = Core.layoutFullMind({
      skin: 'vital',
      structure: 'right',
      root: {
        id: 'r',
        text: '根',
        children: [{
          id: 'b1',
          text: '一级',
          children: [
            { id: 'c21', text: '这是一段用于测试思维导图单行显示最大宽度的', children: [] },
            { id: 'c22', text: '这是一段用于测试思维导图单行显示最大宽度的字', children: [] },
          ],
        }],
      },
    });
    return {
      maxLines: Math.max(...m.boxes.map((b) => b.lines.length)),
      lv2EffMaxW: lv2Box ? lv2Box.effMaxW : 0,
      lines21: probe.boxes.find((b) => b.id === 'c21').lines.length,
      lines22: probe.boxes.find((b) => b.id === 'c22').lines.length,
    };
  })()`);
  assert.ok(wrappedCheck.maxLines >= 2, 'long subtopic text auto-wraps cleanly');
  assert.equal(wrappedCheck.lv2EffMaxW, 298, 'lv2 subtopic maxW calibrated to 298px (21 Chinese chars)');
  assert.equal(wrappedCheck.lines21, 1, 'exact 21-char target string stays on 1 line');
  assert.equal(wrappedCheck.lines22, 2, '22-char string wraps onto line 2');

  // 测试所有主题均可扩大/缩小宽度，且始终按文字自适应（不撑出多余空框、遵循取消同级对齐、支持最小默认宽度与双击还原）
  const resizeNodeCheck = await run(`(()=>{
    const m0 = Core.layoutFullMind(App.S.doc.mindMap);
    const longBox = m0.boxes.find((b) => b.lines.length >= 2);
    const shortBox = m0.boxes.find((b) => b.level === 0);
    const nid = longBox.id;
    const nodeEl = document.querySelector('.fmn[data-nid="'+nid+'"]');
    nodeEl.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }));
    window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0 }));
    const rzR = document.querySelector('.fm-rz-r[data-rz-nid="'+nid+'"]');
    const beforeW = longBox.w;
    const beforeLines = longBox.lines.length;
    const r = rzR.getBoundingClientRect();
    // 往右拉大：长文本折行减少、实际宽度随文字展开；继续拉超文字总宽也不产生多余空框
    rzR.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: r.left + 2, clientY: r.top + 4, pointerId: 1 }));
    window.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, button: 0, clientX: r.left + 600, clientY: r.top + 4, pointerId: 1 }));
    window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0, clientX: r.left + 600, clientY: r.top + 4, pointerId: 1 }));
    const m1 = Core.layoutFullMind(App.S.doc.mindMap);
    const widerBox = m1.boxes.find((b) => b.id === nid);
    // 往左缩窄：折成更多行，支持缩到最小默认宽度附近
    const rzR2 = document.querySelector('.fm-rz-r[data-rz-nid="'+nid+'"]');
    const r2 = rzR2.getBoundingClientRect();
    rzR2.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: r2.left + 2, clientY: r2.top + 4, pointerId: 2 }));
    window.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, button: 0, clientX: r2.left - 520, clientY: r2.top + 4, pointerId: 2 }));
    window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0, clientX: r2.left - 520, clientY: r2.top + 4, pointerId: 2 }));
    const m2 = Core.layoutFullMind(App.S.doc.mindMap);
    const narrowerBox = m2.boxes.find((b) => b.id === nid);
    // 验证短文字节点即便设置了很大 maxW，盒子依然紧贴文字自身宽度不撑空框
    const origShortW = shortBox.w;
    App.S.doc.mindMap.root.maxW = 600;
    const shortWithBigMaxW = Core.layoutFullMind(App.S.doc.mindMap).boxes[0].w;
    delete App.S.doc.mindMap.root.maxW;
    // 双击还原自动宽度
    const rzR3 = document.querySelector('.fm-rz-r[data-rz-nid="'+nid+'"]');
    rzR3.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    const restoredMaxW = Core.layoutFullMind(App.S.doc.mindMap).boxes.find((b) => b.id === nid).customW;
    // 切回选中中心主题供后续测试
    const rootEl = document.querySelector('.fmn[data-nid="'+App.S.doc.mindMap.root.id+'"]');
    rootEl.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }));
    window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0 }));
    return {
      hasHandle: !!rzR,
      beforeW,
      beforeLines,
      widerW: widerBox.w,
      widerLines: widerBox.lines.length,
      narrowerW: narrowerBox.w,
      narrowerLines: narrowerBox.lines.length,
      origShortW,
      shortWithBigMaxW,
      restoredMaxW,
    };
  })()`);
  assert.equal(resizeNodeCheck.hasHandle, true, 'selected topic shows resize handle');
  assert.ok(resizeNodeCheck.widerW > resizeNodeCheck.beforeW + 40, 'expanding multi-line topic widens box to fit text');
  assert.equal(resizeNodeCheck.widerLines, 1, 'expanding unfolds text onto single line');
  assert.ok(resizeNodeCheck.narrowerW < resizeNodeCheck.beforeW - 80, 'shrinking narrows topic down toward minimum default width');
  assert.ok(resizeNodeCheck.narrowerLines > resizeNodeCheck.beforeLines, 'shrinking wraps text into more lines');
  assert.equal(resizeNodeCheck.shortWithBigMaxW, resizeNodeCheck.origShortW, 'short text stays tight to text width even with large maxW (no empty box)');
  assert.equal(resizeNodeCheck.restoredMaxW, 0, 'double-clicking handle restores default auto width');

  // 测试最右侧 lv2 叶子小主题打字不掉到第二行（编辑态单行高度与结束后完全一致，且 21 字保持单行）
  const singleLineEditCheck = await run(`(()=>{
    MindSpace.insertAction('child'); // lv1
    MindSpace.finishEdit();
    MindSpace.insertAction('child'); // lv2 叶子小主题
    const editingEl = document.querySelector('.fmn.editing');
    editingEl.textContent = '这是一段用于测试思维导图单行显示最大宽度的';
    editingEl.dispatchEvent(new Event('input', { bubbles: true }));
    const editingH = Math.round(editingEl.getBoundingClientRect().height);
    const nid = editingEl.dataset.nid;
    MindSpace.finishEdit();
    const afterEl = document.querySelector('.fmn[data-nid="'+nid+'"]');
    const afterH = Math.round(afterEl.getBoundingClientRect().height);
    const linesCount = Core.layoutFullMind(App.S.doc.mindMap).boxes.find((b) => b.id === nid).lines.length;
    return { editingH, afterH, linesCount };
  })()`);
  assert.equal(singleLineEditCheck.linesCount, 1, '21-char subtopic fits on 1 line with calibrated 298px width');
  assert.ok(Math.abs(singleLineEditCheck.editingH - singleLineEditCheck.afterH) <= 2, `editing height (${singleLineEditCheck.editingH}) matches final height (${singleLineEditCheck.afterH}) without dropping to line 2`);
  console.log('PASS full-screen XMind space: paste, 1.5x subtopic width, all-topic resize, single-line edit stability');

  // 5) 测试控制器 HTTP+SSE 本地桥双向同步
  const postCmd = (cmd) => new Promise((resolve, reject) => {
    const body = JSON.stringify(cmd);
    const req = http.request({
      hostname: '127.0.0.1',
      port: bInfo.port,
      path: '/cmd',
      method: 'POST',
      headers: { 'x-np-token': bInfo.token, 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
    }, (res) => {
      let s = '';
      res.on('data', (c) => { s += c; });
      res.on('end', () => resolve(JSON.parse(s)));
    });
    req.on('error', reject);
    req.write(body);
    req.end();
  });
  const cmdRes = await postCmd({ type: 'mind:skin', skin: 'classic' });
  assert.equal(cmdRes.ok, true);
  await sleep(80);
  assert.equal(await run('MindSpace.getState().skin'), 'classic', 'controller command updated main window skin');
  await postCmd({ type: 'mind:skin', skin: 'vital' });
  await sleep(60);
  assert.equal(await run('MindSpace.getState().skin'), 'vital');
  const raiseRes = await postCmd({ type: 'raise:main' });
  assert.equal(raiseRes.ok, true, 'raise:main window-sync bridge command succeeds');
  console.log('PASS controller HTTP bridge realtime command & window-layer sync');

  // 测试 Dock 风格 3 个无快捷键固定槽位：先移回待选再添加到固定槽、固定区调序、跨区移入快捷栏并验证持久化
  await postCmd({ type: 'tool:remove', id: 'action-sidebar' });
  await postCmd({ type: 'tool:remove', id: 'action-pdf' });
  await postCmd({ type: 'tool:add', id: 'action-sidebar', zone: 'fixed' });
  await postCmd({ type: 'tool:add', id: 'action-pdf', zone: 'fixed' });
  await postCmd({ type: 'tool:move', id: 'action-pdf', targetZone: 'fixed', targetId: 'action-sidebar' });
  await sleep(60);
  const fixedState1 = await run('({ st: App.getControllerState(), saved: Store.pref("fixedToolOrderV1") })');
  assert.equal(fixedState1.st.fixedSlots, 3, '3 fixed slots configured');
  assert.deepEqual(fixedState1.st.fixedTools.map((t) => t.id), ['action-pdf', 'action-sidebar'], 'fixed tools reorder works');
  assert.deepEqual(fixedState1.saved, ['action-pdf', 'action-sidebar'], 'fixed tools persisted');
  assert.equal(fixedState1.st.fixedTools[0].kbd, '', 'fixed tool has no shortcut badge');
  // 跨区移回快捷栏再移回待选
  await postCmd({ type: 'tool:move', id: 'action-pdf', targetZone: 'shortcut' });
  await sleep(40);
  const fixedState2 = await run('App.getControllerState()');
  assert.ok(fixedState2.tools.some((t) => t.id === 'action-pdf'), 'fixed tool moved into shortcut bar');
  assert.ok(!fixedState2.fixedTools.some((t) => t.id === 'action-pdf'), 'removed from fixed bar after cross-zone move');
  await postCmd({ type: 'tool:remove', id: 'action-pdf' });
  await sleep(40);

  // 测试自定义槽位字符裸键（如 QWER / WASD）：将第 3 个槽位（note）改为 Q，验证持久化并在主窗口按 Q 键直接切换工具；再测试第 15 槽位自定义按键
  await run('App.doAction("toggleMindSpace")'); // 回到板书测试裸键切工具
  await sleep(40);
  await postCmd({ type: 'slotKey:set', index: 2, code: 'KeyQ', label: 'Q' });
  await postCmd({ type: 'slotKey:set', index: 14, code: 'KeyG', label: 'G' });
  await sleep(50);
  const slotKeyCheck = await run(`(()=>{
    const saved = Store.pref('toolSlotKeysV1');
    App.setTool('pen1');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'q', code: 'KeyQ', bubbles: true, cancelable: true }));
    return { savedLen: saved && saved.length, saved2: saved && saved[2], saved14: saved && saved[14], activeTool: App.S.tool };
  })()`);
  assert.equal(slotKeyCheck.savedLen, 20, '20 custom slot keys persisted');
  assert.deepEqual(slotKeyCheck.saved2, ['KeyQ', 'Q'], 'custom Q slot key persisted');
  assert.deepEqual(slotKeyCheck.saved14, ['KeyG', 'G'], 'custom key on expanded slot 15 persisted');
  assert.equal(slotKeyCheck.activeTool, 'note', 'pressing custom Q switches directly to slot 2 tool');
  await postCmd({ type: 'slotKey:set', resetAll: true });
  await sleep(40);
  const afterClearAll = await run('Store.pref("toolSlotKeysV1")');
  assert.equal(afterClearAll.length, 20, 'reset keeps 20 slots');
  assert.equal(afterClearAll.every(([c, l]) => c === '' && l === ''), true, 'clear all resets all 20 slot keys to empty');
  await run('App.doAction("toggleMindSpace")'); // 恢复进入导图供后续控制器导图条测试
  await sleep(40);
  console.log('PASS Dock-style 3 fixed slots & 20 custom QWER/WASD slot keys');

  // 5a) 模拟 2.26 -> 2.27 升级迁移：保留用户已编辑的 QWERASDFZXC，清空旧默认 - / +，新增 7 槽为空，自动补入待分配常规工具且不动固定槽与封存工具
  const migWin = new BrowserWindow({
    show: false,
    width: 1000,
    height: 700,
    webPreferences: {
      preload: path.join(root, 'preload.js'),
      partition: 'v227-mig-test',
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  await migWin.loadURL('data:text/html,<!doctype html><meta charset="utf-8">');
  await migWin.loadFile(path.join(root, 'src/export.html'));
  await migWin.webContents.executeJavaScript(`(() => {
    localStorage.clear();
    const legacy13Keys = [
      ['KeyQ', 'Q'], ['KeyW', 'W'], ['KeyE', 'E'], ['KeyR', 'R'],
      ['KeyA', 'A'], ['KeyS', 'S'], ['KeyD', 'D'], ['KeyF', 'F'],
      ['KeyZ', 'Z'], ['KeyX', 'X'], ['KeyC', 'C'],
      ['Minus', '-'], ['Equal', '+'],
    ];
    localStorage.setItem('bjpref:toolSlotKeysV1', JSON.stringify(legacy13Keys));
    localStorage.setItem('bjpref:toolOrderV1', JSON.stringify(['pen1', 'exam', 'note', 'hl', 'laser', 'hand', 'eraser', 'anno']));
    localStorage.setItem('bjpref:fixedToolOrderV1', JSON.stringify(['action-pdf']));
    localStorage.setItem('bjpref:hideTextToolV1', '1');
    localStorage.setItem('bjpref:toolbarMergeV218', '1');
  })()`);
  await migWin.loadFile(path.join(root, 'src/index.html'));
  for (let i = 0; i < 120; i++) {
    if (await migWin.webContents.executeJavaScript('!!window.App?.S.doc')) break;
    await sleep(50);
  }
  const migCheck = await migWin.webContents.executeJavaScript(`({
    st: App.getControllerState(),
    savedKeys: Store.pref('toolSlotKeysV1'),
  })`);
  assert.equal(migCheck.st.keySlots.length, 20, 'migrated to 20 shortcut slots');
  assert.deepEqual(migCheck.st.keySlots.slice(0, 11), ['Q', 'W', 'E', 'R', 'A', 'S', 'D', 'F', 'Z', 'X', 'C'], 'preserved user QWERASDFZXC keys');
  assert.deepEqual(migCheck.st.keySlots.slice(11), ['', '', '', '', '', '', '', '', ''], 'cleared unedited legacy -/+ keys and left new slots 14-20 empty');
  assert.deepEqual(migCheck.st.fixedTools.map((t) => t.id), ['action-pdf'], 'kept existing fixed tool untouched');
  assert.equal(migCheck.st.tools.length, 18, 'auto-filled remaining 18 regular tools into shortcut bar (19 total minus 1 in fixed)');
  assert.deepEqual(migCheck.st.tools.slice(0, 8).map((t) => t.id), ['pen1', 'exam', 'note', 'hl', 'laser', 'hand', 'eraser', 'anno'], 'kept original shortcut tool order first');
  assert.ok(!migCheck.st.tools.some((t) => t.id === 'sketch' || t.id === 'action-inline-mind' || t.id === 'hl2'), 'excluded archived tools & hl2 during migration auto-fill');
  assert.equal(migCheck.st.hiddenTools.length, 3, 'only sketch, action-inline-mind, hl2 remain in hidden warehouse');
  migWin.destroy();
  console.log('PASS 2.26 -> 2.27 migration (preserve QWERASDFZXC, clear unedited legacy keys, auto-fill regular tools to 20 slots)');

  // 5b) 独立控制器前端窗口实机渲染与交互测试（验证 20 快捷槽 + 竖线 + 3 固定槽 + 调整 + 三点 + 导图属性栏）
  const ctrlWin = new BrowserWindow({
    show: false,
    width: 590,
    height: 160,
    webPreferences: {
      preload: path.join(root, 'controller/preload.js'),
      partition: 'v218-ctrl-test',
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  const ctrlErrors = [];
  ctrlWin.webContents.on('console-message', (_, level, msg, line, src) => {
    if (level >= 3) { ctrlErrors.push(`${msg} (${src}:${line})`); console.error('[ctrl]', msg, src, line); }
  });
  // 真实走通全链路：将侧边栏放回快捷槽并绑定自定义单字符裸键 KeyG，验证同步出的 tools[].code 可在控制器与外置侧边栏收起/切换
  await postCmd({ type: 'tool:move', id: 'action-sidebar', targetZone: 'shortcut' });
  await sleep(40);
  const preState = await run('App.getControllerState()');
  const sbSlotIdx = preState.tools.findIndex((t) => t.id === 'action-sidebar');
  assert.ok(sbSlotIdx >= 0, 'action-sidebar moved into shortcut zone');
  await postCmd({ type: 'slotKey:set', index: sbSlotIdx, code: 'KeyG', label: 'G' });
  await sleep(40);
  const latestState = await run('App.getControllerState()');
  assert.equal(latestState.tools[sbSlotIdx].code, 'KeyG', 'controller state syncs exact slot key code for sidebar');
  let mockPinned = true;
  let ctrlToggleSidebarCount = 0;
  let ctrlEscapeCount = 0;
  try { ipcMain.handle('ctrl:status', () => ({ connected: true, state: latestState, pinned: mockPinned, bounds: !ctrlWin.isDestroyed() ? ctrlWin.getBounds() : null })); } catch {}
  try { ipcMain.handle('ctrl:setHeight', () => true); } catch {}
  try { ipcMain.handle('ctrl:getBounds', () => ({ ...ctrlWin.getBounds(), minWidth: 210, minHeight: 84, maxWidth: 1040, maxHeight: 880 })); } catch {}
  try { ipcMain.handle('ctrl:setBounds', (e, b) => { if (b) ctrlWin.setBounds({ x: b.x, y: b.y, width: b.width, height: b.height }, false); return ctrlWin.getBounds(); }); } catch {}
  try { ipcMain.handle('ctrl:setPinned', (e, on) => { mockPinned = !!on; return mockPinned; }); } catch {}
  try { ipcMain.handle('ctrl:sidebarToggle', () => { ctrlToggleSidebarCount++; return true; }); } catch {}
  try { ipcMain.handle('ctrl:escape', () => { ctrlEscapeCount++; return { ok: true }; }); } catch {}
  try { ipcMain.handle('ctrl:cmd', (e, cmd) => postCmd(cmd)); } catch {}
  await ctrlWin.loadFile(path.join(root, 'controller/index.html'));
  await sleep(120);
  const ctrlCheck = await ctrlWin.webContents.executeJavaScript(`(async ()=>{
    const shortcutSlots = document.querySelectorAll('#tools .tool[data-zone="shortcut"]').length;
    const slotKeyBtns = document.querySelectorAll('#tools .tool-slot .slot-key').length;
    const fixedSlots = document.querySelectorAll('#tools .tool[data-zone="fixed"]').length;
    const hasDockSep = !!document.querySelector('#tools .dock-sep');
    const fixedHasKbd = [...document.querySelectorAll('#tools .tool[data-zone="fixed"]')].some((el) => !!el.querySelector('.kbd, .slot-key'));
    // 点击第 1 个槽位底部按键框进入录制态并按 KeyW 修改
    const firstKeyBtn = document.querySelector('#tools .tool-slot .slot-key');
    firstKeyBtn.click();
    const recActive = document.querySelector('#tools .tool-slot .slot-key').classList.contains('rec');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
    const hasManage = !!document.querySelector('#btn-manage');
    const hasMore = !!document.querySelector('#btn-more');
    const hasMindExport = !!document.querySelector('#options .mbtn.primary');
    const rzDirs = [...document.querySelectorAll('#resize-layer .rz')].map((el) => el.dataset.dir).sort().join(',');
    const pinBtn = document.querySelector('#btn-pin');
    const pinBefore = { on: pinBtn.classList.contains('on'), icon: pinBtn.querySelector('i')?.className || '' };
    pinBtn.click();
    await new Promise((r) => setTimeout(r, 40));
    const pinAfterOff = { on: pinBtn.classList.contains('on'), icon: pinBtn.querySelector('i')?.className || '' };
    pinBtn.click();
    await new Promise((r) => setTimeout(r, 40));
    const pinAfterOn = { on: pinBtn.classList.contains('on'), icon: pinBtn.querySelector('i')?.className || '' };
    document.querySelector('#btn-manage').click();
    const manageOpen = !document.querySelector('#panel').hidden;
    const draggableHidden = document.querySelectorAll('#panel .tm-hidden-item[draggable="true"]').length;
    document.querySelector('#btn-more').click();
    const moreOpen = !document.querySelector('#panel').hidden && document.querySelector('#panel').textContent.includes('导图 PDF 水印');
    // 控制器面板展开时按 Esc 关闭子面板
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
    const panelClosedByEsc = document.querySelector('#panel').hidden;
    // 无子面板时再按 Esc 转发万能回退给主进程
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
    // 控制器窗口内按 ⌥⌘S 与侧边栏裸键 KeyG 均可切换外部侧边栏
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 's', code: 'KeyS', altKey: true, metaKey: true, bubbles: true, cancelable: true }));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'g', code: 'KeyG', bubbles: true, cancelable: true }));
    await new Promise((r) => setTimeout(r, 40));
    return { shortcutSlots, slotKeyBtns, recActive, fixedSlots, hasDockSep, fixedHasKbd, hasManage, hasMore, hasMindExport, rzDirs, pinBefore, pinAfterOff, pinAfterOn, manageOpen, draggableHidden, moreOpen, panelClosedByEsc };
  })()`);
  assert.equal(ctrlCheck.panelClosedByEsc, true, 'Esc closes open controller panel first');
  assert.equal(ctrlEscapeCount, 1, 'Esc with no controller panel forwards universal escape');
  assert.equal(ctrlToggleSidebarCount, 2, 'controller toggles external sidebar via both Alt+Mod+S and custom slot key');
  assert.equal(ctrlCheck.shortcutSlots, 20, 'controller renders exactly 20 shortcut tool slots');
  assert.equal(ctrlCheck.slotKeyBtns, 20, 'each of 20 shortcut slots has an editable key button underneath');
  assert.equal(ctrlCheck.recActive, true, 'clicking bottom key button enters recording mode');
  assert.equal(ctrlCheck.fixedSlots, 3, 'controller renders 3 fixed non-shortcut slots');
  assert.equal(ctrlCheck.hasDockSep, true, 'controller renders Dock-style vertical separator');
  assert.equal(ctrlCheck.fixedHasKbd, false, 'fixed slots have no keyboard shortcut label');
  assert.ok(ctrlCheck.draggableHidden >= 1, 'hidden warehouse tools are draggable into slots');
  assert.equal(ctrlCheck.hasManage, true);
  assert.equal(ctrlCheck.hasMore, true);
  assert.equal(ctrlCheck.hasMindExport, true, 'controller switches row-2 to mind map bar when in MindSpace');
  assert.equal(ctrlCheck.rzDirs, 'e,n,ne,nw,s,se,sw,w', 'controller provides all 8 edge/corner resize handles');
  assert.equal(ctrlCheck.pinBefore.on, true);
  assert.ok(ctrlCheck.pinBefore.icon.includes('ti-pinned'));
  assert.equal(ctrlCheck.pinAfterOff.on, false);
  assert.ok(ctrlCheck.pinAfterOff.icon.includes('ti-pinned-off'), 'unpin switches icon to ti-pinned-off');
  assert.equal(ctrlCheck.pinAfterOn.on, true);
  assert.ok(ctrlCheck.pinAfterOn.icon.includes('ti-pinned'));
  assert.equal(ctrlCheck.manageOpen, true);
  assert.equal(ctrlCheck.moreOpen, true);

  // 5c) 验证控制器上方上下排列大号双时钟（上系统时间 / 短横线 / 下讲课计时器）：单按钮两态切换与窗口缩放字号变化
  ctrlWin.setBounds({ x: 100, y: 100, width: 796, height: 260 }, false);
  await sleep(60);
  const clockInit = await ctrlWin.webContents.executeJavaScript(`(async ()=>{
    const bar = document.querySelector('#bar');
    const clockbar = document.querySelector('#clockbar');
    const nowEl = document.querySelector('#clock-now');
    const elapsedEl = document.querySelector('#clock-elapsed');
    const dashEl = document.querySelector('.clock-dash');
    const actionBtn = document.querySelector('#btn-clock-action');
    const actionBtns = document.querySelectorAll('#clockbar .clock-btn').length;
    const actionsEl = document.querySelector('.clock-actions');
    const stackEl = document.querySelector('.clock-stack');
    const cs = getComputedStyle(stackEl);
    const barRect = bar.getBoundingClientRect();
    const cbRect = clockbar.getBoundingClientRect();
    const nRect = nowEl.getBoundingClientRect();
    const dRect = dashEl.getBoundingClientRect();
    const eRect = elapsedEl.getBoundingClientRect();
    const sRect = stackEl.getBoundingClientRect();
    const aRect = actionsEl.getBoundingClientRect();
    const beforeStart = elapsedEl.textContent.trim();
    const initIcon = actionBtn.querySelector('i')?.className || '';
    actionBtn.click();
    const runningIcon = actionBtn.querySelector('i')?.className || '';
    await new Promise((r) => setTimeout(r, 1150));
    const afterRun = elapsedEl.textContent.trim();
    actionBtn.click();
    const resetIcon = actionBtn.querySelector('i')?.className || '';
    const afterReset = elapsedEl.textContent.trim();
    return {
      aboveBar: cbRect.bottom <= barRect.top + 1,
      stackedVertically: nRect.bottom <= dRect.top + 2 && dRect.bottom <= eRect.top + 2,
      nowText: nowEl.textContent.trim(),
      hasDash: dRect.width > 12,
      actionBtns,
      beforeStart,
      initIcon,
      runningIcon,
      afterRun,
      resetIcon,
      afterReset,
      color: cs.color,
      fontFamily: cs.fontFamily,
      fontVariantNumeric: cs.fontVariantNumeric,
      animationName: cs.animationName,
      fontSizeDefault: parseFloat(cs.fontSize),
      actionsOnRight: aRect.left >= sRect.right - 1,
      centeredDefault: Math.abs((sRect.left + sRect.width / 2) - (cbRect.left + cbRect.width / 2)) <= 2,
    };
  })()`);
  assert.equal(clockInit.aboveBar, true, 'clockbar sits above main tool bar');
  assert.equal(clockInit.stackedVertically, true, 'system clock sits above short dash and lecture timer below');
  assert.match(clockInit.nowText, /^\d{2}:\d{2}:\d{2}$/, 'system clock shows HH:MM:SS');
  assert.equal(clockInit.hasDash, true, 'short horizontal dash divides system clock and lecture timer');
  assert.equal(clockInit.actionBtns, 1, 'single unified button controls start and reset');
  assert.equal(clockInit.beforeStart, '00:00:00', 'lecture timer starts at 00:00:00');
  assert.ok(clockInit.initIcon.includes('ti-player-play'), 'idle button shows play icon');
  assert.ok(clockInit.runningIcon.includes('ti-rotate'), 'running button switches to reset icon');
  assert.match(clockInit.afterRun, /^\d{2}:\d{2}:\d{2}$/, 'running timer formats as HH:MM:SS');
  assert.notEqual(clockInit.afterRun, '00:00:00', 'lecture timer advances while running');
  assert.ok(clockInit.resetIcon.includes('ti-player-play'), 'clicking again resets timer and restores play icon');
  assert.equal(clockInit.afterReset, '00:00:00', 'single button resets timer back to 00:00:00');
  assert.equal(clockInit.color, 'rgb(0, 0, 0)', 'clock digits are pure black');
  assert.ok(clockInit.fontFamily.includes('-apple-system') || clockInit.fontFamily.includes('SF Pro') || clockInit.fontFamily.includes('system-ui'), 'clock uses Apple system font');
  assert.ok(clockInit.fontVariantNumeric.includes('tabular-nums'), 'clock uses tabular numerals');
  assert.equal(clockInit.animationName, 'none', 'colon does not blink');
  assert.ok(clockInit.fontSizeDefault >= 40, `default clock font is large and prominent (${clockInit.fontSizeDefault}px >= 40px)`);
  assert.equal(clockInit.actionsOnRight, true, 'timer action button stays on the right side');
  assert.equal(clockInit.centeredDefault, true, 'clock digits are horizontally centered at default width');

  // 缩放窗口宽至 1100px 与缩窄至 260px，验证时钟字号随窗口尺寸动态缩放且始终左右居中、无重叠
  ctrlWin.setBounds({ x: 100, y: 100, width: 1100, height: 300 }, false);
  await sleep(60);
  const fontSizeWide = await ctrlWin.webContents.executeJavaScript(`parseFloat(getComputedStyle(document.querySelector('.clock-stack')).fontSize)`);
  ctrlWin.setBounds({ x: 100, y: 100, width: 260, height: 240 }, false);
  await sleep(60);
  const narrowInfo = await ctrlWin.webContents.executeJavaScript(`(()=>{
    const cb = document.querySelector('#clockbar').getBoundingClientRect();
    const r = document.querySelector('.clock-stack').getBoundingClientRect();
    const a = document.querySelector('.clock-actions').getBoundingClientRect();
    const s = document.querySelector('#shell').getBoundingClientRect();
    return {
      fontSize: parseFloat(getComputedStyle(document.querySelector('.clock-stack')).fontSize),
      noOverlap: a.left >= r.right - 1,
      withinShell: a.right <= s.right + 1,
      centeredNarrow: Math.abs((r.left + r.width / 2) - (cb.left + cb.width / 2)) <= 2,
    };
  })()`);
  assert.ok(fontSizeWide > clockInit.fontSizeDefault, `wider controller scales clock font up (${fontSizeWide} > ${clockInit.fontSizeDefault})`);
  assert.ok(narrowInfo.fontSize < clockInit.fontSizeDefault, `narrower controller scales clock font down (${narrowInfo.fontSize} < ${clockInit.fontSizeDefault})`);
  assert.equal(narrowInfo.noOverlap, true, 'clock stack and right button never overlap at narrow width');
  assert.equal(narrowInfo.withinShell, true, 'clock button remains inside shell at narrow width');
  assert.equal(narrowInfo.centeredNarrow, true, 'clock digits remain horizontally centered at narrow width');
  console.log('PASS controller top stacked dual-clock timer (large Apple black digits, short dash, single start/reset button, responsive scaling)');

  // 验证窄宽（模拟 1/3 屏 340px 与 230px）时按钮尺寸不变且自动多行折行、无横向溢出
  ctrlWin.setBounds({ x: 100, y: 100, width: 340, height: 220 }, false);
  await sleep(80);
  const narrowCheck = await ctrlWin.webContents.executeJavaScript(`(()=>{
    const tools = [...document.querySelectorAll('#tools .tool')];
    const rects = tools.map((el) => el.getBoundingClientRect());
    const minW = Math.min(...rects.map((r) => Math.round(r.width)));
    const maxW = Math.max(...rects.map((r) => Math.round(r.width)));
    const rows = new Set(rects.map((r) => Math.round(r.top))).size;
    const shell = document.querySelector('#shell');
    const opt = document.querySelector('#options');
    return {
      minW,
      maxW,
      rows,
      noHorizOverflow: shell.scrollWidth <= shell.clientWidth + 1,
      optWrap: getComputedStyle(opt).flexWrap,
    };
  })()`);
  assert.equal(narrowCheck.minW, 36, 'enlarged tool button width stays fixed at 36px when narrow');
  assert.equal(narrowCheck.maxW, 36, 'enlarged tool button width stays fixed at 36px when narrow');
  assert.ok(narrowCheck.rows >= 2, 'tools wrap cleanly into multiple rows in narrow width');
  assert.equal(narrowCheck.noHorizOverflow, true, 'no horizontal overflow when shrunk');
  assert.equal(narrowCheck.optWrap, 'wrap', 'options bar wraps instead of clipping');

  // 验证控制器极速悬停名称提示（~120ms 弹出 #fast-tip）
  const tipCheck = await ctrlWin.webContents.executeJavaScript(`(async ()=>{
    const btn = document.querySelector('#tools .tool');
    btn.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 170));
    const tip = document.querySelector('#fast-tip');
    return { shown: tip.classList.contains('show'), text: tip.textContent };
  })()`);
  assert.equal(tipCheck.shown, true, 'fast tooltip appears quickly on hover');
  assert.ok(tipCheck.text.length > 0, 'fast tooltip shows button name');
  assert.deepEqual(ctrlErrors, [], 'no controller renderer console errors');
  ctrlWin.destroy();

  // 5c) 独立左侧外置侧边栏窗口实机渲染测试（笔记 / 视频双栏切换无报错）
  const sbWin = new BrowserWindow({
    show: false,
    width: 248,
    height: 680,
    webPreferences: {
      preload: path.join(root, 'controller/preload.js'),
      partition: 'v218-sb-test',
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  const sbErrors = [];
  sbWin.webContents.on('console-message', (_, level, msg, line, src) => {
    if (level >= 3) { sbErrors.push(`${msg} (${src}:${line})`); console.error('[sb]', msg, src, line); }
  });
  let copiedVideoPaths = [];
  let sbCloseCount = 0;
  try { ipcMain.handle('ctrl:sidebarClose', () => { sbCloseCount++; return false; }); } catch {}
  try { ipcMain.handle('ctrl:copyFiles', (e, paths) => { copiedVideoPaths = Array.isArray(paths) ? paths : []; return { ok: true, count: copiedVideoPaths.length }; }); } catch {}
  await sbWin.loadFile(path.join(root, 'controller/sidebar.html'));
  await sleep(100);
  const sbCheck = await sbWin.webContents.executeJavaScript(`(async ()=>{
    const defaultVideosVisible = !document.querySelector('#sb-videos-pane').hidden;
    const cards = [...document.querySelectorAll('#sb-videolist .vid-item')];
    const thumbImg = cards[0] ? cards[0].querySelector('.vid-thumb-img') : null;
    const listEl = document.querySelector('#sb-videolist');
    const thumbRect = thumbImg ? thumbImg.getBoundingClientRect() : null;
    const listRect = listEl ? listEl.getBoundingClientRect() : null;
    const thumbFilter = thumbImg ? getComputedStyle(thumbImg).filter : '';
    // 模拟三指拖动（左键框选）同时框中 2 个视频卡片，然后按 ⌘C 复制
    const r0 = cards[0].getBoundingClientRect();
    const r1 = cards[1].getBoundingClientRect();
    listEl.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: r0.left + 20, clientY: r0.top + 20, pointerId: 1 }));
    window.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, button: 0, clientX: r1.right - 20, clientY: r1.bottom - 20, pointerId: 1 }));
    window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0, clientX: r1.right - 20, clientY: r1.bottom - 20, pointerId: 1 }));
    const selectedCount = document.querySelectorAll('#sb-videolist .vid-item.selected').length;
    const selBarVisible = !document.querySelector('#sb-sel-bar').hidden;
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', metaKey: true, bubbles: true, cancelable: true }));
    await new Promise((r) => setTimeout(r, 40));
    // 选中有视频时按 Esc 先清多选，再按 Esc 收起侧边栏
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
    const selClearedByEsc = document.querySelectorAll('#sb-videolist .vid-item.selected').length === 0;
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
    // 外置侧边栏获得焦点后，按 ⌥⌘S 与自定义槽位裸键 KeyG 均可直接收起
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 's', code: 'KeyS', altKey: true, metaKey: true, bubbles: true, cancelable: true }));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'g', code: 'KeyG', bubbles: true, cancelable: true }));
    await new Promise((r) => setTimeout(r, 40));
    document.querySelector('.sb-tab[data-sb="notes"]').click();
    const notesVisible = !document.querySelector('#sb-notes-pane').hidden;
    const notesCount = document.querySelectorAll('#sb-notelist .note').length;
    return {
      defaultVideosVisible,
      hasClearThumb: !!thumbImg && thumbFilter === 'none',
      thumbFullWidth: !!(thumbRect && listRect && thumbRect.width >= listRect.width - 20),
      selectedCount,
      selBarVisible,
      selClearedByEsc,
      notesVisible,
      notesCount,
    };
  })()`);
  assert.equal(sbCheck.defaultVideosVisible, true, 'external sidebar opens on videos tab by default');
  assert.equal(sbCheck.hasClearThumb, true, 'external sidebar renders clear unblurred video thumbnail');
  assert.equal(sbCheck.thumbFullWidth, true, 'video thumbnail spans full sidebar width');
  assert.equal(sbCheck.selectedCount, 2, 'three-finger drag marquee selects multiple video cards');
  assert.equal(sbCheck.selBarVisible, true, 'selection bar appears when videos are selected');
  assert.equal(sbCheck.selClearedByEsc, true, 'first Esc clears video multi-selection');
  assert.equal(sbCloseCount, 3, 'external sidebar closes via Esc, Alt+Mod+S, and custom slot key');
  assert.deepEqual(copiedVideoPaths, ['/tmp/video-1.mp4', '/tmp/video-2.mp4'], 'Cmd+C copies all selected video file paths to clipboard');
  assert.equal(sbCheck.notesVisible, true, 'external sidebar switches to notes tab');
  assert.ok(sbCheck.notesCount >= 1, 'external sidebar renders notes list');
  assert.deepEqual(sbErrors, [], 'no external sidebar console errors');
  sbWin.destroy();
  console.log('PASS controller window UI (20 slots + pin toggle + 8-way resize + fast tooltip + external left sidebar)');

  // 6) 测试单页竖版高清矢量导图 PDF 导出（无水印 & 可选水印）
  const docJson = await run('JSON.stringify(App.S.doc)');
  const ew = new BrowserWindow({ show: false, width: 900, height: 1200, webPreferences: { preload: path.join(root, 'preload.js'), contextIsolation: true } });
  await ew.loadFile(path.join(root, 'src/export.html'));
  const expInfo = await ew.webContents.executeJavaScript(`window.renderForExport(${docJson}, {}, { kind: 'mind-pdf', wm: { on: false } })`);
  assert.equal(expInfo.pages, 1, 'mind PDF is a single adaptive vertical page');
  assert.ok(expInfo.width >= 420 && expInfo.height >= 420);
  const pdfBuf = await ew.webContents.printToPDF({ printBackground: true, preferCSSPageSize: true, margins: { marginType: 'none' } });
  assert.ok(pdfBuf.subarray(0, 5).toString('latin1') === '%PDF-', 'valid vector PDF generated');
  assert.ok(pdfBuf.length > 5000, 'non-empty PDF');
  const wmCountNo = await ew.webContents.executeJavaScript('document.querySelectorAll(".wm").length');
  assert.equal(wmCountNo, 0, 'default mind PDF has no watermark');
  await ew.webContents.executeJavaScript(`window.renderForExport(${docJson}, {}, { kind: 'mind-pdf', wm: { on: true, text: '课堂专用', style: 'corner' } })`);
  const wmCountYes = await ew.webContents.executeJavaScript('document.querySelectorAll(".wm").length');
  assert.equal(wmCountYes, 1, 'optional watermark works on mind PDF');
  ew.destroy();
  console.log('PASS adaptive vertical vector mind PDF export (no-wm default + optional wm)');

  // 7) 视频回放帧上标注画板、自动定格、双指缩放与外部控制器视频标注栏测试
  const dummyVid = path.join(profile, 'demo.mp4');
  fs.writeFileSync(dummyVid, Buffer.alloc(16));
  const dummyUrl = require('node:url').pathToFileURL(dummyVid).href;
  await run(`(()=>{
    VideoPlayer.openItem({ id: 'demo.mp4', url: ${JSON.stringify(dummyUrl)}, duration: 30, posterUrl: '' });
  })()`);
  await sleep(60);
  assert.equal(await run('VideoPlayer.active()'), true, 'video player opened');
  const vpInit = await run('VideoPlayer.getState()');
  assert.deepEqual(vpInit.toolOrder, ['arrow', 'pen', 'hand', 'rect', 'circle', 'text'], 'default VP order puts arrow & pen first');
  // 验证播放器二级工具拖拽换序 + 颜色/粗细记忆持久化
  await postCmd({ type: 'vp:reorder', fromId: 'pen', toId: 'arrow' });
  await postCmd({ type: 'vp:color', index: 1, color: '#0099FF' });
  await postCmd({ type: 'vp:width', value: 2 });
  await sleep(60);
  const vpPrefCheck = await run(`({ state: VideoPlayer.getState(), saved: Store.pref('vpPrefsV1') })`);
  assert.equal(vpPrefCheck.state.toolOrder[0], 'pen', 'vp:reorder moved pen to first');
  assert.equal(vpPrefCheck.saved.toolOrder[0], 'pen', 'vp tool order persisted in Store.pref');
  assert.equal(vpPrefCheck.saved.color, '#0099FF', 'vp color persisted in Store.pref');
  assert.equal(vpPrefCheck.saved.widthIdx, 2, 'vp width persisted in Store.pref');
  await postCmd({ type: 'vp:tool', tool: 'rect' });
  await sleep(60);
  const vpSt1 = await run('VideoPlayer.getState()');
  assert.equal(vpSt1.annotating, true, 'entering annotation from controller activates frame annotate');
  assert.equal(vpSt1.playState, 'paused', 'video automatically freezes on current frame when annotating');
  assert.equal(vpSt1.tool, 'rect');

  // 在视频画布上拖画一个矩形，验证换帧自动清屏且保留画笔工具，以及按 Esc 直接关闭播放器
  await run(`(()=>{
    const stg = document.querySelector('#video-player .vp-stage');
    stg.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: 200, clientY: 200, pointerId: 1 }));
    window.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, button: 0, clientX: 360, clientY: 320, pointerId: 1 }));
    window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0, clientX: 360, clientY: 320, pointerId: 1 }));
  })()`);
  assert.equal(await run('VideoPlayer.getState().drawCount'), 1, 'rectangle drawn on video frame');
  assert.equal(await run('document.querySelector("#video-player").classList.contains("hud-hidden")'), true, 'HUD stays hidden right after drawing');

  // 勾画态下：鼠标移到底部大热区（底部 180px 内）弹出底部控制栏
  await run(`(()=>{
    const r = document.querySelector('#video-player .vp-stage').getBoundingClientRect();
    document.querySelector('#video-player').dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: r.left + r.width / 2, clientY: r.bottom - 140 }));
  })()`);
  assert.equal(await run('document.querySelector("#video-player").classList.contains("hud-hidden")'), false, 'moving mouse into large bottom hot zone reveals HUD even while annotating');

  // 勾画态下：在画面空白处轻点一下（未拖动）应弹出底部控制栏；拖动勾画则立即收起
  await run(`(()=>{
    const vp = document.querySelector('#video-player');
    vp.classList.add('hud-hidden');
    const stg = vp.querySelector('.vp-stage');
    stg.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: 260, clientY: 220, pointerId: 2 }));
    window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0, clientX: 260, clientY: 220, pointerId: 2 }));
  })()`);
  assert.equal(await run('document.querySelector("#video-player").classList.contains("hud-hidden")'), false, 'clicking stage without dragging in annotate mode reveals HUD');

  await run('VideoPlayer.stepFrame(1)');
  assert.equal(await run('VideoPlayer.getState().drawCount'), 0, 'stepping frame auto-clears previous annotations');
  assert.equal(await run('VideoPlayer.getState().annotating'), true, 'keeps active annotation tool for next stroke');

  // 测试双指捏合缩放、双指横纵平移与迷你定位标尺及复位
  await run(`(()=>{
    const stg = document.querySelector('#video-player .vp-stage');
    stg.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, ctrlKey: true, deltaY: -40, clientX: 400, clientY: 300 }));
    stg.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, ctrlKey: false, deltaX: 35, deltaY: 25, clientX: 400, clientY: 300 }));
  })()`);
  const zoomScrollCheck = await run(`({
    zoom: VideoPlayer.getState().zoom,
    scrollVisible: document.querySelector('#video-player .vp-scroll-x').classList.contains('visible') && document.querySelector('#video-player .vp-scroll-y').classList.contains('visible'),
  })`);
  assert.ok(zoomScrollCheck.zoom > 100, 'pinch zoom zooms video + annotation layer together');
  assert.equal(zoomScrollCheck.scrollVisible, true, 'zoomed two-finger pan enables horizontal/vertical mini scrollbars');
  await postCmd({ type: 'vp:resetZoom' });
  await sleep(50);
  assert.equal(await run('VideoPlayer.getState().zoom'), 100, 'controller resetZoom restores 100%');

  // 标注态按 Esc 直接一步关闭播放器回到上一界面
  await run(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))`);
  await sleep(40);
  assert.equal(await run('VideoPlayer.active()'), false, 'Esc closes player directly even while annotating');
  console.log('PASS video player auto-clear, keep tool, pinch zoom, direct Esc close');

  // 8) 万能 ESC 键：思维导图（空选/选中/真实编辑）、考场场景（含题本聚焦）、叠加层逐级回退与控制器转发 ui:escape
  // 8a. 思维导图：空选按 Esc 直接退回画板
  await run('MindSpace.open(); true');
  await sleep(40);
  assert.equal(await run('MindSpace.isActive()'), true, 'mindspace opens');
  await run(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }))`);
  await sleep(40);
  assert.equal(await run('MindSpace.isActive()'), false, 'Esc closes mindspace back to board when idle');

  // 8b. 思维导图：选中节点（armed 态）按 Esc 直接退回画板
  await run(`(()=>{ MindSpace.open(); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', code: 'ArrowRight', bubbles: true, cancelable: true })); })()`);
  await sleep(40);
  assert.ok(await run('MindSpace.getState().selCount >= 1'), 'mindspace node selected');
  await run(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }))`);
  await sleep(40);
  assert.equal(await run('MindSpace.isActive()'), false, 'Esc closes mindspace back to board even when a node is selected');

  // 8c. 思维导图：真实编辑文字时第 1 次 Esc 结束编辑，第 2 次 Esc 退回画板
  await run(`(()=>{
    MindSpace.open();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', code: 'ArrowRight', bubbles: true, cancelable: true }));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'F2', code: 'F2', bubbles: true, cancelable: true }));
  })()`);
  await sleep(40);
  assert.equal(await run('!!document.querySelector("#ms-canvas .fmn.editing")'), true, 'mindspace enters real text editing mode');
  await run(`(()=>{
    const ed = document.querySelector('#ms-canvas .fmn.editing');
    if (ed) ed.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
  })()`);
  await sleep(40);
  assert.equal(await run('MindSpace.isActive()'), true, 'first Esc finishes node text editing without closing mindspace');
  await run(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }))`);
  await sleep(40);
  assert.equal(await run('MindSpace.isActive()'), false, 'second Esc closes mindspace back to board');

  // 8d. 考场场景（考官场景）：进入后题本聚焦在 textarea，按 Esc 直接退回画板；控制器 ui:escape 亦可退回
  await run('App.setTool("exam"); true');
  await sleep(60);
  assert.equal(await run('ExamScene.isActive()'), true, 'exam scene opens');
  await run(`(()=>{ const ta = document.querySelector('#fp-questions textarea'); if (ta) { ta.focus(); ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true })); } })()`);
  await sleep(40);
  assert.equal(await run('ExamScene.isActive()'), false, 'Esc exits exam scene back to board even when question textarea is focused');

  // 8e. 叠加回退：考场场景上打开视频播放器 -> 视频态下侧边栏快捷键可用（弹出与收起） -> 第 1 次 Esc 退回考场场景 -> 第 2 次 Esc（经控制器 ui:escape）退回底层画板
  await run('App.setTool("exam"); true');
  await sleep(50);
  await run(`VideoPlayer.openItem({ id: 'v2.mp4', name: 'v2.mp4', url: 'file:///tmp/fake.mp4', duration: 8, posterUrl: '' }); true`);
  await sleep(40);
  assert.equal(await run('VideoPlayer.active() && ExamScene.isActive()'), true, 'video player overlays exam scene');
  await run(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 's', code: 'KeyS', altKey: true, metaKey: true, bubbles: true, cancelable: true }))`);
  await sleep(40);
  assert.equal(await run('document.querySelector("#sidebar").classList.contains("open")'), true, 'Alt+Mod+S opens sidebar during video playback');
  await run(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'g', code: 'KeyG', bubbles: true, cancelable: true }))`);
  await sleep(40);
  assert.equal(await run('document.querySelector("#sidebar").classList.contains("open")'), false, 'custom slot key closes sidebar during video playback');
  await run(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }))`);
  await sleep(40);
  assert.equal(await run('VideoPlayer.active()'), false, 'first Esc closes top video player');
  assert.equal(await run('ExamScene.isActive()'), true, 'exam scene remains as previous view');
  await postCmd({ type: 'ui:escape' });
  await sleep(50);
  assert.equal(await run('ExamScene.isActive()'), false, 'controller ui:escape exits exam scene back to board');

  // 8f. 独立浮层（题本 / 计时器）按 Esc 逐层退回纯净底层画板
  await run('Float.show("timer"); Float.show("questions"); true');
  await sleep(40);
  await run(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }))`);
  await sleep(30);
  assert.equal(await run('Float.isVisible("questions")'), false, 'Esc hides standalone questions panel');
  await run(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }))`);
  await sleep(30);
  assert.equal(await run('Float.isVisible("timer")'), false, 'Esc hides standalone timer panel');
  // 8g. PDF 资料库打开时，经控制器 ui:escape 亦可逐级退回底层画板
  await run('PdfPreview.open(); true');
  await sleep(60);
  assert.equal(await run('PdfPreview.active()'), true, 'pdf library opens');
  await postCmd({ type: 'ui:escape' });
  await sleep(50);
  assert.equal(await run('PdfPreview.active()'), false, 'controller ui:escape closes pdf library back to board');
  console.log('PASS universal Esc back navigation (MindSpace, ExamScene, VideoPlayer stack, PdfPreview, standalone floats, controller ui:escape)');

  assert.deepEqual(errors, [], 'no renderer console errors');
  bridge.shutdown();
  win.destroy();
  fs.rmSync(profile, { recursive: true, force: true });
  console.log('ALL 2.18 ISOLATION TESTS PASSED');
  app.quit();
}).catch((err) => {
  console.error(err);
  app.exit(1);
});
