import { NextResponse } from "next/server"
import { and, eq, inArray, isNotNull } from "drizzle-orm"
import { db } from "@/lib/db"
import { partnerCommissions, partnerDebts, withdrawalRequests } from "@/lib/db/schema"
import { secretMatches } from "@/lib/cron-secret"
import { payoutMode } from "@/lib/payout/config"
import { isWeChatPayConfigured, wechatTransferBatch } from "@/lib/wechat-pay"
import { pushNotice } from "@/lib/notices"
import { fmtFen } from "@/lib/partner-rules"
import {
  AWAITING_CONFIRM_WITHDRAW_MESSAGE,
  UNCERTAIN_WITHDRAW_REASON,
  classifyTransferBatchStatus,
  classifyTransferFailure,
  parseClaimedCommissionIds,
} from "@/lib/withdraw-safety"

/** 单次批处理最多出款多少笔：限额保证一次 cron 不会把当天额度一次性打空。 */
const BATCH_SIZE = 20

/**
 * T+1 批量出款（cron）。
 *
 * 只处理**已审核**的 pending 单（`handled_by` 非空）。审核有两种来源：
 *   · `PAYOUT_MODE=wechat` 且金额 ≤ `WITHDRAW_AUTO_APPROVE_FEN` → 下单时自动标记 `auto`
 *   · 管理员在后台点「通过审核」→ `handled_by` 落管理员 id
 *
 * `PAYOUT_MODE=review`（默认）时直接跳过：钱由管理员线下打款后点「标记已打款」，
 * 这条链路不碰微信接口，避免在商家转账权限还没开通时把单子卡进 processing。
 *
 * 失败处置沿用 lib/withdraw-safety 的判据：
 *   · 明确没发出去 / 微信明确拒绝 → 回滚佣金，单子 failed；
 *   · 结果未知（超时/5xx/验签失败）→ **绝不回滚**，单子 processing 等人工核对。
 *
 * 鉴权与 order-sweep 一致：fail-closed，`CRON_SECRET` 没配就拒绝一切请求，
 * 不接受任何查询参数。
 */
export async function POST(request: Request) {
  const expected = process.env.CRON_SECRET ?? ""
  if (!expected) {
    return NextResponse.json(
      { ok: false, code: "unconfigured", message: "CRON_SECRET 未配置，拒绝所有请求。" },
      { status: 503 },
    )
  }
  if (!secretMatches(request.headers.get("x-cron-secret"), expected)) {
    return NextResponse.json({ ok: false, code: "forbidden" }, { status: 403 })
  }

  const url = new URL(request.url)
  if ([...url.searchParams.keys()].length > 0) {
    return NextResponse.json(
      { ok: false, code: "params_not_allowed", message: "本接口不接受任何参数。" },
      { status: 400 },
    )
  }

  if (!db) return NextResponse.json({ ok: false, code: "db_unavailable" }, { status: 503 })

  const mode = payoutMode()
  if (mode !== "wechat") {
    return NextResponse.json({ ok: true, skipped: "mode", mode, processed: 0 })
  }
  if (!isWeChatPayConfigured()) {
    return NextResponse.json({ ok: false, code: "wechat_not_configured" }, { status: 503 })
  }

  const appId = process.env.WECHAT_PAY_APP_ID || process.env.WECHAT_APP_ID || ""

  const rows = await db
    .select({
      id: withdrawalRequests.id,
      partnerId: withdrawalRequests.partnerId,
      amount: withdrawalRequests.amount,
      openid: withdrawalRequests.wechatOpenid,
      outBatchNo: withdrawalRequests.partnerTradeNo,
      claimedCommissionIds: withdrawalRequests.claimedCommissionIds,
    })
    .from(withdrawalRequests)
    .where(and(eq(withdrawalRequests.status, "pending"), isNotNull(withdrawalRequests.handledBy)))
    .limit(BATCH_SIZE)

  let paid = 0
  let awaiting = 0
  let failed = 0
  let uncertain = 0

  for (const row of rows) {
    if (!row.openid || !row.outBatchNo) {
      // 缺 openid / 单号的脏数据不能进入打款：直接留 pending，等人工处理。
      console.warn("[payout-batch] 跳过缺少 openid 或单号的提现单:", row.id)
      continue
    }

    try {
      const { batchId, batchStatus } = await wechatTransferBatch({
        appId,
        outBatchNo: row.outBatchNo,
        openid: row.openid,
        amount: row.amount,
        remark: "推广佣金提现",
      })

      if (classifyTransferBatchStatus(batchStatus) === "completed") {
        await db
          .update(withdrawalRequests)
          .set({ status: "completed", wxTransferId: batchId ?? null, completedAt: new Date() })
          .where(eq(withdrawalRequests.id, row.id))
        paid++
        // 到账通知：钱相关，允许补一条短信（冷却/周上限见 lib/notices）。
        // 通知失败不能影响已完成的打款，只记日志。
        await pushNotice({
          userId: row.partnerId,
          kind: "withdraw_paid",
          title: "提现已到账",
          body: `${fmtFen(row.amount)} 已转入你的微信零钱，可在微信中提现至银行卡。`,
          link: "/home/partner",
          smsMoney: { type: "提现已到账", amountFen: row.amount },
        }).catch((e) => console.error("[payout-batch] 到账通知失败:", row.id, e))
      } else {
        await db
          .update(withdrawalRequests)
          .set({ status: "processing", wxTransferId: batchId ?? null, failReason: null })
          .where(eq(withdrawalRequests.id, row.id))
        awaiting++
        console.info("[payout-batch] 已受理待确认:", row.id, AWAITING_CONFIRM_WITHDRAW_MESSAGE)
      }
    } catch (e) {
      const reason = e instanceof Error ? e.message : String(e)

      if (classifyTransferFailure(e) === "uncertain") {
        // 结果未知：佣金保持 withdrawn，绝不回滚（回滚可能导致重复打款）
        await db
          .update(withdrawalRequests)
          .set({ status: "processing", failReason: UNCERTAIN_WITHDRAW_REASON })
          .where(eq(withdrawalRequests.id, row.id))
          .catch((err) => console.error("[payout-batch] CRITICAL: 待核对流水更新失败:", row.id, err))
        uncertain++
        console.error("[payout-batch] CRITICAL: 转账结果未知，待人工核对:", row.id, reason)
        continue
      }

      // 明确没打款：回滚本单占用的佣金与欠款抵扣
      const claimedIds = parseClaimedCommissionIds(row.claimedCommissionIds)
      try {
        await db.transaction(async (tx) => {
          await tx
            .update(withdrawalRequests)
            .set({ status: "failed", failReason: `出款失败：${reason}`.slice(0, 500) })
            .where(and(eq(withdrawalRequests.id, row.id), eq(withdrawalRequests.status, "pending")))

          if (claimedIds.length > 0) {
            await tx
              .update(partnerCommissions)
              .set({ status: "available" })
              .where(
                and(
                  eq(partnerCommissions.partnerId, row.partnerId),
                  eq(partnerCommissions.status, "withdrawn"),
                  inArray(partnerCommissions.id, claimedIds),
                ),
              )
          }
          await tx
            .update(partnerDebts)
            .set({ settledAt: null, settledWithdrawalId: null })
            .where(
              and(
                eq(partnerDebts.partnerId, row.partnerId),
                eq(partnerDebts.settledWithdrawalId, row.id),
              ),
            )
        })
      } catch (rollbackErr) {
        console.error("[payout-batch] CRITICAL: 回滚失败，需人工处理:", row.id, rollbackErr)
      }
      failed++
      await pushNotice({
        userId: row.partnerId,
        kind: "withdraw_failed",
        title: "提现未成功，余额已退回",
        body: `${fmtFen(row.amount)} 未完成转账，金额已退回可提现余额，可稍后重新申请。`,
        link: "/home/partner",
      }).catch((e) => console.error("[payout-batch] 失败通知发送失败:", row.id, e))
    }
  }

  return NextResponse.json({
    ok: true,
    mode,
    scanned: rows.length,
    paid,
    awaiting,
    failed,
    uncertain,
  })
}
