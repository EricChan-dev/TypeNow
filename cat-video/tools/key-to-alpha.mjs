#!/usr/bin/env node
// 绿幕/纯色底 → 真 alpha 视频。用法：
//   node cat-video/tools/key-to-alpha.mjs 输入.mp4 [--key auto|00B140] [--sim 0.24] [--blend 0.08]
//                                         [--feather 0.8] [--tighten 1.35] [--out 输出.webm]
// 会同时输出 .webm（VP9+alpha，web 用）和 .mov（ProRes 4444 带 alpha，剪辑软件用）。
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const argv = process.argv.slice(2);
const input = argv[0];
if (!input || input.startsWith("--")) {
  console.error("用法: node key-to-alpha.mjs 输入.mp4 [--key auto] [--sim 0.24] [--blend 0.08] [--out out.webm]");
  process.exit(1);
}
const opt = (k, d) => {
  const i = argv.indexOf("--" + k);
  return i > 0 ? argv[i + 1] : d;
};

const key = opt("key", "auto");
const sim = opt("sim", "auto");        // 颜色相似度阈值：越大抠得越狠；auto 会自动扫
const blend = opt("blend", "0.08");   // 边缘过渡
const feather = opt("feather", "0.8"); // 遮罩羽化（px）
const tighten = opt("tighten", "1.35"); // 遮罩对比：把半透明边压成 0/255，去绿边
const out = opt("out", null);

/* ---------- 1. 自动取底色：看左上角 12×12 的平均色 ---------- */
function probeCornerColor(file) {
  // 抽一帧、缩到 64×36、读原始 RGB
  const raw = execFileSync(
    "ffmpeg",
    ["-v", "error", "-i", file, "-frames:v", "1", "-vf", "scale=64:36", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"],
    { maxBuffer: 1 << 24 }
  );
  let r = 0, g = 0, b = 0, n = 0;
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const i = (y * 64 + x) * 3;
      r += raw[i]; g += raw[i + 1]; b += raw[i + 2]; n++;
    }
  }
  const hex = [r, g, b].map((v) => Math.round(v / n).toString(16).padStart(2, "0")).join("");
  return hex.toUpperCase();
}

/* ---------- 2. 探测源 ---------- */
const info = execFileSync("ffprobe", [
  "-v", "error", "-select_streams", "v:0",
  "-show_entries", "stream=width,height,r_frame_rate,nb_frames,duration,codec_name",
  "-of", "json", input,
]);
const st = JSON.parse(info.toString()).streams[0];
const hasAudio = (() => {
  try {
    const a = JSON.parse(
      execFileSync("ffprobe", ["-v", "error", "-select_streams", "a", "-show_entries", "stream=codec_name", "-of", "json", input]).toString()
    );
    return a.streams.length > 0;
  } catch { return false; }
})();

const keyColor = key === "auto" ? probeCornerColor(input) : key.replace("#", "");

/* ---------- 2.5 自动扫相似度：既要抠干净底色，又要把主体留住 ---------- */
function matteStats(color, s) {
  // 抽中间一帧，只算 alpha 的分布
  const dur = parseFloat(st.duration) || 1;
  const raw = execFileSync("ffmpeg", [
    "-v", "error", "-ss", String(dur * 0.5), "-i", input, "-frames:v", "1",
    "-vf", `format=rgba,chromakey=0x${color}:${s}:0.02,despill=type=green,alphaextract`,
    "-f", "rawvideo", "-pix_fmt", "gray", "-",
  ], { maxBuffer: 1 << 26 });
  let dark = 0, bright = 0;
  for (let i = 0; i < raw.length; i++) {
    if (raw[i] <= 16) dark++;
    else if (raw[i] >= 240) bright++;
  }
  return { dark: dark / raw.length, bright: bright / raw.length };
}

let simValue = sim;
if (sim === "auto") {
  const sweep = [0.03, 0.05, 0.07, 0.09, 0.12, 0.15, 0.18, 0.22, 0.28, 0.35];
  const rows = sweep.map((s) => ({ s, ...matteStats(keyColor, s) }));
  const peak = Math.max(...rows.map((r) => r.bright));
  const keep = peak * 0.7;                       // 主体至少保留 70%
  const ok = rows.filter((r) => r.bright >= keep && r.dark >= 0.85);
  const pick = ok.length ? ok[ok.length - 1].s : 0.08;
  simValue = String(pick);
  console.log("扫阈值   " + rows.map((r) => `${r.s}→底${(r.dark * 100).toFixed(0)}%/主${(r.bright * 100).toFixed(1)}%`).join("  "));
  console.log(`选中     ${pick}（主体保留 ${((rows.find((r) => r.s === pick)?.bright ?? 0) / peak * 100).toFixed(0)}%）`);
}
const base = out || path.join(path.dirname(input), path.basename(input, path.extname(input)) + "-alpha");
const webm = base.endsWith(".webm") ? base : base + ".webm";
const mov = webm.replace(/\.webm$/, ".mov");

console.log(`源       ${path.basename(input)}  ${st.width}×${st.height}  ${st.r_frame_rate}  ${st.codec_name}`);
console.log(`底色     #${keyColor}${key === "auto" ? "（自动识别）" : ""}   相似度 ${simValue}  过渡 ${blend}`);
console.log(`输出     ${path.basename(webm)} / ${path.basename(mov)}`);

/* ---------- 3. 抠像链 ----------
   chromakey 抠绿 → despill 去绿色溢出 → alphaextract 抽出遮罩
   → 羽化 → 拉对比（把半透明绿边压掉）→ alphamerge 贴回去            */
const matte = [
  `chromakey=0x${keyColor}:${simValue}:${blend}`,
  `despill=type=green`,
].join(",");

const chain =
  `[0:v]format=rgba,${matte},split[rgb][mm];` +
  `[mm]alphaextract,gblur=sigma=${feather},` +
  `lutyuv=y='clip((val-10)*${tighten},0,255)'[a];` +
  `[rgb][a]alphamerge,format=rgba`;

/* ---------- 4. 编码 ---------- */
function run(args) {
  execFileSync("ffmpeg", args, { stdio: ["ignore", "ignore", "inherit"] });
}

// web 用：VP9 + alpha
run([
  "-y", "-v", "warning", "-i", input,
  "-filter_complex", chain,
  "-c:v", "libvpx-vp9", "-pix_fmt", "yuva420p", "-crf", "28", "-b:v", "0",
  "-row-mt", "1", "-cpu-used", "2", "-auto-alt-ref", "0", "-lag-in-frames", "0",
  ...(hasAudio ? ["-map", "0:a", "-c:a", "libopus", "-b:a", "112k"] : ["-an"]),
  webm,
]);

// 剪辑软件用：ProRes 4444 带 alpha
run([
  "-y", "-v", "warning", "-i", input,
  "-filter_complex", chain,
  "-c:v", "prores_ks", "-profile:v", "4444", "-pix_fmt", "yuva444p10le",
  "-vendor", "apl0", "-bits_per_mb", "3000",
  ...(hasAudio ? ["-map", "0:a", "-c:a", "pcm_s16le"] : ["-an"]),
  mov,
]);

const mb = (f) => (fs.statSync(f).size / 1048576).toFixed(1) + " MB";
console.log(`完成     ${path.basename(webm)} ${mb(webm)}   ${path.basename(mov)} ${mb(mov)}`);
console.log(`自检     ffmpeg -c:v libvpx-vp9 -i "${webm}" -frames:v 1 -ss 1 -y /tmp/check.png`);
