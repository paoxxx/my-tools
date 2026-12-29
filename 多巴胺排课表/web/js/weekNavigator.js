// 横向逐天「机械齿轮」滚动引擎 + 双指捏合缩放「Apple 风格整月日历」导航控制器
import {
  getGearColWidth,
  applyGearTransform,
  updateHeaderWeekStats,
  renderMonthCalendar,
  updateMonthHeaderStats,
} from './grid.js';
import { triggerHapticTick } from './bridge.js';
import { addDays, getDayRange, formatWeekRange, getMondayOfWeek, parseDateISO } from './timeUtils.js';

export function setupWeekNavigator(store, callbacks) {
  const calendarArea = document.getElementById('calendarArea');
  const weekViewPane = document.getElementById('weekViewPane');
  const monthViewPane = document.getElementById('mapViewPane');
  const monthScroll = document.getElementById('monthScroll');
  const gearStatusPill = document.getElementById('gearStatusPill');
  const weekRangeLabel = document.getElementById('weekRangeLabel');
  const actToggleMapText = document.getElementById('actToggleMapText');

  let isMonthMode = false;
  let monthCenterYear = store.ui.weekStart.getFullYear();
  let monthCenterMonth = store.ui.weekStart.getMonth() + 1;
  let hoveredMonthDateIso = null;

  // ===== 齿轮动效微震 + 触控板反馈辅助 =====
  function haptic(style = 'alignment') {
    if (store.data.settings.hapticEnabled === false) return;
    triggerHapticTick(style);
    // 同步触发视觉机械咔哒脉冲，让无物理重按的滑动也有清晰的齿轮卡顿手感
    gearStatusPill.classList.remove('is-ticking');
    weekRangeLabel?.classList.remove('is-ticking');
    void gearStatusPill.offsetWidth;
    gearStatusPill.classList.add('is-ticking');
    weekRangeLabel?.classList.add('is-ticking');
  }

  // ===== 1. 横向逐天「机械齿轮」滑动引擎 =====
  let gearOffsetPx = 0;       // 正值=向右看未来日期，负值=向左看过去日期
  let lastTickDay = 0;        // 上一次触发齿轮咔哒声的整数天偏移
  let axisLock = null;        // 'x' | 'y' | null
  let axisUnlockTimer = null;
  let snapTimer = null;
  let commitTimer = null;
  let isSnappingCommit = false;

  function showGearPill(dayOffset) {
    const previewDays = getDayRange(addDays(store.ui.weekStart, dayOffset), 7);
    gearStatusPill.textContent = `⚙️ ${formatWeekRange(previewDays)}`;
    gearStatusPill.classList.remove('hidden');
  }

  function hideGearPill() {
    gearStatusPill.classList.add('hidden');
  }

  function resetGearState() {
    clearTimeout(snapTimer);
    clearTimeout(commitTimer);
    gearOffsetPx = 0;
    lastTickDay = 0;
    isSnappingCommit = false;
    hideGearPill();
    applyGearTransform(0, false);
  }

  // 按钮点击平滑拨动 N 天（如 ±1 天 或 ±7 天）
  function stepDaysAnimated(deltaDays) {
    if (isMonthMode) {
      exitMonthMode(null);
    }
    if (isSnappingCommit) return;
    const colW = getGearColWidth();
    const clamped = Math.max(-7, Math.min(7, deltaDays));
    isSnappingCommit = true;
    haptic('alignment');
    applyGearTransform(clamped * colW, true);
    showGearPill(clamped);

    clearTimeout(commitTimer);
    commitTimer = setTimeout(() => {
      isSnappingCommit = false;
      gearOffsetPx = 0;
      lastTickDay = 0;
      hideGearPill();
      store.shiftDays(clamped);
    }, 230);
  }

  function scheduleGearSnap() {
    clearTimeout(snapTimer);
    snapTimer = setTimeout(() => {
      const colW = getGearColWidth();
      const targetDays = Math.round(gearOffsetPx / colW);
      const targetPx = targetDays * colW;
      isSnappingCommit = true;
      applyGearTransform(targetPx, true);

      if (targetDays !== lastTickDay) {
        lastTickDay = targetDays;
        haptic('alignment');
      }

      clearTimeout(commitTimer);
      commitTimer = setTimeout(() => {
        isSnappingCommit = false;
        gearOffsetPx = 0;
        lastTickDay = 0;
        hideGearPill();
        if (targetDays !== 0) {
          store.shiftDays(targetDays);
        } else {
          applyGearTransform(0, false);
        }
      }, 225);
    }, 115);
  }

  // ===== 2. Apple 风格整月日历视图（双指捏合缩小进入 / 张开放大或点击某天返回） =====
  function enterMonthMode() {
    if (isMonthMode) return;
    resetGearState();
    isMonthMode = true;
    hoveredMonthDateIso = null;

    // 以当前 7 天视野的中间一天所在月份为中心月
    const midDate = addDays(store.ui.weekStart, 3);
    monthCenterYear = midDate.getFullYear();
    monthCenterMonth = midDate.getMonth() + 1;

    haptic('levelChange');
    weekViewPane.classList.add('hidden');
    monthViewPane.classList.remove('hidden');
    if (actToggleMapText) actToggleMapText.textContent = '返回单周排课视图';

    refreshMonthView(true);
  }

  function exitMonthMode(targetDate = null) {
    if (!isMonthMode) return;
    isMonthMode = false;
    haptic('levelChange');
    monthViewPane.classList.add('hidden');
    weekViewPane.classList.remove('hidden');
    weekViewPane.classList.remove('anim-zoom-in');
    void weekViewPane.offsetWidth;
    weekViewPane.classList.add('anim-zoom-in');
    if (actToggleMapText) actToggleMapText.textContent = '切换整月日历视图（或双指捏合）';

    if (targetDate) {
      // 点击或放大某一天时，对齐到该天所在周的周一（让整周完整呈现在眼前）
      store.setWeekStart(getMondayOfWeek(targetDate), true);
    } else {
      applyGearTransform(0, false);
    }
  }

  function refreshMonthView(scrollToCenter = false) {
    if (!isMonthMode) return;
    renderMonthCalendar(store, monthCenterYear, monthCenterMonth, (clickedDate) => {
      exitMonthMode(clickedDate);
      callbacks.onToast(`📅 已进入 ${clickedDate.getMonth() + 1}月${clickedDate.getDate()}日 所在排课表`, 'success');
    });

    if (scrollToCenter) {
      requestAnimationFrame(() => {
        const targetSec = monthScroll.querySelector(
          `.month-section[data-year="${monthCenterYear}"][data-month="${monthCenterMonth}"]`
        );
        if (targetSec) {
          targetSec.scrollIntoView({ block: 'start', behavior: 'instant' });
        }
      });
    }
  }

  // 月历滚动时实时联动顶部大标题（如 2026年12月 -> 2027年1月）
  monthScroll.addEventListener('scroll', () => {
    if (!isMonthMode) return;
    const sections = [...monthScroll.querySelectorAll('.month-section')];
    const topEdge = monthScroll.getBoundingClientRect().top + 90;
    let activeSec = sections[0];
    for (const sec of sections) {
      if (sec.getBoundingClientRect().top <= topEdge) {
        activeSec = sec;
      }
    }
    if (activeSec) {
      const y = Number(activeSec.dataset.year);
      const m = Number(activeSec.dataset.month);
      updateMonthHeaderStats(store, y, m);
    }
  }, { passive: true });

  // 鼠标悬停月历某一天时记住目标，双指张开放大直接定位进去
  monthScroll.addEventListener('mousemove', (e) => {
    const cell = e.target.closest('.month-day-cell');
    if (cell) hoveredMonthDateIso = cell.dataset.date;
  });

  // ===== 3. 统一滚轮 & 触控板双指左右齿轮 + 双指捏合事件处理 =====
  let pinchEnergy = 0;
  let pinchResetTimer = null;
  let pinchCooldownUntil = 0;

  calendarArea.addEventListener('wheel', (e) => {
    const now = Date.now();

    // A. 双指捏合（ctrlKey + wheel）
    if (e.ctrlKey) {
      e.preventDefault();
      if (now < pinchCooldownUntil) return;

      pinchEnergy += e.deltaY;
      clearTimeout(pinchResetTimer);
      pinchResetTimer = setTimeout(() => { pinchEnergy = 0; }, 240);

      if (!isMonthMode && pinchEnergy > 26) {
        pinchEnergy = 0;
        pinchCooldownUntil = now + 520;
        enterMonthMode();
        callbacks.onToast('🗓️ 已缩小至整月日历视图，点任意日期或双指张开放大返回', 'pink');
        return;
      }
      if (isMonthMode && pinchEnergy < -26) {
        pinchEnergy = 0;
        pinchCooldownUntil = now + 520;
        const target = hoveredMonthDateIso ? parseDateISO(hoveredMonthDateIso) : null;
        exitMonthMode(target);
        callbacks.onToast('🔍 已放大回到排课表', 'success');
        return;
      }
      return;
    }

    // 月历模式下只做原生顺滑纵向滚看各月
    if (isMonthMode) return;

    // B. 单周模式下的智能轴向锁（上下滚时间 vs 左右齿轮拨动天）
    const absX = Math.abs(e.deltaX);
    const absY = Math.abs(e.deltaY);

    if (!axisLock) {
      if (absX > absY * 1.15 && absX >= 1.5) {
        axisLock = 'x';
      } else if (absY >= 1.5) {
        axisLock = 'y';
      }
    }

    clearTimeout(axisUnlockTimer);
    axisUnlockTimer = setTimeout(() => { axisLock = null; }, 140);

    if (axisLock === 'x') {
      e.preventDefault();

      // 若之前正在收尾回弹，新滑动到来立即打断并无缝接管
      if (isSnappingCommit) {
        clearTimeout(commitTimer);
        isSnappingCommit = false;
      }

      const colW = getGearColWidth();
      // 略微柔和阻尼，呈现精密齿轮般的手感（Mac 触控板双指往左滑 deltaX > 0 -> 向未来拨动）
      gearOffsetPx += e.deltaX * 1.05;

      // 若一次大力长滑超过 4.5 天，无缝重置缓冲基准，支持无限连续拨动
      if (Math.abs(gearOffsetPx) >= colW * 4.5) {
        const shift = Math.trunc(gearOffsetPx / colW);
        gearOffsetPx -= shift * colW;
        lastTickDay -= shift;
        store.shiftDays(shift);
      }

      applyGearTransform(gearOffsetPx, false);

      // 每拨过 1 个完整天刻度：咔哒轻震 + 实时刷新顶栏日期与金币收入
      const curTickDay = Math.round(gearOffsetPx / colW);
      if (curTickDay !== lastTickDay) {
        lastTickDay = curTickDay;
        haptic('alignment');
        const preview7 = getDayRange(addDays(store.ui.weekStart, curTickDay), 7);
        updateHeaderWeekStats(store, preview7);
      }
      showGearPill(curTickDay);
      scheduleGearSnap();
    }
  }, { passive: false });

  // Safari/WebKit gesturechange 兼容
  let lastGestureScale = 1;
  calendarArea.addEventListener('gesturestart', (e) => {
    e.preventDefault();
    lastGestureScale = 1;
  });
  calendarArea.addEventListener('gesturechange', (e) => {
    e.preventDefault();
    const now = Date.now();
    if (now < pinchCooldownUntil) return;
    if (!isMonthMode && e.scale < 0.85 && lastGestureScale >= 0.85) {
      pinchCooldownUntil = now + 520;
      enterMonthMode();
      callbacks.onToast('🗓️ 已缩小至整月日历视图', 'pink');
    } else if (isMonthMode && e.scale > 1.15 && lastGestureScale <= 1.15) {
      pinchCooldownUntil = now + 520;
      const target = hoveredMonthDateIso ? parseDateISO(hoveredMonthDateIso) : null;
      exitMonthMode(target);
      callbacks.onToast('🔍 已放大回到排课表', 'success');
    }
    lastGestureScale = e.scale;
  });

  // macOS AppKit 原生触控板双指捏合（magnify(with:) 桥接）
  let nativeMagAccum = 0;
  let nativeMagTimer = null;
  window.__onNativePinch = (magDelta) => {
    const now = Date.now();
    if (now < pinchCooldownUntil) return;
    nativeMagAccum += Number(magDelta) || 0;
    clearTimeout(nativeMagTimer);
    nativeMagTimer = setTimeout(() => { nativeMagAccum = 0; }, 260);

    if (!isMonthMode && nativeMagAccum < -0.14) {
      nativeMagAccum = 0;
      pinchCooldownUntil = now + 520;
      enterMonthMode();
      callbacks.onToast('🗓️ 已缩小至整月日历视图，点任意日期或双指张开放大返回', 'pink');
      return;
    }

    if (isMonthMode && nativeMagAccum > 0.14) {
      nativeMagAccum = 0;
      pinchCooldownUntil = now + 520;
      const target = hoveredMonthDateIso ? parseDateISO(hoveredMonthDateIso) : null;
      exitMonthMode(target);
      callbacks.onToast('🔍 已放大回到排课表', 'success');
    }
  };

  // 月历工具栏与「⋯」菜单切换按钮
  document.getElementById('actToggleMap')?.addEventListener('click', () => {
    if (isMonthMode) exitMonthMode(null);
    else enterMonthMode();
  });

  document.getElementById('btnExitMap').addEventListener('click', () => exitMonthMode(null));

  document.getElementById('btnMonthPrev').addEventListener('click', () => {
    const d = new Date(monthCenterYear, monthCenterMonth - 2, 1);
    monthCenterYear = d.getFullYear();
    monthCenterMonth = d.getMonth() + 1;
    refreshMonthView(true);
  });

  document.getElementById('btnMonthNext').addEventListener('click', () => {
    const d = new Date(monthCenterYear, monthCenterMonth, 1);
    monthCenterYear = d.getFullYear();
    monthCenterMonth = d.getMonth() + 1;
    refreshMonthView(true);
  });

  document.getElementById('btnMonthToday').addEventListener('click', () => {
    const now = new Date();
    monthCenterYear = now.getFullYear();
    monthCenterMonth = now.getMonth() + 1;
    refreshMonthView(true);
  });

  return {
    stepDaysAnimated,
    isMonthMode: () => isMonthMode,
    exitMonthMode,
    refreshMonthView: () => refreshMonthView(false),
    resetGearState,
  };
}
