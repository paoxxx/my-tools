/* 端到端验证：全局穿透式镭射工具（白板 / 思维导图 / 考官 / 视频 / PDF / 浏览器 + 槽位单键与全局快捷键） */
const path = require('path');
const fs = require('fs');
const http = require('http');
const assert = require('assert');
const { app, BrowserWindow, WebContentsView, session, ipcMain, Menu, clipboard } = require('electron');

const ROOT = path.resolve(__dirname, '..');
const WORK = path.join(ROOT, 'work', 'laser-test');
fs.rmSync(WORK, { recursive: true, force: true });
fs.mkdirSync(WORK, { recursive: true });
app.setPath('userData', path.join(WORK, 'userdata'));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browserMod = require(path.join(ROOT, 'src', 'browser', 'incognito.js'));

let win = null;

function registerMockIpc() {
  ipcMain.handle('notes:list', () => []);
  ipcMain.handle('notes:load', () => null);
  ipcMain.handle('notes:save', () => true);
  ipcMain.on('notes:saveSync', (e) => { e.returnValue = true; });
  ipcMain.handle('notes:remove', () => true);
  ipcMain.handle('fonts:list', () => []);
  ipcMain.handle('app:stale', () => false);
  ipcMain.handle('win:ratio', () => false);
  ipcMain.handle('win:size', () => true);
  ipcMain.handle('scenes:list', () => []);
  ipcMain.handle('pdf:list', () => []);
  ipcMain.handle('rec:status', () => ({ state: 'idle', mode: '', dir: WORK, isCustomDir: false, audioDir: WORK, isCustomAudioDir: false, latest: null }));
  ipcMain.handle('rec:list', () => []);
  ipcMain.handle('rec:getDir', () => ({ dir: WORK, isCustomDir: false }));
  ipcMain.handle('audio:list', () => []);
  ipcMain.handle('audio:getDir', () => ({ dir: WORK, isCustomDir: false }));
  ipcMain.handle('clip:text', () => '');
  ipcMain.handle('clip:pdfFiles', () => []);
  ipcMain.on('keys:set', () => {});
  ipcMain.on('ctrl:state', () => {});
  ipcMain.on('vp:time', () => {});
}

async function drawLaserStrokeAndCapture(outName, x0, y0, x1, y1) {
  await win.webContents.executeJavaScript(`(async () => {
    const steps = 14;
    const mk = (type, x, y, btn, btns) => new PointerEvent(type, {
      bubbles: true, cancelable: true, pointerId: 1, pointerType: 'mouse',
      clientX: x, clientY: y, button: btn, buttons: btns,
    });
    window.dispatchEvent(mk('pointermove', ${x0}, ${y0}, 0, 0));
    window.dispatchEvent(mk('pointerdown', ${x0}, ${y0}, 0, 1));
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const x = ${x0} + (${x1} - ${x0}) * t;
      const y = ${y0} + (${y1} - ${y0}) * t + Math.sin(t * Math.PI) * 36;
      window.dispatchEvent(mk('pointerrawupdate', x, y, 0, 1));
      window.dispatchEvent(mk('pointermove', x, y, 0, 1));
      await new Promise((r) => setTimeout(r, 12));
    }
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    return window.App.Laser.getDebugState();
  })()`);
  const img = await win.webContents.capturePage();
  const outPath = path.join(WORK, outName);
  fs.writeFileSync(outPath, img.toPNG());
  await win.webContents.executeJavaScript(`(() => {
    window.dispatchEvent(new PointerEvent('pointerup', {
      bubbles: true, cancelable: true, pointerId: 1, pointerType: 'mouse',
      clientX: ${x1}, clientY: ${y1}, button: 0, buttons: 0,
    }));
    return true;
  })()`);
  return outPath;
}

app.whenReady().then(async () => {
  try {
    registerMockIpc();
    const browserApi = browserMod.register({
      app,
      ipcMain,
      WebContentsView,
      session,
      Menu,
      clipboard,
    }, () => win);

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

    // 1. 绑定镭射槽位单键为 KeyW，并检查全局快捷键默认值 Alt+L
    const initCheck = await win.webContents.executeJavaScript(`(() => {
      const st0 = window.App.getControllerState();
      const idx = st0.tools.findIndex((t) => t.id === 'laser');
      if (idx >= 0) window.App.handleControllerCommand({ type: 'slotKey:set', index: idx, code: 'KeyW', label: 'W' });
      window.App.setTool('pen1');
      const st = window.App.getControllerState();
      const sc = st.shortcuts.find((x) => x.id === 'toggleLaser');
      return { idx, sc, tool: st.tool, laserActive: st.laserActive };
    })()`);
    assert(initCheck.idx >= 0, '工具栏中应存在镭射工具');
    assert.strictEqual(initCheck.sc && initCheck.sc.combo, 'Alt+L', '默认全局快捷键应为 Alt+L');
    assert.strictEqual(initCheck.laserActive, false, '初始镭射未开启');

    // 1b. 白板模式：按 W 开，再按 W 退回 pen1；按 Alt+L 同样开/关
    const boardRes = await win.webContents.executeJavaScript(`(() => {
      const fire = (opts) => (document.activeElement || document.body).dispatchEvent(new KeyboardEvent('keydown', Object.assign({ bubbles: true, cancelable: true }, opts)));
      fire({ key: 'w', code: 'KeyW' });
      const on1 = window.App.Laser.getDebugState();
      const t1 = window.App.S.tool;
      fire({ key: 'w', code: 'KeyW' });
      const off1 = window.App.Laser.getDebugState();
      const t2 = window.App.S.tool;
      fire({ key: 'l', code: 'KeyL', altKey: true });
      const on2 = window.App.Laser.getDebugState();
      fire({ key: 'Escape', code: 'Escape' });
      const off2 = window.App.Laser.getDebugState();
      return { on1, t1, off1, t2, on2, off2, t3: window.App.S.tool };
    })()`);
    assert.strictEqual(boardRes.t1, 'laser', '白板按 W 应切到镭射');
    assert.strictEqual(boardRes.on1.active, true, '白板按 W 后镭射应激活');
    assert.strictEqual(boardRes.t2, 'pen1', '白板再按 W 应切回钢笔');
    assert.strictEqual(boardRes.off1.active, false, '白板再按 W 应关闭镭射');
    assert.strictEqual(boardRes.on2.active, true, '白板按 Alt+L 应开启镭射');
    assert.strictEqual(boardRes.off2.active, false, '白板按 Esc 应关闭镭射');
    assert.strictEqual(boardRes.t3, 'pen1', '白板按 Esc 后应恢复钢笔');
    console.log('✓ 1. 白板槽位单键 W、全局组合键 Alt+L 与 Esc 切换验证通过');

    // 2. 思维导图界面：不关闭导图 + 覆盖层拖尾 + Esc 只关镭射不关导图 + 全局键强穿透
    await win.webContents.executeJavaScript(`(() => {
      window.MindSpace.open();
      (document.activeElement || document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'w', code: 'KeyW', bubbles: true, cancelable: true }));
      return true;
    })()`);
    await sleep(120);
    await drawLaserStrokeAndCapture('mindspace-laser.png', 360, 320, 740, 380);
    const msCheck = await win.webContents.executeJavaScript(`(() => {
      const fire = (opts) => (document.activeElement || document.body).dispatchEvent(new KeyboardEvent('keydown', Object.assign({ bubbles: true, cancelable: true }, opts)));
      const beforeEsc = {
        mindOpen: window.MindSpace.isActive(),
        laser: window.App.Laser.getDebugState(),
        bodyClass: document.body.classList.contains('laser-overlay'),
        ctrl: { laserActive: window.App.getControllerState().laserActive, laserOverlay: window.App.getControllerState().laserOverlay },
      };
      fire({ key: 'Escape', code: 'Escape' });
      const afterEsc1 = {
        mindOpen: window.MindSpace.isActive(),
        laser: window.App.Laser.getDebugState(),
      };
      // 模拟选中导图节点后用全局组合键 Alt+L 依然可瞬间开关镭射
      fire({ key: 'ArrowRight', code: 'ArrowRight' });
      fire({ key: 'l', code: 'KeyL', altKey: true });
      const afterAltL = {
        mindOpen: window.MindSpace.isActive(),
        laser: window.App.Laser.getDebugState(),
      };
      // 关闭导图
      window.App.toggleLaser(false);
      window.MindSpace.close();
      return { beforeEsc, afterEsc1, afterAltL };
    })()`);
    assert.strictEqual(msCheck.beforeEsc.mindOpen, true, '导图按 W 开镭射不应关闭导图');
    assert.strictEqual(msCheck.beforeEsc.laser.overlay, true, '导图镭射应处于覆盖模式');
    assert.strictEqual(msCheck.beforeEsc.laser.popoverOpen, true, '导图镭射应置顶于 Top Layer');
    assert.strictEqual(msCheck.beforeEsc.bodyClass, true, 'body 应挂上 laser-overlay 类隐藏光标');
    assert.strictEqual(msCheck.beforeEsc.ctrl.laserActive, true, '控制器状态应同步 laserActive=true');
    assert.strictEqual(msCheck.afterEsc1.mindOpen, true, '导图按 Esc 应优先退出镭射，保持导图打开');
    assert.strictEqual(msCheck.afterEsc1.laser.overlay, false, '导图按 Esc 后覆盖层镭射应关闭');
    assert.strictEqual(msCheck.afterAltL.mindOpen, true, '导图选中节点按 Alt+L 不应关闭导图');
    assert.strictEqual(msCheck.afterAltL.laser.overlay, true, '导图选中节点按 Alt+L 应开启覆盖层镭射');
    console.log('✓ 2. 思维导图覆盖层镭射、截图与 Esc/Alt+L 验证通过');

    // 3. 考官场景界面：不关闭考官 + 覆盖层拖尾 + Esc 优先退镭射再退考官（含题本聚焦时全局键穿透）
    await win.webContents.executeJavaScript(`(() => {
      window.ExamScene.open();
      return true;
    })()`);
    await sleep(60); // 让题本 onShow 的 setTimeout focus() 执行完，模拟真实进入考官后的状态
    await win.webContents.executeJavaScript(`(() => {
      // 即使光标落在题本 textarea 中，全局组合键 Alt+L 也应直接穿透开启考官镭射
      (document.activeElement || document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'l', code: 'KeyL', altKey: true, bubbles: true, cancelable: true }));
      return true;
    })()`);
    await sleep(120);
    await drawLaserStrokeAndCapture('exam-laser.png', 280, 260, 860, 340);
    const examCheck = await win.webContents.executeJavaScript(`(() => {
      const fire = (opts) => (document.activeElement || document.body).dispatchEvent(new KeyboardEvent('keydown', Object.assign({ bubbles: true, cancelable: true }, opts)));
      const stage = document.getElementById('laser-stage');
      const beforeEsc = {
        examOpen: window.ExamScene.isActive(),
        laser: window.App.Laser.getDebugState(),
        stageDisplay: stage ? getComputedStyle(stage).display : 'missing',
      };
      fire({ key: 'Escape', code: 'Escape' });
      const afterEsc1 = {
        examOpen: window.ExamScene.isActive(),
        laser: window.App.Laser.getDebugState(),
      };
      // 退出镭射后题本已 blur，此时按单键 W 也能直接开关考官镭射
      fire({ key: 'w', code: 'KeyW' });
      const afterW = {
        examOpen: window.ExamScene.isActive(),
        laser: window.App.Laser.getDebugState(),
      };
      fire({ key: 'w', code: 'KeyW' });
      fire({ key: 'Escape', code: 'Escape' });
      const afterEsc2 = {
        examOpen: window.ExamScene.isActive(),
      };
      return { beforeEsc, afterEsc1, afterW, afterEsc2 };
    })()`);
    assert.strictEqual(examCheck.beforeEsc.examOpen, true, '考官场景开镭射不应退出考官模式');
    assert.strictEqual(examCheck.beforeEsc.laser.overlay, true, '考官场景题本聚焦时 Alt+L 应开启镭射');
    assert.notStrictEqual(examCheck.beforeEsc.stageDisplay, 'none', '考官模式下 #laser-stage 绝不可被 display:none 隐藏');
    assert.strictEqual(examCheck.afterEsc1.examOpen, true, '考官场景首次按 Esc 应只退出镭射');
    assert.strictEqual(examCheck.afterEsc1.laser.overlay, false, '考官场景首次按 Esc 后镭射关闭');
    assert.strictEqual(examCheck.afterW.examOpen, true, '考官场景非打字时按单键 W 应保持考官开启');
    assert.strictEqual(examCheck.afterW.laser.overlay, true, '考官场景非打字时按单键 W 应开启镭射');
    assert.strictEqual(examCheck.afterEsc2.examOpen, false, '考官场景第二次按 Esc 应正常退出考官模式');
    console.log('✓ 3. 考官场景覆盖层镭射、截图、display 可见性与两段式 Esc 验证通过');

    // 4. 视频播放器界面（<dialog>.showModal() Top Layer 穿透验证）
    await win.webContents.executeJavaScript(`(() => {
      const dlg = document.getElementById('video-player');
      dlg.setAttribute('data-state', 'paused');
      if (!dlg.open) dlg.showModal();
      dlg.dispatchEvent(new KeyboardEvent('keydown', { key: 'w', code: 'KeyW', bubbles: true, cancelable: true }));
      return true;
    })()`);
    await sleep(120);
    await drawLaserStrokeAndCapture('video-laser.png', 300, 320, 820, 440);
    const vpCheck = await win.webContents.executeJavaScript(`(() => {
      const dlg = document.getElementById('video-player');
      const beforeEsc = {
        vpOpen: !!dlg.open,
        laser: window.App.Laser.getDebugState(),
      };
      dlg.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
      const afterEsc1 = {
        vpOpen: !!dlg.open,
        laser: window.App.Laser.getDebugState(),
      };
      dlg.close();
      window.App.Laser.syncSurface();
      return { beforeEsc, afterEsc1 };
    })()`);
    assert.strictEqual(vpCheck.beforeEsc.vpOpen, true, '视频播放器按 W 不应关闭播放器');
    assert.strictEqual(vpCheck.beforeEsc.laser.overlay, true, '视频播放器应开启覆盖层镭射');
    assert.strictEqual(vpCheck.beforeEsc.laser.popoverOpen, true, '视频播放器上镭射 Popover 应位于 Top Layer 最顶层');
    assert.strictEqual(vpCheck.afterEsc1.vpOpen, true, '视频播放器按 Esc 应优先关闭镭射不关视频');
    assert.strictEqual(vpCheck.afterEsc1.laser.overlay, false, '视频播放器按 Esc 后镭射关闭');
    console.log('✓ 4. 视频播放器 Top Layer 穿透镭射与截图验证通过');

    // 5. PDF 资料库界面（<dialog>.showModal() + window capture 优先级验证）
    const pdfCheck = await win.webContents.executeJavaScript(`(async () => {
      await window.PdfPreview.open();
      const target = document.activeElement || document.getElementById('pdf');
      target.dispatchEvent(new KeyboardEvent('keydown', { key: 'w', code: 'KeyW', bubbles: true, cancelable: true }));
      const onState = {
        pdfOpen: window.PdfPreview.active(),
        laser: window.App.Laser.getDebugState(),
      };
      target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
      const afterEsc1 = {
        pdfOpen: window.PdfPreview.active(),
        laser: window.App.Laser.getDebugState(),
      };
      window.PdfPreview.close();
      return { onState, afterEsc1 };
    })()`);
    assert.strictEqual(pdfCheck.onState.pdfOpen, true, 'PDF 资料库按 W 不应关闭资料库');
    assert.strictEqual(pdfCheck.onState.laser.overlay, true, 'PDF 资料库应开启覆盖层镭射');
    assert.strictEqual(pdfCheck.onState.laser.popoverOpen, true, 'PDF 资料库上镭射 Popover 应置顶');
    assert.strictEqual(pdfCheck.afterEsc1.pdfOpen, true, 'PDF 资料库首次按 Esc 应只退出镭射');
    assert.strictEqual(pdfCheck.afterEsc1.laser.overlay, false, 'PDF 资料库首次按 Esc 后镭射关闭');
    console.log('✓ 5. PDF 资料库 Top Layer 穿透镭射与快捷键验证通过');

    // 6. 内置浏览器（WebContentsView 原生视图内镭射注入与清除）
    const server = http.createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<!doctype html><html><body style="background:#f5f7fa;font-family:sans-serif;padding:40px"><h1>Browser Laser Test</h1><a id="lnk" href="#clicked">Test Link</a></body></html>');
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const sampleUrl = `http://127.0.0.1:${server.address().port}/`;
    await win.webContents.executeJavaScript(`(async () => {
      await window.IncognitoBrowser.open(${JSON.stringify(sampleUrl)});
      return true;
    })()`);
    await sleep(500);
    await win.webContents.executeJavaScript(`(() => {
      window.App.doAction('toggleLaser');
      return true;
    })()`);
    await sleep(250);
    const brLaserOn = await win.webContents.executeJavaScript(`({
      brOpen: window.IncognitoBrowser.active(),
      laser: window.App.Laser.getDebugState(),
    })`);
    assert.strictEqual(brLaserOn.brOpen, true, '内置浏览器开启镭射不应关闭浏览器');
    assert.strictEqual(brLaserOn.laser.overlay, true, '内置浏览器镭射状态应为开启');
    assert.strictEqual(browserApi.isOpen(), true, '主进程浏览器应保持打开');

    // 验证 WebContentsView 网页内部确实挂载了 #__np_laser_overlay 镭射层
    const childViews = win.contentView.children || [];
    const activeWcv = childViews[childViews.length - 1];
    const hasInjectedOverlay = activeWcv && activeWcv.webContents
      ? await activeWcv.webContents.executeJavaScript(`!!document.getElementById('__np_laser_overlay')`)
      : false;
    assert.strictEqual(hasInjectedOverlay, true, '浏览器网页内应挂载 #__np_laser_overlay 覆盖层');

    // 换颜色同步验证 + 关闭验证
    await win.webContents.executeJavaScript(`(() => {
      window.App.handleControllerCommand({ type: 'cfg:colorSlot', kind: 'laser', toolId: 'laser', index: 2, color: '#00AAFF' });
      return true;
    })()`);
    await sleep(120);
    await win.webContents.executeJavaScript(`(() => {
      window.App.doAction('toggleLaser');
      return true;
    })()`);
    await sleep(180);
    const brLaserOff = await win.webContents.executeJavaScript(`({
      brOpen: window.IncognitoBrowser.active(),
      laser: window.App.Laser.getDebugState(),
    })`);
    const hasOverlayAfterOff = activeWcv && activeWcv.webContents
      ? await activeWcv.webContents.executeJavaScript(`!!document.getElementById('__np_laser_overlay')`)
      : true;
    assert.strictEqual(brLaserOff.brOpen, true, '内置浏览器关闭镭射后浏览器应保持打开');
    assert.strictEqual(brLaserOff.laser.overlay, false, '内置浏览器关闭镭射后状态应复位');
    assert.strictEqual(hasOverlayAfterOff, false, '关闭镭射后浏览器网页内覆盖层应被卸载');
    await win.webContents.executeJavaScript(`(() => { window.IncognitoBrowser.close(); return true; })()`);
    server.close();
    console.log('✓ 6. 内置浏览器原生视图镭射注入、调色与卸载验证通过');

    assert.strictEqual(errors.length, 0, '控制台不应有报错: ' + errors.join('; '));
    console.log('\nALL GLOBAL LASER TESTS PASSED (0 console errors)');
    app.exit(0);
  } catch (err) {
    console.error('TEST FAILED:', err);
    app.exit(1);
  }
});
