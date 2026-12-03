import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { userFeedback, users } from "@/lib/db/schema"
import { requireAdmin } from "@/lib/admin-auth"
import { activeProSql } from "@/lib/subscription"
import { parsePagination } from "@/lib/pagination"
import { parseRangeQuery, resolveRange } from "@/lib/admin-range"
import { deletedScope } from "@/lib/soft-delete-view"
import { maskPhone } from "@/lib/mask"
import {
  ADMIN_FEEDBACK_SOURCE_LABELS,
  FEEDBACK_CATEGORIES,
  FEEDBACK_STATUSES,
  OPEN_FEEDBACK_STATUSES,
  isFeedbackCategory,
  isFeedbackStatus,
  type FeedbackStatus,
} from "@/lib/feedback"
import { and, desc, eq, gte, lte, inArray, like, ne, or, sql, type SQL } from "drizzle-orm"

export async function GET(request: Request) {
  const auth = await requireAdmin()
  if (auth instanceof NextResponse) return auth
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })
  const database = db

  const { searchParams } = new URL(request.url)
  const { pageSize, offset } = parsePagination(searchParams)
  const q = (searchParams.get("q") ?? "").trim().slice(0, 100)

  const rawStatus = (searchParams.get("status") ?? "").trim()
  const statusFilter: FeedbackStatus[] =
    rawStatus === "unfinished"
      ? OPEN_FEEDBACK_STATUSES
      : isFeedbackStatus(rawStatus)
        ? [rawStatus]
        : []

  const rawCategory = (searchParams.get("category") ?? "").trim()
  const category = isFeedbackCategory(rawCategory) ? rawCategory : null

  const rawSource = (searchParams.get("source") ?? "").trim()

  const rangeQuery = parseRangeQuery(searchParams)
  const range = rangeQuery ? resolveRange(rangeQuery) : null
  const from = range?.start ?? null
  const to = range?.end ?? null

  const view = deletedScope(searchParams.get("deleted"))
  const conditions: SQL[] = []

  if (view === "only") {
    return NextResponse.json({ data: [], total: 0, summary: emptySummary() })
  }

  if (statusFilter.length > 0) conditions.push(inArray(userFeedback.status, statusFilter))
  if (category) conditions.push(eq(userFeedback.category, category))
  if (rawSource === "exclude-partner-apply" || rawSource === "!partner-apply") {
    conditions.push(ne(userFeedback.source, "partner-apply"))
  } else if (rawSource && rawSource in ADMIN_FEEDBACK_SOURCE_LABELS) {
    conditions.push(eq(userFeedback.source, rawSource))
  }
  if (from) conditions.push(gte(userFeedback.createdAt, from))
  if (to) conditions.push(lte(userFeedback.createdAt, to))
  if (q) {
    const matched = or(
      like(userFeedback.content, `%${q}%`),
      like(users.name, `%${q}%`),
      like(users.phone, `%${q}%`),
    )
    if (matched) conditions.push(matched)
  }

  const where: SQL | undefined = conditions.length > 0 ? and(...conditions) : undefined

  const [rows, countRows, summaryRows] = await Promise.all([
    database
      .select({
        id: userFeedback.id,
        userId: userFeedback.userId,
        category: userFeedback.category,
        source: userFeedback.source,
        via: userFeedback.via,
        status: userFeedback.status,
        content: userFeedback.content,
        adminNote: userFeedback.adminNote,
        handledBy: userFeedback.handledBy,
        handledAt: userFeedback.handledAt,
        createdAt: userFeedback.createdAt,
        userName: users.name,
        userPhone: users.phone,
        userIsPro: activeProSql(),
      })
      .from(userFeedback)
      .leftJoin(users, eq(userFeedback.userId, users.id))
      .where(where)
      .orderBy(desc(userFeedback.createdAt))
      .limit(pageSize)
      .offset(offset),

    database
      .select({ total: sql<number>`count(*)` })
      .from(userFeedback)
      .leftJoin(users, eq(userFeedback.userId, users.id))
      .where(where),

    database
      .select({ status: userFeedback.status, n: sql<number>`count(*)` })
      .from(userFeedback)
      .groupBy(userFeedback.status),
  ])

  const byStatus: Record<string, number> = {}
  for (const s of FEEDBACK_STATUSES) byStatus[s] = 0
  for (const r of summaryRows) byStatus[r.status] = Number(r.n)
  const unfinished = OPEN_FEEDBACK_STATUSES.reduce((sum, s) => sum + (byStatus[s] ?? 0), 0)

  return NextResponse.json({
    data: rows.map((r) => ({ ...r, userPhone: maskPhone(r.userPhone) })),
    total: Number(countRows[0]?.total ?? 0),
    summary: { byStatus, unfinished, categories: [...FEEDBACK_CATEGORIES] },
    appliedRange: range,
    appliedRangeLabel: range?.label ?? null,
  })
}

function emptySummary() {
  const byStatus: Record<string, number> = {}
  for (const s of FEEDBACK_STATUSES) byStatus[s] = 0
  return { byStatus, unfinished: 0, categories: [...FEEDBACK_CATEGORIES] }
}
