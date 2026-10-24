import { NextResponse } from "next/server"
import { and, eq, isNotNull } from "drizzle-orm"
import { db } from "@/lib/db"
import { withdrawalRequests } from "@/lib/db/schema"
import { secretMatches } from "@/lib/cron-secret"
import { payoutMode } from "@/lib/payout/config"
import {
  executePendingWithdrawal,
  notifyFailed,
  notifyPaid,
  rollbackWithdrawal,
  transferConfig,
} from "@/lib/payout/execute"
import {
  cancelTransferBill,
  isWeChatPayConfigured,
  queryTransferBill,
  WechatPayError,
} from "@/lib/wechat-pay"
import { BILL_CONFIRM_STALE_MS, classifyTransferBillState } from "@/lib/withdraw-safety"

const BATCH_SIZE = 20
const RECONCILE_SIZE = 50

/**
 * 批量出款 / 查单收口（cron，每小时 :07）。
 *
 * 单笔的发起逻辑在 `src/lib/payout/execute.ts` —— 两条主动路径都是**同一个**函数：
 *   · 提现申请时自动审核通过 → 立即发起（即日结，见 api/partner/withdraw）；
 *   · 管理员点「审核通过」→ 立即发起（见 admin/withdrawals/[id]/decision）。
 *
 * 这个 cron 只做兜底：把当时没能发出去的单子（微信暂不可用、或审核发生在
 * `PAYOUT_MODE=review` 时期）重试一遍，并顺手核对待确认/处理中的单子。
 * 2026-11 从「每天 10:30」改成每小时，是为了让「即日结」在发起失败时
 * 仍能在当天完成，而不是等第二天。
 */
export async function POST(request: Request) {
  const expected = process.env.CRON_SECRET ?? ""
  if (!expected) return NextResponse.json({ ok: false, code: "unconfigured" }, { status: 503 })
  if (!secretMatches(request.headers.get("x-cron-secret"), expected)) {
    return NextResponse.json({ ok: false, code: "forbidden" }, { status: 403 })
  }
  const url = new URL(request.url)
  if ([...url.searchParams.keys()].length > 0) {
    return NextResponse.json({ ok: false, code: "params_not_allowed" }, { status: 400 })
  }
  if (!db) return NextResponse.json({ ok: false, code: "db_unavailable" }, { status: 503 })
  const mode = payoutMode()
  if (mode !== "wechat") return NextResponse.json({ ok: true, skipped: "mode", mode, processed: 0 })
  if (!isWeChatPayConfigured()) return NextResponse.json({ ok: false, code: "wechat_not_configured" }, { status: 503 })
  if (!transferConfig()) return NextResponse.json({ ok: false, code: "transfer_config_incomplete" }, { status: 503 })

  const pending = await db.select({
    id: withdrawalRequests.id, partnerId: withdrawalRequests.partnerId, amount: withdrawalRequests.amount,
    openid: withdrawalRequests.wechatOpenid, outBillNo: withdrawalRequests.outBillNo,
    claimedCommissionIds: withdrawalRequests.claimedCommissionIds,
  }).from(withdrawalRequests).where(
    and(eq(withdrawalRequests.status, "pending"), isNotNull(withdrawalRequests.handledBy)),
  ).limit(BATCH_SIZE)

  let paid = 0, awaiting = 0, failed = 0, uncertain = 0
  for (const row of pending) {
    const outcome = await executePendingWithdrawal(row)
    if (outcome.result === "paid") paid++
    else if (outcome.result === "awaiting") awaiting++
    else if (outcome.result === "failed") failed++
    else if (outcome.result === "uncertain") uncertain++
  }

  const processing = await db.select({
    id: withdrawalRequests.id, partnerId: withdrawalRequests.partnerId, amount: withdrawalRequests.amount,
    outBillNo: withdrawalRequests.outBillNo, claimedCommissionIds: withdrawalRequests.claimedCommissionIds,
    createdAt: withdrawalRequests.createdAt, wxTransferState: withdrawalRequests.wxTransferState,
  }).from(withdrawalRequests).where(
    and(eq(withdrawalRequests.status, "processing"), isNotNull(withdrawalRequests.outBillNo)),
  ).limit(RECONCILE_SIZE)

  for (const row of processing) {
    if (!row.outBillNo) continue
    try {
      const bill = await queryTransferBill(row.outBillNo)
      const verdict = classifyTransferBillState(bill.state)
      await db.update(withdrawalRequests).set({ wxTransferId: bill.transferBillNo || null, wxTransferState: bill.state, failReason: verdict === "failed_terminal" ? bill.failReason : null }).where(eq(withdrawalRequests.id, row.id))
      if (verdict === "completed") {
        await db.update(withdrawalRequests).set({ status: "completed", completedAt: new Date(), failReason: null }).where(and(eq(withdrawalRequests.id, row.id), eq(withdrawalRequests.status, "processing")))
        await notifyPaid(row.partnerId, row.amount); paid++
      } else if (verdict === "failed_terminal") {
        await rollbackWithdrawal({ ...row, failReason: `微信转账未成功：${bill.failReason || bill.state}` }, "processing")
        await notifyFailed(row.partnerId, row.amount); failed++
      } else if (bill.state === "WAIT_USER_CONFIRM" && Date.now() - row.createdAt.getTime() > BILL_CONFIRM_STALE_MS) {
        await cancelTransferBill(row.outBillNo).then((r) => db!.update(withdrawalRequests).set({ wxTransferState: r.state }).where(eq(withdrawalRequests.id, row.id))).catch((e) => console.warn("[payout-batch] 撤销待确认单失败:", row.id, e))
      }
    } catch (e) {
      // 查单 API 只保证最近 30 天；超过窗口的 404 不能证明没发起过，必须留 processing 人工核对。
      const withinQueryWindow = Date.now() - row.createdAt.getTime() <= 30 * 24 * 3600_000
      if (e instanceof WechatPayError && e.status === 404 && withinQueryWindow) {
        await rollbackWithdrawal({ ...row, failReason: "微信查不到该转账单" }, "processing")
        await notifyFailed(row.partnerId, row.amount); failed++
      } else {
        console.error("[payout-batch] 查单失败，保留 processing:", row.id, e)
        uncertain++
      }
    }
  }

  return NextResponse.json({ ok: true, mode, scanned: pending.length, reconciled: processing.length, paid, awaiting, failed, uncertain })
}
