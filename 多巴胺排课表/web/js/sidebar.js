// 左侧模块化面板：课程积木库 & 学员名册
import { getColorById } from './palette.js';
import { formatDuration, getWeekDates } from './timeUtils.js';
import { escapeHtml } from './grid.js';

export function renderSidebar(store, callbacks) {
  const { modules, students } = store.data;
  const weekDates = getWeekDates(store.ui.weekStart);

  // 学员数徽章
  document.getElementById('studentCountBadge').textContent = String(students.length);

  // 1. 渲染课程积木列表
  const moduleListEl = document.getElementById('moduleList');
  moduleListEl.innerHTML = '';

  if (!modules.length) {
    moduleListEl.innerHTML = `<div class="empty-state">还没有课程积木<br/>点击右上角「+ 新积木」创建常用课程模板</div>`;
  } else {
    for (const mod of modules) {
      const color = getColorById(mod.colorId);
      const item = document.createElement('div');
      item.className = 'module-chip';
      item.dataset.moduleId = mod.id;
      item.style.background = color.grad;
      item.style.boxShadow = `0 5px 14px ${color.shadow}`;
      if (color.darkText) item.style.color = '#3d2a00';

      item.innerHTML = `
        <div class="module-chip-top">
          <span class="module-chip-title">${escapeHtml(mod.title)}</span>
          <span class="module-chip-dur">${formatDuration(mod.duration)}</span>
        </div>
        <div class="module-chip-meta">
          <span>${escapeHtml(mod.note || '拖到右侧排课')}</span>
          <div class="chip-actions">
            <button class="chip-act-btn" data-act="edit-mod" title="编辑积木">✎</button>
            <button class="chip-act-btn" data-act="del-mod" title="删除积木">×</button>
          </div>
        </div>
      `;

      item.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-act]');
        if (!btn) return;
        e.stopPropagation();
        if (btn.dataset.act === 'edit-mod') callbacks.onEditModule(mod);
        if (btn.dataset.act === 'del-mod') callbacks.onDeleteModule(mod);
      });

      moduleListEl.appendChild(item);
    }
  }

  // 2. 渲染学员名册
  const studentListEl = document.getElementById('studentList');
  studentListEl.innerHTML = '';
  const kw = (store.ui.studentSearch || '').trim().toLowerCase();
  const filtered = students.filter(s => {
    if (!kw) return true;
    return (
      s.name.toLowerCase().includes(kw) ||
      (s.note || '').toLowerCase().includes(kw) ||
      (s.defaultCourse || '').toLowerCase().includes(kw)
    );
  });

  if (!filtered.length) {
    studentListEl.innerHTML = `<div class="empty-state">${
      kw ? '没有匹配的学员' : '还没有学员记录<br/>排课时输入学员姓名会自动记住，也可点击「+ 新学员」添加'
    }</div>`;
  } else {
    for (const stu of filtered) {
      const color = getColorById(stu.colorId);
      const stats = store.getStudentStats(stu.name, weekDates);
      const isFiltered = store.ui.filterStudent === stu.name;

      const el = document.createElement('div');
      el.className = `student-item${isFiltered ? ' is-filtered' : ''}`;
      el.dataset.studentId = stu.id;
      el.style.setProperty('--stu-color', color.main);

      const remainText = stu.totalPackage > 0
        ? ` · 剩 ${Math.max(0, stu.totalPackage - stats.doneCount)}/${stu.totalPackage}`
        : '';

      el.innerHTML = `
        <div class="student-avatar" style="background:${color.grad};box-shadow:0 4px 10px ${color.shadow};${color.darkText ? 'color:#3d2a00;' : ''}">
          ${escapeHtml(stu.name.slice(0, 1))}
        </div>
        <div class="student-info">
          <div class="student-name-row">
            <span class="student-name">${escapeHtml(stu.name)}</span>
            <div class="chip-actions">
              <button class="chip-act-btn" data-act="edit-stu" title="编辑学员">✎</button>
              <button class="chip-act-btn" data-act="del-stu" title="删除学员">×</button>
            </div>
          </div>
          <div class="student-stats">
            <span>本周 ${stats.weekCount} 节</span>
            <span>累计 ${stats.totalCount} 节(${stats.totalHours}h)${remainText}</span>
            ${stats.totalRevenue > 0 ? `<span style="color:#b86200;">🪙¥${stats.totalRevenue}</span>` : ''}
          </div>
          ${stu.note ? `<div class="student-note">${escapeHtml(stu.note)}</div>` : ''}
        </div>
      `;

      el.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-act]');
        if (btn) {
          e.stopPropagation();
          if (btn.dataset.act === 'edit-stu') callbacks.onEditStudent(stu);
          if (btn.dataset.act === 'del-stu') callbacks.onDeleteStudent(stu);
          return;
        }
        // 点击学员卡片：切换筛选/高亮该学员课表
        callbacks.onFilterStudent(stu.name);
      });

      studentListEl.appendChild(el);
    }
  }
}
