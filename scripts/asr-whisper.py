#!/usr/bin/env python3
"""本机 Whisper 转写（mlx-whisper），替代 DashScope 的 paraformer-v2。

为什么要它：百炼账户欠费后 `transcribe` 直接报 `Arrearage`，整条建课流水线停在
转写这一步，而转码与上传 CDN 都还是好的。换成本机推理后不依赖任何账号余额。

输出形状和 DashScope 转写结果一致（media-pipeline.ts 的 AsrTranscript）：
  {"sentences": [{"text": "...", "begin_time": 0, "end_time": 1234}, ...]}
begin_time / end_time 单位是毫秒。下游只用句级时间（词级时间由静音边界重算），
所以这里取 whisper 的 segment 边界即可。

用法：
  python3 scripts/asr-whisper.py <音频文件> [模型仓库]
  python3 scripts/asr-whisper.py episode.mp3 mlx-community/whisper-large-v3-turbo
"""

import json
import sys

DEFAULT_MODEL = "mlx-community/whisper-large-v3-turbo"


def main() -> int:
    if len(sys.argv) < 2:
        print("用法: asr-whisper.py <音频文件> [模型仓库]", file=sys.stderr)
        return 2

    audio = sys.argv[1]
    model = sys.argv[2] if len(sys.argv) > 2 else DEFAULT_MODEL

    # 延迟 import：--help 之类的误用时不需要加载模型框架。
    import mlx_whisper

    result = mlx_whisper.transcribe(
        audio,
        path_or_hf_repo=model,
        language="en",
        # 动画片一集里角色多、音色跳，开上一句当上下文会把上一句的人名带进下一句。
        condition_on_previous_text=False,
        word_timestamps=False,
        verbose=None,
    )

    sentences = []
    for seg in result.get("segments", []):
        text = (seg.get("text") or "").strip()
        if not text:
            continue
        sentences.append(
            {
                "text": text,
                "begin_time": int(round(float(seg["start"]) * 1000)),
                "end_time": int(round(float(seg["end"]) * 1000)),
            }
        )

    json.dump({"sentences": sentences}, sys.stdout, ensure_ascii=False)
    return 0


if __name__ == "__main__":
    sys.exit(main())
