#!/usr/bin/env python3
"""
给「视频课时重新打时间码」用的本地 ASR 探针。

为什么单独放一个 python 文件：JS 侧只负责抽音频、匹配句子、写库；
ASR 依赖 faster-whisper（pip 装、带模型缓存），用子进程隔离，
跑在专用 venv 里，不污染仓库的 node 依赖。

用法：
  HF_HOME=/tmp/hf HF_ENDPOINT=https://hf-mirror.com \
  /tmp/asr39/bin/python scripts/lib/asr_words.py <audio.wav> [model]

输出（stdout，一行 JSON）：
  {"model":"small.en","duration":123.4,"segments":[{"start":1.2,"end":3.4,"text":"...","words":[{"w":"Hi","s":1.2,"e":1.5}]}]}
"""
import json, os, sys
from faster_whisper import WhisperModel

wav = sys.argv[1]
size = sys.argv[2] if len(sys.argv) > 2 else os.environ.get("ASR_MODEL", "small.en")

threads = int(os.environ.get("ASR_THREADS", "4"))
model = WhisperModel(size, device="cpu", compute_type="int8", cpu_threads=threads)
segments, info = model.transcribe(
    wav,
    language="en",
    beam_size=5,
    word_timestamps=True,
    # 关 VAD：这批视频里音乐段很多，VAD 会把整段丢掉，而我们需要
    # 「这句台词到底在几秒」的连续覆盖；噪声段由后面的文本匹配过滤。
    vad_filter=False,
    condition_on_previous_text=False,
)

out = {"model": size, "duration": info.duration, "segments": []}
for s in segments:
    out["segments"].append(
        {
            "start": round(s.start, 3),
            "end": round(s.end, 3),
            "text": s.text.strip(),
            "words": [
                {"w": w.word, "s": round(w.start, 3), "e": round(w.end, 3)}
                for w in (s.words or [])
            ],
        }
    )
print(json.dumps(out, ensure_ascii=False))
