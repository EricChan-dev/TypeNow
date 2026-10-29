# 动画跟练（视频课）模块

边看动画边把台词敲出来。视频**一句一句地停**：播到这句的 `endMs` 就暂停，
等你敲完再播下一句。形态 1:1 对齐句乐部的「视频课程 × 中译英/听写」。

上线状态：**MVP，跑通了一集（《西游记》L5-01 The Monkey，77 句 / 336.8s）**。
下面「已知缺口」那节写清了还差什么，别把它当完成品。

---

## 一、为什么视频「从属于练习引擎」

句乐部 v1.13.0 的更新日志里有一条「修视频分段暂停的兼容性问题」，这条日志
暴露了它的骨架：视频是按句切段的，不是「视频连续播、上面叠一个输入框」。

反过来做有两个死结：

1. **画面会比句子快。** 你在敲第 3 句时画面已经到第 7 句，视觉信息对不上手上
   的动作，等于边看边分心。
2. **无法定义「练到哪了」。** 连续播放没有「当前句」这个可持久化的位置，断点
   续看只能记时间戳，而时间戳落在一句话中间时，恢复出来是半句。

所以**句子是唯一的数据单位**：视频只给句子补一对 `{startMs, endMs}`。于是
「看」「听写」「中译英」共用同一条时间轴，切模式不需要重新对齐。

---

## 二、数据层

三处 schema 增量：`db/migrations/00062_video_course.sql`（前两层）+
`db/migrations/00063_sentence_timelines.sql`（时间轴）。

| 表 | 字段 | 说明 |
|---|---|---|
| `courses` | `content_type` enum(`text`,`video`) 默认 `text` | 判断依据是**这个字段**，不是分类 |
| `lessons` | `media_url` / `poster_url` / `duration_ms` | 一集一个视频 |
| `sentence_timelines` | `sentence_id`(PK) / `lesson_id` / `start_ms` / `end_ms` | 只存视频课的句子；文本课一行不占 |

`start_ms` 用 `NULL` 而不是 `0` 的原因：0 是合法时间点（第一句就从 0 开始），
用 0 当哨兵值会让「这句话没有时间轴」和「这句话在片头」混为一谈。旁表里同理 ——
导入时缺时间轴的句子**跳过不写**，不写 0。

### 为什么时间轴是旁表而不是 `sentences.start_ms`

最初的设计就是给 `sentences` 加两列，**在生产库上执行失败并把写链路堵停了 9 分钟**：

- `sentences` 上有 FULLTEXT 索引（`search_text` 生成列），InnoDB 因此
  **既不支持 `ALGORITHM=INSTANT` 也不支持 `ALGORITHM=INPLACE`**
  （实测：`InnoDB presently supports one FULLTEXT index creation at a time`），只能退化成 COPY；
- COPY 是「拷进临时表再换名」，**期间整表锁写**。该表 54 万行 / 2.6 GB，
  拷了 9 分钟没完，九条后台 `UPDATE sentences SET sentence_structure=...`
  全堵在 `Waiting for table metadata lock`，最后 `KILL` 掉才恢复。

换成旁表后就是一条 `CREATE TABLE`：秒级完成、零锁风险，而且时间轴本来只有
视频课的句子才有。**教训：不要为了加两个可空整数列去重建 2.6 GB 的主表。**

不建外键的原因：句子是「整课硬删再灌」，有外键会因删除顺序撞约束；且线上历史
数据里 `sentences.lesson_id` 存在指向已软删课时的脏行，外键会直接建不上。
一致性由导入脚本保证：按 `lesson_id` 先删时间轴再删句子，句子插完再批量插时间轴。

`dependency_analysis` 直接透传句乐部的分析树 —— 两边字段本来就同构
（`root` / `sentence` / `edges[{label,source,target}]` / `nodes[{id,dep,pos,tag,head,word,lemma,phrase,end_idx,head_id,children,left_edge,start_idx,right_edge}]`）。

---

## 三、导入一集的完整流程

```bash
# 1. 从句乐部拉 candidates（需要登录 cookie + x-signature，见 /tmp/jlbapi.mjs 的思路）
#    产出 /tmp/jtw_course1.json

# 2. 转成我们的格式（洗水印、秒→毫秒、时间轴单调性自检）
npx tsx scripts/convert-julebu-video.ts /tmp/jtw_course1.json /tmp/jtw_canonical.json /media/journey-west-s1e01.mp4

# 3. 灌库（先 --dry 看一眼）
npx tsx scripts/import-animation-course.ts /tmp/jtw_canonical.json --dry
npx tsx scripts/import-animation-course.ts /tmp/jtw_canonical.json
```

两个脚本都是**幂等**的：课程按 `(title, category_key)` 认领、课时按
`(courseId, title)` 认领、句子整课硬删再灌。

### 水印必须整段删除，不能替换成空格

句乐部在**原有空格的位置**插入零宽字符
（`U+200C/U+200D/U+2061–U+2064`），例如 `"beginning " + 一串零宽 + "of"`。

- 整段**删除** → `"From the beginning of time, ..."` ✅
- 替换成**空格** → `"beginning  of"`（双空格，按空格切词会多出空 token）❌

而且这些水印**不只在正文里**：`dependency_analysis` 的 `node.phrase`、
`sentence` 这些上游自己拼的展示串同样带。所以清洗是递归的
（`deepClean`），只清 `english` / `chinese` 会漏掉一整块。

---

## 四、接口

复用 `/api/courses/sentences`，只多一个 opt-in 参数：

```
GET /api/courses/sentences?lessonId=<id>&order=sequence
```

**不带 `order=sequence` 时该接口会按 `user×lesson` 的种子把课时内句子混排**
（文本课防「背下一句」用的）。视频课必须跳过 —— 混排会让播放器播第 3 句时
练习区显示第 41 句。默认行为完全不变。

词汇骨架由 `alignWordsWithEnglish(english, words)` 重建，所以下发的 `words`
与 `english` 的空格分词一一对应，标点也会作为独立 token 出现。

---

## 五、页面

| 路由 | 作用 |
|---|---|
| `/home/animation` | 动画课列表（`content_type = 'video'`） |
| `/home/animation/[courseId]` | 课时列表 |
| `/home/animation/[courseId]?lesson=<id>` | 跟练界面 |

组件：`src/components/home/animation/AnimationPractice.tsx`
样式：`src/app/home/animation/animation-practice.css`（加法层，必须排在 `practice.css` 之后）

**不复用** `DictationPractice.tsx`（6000 行、命令式替换 `main#practiceContent`）：
视频需要常驻播放器 + 变化的练习区，塞进去会把两边都改脏。但**复用**同一套
`.practice-shell` CSS 与逐词输入交互，视觉上仍是同一个产品。

### 交互

- 空格 播放/暂停（焦点在输入框时不拦截，空格是「确认当前词」）
- `←` / `→` 上一句 / 下一句
- 进度条上的刻度点 = 句子边界，拖动按「位置所属的句子」跳转（而不是裸 seek）
- 字幕两个开关：EN / 中
- 敲完一句自动播下一句；`Perfect` 0 错 / `Good` ≤2 错 / `Keep trying` 更多

---

## 六、已知缺口（别当它是完成品）

1. **进度不落库。** `practice_sessions.mode` 是数据库枚举，只有
   `dictation/puzzle/learning/speaking`。视频模式接进去要改枚举 + 迁移，
   MVP 先用 localStorage（`anim_pos_<lessonId>`）记断点续看。代价：换设备不同步、
   不计入连续天数/金币。
2. **没有结果页。** 演完最后一句只是把状态置成 `finished`，没有汇总。
3. **占位视频。** `public/media/journey-west-s1e01.mp4` 是 ffmpeg 生成的
   testsrc + 时间码，**只为验证时间轴对齐**，拿到正版素材后直接替换。
4. **只导入了一集。** 《西游记》共 108 集，`coursesPreview` 只回 12 条，
   全量课程列表接口还没找到（`courses.*` 下逐个试过，没有分页列表）。
5. **没有做视频格式探测。** 句乐部只收 H.264 + AAC 的 MP4（H.265/AV1/AC-3 直接
   拦），我们这边还没有上传入口，导入走脚本，暂时不校验。

---

## 七、验证记录（2026-10-29）

在 `typenow_anim`（MySQL 8.0，容器 `otest-scratch-mysql` 的独立库）上跑通：

- `drizzle-kit push` 应用三处 schema ✅
- 转换：77 句 / 336.8s / 平均 4.37s 一句 / 最长句 86 字符 ✅
- 清洗后整份 JSON 的隐形字符数 = **0**（含 `dependency_analysis`）✅
- 入库：77 行，`start_ms` 2292、`end_ms` 336788，`words_count` 合计 598 ✅
- `content_type=video` / `category_key=animation` / `sub_category_key=little_fox` ✅
