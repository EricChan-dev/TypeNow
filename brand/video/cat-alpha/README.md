# 透明背景猫视频

源文件：`source.mp4`（1280×720 / 24fps / 15.04s / 361 帧 / H.264 + AAC）。
输出只保留猫，其余区域 alpha=0；音频已丢弃（透明素材用不到，留着反而让剪辑软件误建音轨）。

## 产物

| 文件 | 编码 | 体积 | 用在哪 |
|---|---|---|---|
| `cat-alpha-prores4444.mov` | ProRes 4444（yuva444p12le） | 57 MB | 剪辑软件叠背景：Premiere / Final Cut / DaVinci / 剪映专业版 |
| `cat-alpha-hevc.mov` | HEVC + alpha（hvc1） | 5.3 MB | Keynote、Safari、iOS 直接拖进去就能用；体积小，适合发给外部 |
| `preview-4frames.png` | PNG | 288 KB | 第 1/120/300/361 帧叠在洋红上的效果预览 |

ProRes 版本没有进 git（57 MB，且可由源文件重新生成），HEVC 版本和源文件在仓库里。

## 怎么做的

1. `ffmpeg` 抽帧 → PNG 序列；
2. 逐帧跑 macOS Vision 的 `VNGenerateForegroundInstanceMaskRequest` 取前景蒙版，`CIBlendWithMask` 合成为 RGBA；
3. 再编码成两种带 alpha 的 .mov。

脚本在 `tools/`：`mask-frames.swift`（抠帧）+ `make-cat-alpha.sh`（全流程）。

重新生成：

```bash
bash brand/video/cat-alpha/tools/make-cat-alpha.sh brand/video/cat-alpha/source.mp4
```

## 质量

- 361/361 帧成功，没有一帧丢主体。
- 主体覆盖率稳定在 19.2%–19.5%，帧间跳变 < 0.5%，**没有边缘闪烁**。
- 边缘干净、无残留背景；Vision 蒙版是硬边，耳尖和胡须的细毛会被轻微裁掉（视频尺度下看不出来）。

## 已知限制

- **没有 WebM / VP9 版本。** 本机 ffmpeg 的 libvpx-vp9 编码会丢 alpha（用合成 RGBA 源测过，同样丢），所以网页端暂时没有透明视频可用。需要网页透明视频的话，可以转 APNG，或换一个支持 alpha 的 VP9 / AV1 编码器——告诉我，我再补。
- **形象和海报不是一只猫。** 视频里是橙色写实风，海报与站内吉祥物是白色扁平猫。当素材用没问题；要当品牌形象，得先统一。
