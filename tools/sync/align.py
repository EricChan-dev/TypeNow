#!/usr/bin/env python3
"""路线 2 的第一步：把「应该唱的歌词」钉到「模型实际唱出来的音频」上。

为什么要有它：路线 2 的音乐是模型一次性唱完的，唱到第几秒开口不受我们控制。
所以不能先定时间轴再往上贴音频，只能反过来——拿音频当母版，量出每个词的
真实时刻，再让画面和字幕服从这份测量结果。

两种量法，自动降级：
  1. 有 mlx-whisper（词级时间戳）：直接拿词边界，再用 DP 对齐纠错音。
  2. 没有 mlx-whisper：用静音切分出声段，词在声段内按长度比例分配。
     静音都切不出来（配乐很满）时退回整段等分，并在 stderr 警告。

用法：
  python3 tools/sync/align.py --audio song.mp3 --lyrics lyrics.csv --out out/
  python3 tools/sync/align.py --audio song.mp3 --lyrics lyrics.csv --out out/ \\
      --model mlx-community/whisper-large-v3-turbo

lyrics.csv 每行一句，列固定（表头必须有）：
  word,ipa,zh,chant,chant_zh
  Fridge,/frɪdʒ/,冰箱,"This is a fridge, fridge, fridge",这是一台冰箱

产出：
  out/tokens.csv  逐词时间（line_idx,token,start,end,source）
  out/lines.csv   逐句时间（start/end 取该句第一个到最后一个词）
"""

import argparse
import csv
import os
import re
import subprocess
import sys

DEFAULT_MODEL = "mlx-community/whisper-large-v3-turbo"

# 认字用：去掉标点、统一小写，只留字母和撇号（whisper 会把 fridge 听成 bridge）
_NORM_RE = re.compile(r"[^a-z']")


def norm(token: str) -> str:
    return _NORM_RE.sub("", token.lower())


def to_wav(src: str, dst: str) -> None:
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-i", src, "-ac", "1", "-ar", "16000", dst],
        check=True,
    )


def duration_of(path: str) -> float:
    out = subprocess.run(
        [
            "ffprobe",
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "csv=p=0",
            path,
        ],
        capture_output=True,
        text=True,
        check=True,
    ).stdout.strip()
    return float(out)


def transcribe_words(wav: str, model: str):
    """返回 [(word, start, end)]；没有 mlx-whisper 时返回 None。"""
    try:
        import mlx_whisper
    except ImportError:
        return None

    result = mlx_whisper.transcribe(
        wav,
        path_or_hf_repo=model,
        language="en",
        condition_on_previous_text=False,
        word_timestamps=True,
        verbose=None,
    )
    words = []
    for seg in result.get("segments", []):
        for w in seg.get("words", []) or []:
            text = (w.get("word") or "").strip()
            if text and w.get("start") is not None:
                words.append((text, float(w["start"]), float(w["end"])))
    return words


def merge_spans(spans, max_gap: float):
    """把间隔小于 max_gap 的声段并成一句。

    句内的逗号停顿通常 0.3–0.5s，句与句之间 1s 以上；不合并的话一句会被切成
    好几段，声段数永远对不上歌词行数。
    """
    merged = []
    for s in spans:
        if merged and s[0] - merged[-1][1] <= max_gap:
            merged[-1] = (merged[-1][0], s[1])
        else:
            merged.append(s)
    return merged


def attribute_to_lines(spans, counts):
    """声段数对得上就一一对应；对不上就按词量在「有声时间」里按比例切。"""
    if len(spans) == len(counts):
        return spans

    speech = sum(e - s for s, e in spans)
    total = sum(counts) or 1
    out, cursor = [], 0.0
    for c in counts:
        want = speech * c / total
        start, acc, end = None, 0.0, cursor
        for s, e in spans:
            if e <= cursor:
                continue
            seg_start = max(s, cursor)
            if start is None:
                start = seg_start
            acc += e - seg_start
            end = e
            cursor = e
            if acc >= want:
                break
        out.append((start if start is not None else 0.0, end))
    return out


def speech_spans(wav: str, noise_db: int = 35, min_gap: float = 0.3):
    """用 silencedetect 切出声段；切不出来就返回整段。"""
    total = duration_of(wav)
    proc = subprocess.run(
        [
            "ffmpeg",
            "-hide_banner",
            "-i",
            wav,
            "-af",
            f"silencedetect=noise=-{noise_db}dB:d={min_gap}",
            "-f",
            "null",
            "-",
        ],
        capture_output=True,
        text=True,
    )
    starts = [float(m) for m in re.findall(r"silence_start: ([\d.]+)", proc.stderr)]
    ends = [float(m) for m in re.findall(r"silence_end: ([\d.]+)", proc.stderr)]

    spans, cursor = [], 0.0
    for s in starts:
        if s > cursor + 0.05:
            spans.append((cursor, s))
        cursor = s
        # 剪切误差：让 cursor 跳到对应 silence_end（按顺序配对）
        if ends:
            cursor = ends.pop(0)
    if total > cursor + 0.05:
        spans.append((cursor, total))
    return spans or [(0.0, total)]


def dp_align(expected, heard):
    """全局对齐：expected 是歌词词，heard 是听出来的词。

    返回与 expected 等长的列表，元素为 (heard_index | None, cost)。
    """
    n, m = len(expected), len(heard)
    INF = float("inf")
    dp = [[INF] * (m + 1) for _ in range(n + 1)]
    bt = [[None] * (m + 1) for _ in range(n + 1)]
    dp[0][0] = 0.0

    for i in range(n + 1):
        row = dp[i]
        for j in range(m + 1):
            base = row[j]
            if base == INF:
                continue
            if i < n and j < m:
                cost = 0.0 if expected[i] == heard[j][0] else 1.2
                if base + cost < dp[i + 1][j + 1]:
                    dp[i + 1][j + 1] = base + cost
                    bt[i + 1][j + 1] = "match"
            if i < n and base + 1.0 < dp[i + 1][j]:
                dp[i + 1][j] = base + 1.0
                bt[i + 1][j] = "del"
            if j < m and base + 1.0 < dp[i][j + 1]:
                dp[i][j + 1] = base + 1.0
                bt[i][j + 1] = "ins"

    out = [None] * n
    i, j = n, m
    while i > 0 or j > 0:
        step = bt[i][j]
        if step == "match":
            out[i - 1] = j - 1
            i, j = i - 1, j - 1
        elif step == "del":
            out[i - 1] = None
            i -= 1
        elif step == "ins":
            j -= 1
        else:  # 不应该发生
            break
    return out


def interpolate_missing(times, weights):
    """没对上时间的词，按邻居锚点 + 词长比例插值。"""
    known = [k for k, t in enumerate(times) if t is not None]
    if not known:
        return times
    for k in range(len(times)):
        if times[k] is not None:
            continue
        left = max((i for i in known if i < k), default=None)
        right = min((i for i in known if i > k), default=None)
        if left is None:
            a = times[right][0] - 0.0
            span = max(times[right][0] - 0.0, 0.001)
            share = sum(weights[max(0, right - 1) : k]) / max(
                sum(weights[max(0, right - 1) : right + 1]), 1e-6
            )
            start = max(0.0, times[right][0] - span * share)
            times[k] = (start, times[right][0])
        elif right is None:
            prev_end = times[left][1]
            share = sum(weights[left + 1 : k + 1]) / max(sum(weights[left + 1 :]), 1e-6)
            end = prev_end + 2.0 * share
            times[k] = (prev_end, end)
        else:
            gap = times[right][0] - times[left][1]
            total_w = sum(weights[left + 1 : right])
            done = sum(weights[left + 1 : k])
            start = times[left][1] + gap * (done / total_w)
            end = start + gap * (weights[k] / total_w)
            times[k] = (start, end)
    return times


def distribute_over_span(tokens, span):
    """没有词级时间时，把一句按长度比例铺进声段。"""
    start, end = span
    total = max(sum(len(t) for t in tokens), 1)
    times, cursor = [], start
    for t in tokens:
        d = (end - start) * len(t) / total
        times.append((cursor, cursor + d))
        cursor += d
    return times


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--audio", required=True)
    ap.add_argument("--lyrics", required=True)
    ap.add_argument("--out", default="out")
    ap.add_argument("--model", default=DEFAULT_MODEL)
    args = ap.parse_args()

    os.makedirs(args.out, exist_ok=True)
    wav = os.path.join(args.out, "_align.wav")
    to_wav(args.audio, wav)
    total = duration_of(wav)

    with open(args.lyrics, newline="", encoding="utf-8") as f:
        lines = list(csv.DictReader(f))
    if not lines:
        print("歌词为空", file=sys.stderr)
        return 2

    expected, owner = [], []  # 展平所有词，记录属于哪一句
    per_line_tokens = []
    for idx, row in enumerate(lines):
        toks = [t for t in re.split(r"\s+", row["chant"].strip()) if t]
        per_line_tokens.append(toks)
        for t in toks:
            expected.append(norm(t))
            owner.append(idx)

    heard = transcribe_words(wav, args.model)
    times = [None] * len(expected)
    source = ["?"] * len(expected)

    if heard:
        heard_norm = [(norm(w), s, e) for w, s, e in heard if norm(w)]
        mapping = dp_align([e for e in expected], [h[0] for h in heard_norm])
        for k, j in enumerate(mapping):
            if j is not None:
                times[k] = (heard_norm[j][1], heard_norm[j][2])
                source[k] = "heard"
        times = interpolate_missing(times, [len(t) for t in expected])
        for k in range(len(times)):
            if source[k] == "?":
                source[k] = "interp"
        mode = "whisper 词级对齐 + DP 纠错"
    else:
        # 句内逗号停顿 < 0.7s，句间 > 1s；先合并再分配，否则一句会被切成几段
        spans = merge_spans(speech_spans(wav), max_gap=0.7)
        counts = [sum(len(t) for t in toks) for toks in per_line_tokens]
        if len(spans) != len(lines):
            print(
                f"[warn] 合并后仍得到 {len(spans)} 个声段、{len(lines)} 句歌词，"
                "改为按词量在有声时间里比例切分。想要词级精度请安装 mlx-whisper。",
                file=sys.stderr,
            )
        span_list = attribute_to_lines(spans, counts)
        k = 0
        for line_idx, toks in enumerate(per_line_tokens):
            for t, span in zip(toks, distribute_over_span(toks, span_list[line_idx])):
                times[k] = span
                source[k] = "silence"
                k += 1
        mode = "静音切分 + 长度比例" if heard is None else ""

    tokens_path = os.path.join(args.out, "tokens.csv")
    with open(tokens_path, "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["line_idx", "token", "start", "end", "source"])
        for k, (tok, (s, e)) in enumerate(zip(expected, times)):
            w.writerow([owner[k], tok, f"{s:.3f}", f"{e:.3f}", source[k]])

    lines_path = os.path.join(args.out, "lines.csv")
    with open(lines_path, "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(
            ["idx", "word", "ipa", "zh", "chant", "chant_zh", "start", "end", "source"]
        )
        for line_idx, row in enumerate(lines):
            ks = [k for k, o in enumerate(owner) if o == line_idx]
            s = min(times[k][0] for k in ks)
            e = max(times[k][1] for k in ks)
            src = "heard" if all(source[k] == "heard" for k in ks) else source[ks[0]]
            w.writerow(
                [
                    line_idx + 1,
                    row["word"],
                    row["ipa"],
                    row["zh"],
                    row["chant"],
                    row["chant_zh"],
                    f"{s:.3f}",
                    f"{e:.3f}",
                    src,
                ]
            )

    print(f"对齐方式：{mode}")
    print(f"音频总长：{total:.3f}s")
    print(f"输出：{tokens_path}")
    print(f"输出：{lines_path}")
    missing = sum(1 for s in source if s == "interp")
    if missing:
        print(f"[note] {missing} 个词没直接对到，已按邻居插值", file=sys.stderr)
    os.remove(wav)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
