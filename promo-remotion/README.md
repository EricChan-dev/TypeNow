# 喵学社宣传片 v2（FredTalk 风格 Remotion 工程）

按 [FredTalk](https://github.com/njrhts2kvv-star/FredTalk) 的做法重做的第二版：白底设计语言 + 真实产品截图上屏 + 组件化动效 + 神经语音配音，不出真人镜头。

- 成片：`out/miaoxueshe-promo.mp4`（1920×1080 / 30fps / 39.3s / 16MB / H.264 + AAC 192k，−16 LUFS）
- 上一版（Pillow 静态拼图）保留在 `../promo-video/`，成片 `../promo-video/out/miaoxueshe-promo.mp4`

## 快速开始

```bash
npm install                      # 已完成，node_modules 就在仓库里
npm run studio                   # 可视化预览 / 时间轴拖动

# 渲染（必须指定系统 Chrome，Remotion 自带下载在沙箱里会失败）
CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
npx remotion render Promo out/promo-raw.mp4 --browser-executable="$CHROME" --concurrency=4
ffmpeg -y -i out/promo-raw.mp4 -c:v copy \
  -af "loudnorm=I=-16:TP=-1.5:LRA=11" -c:a aac -b:a 192k -movflags +faststart \
  out/miaoxueshe-promo.mp4
```

## 目录

| 路径 | 作用 |
| --- | --- |
| `src/Promo.tsx` | 总装：7 个镜头串联、字幕层、右上角品牌角标、音频挂载 |
| `src/timeline.ts` | 唯一的“真相来源”：镜头帧区间（`SCENES`）、每句配音的起止（`LINES`）、字幕文案 |
| `src/scenes/index.tsx` | 7 个镜头本体：标题黑场 / 落地页 / 课程数 / 学习数据 / 口语课程 / 定价 / 结尾 CTA |
| `src/kit/ui.tsx` | 设计语言组件：`MacWindow`（深色窗口+三点标题栏）、`Text`、`Pill`、`Fade`、胶囊滚动数字 `Btn`、`Camera` |
| `public/shots/` | 从 iShot 截图裁出的 6 张素材（已去掉浏览器标签栏/书签栏） |
| `public/fonts/` | MiSans Medium/Heavy（正文/标题）、锐字真言（大字）、得意黑（字幕） |
| `public/voice.wav` | 配音 + 垫乐混音（Edge TTS + numpy 合成和弦底噪） |
| `gen_voice.py` | 重新生成整条音轨：Edge TTS 逐句合成 → 按 LEAD 0.55 / GAP 0.42 / TAIL 1.40 拼接 → 混入垫乐 → 输出 `public/voice.wav` 与 `work/timeline.json` |

## 改内容的三条路

1. **只改字幕文字**：改 `src/timeline.ts` 里 `SCENES[].caption`，重新渲染即可。
2. **改配音/文案**：改 `gen_voice.py` 顶部的 `LINES`，跑 `python3 gen_voice.py`（需联网，走 Edge TTS），然后把 `work/timeline.json` 里的 `starts` 抄回 `src/timeline.ts` 的 `LINES`、把 `total` 抄成 `TOTAL_SEC`，把各镜头 `from/to` 按新的句间边界（×30fps）更新。
3. **换镜头画面**：把新截图放进 `public/shots/`，在 `src/scenes/index.tsx` 里用 `<MacWindow src="shots/xxx.png" aspect={宽/高} cropTop={0.075} />` 替换；`cropTop` 就是要去掉的顶部浏览器 chrome 比例。

## 设计与技术要点

- 画布纯白，黑面 `#19191c`，深窗口 `#212123` + 标题栏 `#161618` + 圆角 36 + 三点 `#8554E8 / #aaa / #eee`；白卡圆角 24、`0 16px 25px rgba(0,0,0,.13)` 无描边；紫色 `#8554E8` 只给关键词和 CTA，彩色其余部分全部来自真实截图。
- 角标固定在右上 `left 1549.5 / top 36`（345.5×85），窗口区 `top 150 ~ 930`，字幕在 `y≈975~1030`，三者互不遮挡。
- 动效全部用确定性的贝塞尔/缓动函数，无 `Math.random`，同参数渲染帧一致。
- 窗口尺寸按素材真实宽高比计算（`w = min(maxW, (maxH-46)*aspect)`），只切顶部标签栏、绝不裁底部内容。
- 三个截图镜头刻意做成不同构图：S2 居中、S4 左出血 + 相机推向错题统计、S5 右出血 + 相机回拉，避免“一张张换 PPT”的观感。

## 已知限制

- 没有音效层（FredTalk 的音效库在会员区），目前只有语音 + 垫乐。
- Edge TTS 需要联网；离线时回退到 macOS `say`（音质明显差一档）。
- 字体与设计规范取自 FredTalk 公开仓库，商用前请自行确认字体授权。
