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
 * 归因口径：**注册（或补绑）即建立关系，长期有效**。
 *
 * ⚠️ 2026-11-12 用户决策：**取消 90 天归因窗口**，原话「去掉 90 天归因窗口期吧，
 * 只要注册绑定即可」。此前这条规则来回改过三次（终身 → 90 天 → 终身），
 * 这次是终态，不要再把窗口加回来。
 *
 * ── 语义 ────────────────────────────────────────────────────────────────────
 *
 *   · 通过邀请链接注册（`referred_by` 在注册时写入）→ 关系即刻成立，此后
 *     该被推荐人的**首单与所有续费**都计佣，没有期限；
 *   · 注册后才补绑（`/api/invite/bind`，写 `referred_at`）→ 同样长期有效，
 *     从**绑定时刻**起算，绑定之前的订单不计佣。
 *
 * 为什么仍然保留一个「起算时刻」而不是干脆不判时间：
 * `grantPartnerAccess()` 在开通合伙人时会**追溯扫描**名下被推荐人的历史订单补记佣金。
 * 没有下界的话，一个用户 3 月买过年卡、8 月才补绑，邀请人 9 月开通合伙人时
 * 那笔 3 月的订单会被当成"绑定后的首单"发佣金 —— 钱付给了一个当时还不存在的关系。
 * 所以只卡**下界**（付款必须晚于绑定），不设上界。
 *
 * 判定落点：`lib/subscription.ts` 的 `triggerCommission()`。
 * 只判首次绑定（`isFirst`），续费不重新判 —— 关系一旦成立就是长期的。
 */

/**
 * 关系建立时刻：优先 `referred_at`（补绑时刻），否则用 `created_at`（注册时刻）。
 *
 * 注册时自动归因的两者几乎同刻；补绑的场景下必须用绑定时刻，
 * 否则「注册得很早、最近才补绑」的人会被误判成一建立就已过期。
 *
 * 返回 `null` 表示两个时间都读不出来（脏数据 / 测试桩），调用方按「不设限制」处理。
 */
export function attributionBoundAt(
  registeredAt: Date | string | null | undefined,
  boundAt?: Date | string | null,
): Date | null {
  return toDate(boundAt) ?? toDate(registeredAt)
}

/**
 * 这笔付款能否让邀请关系产生佣金。
 *
 * 只卡下界：付款必须发生在关系建立**之后**。没有上界 —— 关系长期有效。
 *
 * 边界取闭区间（付款时刻 == 绑定时刻算有效）：同一秒完成的注册与下单不该被丢。
 */
export function isAfterAttributionBind(
  registeredAt: Date | string | null | undefined,
  paidAt: Date = new Date(),
  boundAt?: Date | string | null,
): boolean {
  const start = attributionBoundAt(registeredAt, boundAt)
  if (!start) return true
  return paidAt.getTime() >= start.getTime()
}

/** 宽松的日期归一：无效输入返回 null，交给调用方走兜底分支。 */
function toDate(value: Date | string | null | undefined): Date | null {
  if (!value) return null
  const at = value instanceof Date ? value : new Date(value)
  return Number.isNaN(at.getTime()) ? null : at
}

/**
 * 对外文案：邀请关系的有效期口径。
 *
 * 全站（推广中心 / 协议 / 素材 / 推荐弹窗）都从这里取，不要各写一份
 * 「90 天」或「终身」—— 这个口径已经改过三次，散在十几处必然漏改。
 */
export const ATTRIBUTION_LABEL = "注册即绑定，长期有效"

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
 * 「当日结算」= 佣金当日入账、当日可提、提现当日发起转账。
 *
 * 2026-11 起默认通道是**支付宝商家转账**：免用户确认、即时入账，所以可以承诺
 * 「即时入账」；微信「商家转账到零钱」仍需收款方在微信内确认，只能承诺
 * 「以微信收款确认为准」。两个通道的差异收敛到下面两个常量里，页面不要再自己写。
 */
export const COMMISSION_SETTLEMENT_LABEL = "当日结算"
export const COMMISSION_SETTLEMENT_NOTE = "佣金入账即可提现，提现当日发起转账"

/**
 * 提现通道的对外名称与到账口径 —— **改通道只改这里**。
 *
 * 2026-11 从「提现至微信零钱 + 以微信确认到账为准」切到「支付宝 + 即时入账」时，
 * 同一句话散落在招募页 v2 / v3、合伙人页 FAQ、提现说明页四处，改一处漏三处。
 * 现在统一从这里取；`PAYOUT_MODE` 切到 wechat 档时把这两行改回微信口径即可。
 */
export const PAYOUT_CHANNEL_NAME = "支付宝"
export const PAYOUT_ARRIVAL_NOTE = "支付宝转账即时入账，无需你确认收款"

/**
 * 提现业务门槛：0（零门槛）。
 *
 * 2026-11-12：平台最低提现金额调整为 ¥10，避免极小额提现制造不必要的
 * 手续费、对账和税务记录；服务端与前端统一使用最终的 WITHDRAW_MIN_FEN。
 */
export const MIN_WITHDRAW_FEN = 1000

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
 * 2026-12-04 调整（用户决策，当前口径）：
 *   · 会员卡（月度/季度/年度订阅，PlanKey: monthly|quarterly|yearly）
 *       —— 首单 60%、续签 50%；
 *   · 合伙人版（终身买断，PlanKey: partner，无续签）
 *       —— 普通 60%（高级兼容档同为 60%），资深 70%，战略 80%（first/renewal 同值：
 *          终身买断不存在真正的「续费」）。
 *
 * 历史：2026-10 曾把会员卡调成首单 60% / 续签 40%；2026-11-12 降回 50% / 30%；
 * 2026-11-19 提到 60% / 50%；2026-12-04 将普通合伙人版基准从 50% 上调至 60%，
 * 同时将当时存量合伙人全部提级为战略合伙人（80%）。
 * 调比例只影响**新成交**的订单，已入账的佣金不动（账本按成交时的比例落 rate 列）。
 *
 * 档位看订单上的 plan（见 commissionTierOf）；合伙人版比例还取决于推广员等级。
 * 推广**资格**由 is_partner 把关，会员卡比例与推广员等级无关。
 *
 * 「首购」只看**真正结算过**的佣金 —— 被退款扣回（`clawed_back`）的记录不算数，
 * 否则被推荐人退款后重新购买会被判成续费，会员卡佣金从 60% 掉到 50%，
 * 等于让推广员替平台承担退款成本。见 `lib/subscription.ts` 的 triggerCommission。
 */
export const COMMISSION_RATE = {
  /** 会员卡（月/季/年订阅）：首单 60%、续签 50% */
  subscription: { first: 0.6, renewal: 0.5 },
  /** 合伙人版（终身买断、无续签）：固定 60% —— 普通合伙人的基准 */
  partner: { first: 0.6, renewal: 0.6 },
} as const

export type CommissionTier = keyof typeof COMMISSION_RATE

/**
 * 合伙人等级。**只在后台与分佣计算里使用**，用户端不展示（用户 2026-11 明确）。
 *
 * 为什么等级不并进 CommissionTier：档位描述「成交的是什么产品」，
 * 等级描述「推广员是谁」。同一笔合伙人版订单，普通合伙人拿 50%、高级拿 60%，
 * 用档位承载等级会让 `commissionTierOf(plan)` 依赖推广员，签名会一路传染。
 */
export type PartnerTier = "standard" | "senior" | "expert" | "strategic"

export const PARTNER_TIER_LABELS: Record<PartnerTier, string> = {
  standard: "普通合伙人",
  senior: "高级合伙人",
  expert: "资深合伙人",
  strategic: "战略合伙人",
}

/**
 * 高级合伙人的分佣：**只改合伙人版**，会员卡沿用基准值（用户原话
 * 「高级合伙人的合伙人分销比例为 60%，会员卡分销比例和普通合伙人一致」）。
 *
 * 合伙人版是终身买断、没有真正的续费，所以 first / renewal 同值；
 * 仍然写成两段是为了和 COMMISSION_RATE 的结构保持一致，避免调用方分叉。
 */
export const SENIOR_PARTNER_COMMISSION_RATE = { first: 0.6, renewal: 0.6 } as const
/**
 * 资深合伙人的分佣：**只改合伙人版**，会员卡沿用基准值。
 *
 * 2026-11 新增档位（用户决策）：普通 50% < 高级 60% < **资深 70%** < 战略 80%。
 * 之所以不把高级直接改成 70%：已开通的高级合伙人按成交时的比例入账，
 * 直接改会让存量合伙人的收益口径无声变化；新增一档可以把「提级」变成显式动作。
 */
export const EXPERT_PARTNER_COMMISSION_RATE = { first: 0.7, renewal: 0.7 } as const
/** 战略合伙人只调整合伙人版，会员卡仍使用基准比例。 */
export const STRATEGIC_PARTNER_COMMISSION_RATE = { first: 0.8, renewal: 0.8 } as const

/** 订单的 plan → 佣金档位（除合伙人版终身买断外，都按会员卡订阅计）。 */
export function commissionTierOf(plan: string): CommissionTier {
  return plan === "partner" ? "partner" : "subscription"
}

/**
 * 一笔订单的佣金比例。
 *
 * @param partnerTier 推广员的等级；缺省按 standard（存量数据与所有旧调用点）。
 *   等级只影响合伙人版：战略 80%、资深 70%、普通/高级兼容档 60%；会员卡一致。
 */
export function commissionRateFor(
  plan: string,
  isFirst: boolean,
  partnerTier: PartnerTier = "standard",
): number {
  const tier = COMMISSION_RATE[commissionTierOf(plan)]
  if (partnerTier === "strategic" && tier === COMMISSION_RATE.partner) {
    return isFirst ? STRATEGIC_PARTNER_COMMISSION_RATE.first : STRATEGIC_PARTNER_COMMISSION_RATE.renewal
  }
  if (partnerTier === "expert" && tier === COMMISSION_RATE.partner) {
    return isFirst ? EXPERT_PARTNER_COMMISSION_RATE.first : EXPERT_PARTNER_COMMISSION_RATE.renewal
  }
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
  return commissionPercent(commissionRateFor("partner", true, tier))
}

/**
 * 佣金比例的展示口径（整数百分比）。对外文案一律经它取数，禁止手写「60%」。
 *
 * 入参通常是**小数**（0.6 → 60%），但库里存的是 decimal(4,2)：历史上有一批
 * 佣金行按「百分数」落库（rate = 50.00 表示 50%），直接乘 100 会显示成
 * 「5000%」。生产库实测确有这种行（gross 6000 / commission 3000 / rate 50.00），
 * 所以这里判一下量级，大于 1 视为已经是百分数。
 */
export function commissionPercent(rate: number): string {
  if (!Number.isFinite(rate)) return "-"
  const pct = rate > 1 ? rate : rate * 100
  return `${Math.round(pct)}%`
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
