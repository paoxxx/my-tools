/* 导出：把文档按页排好（不带锁头、页码、字数这些界面元素） */
(function () {
  const C = window.Core;
  const { PAGE } = C;

  // 水印：角标（右下角一行字）或平铺（斜着铺满整页，很淡）
  function addWatermark(page, wm, pageH, pageW) {
    if (!wm || !wm.on || !wm.text) return;
    const box = document.createElement('div');
    box.className = 'wm ' + (wm.style === 'tile' ? 'tile' : 'corner');
    if (wm.style === 'tile') {
      // 按坐标逐个摆放，保证整页（包括四个角）都铺满
      const W = pageW || PAGE.w, H = pageH, sx = 230, sy = 120;
      let row = 0;
      for (let y = -40; y < H + 60; y += sy, row++) {
        for (let x = -160 + (row % 2) * (sx / 2); x < W + 60; x += sx) {
          const t = document.createElement('span');
          t.textContent = wm.text;
          t.style.left = x + 'px';
          t.style.top = y + 'px';
          box.appendChild(t);
        }
      }
    } else box.textContent = wm.text;
    page.appendChild(box);
  }
  async function renderMindForExport(doc, opts) {
    const mind = doc && doc.mindMap;
    if (!mind || !mind.root) throw new Error('当前笔记没有思维导图');
    if (window.api && window.api.fontList) C.setCustomFonts(await window.api.fontList(), (id) => window.api.fontData(id));
    await C.ensureFont(C.mindFont(mind), 16, JSON.stringify(mind.root));
    const root = document.getElementById('root');
    root.innerHTML = '';
    const m = C.layoutFullMind(mind);
    let minX = 0, minY = 0, maxX = m.w, maxY = m.h;
    if (Array.isArray(mind.relations) && mind.relations.length && C.computeRelationGeometry) {
      const boxMap = new Map(m.boxes.map((b) => [b.id, b]));
      for (const rel of mind.relations) {
        const geo = C.computeRelationGeometry(rel, boxMap);
        if (!geo) continue;
        for (const pt of [geo.p0, geo.p3, geo.c1, geo.c2, geo.mid]) {
          minX = Math.min(minX, pt.x - 24);
          minY = Math.min(minY, pt.y - 24);
          maxX = Math.max(maxX, pt.x + 24);
          maxY = Math.max(maxY, pt.y + 24);
        }
      }
    }
    const padX = 56, padY = 56;
    const offX = padX - Math.min(0, minX);
    const offY = padY - Math.min(0, minY);
    const pageW = Math.max(420, Math.ceil(maxX - Math.min(0, minX) + padX * 2));
    const pageH = Math.max(420, Math.ceil(maxY - Math.min(0, minY) + padY * 2));
    const wMm = (pageW / C.MM).toFixed(2);
    const hMm = (pageH / C.MM).toFixed(2);
    let st = document.getElementById('pagesize');
    if (!st) { st = document.createElement('style'); st.id = 'pagesize'; document.head.appendChild(st); }
    st.textContent = `@page { size: ${wMm}mm ${hMm}mm; margin: 0; }`;
    const page = document.createElement('div');
    page.className = 'mind-page';
    page.style.width = pageW + 'px';
    page.style.height = pageH + 'px';
    const holder = document.createElement('div');
    holder.style.cssText = `position:absolute;left:${offX}px;top:${offY}px;`;
    C.renderFullMind(mind, holder, { layout: m, exportMode: true });
    page.appendChild(holder);
    addWatermark(page, opts.wm, pageH, pageW);
    root.appendChild(page);
    if (document.fonts && document.fonts.ready) await document.fonts.ready;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    return { pages: 1, width: pageW, height: pageH };
  }
  async function renderForExport(doc, assets, opts) {
    doc = JSON.parse(JSON.stringify(doc));
    assets = assets || {};
    opts = opts || {};
    if (opts.kind === 'mind-pdf') return renderMindForExport(doc, opts);
    C.setMargin(doc.margin || 'normal');
    // 页面比例：A4 或 3:4（宽度不变，高度 280mm）
    C.PAGE.h = (opts.ratio === '34' ? 280 : 297) * C.MM;
    C.PAGE.ch = C.PAGE.h - 2 * C.PAGE.my;
    let st = document.getElementById('pagesize');
    if (!st) { st = document.createElement('style'); st.id = 'pagesize'; document.head.appendChild(st); }
    const hmm = opts.ratio === '34' ? 280 : 297;
    st.textContent = `@page { size: 210mm ${hmm}mm; margin: 0; } .page { height: ${hmm}mm !important; }`;
    if (window.api && window.api.fontList) C.setCustomFonts(await window.api.fontList(), (id) => window.api.fontData(id));
    doc.images = doc.images || [];
    const root = document.getElementById('root');
    root.innerHTML = '';
    // 没锁定的文字块按锁定后的样子临时排版
    for (const n of doc.notes || []) await C.ensureFont(n.f || 'qingsong', n.s, n.text);
    for (const it of doc.items) {
      if (it.type === 'mind') { await C.ensureFont(C.mindFont(it), 16, JSON.stringify(it.root)); continue; }
      await C.ensureFont(it.font, it.size, it.text);
      for (const f of new Set((it.runs || []).map(r => r.f).filter(Boolean))) await C.ensureFont(f,it.size,it.text);
      if (!it.locked) C.lockBlockData(it);
    }
    const layout = C.computeLayout(doc, {});
    C.repairAnchors(doc, layout);
    const n = C.pagesNeeded(doc, layout);
    const strokes = doc.strokes.map((s) => {
      const ay = C.strokeAnchorY(layout, s);
      let y0 = Infinity, y1 = -Infinity;
      for (const p of s.pts) { y0 = Math.min(y0, p[1] + ay); y1 = Math.max(y1, p[1] + ay); }
      return { s, ay, y0: y0 - s.w, y1: y1 + s.w, d: C.strokePathD(s, s.pts) };
    });
    for (let p = 0; p < n; p++) {
      const page = document.createElement('div');
      page.className = 'page';
      for (const it of doc.items) {
        const li = layout.items[it.id];
        if (it.type === 'mind') {
          if (li.top > (p + 1) * PAGE.h || li.bottom < p * PAGE.h) continue;
          C.renderMind(it, li, page, li.top - p * PAGE.h);
          continue;
        }
        const host = document.createElement('div');
        host.className = 'lblock';
        C.renderLockedBlock(it, li, host, { offsetY: -p * PAGE.h, page: p });
        page.appendChild(host);
      }
      const top = p * PAGE.h;
      for (const im of doc.images) {
        im._top = C.imageTop(layout, im);
        if (im._top + im.h < top || im._top > top + PAGE.h) continue;
        C.renderImage(im, assets[im.ref], page, -top);
      }
      const svg = document.createElementNS(C.SVGNS, 'svg');
      svg.setAttribute('width', PAGE.w);
      svg.setAttribute('height', PAGE.h);
      svg.setAttribute('viewBox', `0 ${top} ${PAGE.w} ${PAGE.h}`);
      for (const o of strokes) {
        if (o.y1 < top || o.y0 > top + PAGE.h) continue;
        const e = C.makeStrokeEl(o.s, o.d);
        e.setAttribute('transform', `translate(0 ${o.ay})`);
        svg.appendChild(e);
      }
      page.appendChild(svg);
      for (const n of doc.notes || []) {
        const nt = C.noteTop(layout, n);
        if (nt > top + PAGE.h || nt + n.s * 1.3 * (String(n.text).split('\n').length) < top) continue;
        C.renderNote(n, page, nt - top);
      }
      addWatermark(page, opts.wm, PAGE.h);
      root.appendChild(page);
    }
    await Promise.all(Array.from(root.querySelectorAll('img')).map((i) => i.complete ? 0 : new Promise((r) => { i.onload = i.onerror = r; })));
    if (document.fonts && document.fonts.ready) await document.fonts.ready;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    return { pages: n };
  }

  // 导出图片时一页一页地显示，主进程逐页截图
  window.showPage = (i, zoom) => {
    document.body.classList.add('shot');
    document.body.style.zoom = zoom || 1;
    document.querySelectorAll('.page').forEach((p, k) => { p.style.display = k === i ? '' : 'none'; });
    window.scrollTo(0, 0);
    return new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true))));
  };
  window.renderForExport = renderForExport;
  if (window.api && window.api.onExportDoc) {
    window.api.onExportDoc(async (doc, assets, opts) => {
      const info = await renderForExport(doc, assets, opts);
      window.api.exportReady(info);
    });
  }
})();
