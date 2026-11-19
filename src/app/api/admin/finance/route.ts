/**
 * 经营看板聚合接口：收入 / 退款 / 佣金 / 提现 / 兑换 / 订阅。
 *
 * 口径全部在 `lib/finance.ts`（纯模块，有单测）。这里只做「取数 + 归约」，
 * 不在路由里写公式 —— 页面、接口、测试共用同一份口径，才不会出现
 * "看板上的净值与订单列表加起来对不上"这种没人能复现的账目问题。
 *
 * ── 两个维度，前端必须分开显示 ────────────────────────────────────────────
 *
 *   · **流量**（随 range 变化）：收入、退款、佣金计提、提现申请/完成、
 *     新开订阅、佣金兑换。各自按自己的业务时间列过滤（见 lib/finance.ts 注释）。
 *   · **存量**（不随 range 变化）：待处理提现、可提现/待生效佣金余额、
 *     未抵扣欠款、生效中订阅。这些是"此刻还欠着/还握着多少"，
 *     加时间筛选只会让人误读成"这段时间内欠的"。
 *
 * 无 range 参数 = 不做时间过滤（与 ai-cost 同约定；看板页总会带上 range）。
 * 日趋势在无窗口时回落到最近 90 天，避免全表扫出几万行日期。
 */

import { NextResponse } from "next/server"
import { and, eq, gte, inArray, isNull, lte, sql } from "drizzle-orm"
import { db } from "@/lib/db"
import {
  partnerCommissions,
  partnerDebts,
  partnerRedeems,
  paymentOrders,
  paymentRefunds,
  subscriptions,
  withdrawalRequests,
} from "@/lib/db/schema"
import { requireAdmin } from "@/lib/admin-auth"
import { parseRangeQuery, resolveRange } from "@/lib/admin-range"
import { activeSubscriptionSql } from "@/lib/subscription"
import { providerLabel, PROVIDER_PROVIDERS } from "@/lib/payout-channel"
import {
  avgOrderFen,
  buildFinanceDaily,
  netRevenueFen,
  platformIncomeFen,
  planBuckets,
  ratio,
  reduceCommissionRows,
  type FinanceResponse,
} from "@/lib/finance"

export async function GET(request: Request) {
  const auth = await requireAdmin()
  if (auth instanceof NextResponse) return auth
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const rangeQuery = parseRangeQuery(new URL(request.url).searchParams)
  const range = rangeQuery ? resolveRange(rangeQuery) : null
  const from = range?.start ?? null
  const to = range?.end ?? null

  // mysql2 的 COUNT/SUM 走 BIGINT/DECIMAL 会回字符串：一律 Number() 收口（与 dashboard 同约定）
  const n = (v: unknown) => Number(v ?? 0)

  // 各表自己的业务时间列 —— 报表的归属期靠它，不能统一成 created_at
  const paidAtWindow = and(
    eq(paymentOrders.status, "paid"),
    from ? gte(paymentOrders.paidAt, from) : undefined,
    to ? lte(paymentOrders.paidAt, to) : undefined,
  )
  const refundWindow = and(
    eq(paymentRefunds.status, "success"),
    from ? gte(paymentRefunds.createdAt, from) : undefined,
    to ? lte(paymentRefunds.createdAt, to) : undefined,
  )
  const commissionWindow = and(
    from ? gte(partnerCommissions.createdAt, from) : undefined,
    to ? lte(partnerCommissions.createdAt, to) : undefined,
  )
  const requestWindow = and(
    from ? gte(withdrawalRequests.createdAt, from) : undefined,
    to ? lte(withdrawalRequests.createdAt, to) : undefined,
  )
  const completedWindow = and(
    eq(withdrawalRequests.status, "completed"),
    from ? gte(withdrawalRequests.completedAt, from) : undefined,
    to ? lte(withdrawalRequests.completedAt, to) : undefined,
  )
  const redeemWindow = and(
    from ? gte(partnerRedeems.createdAt, from) : undefined,
    to ? lte(partnerRedeems.createdAt, to) : undefined,
  )
  const newSubWindow = and(
    from ? gte(subscriptions.createdAt, from) : undefined,
    to ? lte(subscriptions.createdAt, to) : undefined,
  )

  // 日趋势：预设窗口是"到现在"，range=all 时兜底最近 90 天（否则日期行数无界）
  const trendFrom = from ?? new Date(Date.now() - 90 * 86400_000)
  const trendTo = to
  const dayExpr = (col: unknown) => sql<string>`DATE(${col})`

  const [
    grossRow,
    planRows,
    refundRow,
    commissionRows,
    requestRow,
    completedRow,
    pendingRow,
    failedRow,
    redeemRow,
    newSubRows,
    activeSubRows,
    availableRow,
    coolingRow,
    withdrawnAllRow,
    debtRow,
    dailyGross,
    dailyRefund,
    dailyCommission,
    incomeByProviderRows,
    withdrawRequestByProviderRows,
    withdrawCompletedByProviderRows,
    // ⚠️ 位置解构：顺序必须与上面 Promise.all 的数组逐一对齐，
    // 中间插一条查询而变量名写在末尾，会让后面所有值整体错位一格
  ] = await Promise.all([
    // ── 流量：收入 ──
    db
      .select({
        orders: sql<number>`COUNT(*)`,
        grossFen: sql<number>`COALESCE(SUM(${paymentOrders.amount}), 0)`,
        payingUsers: sql<number>`COUNT(DISTINCT ${paymentOrders.userId})`,
      })
      .from(paymentOrders)
      .where(paidAtWindow),

    // ── 流量：收入按方案拆分（钻「哪个档位在赚钱」） ──
    db
      .select({
        plan: paymentOrders.plan,
        count: sql<number>`COUNT(*)`,
        fen: sql<number>`COALESCE(SUM(${paymentOrders.amount}), 0)`,
      })
      .from(paymentOrders)
      .where(paidAtWindow)
      .groupBy(paymentOrders.plan),

    // ── 流量：退款（成功才扣，processing/failed 不动钱） ──
    db
      .select({
        count: sql<number>`COUNT(*)`,
        fen: sql<number>`COALESCE(SUM(${paymentRefunds.amount}), 0)`,
      })
      .from(paymentRefunds)
      .where(refundWindow),

    // ── 流量：佣金（按 status × type 双维分组，归约在 lib/finance） ──
    db
      .select({
        status: partnerCommissions.status,
        commissionType: partnerCommissions.commissionType,
        fen: sql<number>`COALESCE(SUM(${partnerCommissions.commissionAmount}), 0)`,
        n: sql<number>`COUNT(*)`,
      })
      .from(partnerCommissions)
      .where(commissionWindow)
      .groupBy(partnerCommissions.status, partnerCommissions.commissionType),

    // ── 流量：提现申请（按申请时间） ──
    db
      .select({
        count: sql<number>`COUNT(*)`,
        fen: sql<number>`COALESCE(SUM(${withdrawalRequests.amount}), 0)`,
      })
      .from(withdrawalRequests)
      .where(requestWindow),

    // ── 流量：提现完成（按 completed_at，才是真正的出款时点） ──
    db
      .select({
        count: sql<number>`COUNT(*)`,
        fen: sql<number>`COALESCE(SUM(${withdrawalRequests.amount}), 0)`,
      })
      .from(withdrawalRequests)
      .where(completedWindow),

    // ── 存量：待处理提现（pending + processing，此刻还欠着） ──
    db
      .select({
        count: sql<number>`COUNT(*)`,
        fen: sql<number>`COALESCE(SUM(${withdrawalRequests.amount}), 0)`,
      })
      .from(withdrawalRequests)
      .where(inArray(withdrawalRequests.status, ["pending", "processing"])),

    // ── 存量：转账失败但还没人工处置（必须有人去微信商户平台核对） ──
    db
      .select({ count: sql<number>`COUNT(*)` })
      .from(withdrawalRequests)
      .where(and(eq(withdrawalRequests.status, "failed"), isNull(withdrawalRequests.handledAt))),

    // ── 流量：佣金兑换会员（不发钱，但消耗佣金余额） ──
    db
      .select({
        count: sql<number>`COUNT(*)`,
        fen: sql<number>`COALESCE(SUM(${partnerRedeems.amountFen}), 0)`,
        days: sql<number>`COALESCE(SUM(${partnerRedeems.days}), 0)`,
      })
      .from(partnerRedeems)
      .where(redeemWindow),

    // ── 流量：新开订阅（按创建时间） ──
    db
      .select({
        plan: subscriptions.plan,
        count: sql<number>`COUNT(*)`,
      })
      .from(subscriptions)
      .where(newSubWindow)
      .groupBy(subscriptions.plan),

    // ── 存量：生效中订阅（"此刻仍生效"的唯一口径，见 lib/subscription） ──
    db
      .select({
        plan: subscriptions.plan,
        count: sql<number>`COUNT(*)`,
      })
      .from(subscriptions)
      .where(activeSubscriptionSql())
      .groupBy(subscriptions.plan),

    // ── 存量：可提现佣金余额（推广员能立刻提走的钱） ──
    db
      .select({ fen: sql<number>`COALESCE(SUM(${partnerCommissions.commissionAmount}), 0)` })
      .from(partnerCommissions)
      .where(eq(partnerCommissions.status, "available")),

    // ── 存量：待生效佣金（2026-11 取消冷静期后不再产生，仅历史数据留在账上） ──
    db
      .select({ fen: sql<number>`COALESCE(SUM(${partnerCommissions.commissionAmount}), 0)` })
      .from(partnerCommissions)
      .where(eq(partnerCommissions.status, "cooling")),

    // ── 存量：历史累计已出款（不限时间，用于核对余额） ──
    db
      .select({ fen: sql<number>`COALESCE(SUM(${partnerCommissions.commissionAmount}), 0)` })
      .from(partnerCommissions)
      .where(eq(partnerCommissions.status, "withdrawn")),

    // ── 存量：未抵扣的退款回扣欠款 ──
    db
      .select({ fen: sql<number>`COALESCE(SUM(${partnerDebts.amount}), 0)` })
      .from(partnerDebts)
      .where(isNull(partnerDebts.settledAt)),

    // ── 日趋势：收入（白天到账，date 按 paid_at） ──
    db
      .select({
        date: dayExpr(paymentOrders.paidAt),
        fen: sql<number>`COALESCE(SUM(${paymentOrders.amount}), 0)`,
      })
      .from(paymentOrders)
      .where(
        and(
          eq(paymentOrders.status, "paid"),
          gte(paymentOrders.paidAt, trendFrom),
          trendTo ? lte(paymentOrders.paidAt, trendTo) : undefined,
        ),
      )
      .groupBy(dayExpr(paymentOrders.paidAt)),

    // ── 日趋势：退款 ──
    db
      .select({
        date: dayExpr(paymentRefunds.createdAt),
        fen: sql<number>`COALESCE(SUM(${paymentRefunds.amount}), 0)`,
      })
      .from(paymentRefunds)
      .where(
        and(
          eq(paymentRefunds.status, "success"),
          gte(paymentRefunds.createdAt, trendFrom),
          trendTo ? lte(paymentRefunds.createdAt, trendTo) : undefined,
        ),
      )
      .groupBy(dayExpr(paymentRefunds.createdAt)),

    // ── 日趋势：佣金计提（排除 clawed_back，与卡片同口径） ──
    db
      .select({
        date: dayExpr(partnerCommissions.createdAt),
        fen: sql<number>`COALESCE(SUM(${partnerCommissions.commissionAmount}), 0)`,
      })
      .from(partnerCommissions)
      .where(
        and(
          sql`${partnerCommissions.status} <> 'clawed_back'`,
          gte(partnerCommissions.createdAt, trendFrom),
          trendTo ? lte(partnerCommissions.createdAt, trendTo) : undefined,
        ),
      )
      .groupBy(dayExpr(partnerCommissions.createdAt)),

    // ── 分渠道：收款（微信 / 支付宝） ──
    // 与 grossFen 同窗口同口径（status=paid + paid_at），因此
    // 两个渠道相加必然等于「收入」卡片上的数 —— 这是这张拆分表能被信任的前提。
    db
      .select({
        provider: paymentOrders.provider,
        count: sql<number>`COUNT(*)`,
        fen: sql<number>`COALESCE(SUM(${paymentOrders.amount}), 0)`,
      })
      .from(paymentOrders)
      .where(paidAtWindow)
      .groupBy(paymentOrders.provider),

    // ── 分渠道：提现申请（窗口内提出来的） ──
    db
      .select({
        provider: withdrawalRequests.payoutProvider,
        count: sql<number>`COUNT(*)`,
        fen: sql<number>`COALESCE(SUM(${withdrawalRequests.amount}), 0)`,
      })
      .from(withdrawalRequests)
      .where(requestWindow)
      .groupBy(withdrawalRequests.payoutProvider),

    // ── 分渠道：提现完成（窗口内真的出款的） ──
    db
      .select({
        provider: withdrawalRequests.payoutProvider,
        count: sql<number>`COUNT(*)`,
        fen: sql<number>`COALESCE(SUM(${withdrawalRequests.amount}), 0)`,
      })
      .from(withdrawalRequests)
      .where(completedWindow)
      .groupBy(withdrawalRequests.payoutProvider),
  ])

  const grossFen = n(grossRow[0]?.grossFen)
  const paidOrders = n(grossRow[0]?.orders)
  const refundFen = n(refundRow[0]?.fen)
  const netFen = netRevenueFen(grossFen, refundFen)

  const commission = reduceCommissionRows(
    commissionRows.map((r) => ({
      status: r.status,
      commissionType: r.commissionType,
      fen: n(r.fen),
      n: n(r.n),
    })),
  )

  const platformIncome = platformIncomeFen(netFen, commission.accruedFen)

  const newByPlan = planBuckets(newSubRows.map((r) => ({ plan: r.plan, count: n(r.count) })))
  const activeByPlan = planBuckets(activeSubRows.map((r) => ({ plan: r.plan, count: n(r.count) })))
  const sumCount = (buckets: { count: number }[]) => buckets.reduce((s, b) => s + b.count, 0)

  /**
   * 分渠道归约。两个渠道**恒定出现**（没单子也占一行 0），页面不用判空；
   * 库里可能存在的未知 provider 值也保留一行（label 用原值），
   * 免得历史脏数据被静默并进微信、让拆分表加不出总数。
   */
  const providerBucket = (
    rows: Array<{ provider: string; count: number; fen: number }>,
  ) => {
    const map = new Map<string, { count: number; fen: number }>()
    for (const key of PROVIDER_PROVIDERS) map.set(key, { count: 0, fen: 0 })
    for (const r of rows) {
      const key = String(r.provider)
      const cur = map.get(key) ?? { count: 0, fen: 0 }
      cur.count += n(r.count)
      cur.fen += n(r.fen)
      map.set(key, cur)
    }
    return map
  }

  const incomeByProviderMap = providerBucket(incomeByProviderRows)
  const requestByProviderMap = providerBucket(withdrawRequestByProviderRows)
  const completedByProviderMap = providerBucket(withdrawCompletedByProviderRows)

  const body: FinanceResponse = {
    range: range?.range ?? "all",
    rangeLabel: range?.label ?? "不限",
    income: {
      grossFen,
      paidOrders,
      payingUsers: n(grossRow[0]?.payingUsers),
      refundFen,
      refundCount: n(refundRow[0]?.count),
      netFen,
      refundRate: ratio(refundFen, grossFen),
      avgOrderFen: avgOrderFen(grossFen, paidOrders),
      byPlan: planBuckets(
        planRows.map((r) => ({ plan: r.plan, count: n(r.count), fen: n(r.fen) })),
      ),
      byProvider: [...incomeByProviderMap.entries()].map(([provider, b]) => ({
        provider,
        label: providerLabel(provider),
        count: b.count,
        fen: b.fen,
      })),
    },
    commission: {
      accruedFen: commission.accruedFen,
      clawedBackFen: commission.clawedBackFen,
      firstFen: commission.firstFen,
      renewalFen: commission.renewalFen,
      byStatus: commission.byStatus,
    },
    platform: {
      incomeFen: platformIncome,
      margin: ratio(platformIncome, netFen),
    },
    withdrawals: {
      requestCount: n(requestRow[0]?.count),
      requestFen: n(requestRow[0]?.fen),
      completedCount: n(completedRow[0]?.count),
      completedFen: n(completedRow[0]?.fen),
      pendingCount: n(pendingRow[0]?.count),
      pendingFen: n(pendingRow[0]?.fen),
      failedUnhandledCount: n(failedRow[0]?.count),
      byProvider: [...requestByProviderMap.entries()].map(([provider, b]) => {
        const done = completedByProviderMap.get(provider) ?? { count: 0, fen: 0 }
        return {
          provider,
          label: providerLabel(provider),
          count: b.count,
          fen: b.fen,
          completedCount: done.count,
          completedFen: done.fen,
        }
      }),
    },
    redeems: {
      count: n(redeemRow[0]?.count),
      fen: n(redeemRow[0]?.fen),
      days: n(redeemRow[0]?.days),
    },
    subscriptions: {
      newCount: sumCount(newByPlan),
      newByPlan,
      activeCount: sumCount(activeByPlan),
      activeByPlan,
    },
    balances: {
      availableFen: n(availableRow[0]?.fen),
      coolingFen: n(coolingRow[0]?.fen),
      withdrawnAllFen: n(withdrawnAllRow[0]?.fen),
      unpaidDebtFen: n(debtRow[0]?.fen),
    },
    daily: buildFinanceDaily({
      gross: dailyGross.map((r) => ({ date: r.date, fen: n(r.fen) })),
      refunds: dailyRefund.map((r) => ({ date: r.date, fen: n(r.fen) })),
      commissions: dailyCommission.map((r) => ({ date: r.date, fen: n(r.fen) })),
    }),
  }

  return NextResponse.json(body)
}
