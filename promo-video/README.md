# 喵学社宣传片（截图 + AI 配音 → 1080p 成片）

一条「不用剪辑软件」的宣传片流水线：截图素材 + TTS 旁白 + 逐句字幕 → MP4。
全部产物由 `build.py` 一个脚本生成，改文案重跑即可，不用手动对齐时间轴。

## 产物

| 文件 | 说明 |
|---|---|
| `out/miaoxueshe-promo.mp4` | 成片 1920×1080 / 30fps / H.264 + AAC，约 36.6s |
| `out/storyboard.jpg` | 7 个镜头的分镜预览图 |
| `work/voice.wav` | 混好的旁白 + 垫乐音轨 |
| `work/frames/` | 逐帧 PNG（可删，重跑会重建） |

## 流水线

```
build.py
  ├─ say -v Tingting 逐句合成旁白 (work/line*.aiff)
  ├─ ffmpeg 转 44.1k 单声道 wav → 量出每句真实时长
  ├─ 排时间轴：镜头 i 的时长由第 i 句配音决定（不是固定 5 秒）
  ├─ 合成垫乐：4 段和弦缓慢交替，峰值压到约 -24dB（无版权问题）
  ├─ Pillow 逐帧渲染：截图卡片 + 缓慢运镜 + 字幕 + 进度条
  └─ ffmpeg 编码 H.264 / CRF 19 / yuv420p / +faststart
```

关键设计：**画面节奏跟着配音走**。`say` 出来的音频长度是唯一的真值，字幕分层
淡入的时刻也按每段字数比例分配，所以重写文案后不需要手动调时间轴。

## 改内容

打开 `build.py` 顶部的 `SCENES`，每个镜头是一个 dict：

```python
dict(
    kind="card",                              # title / card / phone / cta
    img="iShot_2026-11-16_14.57.47.png",      # 相对 Documents/iShot/
    crop_top=0.062,                           # 裁掉浏览器标签栏的高度比例
    kicker="02 · 课程库",                      # 左上角小标题（序号会自动重排）
    caption=["700+ 门课程", "从零基础音标，到考研真题"],   # 逐段淡入的字幕
    narration="七百多门课程，从零基础音标，到考研真题。",    # 交给 TTS 的文本
)
```

- `narration` 里的数字写中文（"九百一十三"），否则 TTS 会逐位念成"九一三"
- `crop_top` 用来切掉 iShot 截图里的浏览器标签栏/书签栏；桌面全屏截图约 `0.062`–`0.082`
- 改了 `narration` 要删掉 `work/line*.aiff` 与 `work/line*.wav`，否则会复用旧配音
- `python3 build.py --limit 2` 只渲前两个镜头，调样式用

## 换配音

`VOICE` / `RATE` 在文件顶部。macOS 自带的 zh_CN 音色只有 Tingting 能正常出声
（Flo / Sandy / Eddy 实测是静音），要好听得接云 TTS：Edge TTS（免费）、
MiniMax、火山、Fish Audio 都能替换 `tts()` 这一个函数，只要输出 wav 就行。

## 已知限制

- 旁白是 `say` 合成，音色偏"播报腔"，正式投放建议换云 TTS 并重新调 `RATE`
- 运镜只有缓慢推近（Ken Burns），没有区域高亮/划词/数字滚动
- 字幕是整句淡入，不是逐词卡拉OK（逐词需要词级时间戳，见 README 上一层的方案对比）
- 垫乐是 numpy 合成的和弦，只做"不空"的底噪，不喧宾夺主

## 下一步（按性价比排序）

1. 换云 TTS 音色，重跑（10 分钟）
2. 把 `01 · 产品界面` 换成真实的练习页录屏（mp4 截帧或直接接 Remotion 播视频）
3. 出 9:16 竖版：改 `W,H = 1080,1920`，卡片改成上下布局，`CAPTION_Y` 重调
4. 搬到 Remotion：截图卡片/字幕/进度条都能一对一翻译成组件，就能在浏览器里实时预览
