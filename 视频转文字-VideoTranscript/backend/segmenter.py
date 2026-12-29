from __future__ import annotations

import re
from typing import Any

TRANSITION_PREFIXES = (
    "第一", "第二", "第三", "第四", "第五",
    "首先", "其次", "再次", "再者", "另外", "还有", "此外",
    "接下来", "然后呢", "下面", "紧接着", "说到这里", "说到这",
    "总结一下", "总的来说", "总而言之", "最后", "总之",
    "但是呢", "不过呢", "反过来", "另一方面", "举个例子", "比如",
    "那为什么", "那么问题来了", "很多人问", "大家可能会问",
)

SENTENCE_END_CHARS = ("。", "！", "？", "!", "?", "…")


def _clean_text(text: str) -> str:
    text = re.sub(r"\s+", " ", (text or "").strip())
    # 中文之间去除多余空格
    text = re.sub(r"(?<=[\u4e00-\u9fff])\s+(?=[\u4e00-\u9fff])", "", text)
    return text.strip()


def _starts_with_transition(text: str) -> bool:
    stripped = text.lstrip("，。、！？,.;； ")
    return any(stripped.startswith(prefix) for prefix in TRANSITION_PREFIXES)


def _ends_sentence(text: str) -> bool:
    s = text.rstrip()
    if not s:
        return False
    return s[-1] in SENTENCE_END_CHARS


def _split_plain_text_to_sentences(full_text: str) -> list[dict[str, Any]]:
    cleaned = _clean_text(full_text)
    if not cleaned:
        return []
    parts = re.split(r"(?<=[。！？!?])", cleaned)
    sentences: list[dict[str, Any]] = []
    for part in parts:
        p = part.strip()
        if p:
            sentences.append({"text": p, "start_time": 0, "end_time": 0})
    return sentences


def build_paragraphs(
    utterances: list[dict[str, Any]] | None,
    full_text: str = "",
    pause_threshold_ms: int = 1200,
    target_para_chars: int = 180,
    max_para_chars: int = 280,
) -> list[dict[str, Any]]:
    """
    将豆包返回的分句（带时间戳）或纯文本智能聚合为自然、好读的段落。
    """
    items: list[dict[str, Any]] = []
    if utterances:
        for u in utterances:
            t = _clean_text(str(u.get("text", "")))
            if not t:
                continue
            start_ms = int(u.get("start_time") or 0)
            end_ms = int(u.get("end_time") or start_ms)
            # 若单条 utterance 非常长且内含多个句号，适度按句末拆开便于更均匀分段
            if len(t) > max_para_chars:
                sub_parts = [p.strip() for p in re.split(r"(?<=[。！？!?])", t) if p.strip()]
                if len(sub_parts) > 1:
                    total_len = sum(len(p) for p in sub_parts) or 1
                    span = max(end_ms - start_ms, 0)
                    cursor = start_ms
                    for idx, sp in enumerate(sub_parts):
                        seg_dur = int(span * (len(sp) / total_len))
                        seg_end = end_ms if idx == len(sub_parts) - 1 else cursor + seg_dur
                        items.append({"text": sp, "start_time": cursor, "end_time": seg_end})
                        cursor = seg_end
                    continue
            items.append({"text": t, "start_time": start_ms, "end_time": end_ms})

    if not items and full_text:
        items = _split_plain_text_to_sentences(full_text)

    if not items:
        return []

    paragraphs: list[dict[str, Any]] = []
    buf_texts: list[str] = []
    buf_start = items[0]["start_time"]
    buf_end = items[0]["end_time"]
    buf_len = 0

    def flush() -> None:
        nonlocal buf_texts, buf_len
        if not buf_texts:
            return
        merged = "".join(buf_texts).strip()
        # 英文单词/数字拼接边界不粘连
        if merged:
            paragraphs.append(
                {
                    "text": merged,
                    "start_ms": buf_start,
                    "end_ms": buf_end,
                }
            )
        buf_texts = []
        buf_len = 0

    prev_end: int | None = None
    for idx, item in enumerate(items):
        text = item["text"]
        start_ms = item["start_time"]
        end_ms = item["end_time"]

        if buf_texts:
            gap = (start_ms - prev_end) if (prev_end is not None and start_ms > 0 and prev_end > 0) else 0
            last_text = buf_texts[-1]
            ends_cleanly = _ends_sentence(last_text)

            should_break = False
            # 1. 明显静音停顿
            if gap >= int(pause_threshold_ms * 1.8) and buf_len >= 18:
                should_break = True
            elif gap >= pause_threshold_ms and buf_len >= 40 and ends_cleanly:
                should_break = True
            # 2. 明显话题/结构转折词
            elif _starts_with_transition(text) and buf_len >= 65 and ends_cleanly:
                should_break = True
            # 3. 达到舒适阅读长度且在句末
            elif buf_len >= target_para_chars and ends_cleanly:
                should_break = True
            # 4. 超过上限长度保护
            elif buf_len + len(text) > max_para_chars and buf_len >= 90:
                should_break = True

            if should_break:
                flush()
                buf_start = start_ms

        if not buf_texts:
            buf_start = start_ms

        # 若前一段结尾没标点且直接拼接，补逗号或直接连
        if buf_texts and not _ends_sentence(buf_texts[-1]) and buf_texts[-1][-1] not in ("，", "、", "；", "：", ",", ";", ":"):
            if re.match(r"^[A-Za-z0-9]", text) and re.search(r"[A-Za-z0-9]$", buf_texts[-1]):
                buf_texts.append(" ")
            elif item["start_time"] - (prev_end or 0) >= 600:
                buf_texts.append("，")

        buf_texts.append(text)
        buf_len += len(text)
        buf_end = end_ms
        prev_end = end_ms

    flush()

    # 若最后一段过短（< 20字）且与前一段停顿不长，合并回前一段避免孤立尾巴
    if len(paragraphs) >= 2 and len(paragraphs[-1]["text"]) < 20:
        gap_tail = paragraphs[-1]["start_ms"] - paragraphs[-2]["end_ms"]
        if gap_tail < pause_threshold_ms * 1.6 and len(paragraphs[-2]["text"]) + len(paragraphs[-1]["text"]) <= max_para_chars + 40:
            paragraphs[-2]["text"] = paragraphs[-2]["text"] + paragraphs[-1]["text"]
            paragraphs[-2]["end_ms"] = paragraphs[-1]["end_ms"]
            paragraphs.pop()

    return paragraphs


def format_mmss(ms: int) -> str:
    total_sec = max(int(ms // 1000), 0)
    hours, rem = divmod(total_sec, 3600)
    mins, secs = divmod(rem, 60)
    if hours > 0:
        return f"{hours:02d}:{mins:02d}:{secs:02d}"
    return f"{mins:02d}:{secs:02d}"


def format_srt_time(ms: int) -> str:
    ms = max(int(ms), 0)
    hours, rem = divmod(ms, 3600_000)
    mins, rem = divmod(rem, 60_000)
    secs, millis = divmod(rem, 1000)
    return f"{hours:02d}:{mins:02d}:{secs:02d},{millis:03d}"


def render_pure_paragraphs(paragraphs: list[dict[str, Any]]) -> str:
    return "\n\n".join(p["text"].strip() for p in paragraphs if p.get("text", "").strip())


def render_timestamped_paragraphs(paragraphs: list[dict[str, Any]]) -> str:
    lines = []
    for p in paragraphs:
        txt = p.get("text", "").strip()
        if not txt:
            continue
        ts = format_mmss(int(p.get("start_ms") or 0))
        lines.append(f"[{ts}] {txt}")
    return "\n\n".join(lines)


def render_srt(utterances: list[dict[str, Any]], paragraphs: list[dict[str, Any]] | None = None) -> str:
    source = utterances if utterances else [
        {"text": p["text"], "start_time": p.get("start_ms", 0), "end_time": p.get("end_ms", 0)}
        for p in (paragraphs or [])
    ]
    blocks = []
    idx = 1
    for item in source:
        txt = _clean_text(str(item.get("text", "")))
        if not txt:
            continue
        st = int(item.get("start_time") or 0)
        et = int(item.get("end_time") or (st + 2000))
        if et <= st:
            et = st + 1500
        blocks.append(f"{idx}\n{format_srt_time(st)} --> {format_srt_time(et)}\n{txt}")
        idx += 1
    return "\n\n".join(blocks)
