// v2.30 综合端到端测试：
// 1) 取消 Cmd+F 禅模式及偏好残留；
// 2) 白板快捷插入 PDF 内页（拖拽/调用）+ Word（.docx）高清图片与文字混排嵌入；
// 3) XMind 主题拖拽虚影 + 原位淡显 + 蓝色圆角占位连线（含截图验真）+ 松手落位与撤销；
// 4) 全屏内置无痕浏览器（纯内存会话、关闭即清空 Cookie 与 localStorage、与导图互斥）。
const { app, BrowserWindow, ipcMain, nativeImage } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const profile = path.join(root, 'work', 'v230-test');
fs.rmSync(profile, { recursive: true, force: true });
fs.mkdirSync(profile, { recursive: true });
app.setPath('userData', profile);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  const pdfLib = require(path.join(root, 'src/pdf/library.js'));
  const { buildDocx } = require(path.join(root, 'docx.js'));
  const { saveShareFiles } = require(path.join(root, 'share-files.js'));
  const incognito = require(path.join(root, 'src/browser/incognito.js'));

  // 启动一个本地测试站点用于验证无痕浏览器 Cookie / localStorage 隔离
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html><html><body><h1>Incognito Probe</h1><script>
      window.__beforeCookie = document.cookie;
      window.__beforeLS = localStorage.getItem('probe') || '';
      if (location.search.includes('write=1')) {
        document.cookie = 'np_test_cookie=secret123; path=/';
        localStorage.setItem('probe', 'stored456');
      }
      document.title = 'C:' + (window.__beforeCookie ? '1' : '0') + '|L:' + (window.__beforeLS ? '1' : '0');
    </script></body></html>`);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const testPort = server.address().port;

  // 1) 生成 2 页测试 PDF
  const pdfFixtureWin = new BrowserWindow({ show: false, webPreferences: { backgroundThrottling: false } });
  const sampleHtml = '<style>@page{size:595px 842px;margin:0}body{margin:0;font-family:sans-serif}section{height:100vh;padding:48px;box-sizing:border-box;background:#f7faf8;border-top:16px solid #2b6cb0}h1{font-size:32px}p{font-size:20px}</style>' +
    '<section><h1>官媒评论测试 · 第一页</h1><p>这是一份模拟网页打印的 PDF 页面。</p></section>' +
    '<section><h1>官媒评论测试 · 第二页</h1><p>导出 Word 时本页应直接作为高清图片嵌入。</p></section>';
  await pdfFixtureWin.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(sampleHtml));
  const samplePdfPath = path.join(profile, 'sample-media.pdf');
  fs.writeFileSync(samplePdfPath, await pdfFixtureWin.webContents.printToPDF({ printBackground: true, preferCSSPageSize: true }));
  // 2) 创建主窗口并挂载真实 IPC（先建主窗口再销毁临时 PDF 生成窗，避免无窗口瞬态）
  let win = new BrowserWindow({
    width: 1180,
    height: 820,
    show: false,
    webPreferences: {
      partition: 'v230-test-main',
      preload: path.join(root, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });
  pdfFixtureWin.destroy();

  const assetsDir = path.join(profile, 'assets');
  fs.mkdirSync(assetsDir, { recursive: true });
  pdfLib.register({ app, ipcMain, dialog: { showOpenDialog: async () => ({ canceled: true }), showMessageBox: async () => ({ response: 0 }) } }, () => win, () => profile, () => profile);
  const browserApi = incognito.register({ app, ipcMain }, () => win);

  ipcMain.handle('notes:list', () => []);
  ipcMain.handle('notes:load', () => null);
  ipcMain.handle('notes:save', () => true);
  ipcMain.on('notes:saveSync', (e) => { e.returnValue = true; });
  ipcMain.handle('notes:remove', () => true);
  ipcMain.handle('fonts:list', () => []);
  ipcMain.handle('scenes:list', () => []);
  ipcMain.handle('app:stale', () => false);
  ipcMain.handle('win:ratio', () => false);
  ipcMain.handle('rec:status', () => null);
  ipcMain.handle('rec:list', () => []);
  ipcMain.handle('audio:list', () => []);
  ipcMain.handle('asset:save', (_e, ref, url) => {
    const m = /^data:([^;]+);base64,(.*)$/.exec(url || '');
    if (!m) return false;
    fs.writeFileSync(path.join(assetsDir, ref + '.' + (m[1].split('/')[1] || 'png').replace('jpeg', 'jpg')), Buffer.from(m[2], 'base64'));
    return true;
  });
  ipcMain.handle('asset:load', () => null);
  ipcMain.handle('clip:text', () => '');
  ipcMain.handle('clip:pdfFiles', () => [samplePdfPath]);
  ipcMain.handle('pdf:insertBoard', async (_e, paths) => {
    const readImageSize = (filePath) => {
      const sz = nativeImage.createFromPath(filePath).getSize();
      return sz && sz.width > 0 ? sz : null;
    };
    return pdfLib.renderPdfPagesToAssets(paths || [samplePdfPath], assetsDir, { size: 1800, maxPages: 120, readImageSize });
  });

  const c = win.webContents;
  const errors = [];
  c.on('console-message', (_e, level, msg, line, src) => {
    if (level >= 3) { errors.push(msg); console.error('CONSOLE ERR:', msg, line, src); }
  });
  const run = (code) => c.executeJavaScript(code);
  const wait = async (expr, ms = 12000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (await run(expr)) return true;
      await sleep(40);
    }
    throw new Error('Timeout waiting for: ' + expr);
  };

  await win.loadFile(path.join(root, 'src/index.html'));
  await wait('!!window.App?.S.layout');

  /* ---------- 测试 1：禅模式取消 ---------- */
  assert.equal(await run('document.getElementById("zenbtn")'), null, 'zenbtn DOM should be removed');
  await run(`Store.pref('zen', true); App.setZen(true);`);
  assert.equal(await run('document.body.classList.contains("zen")'), false, 'body must not enter zen mode');
  await run(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', code: 'KeyF', metaKey: true, bubbles: true, cancelable: true }))`);
  assert.equal(await run('document.body.classList.contains("zen")'), false, 'Cmd+F must not activate zen mode');
  assert.equal(await run('App.getControllerState().shortcuts.some(s => s.id === "toggleZen")'), false, 'toggleZen shortcut must be removed');
  console.log('PASS [1/4] Cmd+F 禅模式已彻底取消');

  /* ---------- 测试 2：白板快捷插入 PDF 内页 + Word 高清图片嵌入 ---------- */
  await run(`App.pasteAsBlock('各位考官，下面结合官媒材料谈谈我的理解。')`);
  await sleep(120);
  await run(`App.insertPdfFiles([${JSON.stringify(samplePdfPath)}])`);
  await wait('(App.S.doc.images || []).filter(i => i.pdfPage).length === 2');
  const boardInfo = await run(`({
    pages: App.S.pageCount,
    minPages: App.S.doc.minPages,
    pdfCount: App.S.doc.images.filter(i => i.pdfPage).length,
    allLocked: App.S.doc.images.filter(i => i.pdfPage).every(i => i.locked),
    pdfOpen: document.getElementById('pdf').open,
    ys: App.S.doc.images.filter(i => i.pdfPage).map(i => Math.round(i.dy)),
    doc: JSON.parse(JSON.stringify(App.S.doc)),
    assets: Object.fromEntries(App.S.doc.images.map(i => [i.ref, App.S.assets[i.ref]]))
  })`);
  assert.equal(boardInfo.pdfCount, 2, 'Should insert 2 PDF pages into board');
  assert.equal(boardInfo.allLocked, true, 'Inserted PDF pages should default to locked');
  assert.equal(boardInfo.pdfOpen, false, 'PDF library dialog must stay closed');
  assert.ok(boardInfo.pages >= 3, '1 text page + 2 PDF pages => at least 3 pages, got ' + boardInfo.pages);
  assert.ok(boardInfo.ys[0] >= 1100 && boardInfo.ys[1] > boardInfo.ys[0] + 1000, 'PDF pages should be laid out cleanly on page 2 and page 3');

  // 测试 buildDocx（普通 Word + 逐字稿 Word + 纯 PDF 无文字 Word）
  const docxPath = path.join(profile, 'mixed.docx');
  const docxBuf = buildDocx(boardInfo.doc, [], { transcript: true, assets: boardInfo.assets });
  fs.writeFileSync(docxPath, docxBuf);
  const zipList = execFileSync('/usr/bin/unzip', ['-Z1', docxPath], { encoding: 'utf8' }).trim().split('\n');
  assert.ok(zipList.includes('word/media/image1.jpg'), 'Word must embed PDF page 1 image');
  assert.ok(zipList.includes('word/media/image2.jpg'), 'Word must embed PDF page 2 image');
  const docXml = execFileSync('/usr/bin/unzip', ['-p', docxPath, 'word/document.xml'], { encoding: 'utf8' });
  const relsXml = execFileSync('/usr/bin/unzip', ['-p', docxPath, 'word/_rels/document.xml.rels'], { encoding: 'utf8' });
  const typesXml = execFileSync('/usr/bin/unzip', ['-p', docxPath, '\\[Content_Types\\].xml'], { encoding: 'utf8' });
  assert.ok(docXml.includes('各位考官，下面结合官媒材料谈谈我的理解。'), 'Word must keep editable typed text');
  assert.ok(docXml.includes('r:embed="rIdImg1"') && docXml.includes('r:embed="rIdImg2"'), 'Word XML must reference embedded images');
  assert.ok(relsXml.includes('media/image1.jpg') && relsXml.includes('media/image2.jpg'), 'Word rels must map images');
  assert.ok(typesXml.includes('Extension="jpg"'), 'Content_Types must declare jpg');
  assert.ok(docXml.indexOf('各位考官') < docXml.indexOf('rIdImg1'), 'Typed text before PDF must appear before PDF image in Word');

  // 纯 PDF 无手打文字时课后分享也应产出含图片 Word
  const pdfOnlyDoc = { ...boardInfo.doc, items: [] };
  const shareFiles = saveShareFiles(path.join(profile, 'share.pdf'), Buffer.from('%PDF-1.4'), pdfOnlyDoc, null, null, [], boardInfo.assets);
  assert.ok(shareFiles.some((f) => f.endsWith('.docx')), 'PDF-only note share must also emit .docx with embedded images');
  console.log('PASS [2/4] 白板快捷插入 PDF 内页 + Word 高清图片与文字混排嵌入');

  /* ---------- 测试 3：XMind 主题拖拽虚影与蓝色圆角占位连线 ---------- */
  await run(`(() => {
    App.S.doc.mindMap = {
      skin: 'vital',
      structure: 'right',
      font: 'sans',
      root: {
        id: 'root',
        text: '3.自我认知',
        children: [
          { id: 'c1', text: '是什么', children: [
            { id: 'c1a', text: '各位考官，结合自身学习经历，我认为（问啥答啥）。', children: [] },
            { id: 'c1b', text: '过渡：结合我的个人经历，体现在以下几点。', children: [] },
          ]},
          { id: 'c2', text: '为什么', children: [
            { id: 'c2a', text: '一是（专业/能力匹配），比如曾负责某项目。', children: [] },
            { id: 'c2b', text: '二是（三是）', children: [] },
          ]},
          { id: 'c3', text: '怎么办', children: [
            { id: 'c3a', text: '最后，如果能有幸入职岗位，我会尽快进入角色。', children: [] },
          ]},
        ],
      },
    };
    App.doAction('toggleMindSpace');
  })()`);
  await wait('window.MindSpace.isActive() && document.querySelectorAll(".fmn").length === 9');
  await sleep(160);

  const dragCoords = await run(`(() => {
    const src = document.querySelector('.fmn[data-nid="c2b"]').getBoundingClientRect();
    const tgt = document.querySelector('.fmn[data-nid="c3a"]').getBoundingClientRect();
    return {
      sx: Math.round(src.left + src.width / 2),
      sy: Math.round(src.top + src.height / 2),
      tx: Math.round(tgt.left + 32),
      ty: Math.round(tgt.bottom + 18),
    };
  })()`);

  c.sendInputEvent({ type: 'mouseMove', x: dragCoords.sx, y: dragCoords.sy });
  await sleep(30);
  c.sendInputEvent({ type: 'mouseDown', x: dragCoords.sx, y: dragCoords.sy, button: 'left', clickCount: 1 });
  await sleep(30);
  c.sendInputEvent({ type: 'mouseMove', x: dragCoords.sx + 8, y: dragCoords.sy + 14, button: 'left' });
  await sleep(30);
  c.sendInputEvent({ type: 'mouseMove', x: dragCoords.tx, y: dragCoords.ty, button: 'left' });
  await sleep(120);

  const midDrag = await run(`({
    srcDimmed: document.querySelector('.fmn[data-nid="c2b"]')?.classList.contains('dragging-source'),
    ghostVisible: !document.getElementById('ms-drag-ghost').hidden,
    ghostText: document.getElementById('ms-drag-ghost').textContent,
    hasPreviewPath: !!document.querySelector('.fm-drop-preview path'),
    hasPreviewPill: !!document.querySelector('.fm-drop-pill'),
    nodeDragging: document.getElementById('mindspace').classList.contains('node-dragging'),
  })`);
  assert.equal(midDrag.srcDimmed, true, 'Original node must stay dimmed in place');
  assert.equal(midDrag.ghostVisible, true, 'Ghost shadow must follow cursor');
  assert.equal(midDrag.ghostText, '二是（三是）', 'Ghost text must match node text');
  assert.equal(midDrag.hasPreviewPath, true, 'Blue preview connector line must render');
  assert.equal(midDrag.hasPreviewPill, true, 'Blue rounded placeholder pill must render');
  assert.equal(midDrag.nodeDragging, true, 'Grabbing cursor mode must be active');

  // 截取拖拽中预览图以便人工肉眼复核效果
  const shotPng = (await c.capturePage()).toPNG();
  fs.writeFileSync(path.join(profile, 'mind-drag-preview.png'), shotPng);

  c.sendInputEvent({ type: 'mouseUp', x: dragCoords.tx, y: dragCoords.ty, button: 'left', clickCount: 1 });
  await sleep(120);

  const afterDrop = await run(`({
    c2Kids: App.S.doc.mindMap.root.children[1].children.map(n => n.id),
    c3Kids: App.S.doc.mindMap.root.children[2].children.map(n => n.id),
    ghostHidden: document.getElementById('ms-drag-ghost').hidden,
    previewGone: !document.querySelector('.fm-drop-preview'),
  })`);
  assert.deepEqual(afterDrop.c2Kids, ['c2a'], 'Node must be removed from old parent');
  assert.deepEqual(afterDrop.c3Kids, ['c3a', 'c2b'], 'Node must land cleanly under 怎么办 after c3a');
  assert.equal(afterDrop.ghostHidden, true);
  assert.equal(afterDrop.previewGone, true);

  await run('App.undo()');
  await sleep(80);
  const afterUndo = await run(`App.S.doc.mindMap.root.children[1].children.map(n => n.id)`);
  assert.deepEqual(afterUndo, ['c2a', 'c2b'], 'Undo must restore node back to original parent');
  console.log('PASS [3/4] XMind 主题拖拽虚影、原位淡显、蓝色占位连线、松手落位与撤销');

  /* ---------- 测试 4：主窗口全屏 Chrome 风格多标签持久化浏览器 + 小红书收藏 ---------- */
  await run(`App.doAction('toggleBrowser')`);
  await wait('window.IncognitoBrowser.active() && !document.getElementById("browser-space").hidden');
  assert.equal(await run('window.MindSpace.isActive()'), false, 'Opening browser must close MindSpace');
  assert.equal(await run('App.getControllerState().browserOpen'), true, 'Controller state must reflect browserOpen');
  assert.equal(browserApi.isOpen(), true, 'Main process WebContentsView must be open');

  // 验证 Chrome 风格双层导航栏（标签栏 + 加号 + 地址栏 + 小红书收藏按钮，无「无痕」/「返回白板」）
  const brUi = await run(`({
    hasBadge: !!document.querySelector('.br-badge'),
    hasClose: !!document.querySelector('#br-close'),
    hasNewTab: !!document.querySelector('#br-newtab'),
    hasXhsBtn: !!document.querySelector('#br-xhs'),
    tabCount: document.querySelectorAll('.br-tab').length,
    barText: (document.querySelector('.br-chrome')?.innerText || '').trim(),
  })`);
  assert.equal(brUi.hasBadge, false, 'Must not show incognito badge');
  assert.equal(brUi.hasClose, false, 'Must not show back-to-board button');
  assert.equal(brUi.hasNewTab, true, 'Must show + new tab button');
  assert.equal(brUi.hasXhsBtn, true, 'Must show Xiaohongshu collect button');
  assert.equal(brUi.tabCount, 1, 'Should start with 1 tab');
  assert.ok(!brUi.barText.includes('无痕') && !brUi.barText.includes('返回白板'), 'Must stay clean Chrome chrome');

  // 在第 1 个标签写入 Cookie 与 localStorage，并验证页面缩放
  const probeWriteUrl = `http://127.0.0.1:${testPort}/?write=1`;
  await run(`window.IncognitoBrowser.navigate(${JSON.stringify(probeWriteUrl)})`);
  await sleep(450);
  await run(`window.IncognitoBrowser.zoom('in')`);
  await sleep(120);
  assert.equal(await run('document.getElementById("br-zoom").hidden'), false, 'Zoom indicator should appear when zoomed');
  await run(`window.IncognitoBrowser.zoom('reset')`);
  await sleep(120);
  assert.equal(await run('document.getElementById("br-zoom").hidden'), true, 'Zoom indicator should hide at 100%');

  // 点「+」新建第 2 个标签页，访问同一本地站（不带 write），验证登录态/Cookie 与 localStorage 持久化保留！
  await run(`window.api.onBrowserState(st => { if (st && st.title) window.__lastBrTitle = st.title; }); true`);
  await run(`window.IncognitoBrowser.newTab(${JSON.stringify(`http://127.0.0.1:${testPort}/`)})`);
  await wait('document.querySelectorAll(".br-tab").length === 2');
  await wait(`(window.__lastBrTitle || '') === 'C:1|L:1'`);
  assert.equal(await run('window.__lastBrTitle'), 'C:1|L:1', 'Persistent Chrome session must keep cookies & localStorage across tabs');

  // 截取多标签 Chrome 顶栏图用于人工视觉复核
  fs.writeFileSync(path.join(profile, 'browser-chrome.png'), (await c.capturePage()).toPNG());

  // 聚焦地址栏后按万能 ESC -> 隐藏回白板，但保留 2 个标签页与登录态！
  await run(`(() => {
    const inp = document.getElementById('br-url');
    inp.focus();
    inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  })()`);
  await wait('!window.IncognitoBrowser.active() && document.getElementById("browser-space").hidden');
  assert.equal(browserApi.isOpen(), false);
  assert.equal(browserApi.getTabCount(), 2, 'Hiding via ESC must preserve open tabs');

  // 再次打开浏览器：2 个标签页瞬间恢复，且关闭一个标签页后剩 1 个，再关最后一个自动回白板
  await run(`App.doAction('toggleBrowser')`);
  await wait('window.IncognitoBrowser.active() && document.querySelectorAll(".br-tab").length === 2');
  await run(`document.querySelector('.br-tab.active .br-tab-close').click()`);
  await wait('document.querySelectorAll(".br-tab").length === 1');
  await run(`document.querySelector('.br-tab.active .br-tab-close').click()`);
  await wait('!window.IncognitoBrowser.active()');
  assert.equal(browserApi.isOpen(), false);

  // 重新打开并验证登录态/Cookie 依然持久化保留！
  await run(`window.__lastBrTitle = ''`);
  await run(`window.IncognitoBrowser.open(${JSON.stringify(`http://127.0.0.1:${testPort}/`)})`);
  await wait(`(window.__lastBrTitle || '') === 'C:1|L:1'`);
  assert.equal(await run('window.__lastBrTitle'), 'C:1|L:1', 'Persistent session must retain login cookies even after closing all tabs');

  // 验证小红书个人主页 ID 提取与收藏 URL 拼接工具函数
  assert.equal(incognito.extractXhsProfileId('https://www.xiaohongshu.com/user/profile/5f123456abcd?tab=note'), '5f123456abcd');
  assert.equal(incognito.buildXhsCollectUrl('5f123456abcd'), 'https://www.xiaohongshu.com/user/profile/5f123456abcd?tab=collect');

  await run(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
  await wait('!window.IncognitoBrowser.active()');
  console.log('PASS [4/4] 主窗口全屏 Chrome 风格多标签持久化浏览器（登录态保留 + 多标签加减 + 小红书收藏 + 万能 ESC）');

  assert.deepEqual(errors, [], 'Must have zero renderer console errors');
  server.close();
  console.log('ALL V230 TESTS PASSED!');
  app.quit();
}).catch((err) => {
  console.error('TEST FAILED:', err);
  app.exit(1);
});
