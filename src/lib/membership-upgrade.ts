import { findPlan, PLANS } from "@/lib/pricing"

/**
 * 会员升级折算（proration）—— 纯函数，**不得引入 db / drizzle**。
 *
 * ── 为什么要折算 ──────────────────────────────────────────────────────────────
 *
 * 已经付过钱的用户再买一档时，旧订阅的剩余天数有两种截然不同的命运：
 *
 *   ① **月 / 季 / 年之间的升级**：新的时长从"当前到期日"往后顺延
 *      （`lib/subscription-dates` 的 `renewalBaseDate` = max(now, 旧到期日)），
 *      剩余 20 天一天不丢。这段时长的价值已经完整保留 —— 若再按剩余价值打折，
 *      同一段时长就被"既折成钱、又折成天数"各给了一次（双重给予），
 *      买得越勤赚得越多，等于给套利开了口子。**所以这类升级不折算。**
 *
 *   ② **升级到终身档（合伙人版）**：终身权益一旦生效，剩余天数就再没有意义 ——
 *      `activateSubscription` 刻意不把时长档叠到终身档上（那会造出
 *      "2125 年 + 30 天"这种日期，2026-10-22 线上真发生过）。这才是用户
 *      **实打实的损失**：刚买的月卡还剩 20 天，升合伙人后直接归零。
 *      **折算只对这种情况做。**
 *
 * ── 折算规则 ─────────────────────────────────────────────────────────────────
 *
 *   credit = 当前订阅的**实付金额** × 剩余时长 / 该订阅的总时长（向下取整到分）
 *
 * 用实付金额而不是档位标价：用户可能按首购价、活动价或 1 分钱测试价买到，
 * 按标价折算会凭空多给额度。**没有已支付订单的订阅（管理员赠送 / 体验会员）
 * 一律不折算** —— 见 `lib/subscription` 的 `getUpgradeBasis`。
 *
 * 上一条的副作用是"续费时提前买"的那条订阅略偏宽松：它的 `starts_at` 是下单
 * 当时的 now，`expires_at` 却是旧到期日 + 新时长，于是总时长含了结转的天数。
 * 偏差只有几元，且方向对用户有利，不值得为它把折算公式复杂化。
 *
 * 下限：抵扣后至少还要收 1 分（微信支付允许的最小金额）。小于 ¥1 的抵扣
 * 直接当作 0 —— 否则账单上会出现 ¥698.99 这种让人看不懂的价格。
 */

/**
 * 是否启用「升级抵扣」。
 *
 * 2026-11 产品决策：**关掉**。合伙人版直接按现价 ¥699 支付，不做剩余权益折算。
 *
 * 为什么保留折算实现而不是删掉：公式本身有完整单测、边界（不足 ¥1 忽略、
 * 至少留 1 分）都验证过，将来若要恢复只改这一个常量 + 两处调用点。
 * 关掉的原因是产品口径 —— 用户看到的应该是「699 元买合伙人版」，
 * 而不是「1999 元减掉 28.99 元」（后者既难解释，也容易被读成原价真的是 1999）。
 */
export const UPGRADE_CREDIT_ENABLED = false

/** 抵扣后必须保留的最小实收金额（分）。微信支付不接受 0 元订单。 */
export const MIN_CHARGE_FEN = 1

/** 低于这个金额的抵扣直接忽略（分）。¥1。 */
export const MIN_CREDIT_FEN = 100

/** 折算所需的"当前订阅"事实，由 `lib/subscription` 从库里读出后传入。 */
export interface UpgradeBasis {
  plan: string
  /** 这条订阅当初**实付**的金额（分）。0 表示查不到已支付订单，不折算。 */
  paidFen: number
  startsAt: Date | string
  expiresAt: Date | string
}

/** 一次下单的报价：原价、抵扣、实付。三者满足 payable = original - credit。 */
export interface PurchaseQuote {
  originalFen: number
  creditFen: number
  payableFen: number
}

/**
 * 档位高低：月 < 季 < 年 < 终身。
 *
 * 直接取 `PLANS` 的声明顺序（那张表就是按月/季/年/终身升序写的），
 * 加档时只改 `lib/pricing` 一处即可，这里不会漏改。未知档位返回 0（最低）。
 */
export function planRank(key: string): number {
  const i = PLANS.findIndex((p) => p.key === key)
  return i < 0 ? 0 : i + 1
}

function toMs(value: Date | string): number {
  const t = value instanceof Date ? value.getTime() : Date.parse(value)
  return Number.isFinite(t) ? t : NaN
}

/**
 * 一条订阅当前还剩多少钱（分）。
 *
 * 已过期、时间字段不可解析、实付为 0、时长非正 —— 一律返回 0，
 * 调用方不需要再各自判断这些边界。
 */
export function remainingValueFen(basis: UpgradeBasis, now: Date = new Date()): number {
  const start = toMs(basis.startsAt)
  const end = toMs(basis.expiresAt)
  const paid = Math.floor(basis.paidFen)
  if (!Number.isFinite(start) || !Number.isFinite(end)) return 0
  if (paid <= 0 || end <= start) return 0
  const total = end - start
  // 还没开始就买（正常流程不会出现）按"整段都还没用"算，且不超过总时长。
  const remaining = Math.min(Math.max(end - now.getTime(), 0), total)
  if (remaining <= 0) return 0
  return Math.floor((paid * remaining) / total)
}

/**
 * 一次购买的报价。
 *
 * `baseFen` 是**服务端**已经算好的该用户该档应付金额（含首购判定），
 * 这个函数只负责"该不该抵扣、抵扣多少"，不参与定价。
 *
 * 抵扣条件（全部满足才折）：
 *   · 目标档是**终身档**（`spec.lifetime`）；
 *   · 目标档比当前订阅档**高**（`planRank` 严格大于）；
 *   · 当前订阅有实付金额且还没到期。
 */
export function quotePurchase(params: {
  targetPlan: string
  baseFen: number
  current?: UpgradeBasis | null
  now?: Date
}): PurchaseQuote {
  const originalFen = Math.max(0, Math.floor(params.baseFen))
  const target = findPlan(params.targetPlan)
  const current = params.current

  let creditFen = 0
  if (target?.lifetime && current && originalFen > MIN_CHARGE_FEN) {
    if (planRank(params.targetPlan) > planRank(current.plan)) {
      const raw = remainingValueFen(current, params.now)
      // 抵扣不能把实收压到 0；留 1 分给微信支付。
      const capped = Math.min(raw, originalFen - MIN_CHARGE_FEN)
      creditFen = capped >= MIN_CREDIT_FEN ? capped : 0
    }
  }

  return { originalFen, creditFen, payableFen: originalFen - creditFen }
}
