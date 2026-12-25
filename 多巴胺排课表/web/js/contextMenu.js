// 右键快捷荧光特殊标记（按用户自定义排序展示）与课程操作菜单
import { escapeHtml } from './grid.js';

export function setupContextMenu(store, callbacks) {
  const menuEl = document.getElementById('contextMenu');
  let activeTarget = null;

  function hide() {
    menuEl.classList.add('hidden');
    menuEl.innerHTML = '';
    activeTarget = null;
  }

  function positionMenu(x, y) {
    menuEl.classList.remove('hidden');
    const rect = menuEl.getBoundingClientRect();
    const left = Math.min(window.innerWidth - rect.width - 10, Math.max(10, x));
    const top = Math.min(window.innerHeight - rect.height - 10, Math.max(10, y));
    menuEl.style.left = `${left}px`;
    menuEl.style.top = `${top}px`;
  }

  document.addEventListener('contextmenu', (e) => {
    const lessonCard = e.target.closest('.lesson-card');
    if (lessonCard) {
      e.preventDefault();
      const lesson = store.data.lessons.find(l => l.id === lessonCard.dataset.lessonId);
      if (!lesson) return;
      activeTarget = { type: 'lesson', item: lesson };

      const marks = store.data.marks || [];
      menuEl.innerHTML = `
        <div class="ctx-section-title">⚡ 荧光粗框特殊标记（按你的排序）</div>
        <div class="ctx-mark-list">
          ${marks.map(m => `
            <button type="button" class="ctx-mark-btn${lesson.markId === m.id ? ' active' : ''}" data-ctx-mark="${m.id}">
              <span class="ctx-mark-ring" style="--mk-color:${m.color}"></span>
              <span>${escapeHtml(m.emoji || '⚡')} ${escapeHtml(m.name)}</span>
            </button>
          `).join('')}
          ${lesson.markId ? `
            <button type="button" class="ctx-mark-btn" data-ctx-mark="">
              <span style="width:18px;text-align:center;">○</span>
              <span style="color:#64748b;">清除特殊标记</span>
            </button>
          ` : ''}
        </div>
        <button class="ctx-item" data-ctx-act="manage-marks" style="font-size:11.5px;color:#6d28d9;">🎛️ 编辑荧光色 / 调整排序…</button>
        <div class="ctx-divider"></div>
        <button class="ctx-item" data-ctx-act="edit">✏️ 编辑课程与费用</button>
        <button class="ctx-item" data-ctx-act="toggle-done">${lesson.status === 'done' ? '↩️ 恢复为待上课' : '✅ 打卡标记已上'}</button>
        <button class="ctx-item" data-ctx-act="duplicate">⧉ 复制一节</button>
        <button class="ctx-item is-danger" data-ctx-act="delete">🗑️ 删除此课程</button>
      `;
      positionMenu(e.clientX, e.clientY);
      return;
    }

    hide();
  });

  menuEl.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!activeTarget) return;

    const markBtn = e.target.closest('[data-ctx-mark]');
    if (markBtn) {
      const markId = markBtn.dataset.ctxMark;
      store.updateLesson(activeTarget.item.id, { markId });
      const mk = store.getMarkById(markId);
      callbacks.onToast(mk ? `⚡ 已打上荧光标记：${mk.name}` : '已清除特殊标记', 'pink');
      hide();
      return;
    }

    const actBtn = e.target.closest('[data-ctx-act]');
    if (!actBtn) return;
    const act = actBtn.dataset.ctxAct;
    const { item } = activeTarget;
    hide();

    if (act === 'manage-marks') {
      callbacks.onManageMarks();
    } else if (act === 'edit') {
      callbacks.onEditLesson(item);
    } else if (act === 'toggle-done') {
      const next = item.status === 'done' ? 'planned' : 'done';
      store.updateLesson(item.id, { status: next });
      callbacks.onToast(next === 'done' ? `✓ 已打卡：${item.title}` : '已恢复待上课', 'success');
    } else if (act === 'duplicate') {
      store.duplicateLesson(item.id);
      callbacks.onToast(`已复制：${item.title}`, 'pink');
    } else if (act === 'delete') {
      store.deleteLesson(item.id);
      callbacks.onToast(`已删除：${item.title}（⌘Z可撤销）`);
    }
  });

  document.addEventListener('click', hide);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') hide();
  });
}
