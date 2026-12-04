import { NextResponse } from "next/server"
import { and, eq, inArray, isNull } from "drizzle-orm"
import { db } from "@/lib/db"
import { partnerCommissions, partnerDebts, withdrawalRequests } from "@/lib/db/schema"
import { requireAdmin } from "@/lib/admin-auth"
import { logAdminAction } from "@/lib/admin-audit"
import { affectedRows } from "@/lib/db/affected-rows"
import { pushNotice } from "@/lib/notices"
import { fmtFen } from "@/lib/partner-rules"
import { payoutModeAllows } from "@/lib/payout/config"
import { executePendingWithdrawal, payoutChannelReady } from "@/lib/payout/execute"
import { parseClaimedCommissionIds } from "@/lib/withdraw-safety"
import { notifyWithdrawFailed } from "@/lib/oa-notify"
import { trustedRequestOrigin } from "@/lib/request-origin"
import { notifyPaid } from "@/lib/payout/execute"
import { loadChannelConfig } from "@/lib/channel-config"

/**
 * 提现审核（pending 单的三个去向）。
 *
 * 为什么需要它：新的提现流程只落 pending 单，不直接打款。钱要出去，
 * 必须先有人明确说「这一笔可以打」。三个动作：
 *
 *   · approve    → 通过审核，`handled_by` 落管理员 id，等批量出款任务处理
 *     （`PAYOUT_MODE=wechat`）或由管理员手动打款后点 mark_paid。
 *   · reject     → 驳回：按 `claimed_commission_ids` 精确回滚佣金、撤销欠款抵扣，
 *     单据置 failed。备注必填（这是用户能看到的原因）。
 *   · mark_paid  → 管理员已经手动打款（银行/微信转账），单据置 completed。
 *     备注必填，用作审计依据 —— 这是唯一一处「没有微信回执也承认到账」的入口。
 *
 * 状态机边界：只接受 `pending`。processing 的收口走 `/dispose`（结果未知的人工结论），
 * completed/failed 是终态，不允许在这里改。所有更新都带 `status='pending'` 条件
 * 并检查 affectedRows，两个管理员同时点只有一个成功。
 */
type Decision = "approve" | "reject" | "mark_paid"

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin()
  if (auth instanceof NextResponse) return auth
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const { id } = await params
  if (!id) return NextResponse.json({ error: "缺少 id" }, { status: 400 })

  let body: { action?: string; note?: string }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 })
  }

  const action = body.action as Decision
  if (action !== "approve" && action !== "reject" && action !== "mark_paid") {
    return NextResponse.json(
      { error: "action 必须是 approve / reject / mark_paid" },
      { status: 400 },
    )
  }
  const note = (body.note ?? "").trim().slice(0, 255)
  if (action !== "approve" && !note) {
    return NextResponse.json({ error: "驳回或标记已打款都必须填写备注" }, { status: 422 })
  }

  const [row] = await db
    .select({
      id: withdrawalRequests.id,
      partnerId: withdrawalRequests.partnerId,
      amount: withdrawalRequests.amount,
      status: withdrawalRequests.status,
      payoutBatchId: withdrawalRequests.payoutBatchId,
      outBillNo: withdrawalRequests.outBillNo,
      claimedCommissionIds: withdrawalRequests.claimedCommissionIds,
      payoutProvider: withdrawalRequests.payoutProvider,
    })
    .from(withdrawalRequests)
    .where(eq(withdrawalRequests.id, id))
    .limit(1)
  if (!row) return NextResponse.json({ error: "记录不存在" }, { status: 404 })
  if (row.status !== "pending") {
    return NextResponse.json(
      { error: "只有待审核（pending）的提现单可以审核" },
      { status: 409 },
    )
  }
  if (row.payoutBatchId) {
    return NextResponse.json(
      { error: "该提现已进入出款批次，不能再人工驳回或标记到账" },
      { status: 409 },
    )
  }

  const database = db

  if (action === "reject") {
    const claimedIds = parseClaimedCommissionIds(row.claimedCommissionIds)
    if (claimedIds.length === 0) {
      return NextResponse.json(
        { error: "该单缺少佣金占用记录，无法自动回滚，请人工在佣金表处理后更新本单" },
        { status: 422 },
      )
    }

    try {
      await database.transaction(async (tx) => {
        const [locked] = await tx
          .select({ status: withdrawalRequests.status, payoutBatchId: withdrawalRequests.payoutBatchId })
          .from(withdrawalRequests)
          .where(eq(withdrawalRequests.id, id))
          .for("update")
        if (locked?.status !== "pending" || locked.payoutBatchId) throw new Error("CONFLICT")

        const updated = await tx
          .update(withdrawalRequests)
          .set({
            status: "failed",
            failReason: `审核驳回：${note}`,
            handledBy: auth.userId,
            handledAt: new Date(),
            handledNote: note,
          })
          .where(and(eq(withdrawalRequests.id, id), eq(withdrawalRequests.status, "pending"), isNull(withdrawalRequests.payoutBatchId)))
        if (affectedRows(updated) === 0) throw new Error("CONFLICT")

        // 只回滚本单占用的行；用 status='withdrawn' 兜一层，
        // 防止并发路径已经把某行改走时被误退回。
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

        // 欠款抵扣一并撤销，否则佣金退回了、欠款却显示已结清
        await tx
          .update(partnerDebts)
          .set({ settledAt: null, settledWithdrawalId: null })
          .where(
            and(
              eq(partnerDebts.partnerId, row.partnerId),
              eq(partnerDebts.settledWithdrawalId, id),
            ),
          )
      })
    } catch (e) {
      if (e instanceof Error && e.message === "CONFLICT") {
        return NextResponse.json({ error: "该单已被处理，请刷新后重试" }, { status: 409 })
      }
      console.error("[Admin/Withdrawals] 驳回失败:", e)
      return NextResponse.json({ error: "驳回失败，请稍后重试" }, { status: 500 })
    }

    await pushNotice({
      userId: row.partnerId,
      kind: "withdraw_failed",
      title: "提现申请未通过",
      body: `${fmtFen(row.amount)} 的提现申请未通过审核，金额已退回可提现余额。原因：${note}`,
      link: "/home/partner",
    }).catch((e) => console.error("[Admin/Withdrawals] 驳回通知失败:", e))
    await notifyWithdrawFailed(row.partnerId, row.amount, row.outBillNo ?? row.id, new Date(), trustedRequestOrigin(request))

    await logAdminAction(
      auth,
      {
        action: "reject",
        targetType: "withdrawal",
        targetId: id,
        detail: {
          decision: "reject",
          amountFen: row.amount,
          payoutProvider: row.payoutProvider,
          note,
        },
      },
      request,
    )

    return NextResponse.json({ ok: true, action, status: "failed" })
  }

  // approve / mark_paid：都只在 pending 上做一次条件更新
  const patch =
    action === "approve"
      ? { handledBy: auth.userId, handledAt: new Date(), handledNote: note || "审核通过" }
      : {
          status: "completed" as const,
          completedAt: new Date(),
          handledBy: auth.userId,
          handledAt: new Date(),
          handledNote: note,
        }

  try {
    const updated = await database
      .update(withdrawalRequests)
      .set(patch)
      .where(and(eq(withdrawalRequests.id, id), eq(withdrawalRequests.status, "pending"), isNull(withdrawalRequests.payoutBatchId)))
    if (affectedRows(updated) === 0) throw new Error("CONFLICT")
  } catch (e) {
    if (e instanceof Error && e.message === "CONFLICT") {
      return NextResponse.json({ error: "该单已被处理，请刷新后重试" }, { status: 409 })
    }
    console.error("[Admin/Withdrawals] 审核更新失败:", e)
    return NextResponse.json({ error: "操作失败，请稍后重试" }, { status: 500 })
  }

  const auditApprove = (extra: Record<string, unknown>) =>
    logAdminAction(
      auth,
      {
        action: "approve",
        targetType: "withdrawal",
        targetId: id,
        detail: {
          decision: action,
          amountFen: row.amount,
          payoutProvider: row.payoutProvider,
          note: note || null,
          ...extra,
        },
      },
      request,
    )

  // T+1 模式下审核只记录审核结论，实际出款由批次任务在次日按渠道执行。
  // 即时模式才允许审核通过后直接发起微信转账。
  const channelConfig = loadChannelConfig()
  const settlementMode = channelConfig.payoutSettlementMode
  if (settlementMode === "t_plus_1" && action === "approve") {
    await auditApprove({ result: "scheduled", reason: "t_plus_1_batch" })
    return NextResponse.json({ ok: true, action, payout: { result: "scheduled", reason: "t_plus_1_batch" } })
  }

  // 审核通过 = **当场发起微信转账**（仅即时模式且微信已配置时）。
  //
  // 为什么放在这里：管理员点「审核通过」就是他对这一笔的最终放行，让人再等
  // 一天才出款没有道理。2026-11 起额度内默认自动审核（申请时即发起），到这里
  // 的多是风控/超额单，更需要当场处理；批量任务只做兜底。三处调用的是同一个
  // `executePendingWithdrawal`，判定/回滚完全一致。
  //
  // `review` 模式（默认）保持原语义：只签字，钱由人线下转、`mark_paid` 收口 ——
  // 商户转账权限没开通时直接调接口只会拿到 403，还会把单子卡进 processing。
  if (action === "approve") {
    const [full] = await database
      .select({
        id: withdrawalRequests.id,
        partnerId: withdrawalRequests.partnerId,
        amount: withdrawalRequests.amount,
        openid: withdrawalRequests.wechatOpenid,
        payoutProvider: withdrawalRequests.payoutProvider,
        payoutAccountSnapshot: withdrawalRequests.payoutAccountSnapshot,
        payoutRealNameSnapshot: withdrawalRequests.payoutRealNameSnapshot,
        payoutBatchId: withdrawalRequests.payoutBatchId,
        outBillNo: withdrawalRequests.outBillNo,
        claimedCommissionIds: withdrawalRequests.claimedCommissionIds,
      })
      .from(withdrawalRequests)
      .where(eq(withdrawalRequests.id, id))
      .limit(1)
    if (!full) {
      await auditApprove({ result: "uncertain", error: "row_missing" })
      return NextResponse.json({ ok: true, action, payout: { result: "uncertain", error: "row_missing" } })
    }

    if (full.payoutBatchId) {
      await auditApprove({ result: "scheduled", reason: "already_batched" })
      return NextResponse.json({ ok: true, action, payout: { result: "scheduled", reason: "already_batched" } })
    }

    // 按单子自己的通道出款：微信走商家转账，支付宝走单笔转账。
    // 任何一项前置不满足都退回 manual（管理员线下打款 + mark_paid 收口），
    // **绝不静默换通道** —— 用户绑的是支付宝账号，给他打微信零钱没有意义。
    const provider = full.payoutProvider === "alipay" ? "alipay" : "wechat"
    if (!payoutModeAllows(provider)) {
      await auditApprove({ result: "manual", reason: "review_mode", provider })
      return NextResponse.json({ ok: true, action, payout: { result: "manual", reason: "review_mode", provider } })
    }
    const channelEnabled =
      provider === "wechat" ? channelConfig.payoutWechatEnabled : channelConfig.payoutAlipayEnabled
    if (!channelEnabled) {
      await auditApprove({ result: "manual", reason: `${provider}_payout_disabled`, provider })
      return NextResponse.json({
        ok: true,
        action,
        payout: { result: "manual", reason: `${provider}_payout_disabled`, provider },
      })
    }
    if (!payoutChannelReady(provider)) {
      await auditApprove({ result: "manual", reason: `${provider}_not_configured`, provider })
      return NextResponse.json({
        ok: true,
        action,
        payout: { result: "manual", reason: `${provider}_not_configured`, provider },
      })
    }

    const outcome = await executePendingWithdrawal({ ...full, payoutProvider: provider })
    await auditApprove({ result: outcome.result, provider })
    // 把实际走的通道带回前端：后台的成功提示要说「支付宝到账」还是「微信转账」，
    // 取决于这一单绑的是哪个账户，写死任何一个都会在切换通道后说错话。
    return NextResponse.json({ ok: true, action, payout: { ...outcome, provider } })
  }

  if (action === "mark_paid") {
    await pushNotice({
      userId: row.partnerId,
      kind: "withdraw_paid",
      title: "提现已到账",
      body:
        row.payoutProvider === "alipay"
          ? `${fmtFen(row.amount)} 已转账到你的支付宝账户，可在支付宝中查看余额。`
          : `${fmtFen(row.amount)} 已转账到你的微信零钱，可在微信中提现至银行卡。`,
      link: "/home/partner",
      smsMoney: { type: "提现已到账", amountFen: row.amount },
    }).catch((e) => console.error("[Admin/Withdrawals] 到账通知失败:", e))
    await notifyPaid(
      row.partnerId,
      row.amount,
      row.outBillNo ?? row.id,
      row.payoutProvider === "alipay" ? "alipay" : "wechat",
    )
    await logAdminAction(
      auth,
      {
        action: "handle",
        targetType: "withdrawal",
        targetId: id,
        detail: {
          decision: "mark_paid",
          amountFen: row.amount,
          payoutProvider: row.payoutProvider,
          note,
        },
      },
      request,
    )
  }

  return NextResponse.json({ ok: true, action })
}
