#!/usr/bin/env python3
"""
与 `asr_words.py` 同形状的本地 ASR 探针，走 **MLX** 后端（Apple Silicon）。

为什么再写一份：`asr_words.py` 依赖 faster-whisper（CTranslate2），模型要从
HuggingFace 拉。这台机器上 huggingface.co 与 hf-mirror 都不通，但已经有一份
MLX 格式的 whisper-large-v3-turbo 权重（转写建课管线用的同一份）。
两边输出必须逐字段一致，重对齐脚本才能在两者之间无缝切换：

  {"model":"...","duration":123.4,"segments":[{"start":1.2,"end":3.4,"text":"...","words":[{"w":"Hi","s":1.2,"e":1.5}]}]}

用法：
  /tmp/asrenv/bin/python scripts/lib/asr_words_mlx.py <audio.wav> [mlx模型目录]

环境变量：
  ASR_MLX_MODEL  模型目录（默认 /tmp/whisper-mlx）
"""
import json
import sys
import wave

import mlx_whisper

wav = sys.argv[1]
model = sys.argv[2] if len(sys.argv) > 2 else "/tmp/whisper-mlx"

with wave.open(wav, "rb") as f:
    duration = f.getnframes() / float(f.getframerate())

result = mlx_whisper.transcribe(
    wav,
    path_or_hf_repo=model,
    language="en",
    word_timestamps=True,
    # 与 faster-whisper 那份保持一致：不带上文，避免上一句的人名被带进下一句。
    condition_on_previous_text=False,
)


def pick(obj, key):
    """mlx 返回的可能是 dict 也可能是 namedtuple，两种都取。"""
    return obj[key] if isinstance(obj, dict) else getattr(obj, key)


segments = []
for s in result.get("segments", []):
    words = []
    for w in pick(s, "words") or []:
        words.append(
            {
                "w": pick(w, "word"),
                "s": round(float(pick(w, "start")), 3),
                "e": round(float(pick(w, "end")), 3),
            }
        )
    segments.append(
        {
            "start": round(float(pick(s, "start")), 3),
            "end": round(float(pick(s, "end")), 3),
            "text": str(pick(s, "text")).strip(),
            "words": words,
        }
    )

print(json.dumps({"model": model, "duration": round(duration, 3), "segments": segments}, ensure_ascii=False))
