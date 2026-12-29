/* 语音转文字持久化存储、结构化面试智能分段分行与 TXT 导出引擎 */
const fs = require('node:fs');
const fsp = fs.promises;
const path = require('node:path');
const { DEFAULT_RESOURCE_ID, RESOURCE_PRESETS } = require('./doubao-asr.js');

// 结构化面试答题强分段引导词（开头出现时立即起新段，自然呈现 4-5 段清晰结构）
const STRONG_PARAGRAPH_CUE_RE = /^(各位考官|各位评委|考官好|评委老师|考生开始|考生作答完毕|考生模拟完毕|以上是我的|我的作答完毕|第一[，、,.：:\s]|第二[，、,.：:\s]|第三[，、,.：:\s]|第四[，、,.：:\s]|第五[，、,.：:\s]|首先[，、,.：:\s]?|其次[，、,.：:\s]?|再次[，、,.：:\s]?|最后[，、,.：:\s]?|一是[要，、,.：:\s]?|二是[要，、,.：:\s]?|三是[要，、,.：:\s]?|四是[要，、,.：:\s]?|五是[要，、,.：:\s]?|一方面|另一方面|总的来说|综上所述|总而言之)/;
// 柔和过渡词（仅在当前段已有一定长度时分段，避免切太碎）
const SOFT_PARAGRAPH_CUE_RE = /^(除此之外|另外[，、,.]|对此[，、,.]|针对以上|针对这|为什么|具体来说|如果让我|面对这种|对于题干)/;

const PAUSE_SPLIT_MS = 2200; // 明显停顿超过 2.2 秒自动分段
const MAX_PARA_UTTERANCES = 6;
const MAX_PARA_CHARS = 180;

function cleanUtteranceText(t) {
  return String(t || '').replace(/\s+/g, ' ').trim();
}

function segmentParagraphs(utterances, opts = {}) {
  const autoParagraph = opts.autoParagraph !== false;
  const list = Array.isArray(utterances) ? utterances : [];
  if (!list.length) return [];

  const paragraphs = [];
  let cur = null;

  for (let i = 0; i < list.length; i++) {
    const u = list[i];
    const text = cleanUtteranceText(u.text);
    if (!text) continue;
    const prev = i > 0 ? list[i - 1] : null;
    const gapMs = prev ? Math.max(0, (u.startMs || 0) - (prev.endMs || prev.startMs || 0)) : 0;

    let shouldBreak = !cur;
    if (cur && autoParagraph) {
      if (STRONG_PARAGRAPH_CUE_RE.test(text)) shouldBreak = true;
      else if (SOFT_PARAGRAPH_CUE_RE.test(text) && cur.charCount >= 45) shouldBreak = true;
      else if (gapMs >= PAUSE_SPLIT_MS && cur.charCount >= 24) shouldBreak = true;
      else if (cur.utteranceIndices.length >= MAX_PARA_UTTERANCES && cur.charCount >= 80) shouldBreak = true;
      else if (cur.charCount + text.length > MAX_PARA_CHARS && cur.charCount >= 65) shouldBreak = true;
    }

    if (shouldBreak) {
      cur = {
        index: paragraphs.length,
        startMs: u.startMs || 0,
        endMs: u.endMs || u.startMs || 0,
        charCount: 0,
        utteranceIndices: [],
      };
      paragraphs.push(cur);
    }

    cur.utteranceIndices.push(i);
    cur.endMs = Math.max(cur.endMs, u.endMs || u.startMs || 0);
    cur.charCount += text.length;
  }

  return paragraphs.map(({ charCount, ...rest }) => rest);
}

function buildTranscriptDoc(base, result, opts = {}) {
  const utterances = Array.isArray(result?.utterances) ? result.utterances : [];
  const fullText = (typeof result?.text === 'string' && result.text.trim())
    ? result.text.trim()
    : utterances.map((u) => cleanUtteranceText(u.text)).filter(Boolean).join('');
  const paragraphs = segmentParagraphs(utterances, opts);
  const lastEnd = utterances.length ? (utterances[utterances.length - 1].endMs || 0) : 0;

  return {
    version: 1,
    audioId: base.audioId || '',
    videoId: base.videoId || '',
    status: base.status || 'done', // 'live' | 'done' | 'error' | 'none'
    error: base.error || '',
    updatedAt: Date.now(),
    durationMs: Math.max(Number(base.durationMs) || 0, lastEnd),
    fullText,
    utterances,
    paragraphs,
  };
}

function formatTranscriptTxt(doc) {
  if (!doc) return '';
  const utterances = Array.isArray(doc.utterances) ? doc.utterances : [];
  const paragraphs = Array.isArray(doc.paragraphs) && doc.paragraphs.length
    ? doc.paragraphs
    : segmentParagraphs(utterances);

  if (paragraphs.length && utterances.length) {
    const blocks = [];
    for (const p of paragraphs) {
      const line = (p.utteranceIndices || [])
        .map((idx) => cleanUtteranceText(utterances[idx]?.text))
        .filter(Boolean)
        .join('');
      if (line) blocks.push(line);
    }
    if (blocks.length) return blocks.join('\n\n') + '\n';
  }
  const fallback = String(doc.fullText || '').trim();
  return fallback ? fallback + '\n' : '';
}

function previewSnippet(doc, maxLen = 42) {
  const txt = String(doc?.fullText || '').replace(/\s+/g, ' ').trim();
  if (!txt) return '';
  return txt.length > maxLen ? txt.slice(0, maxLen) + '…' : txt;
}

function createTranscriptStore(userDataDir) {
  const dir = path.join(userDataDir, 'transcripts');
  const configPath = path.join(userDataDir, 'asr-config.json');

  function ensureDir() {
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  }

  function safeKey(audioId) {
    return Buffer.from(String(audioId || ''), 'utf8').toString('base64url') + '.json';
  }

  function filePathFor(audioId) {
    return path.join(ensureDir(), safeKey(audioId));
  }

  function readAsrConfig() {
    let raw = {};
    try { raw = JSON.parse(fs.readFileSync(configPath, 'utf8')) || {}; } catch { raw = {}; }
    const rawFs = Number(raw.fontSize);
    const fontSize = Number.isFinite(rawFs) ? Math.max(12, Math.min(26, Math.round(rawFs))) : 15;
    return {
      appId: String(raw.appId || ''),
      token: String(raw.token || ''),
      resourceId: String(raw.resourceId || DEFAULT_RESOURCE_ID),
      usedSeconds: Math.max(0, Number(raw.usedSeconds) || 0),
      quotaHours: Math.max(0, Number(raw.quotaHours) > 0 ? Number(raw.quotaHours) : 20),
      autoParagraph: raw.autoParagraph !== false,
      keepFillers: raw.keepFillers !== false,
      fontSize,
      presets: RESOURCE_PRESETS,
    };
  }

  function writeAsrConfig(patch) {
    const cur = readAsrConfig();
    const nextFs = patch.fontSize !== undefined
      ? Math.max(12, Math.min(26, Math.round(Number(patch.fontSize) || 15)))
      : cur.fontSize;
    const next = {
      appId: patch.appId !== undefined ? String(patch.appId).trim() : cur.appId,
      token: patch.token !== undefined ? String(patch.token).trim() : cur.token,
      resourceId: patch.resourceId !== undefined ? (String(patch.resourceId).trim() || DEFAULT_RESOURCE_ID) : cur.resourceId,
      usedSeconds: patch.usedSeconds !== undefined
        ? Math.max(0, Number(patch.usedSeconds) || 0)
        : (patch.usedHours !== undefined ? Math.max(0, Math.round((Number(patch.usedHours) || 0) * 3600)) : cur.usedSeconds),
      quotaHours: patch.quotaHours !== undefined ? Math.max(0, Number(patch.quotaHours) || 20) : cur.quotaHours,
      autoParagraph: patch.autoParagraph !== undefined ? !!patch.autoParagraph : cur.autoParagraph,
      keepFillers: patch.keepFillers !== undefined ? !!patch.keepFillers : cur.keepFillers,
      fontSize: nextFs,
    };
    fs.mkdirSync(path.dirname(configPath), { recursive: true });
    fs.writeFileSync(configPath, JSON.stringify(next, null, 2), { mode: 0o600 });
    return readAsrConfig();
  }

  function addUsedSeconds(sec) {
    const add = Number(sec);
    if (!Number.isFinite(add) || add <= 0) return readAsrConfig();
    const cur = readAsrConfig();
    return writeAsrConfig({ usedSeconds: Math.round((cur.usedSeconds + add) * 10) / 10 });
  }

  function loadTranscript(audioId) {
    if (!audioId) return null;
    const f = filePathFor(audioId);
    if (!fs.existsSync(f)) return null;
    try {
      const doc = JSON.parse(fs.readFileSync(f, 'utf8'));
      if (doc && Array.isArray(doc.utterances) && doc.utterances.length) {
        const cfg = readAsrConfig();
        doc.paragraphs = segmentParagraphs(doc.utterances, { autoParagraph: cfg.autoParagraph });
      }
      return doc;
    } catch {
      return null;
    }
  }

  function saveTranscript(audioId, doc) {
    if (!audioId || !doc) return null;
    const f = filePathFor(audioId);
    const tmp = f + '.tmp';
    const payload = Object.assign({}, doc, { audioId, updatedAt: Date.now() });
    fs.writeFileSync(tmp, JSON.stringify(payload));
    fs.renameSync(tmp, f);
    return payload;
  }

  function renameTranscript(oldAudioId, newAudioId) {
    if (!oldAudioId || !newAudioId || oldAudioId === newAudioId) return;
    const oldF = filePathFor(oldAudioId);
    if (!fs.existsSync(oldF)) return;
    const doc = loadTranscript(oldAudioId);
    if (doc) {
      doc.audioId = newAudioId;
      saveTranscript(newAudioId, doc);
    }
    try { fs.unlinkSync(oldF); } catch { /* 忽略 */ }
  }

  async function removeTranscript(audioId) {
    if (!audioId) return;
    await fsp.rm(filePathFor(audioId), { force: true }).catch(() => {});
  }

  // 生成供分享/导出的分段分行 TXT 文件（与音频同目录同名 .txt，保持干净不重名）
  function writeSidecarTxt(audioPath, doc) {
    if (!audioPath || !doc) return '';
    const txt = formatTranscriptTxt(doc);
    if (!txt.trim()) return '';
    const ext = path.extname(audioPath);
    const txtPath = (ext ? audioPath.slice(0, -ext.length) : audioPath) + '.txt';
    fs.writeFileSync(txtPath, txt, 'utf8');
    return txtPath;
  }

  return {
    readAsrConfig,
    writeAsrConfig,
    addUsedSeconds,
    loadTranscript,
    saveTranscript,
    renameTranscript,
    removeTranscript,
    writeSidecarTxt,
    buildTranscriptDoc,
    formatTranscriptTxt,
    previewSnippet,
    segmentParagraphs,
  };
}

module.exports = {
  createTranscriptStore,
  segmentParagraphs,
  buildTranscriptDoc,
  formatTranscriptTxt,
  previewSnippet,
};
