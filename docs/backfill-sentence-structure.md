# 批量补「语法结构」数据（sentence_structure）运行手册

> 目标：把 `sentences.sentence_structure` 的空缺补齐（老数据覆盖率约 29%，补齐后练习页
> 复习屏的「语法结构视图」才对每一句都可用）。
>
> 本文是 2026-11-01 那次中断运行留下的快照 + 复跑步骤。**不需要改代码**，脚本已经在仓库里。

---

## 0. 一句话结论

```bash
# 1) 先起隧道（自愈循环，见 §3）
# 2) 再跑（并发 16 是实测最优，别开 32）
STRUCTURE_CONCURRENCY=16 LLM_CONCURRENCY=16 npx tsx scripts/analyze-structure.ts
```

耗时约 **11 小时**、成本约 **¥500–850**（取决于峰谷时段，见 §2）。可随时中断，重跑自动续。

---

## 1. 进度快照（2026-11-01 15:2x 主动停止）

| 项 | 数值 |
|---|---|
| 已发布且在用的句子 | 621,995 |
| 本次开始时已有结构 | 181,238（29.1%） |
| 本次开始时待补 | 439,375（另跳过 153 条「无分词」句子） |
| **本轮已完成** | **10,050** |
| **剩余待补** | **≈ 425,900** |
| 实测速率（并发 16） | **10.7 句/秒** |
| 剩余耗时（按 10.7/s） | **≈ 11 小时** |
| 失败 | 16 条 / 10,050（0.16%，JSON 解析失败，下轮自动重试） |
| 429 限流 | 0 次 |

> 停止方式：`pkill -f analyze-structure`。**不会**留下半截数据 —— 每句是一个独立
> UPDATE，待补口径是「`sentence_structure` 为 NULL 或空数组」，重跑自然续上。

---

## 2. 成本（实测，不是拍脑袋）

### 用的模型

`deepseek-flash` → 对应 **DeepSeek-V4.1-Flash-1017**（官方价目表的 MODEL VERSION 列）。
配置在 `scripts/llm-provider.ts:38`，可用 `DEEPSEEK_MODEL` 覆盖。

**关键**：脚本给 DeepSeek 传了 `thinking: { type: "disabled" }`（`scripts/llm-provider.ts:104`）。
开思考时同一条句子要吐 2000+ 推理 token（实测 2610 / 2490），**成本 ×10、速度 ×5 慢**；
关掉后输出只有 ~172 token。这一项决定这活能不能干得动，改前端先看这里。

### 单句 token（10 条按长度分位抽样，同 prompt / 同参数直连 API）

```
输入 371 = 缓存命中 154（系统提示被自动前缀缓存）+ 未命中 218
输出 172
```

### 单价（官方，美元 / 1M token）

| | 峰时 | 谷时 |
|---|---|---|
| 输入·缓存命中 | $0.006 | $0.003 |
| 输入·未命中 | $0.30 | $0.15 |
| 输出 | $1.20 | $0.60 |

峰时 = UTC 01:00–04:00 与 06:00–10:00 工作日（**北京时间 09:00–12:00、14:00–18:00**），
其余时间与周末全天**半价**。

### 估算

- 单句 ≈ **$0.00027 ≈ ¥0.0019**（峰时）
- 43.6 万句全程峰时 ≈ **$119 ≈ ¥844**
- 全程谷时 ≈ **¥422**
- 实际情况通常两者之间（跨昼夜），本轮从 14:57 起跑，预计 **¥500–600**

省钱三选一（随时切，已完成的不浪费）：

1. **等到北京时间 18:00 之后再跑** —— 单价直接减半；
2. 换 `glm-4.5-flash`（智谱免费档）—— 零成本，但并发只能 2、每分钟限流、
   结构校验通过率更低，估计 3–4 天；
3. 缩小范围：`npx tsx scripts/analyze-structure.ts <课程标题子串>` 只跑指定课程。

---

## 2.5 范围口径：**只补已发布课程**

三个回填脚本（`analyze-words.ts` / `analyze-structure.ts` / `analyze-chunks.ts`）
的待补查询**一律带 `courses.is_published = 1`**，下架课不进待补集。

为什么（2026-10-29 线上实测）：

| 口径 | 句子总数 | 缺 words | 缺 structure | 缺 chunks |
|---|---|---|---|---|
| 所有课程（旧口径） | 656,779 | 50,968 | 275,378 | 211,918 |
| **仅已发布（新口径）** | **421,885** | **26,729** | **156,142** | **100,465** |
| 省掉 | 234,894 | 24,239（48%） | 119,236（43%） | 111,453（53%） |

下架课（`is_published = 0`，354 门 / 234,894 句）用户根本看不到，
给它们生成结构、音标、chunks 是纯烧钱的死数据 —— 按旧口径有一半开销打在这里。

代价是三种范围（全库 / 标题子串 / `--top=N`）都必须 join 到 `courses`，
**不能**再走「全库就不 join」的快捷分支。省两次 join 换 43% 的浪费不值得。

> 注意：`--top=N` 本来就在取课程时带 `is_published = 1`，所以历史上按 Top N
> 跑的那些轮次**没有**被下架课污染；只有「全库」模式会踩这个坑。

`split-sentences.ts`（旧的一次性切分脚本）仍然不关联 `courses`，若还要用它需自行加过滤。

---

## 3. 前置：数据库隧道（必须）

本地 `.env.local` 的 `DATABASE_URL` 指向 `127.0.0.1:13307`，那是一个 SSH 隧道，不是真库。
**裸 `ssh -N` 不会自动重连**，链路 15–30 分钟掉一次（见 `docs/ops-server-notes.md` §6），
40 万句的长跑必须用自愈循环：

```bash
cat > /tmp/typenow-tunnel-keepalive.sh <<'EOF'
#!/bin/bash
while true; do
  echo "[$(date '+%H:%M:%S')] 建立隧道..."
  ssh -N -o ServerAliveInterval=15 -o ServerAliveCountMax=3 -o ExitOnForwardFailure=yes typenow-db
  echo "[$(date '+%H:%M:%S')] 隧道断开 (exit=$?)，5 秒后自动重连"
  sleep 5
done
EOF
chmod +x /tmp/typenow-tunnel-keepalive.sh
nohup /tmp/typenow-tunnel-keepalive.sh > /tmp/typenow-tunnel.log 2>&1 &

sleep 5 && lsof -nP -iTCP:13307 -sTCP:LISTEN   # 看到 LISTEN 才算通了
```

跑完记得收尾：`pkill -f typenow-tunnel-keepalive`（别把隧道一直挂在后台）。

---

## 4. 运行

```bash
# 全库补齐（推荐参数）
STRUCTURE_CONCURRENCY=16 LLM_CONCURRENCY=16 \
  nohup npx tsx scripts/analyze-structure.ts > /tmp/typenow-structure-batch.log 2>&1 &

# 只看不写（会真的调模型，用来试 prompt）
npx tsx scripts/analyze-structure.ts --dry --limit=3

# 只跑某门课
npx tsx scripts/analyze-structure.ts 人教版八年级上册

# 小批量
npx tsx scripts/analyze-structure.ts --limit=200
```

### 并发怎么定：**16，不要 32**

实测（同一批待补句子，DeepSeek）：

| 并发 | 速率 | 429 | 结论 |
|---|---|---|---|
| 4 | 2.9 句/s | 0 | 太慢 |
| 8 | 6.0 句/s | 0 | 保守可用 |
| **16** | **11.5 句/s** | **0** | **推荐** |
| 32 | 前 2 分钟 20/s，随后被 429 拖到 <1/s | 大量 | **别用**：退避重试白烧 token |
| 64 | 18.6 句/s（短跑） | 有 | 长跑会崩 |

两个变量必须同时设：外层 worker 池 `STRUCTURE_CONCURRENCY`、provider 信号量
`LLM_CONCURRENCY`（`scripts/llm-provider.ts` 里的 Limiter），只调一个不生效。

---

## 5. 监控 / 停止 / 续跑

```bash
tail -f /tmp/typenow-structure-batch.log        # 每 50 句一行进度 + ETA
grep -c 429 /tmp/typenow-structure-batch.log    # 限流次数（应为 0）
grep -c FAIL /tmp/typenow-structure-batch.log   # 失败条数（<1% 属正常）

pkill -f analyze-structure                      # 停止
npx tsx scripts/analyze-structure.ts            # 重跑 = 续跑（幂等）
```

进度也可以直接查库：

```sql
SELECT COUNT(*) FROM sentences
WHERE deleted_at IS NULL AND (sentence_structure IS NULL OR JSON_LENGTH(sentence_structure)=0);
```

---

## 6. 本次对脚本的改动（`scripts/analyze-structure.ts`）

跑之前补了三处，都是长跑才会踩到的坑：

1. **软删除过滤**（`isNull(sentences.deletedAt)`）
   线上有 4 万条 `deleted_at` 非空的句子同样没有结构，不过滤等于白花 4 万次模型调用。

2. **写库连续失败的熔断**
   隧道断掉后每条 UPDATE 都会抛错，但模型钱已经花了。现在的判据是
   「连续失败 ≥100 次 **且** 持续 >120 秒」才中断 —— 只看次数的话 20 句/秒下 1 秒就凑满，
   而隧道自愈要 ~50 秒，那样一次网络抖动就会干掉 11 小时的任务。失败期间每条睡 1 秒，
   自然把整批降速，给隧道自愈留时间。

3. **跳过「无分词」句子**（全库仅 153 条）
   这类句子生成不出成分。**不能**写空数组——待补口径把「空数组」也算待补，会被反复捞回来，
   永远跑不完；直接跳过则每次只是多算一次分词，零成本。

---

## 7. 已知坑（踩过的）

- **`words` 数组含标点条目**：`/api/courses/sentences` 用 `alignWordsWithEnglish` 以
  `tokenizeEnglish` 为骨架重建 `words`，每个标点也占一条（`pos=标点`）。而成分的
  `start/end` 是 `dictationTokens` 口径（标点不占位）。按下标取 `words[start]` 会串词，
  `structured-answer.ts` 里已按「至少含一个字母/数字」过滤，改动这里要留神。
- **单句失败不写空数组**：脚本把「LLM 返回但校验后 0 条成分」记为失败、保持 NULL，
  下轮重试。别改成写 `[]`。
- **`sentence_structure` 是 JSON 列**：加 `translation` 字段不需要 DDL，这也是成分翻译
  选择「写回同一列」而不是新建表的原因（本仓没有迁移执行器，线上 DDL 要手工跑）。
- **别在峰值时段长时间跑**：UTC 01–04 / 06–10 是双倍价。

---

## 8. 跑完之后

1. **练习页覆盖率变化**：复习屏「语法结构视图」默认开启，之前 71% 的句子会显示
   「本句暂无语法解析」+ 单词视图；补完后绝大部分句子直接进结构视图。
2. **成分中文仍走懒生成**：批量只写 `role/type/text/explanation`，不含 `translation`。
   用户第一次看到某一句时，前端调 `/api/sentences/[id]/structure-translations`
   生成并写回同一个 JSON 列（按用户 40 次/分钟限流）。
   → 只有**真正被看到**的句子才付这份钱，不需要在批量里多生成一份。
3. 抽查建议：随机取 20 句看 `start/end` 与 `text` 是否仍然对得上（脚本写入前已校验，
   但换模型/换 prompt 后要重新确认）。
