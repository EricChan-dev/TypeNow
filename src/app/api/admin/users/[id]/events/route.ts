import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { analyticsEvents } from "@/lib/db/schema"
import { requireAdmin } from "@/lib/admin-auth"
import { parsePagination } from "@/lib/pagination"
import {
  ALLOWED_EVENTS,
  EVENT_CATEGORIES,
  EVENT_META,
  type EventCategory,
} from "@/lib/analytics-events"
import { and, desc, eq, inArray, sql, type SQL } from "drizzle-orm"

/**
 * 某个用户的埋点记录（后台用户详情页的「他到底干了什么」）。
 *
 * 这是「从报表/列表钻取到具体人」的落点：支付订单与用户列表都能点进用户详情，
 * 详情页再把这个人产生过的埋点按时间倒序列出来。
 *
 * 支持按事件类型（`event`）或事件分类（`category`）过滤，并一并返回该用户
 * 全量事件分布（`eventCounts` / `categoryCounts`），供详情页渲染转化漏斗与分类分布。
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin()
  if (auth instanceof NextResponse) return auth
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const { id } = await params
  const { searchParams } = new URL(request.url)
  const { pageSize, offset } = parsePagination(searchParams, 20)
  const event = (searchParams.get("event") ?? "").trim().slice(0, 100)
  const category = (searchParams.get("category") ?? "").trim() as EventCategory | ""

  const conds: SQL[] = [eq(analyticsEvents.userId, id)]
  if (event) {
    conds.push(eq(analyticsEvents.eventType, event))
  } else if (category && (EVENT_CATEGORIES as readonly string[]).includes(category)) {
    const catEvents = ALLOWED_EVENTS.filter((ev) => EVENT_META[ev].category === category)
    if (catEvents.length > 0) {
      conds.push(inArray(analyticsEvents.eventType, [...catEvents]))
    }
  }
  const where: SQL = conds.length === 1 ? conds[0] : (and(...conds) as SQL)

  const [rows, [{ total }], grouped] = await Promise.all([
    db
      .select()
      .from(analyticsEvents)
      .where(where)
      .orderBy(desc(analyticsEvents.createdAt))
      .limit(pageSize)
      .offset(offset),
    db.select({ total: sql<number>`count(*)` }).from(analyticsEvents).where(where),
    db
      .select({
        eventType: analyticsEvents.eventType,
        n: sql<number>`count(*)`,
      })
      .from(analyticsEvents)
      .where(eq(analyticsEvents.userId, id))
      .groupBy(analyticsEvents.eventType),
  ])

  const eventCounts: Record<string, number> = {}
  const categoryCounts: Record<EventCategory, number> = {
    traffic: 0,
    account: 0,
    learning: 0,
    payment: 0,
  }
  for (const g of grouped) {
    const cnt = Number(g.n) || 0
    eventCounts[g.eventType] = cnt
    const meta = EVENT_META[g.eventType as keyof typeof EVENT_META]
    if (meta) {
      categoryCounts[meta.category] += cnt
    }
  }

  return NextResponse.json({
    data: rows,
    total: Number(total),
    eventCounts,
    categoryCounts,
  })
}
