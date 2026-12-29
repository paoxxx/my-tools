export type BlinkStyle = "pulse" | "classic" | "solid";

export interface CursorBeaconSettings {
  /** 是否启用光标高亮 */
  enableCursorHighlight: boolean;
  /** 光标主颜色（HEX） */
  cursorColor: string;
  /** 光标粗细（px） */
  cursorWidth: number;
  /** 光标外发光强度（px） */
  cursorGlow: number;
  /** 闪烁模式：呼吸高亮 / 经典明暗 / 常亮 */
  blinkStyle: BlinkStyle;
  /** 闪烁周期（秒） */
  blinkSpeed: number;
  /** 是否启用当前行淡色高亮 */
  enableActiveLineHighlight: boolean;
  /** 当前行高亮不透明度（百分比 3 - 25） */
  activeLineOpacity: number;
  /** 跳回或定位光标时是否显示扩散光圈 */
  enablePulseRing: boolean;
  /** 是否启用滚出视野时的上下气泡提醒 */
  enableOffscreenBubble: boolean;
  /** 气泡是否自动跟随光标颜色 */
  bubbleFollowColor: boolean;
}

export const DEFAULT_SETTINGS: CursorBeaconSettings = {
  enableCursorHighlight: true,
  cursorColor: "#FF6B00",
  cursorWidth: 3,
  cursorGlow: 8,
  blinkStyle: "pulse",
  blinkSpeed: 1.1,
  enableActiveLineHighlight: true,
  activeLineOpacity: 10,
  enablePulseRing: true,
  enableOffscreenBubble: true,
  bubbleFollowColor: true,
};

export interface ColorPreset {
  name: string;
  hex: string;
}

export const COLOR_PRESETS: ColorPreset[] = [
  { name: "活力橙", hex: "#FF6B00" },
  { name: "霓虹青", hex: "#00C8FF" },
  { name: "亮品红", hex: "#FF2E93" },
  { name: "荧光绿", hex: "#00D67D" },
  { name: "琥珀黄", hex: "#FFB300" },
  { name: "电光紫", hex: "#A855F7" },
];

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const cleaned = hex.replace("#", "").trim();
  const full =
    cleaned.length === 3
      ? cleaned
          .split("")
          .map((ch) => ch + ch)
          .join("")
      : cleaned;

  if (!/^[0-9a-fA-F]{6}$/.test(full)) {
    return { r: 255, g: 107, b: 0 };
  }

  return {
    r: parseInt(full.slice(0, 2), 16),
    g: parseInt(full.slice(2, 4), 16),
    b: parseInt(full.slice(4, 6), 16),
  };
}
