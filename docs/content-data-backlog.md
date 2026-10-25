# 内容与数据缺口 · 待办台账

> 建立于 2026-10-24。数字来自生产库（`typenow`，经 13307 隧道）实测。
> 每条都写了**跑法**、**成本**、**验收口径**，避免下次又从头查一遍。

## 0. 已处理（2026-10-24）

| 项 | 动作 | 结果 |
|---|---|---|
| 知识库 53 篇全 draft | `UPDATE knowledge_lessons SET status='published'` | 4 个频道上线：daily 16 / vocabulary 13 / grammar 12 / phrases 12 |
| 缺封面/分类且**零使用**的课程 | `UPDATE courses SET is_published=0 WHERE id IN (58 个)` | 已发布 997 → 939；备份 `/tmp/offline-backup.json`，回滚 `/tmp/offline-rollback.sql` |

**下线口径**：`learner_count = 0` 且 `practice_records = 0` 且 `user_course_progress = 0`。
**有真实使用的 21 门没动**（合计 4,078 学员人次），其中 11 门缺封面、11 门缺分类（1 门两者都缺）。

## 1. 待跑：`chunks`（分块）—— 决定「拆句重组」能否兑现

**现状（可达 667,183 句）**

| 分桶 | 句数 | 占比 |
|---|---|---|
| ≥2 段（可用） | 128,282 | 19.2% |
| 仅 1 段（拆不出，等同没有） | 11,159 | 1.7% |
| 完全没有 | 527,742 | 79.1% |

**影响**：`fragmentsForSentence()` 要求片段不重叠铺满整句且 ≥2 段，否则返回 null、静默退回整句听写。
「拆句重组」是**会员功能**，79% 的句子开了开关也没反应，且用户看不到原因。

**跑法**

```bash
# 先 dry（只统计，不写库）
npx tsx scripts/analyze-chunks.ts --limit=2000
# 确认后写库（--conc 默认 10，别开太高）
npx tsx scripts/analyze-chunks.ts --apply --conc=10
```

按热度分档（Top N 门课，按 `learner_count` 排序）：

| 范围 | 缺 chunks | 估算成本 | 耗时 |
|---|---|---|---|
| Top 50 | 21,243 | ≈¥40 | ~35 min |
| Top 100 | 50,060 | ≈¥95 | ~80 min |
| Top 200 | 115,943 | ≈¥220 | ~3 h |
| 全量 | 527,742 | ≈¥1000–2000 | 14–27 h |

**验收**：`pnpm audit:content` 的「分块 chunks」那一行从 ~19% 上升；`fragment_used` 埋点的 `hasChunks=true` 比例上升。

## 2. 待跑：`sentence_structure`（语法成分）—— 卖点兑现率

**现状**：可用 201,641 / 667,183 = **30.2%**。

**影响**：复习屏「查看语法结构」在缺数据的句子上走懒生成（`POST /api/sentences/[id]/structure`），
单句 2.5–3.5s、首看体感 5–15s；该接口 2026-10-24 起有日额度（200 句/天/人），重度用户会撞到上限。

**跑法**（详见 `docs/backfill-sentence-structure.md`）

```bash
STRUCTURE_CONCURRENCY=16 LLM_CONCURRENCY=16 npx tsx scripts/analyze-structure.ts
```

| 范围 | 缺成分 | 估算成本 | 耗时 |
|---|---|---|---|
| Top 50 | 17,476 | ≈¥33 | ~30 min |
| Top 100 | 46,129 | ≈¥88 | ~1.2 h |
| Top 200 | 103,480 | ~¥200 | ~2.7 h |
| 全量 | 465,542 | ¥500–850 | ~11 h |

**注意**：脚本只写 `sentence_structure`。`dependency_analysis`（依存树）**前端从未渲染**
（`lib/dependency-tree.ts` 只有测试引用），不要为它花钱。

## 3. 待做：词图（按词补，性价比最高）

**现状**：`lib/word-images.ts` 静态清单 **50 个词**（三年级高频词，均为 960×540 WebP）。
按 5,000 句采样推算，全库去重词约 3–6 万；50 个词的实际触达率接近 0。

**影响**：词卡顶部、详情弹窗、查词页顶部都用它。**没有图时整块不渲染**，所以不会出现空占位，只是"没有"。

**跑法**

```bash
# 单张 0.1 元（智谱 glm-image），风格对齐哇学社：扁平卡通、粗描边、浅色背景、无文字
npx tsx scripts/gen-sentence-images.ts --preset=... --model=glm-image --style=cartoon
```

补完要把文件名加进 `src/lib/word-images.ts` 的 `FILES` 映射（`word-images.test.ts` 会校验清单与文件一一对应）。

**建议范围**：按练习频次取 Top 1,000–2,000 词（¥100–200），不要全量。

**验收**：`word_card_opened` 埋点的 `hasImage=true` 比例。

## 4. 句图：功能保留，素材为空（2026-10-24 定稿）

**功能在，图没了。** 先把素材清空（哇学社的预览图 + 原来的 10 句精选），
接口、组件、开关、缓存全部保留；素材生成好丢进目录就直接显示。

### 命名约定（关键）

```
文件名 = hash(normalizeSentenceKey(句子)) + 扩展名
```

- 归一化：弯引号折成 ASCII → 小写 → 非字母数字（撇号除外）折成空格 → 压空格 → trim
- 哈希：两段 32 位 FNV-1a 拼成 16 位十六进制，取前 12 位
- 扩展名优先级：`webp` > `jpg` > `png`
- 例：`Whose toy boat is this?` → `bbf449d76e0c.webp`

算名字：

```bash
pnpm images:sentence-name "Whose toy boat is this?"
# → whose toy boat is this  =>  bbf449d76e0c.webp
```

### 为什么这么设计

原来是一张硬编码的静态清单（`{ 句子: 文件名 }`），每加一批图就要改代码 + 重新构建。
改成约定式命名之后：生成脚本按同一函数命名 → 丢进 `public/images/sentences/` → 生效。

运行时不再靠 404 兜底：`/api/sentence-images` 返回目录里的文件名清单（缓存 30 秒），
前端先判存在再出图。否则 `next/image` 每缺一张图都会走 `/_next/image`
让服务端取文件，一个 1800 句的课程能白打上千次往返。

### 涉及文件

| 文件 | 作用 |
|---|---|
| `src/lib/sentence-images.ts` | 归一化、哈希、`getSentenceImage(sentence, available)` |
| `src/lib/sentence-images-store.ts` | 客户端清单（`useSyncExternalStore`，全页一次拉取） |
| `src/app/api/sentence-images/route.ts` | `readdir` → `{ names: [] }`，30s 缓存 |
| `docs/sentence-images.md` | 命名规则与规格（给生成素材的人看） |
| `scripts/sentence-image-name.ts` | `pnpm images:sentence-name` 算文件名 |

### 现状

目录里只有 README，`/api/sentence-images` 返回 `{ names: [] }`，
练习页不出图 —— 这是预期状态，等素材。

规格：960×540 WebP（q82，约 45KB），扁平卡通、粗描边、浅色干净背景、无文字。

## 5. 不做：缓存类

- `sentence_knowledge` 17 条 / `tts_cache` 617 条 —— 按需生成，属于冷启动成本，不预烧。
  如果哪天首访体感成问题，用 `pnpm preburn:knowledge` 按 Top 课程预热。

## 6. 已完成：21 门有学员的课（分类部分）

2026-10-24 手工归类 10 门、下线 1 门（内容是程序日志，不是英语）：

| 课程 | 学员 | 判定 | category / sub |
|---|---|---|---|
| 自用 | 29 | 播客口语片段 | practical / daily_oral |
| 作为 | 120 | 作文模板句（具体考试不明，只给大类） | exam_prep / — |
| wfd试词 | 8 | PTE Write From Dictation 词表 | exam_prep / pte |
| wow | 9 | Hello everyone 入门短句 | beginner / basic_sentences |
| qiancheng课程 | 9 | 绿野仙踪章节 | graded_reading / — |
| 单词 | 1 | 词表 | vocabulary / basic_vocab |
| 这是王赐予你们的跨年礼物 大学英语dcn | 43 | 大学英语句子 | exam_prep / cet_4_6 |
| vocabulary | 42 | 烹饪/食材词 | vocabulary / practical_vocab |
| the environment | 9 | 环境类词 | vocabulary / basic_vocab |
| speaker | 24 | 卫生/营养词 | vocabulary / basic_vocab |
| **aa** | 200 | **内容为 `global` / `Headers` / `Backtrace`，是程序日志不是英语** | **已下线** |

结果：`uncategorized = 0`（线上 `/api/courses/counts` 已确认）；已发布 938。
备份 `/tmp/category-backup.json`，回滚 `/tmp/category-rollback.sql`。

**缺封面 10 门：已决策「放着」**（2026-10-24）。理由：这些课有真实学员，不能下线；
而出图要花 API 成本，收益只是列表观感。列表里这 10 张卡没有封面图，
不影响已学用户，也不影响筛选（分类已经补齐）。

如果以后要补，`scripts/gen-remaining-covers.ts` 可直接跑，风格与现有封面同源。

课时摘要缺 88.7% 是另一件事（课节级，不是课程级），补法是从首句或标题派生，0.5 人日，收益低。
