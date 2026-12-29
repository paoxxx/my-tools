// 中文自然语言排课解析引擎
// 支持：单次排课、跨日期批量/重复排课、“实际X按Y排列”智能时长、修改/调课、删除/取消、自定义费用与27日实验样本指令
import { formatDateISO, addDays, getMondayOfWeek, minutesToTime } from './timeUtils.js';

const CN_DIGIT = {
  '零': 0, '〇': 0, '一': 1, '二': 2, '两': 2, '俩': 2, '三': 3,
  '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9,
};

function cnToNum(str) {
  if (str == null) return NaN;
  const s = String(str).trim();
  if (/^\d+(\.\d+)?$/.test(s)) return Number(s);
  if (s === '半') return 0.5;
  if (s === '十') return 10;
  if (s.includes('十')) {
    const [left, right] = s.split('十');
    const tens = left ? (CN_DIGIT[left] ?? 1) : 1;
    const ones = right ? (CN_DIGIT[right] ?? 0) : 0;
    return tens * 10 + ones;
  }
  if (s.length === 1 && CN_DIGIT[s] !== undefined) return CN_DIGIT[s];
  // 两位如 二六
  let val = 0;
  for (const ch of s) {
    if (CN_DIGIT[ch] !== undefined) val = val * 10 + CN_DIGIT[ch];
    else return NaN;
  }
  return val;
}

function parseDurationPhrase(text) {
  // 匹配：1.5小时、一个半小时、一个小时、两小时、半小时、90分钟、45分
  const halfHrCombo = text.match(/([一二两三四五六七八九十\d]+)\s*个?半\s*(?:小时|钟头|h)/i);
  if (halfHrCombo) {
    const base = cnToNum(halfHrCombo[1]);
    if (!isNaN(base)) return Math.round((base + 0.5) * 60);
  }
  if (/半\s*(?:个)?\s*(?:小时|钟头)/.test(text)) return 30;
  const hrMatch = text.match(/([一二两三四五六七八九十\d]+(?:\.\d+)?)\s*个?\s*(?:小时|钟头|h)/i);
  if (hrMatch) {
    const hrs = cnToNum(hrMatch[1]);
    if (!isNaN(hrs) && hrs > 0) return Math.round(hrs * 60);
  }
  const minMatch = text.match(/(\d+|[一二两三四五六七八九十]+)\s*分钟?/);
  if (minMatch) {
    const mins = cnToNum(minMatch[1]);
    if (!isNaN(mins) && mins >= 10 && mins <= 480) return Math.round(mins);
  }
  return null;
}

function applyPeriodToHour(hour, period) {
  let h = hour;
  if (!period) return h;
  if (/凌晨/.test(period)) {
    if (h === 12) h = 0;
  } else if (/下午|傍晚|午后/.test(period)) {
    if (h >= 1 && h <= 11) h += 12;
  } else if (/晚上|晚间|夜里|夜间|晚/.test(period)) {
    if (h >= 1 && h <= 11) h += 12;
  } else if (/中午/.test(period)) {
    if (h >= 1 && h <= 5) h += 12;
  }
  return h;
}

function parseSingleTimePoint(str, inheritedPeriod = '') {
  const s = str.trim();
  const periodMatch = s.match(/(凌晨|早上|早晨|上午|中午|下午|傍晚|晚上|晚间|夜里|夜间|晚)/);
  const period = periodMatch ? periodMatch[1] : inheritedPeriod;

  // HH:MM 或 HH：MM
  const colonMatch = s.match(/(\d{1,2})\s*[:：]\s*(\d{2})/);
  if (colonMatch) {
    const h = applyPeriodToHour(Number(colonMatch[1]), period);
    const m = Number(colonMatch[2]);
    return { mins: Math.min(24 * 60, h * 60 + m), period };
  }

  // X点半 / X点一刻 / X点三刻 / X点XX分 / X点
  const cnTime = s.match(/([一二两三四五六七八九十\d]{1,2})\s*[点时]\s*(半|一刻|三刻|(\d{1,2}|[一二三四五六七八九十]{1,2})分?)?/);
  if (cnTime) {
    const rawH = cnToNum(cnTime[1]);
    if (isNaN(rawH)) return null;
    const h = applyPeriodToHour(rawH, period);
    let m = 0;
    const tail = cnTime[2] || '';
    if (tail === '半') m = 30;
    else if (tail === '一刻') m = 15;
    else if (tail === '三刻') m = 45;
    else if (cnTime[3]) {
      const mm = cnToNum(cnTime[3]);
      if (!isNaN(mm)) m = mm;
    }
    return { mins: Math.min(24 * 60, h * 60 + m), period };
  }

  return null;
}

function parseTimeRangeAndDuration(text) {
  const periodPart = '(?:凌晨|早上|早晨|上午|中午|下午|傍晚|晚上|晚间|夜里|夜间|晚)(?:的)?\\s*';
  const timeToken = `(?:${periodPart})?(?:\\d{1,2}\\s*[:：]\\s*\\d{2}|[一二两三四五六七八九十\\d]{1,2}\\s*[点时](?:半|一刻|三刻|\\d{1,2}分?)?)`;

  // 1. 先检查起止区间：如 "晚上的7点到9点"、"8:30-10:00"、"下午2点半至4点半"、"早上8点半到晚上11点半"
  const rangeRegex = new RegExp(`(${timeToken})\\s*(?:到|至|~|～|-|—)\\s*(${timeToken})`);
  const rMatch = text.match(rangeRegex);
  if (rMatch) {
    const startPt = parseSingleTimePoint(rMatch[1], '');
    const endPt = parseSingleTimePoint(rMatch[2], startPt?.period || '');
    if (startPt && endPt) {
      let sMin = startPt.mins;
      let eMin = endPt.mins;
      if (eMin <= sMin && eMin < 12 * 60) eMin += 12 * 60;
      if (eMin > sMin) {
        return { startMin: sMin, endMin: Math.min(24 * 60, eMin), noteExtra: '' };
      }
    }
  }

  // 2. 单个开始时间 + 时长（特别支持“实际X，但按照Y排列”）
  const singleRegex = new RegExp(`(${timeToken})`);
  const sMatch = text.match(singleRegex);
  const startPt = sMatch ? parseSingleTimePoint(sMatch[1], '') : null;

  let scheduledDur = null;
  let actualDur = null;
  let noteExtra = '';

  // 优先识别“按照/按/预留/排成 X 进行排列”
  const overrideClause = text.match(/(?:但是?|不过|但我们)?\s*(?:按(?:照)?|预留|占|排成|安排成)([^，。；,;]*(?:小时|钟头|分钟?|半小时|h)[^，。；,;]*)/i);
  if (overrideClause) {
    scheduledDur = parseDurationPhrase(overrideClause[1]);
  }

  // 识别实际时长（如“试听的时间是半小时”）
  const beforeOverride = overrideClause ? text.slice(0, overrideClause.index) : text;
  actualDur = parseDurationPhrase(beforeOverride);

  if (scheduledDur && actualDur && scheduledDur !== actualDur) {
    const reasonMatch = text.match(/(以防[^，。；,;]+|防止[^，。；,;]+|避免[^，。；,;]+)/);
    const actualText = actualDur === 30 ? '半小时' : `${actualDur}分钟`;
    const schedText = scheduledDur % 60 === 0 ? `${scheduledDur / 60}小时` : `${scheduledDur}分钟`;
    noteExtra = `实际${actualText}，按${schedText}预留${reasonMatch ? `（${reasonMatch[1]}）` : ''}`;
  }

  const finalDur = scheduledDur || actualDur || 60;
  if (startPt) {
    return {
      startMin: startPt.mins,
      endMin: Math.min(24 * 60, startPt.mins + finalDur),
      durationOnly: null,
      noteExtra,
    };
  }

  if (scheduledDur || actualDur) {
    return { startMin: null, endMin: null, durationOnly: finalDur, noteExtra };
  }

  return { startMin: null, endMin: null, durationOnly: null, noteExtra: '' };
}

function makeDateFromDayNum(dayNum, baseDate, explicitMonth = null) {
  const y = baseDate.getFullYear();
  const m = explicitMonth !== null ? explicitMonth - 1 : baseDate.getMonth();
  let d = new Date(y, m, dayNum);
  // 若未写月份且日期远小于今天（例如今天28号，说3号），自动顺延到下个月
  if (explicitMonth === null && dayNum < baseDate.getDate() - 10) {
    d = new Date(y, m + 1, dayNum);
  }
  return d;
}

function parseWeekdayChar(ch) {
  const map = { '一': 0, '二': 1, '三': 2, '四': 3, '五': 4, '六': 5, '日': 6, '天': 6 };
  return map[ch] ?? null;
}

function parseDates(text, now = new Date()) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const dates = [];

  // A. 显式日期区间：如 "12月26号到30号" / "26号到30号" / "26到30日"
  const dayRangeMatch = text.match(/(?:(\d{1,2})\s*月\s*)?(\d{1,2})\s*[号日]?\s*(?:到|至|~|～|-)\s*(?:(\d{1,2})\s*月\s*)?(\d{1,2})\s*[号日]/);
  if (dayRangeMatch) {
    const m1 = dayRangeMatch[1] ? Number(dayRangeMatch[1]) : null;
    const d1 = Number(dayRangeMatch[2]);
    const m2 = dayRangeMatch[3] ? Number(dayRangeMatch[3]) : m1;
    const d2 = Number(dayRangeMatch[4]);
    const start = makeDateFromDayNum(d1, today, m1);
    let end = makeDateFromDayNum(d2, today, m2);
    if (end < start) {
      end = new Date(start.getFullYear(), start.getMonth() + 1, d2);
    }
    const maxSpan = 31;
    for (let cur = new Date(start), c = 0; cur <= end && c < maxSpan; cur = addDays(cur, 1), c++) {
      dates.push(formatDateISO(cur));
    }
    return dates;
  }

  // B. 星期区间：如 "下周一到周五" / "本周一到周五" / "周一到周五"
  const wkRangeMatch = text.match(/(上周|本周|这周|下周)?\s*(?:周|星期)([一二三四五六日天])\s*(?:到|至|-|~)\s*(?:周|星期)?([一二三四五六日天])/);
  if (wkRangeMatch) {
    let monday = getMondayOfWeek(today);
    if (wkRangeMatch[1] === '下周') monday = addDays(monday, 7);
    if (wkRangeMatch[1] === '上周') monday = addDays(monday, -7);
    const sIdx = parseWeekdayChar(wkRangeMatch[2]);
    const eIdx = parseWeekdayChar(wkRangeMatch[3]);
    if (sIdx !== null && eIdx !== null && eIdx >= sIdx) {
      for (let i = sIdx; i <= eIdx; i++) {
        dates.push(formatDateISO(addDays(monday, i)));
      }
      return dates;
    }
  }

  // C. 连续N天：如 "从明天开始连续5天" / "连续3天"
  const contMatch = text.match(/连续\s*([一二两三四五六七八九十\d]+)\s*天/);
  if (contMatch) {
    const n = Math.min(30, Math.max(1, cnToNum(contMatch[1]) || 1));
    let start = today;
    if (/大后天/.test(text)) start = addDays(today, 3);
    else if (/后天/.test(text)) start = addDays(today, 2);
    else if (/明天/.test(text)) start = addDays(today, 1);
    for (let i = 0; i < n; i++) dates.push(formatDateISO(addDays(start, i)));
    return dates;
  }

  // D. 每周一三五 / 每周二四（默认排本周及下周共2周）
  const repeatWk = text.match(/每周([一二三四五六日天、,，和与]+)/);
  if (repeatWk) {
    const chars = repeatWk[1].replace(/[、,，和与]/g, '').split('');
    const monday = getMondayOfWeek(today);
    for (let w = 0; w < 2; w++) {
      for (const ch of chars) {
        const idx = parseWeekdayChar(ch);
        if (idx !== null) {
          const d = addDays(monday, w * 7 + idx);
          if (d >= today) dates.push(formatDateISO(d));
        }
      }
    }
    if (dates.length) return [...new Set(dates)].sort();
  }

  // E. 单个明确日期：2026-12-26 / 12月26号 / 26号
  const isoMatch = text.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (isoMatch) {
    return [formatDateISO(new Date(Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3])))];
  }
  const mdMatch = text.match(/(\d{1,2})\s*月\s*(\d{1,2})\s*[号日]/);
  if (mdMatch) {
    return [formatDateISO(makeDateFromDayNum(Number(mdMatch[2]), today, Number(mdMatch[1])))];
  }
  const dOnlyMatch = text.match(/(?<![:\d])(\d{1,2})\s*[号日]/);
  if (dOnlyMatch) {
    return [formatDateISO(makeDateFromDayNum(Number(dOnlyMatch[1]), today, null))];
  }

  // F. 相对日期：今天/明天/后天/大后天/昨天
  if (/大后天/.test(text)) return [formatDateISO(addDays(today, 3))];
  if (/后天/.test(text)) return [formatDateISO(addDays(today, 2))];
  if (/明天|明日/.test(text)) return [formatDateISO(addDays(today, 1))];
  if (/今天|今日|今晚/.test(text)) return [formatDateISO(today)];
  if (/昨天/.test(text)) return [formatDateISO(addDays(today, -1))];

  // G. 单个星期：下周三 / 本周日 / 周六
  const singleWk = text.match(/(上周|本周|这周|下周)?\s*(?:周|星期)([一二三四五六日天])/);
  if (singleWk) {
    let monday = getMondayOfWeek(today);
    if (singleWk[1] === '下周') monday = addDays(monday, 7);
    if (singleWk[1] === '上周') monday = addDays(monday, -7);
    const idx = parseWeekdayChar(singleWk[2]);
    if (idx !== null) {
      let target = addDays(monday, idx);
      // 若未说上周/本周，且该星期几本周已过去，默认取下周
      if (!singleWk[1] && target < today) {
        target = addDays(target, 7);
      }
      return [formatDateISO(target)];
    }
  }

  return [formatDateISO(today)];
}

function extractStudentName(text, knownStudents = []) {
  // 1. 显式命名句式：名字叫做XX / 叫做XX / 名叫XX / 叫XX
  const explicitPatterns = [
    /(?:学员|学生|同学)?(?:的)?名字?(?:叫做|叫作|叫|是|为)\s*([\u4e00-\u9fa5A-Za-z0-9]{1,8})/,
    /(?:给|帮|替|为|跟|和)\s*([\u4e00-\u9fa5A-Za-z0-9]{1,8}?)\s*(?:上|排|约|安排|加|设置|做|来一节|上一节)/,
    /把(?:今天|明天|后天|大后天|\d+号|周[一二三四五六日天])?\s*([\u4e00-\u9fa5A-Za-z0-9]{1,8}?)\s*的课/,
    /(?:取消|删除)(?:今天|明天|后天|大后天|\d+号|周[一二三四五六日天])?\s*([\u4e00-\u9fa5A-Za-z0-9]{1,8}?)\s*的课/,
    /学员\s*[:：]?\s*([\u4e00-\u9fa5A-Za-z0-9]{1,8})/,
  ];

  const stopWords = new Set(['我', '我们', '自己', '一下', '一个', '一次', '试听', '试听课', '上课', '排课', '今天', '明天', '后天', '晚上', '早上', '上午', '下午', '每天', '这节', '那节']);

  for (const reg of explicitPatterns) {
    const m = text.match(reg);
    if (m && m[1]) {
      const candidate = m[1].replace(/(?:同学|学员|的课|上课|试听).*$/, '').trim();
      if (candidate && !stopWords.has(candidate)) {
        return candidate;
      }
    }
  }

  // 2. 匹配已知学员名册中的名字（按名字长度降序防子串误匹配）
  const sortedKnown = [...knownStudents].sort((a, b) => b.name.length - a.name.length);
  for (const stu of sortedKnown) {
    if (stu.name && text.includes(stu.name)) {
      return stu.name;
    }
  }

  return '';
}

function extractCourseTitle(text, studentObj) {
  if (/试听课|试听测评|试听/.test(text)) return '一对一试听课';
  if (/全真模考|模考|模拟考/.test(text)) return '全真模考与点评';
  if (/结构化|精讲/.test(text)) return '一对一结构化精讲';
  if (/专项|拔高/.test(text)) return '真题专项拔高';
  if (/答疑|复盘|批改/.test(text)) return '答疑复盘 / 作业批改';
  if (/备课|教研|逐字稿/.test(text)) return '教研备课 / 写逐字稿';
  if (/情景模拟/.test(text)) return '情景模拟专项课';

  const namedCourse = text.match(/(?:设置|安排|排|上)(?:一次|一节|一个)?([\u4e00-\u9fa5A-Za-z0-9]{2,10}课)/);
  if (namedCourse && !/上课|排课/.test(namedCourse[1])) {
    return namedCourse[1];
  }

  if (studentObj?.defaultCourse) return studentObj.defaultCourse;
  return '一对一课程';
}

function extractCustomFee(text, isTrial = false) {
  if (/免费|不收费|不计费|零元|0元|不花钱/.test(text)) {
    return { customFee: 0, billable: false, pricingMode: 'free' };
  }
  const feeMatch = text.match(/(?:费用|收费|价格|收|共|花)?\s*(\d+(?:\.\d+)?)\s*(?:元|块|块钱)/);
  if (feeMatch) {
    return { customFee: Number(feeMatch[1]), billable: true, pricingMode: 'custom' };
  }
  if (isTrial && /(?:付费|收费|花钱|有偿)/.test(text)) {
    return { customFee: null, billable: true, pricingMode: 'paid_trial' };
  }
  return { customFee: null, billable: undefined, pricingMode: 'auto' };
}

// 主解析函数
export function parseNaturalCommand(rawText, store) {
  const text = (rawText || '').trim();
  if (!text) return { ok: false, error: '请输入排课指令，例如：今天晚上7点到9点给张大大上课' };

  const knownStudents = store.data.students;
  const studentName = extractStudentName(text, knownStudents);
  const studentObj = store.getStudentByName(studentName);
  const dates = parseDates(text, new Date());

  // 意图判断：删除/取消
  if (/^(?:帮我)?(?:取消|删除|删掉|去掉)/.test(text) || /(取消|删除).*的课/.test(text)) {
    const dateSet = new Set(dates);
    const matches = store.data.lessons.filter(l => {
      const dateOk = dateSet.has(l.date);
      const stuOk = studentName ? l.studentName === studentName : true;
      return dateOk && stuOk;
    });
    if (!matches.length) {
      return { ok: false, error: `未找到 ${dates[0]} ${studentName ? `「${studentName}」` : ''}的课程可删除` };
    }
    return {
      ok: true,
      intent: 'delete',
      targets: matches,
      summary: `删除 ${matches.length} 节课程（${matches.map(m => `${m.date.slice(5)} ${minutesToTime(m.startMin)} ${m.studentName || m.title}`).join('、')}）`,
    };
  }

  // 意图判断：修改/调课（如“把明天巴旦木的课改到下午3点” / “把今天张大大的课改为8点到10点”）
  if (/^把|(?:改到|改为|改成|调整到|挪到|延后到|提前到)/.test(text)) {
    const parts = text.split(/(?:改到|改为|改成|调整到|挪到|延后到|提前到)/);
    const before = parts[0] || text;
    const after = parts[1] || '';

    const srcDates = parseDates(before, new Date());
    const srcStu = extractStudentName(before, knownStudents) || studentName;
    const srcDateSet = new Set(srcDates);
    const candidates = store.data.lessons.filter(l => {
      const dOk = srcDateSet.has(l.date);
      const sOk = srcStu ? l.studentName === srcStu : true;
      return dOk && sOk;
    });

    if (!candidates.length) {
      return { ok: false, error: `没找到要修改的原课程（日期：${srcDates[0]}，学员：${srcStu || '未指定'}）` };
    }

    const target = candidates[0];
    const newTime = parseTimeRangeAndDuration(after);
    const hasNewDate = /(今天|明天|后天|大后天|\d{1,2}[号日]|周[一二三四五六日天])/.test(after);
    const newDate = hasNewDate ? parseDates(after, new Date())[0] : target.date;
    const origDur = target.endMin - target.startMin;

    let newStart = target.startMin;
    let newEnd = target.endMin;
    if (newTime.startMin !== null) {
      newStart = newTime.startMin;
      newEnd = newTime.endMin !== null ? newTime.endMin : Math.min(24 * 60, newStart + origDur);
    } else if (newTime.durationOnly !== null) {
      newEnd = Math.min(24 * 60, newStart + newTime.durationOnly);
    }

    const feeInfo = extractCustomFee(after, /试听/.test(target.title || ''));
    const patch = {
      date: newDate,
      startMin: newStart,
      endMin: newEnd,
      status: 'rescheduled',
    };
    if (feeInfo.pricingMode && feeInfo.pricingMode !== 'auto') {
      patch.pricingMode = feeInfo.pricingMode;
      patch.customFee = feeInfo.customFee;
      if (feeInfo.billable !== undefined) patch.billable = feeInfo.billable;
    }

    const conflicts = store.findConflicts(newDate, newStart, newEnd, target.id);
    return {
      ok: true,
      intent: 'modify',
      target,
      patch,
      conflicts: conflicts.map(c => ({ date: newDate, proposed: { ...target, ...patch }, existing: c })),
      summary: `将「${target.studentName || target.title}」修改为 ${newDate.slice(5)} ${minutesToTime(newStart)}–${minutesToTime(newEnd)}`,
    };
  }

  // 默认意图：新增排课（单次或批量多天重复）
  const timeInfo = parseTimeRangeAndDuration(text);
  if (timeInfo.startMin === null) {
    return { ok: false, error: '没有识别到具体的上课时间哦，请加上如“早上8:30”或“晚上7点到9点”' };
  }

  const title = extractCourseTitle(text, studentObj);
  const isTrial = /试听/.test(title);
  const isPrep = /备课|教研|休息/.test(title) && !studentName;
  const lessonType = isTrial ? 'trial' : (isPrep ? 'other' : 'regular');
  const feeInfo = extractCustomFee(text, isTrial);
  const colorId = studentObj?.colorId || (isTrial ? 'purple' : 'pink');

  const items = dates.map(date => ({
    date,
    startMin: timeInfo.startMin,
    endMin: timeInfo.endMin,
    title,
    studentName,
    colorId,
    status: 'planned',
    note: timeInfo.noteExtra || '',
    lessonType,
    pricingMode: feeInfo.pricingMode || 'auto',
    customFee: feeInfo.customFee,
    billable: feeInfo.billable,
    paymentStatus: 'unpaid',
  }));

  // 逐一检测是否存在时间冲突/重复时间
  const conflicts = [];
  for (const item of items) {
    const hits = store.findConflicts(item.date, item.startMin, item.endMin);
    for (const ex of hits) {
      conflicts.push({ date: item.date, proposed: item, existing: ex });
    }
  }

  const estFeePerLesson = items.length ? store.getLessonFee(items[0]) : 0;

  return {
    ok: true,
    intent: 'create',
    items,
    conflicts,
    estimatedRevenue: Math.round(estFeePerLesson * items.length * 100) / 100,
    summary: items.length === 1
      ? `${items[0].date.slice(5)} ${minutesToTime(items[0].startMin)}–${minutesToTime(items[0].endMin)} · ${studentName || '未指定学员'} · ${title}`
      : `${items[0].date.slice(5)} 至 ${items[items.length - 1].date.slice(5)}（共${items.length}天）每天 ${minutesToTime(items[0].startMin)}–${minutesToTime(items[0].endMin)} · ${studentName || '未指定学员'} · ${title}`,
  };
}
