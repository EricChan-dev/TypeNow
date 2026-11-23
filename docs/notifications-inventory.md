# 通知清单：站内 / 短信 / 公众号

> **本文档由测试守护**：`src/__tests__/notifications-inventory.test.ts` 会比对
> 代码里的通知类型、模板 ID、生命周期场景和本文的表格，**任何一边改了另一边没改，测试直接失败**。
> 新增通知时改代码 → 测试报错 → 按报错提示补本文表格，就完成了同步。
>
> 最后人工核对：2026-10-24。（具体的 commit 不写在这里 —— 会过期，且测试已能保证同步。）

---

## 0. 通道总览

我们一共四条出口，**按「必达性」从低到高**排列：

| 通道 | 实现 | 落地 | 特点 |
|---|---|---|---|
| **站内收件箱** | `lib/notices.ts` → `user_notices` 表 | `/home` 通知中心 | 零依赖、必达（只要用户登录）、不带成本 |
| **公众号模板消息** | `lib/oa-notify.ts` → `sendOATemplateMessage` | 微信「服务通知」 | 需用户关注服务号、需逐类申请模板、有字段类型与长度限制 |
| **公众号客服消息** | `lib/notify.ts` → `sendOACustomerMessage` | 微信会话 | **只在用户与公众号有交互后的 48 小时内可发**，无需模板审核 |
| **短信** | `lib/aliyun-sms.ts` | 手机 | 有成本；通知类模板仅限 **8:00–20:00** 发送；需冷却与周上限 |

一件事通常只走其中一条，只有「钱相关」的两条会**站内 + 短信**同时发（见 §5）。

---

## 1. 站内通知（11 种）

代码里 `NoticeKind` 的取值就是这 11 个（`src/lib/notices.ts`）。
正文里的金额一律 `¥12.34` 格式（`fmtFen`），时间按用户本地时区渲染。

| kind | 触发时机 | 标题 | 正文 | 跳转 | 带短信 |
|---|---|---|---|---|---|
| `invite_registered` | 好友通过邀请链接注册 | 有好友通过你的邀请链接注册了 | 对方已获得 N 天体验会员。邀请关系终身有效：TA 之后任何时候付费，你都能获得佣金（需开通合伙人版）。 | `/home/partner` | — |
| `commission_earned` | 被推荐人付款、佣金入账 | 你有一笔推广佣金已入账 | {首单/续费} · 订单 69.00 元 → 佣金 34.50 元，佣金入账即可提现，提现当日发起转账。 | `/home/partner` | ✅ 推广佣金已入账 |
| `withdraw_review` | 提现**提交成功**（未自动审核时） | 提现已提交，当日出款 / 当日审核 | {金额} 已通过自动审核，平台当日发起转账（或：已提交，平台审核后当日发起转账）；如抵扣了回扣会追加一句。到账时间以微信收款确认为准。 | `/home/partner` | — |
| `withdraw_awaiting_confirm` | 转账进入 `WAIT_USER_CONFIRM` | 提现待确认收款 | {金额} 待你在微信内确认收款… | `/home/partner` | — |
| `withdraw_authorized` | 免确认授权生效 | 自动到账已开通 | 之后申请提现无需再逐笔确认收款，金额会直接进入你的微信零钱。 | `/home/partner` | — |
| `withdraw_paid` | 转账成功 / 管理员标记已打款 / 处置为已到账 | 提现已到账 | {金额} 已转入你的微信零钱，可在微信中提现至银行卡。 | `/home/partner` | ✅ 提现已到账 |
| `withdraw_failed` | 驳回 / 处置为未到账 / 转账终态失败 | 提现未成功，余额已退回（或：提现申请未通过 / 提现失败，余额已退回） | {金额} 未完成转账，金额已退回可提现余额，可稍后重新申请。驳回时正文带管理员填的原因。 | `/home/partner` | — |
| `redeem_success` | 用佣金兑换会员成功 | 佣金已兑换会员时长 | {金额} 佣金已兑换 N 天会员，会员有效期延长至 YYYY/M/D。 | `/home/partner` | — |
| `debt_created` | 退款导致已提现佣金变成欠款 | 因退款产生待抵扣的回扣 | 被邀请人退款，对应佣金 X 元已提现，记为待抵扣回扣，将在下次提现时先从余额中扣除。 | `/home/partner` | — |
| `debt_offset` | 某次提现抵扣了欠款 | 退款回扣已抵扣 | 本次提现抵扣了 {金额} 的退款回扣（因被邀请人退款产生）。 | `/home/partner` | — |
| `refund_completed` | 订单退款完成、权益收回 | 订单已退款，会员权益已收回 | 订单 {单号} 已全额退款，对应的会员权益已取消。如有剩余有效订单，会员会按剩余时长保留。 | `/home/membership` | — |

> ⚠️ 用户端**不会**看到 `fail_reason`。微信原始报错（NOT_ENOUGH / IP 未加白名单…）
> 只进后台，归因逻辑见 `src/lib/withdraw-diagnostics.ts`。

---

## 2. 公众号模板消息（7 个）

模板 ID 在 `src/lib/oa-notify.ts` 的 `OA_TEMPLATE`，**每个都可用 env 覆盖**。
字段名不是猜的：2026-10-24 用公众号 `get_all_private_template` 拉过真实模板，
每个字段的类型（`amount` / `time` / `thing` / `character_string`）决定了值的格式与长度上限。

| 用途 | 模板 env | 默认模板 ID | 字段 | 落地页 |
|---|---|---|---|---|
| 支付成功通知 | `WECHAT_OA_TEMPLATE_PAYMENT_SUCCESS` | `QLl26QIW6gja1M2EVpLKZ5tuebSE1DkERT4JUAkpbiY` | `character_string2` 订单号 / `thing3` 商品 / `time6` 支付时间 / `amount9` 实付 / `thing13` 付款人 | `/home/membership` |
| 结算成功通知（佣金） | `WECHAT_OA_TEMPLATE_SETTLEMENT_SUCCESS` | `ji9W7q_SlclC2Fd0StHfUNhPkMX-sec6_0J5q44kG04` | `time2` 结算时间 / `amount3` 金额 / `thing6` 类型 / `thing17` 产品 | `/home/partner` |
| 提现成功通知 | `WECHAT_OA_TEMPLATE_WITHDRAW_PAID` | `j6sGztv7HT5lTTA_1aHwe2O9tVXwKNviSbROvS_FfEg` | `amount1` 金额 / `time7` 到账时间 / `character_string5` 单号 / `thing8` 事由 | `/home/partner` |
| 提现审核通知（待确认） | `WECHAT_OA_TEMPLATE_WITHDRAW_CONFIRM` | `YZ0KYLLZFIUU1AEGGZNw3cO5go-4qJjKuFbtRoADeZw` | `character_string2` 单号 / `amount6` 金额 | `/home/partner?confirm=1`（自动拉起确认页） |
| 提现失败提醒 | `WECHAT_OA_TEMPLATE_WITHDRAW_FAILED` | `kELxETi_2zhR5PGinL9VxI0Wd5LL4YG_KkC_XbUFSeY` | `time2` / `amount4` 金额 / `character_string5` 单号 / `time6` | `/home/partner` |
| 反馈已受理 | `WECHAT_OA_TEMPLATE_FEEDBACK_ACCEPTED` | `x8Koj1_R7DePrqYdmilWuFZvRrA1sKDmQHN5YE8X-UM` | `thing4` 商品 / `time8` 反馈时间（「受理结果」是模板常量 `const5`，**不要传值**，传了会 47003） | `/home` |
| 反馈处理结果 | `WECHAT_OA_TEMPLATE_FEEDBACK_RESOLVED` | `JxDRdu9AIdzqYGQSQIw4ZUdb7V8gMyw3Rqm57qXL6Iw` | `time6` / `thing9` 产品（「处理结果」是模板常量 `const1`，**不要传值**，传了会 47003） | `/home` |

发送前提：`users.wechat_openid_appid` 必须等于 `WECHAT_OA_APP_ID`。
跨 appid 发必然 40003/43004，所以 `getOAOpenid()` 会先比对，不一致直接跳过、不报错。

**格式约定**（改模板时必须一起改）：
- `amount*` 必须是 `12.34元`（带单位）；`time*` 必须是上海时区的 `YYYY-MM-DD HH:mm:ss`；
- `thing*` 上限 20 字；`character_string*` 上限 32 字符；`phrase*` 上限 **5 个汉字**；超长会被裁掉而不是报错。

### 2.1 新主体（妙学社）另一套模板

新主体公众号的模板**字段键与上表完全不同**，不是换个 ID 就能复用：同一个「支付成功」
旧主体是 `time6/amount9/thing13`，新主体是 `amount4/phrase5/time6`。照旧键名拼载荷会被
微信整条拒发（40037），而失败又被吞成一行 warn，线上只表现为"用户没收到"。

所以 `src/lib/oa-notify.ts` 里每个事件同时给出 `legacy` 与 `next` 两套载荷，
由 `WECHAT_OA_SUBJECT` 选择（未设置 = 旧主体，老部署行为不变；打错字 = 全部跳过，绝不回退）。

完整字段表、已接线范围与未接线的四个模板见
[`docs/oa-templates-miaoxueshe.md`](oa-templates-miaoxueshe.md)。

新主体**没有**下面这些事件的模板，因此显式跳过（站点内通知与短信照常）：
提现待确认收款、佣金结算成功、反馈已受理、反馈处理结果。

---

## 3. 短信（3 个模板）

**短信正文不在代码里**，在阿里云控制台；代码只传模板变量。所以下表列的是
「模板代码用的 env + 变量名 + 触发条件」，改文案要去阿里云改模板。

| 用途 | 模板代码 env | 变量 | 触发条件 |
|---|---|---|---|
| 登录验证码 | `ALIYUN_SMS_TEMPLATE_CODE` | 验证码 | 手机号登录 / 绑定手机 |
| **通知类**（钱相关 + 到期提醒共用） | `ALIYUN_SMS_MONEY_TEMPLATE_CODE`（钱）/ `ALIYUN_SMS_NOTIFY_TEMPLATE_CODE`（生命周期） | 钱：`type`、`amount`；生命周期：`tier`、`date`、`count` | 见下 |
| 签名 | `ALIYUN_SMS_SIGN_NAME`（通知类可用 `ALIYUN_SMS_NOTIFY_SIGN_NAME` 覆盖） | — | — |

**钱相关短信**只有两条会发（`commission_earned` / `withdraw_paid`）：
- 变量：`type`（如「推广佣金已入账」「提现已到账」）、`amount`（如 `34.50`，**不带单位**，单位在模板正文里）；
- 门槛：必须有 `ALIYUN_SMS_MONEY_TEMPLATE_CODE`、用户有手机号、且通过冷却与周上限（§5）；
- 没模板 / 没手机号 → 记 `skipped`（预期内，不重试）；网络失败 → `failed`。

**生命周期短信**（到期提醒）：变量 `tier`（档位名）、`date`（**上海日历日**，不能用 UTC）、
`count`（已练习句数，纯数字）。`count` 为 0 的用户**不发**——「你已练习 0 句」是负价值内容。

---

## 4. 生命周期主动触达（9 个场景）

由 `cron` 每天 **10:00 / 19:00** 调 `/api/internal/lifecycle-scan` 扫描。
每个场景按 `channels` 的顺序逐个尝试，任一成功即停。

| 场景 key | 说明 | 档位 | 渠道 | 触发窗口 | 标题 |
|---|---|---|---|---|---|
| `trial_expiring_24h` | 体验会员即将到期 | trial | 模板 → 客服 → 短信 | 到期前 48h 内 | 体验会员即将到期 |
| `trial_expired_1d` | 体验会员已到期 | trial | 模板 → 客服 | 到期后 48h 内 | 体验会员已到期 |
| `monthly_expiring_3d` | 月/季卡即将到期（前 3 天） | monthly, quarterly | 模板 → 短信 | 到期前 72~24h | 会员即将到期 |
| `monthly_expiring_1d` | 月/季卡即将到期（前 1 天） | monthly, quarterly | 模板 → 短信 | 到期前 24h 内 | 会员即将到期 |
| `yearly_expiring_7d` | 年卡即将到期（前 7 天） | yearly | 模板 → 短信 | 到期前 168~24h | 会员即将到期 |
| `yearly_expiring_1d` | 年卡即将到期（前 1 天） | yearly | 模板 → 短信 | 到期前 24h 内 | 会员即将到期 |
| `yearly_expired_1d` | 年卡已到期 | yearly | 模板 → 短信 | 到期后 36h 内 | 会员已到期 |
| `trial_claimed_no_practice` | 领了体验会员但未练习 | 全部档位 | 客服消息 | 领取后 24~48h 且 0 练习 | 开始你的第一次练习 |
| `registered_no_trial` | 注册后未领取体验会员 | 全部档位 | 模板 → 客服 | 注册后 24~48h 且从未领取 | 你还有一份体验会员未领取 |

模板 ID 用 env 覆盖，共 6 个：`WECHAT_TEMPLATE_TRIAL_EXPIRING`、
`WECHAT_TEMPLATE_TRIAL_EXPIRED`、`WECHAT_TEMPLATE_MONTHLY_EXPIRING`、
`WECHAT_TEMPLATE_YEARLY_EXPIRING`、`WECHAT_TEMPLATE_YEARLY_EXPIRED`、
`WECHAT_TEMPLATE_REGISTERED_NO_TRIAL`。

正文统一包含「到期时间 + 学习记录（已练 N 句 / 待复习 M 句）+ 下一步动作」，
文案在 `lib/lifecycle-scenarios.ts` 的 `buildMessage()`，**新增场景忘了写文案会抛错**，
不会发出空消息。

---

## 5. 频率、时段与合规

| 规则 | 值 | 出处 |
|---|---|---|
| 短信冷却 | 同一用户 **24h** 内最多 1 条 | `FREQUENCY` in `lib/lifecycle-scenarios.ts` |
| 短信周上限 | 每 **7 天** 最多 2 条（不含到期类插队） | 同上 |
| 短信发送时段 | 通知类模板阿里云只允许 **8:00–20:00** | 阿里云约束，代码未额外判断 |
| 客服消息 | 用户与公众号交互后 **48h** 内可发 | 微信约束 |
| 模板消息 | 需用户已关注服务号、且模板已审核通过 | 微信约束 |

**退订**：入口只有设置页与公众号指令。**我们刻意不写「回 T 退订」**——
阿里云不提供入站回复回调，承诺了做不到比不写更糟（见 `lib/notify.ts` 注释）。

**已知缺口**：`lib/notices.ts` 与 `lib/oa-notify.ts` 发送前**不检查**用户的 opt-out 设置，
而隐私政策承诺「退订后不再发送」。这条记录在 `docs/project-audit-2026-10-24.md` 的 C9。

---

## 6. 怎么保持这份文档不腐烂

改代码时不需要手动记着改文档——测试会拦：

```bash
pnpm test -- notifications-inventory
```

它会核对四件事，任一不符就失败并打印差集：

1. `src/lib/notices.ts` 的 `NoticeKind` 联合类型 ↔ §1 表格的 `kind` 列；
2. `src/lib/oa-notify.ts` 的 `OA_TEMPLATE` 键与默认模板 ID ↔ §2 表格；
3. `src/lib/lifecycle-scenarios.ts` 的 `SCENARIO_KEYS` ↔ §4 表格；
4. 三个短信模板 env 名（`ALIYUN_SMS_TEMPLATE_CODE` / `_MONEY_` / `_NOTIFY_`）↔ §3 表格。

另外会检查每个 `kind` 在 `src/` 里**至少有一处 `pushNotice({ kind: "…" })` 调用**，
防止「类型还在、调用点已删」的僵尸条目留在文档里。
