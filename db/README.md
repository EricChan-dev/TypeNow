# 数据库目录说明

> 本目录前身是 `supabase/`，是 Supabase 时期的命名遗留。2026-09-26 已重命名为 `db/`。

## 权威顺序

| 位置 | 作用 |
|---|---|
| `src/lib/db/schema.ts` | **日常改结构的地方**（Drizzle 定义）。e2e 测试库由 `drizzle-kit push` 从这里生成 |
| `schema-snapshot.sql` | **线上实际结构的只读快照**（仅结构无数据），用于比对 |
| `migrations/*.sql` | 已对线上执行过的增量 DDL |

**改结构时的约束**：`migrations/` 与 `schema.ts` 必须同步修改。e2e 走
`drizzle-kit push`（不读 `migrations/`），生产走手工执行 `migrations/`，
两条路径只有靠人工保持一致。

⚠️ 但这**不等于**「`migrations/` 能从零建库」—— 见文末「迁移重建不了整库」。

⚠️ **新建迁移前先 `ls migrations/` 看尾号**：目录里已出现编号撞号——`00069`
（user_partner_tier / wecom_kf）与 `00083`（strategic_partner_tier / user_password_hash）
各被两个文件占用（2026-11-30 核实）。撞号使执行顺序无法从编号推断；`00050` 文件头还留有
「与远端撞号改 00050」的先例，说明这是会反复发生的坑。已撞号的两组请回头在文件头互相标注执行顺序。

**`migrations/` 里允许纯数据修复**（不是只有 DDL）。已有先例：`00054`（解冻历史
`cooling` 佣金）、`00057`（知识库发布 + 课程下线/归类）。这类文件的要求与 DDL 相同：
写清为什么、怎么回滚、重复执行会怎样；它们**不参与 e2e 建库**（e2e 走
`drizzle-kit push`），只在手工重建线上库时有用。

**新增表必须显式写排序规则**：`DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`。

不写的后果（2026-09-27 实际踩到，排查了很久）：MySQL 8 的服务器默认是
`utf8mb4_0900_ai_ci`，于是新表与既有表（含 `users`）**排序规则不一致**。一旦有查询
把两张表 JOIN 起来比较字符串列，MySQL 直接报
`ERROR 1267 Illegal mix of collations ... for operation '='`，表现为
**某个页面莫名 500**，而服务端日志里往往看不到有用信息（错在驱动层就抛了）。

当时生产库里就躺着 4 张这种表（`post_likes` / `practice_sessions` /
`task_logs` / `user_feedback`），直到新写的后台反馈接口做了
`user_feedback LEFT JOIN users` 才炸出来（见 `00021_unify_collation.sql`）。

⚠️ **e2e 抓不到这类问题**：它的库是 `drizzle-kit push` 一次性生成的，所有表排序规则
天然一致 —— 但一致在**服务器默认值**上，与生产用的 `utf8mb4_unicode_ci` 并不是同一个
（见下面「`drizzle-kit push` 不会应用表级 COLLATE」）。所以只能靠核对线上库：

```sql
SELECT table_collation, COUNT(*) AS tables
FROM information_schema.tables
WHERE table_schema='typenow' AND table_type='BASE TABLE'
GROUP BY table_collation;
-- 只应有一行；出现第二行就说明漂移了
```

## 关于被删除的 10 个文件

2026-09-26 删除了 `init-all.sql` 与 `migrations/00001`–`00008`、`00010`，
共 10 个文件。原因：**它们是 PostgreSQL DDL，不是 MySQL**。

判定依据（这些文件里没有任何 MySQL 特征，却大量出现 PG 专有语法）：

- `auth.users`、`public.` schema、`CREATE POLICY` / `ROW LEVEL SECURITY`
- `UUID`、`gen_random_uuid()`、`JSONB`

把它们当 MySQL 迁移执行会直接报错。而当时的文档（`CLAUDE.md`、`README.md`、
`docs/architecture.md`）却写着「`db/migrations/*.sql` 里面是 MySQL DDL，
新增迁移后需在生产库手动执行」——照着做会在 10 个文件里踩空。

删除后 SQL 级别的结构记录由 `schema-snapshot.sql` 接管。
**如需查阅原文**，git 历史里仍在：

```bash
git show <旧提交>:supabase/migrations/00001_initial_schema.sql
```

## 现存迁移（均为 MySQL）

| 文件 | 内容 | 执行顺序要求 |
|---|---|---|
| `00009_tasks_feed_feedback.sql` | `task_logs` / `posts` / `user_feedback` 等 | 先 DDL |
| `00011_practice_sessions.sql` | 练习会话恢复槽位 | 先 DDL |
| `00012_trial_claim.sql` | `users.trial_claimed_at`（体验会员一次性领取）+ 存量回填 | 先 DDL |
| `00013_invite_purchase.sql` | `task_logs.task_type` 追加 `invite_purchase`、幂等键改为 `(task_type, ref_id)` | 先 DDL |
| `00014_stats_time_indexes.sql` | 后台时间范围统计所需的索引 | 顺序无关 |
| `00015_sentences_indexes.sql` | 句子列表页的两条索引（解决全表扫 + filesort） | 顺序无关（大表建索引，见文件头） |
| `00016_soft_delete.sql` | 课程 / 课时 / 句子改为软删除 | **先 DDL**（代码依赖新列） |
| `00017_missing_indexes.sql` | 补两条后台筛选缺失的索引 | 顺序无关 |
| `00018_feedback_handling.sql` | 用户反馈的「处理流转」字段 | 先 DDL |
| `00019_purge_word_dict_cache.sql` | 清空单词释义缓存（一次性数据修复） | ⚠️ **先部署代码**，否则旧代码会把缓存重新灌成坏数据 |
| `00020_user_acquired_courses.sql` | 「获取课程」改为服务端记录 | **先 DDL**（代码依赖新表） |
| `00021_unify_collation.sql` | 统一 4 张表的排序规则（修复后台反馈页 500） | 顺序无关 |
| `00022_admin_audit_logs.sql` | 后台操作审计日志 | **先 DDL**（代码依赖新表） |
| `00023_user_signup_source.sql` | 注册来源归因（`users.signup_channel` + `signup_source`） | **先 DDL**（代码依赖新列） |
| `00024_analytics_visitor_id.sql` | 匿名访客长期身份（`analytics_events.visitor_id` + 索引） | **先 DDL**（代码读写新列；执行后需重新生成结构快照） |
| `00027`–`00030` | 金币体系 / 会员每日赠钻 / 季度档 / 教材版本（见 docs/implementation-plan-2026-09.md §7） | **先 DDL**（代码依赖新列与新枚举值） |
| `00031_sentence_search.sql` | `sentences.search_text` 生成列 + FULLTEXT ngram 索引（后台全库句子搜索） | **先 DDL**。⚠️ 这是**表重建**（约 16 分钟，重建期间写入被阻塞）；`drizzle-kit push` **建不出这个索引**，e2e 侧由 `tests/e2e/helpers/db.ts` 的 `ensureSentenceSearchIndex()` 补建 |
| `00032_lifecycle_notifications.sql` | `notifications` 表 + `users.notify_opt_out_at`（退订位）+ `users.last_expiry_at`（上次到期时刻，主动触达体系用） | **先 DDL**（代码依赖新表与新列） |
| `00033_pronunciation_scores.sql` | `pronunciation_scores` 表（跟读评分，**按练习项**一行，重录覆盖） | **先 DDL**（代码依赖新表；⚠️ `id` 的默认值必须由迁移提供 —— schema.ts 那份只作用于 e2e 的 push，**生产库只认本文件**；⚠️ `sentence_id` 是 `VARCHAR(64)`，存的是练习项 id（含分块句的 `<原句 id>_c<n>`，39 字符），写小成分块就存不进来；执行后需重新生成结构快照） |
| `00034_study_plans.sql` | 学习计划第一期：`study_plans` / `study_plan_words`（智能逐单元学习 + 到期复习） | **先 DDL**（代码依赖新表） |
| `00035_course_ai_meta.sql` | `course_ai_meta`：课程简介 + 课节语法点 / 句子复杂度，DeepSeek 生成、DB 缓存 | **先 DDL**（代码依赖新表） |
| `00036_captcha_challenges.sql` | `captcha_challenges`：图形滑块验证码（发短信前出题，防换 IP 池盗刷） | **先 DDL**（代码依赖新表） |
| `00037_withdrawal_handled_and_self_referral.sql` | ① 提现人工核对标记（`handled_at` / `handled_by` / `handled_note`）② `partner_risk_flags.flag_type` 追加 `self_referral` | **先 DDL**（代码依赖新列与新枚举值） |
| `00038_partner_debts.sql` | `partner_debts`：退款回扣产生的欠款（钱付不出去、佣金却已结） | **先 DDL**（代码依赖新表） |
| `00039_user_notices.sql` | `user_notices`：站内通知（消息中心）。**与 `notifications` 是两回事，不要合并** | **先 DDL**（代码依赖新表） |
| `00040_payment_refunds.sql` | `payment_refunds`：退款流水（不并入 `payment_orders` 的状态机） | **先 DDL**（代码依赖新表） |
| `00041_ai_usage_log.sql` | `ai_usage_log`：AI 用量日志，admin 成本看板的数据源 | **先 DDL**（代码依赖新表） |
| `00042_diamond_log_ai_overage.sql` | `diamond_logs.type` 追加 `evaluate` / `analyze`（AI 超额扣钻） | **先 DDL** |
| `00043_diamond_writeoff.sql` | `diamond_logs.type` 追加 `writeoff` + 为存量已注销用户补冲销流水 | **先 DDL**（枚举先行；补流水那部分是纯数据） |
| `00044_attempt_idempotency.sql` | 学习链路幂等凭证：`practice_records.attempt_id`、`review_queue.last_attempt_id`、`subscriptions.payment_order_id` 唯一索引 | **先 DDL**（代码依赖新列） |
| `00045_withdraw_disposal.sql` | 提现资金处置动作（确认未打款时按 `claimed_commission_ids` 精确回滚佣金） | **先 DDL**（代码依赖新列） |
| `00046_study_plan_answers.sql` | `study_plan_answers`：学习计划逐次作答流水（哪天、哪个词、哪种模式、对错） | **先 DDL**（代码依赖新表） |
| `00047_knowledge_lessons.sql` | `knowledge_lessons`：知识库 4 个频道的文章正文 | **先 DDL**（代码依赖新表） |
| `00048_free_time_usage.sql` | `free_time_usage`：免费档每日练习时长记账，一个 (user, 上海日历日) 一行 | **先 DDL**（代码依赖新表） |
| `00049_user_feedback_via.sql` | `user_feedback` 增加「整理方式」标记（AI 小咪识别反馈后自动整理落库） | **先 DDL** |
| `00050_check_in_goal_default_50.sql` | 打卡目标口径：默认 50 句 / 最低 20 句 / 上限取消 + 两条存量口径回填 | 顺序无关（原拟编号 `00049`，与远端撞号改 `00050`） |
| `00051_partner_redeem.sql` | 佣金兑换会员时长：`partner_commissions.status` 追加 `redeemed` + `partner_redeems` 流水 | **先 DDL** |
| `00052_partner_transfer_bill.sql` | 新版微信商家转账：`out_bill_no` / `wx_transfer_state` / `wx_package_info` + 唯一索引 | **先 DDL**。拆表操作时另手工留了备份表 `withdrawal_requests_pre_00052`（**非本文件创建**，后由 `00061` 删除） |
| `00053_wechat_payment_channels.sql` | 微信支付渠道：JSAPI / H5 支付与同应用 `openid` 校验所需列 | **先 DDL**（代码依赖新列） |
| `00054_partner_no_cooling.sql` | 取消佣金冷静期（当日可提、即日结）：改列默认值 + 解冻历史 `cooling` 佣金（**纯数据修复**） | **与部署顺序无关**（两种序的差别见文件头） |
| `00055_tts_cache_audio_data_mediumtext.sql` | `tts_cache.audio_data` 扩容 `TEXT` → `MEDIUMTEXT`（音频超 65 535 字节后写入失败） | **先 DDL**（否则预生成音频存不进去） |
| `00056_partner_split_and_auth.sql` | 免确认授权 + 自动拆单：`withdrawal_transfers`、`partner_transfer_authorizations` | **先 DDL**（代码依赖新表） |
| `00057_content_publish_and_categorize.sql` | 内容发布 + 课程归类（**纯数据迁移，无结构变更**） | 随代码发布执行 |
| `00058_practice_completed_rounds.sql` | `practice_sessions` 完成轮次计数（`completed_rounds` / `first_completed_at`），「已练 N 次」的数据源 | **先 DDL**（代码依赖新列） |
| `00059_practice_session_round_token.sql` | `practice_sessions.last_round_id`：轮次幂等判定从时间戳换成显式凭证（补 `00058` 的洞） | **先 DDL**（代码依赖新列） |
| `00060_client_error_and_favorites.sql` | 补记 `client_error_reports` / `sentence_favorites` 建表 DDL（线上早已存在，此前没有任何迁移文件） | 顺序无关，线上**无需执行**（`IF NOT EXISTS` 无操作） |
| `00061_drop_withdrawal_pre_00052.sql` | 删除 `00052` 拆表时留下的备份表 `withdrawal_requests_pre_00052`（0 行、无代码引用） | 顺序无关 |
| `00078_invite_code_5_digits.sql` | 邀请码统一改成 5 位数字（**纯数据迁移**）：存量 8 位老码按乘法置换重发，幂等可重跑（只处理非 5 位数字的行）。**已于 2026-11-22 在生产库执行** | **顺序无关**（两种序都安全，见文件头；老链接/老海报会立刻失效） |
| `00079_invite_code_shuffle.sql` | 邀请码洗牌（**纯数据迁移**）：00078 的乘法置换按 id 线性推进（相邻两个用户恰好差 7919），改成 10 万码全域 `RAND()` 洗牌后按随机顺序分配。**已于 2026-11-22 在生产库执行** | 顺序无关；**一次性、不要重跑**（重跑会再发一套随机码） |
| `00088_existing_partners_to_strategic.sql` | 存量合伙人全量提级为战略合伙人（`strategic`，合伙人版分佣 80%；新普通合伙人默认 `standard` 60%）。**已于 2026-12-04 在生产库执行** | 顺序无关；**时点一次性迁移，不要重跑** |

编号不连续是正常的（中间的是被删掉的 PG 文件）。**不要为了连续而重排编号**：
文档与提交信息里都按编号引用过这些文件。

「执行顺序要求」一列不是形式主义：**代码依赖新列/新表时必须先执行 DDL**
（否则部署后相关接口 500），而**数据修正类**（`00019`）必须反过来 ——
先部署代码再清数据，否则还在跑旧代码的进程会把刚清掉的坏数据重新写回去。
判断方法只有一句话：**这次变更里，新代码会不会读/写一个当前库里还不存在的结构？**

### 迁移不会自动执行，也不会有提示

仓库没有迁移执行器（无 npm 脚本 / 无 CI / `deploy.sh` 不含 SQL 步骤），
所以**加了迁移而不去线上执行，代码会带着一个不存在的表/列上生产**。
唯一的指望是写迁移的人在同一个工作流里把它执行掉 ——
`docs/TODO.md` 的上线备忘里也记着这条。

### `drizzle-kit push` 不会应用表级 COLLATE

2026-09-27 实测：新建表的迁移里写了
`ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`，
但 e2e 测试库（由 `drizzle-kit push` 从 `schema.ts` 生成）建出来的仍是
服务器默认的 `utf8mb4_0900_ai_ci`。也就是说**测试库与生产库的排序规则
永远不一致，而且是静默的** —— e2e 里所有 JOIN 都正常，生产上却可能
抛 `Illegal mix of collations`（00021 那次事故）。

结论：判断排序规则只能查线上库（下面的 SQL），不要用测试库的结果推断生产。

## 本次待上线迁移（未在生产执行）

- `00083_user_password_hash.sql`：手机号密码哈希列。必须先手动执行 DDL，再部署依赖该列的代码；回滚时先回滚代码，删除列会永久丢失已设置的密码哈希。生产迁移后重新导出结构快照。
- `00084_verification_code_purpose.sql`：短信验证码用途列与索引。备份后先手工执行 DDL，再部署代码；迁移不是幂等的，重试前须检查列和索引是否已存在，只执行缺失部分。旧客户端绑定或换号时发送的默认 `login` 验证码会被新服务拒绝；应协调客户端和服务端切换，并在滚动发布窗口提示刷新页面重发验证码，不要为兼容而放宽用途隔离。回滚时先回滚代码并保留新增列；旧代码发码默认 `login`，回滚期间不提供重置用途隔离。生产迁移后重新导出结构快照。

- `00074_finance_settlement_records.sql`：新增会计结算档案，仅记录核定金额和凭证引用，不自动扣税/付款/申报。先执行 DDL 再部署代码；结构快照待执行后从生产重新生成。

- `00075_partner_agreement_acceptances.sql`：版本化合作协议同意记录；先执行 DDL，再启用购买前协议校验。历史同意时间戳不自动冒充新版协议签约。


## 重新生成结构快照

只读操作，在服务器上以 `.env.local` 的 `DATABASE_URL` 执行：

```bash
mysqldump --no-data --skip-comments --single-transaction --routines --triggers typenow > schema-snapshot.sql
```

## 迁移是手工执行的

仓库没有任何迁移执行器：`package.json` 无 migrate 脚本、`.github/` 下无 workflows、
`deploy.sh` 不含 SQL 步骤。新增迁移后需在生产库手动执行，执行前先备份。

## ⚠️ 迁移重建不了整库

**`migrations/` 补得再全，也重建不出一个能跑的库。** 这条与直觉相反，会让人在真正
需要重建时才发现少了一半表，所以单独写一节。

原因在「关于被删除的 10 个文件」：`00001`–`00008` / `00010` 加 `init-all.sql`
是 **PostgreSQL** DDL，2026-09-26 已删。那之后**基础表从来没有补过 MySQL 建表迁移**。

2026-10-26 核查了 `migrations/` 里所有 `CREATE TABLE`：

- 带建表语句的只有 **28 张**（`ai_chat_logs`、`coin_logs`、`practice_sessions`、
  `notifications`、`study_plans`、`pronunciation_scores` …）
- `users` / `courses` / `lessons` / `sentences` 这四张基础表**一条都没有**
- 线上共 55 张表 —— 也就是说另外 27 张的结构**只存在于 `schema-snapshot.sql`**

| 需要什么 | 从哪来 |
|---|---|
| 建一个能跑的空库 | `schema-snapshot.sql`（结构事实源） |
| 从某个已知结构往后演进 | `migrations/` |
| 查线上现在长什么样 | 重出 `schema-snapshot.sql`（见上一节） |

**真要重建时**：先用快照把结构导进去，`migrations/` 当历史记录读，不要指望它从空库
跑通。注意 `00031` 的 FULLTEXT 索引是表重建级操作（实测约 16 分钟），且
`drizzle-kit push` 建不出它，e2e 侧靠 `tests/e2e/helpers/db.ts` 补建。

**要让它变成可能**：从 `schema-snapshot.sql` 反向生成一份基础 schema 迁移，并确认它
与 `src/lib/db/schema.ts` 仍然一致。目前**没排期**。
