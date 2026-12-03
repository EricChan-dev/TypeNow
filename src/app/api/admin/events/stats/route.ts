import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { analyticsEvents } from "@/lib/db/schema"
import { requireAdmin } from "@/lib/admin-auth"
import { buildEventWhere, parseEventFilter } from "@/lib/admin-event-filter"
import { DEFAULT_RANGE, parseRangeQuery, resolveRange } from "@/lib/admin-range"
import { shiftShanghaiDate, toShanghaiDateStr } from "@/lib/practice-stats"
import { desc, sql } from "drizzle-orm"

/** 图表里最多画几条事件曲线。再多图例就糊成一团，也看不出趋势。 */
const TOP_EVENT_SERIES = 6
const DATE_BUCKET_RE = /^\d{4}-\d{2}-\d{2}$/

/**
 * 按天粒度下补齐连续日期刻度（缺失日期补 0），避免稀疏事件被画成相邻两天而误导趋势判断。
 */
function buildContinuousDayBuckets(
  rawBuckets: string[],
  from: Date | null,
  to: Date | null,
): string[] {
  const validRaw = rawBuckets.filter((b) => DATE_BUCKET_RE.test(b)).sort()
  if (validRaw.length === 0) return rawBuckets

  let startDay = from ? toShanghaiDateStr(from) : validRaw[0]
  if (validRaw[0] < startDay) startDay = validRaw[0]

  let endDay = to
    ? toShanghaiDateStr(to)
    : from
      ? toShanghaiDateStr()
      : validRaw[validRaw.length - 1]
  if (validRaw[validRaw.length - 1] > endDay) endDay = validRaw[validRaw.length - 1]

  if (!DATE_BUCKET_RE.test(startDay) || !DATE_BUCKET_RE.test(endDay) || startDay > endDay) {
    return validRaw
  }

  const out: string[] = []
  let cursor = startDay
  let guard = 0
  while (cursor <= endDay && guard < 400) {
    out.push(cursor)
    cursor = shiftShanghaiDate(cursor, 1)
    guard++
  }
  return out
}

/**
 * 埋点分析的图表与汇总数据。
 *
 * 与 /api/admin/events（明细表）共用同一份筛选条件，保证「图上看到的」和
 * 「表里翻到的」是同一批数据。参数完全一致，可以放心把 URL 原样传过来。
 */
export async function GET(request: Request) {
  const auth = await requireAdmin()
  if (auth instanceof NextResponse) return auth
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })
  const database = db

  const { searchParams } = new URL(request.url)
  const filter = parseEventFilter(searchParams)
  const resolvedWindow = resolveRange(
    parseRangeQuery(searchParams) ?? { range: DEFAULT_RANGE, from: null, to: null },
  )
  const where = buildEventWhere(filter)

  const [summaryRow, eventRows, pageRows, hourlyRows] = await Promise.all([
    db
      .select({
        events: sql<number>`COUNT(*)`,
        users: sql<number>`COUNT(DISTINCT ${analyticsEvents.userId})`,
        anonymous: sql<number>`SUM(CASE WHEN ${analyticsEvents.userId} IS NULL THEN 1 ELSE 0 END)`,
        sessions: sql<number>`COUNT(DISTINCT ${analyticsEvents.sessionId})`,
        visitors: sql<number>`COUNT(DISTINCT COALESCE(NULLIF(${analyticsEvents.visitorId}, ''), NULLIF(${analyticsEvents.sessionId}, '')))`,
        first: sql<string | null>`MIN(${analyticsEvents.createdAt})`,
        last: sql<string | null>`MAX(${analyticsEvents.createdAt})`,
      })
      .from(analyticsEvents)
      .where(where),

    db
      .select({
        eventType: analyticsEvents.eventType,
        events: sql<number>`COUNT(*)`,
        users: sql<number>`COUNT(DISTINCT ${analyticsEvents.userId})`,
        lastAt: sql<string | null>`MAX(${analyticsEvents.createdAt})`,
      })
      .from(analyticsEvents)
      .where(where)
      .groupBy(analyticsEvents.eventType)
      .orderBy(desc(sql`COUNT(*)`)),

    db
      .select({
        page: sql<string>`COALESCE(NULLIF(${analyticsEvents.pageUrl}, ''), '(未知)')`,
        count: sql<number>`COUNT(*)`,
        users: sql<number>`COUNT(DISTINCT ${analyticsEvents.userId})`,
      })
      .from(analyticsEvents)
      .where(where)
      .groupBy(sql`COALESCE(NULLIF(${analyticsEvents.pageUrl}, ''), '(未知)')`)
      .orderBy(desc(sql`COUNT(*)`))
      .limit(12),

    db
      .select({
        hour: sql<number>`HOUR(${analyticsEvents.createdAt})`,
        count: sql<number>`COUNT(*)`,
      })
      .from(analyticsEvents)
      .where(where)
      .groupBy(sql`HOUR(${analyticsEvents.createdAt})`)
      .orderBy(sql`HOUR(${analyticsEvents.createdAt})`),
  ])

  const topEvents = eventRows.slice(0, TOP_EVENT_SERIES).map((r) => r.eventType)

  const byMonth = filter.range === "all"
  const dateExpr = byMonth
    ? sql<string>`DATE_FORMAT(${analyticsEvents.createdAt}, '%Y-%m')`
    : sql<string>`DATE(${analyticsEvents.createdAt})`

  const trendRows = await Promise.all(
    topEvents.map((eventType) =>
      database
        .select({ bucket: dateExpr, count: sql<number>`COUNT(*)` })
        .from(analyticsEvents)
        .where(
          where
            ? sql`${where} AND ${analyticsEvents.eventType} = ${eventType}`
            : sql`${analyticsEvents.eventType} = ${eventType}`,
        )
        .groupBy(dateExpr)
        .orderBy(dateExpr),
    ),
  )

  const rawBuckets = Array.from(new Set(trendRows.flat().map((r) => String(r.bucket)))).sort()
  const buckets = byMonth
    ? rawBuckets
    : buildContinuousDayBuckets(rawBuckets, filter.from, filter.to)

  const mapsBySeries = trendRows.map(
    (rows) => new Map(rows.map((r) => [String(r.bucket), Number(r.count ?? 0)])),
  )

  const trend = buckets.map((bucket) => {
    const row: Record<string, string | number> = { bucket }
    topEvents.forEach((eventType, i) => {
      row[eventType] = mapsBySeries[i].get(bucket) ?? 0
    })
    return row
  })

  const summary = summaryRow[0]
  const totalEvents = Number(summary?.events ?? 0)
  const anonymous = Number(summary?.anonymous ?? 0)

  return NextResponse.json({
    range: filter.range,
    rangeLabel: resolvedWindow.label,
    granularity: byMonth ? "month" : "day",
    summary: {
      events: totalEvents,
      users: Number(summary?.users ?? 0),
      sessions: Number(summary?.sessions ?? 0),
      visitors: Number(summary?.visitors ?? 0),
      anonymous,
      anonymousRate: totalEvents > 0 ? anonymous / totalEvents : null,
      firstAt: summary?.first ?? null,
      lastAt: summary?.last ?? null,
    },
    series: topEvents,
    trend,
    byEvent: eventRows.map((r) => ({
      eventType: r.eventType,
      events: Number(r.events),
      users: Number(r.users),
      lastAt: r.lastAt,
    })),
    pages: pageRows.map((r) => ({
      page: r.page,
      count: Number(r.count),
      users: Number(r.users),
    })),
    hourly: hourlyRows.map((r) => ({ hour: Number(r.hour), count: Number(r.count) })),
  })
}
