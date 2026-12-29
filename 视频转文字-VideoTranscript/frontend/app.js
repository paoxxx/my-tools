/* 音视频转文字工作台前端逻辑 */

const FONT_MIN = 12;
const FONT_MAX = 30;
const FONT_DEFAULT = 16;
const SIDEBAR_MIN = 220;
const SIDEBAR_MAX = 720;
const SIDEBAR_DEFAULT = 300;

const state = {
  treeData: null,
  folders: [],
  recentDocs: [],
  docMetaByPath: new Map(),
  selectedDocsOrder: [], // 有序勾选数组，严格保持点击勾选顺序
  batchLoadedDocs: [], // 合并预览弹窗缓存的有序文稿详情
  platformFilter: "all",
  expandedFolders: new Set(["小红书", "抖音", "B站", "未分类"]),
  saveTargetFolder: "__auto__", // "__auto__"（自动识别三平台） | "__root__" | 具体文件夹路径
  activePage: "home", // "home" | "detail"
  activeDoc: null,
  viewMode: "preview", // "preview" | "edit" | "timestamped"
  drawerOpen: false,
  editingTitle: false,
  fontSize: Number(localStorage.getItem("vt_doc_font_size")) || FONT_DEFAULT,
  sidebarWidth: Number(localStorage.getItem("vt_sidebar_width")) || SIDEBAR_DEFAULT,
  isDirty: false,
  settings: null,
  tasks: [],
  seenCompletedTasks: new Set(),
  pollTimer: null,
  dragFilePath: null,
  promptCallback: null,
};

const $ = (id) => document.getElementById(id);

async function api(url, options = {}) {
  const opts = { ...options };
  if (opts.body && !(opts.body instanceof FormData) && typeof opts.body === "object") {
    opts.headers = { "Content-Type": "application/json", ...(opts.headers || {}) };
    opts.body = JSON.stringify(opts.body);
  }
  const resp = await fetch(url, opts);
  const contentType = resp.headers.get("content-type") || "";
  const data = contentType.includes("application/json") ? await resp.json() : await resp.text();
  if (!resp.ok) {
    const msg = (data && data.detail) || (typeof data === "string" ? data : "请求失败");
    throw new Error(msg);
  }
  return data;
}

function toast(message, type = "info") {
  const el = document.createElement("div");
  el.className = `toast ${type}`;
  el.textContent = message;
  $("toastContainer").appendChild(el);
  setTimeout(() => el.remove(), 3400);
}

/* ---------------- 字体缩放与抽屉开关 ---------------- */

function applyFontSize(size) {
  const clamped = Math.max(FONT_MIN, Math.min(FONT_MAX, Math.round(size)));
  state.fontSize = clamped;
  document.documentElement.style.setProperty("--doc-font-size", `${clamped}px`);
  $("btnFontReset").textContent = String(clamped);
  try {
    localStorage.setItem("vt_doc_font_size", String(clamped));
  } catch {
    // ignore storage errors
  }
}

function setDrawerOpen(open) {
  state.drawerOpen = Boolean(open);
  $("detailDrawer").classList.toggle("collapsed", !state.drawerOpen);
  $("btnToggleDrawer").classList.toggle("open", state.drawerOpen);
  $("btnToggleDrawer").setAttribute("aria-expanded", String(state.drawerOpen));
}

function setTitleEditing(editing) {
  state.editingTitle = Boolean(editing);
  $("titleDisplayWrap").classList.toggle("hidden", state.editingTitle);
  $("titleEditWrap").classList.toggle("hidden", !state.editingTitle);
  if (state.editingTitle && state.activeDoc) {
    $("docTitleInput").value = state.activeDoc.name;
    setTimeout(() => {
      $("docTitleInput").focus();
      $("docTitleInput").select();
    }, 20);
  }
}

function applySidebarWidth(width) {
  const clamped = Math.max(SIDEBAR_MIN, Math.min(SIDEBAR_MAX, Math.round(width)));
  state.sidebarWidth = clamped;
  $("sidebar").style.width = `${clamped}px`;
  try {
    localStorage.setItem("vt_sidebar_width", String(clamped));
  } catch {
    // ignore
  }
}

function initSidebarResizer() {
  const resizer = $("sidebarResizer");
  let startX = 0;
  let startWidth = state.sidebarWidth;

  const onMouseMove = (e) => {
    const delta = e.clientX - startX;
    applySidebarWidth(startWidth + delta);
  };

  const onMouseUp = () => {
    resizer.classList.remove("dragging");
    document.body.classList.remove("resizing-sidebar");
    window.removeEventListener("mousemove", onMouseMove);
    window.removeEventListener("mouseup", onMouseUp);
  };

  resizer.addEventListener("mousedown", (e) => {
    e.preventDefault();
    startX = e.clientX;
    startWidth = $("sidebar").getBoundingClientRect().width;
    resizer.classList.add("dragging");
    document.body.classList.add("resizing-sidebar");
    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
  });

  resizer.addEventListener("dblclick", () => {
    applySidebarWidth(SIDEBAR_DEFAULT);
    toast("侧边栏宽度已恢复默认");
  });
}

/* ---------------- 多选按序一键提取逻辑 ---------------- */

function getSelectionOrder(relPath) {
  const idx = state.selectedDocsOrder.indexOf(relPath);
  return idx === -1 ? 0 : idx + 1;
}

function toggleSelectDoc(relPath) {
  const idx = state.selectedDocsOrder.indexOf(relPath);
  if (idx === -1) {
    state.selectedDocsOrder.push(relPath);
  } else {
    state.selectedDocsOrder.splice(idx, 1);
  }
  syncSelectionUI();
}

function collectFolderDocPaths(folderNode) {
  const paths = [];
  if (!folderNode || !Array.isArray(folderNode.children)) return paths;
  // 先收集当前文件夹直属文稿（按展示顺序），再递归子文件夹
  for (const child of folderNode.children) {
    if (child.type === "file") {
      paths.push(child.path);
    }
  }
  for (const child of folderNode.children) {
    if (child.type === "folder") {
      paths.push(...collectFolderDocPaths(child));
    }
  }
  return paths;
}

function getFolderSelectionStats(folderNode) {
  const paths = collectFolderDocPaths(folderNode);
  const selectedSet = new Set(state.selectedDocsOrder);
  let selectedCount = 0;
  for (const p of paths) {
    if (selectedSet.has(p)) selectedCount += 1;
  }
  return {
    total: paths.length,
    selected: selectedCount,
    allSelected: paths.length > 0 && selectedCount === paths.length,
    paths,
  };
}

function toggleSelectFolder(folderNode) {
  const { total, allSelected, paths } = getFolderSelectionStats(folderNode);
  if (total === 0) {
    toast(`文件夹「${folderNode.name}」内暂时没有文稿`);
    return;
  }
  if (allSelected) {
    const removeSet = new Set(paths);
    state.selectedDocsOrder = state.selectedDocsOrder.filter((p) => !removeSet.has(p));
    toast(`已取消全选「${folderNode.name}」（${total} 篇）`);
  } else {
    const existing = new Set(state.selectedDocsOrder);
    let added = 0;
    for (const p of paths) {
      if (!existing.has(p)) {
        state.selectedDocsOrder.push(p);
        existing.add(p);
        added += 1;
      }
    }
    toast(`已全选「${folderNode.name}」共 ${total} 篇（新增 ${added} 篇），可直接导出合并 .md`, "success");
  }
  syncSelectionUI();
}

function toggleSelectVisibleRecent() {
  const visible = state.recentDocs.filter((doc) =>
    state.platformFilter === "all" ? true : doc.platform === state.platformFilter
  );
  if (!visible.length) {
    toast("当前列表暂无可选文稿");
    return;
  }
  const paths = visible.map((d) => d.path);
  const existing = new Set(state.selectedDocsOrder);
  const allSelected = paths.every((p) => existing.has(p));
  if (allSelected) {
    const rm = new Set(paths);
    state.selectedDocsOrder = state.selectedDocsOrder.filter((p) => !rm.has(p));
    toast(`已取消全选当前 ${paths.length} 篇`);
  } else {
    for (const p of paths) {
      if (!existing.has(p)) {
        state.selectedDocsOrder.push(p);
        existing.add(p);
      }
    }
    toast(`已全选当前列表 ${paths.length} 篇`, "success");
  }
  syncSelectionUI();
}

function reverseSelectionOrder() {
  if (state.selectedDocsOrder.length < 2) return;
  state.selectedDocsOrder.reverse();
  syncSelectionUI();
  toast("已倒转合并顺序");
}

function clearSelection() {
  state.selectedDocsOrder = [];
  syncSelectionUI();
}

function syncSelectionUI() {
  const count = state.selectedDocsOrder.length;
  $("appShell").classList.toggle("has-selection", count > 0);
  renderBatchBar();
  renderTree(state.treeData?.tree || []);
  renderRecentDocs();
}

function renderBatchBar() {
  const bar = $("batchExtractBar");
  const chipsEl = $("batchOrderChips");
  const count = state.selectedDocsOrder.length;

  if (count === 0) {
    bar.classList.add("hidden");
    chipsEl.innerHTML = "";
    return;
  }

  bar.classList.remove("hidden");
  $("batchCountBadge").textContent = `已按顺序勾选 ${count} 篇`;

  chipsEl.innerHTML = state.selectedDocsOrder
    .map((path, idx) => {
      const meta = state.docMetaByPath.get(path);
      const name = meta?.name || path.split("/").pop()?.replace(/\.(md|txt)$/i, "") || path;
      return `
        <span class="order-chip" title="${escapeHtml(name)}">
          <span class="order-chip-num">${idx + 1}</span>
          <span class="order-chip-name">${escapeHtml(name)}</span>
          <button class="order-chip-remove" data-remove-path="${escapeHtml(path)}" type="button" title="移除">×</button>
        </span>
      `;
    })
    .join("");

  chipsEl.querySelectorAll(".order-chip-remove").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      toggleSelectDoc(btn.dataset.removePath);
    });
  });
}

function formatMergedText(docs, includeTitles = true) {
  return docs
    .map((doc, idx) => {
      const body = (doc.content || "").trim();
      if (!includeTitles) return body;
      const plat = doc.platform_label ? `（${doc.platform_label}）` : "";
      return `## ${idx + 1}. ${doc.name}${plat}\n\n${body}`;
    })
    .filter(Boolean)
    .join("\n\n---\n\n");
}

async function fetchSelectedDocsInOrder() {
  if (!state.selectedDocsOrder.length) {
    toast("请先勾选至少 1 篇文稿", "error");
    return [];
  }
  const res = await api("/api/library/docs/batch", {
    method: "POST",
    body: { paths: state.selectedDocsOrder },
  });
  return res.docs || [];
}

async function batchCopyMerged() {
  try {
    const docs = await fetchSelectedDocsInOrder();
    if (!docs.length) return toast("未读取到已选文稿内容", "error");
    const merged = formatMergedText(docs, true);
    await navigator.clipboard.writeText(merged);
    toast(`已按勾选顺序合并复制 ${docs.length} 篇文字！`, "success");
  } catch (err) {
    toast(`一键合并复制失败：${err.message}`, "error");
  }
}

async function openBatchPreviewModal() {
  try {
    const docs = await fetchSelectedDocsInOrder();
    if (!docs.length) return toast("未读取到已选文稿内容", "error");
    state.batchLoadedDocs = docs;
    $("batchPreviewTitle").textContent = `合并提取预览 · 共 ${docs.length} 篇（严格按勾选顺序）`;
    const includeTitles = $("batchIncludeTitles").checked;
    $("batchMergedTextarea").value = formatMergedText(docs, includeTitles);
    $("batchPreviewModal").classList.remove("hidden");
  } catch (err) {
    toast(`加载合并预览失败：${err.message}`, "error");
  }
}

function downloadTextFile(filename, text) {
  const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function batchExportMerged(ext = "md", fromModal = false) {
  try {
    let text = "";
    let count = 0;
    if (fromModal) {
      text = $("batchMergedTextarea").value;
      count = state.batchLoadedDocs.length;
    } else {
      const docs = await fetchSelectedDocsInOrder();
      if (!docs.length) return toast("未读取到已选文稿内容", "error");
      count = docs.length;
      text = formatMergedText(docs, true);
    }
    const stamp = new Date().toISOString().slice(0, 10);
    downloadTextFile(`合并转录文字_${count}篇_${stamp}.${ext}`, text);
    toast(`已按勾选顺序导出合并文件（${count} 篇）`, "success");
  } catch (err) {
    toast(`导出失败：${err.message}`, "error");
  }
}

/* ---------------- 页面视图切换（工作台首页 ↔ 文字详情预览） ---------------- */

function focusUrlInputReady() {
  const input = $("urlInput");
  if (!input || state.activePage !== "home") return;
  setTimeout(() => {
    input.focus();
    const len = input.value.length;
    input.setSelectionRange(len, len);
  }, 30);
}

function appendPastedTextWithAutoNewline(pastedText) {
  const clean = (pastedText || "").replace(/\r\n/g, "\n").trim();
  if (!clean) return;
  const input = $("urlInput");
  const cur = input.value;
  let nextVal = "";
  if (!cur.trim()) {
    nextVal = clean + "\n";
  } else {
    const trimmedRight = cur.replace(/\s+$/, "");
    nextVal = trimmedRight + "\n" + clean + "\n";
  }
  input.value = nextVal;
  input.scrollTop = input.scrollHeight;
  const pos = input.value.length;
  input.setSelectionRange(pos, pos);
  updateUrlCounter();
}

async function showHomeView() {
  if (state.isDirty && state.activeDoc) {
    await saveActiveDocument(true);
  }
  setTitleEditing(false);
  state.activePage = "home";
  $("detailView").classList.add("hidden");
  $("homeView").classList.remove("hidden");
  renderTree(state.treeData?.tree || []);
  renderRecentDocs();
  focusUrlInputReady();
}

function showDetailView() {
  state.activePage = "detail";
  $("homeView").classList.add("hidden");
  $("detailView").classList.remove("hidden");
}

/* ---------------- 设置与鉴权/Cookie 状态 ---------------- */

async function loadSettings() {
  try {
    const cfg = await api("/api/settings");
    state.settings = cfg;
    updateCredPill(cfg);
  } catch (err) {
    console.error(err);
  }
}

function updateCredPill(cfg) {
  const pill = $("btnCredStatus");
  const txt = $("credText");
  if (cfg.has_credentials) {
    pill.className = "status-pill ready";
    txt.textContent = "豆包 2.0 已就绪";
  } else {
    pill.className = "status-pill missing";
    txt.textContent = "未配置豆包 2.0 密钥（点击填写）";
  }
}

function openSettingsModal() {
  const cfg = state.settings || {};
  const mode = cfg.auth_mode || "app_token";
  document.querySelectorAll('input[name="authMode"]').forEach((r) => {
    r.checked = r.value === mode;
  });
  toggleAuthFields(mode);

  $("cfgAppId").value = cfg.app_id || "";
  $("cfgAccessToken").value = cfg.access_token || "";
  $("cfgApiKey").value = cfg.api_key || "";
  $("cfgResourceId").value = cfg.resource_id || "volc.seedasr.sauc.duration";
  $("cfgEnablePunc").checked = cfg.enable_punc !== false;
  $("cfgEnableItn").checked = cfg.enable_itn !== false;
  $("cfgEnableDdc").checked = Boolean(cfg.enable_ddc);

  $("cfgBrowserCookies").value = cfg.browser_cookies || "chrome";
  $("cfgDouyinCookie").value = cfg.douyin_cookie || "";
  $("cfgXhsCookie").value = cfg.xiaohongshu_cookie || "";
  $("cfgBiliCookie").value = cfg.bilibili_cookie || "";

  $("cfgLibraryRoot").value = cfg.library_root || "";
  $("cfgPauseMs").value = cfg.pause_threshold_ms || 1200;
  $("cfgTargetChars").value = cfg.target_para_chars || 180;
  $("cfgMaxChars").value = cfg.max_para_chars || 280;
  $("cfgSaveHeader").checked = cfg.save_metadata_header !== false;
  $("cfgAutoPlatFolder").checked = cfg.auto_platform_folder !== false;

  $("testConnResult").textContent = "";
  $("testConnResult").className = "test-result";
  $("testCookieResult").textContent = "";
  $("testCookieResult").className = "test-result";
  $("settingsModal").classList.remove("hidden");
}

function closeSettingsModal() {
  $("settingsModal").classList.add("hidden");
}

function toggleAuthFields(mode) {
  $("authAppTokenFields").classList.toggle("hidden", mode !== "app_token");
  $("authApiKeyFields").classList.toggle("hidden", mode !== "api_key");
}

function collectSettingsFromForm() {
  const authMode = document.querySelector('input[name="authMode"]:checked')?.value || "app_token";
  return {
    auth_mode: authMode,
    app_id: $("cfgAppId").value.trim(),
    access_token: $("cfgAccessToken").value.trim(),
    api_key: $("cfgApiKey").value.trim(),
    resource_id: $("cfgResourceId").value.trim() || "volc.seedasr.sauc.duration",
    enable_punc: $("cfgEnablePunc").checked,
    enable_itn: $("cfgEnableItn").checked,
    enable_ddc: $("cfgEnableDdc").checked,
    browser_cookies: $("cfgBrowserCookies").value,
    douyin_cookie: $("cfgDouyinCookie").value.trim(),
    xiaohongshu_cookie: $("cfgXhsCookie").value.trim(),
    bilibili_cookie: $("cfgBiliCookie").value.trim(),
    library_root: $("cfgLibraryRoot").value.trim(),
    pause_threshold_ms: Number($("cfgPauseMs").value) || 1200,
    target_para_chars: Number($("cfgTargetChars").value) || 180,
    max_para_chars: Number($("cfgMaxChars").value) || 280,
    save_metadata_header: $("cfgSaveHeader").checked,
    auto_platform_folder: $("cfgAutoPlatFolder").checked,
  };
}

async function saveSettingsFromModal() {
  try {
    const payload = collectSettingsFromForm();
    const updated = await api("/api/settings", { method: "POST", body: payload });
    state.settings = updated;
    updateCredPill(updated);
    closeSettingsModal();
    await loadLibraryTree();
    toast("设置已保存", "success");
  } catch (err) {
    toast(err.message, "error");
  }
}

async function testDoubaoConnection() {
  const resEl = $("testConnResult");
  resEl.textContent = "正在连接火山引擎验证...";
  resEl.className = "test-result";
  try {
    const payload = collectSettingsFromForm();
    const res = await api("/api/settings/test", { method: "POST", body: payload });
    resEl.textContent = res.message || "连接成功！";
    resEl.className = "test-result ok";
  } catch (err) {
    resEl.textContent = err.message;
    resEl.className = "test-result err";
  }
}

async function testBrowserCookieRead() {
  const resEl = $("testCookieResult");
  const browser = $("cfgBrowserCookies").value;
  resEl.textContent = "正在检测本机浏览器 Cookie...";
  resEl.className = "test-result";
  try {
    const res = await api("/api/settings/test-cookies", { method: "POST", body: { browser } });
    resEl.textContent = res.message;
    resEl.className = `test-result ${res.ok ? "ok" : "err"}`;
  } catch (err) {
    resEl.textContent = err.message;
    resEl.className = "test-result err";
  }
}

/* ---------------- 文稿库目录树（真实文件夹层级 + 置顶优先） ---------------- */

function indexTreeDocs(nodes) {
  for (const node of nodes) {
    if (node.type === "file") {
      state.docMetaByPath.set(node.path, node);
    } else if (node.type === "folder" && Array.isArray(node.children)) {
      indexTreeDocs(node.children);
    }
  }
}

async function loadLibraryTree() {
  const q = $("searchInput").value.trim();
  try {
    const data = await api(`/api/library/tree?q=${encodeURIComponent(q)}`);
    state.treeData = data;
    state.folders = data.folders || [];
    state.recentDocs = data.recent_docs || [];
    state.docMetaByPath.clear();
    indexTreeDocs(data.tree || []);
    // 清理已不存在的旧勾选路径（仅非搜索态清理）
    if (!q) {
      state.selectedDocsOrder = state.selectedDocsOrder.filter((p) => state.docMetaByPath.has(p));
    }
    // 自动展开置顶文件夹，方便直接看到收藏内容
    (data.pinned_folders || []).forEach((p) => state.expandedFolders.add(p));

    $("libraryCount").textContent = `共 ${data.total_files} 篇文稿`;
    $("libraryRootDisplay").textContent = data.root;
    $("libraryRootDisplay").title = data.root;

    renderFolderSelects();
    renderTree(data.tree || []);
    renderRecentDocs();
    renderBatchBar();
  } catch (err) {
    toast(`加载文稿库失败：${err.message}`, "error");
  }
}

function renderFolderSelects() {
  const targetSel = $("targetFolderSelect");
  const moveSel = $("moveDocSelect");

  const folderOptions = state.folders
    .map((f) => {
      const val = f.path === "" ? "__root__" : f.path;
      return `<option value="${escapeHtml(val)}">${escapeHtml(f.label)}</option>`;
    })
    .join("");

  targetSel.innerHTML = `
    <optgroup label="智能自动识别">
      <option value="__auto__">✨ 自动识别三平台（小红书 / 抖音 / B站）</option>
    </optgroup>
    <optgroup label="指定存入文件夹">
      ${folderOptions}
    </optgroup>
  `;

  const validValues = new Set(["__auto__", "__root__", ...state.folders.map((f) => f.path)]);
  if (!validValues.has(state.saveTargetFolder)) {
    state.saveTargetFolder = "__auto__";
  }
  targetSel.value = state.saveTargetFolder;

  const moveOptions = state.folders
    .map((f) => `<option value="${escapeHtml(f.path)}">${escapeHtml(f.label)}</option>`)
    .join("");
  moveSel.innerHTML = `<option value="__placeholder__" disabled selected>移动到文件夹...</option>` + moveOptions;
}

function renderTree(nodes) {
  const container = $("folderTree");
  container.innerHTML = "";

  if (!nodes.length) {
    container.innerHTML = `<div class="tree-empty">当前没有文稿，粘贴链接即可提取</div>`;
    return;
  }

  const frag = document.createDocumentFragment();
  nodes.forEach((node) => frag.appendChild(createTreeNodeEl(node)));
  container.appendChild(frag);
}

function createTreeNodeEl(node) {
  const wrap = document.createElement("div");

  if (node.type === "folder") {
    const isExpanded = state.expandedFolders.has(node.path) || Boolean($("searchInput").value.trim());
    const row = document.createElement("div");
    row.className = "tree-folder-row";
    if (node.pinned) row.classList.add("pinned-folder");
    row.dataset.folder = node.path;

    const pinMark = node.pinned ? `<span class="pin-indicator" title="已置顶">📌</span>` : "";
    const pinTitle = node.pinned ? "取消置顶" : "置顶文件夹";
    const selStats = getFolderSelectionStats(node);
    const selectAllBtnHtml =
      selStats.total > 0
        ? `<button class="mini-btn ${selStats.allSelected ? "select-all-active" : ""}" data-act="select_all" title="${selStats.allSelected ? `取消全选该文件夹（${selStats.total} 篇）` : `全选该文件夹内全部 ${selStats.total} 篇`}">☑</button>`
        : "";
    const selectedChipHtml =
      selStats.selected > 0
        ? `<span class="folder-select-chip" title="已勾选 ${selStats.selected}/${selStats.total} 篇">${selStats.allSelected ? "全选" : `${selStats.selected}/${selStats.total}`}</span>`
        : "";

    row.innerHTML = `
      <span class="tree-chevron ${isExpanded ? "open" : ""}">▶</span>
      <span>${node.pinned ? "📂" : "📁"}</span>
      <span class="tree-name" title="${escapeHtml(node.path)}">${escapeHtml(node.name)}</span>
      ${pinMark}
      ${selectedChipHtml}
      <span class="tree-count">${node.count}</span>
      <span class="row-hover-actions">
        ${selectAllBtnHtml}
        <button class="mini-btn ${node.pinned ? "pin-active" : ""}" data-act="pin" title="${pinTitle}">📌</button>
        <button class="mini-btn" data-act="sub" title="新建子文件夹">＋</button>
        <button class="mini-btn" data-act="rename" title="重命名文件夹">✎</button>
        <button class="mini-btn danger" data-act="del" title="删除文件夹">✕</button>
      </span>
    `;

    row.addEventListener("click", (e) => {
      const actBtn = e.target.closest(".mini-btn");
      if (actBtn) {
        e.stopPropagation();
        const act = actBtn.dataset.act;
        if (act === "select_all") toggleSelectFolder(node);
        else if (act === "pin") togglePinFolder(node.path, node.name);
        else if (act === "sub") promptCreateFolder(node.path);
        else if (act === "rename") promptRenameFolder(node.path, node.name);
        else if (act === "del") confirmDeleteFolder(node.path, node.name, node.count);
        return;
      }

      // 单击文件夹仅展开/收起浏览，不篡改顶部「保存到：自动识别三平台」设置
      if (state.expandedFolders.has(node.path)) {
        state.expandedFolders.delete(node.path);
      } else {
        state.expandedFolders.add(node.path);
      }
      renderTree(state.treeData?.tree || []);
    });

    bindFolderDropTarget(row, node.path);
    wrap.appendChild(row);

    if (isExpanded && node.children && node.children.length > 0) {
      const childrenBox = document.createElement("div");
      childrenBox.className = "tree-children";
      node.children.forEach((child) => childrenBox.appendChild(createTreeNodeEl(child)));
      wrap.appendChild(childrenBox);
    }
  } else {
    const row = document.createElement("div");
    row.className = "tree-file-row";
    if (state.activePage === "detail" && state.activeDoc && state.activeDoc.path === node.path) {
      row.classList.add("active-doc");
    }
    row.draggable = true;
    row.dataset.path = node.path;

    const platClass = node.platform || "";
    const orderNum = getSelectionOrder(node.path);
    const seqBadge = node.folder_seq ? `<span class="file-seq-num" title="当前文件夹第 ${node.folder_seq} 篇（按加入时间倒序）">${node.folder_seq}</span>` : "";
    row.innerHTML = `
      <button class="select-order-box ${orderNum ? "checked" : ""}" data-select-path="${escapeHtml(node.path)}" type="button" title="${orderNum ? `已选第 ${orderNum} 位，点击取消` : "勾选加入一键合并提取"}">${orderNum || ""}</button>
      ${seqBadge}
      <span class="plat-dot ${platClass}" title="${escapeHtml(node.platform_label || "文稿")}"></span>
      <span class="tree-name" title="${escapeHtml(node.name)}">${escapeHtml(node.name)}</span>
      <span class="row-hover-actions">
        <button class="mini-btn danger" data-act="del" title="删除文稿">✕</button>
      </span>
    `;

    row.addEventListener("click", (e) => {
      const selBtn = e.target.closest(".select-order-box");
      if (selBtn) {
        e.stopPropagation();
        toggleSelectDoc(node.path);
        return;
      }
      const delBtn = e.target.closest(".mini-btn");
      if (delBtn) {
        e.stopPropagation();
        confirmDeleteDoc(node.path, node.name);
        return;
      }
      openDocument(node.path);
    });

    row.addEventListener("dragstart", (e) => {
      state.dragFilePath = node.path;
      e.dataTransfer.setData("text/plain", node.path);
      e.dataTransfer.effectAllowed = "move";
    });

    row.addEventListener("dragend", () => {
      state.dragFilePath = null;
      document.querySelectorAll(".drag-over").forEach((el) => el.classList.remove("drag-over"));
    });

    wrap.appendChild(row);
  }

  return wrap;
}

function bindFolderDropTarget(el, folderPath) {
  el.addEventListener("dragover", (e) => {
    if (!state.dragFilePath) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    el.classList.add("drag-over");
  });
  el.addEventListener("dragleave", () => el.classList.remove("drag-over"));
  el.addEventListener("drop", async (e) => {
    el.classList.remove("drag-over");
    const filePath = state.dragFilePath || e.dataTransfer.getData("text/plain");
    if (!filePath) return;
    e.preventDefault();
    await moveDocumentTo(filePath, folderPath);
  });
}

async function togglePinFolder(folderPath, name) {
  try {
    const res = await api("/api/library/folder/pin", {
      method: "POST",
      body: { path: folderPath },
    });
    await loadLibraryTree();
    toast(res.pinned ? `已置顶文件夹「${name}」` : `已取消置顶「${name}」`, "success");
  } catch (err) {
    toast(err.message, "error");
  }
}

/* ---------------- 工作台首页：最近已转录文稿列表 ---------------- */

function renderRecentDocs() {
  const grid = $("recentGrid");
  const empty = $("emptyState");
  const list = state.recentDocs.filter((doc) => {
    if (state.platformFilter === "all") return true;
    return doc.platform === state.platformFilter;
  });

  if (!state.recentDocs.length) {
    grid.innerHTML = "";
    grid.classList.add("hidden");
    empty.classList.remove("hidden");
    $("recentCountLabel").textContent = "粘贴上方链接即可开始提取";
    return;
  }

  empty.classList.add("hidden");
  grid.classList.remove("hidden");
  $("recentCountLabel").textContent = `共 ${list.length} 篇 · 点击卡片即可预览文字详情`;

  if (!list.length) {
    grid.innerHTML = `<div class="tree-empty" style="grid-column:1/-1;">该平台下暂无文稿</div>`;
    return;
  }

  grid.innerHTML = list
    .map((doc) => {
      const platCls = doc.platform || "";
      const platName = doc.platform_label || "文稿";
      const folderName = doc.folder ? `📁 ${doc.folder}` : "📁 根目录";
      const orderNum = getSelectionOrder(doc.path);
      const seqTag = doc.folder_seq ? `<span class="card-seq-tag" title="所在文件夹倒序编号">#${doc.folder_seq}</span>` : "";
      const metaRight = [doc.duration_label ? `⏱ ${doc.duration_label}` : "", `${doc.char_count || 0} 字`]
        .filter(Boolean)
        .join(" · ");
      return `
        <div class="doc-card ${orderNum ? "selected-card" : ""}" data-path="${escapeHtml(doc.path)}">
          <div class="doc-card-head">
            <div class="doc-card-head-left">
              <button class="select-order-box ${orderNum ? "checked" : ""}" data-select-path="${escapeHtml(doc.path)}" type="button" title="${orderNum ? `已按序勾选第 ${orderNum} 篇，点击取消` : "勾选加入一键合并提取"}">${orderNum || ""}</button>
              <span class="plat-pill ${platCls}">${escapeHtml(platName)}</span>
              ${seqTag}
            </div>
            <span class="doc-card-folder" title="${escapeHtml(folderName)}">${escapeHtml(folderName)}</span>
          </div>
          <div class="doc-card-title">${escapeHtml(doc.name)}</div>
          <div class="doc-card-snippet">${escapeHtml(doc.snippet || "点击查看正文...")}</div>
          <div class="doc-card-foot">
            <span>${escapeHtml(metaRight)} · ${escapeHtml(doc.updated_at || "")}</span>
            <span class="doc-card-open-hint">查看详情 →</span>
          </div>
        </div>
      `;
    })
    .join("");

  grid.querySelectorAll(".doc-card").forEach((card) => {
    card.addEventListener("click", (e) => {
      const selBtn = e.target.closest(".select-order-box");
      if (selBtn) {
        e.stopPropagation();
        toggleSelectDoc(selBtn.dataset.selectPath);
        return;
      }
      openDocument(card.dataset.path);
    });
  });
}

/* ---------------- 文件夹 CRUD 与一键按平台归类 ---------------- */

function showPromptModal({ title, bodyHtml, confirmText = "确定", onConfirm }) {
  $("promptTitle").textContent = title;
  $("promptBody").innerHTML = bodyHtml;
  $("btnConfirmPrompt").textContent = confirmText;
  state.promptCallback = onConfirm;
  $("promptModal").classList.remove("hidden");
  const firstInput = $("promptBody").querySelector("input");
  if (firstInput) {
    setTimeout(() => {
      firstInput.focus();
      firstInput.select();
    }, 30);
  }
}

function closePromptModal() {
  $("promptModal").classList.add("hidden");
  state.promptCallback = null;
}

function promptCreateFolder(parentPath = "") {
  const realParent = parentPath === "__auto__" || parentPath === "__root__" ? "" : parentPath;
  const parentLabel = realParent ? `文稿库 / ${realParent}` : "文稿库（根目录）";
  showPromptModal({
    title: "新建文件夹",
    bodyHtml: `
      <div class="form-group">
        <label>父级位置：${escapeHtml(parentLabel)}</label>
        <input type="text" id="promptFolderName" placeholder="例如：收藏、爆款拆解、面试素材" />
      </div>
    `,
    onConfirm: async () => {
      const name = $("promptFolderName").value.trim();
      if (!name) return toast("请输入文件夹名称", "error");
      const res = await api("/api/library/folder", {
        method: "POST",
        body: { parent_path: realParent, name },
      });
      if (realParent) state.expandedFolders.add(realParent);
      state.expandedFolders.add(res.path);
      closePromptModal();
      await loadLibraryTree();
      toast(`已创建文件夹「${res.name}」（鼠标移上去点 📌 可置顶）`, "success");
    },
  });
}

function promptRenameFolder(folderPath, currentName) {
  showPromptModal({
    title: "重命名文件夹",
    bodyHtml: `
      <div class="form-group">
        <label>新文件夹名称</label>
        <input type="text" id="promptRenameInput" value="${escapeHtml(currentName)}" />
      </div>
    `,
    onConfirm: async () => {
      const newName = $("promptRenameInput").value.trim();
      if (!newName) return toast("名称不能为空", "error");
      const res = await api("/api/library/folder", {
        method: "PATCH",
        body: { path: folderPath, new_name: newName },
      });
      if (state.saveTargetFolder === folderPath) state.saveTargetFolder = res.path;
      state.expandedFolders.add(res.path);
      if (state.activeDoc && state.activeDoc.path.startsWith(folderPath + "/")) {
        const nextDocPath = res.path + state.activeDoc.path.slice(folderPath.length);
        await openDocument(nextDocPath);
      }
      closePromptModal();
      await loadLibraryTree();
      toast("文件夹已重命名", "success");
    },
  });
}

function confirmDeleteFolder(folderPath, name, count) {
  const warn =
    count > 0
      ? `文件夹「${name}」内还有 <strong>${count}</strong> 篇文稿，删除后会把该文件夹及内部文稿一并从硬盘删除，确定继续吗？`
      : `确定删除空文件夹「${name}」吗？`;
  showPromptModal({
    title: "删除文件夹",
    confirmText: "确认删除",
    bodyHtml: `<p style="line-height:1.6;color:#334155;">${warn}</p>`,
    onConfirm: async () => {
      await api("/api/library/folder", { method: "DELETE", body: { path: folderPath } });
      if (state.saveTargetFolder === folderPath || state.saveTargetFolder.startsWith(folderPath + "/")) {
        state.saveTargetFolder = "__auto__";
      }
      if (state.activeDoc && state.activeDoc.path.startsWith(folderPath + "/")) {
        state.activeDoc = null;
        await showHomeView();
      }
      closePromptModal();
      await loadLibraryTree();
      toast(`已删除文件夹「${name}」`, "success");
    },
  });
}

async function organizeRootDocsByPlatform() {
  try {
    const res = await api("/api/library/organize-by-platform", { method: "POST" });
    if (res.moved_count === 0) {
      toast("根目录没有待整理的文稿，均已在对应文件夹中");
      return;
    }
    res.items.forEach((it) => {
      if (it.folder) state.expandedFolders.add(it.folder);
      if (state.activeDoc && state.activeDoc.path === it.from) {
        state.activeDoc.path = it.to;
      }
    });
    await loadLibraryTree();
    if (state.activePage === "detail" && state.activeDoc) {
      await openDocument(state.activeDoc.path);
    }
    toast(`已自动将 ${res.moved_count} 篇文稿按平台归纳到对应文件夹！`, "success");
  } catch (err) {
    toast(`归类失败：${err.message}`, "error");
  }
}

/* ---------------- 文稿详情预览与编辑 ---------------- */

async function openDocument(relPath) {
  if (state.isDirty && state.activeDoc && state.activeDoc.path !== relPath) {
    await saveActiveDocument(true);
  }
  try {
    const doc = await api(`/api/library/doc?path=${encodeURIComponent(relPath)}`);
    state.activeDoc = doc;
    state.isDirty = false;
    state.viewMode = "preview";
    setTitleEditing(false);
    setDrawerOpen(false); // 每次打开默认收起多余按钮抽屉，最大化正文视野
    showDetailView();
    renderActiveDoc();
    renderTree(state.treeData?.tree || []);
  } catch (err) {
    toast(`打开文稿失败：${err.message}`, "error");
  }
}

function renderActiveDoc() {
  const doc = state.activeDoc;
  if (!doc) return showHomeView();

  $("dirtyBadge").classList.toggle("hidden", !state.isDirty);

  $("docTitleDisplay").textContent = doc.name;
  $("docTitleDisplay").title = doc.name;
  $("docTitleInput").value = doc.name;
  $("docEditor").value = doc.content || "";

  const folderText = doc.folder ? `位置：文稿库 / ${doc.folder}` : "位置：文稿库（根目录）";
  $("docBreadcrumb").textContent = folderText;

  const badges = [];
  if (doc.platform_label) {
    badges.push(`<span class="plat-pill ${doc.platform || ""}">${escapeHtml(doc.platform_label)}</span>`);
  }
  if (doc.duration_label) badges.push(`<span class="meta-badge">时长 ${escapeHtml(doc.duration_label)}</span>`);
  badges.push(`<span class="meta-badge">${doc.char_count || 0} 字</span>`);
  if (doc.source_url) {
    badges.push(`<a class="meta-link" href="${escapeHtml(doc.source_url)}" target="_blank" rel="noopener">查看原视频 ↗</a>`);
  }
  $("docBadges").innerHTML = badges.join("");

  document.querySelectorAll("#viewModeSwitch .seg-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.mode === state.viewMode);
  });

  $("docPreviewView").classList.toggle("hidden", state.viewMode !== "preview");
  $("docEditor").classList.toggle("hidden", state.viewMode !== "edit");
  $("docTimestampView").classList.toggle("hidden", state.viewMode !== "timestamped");
  $("btnSaveDoc").classList.toggle("hidden", state.viewMode !== "edit" && !state.isDirty);

  if (state.viewMode === "preview") {
    renderPreviewParagraphs(doc.content || "");
  } else if (state.viewMode === "timestamped") {
    renderTimestampView(doc);
  }

  $("moveDocSelect").selectedIndex = 0;
}

function renderPreviewParagraphs(text) {
  const box = $("docPreviewView");
  const paras = (text || "")
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (!paras.length) {
    box.innerHTML = `<div class="tree-empty">正文为空，可点右上角 ▾ 切换到「编辑文字」添加内容</div>`;
    return;
  }
  box.innerHTML = paras
    .map((p) => `<p class="preview-para">${escapeHtml(p).replace(/\n/g, "<br/>")}</p>`)
    .join("");
}

function renderTimestampView(doc) {
  const box = $("docTimestampView");
  if (!doc.timestamped_content) {
    box.innerHTML = `<div class="tree-empty">当前文稿没有关联时间码缓存，请使用「阅读预览」查看纯净分段正文。</div>`;
    return;
  }
  const paras = doc.timestamped_content.split(/\n\n+/).filter(Boolean);
  box.innerHTML = paras
    .map((line) => {
      const m = line.match(/^\[([0-9:]+)\]\s*(.*)$/s);
      if (m) {
        return `<div class="ts-para"><span class="ts-tag">${escapeHtml(m[1])}</span>${escapeHtml(m[2])}</div>`;
      }
      return `<div class="ts-para">${escapeHtml(line)}</div>`;
    })
    .join("");
}

async function saveTitleInline() {
  if (!state.activeDoc) return;
  const newTitle = $("docTitleInput").value.trim();
  if (!newTitle) {
    toast("标题不能为空", "error");
    return;
  }
  if (newTitle === state.activeDoc.name) {
    setTitleEditing(false);
    return;
  }
  await saveActiveDocument(false, newTitle);
  setTitleEditing(false);
}

async function saveActiveDocument(silent = false, explicitTitle = null) {
  if (!state.activeDoc) return;
  const newTitle = explicitTitle !== null ? explicitTitle : state.activeDoc.name;
  const content = $("docEditor").value;
  try {
    const updated = await api("/api/library/doc", {
      method: "PUT",
      body: {
        path: state.activeDoc.path,
        content,
        new_title: newTitle,
      },
    });
    state.activeDoc = updated;
    state.isDirty = false;
    $("dirtyBadge").classList.add("hidden");
    renderActiveDoc();
    await loadLibraryTree();
    if (!silent) toast("已保存到本地文件", "success");
  } catch (err) {
    toast(`保存失败：${err.message}`, "error");
  }
}

async function moveDocumentTo(filePath, targetFolder) {
  try {
    const moved = await api("/api/library/doc/move", {
      method: "POST",
      body: { path: filePath, target_folder: targetFolder },
    });
    if (targetFolder) state.expandedFolders.add(targetFolder);
    if (state.activeDoc && state.activeDoc.path === filePath) {
      state.activeDoc = moved;
      if (state.activePage === "detail") renderActiveDoc();
    }
    await loadLibraryTree();
    toast(`已移动到「${targetFolder || "文稿库根目录"}」`, "success");
  } catch (err) {
    toast(`移动失败：${err.message}`, "error");
  }
}

function confirmDeleteDoc(relPath, name) {
  showPromptModal({
    title: "删除文稿",
    confirmText: "确认删除",
    bodyHtml: `<p style="line-height:1.6;">确定永久删除文稿「<strong>${escapeHtml(name)}</strong>」吗？硬盘上对应的 .md 文件也会一并移除。</p>`,
    onConfirm: async () => {
      await api("/api/library/doc", { method: "DELETE", body: { path: relPath } });
      if (state.activeDoc && state.activeDoc.path === relPath) {
        state.activeDoc = null;
        await showHomeView();
      }
      closePromptModal();
      await loadLibraryTree();
      toast("文稿已删除", "success");
    },
  });
}

function promptResegmentDoc() {
  if (!state.activeDoc) return;
  const cfg = state.settings || {};
  showPromptModal({
    title: "重新智能分段",
    confirmText: "立即重新分段",
    bodyHtml: `
      <div class="form-group">
        <label>停顿分段阈值（毫秒，越小分段越密）</label>
        <input type="number" id="resegPause" value="${cfg.pause_threshold_ms || 1200}" min="400" max="5000" step="100" />
      </div>
      <div class="form-group">
        <label>理想每段字数</label>
        <input type="number" id="resegTarget" value="${cfg.target_para_chars || 180}" min="60" max="500" step="20" />
      </div>
      <div class="form-group">
        <label>单段最大字数上限</label>
        <input type="number" id="resegMax" value="${cfg.max_para_chars || 280}" min="120" max="800" step="20" />
      </div>
    `,
    onConfirm: async () => {
      const updated = await api("/api/library/doc/resegment", {
        method: "POST",
        body: {
          path: state.activeDoc.path,
          pause_threshold_ms: Number($("resegPause").value) || 1200,
          target_para_chars: Number($("resegTarget").value) || 180,
          max_para_chars: Number($("resegMax").value) || 280,
        },
      });
      state.activeDoc = updated;
      state.isDirty = false;
      closePromptModal();
      renderActiveDoc();
      await loadLibraryTree();
      toast("已按新参数重新纯净分段并保存", "success");
    },
  });
}

async function copyCurrentText() {
  if (!state.activeDoc) return;
  const text =
    state.viewMode === "timestamped" && state.activeDoc.timestamped_content
      ? state.activeDoc.timestamped_content
      : $("docEditor").value;
  try {
    await navigator.clipboard.writeText(text);
    toast(state.viewMode === "timestamped" ? "已复制带时间码正文" : "已复制纯净分段正文", "success");
  } catch {
    toast("复制失败，请手动全选复制", "error");
  }
}

/* ---------------- 粘贴链接实时计数（与后端提取规则完全一致） ---------------- */

const CLIENT_URL_RE = /https?:\/\/[^\s<>"'\]）)】》，。！？、；]+/g;

function parseInputUrls(rawText) {
  const matches = (rawText || "").match(CLIENT_URL_RE) || [];
  const seen = new Set();
  const urls = [];
  let duplicateCount = 0;

  for (const m of matches) {
    const clean = m.replace(/[.,;:!?，。；：！？)）\]】》"']+$/g, "");
    if (!clean) continue;
    if (seen.has(clean)) {
      duplicateCount += 1;
    } else {
      seen.add(clean);
      urls.push(clean);
    }
  }

  const counts = { xiaohongshu: 0, douyin: 0, bilibili: 0, other: 0 };
  for (const u of urls) {
    const low = u.toLowerCase();
    if (low.includes("bilibili.com") || low.includes("b23.tv") || low.includes("bili2233.cn")) {
      counts.bilibili += 1;
    } else if (low.includes("douyin.com") || low.includes("iesdouyin.com") || low.includes("v.douyin.com")) {
      counts.douyin += 1;
    } else if (low.includes("xiaohongshu.com") || low.includes("xhslink.com") || low.includes("xhscdn.com")) {
      counts.xiaohongshu += 1;
    } else {
      counts.other += 1;
    }
  }

  return { urls, total: urls.length, duplicateCount, counts };
}

function updateUrlCounter() {
  const raw = $("urlInput").value;
  const infoEl = $("urlCounterInfo");
  const clearBtn = $("btnClearUrls");
  const startBtn = $("btnStartExtract");

  clearBtn.classList.toggle("hidden", !raw.trim());
  const { total, duplicateCount, counts } = parseInputUrls(raw);

  if (total === 0) {
    if (raw.trim()) {
      infoEl.innerHTML = `<span class="url-counter-empty" style="color:#c2410c;">暂未识别到有效视频链接，请检查粘贴内容</span>`;
    } else {
      infoEl.innerHTML = `<span class="url-counter-empty">粘贴链接或分享口令后，将实时统计视频数量</span>`;
    }
    startBtn.textContent = "开始提取文字";
    return;
  }

  const parts = [`<span class="url-count-total">已识别 ${total} 个视频</span>`];
  if (counts.douyin > 0) parts.push(`<span class="plat-pill douyin">抖音 ${counts.douyin}</span>`);
  if (counts.xiaohongshu > 0) parts.push(`<span class="plat-pill xiaohongshu">小红书 ${counts.xiaohongshu}</span>`);
  if (counts.bilibili > 0) parts.push(`<span class="plat-pill bilibili">B站 ${counts.bilibili}</span>`);
  if (counts.other > 0) parts.push(`<span class="plat-pill">其他 ${counts.other}</span>`);
  if (duplicateCount > 0) {
    parts.push(`<span class="url-count-dup">（已自动去重 ${duplicateCount} 条）</span>`);
  }
  infoEl.innerHTML = parts.join("");
  startBtn.textContent = `开始提取文字（${total} 个）`;
}

/* ---------------- 提取与任务轮询 ---------------- */

async function startUrlExtraction() {
  const raw = $("urlInput").value.trim();
  if (!raw) {
    toast("请先粘贴小红书、抖音或 B站链接", "error");
    return;
  }
  if (state.settings && !state.settings.has_credentials) {
    toast("请先在右上角「设置」中填入豆包 2.0 密钥", "error");
    openSettingsModal();
    return;
  }

  const btn = $("btnStartExtract");
  btn.disabled = true;
  try {
    const folderPath = $("targetFolderSelect").value || "__auto__";
    const res = await api("/api/extract", {
      method: "POST",
      body: { input_text: raw, folder_path: folderPath },
    });
    $("urlInput").value = "";
    updateUrlCounter();
    toast(`已加入 ${res.tasks.length} 个提取任务`, "success");
    await pollTasks();
    ensurePolling();
  } catch (err) {
    toast(err.message, "error");
  } finally {
    btn.disabled = false;
  }
}

async function uploadLocalMedia(file) {
  if (!file) return;
  if (state.settings && !state.settings.has_credentials) {
    toast("请先在右上角「设置」中填入豆包 2.0 密钥", "error");
    openSettingsModal();
    return;
  }
  const fd = new FormData();
  fd.append("file", file);
  fd.append("folder_path", $("targetFolderSelect").value || "__auto__");
  try {
    await api("/api/extract/upload", { method: "POST", body: fd });
    toast(`已开始识别本地文件：${file.name}`, "success");
    await pollTasks();
    ensurePolling();
  } catch (err) {
    toast(`上传失败：${err.message}`, "error");
  }
}

function ensurePolling() {
  if (state.pollTimer) return;
  state.pollTimer = setInterval(pollTasks, 1200);
}

async function cancelTask(taskId) {
  try {
    await api(`/api/tasks/${encodeURIComponent(taskId)}/cancel`, { method: "POST" });
    toast("已取消该任务并释放通道");
    await pollTasks();
  } catch (err) {
    toast(`取消失败：${err.message}`, "error");
  }
}

async function dismissTask(taskId) {
  try {
    await api(`/api/tasks/${encodeURIComponent(taskId)}`, { method: "DELETE" });
    await pollTasks();
  } catch (err) {
    toast(`忽略失败：${err.message}`, "error");
  }
}

function updateBackendUpdateBanner(updatePending, runningCount) {
  const btn = $("btnApplyUpdate");
  if (!btn) return;
  if (!updatePending) {
    btn.classList.add("hidden");
    return;
  }
  btn.classList.remove("hidden");
  if (runningCount > 0) {
    btn.classList.add("busy");
    btn.textContent = `🔄 新版本就绪（待 ${runningCount} 个任务跑完应用）`;
  } else {
    btn.classList.remove("busy");
    btn.textContent = "🔄 安全应用后台新版本";
  }
}

async function applySafeBackendRestart() {
  try {
    const res = await api("/api/restart", { method: "POST" });
    toast(res.message || "后台正在安全重启，约 2 秒后请自行按 Cmd+R 刷新页面", "success");
    $("btnApplyUpdate").classList.add("hidden");
  } catch (err) {
    toast(err.message, "error");
  }
}

async function pollTasks() {
  try {
    const res = await api("/api/tasks");
    const tasks = res.tasks || [];
    state.tasks = tasks;
    renderTasks(tasks);
    updateBackendUpdateBanner(Boolean(res.update_pending), Number(res.running_count || 0));

    let hasNewCompleted = false;
    for (const t of tasks) {
      if (t.status === "completed" && t.doc_path && !state.seenCompletedTasks.has(t.id)) {
        state.seenCompletedTasks.add(t.id);
        hasNewCompleted = true;
        if (t.doc_folder) state.expandedFolders.add(t.doc_folder);
      }
    }

    if (hasNewCompleted) {
      await loadLibraryTree();
      toast("转录完成！已自动归类保存，点击记录即可查看详情", "success");
    }

    const anyRunning = tasks.some((t) => t.status === "running");
    if (!anyRunning && state.pollTimer) {
      clearInterval(state.pollTimer);
      state.pollTimer = null;
    }
  } catch {
    // 静默忽略偶发抖动
  }
}

async function retryTask(taskId) {
  try {
    await api(`/api/tasks/${encodeURIComponent(taskId)}/retry`, { method: "POST" });
    toast("已重新加入提取队列", "success");
    await pollTasks();
    ensurePolling();
  } catch (err) {
    toast(`重试失败：${err.message}`, "error");
  }
}

async function retryAllFailedTasks() {
  try {
    const res = await api("/api/tasks/retry-failed", { method: "POST" });
    if (!res.count) {
      toast("当前没有可重试的失败任务");
      return;
    }
    toast(`已将 ${res.count} 个失败任务重新排队提取`, "success");
    await pollTasks();
    ensurePolling();
  } catch (err) {
    toast(`批量重试失败：${err.message}`, "error");
  }
}

function renderTasks(tasks) {
  const panel = $("tasksPanel");
  const list = $("tasksList");
  const retryAllBtn = $("btnRetryAllFailed");
  if (!tasks.length) {
    panel.classList.add("hidden");
    retryAllBtn.classList.add("hidden");
    return;
  }
  panel.classList.remove("hidden");
  const failedRetryable = tasks.filter((t) => t.status === "failed" && t.url).length;
  retryAllBtn.classList.toggle("hidden", failedRetryable === 0);
  if (failedRetryable > 0) {
    retryAllBtn.textContent = `↻ 重试全部失败 (${failedRetryable})`;
  }

  list.innerHTML = tasks
    .map((t) => {
      const pct = t.progress || 0;
      const platCls = t.platform || "";
      const channelTag = t.channel_info
        ? `<span class="task-channel-tag">${escapeHtml(t.channel_info)}</span>`
        : "";
      const folderTag = t.doc_folder
        ? `<span class="meta-badge">📁 ${escapeHtml(t.doc_folder)}</span>`
        : "";
      let rightAction = "";
      if (t.status === "completed" && t.doc_path) {
        rightAction = `${channelTag}${folderTag}<button class="task-view-btn" type="button">查看文字 →</button>`;
      } else if (t.status === "running") {
        rightAction = `${channelTag}<span class="task-stage">${escapeHtml(t.stage)} · ${Math.round(pct)}%</span><button class="task-cancel-btn" data-cancel-id="${escapeHtml(t.id)}" type="button" title="中断或取消该任务">✕ 取消</button>`;
      } else if (t.status === "failed") {
        const retryTop = t.url ? `<button class="task-retry-btn" data-retry-id="${escapeHtml(t.id)}" type="button">↻ 重试</button>` : "";
        rightAction = `${channelTag}<span class="task-stage">${escapeHtml(t.stage)}</span>${retryTop}<button class="task-ignore-btn" data-dismiss-id="${escapeHtml(t.id)}" type="button" title="忽略并移除此失败记录">忽略</button>`;
      } else if (t.status === "cancelled") {
        const retryTop = t.url ? `<button class="task-retry-btn" data-retry-id="${escapeHtml(t.id)}" type="button">↻ 重新提取</button>` : "";
        rightAction = `<span class="task-stage">已取消</span>${retryTop}<button class="task-ignore-btn" data-dismiss-id="${escapeHtml(t.id)}" type="button">忽略</button>`;
      } else {
        rightAction = `${channelTag}<span class="task-stage">${escapeHtml(t.stage)}</span>`;
      }
      const preview =
        t.status === "running" && t.preview_text
          ? `<div class="task-preview">实时识别：${escapeHtml(t.preview_text)}</div>`
          : "";
      const errHtml = t.error
        ? `<div class="task-error">
            <span class="task-error-text">${escapeHtml(t.error)}</span>
            <div class="task-error-actions">
              ${t.url ? `<button class="task-bubble-retry-btn" data-retry-id="${escapeHtml(t.id)}" type="button">↻ 立即重试</button>` : ""}
              <button class="task-ignore-btn" data-dismiss-id="${escapeHtml(t.id)}" type="button">忽略</button>
            </div>
          </div>`
        : "";
      const barHtml =
        t.status === "running"
          ? `<div class="task-bar-track"><div class="task-bar-fill" style="width:${pct}%"></div></div>`
          : "";

      return `
        <div class="task-item ${t.status}" data-doc-path="${escapeHtml(t.doc_path || "")}">
          <div class="task-top">
            <div class="task-title-wrap">
              <span class="plat-pill ${platCls}">${escapeHtml(t.platform_label || "视频")}</span>
              <span class="task-title" title="${escapeHtml(t.title)}">${escapeHtml(t.title)}</span>
            </div>
            <div class="task-right">${rightAction}</div>
          </div>
          ${barHtml}
          ${preview}
          ${errHtml}
        </div>
      `;
    })
    .join("");

  list.querySelectorAll(".task-item.completed").forEach((el) => {
    el.addEventListener("click", () => {
      const p = el.dataset.docPath;
      if (p) openDocument(p);
    });
  });

  list.querySelectorAll(".task-retry-btn, .task-bubble-retry-btn").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      retryTask(btn.dataset.retryId);
    });
  });

  list.querySelectorAll(".task-cancel-btn").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      cancelTask(btn.dataset.cancelId);
    });
  });

  list.querySelectorAll(".task-ignore-btn").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      dismissTask(btn.dataset.dismissId);
    });
  });
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/* ---------------- 事件绑定与初始化 ---------------- */

function bindEvents() {
  // 批量按序合并提取按钮与预览弹窗
  $("btnBatchReverse").addEventListener("click", reverseSelectionOrder);
  $("btnBatchClear").addEventListener("click", clearSelection);
  $("btnBatchCopy").addEventListener("click", batchCopyMerged);
  $("btnBatchPreview").addEventListener("click", openBatchPreviewModal);
  $("btnBatchExportMd").addEventListener("click", () => batchExportMerged("md", false));
  $("btnCloseBatchPreview").addEventListener("click", () => $("batchPreviewModal").classList.add("hidden"));
  $("batchIncludeTitles").addEventListener("change", () => {
    $("batchMergedTextarea").value = formatMergedText(state.batchLoadedDocs, $("batchIncludeTitles").checked);
  });
  $("btnModalBatchCopy").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText($("batchMergedTextarea").value);
      toast(`已复制合并后的 ${state.batchLoadedDocs.length} 篇正文！`, "success");
    } catch {
      toast("复制失败，请手动全选复制", "error");
    }
  });
  $("btnModalBatchDownloadTxt").addEventListener("click", () => batchExportMerged("txt", true));
  $("btnModalBatchDownloadMd").addEventListener("click", () => batchExportMerged("md", true));

  // 折叠/展开左侧边栏（扩大转文字视野）
  $("btnToggleSidebar").addEventListener("click", () => {
    $("appShell").classList.toggle("sidebar-collapsed");
  });

  // 侧栏操作
  $("btnGoHomeBrand").addEventListener("click", showHomeView);
  $("btnBackHome").addEventListener("click", showHomeView);
  $("btnOrganizePlatform").addEventListener("click", organizeRootDocsByPlatform);
  $("btnNewRootFolder").addEventListener("click", () => promptCreateFolder(""));
  $("btnRefreshTree").addEventListener("click", async () => {
    await loadLibraryTree();
    toast("已同步本地文稿库目录");
  });
  $("btnOpenRootFinder").addEventListener("click", () =>
    api("/api/library/reveal", { method: "POST", body: { path: "" } }).catch((e) => toast(e.message, "error"))
  );

  let searchTimer = null;
  $("searchInput").addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(loadLibraryTree, 200);
  });

  bindFolderDropTarget($("rootFolderRow"), "");

  // 平台筛选胶囊（排除「全选当前」按钮）
  $("platformFilters").querySelectorAll(".filter-pill[data-plat]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.platformFilter = btn.dataset.plat;
      $("platformFilters").querySelectorAll(".filter-pill[data-plat]").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      renderRecentDocs();
    });
  });
  $("btnSelectVisibleRecent").addEventListener("click", toggleSelectVisibleRecent);

  // 保存目标选择（支持自动识别三平台或手动指定文件夹）
  $("targetFolderSelect").addEventListener("change", (e) => {
    state.saveTargetFolder = e.target.value;
  });

  $("btnApplyUpdate").addEventListener("click", applySafeBackendRestart);

  $("btnStartExtract").addEventListener("click", startUrlExtraction);
  $("urlInput").addEventListener("input", updateUrlCounter);
  $("urlInput").addEventListener("focus", () => {
    $("pasteBoxWrap").classList.add("focused");
    $("pasteReadyBadge").textContent = "✨ 已就绪 · 直接 ⌘V 连续粘贴（自动换行）";
  });
  $("urlInput").addEventListener("blur", () => {
    $("pasteBoxWrap").classList.remove("focused");
    $("pasteReadyBadge").textContent = "点击或 ⌘V 粘贴链接（自动换行）";
  });
  // 拦截粘贴事件：自动换行分段，连续 Cmd+V 不需要手动敲回车
  $("urlInput").addEventListener("paste", (e) => {
    const pasted = (e.clipboardData || window.clipboardData)?.getData("text");
    if (!pasted) return;
    e.preventDefault();
    appendPastedTextWithAutoNewline(pasted);
  });
  $("btnQuickPaste").addEventListener("click", async () => {
    try {
      const txt = await navigator.clipboard.readText();
      if (!txt.trim()) return toast("剪贴板里暂时没有文字内容");
      appendPastedTextWithAutoNewline(txt);
      focusUrlInputReady();
    } catch {
      focusUrlInputReady();
      toast("请直接按 ⌘V 粘贴（已自动帮你定位光标）");
    }
  });
  $("btnClearUrls").addEventListener("click", () => {
    $("urlInput").value = "";
    updateUrlCounter();
    focusUrlInputReady();
  });
  $("urlInput").addEventListener("keydown", (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
      e.preventDefault();
      startUrlExtraction();
    }
  });

  $("btnUploadLocal").addEventListener("click", () => $("localFileInput").click());
  $("localFileInput").addEventListener("change", (e) => {
    const file = e.target.files?.[0];
    if (file) uploadLocalMedia(file);
    e.target.value = "";
  });

  // 拖入本地音视频上传
  const dz = $("extractorDropZone");
  dz.addEventListener("dragover", (e) => {
    if (state.dragFilePath) return;
    e.preventDefault();
    dz.classList.add("file-drag-over");
  });
  dz.addEventListener("dragleave", () => dz.classList.remove("file-drag-over"));
  dz.addEventListener("drop", (e) => {
    dz.classList.remove("file-drag-over");
    if (state.dragFilePath) return;
    const files = e.dataTransfer?.files;
    if (files && files.length > 0) {
      e.preventDefault();
      uploadLocalMedia(files[0]);
    }
  });

  $("btnRetryAllFailed").addEventListener("click", retryAllFailedTasks);
  $("btnClearTasks").addEventListener("click", async () => {
    await api("/api/tasks/clear", { method: "DELETE" });
    await pollTasks();
  });

  // 详情页：画笔修改标题 + 抽屉下三角展开/收起 + 字体放大缩小
  $("btnEditTitle").addEventListener("click", () => setTitleEditing(true));
  $("btnConfirmTitle").addEventListener("click", saveTitleInline);
  $("btnCancelTitle").addEventListener("click", () => setTitleEditing(false));
  $("docTitleInput").addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      saveTitleInline();
    } else if (e.key === "Escape") {
      e.stopPropagation();
      setTitleEditing(false);
    }
  });

  $("btnToggleDrawer").addEventListener("click", () => setDrawerOpen(!state.drawerOpen));
  $("btnFontDec").addEventListener("click", () => applyFontSize(state.fontSize - 2));
  $("btnFontInc").addEventListener("click", () => applyFontSize(state.fontSize + 2));
  $("btnFontReset").addEventListener("click", () => applyFontSize(FONT_DEFAULT));

  // 正文编辑
  $("docEditor").addEventListener("input", () => {
    state.isDirty = true;
    $("dirtyBadge").classList.remove("hidden");
    $("btnSaveDoc").classList.remove("hidden");
  });
  $("btnSaveDoc").addEventListener("click", () => saveActiveDocument(false));
  $("btnCopyText").addEventListener("click", copyCurrentText);
  $("btnResegment").addEventListener("click", promptResegmentDoc);

  $("moveDocSelect").addEventListener("change", (e) => {
    if (!state.activeDoc) return;
    const target = e.target.value;
    if (target === "__placeholder__") return;
    moveDocumentTo(state.activeDoc.path, target);
  });

  $("btnRevealDoc").addEventListener("click", () => {
    if (!state.activeDoc) return;
    api("/api/library/reveal", { method: "POST", body: { path: state.activeDoc.path } }).catch((e) =>
      toast(e.message, "error")
    );
  });

  $("btnDeleteDoc").addEventListener("click", () => {
    if (!state.activeDoc) return;
    confirmDeleteDoc(state.activeDoc.path, state.activeDoc.name);
  });

  // 详情页三态切换：阅读预览 / 编辑文字 / 带时间码
  document.querySelectorAll("#viewModeSwitch .seg-btn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const nextMode = btn.dataset.mode;
      if (state.viewMode === "edit" && nextMode !== "edit" && state.isDirty) {
        await saveActiveDocument(true);
      }
      state.viewMode = nextMode;
      renderActiveDoc();
    });
  });

  // 导出下拉
  $("btnExportMenu").addEventListener("click", (e) => {
    e.stopPropagation();
    $("exportMenu").classList.toggle("hidden");
  });
  document.addEventListener("click", () => $("exportMenu").classList.add("hidden"));
  $("exportMenu").querySelectorAll("button").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (!state.activeDoc) return;
      const fmt = btn.dataset.fmt;
      window.location.href = `/api/library/doc/export?path=${encodeURIComponent(state.activeDoc.path)}&fmt=${fmt}`;
    });
  });

  // 快捷键：Cmd+S 保存，Esc 返回工作台或关闭弹窗，Cmd+=/- 缩放字号
  window.addEventListener("keydown", (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
      if (state.activePage === "detail" && state.activeDoc && $("settingsModal").classList.contains("hidden")) {
        e.preventDefault();
        saveActiveDocument(false);
      }
    } else if ((e.metaKey || e.ctrlKey) && (e.key === "=" || e.key === "+")) {
      if (state.activePage === "detail") {
        e.preventDefault();
        applyFontSize(state.fontSize + 2);
      }
    } else if ((e.metaKey || e.ctrlKey) && e.key === "-") {
      if (state.activePage === "detail") {
        e.preventDefault();
        applyFontSize(state.fontSize - 2);
      }
    } else if (e.key === "Escape") {
      if (!$("batchPreviewModal").classList.contains("hidden")) {
        $("batchPreviewModal").classList.add("hidden");
      } else if (!$("promptModal").classList.contains("hidden")) {
        closePromptModal();
      } else if (!$("settingsModal").classList.contains("hidden")) {
        closeSettingsModal();
      } else if (state.editingTitle) {
        setTitleEditing(false);
      } else if (state.activePage === "detail") {
        showHomeView();
      }
    }
  });

  // 设置弹窗
  $("btnCredStatus").addEventListener("click", openSettingsModal);
  $("btnOpenSettings").addEventListener("click", openSettingsModal);
  $("btnCloseSettings").addEventListener("click", closeSettingsModal);
  $("btnCancelSettings").addEventListener("click", closeSettingsModal);
  $("btnSaveSettings").addEventListener("click", saveSettingsFromModal);
  $("btnTestConn").addEventListener("click", testDoubaoConnection);
  $("btnTestCookies").addEventListener("click", testBrowserCookieRead);

  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
      document.querySelectorAll(".tab-pane").forEach((p) => p.classList.remove("active"));
      btn.classList.add("active");
      $(btn.dataset.tab).classList.add("active");
    });
  });

  document.querySelectorAll('input[name="authMode"]').forEach((r) => {
    r.addEventListener("change", (e) => toggleAuthFields(e.target.value));
  });

  $("resourcePreset").addEventListener("change", (e) => {
    if (e.target.value) {
      $("cfgResourceId").value = e.target.value;
      e.target.value = "";
    }
  });

  // 通用小弹窗
  $("btnClosePrompt").addEventListener("click", closePromptModal);
  $("btnCancelPrompt").addEventListener("click", closePromptModal);
  $("btnConfirmPrompt").addEventListener("click", async () => {
    if (!state.promptCallback) return;
    try {
      await state.promptCallback();
    } catch (err) {
      toast(err.message, "error");
    }
  });

  // 退出后台服务
  $("btnShutdown").addEventListener("click", () => {
    showPromptModal({
      title: "退出后台服务",
      confirmText: "停止服务",
      bodyHtml: `<p style="line-height:1.6;">确认停止本地语音转文字服务吗？下次点击程序坞（Dock）的「视频转文字」图标会自动重新启动。</p>`,
      onConfirm: async () => {
        closePromptModal();
        await api("/api/shutdown", { method: "POST" });
        toast("本地服务已停止，可以关闭此标签页", "success");
      },
    });
  });
}

async function init() {
  applyFontSize(state.fontSize);
  applySidebarWidth(state.sidebarWidth);
  initSidebarResizer();
  bindEvents();
  updateUrlCounter();
  await loadSettings();
  await loadLibraryTree();
  await pollTasks();
  focusUrlInputReady();
}

init();
