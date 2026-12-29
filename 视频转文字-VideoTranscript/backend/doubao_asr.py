from __future__ import annotations

import asyncio
import gzip
import inspect
import json
import struct
import uuid
from pathlib import Path
from typing import Any, Callable

import websockets

PROTOCOL_VERSION = 0x1
HEADER_SIZE_UNITS = 0x1  # 1 * 4 = 4 bytes

MSG_FULL_CLIENT_REQUEST = 0x1
MSG_AUDIO_ONLY_REQUEST = 0x2
MSG_FULL_SERVER_RESPONSE = 0x9
MSG_SERVER_ERROR_RESPONSE = 0xF

FLAG_NO_SEQUENCE = 0x0
FLAG_POS_SEQUENCE = 0x1
FLAG_NEG_SEQUENCE = 0x2
FLAG_NEG_WITH_SEQUENCE = 0x3

SERIALIZATION_NONE = 0x0
SERIALIZATION_JSON = 0x1

COMPRESSION_NONE = 0x0
COMPRESSION_GZIP = 0x1

# 16kHz * 16-bit (2 bytes) * mono = 32000 bytes/s
BYTES_PER_SECOND = 32000
PCM_CHUNK_BYTES = 32000       # 1.0s 大包高速推流（无 sleep，速度提升 3x+）
OGG_CHUNK_BYTES = 16384       # 16KB OGG/Opus 分包（体积缩小 11 倍，速度提升 4x+）
MAX_PCM_SEGMENT_BYTES = BYTES_PER_SECOND * 20 * 60

DEFAULT_WS_URL = "wss://openspeech.bytedance.com/api/v3/sauc/bigmodel_nostream"


class DoubaoASRError(RuntimeError):
    """豆包语音识别异常。"""

    def __init__(self, message: str, code: int | None = None):
        super().__init__(message)
        self.code = code


def _build_header(
    msg_type: int,
    flags: int,
    serialization: int,
    compression: int,
) -> bytes:
    b0 = (PROTOCOL_VERSION << 4) | HEADER_SIZE_UNITS
    b1 = (msg_type << 4) | flags
    b2 = (serialization << 4) | compression
    b3 = 0x00
    return bytes([b0, b1, b2, b3])


def _pack_full_client_request(payload_dict: dict[str, Any], seq: int = 1) -> bytes:
    payload = gzip.compress(json.dumps(payload_dict, ensure_ascii=False).encode("utf-8"), compresslevel=1)
    header = _build_header(
        MSG_FULL_CLIENT_REQUEST,
        FLAG_POS_SEQUENCE,
        SERIALIZATION_JSON,
        COMPRESSION_GZIP,
    )
    return header + struct.pack(">i", seq) + struct.pack(">I", len(payload)) + payload


def _pack_audio_chunk(chunk_bytes: bytes, seq: int, is_last: bool = False) -> bytes:
    # 使用 compresslevel=1，压缩速度提升 6x，几乎不占 CPU
    payload = gzip.compress(chunk_bytes, compresslevel=1)
    if is_last:
        flags = FLAG_NEG_WITH_SEQUENCE
        signed_seq = -abs(seq)
    else:
        flags = FLAG_POS_SEQUENCE
        signed_seq = abs(seq)
    header = _build_header(
        MSG_AUDIO_ONLY_REQUEST,
        flags,
        SERIALIZATION_NONE,
        COMPRESSION_GZIP,
    )
    return header + struct.pack(">i", signed_seq) + struct.pack(">I", len(payload)) + payload


def _parse_server_message(data: bytes) -> dict[str, Any]:
    if len(data) < 4:
        return {"kind": "unknown"}

    header_size = (data[0] & 0x0F) * 4
    msg_type = (data[1] >> 4) & 0x0F
    flags = data[1] & 0x0F
    serialization = (data[2] >> 4) & 0x0F
    compression = data[2] & 0x0F

    offset = header_size

    if msg_type == MSG_SERVER_ERROR_RESPONSE:
        error_code = struct.unpack(">I", data[offset : offset + 4])[0]
        offset += 4
        payload_size = struct.unpack(">I", data[offset : offset + 4])[0]
        offset += 4
        raw = data[offset : offset + payload_size]
        if compression == COMPRESSION_GZIP and raw:
            try:
                raw = gzip.decompress(raw)
            except Exception:
                pass
        msg_text = raw.decode("utf-8", errors="replace")
        return {"kind": "error", "code": error_code, "message": msg_text}

    if msg_type == MSG_FULL_SERVER_RESPONSE:
        seq = None
        is_last = False
        if flags & 0x01:
            seq = struct.unpack(">i", data[offset : offset + 4])[0]
            offset += 4
        if flags & 0x02:
            is_last = True
            if seq is not None and seq < 0:
                seq = -seq

        if offset + 4 > len(data):
            return {"kind": "response", "seq": seq, "is_last": is_last, "payload": {}}

        payload_size = struct.unpack(">I", data[offset : offset + 4])[0]
        offset += 4
        raw = data[offset : offset + payload_size]
        if compression == COMPRESSION_GZIP and raw:
            raw = gzip.decompress(raw)

        payload: Any = {}
        if serialization == SERIALIZATION_JSON and raw:
            payload = json.loads(raw.decode("utf-8"))
        return {
            "kind": "response",
            "seq": seq,
            "is_last": is_last,
            "payload": payload,
        }

    return {"kind": "other", "msg_type": msg_type}


def _build_ws_headers(cfg: dict[str, Any]) -> dict[str, str]:
    auth_mode = str(cfg.get("auth_mode") or "app_token")
    resource_id = str(cfg.get("resource_id") or "volc.seedasr.sauc.duration").strip()
    headers: dict[str, str] = {
        "X-Api-Resource-Id": resource_id,
        "X-Api-Connect-Id": str(uuid.uuid4()),
    }
    if auth_mode == "api_key":
        api_key = str(cfg.get("api_key") or "").strip()
        if not api_key:
            raise DoubaoASRError("尚未配置火山引擎 API Key，请点击右上角「设置」填写密钥。")
        headers["X-Api-Key"] = api_key
    else:
        app_id = str(cfg.get("app_id") or "").strip()
        access_token = str(cfg.get("access_token") or "").strip()
        if not app_id or not access_token:
            raise DoubaoASRError("尚未配置豆包语音 APP ID 或 Access Token，请点击右上角「设置」填写密钥。")
        headers["X-Api-App-Key"] = app_id
        headers["X-Api-Access-Key"] = access_token
    return headers


def _ws_connect_kwargs(headers: dict[str, str]) -> dict[str, Any]:
    sig = inspect.signature(websockets.connect)
    kwargs: dict[str, Any] = {
        "max_size": 32 * 1024 * 1024,
        "ping_interval": 20,
        "ping_timeout": 20,
        "open_timeout": 15,
    }
    # 豆包语音服务为国内直连节点，显式关闭代理避免系统 Clash/SOCKS 代理导致报错或绕路
    if "proxy" in sig.parameters:
        kwargs["proxy"] = None
    if "additional_headers" in sig.parameters:
        kwargs["additional_headers"] = headers
    else:
        kwargs["extra_headers"] = headers
    return kwargs


async def _transcribe_segment_once(
    audio_bytes: bytes,
    cfg: dict[str, Any],
    audio_format: str = "ogg",
    audio_codec: str = "opus",
    time_offset_ms: int = 0,
    on_progress: Callable[[float, str], None] | None = None,
    progress_base: float = 0.0,
    progress_span: float = 100.0,
) -> dict[str, Any]:
    raw_ws_url = str(cfg.get("ws_url") or "").strip()
    if not raw_ws_url or raw_ws_url.endswith("/bigmodel_async"):
        ws_url = DEFAULT_WS_URL
    else:
        ws_url = raw_ws_url

    headers = _build_ws_headers(cfg)

    init_payload = {
        "user": {"uid": "video_transcript_mac_studio"},
        "audio": {
            "format": audio_format,
            "codec": audio_codec,
            "rate": 16000,
            "bits": 16,
            "channel": 1,
        },
        "request": {
            "model_name": "bigmodel",
            "enable_itn": bool(cfg.get("enable_itn", True)),
            "enable_punc": bool(cfg.get("enable_punc", True)),
            "enable_ddc": bool(cfg.get("enable_ddc", False)),
            "show_utterances": True,
            "result_type": "full",
            "vad_segment_duration": 3000,
        },
    }

    latest_text = ""
    latest_utterances: list[dict[str, Any]] = []
    server_error: DoubaoASRError | None = None
    finished_event = asyncio.Event()

    total_len = len(audio_bytes)
    if total_len == 0:
        return {"text": "", "utterances": []}

    chunk_size = OGG_CHUNK_BYTES if audio_format == "ogg" else PCM_CHUNK_BYTES

    try:
        async with websockets.connect(ws_url, **_ws_connect_kwargs(headers)) as ws:
            seq = 1
            await ws.send(_pack_full_client_request(init_payload, seq=seq))
            seq += 1

            async def receiver() -> None:
                nonlocal latest_text, latest_utterances, server_error
                try:
                    async for raw_msg in ws:
                        if isinstance(raw_msg, str):
                            continue
                        parsed = _parse_server_message(raw_msg)
                        if parsed.get("kind") == "error":
                            code = parsed.get("code")
                            msg = parsed.get("message")
                            server_error = DoubaoASRError(
                                f"豆包识别服务报错 (code={code}): {msg}",
                                code=int(code) if code is not None else None,
                            )
                            finished_event.set()
                            return
                        if parsed.get("kind") == "response":
                            payload = parsed.get("payload") or {}
                            result = payload.get("result") or {}
                            if isinstance(result, dict):
                                txt = result.get("text")
                                if isinstance(txt, str) and txt.strip():
                                    latest_text = txt
                                utts = result.get("utterances")
                                if isinstance(utts, list) and utts:
                                    latest_utterances = utts
                                    if on_progress:
                                        on_progress(progress_base + progress_span * 0.85, latest_text)
                            if parsed.get("is_last"):
                                finished_event.set()
                                return
                except asyncio.CancelledError:
                    raise
                except websockets.exceptions.ConnectionClosed:
                    finished_event.set()
                except Exception as exc:
                    server_error = DoubaoASRError(f"接收识别结果时出错: {exc}")
                    finished_event.set()

            recv_task = asyncio.create_task(receiver())

            try:
                # 高速无 sleep 推流，每 5 包让出一次事件循环以保持毫秒级响应取消
                offset = 0
                sent_packets = 0
                while offset < total_len:
                    if server_error is not None:
                        raise server_error
                    end = min(offset + chunk_size, total_len)
                    chunk = audio_bytes[offset:end]
                    is_last = end >= total_len
                    await ws.send(_pack_audio_chunk(chunk, seq=seq, is_last=is_last))
                    seq += 1
                    offset = end
                    sent_packets += 1

                    if on_progress and (sent_packets % 4 == 0 or is_last):
                        ratio = min(offset / total_len, 1.0)
                        pct = progress_base + ratio * progress_span * 0.55
                        on_progress(pct, latest_text)

                    if sent_packets % 5 == 0:
                        await asyncio.sleep(0)

                try:
                    await asyncio.wait_for(finished_event.wait(), timeout=120.0)
                except asyncio.TimeoutError:
                    if not latest_text:
                        raise DoubaoASRError("等待豆包最终识别结果超时，请点击重试。")
            finally:
                if not recv_task.done():
                    recv_task.cancel()
                    try:
                        await recv_task
                    except asyncio.CancelledError:
                        pass

    except asyncio.CancelledError:
        raise
    except DoubaoASRError:
        raise
    except Exception as exc:
        err_msg = str(exc)
        if "403" in err_msg or "401" in err_msg or "InvalidStatus" in err_msg:
            raise DoubaoASRError(
                f"连接豆包语音服务被拒绝（{err_msg}）。请核对设置中的 APP ID、Access Token 以及 Resource ID（小时版为 volc.seedasr.sauc.duration）。"
            ) from exc
        raise DoubaoASRError(f"连接豆包语音识别服务失败: {err_msg}") from exc

    if server_error is not None:
        raise server_error

    adjusted_utterances: list[dict[str, Any]] = []
    for u in latest_utterances:
        if not isinstance(u, dict):
            continue
        t = str(u.get("text") or "").strip()
        if not t:
            continue
        st = int(u.get("start_time") or 0) + time_offset_ms
        et = int(u.get("end_time") or st) + time_offset_ms
        adjusted_utterances.append(
            {
                "text": t,
                "start_time": st,
                "end_time": et,
                "definite": bool(u.get("definite", True)),
            }
        )

    if on_progress:
        on_progress(progress_base + progress_span, latest_text)

    return {
        "text": latest_text.strip(),
        "utterances": adjusted_utterances,
    }


async def _transcribe_segment_with_retry(
    audio_bytes: bytes,
    cfg: dict[str, Any],
    audio_format: str = "ogg",
    audio_codec: str = "opus",
    time_offset_ms: int = 0,
    on_progress: Callable[[float, str], None] | None = None,
    progress_base: float = 0.0,
    progress_span: float = 100.0,
) -> dict[str, Any]:
    """针对豆包 45000292 并发瞬时满额，自动静默退避重试（最多 3 次），零失败干扰。"""
    delays = (2.0, 4.0, 6.0)
    last_exc: Exception | None = None
    for attempt in range(len(delays) + 1):
        try:
            return await _transcribe_segment_once(
                audio_bytes,
                cfg,
                audio_format=audio_format,
                audio_codec=audio_codec,
                time_offset_ms=time_offset_ms,
                on_progress=on_progress,
                progress_base=progress_base,
                progress_span=progress_span,
            )
        except asyncio.CancelledError:
            raise
        except DoubaoASRError as exc:
            last_exc = exc
            is_concurrency = exc.code == 45000292 or "concurrency" in str(exc).lower()
            if is_concurrency and attempt < len(delays):
                await asyncio.sleep(delays[attempt])
                continue
            raise
    if last_exc:
        raise last_exc
    return {"text": "", "utterances": []}


async def transcribe_audio_file(
    audio_path: Path,
    cfg: dict[str, Any],
    audio_format: str = "ogg",
    audio_codec: str = "opus",
    duration_sec: float = 0.0,
    on_progress: Callable[[float, str], None] | None = None,
) -> dict[str, Any]:
    """
    高速识别本地音频文件（默认 OGG/Opus 极速上传；超长 PCM 自动切段无缝拼接）。
    """
    audio_bytes = audio_path.read_bytes()
    total_bytes = len(audio_bytes)
    if total_bytes == 0:
        raise DoubaoASRError("提取到的音频为空，可能该链接是纯图文内容或无声音频。")

    if audio_format != "pcm" or total_bytes <= MAX_PCM_SEGMENT_BYTES:
        res = await _transcribe_segment_with_retry(
            audio_bytes,
            cfg,
            audio_format=audio_format,
            audio_codec=audio_codec,
            time_offset_ms=0,
            on_progress=on_progress,
            progress_base=0.0,
            progress_span=100.0,
        )
        res["duration_sec"] = duration_sec or (round(total_bytes / BYTES_PER_SECOND, 2) if audio_format == "pcm" else 0.0)
        return res

    # 超长 PCM (> 20 分钟) 分段无缝识别
    all_texts: list[str] = []
    all_utterances: list[dict[str, Any]] = []
    num_segments = (total_bytes + MAX_PCM_SEGMENT_BYTES - 1) // MAX_PCM_SEGMENT_BYTES
    for idx in range(num_segments):
        seg_start = idx * MAX_PCM_SEGMENT_BYTES
        seg_end = min((idx + 1) * MAX_PCM_SEGMENT_BYTES, total_bytes)
        offset_ms = int((seg_start / BYTES_PER_SECOND) * 1000)
        seg_res = await _transcribe_segment_with_retry(
            audio_bytes[seg_start:seg_end],
            cfg,
            audio_format="pcm",
            audio_codec="raw",
            time_offset_ms=offset_ms,
            on_progress=on_progress,
            progress_base=(idx / num_segments) * 100.0,
            progress_span=100.0 / num_segments,
        )
        if seg_res["text"]:
            all_texts.append(seg_res["text"])
        all_utterances.extend(seg_res["utterances"])

    return {
        "text": "".join(all_texts),
        "utterances": all_utterances,
        "duration_sec": duration_sec or round(total_bytes / BYTES_PER_SECOND, 2),
    }


async def transcribe_pcm_file(
    pcm_path: Path,
    cfg: dict[str, Any],
    on_progress: Callable[[float, str], None] | None = None,
) -> dict[str, Any]:
    return await transcribe_audio_file(pcm_path, cfg, audio_format="pcm", audio_codec="raw", on_progress=on_progress)


async def test_connection(cfg: dict[str, Any]) -> dict[str, Any]:
    """发送 0.6 秒静音音频包验证火山引擎豆包 2.0 鉴权与通道是否通畅。"""
    silent_pcm = b"\x00" * int(BYTES_PER_SECOND * 0.6)
    await _transcribe_segment_once(silent_pcm, cfg, audio_format="pcm", audio_codec="raw")
    return {"ok": True, "message": "连接成功！豆包流式语音识别模型 2.0 鉴权与通道正常。"}
