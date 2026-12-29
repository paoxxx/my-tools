import argparse
import mimetypes
import os
import re
import subprocess
import threading
import time
import uuid
from pathlib import Path
from typing import Dict, List, Optional

import uvicorn
from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from asr_engine import ASREngine
from audio_splitter import export_dual_tracks, extract_waveform, probe_media
from transcript_parser import parse_transcript_file

HOME_DIR = os.path.expanduser("~")
DOCS_DIR = os.environ.get("DUALTRACK_DOCS_DIR", os.path.join(HOME_DIR, "Documents", "双轨剪辑助手"))
EXPORT_DIR = os.path.join(DOCS_DIR, "02-导出成品")
APP_DIR = os.path.join(DOCS_DIR, "app")
CACHE_DIR = os.path.join(APP_DIR, "cache")
FRONTEND_DIR = os.path.join(APP_DIR, "frontend")
TENCENT_MEETING_DIR = os.path.join(HOME_DIR, "Documents", "TencentMeeting")
DOWNLOADS_DIR = os.path.join(HOME_DIR, "Downloads")

for d in (DOCS_DIR, EXPORT_DIR, CACHE_DIR):
    os.makedirs(d, exist_ok=True)

VIDEO_EXTS = {".mp4", ".mov", ".mkv", ".m4v", ".webm", ".wav", ".mp3", ".m4a"}
TRANSCRIPT_EXTS = {".md", ".txt", ".srt"}

app = FastAPI(title="双轨剪辑助手")
asr_engine = ASREngine()

jobs: Dict[str, Dict] = {}
jobs_lock = threading.Lock()


def update_job(job_id: str, **kwargs):
    with jobs_lock:
        if job_id in jobs:
            jobs[job_id].update(kwargs)


class AnalyzeRequest(BaseModel):
    path: str
    num_speakers: int = 2
    start_sec: Optional[float] = None
    end_sec: Optional[float] = None
    force: bool = False


class SaveSegmentsRequest(BaseModel):
    path: str
    num_speakers: int = 2
    range_start: Optional[float] = None
    range_end: Optional[float] = None
    speakers: List[Dict]
    segments: List[Dict]


class ExportRequest(BaseModel):
    video_path: str
    start_sec: float
    end_sec: float
    speakers: List[Dict]
    segments: List[Dict]
    mute_video: bool = True
    audio_format: str = "wav"
    pad_ms: int = 80
    fade_ms: int = 20
    export_subtitles: bool = True


class OpenFolderRequest(BaseModel):
    path: Optional[str] = None
    preset: Optional[str] = None


class ImportTranscriptRequest(BaseModel):
    transcript_path: str
    video_path: Optional[str] = None
    video_duration: Optional[float] = None


@app.get("/api/health")
def health():
    return {
        "ok": True,
        "docs_dir": DOCS_DIR,
        "downloads_dir": DOWNLOADS_DIR,
        "export_dir": EXPORT_DIR,
        "tencent_dir": TENCENT_MEETING_DIR if os.path.exists(TENCENT_MEETING_DIR) else None,
        "model_loaded": asr_engine.is_loaded,
    }


def _scan_media_dir(root: str, source_label: str, max_depth: int = 3) -> List[Dict]:
    items = []
    if not os.path.exists(root):
        return items
    root_depth = root.rstrip(os.sep).count(os.sep)
    for dirpath, dirnames, filenames in os.walk(root):
        cur_depth = dirpath.rstrip(os.sep).count(os.sep) - root_depth
        if cur_depth >= max_depth:
            dirnames[:] = []
        # Skip hidden folders
        dirnames[:] = [d for d in dirnames if not d.startswith(".")]
        for fn in filenames:
            if fn.startswith("."):
                continue
            ext = os.path.splitext(fn)[1].lower()
            if ext not in VIDEO_EXTS:
                continue
            full = os.path.join(dirpath, fn)
            try:
                st = os.stat(full)
                items.append({
                    "name": fn,
                    "path": full,
                    "source": source_label,
                    "size_bytes": st.st_size,
                    "mtime": st.st_mtime,
                })
            except OSError:
                continue
    return items


@app.get("/api/videos")
def list_videos():
    items = []
    if os.path.exists(DOWNLOADS_DIR):
        items.extend(_scan_media_dir(DOWNLOADS_DIR, "下载", max_depth=2))
    if os.path.exists(TENCENT_MEETING_DIR):
        items.extend(_scan_media_dir(TENCENT_MEETING_DIR, "腾讯会议", max_depth=3))
    items.sort(key=lambda x: x["mtime"], reverse=True)
    return {
        "downloads_dir": DOWNLOADS_DIR,
        "export_dir": EXPORT_DIR,
        "tencent_dir": TENCENT_MEETING_DIR if os.path.exists(TENCENT_MEETING_DIR) else None,
        "videos": items[:60],
    }


@app.post("/api/pick-file")
def pick_file_via_osascript():
    """Fallback file picker when running outside native Swift WKWebView."""
    start_dir = DOWNLOADS_DIR if os.path.exists(DOWNLOADS_DIR) else HOME_DIR
    script = f'''
    set defaultLoc to POSIX file "{start_dir}"
    try
        set chosenFile to choose file with prompt "选择待剪辑的视频或音频文件" default location defaultLoc of type {{"public.movie", "public.audio"}}
        return POSIX path of chosenFile
    on error
        return ""
    end try
    '''
    res = subprocess.run(["osascript", "-e", script], capture_output=True, text=True)
    chosen = res.stdout.strip()
    return {"path": chosen or None}


@app.post("/api/pick-transcript")
def pick_transcript_via_osascript():
    """Fallback transcript picker when running outside native Swift WKWebView."""
    start_dir = DOWNLOADS_DIR if os.path.exists(DOWNLOADS_DIR) else HOME_DIR
    script = f'''
    set defaultLoc to POSIX file "{start_dir}"
    try
        set chosenFile to choose file with prompt "选择腾讯会议逐字稿（.md / .txt / .srt）" default location defaultLoc
        return POSIX path of chosenFile
    on error
        return ""
    end try
    '''
    res = subprocess.run(["osascript", "-e", script], capture_output=True, text=True)
    chosen = res.stdout.strip()
    return {"path": chosen or None}


def find_matching_transcript(video_path: str) -> Optional[str]:
    """
    Auto-match Tencent Meeting transcript .md/.txt/.srt for a video file.
    Example:
      20260312180117-1的快速会议-视频-1.mp4
      20260312180117-1的快速会议-视频-1-说话人.mp4
      20260312180117-1的快速会议-视频-1-共享屏幕.mp4
      -> 20260312180117-1的快速会议-逐字稿文本-1.md
    """
    if not video_path:
        return None
    video_dir = os.path.dirname(video_path)
    stem = Path(video_path).stem

    search_dirs = []
    for d in (video_dir, DOWNLOADS_DIR, TENCENT_MEETING_DIR):
        if d and os.path.exists(d) and d not in search_dirs:
            search_dirs.append(d)

    # Strategy 1: Exact Tencent Meeting naming pattern replacement
    # e.g. "<prefix>-视频-<idx>" or "<prefix>-视频-<idx>-说话人"
    exact_names = []
    m = re.match(r"^(.+?)-视频-(\d+)(?:-[^-]+)?$", stem)
    if m:
        prefix, idx = m.group(1), m.group(2)
        for ext in (".md", ".txt", ".srt"):
            exact_names.append(f"{prefix}-逐字稿文本-{idx}{ext}")
            exact_names.append(f"{prefix}-逐字稿-{idx}{ext}")
            exact_names.append(f"{prefix}-逐字稿文本{ext}")
            exact_names.append(f"{prefix}-逐字稿{ext}")
    elif "-视频" in stem:
        base_prefix = stem.split("-视频", 1)[0]
        for ext in (".md", ".txt", ".srt"):
            exact_names.append(f"{base_prefix}-逐字稿文本{ext}")
            exact_names.append(f"{base_prefix}-逐字稿{ext}")
    else:
        for ext in (".md", ".srt", ".txt"):
            exact_names.append(f"{stem}{ext}")

    for d in search_dirs:
        for name in exact_names:
            cand = os.path.join(d, name)
            if os.path.isfile(cand):
                return cand

    # Strategy 2: Timestamp prefix match (e.g. leading 12~14 digits like 20260312180117)
    ts_m = re.match(r"^(\d{12,14})", stem)
    idx_m = re.search(r"-视频-(\d+)", stem)
    want_idx = idx_m.group(1) if idx_m else None

    if ts_m:
        ts_prefix = ts_m.group(1)
        best_path = None
        best_score = -1
        for d in search_dirs:
            try:
                fnames = os.listdir(d)
            except OSError:
                continue
            for fn in fnames:
                ext = os.path.splitext(fn)[1].lower()
                if ext not in TRANSCRIPT_EXTS:
                    continue
                if ts_prefix not in fn:
                    continue
                score = 10
                if "逐字稿" in fn:
                    score += 40
                if ext == ".md":
                    score += 10
                if want_idx and (fn.endswith(f"-{want_idx}{ext}") or f"-{want_idx}." in fn):
                    score += 20
                if d == video_dir:
                    score += 15
                if score > best_score:
                    best_score = score
                    best_path = os.path.join(d, fn)
        if best_path:
            return best_path

    return None


@app.get("/api/transcripts/suggest")
def suggest_transcripts(video_path: Optional[str] = Query(None)):
    candidates = []
    seen = set()
    scan_dirs = []
    if video_path and os.path.exists(video_path):
        scan_dirs.append((os.path.dirname(video_path), "同目录", 1))
    if os.path.exists(DOWNLOADS_DIR):
        scan_dirs.append((DOWNLOADS_DIR, "下载", 1))
    if os.path.exists(TENCENT_MEETING_DIR):
        scan_dirs.append((TENCENT_MEETING_DIR, "腾讯会议", 3))

    video_stem = Path(video_path).stem.lower() if video_path else ""
    ts_m = re.match(r"^(\d{12,14})", video_stem) if video_stem else None
    ts_prefix = ts_m.group(1) if ts_m else ""

    for root, label, max_depth in scan_dirs:
        if not os.path.exists(root):
            continue
        root_depth = root.rstrip(os.sep).count(os.sep)
        for dirpath, dirnames, filenames in os.walk(root):
            cur_depth = dirpath.rstrip(os.sep).count(os.sep) - root_depth
            if cur_depth >= max_depth:
                dirnames[:] = []
            dirnames[:] = [d for d in dirnames if not d.startswith(".")]
            for fn in filenames:
                if fn.startswith("."):
                    continue
                ext = os.path.splitext(fn)[1].lower()
                if ext not in TRANSCRIPT_EXTS:
                    continue
                # Filter out unrelated markdown notes in Downloads unless clearly a transcript or matching video
                is_meeting_doc = ("逐字稿" in fn) or ("转写" in fn) or ("会议" in fn) or (ext == ".srt")
                if not is_meeting_doc and not (ts_prefix and ts_prefix in fn):
                    continue
                full = os.path.join(dirpath, fn)
                if full in seen:
                    continue
                seen.add(full)
                try:
                    st = os.stat(full)
                    if st.st_size == 0 or st.st_size > 20 * 1024 * 1024:
                        continue
                    score = 0
                    if "逐字稿" in fn:
                        score += 30
                    if ts_prefix and ts_prefix in fn:
                        score += 80
                    if label == "同目录":
                        score += 20
                    candidates.append({
                        "name": fn,
                        "path": full,
                        "source": label,
                        "size_bytes": st.st_size,
                        "mtime": st.st_mtime,
                        "score": score,
                    })
                except OSError:
                    continue

    candidates.sort(key=lambda x: (x["score"], x["mtime"]), reverse=True)
    return {"transcripts": candidates[:20]}


@app.post("/api/transcript/import")
def api_import_transcript(req: ImportTranscriptRequest):
    if not os.path.exists(req.transcript_path):
        raise HTTPException(status_code=404, detail="逐字稿文件不存在")
    try:
        dur = req.video_duration
        if dur is None and req.video_path and os.path.exists(req.video_path):
            dur = probe_media(req.video_path).get("duration")
        parsed = parse_transcript_file(req.transcript_path, video_duration=dur)
        if req.video_path and os.path.exists(req.video_path):
            parsed["video_path"] = req.video_path
            asr_engine.save_cached(req.video_path, CACHE_DIR, 2, parsed)
        return parsed
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"解析逐字稿失败：{e}")


@app.post("/api/open-folder")
def open_folder(req: OpenFolderRequest):
    target = req.path
    if req.preset in ("downloads", "input"):
        target = DOWNLOADS_DIR
    elif req.preset == "export":
        target = EXPORT_DIR
    elif req.preset == "tencent":
        target = TENCENT_MEETING_DIR if os.path.exists(TENCENT_MEETING_DIR) else DOWNLOADS_DIR
    elif req.preset == "docs":
        target = DOCS_DIR

    if not target or not os.path.exists(target):
        raise HTTPException(status_code=404, detail="目标路径不存在")

    if os.path.isdir(target):
        subprocess.Popen(["open", target])
    else:
        subprocess.Popen(["open", "-R", target])
    return {"ok": True, "path": target}


@app.get("/api/media/probe")
def api_probe(path: str = Query(...)):
    if not os.path.exists(path):
        raise HTTPException(status_code=404, detail="文件不存在")
    try:
        info = probe_media(path)
        cached_2 = asr_engine.get_cached(path, CACHE_DIR, num_speakers=2)
        if cached_2 is not None:
            info["has_cached_analysis"] = True
            info["cached_analysis"] = cached_2
            info["auto_matched"] = False
        else:
            # Auto-match Tencent Meeting .md transcript with matching filename!
            matched_path = find_matching_transcript(path)
            if matched_path:
                try:
                    parsed = parse_transcript_file(matched_path, video_duration=info.get("duration"))
                    parsed["video_path"] = path
                    parsed["auto_matched"] = True
                    asr_engine.save_cached(path, CACHE_DIR, 2, parsed)
                    info["has_cached_analysis"] = True
                    info["cached_analysis"] = parsed
                    info["auto_matched"] = True
                except Exception:
                    info["has_cached_analysis"] = False
            else:
                info["has_cached_analysis"] = False
        return info
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"解析媒体文件失败：{e}")


@app.get("/api/media/waveform")
def api_waveform(path: str = Query(...), points: int = Query(800)):
    if not os.path.exists(path):
        raise HTTPException(status_code=404, detail="文件不存在")
    wf = extract_waveform(path, CACHE_DIR, num_points=max(100, min(2000, points)))
    return {"points": wf}


@app.get("/api/media/stream")
def api_stream(request: Request, path: str = Query(...)):
    if not os.path.exists(path):
        raise HTTPException(status_code=404, detail="文件不存在")

    file_size = os.path.getsize(path)
    content_type, _ = mimetypes.guess_type(path)
    if not content_type:
        content_type = "video/mp4"

    range_header = request.headers.get("range")
    if not range_header:
        return FileResponse(path, media_type=content_type)

    # Parse Range: bytes=start-end
    try:
        byte_range = range_header.replace("bytes=", "").strip()
        start_str, end_str = byte_range.split("-", 1)
        start = int(start_str) if start_str else 0
        end = int(end_str) if end_str else min(start + 4 * 1024 * 1024 - 1, file_size - 1)
        end = min(end, file_size - 1)
        if start > end or start >= file_size:
            raise HTTPException(status_code=416, detail="Range Not Satisfiable")
    except ValueError:
        return FileResponse(path, media_type=content_type)

    chunk_len = end - start + 1

    def file_iterator():
        with open(path, "rb") as f:
            f.seek(start)
            remaining = chunk_len
            while remaining > 0:
                buf = f.read(min(256 * 1024, remaining))
                if not buf:
                    break
                remaining -= len(buf)
                yield buf

    headers = {
        "Content-Range": f"bytes {start}-{end}/{file_size}",
        "Accept-Ranges": "bytes",
        "Content-Length": str(chunk_len),
    }
    return StreamingResponse(file_iterator(), status_code=206, headers=headers, media_type=content_type)


@app.post("/api/analyze/start")
def api_analyze_start(req: AnalyzeRequest):
    if not os.path.exists(req.path):
        raise HTTPException(status_code=404, detail="视频文件不存在")

    job_id = str(uuid.uuid4())[:12]
    with jobs_lock:
        jobs[job_id] = {
            "id": job_id,
            "type": "analyze",
            "status": "running",
            "progress": 2,
            "message": "任务已启动...",
            "result": None,
            "error": None,
        }

    def worker():
        try:
            def on_prog(pct: int, msg: str):
                update_job(job_id, progress=pct, message=msg)

            result = asr_engine.analyze(
                video_path=req.path,
                cache_dir=CACHE_DIR,
                num_speakers=req.num_speakers,
                start_sec=req.start_sec,
                end_sec=req.end_sec,
                force=req.force,
                progress_cb=on_prog,
            )
            update_job(job_id, status="done", progress=100, result=result)
        except Exception as e:
            update_job(job_id, status="error", error=str(e), message=f"识别失败：{e}")

    threading.Thread(target=worker, daemon=True).start()
    return {"job_id": job_id}


@app.post("/api/segments/save")
def api_segments_save(req: SaveSegmentsRequest):
    if not os.path.exists(req.path):
        raise HTTPException(status_code=404, detail="文件不存在")
    existing = asr_engine.get_cached(
        req.path, CACHE_DIR, req.num_speakers, req.range_start, req.range_end
    ) or {}
    existing.update({
        "video_path": req.path,
        "num_speakers": req.num_speakers,
        "range_start": req.range_start,
        "range_end": req.range_end,
        "speakers": req.speakers,
        "segments": req.segments,
    })
    asr_engine.save_cached(
        req.path, CACHE_DIR, req.num_speakers, existing, req.range_start, req.range_end
    )
    return {"ok": True}


@app.post("/api/export/start")
def api_export_start(req: ExportRequest):
    if not os.path.exists(req.video_path):
        raise HTTPException(status_code=404, detail="视频文件不存在")

    job_id = str(uuid.uuid4())[:12]
    with jobs_lock:
        jobs[job_id] = {
            "id": job_id,
            "type": "export",
            "status": "running",
            "progress": 5,
            "message": "准备导出...",
            "result": None,
            "error": None,
        }

    def worker():
        try:
            def on_prog(pct: int, msg: str):
                update_job(job_id, progress=pct, message=msg)

            res = export_dual_tracks(
                video_path=req.video_path,
                exports_root=EXPORT_DIR,
                start_sec=req.start_sec,
                end_sec=req.end_sec,
                segments=req.segments,
                speakers=req.speakers,
                mute_video=req.mute_video,
                audio_format=req.audio_format,
                pad_ms=req.pad_ms,
                fade_ms=req.fade_ms,
                export_subtitles=req.export_subtitles,
                progress_cb=on_prog,
            )
            update_job(job_id, status="done", progress=100, message="导出成功！", result=res)
        except Exception as e:
            update_job(job_id, status="error", error=str(e), message=f"导出失败：{e}")

    threading.Thread(target=worker, daemon=True).start()
    return {"job_id": job_id}


@app.get("/api/jobs/{job_id}")
def api_job_status(job_id: str):
    with jobs_lock:
        job = jobs.get(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="任务不存在")
    return job


# Mount frontend static assets & root page
app.mount("/static", StaticFiles(directory=FRONTEND_DIR), name="static")


@app.get("/")
def serve_index():
    return FileResponse(os.path.join(FRONTEND_DIR, "index.html"))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=18923)
    args = parser.parse_args()
    uvicorn.run(app, host=args.host, port=args.port, log_level="warning")


if __name__ == "__main__":
    main()
