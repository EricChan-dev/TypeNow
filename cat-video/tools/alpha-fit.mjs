// 插画视频 → 透明背景。核心三步：
//   1) 从四边做渐变洪水填充，得到"大致的主体"
//   2) 用扩散把背景色外推进主体内部，拟合出平滑的背景面 B(x,y)
//   3) 按 |像素 - B| 判定前景/背景 —— 软阴影、地面属于背景；然后把被包住的洞填回
// 这样白毛的暗部不会被误杀（它在主体内部、且偏离 B 足够大）。
import fs from "node:fs";

const args = process.argv.slice(2);
const INPUT = args[0], OUT = args[1];
const opt = (k, d) => { const i = args.indexOf("--" + k); return i > 0 ? args[i + 1] : d; };
const ONLY = opt("frame", null);
const STEP = parseFloat(opt("step", "3.2"));
const GATE = parseFloat(opt("gate", "62"));
const DIFFT = parseFloat(opt("dift", "15"));     // 与背景面的差值阈值
const DIFFUSION = +opt("iters", "40");
const MINAREA = +opt("minarea", "800");
const WM = { x0: 0, y0: 0, x1: 210, y1: 56 };

const W = 720, H = 720, W4 = W * H;
const MAXC = (r, g, b) => Math.max(r, g, b);
const MINC = (r, g, b) => Math.min(r, g, b);

const buf = fs.readFileSync(INPUT);
const total = Math.floor(buf.length / (W4 * 3));
const frames = ONLY !== null ? 1 : total;
const startFrame = ONLY !== null ? +ONLY : 0;

const bg = new Uint8Array(W4);
const stack = new Int32Array(W4 * 2);
const out = Buffer.alloc(W4 * 4);
const fd = fs.openSync(OUT, "w");
const Br = new Float32Array(W4), Bg = new Float32Array(W4), Bb = new Float32Array(W4);
const mask = new Uint8Array(W4), lab = new Int32Array(W4), queue = new Int32Array(W4);

const t0 = Date.now();
let minFg = 1, maxFg = 0;

for (let fi = 0; fi < frames; fi++) {
  const f = startFrame + fi;
  const off = f * W4 * 3;
  const frame = buf.subarray(off, off + W4 * 3);

  /* ---- 1. 洪水填充 ---- */
  bg.fill(0);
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
    const p = stack[--sp], a = p * 3;
    const x = p % W, y = (p / W) | 0;
    for (let dy = -1; dy <= 1; dy++) {
      const ny = y + dy; if (ny < 0 || ny >= H) continue;
      for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx; if (nx < 0 || nx >= W) continue;
        const q = ny * W + nx;
        if (bg[q]) continue;
        const b = q * 3;
        const dr = frame[b] - frame[a], dg2 = frame[b + 1] - frame[a + 1], db = frame[b + 2] - frame[a + 2];
        if (dr * dr + dg2 * dg2 + db * db > s2) continue;
        const er = frame[b] - sr, eg = frame[b + 1] - sg, eb = frame[b + 2] - sb;
        if (er * er + eg * eg + eb * eb > g2) continue;
        bg[q] = 1; stack[sp++] = q;
      }
    }
  }

  /* ---- 2. 扩散出背景面 ---- */
  for (let p = 0; p < W4; p++) {
    const a = p * 3;
    if (bg[p]) { Br[p] = frame[a]; Bg[p] = frame[a + 1]; Bb[p] = frame[a + 2]; }
    else { Br[p] = 0; Bg[p] = 0; Bb[p] = 0; }
  }
  let cur = bg.slice();
  for (let it = 0; it < DIFFUSION; it++) {
    for (let y = 1; y < H - 1; y++) {
      const row = y * W;
      for (let x = 1; x < W - 1; x++) {
        const p = row + x;
        if (cur[p]) continue;
        let n = 0, r = 0, g = 0, b = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (!dx && !dy) continue;
            const q = p + dy * W + dx;
            if (!cur[q]) continue;
            r += Br[q]; g += Bg[q]; b += Bb[q]; n++;
          }
        }
        if (n) { Br[p] = r / n; Bg[p] = g / n; Bb[p] = b / n; }
      }
    }
    // 本轮填过的像素下一轮可以参与传播
    for (let p = 0; p < W4; p++) {
      if (cur[p]) continue;
      if (Br[p] || Bg[p] || Bb[p]) cur[p] = 1;
    }
  }

  /* ---- 3. 按差值判定 ---- */
  mask.fill(0);
  for (let p = 0; p < W4; p++) {
    const a = p * 3;
    const dr = frame[a] - Br[p], dg2 = frame[a + 1] - Bg[p], db = frame[a + 2] - Bb[p];
    if (dr * dr + dg2 * dg2 + db * db > DIFFT * DIFFT) mask[p] = 1;
  }

  /* ---- 4. 填掉被包住的洞（不接触边框的背景块 → 前景）---- */
  lab.fill(0);
  let nextLab = 0;
  for (let p = 0; p < W4; p++) { if (!lab[p] && !mask[p]) lab[p] = -1; }
  for (let p = 0; p < W4; p++) {
    if (lab[p] !== -1) continue;
    nextLab++;
    let qh = 0, qt = 0, touches = 0;
    queue[qt++] = p; lab[p] = nextLab;
    while (qh < qt) {
      const q = queue[qh++]; const x = q % W, y = (q / W) | 0;
      if (x === 0 || y === 0 || x === W - 1 || y === H - 1) touches = 1;
      if (x > 0 && lab[q - 1] === -1) { lab[q - 1] = nextLab; queue[qt++] = q - 1; }
      if (x < W - 1 && lab[q + 1] === -1) { lab[q + 1] = nextLab; queue[qt++] = q + 1; }
      if (y > 0 && lab[q - W] === -1) { lab[q - W] = nextLab; queue[qt++] = q - W; }
      if (y < H - 1 && lab[q + W] === -1) { lab[q + W] = nextLab; queue[qt++] = q + W; }
    }
    if (!touches) for (let k = 0; k < qt; k++) mask[queue[k]] = 1;   // 内部洞填实
  }

  /* ---- 4.5 去掉“细横结构”（插画的地面线）---- */
  {
    const thin = [];
    for (let y = 5; y < H - 5; y++) {
      for (let x = 0; x < W; x++) {
        const p = y * W + x;
        if (!mask[p]) continue;
        let above = 0, below = 0;
        for (let k = 1; k <= 5; k++) {
          if (!mask[(y - k) * W + x]) above++;
          if (!mask[(y + k) * W + x]) below++;
        }
        if (above >= 3 && below >= 3) thin.push(p);
      }
    }
    for (const p of thin) mask[p] = 0;
  }

  /* ---- 5. 去小碎块 ---- */
  lab.fill(0);
  nextLab = 0;
  const sizes = [0];
  for (let p = 0; p < W4; p++) {
    if (!mask[p] || lab[p]) continue;
    nextLab++;
    let qh = 0, qt = 0;
    queue[qt++] = p; lab[p] = nextLab;
    while (qh < qt) {
      const q = queue[qh++]; const x = q % W, y = (q / W) | 0;
      if (x > 0 && mask[q - 1] && !lab[q - 1]) { lab[q - 1] = nextLab; queue[qt++] = q - 1; }
      if (x < W - 1 && mask[q + 1] && !lab[q + 1]) { lab[q + 1] = nextLab; queue[qt++] = q + 1; }
      if (y > 0 && mask[q - W] && !lab[q - W]) { lab[q - W] = nextLab; queue[qt++] = q - W; }
      if (y < H - 1 && mask[q + W] && !lab[q + W]) { lab[q + W] = nextLab; queue[qt++] = q + W; }
    }
    sizes[nextLab] = qt;
  }
  for (let p = 0; p < W4; p++) if (mask[p] && sizes[lab[p]] < MINAREA) mask[p] = 0;

  /* ---- 6. 水印 + 收边 ---- */
  for (let y = WM.y0; y < WM.y1; y++)
    for (let x = WM.x0; x < WM.x1; x++) mask[y * W + x] = 0;
  {
    const ero = [];
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
      const p = y * W + x;
      if (!mask[p]) continue;
      if (!mask[p - 1] || !mask[p + 1] || !mask[p - W] || !mask[p + W]) ero.push(p);
    }
    for (const p of ero) mask[p] = 0;
  }

  let fg = 0;
  for (let p = 0; p < W4; p++) {
    const s = p * 3, d = p * 4;
    out[d] = frame[s]; out[d + 1] = frame[s + 1]; out[d + 2] = frame[s + 2];
    if (mask[p]) { out[d + 3] = 255; fg++; } else out[d + 3] = 0;
  }
  fs.writeSync(fd, out);
  const ratio = fg / W4;
  minFg = Math.min(minFg, ratio); maxFg = Math.max(maxFg, ratio);
  if (fi % 20 === 0) process.stdout.write(`\r帧 ${fi + 1}/${frames}  前景 ${(ratio * 100).toFixed(1)}%  `);
}
fs.closeSync(fd);
console.log(`\n完成 ${frames} 帧，前景 ${(minFg * 100).toFixed(1)}%~${(maxFg * 100).toFixed(1)}%，用时 ${((Date.now() - t0) / 1000).toFixed(1)}s`);
