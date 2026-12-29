/* 端到端验证：侧边栏「教案」提词界面（Obsidian 树状目录 / 单层返回切换 / 放大缩小字号 / Markdown 渲染转换 / 编辑保存） */
const path = require('path');
const fs = require('fs');
const http = require('http');
const assert = require('assert');
const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');

const ROOT = path.resolve(__dirname, '..');
const WORK = path.join(ROOT, 'work', 'lessons-test');
const VAULT = path.join(WORK, 'mock-notes-vault');
fs.rmSync(WORK, { recursive: true, force: true });
fs.mkdirSync(path.join(VAULT, '.obsidian'), { recursive: true });
fs.mkdirSync(path.join(VAULT, '100-Gemini', '03-上课教案'), { recursive: true });
fs.mkdirSync(path.join(VAULT, '100-Gemini', '02-教学框架'), { recursive: true });
fs.mkdirSync(path.join(VAULT, '200-Codex'), { recursive: true });

fs.writeFileSync(path.join(VAULT, '.obsidian', 'app.json'), '{}', 'utf8');
const lesson1Path = path.join(VAULT, '100-Gemini', '03-上课教案', '综合分析-利弊法逐字稿.md');
const lesson1Content = `---
title: 综合分析利弊法
tags: [一对一, 提词]
---

# 综合分析·利弊法上课逐字稿

## 目录
- [[#一、开场导入]]
- [[#二、核心口诀拆解]]

## 一、开场导入
各位同学好，今天讲**利弊法**的核心口诀：==一真二看三推补==。

> [!TIP] 授课提醒
> 讲到这里停顿 2 秒，让学员自己说出弊端角度。

## 二、核心口诀拆解
| 步骤 | 口诀 | 关键动作 |
| :--- | :--- | :--- |
| 第一步 | 一真 | 肯定好处，但转折落到真问题 |
| 第二步 | 二看 | 眼下看与长远看配套展开 |

- [ ] 让学员计时 3 分钟试答
- [x] 点评扣题度与画面感
`;
fs.writeFileSync(lesson1Path, lesson1Content, 'utf8');

const lesson2Path = path.join(VAULT, '100-Gemini', '02-教学框架', '极简七大框架.md');
fs.writeFileSync(lesson2Path, '# 极简七大框架\n\n- 单现象：**一判两推三补齐**\n- 调研题：**人内实果**\n', 'utf8');
fs.writeFileSync(path.join(VAULT, '200-Codex', '补充资料.md'), '# 补充资料\n\n测试上级文件夹多目录浏览。\n', 'utf8');

app.setPath('userData', path.join(WORK, 'userdata'));
const lessonMod = require(path.join(ROOT, 'src', 'lesson', 'manager.js'));
const bridgeMod = require(path.join(ROOT, 'src', 'controller', 'bridge.js'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function callBridgeRpc(port, token, method, params) {
  return new Promise((resolve) => {
    const body = JSON.stringify({ method, params: params || {} });
    const req = http.request({
      hostname: '127.0.0.1',
      port,
      path: '/rpc',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(body),
        'x-np-token': token,
      },
    }, (res) => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { data += c; });
      res.on('end', () => {
        try { resolve(JSON.parse(data)); } catch { resolve({ ok: false, error: 'bad json' }); }
      });
    });
    req.on('error', (err) => resolve({ ok: false, error: err.message }));
    req.write(body);
    req.end();
  });
}

app.whenReady().then(async () => {
  try {
    // 1. 验证默认路径、真实 Obsidian Notes 目录可读性与越界防护
    const defObs = lessonMod.defaultObsidianNotesDir();
    assert(defObs.endsWith(path.join('iCloud~md~obsidian', 'Documents', 'Notes')), '默认教案目录应指向 Obsidian Notes 上级文件夹');
    assert.strictEqual(lessonMod.resolveInside(VAULT, '../etc/passwd'), null, '应阻止上级路径穿越');
    if (fs.existsSync(defObs)) {
      const realTree = lessonMod.scanDirectoryTree(defObs);
      assert(realTree.length > 0, '真实 Obsidian Notes 目录应扫描出文件夹与教案');
      console.log(`✓ 0. 真实 Obsidian Notes 目录扫描成功（顶层 ${realTree.length} 项）`);
    }

    const bridge = bridgeMod.createBridge({ app, ipcMain }, () => null, ROOT);
    const mgr = lessonMod.register({ app, ipcMain, dialog, shell }, () => null, () => WORK);
    mgr.registerBridgeRpc(bridge);
    bridge.registerRpc('asr:getConfig', () => ({}));
    mgr.setCustomDirDirect(VAULT);
    const { port, token } = await bridge.start();

    const mockState = {
      docTitle: '教案提词测试',
      tool: 'pen1',
      recState: 'idle',
      tools: [
        { id: 'pen1', name: '钢笔', icon: 'ti-ballpen', kbd: '3', code: 'Digit3', color: '#111111' },
        { id: 'laser', name: '镭射', icon: 'ti-point', kbd: 'W', code: 'KeyW', color: '#FF0000' },
      ],
      keySlots: ['1', '2', '3', '4', '5'],
      fixedTools: [],
      fixedSlots: 3,
      hiddenTools: [],
      cfg: { pen1: { c: '#111111', w: 1, si: 0 }, laser: { c: '#FF0000', si: 0 } },
      slots: { pen: ['#111111', '#FF0000'], laser: ['#FF0000', '#00AAFF'] },
      hlPresets: [],
      hlPresets2: [],
      hlLevels: [0.32, 0.2, 0.12],
      standardColors: { hl: [], tool: [] },
      settings: {},
      margins: [],
      fonts: [],
      mindSkins: [],
      mindSpace: { active: false },
      browserOpen: false,
      videoPlayer: { active: false },
      shortcuts: [{ id: 'toggleLaser', label: '镭射开关（全局）', combo: 'Alt+L' }],
      sidebar: {
        tab: 'lessons',
        curNoteId: 'n1',
        notes: [],
        videos: [],
        videoDir: { dir: WORK, shortName: 'recordings', isCustomDir: false },
        audios: [],
        audioDir: { dir: WORK, shortName: 'audios', isCustomDir: false },
        recState: 'idle',
        recMode: '',
      },
    };

    ipcMain.handle('ctrl:status', () => ({ connected: true, pinned: false, state: mockState, dockHeight: 280, upperOpen: true }));
    ipcMain.handle('ctrl:cmd', () => ({ ok: true }));
    // 走真实的 bridge.js HTTP /rpc 链路，彻底杜绝 mock 与生产返回格式不一致
    ipcMain.handle('ctrl:rpc', (_e, method, params) => callBridgeRpc(port, token, method, params));
    ipcMain.handle('ctrl:setHeight', () => true);
    ipcMain.handle('ctrl:setDockHeight', (_e, h) => h);
    ipcMain.handle('ctrl:sidebarToggle', () => true);
    ipcMain.handle('ctrl:sidebarClose', () => true);
    ipcMain.handle('ctrl:escape', () => true);
    ipcMain.handle('ctrl:setPinned', (_e, on) => !!on);

    const win = new BrowserWindow({
      width: 332,
      height: 820,
      show: true,
      backgroundColor: '#f5f5f0',
      webPreferences: {
        preload: path.join(ROOT, 'controller', 'preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    const errors = [];
    win.webContents.on('console-message', (_e, level, msg) => {
      if (level >= 3) errors.push(msg);
    });
    await win.loadFile(path.join(ROOT, 'controller', 'sidebar.html'));
    await sleep(500);

    // 2. 验证教案目录树：自动过滤 .obsidian，展开 100-Gemini 和 03-上课教案
    const listCheck = await win.webContents.executeJavaScript(`(async () => {
      const tabBtn = document.querySelector('.sb-tab[data-sb="lessons"]');
      tabBtn.click();
      await new Promise((r) => setTimeout(r, 150));
      // 展开子目录 100-Gemini/03-上课教案
      const subDir = document.querySelector('.ls-row.dir[data-dir="100-Gemini/03-上课教案"]');
      if (subDir && !subDir.classList.contains('open')) subDir.click();
      await new Promise((r) => setTimeout(r, 80));
      const rows = [...document.querySelectorAll('#ls-tree .ls-row')].map((el) => ({
        dir: el.dataset.dir || '',
        rel: el.dataset.rel || '',
        text: el.querySelector('.ls-name')?.textContent || '',
      }));
      return {
        tabCount: document.querySelectorAll('.sb-tab').length,
        dirLabel: document.getElementById('sb-ls-dir-name').textContent,
        resetVisible: !document.getElementById('btn-ls-reset').hidden,
        listHidden: document.getElementById('ls-list-view').hidden,
        detailHidden: document.getElementById('ls-detail-view').hidden,
        hasObsidian: rows.some((r) => r.text.includes('.obsidian')),
        rows,
      };
    })()`);
    assert.strictEqual(listCheck.tabCount, 4, '侧边栏应有 4 个 Tab（笔记/视频/转录/教案）');
    assert.strictEqual(listCheck.listHidden, false, '列表态下列表视图应可见');
    assert.strictEqual(listCheck.detailHidden, true, '列表态下详情视图必须隐藏（绝不同屏）');
    assert.strictEqual(listCheck.hasObsidian, false, '应过滤隐藏的 .obsidian 文件夹');
    assert(listCheck.rows.some((r) => r.rel === '100-Gemini/03-上课教案/综合分析-利弊法逐字稿.md'), '应展示文件夹下的教案笔记');

    const imgList = await win.webContents.capturePage();
    fs.writeFileSync(path.join(WORK, 'lessons-list.png'), imgList.toPNG());
    console.log('✓ 1. 教案 Tab 与 Obsidian 文件夹/笔记树列表验证通过');

    // 3. 点击打开教案：严格单层级切换 + Markdown 渲染 + 字号放大缩小 + 勾选复选框落盘
    const detailCheck = await win.webContents.executeJavaScript(`(async () => {
      const row = document.querySelector('.ls-row.file[data-rel="100-Gemini/03-上课教案/综合分析-利弊法逐字稿.md"]');
      row.click();
      await new Promise((r) => setTimeout(r, 150));
      // 放大字号两档（16 -> 18）
      document.getElementById('btn-ls-fs-inc').click();
      document.getElementById('btn-ls-fs-inc').click();
      // 勾选第一个未完成任务项
      const cb = document.querySelector('#ls-preview input[type="checkbox"]:not(:checked)');
      if (cb) { cb.checked = true; cb.dispatchEvent(new Event('change', { bubbles: true })); }
      await new Promise((r) => setTimeout(r, 120));
      const prev = document.getElementById('ls-preview');
      return {
        listHidden: document.getElementById('ls-list-view').hidden,
        detailHidden: document.getElementById('ls-detail-view').hidden,
        backText: document.getElementById('btn-ls-back').textContent.trim(),
        title: document.getElementById('ls-detail-title').textContent,
        fontVal: document.getElementById('ls-fs-val').textContent,
        fontVar: prev.style.getPropertyValue('--ls-fs'),
        hasFrontmatter: !!prev.querySelector('.ls-frontmatter'),
        hasH1: !!prev.querySelector('h1'),
        hasStrong: !!prev.querySelector('strong'),
        hasMark: !!prev.querySelector('mark'),
        hasCallout: !!prev.querySelector('.ls-callout.tip'),
        hasTable: !!prev.querySelector('table'),
        hasWikiLink: !!prev.querySelector('a.ls-wikilink'),
      };
    })()`);
    assert.strictEqual(detailCheck.listHidden, true, '进入教案详情后列表视图必须隐藏（严格单层）');
    assert.strictEqual(detailCheck.detailHidden, false, '进入教案详情后详情视图应可见');
    assert.strictEqual(detailCheck.backText, '列表', '顶部应有清晰的返回列表按钮');
    assert.strictEqual(detailCheck.fontVal, '18', '字号应成功放大至 18');
    assert.strictEqual(detailCheck.fontVar, '18px', '提词区 CSS 字号变量应同步更新');
    assert.strictEqual(detailCheck.hasFrontmatter, true, '应折叠渲染 YAML 属性');
    assert.strictEqual(detailCheck.hasH1, true, '应渲染 Markdown 标题');
    assert.strictEqual(detailCheck.hasStrong, true, '应渲染加粗关键词');
    assert.strictEqual(detailCheck.hasMark, true, '应渲染 Obsidian ==高亮==');
    assert.strictEqual(detailCheck.hasCallout, true, '应渲染 Callout 提醒块');
    assert.strictEqual(detailCheck.hasTable, true, '应渲染 Markdown 表格');
    assert.strictEqual(detailCheck.hasWikiLink, true, '应渲染 Obsidian [[#标题]] 双链');

    const imgPreview = await win.webContents.capturePage();
    fs.writeFileSync(path.join(WORK, 'lessons-preview.png'), imgPreview.toPNG());
    assert(fs.readFileSync(lesson1Path, 'utf8').includes('- [x] 让学员计时 3 分钟试答'), '阅读态勾选任务项应同步保存回原文件');
    console.log('✓ 2. 单层级详情视图、Markdown 提词渲染、字号缩放与任务回写验证通过');

    // 4. 编辑模式修改并保存，再切回预览并验证落盘
    const editCheck = await win.webContents.executeJavaScript(`(async () => {
      document.getElementById('btn-ls-mode').click();
      await new Promise((r) => setTimeout(r, 80));
      const ed = document.getElementById('ls-editor');
      ed.value += '\\n## 三、课堂临时补充\\n**真题实战**：现场追问一步。\\n';
      ed.dispatchEvent(new Event('input', { bubbles: true }));
      const dirtyBeforeSave = !document.getElementById('ls-dirty-dot').hidden;
      const saveBtnVisible = !document.getElementById('btn-ls-save').hidden;
      return { dirtyBeforeSave, saveBtnVisible, edVisible: !ed.hidden, prevHidden: document.getElementById('ls-preview').hidden };
    })()`);
    assert.strictEqual(editCheck.edVisible, true, '编辑态编辑器应显示');
    assert.strictEqual(editCheck.prevHidden, true, '编辑态预览区应隐藏');
    assert.strictEqual(editCheck.dirtyBeforeSave, true, '修改后应显示未保存圆点');
    assert.strictEqual(editCheck.saveBtnVisible, true, '编辑态应显示保存按钮');

    const imgEdit = await win.webContents.capturePage();
    fs.writeFileSync(path.join(WORK, 'lessons-edit.png'), imgEdit.toPNG());

    const saveBackCheck = await win.webContents.executeJavaScript(`(async () => {
      // 按保存按钮后切回预览
      document.getElementById('btn-ls-save').click();
      await new Promise((r) => setTimeout(r, 120));
      const dirtyAfterSave = !document.getElementById('ls-dirty-dot').hidden;
      document.getElementById('btn-ls-mode').click();
      await new Promise((r) => setTimeout(r, 100));
      const previewHasNew = document.getElementById('ls-preview').textContent.includes('课堂临时补充');
      // 点击返回列表，再读取第二篇教案
      document.getElementById('btn-ls-back').click();
      await new Promise((r) => setTimeout(r, 100));
      const backState = {
        listHidden: document.getElementById('ls-list-view').hidden,
        detailHidden: document.getElementById('ls-detail-view').hidden,
      };
      // 展开 02-教学框架并打开极简七大框架
      const d2 = document.querySelector('.ls-row.dir[data-dir="100-Gemini/02-教学框架"]');
      if (d2 && !d2.classList.contains('open')) d2.click();
      await new Promise((r) => setTimeout(r, 80));
      const f2 = document.querySelector('.ls-row.file[data-rel="100-Gemini/02-教学框架/极简七大框架.md"]');
      f2.click();
      await new Promise((r) => setTimeout(r, 120));
      return {
        dirtyAfterSave,
        previewHasNew,
        backState,
        secondTitle: document.getElementById('ls-detail-title').textContent,
        secondHasText: document.getElementById('ls-preview').textContent.includes('一判两推三补齐'),
      };
    })()`);
    assert.strictEqual(saveBackCheck.dirtyAfterSave, false, '保存后未保存圆点应消失');
    assert.strictEqual(saveBackCheck.previewHasNew, true, '切回预览应立即渲染新编辑内容');
    assert(fs.readFileSync(lesson1Path, 'utf8').includes('课堂临时补充'), '修改后的 Markdown 应真实写入磁盘');
    assert.strictEqual(saveBackCheck.backState.listHidden, false, '点返回列表后应切回列表视图');
    assert.strictEqual(saveBackCheck.backState.detailHidden, true, '点返回列表后详情视图应隐藏');
    assert.strictEqual(saveBackCheck.secondTitle, '极简七大框架', '返回列表后应可顺利读取另一篇教案');
    assert.strictEqual(saveBackCheck.secondHasText, true, '第二篇教案正文应正确渲染');
    console.log('✓ 3. Markdown 编辑、落盘保存、返回列表再读取新笔记验证通过');

    // 5. 保险 1 验证：改前自动留底快照、历史一键恢复、双向冲突拦截、只读防误改锁
    // 回到第一篇教案并打开历史留底浮层
    await win.webContents.executeJavaScript(`(async () => {
      await window.LessonPane.openFile('100-Gemini/03-上课教案/综合分析-利弊法逐字稿.md');
      document.getElementById('btn-ls-history').click();
      await new Promise((r) => setTimeout(r, 150));
      return true;
    })()`);
    const hisCheck = await win.webContents.executeJavaScript(`(() => {
      const pop = document.getElementById('ls-history-pop');
      const items = [...pop.querySelectorAll('.ls-his-item')];
      return {
        open: !pop.hidden,
        count: items.length,
        reasons: items.map((x) => x.querySelector('.ls-his-tag')?.textContent || ''),
      };
    })()`);
    assert.strictEqual(hisCheck.open, true, '点击历史按钮应打开留底快照浮层');
    assert(hisCheck.count >= 2, '前两次修改应已生成至少 2 份改前自动留底快照');
    // 确认快照完全保存在 userData/lesson-backups，未污染模拟 Obsidian 目录
    const vaultFiles = fs.readdirSync(path.join(VAULT, '100-Gemini', '03-上课教案'));
    assert.deepStrictEqual(vaultFiles, ['综合分析-利弊法逐字稿.md'], 'Obsidian 目录必须零污染');

    const imgHis = await win.webContents.capturePage();
    fs.writeFileSync(path.join(WORK, 'lessons-history.png'), imgHis.toPNG());

    // 点击第一条快照的「恢复」按钮，还原到追加「课堂临时补充」之前的版本
    await win.webContents.executeJavaScript(`(async () => {
      document.querySelector('#ls-history-pop .ls-his-restore').click();
      await new Promise((r) => setTimeout(r, 150));
      return true;
    })()`);
    assert(!fs.readFileSync(lesson1Path, 'utf8').includes('课堂临时补充'), '点击恢复后磁盘原稿应回退到历史版本');

    // 双向冲突拦截测试：在编辑器中修改，同时模拟外部 Obsidian 改写磁盘并推进 mtime
    await win.webContents.executeJavaScript(`(async () => {
      document.getElementById('btn-ls-mode').click();
      await new Promise((r) => setTimeout(r, 80));
      const ed = document.getElementById('ls-editor');
      ed.value += '\\n## 侧边栏草稿冲突测试\\n';
      ed.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()`);
    const obsidianExternalContent = fs.readFileSync(lesson1Path, 'utf8') + '\n## Obsidian 外部最新修改\n';
    fs.writeFileSync(lesson1Path, obsidianExternalContent, 'utf8');
    const futureTime = (Date.now() + 5000) / 1000;
    fs.utimesSync(lesson1Path, futureTime, futureTime);

    const conflictCheck = await win.webContents.executeJavaScript(`(async () => {
      document.getElementById('btn-ls-save').click();
      await new Promise((r) => setTimeout(r, 150));
      return {
        barVisible: !document.getElementById('ls-conflict-bar').hidden,
        st: window.LessonPane.getDebugState(),
      };
    })()`);
    assert.strictEqual(conflictCheck.barVisible, true, '外部更新时保存必须触发冲突拦截卡片');
    assert.strictEqual(conflictCheck.st.hasConflict, true, '应处于冲突待决定态');
    assert(fs.readFileSync(lesson1Path, 'utf8').includes('Obsidian 外部最新修改'), '冲突拦截时绝不可覆盖 Obsidian 最新版');

    const imgConflict = await win.webContents.capturePage();
    fs.writeFileSync(path.join(WORK, 'lessons-conflict.png'), imgConflict.toPNG());

    // 点「加载最新版（草稿留底）」，再测试只读防误改锁
    const lockCheck = await win.webContents.executeJavaScript(`(async () => {
      document.getElementById('btn-ls-cf-load').click();
      await new Promise((r) => setTimeout(r, 160));
      const loadedObs = document.getElementById('ls-preview').textContent.includes('Obsidian 外部最新修改');
      // 开启只读锁
      document.getElementById('btn-ls-lock').click();
      await new Promise((r) => setTimeout(r, 80));
      const modeDisabledWhenLocked = document.getElementById('btn-ls-mode').disabled;
      const cbDisabledWhenLocked = [...document.querySelectorAll('#ls-preview input[type="checkbox"]')].every((c) => c.disabled);
      // 尝试按 ⌘E 不应进入编辑
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'e', code: 'KeyE', metaKey: true, bubbles: true, cancelable: true }));
      const stillPreview = !window.LessonPane.isEditing();
      // 解锁恢复
      document.getElementById('btn-ls-lock').click();
      return { loadedObs, modeDisabledWhenLocked, cbDisabledWhenLocked, stillPreview, unlocked: !document.getElementById('btn-ls-mode').disabled };
    })()`);
    assert.strictEqual(lockCheck.loadedObs, true, '点加载最新版应拉取 Obsidian 新内容');
    assert.strictEqual(lockCheck.modeDisabledWhenLocked, true, '只读上锁后编辑按钮应禁用');
    assert.strictEqual(lockCheck.cbDisabledWhenLocked, true, '只读上锁后任务复选框应禁用');
    assert.strictEqual(lockCheck.stillPreview, true, '只读上锁后 ⌘E 不可进入编辑');
    assert.strictEqual(lockCheck.unlocked, true, '解锁后应恢复可编辑');
    const draftCheck = mgr.listBackups({ relPath: '100-Gemini/03-上课教案/综合分析-利弊法逐字稿.md' });
    assert(draftCheck.items.some((x) => x.reason === '冲突保留草稿'), '加载最新版前应把未保存草稿留底');
    console.log('✓ 4. 保险 1（改前留底快照 / 零污染恢复 / 双向冲突拦截 / 只读防误改锁）全部验证通过');

    assert.strictEqual(errors.length, 0, '控制台不应有报错: ' + errors.join('; '));
    bridge.shutdown();
    console.log('\nALL LESSONS SIDEBAR TESTS PASSED VIA REAL BRIDGE (0 console errors)');
    app.exit(0);
  } catch (err) {
    console.error('TEST FAILED:', err);
    app.exit(1);
  }
});
