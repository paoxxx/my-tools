import { Extension } from "@codemirror/state";
import { EditorView, PluginValue, ViewPlugin, ViewUpdate } from "@codemirror/view";
import { CursorBeaconSettings } from "./types";

type CursorVisibilityState = "visible" | "above" | "below";

const EDGE_MARGIN_PX = 4;
const PULSE_DURATION_MS = 950;
const SCROLL_FALLBACK_MS = 420;

export interface CursorBeaconController {
  refreshAll: () => void;
  locateView: (view: EditorView) => void;
}

export function createCursorBeaconExtension(
  getSettings: () => CursorBeaconSettings
): { extension: Extension; controller: CursorBeaconController } {
  const instances = new Set<CursorBeaconViewPlugin>();

  class CursorBeaconViewPlugin implements PluginValue {
    readonly view: EditorView;
    private topBubble: HTMLButtonElement;
    private bottomBubble: HTMLButtonElement;
    private lastState: CursorVisibilityState = "visible";
    private rafId: number | null = null;
    private resizeObserver: ResizeObserver | null = null;
    private activePulseEl: HTMLDivElement | null = null;
    private pulseTimer: number | null = null;
    private scrollFinishTimer: number | null = null;
    private scrollEndHandler: (() => void) | null = null;
    private destroyed = false;

    constructor(view: EditorView) {
      this.view = view;
      instances.add(this);

      this.topBubble = this.createBubble("above");
      this.bottomBubble = this.createBubble("below");

      this.view.dom.appendChild(this.topBubble);
      this.view.dom.appendChild(this.bottomBubble);

      this.view.scrollDOM.addEventListener("scroll", this.onScroll, {
        passive: true,
      });

      if (typeof ResizeObserver !== "undefined") {
        this.resizeObserver = new ResizeObserver(() => {
          this.scheduleCheck();
        });
        this.resizeObserver.observe(this.view.scrollDOM);
      }

      this.scheduleCheck();
    }

    private createBubble(direction: "above" | "below"): HTMLButtonElement {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `cursor-beacon-bubble cursor-beacon-bubble-${direction}`;
      btn.setAttribute(
        "aria-label",
        direction === "above"
          ? "光标在上面，点击跳回光标位置"
          : "光标在下面，点击跳回光标位置"
      );

      const dot = document.createElement("span");
      dot.className = "cursor-beacon-bubble-dot";

      const arrow = document.createElement("span");
      arrow.className = "cursor-beacon-bubble-arrow";
      arrow.textContent = direction === "above" ? "↑" : "↓";

      const label = document.createElement("span");
      label.className = "cursor-beacon-bubble-label";
      label.textContent = direction === "above" ? "光标在上面" : "光标在下面";

      btn.appendChild(dot);
      btn.appendChild(arrow);
      btn.appendChild(label);

      // 阻止 mousedown 提前抢走焦点导致编辑器生硬跳动
      btn.addEventListener("mousedown", (evt) => {
        evt.preventDefault();
        evt.stopPropagation();
      });

      btn.addEventListener("click", (evt) => {
        evt.preventDefault();
        evt.stopPropagation();
        this.jumpToCursor();
      });

      return btn;
    }

    private onScroll = (): void => {
      this.scheduleCheck();
    };

    update(update: ViewUpdate): void {
      if (
        update.selectionSet ||
        update.docChanged ||
        update.viewportChanged ||
        update.geometryChanged
      ) {
        this.scheduleCheck();
      }
    }

    scheduleCheck(): void {
      if (this.destroyed || this.rafId !== null) return;
      this.rafId = window.requestAnimationFrame(() => {
        this.rafId = null;
        if (!this.destroyed) {
          this.checkCursorVisibility();
        }
      });
    }

    private checkCursorVisibility(): void {
      const settings = getSettings();
      if (!settings.enableOffscreenBubble) {
        this.applyBubbleState("visible");
        return;
      }

      const scroller = this.view.scrollDOM;
      if (scroller.clientHeight === 0 || scroller.clientWidth === 0) {
        this.applyBubbleState("visible");
        return;
      }

      const scrollerRect = scroller.getBoundingClientRect();
      if (scrollerRect.height <= 0 || scrollerRect.width <= 0) {
        this.applyBubbleState("visible");
        return;
      }

      const docLen = this.view.state.doc.length;
      const head = Math.max(
        0,
        Math.min(this.view.state.selection.main.head, docLen)
      );

      const nextState = this.computeCursorState(head, scrollerRect);
      this.applyBubbleState(nextState);
    }

    private computeCursorState(
      head: number,
      scrollerRect: DOMRect
    ): CursorVisibilityState {
      // 优先使用 coordsAtPos，精准定位软换行段落中的具体视觉行
      const coords = this.view.coordsAtPos(head);
      if (coords && (coords.top !== 0 || coords.bottom !== 0)) {
        if (coords.bottom <= scrollerRect.top + EDGE_MARGIN_PX) {
          return "above";
        }
        if (coords.top >= scrollerRect.bottom - EDGE_MARGIN_PX) {
          return "below";
        }
        return "visible";
      }

      // 虚拟滚动导致光标行未渲染成 DOM 时，回退到 lineBlockAt + contentDOM 视口偏移
      try {
        const block = this.view.lineBlockAt(head);
        const contentRect = this.view.contentDOM.getBoundingClientRect();
        const lineTop = contentRect.top + block.top;
        const lineBottom = contentRect.top + block.bottom;

        if (lineBottom <= scrollerRect.top + EDGE_MARGIN_PX) {
          return "above";
        }
        if (lineTop >= scrollerRect.bottom - EDGE_MARGIN_PX) {
          return "below";
        }
        return "visible";
      } catch {
        return "visible";
      }
    }

    private applyBubbleState(state: CursorVisibilityState): void {
      if (state === this.lastState) return;
      this.lastState = state;

      this.topBubble.classList.toggle("is-visible", state === "above");
      this.bottomBubble.classList.toggle("is-visible", state === "below");
    }

    jumpToCursor(): void {
      if (this.destroyed) return;

      const docLen = this.view.state.doc.length;
      const head = Math.max(
        0,
        Math.min(this.view.state.selection.main.head, docLen)
      );
      const scroller = this.view.scrollDOM;
      const scrollerRect = scroller.getBoundingClientRect();
      const currentState = this.computeCursorState(head, scrollerRect);

      // 聚焦编辑器但避免浏览器原生瞬间硬跳
      try {
        this.view.contentDOM.focus({ preventScroll: true });
      } catch {
        this.view.focus();
      }

      // 如果光标已经在视野内（例如快捷键触发定位），直接触发脉冲光圈
      if (currentState === "visible") {
        this.triggerPulseRing();
        this.scheduleCheck();
        return;
      }

      this.clearScrollFinishHooks();

      // 计算平滑滚动的目标 scrollTop（将光标行居中）
      let targetScrollTop: number | null = null;
      try {
        const block = this.view.lineBlockAt(head);
        const contentRect = this.view.contentDOM.getBoundingClientRect();
        const contentOffsetInScroll =
          contentRect.top - scrollerRect.top + scroller.scrollTop;
        const targetCenter = contentOffsetInScroll + block.top + block.height / 2;
        targetScrollTop = Math.max(
          0,
          Math.min(
            scroller.scrollHeight - scroller.clientHeight,
            targetCenter - scroller.clientHeight / 2
          )
        );
      } catch {
        targetScrollTop = null;
      }

      const finishScroll = () => {
        this.clearScrollFinishHooks();
        if (this.destroyed) return;

        // 精准校准一次位置，消除长距离虚拟滚动的高度估算误差
        this.view.dispatch({
          effects: EditorView.scrollIntoView(head, { y: "center" }),
        });

        window.requestAnimationFrame(() => {
          if (this.destroyed) return;
          this.checkCursorVisibility();
          this.triggerPulseRing();
        });
      };

      if (targetScrollTop !== null) {
        this.scrollEndHandler = () => finishScroll();
        scroller.addEventListener("scrollend", this.scrollEndHandler, {
          once: true,
        });
        this.scrollFinishTimer = window.setTimeout(
          finishScroll,
          SCROLL_FALLBACK_MS
        );

        scroller.scrollTo({
          top: targetScrollTop,
          behavior: "smooth",
        });
      } else {
        finishScroll();
      }
    }

    triggerPulseRing(): void {
      const settings = getSettings();
      if (!settings.enablePulseRing || this.destroyed) return;

      const docLen = this.view.state.doc.length;
      const head = Math.max(
        0,
        Math.min(this.view.state.selection.main.head, docLen)
      );
      const coords = this.view.coordsAtPos(head);
      if (!coords) return;

      const editorRect = this.view.dom.getBoundingClientRect();
      const x = coords.left - editorRect.left;
      const y = (coords.top + coords.bottom) / 2 - editorRect.top;

      this.clearPulseRing();

      const container = document.createElement("div");
      container.className = "cursor-beacon-pulse-container";
      container.style.left = `${x}px`;
      container.style.top = `${y}px`;

      const ring1 = document.createElement("span");
      ring1.className = "cursor-beacon-pulse-ring cursor-beacon-pulse-ring-1";

      const ring2 = document.createElement("span");
      ring2.className = "cursor-beacon-pulse-ring cursor-beacon-pulse-ring-2";

      const core = document.createElement("span");
      core.className = "cursor-beacon-pulse-core";

      container.appendChild(ring1);
      container.appendChild(ring2);
      container.appendChild(core);

      this.view.dom.appendChild(container);
      this.activePulseEl = container;

      this.pulseTimer = window.setTimeout(() => {
        this.clearPulseRing();
      }, PULSE_DURATION_MS);
    }

    private clearPulseRing(): void {
      if (this.pulseTimer !== null) {
        window.clearTimeout(this.pulseTimer);
        this.pulseTimer = null;
      }
      if (this.activePulseEl) {
        this.activePulseEl.remove();
        this.activePulseEl = null;
      }
    }

    private clearScrollFinishHooks(): void {
      if (this.scrollFinishTimer !== null) {
        window.clearTimeout(this.scrollFinishTimer);
        this.scrollFinishTimer = null;
      }
      if (this.scrollEndHandler) {
        this.view.scrollDOM.removeEventListener(
          "scrollend",
          this.scrollEndHandler
        );
        this.scrollEndHandler = null;
      }
    }

    destroy(): void {
      this.destroyed = true;
      instances.delete(this);

      if (this.rafId !== null) {
        window.cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }

      this.clearScrollFinishHooks();
      this.clearPulseRing();

      this.view.scrollDOM.removeEventListener("scroll", this.onScroll);
      if (this.resizeObserver) {
        this.resizeObserver.disconnect();
        this.resizeObserver = null;
      }

      this.topBubble.remove();
      this.bottomBubble.remove();
    }
  }

  const extension = ViewPlugin.fromClass(CursorBeaconViewPlugin);

  const controller: CursorBeaconController = {
    refreshAll() {
      for (const instance of instances) {
        instance.scheduleCheck();
      }
    },
    locateView(view: EditorView) {
      for (const instance of instances) {
        if (instance.view === view) {
          instance.jumpToCursor();
          return;
        }
      }
    },
  };

  return { extension, controller };
}
