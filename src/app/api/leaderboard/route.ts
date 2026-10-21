// 排行榜：GET /api/leaderboard?period=week|month&metric=sentences|duration
//
// ── 两个榜的数据来源必须不同，这不是将就 ────────────────────────────────
//
// · 句数 → practice_records COUNT(*)，created_at（DATETIME，存的是上海墙上时间）
// · 时长 → coin_logs SUM(duration_seconds)，date（上海日历日 varchar(10)）
//
// 练习时长只在领奖请求里上报，practice_records 根本没有这一列
// （见 schema.ts coinLogs.durationSeconds 的注释）。硬要统一口径就得给
// practice_records 加列并回填历史，收益远小于风险 —— 两个口径各自的含义
// 都是明确的：一个「练了多少句」，一个「练了多久」。
//
// ── 为什么不用 SQL 窗口函数算名次 ──────────────────────────────────────
//
// 榜单只取前 50，量级极小；并列名次用应用层 assignDenseRanks 算，
// 避免 MySQL 8 以下没有 DENSE_RANK 的部署差异，也让名次规则可单测。
//
// ── 管理员不上榜 ──────────────────────────────────────────────────────
//
// WHERE users.role = 'admin' 排除。否则内部账号会占住前排，用户看到的
// 「第一名」是运营同事。已注销/查不到的用户记录同样排除（LEFT JOIN 后
// 过滤 NULL），否则会出现一行没有名字的空条目。
import { NextRequest, NextResponse } from "next/server"
import { and, desc, eq, gte, sql } from "drizzle-orm"
import { db } from "@/lib/db"
import { coinLogs, practiceRecords, users } from "@/lib/db/schema"
import { getSession } from "@/lib/auth/session"
import {
  LEADERBOARD_TOP_N,
  assignDenseRanks,
  isLeaderboardMetric,
  isLeaderboardPeriod,
  leaderboardWindow,
  rankOfValue,
  type LeaderboardMetric,
  type LeaderboardPeriod,
} from "@/lib/leaderboard"

interface BoardRow {
  userId: string
  name: string | null
  avatar: string | null
  value: number
}

/** 微信用户兜底名：与站内其它地方一致。 */
const FALLBACK_NAME = "微信用户"

export async function GET(request: NextRequest) {
  const session = await getSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })
  const database = db

  const params = request.nextUrl.searchParams
  const periodRaw = params.get("period") ?? "week"
  const metricRaw = params.get("metric") ?? "sentences"

  // 非法参数直接 400 而不是静默回退默认值：前端拼错参数时应该立刻发现，
  // 否则会以为「周榜坏了」，实际是参数没生效。
  if (!isLeaderboardPeriod(periodRaw)) {
    return NextResponse.json({ error: "period 只能是 week 或 month" }, { status: 400 })
  }
  if (!isLeaderboardMetric(metricRaw)) {
    return NextResponse.json({ error: "metric 只能是 sentences 或 duration" }, { status: 400 })
  }
  const period: LeaderboardPeriod = periodRaw
  const metric: LeaderboardMetric = metricRaw

  const { dateStr, startDateTime } = leaderboardWindow(period, new Date())
  const meId = session.userId

  // 两个 metric 只差「从哪张表聚合、按哪个条件过滤」，其余流程完全一致，
  // 所以在聚合表达式中二选一，而不是复制两套查询。
  const rows: BoardRow[] =
    metric === "sentences"
      ? await database
          .select({
            userId: practiceRecords.userId,
            name: users.name,
            avatar: users.avatar,
            value: sql<number>`COUNT(*)`,
          })
          .from(practiceRecords)
          .innerJoin(users, eq(users.id, practiceRecords.userId))
          .where(and(gte(practiceRecords.createdAt, startDateTime), eq(users.role, "user")))
          .groupBy(practiceRecords.userId, users.name, users.avatar)
          .orderBy(desc(sql`COUNT(*)`), practiceRecords.userId)
          .limit(LEADERBOARD_TOP_N)
      : await database
          .select({
            userId: coinLogs.userId,
            name: users.name,
            avatar: users.avatar,
            value: sql<number>`COALESCE(SUM(${coinLogs.durationSeconds}), 0)`,
          })
          .from(coinLogs)
          .innerJoin(users, eq(users.id, coinLogs.userId))
          .where(
            and(
              eq(coinLogs.type, "sentence"),
              gte(coinLogs.date, dateStr),
              eq(users.role, "user")
            )
          )
          .groupBy(coinLogs.userId, users.name, users.avatar)
          .orderBy(desc(sql`COALESCE(SUM(${coinLogs.durationSeconds}), 0)`), coinLogs.userId)
          .limit(LEADERBOARD_TOP_N)

  // mysql2 把 COUNT/SUM 返回成字符串或数字都可能，统一成 number 再比大小，
  // 否则「10」和「9」按字符串比会把 10 排到 9 前面。
  const normalized = rows.map((r) => ({ ...r, value: Number(r.value) || 0 }))

  const ranks = assignDenseRanks(normalized.map((r) => r.value))

  const top = normalized.map((r, i) => ({
    rank: ranks[i],
    userId: r.userId,
    name: r.name?.trim() || FALLBACK_NAME,
    avatar: r.avatar,
    value: r.value,
  }))

  // ── 我的排名 ────────────────────────────────────────────────────────
  //
  // 分两种情况，口径必须与榜单完全一致（同样的时间窗、同样的 role 过滤）：
  //   1. 我在前 50 里 → 直接用榜上的名次；
  //   2. 我不在前 50 → 另查我的值，再数「比我大的不同数值有几个」。
  // 不在榜且值为 0（本期没练）→ inBoard:false 且 rank:null，
  // 前端据此显示「未上榜」而不是「第 N 名」。
  const onBoard = top.find((t) => t.userId === meId)
  let myValue = onBoard?.value ?? 0
  let myRank: number | null = onBoard?.rank ?? null
  const inBoard = Boolean(onBoard)

  if (!onBoard) {
    const mine =
      metric === "sentences"
        ? await database
            .select({ value: sql<number>`COUNT(*)` })
            .from(practiceRecords)
            .where(
              and(gte(practiceRecords.createdAt, startDateTime), eq(practiceRecords.userId, meId))
            )
        : await database
            .select({ value: sql<number>`COALESCE(SUM(${coinLogs.durationSeconds}), 0)` })
            .from(coinLogs)
            .where(
              and(
                eq(coinLogs.type, "sentence"),
                gte(coinLogs.date, dateStr),
                eq(coinLogs.userId, meId)
              )
            )

    myValue = Number(mine[0]?.value) || 0

    if (myValue > 0) {
      // 名次只在「本期真有成绩」时才给：0 分不该显示成「第 371 名」
      const allValues =
        metric === "sentences"
          ? await database
              .select({ value: sql<number>`COUNT(*)` })
              .from(practiceRecords)
              .innerJoin(users, eq(users.id, practiceRecords.userId))
              .where(and(gte(practiceRecords.createdAt, startDateTime), eq(users.role, "user")))
              .groupBy(practiceRecords.userId)
              .orderBy(desc(sql`COUNT(*)`))
          : await database
              .select({ value: sql<number>`COALESCE(SUM(${coinLogs.durationSeconds}), 0)` })
              .from(coinLogs)
              .innerJoin(users, eq(users.id, coinLogs.userId))
              .where(
                and(
                  eq(coinLogs.type, "sentence"),
                  gte(coinLogs.date, dateStr),
                  eq(users.role, "user")
                )
              )
              .groupBy(coinLogs.userId)
              .orderBy(desc(sql`COALESCE(SUM(${coinLogs.durationSeconds}), 0)`))

      myRank = rankOfValue(
        allValues.map((r) => Number(r.value) || 0),
        myValue
      )
    }
  }

  return NextResponse.json({
    period,
    metric,
    generatedAt: new Date().toISOString(),
    windowStart: dateStr,
    top,
    // 带上 userId：前端要用它精确高亮「我」是哪一行。不带的话只能靠
    // name+value 猜，重名或同分就会标错人（而 userId 本来就是公开可见的
    // 前 50 名里的字段，不构成额外暴露）。
    me: { userId: meId, rank: myRank, value: myValue, inBoard },
  })
}
