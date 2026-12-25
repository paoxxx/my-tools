// 7列单周精细日程表 + 8色2小时时间专享彩虹(08:30–23:30，支持档内淡化与跨档过渡) + 大字时钟底纹时间区 + 纵向多周日历地图
import {
  TIME_RAINBOW_BLOCKS,
  PRIME_START_MIN,
  PRIME_END_MIN,
  getLessonTimeStyle,
  buildContinuousRainbowCss,
} from './palette.js';
import {
  getWeekDates,
  formatWeekRange,
  minutesToTime,
  minutesToPx,
  computeOverlapLayout,
  formatMoney,
  addDays,
  formatDateISO,
  getMondayOfWeek,
  pad2,
} from './timeUtils.js';

const STATUS_LABELS = {
  planned: '',
  done: '✓ 已上',
  rescheduled: '调课',
  canceled: '请假',
};

// 生成某一天内时间段色带（不常用灰底 + 8档每2小时彩虹色带）
function buildTimeBands(startHour, endHour, hourHeight, isAxis = false) {
  const minDay = startHour * 60;
  const maxDay = endHour * 60;
  const frag = document.createDocumentFragment();
  const baseClass = isAxis ? 'axis-band' : 'col-time-band';

  // 早间不常用灰色时段：startHour:00 -> 08:30
  if (minDay < PRIME_START_MIN) {
    const segEnd = Math.min(maxDay, PRIME_START_MIN);
    if (segEnd > minDay) {
      const top = minutesToPx(minDay, startHour, hourHeight);
      const h = minutesToPx(segEnd, startHour, hourHeight) - top;
      const el = document.createElement('div');
      el.className = `${baseClass} is-off`;
      el.style.top = `${top}px`;
      el.style.height = `${h}px`;
      frag.appendChild(el);
    }
  }

  // 常用 08:30 -> 23:30 整段柔和连续彩虹色带（相邻小时自然渐变过渡，无突兀硬切）
  const primeStart = Math.max(minDay, PRIME_START_MIN);
  const primeEnd = Math.min(maxDay, PRIME_END_MIN);
  if (primeEnd > primeStart) {
    const top = minutesToPx(primeStart, startHour, hourHeight);
    const h = minutesToPx(primeEnd, startHour, hourHeight) - top;
    const el = document.createElement('div');
    el.className = `${baseClass} is-prime-smooth`;
    el.style.top = `${top}px`;
    el.style.height = `${h}px`;
    el.style.background = buildContinuousRainbowCss(isAxis ? 0.14 : 0.085);
    if (isAxis) {
      const bar = document.createElement('div');
      bar.className = 'axis-rainbow-bar';
      bar.style.background = buildContinuousRainbowCss(1);
      el.appendChild(bar);
    }
    frag.appendChild(el);
  }

  // 深夜不常用灰色时段：23:30 -> endHour:00
  if (maxDay > PRIME_END_MIN) {
    const segStart = Math.max(minDay, PRIME_END_MIN);
    if (maxDay > segStart) {
      const top = minutesToPx(segStart, startHour, hourHeight);
      const h = minutesToPx(maxDay, startHour, hourHeight) - top;
      const el = document.createElement('div');
      el.className = `${baseClass} is-off`;
      el.style.top = `${top}px`;
      el.style.height = `${h}px`;
      frag.appendChild(el);
    }
  }

  return frag;
}

const BLOCK_ANCHOR_MINS = new Set([
  ...TIME_RAINBOW_BLOCKS.map(b => b.startMin),
  PRIME_END_MIN,
]);

export function renderCalendar(store, callbacks) {
  const { settings, lessons } = store.data;
  const weekDates = getWeekDates(store.ui.weekStart);
  const { startHour, endHour, hourHeight, gridStepMinutes } = settings;
  const totalHours = Math.max(1, endHour - startHour);
  const totalHeight = totalHours * hourHeight;

  document.documentElement.style.setProperty('--hour-height', `${hourHeight}px`);

  updateHeaderWeekStats(store, weekDates);

  const filterName = store.ui.filterStudent;
  const isoSet = new Set(weekDates.map(d => d.iso));
  const weekLessonsAll = lessons.filter(l => isoSet.has(l.date));

  // 1. 渲染 7 列吸顶表头（日期上方带当日金币收入）
  const dayHeadersEl = document.getElementById('dayHeaders');
  dayHeadersEl.innerHTML = '';

  for (const day of weekDates) {
    const dayLessons = weekLessonsAll.filter(
      l => l.date === day.iso && l.status !== 'canceled' && (!filterName || l.studentName === filterName)
    );
    const dailyRev = store.getDailyRevenue(day.iso, filterName);
    const revClass = dailyRev <= 0 ? 'is-zero' : (dailyRev >= 1500 ? 'is-high' : '');

    const cell = document.createElement('div');
    cell.className = `day-header-cell${day.isToday ? ' is-today' : ''}${day.isWeekend ? ' is-weekend' : ''}`;
    cell.dataset.date = day.iso;
    cell.innerHTML = `
      <button type="button" class="day-revenue-badge ${revClass}" data-open-ledger="${day.iso}" title="当日预计收入（点击查看记账本）">
        <span>🪙</span><span>${formatMoney(dailyRev)}</span>
      </button>
      <div class="day-top-meta">
        <span class="day-name">${day.weekday}</span>
        ${dayLessons.length ? `<span class="day-count">${dayLessons.length}节</span>` : ''}
      </div>
      <div class="day-date-row">
        <span class="day-num">${day.dayNum === 1 ? `${day.month}/1` : day.dayNum}</span>
      </div>
    `;

    cell.querySelector('[data-open-ledger]')?.addEventListener('click', (e) => {
      e.stopPropagation();
      callbacks.onOpenLedger?.(day.iso);
    });

    dayHeadersEl.appendChild(cell);
  }

  // 2. 渲染左侧纵向时间轴（8色2小时彩虹带 + 备选灰底 + 放大刻度文字）
  const calendarCanvas = document.getElementById('calendarCanvas');
  calendarCanvas.style.height = `${totalHeight}px`;

  const timeAxisEl = document.getElementById('timeAxis');
  timeAxisEl.style.height = `${totalHeight}px`;
  timeAxisEl.innerHTML = '';
  timeAxisEl.appendChild(buildTimeBands(startHour, endHour, hourHeight, true));

  const safeGridStep = Math.max(10, Math.min(60, Number(gridStepMinutes) || 30));
  for (let m = startHour * 60; m <= endHour * 60; m += safeGridStep) {
    const isAnchor = BLOCK_ANCHOR_MINS.has(m);
    const isFullHour = m % 60 === 0;
    const isHalfHour = m % 60 === 30;
    if (!isAnchor && !isFullHour && !isHalfHour && hourHeight < 110) continue;
    if (m === startHour * 60 && !isFullHour) continue;

    const top = minutesToPx(m, startHour, hourHeight);
    const tick = document.createElement('div');
    const isOff = m < PRIME_START_MIN || m > PRIME_END_MIN;
    tick.className = [
      'time-tick-label',
      isAnchor ? 'is-anchor' : (isFullHour ? '' : 'is-sub'),
      isOff ? 'is-off' : '',
    ].filter(Boolean).join(' ');
    tick.style.top = `${Math.max(10, Math.min(totalHeight - 10, top))}px`;
    const h = Math.floor(m / 60);
    const mm = m % 60;
    tick.textContent = `${pad2(h)}:${pad2(mm)}`;
    timeAxisEl.appendChild(tick);
  }

  // 3. 渲染 7 列日期网格与课程卡片
  const dayColumnsEl = document.getElementById('dayColumns');
  dayColumnsEl.innerHTML = '';

  for (const day of weekDates) {
    const colEl = document.createElement('div');
    colEl.className = `day-column${day.isToday ? ' is-today' : ''}${day.isWeekend ? ' is-weekend' : ''}`;
    colEl.dataset.date = day.iso;
    colEl.style.height = `${totalHeight}px`;

    // 背景时间段色带（不常用灰底 + 8色2小时彩虹微底）
    colEl.appendChild(buildTimeBands(startHour, endHour, hourHeight, false));

    // 每日列内每小时纯数字时间底纹（如 08、09、10 … 23，方便远离左侧轴的周中/周末一眼辨识小时）
    for (let h = startHour; h < endHour; h++) {
      const wm = document.createElement('div');
      wm.className = 'col-hour-watermark';
      wm.style.top = `${minutesToPx(h * 60, startHour, hourHeight)}px`;
      wm.style.height = `${hourHeight}px`;
      wm.textContent = pad2(h);
      colEl.appendChild(wm);
    }

    // 横向网格线（每2小时彩虹分界线清晰标出）
    for (let m = startHour * 60; m < endHour * 60; m += safeGridStep) {
      if (m === startHour * 60) continue;
      const line = document.createElement('div');
      const isPrimeBoundary = m === PRIME_START_MIN || m === PRIME_END_MIN;
      const isBlockBoundary = BLOCK_ANCHOR_MINS.has(m) && !isPrimeBoundary;
      line.className = `grid-line ${
        isPrimeBoundary ? 'prime-edge' : (isBlockBoundary ? 'block-edge' : (m % 60 === 0 ? 'hour' : 'sub'))
      }`;
      line.style.top = `${minutesToPx(m, startHour, hourHeight)}px`;
      colEl.appendChild(line);
    }

    const dayLessons = weekLessonsAll.filter(l => l.date === day.iso);
    const positioned = computeOverlapLayout(dayLessons);

    for (const { lesson, col, totalCols, hasConflict } of positioned) {
      const top = minutesToPx(lesson.startMin, startHour, hourHeight);
      const bottom = minutesToPx(lesson.endMin, startHour, hourHeight);
      const height = Math.max(48, bottom - top - 3);

      // 8色2小时彩虹动态计算：满档饱满、档内短课渐淡、跨档丝滑双色交叉过渡
      const styleInfo = getLessonTimeStyle(lesson.startMin, lesson.endMin);
      const mark = store.getMarkById(lesson.markId);

      const widthPct = 100 / totalCols;
      const leftPct = col * widthPct;
      const fee = store.getLessonFee(lesson);

      const card = document.createElement('div');
      const isCompact = height < 84;
      const isDimmed = Boolean(filterName && lesson.studentName !== filterName);
      card.className = [
        'lesson-card',
        isCompact ? 'is-compact' : '',
        lesson.status === 'done' ? 'is-done' : '',
        isDimmed ? 'is-dimmed' : '',
        styleInfo.darkText ? 'is-dark-text' : '',
        styleInfo.mode === 'cross' ? 'is-cross-slot' : '',
        mark ? 'has-fluo-mark' : '',
      ].filter(Boolean).join(' ');

      card.dataset.lessonId = lesson.id;
      card.style.top = `${top + 1}px`;
      card.style.height = `${height}px`;
      card.style.left = `calc(${leftPct}% + 3px)`;
      card.style.width = `calc(${widthPct}% - 6px)`;
      card.style.setProperty('--c-main', styleInfo.main);
      card.style.setProperty('--c-grad', styleInfo.grad);
      card.style.setProperty('--c-shadow', styleInfo.shadow);
      if (mark) {
        card.style.setProperty('--mark-color', mark.color);
        card.style.setProperty('--mark-text', mark.textColor || '#1a1f36');
      }

      const timeRangeText = `${minutesToTime(lesson.startMin)}–${minutesToTime(lesson.endMin)}`;
      const statusText = STATUS_LABELS[lesson.status] || '';
      const primaryName = lesson.studentName ? `👤 ${lesson.studentName}` : lesson.title;
      const showSubTitle = Boolean(lesson.studentName && lesson.title && height >= 92);

      // 卡片核心结构：顶部100%留给白底黑字大号时间区（去emoji）+ 大号学员名；杂项按钮悬浮移至右下角
      card.innerHTML = `
        <div class="resize-handle top" data-resize="top" title="拖动调整开始时间"></div>
        <div class="lesson-head">
          <div class="lesson-time-plate">
            <span class="lt-range">${timeRangeText}</span>
          </div>
        </div>
        <div class="lesson-primary-line">
          <span class="lesson-student-main">${escapeHtml(primaryName)}</span>
          ${mark ? `<span class="lesson-mark-chip" title="${escapeHtml(mark.name)}">${escapeHtml(mark.emoji || '⚡')}</span>` : ''}
        </div>
        ${showSubTitle ? `<div class="lesson-sub-title">${escapeHtml(lesson.title)}</div>` : ''}
        ${height >= 116 ? `
          <div class="lesson-student-row">
            ${fee > 0 ? `<span class="lesson-fee-pill">🪙${formatMoney(fee)}</span>` : ''}
            ${hasConflict ? `<span class="lesson-conflict-tag">⚠️撞课</span>` : ''}
            ${statusText ? `<span class="lesson-status-tag">${statusText}</span>` : ''}
          </div>
          ${lesson.note && height >= 146 ? `<div class="lesson-note">${escapeHtml(lesson.note)}</div>` : ''}
        ` : (hasConflict ? `<span class="lesson-conflict-tag" style="align-self:flex-start;">⚠️撞课</span>` : '')}
        <div class="lesson-quick-btns">
          <button class="lesson-qbtn" data-act="toggle-done" title="${lesson.status === 'done' ? '取消已上' : '打卡标记已上'}">✓</button>
          <button class="lesson-qbtn" data-act="duplicate" title="复制一节">⧉</button>
          <button class="lesson-qbtn" data-act="delete" title="删除">×</button>
        </div>
        <div class="resize-handle bottom" data-resize="bottom" title="拖动调整课程时长"></div>
      `;

      card.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-act]');
        if (!btn) return;
        e.stopPropagation();
        const act = btn.dataset.act;
        if (act === 'toggle-done') callbacks.onToggleDone(lesson);
        else if (act === 'duplicate') callbacks.onDuplicate(lesson);
        else if (act === 'delete') callbacks.onDelete(lesson);
      });

      colEl.appendChild(card);
    }

    dayColumnsEl.appendChild(colEl);
  }

  updateNowIndicator(store, weekDates);
}

// 渲染「纵向多周日历地图」（双指捏合缩小进入）
export function renderCalendarMap(store, weeksBefore, weeksAfter, onSelectWeek) {
  const listEl = document.getElementById('mapWeeksList');
  listEl.innerHTML = '';

  const anchorMonday = store.ui.weekStart;
  const realThisMondayIso = formatDateISO(getMondayOfWeek(new Date()));
  const anchorIso = formatDateISO(anchorMonday);
  const { startHour, endHour } = store.data.settings;
  const spanMins = Math.max(60, (endHour - startHour) * 60);
  const filterName = store.ui.filterStudent;

  for (let w = -weeksBefore; w <= weeksAfter; w++) {
    const monday = addDays(anchorMonday, w * 7);
    const mondayIso = formatDateISO(monday);
    const weekDates = getWeekDates(monday);
    const isoSet = new Set(weekDates.map(d => d.iso));

    const weekLessons = store.data.lessons.filter(
      l => isoSet.has(l.date) && l.status !== 'canceled' && (!filterName || l.studentName === filterName)
    );
    const totalMins = weekLessons.reduce((s, l) => s + (l.endMin - l.startMin), 0);
    const totalRev = weekLessons.reduce((s, l) => s + store.getLessonFee(l), 0);

    let tagText = '';
    if (mondayIso === realThisMondayIso) tagText = '本周';
    else if (mondayIso === formatDateISO(addDays(getMondayOfWeek(new Date()), -7))) tagText = '上一周';
    else if (mondayIso === formatDateISO(addDays(getMondayOfWeek(new Date()), 7))) tagText = '下一周';
    else if (mondayIso === anchorIso) tagText = '当前查看';

    const card = document.createElement('div');
    card.className = `map-week-card${mondayIso === anchorIso ? ' is-current-week' : ''}`;
    card.dataset.weekMonday = mondayIso;

    card.innerHTML = `
      <div class="map-week-head">
        <div class="map-week-title">
          <span>${formatWeekRange(weekDates)}</span>
          ${tagText ? `<span class="map-week-tag${tagText === '本周' ? '' : ' is-other'}">${tagText}</span>` : ''}
        </div>
        <div class="map-week-stats">
          <span class="stat-pill">${weekLessons.length} 节 · ${(totalMins / 60).toFixed(totalMins % 60 === 0 ? 0 : 1)}h</span>
          <span class="coin-stat-pill" style="padding:2px 8px;font-size:11px;">🪙 ${formatMoney(totalRev)}</span>
        </div>
      </div>
      <div class="map-days-grid">
        ${weekDates.map(day => {
          const dayItems = weekLessons
            .filter(l => l.date === day.iso)
            .sort((a, b) => a.startMin - b.startMin);
          const dayRev = store.getDailyRevenue(day.iso, filterName);
          return `
            <div class="map-day-cell${day.isToday ? ' is-today' : ''}">
              <div class="map-day-head">
                <span>${day.weekday} ${day.month}/${day.dayNum}</span>
                ${dayRev > 0 ? `<span class="map-day-rev">🪙${formatMoney(dayRev)}</span>` : ''}
              </div>
              <div class="map-day-track">
                ${dayItems.map(l => {
                  const styleInfo = getLessonTimeStyle(l.startMin, l.endMin);
                  const mark = store.getMarkById(l.markId);
                  const topPct = Math.max(0, ((l.startMin - startHour * 60) / spanMins) * 100);
                  const hPct = Math.max(8, ((l.endMin - l.startMin) / spanMins) * 100);
                  const label = l.studentName ? `${minutesToTime(l.startMin)} ${l.studentName}` : l.title;
                  const markBorder = mark ? `box-shadow:inset 0 0 0 2px ${mark.color};` : '';
                  return `<div class="map-mini-block" style="top:${topPct}%;height:${hPct}%;background:${styleInfo.grad};${styleInfo.darkText ? 'color:#2d1f00;' : ''}${markBorder}" title="${escapeHtml(label)}">${escapeHtml(label)}</div>`;
                }).join('')}
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `;

    card.addEventListener('click', () => {
      onSelectWeek(monday);
    });

    listEl.appendChild(card);
  }
}

export function updateHeaderWeekStats(store, weekDates) {
  const weekRangeEl = document.getElementById('weekRangeLabel');
  weekRangeEl.textContent = formatWeekRange(weekDates);

  const isoSet = new Set(weekDates.map(d => d.iso));
  const filterName = store.ui.filterStudent;
  const counted = store.data.lessons.filter(l => {
    if (!isoSet.has(l.date) || l.status === 'canceled') return false;
    if (filterName && l.studentName !== filterName) return false;
    return true;
  });
  const totalMins = counted.reduce((sum, l) => sum + (l.endMin - l.startMin), 0);
  const totalHoursText = (totalMins / 60).toFixed(totalMins % 60 === 0 ? 0 : 1);
  const totalRev = counted.reduce((sum, l) => sum + store.getLessonFee(l), 0);

  document.getElementById('weekStatPill').textContent = `本周 ${counted.length} 节 · ${totalHoursText}h`;
  document.getElementById('weekRevenueText').textContent = formatMoney(totalRev);
}

export function updateNowIndicator(store, weekDates = getWeekDates(store.ui.weekStart)) {
  const el = document.getElementById('nowIndicator');
  const hasToday = weekDates.some(d => d.isToday);
  if (!hasToday) {
    el.classList.add('hidden');
    return;
  }
  const now = new Date();
  const mins = now.getHours() * 60 + now.getMinutes();
  const { startHour, endHour, hourHeight } = store.data.settings;
  if (mins < startHour * 60 || mins > endHour * 60) {
    el.classList.add('hidden');
    return;
  }
  el.classList.remove('hidden');
  el.style.top = `${minutesToPx(mins, startHour, hourHeight)}px`;
}

export function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
