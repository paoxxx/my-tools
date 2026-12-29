// 课后分享文件（笔记 PDF + Word 逐字稿 + 内置导图竖版 PDF + 本笔记录制的 MP3/TXT 与学生答题视频 MP4）取自同一快照，各自原子防覆盖。
const fs = require('fs');
const path = require('path');
const { buildDocx } = require('./docx.js');

function writeUniqueSingle(targetPath, data) {
  const ext = path.extname(targetPath);
  const base = ext ? targetPath.slice(0, -ext.length) : targetPath;
  for (let n = 1; ; n++) {
    const file = (n === 1 ? base : base + ' (' + n + ')') + ext;
    if (fs.existsSync(file)) continue;
    fs.writeFileSync(file, data, { flag: 'wx' });
    return file;
  }
}

function formatAudioShareStem(dateInput, customName) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput || Date.now());
  const valid = Number.isFinite(d.getTime()) ? d : new Date();
  const pad = (n) => String(n).padStart(2, '0');
  let stem = `录音 ${valid.getFullYear()}年${valid.getMonth() + 1}月${valid.getDate()}日 ${pad(valid.getHours())}_${pad(valid.getMinutes())}_${pad(valid.getSeconds())}`;
  const cleanCustom = String(customName || '')
    .replace(/[\\/*?"<>|\r\n\t:]/g, '_')
    .replace(/^\.+/, '')
    .trim()
    .slice(0, 48);
  if (cleanCustom) stem += '-' + cleanCustom;
  return stem;
}

function saveAudioSharePair(dir, entry) {
  const srcAudio = entry && entry.audioPath;
  if (!srcAudio || !fs.existsSync(srcAudio)) return [];
  const audioExt = path.extname(srcAudio).toLowerCase() || '.mp3';
  const audioBuf = fs.readFileSync(srcAudio);
  const txtContent = typeof entry.txt === 'string' && entry.txt.trim() ? entry.txt : '';
  const baseStem = formatAudioShareStem(entry.created || Date.now(), entry.customName || '');
  const base = path.join(dir, baseStem);

  for (let n = 1; ; n++) {
    const stem = n === 1 ? base : base + ' (' + n + ')';
    const entries = [{ file: stem + audioExt, data: audioBuf }];
    if (txtContent) entries.push({ file: stem + '.txt', data: Buffer.from(txtContent, 'utf8') });
    if (entries.some((e) => fs.existsSync(e.file))) continue;
    for (const e of entries) fs.writeFileSync(e.file, e.data, { flag: 'wx' });
    return entries.map((e) => e.file);
  }
}

function formatVideoShareStem(dateInput, customName) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput || Date.now());
  const valid = Number.isFinite(d.getTime()) ? d : new Date();
  const pad = (n) => String(n).padStart(2, '0');
  let stem = `视频 ${valid.getFullYear()}年${valid.getMonth() + 1}月${valid.getDate()}日 ${pad(valid.getHours())}_${pad(valid.getMinutes())}_${pad(valid.getSeconds())}`;
  const cleanCustom = String(customName || '')
    .replace(/[\\/*?"<>|\r\n\t:]/g, '_')
    .replace(/^\.+/, '')
    .trim()
    .slice(0, 48);
  if (cleanCustom) stem += '-' + cleanCustom;
  return stem;
}

function saveVideoShareFile(dir, entry) {
  const srcVideo = entry && entry.videoPath;
  if (!srcVideo || !fs.existsSync(srcVideo)) return '';
  const videoExt = path.extname(srcVideo).toLowerCase() || '.mp4';
  const baseStem = formatVideoShareStem(entry.created || Date.now(), entry.customName || '');
  const base = path.join(dir, baseStem);
  for (let n = 1; ; n++) {
    const file = (n === 1 ? base : base + ' (' + n + ')') + videoExt;
    if (fs.existsSync(file)) continue;
    try {
      fs.copyFileSync(srcVideo, file, fs.constants.COPYFILE_EXCL);
      return file;
    } catch (err) {
      if (err && err.code === 'EEXIST') continue;
      throw err;
    }
  }
}

function saveShareFiles(target, pdf, doc, mindPdf, mindTarget, audioEntries, docxAssets, videoEntries) {
  const base = target.replace(/\.pdf$/i, '');
  const outDir = path.dirname(target);
  const hasText = (doc.items || []).some((it) => it.type === 'text' && it.text?.trim());
  const hasImages = (doc.images || []).length > 0;
  const word = (hasText || hasImages) ? buildDocx(doc, [], { transcript: true, assets: docxAssets }) : null;
  let files = [];
  for (let n = 1; ; n++) {
    const stem = n === 1 ? base : base + ' (' + n + ')';
    const entries = [{ file: stem + '.pdf', data: pdf }];
    if (word) entries.push({ file: stem + '.docx', data: word });
    if (entries.some((e) => fs.existsSync(e.file))) continue;
    for (const e of entries) fs.writeFileSync(e.file, e.data, { flag: 'wx' });
    files = entries.map((e) => e.file);
    break;
  }
  if (mindPdf && mindPdf.length) {
    const mTarget = mindTarget || (base + '-导图.pdf');
    files.push(writeUniqueSingle(mTarget, mindPdf));
  }
  if (Array.isArray(audioEntries) && audioEntries.length) {
    for (const ae of audioEntries) {
      const saved = saveAudioSharePair(outDir, ae);
      if (saved.length) files.push(...saved);
    }
  }
  if (Array.isArray(videoEntries) && videoEntries.length) {
    for (const ve of videoEntries) {
      const saved = saveVideoShareFile(outDir, ve);
      if (saved) files.push(saved);
    }
  }
  return files;
}

// 即使只有一页也单独创建目录。原子创建目录避免重复导出时混入旧页。
function createImageFolder(parent, name, pages) {
  for (let n = 1; ; n++) {
    const folder = path.join(parent, n === 1 ? name : name + ' (' + n + ')');
    try { fs.mkdirSync(folder); }
    catch (err) { if (err.code === 'EEXIST') continue; throw err; }
    const digits = Math.max(3, String(pages).length);
    return {
      folder,
      pagePath: (index) => path.join(folder, String(index + 1).padStart(digits, '0') + '.png'),
    };
  }
}

const DEFAULT_NOTE_TITLE_RE = /^笔记(?:\s+\d{4}年\d{1,2}月\d{1,2}日(?:\s+\d{2}[._:：]\d{2}(?:[._:：]\d{2})?)?)?(?:（\d+）)?$/;

function createShareBundleFolder(parentDir, now = new Date(), noteTitle = '') {
  fs.mkdirSync(parentDir, { recursive: true });
  const d = now instanceof Date ? now : new Date(now || Date.now());
  const valid = Number.isFinite(d.getTime()) ? d : new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const stamp = `${valid.getFullYear()}年${valid.getMonth() + 1}月${valid.getDate()}日 ${pad(valid.getHours())}_${pad(valid.getMinutes())}_${pad(valid.getSeconds())}`;
  const rawTitle = String(noteTitle || '').trim();
  const custom = (!rawTitle || DEFAULT_NOTE_TITLE_RE.test(rawTitle))
    ? ''
    : rawTitle.replace(/[\\/*?"<>|\r\n\t:]/g, '_').replace(/^\.+/, '').trim().slice(0, 36);
  const baseName = custom ? `${stamp} ${custom}` : `${stamp} 课后分享`;
  for (let n = 1; ; n++) {
    const folder = path.join(parentDir, n === 1 ? baseName : `${baseName} (${n})`);
    try { fs.mkdirSync(folder); return folder; }
    catch (err) { if (err.code === 'EEXIST') continue; throw err; }
  }
}

module.exports = { saveShareFiles, createImageFolder, createShareBundleFolder, writeUniqueSingle, formatAudioShareStem, saveAudioSharePair, formatVideoShareStem, saveVideoShareFile };
