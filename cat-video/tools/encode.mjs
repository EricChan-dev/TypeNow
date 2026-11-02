// 帧 → VP9(alpha) WebM，附 Opus 音轨
import { execFileSync } from "node:child_process";
import fs from "node:fs";

const FR = "cat-video/frames/f%05d.png";
const AUD = "cat-video/build/audio.wav";
const OUT = "cat-video/tuxedo-cat-60s-alpha.webm";

const args = [
  "-y", "-hide_banner", "-loglevel", "warning",
  "-framerate", "30", "-i", FR,
  "-i", AUD,
  "-c:v", "libvpx-vp9",
  "-pix_fmt", "yuva420p",     // ← alpha 通道
  "-crf", "30", "-b:v", "0",
  "-row-mt", "1", "-cpu-used", "2",
  "-auto-alt-ref", "0", "-lag-in-frames", "0",
  "-c:a", "libopus", "-b:a", "112k",
  "-shortest",
  OUT,
];
console.log("编码中…");
execFileSync("ffmpeg", args, { stdio: "inherit" });
const kb = fs.statSync(OUT).size / 1024;
console.log(`完成 ${OUT}  ${(kb / 1024).toFixed(1)} MB`);
