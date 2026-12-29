(() => {
  'use strict';

  let selectedLocalFile = null;
  let tasks = [];

  const $ = (id) => document.getElementById(id);

  function showToast(msg, duration = 2600) {
    const el = $('toast');
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => {
      el.hidden = true;
    }, duration);
  }

  function formatBytes(bytes) {
    if (!bytes || bytes <= 0) return '0 B';
    const units = ['B', 'KB', 'MB', 'GB'];
    let i = 0;
    let val = bytes;
    while (val >= 1024 && i < units.length - 1) {
      val /= 1024;
      i++;
    }
    return `${val.toFixed(val >= 100 || i === 0 ? 0 : 1)} ${units[i]}`;
  }

  function formatDuration(sec) {
    if (!sec || sec <= 0) return '--';
    const total = Math.round(sec);
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  async function loadHealth() {
    try {
      const res = await fetch('/api/health');
      const data = await res.json();

      const pills = [];
      pills.push(
        `<span class="pill ${data.tools.ytdlp.ok ? 'ok' : 'bad'}">yt-dlp ${data.tools.ytdlp.ok ? '就绪' : '未安装'}</span>`
      );
      pills.push(
        `<span class="pill ${data.tools.ffmpeg.ok ? 'ok' : 'bad'}">FFmpeg ${data.tools.ffmpeg.ok ? '就绪' : '未安装'}</span>`
      );
      pills.push(
        `<span class="pill ${data.tools.notepro.ok ? 'ok' : 'bad'}">NotePro-Next ${data.tools.notepro.ok ? '已联动' : '将自动建目录'}</span>`
      );
      $('envPills').innerHTML = pills.join('');
    } catch {
      $('envPills').innerHTML = `<span class="pill bad">本地服务未连接</span>`;
    }
  }

  function renderTasks() {
    $('taskCount').textContent = String(tasks.length);
    const list = $('taskList');
    if (tasks.length === 0) {
      list.innerHTML = `
        <div class="empty-state">
          <div class="empty-icon">📼</div>
          <p>还没有任务</p>
          <span>在左侧粘贴链接，或在 Chrome 看视频时点击右上角「考场视频采集器」图标一键发送</span>
        </div>
      `;
      return;
    }

    list.innerHTML = tasks
      .map((t) => {
        const displayTitle = t.outputFileName || t.title || t.url || '未命名任务';
        const isWorking = t.status === 'queued' || t.status === 'downloading' || t.status === 'transcoding';

        const tags = [
          `<span class="tag platform">${escapeHtml(t.platform || '视频')}</span>`,
          `<span class="tag">${t.streamCopied ? '原画无损直出' : '原画提取'}</span>`,
        ];
        if (t.startTime || t.endTime) {
          tags.push(`<span class="tag">截取 ${escapeHtml(t.startTime || '00:00')}–${escapeHtml(t.endTime || '结尾')}</span>`);
        }
        if (t.mute) {
          tags.push(`<span class="tag muted">静音</span>`);
        }
        if (t.noteproSynced) {
          tags.push(`<span class="tag synced">已同步 NotePro-Next</span>`);
        }

        let middleHtml = '';
        if (isWorking) {
          middleHtml = `
            <div class="progress-wrap">
              <div class="progress-row">
                <span>${escapeHtml(t.stage || '处理中')}</span>
                <strong>${t.progress || 0}%</strong>
              </div>
              <div class="progress-bar">
                <div class="progress-fill" style="width: ${Math.max(4, t.progress || 0)}%"></div>
              </div>
            </div>
          `;
        } else if (t.status === 'done' && t.outputMeta) {
          const outSize = t.outputMeta?.size || 0;
          middleHtml = `
            <div class="task-stats">
              <span>文件大小：<strong>${formatBytes(outSize)}</strong></span>
              <span>原画分辨率：${t.outputMeta.width}×${t.outputMeta.height}</span>
              <span>时长：${formatDuration(t.outputMeta.duration)}</span>
            </div>
          `;
        } else if (t.status === 'error') {
          middleHtml = `<div class="task-error">${escapeHtml(t.error || '处理失败')}</div>`;
        }

        let actionsHtml = '';
        if (t.status === 'done') {
          actionsHtml = `
            <div class="task-actions">
              <button class="btn btn-primary btn-sm" data-act="preview" data-id="${t.id}">预览播放</button>
              ${
                !t.noteproSynced
                  ? `<button class="btn btn-ghost btn-sm" data-act="sync" data-id="${t.id}">同步到 NotePro-Next</button>`
                  : ''
              }
              <button class="btn btn-ghost btn-sm" data-act="reveal" data-id="${t.id}">访达查看</button>
              <button class="btn btn-danger btn-sm" data-act="delete" data-id="${t.id}">移除记录</button>
            </div>
          `;
        } else if (t.status === 'error') {
          actionsHtml = `
            <div class="task-actions">
              <button class="btn btn-danger btn-sm" data-act="delete" data-id="${t.id}">移除</button>
            </div>
          `;
        }

        return `
          <article class="task-item status-${t.status}" data-id="${t.id}">
            <div class="task-top">
              <div class="task-title-wrap">
                <div class="task-title">${escapeHtml(displayTitle)}</div>
                ${t.url ? `<div class="task-url" title="${escapeHtml(t.url)}">${escapeHtml(t.url)}</div>` : ''}
              </div>
            </div>
            <div class="badges">${tags.join('')}</div>
            ${middleHtml}
            ${actionsHtml}
          </article>
        `;
      })
      .join('');
  }

  function upsertTask(task) {
    const idx = tasks.findIndex((t) => t.id === task.id);
    if (idx === -1) {
      tasks.unshift(task);
    } else {
      tasks[idx] = task;
    }
    renderTasks();
  }

  function connectEvents() {
    const statusEl = $('connStatus');
    const es = new EventSource('/api/events');
    es.addEventListener('open', () => {
      statusEl.classList.add('online');
      statusEl.innerHTML = '<span class="dot"></span> 实时同步中';
    });
    es.addEventListener('init', (e) => {
      const data = JSON.parse(e.data);
      tasks = data.tasks || [];
      renderTasks();
    });
    es.addEventListener('task', (e) => {
      upsertTask(JSON.parse(e.data));
    });
    es.addEventListener('delete', (e) => {
      const { id } = JSON.parse(e.data);
      tasks = tasks.filter((t) => t.id !== id);
      renderTasks();
    });
    es.addEventListener('error', () => {
      statusEl.classList.remove('online');
      statusEl.innerHTML = '<span class="dot"></span> 正在重连...';
    });
  }

  // Tab 切换
  document.querySelectorAll('.tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach((t) => t.classList.remove('active'));
      document.querySelectorAll('.tab-panel').forEach((p) => p.classList.remove('active'));
      tab.classList.add('active');
      $(tab.dataset.tab === 'url' ? 'urlForm' : 'localForm').classList.add('active');
    });
  });

  // 实时识别输入框里的链接条数
  $('urlInput').addEventListener('input', () => {
    const raw = $('urlInput').value;
    const found = raw.match(/https?:\/\/[^\s\u4e00-\u9fa5"'<>`]+/g) || [];
    const hint = $('urlDetectHint');
    if (found.length > 0) {
      hint.textContent = `已自动识别到 ${found.length} 条视频链接`;
      hint.classList.add('highlight');
    } else {
      hint.textContent = '支持单条或一次粘贴多条公开视频链接';
      hint.classList.remove('highlight');
    }
  });

  // 提交 URL 采集任务
  $('urlForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = $('urlInput').value.trim();
    if (!text) {
      showToast('请先粘贴视频链接');
      return;
    }
    const btn = $('btnSubmitUrl');
    btn.disabled = true;
    try {
      const res = await fetch('/api/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text,
          customName: $('customNameInput').value.trim(),
          preset: 'original',
          startTime: $('startTimeInput').value.trim(),
          endTime: $('endTimeInput').value.trim(),
          mute: $('muteCheck').checked,
          syncNotePro: $('syncNoteProCheck').checked,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '提交失败');
      $('urlInput').value = '';
      $('customNameInput').value = '';
      $('urlDetectHint').textContent = '支持单条或一次粘贴多条公开视频链接';
      $('urlDetectHint').classList.remove('highlight');
      showToast(`已加入队列（${data.count} 条视频），正在后台处理`);
    } catch (err) {
      showToast(err.message, 3600);
    } finally {
      btn.disabled = false;
    }
  });

  // 本地视频拖拽与选择
  const dropzone = $('dropzone');
  const fileInput = $('localFileInput');

  function setLocalFile(file) {
    if (!file) return;
    selectedLocalFile = file;
    $('dropzoneTitle').textContent = `已选择：${file.name}（${formatBytes(file.size)}）`;
  }

  dropzone.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', () => setLocalFile(fileInput.files[0]));
  dropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropzone.classList.add('dragover');
  });
  dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
  dropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropzone.classList.remove('dragover');
    if (e.dataTransfer.files[0]) setLocalFile(e.dataTransfer.files[0]);
  });

  $('localForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!selectedLocalFile) {
      showToast('请先选择或拖入一个本地视频文件');
      return;
    }
    const btn = $('btnSubmitLocal');
    btn.disabled = true;
    btn.textContent = '正在上传并加入压制队列...';
    try {
      const qs = new URLSearchParams({
        filename: selectedLocalFile.name,
        customName: $('localCustomName').value.trim(),
        preset: 'original',
        startTime: $('localStartTime').value.trim(),
        endTime: $('localEndTime').value.trim(),
        mute: String($('localMuteCheck').checked),
        syncNotePro: String($('localSyncCheck').checked),
      });
      const res = await fetch(`/api/local-compress?${qs.toString()}`, {
        method: 'POST',
        body: selectedLocalFile,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '提交失败');
      selectedLocalFile = null;
      fileInput.value = '';
      $('localCustomName').value = '';
      $('dropzoneTitle').textContent = '点击选择视频，或把视频文件拖到这里';
      showToast('本地视频已加入压制队列');
    } catch (err) {
      showToast(err.message, 3600);
    } finally {
      btn.disabled = false;
      btn.textContent = '开始原画处理';
    }
  });

  // 任务按钮交互
  $('taskList').addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-act]');
    if (!btn) return;
    const { act, id } = btn.dataset;
    const task = tasks.find((t) => t.id === id);
    if (!task) return;

    if (act === 'preview') {
      $('previewTitle').textContent = task.outputFileName || task.title;
      const meta = task.outputMeta || {};
      $('previewMeta').textContent = `${meta.width || '?'}×${meta.height || '?'} · ${formatBytes(meta.size)} · ${formatDuration(meta.duration)}${task.mute ? ' · 静音' : ''}`;
      const video = $('previewVideo');
      video.src = `/api/media/${task.id}?t=${Date.now()}`;
      $('previewModal').hidden = false;
      video.play().catch(() => {});
    } else if (act === 'sync') {
      btn.disabled = true;
      try {
        const res = await fetch(`/api/tasks/${id}/sync`, { method: 'POST' });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || '同步失败');
        showToast(`已同步到 NotePro-Next：${data.synced.fileName}`);
      } catch (err) {
        showToast(err.message);
      } finally {
        btn.disabled = false;
      }
    } else if (act === 'reveal') {
      await fetch(`/api/tasks/${id}/reveal`, { method: 'POST' });
    } else if (act === 'delete') {
      await fetch(`/api/tasks/${id}`, { method: 'DELETE' });
    }
  });

  function closePreview() {
    const video = $('previewVideo');
    video.pause();
    video.removeAttribute('src');
    video.load();
    $('previewModal').hidden = true;
  }

  $('btnClosePreview').addEventListener('click', closePreview);
  $('previewBackdrop').addEventListener('click', closePreview);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !$('previewModal').hidden) closePreview();
  });

  // 顶部快捷打开目录
  $('btnOpenDownloads').addEventListener('click', () => {
    fetch('/api/open-folder', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ target: 'downloads' }),
    });
  });
  $('btnOpenNotePro').addEventListener('click', () => {
    fetch('/api/open-folder', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ target: 'notepro' }),
    });
  });
  $('btnShutdown').addEventListener('click', async () => {
    if (!confirm('确定要停止本地后台服务吗？停止后 Chrome 插件将暂时无法发送任务，下次点击「考场视频采集器」图标即可重新启动。')) {
      return;
    }
    try {
      await fetch('/api/shutdown', { method: 'POST' });
      showToast('本地服务已停止，可以关闭本页面了', 5000);
      $('connStatus').classList.remove('online');
      $('connStatus').innerHTML = '<span class="dot"></span> 服务已停止';
    } catch {
      showToast('服务已停止');
    }
  });

  loadHealth();
  connectEvents();
})();
