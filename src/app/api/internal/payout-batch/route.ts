import { NextResponse } from "next/server"
import { and, asc, eq, inArray, isNotNull } from "drizzle-orm"
import { db } from "@/lib/db"
import { withdrawalRequests, withdrawalTransfers } from "@/lib/db/schema"
import { secretMatches } from "@/lib/cron-secret"
import { payoutMode } from "@/lib/payout/config"
import {
  executePendingWithdrawal,
  settleWithdrawalById,
  transferConfig,
} from "@/lib/payout/execute"
import {
  cancelTransferBill,
  isWeChatPayConfigured,
  queryTransferBill,
  WechatPayError,
} from "@/lib/wechat-pay"
import { BILL_CONFIRM_STALE_MS } from "@/lib/withdraw-safety"
import {
  aggregateTransferBills,
  hasInFlightBill,
  isTerminalFailure,
  type TransferBillRow,
} from "@/lib/payout/split-state"
import { fmtFen } from "@/lib/partner-rules"

const BATCH_SIZE = 20
const RECONCILE_SIZE = 50

/**
 * 批量出款 / 查单收口（cron，每小时 :07）。
 *
 * 单笔的发起逻辑在 `src/lib/payout/execute.ts` —— 两条主动路径都是**同一个**函数：
 *   · 提现申请时自动审核通过 → 立即发起（即日结，见 api/partner/withdraw）；
 *   · 管理员点「审核通过」→ 立即发起（见 admin/withdrawals/[id]/decision）。
 *
 * 这个 cron 只做兜底：把当时没能发出去的单子重试一遍，并核对在飞的转账单。
 * 2026-11 从「每天 10:30」改成每小时，是为了让「即日结」在发起失败时
 * 仍能在当天完成，而不是等第二天。
 *
 * ── 2026-11：查单粒度从「父单」下沉到「子单」──────────────────────────────
 *
 * 一笔提现可能拆成多笔转账单，父单的 out_bill_no 只代表其中一笔。所以收口必须
 * 逐笔查：任一笔还在飞就不能结案，任一笔终态失败就要转人工（差额没人补）。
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

  // ── 阶段 A：已审核但还没发出去（或上次明确失败）的提现单，重试发起 ─────────
  const pending = await db.select({
    id: withdrawalRequests.id, partnerId: withdrawalRequests.partnerId, amount: withdrawalRequests.amount,
    openid: withdrawalRequests.wechatOpenid, outBillNo: withdrawalRequests.outBillNo,
    claimedCommissionIds: withdrawalRequests.claimedCommissionIds,
  }).from(withdrawalRequests).where(
    and(eq(withdrawalRequests.status, "pending"), isNotNull(withdrawalRequests.handledBy)),
  ).limit(BATCH_SIZE)

  let paid = 0, awaiting = 0, failed = 0, uncertain = 0, partial = 0
  for (const row of pending) {
    const outcome = await executePendingWithdrawal(row)
    if (outcome.result === "paid") paid++
    else if (outcome.result === "awaiting") awaiting++
    else if (outcome.result === "failed") failed++
    else if (outcome.result === "uncertain") uncertain++
    else if (outcome.result === "partial") partial++
  }

  // ── 阶段 B：逐笔查在飞的转账单 ────────────────────────────────────────────
  //
  // 只查"已被微信受理、还没到终态"的笔（ACCEPTED/PROCESSING/TRANSFERING/UNKNOWN/
  // WAIT_USER_CONFIRM）。state 为空的笔表示"从没被受理"（明确 4xx），查它只会拿到
  // 404，交给阶段 A 用原单号重试即可。
  const inFlightStates = ["ACCEPTED", "PROCESSING", "TRANSFERING", "UNKNOWN", "WAIT_USER_CONFIRM"]
  const openBills = await db.select({
    id: withdrawalTransfers.id,
    withdrawalId: withdrawalTransfers.withdrawalId,
    outBillNo: withdrawalTransfers.outBillNo,
    state: withdrawalTransfers.state,
    createdAt: withdrawalTransfers.createdAt,
  }).from(withdrawalTransfers).where(
    inArray(withdrawalTransfers.state, inFlightStates),
  ).orderBy(asc(withdrawalTransfers.updatedAt)).limit(RECONCILE_SIZE)

  const touchedWithdrawals = new Set<string>()

  for (const bill of openBills) {
    touchedWithdrawals.add(bill.withdrawalId)
    try {
      const found = await queryTransferBill(bill.outBillNo)
      await db.update(withdrawalTransfers).set({
        state: found.state,
        wxTransferId: found.transferBillNo || null,
        failReason: isTerminalFailure(found.state) ? found.failReason : null,
      }).where(eq(withdrawalTransfers.id, bill.id))

      // 用户确认模式下超过时限还没确认的单子主动撤销，把资金退回运营账户 ——
      // 但**只撤这一笔**，同批其他笔不受影响。
      if (found.state === "WAIT_USER_CONFIRM" && Date.now() - bill.createdAt.getTime() > BILL_CONFIRM_STALE_MS) {
        await cancelTransferBill(bill.outBillNo)
          .then((r) => db!.update(withdrawalTransfers).set({ state: r.state }).where(eq(withdrawalTransfers.id, bill.id)))
          .catch((e) => console.warn("[payout-batch] 撤销待确认子单失败:", bill.outBillNo, e))
      }
    } catch (e) {
      // 查单 API 只保证最近 30 天；窗口内的 404 说明这一笔根本没建（可以按失败处理），
      // 超出窗口的 404 不能证明没发起过 —— 留给人工核对，绝不自动回滚。
      const withinWindow = Date.now() - bill.createdAt.getTime() <= 30 * 24 * 3600_000
      if (e instanceof WechatPayError && e.status === 404 && withinWindow) {
        await db.update(withdrawalTransfers).set({
          state: "FAIL",
          failReason: "微信查不到该转账单",
        }).where(eq(withdrawalTransfers.id, bill.id))
      } else {
        console.error("[payout-batch] 查子单失败，保留原状态:", bill.outBillNo, e)
        uncertain++
        touchedWithdrawals.delete(bill.withdrawalId)
      }
    }
  }

  // ── 阶段 C：把受影响提现单的聚合结论写回父单（判定只有一份实现）────────────
  for (const withdrawalId of touchedWithdrawals) {
    const bills: TransferBillRow[] = await db.select({
      seq: withdrawalTransfers.seq,
      outBillNo: withdrawalTransfers.outBillNo,
      amount: withdrawalTransfers.amount,
      state: withdrawalTransfers.state,
    }).from(withdrawalTransfers).where(eq(withdrawalTransfers.withdrawalId, withdrawalId)).orderBy(asc(withdrawalTransfers.seq))

    const agg = aggregateTransferBills(bills)
    // 还有在飞的笔：本轮不下结论，下一轮再说（避免"半截到账"被误结案）
    if (hasInFlightBill(bills) && agg.kind === "pending") continue

    await settleWithdrawalById(withdrawalId)

    // 只有"终态失败"才通知用户钱退回去了；部分失败留给人工，不发容易误导的通知
    if (agg.kind === "completed") paid++
    else if (agg.kind === "needs_manual") {
      if (agg.paidFen === 0) {
        // 全部子单失败：settle 已整单回滚并通知用户，这里只计数
        failed++
      } else {
        partial++
        console.warn(
          "[payout-batch] 部分转账失败，已转人工：",
          withdrawalId,
          `已到账 ${fmtFen(agg.paidFen)} / 失败 ${fmtFen(agg.failedFen)}`,
        )
      }
    }
  }

  return NextResponse.json({
    ok: true, mode,
    scanned: pending.length,
    reconciled: openBills.length,
    paid, awaiting, failed, uncertain, partial,
  })
}
