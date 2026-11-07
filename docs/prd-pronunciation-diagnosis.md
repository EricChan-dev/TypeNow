# PRD · 音素级发音诊断（代号「口音 CT」）

> 版本 v1.0 ｜ 2026-11 ｜ 状态：待评审
> 目标读者：前端 / 后端 / 内容 / 设计
> 一句话：**5 分钟，14 句录音，给中国学习者一份「哪个音、错在哪、怎么练」的诊断书，而不是一个分数。**

---

## 0. 一页纸

| 项 | 内容 |
|---|---|
| 要解决的问题 | 用户知道自己「发音不好」，但不知道**具体哪个音、错在哪个词、该怎么改** |
| 产品形态 | H5 测评页 + 诊断报告 + 21 天训练计划（后续接面试场景） |
| 核心差异 | 音素级归因 + **置信度分层**（测出来的 / 推出来的 / 猜的，必须分开标注） |
| 不做什么 | 不做实时对话、不做 48 音素全覆盖、不做 AI 自由点评、不做社交 |
| 首个验证指标 | 诊断完成率 ≥ 60%，报告 → 付费转化 ≥ 5%，评测失败率 < 3% |
| 工期 | 3 个 sprint，约 4 周 |
| 技术底座 | 复用有道 ISE + `pronunciation_scores` 体系 + 48 音标内容库 + 现有钻石额度 |

---

## 1. 背景与判断

### 1.1 为什么是现在

- 站内已有「跟读评分」，但它是**逐句打分**：用户读完一句看到 78 分，下一句 81 分，**无法回答「我到底哪里不行」**。
- 已有的 48 音标内容（`src/lib/phonetics.ts`、`phonetics-detail.ts`、`phoneme-audio.ts`）已经覆盖了口型图、最小对立对、例词、示范音——**报告页需要的素材已经存在，缺的是「把用户的声音映射到这些素材上」的那一层**。
- 有道 ISE 返回的是**词级**分（`words[].pronunciation`），不是音素级。这是本 PRD 最重要的约束，决定了归因必须是**推断**而非测量（见 §5）。

### 1.2 为什么不做「AI 口语陪聊」

陪聊是红海（豆包免费）、边际成本高（按分钟计费）、且无法量化「进步」。诊断是**一次性交付、可分享、可复测、可接训练营**，更适合当前阶段的冷启动。

### 1.3 非目标（本版明确不做）

- ❌ 实时语音对话 / 全双工
- ❌ 48 个音素全部诊断（v1 只做 16 个高频错音）
- ❌ 用 LLM 直接「点评发音」（LLM 不参与打分与归因）
- ❌ 音频长期留存（转写/评测后即弃，见 §14）
- ❌ 社交、排行榜、班级

---

## 2. 用户与场景

| 画像 | 场景 | 愿意为什么付费 |
|---|---|---|
| 求职者（22–30） | 外企/出海公司英文面试，怕开口 | 「面试官能听懂我」 |
| 职场人（28–40） | 英文汇报、跨国会议 | 「说错音很丢人」 |
| 留学生/准留学生 | 雅思托福口语、海外课堂 | 「发音分拖后腿」 |
| 英语老师/主播 | 职业形象 | 「系统性纠正口音」 |

**JTBD**：当我不得不用英语开口时，我想知道**哪些音会让对方听错或听不动**，这样我能在最短时间内改掉最影响理解的那几个。

---

## 3. 产品范围与路线

```
v1（本 PRD）         v1.5                    v2
诊断报告        →    21 天训练营        →    场景迁移（面试/汇报）
（免费钩子）         （99–129 元）            （199–999 元 / B 端）
```

- **v1 只做「诊断 + 报告」**，报告底部挂训练营 CTA（先卖「预约」，不交付）。
- **v1.5 交付训练营**：每天 3 句针对性练习 + 周报 + 结营复测。
- **v2 接场景**：把「音素能力」映射到「面试问答」，卖结果不卖过程。

---

## 4. 核心体验流程

```
入口（首页/分享卡片/小程序）
  → ① 说明页：测什么、多久、要安静环境（15s）
  → ② 麦克风授权 + 设备自检（录 3 秒"Hello"）
  → ③ 逐句跟读：14 句，每句可听示范、可重录 1 次
  → ④ 提交计算（进度条，≤8s）
  → ⑤ 报告页：总分 + 6 维 + 音素地图 + Top3 问题 + 训练计划 CTA
  → ⑥ 分享卡片 / 保存 PDF（可选）
```

### 4.1 异常分支（必须实现）

| 情况 | 处理 |
|---|---|
| 麦克风被拒 | 给出「如何在 Safari/Chrome 开启」图示；不进入测评 |
| 微信内置浏览器 | 检测 `MicroMessenger`，提示「请用浏览器打开」或「去小程序」（见 §10.3） |
| 录音太短 / 全是静音 | 前端拦截，提示重录，**不消耗额度** |
| 有道未配置 | 503 + `code: "unconfigured"`，页面显示「测评暂未开放」，**不假装出分**（沿用 `src/lib/knowledge-failure.ts` 的约定） |
| 中途退出 | 保留已完成的句子，24 小时内可续测 |
| 网络失败 | 单句重试 2 次，仍失败则跳过并标记 `skipped`，报告标注「本句未参与」 |

---

## 5. 评分模型（本 PRD 的核心）

### 5.1 六个维度

| 维度 | 含义 | 数据来源 | 可信度 |
|---|---|---|---|
| **音段准确度** segmental | 元音/辅音读得准不准 | 有道词级分 + 探针聚合 | 推断 |
| **超音段** suprasegmental | 重音、节奏、连读 | 语速/停顿 + 规则判断 | 推断（弱） |
| **流利度** fluency | 卡顿、语速 | 有道 `fluency` / `speed` | 测量 |
| **完整度** integrity | 漏读、加读 | 有道 `integrity` | 测量 |
| **清晰度** intelligibility | 母语者能否听懂 | 低分词占比 + overall | 推断 |
| **一致性** consistency | 同一音在不同词里是否稳定错 | 多次观测的方差 | 推断（强） |

> **一致性是「口音」与「口误」的分水岭**：一个音在 3 个词里都低分 = 系统性口音，值得练；只错 1 个 = 生词或偶发，不该进报告。这条规则能让报告显得专业，且完全可从数据推出。

### 5.2 可信度分层（必须在 UI 上体现）

| 层级 | 定义 | UI 表达 |
|---|---|---|
| `measured` | 服务直接返回 | 正常显示分数 |
| `derived` | 由词级分按规则聚合 | 显示分数 + 「基于 N 个词推断」 |
| `inferred` | 样本不足/规则推测 | **不显示分数**，只显示「样本不足，建议复测」 |

**硬规则：任何音素结论，观测词数 < 3 时不得输出分数。** 这与仓库既有的「不用 0 兜底缺失维度」是同一套价值观。

### 5.3 音素归因算法

#### 探针设计

- v1 覆盖 **16 个目标音素**（中国人高频错音）：

| # | 音素 | 典型错法 | 最小对立对 |
|---|---|---|---|
| 1 | /θ/ | → /s/ | think / sink |
| 2 | /ð/ | → /d/ | this / dis |
| 3 | /r/ | → /l/ | rice / lice |
| 4 | /l/ | → /r/ | light / right |
| 5 | /v/ | → /w/ | vest / west |
| 6 | /w/ | → /v/ | wine / vine |
| 7 | /n/（词尾） | 吞音 | sin / sing |
| 8 | /ŋ/ | → /n/ | sing / sin |
| 9 | /æ/ | → /e/ | bad / bed |
| 10 | /e/ | → /æ/ | bed / bad |
| 11 | /ɪ/ | → /iː/ | ship / sheep |
| 12 | /iː/ | → /ɪ/ | sheep / ship |
| 13 | /ʊ/ | → /uː/ | full / fool |
| 14 | /uː/ | → /ʊ/ | fool / full |
| 15 | /ə/ | 不弱读 | about /əˈbaʊt/ |
| 16 | 词尾塞音 | 加元音（cat-uh） | cat / cap |

- **14 句**，每句 6–12 词，含 3–4 个目标词；每个目标音素至少出现在 **3 个不同词、2 个不同句子**中。
- 探针词表**手写**（约 60 词），每词标注音素序列，不引入 CMUdict 之类的新依赖。
- 句子内容优先复用 `sentences` 表已有句（可挂 `diag_` 前缀的测评专用句），避免重复内容生产。

#### 归因计算

```
对每个目标音素 p：
  obs = [ { word w, score s_w } for w in 含 p 的探针词，且 s_w 存在 ]
  过滤：s_w < 30 的整句判为录音问题 → 该句全部 obs 丢弃（复用 pronunciation-comment 的规则）
  过滤：w 中「除 p 以外还有未达标音素」→ 降权（权重 0.5），因为低分可能不是 p 的锅
  score_p = Σ(w_i * s_i) / Σ(w_i)
  confidence = high   if n >= 5 且 方差 < 200
               medium if n >= 3
               low    if n < 3 → 不输出分数
  band = ok(≥85) / watch(70–84) / weak(50–69) / critical(<50)
  consistency = systematic if 所有 obs < 70
                sporadic    if 仅 1 个 obs < 70
                unstable    else
```

> 这套算法的本质是「用统计信号逼近音素级」——**不精确，但可解释、可复现、可校准**。v2 接入音素级引擎后，只换数据源，报告结构不变。

#### 明确不做的推断

- 不推断「发音器官动作」（口型图只作为教学素材，不作为诊断结论）。
- 不推断「母语负迁移原因」（如「因为中文没有 /θ/」）——这类文案容易显得像模板，且无法验证。
- 不给「母语者相似度百分比」这种伪精确指标。

### 5.4 LLM 的角色边界

- 规则引擎负责：算分、选音素、选训练词、判定一致性。
- LLM 只负责：把结构化结论改写成 2–3 句人话，**不得新增音素、不得改分、不得编例词**。
- Prompt 必须锁定 `evidence` 列表；输出做 schema 校验，不合格则回退模板文案。
- 未配置 LLM key 时，**模板文案必须完整可用**（报告不能因为没 key 而空白）。

### 5.5 报告文案模板（无 LLM 时的兜底）

```
你的 {phoneme} 是这次最值得练的音。
在 {n} 个词里，你有 {k} 个读得偏低（{[words]}）。
它常被听成 {confusedWith}，比如 {minimalPair.a} 和 {minimalPair.b} 容易混。
练法：{tip}（来自 phonetics-detail）
今天先练这 3 个词：{drills}
```

---

## 6. 信息架构

### 6.1 页面清单

| 页面 | 路由 | 说明 |
|---|---|---|
| 测评说明 | `/pronunciation/assess` | 测什么、设备自检、开始 |
| 录音页 | `/pronunciation/assess/[id]` | 逐句、波形、示范音、重录 |
| 计算中 | 同上（状态） | 进度条 + 趣味文案（≤8s） |
| 报告页 | `/pronunciation/report/[id]` | §6.2 |
| 训练计划 | `/pronunciation/plan` | 21 天日历 + 今日 3 句 |
| 历史 | `/pronunciation/history` | 历次报告对比（v1.5） |

### 6.2 报告页结构（从上到下）

1. **结论条**：一句话 + 总分带（不给孤立数字，给区间 + 档位）
2. **六维雷达**：标注哪些是 measured / derived
3. **音素地图**：16 格（不是 48 格，避免大片「未测」），红/黄/绿/灰（灰=样本不足）
4. **Top 3 问题卡**：每张 = 音素 + 你的实际词 + 口型图 + 示范音 + 最小对立对 + 3 个训练词
5. **一致性判断**：「这是口音，不是口误」/「这次是偶发，建议复测」
6. **训练计划 CTA**：生成 21 天计划（付费墙）
7. **复测入口**：7 天后提醒（站内通知）

### 6.3 分享卡片

- 只展示「音素地图 + 一句话」，**不展示总分**（避免攀比与劝退）。
- 卡片底部带小程序码/链接，形成裂变闭环。

---

## 7. 数据模型

新增迁移：`db/migrations/00071_pronunciation_assessment.sql`（现有最大编号 00070）。

```sql
-- 一次测评
CREATE TABLE pronunciation_assessments (
  id            VARCHAR(36) PRIMARY KEY DEFAULT (UUID()),
  user_id       VARCHAR(36) NOT NULL,
  kind          VARCHAR(16) NOT NULL DEFAULT 'diagnosis',   -- diagnosis | retest
  sentence_set  VARCHAR(32) NOT NULL,                        -- v1-cn-16
  status        VARCHAR(16) NOT NULL DEFAULT 'in_progress',  -- in_progress | completed | abandoned
  overall       INT NULL,
  dimensions    JSON NULL,   -- {segmental,suprasegmental,fluency,integrity,intelligibility,consistency}
  phoneme_profile JSON NULL, -- [{phoneme,score,band,confidence,observations,evidenceWords[]}]
  top_issues    JSON NULL,   -- [{phoneme,title,why,fix,drills[]}]
  cost_fen      INT NOT NULL DEFAULT 0,
  started_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  finished_at   DATETIME NULL,
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_assess_user (user_id, created_at)
);

-- 逐句原始分（与 pronunciation_scores 分开，避免污染「练习项」的 upsert 语义）
CREATE TABLE pronunciation_assessment_items (
  id            VARCHAR(36) PRIMARY KEY DEFAULT (UUID()),
  assessment_id VARCHAR(36) NOT NULL,
  sentence_id   VARCHAR(64) NOT NULL,
  ord           INT NOT NULL,
  score         INT NULL,
  accuracy      INT NULL,
  fluency       INT NULL,
  integrity     INT NULL,
  speed         DECIMAL(6,2) NULL,
  words         JSON NULL,   -- [{word, score|null}]
  audio_ms      INT NULL,
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uk_item_assessment_sentence (assessment_id, sentence_id)
);

-- 音素聚合（跨测评累积，用于「进步曲线」）
CREATE TABLE pronunciation_phoneme_stats (
  user_id      VARCHAR(36) NOT NULL,
  phoneme      VARCHAR(8) NOT NULL,
  score        INT NULL,
  observations INT NOT NULL DEFAULT 0,
  band         VARCHAR(8) NULL,    -- ok | watch | weak | critical | unknown
  confidence   VARCHAR(8) NULL,    -- high | medium | low
  updated_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, phoneme)
);

-- 训练计划
CREATE TABLE pronunciation_drills (
  id            VARCHAR(36) PRIMARY KEY DEFAULT (UUID()),
  user_id       VARCHAR(36) NOT NULL,
  assessment_id VARCHAR(36) NULL,
  plan_day      INT NOT NULL,       -- 1..21
  phoneme       VARCHAR(8) NOT NULL,
  items         JSON NOT NULL,      -- [{type:'word'|'pair'|'sentence', text, ipa?, audioUrl?}]
  status        VARCHAR(16) NOT NULL DEFAULT 'pending', -- pending | done | skipped
  score         INT NULL,
  completed_at  DATETIME NULL,
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uk_drill_user_day_phoneme (user_id, plan_day, phoneme)
);
```

**音频不落库**：上传 → 内存中校验 → 调有道 → 丢弃。只在 `pronunciation_assessment_items` 记 `audio_ms` 与分数。

---

## 8. API 契约

统一约定：`getSession()` 守卫；`db` 未配置返回 500；未登录 401；限流复用 `checkRateLimit`。

### 8.1 创建测评

```
POST /api/pronunciation/assess
body: { kind?: "diagnosis" }
resp: {
  assessmentId: string,
  sentences: [{ id, english, chinese, targets: string[] }],
  quota: { free: number, usedToday: number, canPayWithDiamonds: boolean },
  record: { format: "wav", sampleRate: 16000, channels: 1, maxMs: 15000 }
}
errors: 401 / 429（额度用尽）/ 503 unconfigured
```

### 8.2 提交一句

```
POST /api/pronunciation/assess/[id]/item
body: { sentenceId: string, audio: string(base64 wav), durationMs: number }
resp: {
  item: { score, accuracy, fluency, integrity, speed, words: [{word, score}] },
  quality: { ok: boolean, reason?: "too_short" | "too_quiet" | "silent" },
  progress: { done: number, total: number }
}
```

- **质量门在前**：不合格直接返回 `quality.ok=false`，**不调有道、不计费**。
- 幂等：同一 `(assessmentId, sentenceId)` 重复提交，覆盖旧分值（允许重录 1 次）。

### 8.3 完成并生成报告

```
POST /api/pronunciation/assess/[id]/finish
resp: {
  report: {
    overall: number,
    dimensions: {...},
    phonemes: [{ phoneme, score|null, band, confidence, observations, evidenceWords }],
    topIssues: [{ phoneme, title, why, fix, drills }],
    consistency: "systematic" | "sporadic" | "unstable",
    shareUrl: string
  }
}
```

- 幂等：`status=completed` 直接返回缓存结果。
- 少于 8 句有效数据时，返回 `insufficient: true`，只给「样本不足」报告，**不给总分**。

### 8.4 报告与计划

```
GET  /api/pronunciation/report/[id]
GET  /api/pronunciation/plan          → 今日任务 + 21 天进度
POST /api/pronunciation/plan          → 依据最新诊断生成计划（幂等）
```

### 8.5 复用与抽取

- 把有道评测的**调用与映射**从 `src/app/api/youdao/evaluate/route.ts` 抽到 `src/lib/pronunciation-evaluate.ts`，两条路由共用。
- `/api/youdao/evaluate` 保留现有额度/钻石逻辑；测评走**打包计费**（见 §11），不逐句扣。

---

## 9. 内容生产

| 物料 | 数量 | 来源 |
|---|---|---|
| 探针句 | 14 句 | 新写，优先复用 `sentences` 已有句 |
| 探针词表 | ~60 词 | 手写 + 音素标注（`src/lib/pronunciation-probe.ts`） |
| 最小对立对 | 16 组 | 复用 `phonetics-detail.ts` 的 `minimalPairs` |
| 口型图 | 16 个 | 复用 `MouthDiagram` + `phonetics-detail` 的 `mouth` 参数 |
| 示范音 | 16 个 | 复用 `phoneme-audio.ts`（48 条孤立单音） |
| 训练词 | 每音素 12 词 | 新写，按「探针词 + 常用词」组织 |
| 报告文案模板 | 16 套 | 新写，按 §5.5 结构 |

**内容验收标准**：每个目标音素必须有 ≥3 个探针词、≥1 组最小对立对、≥12 个训练词、1 条 15 秒内的示范音。

---

## 10. 技术方案

### 10.1 录音与格式

| 端 | 方案 |
|---|---|
| 桌面/Android Chrome | `MediaRecorder` → `decodeAudioData` → `OfflineAudioContext` 16k → WAV（复用 `src/lib/pcm-wav.ts`） |
| iOS Safari | 同上，但需处理 `audio/mp4` 容器；沿用 `src/lib/recorder.ts` 的格式协商 |
| 微信内置浏览器 | `getUserMedia` 不可用（`mic-error.ts` 已确认）→ 引导外部浏览器 / 小程序 |
| 微信小程序 | `wx.getRecorderManager({ format: 'PCM', sampleRate: 16000, numberOfChannels: 1 })` → 上传裸 PCM → **服务端只加 WAV 头**（把 `pcm-wav.ts` 的头部逻辑移植成 Node 版，不依赖 ffmpeg） |

> 小程序这条路是本 PRD 的关键工程判断：录 PCM 而不是 mp3/aac，可以避免在服务器上装 ffmpeg，也避免转码带来的音质损失。

### 10.2 质量门前置

在服务端（或前端）计算：时长、RMS 音量、静音占比、削波比例。任一不达标 → 返回 `quality.ok=false`，**不消耗有道调用**。这直接决定成本，必须做。

### 10.3 渠道策略

- **H5 为主**：微信外打开体验最好，也是分享卡片落地页。
- **小程序为辅**：承担「微信内打开」的兜底与裂变入口；录 PCM 上传。
- **不在小程序里做**：实时对话、长音频、复杂动画。

### 10.4 纯函数与单测

新增 `src/lib/pronunciation-diagnosis.ts`（聚合、band、consistency、置信度），配套 `src/__tests__/pronunciation-diagnosis.test.ts`。vitest 是 node 环境，这些逻辑必须与 React 解耦——这也是把算法放 lib 而不是组件里的原因。

---

## 11. 成本与限额

- **成本公式**：`cost = 有效句数 × 单次评测单价 C`。C 以有道实际账单为准，不在此拍数字。
- 一次诊断 = 最多 14 次调用；免费用户每月 1 次；会员每月 4 次；超额用钻石（复用 `AI_OVERAGE_DIAMOND_COST` 体系）。
- 训练营 = 21 天 × 3 句 + 2 次复测 × 14 句 ≈ 91 次调用，按 99–129 元定价，毛利需 ≥ 70%。
- `pronunciation_assessments.cost_fen` 必须落库，供运营对账；这是「AI 成本可观测」的最低要求。

---

## 12. 埋点与指标

**漏斗**：曝光 → 开始 → 授权成功 → 完成第 1 句 → 完成 14 句 → 看到报告 → 点 CTA → 付费

| 指标 | 目标 |
|---|---|
| 开始 → 完成率 | ≥ 60% |
| 报告页停留 | ≥ 40s |
| 报告 → 分享率 | ≥ 5% |
| 报告 → 付费转化 | ≥ 5% |
| 评测失败率 | < 3% |
| 录音质量不合格率 | < 15% |
| 单次诊断成本 | 记录并监控，不设死值 |

---

## 13. 灰度与实验

| 周 | 范围 | 验证什么 | Gate |
|---|---|---|---|
| W1 | 内部 + 20 用户 | 录音链路（三种端）、报告可读性 | 无阻断性 bug |
| W2 | 100 用户 | 用户能否复述「我的问题是什么」 | ≥ 70% 能复述 |
| W3 | 500 用户 | 付费墙 A/B（99 vs 129；先预约 vs 直接买） | 转化 ≥ 5% |

A/B 只做**定价与 CTA 文案**，不做算法参数（样本不够，会得出噪声结论）。

---

## 14. 风险与合规

| 风险 | 应对 |
|---|---|
| 归因是推断，可能误导 | 三级可信度标注；样本 < 3 不出分；报告页写明「基于词级评分的推断」 |
| 有道词级 ≠ 音素级 | v2 接音素级引擎（讯飞/阿里/Azure），报告结构不变，只换数据源 |
| 微信内录音不可用 | 渠道分流（§10.3）；检测到微信内置浏览器直接引导 |
| 未成年人 | 沿用 `children-privacy` 的家长同意流程；不展示排名 |
| 生成式 AI 备案 | LLM 只做措辞润色；未配置时模板可用；上线前走内容安全评估 |
| 隐私 | 音频不落库、不留存；只存分数与时长 |
| 评分公信力 | 报告不声称「等同雅思/CEFR」，只做「可懂度」描述 |

---

## 15. 里程碑

| Sprint | 交付 | 验收 |
|---|---|---|
| S1（1 周） | 探针句/词表 + `pronunciation-diagnosis.ts` + 单测 | 单测覆盖 band/confidence/consistency 边界 |
| S2（1.5 周） | 4 个 API + 录音组件 + 报告页（规则版，无 LLM） | 内部 20 人跑通三端 |
| S3（1 周） | 训练计划 + 付费墙 + 埋点 + 小程序录音兜底 | W3 灰度 gate |

---

## 16. 开放问题

1. 有道 ISE 对「整句多词」的词级分是否稳定？需要用 20 条真人录音校准一次，确定 `obs` 的可用率。
2. 16 个音素是否够？是否需要加 /ʒ/、/dʒ/、/tr/、/dr/（国内教材体系里有）——建议 v1.5 再扩。
3. 训练营的交付形态：站内每日任务，还是微信群 + 打卡？后者完课率高但运营重。
4. 定价 99 还是 129？取决于 W3 的 A/B，不提前拍。
5. 是否要在报告里放「与同水平用户对比」？没有数据前**不放**，避免编造分位。
