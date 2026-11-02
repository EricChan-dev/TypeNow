// 合成 60s 猫呼噜 + 鼾声。纯手写 DSP，无依赖，输出 48k/16bit 立体声 WAV。
import fs from "node:fs";

fs.mkdirSync("cat-video/build", { recursive: true });

const SR = 48000;
const DUR = 60;
const N = SR * DUR;
const L = new Float32Array(N);
const R = new Float32Array(N);

// 固定种子伪随机，保证可复现
let seed = 20260310;
const rnd = () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296 - 0.5;
};

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const sstep = (e0, e1, x) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};

/* ---------- 1. 呼噜：26Hz 谐波串 + 重低通噪声 ----------
   要点：能量必须集中在 30~250Hz，否则编码器会把高频噪声当废料丢掉。 */
const F0 = 26.5;          // 呼噜基频
const HARM = 14;          // 谐波数（26.5 ~ 371Hz）
let nz1 = 0, nz2 = 0, nz3 = 0, nz4 = 0;
let hpState = 0, prevTone = 0;
const hpK2 = 0.996;
const k1 = 1 - Math.exp((-2 * Math.PI * 330) / SR);   // 四级一阶低通，滚降够狠
const k2 = 1 - Math.exp((-2 * Math.PI * 240) / SR);

for (let i = 0; i < N; i++) {
  const t = i / SR;
  const awake = sstep(30.4, 31.6, t);
  const back = sstep(36.6, 38.6, t);
  let gain = 1 - awake * 0.94 + back * 0.6;
  gain *= 0.92 + 0.08 * Math.sin(t * 0.7);

  // 谐波串（相位逐次累加，避免长时长大数精度丢失）
  let tone = 0;
  for (let n = 1; n <= HARM; n++) {
    // 低次谐波收敛快一点，把重心抬到 80~250Hz（听起来更像"小动物"而不是闷雷）
    const amp = n <= 2 ? 0.42 / n : 1 / Math.pow(n, 0.95);
    tone += Math.sin(2 * Math.PI * F0 * n * t + n * 0.7) * amp;
  }
  tone /= 3.4;
  // 去掉 60Hz 以下的"糊"，留出胸口感
  hpState = hpState * hpK2 + (tone - prevTone) * hpK2;
  prevTone = tone;
  tone = hpState;

  // 噪声质感：四级低通到 ~200Hz，做成"呼噜的沙沙感"
  const wn = rnd();
  nz1 += (wn - nz1) * k1;
  nz2 += (nz1 - nz2) * k1;
  nz3 += (nz2 - nz3) * k2;
  nz4 += (nz3 - nz4) * k2;
  const grain = nz4 * 8.5;

  // 26.5Hz 颤动（呼噜的"拖拉机"节奏）+ 呼吸慢起伏
  const trill = 0.55 + 0.45 * Math.sin(2 * Math.PI * F0 * t);
  const breath = 0.5 + 0.5 * Math.sin((2 * Math.PI * t) / 4.2 - 0.6);

  let v = (tone * 0.85 + grain * 0.55) * (0.35 + 0.65 * breath) * (0.55 + 0.45 * trill) * gain;
  // 软饱和，做出胸腔共鸣的毛边
  v = Math.tanh(v * 1.25) * 0.52;

  L[i] += v;
  R[i] += v * 0.97;
}

/* ---------- 2. 鼾声：每 4.2s 一次吸气小哨 ---------- */
function snore(at, vol = 1) {
  const start = Math.floor(at * SR);
  const len = Math.floor(0.85 * SR);
  let bp = 0, bpv = 0;
  for (let k = 0; k < len; k++) {
    const i = start + k;
    if (i >= N) break;
    const p = k / len;
    // 起音快、尾音慢的包络
    const env = Math.pow(Math.sin(Math.PI * Math.min(1, p * 1.05)), 1.6) * (1 - p * 0.35);
    const nn = rnd();
    // 中心频率从 520Hz 滑到 300Hz，像吸气
    const fc = 520 - 220 * p;
    const w = (2 * Math.PI * fc) / SR;
    const q = 0.55;
    bp += w * (nn - bp - bpv * q); // 状态变量带通（近似）
    bpv += w * bp;
    const v = bp * env * 3.4 * vol;
    L[i] += v;
    R[i] += v * 0.94;
  }
}

for (let t = 1.6; t < 30; t += 4.2) snore(t, 0.5);
for (let t = 38.4; t < 58.5; t += 4.4) snore(t, 0.22);

/* ---------- 3. 伸懒腰的哈欠 + 蝴蝶翅膀 ---------- */
function yawn(at) {
  const start = Math.floor(at * SR);
  const len = Math.floor(2.6 * SR);
  let lp = 0;
  for (let k = 0; k < len; k++) {
    const i = start + k;
    if (i >= N) break;
    const p = k / len;
    const env = Math.pow(Math.sin(Math.PI * Math.min(1, p * 1.02)), 1.2);
    // 基频从 320Hz 下滑到 210Hz，带一点抖动
    const f = 330 - 120 * p + Math.sin(k / 90) * 6;
    const ph = (k / SR) * f * Math.PI * 2;
    const tone =
      Math.sin(ph) * 0.5 +
      Math.sin(ph * 2) * 0.22 +
      Math.sin(ph * 3) * 0.1 +
      Math.sin(ph * 4.02) * 0.05;
    const air = rnd() * 0.5;
    lp += (air - lp) * 0.02;
    const v = (tone * 0.55 + lp * 1.6) * env * 0.16;
    L[i] += v;
    R[i] += v * 0.95;
  }
}
yawn(31.6);

function flutter(at, len, vol) {
  const start = Math.floor(at * SR);
  const n = Math.floor(len * SR);
  for (let k = 0; k < n; k++) {
    const i = start + k;
    if (i >= N) break;
    const p = k / n;
    const env = Math.sin(Math.PI * p);
    const flap = 0.55 + 0.45 * Math.sin((k / SR) * 2 * Math.PI * 17);
    const v = rnd() * 0.05 * flap * env * vol;
    L[i] += v * 0.8;
    R[i] += v;
  }
}
flutter(6.9, 0.7, 1);   // 尾巴抽之前蝴蝶慌了
flutter(15.1, 0.7, 0.8);
flutter(22.7, 0.7, 0.8);
flutter(53.3, 1.4, 1.1); // 凑到鼻尖

/* ---------- 4. 收尾：整段软起软落 + 归一化 ---------- */
let peak = 0;
for (let i = 0; i < N; i++) {
  const t = i / SR;
  const fade = Math.min(1, t / 0.6) * Math.min(1, (DUR - t) / 0.8);
  L[i] *= fade;
  R[i] *= fade;
  peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
}
const norm = peak > 0 ? 0.62 / peak : 1;

const buf = Buffer.alloc(44 + N * 4);
buf.write("RIFF", 0);
buf.writeUInt32LE(36 + N * 4, 4);
buf.write("WAVE", 8);
buf.write("fmt ", 12);
buf.writeUInt32LE(16, 16);
buf.writeUInt16LE(1, 20);
buf.writeUInt16LE(2, 22);
buf.writeUInt32LE(SR, 24);
buf.writeUInt32LE(SR * 4, 28);
buf.writeUInt16LE(4, 32);
buf.writeUInt16LE(16, 34);
buf.write("data", 36);
buf.writeUInt32LE(N * 4, 40);
for (let i = 0; i < N; i++) {
  buf.writeInt16LE(Math.round(clamp(L[i] * norm, -1, 1) * 32767), 44 + i * 4);
  buf.writeInt16LE(Math.round(clamp(R[i] * norm, -1, 1) * 32767), 46 + i * 4);
}
fs.writeFileSync("cat-video/build/audio.wav", buf);
console.log("audio.wav 写入完成", (buf.length / 1048576).toFixed(1), "MB, peak", (peak * norm).toFixed(3));
