import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { paymentOrders, users } from "@/lib/db/schema"
import { requireAdmin } from "@/lib/admin-auth"
import { activeProSql } from "@/lib/subscription"
import { parsePagination } from "@/lib/pagination"
import { parseRangeQuery, resolveRange } from "@/lib/admin-range"
import { maskPhone } from "@/lib/mask"
import { isPlanKey, type PlanKey } from "@/lib/pricing"
import { desc, eq, and, gte, lte, or, like, sql, type SQL } from "drizzle-orm"
import { normalizeProvider, PROVIDER_PROVIDERS } from "@/lib/payout-channel"

type OrderStatus = "pending" | "paid" | "expired" | "cancelled"
const ORDER_STATUSES: readonly string[] = ["pending", "paid", "expired", "cancelled"]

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
  const status: OrderStatus | "" = ORDER_STATUSES.includes(rawStatus as OrderStatus)
    ? (rawStatus as OrderStatus)
    : ""

  const providerFilter = normalizeProvider((searchParams.get("provider") ?? "").trim())

  const conditions: SQL[] = []
  if (userId) conditions.push(eq(paymentOrders.userId, userId))
  if (planFilter) conditions.push(eq(paymentOrders.plan, planFilter))
  if (providerFilter) conditions.push(eq(paymentOrders.provider, providerFilter))
  if (q) {
    const matched = or(
      like(paymentOrders.outTradeNo, `%${q}%`),
      like(paymentOrders.transactionId, `%${q}%`),
      like(users.name, `%${q}%`),
      like(users.phone, `%${q}%`),
    )
    if (matched) conditions.push(matched)
  }

  // 选「已支付」（如仪表盘收入钻取）时按到账时间 paidAt 归属；
  // 看全部或未支付订单时按 createdAt 筛，避免选时间段后 pending/expired 订单因 paidAt=NULL 全部消失。
  const timeColumn = status === "paid" ? paymentOrders.paidAt : paymentOrders.createdAt
  if (from) conditions.push(gte(timeColumn, from))
  if (to) conditions.push(lte(timeColumn, to))
  if (status) conditions.push(eq(paymentOrders.status, status))
  const where: SQL | undefined = conditions.length > 0 ? and(...conditions) : undefined

  const [rows, countRows, providerRows] = await Promise.all([
    database
      .select({
        id: paymentOrders.id,
        userId: paymentOrders.userId,
        plan: paymentOrders.plan,
        amount: paymentOrders.amount,
        provider: paymentOrders.provider,
        paymentChannel: paymentOrders.paymentChannel,
        status: paymentOrders.status,
        transactionId: paymentOrders.transactionId,
        outTradeNo: paymentOrders.outTradeNo,
        paidAt: paymentOrders.paidAt,
        createdAt: paymentOrders.createdAt,
        userName: users.name,
        userPhone: users.phone,
        userIsPro: activeProSql(),
      })
      .from(paymentOrders)
      .leftJoin(users, eq(paymentOrders.userId, users.id))
      .where(where)
      .orderBy(desc(paymentOrders.createdAt))
      .limit(pageSize)
      .offset(offset),
    database
      .select({
        total: sql<number>`count(*)`,
        paidFen: sql<number>`COALESCE(SUM(CASE WHEN ${paymentOrders.status} = 'paid' THEN ${paymentOrders.amount} ELSE 0 END), 0)`,
      })
      .from(paymentOrders)
      .leftJoin(users, eq(paymentOrders.userId, users.id))
      .where(where),
    database
      .select({
        provider: paymentOrders.provider,
        orders: sql<number>`COUNT(*)`,
        paidOrders: sql<number>`COALESCE(SUM(CASE WHEN ${paymentOrders.status} = 'paid' THEN 1 ELSE 0 END), 0)`,
        paidFen: sql<number>`COALESCE(SUM(CASE WHEN ${paymentOrders.status} = 'paid' THEN ${paymentOrders.amount} ELSE 0 END), 0)`,
      })
      .from(paymentOrders)
      .leftJoin(users, eq(paymentOrders.userId, users.id))
      .where(where)
      .groupBy(paymentOrders.provider),
  ])

  const countRow = countRows[0]

  const byProvider: Record<string, { orders: number; paidOrders: number; paidFen: number }> = {}
  for (const key of PROVIDER_PROVIDERS) byProvider[key] = { orders: 0, paidOrders: 0, paidFen: 0 }
  for (const r of providerRows) {
    const key = String(r.provider)
    byProvider[key] ??= { orders: 0, paidOrders: 0, paidFen: 0 }
    byProvider[key].orders = Number(r.orders ?? 0)
    byProvider[key].paidOrders = Number(r.paidOrders ?? 0)
    byProvider[key].paidFen = Number(r.paidFen ?? 0)
  }

  return NextResponse.json({
    data: rows.map(({ userPhone, ...r }) => ({
      ...r,
      userPhoneMasked: maskPhone(userPhone),
    })),
    total: Number(countRow?.total ?? 0),
    paidFen: Number(countRow?.paidFen ?? 0),
    byProvider,
    appliedRange: range,
    appliedRangeLabel: range?.label ?? null,
  })
}
