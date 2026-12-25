// 在独立 Electron 分区中验证视频采集备用工具、侧边栏视频栏、左上角红点与 QuickTime 风格隐私播放器。
const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const profile = path.join(root, 'work', 'recorder-test');
fs.rmSync(profile, { recursive: true, force: true });
fs.mkdirSync(profile, { recursive: true });
app.setPath('userData', profile);

const docsDir = path.join(profile, 'docs');
const recDir = path.join(docsDir, 'recordings');
fs.mkdirSync(recDir, { recursive: true });

// 生成两段 2 秒测试视频（不同颜色、精确到秒命名）
const ffmpeg = fs.existsSync('/opt/homebrew/bin/ffmpeg') ? '/opt/homebrew/bin/ffmpeg' : 'ffmpeg';
const v1 = path.join(recDir, '2026-12-23 16.00.01.mp4');
const v2 = path.join(recDir, '2026-12-23 16.05.09.mp4');
execFileSync(ffmpeg, ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=0x2d6cdf:s=640x400:d=2:r=30', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-g', '30', '-c:a', 'aac', '-movflags', '+faststart', v1]);
execFileSync(ffmpeg, ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=0x2a9d8f:s=640x400:d=2.4:r=30', '-f', 'lavfi', '-i', 'sine=frequency=520:duration=2.4', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-g', '30', '-c:a', 'aac', '-movflags', '+faststart', v2]);
const now = Date.now() / 1000;
fs.utimesSync(v1, now - 60, now - 60);
fs.utimesSync(v2, now, now);

let cfg = {};
const readCfg = () => cfg;
const writeCfg = (c) => { cfg = c; };
let win = null;

require(path.join(root, 'src/recorder/manager.js')).register(
  { app, ipcMain, dialog, shell },
  () => win,
  () => docsDir,
  readCfg,
  writeCfg
);

// 极简 stub 以让 index.html 正常启动，绝不触碰真实笔记目录
ipcMain.handle('notes:list', () => []);
ipcMain.handle('notes:load', () => null);
ipcMain.handle('notes:save', () => true);
ipcMain.on('notes:saveSync', (e) => { e.returnValue = true; });
ipcMain.handle('notes:remove', () => true);
ipcMain.handle('fonts:list', () => []);
ipcMain.handle('app:stale', () => false);
ipcMain.handle('win:ratio', () => false);
ipcMain.handle('scenes:list', () => []);
ipcMain.on('keys:set', () => {});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  win = new BrowserWindow({
    show: false,
    titleBarStyle: 'hiddenInset',
    width: 1120,
    height: 740,
    webPreferences: {
      preload: path.join(root, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      partition: 'recorder-test',
      backgroundThrottling: false,
    },
  });

  const c = win.webContents;
  const errors = [];
  c.on('console-message', (_, level, msg) => {
    if (level >= 3) { errors.push(msg); console.error('[console]', msg); }
  });
  const run = (code) => c.executeJavaScript(code);
  const shot = async (name) => fs.writeFileSync(path.join(profile, name + '.png'), (await c.capturePage()).toPNG());

  await win.loadFile(path.join(root, 'src/index.html'));
  for (let i = 0; i < 100 && !await run('!!window.App?.S.layout'); i++) await sleep(50);
  assert.ok(await run('!!window.App?.S.layout'), 'editor did not boot');

  // 1) 验证默认在备用/未启用区（不在主工具栏中）
  assert.equal(await run('!!document.querySelector(\'#tools .tool[data-tool="action-record"]\')'), false, 'record tool should start hidden');
  assert.equal(await run('!!document.querySelector(\'#tools .tool[data-tool="action-player"]\')'), false, 'player tool should start hidden');

  // 打开工具栏设置，确认两个工具均在“已隐藏工具”区，然后加入主工具栏
  await run('document.querySelector("#tools .manage").click(); true');
  await sleep(80);
  const hiddenTexts = await run('[...document.querySelectorAll(".toolmanager .tm-hidden button")].map(b => b.textContent.trim())');
  assert.ok(hiddenTexts.some((t) => t.includes('视频采集')), 'record tool missing from hidden area');
  assert.ok(hiddenTexts.some((t) => t.includes('视频播放器')), 'player tool missing from hidden area');

  await run('[...document.querySelectorAll(".toolmanager .tm-hidden button")].find(b => b.textContent.includes("视频采集")).click(); true');
  await sleep(60);
  await run('[...document.querySelectorAll(".toolmanager .tm-hidden button")].find(b => b.textContent.includes("视频播放器")).click(); true');
  await sleep(60);
  await run('document.querySelector(".toolmanager .tm-close").click(); true');

  const playerSlotKey = await run('document.querySelector(\'#tools .tool[data-tool="action-player"] .kbd\')?.textContent');
  const recordSlotKey = await run('document.querySelector(\'#tools .tool[data-tool="action-record"] .kbd\')?.textContent');
  assert.ok(recordSlotKey && playerSlotKey, 'toolbar slot keys should be assigned');
  console.log('Toolbar keys assigned:', { recordSlotKey, playerSlotKey });

  // 2) 验证左上角红点状态（无文字）
  c.send('rec:state', { state: 'recording', startedAt: Date.now() });
  await sleep(100);
  const dotInfo = await run(`(() => {
    const el = document.querySelector('#rec-dot');
    const r = el.getBoundingClientRect();
    return { cls: el.className, text: el.textContent, top: r.top, left: r.left, w: r.width, h: r.height };
  })()`);
  assert.ok(dotInfo.cls.includes('recording'), 'red dot should be recording');
  assert.equal(dotInfo.text, '', 'red dot must contain no text');
  assert.ok(dotInfo.top < 20 && dotInfo.left < 20, 'red dot should be in top-left corner');
  assert.equal(await run('document.querySelector(\'#tools .tool[data-tool="action-record"]\').classList.contains("recording")'), true);
  c.send('rec:state', { state: 'idle', startedAt: 0 });
  await sleep(80);
  assert.equal(await run('document.querySelector("#rec-dot").classList.contains("recording")'), false);

  // 3) 验证侧边栏「笔记 / 视频」分区与严格无缩略图列表
  await run('document.querySelector("#btn-sidebar").click(); true');
  await sleep(150);
  assert.equal(await run('document.querySelector(\'.sb-tab[data-sb="notes"]\').classList.contains("on")'), true, 'sidebar defaults to notes tab');
  await run('document.querySelector(\'.sb-tab[data-sb="videos"]\').click(); true');
  await sleep(400);
  const vidItems = await run(`[...document.querySelectorAll('#videolist .vid-item')].map(x => ({
    id: x.dataset.id,
    title: x.querySelector('.t').textContent,
    meta: x.querySelector('.d').textContent,
    hasThumb: !!x.querySelector('img,video')
  }))`);
  assert.equal(vidItems.length, 2, 'should list 2 recordings');
  assert.equal(vidItems[0].title, '2026-12-23 16:05:09', 'latest recording should be first with second precision');
  assert.equal(vidItems[1].title, '2026-12-23 16:00:01');
  assert.ok(vidItems.every((x) => !x.hasThumb), 'video list must not render clear video thumbnails');
  await shot('sidebar-videos');

  // 4) 验证点击“视频播放器”工具只打开最新一条、待播放态强制高斯模糊、无上下切换按钮
  await run('document.querySelector(\'#tools .tool[data-tool="action-player"]\').click(); true');
  await sleep(700);
  const readyState = await run(`(() => {
    const dlg = document.querySelector('#video-player');
    const vid = document.querySelector('#vp-video');
    const poster = document.querySelector('#vp-poster-img');
    const wrap = document.querySelector('.vp-poster-wrap');
    return {
      open: dlg.open,
      state: dlg.dataset.state,
      vidOpacity: getComputedStyle(vid).opacity,
      wrapOpacity: getComputedStyle(wrap).opacity,
      posterSrc: poster.getAttribute('src') || '',
      posterFilter: getComputedStyle(poster).filter,
      videoSrc: vid.getAttribute('src') || '',
      hasPrevNext: !!dlg.querySelector('[data-vp="prev"],[data-vp="next"],.vp-list')
    };
  })()`);
  assert.equal(readyState.open, true, 'player dialog should open');
  assert.equal(readyState.state, 'ready', 'player should start in ready state');
  assert.equal(readyState.vidOpacity, '0', 'video element must be hidden before play');
  assert.equal(readyState.wrapOpacity, '1', 'blurred poster wrap must cover video before play');
  assert.ok(readyState.posterSrc.includes('recording-posters'), 'blurred first-frame poster should be generated and loaded');
  assert.ok(readyState.posterFilter.includes('blur('), 'CSS Gaussian blur guard must be active');
  assert.ok(decodeURIComponent(readyState.videoSrc).includes('2026-12-23 16.05.09.mp4'), 'player must load only the latest recording');
  assert.equal(readyState.hasPrevNext, false, 'player must not have prev/next video controls');
  const playPos = await run(`(() => {
    const r = document.querySelector('.vp-big-play').getBoundingClientRect();
    return { cx: r.left + r.width / 2, cy: r.top + r.height / 2, vw: innerWidth, vh: innerHeight };
  })()`);
  assert.ok(Math.abs(playPos.cx - playPos.vw / 2) < 8 && Math.abs(playPos.cy - playPos.vh / 2) < 8, 'big play button must be centered: ' + JSON.stringify(playPos));
  await shot('player-ready-blurred');

  // 5) 验证点击播放、倍速切换、进度条快速拖拽与 Esc 退出释放解码器
  await run('document.querySelector(".vp-big-play").click(); true');
  await sleep(300);
  assert.equal(await run('document.querySelector("#video-player").dataset.state'), 'playing');
  assert.equal(await run('getComputedStyle(document.querySelector("#vp-video")).opacity'), '1');

  await run('document.querySelector(\'[data-vp="rate"]\').click(); true');
  await sleep(60);
  await run('document.querySelector(\'.vp-rate-opt[data-rate="1.5"]\').click(); true');
  await sleep(60);
  assert.equal(await run('document.querySelector("#vp-video").playbackRate'), 1.5);
  assert.equal(await run('document.querySelector(\'[data-vp="rate"]\').textContent'), '1.5x');

  // 模拟拖拽进度条到 50%
  await run(`(() => {
    const scrub = document.querySelector('.vp-scrub');
    const r = scrub.getBoundingClientRect();
    const x = r.left + r.width * 0.5;
    const y = r.top + r.height * 0.5;
    scrub.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: x, clientY: y, pointerId: 1 }));
    scrub.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0, clientX: x, clientY: y, pointerId: 1 }));
    return true;
  })()`);
  await sleep(180);
  const seekTime = await run('document.querySelector("#vp-video").currentTime');
  assert.ok(seekTime >= 0.8 && seekTime <= 1.8, 'scrub drag should jump near midpoint, got ' + seekTime);
  await shot('player-playing');

  // Esc 关闭播放器并彻底释放解码器
  c.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' });
  c.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' });
  await sleep(150);
  assert.equal(await run('document.querySelector("#video-player").open'), false, 'Esc should close player');
  assert.equal(await run('document.querySelector("#vp-video").getAttribute("src")'), null, 'video src must be cleared on close');

  // 通过位置裸键再打开 & 再关闭播放器
  const keyCode = playerSlotKey === '0' ? '0' : playerSlotKey === '-' ? '-' : playerSlotKey === '=' || playerSlotKey === '+' ? '=' : playerSlotKey;
  c.sendInputEvent({ type: 'keyDown', keyCode });
  c.sendInputEvent({ type: 'keyUp', keyCode });
  await sleep(300);
  assert.equal(await run('document.querySelector("#video-player").open'), true, 'toolbar bare key should open player');
  c.sendInputEvent({ type: 'keyDown', keyCode });
  c.sendInputEvent({ type: 'keyUp', keyCode });
  await sleep(200);
  assert.equal(await run('document.querySelector("#video-player").open'), false, 'pressing player bare key again should close player');

  assert.deepEqual(errors, [], 'no console errors expected');
  console.log('ALL RECORDER & PLAYER TESTS PASSED');
  app.quit();
}).catch((err) => {
  console.error(err);
  process.exit(1);
});
