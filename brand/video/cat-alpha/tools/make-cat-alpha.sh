#!/usr/bin/env bash
# 把视频里的主体（猫）抠出来，输出带透明通道的 .mov
# 用法: bash brand/video/cat-alpha/tools/make-cat-alpha.sh <源视频> [输出目录]
# 依赖: ffmpeg、swift（macOS 自带）、macOS 14+ 的 Vision 前景分割
set -euo pipefail

SRC="${1:?用法: make-cat-alpha.sh <源视频> [输出目录]}"
HERE="$(cd "$(dirname "$0")" && pwd)"
OUT="${2:-$(cd "$HERE/.." && pwd)}"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
mkdir -p "$WORK/in" "$WORK/masked" "$OUT"

FPS="$(ffprobe -v error -select_streams v:0 -show_entries stream=r_frame_rate -of csv=p=0 "$SRC" | awk -F/ '{printf "%d", $1/$2}')"

echo "[1/4] 抽帧 → $WORK/in"
ffmpeg -v error -i "$SRC" -vsync 0 -y "$WORK/in/%05d.png"

echo "[2/4] 逐帧抠主体（Vision 前景蒙版）"
swift "$HERE/mask-frames.swift" "$WORK/in" "$WORK/masked"

echo "[3/4] 编码 ProRes 4444（剪辑软件用）"
ffmpeg -v error -y -framerate "$FPS" -i "$WORK/masked/%05d.png" \
  -c:v prores_ks -profile:v 4444 -pix_fmt yuva444p10le -qscale:v 9 -vendor apl0 \
  "$OUT/cat-alpha-prores4444.mov"

echo "[4/4] 编码 HEVC alpha（体积小，Keynote/Safari/iOS 用）"
ffmpeg -v error -y -framerate "$FPS" -i "$WORK/masked/%05d.png" \
  -c:v hevc_videotoolbox -alpha_quality 0.9 -tag:v hvc1 -allow_sw 1 \
  "$OUT/cat-alpha-hevc.mov"

echo "完成：$OUT"
ls -lh "$OUT"/*.mov | awk '{print "  " $5, $9}'
