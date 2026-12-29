/* 生成可编辑的 Word（.docx）：手打/粘贴文字保持可编辑，插入白板的 PDF 页与图片作为高清图片按顺序嵌入。
   保留字号、加粗、颜色、高亮底色、下划线；批注变成 Word 批注挂在对应的那一行上。仅指定字体名称，便于学生另存和编辑。 */
const zlib = require('zlib');
const spacing = require('./src/js/spacing.js');

/* ---------- 极简 zip ---------- */
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function zip(files) {
  const locals = [], centrals = [];
  let offset = 0;
  for (const [name, content] of files) {
    const nameBuf = Buffer.from(name, 'utf8');
    const data = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8');
    const comp = zlib.deflateRawSync(data);
    const crc = crc32(data);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x0800, 6); lh.writeUInt16LE(8, 8);
    lh.writeUInt16LE(0, 10); lh.writeUInt16LE(0x21, 12); lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(nameBuf.length, 26); lh.writeUInt16LE(0, 28);
    locals.push(lh, nameBuf, comp);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0x0800, 8); ch.writeUInt16LE(8, 10);
    ch.writeUInt16LE(0, 12); ch.writeUInt16LE(0x21, 14); ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(data.length, 24);
    ch.writeUInt16LE(nameBuf.length, 28); ch.writeUInt16LE(0, 30); ch.writeUInt16LE(0, 32); ch.writeUInt16LE(0, 34); ch.writeUInt16LE(0, 36);
    ch.writeUInt32LE(0, 38); ch.writeUInt32LE(offset, 42);
    centrals.push(ch, nameBuf);
    offset += lh.length + nameBuf.length + comp.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

/* ---------- 文字样式 ---------- */
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const WORD_FONT = 'Microsoft YaHei';
const FONT_NAMES = { sans: WORD_FONT, serif: 'Songti SC', kai: 'Kaiti SC', smiley: '得意黑', qingsong: '清松手写体', longcang: '龙藏体', zhimang: '志莽行书' };
function fontName(key, customFonts) {
  if (FONT_NAMES[key]) return FONT_NAMES[key];
  if (key && key.startsWith('u:')) { const f = (customFonts || []).find((x) => 'u:' + x.id === key); if (f) return f.name; }
  return WORD_FONT;
}
function normalize(t) { return String(t || '').replace(/\r\n?/g, '\n').replace(/\t/g, '  ').replace(/ /g, ' '); }
function charStyles(it, n) {
  if (it.locked && it.pal && it.cst) return Array.from({ length: n }, (_, i) => it.pal[it.cst[i]] || it.pal[0]);
  const out = [];
  for (const r of it.runs || []) for (let i = 0; i < r.n && out.length < n; i++) out.push({ s: r.s, b: r.b, c: r.c, h: r.h });
  const last = out.length ? out[out.length - 1] : { s: it.size || 16, b: it.bold ? 1 : 0, c: null };
  while (out.length < n) out.push(last);
  return out;
}
// 高亮色带透明度时，按白底混合成实色
function solidHex(c) {
  if (!c) return null;
  const h = c.replace('#', '');
  const r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
  const a = h.length >= 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1;
  const mix = (v) => Math.round(v * a + 255 * (1 - a)).toString(16).padStart(2, '0');
  return (mix(r) + mix(g) + mix(b)).toUpperCase();
}
function rPr(st, m, font) {
  const sz = Math.max(2, Math.round((st.s || 16) * 1.5)); // px → 半磅
  let x = `<w:rFonts w:ascii="${esc(font)}" w:hAnsi="${esc(font)}" w:eastAsia="${esc(font)}" w:cs="${esc(font)}"/>`;
  if (st.b || (m && m.b)) x += '<w:b/><w:bCs/>';
  if (st.italic) x += '<w:i/><w:iCs/>';
  if (st.c) x += `<w:color w:val="${st.c.replace('#', '').slice(0, 6)}"/>`;
  x += `<w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/>`;
  if (m && m.u) x += '<w:u w:val="single"/>';
  if (m && m.bg) x += `<w:shd w:val="clear" w:color="auto" w:fill="${solidHex(m.bg)}"/>`;
  return `<w:rPr>${x}</w:rPr>`;
}
const run = (props, text) => `<w:r>${props}<w:t xml:space="preserve">${esc(text)}</w:t></w:r>`;

/* ---------- 图片编码与 OOXML Drawing ---------- */
const IMAGE_MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif' };
function detectImageExt(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 4) return 'png';
  if (buf[0] === 0xff && buf[1] === 0xd8) return 'jpg';
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'png';
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46) return 'gif';
  return 'png';
}
function normalizeAsset(raw) {
  if (!raw) return null;
  if (Buffer.isBuffer(raw)) {
    const ext = detectImageExt(raw);
    return { buffer: raw, ext };
  }
  if (typeof raw === 'object' && Buffer.isBuffer(raw.buffer)) {
    const ext = String(raw.ext || detectImageExt(raw.buffer)).toLowerCase().replace('jpeg', 'jpg');
    return { buffer: raw.buffer, ext: IMAGE_MIME[ext] ? ext : detectImageExt(raw.buffer) };
  }
  if (typeof raw === 'string') {
    const m = /^data:image\/([a-z0-9+.-]+);base64,([\s\S]+)$/i.exec(raw);
    if (!m) return null;
    const buffer = Buffer.from(m[2], 'base64');
    if (!buffer.length) return null;
    const extRaw = m[1].toLowerCase().replace('jpeg', 'jpg');
    const ext = IMAGE_MIME[extRaw] ? extRaw : detectImageExt(buffer);
    return { buffer, ext };
  }
  return null;
}

function imageDrawingParagraph(im, mediaId, docPrId, marginMm) {
  const maxW = Math.round((210 - 2 * marginMm[1]) * 36000);
  const maxH = Math.round((297 - 2 * marginMm[0] - 6) * 36000);
  const nw = Math.max(1, Number(im.nw) || Number(im.w) || 1240);
  const nh = Math.max(1, Number(im.nh) || Number(im.h) || 1754);
  let cx, cy;
  if (im.pdfPage) {
    const scale = Math.min(maxW / nw, maxH / nh);
    cx = Math.round(nw * scale);
    cy = Math.round(nh * scale);
  } else {
    // 普通白板插图：按白板纸宽 210mm 换算物理宽，再夹在 Word 版心内
    const pagePxW = 210 * 96 / 25.4;
    const physW = ((Number(im.w) || nw) / pagePxW) * (210 * 36000);
    const physH = physW * (nh / nw);
    const scale = Math.min(1, maxW / Math.max(1, physW), maxH / Math.max(1, physH));
    cx = Math.round(physW * scale);
    cy = Math.round(physH * scale);
  }
  cx = Math.max(91440, cx);
  cy = Math.max(91440, cy);
  const name = esc(im.pdfName ? `${im.pdfName}-${im.pdfPageNo || docPrId}` : `image-${docPrId}`);
  const drawing =
    `<w:drawing>` +
      `<wp:inline distT="0" distB="0" distL="0" distR="0">` +
        `<wp:extent cx="${cx}" cy="${cy}"/>` +
        `<wp:effectExtent l="0" t="0" r="0" b="0"/>` +
        `<wp:docPr id="${docPrId}" name="${name}"/>` +
        `<wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr>` +
        `<a:graphic>` +
          `<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">` +
            `<pic:pic>` +
              `<pic:nvPicPr><pic:cNvPr id="${docPrId}" name="${name}"/><pic:cNvPicPr/></pic:nvPicPr>` +
              `<pic:blipFill><a:blip r:embed="${mediaId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
              `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>` +
            `</pic:pic>` +
          `</a:graphicData>` +
        `</a:graphic>` +
      `</wp:inline>` +
    `</w:drawing>`;
  const spacingAttr = im.pdfPage ? 'w:before="40" w:after="40"' : 'w:before="100" w:after="100"';
  return `<w:p><w:pPr><w:jc w:val="center"/><w:spacing ${spacingAttr}/></w:pPr><w:r>${drawing}</w:r></w:p>`;
}

// 已排版的文字直接沿用样式。旧笔记、尚未按回车的末行可能仍含 Markdown。
function transcriptLine(line, styles, level, literal) {
  let heading = level || styles[0]?.h || 0;
  const chars = [];
  const format = [];
  let source = 0;
  const append = (str, attrs = {}) => {
    for (const ch of str) {
      const st = styles[source++] || {};
      chars.push(ch);
      format.push({ s: st.s, b: st.b, ...attrs });
    }
  };
  const prefix = !literal && /^ {0,3}(#{1,6})[ \t]+/.exec(line);
  if (prefix) {
    heading = prefix[1].length;
    source = prefix[0].length;
    line = line.slice(source);
  }
  const bullet = !literal && /^([ ]{0,3})[-+*] /.exec(line);
  if (bullet) line = bullet[1]+'• '+line.slice(bullet[0].length);
  if (literal) append(line);
  else {
    const inline = /`([^`]+)`|(?<!\\)(\*\*|__)(.+?)\2|(?<![\\*])\*(?!\s)([^*]+?)(?<!\s)\*(?!\*)/g;
    let pos = 0;
    for (const match of line.matchAll(inline)) {
      append(line.slice(pos,match.index));
      const width = match[2] ? 2 : 1;
      source += width;
      append(match[1] || match[3] || match[4], match[2] ? { b:1 } : match[4] ? { italic:true } : {});
      source += width;
      pos = match.index+match[0].length;
    }
    append(line.slice(pos));
  }
  if (prefix) {
    for (const st of format) { st.s = [0,36,30,26,22,19,17][heading]; st.b = 1; }
  }
  return { chars, format, heading };
}

function appendTranscriptItem(body, it) {
  if (it.type !== 'text' || !it.text?.trim()) return;
  let blank = false;
  const text = normalize(it.text).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,' ');
  const styles = charStyles(it,Array.from(text).length);
  let offset = 0, literal = false;
  for (const line of text.split('\n')) {
    const start = offset;
    offset += Array.from(line).length+1;
    if (/^\s*```/.test(line)) { literal = !literal; continue; }
    if (!line.trim()) { blank = body.length > 0; continue; }
    const {chars,format,heading} = transcriptLine(line,styles.slice(start,offset-1),it.level,literal);
    const before = blank ? 240 : heading && body.length ? 160 : 0;
    blank = false;
    const keep = heading ? '<w:keepNext/>' : '';
    const outline = heading ? `<w:outlineLvl w:val="${heading-1}"/>` : '';
    const size = format.reduce((max, st) => Math.max(max, st.s || 0), it.size || 16);
    const props = `<w:pPr>${keep}<w:spacing w:before="${before}" w:after="90" ${spacing.word(it.ls,size)}/>${outline}</w:pPr>`;
    let runs = '';
    for (let i=0; i<chars.length;) {
      const st = format[i];
      let j = i+1;
      while (j<chars.length && format[j].s === st.s && format[j].b === st.b && format[j].italic === st.italic) j++;
      runs += run(rPr({s:st.s || it.size, b:st.b, italic:st.italic}, null, WORD_FONT), chars.slice(i,j).join(''));
      i = j;
    }
    body.push(`<w:p>${props}${runs}</w:p>`);
  }
}

// 将文字块与图片按白板中的实际垂直顺序合并排列
function orderedDocEntries(doc, assets) {
  const items = Array.isArray(doc.items) ? doc.items : [];
  const images = (Array.isArray(doc.images) ? doc.images : []).filter((im) => im && im.ref && assets && normalizeAsset(assets[im.ref]));
  const hasExportY = items.some((it) => Number.isFinite(it._exportY)) || images.some((im) => Number.isFinite(im._exportY));
  if (hasExportY) {
    const all = [];
    items.forEach((it, idx) => all.push({ kind: 'item', data: it, y: Number.isFinite(it._exportY) ? it._exportY : idx * 10000, tie: 0, idx }));
    images.forEach((im, idx) => all.push({ kind: 'image', data: im, y: Number.isFinite(im._exportY) ? im._exportY : (im.a === 'top' && Number.isFinite(im.dy) ? im.dy : 1e9 + idx), tie: 1, idx }));
    all.sort((a, b) => (a.y - b.y) || (a.tie - b.tie) || (a.idx - b.idx));
    return all;
  }
  const beforeMap = new Map();
  const looseImages = [];
  for (const im of images) {
    if (im.beforeId && items.some((it) => it.id === im.beforeId)) {
      if (!beforeMap.has(im.beforeId)) beforeMap.set(im.beforeId, []);
      beforeMap.get(im.beforeId).push(im);
    } else {
      looseImages.push(im);
    }
  }
  looseImages.sort((a, b) => ((Number(a.dy) || 0) - (Number(b.dy) || 0)));
  const out = [];
  for (const it of items) {
    for (const im of beforeMap.get(it.id) || []) out.push({ kind: 'image', data: im });
    out.push({ kind: 'item', data: it });
  }
  for (const im of looseImages) out.push({ kind: 'image', data: im });
  return out;
}

function buildDocx(doc, customFonts, { transcript = false, assets = null } = {}) {
  const mm = { normal: [25.4, 31.8], moderate: [25.4, 19.1], narrow: [12.7, 12.7] }[doc.margin || 'normal'] || [25.4, 31.8];
  const notes = transcript ? [] : (doc.notes || []).filter((n) => n.text && n.text.trim());
  // 批注挂到哪一段：r:块id:行号 → 这一行的字符范围
  const byBlock = {};
  const loose = [];
  notes.forEach((n, i) => {
    const m = /^r:(.+):(\d+)$/.exec(n.a || '');
    const mi = /^i:(.+)$/.exec(n.a || '');
    const bid = m ? m[1] : mi ? mi[1] : null;
    const it = bid && (doc.items || []).find((x) => x.id === bid);
    if (!it) { loose.push(n); return; }
    let s = 0, e = 0;
    if (m && it.locked && it.lines && it.lines[+m[2]]) {
      let k = +m[2];
      while (k < it.lines.length && it.lines[k].e === it.lines[k].s) k++;
      const L = it.lines[Math.min(k, it.lines.length - 1)];
      s = L.s; e = L.e;
    } else {
      const chars = Array.from(normalize(it.text));
      const nl = chars.indexOf('\n');
      s = 0; e = nl < 0 ? chars.length : nl;
    }
    if (e <= s) { loose.push(n); return; }
    (byBlock[it.id] = byBlock[it.id] || []).push({ id: i, s, e, n });
  });

  const mediaFiles = []; // { relId, target, zipPath, ext, buffer }
  const usedExts = new Set();
  const body = [];
  const pPr = '<w:pPr><w:spacing w:line="360" w:lineRule="auto" w:after="0"/><w:jc w:val="both"/></w:pPr>';

  const appendImage = (im) => {
    const norm = assets && normalizeAsset(assets[im.ref]);
    if (!norm) return;
    const num = mediaFiles.length + 1;
    const relId = 'rIdImg' + num;
    const fileName = `image${num}.${norm.ext}`;
    usedExts.add(norm.ext);
    mediaFiles.push({ relId, target: 'media/' + fileName, zipPath: 'word/media/' + fileName, ext: norm.ext, buffer: norm.buffer });
    body.push(imageDrawingParagraph(im, relId, num, mm));
  };

  const entries = orderedDocEntries(doc, assets);
  let textIdx = 0;
  for (const entry of entries) {
    if (entry.kind === 'image') {
      appendImage(entry.data);
      continue;
    }
    const it = entry.data;
    if (transcript) {
      appendTranscriptItem(body, it);
      continue;
    }
    if (it.type === 'mind') {
      // 思维导图转成分级大纲
      if (textIdx++ > 0 && body.length) body.push(`<w:p>${pPr}</w:p>`);
      const font = fontName(it.font || 'sans', customFonts);
      const walk = (n, lv) => {
        const sz = lv === 0 ? 22 : lv === 1 ? 16 : 14;
        const ind = lv * 420;
        const bullet = lv === 0 ? '' : lv === 1 ? '● ' : '○ ';
        String(n.text || '').split('\n').forEach((line, i) => {
          body.push(`<w:p><w:pPr><w:spacing w:line="360" w:lineRule="auto" w:after="0"/><w:ind w:left="${ind}"/></w:pPr>${run(rPr({ s: sz, b: lv <= 1 ? 1 : 0 }, null, font), (i === 0 ? bullet : '') + line)}</w:p>`);
        });
        (n.children || []).forEach((c) => walk(c, lv + 1));
      };
      walk(it.root, 0);
      continue;
    }
    if (it.type !== 'text') continue;
    const chars = Array.from(normalize(it.text));
    const styles = charStyles(it, chars.length);
    const marks = it.locked ? (it.marks || {}) : {};
    const font = fontName(it.font, customFonts);
    const cms = byBlock[it.id] || [];
    const startAt = {}, endAt = {};
    cms.forEach((c) => { (startAt[c.s] = startAt[c.s] || []).push(c.id); (endAt[c.e - 1] = endAt[c.e - 1] || []).push(c.id); });
    if (textIdx++ > 0 && body.length) body.push(`<w:p>${pPr}</w:p>`);
    let para = '', buf = '', bufKey = null, bufProps = '';
    const flush = () => { if (buf) para += run(bufProps, buf); buf = ''; bufKey = null; };
    let paraSize = it.size || 16;
    const endPara = () => {
      flush();
      const props = `<w:pPr><w:spacing ${spacing.word(it.ls,paraSize)} w:after="0"/><w:jc w:val="both"/></w:pPr>`;
      body.push(`<w:p>${props}${para}</w:p>`);
      para = ''; paraSize = it.size || 16;
    };
    for (let i = 0; i < chars.length; i++) {
      const ch = chars[i];
      if (startAt[i]) { flush(); startAt[i].forEach((id) => { para += `<w:commentRangeStart w:id="${id}"/>`; }); }
      if (ch === '\n') { endPara(); continue; }
      const st = styles[i] || {}, m = marks[i];
      paraSize = Math.max(paraSize, st.s || 0);
      const key = JSON.stringify([st.s, st.b, st.c, m && m.bg, m && m.b, m && m.u]);
      if (key !== bufKey) { flush(); bufKey = key; bufProps = rPr(st, m, font); }
      buf += ch;
      if (endAt[i]) {
        flush();
        endAt[i].forEach((id) => { para += `<w:commentRangeEnd w:id="${id}"/><w:r><w:rPr><w:rStyle w:val="CommentReference"/></w:rPr><w:commentReference w:id="${id}"/></w:r>`; });
      }
    }
    endPara();
  }
  if (loose.length) {
    if (body.length) body.push(`<w:p>${pPr}</w:p>`);
    loose.forEach((n) => {
      String(n.text).split('\n').forEach((line) => {
        body.push(`<w:p>${pPr}${run(rPr({ s: n.s, c: n.c }, null, fontName(n.f, customFonts)), line)}</w:p>`);
      });
    });
  }
  if (transcript && !body.length) throw new Error('没有可提取的正文或图片');

  const tw = (v) => Math.round(v * 56.6929);
  const sect = `<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="${tw(mm[0])}" w:right="${tw(mm[1])}" w:bottom="${tw(mm[0])}" w:left="${tw(mm[1])}" w:header="851" w:footer="992" w:gutter="0"/></w:sectPr>`;
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';
  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${W}><w:body>${body.join('')}${sect}</w:body></w:document>`;
  const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  const comments = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:comments ${W}>${Object.values(byBlock).flat().map((c) =>
    `<w:comment w:id="${c.id}" w:author="批改" w:date="${now}" w:initials="批">${String(c.n.text).split('\n').map((line) =>
      `<w:p>${run(`<w:rPr><w:color w:val="${String(c.n.c || '#FF0000').replace('#', '').slice(0, 6)}"/></w:rPr>`, line)}</w:p>`).join('')}</w:comment>`).join('')}</w:comments>`;
  const defaultFont = WORD_FONT;
  const commentStyle = transcript ? '' : '<w:style w:type="character" w:styleId="CommentReference"><w:name w:val="annotation reference"/><w:rPr><w:sz w:val="16"/></w:rPr></w:style>';
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${defaultFont}" w:hAnsi="${defaultFont}" w:eastAsia="${defaultFont}" w:cs="${defaultFont}"/><w:sz w:val="24"/><w:szCs w:val="24"/><w:lang w:val="en-US" w:eastAsia="zh-CN"/></w:rPr></w:rPrDefault><w:pPrDefault/></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>${commentStyle}</w:styles>`;
  const imgTypes = [...usedExts].map((ext) => `<Default Extension="${ext}" ContentType="${IMAGE_MIME[ext] || 'image/png'}"/>`).join('');
  const commentType = transcript ? '' : '<Override PartName="/word/comments.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml"/>';
  const types = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${imgTypes}<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>${commentType}</Types>`;
  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`;
  const commentRel = transcript ? '' : '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments" Target="comments.xml"/>';
  const imgRels = mediaFiles.map((m) => `<Relationship Id="${m.relId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="${m.target}"/>`).join('');
  const docRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>${commentRel}${imgRels}</Relationships>`;
  return zip([
    ['[Content_Types].xml', types],
    ['_rels/.rels', rels],
    ['word/document.xml', document],
    ['word/styles.xml', styles],
    ...(transcript ? [] : [['word/comments.xml', comments]]),
    ['word/_rels/document.xml.rels', docRels],
    ...mediaFiles.map((m) => [m.zipPath, m.buffer]),
  ]);
}

module.exports = { buildDocx };
