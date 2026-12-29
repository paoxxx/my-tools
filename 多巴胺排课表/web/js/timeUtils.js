// 日期、时间、标尺吸附、多周画布与冲突分栏工具模块

export const WEEKDAY_NAMES = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];

export function pad2(n) {
  return String(Math.floor(n)).padStart(2, '0');
}

export function formatDateISO(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function parseDateISO(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}

// 获取某一天所在周的周一
export function getMondayOfWeek(date) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const day = d.getDay(); // 0=周日, 1=周一 ... 6=周六
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  return d;
}

export function addDays(date, days) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  d.setDate(d.getDate() + days);
  return d;
}

// 从任意 startDate 起生成连续 count 天（支持任意周几起手的逐天齿轮视图！）
export function getDayRange(startDate, count = 7) {
  const todayIso = formatDateISO(new Date());
  const dates = [];
  for (let i = 0; i < count; i++) {
    const d = addDays(startDate, i);
    const iso = formatDateISO(d);
    const jsDay = d.getDay(); // 0=周日, 1=周一 ... 6=周六
    const mondayIdx = jsDay === 0 ? 6 : jsDay - 1; // 0=周一 ... 6=周日
    dates.push({
      date: d,
      iso,
      weekday: WEEKDAY_NAMES[mondayIdx],
      mondayIdx,
      dayNum: d.getDate(),
      month: d.getMonth() + 1,
      year: d.getFullYear(),
      isWeekend: mondayIdx >= 5,
      isToday: iso === todayIso,
      isWeekStart: mondayIdx === 0,
    });
  }
  return dates;
}

export function getWeekDates(weekStartDate) {
  return getDayRange(weekStartDate, 7);
}

// 生成连续多周画布日期（默认上周 + 本周 + 下周 = 21天，可向左右无缝滚动）
export function getMultiWeekDates(centerWeekStart, weeksBefore = 1, weeksAfter = 1) {
  const todayIso = formatDateISO(new Date());
  const start = addDays(centerWeekStart, -weeksBefore * 7);
  const totalDays = (weeksBefore + 1 + weeksAfter) * 7;
  const dates = [];
  for (let i = 0; i < totalDays; i++) {
    const d = addDays(start, i);
    const iso = formatDateISO(d);
    const dayIdx = i % 7;
    dates.push({
      date: d,
      iso,
      weekday: WEEKDAY_NAMES[dayIdx],
      dayNum: d.getDate(),
      month: d.getMonth() + 1,
      isWeekend: dayIdx >= 5,
      isToday: iso === todayIso,
      isWeekStart: dayIdx === 0 && i > 0,
      weekOffset: Math.floor(i / 7) - weeksBefore,
    });
  }
  return dates;
}

export function formatWeekRange(weekDates) {
  const first = weekDates[0].date;
  const last = weekDates[6].date;
  if (first.getFullYear() === last.getFullYear()) {
    if (first.getMonth() === last.getMonth()) {
      return `${first.getFullYear()}年${first.getMonth() + 1}月${first.getDate()}日 – ${last.getDate()}日`;
    }
    return `${first.getFullYear()}年${first.getMonth() + 1}月${first.getDate()}日 – ${last.getMonth() + 1}月${last.getDate()}日`;
  }
  return `${first.getFullYear()}.${first.getMonth() + 1}.${first.getDate()} – ${last.getFullYear()}.${last.getMonth() + 1}.${last.getDate()}`;
}

export function minutesToTime(totalMinutes) {
  const clamped = Math.max(0, Math.min(24 * 60, Math.round(totalMinutes)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${pad2(h)}:${pad2(m)}`;
}

export function timeToMinutes(str) {
  const [h, m] = (str || '09:00').split(':').map(Number);
  return (isNaN(h) ? 9 : h) * 60 + (isNaN(m) ? 0 : m);
}

export function formatDuration(minutes) {
  if (minutes < 60) return `${minutes}分`;
  const h = minutes / 60;
  return Number.isInteger(h) ? `${h}小时` : `${h.toFixed(1)}小时`;
}

export function formatMoney(amount) {
  const num = Math.round((Number(amount) || 0) * 100) / 100;
  return Number.isInteger(num) ? `¥${num}` : `¥${num.toFixed(1)}`;
}

export function snapMinutes(mins, step) {
  const safeStep = Math.max(5, Math.min(120, Number(step) || 30));
  return Math.round(mins / safeStep) * safeStep;
}

export function clampMinutes(mins, minMins, maxMins) {
  return Math.max(minMins, Math.min(maxMins, mins));
}

export function minutesToPx(mins, startHour, hourHeight) {
  return ((mins - startHour * 60) / 60) * hourHeight;
}

export function pxToMinutes(px, startHour, hourHeight) {
  return startHour * 60 + (px / hourHeight) * 60;
}

export function intervalsOverlap(aStart, aEnd, bStart, bEnd) {
  return aStart < bEnd && bStart < aEnd;
}

// 计算同一天重叠课程的并排布局（colIndex, colCount, hasConflict）
export function computeOverlapLayout(lessons) {
  if (!lessons.length) return [];
  const sorted = [...lessons].sort((a, b) => {
    if (a.startMin !== b.startMin) return a.startMin - b.startMin;
    return (b.endMin - b.startMin) - (a.endMin - a.startMin);
  });

  const clusters = [];
  let currentCluster = [];
  let clusterEnd = -1;

  for (const item of sorted) {
    if (!currentCluster.length || item.startMin < clusterEnd) {
      currentCluster.push(item);
      clusterEnd = Math.max(clusterEnd, item.endMin);
    } else {
      clusters.push(currentCluster);
      currentCluster = [item];
      clusterEnd = item.endMin;
    }
  }
  if (currentCluster.length) clusters.push(currentCluster);

  const positioned = [];
  for (const cluster of clusters) {
    const colEnds = [];
    const placements = [];
    for (const item of cluster) {
      let col = colEnds.findIndex(end => end <= item.startMin);
      if (col === -1) {
        col = colEnds.length;
        colEnds.push(item.endMin);
      } else {
        colEnds[col] = item.endMin;
      }
      placements.push({ item, col });
    }
    const totalCols = colEnds.length;
    for (const p of placements) {
      positioned.push({
        lesson: p.item,
        col: p.col,
        totalCols,
        hasConflict: totalCols > 1,
      });
    }
  }
  return positioned;
}
