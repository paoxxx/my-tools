// 阶段 1 自动化测试：验证系统内录纯音频 MP3、实时 16kHz PCM 管道、音频管理与音视频改名/删除联动。
const { app, ipcMain, dialog, shell } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const profile = path.join(root, 'work', 'audio-stage1-test');
fs.rmSync(profile, { recursive: true, force: true });
fs.mkdirSync(profile, { recursive: true });
app.setPath('userData', profile);

const docsDir = path.join(profile, 'docs');
fs.mkdirSync(docsDir, { recursive: true });

let cfg = {};
const readCfg = () => cfg;
const writeCfg = (c) => { cfg = c; };
const companionToasts = [];

let pcmBytesReceived = 0;
let pcmEnded = false;
let pcmFinalized = null;

// 拦截 ipcMain.handle 以便在主进程测试中直接调用 IPC handler
const handlers = new Map();
const origHandle = ipcMain.handle.bind(ipcMain);
ipcMain.handle = (ch, fn) => {
  handlers.set(ch, fn);
  return origHandle(ch, fn);
};
const invoke = (ch, ...args) => handlers.get(ch)({}, ...args);

const mgr = require(path.join(root, 'src/recorder/manager.js')).register(
  { app, ipcMain, dialog, shell },
  () => null,
  () => docsDir,
  readCfg,
  writeCfg,
  {
    notifyCompanion: (msg) => companionToasts.push(msg),
    createPcmSession: (meta) => ({
      writePcm: (buf) => { pcmBytesReceived += buf.length; },
      endPcm: () => { pcmEnded = true; },
      finalize: async (res) => { pcmFinalized = { meta, res }; },
      abort: () => {},
    }),
  }
);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ffmpeg = fs.existsSync('/opt/homebrew/bin/ffmpeg') ? '/opt/homebrew/bin/ffmpeg' : 'ffmpeg';
const ffprobe = fs.existsSync('/opt/homebrew/bin/ffprobe') ? '/opt/homebrew/bin/ffprobe' : 'ffprobe';

app.whenReady().then(async () => {
  // 1) 验证声源配置默认全系统内录，且可切换
  assert.equal(await invoke('rec:getAudioSource'), 'system');
  assert.equal(await invoke('rec:setAudioSource', 'meeting'), 'meeting');
  assert.equal(await invoke('rec:setAudioSource', 'system'), 'system');

  // 2) 启动纯系统内录（不依赖腾讯会议视频小窗）
  const startRes = await invoke('rec:start', { audioOnly: true, noteId: 'note-test-1' });
  assert.equal(startRes.ok, true, 'audio-only start failed: ' + JSON.stringify(startRes));
  assert.equal(startRes.mode, 'audio-only');
  assert.equal(startRes.hasVideo, false);
  assert.equal(startRes.hasAudio, true);

  await sleep(1600);

  // 3) 停止并校验 MP3 落盘 + PCM 实时管道
  const stopRes = await invoke('rec:stop');
  assert.equal(stopRes.ok, true, 'stop failed: ' + JSON.stringify(stopRes));
  assert.equal(stopRes.mode, 'audio-only');
  assert.equal(stopRes.item, null, 'audio-only should not produce video item');
  assert.ok(stopRes.audioItem, 'should produce audioItem');
  assert.ok(stopRes.audioItem.fileName.endsWith('.mp3'), 'audio file must be MP3, got ' + stopRes.audioItem.fileName);
  assert.ok(fs.existsSync(stopRes.audioItem.path), 'MP3 file must exist on disk');
  assert.equal(stopRes.audioItem.noteId, 'note-test-1');
  assert.equal(stopRes.audioItem.audioSource, 'system');

  assert.ok(pcmBytesReceived > 16000, 'expected PCM bytes > 16000, got ' + pcmBytesReceived);
  assert.equal(pcmEnded, true, 'PCM stream should emit end');
  assert.ok(pcmFinalized && pcmFinalized.res && pcmFinalized.res.audioItem, 'PCM session finalize should receive audioItem');

  const codec = execFileSync(ffprobe, [
    '-v', 'error',
    '-select_streams', 'a:0',
    '-show_entries', 'stream=codec_name',
    '-of', 'default=noprint_wrappers=1:nokey=1',
    stopRes.audioItem.path,
  ], { encoding: 'utf8' }).trim();
  assert.equal(codec, 'mp3', 'ffprobe codec should be mp3, got ' + codec);

  // 4) 模拟关联视频，验证视频改名时音频 videoId 自动同步、视频删除时音频保留且自动降级为 audio-only
  const recDir = mgr.getRecordingDir();
  const fakeVideoName = 'video 2026-12-26 13_00_00.mp4';
  const fakeVideoPath = path.join(recDir, fakeVideoName);
  execFileSync(ffmpeg, ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=0x2d6cdf:s=320x200:d=1:r=30', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', fakeVideoPath]);

  const am = mgr.readAudioMeta();
  am[stopRes.audioItem.id].videoId = fakeVideoName;
  am[stopRes.audioItem.id].mode = 'video+audio';
  mgr.writeAudioMeta(am);

  let audioList = await invoke('audio:list');
  assert.equal(audioList.length, 1);
  assert.equal(audioList[0].hasVideo, true);
  assert.equal(audioList[0].videoId, fakeVideoName);

  // 视频改名 -> 音频关联自动跟随
  const rnVid = await invoke('rec:rename', fakeVideoName, '学员第一题答题视频');
  assert.equal(rnVid.ok, true);
  audioList = await invoke('audio:list');
  assert.equal(audioList[0].videoId, rnVid.item.id, 'videoId should sync on video rename');
  assert.equal(audioList[0].hasVideo, true);

  // 音频改名 -> 文件和列表更新
  const rnAud = await invoke('audio:rename', stopRes.audioItem.id, '学员第一题语音');
  assert.equal(rnAud.ok, true);
  assert.equal(rnAud.item.fileName, '学员第一题语音.mp3');
  assert.ok(fs.existsSync(rnAud.item.path));

  // 删除视频 -> 音频仍在且降级为纯音频
  await invoke('rec:remove', rnVid.item.id);
  audioList = await invoke('audio:list');
  assert.equal(audioList.length, 1);
  assert.equal(audioList[0].hasVideo, false);
  assert.equal(audioList[0].videoId, '');
  assert.equal(audioList[0].mode, 'audio-only');

  // 删除音频 -> 清理干净
  await invoke('audio:remove', rnAud.item.id);
  audioList = await invoke('audio:list');
  assert.equal(audioList.length, 0);

  assert.ok(companionToasts.some((m) => m.includes('纯语音')), 'companion toast should notify audio-only start');
  assert.ok(companionToasts.some((m) => m.includes('MP3')), 'companion toast should notify MP3 saved');

  console.log('ALL STAGE 1 AUDIO & LINKING TESTS PASSED:', {
    duration: stopRes.audioItem.duration,
    pcmBytesReceived,
    codec,
    companionToasts,
  });
  app.quit();
}).catch((err) => {
  console.error(err);
  process.exit(1);
});
