// 浅色平滑背景 → alpha：从四边做渐变洪水填充，遇到主体轮廓就停。
// 用法：
//   node alpha-flood.mjs src.rgb out.rgba                    # 全部帧
//   node alpha-flood.mjs src.rgb out.rgba --frame 96         # 只取第 96 帧（调参用）
// 可调：--step 3.2（相邻像素色差）--gate 62（离背景色的总距离）
import fs from "node:fs";

const args = process.argv.slice(2);
const INPUT = args[0];
const OUT = args[1];
const opt = (k, d) => { const i = args.indexOf("--" + k); return i > 0 ? args[i + 1] : d; };
const ONLY = opt("frame", null);
const STEP = parseFloat(opt("step", "3.2"));
const GATE = parseFloat(opt("gate", "62"));
const WM = { x0: 0, y0: 0, x1: 210, y1: 56 };   // 左上角「豆包AI生成」水印
const MINAREA = +opt("minarea", "800");
// 这条片子特有的「地面」带：位于猫身下方、地面线以上，色值 190~215，
// 和猫的白毛(>231)、黑毛(<150)都不重叠，所以可以按亮度带精确剔除。
const BAND = { y0: +opt("bandy0", "362"), y1: +opt("bandy1", "414"), l0: +opt("bandl0", "176"), l1: +opt("bandl1", "229") };           // 小于这个面积的孤立块当噪点丢掉

const W = 720, H = 720, W4 = W * H;
const MAXC = (r, g, b) => Math.max(r, g, b);
const MINC = (r, g, b) => Math.min(r, g, b);
const buf = fs.readFileSync(INPUT);
const total = Math.floor(buf.length / (W4 * 3));
const frames = ONLY !== null ? 1 : total;
const startFrame = ONLY !== null ? +ONLY : 0;

const bg = new Uint8Array(W4);
const stack = new Int32Array(W4);
const out = Buffer.alloc(W4 * 4);
const fd = fs.openSync(OUT, "w");

let minFg = 1, maxFg = 0;
const t0 = Date.now();

for (let fi = 0; fi < frames; fi++) {
  const f = startFrame + fi;
  const off = f * W4 * 3;
  const frame = buf.subarray(off, off + W4 * 3);

  bg.fill(0);
  // 背景参考色：右下角（避开左上水印）
  const seed = ((H - 8) * W + (W - 8)) * 3;
  const sr = frame[seed], sg = frame[seed + 1], sb = frame[seed + 2];
  const g2 = GATE * GATE, s2 = STEP * STEP;

  let sp = 0;
  const seedPush = (q) => {
    if (bg[q]) return;
    const a = q * 3;
    const r = frame[a] - sr, g = frame[a + 1] - sg, b = frame[a + 2] - sb;
    if (r * r + g * g + b * b > g2) return;
    bg[q] = 1; stack[sp++] = q;
  };
  for (let x = 0; x < W; x++) { seedPush(x); seedPush((H - 1) * W + x); }
  for (let y = 0; y < H; y++) { seedPush(y * W); seedPush(y * W + W - 1); }

  while (sp > 0) {
    const p = stack[--sp];
    const a = p * 3;
    const x = p % W, y = (p / W) | 0;
    for (let dy = -1; dy <= 1; dy++) {
      const ny = y + dy;
      if (ny < 0 || ny >= H) continue;
      for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx;
        if (nx < 0 || nx >= W) continue;
        const q = ny * W + nx;
        if (bg[q]) continue;
        const b = q * 3;
        const dr = frame[b] - frame[a], dg = frame[b + 1] - frame[a + 1], db = frame[b + 2] - frame[a + 2];
        if (dr * dr + dg * dg + db * db > s2) continue;      // 局部色差：卡住主体轮廓
        const er = frame[b] - sr, eg = frame[b + 1] - sg, eb = frame[b + 2] - sb;
        if (er * er + eg * eg + eb * eb > g2) continue;      // 全局：别顺着渐变跑飞
        bg[q] = 1; stack[sp++] = q;
      }
    }
  }

  // 去掉“细浅横线”（插画里的地面线）：上下 3 像素内都是背景的浅色像素
  {
    const thin = [];
    for (let y = 6; y < H - 6; y++) {
      for (let x = 0; x < W; x++) {
        const p = y * W + x;
        if (bg[p]) continue;
        const a = p * 3;
        const r = frame[a], g = frame[a + 1], b = frame[a + 2];
        const luma = 0.299 * r + 0.587 * g + 0.114 * b;
        if (luma < 140 || luma > 236) continue;          // 只处理浅灰线
        const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
        if (mx - mn > 18) continue;                     // 只处理中性灰
        let above = 0, below = 0;
        for (let k = 1; k <= 6; k++) {
          if (bg[(y - k) * W + x]) above++;
          if (bg[(y + k) * W + x]) below++;
        }
        if (above && below) thin.push(p);
      }
    }
    for (const p of thin) bg[p] = 1;
    if (fi === 0 || ONLY !== null) console.log(`  去掉细线像素 ${thin.length}`);
  }

  // 腐蚀 1 像素：抹掉贴着背景的那圈浅色描边
  {
    const ero = [];
    for (let y = 1; y < H - 1; y++) {
      for (let x = 1; x < W - 1; x++) {
        const p = y * W + x;
        if (bg[p]) continue;
        if (bg[p - 1] || bg[p + 1] || bg[p - W] || bg[p + W]) ero.push(p);
      }
    }
    for (const p of ero) bg[p] = 1;
  }

  // 剔除猫身下方的“地面”带（仅在指定 y 范围内、且是中性浅灰）
  {
    for (let y = BAND.y0; y <= BAND.y1 && y < H; y++) {
      for (let x = 0; x < W; x++) {
        const p = y * W + x;
        if (bg[p]) continue;
        const a = p * 3;
        const r = frame[a], g = frame[a + 1], b = frame[a + 2];
        const luma = 0.299 * r + 0.587 * g + 0.114 * b;
        if (luma < BAND.l0 || luma > BAND.l1) continue;
        if (MAXC(r, g, b) - MINC(r, g, b) > 20) continue;
        bg[p] = 1;
      }
    }
  }

  // 水印区强制透明
  for (let y = WM.y0; y < WM.y1; y++)
    for (let x = WM.x0; x < WM.x1; x++) bg[y * W + x] = 1;

  // 连通域过滤：背景噪点被洪水卡住后会留下小碎块，按面积丢掉
  const lab = new Int32Array(W4);
  const queue = new Int32Array(W4);
  let nextLab = 0;
  const sizes = [0];
  for (let p = 0; p < W4; p++) {
    if (bg[p] || lab[p]) continue;
    nextLab++;
    let qh = 0, qt = 0, area = 0;
    queue[qt++] = p; lab[p] = nextLab;
    while (qh < qt) {
      const q = queue[qh++]; area++;
      const x = q % W, y = (q / W) | 0;
      if (x > 0 && !bg[q - 1] && !lab[q - 1]) { lab[q - 1] = nextLab; queue[qt++] = q - 1; }
      if (x < W - 1 && !bg[q + 1] && !lab[q + 1]) { lab[q + 1] = nextLab; queue[qt++] = q + 1; }
      if (y > 0 && !bg[q - W] && !lab[q - W]) { lab[q - W] = nextLab; queue[qt++] = q - W; }
      if (y < H - 1 && !bg[q + W] && !lab[q + W]) { lab[q + W] = nextLab; queue[qt++] = q + W; }
    }
    sizes[nextLab] = area;
  }
  for (let p = 0; p < W4; p++) if (lab[p] && sizes[lab[p]] < MINAREA) bg[p] = 1;

  let fg = 0;
  for (let p = 0; p < W4; p++) {
    const s = p * 3, d = p * 4;
    out[d] = frame[s]; out[d + 1] = frame[s + 1]; out[d + 2] = frame[s + 2];
    if (bg[p]) out[d + 3] = 0;
    else { out[d + 3] = 255; fg++; }
  }
  fs.writeSync(fd, out);
  const ratio = fg / W4;
  minFg = Math.min(minFg, ratio); maxFg = Math.max(maxFg, ratio);
  if (fi % 30 === 0) process.stdout.write(`\r帧 ${fi + 1}/${frames}  前景 ${(ratio * 100).toFixed(1)}%  `);
}
fs.closeSync(fd);
console.log(`\n完成 ${frames} 帧，前景占比 ${(minFg * 100).toFixed(1)}%~${(maxFg * 100).toFixed(1)}%，用时 ${((Date.now() - t0) / 1000).toFixed(1)}s`);
