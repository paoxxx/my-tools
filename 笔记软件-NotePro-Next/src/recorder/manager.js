const fs = require('node:fs');
const fsp = fs.promises;
const path = require('node:path');
const { createHash } = require('node:crypto');
const { spawn, execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { createInterface } = require('node:readline');
const { pathToFileURL } = require('node:url');

const execFileAsync = promisify(execFile);
const root = path.resolve(__dirname, '../..');
const binary = path.join(root, 'work', 'meeting-recorder-' + process.arch);
const swiftSource = path.join(__dirname, 'capture.swift');
const buildScript = path.join(root, 'scripts', 'build-recorder.sh');

const VIDEO_EXT_RE = /\.(mp4|mov|webm|m4v)$/i;
const TIME_FILE_RE = /^(\d{4}-\d{2}-\d{2}) (\d{2})\.(\d{2})\.(\d{2})(.*)$/;

let building = null;

async function prepareBinary() {
  if (fs.existsSync(binary) && fs.statSync(binary).mtimeMs >= fs.statSync(swiftSource).mtimeMs) return;
  if (!building) {
    building = execFileAsync('/bin/bash', [buildScript])
      .catch((err) => { throw new Error('无法编译视频采集组件：' + (err.stderr || err.message)); })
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

function formatTimestampStem(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `video ${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}_${pad(date.getMinutes())}_${pad(date.getSeconds())}`;
}

function safeVideoStem(name) {
  const cleaned = String(name || '')
    .replace(/:/g, '_')
    .replace(/[\\/*?"<>|\r\n\t]/g, '_')
    .replace(/^\.+/, '')
    .trim()
    .slice(0, 80);
  return cleaned || formatTimestampStem();
}

function register({ app, ipcMain, dialog, shell }, getWin, notesDir, readCfg, writeCfg) {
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

  const posterDir = () => {
    const d = path.join(app.getPath('userData'), 'recording-posters');
    fs.mkdirSync(d, { recursive: true });
    return d;
  };

  // 外置独立侧边栏专用清晰缩略图目录（与主窗播放器高斯模糊封面完全隔离）
  const thumbDir = () => {
    const d = path.join(app.getPath('userData'), 'recording-thumbs');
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
        // 优先截取 0.5 秒处避开首帧偶发黑屏，若视频过短再回退首帧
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

  async function buildItem(fullPath, stat, metaMap) {
    const base = path.basename(fullPath);
    const ext = path.extname(base);
    const stem = base.slice(0, -ext.length);
    const key = posterKey(fullPath, stat);
    const cachedPoster = path.join(posterDir(), key + '.jpg');
    const hasPoster = fs.existsSync(cachedPoster) && fs.statSync(cachedPoster).size > 200;
    const cachedThumb = path.join(thumbDir(), key + '.jpg');
    const hasThumb = fs.existsSync(cachedThumb) && fs.statSync(cachedThumb).size > 200;
    const meta = metaMap[base] || {};
    let duration = typeof meta.duration === 'number' && meta.size === stat.size ? meta.duration : 0;
    if (!duration && stat.size > 2000) {
      duration = await probeDuration(fullPath);
      if (duration > 0) {
        metaMap[base] = { duration, size: stat.size, mtimeMs: stat.mtimeMs };
      }
    }
    return {
      id: base,
      name: stem,
      displayName: formatDisplayName(stem),
      fileName: base,
      path: fullPath,
      url: fileUrlWithStamp(fullPath, stat.mtimeMs),
      posterUrl: hasPoster ? fileUrlWithStamp(cachedPoster, fs.statSync(cachedPoster).mtimeMs) : '',
      thumbUrl: hasThumb ? fileUrlWithStamp(cachedThumb, fs.statSync(cachedThumb).mtimeMs) : '',
      size: stat.size,
      duration,
      created: Math.round(stat.birthtimeMs || stat.mtimeMs),
      modified: Math.round(stat.mtimeMs),
    };
  }

  async function listVideos() {
    const dir = getRecordingDir();
    await fsp.mkdir(dir, { recursive: true });
    const entries = await fsp.readdir(dir);
    const metaMap = readMeta();
    const metaBefore = JSON.stringify(metaMap);
    const items = [];
    for (const name of entries) {
      if (name.startsWith('.') || !VIDEO_EXT_RE.test(name)) continue;
      const full = path.join(dir, name);
      try {
        const st = await fsp.lstat(full);
        if (!st.isFile() || st.isSymbolicLink() || st.size < 256) continue;
        items.push(await buildItem(full, st, metaMap));
      } catch { /* 跳过无效文件 */ }
    }
    if (JSON.stringify(metaMap) !== metaBefore) writeMeta(metaMap);
    items.sort((a, b) => b.modified - a.modified || b.fileName.localeCompare(a.fileName));
    // 后台低并发补齐外置侧边栏清晰封面缩略图，绝不阻塞列表返回
    enqueueClearThumbs(items);
    return items;
  }

  let state = 'idle'; // 'idle' | 'starting' | 'recording' | 'saving'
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

  function broadcast(payload) {
    const w = getWin();
    if (w && !w.isDestroyed()) {
      w.webContents.send('rec:state', Object.assign({
        state,
        startedAt,
        dir: getRecordingDir(),
        isCustomDir: getRecordingDir() !== defaultDir(),
      }, payload || {}));
    }
  }

  function uniqueOutputPath(dir) {
    const stem = formatTimestampStem(new Date());
    let candidate = path.join(dir, `${stem}.mp4`);
    let idx = 2;
    while (fs.existsSync(candidate)) {
      candidate = path.join(dir, `${stem}（${idx}）.mp4`);
      idx += 1;
    }
    return candidate;
  }

  async function startRecording() {
    if (state === 'recording' || state === 'starting') {
      return { ok: true, state, startedAt };
    }
    if (state === 'saving') {
      return { ok: false, code: 'BUSY', error: '正在保存上一段视频，请稍候' };
    }

    state = 'starting';
    broadcast();
    try {
      await prepareBinary();
    } catch (err) {
      state = 'idle';
      broadcast({ error: err.message });
      return { ok: false, code: 'BUILD_FAILED', error: err.message };
    }

    const dir = getRecordingDir();
    const outPath = uniqueOutputPath(dir);
    const tmpPoster = path.join(posterDir(), `tmp-${Date.now()}-${Math.random().toString(16).slice(2, 8)}.jpg`);

    return new Promise((resolve) => {
      let settled = false;
      const child = spawn(binary, ['--record', '--output', outPath, '--poster', tmpPoster], {
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      activeProc = child;
      activeInfo = { outPath, tmpPoster, stoppedResult: null, stopResolve: null };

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
          activeProc = null;
          activeInfo = null;
          broadcast({ error: '采集启动超时' });
          finishResolveStart({ ok: false, code: 'TIMEOUT', error: '视频采集启动超时，请重试' });
        }
      }, 15000);

      createInterface({ input: child.stdout }).on('line', async (line) => {
        let msg;
        try { msg = JSON.parse(line); } catch { return; }
        if (msg.event === 'started' && msg.ok) {
          clearTimeout(startTimer);
          state = 'recording';
          startedAt = Date.now();
          broadcast({ windowId: msg.windowId, width: msg.width, height: msg.height });
          finishResolveStart({ ok: true, state, startedAt, windowId: msg.windowId });
        } else if (msg.event === 'error') {
          clearTimeout(startTimer);
          state = 'idle';
          startedAt = 0;
          if (activeProc === child) { activeProc = null; activeInfo = null; }
          fsp.rm(tmpPoster, { force: true }).catch(() => {});
          fsp.rm(outPath, { force: true }).catch(() => {});
          broadcast({ error: msg.error, code: msg.code });
          finishResolveStart({ ok: false, code: msg.code || 'ERROR', error: msg.error || '无法开始视频采集' });
        } else if (msg.event === 'stopped') {
          if (activeInfo) activeInfo.stoppedResult = msg;
        }
      });

      child.on('error', (err) => {
        clearTimeout(startTimer);
        state = 'idle';
        startedAt = 0;
        if (activeProc === child) { activeProc = null; activeInfo = null; }
        fsp.rm(tmpPoster, { force: true }).catch(() => {});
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
          startedAt = 0;
          fsp.rm(tmpPoster, { force: true }).catch(() => {});
          const errMsg = (result && result.error) || stderrText.trim() || '无法启动视频采集';
          broadcast({ error: errMsg });
          finishResolveStart({ ok: false, code: (result && result.code) || 'EXIT', error: errMsg });
          return;
        }

        let item = null;
        let stopRes = { ok: false, error: (result && result.error) || '视频保存失败' };
        if (result && result.ok && fs.existsSync(outPath)) {
          try {
            const st = await fsp.stat(outPath);
            // 将原生生成的高斯模糊首帧归档到缓存目录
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
            const base = path.basename(outPath);
            metaMap[base] = {
              duration: typeof result.duration === 'number' && result.duration > 0 ? result.duration : await probeDuration(outPath),
              size: st.size,
              mtimeMs: st.mtimeMs,
              width: result.width || 0,
              height: result.height || 0,
            };
            writeMeta(metaMap);
            setLatestId(base);

            item = await buildItem(outPath, st, metaMap);
            if (!item.posterUrl) {
              item.posterUrl = await ensureBlurredPoster(outPath, st);
            }
            if (!item.thumbUrl) {
              ensureClearThumb(outPath, st).then((u) => { if (u) scheduleThumbNotify(); }).catch(() => {});
            }
            stopRes = { ok: true, item, reason: result.reason || 'user' };

            // 后台检测若码率偏高则轻压，绝不阻塞当次秒播
            maybeCompressInBackground(outPath, item.duration, st.size).catch(() => {});
          } catch (err) {
            stopRes = { ok: false, error: '视频落盘整理失败：' + err.message };
          }
        } else {
          await fsp.rm(tmpPoster, { force: true }).catch(() => {});
          await fsp.rm(outPath, { force: true }).catch(() => {});
        }

        state = 'idle';
        startedAt = 0;
        if (wasRecording) {
          broadcast({
            event: 'stopped',
            latest: item,
            reason: result && result.reason,
            error: stopRes.ok ? '' : stopRes.error,
          });
        }
        if (info && info.stopResolve) info.stopResolve(stopRes);
      });
    });
  }

  async function stopRecording() {
    if (stopPromise) return stopPromise;
    if (!activeProc || (state !== 'recording' && state !== 'starting')) {
      state = 'idle';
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
    startedAt,
    dir: getRecordingDir(),
    defaultDir: defaultDir(),
    isCustomDir: getRecordingDir() !== defaultDir(),
    latest: await getLatestVideo(),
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

  ipcMain.handle('rec:start', () => startRecording());
  ipcMain.handle('rec:stop', () => stopRecording());
  ipcMain.handle('rec:list', () => listVideos());
  ipcMain.handle('rec:latest', () => getLatestVideo());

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

  return {
    shutdown: async () => {
      if (activeProc) {
        try { await stopRecording(); } catch { /* 忽略 */ }
      }
    },
  };
}

module.exports = { register, formatDisplayName, formatTimestampStem, safeVideoStem };
