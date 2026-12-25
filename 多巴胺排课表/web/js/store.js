// 核心状态管理、撤销栈、学员记忆、记账本收入核算、27日实验数据与持久化模块
import { loadPersistedData, savePersistedData } from './bridge.js';
import { getMondayOfWeek, formatDateISO, addDays, intervalsOverlap } from './timeUtils.js';
import { pickNextColor, DOPAMINE_PALETTE, DEFAULT_FLUORESCENT_MARKS } from './palette.js';

function genId(prefix = 'id') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

// 生成 2026-12-27（周日）从 08:30 到 23:30 排满 15 小时的历史压力测试样本
export function buildDec27ExperimentLessons() {
  const targetDate = '2026-12-27';
  const slots = [
    { start: 8 * 60 + 30, dur: 90, student: '苏小满', title: '一对一结构化精讲', colorId: 'pink', note: '早课 · 综合分析单现象拆解' },
    { start: 10 * 60, dur: 120, student: '陆星河', title: '全真模考与点评', colorId: 'cyan', note: '2小时连堂 · 国考真题全真计时' },
    { start: 12 * 60, dur: 60, student: '林知夏', title: '答疑复盘 / 作业批改', colorId: 'yellow', note: '午间语音复盘与逐字稿纠偏' },
    { start: 13 * 60, dur: 90, student: '沈清川', title: '真题专项拔高', colorId: 'orange', note: '应急应变稳准狠长实战' },
    { start: 14 * 60 + 30, dur: 120, student: '顾念安', title: '一对一结构化精讲', colorId: 'purple', note: '2小时连堂 · 辩证类串子法+掀桌子法' },
    { start: 16 * 60 + 30, dur: 90, student: '江屿白', title: '一对一试听测评', colorId: 'mint', note: '首次摸底测评与备考方案' },
    { start: 18 * 60, dur: 60, student: '许嘉木', title: '情景模拟专项课', colorId: 'lime', note: '进情理法退全流程带练' },
    { start: 19 * 60, dur: 120, student: '程一诺', title: '全真模考与点评', colorId: 'blue', note: '晚间黄金档 · 2小时高强度对练' },
    { start: 21 * 60, dur: 90, student: '周砚书', title: '真题专项拔高', colorId: 'magenta', note: '人际关系与计划组织综合' },
    { start: 22 * 60 + 30, dur: 60, student: '温如初', title: '冲刺押题复盘', colorId: 'coral', note: '睡前热点梳理与考前定调' },
  ];

  return slots.map((s, idx) => ({
    id: `les_exp27_${idx + 1}_${Math.random().toString(36).slice(2, 5)}`,
    date: targetDate,
    startMin: s.start,
    endMin: s.start + s.dur,
    title: s.title,
    studentName: s.student,
    colorId: s.colorId,
    status: 'planned',
    note: s.note,
    billable: true,
    customFee: null, // null 表示自动按 时长×全局时薪(¥200/h) 计算
  }));
}

function createDefaultData() {
  const monday = getMondayOfWeek(new Date());
  const d0 = formatDateISO(monday);
  const d1 = formatDateISO(addDays(monday, 1));
  const d2 = formatDateISO(addDays(monday, 2));
  const d4 = formatDateISO(addDays(monday, 4));
  const d5 = formatDateISO(addDays(monday, 5));

  const students = [
    {
      id: 'stu_1',
      name: '林小晴',
      colorId: 'pink',
      defaultCourse: '一对一结构化精讲',
      totalPackage: 12,
      note: '省考冲刺 · 综合分析薄弱',
    },
    {
      id: 'stu_2',
      name: '陈子豪',
      colorId: 'cyan',
      defaultCourse: '全真模考与点评',
      totalPackage: 8,
      note: '国考在职 · 晚上和周末方便',
    },
    {
      id: 'stu_3',
      name: '周雨桐',
      colorId: 'purple',
      defaultCourse: '一对一试听测评',
      totalPackage: 6,
      note: '事业单位 · 语速偏快需放慢',
    },
  ];

  const modules = [
    {
      id: 'mod_1',
      title: '一对一结构化精讲',
      duration: 120,
      colorId: 'pink',
      note: '2小时连堂 · 框架搭建+例题循环',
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

  const baseLessons = [
    {
      id: 'les_demo_1',
      date: d0,
      startMin: 19 * 60,
      endMin: 21 * 60,
      title: '一对一结构化精讲',
      studentName: '林小晴',
      colorId: 'pink',
      status: 'done',
      note: '第4节 · 辩证类串子法演练',
      billable: true,
      customFee: null,
    },
    {
      id: 'les_demo_2',
      date: d1,
      startMin: 19 * 60,
      endMin: 21 * 60,
      title: '全真模考与点评',
      studentName: '陈子豪',
      colorId: 'cyan',
      status: 'done',
      note: '3道真题限时15分钟',
      billable: true,
      customFee: null,
    },
    {
      id: 'les_demo_3',
      date: d2,
      startMin: 14 * 60,
      endMin: 15 * 60,
      title: '教研备课 / 写逐字稿',
      studentName: '',
      colorId: 'mint',
      status: 'done',
      note: '整理本周高频真题示范稿',
      billable: false,
      customFee: 0,
    },
    {
      id: 'les_demo_4',
      date: d4,
      startMin: 19 * 60 + 30,
      endMin: 20 * 60 + 30,
      title: '一对一试听测评',
      studentName: '周雨桐',
      colorId: 'purple',
      status: 'planned',
      note: '首次诊断课',
      billable: true,
      customFee: null,
    },
    {
      id: 'les_demo_5',
      date: d5,
      startMin: 10 * 60,
      endMin: 12 * 60,
      title: '真题专项拔高',
      studentName: '林小晴',
      colorId: 'orange',
      status: 'planned',
      note: '应急应变 + 情景模拟',
      billable: true,
      customFee: null,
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
      useTimeRainbow: true,
      demo27Seeded: false,
      v3Migrated: true,
      v4Migrated: true,
    },
    marks: DEFAULT_FLUORESCENT_MARKS.map(m => ({ ...m })),
    modules,
    students,
    lessons: baseLessons,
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
        lessons: loaded.lessons.map(l => ({
          billable: l.billable !== undefined ? l.billable : !(/备课|教研|休息/.test(l.title || '') && !l.studentName),
          customFee: l.customFee !== undefined ? l.customFee : null,
          markId: l.markId || '',
          ...l,
        })),
      };
    }

    if (!this.data.settings.demo27Seeded) {
      const hasDec27 = this.data.lessons.some(l => l.date === '2026-12-27');
      if (!hasDec27) {
        this._injectDec27Internal(false);
      }
      this.data.settings.demo27Seeded = true;
      this.persist();
    }

    this.notify();
  }

  _injectDec27Internal(replaceExisting = false) {
    if (replaceExisting) {
      this.data.lessons = this.data.lessons.filter(l => l.date !== '2026-12-27');
    }
    const expLessons = buildDec27ExperimentLessons();
    for (const l of expLessons) {
      if (l.studentName) {
        this.ensureStudentRemembered(l.studentName, l.colorId, l.title);
      }
      this.data.lessons.push(l);
    }
    return expLessons.length;
  }

  seedDec27Experiment(replaceExisting = true) {
    this.pushUndo();
    const count = this._injectDec27Internal(replaceExisting);
    this.data.settings.demo27Seeded = true;
    this.persist();
    this.notify();
    return count;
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

  // ===== 记账本收入计算 =====
  getLessonFee(lesson) {
    if (!lesson || lesson.status === 'canceled') return 0;
    if (lesson.billable === false) return 0;
    if (lesson.customFee !== null && lesson.customFee !== undefined && lesson.customFee !== '') {
      return Math.max(0, Number(lesson.customFee) || 0);
    }
    const hours = Math.max(0, (lesson.endMin - lesson.startMin) / 60);
    const rate = Math.max(0, Number(this.data.settings.hourlyRate) || 200);
    return Math.round(hours * rate * 100) / 100;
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
    const isPrep = /备课|教研|休息/.test(title) && !studentName;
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
      const isPrep = /备课|教研|休息/.test(title) && !studentName;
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
    this.data = {
      version: 3,
      settings: { ...fallback.settings, ...(rawObj.settings || {}) },
      marks: Array.isArray(rawObj.marks) && rawObj.marks.length ? rawObj.marks : this.data.marks,
      modules: Array.isArray(rawObj.modules) ? rawObj.modules : this.data.modules,
      students: Array.isArray(rawObj.students) ? rawObj.students : this.data.students,
      lessons: rawObj.lessons,
    };
    this.persist();
    this.notify();
  }

  setWeekStart(mondayDate) {
    this.ui.weekStart = getMondayOfWeek(mondayDate);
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
