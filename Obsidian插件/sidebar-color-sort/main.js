var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/main.ts
var main_exports = {};
__export(main_exports, {
  default: () => SidebarColorSortPlugin
});
module.exports = __toCommonJS(main_exports);
var import_obsidian4 = require("obsidian");

// src/colorizer.ts
var import_obsidian = require("obsidian");

// src/palettes.ts
var BUILTIN_PALETTES = [
  {
    id: "candy-rainbow",
    name: "\u5F69\u8679\u7CD6\uFF0816\u8272\u5B8C\u6574\u5F69\u8679\u5E8F\xB7\u63A8\u8350\uFF09",
    description: "\u7EA2\u2192\u7C89\u2192\u6A59\u2192\u91D1\u9EC4\u2192\u9752\u67E0\u2192\u7FE0\u7EFF\u2192\u8584\u8377\u2192\u6E56\u9752\u2192\u5929\u84DD\u2192\u94B4\u84DD\u2192\u975B\u2192\u7D2B\u2192\u73AB\uFF0C\u914D\u7EAF\u767D\u5B57\u6E05\u6670\u9971\u6EE1",
    colors: [
      "#D92B48",
      // 1. 草莓樱桃红
      "#E04A68",
      // 2. 西瓜粉红
      "#E55D3C",
      // 3. 珊瑚西柚橙
      "#E47A24",
      // 4. 甜橙蜜桃
      "#DC961E",
      // 5. 芒果琥珀黄
      "#C4A21A",
      // 6. 柠檬蜂蜜黄（压实明度保白字清晰）
      "#79AF2E",
      // 7. 青柠猕猴桃
      "#3EA354",
      // 8. 青提苹果绿
      "#239B78",
      // 9. 薄荷翡翠绿
      "#2393A6",
      // 10. 湖水汽水青
      "#2E8FD6",
      // 11. 晴空苏打蓝
      "#3B72DB",
      // 12. 蓝莓宝石蓝
      "#525FDB",
      // 13. 鸢尾靛蓝
      "#7857D6",
      // 14. 薰衣草紫
      "#A14EC9",
      // 15. 葡萄香芋紫
      "#C84690"
      // 16. 树莓玫粉
    ]
  },
  {
    id: "morandi",
    name: "\u83AB\u5170\u8FEA\u9AD8\u7EA7\u7070\uFF0812\u8272\uFF09",
    description: "\u4F4E\u9971\u548C\u5EA6\u7070\u8C03\u5F69\u8679\u8272\u5E8F\uFF0C\u67D4\u548C\u62A4\u773C\u3001\u5C42\u7EA7\u9AD8\u7EA7\u8010\u770B",
    colors: [
      "#B87D7D",
      // 干枯砖红
      "#C98E8E",
      // 豆沙粉
      "#CE9E82",
      // 暖杏赤陶
      "#D0B482",
      // 暖麦黄
      "#B9BD84",
      // 灰橄榄
      "#8CA891",
      // 鼠尾草绿
      "#7AA09C",
      // 青瓷灰绿
      "#7A99AC",
      // 雾霾浅蓝
      "#7989AC",
      // 海盐灰蓝
      "#8F84A8",
      // 烟灰丁香
      "#A886A3",
      // 莫兰迪藕紫
      "#B88B99"
      // 烟粉玫瑰
    ]
  },
  {
    id: "vivid-rainbow",
    name: "\u9AD8\u9971\u548C\u7ECF\u5178\u5F69\u8679\uFF0814\u8272\uFF09",
    description: "\u9AD8\u5BF9\u6BD4\u9C9C\u660E\u8272\u5757\uFF0C\u7EA2\u6A59\u9EC4\u7EFF\u9752\u84DD\u7D2B\u5F3A\u70C8\u89C6\u89C9\u533A\u5206",
    colors: [
      "#181A1F",
      // 炭黑（可在下方开关跳过）
      "#C92A3E",
      // 深绯红
      "#EA3B2E",
      // 朱红
      "#F16522",
      // 亮橘橙
      "#F7941D",
      // 琥珀橙
      "#F5C211",
      // 明黄
      "#8CD13A",
      // 苹果亮绿
      "#00C652",
      // 翡翠翠绿
      "#00B894",
      // 薄荷绿
      "#00A8BD",
      // 湖水青
      "#1E88E5",
      // 亮天蓝
      "#3F51B5",
      // 宝石靛蓝
      "#7E57C2",
      // 紫罗兰
      "#D81B60"
      // 亮玫红
    ]
  },
  {
    id: "soft-rainbow",
    name: "\u67D4\u96FE\u5F69\u8679\uFF0814\u8272\u62A4\u773C\u660E\u5FEB\uFF09",
    description: "\u5B8C\u6574\u5F69\u8679\u8272\u5E8F\uFF0C\u67D4\u548C\u4E0D\u523A\u773C\uFF0C\u517C\u987E\u533A\u5206\u5EA6\u4E0E\u8212\u9002\u5EA6",
    colors: [
      "#DF6873",
      // 柔红
      "#E57C6A",
      // 柔珊瑚
      "#E6965E",
      // 柔橙
      "#E5B662",
      // 柔杏黄
      "#D6C968",
      // 柔鹅黄
      "#A6C96B",
      // 柔青柠
      "#75BE78",
      // 柔草绿
      "#55B59B",
      // 柔薄荷
      "#52AFC2",
      // 柔湖青
      "#5B9ED8",
      // 柔天蓝
      "#6F8CE0",
      // 柔靛蓝
      "#937EE0",
      // 柔薰衣草
      "#B87BD4",
      // 柔香芋紫
      "#D978A8"
      // 柔玫粉
    ]
  },
  {
    id: "macaron",
    name: "\u6E05\u751C\u9A6C\u5361\u9F99\uFF0814\u8272\uFF09",
    description: "\u8F7B\u76C8\u660E\u5FEB\u7684\u7CD6\u679C\u7C89\u5F69\u5F69\u8679\u5E8F\uFF0C\u9002\u5408\u6D45\u8272\u4E3B\u9898\u624B\u8D26\u611F",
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
    name: "\u68EE\u7CFB\u6E56\u6D77",
    description: "\u677E\u9488\u7EFF\u3001\u8584\u8377\u9752\u4E0E\u6DF1\u6D77\u84DD\u7684\u9759\u8C27\u51B7\u8272\u8C03\u7EC4\u5408",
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
    name: "\u5927\u5730\u7126\u7CD6",
    description: "\u9676\u7EA2\u3001\u7126\u7CD6\u3001\u6A44\u6984\u4E0E\u53EF\u53EF\u7684\u590D\u53E4\u81EA\u7136\u8272\u8C03",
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
function getAllPalettes(settings) {
  const customPalette = {
    id: "custom",
    name: "\u81EA\u5B9A\u4E49\u914D\u8272\u677F",
    description: "\u6309\u4E2A\u4EBA\u559C\u597D\u81EA\u7531\u7F16\u8F91\u7684\u4E13\u5C5E\u8272\u76D8",
    colors: settings.customPaletteColors.length > 0 ? settings.customPaletteColors : BUILTIN_PALETTES[0].colors
  };
  return [...BUILTIN_PALETTES, ...settings.extraPalettes, customPalette];
}
function getActivePaletteColors(settings) {
  const all = getAllPalettes(settings);
  const found = all.find((p) => p.id === settings.paletteId) ?? BUILTIN_PALETTES[0];
  let colors = [...found.colors];
  if (found.id === "vivid-rainbow" && settings.skipLeadingDarkColor && colors.length > 1) {
    colors = colors.slice(1);
  }
  return colors.length > 0 ? colors : BUILTIN_PALETTES[0].colors;
}
function hexToRgb(hex) {
  const clean = hex.replace("#", "").trim();
  const full = clean.length === 3 ? clean.split("").map((c) => c + c).join("") : clean.padEnd(6, "0").slice(0, 6);
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) {
    return { r: 217, g: 35, b: 75 };
  }
  return {
    r: num >> 16 & 255,
    g: num >> 8 & 255,
    b: num & 255
  };
}
function rgbToHex({ r, g, b }) {
  const toHex = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0");
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}
function rgbToHsl({ r, g, b }) {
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
function hslToRgb({ h, s, l }) {
  const hn = (h % 360 + 360) % 360 / 360;
  const sn = Math.max(0, Math.min(100, s)) / 100;
  const ln = Math.max(0, Math.min(100, l)) / 100;
  if (sn === 0) {
    const v = ln * 255;
    return { r: v, g: v, b: v };
  }
  const hue2rgb = (p2, q2, t) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p2 + (q2 - p2) * 6 * tt;
    if (tt < 1 / 2) return q2;
    if (tt < 2 / 3) return p2 + (q2 - p2) * (2 / 3 - tt) * 6;
    return p2;
  };
  const q = ln < 0.5 ? ln * (1 + sn) : ln + sn - ln * sn;
  const p = 2 * ln - q;
  return {
    r: hue2rgb(p, q, hn + 1 / 3) * 255,
    g: hue2rgb(p, q, hn) * 255,
    b: hue2rgb(p, q, hn - 1 / 3) * 255
  };
}
function getRelativeLuminance({ r, g, b }) {
  const channel = (v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}
function getContrastingTextColor(rgb) {
  const lum = getRelativeLuminance(rgb);
  return lum < 0.42 ? "#FFFFFF" : "#1C2029";
}
function rgbaString(rgb, alpha) {
  const a = Math.max(0, Math.min(1, alpha));
  return `rgba(${Math.round(rgb.r)}, ${Math.round(rgb.g)}, ${Math.round(rgb.b)}, ${a.toFixed(3)})`;
}
function hashString(input) {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash);
}
function getWhiteSafeMaxLightness(hue, isDarkTheme) {
  const h = (hue % 360 + 360) % 360;
  if (isDarkTheme) {
    return h >= 42 && h <= 165 ? 48 : 54;
  }
  if (h >= 42 && h <= 85) return 54;
  if (h > 85 && h <= 168) return 57;
  if (h > 168 && h <= 205) return 59;
  if (h > 205 && h <= 295) return 68;
  return 64;
}
function computeFolderTone(params) {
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
  let targetHsl = { ...baseHsl };
  if (depth === 0) {
    if (forceWhiteText) {
      const maxL = getWhiteSafeMaxLightness(targetHsl.h, isDarkTheme) - 4;
      if (targetHsl.l > maxL) targetHsl.l = maxL;
    } else if (isDarkTheme && targetHsl.l > 70) {
      targetHsl.l = 60;
    }
  } else {
    const effectiveDirection = direction === "alternating" ? rootIndex % 2 === 0 ? "dark-to-light" : "light-to-dark" : direction;
    const clampedIntensity = Math.max(0.25, Math.min(0.95, intensity));
    if (effectiveDirection === "flat") {
      targetHsl = { ...baseHsl };
      if (forceWhiteText) {
        const maxL = getWhiteSafeMaxLightness(targetHsl.h, isDarkTheme) - 4;
        if (targetHsl.l > maxL) targetHsl.l = maxL;
      }
    } else if (effectiveDirection === "by-depth") {
      const step = Math.min(depth, 5) / 5;
      const startL = isDarkTheme ? 48 : Math.min(54, baseHsl.l);
      const endL = forceWhiteText ? getWhiteSafeMaxLightness(baseHsl.h, isDarkTheme) : isDarkTheme ? 22 : 90;
      targetHsl.l = startL + (endL - startL) * step * clampedIntensity;
    } else {
      const denom = siblingCount <= 1 ? 1 : Math.max(siblingCount - 1, Math.min(4, siblingCount));
      const t = siblingCount <= 1 ? 0.25 : Math.min(1, siblingIndex / denom);
      const safeMaxL = forceWhiteText ? getWhiteSafeMaxLightness(baseHsl.h, isDarkTheme) : 93;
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
  const guideHsl = {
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
function computeNoteTone(params) {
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
  const effectiveDirection = direction === "alternating" ? rootIndex % 2 === 0 ? "dark-to-light" : "light-to-dark" : direction;
  const denom = noteCount <= 1 ? 1 : Math.max(noteCount - 1, Math.min(4, noteCount));
  const t = noteCount <= 1 ? 0.25 : Math.min(1, noteIndex / denom);
  let targetHsl = { ...baseHsl };
  if (forceWhiteText) {
    const deepL = isDarkTheme ? Math.max(22, Math.min(34, baseHsl.l - 14)) : Math.max(28, Math.min(40, baseHsl.l - 10));
    const lightL = getWhiteSafeMaxLightness(baseHsl.h, isDarkTheme);
    if (effectiveDirection === "flat") {
      targetHsl.l = (deepL + lightL) / 2;
    } else if (effectiveDirection === "light-to-dark") {
      targetHsl.l = lightL - (lightL - deepL) * t * clampedIntensity;
    } else {
      targetHsl.l = deepL + (lightL - deepL) * t * clampedIntensity;
    }
    if (!isNeutral) {
      const satRatio = effectiveDirection === "light-to-dark" ? 0.72 + 0.28 * t : 1 - 0.28 * t;
      targetHsl.s = Math.max(24, Math.min(88, baseHsl.s * satRatio));
    }
    targetHsl.l = Math.max(18, Math.min(lightL, targetHsl.l));
  } else {
    if (effectiveDirection === "flat") {
      targetHsl.l = isDarkTheme ? Math.max(24, Math.min(44, baseHsl.l - 10)) : Math.max(76, Math.min(88, baseHsl.l + 24));
    } else if (effectiveDirection === "light-to-dark") {
      const startL = isDarkTheme ? 20 : 92;
      const endL = isDarkTheme ? Math.max(36, Math.min(54, baseHsl.l)) : Math.max(44, Math.min(64, baseHsl.l + 4));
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
  const guideHsl = {
    h: baseHsl.h,
    s: isNeutral ? 10 : Math.max(36, Math.min(86, baseHsl.s)),
    l: isDarkTheme ? Math.max(46, Math.min(66, baseHsl.l)) : Math.max(38, Math.min(58, baseHsl.l))
  };
  const guideRgb = hslToRgb(guideHsl);
  const minAlpha = isDarkTheme ? 0.08 : 0.08;
  const maxAlpha = isDarkTheme ? 0.36 : 0.32;
  const subtleAlpha = effectiveDirection === "light-to-dark" ? minAlpha + (maxAlpha - minAlpha) * t : maxAlpha - (maxAlpha - minAlpha) * t;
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

// src/colorizer.ts
function findNearestPaletteIndex(paletteColors, hex) {
  const target = hexToRgb(hex);
  let bestIdx = 0;
  let bestDist = Number.POSITIVE_INFINITY;
  for (let i = 0; i < paletteColors.length; i++) {
    const c = hexToRgb(paletteColors[i]);
    const dr = c.r - target.r;
    const dg = c.g - target.g;
    const db = c.b - target.b;
    const dist = dr * dr + dg * dg + db * db;
    if (dist < bestDist) {
      bestDist = dist;
      bestIdx = i;
    }
  }
  return bestIdx;
}
function pickPaletteColorForSibling(paletteColors, siblingIndex, siblingCount, folderPath, mode, spreadFullRainbow, parentHex) {
  if (paletteColors.length === 0) return "#E0314B";
  const effectivePalette = parentHex && paletteColors.length > 2 && rgbToHsl(hexToRgb(paletteColors[0])).s < 10 ? paletteColors.slice(1) : paletteColors;
  const len = effectivePalette.length;
  const parentIdx = parentHex ? findNearestPaletteIndex(effectivePalette, parentHex) : -1;
  if (mode === "hash") {
    let idx = hashString(folderPath) % len;
    if (parentIdx >= 0 && len > 2 && idx === parentIdx) {
      idx = (idx + Math.max(2, Math.floor(len / 4))) % len;
    }
    return effectivePalette[idx];
  }
  if (siblingCount <= 1) {
    if (parentIdx >= 0 && len > 2) {
      const step = Math.max(2, Math.round(len / 3));
      return effectivePalette[(parentIdx + step) % len];
    }
    return effectivePalette[0];
  }
  if (siblingCount === 2 && spreadFullRainbow && len >= 4) {
    let idxA = 0;
    let idxB = Math.round((len - 1) * 0.67);
    if (parentIdx >= 0) {
      if (parentIdx <= 1) {
        idxA = Math.min(len - 2, Math.max(2, Math.round((len - 1) * 0.22)));
        idxB = Math.round((len - 1) * 0.72);
      } else if (Math.abs(parentIdx - idxB) <= 1) {
        idxA = 0;
        idxB = Math.round((len - 1) * 0.46);
      }
    }
    return effectivePalette[siblingIndex === 0 ? idxA : idxB];
  }
  if (spreadFullRainbow && siblingCount >= 3 && siblingCount < len) {
    const startIdx2 = parentIdx === 0 && len >= 6 ? 2 : 0;
    const endIdx = len - 1;
    const mappedIdx = startIdx2 + Math.round(siblingIndex / (siblingCount - 1) * (endIdx - startIdx2));
    return effectivePalette[Math.max(0, Math.min(len - 1, mappedIdx))];
  }
  const startIdx = parentIdx === 0 && len > 2 ? 2 : 0;
  return effectivePalette[(startIdx + siblingIndex) % len];
}
var SidebarColorizer = class {
  constructor(app, getSettings, getSortedChildren) {
    this.observers = /* @__PURE__ */ new Map();
    this.rafId = null;
    this.app = app;
    this.getSettings = getSettings;
    this.getSortedChildren = getSortedChildren;
  }
  start() {
    this.attachObservers();
    this.scheduleRefresh();
  }
  stop() {
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.detachObservers();
    this.clearAllStyles();
  }
  attachObservers() {
    const containers = this.getFileExplorerContainers();
    const activeSet = new Set(containers);
    for (const [el, obs] of this.observers.entries()) {
      if (!activeSet.has(el)) {
        obs.disconnect();
        this.observers.delete(el);
      }
    }
    for (const container of containers) {
      if (this.observers.has(container)) continue;
      const obs = new MutationObserver(() => {
        this.scheduleRefresh();
      });
      obs.observe(container, {
        childList: true,
        subtree: true
      });
      this.observers.set(container, obs);
    }
  }
  detachObservers() {
    for (const obs of this.observers.values()) {
      obs.disconnect();
    }
    this.observers.clear();
  }
  scheduleRefresh() {
    if (this.rafId !== null) return;
    this.rafId = window.requestAnimationFrame(() => {
      this.rafId = null;
      this.applyNow();
    });
  }
  applyNow() {
    const settings = this.getSettings();
    const body = document.body;
    body.toggleClass("scs-enabled", settings.enableColors);
    body.toggleClass("scs-guides-on", settings.enableColors && settings.showGuideLines);
    body.toggleClass(
      "scs-guides-taper",
      settings.enableColors && settings.showGuideLines && settings.guideLineTaperByDepth
    );
    body.toggleClass("scs-white-text", settings.enableColors && settings.forceWhiteText);
    body.toggleClass("scs-active-highlight", settings.highlightActiveNote);
    body.toggleClass(
      "scs-active-pulse",
      settings.highlightActiveNote && settings.activeNotePulse
    );
    body.toggleClass(
      "scs-active-ancestors",
      settings.highlightActiveNote && settings.highlightActiveAncestors
    );
    body.setAttribute("data-scs-note-style", settings.noteStyle);
    body.setAttribute("data-scs-guide-style", settings.guideLineStyle);
    body.setAttribute("data-scs-active-style", settings.activeNoteStyle);
    body.style.setProperty("--scs-folder-radius", `${settings.folderBorderRadius}px`);
    body.style.setProperty("--scs-folder-gap", `${settings.folderGap}px`);
    body.style.setProperty("--scs-guide-width", `${settings.guideLineWidth}px`);
    body.style.setProperty("--scs-guide-style", settings.guideLineStyle);
    if (!settings.enableColors) {
      this.clearItemAttributes();
      if (settings.highlightActiveNote) {
        this.attachObservers();
        this.applyActiveHighlightOnly();
      }
      return;
    }
    this.attachObservers();
    const isDarkTheme = body.classList.contains("theme-dark");
    const paletteColors = getActivePaletteColors(settings);
    const rootFolder = this.app.vault.getRoot();
    const sortedRootItems = this.getSortedChildren(rootFolder);
    const topFolders = sortedRootItems.filter(
      (item) => item instanceof import_obsidian.TFolder
    );
    const isFolderRainbowLayer = (d) => {
      switch (settings.folderRainbowScope) {
        case "every-level":
          return true;
        case "level0-inherit":
          return d === 0;
        case "level1-inherit":
          return d <= 1;
        case "auto-inherit":
        default:
          return topFolders.length <= 2 ? d <= 1 : d === 0;
      }
    };
    const folderStyleMap = /* @__PURE__ */ new Map();
    const fileStyleMap = /* @__PURE__ */ new Map();
    const walkFolder = (folder, rootIndex, inheritedBaseHex, depth, siblingIndex, siblingCount) => {
      const selfOverride = settings.folderColorOverrides[folder.path];
      let effectiveBaseHex;
      if (selfOverride) {
        effectiveBaseHex = selfOverride;
      } else if (isFolderRainbowLayer(depth) || depth === 0) {
        effectiveBaseHex = pickPaletteColorForSibling(
          paletteColors,
          siblingIndex,
          siblingCount,
          folder.path,
          settings.colorAssignmentMode,
          settings.spreadFullRainbow,
          depth > 0 ? inheritedBaseHex : void 0
        );
      } else {
        effectiveBaseHex = inheritedBaseHex;
      }
      const depthGuideAlphaFactor = depth === 0 ? 1 : depth === 1 ? 0.88 : depth === 2 ? 0.72 : 0.56;
      const effectiveGuideOpacity = Math.max(
        0.24,
        Math.min(0.95, settings.guideLineOpacity * depthGuideAlphaFactor)
      );
      const tone = computeFolderTone({
        baseHex: effectiveBaseHex,
        rootIndex,
        depth: 0,
        siblingIndex,
        siblingCount,
        direction: "flat",
        intensity: settings.gradientIntensity,
        opacity: settings.folderOpacity,
        guideOpacity: effectiveGuideOpacity,
        isDarkTheme,
        forceWhiteText: settings.forceWhiteText
      });
      const children = this.getSortedChildren(folder);
      const childFolders = children.filter(
        (c) => c instanceof import_obsidian.TFolder
      );
      const childFiles = children.filter((c) => c instanceof import_obsidian.TFile);
      let guideGradientCss;
      const guideAlpha = Math.max(
        0.42,
        Math.min(0.95, settings.guideLineOpacity * (depth === 0 ? 1 : depth === 1 ? 0.9 : 0.78))
      );
      if (isFolderRainbowLayer(depth + 1) && childFolders.length >= 2) {
        const stops = childFolders.map((sub, subIdx) => {
          const subHex = settings.folderColorOverrides[sub.path] ?? pickPaletteColorForSibling(
            paletteColors,
            subIdx,
            childFolders.length,
            sub.path,
            settings.colorAssignmentMode,
            settings.spreadFullRainbow,
            effectiveBaseHex
          );
          return rgbaString(hexToRgb(subHex), guideAlpha);
        });
        if (childFiles.length > 0) {
          stops.push(
            rgbaString(hexToRgb(tone.accentCss), Math.max(0.28, guideAlpha * 0.55))
          );
        }
        guideGradientCss = `linear-gradient(180deg, ${stops.join(", ")})`;
      } else if (isFolderRainbowLayer(depth + 1) && childFolders.length === 1) {
        const sub = childFolders[0];
        const subHex = settings.folderColorOverrides[sub.path] ?? pickPaletteColorForSibling(
          paletteColors,
          0,
          1,
          sub.path,
          settings.colorAssignmentMode,
          settings.spreadFullRainbow,
          effectiveBaseHex
        );
        const topColor = rgbaString(hexToRgb(subHex), guideAlpha);
        const bottomColor = rgbaString(
          hexToRgb(childFiles.length > 0 ? tone.accentCss : subHex),
          Math.max(0.26, guideAlpha * 0.45)
        );
        guideGradientCss = `linear-gradient(180deg, ${topColor} 0%, ${bottomColor} 100%)`;
      } else {
        const strongColor = rgbaString(hexToRgb(tone.accentCss), guideAlpha);
        const softColor = rgbaString(
          hexToRgb(tone.accentCss),
          Math.max(0.22, guideAlpha * 0.35)
        );
        guideGradientCss = settings.gradientDirection === "light-to-dark" ? `linear-gradient(180deg, ${softColor} 0%, ${strongColor} 100%)` : `linear-gradient(180deg, ${strongColor} 0%, ${softColor} 100%)`;
      }
      folderStyleMap.set(folder.path, {
        bgCss: tone.bgCss,
        fgCss: tone.fgCss,
        accentCss: tone.accentCss,
        guideCss: rgbaString(hexToRgb(tone.accentCss), guideAlpha),
        guideGradientCss,
        subtleBgCss: tone.subtleBgCss,
        isDarkBg: tone.isDarkBg,
        depth
      });
      childFolders.forEach((subFolder, subIdx) => {
        walkFolder(
          subFolder,
          rootIndex,
          effectiveBaseHex,
          depth + 1,
          subIdx,
          childFolders.length
        );
      });
      childFiles.forEach((file, fileIdx) => {
        const noteTone = computeNoteTone({
          baseHex: effectiveBaseHex,
          rootIndex,
          noteIndex: fileIdx,
          noteCount: childFiles.length,
          direction: settings.gradientDirection,
          intensity: settings.gradientIntensity,
          opacity: settings.folderOpacity,
          guideOpacity: effectiveGuideOpacity,
          isDarkTheme,
          forceWhiteText: settings.forceWhiteText
        });
        fileStyleMap.set(file.path, {
          bgCss: noteTone.bgCss,
          fgCss: noteTone.fgCss,
          accentCss: noteTone.accentCss,
          guideCss: noteTone.guideCss,
          hoverBgCss: noteTone.hoverBgCss,
          subtleGradCss: noteTone.subtleBgCss,
          isDarkBg: noteTone.isDarkBg,
          depth: depth + 1
        });
      });
    };
    topFolders.forEach((folder, idx) => {
      const topHex = pickPaletteColorForSibling(
        paletteColors,
        idx,
        topFolders.length,
        folder.path,
        settings.colorAssignmentMode,
        settings.spreadFullRainbow
      );
      walkFolder(folder, idx, topHex, 0, idx, topFolders.length);
    });
    const rootFiles = sortedRootItems.filter((item) => item instanceof import_obsidian.TFile);
    const neutralRgb = hexToRgb("#8892A0");
    rootFiles.forEach((file) => {
      fileStyleMap.set(file.path, {
        bgCss: "transparent",
        fgCss: "var(--nav-item-color)",
        accentCss: "#8892A0",
        guideCss: rgbaString(neutralRgb, settings.guideLineOpacity * 0.6),
        hoverBgCss: rgbaString(neutralRgb, isDarkTheme ? 0.14 : 0.08),
        subtleGradCss: "transparent",
        isDarkBg: isDarkTheme,
        depth: 0
      });
    });
    const { activeFilePath, openFilePaths, activeAncestorPaths } = this.getActiveWindowFileInfo();
    const containers = this.getFileExplorerContainers();
    for (const container of containers) {
      const folderTitles = container.querySelectorAll(".nav-folder-title[data-path]");
      folderTitles.forEach((titleEl) => {
        const folderPath = titleEl.getAttribute("data-path");
        if (!folderPath) return;
        const style = folderStyleMap.get(folderPath);
        const folderWrapper = titleEl.closest(".nav-folder, .tree-item");
        const containsActive = settings.highlightActiveNote && settings.highlightActiveAncestors && activeAncestorPaths.has(folderPath);
        if (containsActive) {
          titleEl.setAttribute("data-scs-contains-active", "true");
          if (folderWrapper) folderWrapper.setAttribute("data-scs-contains-active", "true");
        } else {
          titleEl.removeAttribute("data-scs-contains-active");
          if (folderWrapper) folderWrapper.removeAttribute("data-scs-contains-active");
        }
        if (!style) {
          titleEl.removeAttribute("data-scs-colored");
          if (folderWrapper) folderWrapper.removeAttribute("data-scs-depth");
          return;
        }
        titleEl.setAttribute("data-scs-colored", "true");
        titleEl.setAttribute("data-scs-dark-bg", style.isDarkBg ? "true" : "false");
        titleEl.setAttribute("data-scs-depth", String(style.depth));
        titleEl.style.setProperty("--scs-bg", style.bgCss);
        titleEl.style.setProperty("--scs-fg", style.fgCss);
        titleEl.style.setProperty("--scs-accent", style.accentCss);
        if (folderWrapper) {
          folderWrapper.setAttribute("data-scs-depth", String(style.depth));
          folderWrapper.setAttribute("data-scs-dark-bg", style.isDarkBg ? "true" : "false");
          folderWrapper.style.setProperty("--scs-guide", style.guideCss);
          folderWrapper.style.setProperty("--scs-guide-gradient", style.guideGradientCss);
          folderWrapper.style.setProperty("--scs-accent", style.accentCss);
          folderWrapper.style.setProperty("--scs-block-bg", style.bgCss);
          folderWrapper.style.setProperty("--scs-block-fg", style.fgCss);
          folderWrapper.style.setProperty("--nav-indentation-guide-color", style.guideCss);
        }
      });
      const fileTitles = container.querySelectorAll(".nav-file-title[data-path]");
      fileTitles.forEach((fileEl) => {
        const filePath = fileEl.getAttribute("data-path");
        if (!filePath) return;
        const isActive = settings.highlightActiveNote && activeFilePath !== null && filePath === activeFilePath;
        const isOtherOpen = settings.highlightActiveNote && !isActive && openFilePaths.has(filePath);
        if (isActive) {
          fileEl.setAttribute("data-scs-active", "true");
        } else {
          fileEl.removeAttribute("data-scs-active");
        }
        if (isOtherOpen) {
          fileEl.setAttribute("data-scs-open", "true");
        } else {
          fileEl.removeAttribute("data-scs-open");
        }
        const style = fileStyleMap.get(filePath);
        if (!style) {
          fileEl.removeAttribute("data-scs-file");
          return;
        }
        fileEl.setAttribute("data-scs-file", "true");
        fileEl.setAttribute("data-scs-depth", String(style.depth));
        fileEl.setAttribute("data-scs-dark-bg", style.isDarkBg ? "true" : "false");
        fileEl.style.setProperty("--scs-file-bg", style.bgCss);
        fileEl.style.setProperty("--scs-file-fg", style.fgCss);
        fileEl.style.setProperty("--scs-accent", style.accentCss);
        fileEl.style.setProperty("--scs-guide", style.guideCss);
        fileEl.style.setProperty("--scs-file-hover", style.hoverBgCss);
        fileEl.style.setProperty("--scs-file-grad", style.subtleGradCss);
      });
    }
  }
  /**
   * 采集当前激活窗口正在打开的笔记路径、其他已打开分屏标签页路径，以及所有祖先文件夹路径
   */
  getActiveWindowFileInfo() {
    const activeFile = this.app.workspace.getActiveFile();
    const activeFilePath = activeFile?.path ?? null;
    const openFilePaths = /* @__PURE__ */ new Set();
    this.app.workspace.iterateAllLeaves((leaf) => {
      const viewFile = leaf.view?.file;
      if (viewFile?.path) {
        openFilePaths.add(viewFile.path);
      }
    });
    const activeAncestorPaths = /* @__PURE__ */ new Set();
    if (activeFile?.parent) {
      let cur = activeFile.parent;
      while (cur && cur.path) {
        activeAncestorPaths.add(cur.path);
        cur = cur.parent;
      }
    }
    return { activeFilePath, openFilePaths, activeAncestorPaths };
  }
  applyActiveHighlightOnly() {
    const settings = this.getSettings();
    const { activeFilePath, openFilePaths, activeAncestorPaths } = this.getActiveWindowFileInfo();
    const containers = this.getFileExplorerContainers();
    for (const container of containers) {
      container.querySelectorAll(".nav-folder-title[data-path]").forEach((titleEl) => {
        const folderPath = titleEl.getAttribute("data-path");
        const folderWrapper = titleEl.closest(".nav-folder, .tree-item");
        const contains = Boolean(folderPath) && settings.highlightActiveAncestors && activeAncestorPaths.has(folderPath);
        if (contains) {
          titleEl.setAttribute("data-scs-contains-active", "true");
          if (folderWrapper) folderWrapper.setAttribute("data-scs-contains-active", "true");
        } else {
          titleEl.removeAttribute("data-scs-contains-active");
          if (folderWrapper) folderWrapper.removeAttribute("data-scs-contains-active");
        }
      });
      container.querySelectorAll(".nav-file-title[data-path]").forEach((fileEl) => {
        const filePath = fileEl.getAttribute("data-path");
        const isActive = Boolean(filePath) && filePath === activeFilePath;
        const isOtherOpen = Boolean(filePath) && !isActive && openFilePaths.has(filePath);
        if (isActive) fileEl.setAttribute("data-scs-active", "true");
        else fileEl.removeAttribute("data-scs-active");
        if (isOtherOpen) fileEl.setAttribute("data-scs-open", "true");
        else fileEl.removeAttribute("data-scs-open");
      });
    }
  }
  getFileExplorerContainers() {
    const leaves = this.app.workspace.getLeavesOfType("file-explorer");
    const result = [];
    for (const leaf of leaves) {
      const view = leaf.view;
      const filesContainer = view?.containerEl?.querySelector(".nav-files-container");
      if (filesContainer) {
        result.push(filesContainer);
      }
    }
    return result;
  }
  clearItemAttributes() {
    const containers = this.getFileExplorerContainers();
    for (const container of containers) {
      container.querySelectorAll("[data-scs-colored]").forEach((el) => {
        el.removeAttribute("data-scs-colored");
        el.removeAttribute("data-scs-dark-bg");
        el.removeAttribute("data-scs-depth");
        el.style.removeProperty("--scs-bg");
        el.style.removeProperty("--scs-fg");
        el.style.removeProperty("--scs-accent");
      });
      container.querySelectorAll("[data-scs-depth]").forEach((el) => {
        el.removeAttribute("data-scs-depth");
        el.removeAttribute("data-scs-dark-bg");
        el.style.removeProperty("--scs-guide");
        el.style.removeProperty("--scs-guide-gradient");
        el.style.removeProperty("--scs-accent");
        el.style.removeProperty("--scs-block-bg");
        el.style.removeProperty("--scs-block-fg");
        el.style.removeProperty("--nav-indentation-guide-color");
      });
      container.querySelectorAll("[data-scs-file]").forEach((el) => {
        el.removeAttribute("data-scs-file");
        el.removeAttribute("data-scs-depth");
        el.removeAttribute("data-scs-dark-bg");
        el.style.removeProperty("--scs-file-bg");
        el.style.removeProperty("--scs-file-fg");
        el.style.removeProperty("--scs-accent");
        el.style.removeProperty("--scs-guide");
        el.style.removeProperty("--scs-file-hover");
        el.style.removeProperty("--scs-file-grad");
      });
      container.querySelectorAll("[data-scs-active], [data-scs-open], [data-scs-contains-active]").forEach((el) => {
        el.removeAttribute("data-scs-active");
        el.removeAttribute("data-scs-open");
        el.removeAttribute("data-scs-contains-active");
      });
      container.querySelectorAll("svg.scs-flow-svg").forEach((svg) => {
        svg.remove();
      });
    }
  }
  clearAllStyles() {
    const body = document.body;
    body.removeClass("scs-enabled");
    body.removeClass("scs-guides-on");
    body.removeClass("scs-guides-taper");
    body.removeClass("scs-white-text");
    body.removeClass("scs-active-highlight");
    body.removeClass("scs-active-pulse");
    body.removeClass("scs-active-ancestors");
    body.removeAttribute("data-scs-note-style");
    body.removeAttribute("data-scs-guide-style");
    body.removeAttribute("data-scs-active-style");
    body.removeAttribute("data-scs-flow-style");
    body.style.removeProperty("--scs-flow-conic");
    body.style.removeProperty("--scs-flow-linear");
    body.style.removeProperty("--scs-flow-glow");
    body.style.removeProperty("--scs-flow-spin-duration");
    body.style.removeProperty("--scs-flow-sweep-duration");
    body.style.removeProperty("--scs-flow-border");
    body.style.removeProperty("--scs-folder-radius");
    body.style.removeProperty("--scs-folder-gap");
    body.style.removeProperty("--scs-guide-width");
    body.style.removeProperty("--scs-guide-style");
    this.clearItemAttributes();
  }
};

// src/settings.ts
var import_obsidian2 = require("obsidian");
var FolderColorPickerModal = class extends import_obsidian2.Modal {
  constructor(app, folderPath, currentColor, presetColors, onPick) {
    super(app);
    this.folderPath = folderPath;
    this.currentColor = currentColor;
    this.presetColors = presetColors;
    this.onPick = onPick;
  }
  onOpen() {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("scs-color-modal");
    contentEl.createEl("h3", { text: "\u8BBE\u7F6E\u6587\u4EF6\u5939\u4E13\u5C5E\u989C\u8272" });
    contentEl.createEl("p", {
      text: `\u76EE\u6807\u8DEF\u5F84\uFF1A${this.folderPath}`,
      cls: "scs-modal-subtitle"
    });
    const swatchWrap = contentEl.createDiv({ cls: "scs-modal-swatches" });
    for (const color of this.presetColors) {
      const btn = swatchWrap.createEl("button", { cls: "scs-swatch-btn" });
      btn.style.backgroundColor = color;
      btn.title = color;
      if (color.toLowerCase() === this.currentColor.toLowerCase()) {
        btn.addClass("is-selected");
      }
      btn.addEventListener("click", async () => {
        await this.onPick(color);
        this.close();
      });
    }
    let chosenHex = this.currentColor || "#7C8A97";
    const customRow = contentEl.createDiv({ cls: "scs-modal-custom-row" });
    const colorInput = customRow.createEl("input", {
      type: "color",
      value: chosenHex,
      cls: "scs-color-input"
    });
    const textInput = customRow.createEl("input", {
      type: "text",
      value: chosenHex,
      cls: "scs-hex-input"
    });
    colorInput.addEventListener("input", () => {
      chosenHex = colorInput.value;
      textInput.value = chosenHex;
    });
    textInput.addEventListener("input", () => {
      if (/^#[0-9a-fA-F]{6}$/.test(textInput.value.trim())) {
        chosenHex = textInput.value.trim();
        colorInput.value = chosenHex;
      }
    });
    const footer = contentEl.createDiv({ cls: "scs-modal-footer" });
    const resetBtn = footer.createEl("button", { text: "\u6062\u590D\u9ED8\u8BA4\u8DDF\u968F\u914D\u8272" });
    resetBtn.addEventListener("click", async () => {
      await this.onPick(null);
      this.close();
    });
    const applyBtn = footer.createEl("button", {
      text: "\u5E94\u7528\u989C\u8272",
      cls: "mod-cta"
    });
    applyBtn.addEventListener("click", async () => {
      await this.onPick(chosenHex);
      this.close();
    });
  }
  onClose() {
    this.contentEl.empty();
  }
};
var SidebarColorSortSettingTab = class extends import_obsidian2.PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }
  display() {
    const { containerEl } = this;
    containerEl.empty();
    containerEl.addClass("scs-settings");
    containerEl.createEl("h2", { text: "Sidebar Color & Sort \xB7 \u5DE6\u4FA7\u680F\u914D\u8272\u4E0E\u62D6\u62FD\u6392\u5E8F" });
    containerEl.createEl("h3", { text: "\u4E00\u3001\u914D\u8272\u65B9\u6848\u4E0E\u5E8F\u53F7\u6E10\u53D8" });
    new import_obsidian2.Setting(containerEl).setName("\u542F\u7528\u5DE6\u4FA7\u680F\u591A\u5F69\u7740\u8272").setDesc("\u5F00\u542F\u540E\uFF0C\u6587\u4EF6\u5939\u5448\u73B0\u5706\u89D2\u5F69\u8272\u5206\u5C42\u5361\u7247\uFF0C\u5E76\u533A\u5206\u7B14\u8BB0\u4E0E\u6587\u4EF6\u5939\u8FB9\u754C\u3002").addToggle(
      (toggle) => toggle.setValue(this.plugin.settings.enableColors).onChange(async (val) => {
        this.plugin.settings.enableColors = val;
        await this.plugin.saveAndRefresh();
        this.display();
      })
    );
    const paletteSection = containerEl.createDiv({ cls: "scs-palette-grid" });
    const allPalettes = getAllPalettes(this.plugin.settings);
    for (const palette of allPalettes) {
      const card = paletteSection.createDiv({
        cls: `scs-palette-card ${this.plugin.settings.paletteId === palette.id ? "is-active" : ""}`
      });
      const header = card.createDiv({ cls: "scs-palette-card-header" });
      header.createEl("span", { text: palette.name, cls: "scs-palette-card-title" });
      if (this.plugin.settings.paletteId === palette.id) {
        header.createEl("span", { text: "\u5F53\u524D\u4F7F\u7528", cls: "scs-palette-badge" });
      }
      card.createDiv({ text: palette.description, cls: "scs-palette-card-desc" });
      const strip = card.createDiv({ cls: "scs-palette-strip" });
      palette.colors.slice(0, 16).forEach((hex) => {
        const dot = strip.createDiv({ cls: "scs-palette-dot" });
        dot.style.backgroundColor = hex;
      });
      card.addEventListener("click", async () => {
        this.plugin.settings.paletteId = palette.id;
        await this.plugin.saveAndRefresh();
        this.display();
      });
    }
    this.renderGradientPreview(containerEl);
    if (this.plugin.settings.paletteId === "vivid-rainbow") {
      new import_obsidian2.Setting(containerEl).setName("\u8DF3\u8FC7\u9996\u9879\u6DF1\u70AD\u9ED1").setDesc("\u9AD8\u9971\u548C\u5F69\u8679\u9ED8\u8BA4\u7B2C 1 \u4E2A\u6587\u4EF6\u5939\u4E3A\u6DF1\u70AD\u9ED1\uFF08\u53C2\u8003\u56FE 0.\u6536\u96C6\u7BB1\u98CE\u683C\uFF09\uFF0C\u5F00\u542F\u540E\u76F4\u63A5\u4ECE\u7EA2\u8272\u5F00\u59CB\u3002").addToggle(
        (toggle) => toggle.setValue(this.plugin.settings.skipLeadingDarkColor).onChange(async (val) => {
          this.plugin.settings.skipLeadingDarkColor = val;
          await this.plugin.saveAndRefresh();
          this.display();
        })
      );
    }
    if (this.plugin.settings.paletteId === "custom") {
      this.renderCustomPaletteEditor(containerEl);
    }
    new import_obsidian2.Setting(containerEl).setName("\u6587\u4EF6\u5939\u4E0B\u7B14\u8BB0\u4E0E\u5B50\u76EE\u5F55\u7684\u6E10\u53D8\u65B9\u5411").setDesc("\u6309\u5F53\u524D\u6392\u5E8F\u987A\u5E8F\u8BA9\u6587\u4EF6\u5939\u5185\u7684\u7B14\u8BB0/\u5B50\u76EE\u5F55\u9012\u53D8\u6DF1\u6D45\uFF08\u62D6\u62FD\u6539\u987A\u5E8F\u540E\u4F1A\u5373\u65F6\u91CD\u7B97\u6E10\u53D8\uFF09\u3002").addDropdown(
      (dd) => dd.addOption("dark-to-light", "\u7531\u6DF1\u5230\u6D45\uFF08\u63A8\u8350 \xB7 \u7B2C1\u6761\u6700\u6DF1\uFF0C\u5F80\u4E0B\u9010\u6761\u53D8\u6D45\uFF09").addOption("light-to-dark", "\u7531\u6D45\u5230\u6DF1\uFF08\u7B2C1\u6761\u6700\u6D45\uFF0C\u5F80\u4E0B\u9010\u6761\u52A0\u6DF1\uFF09").addOption("alternating", "\u5947\u5076\u4EA4\u66FF\uFF08\u5076\u6570\u5217\u7531\u6DF1\u5230\u6D45\u3001\u5947\u6570\u5217\u7531\u6D45\u5230\u6DF1\uFF09").addOption("by-depth", "\u6309\u5D4C\u5957\u6DF1\u5EA6\u9010\u5C42\u53D8\u6D45\uFF08\u540C\u5C42\u540C\u8272\uFF09").addOption("flat", "\u7EAF\u8272\u540C\u7CFB\uFF08\u5173\u95ED\u9636\u68AF\u6E10\u53D8\uFF09").setValue(this.plugin.settings.gradientDirection).onChange(async (val) => {
        this.plugin.settings.gradientDirection = val;
        await this.plugin.saveAndRefresh();
        this.display();
      })
    );
    new import_obsidian2.Setting(containerEl).setName("\u6E10\u53D8\u8DE8\u5EA6\u5F3A\u5EA6").setDesc(`\u6570\u503C\u8D8A\u5927\uFF0C\u7B2C\u4E00\u7BC7\u4E0E\u6700\u540E\u4E00\u7BC7\u7B14\u8BB0\u7684\u6DF1\u6D45\u5BF9\u6BD4\u8D8A\u660E\u663E\uFF08\u5F53\u524D ${Math.round(this.plugin.settings.gradientIntensity * 100)}%\uFF09\u3002`).addSlider(
      (slider) => slider.setLimits(0.3, 0.95, 0.05).setValue(this.plugin.settings.gradientIntensity).setDynamicTooltip().onChange(async (val) => {
        this.plugin.settings.gradientIntensity = val;
        await this.plugin.saveAndRefresh();
        this.refreshPreviewInPlace(containerEl);
      })
    );
    new import_obsidian2.Setting(containerEl).setName("\u7EDF\u4E00\u6587\u4EF6\u5939\u4E0E\u7B14\u8BB0\u6807\u9898\u4E3A\u7EAF\u767D\u5B57").setDesc("\u5F00\u542F\u540E\uFF0C\u6240\u6709\u5F69\u8272\u6587\u4EF6\u5939\u4E0E\u6E10\u53D8\u7B14\u8BB0\u7EDF\u4E00\u4F7F\u7528\u7EAF\u767D\u5B57\uFF08\u81EA\u52A8\u538B\u5B9E\u6D45\u7AEF\u5E95\u8272\u786E\u4FDD\u6E05\u6670\u53EF\u8BFB\uFF0C\u4E0D\u518D\u9ED1\u767D\u8DF3\u53D8\uFF09\u3002").addToggle(
      (toggle) => toggle.setValue(this.plugin.settings.forceWhiteText).onChange(async (val) => {
        this.plugin.settings.forceWhiteText = val;
        await this.plugin.saveAndRefresh();
        this.refreshPreviewInPlace(containerEl);
      })
    );
    new import_obsidian2.Setting(containerEl).setName("\u6587\u4EF6\u5939\u5F69\u8679\u5206\u8272\u8303\u56F4").setDesc("\u9ED8\u8BA4\u6BCF\u4E00\u7EA7\u6587\u4EF6\u5939\uFF08\u5305\u62EC\u9876\u5C42\u4E0E\u6240\u6709\u4E0B\u4E00\u7EA7\u5B50\u6587\u4EF6\u5939\uFF09\u5404\u81EA\u5448\u73B0\u5F69\u8679\u8272\uFF0C\u5E76\u81EA\u52A8\u907F\u5F00\u4E0E\u7236\u76EE\u5F55\u649E\u8272\uFF1B\u6587\u4EF6\u5939\u5185\u7684\u7B14\u8BB0\u7EE7\u627F\u76F4\u5C5E\u6587\u4EF6\u5939\u989C\u8272\u6E10\u53D8\u3002").addDropdown(
      (dd) => dd.addOption("every-level", "\u6BCF\u4E00\u7EA7\u6587\u4EF6\u5939\u90FD\u5206\u5F69\u8679\u8272\uFF08\u63A8\u8350 \xB7 \u542B\u6240\u6709\u4E0B\u4E00\u7EA7\u5B50\u6587\u4EF6\u5939\uFF09").addOption("level1-inherit", "\u524D\u4E24\u7EA7\u6587\u4EF6\u5939\u5206\u5F69\u8679\uFF0C\u7B2C 3 \u5C42\u53CA\u66F4\u6DF1\u4FDD\u7559\u7236\u8272").addOption("level0-inherit", "\u4EC5\u7B2C 1 \u5C42\u5206\u5F69\u8679\uFF0C\u6240\u6709\u5B50\u6587\u4EF6\u5939\u4FDD\u7559\u7236\u8272").addOption("auto-inherit", "\u667A\u80FD\u8BC6\u522B\u5927\u677F\u5757\u5206\u5F69\u8679\uFF0C\u6DF1\u5C42\u5B50\u6587\u4EF6\u5939\u4FDD\u7559\u7236\u8272").setValue(this.plugin.settings.folderRainbowScope).onChange(async (val) => {
        this.plugin.settings.folderRainbowScope = val;
        await this.plugin.saveAndRefresh();
        this.refreshPreviewInPlace(containerEl);
      })
    );
    new import_obsidian2.Setting(containerEl).setName("\u540C\u7EA7\u76EE\u5F55\u81EA\u52A8\u94FA\u6EE1\u5B8C\u6574\u5F69\u8679\u5149\u8C31").setDesc("\u5F00\u542F\u540E\uFF0C\u5373\u4F7F\u67D0\u4E00\u7EA7\u53EA\u6709 2\u20138 \u4E2A\u6587\u4EF6\u5939\uFF0C\u4E5F\u4F1A\u81EA\u52A8\u62C9\u5F00\u5B8C\u6574\u5F69\u8679\u8272\u5DEE\uFF0C\u4E0D\u4F1A\u6324\u5728\u76F8\u8FD1\u7EA2\u6A59\u8272\u3002").addToggle(
      (toggle) => toggle.setValue(this.plugin.settings.spreadFullRainbow).onChange(async (val) => {
        this.plugin.settings.spreadFullRainbow = val;
        await this.plugin.saveAndRefresh();
        this.refreshPreviewInPlace(containerEl);
      })
    );
    new import_obsidian2.Setting(containerEl).setName("\u9876\u5C42\u989C\u8272\u5206\u914D\u65B9\u5F0F").setDesc("\u201C\u6309\u6392\u5217\u987A\u5E8F\u201D\u4F1A\u8DDF\u968F\u62D6\u62FD\u987A\u5E8F\u987A\u6392\u989C\u8272\uFF1B\u201C\u6309\u540D\u79F0\u7A33\u5B9A\u7ED1\u5B9A\u201D\u5728\u79FB\u52A8\u9876\u7EA7\u76EE\u5F55\u540E\u4ECD\u4FDD\u6301\u5404\u81EA\u539F\u8272\u3002").addDropdown(
      (dd) => dd.addOption("order", "\u6309\u5F53\u524D\u6392\u5217\u987A\u5E8F\u987A\u6392\u989C\u8272\uFF08\u63A8\u8350\uFF09").addOption("hash", "\u6309\u6587\u4EF6\u5939\u8DEF\u5F84\u7A33\u5B9A\u7ED1\u5B9A\u989C\u8272").setValue(this.plugin.settings.colorAssignmentMode).onChange(async (val) => {
        this.plugin.settings.colorAssignmentMode = val;
        await this.plugin.saveAndRefresh();
      })
    );
    containerEl.createEl("h3", { text: "\u4E8C\u3001\u5C42\u7EA7\u5F15\u5BFC\u7EBF\u4E0E\u7B14\u8BB0\u8FB9\u754C" });
    new import_obsidian2.Setting(containerEl).setName("\u6587\u4EF6\u5939\u4E0B\u7B14\u8BB0\u7684\u89C6\u89C9\u6837\u5F0F").setDesc("\u51B3\u5B9A\u5C55\u5F00\u6587\u4EF6\u5939\u540E\uFF0C\u91CC\u9762\u7684\u7B14\u8BB0\u5982\u4F55\u5448\u73B0\u989C\u8272\u4E0E\u5C42\u6B21\u8FB9\u754C\u3002").addDropdown(
      (dd) => dd.addOption("card-gradient", "\u7531\u6DF1\u5230\u6D45\u5706\u89D2\u6E10\u53D8\u5361\u7247\uFF08\u63A8\u8350 \xB7 \u6BCF\u7BC7\u7B14\u8BB0\u72EC\u7ACB\u9012\u53D8\uFF09").addOption("solid-block", "\u6574\u5757\u5F69\u8679\u7CD6\u5F69\u8272\u5361\u7247\u5305\u88F9\uFF08\u56FE1\u540C\u6B3E \xB7 \u6574\u7EC4\u8FDE\u6210\u4E00\u5757\uFF09").addOption("clean-border", "\u7D20\u51C0\u5E95\u8272 + \u5DE6\u4FA7\u540C\u8272\u5FAE\u6807\uFF08\u6E05\u723D\u8FB9\u754C\uFF09").addOption("minimal", "\u6781\u7B80\u7EAF\u7D20\u767D\uFF08\u4EC5\u9760\u5F69\u8272\u5F15\u5BFC\u7EBF\u533A\u5206\uFF09").addOption("subtle-gradient", "\u6781\u6D45\u534A\u900F\u660E\u5FAE\u6E10\u53D8\uFF08\u8F7B\u91CF\u5316\u6392\u961F\u611F\uFF09").setValue(this.plugin.settings.noteStyle).onChange(async (val) => {
        this.plugin.settings.noteStyle = val;
        await this.plugin.saveAndRefresh();
        this.refreshPreviewInPlace(containerEl);
      })
    );
    new import_obsidian2.Setting(containerEl).setName("\u663E\u793A\u5F69\u8272\u5C42\u7EA7\u5F15\u5BFC\u7EBF").setDesc("\u5728\u5C55\u5F00\u7684\u6587\u4EF6\u5939\u5DE6\u4FA7\u663E\u793A\u540C\u8272\u7EB5\u5411\u5F15\u5BFC\u7EBF\uFF0C\u9F20\u6807\u60AC\u505C\u65F6\u81EA\u52A8\u9AD8\u4EAE\u6240\u5C5E\u5C42\u7EA7\u3002").addToggle(
      (toggle) => toggle.setValue(this.plugin.settings.showGuideLines).onChange(async (val) => {
        this.plugin.settings.showGuideLines = val;
        await this.plugin.saveAndRefresh();
      })
    );
    new import_obsidian2.Setting(containerEl).setName("\u5F15\u5BFC\u7EBF\u6309\u5C42\u7EA7\u7531\u7C97\u5230\u7EC6\u9012\u51CF\uFF08\u4E3B\u5E72\u7C97\u3001\u5206\u652F\u7EC6\uFF09").setDesc("\u4E00\u7EA7\u76EE\u5F55\u4E3B\u5E72\u6700\u7C97\uFF081.5\u500D\uFF09\u2192 \u4E8C\u7EA7\u4E2D\u7B49\uFF081\u500D\uFF09\u2192 \u4E09\u7EA7\u504F\u7EC6\uFF080.7\u500D\uFF09\u2192 \u66F4\u6DF1\u5C42\u6700\u7EC6\uFF081px\uFF09\uFF0C\u540C\u65F6\u900F\u660E\u5EA6\u9010\u5C42\u67D4\u548C\u3002").addToggle(
      (toggle) => toggle.setValue(this.plugin.settings.guideLineTaperByDepth).onChange(async (val) => {
        this.plugin.settings.guideLineTaperByDepth = val;
        await this.plugin.saveAndRefresh();
        this.refreshPreviewInPlace(containerEl);
      })
    );
    new import_obsidian2.Setting(containerEl).setName("\u5F15\u5BFC\u7EBF\u6837\u5F0F\u4E0E\u7C97\u7EC6").setDesc("\u8C03\u6574\u5C42\u7EA7\u5F15\u5BFC\u7EBF\u7684\u7EBF\u578B\uFF08\u5B9E\u7EBF/\u865A\u7EBF/\u70B9\u7EBF\uFF09\u4E0E\u50CF\u7D20\u5BBD\u5EA6\u3002").addDropdown(
      (dd) => dd.addOption("solid", "\u5B9E\u7EBF (solid)").addOption("dashed", "\u865A\u7EBF (dashed)").addOption("dotted", "\u70B9\u7EBF (dotted)").setValue(this.plugin.settings.guideLineStyle).onChange(async (val) => {
        this.plugin.settings.guideLineStyle = val;
        await this.plugin.saveAndRefresh();
      })
    ).addSlider(
      (slider) => slider.setLimits(1, 3, 0.5).setValue(this.plugin.settings.guideLineWidth).setDynamicTooltip().onChange(async (val) => {
        this.plugin.settings.guideLineWidth = val;
        await this.plugin.saveAndRefresh();
      })
    );
    new import_obsidian2.Setting(containerEl).setName("\u5F15\u5BFC\u7EBF\u900F\u660E\u5EA6").setDesc("\u8C03\u8282\u5E73\u65F6\u72B6\u6001\u7684\u5F15\u5BFC\u7EBF\u6DF1\u6D45\uFF08\u60AC\u505C\u65F6\u4F1A\u81EA\u52A8\u52A0\u6DF1\u9AD8\u4EAE\uFF09\u3002").addSlider(
      (slider) => slider.setLimits(0.2, 0.95, 0.05).setValue(this.plugin.settings.guideLineOpacity).setDynamicTooltip().onChange(async (val) => {
        this.plugin.settings.guideLineOpacity = val;
        await this.plugin.saveAndRefresh();
      })
    );
    new import_obsidian2.Setting(containerEl).setName("\u6587\u4EF6\u5939\u5361\u7247\u5706\u89D2\u4E0E\u95F4\u8DDD").setDesc("\u5FAE\u8C03\u6BCF\u4E2A\u6587\u4EF6\u5939\u8272\u5757\u7684\u5706\u89D2\u534A\u5F84\u4E0E\u4E0A\u4E0B\u7F1D\u9699\uFF0C\u589E\u5F3A\u5361\u7247\u8FB9\u754C\u611F\u3002").addSlider(
      (slider) => slider.setLimits(0, 12, 1).setValue(this.plugin.settings.folderBorderRadius).setDynamicTooltip().onChange(async (val) => {
        this.plugin.settings.folderBorderRadius = val;
        await this.plugin.saveAndRefresh();
      })
    ).addSlider(
      (slider) => slider.setLimits(1, 8, 1).setValue(this.plugin.settings.folderGap).setDynamicTooltip().onChange(async (val) => {
        this.plugin.settings.folderGap = val;
        await this.plugin.saveAndRefresh();
      })
    );
    containerEl.createEl("h3", { text: "\u4E09\u3001\u5F53\u524D\u7A97\u53E3\u6253\u5F00\u7684\u7B14\u8BB0\u9AD8\u4EAE\u63D0\u793A" });
    new import_obsidian2.Setting(containerEl).setName("\u9AD8\u4EAE\u63D0\u793A\u5F53\u524D\u7A97\u53E3\u6253\u5F00\u7684\u7B14\u8BB0").setDesc("\u5728\u5DE6\u4FA7\u680F\u9192\u76EE\u6807\u8BB0\u4F60\u5F53\u524D\u6B63\u5728\u7F16\u8F91/\u9605\u8BFB\u7684\u7B14\u8BB0\uFF0C\u5207\u6362\u6807\u7B7E\u9875\u6216\u5206\u5C4F\u7A97\u53E3\u65F6\u5373\u65F6\u8DDF\u968F\u3002").addToggle(
      (toggle) => toggle.setValue(this.plugin.settings.highlightActiveNote).onChange(async (val) => {
        this.plugin.settings.highlightActiveNote = val;
        await this.plugin.saveAndRefresh();
        this.refreshPreviewInPlace(containerEl);
      })
    );
    new import_obsidian2.Setting(containerEl).setName("\u9AD8\u4EAE\u63D0\u793A\u5916\u89C2\u98CE\u683C").setDesc("\u6240\u6709\u98CE\u683C\u5747\u5E26\u53CC\u5C42\u767D+\u5F69\u53D1\u5149\u63CF\u8FB9\u4E0E\u5DE6\u4FA7\u4EAE\u767D\u6761\uFF0C\u53F3\u4FA7\u53EF\u6309\u559C\u597D\u5207\u6362\u63D0\u793A\u5F62\u6001\u3002").addDropdown(
      (dd) => dd.addOption("glow-badge", "\u53CC\u5C42\u53D1\u5149\u8FB9\u6846 + \u53F3\u4FA7\u300C\u5F53\u524D\u300D\u5FAE\u6807\u7B7E\uFF08\u63A8\u8350\uFF09").addOption("glow-dot", "\u53CC\u5C42\u53D1\u5149\u8FB9\u6846 + \u53F3\u4FA7\u7EAF\u767D\u53D1\u5149\u5706\u70B9\uFF08\u6781\u7B80\uFF09").addOption("bold-outline", "\u4EC5\u9192\u76EE\u53CC\u5C42\u53D1\u5149\u63CF\u8FB9 + \u52A0\u7C97").setValue(this.plugin.settings.activeNoteStyle).onChange(async (val) => {
        this.plugin.settings.activeNoteStyle = val;
        await this.plugin.saveAndRefresh();
        this.refreshPreviewInPlace(containerEl);
      })
    );
    new import_obsidian2.Setting(containerEl).setName("\u5F00\u542F\u67D4\u548C\u547C\u5438\u5FAE\u5149\u52A8\u6548").setDesc("\u8BA9\u5F53\u524D\u6253\u5F00\u7B14\u8BB0\u7684\u5916\u5708\u5149\u6655\u4EE5\u7F13\u6162\u8282\u594F\u67D4\u548C\u547C\u5438\uFF0C\u5728\u957F\u5217\u8868\u4E2D\u4E00\u773C\u9501\u5B9A\u4F4D\u7F6E\u3002").addToggle(
      (toggle) => toggle.setValue(this.plugin.settings.activeNotePulse).onChange(async (val) => {
        this.plugin.settings.activeNotePulse = val;
        await this.plugin.saveAndRefresh();
      })
    );
    new import_obsidian2.Setting(containerEl).setName("\u7236\u6587\u4EF6\u5939\u6307\u793A\u70B9\u4E0E\u5F15\u5BFC\u7EBF\u8054\u52A8\u9AD8\u4EAE").setDesc("\u5F53\u524D\u7B14\u8BB0\u6240\u5728\u7684\u7236\u7EA7\u6587\u4EF6\u5939\u53F3\u4FA7\u663E\u793A\u7EAF\u767D\u5C0F\u5706\u70B9\uFF08\u6298\u53E0\u4E5F\u80FD\u5B9A\u4F4D\uFF09\uFF0C\u4E14\u5DE6\u4FA7\u5F15\u5BFC\u7EBF\u540C\u6B65\u6EE1\u4EAE\u3002").addToggle(
      (toggle) => toggle.setValue(this.plugin.settings.highlightActiveAncestors).onChange(async (val) => {
        this.plugin.settings.highlightActiveAncestors = val;
        await this.plugin.saveAndRefresh();
      })
    );
    containerEl.createEl("h3", { text: "\u56DB\u3001\u81EA\u7531\u62D6\u62FD\u6392\u5E8F" });
    new import_obsidian2.Setting(containerEl).setName("\u542F\u7528\u539F\u751F\u5DE6\u4FA7\u680F\u62D6\u62FD\u6392\u5E8F").setDesc("\u62D6\u5230\u76EE\u6807\u9879\u4E0A\u534A/\u4E0B\u534A\u533A\u8C03\u6574\u987A\u5E8F\uFF08\u663E\u793A\u6A2A\u7EBF\uFF09\uFF0C\u62D6\u5230\u6587\u4EF6\u5939\u6B63\u4E2D\u79FB\u5165\u8BE5\u6587\u4EF6\u5939\uFF1B\u540C\u65F6\u652F\u6301\u53F3\u952E\u4E0A\u79FB/\u4E0B\u79FB\u3002").addToggle(
      (toggle) => toggle.setValue(this.plugin.settings.enableCustomSort).onChange(async (val) => {
        this.plugin.settings.enableCustomSort = val;
        await this.plugin.saveAndRefresh(true);
      })
    );
    new import_obsidian2.Setting(containerEl).setName("\u5141\u8BB8\u6587\u4EF6\u5939\u4E0E\u7B14\u8BB0\u81EA\u7531\u6DF7\u6392").setDesc("\u5173\u95ED\u65F6\u4FDD\u6301\u201C\u6587\u4EF6\u5939\u5728\u4E0A\u3001\u7B14\u8BB0\u5728\u4E0B\u201D\u7684\u6E05\u6670\u5206\u7EC4\uFF1B\u5F00\u542F\u540E\u53EF\u5C06\u4EFB\u610F\u7B14\u8BB0\u62D6\u5230\u6587\u4EF6\u5939\u4E4B\u95F4\u3002").addToggle(
      (toggle) => toggle.setValue(this.plugin.settings.allowMixFoldersAndFiles).onChange(async (val) => {
        this.plugin.settings.allowMixFoldersAndFiles = val;
        await this.plugin.saveAndRefresh(true);
      })
    );
    new import_obsidian2.Setting(containerEl).setName("\u91CD\u7F6E\u6240\u6709\u81EA\u5B9A\u4E49\u6392\u5E8F").setDesc("\u6E05\u7A7A\u5168\u90E8\u76EE\u5F55\u7684\u624B\u52A8\u6392\u5E8F\u8BB0\u5F55\uFF0C\u6062\u590D Obsidian \u9ED8\u8BA4\u6392\u5E8F\uFF08\u4E0D\u4F1A\u5220\u9664\u4EFB\u4F55\u7B14\u8BB0\uFF09\u3002").addButton(
      (btn) => btn.setButtonText("\u6E05\u7A7A\u5168\u90E8\u6392\u5E8F").setWarning().onClick(async () => {
        await this.plugin.sorter.resetFolderOrder();
        new import_obsidian2.Notice("\u5DF2\u91CD\u7F6E\u5168\u90E8\u81EA\u5B9A\u4E49\u6392\u5E8F");
      })
    );
    const overrideCount = Object.keys(this.plugin.settings.folderColorOverrides).length;
    if (overrideCount > 0) {
      new import_obsidian2.Setting(containerEl).setName(`\u6E05\u9664\u5355\u6587\u4EF6\u5939\u81EA\u5B9A\u4E49\u989C\u8272\uFF08\u5F53\u524D ${overrideCount} \u9879\uFF09`).setDesc("\u53D6\u6D88\u6240\u6709\u53F3\u952E\u5355\u72EC\u6307\u5B9A\u7684\u6587\u4EF6\u5939\u989C\u8272\uFF0C\u5168\u90E8\u56DE\u5F52\u5F53\u524D\u914D\u8272\u65B9\u6848\u3002").addButton(
        (btn) => btn.setButtonText("\u5168\u90E8\u6062\u590D\u9ED8\u8BA4").onClick(async () => {
          this.plugin.settings.folderColorOverrides = {};
          await this.plugin.saveAndRefresh();
          this.display();
          new import_obsidian2.Notice("\u5DF2\u6E05\u9664\u6240\u6709\u5355\u72EC\u6307\u5B9A\u7684\u6587\u4EF6\u5939\u989C\u8272");
        })
      );
    }
    containerEl.createEl("h3", { text: "\u4E94\u3001\u5916\u90E8\u8C03\u7528\u4E0E\u914D\u7F6E\u7BA1\u7406" });
    const apiBox = containerEl.createDiv({ cls: "scs-api-info" });
    apiBox.createEl("div", {
      text: "\u5F00\u653E\u8C03\u7528\u63A5\u53E3\u5DF2\u6302\u8F7D\u81F3 window.sidebarColorSort\uFF08\u652F\u6301 DataviewJS\u3001Templater \u6216\u63A7\u5236\u53F0\u76F4\u63A5\u8C03\u7528\uFF09\uFF1A",
      cls: "scs-api-title"
    });
    apiBox.createEl("code", {
      text: 'window.sidebarColorSort.setPalette("morandi")\nwindow.sidebarColorSort.setFolderColor("01-\u771F\u9898\u4E0E\u8003\u60C5", "#C48A8A")\nwindow.sidebarColorSort.setFolderOrder("", ["02-\u6559\u5B66\u6846\u67B6", "01-\u771F\u9898\u4E0E\u8003\u60C5"])\nwindow.sidebarColorSort.moveItem("a.md", "b.md", "before")',
      cls: "scs-api-code"
    });
    new import_obsidian2.Setting(containerEl).setName("\u590D\u5236\u5F53\u524D\u5B8C\u6574\u914D\u7F6E JSON").setDesc("\u53EF\u7528\u4E8E\u5907\u4EFD\u914D\u8272\u4E0E\u6392\u5E8F\u8868\uFF0C\u6216\u76F4\u63A5\u53D1\u7ED9\u6211\u8FDB\u884C\u6279\u91CF\u4FEE\u6539\u3002").addButton(
      (btn) => btn.setButtonText("\u590D\u5236 JSON").onClick(async () => {
        await navigator.clipboard.writeText(
          JSON.stringify(this.plugin.settings, null, 2)
        );
        new import_obsidian2.Notice("\u914D\u7F6E JSON \u5DF2\u590D\u5236\u5230\u526A\u8D34\u677F");
      })
    );
  }
  refreshPreviewInPlace(containerEl) {
    const existing = containerEl.querySelector(".scs-preview-box");
    if (!existing) return;
    const temp = document.createElement("div");
    this.renderGradientPreview(temp);
    const nextBox = temp.firstElementChild;
    if (nextBox) {
      existing.replaceWith(nextBox);
    }
  }
  renderGradientPreview(containerEl) {
    const isDark = document.body.classList.contains("theme-dark");
    const activeColors = getActivePaletteColors(this.plugin.settings);
    const parentHex = activeColors[0] ?? "#D92B48";
    const subFoldersUseRainbow = this.plugin.settings.folderRainbowScope === "every-level" || this.plugin.settings.folderRainbowScope === "level1-inherit" || this.plugin.settings.folderRainbowScope === "auto-inherit";
    const box = containerEl.createDiv({ cls: "scs-preview-box" });
    box.createDiv({
      text: subFoldersUseRainbow ? "\u5B9E\u65F6\u9884\u89C8\uFF1A\u9876\u5C42\u6587\u4EF6\u5939 + \u4E0B\u4E00\u7EA7\u5B50\u6587\u4EF6\u5939\u5F69\u8679\u5206\u8272 + \u7B14\u8BB0\u987A\u5E8F\u6E10\u53D8" : "\u5B9E\u65F6\u9884\u89C8\uFF1A\u9876\u5C42\u5F69\u8679\u6587\u4EF6\u5939 + \u5B50\u6587\u4EF6\u5939\u7EE7\u627F\u7236\u8272 + \u7B14\u8BB0\u987A\u5E8F\u6E10\u53D8",
      cls: "scs-preview-label"
    });
    const parentTone = computeFolderTone({
      baseHex: parentHex,
      rootIndex: 0,
      depth: 0,
      siblingIndex: 0,
      siblingCount: 1,
      direction: "flat",
      intensity: this.plugin.settings.gradientIntensity,
      opacity: this.plugin.settings.folderOpacity,
      guideOpacity: this.plugin.settings.guideLineOpacity,
      isDarkTheme: isDark,
      forceWhiteText: this.plugin.settings.forceWhiteText
    });
    const wrapper = box.createDiv();
    if (this.plugin.settings.noteStyle === "solid-block") {
      wrapper.style.backgroundColor = parentTone.bgCss;
      wrapper.style.borderRadius = `${this.plugin.settings.folderBorderRadius + 2}px`;
      wrapper.style.padding = "4px 6px 6px";
    }
    const parentEl = wrapper.createDiv({ cls: "scs-preview-row is-parent" });
    parentEl.textContent = "\u25BE 01. \u4E3B\u677F\u5757\uFF08\u9876\u5C42\u6587\u4EF6\u5939\uFF09";
    parentEl.style.backgroundColor = this.plugin.settings.noteStyle === "solid-block" ? "transparent" : parentTone.bgCss;
    parentEl.style.color = parentTone.fgCss;
    parentEl.style.borderRadius = `${this.plugin.settings.folderBorderRadius}px`;
    const childrenWrap = wrapper.createDiv({ cls: "scs-preview-children" });
    const guideColor = this.plugin.settings.noteStyle === "solid-block" ? "rgba(255,255,255,0.45)" : parentTone.guideCss;
    childrenWrap.style.borderLeft = `${this.plugin.settings.guideLineWidth}px ${this.plugin.settings.guideLineStyle} ${guideColor}`;
    const subFolderLabels = [
      "\u25B8 1.1 \u4E0B\u4E00\u7EA7\u5B50\u6587\u4EF6\u5939 A",
      "\u25B8 1.2 \u4E0B\u4E00\u7EA7\u5B50\u6587\u4EF6\u5939 B",
      "\u25BE 1.3 \u4E0B\u4E00\u7EA7\u5B50\u6587\u4EF6\u5939 C"
    ];
    let expandedSubHex = parentHex;
    subFolderLabels.forEach((label, idx) => {
      const subHex = subFoldersUseRainbow ? pickPaletteColorForSibling(
        activeColors,
        idx,
        subFolderLabels.length,
        `preview/sub-${idx}`,
        this.plugin.settings.colorAssignmentMode,
        this.plugin.settings.spreadFullRainbow,
        parentHex
      ) : parentHex;
      if (idx === subFolderLabels.length - 1) {
        expandedSubHex = subHex;
      }
      const subTone = computeFolderTone({
        baseHex: subHex,
        rootIndex: 0,
        depth: 0,
        siblingIndex: idx,
        siblingCount: subFolderLabels.length,
        direction: "flat",
        intensity: this.plugin.settings.gradientIntensity,
        opacity: this.plugin.settings.folderOpacity,
        guideOpacity: this.plugin.settings.guideLineOpacity,
        isDarkTheme: isDark,
        forceWhiteText: this.plugin.settings.forceWhiteText
      });
      const subRow = childrenWrap.createDiv({ cls: "scs-preview-row" });
      subRow.textContent = label;
      subRow.style.backgroundColor = subTone.bgCss;
      subRow.style.color = subTone.fgCss;
      subRow.style.borderRadius = `${this.plugin.settings.folderBorderRadius}px`;
    });
    const subNotesWrap = childrenWrap.createDiv({ cls: "scs-preview-children" });
    const subParentTone = computeFolderTone({
      baseHex: expandedSubHex,
      rootIndex: 0,
      depth: 0,
      siblingIndex: 0,
      siblingCount: 1,
      direction: "flat",
      intensity: this.plugin.settings.gradientIntensity,
      opacity: this.plugin.settings.folderOpacity,
      guideOpacity: this.plugin.settings.guideLineOpacity,
      isDarkTheme: isDark,
      forceWhiteText: this.plugin.settings.forceWhiteText
    });
    subNotesWrap.style.borderLeft = `${Math.max(1, this.plugin.settings.guideLineWidth * 0.8)}px ${this.plugin.settings.guideLineStyle} ${this.plugin.settings.noteStyle === "solid-block" ? "rgba(255,255,255,0.4)" : subParentTone.guideCss}`;
    const noteLabels = [
      "1.3.1 \u65E5\u8BB0\uFF08\u7B2C1\u7BC7\xB7\u6700\u6DF1\uFF09",
      "1.3.2 \u5468\u8BB0\uFF08\u7B2C2\u7BC7\xB7\u5F53\u524D\u6253\u5F00\uFF09",
      "1.3.3 \u6708\u8BB0\uFF08\u7B2C3\u7BC7\xB7\u6700\u6D45\uFF09"
    ];
    noteLabels.forEach((label, idx) => {
      const noteTone = computeNoteTone({
        baseHex: expandedSubHex,
        rootIndex: 0,
        noteIndex: idx,
        noteCount: noteLabels.length,
        direction: this.plugin.settings.gradientDirection,
        intensity: this.plugin.settings.gradientIntensity,
        opacity: this.plugin.settings.folderOpacity,
        guideOpacity: this.plugin.settings.guideLineOpacity,
        isDarkTheme: isDark,
        forceWhiteText: this.plugin.settings.forceWhiteText
      });
      const noteRow = subNotesWrap.createDiv({ cls: "scs-preview-note" });
      noteRow.style.borderRadius = `${Math.max(2, this.plugin.settings.folderBorderRadius - 1)}px`;
      const isPreviewActive = this.plugin.settings.highlightActiveNote && idx === 1;
      if (isPreviewActive) {
        noteRow.style.display = "flex";
        noteRow.style.alignItems = "center";
        noteRow.style.justifyContent = "space-between";
        noteRow.style.borderLeft = "4px solid #ffffff";
        noteRow.style.boxShadow = `0 0 0 2px #ffffff, 0 0 0 4px ${noteTone.accentCss}`;
        noteRow.style.fontWeight = "700";
        noteRow.createSpan({ text: label });
        if (this.plugin.settings.activeNoteStyle === "glow-badge") {
          const badge = noteRow.createSpan({ text: "\u5F53\u524D" });
          badge.style.fontSize = "10.5px";
          badge.style.fontWeight = "700";
          badge.style.padding = "2px 6px";
          badge.style.borderRadius = "999px";
          badge.style.backgroundColor = "rgba(255,255,255,0.95)";
          badge.style.color = noteTone.accentCss;
        } else if (this.plugin.settings.activeNoteStyle === "glow-dot") {
          const dot = noteRow.createSpan();
          dot.style.width = "8px";
          dot.style.height = "8px";
          dot.style.borderRadius = "50%";
          dot.style.backgroundColor = "#ffffff";
          dot.style.boxShadow = "0 0 0 3px rgba(255,255,255,0.35)";
        }
      } else {
        noteRow.textContent = label;
      }
      if (this.plugin.settings.noteStyle === "card-gradient") {
        noteRow.style.backgroundColor = noteTone.bgCss;
        noteRow.style.color = noteTone.fgCss;
        if (!isPreviewActive) noteRow.style.fontWeight = "500";
      } else if (this.plugin.settings.noteStyle === "solid-block") {
        noteRow.style.color = parentTone.fgCss;
      } else if (this.plugin.settings.noteStyle === "clean-border") {
        if (!isPreviewActive) {
          noteRow.style.borderLeft = `3px solid ${noteTone.accentCss}`;
        } else {
          noteRow.style.backgroundColor = noteTone.accentCss;
          noteRow.style.color = "#ffffff";
        }
      } else if (this.plugin.settings.noteStyle === "subtle-gradient") {
        noteRow.style.backgroundColor = noteTone.subtleBgCss;
        if (!isPreviewActive) noteRow.style.borderLeft = `2px solid ${noteTone.guideCss}`;
      } else if (isPreviewActive) {
        noteRow.style.backgroundColor = noteTone.accentCss;
        noteRow.style.color = "#ffffff";
      }
    });
  }
  renderCustomPaletteEditor(containerEl) {
    const wrap = containerEl.createDiv({ cls: "scs-custom-palette-editor" });
    wrap.createDiv({
      text: "\u81EA\u5B9A\u4E49\u914D\u8272\u69FD\uFF08\u70B9\u51FB\u8272\u5757\u5373\u53EF\u6539\u8272\uFF0C\u9876\u5C42\u6587\u4EF6\u5939\u6309\u6B64\u987A\u5E8F\u5FAA\u73AF\u53D6\u8272\uFF09\uFF1A",
      cls: "scs-custom-palette-title"
    });
    const row = wrap.createDiv({ cls: "scs-custom-palette-row" });
    this.plugin.settings.customPaletteColors.forEach((hex, idx) => {
      const slot = row.createDiv({ cls: "scs-custom-slot" });
      const picker = slot.createEl("input", {
        type: "color",
        value: hex,
        cls: "scs-slot-picker"
      });
      picker.addEventListener("change", async () => {
        this.plugin.settings.customPaletteColors[idx] = picker.value;
        await this.plugin.saveAndRefresh();
        this.display();
      });
      if (this.plugin.settings.customPaletteColors.length > 2) {
        const delBtn = slot.createEl("button", {
          text: "\xD7",
          cls: "scs-slot-del"
        });
        delBtn.title = "\u5220\u9664\u6B64\u8272\u69FD";
        delBtn.addEventListener("click", async () => {
          this.plugin.settings.customPaletteColors.splice(idx, 1);
          await this.plugin.saveAndRefresh();
          this.display();
        });
      }
    });
    const addBtn = row.createEl("button", {
      text: "+ \u65B0\u589E\u989C\u8272",
      cls: "scs-slot-add"
    });
    addBtn.addEventListener("click", async () => {
      this.plugin.settings.customPaletteColors.push("#6B8EC9");
      await this.plugin.saveAndRefresh();
      this.display();
    });
  }
};

// src/sorter.ts
var import_obsidian3 = require("obsidian");
function normalizeFolderPath(folderPath) {
  if (!folderPath || folderPath === "/") return "";
  return folderPath.replace(/^\/+|\/+$/g, "");
}
function splitParentAndName(fullPath) {
  const clean = fullPath.replace(/^\/+|\/+$/g, "");
  const lastSlash = clean.lastIndexOf("/");
  if (lastSlash === -1) {
    return { parent: "", name: clean };
  }
  return {
    parent: clean.slice(0, lastSlash),
    name: clean.slice(lastSlash + 1)
  };
}
function isDescendantPath(ancestorPath, candidatePath) {
  const a = normalizeFolderPath(ancestorPath);
  const c = normalizeFolderPath(candidatePath);
  if (!a) return c.length > 0;
  return c === a || c.startsWith(`${a}/`);
}
var SidebarSorter = class {
  constructor(app, getSettings, saveSettings, onChanged) {
    this.patchedProto = null;
    this.origGetSortedFolderItems = null;
    this.boundContainers = /* @__PURE__ */ new Map();
    this.draggedPath = null;
    this.currentHoverEl = null;
    this.currentHoverPath = null;
    this.currentDropPos = null;
    this.mixHintShown = false;
    this.app = app;
    this.getSettings = getSettings;
    this.saveSettings = saveSettings;
    this.onChanged = onChanged;
  }
  start() {
    this.tryPatchExplorerPrototype();
    this.attachDragListeners();
    this.requestSortAll();
  }
  stop() {
    this.clearDragIndicator();
    this.detachDragListeners();
    this.unpatchExplorerPrototype();
    this.requestSortAll();
  }
  ensureAttached() {
    this.tryPatchExplorerPrototype();
    this.attachDragListeners();
  }
  /**
   * 尝试安全地包装 FileExplorerView 原型上的 getSortedFolderItems
   */
  tryPatchExplorerPrototype() {
    if (this.patchedProto) return true;
    const leaves = this.app.workspace.getLeavesOfType("file-explorer");
    for (const leaf of leaves) {
      const view = leaf.view;
      if (!view) continue;
      const proto = Object.getPrototypeOf(view);
      if (proto && typeof proto.getSortedFolderItems === "function") {
        this.patchedProto = proto;
        this.origGetSortedFolderItems = proto.getSortedFolderItems;
        const sorter = this;
        proto.getSortedFolderItems = function(folder) {
          const original = sorter.origGetSortedFolderItems.call(this, folder);
          return sorter.applyCustomOrderToTreeItems(folder, original);
        };
        return true;
      }
    }
    return false;
  }
  unpatchExplorerPrototype() {
    if (this.patchedProto && this.origGetSortedFolderItems) {
      this.patchedProto.getSortedFolderItems = this.origGetSortedFolderItems;
    }
    this.patchedProto = null;
    this.origGetSortedFolderItems = null;
  }
  /**
   * 返回与文件列表视图完全一致的排序后子项列表（供着色引擎与排序操作共同调用）
   */
  getSortedChildren(folder) {
    const view = this.getFirstExplorerView();
    if (view && typeof view.getSortedFolderItems === "function") {
      try {
        const items = view.getSortedFolderItems(folder);
        if (Array.isArray(items)) {
          return items.map((item) => item.file).filter(Boolean);
        }
      } catch {
      }
    }
    const baseSorted = [...folder.children].sort((a, b) => {
      const aIsFolder = a instanceof import_obsidian3.TFolder ? 0 : 1;
      const bIsFolder = b instanceof import_obsidian3.TFolder ? 0 : 1;
      if (aIsFolder !== bIsFolder) return aIsFolder - bIsFolder;
      return a.name.localeCompare(b.name, void 0, { numeric: true, sensitivity: "base" });
    });
    return this.applyCustomOrderToFiles(folder, baseSorted);
  }
  applyCustomOrderToTreeItems(folder, items) {
    const settings = this.getSettings();
    if (!settings.enableCustomSort || items.length <= 1) {
      return items;
    }
    const folderKey = normalizeFolderPath(folder.path);
    const customList = settings.customOrder[folderKey];
    if (!customList || customList.length === 0) {
      return items;
    }
    const rankMap = /* @__PURE__ */ new Map();
    customList.forEach((name, idx) => rankMap.set(name, idx));
    const indexed = items.map((item, originalIdx) => ({
      item,
      originalIdx,
      isFolder: item.file instanceof import_obsidian3.TFolder,
      rank: rankMap.has(item.file.name) ? rankMap.get(item.file.name) : Number.MAX_SAFE_INTEGER
    }));
    indexed.sort((a, b) => {
      if (!settings.allowMixFoldersAndFiles && a.isFolder !== b.isFolder) {
        return a.isFolder ? -1 : 1;
      }
      if (a.rank !== b.rank) {
        return a.rank - b.rank;
      }
      return a.originalIdx - b.originalIdx;
    });
    return indexed.map((entry) => entry.item);
  }
  applyCustomOrderToFiles(folder, files) {
    const wrapped = files.map((file) => ({ file }));
    return this.applyCustomOrderToTreeItems(folder, wrapped).map((x) => x.file);
  }
  requestSortAll() {
    const leaves = this.app.workspace.getLeavesOfType("file-explorer");
    for (const leaf of leaves) {
      const view = leaf.view;
      if (!view) continue;
      if (typeof view.requestSort === "function") {
        view.requestSort();
      } else if (typeof view.sort === "function") {
        view.sort();
      }
    }
  }
  /**
   * 编程式 / 拖拽移动某个文件或文件夹到目标项的前/后/内部
   */
  async moveItem(sourcePath, targetPath, position) {
    if (!sourcePath || !targetPath || sourcePath === targetPath) return false;
    const sourceFile = this.app.vault.getAbstractFileByPath(sourcePath);
    const targetFile = this.app.vault.getAbstractFileByPath(targetPath);
    if (!sourceFile || !targetFile) return false;
    if (sourceFile instanceof import_obsidian3.TFolder && isDescendantPath(sourceFile.path, targetFile.path)) {
      new import_obsidian3.Notice("\u4E0D\u80FD\u628A\u6587\u4EF6\u5939\u79FB\u52A8\u5230\u5B83\u81EA\u5DF1\u7684\u5B50\u76EE\u5F55\u4E2D");
      return false;
    }
    const settings = this.getSettings();
    if (position === "inside") {
      if (!(targetFile instanceof import_obsidian3.TFolder)) return false;
      const targetDirPath = normalizeFolderPath(targetFile.path);
      const sourceParentPath = normalizeFolderPath(sourceFile.parent?.path);
      if (sourceParentPath === targetDirPath) return false;
      const destPath = targetDirPath ? `${targetDirPath}/${sourceFile.name}` : sourceFile.name;
      if (this.app.vault.getAbstractFileByPath(destPath)) {
        new import_obsidian3.Notice(`\u76EE\u6807\u6587\u4EF6\u5939\u5DF2\u5B58\u5728\u540C\u540D\u9879\uFF1A${sourceFile.name}`);
        return false;
      }
      await this.app.fileManager.renameFile(sourceFile, destPath);
      if (settings.customOrder[targetDirPath]) {
        const list = settings.customOrder[targetDirPath].filter((n) => n !== sourceFile.name);
        list.push(sourceFile.name);
        settings.customOrder[targetDirPath] = list;
        await this.saveSettings();
      }
      this.requestSortAll();
      this.onChanged();
      return true;
    }
    const targetParent = targetFile.parent ?? this.app.vault.getRoot();
    const targetParentKey = normalizeFolderPath(targetParent.path);
    const sourceParentKey = normalizeFolderPath(sourceFile.parent?.path);
    let activeSource = sourceFile;
    if (sourceParentKey !== targetParentKey) {
      const destPath = targetParentKey ? `${targetParentKey}/${sourceFile.name}` : sourceFile.name;
      if (this.app.vault.getAbstractFileByPath(destPath)) {
        new import_obsidian3.Notice(`\u76EE\u6807\u6587\u4EF6\u5939\u5DF2\u5B58\u5728\u540C\u540D\u9879\uFF1A${sourceFile.name}`);
        return false;
      }
      await this.app.fileManager.renameFile(sourceFile, destPath);
      const moved = this.app.vault.getAbstractFileByPath(destPath);
      if (!moved) return false;
      activeSource = moved;
    }
    const sourceIsFolder = activeSource instanceof import_obsidian3.TFolder;
    const targetIsFolder = targetFile instanceof import_obsidian3.TFolder;
    if (!settings.allowMixFoldersAndFiles && sourceIsFolder !== targetIsFolder) {
      if (!this.mixHintShown) {
        this.mixHintShown = true;
        new import_obsidian3.Notice("\u5F53\u524D\u4E3A\u201C\u6587\u4EF6\u5939\u5728\u524D\u3001\u7B14\u8BB0\u5728\u540E\u201D\u6A21\u5F0F\uFF0C\u53EF\u5728\u63D2\u4EF6\u8BBE\u7F6E\u4E2D\u5F00\u542F\u201C\u5141\u8BB8\u6587\u4EF6\u5939\u4E0E\u7B14\u8BB0\u6DF7\u6392\u201D");
      }
    }
    const currentOrderedNames = this.getSortedChildren(targetParent).map((f) => f.name);
    const withoutSource = currentOrderedNames.filter((name) => name !== activeSource.name);
    const targetIdx = withoutSource.indexOf(targetFile.name);
    if (targetIdx === -1) {
      withoutSource.push(activeSource.name);
    } else {
      const insertIdx = position === "before" ? targetIdx : targetIdx + 1;
      withoutSource.splice(insertIdx, 0, activeSource.name);
    }
    settings.customOrder[targetParentKey] = withoutSource;
    await this.saveSettings();
    this.requestSortAll();
    this.onChanged();
    return true;
  }
  /**
   * 在当前目录内按步长移动（支持右键菜单“上移/下移/置顶/置底”）
   */
  async shiftItemInParent(file, action) {
    const parent = file.parent ?? this.app.vault.getRoot();
    const parentKey = normalizeFolderPath(parent.path);
    const settings = this.getSettings();
    const ordered = this.getSortedChildren(parent);
    const isFolder = file instanceof import_obsidian3.TFolder;
    const names = ordered.map((f) => f.name);
    const currentIdx = names.indexOf(file.name);
    if (currentIdx === -1) return false;
    const peerIndices = settings.allowMixFoldersAndFiles ? ordered.map((_, i) => i) : ordered.map((item, i) => ({ item, i })).filter((x) => x.item instanceof import_obsidian3.TFolder === isFolder).map((x) => x.i);
    const posInPeers = peerIndices.indexOf(currentIdx);
    if (posInPeers === -1) return false;
    let targetPeerPos = posInPeers;
    if (action === "up") targetPeerPos = Math.max(0, posInPeers - 1);
    if (action === "down") targetPeerPos = Math.min(peerIndices.length - 1, posInPeers + 1);
    if (action === "top") targetPeerPos = 0;
    if (action === "bottom") targetPeerPos = peerIndices.length - 1;
    if (targetPeerPos === posInPeers) return false;
    const targetIdx = peerIndices[targetPeerPos];
    const nextNames = [...names];
    const [removed] = nextNames.splice(currentIdx, 1);
    nextNames.splice(targetIdx, 0, removed);
    settings.customOrder[parentKey] = nextNames;
    await this.saveSettings();
    this.requestSortAll();
    this.onChanged();
    return true;
  }
  async setFolderOrder(parentPath, orderedNames) {
    const key = normalizeFolderPath(parentPath);
    const settings = this.getSettings();
    settings.customOrder[key] = [...orderedNames];
    await this.saveSettings();
    this.requestSortAll();
    this.onChanged();
  }
  async resetFolderOrder(parentPath) {
    const settings = this.getSettings();
    if (parentPath === void 0) {
      settings.customOrder = {};
    } else {
      delete settings.customOrder[normalizeFolderPath(parentPath)];
    }
    await this.saveSettings();
    this.requestSortAll();
    this.onChanged();
  }
  getFolderOrder(parentPath = "") {
    const key = normalizeFolderPath(parentPath);
    const folder = key ? this.app.vault.getAbstractFileByPath(key) : this.app.vault.getRoot();
    if (folder instanceof import_obsidian3.TFolder) {
      return this.getSortedChildren(folder).map((f) => f.name);
    }
    return [...this.getSettings().customOrder[key] ?? []];
  }
  /**
   * 重命名或移动文件/文件夹时，同步更新 customOrder 与 folderColorOverrides，保证顺序与配色不丢失
   */
  async handleVaultRename(file, oldPath) {
    const settings = this.getSettings();
    const oldInfo = splitParentAndName(oldPath);
    const newInfo = splitParentAndName(file.path);
    let dirty = false;
    if (oldInfo.parent === newInfo.parent) {
      const list = settings.customOrder[oldInfo.parent];
      if (list) {
        const idx = list.indexOf(oldInfo.name);
        if (idx !== -1) {
          list[idx] = newInfo.name;
          dirty = true;
        }
      }
    } else {
      const oldList = settings.customOrder[oldInfo.parent];
      if (oldList) {
        const next = oldList.filter((n) => n !== oldInfo.name);
        if (next.length !== oldList.length) {
          settings.customOrder[oldInfo.parent] = next;
          dirty = true;
        }
      }
    }
    if (file instanceof import_obsidian3.TFolder) {
      const oldPrefix = normalizeFolderPath(oldPath);
      const newPrefix = normalizeFolderPath(file.path);
      const migratedOrder = {};
      for (const [k, v] of Object.entries(settings.customOrder)) {
        if (k === oldPrefix) {
          migratedOrder[newPrefix] = v;
          dirty = true;
        } else if (oldPrefix && k.startsWith(`${oldPrefix}/`)) {
          migratedOrder[`${newPrefix}${k.slice(oldPrefix.length)}`] = v;
          dirty = true;
        } else {
          migratedOrder[k] = v;
        }
      }
      settings.customOrder = migratedOrder;
      const migratedColors = {};
      for (const [k, v] of Object.entries(settings.folderColorOverrides)) {
        if (k === oldPrefix) {
          migratedColors[newPrefix] = v;
          dirty = true;
        } else if (oldPrefix && k.startsWith(`${oldPrefix}/`)) {
          migratedColors[`${newPrefix}${k.slice(oldPrefix.length)}`] = v;
          dirty = true;
        } else {
          migratedColors[k] = v;
        }
      }
      settings.folderColorOverrides = migratedColors;
    }
    if (dirty) {
      await this.saveSettings();
      this.requestSortAll();
    }
    this.onChanged();
  }
  async handleVaultDelete(file) {
    const settings = this.getSettings();
    const { parent, name } = splitParentAndName(file.path);
    let dirty = false;
    const list = settings.customOrder[parent];
    if (list) {
      const next = list.filter((n) => n !== name);
      if (next.length !== list.length) {
        settings.customOrder[parent] = next;
        dirty = true;
      }
    }
    if (file instanceof import_obsidian3.TFolder) {
      const prefix = normalizeFolderPath(file.path);
      for (const key of Object.keys(settings.customOrder)) {
        if (key === prefix || prefix && key.startsWith(`${prefix}/`)) {
          delete settings.customOrder[key];
          dirty = true;
        }
      }
      for (const key of Object.keys(settings.folderColorOverrides)) {
        if (key === prefix || prefix && key.startsWith(`${prefix}/`)) {
          delete settings.folderColorOverrides[key];
          dirty = true;
        }
      }
    }
    if (dirty) {
      await this.saveSettings();
    }
    this.onChanged();
  }
  /**
   * 绑定原生文件列表的捕获阶段拖拽事件
   */
  attachDragListeners() {
    const containers = this.getFileExplorerContainers();
    const activeSet = new Set(containers);
    for (const [el, handlers] of this.boundContainers.entries()) {
      if (!activeSet.has(el)) {
        this.unbindContainer(el, handlers);
        this.boundContainers.delete(el);
      }
    }
    for (const container of containers) {
      if (this.boundContainers.has(container)) continue;
      const onDragStart = (e) => {
        if (!this.getSettings().enableCustomSort) return;
        const target = e.target;
        const titleEl = target?.closest(
          ".nav-file-title[data-path], .nav-folder-title[data-path]"
        );
        const path = titleEl?.getAttribute("data-path");
        if (!path) {
          this.draggedPath = null;
          return;
        }
        this.draggedPath = path;
        titleEl?.classList.add("scs-dragging");
      };
      const onDragOver = (e) => {
        if (!this.getSettings().enableCustomSort || !this.draggedPath) return;
        const target = e.target;
        const titleEl = target?.closest(
          ".nav-file-title[data-path], .nav-folder-title[data-path]"
        );
        if (!titleEl) {
          this.clearDragIndicator();
          return;
        }
        const targetPath = titleEl.getAttribute("data-path");
        if (!targetPath || targetPath === this.draggedPath) {
          this.clearDragIndicator();
          return;
        }
        const draggedAbstract = this.app.vault.getAbstractFileByPath(this.draggedPath);
        if (draggedAbstract instanceof import_obsidian3.TFolder && isDescendantPath(this.draggedPath, targetPath)) {
          this.clearDragIndicator();
          return;
        }
        const rect = titleEl.getBoundingClientRect();
        const relY = rect.height > 0 ? (e.clientY - rect.top) / rect.height : 0.5;
        const isTargetFolder = titleEl.classList.contains("nav-folder-title");
        let pos;
        if (isTargetFolder) {
          if (relY < 0.28) pos = "before";
          else if (relY > 0.72) pos = "after";
          else pos = "inside";
        } else {
          pos = relY < 0.5 ? "before" : "after";
        }
        e.preventDefault();
        if (pos === "before" || pos === "after") {
          e.stopPropagation();
        }
        if (e.dataTransfer) {
          e.dataTransfer.dropEffect = "move";
        }
        this.setDragIndicator(titleEl, targetPath, pos);
      };
      const onDragLeave = (e) => {
        if (!this.draggedPath) return;
        const related = e.relatedTarget;
        if (!related || !container.contains(related)) {
          this.clearDragIndicator();
        }
      };
      const onDrop = (e) => {
        if (!this.getSettings().enableCustomSort || !this.draggedPath) return;
        if (!this.currentHoverPath || !this.currentDropPos) return;
        const sourcePath = this.draggedPath;
        const targetPath = this.currentHoverPath;
        const dropPos = this.currentDropPos;
        e.preventDefault();
        e.stopImmediatePropagation();
        this.resetDragState();
        void this.moveItem(sourcePath, targetPath, dropPos);
      };
      const onDragEnd = () => {
        this.resetDragState();
      };
      container.addEventListener("dragstart", onDragStart, true);
      container.addEventListener("dragover", onDragOver, true);
      container.addEventListener("dragleave", onDragLeave, true);
      container.addEventListener("drop", onDrop, true);
      container.addEventListener("dragend", onDragEnd, true);
      this.boundContainers.set(container, {
        dragstart: onDragStart,
        dragover: onDragOver,
        dragleave: onDragLeave,
        drop: onDrop,
        dragend: onDragEnd
      });
    }
  }
  detachDragListeners() {
    for (const [el, handlers] of this.boundContainers.entries()) {
      this.unbindContainer(el, handlers);
    }
    this.boundContainers.clear();
  }
  unbindContainer(el, handlers) {
    el.removeEventListener("dragstart", handlers.dragstart, true);
    el.removeEventListener("dragover", handlers.dragover, true);
    el.removeEventListener("dragleave", handlers.dragleave, true);
    el.removeEventListener("drop", handlers.drop, true);
    el.removeEventListener("dragend", handlers.dragend, true);
  }
  setDragIndicator(el, targetPath, pos) {
    if (this.currentHoverEl && this.currentHoverEl !== el) {
      this.currentHoverEl.removeAttribute("data-scs-drop");
    }
    el.setAttribute("data-scs-drop", pos);
    this.currentHoverEl = el;
    this.currentHoverPath = targetPath;
    this.currentDropPos = pos;
  }
  clearDragIndicator() {
    if (this.currentHoverEl) {
      this.currentHoverEl.removeAttribute("data-scs-drop");
    }
    this.currentHoverEl = null;
    this.currentHoverPath = null;
    this.currentDropPos = null;
  }
  resetDragState() {
    this.clearDragIndicator();
    this.draggedPath = null;
    document.querySelectorAll(".scs-dragging").forEach((el) => {
      el.classList.remove("scs-dragging");
    });
  }
  getFirstExplorerView() {
    const leaves = this.app.workspace.getLeavesOfType("file-explorer");
    return leaves.length > 0 ? leaves[0].view : null;
  }
  getFileExplorerContainers() {
    const leaves = this.app.workspace.getLeavesOfType("file-explorer");
    const result = [];
    for (const leaf of leaves) {
      const view = leaf.view;
      const el = view?.containerEl?.querySelector(".nav-files-container");
      if (el) result.push(el);
    }
    return result;
  }
};

// src/types.ts
var CURRENT_CONFIG_VERSION = 2;
var DEFAULT_SETTINGS = {
  configVersion: CURRENT_CONFIG_VERSION,
  enableColors: true,
  paletteId: "candy-rainbow",
  customPaletteColors: [
    "#D9234B",
    "#E5637C",
    "#EF8D4B",
    "#EBB368",
    "#3D9E63",
    "#439DB0",
    "#5BB5E5",
    "#4C6FE8"
  ],
  extraPalettes: [],
  colorAssignmentMode: "order",
  folderRainbowScope: "every-level",
  spreadFullRainbow: true,
  forceWhiteText: true,
  skipLeadingDarkColor: false,
  gradientDirection: "dark-to-light",
  gradientIntensity: 0.78,
  folderBorderRadius: 6,
  folderGap: 3,
  folderOpacity: 0.98,
  noteStyle: "card-gradient",
  showGuideLines: true,
  guideLineWidth: 2,
  guideLineTaperByDepth: true,
  guideLineStyle: "solid",
  guideLineOpacity: 0.85,
  folderColorOverrides: {},
  highlightActiveNote: true,
  activeNoteStyle: "glow-badge",
  activeNotePulse: true,
  highlightActiveAncestors: true,
  enableCustomSort: true,
  allowMixFoldersAndFiles: false,
  customOrder: {}
};

// src/main.ts
var SidebarColorSortPlugin = class extends import_obsidian4.Plugin {
  async onload() {
    await this.loadSettings();
    this.sorter = new SidebarSorter(
      this.app,
      () => this.settings,
      () => this.saveSettings(),
      () => this.colorizer.scheduleRefresh()
    );
    this.colorizer = new SidebarColorizer(
      this.app,
      () => this.settings,
      (folder) => this.sorter.getSortedChildren(folder)
    );
    this.api = this.createPublicAPI();
    window.sidebarColorSort = this.api;
    this.addSettingTab(new SidebarColorSortSettingTab(this.app, this));
    this.app.workspace.onLayoutReady(() => {
      this.sorter.start();
      this.colorizer.start();
      window.setTimeout(() => {
        this.sorter.ensureAttached();
        this.colorizer.applyNow();
      }, 300);
      window.setTimeout(() => {
        this.colorizer.applyNow();
      }, 1e3);
    });
    this.registerEvent(
      this.app.workspace.on("active-leaf-change", () => {
        this.colorizer.scheduleRefresh();
      })
    );
    this.registerEvent(
      this.app.workspace.on("file-open", () => {
        this.colorizer.scheduleRefresh();
      })
    );
    this.registerEvent(
      this.app.workspace.on("layout-change", () => {
        this.sorter.ensureAttached();
        this.colorizer.attachObservers();
        this.colorizer.scheduleRefresh();
      })
    );
    this.registerEvent(
      this.app.workspace.on("css-change", () => {
        this.colorizer.scheduleRefresh();
      })
    );
    this.registerEvent(
      this.app.vault.on("create", () => {
        this.colorizer.scheduleRefresh();
      })
    );
    this.registerEvent(
      this.app.vault.on("rename", (file, oldPath) => {
        void this.sorter.handleVaultRename(file, oldPath);
      })
    );
    this.registerEvent(
      this.app.vault.on("delete", (file) => {
        void this.sorter.handleVaultDelete(file);
      })
    );
    this.registerEvent(
      this.app.workspace.on("file-menu", (menu, file) => {
        this.populateFileContextMenu(menu, file);
      })
    );
    this.registerCommands();
  }
  onunload() {
    this.colorizer?.stop();
    this.sorter?.stop();
    if (window.sidebarColorSort === this.api) {
      delete window.sidebarColorSort;
    }
  }
  async loadSettings() {
    const saved = await this.loadData();
    const savedVersion = saved?.configVersion ?? 1;
    const migratedScope = savedVersion < 2 && (!saved?.folderRainbowScope || saved.folderRainbowScope === "auto-inherit") ? "every-level" : saved?.folderRainbowScope ?? DEFAULT_SETTINGS.folderRainbowScope;
    this.settings = {
      ...DEFAULT_SETTINGS,
      ...saved ?? {},
      configVersion: CURRENT_CONFIG_VERSION,
      folderRainbowScope: migratedScope,
      customPaletteColors: saved?.customPaletteColors && saved.customPaletteColors.length > 0 ? [...saved.customPaletteColors] : [...DEFAULT_SETTINGS.customPaletteColors],
      extraPalettes: Array.isArray(saved?.extraPalettes) ? [...saved.extraPalettes] : [],
      folderColorOverrides: { ...saved?.folderColorOverrides ?? {} },
      customOrder: { ...saved?.customOrder ?? {} }
    };
    if (saved && savedVersion < CURRENT_CONFIG_VERSION) {
      await this.saveSettings();
    }
  }
  async saveSettings() {
    await this.saveData(this.settings);
  }
  async saveAndRefresh(resort = false) {
    await this.saveSettings();
    if (resort) {
      this.sorter.ensureAttached();
      this.sorter.requestSortAll();
    }
    this.colorizer.applyNow();
  }
  populateFileContextMenu(menu, file) {
    const isFolder = file instanceof import_obsidian4.TFolder;
    if (isFolder) {
      const folderKey = normalizeFolderPath(file.path);
      const currentOverride = this.settings.folderColorOverrides[folderKey];
      menu.addSeparator();
      menu.addItem((item) => {
        item.setTitle("\u8BBE\u7F6E\u6587\u4EF6\u5939\u989C\u8272\u2026").setIcon("palette").onClick(() => {
          const presets = getActivePaletteColors(this.settings);
          new FolderColorPickerModal(
            this.app,
            file.path,
            currentOverride ?? presets[0] ?? "#7C8A97",
            presets,
            async (pickedHex) => {
              if (pickedHex) {
                await this.api.setFolderColor(file.path, pickedHex);
              } else {
                await this.api.clearFolderColor(file.path);
              }
            }
          ).open();
        });
      });
      if (currentOverride) {
        menu.addItem((item) => {
          item.setTitle("\u6062\u590D\u6B64\u6587\u4EF6\u5939\u9ED8\u8BA4\u914D\u8272").setIcon("rotate-ccw").onClick(async () => {
            await this.api.clearFolderColor(file.path);
            new import_obsidian4.Notice(`\u5DF2\u6062\u590D\u300C${file.name}\u300D\u9ED8\u8BA4\u914D\u8272`);
          });
        });
      }
      if (this.settings.customOrder[folderKey]?.length) {
        menu.addItem((item) => {
          item.setTitle("\u91CD\u7F6E\u6B64\u6587\u4EF6\u5939\u5185\u81EA\u5B9A\u4E49\u6392\u5E8F").setIcon("arrow-up-down").onClick(async () => {
            await this.sorter.resetFolderOrder(folderKey);
            new import_obsidian4.Notice(`\u5DF2\u91CD\u7F6E\u300C${file.name}\u300D\u5185\u90E8\u6392\u5E8F`);
          });
        });
      }
    }
    if (this.settings.enableCustomSort) {
      menu.addSeparator();
      menu.addItem((item) => {
        item.setTitle("\u6392\u5E8F\uFF1A\u4E0A\u79FB\u4E00\u4F4D").setIcon("arrow-up").onClick(async () => {
          await this.sorter.shiftItemInParent(file, "up");
        });
      });
      menu.addItem((item) => {
        item.setTitle("\u6392\u5E8F\uFF1A\u4E0B\u79FB\u4E00\u4F4D").setIcon("arrow-down").onClick(async () => {
          await this.sorter.shiftItemInParent(file, "down");
        });
      });
      menu.addItem((item) => {
        item.setTitle("\u6392\u5E8F\uFF1A\u7F6E\u9876\u5230\u6700\u524D").setIcon("chevrons-up").onClick(async () => {
          await this.sorter.shiftItemInParent(file, "top");
        });
      });
      menu.addItem((item) => {
        item.setTitle("\u6392\u5E8F\uFF1A\u79FB\u5230\u672B\u5C3E").setIcon("chevrons-down").onClick(async () => {
          await this.sorter.shiftItemInParent(file, "bottom");
        });
      });
    }
  }
  registerCommands() {
    this.addCommand({
      id: "cycle-palette",
      name: "\u5207\u6362\u4E0B\u4E00\u4E2A\u5DE6\u4FA7\u680F\u914D\u8272\u65B9\u6848",
      callback: async () => {
        const palettes = getAllPalettes(this.settings);
        const idx = palettes.findIndex((p) => p.id === this.settings.paletteId);
        const next = palettes[(idx + 1) % palettes.length];
        await this.api.setPalette(next.id);
        new import_obsidian4.Notice(`\u5DF2\u5207\u6362\u914D\u8272\u65B9\u6848\uFF1A${next.name}`);
      }
    });
    this.addCommand({
      id: "toggle-colors",
      name: "\u5F00\u542F/\u5173\u95ED\u5DE6\u4FA7\u680F\u591A\u5F69\u7740\u8272",
      callback: async () => {
        this.settings.enableColors = !this.settings.enableColors;
        await this.saveAndRefresh();
        new import_obsidian4.Notice(this.settings.enableColors ? "\u5DF2\u5F00\u542F\u5DE6\u4FA7\u680F\u591A\u5F69\u7740\u8272" : "\u5DF2\u5173\u95ED\u5DE6\u4FA7\u680F\u591A\u5F69\u7740\u8272");
      }
    });
    this.addCommand({
      id: "toggle-custom-sort",
      name: "\u5F00\u542F/\u5173\u95ED\u5DE6\u4FA7\u680F\u62D6\u62FD\u81EA\u5B9A\u4E49\u6392\u5E8F",
      callback: async () => {
        this.settings.enableCustomSort = !this.settings.enableCustomSort;
        await this.saveAndRefresh(true);
        new import_obsidian4.Notice(
          this.settings.enableCustomSort ? "\u5DF2\u5F00\u542F\u81EA\u5B9A\u4E49\u62D6\u62FD\u6392\u5E8F" : "\u5DF2\u5207\u6362\u56DE\u9ED8\u8BA4\u6392\u5E8F"
        );
      }
    });
    this.addCommand({
      id: "refresh-sidebar",
      name: "\u7ACB\u5373\u5237\u65B0\u5DE6\u4FA7\u680F\u914D\u8272\u4E0E\u6392\u5E8F",
      callback: () => {
        this.api.refresh();
        new import_obsidian4.Notice("\u5DF2\u5237\u65B0\u5DE6\u4FA7\u680F\u914D\u8272\u4E0E\u6392\u5E8F");
      }
    });
  }
  /**
   * 面向外部脚本、插件或后续二次开发的公开稳定 API
   */
  createPublicAPI() {
    return {
      version: this.manifest.version,
      getSettings: () => JSON.parse(JSON.stringify(this.settings)),
      updateSettings: async (partial) => {
        this.settings = {
          ...this.settings,
          ...partial
        };
        await this.saveAndRefresh(true);
      },
      listPalettes: () => getAllPalettes(this.settings),
      setPalette: async (paletteId) => {
        const exists = getAllPalettes(this.settings).some((p) => p.id === paletteId);
        if (!exists) {
          throw new Error(`\u672A\u627E\u5230\u914D\u8272\u65B9\u6848 ID: ${paletteId}`);
        }
        this.settings.paletteId = paletteId;
        await this.saveAndRefresh();
      },
      addCustomPalette: async (palette) => {
        const filtered = this.settings.extraPalettes.filter((p) => p.id !== palette.id);
        filtered.push(palette);
        this.settings.extraPalettes = filtered;
        await this.saveAndRefresh();
      },
      setFolderColor: async (folderPath, hexColor) => {
        const key = normalizeFolderPath(folderPath);
        if (!key) return;
        this.settings.folderColorOverrides[key] = hexColor;
        await this.saveAndRefresh();
      },
      clearFolderColor: async (folderPath) => {
        const key = normalizeFolderPath(folderPath);
        delete this.settings.folderColorOverrides[key];
        await this.saveAndRefresh();
      },
      getFolderOrder: (parentPath = "") => this.sorter.getFolderOrder(parentPath),
      setFolderOrder: async (parentPath, orderedNames) => {
        await this.sorter.setFolderOrder(parentPath, orderedNames);
      },
      resetFolderOrder: async (parentPath) => {
        await this.sorter.resetFolderOrder(parentPath);
      },
      moveItem: async (sourcePath, targetPath, position) => this.sorter.moveItem(sourcePath, targetPath, position),
      refresh: () => {
        this.sorter.ensureAttached();
        this.sorter.requestSortAll();
        this.colorizer.applyNow();
      }
    };
  }
};
