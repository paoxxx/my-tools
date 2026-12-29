// 主入口控制器：极致清爽顶栏 +「⋯」杂项菜单 + 4套皮肤切换 + 齿轮动效震感 + Apple 风格整月视图
import { store } from './store.js';
import { isNativeMacApp, openJsonFile, triggerHapticTick } from './bridge.js';
import { THEME_OPTIONS, setActiveTheme } from './palette.js';
import { renderCalendar, updateNowIndicator } from './grid.js';
import { renderSidebar } from './sidebar.js';
import { setupDragEngine } from './drag.js';
import { setupCommandConsole } from './consoleBar.js';
import { setupContextMenu } from './contextMenu.js';
import { setupWeekNavigator } from './weekNavigator.js';
import { setupHoverTooltip } from './hoverTooltip.js';
import {
  openLessonModal,
  openRulerModal,
  openStudentModal,
  openModuleModal,
  openExportStudentModal,
  openMarksManagerModal,
  openClearAllModal,
  closeModal,
} from './modal.js';
import { openFinanceModal } from './financeModal.js';
import { exportSchedulePng, exportBackupJson } from './exporter.js';
import { formatDateISO, getDayRange, getMondayOfWeek, minutesToPx } from './timeUtils.js';

function showToast(msg, type = 'default') {
  const container = document.getElementById('toastContainer');
  const el = document.createElement('div');
  el.className = `toast${type === 'success' ? ' toast-success' : type === 'pink' ? ' toast-pink' : ''}`;
  el.textContent = msg;
  container.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transform = 'translateY(8px)';
    el.style.transition = 'all 0.2s ease';
    setTimeout(() => el.remove(), 220);
  }, 2400);
}

function renderThemePicker() {
  const grid = document.getElementById('themePickerGrid');
  if (!grid) return;
  const current = store.data.settings.themeId || 'dopamine';
  grid.innerHTML = THEME_OPTIONS.map(t => `
    <button type="button" class="theme-opt-btn${t.id === current ? ' active' : ''}" data-theme-pick="${t.id}" title="${t.desc}">
      <span class="theme-swatch-ball" style="background:${t.preview}"></span>
      <span class="theme-opt-name">${t.name}</span>
    </button>
  `).join('');
}

function syncTopbarControls() {
  const { settings } = store.data;
  const themeId = settings.themeId || 'dopamine';
  setActiveTheme(themeId);
  document.body.classList.add('card-style-vivid');
  document.body.dataset.theme = themeId;
  renderThemePicker();

  document.querySelectorAll('#snapSegment button').forEach(b => {
    b.classList.toggle('active', Number(b.dataset.snap) === settings.snapMinutes);
  });
  const rulerSummary = document.getElementById('rulerSummary');
  if (rulerSummary) rulerSummary.textContent = `${settings.snapMinutes}分·${settings.hourHeight}px`;

  // 同步齿轮动效震感与底纹穿透开关状态
  const hapticOn = settings.hapticEnabled !== false;
  const hapticBadge = document.getElementById('hapticBadge');
  if (hapticBadge) {
    hapticBadge.classList.toggle('is-on', hapticOn);
    hapticBadge.textContent = hapticOn ? '已开启' : '已关闭';
  }
  const wmOn = settings.watermarkPassthrough !== false;
  const wmBadge = document.getElementById('watermarkBadge');
  if (wmBadge) {
    wmBadge.classList.toggle('is-on', wmOn);
    wmBadge.textContent = wmOn ? '已开启' : '已关闭';
  }
  const pricingBadge = document.getElementById('pricingSummaryBadge');
  if (pricingBadge) {
    pricingBadge.textContent = store.getPricingSummaryText();
  }

  const undoBtn = document.getElementById('actUndo');
  if (undoBtn) undoBtn.disabled = !store.canUndo();

  const filterChip = document.getElementById('filterChip');
  if (store.ui.filterStudent) {
    filterChip.classList.remove('hidden');
    document.getElementById('filterChipText').textContent = `仅看：${store.ui.filterStudent}`;
  } else {
    filterChip.classList.add('hidden');
  }

  document.getElementById('sidebar').classList.toggle('collapsed', store.ui.sidebarCollapsed);
  const sidebarTxt = document.getElementById('actToggleSidebarText');
  if (sidebarTxt) {
    sidebarTxt.textContent = store.ui.sidebarCollapsed ? '展开学员名册 / 课程积木栏' : '收起左侧学员与积木栏';
  }

  const floatingConsole = document.getElementById('floatingConsole');
  const body = document.getElementById('floatingConsoleBody');
  const pill = document.getElementById('btnExpandConsole');
  floatingConsole.classList.toggle('is-minimized', store.ui.consoleMinimized);
  body.classList.toggle('hidden', store.ui.consoleMinimized);
  pill.classList.toggle('hidden', !store.ui.consoleMinimized);
}

let weekNav = null;

function openLedger(focusDateIso = '', initialTab = 'stats') {
  openFinanceModal(store, {
    initialTab: focusDateIso && initialTab === 'stats' ? 'ledger' : initialTab,
    focusDateIso,
    onEditLesson: (lesson) => openEditLesson(lesson),
    onToast: showToast,
  });
}

function openMarksManager() {
  openMarksManagerModal(store, (nextMarks) => {
    store.saveMarks(nextMarks);
    showToast(`⚡ 已保存 ${nextMarks.length} 个荧光特殊标记及排序`, 'pink');
  });
}

function renderAll() {
  syncTopbarControls();

  renderCalendar(store, {
    onToggleDone: (lesson) => {
      const nextStatus = lesson.status === 'done' ? 'planned' : 'done';
      store.updateLesson(lesson.id, { status: nextStatus });
      showToast(nextStatus === 'done' ? `✓ 已打卡：${lesson.title}` : `已恢复待上课：${lesson.title}`, 'success');
    },
    onDuplicate: (lesson) => {
      store.duplicateLesson(lesson.id);
      showToast(`已复制课程：${lesson.title}`, 'pink');
    },
    onDelete: (lesson) => {
      store.deleteLesson(lesson.id);
      showToast(`已删除：${lesson.title}（可按 ⌘Z 撤销）`);
    },
    onOpenLedger: (dateIso) => openLedger(dateIso),
  });

  renderSidebar(store, {
    onEditModule: (mod) => {
      openModuleModal(mod, (val) => {
        store.updateModule(val.id, val);
        showToast('课程积木已更新', 'success');
      });
    },
    onDeleteModule: (mod) => {
      store.deleteModule(mod.id);
      showToast(`已移除积木：${mod.title}`);
    },
    onEditStudent: (stu) => {
      openStudentModal(stu, (val) => {
        store.updateStudent(val.id, val);
        showToast(`已更新学员档案：${val.name}`, 'success');
      });
    },
    onDeleteStudent: (stu) => {
      store.deleteStudent(stu.id);
      showToast(`已从名册移除：${stu.name}`);
    },
    onFilterStudent: (name) => store.setFilterStudent(name),
  });

  weekNav?.refreshMonthView();
}

function openQuickCreate(dateIso, startMin, endMin) {
  openLessonModal(
    store,
    {
      date: dateIso || formatDateISO(new Date()),
      startMin: startMin ?? 19 * 60,
      endMin: endMin ?? 21 * 60,
      title: '',
      studentName: store.ui.filterStudent || '',
      colorId: 'pink',
      markId: '',
      status: 'planned',
      note: '',
      billable: true,
      customFee: null,
    },
    (payload) => {
      const hits = store.findConflicts(payload.date, payload.startMin, payload.endMin);
      store.addLesson(payload);
      if (hits.length) {
        showToast(`已排课（注意：与「${hits[0].studentName || hits[0].title}」时间重叠，已并排显示）`, 'pink');
      } else {
        showToast(payload.studentName ? `已为 ${payload.studentName} 排课！` : `已排课：${payload.title}`, 'success');
      }
    }
  );
}

function openEditLesson(lesson) {
  openLessonModal(
    store,
    lesson,
    (payload) => {
      store.updateLesson(payload.id, payload);
      showToast('课程已更新', 'success');
    },
    (id) => {
      store.deleteLesson(id);
      showToast('课程已删除（可按 ⌘Z 撤销）');
    }
  );
}

function scrollToTime(targetMin = 8 * 60 + 30) {
  const scrollEl = document.getElementById('calendarScroll');
  const { startHour, hourHeight } = store.data.settings;
  const clamped = Math.max(startHour * 60, targetMin);
  scrollEl.scrollTop = Math.max(0, minutesToPx(clamped, startHour, hourHeight) - 20);
}

function focusDateAndTime(dateObj, startMin = 8 * 60 + 30) {
  weekNav?.exitMonthMode(null);
  const targetMonday = getMondayOfWeek(dateObj);
  store.setWeekStart(targetMonday, true);
  scrollToTime(startMin);
}

async function boot() {
  if (!isNativeMacApp()) {
    document.body.classList.add('is-browser');
  } else {
    document.querySelector('.topbar')?.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      if (e.target.closest('button, input, select, .week-nav, .filter-chip')) return;
      window.webkit?.messageHandlers?.nativeBridge?.postMessage({ action: 'dragWindow' });
    });
  }

  store.subscribe(renderAll);
  await store.init();
  scrollToTime(8 * 60 + 30);

  weekNav = setupWeekNavigator(store, { onToast: showToast });
  setupHoverTooltip(store);

  setupCommandConsole(store, {
    onFocusDate: (dateObj, startMin) => focusDateAndTime(dateObj, startMin),
    onToast: showToast,
  });

  setupContextMenu(store, {
    onToast: showToast,
    onEditLesson: openEditLesson,
    onManageMarks: openMarksManager,
  });

  setupDragEngine(store, {
    onDropModule: (mod, date, startMin, endMin) => {
      const hits = store.findConflicts(date, startMin, endMin);
      store.addLesson({
        date,
        startMin,
        endMin,
        title: mod.title,
        studentName: store.ui.filterStudent || '',
        colorId: mod.colorId,
        status: 'planned',
        note: mod.note,
        billable: mod.billable !== false,
      });
      if (hits.length) {
        showToast(`⚠️ 已并排排入（与「${hits[0].studentName || hits[0].title}」时段重叠）`, 'pink');
      } else {
        showToast(`已排入「${mod.title}」，点击可指定学员、右键加荧光标记`, 'success');
      }
    },
    onDropStudent: (stu, date, startMin, endMin) => {
      const hits = store.findConflicts(date, startMin, endMin);
      store.addLesson({
        date,
        startMin,
        endMin,
        title: stu.defaultCourse || '一对一课程',
        studentName: stu.name,
        colorId: stu.colorId,
        status: 'planned',
        note: '',
        billable: true,
      });
      if (hits.length) {
        showToast(`⚠️ 已为 ${stu.name} 并排排入（该时段有重叠）`, 'pink');
      } else {
        showToast(`已为学员 ${stu.name} 快速排课！`, 'pink');
      }
    },
    onMoveLesson: (lesson, date, startMin, endMin) => {
      const hits = store.findConflicts(date, startMin, endMin, lesson.id);
      store.updateLesson(lesson.id, { date, startMin, endMin });
      if (hits.length) {
        showToast(`⚠️ 已移动（注意：与「${hits[0].studentName || hits[0].title}」时间重叠）`, 'pink');
      } else {
        showToast('课程时间已调整（颜色自动跟随新时段）', 'success');
      }
    },
    onResizeLesson: (lesson, startMin, endMin) => {
      const hits = store.findConflicts(lesson.date, startMin, endMin, lesson.id);
      store.updateLesson(lesson.id, { startMin, endMin });
      if (hits.length) {
        showToast('⚠️ 时长已更新（与已有课程存在时间重叠）', 'pink');
      } else {
        showToast('课程时长已更新', 'success');
      }
    },
    onClickLesson: (lesson) => openEditLesson(lesson),
    onRangeCreate: (date, startMin, endMin) => openQuickCreate(date, startMin, endMin),
  });

  let resizeTimer = null;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => renderAll(), 80);
  });

  // 左下角浮动排课台收起/展开
  document.getElementById('btnMinConsole').addEventListener('click', () => {
    store.ui.consoleMinimized = true;
    syncTopbarControls();
  });

  document.getElementById('btnExpandConsole').addEventListener('click', () => {
    store.ui.consoleMinimized = false;
    syncTopbarControls();
    setTimeout(() => document.getElementById('nlpInput')?.focus(), 80);
  });

  // 顶栏极简核心按钮
  document.getElementById('btnPrevDay').addEventListener('click', (e) => {
    weekNav.stepDaysAnimated(e.shiftKey ? -7 : -1);
  });
  document.getElementById('btnNextDay').addEventListener('click', (e) => {
    weekNav.stepDaysAnimated(e.shiftKey ? 7 : 1);
  });
  document.getElementById('btnToday').addEventListener('click', () => {
    weekNav.exitMonthMode(null);
    store.goToday();
    scrollToTime(8 * 60 + 30);
  });
  document.getElementById('btnLedger').addEventListener('click', () => openLedger(''));
  document.getElementById('btnClearFilter').addEventListener('click', () => store.clearFilterStudent());
  document.getElementById('btnQuickAdd').addEventListener('click', () => openQuickCreate());

  // ===== 「⋯」三个点杂项菜单控制 =====
  const moreBtn = document.getElementById('btnMoreMenu');
  const morePop = document.getElementById('moreMenuPopover');

  function closeMoreMenu() {
    morePop.classList.add('hidden');
    moreBtn.classList.remove('is-open');
  }

  moreBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const isHidden = morePop.classList.contains('hidden');
    if (isHidden) {
      const rect = moreBtn.getBoundingClientRect();
      morePop.style.top = `${rect.bottom + 8}px`;
      morePop.style.right = `${Math.max(12, window.innerWidth - rect.right)}px`;
      morePop.classList.remove('hidden');
      moreBtn.classList.add('is-open');
    } else {
      closeMoreMenu();
    }
  });

  // 点击菜单内按钮：皮肤/吸附/震动不关闭菜单方便连续试看，其他功能点完收起菜单
  morePop.addEventListener('click', (e) => e.stopPropagation());
  document.addEventListener('click', closeMoreMenu);

  // 皮肤一键切换
  document.getElementById('themePickerGrid').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-theme-pick]');
    if (!btn) return;
    const id = btn.dataset.themePick;
    const opt = THEME_OPTIONS.find(t => t.id === id);
    store.updateSettings({ themeId: id });
    showToast(`🎨 已切换为「${opt?.name || id}」皮肤`, 'success');
  });

  // 吸附精度切换
  document.getElementById('snapSegment').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-snap]');
    if (!btn) return;
    const snap = Number(btn.dataset.snap);
    store.updateSettings({ snapMinutes: snap, gridStepMinutes: snap });
    showToast(`已切换为 ${snap} 分钟吸附`, 'success');
  });

  document.getElementById('btnRulerSettings').addEventListener('click', () => {
    closeMoreMenu();
    openRulerModal(store, (patch) => {
      store.updateSettings(patch);
      showToast(`标尺已更新：${patch.snapMinutes}分吸附 · 行高 ${patch.hourHeight}px`, 'success');
    });
  });

  document.getElementById('actToggleMap').addEventListener('click', closeMoreMenu);

  document.getElementById('actToggleSidebar').addEventListener('click', () => {
    closeMoreMenu();
    store.ui.sidebarCollapsed = !store.ui.sidebarCollapsed;
    syncTopbarControls();
    setTimeout(() => renderAll(), 230);
  });

  document.getElementById('actOpenMarks').addEventListener('click', () => {
    closeMoreMenu();
    openMarksManager();
  });

  document.getElementById('actOpenPricing').addEventListener('click', () => {
    closeMoreMenu();
    openLedger('', 'pricing');
  });

  document.getElementById('actOpenLedger').addEventListener('click', () => {
    closeMoreMenu();
    openLedger('', 'stats');
  });

  document.getElementById('actOpenBills').addEventListener('click', () => {
    closeMoreMenu();
    openLedger('', 'bills');
  });

  document.getElementById('actToggleHaptic').addEventListener('click', () => {
    const next = store.data.settings.hapticEnabled === false;
    store.updateSettings({ hapticEnabled: next });
    if (next) {
      triggerHapticTick('alignment');
      showToast('⚙️ 已开启齿轮动效震感反馈', 'success');
    } else {
      showToast('🔇 已关闭齿轮动效震感');
    }
  });

  document.getElementById('actToggleWatermark').addEventListener('click', () => {
    const next = store.data.settings.watermarkPassthrough === false;
    store.updateSettings({ watermarkPassthrough: next });
    showToast(next ? '🔢 已开启小时底纹穿透气泡' : '已关闭气泡内小时底纹', 'success');
  });

  document.getElementById('actUndo').addEventListener('click', () => {
    if (store.undo()) showToast('已撤销上一步操作');
  });

  document.getElementById('actCopyNextWeek').addEventListener('click', () => {
    closeMoreMenu();
    const cur7Days = getDayRange(store.ui.weekStart, 7);
    const count = store.copyWeekToNext(cur7Days);
    if (count > 0) {
      weekNav.stepDaysAnimated(7);
      showToast(`已将 ${count} 节课程复制到下一周！`, 'pink');
    } else {
      showToast('当前7天没有需要复制的新课程');
    }
  });

  document.getElementById('actClearAll').addEventListener('click', () => {
    closeMoreMenu();
    if (!store.data.lessons.length && !store.data.students.length) {
      showToast('当前课表与学员名册已经是空的');
      return;
    }
    openClearAllModal(store, ({ clearStudents }) => {
      const { lessonCount, studentCount } = store.clearAllSchedule({ clearStudents });
      const parts = [];
      if (lessonCount) parts.push(`${lessonCount} 节课程`);
      if (studentCount) parts.push(`${studentCount} 名学员`);
      showToast(parts.length ? `🧹 已清空 ${parts.join('、')}（可按 ⌘Z 撤销）` : '当前已为空', 'success');
    });
  });

  document.getElementById('actExportAllPng').addEventListener('click', async () => {
    closeMoreMenu();
    const res = await exportSchedulePng(store, store.ui.filterStudent);
    if (res?.ok) showToast('高清课表图片已保存！', 'success');
  });

  document.getElementById('actExportStudentPng').addEventListener('click', () => {
    closeMoreMenu();
    openExportStudentModal(store.data.students, async (name) => {
      const res = await exportSchedulePng(store, name);
      if (res?.ok) showToast(`已导出「${name}」专属课表图！`, 'success');
    });
  });

  document.getElementById('actExportJson').addEventListener('click', async () => {
    closeMoreMenu();
    const res = await exportBackupJson(store);
    if (res?.ok) showToast('数据备份已保存！', 'success');
  });

  document.getElementById('actImportJson').addEventListener('click', async () => {
    closeMoreMenu();
    const nativeRes = await openJsonFile();
    if (nativeRes?.ok && nativeRes.content) {
      try {
        store.importBackup(JSON.parse(nativeRes.content));
        showToast('备份恢复成功！', 'success');
      } catch (err) {
        showToast(err.message || '备份读取失败');
      }
      return;
    }
    if (nativeRes?.fallback) {
      document.getElementById('fileImportInput').click();
    }
  });

  document.getElementById('fileImportInput').addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        store.importBackup(JSON.parse(reader.result));
        showToast('备份恢复成功！', 'success');
      } catch (err) {
        showToast(err.message || '备份读取失败');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  });

  // 侧边栏 Tab 切换
  document.querySelectorAll('.sidebar-tab').forEach(tab => {
    tab.addEventListener('click', () => {
      const target = tab.dataset.tab;
      store.ui.activeTab = target;
      document.querySelectorAll('.sidebar-tab').forEach(t => t.classList.toggle('active', t === tab));
      document.getElementById('panelModules').classList.toggle('active', target === 'modules');
      document.getElementById('panelStudents').classList.toggle('active', target === 'students');
    });
  });

  document.getElementById('btnAddModule').addEventListener('click', () => {
    openModuleModal(null, (val) => {
      store.addModule(val);
      showToast(`已新建积木：${val.title}`, 'success');
    });
  });

  document.getElementById('btnAddStudent').addEventListener('click', () => {
    openStudentModal(null, (val) => {
      store.addStudent(val);
      showToast(`已记住学员：${val.name}`, 'pink');
    });
  });

  document.getElementById('studentSearch').addEventListener('input', (e) => {
    store.ui.studentSearch = e.target.value;
    renderAll();
  });

  document.addEventListener('keydown', (e) => {
    const modKey = e.metaKey || e.ctrlKey;
    const inInput = Boolean(e.target.closest('input, textarea, select'));

    if (e.key === 'Escape') {
      closeModal();
      closeMoreMenu();
      if (weekNav.isMonthMode()) weekNav.exitMonthMode(null);
      return;
    }
    if (modKey && e.key.toLowerCase() === 'z' && !inInput) {
      e.preventDefault();
      if (store.undo()) showToast('已撤销上一步操作');
      return;
    }
    if (modKey && e.key.toLowerCase() === 'n') {
      e.preventDefault();
      openQuickCreate();
    }
  });

  window.__triggerNewLesson = () => openQuickCreate();
  window.__triggerUndo = () => {
    if (store.undo()) showToast('已撤销上一步操作');
  };
  window.__triggerGoToday = () => {
    weekNav.exitMonthMode(null);
    store.goToday();
    scrollToTime(8 * 60 + 30);
  };

  setInterval(() => updateNowIndicator(store), 60000);
}

boot();
