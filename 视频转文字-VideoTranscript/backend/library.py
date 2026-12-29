from __future__ import annotations

import hashlib
import json
import os
import re
import shutil
import subprocess
from datetime import datetime
from pathlib import Path
from typing import Any

from .config import META_DIR, get_library_root, load_config, save_config
from .downloader import platform_label
from .segmenter import (
    build_paragraphs,
    format_mmss,
    render_pure_paragraphs,
    render_srt,
    render_timestamped_paragraphs,
)

INVALID_FS_CHARS = re.compile(r'[\\/:*?"<>|\r\n\t]+')
HEADER_MARKER_RE = re.compile(r"^---\n(.*?)\n---\n*", re.S)


class LibraryError(ValueError):
    """文稿库文件操作异常。"""


def sanitize_name(name: str, fallback: str = "未命名") -> str:
    cleaned = INVALID_FS_CHARS.sub(" ", (name or "").strip())
    cleaned = re.sub(r"\s+", " ", cleaned).strip(" .")
    if not cleaned:
        return fallback
    return cleaned[:90]


def _safe_resolve(rel_path: str, must_exist: bool = False) -> Path:
    root = get_library_root()
    cleaned = (rel_path or "").strip().strip("/")
    target = (root / cleaned).resolve() if cleaned else root
    try:
        target.relative_to(root)
    except ValueError as exc:
        raise LibraryError("路径越界，不允许访问文稿库之外的目录。") from exc
    if must_exist and not target.exists():
        raise LibraryError("目标文件或文件夹不存在。")
    return target


def _rel_str(path: Path) -> str:
    root = get_library_root()
    rel = path.resolve().relative_to(root)
    s = rel.as_posix()
    return "" if s == "." else s


def _meta_file_for_rel(rel_path: str) -> Path:
    META_DIR.mkdir(parents=True, exist_ok=True)
    digest = hashlib.sha256(rel_path.encode("utf-8")).hexdigest()[:24]
    return META_DIR / f"{digest}.json"


def _load_meta(rel_path: str) -> dict[str, Any]:
    mf = _meta_file_for_rel(rel_path)
    if mf.exists():
        try:
            data = json.loads(mf.read_text(encoding="utf-8"))
            if isinstance(data, dict):
                return data
        except Exception:
            pass
    return {}


def _save_meta(rel_path: str, meta: dict[str, Any]) -> None:
    mf = _meta_file_for_rel(rel_path)
    payload = dict(meta)
    payload["rel_path"] = rel_path
    mf.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")


def _move_meta(old_rel: str, new_rel: str) -> None:
    old_f = _meta_file_for_rel(old_rel)
    if old_f.exists():
        data = _load_meta(old_rel)
        data["rel_path"] = new_rel
        _save_meta(new_rel, data)
        if old_f != _meta_file_for_rel(new_rel):
            old_f.unlink(missing_ok=True)


def _delete_meta(rel_path: str) -> None:
    _meta_file_for_rel(rel_path).unlink(missing_ok=True)


def _parse_markdown_doc(raw_text: str) -> tuple[dict[str, str], str]:
    """拆分可选的轻量 YAML 头与纯净正文。"""
    headers: dict[str, str] = {}
    body = raw_text
    m = HEADER_MARKER_RE.match(raw_text)
    if m:
        fm_block = m.group(1)
        body = raw_text[m.end() :]
        for line in fm_block.splitlines():
            if ":" in line:
                k, v = line.split(":", 1)
                headers[k.strip()] = v.strip().strip('"').strip("'")
    return headers, body.strip()


def _compose_markdown_doc(
    title: str,
    body_text: str,
    platform: str = "",
    source_url: str = "",
    duration_sec: float = 0.0,
    created_at: str = "",
    include_header: bool = True,
) -> str:
    clean_body = (body_text or "").strip()
    if not include_header:
        return clean_body + "\n"

    ts = created_at or datetime.now().strftime("%Y-%m-%d %H:%M")
    lines = ["---"]
    lines.append(f"title: {title}")
    if platform:
        lines.append(f"platform: {platform_label(platform)}")
    if source_url:
        lines.append(f"source: {source_url}")
    if duration_sec > 0:
        lines.append(f"duration: {format_mmss(int(duration_sec * 1000))}")
    lines.append(f"created: {ts}")
    lines.append("---")
    lines.append("")
    lines.append(clean_body)
    return "\n".join(lines) + "\n"


def _get_pinned_folders() -> list[str]:
    cfg = load_config()
    raw = cfg.get("pinned_folders")
    if isinstance(raw, list):
        return [str(x).strip().strip("/") for x in raw if str(x).strip()]
    return []


def _save_pinned_folders(pinned: list[str]) -> list[str]:
    dedup: list[str] = []
    for p in pinned:
        clean = str(p).strip().strip("/")
        if clean and clean not in dedup:
            dedup.append(clean)
    save_config({"pinned_folders": dedup})
    return dedup


def toggle_pin_folder(folder_path: str) -> dict[str, Any]:
    clean = (folder_path or "").strip().strip("/")
    if not clean:
        raise LibraryError("根目录不支持置顶。")
    target = _safe_resolve(clean, must_exist=True)
    if not target.is_dir():
        raise LibraryError("目标不是文件夹。")

    rel = _rel_str(target)
    pinned = _get_pinned_folders()
    if rel in pinned:
        pinned.remove(rel)
        is_pinned = False
    else:
        pinned.insert(0, rel)
        is_pinned = True
    _save_pinned_folders(pinned)
    return {"path": rel, "pinned": is_pinned, "pinned_folders": pinned}


def build_tree(query: str = "") -> dict[str, Any]:
    """
    扫描真实文稿库目录，返回与磁盘 100% 一致的树结构（置顶文件夹排最前），以及按时间倒序的最近文稿列表。
    """
    root = get_library_root()
    q = (query or "").strip().lower()
    pinned_list = _get_pinned_folders()
    pinned_rank = {p: idx for idx, p in enumerate(pinned_list)}
    flat_files: list[dict[str, Any]] = []

    def _scan_dir(dir_path: Path) -> tuple[list[dict[str, Any]], int]:
        folders: list[dict[str, Any]] = []
        files: list[dict[str, Any]] = []
        total_files = 0

        try:
            entries = sorted(
                dir_path.iterdir(),
                key=lambda p: (not p.is_dir(), p.name.lower()),
            )
        except PermissionError:
            return [], 0

        for entry in entries:
            if entry.name.startswith("."):
                continue
            if entry.is_dir():
                children, sub_count = _scan_dir(entry)
                rel = _rel_str(entry)
                if q and sub_count == 0 and q not in entry.name.lower():
                    continue
                folders.append(
                    {
                        "type": "folder",
                        "name": entry.name,
                        "path": rel,
                        "count": sub_count,
                        "pinned": rel in pinned_rank,
                        "children": children,
                    }
                )
                total_files += sub_count
            elif entry.is_file() and entry.suffix.lower() in (".md", ".txt"):
                rel = _rel_str(entry)
                meta = _load_meta(rel)
                stat = entry.stat()
                stem = entry.stem
                raw_text = ""
                try:
                    raw_text = entry.read_text(encoding="utf-8", errors="ignore")
                except Exception:
                    pass
                headers, body = _parse_markdown_doc(raw_text)

                matched = True
                if q:
                    matched = q in stem.lower() or q in rel.lower() or q in body.lower()

                snippet = re.sub(r"\s+", " ", body).strip()[:110]
                plat = meta.get("platform", "")
                if not plat and headers.get("platform"):
                    rev_map = {"小红书": "xiaohongshu", "抖音": "douyin", "B站": "bilibili", "本地文件": "local"}
                    plat = rev_map.get(headers.get("platform", ""), "")
                dur_sec = float(meta.get("duration_sec") or 0)
                char_cnt = int(meta.get("char_count") or len(re.sub(r"\s+", "", body)))

                file_item = {
                    "type": "file",
                    "name": stem,
                    "filename": entry.name,
                    "path": rel,
                    "folder": _rel_str(dir_path),
                    "mtime": int(stat.st_mtime),
                    "_mtime_ns": stat.st_mtime_ns,
                    "_matched": matched,
                    "updated_at": datetime.fromtimestamp(stat.st_mtime).strftime("%Y-%m-%d %H:%M"),
                    "platform": plat,
                    "platform_label": platform_label(plat) if plat else headers.get("platform", ""),
                    "source_url": meta.get("source_url") or headers.get("source", ""),
                    "duration_sec": dur_sec,
                    "duration_label": format_mmss(int(dur_sec * 1000)) if dur_sec > 0 else headers.get("duration", ""),
                    "char_count": char_cnt,
                    "snippet": snippet,
                }
                files.append(file_item)

        # 置顶文件夹排最前面（按置顶顺序），未置顶按名称排序
        folders.sort(key=lambda f: (0 if f["pinned"] else 1, pinned_rank.get(f["path"], 999999), f["name"].lower()))
        files.sort(key=lambda x: (x["_mtime_ns"], x["name"]), reverse=True)
        # 为当前文件夹下的每篇文稿赋予稳定倒序序号（最早为 1，最新加入排最上且编号最大）
        file_total = len(files)
        visible_files: list[dict[str, Any]] = []
        for idx, f_item in enumerate(files):
            f_item["folder_seq"] = file_total - idx
            is_match = f_item.pop("_matched", True)
            f_item.pop("_mtime_ns", None)
            if is_match:
                visible_files.append(f_item)
                flat_files.append(f_item)
                total_files += 1
        return folders + visible_files, total_files

    children, total_files = _scan_dir(root)
    flat_files.sort(key=lambda x: x["mtime"], reverse=True)
    return {
        "root": str(root),
        "total_files": total_files,
        "folders": list_all_folders(),
        "tree": children,
        "recent_docs": flat_files[:20],
        "pinned_folders": pinned_list,
    }


def list_all_folders() -> list[dict[str, Any]]:
    """返回扁平的所有文件夹列表（置顶文件夹优先），供下拉目标选择器使用。"""
    root = get_library_root()
    pinned_list = _get_pinned_folders()
    pinned_rank = {p: idx for idx, p in enumerate(pinned_list)}

    items: list[dict[str, Any]] = []
    for dirpath, dirnames, _ in os.walk(root):
        dirnames[:] = sorted(d for d in dirnames if not d.startswith("."))
        for d in dirnames:
            full = Path(dirpath) / d
            rel = _rel_str(full)
            is_pin = rel in pinned_rank
            depth = rel.count("/")
            prefix = "📌 " if is_pin else ("  " * depth + ("└ " if depth > 0 else ""))
            items.append({"path": rel, "label": f"{prefix}{rel}", "pinned": is_pin})

    items.sort(key=lambda x: (0 if x["pinned"] else 1, pinned_rank.get(x["path"], 999999), x["path"].lower()))
    return items + [{"path": "", "label": "文稿库（根目录）", "pinned": False}]


def create_folder(parent_path: str, name: str) -> dict[str, str]:
    parent = _safe_resolve(parent_path, must_exist=True)
    if not parent.is_dir():
        raise LibraryError("父路径不是文件夹。")
    safe = sanitize_name(name, fallback="")
    if not safe:
        raise LibraryError("文件夹名称不能为空。")
    target = parent / safe
    if target.exists():
        raise LibraryError(f"文件夹「{safe}」已存在。")
    target.mkdir(parents=True, exist_ok=False)
    return {"path": _rel_str(target), "name": safe}


def rename_folder(folder_path: str, new_name: str) -> dict[str, str]:
    if not folder_path.strip():
        raise LibraryError("不能重命名根目录。")
    src = _safe_resolve(folder_path, must_exist=True)
    if not src.is_dir():
        raise LibraryError("目标不是文件夹。")
    safe = sanitize_name(new_name, fallback="")
    if not safe:
        raise LibraryError("新文件夹名称不能为空。")
    dst = src.parent / safe
    if dst == src:
        return {"path": _rel_str(src), "name": safe}
    if dst.exists():
        raise LibraryError(f"同级目录下已存在「{safe}」。")

    # 收集该目录下所有文件旧路径，移动后迁移 meta
    old_prefix = _rel_str(src)
    old_files = [_rel_str(p) for p in src.rglob("*") if p.is_file() and p.suffix.lower() in (".md", ".txt")]
    src.rename(dst)
    new_prefix = _rel_str(dst)
    for old_rel in old_files:
        suffix = old_rel[len(old_prefix) :]
        _move_meta(old_rel, new_prefix + suffix)

    # 同步更新置顶列表中的路径
    pinned = _get_pinned_folders()
    updated_pinned: list[str] = []
    changed = False
    for p in pinned:
        if p == old_prefix:
            updated_pinned.append(new_prefix)
            changed = True
        elif p.startswith(old_prefix + "/"):
            updated_pinned.append(new_prefix + p[len(old_prefix) :])
            changed = True
        else:
            updated_pinned.append(p)
    if changed:
        _save_pinned_folders(updated_pinned)

    return {"path": new_prefix, "name": safe}


def delete_folder(folder_path: str) -> dict[str, Any]:
    if not folder_path.strip():
        raise LibraryError("不能删除文稿库根目录。")
    target = _safe_resolve(folder_path, must_exist=True)
    if not target.is_dir():
        raise LibraryError("目标不是文件夹。")

    for p in target.rglob("*"):
        if p.is_file() and p.suffix.lower() in (".md", ".txt"):
            _delete_meta(_rel_str(p))

    shutil.rmtree(target)
    clean_prefix = folder_path.strip().strip("/")
    pinned = _get_pinned_folders()
    next_pinned = [p for p in pinned if p != clean_prefix and not p.startswith(clean_prefix + "/")]
    if len(next_pinned) != len(pinned):
        _save_pinned_folders(next_pinned)
    return {"deleted": folder_path}


def _unique_file_path(folder: Path, base_title: str, ext: str = ".md") -> Path:
    safe = sanitize_name(base_title, fallback="未命名文稿")
    cand = folder / f"{safe}{ext}"
    idx = 2
    while cand.exists():
        cand = folder / f"{safe} ({idx}){ext}"
        idx += 1
    return cand


def save_new_transcript(
    folder_path: str,
    title: str,
    utterances: list[dict[str, Any]],
    full_text: str,
    platform: str,
    source_url: str,
    duration_sec: float,
    cfg: dict[str, Any] | None = None,
) -> dict[str, Any]:
    cfg = cfg or load_config()
    folder = _safe_resolve(folder_path, must_exist=False)
    folder.mkdir(parents=True, exist_ok=True)

    paragraphs = build_paragraphs(
        utterances=utterances,
        full_text=full_text,
        pause_threshold_ms=int(cfg.get("pause_threshold_ms", 1200)),
        target_para_chars=int(cfg.get("target_para_chars", 180)),
        max_para_chars=int(cfg.get("max_para_chars", 280)),
    )
    pure_text = render_pure_paragraphs(paragraphs) if paragraphs else (full_text or "").strip()

    file_path = _unique_file_path(folder, title, ".md")
    rel = _rel_str(file_path)
    created_at = datetime.now().strftime("%Y-%m-%d %H:%M")

    md_content = _compose_markdown_doc(
        title=file_path.stem,
        body_text=pure_text,
        platform=platform,
        source_url=source_url,
        duration_sec=duration_sec,
        created_at=created_at,
        include_header=bool(cfg.get("save_metadata_header", True)),
    )
    file_path.write_text(md_content, encoding="utf-8")

    meta = {
        "title": file_path.stem,
        "platform": platform,
        "source_url": source_url,
        "duration_sec": duration_sec,
        "created_at": created_at,
        "char_count": len(re.sub(r"\s+", "", pure_text)),
        "utterances": utterances,
        "paragraphs": paragraphs,
        "raw_text": full_text,
    }
    _save_meta(rel, meta)
    return read_document(rel)


def read_document(rel_path: str) -> dict[str, Any]:
    target = _safe_resolve(rel_path, must_exist=True)
    if not target.is_file():
        raise LibraryError("目标不是文稿文件。")

    raw = target.read_text(encoding="utf-8", errors="replace")
    headers, body = _parse_markdown_doc(raw)
    meta = _load_meta(rel_path)
    paragraphs = meta.get("paragraphs") or []
    utterances = meta.get("utterances") or []
    stat = target.stat()

    platform = meta.get("platform") or ""
    source_url = meta.get("source_url") or headers.get("source", "")
    duration_sec = float(meta.get("duration_sec") or 0)

    timestamped_text = render_timestamped_paragraphs(paragraphs) if paragraphs else ""
    srt_text = render_srt(utterances, paragraphs) if (utterances or paragraphs) else ""

    return {
        "path": _rel_str(target),
        "folder": _rel_str(target.parent),
        "name": target.stem,
        "filename": target.name,
        "abs_path": str(target),
        "content": body,
        "timestamped_content": timestamped_text,
        "srt_content": srt_text,
        "has_timestamps": bool(paragraphs and any(p.get("start_ms", 0) > 0 or p.get("end_ms", 0) > 0 for p in paragraphs)),
        "platform": platform,
        "platform_label": platform_label(platform) if platform else headers.get("platform", ""),
        "source_url": source_url,
        "duration_sec": duration_sec,
        "duration_label": format_mmss(int(duration_sec * 1000)) if duration_sec > 0 else headers.get("duration", ""),
        "created_at": meta.get("created_at") or headers.get("created", ""),
        "updated_at": datetime.fromtimestamp(stat.st_mtime).strftime("%Y-%m-%d %H:%M"),
        "char_count": len(re.sub(r"\s+", "", body)),
    }


def update_document(rel_path: str, content: str, new_title: str | None = None) -> dict[str, Any]:
    target = _safe_resolve(rel_path, must_exist=True)
    if not target.is_file():
        raise LibraryError("目标不是文稿文件。")

    old_rel = _rel_str(target)
    raw = target.read_text(encoding="utf-8", errors="replace")
    headers, _ = _parse_markdown_doc(raw)
    meta = _load_meta(old_rel)
    cfg = load_config()

    # 若用户改了标题，先重命名文件
    final_target = target
    if new_title is not None:
        safe = sanitize_name(new_title, fallback=target.stem)
        if safe != target.stem:
            cand = target.parent / f"{safe}{target.suffix}"
            if cand.exists() and cand != target:
                raise LibraryError(f"当前文件夹下已存在同名文稿「{safe}」。")
            target.rename(cand)
            final_target = cand
            _move_meta(old_rel, _rel_str(final_target))

    final_rel = _rel_str(final_target)
    has_fm = bool(HEADER_MARKER_RE.match(raw)) or bool(cfg.get("save_metadata_header", True))
    md_text = _compose_markdown_doc(
        title=final_target.stem,
        body_text=content,
        platform=meta.get("platform", ""),
        source_url=meta.get("source_url") or headers.get("source", ""),
        duration_sec=float(meta.get("duration_sec") or 0),
        created_at=meta.get("created_at") or headers.get("created", ""),
        include_header=has_fm,
    )
    final_target.write_text(md_text, encoding="utf-8")

    meta["title"] = final_target.stem
    meta["char_count"] = len(re.sub(r"\s+", "", content))
    _save_meta(final_rel, meta)
    return read_document(final_rel)


def resegment_document(
    rel_path: str,
    pause_threshold_ms: int,
    target_para_chars: int,
    max_para_chars: int,
) -> dict[str, Any]:
    target = _safe_resolve(rel_path, must_exist=True)
    rel = _rel_str(target)
    meta = _load_meta(rel)
    utterances = meta.get("utterances") or []
    raw_text = meta.get("raw_text") or ""
    if not utterances and not raw_text:
        doc = read_document(rel)
        raw_text = doc["content"]

    paragraphs = build_paragraphs(
        utterances=utterances,
        full_text=raw_text,
        pause_threshold_ms=pause_threshold_ms,
        target_para_chars=target_para_chars,
        max_para_chars=max_para_chars,
    )
    pure_text = render_pure_paragraphs(paragraphs)
    meta["paragraphs"] = paragraphs
    _save_meta(rel, meta)
    return update_document(rel, pure_text)


def move_document(rel_path: str, target_folder: str) -> dict[str, Any]:
    src = _safe_resolve(rel_path, must_exist=True)
    if not src.is_file():
        raise LibraryError("只能移动文稿文件。")
    dst_dir = _safe_resolve(target_folder, must_exist=True)
    if not dst_dir.is_dir():
        raise LibraryError("目标路径不是文件夹。")

    old_rel = _rel_str(src)
    dst = dst_dir / src.name
    if dst.resolve() == src.resolve():
        return read_document(old_rel)
    if dst.exists():
        dst = _unique_file_path(dst_dir, src.stem, src.suffix)

    shutil.move(str(src), str(dst))
    new_rel = _rel_str(dst)
    _move_meta(old_rel, new_rel)
    return read_document(new_rel)


def delete_document(rel_path: str) -> dict[str, Any]:
    target = _safe_resolve(rel_path, must_exist=True)
    if not target.is_file():
        raise LibraryError("目标不是文稿文件。")
    rel = _rel_str(target)
    target.unlink()
    _delete_meta(rel)
    return {"deleted": rel}


def organize_root_by_platform() -> dict[str, Any]:
    """将文稿库根目录下的文稿按来源平台自动归类到 小红书 / 抖音 / B站 / 未分类 文件夹。"""
    root = get_library_root()
    platform_folder_map = {
        "xiaohongshu": "小红书",
        "douyin": "抖音",
        "bilibili": "B站",
        "local": "未分类",
        "other": "未分类",
    }
    label_folder_map = {
        "小红书": "小红书",
        "抖音": "抖音",
        "B站": "B站",
    }
    moved_items: list[dict[str, str]] = []
    for entry in sorted(root.iterdir()):
        if not entry.is_file() or entry.name.startswith(".") or entry.suffix.lower() not in (".md", ".txt"):
            continue
        rel = _rel_str(entry)
        meta = _load_meta(rel)
        plat = str(meta.get("platform") or "").strip()
        target_folder = platform_folder_map.get(plat, "")
        if not target_folder:
            try:
                headers, _ = _parse_markdown_doc(entry.read_text(encoding="utf-8", errors="ignore"))
                target_folder = label_folder_map.get(headers.get("platform", ""), "未分类")
            except Exception:
                target_folder = "未分类"
        (root / target_folder).mkdir(parents=True, exist_ok=True)
        moved_doc = move_document(rel, target_folder)
        moved_items.append({"from": rel, "to": moved_doc["path"], "folder": target_folder})
    return {"moved_count": len(moved_items), "items": moved_items}


def reveal_in_finder(rel_path: str = "") -> dict[str, Any]:
    target = _safe_resolve(rel_path, must_exist=True)
    if target.is_dir():
        subprocess.Popen(["open", str(target)])
    else:
        subprocess.Popen(["open", "-R", str(target)])
    return {"ok": True, "abs_path": str(target)}
