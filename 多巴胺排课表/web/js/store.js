// 核心状态管理、撤销栈、学员记忆、计价规则与周/月/年记账本与持久化模块
import { loadPersistedData, savePersistedData } from './bridge.js';
import { getMondayOfWeek, formatDateISO, addDays, intervalsOverlap, pad2 } from './timeUtils.js';
import { pickNextColor, DOPAMINE_PALETTE, DEFAULT_FLUORESCENT_MARKS } from './palette.js';

export const DEFAULT_PRICING = {
  regularMode: 'hourly',     // 'hourly' 按小时 | 'per_lesson' 按节一口价
  regularRate: 200,          // 正式课标准价格（元/小时 或 元/节）
  trialDefaultPaid: false,   // 试听课默认是否收费（false=默认免费, true=默认收费）
  trialMode: 'per_lesson',   // 'per_lesson' 按次一口价 | 'hourly' 按小时
  trialRate: 100,            // 付费试听标准价格（元/次 或 元/小时）
  customRules: [
    { id: 'rule_mock', name: '全真模考专项', keyword: '模考', mode: 'hourly', rate: 240, enabled: false },
    { id: 'rule_review', name: '答疑复盘', keyword: '答疑', mode: 'per_lesson', rate: 100, enabled: false },
  ],
};

export function inferLessonType(lesson) {
  if (!lesson) return 'regular';
  if (lesson.lessonType === 'regular' || lesson.lessonType === 'trial' || lesson.lessonType === 'other') {
    return lesson.lessonType;
  }
  const title = String(lesson.title || '');
  if (/试听/.test(title)) return 'trial';
  if (/备课|教研|休息/.test(title) && !lesson.studentName) return 'other';
  return 'regular';
}

function normalizePricing(rawPricing, fallbackHourlyRate = 200) {
  const baseRate = Math.max(0, Number(rawPricing?.regularRate ?? fallbackHourlyRate ?? 200) || 0);
  return {
    regularMode: rawPricing?.regularMode === 'per_lesson' ? 'per_lesson' : 'hourly',
    regularRate: baseRate,
    trialDefaultPaid: Boolean(rawPricing?.trialDefaultPaid),
    trialMode: rawPricing?.trialMode === 'hourly' ? 'hourly' : 'per_lesson',
    trialRate: Math.max(0, Number(rawPricing?.trialRate ?? 100) || 0),
    customRules: Array.isArray(rawPricing?.customRules)
      ? rawPricing.customRules.map(r => ({
          id: r.id || `rule_${Math.random().toString(36).slice(2, 7)}`,
          name: (r.name || '自定义课型').trim(),
          keyword: (r.keyword || '').trim(),
          mode: r.mode === 'per_lesson' ? 'per_lesson' : 'hourly',
          rate: Math.max(0, Number(r.rate) || 0),
          enabled: Boolean(r.enabled),
        }))
      : DEFAULT_PRICING.customRules.map(r => ({ ...r })),
  };
}

function genId(prefix = 'id') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function createDefaultData() {
  const modules = [
    {
      id: 'mod_1',
      title: '一对一结构化精讲',
      duration: 90,
      colorId: 'pink',
      note: '框架搭建 + 例题循环',
      billable: true,
    },
    {
      id: 'mod_2',
      title: '全真模考与点评',
      duration: 60,
      colorId: 'cyan',
      note: '计时模拟 + 逐题精批',
      billable: true,
    },
    {
      id: 'mod_3',
      title: '一对一试听测评',
      duration: 60,
      colorId: 'purple',
      note: '学情诊断 + 备考规划',
      billable: true,
    },
    {
      id: 'mod_4',
      title: '真题专项拔高',
      duration: 90,
      colorId: 'orange',
      note: '高频难点专项突破',
      billable: true,
    },
    {
      id: 'mod_5',
      title: '教研备课 / 写逐字稿',
      duration: 60,
      colorId: 'mint',
      note: '自主教研时间（默认不计费）',
      billable: false,
    },
    {
      id: 'mod_6',
      title: '答疑复盘 / 作业批改',
      duration: 30,
      colorId: 'yellow',
      note: '课后跟进反馈',
      billable: true,
    },
  ];

  return {
    version: 4,
    settings: {
      snapMinutes: 30,
      gridStepMinutes: 30,
      hourHeight: 128,      // 大字舒适版：每小时 128px（每半小时 64px），完整容纳时钟底纹时间区+大号学员名
      startHour: 6,
      endHour: 24,
      cardStyle: 'vivid',
      hourlyRate: 200,
      pricing: normalizePricing(DEFAULT_PRICING, 200),
      useTimeRainbow: true,
      themeId: 'dopamine',  // 皮肤配色：'dopamine' | 'obsidian' | 'minimal' | 'morandi' | 'ocean'
      hapticEnabled: true,  // 横向齿轮拨动日期时的震感开关（动效微震 + 触控板反馈）
      watermarkPassthrough: true, // 小时数字底纹穿透显示在课程气泡内部
      demo27Seeded: true,
      v3Migrated: true,
      v4Migrated: true,
    },
    marks: DEFAULT_FLUORESCENT_MARKS.map(m => ({ ...m })),
    modules,
    students: [],
    lessons: [],
  };
}

class ScheduleStore {
  constructor() {
    this.data = createDefaultData();
    this.ui = {
      weekStart: getMondayOfWeek(new Date()),
      filterStudent: '',
      activeTab: 'students',
      sidebarCollapsed: true,
      studentSearch: '',
      consoleMinimized: false,
    };
    this.undoStack = [];
    this.listeners = new Set();
  }

  async init() {
    const loaded = await loadPersistedData();
    if (loaded && Array.isArray(loaded.lessons)) {
      const fallback = createDefaultData();
      const mergedSettings = { ...fallback.settings, ...(loaded.settings || {}) };
      mergedSettings.pricing = normalizePricing(loaded.settings?.pricing, mergedSettings.hourlyRate);
      if (mergedSettings.pricing.regularMode === 'hourly') {
        mergedSettings.hourlyRate = mergedSettings.pricing.regularRate;
      }
      if (!loaded.settings?.v4Migrated) {
        if ((mergedSettings.hourHeight || 96) < 124) mergedSettings.hourHeight = 128;
        mergedSettings.useTimeRainbow = true;
        mergedSettings.v3Migrated = true;
        mergedSettings.v4Migrated = true;
      }
      this.data = {
        version: 4,
        settings: mergedSettings,
        marks: Array.isArray(loaded.marks) && loaded.marks.length
          ? loaded.marks
          : DEFAULT_FLUORESCENT_MARKS.map(m => ({ ...m })),
        modules: Array.isArray(loaded.modules) ? loaded.modules : fallback.modules,
        students: Array.isArray(loaded.students) ? loaded.students : fallback.students,
        lessons: loaded.lessons.map(l => {
          const lType = inferLessonType(l);
          const billable = l.billable !== undefined ? l.billable : lType !== 'other';
          let pricingMode = l.pricingMode;
          if (!pricingMode) {
            if (l.customFee !== null && l.customFee !== undefined && l.customFee !== '') {
              pricingMode = Number(l.customFee) === 0 && billable === false ? 'free' : 'custom';
            } else if (billable === false) {
              pricingMode = 'free';
            } else {
              pricingMode = 'auto';
            }
          }
          return {
            ...l,
            billable,
            customFee: l.customFee !== undefined ? l.customFee : null,
            markId: l.markId || '',
            lessonType: lType,
            pricingMode,
            paymentStatus: l.paymentStatus === 'paid' ? 'paid' : 'unpaid',
          };
        }),
      };
    }

    this.notify();
  }

  clearAllSchedule({ clearStudents = true } = {}) {
    const lessonCount = this.data.lessons.length;
    const studentCount = clearStudents ? this.data.students.length : 0;
    if (!lessonCount && !studentCount) return { lessonCount: 0, studentCount: 0 };
    this.pushUndo();
    this.data.lessons = [];
    if (clearStudents) {
      this.data.students = [];
      this.ui.filterStudent = '';
    }
    this.persist();
    this.notify();
    return { lessonCount, studentCount };
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  notify() {
    for (const fn of this.listeners) fn(this);
  }

  pushUndo() {
    const snap = JSON.stringify({
      lessons: this.data.lessons,
      modules: this.data.modules,
      students: this.data.students,
    });
    this.undoStack.push(snap);
    if (this.undoStack.length > 40) this.undoStack.shift();
  }

  undo() {
    if (!this.undoStack.length) return false;
    const prev = JSON.parse(this.undoStack.pop());
    this.data.lessons = prev.lessons;
    this.data.modules = prev.modules;
    this.data.students = prev.students;
    this.persist();
    this.notify();
    return true;
  }

  canUndo() {
    return this.undoStack.length > 0;
  }

  persist() {
    savePersistedData(this.data);
  }

  // ===== 荧光特殊标记管理（编辑、增删、自定义排序） =====
  getMarkById(markId) {
    if (!markId) return null;
    return (this.data.marks || []).find(m => m.id === markId) || null;
  }

  saveMarks(nextMarks) {
    this.pushUndo();
    this.data.marks = nextMarks.map(m => ({
      id: m.id || genId('mk'),
      name: (m.name || '特殊标记').trim(),
      color: m.color || '#E8FF00',
      textColor: m.textColor || '#1a1f36',
      emoji: m.emoji || '⚡',
    }));
    // 清理被删除的标记引用
    const validIds = new Set(this.data.marks.map(m => m.id));
    for (const l of this.data.lessons) {
      if (l.markId && !validIds.has(l.markId)) l.markId = '';
    }
    this.persist();
    this.notify();
  }

  // ===== 计价规则与记账本收入计算 =====
  getPricing() {
    if (!this.data.settings.pricing) {
      this.data.settings.pricing = normalizePricing(null, this.data.settings.hourlyRate || 200);
    }
    return this.data.settings.pricing;
  }

  getPricingSummaryText() {
    const p = this.getPricing();
    const regUnit = p.regularMode === 'per_lesson' ? '/节' : '/h';
    const trialStr = p.trialDefaultPaid
      ? `试听¥${p.trialRate}${p.trialMode === 'hourly' ? '/h' : '/次'}`
      : '试听免费';
    return `正式¥${p.regularRate}${regUnit} · ${trialStr}`;
  }

  updatePricing(patch) {
    this.pushUndo();
    const merged = normalizePricing({ ...this.getPricing(), ...patch }, this.data.settings.hourlyRate);
    this.data.settings.pricing = merged;
    if (merged.regularMode === 'hourly') {
      this.data.settings.hourlyRate = merged.regularRate;
    }
    this.persist();
    this.notify();
  }

  resetTrialLessonsToAuto() {
    this.pushUndo();
    let count = 0;
    for (const l of this.data.lessons) {
      if (inferLessonType(l) === 'trial') {
        l.lessonType = 'trial';
        l.pricingMode = 'auto';
        l.customFee = null;
        l.billable = true;
        count++;
      }
    }
    this.persist();
    this.notify();
    return count;
  }

  getLessonPricingDetail(lesson) {
    const p = this.getPricing();
    const lessonType = inferLessonType(lesson);
    const isTrial = lessonType === 'trial';
    const isPaid = lesson?.paymentStatus === 'paid';
    const hours = Math.max(0, ((lesson?.endMin || 0) - (lesson?.startMin || 0)) / 60);
    const hoursStr = +hours.toFixed(2);

    if (!lesson || lesson.status === 'canceled') {
      return { fee: 0, label: '请假取消', ruleDesc: '已取消不计费', isTrial, isFree: true, lessonType, isPaid: false };
    }

    // 1. 显式指定免费 / 不计费
    if (lesson.pricingMode === 'free' || (lesson.billable === false && lesson.pricingMode !== 'paid_trial' && lesson.pricingMode !== 'custom')) {
      return {
        fee: 0,
        label: isTrial ? '免费试听' : '不计费',
        ruleDesc: isTrial ? '本节免费试听' : '不计入收入',
        isTrial,
        isFree: true,
        lessonType,
        isPaid,
      };
    }

    // 2. 自定义一口价
    if (lesson.pricingMode === 'custom' || (lesson.customFee !== null && lesson.customFee !== undefined && lesson.customFee !== '')) {
      const fee = Math.round(Math.max(0, Number(lesson.customFee) || 0) * 100) / 100;
      return {
        fee,
        label: isTrial ? (fee > 0 ? '付费试听' : '免费试听') : '自定义价',
        ruleDesc: `自定义一口价 ¥${fee}`,
        isTrial,
        isFree: fee <= 0,
        lessonType,
        isPaid,
      };
    }

    // 3. 教研/非课项
    if (lessonType === 'other') {
      return {
        fee: 0,
        label: '教研/备课',
        ruleDesc: '非教学收费项',
        isTrial: false,
        isFree: true,
        lessonType,
        isPaid: false,
      };
    }

    // 4. 试听课规则（支持单节强制付费试听或跟随全局默认）
    if (isTrial) {
      const chargeTrial = lesson.pricingMode === 'paid_trial' || (lesson.pricingMode !== 'free' && p.trialDefaultPaid);
      if (!chargeTrial) {
        return {
          fee: 0,
          label: '免费试听',
          ruleDesc: '按规则：试听免费',
          isTrial: true,
          isFree: true,
          lessonType,
          isPaid,
        };
      }
      const fee = p.trialMode === 'hourly'
        ? Math.round(hours * p.trialRate * 100) / 100
        : Math.round(p.trialRate * 100) / 100;
      const ruleDesc = p.trialMode === 'hourly'
        ? `付费试听 ${hoursStr}h × ¥${p.trialRate}/h`
        : `付费试听一口价 ¥${p.trialRate}/次`;
      return {
        fee,
        label: '付费试听',
        ruleDesc,
        isTrial: true,
        isFree: fee <= 0,
        lessonType,
        isPaid,
      };
    }

    // 5. 正式课：优先匹配启用的自定义课型价目规则
    const title = String(lesson.title || '');
    for (const rule of (p.customRules || [])) {
      if (!rule.enabled || !rule.keyword) continue;
      if (title.includes(rule.keyword)) {
        const fee = rule.mode === 'per_lesson'
          ? Math.round(rule.rate * 100) / 100
          : Math.round(hours * rule.rate * 100) / 100;
        const ruleDesc = rule.mode === 'per_lesson'
          ? `${rule.name} ¥${rule.rate}/节`
          : `${rule.name} ${hoursStr}h × ¥${rule.rate}/h`;
        return {
          fee,
          label: rule.name,
          ruleDesc,
          isTrial: false,
          isFree: fee <= 0,
          lessonType,
          isPaid,
        };
      }
    }

    // 6. 正式课标准计价
    const fee = p.regularMode === 'per_lesson'
      ? Math.round(p.regularRate * 100) / 100
      : Math.round(hours * p.regularRate * 100) / 100;
    const ruleDesc = p.regularMode === 'per_lesson'
      ? `正式课 ¥${p.regularRate}/节`
      : `正式课 ${hoursStr}h × ¥${p.regularRate}/h`;
    return {
      fee,
      label: '正式课',
      ruleDesc,
      isTrial: false,
      isFree: fee <= 0,
      lessonType,
      isPaid,
    };
  }

  getLessonFee(lesson) {
    return this.getLessonPricingDetail(lesson).fee;
  }

  toggleLessonPayment(id) {
    const l = this.data.lessons.find(x => x.id === id);
    if (!l) return null;
    this.pushUndo();
    l.paymentStatus = l.paymentStatus === 'paid' ? 'unpaid' : 'paid';
    this.persist();
    this.notify();
    return l.paymentStatus;
  }

  markLessonsPaid(ids, paid = true) {
    if (!ids?.length) return 0;
    this.pushUndo();
    const idSet = new Set(ids);
    let changed = 0;
    for (const l of this.data.lessons) {
      if (idSet.has(l.id)) {
        const next = paid ? 'paid' : 'unpaid';
        if (l.paymentStatus !== next) {
          l.paymentStatus = next;
          changed++;
        }
      }
    }
    if (changed > 0) {
      this.persist();
      this.notify();
    }
    return changed;
  }

  getDailyRevenue(dateIso, studentFilter = '') {
    let total = 0;
    for (const l of this.data.lessons) {
      if (l.date !== dateIso) continue;
      if (studentFilter && l.studentName !== studentFilter) continue;
      total += this.getLessonFee(l);
    }
    return Math.round(total * 100) / 100;
  }

  // 全周期财务统计引擎（支持周 / 月 / 年 / 单日 / 全部汇总，输出 KPI、柱状图序列、流水明细与学员账单）
  getPeriodFinanceReport(periodType = 'week', anchorDate = new Date(), opts = {}) {
    const anchor = anchorDate instanceof Date ? new Date(anchorDate) : new Date(String(anchorDate) + 'T00:00:00');
    const year = anchor.getFullYear();
    const month = anchor.getMonth() + 1;
    let periodLabel = '';
    let startIso = '';
    let endIso = '';
    let dateMatcher = () => true;
    const bars = [];

    if (periodType === 'day') {
      const iso = formatDateISO(anchor);
      startIso = iso;
      endIso = iso;
      periodLabel = `${year}年${month}月${anchor.getDate()}日`;
      dateMatcher = (d) => d === iso;
      bars.push({ key: iso, label: `${month}/${anchor.getDate()}`, revenue: 0, paid: 0, count: 0, hours: 0 });
    } else if (periodType === 'week') {
      const monday = getMondayOfWeek(anchor);
      const sunday = addDays(monday, 6);
      startIso = formatDateISO(monday);
      endIso = formatDateISO(sunday);
      periodLabel = `${monday.getMonth() + 1}月${monday.getDate()}日 – ${sunday.getMonth() + 1}月${sunday.getDate()}日`;
      const wkNames = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
      const daySet = new Set();
      for (let i = 0; i < 7; i++) {
        const d = addDays(monday, i);
        const iso = formatDateISO(d);
        daySet.add(iso);
        bars.push({ key: iso, label: wkNames[i], subLabel: `${d.getMonth() + 1}/${d.getDate()}`, revenue: 0, paid: 0, count: 0, hours: 0 });
      }
      dateMatcher = (d) => daySet.has(d);
    } else if (periodType === 'month') {
      const prefix = `${year}-${pad2(month)}`;
      const lastDay = new Date(year, month, 0).getDate();
      startIso = `${prefix}-01`;
      endIso = `${prefix}-${pad2(lastDay)}`;
      periodLabel = `${year}年${month}月`;
      dateMatcher = (d) => d.startsWith(prefix);
      // 按每月 1-7 / 8-14 / 15-21 / 22-28 / 29-月末 分为 4~5 段周统计柱
      const ranges = [
        [1, 7, '第1周'],
        [8, 14, '第2周'],
        [15, 21, '第3周'],
        [22, 28, '第4周'],
      ];
      if (lastDay > 28) ranges.push([29, lastDay, '月末']);
      for (const [s, e, lbl] of ranges) {
        bars.push({ key: `${s}-${e}`, startDay: s, endDay: e, label: lbl, subLabel: `${s}-${e}日`, revenue: 0, paid: 0, count: 0, hours: 0 });
      }
    } else if (periodType === 'year') {
      const prefix = `${year}-`;
      startIso = `${year}-01-01`;
      endIso = `${year}-12-31`;
      periodLabel = `${year}年 全年`;
      dateMatcher = (d) => d.startsWith(prefix);
      for (let m = 1; m <= 12; m++) {
        bars.push({ key: `${year}-${pad2(m)}`, label: `${m}月`, subLabel: '', revenue: 0, paid: 0, count: 0, hours: 0 });
      }
    } else {
      periodLabel = '全部历史汇总';
      dateMatcher = () => true;
    }

    const filterType = opts.typeFilter || 'all';       // all | regular | paid_trial | free_trial
    const filterPay = opts.payFilter || 'all';         // all | paid | unpaid
    const filterStudent = opts.studentFilter || '';

    const rawPeriodLessons = this.data.lessons
      .filter(l => l.status !== 'canceled' && dateMatcher(l.date))
      .sort((a, b) => (a.date === b.date ? a.startMin - b.startMin : a.date.localeCompare(b.date)));

    const stats = {
      totalRevenue: 0,
      paidRevenue: 0,
      unpaidRevenue: 0,
      doneRevenue: 0,
      totalCount: 0,
      totalHours: 0,
      doneHours: 0,
      regularCount: 0,
      regularHours: 0,
      regularRevenue: 0,
      trialPaidCount: 0,
      trialPaidRevenue: 0,
      trialFreeCount: 0,
      otherCount: 0,
    };

    const billMap = new Map();
    const enrichedAll = [];

    for (const l of rawPeriodLessons) {
      const detail = this.getLessonPricingDetail(l);
      const hrs = Math.max(0, (l.endMin - l.startMin) / 60);
      const fee = detail.fee;
      const isPaid = l.paymentStatus === 'paid';
      const item = { lesson: l, detail, hours: hrs, fee, isPaid };
      enrichedAll.push(item);

      stats.totalCount += 1;
      stats.totalHours += hrs;
      stats.totalRevenue += fee;
      if (fee > 0) {
        if (isPaid) stats.paidRevenue += fee;
        else stats.unpaidRevenue += fee;
      }
      if (l.status === 'done') {
        stats.doneRevenue += fee;
        stats.doneHours += hrs;
      }

      if (detail.lessonType === 'trial') {
        if (fee > 0) {
          stats.trialPaidCount += 1;
          stats.trialPaidRevenue += fee;
        } else {
          stats.trialFreeCount += 1;
        }
      } else if (detail.lessonType === 'other') {
        stats.otherCount += 1;
      } else {
        stats.regularCount += 1;
        stats.regularHours += hrs;
        stats.regularRevenue += fee;
      }

      // 填充趋势柱状图
      if (periodType === 'day' && bars[0]) {
        bars[0].revenue += fee;
        if (isPaid) bars[0].paid += fee;
        bars[0].count += 1;
        bars[0].hours += hrs;
      } else if (periodType === 'week') {
        const b = bars.find(x => x.key === l.date);
        if (b) {
          b.revenue += fee;
          if (isPaid) b.paid += fee;
          b.count += 1;
          b.hours += hrs;
        }
      } else if (periodType === 'month') {
        const dayNum = Number(l.date.slice(8, 10));
        const b = bars.find(x => dayNum >= x.startDay && dayNum <= x.endDay);
        if (b) {
          b.revenue += fee;
          if (isPaid) b.paid += fee;
          b.count += 1;
          b.hours += hrs;
        }
      } else if (periodType === 'year') {
        const ym = l.date.slice(0, 7);
        const b = bars.find(x => x.key === ym);
        if (b) {
          b.revenue += fee;
          if (isPaid) b.paid += fee;
          b.count += 1;
          b.hours += hrs;
        }
      } else if (periodType === 'all') {
        const ym = l.date.slice(0, 7);
        let b = bars.find(x => x.key === ym);
        if (!b) {
          b = { key: ym, label: ym.slice(2), subLabel: '', revenue: 0, paid: 0, count: 0, hours: 0 };
          bars.push(b);
        }
        b.revenue += fee;
        if (isPaid) b.paid += fee;
        b.count += 1;
        b.hours += hrs;
      }

      // 汇总学员账单（跳过无学员名的纯教研项）
      if (l.studentName || fee > 0) {
        const stuKey = l.studentName || '未填写学员';
        let bill = billMap.get(stuKey);
        if (!bill) {
          bill = {
            studentName: stuKey,
            totalFee: 0,
            paidFee: 0,
            unpaidFee: 0,
            totalCount: 0,
            totalHours: 0,
            regularCount: 0,
            trialPaidCount: 0,
            trialFreeCount: 0,
            unpaidIds: [],
            items: [],
          };
          billMap.set(stuKey, bill);
        }
        bill.totalFee += fee;
        bill.totalCount += 1;
        bill.totalHours += hrs;
        if (fee > 0) {
          if (isPaid) bill.paidFee += fee;
          else {
            bill.unpaidFee += fee;
            bill.unpaidIds.push(l.id);
          }
        }
        if (detail.lessonType === 'trial') {
          if (fee > 0) bill.trialPaidCount += 1;
          else bill.trialFreeCount += 1;
        } else {
          bill.regularCount += 1;
        }
        bill.items.push(item);
      }
    }

    if (periodType === 'all') {
      bars.sort((a, b) => a.key.localeCompare(b.key));
    }

    // 金额精度归整
    for (const k of ['totalRevenue', 'paidRevenue', 'unpaidRevenue', 'doneRevenue', 'regularRevenue', 'trialPaidRevenue']) {
      stats[k] = Math.round(stats[k] * 100) / 100;
    }

    const filteredItems = enrichedAll.filter(({ lesson, detail, fee, isPaid }) => {
      if (filterStudent && lesson.studentName !== filterStudent) return false;
      if (filterType === 'regular' && detail.lessonType !== 'regular') return false;
      if (filterType === 'paid_trial' && !(detail.lessonType === 'trial' && fee > 0)) return false;
      if (filterType === 'free_trial' && !(detail.lessonType === 'trial' && fee <= 0)) return false;
      if (filterPay === 'paid' && !(fee > 0 && isPaid)) return false;
      if (filterPay === 'unpaid' && !(fee > 0 && !isPaid)) return false;
      return true;
    });

    const bills = [...billMap.values()]
      .map(b => ({
        ...b,
        totalFee: Math.round(b.totalFee * 100) / 100,
        paidFee: Math.round(b.paidFee * 100) / 100,
        unpaidFee: Math.round(b.unpaidFee * 100) / 100,
      }))
      .sort((a, b) => (b.totalFee - a.totalFee) || (b.totalCount - a.totalCount));

    return {
      periodType,
      periodLabel,
      startIso,
      endIso,
      stats,
      bars,
      items: filteredItems,
      allItems: enrichedAll,
      bills,
    };
  }

  getRevenueSummary(weekDates) {
    const todayIso = formatDateISO(new Date());
    const currentMonthPrefix = todayIso.slice(0, 7);
    const weekSet = new Set(weekDates.map(d => d.iso));

    let todayTotal = 0;
    let weekTotal = 0;
    let weekDone = 0;
    let monthTotal = 0;
    let allTotal = 0;
    let allDone = 0;
    const byStudent = new Map();

    for (const l of this.data.lessons) {
      const fee = this.getLessonFee(l);
      const hrs = l.status === 'canceled' ? 0 : (l.endMin - l.startMin) / 60;

      if (l.date === todayIso) todayTotal += fee;
      if (weekSet.has(l.date)) {
        weekTotal += fee;
        if (l.status === 'done') weekDone += fee;
      }
      if (l.date.startsWith(currentMonthPrefix)) monthTotal += fee;
      allTotal += fee;
      if (l.status === 'done') allDone += fee;

      if (l.studentName && l.status !== 'canceled') {
        const cur = byStudent.get(l.studentName) || { name: l.studentName, count: 0, hours: 0, revenue: 0 };
        cur.count += 1;
        cur.hours += hrs;
        cur.revenue += fee;
        byStudent.set(l.studentName, cur);
      }
    }

    const studentRanking = [...byStudent.values()].sort((a, b) => b.revenue - a.revenue);
    return {
      todayTotal,
      weekTotal,
      weekDone,
      monthTotal,
      allTotal,
      allDone,
      studentRanking,
    };
  }

  // ===== 冲突/重复时间检测 =====
  findConflicts(date, startMin, endMin, excludeId = null) {
    return this.data.lessons.filter(l => {
      if (l.id === excludeId) return false;
      if (l.date !== date) return false;
      if (l.status === 'canceled') return false;
      return intervalsOverlap(startMin, endMin, l.startMin, l.endMin);
    });
  }

  // 自动寻找同一天或之后最近的无冲突空闲时段
  findNextAvailableSlot(date, startMin, duration) {
    const { startHour, endHour, snapMinutes } = this.data.settings;
    const minDay = startHour * 60;
    const maxDay = endHour * 60;
    const step = Math.max(15, snapMinutes || 30);

    let candidate = Math.max(minDay, startMin);
    while (candidate + duration <= maxDay) {
      if (!this.findConflicts(date, candidate, candidate + duration).length) {
        return { date, startMin: candidate, endMin: candidate + duration };
      }
      candidate += step;
    }
    return null;
  }

  // 自动记忆新学员姓名
  ensureStudentRemembered(studentName, colorId, courseTitle) {
    const clean = (studentName || '').trim();
    if (!clean) return null;
    const existing = this.data.students.find(s => s.name === clean);
    if (existing) return existing;
    const stu = {
      id: genId('stu'),
      name: clean,
      colorId: colorId || pickNextColor(this.data.students.length).id,
      defaultCourse: courseTitle || '一对一课程',
      totalPackage: 0,
      note: '',
    };
    this.data.students.unshift(stu);
    return stu;
  }

  getStudentByName(name) {
    const clean = (name || '').trim();
    if (!clean) return null;
    return this.data.students.find(s => s.name === clean) || null;
  }

  // 课程 CRUD
  addLesson(lessonInput, recordUndo = true) {
    if (recordUndo) this.pushUndo();
    const studentName = (lessonInput.studentName || '').trim();
    let colorId = lessonInput.colorId;
    if (studentName) {
      const stu = this.ensureStudentRemembered(studentName, colorId, lessonInput.title);
      if (!colorId && stu) colorId = stu.colorId;
    }
    const title = (lessonInput.title || '一对一课程').trim();
    const lessonType = lessonInput.lessonType || inferLessonType({ title, studentName });
    const isPrep = lessonType === 'other';
    const lesson = {
      id: genId('les'),
      date: lessonInput.date,
      startMin: lessonInput.startMin,
      endMin: lessonInput.endMin,
      title,
      studentName,
      colorId: colorId || pickNextColor(this.data.lessons.length).id,
      status: lessonInput.status || 'planned',
      note: (lessonInput.note || '').trim(),
      billable: lessonInput.billable !== undefined ? lessonInput.billable : !isPrep,
      customFee: lessonInput.customFee !== undefined ? lessonInput.customFee : null,
      lessonType,
      pricingMode: lessonInput.pricingMode || (lessonInput.billable === false ? 'free' : (lessonInput.customFee !== null && lessonInput.customFee !== undefined ? 'custom' : 'auto')),
      paymentStatus: lessonInput.paymentStatus === 'paid' ? 'paid' : 'unpaid',
      markId: lessonInput.markId || '',
    };
    this.data.lessons.push(lesson);
    this.persist();
    this.notify();
    return lesson;
  }

  // 批量新增课程（单次撤销）
  addLessonsBatch(inputs, replaceConflicts = false) {
    if (!inputs.length) return [];
    this.pushUndo();
    const created = [];
    for (const inp of inputs) {
      if (replaceConflicts) {
        const conflicts = this.findConflicts(inp.date, inp.startMin, inp.endMin);
        const ids = new Set(conflicts.map(c => c.id));
        this.data.lessons = this.data.lessons.filter(l => !ids.has(l.id));
      }
      const studentName = (inp.studentName || '').trim();
      let colorId = inp.colorId;
      if (studentName) {
        const stu = this.ensureStudentRemembered(studentName, colorId, inp.title);
        if (!colorId && stu) colorId = stu.colorId;
      }
      const title = (inp.title || '一对一课程').trim();
      const lessonType = inp.lessonType || inferLessonType({ title, studentName });
      const isPrep = lessonType === 'other';
      const lesson = {
        id: genId('les'),
        date: inp.date,
        startMin: inp.startMin,
        endMin: inp.endMin,
        title,
        studentName,
        colorId: colorId || DOPAMINE_PALETTE[created.length % DOPAMINE_PALETTE.length].id,
        status: inp.status || 'planned',
        note: (inp.note || '').trim(),
        billable: inp.billable !== undefined ? inp.billable : !isPrep,
        customFee: inp.customFee !== undefined ? inp.customFee : null,
        lessonType,
        pricingMode: inp.pricingMode || (inp.billable === false ? 'free' : (inp.customFee !== null && inp.customFee !== undefined ? 'custom' : 'auto')),
        paymentStatus: inp.paymentStatus === 'paid' ? 'paid' : 'unpaid',
        markId: inp.markId || '',
      };
      this.data.lessons.push(lesson);
      created.push(lesson);
    }
    this.persist();
    this.notify();
    return created;
  }

  updateLesson(id, patch, recordUndo = true) {
    const idx = this.data.lessons.findIndex(l => l.id === id);
    if (idx === -1) return null;
    if (recordUndo) this.pushUndo();
    const merged = { ...this.data.lessons[idx], ...patch };
    if (merged.studentName) {
      merged.studentName = merged.studentName.trim();
      this.ensureStudentRemembered(merged.studentName, merged.colorId, merged.title);
    }
    this.data.lessons[idx] = merged;
    this.persist();
    this.notify();
    return merged;
  }

  deleteLesson(id) {
    this.pushUndo();
    this.data.lessons = this.data.lessons.filter(l => l.id !== id);
    this.persist();
    this.notify();
  }

  deleteLessonsByIds(ids) {
    if (!ids.length) return;
    this.pushUndo();
    const set = new Set(ids);
    this.data.lessons = this.data.lessons.filter(l => !set.has(l.id));
    this.persist();
    this.notify();
  }

  duplicateLesson(id) {
    const src = this.data.lessons.find(l => l.id === id);
    if (!src) return null;
    const dur = src.endMin - src.startMin;
    const maxEnd = this.data.settings.endHour * 60;
    let nextStart = src.endMin;
    let nextDate = src.date;
    if (nextStart + dur > maxEnd) {
      const dt = new Date(src.date + 'T00:00:00');
      dt.setDate(dt.getDate() + 1);
      nextDate = formatDateISO(dt);
      nextStart = src.startMin;
    }
    return this.addLesson({
      ...src,
      date: nextDate,
      startMin: nextStart,
      endMin: nextStart + dur,
      status: 'planned',
    });
  }

  copyWeekToNext(weekDates) {
    const isoSet = new Set(weekDates.map(d => d.iso));
    const currentWeekLessons = this.data.lessons.filter(l => isoSet.has(l.date));
    if (!currentWeekLessons.length) return 0;

    this.pushUndo();
    let added = 0;
    for (const l of currentWeekLessons) {
      const nextDateObj = addDays(new Date(l.date + 'T00:00:00'), 7);
      const nextIso = formatDateISO(nextDateObj);
      const exists = this.data.lessons.some(
        x => x.date === nextIso && x.startMin === l.startMin && x.endMin === l.endMin && x.title === l.title && x.studentName === l.studentName
      );
      if (!exists) {
        this.data.lessons.push({
          ...l,
          id: genId('les'),
          date: nextIso,
          status: 'planned',
        });
        added++;
      }
    }
    if (added > 0) {
      this.persist();
      this.notify();
    }
    return added;
  }

  // 课程积木 CRUD
  addModule(modInput) {
    this.pushUndo();
    const mod = {
      id: genId('mod'),
      title: (modInput.title || '新课程积木').trim(),
      duration: Math.max(15, Number(modInput.duration) || 60),
      colorId: modInput.colorId || pickNextColor(this.data.modules.length).id,
      note: (modInput.note || '').trim(),
      billable: modInput.billable !== undefined ? modInput.billable : true,
    };
    this.data.modules.push(mod);
    this.persist();
    this.notify();
    return mod;
  }

  updateModule(id, patch) {
    const idx = this.data.modules.findIndex(m => m.id === id);
    if (idx === -1) return;
    this.pushUndo();
    this.data.modules[idx] = { ...this.data.modules[idx], ...patch };
    this.persist();
    this.notify();
  }

  deleteModule(id) {
    this.pushUndo();
    this.data.modules = this.data.modules.filter(m => m.id !== id);
    this.persist();
    this.notify();
  }

  // 学员名册 CRUD
  addStudent(stuInput) {
    this.pushUndo();
    const name = (stuInput.name || '').trim();
    if (!name) return null;
    const exist = this.data.students.find(s => s.name === name);
    if (exist) {
      Object.assign(exist, {
        colorId: stuInput.colorId || exist.colorId,
        defaultCourse: stuInput.defaultCourse ?? exist.defaultCourse,
        totalPackage: Number(stuInput.totalPackage) || 0,
        note: (stuInput.note ?? exist.note).trim(),
      });
      this.persist();
      this.notify();
      return exist;
    }
    const stu = {
      id: genId('stu'),
      name,
      colorId: stuInput.colorId || pickNextColor(this.data.students.length).id,
      defaultCourse: (stuInput.defaultCourse || '一对一课程').trim(),
      totalPackage: Number(stuInput.totalPackage) || 0,
      note: (stuInput.note || '').trim(),
    };
    this.data.students.unshift(stu);
    this.persist();
    this.notify();
    return stu;
  }

  updateStudent(id, patch) {
    const idx = this.data.students.findIndex(s => s.id === id);
    if (idx === -1) return;
    this.pushUndo();
    const oldName = this.data.students[idx].name;
    const newName = (patch.name ?? oldName).trim();
    this.data.students[idx] = { ...this.data.students[idx], ...patch, name: newName };
    if (newName && oldName !== newName) {
      for (const l of this.data.lessons) {
        if (l.studentName === oldName) l.studentName = newName;
      }
      if (this.ui.filterStudent === oldName) {
        this.ui.filterStudent = newName;
      }
    }
    this.persist();
    this.notify();
  }

  deleteStudent(id) {
    const stu = this.data.students.find(s => s.id === id);
    this.pushUndo();
    this.data.students = this.data.students.filter(s => s.id !== id);
    if (stu && this.ui.filterStudent === stu.name) {
      this.ui.filterStudent = '';
    }
    this.persist();
    this.notify();
  }

  getStudentStats(studentName, weekDates) {
    const isoSet = new Set(weekDates.map(d => d.iso));
    let totalCount = 0;
    let doneCount = 0;
    let weekCount = 0;
    let totalMinutes = 0;
    let totalRevenue = 0;
    for (const l of this.data.lessons) {
      if (l.studentName === studentName && l.status !== 'canceled') {
        totalCount++;
        totalMinutes += (l.endMin - l.startMin);
        totalRevenue += this.getLessonFee(l);
        if (l.status === 'done') doneCount++;
        if (isoSet.has(l.date)) weekCount++;
      }
    }
    return { totalCount, doneCount, weekCount, totalHours: +(totalMinutes / 60).toFixed(1), totalRevenue };
  }

  updateSettings(patch) {
    this.data.settings = { ...this.data.settings, ...patch };
    this.persist();
    this.notify();
  }

  importBackup(rawObj) {
    if (!rawObj || !Array.isArray(rawObj.lessons)) {
      throw new Error('备份文件格式不正确');
    }
    this.pushUndo();
    const fallback = createDefaultData();
    const mergedSettings = { ...fallback.settings, ...(rawObj.settings || {}) };
    mergedSettings.pricing = normalizePricing(rawObj.settings?.pricing, mergedSettings.hourlyRate);
    this.data = {
      version: 4,
      settings: mergedSettings,
      marks: Array.isArray(rawObj.marks) && rawObj.marks.length ? rawObj.marks : this.data.marks,
      modules: Array.isArray(rawObj.modules) ? rawObj.modules : this.data.modules,
      students: Array.isArray(rawObj.students) ? rawObj.students : this.data.students,
      lessons: rawObj.lessons.map(l => {
        const lType = inferLessonType(l);
        return {
          ...l,
          lessonType: lType,
          pricingMode: l.pricingMode || (l.billable === false ? 'free' : (l.customFee !== null && l.customFee !== undefined ? 'custom' : 'auto')),
          paymentStatus: l.paymentStatus === 'paid' ? 'paid' : 'unpaid',
        };
      }),
    };
    this.persist();
    this.notify();
  }

  setWeekStart(dateObj, snapToMonday = false) {
    this.ui.weekStart = snapToMonday
      ? getMondayOfWeek(dateObj)
      : new Date(dateObj.getFullYear(), dateObj.getMonth(), dateObj.getDate());
    this.notify();
  }

  shiftDays(deltaDays) {
    if (!deltaDays) return;
    this.ui.weekStart = addDays(this.ui.weekStart, deltaDays);
    this.notify();
  }

  setWeekOffset(deltaWeeks) {
    this.ui.weekStart = addDays(this.ui.weekStart, deltaWeeks * 7);
    this.notify();
  }

  goToday() {
    this.ui.weekStart = getMondayOfWeek(new Date());
    this.notify();
  }

  setFilterStudent(name) {
    this.ui.filterStudent = this.ui.filterStudent === name ? '' : name;
    this.notify();
  }

  clearFilterStudent() {
    this.ui.filterStudent = '';
    this.notify();
  }
}

export const store = new ScheduleStore();
