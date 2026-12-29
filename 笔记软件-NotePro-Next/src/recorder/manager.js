const fs = require('node:fs');
const fsp = fs.promises;
const path = require('node:path');
const { createHash } = require('node:crypto');
const { spawn, execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { createInterface } = require('node:readline');
const { pathToFileURL } = require('node:url');
const doubaoAsr = require('./doubao-asr.js');
const { createTranscriptStore } = require('./transcript.js');

const execFileAsync = promisify(execFile);
const root = path.resolve(__dirname, '../..');
const binary = path.join(root, 'work', 'meeting-recorder-' + process.arch);
const swiftSource = path.join(__dirname, 'capture.swift');
const buildScript = path.join(root, 'scripts', 'build-recorder.sh');

const VIDEO_EXT_RE = /\.(mp4|mov|webm|m4v)$/i;
const AUDIO_EXT_RE = /\.(mp3|m4a|wav|aac|ogg)$/i;
const TIME_FILE_RE = /^(\d{4}-\d{2}-\d{2}) (\d{2})\.(\d{2})\.(\d{2})(.*)$/;

let building = null;

async function prepareBinary() {
  if (fs.existsSync(binary) && fs.statSync(binary).mtimeMs >= fs.statSync(swiftSource).mtimeMs) return;
  if (!building) {
    building = execFileAsync('/bin/bash', [buildScript])
      .catch((err) => { throw new Error('无法编译音视频采集组件：' + (err.stderr || err.message)); })
      .finally(() => { building = null; });
  }
  await building;
}

function findTool(name) {
  const candidates = [`/opt/homebrew/bin/${name}`, `/usr/local/bin/${name}`, `/usr/bin/${name}`];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return name;
}

function formatDisplayName(stem) {
  const m = TIME_FILE_RE.exec(stem);
  if (m) return `${m[1]} ${m[2]}:${m[3]}:${m[4]}${m[5] || ''}`;
  return stem;
}

function formatTimestampStem(date = new Date(), prefix = 'video') {
  const pad = (n) => String(n).padStart(2, '0');
  return `${prefix} ${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}_${pad(date.getMinutes())}_${pad(date.getSeconds())}`;
}

function formatAudioTimestampStem(date = new Date()) {
  return formatTimestampStem(date, 'audio');
}

function safeMediaStem(name, fallbackPrefix = 'video') {
  const cleaned = String(name || '')
    .replace(/:/g, '_')
    .replace(/[\\/*?"<>|\r\n\t]/g, '_')
    .replace(/^\.+/, '')
    .trim()
    .slice(0, 80);
  return cleaned || formatTimestampStem(new Date(), fallbackPrefix);
}

function safeVideoStem(name) {
  return safeMediaStem(name, 'video');
}

function safeAudioStem(name) {
  return safeMediaStem(name, 'audio');
}

function register({ app, ipcMain, dialog, shell, clipboard }, getWin, notesDir, readCfg, writeCfg, hooks = {}) {
  const notifyCompanion = typeof hooks.notifyCompanion === 'function' ? hooks.notifyCompanion : null;
  const broadcastLive = typeof hooks.broadcastLive === 'function' ? hooks.broadcastLive : null;
  const cacheRootDir = typeof hooks.cacheRootDir === 'function' ? hooks.cacheRootDir : null;
  let pcmSessionFactory = typeof hooks.createPcmSession === 'function' ? hooks.createPcmSession : null;
  const transcriptStore = createTranscriptStore(app.getPath('userData'));
  let activeAudioId = '';
  let liveTranscript = null;
  const transcribingIds = new Set();

  const defaultDir = () => {
    const d = path.join(notesDir(), 'recordings');
    fs.mkdirSync(d, { recursive: true });
    return d;
  };

  const getRecordingDir = () => {
    const custom = readCfg().recordingDir;
    if (custom && typeof custom === 'string' && path.isAbsolute(custom)) {
      try {
        fs.mkdirSync(custom, { recursive: true });
        return custom;
      } catch (e) { /* 回退到默认目录 */ }
    }
    return defaultDir();
  };

  const defaultAudioDir = () => {
    const d = path.join(notesDir(), 'audios');
    fs.mkdirSync(d, { recursive: true });
    return d;
  };

  const getAudioDir = () => {
    const custom = readCfg().audioDir;
    if (custom && typeof custom === 'string' && path.isAbsolute(custom)) {
      try {
        fs.mkdirSync(custom, { recursive: true });
        return custom;
      } catch (e) { /* 回退到默认目录 */ }
    }
    return defaultAudioDir();
  };

  const tmpAudioDir = () => {
    const d = cacheRootDir
      ? path.join(cacheRootDir(), '音频临时缓存')
      : path.join(app.getPath('userData'), 'tmp-audio');
    fs.mkdirSync(d, { recursive: true });
    return d;
  };

  const posterDir = () => {
    const d = cacheRootDir
      ? path.join(cacheRootDir(), '视频模糊封面缓存')
      : path.join(app.getPath('userData'), 'recording-posters');
    fs.mkdirSync(d, { recursive: true });
    return d;
  };

  // 外置独立侧边栏专用清晰缩略图目录（与主窗播放器高斯模糊封面完全隔离）
  const thumbDir = () => {
    const d = cacheRootDir
      ? path.join(cacheRootDir(), '视频缩略图缓存')
      : path.join(app.getPath('userData'), 'recording-thumbs');
    fs.mkdirSync(d, { recursive: true });
    return d;
  };

  const metaFile = () => path.join(app.getPath('userData'), 'recording-meta.json');
  function readMeta() {
    try { return JSON.parse(fs.readFileSync(metaFile(), 'utf8')) || {}; }
    catch { return {}; }
  }
  function writeMeta(meta) {
    try { fs.writeFileSync(metaFile(), JSON.stringify(meta)); } catch { /* 忽略 */ }
  }

  const audioMetaFile = () => path.join(app.getPath('userData'), 'audio-meta.json');
  function readAudioMeta() {
    try { return JSON.parse(fs.readFileSync(audioMetaFile(), 'utf8')) || {}; }
    catch { return {}; }
  }
  function writeAudioMeta(meta) {
    try { fs.writeFileSync(audioMetaFile(), JSON.stringify(meta)); } catch { /* 忽略 */ }
  }

  function getAudioSource() {
    return readCfg().audioSource === 'meeting' ? 'meeting' : 'system';
  }
  function setAudioSource(src) {
    const next = src === 'meeting' ? 'meeting' : 'system';
    const c = readCfg();
    c.audioSource = next;
    writeCfg(c);
    broadcast({ event: 'audio-source-changed', audioSource: next });
    return next;
  }

  function posterKey(filePath, stat) {
    return createHash('sha256').update(`${filePath}|${stat.mtimeMs}|${stat.size}`).digest('hex').slice(0, 24);
  }

  function posterPathFor(filePath, stat) {
    return path.join(posterDir(), posterKey(filePath, stat) + '.jpg');
  }

  function thumbPathFor(filePath, stat) {
    return path.join(thumbDir(), posterKey(filePath, stat) + '.jpg');
  }

  function fileUrlWithStamp(filePath, mtimeMs) {
    return pathToFileURL(filePath).href + '?v=' + Math.floor(mtimeMs || Date.now());
  }

  const posterPending = new Map();
  const thumbPending = new Map();
  let thumbNotifyTimer = 0;

  function scheduleThumbNotify() {
    if (thumbNotifyTimer) return;
    thumbNotifyTimer = setTimeout(() => {
      thumbNotifyTimer = 0;
      broadcast({ event: 'list-changed' });
    }, 180);
  }

  async function ensureClearThumb(filePath, stat) {
    const st = stat || await fsp.stat(filePath);
    const out = thumbPathFor(filePath, st);
    if (fs.existsSync(out) && fs.statSync(out).size > 200) {
      return fileUrlWithStamp(out, fs.statSync(out).mtimeMs);
    }
    if (thumbPending.has(out)) return thumbPending.get(out);
    const task = (async () => {
      const tmp = out + '.tmp.jpg';
      const ffmpeg = findTool('ffmpeg');
      const runShot = async (seekArgs) => {
        await execFileAsync(ffmpeg, [
          '-y', '-loglevel', 'error', '-threads', '2',
          ...seekArgs,
          '-i', filePath,
          '-vframes', '1',
          '-vf', "scale='min(720,iw)':-2",
          '-q:v', '3',
          tmp,
        ], { timeout: 15000 });
        return fs.existsSync(tmp) && fs.statSync(tmp).size > 100;
      };
      try {
        let ok = await runShot(['-ss', '0.5']).catch(() => false);
        if (!ok) ok = await runShot([]).catch(() => false);
        if (ok) {
          await fsp.rename(tmp, out);
          trimCacheDir(thumbDir(), 240).catch(() => {});
          return fileUrlWithStamp(out, Date.now());
        }
      } catch {
        /* 忽略单个坏文件 */
      } finally {
        await fsp.rm(tmp, { force: true }).catch(() => {});
      }
      return '';
    })().finally(() => thumbPending.delete(out));
    thumbPending.set(out, task);
    return task;
  }

  let thumbQueueRunning = false;
  const thumbQueue = [];
  function enqueueClearThumbs(items) {
    for (const it of items) {
      if (!it || it.thumbUrl || !it.path) continue;
      if (!thumbQueue.some((q) => q.path === it.path)) thumbQueue.push({ path: it.path });
    }
    if (thumbQueueRunning || !thumbQueue.length) return;
    thumbQueueRunning = true;
    (async () => {
      while (thumbQueue.length) {
        const batch = thumbQueue.splice(0, 2);
        const results = await Promise.all(batch.map((b) => ensureClearThumb(b.path).catch(() => '')));
        if (results.some(Boolean)) scheduleThumbNotify();
      }
    })().finally(() => { thumbQueueRunning = false; });
  }

  async function ensureBlurredPoster(filePath, stat) {
    const st = stat || await fsp.stat(filePath);
    const out = posterPathFor(filePath, st);
    if (fs.existsSync(out) && fs.statSync(out).size > 200) {
      return fileUrlWithStamp(out, fs.statSync(out).mtimeMs);
    }
    if (posterPending.has(out)) return posterPending.get(out);
    const task = (async () => {
      const tmp = out + '.tmp.jpg';
      try {
        const ffmpeg = findTool('ffmpeg');
        await execFileAsync(ffmpeg, [
          '-y', '-loglevel', 'error', '-threads', '2',
          '-i', filePath,
          '-vframes', '1',
          '-vf', "scale='min(640,iw)':-2,gblur=sigma=28:steps=2",
          '-q:v', '4',
          tmp,
        ], { timeout: 15000 });
        if (fs.existsSync(tmp) && fs.statSync(tmp).size > 100) {
          await fsp.rename(tmp, out);
          trimPosters().catch(() => {});
          return fileUrlWithStamp(out, Date.now());
        }
      } catch {
        // 即使 ffmpeg 不可用，前端仍有纯模糊保护层，绝不暴露清晰画面
      } finally {
        await fsp.rm(tmp, { force: true }).catch(() => {});
      }
      return '';
    })().finally(() => posterPending.delete(out));
    posterPending.set(out, task);
    return task;
  }

  async function trimCacheDir(dir, maxCount = 200) {
    const names = (await fsp.readdir(dir)).filter((n) => n.endsWith('.jpg'));
    if (names.length <= maxCount) return;
    const items = [];
    for (const n of names) {
      const full = path.join(dir, n);
      try { items.push({ full, mtime: (await fsp.stat(full)).mtimeMs }); } catch { /* 忽略 */ }
    }
    items.sort((a, b) => a.mtime - b.mtime);
    for (const it of items.slice(0, Math.max(0, items.length - maxCount))) {
      await fsp.rm(it.full, { force: true }).catch(() => {});
    }
  }

  function trimPosters(maxCount = 200) {
    return trimCacheDir(posterDir(), maxCount);
  }

  async function probeDuration(filePath) {
    try {
      const ffprobe = findTool('ffprobe');
      const { stdout } = await execFileAsync(ffprobe, [
        '-v', 'error',
        '-show_entries', 'format=duration',
        '-of', 'default=noprint_wrappers=1:nokey=1',
        filePath,
      ], { timeout: 6000 });
      const val = parseFloat(stdout.trim());
      return Number.isFinite(val) && val > 0 ? Math.round(val * 10) / 10 : 0;
    } catch {
      return 0;
    }
  }

  async function convertM4aToMp3(srcM4aPath, destMp3Path) {
    const tmpMp3 = destMp3Path + '.tmp.mp3';
    const ffmpeg = findTool('ffmpeg');
    try {
      await execFileAsync(ffmpeg, [
        '-y', '-loglevel', 'error', '-threads', '2',
        '-i', srcM4aPath,
        '-vn',
        '-c:a', 'libmp3lame',
        '-b:a', '96k',
        '-ar', '44100',
        '-ac', '2',
        tmpMp3,
      ], { timeout: 60000 });
      if (fs.existsSync(tmpMp3) && fs.statSync(tmpMp3).size > 256) {
        await fsp.rename(tmpMp3, destMp3Path);
        return destMp3Path;
      }
    } catch {
      await fsp.rm(tmpMp3, { force: true }).catch(() => {});
    }
    // 兜底：若 ffmpeg 不可用则保留 m4a 防止丢失录音
    const fallbackPath = destMp3Path.replace(/\.mp3$/i, '.m4a');
    await fsp.copyFile(srcM4aPath, fallbackPath);
    return fallbackPath;
  }

  // 若原生录制输出码率意外偏高，后台 2 线程轻量化压缩并保持 faststart，不阻塞播放
  async function maybeCompressInBackground(filePath, duration, size) {
    if (!duration || duration < 4) return;
    const avgBps = (size * 8) / duration;
    if (avgBps <= 1_800_000) return;
    const ffmpeg = findTool('ffmpeg');
    const tmp = filePath + '.opt.mp4';
    try {
      await execFileAsync(ffmpeg, [
        '-y', '-loglevel', 'error', '-threads', '2',
        '-i', filePath,
        '-c:v', 'h264_videotoolbox',
        '-b:v', '900k',
        '-maxrate', '1300k',
        '-bufsize', '1800k',
        '-g', '30',
        '-c:a', 'copy',
        '-movflags', '+faststart',
        tmp,
      ], { timeout: 120000 });
      if (fs.existsSync(tmp)) {
        const newStat = await fsp.stat(tmp);
        if (newStat.size > 1000 && newStat.size < size * 0.88) {
          await fsp.rename(tmp, filePath);
          broadcast({ event: 'list-changed' });
        } else {
          await fsp.rm(tmp, { force: true });
        }
      }
    } catch {
      await fsp.rm(tmp, { force: true }).catch(() => {});
    }
  }

  function findLinkedAudioMeta(base, meta, audioMetaMap) {
    if (!audioMetaMap || typeof audioMetaMap !== 'object') return null;
    if (meta && meta.audioId && audioMetaMap[meta.audioId]) return audioMetaMap[meta.audioId];
    for (const k of Object.keys(audioMetaMap)) {
      const am = audioMetaMap[k];
      if (am && am.videoId === base) return am;
    }
    return null;
  }

  async function buildItem(fullPath, stat, metaMap, audioMetaMap) {
    const base = path.basename(fullPath);
    const ext = path.extname(base);
    const stem = base.slice(0, -ext.length);
    const key = posterKey(fullPath, stat);
    const cachedPoster = path.join(posterDir(), key + '.jpg');
    const hasPoster = fs.existsSync(cachedPoster) && fs.statSync(cachedPoster).size > 200;
    const cachedThumb = path.join(thumbDir(), key + '.jpg');
    const hasThumb = fs.existsSync(cachedThumb) && fs.statSync(cachedThumb).size > 200;
    const meta = metaMap[base] || {};
    const linkedAudio = findLinkedAudioMeta(base, meta, audioMetaMap || readAudioMeta());
    let duration = typeof meta.duration === 'number' && meta.size === stat.size ? meta.duration : 0;
    if (!duration && stat.size > 2000) {
      duration = await probeDuration(fullPath);
      if (duration > 0) {
        metaMap[base] = Object.assign({}, meta, { duration, size: stat.size, mtimeMs: stat.mtimeMs });
      }
    }
    const noteId = meta.noteId || (linkedAudio && linkedAudio.noteId) || '';
    const createdAt = meta.createdAt || (linkedAudio && linkedAudio.createdAt) || stat.birthtimeMs || stat.mtimeMs;
    return {
      id: base,
      name: stem,
      displayName: formatDisplayName(stem),
      fileName: base,
      path: fullPath,
      url: fileUrlWithStamp(fullPath, stat.mtimeMs),
      posterUrl: hasPoster ? fileUrlWithStamp(cachedPoster, fs.statSync(cachedPoster).mtimeMs) : '',
      thumbUrl: hasThumb ? fileUrlWithStamp(cachedThumb, fs.statSync(cachedThumb).mtimeMs) : '',
      audioId: meta.audioId || '',
      noteId,
      shareInclude: meta.shareInclude !== false,
      size: stat.size,
      duration,
      created: Math.round(createdAt),
      modified: Math.round(stat.mtimeMs),
    };
  }

  async function buildAudioItem(fullPath, stat, audioMetaMap) {
    const base = path.basename(fullPath);
    const ext = path.extname(base);
    const stem = base.slice(0, -ext.length);
    const meta = audioMetaMap[base] || {};
    let duration = typeof meta.duration === 'number' && meta.size === stat.size ? meta.duration : 0;
    if (!duration && stat.size > 512) {
      duration = await probeDuration(fullPath);
      if (duration > 0) {
        audioMetaMap[base] = Object.assign({}, meta, { duration, size: stat.size, mtimeMs: stat.mtimeMs });
      }
    }
    const recDir = getRecordingDir();
    let videoId = meta.videoId || '';
    let videoPath = '';
    if (videoId) {
      const candidate = path.join(recDir, path.basename(videoId));
      if (fs.existsSync(candidate)) videoPath = candidate;
      else videoId = '';
    }
    const sidecarTxt = (ext ? fullPath.slice(0, -ext.length) : fullPath) + '.txt';
    const hasTxt = fs.existsSync(sidecarTxt) && fs.statSync(sidecarTxt).size > 0;
    let transcriptStatus = transcribingIds.has(base) ? 'live' : (meta.transcriptStatus || 'none');
    let preview = meta.preview || '';
    if (transcriptStatus === 'none' || !preview) {
      const savedDoc = transcriptStore.loadTranscript(base);
      if (savedDoc && savedDoc.fullText) {
        transcriptStatus = transcribingIds.has(base) ? 'live' : (savedDoc.status || 'done');
        preview = transcriptStore.previewSnippet(savedDoc);
      }
    }
    return {
      id: base,
      name: stem,
      displayName: formatDisplayName(stem),
      fileName: base,
      path: fullPath,
      url: fileUrlWithStamp(fullPath, stat.mtimeMs),
      txtPath: hasTxt ? sidecarTxt : '',
      size: stat.size,
      duration,
      created: Math.round(meta.createdAt || stat.birthtimeMs || stat.mtimeMs),
      modified: Math.round(stat.mtimeMs),
      mode: videoPath ? 'video+audio' : (meta.mode || 'audio-only'),
      audioSource: meta.audioSource || 'system',
      videoId,
      videoPath,
      hasVideo: !!videoPath,
      noteId: meta.noteId || '',
      shareInclude: meta.shareInclude !== false,
      transcriptStatus,
      preview,
      hasTranscript: transcriptStatus === 'done' || !!preview,
    };
  }

  async function listVideos() {
    const dir = getRecordingDir();
    await fsp.mkdir(dir, { recursive: true });
    const entries = await fsp.readdir(dir);
    const metaMap = readMeta();
    const audioMetaMap = readAudioMeta();
    const metaBefore = JSON.stringify(metaMap);
    const items = [];
    for (const name of entries) {
      if (name.startsWith('.') || !VIDEO_EXT_RE.test(name)) continue;
      const full = path.join(dir, name);
      try {
        const st = await fsp.lstat(full);
        if (!st.isFile() || st.isSymbolicLink() || st.size < 256) continue;
        items.push(await buildItem(full, st, metaMap, audioMetaMap));
      } catch { /* 跳过无效文件 */ }
    }
    if (JSON.stringify(metaMap) !== metaBefore) writeMeta(metaMap);
    items.sort((a, b) => b.modified - a.modified || b.fileName.localeCompare(a.fileName));
    enqueueClearThumbs(items);
    return items;
  }

  async function listAudios() {
    const dir = getAudioDir();
    await fsp.mkdir(dir, { recursive: true });
    const entries = await fsp.readdir(dir);
    const metaMap = readAudioMeta();
    const metaBefore = JSON.stringify(metaMap);
    const items = [];
    for (const name of entries) {
      if (name.startsWith('.') || !AUDIO_EXT_RE.test(name)) continue;
      const full = path.join(dir, name);
      try {
        const st = await fsp.lstat(full);
        if (!st.isFile() || st.isSymbolicLink() || st.size < 128) continue;
        items.push(await buildAudioItem(full, st, metaMap));
      } catch { /* 跳过无效文件 */ }
    }
    if (JSON.stringify(metaMap) !== metaBefore) writeAudioMeta(metaMap);
    items.sort((a, b) => b.modified - a.modified || b.fileName.localeCompare(a.fileName));
    return items;
  }

  let state = 'idle'; // 'idle' | 'starting' | 'recording' | 'saving'
  let activeMode = ''; // 'video+audio' | 'audio-only' | ''
  let activeProc = null;
  let activeInfo = null;
  let startedAt = 0;
  let stopPromise = null;

  function latestId() {
    return readCfg().lastRecordingId || '';
  }
  function setLatestId(id) {
    const c = readCfg();
    c.lastRecordingId = id || '';
    writeCfg(c);
  }
  function latestAudioId() {
    return readCfg().lastAudioId || '';
  }
  function setLatestAudioId(id) {
    const c = readCfg();
    c.lastAudioId = id || '';
    writeCfg(c);
  }

  async function getLatestVideo() {
    const items = await listVideos();
    if (!items.length) return null;
    const preferred = latestId();
    const match = preferred ? items.find((x) => x.id === preferred) : null;
    const item = match || items[0];
    if (!item.posterUrl) {
      item.posterUrl = await ensureBlurredPoster(item.path);
    }
    return item;
  }

  async function getLatestAudio() {
    const items = await listAudios();
    if (!items.length) return null;
    const preferred = latestAudioId();
    const match = preferred ? items.find((x) => x.id === preferred) : null;
    return match || items[0];
  }

  function broadcast(payload) {
    const w = getWin();
    if (w && !w.isDestroyed()) {
      w.webContents.send('rec:state', Object.assign({
        state,
        mode: activeMode,
        activeAudioId,
        audioSource: getAudioSource(),
        startedAt,
        dir: getRecordingDir(),
        isCustomDir: getRecordingDir() !== defaultDir(),
        audioDir: getAudioDir(),
        isCustomAudioDir: getAudioDir() !== defaultAudioDir(),
      }, payload || {}));
    }
  }

  function createBuiltInDoubaoSession({ audioId, audioPath, videoId }) {
    const asrCfg = transcriptStore.readAsrConfig();
    if (!asrCfg.appId || !asrCfg.token) return null;

    let lastPushAt = 0;
    let pushTimer = 0;
    let latestDoc = transcriptStore.buildTranscriptDoc({
      audioId,
      videoId,
      status: 'live',
      error: '',
      durationMs: 0,
    }, { text: '', utterances: [] }, { autoParagraph: asrCfg.autoParagraph });
    liveTranscript = latestDoc;

    const pushLive = (event, force = false) => {
      if (!broadcastLive) return;
      const emit = () => {
        pushTimer = 0;
        lastPushAt = Date.now();
        broadcastLive({
          event,
          audioId,
          videoId: latestDoc.videoId,
          live: event !== 'done' && event !== 'error',
          doc: latestDoc,
        });
      };
      if (force || Date.now() - lastPushAt >= 120) {
        clearTimeout(pushTimer);
        emit();
      } else if (!pushTimer) {
        pushTimer = setTimeout(emit, 120);
      }
    };

    const session = doubaoAsr.createDoubaoSession(asrCfg, {
      onConnected: () => {
        pushLive('connected', true);
      },
      onUpdate: (u) => {
        latestDoc = transcriptStore.buildTranscriptDoc({
          audioId,
          videoId: latestDoc.videoId,
          status: 'live',
          error: '',
          durationMs: Math.round((u.billedSeconds || 0) * 1000),
        }, u, { autoParagraph: asrCfg.autoParagraph });
        liveTranscript = latestDoc;
        pushLive('update', !!u.isFinal);
      },
      onError: (msg) => {
        latestDoc = Object.assign({}, latestDoc, { status: 'error', error: msg || '豆包语音识别异常' });
        liveTranscript = latestDoc;
        pushLive('error', true);
        if (notifyCompanion) notifyCompanion('语音转文字提示：' + latestDoc.error, 3200);
      },
    });

    session.start();
    pushLive('started', true);

    return {
      isLiveAsr: true,
      writePcm: (chunk) => session.writePcm(chunk),
      endPcm: () => session.endPcm(),
      abort: () => {
        clearTimeout(pushTimer);
        session.abort();
        if (liveTranscript && liveTranscript.audioId === audioId) liveTranscript = null;
      },
      finalize: async ({ audioItem, videoItem }) => {
        clearTimeout(pushTimer);
        const res = await session.finish(5500);
        if (res && res.billedSeconds > 0) {
          transcriptStore.addUsedSeconds(res.billedSeconds);
        }
        const finalId = (audioItem && audioItem.id) || audioId;
        const finalPath = (audioItem && audioItem.path) || audioPath;
        const finalVideoId = (videoItem && videoItem.id) || '';
        const finalResult = (res && res.result) || session.getLatest() || { text: '', utterances: [] };
        const errText = (!res.ok && res.error) ? res.error : '';
        const hasContent = !!(finalResult.text || (finalResult.utterances && finalResult.utterances.length));
        const finalStatus = hasContent ? 'done' : (errText ? 'error' : 'done');

        const finalDoc = transcriptStore.buildTranscriptDoc({
          audioId: finalId,
          videoId: finalVideoId,
          status: finalStatus,
          error: errText,
          durationMs: Math.round(((audioItem && audioItem.duration) || res.billedSeconds || 0) * 1000),
        }, finalResult, { autoParagraph: asrCfg.autoParagraph });

        transcriptStore.saveTranscript(finalId, finalDoc);
        const txtPath = hasContent ? transcriptStore.writeSidecarTxt(finalPath, finalDoc) : '';

        const am = readAudioMeta();
        if (am[finalId]) {
          am[finalId].transcriptStatus = finalStatus;
          am[finalId].preview = transcriptStore.previewSnippet(finalDoc);
          am[finalId].txtPath = txtPath;
          writeAudioMeta(am);
        }
        if (liveTranscript && liveTranscript.audioId === audioId) liveTranscript = null;
        if (broadcastLive) {
          broadcastLive({ event: 'done', audioId: finalId, videoId: finalVideoId, live: false, doc: finalDoc });
        }
        broadcast({ event: 'audio-list-changed' });
      },
    };
  }

  function uniqueOutputPath(dir, prefix = 'video', ext = '.mp4', date = new Date()) {
    const stem = formatTimestampStem(date, prefix);
    let candidate = path.join(dir, `${stem}${ext}`);
    let idx = 2;
    while (fs.existsSync(candidate)) {
      candidate = path.join(dir, `${stem}（${idx}）${ext}`);
      idx += 1;
    }
    return candidate;
  }

  async function startRecording(options = {}) {
    if (state === 'recording' || state === 'starting') {
      return { ok: true, state, mode: activeMode, startedAt };
    }
    if (state === 'saving') {
      return { ok: false, code: 'BUSY', error: '正在保存上一段录制，请稍候' };
    }

    state = 'starting';
    activeMode = '';
    broadcast();
    try {
      await prepareBinary();
    } catch (err) {
      state = 'idle';
      broadcast({ error: err.message });
      return { ok: false, code: 'BUILD_FAILED', error: err.message };
    }

    const now = new Date();
    const videoDir = getRecordingDir();
    const audioDir = getAudioDir();
    const outPath = uniqueOutputPath(videoDir, 'video', '.mp4', now);
    const audioOutMp3 = uniqueOutputPath(audioDir, 'audio', '.mp3', now);
    const tmpAudioM4a = path.join(tmpAudioDir(), `rec-${Date.now()}-${Math.random().toString(16).slice(2, 8)}.m4a`);
    const tmpPoster = path.join(posterDir(), `tmp-${Date.now()}-${Math.random().toString(16).slice(2, 8)}.jpg`);
    const audioSource = options && (options.audioSource === 'meeting' || options.audioSource === 'system')
      ? options.audioSource
      : getAudioSource();
    const audioOnly = !!(options && options.audioOnly);
    const noteId = (options && typeof options.noteId === 'string') ? options.noteId : '';

    // 优先使用注入的 PCM 会话工厂（如自动化测试），否则自动接入豆包流式识别 2.0
    const plannedAudioId = path.basename(audioOutMp3);
    activeAudioId = plannedAudioId;
    let pcmSession = null;
    if (pcmSessionFactory) {
      try {
        pcmSession = pcmSessionFactory({
          audioId: plannedAudioId,
          audioPath: audioOutMp3,
          videoId: path.basename(outPath),
          noteId,
          startedAt: now.getTime(),
        });
      } catch { pcmSession = null; }
    } else {
      try {
        pcmSession = createBuiltInDoubaoSession({
          audioId: plannedAudioId,
          audioPath: audioOutMp3,
          videoId: audioOnly ? '' : path.basename(outPath),
        });
      } catch { pcmSession = null; }
    }

    const spawnArgs = [
      '--record',
      '--audio-output', tmpAudioM4a,
      '--audio-source', audioSource,
    ];
    if (!audioOnly) {
      spawnArgs.push('--output', outPath, '--poster', tmpPoster);
    } else {
      spawnArgs.push('--audio-only');
    }
    if (pcmSession) {
      spawnArgs.push('--pcm-fd', '3');
    }

    const stdio = pcmSession ? ['pipe', 'pipe', 'pipe', 'pipe'] : ['pipe', 'pipe', 'pipe'];

    return new Promise((resolve) => {
      let settled = false;
      const child = spawn(binary, spawnArgs, { stdio });
      activeProc = child;
      activeInfo = {
        outPath,
        audioOutMp3,
        tmpAudioM4a,
        tmpPoster,
        audioOnly,
        audioSource,
        noteId,
        pcmSession,
        createdAt: now.getTime(),
        stoppedResult: null,
        stopResolve: null,
      };

      if (pcmSession && child.stdio[3]) {
        child.stdio[3].on('data', (chunk) => {
          try { pcmSession.writePcm?.(chunk); } catch { /* 忽略转写回调异常，绝不影响本地录音 */ }
        });
        child.stdio[3].on('end', () => {
          try { pcmSession.endPcm?.(); } catch { /* 忽略 */ }
        });
      }

      let stderrText = '';
      child.stderr.on('data', (chunk) => { stderrText += String(chunk || ''); });

      const finishResolveStart = (res) => {
        if (settled) return;
        settled = true;
        resolve(res);
      };

      const startTimer = setTimeout(() => {
        if (!settled) {
          try { child.kill('SIGKILL'); } catch { /* 忽略 */ }
          state = 'idle';
          activeMode = '';
          activeProc = null;
          activeInfo = null;
          try { pcmSession?.abort?.('TIMEOUT'); } catch {}
          broadcast({ error: '采集启动超时' });
          finishResolveStart({ ok: false, code: 'TIMEOUT', error: '音视频采集启动超时，请重试' });
        }
      }, 15000);

      createInterface({ input: child.stdout }).on('line', async (line) => {
        let msg;
        try { msg = JSON.parse(line); } catch { return; }
        if (msg.event === 'started' && msg.ok) {
          clearTimeout(startTimer);
          state = 'recording';
          activeMode = msg.mode || (msg.hasVideo ? 'video+audio' : 'audio-only');
          startedAt = Date.now();
          broadcast({
            event: 'started',
            mode: activeMode,
            hasVideo: !!msg.hasVideo,
            hasAudio: !!msg.hasAudio,
            audioSource: msg.audioSource || audioSource,
            windowId: msg.windowId || 0,
            width: msg.width || 0,
            height: msg.height || 0,
          });
          if (notifyCompanion) {
            notifyCompanion(activeMode === 'video+audio' ? '已开始音视频同步录制' : '未检测到视频小窗，已开始纯语音系统内录', 1800);
          }
          finishResolveStart({
            ok: true,
            state,
            mode: activeMode,
            hasVideo: !!msg.hasVideo,
            hasAudio: !!msg.hasAudio,
            startedAt,
            windowId: msg.windowId || 0,
          });
        } else if (msg.event === 'video_ended') {
          activeMode = 'audio-only';
          broadcast({ event: 'video_ended', mode: activeMode, reason: msg.reason || 'window_closed' });
          if (notifyCompanion) notifyCompanion('视频小窗已关闭，继续录音中…', 2000);
        } else if (msg.event === 'level') {
          broadcast({ event: 'level', rms: msg.rms });
        } else if (msg.event === 'error') {
          clearTimeout(startTimer);
          state = 'idle';
          activeMode = '';
          activeAudioId = '';
          startedAt = 0;
          if (activeProc === child) { activeProc = null; activeInfo = null; }
          try { pcmSession?.abort?.(msg.code || 'ERROR'); } catch {}
          fsp.rm(tmpPoster, { force: true }).catch(() => {});
          fsp.rm(outPath, { force: true }).catch(() => {});
          fsp.rm(tmpAudioM4a, { force: true }).catch(() => {});
          broadcast({ error: msg.error, code: msg.code });
          finishResolveStart({ ok: false, code: msg.code || 'ERROR', error: msg.error || '无法开始录制' });
        } else if (msg.event === 'stopped') {
          if (activeInfo) activeInfo.stoppedResult = msg;
        }
      });

      child.on('error', (err) => {
        clearTimeout(startTimer);
        state = 'idle';
        activeMode = '';
        startedAt = 0;
        if (activeProc === child) { activeProc = null; activeInfo = null; }
        try { pcmSession?.abort?.('SPAWN_ERROR'); } catch {}
        fsp.rm(tmpPoster, { force: true }).catch(() => {});
        fsp.rm(tmpAudioM4a, { force: true }).catch(() => {});
        broadcast({ error: err.message });
        finishResolveStart({ ok: false, code: 'SPAWN_ERROR', error: '无法启动采集进程：' + err.message });
      });

      child.on('exit', async () => {
        clearTimeout(startTimer);
        const info = activeInfo;
        const wasRecording = state === 'recording' || state === 'saving';
        if (activeProc === child) {
          activeProc = null;
          activeInfo = null;
        }

        const result = info && info.stoppedResult;
        if (!settled) {
          state = 'idle';
          activeMode = '';
          startedAt = 0;
          try { info?.pcmSession?.abort?.('EXIT'); } catch {}
          fsp.rm(tmpPoster, { force: true }).catch(() => {});
          fsp.rm(tmpAudioM4a, { force: true }).catch(() => {});
          const errMsg = (result && result.error) || stderrText.trim() || '无法启动录制';
          broadcast({ error: errMsg });
          finishResolveStart({ ok: false, code: (result && result.code) || 'EXIT', error: errMsg });
          return;
        }

        let videoItem = null;
        let audioItem = null;
        let stopRes = { ok: false, error: (result && result.error) || '录制保存失败' };
        const hasVideoFile = !!(result && result.hasVideo && fs.existsSync(outPath));
        const hasAudioFile = !!(result && result.hasAudio && fs.existsSync(tmpAudioM4a));

        if (result && result.ok && (hasVideoFile || hasAudioFile)) {
          try {
            let finalAudioPath = '';
            let finalAudioBase = '';
            if (hasAudioFile) {
              finalAudioPath = await convertM4aToMp3(tmpAudioM4a, audioOutMp3);
              finalAudioBase = path.basename(finalAudioPath);
            }
            await fsp.rm(tmpAudioM4a, { force: true }).catch(() => {});

            const videoBase = hasVideoFile ? path.basename(outPath) : '';

            if (hasVideoFile) {
              const st = await fsp.stat(outPath);
              const finalPoster = posterPathFor(outPath, st);
              if (fs.existsSync(tmpPoster) && fs.statSync(tmpPoster).size > 100) {
                await fsp.rename(tmpPoster, finalPoster).catch(async () => {
                  await fsp.copyFile(tmpPoster, finalPoster);
                  await fsp.rm(tmpPoster, { force: true });
                });
                trimPosters().catch(() => {});
              } else {
                await fsp.rm(tmpPoster, { force: true }).catch(() => {});
              }

              const metaMap = readMeta();
              metaMap[videoBase] = {
                duration: typeof result.duration === 'number' && result.duration > 0 ? result.duration : await probeDuration(outPath),
                size: st.size,
                mtimeMs: st.mtimeMs,
                width: result.width || 0,
                height: result.height || 0,
                audioId: finalAudioBase,
                noteId,
                createdAt: info ? info.createdAt : Date.now(),
              };
              writeMeta(metaMap);
              setLatestId(videoBase);

              videoItem = await buildItem(outPath, st, metaMap);
              if (!videoItem.posterUrl) {
                videoItem.posterUrl = await ensureBlurredPoster(outPath, st);
              }
              if (!videoItem.thumbUrl) {
                ensureClearThumb(outPath, st).then((u) => { if (u) scheduleThumbNotify(); }).catch(() => {});
              }
              maybeCompressInBackground(outPath, videoItem.duration, st.size).catch(() => {});
            } else {
              await fsp.rm(tmpPoster, { force: true }).catch(() => {});
              await fsp.rm(outPath, { force: true }).catch(() => {});
            }

            if (finalAudioPath && fs.existsSync(finalAudioPath)) {
              const ast = await fsp.stat(finalAudioPath);
              const audioMetaMap = readAudioMeta();
              const audioDur = (typeof result.audioDuration === 'number' && result.audioDuration > 0)
                ? result.audioDuration
                : await probeDuration(finalAudioPath);
              audioMetaMap[finalAudioBase] = {
                duration: audioDur,
                size: ast.size,
                mtimeMs: ast.mtimeMs,
                mode: hasVideoFile ? 'video+audio' : 'audio-only',
                audioSource: result.audioSource || audioSource,
                videoId: videoBase,
                noteId,
                transcriptStatus: info && info.pcmSession ? 'live' : 'none',
                createdAt: info ? info.createdAt : Date.now(),
              };
              writeAudioMeta(audioMetaMap);
              setLatestAudioId(finalAudioBase);
              audioItem = await buildAudioItem(finalAudioPath, ast, audioMetaMap);
            }

            if (info && info.pcmSession) {
              try {
                await info.pcmSession.finalize?.({
                  audioItem,
                  videoItem,
                  mode: hasVideoFile ? 'video+audio' : 'audio-only',
                });
              } catch { /* 忽略转写收尾异常 */ }
            }

            const finalMode = hasVideoFile ? 'video+audio' : 'audio-only';
            stopRes = {
              ok: true,
              mode: finalMode,
              item: videoItem,
              audioItem,
              reason: result.reason || 'user',
            };
          } catch (err) {
            stopRes = { ok: false, error: '录制落盘整理失败：' + err.message };
          }
        } else {
          await fsp.rm(tmpPoster, { force: true }).catch(() => {});
          await fsp.rm(outPath, { force: true }).catch(() => {});
          await fsp.rm(tmpAudioM4a, { force: true }).catch(() => {});
          try { info?.pcmSession?.abort?.(result?.code || 'EMPTY'); } catch {}
        }

        const endedMode = stopRes.mode || activeMode;
        state = 'idle';
        activeMode = '';
        activeAudioId = '';
        startedAt = 0;
        if (wasRecording) {
          broadcast({
            event: 'stopped',
            mode: endedMode,
            latest: videoItem,
            latestAudio: audioItem,
            reason: result && result.reason,
            error: stopRes.ok ? '' : stopRes.error,
          });
          if (stopRes.ok && notifyCompanion) {
            if (videoItem && audioItem) notifyCompanion('已保存视频与音频（MP3）', 1800);
            else if (audioItem) notifyCompanion('已保存纯语音录音（MP3）', 1800);
          }
        }
        if (info && info.stopResolve) info.stopResolve(stopRes);
      });
    });
  }

  async function stopRecording() {
    if (stopPromise) return stopPromise;
    if (!activeProc || (state !== 'recording' && state !== 'starting')) {
      state = 'idle';
      activeMode = '';
      startedAt = 0;
      broadcast();
      return { ok: true, idle: true };
    }
    state = 'saving';
    broadcast();
    const proc = activeProc;
    const info = activeInfo;
    stopPromise = new Promise((resolve) => {
      const done = (res) => {
        clearTimeout(killTimer);
        stopPromise = null;
        resolve(res);
      };
      if (info) info.stopResolve = done;
      const killTimer = setTimeout(() => {
        try { proc.kill('SIGKILL'); } catch { /* 忽略 */ }
        done({ ok: false, error: '结束采集超时' });
      }, 15000);
      try {
        proc.stdin.write('stop\n');
        proc.stdin.end();
      } catch {
        try { proc.kill('SIGTERM'); } catch { /* 忽略 */ }
      }
    });
    return stopPromise;
  }

  ipcMain.handle('rec:status', async () => ({
    state,
    mode: activeMode,
    audioSource: getAudioSource(),
    startedAt,
    dir: getRecordingDir(),
    defaultDir: defaultDir(),
    isCustomDir: getRecordingDir() !== defaultDir(),
    audioDir: getAudioDir(),
    defaultAudioDir: defaultAudioDir(),
    isCustomAudioDir: getAudioDir() !== defaultAudioDir(),
    latest: await getLatestVideo(),
    latestAudio: await getLatestAudio(),
  }));

  ipcMain.handle('rec:probe', async () => {
    try {
      await prepareBinary();
      const { stdout } = await execFileAsync(binary, ['--probe'], { timeout: 10000 });
      return JSON.parse(stdout.trim());
    } catch (err) {
      const raw = (err && err.stdout ? String(err.stdout).trim() : '');
      if (raw) {
        try { return JSON.parse(raw); } catch { /* 忽略 */ }
      }
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('rec:start', (e, opts) => startRecording(opts || {}));
  ipcMain.handle('rec:stop', () => stopRecording());
  ipcMain.handle('rec:list', () => listVideos());
  ipcMain.handle('rec:latest', () => getLatestVideo());
  ipcMain.handle('rec:getAudioSource', () => getAudioSource());
  ipcMain.handle('rec:setAudioSource', (e, src) => setAudioSource(src));

  ipcMain.handle('rec:poster', async (e, id) => {
    if (!id || typeof id !== 'string') return '';
    const full = path.join(getRecordingDir(), path.basename(id));
    if (!fs.existsSync(full)) return '';
    return ensureBlurredPoster(full);
  });

  ipcMain.handle('rec:thumb', async (e, id) => {
    if (!id || typeof id !== 'string') return '';
    const full = path.join(getRecordingDir(), path.basename(id));
    if (!fs.existsSync(full)) return '';
    return ensureClearThumb(full);
  });

  ipcMain.handle('rec:rename', async (e, id, newTitle) => {
    if (!id || typeof id !== 'string') return { ok: false, error: '无效文件' };
    const dir = getRecordingDir();
    const oldBase = path.basename(id);
    const oldPath = path.join(dir, oldBase);
    if (!fs.existsSync(oldPath)) return { ok: false, error: '文件不存在' };
    const ext = path.extname(oldBase) || '.mp4';
    const stem = safeVideoStem(newTitle);
    let nextBase = stem + ext;
    if (nextBase === oldBase) return { ok: true, id: oldBase };
    let idx = 2;
    while (fs.existsSync(path.join(dir, nextBase))) {
      nextBase = `${stem}（${idx}）${ext}`;
      idx += 1;
    }
    const nextPath = path.join(dir, nextBase);
    await fsp.rename(oldPath, nextPath);
    const metaMap = readMeta();
    if (metaMap[oldBase]) {
      metaMap[nextBase] = metaMap[oldBase];
      delete metaMap[oldBase];
      writeMeta(metaMap);
    }
    // 同步维护音频元数据的 videoId 关联，改名不断联
    const audioMetaMap = readAudioMeta();
    let audioMetaDirty = false;
    for (const k of Object.keys(audioMetaMap)) {
      if (audioMetaMap[k] && audioMetaMap[k].videoId === oldBase) {
        audioMetaMap[k].videoId = nextBase;
        audioMetaDirty = true;
      }
    }
    if (audioMetaDirty) writeAudioMeta(audioMetaMap);

    if (latestId() === oldBase) setLatestId(nextBase);
    const st = await fsp.stat(nextPath);
    const item = await buildItem(nextPath, st, metaMap);
    broadcast({ event: 'list-changed' });
    return { ok: true, item };
  });

  ipcMain.handle('rec:remove', async (e, id) => {
    if (!id || typeof id !== 'string') return { ok: false };
    const dir = getRecordingDir();
    const base = path.basename(id);
    const full = path.join(dir, base);
    if (fs.existsSync(full)) {
      try {
        const st = await fsp.stat(full);
        await fsp.rm(posterPathFor(full, st), { force: true }).catch(() => {});
        await fsp.rm(thumbPathFor(full, st), { force: true }).catch(() => {});
      } catch { /* 忽略 */ }
      await fsp.rm(full, { force: true });
    }
    const metaMap = readMeta();
    if (metaMap[base]) { delete metaMap[base]; writeMeta(metaMap); }
    const audioMetaMap = readAudioMeta();
    let audioMetaDirty = false;
    for (const k of Object.keys(audioMetaMap)) {
      if (audioMetaMap[k] && audioMetaMap[k].videoId === base) {
        audioMetaMap[k].videoId = '';
        audioMetaMap[k].mode = 'audio-only';
        audioMetaDirty = true;
      }
    }
    if (audioMetaDirty) writeAudioMeta(audioMetaMap);

    if (latestId() === base) setLatestId('');
    broadcast({ event: 'list-changed' });
    return { ok: true };
  });

  ipcMain.handle('rec:reveal', (e, id) => {
    const dir = getRecordingDir();
    if (id && typeof id === 'string') {
      const full = path.join(dir, path.basename(id));
      if (fs.existsSync(full)) { shell.showItemInFolder(full); return true; }
    }
    shell.openPath(dir);
    return true;
  });

  ipcMain.handle('rec:getDir', () => ({
    dir: getRecordingDir(),
    defaultDir: defaultDir(),
    isCustomDir: getRecordingDir() !== defaultDir(),
  }));

  ipcMain.handle('rec:chooseDir', async () => {
    const parent = getWin();
    const r = await dialog.showOpenDialog(parent, {
      title: '选择视频保存文件夹',
      defaultPath: getRecordingDir(),
      buttonLabel: '存到这里',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (r.canceled || !r.filePaths.length) return { canceled: true, dir: getRecordingDir() };
    const nextDir = r.filePaths[0];
    const c = readCfg();
    c.recordingDir = nextDir;
    writeCfg(c);
    broadcast({ event: 'dir-changed' });
    return { canceled: false, dir: nextDir, isCustomDir: nextDir !== defaultDir() };
  });

  ipcMain.handle('rec:resetDir', () => {
    const c = readCfg();
    delete c.recordingDir;
    writeCfg(c);
    broadcast({ event: 'dir-changed' });
    return { dir: defaultDir(), isCustomDir: false };
  });

  ipcMain.handle('rec:openPermission', () => {
    if (process.platform === 'darwin') {
      shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture').catch(() => {});
    }
    return true;
  });

  // ---------- 音频（MP3）独立管理 IPC ----------
  ipcMain.handle('audio:list', () => listAudios());
  ipcMain.handle('audio:latest', () => getLatestAudio());

  ipcMain.handle('audio:rename', async (e, id, newTitle) => {
    if (!id || typeof id !== 'string') return { ok: false, error: '无效音频文件' };
    const dir = getAudioDir();
    const oldBase = path.basename(id);
    const oldPath = path.join(dir, oldBase);
    if (!fs.existsSync(oldPath)) return { ok: false, error: '音频文件不存在' };
    const ext = path.extname(oldBase) || '.mp3';
    const stem = safeAudioStem(newTitle);
    let nextBase = stem + ext;
    if (nextBase === oldBase) return { ok: true, id: oldBase };
    let idx = 2;
    while (fs.existsSync(path.join(dir, nextBase))) {
      nextBase = `${stem}（${idx}）${ext}`;
      idx += 1;
    }
    const nextPath = path.join(dir, nextBase);
    await fsp.rename(oldPath, nextPath);
    // 同步重命名同目录 .txt 与转写记录
    const oldTxt = oldPath.slice(0, -ext.length) + '.txt';
    const nextTxt = nextPath.slice(0, -ext.length) + '.txt';
    if (fs.existsSync(oldTxt)) {
      await fsp.rename(oldTxt, nextTxt).catch(() => {});
    }
    transcriptStore.renameTranscript(oldBase, nextBase);
    const audioMetaMap = readAudioMeta();
    if (audioMetaMap[oldBase]) {
      audioMetaMap[nextBase] = audioMetaMap[oldBase];
      if (fs.existsSync(nextTxt)) audioMetaMap[nextBase].txtPath = nextTxt;
      delete audioMetaMap[oldBase];
      writeAudioMeta(audioMetaMap);
    }
    const metaMap = readMeta();
    let videoMetaDirty = false;
    for (const k of Object.keys(metaMap)) {
      if (metaMap[k] && metaMap[k].audioId === oldBase) {
        metaMap[k].audioId = nextBase;
        videoMetaDirty = true;
      }
    }
    if (videoMetaDirty) writeMeta(metaMap);
    if (latestAudioId() === oldBase) setLatestAudioId(nextBase);
    const st = await fsp.stat(nextPath);
    const item = await buildAudioItem(nextPath, st, audioMetaMap);
    broadcast({ event: 'audio-list-changed' });
    return { ok: true, item };
  });

  ipcMain.handle('audio:remove', async (e, id) => {
    if (!id || typeof id !== 'string') return { ok: false };
    const dir = getAudioDir();
    const base = path.basename(id);
    const full = path.join(dir, base);
    if (fs.existsSync(full)) {
      await fsp.rm(full, { force: true });
    }
    const ext = path.extname(base);
    if (ext) {
      const sidecarTxt = full.slice(0, -ext.length) + '.txt';
      await fsp.rm(sidecarTxt, { force: true }).catch(() => {});
    }
    await transcriptStore.removeTranscript(base);
    const audioMetaMap = readAudioMeta();
    if (audioMetaMap[base]) { delete audioMetaMap[base]; writeAudioMeta(audioMetaMap); }
    const metaMap = readMeta();
    let videoMetaDirty = false;
    for (const k of Object.keys(metaMap)) {
      if (metaMap[k] && metaMap[k].audioId === base) {
        metaMap[k].audioId = '';
        videoMetaDirty = true;
      }
    }
    if (videoMetaDirty) writeMeta(metaMap);
    if (latestAudioId() === base) setLatestAudioId('');
    broadcast({ event: 'audio-list-changed' });
    return { ok: true };
  });

  ipcMain.handle('audio:reveal', (e, id) => {
    const dir = getAudioDir();
    if (id && typeof id === 'string') {
      const full = path.join(dir, path.basename(id));
      if (fs.existsSync(full)) { shell.showItemInFolder(full); return true; }
    }
    shell.openPath(dir);
    return true;
  });

  ipcMain.handle('audio:getDir', () => ({
    dir: getAudioDir(),
    defaultDir: defaultAudioDir(),
    isCustomDir: getAudioDir() !== defaultAudioDir(),
  }));

  ipcMain.handle('audio:chooseDir', async () => {
    const parent = getWin();
    const r = await dialog.showOpenDialog(parent, {
      title: '选择音频保存文件夹',
      defaultPath: getAudioDir(),
      buttonLabel: '存到这里',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (r.canceled || !r.filePaths.length) return { canceled: true, dir: getAudioDir() };
    const nextDir = r.filePaths[0];
    const c = readCfg();
    c.audioDir = nextDir;
    writeCfg(c);
    broadcast({ event: 'audio-dir-changed' });
    return { canceled: false, dir: nextDir, isCustomDir: nextDir !== defaultAudioDir() };
  });

  ipcMain.handle('audio:resetDir', () => {
    const c = readCfg();
    delete c.audioDir;
    writeCfg(c);
    broadcast({ event: 'audio-dir-changed' });
    return { dir: defaultAudioDir(), isCustomDir: false };
  });

  // ---------- 豆包语音转写设置与转录详情（供 IPC 与外置侧边栏 RPC 共用） ----------
  function getAsrConfigPayload() {
    const c = transcriptStore.readAsrConfig();
    return Object.assign({}, c, {
      usedHours: Math.round((c.usedSeconds / 3600) * 100) / 100,
      audioSource: getAudioSource(),
      configured: !!(c.appId && c.token),
    });
  }

  function saveAsrConfigPayload(patch = {}) {
    if (patch.audioSource === 'system' || patch.audioSource === 'meeting') {
      setAudioSource(patch.audioSource);
    }
    transcriptStore.writeAsrConfig(patch);
    return getAsrConfigPayload();
  }

  async function getTranscriptPayload(audioId) {
    if (!audioId || typeof audioId !== 'string') return { ok: false, error: '无效录音 ID' };
    const base = path.basename(audioId);
    if (liveTranscript && liveTranscript.audioId === base) {
      return {
        ok: true,
        live: true,
        audioItem: {
          id: base,
          displayName: formatDisplayName(base.replace(/\.[^.]+$/, '')),
          mode: activeMode || 'audio-only',
          hasVideo: activeMode === 'video+audio',
          transcriptStatus: 'live',
        },
        doc: liveTranscript,
        txt: transcriptStore.formatTranscriptTxt(liveTranscript),
      };
    }
    const list = await listAudios();
    const audioItem = list.find((x) => x.id === base) || null;
    const doc = transcriptStore.loadTranscript(base);
    return {
      ok: true,
      live: transcribingIds.has(base),
      audioItem,
      doc,
      txt: doc ? transcriptStore.formatTranscriptTxt(doc) : '',
    };
  }

  async function transcribeExistingAudio(audioId) {
    if (!audioId || typeof audioId !== 'string') return { ok: false, error: '无效音频 ID' };
    const base = path.basename(audioId);
    if (transcribingIds.has(base)) return { ok: false, error: '该音频正在转录中，请稍候' };
    const list = await listAudios();
    const item = list.find((x) => x.id === base);
    if (!item || !fs.existsSync(item.path)) return { ok: false, error: '找不到音频文件' };
    const asrCfg = transcriptStore.readAsrConfig();
    if (!asrCfg.appId || !asrCfg.token) {
      return { ok: false, code: 'NO_CONFIG', error: '请先点击右上角设置填写豆包 App ID 和 Token' };
    }

    transcribingIds.add(base);
    broadcast({ event: 'audio-list-changed' });
    let lastPushAt = 0;
    try {
      const res = await doubaoAsr.transcribeAudioFile(item.path, asrCfg, (u) => {
        const now = Date.now();
        if (now - lastPushAt < 140 && !u.isFinal) return;
        lastPushAt = now;
        const draft = transcriptStore.buildTranscriptDoc({
          audioId: base,
          videoId: item.videoId || '',
          status: 'live',
          durationMs: Math.round((item.duration || 0) * 1000),
        }, u, { autoParagraph: asrCfg.autoParagraph });
        if (broadcastLive) broadcastLive({ event: 'update', audioId: base, videoId: item.videoId || '', live: true, doc: draft });
      });

      if (res && res.billedSeconds > 0) {
        transcriptStore.addUsedSeconds(res.billedSeconds);
      }
      if (!res || !res.ok) {
        const errMsg = (res && res.error) || '转录失败';
        const errDoc = transcriptStore.buildTranscriptDoc({
          audioId: base,
          videoId: item.videoId || '',
          status: 'error',
          error: errMsg,
          durationMs: Math.round((item.duration || 0) * 1000),
        }, { text: '', utterances: [] }, { autoParagraph: asrCfg.autoParagraph });
        transcriptStore.saveTranscript(base, errDoc);
        if (broadcastLive) broadcastLive({ event: 'error', audioId: base, videoId: item.videoId || '', live: false, doc: errDoc });
        return { ok: false, error: errMsg, doc: errDoc };
      }

      const finalDoc = transcriptStore.buildTranscriptDoc({
        audioId: base,
        videoId: item.videoId || '',
        status: 'done',
        error: '',
        durationMs: Math.round((item.duration || 0) * 1000),
      }, res.result, { autoParagraph: asrCfg.autoParagraph });
      transcriptStore.saveTranscript(base, finalDoc);
      const txtPath = transcriptStore.writeSidecarTxt(item.path, finalDoc);

      const am = readAudioMeta();
      am[base] = Object.assign({}, am[base] || {}, {
        transcriptStatus: 'done',
        preview: transcriptStore.previewSnippet(finalDoc),
        txtPath,
      });
      writeAudioMeta(am);

      if (broadcastLive) broadcastLive({ event: 'done', audioId: base, videoId: item.videoId || '', live: false, doc: finalDoc });
      return { ok: true, doc: finalDoc, txtPath, txt: transcriptStore.formatTranscriptTxt(finalDoc) };
    } finally {
      transcribingIds.delete(base);
      broadcast({ event: 'audio-list-changed' });
    }
  }

  async function ensureTxtForAudio(audioId) {
    const base = path.basename(String(audioId || ''));
    const list = await listAudios();
    const item = list.find((x) => x.id === base);
    if (!item) return { ok: false, error: '找不到音频文件' };
    const doc = transcriptStore.loadTranscript(base);
    if (!doc || !doc.fullText) return { ok: false, error: '该音频尚未转录文字' };
    const txtPath = transcriptStore.writeSidecarTxt(item.path, doc);
    const txt = transcriptStore.formatTranscriptTxt(doc);
    return { ok: true, txtPath, txt, audioPath: item.path };
  }

  async function getNoteShareRecordings(noteId) {
    if (!noteId || typeof noteId !== 'string') return [];
    const list = await listAudios();
    const matched = list
      .filter((a) => a.noteId === noteId && a.shareInclude !== false && a.path && fs.existsSync(a.path))
      .sort((a, b) => (a.created || 0) - (b.created || 0));
    const DEFAULT_AUDIO_STEM_RE = /^audio \d{4}-\d{2}-\d{2} \d{2}_\d{2}_\d{2}(?:（\d+）)?$/;
    return matched.map((a) => {
      const doc = transcriptStore.loadTranscript(a.id);
      const txt = doc ? transcriptStore.formatTranscriptTxt(doc) : '';
      const isDefaultName = DEFAULT_AUDIO_STEM_RE.test(a.name || '');
      return {
        id: a.id,
        audioPath: a.path,
        created: a.created || a.modified || Date.now(),
        customName: isDefaultName ? '' : (a.name || ''),
        txt,
      };
    });
  }

  async function getNoteShareVideos(noteId) {
    if (!noteId || typeof noteId !== 'string') return [];
    const list = await listVideos();
    const matched = list
      .filter((v) => v.noteId === noteId && v.shareInclude !== false && v.path && fs.existsSync(v.path))
      .sort((a, b) => (a.created || 0) - (b.created || 0));
    const DEFAULT_VIDEO_STEM_RE = /^video \d{4}-\d{2}-\d{2} \d{2}_\d{2}_\d{2}(?:（\d+）)?$/;
    return matched.map((v) => {
      const isDefaultName = DEFAULT_VIDEO_STEM_RE.test(v.name || '');
      return {
        id: v.id,
        videoPath: v.path,
        created: v.created || v.modified || Date.now(),
        customName: isDefaultName ? '' : (v.name || ''),
      };
    });
  }

  function toggleAudioShareInclude(audioId) {
    if (!audioId || typeof audioId !== 'string') return { ok: false };
    const base = path.basename(audioId);
    const am = readAudioMeta();
    am[base] = Object.assign({}, am[base] || {});
    am[base].shareInclude = am[base].shareInclude === false ? true : false;
    writeAudioMeta(am);
    broadcast({ event: 'audio-list-changed' });
    return { ok: true, shareInclude: am[base].shareInclude };
  }

  function toggleVideoShareInclude(videoId) {
    if (!videoId || typeof videoId !== 'string') return { ok: false };
    const base = path.basename(videoId);
    const vm = readMeta();
    vm[base] = Object.assign({}, vm[base] || {});
    vm[base].shareInclude = vm[base].shareInclude === false ? true : false;
    writeMeta(vm);
    broadcast({ event: 'list-changed' });
    return { ok: true, shareInclude: vm[base].shareInclude };
  }

  const rpcMethods = {
    'asr:getConfig': () => getAsrConfigPayload(),
    'asr:saveConfig': (params) => saveAsrConfigPayload(params),
    'asr:resetUsage': () => {
      transcriptStore.writeAsrConfig({ usedSeconds: 0 });
      return getAsrConfigPayload();
    },
    'asr:test': (params) => {
      const merged = Object.assign({}, transcriptStore.readAsrConfig(), params || {});
      return doubaoAsr.testConnection(merged);
    },
    'transcript:get': (params) => getTranscriptPayload(params?.audioId),
    'transcript:transcribe': (params) => transcribeExistingAudio(params?.audioId),
    'transcript:exportTxt': (params) => ensureTxtForAudio(params?.audioId),
    'transcript:copyText': async (params) => {
      const res = await getTranscriptPayload(params?.audioId);
      if (!res.ok || !res.txt || !res.txt.trim()) return { ok: false, error: '暂无可复制的转录文字' };
      if (clipboard) clipboard.writeText(res.txt.trim());
      return { ok: true, length: res.txt.trim().length };
    },
    'audio:toggleShare': (params) => toggleAudioShareInclude(params?.audioId),
    'video:toggleShare': (params) => toggleVideoShareInclude(params?.videoId),
    'audio:list': async () => ({
      items: await listAudios(),
      recState: state,
      recMode: activeMode,
      activeAudioId,
      audioDir: {
        dir: getAudioDir(),
        shortName: getAudioDir().split('/').filter(Boolean).pop() || 'audios',
        isCustomDir: getAudioDir() !== defaultAudioDir(),
      },
      configured: !!(transcriptStore.readAsrConfig().appId && transcriptStore.readAsrConfig().token),
    }),
  };

  ipcMain.handle('asr:getConfig', () => rpcMethods['asr:getConfig']());
  ipcMain.handle('asr:saveConfig', (e, patch) => rpcMethods['asr:saveConfig'](patch));
  ipcMain.handle('asr:test', (e, patch) => rpcMethods['asr:test'](patch));
  ipcMain.handle('transcript:get', (e, audioId) => rpcMethods['transcript:get']({ audioId }));
  ipcMain.handle('transcript:transcribe', (e, audioId) => rpcMethods['transcript:transcribe']({ audioId }));

  return {
    startRecording,
    stopRecording,
    listVideos,
    listAudios,
    getNoteShareRecordings,
    getNoteShareVideos,
    toggleVideoShareInclude,
    getAudioDir,
    getRecordingDir,
    readMeta,
    writeMeta,
    readAudioMeta,
    writeAudioMeta,
    transcriptStore,
    registerBridgeRpc: (bridge) => {
      if (!bridge || typeof bridge.registerRpc !== 'function') return;
      for (const [m, fn] of Object.entries(rpcMethods)) bridge.registerRpc(m, fn);
    },
    setPcmSessionFactory: (fn) => { pcmSessionFactory = typeof fn === 'function' ? fn : null; },
    shutdown: async () => {
      if (activeProc) {
        try { await stopRecording(); } catch { /* 忽略 */ }
      }
    },
  };
}

module.exports = { register, formatDisplayName, formatTimestampStem, formatAudioTimestampStem, safeVideoStem, safeAudioStem };
