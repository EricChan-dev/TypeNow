import { NextResponse } from "next/server"
import { and, asc, eq, inArray, isNull, or } from "drizzle-orm"
import { affectedRows } from "@/lib/db/affected-rows"
import { db } from "@/lib/db"
import { withdrawalTransfers } from "@/lib/db/schema"
import { secretMatches } from "@/lib/cron-secret"
import { payoutMode, payoutModeAllows } from "@/lib/payout/config"
import { loadChannelConfig } from "@/lib/channel-config"
import { toShanghaiDateStr } from "@/lib/practice-stats"
import { payoutChannelReady, settleWithdrawalById } from "@/lib/payout/execute"
import { claimDueBatch, runPayoutBatch, refreshProcessingPayoutBatches, resumeUnstartedBatchMembers } from "@/lib/payout/batch"
import { cancelTransferBill, queryTransferBill } from "@/lib/wechat-pay"
import {
  getPayoutProviderAdapter,
  type PayoutProvider,
} from "@/lib/payout/provider-adapter"
import { BILL_CONFIRM_STALE_MS } from "@/lib/withdraw-safety"
import {
  aggregateTransferBills,
  hasInFlightBill,
  isTerminalFailure,
  type TransferBillRow,
} from "@/lib/payout/split-state"
import { fmtFen } from "@/lib/partner-rules"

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
  const channelConfig = loadChannelConfig()
  const todayShanghai = toShanghaiDateStr()
  let pendingCount = 0
  let paid = 0, awaiting = 0, failed = 0, uncertain = 0, partial = 0

  // New submissions are independently gated from reconciliation. A disabled
  // channel must still reconcile transfers already accepted by the provider.
  //
  // 两个通道各自独立判断、独立批次（payout_batches 的唯一键是 batch_date+provider）：
  // 微信被关掉时，支付宝单子还要照常出款，不能因为一个通道失败就整体跳过。
  const submitProviders: PayoutProvider[] = (["wechat", "alipay"] as const).filter((provider) => {
    const enabled =
      provider === "wechat" ? channelConfig.payoutWechatEnabled : channelConfig.payoutAlipayEnabled
    return enabled && payoutModeAllows(provider) && payoutChannelReady(provider)
  })

  for (const provider of submitProviders) {
    const recovered = await resumeUnstartedBatchMembers(new Date(), provider)
    pendingCount += recovered.length
    for (const outcome of recovered) {
      if (outcome.result === "paid") paid++
      else if (outcome.result === "awaiting") awaiting++
      else if (outcome.result === "failed") failed++
      else if (outcome.result === "partial") partial++
      else uncertain++
    }
    // One immutable batch per channel/day. Late approvals from older dates
    // join today's open batch; if already claimed, they wait for tomorrow.
    const claimed = await claimDueBatch(todayShanghai, provider)
    if (claimed) {
      pendingCount += claimed.totalCount
      const outcomes = await runPayoutBatch(claimed)
      for (const outcome of outcomes) {
        if (outcome.result === "paid") paid++
        else if (outcome.result === "awaiting") awaiting++
        else if (outcome.result === "failed") failed++
        else if (outcome.result === "uncertain") uncertain++
        else if (outcome.result === "partial") partial++
      }
    }
  }

  // ── 阶段 B：逐笔查在飞的转账单 ────────────────────────────────────────────
  //
  // 空状态也可能是请求已受理但保存回执前进程退出，必须按原单号查询。
  // 查询不存在不等于确定未出款；本路径不重发、不据此退回余额。
  const inFlightStates = ["ACCEPTED", "PROCESSING", "TRANSFERING", "UNKNOWN", "WAIT_USER_CONFIRM"]
  const openBills = await db.select({
    id: withdrawalTransfers.id,
    withdrawalId: withdrawalTransfers.withdrawalId,
    outBillNo: withdrawalTransfers.outBillNo,
    state: withdrawalTransfers.state,
    provider: withdrawalTransfers.provider,
    createdAt: withdrawalTransfers.createdAt,
  }).from(withdrawalTransfers).where(
    or(inArray(withdrawalTransfers.state, inFlightStates), eq(withdrawalTransfers.state, ""), isNull(withdrawalTransfers.state)),
  ).orderBy(asc(withdrawalTransfers.updatedAt)).limit(RECONCILE_SIZE)

  const touchedWithdrawals = new Set<string>()
  const unresolvedWithdrawals = new Set<string>()

  for (const bill of openBills) {
    touchedWithdrawals.add(bill.withdrawalId)
    const provider = (bill.provider ?? "wechat") as PayoutProvider
    try {
      // 按子单自己的通道查单：父单 provider 被人工改过也不会查错接口
      const found =
        provider === "alipay"
          ? await getPayoutProviderAdapter("alipay").query(bill.outBillNo)
          : await queryTransferBill(bill.outBillNo)
      const updated = await db.update(withdrawalTransfers).set({
        /**
         * 支付宝查单返回 `NOT_EXIST`（「支付宝那边没有这笔转账单」）时写回空态：
         * 空态 = 可重发。留着 PROCESSING 会让子单永远算「在途」，之后任何重试
         * 都会被 hasInFlightBill 跳过 —— 后台显示审核通过，实际一个接口都没发。
         * 重发是安全的：`out_biz_no` 是幂等的，真发出去过的话支付宝会拒绝重复单。
         */
        state: found.state === "NOT_EXIST" ? "" : found.state,
        wxTransferId: found.transferBillNo || null,
        failReason: isTerminalFailure(found.state) ? found.failReason : null,
      }).where(and(
        eq(withdrawalTransfers.id, bill.id),
        bill.state === null ? isNull(withdrawalTransfers.state) : eq(withdrawalTransfers.state, bill.state),
      ))
      if (affectedRows(updated) === 0) {
        // A callback or another worker won; do not overwrite or cancel its result.
        unresolvedWithdrawals.add(bill.withdrawalId)
        continue
      }

      // 用户确认模式下超过时限还没确认的单子主动撤销，把资金退回运营账户 ——
      // 但**只撤这一笔**，同批其他笔不受影响。
      // 只有微信有「用户确认收款」这一步；支付宝发起即入账，没有可撤销的待确认态
      if (provider === "wechat" && found.state === "WAIT_USER_CONFIRM" && Date.now() - bill.createdAt.getTime() > BILL_CONFIRM_STALE_MS) {
        await cancelTransferBill(bill.outBillNo)
          .then((r) => db!.update(withdrawalTransfers).set({ state: r.state }).where(and(
            eq(withdrawalTransfers.id, bill.id),
            eq(withdrawalTransfers.state, "WAIT_USER_CONFIRM"),
          )))
          .catch((e) => console.warn("[payout-batch] 撤销待确认子单失败:", bill.outBillNo, e))
      }
    } catch (e) {
      // 404 may race an in-flight create or reflect the provider's query window.
      // It is not a terminal transfer result and must never trigger a refund.
      console.warn("[payout-batch] 查单未确认，保留原状态", { billId: bill.id })
      uncertain++
      touchedWithdrawals.delete(bill.withdrawalId)
      unresolvedWithdrawals.add(bill.withdrawalId)
    } finally {
      // Rotate attempted bills even on 404/network errors so the oldest 50
      // cannot permanently starve later bills. Never change financial state.
      await db.update(withdrawalTransfers).set({ updatedAt: new Date() })
        .where(eq(withdrawalTransfers.id, bill.id))
    }
  }

  // ── 阶段 C：把受影响提现单的聚合结论写回父单（判定只有一份实现）────────────
  for (const withdrawalId of touchedWithdrawals) {
    // A later successful sibling query must not erase an earlier uncertainty.
    if (unresolvedWithdrawals.has(withdrawalId)) continue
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

  // New-outbound switches must not freeze financial reconciliation.
  await refreshProcessingPayoutBatches()

  return NextResponse.json({
    ok: true, mode,
    providers: submitProviders,
    scanned: pendingCount,
    reconciled: openBills.length,
    paid, awaiting, failed, uncertain, partial,
  })
}
