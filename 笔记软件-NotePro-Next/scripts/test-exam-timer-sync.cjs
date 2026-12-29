// 考场计时器 5 个标准工具栏按钮联动 + 闪动待输入时间回车确定 + 工具栏按钮右键下移待选仓库端到端测试
const { app, BrowserWindow, ipcMain } = require('electron');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const outDir = path.join(root, 'work', 'exam-timer-sync-test');
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });
app.setPath('userData', outDir);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  let mainWin = null;
  let ctrlWin = null;
  let latestState = null;
  let refocusBeforeCount = 0;

  ipcMain.handle('notes:list', () => []);
  ipcMain.handle('notes:load', () => null);
  ipcMain.handle('notes:save', () => true);
  ipcMain.on('notes:saveSync', (e) => { e.returnValue = true; });
  ipcMain.handle('notes:remove', () => true);
  ipcMain.handle('fonts:list', () => []);
  let mockScenes = [];
  let pendingChooseResult = null;
  let openSceneDirCalls = 0;
  ipcMain.handle('scenes:list', () => mockScenes);
  ipcMain.handle('scenes:openDir', () => { openSceneDirCalls += 1; return { ok: true, error: '' }; });
  ipcMain.handle('scenes:choose', () => {
    if (pendingChooseResult) {
      const r = pendingChooseResult;
      pendingChooseResult = null;
      mockScenes = r.scenes;
      return r;
    }
    return { added: [], scenes: mockScenes };
  });
  ipcMain.handle('pdf:list', () => []);
  ipcMain.handle('app:stale', () => false);
  ipcMain.handle('win:ratio', () => false);
  let lastWrittenClipboard = '';
  ipcMain.handle('rec:status', () => ({ state: 'idle', mode: '', dir: outDir, isCustomDir: false, audioDir: outDir, isCustomAudioDir: false }));
  ipcMain.handle('rec:list', () => []);
  ipcMain.handle('rec:latest', () => null);
  ipcMain.handle('rec:getDir', () => ({ dir: outDir, isCustomDir: false }));
  ipcMain.handle('audio:list', () => []);
  ipcMain.handle('audio:getDir', () => ({ dir: outDir, isCustomDir: false }));
  ipcMain.handle('clip:text', () => lastWrittenClipboard);
  ipcMain.handle('clip:writeText', (_e, txt) => { lastWrittenClipboard = String(txt || ''); return true; });
  ipcMain.handle('clip:pdfFiles', () => []);
  ipcMain.on('keys:set', () => {});
  ipcMain.on('vp:time', () => {});
  ipcMain.handle('ctrl:toggleSidebar', () => ({ ok: true, external: true }));

  ipcMain.on('ctrl:state', (_e, st) => {
    latestState = st;
    if (ctrlWin && !ctrlWin.isDestroyed()) {
      ctrlWin.webContents.send('ctrl:state', st);
    }
  });
  ipcMain.handle('ctrl:status', () => ({
    connected: true,
    state: latestState,
    pinned: false,
    upperOpen: true,
    dockHeight: 420,
  }));
  ipcMain.handle('ctrl:cmd', (_e, cmd) => {
    if (cmd && cmd.refocusMainBefore) refocusBeforeCount += 1;
    if (mainWin && !mainWin.isDestroyed()) {
      mainWin.webContents.send('ctrl:cmd', cmd);
    }
    return { ok: true };
  });
  ipcMain.handle('ctrl:rpc', () => ({ ok: true, config: { configured: false, fontSize: 15 } }));
  ipcMain.handle('ctrl:setDockHeight', (_e, h) => h);
  ipcMain.handle('ctrl:setHeight', () => {});
  ipcMain.handle('ctrl:setPinned', (_e, on) => !!on);
  ipcMain.handle('ctrl:sidebarToggle', () => true);
  ipcMain.handle('ctrl:sidebarClose', () => true);
  ipcMain.handle('ctrl:escape', () => {
    if (mainWin && !mainWin.isDestroyed()) {
      mainWin.webContents.send('ctrl:cmd', { type: 'ui:escape' });
    }
    return { ok: true };
  });

  const errors = [];
  mainWin = new BrowserWindow({
    width: 1000,
    height: 700,
    show: true,
    webPreferences: {
      preload: path.join(root, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });
  ctrlWin = new BrowserWindow({
    width: 360,
    height: 780,
    show: true,
    frame: false,
    transparent: true,
    webPreferences: {
      preload: path.join(root, 'controller/preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });
  mainWin.webContents.on('console-message', (_e, level, msg, line, src) => { if (level >= 3) { console.error('MAIN ERR:', msg, line, src); errors.push('MAIN: ' + msg); } });
  ctrlWin.webContents.on('console-message', (_e, level, msg, line, src) => { if (level >= 3) { console.error('CTRL ERR:', msg, line, src); errors.push('CTRL: ' + msg); } });

  await Promise.all([
    mainWin.loadFile(path.join(root, 'src/index.html')),
    ctrlWin.loadFile(path.join(root, 'controller/sidebar.html')),
  ]);
  await sleep(500);

  const runMain = (code) => mainWin.webContents.executeJavaScript(code);
  const runCtrl = (code) => ctrlWin.webContents.executeJavaScript(code);

  // 1) 验证 6 个计时器按钮（含复制分段计时）已作为标准工具按钮渲染在侧边栏 #tools 工具栏中（且不在 #options 里重复）
  const timerIds = ['action-timer-start', 'action-timer-reset', 'action-timer-mode', 'action-timer-lap', 'action-timer-copy-laps', 'action-timer-edit'];
  const toolbarCheck = await runCtrl(`(() => ({
    slotCount: document.querySelectorAll('#tools .tool-slot').length,
    found: ${JSON.stringify(timerIds)}.map(id => !!document.querySelector('#tools .tool[data-tid="' + id + '"]')),
    optTimerBtns: document.querySelectorAll('#options .exam-tm-btn').length,
  }))()`);
  assert.equal(toolbarCheck.slotCount, 25, 'Toolbar should expose 25 customizable shortcut slots');
  assert.deepEqual(toolbarCheck.found, [true, true, true, true, true, true], 'All 6 exam timer buttons must appear directly inside #tools toolbar');
  assert.equal(toolbarCheck.optTimerBtns, 0, 'Timer buttons must live in #tools toolbar, not duplicated inside #options');
  console.log('✓ 1. 5 个计时器按钮已作为标准工具栏按钮直接显示在侧边栏工具栏 #tools 中');

  // 进入考场场景，截正常态工具栏截图
  await runMain(`window.ExamScene.open()`);
  await sleep(150);
  fs.writeFileSync(path.join(outDir, 'ctrl-toolbar-with-timer-tools.png'), (await ctrlWin.webContents.capturePage()).toPNG());

  // 2) 点击工具栏中的「计时设置时间」按钮 -> 考场计时器闪动待输入 -> 输入 1230、退格、5、回车确定
  await runCtrl(`document.querySelector('#tools .tool[data-tid="action-timer-edit"]').click()`);
  await sleep(180);

  assert.ok(refocusBeforeCount >= 1, 'Clicking timer edit toolbar button must request refocusMainBefore');
  const editingState = await runMain(`({
    editing: window.Timer.isEditing(),
    lcdEdit: document.querySelector('.tm-lcd').classList.contains('edit'),
    activeIsTmIn: document.activeElement?.classList.contains('tm-in'),
    examActive: window.ExamScene.isActive(),
  })`);
  assert.equal(editingState.editing, true, 'Timer must enter editing mode');
  assert.equal(editingState.lcdEdit, true, 'Timer LCD must flash with .edit class');
  assert.equal(editingState.activeIsTmIn, true, 'Timer input .tm-in must be focused');
  assert.equal(await runCtrl(`document.querySelector('#tools .tool[data-tid="action-timer-edit"]').classList.contains('timer-editing')`), true, 'Timer edit toolbar button must highlight flashing editing state');

  fs.writeFileSync(path.join(outDir, 'ctrl-toolbar-timer-editing.png'), (await ctrlWin.webContents.capturePage()).toPNG());

  for (const key of ['1', '2', '3', '0']) {
    await runMain(`window.Timer.handleEditKey(${JSON.stringify(key)})`);
  }
  await sleep(80);
  await runMain(`window.Timer.handleEditKey('Backspace'); window.Timer.handleEditKey('5');`);
  await sleep(80);
  await runMain(`window.Timer.handleEditKey('Enter')`);
  await sleep(120);

  const afterEnter = await runMain(`({
    st: window.Timer.getState(),
    lcdEdit: document.querySelector('.tm-lcd').classList.contains('edit'),
    examActive: window.ExamScene.isActive(),
  })`);
  assert.equal(afterEnter.st.editing, false, 'Enter must exit editing mode');
  assert.equal(afterEnter.lcdEdit, false, 'Flashing .edit class must clear after Enter');
  assert.equal(afterEnter.st.dur, 12 * 60 + 35, 'Duration must update to 12:35 (755s)');
  assert.equal(afterEnter.examActive, true, 'Exam scene must remain open');
  console.log('✓ 2. 点击工具栏「计时设置时间」后计时器闪动待输入，打数字回车确定生效');

  // 3) 为工具栏计时按钮绑定自定义单键（如 I=设置时间），在考场中直接按单键即可唤起闪动输入，并在侧边栏窗直接打 500+回车
  await runMain(`(() => {
    const st = window.App.getControllerState();
    const idx = st.tools.findIndex(t => t.id === 'action-timer-edit');
    if (idx >= 0) window.App.handleControllerCommand({ type: 'slotKey:set', index: idx, code: 'KeyI', label: 'I' });
  })()`);
  await sleep(100);
  await runMain(`document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'i', code: 'KeyI', bubbles: true, cancelable: true }))`);
  await sleep(120);
  assert.equal(await runMain(`window.Timer.isEditing()`), true, 'Bound custom bare key I must trigger timer edit mode in exam scene');
  for (const [key, code] of [['5', 'Digit5'], ['0', 'Digit0'], ['0', 'Digit0'], ['Enter', 'Enter']]) {
    await runCtrl(`document.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(key)}, code: ${JSON.stringify(code)}, bubbles: true, cancelable: true }))`);
    await sleep(40);
  }
  await sleep(120);
  const afterKeySet = await runMain(`window.Timer.getState()`);
  assert.equal(afterKeySet.editing, false);
  assert.equal(afterKeySet.dur, 300, '500 + Enter must save 05:00 (300s)');
  console.log('✓ 3. 工具栏计时按钮支持自定义单键绑定与跨窗打数字回车确认');

  // 4) 待输入态按 Escape 仅取消输入、不退出考场场景
  await runCtrl(`document.querySelector('#tools .tool[data-tid="action-timer-edit"]').click()`);
  await sleep(100);
  await runMain(`document.dispatchEvent(new KeyboardEvent('keydown', { key: '9', code: 'Digit9', bubbles: true, cancelable: true }))`);
  await runMain(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }))`);
  await sleep(120);
  const afterEsc = await runMain(`({ st: window.Timer.getState(), examActive: window.ExamScene.isActive() })`);
  assert.equal(afterEsc.st.editing, false);
  assert.equal(afterEsc.st.dur, 300);
  assert.equal(afterEsc.examActive, true);
  console.log('✓ 4. 待输入态按 Escape 取消设置且保留考场场景通过');

  // 5) 验证工具栏其余 4 个计时器按钮双向联动（开始/暂停、分圈角标、归零、正/倒计时）
  await runCtrl(`document.querySelector('#tools .tool[data-tid="action-timer-start"]').click()`);
  await sleep(100);
  assert.equal(await runMain(`window.Timer.getState().running`), true);
  assert.equal(await runCtrl(`document.querySelector('#tools .tool[data-tid="action-timer-start"]').classList.contains('on')`), true);
  assert.ok(await runCtrl(`document.querySelector('#tools .tool[data-tid="action-timer-start"] i').className.includes('ti-player-pause')`));

  await runCtrl(`document.querySelector('#tools .tool[data-tid="action-timer-lap"]').click()`);
  await sleep(100);
  assert.equal(await runMain(`window.Timer.getState().lapCount`), 1);
  assert.equal(await runCtrl(`document.querySelector('#tools .tool[data-tid="action-timer-lap"] .tool-badge')?.textContent`), '1');

  await runMain(`document.querySelector('.tm-go').click()`);
  await sleep(100);
  assert.equal(await runMain(`window.Timer.getState().running`), false);
  assert.equal(await runCtrl(`document.querySelector('#tools .tool[data-tid="action-timer-start"]').classList.contains('on')`), false);

  await runCtrl(`document.querySelector('#tools .tool[data-tid="action-timer-reset"]').click()`);
  await sleep(100);
  assert.equal(await runMain(`window.Timer.getState().lapCount`), 0);

  await runCtrl(`document.querySelector('#tools .tool[data-tid="action-timer-mode"]').click()`);
  await sleep(100);
  assert.equal(await runMain(`window.Timer.getState().mode`), 'up');
  assert.ok(await runCtrl(`document.querySelector('#tools .tool[data-tid="action-timer-mode"] i').className.includes('ti-stopwatch')`));

  // 正计时模式下点工具栏「计时设置时间」-> 自动切回倒计时闪动待输入
  await runCtrl(`document.querySelector('#tools .tool[data-tid="action-timer-edit"]').click()`);
  await sleep(100);
  const autoDown = await runMain(`window.Timer.getState()`);
  assert.equal(autoDown.mode, 'down');
  assert.equal(autoDown.editing, true);
  await runMain(`window.Timer.endEdit(false)`);
  await sleep(80);
  console.log('✓ 5. 工具栏 4 个计时控制按钮（开始/暂停、归零、正/倒计时、分圈）双向联动通过');

  // 6) 验证右键任意工具栏按钮（含计时按钮与常规按钮）可下移至待选工具仓库
  await runMain(`window.ExamScene.close()`);
  await sleep(100);
  ctrlWin.focus();
  await sleep(60);

  await runCtrl(`(() => {
    const b = document.querySelector('#tools .tool[data-tid="action-timer-lap"]');
    const r = b.getBoundingClientRect();
    b.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }));
    document.querySelector('.tool-ctx-menu [data-act="remove"]').click();
  })()`);
  await sleep(150);

  const afterRemove = await runMain(`(() => {
    const st = window.App.getControllerState();
    return {
      inBar: st.tools.some(t => t.id === 'action-timer-lap') || st.fixedTools.some(t => t.id === 'action-timer-lap'),
      inWarehouse: st.hiddenTools.some(t => t.id === 'action-timer-lap'),
    };
  })()`);
  assert.equal(afterRemove.inBar, false, 'Right-clicked timer button must be removed from toolbar');
  assert.equal(afterRemove.inWarehouse, true, 'Removed timer button must move into 待选工具仓库');
  console.log('✓ 6. 计时器工具按钮同样支持右键「下移至待选工具仓库」且可随时拖回');

  // 7) 验证考场题目画板 Markdown 识别与渲染（去星号/井号/引用符/双链/高亮/列表，支持一键粘贴与双击编辑）
  mainWin.focus();
  await runMain(`window.ExamScene.open()`);
  await sleep(120);
  const sampleMd = [
    '### 第1题（2026年省考真题）',
    '近期多地推行**“基层减负”**专项行动，要求把*形式主义*与==实干担当==区分开来，同时保留 3 * 5 = 15 的数据核查。',
    '> [!NOTE] 答题提示',
    '> 紧扣**题眼**，参考[[综合分析母本|一判两推三补齐]]与[官媒评论](https://example.com)。',
    '- **第一问**：你怎么看这种现象？',
    '- **第二问**：~~旧做法~~该如何纠偏？',
    '1. 先稳住一线节奏',
    '2. 再完善考核机制',
  ].join('\n');

  await runMain(`(() => {
    const dt = new DataTransfer();
    dt.setData('text/plain', ${JSON.stringify(sampleMd)});
    document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  })()`);
  await sleep(120);

  const mdCheck = await runMain(`(() => {
    const view = document.querySelector('#fp-questions .qb-view');
    const txt = view.innerText;
    return {
      editing: window.Questions.isEditing(),
      html: view.innerHTML,
      text: txt,
      h3Count: view.querySelectorAll('h3').length,
      strongCount: view.querySelectorAll('strong').length,
      emCount: view.querySelectorAll('em').length,
      markCount: view.querySelectorAll('mark').length,
      delCount: view.querySelectorAll('del').length,
      quoteCount: view.querySelectorAll('blockquote').length,
      ulCount: view.querySelectorAll('ul li').length,
      olCount: view.querySelectorAll('ol li').length,
    };
  })()`);
  assert.equal(mdCheck.editing, false, 'Pasting Markdown in exam scene must stay in rendered Markdown view');
  assert.ok(mdCheck.h3Count >= 1, 'Must render ### as <h3>');
  assert.ok(mdCheck.strongCount >= 4, 'Must render **bold** including Chinese quotes as <strong>');
  assert.ok(mdCheck.emCount >= 1, 'Must render *italic* as <em>');
  assert.ok(mdCheck.markCount >= 1, 'Must render ==highlight== as <mark>');
  assert.ok(mdCheck.delCount >= 1, 'Must render ~~strike~~ as <del>');
  assert.ok(mdCheck.quoteCount >= 1, 'Must render > blockquote cleanly');
  assert.equal(mdCheck.ulCount, 2, 'Must render unordered list items');
  assert.equal(mdCheck.olCount, 2, 'Must render ordered list items');
  assert.ok(!mdCheck.text.includes('**'), 'Rendered question board must not leak **');
  assert.ok(!mdCheck.text.includes('###'), 'Rendered question board must not leak ###');
  assert.ok(!mdCheck.text.includes('=='), 'Rendered question board must not leak ==');
  assert.ok(!mdCheck.text.includes('~~'), 'Rendered question board must not leak ~~');
  assert.ok(!mdCheck.text.includes('[['), 'Rendered question board must not leak Obsidian [[');
  assert.ok(!mdCheck.text.includes('https://example.com'), 'Rendered question board must hide raw markdown URL');
  assert.ok(mdCheck.text.includes('3 * 5 = 15'), 'Must preserve normal arithmetic expression 3 * 5 = 15');
  assert.ok(mdCheck.text.includes('一判两推三补齐'), 'Must display Obsidian wiki link alias');

  // 截取考场题目画板 Markdown 渲染效果图供目视复核
  fs.writeFileSync(path.join(outDir, 'exam-question-board-markdown.png'), (await mainWin.webContents.capturePage()).toPNG());

  // 双击进入原文编辑 -> 修改后失焦自动恢复 Markdown 渲染
  await runMain(`document.querySelector('#fp-questions .qb-view').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`);
  await sleep(60);
  assert.equal(await runMain(`window.Questions.isEditing()`), true, 'Double-clicking question board must enter edit mode');
  await runMain(`(() => {
    const ta = document.querySelector('#fp-questions .qb-text');
    ta.value = '**已修改题目**';
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    ta.blur();
    if (window.Questions.isEditing()) ta.dispatchEvent(new FocusEvent('blur'));
  })()`);
  await sleep(80);
  assert.equal(await runMain(`window.Questions.isEditing()`), false, 'Blur must switch back to Markdown view');
  assert.equal(await runMain(`document.querySelector('#fp-questions .qb-view strong')?.textContent`), '已修改题目');
  assert.equal(await runMain(`document.querySelector('#fp-questions .qb-view').innerText.includes('**')`), false);
  console.log('✓ 7. 考场题目画板 Markdown 识别渲染、去星号/井号与双击编辑回切验证通过');

  // 8) 验证录制联动：取消主窗左上角红灯呼吸灯 + 工具栏录制按钮高亮红光外框 + 侧边栏自动切至「转录」实时转写窗口
  await runCtrl(`document.querySelector('.sb-tab[data-sb="videos"]').click()`);
  await sleep(80);
  assert.equal(await runCtrl(`document.querySelector('.sb-tab[data-sb="videos"]').classList.contains('on')`), true, 'Precondition: sidebar starts on videos tab');

  mainWin.webContents.send('rec:state', {
    event: 'started',
    state: 'recording',
    mode: 'video+audio',
    activeAudioId: 'audio-live-demo.mp3',
  });
  await sleep(120);
  ctrlWin.webContents.send('ctrl:transcriptLive', {
    event: 'started',
    audioId: 'audio-live-demo.mp3',
    videoId: 'video-live-demo.mp4',
    live: true,
    doc: {
      status: 'live',
      fullText: '各位考官好，下面开始我的作答。',
      utterances: [{ startMs: 0, endMs: 2100, text: '各位考官好，下面开始我的作答。' }],
      paragraphs: [{ index: 0, startMs: 0, endMs: 2100, utteranceIndices: [0] }],
    },
  });
  await sleep(150);

  const mainDot = await runMain(`(() => {
    const el = document.getElementById('rec-dot');
    return {
      display: el ? getComputedStyle(el).display : 'none',
      hasRec: !!(el && el.classList.contains('recording')),
      hasBusy: !!(el && el.classList.contains('busy')),
    };
  })()`);
  assert.equal(mainDot.display, 'none', 'Top-left main window red recording dot must be hidden');
  assert.equal(mainDot.hasRec, false, 'Top-left red dot must not gain recording class');
  assert.equal(mainDot.hasBusy, false, 'Top-left red dot must not gain busy class');

  const ctrlRec = await runCtrl(`(() => {
    const recBtn = document.querySelector('#tools .tool[data-tid="action-record"]');
    const cs = recBtn ? getComputedStyle(recBtn) : null;
    return {
      isRecordingBtn: !!(recBtn && recBtn.classList.contains('recording')),
      borderWidth: cs ? cs.borderTopWidth : '',
      boxShadow: cs ? cs.boxShadow : '',
      trTabOn: document.querySelector('.sb-tab[data-sb="transcripts"]').classList.contains('on'),
      listHidden: document.getElementById('tr-list-view').hidden,
      detailHidden: document.getElementById('tr-detail-view').hidden,
      detailSub: document.getElementById('tr-detail-sub').textContent,
      bodyText: document.getElementById('tr-body').innerText,
    };
  })()`);
  assert.equal(ctrlRec.isRecordingBtn, true, 'Toolbar record button must highlight with .recording class');
  assert.ok(parseFloat(ctrlRec.borderWidth) >= 1, 'Toolbar record button must display red outer border');
  assert.ok(ctrlRec.boxShadow && ctrlRec.boxShadow !== 'none', 'Toolbar record button must glow with red halo shadow');
  assert.equal(ctrlRec.trTabOn, true, 'Starting recording must auto-switch sidebar to transcripts tab');
  assert.equal(ctrlRec.listHidden, true, 'Starting recording must leave transcript list view');
  assert.equal(ctrlRec.detailHidden, false, 'Starting recording must open live transcription detail window');
  assert.ok(ctrlRec.detailSub.includes('实时录制转写中'), 'Detail view must indicate live transcription');
  assert.ok(ctrlRec.bodyText.includes('各位考官好'), 'Live transcription body must render streaming text');

  fs.writeFileSync(path.join(outDir, 'ctrl-recording-live-transcript.png'), (await ctrlWin.webContents.capturePage()).toPNG());

  // 停止录制后红光取消
  mainWin.webContents.send('rec:state', { event: 'stopped', state: 'idle', mode: '', activeAudioId: '' });
  await sleep(120);
  assert.equal(await runCtrl(`document.querySelector('#tools .tool[data-tid="action-record"]').classList.contains('recording')`), false, 'Toolbar record button red glow must turn off when idle');
  console.log('✓ 8. 取消左上角红点 + 工具栏录制按钮红光外框 + 自动切转录实时转写窗口验证通过');

  // 9) 验证计时器分段计时纯文字数据提取（格式与计时器面板一致：分段 1 / 分段 2 / 分段 3，含最短/最长标注）并可粘贴到白板
  await runMain(`window.ExamScene.open(); window.Timer.reset(); window.Timer.toggleStart();`);
  await sleep(45);
  await runMain(`window.Timer.lap()`);
  await sleep(130);
  await runMain(`window.Timer.lap()`);
  await sleep(80);
  await runMain(`window.Timer.lap()`);
  await runMain(`window.Timer.toggleStart()`); // 暂停
  await sleep(120);

  // 通过侧边栏工具栏「复制分段计时」按钮一键提取纯文字到剪贴板
  lastWrittenClipboard = '';
  await runCtrl(`document.querySelector('#tools .tool[data-tid="action-timer-copy-laps"]').click()`);
  await sleep(140);

  const lines = lastWrittenClipboard.split('\n');
  assert.equal(lines.length, 3, 'Should extract 3 lap lines, got: ' + JSON.stringify(lastWrittenClipboard));
  assert.match(lines[0], /^分段 1  \d{2}:\d{2}\.\d{2}（最短）$/, 'Line 1 format mismatch: ' + lines[0]);
  assert.match(lines[1], /^分段 2  \d{2}:\d{2}\.\d{2}（最长）$/, 'Line 2 format mismatch: ' + lines[1]);
  assert.match(lines[2], /^分段 3  \d{2}:\d{2}\.\d{2}$/, 'Line 3 format mismatch: ' + lines[2]);

  // 核对提取文本与计时器分圈面板内显示的序号和时间逐条完全一致，并验证面板顶部复制按钮
  await runMain(`window.Timer.toggleLaps()`);
  await sleep(100);
  const panelInfo = await runMain(`(() => ({
    rows: [...document.querySelectorAll('.tm-lap-row')].map(r => ({
      label: r.querySelector('span').textContent.trim(),
      time: r.querySelector('time').textContent.trim(),
    })),
    headHidden: document.querySelector('.tm-laps-head').hidden,
    countText: document.querySelector('.tm-laps-count').textContent.trim(),
  }))()`);
  assert.equal(panelInfo.headHidden, false, 'Lap panel header with copy button must be visible');
  assert.equal(panelInfo.countText, '共 3 段');
  assert.equal(panelInfo.rows.length, 3);
  assert.ok(lines[0].includes(panelInfo.rows[0].time), 'Extracted lap 1 time must match timer panel');
  assert.ok(lines[1].includes(panelInfo.rows[1].time), 'Extracted lap 2 time must match timer panel');
  assert.ok(lines[2].includes(panelInfo.rows[2].time), 'Extracted lap 3 time must match timer panel');

  fs.writeFileSync(path.join(outDir, 'exam-timer-laps-copy.png'), (await mainWin.webContents.capturePage()).toPNG());

  // 点击计时器面板内复制按钮也写入一致纯文字并反馈勾选图标
  lastWrittenClipboard = '';
  await runMain(`document.querySelector('.tm-laps-copy').click()`);
  await sleep(100);
  assert.equal(lastWrittenClipboard.split('\n').length, 3, 'Panel copy button must copy all 3 laps');
  assert.equal(await runMain(`document.querySelector('.tm-laps-copy').classList.contains('copied')`), true, 'Panel copy button should flash copied state');

  // 退回白板后可将提取的纯文字直接粘贴为白板文字块
  await runMain(`window.ExamScene.close(); App.pasteAsBlock(${JSON.stringify(lastWrittenClipboard)});`);
  await sleep(100);
  const pastedOnBoard = await runMain(`App.S.doc.items.map(it => it.text).join('\\n')`);
  assert.ok(pastedOnBoard.includes('分段 1') && pastedOnBoard.includes('分段 2') && pastedOnBoard.includes('分段 3'), 'Extracted plain text must paste cleanly onto whiteboard');
  console.log('✓ 9. 计时器分段计时纯文字提取（分段 1/2/3 与面板完全一致）及复制到白板验证通过');

  // 10) 验证考场题板紧凑适配：极窄/极矮拉伸、八向边缘伸缩、全屏边界内最大范围移动 + 整块文字区全域拖动
  await runMain(`window.ExamScene.open(); window.Questions.setText('### 第1题\\n请结合基层工作实际，谈谈你对**“实干担当”**的理解。');`);
  await sleep(120);

  // 10a) 从内容区 .qb-view 正中央按下拖动，能直接拖到最左上角 (4, 4) 与最右下角 (W - w - 4, H - h - 4)
  const dragTopLeft = await runMain(`(() => {
    const fp = document.getElementById('fp-questions');
    const view = fp.querySelector('.qb-view');
    const r = view.getBoundingClientRect();
    const sx = r.left + r.width / 2, sy = r.top + r.height / 2;
    view.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, pointerType: 'mouse', clientX: sx, clientY: sy }));
    window.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: sx - 2000, clientY: sy - 2000 }));
    window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: sx - 2000, clientY: sy - 2000 }));
    const a = fp.getBoundingClientRect();
    return { x: Math.round(a.left), y: Math.round(a.top), w: Math.round(a.width), h: Math.round(a.height) };
  })()`);
  assert.equal(dragTopLeft.x, 4, 'Full-area drag from .qb-view center must reach left edge x=4, got ' + dragTopLeft.x);
  assert.equal(dragTopLeft.y, 4, 'Full-area drag from .qb-view center must reach top edge y=4, got ' + dragTopLeft.y);

  // 10b) 拉右侧边缩到极窄 90px、拉底边缩到极矮 44px
  const ultraCompact = await runMain(`(() => {
    const fp = document.getElementById('fp-questions');
    const eEdge = fp.querySelector('.fedge-e');
    const sEdge = fp.querySelector('.fedge-s');
    const er = eEdge.getBoundingClientRect();
    eEdge.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, pointerType: 'mouse', clientX: er.left, clientY: er.top + 20 }));
    window.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: er.left - 800, clientY: er.top + 20 }));
    window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: er.left - 800, clientY: er.top + 20 }));
    const narrowW = Math.round(fp.getBoundingClientRect().width);

    const sr = sEdge.getBoundingClientRect();
    sEdge.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, pointerType: 'mouse', clientX: sr.left + 20, clientY: sr.top }));
    window.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: sr.left + 20, clientY: sr.top - 800 }));
    window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: sr.left + 20, clientY: sr.top - 800 }));
    const shortH = Math.round(fp.getBoundingClientRect().height);
    return { narrowW, shortH };
  })()`);
  assert.equal(ultraCompact.narrowW, 90, 'Question board must resize down to ultra-narrow 90px');
  assert.equal(ultraCompact.shortH, 44, 'Question board must resize down to ultra-short 44px');

  // 10c) 拉成贴顶通栏与竖条形态并拖到右下角边界验证最大活动空间
  const dragBottomRight = await runMain(`(() => {
    const fp = document.getElementById('fp-questions');
    const view = fp.querySelector('.qb-view');
    const r = view.getBoundingClientRect();
    const sx = r.left + r.width / 2, sy = r.top + r.height / 2;
    view.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, pointerType: 'mouse', clientX: sx, clientY: sy }));
    window.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: sx + 2000, clientY: sy + 2000 }));
    window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: sx + 2000, clientY: sy + 2000 }));
    const a = fp.getBoundingClientRect();
    return { rightGap: Math.round(window.innerWidth - a.right), bottomGap: Math.round(window.innerHeight - a.bottom) };
  })()`);
  assert.equal(dragBottomRight.rightGap, 4, 'Full-area drag must reach right edge inset 4px');
  assert.equal(dragBottomRight.bottomGap, 4, 'Full-area drag must reach bottom edge inset 4px');

  // 截一张 112px 极窄竖条题板在左上角的视觉图供复核
  await runMain(`(() => {
    const fp = document.getElementById('fp-questions');
    const view = fp.querySelector('.qb-view');
    const r = view.getBoundingClientRect();
    view.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, pointerType: 'mouse', clientX: r.left + 20, clientY: r.top + 20 }));
    window.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: -500, clientY: -500 }));
    window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: -500, clientY: -500 }));
    const grip = fp.querySelector('.fgrip');
    const gr = grip.getBoundingClientRect();
    grip.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, pointerType: 'mouse', clientX: gr.left + 8, clientY: gr.top + 8 }));
    window.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: gr.left + 30, clientY: gr.top + 260 }));
    window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: gr.left + 30, clientY: gr.top + 260 }));
  })()`);
  await sleep(100);
  fs.writeFileSync(path.join(outDir, 'exam-question-board-narrow.png'), (await mainWin.webContents.capturePage()).toPNG());
  console.log('✓ 10. 考场题板紧凑排版、极窄 90px/极矮 44px 八向拉伸与全范围全域拖动验证通过');

  // 11) 验证考场场景库全屏仓库预览：视频在上/图片在下分栏、严格一排 4 个、由旧到新排序、自适应缩放、滚动、一键切换、视频默认自动播放、双指左右滑动切场景
  const palette = ['#2d4a7a', '#355f4b', '#6d3c52', '#7a5a2b', '#2e5d6b', '#514275', '#6b4736', '#33593a'];
  const makeSvgScene = (idx, title, bg) => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400" viewBox="0 0 640 400"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${bg}"/><stop offset="100%" stop-color="#14161a"/></linearGradient></defs><rect width="640" height="400" fill="url(#g)"/><rect x="34" y="34" width="572" height="332" rx="18" fill="none" stroke="rgba(255,255,255,0.22)" stroke-width="3"/><text x="320" y="190" fill="#ffffff" font-family="sans-serif" font-size="38" font-weight="700" text-anchor="middle">${title}</text><text x="320" y="238" fill="rgba(255,255,255,0.72)" font-family="sans-serif" font-size="22" text-anchor="middle">考场模拟背景 #${idx}</text></svg>`;
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  };
  const mockVidUrl = (fname) => {
    const fp = path.join(outDir, fname);
    if (!fs.existsSync(fp)) fs.writeFileSync(fp, Buffer.alloc(16));
    return pathToFileURL(fp).href;
  };
  const baseMs = 1700000000000;
  // 故意打乱数组顺序与名称字母序，验证前端强制按「视频在上、图片在下、由旧到新」排列
  const mockVideos = [
    { id: 'vid-new.mp4', name: 'A_最新视频考场', type: 'video', url: mockVidUrl('vid-new.mp4'), modified: baseMs + 5000 },
    { id: 'vid-old.mp4', name: 'Z_最早视频考场', type: 'video', url: mockVidUrl('vid-old.mp4'), modified: baseMs + 1000 },
    { id: 'vid-mid2.mp4', name: 'C_第三视频考场', type: 'video', url: mockVidUrl('vid-mid2.mp4'), modified: baseMs + 3000 },
    { id: 'vid-mid1.mp4', name: 'D_第二视频考场', type: 'video', url: mockVidUrl('vid-mid1.mp4'), modified: baseMs + 2000 },
    { id: 'vid-mid3.mp4', name: 'B_第四视频考场', type: 'video', url: mockVidUrl('vid-mid3.mp4'), modified: baseMs + 4000 },
  ];
  const mockImages = palette.map((bg, i) => ({
    id: `img-${String(8 - i).padStart(2, '0')}.png`,
    name: `考场图片 ${8 - i} 号厅`,
    type: 'image',
    url: makeSvgScene(8 - i, `考场图片 ${8 - i} 号厅`, bg),
    // 8 号厅最旧 (baseMs+10000)，1 号厅最新 (baseMs+17000) -> 由旧到新应为 8,7,6,5,4,3,2,1
    modified: baseMs + 10000 + i * 1000,
  }));
  // 混排传入（图片在前、视频在后）
  mockScenes = [...mockImages.slice().reverse(), ...mockVideos];

  // 记录主舞台 video.play() 调用次数以严格验证所有视频切换/新增均自动播放
  await runMain(`(() => {
    window.__stagePlayCalls = [];
    const stageVid = document.querySelector('.sc-stage video');
    stageVid.play = function () {
      window.__stagePlayCalls.push({ src: this.getAttribute('src') || '', muted: this.muted, autoplay: this.autoplay });
      return Promise.resolve();
    };
  })()`);

  await runMain(`window.ExamScene.refreshScenes()`);
  await sleep(120);
  await runMain(`document.querySelector('.sc-grid').click()`);
  await sleep(160);

  const wh1000 = await runMain(`(() => {
    const wh = document.querySelector('.sc-warehouse');
    const body = document.querySelector('.sc-wh-body');
    const vSec = document.querySelector('.sc-section-video');
    const iSec = document.querySelector('.sc-section-image');
    const vList = document.querySelector('.sc-list-video');
    const iList = document.querySelector('.sc-list-image');
    const vItems = [...vList.querySelectorAll('.sc-item')];
    const iItems = [...iList.querySelectorAll('.sc-item')];
    const fpScenes = document.getElementById('fp-scenes');
    const fpQ = document.getElementById('fp-questions');
    const fpT = document.getElementById('fp-timer');
    const whRect = wh.getBoundingClientRect();
    const vSecRect = vSec.getBoundingClientRect();
    const iSecRect = iSec.getBoundingClientRect();
    const vRects = vItems.map(el => el.getBoundingClientRect());
    const iRects = iItems.map(el => el.getBoundingClientRect());
    return {
      isOpen: window.ExamScene.isWarehouseOpen(),
      bodyClass: document.body.classList.contains('exam-warehouse-open'),
      whW: Math.round(whRect.width),
      whH: Math.round(whRect.height),
      winW: window.innerWidth,
      winH: window.innerHeight,
      zScenes: Number(getComputedStyle(fpScenes).zIndex),
      zQ: Number(getComputedStyle(fpQ).zIndex),
      zT: Number(getComputedStyle(fpT).zIndex),
      videoAboveImage: vSecRect.bottom <= iSecRect.top + 1,
      vCols: getComputedStyle(vList).gridTemplateColumns.trim().split(/\\s+/).length,
      iCols: getComputedStyle(iList).gridTemplateColumns.trim().split(/\\s+/).length,
      vIds: vItems.map(el => el.dataset.id),
      iIds: iItems.map(el => el.dataset.id),
      vRow0SameTop: new Set(vRects.slice(0, 4).map(r => Math.round(r.top))).size === 1,
      vRow1Below: vRects[4].top > vRects[0].bottom,
      iRow0SameTop: new Set(iRects.slice(0, 4).map(r => Math.round(r.top))).size === 1,
      iRow1Below: iRects[4].top > iRects[0].bottom,
      card0W: Math.round(vRects[0].width),
      card0H: Math.round(vRects[0].height),
      noHorizOverflow: body.scrollWidth <= body.clientWidth + 1,
      visibleText: wh.textContent.trim(),
      hasTitleAttr: [...wh.querySelectorAll('.sc-item')].some(el => el.hasAttribute('title')),
    };
  })()`);
  assert.equal(wh1000.isOpen, true, 'Scene warehouse must open on .sc-grid click');
  assert.equal(wh1000.bodyClass, true, 'body.exam-warehouse-open must be set');
  assert.equal(wh1000.whW, wh1000.winW, 'Warehouse overlay must fill full window width');
  assert.equal(wh1000.whH, wh1000.winH, 'Warehouse overlay must fill full window height');
  assert.ok(wh1000.zScenes > wh1000.zQ && wh1000.zScenes > wh1000.zT, 'Warehouse .fp-scenes must sit above question board & timer');
  assert.equal(wh1000.videoAboveImage, true, 'Video section must appear above Image section');
  assert.equal(wh1000.vCols, 4, 'Video section grid must have strictly 4 columns');
  assert.equal(wh1000.iCols, 4, 'Image section grid must have strictly 4 columns');
  assert.deepEqual(wh1000.vIds, ['vid-old.mp4', 'vid-mid1.mp4', 'vid-mid2.mp4', 'vid-mid3.mp4', 'vid-new.mp4'], 'Videos must be sorted strictly oldest -> newest');
  assert.deepEqual(wh1000.iIds, ['img-08.png', 'img-07.png', 'img-06.png', 'img-05.png', 'img-04.png', 'img-03.png', 'img-02.png', 'img-01.png'], 'Images must be sorted strictly oldest -> newest');
  assert.equal(wh1000.vRow0SameTop, true);
  assert.equal(wh1000.vRow1Below, true);
  assert.equal(wh1000.iRow0SameTop, true);
  assert.equal(wh1000.iRow1Below, true);
  assert.equal(wh1000.noHorizOverflow, true, 'Warehouse must not overflow horizontally');
  assert.equal(wh1000.visibleText, '', 'Warehouse must display zero text/filenames for privacy');
  assert.equal(wh1000.hasTitleAttr, false, 'Scene cards must not expose filenames via native title tooltip');

  fs.writeFileSync(path.join(outDir, 'exam-scene-warehouse-1000x700.png'), (await mainWin.webContents.capturePage()).toPNG());

  // 缩小窗口到 720x460：验证视频/图片分栏仍严格一排 4 个、卡片按窗口等比缩小、且垂直可滚动
  mainWin.setContentSize(720, 460);
  await sleep(180);
  const whSmall = await runMain(`(() => {
    const body = document.querySelector('.sc-wh-body');
    const vList = document.querySelector('.sc-list-video');
    const iList = document.querySelector('.sc-list-image');
    const v0 = vList.querySelectorAll('.sc-item')[0].getBoundingClientRect();
    const v3 = vList.querySelectorAll('.sc-item')[3].getBoundingClientRect();
    body.scrollTop = body.scrollHeight;
    return {
      vCols: getComputedStyle(vList).gridTemplateColumns.trim().split(/\\s+/).length,
      iCols: getComputedStyle(iList).gridTemplateColumns.trim().split(/\\s+/).length,
      card0W: Math.round(v0.width),
      card0H: Math.round(v0.height),
      sameRow0: Math.abs(v0.top - v3.top) <= 1,
      noHorizOverflow: body.scrollWidth <= body.clientWidth + 1,
      canScroll: body.scrollHeight > body.clientHeight && body.scrollTop > 0,
    };
  })()`);
  assert.equal(whSmall.vCols, 4);
  assert.equal(whSmall.iCols, 4);
  assert.equal(whSmall.sameRow0, true);
  assert.ok(whSmall.card0W < wh1000.card0W && whSmall.card0H < wh1000.card0H, 'Cards must adaptively shrink with window size');
  assert.equal(whSmall.noHorizOverflow, true);
  assert.equal(whSmall.canScroll, true, 'Warehouse body must scroll vertically when rows exceed viewport');
  fs.writeFileSync(path.join(outDir, 'exam-scene-warehouse-720x460.png'), (await mainWin.webContents.capturePage()).toPNG());

  // 11b) 验证所有视频（手动暂停后再切换、按钮切换、新加入视频）均直接默认自动播放
  mainWin.setContentSize(1000, 700);
  await sleep(140);
  // 点击第 2 个视频卡片 -> 关闭仓库并直接自动播放
  await runMain(`window.__stagePlayCalls = []; document.querySelectorAll('.sc-list-video .sc-item')[1].click();`);
  await sleep(100);
  const pickVid = await runMain(`({
    isOpen: window.ExamScene.isWarehouseOpen(),
    savedCurrent: window.Store.pref('scenes').current,
    playCalls: window.__stagePlayCalls,
    playIconPause: document.querySelector('.sc-play i').className.includes('ti-player-pause'),
  })`);
  assert.equal(pickVid.isOpen, false);
  assert.equal(pickVid.savedCurrent, 'vid-mid1.mp4');
  assert.ok(pickVid.playCalls.length >= 1 && pickVid.playCalls[pickVid.playCalls.length - 1].src.endsWith('vid-mid1.mp4'), 'Picked video must autoplay immediately');
  assert.equal(pickVid.playIconPause, true, 'Play icon must show pause (playing) state');

  // 手动点击暂停后，再点击「下一个」切到第 3 个视频 -> 依然恢复默认自动播放
  await runMain(`document.querySelector('.sc-play').click(); window.__stagePlayCalls = []; document.querySelector('.sc-next').click();`);
  await sleep(100);
  const nextVid = await runMain(`({
    savedCurrent: window.Store.pref('scenes').current,
    playCalls: window.__stagePlayCalls,
    playIconPause: document.querySelector('.sc-play i').className.includes('ti-player-pause'),
  })`);
  assert.equal(nextVid.savedCurrent, 'vid-mid2.mp4');
  assert.ok(nextVid.playCalls.length >= 1 && nextVid.playCalls[nextVid.playCalls.length - 1].src.endsWith('vid-mid2.mp4'), 'Switched video must autoplay even if previous video was paused');
  assert.equal(nextVid.playIconPause, true);

  // 再次手动暂停后，新加入一个视频 -> 排在视频栏最后（最新）且立即默认自动播放
  const brandNewVid = { id: 'vid-brand-new.mp4', name: '00_刚导入新视频', type: 'video', url: mockVidUrl('vid-brand-new.mp4'), modified: baseMs + 99999 };
  pendingChooseResult = { added: [brandNewVid.id], scenes: [...mockScenes, brandNewVid] };
  await runMain(`document.querySelector('.sc-play').click(); window.__stagePlayCalls = []; document.querySelector('.sc-add').click();`);
  await sleep(140);
  const addedVid = await runMain(`({
    savedCurrent: window.Store.pref('scenes').current,
    playCalls: window.__stagePlayCalls,
    playIconPause: document.querySelector('.sc-play i').className.includes('ti-player-pause'),
  })`);
  assert.equal(addedVid.savedCurrent, 'vid-brand-new.mp4');
  assert.ok(addedVid.playCalls.length >= 1 && addedVid.playCalls[addedVid.playCalls.length - 1].src.endsWith('vid-brand-new.mp4'), 'Newly added video must autoplay immediately');
  assert.equal(addedVid.playIconPause, true);

  // 11c) 验证在考场场景任意窗口尺寸下，双指左右滑动切换上下场景（含 macOS 惯性防连跳 + 垂直/捏合不误触）
  // 当前在最后一个视频 vid-brand-new.mp4 (index 5)，下一个(index 6) 是最旧图片 img-08.png
  // 先在 1000x700 窗口下模拟双指向左滑（含惯性尾流）-> 仅前进 1 个到 img-08.png
  await runMain(`(() => {
    const sc = document.querySelector('.sc');
    for (const dx of [20, 32, 24, 16, 10, 5]) {
      sc.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaX: dx, deltaY: 2 }));
    }
  })()`);
  await sleep(60);
  assert.equal(await runMain(`window.Store.pref('scenes').current`), 'img-08.png', 'Two-finger swipe left with inertia must advance exactly +1 scene');

  // 垂直滑动与捏合缩放不应误切场景
  await runMain(`(() => {
    const sc = document.querySelector('.sc');
    sc.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaX: 3, deltaY: 60 }));
    sc.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaX: 90, deltaY: 0, ctrlKey: true }));
  })()`);
  await sleep(60);
  assert.equal(await runMain(`window.Store.pref('scenes').current`), 'img-08.png', 'Vertical scroll and pinch-zoom must not switch scene');

  // 缩成小窗口 720x460 后，等待惯性冷却 260ms，双指向右滑 -> 返回上一个视频 vid-brand-new.mp4 并自动播放
  mainWin.setContentSize(720, 460);
  await sleep(280);
  await runMain(`(() => {
    window.__stagePlayCalls = [];
    const sc = document.querySelector('.sc');
    for (const dx of [-18, -26, -16, -8]) {
      sc.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaX: dx, deltaY: 1 }));
    }
  })()`);
  await sleep(80);
  const afterSwipeBack = await runMain(`({
    savedCurrent: window.Store.pref('scenes').current,
    playCalls: window.__stagePlayCalls,
  })`);
  assert.equal(afterSwipeBack.savedCurrent, 'vid-brand-new.mp4', 'Two-finger swipe right in small window must go back exactly -1 scene');
  assert.ok(afterSwipeBack.playCalls.length >= 1 && afterSwipeBack.playCalls[afterSwipeBack.playCalls.length - 1].src.endsWith('vid-brand-new.mp4'), 'Swiping back to video scene must autoplay it');

  // 再次打开仓库，验证新加入的视频排在视频栏最后，且点击右上角「刷新」按钮可立即同步外部放入文件夹的新素材
  mainWin.setContentSize(1000, 700);
  await sleep(120);
  await runMain(`window.ExamScene.openWarehouse()`);
  await sleep(100);
  const lastVidId = await runMain(`(() => {
    const els = [...document.querySelectorAll('.sc-list-video .sc-item')];
    return els[els.length - 1]?.dataset.id;
  })()`);
  assert.equal(lastVidId, 'vid-brand-new.mp4', 'Newly added video must sit at the end (newest) of Video section');

  // 模拟点击右上角「打开场景文件夹」按钮，以及往场景文件夹放入新视频后点击「刷新」按钮
  await runMain(`document.querySelector('.sc-wh-folder').click()`);
  await sleep(60);
  assert.equal(openSceneDirCalls, 1, 'Clicking warehouse folder button must invoke scenes:openDir IPC');

  mockScenes = [
    ...mockScenes,
    { id: 'vid-folder-drop.mp4', name: '外部文件夹新增视频', type: 'video', url: mockVidUrl('vid-folder-drop.mp4') + '?v=12345', modified: baseMs + 120000 },
  ];
  await runMain(`document.querySelector('.sc-wh-refresh').click()`);
  await sleep(120);
  const afterRefresh = await runMain(`(() => ({
    folderVisible: !!document.querySelector('.sc-wh-folder'),
    btnVisible: !!document.querySelector('.sc-wh-refresh'),
    totalCount: document.querySelectorAll('.sc-warehouse .sc-item').length,
    videoIds: [...document.querySelectorAll('.sc-list-video .sc-item')].map(el => el.dataset.id),
    visibleText: document.querySelector('.sc-warehouse').textContent.trim(),
  }))()`);
  assert.equal(afterRefresh.folderVisible, true, 'Open-folder button must exist in warehouse top-right bar');
  assert.equal(afterRefresh.btnVisible, true, 'Refresh button must exist in warehouse top-right bar');
  assert.equal(afterRefresh.totalCount, 15, 'Warehouse total items must update to 15 after clicking refresh');
  assert.equal(afterRefresh.videoIds[afterRefresh.videoIds.length - 1], 'vid-folder-drop.mp4', 'Folder-added video must appear immediately at end of Video section after refresh');
  assert.equal(afterRefresh.visibleText, '', 'Warehouse must remain completely text-free after refresh');
  fs.writeFileSync(path.join(outDir, 'exam-scene-warehouse-refresh-1000x700.png'), (await mainWin.webContents.capturePage()).toPNG());

  await runMain(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }))`);
  await sleep(100);
  assert.equal(await runMain(`window.ExamScene.isWarehouseOpen()`), false, 'Escape must close warehouse');
  assert.equal(await runMain(`window.ExamScene.isActive()`), true, 'First Escape from warehouse must keep Exam Scene open');

  // 11d) 验证双指捏合（ctrlKey + deltaY > 0）返回全屏场景仓库、双指放大（ctrlKey + deltaY < 0）回到考场场景（光标在题板上同样生效）
  await sleep(280);
  await runMain(`(() => {
    const q = document.getElementById('fp-questions');
    for (const dy of [8, 10, 12, 6]) {
      q.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, ctrlKey: true, deltaY: dy }));
    }
  })()`);
  await sleep(100);
  assert.equal(await runMain(`window.ExamScene.isWarehouseOpen()`), true, 'Two-finger pinch-in must open full-screen scene warehouse');
  assert.equal(await runMain(`window.Store.pref('scenes').current`), 'vid-brand-new.mp4', 'Pinch-in must not switch current scene');

  // 反向双指放大（张开）-> 立即关闭场景仓库回到考场并恢复当前视频自动播放
  await runMain(`(() => {
    window.__stagePlayCalls = [];
    const wh = document.querySelector('.sc-warehouse');
    for (const dy of [-9, -11, -10]) {
      wh.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, ctrlKey: true, deltaY: dy }));
    }
  })()`);
  await sleep(100);
  const afterSpread = await runMain(`({
    isOpen: window.ExamScene.isWarehouseOpen(),
    examActive: window.ExamScene.isActive(),
    savedCurrent: window.Store.pref('scenes').current,
    playCalls: window.__stagePlayCalls,
  })`);
  assert.equal(afterSpread.isOpen, false, 'Two-finger spread-out must close warehouse and return to exam scene');
  assert.equal(afterSpread.examActive, true, 'Exam scene must remain active after spread-out');
  assert.equal(afterSpread.savedCurrent, 'vid-brand-new.mp4', 'Spread-out must keep current scene intact');
  assert.ok(afterSpread.playCalls.length >= 1 && afterSpread.playCalls[afterSpread.playCalls.length - 1].src.endsWith('vid-brand-new.mp4'), 'Returning to video exam scene via spread-out must resume autoplay');
  console.log('✓ 11. 考场场景仓库分栏(纯图4列)、打开文件夹与刷新、视频自动播放、双指左右切场景与双指捏合/放大进出仓库验证通过');

  assert.deepEqual(errors, [], 'Zero console errors expected');
  console.log('\nALL TOOLBAR TIMER TOOLS + CONTEXT MENU + QUESTION MARKDOWN/COMPACT + RECORDING + LAP COPY + SCENE WAREHOUSE TESTS PASSED!');
  app.exit(0);
}).catch((err) => {
  console.error('TEST FAILED:', err);
  app.exit(1);
});
