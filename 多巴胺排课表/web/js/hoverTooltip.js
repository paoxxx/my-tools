// 鼠标悬停课程卡片时的悬浮详细信息气泡模块（大字版带时钟与底纹的时间独立区）
import { getLessonTimeStyle } from './palette.js';
import { minutesToTime, formatDuration, formatMoney } from './timeUtils.js';
import { escapeHtml } from './grid.js';

const STATUS_NAMES = {
  planned: '待上课',
  done: '✓ 已完成',
  rescheduled: '已调课',
  canceled: '请假取消',
};

export function setupHoverTooltip(store) {
  const tooltipEl = document.getElementById('lessonHoverTooltip');
  let hoverTimer = null;
  let currentLessonId = null;

  function hide() {
    clearTimeout(hoverTimer);
    hoverTimer = null;
    currentLessonId = null;
    tooltipEl.classList.add('hidden');
  }

  function showForCard(cardEl, lesson) {
    const styleInfo = getLessonTimeStyle(lesson.startMin, lesson.endMin);
    const mark = store.getMarkById(lesson.markId);
    const priceDetail = store.getLessonPricingDetail(lesson);
    const fee = priceDetail.fee;
    const dur = lesson.endMin - lesson.startMin;

    tooltipEl.innerHTML = `
      <!-- 大字版白底黑字独立时间区 -->
      <div class="tt-time-hero" style="border-color:${styleInfo.main};box-shadow:inset 5px 0 0 ${styleInfo.main}, 0 4px 12px rgba(26, 31, 54, 0.08);">
        <div class="tt-time-hero-main">
          <span class="tt-time-big">${minutesToTime(lesson.startMin)} – ${minutesToTime(lesson.endMin)}</span>
          <span class="tt-dur-chip" style="background:${styleInfo.main};color:${styleInfo.darkText ? '#1a1f36' : '#fff'};">${formatDuration(dur)}</span>
        </div>
        <div class="tt-time-hero-sub">
          <span>${lesson.date}</span>
          <span>${escapeHtml(styleInfo.badgeName)}</span>
        </div>
      </div>

      <div class="tt-header">
        <div class="tt-student">
          <span class="tt-color-dot" style="background:${styleInfo.main}"></span>
          <span>${escapeHtml(lesson.studentName ? `👤 ${lesson.studentName}` : lesson.title)}</span>
        </div>
        ${fee > 0
          ? `<span class="tt-fee">🪙 ${formatMoney(fee)}</span>`
          : `<span class="tt-fee" style="background:#f1f5f9;color:#475569;">${escapeHtml(priceDetail.label)} ¥0</span>`}
      </div>

      ${lesson.studentName ? `<div class="tt-course">📚 ${escapeHtml(lesson.title)}</div>` : ''}

      <div class="tt-meta">
        <span class="tt-badge" style="border-left:3.5px solid ${styleInfo.main};">${escapeHtml(priceDetail.ruleDesc)}</span>
        <span class="tt-badge">${STATUS_NAMES[lesson.status] || '待上课'}</span>
      </div>

      ${mark ? `
        <div class="tt-mark" style="--mark-color:${mark.color}">
          <span>${escapeHtml(mark.emoji || '⚡')}</span>
          <span>特殊标记：${escapeHtml(mark.name)}</span>
        </div>
      ` : ''}

      ${lesson.note ? `<div class="tt-note">📝 ${escapeHtml(lesson.note)}</div>` : ''}
      <div class="tt-hint">单击编辑详情 · 右键添加/切换荧光特殊标记</div>
    `;

    tooltipEl.classList.remove('hidden');

    const cardRect = cardEl.getBoundingClientRect();
    const ttRect = tooltipEl.getBoundingClientRect();
    let left = cardRect.right + 12;
    if (left + ttRect.width > window.innerWidth - 12) {
      left = cardRect.left - ttRect.width - 12;
    }
    if (left < 12) left = 12;

    let top = cardRect.top;
    if (top + ttRect.height > window.innerHeight - 14) {
      top = window.innerHeight - ttRect.height - 14;
    }
    if (top < 62) top = 62;

    tooltipEl.style.left = `${left}px`;
    tooltipEl.style.top = `${top}px`;
  }

  document.addEventListener('mouseover', (e) => {
    const cardEl = e.target.closest('.lesson-card');
    if (!cardEl) {
      if (currentLessonId) hide();
      return;
    }
    if (cardEl.classList.contains('is-dragging') || !document.getElementById('dragGhostBadge').classList.contains('hidden')) {
      hide();
      return;
    }
    const id = cardEl.dataset.lessonId;
    if (id === currentLessonId) return;

    clearTimeout(hoverTimer);
    currentLessonId = id;
    hoverTimer = setTimeout(() => {
      const lesson = store.data.lessons.find(l => l.id === id);
      if (!lesson || !document.body.contains(cardEl)) return;
      showForCard(cardEl, lesson);
    }, 170);
  });

  document.addEventListener('pointerdown', hide);
  document.addEventListener('contextmenu', hide);
  document.getElementById('calendarScroll')?.addEventListener('scroll', hide, { passive: true });
}
