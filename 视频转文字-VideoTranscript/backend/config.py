from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any

PROJECT_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_LIBRARY_ROOT = PROJECT_ROOT / "文稿库"
META_DIR = PROJECT_ROOT / ".meta"
TMP_DIR = PROJECT_ROOT / ".tmp"
CONFIG_PATH = PROJECT_ROOT / "config.json"

DEFAULT_CONFIG: dict[str, Any] = {
    "auth_mode": "app_token",  # "app_token" 或 "api_key"
    "app_id": "",
    "access_token": "",
    "api_key": "",
    "resource_id": "volc.seedasr.sauc.duration",
    "ws_url": "wss://openspeech.bytedance.com/api/v3/sauc/bigmodel_nostream",
    "enable_itn": True,
    "enable_punc": True,
    "enable_ddc": False,
    "browser_cookies": "chrome",  # chrome | safari | edge | firefox | none
    "douyin_cookie": "",
    "xiaohongshu_cookie": "",
    "bilibili_cookie": "",
    "library_root": str(DEFAULT_LIBRARY_ROOT),
    "pause_threshold_ms": 1200,
    "target_para_chars": 180,
    "max_para_chars": 280,
    "save_metadata_header": True,
    "auto_platform_folder": True,
    "pinned_folders": [],
}


def ensure_runtime_dirs(library_root: Path | None = None) -> None:
    META_DIR.mkdir(parents=True, exist_ok=True)
    TMP_DIR.mkdir(parents=True, exist_ok=True)
    root = library_root or get_library_root()
    root.mkdir(parents=True, exist_ok=True)


def load_config() -> dict[str, Any]:
    cfg = dict(DEFAULT_CONFIG)
    if CONFIG_PATH.exists():
        try:
            raw = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
            if isinstance(raw, dict):
                cfg.update(raw)
        except Exception:
            pass
    return cfg


def save_config(updates: dict[str, Any]) -> dict[str, Any]:
    cfg = load_config()
    for k, v in updates.items():
        if k in DEFAULT_CONFIG:
            cfg[k] = v

    # 校验并确保 library_root 存在
    lib_root = Path(str(cfg.get("library_root") or DEFAULT_LIBRARY_ROOT)).expanduser().resolve()
    lib_root.mkdir(parents=True, exist_ok=True)
    cfg["library_root"] = str(lib_root)

    CONFIG_PATH.write_text(json.dumps(cfg, ensure_ascii=False, indent=2), encoding="utf-8")
    try:
        os.chmod(CONFIG_PATH, 0o600)
    except Exception:
        pass
    return cfg


def get_library_root() -> Path:
    cfg = load_config()
    raw = str(cfg.get("library_root") or DEFAULT_LIBRARY_ROOT)
    root = Path(raw).expanduser().resolve()
    root.mkdir(parents=True, exist_ok=True)
    return root


def mask_secret(value: str) -> str:
    val = (value or "").strip()
    if not val:
        return ""
    if len(val) <= 8:
        return "*" * len(val)
    return f"{val[:4]}{'*' * (len(val) - 8)}{val[-4:]}"


def get_public_config() -> dict[str, Any]:
    cfg = load_config()
    has_creds = (
        bool(cfg.get("app_id", "").strip() and cfg.get("access_token", "").strip())
        if cfg.get("auth_mode") == "app_token"
        else bool(cfg.get("api_key", "").strip())
    )
    out = dict(cfg)
    out["has_credentials"] = has_creds
    out["app_id_masked"] = mask_secret(cfg.get("app_id", ""))
    out["access_token_masked"] = mask_secret(cfg.get("access_token", ""))
    out["api_key_masked"] = mask_secret(cfg.get("api_key", ""))
    return out
