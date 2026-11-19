/**
 * 经营看板的口径与展示标签（纯模块）。
 *
 * 为什么口径要单独成一个模块：`净收入`、`佣金`、`平台收入` 这三个数字一旦
 * 各页面各写一份公式，迟早会漂移 —— 而这种漂移不会报错，只会让老板对账时
 * 发现"看板和支付订单列表加不起来"。所以口径只在这里定义一次：
 *
 *   净收入   = 总收入 − 成功退款
 *   有效佣金 = 佣金计提 − 已扣回（clawed_back 是退款撤销的佣金，不是支出）
 *   平台收入 = 净收入 − 有效佣金
 *
 * ── 归属期（报表最容易出错的地方）──────────────────────────────────────────
 *
 *   · 总收入按 `payment_orders.paid_at`（钱什么时候到账），不是创建时间；
 *   · 退款按 `payment_refunds.created_at`（退款动作发生的时间），
 *     所以"上月订单这月退款"会把退款记在本月 —— 这是现金流视角的正确做法；
 *   · 佣金按 `partner_commissions.created_at`（佣金何时产生）；
 *   · 提现按 `withdrawal_requests.completed_at`（出款完成的时间）。
 *
 * 副作用：一笔订单在 A 期付款、B 期退款，A 期的平台收入不会回改（佣金行
 * 被扣回后会把 A 期的佣金支出减掉）。逐期相加仍然等于全期合计，这是
 * 可审计的最小代价 —— 不要为了"回改历史"把口径改成状态快照。
 *
 * 本模块无服务端依赖，API 路由与页面组件共用；vitest 直接测（node 环境）。
 */

import type { StatsRange } from "@/lib/admin-range"
import { memberTierLabel } from "@/lib/pricing"

/** 佣金账本 status 枚举 → 中文。与 schema 的 partner_commissions.status 一一对应。 */
export const COMMISSION_STATUS_LABELS: Record<string, string> = {
  // 2026-11 取消冷静期后不再产生新行；标签保留「历史」是为了让旧报表可读。
  cooling: "待生效（历史）",
  available: "可提现",
  withdrawn: "已提现",
  redeemed: "已兑换会员",
  clawed_back: "已扣回",
}

/** 展示顺序：钱还没付出去的在前，已撤销的垫底。 */
export const COMMISSION_STATUS_ORDER = [
  "cooling",
  "available",
  "withdrawn",
  "redeemed",
  "clawed_back",
] as const

export function commissionStatusLabel(status: string): string {
  return COMMISSION_STATUS_LABELS[status] ?? status
}

/** 定价档位 key 的展示顺序（与 lib/pricing 的 PLANS 一致）。 */
export const FINANCE_PLAN_KEYS = ["monthly", "quarterly", "yearly", "partner"] as const

export interface FinancePlanBucket {
  plan: string
  label: string
  count: number
  fen: number
}

export interface FinanceStatusBucket {
  status: string
  label: string
  count: number
  fen: number
  /** 其中首购佣金（已扣回的行也照拆，方便核对退款） */
  firstFen: number
  renewalFen: number
}

/**
 * 分渠道的一行：收入按收款渠道、提现按出款渠道共用这个形状。
 *
 * 为什么合用一个类型而不是各写一个：两个渠道（微信 / 支付宝）在两张表里
 * 是同样的两个键，页面上的渲染也一模一样（渠道名 + 笔数 + 金额）。
 * 分成两个类型只会多两份等价的渲染代码。
 */
export interface FinanceProviderBucket {
  /** wechat / alipay（与库里的 provider 同值，见 lib/payout-channel） */
  provider: string
  label: string
  count: number
  fen: number
}

export interface FinanceDayPoint {
  date: string
  grossFen: number
  refundFen: number
  commissionFen: number
  /** 当日平台收入 = 总收入 − 退款 − 佣金（退款日可能为负，属正常） */
  platformFen: number
}

export interface FinanceResponse {
  range: StatsRange
  rangeLabel: string
  income: {
    grossFen: number
    paidOrders: number
    /** 窗口内下过单的独立用户数 */
    payingUsers: number
    refundFen: number
    refundCount: number
    netFen: number
    /** 退款率 0..1（订单数太小时噪声很大，仅供参考） */
    refundRate: number
    /** 客单价（分）；无订单时为 0 */
    avgOrderFen: number
    /** 收入按方案拆分（四个档位恒定出现，0 也占一行） */
    byPlan: FinancePlanBucket[]
    /**
     * 收入按收款渠道拆分（微信 / 支付宝恒定出现）。
     * 只统计窗口内**已支付**订单，与 grossFen 同口径，两者相加必须相等。
     */
    byProvider: FinanceProviderBucket[]
  }
  commission: {
    /** 计提：窗口内产生的佣金，**不含**已扣回 */
    accruedFen: number
    /** 其中已扣回（退款撤销） */
    clawedBackFen: number
    firstFen: number
    renewalFen: number
    byStatus: FinanceStatusBucket[]
  }
  platform: {
    incomeFen: number
    /** 平台收入占净收入的比例 0..1 */
    margin: number
  }
  withdrawals: {
    requestCount: number
    requestFen: number
    completedCount: number
    completedFen: number
    /** 此刻待处理（存量，不随 range 变化） */
    pendingCount: number
    pendingFen: number
    /** 失败但还没人工处置（存量） */
    failedUnhandledCount: number
    /**
     * 提现按出款渠道拆分：count/fen 是窗口内**申请**口径（与 requestCount 同源），
     * 另有 completedCount/completedFen 是窗口内**完成**口径。
     * 两个渠道的转账后台不同，混在一起看不出「支付宝还压着多少钱」。
     */
    byProvider: Array<FinanceProviderBucket & { completedCount: number; completedFen: number }>
  }
  redeems: {
    /** 窗口内佣金兑换会员的笔数 */
    count: number
    /** 消耗的佣金（分） */
    fen: number
    /** 兑换出的会员天数 */
    days: number
  }
  subscriptions: {
    newCount: number
    newByPlan: FinancePlanBucket[]
    /** 此刻生效中（存量） */
    activeCount: number
    activeByPlan: FinancePlanBucket[]
  }
  /** 推广端负债（存量，不随 range 变化） */
  balances: {
    availableFen: number
    coolingFen: number
    /** 历史累计已出款（分），不限时间 */
    withdrawnAllFen: number
    /** 未抵扣的退款回扣欠款（分） */
    unpaidDebtFen: number
  }
  daily: FinanceDayPoint[]
}

/** 净收入 = 总收入 − 成功退款。 */
export function netRevenueFen(grossFen: number, refundFen: number): number {
  return grossFen - refundFen
}

/** 平台收入 = 净收入 − 有效佣金（调用方传入的佣金必须已扣掉 clawed_back）。 */
export function platformIncomeFen(netFen: number, commissionFen: number): number {
  return netFen - commissionFen
}

/** 占比 0..1，分母为 0 时返回 0（不是 NaN —— NaN 会被 toFixed 渲染成 "NaN%"）。 */
export function ratio(part: number, whole: number): number {
  if (!Number.isFinite(part) || !Number.isFinite(whole) || whole === 0) return 0
  return part / whole
}

/**
 * 客单价（分），无订单时 0。
 *
 * 取整到分：金额最小单位就是分，留着 3333.333… 这种残值只会在后续
 * 再加总时引入浮点尾差（界面上看不出来，但对账时对不上）。
 */
export function avgOrderFen(grossFen: number, orders: number): number {
  if (!Number.isFinite(orders) || orders <= 0) return 0
  if (!Number.isFinite(grossFen)) return 0
  return Math.round(grossFen / orders)
}

/** 分 → "12,345.67"（不带 ¥，交给 Statistic 的 prefix 渲染）。 */
export function formatFenAmount(fen: number): string {
  const value = Number.isFinite(fen) ? fen / 100 : 0
  return value.toLocaleString("zh-CN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
}

export interface CommissionRow {
  status: string
  commissionType: string
  fen: number
  n: number
}

/**
 * 把 `GROUP BY status, commission_type` 的行归约成看板要的形状。
 *
 * 关键一条：`clawed_back` 不计入 accruedFen。退款把佣金撤销了，那笔钱
 * 平台并没有付出去 —— 把它算进佣金支出会让平台收入凭空少一截。
 */
export function reduceCommissionRows(rows: readonly CommissionRow[]): {
  accruedFen: number
  clawedBackFen: number
  firstFen: number
  renewalFen: number
  byStatus: FinanceStatusBucket[]
} {
  const buckets = new Map<string, FinanceStatusBucket>()
  for (const key of COMMISSION_STATUS_ORDER) {
    buckets.set(key, {
      status: key,
      label: commissionStatusLabel(key),
      count: 0,
      fen: 0,
      firstFen: 0,
      renewalFen: 0,
    })
  }

  let accruedFen = 0
  let clawedBackFen = 0
  let firstFen = 0
  let renewalFen = 0

  for (const row of rows) {
    const fen = Number(row.fen ?? 0)
    const count = Number(row.n ?? 0)
    const bucket =
      buckets.get(row.status) ??
      (() => {
        const created: FinanceStatusBucket = {
          status: row.status,
          label: commissionStatusLabel(row.status),
          count: 0,
          fen: 0,
          firstFen: 0,
          renewalFen: 0,
        }
        buckets.set(row.status, created)
        return created
      })()

    bucket.fen += fen
    bucket.count += count
    if (row.commissionType === "first") bucket.firstFen += fen
    else if (row.commissionType === "renewal") bucket.renewalFen += fen

    if (row.status === "clawed_back") {
      clawedBackFen += fen
    } else {
      accruedFen += fen
      if (row.commissionType === "first") firstFen += fen
      else if (row.commissionType === "renewal") renewalFen += fen
    }
  }

  const byStatus = [...buckets.values()].filter((b) => b.count > 0 || b.fen !== 0)
  return { accruedFen, clawedBackFen, firstFen, renewalFen, byStatus }
}

/**
 * 档位分组：**四个档位恒定出现**（0 也占一行）。
 *
 * 只列出有数据的档位会让表格行数随数据跳变，几张表并排时很难对齐阅读；
 * 固定四行还能一眼看出"季度档这个月一单都没有"。
 */
export function planBuckets(
  rows: ReadonlyArray<{ plan: string; count: number; fen?: number }>,
): FinancePlanBucket[] {
  const map = new Map<string, FinancePlanBucket>()
  for (const key of FINANCE_PLAN_KEYS) {
    map.set(key, { plan: key, label: memberTierLabel(key), count: 0, fen: 0 })
  }
  for (const row of rows) {
    const hit =
      map.get(row.plan) ??
      (() => {
        const created: FinancePlanBucket = {
          plan: row.plan,
          label: memberTierLabel(row.plan),
          count: 0,
          fen: 0,
        }
        map.set(row.plan, created)
        return created
      })()
    hit.count += Number(row.count ?? 0)
    hit.fen += Number(row.fen ?? 0)
  }
  // 金额优先降序；纯计数场景（订阅）金额都是 0，自然按笔数降序
  return [...map.values()].sort((a, b) => b.fen - a.fen || b.count - a.count)
}

export interface DailyFenRow {
  date: string | null
  fen: number
}

/**
 * 把四条日聚合曲线按日期并集合并成一张表。
 *
 * 必须补齐：`DATE()` 分组只会返回**有数据**的日期，直接透传会让没收入的
 * 那天在图上被跳过（相邻两天挤在一起，趋势被读错）。日期是 YYYY-MM-DD，
 * 字符串序即时间序，所以按字典序排序即可，不需要 Date 解析时区纠偏。
 */
export function buildFinanceDaily(input: {
  gross: readonly DailyFenRow[]
  refunds: readonly DailyFenRow[]
  commissions: readonly DailyFenRow[]
}): FinanceDayPoint[] {
  const byDate = new Map<string, FinanceDayPoint>()
  const ensure = (date: string): FinanceDayPoint => {
    let point = byDate.get(date)
    if (!point) {
      point = { date, grossFen: 0, refundFen: 0, commissionFen: 0, platformFen: 0 }
      byDate.set(date, point)
    }
    return point
  }

  for (const row of input.gross) {
    if (row.date) ensure(row.date).grossFen += Number(row.fen ?? 0)
  }
  for (const row of input.refunds) {
    if (row.date) ensure(row.date).refundFen += Number(row.fen ?? 0)
  }
  for (const row of input.commissions) {
    if (row.date) ensure(row.date).commissionFen += Number(row.fen ?? 0)
  }

  return [...byDate.values()]
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
    .map((point) => ({
      ...point,
      platformFen: platformIncomeFen(netRevenueFen(point.grossFen, point.refundFen), point.commissionFen),
    }))
}
