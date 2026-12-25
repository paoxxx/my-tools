// 多巴胺柔和过渡色盘 + 8色「每2小时一档」朝霞到星夜彩虹序列（08:30–23:30）
// 特点：相邻两档色相步进均匀柔和（HSL短弧插值，零发灰/零刺眼色差），
// 支持：1) 满2小时柔和饱满主色  2) 档内短课同色轻盈淡化  3) 跨档按真实时间比例5段柔滑过渡  4) 备选不常用时段高级灰底

export const PRIME_START_MIN = 8 * 60 + 30;  // 08:30 (510)
export const PRIME_END_MIN = 23 * 60 + 30;   // 23:30 (1410)
export const BLOCK_DURATION_MIN = 120;       // 每 2 小时为一个彩虹大档

// 8 套相邻相近、柔和明亮的多巴胺彩虹序列（朝霞粉 → 甜杏橘 → 奶油黄 → 青苹果 → 薄荷绿 → 海盐青 → 晴空蓝 → 香芋紫）
export const TIME_RAINBOW_BLOCKS = [
  { index: 0, startMin: 8 * 60 + 30,  endMin: 10 * 60 + 30, label: '08:30–10:30', name: '早间 · 珊瑚蜜桃粉', hex: '#FF6B8E', softHex: '#FF8FAB', bgTint: 'rgba(255, 107, 142, 0.085)', shadow: 'rgba(255, 107, 142, 0.28)', darkText: false },
  { index: 1, startMin: 10 * 60 + 30, endMin: 12 * 60 + 30, label: '10:30–12:30', name: '上午 · 甜杏活力橘', hex: '#FF9A5C', softHex: '#FFB585', bgTint: 'rgba(255, 154, 92, 0.090)',  shadow: 'rgba(255, 154, 92, 0.28)',  darkText: false },
  { index: 2, startMin: 12 * 60 + 30, endMin: 14 * 60 + 30, label: '12:30–14:30', name: '午间 · 奶油柠檬黄', hex: '#F5CF4B', softHex: '#FCE07E', bgTint: 'rgba(245, 207, 75, 0.105)',  shadow: 'rgba(245, 207, 75, 0.28)',  darkText: true  },
  { index: 3, startMin: 14 * 60 + 30, endMin: 16 * 60 + 30, label: '14:30–16:30', name: '午后 · 嫩芽青苹果', hex: '#8ED95B', softHex: '#B1E689', bgTint: 'rgba(142, 217, 91, 0.090)',  shadow: 'rgba(142, 217, 91, 0.26)',  darkText: true  },
  { index: 4, startMin: 16 * 60 + 30, endMin: 18 * 60 + 30, label: '16:30–18:30', name: '傍晚 · 薄荷苏打绿', hex: '#43D69A', softHex: '#7CE6BA', bgTint: 'rgba(67, 214, 154, 0.088)',  shadow: 'rgba(67, 214, 154, 0.26)',  darkText: true  },
  { index: 5, startMin: 18 * 60 + 30, endMin: 20 * 60 + 30, label: '18:30–20:30', name: '晚间 · 海盐晴空青', hex: '#3EC4F0', softHex: '#7AD9F7', bgTint: 'rgba(62, 196, 240, 0.090)',  shadow: 'rgba(62, 196, 240, 0.28)',  darkText: false },
  { index: 6, startMin: 20 * 60 + 30, endMin: 22 * 60 + 30, label: '20:30–22:30', name: '夜课 · 星云蔚海蓝', hex: '#6692FF', softHex: '#94B4FF', bgTint: 'rgba(102, 146, 255, 0.088)', shadow: 'rgba(102, 146, 255, 0.28)', darkText: false },
  { index: 7, startMin: 22 * 60 + 30, endMin: 23 * 60 + 30, label: '22:30–23:30', name: '深夜 · 梦幻香芋紫', hex: '#9E7BFF', softHex: '#BDA5FF', bgTint: 'rgba(158, 123, 255, 0.088)', shadow: 'rgba(158, 123, 255, 0.28)', darkText: false },
];

export const OFF_HOURS_BLOCK = {
  index: -1,
  label: '备选不常用时段',
  name: '备选灰色时段',
  hex: '#94A3B8',
  softHex: '#B2BFCF',
  bgTint: '#EEF1F6',
  shadow: 'rgba(100, 116, 139, 0.22)',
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

// HSL 短弧柔滑混色：保持高明度与清透饱和度，绝不出现发灰/发脏的过渡色
function mixHsl(hexA, hexB, t) {
  const k = Math.max(0, Math.min(1, t));
  const a = rgbToHsl(hexToRgb(hexA));
  const b = rgbToHsl(hexToRgb(hexB));
  // 若其中一方饱和度极低（如白或灰），退回 RGB 线性混色更自然
  if (a.s < 0.08 || b.s < 0.08) {
    return mixRgb(hexA, hexB, k);
  }
  let dh = b.h - a.h;
  if (dh > 180) dh -= 360;
  if (dh < -180) dh += 360;
  return rgbToHex(hslToRgb({
    h: a.h + dh * k,
    s: a.s + (b.s - a.s) * k,
    l: a.l + (b.l - a.l) * k,
  }));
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

function needsDarkText(hex) {
  const { r, g, b } = hexToRgb(hex);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum > 0.69;
}

function getBlockAtMinute(min) {
  if (min < PRIME_START_MIN || min >= PRIME_END_MIN) return OFF_HOURS_BLOCK;
  const idx = Math.min(TIME_RAINBOW_BLOCKS.length - 1, Math.floor((min - PRIME_START_MIN) / BLOCK_DURATION_MIN));
  return TIME_RAINBOW_BLOCKS[idx];
}

// 生成 08:30–23:30 整条连续丝滑背景彩虹渐变（供左侧彩虹轴和日历列背景使用，相邻时段无硬切色差）
export function buildContinuousRainbowCss(alpha = 1) {
  const totalPrime = PRIME_END_MIN - PRIME_START_MIN; // 900 min (15h)
  const stops = TIME_RAINBOW_BLOCKS.map((blk) => {
    const midMin = (blk.startMin + blk.endMin) / 2;
    const pct = Math.round(((midMin - PRIME_START_MIN) / totalPrime) * 100);
    if (alpha >= 0.99) return `${blk.hex} ${pct}%`;
    const { r, g, b } = hexToRgb(blk.hex);
    return `rgba(${r}, ${g}, ${b}, ${alpha}) ${pct}%`;
  });
  const firstRgb = hexToRgb(TIME_RAINBOW_BLOCKS[0].hex);
  const lastRgb = hexToRgb(TIME_RAINBOW_BLOCKS[TIME_RAINBOW_BLOCKS.length - 1].hex);
  const startStop = alpha >= 0.99
    ? `${TIME_RAINBOW_BLOCKS[0].hex} 0%`
    : `rgba(${firstRgb.r}, ${firstRgb.g}, ${firstRgb.b}, ${alpha}) 0%`;
  const endStop = alpha >= 0.99
    ? `${TIME_RAINBOW_BLOCKS[TIME_RAINBOW_BLOCKS.length - 1].hex} 100%`
    : `rgba(${lastRgb.r}, ${lastRgb.g}, ${lastRgb.b}, ${alpha}) 100%`;

  return `linear-gradient(180deg, ${startStop}, ${stops.join(', ')}, ${endStop})`;
}

// 核心算法：根据课程的 [startMin, endMin] 计算柔和过渡的多巴胺卡片渐变
export function getLessonTimeStyle(startMin, endMin) {
  const safeEnd = Math.max(startMin + 15, endMin);
  const dur = safeEnd - startMin;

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

  // Case 1: 跨相邻时间档 -> 使用 HSL 短弧插值生成超柔滑多段过渡色，绝无突兀硬切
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
        // 在交界点前后 18% 区间铺设 3 个 HSL 柔滑过渡点（25% / 50% / 75%）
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
    const avgDark = needsDarkText(bridgeHex) && (firstBlk.darkText || lastBlk.darkText);

    return {
      mode: 'cross',
      main: firstBlk.hex,
      topHex: firstBlk.hex,
      endHex: lastBlk.softHex,
      bridgeHex,
      grad: `linear-gradient(180deg, ${stops.join(', ')})`,
      shadow: firstBlk.shadow,
      darkText: avgDark,
      badgeName: `柔和过渡 · ${firstBlk.name.split(' · ')[1] || firstBlk.name} → ${lastBlk.name.split(' · ')[1] || lastBlk.name}`,
      slotLabel: labels.join(' → '),
    };
  }

  // Case 2: 落在单个 2 小时档内（或备选灰段）
  const blk = segments[0].block;
  if (blk.index === -1) {
    return {
      mode: 'offhours',
      main: blk.hex,
      topHex: blk.hex,
      endHex: blk.softHex,
      grad: `linear-gradient(180deg, ${blk.hex} 0%, ${blk.softHex} 100%)`,
      shadow: blk.shadow,
      darkText: false,
      badgeName: blk.name,
      slotLabel: blk.label,
    };
  }

  const blkSpan = blk.endMin - blk.startMin;
  const startOffsetRatio = Math.max(0, Math.min(1, (startMin - blk.startMin) / blkSpan));
  const endOffsetRatio = Math.max(0, Math.min(1, (safeEnd - blk.startMin) / blkSpan));
  const fillRatio = dur / blkSpan;

  // 若档内课程贴近下一档，底部微微融入下一档 18% 的柔和邻近色，让整天色序像丝绸一样连贯
  const nextBlk = TIME_RAINBOW_BLOCKS[blk.index + 1];
  const baseEndHue = nextBlk ? mixHsl(blk.hex, nextBlk.hex, 0.22) : blk.softHex;

  // 满档（整2小时）饱满通透；档内前半/后半短课按比例柔和渐淡，清晰区分时段先后
  const fadeTop = fillRatio >= 0.95 ? 0 : Math.min(0.40, startOffsetRatio * 0.36 + (1 - fillRatio) * 0.10);
  const fadeBot = fillRatio >= 0.95 ? 0.12 : Math.min(0.54, endOffsetRatio * 0.42 + (1 - fillRatio) * 0.16);

  const topHex = mixRgb(blk.hex, '#FFFFFF', fadeTop);
  const botHex = mixRgb(baseEndHue, '#FFFFFF', fadeBot);
  const midHex = mixHsl(topHex, botHex, 0.5);
  const isDark = blk.darkText || needsDarkText(midHex);

  const subDesc = fillRatio >= 0.95
    ? '满档主色'
    : (startOffsetRatio < 0.25 ? '前半段柔彩' : '中后段淡化');

  return {
    mode: 'single',
    main: blk.hex,
    topHex,
    endHex: botHex,
    grad: `linear-gradient(180deg, ${topHex} 0%, ${botHex} 100%)`,
    shadow: blk.shadow,
    darkText: isDark,
    badgeName: `${blk.name}（${subDesc}）`,
    slotLabel: blk.label,
  };
}

export function getTimeSlotColor(startMin, endMin = startMin + 60) {
  return getLessonTimeStyle(startMin, endMin);
}

// 默认荧光特殊标记色列表（可编辑、可增删、可自由拖拽/按钮排序）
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
