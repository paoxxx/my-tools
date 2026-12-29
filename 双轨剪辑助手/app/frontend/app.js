(() => {
  const state = {
    videoPath: null,
    media: null,
    duration: 0,
    waveform: [],
    speakers: [
      { id: 0, name: "老师", color: "#3b82f6" },
      { id: 1, name: "学生", color: "#f59e0b" },
    ],
    segments: [],
    numSpeakers: 2,
    sourceLabel: "",
    showOverlay: true,
    startSec: 0,
    endSec: 0,
    auditionMode: "all", // "all" | "0" | "1"
    searchQuery: "",
    filterSpk: "all",
    playingSelectionOnly: false,
    lastExportDir: null,
    activeSegId: -1,
    dragging: null, // "start" | "end" | "playhead"
    saveTimer: null,
  };

  const $ = (id) => document.getElementById(id);
  const videoEl = $("videoPlayer");
  const canvas = $("timelineCanvas");
  const ctx = canvas.getContext("2d");

  // Helpers
  function fmtTime(sec) {
    sec = Math.max(0, Number(sec) || 0);
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    const sStr = s.toFixed(1).padStart(4, "0");
    if (h > 0) {
      return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${sStr}`;
    }
    return `${String(m).padStart(2, "0")}:${sStr}`;
  }

  function parseTimeStr(str) {
    const parts = str.trim().split(":").map(Number);
    if (parts.some(Number.isNaN)) return null;
    if (parts.length === 1) return parts[0];
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    return null;
  }

  function fmtSize(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
    return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
  }

  function escapeHtml(s) {
    return (s || "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  function postNative(payload) {
    if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.native) {
      window.webkit.messageHandlers.native.postMessage(payload);
      return true;
    }
    return false;
  }

  async function api(url, opts = {}) {
    const res = await fetch(url, opts);
    if (!res.ok) {
      let detail = `请求失败 (${res.status})`;
      try {
        const j = await res.json();
        if (j.detail) detail = j.detail;
      } catch {}
      throw new Error(detail);
    }
    return res.json();
  }

  // Native callbacks from Swift NSOpenPanel
  window.onNativeVideoPicked = (data) => {
    if (data && data.path) loadVideo(data.path);
  };
  window.onNativeTranscriptPicked = (data) => {
    if (data && data.path) importTranscriptFromPath(data.path);
  };

  async function pickVideo() {
    if (postNative({ action: "pickVideo" })) return;
    try {
      const res = await api("/api/pick-file", { method: "POST" });
      if (res.path) loadVideo(res.path);
    } catch (e) {
      alert("打开文件选择器失败：" + e.message);
    }
  }

  async function pickTranscript() {
    if (postNative({ action: "pickTranscript" })) return;
    try {
      const res = await api("/api/pick-transcript", { method: "POST" });
      if (res.path) importTranscriptFromPath(res.path);
    } catch (e) {
      alert("打开逐字稿选择器失败：" + e.message);
    }
  }

  async function openFolder(opts) {
    if (opts.path && postNative({ action: "openPath", path: opts.path })) return;
    try {
      await api("/api/open-folder", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(opts),
      });
    } catch (e) {
      alert(e.message);
    }
  }

  // Video Library
  async function refreshLibrary() {
    try {
      const data = await api("/api/videos");
      renderVideoList($("libraryList"), data.videos);
      renderVideoList($("welcomeVideoList"), data.videos.slice(0, 8));
    } catch (e) {
      console.error(e);
    }
  }

  function renderVideoList(container, videos) {
    if (!videos || videos.length === 0) {
      container.innerHTML = `<div class="empty-hint">「下载」文件夹中暂无视频。请先从网页下载腾讯会议视频，或点「选择视频文件」。</div>`;
      return;
    }
    container.innerHTML = "";
    videos.forEach((v) => {
      const el = document.createElement("div");
      el.className = "video-item";
      const tagClass = v.source === "腾讯会议" ? "source-tag tencent" : "source-tag";
      el.innerHTML = `
        <div class="video-item-info">
          <div class="video-item-name" title="${escapeHtml(v.name)}">${escapeHtml(v.name)}</div>
          <div class="video-item-meta">
            <span class="${tagClass}">${escapeHtml(v.source)}</span>
            <span>${fmtSize(v.size_bytes)}</span>
          </div>
        </div>
      `;
      el.addEventListener("click", () => {
        $("libraryDrawer").classList.add("hidden");
        loadVideo(v.path);
      });
      container.appendChild(el);
    });
  }

  // Suggested Transcripts (scans Downloads, video folder, TencentMeeting)
  async function fetchSuggestedTranscripts(videoPath) {
    try {
      const data = await api(`/api/transcripts/suggest?video_path=${encodeURIComponent(videoPath || "")}`);
      const list = data.transcripts || [];
      const box = $("suggestTranscriptBox");
      const cont = $("suggestTranscriptList");
      if (list.length === 0 || state.segments.length > 0) {
        box.classList.add("hidden");
        return;
      }
      cont.innerHTML = "";
      list.slice(0, 4).forEach((t) => {
        const el = document.createElement("div");
        el.className = "suggest-item";
        el.innerHTML = `
          <span class="suggest-item-name" title="${escapeHtml(t.name)}">${escapeHtml(t.name)}</span>
          <span class="source-tag tencent">${escapeHtml(t.source)}</span>
        `;
        el.addEventListener("click", () => importTranscriptFromPath(t.path));
        cont.appendChild(el);
      });
      box.classList.remove("hidden");
    } catch {}
  }

  async function importTranscriptFromPath(transcriptPath) {
    try {
      const parsed = await api("/api/transcript/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          transcript_path: transcriptPath,
          video_path: state.videoPath,
          video_duration: state.duration || null,
        }),
      });
      $("suggestTranscriptBox").classList.add("hidden");
      applyAnalysisResult(parsed);
      updateVideoSubtitleOverlay(videoEl.currentTime || 0);
    } catch (e) {
      alert(e.message);
    }
  }

  // Load Video
  async function loadVideo(path) {
    try {
      const info = await api(`/api/media/probe?path=${encodeURIComponent(path)}`);
      state.videoPath = path;
      state.media = info;
      state.duration = info.duration || 0;
      state.startSec = 0;
      state.endSec = state.duration;
      state.waveform = [];
      state.segments = [];
      state.sourceLabel = "";
      state.speakers = [
        { id: 0, name: "老师", color: "#3b82f6" },
        { id: 1, name: "学生", color: "#f59e0b" },
      ];
      state.auditionMode = "all";
      state.searchQuery = "";
      state.filterSpk = "all";
      state.activeSegId = -1;

      $("welcomeView").classList.add("hidden");
      $("editorView").classList.remove("hidden");
      $("exportResultBox").classList.add("hidden");
      $("exportStatusBox").classList.add("hidden");
      $("analyzeStatusBox").classList.add("hidden");
      $("subSourceBanner").classList.add("hidden");
      $("inputSearchSub").value = "";
      $("currentFileLabel").textContent = `${info.name}（${fmtTime(info.duration)} · ${fmtSize(info.size_bytes)}）`;
      $("audioOnlyBadge").classList.toggle("hidden", info.has_video);

      videoEl.src = `/api/media/stream?path=${encodeURIComponent(path)}`;
      videoEl.load();
      videoEl.muted = false;
      updateAuditionUI();
      updateRangeUI();
      syncSpeakerLabelsUI();

      // Load cached transcript / ASR if available
      if (info.cached_analysis) {
        applyAnalysisResult(info.cached_analysis);
      } else {
        renderSubtitles();
        fetchSuggestedTranscripts(path);
      }
      updateVideoSubtitleOverlay(0);

      // Async fetch waveform
      api(`/api/media/waveform?path=${encodeURIComponent(path)}&points=800`)
        .then((wf) => {
          if (state.videoPath === path) {
            state.waveform = wf.points || [];
            drawTimeline();
          }
        })
        .catch(() => {});

      resizeCanvas();
      drawTimeline();
    } catch (e) {
      alert("打开视频失败：" + e.message);
    }
  }

  function applyAnalysisResult(data) {
    state.speakers = (data.speakers && data.speakers.length >= 2)
      ? data.speakers
      : [
          { id: 0, name: "老师", color: "#3b82f6" },
          { id: 1, name: "学生", color: "#f59e0b" },
        ];
    state.segments = data.segments || [];
    state.numSpeakers = data.num_speakers ?? 2;
    state.sourceLabel = data.source_name || (data.source === "imported" ? "已导入逐字稿" : "本地AI识别");
    $("suggestTranscriptBox").classList.add("hidden");
    syncSpeakerLabelsUI();
    updateSourceBanner();
    renderSubtitles();
    drawTimeline();
    updateVideoSubtitleOverlay(videoEl.currentTime || 0);
  }

  function rangeHasOnlyImportedSegments(s, e) {
    const inRange = state.segments.filter((seg) => seg.end > s && seg.start < e);
    if (inRange.length === 0) return false;
    return inRange.some((seg) => seg.source === "imported");
  }

  function updateSourceBanner() {
    const banner = $("subSourceBanner");
    if (!state.segments.length) {
      banner.classList.add("hidden");
      return;
    }
    const aiCount = state.segments.filter((s) => s.source === "ai").length;
    const impCount = state.segments.filter((s) => s.source === "imported").length;
    banner.classList.remove("hidden", "refined");
    const fname = state.sourceLabel ? `「${state.sourceLabel}」` : "";

    if (impCount > 0 && aiCount === 0) {
      banner.textContent = `已载入逐字稿${fname}（${impCount} 段）· 选好区间后直接导出即可`;
    } else if (impCount > 0 && aiCount > 0) {
      banner.classList.add("refined");
      banner.textContent = `逐字稿${fname} + 选区音轨已精校（${aiCount} 句毫秒级边界）`;
    } else {
      banner.classList.add("refined");
      banner.textContent = `选区音轨已精校（共 ${aiCount} 句，可直接无损导出双轨）`;
    }
  }

  function syncSpeakerLabelsUI() {
    const n0 = (state.speakers[0] && state.speakers[0].name) || "老师";
    const n1 = (state.speakers[1] && state.speakers[1].name) || "学生";
    $("spkName0").value = n0;
    $("spkName1").value = n1;
    $("legendSpk0").textContent = `${n0}音轨`;
    $("legendSpk1").textContent = `${n1}音轨`;
    $("btnAudition0").textContent = `仅听${n0}`;
    $("btnAudition1").textContent = `仅听${n1}`;
    $("pillSpk0").textContent = n0;
    $("pillSpk1").textContent = n1;
  }

  function scheduleSaveSegments() {
    if (!state.videoPath || state.segments.length === 0) return;
    clearTimeout(state.saveTimer);
    state.saveTimer = setTimeout(() => {
      api("/api/segments/save", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          path: state.videoPath,
          num_speakers: state.numSpeakers,
          speakers: state.speakers,
          segments: state.segments,
        }),
      }).catch(() => {});
    }, 400);
  }

  // Align AI speaker IDs (0/1) to existing imported transcript speaker IDs by time overlap!
  function alignAndMergeRangeAI(aiResult, rangeStart, rangeEnd) {
    const aiSegs = (aiResult.segments || []).map((s) => ({ ...s, source: "ai" }));
    if (aiSegs.length === 0) return;

    const existingInRange = state.segments.filter((seg) => seg.end > rangeStart && seg.start < rangeEnd);
    if (existingInRange.length > 0 && state.speakers.length >= 2) {
      // Calculate overlap matrix between AI spk (0,1) and existing spk (0,1)
      let sameScore = 0;
      let swapScore = 0;
      for (const a of aiSegs) {
        if (a.spk > 1) continue;
        for (const b of existingInRange) {
          if (b.spk > 1) continue;
          const ov = Math.max(0, Math.min(a.end, b.end) - Math.max(a.start, b.start));
          if (ov > 0) {
            if (a.spk === b.spk) sameScore += ov;
            else swapScore += ov;
          }
        }
      }
      if (swapScore > sameScore * 1.1) {
        aiSegs.forEach((s) => {
          if (s.spk === 0) s.spk = 1;
          else if (s.spk === 1) s.spk = 0;
        });
      }
    } else if (state.segments.length === 0 && aiResult.speakers) {
      state.speakers = aiResult.speakers;
    }

    // Keep outside segments intact, replace segments inside [rangeStart, rangeEnd] with high-precision AI segments
    const kept = [];
    for (const seg of state.segments) {
      if (seg.end <= rangeStart + 0.05 || seg.start >= rangeEnd - 0.05) {
        kept.push(seg);
      } else {
        // Trim partial edge segments outside the AI-refined window
        if (seg.start < rangeStart - 0.2) {
          kept.push({ ...seg, end: round3(rangeStart) });
        }
        if (seg.end > rangeEnd + 0.2) {
          kept.push({ ...seg, start: round3(rangeEnd) });
        }
      }
    }

    const merged = [...kept, ...aiSegs].sort((a, b) => a.start - b.start);
    merged.forEach((s, i) => { s.id = i; });
    state.segments = merged;
    syncSpeakerLabelsUI();
    updateSourceBanner();
    renderSubtitles();
    drawTimeline();
    updateVideoSubtitleOverlay(videoEl.currentTime || 0);
    scheduleSaveSegments();
  }

  function round3(n) {
    return Math.round(n * 1000) / 1000;
  }

  // Run range-only precision audio speaker alignment (fast, seconds only)
  function runAnalysisJob({ startSec = null, endSec = null, force = false } = {}) {
    return new Promise(async (resolve, reject) => {
      if (!state.videoPath) return reject(new Error("请先打开视频"));
      const numSpk = parseInt($("selectNumSpeakers").value, 10);
      state.numSpeakers = numSpk;

      const isRange = startSec !== null && endSec !== null;
      $("btnAnalyzeRange").disabled = true;
      $("analyzeStatusBox").classList.remove("hidden");
      $("analyzeStatusText").textContent = `正在精校选区（${fmtTime(endSec - startSec)}）双人声纹边界...`;
      $("analyzeStatusPct").textContent = "5%";
      $("analyzeProgressBar").style.width = "5%";

      try {
        const { job_id } = await api("/api/analyze/start", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            path: state.videoPath,
            num_speakers: numSpk,
            start_sec: startSec,
            end_sec: endSec,
            force,
          }),
        });

        const timer = setInterval(async () => {
          try {
            const job = await api(`/api/jobs/${job_id}`);
            $("analyzeStatusText").textContent = job.message || "处理中...";
            $("analyzeStatusPct").textContent = `${job.progress || 0}%`;
            $("analyzeProgressBar").style.width = `${job.progress || 0}%`;

            if (job.status === "done") {
              clearInterval(timer);
              $("btnAnalyzeRange").disabled = false;
              if (isRange) {
                alignAndMergeRangeAI(job.result, startSec, endSec);
              } else {
                applyAnalysisResult(job.result);
              }
              setTimeout(() => $("analyzeStatusBox").classList.add("hidden"), 2200);
              resolve(job.result);
            } else if (job.status === "error") {
              clearInterval(timer);
              $("btnAnalyzeRange").disabled = false;
              reject(new Error(job.error || "精校失败"));
            }
          } catch (err) {
            clearInterval(timer);
            $("btnAnalyzeRange").disabled = false;
            reject(err);
          }
        }, 550);
      } catch (e) {
        $("btnAnalyzeRange").disabled = false;
        reject(e);
      }
    });
  }

  async function startRangeAnalysis() {
    const dur = state.endSec - state.startSec;
    if (dur < 0.5) {
      alert("请先选择有效的起止区间（至少 0.5 秒）。");
      return;
    }
    if (dur > 1800) {
      const ok = confirm(`当前选区时长 ${fmtTime(dur)}，是否继续对此区间进行声纹边界精校？`);
      if (!ok) return;
    }
    try {
      await runAnalysisJob({ startSec: state.startSec, endSec: state.endSec, force: false });
    } catch (e) {
      alert(e.message);
    }
  }

  // Export
  async function startExport() {
    if (!state.videoPath) return;
    if (state.endSec - state.startSec < 0.2) {
      alert("请先选择有效的裁剪起止区间（至少 0.2 秒）。");
      return;
    }

    $("btnExport").disabled = true;
    $("exportResultBox").classList.add("hidden");
    $("exportStatusBox").classList.remove("hidden");

    try {
      // Auto-refine selected range with fast local AI if unchecked? No, if checked and range only has rough imported .md timestamps (or no segments yet)
      const needAutoRefine =
        $("chkAutoRefine").checked &&
        (state.segments.length === 0 || rangeHasOnlyImportedSegments(state.startSec, state.endSec));

      if (needAutoRefine) {
        $("exportStatusText").textContent = "正在自动对选区执行 AI 毫秒级精准分轨（防切尾音）...";
        $("exportStatusPct").textContent = "15%";
        $("exportProgressBar").style.width = "15%";
        await runAnalysisJob({ startSec: state.startSec, endSec: state.endSec, force: false });
      }

      $("exportStatusText").textContent = "正在裁剪视频并分离独立音轨...";
      $("exportStatusPct").textContent = "35%";
      $("exportProgressBar").style.width = "35%";

      const { job_id } = await api("/api/export/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          video_path: state.videoPath,
          start_sec: state.startSec,
          end_sec: state.endSec,
          speakers: state.speakers,
          segments: state.segments,
          mute_video: $("chkMuteVideo").checked,
          audio_format: $("selectAudioFormat").value,
          pad_ms: 80,
          fade_ms: 20,
          export_subtitles: $("chkExportSub").checked,
        }),
      });

      const timer = setInterval(async () => {
        try {
          const job = await api(`/api/jobs/${job_id}`);
          $("exportStatusText").textContent = job.message || "导出中...";
          $("exportStatusPct").textContent = `${job.progress || 0}%`;
          $("exportProgressBar").style.width = `${job.progress || 0}%`;

          if (job.status === "done") {
            clearInterval(timer);
            $("btnExport").disabled = false;
            $("exportStatusBox").classList.add("hidden");
            showExportResult(job.result);
          } else if (job.status === "error") {
            clearInterval(timer);
            $("btnExport").disabled = false;
            alert("导出失败：" + (job.error || "未知错误"));
          }
        } catch (err) {
          clearInterval(timer);
          $("btnExport").disabled = false;
          alert(err.message);
        }
      }, 450);
    } catch (e) {
      $("btnExport").disabled = false;
      $("exportStatusBox").classList.add("hidden");
      alert("导出失败：" + e.message);
    }
  }

  function showExportResult(res) {
    state.lastExportDir = res.output_dir;
    $("exportResultBox").classList.remove("hidden");
    $("exportResultMeta").textContent = `片段时长 ${fmtTime(res.duration)} · 已保存到「02-导出成品/${res.folder_name}」`;
    const box = $("exportResultFiles");
    box.innerHTML = "";
    (res.files || []).forEach((f) => {
      const chip = document.createElement("span");
      chip.className = "exported-chip";
      chip.textContent = `${f.name} (${fmtSize(f.size_bytes)})`;
      box.appendChild(chip);
    });
  }

  // Range UI
  function setRange(s, e) {
    s = Math.max(0, Math.min(state.duration, s));
    e = Math.max(0, Math.min(state.duration, e));
    if (e < s) [s, e] = [e, s];
    state.startSec = s;
    state.endSec = e;
    updateRangeUI();
    drawTimeline();
    highlightSubtitleRange();
  }

  function updateRangeUI() {
    $("inputStart").value = fmtTime(state.startSec);
    $("inputEnd").value = fmtTime(state.endSec);
    const dur = Math.max(0, state.endSec - state.startSec);
    $("selectionSummary").textContent = `选区：${fmtTime(state.startSec)} → ${fmtTime(state.endSec)}（时长 ${fmtTime(dur)}）`;
  }

  // Live On-Screen Video Subtitle Overlay
  function updateVideoSubtitleOverlay(t) {
    const overlay = $("videoSubtitleOverlay");
    if (!state.showOverlay || state.segments.length === 0) {
      overlay.classList.add("hidden");
      return;
    }

    // Find segment active at time t (prefer AI segment if overlapping)
    let active = null;
    for (let i = state.segments.length - 1; i >= 0; i--) {
      const seg = state.segments[i];
      if (t >= seg.start && t <= seg.end) {
        active = seg;
        if (seg.source === "ai") break;
      }
    }

    if (!active || !active.text) {
      overlay.classList.add("hidden");
      return;
    }

    let displayText = active.text;
    if (active.chunks && active.chunks.length > 0) {
      const ch = active.chunks.find((c) => t >= c.start && t <= c.end) || active.chunks[active.chunks.length - 1];
      if (ch) displayText = ch.text;
    }

    const spk = state.speakers.find((x) => x.id === active.spk) || { name: `说话人${active.spk + 1}` };
    const badge = $("overlaySpkBadge");
    badge.textContent = spk.name;
    badge.className = `overlay-spk-badge spk-${active.spk % 4}`;
    $("overlaySubText").textContent = displayText;
    overlay.classList.remove("hidden");
  }

  // Real-time Track Audition
  function updateAuditionUI() {
    document.querySelectorAll("#auditionGroup .seg-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.audition === state.auditionMode);
    });
    const banner = $("auditionBanner");
    if (state.auditionMode === "all") {
      banner.classList.add("hidden");
      videoEl.muted = false;
    } else {
      const spkId = parseInt(state.auditionMode, 10);
      const spk = state.speakers.find((x) => x.id === spkId);
      const name = spk ? spk.name : `说话人${spkId + 1}`;
      banner.textContent = `单轨试听中：仅听【${name}】（其余说话人自动静音）`;
      banner.classList.remove("hidden");
      applyAuditionMute(videoEl.currentTime);
    }
  }

  function applyAuditionMute(t) {
    if (state.auditionMode === "all" || state.segments.length === 0) {
      if (videoEl.muted) videoEl.muted = false;
      return;
    }
    const targetSpk = parseInt(state.auditionMode, 10);
    const pad = 0.08;
    const isTargetSpeaking = state.segments.some(
      (seg) => seg.spk === targetSpk && t >= seg.start - pad && t <= seg.end + pad
    );
    const shouldMute = !isTargetSpeaking;
    if (videoEl.muted !== shouldMute) {
      videoEl.muted = shouldMute;
    }
  }

  // Subtitles Rendering
  function renderSubtitles() {
    const list = $("subtitleList");
    if (!state.segments || state.segments.length === 0) {
      $("subCountBadge").textContent = "0 句";
      list.innerHTML = `
        <div class="sub-empty">
          <p>导入视频时将自动匹配同名腾讯会议 .md 逐字稿</p>
          <p class="sub-empty-sub">若未自动匹配，请点上方「导入逐字稿」手动选择对应的 .md 文件。</p>
        </div>
      `;
      return;
    }

    const q = state.searchQuery.trim().toLowerCase();
    const filtered = state.segments.filter((seg) => {
      if (state.filterSpk !== "all" && String(seg.spk) !== state.filterSpk) return false;
      if (q && !(seg.text || "").toLowerCase().includes(q)) return false;
      return true;
    });

    $("subCountBadge").textContent = `${filtered.length} / ${state.segments.length} 句`;

    if (filtered.length === 0) {
      list.innerHTML = `<div class="sub-empty"><p>没有匹配的字幕</p></div>`;
      return;
    }

    const frag = document.createDocumentFragment();
    filtered.forEach((seg) => {
      const spk = state.speakers.find((x) => x.id === seg.spk) || { name: `说话人${seg.spk + 1}` };
      const inRange = seg.end > state.startSec && seg.start < state.endSec;

      const row = document.createElement("div");
      row.className = `sub-row${inRange ? " in-range" : ""}${seg.id === state.activeSegId ? " active-playing" : ""}`;
      row.dataset.segId = seg.id;

      let textHtml = escapeHtml(seg.text || "");
      if (q) {
        const re = new RegExp(`(${q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})`, "gi");
        textHtml = textHtml.replace(re, "<mark>$1</mark>");
      }

      const aiTagHtml = seg.source === "ai" ? `<span class="ai-tag" title="已通过本地AI毫秒级精分">AI精分</span>` : "";

      row.innerHTML = `
        <div class="sub-row-top">
          <button class="spk-badge spk-${seg.spk % 4}" title="点击切换该句的说话人归属">${escapeHtml(spk.name)}</button>
          <span class="sub-time">${fmtTime(seg.start)} - ${fmtTime(seg.end)}</span>
          ${aiTagHtml}
          <div class="sub-row-actions">
            <button class="mini-btn btn-sub-in" title="将本句开头设为裁剪起点">设起点</button>
            <button class="mini-btn btn-sub-out" title="将本句结尾设为裁剪终点">设终点</button>
          </div>
        </div>
        <div class="sub-text">${textHtml}</div>
      `;

      // Whole subtitle bubble (including all blank/padding areas) clickable to jump!
      const jump = () => {
        videoEl.currentTime = seg.start;
        updateVideoSubtitleOverlay(seg.start);
        if (videoEl.paused) videoEl.play().catch(() => {});
      };
      row.addEventListener("click", jump);

      row.querySelector(".spk-badge").addEventListener("click", (ev) => {
        ev.stopPropagation();
        const total = Math.max(2, state.speakers.length);
        seg.spk = (seg.spk + 1) % total;
        renderSubtitles();
        drawTimeline();
        updateVideoSubtitleOverlay(videoEl.currentTime || 0);
        scheduleSaveSegments();
      });

      row.querySelector(".btn-sub-in").addEventListener("click", (ev) => {
        ev.stopPropagation();
        const newStart = Math.max(0, seg.start - 0.1);
        const newEnd = state.endSec <= newStart ? state.duration : state.endSec;
        setRange(newStart, newEnd);
        videoEl.currentTime = newStart;
        updateVideoSubtitleOverlay(newStart);
      });
      row.querySelector(".btn-sub-out").addEventListener("click", (ev) => {
        ev.stopPropagation();
        const newEnd = Math.min(state.duration, seg.end + 0.15);
        const newStart = state.startSec >= newEnd ? 0 : state.startSec;
        setRange(newStart, newEnd);
      });

      frag.appendChild(row);
    });

    list.innerHTML = "";
    list.appendChild(frag);
  }

  function highlightSubtitleRange() {
    document.querySelectorAll(".sub-row").forEach((el) => {
      const id = Number(el.dataset.segId);
      const seg = state.segments.find((s) => s.id === id);
      if (!seg) return;
      const inRange = seg.end > state.startSec && seg.start < state.endSec;
      el.classList.toggle("in-range", inRange);
    });
  }

  function updateActiveSubtitle(t) {
    const found = state.segments.find((s) => t >= s.start && t <= s.end);
    const newId = found ? found.id : -1;
    if (newId === state.activeSegId) return;
    state.activeSegId = newId;

    document.querySelectorAll(".sub-row.active-playing").forEach((el) => el.classList.remove("active-playing"));
    if (newId >= 0) {
      const activeEl = document.querySelector(`.sub-row[data-seg-id="${newId}"]`);
      if (activeEl) {
        activeEl.classList.add("active-playing");
        if (!videoEl.paused) {
          activeEl.scrollIntoView({ behavior: "smooth", block: "nearest" });
        }
      }
    }
  }

  // Timeline Canvas Rendering & Interaction
  function resizeCanvas() {
    const wrap = $("timelineWrap");
    if (!wrap) return;
    const dpr = window.devicePixelRatio || 1;
    const rect = wrap.getBoundingClientRect();
    if (rect.width <= 0) return;
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawTimeline();
  }

  function drawTimeline() {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return;
    ctx.clearRect(0, 0, w, h);

    const midY = h / 2;
    ctx.strokeStyle = "rgba(255,255,255,0.06)";
    ctx.beginPath();
    ctx.moveTo(0, midY);
    ctx.lineTo(w, midY);
    ctx.stroke();

    const dur = state.duration || 1;

    if (state.waveform.length > 0) {
      ctx.fillStyle = "rgba(148, 163, 184, 0.16)";
      const step = w / state.waveform.length;
      for (let i = 0; i < state.waveform.length; i++) {
        const amp = state.waveform[i];
        const barH = Math.max(2, amp * (h * 0.72));
        ctx.fillRect(i * step, (h - barH) / 2, Math.max(1, step - 0.5), barH);
      }
    }

    const colors = ["#3b82f6", "#f59e0b", "#10b981", "#a855f7"];
    state.segments.forEach((seg) => {
      const x1 = (seg.start / dur) * w;
      const x2 = (seg.end / dur) * w;
      const bw = Math.max(2, x2 - x1);
      const laneTop = seg.spk % 2 === 0 ? 10 : midY + 7;
      const laneH = midY - 17;
      ctx.fillStyle = colors[seg.spk % colors.length];
      ctx.globalAlpha = seg.source === "ai" ? 0.85 : 0.55;
      ctx.beginPath();
      ctx.roundRect(x1, laneTop, bw, laneH, 3);
      ctx.fill();
    });
    ctx.globalAlpha = 1.0;

    const selX1 = (state.startSec / dur) * w;
    const selX2 = (state.endSec / dur) * w;
    ctx.fillStyle = "rgba(6, 8, 12, 0.58)";
    if (selX1 > 0) ctx.fillRect(0, 0, selX1, h);
    if (selX2 < w) ctx.fillRect(selX2, 0, w - selX2, h);

    ctx.strokeStyle = "#10b981";
    ctx.lineWidth = 2;
    ctx.strokeRect(selX1 + 1, 1, Math.max(2, selX2 - selX1 - 2), h - 2);

    ctx.fillStyle = "#e2e8f0";
    ctx.fillRect(selX1 - 3, 0, 6, h);
    ctx.fillRect(selX2 - 3, 0, 6, h);

    const playX = ((videoEl.currentTime || 0) / dur) * w;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(playX - 1, 0, 2, h);
    ctx.beginPath();
    ctx.moveTo(playX - 5, 0);
    ctx.lineTo(playX + 5, 0);
    ctx.lineTo(playX, 7);
    ctx.closePath();
    ctx.fill();
  }

  function timelineXToSec(clientX) {
    const rect = canvas.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return ratio * state.duration;
  }

  canvas.addEventListener("mousedown", (e) => {
    if (!state.duration) return;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const w = rect.width;
    const selX1 = (state.startSec / state.duration) * w;
    const selX2 = (state.endSec / state.duration) * w;

    if (Math.abs(x - selX1) <= 10) {
      state.dragging = "start";
    } else if (Math.abs(x - selX2) <= 10) {
      state.dragging = "end";
    } else {
      state.dragging = "playhead";
      const sec = timelineXToSec(e.clientX);
      videoEl.currentTime = sec;
      updateVideoSubtitleOverlay(sec);
      drawTimeline();
    }
  });

  window.addEventListener("mousemove", (e) => {
    if (!state.dragging || !state.duration) return;
    const sec = timelineXToSec(e.clientX);
    if (state.dragging === "start") {
      setRange(Math.min(sec, state.endSec - 0.2), state.endSec);
    } else if (state.dragging === "end") {
      setRange(state.startSec, Math.max(sec, state.startSec + 0.2));
    } else if (state.dragging === "playhead") {
      videoEl.currentTime = sec;
      updateVideoSubtitleOverlay(sec);
      drawTimeline();
    }
  });

  window.addEventListener("mouseup", () => {
    state.dragging = null;
  });

  // Video Events
  videoEl.addEventListener("timeupdate", () => {
    const t = videoEl.currentTime || 0;
    $("timeDisplay").textContent = `${fmtTime(t)} / ${fmtTime(state.duration)}`;
    if (state.playingSelectionOnly && t >= state.endSec) {
      videoEl.pause();
      state.playingSelectionOnly = false;
    }
    applyAuditionMute(t);
    updateVideoSubtitleOverlay(t);
    updateActiveSubtitle(t);
    drawTimeline();
  });

  videoEl.addEventListener("seeked", () => {
    updateVideoSubtitleOverlay(videoEl.currentTime || 0);
  });

  videoEl.addEventListener("play", () => {
    $("btnPlayPause").textContent = "暂停";
  });
  videoEl.addEventListener("pause", () => {
    $("btnPlayPause").textContent = "播放";
  });

  // Bind UI Controls
  $("btnPickVideo").addEventListener("click", pickVideo);
  $("btnWelcomePick").addEventListener("click", pickVideo);
  $("btnImportTranscript").addEventListener("click", pickTranscript);
  $("btnToggleLibrary").addEventListener("click", () => {
    $("libraryDrawer").classList.toggle("hidden");
    refreshLibrary();
  });
  $("btnCloseLibrary").addEventListener("click", () => $("libraryDrawer").classList.add("hidden"));
  $("btnRefreshLibrary").addEventListener("click", refreshLibrary);
  $("btnWelcomeRefresh").addEventListener("click", refreshLibrary);

  $("btnOpenDownloadsDir").addEventListener("click", () => openFolder({ preset: "downloads" }));
  $("btnWelcomeOpenDownloads").addEventListener("click", () => openFolder({ preset: "downloads" }));
  $("btnOpenTencentDir").addEventListener("click", () => openFolder({ preset: "tencent" }));
  $("btnOpenExportDir").addEventListener("click", () => openFolder({ preset: "export" }));
  $("btnOpenLastExport").addEventListener("click", () => {
    if (state.lastExportDir) openFolder({ path: state.lastExportDir });
  });

  $("btnToggleOverlay").addEventListener("click", () => {
    state.showOverlay = !state.showOverlay;
    const btn = $("btnToggleOverlay");
    btn.textContent = state.showOverlay ? "画面字幕：开" : "画面字幕：关";
    btn.classList.toggle("active-toggle", state.showOverlay);
    updateVideoSubtitleOverlay(videoEl.currentTime || 0);
  });

  $("btnPlayPause").addEventListener("click", () => {
    state.playingSelectionOnly = false;
    if (videoEl.paused) videoEl.play().catch(() => {});
    else videoEl.pause();
  });

  $("btnBack5").addEventListener("click", () => {
    videoEl.currentTime = Math.max(0, (videoEl.currentTime || 0) - 5);
  });
  $("btnFwd5").addEventListener("click", () => {
    videoEl.currentTime = Math.min(state.duration, (videoEl.currentTime || 0) + 5);
  });

  document.querySelectorAll("#speedGroup .seg-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const spd = parseFloat(btn.dataset.speed);
      videoEl.playbackRate = spd;
      document.querySelectorAll("#speedGroup .seg-btn").forEach((b) => b.classList.toggle("active", b === btn));
    });
  });

  document.querySelectorAll("#auditionGroup .seg-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.auditionMode = btn.dataset.audition;
      updateAuditionUI();
    });
  });

  $("btnSetIn").addEventListener("click", () => {
    const t = videoEl.currentTime || 0;
    setRange(t, state.endSec <= t ? state.duration : state.endSec);
  });

  $("btnSetOut").addEventListener("click", () => {
    const t = videoEl.currentTime || 0;
    setRange(state.startSec >= t ? 0 : state.startSec, t);
  });

  $("btnPlaySelection").addEventListener("click", () => {
    videoEl.currentTime = state.startSec;
    state.playingSelectionOnly = true;
    videoEl.play().catch(() => {});
  });

  $("btnResetRange").addEventListener("click", () => {
    setRange(0, state.duration);
  });

  $("inputStart").addEventListener("change", () => {
    const v = parseTimeStr($("inputStart").value);
    if (v !== null) setRange(v, state.endSec);
    else updateRangeUI();
  });

  $("inputEnd").addEventListener("change", () => {
    const v = parseTimeStr($("inputEnd").value);
    if (v !== null) setRange(state.startSec, v);
    else updateRangeUI();
  });

  // Speaker rename & swap & sample audition
  $("spkName0").addEventListener("input", (e) => {
    if (state.speakers[0]) state.speakers[0].name = e.target.value.trim() || "老师";
    syncSpeakerLabelsUI();
    renderSubtitles();
    updateVideoSubtitleOverlay(videoEl.currentTime || 0);
    scheduleSaveSegments();
  });

  $("spkName1").addEventListener("input", (e) => {
    if (state.speakers[1]) state.speakers[1].name = e.target.value.trim() || "学生";
    syncSpeakerLabelsUI();
    renderSubtitles();
    updateVideoSubtitleOverlay(videoEl.currentTime || 0);
    scheduleSaveSegments();
  });

  $("btnSwapSpeakers").addEventListener("click", () => {
    if (state.segments.length === 0) return;
    state.segments.forEach((seg) => {
      if (seg.spk === 0) seg.spk = 1;
      else if (seg.spk === 1) seg.spk = 0;
    });
    renderSubtitles();
    drawTimeline();
    updateVideoSubtitleOverlay(videoEl.currentTime || 0);
    scheduleSaveSegments();
  });

  function playSpeakerSample(spkId) {
    const cands = state.segments.filter((s) => s.spk === spkId && s.end - s.start >= 1.0);
    const seg = cands[0] || state.segments.find((s) => s.spk === spkId);
    if (!seg) {
      alert("请先导入逐字稿或点击 AI 识别。");
      return;
    }
    videoEl.currentTime = seg.start;
    updateVideoSubtitleOverlay(seg.start);
    videoEl.play().catch(() => {});
  }
  $("btnSample0").addEventListener("click", () => playSpeakerSample(0));
  $("btnSample1").addEventListener("click", () => playSpeakerSample(1));

  // Subtitle search & filter
  $("inputSearchSub").addEventListener("input", (e) => {
    state.searchQuery = e.target.value;
    renderSubtitles();
  });

  document.querySelectorAll(".filter-pills .pill").forEach((pill) => {
    pill.addEventListener("click", () => {
      state.filterSpk = pill.dataset.filter;
      document.querySelectorAll(".filter-pills .pill").forEach((p) => p.classList.toggle("active", p === pill));
      renderSubtitles();
    });
  });

  $("btnAnalyzeRange").addEventListener("click", startRangeAnalysis);
  $("btnExport").addEventListener("click", startExport);

  // Keyboard shortcuts
  window.addEventListener("keydown", (e) => {
    if (!state.videoPath) return;
    const tag = (e.target && e.target.tagName) || "";
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

    if (e.code === "Space") {
      e.preventDefault();
      $("btnPlayPause").click();
    } else if (e.key === "i" || e.key === "I") {
      e.preventDefault();
      $("btnSetIn").click();
    } else if (e.key === "o" || e.key === "O") {
      e.preventDefault();
      $("btnSetOut").click();
    } else if (e.code === "ArrowLeft") {
      e.preventDefault();
      $("btnBack5").click();
    } else if (e.code === "ArrowRight") {
      e.preventDefault();
      $("btnFwd5").click();
    }
  });

  window.addEventListener("resize", resizeCanvas);

  // Initial load
  refreshLibrary();
})();
