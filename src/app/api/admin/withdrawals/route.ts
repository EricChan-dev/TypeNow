import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { withdrawalRequests, users } from "@/lib/db/schema"
import { requireAdmin } from "@/lib/admin-auth"
import { parsePagination } from "@/lib/pagination"
import { maskPhone } from "@/lib/mask"
import { and, desc, eq, isNotNull, isNull, like, or, sql, type SQL } from "drizzle-orm"

/**
 * 后台「提现流水」列表（只读 + 人工核对标记）。
 *
 * 为什么需要它：`processing` 的意思是"转账请求发出去了、结果未知"
 * （超时 / 5xx / 应答验签失败，见 lib/withdraw-safety.ts）。这个状态必须有人
 * 登录微信商户平台核对，但此前 `withdrawal_requests` 在后台**零引用** ——
 * 只能靠登库 SELECT。这条链路上走的是真钱，缺后台等于永远靠人肉。
 *
 * 设计边界：
 *   · 列表**只读**：状态由真实打款结果决定，后台不能把 failed 改成 completed；
 *   · 唯一的写操作是"标记已人工核对"（handled_at / handled_note），
 *     它只记录核对动作与结论，不动资金状态。核对的结论如果能证明已到账/未到账，
 *     需要走单独的资金处置流程（当前尚未实现，见 docs 待办）。
 *
 * 筛选参数：
 *   status=processing|failed|completed|pending|all（默认 all，但按"待处理优先"排序）
 *   handled=0|1（未核对 / 已核对）
 *   q=批次号或手机号片段
 */
export async function GET(request: Request) {
  const auth = await requireAdmin()
  if (auth instanceof NextResponse) return auth
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const { searchParams } = new URL(request.url)
  const { pageSize, offset } = parsePagination(searchParams, 20)

  const conditions: SQL[] = []

  const rawStatus = (searchParams.get("status") ?? "").trim()
  const allowed = ["pending", "processing", "completed", "failed"] as const
  type WithdrawStatus = (typeof allowed)[number]
  const status = (allowed as readonly string[]).includes(rawStatus)
    ? (rawStatus as WithdrawStatus)
    : null
  if (status) conditions.push(eq(withdrawalRequests.status, status))

  const rawHandled = (searchParams.get("handled") ?? "").trim()
  if (rawHandled === "0") conditions.push(isNull(withdrawalRequests.handledAt))
  if (rawHandled === "1") conditions.push(isNotNull(withdrawalRequests.handledAt))

  const q = (searchParams.get("q") ?? "").trim()
  if (q) {
    const likeQ = `%${q}%`
    const cond = or(
      like(withdrawalRequests.partnerTradeNo, likeQ),
      like(withdrawalRequests.wxTransferId, likeQ),
      like(users.phone, likeQ),
    )
    if (cond) conditions.push(cond)
  }

  const where = conditions.length > 0 ? and(...conditions) : undefined

  // 待处理优先：待核对的（processing 且未标记）排最前，其余按时间倒序。
  // 用 SQL 表达式而不是前端排序：翻页时前端排序会导致同样的行重复/漏掉。
  const pendingFirst = sql`CASE
    WHEN ${withdrawalRequests.status} = 'processing' AND ${withdrawalRequests.handledAt} IS NULL THEN 0
    WHEN ${withdrawalRequests.status} = 'failed' AND ${withdrawalRequests.handledAt} IS NULL THEN 1
    ELSE 2 END`

  const rows = await db
    .select({
      id: withdrawalRequests.id,
      partnerId: withdrawalRequests.partnerId,
      amount: withdrawalRequests.amount,
      status: withdrawalRequests.status,
      failReason: withdrawalRequests.failReason,
      partnerTradeNo: withdrawalRequests.partnerTradeNo,
      wxTransferId: withdrawalRequests.wxTransferId,
      createdAt: withdrawalRequests.createdAt,
      completedAt: withdrawalRequests.completedAt,
      handledAt: withdrawalRequests.handledAt,
      handledNote: withdrawalRequests.handledNote,
      partnerName: users.name,
      partnerPhone: users.phone,
    })
    .from(withdrawalRequests)
    .leftJoin(users, eq(users.id, withdrawalRequests.partnerId))
    .where(where)
    .orderBy(pendingFirst, desc(withdrawalRequests.createdAt))
    .limit(pageSize)
    .offset(offset)

  const [{ total }] = await db
    .select({ total: sql<number>`count(*)` })
    .from(withdrawalRequests)
    .leftJoin(users, eq(users.id, withdrawalRequests.partnerId))
    .where(where)

  /** 顶部统计：让管理员一眼看到"还有几笔要核对"，而不是逐页翻。 */
  const [counts] = await db
    .select({
      pendingReview: sql<number>`sum(case when ${withdrawalRequests.status} = 'processing' and ${withdrawalRequests.handledAt} is null then 1 else 0 end)`,
      failedUnhandled: sql<number>`sum(case when ${withdrawalRequests.status} = 'failed' and ${withdrawalRequests.handledAt} is null then 1 else 0 end)`,
      completed: sql<number>`sum(case when ${withdrawalRequests.status} = 'completed' then 1 else 0 end)`,
      totalAmount: sql<number>`coalesce(sum(${withdrawalRequests.amount}), 0)`,
    })
    .from(withdrawalRequests)

  return NextResponse.json({
    data: rows.map((r) => ({
      ...r,
      partnerPhone: maskPhone(r.partnerPhone),
      // 前端要判断"待核对"就直接用它，避免两边各写一遍条件
      needsReview:
        (r.status === "processing" || r.status === "failed") && r.handledAt == null,
    })),
    total: Number(total ?? 0),
    summary: {
      pendingReview: Number(counts?.pendingReview ?? 0),
      failedUnhandled: Number(counts?.failedUnhandled ?? 0),
      completed: Number(counts?.completed ?? 0),
      totalAmount: Number(counts?.totalAmount ?? 0),
    },
  })
}
