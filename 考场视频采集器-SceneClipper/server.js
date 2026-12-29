'use strict';

const fs = require('fs');
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const {
  ROOT_DIR,
  PORT,
  HOST,
  DOWNLOADS_DIR,
  TMP_DIR,
  TASKS_FILE,
  NOTEPRO_SCENES_DIR,
  DEFAULT_MODE,
} = require('./config');
const processor = require('./processor');

const PUBLIC_DIR = path.join(ROOT_DIR, 'public');

// 任务持久化与内存状态
let tasks = loadTasks();
const queue = [];
let running = false;
const sseClients = new Set();

function loadTasks() {
  try {
    if (!fs.existsSync(TASKS_FILE)) return [];
    const list = JSON.parse(fs.readFileSync(TASKS_FILE, 'utf8'));
    if (!Array.isArray(list)) return [];
    // 重启后把未完成的中断任务标记为失败，避免永久卡在“处理中”
    return list.map((t) => {
      if (t.status === 'queued' || t.status === 'downloading' || t.status === 'transcoding') {
        return { ...t, status: 'error', stage: '服务重启中断，可重新提交', error: '上次服务关闭时任务未完成' };
      }
      return t;
    });
  } catch {
    return [];
  }
}

function saveTasks() {
  try {
    fs.writeFileSync(TASKS_FILE, JSON.stringify(tasks.slice(0, 120), null, 2), 'utf8');
  } catch (err) {
    console.error('[SceneClipper] 保存任务列表失败:', err.message);
  }
}

function broadcast(event, payload) {
  const data = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(data);
    } catch {
      sseClients.delete(res);
    }
  }
}

function updateTask(task, patch) {
  Object.assign(task, patch, { updatedAt: Date.now() });
  saveTasks();
  broadcast('task', task);
}

function createTaskRecord(opts) {
  const id = crypto.randomBytes(6).toString('hex');
  const now = Date.now();
  const task = {
    id,
    sourceType: opts.sourceType || 'url', // 'url' | 'local'
    url: opts.url || '',
    localInputPath: opts.localInputPath || '',
    platform: opts.sourceType === 'local' ? '本地' : processor.detectPlatform(opts.url),
    customName: String(opts.customName || '').trim(),
    title: String(opts.customName || opts.originalFilename || '').trim(),
    preset: DEFAULT_MODE.id,
    presetName: DEFAULT_MODE.name,
    startTime: String(opts.startTime || '').trim(),
    endTime: String(opts.endTime || '').trim(),
    mute: Boolean(opts.mute),
    syncNotePro: opts.syncNotePro !== false,
    status: 'queued',
    stage: '等待处理',
    progress: 0,
    error: '',
    outputPath: '',
    outputFileName: '',
    noteproSynced: false,
    noteproFileName: '',
    streamCopied: false,
    inputMeta: null,
    outputMeta: null,
    createdAt: now,
    updatedAt: now,
  };
  tasks.unshift(task);
  saveTasks();
  broadcast('task', task);
  return task;
}

function enqueueTask(task) {
  queue.push(task.id);
  processQueue();
}

async function processQueue() {
  if (running) return;
  const nextId = queue.shift();
  if (!nextId) return;

  const task = tasks.find((t) => t.id === nextId);
  if (!task) {
    processQueue();
    return;
  }

  running = true;
  let tempInputToDelete = '';

  try {
    // 校验时间参数
    const startSec = processor.parseTimeToSeconds(task.startTime);
    const endSec = processor.parseTimeToSeconds(task.endTime);
    if (startSec !== null && endSec !== null && endSec <= startSec) {
      throw new Error('结束时间必须大于开始时间。');
    }

    let rawVideoPath = '';
    let resolvedTitle = task.customName || task.title;

    if (task.sourceType === 'local') {
      rawVideoPath = task.localInputPath;
      tempInputToDelete = rawVideoPath;
      if (!rawVideoPath || !fs.existsSync(rawVideoPath)) {
        throw new Error('本地上传的临时视频文件不存在。');
      }
      updateTask(task, { status: 'transcoding', stage: '已接收本地视频，准备原画处理', progress: 5 });
    } else {
      updateTask(task, { status: 'downloading', stage: '正在解析链接并获取原画视频流', progress: 2 });
      const dl = await processor.downloadWithYtDlp(task.url, task.id, { mute: task.mute }, (pct, stage) => {
        // 下载占总进度的 0-70%
        const overall = Math.round(pct * 0.7);
        updateTask(task, { status: 'downloading', stage, progress: overall });
      });
      rawVideoPath = dl.filePath;
      tempInputToDelete = rawVideoPath;
      if (!resolvedTitle) {
        resolvedTitle = dl.title || `${task.platform}考场素材`;
      }
      updateTask(task, { title: resolvedTitle, status: 'transcoding', stage: '下载完成，正在封装原画 MP4', progress: 72 });
    }

    const cleanBase = task.customName
      ? processor.sanitizeFileName(task.customName, '考场素材')
      : processor.sanitizeFileName(
          `${processor.formatDateTag()}_${task.platform}_${resolvedTitle || '考场素材'}`,
          '考场素材'
        );

    const suffixParts = [];
    if (task.mute) suffixParts.push('静音');
    const finalBase = suffixParts.length ? `${cleanBase}_${suffixParts.join('_')}` : cleanBase;
    const outputPath = processor.uniqueOutputPath(DOWNLOADS_DIR, finalBase, '.mp4');

    const { inputMeta, outputMeta, streamCopied } = await processor.transcodeWithFfmpeg(
      rawVideoPath,
      outputPath,
      {
        startTime: task.startTime,
        endTime: task.endTime,
        mute: task.mute,
      },
      (pct, stage) => {
        const baseOffset = task.sourceType === 'local' ? 5 : 72;
        const span = 98 - baseOffset;
        const overall = Math.min(98, baseOffset + Math.round((pct / 100) * span));
        updateTask(task, { status: 'transcoding', stage, progress: overall });
      }
    );

    let noteproSynced = false;
    let noteproFileName = '';
    if (task.syncNotePro) {
      updateTask(task, { stage: '正在同步至 NotePro-Next 考场场景库', progress: 99 });
      const synced = processor.syncToNotePro(outputPath);
      noteproSynced = true;
      noteproFileName = synced.fileName;
    }

    updateTask(task, {
      status: 'done',
      stage: noteproSynced ? '原画提取完成并同步到 NotePro-Next' : '原画提取完成',
      progress: 100,
      title: resolvedTitle || cleanBase,
      outputPath,
      outputFileName: path.basename(outputPath),
      noteproSynced,
      noteproFileName,
      streamCopied,
      inputMeta,
      outputMeta,
      localInputPath: '',
    });
  } catch (err) {
    updateTask(task, {
      status: 'error',
      stage: '处理失败',
      error: err.message || String(err),
      localInputPath: '',
    });
  } finally {
    if (tempInputToDelete && tempInputToDelete.startsWith(TMP_DIR)) {
      try { fs.unlinkSync(tempInputToDelete); } catch {}
    }
    processor.cleanupTempFilesForTask(task.id);
    running = false;
    setImmediate(processQueue);
  }
}

function setCorsHeaders(req, res) {
  const origin = req.headers.origin || '';
  if (
    origin.startsWith('chrome-extension://') ||
    origin === `http://127.0.0.1:${PORT}` ||
    origin === `http://localhost:${PORT}`
  ) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  }
}

function sendJson(res, statusCode, data) {
  const body = JSON.stringify(data);
  res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(body);
}

function readJsonBody(req, limitBytes = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let raw = '';
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limitBytes) {
        reject(new Error('请求体过大'));
        req.destroy();
        return;
      }
      raw += chunk.toString('utf8');
    });
    req.on('end', () => {
      if (!raw.trim()) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('JSON 格式不正确'));
      }
    });
    req.on('error', reject);
  });
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function serveStatic(res, relPath) {
  const safePath = path.normalize(relPath).replace(/^(\.\.(\/|\\|$))+/, '');
  const filePath = path.join(PUBLIC_DIR, safePath);
  if (!filePath.startsWith(PUBLIC_DIR) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
    return;
  }
  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
  fs.createReadStream(filePath).pipe(res);
}

function streamVideo(req, res, filePath) {
  if (!filePath || !fs.existsSync(filePath)) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('视频文件不存在');
    return;
  }
  const stat = fs.statSync(filePath);
  const total = stat.size;
  const range = req.headers.range;

  if (range) {
    const match = range.match(/bytes=(\d+)-(\d*)/);
    if (!match) {
      res.writeHead(416);
      res.end();
      return;
    }
    const start = Number(match[1]);
    const end = match[2] ? Math.min(total - 1, Number(match[2])) : total - 1;
    if (start >= total || start > end) {
      res.writeHead(416, { 'Content-Range': `bytes */${total}` });
      res.end();
      return;
    }
    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${end}/${total}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': end - start + 1,
      'Content-Type': 'video/mp4',
    });
    fs.createReadStream(filePath, { start, end }).pipe(res);
  } else {
    res.writeHead(200, {
      'Content-Length': total,
      'Accept-Ranges': 'bytes',
      'Content-Type': 'video/mp4',
    });
    fs.createReadStream(filePath).pipe(res);
  }
}

const server = http.createServer(async (req, res) => {
  setCorsHeaders(req, res);
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  const parsedUrl = new URL(req.url, `http://${HOST}:${PORT}`);
  const pathname = parsedUrl.pathname;

  try {
    // 1. 健康检查与环境状态
    if (req.method === 'GET' && pathname === '/api/health') {
      const tools = await processor.detectTools();
      return sendJson(res, 200, {
        ok: true,
        port: PORT,
        downloadsDir: DOWNLOADS_DIR,
        noteproScenesDir: NOTEPRO_SCENES_DIR,
        mode: DEFAULT_MODE,
        tools,
      });
    }

    // 2. 获取任务列表
    if (req.method === 'GET' && pathname === '/api/tasks') {
      return sendJson(res, 200, { tasks });
    }

    // 3. SSE 实时进度推送
    if (req.method === 'GET' && pathname === '/api/events') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      });
      res.write(`event: init\ndata: ${JSON.stringify({ tasks })}\n\n`);
      sseClients.add(res);
      const keepAlive = setInterval(() => {
        try { res.write(': ping\n\n'); } catch { clearInterval(keepAlive); }
      }, 20000);
      req.on('close', () => {
        clearInterval(keepAlive);
        sseClients.delete(res);
      });
      return;
    }

    // 4. 新建 URL 采集任务（支持单条或批量粘贴）
    if (req.method === 'POST' && pathname === '/api/tasks') {
      const body = await readJsonBody(req);
      const rawInput = body.text || body.url || (Array.isArray(body.urls) ? body.urls.join('\n') : '');
      const urls = processor.parseUrls(rawInput);

      if (urls.length === 0) {
        return sendJson(res, 400, { error: '未识别到有效的视频链接，请粘贴 http/https 链接。' });
      }

      // 预先校验时间格式，避免无效参数进入队列
      const startSec = processor.parseTimeToSeconds(body.startTime);
      const endSec = processor.parseTimeToSeconds(body.endTime);
      if (startSec !== null && endSec !== null && endSec <= startSec) {
        return sendJson(res, 400, { error: '结束时间必须大于开始时间。' });
      }

      const created = [];
      for (const u of urls) {
        const task = createTaskRecord({
          sourceType: 'url',
          url: u,
          customName: urls.length === 1 ? body.customName : '',
          preset: body.preset,
          startTime: body.startTime,
          endTime: body.endTime,
          mute: body.mute,
          syncNotePro: body.syncNotePro,
        });
        enqueueTask(task);
        created.push(task);
      }

      return sendJson(res, 200, { ok: true, count: created.length, tasks: created });
    }

    // 5. 本地视频流式上传压缩/裁剪/静音
    if (req.method === 'POST' && pathname === '/api/local-compress') {
      const originalName = parsedUrl.searchParams.get('filename') || '本地视频.mp4';
      const customName = parsedUrl.searchParams.get('customName') || '';
      const preset = parsedUrl.searchParams.get('preset') || 'compact';
      const startTime = parsedUrl.searchParams.get('startTime') || '';
      const endTime = parsedUrl.searchParams.get('endTime') || '';
      const mute = parsedUrl.searchParams.get('mute') === 'true';
      const syncNotePro = parsedUrl.searchParams.get('syncNotePro') !== 'false';

      const startSec = processor.parseTimeToSeconds(startTime);
      const endSec = processor.parseTimeToSeconds(endTime);
      if (startSec !== null && endSec !== null && endSec <= startSec) {
        return sendJson(res, 400, { error: '结束时间必须大于开始时间。' });
      }

      const ext = path.extname(originalName).toLowerCase() || '.mp4';
      const safeExt = ['.mp4', '.mov', '.m4v', '.webm', '.mkv', '.avi'].includes(ext) ? ext : '.mp4';
      const uploadId = crypto.randomBytes(6).toString('hex');
      const tmpPath = path.join(TMP_DIR, `raw_local_${uploadId}${safeExt}`);

      await new Promise((resolve, reject) => {
        const ws = fs.createWriteStream(tmpPath);
        req.pipe(ws);
        ws.on('finish', resolve);
        ws.on('error', reject);
        req.on('error', reject);
      });

      if (!fs.existsSync(tmpPath) || fs.statSync(tmpPath).size === 0) {
        try { fs.unlinkSync(tmpPath); } catch {}
        return sendJson(res, 400, { error: '未收到有效的视频文件内容。' });
      }

      const baseTitle = path.basename(originalName, path.extname(originalName));
      const task = createTaskRecord({
        sourceType: 'local',
        localInputPath: tmpPath,
        originalFilename: baseTitle,
        customName: customName || baseTitle,
        preset,
        startTime,
        endTime,
        mute,
        syncNotePro,
      });
      enqueueTask(task);
      return sendJson(res, 200, { ok: true, task });
    }

    // 6. 单任务操作：同步到 NotePro-Next / 在 Finder 中显示 / 删除 / 视频预览
    const taskSyncMatch = pathname.match(/^\/api\/tasks\/([a-f0-9]+)\/sync$/);
    if (req.method === 'POST' && taskSyncMatch) {
      const task = tasks.find((t) => t.id === taskSyncMatch[1]);
      if (!task || !task.outputPath) return sendJson(res, 404, { error: '任务或成品文件不存在' });
      const synced = processor.syncToNotePro(task.outputPath);
      updateTask(task, { noteproSynced: true, noteproFileName: synced.fileName, stage: '已同步到 NotePro-Next' });
      return sendJson(res, 200, { ok: true, synced });
    }

    const taskRevealMatch = pathname.match(/^\/api\/tasks\/([a-f0-9]+)\/reveal$/);
    if (req.method === 'POST' && taskRevealMatch) {
      const task = tasks.find((t) => t.id === taskRevealMatch[1]);
      if (!task || !task.outputPath || !fs.existsSync(task.outputPath)) {
        return sendJson(res, 404, { error: '成品文件不存在' });
      }
      execFile('open', ['-R', task.outputPath]);
      return sendJson(res, 200, { ok: true });
    }

    const taskDeleteMatch = pathname.match(/^\/api\/tasks\/([a-f0-9]+)$/);
    if (req.method === 'DELETE' && taskDeleteMatch) {
      const idx = tasks.findIndex((t) => t.id === taskDeleteMatch[1]);
      if (idx === -1) return sendJson(res, 404, { error: '任务不存在' });
      const [removed] = tasks.splice(idx, 1);
      const deleteFile = parsedUrl.searchParams.get('deleteFile') === 'true';
      if (deleteFile && removed.outputPath && removed.outputPath.startsWith(DOWNLOADS_DIR)) {
        try { fs.unlinkSync(removed.outputPath); } catch {}
      }
      saveTasks();
      broadcast('delete', { id: removed.id });
      return sendJson(res, 200, { ok: true });
    }

    const mediaMatch = pathname.match(/^\/api\/media\/([a-f0-9]+)$/);
    if (req.method === 'GET' && mediaMatch) {
      const task = tasks.find((t) => t.id === mediaMatch[1]);
      if (!task || !task.outputPath) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      return streamVideo(req, res, task.outputPath);
    }

    // 7. 打开目录（downloads 或 notepro）
    if (req.method === 'POST' && pathname === '/api/open-folder') {
      const body = await readJsonBody(req);
      const target = body.target === 'notepro' ? NOTEPRO_SCENES_DIR : DOWNLOADS_DIR;
      fs.mkdirSync(target, { recursive: true });
      execFile('open', [target]);
      return sendJson(res, 200, { ok: true, target });
    }

    // 7.5 优雅停止后台服务（供 .app 无终端模式使用）
    if (req.method === 'POST' && pathname === '/api/shutdown') {
      sendJson(res, 200, { ok: true, message: '服务正在关闭' });
      setTimeout(() => {
        server.close(() => process.exit(0));
        setTimeout(() => process.exit(0), 1000).unref();
      }, 150);
      return;
    }

    // 8. 静态前端页面
    if (req.method === 'GET') {
      const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
      return serveStatic(res, rel);
    }

    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
  } catch (err) {
    console.error('[SceneClipper Error]', err);
    sendJson(res, 500, { error: err.message || '服务器内部错误' });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`==================================================`);
  console.log(` 考场视频采集器 SceneClipper 已启动`);
  console.log(` 本地控制台: http://${HOST}:${PORT}`);
  console.log(` 下载归档目录: ${DOWNLOADS_DIR}`);
  console.log(` NotePro-Next 场景目录: ${NOTEPRO_SCENES_DIR}`);
  console.log(`==================================================`);
});
