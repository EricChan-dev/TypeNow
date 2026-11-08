/**
 * 推广规则的**数值单一来源**。
 *
 * 为什么要把这几个数字抽出来：它们不只是内部参数，而是**对推广员的对外承诺** ——
 * 推广中心会显示「这位好友还没付费」「还差 ¥35.5 可提现」。
 *
 * 如果 UI 和佣金链路各写一份，两边一漂移就会出现最伤人的那种故障：
 * **看板说还有 30 天、推广员据此去催单，但佣金代码判断已过期、一分钱不写。**
 * 推广员的信任是一次性的，这种故障没有第二次机会。所以数值只在这里定义一次。
 *
 * 本模块**纯函数、无服务端依赖**，客户端组件与 API 路由都要用。
 *
 * ⚠️ 改动这里的任何数值，必须同步检查：
 *   · `src/app/(public)/partner-agreement/page.tsx`（协议正文写死了比例与结算规则）
 *   · `src/lib/promotion-materials.ts`（推广素材里会引用比例）
 *   · `src/app/(public)/pricing/page.tsx` 与 `PricingFAQ.tsx`（对外口径）
 */

/**
 * 归因窗口：被推荐人**注册后 90 天内完成首次付费**，邀请关系才算正式绑定。
 *
 * ⚠️ 这是 2026-11-02 的**决策回退**：2026-11 曾取消窗口改为「终身绑定」，
 * 当时的原话是「去掉 90 天锁定期，邀请后终身有效绑定和分红」。现在恢复 90 天，
 * 用户明确要求「90 天内付费才算正式绑定」。
 *
 * ── 语义（改代码前先读懂，这里有两种完全不同的做法）──────────────────────
 *
 * 本实现是**「绑定窗口」**而不是「逐笔窗口」：
 *
 *   · 首付落在窗口内 → 关系**正式绑定**，此后该被推荐人的**续费也一直计佣**；
 *   · 首付落在窗口外（或永不付费）→ 关系不成立，**任何**付款都不产生佣金。
 *
 * 为什么不按「每一笔付款都重新判窗口」：那样一个注册后第 30 天买年的忠实用户，
 * 到第 400 天续费时就不再给推广员计佣 —— 推广员会认为自己"养了客户却被摘走"，
 * 是最伤信任的那种规则。用户原话也是「才算正式绑定」，绑定是一次性事件。
 *
 * 判定落点：`lib/subscription.ts` 的 `triggerCommission()`
 *   · 该被推荐人**已有**未扣回的佣金 → 说明早已绑定 → 不再判窗口（续费放行）；
 *   · 还没有 → 首付，必须落在窗口内。
 * 幂等与「首单/续签」复用同一个 count 查询，没有额外开销，也不需要新列。
 *
 * ── 存量豁免（必须保留，否则构成对既有承诺的违约）─────────────────────────
 *
 * 部署前已经建立的邀请关系按**终身有效**处理（见 `ATTRIBUTION_GRANDFATHER_CUTOFF`）。
 * 理由：协议、推广中心、推送文案此前都写着「终身有效」，一刀切会让老推广员
 * 突然失去后续佣金。豁免的判定键是**被推荐人的注册时间**——
 * `users.referred_by` 没有单独的结合时间戳，注册时间就是最早可能的绑定时刻。
 *
 * ── 落点（改口径时必须一起看）──────────────────────────────────────────────
 *
 *   · `lib/subscription.ts` 的 `triggerCommission()`：窗口判定的唯一执行点；
 *   · `app/api/partner/invites/route.ts`：返回每个好友的倒计时 `daysLeft` / `expired`；
 *   · 推广中心 / 协议 / 素材 / site-knowledge / product-features：统一用
 *     `ATTRIBUTION_LABEL`，不要各写一份「90 天」。
 */

/** 归因窗口长度（天）：被推荐人注册后多少天内首付才算绑定。 */
export const ATTRIBUTION_WINDOW_DAYS = 90

/**
 * 存量豁免截止日：被推荐人**注册时间早于**此刻的关系，一律按终身有效处理。
 *
 * ⚠️ 改成部署日。写成带时区的字面量而不是 `"2026-11-02"`：后者在 JS 里按
 * UTC 解析，而本项目面向国内用户（UTC+8），差 8 小时就会把当天凌晨注册的
 * 用户错划到"新规则"里。
 *
 * 这个日期**只增不改**：往后调会让一批已过期的关系复活（多发佣金），
 * 往前调会让一批已绑定的关系失效（违约）。
 */
export const ATTRIBUTION_GRANDFATHER_CUTOFF = new Date("2026-11-02T00:00:00+08:00")

/**
 * 该被推荐人是否**豁免**窗口（存量关系，按终身有效处理）。
 *
 * 注册时间读不出来（脏数据 / 测试桩）时按**豁免**处理：少收一笔佣金的
 * 后果，比对一个老推广员违约轻得多。
 */
export function isAttributionGrandfathered(registeredAt: Date | string | null | undefined): boolean {
  if (!registeredAt) return true
  const at = registeredAt instanceof Date ? registeredAt : new Date(registeredAt)
  if (Number.isNaN(at.getTime())) return true
  return at.getTime() < ATTRIBUTION_GRANDFATHER_CUTOFF.getTime()
}

/**
 * 归因窗口的**起算时刻**。
 *
 * 优先用 `referredAt`（绑定时刻），没有才回落到 `createdAt`（注册时刻）：
 *
 *   · 注册时自动归因 → 两者几乎是同一时刻，结果相同；
 *   · **注册后补绑**（2026-11-02 新增入口）→ 注册时间可能已经很早，
 *     按注册算等于"绑完立刻过期"。所以必须按绑定时间起算。
 *
 * 返回 `null` 表示**不设截止**（存量豁免关系）—— 调用方必须把 null 当作
 * "永不过期"，不要当成"无数据"。
 */
export function attributionWindowStart(
  registeredAt: Date | string | null | undefined,
  boundAt?: Date | string | null,
): Date | null {
  if (isAttributionGrandfathered(registeredAt)) return null
  return toDate(boundAt) ?? toDate(registeredAt)
}

/** 宽松的日期归一：无效输入返回 null，交给调用方走兜底分支。 */
function toDate(value: Date | string | null | undefined): Date | null {
  if (!value) return null
  const at = value instanceof Date ? value : new Date(value)
  return Number.isNaN(at.getTime()) ? null : at
}

/**
 * 归因截止时刻。
 *
 * `boundAt` 传用户表里的 `referred_at`（补绑时刻）。省略时按注册时间算，
 * 与引入该参数之前的行为完全一致。
 */
export function attributionDeadline(
  registeredAt: Date | string | null | undefined,
  boundAt?: Date | string | null,
): Date | null {
  const start = attributionWindowStart(registeredAt, boundAt)
  if (!start) return null
  return new Date(start.getTime() + ATTRIBUTION_WINDOW_DAYS * 24 * 60 * 60 * 1000)
}

/**
 * 这笔付款是否落在归因窗口内（即能否让邀请关系正式绑定 / 继续计佣）。
 *
 * **上下界都要卡**，只卡上界是不够的：
 *
 *   · 上界（起算 + 90 天）：超期不再绑定，这是"90 天窗口"的本体。
 *   · 下界（起算时刻）：付款必须发生在关系建立**之后**。
 *
 * 下界不是防御性冗余，它堵的是一个真实漏洞：补绑用户的关系建立在 `referred_at`，
 * 而 `activateSubscription` 在合伙人开通时会**追溯扫描**名下的历史订单补记佣金
 * （`grantPartnerAccess`）。没有下界的话，一个用户 3 月买过年卡、8 月才补绑，
 * 邀请人 9 月开通合伙人时，那笔 3 月的订单会被当成"绑定后的首单"发 60% 佣金 ——
 * 钱付给了一个当时还不存在的关系。
 *
 * 边界取**闭区间**：恰好第 90 天付费算在窗口内。少算一天会让推广员在第 90 天
 * 的成交白丢，多算一天只是平台少赚一天的钱。
 */
export function isWithinAttributionWindow(
  registeredAt: Date | string | null | undefined,
  paidAt: Date = new Date(),
  boundAt?: Date | string | null,
): boolean {
  const start = attributionWindowStart(registeredAt, boundAt)
  // null = 存量豁免关系，不设任何期限
  if (!start) return true
  const paid = paidAt.getTime()
  if (paid < start.getTime()) return false
  return paid <= start.getTime() + ATTRIBUTION_WINDOW_DAYS * 24 * 60 * 60 * 1000
}

/**
 * 窗口还剩几天（用于推广中心的倒计时）。已过期返回 0，豁免关系返回 `null`
 * （表示"不设期限"，界面要显示成"长期有效"而不是"剩余 0 天"）。
 */
export function attributionDaysLeft(
  registeredAt: Date | string | null | undefined,
  now: Date = new Date(),
  boundAt?: Date | string | null,
): number | null {
  const deadline = attributionDeadline(registeredAt, boundAt)
  if (!deadline) return null
  const ms = deadline.getTime() - now.getTime()
  return ms <= 0 ? 0 : Math.ceil(ms / (24 * 60 * 60 * 1000))
}

export const ATTRIBUTION_LABEL = `${ATTRIBUTION_WINDOW_DAYS} 天内首付即绑定`

/**
 * 佣金冷静期：成交后多少天佣金才从 `cooling` 转为可提现。
 *
 * 2026-11：7 → **0**（用户决策：取消冷静期，当日可提、即日结）。
 * 2026-10-22 曾从 15 缩到 7；现在直接归零。
 *
 * 归零后新佣金**不再进入 cooling**，而是入账即为 `available`（见
 * `commissionInitialStatus()`）。常数与 `cooling` 状态都保留，只为一件事：
 * 兼容库里可能残留的历史行 —— dashboard / commissions / withdraw 三个读接口
 * 仍会把 `available_at <= now` 的 cooling 解冻。生产侧还有对应的数据迁移
 * （`db/migrations/00054_partner_no_cooling.sql`）一次性把它们转过来。
 *
 * 改这里的口径必须同步协议正文 —— partner-agreement 的「佣金结算」条款。
 */
export const COMMISSION_COOLING_DAYS = 0

/**
 * 新产生佣金的初始状态。
 *
 * 单独抽成函数而不是在 subscription.ts 写三元：这是「取消冷静期」的唯一判定点，
 * 单测可以直接锁住它 —— 以后如果有人把常数改回非 0，状态会跟着回去，
 * 而不是出现「常数说 0 天、代码仍写死 cooling」的半改状态。
 */
export function commissionInitialStatus(
  coolingDays: number = COMMISSION_COOLING_DAYS,
): "cooling" | "available" {
  return coolingDays > 0 ? "cooling" : "available"
}

/**
 * 对外结算口径（文案唯一来源）。
 *
 * 「当日结算」= 佣金当日入账、当日可提、提现当日发起转账。微信「商家转账到零钱」
 * 需要收款方确认，所以**不能承诺「实时到账」**；到账时间以用户在微信内确认为准。
 */
export const COMMISSION_SETTLEMENT_LABEL = "当日结算"
export const COMMISSION_SETTLEMENT_NOTE = "佣金入账即可提现，提现当日发起转账"

/**
 * 提现业务门槛：0（零门槛）。
 *
 * 2026-10-22：¥10 → 0（用户决策）。平台层面不再设最低提现金额，
 * 实际生效下限只剩微信通道的 WITHDRAW_CHANNEL_MIN_FEN（¥0.10）——
 * 那是「商家转账到零钱」的硬约束，不是平台设的门槛，对外文案要区分开
 * （协议页口径：「不设最低提现门槛」+「单笔最低 ¥0.10」）。
 */
export const MIN_WITHDRAW_FEN = 0

/**
 * 支付通道的单笔下限：微信「商家转账到零钱」单笔最低 **0.1 元**。
 *
 * 官方文档（设置转账额度）写明：单笔转账最低金额默认为 0.3 元，
 * 可在商户平台下调到 0.1 元 —— 所以 0.1 元就是能做到的最低值。
 * 低于通道下限的请求微信会直接拒绝，界面必须提前说清楚，
 * 否则用户看到的是"点了提现却失败"。
 *
 * ⚠️ 配套运维动作：商户平台 > 产品中心 > 商家转账到零钱 > 转账配置
 * 把「单笔转账最低金额」调到 0.1 元，否则 0.10~0.29 元的提现会被微信拒。
 */
export const WITHDRAW_CHANNEL_MIN_FEN = 10

/** 实际生效的提现下限 = max(业务门槛, 通道下限)。 */
export const WITHDRAW_MIN_FEN = Math.max(MIN_WITHDRAW_FEN, WITHDRAW_CHANNEL_MIN_FEN)

/**
 * 佣金比例（按**被推荐人购买的产品**分档）。
 *
 * 2026-10 调整：原来是全产品统一的 first 50% / renewal 30%；现在按成交产品分两档：
 *   · 会员卡（月度/季度/年度订阅，PlanKey: monthly|quarterly|yearly）
 *       —— 有首单与续签之分：首单 60%、续签 40%；
 *   · 合伙人版（终身买断，PlanKey: partner，无续签）
 *       —— 固定 50%（first/renewal 同值：终身买断不存在真正的「续费」）。
 *
 * 档位只看订单上的 plan（见 commissionTierOf），与推广员自己是什么会员无关：
 * 推广**资格**由 is_partner 把关（合伙人版专属），佣金**比例**只由成交产品决定。
 *
 * 「首购」只看**真正结算过**的佣金 —— 被退款扣回（`clawed_back`）的记录不算数，
 * 否则被推荐人退款后重新购买会被判成续费，会员卡佣金从 60% 掉到 40%，
 * 等于让推广员替平台承担退款成本。见 `lib/subscription.ts` 的 triggerCommission。
 */
export const COMMISSION_RATE = {
  /** 会员卡（月/季/年订阅）：首单 60%、续签 40% */
  subscription: { first: 0.6, renewal: 0.4 },
  /** 合伙人版（终身买断、无续签）：固定 50% —— 普通合伙人的基准 */
  partner: { first: 0.5, renewal: 0.5 },
} as const

export type CommissionTier = keyof typeof COMMISSION_RATE

/**
 * 合伙人等级。**只在后台与分佣计算里使用**，用户端不展示（用户 2026-11 明确）。
 *
 * 为什么等级不并进 CommissionTier：档位描述「成交的是什么产品」，
 * 等级描述「推广员是谁」。同一笔合伙人版订单，普通合伙人拿 50%、高级拿 60%，
 * 用档位承载等级会让 `commissionTierOf(plan)` 依赖推广员，签名会一路传染。
 */
export type PartnerTier = "standard" | "senior"

export const PARTNER_TIER_LABELS: Record<PartnerTier, string> = {
  standard: "普通合伙人",
  senior: "高级合伙人",
}

/**
 * 高级合伙人的分佣：**只改合伙人版**，会员卡沿用基准值（用户原话
 * 「高级合伙人的合伙人分销比例为 60%，会员卡分销比例和普通合伙人一致」）。
 *
 * 合伙人版是终身买断、没有真正的续费，所以 first / renewal 同值；
 * 仍然写成两段是为了和 COMMISSION_RATE 的结构保持一致，避免调用方分叉。
 */
export const SENIOR_PARTNER_COMMISSION_RATE = { first: 0.6, renewal: 0.6 } as const

/** 订单的 plan → 佣金档位（除合伙人版终身买断外，都按会员卡订阅计）。 */
export function commissionTierOf(plan: string): CommissionTier {
  return plan === "partner" ? "partner" : "subscription"
}

/**
 * 一笔订单的佣金比例。
 *
 * @param partnerTier 推广员的等级；缺省按 standard（存量数据与所有旧调用点）。
 *   等级只影响合伙人版：高级 60%，普通 50%。会员卡两者一致。
 */
export function commissionRateFor(
  plan: string,
  isFirst: boolean,
  partnerTier: PartnerTier = "standard",
): number {
  const tier = COMMISSION_RATE[commissionTierOf(plan)]
  if (partnerTier === "senior" && tier === COMMISSION_RATE.partner) {
    return isFirst ? SENIOR_PARTNER_COMMISSION_RATE.first : SENIOR_PARTNER_COMMISSION_RATE.renewal
  }
  return isFirst ? tier.first : tier.renewal
}

/**
 * 后台展示用：某个等级下「合伙人版」的分佣比例。
 * 审批弹窗要写清「选高级会发生什么」，不要在前端拼字符串。
 */
export function partnerPlanPercent(tier: PartnerTier): string {
  return commissionPercent(
    tier === "senior" ? SENIOR_PARTNER_COMMISSION_RATE.first : COMMISSION_RATE.partner.first,
  )
}

/** 佣金比例的展示口径（整数百分比）。对外文案一律经它取数，禁止手写「60%」。 */
export function commissionPercent(rate: number): string {
  return `${Math.round(rate * 100)}%`
}

/** 佣金类型（账本 commission_type 枚举）：首单 / 续签。 */
export type CommissionType = "first" | "renewal"

export const COMMISSION_TYPE_LABELS: Record<CommissionType, string> = {
  first: "首次购买",
  renewal: "续费",
}

/**
 * 提现进度（含退款回扣的抵扣）。
 *
 * `shortfallFen` 是界面上必须显示的那个数 —— 只把一个禁用的按钮摆在那里，
 * 推广员只会得出"这是骗人的"。信任崩塌最常见的就是这一秒。
 *
 * 门槛改成 0 之后，除「余额不足下限」之外还要区分三种不可提状态：
 *   · 一分钱都还没有 → "还没有佣金"（还没成单）
 *   · 有余额但不足通道下限 → "再累计一点就能提"
 *   · 有欠款未抵扣 → "这笔退款回扣要先从余额里扣掉"
 * 三者给用户的行动建议完全不同，所以都从这一个函数出结果。
 *
 * `debtFen` 是尚未抵扣的退款回扣（partner_debts）。口径：**先抵扣、再打款**，
 * 且只有剩余可提金额仍达到通道下限时才允许发起（不做部分抵扣 --
 * 部分抵扣需要在欠款表里做"已抵金额"的拆分账，等真有必要再做）。
 */
export function withdrawProgress(
  availableFen: number,
  debtFen = 0,
): {
  canWithdraw: boolean
  shortfallFen: number
  /** 是否已经有钱可提（> 0），用来区分"余额不足下限"与"还没有佣金" */
  hasBalance: boolean
  /** 抵扣欠款之后实际能打出去的钱 */
  payableFen: number
  /** 本次会被抵扣掉的欠款（= min(available, debt)） */
  offsetFen: number
  /** 还有多少欠款没抵完（payable 为 0 时它 > 0） */
  debtRemainingFen: number
} {
  const debt = Math.max(0, Math.floor(debtFen))
  const available = Math.max(0, Math.floor(availableFen))
  // 欠款没抵完之前不允许提现：否则"先提走再欠着"等于平台先垫钱
  const debtBlocked = debt > 0 && available < debt
  const offsetFen = Math.min(available, debt)
  const payableFen = debtBlocked ? 0 : available - offsetFen
  const shortfallFen = debtBlocked
    ? debt - available
    : Math.max(0, WITHDRAW_MIN_FEN - payableFen)
  return {
    canWithdraw: !debtBlocked && payableFen > 0 && payableFen >= WITHDRAW_MIN_FEN,
    shortfallFen,
    hasBalance: available > 0,
    payableFen,
    offsetFen,
    debtRemainingFen: debtBlocked ? debt - available : 0,
  }
}

/** 分 → 「¥12.34」 */
export function fmtFen(fen: number): string {
  return `¥${(fen / 100).toFixed(2)}`
}
