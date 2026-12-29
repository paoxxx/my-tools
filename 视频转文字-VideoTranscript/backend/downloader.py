from __future__ import annotations

import asyncio
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import uuid
from pathlib import Path
from typing import Any

import httpx

from .config import META_DIR, TMP_DIR

URL_REGEX = re.compile(r"https?://[^\s<>\"'\]）)】》，。！？、；]+")

DESKTOP_UA = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
    "AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/131.0.0.0 Safari/537.36"
)
MOBILE_UA = (
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_6 like Mac OS X) "
    "AppleWebKit/605.1.15 (KHTML, like Gecko) "
    "Version/17.6 Mobile/15E148 Safari/604.1"
)

COOKIE_CACHE_TXT = META_DIR / "browser_cookies_cache.txt"
COOKIE_CACHE_META = META_DIR / "browser_cookies_meta.json"
COOKIE_CACHE_TTL_SEC = 12 * 3600  # 本地缓存 12 小时，期间零次访问钥匙串
_COOKIE_SYNC_LOCK = threading.Lock()


class DownloadError(RuntimeError):
    """视频/音频解析与下载异常。"""


def _find_bin(name: str) -> str:
    found = shutil.which(name)
    if found:
        return found
    for prefix in ("/opt/homebrew/bin", "/usr/local/bin", "/usr/bin"):
        cand = Path(prefix) / name
        if cand.exists():
            return str(cand)
    return name


def extract_urls(raw_input: str) -> list[str]:
    """从粘贴的口令或单/多行文本中提取所有有效 URL。"""
    urls: list[str] = []
    seen: set[str] = set()
    for match in URL_REGEX.findall(raw_input or ""):
        u = match.rstrip(".,;:!?，。；：！？)）]】》\"'")
        if u and u not in seen:
            seen.add(u)
            urls.append(u)
    return urls


def detect_platform(url: str) -> str:
    low = (url or "").lower()
    if any(k in low for k in ("bilibili.com", "b23.tv", "bili2233.cn")):
        return "bilibili"
    if any(k in low for k in ("douyin.com", "iesdouyin.com", "v.douyin.com")):
        return "douyin"
    if any(k in low for k in ("xiaohongshu.com", "xhslink.com", "xhscdn.com")):
        return "xiaohongshu"
    return "other"


def platform_label(platform: str) -> str:
    return {
        "bilibili": "B站",
        "douyin": "抖音",
        "xiaohongshu": "小红书",
        "local": "本地文件",
        "other": "视频链接",
    }.get(platform, "视频链接")


def _extract_douyin_id(url: str) -> str:
    m = re.search(r"/(?:video|note|slides)/(\d+)", url or "")
    if m:
        return m.group(1)
    m2 = re.search(r"modal_id=(\d+)", url or "")
    if m2:
        return m2.group(1)
    return ""


async def resolve_redirect(url: str, mobile: bool = False) -> str:
    headers = {"User-Agent": MOBILE_UA if mobile else DESKTOP_UA}
    try:
        async with httpx.AsyncClient(
            follow_redirects=True,
            timeout=15.0,
            headers=headers,
            trust_env=False,
        ) as client:
            resp = await client.get(url)
            return str(resp.url)
    except Exception:
        return url


def _is_cookie_cache_valid(browser: str) -> bool:
    if not COOKIE_CACHE_TXT.exists() or not COOKIE_CACHE_META.exists():
        return False
    try:
        meta = json.loads(COOKIE_CACHE_META.read_text(encoding="utf-8"))
        if meta.get("browser") != browser:
            return False
        age = time.time() - float(meta.get("updated_at") or 0)
        return age < COOKIE_CACHE_TTL_SEC and int(meta.get("counts", {}).get("total", 0)) > 0
    except Exception:
        return False


def sync_browser_cookies_to_cache(browser: str, force: bool = False) -> dict[str, Any]:
    """
    从指定浏览器读取三平台 Cookie 并安全缓存到 .meta/ 本地文件（0o600）。
    后续下载直接读取本地缓存文件，彻底避免反复触发 macOS 钥匙串弹窗或 SQLite 锁冲突。
    """
    b = (browser or "").strip().lower()
    if not b or b == "none":
        return {"ok": False, "message": "当前未启用自动读取浏览器登录态。"}

    with _COOKIE_SYNC_LOCK:
        if not force and _is_cookie_cache_valid(b):
            meta = json.loads(COOKIE_CACHE_META.read_text(encoding="utf-8"))
            return {
                "ok": True,
                "cached": True,
                "cookiefile": str(COOKIE_CACHE_TXT),
                "counts": meta.get("counts", {}),
                "headers": meta.get("headers", {}),
                "message": meta.get("message", f"已使用本地缓存的 {b.capitalize()} 登录态"),
            }

        META_DIR.mkdir(parents=True, exist_ok=True)
        helper_code = (
            "import json, sys\n"
            "from yt_dlp.cookies import extract_cookies_from_browser\n"
            "jar = extract_cookies_from_browser(sys.argv[1])\n"
            "out_txt = sys.argv[2]\n"
            "counts = {'douyin': 0, 'xiaohongshu': 0, 'bilibili': 0, 'total': 0}\n"
            "hdr_pairs = {'douyin': {}, 'xiaohongshu': {}, 'bilibili': {}}\n"
            "lines = ['# Netscape HTTP Cookie File']\n"
            "for c in jar:\n"
            "    counts['total'] += 1\n"
            "    dom = (getattr(c, 'domain', '') or '').lower()\n"
            "    matched_plat = None\n"
            "    if 'douyin.com' in dom or 'snssdk.com' in dom or 'bytedance.com' in dom:\n"
            "        if 'douyin.com' in dom:\n"
            "            counts['douyin'] += 1\n"
            "            matched_plat = 'douyin'\n"
            "    elif 'xiaohongshu.com' in dom or 'xhscdn.com' in dom:\n"
            "        counts['xiaohongshu'] += 1\n"
            "        matched_plat = 'xiaohongshu'\n"
            "    elif 'bilibili.com' in dom or 'bilivideo.com' in dom:\n"
            "        counts['bilibili'] += 1\n"
            "        matched_plat = 'bilibili'\n"
            "    if matched_plat is not None:\n"
            "        hdr_pairs[matched_plat][c.name] = c.value\n"
            "        inc_sub = 'TRUE' if dom.startswith('.') else 'FALSE'\n"
            "        sec = 'TRUE' if c.secure else 'FALSE'\n"
            "        exp = str(int(c.expires or 2147483647))\n"
            "        path = c.path or '/'\n"
            "        lines.append(f'{c.domain}\\t{inc_sub}\\t{path}\\t{sec}\\t{exp}\\t{c.name}\\t{c.value}')\n"
            "with open(out_txt, 'w', encoding='utf-8') as f:\n"
            "    f.write('\\n'.join(lines) + '\\n')\n"
            "headers = {k: '; '.join(f'{ck}={cv}' for ck, cv in v.items()) for k, v in hdr_pairs.items()}\n"
            "print(json.dumps({'counts': counts, 'headers': headers}, ensure_ascii=False))\n"
        )
        try:
            proc = subprocess.run(
                [sys.executable, "-c", helper_code, b, str(COOKIE_CACHE_TXT)],
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                timeout=15,
                text=True,
            )
            if proc.returncode != 0:
                err = (proc.stderr or proc.stdout or "").strip()[-200:]
                return {"ok": False, "message": f"读取 {b.capitalize()} 登录态失败：{err}"}
            data = json.loads((proc.stdout or "{}").strip().splitlines()[-1])
            counts = data.get("counts", {})
            headers = data.get("headers", {})
            if counts.get("total", 0) == 0:
                return {"ok": False, "counts": counts, "message": f"未从 {b.capitalize()} 读取到 Cookie。"}

            msg = (
                f"已固定并缓存 {b.capitalize()} 登录态（抖音 {counts['douyin']} 条 · "
                f"小红书 {counts['xiaohongshu']} 条 · B站 {counts['bilibili']} 条）"
            )
            meta = {
                "browser": b,
                "updated_at": time.time(),
                "counts": counts,
                "headers": headers,
                "message": msg,
            }
            COOKIE_CACHE_META.write_text(json.dumps(meta, ensure_ascii=False), encoding="utf-8")
            for p in (COOKIE_CACHE_TXT, COOKIE_CACHE_META):
                try:
                    os.chmod(p, 0o600)
                except Exception:
                    pass
            return {
                "ok": True,
                "cached": False,
                "cookiefile": str(COOKIE_CACHE_TXT),
                "counts": counts,
                "headers": headers,
                "message": msg,
            }
        except subprocess.TimeoutExpired:
            return {"ok": False, "message": f"读取 {b.capitalize()} Cookie 超时，请稍后重试。"}
        except Exception as exc:
            return {"ok": False, "message": f"同步 {b.capitalize()} 登录态出错：{exc}"}


def test_browser_cookies(browser: str) -> dict[str, Any]:
    """强制同步并检测本机浏览器 Cookie 缓存，返回各平台 Cookie 数量统计。"""
    return sync_browser_cookies_to_cache(browser, force=True)


def _get_cached_platform_cookie_header(platform: str, cfg: dict[str, Any]) -> str:
    """优先取手动配置 Cookie，其次取已缓存的浏览器登录态 Cookie。"""
    manual_map = {
        "douyin": str(cfg.get("douyin_cookie") or "").strip(),
        "xiaohongshu": str(cfg.get("xiaohongshu_cookie") or "").strip(),
        "bilibili": str(cfg.get("bilibili_cookie") or "").strip(),
    }
    if manual_map.get(platform):
        return manual_map[platform]

    browser = str(cfg.get("browser_cookies") or "chrome").strip().lower()
    if browser and browser != "none":
        res = sync_browser_cookies_to_cache(browser, force=False)
        if res.get("ok"):
            return str((res.get("headers") or {}).get(platform) or "")
    return ""


def _write_netscape_cookie_header_file(cookie_str: str, domain: str) -> Path | None:
    if not cookie_str.strip():
        return None
    lines = ["# Netscape HTTP Cookie File"]
    for part in cookie_str.split(";"):
        part = part.strip()
        if "=" not in part:
            continue
        k, v = part.split("=", 1)
        k = k.strip()
        v = v.strip()
        if not k:
            continue
        lines.append(f".{domain}\tTRUE\t/\tFALSE\t2147483647\t{k}\t{v}")
    if len(lines) == 1:
        return None
    cookie_file = TMP_DIR / f"cookies_{uuid.uuid4().hex[:8]}.txt"
    cookie_file.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return cookie_file


def _domain_for_platform(platform: str) -> str:
    return {
        "douyin": "douyin.com",
        "xiaohongshu": "xiaohongshu.com",
        "bilibili": "bilibili.com",
    }.get(platform, "")


async def _download_via_ytdlp(
    url: str,
    platform: str,
    work_dir: Path,
    cfg: dict[str, Any],
) -> tuple[Path, str, str]:
    """使用 yt-dlp 下载最佳音轨或视频文件（优先使用本地缓存好的浏览器 Cookie 文件，零钥匙串弹窗）。"""
    import yt_dlp

    manual_cookie_str = {
        "douyin": str(cfg.get("douyin_cookie") or "").strip(),
        "xiaohongshu": str(cfg.get("xiaohongshu_cookie") or "").strip(),
        "bilibili": str(cfg.get("bilibili_cookie") or "").strip(),
    }.get(platform, "")
    browser_cookies = str(cfg.get("browser_cookies") or "chrome").strip().lower()
    temp_cookie_file: Path | None = None

    attempts: list[tuple[str, dict[str, Any]]] = []

    base_headers = {"User-Agent": DESKTOP_UA}
    if platform == "bilibili":
        base_headers["Referer"] = "https://www.bilibili.com/"
    elif platform == "xiaohongshu":
        base_headers["Referer"] = "https://www.xiaohongshu.com/"
    elif platform == "douyin":
        base_headers["Referer"] = "https://www.douyin.com/"

    if manual_cookie_str:
        domain = _domain_for_platform(platform)
        if domain:
            temp_cookie_file = _write_netscape_cookie_header_file(manual_cookie_str, domain)
        hdr = dict(base_headers)
        hdr["Cookie"] = manual_cookie_str
        opt: dict[str, Any] = {"http_headers": hdr}
        if temp_cookie_file:
            opt["cookiefile"] = str(temp_cookie_file)
        attempts.append(("手动 Cookie", opt))

    if browser_cookies and browser_cookies != "none":
        sync_res = await asyncio.to_thread(sync_browser_cookies_to_cache, browser_cookies, False)
        if sync_res.get("ok") and sync_res.get("cookiefile"):
            browser_name = browser_cookies.capitalize()
            hdr = dict(base_headers)
            plat_hdr = (sync_res.get("headers") or {}).get(platform)
            if plat_hdr:
                hdr["Cookie"] = plat_hdr
            attempts.append(
                (
                    f"{browser_name} 登录态",
                    {"cookiefile": sync_res["cookiefile"], "http_headers": hdr},
                )
            )

    # 无 Cookie 公开尝试
    attempts.append(("公开免登录", {"http_headers": dict(base_headers)}))

    last_err = ""
    outtmpl = str(work_dir / "media.%(ext)s")

    def _run_once(extra_opts: dict[str, Any]) -> tuple[Path, str]:
        ydl_opts: dict[str, Any] = {
            "format": "bestaudio/best",
            "outtmpl": outtmpl,
            "noplaylist": True,
            "quiet": True,
            "no_warnings": True,
            "retries": 2,
            "fragment_retries": 2,
            "socket_timeout": 20,
            "ffmpeg_location": _find_bin("ffmpeg"),
        }
        ydl_opts.update(extra_opts)
        with yt_dlp.YoutubeDL(ydl_opts) as ydl:
            info = ydl.extract_info(url, download=True)
            title = ""
            if isinstance(info, dict):
                title = str(info.get("title") or info.get("fulltitle") or "").strip()
                if not title and info.get("description"):
                    title = str(info["description"]).strip().splitlines()[0][:50]

            files = [p for p in work_dir.glob("media.*") if p.is_file() and p.stat().st_size > 0]
            if not files:
                raise DownloadError("yt-dlp 未产出媒体文件")
            files.sort(key=lambda p: p.stat().st_size, reverse=True)
            return files[0], title

    try:
        for label, opt in attempts:
            for old in work_dir.glob("media.*"):
                old.unlink(missing_ok=True)
            try:
                fpath, title = await asyncio.to_thread(_run_once, opt)
                return fpath, title, label
            except Exception as exc:
                last_err = str(exc)
                continue
    finally:
        if temp_cookie_file and temp_cookie_file.exists():
            temp_cookie_file.unlink(missing_ok=True)

    raise DownloadError(last_err or "yt-dlp 下载失败")


async def _download_direct_stream(media_url: str, dest_path: Path, headers: dict[str, str]) -> Path:
    # read=18s 快速熔断慢死节点，立刻切换备用 CDN
    timeout = httpx.Timeout(connect=10.0, read=18.0, write=15.0, pool=10.0)
    last_err = ""
    for attempt in range(2):
        try:
            async with httpx.AsyncClient(follow_redirects=True, timeout=timeout, headers=headers, trust_env=False) as client:
                async with client.stream("GET", media_url) as resp:
                    resp.raise_for_status()
                    with dest_path.open("wb") as f:
                        async for chunk in resp.aiter_bytes(131072):
                            f.write(chunk)
            if dest_path.exists() and dest_path.stat().st_size >= 1024:
                return dest_path
            last_err = "下载到的视频文件过小或为空"
        except Exception as exc:
            dest_path.unlink(missing_ok=True)
            detail = str(exc).strip()
            last_err = f"{type(exc).__name__}: {detail}" if detail else type(exc).__name__
            if attempt == 0:
                await asyncio.sleep(0.5)
    raise DownloadError(last_err or "直链下载失败")


async def _fallback_xiaohongshu(url: str, work_dir: Path, cfg: dict[str, Any]) -> tuple[Path, str]:
    """小红书页面直链备用解析器（自动带上已缓存 Chrome 登录态）。"""
    cookie_str = await asyncio.to_thread(_get_cached_platform_cookie_header, "xiaohongshu", cfg)
    headers = {
        "User-Agent": DESKTOP_UA,
        "Referer": "https://www.xiaohongshu.com/",
        "Accept-Language": "zh-CN,zh;q=0.9",
    }
    if cookie_str:
        headers["Cookie"] = cookie_str

    async with httpx.AsyncClient(follow_redirects=True, timeout=20.0, headers=headers, trust_env=False) as client:
        resp = await client.get(url)
        html = resp.text

    m = re.search(r"window\.__INITIAL_STATE__\s*=\s*(\{.*?\})\s*</script>", html, re.S)
    if not m:
        raise DownloadError("未能解析小红书页面数据，请点击「重试」或稍后再试。")

    raw_json = m.group(1).replace(":undefined", ":null").replace(",undefined", ",null")
    try:
        state = json.loads(raw_json)
    except Exception as exc:
        raise DownloadError(f"解析小红书页面元信息失败: {exc}") from exc

    note_map = ((state.get("note") or {}).get("noteDetailMap") or {})
    note_obj: dict[str, Any] = {}
    for _, v in note_map.items():
        if isinstance(v, dict) and isinstance(v.get("note"), dict):
            note_obj = v["note"]
            break

    if not note_obj:
        raise DownloadError("小红书页面未返回笔记详情，请点击「重试」。")

    title = str(note_obj.get("title") or "").strip()
    if not title:
        desc = str(note_obj.get("desc") or "").strip()
        title = desc.splitlines()[0][:50] if desc else "小红书视频"

    note_type = str(note_obj.get("type") or "")
    video_info = note_obj.get("video") or {}
    stream = ((video_info.get("media") or {}).get("stream") or {})

    candidate_urls: list[str] = []
    for codec_key in ("h264", "h265", "av1"):
        arr = stream.get(codec_key) or []
        for item in arr:
            if not isinstance(item, dict):
                continue
            if item.get("masterUrl"):
                candidate_urls.append(str(item["masterUrl"]))
            for b in item.get("backupUrls") or []:
                if b:
                    candidate_urls.append(str(b))

    origin_key = ((video_info.get("consumer") or {}).get("originVideoKey") or "").strip()
    if origin_key:
        candidate_urls.append(f"https://sns-video-bd.xhscdn.com/{origin_key}")

    if not candidate_urls:
        if note_type == "normal":
            raise DownloadError("该小红书链接属于「图文笔记」，不包含视频语音，无法提取语音文字。")
        raise DownloadError("未在小红书笔记中找到可下载的视频流，请确认链接是否为视频笔记。")

    dest = work_dir / "xhs_video.mp4"
    dl_headers = {"User-Agent": DESKTOP_UA, "Referer": "https://www.xiaohongshu.com/"}
    last_err = ""
    for v_url in candidate_urls:
        try:
            await _download_direct_stream(v_url, dest, dl_headers)
            return dest, title
        except Exception as exc:
            last_err = str(exc)
    raise DownloadError(f"下载小红书视频流失败: {last_err}")


async def _fallback_douyin(url: str, work_dir: Path, cfg: dict[str, Any], aweme_id: str = "") -> tuple[Path, str]:
    """抖音移动端分享页直链解析器（带本地缓存 Chrome 登录态，1~2 秒高速拿到流）。"""
    if not aweme_id:
        aweme_id = _extract_douyin_id(url)
    if not aweme_id:
        resolved = await resolve_redirect(url, mobile=True)
        aweme_id = _extract_douyin_id(resolved)
    if not aweme_id:
        raise DownloadError("未能在抖音链接中识别到视频 ID，请检查链接是否完整。")

    share_url = f"https://www.iesdouyin.com/share/video/{aweme_id}/"
    cookie_str = await asyncio.to_thread(_get_cached_platform_cookie_header, "douyin", cfg)
    headers = {"User-Agent": MOBILE_UA, "Accept-Language": "zh-CN,zh;q=0.9"}
    if cookie_str:
        headers["Cookie"] = cookie_str

    html = ""
    for attempt in range(2):
        async with httpx.AsyncClient(follow_redirects=True, timeout=20.0, headers=headers, trust_env=False) as client:
            resp = await client.get(share_url)
            html = resp.text
        if "window._ROUTER_DATA" in html:
            break
        await asyncio.sleep(1.2 * (attempt + 1))

    m = re.search(r"window\._ROUTER_DATA\s*=\s*(\{.*?\})\s*</script>", html, re.S)
    if not m:
        raise DownloadError("抖音当前请求较频繁，页面暂未返回视频数据，请点击「重试」再试一次。")

    try:
        router_data = json.loads(m.group(1))
    except Exception as exc:
        raise DownloadError(f"解析抖音分享页数据失败: {exc}") from exc

    loader = router_data.get("loaderData") or {}
    item_info: dict[str, Any] = {}
    for _, val in loader.items():
        if not isinstance(val, dict):
            continue
        video_res = val.get("videoInfoRes")
        if isinstance(video_res, dict):
            items = video_res.get("item_list") or []
            if items and isinstance(items[0], dict):
                item_info = items[0]
                break

    if not item_info:
        raise DownloadError("抖音分享页未返回视频详情，可能作品已被删除、设为私密或为纯图文。")

    desc = str(item_info.get("desc") or "").strip()
    title = desc.splitlines()[0][:50] if desc else f"抖音视频_{aweme_id}"
    video = item_info.get("video") or {}
    play_addr = video.get("play_addr") or {}
    url_list = play_addr.get("url_list") or []
    if not url_list:
        raise DownloadError("未找到抖音视频播放地址，可能该作品是纯图文或已设私密。")

    dest = work_dir / "douyin_video.mp4"
    dl_headers = {"User-Agent": MOBILE_UA, "Referer": "https://www.iesdouyin.com/"}
    # 提取语音不需要去水印：优先使用官方主 CDN 原始流（douyinvod.com 极稳极快），把去水印 PCDN 节点作为备胎
    candidate_urls: list[str] = []
    for raw_vurl in url_list:
        raw_s = str(raw_vurl).strip()
        if not raw_s:
            continue
        if raw_s not in candidate_urls:
            candidate_urls.append(raw_s)
        no_wm = raw_s.replace("playwm", "play")
        if no_wm not in candidate_urls:
            candidate_urls.append(no_wm)

    # 若页面返回了多档 bit_rate，按体积从小到大追加候选（提取语音优先小码率更快更稳）
    bit_rates = video.get("bit_rate") or []
    if isinstance(bit_rates, list):
        sorted_br = sorted(
            [b for b in bit_rates if isinstance(b, dict)],
            key=lambda b: int(((b.get("play_addr") or {}).get("data_size") or 999999999)),
        )
        for br in sorted_br:
            for u in ((br.get("play_addr") or {}).get("url_list") or []):
                us = str(u).strip()
                if us and us not in candidate_urls:
                    candidate_urls.append(us)

    last_err = ""
    for vurl in candidate_urls:
        try:
            await _download_direct_stream(vurl, dest, dl_headers)
            return dest, title
        except Exception as exc:
            detail = str(exc).strip()
            last_err = f"{type(exc).__name__}: {detail}" if detail else type(exc).__name__
    raise DownloadError(f"下载抖音视频流失败: {last_err}")


def probe_duration_sec(media_path: Path) -> float:
    ffprobe = _find_bin("ffprobe")
    cmd = [
        ffprobe,
        "-v",
        "error",
        "-show_entries",
        "format=duration",
        "-of",
        "default=noprint_wrappers=1:nokey=1",
        str(media_path),
    ]
    try:
        out = subprocess.check_output(cmd, stderr=subprocess.DEVNULL, timeout=15).decode().strip()
        return round(float(out), 2)
    except Exception:
        return 0.0


async def convert_to_ogg_opus(media_path: Path, ogg_path: Path) -> float:
    """将视频或音频高效转为 16kHz / 单声道 / 24kbps OGG/Opus（体积缩小 ~11 倍，豆包 2.0 原生无损识别且提速 4x）。"""
    ffmpeg = _find_bin("ffmpeg")
    cmd = [
        ffmpeg,
        "-y",
        "-threads",
        "0",
        "-i",
        str(media_path),
        "-vn",
        "-c:a",
        "libopus",
        "-ar",
        "16000",
        "-ac",
        "1",
        "-b:a",
        "24k",
        "-vbr",
        "on",
        "-application",
        "voip",
        "-f",
        "ogg",
        str(ogg_path),
    ]

    def _run() -> float:
        proc = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=300)
        if proc.returncode != 0:
            err_tail = proc.stderr.decode("utf-8", errors="replace")[-350:]
            raise DownloadError(f"OGG/Opus 转码失败：{err_tail}")
        if not ogg_path.exists() or ogg_path.stat().st_size == 0:
            raise DownloadError("转码后的音频为空，可能原视频不含音轨。")
        return probe_duration_sec(ogg_path) or probe_duration_sec(media_path)

    return await asyncio.to_thread(_run)


async def convert_to_pcm16k(media_path: Path, pcm_path: Path) -> float:
    """将任意视频或音频文件转换为豆包 ASR 标准的 16kHz / 单声道 / 16-bit PCM 文件。"""
    ffmpeg = _find_bin("ffmpeg")
    cmd = [
        ffmpeg,
        "-y",
        "-threads",
        "0",
        "-i",
        str(media_path),
        "-vn",
        "-acodec",
        "pcm_s16le",
        "-ar",
        "16000",
        "-ac",
        "1",
        "-f",
        "s16le",
        str(pcm_path),
    ]

    def _run() -> None:
        proc = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=300)
        if proc.returncode != 0:
            err_tail = proc.stderr.decode("utf-8", errors="replace")[-400:]
            raise DownloadError(f"音频转码失败（可能该视频无音轨）：{err_tail}")

    await asyncio.to_thread(_run)
    if not pcm_path.exists() or pcm_path.stat().st_size == 0:
        raise DownloadError("转码后的音频为空，可能原视频不含人声或音轨。")
    return round(pcm_path.stat().st_size / 32000.0, 2)


async def convert_for_doubao_asr(media_path: Path, work_dir: Path) -> tuple[Path, str, str, float]:
    """
    智能选择最快最稳的豆包 2.0 音频格式：
    - 时长 <= 20 分钟：优先 OGG/Opus（体积缩小 11 倍，上传 0.3s，识别速度提升 ~4x）；
    - 超长音频 (> 20 分钟) 或 Opus 转码失败：自动回退标准 16kHz PCM（支持自动切段无缝拼接）。
    """
    dur = await asyncio.to_thread(probe_duration_sec, media_path)
    if dur <= 1200:
        ogg_path = work_dir / "audio_16k.ogg"
        try:
            real_dur = await convert_to_ogg_opus(media_path, ogg_path)
            return ogg_path, "ogg", "opus", real_dur or dur
        except Exception:
            pass
    pcm_path = work_dir / "audio_16k.pcm"
    real_dur = await convert_to_pcm16k(media_path, pcm_path)
    return pcm_path, "pcm", "raw", real_dur


async def fetch_audio_from_url(
    raw_url: str,
    cfg: dict[str, Any],
    status_cb=None,
) -> dict[str, Any]:
    """
    高速获取多平台音视频并转为豆包 2.0 极速音频格式。
    抖音优先走高速直链通道（省去 yt-dlp 撞墙白等 5~8 秒），失败再回退 yt-dlp。
    """
    work_dir = Path(tempfile.mkdtemp(prefix="vt_", dir=str(TMP_DIR)))
    platform = detect_platform(raw_url)
    final_url = raw_url
    ytdlp_url = raw_url
    douyin_aweme_id = ""

    if status_cb:
        status_cb("解析链接中...")

    if any(short in raw_url.lower() for short in ("v.douyin.com", "xhslink.com", "b23.tv")):
        resolved = await resolve_redirect(raw_url, mobile=(platform == "douyin"))
        if resolved:
            final_url = resolved
            detected = detect_platform(final_url)
            if detected != "other":
                platform = detected

    if platform == "douyin":
        douyin_aweme_id = _extract_douyin_id(final_url) or _extract_douyin_id(raw_url)
        if douyin_aweme_id:
            ytdlp_url = f"https://www.douyin.com/video/{douyin_aweme_id}"
            final_url = ytdlp_url
    else:
        ytdlp_url = final_url

    if status_cb:
        status_cb(f"正在从{platform_label(platform)}获取音视频...")

    media_path: Path | None = None
    title = ""
    channel_info = ""
    primary_error = ""

    if platform == "douyin":
        # 抖音首选高速直链解析，省去每次 yt-dlp 撞墙等待 5~8 秒
        try:
            media_path, title = await _fallback_douyin(final_url, work_dir, cfg, aweme_id=douyin_aweme_id)
            channel_info = "抖音高速直链"
        except Exception as exc:
            primary_error = str(exc)
            if status_cb:
                status_cb("切换抖音备用通道解析...")
            try:
                media_path, title, channel_info = await _download_via_ytdlp(ytdlp_url, platform, work_dir, cfg)
            except Exception:
                shutil.rmtree(work_dir, ignore_errors=True)
                raise DownloadError(f"抖音解析失败：{primary_error}") from exc
    else:
        try:
            media_path, title, channel_info = await _download_via_ytdlp(ytdlp_url, platform, work_dir, cfg)
        except Exception as exc:
            primary_error = str(exc)

        if media_path is None:
            if platform == "xiaohongshu":
                if status_cb:
                    status_cb("正在切换小红书直链解析...")
                try:
                    media_path, title = await _fallback_xiaohongshu(final_url, work_dir, cfg)
                    channel_info = "小红书直链解析"
                except Exception as exc:
                    shutil.rmtree(work_dir, ignore_errors=True)
                    raise DownloadError(f"小红书解析失败：{exc}") from exc
            else:
                shutil.rmtree(work_dir, ignore_errors=True)
                raise DownloadError(f"视频获取失败（可点击「重试」）：{primary_error[:220]}")

    if not title:
        title = f"{platform_label(platform)}视频_{uuid.uuid4().hex[:6]}"

    if status_cb:
        status_cb("正在提取高压缩音频流...")

    try:
        audio_path, audio_format, audio_codec, duration_sec = await convert_for_doubao_asr(media_path, work_dir)
    except Exception:
        shutil.rmtree(work_dir, ignore_errors=True)
        raise

    return {
        "work_dir": work_dir,
        "audio_path": audio_path,
        "pcm_path": audio_path,
        "audio_format": audio_format,
        "audio_codec": audio_codec,
        "title": title,
        "platform": platform,
        "final_url": final_url,
        "duration_sec": duration_sec,
        "channel_info": channel_info,
    }
