import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { paymentOrders, paymentRefunds, subscriptions, users } from "@/lib/db/schema"
import { requireAdmin } from "@/lib/admin-auth"
import { parsePagination } from "@/lib/pagination"
import { parseRangeQuery, resolveRange } from "@/lib/admin-range"
import { maskPhone } from "@/lib/mask"
import { isPlanKey, type PlanKey } from "@/lib/pricing"
import { activeSubscriptionSql, isSubscriptionActive } from "@/lib/subscription"
import { desc, eq, and, gte, lte, or, like, sql, type SQL } from "drizzle-orm"

/** 与 schema 的 subscriptions.status 枚举一一对应。 */
type SubStatus = "active" | "cancelled" | "expired"
const SUB_STATUSES: readonly string[] = ["active", "cancelled", "expired"]

export async function GET(request: Request) {
  const auth = await requireAdmin()
  if (auth instanceof NextResponse) return auth
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })
  const database = db

  const { searchParams } = new URL(request.url)
  const { pageSize, offset } = parsePagination(searchParams)
  const q = (searchParams.get("q") ?? "").trim().slice(0, 64)
  const userId = (searchParams.get("userId") ?? "").trim().slice(0, 36)
  const rawPlan = (searchParams.get("plan") ?? "").trim()
  const planFilter: PlanKey | null = isPlanKey(rawPlan) ? rawPlan : null

  const rangeQuery = parseRangeQuery(searchParams)
  const range = rangeQuery ? resolveRange(rangeQuery) : null
  const from = range?.start ?? null
  const to = range?.end ?? null

  const rawStatus = (searchParams.get("status") ?? "").trim().slice(0, 20)
  const status: SubStatus | "" = SUB_STATUSES.includes(rawStatus as SubStatus)
    ? (rawStatus as SubStatus)
    : ""

  const conditions: SQL[] = []
  if (userId) conditions.push(eq(subscriptions.userId, userId))
  if (planFilter) conditions.push(eq(subscriptions.plan, planFilter))
  if (q) {
    const matched = or(
      like(users.name, `%${q}%`),
      like(users.phone, `%${q}%`),
      like(paymentOrders.outTradeNo, `%${q}%`),
    )
    if (matched) conditions.push(matched)
  }
  if (from) conditions.push(gte(subscriptions.createdAt, from))
  if (to) conditions.push(lte(subscriptions.createdAt, to))
  if (status === "active") conditions.push(activeSubscriptionSql())
  else if (status) conditions.push(eq(subscriptions.status, status))
  const where: SQL | undefined = conditions.length > 0 ? and(...conditions) : undefined

  const [rows, [{ total }]] = await Promise.all([
    database
      .select({
        id: subscriptions.id,
        userId: subscriptions.userId,
        plan: subscriptions.plan,
        status: subscriptions.status,
        paymentOrderId: subscriptions.paymentOrderId,
        startsAt: subscriptions.startsAt,
        expiresAt: subscriptions.expiresAt,
        cancelledAt: subscriptions.cancelledAt,
        createdAt: subscriptions.createdAt,
        userName: users.name,
        userPhone: users.phone,
        provider: paymentOrders.provider,
        paymentChannel: paymentOrders.paymentChannel,
        orderAmount: paymentOrders.amount,
        orderStatus: paymentOrders.status,
        outTradeNo: paymentOrders.outTradeNo,
        refundStatus: paymentRefunds.status,
      })
      .from(subscriptions)
      .leftJoin(users, eq(subscriptions.userId, users.id))
      .leftJoin(paymentOrders, eq(subscriptions.paymentOrderId, paymentOrders.id))
      .leftJoin(paymentRefunds, eq(paymentRefunds.orderId, subscriptions.paymentOrderId))
      .where(where)
      .orderBy(desc(subscriptions.createdAt))
      .limit(pageSize)
      .offset(offset),
    database
      .select({ total: sql<number>`count(*)` })
      .from(subscriptions)
      .leftJoin(users, eq(subscriptions.userId, users.id))
      .leftJoin(paymentOrders, eq(subscriptions.paymentOrderId, paymentOrders.id))
      .where(where),
  ])

  return NextResponse.json({
    data: rows.map(({ userPhone, ...r }) => ({
      ...r,
      userPhoneMasked: maskPhone(userPhone),
      effectiveStatus: isSubscriptionActive(r)
        ? "active"
        : r.status === "active"
          ? "expired_stale"
          : r.status,
    })),
    total: Number(total),
    appliedRange: range,
    appliedRangeLabel: range?.label ?? null,
  })
}
