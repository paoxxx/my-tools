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
  let viewInitedForDoc = null;
  let internalClip = null; // { nodes: [...] }
  let dragState = null;
  let hoverFoldNid = null;

  const rootEl = () => $('#mindspace');
  const vpEl = () => $('#ms-viewport');
  const canvasEl = () => $('#ms-canvas');
  const marqueeEl = () => $('#ms-marquee');
  const ghostEl = () => $('#ms-drag-ghost');

  function getDoc() { return host ? host.getDoc() : null; }
  function ensureMind(doc) {
    if (!doc) return null;
    if (!doc.mindMap || !doc.mindMap.root) doc.mindMap = C.newFullMind();
    return doc.mindMap;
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

  function applyTransform() {
    const cv = canvasEl();
    if (!cv) return;
    cv.style.transform = `translate(${Math.round(view.x)}px, ${Math.round(view.y)}px) scale(${view.z})`;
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
    applyTransform();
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
        if (k === 'Escape') { e.preventDefault(); e.stopPropagation(); cancelArm(); close(); return; }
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
    C.renderFullMind(mind, cv, { layout: m, selIds });
    applyTransform();
    armSelected();
    notifyHost();
  }

  function selectOnly(nid, keepInView = true) {
    if (editing) finishEdit();
    selIds = nid ? new Set([nid]) : new Set();
    primaryId = nid || null;
    render();
    if (keepInView && nid) ensureNodeInView(nid);
  }
  function clearSelection() {
    if (editing) finishEdit();
    setHoverFold(null);
    selIds.clear();
    primaryId = null;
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

  function zoomAt(factor, clientX, clientY) {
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
    applyTransform();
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

  function computeDropTarget(clientX, clientY, dragIds) {
    if (!curLayout) return null;
    const pt = screenToStage(clientX, clientY);
    const doc = getDoc();
    const mind = doc?.mindMap;
    if (!mind) return null;
    const dragNodes = [...dragIds].map((id) => findNode(mind.root, id)?.node).filter(Boolean);
    for (const b of curLayout.boxes) {
      if (dragIds.has(b.id)) continue;
      if (dragNodes.some((dn) => isDescendant(dn, b.id))) continue;
      const padX = 14, padY = 8;
      if (pt.x < b.x - padX || pt.x > b.x + b.w + padX || pt.y < b.y - padY || pt.y > b.y + b.h + padY) continue;
      if (b.level === 0) return { mode: 'into', box: b };
      const relY = (pt.y - b.y) / Math.max(1, b.h);
      if (relY < 0.28) return { mode: 'before', box: b };
      if (relY > 0.72) return { mode: 'after', box: b };
      return { mode: 'into', box: b };
    }
    return null;
  }

  function clearDropVisuals() {
    const cv = canvasEl();
    if (!cv) return;
    cv.querySelectorAll('.drop-into').forEach((e) => e.classList.remove('drop-into'));
    cv.querySelectorAll('.fm-drop-line').forEach((e) => e.remove());
  }

  function showDropVisuals(target) {
    clearDropVisuals();
    if (!target) return;
    const stage = canvasEl()?.querySelector('.fm-stage');
    if (!stage) return;
    if (target.mode === 'into') {
      const el = nodeEl(target.box.id);
      if (el) el.classList.add('drop-into');
    } else {
      const line = document.createElement('div');
      line.className = 'fm-drop-line';
      line.style.left = target.box.x + 'px';
      line.style.width = Math.max(80, target.box.w) + 'px';
      line.style.top = (target.mode === 'before' ? target.box.y - 4 : target.box.y + target.box.h + 2) + 'px';
      stage.appendChild(line);
    }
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
      for (const n of extracted) delete n.side;
    } else {
      const arr = tf.parent.children;
      const idx = arr.indexOf(tf.node);
      const pos = target.mode === 'before' ? idx : idx + 1;
      for (const n of extracted) {
        if (tf.node.side) n.side = tf.node.side;
        else delete n.side;
      }
      arr.splice(pos, 0, ...extracted);
    }
    primaryId = extracted[0].id;
    selIds = new Set(extracted.map((n) => n.id));
    render();
    if (host) host.commit(before);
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
        let started = false;
        let lastTarget = null;
        const mv = (ev) => {
          if (!started && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 7) return;
          if (!started) {
            started = true;
            if (editing) cancelArm();
            dragState = { dragIds };
            const gh = ghostEl();
            if (gh) {
              gh.textContent = dragIds.size > 1 ? `移动 ${dragIds.size} 个主题` : (mn.textContent.split('\n')[0] || '主题');
              gh.hidden = false;
            }
          }
          const gh = ghostEl();
          if (gh) { gh.style.left = (ev.clientX + 14) + 'px'; gh.style.top = (ev.clientY + 12) + 'px'; }
          lastTarget = computeDropTarget(ev.clientX, ev.clientY, dragIds);
          showDropVisuals(lastTarget);
        };
        const up = () => {
          window.removeEventListener('pointermove', mv);
          window.removeEventListener('pointerup', up);
          clearDropVisuals();
          const gh = ghostEl();
          if (gh) gh.hidden = true;
          if (started && lastTarget) applyDrop(dragIds, lastTarget);
          dragState = null;
        };
        window.addEventListener('pointermove', mv);
        window.addEventListener('pointerup', up);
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

    // 双击伸缩把手：恢复默认自动宽；双击节点：光标放末尾继续编辑；双击空白：适应居中
    root.addEventListener('dblclick', (e) => {
      if (!active) return;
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

    // 全局键盘：仅在导图空间打开且非其他输入框时处理
    document.addEventListener('keydown', (e) => {
      if (!active || e.isComposing) return;
      if (window.VideoPlayer?.active() || window.PdfPreview?.active()) return;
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
        e.preventDefault();
        e.stopImmediatePropagation();
        handleEscape();
        return;
      }
      if (t && t.classList?.contains('fmn') && editing && editing.armed) return;

      // 缩放与适应快捷键
      if ((e.metaKey || e.ctrlKey) && !e.altKey) {
        if (e.key === '0') { e.preventDefault(); e.stopImmediatePropagation(); fitView(1.0); return; }
        if (e.key === '=' || e.key === '+') { e.preventDefault(); e.stopImmediatePropagation(); zoomAt(1.18); return; }
        if (e.key === '-') { e.preventDefault(); e.stopImmediatePropagation(); zoomAt(1 / 1.18); return; }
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
      if (editing && !editing.armed) return;
      if (!selIds.size) return;
      if (copySelectedToClipboard(e.clipboardData, false)) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    }, true);

    document.addEventListener('cut', (e) => {
      if (!active) return;
      if (editing && !editing.armed) return;
      if (!selIds.size) return;
      if (copySelectedToClipboard(e.clipboardData, true)) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    }, true);

    document.addEventListener('paste', (e) => {
      if (!active) return;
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
    editing = null;
    const root = rootEl();
    if (root) root.hidden = false;
    document.body.classList.add('mindspace-open');
    render();
    root?.focus({ preventScroll: true });
    notifyHost();
  }

  function close() {
    if (!active) return;
    if (editing) finishEdit();
    setHoverFold(null);
    selIds.clear();
    primaryId = null;
    active = false;
    spaceDown = false;
    const root = rootEl();
    if (root) {
      root.hidden = true;
      root.classList.remove('space-panning', 'dragging');
    }
    document.body.classList.remove('mindspace-open');
    notifyHost();
  }

  function handleEscape() {
    if (!active) return false;
    if (editing && !editing.armed) {
      finishEdit();
      clearSelection();
      return true;
    }
    if (editing && editing.armed) cancelArm();
    close();
    return true;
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
    fitView: () => fitView(1.0),
    zoomBy: (f) => zoomAt(f),
    resetZoom: () => { view.z = 1; applyTransform(); notifyHost(); },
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
