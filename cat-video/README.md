# 奶牛猫 · 60s 透明背景动画

一只黑白奶牛猫，透明背景（真 alpha 通道，不是抠像），可直接叠在任何画面上。

| 文件 | 说明 |
|---|---|
| `tuxedo-cat-60s-alpha.webm` | **主交付**：1280×720 / 30fps / 60.00s / VP9 + alpha + Opus 音轨，6.4 MB |
| `index.html` | 预览页：可换背景（棋盘 / 米色 / 深夜 / 草地 / 你自己的图），验证透明合成效果 |
| `cat.html` | 实时画布版：同一套动画用 Canvas 现场渲染，缩放不糊、可拖时间轴 |
| `tuxedo-cat-60s-audio.mp3` | 单独的音轨（呼噜 + 鼾声 + 哈欠），方便自己混 |
| `poster.png` | 首帧海报（带 alpha） |

## 时间轴

| 时间 | 动作 |
|---|---|
| 0 – 30s | 卧着打呼噜：呼吸起伏、Zzz 往上飘、鼻尖小气流；尾巴在 7.4s / 15.6s / 23.2s 各抽一下赶蝴蝶，蝴蝶被抽到会弹开再飘回来；耳朵偶尔抖、眨眼 |
| 30 – 33s | 睁眼、起身拉长，进入伸懒腰（前爪前伸、屁股抬高） |
| 31.4 – 34.2s | 打哈欠（张大嘴、眼睛眯成线） |
| 34.4 – 37.7s | 收爪 → 起身 → 端坐，尾巴绕到身前 |
| 38 – 60s | 端坐东张西望：左看 / 右看 / 抬头 / 再看左，中途眨眼、耳朵转向、尾巴尖点地；54–57s 一只蝴蝶凑到鼻尖前，瞳孔跟着它转，最后看它飞走 |

## 为什么是 WebM

WebM(VP9) 是唯一在浏览器里能原生带 alpha 的通用格式。Chrome / Edge / Firefox 直接支持；
**Safari 不支持 WebM 透明**，若要在 Safari 或剪辑软件里用，二选一：

1. 用 `cat.html`（Canvas 实时渲染，任何浏览器都透明）；
2. 让我再导出 ProRes 4444（.mov）或 HEVC-alpha（.mp4）。

## 重新生成

```bash
# 1) 逐帧渲染（1800 帧，约 30s）
node cat-video/tools/render.mjs --mode frames --fps 30 --dur 60 --out frames

# 2) 音效（呼噜/鼾声/哈欠/蝴蝶翅膀，纯手写 DSP）
node cat-video/tools/make-audio.mjs

# 3) 合成 VP9 alpha WebM
node cat-video/tools/encode.mjs

# 4) 浏览器里验证 alpha 没丢
node cat-video/tools/verify-alpha.mjs 12
```

只想看某一帧：`node cat-video/tools/render.mjs --mode preview --times 3,33,52 --out preview`

## 实现方式

- `cat.html` 里是纯函数 `render(t)`，`t ∈ [0,60]`，同一时刻永远渲染出同一张图，所以能逐帧导出成视频。
- 身体用「脊线 + 粗细」的管状模型（`tubePath`），四套关键姿势（卧 / 伸懒腰 / 起身 / 端坐）之间插值，
  所以姿势过渡不会走形。
- 无头 Chrome 打开页面 → 逐帧 `canvas.toBlob()` → POST 回本地 Node 服务落盘 → ffmpeg 编码。
  不依赖 DevTools，也不依赖任何 npm 包。
