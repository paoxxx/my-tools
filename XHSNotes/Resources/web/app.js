// Main Application Controller: Folders, Notes, Authentic iPhone 16 Pro Max (110%) Editor,
// NotePro-Next Image Resize/Crop/Lock/Delete, Attachment Sidebar, Undo/Redo, Live 3:4 Guides.

import { callNative, onNativeEvent, showToast } from "./bridge.js";
import { EmojiPanel } from "./emoji-panel.js";
import {
  ExportWorkbench,
  measureAndComputeSmartSlices,
  normalizeCrop,
  extractNoteTitle,
  TEXT_COL_WIDTH
} from "./slicer.js";
import {
  parseInlineMarkdown,
  parseMarkdownLine,
  containsMarkdownSyntax,
  detectLiveBlockShortcut,
  tryLiveInlineMarkdownAtSelection
} from "./markdown.js";

const uid = () => `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

function formatNowChinese(date = new Date()) {
  const y = date.getFullYear();
  const m = date.getMonth() + 1;
  const d = date.getDate();
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  return `${y}年${m}月${d}日 ${hh}:${mm}`;
}

function formatShortTime(ts) {
  const d = new Date(ts || Date.now());
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  if (sameDay) return `${hh}:${mm}`;
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

function createDefaultState() {
  const folderId = "folder_xhs";
  const now = Date.now();
  const sampleNote = {
    id: "note_welcome",
    folderId,
    pinned: true,
    deleted: false,
    timestamp: formatNowChinese(),
    updatedAt: now,
    blocks: [
      { id: uid(), type: "text", style: "title", html: "结构化面试一对一陪练🍀" },
      { id: uid(), type: "text", style: "body", html: "一、基本情况" },
      { id: uid(), type: "text", style: "body", html: "1.已上岸，多次进面，曾获考场第一，面试实战经验丰富。" },
      { id: uid(), type: "text", style: "body", html: "2.主打极简框架与反模板高分技巧，全程结合报考地区真题精炼打磨。" },
      { id: uid(), type: "text", style: "body", html: "二、课程特色" },
      { id: uid(), type: "text", style: "body", html: "1.反模板教学：无PPT，不讲考官听腻的套路，让你的回答有逻辑、有亮点、有活人感。" },
      { id: uid(), type: "text", style: "body", html: "2.个性化指导：一对一只服务你，根据个人情况定制学习计划，哪里不会讲哪里，引导你形成自己的答题风格和竞争优势。" },
      { id: uid(), type: "text", style: "body", html: "3.全程真题练习：基础阶段采用分类真题，冲刺阶段采用考生报考地区近年真题，让练习更贴合真实考试。" },
      { id: uid(), type: "text", style: "body", html: "4.精细化批改：iPad板书拆解框架、答题录音转文字、现场回放点评和示范作答等等，让每一次练习都有提升方向。" },
      { id: uid(), type: "text", style: "body", html: "5.全真模拟考场：还原考场流程、考官视角及分段计时，兼顾答题内容与外在表现，让你既有内容，也有表现力。" },
      { id: uid(), type: "text", style: "body", html: "三、使用小贴士" },
      { id: uid(), type: "checklist", checked: true, html: "按 ⌘V 直接粘贴高清插图，选中后可缩放、无损裁切、锁定或删除" },
      { id: uid(), type: "checklist", checked: false, html: "点击底部回形针按钮使用官方最新 Emoji 图库，支持 1×/2×/3×/4× 倍数固定连输" },
      { id: uid(), type: "checklist", checked: false, html: "点击右上角「3:4 切图导出」体验智能自动切图或滑动手动定页，输出 1320×1760 高清 PNG" }
    ]
  };

  return {
    version: 1,
    folders: [
      { id: folderId, name: "小红书笔记" },
      { id: "folder_draft", name: "草稿箱" }
    ],
    notes: [sampleNote],
    selectedFolderId: "all",
    selectedNoteId: sampleNote.id,
    prefs: {
      prefsVersion: 2,
      fontScalePercent: 110, // iPhone 16 Pro Max 110% text size
      showTimestamp: false,  // Hidden on canvas by default; displayed in left notes list
      showGuides: true,
      leftOpen: true,
      rightOpen: true,
      emojiMultiplier: 1,
      emojiMultiplierLocked: false,
      smartBodyRatio: "9:15", // Default smart multi-ratio body (1800x3000)
      smartCover34: true,     // Page 1 cover 3:4 + Body 9:15 mix
      exportWidth: 1800,
      recentEmojis: ["🍀", "✨", "🔥", "📌", "✅", "💡", "👇", "🌟"]
    }
  };
}

class XHSNotesApp {
  constructor() {
    this.state = createDefaultState();
    this.selectedImageId = null;
    this.croppingImageId = null;
    this.cropDraft = null;
    this.activeTextBlockId = null;
    this.lastCaretInfo = null;
    this.searchQuery = "";
    this.saveTimer = null;
    this.guideTimer = null;
    this.undoStack = [];
    this.redoStack = [];
    this.lastTypingUndoAt = 0;
    this.hoveredParaBlockId = null;
    this.isPointerDraggingBlock = false;
    this.enableParaDragHandle = false; // Temporarily hidden to prevent accidental drags; set true to re-enable

    this.init();
  }

  async init() {
    await this.loadPersistedState();
    this.cacheDOM();
    this.bindGlobalEvents();
    this.updateIOSClock();
    setInterval(() => this.updateIOSClock(), 20000);

    this.emojiPanel = new EmojiPanel({
      prefs: this.state.prefs,
      onInsertEmoji: (str) => this.insertTextAtCursor(str),
      onPrefsChange: () => this.scheduleSave()
    });

    this.exportWorkbench = new ExportWorkbench({
      getCurrentNote: () => this.getCurrentNote(),
      getPrefs: () => this.state.prefs,
      onPrefsChange: () => {
        this.scheduleGuidesRefresh();
        this.scheduleSave();
      }
    });

    this.applyPrefsUI();
    this.renderAll();

    // Allow native Cmd+R restart to flush latest edits immediately to disk
    window.__flushSaveNow = () => {
      clearTimeout(this.saveTimer);
      callNative("saveState", { raw: JSON.stringify(this.state) });
    };
  }

  async loadPersistedState() {
    try {
      const res = await callNative("loadState");
      if (res && res.ok && res.raw) {
        const parsed = JSON.parse(res.raw);
        if (parsed && Array.isArray(parsed.notes) && Array.isArray(parsed.folders)) {
          const mergedPrefs = {
            ...createDefaultState().prefs,
            ...(parsed.prefs || {})
          };
          // Migrate v1 -> v2: hide top timestamp by default so title starts cleanly at top
          if (!parsed.prefs || (parsed.prefs.prefsVersion || 1) < 2) {
            mergedPrefs.showTimestamp = false;
            mergedPrefs.prefsVersion = 2;
          }
          this.state = {
            ...createDefaultState(),
            ...parsed,
            prefs: mergedPrefs
          };
        }
      }
    } catch (err) {
      console.warn("Could not parse saved state, using defaults:", err);
    }
  }

  scheduleSave() {
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      callNative("saveState", { raw: JSON.stringify(this.state) });
    }, 280);
  }

  pushUndoSnapshot() {
    const note = this.getCurrentNote();
    if (!note) return;
    const snap = JSON.stringify({ id: note.id, timestamp: note.timestamp, blocks: note.blocks });
    if (this.undoStack[this.undoStack.length - 1] === snap) return;
    this.undoStack.push(snap);
    if (this.undoStack.length > 60) this.undoStack.shift();
    this.redoStack = [];
  }

  undo() {
    const note = this.getCurrentNote();
    if (!note || !this.undoStack.length) {
      showToast("没有可撤销的操作");
      return;
    }
    const currentSnap = JSON.stringify({ id: note.id, timestamp: note.timestamp, blocks: note.blocks });
    const prevSnap = this.undoStack.pop();
    const parsed = JSON.parse(prevSnap);
    if (parsed.id !== note.id) return;
    this.redoStack.push(currentSnap);
    note.timestamp = parsed.timestamp;
    note.blocks = parsed.blocks;
    note.updatedAt = Date.now();
    this.selectedImageId = null;
    this.croppingImageId = null;
    this.renderEditor();
    this.renderNotesList();
    this.scheduleSave();
  }

  redo() {
    const note = this.getCurrentNote();
    if (!note || !this.redoStack.length) {
      showToast("没有可重做的操作");
      return;
    }
    const currentSnap = JSON.stringify({ id: note.id, timestamp: note.timestamp, blocks: note.blocks });
    const nextSnap = this.redoStack.pop();
    const parsed = JSON.parse(nextSnap);
    if (parsed.id !== note.id) return;
    this.undoStack.push(currentSnap);
    note.timestamp = parsed.timestamp;
    note.blocks = parsed.blocks;
    note.updatedAt = Date.now();
    this.renderEditor();
    this.renderNotesList();
    this.scheduleSave();
  }

  cacheDOM() {
    this.elLeftSidebar = document.getElementById("left-sidebar");
    this.elRightSidebar = document.getElementById("right-sidebar");
    this.elFolderList = document.getElementById("folder-list");
    this.elNotesList = document.getElementById("notes-list");
    this.elFolderTitle = document.getElementById("current-folder-title");
    this.elNotesCount = document.getElementById("notes-count");
    this.elNavFolderName = document.getElementById("ios-nav-folder-name");
    this.elNoteSearch = document.getElementById("note-search-input");

    this.elCanvas = document.getElementById("note-canvas");
    this.elViewport = document.getElementById("note-scroll-viewport");
    this.elGuides = document.getElementById("slice-guides-overlay");
    this.elLivePageCount = document.getElementById("live-page-count");
    this.elTimestampWrap = document.getElementById("note-timestamp-wrap");
    this.elTimestamp = document.getElementById("note-timestamp");
    this.elBlocks = document.getElementById("note-blocks");
    this.elParaDragHandle = document.getElementById("para-drag-handle");
    this.elDropIndicator = document.getElementById("block-drop-indicator");
    this.elFormatPop = document.getElementById("format-popover");
    this.elMorePop = document.getElementById("ios-more-popover");
    this.elContextMenu = document.getElementById("context-menu");

    this.elBtnLeft = document.getElementById("btn-toggle-left");
    this.elBtnRight = document.getElementById("btn-toggle-right");
    this.elBtnGuides = document.getElementById("btn-toggle-guides");
    this.elTbAttachment = document.getElementById("tb-attachment");
    this.elTbFormat = document.getElementById("tb-format");
    this.elSpecBadge = document.getElementById("spec-badge");
    this.elSideFontVal = document.getElementById("side-font-val");
    this.elChkTimestamp = document.getElementById("chk-show-timestamp");
    this.elChkGuides = document.getElementById("chk-show-guides");
    this.elPopTsState = document.getElementById("pop-ts-state");
    this.elMediaImgList = document.getElementById("media-img-list");
    this.elMediaImgCount = document.getElementById("media-img-count");
  }

  updateIOSClock() {
    const el = document.getElementById("ios-clock");
    if (!el) return;
    const d = new Date();
    el.textContent = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  }

  getCurrentNote() {
    return this.state.notes.find((n) => n.id === this.state.selectedNoteId) || null;
  }

  getFolderDisplayName(folderId) {
    if (folderId === "all") return "iCloud全部备忘录";
    if (folderId === "trash") return "最近删除";
    const f = this.state.folders.find((x) => x.id === folderId);
    return f ? f.name : "iCloud全部备忘录";
  }

  // ==================== Event Bindings ====================

  bindGlobalEvents() {
    // Topbar toggles
    this.elBtnLeft.addEventListener("click", () => this.toggleLeftSidebar());
    document.getElementById("ios-back-btn").addEventListener("click", () => this.toggleLeftSidebar());

    this.elBtnRight.addEventListener("click", () => this.toggleRightSidebar());
    this.elTbAttachment.addEventListener("click", () => this.toggleRightSidebar());

    this.elBtnGuides.addEventListener("click", () => this.toggleGuides());

    document.getElementById("btn-new-note-top").addEventListener("click", () => this.createNewNote());
    document.getElementById("tb-compose").addEventListener("click", () => this.createNewNote());

    document.getElementById("btn-open-export").addEventListener("click", () => this.openExport());
    document.getElementById("ios-share-btn").addEventListener("click", () => this.openExport());

    // Add Folder
    document.getElementById("btn-add-folder").addEventListener("click", async () => {
      const name = await this.openPrompt("新建文件夹", "", "例如：干货分享 / 面试复盘");
      if (!name) return;
      const folder = { id: `folder_${uid()}`, name: name.trim() };
      this.state.folders.push(folder);
      this.state.selectedFolderId = folder.id;
      this.renderFolders();
      this.renderNotesList();
      this.scheduleSave();
    });

    // Note Search
    this.elNoteSearch.addEventListener("input", () => {
      this.searchQuery = this.elNoteSearch.value.trim().toLowerCase();
      this.renderNotesList();
    });

    // iOS More Menu
    document.getElementById("ios-more-btn").addEventListener("click", (e) => {
      e.stopPropagation();
      this.elMorePop.classList.toggle("hidden");
    });

    document.getElementById("pop-toggle-timestamp").addEventListener("click", () => {
      this.state.prefs.showTimestamp = !this.state.prefs.showTimestamp;
      this.applyPrefsUI();
      this.scheduleSave();
      this.elMorePop.classList.add("hidden");
    });
    document.getElementById("pop-refresh-timestamp").addEventListener("click", () => {
      const note = this.getCurrentNote();
      if (!note) return;
      note.timestamp = formatNowChinese();
      this.elTimestamp.textContent = note.timestamp;
      this.scheduleSave();
      this.elMorePop.classList.add("hidden");
      showToast("已更新为当前日期时间");
    });
    document.getElementById("pop-pin-note").addEventListener("click", () => {
      const note = this.getCurrentNote();
      if (!note) return;
      note.pinned = !note.pinned;
      this.renderNotesList();
      this.scheduleSave();
      this.elMorePop.classList.add("hidden");
    });
    document.getElementById("pop-duplicate-note").addEventListener("click", () => {
      const note = this.getCurrentNote();
      if (note) this.duplicateNote(note.id);
      this.elMorePop.classList.add("hidden");
    });
    document.getElementById("pop-delete-note").addEventListener("click", () => {
      const note = this.getCurrentNote();
      if (note) this.deleteNote(note.id);
      this.elMorePop.classList.add("hidden");
    });

    // Timestamp inline edit
    this.elTimestamp.addEventListener("input", () => {
      const note = this.getCurrentNote();
      if (!note) return;
      note.timestamp = this.elTimestamp.textContent || "";
      this.scheduleSave();
    });

    // Bottom button #1: Checklist toggle
    document.getElementById("tb-checklist").addEventListener("mousedown", (e) => e.preventDefault());
    document.getElementById("tb-checklist").addEventListener("click", () => this.toggleCurrentChecklist());

    // Bottom button #3: Format bar toggle
    this.elTbFormat.addEventListener("mousedown", (e) => e.preventDefault());
    this.elTbFormat.addEventListener("click", (e) => {
      e.stopPropagation();
      this.elFormatPop.classList.toggle("hidden");
      this.elTbFormat.classList.toggle("active", !this.elFormatPop.classList.contains("hidden"));
    });

    this.elFormatPop.addEventListener("mousedown", (e) => e.preventDefault());
    this.elFormatPop.addEventListener("click", (e) => {
      const styleBtn = e.target.closest("[data-block-style]");
      if (styleBtn) {
        this.applyBlockStyle(styleBtn.dataset.blockStyle);
        return;
      }
      const inlineBtn = e.target.closest("[data-inline]");
      if (inlineBtn) {
        document.execCommand(inlineBtn.dataset.inline, false, null);
        this.syncActiveBlockFromDOM();
        return;
      }
    });

    document.getElementById("fmt-highlight").addEventListener("click", () => this.toggleSelectionHighlight());
    document.getElementById("fmt-convert-md").addEventListener("click", () => this.convertWholeNoteMarkdown());
    document.getElementById("side-font-minus").addEventListener("click", () => this.adjustFontScale(-5));
    document.getElementById("side-font-plus").addEventListener("click", () => this.adjustFontScale(5));
    document.getElementById("side-font-reset").addEventListener("click", () => this.setFontScale(110));

    this.elChkTimestamp.addEventListener("change", () => {
      this.state.prefs.showTimestamp = this.elChkTimestamp.checked;
      this.applyPrefsUI();
      this.scheduleSave();
    });
    this.elChkGuides.addEventListener("change", () => {
      this.state.prefs.showGuides = this.elChkGuides.checked;
      this.applyPrefsUI();
      this.scheduleSave();
    });

    // Right sidebar tabs
    document.querySelectorAll(".right-tab").forEach((tab) => {
      tab.addEventListener("click", () => {
        const target = tab.dataset.rtab;
        document.querySelectorAll(".right-tab").forEach((t) => t.classList.toggle("active", t === tab));
        document.getElementById("rtab-emoji").classList.toggle("active", target === "emoji");
        document.getElementById("rtab-media").classList.toggle("active", target === "media");
      });
    });

    // Media sidebar quick buttons
    document.getElementById("btn-paste-img").addEventListener("click", async () => {
      const res = await callNative("pasteClipboardImage");
      if (!res || !res.ok) {
        showToast("剪贴板里当前没有图片，请先截图或复制一张图片");
      }
    });
    document.getElementById("btn-pick-img").addEventListener("click", async () => {
      const res = await callNative("pickLocalImages");
      if (res && res.ok && Array.isArray(res.images) && res.images.length) {
        this.insertImageRecords(res.images);
      }
    });

    // Tap blank bottom area to focus last text block or append one
    document.getElementById("note-bottom-tap").addEventListener("click", () => {
      if (this.croppingImageId) return;
      this.clearImageSelection();
      const note = this.getCurrentNote();
      if (!note) return;
      const last = note.blocks[note.blocks.length - 1];
      if (!last || last.type === "image") {
        const nb = { id: uid(), type: "text", style: "body", html: "" };
        note.blocks.push(nb);
        this.renderEditor();
        this.focusTextBlock(nb.id, "end");
      } else {
        this.focusTextBlock(last.id, "end");
      }
    });

    // Drag and drop image files onto the iPhone canvas
    this.elViewport.addEventListener("dragover", (e) => {
      if (e.dataTransfer && Array.from(e.dataTransfer.types).includes("Files")) {
        e.preventDefault();
      }
    });
    this.elViewport.addEventListener("drop", async (e) => {
      if (!e.dataTransfer || !e.dataTransfer.files || !e.dataTransfer.files.length) return;
      const files = Array.from(e.dataTransfer.files).filter((f) => f.type.startsWith("image/"));
      if (!files.length) return;
      e.preventDefault();
      const inserted = [];
      for (const file of files) {
        const dataURL = await this.readFileAsDataURL(file);
        const res = await callNative("saveDroppedImage", { dataURL });
        if (res && res.ok && res.image) {
          inserted.push(res.image);
        } else {
          // Browser fallback
          const dims = await this.measureImageDataURL(dataURL);
          inserted.push({ id: uid(), src: dataURL, width: dims.width, height: dims.height });
        }
      }
      if (inserted.length) this.insertImageRecords(inserted);
    });

    // Global clicks to close popovers / clear image selection
    document.addEventListener("click", (e) => {
      if (!e.target.closest("#ios-more-popover") && !e.target.closest("#ios-more-btn")) {
        this.elMorePop.classList.add("hidden");
      }
      if (!e.target.closest("#format-popover") && !e.target.closest("#tb-format")) {
        this.elFormatPop.classList.add("hidden");
        this.elTbFormat.classList.remove("active");
      }
      if (!e.target.closest("#context-menu")) {
        this.elContextMenu.classList.add("hidden");
      }
      if (
        this.selectedImageId &&
        !this.croppingImageId &&
        !e.target.closest(".img-frame") &&
        !e.target.closest(".media-img-row")
      ) {
        this.clearImageSelection();
      }
    });

    // Global keyboard shortcuts
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        if (this.croppingImageId) {
          this.cancelCrop();
          return;
        }
        if (this.exportWorkbench.isOpen()) {
          this.exportWorkbench.close();
          return;
        }
        if (this.selectedImageId) {
          this.clearImageSelection();
          return;
        }
      }
      if (e.key === "Enter" && this.croppingImageId) {
        e.preventDefault();
        this.confirmCrop();
        return;
      }
      if ((e.key === "Backspace" || e.key === "Delete") && this.selectedImageId && !this.croppingImageId) {
        const active = document.activeElement;
        if (!active || !active.isContentEditable) {
          e.preventDefault();
          this.deleteImageBlock(this.selectedImageId);
          return;
        }
      }
    });

    this.bindUnifiedEditorEvents();
    this.bindParagraphHoverDragHandle();

    // Native macOS Menu & Clipboard Events
    onNativeEvent("native:insert-images", (payload) => {
      if (payload && Array.isArray(payload.images) && payload.images.length) {
        this.insertImageRecords(payload.images);
      }
    });
    onNativeEvent("menu:new-note", () => this.createNewNote());
    onNativeEvent("menu:open-export", () => this.openExport());
    onNativeEvent("menu:undo", () => this.undo());
    onNativeEvent("menu:redo", () => this.redo());
    onNativeEvent("menu:toggle-left", () => this.toggleLeftSidebar());
    onNativeEvent("menu:toggle-right", () => this.toggleRightSidebar());
    onNativeEvent("menu:toggle-guides", () => this.toggleGuides());
  }

  // ==================== Preferences & UI Sync ====================

  applyPrefsUI() {
    const p = this.state.prefs;
    const scalePct = Math.max(85, Math.min(140, Number(p.fontScalePercent) || 110));
    p.fontScalePercent = scalePct;

    document.documentElement.style.setProperty("--note-scale", String(scalePct / 100));
    this.elSpecBadge.textContent = `iPhone 16 Pro Max · 文字 ${scalePct}%`;
    this.elSideFontVal.textContent = `${scalePct}%`;

    this.elTimestampWrap.classList.toggle("hidden", p.showTimestamp === false);
    this.elChkTimestamp.checked = p.showTimestamp !== false;
    this.elPopTsState.textContent = p.showTimestamp !== false ? "开" : "关";

    this.elLeftSidebar.classList.toggle("collapsed", !p.leftOpen);
    this.elBtnLeft.classList.toggle("active", Boolean(p.leftOpen));

    this.elRightSidebar.classList.toggle("collapsed", !p.rightOpen);
    this.elBtnRight.classList.toggle("active", Boolean(p.rightOpen));
    this.elTbAttachment.classList.toggle("active", Boolean(p.rightOpen));

    this.elBtnGuides.classList.toggle("active", Boolean(p.showGuides));
    this.elChkGuides.checked = Boolean(p.showGuides);
    this.elGuides.classList.toggle("hidden", !p.showGuides);

    this.scheduleGuidesRefresh();
  }

  toggleLeftSidebar() {
    this.state.prefs.leftOpen = !this.state.prefs.leftOpen;
    this.applyPrefsUI();
    this.scheduleSave();
  }

  toggleRightSidebar() {
    this.state.prefs.rightOpen = !this.state.prefs.rightOpen;
    this.applyPrefsUI();
    this.scheduleSave();
  }

  toggleGuides() {
    this.state.prefs.showGuides = !this.state.prefs.showGuides;
    this.applyPrefsUI();
    this.scheduleSave();
  }

  adjustFontScale(delta) {
    this.setFontScale((this.state.prefs.fontScalePercent || 110) + delta);
  }

  setFontScale(val) {
    this.state.prefs.fontScalePercent = Math.max(85, Math.min(140, val));
    this.applyPrefsUI();
    this.scheduleSave();
  }

  openExport() {
    this.clearImageSelection();
    if (this.croppingImageId) this.confirmCrop();
    this.exportWorkbench.open();
  }

  // ==================== Folders & Notes List ====================

  renderAll() {
    this.renderFolders();
    this.renderNotesList();
    this.renderEditor();
  }

  renderFolders() {
    const activeNotes = this.state.notes.filter((n) => !n.deleted);
    const trashNotes = this.state.notes.filter((n) => n.deleted);

    const items = [
      { id: "all", name: "iCloud全部备忘录", icon: "📒", count: activeNotes.length, system: true },
      ...this.state.folders.map((f) => ({
        id: f.id,
        name: f.name,
        icon: "📁",
        count: activeNotes.filter((n) => n.folderId === f.id).length,
        system: false
      })),
      { id: "trash", name: "最近删除", icon: "🗑️", count: trashNotes.length, system: true }
    ];

    this.elFolderList.innerHTML = items
      .map(
        (f) => `
        <li class="folder-item ${this.state.selectedFolderId === f.id ? "active" : ""}" data-folder-id="${f.id}" data-system="${f.system ? "1" : "0"}">
          <span class="f-icon">${f.icon}</span>
          <span class="f-name">${this.escapeHTML(f.name)}</span>
          <span class="f-count">${f.count}</span>
        </li>
      `
      )
      .join("");

    this.elFolderList.querySelectorAll(".folder-item").forEach((li) => {
      li.addEventListener("click", () => {
        this.state.selectedFolderId = li.dataset.folderId;
        this.renderFolders();
        this.renderNotesList();
        const visible = this.getFilteredNotes();
        if (visible.length && !visible.some((n) => n.id === this.state.selectedNoteId)) {
          this.selectNote(visible[0].id);
        }
        this.scheduleSave();
      });

      if (li.dataset.system === "0") {
        li.addEventListener("contextmenu", (e) => {
          e.preventDefault();
          const fid = li.dataset.folderId;
          const folder = this.state.folders.find((x) => x.id === fid);
          if (!folder) return;
          this.showContextMenu(e.clientX, e.clientY, [
            {
              label: "重命名文件夹",
              action: async () => {
                const newName = await this.openPrompt("重命名文件夹", folder.name);
                if (!newName) return;
                folder.name = newName.trim();
                this.renderFolders();
                this.renderNotesList();
                this.renderEditorHeader();
                this.scheduleSave();
              }
            },
            {
              label: "删除文件夹",
              danger: true,
              action: () => {
                this.state.notes.forEach((n) => {
                  if (n.folderId === fid) n.folderId = this.state.folders[0]?.id || "all";
                });
                this.state.folders = this.state.folders.filter((x) => x.id !== fid);
                if (this.state.selectedFolderId === fid) this.state.selectedFolderId = "all";
                this.renderAll();
                this.scheduleSave();
              }
            }
          ]);
        });
      }
    });
  }

  getFilteredNotes() {
    const fid = this.state.selectedFolderId;
    let list = this.state.notes.filter((n) => {
      if (fid === "trash") return Boolean(n.deleted);
      if (n.deleted) return false;
      if (fid === "all") return true;
      return n.folderId === fid;
    });

    if (this.searchQuery) {
      list = list.filter((n) => {
        const text = (n.blocks || [])
          .filter((b) => b.type !== "image")
          .map((b) => this.stripHTML(b.html || ""))
          .join(" ")
          .toLowerCase();
        return text.includes(this.searchQuery);
      });
    }

    list.sort((a, b) => {
      if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
      return (b.updatedAt || 0) - (a.updatedAt || 0);
    });
    return list;
  }

  renderNotesList() {
    const folderName = this.getFolderDisplayName(this.state.selectedFolderId);
    this.elFolderTitle.textContent = folderName;
    this.renderEditorHeader();

    const list = this.getFilteredNotes();
    this.elNotesCount.textContent = String(list.length);

    if (!list.length) {
      this.elNotesList.innerHTML = `<div class="empty-list-hint">${
        this.state.selectedFolderId === "trash" ? "最近删除是空的" : "暂无备忘录，点击左上角「新建」开始写作"
      }</div>`;
      return;
    }

    this.elNotesList.innerHTML = list
      .map((n) => {
        const title = extractNoteTitle(n);
        const excerpt = this.extractNoteExcerpt(n);
        const firstImg = (n.blocks || []).find((b) => b.type === "image");
        const imgCount = (n.blocks || []).filter((b) => b.type === "image").length;
        const charCount = (n.blocks || [])
          .filter((b) => b.type !== "image")
          .map((b) => this.stripHTML(b.html || "").replace(/\s+/g, ""))
          .join("").length;
        const fullTime = n.timestamp || formatNowChinese(new Date(n.updatedAt || Date.now()));
        return `
          <div class="note-card ${n.id === this.state.selectedNoteId ? "active" : ""}" data-note-id="${n.id}">
            <div class="note-card-main">
              <div class="note-card-title">
                ${n.pinned ? `<span class="pin-dot">📌</span>` : ""}
                <span>${this.escapeHTML(title)}</span>
              </div>
              <div class="note-card-meta">
                <span class="note-card-excerpt">${this.escapeHTML(excerpt || "无附加正文")}</span>
              </div>
              <div class="note-card-time-row">
                <span>${this.escapeHTML(fullTime)}</span>
                <span class="note-card-stats">
                  <span class="note-stat-tag">${charCount}字</span>
                  ${imgCount > 0 ? `<span class="note-stat-tag">${imgCount}图</span>` : ""}
                </span>
              </div>
            </div>
            ${firstImg ? `<img class="note-card-thumb" src="${this.escapeAttr(firstImg.src)}" />` : ""}
          </div>
        `;
      })
      .join("");

    this.elNotesList.querySelectorAll(".note-card").forEach((card) => {
      const nid = card.dataset.noteId;
      card.addEventListener("click", () => this.selectNote(nid));
      card.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        const note = this.state.notes.find((x) => x.id === nid);
        if (!note) return;
        if (note.deleted) {
          this.showContextMenu(e.clientX, e.clientY, [
            {
              label: "恢复到备忘录",
              action: () => {
                note.deleted = false;
                this.renderAll();
                this.scheduleSave();
              }
            },
            {
              label: "彻底删除",
              danger: true,
              action: () => {
                this.state.notes = this.state.notes.filter((x) => x.id !== nid);
                this.ensureSelectedNote();
                this.renderAll();
                this.scheduleSave();
              }
            }
          ]);
          return;
        }

        const moveItems = this.state.folders.map((f) => ({
          label: `移到「${f.name}」`,
          action: () => {
            note.folderId = f.id;
            this.renderFolders();
            this.renderNotesList();
            this.renderEditorHeader();
            this.scheduleSave();
            showToast(`已移动到「${f.name}」`);
          }
        }));

        this.showContextMenu(e.clientX, e.clientY, [
          {
            label: note.pinned ? "取消置顶" : "置顶备忘录",
            action: () => {
              note.pinned = !note.pinned;
              this.renderNotesList();
              this.scheduleSave();
            }
          },
          { label: "创建副本", action: () => this.duplicateNote(nid) },
          { sep: true },
          ...moveItems,
          { sep: true },
          { label: "移到最近删除", danger: true, action: () => this.deleteNote(nid) }
        ]);
      });
    });
  }

  renderEditorHeader() {
    const note = this.getCurrentNote();
    if (this.state.selectedFolderId === "all") {
      this.elNavFolderName.textContent = "iCloud全部备忘录";
    } else if (note && !note.deleted) {
      this.elNavFolderName.textContent = this.getFolderDisplayName(note.folderId);
    } else {
      this.elNavFolderName.textContent = this.getFolderDisplayName(this.state.selectedFolderId);
    }
  }

  selectNote(noteId) {
    this.state.selectedNoteId = noteId;
    this.selectedImageId = null;
    this.croppingImageId = null;
    this.undoStack = [];
    this.redoStack = [];
    this.renderNotesList();
    this.renderEditor();
    this.scheduleSave();
  }

  createNewNote() {
    if (this.state.selectedFolderId === "trash") {
      this.state.selectedFolderId = "all";
    }
    const targetFolder =
      this.state.selectedFolderId !== "all"
        ? this.state.selectedFolderId
        : this.state.folders[0]?.id || "folder_xhs";

    const titleId = uid();
    const bodyId = uid();
    const newNote = {
      id: `note_${uid()}`,
      folderId: targetFolder,
      pinned: false,
      deleted: false,
      timestamp: formatNowChinese(),
      updatedAt: Date.now(),
      blocks: [
        { id: titleId, type: "text", style: "title", html: "" },
        { id: bodyId, type: "text", style: "body", html: "" }
      ]
    };
    this.state.notes.unshift(newNote);
    this.state.selectedNoteId = newNote.id;
    this.selectedImageId = null;
    this.croppingImageId = null;
    this.undoStack = [];
    this.redoStack = [];
    this.renderAll();
    this.focusTextBlock(titleId, "start");
    this.scheduleSave();
  }

  duplicateNote(noteId) {
    const orig = this.state.notes.find((x) => x.id === noteId);
    if (!orig) return;
    const copy = JSON.parse(JSON.stringify(orig));
    copy.id = `note_${uid()}`;
    copy.pinned = false;
    copy.timestamp = formatNowChinese();
    copy.updatedAt = Date.now();
    copy.blocks.forEach((b) => (b.id = uid()));
    this.state.notes.unshift(copy);
    this.state.selectedNoteId = copy.id;
    this.renderAll();
    this.scheduleSave();
    showToast("已创建备忘录副本");
  }

  deleteNote(noteId) {
    const note = this.state.notes.find((x) => x.id === noteId);
    if (!note) return;
    if (note.deleted) {
      this.state.notes = this.state.notes.filter((x) => x.id !== noteId);
    } else {
      note.deleted = true;
      note.pinned = false;
      showToast("已移至「最近删除」");
    }
    this.ensureSelectedNote();
    this.renderAll();
    this.scheduleSave();
  }

  ensureSelectedNote() {
    const visible = this.getFilteredNotes();
    if (visible.length) {
      this.state.selectedNoteId = visible[0].id;
    } else {
      const anyActive = this.state.notes.find((n) => !n.deleted);
      if (anyActive) {
        this.state.selectedFolderId = "all";
        this.state.selectedNoteId = anyActive.id;
      } else {
        this.createNewNote();
      }
    }
  }

  // ==================== Unified Continuous iPhone Notes Editor ====================

  bindUnifiedEditorEvents() {
    // Keep active block & saved caret tracked continuously for Emoji, Format bar, and Cmd+V image insertion
    document.addEventListener("selectionchange", () => {
      if (this.isPointerDraggingBlock) return;
      const sel = window.getSelection();
      if (!sel || !sel.rangeCount) return;
      const range = sel.getRangeAt(0);
      if (!this.elBlocks.contains(range.startContainer)) return;
      const row = this.findBlockRowFromNode(range.startContainer);
      if (row && !row.classList.contains("image-block-row")) {
        this.activeTextBlockId = row.dataset.blockId || null;
        this.lastCaretInfo = {
          blockId: this.activeTextBlockId,
          range: range.cloneRange()
        };
      }
    });

    this.elBlocks.addEventListener("mousedown", (e) => {
      if (this.selectedImageId && !this.croppingImageId && !e.target.closest(".img-frame")) {
        this.clearImageSelection();
      }
    });

    this.elBlocks.addEventListener("compositionend", () => {
      const row = this.getCurrentEditableBlockRow();
      if (!row) return;
      const textHost = this.getEditableHostInRow(row);
      if (textHost && tryLiveInlineMarkdownAtSelection(textHost)) {
        this.normalizeAndSyncDOM();
        this.touchNote();
      }
    });

    this.elBlocks.addEventListener("input", (e) => {
      const now = Date.now();
      if (now - this.lastTypingUndoAt > 900) {
        this.pushUndoSnapshot();
        this.lastTypingUndoAt = now;
      }

      this.normalizeAndSyncDOM();

      if (!e.isComposing) {
        const row = this.getCurrentEditableBlockRow();
        if (row) {
          const note = this.getCurrentNote();
          const block = note?.blocks.find((b) => b.id === row.dataset.blockId);
          const textHost = this.getEditableHostInRow(row);

          if (block && textHost) {
            // 1. Live block-level Markdown shortcut (# , ## , > , - , - [ ] , etc.)
            const plainNow = textHost.textContent || "";
            const caretOff = this.getCaretPlainOffset(textHost);
            const blockRule = detectLiveBlockShortcut(plainNow, caretOff);
            if (blockRule) {
              this.applyLiveBlockMarkdown(block, textHost, blockRule);
              return;
            }

            // 2. Live inline Markdown (**bold**, *italic*, ~~strike~~, ==highlight==, `code`)
            if (tryLiveInlineMarkdownAtSelection(textHost)) {
              this.normalizeAndSyncDOM();
            }
          }
        }
      }

      this.touchNote();
    });

    // Clean plain text & Markdown auto-convert paste across single or multiple selected paragraphs
    this.elBlocks.addEventListener("paste", (e) => {
      // Browser fallback for pasted image files (native Mac Cmd+V image is intercepted in Swift)
      const items = e.clipboardData?.items;
      if (items) {
        for (const it of items) {
          if (it.type.startsWith("image/")) {
            e.preventDefault();
            const file = it.getAsFile();
            if (file) {
              this.readFileAsDataURL(file).then(async (dataURL) => {
                const res = await callNative("saveDroppedImage", { dataURL });
                if (res && res.ok && res.image) {
                  this.insertImageRecords([res.image]);
                } else {
                  const dims = await this.measureImageDataURL(dataURL);
                  this.insertImageRecords([{ id: uid(), src: dataURL, width: dims.width, height: dims.height }]);
                }
              });
            }
            return;
          }
        }
      }

      const plain = e.clipboardData?.getData("text/plain");
      if (plain == null) return;
      e.preventDefault();
      this.pushUndoSnapshot();

      const sel = window.getSelection();
      if (sel && sel.rangeCount && !sel.isCollapsed) {
        sel.getRangeAt(0).deleteContents();
        this.normalizeAndSyncDOM();
      }

      const row = this.getCurrentEditableBlockRow();
      const note = this.getCurrentNote();
      if (!note) return;
      let block = row ? note.blocks.find((b) => b.id === row.dataset.blockId) : null;
      let textHost = row ? this.getEditableHostInRow(row) : null;

      if (!block || !textHost) {
        block = note.blocks.find((b) => b.type !== "image");
        if (!block) {
          block = { id: uid(), type: "text", style: "body", html: "" };
          note.blocks.push(block);
          this.renderEditor();
        }
        this.focusTextBlock(block.id, "end");
        const r2 = this.elBlocks.querySelector(`.block-row[data-block-id="${block.id}"]`);
        textHost = r2 ? this.getEditableHostInRow(r2) : null;
      }

      const lines = plain.replace(/\r\n/g, "\n").split("\n");
      const hasMD = containsMarkdownSyntax(plain);

      if (lines.length === 1) {
        if (hasMD) {
          const isEmptyBlock = !(textHost?.textContent || "").trim();
          if (isEmptyBlock && block) {
            const parsed = parseMarkdownLine(lines[0], uid);
            block.type = parsed.type;
            if (parsed.type === "checklist") {
              block.checked = parsed.checked;
              delete block.style;
            } else {
              block.style = parsed.style;
              delete block.checked;
            }
            block.html = parsed.html;
            this.renderEditor();
            this.focusTextBlock(block.id, "end");
            this.touchNote();
          } else {
            document.execCommand("insertHTML", false, parseInlineMarkdown(lines[0]));
            this.normalizeAndSyncDOM();
            this.touchNote();
          }
          showToast("已自动应用 Markdown 格式");
        } else {
          document.execCommand("insertText", false, lines[0]);
          this.normalizeAndSyncDOM();
          this.touchNote();
        }
      } else {
        this.insertMultilineTextAtBlock(block, textHost, lines, hasMD);
      }
    });

    this.elBlocks.addEventListener("keydown", (e) => {
      if (e.isComposing) return;

      // Formatting shortcuts work across single OR multiple selected paragraphs!
      if (e.metaKey && !e.altKey) {
        const key = e.key.toLowerCase();
        if (!e.shiftKey && (key === "b" || key === "i" || key === "u")) {
          e.preventDefault();
          this.pushUndoSnapshot();
          const cmd = key === "b" ? "bold" : key === "i" ? "italic" : "underline";
          document.execCommand(cmd, false, null);
          this.normalizeAndSyncDOM();
          this.touchNote();
          return;
        }
        if (e.shiftKey && key === "x") {
          e.preventDefault();
          this.pushUndoSnapshot();
          document.execCommand("strikeThrough", false, null);
          this.normalizeAndSyncDOM();
          this.touchNote();
          return;
        }
        if (e.shiftKey && key === "h") {
          e.preventDefault();
          this.toggleSelectionHighlight();
          return;
        }
      }

      const sel = window.getSelection();
      const row = this.getCurrentEditableBlockRow();
      const note = this.getCurrentNote();
      if (!sel || !sel.rangeCount || !row || !note) return;
      const block = note.blocks.find((b) => b.id === row.dataset.blockId);
      if (!block) return;

      // Special Enter handling for Checklist blocks (authentic iOS Notes behavior)
      if (e.key === "Enter" && !e.shiftKey && block.type === "checklist") {
        e.preventDefault();
        const textHost = this.getEditableHostInRow(row);
        this.handleEnterInChecklist(block, textHost);
        return;
      }

      // Special Backspace handling at start of checklist or immediately after an image block
      if (e.key === "Backspace" && sel.isCollapsed) {
        const textHost = this.getEditableHostInRow(row);
        if (textHost && this.isCaretAtStart(textHost, sel)) {
          if (block.type === "checklist") {
            e.preventDefault();
            this.pushUndoSnapshot();
            block.type = "text";
            block.style = "body";
            delete block.checked;
            this.renderEditor();
            this.focusTextBlock(block.id, "start");
            this.touchNote();
            return;
          }
          const idx = note.blocks.findIndex((b) => b.id === block.id);
          if (idx > 0 && note.blocks[idx - 1].type === "image") {
            e.preventDefault();
            const prevImg = note.blocks[idx - 1];
            this.selectImage(prevImg.id);
            return;
          }
        }
      }
    });
  }

  // ==================== Left-Margin Hover Drag Handle for Paragraph Reordering ====================

  bindParagraphHoverDragHandle() {
    const hideHandle = () => {
      if (this.isPointerDraggingBlock) return;
      this.hoveredParaBlockId = null;
      this.elParaDragHandle.classList.add("hidden");
    };

    this.elCanvas.addEventListener("mousemove", (e) => {
      if (!this.enableParaDragHandle) return;
      if (this.isPointerDraggingBlock || this.croppingImageId) return;
      if (e.target.closest("#para-drag-handle")) return;

      // Find the text/checklist row vertically under the mouse cursor (even when hovering the 23px left margin!)
      const canvasRect = this.elCanvas.getBoundingClientRect();
      const mouseY = e.clientY;
      let targetRow = null;

      for (const child of this.elBlocks.children) {
        if (!child.classList.contains("block-row") || child.classList.contains("image-block-row")) continue;
        const r = child.getBoundingClientRect();
        if (mouseY >= r.top - 2 && mouseY <= r.bottom + 2) {
          targetRow = child;
          break;
        }
      }

      if (!targetRow) {
        hideHandle();
        return;
      }

      const bid = targetRow.dataset.blockId;
      this.hoveredParaBlockId = bid;
      const r = targetRow.getBoundingClientRect();
      const topOffset = r.top - canvasRect.top + Math.min(4, Math.max(0, (r.height - 22) / 2));
      this.elParaDragHandle.style.top = `${Math.round(topOffset)}px`;
      this.elParaDragHandle.classList.remove("hidden");
    });

    this.elCanvas.addEventListener("mouseleave", hideHandle);

    this.elParaDragHandle.addEventListener("mousedown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!this.hoveredParaBlockId) return;
      this.normalizeAndSyncDOM();
      this.startBlockPointerDrag(e, this.hoveredParaBlockId);
    });
  }

  /**
   * Smooth pointer-based drag-and-drop for reordering ANY paragraph OR unlocked image block
   * above/below any other paragraph or image block.
   */
  startBlockPointerDrag(downEvent, blockId) {
    const note = this.getCurrentNote();
    if (!note) return;
    const block = note.blocks.find((b) => b.id === blockId);
    if (!block) return;
    if (block.type === "image" && block.locked) {
      showToast("图片已锁定，请先解锁再拖动");
      return;
    }

    this.isPointerDraggingBlock = true;
    this.elParaDragHandle.classList.add("hidden");

    const sourceEl = this.elBlocks.querySelector(`.block-row[data-block-id="${blockId}"]`);
    if (sourceEl) sourceEl.classList.add("is-dragging-source");

    const ghost = document.createElement("div");
    ghost.className = "drag-ghost-pill";
    const previewLabel =
      block.type === "image"
        ? "🖼️ 正在移动图片…"
        : `↕ ${(this.stripHTML(block.html || "").trim() || "空白段落").slice(0, 22)}`;
    ghost.textContent = previewLabel;
    ghost.style.left = `${downEvent.clientX + 14}px`;
    ghost.style.top = `${downEvent.clientY - 14}px`;
    document.body.appendChild(ghost);

    let dropTargetId = null;
    let dropBefore = true;

    const updateDropTarget = (clientY) => {
      const canvasRect = this.elCanvas.getBoundingClientRect();
      const rows = Array.from(this.elBlocks.children).filter((el) => el.classList.contains("block-row"));
      if (!rows.length) return;

      let chosenRow = rows[rows.length - 1];
      let before = false;

      for (const row of rows) {
        const r = row.getBoundingClientRect();
        const mid = r.top + r.height / 2;
        if (clientY < mid) {
          chosenRow = row;
          before = true;
          break;
        }
      }

      dropTargetId = chosenRow.dataset.blockId;
      dropBefore = before;

      const r = chosenRow.getBoundingClientRect();
      const lineY = (before ? r.top : r.bottom) - canvasRect.top;
      this.elDropIndicator.style.top = `${Math.round(lineY)}px`;
      this.elDropIndicator.classList.remove("hidden");

      // Gentle auto-scroll near top/bottom edge of viewport
      const vpRect = this.elViewport.getBoundingClientRect();
      if (clientY < vpRect.top + 36) {
        this.elViewport.scrollTop -= 12;
      } else if (clientY > vpRect.bottom - 36) {
        this.elViewport.scrollTop += 12;
      }
    };

    updateDropTarget(downEvent.clientY);

    const onMove = (e) => {
      ghost.style.left = `${e.clientX + 14}px`;
      ghost.style.top = `${e.clientY - 14}px`;
      updateDropTarget(e.clientY);
    };

    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      ghost.remove();
      this.elDropIndicator.classList.add("hidden");
      if (sourceEl) sourceEl.classList.remove("is-dragging-source");
      this.isPointerDraggingBlock = false;

      if (dropTargetId && dropTargetId !== blockId) {
        this.reorderImageBlock(blockId, dropTargetId, dropBefore);
      }
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }

  // ==================== DOM <-> Model Sync (Unified Continuous Document) ====================

  normalizeAndSyncDOM() {
    const note = this.getCurrentNote();
    if (!note) return;

    const existingImages = new Map();
    const existingBlocks = new Map();
    for (const b of note.blocks) {
      existingBlocks.set(b.id, b);
      if (b.type === "image") existingImages.set(b.id, b);
    }

    // 1. Wrap any stray top-level text nodes or <br> directly inside #note-blocks
    const rawChildren = Array.from(this.elBlocks.childNodes);
    for (const node of rawChildren) {
      if (node.nodeType === Node.TEXT_NODE) {
        if (!node.nodeValue) {
          node.remove();
          continue;
        }
        const wrapper = document.createElement("div");
        wrapper.className = "block-row text-block style-body";
        wrapper.dataset.blockId = uid();
        wrapper.dataset.style = "body";
        this.elBlocks.insertBefore(wrapper, node);
        wrapper.appendChild(node);
      } else if (node.nodeType === Node.ELEMENT_NODE && node.tagName === "BR") {
        const wrapper = document.createElement("div");
        wrapper.className = "block-row text-block style-body";
        wrapper.dataset.blockId = uid();
        wrapper.dataset.style = "body";
        wrapper.appendChild(document.createElement("br"));
        this.elBlocks.replaceChild(wrapper, node);
      }
    }

    // 2. Ensure at least one text block exists (e.g. after Cmd+A then Backspace)
    if (!this.elBlocks.children.length) {
      const fresh = document.createElement("div");
      fresh.className = "block-row text-block style-title";
      fresh.dataset.blockId = uid();
      fresh.dataset.style = "title";
      fresh.dataset.placeholder = "输入笔记标题…";
      fresh.innerHTML = "<br>";
      this.elBlocks.appendChild(fresh);
      this.placeCaretAt(fresh, "start");
    }

    // 3. Normalize child block-rows & deduplicate cloned IDs (when WebKit splits a line on Enter)
    const seenIds = new Set();
    const nextBlocks = [];

    Array.from(this.elBlocks.children).forEach((el, idx) => {
      // Preserve image blocks intact
      if (el.classList.contains("image-block-row")) {
        const imgId = el.dataset.blockId;
        const imgModel = existingImages.get(imgId);
        if (imgModel && !seenIds.has(imgId)) {
          seenIds.add(imgId);
          nextBlocks.push(imgModel);
        } else {
          el.remove();
        }
        return;
      }

      // Checklist row
      if (el.classList.contains("checklist-block") && el.querySelector(".check-text")) {
        let cid = el.dataset.blockId;
        const isDuplicate = !cid || seenIds.has(cid);
        if (isDuplicate) {
          cid = uid();
          el.dataset.blockId = cid;
          el.dataset.checked = "0";
          el.classList.remove("is-checked");
          const cBtn = el.querySelector(".check-circle");
          if (cBtn) {
            cBtn.classList.remove("checked");
            cBtn.innerHTML = "";
          }
        }
        seenIds.add(cid);
        const textEl = el.querySelector(".check-text");
        nextBlocks.push({
          id: cid,
          type: "checklist",
          checked: el.dataset.checked === "1",
          html: this.cleanEditableHTML(textEl.innerHTML)
        });
        return;
      }

      // Regular text block (or plain <div>/<p> synthesized by WebKit on Enter)
      let bid = el.dataset.blockId;
      let style = el.dataset.style || this.detectStyleFromElement(el) || "body";

      if (!bid || seenIds.has(bid)) {
        const wasClonedTitle = seenIds.has(bid) && style === "title";
        bid = uid();
        el.dataset.blockId = bid;
        if (wasClonedTitle) style = "body";
      }
      seenIds.add(bid);

      el.className = `block-row text-block style-${style}`;
      el.dataset.style = style;
      el.dataset.placeholder = idx === 0 && style === "title" ? "输入笔记标题…" : "";

      nextBlocks.push({
        id: bid,
        type: "text",
        style,
        html: this.cleanEditableHTML(el.innerHTML)
      });
    });

    note.blocks = nextBlocks;
    this.renderMediaSidebarImageList();
  }

  detectStyleFromElement(el) {
    if (el.classList.contains("style-title")) return "title";
    if (el.classList.contains("style-heading")) return "heading";
    if (el.classList.contains("style-quote")) return "quote";
    return "body";
  }

  findBlockRowFromNode(node) {
    if (!node) return null;
    let cur = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
    while (cur && cur.parentElement !== this.elBlocks) {
      cur = cur.parentElement;
    }
    return cur && cur.parentElement === this.elBlocks ? cur : null;
  }

  getCurrentEditableBlockRow() {
    const sel = window.getSelection();
    if (sel && sel.rangeCount) {
      const row = this.findBlockRowFromNode(sel.getRangeAt(0).startContainer);
      if (row && !row.classList.contains("image-block-row")) return row;
    }
    if (this.activeTextBlockId) {
      const row = this.elBlocks.querySelector(`.block-row[data-block-id="${this.activeTextBlockId}"]`);
      if (row && !row.classList.contains("image-block-row")) return row;
    }
    return null;
  }

  getEditableHostInRow(row) {
    if (!row) return null;
    if (row.classList.contains("checklist-block")) {
      return row.querySelector(".check-text");
    }
    if (row.classList.contains("text-block")) return row;
    return null;
  }

  renderEditor() {
    const note = this.getCurrentNote();
    if (!note) {
      this.elBlocks.innerHTML = "";
      return;
    }

    this.renderEditorHeader();
    this.elTimestamp.textContent = note.timestamp || formatNowChinese();
    this.elBlocks.innerHTML = "";
    this.elParaDragHandle.classList.add("hidden");

    note.blocks.forEach((block, idx) => {
      if (block.type === "image") {
        this.elBlocks.appendChild(this.createImageBlockElement(block));
      } else if (block.type === "checklist") {
        this.elBlocks.appendChild(this.createChecklistBlockElement(block));
      } else {
        this.elBlocks.appendChild(this.createTextBlockElement(block, idx));
      }
    });

    this.renderMediaSidebarImageList();
    this.scheduleGuidesRefresh();
  }

  rerenderSingleImageBlock(blockId) {
    const note = this.getCurrentNote();
    const block = note?.blocks.find((b) => b.id === blockId && b.type === "image");
    const oldEl = this.elBlocks.querySelector(`.image-block-row[data-block-id="${blockId}"]`);
    if (!block || !oldEl) return;
    const freshEl = this.createImageBlockElement(block);
    this.elBlocks.replaceChild(freshEl, oldEl);
  }

  createTextBlockElement(block, idx) {
    const style = block.style || "body";
    const row = document.createElement("div");
    row.className = `block-row text-block style-${style}`;
    row.dataset.blockId = block.id;
    row.dataset.style = style;
    row.dataset.placeholder = idx === 0 && style === "title" ? "输入笔记标题…" : "";
    row.innerHTML = block.html && block.html !== "" ? block.html : "<br>";
    return row;
  }

  createChecklistBlockElement(block) {
    const row = document.createElement("div");
    row.className = `block-row checklist-block ${block.checked ? "is-checked" : ""}`;
    row.dataset.blockId = block.id;
    row.dataset.checked = block.checked ? "1" : "0";

    const circle = document.createElement("span");
    circle.className = `check-circle ${block.checked ? "checked" : ""}`;
    circle.contentEditable = "false";
    circle.innerHTML = block.checked
      ? `<svg width="12" height="12" viewBox="0 0 12 12" fill="none"><path d="M2.5 6.2L4.9 8.6L9.6 3.6" stroke="#FFFFFF" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>`
      : "";
    circle.addEventListener("mousedown", (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    circle.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.pushUndoSnapshot();
      block.checked = !block.checked;
      row.dataset.checked = block.checked ? "1" : "0";
      row.classList.toggle("is-checked", block.checked);
      circle.classList.toggle("checked", block.checked);
      circle.innerHTML = block.checked
        ? `<svg width="12" height="12" viewBox="0 0 12 12" fill="none"><path d="M2.5 6.2L4.9 8.6L9.6 3.6" stroke="#FFFFFF" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>`
        : "";
      this.touchNote();
    });

    const textSpan = document.createElement("span");
    textSpan.className = "check-text";
    textSpan.dataset.placeholder = "待办事项…";
    textSpan.innerHTML = block.html && block.html !== "" ? block.html : "<br>";

    row.appendChild(circle);
    row.appendChild(textSpan);
    return row;
  }

  handleEnterInChecklist(block, textHost) {
    const note = this.getCurrentNote();
    if (!note) return;
    this.pushUndoSnapshot();
    const idx = note.blocks.findIndex((b) => b.id === block.id);
    if (idx === -1) return;

    if (!textHost || !textHost.textContent.trim()) {
      block.type = "text";
      block.style = "body";
      delete block.checked;
      block.html = "";
      this.renderEditor();
      this.focusTextBlock(block.id, "start");
      this.touchNote();
      return;
    }

    const sel = window.getSelection();
    let afterHTML = "";
    if (sel && sel.rangeCount) {
      const range = sel.getRangeAt(0);
      const afterRange = document.createRange();
      afterRange.setStart(range.endContainer, range.endOffset);
      afterRange.setEnd(textHost, textHost.childNodes.length);
      const frag = afterRange.extractContents();
      const tmp = document.createElement("div");
      tmp.appendChild(frag);
      afterHTML = this.cleanEditableHTML(tmp.innerHTML);
      block.html = this.cleanEditableHTML(textHost.innerHTML);
    }

    const nextBlock = { id: uid(), type: "checklist", checked: false, html: afterHTML };
    note.blocks.splice(idx + 1, 0, nextBlock);
    this.renderEditor();
    this.focusTextBlock(nextBlock.id, "start");
    this.touchNote();
  }

  insertMultilineTextAtBlock(block, editable, lines, parseMarkdown = false) {
    const note = this.getCurrentNote();
    if (!note) return;
    const idx = note.blocks.findIndex((b) => b.id === block.id);
    if (idx === -1) return;

    const isEmptyBlock = !(editable.textContent || "").trim();

    if (parseMarkdown && isEmptyBlock) {
      const parsedBlocks = lines.map((line) => parseMarkdownLine(line, uid));
      note.blocks.splice(idx, 1, ...parsedBlocks);
      const lastId = parsedBlocks[parsedBlocks.length - 1].id;
      this.renderEditor();
      this.focusTextBlock(lastId, "end");
      this.touchNote();
      showToast("已自动转换 Markdown 排版（按 ⌘Z 可撤回）");
      return;
    }

    const sel = window.getSelection();
    let tailHTML = "";
    if (sel && sel.rangeCount) {
      const range = sel.getRangeAt(0);
      range.deleteContents();
      const afterRange = document.createRange();
      afterRange.setStart(range.endContainer, range.endOffset);
      afterRange.setEnd(editable, editable.childNodes.length);
      const frag = afterRange.extractContents();
      const tmp = document.createElement("div");
      tmp.appendChild(frag);
      tailHTML = this.cleanEditableHTML(tmp.innerHTML);
      if (parseMarkdown) {
        document.execCommand("insertHTML", false, parseInlineMarkdown(lines[0]));
      } else {
        document.execCommand("insertText", false, lines[0]);
      }
      block.html = this.cleanEditableHTML(editable.innerHTML);
    }

    const newBlocks = lines.slice(1).map((line, i) => {
      const isLast = i === lines.length - 2;
      if (parseMarkdown) {
        const b = parseMarkdownLine(line, uid);
        if (isLast && tailHTML) b.html = (b.html || "") + tailHTML;
        return b;
      }
      return {
        id: uid(),
        type: "text",
        style: "body",
        html: this.escapeHTML(line) + (isLast ? tailHTML : "")
      };
    });
    note.blocks.splice(idx + 1, 0, ...newBlocks);
    const lastId = newBlocks[newBlocks.length - 1].id;
    this.renderEditor();
    this.focusTextBlock(lastId, "end");
    this.touchNote();
    if (parseMarkdown) {
      showToast("已自动转换 Markdown 排版（按 ⌘Z 可撤回）");
    }
  }

  applyLiveBlockMarkdown(block, editable, rule) {
    this.pushUndoSnapshot();
    const restText = (editable.textContent || "").slice(rule.prefixLength);
    const nextHTML = (rule.replacePrefix ? this.escapeHTML(rule.replacePrefix) : "") + parseInlineMarkdown(restText);

    if (rule.type === "checklist") {
      block.type = "checklist";
      block.checked = Boolean(rule.checked);
      delete block.style;
      block.html = nextHTML;
    } else {
      block.type = "text";
      block.style = rule.style || "body";
      delete block.checked;
      block.html = nextHTML;
    }

    this.renderEditor();
    this.focusTextBlock(block.id, rule.replacePrefix ? rule.replacePrefix.length : "start");
    this.touchNote();
  }

  toggleSelectionHighlight() {
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount || sel.isCollapsed) {
      showToast("请先选中一段文字再点高亮，或直接输入 ==文字==");
      return;
    }
    const range = sel.getRangeAt(0);
    const anchorEl =
      range.commonAncestorContainer.nodeType === Node.ELEMENT_NODE
        ? range.commonAncestorContainer
        : range.commonAncestorContainer.parentElement;
    if (!anchorEl || !this.elBlocks.contains(anchorEl)) return;

    this.pushUndoSnapshot();
    const existingMark = anchorEl.closest("mark.md-highlight");
    if (existingMark) {
      const parent = existingMark.parentNode;
      while (existingMark.firstChild) parent.insertBefore(existingMark.firstChild, existingMark);
      parent.removeChild(existingMark);
    } else {
      const mark = document.createElement("mark");
      mark.className = "md-highlight";
      try {
        range.surroundContents(mark);
      } catch {
        const text = sel.toString();
        document.execCommand("insertHTML", false, `<mark class="md-highlight">${this.escapeHTML(text)}</mark>`);
      }
    }
    this.syncActiveBlockFromDOM();
  }

  convertWholeNoteMarkdown() {
    const note = this.getCurrentNote();
    if (!note) return;
    this.pushUndoSnapshot();
    let changed = 0;

    note.blocks = note.blocks.map((b) => {
      if (b.type === "image") return b;
      const plain = this.stripHTML(b.html || "");
      if (!containsMarkdownSyntax(plain)) return b;

      changed++;
      const parsed = parseMarkdownLine(plain, () => b.id);
      if (b.type === "checklist" && parsed.type !== "checklist") {
        return { ...b, html: parseInlineMarkdown(plain) };
      }
      return parsed;
    });

    if (changed > 0) {
      this.renderEditor();
      this.touchNote();
      showToast(`已一键转换 ${changed} 处 Markdown 格式（⌘Z 可撤回）`);
    } else {
      showToast("当前笔记里没有未转换的 Markdown 符号");
    }
  }

  getCaretPlainOffset(el) {
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount) return 0;
    const range = sel.getRangeAt(0);
    if (!el.contains(range.startContainer)) return 0;
    const pre = document.createRange();
    pre.selectNodeContents(el);
    pre.setEnd(range.startContainer, range.startOffset);
    return pre.toString().length;
  }

  toggleCurrentChecklist() {
    const note = this.getCurrentNote();
    if (!note) return;
    this.pushUndoSnapshot();
    let target = note.blocks.find((b) => b.id === this.activeTextBlockId);
    if (!target || target.type === "image") {
      target = { id: uid(), type: "checklist", checked: false, html: "" };
      note.blocks.push(target);
    } else if (target.type === "checklist") {
      target.type = "text";
      target.style = "body";
      delete target.checked;
    } else {
      target.type = "checklist";
      target.checked = false;
    }
    this.renderEditor();
    this.focusTextBlock(target.id, "end");
    this.touchNote();
  }

  applyBlockStyle(style) {
    this.normalizeAndSyncDOM();
    const note = this.getCurrentNote();
    if (!note) return;
    const row = this.getCurrentEditableBlockRow();
    const targetId = row?.dataset.blockId || this.activeTextBlockId;
    const target = note.blocks.find((b) => b.id === targetId);
    if (!target || target.type === "image") return;
    this.pushUndoSnapshot();
    target.type = "text";
    target.style = style;
    delete target.checked;
    this.renderEditor();
    this.focusTextBlock(target.id, "end");
    this.touchNote();
  }

  syncActiveBlockFromDOM() {
    this.normalizeAndSyncDOM();
    this.touchNote();
  }

  // ==================== Cursor-Preserving Emoji Insertion ====================

  insertTextAtCursor(text) {
    const note = this.getCurrentNote();
    if (!note) return;
    this.pushUndoSnapshot();

    const sel = window.getSelection();
    if (sel && sel.rangeCount && this.elBlocks.contains(sel.getRangeAt(0).startContainer)) {
      this.elBlocks.focus();
      document.execCommand("insertText", false, text);
      this.normalizeAndSyncDOM();
      this.touchNote();
      return;
    }

    // Restore saved caret if user clicked inside search box earlier
    if (this.lastCaretInfo && this.lastCaretInfo.blockId) {
      const row = this.elBlocks.querySelector(`.block-row[data-block-id="${this.lastCaretInfo.blockId}"]`);
      const textHost = row ? this.getEditableHostInRow(row) : null;
      if (textHost) {
        this.elBlocks.focus();
        const s = window.getSelection();
        s.removeAllRanges();
        try {
          if (this.elBlocks.contains(this.lastCaretInfo.range.startContainer)) {
            s.addRange(this.lastCaretInfo.range);
          } else {
            this.placeCaretAt(textHost, "end");
          }
        } catch {
          this.placeCaretAt(textHost, "end");
        }
        document.execCommand("insertText", false, text);
        this.normalizeAndSyncDOM();
        this.touchNote();
        return;
      }
    }

    // Fallback: append to last text block (or create one)
    let target = [...note.blocks].reverse().find((b) => b.type !== "image");
    if (!target) {
      target = { id: uid(), type: "text", style: "body", html: "" };
      note.blocks.push(target);
      this.renderEditor();
    }
    this.focusTextBlock(target.id, "end");
    document.execCommand("insertText", false, text);
    this.normalizeAndSyncDOM();
    this.touchNote();
  }

  // ==================== NotePro-Next Style Image Block (Seamless Inter-Paragraph Insert / Resize / Lock / Delete / Crop) ====================

  insertImageRecords(images) {
    const note = this.getCurrentNote();
    if (!note || !images.length) return;
    this.normalizeAndSyncDOM();
    this.pushUndoSnapshot();

    // Determine exact insertion position between paragraphs (supports splitting right at caret!)
    let insertIdx = note.blocks.length;
    const activeRow = this.getCurrentEditableBlockRow();
    const sel = window.getSelection();

    if (activeRow) {
      const bid = activeRow.dataset.blockId;
      const idx = note.blocks.findIndex((b) => b.id === bid);
      if (idx !== -1) {
        const block = note.blocks[idx];
        const textHost = this.getEditableHostInRow(activeRow);
        const isEmpty = !textHost || !(textHost.textContent || "").trim();

        if (isEmpty) {
          // Insert directly at this blank line between paragraphs (no ugly extra gap)
          insertIdx = idx;
          note.blocks.splice(idx, 1);
        } else if (sel && sel.rangeCount && textHost && textHost.contains(sel.getRangeAt(0).startContainer)) {
          // If cursor is in the middle of a paragraph, split it cleanly around the image!
          const range = sel.getRangeAt(0);
          const beforeRange = document.createRange();
          beforeRange.selectNodeContents(textHost);
          beforeRange.setEnd(range.startContainer, range.startOffset);
          const afterRange = document.createRange();
          afterRange.selectNodeContents(textHost);
          afterRange.setStart(range.endContainer, range.endOffset);

          const beforeText = beforeRange.toString().trim();
          const afterText = afterRange.toString().trim();
          if (beforeText && afterText) {
            const afterFrag = afterRange.extractContents();
            const tmp = document.createElement("div");
            tmp.appendChild(afterFrag);
            block.html = this.cleanEditableHTML(textHost.innerHTML);
            const tailBlock =
              block.type === "checklist"
                ? { id: uid(), type: "checklist", checked: false, html: this.cleanEditableHTML(tmp.innerHTML) }
                : { id: uid(), type: "text", style: "body", html: this.cleanEditableHTML(tmp.innerHTML) };
            note.blocks.splice(idx + 1, 0, tailBlock);
            insertIdx = idx + 1;
          } else if (!beforeText && afterText) {
            insertIdx = idx;
          } else {
            insertIdx = idx + 1;
          }
        } else {
          insertIdx = idx + 1;
        }
      }
    } else if (this.selectedImageId) {
      const idx = note.blocks.findIndex((b) => b.id === this.selectedImageId);
      if (idx !== -1) insertIdx = idx + 1;
    }

    const dpr = window.devicePixelRatio || 2;
    const created = images.map((img) => {
      const natW = img.width || 1000;
      const natH = img.height || 1000;
      // Preserve natural on-screen visual size (never upscale smaller images to full width; only cap if wider than column)
      const naturalDisplayW = img.logicalWidth || Math.round(natW / dpr);
      const clampedW = Math.max(36, Math.min(TEXT_COL_WIDTH, naturalDisplayW));
      const initialWidthPct = Math.round(((clampedW / TEXT_COL_WIDTH) * 100) * 10) / 10;
      return {
        id: `img_${uid()}`,
        type: "image",
        src: img.src,
        naturalWidth: natW,
        naturalHeight: natH,
        widthPercent: initialWidthPct,
        locked: false,
        crop: { top: 0, right: 0, bottom: 0, left: 0 }
      };
    });

    note.blocks.splice(insertIdx, 0, ...created);

    // Ensure there's always an editable line below the last image so user can continue typing seamlessly
    if (insertIdx + created.length === note.blocks.length) {
      note.blocks.push({ id: uid(), type: "text", style: "body", html: "" });
    }

    this.selectedImageId = created[created.length - 1].id;
    this.renderEditor();
    this.touchNote();
    showToast(`已插入 ${created.length} 张图片`);

    // Scroll newly inserted image into comfortable view
    requestAnimationFrame(() => {
      const el = this.elBlocks.querySelector(`[data-block-id="${this.selectedImageId}"]`);
      if (el) el.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
  }

  createImageBlockElement(block) {
    const row = document.createElement("div");
    row.className = "block-row image-block-row";
    row.dataset.blockId = block.id;
    row.contentEditable = "false";

    if (this.croppingImageId === block.id) {
      row.appendChild(this.createCropModeElement(block));
      return row;
    }

    const isSelected = this.selectedImageId === block.id;
    const crop = normalizeCrop(block.crop);
    const visWFrac = Math.max(0.05, 1 - crop.left - crop.right);
    const visHFrac = Math.max(0.05, 1 - crop.top - crop.bottom);
    const natW = block.naturalWidth || 1000;
    const natH = block.naturalHeight || 1000;
    const croppedAspect = (natW * visWFrac) / (natH * visHFrac);

    const widthPct = Math.max(8, Math.min(100, block.widthPercent || 100));
    const frameW = TEXT_COL_WIDTH * (widthPct / 100);
    const frameH = frameW / croppedAspect;

    const frame = document.createElement("div");
    frame.className = `img-frame ${isSelected ? "selected" : ""} ${block.locked ? "locked" : ""}`;
    frame.style.width = `${frameW.toFixed(1)}px`;

    const viewport = document.createElement("div");
    viewport.className = "img-viewport";
    viewport.style.height = `${frameH.toFixed(1)}px`;

    const img = document.createElement("img");
    img.src = block.src;
    img.style.position = "absolute";
    img.style.maxWidth = "none";
    img.style.width = `${((1 / visWFrac) * 100).toFixed(4)}%`;
    img.style.height = "auto";
    img.style.left = `${(-(crop.left / visWFrac) * 100).toFixed(4)}%`;
    img.style.top = `${(-(crop.top / visHFrac) * 100).toFixed(4)}%`;
    img.onload = () => {
      if (img.naturalWidth && (img.naturalWidth !== block.naturalWidth || img.naturalHeight !== block.naturalHeight)) {
        block.naturalWidth = img.naturalWidth;
        block.naturalHeight = img.naturalHeight;
        this.renderEditor();
      }
    };

    viewport.appendChild(img);
    frame.appendChild(viewport);

    frame.addEventListener("click", (e) => {
      e.stopPropagation();
      if (!isSelected) {
        this.selectImage(block.id);
      }
    });

    // Subtle lock indicator when unselected & locked
    if (block.locked && !isSelected) {
      const lockBadge = document.createElement("div");
      lockBadge.className = "img-lock-pill";
      lockBadge.innerHTML = `<svg width="13" height="13" viewBox="0 0 18 18" fill="none"><rect x="3.5" y="8" width="11" height="7.5" rx="2" stroke="currentColor" stroke-width="1.6"/><path d="M5.8 8V5.8C5.8 4 7.2 2.6 9 2.6C10.8 2.6 12.2 4 12.2 5.8V8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>`;
      frame.appendChild(lockBadge);
    }

    if (isSelected) {
      // Top 6-dot drag reorder tab (Screenshot 3 — uses unified smooth pointer drag!)
      const dragTab = document.createElement("div");
      dragTab.className = "img-drag-tab";
      dragTab.title = block.locked ? "已锁定，解锁后可拖动排序" : "按住上下拖动，调整图片位置";
      dragTab.innerHTML = `<svg width="16" height="8" viewBox="0 0 16 8" fill="currentColor"><circle cx="3" cy="2" r="1.2"/><circle cx="8" cy="2" r="1.2"/><circle cx="13" cy="2" r="1.2"/><circle cx="3" cy="6" r="1.2"/><circle cx="8" cy="6" r="1.2"/><circle cx="13" cy="6" r="1.2"/></svg>`;
      dragTab.addEventListener("mousedown", (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.normalizeAndSyncDOM();
        this.startBlockPointerDrag(e, block.id);
      });
      frame.appendChild(dragTab);

      // Simplified 3-button NotePro-Next Floating Pill Toolbar: Crop / Lock / Delete
      const toolbar = document.createElement("div");
      toolbar.className = "img-floating-toolbar";
      toolbar.addEventListener("click", (e) => e.stopPropagation());

      // 1. Crop button
      const btnCrop = document.createElement("button");
      btnCrop.className = "img-tb-btn";
      btnCrop.title = block.locked ? "已锁定，先解锁再裁切" : "无损裁切图片";
      btnCrop.disabled = Boolean(block.locked);
      btnCrop.innerHTML = `<svg viewBox="0 0 20 20" fill="none"><path d="M5.5 2.5V14.5H17.5M2.5 5.5H14.5V17.5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
      btnCrop.addEventListener("click", () => this.enterCropMode(block.id));

      // 2. Lock / Unlock button
      const btnLock = document.createElement("button");
      btnLock.className = `img-tb-btn ${block.locked ? "active-lock" : ""}`;
      btnLock.title = block.locked ? "点击解锁图片" : "锁定图片（防误缩放、防误删）";
      btnLock.innerHTML = block.locked
        ? `<svg viewBox="0 0 20 20" fill="none"><rect x="4" y="9" width="12" height="8.2" rx="2.2" stroke="currentColor" stroke-width="1.7"/><path d="M6.5 9V6.5C6.5 4.5 8 3 10 3C12 3 13.5 4.5 13.5 6.5V9" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><circle cx="10" cy="13" r="1.2" fill="currentColor"/></svg>`
        : `<svg viewBox="0 0 20 20" fill="none"><rect x="4" y="9" width="12" height="8.2" rx="2.2" stroke="currentColor" stroke-width="1.7"/><path d="M6.5 9V6.5C6.5 4.5 8 3 10 3C11.6 3 12.9 4 13.3 5.4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><circle cx="10" cy="13" r="1.2" fill="currentColor"/></svg>`;
      btnLock.addEventListener("click", () => {
        this.pushUndoSnapshot();
        block.locked = !block.locked;
        this.renderEditor();
        this.touchNote();
        showToast(block.locked ? "图片已锁定" : "图片已解锁");
      });

      // 3. Delete button (red)
      const btnDel = document.createElement("button");
      btnDel.className = "img-tb-btn danger";
      btnDel.title = block.locked ? "已锁定，先解锁再删除" : "删除图片";
      btnDel.disabled = Boolean(block.locked);
      btnDel.innerHTML = `<svg viewBox="0 0 20 20" fill="none"><path d="M3.5 5.5H16.5M7.5 5.5V3.8C7.5 3.2 8 2.8 8.5 2.8H11.5C12 2.8 12.5 3.2 12.5 3.8V5.5M5.2 5.5L6 16C6.1 16.9 6.8 17.5 7.7 17.5H12.3C13.2 17.5 13.9 16.9 14 16L14.8 5.5M8.3 9V14M11.7 9V14" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
      btnDel.addEventListener("click", () => this.deleteImageBlock(block.id));

      toolbar.append(btnCrop, btnLock, btnDel);
      frame.appendChild(toolbar);

      // 4 Circular Corner Resize Handles (disabled when locked)
      if (!block.locked) {
        ["nw", "ne", "sw", "se"].forEach((corner) => {
          const handle = document.createElement("div");
          handle.className = `img-resize-handle ${corner}`;
          handle.addEventListener("mousedown", (e) => {
            e.preventDefault();
            e.stopPropagation();
            this.startImageResize(e, block, corner, frame, viewport, croppedAspect);
          });
          frame.appendChild(handle);
        });
      }

      const sizeBadge = document.createElement("div");
      sizeBadge.className = "img-size-badge";
      sizeBadge.textContent = block.locked ? `已锁定 · ${Math.round(widthPct)}%` : `${Math.round(widthPct)}%`;
      frame.appendChild(sizeBadge);
    }

    row.appendChild(frame);
    return row;
  }

  startImageResize(downEvent, block, corner, frame, viewport, croppedAspect) {
    this.pushUndoSnapshot();
    const startX = downEvent.clientX;
    const startWidthPct = block.widthPercent || 100;
    const startWidthPx = TEXT_COL_WIDTH * (startWidthPct / 100);
    const sign = corner.includes("e") ? 1 : -1;
    const badge = frame.querySelector(".img-size-badge");

    const onMove = (e) => {
      const dx = (e.clientX - startX) * sign * 2; // centered proportional resize from all 4 corners
      let nextPx = Math.max(32, Math.min(TEXT_COL_WIDTH, startWidthPx + dx));
      let nextPct = (nextPx / TEXT_COL_WIDTH) * 100;
      // Gentle magnetic snap only right at full column width (100%)
      if (Math.abs(nextPct - 100) < 1.8) {
        nextPct = 100;
        nextPx = TEXT_COL_WIDTH;
      }
      block.widthPercent = Math.round(nextPct * 10) / 10;
      frame.style.width = `${nextPx.toFixed(1)}px`;
      viewport.style.height = `${(nextPx / croppedAspect).toFixed(1)}px`;
      if (badge) badge.textContent = `${Math.round(block.widthPercent)}%`;
    };

    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      this.touchNote();
      this.renderMediaSidebarImageList();
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }

  // ==================== Non-Destructive Crop Mode (Exact Screenshot 4 UX) ====================

  enterCropMode(blockId) {
    const note = this.getCurrentNote();
    const block = note?.blocks.find((b) => b.id === blockId);
    if (!block || block.locked) return;
    this.croppingImageId = blockId;
    this.cropDraft = normalizeCrop(block.crop);
    this.renderEditor();
  }

  confirmCrop() {
    const note = this.getCurrentNote();
    const block = note?.blocks.find((b) => b.id === this.croppingImageId);
    if (block && this.cropDraft) {
      this.pushUndoSnapshot();
      const oldCrop = normalizeCrop(block.crop);
      const oldVisW = Math.max(0.05, 1 - oldCrop.left - oldCrop.right);
      const newVisW = Math.max(0.05, 1 - this.cropDraft.left - this.cropDraft.right);
      // Adjust displayed width proportionally when cropping horizontally so cropped area isn't stretched back up
      const curPct = block.widthPercent || 100;
      const nextPct = Math.max(8, Math.min(100, curPct * (newVisW / oldVisW)));
      block.widthPercent = Math.round(nextPct * 10) / 10;
      block.crop = { ...this.cropDraft };
      this.touchNote();
    }
    this.selectedImageId = this.croppingImageId;
    this.croppingImageId = null;
    this.cropDraft = null;
    this.renderEditor();
  }

  cancelCrop() {
    this.selectedImageId = this.croppingImageId;
    this.croppingImageId = null;
    this.cropDraft = null;
    this.renderEditor();
  }

  createCropModeElement(block) {
    const stage = document.createElement("div");
    stage.className = "crop-stage";
    stage.style.width = `${TEXT_COL_WIDTH}px`;
    stage.addEventListener("click", (e) => e.stopPropagation());

    const fullImg = document.createElement("img");
    fullImg.className = "crop-full-img";
    fullImg.src = block.src;
    stage.appendChild(fullImg);

    // 4 translucent white veils covering cropped-away regions (Screenshot 4)
    const veilTop = document.createElement("div");
    const veilBottom = document.createElement("div");
    const veilLeft = document.createElement("div");
    const veilRight = document.createElement("div");
    [veilTop, veilBottom, veilLeft, veilRight].forEach((v) => {
      v.className = "crop-veil";
      stage.appendChild(v);
    });

    // Active green crop frame
    const box = document.createElement("div");
    box.className = "crop-box";

    // Floating Checkmark Confirm Button above top crop edge (Screenshot 4!)
    const confirmWrap = document.createElement("div");
    confirmWrap.className = "crop-confirm-wrap";

    const btnReset = document.createElement("button");
    btnReset.className = "crop-aux-btn";
    btnReset.textContent = "还原";
    btnReset.title = "恢复完整原图";
    btnReset.addEventListener("click", () => {
      this.cropDraft = { top: 0, right: 0, bottom: 0, left: 0 };
      syncGeometry();
    });

    const btnConfirm = document.createElement("button");
    btnConfirm.className = "crop-confirm-btn";
    btnConfirm.title = "确认裁切 (Enter)";
    btnConfirm.innerHTML = `<svg width="22" height="22" viewBox="0 0 22 22" fill="none"><path d="M5 11.4L9.2 15.6L17.2 6.8" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
    btnConfirm.addEventListener("click", () => this.confirmCrop());

    const btnCancel = document.createElement("button");
    btnCancel.className = "crop-aux-btn";
    btnCancel.textContent = "取消";
    btnCancel.title = "取消本次裁切 (Esc)";
    btnCancel.addEventListener("click", () => this.cancelCrop());

    confirmWrap.append(btnReset, btnConfirm, btnCancel);
    box.appendChild(confirmWrap);

    // 4 circular corners + 4 pill edge handles (Screenshot 4)
    ["nw", "ne", "sw", "se"].forEach((dir) => {
      const h = document.createElement("div");
      h.className = `crop-handle-corner ${dir}`;
      h.addEventListener("mousedown", (e) => beginCropDrag(e, dir));
      box.appendChild(h);
    });
    ["n", "s", "w", "e"].forEach((dir) => {
      const h = document.createElement("div");
      h.className = `crop-handle-edge ${dir}`;
      h.addEventListener("mousedown", (e) => beginCropDrag(e, dir));
      box.appendChild(h);
    });
    box.addEventListener("mousedown", (e) => {
      if (e.target === box) beginCropDrag(e, "move");
    });

    stage.appendChild(box);

    const syncGeometry = () => {
      const c = this.cropDraft;
      const topPct = c.top * 100;
      const leftPct = c.left * 100;
      const rightPct = c.right * 100;
      const bottomPct = c.bottom * 100;
      const wPct = (1 - c.left - c.right) * 100;
      const hPct = (1 - c.top - c.bottom) * 100;

      box.style.top = `${topPct}%`;
      box.style.left = `${leftPct}%`;
      box.style.width = `${wPct}%`;
      box.style.height = `${hPct}%`;

      veilTop.style.cssText = `top:0;left:0;right:0;height:${topPct}%;`;
      veilBottom.style.cssText = `bottom:0;left:0;right:0;height:${bottomPct}%;`;
      veilLeft.style.cssText = `top:${topPct}%;bottom:${bottomPct}%;left:0;width:${leftPct}%;`;
      veilRight.style.cssText = `top:${topPct}%;bottom:${bottomPct}%;right:0;width:${rightPct}%;`;
    };

    const beginCropDrag = (downEvent, mode) => {
      downEvent.preventDefault();
      downEvent.stopPropagation();
      const rect = stage.getBoundingClientRect();
      if (!rect.width || !rect.height) return;

      const startX = downEvent.clientX;
      const startY = downEvent.clientY;
      const orig = { ...this.cropDraft };
      const minSpan = 0.08;

      const onMove = (e) => {
        const dx = (e.clientX - startX) / rect.width;
        const dy = (e.clientY - startY) / rect.height;
        const next = { ...orig };

        if (mode === "move") {
          const spanX = 1 - orig.left - orig.right;
          const spanY = 1 - orig.top - orig.bottom;
          next.left = Math.max(0, Math.min(1 - spanX, orig.left + dx));
          next.right = 1 - spanX - next.left;
          next.top = Math.max(0, Math.min(1 - spanY, orig.top + dy));
          next.bottom = 1 - spanY - next.top;
        } else {
          if (mode.includes("n")) {
            next.top = Math.max(0, Math.min(1 - orig.bottom - minSpan, orig.top + dy));
          }
          if (mode.includes("s")) {
            next.bottom = Math.max(0, Math.min(1 - orig.top - minSpan, orig.bottom - dy));
          }
          if (mode.includes("w")) {
            next.left = Math.max(0, Math.min(1 - orig.right - minSpan, orig.left + dx));
          }
          if (mode.includes("e")) {
            next.right = Math.max(0, Math.min(1 - orig.left - minSpan, orig.right - dx));
          }
        }
        this.cropDraft = next;
        syncGeometry();
      };

      const onUp = () => {
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
      };

      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
    };

    syncGeometry();
    return stage;
  }

  selectImage(blockId) {
    window.getSelection()?.removeAllRanges();
    this.elBlocks.blur();
    const prevId = this.selectedImageId;
    this.selectedImageId = blockId;
    if (prevId && prevId !== blockId) this.rerenderSingleImageBlock(prevId);
    this.rerenderSingleImageBlock(blockId);
  }

  clearImageSelection() {
    if (!this.selectedImageId) return;
    const prevId = this.selectedImageId;
    this.selectedImageId = null;
    this.rerenderSingleImageBlock(prevId);
  }

  deleteImageBlock(blockId) {
    const note = this.getCurrentNote();
    if (!note) return;
    const block = note.blocks.find((b) => b.id === blockId);
    if (!block || block.locked) {
      showToast("图片已锁定，请先解锁后再删除");
      return;
    }
    this.pushUndoSnapshot();
    note.blocks = note.blocks.filter((b) => b.id !== blockId);
    if (!note.blocks.length) {
      note.blocks.push({ id: uid(), type: "text", style: "title", html: "" });
    }
    if (this.selectedImageId === blockId) this.selectedImageId = null;
    this.renderEditor();
    this.touchNote();
    showToast("已删除图片（可按 ⌘Z 撤销）");
  }

  reorderImageBlock(dragId, targetId, insertBefore) {
    const note = this.getCurrentNote();
    if (!note) return;
    const fromIdx = note.blocks.findIndex((b) => b.id === dragId);
    const toIdx = note.blocks.findIndex((b) => b.id === targetId);
    if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return;
    this.pushUndoSnapshot();
    const [moved] = note.blocks.splice(fromIdx, 1);
    const newTargetIdx = note.blocks.findIndex((b) => b.id === targetId);
    note.blocks.splice(insertBefore ? newTargetIdx : newTargetIdx + 1, 0, moved);
    this.renderEditor();
    this.touchNote();
  }

  renderMediaSidebarImageList() {
    const note = this.getCurrentNote();
    const imgs = (note?.blocks || []).filter((b) => b.type === "image");
    this.elMediaImgCount.textContent = String(imgs.length);

    if (!imgs.length) {
      this.elMediaImgList.innerHTML = `<div class="empty-list-hint" style="padding:14px 4px;">本篇尚未插入图片</div>`;
      return;
    }

    this.elMediaImgList.innerHTML = "";
    imgs.forEach((img, idx) => {
      const row = document.createElement("div");
      row.className = "media-img-row";
      row.innerHTML = `
        <img src="${this.escapeAttr(img.src)}" />
        <div class="media-img-info">
          <div>插图 ${idx + 1} · ${Math.round(img.widthPercent || 100)}%</div>
          <div class="media-img-sub">${img.locked ? "🔒 已锁定" : "可缩放/裁切"}</div>
        </div>
        <button class="media-row-btn" data-act="crop">裁切</button>
        <button class="media-row-btn" data-act="lock">${img.locked ? "解锁" : "锁定"}</button>
      `;
      row.addEventListener("click", () => {
        this.selectImage(img.id);
        const el = this.elBlocks.querySelector(`[data-block-id="${img.id}"]`);
        if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
      });
      row.querySelector('[data-act="crop"]').addEventListener("click", (e) => {
        e.stopPropagation();
        if (img.locked) {
          showToast("请先解锁再裁切");
          return;
        }
        this.enterCropMode(img.id);
      });
      row.querySelector('[data-act="lock"]').addEventListener("click", (e) => {
        e.stopPropagation();
        this.pushUndoSnapshot();
        img.locked = !img.locked;
        this.renderEditor();
        this.touchNote();
      });
      this.elMediaImgList.appendChild(row);
    });
  }

  // ==================== Live 3:4 Page Break Guides on Canvas ====================

  scheduleGuidesRefresh() {
    clearTimeout(this.guideTimer);
    this.guideTimer = setTimeout(() => this.refreshGuides(), 140);
  }

  refreshGuides() {
    const note = this.getCurrentNote();
    if (!note) return;
    const { slices } = measureAndComputeSmartSlices(note, this.state.prefs, 18);
    const bodyRatio = this.state.prefs.smartBodyRatio || "9:15";
    const cover34 = this.state.prefs.smartCover34 !== false;
    const specLabel =
      cover34 && bodyRatio !== "3:4" && slices.length > 1
        ? `首3:4 + ${bodyRatio}`
        : cover34 && slices.length === 1
          ? "3:4"
          : bodyRatio;
    this.elLivePageCount.textContent = `预计 ${slices.length} 张 (${specLabel})`;

    if (!this.state.prefs.showGuides) {
      this.elGuides.innerHTML = "";
      return;
    }

    // Offset slightly by note-canvas top padding (2px)
    const offsetTop = 2;
    const linesHTML = slices
      .slice(0, -1)
      .map((s, idx) => {
        const y = Math.round(offsetTop + s.y + s.contentHeight);
        const curTag = s.isCover ? `封面 ${s.ratioKey}` : `${s.ratioKey}`;
        const nextSlice = slices[idx + 1];
        const nextTag = nextSlice ? nextSlice.ratioKey : bodyRatio;
        return `
          <div class="slice-guide-line" style="top:${y}px;">
            <span class="slice-guide-tag">第 ${idx + 1} 张(${curTag})结束 ↓ 第 ${idx + 2} 张(${nextTag})</span>
          </div>
        `;
      })
      .join("");
    this.elGuides.innerHTML = linesHTML;
  }

  // ==================== Helpers ====================

  touchNote() {
    const note = this.getCurrentNote();
    if (note) note.updatedAt = Date.now();
    this.renderNotesList();
    this.scheduleGuidesRefresh();
    this.scheduleSave();
  }

  focusTextBlock(blockId, pos = "end") {
    requestAnimationFrame(() => {
      const row = this.elBlocks.querySelector(`.block-row[data-block-id="${blockId}"]`);
      const textHost = row ? this.getEditableHostInRow(row) : null;
      if (!textHost) return;
      this.elBlocks.focus();
      this.placeCaretAt(textHost, pos);
      const sel = window.getSelection();
      if (sel && sel.rangeCount) {
        this.activeTextBlockId = blockId;
        this.lastCaretInfo = { blockId, range: sel.getRangeAt(0).cloneRange() };
      }
    });
  }

  placeCaretAt(el, pos) {
    const sel = window.getSelection();
    const range = document.createRange();
    if (pos === "start") {
      range.setStart(el, 0);
      range.collapse(true);
    } else if (pos === "end") {
      range.selectNodeContents(el);
      range.collapse(false);
    } else if (typeof pos === "number") {
      let remaining = pos;
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      let node;
      let placed = false;
      while ((node = walker.nextNode())) {
        if (remaining <= node.nodeValue.length) {
          range.setStart(node, remaining);
          range.collapse(true);
          placed = true;
          break;
        }
        remaining -= node.nodeValue.length;
      }
      if (!placed) {
        range.selectNodeContents(el);
        range.collapse(false);
      }
    }
    sel.removeAllRanges();
    sel.addRange(range);
  }

  isCaretAtStart(el, sel) {
    if (!sel.rangeCount) return false;
    const range = sel.getRangeAt(0);
    const pre = document.createRange();
    pre.selectNodeContents(el);
    pre.setEnd(range.startContainer, range.startOffset);
    return pre.toString().length === 0;
  }

  isCaretOnFirstVisualLine(el, sel) {
    if (!sel.rangeCount) return false;
    const r = sel.getRangeAt(0).getBoundingClientRect();
    const elR = el.getBoundingClientRect();
    if (!r.height) return true;
    return r.top - elR.top < 12;
  }

  isCaretOnLastVisualLine(el, sel) {
    if (!sel.rangeCount) return false;
    const r = sel.getRangeAt(0).getBoundingClientRect();
    const elR = el.getBoundingClientRect();
    if (!r.height) return true;
    return elR.bottom - r.bottom < 12;
  }

  findAdjacentTextBlock(blockId, dir) {
    const note = this.getCurrentNote();
    if (!note) return null;
    const idx = note.blocks.findIndex((b) => b.id === blockId);
    for (let i = idx + dir; i >= 0 && i < note.blocks.length; i += dir) {
      if (note.blocks[i].type !== "image") return note.blocks[i];
    }
    return null;
  }

  cleanEditableHTML(html) {
    if (!html || html === "<br>" || html === "\u200B" || html === "\u200B<br>") return "";
    return html;
  }

  extractNoteExcerpt(note) {
    let seenFirst = false;
    for (const b of note.blocks || []) {
      if (b.type === "image") continue;
      const t = this.stripHTML(b.html || "").trim();
      if (!t) continue;
      if (!seenFirst) {
        seenFirst = true;
        continue;
      }
      return t.slice(0, 42);
    }
    return "";
  }

  stripHTML(html) {
    const d = document.createElement("div");
    d.innerHTML = html;
    return d.textContent || "";
  }

  escapeHTML(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  escapeAttr(str) {
    return this.escapeHTML(str).replace(/'/g, "&#39;");
  }

  readFileAsDataURL(file) {
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.readAsDataURL(file);
    });
  }

  measureImageDataURL(src) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve({ width: img.naturalWidth || 1000, height: img.naturalHeight || 1000 });
      img.onerror = () => resolve({ width: 1000, height: 1000 });
      img.src = src;
    });
  }

  showContextMenu(x, y, items) {
    this.elContextMenu.innerHTML = "";
    items.forEach((it) => {
      if (it.sep) {
        const sep = document.createElement("div");
        sep.className = "ctx-sep";
        this.elContextMenu.appendChild(sep);
        return;
      }
      const btn = document.createElement("button");
      btn.className = `ctx-item ${it.danger ? "danger" : ""}`;
      btn.textContent = it.label;
      btn.addEventListener("click", () => {
        this.elContextMenu.classList.add("hidden");
        it.action();
      });
      this.elContextMenu.appendChild(btn);
    });

    this.elContextMenu.classList.remove("hidden");
    const rect = this.elContextMenu.getBoundingClientRect();
    const left = Math.min(x, window.innerWidth - rect.width - 10);
    const top = Math.min(y, window.innerHeight - rect.height - 10);
    this.elContextMenu.style.left = `${left}px`;
    this.elContextMenu.style.top = `${top}px`;
  }

  openPrompt(title, defaultValue = "", placeholder = "") {
    return new Promise((resolve) => {
      const modal = document.getElementById("prompt-modal");
      const titleEl = document.getElementById("prompt-title");
      const input = document.getElementById("prompt-input");
      const btnOk = document.getElementById("prompt-ok");
      const btnCancel = document.getElementById("prompt-cancel");

      titleEl.textContent = title;
      input.value = defaultValue;
      input.placeholder = placeholder;
      modal.classList.remove("hidden");
      input.focus();
      input.select();

      const cleanup = (val) => {
        modal.classList.add("hidden");
        btnOk.onclick = null;
        btnCancel.onclick = null;
        input.onkeydown = null;
        resolve(val);
      };

      btnOk.onclick = () => cleanup(input.value.trim() || null);
      btnCancel.onclick = () => cleanup(null);
      input.onkeydown = (e) => {
        if (e.key === "Enter") cleanup(input.value.trim() || null);
        if (e.key === "Escape") cleanup(null);
      };
    });
  }
}

new XHSNotesApp();
