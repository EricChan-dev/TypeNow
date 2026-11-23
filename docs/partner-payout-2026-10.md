# 推广佣金：提现与权益兑换（2026-10 改版）

> 状态：已上线生产（`typenow.cn`）。
> **2026-11-01 实测生产环境为 `PAYOUT_MODE=wechat`**（此前本文写的是 `review`，已过期）：
> 微信支付凭据齐全，额度内提现申请即发起真实商家转账。
> 数据库迁移：`00051`、`00054`、`00056`（均已执行，00056 于 2026-11-01 在生产建表）。

> **2026-11 变更（取消冷静期 / 即日结）**
>
> - 佣金不再冻结：`COMMISSION_COOLING_DAYS = 0`，新佣金入账即 `available`，当日可提。
> - 提现额度内**自动审核**（`WITHDRAW_AUTO_APPROVE_FEN` 默认 = 单笔上限），
>   `PAYOUT_MODE=wechat` 时**申请即发起**商家转账；`review` 模式下由运营当日线下转账。
> - 兜底任务从「每天 10:30」改为「每小时 :07」。
> - 迁移 `00054`：把历史 `cooling` 行解冻为 `available`，列默认值改为 `'available'`。
> - 协议、推广中心、提现说明页已同步「当日可提 / 当日发起转账」口径；
>   到账仍以微信「收款确认」为准，不承诺秒到。
>
> 本文其余章节保留 2026-10 的原始记录（当时是冷静期 7 天 + T+1 审核），
> 阅读时以本节为准。

> 这份文档回答四件事：**为什么改、现在是什么、怎么操作、还差什么**。

---

## 1. 一句话现状

佣金现在有两个出口：

| 出口 | 触发 | 到账 | 依赖 |
| --- | --- | --- | --- |
| **提现** | 用户申请 → 额度内自动审核 → 当日发起转账 | 微信零钱（当日发起，需收款确认） | 微信商家转账权限 + 额度 |
| **兑换会员** | 一键，即时 | 会员天数立刻生效 | 无（不经过支付通道） |

提现**不再同步调微信接口**，只落提现单；额度内的单子在申请时当场发起转账，
失败/延迟的由后台或每小时 :07 的批量任务兜底（`review` 模式下由运营线下打款后标记完成）。

---

## 2. 为什么改

### 2.1 原来的三个硬伤

改之前的实现是「全额提现 + 同步调微信转账」，有三个结构性问题：

1. **接口是旧版**：调 `/v3/transfer/batches`（商家转账到零钱）。微信已于 2025-01-15 升级，
   新商户只能接新版 `/v3/fund-app/mch-transfer/transfer-bills`，旧接口对新商户直接报 `NO_AUTH`。
2. **只能全额提现**：用 `FOR UPDATE` 把名下所有 `available` 佣金一起占用，再要求请求金额
   等于占用总额。商家转账单笔上限只有 **200 元**，余额 349.5 元（合伙人版佣金）的推广员
   就永远提不出来——全额超额、部分又不允许。
3. **同步打款**：请求里直接调微信，结果未知时只能挂 `processing` 等人工核对；白天高峰集中
   出款还会撞单日额度与风控。

### 2.2 商家转账的额度天花板（微信官方，2026-11 生产商户号实测）

商户号主体**不为个体户**时：

| 额度类型 | 默认 | 可调范围 | 现状 |
| --- | --- | --- | --- |
| 单笔 | 200 元 | 0.1–200，**无提额途径** | 已顶格，无法再高 |
| 单用户单日 | 2,000 元 | 0.1–2,000 | 已顶格 |
| 单日总额 | 50,000 元 | 0.1–50,000 + 提额申请 | 已顶格；提额需先完成**场景审核** |
| 单月总额 | 3,000 万元 | 不可提额 | — |

主体为**个体工商户**时默认收紧成 200 / 200 / 5,000（单月 10 万）。代码里只认 env，
所以换主体只需调小 `WITHDRAW_*` 三件套，不用改代码。

⚠️ **单笔 200 元是硬约束**，没有提额途径。凡是「单笔超过 200」的需求只能靠拆单，
而拆单本身有代价：新版商家转账是「用户确认收款」模式，**一笔转账单要用户点一次确认**，
拆成 N 笔就是让用户点 N 次、且任一笔 24 小时未确认即关单退资金。
要做自动拆单必须先接「用户授权免确认模式」，否则体验不可接受。

单月 10 万是死线。按 60% 佣金率算，月 GMV 做到约 16.7 万就发不出去了——这是「迟早要换公司主体」
的量化依据，不是感觉。

### 2.3 合规边界（没变）

- **佣金不是二清**：佣金是平台的营销成本支出，用自有资金支付，不涉及代收代付。
  真正的二清红线是「用户充值进平台余额、再提现回微信」，我们没有这个模式（只有会员购买）。
- **佣金支出需要合法凭证**：查账征收下无票不能税前扣除；支付给个人还涉及代扣代缴个税。
  当前系统**只记录佣金，不处理税**——这是已知缺口，见 §9。
- **「付费 ¥699 才能拿佣金」仍有变相入门费风险**：代码注释里标了，本次没有改动这个门禁。

---

## 3. 现在的资金模型

### 3.1 佣金状态机

```
available ──提现占用──> withdrawn ──退款──> 转 partner_debts
    │
    ├──兑换会员──> redeemed ──退款──> 转 partner_debts
    │
    └──退款（未提现/未兑换）──> clawed_back

（历史数据仍可能出现 cooling → available 的到期解冻；2026-11 起新佣金不再进入 cooling）
```

- `cooling → available` 现在只服务历史数据：读接口与提现/兑换入口仍会顺手解冻
  （没有定时任务也能自愈）；迁移 `00054` 会一次性把存量转过来。
- `withdrawn` / `redeemed` 之后发生退款：会员权益或现金已经发出去了，不能假装没发生，
  统一记 `partner_debts`，下次提现从余额里抵扣。
- 取消冷静期后，**退款冲正的时间窗从「7 天内」变成「提现前」**：钱一旦提走，
  后续退款只能记欠款。这是「即日结」必须接受的资金风险，风控与欠款抵扣是唯一缓冲。

### 3.2 提现单状态机

```
申请 ──额度内自动审核──> pending(handled_by=auto) ──申请时立即发起──> processing / completed / failed
   │
   ├──超过阈值/命中风控──> pending(handled_by 空) ──人工审核──> 立即发起 / failed（驳回精确回滚）
   └──标记已打款──> completed（review 模式线下转账后人工结单）
```

- `pending` 单上的 `handled_by` 表示**审核结论**（`auto` 或管理员 id），不是到账核对。
- 2026-11 起自动审核是默认（阈值 = 单笔上限），提现接口在落单后**立即调用同一个
  `executePendingWithdrawal()`**；批量任务退化为每小时兜底。
- `processing` 表示「钱可能已经出去、结果未知」，只能由 `/dispose` 人工收口。
- 这批复用了 `handled_at / handled_note / handled_by` 三列，**没有新增状态值**，避免改表。

### 3.3 两条不变式（改代码时必须守住）

1. **先占用、后落单**：佣金行 `status → withdrawn` 与 `pending` 单插入在**同一个事务**里，
   任何一步失败整笔回滚，不会出现「锁了钱、查无此单」。
2. **结果未知绝不回滚**：只有能证明「钱没动」（请求没发出去 / 微信明确 4xx）才允许回滚；
   超时、5xx、429、验签失败、响应读不出，一律当「可能已发生」，保持 `processing` 等人工核对。

---

## 4. 代码地图

### 4.1 新增

| 文件 | 职责 |
| --- | --- |
| `src/lib/payout/config.ts` | 额度与出款模式的唯一来源（env 读取 + 前端展示快照） |
| `src/lib/payout/redeem.ts` | 佣金→会员天数的换算（纯函数，可单测） |
| `src/app/api/partner/redeem/route.ts` | 兑换会员：占用佣金 → 记流水 → 延长会员 |
| `src/app/api/admin/withdrawals/[id]/decision/route.ts` | 审核三动作：通过 / 驳回 / 标记已打款 |
| `src/app/api/internal/payout-batch/route.ts` | T+1 批量出款（cron，`review` 模式直接跳过） |
| `db/migrations/00051_partner_redeem.sql` | `redeemed` 枚举值 + `partner_redeems` 表 |

### 4.2 改动

| 文件 | 改了什么 |
| --- | --- |
| `src/app/api/partner/withdraw/route.ts` | 重写：按佣金行部分提现 + 单日额度 + 只落 pending |
| `src/app/api/partner/dashboard/route.ts` | 返回提现额度、今日已提、可兑换天数 |
| `src/app/home/partner/PartnerDashboard.tsx` | 展示「本次可提」与兑换入口，文案改 T+1 |
| `src/app/admin/withdrawals/page.tsx` | pending 单增加三个审核按钮；旧「标记已核对」不再对 pending 开放 |
| `src/app/api/admin/withdrawals/[id]/route.ts` | pending 单拒绝走「核对标记」，避免空转单 |
| `src/lib/refund.ts` / `src/lib/subscription.ts` | 退款回扣覆盖 `redeemed`，转欠款而不是漏掉 |
| `src/lib/db/schema.ts` | 同步 `redeemed` 与 `partner_redeems` |
| `deploy.sh` | 增加每天 10:30 的 payout-batch crontab |
| `src/app/(public)/partner-agreement/page.tsx` | 补充单笔/单日限额与 T+1 出款说明 |

### 4.3 关键实现细节

**提现选取逻辑**（`withdraw/route.ts`）：事务内先锁 `users` 行（给单日额度一个串行化点），
统计当天 `pending/processing/completed` 的总额，算出 `cap = min(单笔上限, 今日剩余)`；
再按 `available_at` 升序锁佣金行，贪心取到不超过 `cap`。整行占用、不拆行——
账本仍然「一行 = 一笔佣金 = 一次提现」，退款回扣与对账都不用改。

**单笔佣金本身超上限**（合伙人版 699×50% = 349.5 > 200）：贪心一行都放不进去，
直接返回 `row_too_large` 并说明「平台正在申请提额」。这是显式失败，不是静默吞钱。

**兑换换算**（`redeem.ts`）：默认 60 分/天（¥0.60/天，对齐年卡单价 ¥199/365 ≈ ¥0.545）。
用 `round` 而不是 `floor`：佣金按比例算出来常带零头（349.5 元），floor 会让用户每次损失不到 1 天。

**会员延期**：一条 SQL 在数据库侧算，`TIMESTAMPADD(DAY, days, GREATEST(COALESCE(pro_expires, NOW()), NOW()))`，
避免「读到期时间 → JS 加天数 → 写回」在并发下丢天数（与 `lib/auth/invite.ts` 同口径）。

---

## 5. 数据库

### 5.1 迁移 00051（已执行）

```sql
ALTER TABLE partner_commissions
  MODIFY COLUMN `status` enum('cooling','available','withdrawn','clawed_back','redeemed')
    NOT NULL DEFAULT 'cooling';

CREATE TABLE `partner_redeems` (
  id, partner_id, amount_fen, days, commission_ids, created_at
);
```

**执行顺序：先跑 SQL，再部署代码。** 反过来的话兑换接口会报 `Data truncated for column 'status'`。

执行记录：

- 备份：`db-backup/partner_commissions-before-00051-20261022-112149.sql`
- 执行前该表 **0 行**，无数据风险
- 执行后校验：`status` 含 `redeemed`；`partner_redeems` 存在

回滚（确认无 `redeemed` 行后）：

```sql
SELECT COUNT(*) FROM partner_commissions WHERE status = 'redeemed';  -- 必须为 0
DROP TABLE IF EXISTS partner_redeems;
ALTER TABLE partner_commissions
  MODIFY COLUMN `status` enum('cooling','available','withdrawn','clawed_back')
    NOT NULL DEFAULT 'cooling';
```

### 5.2 迁移 00054（取消冷静期，待执行）

```sql
UPDATE partner_commissions
   SET status = 'available',
       available_at = LEAST(available_at, NOW())
 WHERE status = 'cooling';

ALTER TABLE partner_commissions
  MODIFY COLUMN `status` enum('cooling','available','withdrawn','clawed_back','redeemed')
    NOT NULL DEFAULT 'available';
```

- **与部署顺序无关**：先跑 SQL，旧代码会立即允许提现（正是本次目标）；先部署代码，
  新佣金不再产生 `cooling`，存量由三个读接口的到期解冻兜底。
- 执行后校验：`SELECT COUNT(*) ... WHERE status='cooling'` 应为 0；列默认值为 `available`。
- 回滚只改默认值，**不要**把已解冻的行改回 cooling（用户已经看到可提现余额）。

---

## 6. 配置

`/home/admin/TypeNow/.env.local`：

| 变量 | 默认 | 含义 |
| --- | --- | --- |
| `PAYOUT_MODE` | `review` | `review` 只落单不调微信（运营线下打款）；`wechat` 审核通过即发起转账 |
| `WITHDRAW_MAX_FEN` | `20000` | 单笔上限（分）。**微信通道固定在 ¥200，不要调大** |
| `WITHDRAW_DAILY_MAX_FEN` | `200000` | 单用户单日上限（分，¥2,000） |
| `WITHDRAW_MERCHANT_DAILY_MAX_FEN` | `5000000` | 商户单日总额度（分，¥50,000），所有用户共享 |
| `WITHDRAW_AUTO_APPROVE_FEN` | `20000` | 不超过该额度自动审核通过（**默认 = 单笔上限**）；设 `0` 恢复全人工 |
| `REDEEM_FEN_PER_DAY` | `60` | 多少分佣金换 1 天会员 |

**额度只改 env，不改代码 —— 但只有两个能调：**

```bash
# 单笔上限是微信通道的固定值（¥200）。把它改大不会生效，只会让用户在微信侧被拒。
# 可调的是这两个（前提是商户平台已把对应额度放开）：
WITHDRAW_DAILY_MAX_FEN=200000           # 单用户单日 ¥2,000
WITHDRAW_MERCHANT_DAILY_MAX_FEN=5000000 # 商户单日 ¥50,000
su - admin -c 'pm2 restart typenow --update-env'
```

⚠️ 2026-11 实测：三项在商户平台都显示「当前最高可修改至」同样的值，即**已在顶格**。
唯一还有申请通道的是「商户单日总额」（产品中心 > 运营工具 > 商家转账 > 前往功能），
官方注明提额前置条件是完成**场景审核** —— 所以转账场景报得准不准，会间接卡住提额。

---

## 7. 运营手册

### 7.1 用户提现后

后台「提现流水」→ 找到 `pending` 单（三个按钮）：

| 动作 | 场景 | 结果 |
| --- | --- | --- |
| **通过审核** | 核对无误，准备出款 | `handled_by` 落管理员，等批量任务/手动打款 |
| **标记已打款** | 已经线下转账 | 直接 `completed`，用户收到到账通知 + 短信 |
| **驳回** | 疑似刷单、资料异常 | 佣金精确回滚到 `available`，用户收到原因 |

备注在驳回与标记已打款时**必填**（会展示给用户 / 作为审计依据）。

### 7.2 批量出款（兜底）

- 每小时 **:07** 由 crontab 触发 `/api/internal/payout-batch`，日志在 `payout-batch.log`。
- 只处理**已审核**（`handled_by` 非空）的 `pending` 单，单次最多 20 笔。
- `PAYOUT_MODE=review` 时接口直接返回 `skipped`，不会打款。
- 正常情况下用不到它：额度内的单子在申请时已经发起；这里只重试「当时没发出去」的单子。

### 7.3 `processing` 单怎么收口

这是「钱可能已经出去」的单。到微信商户平台按批次号查单后：

- 确认到账 → `/dispose` 的 `confirm_paid`
- 确认没打款 → `confirm_unpaid`（精确回滚 `claimed_commission_ids`，撤销欠款抵扣）

---

## 8. 上线记录（2026-10-22）

| 项 | 结果 |
| --- | --- |
| 代码提交 | `2888f0f`（rebase 到远端两个新提交之上） |
| 迁移 | `00051` 已执行，备份见 §5 |
| 部署 | `deploy.sh` 成功，PM2 `typenow` online |
| crontab | `30 10 * * * ... payout-batch` 已安装（admin） |
| 运行模式 | `review`，`PAYOUT_MODE` 未设置 |

冒烟结果：

```
GET  /                                  200
POST /api/partner/withdraw              401（鉴权正常）
POST /api/partner/redeem                 401
POST /api/admin/withdrawals/x/decision   401
POST /api/internal/payout-batch          403（cron 密钥校验生效）
```

错误日志只有历史遗留的 `practice/record` 与旧构建 Server Action 报错，无提现/兑换异常。

数据现状：`partner_commissions` / `withdrawal_requests` / `partner_redeems` 均为 **0 行**，
端到端还需要一个真实推广账号跑一次。

---

## 9. 已知限制与待办

### 9.1 已知限制（不是 bug）

1. **合伙人版佣金 349.5 元暂时提不出来**：单笔上限 200，一行放不进去，返回
   `row_too_large`。提额到 500 即解决；如果不批，就需要「拆佣金行」（要加 `withdrawn_fen` 列）。
2. **「即日结」不等于「秒到」**：2026-11 起提现当日发起转账，但微信「商家转账到零钱」
   需要收款方确认，到账时间以用户确认为准；`PAYOUT_MODE=review` 时还要运营当日线下打款。
   对外文案不能写「实时到账 / 秒到」。
3. **取消冷静期后退款追偿窗口变窄**：佣金可能在退款前就被提走，只能记 `partner_debts`
   下次抵扣。风控与单笔/单日额度是唯一缓冲；`WITHDRAW_AUTO_APPROVE_FEN=0` 可临时恢复人工审核。
4. **个税/发票没有处理**：系统只记佣金，不代扣个税、不出票。查账征收下这部分支出
   不能税前扣除；月佣金过万后需要决定走灵工还是自己代扣。
5. **兑换比率未复核**：60 分/天是按年卡单价拍的，等真实兑换数据出来再调。

### 9.2 待办（按优先级）

- [ ] **B 阶段**：迁移到新版商家转账 `/v3/fund-app/mch-transfer/transfer-bills`，
      前端接 `wx.requestMerchantTransfer` 拉起确认收款，处理 24h 未确认关单。
      前置：商户平台开通权限 + 提额。代码改动点集中在 `payout-batch` 与 `wechat-pay.ts`。
- [ ] **提额申请**：单笔 200 → 500、单用户单日 200 → 1000。
- [ ] **税务方案**：灵工代发 vs 自己代扣，按 §9.1 第 3 条决策。
- [ ] **主体升级**：月 GMV 过 5 万开始办公司，过 10 万前必须切完（单月 10 万是硬顶）。
- [ ] **传销风险**：¥699 付费门槛 + 60% 返佣的组合仍建议改成「免费推广 + 30–40% 佣金」。
- [ ] **推广文案**：全站检索「秒到」「实时到账」；2026-11 口径是「当日发起、到账以收款确认为准」，不是 T+1 也不是秒到。

---

## 10. 关键决策记录

| 决策 | 选择 | 理由 |
| --- | --- | --- |
| 先上哪条路 | 个体户 + 微信 `review` 模式 | 冷启动量级未知，先跑通再换主体，避免为不确定的量级付固定成本 |
| 提现节奏 | 2026-10：T+1；2026-11：取消冷静期，申请即发起（即日结） | 用户要求当日可提/即日结；失败仍由每小时兜底与状态机兜住 |
| 提现粒度 | 按佣金行部分提现 | 不拆行就不用给账本加零头字段，退款回扣/对账逻辑零改动 |
| 出款模式 | 默认 `review` | 商家转账权限/提额未就绪时调接口只会 403，还会把单子卡进 processing |
| 兑换取整 | `round` 而非 `floor` | 佣金常带零头，floor 每次都让用户损失不到 1 天 |
| 失败处置 | 结果未知绝不回滚 | 回滚会导致同一笔钱被重复打款，且不可逆 |
| 兑换流水 | 独立 `partner_redeems` | 与现金出款语义不同，混进 `withdrawal_requests` 会让后台统计失真 |

---

## 11. 自动拆单 + 免确认授权（2026-11）

### 11.1 为什么必须做

微信「商家转账」的**单笔上限固定 ¥200，没有提额途径**。而我们的佣金行是整行占用的
（一行 = 一笔佣金 = 一次提现），所以一笔 ¥344.5 的合伙人佣金在旧实现里**永远提不出来**：
单笔超限，又不允许拆行。这不是"体验不好"，是"这笔钱拿不到"。

拆成 N 笔又带来第二个问题：新版商家转账是「用户确认收款」模式，**一笔转账单要用户点一次确认**，
任一笔 24 小时未确认就关单退资金。拆 2 笔 = 用户点 2 次，拆 10 笔 = 点 10 次，体验直接崩。

所以两件事必须一起做：**自动拆单** + **免确认授权**（授权一次长期有效，之后静默到账）。

### 11.2 上线顺序（有硬依赖，不能颠倒）

```
① 商户平台报备 1005「佣金报酬」并等审核通过
        ↓
② 设置 WECHAT_PAY_TRANSFER_SCENE=1005，重启
        ↓
③ 执行迁移 00056 建表
        ↓
④ 开放「开通自动到账」入口
```

**为什么场景必须先切**：免确认授权是按 `transfer_scene_id` **绑定**的（官方原文
"同一微信号在当前商户的转账场景下"）。在 1000（现金营销）上给用户做的授权，切到
1005 后**全部作废、需要重新授权**。先在 1000 上开授权等于给每个人都办了一张会失效的证。

**报备未通过时不要切 env**：微信只允许用已报备的场景发起转账，切了只会全线被拒。

### 11.3 数据与代码

| 东西 | 位置 | 说明 |
| --- | --- | --- |
| 子单表 | `withdrawal_transfers` | 提现 1:N 转账，`out_bill_no` 唯一 |
| 授权表 | `partner_transfer_authorizations` | 每个合伙人一条生效授权，落 `scene_id` |
| 迁移 | `db/migrations/00056_partner_split_and_auth.sql` | **需手动在生产库执行** |
| 拆分规则 | `src/lib/payout/split.ts` | 满额优先，≤10 笔（¥2,000÷¥200） |
| 聚合判定 | `src/lib/payout/split-state.ts` | 失败 > 未决 > 完成 |
| 发起/收口 | `src/lib/payout/execute.ts` | 逐笔发起，聚合写回父单 |
| 授权接口 | `POST /api/partner/withdraw/authorize` | 返回 package 给前端拉授权页 |
| 授权回调 | `POST /api/wechat/auth-notify` | `MCHTRANSFER.AUTHORIZATION.*` |
| 转账回调 | `POST /api/wechat/transfer-notify` | 已改为**先按子单号**查 |

### 11.4 额度语义变了（容易误判）

| 额度 | 约束对象 | 备注 |
| --- | --- | --- |
| ¥200 单笔 | **每张转账单** | 不再约束提现单总额；超出由拆分解决 |
| ¥2,000 单用户单日 | **提现单总额** | `WITHDRAW_DAILY_MAX_FEN` |
| ¥50,000 商户单日 | **提现单总额** | `WITHDRAW_MERCHANT_DAILY_MAX_FEN` |

`WITHDRAW_AUTO_APPROVE_FEN` 默认值同步改成 ¥2,000：否则每一笔大额提现都会掉进人工审核，
「当日结」承诺就破了。要更保守就显式调小。

### 11.5 部分失败怎么处置

| 情形 | 处置 |
| --- | --- |
| 全部子单 SUCCESS | 父单 `completed`，**只发一条**到账通知 |
| 全部子单终态失败 | 整单回滚佣金 + 通知用户（一分钱没出去，安全） |
| **部分成功、部分失败** | 父单保持 `processing` + `fail_reason`（标 `PARTIAL`），**转人工** |

部分成功**绝不自动回滚**：用户已经拿到一部分，整单回滚等于把已到账的钱再退一次。
也**绝不自动补发**：补发的钱从哪个科目出没有结论之前，自动重发就是重复打款。

### 11.6 后台可见性

拆单后运营最需要的是**失败那一笔的子单号**（父单号在微信商户平台查不到）：

- 列表接口 `GET /api/admin/withdrawals` 为每行附带 `transfers[]`（批量查，无 N+1）；
- 搜索框支持按**子单号 / 子单微信单号**搜（`exists` 子查询）；
- 页面新增「分笔（子单）」列，失败笔优先展示、可复制单号。

### 11.7 已知限制

- 授权后转账接口（`/transfer-bills/transfer`）**没有 notify_url**，结果只能靠查单；
  `payout-batch` 已下沉到按子单查，但最长有一小时的收口延迟。
- 同一微信号在同一场景下最多 5 个授权单（待确认 + 已生效），所以申请接口会复用
  23 小时内待确认的那一单，不会无限新建。
- 免确认授权尚未在真实商户号上联调过；首次验证请用 `PAYOUT_MODE=wechat` + ¥0.10 小额。

---

## 12. 支付宝出款（2026-11 接入）

提现支持第二个通道：**支付宝单笔转账**（`alipay.fund.trans.uni.transfer`）。
与微信的差异不是参数级，而是语义级：

| | 微信商家转账 | 支付宝单笔转账 |
|---|---|---|
| 到账方式 | 可能要求用户确认收款 | 发起即入账，没有确认环节 |
| 收款人 | openid | 支付宝登录号（手机/邮箱）+ **实名姓名**（必须一致） |
| 异步通知 | 有（transfer-notify） | **没有**，只能按单号查 |
| 单笔上限 | ¥200（无提额途径） | 取决于签约产品，代码默认 ¥2,000 |
| 拆单 | 超过上限自动拆 | 同样自动拆（沿用 lib/payout/split） |

### 12.1 开通步骤

1. **必须先执行迁移** `db/migrations/00077_transfer_bill_provider.sql`
   （子单表加 `provider` 列 + 索引）。仓库没有迁移执行器，生产库手工执行。
2. 商户平台申请「单笔转账到支付宝账户」，拿到**转账场景报备编号**。
3. 服务器 `.env.local` 追加：

```bash
PAYOUT_MODE=both                     # review | wechat | alipay | both
ALIPAY_TRANSFER_PRODUCT_CODE=TRANS_ACCOUNT_NO_PWD   # uni.transfer 只认这个（老接口才是 TRANSFER_TO_ALIPAY_ACCOUNT）
ALIPAY_TRANSFER_SCENE_ID=<控制台报备编号>   # 未报备时接口会直接拒绝
ALIPAY_TRANSFER_IDENTITY_TYPE=ALIPAY_LOGON_ID   # 用 userId 收款时改 ALIPAY_USER_ID
# 额度（分）；不配则用默认 2000 / 20000 / 200000 元
# WITHDRAW_ALIPAY_MAX_FEN=200000
# WITHDRAW_ALIPAY_DAILY_MAX_FEN=2000000
# WITHDRAW_ALIPAY_MERCHANT_DAILY_MAX_FEN=20000000
```

4. 支付宝开放平台的**接口 IP 白名单**要加上服务器出口 IP，否则会收到
   `isv.invalid-ip`（微信那边的同类报错是 `INVALID_REQUEST 此IP地址不允许调用接口`，
   2026-10 已经踩过一次）。
5. 商户账户余额不足时接口返回 `ACQ.SYSTEM_ERROR`/余额不足类错误，本地按
   `rejected` 处理：钱没动、可安全重试，但会留在 pending 等下一次 cron。

### 12.2 代码入口

- 适配器：`src/lib/payout/provider-adapter.ts`（`AlipayPayoutAdapter`）
- 网关调用：`src/lib/alipay.ts` 的 `createAlipayTransfer` / `queryAlipayTransfer`
- 额度：`src/lib/payout/config.ts` 的 `withdrawLimits("alipay")`
- 状态机与判定复用微信那一套：`executePendingWithdrawal` + `split-state`，
  唯一分支是「没有 packageInfo / 没有待确认」。
- 对账：`payout-batch` 按**子单**的 `provider` 分派查单接口；支付宝单不走撤销逻辑。

### 12.3 已知限制

- 支付宝**没有**转账异步通知，到账结论只能靠每小时 cron 查单，最长延迟一小时。
- 支付宝转账要求收款人实名与账户一致；实名不符会 `rejected`，不会「试试看能不能到」。
- 与微信共用同一套 `out_bill_no` 幂等键；同一提现单不会跨通道重复出款
  （父单的 `payout_provider` 在申请时固定，执行时以子单 `provider` 为准）。

---

## 13. 2026-11 切回微信：支付宝「商家转账」被产品准入拒绝

### 13.1 发生了什么

支付宝**收单是通的**，卡住的是**「商家转账」这一个产品**。申诉用法人手持证件、
经营场所照片、交易凭证全部提交过，答复是「综合评估有安全风险，不让申诉」——注意
「不让申诉」等于入口已关闭，不是材料不够。

关键判断（别再走弯路）：

- 收单与商家转账是**两套独立审批**。收单问「这笔钱该不该进你的账户」（营业执照、
  法人、对公户、备案）；转账问「这笔钱出去会不会变成黑产」（**企业存续时间、历史
  经营流水、收款方是谁与用途**）。新公司这三项全是空值。
- 所以这是**数据缺失**，不是**判断结果**，靠时间与真实流水攒出来，客服和材料都
  解决不了。**高频重复申诉本身是负分**，会被记为「争议账号/持续施压」。
- 再叠加业务形态：平台代收代付（二清）+ 50% 现金佣金 + 个人收款人，这是任何支付
  机构都会打「资金盘/传销」分的组合。就算这次过了，也会被持续监控。

**当时的结论：支付宝转账从路线图划掉。** 微信「商家转账到零钱」在生产商户号上已跑通
（1005 佣金场景已开通），支付宝通道只剩「单笔 >¥200 免拆单」这一点体验优势，
不是业务瓶颈。

> **2026-11 后续（推翻上面这条结论）**：支付宝「商家转账」**最终开通了**，实测限额
> **单笔 ¥5,000 / 单日 ¥50,000**，额度足够当前阶段，因此生产切到 `PAYOUT_MODE=alipay`
> —— 提现全部走支付宝。走通了说明当时代码里「这是数据缺失、只能靠时间攒」的判断没错，
> 只是攒到的时间比预期短。
>
> 顺带一个有价值的复盘：**商家转账是独立产品审批，收单通过不代表它通过，反之亦然。**
> 上线时两条通道都要留，且必须能用一个 env 切换 —— 这也是 `PAYOUT_MODE` 存在的原因。
>
> 支付宝通道的相对优势现在更明显了：**没有用户确认环节**（发起即入账）、
> **单笔 ¥5,000 不用拆单**（微信是 ¥200/笔，¥344.5 的佣金就得拆成 200 + 144.5）。
> 微信通道保留作备份，`PAYOUT_MODE=both` 时用户可自选。

### 13.2 切换动作（一个 env，三个档位）

出款通道只有 **`PAYOUT_MODE` 一个开关**（2026-11 用户口径：「微信和支付宝都要接，只通过
开关切换」）。`PAYOUT_WECHAT_ENABLED` / `PAYOUT_ALIPAY_ENABLED` 已废弃 —— 不再被读取，
设了也不生效。

| `PAYOUT_MODE` | 前端给几个通道 | 自动出款 | 典型用途 |
|---|---|---|---|
| `review`（默认） | 两个（只落单） | 都不自动，走人工审核 | 两条通道都还没打通时的兜底 |
| `wechat` | 只微信 | 微信 | 支付宝转账被拒期间的现状 |
| `alipay` | 只支付宝 | 支付宝 | 支付宝开通、微信出问题时的反向切换 |
| `both` | 两个，用户可选 | 两个都可 | 两条通道都通了 |

```bash
PAYOUT_MODE=wechat            # review | wechat | alipay | both
```

**为什么收敛成一个**：旧模型下 `PAYOUT_MODE=wechat` + `PAYOUT_ALIPAY_ENABLED=true` 能构造出
矛盾态 —— 支付宝申请能落单、占用佣金，但审核路由与批量任务都会被 `payoutModeAllows` 挡成
`manual`，用户看到「已提交」而钱永远不发。收敛后这种组合**不可构造**。

注意两个判断口径不同，别混：

- `modeOpensChannel(mode, provider)` —— 这个通道**能不能申请**（`review` 两个都 `true`）；
- `payoutModeAllows(provider)` —— 能不能**自动出款**（`review` 两个都 `false`）。

切换后必须核对的三处：

1. `withdraw/WithdrawClient.tsx` 的 `usableChannelsOf()` —— 通道列表与切换按钮都按
   `payoutChannels`（`enabled && bound`）推导，前端不写死任何一个通道；
2. `withdraw/guide/page.tsx` 的 `hasAlipay` —— 支付宝没开时不提支付宝；
3. `partner/dashboard` 返回的 `payoutChannels` —— 前端唯一的开关真相源。

### 13.3 存量支付宝待出款单怎么收口

生产库查一遍（只读，先看清楚有几笔）：

```sql
SELECT id, partner_id, amount, status, payout_batch_date, created_at
FROM withdrawal_requests
WHERE payout_provider = 'alipay' AND status IN ('pending', 'processing')
ORDER BY created_at;
```

**不要用 SQL 直接改 `status`**。走后台处置接口
`POST /api/admin/withdrawals/[id]/dispose`：

| 情形 | 动作 | 结果 |
|---|---|---|
| 确实没打过钱 | `confirm_unpaid` | 精确回滚 `claimed_commission_ids` 占用的佣金行、撤销欠款抵扣，`status='failed'` |
| 已经线下打过钱 | `confirm_paid` | `status='completed'`，落 `completed_at` / `handled_*` |

回滚后用户的可提现余额会恢复，再按微信通道重新申请即可。

### 13.4 关于「提额后就不用拆单」

**先确认申请的是哪一项**。微信「商家转账」的额度有两层，只有一层能提：

| 额度 | 约束对象 | 能否提额 |
|---|---|---|
| 单笔 ¥200 | 每张转账单 | **不能**，可调范围 0.1–200 已顶格 |
| 单用户单日 ¥2,000 | 提现单总额 | 不能 |
| 商户单日 ¥50,000 | 提现单总额 | 能（产品中心 > 运营工具 > 商家转账 > 前往功能，需先完成场景审核） |

所以「提额成功」大概率只放宽了**商户单日总额**，单笔 ¥200 仍然存在，**拆单逻辑必须
保留**。真拿到单笔提额才改 env（`WITHDRAW_MAX_FEN` 是拆单函数的 `maxPerBillFen`）：
`splitTransferPlan` 在 `maxPerBillFen >= 金额` 时只生成 1 笔，无需改代码。

顺序是**先微信确认、后改 env**：提前把 `WITHDRAW_MAX_FEN` 调大，微信会按单笔上限
拒掉每一笔超额转账，单子全卡进 pending。

```bash
# 仅当微信确认单笔上限真的提高后再放开（单位：分）
# WITHDRAW_MAX_FEN=200000
```

### 13.5 关于「能不能省掉用户确认」

**能，但不是「首次就打钱」** —— 微信防诈规则要求收款方知情。省掉的是**每次**确认，
靠**免确认收款授权**：用户签一次，之后静默到账。代码已完整实现（见 11 节），
上线顺序有硬依赖，不能颠倒：

```
① 商户平台报备 1005「佣金报酬」并等审核通过
        ↓
② 设置 WECHAT_PAY_TRANSFER_SCENE=1005，重启
        ↓
③ 执行迁移 00056 建表
        ↓
④ 开放「开通自动到账」入口
```

**第 ② 步是坑**：`transferSceneId()` 未设时默认返回 `1000`（现金营销），而免确认
授权是按 `transfer_scene_id` 绑定的。在 1000 上做的授权，切到 1005 后**全部作废**，
用户得重新授权一次。上线前务必确认 `WECHAT_PAY_TRANSFER_SCENE=1005` 已生效。

首次验证用 `PAYOUT_MODE=wechat` + **¥0.10** 小额，确认「授权 → 静默到账 → 查单收口」
整条链路通了，再放开真实金额。

## 14. 支付宝出款打通记录（2026-11-19）

### 14.1 证书模式：SN 算法必须是 MD5

`alipay.fund.trans.uni.transfer` 这类**资金转出**接口强制走证书模式，
请求必须带 `app_cert_sn` 与 `alipay_root_cert_sn`。这两个值算错时的报错会误导人：

- 只带 `app_cert_sn` → `isv.missing-alipay-root-cert-sn`
- 根证书 SN 错 → `isv.invalid-alipay-root-cert-sn`
- **网关先校验根证书**，所以根 SN 不对时，应用证书就算错了也看不到对应报错

正确算法对齐官方 `alipay-sdk` 的 `antcertutil.getCertSN`（见 `src/lib/alipay-cert.ts`）：

```
principal = 证书 issuer 各段反转 + 逗号无空格（CN=…,OU=…,O=…,C=CN）
serial    = 十进制
SN        = md5(principal + serial)          // 不是 SHA-1
root 包   = 只取签名算法 OID 以 1.2.840.113549.1.1 开头（RSA）的证书，按文件顺序 _ 连接
```

一开始按 SHA-1 且按「issuer 含 Alipay」筛根证书，会漏掉 iTrusChina、误收 ECDSA 根，全部被判无效。

### 14.2 产品码

`alipay.fund.trans.uni.transfer` 只认三个产品码：`TRANS_ACCOUNT_NO_PWD` /
`TRANS_BANKCARD_NO_PWD` / `STD_BIZ_TRANSFER`。老接口
`alipay.fund.trans.toaccount.transfer` 的产品码 `TRANSFER_TO_ALIPAY_ACCOUNT` 传进来会报
`参数有误product_code取值不合法`；而老接口本身已下线（报 `OPENAPI_VERSION_TOO_OLD 接口已升级`）。

### 14.3 转账场景报备（最容易卡住的一关）

2023 年之后必须先在开放平台「转账场景」里申明场景，调用时三件套齐全：

| 参数 | 取值 | 说明 |
| --- | --- | --- |
| `transfer_scene_name` | `佣金报酬` | 与开放平台已生效场景名一字不差，否则 `TRANSFER_SCENE_NAME_ILLEGAL` |
| `transfer_scene_report_infos` | `[{info_type:"佣金报酬说明", info_content:"推广佣金发放"}]` | `info_type` 由场景决定，猜不出来 |

排查时可用只读接口列出已生效场景（`biz_scene`/`product_code` 的枚举值是接口自己回提示的）：

```
method=alipay.fund.trans.scene.query
biz_content={"biz_scene":"SCENE_MANAGE","product_code":"MERCHANT_TRANSFER"}
→ scene_info_list: [{scene_name:"现金营销",scene_status:"VALID"},{scene_name:"佣金报酬",scene_status:"VALID"}]
```

参数全对后的最终报错会变成 **`BALANCE_IS_NOT_ENOUGH 付款方余额不足`** —— 这一条说明
签名、证书、场景、报备信息全部通过，只剩账户余额（转账扣的是支付宝账户**余额**，
收单资金若自动结算到银行卡，余额就会是 0）。

生产 env：

```
ALIPAY_TRANSFER_PRODUCT_CODE=TRANS_ACCOUNT_NO_PWD
ALIPAY_TRANSFER_SCENE_NAME=佣金报酬
ALIPAY_TRANSFER_SCENE_REPORT_INFOS=佣金报酬说明:推广佣金发放
```
