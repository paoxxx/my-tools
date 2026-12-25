// 纵向周次导航引擎：
// 1) 左右悬浮 ↑上周 / ↓下周 按钮
// 2) 双指捏合缩小/放大 -> 进入/退出「纵向多周日历地图」浏览上下周
// [已封存] 顶/底大力超限滑动切周（防误触，如需恢复将 ENABLE_OVERSCROLL_WEEK_SWITCH 改为 true）
import { renderCalendarMap } from './grid.js';
import { parseDateISO } from './timeUtils.js';

const ENABLE_OVERSCROLL_WEEK_SWITCH = false;

export function setupWeekNavigator(store, callbacks) {
  const calendarArea = document.getElementById('calendarArea');
  const weekViewPane = document.getElementById('weekViewPane');
  const mapViewPane = document.getElementById('mapViewPane');
  const scrollEl = document.getElementById('calendarScroll');
  const mapScroll = document.getElementById('mapScroll');

  const btnToggleMap = document.getElementById('btnToggleMap');
  const mapBtnLabel = document.getElementById('mapBtnLabel');

  let isMapMode = false;
  let mapWeeksBefore = 2;
  let mapWeeksAfter = 2;
  let hoveredMapMonday = null;

  // 带纵向过渡动画切换上下周
  function switchWeek(delta, landAt = 'keep') {
    weekViewPane.classList.remove('anim-prev', 'anim-next');
    void weekViewPane.offsetWidth;
    weekViewPane.classList.add(delta < 0 ? 'anim-prev' : 'anim-next');

    store.setWeekOffset(delta);
    if (landAt === 'top') {
      scrollEl.scrollTop = 0;
    } else if (landAt === 'bottom') {
      scrollEl.scrollTop = scrollEl.scrollHeight;
    }
    callbacks.onToast(delta < 0 ? '↑ 已切换到上一周' : '↓ 已切换到下一周');
  }

  // ===== 1. 左右悬浮按钮 + 顶栏上下键 =====
  document.querySelectorAll('[data-week-step]').forEach(btn => {
    btn.addEventListener('click', () => {
      switchWeek(Number(btn.dataset.weekStep));
    });
  });

  // ===== 2. 双指捏合缩放日历地图 =====
  let pinchEnergy = 0;
  let pinchResetTimer = null;
  let pinchCooldownUntil = 0;

  function enterMapMode() {
    if (isMapMode) return;
    isMapMode = true;
    mapWeeksBefore = 2;
    mapWeeksAfter = 2;
    hoveredMapMonday = null;
    weekViewPane.classList.add('hidden');
    mapViewPane.classList.remove('hidden');
    btnToggleMap.classList.add('is-active');
    mapBtnLabel.textContent = '返回单周';
    refreshMap();
    requestAnimationFrame(() => {
      const curCard = mapScroll.querySelector('.map-week-card.is-current-week');
      if (curCard) {
        curCard.scrollIntoView({ block: 'center', behavior: 'instant' });
      }
    });
  }

  function exitMapMode(targetMondayDate = null) {
    if (!isMapMode) return;
    isMapMode = false;
    mapViewPane.classList.add('hidden');
    weekViewPane.classList.remove('hidden');
    btnToggleMap.classList.remove('is-active');
    mapBtnLabel.textContent = '多周地图';
    if (targetMondayDate) {
      store.setWeekStart(targetMondayDate);
    }
  }

  function refreshMap() {
    if (!isMapMode) return;
    renderCalendarMap(store, mapWeeksBefore, mapWeeksAfter, (mondayDate) => {
      exitMapMode(mondayDate);
      callbacks.onToast('已放大进入所选周课表', 'success');
    });
  }

  mapScroll.addEventListener('mousemove', (e) => {
    const card = e.target.closest('.map-week-card');
    if (card) hoveredMapMonday = card.dataset.weekMonday;
  });

  function findCenteredMapMonday() {
    const cards = [...mapScroll.querySelectorAll('.map-week-card')];
    if (!cards.length) return null;
    const viewMid = mapScroll.getBoundingClientRect().top + mapScroll.clientHeight / 2;
    let best = cards[0];
    let bestDist = Infinity;
    for (const c of cards) {
      const r = c.getBoundingClientRect();
      const mid = r.top + r.height / 2;
      const d = Math.abs(mid - viewMid);
      if (d < bestDist) {
        bestDist = d;
        best = c;
      }
    }
    return best?.dataset.weekMonday || null;
  }

  // 监听 wheel 中的 ctrlKey 双指捏合（大力超限滑动逻辑已按要求封存关闭）
  calendarArea.addEventListener('wheel', (e) => {
    if (e.ctrlKey) {
      e.preventDefault();
      const now = Date.now();
      if (now < pinchCooldownUntil) return;

      pinchEnergy += e.deltaY;
      clearTimeout(pinchResetTimer);
      pinchResetTimer = setTimeout(() => { pinchEnergy = 0; }, 240);

      if (!isMapMode && pinchEnergy > 28) {
        pinchEnergy = 0;
        pinchCooldownUntil = now + 520;
        enterMapMode();
        callbacks.onToast('🗺️ 已缩小至纵向多周日历地图，可上下滚看前后几周', 'pink');
        return;
      }

      if (isMapMode && pinchEnergy < -28) {
        pinchEnergy = 0;
        pinchCooldownUntil = now + 520;
        const targetIso = hoveredMapMonday || findCenteredMapMonday();
        exitMapMode(targetIso ? parseDateISO(targetIso) : null);
        callbacks.onToast('🔍 已放大回到单周精细排课表', 'success');
        return;
      }
    }

    // 封存区：ENABLE_OVERSCROLL_WEEK_SWITCH 保持 false，不做超限切周
    if (!ENABLE_OVERSCROLL_WEEK_SWITCH) return;
  }, { passive: false });

  // Safari/WebKit 原生 gesturechange 兼容
  let lastGestureScale = 1;
  calendarArea.addEventListener('gesturestart', (e) => {
    e.preventDefault();
    lastGestureScale = 1;
  });
  calendarArea.addEventListener('gesturechange', (e) => {
    e.preventDefault();
    const now = Date.now();
    if (now < pinchCooldownUntil) return;
    if (!isMapMode && e.scale < 0.84 && lastGestureScale >= 0.84) {
      pinchCooldownUntil = now + 520;
      enterMapMode();
      callbacks.onToast('🗺️ 已缩小至纵向多周日历地图', 'pink');
    } else if (isMapMode && e.scale > 1.16 && lastGestureScale <= 1.16) {
      pinchCooldownUntil = now + 520;
      const targetIso = hoveredMapMonday || findCenteredMapMonday();
      exitMapMode(targetIso ? parseDateISO(targetIso) : null);
      callbacks.onToast('🔍 已放大回到单周精细排课表', 'success');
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

    if (!isMapMode && nativeMagAccum < -0.14) {
      nativeMagAccum = 0;
      pinchCooldownUntil = now + 520;
      enterMapMode();
      callbacks.onToast('🗺️ 已缩小至纵向多周日历地图，可上下滚看前后几周', 'pink');
      return;
    }

    if (isMapMode && nativeMagAccum > 0.14) {
      nativeMagAccum = 0;
      pinchCooldownUntil = now + 520;
      const targetIso = hoveredMapMonday || findCenteredMapMonday();
      exitMapMode(targetIso ? parseDateISO(targetIso) : null);
      callbacks.onToast('🔍 已放大回到单周精细排课表', 'success');
    }
  };

  btnToggleMap.addEventListener('click', () => {
    if (isMapMode) exitMapMode(null);
    else enterMapMode();
  });

  document.getElementById('btnExitMap').addEventListener('click', () => exitMapMode(null));

  document.getElementById('btnMapEarlier').addEventListener('click', () => {
    mapWeeksBefore += 2;
    refreshMap();
  });

  document.getElementById('btnMapLater').addEventListener('click', () => {
    mapWeeksAfter += 2;
    refreshMap();
    requestAnimationFrame(() => {
      mapScroll.scrollTop = mapScroll.scrollHeight;
    });
  });

  return {
    switchWeek,
    isMapMode: () => isMapMode,
    exitMapMode,
    refreshMap,
  };
}
