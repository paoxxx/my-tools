/* 标准 .xmind 文件编解码 + AI 友好 Markdown 双向互转（零第三方依赖）
   生成的 .xmind 文件严格遵循 XMind 2020-2025（ZEN）标准 ZIP 结构：
   - content.json（完整主题树、结构方向、折叠状态、主题样式、联系线 + NotePro-Next 扩展元数据）
   - metadata.json
   - manifest.json
   读取时同时兼容现代 XMind (content.json) 与经典 XMind 8 (content.xml)。 */
const zlib = require('node:zlib');
const crypto = require('node:crypto');

const NOTEPRO_EXT_PROVIDER = 'com.laobob.notepro-next';
const CREATOR_NAME = 'NotePro-Next';
const CREATOR_VERSION = '2.50.0-next.0';

/* ---------- 轻量标准 ZIP 读写（支持 Store / Deflate 与 UTF-8 文件名） ---------- */
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    t[i] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

function dosDateTime(date = new Date()) {
  const d = date instanceof Date && Number.isFinite(date.getTime()) ? date : new Date();
  const year = Math.max(1980, Math.min(2107, d.getFullYear()));
  const dosDate = ((year - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  const dosTime = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
  return { dosTime, dosDate };
}

function zipEntries(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  const { dosTime, dosDate } = dosDateTime(new Date());

  for (const [rawName, rawData] of entries) {
    const nameBuf = Buffer.from(String(rawName), 'utf8');
    const plain = Buffer.isBuffer(rawData) ? rawData : Buffer.from(String(rawData), 'utf8');
    const crc = crc32(plain);
    const deflated = zlib.deflateRawSync(plain, { level: 6 });
    const useDeflate = deflated.length < plain.length;
    const method = useDeflate ? 8 : 0;
    const body = useDeflate ? deflated : plain;

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034B50, 0);
    localHeader.writeUInt16LE(20, 4); // version needed: 2.0
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(dosTime, 10);
    localHeader.writeUInt16LE(dosDate, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(body.length, 18);
    localHeader.writeUInt32LE(plain.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);
    localParts.push(localHeader, nameBuf, body);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014B50, 0);
    centralHeader.writeUInt16LE(20, 4); // version made by
    centralHeader.writeUInt16LE(20, 6); // version needed
    centralHeader.writeUInt16LE(0x0800, 8); // UTF-8 flag
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(dosTime, 12);
    centralHeader.writeUInt16LE(dosDate, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(body.length, 20);
    centralHeader.writeUInt32LE(plain.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);
    centralParts.push(centralHeader, nameBuf);

    offset += localHeader.length + nameBuf.length + body.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054B50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralBuf, eocd]);
}

function unzipEntries(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 22) throw new Error('无效的 ZIP / XMind 文件');
  // 从文件尾部查找 EOCD (0x06054b50)
  const minPos = Math.max(0, buf.length - 65557);
  let eocdPos = -1;
  for (let i = buf.length - 22; i >= minPos; i--) {
    if (buf.readUInt32LE(i) === 0x06054B50) {
      const commentLen = buf.readUInt16LE(i + 20);
      if (i + 22 + commentLen === buf.length) {
        eocdPos = i;
        break;
      }
    }
  }
  if (eocdPos < 0) throw new Error('未找到有效的 XMind 压缩目录');

  const totalEntries = buf.readUInt16LE(eocdPos + 10);
  const cdSize = buf.readUInt32LE(eocdPos + 12);
  const cdOffset = buf.readUInt32LE(eocdPos + 16);
  if (cdOffset + cdSize > buf.length) throw new Error('XMind 压缩目录已损坏');

  const map = new Map();
  let ptr = cdOffset;
  for (let i = 0; i < totalEntries; i++) {
    if (ptr + 46 > buf.length || buf.readUInt32LE(ptr) !== 0x02014B50) break;
    const method = buf.readUInt16LE(ptr + 10);
    const compSize = buf.readUInt32LE(ptr + 20);
    const nameLen = buf.readUInt16LE(ptr + 28);
    const extraLen = buf.readUInt16LE(ptr + 30);
    const commentLen = buf.readUInt16LE(ptr + 32);
    const localOff = buf.readUInt32LE(ptr + 42);
    const name = buf.toString('utf8', ptr + 46, ptr + 46 + nameLen);
    ptr += 46 + nameLen + extraLen + commentLen;

    if (name.endsWith('/')) continue;
    if (localOff + 30 > buf.length || buf.readUInt32LE(localOff) !== 0x04034B50) continue;
    const lNameLen = buf.readUInt16LE(localOff + 26);
    const lExtraLen = buf.readUInt16LE(localOff + 28);
    const dataStart = localOff + 30 + lNameLen + lExtraLen;
    const dataEnd = dataStart + compSize;
    if (dataEnd > buf.length) continue;
    const raw = buf.subarray(dataStart, dataEnd);
    let out;
    if (method === 0) out = Buffer.from(raw);
    else if (method === 8) out = zlib.inflateRawSync(raw);
    else continue;
    map.set(name, out);
  }
  return map;
}

/* ---------- 通用工具 ---------- */
function uid() {
  return Date.now().toString(36) + crypto.randomBytes(4).toString('hex');
}

function makeDefaultMindMap(rootTitle = '中心主题') {
  return {
    skin: 'vital',
    structure: 'right',
    alignSiblings: false,
    font: 'sans',
    relations: [],
    root: {
      id: uid(),
      text: String(rootTitle || '中心主题'),
      children: [1, 2, 3, 4].map((i) => ({ id: uid(), text: '分支主题 ' + i, children: [] })),
    },
  };
}

function countNodes(node) {
  if (!node) return 0;
  let n = 1;
  for (const c of node.children || []) n += countNodes(c);
  return n;
}

function normalizeNode(raw) {
  const id = raw && raw.id ? String(raw.id) : uid();
  const out = {
    id,
    text: raw && raw.text != null ? String(raw.text) : '',
    children: Array.isArray(raw && raw.children) ? raw.children.map(normalizeNode) : [],
  };
  if (raw && raw.collapsed) out.collapsed = true;
  if (raw && raw.bold != null) out.bold = !!raw.bold;
  if (raw && raw.bg) out.bg = String(raw.bg);
  if (raw && raw.color) out.color = String(raw.color);
  if (raw && (raw.side === 'left' || raw.side === 'right')) out.side = raw.side;
  if (raw && Number.isFinite(Number(raw.maxW)) && Number(raw.maxW) > 0) out.maxW = Math.round(Number(raw.maxW));
  return out;
}

function normalizeMindMap(mind) {
  if (!mind || !mind.root) return makeDefaultMindMap();
  const root = normalizeNode(mind.root);
  const validIds = new Set();
  const walk = (n) => { validIds.add(n.id); for (const c of n.children || []) walk(c); };
  walk(root);
  const relations = Array.isArray(mind.relations)
    ? mind.relations
        .filter((r) => r && r.fromId && r.toId && r.fromId !== r.toId && validIds.has(String(r.fromId)) && validIds.has(String(r.toId)))
        .map((r) => ({
          id: r.id ? String(r.id) : uid(),
          fromId: String(r.fromId),
          toId: String(r.toId),
          text: r.text == null ? '' : String(r.text),
          cp1: r.cp1 && Number.isFinite(Number(r.cp1.dx)) && Number.isFinite(Number(r.cp1.dy))
            ? { dx: Number(r.cp1.dx), dy: Number(r.cp1.dy) } : null,
          cp2: r.cp2 && Number.isFinite(Number(r.cp2.dx)) && Number.isFinite(Number(r.cp2.dy))
            ? { dx: Number(r.cp2.dx), dy: Number(r.cp2.dy) } : null,
          color: r.color ? String(r.color) : '',
        }))
    : [];
  const out = {
    skin: typeof mind.skin === 'string' && mind.skin ? mind.skin : 'vital',
    structure: mind.structure === 'balanced' ? 'balanced' : 'right',
    alignSiblings: !!mind.alignSiblings,
    font: typeof mind.font === 'string' && mind.font ? mind.font : 'sans',
    relations,
    root,
  };
  if (mind.view && Number.isFinite(Number(mind.view.x)) && Number.isFinite(Number(mind.view.y)) && Number.isFinite(Number(mind.view.z))) {
    out.view = {
      x: Math.round(Number(mind.view.x)),
      y: Math.round(Number(mind.view.y)),
      z: Math.round(Number(mind.view.z) * 1000) / 1000,
    };
  }
  return out;
}

/* ---------- 编码为官方兼容的标准 .xmind 二进制 Buffer ---------- */
function encodeXmindBuffer(mindDoc) {
  const docId = (mindDoc && mindDoc.id) ? String(mindDoc.id) : uid();
  const title = (mindDoc && mindDoc.title) ? String(mindDoc.title) : '思维导图';
  const created = Number(mindDoc && mindDoc.created) || Date.now();
  const modified = Number(mindDoc && mindDoc.modified) || Date.now();
  const mind = normalizeMindMap(mindDoc && mindDoc.mindMap);
  const sheetId = (mindDoc && mindDoc.sheetId) ? String(mindDoc.sheetId) : ('sheet-' + docId);

  const nodeMeta = {};
  const toTopic = (node, isRoot) => {
    const topic = {
      id: node.id,
      class: 'topic',
      title: node.text || '',
    };
    if (isRoot) {
      topic.structureClass = mind.structure === 'balanced'
        ? 'org.xmind.ui.map.unbalanced'
        : 'org.xmind.ui.logic.right';
    }
    if (node.collapsed) topic.branch = 'folded';
    if (Number.isFinite(node.maxW)) topic.customWidth = Math.round(node.maxW);

    const styleProps = {};
    if (node.bg) styleProps['svg:fill'] = node.bg;
    if (node.color) styleProps['fo:color'] = node.color;
    if (node.bold === true) styleProps['fo:font-weight'] = 'bold';
    else if (node.bold === false) styleProps['fo:font-weight'] = 'normal';
    if (Object.keys(styleProps).length) {
      topic.style = { id: 'st-' + node.id, type: 'topic', properties: styleProps };
    }

    const meta = {};
    if (node.side) meta.side = node.side;
    if (Number.isFinite(node.maxW)) meta.maxW = Math.round(node.maxW);
    if (node.bold != null) meta.bold = !!node.bold;
    if (node.bg) meta.bg = node.bg;
    if (node.color) meta.color = node.color;
    if (Object.keys(meta).length) nodeMeta[node.id] = meta;

    if (Array.isArray(node.children) && node.children.length) {
      topic.children = {
        attached: node.children.map((c) => toTopic(c, false)),
      };
    }
    return topic;
  };

  const relMeta = {};
  const relationships = (mind.relations || []).map((rel) => {
    const out = {
      id: rel.id,
      end1Id: rel.fromId,
      end2Id: rel.toId,
    };
    if (rel.text) out.title = rel.text;
    const cps = {};
    if (rel.cp1) cps['0'] = { x: rel.cp1.dx, y: rel.cp1.dy };
    if (rel.cp2) cps['1'] = { x: rel.cp2.dx, y: rel.cp2.dy };
    if (Object.keys(cps).length) out.controlPoints = cps;
    if (rel.color) {
      out.style = { id: 'rst-' + rel.id, type: 'relationship', properties: { 'line-color': rel.color } };
    }
    relMeta[rel.id] = {
      cp1: rel.cp1 || null,
      cp2: rel.cp2 || null,
      color: rel.color || '',
    };
    return out;
  });

  const sheet = {
    id: sheetId,
    class: 'sheet',
    title,
    rootTopic: toTopic(mind.root, true),
    topicPositioning: 'fixed',
    ...(relationships.length ? { relationships } : {}),
    extensions: [
      {
        provider: NOTEPRO_EXT_PROVIDER,
        content: {
          version: 1,
          id: docId,
          title,
          created,
          modified,
          skin: mind.skin,
          structure: mind.structure,
          alignSiblings: mind.alignSiblings,
          font: mind.font,
          view: mind.view || null,
          nodeMeta,
          relMeta,
        },
      },
    ],
  };

  const contentJson = JSON.stringify([sheet]);
  const metadataJson = JSON.stringify({
    dataStructureVersion: '2',
    creator: { name: CREATOR_NAME, version: CREATOR_VERSION },
    layoutEngineVersion: '3',
    activeSheetId: sheetId,
  });
  const manifestJson = JSON.stringify({
    'file-entries': {
      'content.json': {},
      'metadata.json': {},
    },
  });

  return zipEntries([
    ['content.json', contentJson],
    ['metadata.json', metadataJson],
    ['manifest.json', manifestJson],
  ]);
}

/* ---------- 解析现代 XMind (content.json) ---------- */
function structureFromClass(structureClass, fallback) {
  const s = String(structureClass || '').toLowerCase();
  if (s.includes('map') || s.includes('clockwise') || s.includes('balanced')) return 'balanced';
  if (s.includes('logic') || s.includes('tree') || s.includes('org')) return 'right';
  return fallback === 'balanced' ? 'balanced' : 'right';
}

function decodeContentJson(entries, fallbackTitle) {
  const raw = entries.get('content.json');
  if (!raw) return null;
  const parsed = JSON.parse(raw.toString('utf8'));
  const sheets = Array.isArray(parsed) ? parsed : (parsed ? [parsed] : []);
  if (!sheets.length) throw new Error('XMind content.json 中没有画布');

  let activeSheetId = '';
  const metaBuf = entries.get('metadata.json');
  if (metaBuf) {
    try {
      const m = JSON.parse(metaBuf.toString('utf8'));
      if (m && m.activeSheetId) activeSheetId = String(m.activeSheetId);
    } catch { /* 忽略 */ }
  }
  const sheet = (activeSheetId && sheets.find((s) => s && s.id === activeSheetId)) || sheets[0];
  if (!sheet || !sheet.rootTopic) throw new Error('XMind 文件缺少中心主题');

  const extEntry = Array.isArray(sheet.extensions)
    ? sheet.extensions.find((e) => e && e.provider === NOTEPRO_EXT_PROVIDER && e.content)
    : null;
  const ext = (extEntry && extEntry.content) || {};
  const nodeMeta = (ext && ext.nodeMeta) || {};
  const relMeta = (ext && ext.relMeta) || {};

  const fromTopic = (topic) => {
    const id = topic && topic.id ? String(topic.id) : uid();
    const meta = nodeMeta[id] || {};
    const props = (topic && topic.style && topic.style.properties) || {};
    const out = {
      id,
      text: topic && topic.title != null ? String(topic.title) : '',
      children: [],
    };
    if (topic && topic.branch === 'folded') out.collapsed = true;
    // 样式优先读官方 XMind 原生字段（保障在官方 XMind 里修改后同步生效），缺省回退扩展字段
    const fill = props['svg:fill'];
    if (fill && fill !== 'none') out.bg = String(fill);
    else if (meta.bg) out.bg = String(meta.bg);

    const fg = props['fo:color'];
    if (fg) out.color = String(fg);
    else if (meta.color) out.color = String(meta.color);

    const fw = props['fo:font-weight'];
    if (fw === 'bold' || Number(fw) >= 600) out.bold = true;
    else if (fw === 'normal' || Number(fw) === 400) out.bold = false;
    else if (meta.bold != null) out.bold = !!meta.bold;

    if (Number.isFinite(Number(topic && topic.customWidth)) && Number(topic.customWidth) > 0) {
      out.maxW = Math.round(Number(topic.customWidth));
    } else if (Number.isFinite(Number(meta.maxW)) && Number(meta.maxW) > 0) {
      out.maxW = Math.round(Number(meta.maxW));
    }
    if (meta.side === 'left' || meta.side === 'right') out.side = meta.side;

    const attached = topic && topic.children && Array.isArray(topic.children.attached) ? topic.children.attached : [];
    const detached = topic && topic.children && Array.isArray(topic.children.detached) ? topic.children.detached : [];
    const summary = topic && topic.children && Array.isArray(topic.children.summary) ? topic.children.summary : [];
    out.children = [...attached, ...detached, ...summary].map(fromTopic);
    return out;
  };

  const root = fromTopic(sheet.rootTopic);
  const structure = structureFromClass(sheet.rootTopic.structureClass, ext.structure);
  const relations = Array.isArray(sheet.relationships)
    ? sheet.relationships.map((r) => {
        const rid = r && r.id ? String(r.id) : uid();
        const rm = relMeta[rid] || {};
        const cps = (r && r.controlPoints) || {};
        const cp1 = cps['0'] && Number.isFinite(Number(cps['0'].x)) && Number.isFinite(Number(cps['0'].y))
          ? { dx: Number(cps['0'].x), dy: Number(cps['0'].y) }
          : (rm.cp1 || null);
        const cp2 = cps['1'] && Number.isFinite(Number(cps['1'].x)) && Number.isFinite(Number(cps['1'].y))
          ? { dx: Number(cps['1'].x), dy: Number(cps['1'].y) }
          : (rm.cp2 || null);
        const lineColor = (r && r.style && r.style.properties && r.style.properties['line-color']) || rm.color || '';
        return {
          id: rid,
          fromId: r && r.end1Id ? String(r.end1Id) : '',
          toId: r && r.end2Id ? String(r.end2Id) : '',
          text: r && r.title != null ? String(r.title) : '',
          cp1,
          cp2,
          color: lineColor ? String(lineColor) : '',
        };
      })
    : [];

  const mindMap = normalizeMindMap({
    skin: ext.skin || 'vital',
    structure,
    alignSiblings: !!ext.alignSiblings,
    font: ext.font || 'sans',
    view: ext.view || undefined,
    relations,
    root,
  });

  return {
    id: ext.id ? String(ext.id) : '',
    sheetId: sheet.id ? String(sheet.id) : '',
    title: fallbackTitle || sheet.title || root.text || '思维导图',
    created: Number(ext.created) || 0,
    modified: Number(ext.modified) || 0,
    mindMap,
  };
}

/* ---------- 解析经典 XMind 8 (content.xml) ---------- */
function xmlUnescape(str) {
  return String(str || '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&amp;/g, '&');
}

function parseXmlNode(xml) {
  const root = { tag: '#root', attrs: {}, children: [], text: '' };
  const stack = [root];
  const tokenRe = /<!\[CDATA\[([\s\S]*?)\]\]>|<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<(\/?)([A-Za-z0-9_:-]+)([^>]*?)(\/?)>|([^<]+)/g;
  let m;
  while ((m = tokenRe.exec(xml))) {
    if (m[1] != null) {
      stack[stack.length - 1].text += m[1];
      continue;
    }
    if (m[6] != null) {
      stack[stack.length - 1].text += xmlUnescape(m[6]);
      continue;
    }
    if (!m[3]) continue;
    const isClose = m[2] === '/';
    const tag = m[3];
    const attrStr = m[4] || '';
    const selfClose = m[5] === '/';
    if (isClose) {
      for (let i = stack.length - 1; i > 0; i--) {
        if (stack[i].tag === tag) { stack.length = i; break; }
      }
      continue;
    }
    const attrs = {};
    const attrRe = /([A-Za-z0-9_:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    let am;
    while ((am = attrRe.exec(attrStr))) {
      attrs[am[1]] = xmlUnescape(am[2] != null ? am[2] : am[3]);
    }
    const el = { tag, attrs, children: [], text: '' };
    stack[stack.length - 1].children.push(el);
    if (!selfClose) stack.push(el);
  }
  return root;
}

function decodeContentXml(entries, fallbackTitle) {
  const raw = entries.get('content.xml');
  if (!raw) return null;
  const doc = parseXmlNode(raw.toString('utf8'));
  const findFirst = (node, tag) => {
    for (const c of node.children) {
      if (c.tag === tag) return c;
      const found = findFirst(c, tag);
      if (found) return found;
    }
    return null;
  };
  const sheet = findFirst(doc, 'sheet');
  if (!sheet) throw new Error('XMind 8 content.xml 缺少 sheet');
  const rootTopicEl = sheet.children.find((c) => c.tag === 'topic');
  if (!rootTopicEl) throw new Error('XMind 8 content.xml 缺少中心主题');

  const fromXmlTopic = (el) => {
    const titleEl = el.children.find((c) => c.tag === 'title');
    const out = {
      id: el.attrs.id || uid(),
      text: titleEl ? titleEl.text.trim() : '',
      children: [],
    };
    if (el.attrs.branch === 'folded') out.collapsed = true;
    const childrenWrap = el.children.find((c) => c.tag === 'children');
    if (childrenWrap) {
      for (const topicsEl of childrenWrap.children) {
        if (topicsEl.tag !== 'topics') continue;
        for (const sub of topicsEl.children) {
          if (sub.tag === 'topic') out.children.push(fromXmlTopic(sub));
        }
      }
    }
    return out;
  };

  const root = fromXmlTopic(rootTopicEl);
  const relations = [];
  const relsWrap = sheet.children.find((c) => c.tag === 'relationships');
  if (relsWrap) {
    for (const relEl of relsWrap.children) {
      if (relEl.tag !== 'relationship') continue;
      const tEl = relEl.children.find((c) => c.tag === 'title');
      relations.push({
        id: relEl.attrs.id || uid(),
        fromId: relEl.attrs.end1 || '',
        toId: relEl.attrs.end2 || '',
        text: tEl ? tEl.text.trim() : '',
        cp1: null,
        cp2: null,
        color: '',
      });
    }
  }
  const sheetTitleEl = sheet.children.find((c) => c.tag === 'title');
  const mindMap = normalizeMindMap({
    skin: 'vital',
    structure: structureFromClass(rootTopicEl.attrs['structure-class'], 'right'),
    alignSiblings: false,
    font: 'sans',
    relations,
    root,
  });
  return {
    id: '',
    sheetId: sheet.attrs.id || '',
    title: fallbackTitle || (sheetTitleEl && sheetTitleEl.text.trim()) || root.text || '思维导图',
    created: 0,
    modified: 0,
    mindMap,
  };
}

function decodeXmindBuffer(buf, fallbackTitle = '') {
  const entries = unzipEntries(buf);
  if (entries.has('content.json')) return decodeContentJson(entries, fallbackTitle);
  if (entries.has('content.xml')) return decodeContentXml(entries, fallbackTitle);
  throw new Error('不支持的 XMind 文件格式（缺少 content.json / content.xml）');
}

/* ---------- AI 友好 Markdown 双向互转 ---------- */
function escapeMdLabel(text) {
  return String(text == null ? '' : text)
    .replace(/\r\n?/g, '\n')
    .replace(/\n/g, '<br>')
    .trim();
}

function mindToMarkdown(mindMap) {
  const mind = normalizeMindMap(mindMap);
  const lines = [];
  const idToText = new Map();

  const visit = (node, depth) => {
    const label = escapeMdLabel(node.text) || '未命名主题';
    idToText.set(node.id, label.replace(/<br>/g, ' '));
    if (depth === 0) {
      lines.push('# ' + label);
    } else if (depth === 1) {
      lines.push('');
      lines.push('## ' + label);
    } else {
      lines.push('  '.repeat(depth - 2) + '- ' + label);
    }
    for (const child of node.children || []) visit(child, depth + 1);
  };
  visit(mind.root, 0);

  if (mind.relations && mind.relations.length) {
    lines.push('');
    lines.push('## 主题联系');
    for (const rel of mind.relations) {
      const a = idToText.get(rel.fromId);
      const b = idToText.get(rel.toId);
      if (!a || !b) continue;
      const note = escapeMdLabel(rel.text);
      lines.push(note ? `- ${a} -> ${b}：${note}` : `- ${a} -> ${b}`);
    }
  }
  return lines.join('\n').trimEnd() + '\n';
}

function parseOutlineTokens(input) {
  let lines = String(input || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/\t/g, '  ').split('\n').filter((l) => l.trim());
  if (!lines.length) return null;

  const fence = lines[0].trim().match(/^(`{3,}|~{3,})\s*([\w-]*)\s*$/);
  const lang = fence?.[2]?.toLowerCase() || '';
  if (fence && lines.at(-1).trim() === fence[1] && ['', 'md', 'markdown', 'markmap', 'mermaid', 'mindmap'].includes(lang)) {
    lines = lines.slice(1, -1);
  }
  if (lines[0]?.trim() === '---') {
    const end = lines.findIndex((l, i) => i > 0 && l.trim() === '---');
    if (end > 0 && lines.slice(1, end).some((l) => /^\s*[\w-]+\s*:/.test(l))) lines = lines.slice(end + 1);
  }
  const directive = /^(?:mermaid\s+)?mindmap\s*$/i.test(lines[0]?.trim() || '');
  const mermaid = directive || lang === 'mindmap';
  if (directive) lines.shift();
  if (mermaid) lines = lines.filter((l) => !/^\s*(?:%%|::)/.test(l));

  // 分离末尾的「## 主题联系」区块（由 mindToMarkdown 导出，用于无损还原联系线）
  const relRawLines = [];
  if (!mermaid) {
    const relHeadingIdx = lines.findIndex((l) => /^##\s+主题联系\s*$/.test(l.trim()));
    if (relHeadingIdx > 0) {
      const rest = lines.slice(relHeadingIdx + 1);
      const allRelLike = rest.length > 0 && rest.every((l) => /^\s*[-+*]\s+.+?\s*->\s*.+$/.test(l));
      if (allRelLike) {
        relRawLines.push(...rest);
        lines = lines.slice(0, relHeadingIdx);
      }
    }
  }

  const tokens = [];
  for (const raw of lines) {
    const indent = raw.search(/\S/);
    let text = raw.trim();
    let type = 'text';
    let rank = 7 + indent;
    if (mermaid) {
      text = text.replace(/\s*:::[\w-]+.*$/, '').trim();
      const shape = text.match(/^(?:[\w-]+)?(\(\(|\(\[|\(|\[|\{\{|\)\)|\))([\s\S]+?)(\)\)|\]\)|\)|\]|\}\}|\(\(|\()$/);
      if (shape) text = shape[2].trim();
      text = text.replace(/^"([\s\S]*)"$/, '$1');
    } else {
      const head = text.match(/^(#{1,6})\s+(.+)$/);
      const bullet = text.match(/^(?:(?:[-+*]|\d+[.)])\s+|(?:[•◦▪]|\d+[、）])\s*)(.+)$/);
      if (head) {
        type = 'head';
        rank = head[1].length;
        text = head[2].replace(/\s+#+$/, '');
      } else if (bullet) {
        type = 'item';
        text = bullet[1].replace(/^\[[ xX]\]\s+/, '');
      } else if (/^(?:---+|___+|\*\*\*+)$/.test(text)) {
        continue;
      }
    }
    text = text
      .replace(/!?\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/(\*\*|__|~~|`)(.+?)\1/g, '$2')
      .replace(/^([*_])(.+)\1$/, '$2')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/\\([\\*_`~\[\]<>])/g, '$1')
      .trim();
    if (text) tokens.push({ text, rank, type, indent });
  }
  if (!tokens.length) return null;

  if (!mermaid && tokens[0].type === 'text' && tokens.length > 1 &&
    (tokens[1].type === 'item' || (tokens[1].type === 'head' && tokens[1].rank > 1))) {
    tokens[0].rank = 0;
  }

  const root = { id: uid(), text: '中心主题', children: [] };
  const stack = [{ node: root, rank: -1 }];
  for (const { text, rank } of tokens) {
    while (stack.at(-1).rank >= rank) stack.pop();
    const node = { id: uid(), text, children: [] };
    stack.at(-1).node.children.push(node);
    stack.push({ node, rank });
  }
  const tree = root.children.length === 1 ? root.children[0] : root;
  return { tree, relRawLines };
}

function markdownToMindMap(mdText, fallbackTitle = '中心主题') {
  const parsed = parseOutlineTokens(mdText);
  if (!parsed || !parsed.tree) {
    return makeDefaultMindMap(fallbackTitle || '中心主题');
  }
  const root = parsed.tree;
  if (root.text === '中心主题' && fallbackTitle) root.text = String(fallbackTitle);

  const textToId = new Map();
  const walk = (n) => {
    const key = String(n.text || '').replace(/\n/g, ' ').trim();
    if (key && !textToId.has(key)) textToId.set(key, n.id);
    for (const c of n.children || []) walk(c);
  };
  walk(root);

  const relations = [];
  for (const rawLine of parsed.relRawLines || []) {
    const m = rawLine.trim().match(/^[-+*]\s+(.+?)\s*->\s*(.+)$/);
    if (!m) continue;
    const left = m[1].trim();
    let right = m[2].trim();
    let label = '';
    const sep = right.match(/^(.+?)[：:]\s*(.+)$/);
    if (sep && textToId.has(sep[1].trim())) {
      right = sep[1].trim();
      label = sep[2].trim();
    }
    const fromId = textToId.get(left);
    const toId = textToId.get(right);
    if (fromId && toId && fromId !== toId) {
      relations.push({ id: uid(), fromId, toId, text: label, cp1: null, cp2: null, color: '' });
    }
  }

  return normalizeMindMap({
    skin: 'vital',
    structure: 'right',
    alignSiblings: false,
    font: 'sans',
    relations,
    root,
  });
}

module.exports = {
  NOTEPRO_EXT_PROVIDER,
  zipEntries,
  unzipEntries,
  uid,
  makeDefaultMindMap,
  countNodes,
  normalizeMindMap,
  encodeXmindBuffer,
  decodeXmindBuffer,
  mindToMarkdown,
  markdownToMindMap,
};
