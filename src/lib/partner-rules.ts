/**
 * 推广规则的**数值单一来源**。
 *
 * 为什么要把这几个数字抽出来：它们不只是内部参数，而是**对推广员的对外承诺** ——
 * 推广中心会显示「这位好友还有 30 天归因窗口」「冷静期还剩 12 天」「还差 ¥35.5 可提现」。
 *
 * 如果 UI 和佣金链路各写一份，两边一漂移就会出现最伤人的那种故障：
 * **看板说还有 30 天、推广员据此去催单，但佣金代码判断已过期、一分钱不写。**
 * 推广员的信任是一次性的，这种故障没有第二次机会。所以数值只在这里定义一次。
 *
 * 本模块**纯函数、无服务端依赖**，客户端组件与 API 路由都要用。
 *
 * ⚠️ 改动这里的任何数值，必须同步检查：
 *   · `src/app/(public)/partner-agreement/page.tsx`（协议正文写死了比例与冷静期）
 *   · `src/lib/promotion-materials.ts`（推广素材里会引用比例）
 *   · `src/app/(public)/pricing/page.tsx` 与 `PricingFAQ.tsx`（对外口径）
 */

/** 归因窗口：被推荐人**注册后** 90 天内付款才产生佣金（刻意保守）。 */
export const ATTRIBUTION_WINDOW_DAYS = 90

export const ATTRIBUTION_WINDOW_MS = ATTRIBUTION_WINDOW_DAYS * 24 * 60 * 60 * 1000

/** 佣金冷静期：成交后多少天佣金才从 `cooling` 转为可提现。 */
export const COMMISSION_COOLING_DAYS = 15

/**
 * 提现的**业务**门槛：0 —— 没有门槛。
 *
 * 2026-10 用户要求「无门槛提现，不要满 50 提现了」：佣金过了冷静期就能提，
 * 不再攒到 ¥50。常量保留（值为 0）而不是删掉，是因为所有读取方仍要只有一个来源；
 * 真正的下限来自支付通道，见 `WITHDRAW_CHANNEL_MIN_FEN`。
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
 * 佣金比例。首次 50% / 续费 30%。
 *
 * 「首购」只看**真正结算过**的佣金 —— 被退款扣回（`clawed_back`）的记录不算数，
 * 否则被推荐人退款后重新购买会被判成续费，佣金从 50% 掉到 30%，
 * 等于让推广员替平台承担退款成本。见 `lib/subscription.ts` 的 triggerCommission。
 */
export const COMMISSION_RATE = { first: 0.5, renewal: 0.3 } as const

export type CommissionType = keyof typeof COMMISSION_RATE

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
 * 提现进度。
 *
 * `shortfallFen` 是界面上必须显示的那个数 —— 只把一个禁用的按钮摆在那里，
 * 推广员只会得出"这是骗人的"。信任崩塌最常见的就是这一秒。
 *
 * 门槛改成 0 之后，除「余额不足下限」之外还要区分「一分钱都还没有」：
 * 前者是"再累计一点就能提"（通道下限导致），后者是"还没有佣金"（还没成单），
 * 两种状态给用户的行动建议完全不同。
 */
export function withdrawProgress(availableFen: number): {
  canWithdraw: boolean
  shortfallFen: number
  /** 是否已经有钱可提（> 0），用来区分"余额不足下限"与"还没有佣金" */
  hasBalance: boolean
} {
  const shortfallFen = WITHDRAW_MIN_FEN - availableFen
  return {
    canWithdraw: shortfallFen <= 0 && availableFen > 0,
    shortfallFen: Math.max(0, shortfallFen),
    hasBalance: availableFen > 0,
  }
}

/** 分 → 「¥12.34」 */
export function fmtFen(fen: number): string {
  return `¥${(fen / 100).toFixed(2)}`
}
