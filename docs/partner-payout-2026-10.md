# 推广佣金：提现与权益兑换（2026-10 改版）

> 状态：已上线生产（`typenow.cn`），运行模式 `PAYOUT_MODE=review`（不调微信转账）。
> 代码提交：`2888f0f`。数据库迁移：`00051`（已执行）。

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
   等于占用总额。个体工商户单笔上限只有 **200 元**，余额 349.5 元（合伙人版佣金）的推广员
   就永远提不出来——全额超额、部分又不允许。
3. **同步打款**：请求里直接调微信，结果未知时只能挂 `processing` 等人工核对；白天高峰集中
   出款还会撞单日额度与风控。

### 2.2 个体工商户的额度天花板（微信官方）

| 额度类型 | 个体户默认 | 可调范围 |
| --- | --- | --- |
| 单笔 | 200 元 | 0.1–200，提额需申请 |
| 单用户单日 | 200 元 | 0.1–200，提额需申请 |
| 单日总额 | 5,000 元 | 0.1–5,000，提额需申请 |
| **单月总额** | **10 万元** | **不可提额** |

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
| `WITHDRAW_MAX_FEN` | `20000` | 单笔上限（分） |
| `WITHDRAW_DAILY_MAX_FEN` | `20000` | 单日上限（分） |
| `WITHDRAW_AUTO_APPROVE_FEN` | `20000` | 不超过该额度自动审核通过（**默认 = 单笔上限**）；设 `0` 恢复全人工 |
| `REDEEM_FEN_PER_DAY` | `60` | 多少分佣金换 1 天会员 |

**提额后只改 env，不改代码：**

```bash
WITHDRAW_MAX_FEN=50000
WITHDRAW_DAILY_MAX_FEN=100000
su - admin -c 'pm2 restart typenow --update-env'
```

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
