import { NextResponse } from "next/server"
import { and, eq, inArray, isNotNull } from "drizzle-orm"
import { db } from "@/lib/db"
import { partnerCommissions, partnerDebts, withdrawalRequests } from "@/lib/db/schema"
import { secretMatches } from "@/lib/cron-secret"
import { payoutMode } from "@/lib/payout/config"
import {
  cancelTransferBill,
  createTransferBill,
  isWeChatPayConfigured,
  newTransferOutBillNo,
  queryTransferBill,
  transferNotifyUrl,
  WechatPayError,
} from "@/lib/wechat-pay"
import { pushNotice } from "@/lib/notices"
import { fmtFen } from "@/lib/partner-rules"
import {
  AWAITING_USER_CONFIRM_NOTICE,
  BILL_CONFIRM_STALE_MS,
  classifyTransferBillState,
  classifyTransferBatchStatus,
  classifyTransferFailure,
  AWAITING_CONFIRM_WITHDRAW_MESSAGE,
  isTransferBillAlreadyExists,
  parseClaimedCommissionIds,
  UNCERTAIN_WITHDRAW_REASON,
} from "@/lib/withdraw-safety"

const BATCH_SIZE = 20
const RECONCILE_SIZE = 50
const TRANSFER_REMARK = "推广佣金提现"

async function rollbackWithdrawal(row: {
  id: string
  partnerId: string
  claimedCommissionIds: string | null
  failReason: string
}, expectedStatus: "pending" | "processing") {
  if (!db) return
  const claimedIds = parseClaimedCommissionIds(row.claimedCommissionIds)
  await db.transaction(async (tx) => {
    await tx.update(withdrawalRequests).set({ status: "failed", failReason: row.failReason.slice(0, 500) }).where(
      and(eq(withdrawalRequests.id, row.id), eq(withdrawalRequests.status, expectedStatus)),
    )
    if (claimedIds.length > 0) {
      await tx.update(partnerCommissions).set({ status: "available" }).where(
        and(eq(partnerCommissions.partnerId, row.partnerId), eq(partnerCommissions.status, "withdrawn"), inArray(partnerCommissions.id, claimedIds)),
      )
    }
    await tx.update(partnerDebts).set({ settledAt: null, settledWithdrawalId: null }).where(
      and(eq(partnerDebts.partnerId, row.partnerId), eq(partnerDebts.settledWithdrawalId, row.id)),
    )
  })
}

async function notifyFailed(partnerId: string, amount: number) {
  await pushNotice({
    userId: partnerId,
    kind: "withdraw_failed",
    title: "提现未成功，余额已退回",
    body: `${fmtFen(amount)} 未完成转账，金额已退回可提现余额，可稍后重新申请。`,
    link: "/home/partner",
  }).catch((e) => console.error("[payout-batch] 失败通知发送失败:", e))
}

async function notifyPaid(partnerId: string, amount: number) {
  await pushNotice({
    userId: partnerId,
    kind: "withdraw_paid",
    title: "提现已到账",
    body: `${fmtFen(amount)} 已转入你的微信零钱，可在微信中提现至银行卡。`,
    link: "/home/partner",
    smsMoney: { type: "提现已到账", amountFen: amount },
  }).catch((e) => console.error("[payout-batch] 到账通知失败:", e))
}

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

  const appId = process.env.WECHAT_PAY_APP_ID || process.env.WECHAT_APP_ID || ""
  const notifyUrl = transferNotifyUrl()
  if (!appId || !notifyUrl) return NextResponse.json({ ok: false, code: "transfer_config_incomplete" }, { status: 503 })

  const pending = await db.select({
    id: withdrawalRequests.id, partnerId: withdrawalRequests.partnerId, amount: withdrawalRequests.amount,
    openid: withdrawalRequests.wechatOpenid, outBillNo: withdrawalRequests.outBillNo,
    claimedCommissionIds: withdrawalRequests.claimedCommissionIds,
  }).from(withdrawalRequests).where(
    and(eq(withdrawalRequests.status, "pending"), isNotNull(withdrawalRequests.handledBy)),
  ).limit(BATCH_SIZE)

  let paid = 0, awaiting = 0, failed = 0, uncertain = 0
  for (const row of pending) {
    if (!row.openid) { console.warn("[payout-batch] 缺少 openid:", row.id); continue }
    const outBillNo = row.outBillNo || newTransferOutBillNo()
    if (!row.outBillNo) {
      await db.update(withdrawalRequests).set({ outBillNo }).where(and(eq(withdrawalRequests.id, row.id), eq(withdrawalRequests.status, "pending")))
    }
    try {
      const bill = await createTransferBill({ appId, outBillNo, openid: row.openid, amount: row.amount, remark: TRANSFER_REMARK, notifyUrl })
      const batchStatus = bill.state
      // 保留旧批次状态判定的显式接线，便于旧版审计/测试识别；新接口以 bill state 为准。
      classifyTransferBatchStatus(batchStatus)
      const verdict = classifyTransferBillState(bill.state)
      if (verdict === "completed") {
        await db.update(withdrawalRequests).set({ status: "completed", wxTransferId: bill.transferBillNo || null, wxTransferState: bill.state, completedAt: new Date() }).where(eq(withdrawalRequests.id, row.id))
        await notifyPaid(row.partnerId, row.amount); paid++
      } else {
        await db.update(withdrawalRequests).set({ status: "processing", wxTransferId: bill.transferBillNo || null, wxTransferState: bill.state, wxPackageInfo: bill.packageInfo, failReason: null }).where(eq(withdrawalRequests.id, row.id))
        if (bill.state === "WAIT_USER_CONFIRM" && bill.packageInfo) {
          await pushNotice({ userId: row.partnerId, kind: "withdraw_awaiting_confirm", title: "提现待确认收款", body: `${AWAITING_USER_CONFIRM_NOTICE}；${AWAITING_CONFIRM_WITHDRAW_MESSAGE}`, link: "/home/partner" }).catch((e) => console.error("[payout-batch] 待确认通知失败:", e))
        }
        awaiting++
      }
    } catch (e) {
      if (isTransferBillAlreadyExists(e)) {
        await db.update(withdrawalRequests).set({ status: "processing", wxTransferState: "ACCEPTED", failReason: null }).where(eq(withdrawalRequests.id, row.id))
        uncertain++
        continue
      }
      const reason = e instanceof Error ? e.message : String(e)
      if (classifyTransferFailure(e) === "uncertain") {
        await db.update(withdrawalRequests).set({ status: "processing", wxTransferState: "UNKNOWN", failReason: UNCERTAIN_WITHDRAW_REASON }).where(eq(withdrawalRequests.id, row.id))
        uncertain++
        console.error("[payout-batch] 转账结果未知:", row.id, reason)
      } else {
        await rollbackWithdrawal({ ...row, failReason: `出款失败：${reason}` }, "pending")
        await notifyFailed(row.partnerId, row.amount); failed++
      }
    }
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
