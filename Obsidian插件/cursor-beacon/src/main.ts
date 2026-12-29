import { MarkdownView, Plugin } from "obsidian";
import { EditorView } from "@codemirror/view";
import {
  createCursorBeaconExtension,
  CursorBeaconController,
} from "./cursorExtension";
import { CursorBeaconSettingTab } from "./settings";
import {
  CursorBeaconSettings,
  DEFAULT_SETTINGS,
  hexToRgb,
} from "./types";

interface ObsidianEditorWithCM {
  cm?: EditorView;
}

const BODY_CLASSES = [
  "cursor-beacon-enabled",
  "cursor-beacon-blink-pulse",
  "cursor-beacon-blink-classic",
  "cursor-beacon-blink-solid",
  "cursor-beacon-active-line",
  "cursor-beacon-bubble-follow-color",
];

export default class CursorBeaconPlugin extends Plugin {
  settings: CursorBeaconSettings = { ...DEFAULT_SETTINGS };
  private controller!: CursorBeaconController;

  async onload(): Promise<void> {
    await this.loadSettings();

    const { extension, controller } = createCursorBeaconExtension(
      () => this.settings
    );
    this.controller = controller;

    this.registerEditorExtension(extension);
    this.addSettingTab(new CursorBeaconSettingTab(this.app, this));

    // 注册便捷命令：随时一键定位光标并触发扩散光圈
    this.addCommand({
      id: "locate-current-cursor",
      name: "定位当前光标位置（Locate cursor）",
      editorCallback: (_editor, view) => {
        if (view instanceof MarkdownView) {
          const cmView = (view.editor as unknown as ObsidianEditorWithCM).cm;
          if (cmView) {
            this.controller.locateView(cmView);
          }
        }
      },
    });

    this.applyStyles();

    // 切换标签页或调整布局后同步刷新气泡状态
    this.registerEvent(
      this.app.workspace.on("active-leaf-change", () => {
        this.controller.refreshAll();
      })
    );
    this.registerEvent(
      this.app.workspace.on("layout-change", () => {
        this.controller.refreshAll();
      })
    );
  }

  onunload(): void {
    this.clearStyles();
  }

  async loadSettings(): Promise<void> {
    const saved = await this.loadData();
    this.settings = Object.assign({}, DEFAULT_SETTINGS, saved);
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
    this.applyStyles();
    this.controller?.refreshAll();
  }

  applyStyles(): void {
    const root = document.documentElement;
    const body = document.body;
    const {
      enableCursorHighlight,
      cursorColor,
      cursorWidth,
      cursorGlow,
      blinkStyle,
      blinkSpeed,
      enableActiveLineHighlight,
      activeLineOpacity,
      bubbleFollowColor,
    } = this.settings;

    const { r, g, b } = hexToRgb(cursorColor);
    const lineAlpha = Math.max(0.03, Math.min(0.25, activeLineOpacity / 100));

    root.style.setProperty("--cursor-beacon-color", cursorColor);
    root.style.setProperty("--cursor-beacon-rgb", `${r}, ${g}, ${b}`);
    root.style.setProperty("--cursor-beacon-color-soft", `rgba(${r}, ${g}, ${b}, 0.45)`);
    root.style.setProperty("--cursor-beacon-color-medium", `rgba(${r}, ${g}, ${b}, 0.65)`);
    root.style.setProperty("--cursor-beacon-width", `${cursorWidth}px`);
    root.style.setProperty("--cursor-beacon-glow", `${cursorGlow}px`);
    root.style.setProperty("--cursor-beacon-blink-speed", `${blinkSpeed}s`);
    root.style.setProperty(
      "--cursor-beacon-line-bg",
      `rgba(${r}, ${g}, ${b}, ${lineAlpha.toFixed(3)})`
    );

    body.classList.remove(...BODY_CLASSES);

    if (enableCursorHighlight) {
      body.classList.add("cursor-beacon-enabled");
      body.classList.add(`cursor-beacon-blink-${blinkStyle}`);
    }
    if (enableActiveLineHighlight) {
      body.classList.add("cursor-beacon-active-line");
    }
    if (bubbleFollowColor) {
      body.classList.add("cursor-beacon-bubble-follow-color");
    }
  }

  private clearStyles(): void {
    const root = document.documentElement;
    const body = document.body;

    body.classList.remove(...BODY_CLASSES);
    [
      "--cursor-beacon-color",
      "--cursor-beacon-rgb",
      "--cursor-beacon-color-soft",
      "--cursor-beacon-color-medium",
      "--cursor-beacon-width",
      "--cursor-beacon-glow",
      "--cursor-beacon-blink-speed",
      "--cursor-beacon-line-bg",
    ].forEach((prop) => root.style.removeProperty(prop));
  }
}
