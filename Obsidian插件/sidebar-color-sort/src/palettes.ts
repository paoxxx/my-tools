import { ColorPalette, GradientDirection, SidebarColorSortSettings } from "./types";

export const BUILTIN_PALETTES: ColorPalette[] = [
  {
    id: "candy-rainbow",
    name: "彩虹糖（16色完整彩虹序·推荐）",
    description: "红→粉→橙→金黄→青柠→翠绿→薄荷→湖青→天蓝→钴蓝→靛→紫→玫，配纯白字清晰饱满",
    colors: [
      "#D92B48", // 1. 草莓樱桃红
      "#E04A68", // 2. 西瓜粉红
      "#E55D3C", // 3. 珊瑚西柚橙
      "#E47A24", // 4. 甜橙蜜桃
      "#DC961E", // 5. 芒果琥珀黄
      "#C4A21A", // 6. 柠檬蜂蜜黄（压实明度保白字清晰）
      "#79AF2E", // 7. 青柠猕猴桃
      "#3EA354", // 8. 青提苹果绿
      "#239B78", // 9. 薄荷翡翠绿
      "#2393A6", // 10. 湖水汽水青
      "#2E8FD6", // 11. 晴空苏打蓝
      "#3B72DB", // 12. 蓝莓宝石蓝
      "#525FDB", // 13. 鸢尾靛蓝
      "#7857D6", // 14. 薰衣草紫
      "#A14EC9", // 15. 葡萄香芋紫
      "#C84690"  // 16. 树莓玫粉
    ]
  },
  {
    id: "morandi",
    name: "莫兰迪高级灰（12色）",
    description: "低饱和度灰调彩虹色序，柔和护眼、层级高级耐看",
    colors: [
      "#B87D7D", // 干枯砖红
      "#C98E8E", // 豆沙粉
      "#CE9E82", // 暖杏赤陶
      "#D0B482", // 暖麦黄
      "#B9BD84", // 灰橄榄
      "#8CA891", // 鼠尾草绿
      "#7AA09C", // 青瓷灰绿
      "#7A99AC", // 雾霾浅蓝
      "#7989AC", // 海盐灰蓝
      "#8F84A8", // 烟灰丁香
      "#A886A3", // 莫兰迪藕紫
      "#B88B99"  // 烟粉玫瑰
    ]
  },
  {
    id: "vivid-rainbow",
    name: "高饱和经典彩虹（14色）",
    description: "高对比鲜明色块，红橙黄绿青蓝紫强烈视觉区分",
    colors: [
      "#181A1F", // 炭黑（可在下方开关跳过）
      "#C92A3E", // 深绯红
      "#EA3B2E", // 朱红
      "#F16522", // 亮橘橙
      "#F7941D", // 琥珀橙
      "#F5C211", // 明黄
      "#8CD13A", // 苹果亮绿
      "#00C652", // 翡翠翠绿
      "#00B894", // 薄荷绿
      "#00A8BD", // 湖水青
      "#1E88E5", // 亮天蓝
      "#3F51B5", // 宝石靛蓝
      "#7E57C2", // 紫罗兰
      "#D81B60"  // 亮玫红
    ]
  },
  {
    id: "soft-rainbow",
    name: "柔雾彩虹（14色护眼明快）",
    description: "完整彩虹色序，柔和不刺眼，兼顾区分度与舒适度",
    colors: [
      "#DF6873", // 柔红
      "#E57C6A", // 柔珊瑚
      "#E6965E", // 柔橙
      "#E5B662", // 柔杏黄
      "#D6C968", // 柔鹅黄
      "#A6C96B", // 柔青柠
      "#75BE78", // 柔草绿
      "#55B59B", // 柔薄荷
      "#52AFC2", // 柔湖青
      "#5B9ED8", // 柔天蓝
      "#6F8CE0", // 柔靛蓝
      "#937EE0", // 柔薰衣草
      "#B87BD4", // 柔香芋紫
      "#D978A8"  // 柔玫粉
    ]
  },
  {
    id: "macaron",
    name: "清甜马卡龙（14色）",
    description: "轻盈明快的糖果粉彩彩虹序，适合浅色主题手账感",
    colors: [
      "#F2949C",
      "#F5A892",
      "#F6BE88",
      "#F3D482",
      "#DDE088",
      "#B8DF94",
      "#94D8A3",
      "#86D4BE",
      "#86CCE0",
      "#92BDEE",
      "#A2ACF0",
      "#BAA2EE",
      "#D69EE3",
      "#EB9BC6"
    ]
  },
  {
    id: "ocean-forest",
    name: "森系湖海",
    description: "松针绿、薄荷青与深海蓝的静谧冷色调组合",
    colors: [
      "#2F6E5D",
      "#4B9179",
      "#74B39B",
      "#3C8DA6",
      "#2F6E9E",
      "#455D8F",
      "#626099",
      "#5C7D5C",
      "#819D6A",
      "#3B5869"
    ]
  },
  {
    id: "warm-earth",
    name: "大地焦糖",
    description: "陶红、焦糖、橄榄与可可的复古自然色调",
    colors: [
      "#9E483F",
      "#C26A4A",
      "#D49452",
      "#B5A25A",
      "#788652",
      "#5D7357",
      "#8C6B54",
      "#6E5245",
      "#A66A6A",
      "#7A6A5F"
    ]
  }
];

export interface RGB {
  r: number;
  g: number;
  b: number;
}

export interface HSL {
  h: number; // 0..360
  s: number; // 0..100
  l: number; // 0..100
}

export function getAllPalettes(settings: SidebarColorSortSettings): ColorPalette[] {
  const customPalette: ColorPalette = {
    id: "custom",
    name: "自定义配色板",
    description: "按个人喜好自由编辑的专属色盘",
    colors:
      settings.customPaletteColors.length > 0
        ? settings.customPaletteColors
        : BUILTIN_PALETTES[0].colors
  };
  return [...BUILTIN_PALETTES, ...settings.extraPalettes, customPalette];
}

export function getActivePaletteColors(settings: SidebarColorSortSettings): string[] {
  const all = getAllPalettes(settings);
  const found = all.find((p) => p.id === settings.paletteId) ?? BUILTIN_PALETTES[0];
  let colors = [...found.colors];
  if (
    found.id === "vivid-rainbow" &&
    settings.skipLeadingDarkColor &&
    colors.length > 1
  ) {
    colors = colors.slice(1);
  }
  return colors.length > 0 ? colors : BUILTIN_PALETTES[0].colors;
}

export function hexToRgb(hex: string): RGB {
  const clean = hex.replace("#", "").trim();
  const full =
    clean.length === 3
      ? clean
          .split("")
          .map((c) => c + c)
          .join("")
      : clean.padEnd(6, "0").slice(0, 6);
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) {
    return { r: 217, g: 35, b: 75 };
  }
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255
  };
}

export function rgbToHex({ r, g, b }: RGB): string {
  const toHex = (n: number) =>
    Math.max(0, Math.min(255, Math.round(n)))
      .toString(16)
      .padStart(2, "0");
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export function rgbToHsl({ r, g, b }: RGB): HSL {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn:
        h = (gn - bn) / d + (gn < bn ? 6 : 0);
        break;
      case gn:
        h = (bn - rn) / d + 2;
        break;
      default:
        h = (rn - gn) / d + 4;
        break;
    }
    h *= 60;
  }

  return { h, s: s * 100, l: l * 100 };
}

export function hslToRgb({ h, s, l }: HSL): RGB {
  const hn = (((h % 360) + 360) % 360) / 360;
  const sn = Math.max(0, Math.min(100, s)) / 100;
  const ln = Math.max(0, Math.min(100, l)) / 100;

  if (sn === 0) {
    const v = ln * 255;
    return { r: v, g: v, b: v };
  }

  const hue2rgb = (p: number, q: number, t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };

  const q = ln < 0.5 ? ln * (1 + sn) : ln + sn - ln * sn;
  const p = 2 * ln - q;

  return {
    r: hue2rgb(p, q, hn + 1 / 3) * 255,
    g: hue2rgb(p, q, hn) * 255,
    b: hue2rgb(p, q, hn - 1 / 3) * 255
  };
}

/**
 * WCAG 相对亮度，用于自动决定深底白字或浅底黑字
 */
export function getRelativeLuminance({ r, g, b }: RGB): number {
  const channel = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

export function getContrastingTextColor(rgb: RGB): string {
  const lum = getRelativeLuminance(rgb);
  return lum < 0.42 ? "#FFFFFF" : "#1C2029";
}

export function rgbaString(rgb: RGB, alpha: number): string {
  const a = Math.max(0, Math.min(1, alpha));
  return `rgba(${Math.round(rgb.r)}, ${Math.round(rgb.g)}, ${Math.round(rgb.b)}, ${a.toFixed(3)})`;
}

/**
 * 稳定字符串哈希，用于“按路径稳定绑色”模式
 */
export function hashString(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash);
}

export interface ComputedFolderTone {
  bgRgb: RGB;
  bgCss: string;
  fgCss: string;
  accentCss: string;
  guideCss: string;
  subtleBgCss: string;
  isDarkBg: boolean;
}

export interface ComputedNoteTone {
  bgCss: string;
  fgCss: string;
  hoverBgCss: string;
  subtleBgCss: string;
  accentCss: string;
  guideCss: string;
  isDarkBg: boolean;
}

/**
 * 根据色相计算“纯白文字依然清晰可读”的浅端最大明度上限：
 * 黄/黄绿人眼亮度感知极高，上限压低一些；蓝/紫感知偏暗，上限可略放宽。
 */
function getWhiteSafeMaxLightness(hue: number, isDarkTheme: boolean): number {
  const h = ((hue % 360) + 360) % 360;
  if (isDarkTheme) {
    return h >= 42 && h <= 165 ? 48 : 54;
  }
  if (h >= 42 && h <= 85) return 54; // 黄、金黄、青柠
  if (h > 85 && h <= 168) return 57; // 翠绿、薄荷
  if (h > 168 && h <= 205) return 59; // 湖青
  if (h > 205 && h <= 295) return 68; // 蓝、靛、紫
  return 64; // 红、粉、橙、玫
}

/**
 * 文件夹着色算法：支持统一纯白文字，同时可精准保持子文件夹与父文件夹一致颜色
 */
export function computeFolderTone(params: {
  baseHex: string;
  rootIndex: number;
  depth: number;
  siblingIndex: number;
  siblingCount: number;
  direction: GradientDirection;
  intensity: number;
  opacity: number;
  guideOpacity: number;
  isDarkTheme: boolean;
  forceWhiteText?: boolean;
}): ComputedFolderTone {
  const {
    baseHex,
    rootIndex,
    depth,
    siblingIndex,
    siblingCount,
    direction,
    intensity,
    opacity,
    guideOpacity,
    isDarkTheme,
    forceWhiteText = true
  } = params;

  const baseRgb = hexToRgb(baseHex);
  const baseHsl = rgbToHsl(baseRgb);
  const isNeutral = baseHsl.s < 10;

  let targetHsl: HSL = { ...baseHsl };

  if (depth === 0) {
    if (forceWhiteText) {
      const maxL = getWhiteSafeMaxLightness(targetHsl.h, isDarkTheme) - 4;
      if (targetHsl.l > maxL) targetHsl.l = maxL;
    } else if (isDarkTheme && targetHsl.l > 70) {
      targetHsl.l = 60;
    }
  } else {
    const effectiveDirection: Exclude<GradientDirection, "alternating"> =
      direction === "alternating"
        ? rootIndex % 2 === 0
          ? "dark-to-light"
          : "light-to-dark"
        : direction;

    const clampedIntensity = Math.max(0.25, Math.min(0.95, intensity));

    if (effectiveDirection === "flat") {
      // 保持与父文件夹完全一致的颜色
      targetHsl = { ...baseHsl };
      if (forceWhiteText) {
        const maxL = getWhiteSafeMaxLightness(targetHsl.h, isDarkTheme) - 4;
        if (targetHsl.l > maxL) targetHsl.l = maxL;
      }
    } else if (effectiveDirection === "by-depth") {
      const step = Math.min(depth, 5) / 5;
      const startL = isDarkTheme ? 48 : Math.min(54, baseHsl.l);
      const endL = forceWhiteText
        ? getWhiteSafeMaxLightness(baseHsl.h, isDarkTheme)
        : isDarkTheme
        ? 22
        : 90;
      targetHsl.l = startL + (endL - startL) * step * clampedIntensity;
    } else {
      const denom = siblingCount <= 1 ? 1 : Math.max(siblingCount - 1, Math.min(4, siblingCount));
      const t = siblingCount <= 1 ? 0.25 : Math.min(1, siblingIndex / denom);
      const safeMaxL = forceWhiteText
        ? getWhiteSafeMaxLightness(baseHsl.h, isDarkTheme)
        : 93;

      if (effectiveDirection === "dark-to-light") {
        const startL = Math.max(28, Math.min(46, baseHsl.l - 4));
        targetHsl.l = startL + (safeMaxL - startL) * t * clampedIntensity;
      } else {
        const startL = safeMaxL;
        const endL = Math.max(22, Math.min(40, baseHsl.l - 10));
        targetHsl.l = startL - (startL - endL) * t * clampedIntensity;
      }

      if (!isNeutral) {
        const satFactor = targetHsl.l > 60 ? 0.88 : 1.02;
        targetHsl.s = Math.max(22, Math.min(92, baseHsl.s * satFactor));
      }
    }

    const capL = forceWhiteText ? getWhiteSafeMaxLightness(targetHsl.h, isDarkTheme) : 94;
    targetHsl.l = Math.max(15, Math.min(capL, targetHsl.l));
  }

  const finalRgb = hslToRgb(targetHsl);
  const fgCss = forceWhiteText ? "#FFFFFF" : getContrastingTextColor(finalRgb);
  const isDarkBg = fgCss === "#FFFFFF";

  const guideHsl: HSL = {
    h: baseHsl.h,
    s: isNeutral ? 10 : Math.max(36, Math.min(86, baseHsl.s)),
    l: isDarkTheme ? Math.max(46, Math.min(66, baseHsl.l)) : Math.max(38, Math.min(58, baseHsl.l))
  };
  const guideRgb = hslToRgb(guideHsl);

  return {
    bgRgb: finalRgb,
    bgCss: rgbaString(finalRgb, opacity),
    fgCss,
    accentCss: rgbToHex(guideRgb),
    guideCss: rgbaString(guideRgb, guideOpacity),
    subtleBgCss: rgbaString(guideRgb, isDarkTheme ? 0.18 : 0.12),
    isDarkBg
  };
}

/**
 * 文件夹下普通笔记的顺序阶梯渐变算法：
 * 严格按文件夹内笔记排列顺序（index 0, 1, 2...）由深到浅（或由浅到深）平滑递变。
 * 当开启 forceWhiteText 时，自动将浅端明度锁定在纯白字体清晰可读区间，既保留明显阶梯又告别黑白字跳变。
 */
export function computeNoteTone(params: {
  baseHex: string;
  rootIndex: number;
  noteIndex: number;
  noteCount: number;
  direction: GradientDirection;
  intensity: number;
  opacity: number;
  guideOpacity: number;
  isDarkTheme: boolean;
  forceWhiteText?: boolean;
}): ComputedNoteTone {
  const {
    baseHex,
    rootIndex,
    noteIndex,
    noteCount,
    direction,
    intensity,
    opacity,
    guideOpacity,
    isDarkTheme,
    forceWhiteText = true
  } = params;

  const baseRgb = hexToRgb(baseHex);
  const baseHsl = rgbToHsl(baseRgb);
  const isNeutral = baseHsl.s < 10;
  const clampedIntensity = Math.max(0.25, Math.min(0.95, intensity));

  const effectiveDirection: Exclude<GradientDirection, "alternating"> =
    direction === "alternating"
      ? rootIndex % 2 === 0
        ? "dark-to-light"
        : "light-to-dark"
      : direction;

  const denom = noteCount <= 1 ? 1 : Math.max(noteCount - 1, Math.min(4, noteCount));
  const t = noteCount <= 1 ? 0.25 : Math.min(1, noteIndex / denom);

  let targetHsl: HSL = { ...baseHsl };

  if (forceWhiteText) {
    // 纯白字黄金渐变区间：从浓郁深色（L≈30~38%）平滑过渡到柔和中浅色（白字仍极其清晰）
    const deepL = isDarkTheme
      ? Math.max(22, Math.min(34, baseHsl.l - 14))
      : Math.max(28, Math.min(40, baseHsl.l - 10));
    const lightL = getWhiteSafeMaxLightness(baseHsl.h, isDarkTheme);

    if (effectiveDirection === "flat") {
      targetHsl.l = (deepL + lightL) / 2;
    } else if (effectiveDirection === "light-to-dark") {
      targetHsl.l = lightL - (lightL - deepL) * t * clampedIntensity;
    } else {
      // 默认由深到浅：第1篇深邃浓郁，往后一篇比一篇清透柔和，同时白字全程锐利清晰！
      targetHsl.l = deepL + (lightL - deepL) * t * clampedIntensity;
    }

    if (!isNeutral) {
      // 浅端轻微柔化饱和度，强化“由深浓到浅柔”的层次感
      const satRatio =
        effectiveDirection === "light-to-dark"
          ? 0.72 + 0.28 * t
          : 1.0 - 0.28 * t;
      targetHsl.s = Math.max(24, Math.min(88, baseHsl.s * satRatio));
    }
    targetHsl.l = Math.max(18, Math.min(lightL, targetHsl.l));
  } else {
    if (effectiveDirection === "flat") {
      targetHsl.l = isDarkTheme
        ? Math.max(24, Math.min(44, baseHsl.l - 10))
        : Math.max(76, Math.min(88, baseHsl.l + 24));
    } else if (effectiveDirection === "light-to-dark") {
      const startL = isDarkTheme ? 20 : 92;
      const endL = isDarkTheme
        ? Math.max(36, Math.min(54, baseHsl.l))
        : Math.max(44, Math.min(64, baseHsl.l + 4));
      targetHsl.l = startL + (endL - startL) * t * clampedIntensity;
    } else {
      if (isDarkTheme) {
        const startL = Math.max(36, Math.min(52, baseHsl.l * 0.92));
        const endL = 17;
        targetHsl.l = startL - (startL - endL) * t * clampedIntensity;
      } else {
        const startL = Math.max(50, Math.min(68, baseHsl.l + 9));
        const endL = 94;
        targetHsl.l = startL + (endL - startL) * t * clampedIntensity;
      }
    }

    if (!isNeutral) {
      targetHsl.s = Math.max(20, Math.min(88, baseHsl.s * (0.94 - 0.24 * t)));
    }
    targetHsl.l = Math.max(14, Math.min(95, targetHsl.l));
  }

  const finalRgb = hslToRgb(targetHsl);
  const fgCss = forceWhiteText ? "#FFFFFF" : getContrastingTextColor(finalRgb);
  const isDarkBg = fgCss === "#FFFFFF";

  const guideHsl: HSL = {
    h: baseHsl.h,
    s: isNeutral ? 10 : Math.max(36, Math.min(86, baseHsl.s)),
    l: isDarkTheme ? Math.max(46, Math.min(66, baseHsl.l)) : Math.max(38, Math.min(58, baseHsl.l))
  };
  const guideRgb = hslToRgb(guideHsl);

  const minAlpha = isDarkTheme ? 0.08 : 0.08;
  const maxAlpha = isDarkTheme ? 0.36 : 0.32;
  const subtleAlpha =
    effectiveDirection === "light-to-dark"
      ? minAlpha + (maxAlpha - minAlpha) * t
      : maxAlpha - (maxAlpha - minAlpha) * t;

  return {
    bgCss: rgbaString(finalRgb, opacity),
    fgCss,
    hoverBgCss: rgbaString(guideRgb, isDarkTheme ? 0.22 : 0.14),
    subtleBgCss: rgbaString(guideRgb, subtleAlpha),
    accentCss: rgbToHex(guideRgb),
    guideCss: rgbaString(guideRgb, guideOpacity),
    isDarkBg
  };
}
