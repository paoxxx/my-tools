// 多皮肤时间色盘引擎：支持 4 套一键切换皮肤
// 1. dopamine（🌈 柔和多巴胺彩虹）
// 2. minimal （🤍 极简素雅白 · 护眼不眼花）
// 3. morandi （🍵 莫兰迪柔雾 · 低饱和高级感）
// 4. ocean   （🌊 静谧海蓝 · 同色系由浅入深）

export const PRIME_START_MIN = 8 * 60 + 30;  // 08:30 (510)
export const PRIME_END_MIN = 23 * 60 + 30;   // 23:30 (1410)
export const BLOCK_DURATION_MIN = 120;       // 每 2 小时为一个大档

export const THEME_OPTIONS = [
  { id: 'dopamine', name: '多巴胺', desc: '高亮柔和彩虹', preview: 'linear-gradient(135deg, #FF6B8E, #F5CF4B, #3EC4F0, #9E7BFF)' },
  { id: 'obsidian', name: '高级黑', desc: '醒目黑曜石质感', preview: 'linear-gradient(135deg, #0F172A, #1E293B, #334155)' },
  { id: 'minimal',  name: '极简白', desc: '素雅护眼极简', preview: 'linear-gradient(135deg, #F1F5F9, #E2E8F0, #CBD5E1)' },
  { id: 'morandi',  name: '莫兰迪', desc: '温柔低饱和',   preview: 'linear-gradient(135deg, #D99AA5, #D9B896, #9BBAA3, #8EA7C2)' },
  { id: 'ocean',    name: '静谧蓝', desc: '单色系浅到深', preview: 'linear-gradient(135deg, #BAE6FD, #60A5FA, #3B82F6, #4338CA)' },
];

const THEME_BLOCKS = {
  dopamine: [
    { index: 0, startMin: 510,  endMin: 630,  label: '08:30–10:30', name: '早间 · 珊瑚蜜桃粉', hex: '#FF6B8E', softHex: '#FF8FAB', shadow: 'rgba(255, 107, 142, 0.26)', darkText: false },
    { index: 1, startMin: 630,  endMin: 750,  label: '10:30–12:30', name: '上午 · 甜杏活力橘', hex: '#FF9A5C', softHex: '#FFB585', shadow: 'rgba(255, 154, 92, 0.26)',  darkText: false },
    { index: 2, startMin: 750,  endMin: 870,  label: '12:30–14:30', name: '午间 · 奶油柠檬黄', hex: '#F5CF4B', softHex: '#FCE07E', shadow: 'rgba(245, 207, 75, 0.26)',  darkText: true  },
    { index: 3, startMin: 870,  endMin: 990,  label: '14:30–16:30', name: '午后 · 嫩芽青苹果', hex: '#8ED95B', softHex: '#B1E689', shadow: 'rgba(142, 217, 91, 0.24)',  darkText: true  },
    { index: 4, startMin: 990,  endMin: 1110, label: '16:30–18:30', name: '傍晚 · 薄荷苏打绿', hex: '#43D69A', softHex: '#7CE6BA', shadow: 'rgba(67, 214, 154, 0.24)',  darkText: true  },
    { index: 5, startMin: 1110, endMin: 1230, label: '18:30–20:30', name: '晚间 · 海盐晴空青', hex: '#3EC4F0', softHex: '#7AD9F7', shadow: 'rgba(62, 196, 240, 0.26)',  darkText: false },
    { index: 6, startMin: 1230, endMin: 1350, label: '20:30–22:30', name: '夜课 · 星云蔚海蓝', hex: '#6692FF', softHex: '#94B4FF', shadow: 'rgba(102, 146, 255, 0.26)', darkText: false },
    { index: 7, startMin: 1350, endMin: 1410, label: '22:30–23:30', name: '深夜 · 梦幻香芋紫', hex: '#9E7BFF', softHex: '#BDA5FF', shadow: 'rgba(158, 123, 255, 0.26)', darkText: false },
  ],
  obsidian: [
    { index: 0, startMin: 510,  endMin: 630,  label: '08:30–10:30', name: '早间 · 曜石曜粉黑', hex: '#1B1620', softHex: '#2B2233', accent: '#FF6B8E', shadow: 'rgba(15, 23, 42, 0.34)', darkText: false },
    { index: 1, startMin: 630,  endMin: 750,  label: '10:30–12:30', name: '上午 · 鎏金炭墨黑', hex: '#1F1A17', softHex: '#312922', accent: '#FF9A5C', shadow: 'rgba(15, 23, 42, 0.34)', darkText: false },
    { index: 2, startMin: 750,  endMin: 870,  label: '12:30–14:30', name: '午间 · 琥珀黑曜石', hex: '#1E1D15', softHex: '#302E20', accent: '#F5CF4B', shadow: 'rgba(15, 23, 42, 0.34)', darkText: false },
    { index: 3, startMin: 870,  endMin: 990,  label: '14:30–16:30', name: '午后 · 墨玉青曜黑', hex: '#151E19', softHex: '#223128', accent: '#8ED95B', shadow: 'rgba(15, 23, 42, 0.34)', darkText: false },
    { index: 4, startMin: 990,  endMin: 1110, label: '16:30–18:30', name: '傍晚 · 苍翠玄墨黑', hex: '#131E1D', softHex: '#1F3130', accent: '#43D69A', shadow: 'rgba(15, 23, 42, 0.34)', darkText: false },
    { index: 5, startMin: 1110, endMin: 1230, label: '18:30–20:30', name: '晚间 · 深海极光黑', hex: '#121B24', softHex: '#1D2C3A', accent: '#3EC4F0', shadow: 'rgba(15, 23, 42, 0.36)', darkText: false },
    { index: 6, startMin: 1230, endMin: 1350, label: '20:30–22:30', name: '夜课 · 星曜午夜黑', hex: '#141827', softHex: '#222940', accent: '#6692FF', shadow: 'rgba(15, 23, 42, 0.36)', darkText: false },
    { index: 7, startMin: 1350, endMin: 1410, label: '22:30–23:30', name: '深夜 · 魅影黑曜紫', hex: '#1A1627', softHex: '#2A2340', accent: '#9E7BFF', shadow: 'rgba(15, 23, 42, 0.36)', darkText: false },
  ],
  minimal: [
    { index: 0, startMin: 510,  endMin: 630,  label: '08:30–10:30', name: '早间 · 晨雾白', hex: '#F3F6FA', softHex: '#F8FAFC', accent: '#94A3B8', shadow: 'rgba(15, 23, 42, 0.08)', darkText: true },
    { index: 1, startMin: 630,  endMin: 750,  label: '10:30–12:30', name: '上午 · 柔云灰', hex: '#EEF2F7', softHex: '#F5F7FB', accent: '#64748B', shadow: 'rgba(15, 23, 42, 0.08)', darkText: true },
    { index: 2, startMin: 750,  endMin: 870,  label: '12:30–14:30', name: '午间 · 暖米白', hex: '#F4F3EE', softHex: '#FAF9F6', accent: '#A8A29E', shadow: 'rgba(15, 23, 42, 0.08)', darkText: true },
    { index: 3, startMin: 870,  endMin: 990,  label: '14:30–16:30', name: '午后 · 淡青灰', hex: '#EDF4F2', softHex: '#F5FAF8', accent: '#6B9080', shadow: 'rgba(15, 23, 42, 0.08)', darkText: true },
    { index: 4, startMin: 990,  endMin: 1110, label: '16:30–18:30', name: '傍晚 · 冰川蓝', hex: '#EDF4FA', softHex: '#F5F9FD', accent: '#6088B4', shadow: 'rgba(15, 23, 42, 0.08)', darkText: true },
    { index: 5, startMin: 1110, endMin: 1230, label: '18:30–20:30', name: '晚间 · 烟雾蓝', hex: '#E9EFF8', softHex: '#F2F6FC', accent: '#5A78A8', shadow: 'rgba(15, 23, 42, 0.09)', darkText: true },
    { index: 6, startMin: 1230, endMin: 1350, label: '20:30–22:30', name: '夜课 · 静谧靛', hex: '#ECEEF8', softHex: '#F4F5FB', accent: '#6B6FA8', shadow: 'rgba(15, 23, 42, 0.09)', darkText: true },
    { index: 7, startMin: 1350, endMin: 1410, label: '22:30–23:30', name: '深夜 · 素雅紫', hex: '#EFEDF6', softHex: '#F7F6FB', accent: '#8373A8', shadow: 'rgba(15, 23, 42, 0.09)', darkText: true },
  ],
  morandi: [
    { index: 0, startMin: 510,  endMin: 630,  label: '08:30–10:30', name: '早间 · 雾玫瑰', hex: '#DDA2AC', softHex: '#E9BCC4', shadow: 'rgba(180, 120, 130, 0.22)', darkText: true },
    { index: 1, startMin: 630,  endMin: 750,  label: '10:30–12:30', name: '上午 · 燕麦杏', hex: '#E0B494', softHex: '#ECD0BA', shadow: 'rgba(180, 140, 110, 0.22)', darkText: true },
    { index: 2, startMin: 750,  endMin: 870,  label: '12:30–14:30', name: '午间 · 奶油姜', hex: '#DEC98A', softHex: '#ECE0B6', shadow: 'rgba(175, 155, 95, 0.22)',  darkText: true },
    { index: 3, startMin: 870,  endMin: 990,  label: '14:30–16:30', name: '午后 · 鼠尾草', hex: '#A9C7A3', softHex: '#C6DBC1', shadow: 'rgba(120, 160, 115, 0.22)', darkText: true },
    { index: 4, startMin: 990,  endMin: 1110, label: '16:30–18:30', name: '傍晚 · 灰薄荷', hex: '#8EC2BA', softHex: '#B3D9D3', shadow: 'rgba(105, 160, 150, 0.22)', darkText: true },
    { index: 5, startMin: 1110, endMin: 1230, label: '18:30–20:30', name: '晚间 · 雾霾蓝', hex: '#8EB4CE', softHex: '#B2CEE2', shadow: 'rgba(105, 145, 175, 0.22)', darkText: true },
    { index: 6, startMin: 1230, endMin: 1350, label: '20:30–22:30', name: '夜课 · 烟青蓝', hex: '#95A6CF', softHex: '#B7C3E2', shadow: 'rgba(115, 130, 175, 0.22)', darkText: true },
    { index: 7, startMin: 1350, endMin: 1410, label: '22:30–23:30', name: '深夜 · 丁香雾', hex: '#B3A1CC', softHex: '#CEC2E0', shadow: 'rgba(145, 125, 175, 0.22)', darkText: true },
  ],
  ocean: [
    { index: 0, startMin: 510,  endMin: 630,  label: '08:30–10:30', name: '早间 · 冰川浅蓝', hex: '#B9E5FE', softHex: '#D8F1FF', shadow: 'rgba(56, 189, 248, 0.20)', darkText: true  },
    { index: 1, startMin: 630,  endMin: 750,  label: '10:30–12:30', name: '上午 · 晨空清蓝', hex: '#93D5FD', softHex: '#BAE4FE', shadow: 'rgba(56, 189, 248, 0.22)', darkText: true  },
    { index: 2, startMin: 750,  endMin: 870,  label: '12:30–14:30', name: '午间 · 晴空水蓝', hex: '#6CC0FC', softHex: '#9AD4FD', shadow: 'rgba(59, 130, 246, 0.22)', darkText: true  },
    { index: 3, startMin: 870,  endMin: 990,  label: '14:30–16:30', name: '午后 · 天际蔚蓝', hex: '#50A8FA', softHex: '#82C2FC', shadow: 'rgba(59, 130, 246, 0.24)', darkText: false },
    { index: 4, startMin: 990,  endMin: 1110, label: '16:30–18:30', name: '傍晚 · 碧海晴蓝', hex: '#3B90F6', softHex: '#6DB0FA', shadow: 'rgba(37, 99, 235, 0.25)',  darkText: false },
    { index: 5, startMin: 1110, endMin: 1230, label: '18:30–20:30', name: '晚间 · 宝石钴蓝', hex: '#3B78EB', softHex: '#6B9BF3', shadow: 'rgba(37, 99, 235, 0.26)',  darkText: false },
    { index: 6, startMin: 1230, endMin: 1350, label: '20:30–22:30', name: '夜课 · 深海群青', hex: '#4664D8', softHex: '#728AE8', shadow: 'rgba(55, 78, 185, 0.26)',  darkText: false },
    { index: 7, startMin: 1350, endMin: 1410, label: '22:30–23:30', name: '深夜 · 静谧靛蓝', hex: '#5256BF', softHex: '#7E82D6', shadow: 'rgba(67, 56, 202, 0.26)',  darkText: false },
  ],
};

let activeThemeId = 'dopamine';

export function setActiveTheme(themeId) {
  activeThemeId = THEME_BLOCKS[themeId] ? themeId : 'dopamine';
}

export function getActiveTheme() {
  return activeThemeId;
}

export function getActiveBlocks() {
  return THEME_BLOCKS[activeThemeId] || THEME_BLOCKS.dopamine;
}

// 保持向后兼容导出
export const TIME_RAINBOW_BLOCKS = THEME_BLOCKS.dopamine;

export const OFF_HOURS_BLOCK = {
  index: -1,
  label: '备选不常用时段',
  name: '备选灰色时段',
  hex: '#94A3B8',
  softHex: '#B2BFCF',
  accent: '#94A3B8',
  bgTint: '#EEF1F6',
  shadow: 'rgba(100, 116, 139, 0.20)',
  darkText: false,
};

function hexToRgb(hex) {
  const c = (hex || '#888888').replace('#', '');
  return {
    r: parseInt(c.slice(0, 2), 16) || 136,
    g: parseInt(c.slice(2, 4), 16) || 136,
    b: parseInt(c.slice(4, 6), 16) || 136,
  };
}

function rgbToHex({ r, g, b }) {
  const to2 = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${to2(r)}${to2(g)}${to2(b)}`;
}

function rgbToHsl({ r, g, b }) {
  const rn = r / 255, gn = g / 255, bn = b / 255;
  const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn);
  let h = 0, s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn: h = ((gn - bn) / d + (gn < bn ? 6 : 0)) / 6; break;
      case gn: h = ((bn - rn) / d + 2) / 6; break;
      case bn: h = ((rn - gn) / d + 4) / 6; break;
    }
  }
  return { h: h * 360, s, l };
}

function hslToRgb({ h, s, l }) {
  const hn = (((h % 360) + 360) % 360) / 360;
  if (s === 0) {
    const v = l * 255;
    return { r: v, g: v, b: v };
  }
  const hue2rgb = (p, q, t) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return {
    r: hue2rgb(p, q, hn + 1 / 3) * 255,
    g: hue2rgb(p, q, hn) * 255,
    b: hue2rgb(p, q, hn - 1 / 3) * 255,
  };
}

function mixRgb(hexA, hexB, t) {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  const k = Math.max(0, Math.min(1, t));
  return rgbToHex({
    r: a.r + (b.r - a.r) * k,
    g: a.g + (b.g - a.g) * k,
    b: a.b + (b.b - a.b) * k,
  });
}

function mixHsl(hexA, hexB, t) {
  const k = Math.max(0, Math.min(1, t));
  const a = rgbToHsl(hexToRgb(hexA));
  const b = rgbToHsl(hexToRgb(hexB));
  if (a.s < 0.10 || b.s < 0.10) return mixRgb(hexA, hexB, k);
  let dh = b.h - a.h;
  if (dh > 180) dh -= 360;
  if (dh < -180) dh += 360;
  return rgbToHex(hslToRgb({
    h: a.h + dh * k,
    s: a.s + (b.s - a.s) * k,
    l: a.l + (b.l - a.l) * k,
  }));
}

function needsDarkText(hex) {
  const { r, g, b } = hexToRgb(hex);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum > 0.67;
}

function getBlockAtMinute(min) {
  if (min < PRIME_START_MIN || min >= PRIME_END_MIN) return OFF_HOURS_BLOCK;
  const blocks = getActiveBlocks();
  const idx = Math.min(blocks.length - 1, Math.floor((min - PRIME_START_MIN) / BLOCK_DURATION_MIN));
  return blocks[idx];
}

// 连续背景彩虹带（极简白与高级黑下背景极度干净清爽，突出前景气泡）
export function buildContinuousRainbowCss(alpha = 1, forAxisBar = false) {
  const blocks = getActiveBlocks();
  const isMinimal = activeThemeId === 'minimal';
  const isObsidian = activeThemeId === 'obsidian';
  const effectiveAlpha = (isMinimal || isObsidian) && !forAxisBar ? Math.min(alpha, 0.025) : alpha;
  const totalPrime = PRIME_END_MIN - PRIME_START_MIN;

  const pickHex = (b) => ((isMinimal || isObsidian) && forAxisBar ? (b.accent || '#64748B') : b.hex);
  const toColor = (hex, a) => {
    if (a >= 0.99) return hex;
    const { r, g, b } = hexToRgb(hex);
    return `rgba(${r}, ${g}, ${b}, ${a})`;
  };

  const stops = blocks.map((blk) => {
    const midMin = (blk.startMin + blk.endMin) / 2;
    const pct = Math.round(((midMin - PRIME_START_MIN) / totalPrime) * 100);
    return `${toColor(pickHex(blk), effectiveAlpha)} ${pct}%`;
  });

  const startStop = `${toColor(pickHex(blocks[0]), effectiveAlpha)} 0%`;
  const endStop = `${toColor(pickHex(blocks[blocks.length - 1]), effectiveAlpha)} 100%`;
  return `linear-gradient(180deg, ${startStop}, ${stops.join(', ')}, ${endStop})`;
}

// 核心算法：根据当前皮肤 + [startMin, endMin] 计算卡片渐变
export function getLessonTimeStyle(startMin, endMin) {
  const safeEnd = Math.max(startMin + 15, endMin);
  const dur = safeEnd - startMin;
  const blocks = getActiveBlocks();
  const isMinimal = activeThemeId === 'minimal';
  const isObsidian = activeThemeId === 'obsidian';

  const segments = [];
  let cursor = startMin;
  while (cursor < safeEnd) {
    const blk = getBlockAtMinute(cursor);
    let segEnd;
    if (blk.index === -1) {
      segEnd = cursor < PRIME_START_MIN ? Math.min(safeEnd, PRIME_START_MIN) : safeEnd;
    } else {
      segEnd = Math.min(safeEnd, blk.endMin);
    }
    segments.push({ block: blk, from: cursor, to: segEnd });
    cursor = segEnd;
  }

  // 跨相邻时间档
  if (segments.length > 1) {
    const stops = [];
    const labels = [];
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i];
      const blk = seg.block;
      labels.push(blk.label);
      const startPct = Math.round(((seg.from - startMin) / dur) * 100);
      const endPct = Math.round(((seg.to - startMin) / dur) * 100);

      if (i === 0) {
        stops.push(`${blk.hex} 0%`);
      } else {
        const prevBlk = segments[i - 1].block;
        const c25 = mixHsl(prevBlk.hex, blk.hex, 0.25);
        const c50 = mixHsl(prevBlk.hex, blk.hex, 0.50);
        const c75 = mixHsl(prevBlk.hex, blk.hex, 0.75);
        const pre = Math.max(4, startPct - 14);
        const post = Math.min(96, startPct + 14);
        stops.push(`${c25} ${pre}%`);
        stops.push(`${c50} ${startPct}%`);
        stops.push(`${c75} ${post}%`);
        if (i === segments.length - 1) {
          stops.push(`${blk.softHex} 100%`);
        } else {
          const mid = Math.round((startPct + endPct) / 2);
          stops.push(`${blk.hex} ${mid}%`);
        }
      }
    }

    const firstBlk = segments[0].block;
    const lastBlk = segments[segments.length - 1].block;
    const bridgeHex = mixHsl(firstBlk.hex, lastBlk.hex, 0.5);
    const avgDark = !isObsidian && (isMinimal || (needsDarkText(bridgeHex) && (firstBlk.darkText || lastBlk.darkText)));

    return {
      mode: 'cross',
      main: (isMinimal || isObsidian) ? (firstBlk.accent || '#64748B') : firstBlk.hex,
      accent: firstBlk.accent || firstBlk.hex,
      topHex: firstBlk.hex,
      endHex: lastBlk.softHex,
      bridgeHex,
      grad: `linear-gradient(180deg, ${stops.join(', ')})`,
      shadow: firstBlk.shadow,
      darkText: avgDark,
      isMinimal,
      isObsidian,
      badgeName: `柔和过渡 · ${firstBlk.name.split(' · ')[1] || firstBlk.name} → ${lastBlk.name.split(' · ')[1] || lastBlk.name}`,
      slotLabel: labels.join(' → '),
    };
  }

  // 单档内
  const blk = segments[0].block;
  if (blk.index === -1) {
    return {
      mode: 'offhours',
      main: blk.hex,
      accent: blk.hex,
      topHex: blk.hex,
      endHex: blk.softHex,
      grad: `linear-gradient(180deg, ${blk.hex} 0%, ${blk.softHex} 100%)`,
      shadow: blk.shadow,
      darkText: false,
      isMinimal: false,
      isObsidian,
      badgeName: blk.name,
      slotLabel: blk.label,
    };
  }

  const blkSpan = blk.endMin - blk.startMin;
  const startOffsetRatio = Math.max(0, Math.min(1, (startMin - blk.startMin) / blkSpan));
  const endOffsetRatio = Math.max(0, Math.min(1, (safeEnd - blk.startMin) / blkSpan));
  const fillRatio = dur / blkSpan;

  const nextBlk = blocks[blk.index + 1];
  const baseEndHue = nextBlk ? mixHsl(blk.hex, nextBlk.hex, 0.20) : blk.softHex;

  const fadeTop = (isMinimal || isObsidian) ? 0 : (fillRatio >= 0.95 ? 0 : Math.min(0.36, startOffsetRatio * 0.32 + (1 - fillRatio) * 0.08));
  const fadeBot = isObsidian
    ? (fillRatio >= 0.95 ? 0.06 : 0.14)
    : (isMinimal ? 0.08 : (fillRatio >= 0.95 ? 0.12 : Math.min(0.48, endOffsetRatio * 0.38 + (1 - fillRatio) * 0.14)));

  const topHex = mixRgb(blk.hex, '#FFFFFF', fadeTop);
  const botHex = isObsidian ? mixRgb(blk.softHex, '#FFFFFF', fadeBot * 0.4) : mixRgb(baseEndHue, '#FFFFFF', fadeBot);
  const midHex = mixHsl(topHex, botHex, 0.5);
  const isDark = !isObsidian && (isMinimal || blk.darkText || needsDarkText(midHex));

  const subDesc = fillRatio >= 0.95
    ? '满档主色'
    : (startOffsetRatio < 0.25 ? '前半段柔彩' : '中后段淡化');

  return {
    mode: 'single',
    main: (isMinimal || isObsidian) ? (blk.accent || '#64748B') : blk.hex,
    accent: blk.accent || blk.hex,
    topHex,
    endHex: botHex,
    grad: `linear-gradient(180deg, ${topHex} 0%, ${botHex} 100%)`,
    shadow: blk.shadow,
    darkText: isDark,
    isMinimal,
    isObsidian,
    badgeName: `${blk.name}（${subDesc}）`,
    slotLabel: blk.label,
  };
}

export function getTimeSlotColor(startMin, endMin = startMin + 60) {
  return getLessonTimeStyle(startMin, endMin);
}

// 默认荧光特殊标记色列表（可编辑、可增删、可自由排序）
export const DEFAULT_FLUORESCENT_MARKS = [
  { id: 'mk_neon_yellow', name: '重点关注', color: '#E8FF00', textColor: '#2B3000', emoji: '⚡' },
  { id: 'mk_neon_green',  name: '已确认/收款', color: '#39FF14', textColor: '#053300', emoji: '🟢' },
  { id: 'mk_neon_pink',   name: '冲刺/加急', color: '#FF00A8', textColor: '#FFFFFF', emoji: '🔥' },
  { id: 'mk_neon_cyan',   name: '试听/待跟进', color: '#00F5FF', textColor: '#003238', emoji: '💎' },
  { id: 'mk_neon_orange', name: '模考/重要', color: '#FF6B00', textColor: '#FFFFFF', emoji: '🧡' },
  { id: 'mk_neon_violet', name: '特殊备注', color: '#CC00FF', textColor: '#FFFFFF', emoji: '✨' },
];

export const FLUORESCENT_PRESETS = [
  '#E8FF00', '#39FF14', '#00F5FF', '#FF00A8', '#FF6B00',
  '#CC00FF', '#FF1E42', '#00FF9D', '#3D5AFE', '#FFEA00',
];

export const DOPAMINE_PALETTE = [
  { id: 'pink',    name: '珊瑚蜜桃粉', main: '#FF6B8E', grad: 'linear-gradient(135deg, #FF6B8E 0%, #FF8FAB 100%)', tint: '#FFF2F5', deep: '#B02349', shadow: 'rgba(255, 107, 142, 0.30)', shadowSoft: 'rgba(255, 107, 142, 0.14)', darkText: false },
  { id: 'orange',  name: '甜杏活力橘', main: '#FF9A5C', grad: 'linear-gradient(135deg, #FF9A5C 0%, #FFB585 100%)', tint: '#FFF6EE', deep: '#B84C14', shadow: 'rgba(255, 154, 92, 0.30)', shadowSoft: 'rgba(255, 154, 92, 0.14)', darkText: false },
  { id: 'yellow',  name: '奶油柠檬黄', main: '#F5CF4B', grad: 'linear-gradient(135deg, #F5CF4B 0%, #FCE07E 100%)', tint: '#FFFBEB', deep: '#8F6A00', shadow: 'rgba(245, 207, 75, 0.30)', shadowSoft: 'rgba(245, 207, 75, 0.16)', darkText: true  },
  { id: 'lime',    name: '嫩芽青苹果', main: '#8ED95B', grad: 'linear-gradient(135deg, #8ED95B 0%, #B1E689 100%)', tint: '#F4FDE9', deep: '#356E12', shadow: 'rgba(142, 217, 91, 0.28)', shadowSoft: 'rgba(142, 217, 91, 0.14)', darkText: true  },
  { id: 'mint',    name: '薄荷苏打绿', main: '#43D69A', grad: 'linear-gradient(135deg, #43D69A 0%, #7CE6BA 100%)', tint: '#ECFFF7', deep: '#0E6E47', shadow: 'rgba(67, 214, 154, 0.28)', shadowSoft: 'rgba(67, 214, 154, 0.14)', darkText: true  },
  { id: 'cyan',    name: '海盐晴空青', main: '#3EC4F0', grad: 'linear-gradient(135deg, #3EC4F0 0%, #7AD9F7 100%)', tint: '#ECF9FF', deep: '#0D6A8F', shadow: 'rgba(62, 196, 240, 0.30)', shadowSoft: 'rgba(62, 196, 240, 0.14)', darkText: false },
  { id: 'blue',    name: '星云蔚海蓝', main: '#6692FF', grad: 'linear-gradient(135deg, #6692FF 0%, #94B4FF 100%)', tint: '#EFF4FF', deep: '#2447A6', shadow: 'rgba(102, 146, 255, 0.30)', shadowSoft: 'rgba(102, 146, 255, 0.14)', darkText: false },
  { id: 'purple',  name: '梦幻香芋紫', main: '#9E7BFF', grad: 'linear-gradient(135deg, #9E7BFF 0%, #BDA5FF 100%)', tint: '#F5F1FF', deep: '#522DB8', shadow: 'rgba(158, 123, 255, 0.30)', shadowSoft: 'rgba(158, 123, 255, 0.15)', darkText: false },
  { id: 'magenta', name: '樱梅紫丁香', main: '#D47BFF', grad: 'linear-gradient(135deg, #D47BFF 0%, #E7AEFF 100%)', tint: '#FBF2FF', deep: '#7E28A8', shadow: 'rgba(212, 123, 255, 0.30)', shadowSoft: 'rgba(212, 123, 255, 0.15)', darkText: false },
  { id: 'coral',   name: '玫瑰莓果粉', main: '#FF75A8', grad: 'linear-gradient(135deg, #FF75A8 0%, #FFA3C5 100%)', tint: '#FFF0F6', deep: '#A81F54', shadow: 'rgba(255, 117, 168, 0.30)', shadowSoft: 'rgba(255, 117, 168, 0.14)', darkText: false },
];

export function getColorById(id) {
  return DOPAMINE_PALETTE.find(c => c.id === id) || DOPAMINE_PALETTE[0];
}

export function pickNextColor(index = 0) {
  return DOPAMINE_PALETTE[Math.abs(index) % DOPAMINE_PALETTE.length];
}
