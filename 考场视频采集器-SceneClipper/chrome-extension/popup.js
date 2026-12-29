(() => {
  'use strict';

  const API_BASE = 'http://127.0.0.1:17890';
  const $ = (id) => document.getElementById(id);

  let serverOnline = false;

  function showMsg(text, isError = false) {
    const box = $('msgBox');
    box.textContent = text;
    box.className = `msg ${isError ? 'err' : 'ok'}`;
    box.hidden = false;
  }

  function cleanPageTitle(title) {
    return String(title || '')
      .replace(/[-_—|]\s*(哔哩哔哩|bilibili|抖音|小红书).*$/i, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 50);
  }

  async function restorePrefs() {
    if (!chrome.storage?.local) return;
    const saved = await chrome.storage.local.get(['mute', 'syncNotePro']);
    if (typeof saved.mute === 'boolean') $('muteCheck').checked = saved.mute;
    if (typeof saved.syncNotePro === 'boolean') $('syncCheck').checked = saved.syncNotePro;
  }

  function savePrefs() {
    if (!chrome.storage?.local) return;
    chrome.storage.local.set({
      mute: $('muteCheck').checked,
      syncNotePro: $('syncCheck').checked,
    });
  }

  async function loadCurrentTab() {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab && tab.url && /^https?:\/\//i.test(tab.url)) {
        $('urlInput').value = tab.url;
        if (tab.title) {
          $('nameInput').placeholder = `留空自动命名（如：${cleanPageTitle(tab.title)}）`;
        }
      }
    } catch {
      // 忽略无法读取非网页标签的情况
    }
  }

  async function checkServer() {
    const statusEl = $('serverStatus');
    try {
      const res = await fetch(`${API_BASE}/api/health`, { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error();
      serverOnline = true;
      statusEl.textContent = '本地服务在线 · 已就绪';
      statusEl.className = 'status ok';
      $('offlineBox').hidden = true;
      $('btnSend').disabled = false;
      loadRecentTasks();
    } catch {
      serverOnline = false;
      statusEl.textContent = '本地服务未启动（127.0.0.1:17890）';
      statusEl.className = 'status bad';
      $('offlineBox').hidden = false;
      $('btnSend').disabled = true;
    }
  }

  async function loadRecentTasks() {
    try {
      const res = await fetch(`${API_BASE}/api/tasks`, { cache: 'no-store' });
      const data = await res.json();
      const list = (data.tasks || []).slice(0, 3);
      if (list.length === 0) {
        $('recentBox').hidden = true;
        return;
      }
      $('recentBox').hidden = false;
      $('recentList').innerHTML = list
        .map((t) => {
          const stateText =
            t.status === 'done'
              ? '已完成'
              : t.status === 'error'
              ? '失败'
              : `${t.progress || 0}%`;
          const name = (t.outputFileName || t.title || t.url || '').replace(/</g, '&lt;');
          return `
            <div class="recent-item">
              <span class="recent-name" title="${name}">${name}</span>
              <span class="recent-state ${t.status}">${stateText}</span>
            </div>
          `;
        })
        .join('');
    } catch {
      // 忽略
    }
  }

  $('muteCheck').addEventListener('change', savePrefs);
  $('syncCheck').addEventListener('change', savePrefs);

  $('btnRetry').addEventListener('click', checkServer);
  $('btnOpenPanel').addEventListener('click', () => {
    chrome.tabs.create({ url: API_BASE });
  });

  $('clipForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!serverOnline) {
      showMsg('本地服务尚未启动，请先双击启动采集器.command', true);
      return;
    }
    const url = $('urlInput').value.trim();
    if (!url) {
      showMsg('请先打开视频网页，或手动填入视频链接', true);
      return;
    }
    savePrefs();
    $('btnSend').disabled = true;
    $('btnSend').textContent = '正在发送...';
    try {
      const res = await fetch(`${API_BASE}/api/tasks`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url,
          customName: $('nameInput').value.trim(),
          preset: 'original',
          startTime: $('startInput').value.trim(),
          endTime: $('endInput').value.trim(),
          mute: $('muteCheck').checked,
          syncNotePro: $('syncCheck').checked,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '发送失败');
      showMsg('已发送到本地队列，正在后台原画提取！你可以继续刷其他视频，或点右侧「控制台」看进度。');
      $('startInput').value = '';
      $('endInput').value = '';
      loadRecentTasks();
    } catch (err) {
      showMsg(err.message || '发送失败，请确认本地服务已运行', true);
    } finally {
      $('btnSend').disabled = false;
      $('btnSend').textContent = '一键原画提取';
    }
  });

  restorePrefs();
  loadCurrentTab();
  checkServer();
})();
