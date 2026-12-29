import hashlib
import json
import os
import tempfile
import threading
import time
from typing import Callable, Dict, List, Optional

from audio_splitter import extract_mono_16k_wav

SPEAKER_PALETTE = [
    ("#3b82f6", "老师"),
    ("#f59e0b", "学生"),
    ("#10b981", "说话人3"),
    ("#a855f7", "说话人4"),
    ("#ec4899", "说话人5"),
    ("#06b6d4", "说话人6"),
]


class ASREngine:
    def __init__(self):
        self._model = None
        self._lock = threading.Lock()
        self._loaded = False

    @property
    def is_loaded(self) -> bool:
        return self._loaded

    def _ensure_model(self, progress_cb: Optional[Callable[[int, str], None]] = None):
        if self._model is not None:
            return self._model
        with self._lock:
            if self._model is not None:
                return self._model
            if progress_cb:
                progress_cb(20, "正在加载本地语音识别与声纹分离模型（首次约需几秒）...")
            import torch
            torch.backends.mkldnn.enabled = False
            from funasr import AutoModel

            self._model = AutoModel(
                model="paraformer-zh",
                vad_model="fsmn-vad",
                punc_model="ct-punc",
                spk_model="cam++",
                device="cpu",
                disable_update=True,
                disable_pbar=True,
            )
            self._loaded = True
            return self._model

    @staticmethod
    def _cache_file(
        video_path: str,
        cache_dir: str,
        num_speakers: int,
        start_sec: Optional[float] = None,
        end_sec: Optional[float] = None,
    ) -> str:
        st = os.stat(video_path)
        s_tag = f"{start_sec:.2f}" if start_sec is not None else "full"
        e_tag = f"{end_sec:.2f}" if end_sec is not None else "full"
        raw = f"asr_v1:{video_path}:{st.st_size}:{st.st_mtime_ns}:{num_speakers}:{s_tag}:{e_tag}"
        key = hashlib.sha1(raw.encode("utf-8")).hexdigest()
        return os.path.join(cache_dir, f"asr_{key}.json")

    def get_cached(
        self,
        video_path: str,
        cache_dir: str,
        num_speakers: int = 2,
        start_sec: Optional[float] = None,
        end_sec: Optional[float] = None,
    ) -> Optional[Dict]:
        cpath = self._cache_file(video_path, cache_dir, num_speakers, start_sec, end_sec)
        if os.path.exists(cpath):
            try:
                with open(cpath, "r", encoding="utf-8") as f:
                    return json.load(f)
            except Exception:
                return None
        return None

    def save_cached(
        self,
        video_path: str,
        cache_dir: str,
        num_speakers: int,
        data: Dict,
        start_sec: Optional[float] = None,
        end_sec: Optional[float] = None,
    ):
        os.makedirs(cache_dir, exist_ok=True)
        cpath = self._cache_file(video_path, cache_dir, num_speakers, start_sec, end_sec)
        with open(cpath, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, indent=2)

    def analyze(
        self,
        video_path: str,
        cache_dir: str,
        num_speakers: int = 2,
        start_sec: Optional[float] = None,
        end_sec: Optional[float] = None,
        force: bool = False,
        progress_cb: Optional[Callable[[int, str], None]] = None,
    ) -> Dict:
        def report(pct: int, msg: str):
            if progress_cb:
                progress_cb(pct, msg)

        if not force:
            cached = self.get_cached(video_path, cache_dir, num_speakers, start_sec, end_sec)
            if cached is not None:
                report(100, "已从本地缓存快速载入字幕与说话人结果")
                return cached

        t0 = time.time()
        report(8, "正在从视频中提取 16kHz 语音轨道...")
        tmp_fd, tmp_wav = tempfile.mkstemp(prefix="dualtrack_asr_", suffix=".wav")
        os.close(tmp_fd)

        try:
            extract_mono_16k_wav(video_path, tmp_wav, start_sec=start_sec, end_sec=end_sec)
            model = self._ensure_model(progress_cb=report)

            report(45, "正在识别字幕并按音色分离说话人（本地离线运行）...")
            gen_kwargs = {
                "input": tmp_wav,
                "batch_size_s": 300,
            }
            if num_speakers and num_speakers > 0:
                gen_kwargs["preset_spk_num"] = int(num_speakers)

            res = model.generate(**gen_kwargs)
            report(88, "正在整理字幕时间轴与说话人分段...")

            offset = float(start_sec or 0.0)
            raw_sentences = []
            for item in res or []:
                for s in item.get("sentence_info", []):
                    text = (s.get("text") or "").strip()
                    st_ms = float(s.get("start", 0))
                    ed_ms = float(s.get("end", 0))
                    spk = int(s.get("spk", 0))
                    if ed_ms <= st_ms:
                        continue
                    raw_sentences.append({
                        "start": round(offset + st_ms / 1000.0, 3),
                        "end": round(offset + ed_ms / 1000.0, 3),
                        "spk": spk,
                        "text": text,
                    })

            # Normalize speaker IDs in order of first appearance (0, 1, ...)
            raw_sentences.sort(key=lambda x: (x["start"], x["end"]))
            spk_remap: Dict[int, int] = {}
            segments: List[Dict] = []
            for idx, seg in enumerate(raw_sentences):
                raw_spk = seg["spk"]
                if raw_spk not in spk_remap:
                    spk_remap[raw_spk] = len(spk_remap)
                segments.append({
                    "id": idx,
                    "start": seg["start"],
                    "end": seg["end"],
                    "spk": spk_remap[raw_spk],
                    "text": seg["text"],
                    "source": "ai",
                })

            # Ensure at least num_speakers entries in speakers metadata (default 2: 老师 & 学生)
            total_spks = max(len(spk_remap), num_speakers if num_speakers > 0 else 2)
            speakers = []
            for sid in range(total_spks):
                color, default_name = SPEAKER_PALETTE[sid % len(SPEAKER_PALETTE)]
                if sid >= len(SPEAKER_PALETTE):
                    default_name = f"说话人{sid + 1}"
                speakers.append({
                    "id": sid,
                    "name": default_name,
                    "color": color,
                })

            result = {
                "video_path": video_path,
                "num_speakers": num_speakers,
                "range_start": start_sec,
                "range_end": end_sec,
                "elapsed_sec": round(time.time() - t0, 2),
                "speakers": speakers,
                "segments": segments,
            }
            self.save_cached(video_path, cache_dir, num_speakers, result, start_sec, end_sec)
            report(100, f"识别完成！共 {len(segments)} 句字幕，耗时 {result['elapsed_sec']} 秒")
            return result
        finally:
            if os.path.exists(tmp_wav):
                try:
                    os.remove(tmp_wav)
                except Exception:
                    pass
