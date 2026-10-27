# 微信登录与手机号登录「不共通」：根因、数据与方案

> 2026-11 · 用户 m02841 第 6 问。结论先行版在文末。
> 文中所有数字取自生产库（type­now）当日快照，只读查询，未改任何数据。

---

## 1. 现象与制度性原因

不是「登录有 bug」，而是**两套身份键并列、各自 find-or-create，彼此从不交叉**。

| 登录方式 | 用来认人的键 | 建号逻辑 |
| --- | --- | --- |
| 手机号验证码 | `users.phone` | `src/app/api/auth/verify-code/route.ts:102` 按 phone 查；`:157` 查不到就 insert |
| 微信 OAuth / 扫码 | `users.wechat_openid` → 回落 `wechat_unionid` | `src/app/api/auth/wechat/callback/route.ts:153` / `:161`（unionid 回落）/ `:218`（建号）；`oa-check/route.ts:94` / `:141` |
| 关注公众号（扫码事件） | `wechat_openid` | `src/app/api/wechat/oa/event/route.ts:427` **关注即建号** |

三列都是 UNIQUE（`src/lib/db/schema.ts:32` phone、`:36` openid、`:136-137` 两个 uniqueIndex），
但**没有任何一列能同时被两条链路写出来**：

- 微信 `snsapi_userinfo` / `snsapi_login` **不返回手机号**；
- 短信验证码链路**根本不看微信**（`verify-code/route.ts` 全文没有 openid 相关分支）。

于是「同一个人」在系统里最多可以有三个入口各建一个号，谁都不认识谁。

## 2. 数据现状（生产库，共 66 个账号）

数据快照（只读查询，`q-auth*.mjs` 系列脚本）：

| 维度 | 数量 |
| --- | --- |
| 总账号 | 66 |
| 有手机号 | 25 |
| 有微信身份 | 50 |
| **两者都有**（已认得是同一人） | **10** |
| **只有微信（壳账号）** | **40** |
| 只有手机号 | 15 |
| 两者都无 | 1 |

壳账号的活跃度分布（练习记录条数）：

| 练习条数 | 账号数 |
| --- | --- |
| 0 | 35 |
| 1–4 | 1 |
| 5+ | 4 |

5+ 的那 4 个里有 1 个是开发测试账号（186 条 / 5 门课），**真实受影响用户 = 4 人**：

| 账号名 | 渠道 | 建号时间 | 练习条数 | 涉及课程 |
| --- | --- | --- | --- | --- |
| `微信用户4780` | `wechat_oa_qr` | 2026-09-29 | 27 | 1 |
| `微信用户1037` | `wechat_oa_qr` | 2026-09-22 | 14 | 1 |
| `微信用户6726` | `wechat_oa_qr` | 2026-09-24 | 8 | 3 |
| `微信用户1040` | `wechat_oa_qr` | 2026-09-27 | 2 | 1 |

4 人全部是 9 月下旬公众号扫码进来的 —— 与「关注即建号」链路的产出时间吻合。

付费情况（关键）：

| | 订单数 | 已付 |
| --- | --- | --- |
| 壳账号 | **0** | 0 |
| 手机号账号 | 19 | 3 |

**所有真实付费都发生在手机号账号上，壳账号一单都没有。**

注册渠道（近 28 天）：`wechat_oa_qr` 23、`phone` 14、`wechat_oa_oauth` 2。
近 7 天：`phone` 10、`wechat_oa_qr` 4、`wechat_oa_oauth` 1。

「有微信又有手机号」的 10 个号：`wechat_oa_qr` 8、`wechat_oa_oauth` 1、`dev` 1。
剔除 2 个 `dev_*` 假 openid 后，真实微信身份 **48 个**、其中 9 个补上了手机号
→ 补绑率 **9/48 ≈ 19%**。补绑的人 **全部来自公众号扫码**（`signup_source.scene`
是 `ADD_SCENE_QR_CODE`，落地页 `/login`），说明「扫码 → 绑手机」这条链路是通的，
只是绝大多数人扫完就走、没走完绑定。

`wechat_unionid` 覆盖 48/50（2 个 openid 没有 unionid，属公众号后台的 unionid 返回缺失），
可以当作跨应用迁移键，但不能当唯一主键（覆盖不全）。

## 3. 现在已经有的机制（要在此基础上做，不要重写）

1. **软引导绑手机**（2026-10-26 用户决定）：微信登录进站后 `BindPromptGate`
   （`src/components/home/BindPromptGate.tsx`）弹一次可跳过的 `WeChatBindModal`。
   硬拦截已被测试钉死不许回退（`src/__tests__/bind-prompt-soft.test.ts`）。
2. **撞号自动转移**：`/api/auth/bind/phone` 的 `transfer` 分支
   （`src/app/api/auth/bind/phone/route.ts:131-165`）：先摘壳账号 openid → 挂到手机号账号
   → 冲销钻石账本 → 按注销口径清空壳账号 → 作废壳账号会话 → 换成目标账号会话。
   判定逻辑在 `src/lib/phone-gate.ts:102` `decideBindCollision`，纯函数、有 21 条单测。
3. **设置页给手机号账号绑微信**：`/api/auth/bind/wechat/url` + `BindWeChatQRCode`。

## 4. 三个真实缺口

### 缺口 A：关注公众号即建号，且是一次性「死号」

`oa/event/route.ts:427` 在用户关注公众号时直接 `db.insert(users)`。
用户此时**什么都没做**，只是关注了一个公众号，系统里就多了一个无手机号账号。
之后他在手机端用验证码登录 → 又一个号。40 个壳账号里 35 个零练习，正是这条链路的产物。

### 缺口 B：手机上根本没有微信登录入口

`src/app/login/page.tsx:54-70` 按 UA 判 `touchOnly`，`LoginForm` 在
`touchOnly` 时**整条微信 tab 都不渲染**（`LoginForm.tsx:318`、`:488`）。
理由（写在代码注释里）是「手机上扫码比短信麻烦」，这个判断对**扫码**成立，
但它顺带把**微信内置浏览器的静默 OAuth** 也关掉了
（`WeChatQRCode.tsx:196-210` 的自动授权只在面板挂载且非 touchOnly 时触发）。

后果：微信用户在自己的微信里打开站点，唯一能做的是输手机号；
而他从公众号点进来时，那边已经有一个 openid 账号在等他了 —— 两条路正好错开。

### 缺口 C：有练习数据的壳账号**无法自助合并**

`decideBindCollision` 的硬闸门：`currentHasPracticeData === true` → `refuse`
（`src/lib/phone-gate.ts:110-118`），提示「请用手机号直接登录，或联系客服」。
现在有 4 个真实用户卡在这条闸门后面，客服也做不了（系统没有合并工具）。

原因写得很清楚（按 `src/lib/db/schema.ts` 实测口径订正）：**32 张表**带 `user_id`，
其中 **15 张**各有一个把 `user_id` 算进去的唯一索引
（`practice_records.uq_practice_records_user_attempt`、`review_queue.uk_review_user_sentence`、
`pronunciation_scores.uk_pronunciation_user_sentence`、`user_course_progress.uk_user_course`、
`practice_sessions.uk_practice_session`、`wordbook_items.uniq_user_word`、
`sentence_favorites.uk_favorite_user_sentence`、`free_time_usage.uk_free_time_user_date`、
`check_ins.idx_check_ins_user_date`、`diamond_logs.uk_diamond_grant_day`、
`notifications.uk_notification`、`study_plans.uk_study_plan_user`、`task_logs.uk_task_share_day`、
`post_likes.uk_post_like`、`user_acquired_courses.uk_user_course_acquired`），
另有 28 个普通索引。两个账号的同一张表撞上这些键时就是硬冲突，没有逐表策略不能动。

## 5. 方案

### 5.1 主身份选谁：**手机号为主，微信为登录方式**

| 判据 | 手机号 | 微信 |
| --- | --- | --- |
| 能否拿到对方 | 拿到手机号后可绑任意微信 | **拿不到手机号**（OAuth 无此 scope） |
| 真实付费归属 | 19 单 / 3 已付 | 0 单 |
| 覆盖 | 25/66 | 50/66（但 40 个是零练习壳号） |
| 跨应用稳定性 | 号码可能换，但有验证码兜底 | unionid 覆盖 48/50，2 个缺失 |
| 合规 | 已作为唯一 PII 主键 + 监护人留痕 | 不落手机号反而无法触达 |

**结论：`users.phone` 是账号主键，微信是「登录方式 + 支付通道 + 触达通道」。**
这不需要改表结构，只需要改「谁能建号、建号后必须做什么」。

反向（微信为主）不成立：微信给不出手机号，而手机号是唯一能让两个身份互相认出的凭据；
而且付费全在手机号账号上，改成微信为主会把已有付费用户变成「次要身份」。

### 5.2 分四步落地（按性价比排序）

**第 1 步｜关注事件不再建完整账号（消除 80% 的壳账号来源）**
`oa/event/route.ts:427` 改为写「待认领身份」（openid + unionid + 昵称头像，
挂在一张 `pending_wechat_identities` 或复用现有 `scene_login` 缓存），
等用户真正**进站并完成登录**时才 find-or-create。
代价：改动集中在一个 webhook + 一处 scene 消费；风险低（关注事件本来就没有会话）。

**第 2 步｜手机端补「微信一键登录」入口（消除入口错位）**
`touchOnly` 只该隐藏**二维码**，不该隐藏**微信内置浏览器的 OAuth 按钮**。
在微信 UA（`MicroMessenger`）下渲染一个「微信一键登录」按钮 → 走
`/api/auth/wechat/url?flow=oa` → 回调按 openid/unionid 认人 → 命中壳账号则
**直接进站并用软引导绑手机**（现有机制不变）。
非微信手机浏览器仍只给验证码（那里扫码确实更麻烦）。

**第 3 步｜绑定即合并：把「补绑」升级成默认路径**
现状是「可跳过」，19%（9/48）的补绑率说明劝得不够。
建议：微信登录进来的**零练习**壳账号，把弹窗改成「绑定后自动合并」的强提示
（仍可跳过，不违反既有测试约束）；绑定时复用现有 `transfer` 分支（已实现、已单测）。
零练习壳账号 35 个，转移零风险。

**第 4 步｜给有数据的壳账号做自助合并（4 个真实用户 + 未来兜底）**
新增 `POST /api/account/merge`：把源账号（壳）的 **32 张带 `user_id` 的表**按 user_id
搬到目标账号（手机号），逐表策略：

| 类型 | 表 | 策略 |
| --- | --- | --- |
| 唯一键冲突即「同一件事」（15 张有 `user_id` 唯一索引） | `practice_records`、`review_queue`、`pronunciation_scores`、`user_course_progress`、`practice_sessions`、`wordbook_items`、`sentence_favorites`、`free_time_usage`、`check_ins`、`diamond_logs`、`notifications`、`study_plans`、`task_logs`、`post_likes`、`user_acquired_courses` | `INSERT … ON DUPLICATE KEY UPDATE`：冲突时保留目标账号已有行；练习类取更高分/较晚 `updated_at`，生词取任一（同词同义） |
| 纯追加（无 user_id 唯一键） | `user_notes`、`analytics_events`、`user_feedback`、`ai_chat_logs`、`ai_usage_log`、`coin_logs`、`writing_entries`、`strengthen_sessions`、`user_notices`、`client_error_reports` 等 | 直接 `UPDATE user_id` |
| 需要重算 | `users.total_score`、`level`、`diamonds`、`coins`（两账号余额相加）、`isPro`/`proExpires`（取较晚） | 目标为基准累加，并写一条 ledger 说明来源（口径同注销冲销 `writeoff`） |
| 不可搬 | `payment_orders`（付款主体是微信支付 openid）、`subscriptions` | 留在源账号不搬，只搬权益（`isPro`/`proExpires`） |
| 直接删 | `sessions` | 源账号会话全作废，合并后换发目标账号会话 |

风险控制：整个合并走事务、先算摘要给用户确认（「将合并 N 条练习、M 个生词」）、
支持 7 天内回滚（保留源账号的行快照或软删表）。
**这一条工作量最大，建议单独排期，先做第 1–3 步。**

### 5.3 不做的事

- **不改主键结构**（不把 `phone` 变成必填、不加「主账号表」）：存量 40 个壳账号会一次性失联，
  且支付/邀请/合伙人体系都挂在 `users.id` 上。
- **不恢复硬拦截**（`/login?bind=1` 跳转）：既有测试与生产教训都指向这条路会把人推去重新注册。

## 6. 结论（一句话版）

「不共通」的根因是**两套身份键并列且互不写入**，加上**关注公众号即建号**和
**手机端没有微信入口**这两处制度性错位；数据上壳账号 40 个但付费 0 单、活跃 4 人，
所以正确方向是**以手机号为主身份、微信降为登录/支付通道**，按
「关注不建号 → 手机端补微信入口 → 绑定即合并 → 有数据账号自助合并」四步走，
前两步改动小、收益最大。
