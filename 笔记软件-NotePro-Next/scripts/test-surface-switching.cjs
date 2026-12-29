/* 端到端矩阵验证：思维导图（主界面） / 上课白板（批改二级界面） / 考场场景 / 视频播放器 / PDF 资料库 / 内置浏览器 任意直达互斥与万能 ESC 统一返回主界面 */
const path = require('path');
const fs = require('fs');
const assert = require('assert');
const { app, BrowserWindow, WebContentsView, session, ipcMain, Menu, clipboard } = require('electron');

const ROOT = path.resolve(__dirname, '..');
const WORK = path.join(ROOT, 'work', 'surface-switch-test');
fs.rmSync(WORK, { recursive: true, force: true });
fs.mkdirSync(WORK, { recursive: true });
app.setPath('userData', path.join(WORK, 'userdata'));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browserMod = require(path.join(ROOT, 'src', 'browser', 'incognito.js'));

let win = null;

function registerMockIpc() {
  const mockMp4 = path.join(WORK, 'mock.mp4');
  fs.writeFileSync(mockMp4, Buffer.alloc(16));
  const fakeVideo = {
    id: 'vid-1',
    name: 'mock.mp4',
    url: 'file://' + mockMp4,
    path: mockMp4,
    duration: 12,
    size: 1024,
  };
  const notesMap = new Map();
  const mindsMap = new Map();
  ipcMain.handle('notes:list', () => [...notesMap.values()].map((d) => ({ id: d.id, title: d.title, modified: d.modified || Date.now() })));
  ipcMain.handle('notes:load', (_e, id) => notesMap.get(id) || null);
  ipcMain.handle('notes:save', (_e, doc) => { if (doc && doc.id) notesMap.set(doc.id, JSON.parse(JSON.stringify(doc))); return true; });
  ipcMain.on('notes:saveSync', (e, doc) => { if (doc && doc.id) notesMap.set(doc.id, JSON.parse(JSON.stringify(doc))); e.returnValue = true; });
  ipcMain.handle('notes:remove', (_e, id) => { notesMap.delete(id); return true; });
  ipcMain.handle('notes:getDir', () => ({ dir: WORK, shortName: 'NotePro-Next', isCustomDir: false }));
  ipcMain.handle('minds:list', () => [...mindsMap.values()].map((d) => ({ id: d.id, title: d.title, modified: d.modified || Date.now() })));
  ipcMain.handle('minds:load', (_e, id) => mindsMap.get(id) || null);
  ipcMain.handle('minds:save', (_e, doc) => { if (doc && doc.id) mindsMap.set(doc.id, JSON.parse(JSON.stringify(doc))); return doc; });
  ipcMain.on('minds:saveSync', (e, doc) => { if (doc && doc.id) mindsMap.set(doc.id, JSON.parse(JSON.stringify(doc))); e.returnValue = true; });
  ipcMain.handle('minds:remove', (_e, id) => { mindsMap.delete(id); return true; });
  ipcMain.handle('minds:getDir', () => ({ dir: WORK, shortName: 'minds', isCustomDir: false }));
  ipcMain.handle('fonts:list', () => []);
  ipcMain.handle('app:stale', () => false);
  ipcMain.handle('win:ratio', () => false);
  ipcMain.handle('win:size', () => true);
  ipcMain.handle('scenes:list', () => []);
  ipcMain.handle('pdf:list', () => []);
  ipcMain.handle('rec:status', () => ({ state: 'idle', mode: '', dir: WORK, isCustomDir: false, audioDir: WORK, isCustomAudioDir: false, latest: fakeVideo }));
  ipcMain.handle('rec:list', () => [fakeVideo]);
  ipcMain.handle('rec:latest', () => fakeVideo);
  ipcMain.handle('rec:poster', () => '');
  ipcMain.handle('rec:getDir', () => ({ dir: WORK, isCustomDir: false }));
  ipcMain.handle('audio:list', () => []);
  ipcMain.handle('audio:getDir', () => ({ dir: WORK, isCustomDir: false }));
  ipcMain.handle('clip:text', () => '');
  ipcMain.handle('clip:pdfFiles', () => []);
  ipcMain.on('keys:set', () => {});
  ipcMain.on('ctrl:state', () => {});
  ipcMain.on('vp:time', () => {});
}

async function getActiveSurface() {
  return win.webContents.executeJavaScript(`(() => {
    const st = window.App.getControllerState();
    return {
      mind: !!window.MindSpace?.isActive?.(),
      board: !!window.App?.isBoardActive?.(),
      boardState: !!st.boardActive,
      exam: !!window.ExamScene?.isActive?.(),
      player: !!window.VideoPlayer?.active?.(),
      pdf: !!window.PdfPreview?.active?.(),
      browser: !!window.IncognitoBrowser?.active?.(),
      selCount: window.MindSpace?.getState?.().selCount || 0,
      tool: window.App.S.tool,
      timerVis: !!window.Float?.isVisible?.('timer'),
      qVis: !!window.Float?.isVisible?.('questions'),
      docId: window.App.S.doc ? window.App.S.doc.id : '',
      activeTag: document.activeElement ? document.activeElement.tagName : '',
    };
  })()`);
}

async function fireKey(opts, targetExpr = '(document.activeElement || document.body)') {
  await win.webContents.executeJavaScript(`(() => {
    const t = ${targetExpr} || document.body;
    t.dispatchEvent(new KeyboardEvent('keydown', Object.assign({ bubbles: true, cancelable: true }, ${JSON.stringify(opts)})));
    return true;
  })()`);
  await sleep(90);
}

app.whenReady().then(async () => {
  try {
    registerMockIpc();
    browserMod.register({ app, ipcMain, WebContentsView, session, Menu, clipboard }, () => win);

    win = new BrowserWindow({
      width: 1200,
      height: 800,
      show: true,
      webPreferences: {
        preload: path.join(ROOT, 'preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    const errors = [];
    win.webContents.on('console-message', (_e, level, msg) => {
      if (level >= 3) errors.push(msg);
    });
    await win.loadFile(path.join(ROOT, 'src', 'index.html'));
    await sleep(600);

    // 1. 启动默认直接落在思维导图主界面，且原槽位已改为「上课白板」
    let s = await getActiveSurface();
    assert.strictEqual(s.mind, true, '冷启动应默认进入思维导图主界面');
    assert.strictEqual(s.board, false, '冷启动不应处于上课白板');
    assert.strictEqual(s.boardState, false, '控制器状态 boardActive 应为 false');

    const boardToolInfo = await win.webContents.executeJavaScript(`(() => {
      const st = window.App.getControllerState();
      const t = st.tools.find(x => x.id === 'action-mind-space');
      const sc = st.shortcuts.find(x => x.id === 'toggleMindSpace');
      const nonToolShortcuts = st.shortcuts.filter(x => !x.isTool && !x.archived);
      return {
        name: t && t.name,
        icon: t && t.icon,
        scLabel: sc && sc.label,
        scDef: sc && sc.def,
        scCombo: sc && sc.combo,
        nonToolIds: nonToolShortcuts.map(x => x.id),
      };
    })()`);
    assert.strictEqual(boardToolInfo.name, '上课白板', '槽位按钮名称应更新为上课白板');
    assert.strictEqual(boardToolInfo.icon, 'ti-chalkboard', '槽位按钮图标应更新为白板图标');
    assert.strictEqual(boardToolInfo.scLabel, '切换上课白板', '快捷键说明应更新为切换上课白板');
    assert.strictEqual(boardToolInfo.scDef, '', '默认应已彻底取消 Cmd+` 快捷键');
    assert.strictEqual(boardToolInfo.scCombo, '', '启动后 toggleMindSpace 不应绑定 Cmd+`');
    assert.ok(boardToolInfo.nonToolIds.includes('returnHome'), '应收录返回思维导图快捷键');
    assert.ok(boardToolInfo.nonToolIds.includes('toggleQuestions'), '应收录显示/隐藏题本快捷键');
    assert.ok(boardToolInfo.nonToolIds.includes('timerToggleStart'), '应收录计时控制快捷键');
    assert.ok(boardToolInfo.nonToolIds.includes('insertPdfBoard'), '应收录插入 PDF 到白板快捷键');
    assert.ok(!boardToolInfo.nonToolIds.some(id => id.startsWith('tool:')), '非工具栏快捷键列表不应包含任何 tool:*');

    // 验证按 Cmd+` 不会触发切换白板（仍停留在思维导图主界面）
    await fireKey({ key: '`', code: 'Backquote', metaKey: true });
    s = await getActiveSurface();
    assert.strictEqual(s.mind, true, '按 Cmd+` 不应再离开思维导图主界面');
    assert.strictEqual(s.board, false, '按 Cmd+` 不应再切到上课白板');
    console.log('✓ 1. 冷启动默认思维导图、取消 Cmd+` 与全部非工具栏快捷键收录验证通过');

    // 绑定清晰的槽位单键：钢笔=Digit1, 考场=Digit2, 上课白板=KeyW, 视频=KeyV, PDF=KeyP, 浏览器=KeyB, 镭射=KeyL
    await win.webContents.executeJavaScript(`(() => {
      const st = window.App.getControllerState();
      const bind = (pred, code, label) => {
        const idx = st.tools.findIndex(pred);
        if (idx >= 0) window.App.handleControllerCommand({ type: 'slotKey:set', index: idx, code, label });
      };
      bind((t) => t.id === 'pen1', 'Digit1', '1');
      bind((t) => t.id === 'exam', 'Digit2', '2');
      bind((t) => t.action === 'toggleMindSpace', 'KeyW', 'W');
      bind((t) => t.action === 'openPlayer', 'KeyV', 'V');
      bind((t) => t.action === 'pdfLibrary', 'KeyP', 'P');
      bind((t) => t.action === 'toggleBrowser', 'KeyB', 'B');
      bind((t) => t.id === 'laser', 'KeyL', 'L');
      return true;
    })()`);

    // 2. 思维导图（主界面）内按 ESC：只清内部状态（编辑/选中/浮窗），绝不退出思维导图
    await fireKey({ key: 'Escape', code: 'Escape' });
    s = await getActiveSurface();
    assert.strictEqual(s.mind, true, '导图空闲态按 ESC 应稳稳停留在思维导图');

    await fireKey({ key: 'ArrowRight', code: 'ArrowRight' });
    s = await getActiveSurface();
    assert.ok(s.selCount >= 1, '按方向键应选中导图节点');
    await fireKey({ key: 'Escape', code: 'Escape' });
    s = await getActiveSurface();
    assert.strictEqual(s.mind, true, '导图选中节点按 ESC 不应退出导图');
    assert.strictEqual(s.selCount, 0, '导图选中节点按 ESC 应清空选中');

    await win.webContents.executeJavaScript(`(() => { window.Float.show('timer'); return true; })()`);
    await sleep(60);
    assert.strictEqual((await getActiveSurface()).timerVis, true, '导图主界面可正常弹出独立计时器浮窗');
    await fireKey({ key: 'Escape', code: 'Escape' });
    s = await getActiveSurface();
    assert.strictEqual(s.timerVis, false, '导图主界面按 ESC 应关闭独立计时器浮窗');
    assert.strictEqual(s.mind, true, '关闭浮窗后仍停留在思维导图主界面');
    console.log('✓ 2. 思维导图主界面按 ESC 分层清状态且永不退出验证通过');

    // 3. 思维导图 <-> 上课白板 切换 + 上课白板按 ESC 逐层清状态最终回思维导图
    await fireKey({ key: 'w', code: 'KeyW' });
    s = await getActiveSurface();
    assert.strictEqual(s.board, true, '导图按白板槽位单键 W 应进入上课白板');
    assert.strictEqual(s.mind, false, '进入上课白板后导图应关闭');
    assert.strictEqual(s.boardState, true, '控制器 boardActive 应为 true');

    await fireKey({ key: 'w', code: 'KeyW' });
    s = await getActiveSurface();
    assert.strictEqual(s.mind, true, '上课白板再按一次 W 应一键返回思维导图');
    assert.strictEqual(s.board, false);

    // 导图直接按钢笔单键 1 -> 直达白板并切钢笔 -> 开计时器 + 切白板镭射 -> 连续 3 次 ESC 逐层退回思维导图
    await fireKey({ key: '1', code: 'Digit1' });
    s = await getActiveSurface();
    assert.strictEqual(s.board, true, '导图按书写工具单键 1 应直达上课白板');
    assert.strictEqual(s.tool, 'pen1');

    await win.webContents.executeJavaScript(`(() => { window.Float.show('timer'); window.App.setTool('laser'); return true; })()`);
    await sleep(60);
    await fireKey({ key: 'Escape', code: 'Escape' });
    s = await getActiveSurface();
    assert.strictEqual(s.timerVis, false, '白板第 1 次 ESC 应先关浮窗');
    assert.strictEqual(s.board, true, '关浮窗后仍留在上课白板');

    await fireKey({ key: 'Escape', code: 'Escape' });
    s = await getActiveSurface();
    assert.strictEqual(s.tool, 'pen1', '白板第 2 次 ESC 应退出白板原生镭射回到钢笔');
    assert.strictEqual(s.board, true, '退镭射后仍留在上课白板');

    await fireKey({ key: 'Escape', code: 'Escape' });
    s = await getActiveSurface();
    assert.strictEqual(s.mind, true, '白板干净态按 ESC 应退回思维导图主界面');
    assert.strictEqual(s.board, false);
    console.log('✓ 3. 导图 <-> 白板切换与白板 ESC 分层回导图验证通过');

    // 4. 导图 -> 考场（单键 2）-> 题本聚焦按 Cmd+` 不误触 -> 在设置里自定义组合键 Shift+Mod+K 后题本聚焦也能穿透直达白板 -> 单键互切视频/PDF/浏览器
    await fireKey({ key: '2', code: 'Digit2' });
    s = await getActiveSurface();
    assert.strictEqual(s.exam, true, '导图按槽位单键 2 应直达考场场景');
    assert.strictEqual(s.mind, false, '进考场后导图必须关闭');
    assert.notStrictEqual(s.activeTag, 'TEXTAREA', '进入考场场景不应强抢焦点到题本输入框');

    await win.webContents.executeJavaScript(`(() => { document.querySelector('#fp-questions textarea')?.focus(); return true; })()`);
    await fireKey({ key: '`', code: 'Backquote', metaKey: true }, `document.querySelector('#fp-questions textarea')`);
    s = await getActiveSurface();
    assert.strictEqual(s.exam, true, '考场内按 Cmd+` 不应触发切换白板');

    // 通过快捷键设置自定义 toggleMindSpace 为 Shift+Mod+K，验证穿透直达后再清空恢复默认
    await win.webContents.executeJavaScript(`window.App.handleControllerCommand({ type: 'key:set', id: 'toggleMindSpace', combo: 'Shift+Mod+K' })`);
    await fireKey({ key: 'k', code: 'KeyK', metaKey: true, shiftKey: true }, `document.querySelector('#fp-questions textarea')`);
    s = await getActiveSurface();
    assert.strictEqual(s.board, true, '自定义组合键在考场题本聚焦打字时应穿透直达上课白板');
    assert.strictEqual(s.exam, false, '切到白板后考场必须关闭');
    await win.webContents.executeJavaScript(`window.App.handleControllerCommand({ type: 'key:set', id: 'toggleMindSpace', combo: '' })`);

    await fireKey({ key: 'v', code: 'KeyV' });
    s = await getActiveSurface();
    assert.strictEqual(s.player, true, '白板按 V 应打开视频播放器');
    assert.strictEqual(s.board, false);

    await fireKey({ key: '2', code: 'Digit2' }, `document.getElementById('video-player')`);
    s = await getActiveSurface();
    assert.strictEqual(s.exam, true, '视频播放器内按 2 应直接切到考场场景');
    assert.strictEqual(s.player, false);

    await fireKey({ key: 'p', code: 'KeyP' });
    s = await getActiveSurface();
    assert.strictEqual(s.pdf, true, '考场内按 P 应直接切到 PDF 资料库');
    assert.strictEqual(s.exam, false);

    await fireKey({ key: 'b', code: 'KeyB' }, `document.getElementById('pdf')`);
    await sleep(250);
    s = await getActiveSurface();
    assert.strictEqual(s.browser, true, 'PDF 资料库内按 B 应直接切到内置浏览器');
    assert.strictEqual(s.pdf, false);
    console.log('✓ 4. 导图 / 白板 / 考场 / 视频 / PDF / 浏览器 全矩阵无缝互切与互斥通过');

    // 5. 任何二级界面按 ESC / 再按自身键退出，即便是从白板进入的，一律统一回思维导图主界面
    await fireKey({ key: 'Escape', code: 'Escape' });
    await sleep(120);
    s = await getActiveSurface();
    assert.strictEqual(s.browser, false, '浏览器按 ESC 应关闭');
    assert.strictEqual(s.mind, true, '浏览器按 ESC 应统一回到思维导图主界面');

    // 从白板进入考场 -> 再按考场键 2 退出 -> 回思维导图
    await fireKey({ key: 'w', code: 'KeyW' });
    assert.strictEqual((await getActiveSurface()).board, true);
    await fireKey({ key: '2', code: 'Digit2' });
    assert.strictEqual((await getActiveSurface()).exam, true);
    await fireKey({ key: '2', code: 'Digit2' });
    s = await getActiveSurface();
    assert.strictEqual(s.exam, false);
    assert.strictEqual(s.mind, true, '从白板进考场后关闭考场应统一回到思维导图主界面');

    // 从白板进入视频 -> 按 ESC 退出 -> 回思维导图
    await fireKey({ key: 'w', code: 'KeyW' });
    await fireKey({ key: 'v', code: 'KeyV' });
    assert.strictEqual((await getActiveSurface()).player, true);
    await fireKey({ key: 'Escape', code: 'Escape' }, `document.getElementById('video-player')`);
    s = await getActiveSurface();
    assert.strictEqual(s.player, false);
    assert.strictEqual(s.mind, true, '从白板进视频后按 ESC 退出应统一回到思维导图主界面');

    // 从白板进入 PDF -> 按 ESC 退出 -> 回思维导图
    await fireKey({ key: 'w', code: 'KeyW' });
    await fireKey({ key: 'p', code: 'KeyP' });
    assert.strictEqual((await getActiveSurface()).pdf, true);
    await fireKey({ key: 'Escape', code: 'Escape' }, `document.getElementById('pdf')`);
    s = await getActiveSurface();
    assert.strictEqual(s.pdf, false);
    assert.strictEqual(s.mind, true, '从白板进 PDF 后按 ESC 退出应统一回到思维导图主界面');
    console.log('✓ 5. 考场 / 视频 / PDF / 浏览器 关闭后一律统一回思维导图主界面通过');

    // 6. 新建笔记默认回导图；侧边栏切换已有笔记保持当前所在界面（在白板仍留白板，在导图仍留导图）
    const note1Id = (await getActiveSurface()).docId;
    await fireKey({ key: 'w', code: 'KeyW' });
    assert.strictEqual((await getActiveSurface()).board, true, '新建前先切到上课白板');
    await win.webContents.executeJavaScript(`window.App.handleControllerCommand({ type: 'sidebar:noteNew' })`);
    await sleep(160);
    s = await getActiveSurface();
    const note2Id = s.docId;
    assert.notStrictEqual(note2Id, note1Id, '新建笔记应生成新文档');
    assert.strictEqual(s.mind, true, '在白板里新建笔记后应默认落到思维导图主界面');

    // 切到白板，再通过侧边栏切回第 1 篇笔记 -> 保持在上课白板
    await win.webContents.executeJavaScript(`window.App.handleControllerCommand({ type: 'mind:close' })`);
    await sleep(100);
    assert.strictEqual((await getActiveSurface()).board, true, '控制器 mind:close 按钮应进入上课白板');
    await win.webContents.executeJavaScript(`window.App.handleControllerCommand({ type: 'sidebar:noteOpen', id: ${JSON.stringify(note1Id)} })`);
    await sleep(160);
    s = await getActiveSurface();
    assert.strictEqual(s.docId, note1Id, '应成功切回第 1 篇笔记');
    assert.strictEqual(s.board, true, '在上课白板切换已有笔记时应保持在上课白板');

    // 点控制器白板栏「← 导图」(surface:home) 回到导图，再切回第 2 篇笔记 -> 保持在导图
    await win.webContents.executeJavaScript(`window.App.handleControllerCommand({ type: 'surface:home' })`);
    await sleep(100);
    assert.strictEqual((await getActiveSurface()).mind, true, '控制器 surface:home 应返回思维导图主界面');
    await win.webContents.executeJavaScript(`window.App.handleControllerCommand({ type: 'sidebar:noteOpen', id: ${JSON.stringify(note2Id)} })`);
    await sleep(160);
    s = await getActiveSurface();
    assert.strictEqual(s.docId, note2Id);
    assert.strictEqual(s.mind, true, '在思维导图切换已有笔记时应保持在思维导图');
    console.log('✓ 6. 新建笔记默认回导图、切换已有笔记保持当前界面与控制器对称切面命令通过');

    // 7. 伴生控制器「杂项与设置」面板直接内嵌全部非工具栏快捷键设置（不含工具栏单键）且支持原地录制
    const ctrlStateSnapshot = await win.webContents.executeJavaScript(`window.App.getControllerState()`);
    const sentKeyCmds = [];
    ipcMain.handle('ctrl:status', () => ({ state: ctrlStateSnapshot, connected: true, pinned: false }));
    ipcMain.handle('ctrl:cmd', (_e, cmd) => { sentKeyCmds.push(cmd); return { ok: true }; });
    ipcMain.handle('ctrl:setHeight', () => true);
    const ctrlWin = new BrowserWindow({
      width: 560,
      height: 620,
      show: false,
      webPreferences: {
        preload: path.join(ROOT, 'controller', 'preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    ctrlWin.webContents.on('console-message', (_e, level, msg) => {
      if (level >= 3) errors.push('[ctrl] ' + msg);
    });
    await ctrlWin.loadFile(path.join(ROOT, 'controller', 'index.html'));
    await sleep(300);
    await ctrlWin.webContents.executeJavaScript(`document.getElementById('btn-more').click(); true`);
    await sleep(100);
    const moreKeysInfo = await ctrlWin.webContents.executeJavaScript(`(() => {
      const sec = document.querySelector('#panel .kp-section');
      const rows = [...document.querySelectorAll('#panel .kp-section .kp-row')];
      const ids = rows.map(r => r.dataset.scId);
      const toggleRow = rows.find(r => r.dataset.scId === 'toggleMindSpace');
      const hasOldKeysBtn = !!document.querySelector('#panel [data-open="keys"]');
      return {
        hasSec: !!sec,
        rowCount: rows.length,
        hasToolRow: ids.some(id => id && id.startsWith('tool:')),
        hasReturnHome: ids.includes('returnHome'),
        hasTimerStart: ids.includes('timerToggleStart'),
        hasNewNote: ids.includes('newNote'),
        hasRelaunch: ids.includes('relaunch'),
        toggleBoardKeyText: toggleRow ? toggleRow.querySelector('.kp-key')?.textContent : '',
        hasOldKeysBtn,
      };
    })()`);
    assert.strictEqual(moreKeysInfo.hasSec, true, '「杂项与设置」应直接内嵌快捷键设置区 .kp-section');
    assert.ok(moreKeysInfo.rowCount >= 30, '应列出全部非工具栏快捷键，当前仅 ' + moreKeysInfo.rowCount);
    assert.strictEqual(moreKeysInfo.hasToolRow, false, '「杂项与设置」快捷键区不得包含任何工具栏快捷键');
    assert.strictEqual(moreKeysInfo.hasReturnHome, true, '应包含返回思维导图快捷键');
    assert.strictEqual(moreKeysInfo.hasTimerStart, true, '应包含计时控制快捷键');
    assert.strictEqual(moreKeysInfo.hasNewNote, true, '应包含新建笔记快捷键');
    assert.strictEqual(moreKeysInfo.hasRelaunch, true, '应包含重启软件快捷键');
    assert.strictEqual(moreKeysInfo.toggleBoardKeyText, '无', '切换上课白板默认快捷键显示应为“无”（已取消 Cmd+`）');
    assert.strictEqual(moreKeysInfo.hasOldKeysBtn, false, '已内嵌后不再需要旧的跳转按钮');

    // 在「杂项与设置」面板里直接点「返回思维导图」按键框 -> 按 ⇧⌘H 原地录制生效
    await ctrlWin.webContents.executeJavaScript(`(() => {
      document.querySelector('#panel .kp-row[data-sc-id="returnHome"] .kp-key').click();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'h', code: 'KeyH', metaKey: true, shiftKey: true, bubbles: true, cancelable: true }));
      return true;
    })()`);
    await sleep(80);
    assert.ok(
      sentKeyCmds.some((c) => c && c.type === 'key:set' && c.id === 'returnHome' && c.combo === 'Shift+Mod+H'),
      '在杂项与设置中点击快捷键框应可直接原地录制组合键并下发 key:set'
    );
    ctrlWin.destroy();
    console.log('✓ 7. 伴生控制器「杂项与设置」内嵌全部非工具栏快捷键（不含工具栏）与原地录制通过');

    assert.strictEqual(errors.length, 0, '控制台不应有报错: ' + errors.join('; '));
    console.log('\nALL SURFACE SWITCHING MATRIX TESTS PASSED (0 console errors)');
    app.exit(0);
  } catch (err) {
    console.error('TEST FAILED:', err);
    app.exit(1);
  }
});
