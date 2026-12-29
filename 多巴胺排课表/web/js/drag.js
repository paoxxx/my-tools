// 统一 Pointer 拖拽与缩放交互引擎
// 支持：1. 左侧课程积木拖入  2. 左侧学员卡片拖入  3. 已有课程跨天移动  4. 上下边缘拉伸时长  5. 空白格框选新建
import { getColorById } from './palette.js';
import {
  minutesToTime,
  minutesToPx,
  pxToMinutes,
  snapMinutes,
  clampMinutes,
  formatDuration,
} from './timeUtils.js';

export function setupDragEngine(store, callbacks) {
  const ghostBadge = document.getElementById('dragGhostBadge');
  let activePreview = null;
  let activeDropCol = null;
  let dragState = null;

  function clearPreview() {
    if (activePreview) {
      activePreview.remove();
      activePreview = null;
    }
    if (activeDropCol) {
      activeDropCol.classList.remove('is-drop-target');
      activeDropCol = null;
    }
    ghostBadge.classList.add('hidden');
  }

  function findDayColumnAt(clientX, clientY) {
    const vp = document.getElementById('dayColumnsViewport');
    if (vp) {
      const vpRect = vp.getBoundingClientRect();
      if (clientX < vpRect.left || clientX > vpRect.right) return null;
    }
    const cols = document.querySelectorAll('.day-column');
    for (const col of cols) {
      const rect = col.getBoundingClientRect();
      if (clientX >= rect.left && clientX <= rect.right && clientY >= rect.top - 40 && clientY <= rect.bottom + 40) {
        return { col, rect };
      }
    }
    return null;
  }

  function showPreview(col, startMin, endMin, label, colorId) {
    const { startHour, hourHeight } = store.data.settings;
    const color = getColorById(colorId);

    if (activeDropCol && activeDropCol !== col) {
      activeDropCol.classList.remove('is-drop-target');
    }
    activeDropCol = col;
    col.classList.add('is-drop-target');

    if (!activePreview || activePreview.parentElement !== col) {
      if (activePreview) activePreview.remove();
      activePreview = document.createElement('div');
      activePreview.className = 'drop-preview';
      col.appendChild(activePreview);
    }

    const top = minutesToPx(startMin, startHour, hourHeight);
    const height = Math.max(20, minutesToPx(endMin, startHour, hourHeight) - top);
    activePreview.style.top = `${top}px`;
    activePreview.style.height = `${height}px`;
    activePreview.style.setProperty('--preview-color', color.main);
    activePreview.style.setProperty('--preview-bg', color.tint);
    activePreview.innerHTML = `
      <span class="drop-preview-label">${label}</span>
      <span class="drop-preview-label">${minutesToTime(startMin)}–${minutesToTime(endMin)} (${formatDuration(endMin - startMin)})</span>
    `;
  }

  function updateGhostBadge(x, y, text) {
    ghostBadge.textContent = text;
    ghostBadge.style.left = `${x}px`;
    ghostBadge.style.top = `${y}px`;
    ghostBadge.classList.remove('hidden');
  }

  // 全局 pointerdown 监听
  document.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    // 忽略按钮与输入框上的点击
    if (e.target.closest('button, input, select, textarea, .modal-card, .dropdown-menu')) return;

    const { startHour, endHour, hourHeight, snapMinutes: snap } = store.data.settings;
    const minDay = startHour * 60;
    const maxDay = endHour * 60;

    // A. 拖拽课程积木
    const modChip = e.target.closest('.module-chip');
    if (modChip) {
      const mod = store.data.modules.find(m => m.id === modChip.dataset.moduleId);
      if (!mod) return;
      dragState = {
        type: 'module',
        mod,
        startX: e.clientX,
        startY: e.clientY,
        moved: false,
        targetDate: null,
        targetStart: 0,
        targetEnd: 0,
      };
      return;
    }

    // B. 拖拽学员卡片直接排课
    const stuItem = e.target.closest('.student-item');
    if (stuItem) {
      const stu = store.data.students.find(s => s.id === stuItem.dataset.studentId);
      if (!stu) return;
      dragState = {
        type: 'student',
        student: stu,
        startX: e.clientX,
        startY: e.clientY,
        moved: false,
        targetDate: null,
        targetStart: 0,
        targetEnd: 0,
      };
      return;
    }

    // C. 拖拽已有课程的缩放手柄或整体移动
    const lessonCard = e.target.closest('.lesson-card');
    if (lessonCard) {
      const lesson = store.data.lessons.find(l => l.id === lessonCard.dataset.lessonId);
      if (!lesson) return;
      const resizeHandle = e.target.closest('.resize-handle');
      if (resizeHandle) {
        e.preventDefault();
        dragState = {
          type: resizeHandle.dataset.resize === 'top' ? 'resize-top' : 'resize-bottom',
          lesson,
          cardEl: lessonCard,
          startX: e.clientX,
          startY: e.clientY,
          moved: false,
          newStart: lesson.startMin,
          newEnd: lesson.endMin,
        };
      } else {
        const cardRect = lessonCard.getBoundingClientRect();
        dragState = {
          type: 'move',
          lesson,
          cardEl: lessonCard,
          offsetY: e.clientY - cardRect.top,
          startX: e.clientX,
          startY: e.clientY,
          moved: false,
          targetDate: lesson.date,
          targetStart: lesson.startMin,
          targetEnd: lesson.endMin,
        };
      }
      return;
    }

    // D. 在空白日期列上点击/拖拽框选新建课程
    const dayCol = e.target.closest('.day-column');
    if (dayCol) {
      const rect = dayCol.getBoundingClientRect();
      const rawMin = pxToMinutes(e.clientY - rect.top, startHour, hourHeight);
      const snappedStart = clampMinutes(Math.floor(rawMin / snap) * snap, minDay, maxDay - snap);
      dragState = {
        type: 'create',
        colEl: dayCol,
        colRect: rect,
        date: dayCol.dataset.date,
        anchorMin: snappedStart,
        startX: e.clientX,
        startY: e.clientY,
        moved: false,
        targetStart: snappedStart,
        targetEnd: Math.min(maxDay, snappedStart + Math.max(60, snap)),
      };
    }
  });

  document.addEventListener('pointermove', (e) => {
    if (!dragState) return;
    const dx = e.clientX - dragState.startX;
    const dy = e.clientY - dragState.startY;
    if (!dragState.moved && Math.hypot(dx, dy) < 5) return;

    dragState.moved = true;
    const { startHour, endHour, hourHeight, snapMinutes: snap } = store.data.settings;
    const minDay = startHour * 60;
    const maxDay = endHour * 60;

    // 边缘自动纵向滚动支持
    const scrollEl = document.getElementById('calendarScroll');
    const scrollRect = scrollEl.getBoundingClientRect();
    if (e.clientY < scrollRect.top + 36 && e.clientX > scrollRect.left) {
      scrollEl.scrollTop -= 12;
    } else if (e.clientY > scrollRect.bottom - 36 && e.clientX > scrollRect.left) {
      scrollEl.scrollTop += 12;
    }

    if (dragState.type === 'module' || dragState.type === 'student') {
      const hit = findDayColumnAt(e.clientX, e.clientY);
      const dur = dragState.type === 'module' ? dragState.mod.duration : 60;
      const label = dragState.type === 'module' ? dragState.mod.title : `👤 ${dragState.student.name}`;
      const colorId = dragState.type === 'module' ? dragState.mod.colorId : dragState.student.colorId;

      if (hit) {
        const rawMin = pxToMinutes(e.clientY - hit.rect.top, startHour, hourHeight);
        const startMin = clampMinutes(snapMinutes(rawMin, snap), minDay, maxDay - Math.min(dur, maxDay - minDay));
        const endMin = Math.min(maxDay, startMin + dur);
        dragState.targetDate = hit.col.dataset.date;
        dragState.targetStart = startMin;
        dragState.targetEnd = endMin;
        showPreview(hit.col, startMin, endMin, label, colorId);
        updateGhostBadge(e.clientX, e.clientY, `${label} · ${minutesToTime(startMin)}–${minutesToTime(endMin)}`);
      } else {
        if (activePreview) activePreview.remove();
        activePreview = null;
        dragState.targetDate = null;
        updateGhostBadge(e.clientX, e.clientY, `拖到课表排入：${label}`);
      }
      return;
    }

    if (dragState.type === 'move') {
      dragState.cardEl.classList.add('is-dragging');
      const hit = findDayColumnAt(e.clientX, e.clientY);
      const dur = dragState.lesson.endMin - dragState.lesson.startMin;
      if (hit) {
        const rawMin = pxToMinutes(e.clientY - hit.rect.top - dragState.offsetY, startHour, hourHeight);
        const startMin = clampMinutes(snapMinutes(rawMin, snap), minDay, maxDay - dur);
        const endMin = startMin + dur;
        dragState.targetDate = hit.col.dataset.date;
        dragState.targetStart = startMin;
        dragState.targetEnd = endMin;
        showPreview(hit.col, startMin, endMin, dragState.lesson.title, dragState.lesson.colorId);
        updateGhostBadge(e.clientX, e.clientY, `${minutesToTime(startMin)}–${minutesToTime(endMin)}`);
      }
      return;
    }

    if (dragState.type === 'resize-bottom' || dragState.type === 'resize-top') {
      const colEl = dragState.cardEl.closest('.day-column');
      const colRect = colEl.getBoundingClientRect();
      const rawMin = pxToMinutes(e.clientY - colRect.top, startHour, hourHeight);
      const snapped = snapMinutes(rawMin, snap);

      if (dragState.type === 'resize-bottom') {
        const newEnd = clampMinutes(snapped, dragState.lesson.startMin + snap, maxDay);
        dragState.newStart = dragState.lesson.startMin;
        dragState.newEnd = newEnd;
      } else {
        const newStart = clampMinutes(snapped, minDay, dragState.lesson.endMin - snap);
        dragState.newStart = newStart;
        dragState.newEnd = dragState.lesson.endMin;
      }
      showPreview(colEl, dragState.newStart, dragState.newEnd, dragState.lesson.title, dragState.lesson.colorId);
      updateGhostBadge(
        e.clientX,
        e.clientY,
        `${minutesToTime(dragState.newStart)}–${minutesToTime(dragState.newEnd)} (${formatDuration(dragState.newEnd - dragState.newStart)})`
      );
      return;
    }

    if (dragState.type === 'create') {
      const rect = dragState.colEl.getBoundingClientRect();
      const rawMin = pxToMinutes(e.clientY - rect.top, startHour, hourHeight);
      const curSnap = clampMinutes(snapMinutes(rawMin, snap), minDay, maxDay);
      let s = Math.min(dragState.anchorMin, curSnap);
      let en = Math.max(dragState.anchorMin + snap, curSnap);
      if (en - s < snap) en = Math.min(maxDay, s + snap);
      dragState.targetStart = s;
      dragState.targetEnd = en;
      showPreview(dragState.colEl, s, en, '新课程', 'pink');
      updateGhostBadge(e.clientX, e.clientY, `${minutesToTime(s)}–${minutesToTime(en)} (${formatDuration(en - s)})`);
    }
  });

  document.addEventListener('pointerup', () => {
    if (!dragState) return;
    const state = dragState;
    dragState = null;

    if (state.cardEl) state.cardEl.classList.remove('is-dragging');
    clearPreview();

    if (state.type === 'module' && state.moved && state.targetDate) {
      callbacks.onDropModule(state.mod, state.targetDate, state.targetStart, state.targetEnd);
      return;
    }

    if (state.type === 'student' && state.moved && state.targetDate) {
      callbacks.onDropStudent(state.student, state.targetDate, state.targetStart, state.targetEnd);
      return;
    }

    if (state.type === 'move') {
      if (state.moved && state.targetDate) {
        if (
          state.targetDate !== state.lesson.date ||
          state.targetStart !== state.lesson.startMin ||
          state.targetEnd !== state.lesson.endMin
        ) {
          callbacks.onMoveLesson(state.lesson, state.targetDate, state.targetStart, state.targetEnd);
        }
      } else {
        // 未拖动 -> 视作单击打开编辑弹窗
        callbacks.onClickLesson(state.lesson);
      }
      return;
    }

    if ((state.type === 'resize-bottom' || state.type === 'resize-top') && state.moved) {
      if (state.newStart !== state.lesson.startMin || state.newEnd !== state.lesson.endMin) {
        callbacks.onResizeLesson(state.lesson, state.newStart, state.newEnd);
      }
      return;
    }

    if (state.type === 'create') {
      if (state.moved) {
        callbacks.onRangeCreate(state.date, state.targetStart, state.targetEnd);
      }
    }
  });

  // 双击空白列直接排课
  document.getElementById('dayColumns').addEventListener('dblclick', (e) => {
    if (e.target.closest('.lesson-card')) return;
    const colEl = e.target.closest('.day-column');
    if (!colEl) return;
    const { startHour, endHour, hourHeight, snapMinutes: snap } = store.data.settings;
    const rect = colEl.getBoundingClientRect();
    const rawMin = pxToMinutes(e.clientY - rect.top, startHour, hourHeight);
    const startMin = clampMinutes(Math.floor(rawMin / snap) * snap, startHour * 60, endHour * 60 - snap);
    const endMin = Math.min(endHour * 60, startMin + Math.max(60, snap));
    callbacks.onRangeCreate(colEl.dataset.date, startMin, endMin);
  });
}
