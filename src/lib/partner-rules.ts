/**
 * 推广规则的**数值单一来源**。
 *
 * 为什么要把这几个数字抽出来：它们不只是内部参数，而是**对推广员的对外承诺** ——
 * 推广中心会显示「这位好友还有 30 天归因窗口」「还差 ¥35.5 可提现」。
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

/** 归因窗口：被推荐人**注册后** 90 天内付款才产生佣金（刻意保守）。 */
export const ATTRIBUTION_WINDOW_DAYS = 90

export const ATTRIBUTION_WINDOW_MS = ATTRIBUTION_WINDOW_DAYS * 24 * 60 * 60 * 1000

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
 *   · 畅学版（月度/季度/年度订阅，PlanKey: monthly|quarterly|yearly）
 *       —— 有首单与续签之分：首单 60%、续签 40%；
 *   · 合伙人版（终身买断，PlanKey: partner，无续签）
 *       —— 固定 50%（first/renewal 同值：终身买断不存在真正的「续费」）。
 *
 * 档位只看订单上的 plan（见 commissionTierOf），与推广员自己是什么会员无关：
 * 推广**资格**由 is_partner 把关（合伙人版专属），佣金**比例**只由成交产品决定。
 *
 * 「首购」只看**真正结算过**的佣金 —— 被退款扣回（`clawed_back`）的记录不算数，
 * 否则被推荐人退款后重新购买会被判成续费，畅学版佣金从 60% 掉到 40%，
 * 等于让推广员替平台承担退款成本。见 `lib/subscription.ts` 的 triggerCommission。
 */
export const COMMISSION_RATE = {
  /** 畅学版（月/季/年订阅）：首单 60%、续签 40% */
  subscription: { first: 0.6, renewal: 0.4 },
  /** 合伙人版（终身买断、无续签）：固定 50% */
  partner: { first: 0.5, renewal: 0.5 },
} as const

export type CommissionTier = keyof typeof COMMISSION_RATE

/** 订单的 plan → 佣金档位（除合伙人版终身买断外，都按畅学版订阅计）。 */
export function commissionTierOf(plan: string): CommissionTier {
  return plan === "partner" ? "partner" : "subscription"
}

/** 一笔订单的佣金比例：档位由成交产品决定，「首单/续签」只对畅学版产生差值。 */
export function commissionRateFor(plan: string, isFirst: boolean): number {
  const tier = COMMISSION_RATE[commissionTierOf(plan)]
  return isFirst ? tier.first : tier.renewal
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
 * 归因截止时间：注册时间 + 90 天。被推荐人必须在这个时刻**之前**付款。
 *
 * 注意佣金判定用的是**订单时间**而不是付款回调到达的时间
 * （见 subscription.ts：延迟到达的支付通知不该吃掉佣金）。
 * 所以界面上的倒计时按注册时间算，与实际判定口径一致。
 */
export function attributionDeadline(registeredAt: Date | string): Date {
  return new Date(new Date(registeredAt).getTime() + ATTRIBUTION_WINDOW_MS)
}

/**
 * 归因窗口还剩几天（向下取整）。已过期返回负数。
 *
 * 用 `Math.ceil` 而不是 floor：还剩 0.5 天时应该说「今天截止」，
 * 说「还剩 0 天」会让人以为已经没戏了而放弃。
 */
export function daysLeftInWindow(registeredAt: Date | string, now: number = Date.now()): number {
  const ms = attributionDeadline(registeredAt).getTime() - now
  return Math.ceil(ms / (24 * 60 * 60 * 1000))
}

/** 这笔订单是否还在归因窗口内。orderTime 传订单时间（不是 Date.now）。 */
export function isWithinAttributionWindow(
  registeredAt: Date | string,
  orderTime: number,
): boolean {
  return orderTime - new Date(registeredAt).getTime() <= ATTRIBUTION_WINDOW_MS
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
