'use strict';

const fs = require('fs');
const path = require('path');
const { execFile, spawn } = require('child_process');
const {
  DOWNLOADS_DIR,
  TMP_DIR,
  NOTEPRO_SCENES_DIR,
  DEFAULT_MODE,
  resolveBinary,
} = require('./config');

function execFileAsync(bin, args, timeout = 10000) {
  return new Promise((resolve) => {
    execFile(bin, args, { timeout, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      resolve({ ok: !err, stdout: (stdout || '').trim(), stderr: (stderr || '').trim(), err });
    });
  });
}

async function detectTools() {
  const ytdlpBin = resolveBinary('yt-dlp');
  const ffmpegBin = resolveBinary('ffmpeg');
  const ffprobeBin = resolveBinary('ffprobe');

  const [yt, ff, fp] = await Promise.all([
    execFileAsync(ytdlpBin, ['--version']),
    execFileAsync(ffmpegBin, ['-version']),
    execFileAsync(ffprobeBin, ['-version']),
  ]);

  const noteproParent = path.dirname(NOTEPRO_SCENES_DIR);
  const noteproAvailable = fs.existsSync(noteproParent);

  return {
    ytdlp: {
      ok: yt.ok,
      bin: ytdlpBin,
      version: yt.ok ? yt.stdout.split('\n')[0] : null,
    },
    ffmpeg: {
      ok: ff.ok,
      bin: ffmpegBin,
      version: ff.ok ? ff.stdout.split('\n')[0] : null,
    },
    ffprobe: {
      ok: fp.ok,
      bin: ffprobeBin,
    },
    notepro: {
      ok: noteproAvailable,
      scenesDir: NOTEPRO_SCENES_DIR,
    },
  };
}

function parseUrls(rawText) {
  if (!rawText || typeof rawText !== 'string') return [];
  const matches = rawText.match(/https?:\/\/[^\s\u4e00-\u9fa5"'<>`]+/g) || [];
  const cleaned = matches
    .map((u) => u.replace(/[),.;!?，。；！？、\]】》」』]+$/g, '').trim())
    .filter((u) => {
      try {
        const parsed = new URL(u);
        return parsed.protocol === 'http:' || parsed.protocol === 'https:';
      } catch {
        return false;
      }
    });
  return [...new Set(cleaned)];
}

function detectPlatform(url) {
  try {
    const host = new URL(url).hostname.toLowerCase();
    if (host.includes('bilibili.com') || host.includes('b23.tv')) return 'B站';
    if (host.includes('douyin.com') || host.includes('iesdouyin.com')) return '抖音';
    if (host.includes('xiaohongshu.com') || host.includes('xhslink.com')) return '小红书';
    if (host.includes('youtube.com') || host.includes('youtu.be')) return 'YouTube';
    return '视频';
  } catch {
    return '本地';
  }
}

function parseTimeToSeconds(value) {
  if (value === undefined || value === null) return null;
  const s = String(value).trim().replace(/：/g, ':');
  if (!s) return null;

  if (/^\d+(\.\d+)?$/.test(s)) {
    const n = Number(s);
    return Number.isFinite(n) && n >= 0 ? n : null;
  }

  const parts = s.split(':').map((p) => p.trim());
  if (parts.length < 2 || parts.length > 3) {
    throw new Error(`时间格式无效：“${value}”，请使用 秒数、分:秒（如 01:25）或 时:分:秒`);
  }
  const nums = parts.map(Number);
  if (nums.some((n) => !Number.isFinite(n) || n < 0)) {
    throw new Error(`时间格式无效：“${value}”`);
  }
  if (nums.length === 2) return nums[0] * 60 + nums[1];
  return nums[0] * 3600 + nums[1] * 60 + nums[2];
}

function formatDateTag(d = new Date()) {
  const y = String(d.getFullYear()).slice(-2);
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}${m}${day}`;
}

function sanitizeFileName(raw, fallback = '考场素材') {
  const cleaned = String(raw || '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/:/g, '：')
    .replace(/[\\/*?"<>|]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60)
    .replace(/\.+$/g, '')
    .trim();
  return cleaned || fallback;
}

function uniqueOutputPath(dir, baseName, ext = '.mp4') {
  fs.mkdirSync(dir, { recursive: true });
  let candidate = path.join(dir, `${baseName}${ext}`);
  let idx = 2;
  while (fs.existsSync(candidate)) {
    candidate = path.join(dir, `${baseName}（${idx++}）${ext}`);
  }
  return candidate;
}

async function probeVideo(filePath) {
  const ffprobeBin = resolveBinary('ffprobe');
  const res = await execFileAsync(
    ffprobeBin,
    ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', filePath],
    15000
  );
  const size = fs.existsSync(filePath) ? fs.statSync(filePath).size : 0;
  if (!res.ok) {
    return { duration: 0, width: 0, height: 0, videoCodec: '', hasAudio: false, size };
  }
  try {
    const info = JSON.parse(res.stdout);
    const streams = Array.isArray(info.streams) ? info.streams : [];
    const vStream = streams.find((s) => s.codec_type === 'video') || {};
    const aStream = streams.find((s) => s.codec_type === 'audio');
    const duration = Number(info.format?.duration || vStream.duration || 0) || 0;
    return {
      duration,
      width: Number(vStream.width || 0),
      height: Number(vStream.height || 0),
      videoCodec: String(vStream.codec_name || '').toLowerCase(),
      audioCodec: String(aStream?.codec_name || '').toLowerCase(),
      hasAudio: Boolean(aStream),
      size,
    };
  } catch {
    return { duration: 0, width: 0, height: 0, videoCodec: '', audioCodec: '', hasAudio: false, size };
  }
}

function classifyDownloadError(stderr) {
  const text = String(stderr || '');
  const lower = text.toLowerCase();
  if (lower.includes('drm') || lower.includes('widevine') || lower.includes('encrypted')) {
    return '该视频受平台加密/DRM 保护，工具不支持也不绕过受保护内容。';
  }
  if (lower.includes('fresh cookies') || lower.includes('login') || lower.includes('sign in') || lower.includes('403') || lower.includes('captcha') || lower.includes('verify')) {
    return '该平台当前页面需要网页登录或人机验证（工具不会自动绕过验证）。你可以确认是否为公开视频，或手动保存视频后用「本地压缩裁剪」标签页直接压制同步。';
  }
  if (lower.includes('unsupported url')) {
    return '暂不支持该链接格式，请确认粘贴的是具体的单个视频页面链接。';
  }
  if (lower.includes('video unavailable') || lower.includes('404')) {
    return '视频不可用、已删除或仅限作者可见。';
  }
  const lastLine = text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(-2)
    .join(' | ');
  return lastLine || '视频解析或下载失败，请检查链接是否可公开访问。';
}

function downloadWithYtDlp(url, taskId, options, onProgress) {
  if (typeof options === 'function') {
    onProgress = options;
    options = {};
  }
  const mute = Boolean(options?.mute);

  return new Promise((resolve, reject) => {
    const ytdlpBin = resolveBinary('yt-dlp');
    const ffmpegBin = resolveBinary('ffmpeg');
    const tmpBase = path.join(TMP_DIR, `raw_${taskId}`);
    const outTemplate = `${tmpBase}.%(ext)s`;

    // 静音时只拉视频流省流量；需要声音时优先拉最高清 H.264/MP4 + 音频
    const formatSelector = mute
      ? 'bv*[vcodec^=avc1]/bv*[ext=mp4]/bv*/b'
      : 'bv*[vcodec^=avc1]+ba/bv*[ext=mp4]+ba/bv*+ba/b';

    const args = [
      '--no-playlist',
      '--newline',
      '--no-part',
      '--write-info-json',
      '--ffmpeg-location',
      path.dirname(ffmpegBin),
      '--merge-output-format',
      'mp4',
      '-f',
      formatSelector,
      '-o',
      outTemplate,
      url,
    ];

    const child = spawn(ytdlpBin, args, {
      env: {
        ...process.env,
        PATH: `/opt/homebrew/bin:/usr/local/bin:${process.env.PATH || ''}`,
      },
    });

    let stderrBuf = '';
    let mergedPath = '';
    let destPath = '';

    const handleLine = (line) => {
      const pctMatch = line.match(/\[download\]\s+(\d+(?:\.\d+)?)%/);
      if (pctMatch) {
        onProgress(Math.min(100, Number(pctMatch[1])), '正在下载纯净视频流');
      }
      const mergeMatch = line.match(/\[Merger\]\s+Merging formats into "(.+)"/);
      if (mergeMatch) {
        mergedPath = mergeMatch[1];
        onProgress(98, '正在合并音视频流');
      }
      const destMatch = line.match(/\[download\]\s+Destination:\s+(.+)/);
      if (destMatch) {
        destPath = destMatch[1].trim();
      }
      const alreadyMatch = line.match(/\[download\]\s+(.+)\s+has already been downloaded/);
      if (alreadyMatch) {
        destPath = alreadyMatch[1].trim();
      }
    };

    let stdoutCarry = '';
    child.stdout.on('data', (chunk) => {
      const text = stdoutCarry + chunk.toString('utf8');
      const lines = text.split(/\r?\n/);
      stdoutCarry = lines.pop() || '';
      lines.forEach(handleLine);
    });

    child.stderr.on('data', (chunk) => {
      stderrBuf += chunk.toString('utf8');
      if (stderrBuf.length > 16000) stderrBuf = stderrBuf.slice(-16000);
    });

    child.on('error', (err) => {
      reject(new Error(`无法启动 yt-dlp：${err.message}`));
    });

    child.on('close', (code) => {
      if (stdoutCarry) handleLine(stdoutCarry);
      if (code !== 0) {
        return reject(new Error(classifyDownloadError(stderrBuf)));
      }

      // 查找下载生成的视频文件与元数据
      let title = '';
      const infoFiles = fs
        .readdirSync(TMP_DIR)
        .filter((f) => f.startsWith(`raw_${taskId}`) && f.endsWith('.info.json'));
      if (infoFiles.length > 0) {
        const infoPath = path.join(TMP_DIR, infoFiles[0]);
        try {
          const meta = JSON.parse(fs.readFileSync(infoPath, 'utf8'));
          title = meta.title || meta.fulltitle || '';
        } catch {
          // 忽略元数据解析异常
        }
        try { fs.unlinkSync(infoPath); } catch {}
      }

      let videoFile = mergedPath || destPath;
      if (!videoFile || !fs.existsSync(videoFile)) {
        const mediaCandidates = fs
          .readdirSync(TMP_DIR)
          .filter(
            (f) =>
              f.startsWith(`raw_${taskId}.`) &&
              !f.endsWith('.info.json') &&
              !f.endsWith('.part') &&
              !f.endsWith('.ytdl')
          )
          .map((f) => path.join(TMP_DIR, f))
          .sort((a, b) => fs.statSync(b).size - fs.statSync(a).size);
        videoFile = mediaCandidates[0] || '';
      }

      if (!videoFile || !fs.existsSync(videoFile)) {
        return reject(new Error('下载完成但未找到生成的视频文件。'));
      }

      resolve({ filePath: videoFile, title });
    });
  });
}

const DIRECT_COPY_VIDEO_CODECS = new Set(['h264', 'hevc', 'av1', 'vp9']);

let _hasVideoToolbox = null;
async function hasVideoToolboxEncoder() {
  if (_hasVideoToolbox !== null) return _hasVideoToolbox;
  const res = await execFileAsync(resolveBinary('ffmpeg'), ['-hide_banner', '-encoders'], 5000);
  _hasVideoToolbox = res.ok && res.stdout.includes('h264_videotoolbox');
  return _hasVideoToolbox;
}

async function transcodeWithFfmpeg(inputPath, outputPath, options, onProgress) {
  const ffmpegBin = resolveBinary('ffmpeg');
  const meta = await probeVideo(inputPath);

  const startSec = parseTimeToSeconds(options.startTime);
  const endSec = parseTimeToSeconds(options.endTime);

  if (startSec !== null && endSec !== null && endSec <= startSec) {
    throw new Error('结束时间必须大于开始时间。');
  }

  let targetDuration = meta.duration || 0;
  if (startSec !== null || endSec !== null) {
    const s = startSec || 0;
    const e = endSec !== null ? (meta.duration > 0 ? Math.min(endSec, meta.duration) : endSec) : meta.duration;
    targetDuration = Math.max(0.5, e - s);
  }

  const args = ['-y', '-hide_banner', '-loglevel', 'error', '-progress', 'pipe:1', '-nostats'];

  if (startSec !== null && startSec > 0) {
    args.push('-ss', String(startSec));
  }
  args.push('-i', inputPath);

  if (endSec !== null) {
    const clipDuration = endSec - (startSec || 0);
    if (clipDuration > 0) {
      args.push('-t', String(clipDuration));
    }
  }

  const hasTrim = startSec !== null || endSec !== null;
  // Electron 33 (NotePro-Next) 与 macOS 原生支持 H.264 / HEVC(hvc1) / AV1 / VP9：
  // 不裁剪时直接零重编码无损直出（几乎 0 CPU、不转风扇、0 画质损失、不膨胀文件体积）；
  // 需要精准裁剪时优先走 Apple 芯片 VideoToolbox 硬件媒体引擎，彻底避免 CPU 满载发热。
  const canStreamCopyVideo = !hasTrim && DIRECT_COPY_VIDEO_CODECS.has(meta.videoCodec);
  const useHwEncoder = !canStreamCopyVideo && (await hasVideoToolboxEncoder());

  if (canStreamCopyVideo) {
    args.push('-c:v', 'copy');
    if (meta.videoCodec === 'hevc') {
      args.push('-tag:v', 'hvc1');
    }
  } else if (useHwEncoder) {
    args.push(
      '-vf',
      'scale=trunc(iw/2)*2:trunc(ih/2)*2',
      '-c:v',
      'h264_videotoolbox',
      '-q:v',
      '68',
      '-pix_fmt',
      'yuv420p'
    );
  } else {
    args.push(
      '-threads',
      '2',
      '-vf',
      'scale=trunc(iw/2)*2:trunc(ih/2)*2',
      '-c:v',
      'libx264',
      '-preset',
      DEFAULT_MODE.ffmpegPreset,
      '-crf',
      String(DEFAULT_MODE.crf),
      '-pix_fmt',
      'yuv420p'
    );
  }

  if (options.mute || !meta.hasAudio) {
    args.push('-an');
  } else if (canStreamCopyVideo && ['aac', 'mp3', 'opus'].includes(meta.audioCodec)) {
    args.push('-c:a', 'copy');
  } else {
    args.push('-c:a', 'aac', '-b:a', DEFAULT_MODE.audioBitrate);
  }

  // +faststart 确保在 NotePro-Next 中秒开与无缝循环
  args.push('-movflags', '+faststart', outputPath);

  await new Promise((resolve, reject) => {
    const child = spawn(ffmpegBin, args);
    let stderrBuf = '';
    let stdoutCarry = '';

    child.stdout.on('data', (chunk) => {
      const text = stdoutCarry + chunk.toString('utf8');
      const lines = text.split(/\r?\n/);
      stdoutCarry = lines.pop() || '';
      for (const line of lines) {
        if (line.startsWith('out_time_us=')) {
          const us = Number(line.slice('out_time_us='.length));
          if (Number.isFinite(us) && targetDuration > 0) {
            const pct = Math.min(99, Math.max(0, Math.round((us / 1e6 / targetDuration) * 100)));
            const label = canStreamCopyVideo
              ? '正在无损直出封装原画 MP4'
              : useHwEncoder
              ? '正在用 Apple 硬件引擎原画裁剪'
              : '正在封装裁剪原画 MP4';
            onProgress(pct, label);
          }
        }
      }
    });

    child.stderr.on('data', (chunk) => {
      stderrBuf += chunk.toString('utf8');
      if (stderrBuf.length > 8000) stderrBuf = stderrBuf.slice(-8000);
    });

    child.on('error', (err) => reject(new Error(`无法启动 ffmpeg：${err.message}`)));
    child.on('close', (code) => {
      if (code !== 0) {
        return reject(new Error(stderrBuf.trim() || 'FFmpeg 处理失败'));
      }
      onProgress(100, '处理完成');
      resolve();
    });
  });

  const outMeta = await probeVideo(outputPath);
  return { inputMeta: meta, outputMeta: outMeta, streamCopied: canStreamCopyVideo };
}

function syncToNotePro(outputPath) {
  if (!outputPath || !fs.existsSync(outputPath)) {
    throw new Error('成品视频文件不存在，无法同步。');
  }
  fs.mkdirSync(NOTEPRO_SCENES_DIR, { recursive: true });
  const ext = path.extname(outputPath) || '.mp4';
  const base = sanitizeFileName(path.basename(outputPath, ext));
  const destPath = uniqueOutputPath(NOTEPRO_SCENES_DIR, base, ext);
  fs.copyFileSync(outputPath, destPath);
  return {
    destPath,
    fileName: path.basename(destPath),
  };
}

function cleanupTempFilesForTask(taskId) {
  try {
    const files = fs.readdirSync(TMP_DIR).filter((f) => f.startsWith(`raw_${taskId}`));
    for (const f of files) {
      try { fs.unlinkSync(path.join(TMP_DIR, f)); } catch {}
    }
  } catch {
    // 忽略清理异常
  }
}

module.exports = {
  detectTools,
  parseUrls,
  detectPlatform,
  parseTimeToSeconds,
  formatDateTag,
  sanitizeFileName,
  uniqueOutputPath,
  probeVideo,
  downloadWithYtDlp,
  transcodeWithFfmpeg,
  syncToNotePro,
  cleanupTempFilesForTask,
  DOWNLOADS_DIR,
  TMP_DIR,
  NOTEPRO_SCENES_DIR,
};
