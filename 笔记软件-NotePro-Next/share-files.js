// 课后分享文件（笔记 PDF + Word 逐字稿 + 内置导图竖版 PDF）取自同一快照，各自原子防覆盖。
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

function saveShareFiles(target, pdf, doc, mindPdf, mindTarget) {
  const base = target.replace(/\.pdf$/i, '');
  const hasText = doc.items.some((it) => it.type === 'text' && it.text?.trim());
  const word = hasText ? buildDocx(doc, [], { transcript: true }) : null;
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

module.exports = { saveShareFiles, createImageFolder, writeUniqueSingle };
