const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const path = require('node:path');
const fs = require('node:fs');

const execFileAsync = promisify(execFile);
const PASTE_BIN = path.resolve(__dirname, '../../work/np-paste-' + process.arch);
const RECORD_LIST_URL = 'https://meeting.tencent.com/user-center/meeting-record';
const PARTITION = 'persist:tencent-meeting';
const DESKTOP_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

// 从腾讯会议默认分享文案或 URL 中提取纯净录制链接
function extractPureMeetingUrl(text) {
  if (!text || typeof text !== 'string') return '';
  const m = text.match(/https?:\/\/meeting\.tencent\.com\/(?:crm|cw|dm|v2\/cloud-record|cloud-record|s)\/[A-Za-z0-9_\-/?=&.%#]+/i);
  if (m) return m[0].replace(/[)）\]】>，。、；;'"\s]+$/g, '');
  const fallback = text.match(/https?:\/\/meeting\.tencent\.com\/[^\s\u4e00-\u9fa5"'<>]+/i);
  if (fallback && !/\/user-center\/|\/login|\/download/i.test(fallback[0])) {
    return fallback[0].replace(/[)）\]】>，。、；;'"\s]+$/g, '');
  }
  return '';
}

function normalizeMeetingDate(raw) {
  const s = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!s) return '';
  const pad2 = (n) => String(n).padStart(2, '0');
  const full = s.match(/(20\d{2})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})日?\s+(\d{1,2}:\d{2}(?::\d{2})?)/);
  if (full) {
    const timeParts = full[4].split(':').map((x) => pad2(x));
    return `${full[1]}-${pad2(full[2])}-${pad2(full[3])} ${timeParts.join(':')}`;
  }
  const shortDt = s.match(/(\d{1,2})\s*[-/.月]\s*(\d{1,2})日?\s+(\d{1,2}:\d{2}(?::\d{2})?)/);
  if (shortDt) {
    const timeParts = shortDt[3].split(':').map((x) => pad2(x));
    return `${pad2(shortDt[1])}-${pad2(shortDt[2])} ${timeParts.join(':')}`;
  }
  return '';
}

// 从「我的录制」列表第一行单元格文本中兜底提取录制名称与日期时间
function extractRowMetaFromCells(cells) {
  const list = Array.isArray(cells) ? cells : [];
  let title = '';
  let date = '';
  const segments = [];
  for (const cell of list) {
    const parts = String(cell || '').split(/\r?\n/).map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean);
    for (const p of parts) segments.push(p);
  }
  for (const seg of segments) {
    if (!date) {
      const dt = normalizeMeetingDate(seg);
      if (dt) { date = dt; continue; }
    }
  }
  const isMetaNoise = (seg) => {
    if (!seg) return true;
    if (normalizeMeetingDate(seg)) return true;
    if (/^\d{1,2}:\d{2}(?::\d{2})?$/.test(seg)) return true; // 时长 00:45:12
    if (/^\d+(?:\.\d+)?\s*(?:B|KB|MB|GB|TB)$/i.test(seg)) return true; // 文件大小
    if (/^(?:会议号[:：\s]*)?\d[\d\s-]{5,}$/.test(seg)) return true; // 会议号
    if (/^(?:云录制|本地录制|已生成|转码中|生成中|处理中|上传中|共享|公开|仅参会成员|下载|分享|删除|更多|全部|视频)$/.test(seg)) return true;
    return false;
  };
  for (const seg of segments) {
    if (!isMetaNoise(seg)) {
      title = seg.replace(/^录制\s*[:：]\s*/, '').trim();
      break;
    }
  }
  return { title, date };
}

// 统一整理为带录制名称、日期与链接的完整信息（原文已带完整信息优先保留，缺失则用表格行信息自动补齐）
function formatMeetingShareText(rawText, rowMeta) {
  const url = extractPureMeetingUrl(rawText);
  if (!url) return '';
  const lines = String(rawText || '').replace(/\r\n?/g, '\n').split('\n').map((l) => l.trim()).filter(Boolean);
  let title = '';
  let date = '';
  const extras = [];
  for (const line of lines) {
    const tm = line.match(/^(?:录制|会议主题|主题)\s*[:：]\s*(.+)$/);
    if (tm && !/^https?:\/\//i.test(tm[1].trim())) {
      if (!title) title = tm[1].trim();
      continue;
    }
    const dm = line.match(/^(?:日期|录制时间|会议时间|时间)\s*[:：]\s*(.+)$/);
    if (dm) {
      if (!date) date = normalizeMeetingDate(dm[1]) || dm[1].trim();
      continue;
    }
    if (line.includes(url) || /^录制文件\s*[:：]/.test(line)) continue;
    if (/(?:密码|口令|提取码)\s*[:：]/.test(line)) extras.push(line);
  }
  if (!title && rowMeta && rowMeta.title) title = String(rowMeta.title).trim();
  if (!date && rowMeta && rowMeta.date) date = normalizeMeetingDate(rowMeta.date) || String(rowMeta.date).trim();

  const out = [];
  if (title) out.push(`录制: ${title}`);
  if (date) out.push(`日期: ${date}`);
  out.push(`录制文件：${url}`);
  for (const ex of extras) out.push(ex);
  return out.join('\n');
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 在 Google Chrome 固定打开的 meeting-record 标签页中执行一段 JS（不切窗口、不切标签、不跳转页面）
async function runInChromeRecordTab(jsCode) {
  const script = `
on run argv
  set jsCode to item 1 of argv
  if application "Google Chrome" is not running then
    return "__NP_NO_CHROME__"
  end if
  tell application "Google Chrome"
    repeat with w in windows
      repeat with t in tabs of w
        if (URL of t) contains "meeting.tencent.com/user-center/meeting-record" then
          return execute t javascript jsCode
        end if
      end repeat
    end repeat
  end tell
  return "__NP_NO_TAB__"
end run
`;
  try {
    const { stdout } = await execFileAsync('/usr/bin/osascript', ['-e', script, jsCode], { timeout: 8000 });
    return { ok: true, out: String(stdout || '').trim() };
  } catch (err) {
    const msg = String(err.stderr || err.message || '');
    if (msg.includes('Apple Events') || msg.includes('Apple 事件') || msg.includes('JavaScript')) {
      return { ok: false, code: 'CHROME_JS_DISABLED', error: '请在 Chrome 顶部菜单栏勾选：显示 → 开发者 → 允许 Apple 事件中的 JavaScript' };
    }
    return { ok: false, code: 'CHROME_ERR', error: msg };
  }
}

// 优先从用户已在 Google Chrome 固定的「我的录制」标签页后台静默刷新并提取最新纯链接
async function fetchFromPinnedChromeTab() {
  if (process.platform !== 'darwin') return { ok: false, fallback: true };

  // 1) 触发列表右上角刷新按钮（拉取刚结束的最新录制），同时检查登录/空态
  const step1 = await runInChromeRecordTab(`(() => {
    const body = (document.body ? document.body.innerText : '').replace(/\\s+/g, ' ');
    if (/(微信扫码登录|扫码登录|立即登录)/.test(body) && !/(我的录制|会议号)/.test(body)) {
      return JSON.stringify({ status: 'need_login' });
    }
    const refBtn = [...document.querySelectorAll('button')].find((b) => b.querySelector('[aria-label="refresh--outlined"], .met-icon-refresh--outlined'));
    if (refBtn) refBtn.click();
    return JSON.stringify({ status: 'refreshed', hadRefreshBtn: !!refBtn });
  })()`);

  if (!step1.ok) return step1;
  if (step1.out === '__NP_NO_CHROME__' || step1.out === '__NP_NO_TAB__') {
    return { ok: false, fallback: true, code: step1.out };
  }

  let s1 = null;
  try { s1 = JSON.parse(step1.out); } catch { /* 忽略 */ }
  if (s1 && s1.status === 'need_login') {
    return { ok: false, code: 'CHROME_NEED_LOGIN', error: 'Chrome 中的腾讯会议已退出登录，请先在 Chrome 里重新登录一次' };
  }

  // 等待刷新完成（短等列表稳定）
  await sleep(s1 && s1.hadRefreshBtn ? 950 : 250);

  // 2) 在后台直接点击第一行最右侧的「复制链接」图标，通过 MutationObserver 捕获写入临时 textarea 的链接文案
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const trigger = await runInChromeRecordTab(`(() => {
      const rows = [...document.querySelectorAll('tbody tr')].filter((el) => {
        const r = el.getBoundingClientRect();
        return r.height >= 36 && r.width >= 200;
      });
      if (!rows.length) {
        const body = (document.body ? document.body.innerText : '').replace(/\\s+/g, ' ');
        if (/(暂无录制|还没有录制|暂无数据)/.test(body)) return JSON.stringify({ status: 'empty' });
        return JSON.stringify({ status: 'loading' });
      }
      const firstRow = rows[0];
      const rowText = (firstRow.innerText || '').replace(/\\s+/g, ' ').trim();
      const rowCells = [...firstRow.querySelectorAll('td')].map((td) => (td.innerText || '').trim()).filter(Boolean);
      const copyIcon = firstRow.querySelector('[aria-label="share-link--outlined"], .met-icon-share-link--outlined');
      if (!copyIcon) {
        if (/(转码中|生成中|处理中|上传中)/.test(rowText)) return JSON.stringify({ status: 'transcoding' });
        return JSON.stringify({ status: 'loading' });
      }
      window.__npCapturedUrl = '';
      if (window.__npCaptureObserver) {
        try { window.__npCaptureObserver.disconnect(); } catch (e) {}
      }
      const mo = new MutationObserver((muts) => {
        for (const m of muts) {
          for (const n of m.addedNodes) {
            if (!n || n.nodeType !== 1) continue;
            const checkVal = (v) => {
              const s = String(v || '');
              if (s.includes('meeting.tencent.com')) window.__npCapturedUrl = s;
            };
            if ('value' in n && n.value) checkVal(n.value);
            else if (n.textContent) checkVal(n.textContent);
            if (n.querySelectorAll) {
              n.querySelectorAll('textarea, input').forEach((el) => checkVal(el.value));
            }
          }
        }
      });
      window.__npCaptureObserver = mo;
      mo.observe(document.documentElement, { childList: true, subtree: true });
      copyIcon.click();
      setTimeout(() => { try { mo.disconnect(); } catch (e) {} }, 1500);
      return JSON.stringify({ status: 'clicked', immediate: window.__npCapturedUrl || '', rowCells, rowText: rowText.slice(0, 80) });
    })()`);

    if (!trigger.ok) return trigger;
    let info = null;
    try { info = JSON.parse(trigger.out); } catch { /* 忽略 */ }
    if (!info) { await sleep(400); continue; }

    if (info.status === 'empty') return { ok: false, code: 'EMPTY', error: '未找到云录制记录' };
    if (info.status === 'transcoding') return { ok: false, code: 'TRANSCODING', error: '最新录制还在生成中，请稍后再试' };
    if (info.status === 'loading') { await sleep(500); continue; }

    if (info.status === 'clicked') {
      const rowMeta = extractRowMetaFromCells(info.rowCells);
      const directUrl = extractPureMeetingUrl(info.immediate);
      if (directUrl) {
        const text = formatMeetingShareText(info.immediate, rowMeta);
        return { ok: true, url: directUrl, text, source: 'chrome' };
      }

      // 轮询最多 1.5 秒读取 MutationObserver 捕获到的临时 textarea 文本
      for (let i = 0; i < 6; i += 1) {
        await sleep(250);
        const poll = await runInChromeRecordTab('window.__npCapturedUrl || ""');
        if (poll.ok) {
          const pure = extractPureMeetingUrl(poll.out);
          if (pure) {
            const text = formatMeetingShareText(poll.out, rowMeta);
            return { ok: true, url: pure, text, source: 'chrome' };
          }
        }
      }
    }
  }

  return { ok: false, code: 'CAPTURE_FAILED', error: '未能从 Chrome 固定页读取到链接，请确认列表第一条已生成完毕' };
}

function register({ app, ipcMain, clipboard, BrowserWindow: BW, session: SES, systemPreferences: SP }, getWin, onMiniToast) {
  let _electron = null;
  const getElectron = () => {
    if (!_electron) { try { _electron = require('electron'); } catch { _electron = {}; } }
    return _electron;
  };
  let busy = false;
  let activeWin = null;
  let permissionWired = false;
  let cachedLink = { url: '', text: '', at: 0 };
  let inflightPrefetch = null;
  let promptedAccessibility = false;

  function wireSessionPermissions() {
    if (permissionWired) return;
    permissionWired = true;
    try {
      const sesApi = SES || getElectron().session;
      if (!sesApi) return;
      const ses = sesApi.fromPartition(PARTITION);
      ses.setPermissionRequestHandler((webContents, permission, cb) => {
        const url = webContents.getURL() || '';
        const isMeeting = /^https:\/\/([a-z0-9-]+\.)*meeting\.tencent\.com\//i.test(url);
        if (isMeeting && (permission === 'clipboard-sanitized-write' || permission === 'clipboard-read')) {
          return cb(true);
        }
        cb(false);
      });
    } catch { /* 忽略 */ }
  }

  function notify(payload) {
    const w = getWin();
    if (w && !w.isDestroyed()) {
      w.webContents.send('meetingLink:state', payload);
    }
  }

  function closeActiveWindow() {
    const w = activeWin;
    activeWin = null;
    if (w && !w.isDestroyed()) {
      try { w.destroy(); } catch { /* 忽略 */ }
    }
  }

  function createMeetingWindow(showInitially = false) {
    wireSessionPermissions();
    closeActiveWindow();
    const WinCtor = BW || getElectron().BrowserWindow;
    const w = new WinCtor({
      width: 1080,
      height: 760,
      show: !!showInitially,
      title: '腾讯会议 · 我的录制',
      backgroundColor: '#FFFFFF',
      webPreferences: {
        partition: PARTITION,
        contextIsolation: true,
        nodeIntegration: false,
        spellcheck: false,
      },
    });
    w.webContents.setUserAgent(DESKTOP_UA);
    w.webContents.setWindowOpenHandler(({ url }) => {
      if (url && /^https?:\/\//i.test(url)) w.loadURL(url).catch(() => {});
      return { action: 'deny' };
    });
    w.on('closed', () => {
      if (activeWin === w) activeWin = null;
    });
    activeWin = w;
    return w;
  }

  // 内置小窗兜底脚本（Chrome 未打开固定标签页时使用；同样直接点第一行「复制链接」图标，绝不跳转详情页）
  const FALLBACK_STEP_SCRIPT = `(() => {
    const href = location.href || '';
    const norm = (s) => String(s || '').replace(/\\s+/g, ' ').trim();
    const bodyText = norm(document.body ? document.body.innerText : '');

    if (window.__npCapturedUrl) {
      const val = window.__npCapturedUrl;
      window.__npCapturedUrl = '';
      return { status: 'copied', text: val, rowCells: window.__npRowCells || [], href };
    }

    const loginUrl = /\\/(login|auth|sso|passport)/i.test(href) || /login\\.weixin\\.qq\\.com/i.test(href);
    const hasLoginText = /(微信扫码登录|扫码登录|账号密码登录|验证码登录|登录后查看|立即登录)/.test(bodyText)
      && !/(我的录制|云录制|会议号|通过链接分享)/.test(bodyText);
    if (loginUrl || hasLoginText) return { status: 'need_login', href };

    const rows = [...document.querySelectorAll('tbody tr')].filter((el) => {
      const r = el.getBoundingClientRect();
      return r.height >= 36 && r.width >= 200;
    });
    if (!rows.length) {
      if (/(暂无录制|还没有录制|暂无数据)/.test(bodyText)) return { status: 'empty', href };
      return { status: 'loading_list', href };
    }

    const firstRow = rows[0];
    const rowText = norm(firstRow.textContent);
    const rowCells = [...firstRow.querySelectorAll('td')].map((td) => (td.innerText || '').trim()).filter(Boolean);
    window.__npRowCells = rowCells;
    const copyIcon = firstRow.querySelector('[aria-label="share-link--outlined"], .met-icon-share-link--outlined');
    if (!copyIcon) {
      if (/(转码中|生成中|处理中|上传中)/.test(rowText)) return { status: 'transcoding', href };
      return { status: 'loading_list', href };
    }

    if (!window.__npClickedCopyAt || Date.now() - window.__npClickedCopyAt > 1500) {
      window.__npClickedCopyAt = Date.now();
      window.__npCapturedUrl = '';
      const mo = new MutationObserver((muts) => {
        for (const m of muts) {
          for (const n of m.addedNodes) {
            if (!n || n.nodeType !== 1) continue;
            const v = ('value' in n && n.value) ? n.value : (n.textContent || '');
            if (String(v).includes('meeting.tencent.com')) window.__npCapturedUrl = String(v);
            if (n.querySelectorAll) {
              n.querySelectorAll('textarea, input').forEach((el) => {
                if (String(el.value || '').includes('meeting.tencent.com')) window.__npCapturedUrl = String(el.value);
              });
            }
          }
        }
      });
      mo.observe(document.documentElement, { childList: true, subtree: true });
      copyIcon.click();
      setTimeout(() => mo.disconnect(), 1500);
      return { status: 'clicked_copy', rowCells, href };
    }
    return { status: 'waiting_copy', rowCells, href };
  })()`;

  async function fetchFromFallbackWindow() {
    const beforeClip = clipboard.readText() || '';
    const w = createMeetingWindow(false);
    let shownForLogin = false;
    let shownForManual = false;
    let finished = false;

    const finish = (res) => {
      if (finished) return res;
      finished = true;
      closeActiveWindow();
      return res;
    };

    try {
      await w.loadURL(RECORD_LIST_URL);
    } catch (err) {
      return finish({ ok: false, code: 'LOAD_FAILED', error: '无法打开腾讯会议网页端：' + err.message });
    }

    return new Promise((resolve) => {
      const startedAt = Date.now();
      let lastActivity = Date.now();
      let timer = null;

      const done = (res) => {
        if (timer) { clearInterval(timer); timer = null; }
        resolve(finish(res));
      };

      w.on('closed', () => {
        if (!finished) done({ ok: false, canceled: true, error: '已取消提取录制链接' });
      });

      let lastRowMeta = null;
      const accept = (raw, rowCells) => {
        const pure = extractPureMeetingUrl(raw);
        if (!pure) return false;
        const meta = rowCells && rowCells.length ? extractRowMetaFromCells(rowCells) : lastRowMeta;
        const text = formatMeetingShareText(raw, meta);
        clipboard.writeText(text);
        done({ ok: true, url: pure, text, source: 'builtin' });
        return true;
      };

      timer = setInterval(async () => {
        if (finished || !w || w.isDestroyed()) return;
        const nowClip = clipboard.readText() || '';
        if (nowClip && nowClip !== beforeClip && accept(nowClip)) return;
        if (Date.now() - startedAt > 180000) {
          done({ ok: false, code: 'TIMEOUT', error: '提取录制链接超时，请重试' });
          return;
        }
        if (w.webContents.isLoadingMainFrame()) return;

        let step = null;
        try { step = await w.webContents.executeJavaScript(FALLBACK_STEP_SCRIPT, true); }
        catch { return; }
        if (!step || finished) return;
        if (step.rowCells && step.rowCells.length) lastRowMeta = extractRowMetaFromCells(step.rowCells);

        if (step.status === 'copied' && accept(step.text, step.rowCells)) return;
        if (step.status === 'need_login') {
          lastActivity = Date.now();
          if (!shownForLogin) {
            shownForLogin = true;
            w.show();
            w.focus();
            notify({ state: 'login', message: '未检测到 Chrome 固定页，请扫码登录或在 Chrome 打开腾讯会议录制页' });
          }
          return;
        }
        if (shownForLogin && !shownForManual) {
          shownForLogin = false;
          lastActivity = Date.now();
        }
        if (step.status === 'empty') return done({ ok: false, code: 'EMPTY', error: '未找到云录制记录' });
        if (step.status === 'transcoding') return done({ ok: false, code: 'TRANSCODING', error: '最新录制还在生成中，请稍后再试' });
        if (step.status === 'clicked_copy') { lastActivity = Date.now(); return; }

        if (!shownForManual && Date.now() - lastActivity > 10000) {
          shownForManual = true;
          w.show();
          w.focus();
          notify({ state: 'manual', message: '请点一下列表右侧的复制链接图标，将自动提取纯链接' });
        }
      }, 450);
    });
  }

  async function fetchLatestLink(opts) {
    const silent = !!(opts && opts.silent);
    if (busy) {
      if (inflightPrefetch) return inflightPrefetch;
      return { ok: false, code: 'BUSY', error: '正在提取录制链接，请稍候' };
    }
    busy = true;
    if (!silent) notify({ state: 'fetching' });
    const run = (async () => {
      try {
        // 优先静默读取用户已在 Google Chrome 固定的「我的录制」页面（0 跳转、不切窗、免重新登录）
        const chromeRes = await fetchFromPinnedChromeTab();
        if (chromeRes.ok && chromeRes.url) {
          const shareText = chromeRes.text || formatMeetingShareText(chromeRes.url);
          cachedLink = { url: chromeRes.url, text: shareText, at: Date.now() };
          if (!silent) {
            clipboard.writeText(shareText);
            notify({ state: 'idle', ok: true, url: chromeRes.url, text: shareText });
          }
          return Object.assign({}, chromeRes, { text: shareText });
        }
        if (!chromeRes.fallback) {
          if (!silent) notify({ state: 'idle', ok: false, error: chromeRes.error });
          return chromeRes;
        }
        if (silent) {
          return { ok: false, code: chromeRes.code || 'NO_CHROME', error: '未检测到 Chrome 腾讯会议录制页' };
        }
        // 非静默模式且 Chrome 未开该固定页，走内置独立会话兜底
        const fbRes = await fetchFromFallbackWindow();
        if (fbRes.ok && fbRes.url) {
          const shareText = fbRes.text || formatMeetingShareText(fbRes.url);
          cachedLink = { url: fbRes.url, text: shareText, at: Date.now() };
          fbRes.text = shareText;
        }
        notify(Object.assign({ state: 'idle' }, fbRes));
        return fbRes;
      } finally {
        busy = false;
        inflightPrefetch = null;
      }
    })();
    inflightPrefetch = run;
    return run;
  }

  // 分享时后台并行静默预抓：只存入内存缓存，绝不提前覆盖剪贴板里的分享文件
  function prefetchLatestLink() {
    cachedLink = { url: '', text: '', at: 0 };
    return fetchLatestLink({ silent: true }).catch((err) => ({ ok: false, error: err.message }));
  }

  // 全局快捷键（默认 Control+V）触发：写入带名称、日期与链接的完整录制信息到剪贴板，已授辅助功能则静默直贴
  async function pasteOrCopyMeetingLink() {
    let url = '';
    let shareText = '';
    const fresh = cachedLink.url && (Date.now() - cachedLink.at < 10 * 60 * 1000);
    if (fresh) {
      url = cachedLink.url;
      shareText = cachedLink.text || formatMeetingShareText(url);
    } else if (inflightPrefetch) {
      const r = await inflightPrefetch;
      if (r && r.ok && r.url) {
        url = r.url;
        shareText = r.text || formatMeetingShareText(url);
      }
    } else {
      const r = await fetchLatestLink({ silent: true });
      if (r && r.ok && r.url) {
        url = r.url;
        shareText = r.text || formatMeetingShareText(url);
      } else if (r && !r.ok) {
        const fb = await fetchLatestLink({ silent: false });
        if (fb && fb.ok && fb.url) {
          url = fb.url;
          shareText = fb.text || formatMeetingShareText(url);
        } else {
          if (onMiniToast && fb && fb.error) onMiniToast(fb.error, 1400);
          return fb || r;
        }
      }
    }
    if (!url || !shareText) {
      if (onMiniToast) onMiniToast('暂无录制链接', 1000);
      return { ok: false, error: '未获取到录制链接' };
    }
    clipboard.writeText(shareText);
    let pasted = false;
    let needAccessibility = false;
    if (process.platform === 'darwin') {
      try {
        const sysPref = SP || getElectron().systemPreferences;
        const trusted = !!(sysPref && sysPref.isTrustedAccessibilityClient && sysPref.isTrustedAccessibilityClient(false));
        if (trusted) {
          if (fs.existsSync(PASTE_BIN)) {
            await execFileAsync(PASTE_BIN, [], { timeout: 2500 });
          } else {
            await sleep(160);
            await execFileAsync('/usr/bin/osascript', ['-e', 'tell application "System Events" to keystroke "v" using command down'], { timeout: 2500 });
          }
          pasted = true;
        } else {
          needAccessibility = true;
          if (!promptedAccessibility && sysPref && sysPref.isTrustedAccessibilityClient) {
            promptedAccessibility = true;
            // 首次触发直贴时弹出 macOS 原生辅助功能授权引导，授权一次后永久一键直贴
            sysPref.isTrustedAccessibilityClient(true);
          }
        }
      } catch { /* 静默降级为纯复制 */ }
    }
    if (onMiniToast) onMiniToast(needAccessibility ? '已复制（授权辅助功能后自动直贴）' : '已复制', needAccessibility ? 2200 : 800);
    return { ok: true, url, text: shareText, pasted, needAccessibility };
  }

  function openRecordPage() {
    if (activeWin && !activeWin.isDestroyed()) {
      activeWin.show();
      activeWin.focus();
      return true;
    }
    const w = createMeetingWindow(true);
    w.loadURL(RECORD_LIST_URL).catch(() => {});
    return true;
  }

  async function clearLogin() {
    closeActiveWindow();
    try {
      const sesApi = SES || getElectron().session;
      const ses = sesApi.fromPartition(PARTITION);
      await ses.clearStorageData();
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }

  ipcMain.handle('meetingLink:fetch', () => fetchLatestLink());
  ipcMain.handle('meetingLink:paste', () => pasteOrCopyMeetingLink());
  ipcMain.handle('meetingLink:openPage', () => openRecordPage());
  ipcMain.handle('meetingLink:logout', () => clearLogin());

  return {
    prefetchLatestLink,
    pasteOrCopyMeetingLink,
    getCachedUrl: () => cachedLink.url || '',
    getCachedText: () => cachedLink.text || '',
    shutdown: () => closeActiveWindow(),
  };
}

module.exports = {
  register,
  extractPureMeetingUrl,
  normalizeMeetingDate,
  extractRowMetaFromCells,
  formatMeetingShareText,
  fetchFromPinnedChromeTab,
};
