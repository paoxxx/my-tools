// 横向21天齿轮缓冲排课表 + Apple 日历风格连续整月视图（周一至周日）渲染引擎
import {
  TIME_RAINBOW_BLOCKS,
  PRIME_START_MIN,
  PRIME_END_MIN,
  getLessonTimeStyle,
  buildContinuousRainbowCss,
} from './palette.js';
import {
  getDayRange,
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

export const BUFFER_DAYS = 7; // 左右各预渲染 7 天，共 21 天连续齿轮缓冲轨道
let currentColWidth = 150;

export function getGearColWidth() {
  const vp = document.getElementById('dayColumnsViewport') || document.getElementById('dayHeadersViewport');
  const vpW = vp ? vp.clientWidth : Math.max(700, window.innerWidth - 76);
  currentColWidth = Math.max(100, vpW / 7);
  return currentColWidth;
}

export function applyGearTransform(offsetPx = 0, withTransition = false) {
  const headersTrack = document.getElementById('dayHeaders');
  const colsTrack = document.getElementById('dayColumns');
  if (!headersTrack || !colsTrack) return;
  const baseShift = BUFFER_DAYS * currentColWidth;
  const x = -(baseShift + offsetPx);
  headersTrack.classList.toggle('is-snapping', withTransition);
  colsTrack.classList.toggle('is-snapping', withTransition);
  const t = `translate3d(${x}px, 0, 0)`;
  headersTrack.style.transform = t;
  colsTrack.style.transform = t;
}

function buildTimeBands(startHour, endHour, hourHeight, isAxis = false) {
  const minDay = startHour * 60;
  const maxDay = endHour * 60;
  const frag = document.createDocumentFragment();
  const baseClass = isAxis ? 'axis-band' : 'col-time-band';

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
      bar.style.background = buildContinuousRainbowCss(1, true);
      el.appendChild(bar);
    }
    frag.appendChild(el);
  }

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
  const visible7Days = getDayRange(store.ui.weekStart, 7);
  const trackStart = addDays(store.ui.weekStart, -BUFFER_DAYS);
  const track21Days = getDayRange(trackStart, 7 + BUFFER_DAYS * 2);

  const { startHour, endHour, hourHeight, gridStepMinutes } = settings;
  const totalHours = Math.max(1, endHour - startHour);
  const totalHeight = totalHours * hourHeight;
  const colW = getGearColWidth();

  document.documentElement.style.setProperty('--hour-height', `${hourHeight}px`);
  updateHeaderWeekStats(store, visible7Days);

  const filterName = store.ui.filterStudent;
  const trackIsoSet = new Set(track21Days.map(d => d.iso));
  const trackLessonsAll = lessons.filter(l => trackIsoSet.has(l.date));

  // 1. 渲染 21 天表头轨道（精确宽度 colW）
  const dayHeadersEl = document.getElementById('dayHeaders');
  dayHeadersEl.innerHTML = '';
  dayHeadersEl.style.width = `${colW * track21Days.length}px`;

  for (const day of track21Days) {
    const dayLessons = trackLessonsAll.filter(
      l => l.date === day.iso && l.status !== 'canceled' && (!filterName || l.studentName === filterName)
    );
    const dailyRev = store.getDailyRevenue(day.iso, filterName);
    const revClass = dailyRev <= 0 ? 'is-zero' : (dailyRev >= 1500 ? 'is-high' : '');
    const dayLabel = day.dayNum === 1 ? `${day.month}/1` : `${day.month}/${day.dayNum}`;

    const cell = document.createElement('div');
    cell.className = [
      'day-header-cell',
      day.isToday ? 'is-today' : '',
      day.isWeekend ? 'is-weekend' : '',
      day.isWeekStart ? 'is-week-start' : '',
    ].filter(Boolean).join(' ');
    cell.style.width = `${colW}px`;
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
        <span class="day-num">${dayLabel}</span>
      </div>
    `;

    cell.querySelector('[data-open-ledger]')?.addEventListener('click', (e) => {
      e.stopPropagation();
      callbacks.onOpenLedger?.(day.iso);
    });

    dayHeadersEl.appendChild(cell);
  }

  // 2. 渲染左侧纵向时间轴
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

  // 3. 渲染 21 列日期网格与课程卡片
  const dayColumnsEl = document.getElementById('dayColumns');
  dayColumnsEl.innerHTML = '';
  dayColumnsEl.style.width = `${colW * track21Days.length}px`;

  for (const day of track21Days) {
    const colEl = document.createElement('div');
    colEl.className = [
      'day-column',
      day.isToday ? 'is-today' : '',
      day.isWeekend ? 'is-weekend' : '',
      day.isWeekStart ? 'is-week-start' : '',
    ].filter(Boolean).join(' ');
    colEl.dataset.date = day.iso;
    colEl.style.width = `${colW}px`;
    colEl.style.height = `${totalHeight}px`;

    // 背景连续彩虹色带 + 不常用灰底
    colEl.appendChild(buildTimeBands(startHour, endHour, hourHeight, false));

    // 每小时底纹：左侧日期(如 12/26) + 右侧小时数字(如 19)，中间留足空隙防混淆
    const dateWmStr = `${day.month}/${day.dayNum}`;
    for (let h = startHour; h < endHour; h++) {
      const wm = document.createElement('div');
      wm.className = 'col-hour-watermark';
      wm.style.top = `${minutesToPx(h * 60, startHour, hourHeight)}px`;
      wm.style.height = `${hourHeight}px`;
      wm.innerHTML = `<span class="wm-date">${dateWmStr}</span><span class="wm-hour">${pad2(h)}</span>`;
      colEl.appendChild(wm);
    }

    // 横向网格线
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

    const dayLessons = trackLessonsAll.filter(l => l.date === day.iso);
    const positioned = computeOverlapLayout(dayLessons);

    for (const { lesson, col, totalCols, hasConflict } of positioned) {
      const top = minutesToPx(lesson.startMin, startHour, hourHeight);
      const bottom = minutesToPx(lesson.endMin, startHour, hourHeight);
      const height = Math.max(48, bottom - top - 3);

      const styleInfo = getLessonTimeStyle(lesson.startMin, lesson.endMin);
      const mark = store.getMarkById(lesson.markId);

      const widthPct = 100 / totalCols;
      const leftPct = col * widthPct;
      const priceDetail = store.getLessonPricingDetail(lesson);
      const fee = priceDetail.fee;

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
      card.style.setProperty('--c-accent', styleInfo.accent || styleInfo.main);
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

      // 计算穿透显示在气泡内部的「左侧日期 + 右侧小时」底纹（中间留白区分，并按小时区间与背景列精准对齐）
      let cardWatermarksHtml = '';
      if (settings.watermarkPassthrough !== false) {
        const firstH = Math.floor(lesson.startMin / 60);
        const lastH = Math.floor((lesson.endMin - 1) / 60);
        const isNarrow = totalCols > 1;
        const wmParts = [];
        for (let h = firstH; h <= lastH; h++) {
          const ovStart = Math.max(lesson.startMin, h * 60);
          const ovEnd = Math.min(lesson.endMin, (h + 1) * 60);
          if (ovEnd - ovStart < 25) continue;
          const relTop = minutesToPx(ovStart, startHour, hourHeight) - top;
          const relH = Math.max(28, minutesToPx(ovEnd, startHour, hourHeight) - minutesToPx(ovStart, startHour, hourHeight));
          wmParts.push(
            `<div class="card-hour-wm${isNarrow ? ' is-narrow' : ''}" style="top:${relTop}px;height:${relH}px;">` +
              `<span class="wm-date">${dateWmStr}</span>` +
              `<span class="wm-hour">${pad2(h)}</span>` +
            `</div>`
          );
        }
        if (wmParts.length) {
          cardWatermarksHtml = `<div class="card-watermark-layer" aria-hidden="true">${wmParts.join('')}</div>`;
        }
      }

      card.innerHTML = `
        ${cardWatermarksHtml}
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
            ${priceDetail.isTrial
              ? (fee > 0
                ? `<span class="lesson-fee-pill">🎁试听🪙${formatMoney(fee)}</span>`
                : `<span class="lesson-fee-pill">🎁免费试听</span>`)
              : (fee > 0 ? `<span class="lesson-fee-pill">🪙${formatMoney(fee)}</span>` : '')}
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

  // 默认对齐中心 7 天视野
  applyGearTransform(0, false);
  updateNowIndicator(store, visible7Days);
}

// ===== Apple 日历风格「整月视图（周一至周日，多月连续纵向流淌）」 =====
export function renderMonthCalendar(store, centerYear, centerMonth, onSelectDay) {
  const container = document.getElementById('monthGridContainer');
  container.innerHTML = '';

  const filterName = store.ui.filterStudent;
  const todayIso = formatDateISO(new Date());

  // 渲染前后共 4 个月（上月 + 当前月 + 下月 + 下下月），像 macOS 日历一样纵向连贯浏览
  const monthsToRender = [-1, 0, 1, 2].map(offset => {
    const d = new Date(centerYear, centerMonth - 1 + offset, 1);
    return { year: d.getFullYear(), month: d.getMonth() + 1 };
  });

  // 更新顶栏当前月汇总
  updateMonthHeaderStats(store, centerYear, centerMonth);

  for (let mIdx = 0; mIdx < monthsToRender.length; mIdx++) {
    const { year, month } = monthsToRender[mIdx];
    const firstOfMonth = new Date(year, month - 1, 1);
    const lastOfMonth = new Date(year, month, 0);
    const gridStartMonday = getMondayOfWeek(firstOfMonth);

    // 计算覆盖到月末所在周的周日
    const lastDayJs = lastOfMonth.getDay(); // 0=周日
    const daysAfter = lastDayJs === 0 ? 0 : 7 - lastDayJs;
    const gridEndSunday = addDays(lastOfMonth, daysAfter);

    // 统计本月课程与收入
    const monthPrefix = `${year}-${pad2(month)}`;
    const monthLessons = store.data.lessons.filter(
      l => l.date.startsWith(monthPrefix) && l.status !== 'canceled' && (!filterName || l.studentName === filterName)
    );
    const monthRev = monthLessons.reduce((s, l) => s + store.getLessonFee(l), 0);

    // 月份标题分割栏（参考 macOS 日历 2026年12月 / 2027年1月）
    const section = document.createElement('div');
    section.className = 'month-section';
    section.dataset.year = String(year);
    section.dataset.month = String(month);

    const divider = document.createElement('div');
    divider.className = 'month-inline-divider';
    divider.innerHTML = `
      <span class="month-inline-title">${year}年${month}月</span>
      <div class="month-inline-meta">
        <span class="stat-pill">${monthLessons.length} 节课</span>
        <span class="coin-stat-pill" style="cursor:default;padding:2px 9px;font-size:11.5px;">🪙 ${formatMoney(monthRev)}</span>
      </div>
    `;
    section.appendChild(divider);

    // 逐周行渲染（严格周一到周日）
    for (let cursor = new Date(gridStartMonday); cursor <= gridEndSunday; cursor = addDays(cursor, 7)) {
      const weekRow = document.createElement('div');
      weekRow.className = 'month-week-row';

      for (let i = 0; i < 7; i++) {
        const d = addDays(cursor, i);
        const iso = formatDateISO(d);
        const inThisMonth = d.getFullYear() === year && (d.getMonth() + 1) === month;
        const isToday = iso === todayIso;
        const isWeekend = i >= 5;

        const dayItems = store.data.lessons
          .filter(l => l.date === iso && l.status !== 'canceled' && (!filterName || l.studentName === filterName))
          .sort((a, b) => a.startMin - b.startMin);
        const dayRev = store.getDailyRevenue(iso, filterName);
        const dayMins = dayItems.reduce((s, l) => s + (l.endMin - l.startMin), 0);

        const cell = document.createElement('div');
        cell.className = [
          'month-day-cell',
          isWeekend ? 'is-weekend' : '',
          !inThisMonth ? 'is-outside-month' : '',
          isToday ? 'is-today' : '',
        ].filter(Boolean).join(' ');
        cell.dataset.date = iso;

        const dateText = d.getDate() === 1 ? `${d.getMonth() + 1}月1日` : `${d.getDate()}日`;
        const maxShow = 4;
        const shown = dayItems.slice(0, maxShow);
        const extraCount = dayItems.length - shown.length;

        cell.innerHTML = `
          <div class="m-cell-head">
            ${dayRev > 0 ? `<span class="m-cell-rev">🪙${formatMoney(dayRev)}</span>` : '<span></span>'}
            <span class="m-day-num${d.getDate() === 1 ? ' is-first-day' : ''}">${dateText}</span>
          </div>
          <div class="m-lesson-list">
            ${shown.map(l => {
              const st = getLessonTimeStyle(l.startMin, l.endMin);
              const mk = store.getMarkById(l.markId);
              const mkStyle = mk ? `box-shadow:inset 3.5px 0 0 ${mk.color};` : '';
              const label = l.studentName || l.title;
              return `<div class="m-lesson-bar${st.darkText ? ' is-dark-text' : ''}" style="background:${st.grad};${mkStyle}" title="${minutesToTime(l.startMin)}–${minutesToTime(l.endMin)} ${escapeHtml(label)}">
                <span class="m-lesson-time">${minutesToTime(l.startMin)}</span>
                <span class="m-lesson-name">${escapeHtml(label)}</span>
              </div>`;
            }).join('')}
            ${extraCount > 0 ? `<span class="m-more-pill">+${extraCount} 节 · ${(dayMins / 60).toFixed(dayMins % 60 === 0 ? 0 : 1)}h</span>` : ''}
          </div>
        `;

        cell.addEventListener('click', () => {
          onSelectDay(d);
        });

        weekRow.appendChild(cell);
      }

      section.appendChild(weekRow);
    }

    container.appendChild(section);
  }
}

export function updateMonthHeaderStats(store, year, month) {
  const titleEl = document.getElementById('monthHeroTitle');
  const statEl = document.getElementById('monthStatPill');
  const revEl = document.getElementById('monthRevPill');
  if (!titleEl) return;

  titleEl.textContent = `${year}年${month}月`;
  const prefix = `${year}-${pad2(month)}`;
  const filterName = store.ui.filterStudent;
  const items = store.data.lessons.filter(
    l => l.date.startsWith(prefix) && l.status !== 'canceled' && (!filterName || l.studentName === filterName)
  );
  const mins = items.reduce((s, l) => s + (l.endMin - l.startMin), 0);
  const rev = items.reduce((s, l) => s + store.getLessonFee(l), 0);
  statEl.textContent = `本月 ${items.length} 节 · ${(mins / 60).toFixed(mins % 60 === 0 ? 0 : 1)}h`;
  revEl.textContent = `🪙 ${formatMoney(rev)}`;
}

export function updateHeaderWeekStats(store, visible7Days) {
  const weekRangeEl = document.getElementById('weekRangeLabel');
  weekRangeEl.textContent = formatWeekRange(visible7Days);

  const isoSet = new Set(visible7Days.map(d => d.iso));
  const filterName = store.ui.filterStudent;
  const counted = store.data.lessons.filter(l => {
    if (!isoSet.has(l.date) || l.status === 'canceled') return false;
    if (filterName && l.studentName !== filterName) return false;
    return true;
  });
  const totalMins = counted.reduce((sum, l) => sum + (l.endMin - l.startMin), 0);
  const totalHoursText = (totalMins / 60).toFixed(totalMins % 60 === 0 ? 0 : 1);
  const totalRev = counted.reduce((sum, l) => sum + store.getLessonFee(l), 0);

  document.getElementById('weekStatPill').textContent = `7天 ${counted.length} 节 · ${totalHoursText}h`;
  document.getElementById('weekRevenueText').textContent = formatMoney(totalRev);
}

export function updateNowIndicator(store, visible7Days = getDayRange(store.ui.weekStart, 7)) {
  const el = document.getElementById('nowIndicator');
  const hasToday = visible7Days.some(d => d.isToday);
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
