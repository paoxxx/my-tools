from __future__ import annotations

import asyncio
import json
import os
import shutil
import signal
import tempfile
import uuid
from datetime import datetime
from pathlib import Path
from typing import Any

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse, PlainTextResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from .config import (
    META_DIR,
    PROJECT_ROOT,
    TMP_DIR,
    ensure_runtime_dirs,
    get_public_config,
    load_config,
    save_config,
)
from .doubao_asr import DoubaoASRError, test_connection, transcribe_audio_file
from .downloader import (
    DownloadError,
    convert_for_doubao_asr,
    detect_platform,
    extract_urls,
    fetch_audio_from_url,
    platform_label,
    sync_browser_cookies_to_cache,
    test_browser_cookies,
)
from .library import (
    LibraryError,
    build_tree,
    create_folder,
    delete_document,
    delete_folder,
    move_document,
    organize_root_by_platform,
    read_document,
    rename_folder,
    resegment_document,
    reveal_in_finder,
    save_new_transcript,
    toggle_pin_folder,
    update_document,
)

ensure_runtime_dirs()

app = FastAPI(title="音视频语音转文字工作台", version="1.0.0")


@app.middleware("http")
async def _disable_static_cache(request, call_next):
    response = await call_next(request)
    if request.url.path == "/" or request.url.path.startswith("/static/"):
        response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, max-age=0"
        response.headers["Pragma"] = "no-cache"
    return response

FRONTEND_DIR = PROJECT_ROOT / "frontend"
if FRONTEND_DIR.exists():
    app.mount("/static", StaticFiles(directory=str(FRONTEND_DIR)), name="static")

# 持久化提取任务记录 + 高效 3 路并发流水线 + 运行时隔离更新检测
TASKS_FILE = META_DIR / "tasks_history.json"
TASKS: dict[str, dict[str, Any]] = {}
RUNNING_FUTURES: dict[str, asyncio.Task[Any]] = {}
DOWNLOAD_SEM = asyncio.Semaphore(3)
ASR_SEM = asyncio.Semaphore(3)


def _snapshot_backend_mtimes() -> dict[str, float]:
    backend_dir = PROJECT_ROOT / "backend"
    snap: dict[str, float] = {}
    for p in backend_dir.glob("*.py"):
        try:
            snap[p.name] = p.stat().st_mtime
        except Exception:
            pass
    return snap


BOOT_MTIMES = _snapshot_backend_mtimes()


def is_backend_update_pending() -> bool:
    return _snapshot_backend_mtimes() != BOOT_MTIMES


def count_running_tasks() -> int:
    return sum(1 for t in TASKS.values() if t.get("status") == "running")


def _save_tasks_history() -> None:
    try:
        META_DIR.mkdir(parents=True, exist_ok=True)
        items = list(TASKS.values())[-50:]
        TASKS_FILE.write_text(json.dumps(items, ensure_ascii=False, indent=2), encoding="utf-8")
    except Exception:
        pass


def _load_tasks_history() -> None:
    if not TASKS_FILE.exists():
        return
    try:
        raw = json.loads(TASKS_FILE.read_text(encoding="utf-8"))
        if isinstance(raw, list):
            for item in raw[-50:]:
                if isinstance(item, dict) and item.get("id"):
                    if item.get("status") == "running":
                        item["status"] = "failed"
                        item["stage"] = "提取中断"
                        item["error"] = "上次任务因服务重启中断，请点击「重试」继续。"
                    TASKS[item["id"]] = item
    except Exception:
        pass


_load_tasks_history()


@app.on_event("startup")
async def _on_startup() -> None:
    cfg = load_config()
    browser = str(cfg.get("browser_cookies") or "chrome").strip().lower()
    if browser and browser != "none":
        asyncio.create_task(asyncio.to_thread(sync_browser_cookies_to_cache, browser, False))


class ExtractRequest(BaseModel):
    input_text: str
    folder_path: str = ""


class FolderCreateReq(BaseModel):
    parent_path: str = ""
    name: str


class FolderRenameReq(BaseModel):
    path: str
    new_name: str


class FolderDeleteReq(BaseModel):
    path: str


class FolderPinReq(BaseModel):
    path: str


class DocUpdateReq(BaseModel):
    path: str
    content: str
    new_title: str | None = None


class DocMoveReq(BaseModel):
    path: str
    target_folder: str = ""


class DocDeleteReq(BaseModel):
    path: str


class DocsBatchReq(BaseModel):
    paths: list[str]


class DocResegmentReq(BaseModel):
    path: str
    pause_threshold_ms: int = 1200
    target_para_chars: int = 180
    max_para_chars: int = 280


class RevealReq(BaseModel):
    path: str = ""


class SettingsUpdateReq(BaseModel):
    auth_mode: str | None = None
    app_id: str | None = None
    access_token: str | None = None
    api_key: str | None = None
    resource_id: str | None = None
    ws_url: str | None = None
    enable_itn: bool | None = None
    enable_punc: bool | None = None
    enable_ddc: bool | None = None
    browser_cookies: str | None = None
    douyin_cookie: str | None = None
    xiaohongshu_cookie: str | None = None
    bilibili_cookie: str | None = None
    library_root: str | None = None
    pause_threshold_ms: int | None = None
    target_para_chars: int | None = None
    max_para_chars: int | None = None
    save_metadata_header: bool | None = None
    auto_platform_folder: bool | None = None


def _resolve_target_folder(requested_folder: str, platform: str, cfg: dict[str, Any]) -> str:
    req = (requested_folder or "").strip()
    if req == "__root__":
        return ""
    if req and req != "__auto__":
        return req
    if req == "__auto__" or cfg.get("auto_platform_folder", True):
        mapping = {
            "xiaohongshu": "小红书",
            "douyin": "抖音",
            "bilibili": "B站",
            "local": "未分类",
        }
        return mapping.get(platform, "未分类")
    return ""


async def _run_url_task(task_id: str, url: str, requested_folder: str) -> None:
    task = TASKS[task_id]
    cfg = load_config()
    work_dir: Path | None = None

    def set_stage(stage: str, pct: float | None = None) -> None:
        if task.get("status") != "running":
            return
        task["stage"] = stage
        if pct is not None:
            task["progress"] = round(min(max(pct, 0.0), 100.0), 1)

    try:
        set_stage("排队等待下载通道...", 4)
        async with DOWNLOAD_SEM:
            set_stage("正在解析链接...", 8)

            def dl_status(msg: str) -> None:
                if "音频" in msg or "转码" in msg:
                    set_stage(msg, 32)
                elif "获取" in msg or "解析" in msg or "切换" in msg:
                    set_stage(msg, 18)

            dl_res = await fetch_audio_from_url(url, cfg, status_cb=dl_status)
            await asyncio.sleep(0.35)

        work_dir = dl_res["work_dir"]
        task["title"] = dl_res["title"]
        task["platform"] = dl_res["platform"]
        task["platform_label"] = platform_label(dl_res["platform"])
        task["duration_sec"] = dl_res["duration_sec"]
        task["channel_info"] = dl_res.get("channel_info", "")

        set_stage("排队等待豆包 2.0 极速通道...", 38)

        def on_asr_progress(asr_pct: float, partial_text: str) -> None:
            overall = 40.0 + (asr_pct / 100.0) * 52.0
            task["progress"] = round(min(overall, 92.0), 1)
            if partial_text:
                task["preview_text"] = partial_text[-400:]

        async with ASR_SEM:
            set_stage("正在调用豆包 2.0 极速识别...", 42)
            asr_res = await transcribe_audio_file(
                dl_res["audio_path"],
                cfg,
                audio_format=dl_res.get("audio_format", "ogg"),
                audio_codec=dl_res.get("audio_codec", "opus"),
                duration_sec=dl_res.get("duration_sec", 0.0),
                on_progress=on_asr_progress,
            )

        set_stage("正在进行纯净智能分段并保存...", 95)
        target_folder = _resolve_target_folder(requested_folder, dl_res["platform"], cfg)
        doc = save_new_transcript(
            folder_path=target_folder,
            title=dl_res["title"],
            utterances=asr_res.get("utterances") or [],
            full_text=asr_res.get("text") or "",
            platform=dl_res["platform"],
            source_url=dl_res["final_url"],
            duration_sec=dl_res["duration_sec"],
            cfg=cfg,
        )

        task["status"] = "completed"
        task["stage"] = "提取完成"
        task["progress"] = 100.0
        task["error"] = ""
        task["doc_path"] = doc["path"]
        task["doc_folder"] = doc["folder"]
        task["title"] = doc["name"]
        task["finished_at"] = datetime.now().strftime("%H:%M:%S")
        _save_tasks_history()
    except asyncio.CancelledError:
        task["status"] = "cancelled"
        task["stage"] = "已取消"
        task["error"] = ""
        _save_tasks_history()
        raise
    except (DownloadError, DoubaoASRError, LibraryError) as exc:
        task["status"] = "failed"
        task["stage"] = "提取失败"
        task["error"] = str(exc)
        _save_tasks_history()
    except Exception as exc:
        task["status"] = "failed"
        task["stage"] = "提取失败"
        task["error"] = f"发生未预期错误: {exc}"
        _save_tasks_history()
    finally:
        RUNNING_FUTURES.pop(task_id, None)
        if work_dir and work_dir.exists():
            shutil.rmtree(work_dir, ignore_errors=True)


async def _run_local_file_task(
    task_id: str,
    temp_media_path: Path,
    work_dir: Path,
    title: str,
    requested_folder: str,
) -> None:
    task = TASKS[task_id]
    cfg = load_config()
    try:
        task["stage"] = "正在提取高压缩音频流..."
        task["progress"] = 25.0
        audio_path, audio_format, audio_codec, duration_sec = await convert_for_doubao_asr(temp_media_path, work_dir)
        task["duration_sec"] = duration_sec

        task["stage"] = "排队等待豆包 2.0 极速通道..."
        task["progress"] = 38.0

        def on_asr_progress(asr_pct: float, partial_text: str) -> None:
            task["progress"] = round(min(40.0 + (asr_pct / 100.0) * 52.0, 92.0), 1)
            if partial_text:
                task["preview_text"] = partial_text[-400:]

        async with ASR_SEM:
            task["stage"] = "正在调用豆包 2.0 极速识别..."
            task["progress"] = 42.0
            asr_res = await transcribe_audio_file(
                audio_path,
                cfg,
                audio_format=audio_format,
                audio_codec=audio_codec,
                duration_sec=duration_sec,
                on_progress=on_asr_progress,
            )

        task["stage"] = "正在智能分段并保存..."
        task["progress"] = 95.0
        target_folder = _resolve_target_folder(requested_folder, "local", cfg)
        doc = save_new_transcript(
            folder_path=target_folder,
            title=title,
            utterances=asr_res.get("utterances") or [],
            full_text=asr_res.get("text") or "",
            platform="local",
            source_url="",
            duration_sec=duration_sec,
            cfg=cfg,
        )
        task["status"] = "completed"
        task["stage"] = "提取完成"
        task["progress"] = 100.0
        task["doc_path"] = doc["path"]
        task["doc_folder"] = doc["folder"]
        task["title"] = doc["name"]
        task["finished_at"] = datetime.now().strftime("%H:%M:%S")
        _save_tasks_history()
    except asyncio.CancelledError:
        task["status"] = "cancelled"
        task["stage"] = "已取消"
        task["error"] = ""
        _save_tasks_history()
        raise
    except (DownloadError, DoubaoASRError, LibraryError) as exc:
        task["status"] = "failed"
        task["stage"] = "提取失败"
        task["error"] = str(exc)
        _save_tasks_history()
    except Exception as exc:
        task["status"] = "failed"
        task["stage"] = "提取失败"
        task["error"] = f"本地文件处理失败: {exc}"
        _save_tasks_history()
    finally:
        RUNNING_FUTURES.pop(task_id, None)
        if work_dir.exists():
            shutil.rmtree(work_dir, ignore_errors=True)


@app.get("/")
async def index():
    index_file = FRONTEND_DIR / "index.html"
    if not index_file.exists():
        raise HTTPException(status_code=404, detail="前端页面尚未生成")
    return FileResponse(str(index_file))


@app.get("/api/health")
async def health():
    return {
        "ok": True,
        "service": "VideoTranscript",
        "update_pending": is_backend_update_pending(),
        "running_count": count_running_tasks(),
    }


@app.post("/api/restart")
async def restart_server_safely():
    """运行时隔离安全更新：仅当没有正在运行的转录任务时才允许原地平滑重启加载最新后端代码。"""
    running = count_running_tasks()
    if running > 0:
        raise HTTPException(
            status_code=409,
            detail=f"当前还有 {running} 个转录任务正在运行，为避免打断转录，请等待全部完成或取消后再应用更新。",
        )

    def _spawn_and_exit() -> None:
        import subprocess

        uvicorn_bin = str(PROJECT_ROOT / ".venv" / "bin" / "uvicorn")
        log_path = str(PROJECT_ROOT / "logs" / "server.log")
        cmd = (
            f'sleep 0.7; export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$PATH"; '
            f'cd "{PROJECT_ROOT}" && nohup "{uvicorn_bin}" backend.main:app '
            f'--host 127.0.0.1 --port 18765 >> "{log_path}" 2>&1 < /dev/null &'
        )
        subprocess.Popen(["/bin/zsh", "-c", cmd], start_new_session=True)
        os.kill(os.getpid(), signal.SIGTERM)

    loop = asyncio.get_running_loop()
    loop.call_later(0.3, _spawn_and_exit)
    return {"ok": True, "message": "后台服务正在安全重启加载新版本，约 2 秒后可自行按 Cmd+R 刷新页面。"}


@app.post("/api/shutdown")
async def shutdown_server():
    """允许用户通过界面安全关闭本地后台服务。"""
    loop = asyncio.get_running_loop()
    loop.call_later(0.4, lambda: os.kill(os.getpid(), signal.SIGTERM))
    return {"ok": True, "message": "本地服务正在安全关闭..."}


# ---------- 设置接口 ----------


@app.get("/api/settings")
async def api_get_settings():
    return get_public_config()


@app.post("/api/settings")
async def api_save_settings(req: SettingsUpdateReq):
    updates = {k: v for k, v in req.model_dump().items() if v is not None}
    save_config(updates)
    return get_public_config()


@app.post("/api/settings/test")
async def api_test_settings(req: SettingsUpdateReq | None = None):
    cfg = load_config()
    if req is not None:
        for k, v in req.model_dump().items():
            if v is not None:
                cfg[k] = v
    try:
        return await test_connection(cfg)
    except DoubaoASRError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


class CookieTestReq(BaseModel):
    browser: str = "chrome"


@app.post("/api/settings/test-cookies")
async def api_test_cookies(req: CookieTestReq):
    return await asyncio.to_thread(test_browser_cookies, req.browser)


@app.post("/api/library/organize-by-platform")
async def api_organize_by_platform():
    return organize_root_by_platform()


# ---------- 提取任务接口 ----------


@app.post("/api/extract")
async def api_extract(req: ExtractRequest):
    urls = extract_urls(req.input_text)
    if not urls:
        raise HTTPException(status_code=400, detail="未在输入中找到有效链接，请粘贴小红书、抖音或 B站分享内容/网址。")

    created_tasks: list[dict[str, Any]] = []
    for url in urls:
        task_id = uuid.uuid4().hex[:12]
        plat = detect_platform(url)
        task_obj = {
            "id": task_id,
            "url": url,
            "title": f"正在解析 {platform_label(plat)} 链接...",
            "platform": plat,
            "platform_label": platform_label(plat),
            "folder_path": req.folder_path,
            "status": "running",
            "stage": "排队中...",
            "progress": 2.0,
            "preview_text": "",
            "error": "",
            "doc_path": "",
            "duration_sec": 0,
            "created_at": datetime.now().strftime("%H:%M:%S"),
        }
        TASKS[task_id] = task_obj
        _save_tasks_history()
        RUNNING_FUTURES[task_id] = asyncio.create_task(_run_url_task(task_id, url, req.folder_path))
        created_tasks.append(task_obj)

    return {"tasks": created_tasks}


@app.post("/api/tasks/{task_id}/cancel")
async def api_cancel_task(task_id: str):
    """中断或取消正在转录/排队的任务，立刻释放下载和识别并发槽位。"""
    task = TASKS.get(task_id)
    if not task:
        raise HTTPException(status_code=404, detail="未找到该任务记录。")
    fut = RUNNING_FUTURES.get(task_id)
    if fut and not fut.done():
        fut.cancel()
    task["status"] = "cancelled"
    task["stage"] = "已取消"
    task["error"] = ""
    _save_tasks_history()
    return {"ok": True, "task": task}


@app.delete("/api/tasks/{task_id}")
async def api_dismiss_task(task_id: str):
    """忽略/移除单条任务记录（如忽略失败或已取消的记录）。"""
    task = TASKS.get(task_id)
    if not task:
        return {"ok": True}
    if task.get("status") == "running":
        fut = RUNNING_FUTURES.get(task_id)
        if fut and not fut.done():
            fut.cancel()
    TASKS.pop(task_id, None)
    RUNNING_FUTURES.pop(task_id, None)
    _save_tasks_history()
    return {"ok": True}


@app.post("/api/tasks/{task_id}/retry")
async def api_retry_task(task_id: str):
    task = TASKS.get(task_id)
    if not task:
        raise HTTPException(status_code=404, detail="未找到该任务记录。")
    if task.get("status") == "running":
        return {"task": task}
    url = str(task.get("url") or "").strip()
    if not url:
        raise HTTPException(status_code=400, detail="本地上传文件不支持直接重试，请重新拖入该文件。")

    task["status"] = "running"
    task["stage"] = "重新排队中..."
    task["progress"] = 3.0
    task["error"] = ""
    task["preview_text"] = ""
    task["created_at"] = datetime.now().strftime("%H:%M:%S")
    _save_tasks_history()
    RUNNING_FUTURES[task_id] = asyncio.create_task(
        _run_url_task(task_id, url, str(task.get("folder_path") or "__auto__"))
    )
    return {"task": task}


@app.post("/api/tasks/retry-failed")
async def api_retry_all_failed():
    retried: list[dict[str, Any]] = []
    for tid, task in list(TASKS.items()):
        if task.get("status") == "failed" and str(task.get("url") or "").strip():
            task["status"] = "running"
            task["stage"] = "重新排队中..."
            task["progress"] = 3.0
            task["error"] = ""
            task["preview_text"] = ""
            task["created_at"] = datetime.now().strftime("%H:%M:%S")
            RUNNING_FUTURES[tid] = asyncio.create_task(
                _run_url_task(tid, task["url"], str(task.get("folder_path") or "__auto__"))
            )
            retried.append(task)
    _save_tasks_history()
    return {"count": len(retried), "tasks": retried}


@app.post("/api/extract/upload")
async def api_extract_upload(
    file: UploadFile = File(...),
    folder_path: str = Form(""),
):
    if not file.filename:
        raise HTTPException(status_code=400, detail="请选择音视频文件。")

    work_dir = Path(tempfile.mkdtemp(prefix="vt_up_", dir=str(TMP_DIR)))
    ext = Path(file.filename).suffix or ".mp4"
    temp_path = work_dir / f"upload{ext}"
    with temp_path.open("wb") as f:
        while True:
            chunk = await file.read(1024 * 512)
            if not chunk:
                break
            f.write(chunk)

    title = Path(file.filename).stem
    task_id = uuid.uuid4().hex[:12]
    task_obj = {
        "id": task_id,
        "url": "",
        "title": title,
        "platform": "local",
        "platform_label": "本地文件",
        "folder_path": folder_path,
        "status": "running",
        "stage": "已接收文件，准备转码...",
        "progress": 10.0,
        "preview_text": "",
        "error": "",
        "doc_path": "",
        "duration_sec": 0,
        "created_at": datetime.now().strftime("%H:%M:%S"),
    }
    TASKS[task_id] = task_obj
    _save_tasks_history()
    RUNNING_FUTURES[task_id] = asyncio.create_task(_run_local_file_task(task_id, temp_path, work_dir, title, folder_path))
    return {"task": task_obj}


@app.get("/api/tasks")
async def api_list_tasks():
    items = list(TASKS.values())
    items.reverse()
    return {
        "tasks": items[:30],
        "update_pending": is_backend_update_pending(),
        "running_count": count_running_tasks(),
    }


@app.delete("/api/tasks/clear")
async def api_clear_finished_tasks():
    to_del = [tid for tid, t in TASKS.items() if t.get("status") in ("completed", "failed", "cancelled")]
    for tid in to_del:
        TASKS.pop(tid, None)
    _save_tasks_history()
    return {"ok": True}


# ---------- 文稿库 & 文件夹层级管理接口 ----------


@app.get("/api/library/tree")
async def api_library_tree(q: str = ""):
    return build_tree(query=q)


@app.post("/api/library/folder")
async def api_create_folder(req: FolderCreateReq):
    try:
        return create_folder(req.parent_path, req.name)
    except LibraryError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.patch("/api/library/folder")
async def api_rename_folder(req: FolderRenameReq):
    try:
        return rename_folder(req.path, req.new_name)
    except LibraryError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.delete("/api/library/folder")
async def api_delete_folder(req: FolderDeleteReq):
    try:
        return delete_folder(req.path)
    except LibraryError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/library/folder/pin")
async def api_pin_folder(req: FolderPinReq):
    try:
        return toggle_pin_folder(req.path)
    except LibraryError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/library/doc")
async def api_get_doc(path: str):
    try:
        return read_document(path)
    except LibraryError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.post("/api/library/docs/batch")
async def api_get_docs_batch(req: DocsBatchReq):
    """严格按照前端传入的勾选顺序返回多篇文稿的标题与纯净正文。"""
    docs: list[dict[str, Any]] = []
    for rel_path in req.paths:
        try:
            doc = read_document(rel_path)
            docs.append(
                {
                    "path": doc["path"],
                    "name": doc["name"],
                    "platform_label": doc.get("platform_label", ""),
                    "source_url": doc.get("source_url", ""),
                    "content": doc.get("content", ""),
                    "char_count": doc.get("char_count", 0),
                }
            )
        except LibraryError:
            continue
    return {"count": len(docs), "docs": docs}


@app.put("/api/library/doc")
async def api_update_doc(req: DocUpdateReq):
    try:
        return update_document(req.path, req.content, req.new_title)
    except LibraryError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/library/doc/move")
async def api_move_doc(req: DocMoveReq):
    try:
        return move_document(req.path, req.target_folder)
    except LibraryError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/library/doc/resegment")
async def api_resegment_doc(req: DocResegmentReq):
    try:
        return resegment_document(
            req.path,
            pause_threshold_ms=req.pause_threshold_ms,
            target_para_chars=req.target_para_chars,
            max_para_chars=req.max_para_chars,
        )
    except LibraryError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.delete("/api/library/doc")
async def api_delete_doc(req: DocDeleteReq):
    try:
        return delete_document(req.path)
    except LibraryError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/library/doc/export")
async def api_export_doc(path: str, fmt: str = "txt"):
    try:
        doc = read_document(path)
    except LibraryError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc

    fmt = fmt.lower()
    if fmt == "srt":
        text = doc["srt_content"] or doc["content"]
        ext = "srt"
    elif fmt == "md":
        text = Path(doc["abs_path"]).read_text(encoding="utf-8", errors="replace")
        ext = "md"
    else:
        text = doc["content"]
        ext = "txt"

    from urllib.parse import quote

    filename = quote(f"{doc['name']}.{ext}")
    return PlainTextResponse(
        content=text,
        headers={"Content-Disposition": f"attachment; filename*=UTF-8''{filename}"},
    )


@app.post("/api/library/reveal")
async def api_reveal(req: RevealReq):
    try:
        return reveal_in_finder(req.path)
    except LibraryError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
