#!/usr/bin/env python3
"""路线 2 的第二步：拿对齐结果当唯一时间轴，生成字幕 + 合成命令 + 偏差报告。

输入是 align.py 产出的 lines.csv / tokens.csv（词级时间是量出来的，不是设计出来的），
输出三样东西：

  subs.ass    逐词/音标/中文 + 底部 chant 卡拉OK（时长取自 tokens.csv）
  build.sh    一条 ffmpeg 命令：把 clips/N.mp4 按槽位裁齐 → 串起来 → 贴字幕 → 混音
  report.md   每句「实测起点 vs 网格起点」的偏差表

为什么不让剪辑软件来拼：槽位时长必须来自测量结果，而不是「看着差不多拖一下」。
画面服从槽位，字幕服从词级时间，音频本来就是母版——三层同一个数据源才不会漂。

用法：
  python3 tools/sync/cuesheet.py --lines out/lines.csv --tokens out/tokens.csv \\
      --audio song.mp3 --clips clips/ --out build/ [--canvas 9:16]
"""

import argparse
import csv
import os
import subprocess
import sys

FPS = 30

# 画布：宽、高、字号系数
CANVAS = {
    "16:9": dict(w=1920, h=1080, word=96, small=42, chant=46, gap=26),
    "9:16": dict(w=1080, h=1920, word=112, small=48, chant=52, gap=30),
}


def ass_time(t: float) -> str:
    if t < 0:
        t = 0.0
    h = int(t // 3600)
    m = int((t % 3600) // 60)
    s = t % 60
    return f"{h}:{m:02d}:{s:05.2f}"


def load_tokens(path: str):
    """{line_idx: [(token, start, end)]}"""
    out = {}
    if not path or not os.path.exists(path):
        return out
    with open(path, newline="", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            idx = int(row["line_idx"])
            out.setdefault(idx, []).append(
                (row["token"], float(row["start"]), float(row["end"]))
            )
    return out


def karaoke_chunks(line_row, tok_times, c):
    """把 chant 切成带 \\kf 的 ASS 串，单位厘秒。"""
    chant = line_row["chant"].strip()
    words = chant.split()
    start, end = float(line_row["start"]), float(line_row["end"])

    if tok_times and len(tok_times) >= len(words):
        spans = [(t[1], t[2]) for t in tok_times[: len(words)]]
    else:  # 没有词级时间就按长度比例铺
        total = sum(len(w) for w in words) or 1
        spans, cursor = [], start
        for w in words:
            d = (end - start) * len(w) / total
            spans.append((cursor, cursor + d))
            cursor += d

    parts = []
    for w, (s, e) in zip(words, spans):
        cs = max(1, int(round((e - s) * 100)))
        parts.append(f"{{\\kf{cs}}}{w} ")
    return "".join(parts).strip()


def write_ass(path, lines, tokens, c, title):
    head = f"""[Script Info]
ScriptType: v4.00+
PlayResX: {c['w']}
PlayResY: {c['h']}
WrapStyle: 2
ScaledBorderAndShadow: yes
Title: {title}

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Word,PingFang SC,{c['word']},&H00FFFFFF,&H00FFFFFF,&H0A1A1A1A,&H64000000,-1,0,0,0,100,100,1,0,1,4,2,8,40,40,{c['gap'] + 10},1
Style: Phon,PingFang SC,{c['small']},&H00FFFFFF,&H00FFFFFF,&H0A1A1A1A,&H64000000,0,0,0,0,100,100,0.5,0,1,3,1.5,8,40,40,{c['gap'] + c['word'] + 26},1
Style: Chant,PingFang SC,{c['chant']},&HD9FFFFFF,&H002563EB,&H0A1A1A1A,&H64000000,-1,0,0,0,100,100,0,0,1,3,2,2,60,60,{c['gap'] + 92},1
Style: ChantZh,PingFang SC,{int(c['chant'] * 0.86)},&H00FFFFFF,&H00FFFFFF,&H0A1A1A1A,&H64000000,0,0,0,0,100,100,0,0,1,3,1.5,2,60,60,{c['gap'] + 40},1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""
    body = []
    for i, row in enumerate(lines):
        start, end = float(row["start"]), float(row["end"])
        # 主词与音标：整句都在，靠前放，避免和后一句的字重叠
        body.append(
            f"Dialogue: 0,{ass_time(start)},{ass_time(end)},Word,,0,0,0,,{row['word']}"
        )
        body.append(
            f"Dialogue: 0,{ass_time(start)},{ass_time(end)},Phon,,0,0,0,,"
            f"{row['ipa']}  {row['zh']}"
        )
        body.append(
            f"Dialogue: 0,{ass_time(start)},{ass_time(end)},Chant,,0,0,0,,"
            f"{karaoke_chunks(row, tokens.get(i), c)}"
        )
        body.append(
            f"Dialogue: 0,{ass_time(start)},{ass_time(end)},ChantZh,,0,0,0,,{row['chant_zh']}"
        )
    with open(path, "w", encoding="utf-8") as f:
        f.write(head + "\n".join(body) + "\n")


_LIBASS_CACHE = {}


def _duration(path) -> float:
    """音轨真实时长，用来把画面收到一模一样长。"""
    try:
        out = subprocess.run(
            ["ffprobe", "-v", "error", "-show_entries", "format=duration",
             "-of", "csv=p=0", path],
            capture_output=True, text=True, timeout=20,
        ).stdout.strip()
        return float(out)
    except Exception:
        return 0.0


def _has_libass() -> bool:
    """本机 ffmpeg 是否带 libass（Homebrew 精简构建通常没有，烧不了字幕）。"""
    if "v" in _LIBASS_CACHE:
        return _LIBASS_CACHE["v"]
    ok = False
    try:
        out = subprocess.run(
            ["ffmpeg", "-hide_banner", "-filters"],
            capture_output=True, text=True, timeout=20,
        ).stdout
        ok = any(
            line.split()[1] in ("subtitles", "ass")
            for line in out.splitlines()
            if len(line.split()) > 2 and "->" in line
        )
    except Exception:
        ok = False
    _LIBASS_CACHE["v"] = ok
    return ok


def write_srt(path, lines):
    """SRT：剪映可直接导入（ASS 它不认）。一槽一条字幕，四行内容。"""
    def ts(t):
        ms = int(round(float(t) * 1000))
        h, ms = divmod(ms, 3600000)
        m, ms = divmod(ms, 60000)
        s, ms = divmod(ms, 1000)
        return f"{h:02d}:{m:02d}:{s:02d},{ms:03d}"

    out = []
    for i, row in enumerate(lines, 1):
        out.append(
            f"{i}\n{ts(row['start'])} --> {ts(row['end'])}\n"
            f"{row['word']}\n{row['ipa']}  {row['zh']}\n"
            f"{row['chant']}\n{row['chant_zh']}\n"
        )
    with open(path, "w", encoding="utf-8") as f:
        f.write("\n".join(out))


def write_cues_json(path, lines, tokens, c):
    """给 Remotion / 自研渲染器的数据源：一条时间轴，四层各自逐词时间。"""
    import json

    cues = []
    for i, row in enumerate(lines):
        cues.append({
            "index": i,
            "word": row["word"],
            "ipa": row["ipa"],
            "zh": row["zh"],
            "chant": row["chant"],
            "chantZh": row["chant_zh"],
            "start": round(float(row["start"]), 3),
            "end": round(float(row["end"]), 3),
            "tokens": tokens.get(i, []),
        })
    payload = {
        "canvas": {"width": c["w"], "height": c["h"], "fps": FPS},
        "cues": cues,
    }
    with open(path, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, indent=2)


def write_build_script(path, lines, c, audio, clips_dir, subs, out_mp4):
    """生成可执行的 ffmpeg 合成脚本（一槽一素材，槽位时长来自测量）。"""
    n = len(lines)
    inputs = []
    for i in range(n):
        inputs.append(f'  -i "{os.path.join(clips_dir, str(i + 1) + ".mp4")}" \\')
    inputs.append(f'  -i "{audio}" \\')

    filters, labels = [], []
    audio_dur = _duration(audio) or max(float(r["end"]) for r in lines)
    for i, row in enumerate(lines):
        # 每张卡从自己这句开口，一直保持到下一句开口（原片就是整段保持，不是按句子断开）
        start = float(row["start"])
        nxt = float(lines[i + 1]["start"]) if i + 1 < n else audio_dur
        dur = max(0.1, nxt - start)
        filters.append(
            f"[{i}:v]scale={c['w']}:{c['h']}:force_original_aspect_ratio=decrease,"
            f"pad={c['w']}:{c['h']}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps={FPS},"
            f"tpad=stop_mode=clone:stop_duration={dur + 1:.3f},trim=0:{dur:.3f},"
            f"setpts=PTS-STARTPTS[v{i}]"
        )
        labels.append(f"[v{i}]")
    filters.append("".join(labels) + f"concat=n={n}:v=1:a=0[vc]")
    # 画面严格对齐音频长度（槽位取整会多出半帧，不能靠 -shortest 兜底）
    if audio_dur:
        filters.append(
            f"[vc]trim=0:{audio_dur:.3f},setpts=PTS-STARTPTS[vtrim]"
        )
        tail = "[vtrim]"
    else:
        tail = "[vc]"
    if _has_libass():
        # libass 对中文路径敏感，统一在 build/ 里以相对文件名引用
        filters.append(f"{tail}subtitles={os.path.basename(subs)}[vout]")
    else:
        filters.append(f"{tail}null[vout]")

    input_block = "\n".join(inputs)
    filter_block = ";\n".join(filters)

    script = f"""#!/usr/bin/env bash
# 由 tools/sync/cuesheet.py 生成，请勿手改。
# 槽位时长来自 lines.csv 的实测时间，画面服从槽位、字幕服从词级时间。
set -euo pipefail
cd "$(dirname "$0")"

ffmpeg -y \\
{input_block}
  -filter_complex "\\
{filter_block}" \\
  -map "[vout]" -map {n}:a \\
  -c:v libx264 -crf 19 -preset medium -pix_fmt yuv420p \\
  -c:a aac -b:a 192k -ar 44100 \\
  -af "loudnorm=I=-14:TP=-1.5:LRA=11" \\
  -movflags +faststart \\
  "{out_mp4}"

echo "done: {out_mp4}"
"""
    with open(path, "w", encoding="utf-8") as f:
        f.write(script)
    os.chmod(path, 0o755)


def write_report(path, lines, slot):
    rows, worst = [], 0.0
    for i, row in enumerate(lines):
        actual = float(row["start"])
        grid = i * slot
        dev = (actual - grid) * 1000
        worst = max(worst, abs(dev))
        rows.append(
            f"| {i + 1} | {row['word']} | {actual:.3f} | {grid:.3f} | {dev:+.0f} | "
            f"{'OK' if abs(dev) <= 33 else '**超差**'} |"
        )
    head = (
        "# 同步偏差报告\n\n"
        f"槽位 {slot:.2f}s，容差 ±33ms（1 帧 @30fps）。\n\n"
        "| # | 词 | 实测起点 | 网格起点 | 偏差(ms) | 判定 |\n"
        "|---|---|---|---|---|---|\n"
    )
    foot = (
        f"\n最大偏差 **{worst:.0f}ms**。"
        "偏差来自音频本身（模型唱的自由节奏），不是剪辑误差——"
        "所以画面槽位必须用实测值，不能用网格值硬切。\n"
    )
    with open(path, "w", encoding="utf-8") as f:
        f.write(head + "\n".join(rows) + foot)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--lines", required=True)
    ap.add_argument("--tokens", default="")
    ap.add_argument("--audio", required=True)
    ap.add_argument("--clips", required=True)
    ap.add_argument("--out", default="build")
    ap.add_argument("--canvas", default="16:9", choices=list(CANVAS))
    ap.add_argument("--slot", type=float, default=0.0, help="设计网格时长，仅用于报告")
    ap.add_argument("--title", default="typenow-sync")
    args = ap.parse_args()

    with open(args.lines, newline="", encoding="utf-8") as f:
        lines = list(csv.DictReader(f))
    if not lines:
        print("lines.csv 为空", file=sys.stderr)
        return 2

    os.makedirs(args.out, exist_ok=True)
    c = CANVAS[args.canvas]
    tokens = load_tokens(args.tokens)

    subs = os.path.join(args.out, "subs.ass")
    write_ass(subs, lines, tokens, c, args.title)
    srt = os.path.join(args.out, "subs.srt")
    write_srt(srt, lines)
    cues = os.path.join(args.out, "cues.json")
    write_cues_json(cues, lines, tokens, c)

    out_mp4 = os.path.join(args.out, "final.mp4")
    script = os.path.join(args.out, "build.sh")
    # build.sh 会 cd 到自己的目录，素材路径必须先转绝对路径
    write_build_script(
        script, lines, c,
        os.path.abspath(args.audio),
        os.path.abspath(args.clips),
        subs, os.path.abspath(out_mp4),
    )

    slot = args.slot or sum(float(r["end"]) - float(r["start"]) for r in lines) / len(lines)
    write_report(os.path.join(args.out, "report.md"), lines, slot)

    total = max(float(r["end"]) for r in lines) - min(float(r["start"]) for r in lines)
    print(f"句子 {len(lines)} 条，时间轴 {total:.2f}s，画布 {args.canvas}")
    print(f"字幕  {subs}")
    print(f"合成  bash {script}")
    print(f"报告  {os.path.join(args.out, 'report.md')}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
