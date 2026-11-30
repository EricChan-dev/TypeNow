/**
 * 定价的唯一事实源（纯函数，无数据库依赖）。
 *
 * ── 定价模型（2026-11-02 起）────────────────────────────────────────────────
 *
 * 订阅三档（月/季/年）**首购与续费同价**：29 / 79 / 199 元，两者都落在
 * firstAmount = standardAmount 上 —— planAmount() 不需要任何特判，
 * 实扣金额自动与展示一致（「全站显示与实际扣款一致」的不变量保住了）。
 *
 * 卡面上的「原价」由 `listAmount` 承担，它只是**展示锚点**（划线价），
 * 不对应任何真实收费：月 39 / 季 99 / 年 299，合伙人版 999。
 * 这构成《明码标价和禁止价格欺诈规定》第十九条的「虚构原价」风险 ——
 * 是用户在知悉该风险后的明确决策（2026-10-21 首次，2026-11-02 再次确认
 * 「就按划线价保留」），决策归属用户，留痕于此。
 *
 * 当前状态与历史（读代码前先看这三行，避免被下面的注释绕晕）：
 *
 *   · **2026-11-02（现在）**：订阅三档挂回 listAmount 39/99/299，合伙人划线
 *     999、实收 699。实收价一律不变 —— 续费仍是 29/79/199。
 *   · 2026-11 上一版：删掉订阅三档 listAmount。理由是首购续费同价时挂「原价 39」
 *     会让人以为续费要按 39 收，且 39/109/299 从未真实成交过。**该结论仍然成立**，
 *     这次只是产品选择覆盖了它。
 *   · 2026-10-21：划线价从 `standardAmount` 拆到 `listAmount`，让"原价"不再
 *     参与真实收费。
 *
 * 恢复后两个问题同时回来了：
 *   1. 卡片写「原价 ¥39 · 续费同价 ¥29」，续费实际还是 29，与划线价矛盾；
 *   2. 39 / 99 / 299 / 999 四个划线价都**没有真实成交记录**。
 *
 * 合规出路只有一条（本次**未采纳**，用户明确不接受续费涨价）：把
 * `standardAmount` 提到划线价、让老用户续费真按原价付，那时划线价才是真原价。
 * 当前 `standardAmount` 与 `firstAmount` 同值，所以划线价纯属展示锚点。
 * 若要合规收紧：删掉四个 `listAmount` 即可 —— `planPriceNote`、对比表与
 * 「立省」文案会自动不再提「原价」，不需要改其他文件。
 * 真实会支付的价格，维持「原价＝真实成交价」的合规口径。
 *
 * ── 档位 key 与历史包袱 ──────────────────────────────────────────────────────
 *
 * 终身档的 key 仍是 `partner`（数据库 enum、`users.is_partner` 都沿用这个名字），
 * 语义在 2026-10-10 又**回到**「终身权益 + 推广资格」：为了对齐现行版本的
 * 合伙人版，把 2026-09-29 的解绑改了回来。
 *
 * ⚠️ 这次回退**未经律师复核**，命中《禁止传销条例》第七条(二)，理由见下方
 * PLANS 的说明块与 docs/membership-alignment-risk-2026-10.md。
 *
 * 保留旧 key 是刻意的取舍：一次横跨 DB enum + 列名 + 约 10 处 UI 引用的纯重命名，
 * 会让同一轮改动多出一个高风险、零用户价值的机械变更。
 * 见 docs/implementation-plan-2026-09.md §6。
 *
 * 本模块**不得引入 db / drizzle**：价格页是客户端组件。
 */

/** 能购买的会员档位。`partner` 是历史 key，语义＝合伙人版（终身 + 推广）。 */
export type PlanKey = "monthly" | "quarterly" | "yearly" | "partner"

export interface PlanSpec {
  key: PlanKey
  /** 用户可见的档位名 */
  label: string
  /**
   * 标准价（分）。
   *
   * 订阅三档：**与 firstAmount 同值**（首购续费同价，见文件头）—— 划线原价
   * 不放在这里，改由下面的 `listAmount` 单独承担，避免"老用户续费被要原价"。
   * 合伙人版：与 firstAmount 同值（¥699），¥1999 是划线锚点，见 `listAmount` 的说明。
   */
  standardAmount: number
  /** 现价（分）。订阅档＝standardAmount；终身档＝新用户首期价。 */
  firstAmount: number
  /**
   * 划线展示用的「原价」锚点（分），可选。
   *
   * ⚠️ 2026-11-02 起订阅三档重新设置（39 / 99 / 299）。它**不对应任何真实收费**
   * （首购与续费都收 firstAmount），只是卡面上的划线价 —— 虚构原价风险与
   * 决策记录见文件头。删掉本字段，全站划线价与「立省」会自动消失。
   */
  listAmount?: number
  /** 有效期（自然月数），仅用于展示与单位后缀。终身档为 null。 */
  months: number | null
  /**
   * 开通时实际加的天数。
   *
   * 为什么不直接用 `months * 30`：年卡必须仍是 **365** 天（一个自然年），
   * 而 12 × 30 = 360 —— 无脑换算会把年卡悄悄缩短 5 天，这是用户可感知的权益损失。
   * 所以两个字段各自显式声明，由本文件作为唯一来源。
   */
  durationDays: number | null
  /** 是否终身 */
  lifetime: boolean
  /** 一句话卖点 */
  tagline: string
}

/**
 * 终身档的有效天数。
 *
 * 实现上是 `subscriptions.expires_at` 的一个远期值（≈2099 年），而不是 NULL ——
 * 订阅表里的 `expires_at` 是 NOT NULL，且多处按 `expires_at > NOW()` 判断有效性，
 * 用 NULL 表达"永久"会把这些判断全部改成特例。
 */
export const LIFETIME_DURATION_DAYS = 365 * 99

/**
 * 四档定价。订阅三档**首购与续费同价** ＝ 29 / 79 / 199 元，划线原价
 * 39 / 99 / 299 元（2026-11-02 重新挂回，不对应真实收费，见文件头）。
 * 合伙人版现价 **699** 元、划线原价 **1999** 元。
 *
 * ⚠️ **2026-10-10 变更（未经律师复核，决策方已书面承担风险）**
 *
 * 终身档对齐现行版本：现价 ¥699、划线原价 ¥1999（历史值 499/699 → 699/999 → 699/1999）。
 * 这两项改动各自命中一条既有的合规/价格结论，**均未经过外部法律复核**：
 *
 *  1. 划线原价 ¥1999（以及订阅三档的 39 / 99 / 299）**没有真实成交记录**。
 *     本文件头把「原价」定义为真实会收取的价格，而当前 standardAmount
 *     与 firstAmount 同值，划线价纯属展示锚点 —— 构成《明码标价和禁止价格欺诈
 * 规定》第十九条的「虚构原价」风险。
 *  2. 付费档重新附赠推广佣金资格，命中《禁止传销条例》第七条(二)「变相入门费」。
 *     详见 lib/membership-benefits.ts 与 docs/distribution-compliance.md §五 红线 1。
 *
 * 风险评估见 docs/membership-alignment-risk-2026-10.md。
 * **若后续获得律师意见或补建真实成交记录，应回来更新本节。**
 */
export const PLANS: readonly PlanSpec[] = [
  {
    key: "monthly",
    label: "月度会员",
    standardAmount: 2900,
    firstAmount: 2900,
    listAmount: 3900,
    months: 1,
    durationDays: 30,
    lifetime: false,
    tagline: "先试一个月",
  },
  {
    key: "quarterly",
    label: "季度会员",
    standardAmount: 7900,
    firstAmount: 7900,
    listAmount: 9900,
    months: 3,
    durationDays: 90,
    lifetime: false,
    tagline: "短期最划算",
  },
  {
    key: "yearly",
    label: "年度会员",
    standardAmount: 19900,
    firstAmount: 19900,
    listAmount: 29900,
    months: 12,
    durationDays: 365,
    lifetime: false,
    tagline: "折合每天不到 6 毛",
  },
  {
    key: "partner",
    label: "合伙人版",
    // 与 firstAmount 同值：终身档任何情况下都按现价收。¥1999 只在 listAmount 里
    // 当划线锚点 —— 2026-11 出过「老用户升级被报 ¥1999」的事故，根因不是这个数字，
    // 而是当时把升级抵扣算在了 listAmount 上。改锚点不影响实收：收费只认
    // firstAmount（见 __tests__/pricing-charge-whitelist.test.ts）。
    standardAmount: 69900,
    firstAmount: 69900,
    listAmount: 199900,
    months: null,
    durationDays: null,
    lifetime: true,
    tagline: "终身有效 + 推广分佣",
  },
]

/**
 * 合伙人版推广期席位（2026-11-07 用户决策）。
 *
 * 取消「前 50 名 ¥499」促销：**一律 ¥699**（划线 ¥1999）。改为「推广期 +
 * 限量 500 席」的稀缺展示：已售 = 378 打底 + 本文件上线后新增的合伙人。
 *
 * 为什么用 baseline 而不是直接数 `is_partner = 1`：存量合伙人早就存在，
 * 直接数会让对外口径从 379 起跳、和「现在只剩 122 席」对不上。只有
 * `partner_agreed_at >= baseline` 的才算「上线后的新增」。
 *
 * 2026-11：用户把打底数从 387 下调为 **378**（对外只剩 122 席）。打底数是
 * 运营口径，不是数据库里的真实成交数 —— 改它等于改对外承诺，改前必须确认
 * 线下已售确实到了这个量级，否则就是虚假宣传。
 *
 * 满 500 后按用户决策要**涨价**（具体涨幅待定），在定价改好之前这里只做
 * 展示层收敛：剩余席位归零后不再显示「还剩 N 席」，**不拦单**。
 */
export const PARTNER_SEATS = {
  /** 推广期席位上限 */
  total: 500,
  /** 对外口径的基线（上线时已售）—— 2026-11 用户定为 378，即剩 122 席 */
  base: 378,
  /** 只有这个时间之后开通的合伙人才计入增量 */
  baseline: "2026-11-07T00:00:00+08:00",
} as const

/** 已售席位 = 基线 + 上线后新增（封顶 total）。 */
export function partnerSeatsSold(newPartners: number): number {
  const n = Number.isFinite(newPartners) ? Math.max(0, Math.floor(newPartners)) : 0
  return Math.min(PARTNER_SEATS.total, PARTNER_SEATS.base + n)
}

/** 剩余席位（售罄返回 0）。 */
export function partnerSeatsRemaining(newPartners: number): number {
  return Math.max(0, PARTNER_SEATS.total - partnerSeatsSold(newPartners))
}

/**
 * 由「已售总数」反算剩余席位。
 *
 * 为什么需要这个：`partnerSeatsRemaining()` 收的是**上线后新增**人数，而页面
 * 从 `getPartnerSeatsSold()` 拿到的是**已售总数**（基线 378 已经在里面）。
 * 两者混用会把基线算两遍 —— 会员中心真出过这个事故：378 当成新增传进去，
 * 378+378 越过 500，剩余被算成 0，页面显示「已售 500 席 · 剩余 0 席」。
 * 凡是从数据库/接口拿到的整数都走这个函数，别只看名字就套。
 */
export function partnerSeatsRemainingFromSold(sold: number): number {
  const n = Number.isFinite(sold) ? Math.max(0, Math.floor(sold)) : PARTNER_SEATS.base
  return Math.max(0, PARTNER_SEATS.total - Math.min(PARTNER_SEATS.total, n))
}

/**
 * 服务端**唯一**的期望金额。
 *
 * 为什么必须单独抽出来：`create-order` 原来只有「金额必须落在该档位的合法
 * 价格集合里」这一道**静态**闸。静态集合只能证明「这是个曾经合法的价格」，
 * 证明不了「这一单该收多少」——价格表里只要同时存在首购价、划线价、历史促销价，
 * 它就会放行任何一个。
 *
 * 所以下单路由比对的是本函数算出的单一期望值，`allowedAmountsForPlan`
 * 退居兜底（防这个函数自己算错）。
 */
export function expectedChargeFen(
  key: string,
  opts: { isFirstPurchase: boolean },
): number | null {
  const plan = findPlan(key)
  if (!plan) return null
  return planAmount(key, opts.isFirstPurchase)
}

/**
 * 开通某档会员要加的天数。
 *
 * 这是**唯一**的时长来源：`lib/subscription` 的 activateSubscription 用它算
 * `expires_at`。此前这个映射写在 subscription.ts 里、价格写在 wechat-pay.ts 里，
 * 加一档就要改两处，很容易漏。
 *
 * 未知档位返回 0（调用方应在此之前就拒绝），终身档返回远期值。
 */
export function planDurationDays(key: string): number {
  const plan = findPlan(key)
  if (!plan) return 0
  if (plan.lifetime) return LIFETIME_DURATION_DAYS
  return plan.durationDays ?? 0
}

/** 历史命名：数据库 enum 与旧代码把终身档叫 `partner`。 */
export const LIFETIME_PLAN_KEY: PlanKey = "partner"

/**
 * 会员档位 + 两种**非付费态**：`trial`（体验会员）与 `free`（免费用户）。
 *
 * 这个类型此前在 5 个文件里各声明了一份（membership 页、SettingsClient、
 * ExpiryWarningModal、ExpiryBanner、UserActions）。加季度档时必然漏改其中几个，
 * 而漏改的表现是"某个页面显示空白徽章"这种很难归因的问题 —— 所以收敛到这里。
 * 与 `subscriptions.plan` 的取值对齐（含 quarterly）。
 */
export type MemberTier = PlanKey | "trial" | "free"

/** 会员档位的中文名（含非付费态）。非付费态不在 PLANS 里，单独给。 */
export function memberTierLabel(tier: string): string {
  if (tier === "trial") return "体验会员"
  if (tier === "free") return "普通用户"
  return findPlan(tier)?.label ?? tier
}

/**
 * **商品名**（对外的完整叫法）。
 *
 * 为什么不能直接用 `label`：`label`（月度会员 / 年度会员）是**档位简称**，
 * 用在卡片标题、tab、下拉里是对的；但订单、收银台、支付凭证、客服对账需要的
 * 是完整商品名 —— 凭证上只写「月度会员」，客服对单时要多问一句"是哪个产品线"，
 * 用户也分不清自己买的是哪一档。
 *
 * 拼接而不是逐档写死：`月度会员` + `卡` → `月度会员卡`，加档时自动跟上
 * （同理，改档位名只改 PLANS 一处）。**卡字后缀、不前缀**：产品线名本身已以
 * 「卡」结尾，前置拼成「会员卡月度会员」既重复又不通顺。
 * 合伙人版是终身买断，不带这个后缀 —— 它是另一条产品线，硬套会变成
 * 「合伙人版卡」这种自相矛盾的名字。
 */
export function planProductName(key: string): string {
  const plan = findPlan(key)
  if (!plan) return "会员"
  return plan.lifetime ? plan.label : `${plan.label}卡`
}

/** 全部档位 key，供校验入参用。 */
export const PLAN_KEYS: readonly PlanKey[] = PLANS.map((p) => p.key)

export function isPlanKey(value: unknown): value is PlanKey {
  return typeof value === "string" && PLANS.some((p) => p.key === value)
}

export function findPlan(key: string): PlanSpec | null {
  return PLANS.find((p) => p.key === key) ?? null
}

/** 会员卡（订阅制）的三个档位 key，按 PLANS 顺序：月 / 季 / 年。 */
export const SUBSCRIPTION_TIER_KEYS: readonly PlanKey[] = PLANS.filter((p) => !p.lifetime).map(
  (p) => p.key,
)

/**
 * 用户当前是否处在**付费订阅档**（月 / 季 / 年）。
 *
 * 存在的理由：判断「这是不是当前方案」时**不能**用 `users.is_pro`。
 * 体验会员（trial）的 is_pro 同样是 1 —— 拿会员布尔值判断会把会员卡
 * 误标成「当前方案」，卡头挂上不可点的死标签，体验期用户根本升不了级
 * （2026-11 用户反馈的正是这个 bug）。免费、体验、合伙人一律返回 false。
 */
export function isOnPaidSubscription(memberTier: string): boolean {
  return (SUBSCRIPTION_TIER_KEYS as readonly string[]).includes(memberTier)
}

/**
 * 下单金额（分）。
 *
 * `isFirstPurchase` **必须由服务端**根据「该用户是否已有已支付订单」推导，
 * 绝不接受客户端传入 —— 那等于把定价权交给浏览器。
 *
 * 未知档位返回 null，由调用方拒绝，而不是回落到某个默认价。
 */
export function planAmount(key: string, isFirstPurchase: boolean): number | null {
  const plan = findPlan(key)
  if (!plan) return null
  /**
   * 终身档不参与「首购 / 非首购」定价。
   *
   * 它的划线锚点现在在 `listAmount`（¥1999），`standardAmount` 已与现价同值。
   * 如果按 `isFirstPurchase` 走通用分支去取 `standardAmount`/`listAmount`，
   * 已经买过会员的老用户升级时就会被要 ¥1999 —— 2026-11 线上真实
   * 发生了（用户看到「应付 ¥1970.01 / 抵扣 ¥28.99」）。
   *
   * 所以终身档一律按现价 `firstAmount`（¥699）收。
   */
  if (plan.lifetime) return plan.firstAmount
  return isFirstPurchase ? plan.firstAmount : plan.standardAmount
}

/**
 * 某档位**允许真实收费**的金额集合（分）。
 *
 * 为什么需要它：`planAmount()` 是纯计算，一旦定价口径被改错（历史上真发生过：
 * 终身档走了通用分支，老用户升级被报成 **¥1970.01**，线上库因此留下两条
 * amount=197001 的订单），计算出来的数字会**直接送去微信下单** —— 用户扫码
 * 就把钱付了，代码里没有任何一道闸。
 *
 * 所以下单前用它再校验一次：金额必须是该档位「首购价 / 标准价 / 现价」之一。
 * 不在集合里就拒绝下单并打日志，宁可少一笔成交，也不按错误价格收钱。
 *
 * 未知档位返回空数组（调用方据此拒绝）。
 */
export function allowedAmountsForPlan(key: string): number[] {
  const plan = findPlan(key)
  if (!plan) return []
  // 终身档：只有现价一个收费点（listAmount 只是划线锚点，不参与收费）。
  if (plan.lifetime) return [plan.firstAmount]
  // 订阅档：首购价与标准价都可能收到（老用户续费走 standardAmount）。
  return [...new Set([plan.firstAmount, plan.standardAmount])].filter((n) => n > 0)
}

/** 金额是否是该档位的合法收费点。见 allowedAmountsForPlan 的说明。 */
export function isAllowedChargeAmount(key: string, amountInCents: number): boolean {
  return allowedAmountsForPlan(key).includes(amountInCents)
}

/** 划线价与现价的差额（分），用于「立省 ¥X」文案。四个档位都取 listAmount（划线锚点）。 */
export function planDiscount(key: string): number {
  const plan = findPlan(key)
  if (!plan) return 0
  return (plan.listAmount ?? plan.standardAmount) - plan.firstAmount
}

/** 分 → 「¥29」。本项目定价全部是整元，非整元时保留两位小数。 */
export function formatYuan(amountInCents: number): string {
  const yuan = amountInCents / 100
  return `¥${Number.isInteger(yuan) ? yuan : yuan.toFixed(2)}`
}

/**
 * 档位的计价单位后缀：`/月` `/季` `/年`，终身档为 `终身`。
 *
 * 放在这里而不是各页面自己写：首页、价格页、结算弹窗都要用同一个后缀，
 * 否则「/月」和「每月」这种小差异会散开成三份。
 */
export function planPeriodSuffix(key: string): string {
  const plan = findPlan(key)
  if (!plan) return ""
  if (plan.lifetime) return "终身"
  if (plan.months === 1) return "/月"
  if (plan.months === 3) return "/季"
  return "/年"
}

/**
 * 卡片价格区的一句话说明。
 *
 * 订阅档（2026-11 起）：首购与续费同价，且**没有划线原价** —— 只有一句
 * 「续费同价 ¥29/月」。以前这里写「原价 ¥39 · 续费同价 ¥29」，等于同时
 * 告诉用户两件矛盾的事，还让人以为续费会回到 39。
 * 终身档没有续费这回事，措辞仍分档 —— 老用户价是真实成交价（见文件头）。
 */
export function planPriceNote(key: string): string {
  const plan = findPlan(key)
  if (!plan) return ""
  if (plan.lifetime) {
    /**
     * 终身档不再有"老用户价"：2026-11 起 `planAmount` 对终身档一律返回现价，
     * 任何人（含买过会员的老用户）都是 ¥699。以前这里写「老用户 ¥1999」，
     * 描述的是一个已经不存在的收费规则 —— 留着只会被下一个页面当真。
     */
    return "一次买断 · 终身有效"
  }
  const anchor = plan.listAmount ? `原价 ${formatYuan(plan.listAmount)} · ` : ""
  return `${anchor}续费同价 ${formatYuan(plan.firstAmount)}${planPeriodSuffix(key)}`
}

/** 首期优惠省下的金额文案，例如「省 ¥100」。 */
export function planSaveNote(key: string): string {
  return `省 ${formatYuan(planDiscount(key))}`
}
