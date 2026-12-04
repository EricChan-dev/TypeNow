# 路线 2：以「带唱人声」为母版的歌词同步流水线

原片（`262 厨房电器.mp4` 等）的音频是后期铺的，但**节奏由音乐定**。
所以复刻顺序是：先有整段带唱人声 → 反推每个词的开口时间 → 画面按实测时间切槽位 → 字幕跟词。

```
lyrics.csv ──┐
             ├─ align.py ──► out/lines.csv + out/tokens.csv
audio.m4a ───┘                    │
                                  ├─ cuesheet.py ──► build/subs.ass   (ffmpeg/PR 卡拉OK)
clips/1..n.mp4 ───────────────────┘                 build/subs.srt   (剪映直接导入)
                                                    build/cues.json  (Remotion 数据源)
                                                    build/build.sh   (对齐 + 拼接 + 混音)
```

## 1. 准备歌词表

`lyrics.csv`，一行一个词条卡，列顺序固定：

```csv
idx,word,ipa,zh,chant,chant_zh
1,Fridge,/frɪdʒ/,冰箱,"This is a fridge, fridge, fridge",这是一台冰箱
2,Range hood,/reɪndʒ hʊd/,抽油烟机,"This is a range hood, range hood, range hood",这是一台抽油烟机
3,Microwave,/ˈmaɪkrəweɪv/,微波炉,"This is a microwave, microwave, microwave",这是一台微波炉
```

`chant` 是模型真正唱出来的英文句子。**去掉标点、大小写不一致都无所谓**，对齐按词归一化后算。

## 2. 对齐

```bash
python3 tools/sync/align.py --audio song.m4a --lyrics lyrics.csv --out out
```

- 有 `mlx_whisper`：走词级时间戳 + 动态规划全局纠错（出现插入/漏词也能拉回）。
- 没有 `mlx_whisper`（本机现状）：走 `silencedetect` 找声段，再按词量在有声时间里比例切。
  声段数对不上时优先保证「句子数 = 卡数」，词内时间做插值。

产物：`out/lines.csv`（每卡起止）、`out/tokens.csv`（每词起止，带 `source` 标记来源）。

## 3. 出字幕与合成脚本

```bash
python3 tools/sync/cuesheet.py \
  --lines out/lines.csv --tokens out/tokens.csv \
  --audio song.m4a --clips clips --out build --canvas 16:9 --slot 8
```

- `--canvas`：`16:9`（1920×1080）或 `9:16`（1080×1920，抖音竖屏）。
- `--slot`：设计意图的每卡秒数，只影响 `report.md` 的偏差判定，不参与切点。
- `--clips`：目录里放 `1.mp4`、`2.mp4`…，与 `lines.csv` 行序一一对应。

产物：

| 文件 | 用途 |
|---|---|
| `build/subs.ass` | 四层样式 + `\kf` 卡拉OK，给带 libass 的 ffmpeg / Premiere / 达芬奇 |
| `build/subs.srt` | 剪映、CapCut 直接导入 |
| `build/cues.json` | Remotion 或自研渲染器的数据源（含逐词时间） |
| `build/build.sh` | 对齐、拼接、对齐音频长度、loudnorm 到 −14 LUFS |
| `build/report.md` | 偏差表：实测起点 vs 网格起点，超 ±33ms 标红 |

```bash
bash build/build.sh     # 产出 build/final.mp4
```

## 本机限制（重要）

Homebrew 的 ffmpeg 8.1.1 没有编进 `libass` / `freetype` / `fontconfig`，
`subtitles`、`ass`、`drawtext` 三个滤镜都不存在，**这台机器上烧不了字幕**。

因此 `build.sh` 会自动检测：没 libass 时只做「对齐 + 拼接 + 混音」，字幕交给剪映导入 `subs.srt`，
或用 `cues.json` 走 Remotion 渲染。检测到 libass 才会加 `subtitles=subs.ass` 直接烧进画面。

## 时间线约定

每张卡从自己这句开口开始，**一直保持到下一句开口**（原片就是整段保持，不按句子断开）：
槽位 = `lines[i+1].start − lines[i].start`，最后一卡补到音频结尾。
画面总长会被 `trim` 收到音频时长，不靠 `-shortest` 兜底。

## 已验证

合成测试（3 条假素材 + 三段 TTS 拼接的 10.77s 音轨）：
槽位落在 0 / 3.53 / 7.49，成片 10.8s，A-V 边界与实测一致，
抽帧确认画面切换点在 3.53s 与 7.49s，与 `lines.csv` 完全吻合。
