import { NextResponse } from "next/server"
import { and, asc, eq, isNull, lt, or } from "drizzle-orm"
import { db } from "@/lib/db"
import { financeSettlementRecords, withdrawalRequests } from "@/lib/db/schema"
import { requireAdmin } from "@/lib/admin-auth"

/** 只读异常扫描：不重试打款，不据时间推断钱是否已出去。 */
export async function GET() {
  const auth = await requireAdmin()
  if (auth instanceof NextResponse) return auth
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })
  const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000)
  const rows = await db
    .select({
      id: withdrawalRequests.id,
      amount: withdrawalRequests.amount,
      status: withdrawalRequests.status,
      payoutProvider: withdrawalRequests.payoutProvider,
      partnerTradeNo: withdrawalRequests.partnerTradeNo,
      outBillNo: withdrawalRequests.outBillNo,
      createdAt: withdrawalRequests.createdAt,
      settlementId: financeSettlementRecords.id,
    })
    .from(withdrawalRequests)
    .leftJoin(financeSettlementRecords, eq(financeSettlementRecords.withdrawalId, withdrawalRequests.id))
    .where(
      or(
        and(eq(withdrawalRequests.status, "processing"), lt(withdrawalRequests.createdAt, cutoff)),
        and(eq(withdrawalRequests.status, "pending"), lt(withdrawalRequests.createdAt, cutoff)),
        and(eq(withdrawalRequests.status, "failed"), isNull(withdrawalRequests.handledAt)),
        and(eq(withdrawalRequests.status, "completed"), isNull(financeSettlementRecords.id)),
      ),
    )
    .orderBy(asc(withdrawalRequests.createdAt), asc(withdrawalRequests.id))
    .limit(201)

  const data = rows.slice(0, 200).map((row) => ({
    ...row,
    reason:
      row.status === "completed"
        ? "已出款但未建立结算档案"
        : row.status === "failed"
          ? "失败且未标记人工处理"
          : "超过24小时待处理，请查单勿重复打款",
  }))

  return NextResponse.json(
    { data, truncated: rows.length > 200, checkedAt: new Date().toISOString() },
    { headers: { "Cache-Control": "no-store" } },
  )
}
