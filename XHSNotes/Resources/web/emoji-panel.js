// Official macOS Unicode Emoji Gallery with Chinese search & persistent multiplier lock

export class EmojiPanel {
  constructor({ prefs, onInsertEmoji, onPrefsChange }) {
    this.prefs = prefs;
    this.onInsertEmoji = onInsertEmoji;
    this.onPrefsChange = onPrefsChange;
    this.data = null;
    this.activeCatId = "recents";
    this.searchQuery = "";

    this.elSearch = document.getElementById("emoji-search-input");
    this.elClear = document.getElementById("emoji-search-clear");
    this.elMultGroup = document.getElementById("emoji-mult-group");
    this.elLockBtn = document.getElementById("emoji-mult-lock");
    this.elLockText = document.getElementById("emoji-lock-text");
    this.elHint = document.getElementById("emoji-mult-hint");
    this.elCatBar = document.getElementById("emoji-cat-bar");
    this.elGrid = document.getElementById("emoji-grid-scroll");
    this.elHoverGlyph = document.getElementById("emoji-hover-glyph");
    this.elHoverName = document.getElementById("emoji-hover-name");
    this.elTotalBadge = document.getElementById("emoji-total-badge");

    this.bindEvents();
    this.syncMultiplierUI();
    this.loadData();
  }

  async loadData() {
    try {
      const resp = await fetch("emoji-data.json");
      this.data = await resp.json();
      if (this.elTotalBadge && this.data.total) {
        this.elTotalBadge.textContent = `官方 ${this.data.total} 个`;
      }
      this.renderCategoryBar();
      this.renderGrid();
    } catch (err) {
      console.error("Failed to load emoji-data.json:", err);
      this.elGrid.innerHTML = `<div class="empty-list-hint">Emoji 数据加载失败</div>`;
    }
  }

  bindEvents() {
    // Prevent losing editor caret when clicking multiplier or emoji buttons
    const preventFocusSteal = (e) => {
      if (e.target.tagName !== "INPUT") {
        e.preventDefault();
      }
    };
    this.elMultGroup.addEventListener("mousedown", preventFocusSteal);
    this.elLockBtn.addEventListener("mousedown", preventFocusSteal);
    this.elCatBar.addEventListener("mousedown", preventFocusSteal);
    this.elGrid.addEventListener("mousedown", preventFocusSteal);

    this.elMultGroup.addEventListener("click", (e) => {
      const btn = e.target.closest(".mult-btn");
      if (!btn) return;
      const mult = Number(btn.dataset.mult) || 1;
      this.prefs.emojiMultiplier = mult;
      this.syncMultiplierUI();
      this.onPrefsChange();
    });

    this.elLockBtn.addEventListener("click", () => {
      this.prefs.emojiMultiplierLocked = !this.prefs.emojiMultiplierLocked;
      this.syncMultiplierUI();
      this.onPrefsChange();
    });

    this.elSearch.addEventListener("input", () => {
      this.searchQuery = this.elSearch.value.trim().toLowerCase();
      this.elClear.classList.toggle("hidden", !this.searchQuery);
      this.renderGrid();
    });

    this.elClear.addEventListener("click", () => {
      this.elSearch.value = "";
      this.searchQuery = "";
      this.elClear.classList.add("hidden");
      this.renderGrid();
    });

    this.elCatBar.addEventListener("click", (e) => {
      const btn = e.target.closest(".emoji-cat-btn");
      if (!btn) return;
      const catId = btn.dataset.catId;
      this.activeCatId = catId;
      if (this.searchQuery) {
        this.elSearch.value = "";
        this.searchQuery = "";
        this.elClear.classList.add("hidden");
        this.renderGrid();
      }
      this.updateActiveCatUI(catId);
      const sec = this.elGrid.querySelector(`[data-section-id="${catId}"]`);
      if (sec) {
        sec.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    });

    this.elGrid.addEventListener("click", (e) => {
      const cell = e.target.closest(".emoji-cell");
      if (!cell) return;
      const emoji = cell.dataset.emoji;
      if (!emoji) return;
      this.handleEmojiPick(emoji);
    });

    this.elGrid.addEventListener("mouseover", (e) => {
      const cell = e.target.closest(".emoji-cell");
      if (!cell) return;
      this.elHoverGlyph.textContent = cell.dataset.emoji || "🍀";
      this.elHoverName.textContent = cell.dataset.name || cell.dataset.emoji;
    });

    this.elGrid.addEventListener("scroll", () => {
      if (this.searchQuery) return;
      const sections = this.elGrid.querySelectorAll(".emoji-section");
      let current = "recents";
      const scrollTop = this.elGrid.scrollTop + 20;
      for (const sec of sections) {
        if (sec.offsetTop <= scrollTop) {
          current = sec.dataset.sectionId;
        }
      }
      if (current !== this.activeCatId) {
        this.activeCatId = current;
        this.updateActiveCatUI(current);
      }
    });
  }

  handleEmojiPick(emoji) {
    const mult = Math.max(1, Math.min(4, Number(this.prefs.emojiMultiplier) || 1));
    const textToInsert = emoji.repeat(mult);

    // Update recents (keep up to 24 unique)
    const recents = Array.isArray(this.prefs.recentEmojis) ? [...this.prefs.recentEmojis] : [];
    const idx = recents.indexOf(emoji);
    if (idx !== -1) recents.splice(idx, 1);
    recents.unshift(emoji);
    this.prefs.recentEmojis = recents.slice(0, 24);

    // If not locked and mult > 1, reset back to 1x after single multiplied insertion
    if (!this.prefs.emojiMultiplierLocked && mult > 1) {
      this.prefs.emojiMultiplier = 1;
      this.syncMultiplierUI();
    }

    this.onPrefsChange();
    this.onInsertEmoji(textToInsert);

    if (!this.searchQuery) {
      this.refreshRecentsSection();
    }
  }

  syncMultiplierUI() {
    const mult = Number(this.prefs.emojiMultiplier) || 1;
    const locked = Boolean(this.prefs.emojiMultiplierLocked);

    this.elMultGroup.querySelectorAll(".mult-btn").forEach((btn) => {
      btn.classList.toggle("active", Number(btn.dataset.mult) === mult);
    });

    this.elLockBtn.classList.toggle("locked", locked);
    this.elLockText.textContent = locked ? "已固定" : "固定";

    if (locked) {
      this.elHint.textContent = `已开启固定模式：每次点击自动连续输入 ${mult} 个（重启保持习惯）`;
    } else if (mult > 1) {
      this.elHint.textContent = `下一次点击将输入 ${mult} 个，输入后恢复 1 个（点「固定」可长期保持）`;
    } else {
      this.elHint.textContent = "默认单次输入 1 个 · 可选 2×/3×/4× 并点「固定」记住习惯";
    }
  }

  renderCategoryBar() {
    if (!this.data) return;
    const cats = [
      { id: "recents", name: "最近使用", icon: "🕒" },
      ...this.data.categories
    ];
    this.elCatBar.innerHTML = cats
      .map(
        (c) =>
          `<button class="emoji-cat-btn ${c.id === this.activeCatId ? "active" : ""}" data-cat-id="${c.id}" title="${c.name}">${c.icon}</button>`
      )
      .join("");
  }

  updateActiveCatUI(catId) {
    this.elCatBar.querySelectorAll(".emoji-cat-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.catId === catId);
    });
  }

  refreshRecentsSection() {
    const sec = this.elGrid.querySelector('[data-section-id="recents"]');
    const recents = this.prefs.recentEmojis || [];
    if (!recents.length) return;
    const cellsHTML = recents
      .map((e) => `<button class="emoji-cell" data-emoji="${e}" data-name="最近使用">${e}</button>`)
      .join("");
    if (sec) {
      const cells = sec.querySelector(".emoji-cells");
      if (cells) cells.innerHTML = cellsHTML;
    } else {
      this.renderGrid();
    }
  }

  renderGrid() {
    if (!this.data) return;
    const q = this.searchQuery;

    if (q) {
      const matches = [];
      for (const cat of this.data.categories) {
        for (const item of cat.items) {
          const zh = (item.z || "").toLowerCase();
          const en = (item.n || "").toLowerCase();
          if (item.e.includes(q) || zh.includes(q) || en.includes(q)) {
            matches.push(item);
          }
        }
      }
      if (!matches.length) {
        this.elGrid.innerHTML = `<div class="empty-list-hint">未找到与「${this.escapeHTML(q)}」相关的 Emoji</div>`;
        return;
      }
      this.elGrid.innerHTML = `
        <div class="emoji-section">
          <div class="emoji-section-title">搜索结果 (${matches.length})</div>
          <div class="emoji-cells">
            ${matches
              .map(
                (it) =>
                  `<button class="emoji-cell" data-emoji="${it.e}" data-name="${this.escapeHTML(it.z || it.n || it.e)}">${it.e}</button>`
              )
              .join("")}
          </div>
        </div>
      `;
      return;
    }

    const parts = [];
    const recents = this.prefs.recentEmojis || [];
    if (recents.length) {
      parts.push(`
        <div class="emoji-section" data-section-id="recents">
          <div class="emoji-section-title">最近使用</div>
          <div class="emoji-cells">
            ${recents
              .map((e) => `<button class="emoji-cell" data-emoji="${e}" data-name="最近使用">${e}</button>`)
              .join("")}
          </div>
        </div>
      `);
    }

    for (const cat of this.data.categories) {
      parts.push(`
        <div class="emoji-section" data-section-id="${cat.id}">
          <div class="emoji-section-title">${cat.name}</div>
          <div class="emoji-cells">
            ${cat.items
              .map(
                (it) =>
                  `<button class="emoji-cell" data-emoji="${it.e}" data-name="${this.escapeHTML(it.z || it.n || it.e)}">${it.e}</button>`
              )
              .join("")}
          </div>
        </div>
      `);
    }

    this.elGrid.innerHTML = parts.join("");
  }

  escapeHTML(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }
}
