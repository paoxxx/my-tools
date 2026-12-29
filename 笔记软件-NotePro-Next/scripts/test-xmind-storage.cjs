/* 端到端测试：
   1. 标准 .xmind 编解码（ZIP 合法性 / 官方 XMind 2020+ content.json / 经典 XMind 8 content.xml / 样式与联系线往返）
   2. AI 友好 Markdown (.md) 导出与导入往返（含联系线）
   3. 独立导图存储与命名（导图 YYYY年M月D日 HH.MM.xmind）、重名递增、改名同步文件、更换目录与恢复默认
   4. 笔记目录可更改、恢复默认、在访达打开，且不破坏资产兼容
   5. 侧边栏 4 个分类（导图 / 笔记 / 视频 / 转录）全部具备刷新、更改位置、在访达打开按钮，及导图导入/导出 UI
   6. 万能分享（课后分享）严格只附带导图 PDF，绝不包含 .xmind 原文件 */
const { app, BrowserWindow, ipcMain } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const workDir = path.join(root, 'work', 'xmind-storage-test');
fs.rmSync(workDir, { recursive: true, force: true });
fs.mkdirSync(workDir, { recursive: true });
app.setPath('userData', path.join(workDir, 'userdata'));

const codec = require(path.join(root, 'src', 'mind', 'xmind-codec.js'));
const { createMindStore } = require(path.join(root, 'src', 'mind', 'store.js'));
const { saveShareFiles } = require(path.join(root, 'share-files.js'));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function testCodecAndFormats() {
  // 1) 标准 XMind 2020+ 编解码往返 + zip 合法性校验
  const sampleMind = {
    id: 'mind-demo-1',
    title: '张三-第3节-综合分析',
    created: 1735400000000,
    modified: 1735400500000,
    mindMap: {
      skin: 'ink',
      structure: 'balanced',
      alignSiblings: false,
      font: 'sans',
      view: { x: 120, y: 80, z: 0.95 },
      root: {
        id: 'n-root',
        text: '综合分析核心框架',
        children: [
          {
            id: 'n-1',
            text: '一判表态',
            side: 'right',
            bold: true,
            bg: '#FEE2E2',
            color: '#991B1B',
            maxW: 260,
            children: [
              { id: 'n-1-1', text: '本质法', children: [] },
              { id: 'n-1-2', text: '分界法\n注意不跑偏', children: [] },
            ],
          },
          {
            id: 'n-2',
            text: '两推原因',
            side: 'left',
            collapsed: true,
            children: [
              { id: 'n-2-1', text: '眼下看', children: [] },
              { id: 'n-2-2', text: '时间一长', children: [] },
            ],
          },
        ],
      },
      relations: [
        { id: 'rel-1', fromId: 'n-1-1', toId: 'n-2-1', text: '因果呼应', cp1: { dx: 30, dy: -40 }, cp2: { dx: -25, dy: 35 }, color: '#4CA6FF' },
      ],
    },
  };

  const xmindBuf = codec.encodeXmindBuffer(sampleMind);
  const xmindFile = path.join(workDir, 'official-check.xmind');
  fs.writeFileSync(xmindFile, xmindBuf);

  // 用系统 unzip -t 校验生成的 .xmind 是 100% 合法标准 ZIP
  if (process.platform === 'darwin' || process.platform === 'linux') {
    execFileSync('/usr/bin/unzip', ['-t', xmindFile], { stdio: 'pipe' });
  }

  const entries = codec.unzipEntries(xmindBuf);
  assert.ok(entries.has('content.json'), '.xmind 必须包含 content.json');
  assert.ok(entries.has('metadata.json'), '.xmind 必须包含 metadata.json');
  assert.ok(entries.has('manifest.json'), '.xmind 必须包含 manifest.json');

  const contentJson = JSON.parse(entries.get('content.json').toString('utf8'));
  assert.equal(Array.isArray(contentJson), true);
  assert.equal(contentJson[0].rootTopic.title, '综合分析核心框架');
  assert.equal(contentJson[0].rootTopic.structureClass, 'org.xmind.ui.map.unbalanced');
  assert.equal(contentJson[0].rootTopic.children.attached[1].branch, 'folded');
  assert.equal(contentJson[0].relationships.length, 1);
  assert.equal(contentJson[0].relationships[0].title, '因果呼应');

  const decoded = codec.decodeXmindBuffer(xmindBuf, sampleMind.title);
  assert.equal(decoded.id, 'mind-demo-1');
  assert.equal(decoded.mindMap.skin, 'ink');
  assert.equal(decoded.mindMap.structure, 'balanced');
  assert.equal(decoded.mindMap.root.children[0].side, 'right');
  assert.equal(decoded.mindMap.root.children[0].maxW, 260);
  assert.equal(decoded.mindMap.root.children[0].bg, '#FEE2E2');
  assert.equal(decoded.mindMap.root.children[1].collapsed, true);
  assert.equal(decoded.mindMap.relations.length, 1);
  assert.equal(decoded.mindMap.relations[0].text, '因果呼应');

  // 2) 模拟官方 XMind 8 (content.xml) 导入
  const xmind8Xml = `<?xml version="1.0" encoding="UTF-8" standalone="no"?>
  <xmap-content version="2.0">
    <sheet id="s1">
      <topic id="t0" structure-class="org.xmind.ui.logic.right">
        <title>旧版 XMind 8 导图</title>
        <children>
          <topics type="attached">
            <topic id="t1"><title>分支甲</title></topic>
            <topic id="t2" branch="folded"><title>分支乙</title><children><topics type="attached"><topic id="t21"><title>子项</title></topic></topics></children></topic>
          </topics>
        </children>
      </topic>
      <relationships><relationship id="r1" end1="t1" end2="t2"><title>关联</title></relationship></relationships>
    </sheet>
  </xmap-content>`;
  const xmind8Buf = codec.zipEntries([['content.xml', xmind8Xml]]);
  const dec8 = codec.decodeXmindBuffer(xmind8Buf, '旧版导入');
  assert.equal(dec8.mindMap.root.text, '旧版 XMind 8 导图');
  assert.equal(dec8.mindMap.root.children.length, 2);
  assert.equal(dec8.mindMap.root.children[1].collapsed, true);
  assert.equal(dec8.mindMap.relations.length, 1);

  // 3) AI 友好 Markdown 导出与导入往返（保留树与联系线）
  const md = codec.mindToMarkdown(sampleMind.mindMap);
  assert.ok(md.includes('# 综合分析核心框架'));
  assert.ok(md.includes('## 一判表态'));
  assert.ok(md.includes('- 本质法'));
  assert.ok(md.includes('## 主题联系'));
  assert.ok(md.includes('本质法 -> 眼下看：因果呼应'));

  const reimported = codec.markdownToMindMap(md, '导入测试');
  assert.equal(reimported.root.text, '综合分析核心框架');
  assert.equal(reimported.root.children.length, 2, '末尾主题联系区块不应污染为普通分支');
  assert.equal(reimported.relations.length, 1, 'Markdown 导回时应无损恢复联系线');
  assert.equal(reimported.relations[0].text, '因果呼应');
  console.log('✓ 1. 标准 .xmind 编解码（现代 JSON + XMind 8 XML + unzip 校验）与 AI 友好 Markdown 往返通过');
}

async function testStoreAndSharePolicy() {
  const defaultRoot = path.join(workDir, 'default-root');
  const customMindDir = path.join(workDir, 'custom-minds');
  fs.mkdirSync(defaultRoot, { recursive: true });
  let cfg = {};
  const revealed = [];
  const trashed = [];

  const store = createMindStore(
    {
      app,
      ipcMain: { handle: () => {}, on: () => {} },
      dialog: {
        showOpenDialog: async () => ({ canceled: false, filePaths: [customMindDir] }),
        showSaveDialog: async (_p, opts) => ({ canceled: false, filePath: opts.defaultPath }),
      },
      shell: {
        openPath: async (p) => { revealed.push({ kind: 'openPath', p }); return ''; },
        showItemInFolder: (p) => { revealed.push({ kind: 'showItem', p }); },
        trashItem: async (p) => { trashed.push(p); fs.unlinkSync(p); },
      },
      BrowserWindow: { fromWebContents: () => null },
    },
    () => null,
    () => defaultRoot,
    () => cfg,
    (next) => { cfg = next; },
    { getExportDir: () => workDir, setExportDir: () => {} }
  );

  // 命名格式与重名递增
  const t1 = store.newMindTitle([], new Date(2026, 11, 28, 20, 47));
  assert.equal(t1, '导图 2026年12月28日 20.47');
  assert.equal(store.newMindTitle([t1], new Date(2026, 11, 28, 20, 47)), '导图 2026年12月28日 20.47（1）');

  // 写入 .xmind + 改名同步磁盘文件名
  const saved = store.writeMind({
    id: 'm1',
    title: t1,
    created: Date.now(),
    modified: Date.now(),
    mindMap: codec.makeDefaultMindMap('课程回顾'),
  });
  assert.ok(fs.existsSync(saved.path));
  assert.equal(path.basename(saved.path), `${t1}.xmind`);

  const renamed = store.renameMind('m1', '李四-第2课复盘');
  assert.equal(renamed.title, '李四-第2课复盘');
  assert.ok(fs.existsSync(path.join(store.getMindDir(), '李四-第2课复盘.xmind')));
  assert.ok(!fs.existsSync(saved.path), '改名后旧文件名应同步替换');

  // 导入外部 .md 与 .xmind 文件
  const extMd = path.join(workDir, '思路整理.md');
  fs.writeFileSync(extMd, '# 零散思路整理\n## 选题方向\n- 热点拆解\n- 案例复盘\n', 'utf8');
  const impRes = await store.importFiles(null, [extMd, path.join(workDir, 'official-check.xmind')]);
  assert.equal(impRes.canceled, false);
  assert.equal(impRes.imported.length, 2);
  assert.equal(store.scanMinds().length, 3);

  // 导出 Markdown 与标准 XMind
  const loaded = store.loadMind(impRes.imported[0].id);
  assert.equal(loaded.mindMap.root.text, '零散思路整理');
  const expMdPath = path.join(workDir, 'exported-out.md');
  process.env.BJ_MIND_EXPORT_PATH = expMdPath;
  const mdOut = await store.exportMarkdown(null, loaded);
  assert.equal(mdOut.ok, true);
  assert.ok(fs.readFileSync(expMdPath, 'utf8').includes('# 零散思路整理'));

  const expXmPath = path.join(workDir, 'exported-out.xmind');
  process.env.BJ_MIND_EXPORT_PATH = expXmPath;
  const xmOut = await store.exportXmind(null, loaded);
  assert.equal(xmOut.ok, true);
  assert.ok(fs.existsSync(expXmPath));
  delete process.env.BJ_MIND_EXPORT_PATH;

  // 更改存储目录与恢复默认目录
  const ch = await store.chooseDir(null);
  assert.equal(ch.canceled, false);
  assert.equal(ch.dir, customMindDir);
  assert.equal(ch.isCustomDir, true);
  assert.equal(store.scanMinds().length, 0);

  const rs = store.resetDir();
  assert.equal(rs.isCustomDir, false);
  assert.equal(store.scanMinds().length, 3);

  // 在访达打开文件夹与删除到废纸篓
  await store.revealMind();
  assert.equal(revealed.at(-1).kind, 'openPath');
  await store.removeMind('m1');
  assert.equal(trashed.length, 1);

  // 万能分享严格校验：只产出导图 PDF，绝不含 .xmind 文件
  const shareDir = path.join(workDir, 'share-bundle');
  fs.mkdirSync(shareDir, { recursive: true });
  const shareFiles = saveShareFiles(
    path.join(shareDir, '笔记 2026年12月28日 20_50_00.pdf'),
    Buffer.from('%PDF-1.4 note'),
    { title: '笔记', items: [{ type: 'text', text: '正文内容' }], images: [] },
    Buffer.from('%PDF-1.4 mind'),
    path.join(shareDir, 'XMind 2026年12月28日 20_50_00.pdf'),
    [],
    {},
    []
  );
  assert.ok(shareFiles.some((f) => path.basename(f).startsWith('XMind ') && f.endsWith('.pdf')), '万能分享必须保留导图 PDF 格式');
  assert.equal(shareFiles.some((f) => f.endsWith('.xmind')), false, '万能分享绝不能包含 .xmind 原文件');
  console.log('✓ 2. 独立导图存储、命名改名、导入导出、换目录恢复默认与万能分享禁含 .xmind 校验通过');
}

async function testSidebarUI() {
  const sentCmds = [];
  const mockState = {
    docTitle: '测试笔记',
    docMargin: 'narrow',
    tool: 'pen1',
    recState: 'idle',
    tools: [
      { id: 'pen1', name: '钢笔', icon: 'ti-ballpen', kbd: '1', color: '#000000' },
      { id: 'action-mind-space', name: '上课白板', icon: 'ti-chalkboard', action: 'toggleMindSpace', kbd: '', color: '' },
    ],
    keySlots: Array(25).fill(''),
    fixedTools: [],
    fixedSlots: 3,
    hiddenTools: [],
    canCopyHl: true,
    cfg: { pen1: { c: '#000000', si: 6, w: 0 } },
    slots: { pen1: ['#000000'] },
    hlPresets: [],
    hlPresets2: [],
    hlLevels: [1, 0.6, 0.35],
    standardColors: { hl: ['#FFFF00'], tool: ['#000000'] },
    settings: { autoEraser: true, showCount: true, winRatio: false, mindWm: false, snapImages: true, imageGap: 16, stepX: 0, stepY: 0 },
    exportOpts: { format: 'pdf', ratio: 'a4', wm: { on: false, text: '', style: 'corner' } },
    margins: [{ id: 'narrow', name: '窄' }],
    fonts: [{ id: 'sans', name: '思源黑体' }],
    mindSkins: [{ id: 'vital', name: '蓝黑', strip: ['#1F2937', '#2563EB'] }],
    mindSpace: { active: true, skin: 'vital', structure: 'right', zoom: 100 },
    boardActive: false,
    browserOpen: false,
    videoPlayer: { active: false },
    examMode: false,
    sidebar: {
      tab: 'minds',
      curMindId: 'm1',
      minds: [
        { id: 'm1', title: '导图 2026年12月28日 20.47', dateText: '2026-12-28 20:47', nodeCount: 12 },
        { id: 'm2', title: '张三-上节课回顾', dateText: '2026-12-27 19:00', nodeCount: 9 },
      ],
      mindDir: { dir: '/tmp/custom-minds', shortName: 'custom-minds', isCustomDir: true },
      curNoteId: 'n1',
      notes: [
        { id: 'n1', title: '笔记 2026年12月28日 20.47', dateText: '2026-12-28 20:47' },
      ],
      notesDir: { dir: '/tmp/NotePro-Next', shortName: 'NotePro-Next', isCustomDir: false },
      videos: [],
      audios: [],
      recDir: { dir: '/tmp/recordings', shortName: 'recordings', isCustomDir: false },
      audioDir: { dir: '/tmp/audios', shortName: 'audios', isCustomDir: false },
      recState: 'idle',
      recMode: '',
      activeAudioId: '',
    },
    shortcuts: [],
  };

  ipcMain.handle('ctrl:status', () => ({ connected: true, state: mockState, pinned: false, upperOpen: true, dockHeight: 320 }));
  ipcMain.handle('ctrl:cmd', (_e, cmd) => { sentCmds.push(cmd); return { ok: true }; });
  ipcMain.handle('ctrl:rpc', () => ({ ok: true, data: { configured: false, fontSize: 15 } }));
  ipcMain.handle('ctrl:setDockHeight', (_e, h) => h);
  ipcMain.handle('ctrl:setHeight', () => {});
  ipcMain.handle('ctrl:setPinned', (_e, on) => !!on);
  ipcMain.handle('ctrl:sidebarToggle', () => true);
  ipcMain.handle('ctrl:sidebarClose', () => true);
  ipcMain.handle('ctrl:escape', () => ({ ok: true }));

  const win = new BrowserWindow({
    width: 380,
    height: 820,
    show: false,
    webPreferences: {
      preload: path.join(root, 'controller', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });
  const errors = [];
  win.webContents.on('console-message', (_e, level, msg) => {
    if (level >= 3) errors.push(msg);
  });
  await win.loadFile(path.join(root, 'controller', 'sidebar.html'));
  await sleep(300);

  const run = (code) => win.webContents.executeJavaScript(code);
  const ui = await run(`({
    tabs: [...document.querySelectorAll('.sb-tab:not([hidden])')].map(b => b.dataset.sb),
    mindCount: document.querySelectorAll('#sb-mindlist .mind-item').length,
    mindDirBtns: ['#btn-sb-mind-refresh', '#btn-sb-mind-dir', '#btn-sb-mind-open', '#btn-sb-mind-reset'].every(s => !!document.querySelector(s)),
    mindResetVisible: !document.getElementById('btn-sb-mind-reset').hidden,
    noteDirBtns: ['#btn-sb-note-refresh', '#btn-sb-note-dir', '#btn-sb-note-open', '#btn-sb-note-reset'].every(s => !!document.querySelector(s)),
    vidDirBtns: ['#btn-sb-vid-refresh', '#btn-sb-vid-dir', '#btn-sb-vid-open', '#btn-sb-vid-reset'].every(s => !!document.querySelector(s)),
    trDirBtns: ['#btn-tr-refresh', '#btn-tr-dir', '#btn-tr-open', '#btn-tr-reset'].every(s => !!document.querySelector(s)),
  })`);

  assert.deepEqual(ui.tabs, ['minds', 'notes', 'videos', 'transcripts']);
  assert.equal(ui.mindCount, 2);
  assert.equal(ui.mindDirBtns, true, '导图栏应有刷新/改目录/访达打开/恢复默认按钮');
  assert.equal(ui.mindResetVisible, true, '导图自定义目录时恢复默认按钮应显示');
  assert.equal(ui.noteDirBtns, true, '笔记栏应有刷新/改目录/访达打开/恢复默认按钮');
  assert.equal(ui.vidDirBtns, true, '视频栏应有刷新/改目录/访达打开/恢复默认按钮');
  assert.equal(ui.trDirBtns, true, '转录栏应有刷新/改目录/访达打开/恢复默认按钮');

  // 点击导图栏各按钮并校验发送的命令
  await run(`document.getElementById('btn-sb-mind-new').click(); true`);
  await run(`document.getElementById('btn-sb-mind-import').click(); true`);
  await run(`document.getElementById('btn-sb-mind-open').click(); true`);
  await run(`document.getElementById('btn-sb-mind-dir').click(); true`);
  await run(`document.getElementById('btn-sb-mind-refresh').click(); true`);
  await run(`document.querySelector('.sb-tab[data-sb="notes"]').click(); true`);
  await run(`document.getElementById('btn-sb-note-open').click(); true`);
  await run(`document.getElementById('btn-sb-note-dir').click(); true`);
  await run(`document.getElementById('btn-sb-note-refresh').click(); true`);
  // 点开底部导图导出面板并点击 Markdown / XMind 导出
  await run(`document.querySelector('#options .mbtn.primary').click(); true`);
  await sleep(60);
  const expBtns = await run(`[...document.querySelectorAll('#panel [data-mexp]')].map(b => b.dataset.mexp)`);
  assert.deepEqual(expBtns, ['pdf', 'md', 'xmind', 'copymd', 'import']);
  await run(`document.querySelector('#panel [data-mexp="md"]').click(); true`);
  await sleep(60);

  const cmdTypes = sentCmds.map((c) => c.type);
  for (const expected of [
    'sidebar:mindNew', 'sidebar:mindImport', 'sidebar:mindReveal', 'sidebar:mindChooseDir', 'sidebar:refreshMinds',
    'sidebar:noteReveal', 'sidebar:noteChooseDir', 'sidebar:refreshNotes', 'mind:exportMd',
  ]) {
    assert.ok(cmdTypes.includes(expected), '缺少期望的控制器命令: ' + expected);
  }
  assert.deepEqual(errors, [], '侧边栏与控制器不应产生控制台错误');
  console.log('✓ 3. 侧边栏 4 栏统一目录按钮（导图/笔记/视频/转录）与导入导出面板验证通过');
}

async function testMainWindowMindIntegration() {
  const realRoot = path.join(workDir, 'main-window-root');
  fs.mkdirSync(realRoot, { recursive: true });
  let cfg = {};
  const notesMap = new Map();
  const realStore = createMindStore(
    {
      app,
      ipcMain,
      dialog: { showOpenDialog: async () => ({ canceled: true }), showSaveDialog: async () => ({ canceled: true }) },
      shell: { openPath: async () => '', showItemInFolder: () => {}, trashItem: async (p) => { if (fs.existsSync(p)) fs.unlinkSync(p); } },
      BrowserWindow,
    },
    () => null,
    () => realRoot,
    () => cfg,
    (next) => { cfg = next; },
    { getExportDir: () => workDir, setExportDir: () => {} }
  );
  realStore.registerIpc();
  ipcMain.handle('notes:list', () => [...notesMap.values()].map((d) => ({ id: d.id, title: d.title, modified: d.modified || Date.now() })));
  ipcMain.handle('notes:load', (_e, id) => notesMap.get(id) || null);
  ipcMain.handle('notes:save', (_e, doc) => { if (doc && doc.id) notesMap.set(doc.id, JSON.parse(JSON.stringify(doc))); return true; });
  ipcMain.on('notes:saveSync', (e, doc) => { if (doc && doc.id) notesMap.set(doc.id, JSON.parse(JSON.stringify(doc))); e.returnValue = true; });
  ipcMain.handle('notes:remove', (_e, id) => { notesMap.delete(id); return true; });
  ipcMain.handle('notes:getDir', () => ({ dir: realRoot, shortName: 'NotePro-Next', isCustomDir: false }));
  ipcMain.handle('fonts:list', () => []);
  ipcMain.handle('scenes:list', () => []);
  ipcMain.handle('pdf:list', () => []);
  ipcMain.handle('app:stale', () => false);
  ipcMain.handle('win:ratio', () => false);
  ipcMain.handle('rec:status', () => ({ state: 'idle', mode: '', dir: realRoot, isCustomDir: false, audioDir: realRoot, isCustomAudioDir: false }));
  ipcMain.handle('rec:list', () => []);
  ipcMain.handle('rec:getDir', () => ({ dir: realRoot, isCustomDir: false }));
  ipcMain.handle('audio:list', () => []);
  ipcMain.handle('audio:getDir', () => ({ dir: realRoot, isCustomDir: false }));
  ipcMain.handle('clip:text', () => '');
  ipcMain.handle('clip:pdfFiles', () => []);
  ipcMain.on('keys:set', () => {});
  ipcMain.on('ctrl:state', () => {});
  ipcMain.on('vp:time', () => {});

  const mainWin = new BrowserWindow({
    width: 1100,
    height: 760,
    show: false,
    webPreferences: {
      preload: path.join(root, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });
  const errors = [];
  mainWin.webContents.on('console-message', (_e, level, msg) => {
    if (level >= 3) errors.push(msg);
  });
  await mainWin.loadFile(path.join(root, 'src', 'index.html'));
  await sleep(600);

  const run = (code) => mainWin.webContents.executeJavaScript(code);
  const initInfo = await run(`({
    active: window.MindSpace.isActive(),
    mindId: window.App.S.mindDoc && window.App.S.mindDoc.id,
    mindTitle: window.App.S.mindDoc && window.App.S.mindDoc.title,
    mindCount: window.App.S.minds.length,
    ctrlMindDir: window.App.getControllerState().sidebar.mindDir.shortName,
    ctrlNoteDir: window.App.getControllerState().sidebar.notesDir.shortName,
  })`);
  assert.equal(initInfo.active, true, '主窗口启动后应默认停留在独立导图主界面');
  assert.ok(initInfo.mindId, '启动后应自动创建并打开首份 .xmind 导图');
  assert.match(initInfo.mindTitle, /^导图 \d{4}年\d{1,2}月\d{1,2}日 \d{2}\.\d{2}/);
  assert.equal(initInfo.ctrlMindDir, 'minds');
  assert.equal(initInfo.ctrlNoteDir, 'NotePro-Next');

  // 编辑当前导图并测试独立 Undo/Redo 与自动保存 .xmind
  await run(`(async () => {
    window.MindSpace.setStructure('balanced');
    await window.App.saveMindNow();
    return true;
  })()`);
  let savedDisk = realStore.loadMind(initInfo.mindId);
  assert.equal(savedDisk.mindMap.structure, 'balanced', '导图修改应实时保存进真实 .xmind 文件');

  await run(`(async () => {
    window.App.undo();
    await window.App.saveMindNow();
    return true;
  })()`);
  savedDisk = realStore.loadMind(initInfo.mindId);
  assert.equal(savedDisk.mindMap.structure, 'right', '导图主界面 Undo 应准确撤销导图结构改动');

  // 侧边栏新建第二份导图并验证切换与改名
  await run(`window.App.handleControllerCommand({ type: 'sidebar:mindNew' })`);
  await sleep(150);
  const afterNew = await run(`({
    id: window.App.S.mindDoc.id,
    count: window.App.S.minds.length,
  })`);
  assert.notEqual(afterNew.id, initInfo.mindId);
  assert.equal(afterNew.count, 2);

  await run(`window.App.handleControllerCommand({ type: 'sidebar:mindRename', id: ${JSON.stringify(afterNew.id)}, title: '王五-上节课回忆' })`);
  await sleep(150);
  assert.ok(fs.existsSync(path.join(realStore.getMindDir(), '王五-上节课回忆.xmind')), '侧边栏改名应同步生成对应 .xmind 文件');
  assert.deepEqual(errors, [], '主窗口导图全流程不应产生控制台错误');
  mainWin.destroy();
  console.log('✓ 4. 主窗口真实导图自动保存 .xmind、独立撤销重做、新建切换与改名同步验证通过');
}

app.whenReady().then(async () => {
  try {
    testCodecAndFormats();
    await testStoreAndSharePolicy();
    await testSidebarUI();
    await testMainWindowMindIntegration();
    console.log('ALL XMIND STORAGE & SIDEBAR TESTS PASSED');
    app.quit();
  } catch (err) {
    console.error('TEST FAILED:', err);
    app.exit(1);
  }
});
