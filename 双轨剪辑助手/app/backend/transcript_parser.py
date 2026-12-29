import os
import re
from typing import Dict, List, Optional, Tuple

SPEAKER_PALETTE = [
    ("#3b82f6", "老师"),
    ("#f59e0b", "学生"),
    ("#10b981", "说话人3"),
    ("#a855f7", "说话人4"),
    ("#ec4899", "说话人5"),
    ("#06b6d4", "说话人6"),
]

# Matches Tencent Meeting lines like:
#   Echo(00:01:33):
#   1(01:54:03):
#   张老师 (12:34)：
#   说话人1（00:01:33）：
TENCENT_HEADER_RE = re.compile(
    r"^\s*(.+?)\s*[\(（]\s*(\d{1,2}:\d{2}(?::\d{2})?(?:\.\d+)?)\s*[\)）]\s*[:：]?\s*(.*)$"
)

# Matches standard SRT timestamp lines:
#   00:01:33,200 --> 00:01:38,500
SRT_TIME_RE = re.compile(
    r"(\d{1,2}:\d{2}:\d{2}[,\.]\d{1,3})\s*-->\s*(\d{1,2}:\d{2}:\d{2}[,\.]\d{1,3})"
)


def parse_timestamp(ts: str) -> float:
    ts = ts.strip().replace(",", ".")
    parts = ts.split(":")
    if len(parts) == 2:
        m, s = parts
        return int(m) * 60 + float(s)
    elif len(parts) == 3:
        h, m, s = parts
        return int(h) * 3600 + int(m) * 60 + float(s)
    return float(ts)


def _split_display_chunks(text: str, start: float, end: float, max_chars: int = 30) -> List[Dict]:
    """Split a long spoken turn proportionally into crisp 1-2 line chunks for on-screen video subtitle overlay."""
    text = text.strip()
    dur = max(0.5, end - start)
    if len(text) <= max_chars or dur <= 2.5:
        return [{"start": round(start, 3), "end": round(end, 3), "text": text}]

    # Split by Chinese/English punctuation while keeping punctuation attached
    pieces = [p.strip() for p in re.split(r"(?<=[。！？!?；;，,])", text) if p.strip()]
    chunks: List[str] = []
    cur = ""
    for p in pieces:
        if len(p) > max_chars:
            if cur:
                chunks.append(cur)
                cur = ""
            # Hard wrap very long unpunctuated run
            for i in range(0, len(p), max_chars):
                seg_piece = p[i : i + max_chars]
                if len(seg_piece) <= 2 and chunks:
                    chunks[-1] += seg_piece
                else:
                    chunks.append(seg_piece)
        elif cur and len(cur) + len(p) > max_chars:
            chunks.append(cur)
            cur = p
        else:
            cur += p
    if cur:
        chunks.append(cur)

    total_chars = sum(max(1, len(c)) for c in chunks)
    result = []
    cursor = start
    for idx, c in enumerate(chunks):
        frac = max(1, len(c)) / float(total_chars)
        c_end = end if idx == len(chunks) - 1 else cursor + dur * frac
        result.append({
            "start": round(cursor, 3),
            "end": round(c_end, 3),
            "text": c,
        })
        cursor = c_end
    return result


def parse_srt(content: str) -> Tuple[List[Dict], List[Dict]]:
    blocks = re.split(r"\r?\n\s*\r?\n", content.strip())
    raw_items = []
    spk_map: Dict[str, int] = {}

    for blk in blocks:
        lines = [ln.strip() for ln in blk.splitlines() if ln.strip()]
        if not lines:
            continue
        time_idx = -1
        m = None
        for idx, ln in enumerate(lines):
            m = SRT_TIME_RE.search(ln)
            if m:
                time_idx = idx
                break
        if time_idx < 0 or not m:
            continue
        st = parse_timestamp(m.group(1))
        ed = parse_timestamp(m.group(2))
        text = " ".join(lines[time_idx + 1 :]).strip()
        if not text:
            continue

        # Detect optional [说话人] or 说话人： prefix
        spk_name = "老师"
        prefix_m = re.match(r"^[\[【]([^\]】]{1,20})[\]】]\s*(.+)$", text)
        if prefix_m:
            spk_name = prefix_m.group(1).strip()
            text = prefix_m.group(2).strip()
        if spk_name not in spk_map:
            spk_map[spk_name] = len(spk_map)

        raw_items.append({
            "start": round(st, 3),
            "end": round(max(ed, st + 0.5), 3),
            "spk": spk_map[spk_name],
            "text": text,
            "source": "imported",
        })

    speakers = []
    if not spk_map:
        spk_map = {"老师": 0, "学生": 1}
    for name, sid in sorted(spk_map.items(), key=lambda kv: kv[1]):
        color = SPEAKER_PALETTE[sid % len(SPEAKER_PALETTE)][0]
        speakers.append({"id": sid, "name": name, "color": color})
    if len(speakers) == 1:
        speakers.append({"id": 1, "name": "学生", "color": SPEAKER_PALETTE[1][0]})

    segments = []
    for idx, item in enumerate(raw_items):
        item["id"] = idx
        item["chunks"] = _split_display_chunks(item["text"], item["start"], item["end"])
        segments.append(item)

    return speakers, segments


def parse_tencent_meeting_transcript(content: str, video_duration: Optional[float] = None) -> Tuple[List[Dict], List[Dict]]:
    lines = content.splitlines()
    entries: List[Dict] = []
    current: Optional[Dict] = None

    for raw_line in lines:
        line = raw_line.strip()
        if not line:
            continue
        m = TENCENT_HEADER_RE.match(line)
        if m:
            if current and current["text_lines"]:
                entries.append(current)
            spk_name = m.group(1).strip().strip("#*- ")
            ts_sec = parse_timestamp(m.group(2))
            inline_text = (m.group(3) or "").strip()
            current = {
                "speaker_name": spk_name or "说话人",
                "start": ts_sec,
                "text_lines": [inline_text] if inline_text else [],
            }
        else:
            if current is not None:
                current["text_lines"].append(line)

    if current and current["text_lines"]:
        entries.append(current)

    if not entries:
        raise ValueError("未识别到腾讯会议逐字稿格式（需包含类似「名称(00:01:33):」的时间戳行）")

    # Sort by start time preserving original order for equal timestamps
    entries.sort(key=lambda x: x["start"])

    spk_map: Dict[str, int] = {}
    for ent in entries:
        name = ent["speaker_name"]
        if name not in spk_map:
            spk_map[name] = len(spk_map)

    speakers = []
    for name, sid in sorted(spk_map.items(), key=lambda kv: kv[1]):
        color = SPEAKER_PALETTE[sid % len(SPEAKER_PALETTE)][0]
        speakers.append({"id": sid, "name": name, "color": color})
    if len(speakers) == 1:
        speakers.append({"id": 1, "name": "学生", "color": SPEAKER_PALETTE[1][0]})

    segments: List[Dict] = []
    n = len(entries)
    for idx, ent in enumerate(entries):
        text = " ".join(ent["text_lines"]).strip()
        st = float(ent["start"])
        # Estimate end time smartly from next entry and text speaking rate (~3.5 chars/sec)
        est_dur = max(1.8, len(text) / 3.5 + 0.8)
        if idx + 1 < n:
            next_st = float(entries[idx + 1]["start"])
            if next_st > st + 0.3:
                # Cap extremely long gaps (e.g. student thinking silently for 2 minutes)
                ed = min(next_st, st + max(est_dur * 1.6, 8.0))
                # If next speaker starts earlier than est_dur, trust next_st so there is no overlap
                ed = min(ed, next_st)
            else:
                ed = st + min(est_dur, 4.0)
        else:
            ed = st + est_dur
            if video_duration and video_duration > st:
                ed = min(ed, video_duration)

        if video_duration and video_duration > 0:
            ed = min(ed, video_duration)
        if ed <= st + 0.2:
            ed = st + 0.5

        segments.append({
            "id": idx,
            "start": round(st, 3),
            "end": round(ed, 3),
            "spk": spk_map[ent["speaker_name"]],
            "text": text,
            "source": "imported",
            "chunks": _split_display_chunks(text, st, ed),
        })

    return speakers, segments


def parse_transcript_file(path: str, video_duration: Optional[float] = None) -> Dict:
    with open(path, "r", encoding="utf-8-sig", errors="replace") as f:
        content = f.read()

    ext = os.path.splitext(path)[1].lower()
    if ext == ".srt" or SRT_TIME_RE.search(content[:1000]):
        speakers, segments = parse_srt(content)
        fmt = "srt"
    else:
        speakers, segments = parse_tencent_meeting_transcript(content, video_duration=video_duration)
        fmt = "tencent_md"

    return {
        "source": "imported",
        "source_format": fmt,
        "source_file": path,
        "source_name": os.path.basename(path),
        "num_speakers": len(speakers),
        "speakers": speakers,
        "segments": segments,
    }
