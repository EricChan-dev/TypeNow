# 练习配图重建方案（2026-11-30）

预算上限 1000 元，单价按 0.1 元/张（200 元 = 2,000 张额度）计算，即总量约 **10,000 张**。

## 1. 结论先行

- **词图是骨架，句图只做头部。**
- 不给 71 万句句子生成图；句图只为「重复率最高的前 1,000–1,500 句」恢复/重绘。
- 词图只给「可画词」生成；抽象词、功能词、专名一律不配图——这既能显著减少错误，也能节省预算。
- 句图与词图使用**同一套 3D 动画风格串 + 同一比例 16:9 + 同一色板**，词图采用「单体 + 纯色浅背景」，句图采用「完整场景 + 同一角色设定」，两者并置时才保持协调。

## 2. 数据依据

| 指标 | 数值 |
|---|---|
| `sentences` 总行数 | 1,098,315 |
| 去重后句子文本 | 712,496 |
| 句图池现有文件 | 2,168 |
| 句图覆盖率（抽样 12,000 句） | 1.84% |
| 句子最终落到词图兜底的比例 | 92.4% |
| 实际被用到的词图 | 3,323（池子 8,444） |

按曝光排序的覆盖曲线：

| 词图数量 | 覆盖的兜底曝光 |
|---|---|
| top 100 | 24.3% |
| top 200 | 35.6% |
| top 500 | 55.3% |
| top 1,000 | 72.2% |
| 全部 3,323 | 100% |

句图按「语料重复行数」排序的覆盖曲线（注意明显低于词图）：

| 句图数量 | 覆盖的句子行 |
|---|---|
| top 100 | 1.37% |
| top 500 | 4.27% |
| top 1,000 | 7.05% |
| top 2,000 | 11.30% |
| top 3,000 | 14.48% |

**性价比对比**：一张高频词图平均覆盖 ~786 行句子；一张句图平均覆盖 ~9 行（现有池）到 ~400 行（最高重复的 `Thank you.`）。因此生成预算应主要投向词图。

## 3. 预算分配（1000 元上限）

| 项目 | 数量 | 成本 |
|---|---|---|
| 词图：top 1,000 可画词 | 1,000 | 100 元 |
| 词图：第 1,001–2,400 可画词 | ~1,200（去掉不可画词后） | 120 元 |
| 句图：重绘现有 2,168 张（统一风格） | 2,168 | 217 元 |
| 句图：新增头部句子 | ~500 | 50 元 |
| 重试、返工预留 15% | ~700 | 70 元 |
| **合计** | **~5,570 张** | **~557 元** |

剩余 ~440 元按上线后的反馈热区再投入（哪门课练得多，就补哪门课的句图）。

**第一步不花现金**：先用现有 2,000 张额度做「top 400 词图 + 100 张句图」的试产，确认风格、构图、文字检测全部通过后，再批量处理。

## 4. 图像规范

### 通用（两套共同）

- 比例：**16:9**，输出 960×540 webp（与 `PracticeImage` 现有 `width=960 height=540` 对齐，避免裁切）。
- 风格串（**每张都必须完全一致**，只替换主体描述）：

```
Pixar-style 3D animated render, soft global illumination, warm daylight,
clean pastel palette, subtle depth of field, high detail, 16:9, no text, no letters, no watermark, no logo
```

- 负面词：`text, letters, words, chinese characters, watermark, logo, blurry, low quality, extra fingers, deformed hands, collage, UI icons, split screen`
- **严禁画面里出现任何文字**（中文汉字卡片是当前最严重的一类错误：`milk`→「奶好」、`name`→「小学生」、`meet`→「会」）。

### 词图（单体概念）

- 主体居中、占画面 55–65%，**背景为纯色浅底**（浅蓝 `#E8F1FB` 或浅灰 `#F2F4F7`，全池统一其一）。
- **不允许场景、环境、其他角色**；允许为动作词提供一个道具。
- 只画「词本身」，不画「某个句子」的语境。

```
A single {object/character} that represents the concept "{word}" ({zh}),
centered, full body, isolated on a plain light-blue (#E8F1FB) studio background,
soft shadow under the subject, no other objects, no scene,
Pixar-style 3D animated render, soft global illumination, warm daylight,
clean pastel palette, 16:9, no text, no letters, no watermark, no logo
```

### 句图（完整场景）

- 2–3 个角色、一个明确动作、可读的环境；**同一角色设定表**贯穿全池（用参考图做 img2img 或固定角色描述）。
- 画面要能「一眼说出这句话」，不追求字面直译。

```
Scene illustration: {sentence}
Two cute 3D animated children (consistent character design: round faces, big eyes,
simple modern clothes), {action description}, {setting}, clear staging that reads at a glance,
Pixar-style 3D animated render, soft global illumination, warm daylight,
clean pastel palette, 16:9, no text, no letters, no watermark, no logo
```

## 5. 句图与词图的搭配规则

1. **展示优先级不变**：句图命中 → 显示句图；未命中 → 显示句中「可画词」的词图；都没有 → 留白（不显示图）。
2. **词图绝不带场景**。现在 `bear`→搬纸箱女人 的错误就是「场景图被当作词图使用」。
3. **不生成不可画词**：抽象词/功能词/专名直接进入「无图」分支（`one`、`much`、`like`、`right`、`day`、`life`、`thing`、`well`、`marie`、`leo`…）。这能一次消除高频错误里相当大的一部分。
4. **同一句只认真实可画的名词或动作**，不要为了「有图」而硬凑。
5. 句图与词图**并置时不出现风格冲突**：统一画幅、统一光照、统一角色、词图统一底色。

## 6. 质量关卡（不做百万级人工审核）

自动筛（脚本一次性过完）：

- **OCR 文字检测**：画面检出任何文字 → 直接废弃或重生成（针对汉字卡片类错误）。
- **感知哈希去重**：多张图 pHash 距离过近 → 说明池子复用了同一张图，需要重做。
- **空白/低信息量检测**：纯色面积占比过高、边缘密度过低 → 废弃。
- **尺寸与格式校验**：960×540 webp、体积 20–120KB。

人工只审两批：

- **top 500 词**（覆盖 55% 曝光），约 1 小时；
- **全部句图**（2,000 张量级），约 3 小时。

其余长尾按「用户报一条改一条」处理。

## 7. 分期执行

| 阶段 | 内容 | 成本 |
|---|---|---|
| P0 试产 | top 400 可画词 + 100 句场景，验证风格/构图/OCR | 用现有额度 |
| P1 | top 1,000 可画词 + 重绘现有 2,168 张句图 | ~320 元 |
| P2 | 词图补齐到 2,400 + 新增头部句图 500 | ~170 元 |
| P3 | 按上线反馈补热区 | 剩余预算 |

## 8. 配套数据

- `word-exposure.csv`：3,323 个在用词图，按曝光排序，含累计占比——**按行顺序生成即可获得最高性价比**。
- `sentence-repetition.csv`：top 3,000 句，按语料重复行数排序，含累计占比——**句图候选池**。
