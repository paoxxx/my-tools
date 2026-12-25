// 3:4 Xiaohongshu Smart Auto-Slicer + Manual Slide-to-Frame Studio + Export HTML Generator

import { callNative, showToast } from "./bridge.js";

export const CARD_WIDTH = 364;
export const CARD_HEIGHT = (364 * 4) / 3; // 485.3333pt -> exact 3:4
export const TEXT_COL_WIDTH = 318; // 364 - 23*2 horizontal padding

export const SMART_RATIOS = {
  "3:4":   { key: "3:4",   label: "3:4",   w: 3,  h: 4,  wh: 3 / 4 },
  "2:3":   { key: "2:3",   label: "2:3",   w: 2,  h: 3,  wh: 2 / 3 },
  "10:16": { key: "10:16", label: "10:16", w: 10, h: 16, wh: 10 / 16 },
  "9:15":  { key: "9:15",  label: "9:15",  w: 9,  h: 15, wh: 9 / 15 },
  "9:16":  { key: "9:16",  label: "9:16",  w: 9,  h: 16, wh: 9 / 16 }
};

export function getCardHeightForRatio(ratioKey) {
  const spec = SMART_RATIOS[ratioKey] || SMART_RATIOS["3:4"];
  return CARD_WIDTH / spec.wh;
}

/**
 * Generates clean, chrome-free HTML fragment for a note's pure content
 * (NO iPhone top/bottom bars, NO selection handles, NO guide lines).
 */
export function buildPureNoteInnerHTML(note, prefs) {
  const showTs = prefs.showTimestamp !== false;
  const tsHTML = showTs
    ? `<div class="pure-timestamp-wrap"><span class="pure-timestamp">${escapeHTML(note.timestamp || "")}</span></div>`
    : "";

  const blocksHTML = (note.blocks || [])
    .map((b) => {
      if (b.type === "image") {
        return renderPureImageBlockHTML(b);
      }
      if (b.type === "checklist") {
        const checked = b.checked ? "checked" : "";
        const svg = b.checked
          ? `<svg width="12" height="12" viewBox="0 0 12 12" fill="none"><path d="M2.5 6.2L4.9 8.6L9.6 3.6" stroke="#FFFFFF" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>`
          : "";
        return `
          <div class="pure-block pure-checklist ${b.checked ? "is-checked" : ""}">
            <span class="pure-check-circle ${checked}">${svg}</span>
            <div class="pure-text style-body">${b.html || "<br>"}</div>
          </div>
        `;
      }
      const styleClass = `style-${b.style || "body"}`;
      const content = b.html && b.html !== "" ? b.html : "<br>";
      return `<div class="pure-block pure-text ${styleClass}">${content}</div>`;
    })
    .join("");

  return `<div class="pure-note-doc">${tsHTML}<div class="pure-blocks">${blocksHTML}</div></div>`;
}

function renderPureImageBlockHTML(block) {
  const crop = normalizeCrop(block.crop);
  const visWFrac = Math.max(0.05, 1 - crop.left - crop.right);
  const visHFrac = Math.max(0.05, 1 - crop.top - crop.bottom);
  const natW = block.naturalWidth || 1000;
  const natH = block.naturalHeight || 1000;
  const croppedAspect = (natW * visWFrac) / (natH * visHFrac);

  const widthPct = Math.max(8, Math.min(100, block.widthPercent || 100));
  const containerW = TEXT_COL_WIDTH * (widthPct / 100);
  const containerH = containerW / croppedAspect;

  const imgWidthPct = (1 / visWFrac) * 100;
  const imgLeftPct = -(crop.left / visWFrac) * 100;
  const imgTopPct = -(crop.top / visHFrac) * 100;

  return `
    <div class="pure-block pure-image-row">
      <div class="pure-image-viewport" style="width:${containerW.toFixed(2)}px;height:${containerH.toFixed(2)}px;">
        <img src="${escapeAttr(block.src)}" style="width:${imgWidthPct.toFixed(4)}%;height:auto;left:${imgLeftPct.toFixed(4)}%;top:${imgTopPct.toFixed(4)}%;" />
      </div>
    </div>
  `;
}

export function normalizeCrop(crop) {
  const c = crop || { top: 0, right: 0, bottom: 0, left: 0 };
  return {
    top: clamp01(c.top),
    right: clamp01(c.right),
    bottom: clamp01(c.bottom),
    left: clamp01(c.left)
  };
}

function clamp01(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(0.92, n));
}

export function getPureExportCSS(scaleRatio) {
  return `
    * { box-sizing: border-box; -webkit-font-smoothing: antialiased; }
    html, body {
      margin: 0;
      padding: 0;
      width: 364px;
      background: #FFFFFF;
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Helvetica Neue", sans-serif;
      color: #2C2C2E;
    }
    .pure-note-doc {
      width: 364px;
      padding: 0 23px 0;
      background: #FFFFFF;
      --note-scale: ${scaleRatio};
    }
    .pure-timestamp-wrap {
      text-align: center;
      margin: 0 0 7px;
    }
    .pure-timestamp {
      display: inline-block;
      font-size: calc(11.4px * var(--note-scale));
      line-height: 1.3;
      color: #8E8E93;
      font-weight: 400;
    }
    .pure-blocks {
      display: flex;
      flex-direction: column;
    }
    .pure-text {
      color: #2C2C2E;
      word-break: break-word;
      overflow-wrap: break-word;
      white-space: pre-wrap;
      min-height: calc(21.5px * var(--note-scale));
    }
    .pure-text.style-title {
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "PingFang SC", "Helvetica Neue", sans-serif;
      font-size: calc(19.5px * var(--note-scale));
      font-weight: 700;
      color: #242426;
      line-height: calc(25.8px * var(--note-scale));
      letter-spacing: -0.2px;
      margin-bottom: 3px;
      min-height: calc(26px * var(--note-scale));
    }
    .pure-text.style-heading {
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "PingFang SC", "Helvetica Neue", sans-serif;
      font-size: calc(16.2px * var(--note-scale));
      font-weight: 600;
      color: #262628;
      line-height: calc(23.2px * var(--note-scale));
      margin-top: 2px;
    }
    .pure-text.style-body {
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Helvetica Neue", sans-serif;
      font-size: calc(14.35px * var(--note-scale));
      font-weight: 400;
      color: #2C2C2E;
      line-height: calc(21.5px * var(--note-scale));
    }
    .pure-text.style-quote {
      font-size: calc(14.1px * var(--note-scale));
      font-weight: 400;
      color: #5A5A60;
      line-height: calc(21.2px * var(--note-scale));
      border-left: 3px solid #D1D1D6;
      padding-left: 10px;
      margin: 3px 0;
    }
    .pure-text b, .pure-text strong {
      font-weight: 600;
      color: #1F1F22;
    }
    .pure-text s, .pure-text strike {
      color: #8E8E93;
      text-decoration: line-through;
    }
    .pure-text mark.md-highlight {
      background: rgba(255, 226, 98, 0.52);
      color: inherit;
      padding: 0 2px;
      border-radius: 3px;
    }
    .pure-text code.md-inline-code {
      font-family: ui-monospace, "SF Mono", Menlo, monospace;
      font-size: 0.88em;
      background: rgba(0, 0, 0, 0.055);
      color: #2C2C2E;
      padding: 1px 5px;
      border-radius: 4px;
    }
    .pure-checklist {
      display: flex;
      align-items: flex-start;
      gap: 8px;
    }
    .pure-check-circle {
      width: 18px;
      height: 18px;
      margin-top: calc(3.0px * var(--note-scale));
      border-radius: 50%;
      border: 1.6px solid #C7C7CC;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    .pure-check-circle.checked {
      background: #E4A800;
      border-color: #E4A800;
    }
    .pure-checklist.is-checked .pure-text {
      color: #8E8E93;
      text-decoration: line-through;
    }
    .pure-checklist .pure-text { flex: 1; }
    .pure-image-row {
      margin: 9px 0;
      display: flex;
      justify-content: center;
    }
    .pure-image-viewport {
      position: relative;
      overflow: hidden;
      border-radius: 6px;
      background: #FFFFFF;
    }
    .pure-image-viewport img {
      position: absolute;
      display: block;
      max-width: none;
    }
  `;
}

export function buildFullExportHTML(note, prefs) {
  const scaleRatio = (prefs.fontScalePercent || 110) / 100;
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<style>
${getPureExportCSS(scaleRatio)}
html, body {
  width: 364px;
  height: 485.3333px;
  overflow: hidden;
  background: #FFFFFF;
}
#slice-stage {
  position: relative;
  width: 364px;
  height: 485.3333px;
  background: #FFFFFF;
  overflow: hidden;
}
#slice-clip {
  position: absolute;
  left: 0;
  top: 0;
  width: 364px;
  height: 485.3333px;
  overflow: hidden;
}
#slice-inner {
  width: 364px;
  will-change: transform;
}
</style>
</head>
<body>
  <div id="slice-stage">
    <div id="slice-clip">
      <div id="slice-inner">${buildPureNoteInnerHTML(note, prefs)}</div>
    </div>
  </div>
  <script>
    window.__setSlice = function(y, contentHeight, padTop, cardHeight) {
      var h = cardHeight || 485.3333;
      document.documentElement.style.height = h + 'px';
      document.body.style.height = h + 'px';
      var stage = document.getElementById('slice-stage');
      var clip = document.getElementById('slice-clip');
      var inner = document.getElementById('slice-inner');
      stage.style.height = h + 'px';
      clip.style.top = padTop + 'px';
      clip.style.height = contentHeight + 'px';
      inner.style.transform = 'translateY(' + (-y) + 'px)';
    };
  </script>
</body>
</html>`;
}

/**
 * Measures every visual line & image element in an offscreen 364px pure container
 * to compute smart slices for ANY ratio (3:4, 2:3, 10:16, 9:15, 9:16),
 * optionally keeping Page 1 as a 3:4 Xiaohongshu cover while subsequent pages use bodyRatio!
 */
export function measureAndComputeSmartSlices(note, prefs, padY = 18, options = {}) {
  const scaleRatio = (prefs.fontScalePercent || 110) / 100;
  const bodyRatioKey = options.bodyRatioKey || prefs.smartBodyRatio || "9:15";
  const cover34 = options.cover34 !== undefined ? Boolean(options.cover34) : prefs.smartCover34 !== false;

  // Create invisible 364px measurement host with exact export CSS
  let host = document.getElementById("__xhs_measure_host");
  if (!host) {
    host = document.createElement("div");
    host.id = "__xhs_measure_host";
    host.style.cssText =
      "position:fixed;left:-9999px;top:0;width:364px;visibility:hidden;pointer-events:none;z-index:-1;";
    document.body.appendChild(host);
  }

  let styleTag = document.getElementById("__xhs_pure_preview_style");
  if (!styleTag) {
    styleTag = document.createElement("style");
    styleTag.id = "__xhs_pure_preview_style";
    document.head.appendChild(styleTag);
  }
  styleTag.textContent = getPureExportCSS(scaleRatio)
    .replace(/html,\s*body\s*\{[^}]*\}/g, "");

  host.innerHTML = buildPureNoteInnerHTML(note, prefs);
  const docEl = host.querySelector(".pure-note-doc");
  const baseRect = docEl.getBoundingClientRect();
  const totalHeight = Math.max(1, docEl.scrollHeight);

  // Collect atomic vertical intervals (every rendered line of text, timestamp, and image)
  const atoms = [];

  const tsEl = docEl.querySelector(".pure-timestamp-wrap");
  if (tsEl) {
    const r = tsEl.getBoundingClientRect();
    if (r.height > 0) {
      atoms.push({ top: r.top - baseRect.top, bottom: r.bottom - baseRect.top, kind: "ts" });
    }
  }

  const blockEls = docEl.querySelectorAll(".pure-block");
  blockEls.forEach((el) => {
    if (el.classList.contains("pure-image-row")) {
      const vp = el.querySelector(".pure-image-viewport") || el;
      const r = vp.getBoundingClientRect();
      if (r.height > 0) {
        atoms.push({ top: r.top - baseRect.top, bottom: r.bottom - baseRect.top, kind: "image" });
      }
      return;
    }

    const textEl = el.classList.contains("pure-text") ? el : el.querySelector(".pure-text");
    if (!textEl) return;

    const lineRects = extractLineRects(textEl, baseRect.top);
    if (lineRects.length > 0) {
      lineRects.forEach((lr) => atoms.push({ top: lr.top, bottom: lr.bottom, kind: "line" }));
    } else {
      const r = el.getBoundingClientRect();
      if (r.height > 0) {
        atoms.push({ top: r.top - baseRect.top, bottom: r.bottom - baseRect.top, kind: "empty" });
      }
    }
  });

  atoms.sort((a, b) => a.top - b.top);

  const slices = [];
  const getPageSpec = (pageIdx) => {
    const isCover = pageIdx === 0 && cover34;
    const rKey = isCover ? "3:4" : bodyRatioKey;
    const spec = SMART_RATIOS[rKey] || SMART_RATIOS["3:4"];
    const cardHeight = CARD_WIDTH / spec.wh;
    const usableH = Math.max(80, cardHeight - padY * 2);
    return { rKey: spec.key, isCover, cardHeight, usableH };
  };

  const firstSpec = getPageSpec(0);
  if (totalHeight <= firstSpec.usableH + 2) {
    slices.push({
      y: 0,
      contentHeight: Math.min(firstSpec.usableH, totalHeight),
      padTop: padY,
      padBottom: padY,
      cardHeight: firstSpec.cardHeight,
      ratioKey: firstSpec.rKey,
      isCover: firstSpec.isCover,
      baseY: 0,
      offset: 0
    });
    return { slices, totalHeight, atoms };
  }

  let cursorY = 0;
  let guard = 0;
  while (cursorY < totalHeight - 2 && guard < 60) {
    const pageSpec = getPageSpec(slices.length);
    const { usableH, cardHeight, rKey, isCover } = pageSpec;
    guard++;
    const limitY = cursorY + usableH;

    if (limitY >= totalHeight - 1) {
      slices.push({
        y: cursorY,
        contentHeight: Math.min(usableH, totalHeight - cursorY),
        padTop: padY,
        padBottom: padY,
        cardHeight,
        ratioKey: rKey,
        isCover,
        baseY: cursorY,
        offset: 0
      });
      break;
    }

    // Find any atom straddling limitY
    const straddling = atoms.find((a) => a.top < limitY - 1 && a.bottom > limitY + 1);
    let cutY = limitY;

    if (straddling) {
      if (straddling.top > cursorY + 12) {
        const prevAtoms = atoms.filter((a) => a.bottom <= straddling.top + 1);
        const prev = prevAtoms[prevAtoms.length - 1];
        cutY = prev ? (prev.bottom + straddling.top) / 2 : straddling.top - 1;
      } else {
        cutY = limitY;
      }
    } else {
      const lastInside = [...atoms].reverse().find((a) => a.bottom <= limitY + 1);
      const nextAfter = atoms.find((a) => a.top >= limitY - 1);
      if (lastInside && nextAfter && nextAfter.top > lastInside.bottom) {
        cutY = Math.min(limitY, (lastInside.bottom + nextAfter.top) / 2);
      }
    }

    const contentHeight = Math.max(24, Math.min(usableH, cutY - cursorY));
    slices.push({
      y: cursorY,
      contentHeight,
      padTop: padY,
      padBottom: padY,
      cardHeight,
      ratioKey: rKey,
      isCover,
      baseY: cursorY,
      offset: 0
    });
    cursorY = cursorY + contentHeight;
  }

  return { slices, totalHeight, atoms };
}

function extractLineRects(textEl, baseTop) {
  const rawRects = [];
  const walker = document.createTreeWalker(textEl, NodeFilter.SHOW_TEXT);
  let node;
  while ((node = walker.nextNode())) {
    if (!node.nodeValue) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const rects = range.getClientRects();
    for (const r of rects) {
      if (r.height > 1 && r.width > 0) {
        rawRects.push({ top: r.top - baseTop, bottom: r.bottom - baseTop });
      }
    }
  }
  if (!rawRects.length) return [];

  // Merge inline fragments belonging to the same visual line
  rawRects.sort((a, b) => a.top - b.top);
  const merged = [];
  for (const r of rawRects) {
    const last = merged[merged.length - 1];
    if (last && Math.abs(r.top - last.top) < 8) {
      last.top = Math.min(last.top, r.top);
      last.bottom = Math.max(last.bottom, r.bottom);
    } else {
      merged.push({ ...r });
    }
  }
  return merged;
}

// ==================== 3:4 Export Workbench Controller ====================

export class ExportWorkbench {
  constructor({ getCurrentNote, getPrefs, onPrefsChange }) {
    this.getCurrentNote = getCurrentNote;
    this.getPrefs = getPrefs;
    this.onPrefsChange = onPrefsChange || (() => {});
    this.mode = "auto"; // "auto" | "manual" | "free"
    const p = this.getPrefs() || {};
    this.targetWidth = Number(p.exportWidth) || 1800; // Supports 1800x3000 for 9:15!
    this.smartBodyRatio = p.smartBodyRatio || "9:15";
    this.smartCover34 = p.smartCover34 !== false;
    this.marginY = 18;
    this.autoSlices = [];
    this.manualQueue = [];
    this.freeRepoByNote = new Map(); // Per-note output repository
    this.selectedRepoIds = new Set(); // Selected item IDs inside output repository
    this.lastClickedRepoIdx = null;
    this.freeBoxTop = 0; // Relative to free-long-doc (note starts at docPadTop=18)
    this.freeBoxHeight = Math.round(getCardHeightForRatio(this.smartBodyRatio));
    this.freeDocPadTop = 18;
    this.docTotalHeight = CARD_HEIGHT;
    this.atoms = [];
    this.pureInnerHTML = "";

    this.elModal = document.getElementById("export-modal");
    this.elModeAuto = document.getElementById("mode-auto-btn");
    this.elModeManual = document.getElementById("mode-manual-btn");
    this.elModeFree = document.getElementById("mode-free-btn");
    this.elAutoView = document.getElementById("export-auto-view");
    this.elManualView = document.getElementById("export-manual-view");
    this.elFreeView = document.getElementById("export-free-view");
    this.elScaleSelect = document.getElementById("export-scale-select");
    this.elMarginSelect = document.getElementById("export-margin-select");
    this.elAutoGrid = document.getElementById("auto-slices-grid");
    this.elSummary = document.getElementById("export-summary");
    this.elRatioChips = document.getElementById("smart-ratio-chips");
    this.elChkCover34 = document.getElementById("chk-smart-cover34");

    // Manual 3:4 mode elements
    this.elViewfinder = document.getElementById("manual-viewfinder");
    this.elScrollContent = document.getElementById("manual-scroll-content");
    this.elSlider = document.getElementById("manual-scroll-slider");
    this.elPosLabel = document.getElementById("manual-pos-label");
    this.elSnapChk = document.getElementById("chk-manual-snap");
    this.elQueueList = document.getElementById("manual-queue-list");
    this.elQueueCount = document.getElementById("manual-queue-count");

    // Free-height crop mode elements
    this.elFreeScrollArea = document.getElementById("free-scroll-area");
    this.elFreeWrapper = document.getElementById("free-long-wrapper");
    this.elFreeLongDoc = document.getElementById("free-long-doc");
    this.elFreeMarkers = document.getElementById("free-captured-markers");
    this.elFreeVeilTop = document.getElementById("free-veil-top");
    this.elFreeVeilBottom = document.getElementById("free-veil-bottom");
    this.elFreeCropBox = document.getElementById("free-crop-box");
    this.elFreeHandleTop = document.getElementById("free-handle-top");
    this.elFreeHandleBottom = document.getElementById("free-handle-bottom");
    this.elFreeDimBadge = document.getElementById("free-dim-badge");
    this.elFreeLockHeight = document.getElementById("chk-free-lock-height");
    this.elFreeRepoList = document.getElementById("free-repo-list");
    this.elFreeRepoCount = document.getElementById("free-repo-count");
    this.elChkRepoAll = document.getElementById("chk-repo-select-all");
    this.elRepoSelectedLabel = document.getElementById("repo-selected-label");
    this.elBtnCopyRepoSelected = document.getElementById("btn-copy-repo-selected");
    this.elBtnCopyFooter = document.getElementById("btn-copy-first");

    this.bindEvents();
  }

  bindEvents() {
    document.getElementById("btn-close-export").addEventListener("click", () => this.close());
    this.elModal.addEventListener("click", (e) => {
      if (e.target === this.elModal) this.close();
    });

    this.elModeAuto.addEventListener("click", () => this.switchMode("auto"));
    this.elModeManual.addEventListener("click", () => this.switchMode("manual"));
    this.elModeFree.addEventListener("click", () => this.switchMode("free"));

    this.elScaleSelect.value = String(this.targetWidth);
    this.elScaleSelect.addEventListener("change", () => {
      this.targetWidth = Number(this.elScaleSelect.value) || 1800;
      const p = this.getPrefs();
      if (p) p.exportWidth = this.targetWidth;
      this.onPrefsChange();
      this.renderAutoGrid();
      this.syncFreeCropGeometry();
      this.renderFreeRepo();
      this.updateSummary();
    });

    // Multi-ratio smart slicing chips & Cover 3:4 Mix toggle
    this.elRatioChips.addEventListener("click", (e) => {
      const btn = e.target.closest(".ratio-chip");
      if (!btn) return;
      const key = btn.dataset.rkey;
      if (!SMART_RATIOS[key]) return;
      this.smartBodyRatio = key;
      const p = this.getPrefs();
      if (p) p.smartBodyRatio = key;
      this.syncSmartRatioUI();
      this.onPrefsChange();
      this.recomputeAll();
    });

    this.elChkCover34.addEventListener("change", () => {
      this.smartCover34 = this.elChkCover34.checked;
      const p = this.getPrefs();
      if (p) p.smartCover34 = this.smartCover34;
      this.onPrefsChange();
      this.recomputeAll();
    });

    this.syncSmartRatioUI();

    this.elMarginSelect.addEventListener("change", () => {
      this.marginY = Number(this.elMarginSelect.value) || 18;
      this.recomputeAll();
    });

    // Free-height preset ratios
    document.querySelectorAll(".preset-chip").forEach((btn) => {
      btn.addEventListener("click", () => {
        const ratio = Number(btn.dataset.ratio) || 0.75; // width / height
        this.freeBoxHeight = Math.round(CARD_WIDTH / ratio);
        this.clampFreeBox();
        this.syncFreeCropGeometry();
        this.highlightActivePreset();
      });
    });

    // Free-height crop box drag (move entire frame / drag top edge / drag bottom edge)
    this.elFreeCropBox.addEventListener("mousedown", (e) => {
      if (e.target.closest(".free-edge-handle")) return;
      this.startFreeCropDrag(e, "move");
    });
    this.elFreeHandleTop.addEventListener("mousedown", (e) => {
      e.stopPropagation();
      this.startFreeCropDrag(e, "top");
    });
    this.elFreeHandleBottom.addEventListener("mousedown", (e) => {
      e.stopPropagation();
      this.startFreeCropDrag(e, "bottom");
    });

    // Precision nudge & back-to-top buttons
    document.getElementById("free-back-to-top").addEventListener("click", () => this.resetFreeBoxToTop());
    document.getElementById("free-nudge-up-line").addEventListener("click", () => this.nudgeFreeBox(-24));
    document.getElementById("free-nudge-up-px").addEventListener("click", () => this.nudgeFreeBox(-3));
    document.getElementById("free-nudge-down-px").addEventListener("click", () => this.nudgeFreeBox(3));
    document.getElementById("free-nudge-down-line").addEventListener("click", () => this.nudgeFreeBox(24));

    document.getElementById("btn-manual-top").addEventListener("click", () => {
      this.elViewfinder.scrollTo({ top: 0, behavior: "smooth" });
      this.elSlider.value = "0";
      this.elPosLabel.textContent = "0 pt";
    });

    // Capture current free-height frame into output repository
    document.getElementById("btn-free-capture").addEventListener("click", () => this.captureFreeFrame());
    document.getElementById("btn-clear-free-repo").addEventListener("click", () => {
      this.setCurrentFreeRepo([]);
      this.selectedRepoIds.clear();
      this.renderFreeRepo();
      this.renderFreeCapturedMarkers();
      this.updateSummary();
    });

    // Output repository: Select All checkbox
    this.elChkRepoAll.addEventListener("change", () => {
      const repo = this.getCurrentFreeRepo();
      if (this.elChkRepoAll.checked) {
        repo.forEach((item) => this.selectedRepoIds.add(item.id));
      } else {
        this.selectedRepoIds.clear();
      }
      this.syncRepoSelectionUI();
    });

    // Output repository: One-click Copy Selected (or Copy All if none selected) for WeChat
    this.elBtnCopyRepoSelected.addEventListener("click", () => this.copyFreeRepoSelection());

    // Output repository: Mouse drag marquee box-selection (框选多张图片!)
    this.elFreeRepoList.addEventListener("mousedown", (e) => {
      if (e.button !== 0) return;
      if (e.target.closest("button")) return;
      const startX = e.clientX;
      const startY = e.clientY;
      const additive = e.metaKey || e.shiftKey;
      let dragging = false;
      let marqueeEl = null;
      const initialSelected = new Set(this.selectedRepoIds);

      const onMove = (ev) => {
        const dx = ev.clientX - startX;
        const dy = ev.clientY - startY;
        if (!dragging && Math.hypot(dx, dy) > 6) {
          dragging = true;
          marqueeEl = document.createElement("div");
          marqueeEl.className = "marquee-rect";
          document.body.appendChild(marqueeEl);
        }
        if (!dragging) return;

        const left = Math.min(startX, ev.clientX);
        const top = Math.min(startY, ev.clientY);
        const width = Math.abs(dx);
        const height = Math.abs(dy);
        marqueeEl.style.left = `${left}px`;
        marqueeEl.style.top = `${top}px`;
        marqueeEl.style.width = `${width}px`;
        marqueeEl.style.height = `${height}px`;

        const boxRect = { left, top, right: left + width, bottom: top + height };
        const nextSet = additive ? new Set(initialSelected) : new Set();

        this.elFreeRepoList.querySelectorAll(".queue-card[data-repo-id]").forEach((card) => {
          const r = card.getBoundingClientRect();
          const intersects =
            r.left < boxRect.right &&
            r.right > boxRect.left &&
            r.top < boxRect.bottom &&
            r.bottom > boxRect.top;
          if (intersects) {
            nextSet.add(card.dataset.repoId);
          }
        });

        this.selectedRepoIds = nextSet;
        this.syncRepoSelectionUI();
      };

      const onUp = () => {
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
        if (marqueeEl) {
          marqueeEl.remove();
          // Suppress the immediate click toggle after finishing a marquee drag
          this._justMarqueeDragged = true;
          setTimeout(() => { this._justMarqueeDragged = false; }, 50);
        }
      };

      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
    });

    // Keyboard shortcuts while free-height tab is active (ArrowUp/Down nudge, Space capture, Cmd+A select all, Cmd+C copy)
    document.addEventListener("keydown", (e) => {
      if (!this.isOpen() || this.mode !== "free") return;
      if (e.target.tagName === "INPUT" || e.target.tagName === "SELECT") return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "a") {
        e.preventDefault();
        const repo = this.getCurrentFreeRepo();
        repo.forEach((it) => this.selectedRepoIds.add(it.id));
        this.syncRepoSelectionUI();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "c") {
        e.preventDefault();
        this.copyFreeRepoSelection();
        return;
      }
      if ((e.metaKey && e.key === "ArrowUp") || e.key === "Home") {
        e.preventDefault();
        this.resetFreeBoxToTop();
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        this.nudgeFreeBox(e.shiftKey ? -24 : -3);
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        this.nudgeFreeBox(e.shiftKey ? 24 : 3);
      } else if (e.key === " ") {
        e.preventDefault();
        this.captureFreeFrame();
      }
    });

    // Native macOS Cmd+C menu bridge when in Free-Height Repository mode
    document.addEventListener("copy", (e) => {
      if (!this.isOpen() || this.mode !== "free") return;
      const selText = window.getSelection()?.toString() || "";
      if (selText.length > 0) return;
      e.preventDefault();
      this.copyFreeRepoSelection();
    });

    document.getElementById("btn-reset-auto-slices").addEventListener("click", () => {
      this.recomputeAll();
      showToast("已重置全部自动分页");
    });

    // Manual sliding sync
    const VF_SCALE = 348 / CARD_WIDTH;
    this.elViewfinder.addEventListener("scroll", () => {
      const docY = this.elViewfinder.scrollTop / VF_SCALE;
      this.elSlider.value = Math.round(docY);
      this.elPosLabel.textContent = `${Math.round(docY)} pt`;
    });

    this.elSlider.addEventListener("input", () => {
      const docY = Number(this.elSlider.value) || 0;
      this.elViewfinder.scrollTop = docY * VF_SCALE;
      this.elPosLabel.textContent = `${Math.round(docY)} pt`;
    });

    document.getElementById("btn-capture-frame").addEventListener("click", () => this.captureManualFrame());
    document.getElementById("btn-autofill-manual").addEventListener("click", () => {
      this.manualQueue = this.autoSlices.map((s) => ({ ...s }));
      this.renderManualQueue();
      this.updateSummary();
      showToast(`已按智能分页加入 ${this.manualQueue.length} 张`);
    });
    document.getElementById("btn-clear-queue").addEventListener("click", () => {
      this.manualQueue = [];
      this.renderManualQueue();
      this.updateSummary();
    });

    document.getElementById("btn-copy-first").addEventListener("click", () => {
      if (this.mode === "free") {
        this.copyFreeRepoSelection();
      } else {
        this.runExport("clipboard", null);
      }
    });
    document.getElementById("btn-do-export").addEventListener("click", () => this.runExport("folder"));
  }

  syncSmartRatioUI() {
    if (this.elRatioChips) {
      this.elRatioChips.querySelectorAll(".ratio-chip").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.rkey === this.smartBodyRatio);
      });
    }
    if (this.elChkCover34) {
      this.elChkCover34.checked = Boolean(this.smartCover34);
    }
    if (this.elScaleSelect) {
      this.elScaleSelect.value = String(this.targetWidth);
    }
  }

  open() {
    const p = this.getPrefs() || {};
    this.targetWidth = Number(p.exportWidth) || this.targetWidth || 1800;
    this.smartBodyRatio = p.smartBodyRatio || this.smartBodyRatio || "9:15";
    this.smartCover34 = p.smartCover34 !== undefined ? Boolean(p.smartCover34) : true;
    this.syncSmartRatioUI();
    this.elModal.classList.remove("hidden");
    this.recomputeAll();
  }

  close() {
    this.elModal.classList.add("hidden");
  }

  isOpen() {
    return !this.elModal.classList.contains("hidden");
  }

  switchMode(mode) {
    this.mode = mode;
    this.elModeAuto.classList.toggle("active", mode === "auto");
    this.elModeManual.classList.toggle("active", mode === "manual");
    this.elModeFree.classList.toggle("active", mode === "free");
    this.elAutoView.classList.toggle("hidden", mode !== "auto");
    this.elManualView.classList.toggle("hidden", mode !== "manual");
    this.elFreeView.classList.toggle("hidden", mode !== "free");
    if (mode === "manual") {
      this.setupManualViewfinder();
      this.renderManualQueue();
    } else if (mode === "free") {
      this.setupFreeCropStage();
      this.renderFreeRepo();
    }
    this.updateSummary();
  }

  recomputeAll() {
    const note = this.getCurrentNote();
    const prefs = this.getPrefs();
    if (!note) return;

    this.pureInnerHTML = buildPureNoteInnerHTML(note, prefs);
    const { slices, totalHeight, atoms } = measureAndComputeSmartSlices(note, prefs, this.marginY, {
      bodyRatioKey: this.smartBodyRatio,
      cover34: this.smartCover34
    });
    this.autoSlices = slices;
    this.docTotalHeight = totalHeight;
    this.atoms = atoms;

    this.renderAutoGrid();
    if (this.mode === "manual") {
      this.setupManualViewfinder();
      this.renderManualQueue();
    } else if (this.mode === "free") {
      this.setupFreeCropStage();
      this.renderFreeRepo();
    }
    this.updateSummary();
  }

  renderAutoGrid() {
    this.elAutoGrid.innerHTML = "";
    this.autoSlices.forEach((slice, idx) => {
      const cardH = Number(slice.cardHeight) || CARD_HEIGHT;
      const pxW = this.targetWidth;
      const pxH = Math.round((pxW * cardH) / CARD_WIDTH);
      const rLabel = slice.ratioKey || "3:4";
      const badgeText = slice.isCover ? `首页封面 ${rLabel}` : `内页 ${rLabel}`;
      const badgeClass = slice.isCover ? "slice-badge cover-tag" : "slice-badge";

      const card = document.createElement("div");
      card.className = "slice-card";
      card.innerHTML = `
        <div class="slice-card-top">
          <span>第 ${idx + 1} 张</span>
          <span class="${badgeClass}">${badgeText}</span>
        </div>
        <div class="slice-preview-box" style="aspect-ratio:${CARD_WIDTH} / ${cardH};">
          <div class="slice-preview-scaler" style="height:${cardH}px;">
            <div class="slice-preview-clip">
              <div class="slice-preview-inner">${this.pureInnerHTML}</div>
            </div>
          </div>
        </div>
        <div class="slice-dim-foot">${pxW} × ${pxH} px</div>
        <div class="slice-card-controls">
          <button class="nudge-btn" data-act="up" title="画面内容上移（向下多看半行）">▲ 下挪</button>
          <button class="nudge-btn" data-act="down" title="画面内容下移（向上回看半行）">▼ 上挪</button>
          <button class="nudge-btn" data-act="copy" title="复制这一张并打开微信粘贴">复制贴微信</button>
        </div>
      `;

      const box = card.querySelector(".slice-preview-box");
      const scaler = card.querySelector(".slice-preview-scaler");
      const clip = card.querySelector(".slice-preview-clip");
      const inner = card.querySelector(".slice-preview-inner");

      const applySliceTransform = () => {
        const boxW = box.clientWidth || 204;
        const factor = boxW / CARD_WIDTH;
        scaler.style.transform = `scale(${factor})`;
        clip.style.top = `${slice.padTop}px`;
        clip.style.height = `${slice.contentHeight}px`;
        inner.style.transform = `translateY(${-slice.y}px)`;
      };

      card.querySelector('[data-act="up"]').addEventListener("click", () => {
        slice.y = Math.min(Math.max(0, this.docTotalHeight - 60), slice.y + 12);
        applySliceTransform();
      });
      card.querySelector('[data-act="down"]').addEventListener("click", () => {
        slice.y = Math.max(0, slice.y - 12);
        applySliceTransform();
      });
      card.querySelector('[data-act="copy"]').addEventListener("click", () => {
        this.runExport("clipboard", idx);
      });

      this.elAutoGrid.appendChild(card);
      requestAnimationFrame(applySliceTransform);
    });
  }

  setupManualViewfinder() {
    const VF_SCALE = 348 / CARD_WIDTH;
    this.elScrollContent.innerHTML = `<div style="padding-top:${this.marginY}px;padding-bottom:${CARD_HEIGHT * 0.65}px;">${this.pureInnerHTML}</div>`;
    const maxDocScroll = Math.max(0, Math.ceil(this.docTotalHeight - (CARD_HEIGHT - this.marginY * 2) + 80));
    this.elSlider.max = String(maxDocScroll);
    this.elScrollContent.style.height = `${(this.docTotalHeight + CARD_HEIGHT * 0.65 + this.marginY) * VF_SCALE}px`;
  }

  captureManualFrame() {
    const VF_SCALE = 348 / CARD_WIDTH;
    const rawDocY = this.elViewfinder.scrollTop / VF_SCALE;
    const usableH = CARD_HEIGHT - this.marginY * 2;

    let startY = rawDocY;
    let contentH = usableH;

    if (this.elSnapChk.checked && this.atoms.length) {
      // Snap startY to avoid cutting top line in half
      const topCut = this.atoms.find((a) => a.top < startY && a.bottom > startY + 2);
      if (topCut) startY = topCut.top;

      // Snap bottom so we don't slice bottom line in half
      const limitY = startY + usableH;
      const botCut = this.atoms.find((a) => a.top < limitY - 1 && a.bottom > limitY + 1);
      if (botCut && botCut.top > startY + 24) {
        contentH = Math.max(24, botCut.top - startY - 1);
      }
    }

    this.manualQueue.push({
      y: Math.max(0, startY),
      contentHeight: Math.min(usableH, contentH),
      padTop: this.marginY,
      padBottom: this.marginY
    });

    this.renderManualQueue();
    this.updateSummary();
    showToast(`已定格第 ${this.manualQueue.length} 张 3:4 页面`);

    // Smoothly advance viewfinder to the next line for effortless continuous framing
    const nextY = startY + contentH;
    this.elViewfinder.scrollTo({ top: nextY * VF_SCALE, behavior: "smooth" });
  }

  renderManualQueue() {
    this.elQueueCount.textContent = String(this.manualQueue.length);
    if (!this.manualQueue.length) {
      this.elQueueList.innerHTML = `<div class="empty-list-hint" style="grid-column:1/-1;">在左侧滑动画面后点击「定格这一页」即可加入导出队列</div>`;
      return;
    }

    this.elQueueList.innerHTML = "";
    this.manualQueue.forEach((slice, idx) => {
      const cardH = Number(slice.cardHeight) || CARD_HEIGHT;
      const card = document.createElement("div");
      card.className = "queue-card";
      card.innerHTML = `
        <div class="queue-card-bar">
          <span>图 ${idx + 1}</span>
          <div class="queue-card-actions">
            <button data-qact="locate" title="回到该位置">定位</button>
            <button data-qact="del" class="del" title="移除">×</button>
          </div>
        </div>
        <div class="slice-preview-box" style="aspect-ratio:${CARD_WIDTH} / ${cardH};">
          <div class="slice-preview-scaler" style="height:${cardH}px;">
            <div class="slice-preview-clip">
              <div class="slice-preview-inner">${this.pureInnerHTML}</div>
            </div>
          </div>
        </div>
      `;
      const box = card.querySelector(".slice-preview-box");
      const scaler = card.querySelector(".slice-preview-scaler");
      const clip = card.querySelector(".slice-preview-clip");
      const inner = card.querySelector(".slice-preview-inner");

      card.querySelector('[data-qact="locate"]').addEventListener("click", () => {
        const VF_SCALE = 348 / CARD_WIDTH;
        this.elViewfinder.scrollTo({ top: slice.y * VF_SCALE, behavior: "smooth" });
      });
      card.querySelector('[data-qact="del"]').addEventListener("click", () => {
        this.manualQueue.splice(idx, 1);
        this.renderManualQueue();
        this.updateSummary();
      });

      this.elQueueList.appendChild(card);
      requestAnimationFrame(() => {
        const boxW = box.clientWidth || 135;
        scaler.style.transform = `scale(${boxW / CARD_WIDTH})`;
        clip.style.top = `${slice.padTop}px`;
        clip.style.height = `${slice.contentHeight}px`;
        inner.style.transform = `translateY(${-slice.y}px)`;
      });
    });
  }

  // ==================== Mode 3: Free-Height Crop Frame & Output Repository ====================

  getCurrentFreeRepo() {
    const note = this.getCurrentNote();
    const key = note ? note.id : "_default";
    if (!this.freeRepoByNote.has(key)) this.freeRepoByNote.set(key, []);
    return this.freeRepoByNote.get(key);
  }

  setCurrentFreeRepo(list) {
    const note = this.getCurrentNote();
    const key = note ? note.id : "_default";
    this.freeRepoByNote.set(key, list);
  }

  setupFreeCropStage() {
    this.elFreeLongDoc.innerHTML = this.pureInnerHTML;
    this.clampFreeBox();
    this.syncFreeCropGeometry();
    this.renderFreeCapturedMarkers();
    this.highlightActivePreset();
  }

  getFreeWrapperHeight() {
    return Math.max(this.docTotalHeight + this.freeDocPadTop + 180, this.freeBoxHeight + 80);
  }

  clampFreeBox() {
    const wrapH = this.getFreeWrapperHeight();
    this.freeBoxHeight = Math.max(140, Math.min(920, Math.round(this.freeBoxHeight)));
    this.freeBoxTop = Math.max(0, Math.min(Math.max(0, wrapH - this.freeBoxHeight), Math.round(this.freeBoxTop)));
  }

  syncFreeCropGeometry() {
    if (!this.elFreeCropBox) return;
    const wrapH = this.getFreeWrapperHeight();
    this.elFreeWrapper.style.height = `${wrapH}px`;
    this.clampFreeBox();

    const top = this.freeBoxTop;
    const h = this.freeBoxHeight;
    const bottom = top + h;

    this.elFreeCropBox.style.top = `${top}px`;
    this.elFreeCropBox.style.height = `${h}px`;

    this.elFreeVeilTop.style.top = "0px";
    this.elFreeVeilTop.style.height = `${top}px`;

    this.elFreeVeilBottom.style.top = `${bottom}px`;
    this.elFreeVeilBottom.style.height = `${Math.max(0, wrapH - bottom)}px`;

    const pxW = this.targetWidth;
    const pxH = Math.round((pxW * h) / CARD_WIDTH);
    const ratioH = ((h / CARD_WIDTH) * 3).toFixed(1);
    this.elFreeDimBadge.textContent = `比例 3 : ${ratioH} · ${pxW} × ${pxH} px`;
  }

  highlightActivePreset() {
    document.querySelectorAll(".preset-chip").forEach((btn) => {
      const ratio = Number(btn.dataset.ratio) || 0.75;
      const expectedH = CARD_WIDTH / ratio;
      btn.classList.toggle("active", Math.abs(this.freeBoxHeight - expectedH) <= 6);
    });
  }

  startFreeCropDrag(downEvent, kind) {
    downEvent.preventDefault();
    const startY = downEvent.clientY;
    const origTop = this.freeBoxTop;
    const origH = this.freeBoxHeight;
    const wrapH = this.getFreeWrapperHeight();

    const onMove = (e) => {
      const dy = e.clientY - startY;
      if (kind === "move") {
        this.freeBoxTop = Math.max(0, Math.min(wrapH - origH, origTop + dy));
      } else if (kind === "top") {
        // Dragging top edge freely adjusts top trim & frame height (like iOS screenshot crop)
        const maxTop = origTop + origH - 140;
        const nextTop = Math.max(0, Math.min(maxTop, origTop + dy));
        this.freeBoxTop = nextTop;
        this.freeBoxHeight = Math.min(920, origH - (nextTop - origTop));
      } else if (kind === "bottom") {
        // Dragging bottom edge freely adjusts capture height
        const maxH = Math.min(920, wrapH - origTop);
        this.freeBoxHeight = Math.max(140, Math.min(maxH, origH + dy));
      }
      this.syncFreeCropGeometry();
      this.highlightActivePreset();
    };

    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }

  resetFreeBoxToTop() {
    this.freeBoxTop = 0;
    this.clampFreeBox();
    this.syncFreeCropGeometry();
    this.elFreeScrollArea.scrollTo({ top: 0, behavior: "smooth" });
  }

  nudgeFreeBox(deltaY) {
    this.freeBoxTop += deltaY;
    this.clampFreeBox();
    this.syncFreeCropGeometry();
    this.scrollFreeBoxIntoView();
  }

  scrollFreeBoxIntoView() {
    const area = this.elFreeScrollArea;
    const boxTop = this.freeBoxTop + 18;
    const boxBottom = boxTop + this.freeBoxHeight;
    if (boxTop < area.scrollTop + 20) {
      area.scrollTo({ top: Math.max(0, boxTop - 30), behavior: "smooth" });
    } else if (boxBottom > area.scrollTop + area.clientHeight - 20) {
      area.scrollTo({ top: Math.max(0, boxBottom - area.clientHeight + 40), behavior: "smooth" });
    }
  }

  captureFreeFrame() {
    const repo = this.getCurrentFreeRepo();
    // Compute exact document slice matching what is visible inside freeBoxTop .. freeBoxTop + freeBoxHeight
    const rawStart = this.freeBoxTop - this.freeDocPadTop;
    const padTop = rawStart < 0 ? -rawStart : 0;
    const docY = Math.max(0, rawStart);
    const cardHeight = this.freeBoxHeight;
    const contentHeight = Math.max(20, cardHeight - padTop);

    repo.push({
      id: `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      boxTop: this.freeBoxTop,
      y: docY,
      padTop,
      padBottom: 0,
      contentHeight,
      cardHeight
    });

    this.renderFreeRepo();
    this.renderFreeCapturedMarkers();
    this.updateSummary();
    showToast(`已存入输出仓库第 ${repo.length} 张（${this.targetWidth}×${Math.round((this.targetWidth * cardHeight) / CARD_WIDTH)}）`);

    // Automatically advance frame by the exact same fixed height for seamless next-shot framing!
    if (this.elFreeLockHeight.checked) {
      const nextTop = this.freeBoxTop + this.freeBoxHeight;
      const maxTop = Math.max(0, this.getFreeWrapperHeight() - this.freeBoxHeight);
      if (nextTop <= maxTop + 4) {
        this.freeBoxTop = Math.min(maxTop, nextTop);
        this.syncFreeCropGeometry();
        this.scrollFreeBoxIntoView();
      }
    }
  }

  renderFreeCapturedMarkers() {
    const repo = this.getCurrentFreeRepo();
    this.elFreeMarkers.innerHTML = repo
      .map(
        (item, idx) => `
        <div class="free-captured-mark" style="top:${item.boxTop}px;height:${item.cardHeight}px;">
          <span>已存 #${idx + 1}</span>
        </div>
      `
      )
      .join("");
  }

  renderFreeRepo() {
    const repo = this.getCurrentFreeRepo();
    this.elFreeRepoCount.textContent = String(repo.length);

    // Prune stale IDs
    const validIds = new Set(repo.map((x) => x.id));
    for (const id of [...this.selectedRepoIds]) {
      if (!validIds.has(id)) this.selectedRepoIds.delete(id);
    }

    if (!repo.length) {
      this.elFreeRepoList.innerHTML = `<div class="empty-list-hint" style="grid-column:1/-1;">在左侧拖动黑框上下边定好高度，避开半行字后点击「截取这一张」存入仓库</div>`;
      this.syncRepoSelectionUI();
      return;
    }

    this.elFreeRepoList.innerHTML = "";
    repo.forEach((slice, idx) => {
      const pxW = this.targetWidth;
      const pxH = Math.round((pxW * slice.cardHeight) / CARD_WIDTH);
      const isSelected = this.selectedRepoIds.has(slice.id);
      const card = document.createElement("div");
      card.className = `queue-card repo-selectable ${isSelected ? "repo-selected" : ""}`;
      card.dataset.repoId = slice.id;
      card.innerHTML = `
        <div class="queue-card-bar">
          <span class="repo-title-wrap">
            <span class="repo-check-dot">${isSelected ? "✓" : ""}</span>
            <span>图 ${idx + 1}</span>
          </span>
          <div class="queue-card-actions">
            <button data-ract="locate" title="回到该框选位置">定位</button>
            <button data-ract="copy" title="单独复制这张图">复制</button>
            <button data-ract="del" class="del" title="移除">×</button>
          </div>
        </div>
        <div class="free-preview-box" style="aspect-ratio:${CARD_WIDTH} / ${slice.cardHeight};">
          <div class="slice-preview-scaler" style="height:${slice.cardHeight}px;">
            <div class="slice-preview-clip">
              <div class="slice-preview-inner">${this.pureInnerHTML}</div>
            </div>
          </div>
        </div>
        <div class="repo-dim-sub">${pxW} × ${pxH} px</div>
      `;

      const box = card.querySelector(".free-preview-box");
      const scaler = card.querySelector(".slice-preview-scaler");
      const clip = card.querySelector(".slice-preview-clip");
      const inner = card.querySelector(".slice-preview-inner");

      // Click card to toggle selection (Shift+Click selects range!)
      card.addEventListener("click", (e) => {
        if (this._justMarqueeDragged) return;
        if (e.target.closest("button")) return;
        if (e.shiftKey && this.lastClickedRepoIdx !== null) {
          const lo = Math.min(this.lastClickedRepoIdx, idx);
          const hi = Math.max(this.lastClickedRepoIdx, idx);
          for (let i = lo; i <= hi; i++) {
            this.selectedRepoIds.add(repo[i].id);
          }
        } else {
          if (this.selectedRepoIds.has(slice.id)) {
            this.selectedRepoIds.delete(slice.id);
          } else {
            this.selectedRepoIds.add(slice.id);
          }
          this.lastClickedRepoIdx = idx;
        }
        this.syncRepoSelectionUI();
      });

      card.querySelector('[data-ract="locate"]').addEventListener("click", (e) => {
        e.stopPropagation();
        this.freeBoxTop = slice.boxTop;
        this.freeBoxHeight = slice.cardHeight;
        this.syncFreeCropGeometry();
        this.scrollFreeBoxIntoView();
      });
      card.querySelector('[data-ract="copy"]').addEventListener("click", (e) => {
        e.stopPropagation();
        this.runExport("clipboard", [slice]);
      });
      card.querySelector('[data-ract="del"]').addEventListener("click", (e) => {
        e.stopPropagation();
        this.selectedRepoIds.delete(slice.id);
        repo.splice(idx, 1);
        this.renderFreeRepo();
        this.renderFreeCapturedMarkers();
        this.updateSummary();
      });

      this.elFreeRepoList.appendChild(card);
      requestAnimationFrame(() => {
        const boxW = box.clientWidth || 135;
        scaler.style.transform = `scale(${boxW / CARD_WIDTH})`;
        clip.style.top = `${slice.padTop}px`;
        clip.style.height = `${slice.contentHeight}px`;
        inner.style.transform = `translateY(${-slice.y}px)`;
      });
    });

    this.syncRepoSelectionUI();
  }

  syncRepoSelectionUI() {
    const repo = this.getCurrentFreeRepo();
    const total = repo.length;
    const selectedCount = repo.filter((it) => this.selectedRepoIds.has(it.id)).length;

    this.elFreeRepoList.querySelectorAll(".queue-card[data-repo-id]").forEach((card) => {
      const sel = this.selectedRepoIds.has(card.dataset.repoId);
      card.classList.toggle("repo-selected", sel);
      const dot = card.querySelector(".repo-check-dot");
      if (dot) dot.textContent = sel ? "✓" : "";
    });

    this.elChkRepoAll.disabled = total === 0;
    this.elChkRepoAll.checked = total > 0 && selectedCount === total;
    this.elChkRepoAll.indeterminate = selectedCount > 0 && selectedCount < total;

    this.elRepoSelectedLabel.textContent = selectedCount > 0 ? `已选 ${selectedCount}/${total} 张` : "全选";
    this.elBtnCopyRepoSelected.disabled = total === 0;
    this.elBtnCopyRepoSelected.textContent =
      selectedCount > 0 ? `复制已选 (${selectedCount}张)` : `全选并复制 (${total}张)`;

    if (this.mode === "free" && this.elBtnCopyFooter) {
      this.elBtnCopyFooter.textContent =
        selectedCount > 0 ? `复制已选 ${selectedCount} 张 (贴微信)` : `全选复制仓库 (贴微信)`;
    }
  }

  copyFreeRepoSelection() {
    const repo = this.getCurrentFreeRepo();
    if (!repo.length) {
      showToast("输出仓库里还没有图片，请先截取至少 1 张");
      return;
    }
    const chosen = repo.filter((it) => this.selectedRepoIds.has(it.id));
    // If user didn't pick a subset, treat one-click copy as Select-All & Copy entire repository
    const targetSlices = chosen.length > 0 ? chosen : repo;
    this.runExport("clipboard", targetSlices);
  }

  getActiveSlices() {
    if (this.mode === "manual") return this.manualQueue;
    if (this.mode === "free") return this.getCurrentFreeRepo();
    return this.autoSlices;
  }

  updateSummary() {
    const list = this.getActiveSlices();
    const pxW = this.targetWidth;
    if (this.mode === "free") {
      this.syncRepoSelectionUI();
      if (!list.length) {
        const curH = Math.round((pxW * this.freeBoxHeight) / CARD_WIDTH);
        this.elSummary.textContent = `输出仓库暂无图片 · 当前框选尺寸 ${pxW} × ${curH} px（按空格键快速入库）`;
      } else {
        const firstH = Math.round((pxW * (list[0].cardHeight || CARD_HEIGHT)) / CARD_WIDTH);
        const sameAll = list.every((s) => Math.abs((s.cardHeight || CARD_HEIGHT) - (list[0].cardHeight || CARD_HEIGHT)) < 2);
        this.elSummary.textContent = sameAll
          ? `输出仓库共 ${list.length} 张 · 统一尺寸 ${pxW} × ${firstH} px 真机同款 PNG`
          : `输出仓库共 ${list.length} 张 · 自由高度 PNG（宽 ${pxW} px）`;
      }
      return;
    }
    if (this.elBtnCopyFooter) {
      this.elBtnCopyFooter.textContent = `复制全部 ${list.length} 张到剪贴板 (贴微信)`;
    }
    if (this.mode === "auto") {
      const bodyH = Math.round((pxW * getCardHeightForRatio(this.smartBodyRatio)) / CARD_WIDTH);
      if (this.smartCover34 && this.smartBodyRatio !== "3:4" && list.length > 1) {
        const coverH = Math.round((pxW * 4) / 3);
        this.elSummary.textContent = `智能生成 ${list.length} 张 · 首页封面 3:4 (${pxW}×${coverH}) + 内页 ${this.smartBodyRatio} (${pxW}×${bodyH}) 混搭`;
      } else {
        const usedRatio = this.smartCover34 && list.length === 1 ? "3:4" : this.smartBodyRatio;
        const usedH = Math.round((pxW * getCardHeightForRatio(usedRatio)) / CARD_WIDTH);
        this.elSummary.textContent = `智能生成 ${list.length} 张 · ${usedRatio} 规格 (${pxW} × ${usedH} px) 真机同款 PNG`;
      }
      return;
    }
    const pxH = Math.round((pxW * 4) / 3);
    this.elSummary.textContent = `共 ${list.length} 张 · 严格 3:4 · ${pxW} × ${pxH} px 真机同款字体 PNG`;
  }

  async runExport(targetMode, explicitTarget = null) {
    const note = this.getCurrentNote();
    const prefs = this.getPrefs();
    const allSlices = this.getActiveSlices();

    let slicesToExport;
    if (Array.isArray(explicitTarget)) {
      slicesToExport = explicitTarget;
    } else if (typeof explicitTarget === "number") {
      slicesToExport = allSlices[explicitTarget] ? [allSlices[explicitTarget]] : [];
    } else {
      slicesToExport = allSlices;
    }

    if (!slicesToExport.length) {
      showToast(this.mode === "free" ? "请先点击「截取这一张」存入输出仓库" : "请先定格至少 1 张页面再导出");
      return;
    }

    const cleanSlices = slicesToExport.map((s) => {
      const ch = Number(s.cardHeight) || CARD_HEIGHT;
      const pt = Number(s.padTop ?? (this.mode === "free" ? 0 : this.marginY));
      const pb = Number(s.padBottom ?? (this.mode === "free" ? 0 : this.marginY));
      return {
        y: Number(s.y) || 0,
        cardHeight: ch,
        contentHeight: Number(s.contentHeight) || Math.max(20, ch - pt - pb),
        padTop: pt,
        padBottom: pb
      };
    });

    const title = extractNoteTitle(note);
    const html = buildFullExportHTML(note, prefs);

    showToast(
      targetMode === "clipboard"
        ? `正在复制 ${cleanSlices.length} 张图片到剪贴板…`
        : `正在导出 ${cleanSlices.length} 张图片…`,
      4000
    );

    const res = await callNative("exportSlices", {
      html,
      slices: cleanSlices,
      targetWidth: this.targetWidth,
      title,
      mode: targetMode,
      openWeChat: targetMode === "clipboard"
    });

    if (res && res.ok) {
      if (targetMode === "clipboard") {
        showToast(
          res.openedWeChat
            ? `已复制 ${res.count} 张图片并已打开微信，直接按 ⌘V 粘贴`
            : `已复制 ${res.count} 张图片到剪贴板，可直接去微信按 ⌘V 粘贴`
        );
      } else {
        showToast(`成功导出 ${res.count} 张 PNG，已在访达中打开`);
      }
    } else if (!res?.cancelled) {
      showToast(res?.error || "导出失败，请重试");
    }
  }
}

export function extractNoteTitle(note) {
  if (!note || !note.blocks) return "红书备忘录";
  for (const b of note.blocks) {
    if (b.type !== "image" && b.html) {
      const plain = stripHTML(b.html).trim();
      if (plain) return plain.slice(0, 32);
    }
  }
  return "未命名备忘录";
}

function stripHTML(html) {
  const div = document.createElement("div");
  div.innerHTML = html;
  return div.textContent || "";
}

function escapeHTML(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function escapeAttr(str) {
  return escapeHTML(str).replace(/'/g, "&#39;");
}
