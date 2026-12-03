import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { aliveCourse, aliveLesson, aliveSentence } from "@/lib/soft-delete"
import {
  analyticsEvents,
  courses,
  incubatorProjects,
  lessons,
  paymentOrders,
  practiceRecords,
  sentences,
  subscriptions,
  userFeedback,
  users,
  withdrawalRequests,
} from "@/lib/db/schema"
import { requireAdmin } from "@/lib/admin-auth"
import { DASHBOARD_DEFAULT_RANGE, parseRangeQuery, resolveRange } from "@/lib/admin-range"
import { internalScopeWhere, parseInternalScope } from "@/lib/analytics-internal"
import { DAILY_TTL_MS, getCachedCount, STATS_KEYS } from "@/lib/stats-cache"
import { OPEN_FEEDBACK_STATUSES } from "@/lib/feedback"
import { and, eq, gte, inArray, isNotNull, isNull, lte, ne, or, sql } from "drizzle-orm"
// 会员/订阅的"此刻是否生效"只有一份口径，见 lib/subscription
import { activeSubscriptionSql } from "@/lib/subscription"

async function safeCount(fn: () => Promise<number>): Promise<number> {
  try {
    return await fn()
  } catch (err) {
    console.error("[admin/dashboard] todo count query failed:", err)
    return 0
  }
}

/**
 * 后台仪表盘统计。
 *
 * 两类指标分开对待，这是本接口的核心设计：
 *
 *   activity —— **用户行为**，随 range 变化（近一周/一月/一季/不限）。
 *               新增用户、活跃用户、练习数、埋点数、收入、领取体验会员。
 *               这些都在 created_at / paid_at / trial_claimed_at 上过滤，配套索引见 00012 / 00014 迁移。
 *
 *   totals   —— **内容与存量**，不随时间筛选（课程/课时/句子/用户总量）。
 *               「句子总数」这种数字放时间筛选里没有意义，而且 sentences 有 46 万行、
 *               没有 created_at 索引，按时间过滤会变成全表扫 3GB。
 *               所以它走 stats-cache（site_config + 每日 TTL），一次主键读返回；
 *               内容变更时会主动失效，所以「刚导入完就能看到」不依赖 TTL 的长短。
 *
 * 前端必须把这两组分开显示并标注，否则用户会以为「句子总数 46 万」是近一周的。
 */
export async function GET(request: Request) {
  const auth = await requireAdmin()
  if (auth instanceof NextResponse) return auth
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })
  // 顶层判空后取别名：TS 的收窄不会带进下面 getCachedCount 的 async 闭包
  const database = db

  const { searchParams } = new URL(request.url)
  // 这里 always 有一个窗口（缺参数就按默认），与列表接口"不给就不过滤"不同。
  // 缺参兜底用仪表盘口径（今天），否则前端首屏显示的区间与接口算出的数字会对不上。
  const range = resolveRange(
    parseRangeQuery(searchParams) ?? { range: DASHBOARD_DEFAULT_RANGE, from: null, to: null },
  )
  const from = range.start
  const to = range.end
  // drizzle 条件：range=all 时不加时间过滤。
  // 上界只在自定义区间（与「今天」）下存在 —— 预设窗口都是"到现在"。
  const since = <T extends { createdAt: unknown }>(col: T) =>
    from || to
      ? and(
          from ? gte(col.createdAt as never, from) : undefined,
          to ? lte(col.createdAt as never, to) : undefined,
        )
      : undefined

  const dayExpr = (col: unknown) => sql<string>`DATE(${col})`
  const trendSince = from ?? new Date(Date.now() - 90 * 86400_000)

  /**
   * 埋点口径：默认隐藏内部流量（见 lib/analytics-internal）。
   */
  const internalScope = parseInternalScope(searchParams)
  const internalWhere = internalScopeWhere(internalScope)
  /** 时间窗 + 内部流量口径，供三处埋点查询共用 */
  const eventWhere = () => and(since(analyticsEvents), internalWhere)

  /**
   * 体验会员领取口径：与 `/admin/users?trial=1` 同源查 `users.trial_claimed_at`，
   * 并按内部流量口径排除内部测试号（注意 signup_channel 可为 NULL，需显式保留 IS NULL）。
   */
  const trialInternalWhere =
    internalScope === "all"
      ? undefined
      : internalScope === "only"
        ? or(eq(users.role, "admin"), eq(users.signupChannel, "dev"))
        : and(
            ne(users.role, "admin"),
            or(isNull(users.signupChannel), ne(users.signupChannel, "dev")),
          )

  const [
    newUsers,
    activeRow,
    practiceRow,
    eventRow,
    visitorRow,
    paidRow,
    trialClaimRow,
    totalUsers,
    activeSubs,
    dailyUsers,
    dailyPractice,
    dailyEvents,
    dailyPaid,
    // 位置必须与下面 Promise.all 的顺序**逐一对齐**
    pendingFeedback,
    totalSentences,
    totalCourses,
    totalLessons,
    pendingPartnerApps,
    unhandledWithdrawals,
    pendingStudio,
    openFeedbacks,
  ] = await Promise.all([
    // ── activity：随 range 变化 ──
    db
      .select({ n: sql<number>`COUNT(*)` })
      .from(users)
      .where(since(users))
      .then((r) => Number(r[0]?.n ?? 0)),

    db
      .select({
        n: sql<number>`COUNT(DISTINCT ${practiceRecords.userId})`,
      })
      .from(practiceRecords)
      .where(since(practiceRecords))
      .then((r) => Number(r[0]?.n ?? 0)),

    db
      .select({ n: sql<number>`COUNT(*)` })
      .from(practiceRecords)
      .where(since(practiceRecords))
      .then((r) => Number(r[0]?.n ?? 0)),

    db
      .select({ n: sql<number>`COUNT(*)` })
      .from(analyticsEvents)
      .where(eventWhere())
      .then((r) => Number(r[0]?.n ?? 0)),

    // 独立访客 + 未登录占比（随 range 变化）。
    db
      .select({
        visitors: sql<number>`COUNT(DISTINCT COALESCE(NULLIF(${analyticsEvents.visitorId}, ''), NULLIF(${analyticsEvents.sessionId}, '')))`,
        anonymous: sql<number>`SUM(CASE WHEN ${analyticsEvents.userId} IS NULL THEN 1 ELSE 0 END)`,
        events: sql<number>`COUNT(*)`,
      })
      .from(analyticsEvents)
      .where(eventWhere())
      .then((r) => ({
        visitors: Number(r[0]?.visitors ?? 0),
        anonymous: Number(r[0]?.anonymous ?? 0),
        events: Number(r[0]?.events ?? 0),
      })),

    db
      .select({
        n: sql<number>`COUNT(*)`,
        fen: sql<number>`COALESCE(SUM(${paymentOrders.amount}), 0)`,
      })
      .from(paymentOrders)
      .where(
        from || to
          ? and(
              eq(paymentOrders.status, "paid"),
              from ? gte(paymentOrders.paidAt, from) : undefined,
              to ? lte(paymentOrders.paidAt, to) : undefined,
            )
          : eq(paymentOrders.status, "paid"),
      )
      .then((r) => ({ n: Number(r[0]?.n ?? 0), fen: Number(r[0]?.fen ?? 0) })),

    db
      .select({ n: sql<number>`COUNT(*)` })
      .from(users)
      .where(
        and(
          from ? gte(users.trialClaimedAt, from) : isNotNull(users.trialClaimedAt),
          to ? lte(users.trialClaimedAt, to) : undefined,
          trialInternalWhere,
        ),
      )
      .then((r) => Number(r[0]?.n ?? 0)),

    // ── totals：不随 range 变化 ──
    db
      .select({ n: sql<number>`COUNT(*)` })
      .from(users)
      .then((r) => Number(r[0]?.n ?? 0)),

    // 「活跃订阅」= 此刻仍然生效，而不是"状态字段写着 active"。
    db
      .select({ n: sql<number>`COUNT(*)` })
      .from(subscriptions)
      .where(activeSubscriptionSql())
      .then((r) => Number(r[0]?.n ?? 0)),

    // ── 每日趋势（供图表）：统一补齐上界 to，避免自定义区间把结束日之后的数据画进来 ──
    db
      .select({ date: dayExpr(users.createdAt), n: sql<number>`COUNT(*)` })
      .from(users)
      .where(
        and(
          gte(users.createdAt, trendSince),
          to ? lte(users.createdAt, to) : undefined,
        ),
      )
      .groupBy(dayExpr(users.createdAt))
      .then((rows) => rows.map((r) => ({ date: r.date, n: Number(r.n) }))),

    db
      .select({ date: dayExpr(practiceRecords.createdAt), n: sql<number>`COUNT(*)` })
      .from(practiceRecords)
      .where(
        and(
          gte(practiceRecords.createdAt, trendSince),
          to ? lte(practiceRecords.createdAt, to) : undefined,
        ),
      )
      .groupBy(dayExpr(practiceRecords.createdAt))
      .then((rows) => rows.map((r) => ({ date: r.date, n: Number(r.n) }))),

    db
      .select({ date: dayExpr(analyticsEvents.createdAt), n: sql<number>`COUNT(*)` })
      .from(analyticsEvents)
      .where(
        and(
          gte(analyticsEvents.createdAt, trendSince),
          to ? lte(analyticsEvents.createdAt, to) : undefined,
          internalWhere,
        ),
      )
      .groupBy(dayExpr(analyticsEvents.createdAt))
      .then((rows) => rows.map((r) => ({ date: r.date, n: Number(r.n) }))),

    db
      .select({
        date: dayExpr(paymentOrders.paidAt),
        fen: sql<number>`COALESCE(SUM(${paymentOrders.amount}), 0)`,
      })
      .from(paymentOrders)
      .where(
        from || to
          ? and(
              eq(paymentOrders.status, "paid"),
              from ? gte(paymentOrders.paidAt, from) : undefined,
              to ? lte(paymentOrders.paidAt, to) : undefined,
            )
          : eq(paymentOrders.status, "paid"),
      )
      .groupBy(dayExpr(paymentOrders.paidAt))
      .then((rows) => rows.map((r) => ({ date: r.date, fen: Number(r.fen) }))),

    // ── 内容总量与待办 ──
    database
      .select({ n: sql<number>`COUNT(*)` })
      .from(userFeedback)
      .where(inArray(userFeedback.status, OPEN_FEEDBACK_STATUSES))
      .then((r) => Number(r[0]?.n ?? 0)),

    getCachedCount(
      STATS_KEYS.totalSentences,
      async () => {
        const r = await database.select({ n: sql<number>`COUNT(*)` }).from(sentences).where(aliveSentence)
        return Number(r[0]?.n ?? 0)
      },
      DAILY_TTL_MS,
    ),
    getCachedCount(
      STATS_KEYS.totalCourses,
      async () => {
        const r = await database.select({ n: sql<number>`COUNT(*)` }).from(courses).where(aliveCourse)
        return Number(r[0]?.n ?? 0)
      },
      DAILY_TTL_MS,
    ),
    getCachedCount(
      STATS_KEYS.totalLessons,
      async () => {
        const r = await database.select({ n: sql<number>`COUNT(*)` }).from(lessons).where(aliveLesson)
        return Number(r[0]?.n ?? 0)
      },
      DAILY_TTL_MS,
    ),

    // ── 高优待办巡检计数（单项 try/catch 隔离，失败回 0 不拖垮主面板）──
    safeCount(() =>
      database
        .select({ n: sql<number>`COUNT(*)` })
        .from(userFeedback)
        .where(
          and(
            eq(userFeedback.source, "partner-apply"),
            inArray(userFeedback.status, OPEN_FEEDBACK_STATUSES),
          ),
        )
        .then((r) => Number(r[0]?.n ?? 0)),
    ),
    safeCount(() =>
      database
        .select({ n: sql<number>`COUNT(*)` })
        .from(withdrawalRequests)
        .where(
          or(
            eq(withdrawalRequests.status, "pending"),
            and(
              inArray(withdrawalRequests.status, ["processing", "failed"]),
              isNull(withdrawalRequests.handledAt),
            ),
          ),
        )
        .then((r) => Number(r[0]?.n ?? 0)),
    ),
    safeCount(() =>
      database
        .select({ n: sql<number>`COUNT(*)` })
        .from(incubatorProjects)
        // schema 中待审核枚举值为 'review'，同时兼容 'pending_review' 口径
        .where(inArray(incubatorProjects.status, ["review", "pending_review" as "review"]))
        .then((r) => Number(r[0]?.n ?? 0)),
    ),
    safeCount(() =>
      database
        .select({ n: sql<number>`COUNT(*)` })
        .from(userFeedback)
        .where(
          and(
            ne(userFeedback.source, "partner-apply"),
            inArray(userFeedback.status, OPEN_FEEDBACK_STATUSES),
          ),
        )
        .then((r) => Number(r[0]?.n ?? 0)),
    ),
  ])

  // 把四组按天数据合并成一张趋势表（日期并集）
  const byDate = new Map<string, { date: string; newUsers: number; practice: number; events: number; revenueFen: number }>()
  const touch = (d: string | null) => {
    if (!d) return null
    if (!byDate.has(d)) byDate.set(d, { date: d, newUsers: 0, practice: 0, events: 0, revenueFen: 0 })
    return byDate.get(d)!
  }
  for (const r of dailyUsers) { const e = touch(r.date); if (e) e.newUsers = r.n }
  for (const r of dailyPractice) { const e = touch(r.date); if (e) e.practice = r.n }
  for (const r of dailyEvents) { const e = touch(r.date); if (e) e.events = r.n }
  for (const r of dailyPaid) { const e = touch(r.date); if (e) e.revenueFen = r.fen }

  return NextResponse.json({
    range: range.range,
    rangeLabel: range.label,
    from: from ? from.toISOString() : null,
    activity: {
      newUsers,
      activeUsers: activeRow,
      practiceRecords: practiceRow,
      events: eventRow,
      visitors: visitorRow.visitors,
      anonymousRate: visitorRow.events > 0 ? visitorRow.anonymous / visitorRow.events : null,
      paidOrders: paidRow.n,
      revenueFen: paidRow.fen,
      trialClaims: trialClaimRow,
    },
    pendingFeedback,
    todos: {
      pendingPartnerApps,
      unhandledWithdrawals,
      pendingStudio,
      openFeedbacks,
    },
    totals: {
      users: totalUsers,
      activeSubscriptions: activeSubs,
      sentences: totalSentences,
      courses: totalCourses,
      lessons: totalLessons,
    },
    daily: Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date)),
  })
}
