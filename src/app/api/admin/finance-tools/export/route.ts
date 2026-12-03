import { NextResponse } from "next/server"
import { and, desc, eq, gte, lt, or } from "drizzle-orm"
import { db } from "@/lib/db"
import {
  adminAuditLogs,
  financeSettlementRecords,
  partnerCommissions,
  paymentOrders,
  paymentRefunds,
  withdrawalRequests,
  withdrawalTransfers,
} from "@/lib/db/schema"
import { requireAdmin } from "@/lib/admin-auth"
import { logAdminAction } from "@/lib/admin-audit"
import { formatAdminTime } from "@/lib/admin-time"
import { FINANCE_EXPORT_MAX_ROWS, monthWindow, toCsv, type ExportRow } from "@/lib/finance-tools"

const KINDS = ["orders", "refunds", "commissions", "withdrawals", "transfers", "settlements", "audit"] as const
type Kind = (typeof KINDS)[number]

function fmtCsvTime(value: Date | string | null | undefined): string {
  return value ? formatAdminTime(value) : ""
}

function csvResponse(period: string, kind: Kind, headers: readonly string[], rows: readonly ExportRow[]) {
  const csv = toCsv(headers, rows)
  return new NextResponse(`\uFEFF${csv}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="finance-${kind}-${period}.csv"`,
      "Cache-Control": "no-store",
    },
  })
}

function tooMany(rows: readonly unknown[]) {
  return rows.length > FINANCE_EXPORT_MAX_ROWS
}

export async function GET(request: Request) {
  const auth = await requireAdmin()
  if (auth instanceof NextResponse) return auth
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })
  const params = new URL(request.url).searchParams
  const period = params.get("period") ?? ""
  const kind = params.get("kind") as Kind
  const window = monthWindow(period)
  if (!window) return NextResponse.json({ error: "period must be YYYY-MM" }, { status: 400 })
  if (!KINDS.includes(kind)) {
    return NextResponse.json(
      { error: "kind must be orders, refunds, commissions, withdrawals, transfers, settlements, or audit" },
      { status: 400 },
    )
  }
  const range = (column: Parameters<typeof gte>[0]) => and(gte(column, window.start), lt(column, window.end))
  let headers: string[]
  let rows: ExportRow[]

  if (kind === "orders") {
    const data = await db
      .select({
        outTradeNo: paymentOrders.outTradeNo,
        transactionId: paymentOrders.transactionId,
        provider: paymentOrders.provider,
        paymentChannel: paymentOrders.paymentChannel,
        plan: paymentOrders.plan,
        amountFen: paymentOrders.amount,
        status: paymentOrders.status,
        paidAt: paymentOrders.paidAt,
        createdAt: paymentOrders.createdAt,
      })
      .from(paymentOrders)
      .where(range(paymentOrders.paidAt))
      .orderBy(desc(paymentOrders.paidAt))
      .limit(FINANCE_EXPORT_MAX_ROWS + 1)
    headers = ["outTradeNo", "transactionId", "provider", "paymentChannel", "plan", "amountFen", "status", "paidAt", "createdAt"]
    rows = data.map((r) => ({ ...r, paidAt: fmtCsvTime(r.paidAt), createdAt: fmtCsvTime(r.createdAt) }))
  } else if (kind === "refunds") {
    const data = await db
      .select({
        id: paymentRefunds.id,
        orderId: paymentRefunds.orderId,
        outRefundNo: paymentRefunds.outRefundNo,
        wxRefundId: paymentRefunds.wxRefundId,
        amountFen: paymentRefunds.amount,
        status: paymentRefunds.status,
        reason: paymentRefunds.reason,
        operatorId: paymentRefunds.operatorId,
        createdAt: paymentRefunds.createdAt,
        updatedAt: paymentRefunds.updatedAt,
      })
      .from(paymentRefunds)
      .where(range(paymentRefunds.createdAt))
      .orderBy(desc(paymentRefunds.createdAt))
      .limit(FINANCE_EXPORT_MAX_ROWS + 1)
    headers = ["id", "orderId", "outRefundNo", "wxRefundId", "amountFen", "status", "reason", "operatorId", "createdAt", "updatedAt"]
    rows = data.map((r) => ({ ...r, createdAt: fmtCsvTime(r.createdAt), updatedAt: fmtCsvTime(r.updatedAt) }))
  } else if (kind === "commissions") {
    const data = await db
      .select({
        id: partnerCommissions.id,
        partnerId: partnerCommissions.partnerId,
        orderId: partnerCommissions.orderId,
        referredUserId: partnerCommissions.referredUserId,
        grossAmountFen: partnerCommissions.grossAmount,
        commissionAmountFen: partnerCommissions.commissionAmount,
        rate: partnerCommissions.rate,
        commissionType: partnerCommissions.commissionType,
        status: partnerCommissions.status,
        createdAt: partnerCommissions.createdAt,
      })
      .from(partnerCommissions)
      .where(range(partnerCommissions.createdAt))
      .orderBy(desc(partnerCommissions.createdAt))
      .limit(FINANCE_EXPORT_MAX_ROWS + 1)
    headers = ["id", "partnerId", "orderId", "referredUserId", "grossAmountFen", "commissionAmountFen", "rate", "commissionType", "status", "createdAt"]
    rows = data.map((r) => ({ ...r, createdAt: fmtCsvTime(r.createdAt) }))
  } else if (kind === "withdrawals") {
    const data = await db
      .select({
        id: withdrawalRequests.id,
        partnerId: withdrawalRequests.partnerId,
        payoutProvider: withdrawalRequests.payoutProvider,
        amountFen: withdrawalRequests.amount,
        outBillNo: withdrawalRequests.outBillNo,
        partnerTradeNo: withdrawalRequests.partnerTradeNo,
        transferId: withdrawalRequests.wxTransferId,
        transferState: withdrawalRequests.wxTransferState,
        status: withdrawalRequests.status,
        failReason: withdrawalRequests.failReason,
        createdAt: withdrawalRequests.createdAt,
        completedAt: withdrawalRequests.completedAt,
      })
      .from(withdrawalRequests)
      .where(or(range(withdrawalRequests.createdAt), range(withdrawalRequests.completedAt)))
      .orderBy(desc(withdrawalRequests.createdAt))
      .limit(FINANCE_EXPORT_MAX_ROWS + 1)
    headers = [
      "id",
      "partnerId",
      "payoutProvider",
      "amountFen",
      "outBillNo",
      "partnerTradeNo",
      "transferId",
      "transferState",
      "status",
      "failReason",
      "createdAt",
      "completedAt",
    ]
    rows = data.map((r) => ({
      ...r,
      createdAt: fmtCsvTime(r.createdAt),
      completedAt: fmtCsvTime(r.completedAt),
    }))
  } else if (kind === "transfers") {
    const data = await db
      .select({
        id: withdrawalTransfers.id,
        withdrawalId: withdrawalTransfers.withdrawalId,
        seq: withdrawalTransfers.seq,
        outBillNo: withdrawalTransfers.outBillNo,
        amountFen: withdrawalTransfers.amount,
        state: withdrawalTransfers.state,
        wxTransferId: withdrawalTransfers.wxTransferId,
        failReason: withdrawalTransfers.failReason,
        createdAt: withdrawalTransfers.createdAt,
        updatedAt: withdrawalTransfers.updatedAt,
      })
      .from(withdrawalTransfers)
      .where(range(withdrawalTransfers.createdAt))
      .orderBy(desc(withdrawalTransfers.createdAt))
      .limit(FINANCE_EXPORT_MAX_ROWS + 1)
    headers = ["id", "withdrawalId", "seq", "outBillNo", "amountFen", "state", "wxTransferId", "failReason", "createdAt", "updatedAt"]
    rows = data.map((r) => ({ ...r, createdAt: fmtCsvTime(r.createdAt), updatedAt: fmtCsvTime(r.updatedAt) }))
  } else if (kind === "settlements") {
    const data = await db
      .select({
        id: financeSettlementRecords.id,
        withdrawalId: financeSettlementRecords.withdrawalId,
        partnerId: financeSettlementRecords.partnerId,
        recipientType: financeSettlementRecords.recipientType,
        period: financeSettlementRecords.period,
        grossFen: financeSettlementRecords.grossFen,
        taxFen: financeSettlementRecords.taxFen,
        netFen: financeSettlementRecords.netFen,
        evidenceRef: financeSettlementRecords.evidenceRef,
        filingRef: financeSettlementRecords.filingRef,
        status: financeSettlementRecords.status,
        revision: financeSettlementRecords.revision,
        updatedBy: financeSettlementRecords.updatedBy,
        createdAt: financeSettlementRecords.createdAt,
        updatedAt: financeSettlementRecords.updatedAt,
      })
      .from(financeSettlementRecords)
      .where(eq(financeSettlementRecords.period, period))
      .orderBy(desc(financeSettlementRecords.updatedAt))
      .limit(FINANCE_EXPORT_MAX_ROWS + 1)
    headers = [
      "id",
      "withdrawalId",
      "partnerId",
      "recipientType",
      "period",
      "grossFen",
      "taxFen",
      "netFen",
      "evidenceRef",
      "filingRef",
      "status",
      "revision",
      "updatedBy",
      "createdAt",
      "updatedAt",
    ]
    rows = data.map((r) => ({ ...r, createdAt: fmtCsvTime(r.createdAt), updatedAt: fmtCsvTime(r.updatedAt) }))
  } else {
    const data = await db
      .select({
        id: adminAuditLogs.id,
        adminId: adminAuditLogs.adminId,
        adminLabel: adminAuditLogs.adminLabel,
        action: adminAuditLogs.action,
        targetType: adminAuditLogs.targetType,
        targetId: adminAuditLogs.targetId,
        targetLabel: adminAuditLogs.targetLabel,
        detail: adminAuditLogs.detail,
        ip: adminAuditLogs.ip,
        createdAt: adminAuditLogs.createdAt,
      })
      .from(adminAuditLogs)
      .where(range(adminAuditLogs.createdAt))
      .orderBy(desc(adminAuditLogs.createdAt))
      .limit(FINANCE_EXPORT_MAX_ROWS + 1)
    headers = ["id", "adminId", "adminLabel", "action", "targetType", "targetId", "targetLabel", "detail", "ip", "createdAt"]
    rows = data.map((r) => ({
      ...r,
      detail: r.detail ? JSON.stringify(r.detail) : "",
      createdAt: fmtCsvTime(r.createdAt),
    }))
  }

  if (tooMany(rows)) {
    return NextResponse.json({ error: `数据超过 ${FINANCE_EXPORT_MAX_ROWS} 行，请按更小范围导出` }, { status: 413 })
  }

  await logAdminAction(
    auth,
    {
      action: "finance_export",
      targetType: "finance",
      targetId: period,
      targetLabel: `${kind} (${period})`,
      detail: { kind, period, rows: rows.length },
    },
    request,
  )

  return csvResponse(period, kind, headers, rows)
}
