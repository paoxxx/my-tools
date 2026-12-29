/* 悬浮层基础：计时器、题本、考场视频共用
   在 Note Pro 窗口内部悬浮（腾讯会议只共享窗口也能看到）；整块拖动、右下角伸缩、点一下置顶、
   位置和大小按窗口比例记住，窗口变化时自动拉回屏幕内。界面上不写中文，只用图标。 */
(function () {
  const panels = {};
  const order = [];       // 层级：越靠后越在上面
  const listeners = [];
  const Z0 = 12;          // 比顶栏（20）低，工具栏永远在最上面
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const pref = (k, v) => (window.Store ? window.Store.pref(k, v) : null);

  function boundsConfig(o) {
    const W = window.innerWidth, H = window.innerHeight;
    const inset = Number.isFinite(o.edgeInset) ? o.edgeInset : null;
    const maxW = o.maxFull ? Math.max(o.minW || 90, W - (inset != null ? inset * 2 : 8)) : W * 0.95;
    const maxH = o.maxFull ? Math.max(o.minH || 44, H - (inset != null ? inset * 2 : 8)) : H * 0.95;
    const minW = Math.min(o.minW || 120, maxW);
    const minH = Math.min(o.minH || 60, maxH);
    const topInset = inset != null ? inset : 40;
    const bottomInset = inset != null ? inset : (o.contain ? 8 : 40);
    return { W, H, inset, minW, minH, maxW, maxH, topInset, bottomInset };
  }

  function layout(P) {
    const W = window.innerWidth, H = window.innerHeight, o = P.o;
    if (o.full) {
      P.x = 0; P.y = 0; P.w = W; P.h = H;
      const s = P.el.style;
      s.left = '0px'; s.top = '0px'; s.width = W + 'px'; s.height = H + 'px';
      if (o.onResize) o.onResize(P.el, P.w, P.h);
      return;
    }
    const bc = boundsConfig(o);
    P.w = clamp(P.w, bc.minW, bc.maxW);
    P.h = o.aspect ? P.w * o.aspect : clamp(P.h, bc.minH, bc.maxH);
    const xLo = bc.inset != null ? bc.inset : (o.contain ? 8 : 60 - P.w);
    const xHi = bc.inset != null ? Math.max(bc.inset, W - P.w - bc.inset) : (o.contain ? W - P.w - 8 : W - 60);
    P.x = clamp(P.x, xLo, xHi);
    const bottomInset = bc.inset != null ? bc.inset : (o.contain ? 8 + (o.outsetBottomRatio || 0) * P.w : 40);
    P.y = clamp(P.y, bc.topInset, Math.max(bc.topInset, H - P.h - bottomInset));
    const s = P.el.style;
    s.left = P.x + 'px'; s.top = P.y + 'px'; s.width = P.w + 'px'; s.height = P.h + 'px';
    if (o.em) s.fontSize = (P.w / o.em) + 'px';
    if (o.onResize) o.onResize(P.el, P.w, P.h);
  }
  function save(P) {
    if (P.o.full) return;
    const W = window.innerWidth, H = window.innerHeight;
    pref('float:' + P.id, { fx: P.x / W, fy: P.y / H, fw: P.w / W, fh: P.h / H });
  }
  function front(P) {
    const i = order.indexOf(P.id);
    if (i >= 0) order.splice(i, 1);
    order.push(P.id);
    // 考场场景永远是背景层；题本和计时器只在各自的前景层内改变先后。
    order.slice().sort((a, b) => (panels[a].o.layer || 0) - (panels[b].o.layer || 0))
      .forEach((id, k) => { panels[id].el.style.zIndex = Z0 + k; });
  }
  function emit() { listeners.forEach((f) => { try { f(); } catch (e) { /* 忽略 */ } }); }

  function create(id, o) {
    const el = document.createElement('div');
    el.className = 'fpanel off' + (o.cls ? ' ' + o.cls : '');
    el.id = 'fp-' + id;
    el.appendChild(o.content);
    const grip = document.createElement('div');
    grip.className = 'fgrip';
    grip.dataset.dir = 'se';
    el.appendChild(grip);
    if (o.edgeResize && !o.full && !o.aspect) {
      for (const dir of ['n', 's', 'w', 'e', 'nw', 'ne', 'sw']) {
        const h = document.createElement('div');
        h.className = 'fedge fedge-' + dir;
        h.dataset.dir = dir;
        el.appendChild(h);
      }
    }
    document.body.appendChild(el);

    const W = window.innerWidth, H = window.innerHeight;
    const g = pref('float:' + id);
    const P = { id, el, o, vis: false, dragged: false };
    P.w = g ? g.fw * W : o.w;
    P.h = g ? g.fh * H : (o.aspect ? o.w * o.aspect : o.h);
    P.x = g ? g.fx * W : W - P.w - 24;
    P.y = g ? g.fy * H : 84;
    panels[id] = P;
    order.push(id);
    layout(P);

    // 拖动刚结束时，吞掉紧跟着的那次点击，免得拖一下就按到按钮
    el.addEventListener('click', (e) => { if (P.dragged) { e.stopPropagation(); e.preventDefault(); } }, true);

    el.addEventListener('pointerdown', (e) => {
      front(P);
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (o.full) return;
      const sx = e.clientX, sy = e.clientY;
      const resizeHandle = e.target === grip ? grip : (e.target.closest && e.target.closest('.fedge'));
      if (resizeHandle) {
        e.preventDefault();
        const dir = resizeHandle.dataset.dir || 'se';
        const sw = P.w, sh = P.h, ox = P.x, oy = P.y;
        const right = ox + sw, bottom = oy + sh;
        const hasE = dir.includes('e'), hasW = dir.includes('w');
        const hasS = dir.includes('s'), hasN = dir.includes('n');
        const move = (m) => {
          const dx = m.clientX - sx, dy = m.clientY - sy;
          if (o.aspect) {
            P.w = sw + Math.max(dx, dy / o.aspect);
          } else {
            const bc = boundsConfig(o);
            const minX = bc.inset != null ? bc.inset : (o.contain ? 8 : 60 - bc.maxW);
            const minY = bc.topInset;
            if (hasE) P.w = clamp(sw + dx, bc.minW, Math.min(bc.maxW, bc.W - ox - (bc.inset != null ? bc.inset : 0)));
            else if (hasW) {
              const nw = clamp(sw - dx, bc.minW, Math.min(bc.maxW, right - minX));
              P.w = nw;
              P.x = right - nw;
            }
            if (hasS) P.h = clamp(sh + dy, bc.minH, Math.min(bc.maxH, bc.H - oy - (bc.inset != null ? bc.inset : 0)));
            else if (hasN) {
              const nh = clamp(sh - dy, bc.minH, Math.min(bc.maxH, bottom - minY));
              P.h = nh;
              P.y = bottom - nh;
            }
          }
          layout(P);
        };
        const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); save(P); };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
        return;
      }
      if (e.target.closest('button, input, textarea, select, [data-nodrag]')) return;
      e.preventDefault();
      const ox = P.x, oy = P.y;
      let moved = false;
      const move = (m) => {
        const dx = m.clientX - sx, dy = m.clientY - sy;
        if (!moved && Math.abs(dx) + Math.abs(dy) < 4) return;
        moved = true;
        P.x = ox + dx; P.y = oy + dy;
        layout(P);
      };
      const up = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        if (moved) { save(P); P.dragged = true; setTimeout(() => { P.dragged = false; }, 0); }
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
    });
    return P;
  }

  window.addEventListener('resize', () => {
    const W = window.innerWidth, H = window.innerHeight;
    for (const id in panels) {
      const P = panels[id], g = pref('float:' + id);
      if (g) { P.x = g.fx * W; P.y = g.fy * H; P.w = g.fw * W; P.h = g.fh * H; }
      layout(P);
    }
  });

  window.Float = {
    create,
    show(id) { const P = panels[id]; if (!P) return; P.vis = true; P.el.classList.remove('off'); layout(P); front(P); if (P.o.onShow) P.o.onShow(P.el); emit(); },
    hide(id) { const P = panels[id]; if (!P) return; P.vis = false; P.el.classList.add('off'); if (P.o.onHide) P.o.onHide(P.el); emit(); },
    toggle(id) { const P = panels[id]; if (!P) return; if (P.vis) window.Float.hide(id); else window.Float.show(id); },
    raise(id) { const P = panels[id]; if (P) front(P); },
    isVisible(id) { return !!(panels[id] && panels[id].vis); },
    onChange(fn) { listeners.push(fn); },
  };
})();
