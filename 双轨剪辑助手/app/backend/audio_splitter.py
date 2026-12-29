import hashlib
import json
import os
import re
import subprocess
import tempfile
from datetime import datetime
from pathlib import Path
from typing import Callable, Dict, List, Optional, Tuple

import numpy as np
import soundfile as sf


FFMPEG_BIN = "/opt/homebrew/bin/ffmpeg" if os.path.exists("/opt/homebrew/bin/ffmpeg") else "ffmpeg"
FFPROBE_BIN = "/opt/homebrew/bin/ffprobe" if os.path.exists("/opt/homebrew/bin/ffprobe") else "ffprobe"


def sanitize_filename(name: str) -> str:
    cleaned = re.sub(r'[\\/:*?"<>|]+', "_", name).strip()
    return cleaned or "未命名"


def probe_media(path: str) -> Dict:
    cmd = [
        FFPROBE_BIN,
        "-v", "quiet",
        "-print_format", "json",
        "-show_format",
        "-show_streams",
        path,
    ]
    res = subprocess.run(cmd, capture_output=True, text=True, check=True)
    info = json.loads(res.stdout)
    fmt = info.get("format", {})
    streams = info.get("streams", [])

    v_stream = next((s for s in streams if s.get("codec_type") == "video"), None)
    a_stream = next((s for s in streams if s.get("codec_type") == "audio"), None)

    duration = float(fmt.get("duration") or 0.0)
    if duration <= 0 and v_stream and v_stream.get("duration"):
        duration = float(v_stream["duration"])
    if duration <= 0 and a_stream and a_stream.get("duration"):
        duration = float(a_stream["duration"])

    fps = 30.0
    if v_stream:
        r_frame_rate = v_stream.get("avg_frame_rate") or v_stream.get("r_frame_rate") or "30/1"
        if "/" in r_frame_rate:
            num, den = r_frame_rate.split("/", 1)
            if float(den) > 0:
                fps = round(float(num) / float(den), 2)

    return {
        "path": path,
        "name": os.path.basename(path),
        "duration": duration,
        "size_bytes": os.path.getsize(path),
        "has_video": v_stream is not None,
        "has_audio": a_stream is not None,
        "width": int(v_stream.get("width", 0)) if v_stream else 0,
        "height": int(v_stream.get("height", 0)) if v_stream else 0,
        "fps": fps,
        "video_codec": v_stream.get("codec_name", "") if v_stream else "",
        "audio_codec": a_stream.get("codec_name", "") if a_stream else "",
        "sample_rate": int(a_stream.get("sample_rate", 48000)) if a_stream else 48000,
        "channels": int(a_stream.get("channels", 2)) if a_stream else 2,
    }


def extract_waveform(path: str, cache_dir: str, num_points: int = 800) -> List[float]:
    st = os.stat(path)
    key = hashlib.sha1(f"wf:{path}:{st.st_size}:{st.st_mtime_ns}:{num_points}".encode()).hexdigest()
    cache_path = os.path.join(cache_dir, f"wf_{key}.json")
    if os.path.exists(cache_path):
        try:
            with open(cache_path, "r", encoding="utf-8") as f:
                return json.load(f)
        except Exception:
            pass

    cmd = [
        FFMPEG_BIN,
        "-v", "error",
        "-i", path,
        "-vn",
        "-ac", "1",
        "-ar", "2000",
        "-f", "f32le",
        "pipe:1",
    ]
    res = subprocess.run(cmd, capture_output=True)
    if res.returncode != 0 or not res.stdout:
        return [0.0] * num_points

    samples = np.frombuffer(res.stdout, dtype=np.float32)
    if len(samples) == 0:
        return [0.0] * num_points

    n = len(samples)
    if n < num_points:
        peaks = np.abs(samples)
        peaks = np.interp(np.linspace(0, n - 1, num_points), np.arange(n), peaks)
    else:
        chunk = n // num_points
        trimmed = np.abs(samples[: chunk * num_points]).reshape(num_points, chunk)
        # 95th percentile gives a cleaner visual envelope than raw single-sample max
        peaks = np.percentile(trimmed, 95, axis=1)

    max_val = float(np.max(peaks)) if len(peaks) else 1.0
    if max_val > 1e-6:
        peaks = peaks / max_val
    result = [round(float(x), 3) for x in peaks]

    try:
        os.makedirs(cache_dir, exist_ok=True)
        with open(cache_path, "w", encoding="utf-8") as f:
            json.dump(result, f)
    except Exception:
        pass
    return result


def extract_mono_16k_wav(video_path: str, out_wav: str, start_sec: Optional[float] = None, end_sec: Optional[float] = None):
    cmd = [FFMPEG_BIN, "-y", "-v", "error"]
    if start_sec is not None and start_sec > 0:
        cmd += ["-ss", f"{start_sec:.3f}"]
    cmd += ["-i", video_path]
    if end_sec is not None:
        dur = end_sec - (start_sec or 0.0)
        if dur > 0:
            cmd += ["-t", f"{dur:.3f}"]
    cmd += ["-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", out_wav]
    subprocess.run(cmd, check=True)


def _format_srt_time(seconds: float) -> str:
    seconds = max(0.0, seconds)
    ms = int(round(seconds * 1000))
    h = ms // 3600000
    ms %= 3600000
    m = ms // 60000
    ms %= 60000
    s = ms // 1000
    ms %= 1000
    return f"{h:02d}:{m:02d}:{s:02d},{ms:03d}"


def _format_readable_time(seconds: float) -> str:
    seconds = max(0.0, seconds)
    m = int(seconds // 60)
    s = seconds - m * 60
    return f"{m:02d}:{s:04.1f}"


def _merge_intervals(intervals: List[Tuple[float, float]], bridge_gap: float = 0.25) -> List[Tuple[float, float]]:
    if not intervals:
        return []
    sorted_iv = sorted(intervals, key=lambda x: (x[0], x[1]))
    merged = [list(sorted_iv[0])]
    for s, e in sorted_iv[1:]:
        if s <= merged[-1][1] + bridge_gap:
            merged[-1][1] = max(merged[-1][1], e)
        else:
            merged.append([s, e])
    return [(x[0], x[1]) for x in merged]


def _build_speaker_mask(
    total_samples: int,
    sr: int,
    intervals: List[Tuple[float, float]],
    fade_ms: int = 20,
) -> np.ndarray:
    mask = np.zeros(total_samples, dtype=np.float32)
    fade_samples_base = max(1, int(sr * fade_ms / 1000.0))

    for s_sec, e_sec in intervals:
        s_idx = max(0, min(total_samples, int(round(s_sec * sr))))
        e_idx = max(0, min(total_samples, int(round(e_sec * sr))))
        length = e_idx - s_idx
        if length <= 0:
            continue

        win = np.ones(length, dtype=np.float32)
        fade = min(fade_samples_base, length // 2)
        if fade > 0:
            # Smooth raised-cosine ramp for zero-click gating
            t = np.linspace(0.0, np.pi, fade, dtype=np.float32)
            ramp_in = 0.5 * (1.0 - np.cos(t))
            ramp_out = ramp_in[::-1]
            win[:fade] = ramp_in
            win[-fade:] = ramp_out

        mask[s_idx:e_idx] = np.maximum(mask[s_idx:e_idx], win)

    return mask


def export_dual_tracks(
    video_path: str,
    exports_root: str,
    start_sec: float,
    end_sec: float,
    segments: List[Dict],
    speakers: List[Dict],
    mute_video: bool = True,
    audio_format: str = "wav",
    pad_ms: int = 80,
    fade_ms: int = 20,
    export_subtitles: bool = True,
    progress_cb: Optional[Callable[[int, str], None]] = None,
) -> Dict:
    def report(pct: int, msg: str):
        if progress_cb:
            progress_cb(pct, msg)

    media = probe_media(video_path)
    duration = max(0.0, min(end_sec, media["duration"]) - max(0.0, start_sec))
    start_sec = max(0.0, start_sec)
    end_sec = start_sec + duration
    if duration < 0.1:
        raise ValueError("裁剪时长太短（需大于 0.1 秒）")

    stem = sanitize_filename(Path(video_path).stem)
    stamp = datetime.now().strftime("%m%d_%H%M%S")
    def fmt_tag(sec: float) -> str:
        m = int(sec // 60)
        s = int(sec % 60)
        return f"{m:02d}m{s:02d}s"

    folder_name = f"{stem}_{fmt_tag(start_sec)}-{fmt_tag(end_sec)}_{stamp}"
    out_dir = os.path.join(exports_root, folder_name)
    os.makedirs(out_dir, exist_ok=True)

    exported_files = []
    tmp_master_wav = os.path.join(out_dir, "_tmp_master_48k.wav")

    try:
        # Step 1: Trim video (hardware accelerated on Apple Silicon) & extract exact-duration master WAV in one pass
        report(15, "正在精准裁剪视频并提取 48kHz 母带音频...")
        video_out_path = None

        if media["has_video"]:
            video_suffix = "画面(静音)" if mute_video else "画面(含原声)"
            video_out_path = os.path.join(out_dir, f"{stem}_{video_suffix}.mp4")

            def run_trim(encoder: str) -> subprocess.CompletedProcess:
                cmd = [
                    FFMPEG_BIN, "-y", "-v", "error",
                    "-ss", f"{start_sec:.3f}",
                    "-i", video_path,
                    "-t", f"{duration:.3f}",
                    "-map", "0:v:0",
                ]
                if encoder == "videotoolbox":
                    cmd += ["-c:v", "h264_videotoolbox", "-q:v", "68", "-pix_fmt", "yuv420p"]
                else:
                    cmd += ["-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p"]

                if mute_video:
                    cmd += ["-an"]
                elif media["has_audio"]:
                    cmd += ["-map", "0:a:0", "-c:a", "aac", "-b:a", "192k", "-ar", "48000"]

                cmd += ["-movflags", "+faststart", video_out_path]

                if media["has_audio"]:
                    cmd += [
                        "-map", "0:a:0",
                        "-t", f"{duration:.3f}",
                        "-ar", "48000",
                        "-ac", "2",
                        "-c:a", "pcm_s16le",
                        tmp_master_wav,
                    ]
                return subprocess.run(cmd, capture_output=True, text=True)

            res = run_trim("videotoolbox")
            if res.returncode != 0:
                report(25, "硬件编码回退至软件编码，正在继续裁剪...")
                res = run_trim("libx264")
                if res.returncode != 0:
                    raise RuntimeError(f"视频裁剪失败：{res.stderr}")

            exported_files.append({
                "name": os.path.basename(video_out_path),
                "path": video_out_path,
                "kind": "video",
                "size_bytes": os.path.getsize(video_out_path),
            })
        elif media["has_audio"]:
            cmd = [
                FFMPEG_BIN, "-y", "-v", "error",
                "-ss", f"{start_sec:.3f}",
                "-i", video_path,
                "-t", f"{duration:.3f}",
                "-vn", "-ar", "48000", "-ac", "2", "-c:a", "pcm_s16le",
                tmp_master_wav,
            ]
            subprocess.run(cmd, check=True)

        # Step 2: Split master WAV into per-speaker aligned tracks
        if media["has_audio"] and os.path.exists(tmp_master_wav):
            report(55, "正在按说话人切分独立等长音轨（无损静音分离）...")
            audio_data, sr = sf.read(tmp_master_wav, dtype="float32", always_2d=True)
            total_samples = audio_data.shape[0]
            actual_duration = total_samples / float(sr)

            # Clip segments into [0, actual_duration]
            clipped = []
            for seg in segments:
                s = max(0.0, float(seg["start"]) - start_sec)
                e = min(actual_duration, float(seg["end"]) - start_sec)
                if e > s + 0.01:
                    clipped.append({
                        "start": s,
                        "end": e,
                        "spk": int(seg["spk"]),
                        "text": seg.get("text", ""),
                    })
            clipped.sort(key=lambda x: (x["start"], x["end"]))

            # Compute non-bleeding padded intervals per speaker
            pad_sec = max(0.0, pad_ms / 1000.0)
            spk_intervals: Dict[int, List[Tuple[float, float]]] = {}
            for spk in speakers:
                spk_intervals[int(spk["id"])] = []

            for idx, seg in enumerate(clipped):
                spk_id = seg["spk"]
                if spk_id not in spk_intervals:
                    spk_intervals[spk_id] = []

                s = max(0.0, seg["start"] - pad_sec)
                e = min(actual_duration, seg["end"] + pad_sec)

                # Clamp against previous segment of a DIFFERENT speaker so zero cross-bleed occurs
                for j in range(idx - 1, -1, -1):
                    if clipped[j]["spk"] != spk_id:
                        prev_e = clipped[j]["end"]
                        if prev_e <= seg["start"]:
                            # Midpoint safety boundary if close
                            mid = (prev_e + seg["start"]) / 2.0
                            s = max(s, mid)
                        else:
                            # Overlapping timestamps: do not extend left beyond seg["start"]
                            s = max(s, seg["start"])
                        break

                # Clamp against next segment of a DIFFERENT speaker
                for j in range(idx + 1, len(clipped)):
                    if clipped[j]["spk"] != spk_id:
                        next_s = clipped[j]["start"]
                        if next_s >= seg["end"]:
                            mid = (seg["end"] + next_s) / 2.0
                            e = min(e, mid)
                        else:
                            e = min(e, seg["end"])
                        break

                if e > s + 0.005:
                    spk_intervals[spk_id].append((s, e))

            # Render each speaker's aligned full-length stereo track
            spk_name_map = {int(sp["id"]): sanitize_filename(sp["name"]) for sp in speakers}
            active_spk_ids = [int(sp["id"]) for sp in speakers]
            for sid in spk_intervals:
                if sid not in active_spk_ids:
                    active_spk_ids.append(sid)

            total_spks = max(1, len(active_spk_ids))
            for i_spk, spk_id in enumerate(active_spk_ids):
                spk_name = spk_name_map.get(spk_id, f"说话人{spk_id + 1}")
                report(
                    60 + int(28 * (i_spk / total_spks)),
                    f"正在生成【{spk_name}】独立音轨（{audio_format.upper()}）...",
                )
                # Bridge very short same-speaker pauses (<0.22s) only if no other speaker is inside that gap
                raw_ivs = sorted(spk_intervals.get(spk_id, []), key=lambda x: (x[0], x[1]))
                other_ivs = [
                    (seg["start"], seg["end"])
                    for seg in clipped
                    if seg["spk"] != spk_id
                ]

                bridged: List[Tuple[float, float]] = []
                for s, e in raw_ivs:
                    if bridged and s - bridged[-1][1] <= 0.22:
                        gap_s, gap_e = bridged[-1][1], s
                        has_other = any(os_ < gap_e and oe_ > gap_s for os_, oe_ in other_ivs)
                        if not has_other:
                            bridged[-1] = (bridged[-1][0], max(bridged[-1][1], e))
                            continue
                    bridged.append((s, e))

                mask = _build_speaker_mask(total_samples, sr, bridged, fade_ms=fade_ms)
                track_audio = audio_data * mask[:, np.newaxis]

                wav_path = os.path.join(out_dir, f"{stem}_{spk_name}.wav")
                sf.write(wav_path, track_audio, sr, subtype="PCM_16")

                final_audio_path = wav_path
                fmt_lower = audio_format.lower()
                if fmt_lower == "m4a":
                    final_audio_path = os.path.join(out_dir, f"{stem}_{spk_name}.m4a")
                    subprocess.run(
                        [FFMPEG_BIN, "-y", "-v", "error", "-i", wav_path, "-c:a", "aac", "-b:a", "256k", final_audio_path],
                        check=True,
                    )
                    os.remove(wav_path)
                elif fmt_lower == "mp3":
                    final_audio_path = os.path.join(out_dir, f"{stem}_{spk_name}.mp3")
                    subprocess.run(
                        [FFMPEG_BIN, "-y", "-v", "error", "-i", wav_path, "-c:a", "libmp3lame", "-b:a", "256k", final_audio_path],
                        check=True,
                    )
                    os.remove(wav_path)

                exported_files.append({
                    "name": os.path.basename(final_audio_path),
                    "path": final_audio_path,
                    "kind": "audio",
                    "speaker": spk_name,
                    "segment_count": len(bridged),
                    "size_bytes": os.path.getsize(final_audio_path),
                })

            # Step 3: Export pure SRT subtitles (no speaker names, no TXT file) for the clipped range
            if export_subtitles and clipped:
                report(92, "正在导出对应片段的纯字幕 SRT 文件...")
                srt_path = os.path.join(out_dir, f"{stem}_字幕.srt")

                srt_entries = []
                for seg in clipped:
                    text = (seg.get("text") or "").strip()
                    if not text:
                        continue
                    # Split long turns into crisp pure-subtitle lines for CapCut
                    if len(text) > 28 and (seg["end"] - seg["start"]) > 2.5:
                        pieces = [p.strip() for p in re.split(r"(?<=[。！？!?；;，,])", text) if p.strip()]
                        lines_buf = []
                        cur = ""
                        for p in pieces:
                            if cur and len(cur) + len(p) > 26:
                                lines_buf.append(cur)
                                cur = p
                            else:
                                cur += p
                        if cur:
                            lines_buf.append(cur)
                        total_c = sum(max(1, len(x)) for x in lines_buf)
                        dur_seg = seg["end"] - seg["start"]
                        cursor = seg["start"]
                        for ci, line_txt in enumerate(lines_buf):
                            c_end = seg["end"] if ci == len(lines_buf) - 1 else cursor + dur_seg * (max(1, len(line_txt)) / total_c)
                            srt_entries.append((cursor, c_end, line_txt))
                            cursor = c_end
                    else:
                        srt_entries.append((seg["start"], seg["end"], text))

                srt_lines = []
                for idx, (s_t, e_t, line_txt) in enumerate(srt_entries, start=1):
                    srt_lines.append(
                        f"{idx}\n{_format_srt_time(s_t)} --> {_format_srt_time(e_t)}\n{line_txt}\n"
                    )

                with open(srt_path, "w", encoding="utf-8") as f:
                    f.write("\n".join(srt_lines))

                exported_files.append({
                    "name": os.path.basename(srt_path),
                    "path": srt_path,
                    "kind": "subtitle",
                    "size_bytes": os.path.getsize(srt_path),
                })
    finally:
        if os.path.exists(tmp_master_wav):
            try:
                os.remove(tmp_master_wav)
            except Exception:
                pass

    report(100, "导出完成！")
    return {
        "output_dir": out_dir,
        "folder_name": folder_name,
        "duration": round(duration, 2),
        "start_sec": round(start_sec, 2),
        "end_sec": round(end_sec, 2),
        "files": exported_files,
    }
