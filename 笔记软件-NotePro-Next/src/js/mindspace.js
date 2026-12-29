/* 独立全屏类 XMind 思维导图空间
   支持：向右逻辑图 + 左右思维导图、蓝黑经典默认皮肤、自动折行、
   Tab/Enter/Shift+Enter/Cmd+Enter/Space/F2/Delete/方向键/Alt+上下排序/Cmd+/折叠、
   双指滑动滚动、双指捏合缩放、三指或空白处左键框选、节点拖拽重排与换父节点、
   Markdown 提纲与子树剪贴板互转。 */
(function () {
  const C = window.Core;
  const $ = (s) => document.querySelector(s);

  let host = null;
  let active = false;
  let selIds = new Set();
  let primaryId = null;
  let editing = null; // { nid, before, armed, fresh }
  let spaceDown = false;
  let curLayout = null;
  let lastRootPos = null;
  let view = { x: 0, y: 0, z: 1 };
  let settledZ = 1;
  let zoomSettleTimer = 0;
  let viewInitedForDoc = null;
  let internalClip = null; // { nodes: [...] }
  let dragState = null;
  let hoverFoldNid = null;
  let selRelId = null;
  let relConnect = null; // { fromId: string | null }
  let relEditing = null; // { relId, el, before }

  const rootEl = () => $('#mindspace');
  const vpEl = () => $('#ms-viewport');
  const canvasEl = () => $('#ms-canvas');
  const marqueeEl = () => $('#ms-marquee');
  const ghostEl = () => $('#ms-drag-ghost');

  function getDoc() { return host ? host.getDoc() : null; }
  function ensureMind(doc) {
    if (!doc) return null;
    if (!doc.mindMap || !doc.mindMap.root) doc.mindMap = C.newFullMind();
    if (!Array.isArray(doc.mindMap.relations)) doc.mindMap.relations = [];
    return doc.mindMap;
  }
  function pruneOrphanRelations(mind) {
    if (!mind || !Array.isArray(mind.relations) || !mind.relations.length) return;
    mind.relations = mind.relations.filter((rel) => rel && rel.fromId && rel.toId && rel.fromId !== rel.toId
      && findNode(mind.root, rel.fromId) && findNode(mind.root, rel.toId));
    if (selRelId && !mind.relations.some((r) => r.id === selRelId)) selRelId = null;
  }
  function clearRelPreview() {
    canvasEl()?.querySelectorAll('.fm-rel-preview-svg').forEach((el) => el.remove());
  }
  function drawRelPreview(clientX, clientY) {
    clearRelPreview();
    if (!relConnect || !relConnect.fromId || !curLayout) return;
    const stage = canvasEl()?.querySelector('.fm-stage');
    const a = curLayout.boxes.find((b) => b.id === relConnect.fromId);
    if (!stage || !a) return;
    const pt = screenToStage(clientX, clientY);
    const acx = a.x + a.w / 2, acy = a.y + a.h / 2;
    const dx = pt.x - acx, dy = pt.y - acy;
    const dist = Math.max(1, Math.hypot(dx, dy));
    const hw = a.w / 2 + 2, hh = a.h / 2 + 2;
    const t = Math.min(Math.abs(dx) > 0.001 ? hw / Math.abs(dx) : Infinity, Math.abs(dy) > 0.001 ? hh / Math.abs(dy) : Infinity);
    const p0x = C.r2(acx + dx * t), p0y = C.r2(acy + dy * t);
    const ux = dx / dist, uy = dy / dist;
    const arc = Math.max(24, Math.min(80, dist * 0.25));
    const c1x = C.r2(p0x + ux * dist * 0.35 - uy * arc), c1y = C.r2(p0y + uy * dist * 0.35 + ux * arc);
    const c2x = C.r2(pt.x - ux * dist * 0.35 - uy * arc), c2y = C.r2(pt.y - uy * dist * 0.35 + ux * arc);
    const d = `M${p0x},${p0y} C${c1x},${c1y} ${c2x},${c2y} ${C.r2(pt.x)},${C.r2(pt.y)}`;

    const svg = document.createElementNS(C.SVGNS, 'svg');
    svg.setAttribute('class', 'fm-rel-preview-svg');
    svg.setAttribute('width', Math.max(1, curLayout.w));
    svg.setAttribute('height', Math.max(1, curLayout.h));
    svg.style.cssText = 'position:absolute;left:0;top:0;overflow:visible;pointer-events:none;z-index:14';
    const path = document.createElementNS(C.SVGNS, 'path');
    path.setAttribute('d', d);
    path.setAttribute('fill', 'none');
    path.setAttribute('stroke', '#4CA6FF');
    path.setAttribute('stroke-width', '2.2');
    path.setAttribute('stroke-dasharray', '6 4');
    path.setAttribute('stroke-linecap', 'round');
    svg.appendChild(path);
    const dot = document.createElementNS(C.SVGNS, 'circle');
    dot.setAttribute('cx', p0x); dot.setAttribute('cy', p0y); dot.setAttribute('r', '4.5');
    dot.setAttribute('fill', '#4CA6FF'); dot.setAttribute('stroke', '#FFFFFF'); dot.setAttribute('stroke-width', '2');
    svg.appendChild(dot);
    stage.appendChild(svg);
  }
  function cancelRelationMode() {
    if (!relConnect) return false;
    relConnect = null;
    clearRelPreview();
    rootEl()?.classList.remove('rel-connecting');
    canvasEl()?.querySelectorAll('.fmn.rel-source').forEach((el) => el.classList.remove('rel-source'));
    notifyHost();
    return true;
  }
  function toggleRelationMode(force) {
    if (!active) return false;
    const wantOn = typeof force === 'boolean' ? force : !relConnect;
    if (!wantOn) return cancelRelationMode();
    if (editing) finishEdit();
    if (relEditing) finishRelTextEdit(true);
    selRelId = null;
    const fromId = primaryId || (selIds.size === 1 ? [...selIds][0] : null);
    relConnect = { fromId: fromId || null };
    rootEl()?.classList.add('rel-connecting');
    render();
    if (fromId) {
      canvasEl()?.querySelector(`.fmn[data-nid="${fromId}"]`)?.classList.add('rel-source');
      host?.toast?.('请点击目标主题建立联系（Esc 取消）', 1800);
    } else {
      host?.toast?.('请依次点击起点和终点主题建立联系（Esc 取消）', 2000);
    }
    notifyHost();
    return true;
  }
  function createRelation(fromId, toId) {
    const doc = getDoc();
    if (!doc || !fromId || !toId || fromId === toId) return null;
    const mind = ensureMind(doc);
    const before = host ? host.snap() : '';
    const rel = { id: C.uid(), fromId, toId, text: '', cp1: null, cp2: null, color: '' };
    mind.relations.push(rel);
    relConnect = null;
    clearRelPreview();
    rootEl()?.classList.remove('rel-connecting');
    selIds.clear();
    primaryId = null;
    selRelId = rel.id;
    render();
    if (host) host.commit(before);
    notifyHost();
    return rel;
  }
  function deleteRelation(relId) {
    const doc = getDoc();
    const mind = doc && doc.mindMap;
    if (!mind || !Array.isArray(mind.relations) || !relId) return false;
    const idx = mind.relations.findIndex((r) => r.id === relId);
    if (idx < 0) return false;
    if (relEditing && relEditing.relId === relId) finishRelTextEdit(false);
    const before = host ? host.snap() : '';
    mind.relations.splice(idx, 1);
    if (selRelId === relId) selRelId = null;
    render();
    if (host) host.commit(before);
    notifyHost();
    return true;
  }
  function updateRelSvgLive(rel, boxMap) {
    const cv = canvasEl();
    if (!cv || !rel || !boxMap) return null;
    const geo = C.computeRelationGeometry(rel, boxMap);
    if (!geo) return null;
    const g = cv.querySelector(`.fm-rel-group[data-rel-id="${rel.id}"]`);
    if (g) {
      g.querySelector('.fm-rel-halo')?.setAttribute('d', geo.d);
      g.querySelector('.fm-rel-hit')?.setAttribute('d', geo.d);
      g.querySelector('.fm-rel-line')?.setAttribute('d', geo.d);
      g.querySelector('.fm-rel-arrow')?.setAttribute('d', geo.arrowD);
      const t1 = g.querySelector('.fm-rel-tan1');
      if (t1) { t1.setAttribute('x1', geo.p0.x); t1.setAttribute('y1', geo.p0.y); t1.setAttribute('x2', geo.c1.x); t1.setAttribute('y2', geo.c1.y); }
      const t2 = g.querySelector('.fm-rel-tan2');
      if (t2) { t2.setAttribute('x1', geo.p3.x); t2.setAttribute('y1', geo.p3.y); t2.setAttribute('x2', geo.c2.x); t2.setAttribute('y2', geo.c2.y); }
      const e1 = g.querySelector('.fm-rel-end1');
      if (e1) { e1.setAttribute('cx', geo.p0.x); e1.setAttribute('cy', geo.p0.y); }
      const e2 = g.querySelector('.fm-rel-end2');
      if (e2) { e2.setAttribute('cx', geo.p3.x); e2.setAttribute('cy', geo.p3.y); }
      const cp1 = g.querySelector('.fm-rel-cp1');
      if (cp1) { cp1.setAttribute('x', C.r2(geo.c1.x - 5)); cp1.setAttribute('y', C.r2(geo.c1.y - 5)); }
      const cp2 = g.querySelector('.fm-rel-cp2');
      if (cp2) { cp2.setAttribute('x', C.r2(geo.c2.x - 5)); cp2.setAttribute('y', C.r2(geo.c2.y - 5)); }
    }
    const lb = cv.querySelector(`.fm-rel-label[data-rel-id="${rel.id}"]`);
    if (lb) {
      lb.style.left = geo.mid.x + 'px';
      lb.style.top = geo.mid.y + 'px';
    }
    return geo;
  }
  function finishRelTextEdit(save = true) {
    if (!relEditing) return;
    const ed = relEditing;
    relEditing = null;
    const val = ed.el ? ed.el.value.trim() : '';
    if (ed.el) ed.el.remove();
    const doc = getDoc();
    const rel = doc?.mindMap?.relations?.find((r) => r.id === ed.relId);
    if (save && rel) {
      rel.text = val;
      if (host && host.snap() !== ed.before) host.commit(ed.before);
    }
    render();
    rootEl()?.focus({ preventScroll: true });
  }
  function startRelTextEdit(relId) {
    const doc = getDoc();
    const rel = doc?.mindMap?.relations?.find((r) => r.id === relId);
    const stage = canvasEl()?.querySelector('.fm-stage');
    if (!rel || !stage || !curLayout) return;
    if (editing) finishEdit();
    if (relEditing) finishRelTextEdit(true);
    selIds.clear();
    primaryId = null;
    selRelId = relId;
    render();
    const boxMap = new Map(curLayout.boxes.map((b) => [b.id, b]));
    const geo = C.computeRelationGeometry(rel, boxMap);
    if (!geo) return;
    const stg = canvasEl()?.querySelector('.fm-stage');
    if (!stg) return;
    const lb = stg.querySelector(`.fm-rel-label[data-rel-id="${relId}"]`);
    if (lb) lb.style.visibility = 'hidden';
    const inp = document.createElement('input');
    inp.type = 'text';
    inp.className = 'fm-rel-edit';
    inp.value = rel.text == null ? '' : String(rel.text);
    inp.placeholder = '输入联系说明';
    inp.style.left = geo.mid.x + 'px';
    inp.style.top = geo.mid.y + 'px';
    const before = host ? host.snap() : '';
    relEditing = { relId, el: inp, before };
    stg.appendChild(inp);
    inp.focus();
    inp.select();
    inp.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.isComposing) return;
      if (e.key === 'Enter') { e.preventDefault(); finishRelTextEdit(true); }
      else if (e.key === 'Escape') { e.preventDefault(); finishRelTextEdit(false); }
    });
    inp.addEventListener('pointerdown', (e) => e.stopPropagation());
    inp.addEventListener('blur', () => finishRelTextEdit(true));
  }
  function findNode(root, id, parent = null) {
    if (!root) return null;
    if (root.id === id) return { node: root, parent };
    for (const c of root.children || []) {
      const r = findNode(c, id, root);
      if (r) return r;
    }
    return null;
  }
  function isDescendant(ancestor, targetId) {
    if (!ancestor) return false;
    if (ancestor.id === targetId) return true;
    for (const c of ancestor.children || []) if (isDescendant(c, targetId)) return true;
    return false;
  }
  function cloneSubtree(node) {
    const out = {
      id: C.uid(),
      text: node.text || '',
      bold: node.bold,
      bg: node.bg,
      color: node.color,
      collapsed: false,
      children: (node.children || []).map(cloneSubtree),
    };
    if (Number.isFinite(node.maxW)) out.maxW = node.maxW;
    return out;
  }
  function countAllNodes(node) {
    if (!node) return 0;
    let n = 1;
    for (const c of node.children || []) n += countAllNodes(c);
    return n;
  }
  function readEditableText(el) {
    return (el.innerText || el.textContent || '').replace(/\r\n?/g, '\n').replace(/\n$/, '');
  }
  function notifyHost() {
    if (host && host.onStateChange) host.onStateChange();
  }

  function applyTransform(opts) {
    const immediate = !!(opts && opts.immediate);
    const cv = canvasEl();
    if (!cv) return;
    const targetCrispZ = view.z > 1 ? Math.round(view.z * 1000) / 1000 : 1;

    const commitCrispZoom = () => {
      zoomSettleTimer = 0;
      const curCv = canvasEl();
      if (!curCv) return;
      const curStage = curCv.querySelector('.fm-stage');
      const nextZ = view.z > 1 ? Math.round(view.z * 1000) / 1000 : 1;
      settledZ = nextZ;
      if (curStage) {
        curStage.style.zoom = settledZ === 1 ? '' : String(settledZ);
      }
      const remScale = view.z / settledZ;
      const vx = Math.round(view.x);
      const vy = Math.round(view.y);
      if (Math.abs(remScale - 1) < 0.0005) {
        // 放大稳定态（view.z >= 1）：纯 CSS zoom 真实矢量光栅化，无 GPU 位图拉伸模糊
        curCv.style.left = vx + 'px';
        curCv.style.top = vy + 'px';
        curCv.style.transform = 'none';
      } else {
        // 缩小态（view.z < 1）：1x 排版 + 下采样抗锯齿，防止文字折行漂移
        curCv.style.left = '0px';
        curCv.style.top = '0px';
        curCv.style.transform = `translate(${vx}px, ${vy}px) scale(${remScale})`;
      }
    };

    if (immediate || Math.abs(targetCrispZ - settledZ) < 0.0005) {
      clearTimeout(zoomSettleTimer);
      commitCrispZoom();
    } else {
      // 捏合缩放高频帧期间平滑过渡，停手 80ms 自动结算为高清晰度矢量重绘
      const stage = cv.querySelector('.fm-stage');
      if (stage) stage.style.zoom = settledZ === 1 ? '' : String(settledZ);
      const remScale = view.z / settledZ;
      const vx = Math.round(view.x);
      const vy = Math.round(view.y);
      cv.style.left = '0px';
      cv.style.top = '0px';
      cv.style.transform = `translate(${vx}px, ${vy}px) scale(${remScale})`;
      clearTimeout(zoomSettleTimer);
      zoomSettleTimer = setTimeout(commitCrispZoom, 80);
    }

    const doc = getDoc();
    if (doc && doc.mindMap) doc.mindMap.view = { x: Math.round(view.x), y: Math.round(view.y), z: Math.round(view.z * 1000) / 1000 };
  }

  function fitView(maxZ = 1.05) {
    const vp = vpEl();
    if (!vp || !curLayout) return;
    const W = vp.clientWidth || window.innerWidth;
    const H = vp.clientHeight || window.innerHeight;
    const padX = Math.min(90, Math.round(W * 0.08));
    const padY = Math.min(72, Math.round(H * 0.08));
    const z = Math.max(0.15, Math.min(maxZ, (W - padX * 2) / Math.max(1, curLayout.w), (H - padY * 2) / Math.max(1, curLayout.h)));
    view = {
      x: Math.round((W - curLayout.w * z) / 2),
      y: Math.round((H - curLayout.h * z) / 2),
      z,
    };
    applyTransform({ immediate: true });
    notifyHost();
  }

  function ensureNodeInView(nid) {
    if (!curLayout || !nid) return;
    const vp = vpEl();
    if (!vp) return;
    const box = curLayout.boxes.find((b) => b.id === nid);
    if (!box) return;
    const W = vp.clientWidth || window.innerWidth;
    const H = vp.clientHeight || window.innerHeight;
    const pad = 64;
    const sx0 = view.x + box.x * view.z;
    const sy0 = view.y + box.y * view.z;
    const sx1 = sx0 + box.w * view.z;
    const sy1 = sy0 + box.h * view.z;
    let dx = 0, dy = 0;
    if (sx0 < pad) dx = pad - sx0;
    else if (sx1 > W - pad) dx = (W - pad) - sx1;
    if (sy0 < pad) dy = pad - sy0;
    else if (sy1 > H - pad) dy = (H - pad) - sy1;
    if (dx || dy) {
      view.x = Math.round(view.x + dx);
      view.y = Math.round(view.y + dy);
      applyTransform();
    }
  }

  function nodeEl(nid) {
    return canvasEl()?.querySelector(`.fmn[data-nid="${nid}"]`) || null;
  }

  function setHoverFold(nid) {
    const next = nid || null;
    if (next === hoverFoldNid) return;
    const cv = canvasEl();
    if (hoverFoldNid && cv) {
      cv.querySelector(`.fm-fold[data-fold-nid="${hoverFoldNid}"]`)?.classList.remove('hover-show');
    }
    hoverFoldNid = next;
    if (hoverFoldNid && cv) {
      cv.querySelector(`.fm-fold[data-fold-nid="${hoverFoldNid}"]`)?.classList.add('hover-show');
    }
  }

  function cancelArm() {
    if (!editing || !editing.armed) return;
    const d = nodeEl(editing.nid);
    editing = null;
    if (d) {
      d.contentEditable = 'false';
      d.classList.remove('armed');
    }
  }

  function armSelected() {
    if (!active || editing || !primaryId || selIds.size !== 1) return;
    const d = nodeEl(primaryId);
    if (d) startEdit(primaryId, null, true, true);
  }

  function finishEdit() {
    if (!editing) return;
    if (editing.armed) { cancelArm(); return; }
    const ed = editing;
    editing = null;
    const doc = getDoc();
    const mind = doc && doc.mindMap;
    const d = nodeEl(ed.nid);
    if (mind && d) {
      const f = findNode(mind.root, ed.nid);
      if (f) f.node.text = readEditableText(d).replace(/\s+$/, '');
    }
    render();
    if (host && host.snap() !== ed.before) host.commit(ed.before);
    notifyHost();
  }

  // 统一校准编辑态宽度：文字自适应且按 effMaxW 折行，彻底避免被 .fm-stage 右边界挤压而提前掉到第二行
  function applyEditBoxMetrics(d, nid) {
    if (!d) return;
    const box = curLayout && curLayout.boxes ? curLayout.boxes.find((b) => b.id === nid) : null;
    const px = box && box.st ? box.st.px : 8;
    const minW = Math.max(8, (box && box.st && box.st.minW) || 8);
    const effMaxW = (box && box.effMaxW) || 298;
    const outerMaxW = Math.ceil(effMaxW + px * 2 + 4);
    const outerMinW = Math.ceil(minW + px * 2 + 2);
    d.style.minHeight = '';
    d.style.width = 'max-content';
    d.style.minWidth = outerMinW + 'px';
    d.style.maxWidth = Math.max(outerMinW, outerMaxW) + 'px';
    // 左右思维导图的左侧分支编辑时向左延伸，避免遮挡父节点
    if (box && box.dir === -1 && curLayout) {
      d.style.left = 'auto';
      d.style.right = Math.max(0, Math.round(curLayout.w - (box.x + box.w))) + 'px';
    }
    // 编辑期间隐藏伸缩把手避免误点
    canvasEl()?.querySelectorAll(`.fm-rz[data-rz-nid="${nid}"]`).forEach((el) => { el.style.display = 'none'; });
  }

  function startEdit(nid, before, selectAll, armed) {
    const doc = getDoc();
    const mind = doc && doc.mindMap;
    const d = nodeEl(nid);
    if (!mind || !d) return;
    const f = findNode(mind.root, nid);
    if (!f) return;
    primaryId = nid;
    selIds = new Set([nid]);
    editing = { nid, before: before || (host ? host.snap() : ''), armed: !!armed, fresh: !!before && selectAll };
    d.classList.add('sel', armed ? 'armed' : 'editing');
    if (!armed) {
      d.textContent = f.node.text || '';
      applyEditBoxMetrics(d, nid);
    }
    d.contentEditable = 'plaintext-only';
    d.focus({ preventScroll: true });
    const range = document.createRange();
    range.selectNodeContents(d);
    if (!selectAll) range.collapse(false);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);

    if (d._msBound) return;
    d._msBound = true;

    const toEditing = (collapseToEnd) => {
      if (!editing || !editing.armed || editing.nid !== nid) return;
      editing.armed = false;
      d.classList.remove('armed');
      d.classList.add('editing');
      applyEditBoxMetrics(d, nid);
      if (collapseToEnd) {
        d.textContent = f.node.text || '';
        const r = document.createRange();
        r.selectNodeContents(d);
        r.collapse(false);
        const s = window.getSelection();
        s.removeAllRanges();
        s.addRange(r);
      }
    };

    d.addEventListener('compositionstart', () => toEditing(false));
    d.addEventListener('input', () => {
      if (editing) editing.fresh = false;
      toEditing(false);
    });
    d.addEventListener('keydown', (e) => {
      if (e.isComposing) return;
      if (!editing || editing.nid !== nid) return;
      if (editing.armed) {
        if (e.metaKey || e.ctrlKey) {
          if (e.key === 'Enter' && e.metaKey && !e.shiftKey) {
            e.preventDefault(); e.stopPropagation();
            cancelArm();
            insertAction('parent');
            return;
          }
          if (e.key === '/' && (e.metaKey || e.ctrlKey)) {
            e.preventDefault(); e.stopPropagation();
            cancelArm();
            foldSelected();
            return;
          }
          if (e.key.toLowerCase() === 'b' && (e.metaKey || e.ctrlKey)) {
            e.preventDefault(); e.stopPropagation();
            cancelArm();
            toggleBold();
            return;
          }
          return;
        }
        if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
          e.preventDefault(); e.stopPropagation();
          cancelArm();
          reorderSibling(e.key === 'ArrowUp' ? -1 : 1);
          return;
        }
        const k = e.key;
        if (k === ' ' || k === 'F2') { e.preventDefault(); e.stopPropagation(); toEditing(true); return; }
        if (k === 'Enter') { e.preventDefault(); e.stopPropagation(); cancelArm(); insertAction(e.shiftKey ? 'before' : 'after'); return; }
        if (k === 'Tab') { e.preventDefault(); e.stopPropagation(); cancelArm(); insertAction('child'); return; }
        if (k === 'Delete' || k === 'Backspace') { e.preventDefault(); e.stopPropagation(); cancelArm(); insertAction('delete'); return; }
        if (k.startsWith('Arrow')) { e.preventDefault(); e.stopPropagation(); cancelArm(); navByKey(k); return; }
        if (k === 'Escape') { e.preventDefault(); e.stopPropagation(); cancelArm(); clearSelection(); return; }
        return; // 其他字符键直接替换整个主题文字
      }
      // 真实编辑态
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); e.stopPropagation(); finishEdit(); }
      else if (e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); finishEdit(); insertAction('child'); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finishEdit(); clearSelection(); }
    });
    d.addEventListener('blur', () => {
      if (!editing || editing.nid !== nid) return;
      if (editing.armed) cancelArm();
      else finishEdit();
    });
  }

  function render() {
    const cv = canvasEl();
    const doc = getDoc();
    if (!active || !cv || !doc) return;
    if (editing && !editing.armed) return;
    if (editing && editing.armed) cancelArm();

    const mind = ensureMind(doc);
    const m = C.layoutFullMind(mind);
    curLayout = m;

    // 校验选中节点仍然存在
    for (const id of [...selIds]) {
      if (!findNode(mind.root, id)) selIds.delete(id);
    }
    if (primaryId && !findNode(mind.root, primaryId)) primaryId = null;
    if (!primaryId && selIds.size) primaryId = [...selIds][0];

    // 初次进入该笔记导图或没有保存过 view：自动居中适应
    const rootBox = m.boxes[0];
    if (viewInitedForDoc !== doc.id) {
      viewInitedForDoc = doc.id;
      lastRootPos = rootBox ? { x: rootBox.x, y: rootBox.y } : null;
      if (mind.view && Number.isFinite(mind.view.x) && Number.isFinite(mind.view.y) && Number.isFinite(mind.view.z)) {
        view = { x: mind.view.x, y: mind.view.y, z: mind.view.z };
      } else {
        fitView(1.0);
      }
    } else if (rootBox && lastRootPos && (lastRootPos.x !== rootBox.x || lastRootPos.y !== rootBox.y)) {
      // 加减节点时保持中心主题在屏幕上的位置稳定不动（与 XMind 一致）
      view.x = Math.round(view.x - (rootBox.x - lastRootPos.x) * view.z);
      view.y = Math.round(view.y - (rootBox.y - lastRootPos.y) * view.z);
      lastRootPos = { x: rootBox.x, y: rootBox.y };
    } else if (rootBox) {
      lastRootPos = { x: rootBox.x, y: rootBox.y };
    }

    cv.innerHTML = '';
    hoverFoldNid = null;
    if (selRelId && !(mind.relations || []).some((r) => r.id === selRelId)) selRelId = null;
    C.renderFullMind(mind, cv, { layout: m, selIds, selRelId });
    if (relConnect && relConnect.fromId) {
      cv.querySelector(`.fmn[data-nid="${relConnect.fromId}"]`)?.classList.add('rel-source');
    }
    applyTransform({ immediate: true });
    armSelected();
    notifyHost();
  }

  function selectOnly(nid, keepInView = true) {
    if (editing) finishEdit();
    if (relEditing) finishRelTextEdit(true);
    selRelId = null;
    selIds = nid ? new Set([nid]) : new Set();
    primaryId = nid || null;
    render();
    if (keepInView && nid) ensureNodeInView(nid);
  }
  function clearSelection() {
    if (editing) finishEdit();
    if (relEditing) finishRelTextEdit(true);
    setHoverFold(null);
    selIds.clear();
    primaryId = null;
    selRelId = null;
    render();
    rootEl()?.focus({ preventScroll: true });
  }

  function depthOf(root, id) {
    let d = 0, cur = findNode(root, id);
    while (cur && cur.parent) { d++; cur = findNode(root, cur.parent.id); }
    return d;
  }

  function insertAction(action) {
    const doc = getDoc();
    if (!active || !doc) return;
    const mind = ensureMind(doc);
    if (editing && !editing.armed) finishEdit();
    else if (editing && editing.armed) cancelArm();

    const targetId = primaryId || mind.root.id;
    const f = findNode(mind.root, targetId);
    if (!f) return;
    const before = host ? host.snap() : '';
    const mk = (lvl) => ({ id: C.uid(), text: lvl <= 1 ? '分支主题' : '细分主题', children: [] });

    if (action === 'child') {
      const n = mk(depthOf(mind.root, f.node.id) + 1);
      (f.node.children = f.node.children || []).push(n);
      f.node.collapsed = false;
      primaryId = n.id;
      selIds = new Set([n.id]);
      render();
      cancelArm();
      ensureNodeInView(n.id);
      startEdit(n.id, before, true, false);
      return;
    }

    if (action === 'after' || action === 'before') {
      if (!f.parent) return insertAction('child');
      const n = mk(depthOf(mind.root, f.node.id));
      if (f.node.side) n.side = f.node.side;
      const arr = f.parent.children;
      const idx = arr.indexOf(f.node);
      arr.splice(idx + (action === 'after' ? 1 : 0), 0, n);
      primaryId = n.id;
      selIds = new Set([n.id]);
      render();
      cancelArm();
      ensureNodeInView(n.id);
      startEdit(n.id, before, true, false);
      return;
    }

    if (action === 'parent') {
      // XMind ⌘↩：在当前节点上方插入父节点（中心主题不能插入上级）
      if (!f.parent) return;
      const lvl = depthOf(mind.root, f.node.id);
      const wrapNode = mk(lvl);
      if (f.node.side) { wrapNode.side = f.node.side; delete f.node.side; }
      const arr = f.parent.children;
      const idx = arr.indexOf(f.node);
      wrapNode.children = [f.node];
      arr.splice(idx, 1, wrapNode);
      primaryId = wrapNode.id;
      selIds = new Set([wrapNode.id]);
      render();
      cancelArm();
      ensureNodeInView(wrapNode.id);
      startEdit(wrapNode.id, before, true, false);
      return;
    }

    if (action === 'delete') {
      const targets = [...selIds].filter((id) => id !== mind.root.id);
      if (!targets.length) return;
      // 去掉已是其他选中节点子孙的重复项
      const topTargets = targets.filter((id) => !targets.some((other) => {
        if (other === id) return false;
        const of = findNode(mind.root, other);
        return of && isDescendant(of.node, id);
      }));
      let fallback = mind.root.id;
      for (const id of topTargets) {
        const cur = findNode(mind.root, id);
        if (!cur || !cur.parent) continue;
        const arr = cur.parent.children;
        const i = arr.indexOf(cur.node);
        if (i >= 0) {
          arr.splice(i, 1);
          fallback = (arr[i] || arr[i - 1] || cur.parent).id;
        }
      }
      primaryId = fallback;
      selIds = new Set([fallback]);
      pruneOrphanRelations(mind);
      render();
      if (host) host.commit(before);
    }
  }

  function reorderSibling(dir) {
    const doc = getDoc();
    if (!active || !doc || !primaryId) return;
    const mind = ensureMind(doc);
    const f = findNode(mind.root, primaryId);
    if (!f || !f.parent) return;
    const arr = f.parent.children;
    const idx = arr.indexOf(f.node);
    const nextIdx = idx + dir;
    if (nextIdx < 0 || nextIdx >= arr.length) return;
    const before = host ? host.snap() : '';
    arr.splice(idx, 1);
    arr.splice(nextIdx, 0, f.node);
    render();
    ensureNodeInView(primaryId);
    if (host) host.commit(before);
  }

  function foldSelected(targetId) {
    const doc = getDoc();
    if (!active || !doc) return;
    const mind = ensureMind(doc);
    const nid = targetId || primaryId;
    if (!nid) return;
    const f = findNode(mind.root, nid);
    if (!f || !f.node.children || !f.node.children.length) return;
    const before = host ? host.snap() : '';
    f.node.collapsed = !f.node.collapsed;
    primaryId = nid;
    selIds = new Set([nid]);
    render();
    if (host) host.commit(before);
  }

  function toggleBold() {
    const doc = getDoc();
    if (!active || !doc || !selIds.size) return;
    const mind = ensureMind(doc);
    const before = host ? host.snap() : '';
    const first = findNode(mind.root, primaryId || [...selIds][0])?.node;
    const curBold = first ? (first.bold != null ? !!first.bold : (findNode(mind.root, first.id)?.parent ? false : true)) : false;
    const nextBold = !curBold;
    for (const id of selIds) {
      const f = findNode(mind.root, id);
      if (f) f.node.bold = nextBold;
    }
    render();
    if (host) host.commit(before);
  }

  function setNodeStyle(patch) {
    const doc = getDoc();
    if (!active || !doc || !selIds.size) return;
    const mind = ensureMind(doc);
    const before = host ? host.snap() : '';
    for (const id of selIds) {
      const f = findNode(mind.root, id);
      if (!f) continue;
      if ('bg' in patch) { if (patch.bg) f.node.bg = patch.bg; else delete f.node.bg; }
      if ('color' in patch) { if (patch.color) f.node.color = patch.color; else delete f.node.color; }
    }
    render();
    if (host) host.commit(before);
  }

  function setSkin(skin) {
    const doc = getDoc();
    if (!doc || !C.MIND_SKINS[skin]) return;
    const mind = ensureMind(doc);
    if (mind.skin === skin) return;
    const before = host ? host.snap() : '';
    mind.skin = skin;
    if (active) render();
    if (host) host.commit(before);
    notifyHost();
  }

  function setStructure(structure) {
    const doc = getDoc();
    if (!doc) return;
    const next = structure === 'balanced' ? 'balanced' : 'right';
    const mind = ensureMind(doc);
    if (mind.structure === next) return;
    const before = host ? host.snap() : '';
    mind.structure = next;
    lastRootPos = null;
    if (active) {
      render();
      fitView(1.0);
    }
    if (host) host.commit(before);
    notifyHost();
  }

  function navByKey(key) {
    const doc = getDoc();
    if (!active || !doc || !curLayout) return;
    const mind = ensureMind(doc);
    if (!primaryId) { selectOnly(mind.root.id); return; }
    const f = findNode(mind.root, primaryId);
    const cur = curLayout.boxes.find((b) => b.id === primaryId);
    if (!f || !cur) { selectOnly(mind.root.id); return; }

    if (key === 'ArrowLeft' || key === 'ArrowRight') {
      const goRight = key === 'ArrowRight';
      // 中心节点：在左右结构中左右分别进右侧/左侧分支
      if (cur.level === 0) {
        const candidates = curLayout.boxes.filter((b) => b.parentId === cur.id && (goRight ? b.dir !== -1 : b.dir === -1));
        if (candidates.length) {
          selectOnly(candidates[Math.floor((candidates.length - 1) / 2)].id);
        }
        return;
      }
      const towardChild = cur.dir === -1 ? !goRight : goRight;
      if (towardChild) {
        if (f.node.collapsed && f.node.children?.length) { foldSelected(f.node.id); return; }
        const kids = f.node.children || [];
        if (kids.length) selectOnly(kids[Math.floor((kids.length - 1) / 2)].id);
      } else if (f.parent) {
        selectOnly(f.parent.id);
      }
      return;
    }

    if (key === 'ArrowUp' || key === 'ArrowDown') {
      const up = key === 'ArrowUp';
      const cy = cur.y + cur.h / 2;
      let best = null, bestScore = Infinity;
      for (const b of curLayout.boxes) {
        if (b.id === cur.id) continue;
        const by = b.y + b.h / 2;
        const dy = up ? cy - by : by - cy;
        if (dy <= 1) continue;
        const dx = Math.max(0, Math.max(b.x, cur.x) - Math.min(b.x + b.w, cur.x + cur.w));
        const score = dy + dx * 0.65 + Math.abs(b.level - cur.level) * 5;
        if (score < bestScore) { bestScore = score; best = b; }
      }
      if (best) selectOnly(best.id);
    }
  }

  function zoomAt(factor, clientX, clientY, opts) {
    const vp = vpEl();
    if (!vp) return;
    const r = vp.getBoundingClientRect();
    const px = (clientX ?? (r.left + r.width / 2)) - r.left;
    const py = (clientY ?? (r.top + r.height / 2)) - r.top;
    const nz = Math.max(0.15, Math.min(4, view.z * factor));
    view = {
      x: px - (px - view.x) * (nz / view.z),
      y: py - (py - view.y) * (nz / view.z),
      z: nz,
    };
    applyTransform(opts);
    notifyHost();
  }

  function copySelectedToClipboard(clipboardData, cut) {
    const doc = getDoc();
    if (!active || !doc || !selIds.size) return false;
    const mind = ensureMind(doc);
    const ids = [...selIds];
    const topIds = ids.filter((id) => !ids.some((o) => {
      if (o === id) return false;
      const f = findNode(mind.root, o);
      return f && isDescendant(f.node, id);
    }));
    const nodes = topIds.map((id) => findNode(mind.root, id)?.node).filter(Boolean);
    if (!nodes.length) return false;
    internalClip = { nodes: nodes.map(cloneSubtree) };
    const md = nodes.map((n) => C.mindMarkdown(n)).join('\n\n');
    if (clipboardData) {
      clipboardData.setData('text/plain', md);
      try { clipboardData.setData('application/x-notepro-mind', JSON.stringify(internalClip)); } catch {}
    } else if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(md).catch(() => {});
    }
    if (cut) insertAction('delete');
    return true;
  }

  function pasteFromClipboard(clipboardData, fallbackText) {
    const doc = getDoc();
    if (!active || !doc) return false;
    const mind = ensureMind(doc);
    const targetId = primaryId || mind.root.id;
    const f = findNode(mind.root, targetId);
    if (!f) return false;

    let pastedNodes = null;
    if (clipboardData) {
      const rawJson = clipboardData.getData('application/x-notepro-mind');
      if (rawJson) {
        try {
          const obj = JSON.parse(rawJson);
          if (Array.isArray(obj?.nodes) && obj.nodes.length) pastedNodes = obj.nodes.map(cloneSubtree);
        } catch {}
      }
    }
    const text = fallbackText != null ? fallbackText : (clipboardData ? clipboardData.getData('text/plain') : '');
    const parsed = !pastedNodes && text ? C.parseMindOutline(text) : null;

    if (!pastedNodes && !parsed && text && text.trim()) {
      // 普通多行文本直接拆为子主题
      const lines = text.replace(/\r\n?/g, '\n').split('\n').map((s) => s.trim()).filter(Boolean);
      if (lines.length) pastedNodes = lines.map((line) => ({ id: C.uid(), text: line, children: [] }));
    }
    if (!pastedNodes && !parsed) return false;

    const before = host ? host.snap() : '';
    if (editing && editing.armed) cancelArm();

    if (f.node === mind.root && C.isDefaultFullMind(mind) && parsed && parsed.tree) {
      mind.root = parsed.tree;
      primaryId = mind.root.id;
      selIds = new Set([mind.root.id]);
      lastRootPos = null;
      render();
      fitView(1.0);
      if (host) host.commit(before);
      return true;
    }

    const toAppend = pastedNodes || parsed.roots || (parsed.tree ? [parsed.tree] : []);
    if (!toAppend.length) return false;
    f.node.collapsed = false;
    (f.node.children = f.node.children || []).push(...toAppend);
    primaryId = toAppend[0].id;
    selIds = new Set(toAppend.map((n) => n.id));
    render();
    ensureNodeInView(primaryId);
    if (host) host.commit(before);
    return true;
  }

  async function pasteMarkdownFromSystem() {
    let text = '';
    try { text = window.api?.clipText ? await window.api.clipText() : await navigator.clipboard.readText(); } catch {}
    if (!text) return host?.toast?.('剪贴板为空');
    if (!pasteFromClipboard(null, text)) host?.toast?.('未识别到可粘贴内容');
  }

  function screenToStage(clientX, clientY) {
    const vp = vpEl();
    const r = vp.getBoundingClientRect();
    return {
      x: (clientX - r.left - view.x) / view.z,
      y: (clientY - r.top - view.y) / view.z,
    };
  }

  function previewLinkPath(fromBox, slot, dir) {
    const right = dir !== -1;
    const sx = right ? fromBox.x + fromBox.w : fromBox.x;
    const sy = fromBox.y + fromBox.h / 2;
    const ex = right ? slot.x : slot.x + slot.w;
    const ey = slot.y + slot.h / 2;
    if (fromBox.level === 0) {
      const stub = right ? 10 : -10;
      const sx1 = sx + stub;
      const c1x = sx1 + (ex - sx1) * 0.48;
      const c2x = sx1 + (ex - sx1) * 0.42;
      return `M${C.r2(sx)},${C.r2(sy)} L${C.r2(sx1)},${C.r2(sy)} C${C.r2(c1x)},${C.r2(sy)} ${C.r2(c2x)},${C.r2(ey)} ${C.r2(ex)},${C.r2(ey)}`;
    }
    const stem = right ? 13 : -13;
    const spx = sx + stem;
    const dy = ey - sy;
    if (Math.abs(dy) < 0.8) return `M${C.r2(sx)},${C.r2(sy)} H${C.r2(ex)}`;
    const availX = Math.abs(ex - spx);
    const rad = Math.min(8, Math.abs(dy) / 2, Math.max(0, availX / 2));
    const sgY = dy > 0 ? 1 : -1;
    const sgX = right ? 1 : -1;
    if ((right && ex < spx) || (!right && ex > spx)) {
      const midX = sx + (ex - sx) * 0.5;
      return `M${C.r2(sx)},${C.r2(sy)} C${C.r2(midX)},${C.r2(sy)} ${C.r2(midX)},${C.r2(ey)} ${C.r2(ex)},${C.r2(ey)}`;
    }
    return `M${C.r2(sx)},${C.r2(sy)} H${C.r2(spx)} V${C.r2(ey - sgY * rad)} Q${C.r2(spx)},${C.r2(ey)} ${C.r2(spx + sgX * rad)},${C.r2(ey)} H${C.r2(ex)}`;
  }

  function collectDragSubtreeIds(mind, dragIds) {
    const out = new Set();
    const walk = (n) => {
      if (!n) return;
      out.add(n.id);
      for (const c of n.children || []) walk(c);
    };
    for (const id of dragIds) {
      const f = findNode(mind.root, id);
      if (f) walk(f.node);
    }
    return out;
  }

  function computeDropTarget(clientX, clientY, dragIds) {
    if (!curLayout) return null;
    const pt = screenToStage(clientX, clientY);
    const doc = getDoc();
    const mind = doc?.mindMap;
    if (!mind) return null;
    const blockedIds = collectDragSubtreeIds(mind, dragIds);
    const validBoxes = curLayout.boxes.filter((b) => !blockedIds.has(b.id));
    if (!validBoxes.length) return null;

    const boxById = new Map(curLayout.boxes.map((b) => [b.id, b]));
    const childrenByParentSide = new Map();
    for (const b of validBoxes) {
      if (!b.parentId) continue;
      const d = b.dir === -1 ? -1 : 1;
      const key = `${b.parentId}|${d}`;
      if (!childrenByParentSide.has(key)) childrenByParentSide.set(key, []);
      childrenByParentSide.get(key).push(b);
    }
    for (const arr of childrenByParentSide.values()) arr.sort((a, b) => a.y - b.y);

    const SLOT_W = 56;
    const SLOT_H = 18;
    const hgapOf = (level) => (curLayout.skin?.sketch ? (level === 0 ? 64 : level === 1 ? 38 : 30) : (level === 0 ? 54 : level === 1 ? 30 : 24));
    const balanced = mind.structure === 'balanced';

    const makeIntoCandidate = (parentBox, dir) => {
      const d = dir === -1 ? -1 : 1;
      const kids = childrenByParentSide.get(`${parentBox.id}|${d}`) || [];
      const hgap = hgapOf(parentBox.level);
      let x, y;
      if (kids.length && !parentBox.collapsed) {
        const last = kids[kids.length - 1];
        x = d === 1 ? last.x : last.x + last.w - SLOT_W;
        y = last.y + last.h + 10;
      } else {
        x = d === 1 ? parentBox.x + parentBox.w + hgap : parentBox.x - hgap - SLOT_W;
        y = parentBox.y + (parentBox.h - SLOT_H) / 2;
      }
      return {
        mode: 'into',
        box: parentBox,
        parentBox,
        dir: d,
        side: parentBox.level === 0 && balanced ? (d === -1 ? 'left' : 'right') : undefined,
        slot: { x: C.r2(x), y: C.r2(y), w: SLOT_W, h: SLOT_H },
      };
    };

    const makeSiblingCandidate = (sibBox, mode) => {
      const pBox = boxById.get(sibBox.parentId);
      if (!pBox) return null;
      const d = sibBox.dir === -1 ? -1 : 1;
      const sibs = childrenByParentSide.get(`${sibBox.parentId}|${d}`) || [sibBox];
      const idx = sibs.indexOf(sibBox);
      const x = d === 1 ? sibBox.x : sibBox.x + sibBox.w - SLOT_W;
      let y;
      if (mode === 'before') {
        if (idx > 0) {
          const prev = sibs[idx - 1];
          y = (prev.y + prev.h + sibBox.y) / 2 - SLOT_H / 2;
        } else {
          y = sibBox.y - SLOT_H - 10;
        }
      } else {
        if (idx >= 0 && idx < sibs.length - 1) {
          const next = sibs[idx + 1];
          y = (sibBox.y + sibBox.h + next.y) / 2 - SLOT_H / 2;
        } else {
          y = sibBox.y + sibBox.h + 10;
        }
      }
      return {
        mode,
        box: sibBox,
        parentBox: pBox,
        dir: d,
        side: pBox.level === 0 && balanced ? (d === -1 ? 'left' : 'right') : undefined,
        slot: { x: C.r2(x), y: C.r2(y), w: SLOT_W, h: SLOT_H },
      };
    };

    // 1) 指针直接落在某个合法节点本体上：顶部 26% 插前、底部 26% 插后、中间挂为子主题
    for (const b of validBoxes) {
      const padX = 8, padY = 4;
      if (pt.x < b.x - padX || pt.x > b.x + b.w + padX || pt.y < b.y - padY || pt.y > b.y + b.h + padY) continue;
      if (b.level === 0) {
        const d = balanced && pt.x < b.x + b.w / 2 ? -1 : 1;
        return makeIntoCandidate(b, d);
      }
      const relY = (pt.y - b.y) / Math.max(1, b.h);
      if (relY < 0.26) return makeSiblingCandidate(b, 'before') || makeIntoCandidate(b, b.dir || 1);
      if (relY > 0.74) return makeSiblingCandidate(b, 'after') || makeIntoCandidate(b, b.dir || 1);
      return makeIntoCandidate(b, b.dir || 1);
    }

    // 2) 指针在画布任意空白/间隙区域：收集全部合法虚拟落位点，智能就近吸附（所见即所得）
    const candidates = [];
    for (const b of validBoxes) {
      if (b.level === 0) {
        candidates.push(makeIntoCandidate(b, 1));
        if (balanced) candidates.push(makeIntoCandidate(b, -1));
      } else {
        const beforeC = makeSiblingCandidate(b, 'before');
        const afterC = makeSiblingCandidate(b, 'after');
        if (beforeC) candidates.push(beforeC);
        if (afterC) candidates.push(afterC);
        // 叶子或折叠节点额外提供展开侧子主题落位；已有可见子节点的分支末尾已由末子节点的 after 覆盖
        const d = b.dir === -1 ? -1 : 1;
        const kids = childrenByParentSide.get(`${b.id}|${d}`) || [];
        if (!kids.length || b.collapsed) {
          candidates.push(makeIntoCandidate(b, d));
        }
      }
    }

    let best = null;
    let bestScore = Infinity;
    for (const c of candidates) {
      if (!c) continue;
      const cx = c.slot.x + c.slot.w / 2;
      const cy = c.slot.y + c.slot.h / 2;
      const dx = pt.x - cx;
      const dy = pt.y - cy;
      // 水平列优先贴合，避免轻微上下移动时误跳到邻列
      let score = Math.hypot(dx * 0.85, dy * 1.15);
      // 若指针正处在某叶子节点展开侧的水平延伸带内，适度加权，手感更跟手
      if (c.mode === 'into' && c.box.level > 0) {
        const b = c.box;
        const inFront = c.dir === 1 ? (pt.x > b.x + b.w && pt.x < c.slot.x + c.slot.w + 90) : (pt.x < b.x && pt.x > c.slot.x - 90);
        if (inFront && pt.y >= b.y - 12 && pt.y <= b.y + b.h + 12) score *= 0.65;
      }
      if (score < bestScore) {
        bestScore = score;
        best = c;
      }
    }
    return best;
  }

  function clearDropVisuals() {
    const cv = canvasEl();
    if (!cv) return;
    cv.querySelectorAll('.drop-into').forEach((e) => e.classList.remove('drop-into'));
    cv.querySelectorAll('.fm-drop-preview').forEach((e) => e.remove());
  }

  function showDropVisuals(target) {
    clearDropVisuals();
    if (!target || !target.slot || !target.parentBox) return;
    const stage = canvasEl()?.querySelector('.fm-stage');
    if (!stage) return;
    if (target.mode === 'into') {
      const el = nodeEl(target.box.id);
      if (el) el.classList.add('drop-into');
    }
    const wrap = document.createElement('div');
    wrap.className = 'fm-drop-preview';

    const svg = document.createElementNS(C.SVGNS, 'svg');
    svg.setAttribute('width', Math.max(1, curLayout.w));
    svg.setAttribute('height', Math.max(1, curLayout.h));
    svg.className.baseVal = 'fm-drop-svg';
    const path = document.createElementNS(C.SVGNS, 'path');
    path.setAttribute('d', previewLinkPath(target.parentBox, target.slot, target.dir));
    path.setAttribute('fill', 'none');
    path.setAttribute('stroke', '#4A90E2');
    path.setAttribute('stroke-width', target.parentBox.level === 0 ? '2.6' : '2.2');
    path.setAttribute('stroke-linecap', 'round');
    path.setAttribute('stroke-linejoin', 'round');
    svg.appendChild(path);
    wrap.appendChild(svg);

    const pill = document.createElement('div');
    pill.className = 'fm-drop-pill';
    pill.style.left = target.slot.x + 'px';
    pill.style.top = target.slot.y + 'px';
    pill.style.width = target.slot.w + 'px';
    pill.style.height = target.slot.h + 'px';
    wrap.appendChild(pill);

    stage.appendChild(wrap);
  }

  function applyDrop(dragIds, target) {
    const doc = getDoc();
    const mind = doc?.mindMap;
    if (!mind || !target) return;
    const topIds = [...dragIds].filter((id) => id !== mind.root.id && ![...dragIds].some((o) => {
      if (o === id) return false;
      const f = findNode(mind.root, o);
      return f && isDescendant(f.node, id);
    }));
    if (!topIds.length) return;
    const before = host ? host.snap() : '';
    const extracted = [];
    for (const id of topIds) {
      const f = findNode(mind.root, id);
      if (!f || !f.parent) continue;
      const arr = f.parent.children;
      const idx = arr.indexOf(f.node);
      if (idx >= 0) { arr.splice(idx, 1); extracted.push(f.node); }
    }
    if (!extracted.length) return;

    const tf = findNode(mind.root, target.box.id);
    if (!tf) return;
    if (target.mode === 'into' || !tf.parent) {
      tf.node.collapsed = false;
      (tf.node.children = tf.node.children || []).push(...extracted);
      for (const n of extracted) {
        if (tf.node === mind.root && target.side) n.side = target.side;
        else delete n.side;
      }
    } else {
      const arr = tf.parent.children;
      const idx = arr.indexOf(tf.node);
      const pos = target.mode === 'before' ? idx : idx + 1;
      for (const n of extracted) {
        if (tf.parent === mind.root && target.side) n.side = target.side;
        else if (tf.node.side) n.side = tf.node.side;
        else delete n.side;
      }
      arr.splice(pos, 0, ...extracted);
    }
    primaryId = extracted[0].id;
    selIds = new Set(extracted.map((n) => n.id));
    render();
    if (host && host.snap() !== before) host.commit(before);
  }

  function bindEvents() {
    const root = rootEl();
    if (!root || root._msInit) return;
    root._msInit = true;

    // 触控板双指滑动滚动 & 双指捏合缩放
    root.addEventListener('wheel', (e) => {
      if (!active) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.ctrlKey) {
        zoomAt(Math.exp(-e.deltaY * 0.012), e.clientX, e.clientY);
      } else {
        view.x -= e.deltaX;
        view.y -= e.deltaY;
        applyTransform();
      }
    }, { passive: false });

    // 指针事件：折叠点点击 / 主题左右边缘宽度调节 / 节点选中与拖拽 / 空格平移 / 三指或空白左键框选
    root.addEventListener('pointermove', (e) => {
      if (!active || dragState || e.buttons !== 0 || (editing && !editing.armed)) {
        setHoverFold(null);
        return;
      }
      const hit = e.target.closest('.fmn, .fm-rz, .fm-fold');
      const nid = hit ? (hit.dataset.nid || hit.dataset.rzNid || hit.dataset.foldNid) : null;
      setHoverFold(nid);
    });
    root.addEventListener('pointerleave', () => setHoverFold(null));
    root.addEventListener('pointerdown', (e) => {
      if (!active) return;
      const foldBtn = e.target.closest('.fm-fold');
      if (foldBtn) {
        e.preventDefault();
        e.stopPropagation();
        foldSelected(foldBtn.dataset.foldNid);
        return;
      }

      // 拖动联系曲线上的钢笔蓝色控制方块：实时调整三次贝塞尔曲度
      const relCp = e.target.closest('.fm-rel-cp');
      if (relCp && e.button === 0) {
        e.preventDefault();
        e.stopPropagation();
        const relId = relCp.dataset.relId;
        const which = relCp.dataset.cp;
        const doc = getDoc();
        const rel = doc?.mindMap?.relations?.find((r) => r.id === relId);
        if (!rel || !curLayout) return;
        if (editing) finishEdit();
        if (relEditing) finishRelTextEdit(true);
        const boxMap = new Map(curLayout.boxes.map((b) => [b.id, b]));
        const initGeo = C.computeRelationGeometry(rel, boxMap);
        if (!initGeo) return;
        const before = host ? host.snap() : '';
        // 锁定初始默认值，避免只改一端控制柄时另一端跟着重算
        if (!rel.cp1) rel.cp1 = { dx: initGeo.cp1Off.dx, dy: initGeo.cp1Off.dy };
        if (!rel.cp2) rel.cp2 = { dx: initGeo.cp2Off.dx, dy: initGeo.cp2Off.dy };
        let moved = false;
        root.classList.add('rel-cp-dragging');
        const onMove = (ev) => {
          moved = true;
          const pt = screenToStage(ev.clientX, ev.clientY);
          const curGeo = C.computeRelationGeometry(rel, boxMap);
          if (!curGeo) return;
          if (which === 'cp1') {
            rel.cp1 = { dx: C.r2(pt.x - curGeo.p0.x), dy: C.r2(pt.y - curGeo.p0.y) };
            const g2 = C.computeRelationGeometry(rel, boxMap);
            if (g2) rel.cp1 = { dx: C.r2(pt.x - g2.p0.x), dy: C.r2(pt.y - g2.p0.y) };
          } else {
            rel.cp2 = { dx: C.r2(pt.x - curGeo.p3.x), dy: C.r2(pt.y - curGeo.p3.y) };
            const g2 = C.computeRelationGeometry(rel, boxMap);
            if (g2) rel.cp2 = { dx: C.r2(pt.x - g2.p3.x), dy: C.r2(pt.y - g2.p3.y) };
          }
          updateRelSvgLive(rel, boxMap);
        };
        const onUp = () => {
          window.removeEventListener('pointermove', onMove, true);
          window.removeEventListener('pointerup', onUp, true);
          window.removeEventListener('pointercancel', onUp, true);
          root.classList.remove('rel-cp-dragging');
          if (moved && host && host.snap() !== before) {
            host.commit(before);
          }
        };
        window.addEventListener('pointermove', onMove, true);
        window.addEventListener('pointerup', onUp, true);
        window.addEventListener('pointercancel', onUp, true);
        return;
      }

      // 建联模式：依次选择起点/终点主题，点空白取消
      if (relConnect && e.button === 0 && !spaceDown) {
        e.preventDefault();
        e.stopPropagation();
        const mnTarget = e.target.closest('.fmn');
        if (!mnTarget) {
          cancelRelationMode();
          return;
        }
        const nid = mnTarget.dataset.nid;
        if (!relConnect.fromId) {
          relConnect.fromId = nid;
          canvasEl()?.querySelectorAll('.fmn.rel-source').forEach((el) => el.classList.remove('rel-source'));
          mnTarget.classList.add('rel-source');
          host?.toast?.('请点击目标主题完成联系（Esc 取消）', 1800);
          return;
        }
        if (nid === relConnect.fromId) return;
        createRelation(relConnect.fromId, nid);
        return;
      }

      // 单击联系曲线或「联系」文字标签：选中联系并展示钢笔双控制柄
      const relHit = e.target.closest('.fm-rel-hit, .fm-rel-label');
      if (relHit && e.button === 0 && !spaceDown) {
        e.preventDefault();
        e.stopPropagation();
        const rid = relHit.dataset.relId;
        if (editing) finishEdit();
        if (relEditing && relEditing.relId !== rid) finishRelTextEdit(true);
        selIds.clear();
        primaryId = null;
        selRelId = rid;
        render();
        rootEl()?.focus({ preventScroll: true });
        return;
      }

      const rzHandle = e.target.closest('.fm-rz');
      if (rzHandle && e.button === 0) {
        e.preventDefault();
        e.stopPropagation();
        const nid = rzHandle.dataset.rzNid;
        const side = rzHandle.dataset.rzSide;
        const doc = getDoc();
        const mind = doc && doc.mindMap;
        const f = mind && findNode(mind.root, nid);
        const box = curLayout && curLayout.boxes.find((b) => b.id === nid);
        if (!f || !box) return;
        if (editing) finishEdit();
        const before = host ? host.snap() : '';
        const x0 = e.clientX;
        const minNodeW = Math.max(8, (box.st && box.st.minW) || 8);
        const startTextW = box.textW || Math.max(minNodeW, box.w - box.st.px * 2 - 2);
        let moved = false;
        rzHandle.classList.add('active');
        try { rzHandle.setPointerCapture(e.pointerId); } catch {}
        const onMove = (ev) => {
          const dxScreen = ev.clientX - x0;
          if (!moved && Math.abs(dxScreen) < 3) return;
          moved = true;
          const dxStage = (side === 'r' ? dxScreen : -dxScreen) / Math.max(0.15, view.z);
          const nextW = Math.max(minNodeW, Math.min(1600, Math.round(startTextW + dxStage)));
          if (f.node.maxW !== nextW) {
            f.node.maxW = nextW;
            render();
            if (editing && editing.armed) cancelArm();
            canvasEl()?.querySelector(`.fm-rz[data-rz-nid="${nid}"][data-rz-side="${side}"]`)?.classList.add('active');
          }
        };
        const onUp = () => {
          window.removeEventListener('pointermove', onMove, true);
          window.removeEventListener('pointerup', onUp, true);
          window.removeEventListener('pointercancel', onUp, true);
          try { rzHandle.releasePointerCapture(e.pointerId); } catch {}
          canvasEl()?.querySelectorAll('.fm-rz.active').forEach((el) => el.classList.remove('active'));
          if (moved) {
            render();
            if (host && host.snap() !== before) host.commit(before);
          } else {
            armSelected();
          }
        };
        window.addEventListener('pointermove', onMove, true);
        window.addEventListener('pointerup', onUp, true);
        window.addEventListener('pointercancel', onUp, true);
        return;
      }

      const mn = e.target.closest('.fmn');
      if (mn && (mn.classList.contains('editing'))) return;

      // 空格 + 左键 或 中键：平移画布
      if (spaceDown || e.button === 1) {
        e.preventDefault();
        if (editing) finishEdit();
        root.classList.add('dragging');
        root.setPointerCapture(e.pointerId);
        const x0 = e.clientX, y0 = e.clientY, vx0 = view.x, vy0 = view.y;
        const mv = (ev) => {
          view.x = vx0 + (ev.clientX - x0);
          view.y = vy0 + (ev.clientY - y0);
          applyTransform();
        };
        const up = () => {
          root.classList.remove('dragging');
          root.removeEventListener('pointermove', mv);
          root.removeEventListener('pointerup', up);
        };
        root.addEventListener('pointermove', mv);
        root.addEventListener('pointerup', up);
        return;
      }

      if (e.button !== 0) return;

      // 点在节点上：选中 + 支持拖拽重排/改挂载
      if (mn) {
        const nid = mn.dataset.nid;
        const alreadyArmed = editing && editing.armed && editing.nid === nid;
        if (e.metaKey || e.shiftKey) {
          e.preventDefault();
          if (editing) finishEdit();
          if (selIds.has(nid)) {
            selIds.delete(nid);
            if (primaryId === nid) primaryId = [...selIds][0] || null;
          } else {
            selIds.add(nid);
            primaryId = nid;
          }
          render();
          return;
        }
        e.preventDefault();
        if (!selIds.has(nid)) {
          selectOnly(nid, false);
        } else if (primaryId !== nid) {
          primaryId = nid;
          render();
        } else if (!alreadyArmed) {
          armSelected();
        }

        // 非中心节点支持拖拽
        const doc = getDoc();
        const isRoot = doc?.mindMap?.root?.id === nid;
        if (isRoot) return;
        const x0 = e.clientX, y0 = e.clientY;
        const dragIds = new Set(selIds.has(nid) ? selIds : [nid]);
        const srcBox = curLayout?.boxes?.find((b) => b.id === nid);
        const mnRect = mn.getBoundingClientRect();
        const grabOffsetX = Math.max(8, Math.min(mnRect.width - 8, x0 - mnRect.left));
        const grabOffsetY = Math.max(6, Math.min(mnRect.height - 6, y0 - mnRect.top));
        let started = false;
        let lastTarget = null;
        let cancelled = false;
        const markSourceNodes = (on) => {
          const cv = canvasEl();
          if (!cv || !doc?.mindMap) return;
          const ids = collectDragSubtreeIds(doc.mindMap, dragIds);
          cv.querySelectorAll('.fmn').forEach((el) => {
            if (ids.has(el.dataset.nid)) el.classList.toggle('dragging-source', on);
          });
        };
        const cleanupDrag = () => {
          window.removeEventListener('pointermove', mv);
          window.removeEventListener('pointerup', up);
          window.removeEventListener('pointercancel', onCancel);
          window.removeEventListener('keydown', onDragKey, true);
          root.classList.remove('node-dragging');
          markSourceNodes(false);
          clearDropVisuals();
          const gh = ghostEl();
          if (gh) { gh.hidden = true; gh.innerHTML = ''; }
          dragState = null;
        };
        const onCancel = () => { cancelled = true; cleanupDrag(); };
        const onDragKey = (ke) => {
          if (ke.key === 'Escape') {
            ke.preventDefault();
            ke.stopImmediatePropagation();
            cancelled = true;
            cleanupDrag();
          }
        };
        const mv = (ev) => {
          if (!started && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 5) return;
          if (!started) {
            started = true;
            if (editing) cancelArm();
            dragState = { dragIds };
            root.classList.add('node-dragging');
            markSourceNodes(true);
            window.addEventListener('keydown', onDragKey, true);
            const gh = ghostEl();
            if (gh) {
              const label = (mn.textContent || '主题').trim().split('\n')[0] || '主题';
              const fontPx = Math.max(12, Math.min(26, Math.round(((srcBox?.st?.size) || 14) * view.z)));
              gh.style.fontSize = fontPx + 'px';
              gh.style.fontFamily = canvasEl()?.querySelector('.fm-stage')?.style.fontFamily || '';
              gh.style.fontWeight = srcBox?.isBold ? '700' : '400';
              gh.textContent = label;
              if (dragIds.size > 1) {
                const badge = document.createElement('span');
                badge.className = 'ghost-count';
                badge.textContent = `+${dragIds.size - 1}`;
                gh.appendChild(badge);
              }
              gh.hidden = false;
            }
          }
          const gh = ghostEl();
          if (gh) {
            gh.style.left = Math.round(ev.clientX - grabOffsetX) + 'px';
            gh.style.top = Math.round(ev.clientY - grabOffsetY) + 'px';
          }
          lastTarget = computeDropTarget(ev.clientX, ev.clientY, dragIds);
          showDropVisuals(lastTarget);
        };
        const up = () => {
          const doDrop = started && !cancelled && lastTarget;
          cleanupDrag();
          if (doDrop) applyDrop(dragIds, lastTarget);
        };
        window.addEventListener('pointermove', mv);
        window.addEventListener('pointerup', up);
        window.addEventListener('pointercancel', onCancel);
        return;
      }

      // 点在画布空白处：左键拖动（含 macOS 三指拖移）= 蓝色框选多节点；单击 = 取消选中
      e.preventDefault();
      if (editing) finishEdit();
      const x0 = e.clientX, y0 = e.clientY;
      let moved = false;
      const mq = marqueeEl();
      const mv = (ev) => {
        if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 5) return;
        moved = true;
        const l = Math.min(x0, ev.clientX), t = Math.min(y0, ev.clientY);
        const w = Math.abs(ev.clientX - x0), h = Math.abs(ev.clientY - y0);
        if (mq) {
          mq.hidden = false;
          mq.style.left = l + 'px';
          mq.style.top = t + 'px';
          mq.style.width = w + 'px';
          mq.style.height = h + 'px';
        }
        if (curLayout) {
          const p0 = screenToStage(l, t);
          const p1 = screenToStage(l + w, t + h);
          const hit = new Set();
          for (const b of curLayout.boxes) {
            if (b.x + b.w >= p0.x && b.x <= p1.x && b.y + b.h >= p0.y && b.y <= p1.y) {
              hit.add(b.id);
            }
          }
          selIds = hit;
          primaryId = hit.size ? [...hit][0] : null;
          canvasEl()?.querySelectorAll('.fmn').forEach((el) => {
            el.classList.toggle('sel', selIds.has(el.dataset.nid));
          });
        }
      };
      const up = () => {
        window.removeEventListener('pointermove', mv);
        window.removeEventListener('pointerup', up);
        if (mq) mq.hidden = true;
        if (!moved) clearSelection();
        else {
          if (selIds.size === 1) armSelected();
          notifyHost();
        }
      };
      window.addEventListener('pointermove', mv);
      window.addEventListener('pointerup', up);
    });

    // 建联模式下跟随鼠标绘制实时虚线预览
    root.addEventListener('pointermove', (e) => {
      if (!active || !relConnect || !relConnect.fromId) return;
      drawRelPreview(e.clientX, e.clientY);
    });

    // 双击伸缩把手：恢复默认自动宽；双击联系线/标签：编辑文字；双击节点：光标放末尾继续编辑；双击空白：适应居中
    root.addEventListener('dblclick', (e) => {
      if (!active) return;
      const relHit = e.target.closest('.fm-rel-hit, .fm-rel-label');
      if (relHit) {
        e.preventDefault();
        e.stopPropagation();
        startRelTextEdit(relHit.dataset.relId);
        return;
      }
      const rzHandle = e.target.closest('.fm-rz');
      if (rzHandle) {
        e.preventDefault();
        e.stopPropagation();
        const nid = rzHandle.dataset.rzNid;
        const doc = getDoc();
        const f = doc?.mindMap?.root && findNode(doc.mindMap.root, nid);
        if (f && 'maxW' in f.node) {
          const before = host ? host.snap() : '';
          delete f.node.maxW;
          render();
          if (host) host.commit(before);
        }
        return;
      }
      const mn = e.target.closest('.fmn');
      if (!mn) { fitView(1.0); return; }
      const nid = mn.dataset.nid;
      if (editing && editing.armed && editing.nid === nid) {
        editing.armed = false;
        mn.classList.remove('armed');
        mn.classList.add('editing');
        const f = findNode(getDoc()?.mindMap?.root, nid);
        if (f) mn.textContent = f.node.text || '';
        applyEditBoxMetrics(mn, nid);
        const r = document.createRange();
        r.selectNodeContents(mn);
        r.collapse(false);
        const s = window.getSelection();
        s.removeAllRanges();
        s.addRange(r);
      } else if (!editing) {
        startEdit(nid, null, false, false);
      }
    });

    // 全局键盘：仅在导图空间打开且无其他覆盖界面/输入框时处理
    document.addEventListener('keydown', (e) => {
      if (!active || e.isComposing) return;
      if (window.ExamScene?.isActive?.() || window.VideoPlayer?.active() || window.PdfPreview?.active() || window.IncognitoBrowser?.active?.()) return;
      const t = e.target;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
      if (t && t.isContentEditable && !t.classList.contains('fmn')) return;

      if (e.code === 'Space' && (!editing || editing.armed) && !selIds.size) {
        spaceDown = true;
        root.classList.add('space-panning');
        e.preventDefault();
        return;
      }

      // 若正在真实编辑节点文字，放行给节点自身 keydown
      if (editing && !editing.armed) return;
      if (e.key === 'Escape') {
        if (window.App?.handleEscape) {
          if (window.App.handleEscape(e)) {
            e.preventDefault();
            e.stopImmediatePropagation();
          }
          return;
        }
        if (handleEscape()) {
          e.preventDefault();
          e.stopImmediatePropagation();
        }
        return;
      }
      if (t && t.classList?.contains('fmn') && editing && editing.armed) return;

      // 缩放与适应快捷键
      if ((e.metaKey || e.ctrlKey) && !e.altKey) {
        if (e.key === '0') { e.preventDefault(); e.stopImmediatePropagation(); fitView(1.0); return; }
        if (e.key === '=' || e.key === '+') { e.preventDefault(); e.stopImmediatePropagation(); zoomAt(1.18, undefined, undefined, { immediate: true }); return; }
        if (e.key === '-') { e.preventDefault(); e.stopImmediatePropagation(); zoomAt(1 / 1.18, undefined, undefined, { immediate: true }); return; }
        if (e.key === '/') { e.preventDefault(); e.stopImmediatePropagation(); foldSelected(); return; }
        if (e.key.toLowerCase() === 'b') { e.preventDefault(); e.stopImmediatePropagation(); toggleBold(); return; }
        if (e.key === 'Enter' && e.metaKey && !e.shiftKey) { e.preventDefault(); e.stopImmediatePropagation(); insertAction('parent'); return; }
        if (e.key.toLowerCase() === 'a') {
          e.preventDefault(); e.stopImmediatePropagation();
          if (curLayout) {
            selIds = new Set(curLayout.boxes.map((b) => b.id));
            primaryId = curLayout.boxes[0]?.id || null;
            render();
          }
          return;
        }
        return;
      }

      if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        e.preventDefault(); e.stopImmediatePropagation();
        reorderSibling(e.key === 'ArrowUp' ? -1 : 1);
        return;
      }

      const doc = getDoc();
      const mind = doc && ensureMind(doc);
      if (selRelId && !selIds.size) {
        if (e.key === 'Delete' || e.key === 'Backspace') {
          e.preventDefault(); e.stopImmediatePropagation();
          deleteRelation(selRelId);
          return;
        }
        if (e.key === 'Enter' || e.key === 'F2') {
          e.preventDefault(); e.stopImmediatePropagation();
          startRelTextEdit(selRelId);
          return;
        }
      }
      if (!selIds.size) {
        if (e.key.startsWith('Arrow') && mind) {
          e.preventDefault(); e.stopImmediatePropagation();
          selectOnly(mind.root.id);
        }
        return;
      }

      let used = true;
      if (e.key === 'Tab') insertAction('child');
      else if (e.key === 'Enter') insertAction(e.shiftKey ? 'before' : 'after');
      else if (e.key === ' ' || e.key === 'F2') startEdit(primaryId || [...selIds][0], null, false, false);
      else if (e.key === 'Delete' || e.key === 'Backspace') insertAction('delete');
      else if (e.key.startsWith('Arrow')) navByKey(e.key);
      else if (e.key === 'Escape') handleEscape();
      else used = false;
      if (used) { e.preventDefault(); e.stopImmediatePropagation(); }
    }, true);

    document.addEventListener('keyup', (e) => {
      if (e.code === 'Space' && spaceDown) {
        spaceDown = false;
        root.classList.remove('space-panning', 'dragging');
      }
    });

    // 复制 / 剪切 / 粘贴（子树与 Markdown 双向互通）
    document.addEventListener('copy', (e) => {
      if (!active) return;
      if (window.ExamScene?.isActive?.() || window.VideoPlayer?.active() || window.PdfPreview?.active() || window.IncognitoBrowser?.active?.()) return;
      if (editing && !editing.armed) return;
      if (!selIds.size) return;
      if (copySelectedToClipboard(e.clipboardData, false)) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    }, true);

    document.addEventListener('cut', (e) => {
      if (!active) return;
      if (window.ExamScene?.isActive?.() || window.VideoPlayer?.active() || window.PdfPreview?.active() || window.IncognitoBrowser?.active?.()) return;
      if (editing && !editing.armed) return;
      if (!selIds.size) return;
      if (copySelectedToClipboard(e.clipboardData, true)) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    }, true);

    document.addEventListener('paste', (e) => {
      if (!active) return;
      if (window.ExamScene?.isActive?.() || window.VideoPlayer?.active() || window.PdfPreview?.active() || window.IncognitoBrowser?.active?.()) return;
      if (editing && !editing.armed) return;
      const t = e.target;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
      if (pasteFromClipboard(e.clipboardData)) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    }, true);

    window.addEventListener('resize', () => {
      if (active) applyTransform();
    });

    // 支持把 .xmind 或 .md 文件直接拖放到思维导图画布导入
    root.addEventListener('dragover', (e) => {
      if (!active) return;
      if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files')) {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
      }
    });
    root.addEventListener('drop', (e) => {
      if (!active || !e.dataTransfer || !e.dataTransfer.files || !e.dataTransfer.files.length) return;
      const paths = [];
      for (const f of e.dataTransfer.files) {
        const p = window.api?.pathForFile ? window.api.pathForFile(f) : (f.path || '');
        if (p && /\.(xmind|md|markdown|txt)$/i.test(p)) paths.push(p);
      }
      if (!paths.length) return;
      e.preventDefault();
      e.stopPropagation();
      host?.importFiles?.(paths);
    });
  }

  function open() {
    const doc = getDoc();
    if (!doc) return;
    if (active) return;
    bindEvents();
    ensureMind(doc);
    active = true;
    // 切换进入导图空间时默认不选中任何主题，防止直接按快捷键/数字键误编辑文字
    selIds.clear();
    primaryId = null;
    selRelId = null;
    relConnect = null;
    relEditing = null;
    editing = null;
    const root = rootEl();
    if (root) {
      root.hidden = false;
      root.classList.remove('rel-connecting', 'rel-cp-dragging');
    }
    document.body.classList.add('mindspace-open');
    render();
    root?.focus({ preventScroll: true });
    notifyHost();
  }

  function close() {
    if (!active) return;
    if (editing) finishEdit();
    if (relEditing) finishRelTextEdit(true);
    cancelRelationMode();
    setHoverFold(null);
    selIds.clear();
    primaryId = null;
    selRelId = null;
    clearTimeout(zoomSettleTimer);
    zoomSettleTimer = 0;
    active = false;
    spaceDown = false;
    const root = rootEl();
    if (root) {
      root.hidden = true;
      root.classList.remove('space-panning', 'dragging', 'rel-connecting', 'rel-cp-dragging');
    }
    document.body.classList.remove('mindspace-open');
    notifyHost();
  }

  function handleEscape() {
    if (!active) return false;
    if (relEditing) {
      finishRelTextEdit(false);
      return true;
    }
    if (relConnect) {
      cancelRelationMode();
      return true;
    }
    if (selRelId) {
      selRelId = null;
      render();
      return true;
    }
    if (editing && !editing.armed) {
      finishEdit();
      clearSelection();
      return true;
    }
    if (editing && editing.armed) {
      cancelArm();
      clearSelection();
      return true;
    }
    if (selIds.size > 0) {
      clearSelection();
      return true;
    }
    return false;
  }

  function toggle() {
    if (active) close();
    else open();
    return active;
  }

  function syncDoc(forceResetView) {
    const doc = getDoc();
    if (forceResetView) {
      viewInitedForDoc = null;
      lastRootPos = null;
      selIds.clear();
      primaryId = null;
    }
    if (active && doc) {
      ensureMind(doc);
      render();
    } else {
      notifyHost();
    }
  }

  function getState() {
    const doc = getDoc();
    const mind = doc && doc.mindMap;
    const f = mind && primaryId ? findNode(mind.root, primaryId) : null;
    const node = f ? f.node : null;
    return {
      active,
      skin: (mind && mind.skin) || 'vital',
      structure: (mind && mind.structure) || 'right',
      zoom: Math.round(view.z * 100),
      nodeCount: mind ? countAllNodes(mind.root) : 0,
      hasContent: C.hasFullMindContent(mind),
      selCount: selIds.size,
      canFold: !!(node && node.children && node.children.length),
      selCollapsed: !!(node && node.collapsed),
      selBold: !!(node && node.bold),
      selBg: (node && node.bg) || '',
      selColor: (node && node.color) || '',
      relationMode: !!relConnect,
      selRelId: selRelId || '',
      relationCount: Array.isArray(mind && mind.relations) ? mind.relations.length : 0,
    };
  }

  window.MindSpace = {
    init(h) { host = h; bindEvents(); },
    isActive: () => active,
    open,
    close,
    handleEscape,
    toggle,
    syncDoc,
    finishEdit,
    getState,
    setSkin,
    setStructure,
    toggleRelationMode,
    createRelation,
    deleteRelation,
    fitView: () => fitView(1.0),
    zoomBy: (f) => zoomAt(f, undefined, undefined, { immediate: true }),
    resetZoom: () => { view.z = 1; applyTransform({ immediate: true }); notifyHost(); },
    foldSelected,
    toggleBold,
    setNodeStyle,
    insertAction,
    copyMarkdown: () => {
      if (copySelectedToClipboard(null, false)) host?.toast?.('已复制 Markdown');
      else {
        const doc = getDoc();
        if (doc?.mindMap?.root && navigator.clipboard?.writeText) {
          navigator.clipboard.writeText(C.mindMarkdown(doc.mindMap.root)).then(() => host?.toast?.('已复制整张导图 Markdown')).catch(() => {});
        }
      }
    },
    pasteMarkdown: pasteMarkdownFromSystem,
  };
})();
