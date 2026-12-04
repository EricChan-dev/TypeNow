import { NextResponse } from "next/server"
import { and, eq, inArray, sql } from "drizzle-orm"
import { db } from "@/lib/db"
import { partnerCommissions, partnerDebts, withdrawalRequests } from "@/lib/db/schema"
import { requireAdmin } from "@/lib/admin-auth"
import { logAdminAction } from "@/lib/admin-audit"
import { affectedRows } from "@/lib/db/affected-rows"
import { pushNotice } from "@/lib/notices"
import { notifyWithdrawFailed } from "@/lib/oa-notify"
import { trustedRequestOrigin } from "@/lib/request-origin"
import { notifyPaid } from "@/lib/payout/execute"
import { fmtFen } from "@/lib/partner-rules"
import {
  canDispose,
  parseClaimedCommissionIds,
  type DisposeAction,
} from "@/lib/withdraw-safety"

/**
 * 提现资金处置（批次 B）：对 processing 单子给出人工结论。
 *
 *   { action: "confirm_paid",   note? } → completed：管理员已在微信商户平台
 *     核实到账（微信批次无查单 API/回调，processing 不会自己流转，必须人工收口）；
 *   { action: "confirm_unpaid", note  } → failed：核实确实没打款，按
 *     claimed_commission_ids 精确回滚佣金、撤销欠款抵扣，把钱退回可提现。
 *
 * 并发边界（与本仓条件更新惯例一致，见 src/lib/db/affected-rows.ts）：
 *   事务内先 SELECT ... FOR UPDATE 锁行，更新一律带 status='processing'
 *   条件并检查 affectedRows —— 两个管理员同时处置同一单，只有一个成功，
 *   另一个拿到 409。
 *
 * 通知时序：pushNotice 一律在事务提交成功之后（事务里发通知，一旦回滚，
 * 用户会收到与账面相反的到账/退款短信）。
 */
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

  const action = body.action as DisposeAction
  if (action !== "confirm_paid" && action !== "confirm_unpaid") {
    return NextResponse.json({ error: "action 必须是 confirm_paid 或 confirm_unpaid" }, { status: 400 })
  }
  const note = (body.note ?? "").trim().slice(0, 255)

  const [row] = await db
    .select({
      id: withdrawalRequests.id,
      partnerId: withdrawalRequests.partnerId,
      amount: withdrawalRequests.amount,
      status: withdrawalRequests.status,
      claimedCommissionIds: withdrawalRequests.claimedCommissionIds,
    })
    .from(withdrawalRequests)
    .where(eq(withdrawalRequests.id, id))
    .limit(1)
  if (!row) return NextResponse.json({ error: "记录不存在" }, { status: 404 })

  // 顺序必须是先 parse 再 canDispose：parse 把 [""]、["   "] 等空占位过滤成 []，
  // canDispose 靠空数组走「历史单缺占用记录 → 人工处理」的 422 分支
  const claimedIds = parseClaimedCommissionIds(row.claimedCommissionIds)
  const check = canDispose(row.status, action, note, claimedIds)
  if (!check.ok) {
    return NextResponse.json({ error: check.message }, { status: check.code })
  }

  const database = db // TS 窄化不延续进事务回调（与 withdraw 路由同一处理）
  try {
    await database.transaction(async (tx) => {
      // 行锁：并发处置时第二个事务在这里等第一个提交后再读到新状态
      const [locked] = await tx
        .select({ status: withdrawalRequests.status })
        .from(withdrawalRequests)
        .where(eq(withdrawalRequests.id, id))
        .for("update")
        .limit(1)
      if (!locked || locked.status !== "processing") {
        throw new DisposeConflictError()
      }

      if (action === "confirm_paid") {
        const result = await tx
          .update(withdrawalRequests)
          .set({
            status: "completed",
            completedAt: new Date(),
            handledAt: new Date(),
            handledNote: note || "人工在微信商户平台核实到账",
            handledBy: auth.userId,
          })
          .where(and(eq(withdrawalRequests.id, id), eq(withdrawalRequests.status, "processing")))
        if (affectedRows(result) === 0) throw new DisposeConflictError()
        return
      }

      // confirm_unpaid：精确回滚本次占用的佣金行（绝不按 partner 全量退）
      const restored = await tx
        .update(partnerCommissions)
        .set({ status: "available" })
        .where(
          and(
            eq(partnerCommissions.partnerId, row.partnerId),
            eq(partnerCommissions.status, "withdrawn"),
            inArray(partnerCommissions.id, claimedIds),
          ),
        )
      // 佣金退回可提现，欠款抵扣必须跟着撤销
      await tx
        .update(partnerDebts)
        .set({ settledAt: null, settledWithdrawalId: null })
        .where(
          and(
            eq(partnerDebts.partnerId, row.partnerId),
            eq(partnerDebts.settledWithdrawalId, id),
          ),
        )
      const result = await tx
        .update(withdrawalRequests)
        .set({
          status: "failed",
          failReason: `人工确认未打款：${note}`.slice(0, 500),
          handledAt: new Date(),
          handledNote: note,
          handledBy: auth.userId,
        })
        .where(and(eq(withdrawalRequests.id, id), eq(withdrawalRequests.status, "processing")))
      if (affectedRows(result) === 0) throw new DisposeConflictError()
      if (affectedRows(restored) !== claimedIds.length) {
        // 有佣金行已不在 withdrawn（例如伙伴端并发操作过）：回滚整个事务，
        // 让管理员在佣金表核对后重试，绝不留下"单 failed、佣金没退全"的中间态
        console.error(
          `[WithdrawDispose] CRITICAL: 佣金回滚不完整（期望 ${claimedIds.length} 行，实际 ${affectedRows(restored)} 行），回滚事务 withdrawalId=`,
          id,
        )
        throw new Error("佣金回滚不完整，事务已回滚")
      }
    })
  } catch (e) {
    if (e instanceof DisposeConflictError) {
      return NextResponse.json({ error: "该单已被处置或状态已流转，请刷新后重试" }, { status: 409 })
    }
    console.error("[WithdrawDispose] CRITICAL: 处置事务失败，需人工核对 withdrawalId=", id, e)
    return NextResponse.json({ error: "处置失败，请人工核对后重试" }, { status: 500 })
  }

  // ── 事务已提交，发通知（失败只记日志，不影响处置结果）──────────────────
  const [full] = await database
    .select({
      id: withdrawalRequests.id,
      partnerId: withdrawalRequests.partnerId,
      amount: withdrawalRequests.amount,
      payoutProvider: withdrawalRequests.payoutProvider,
      outBillNo: withdrawalRequests.outBillNo,
      status: withdrawalRequests.status,
      failReason: withdrawalRequests.failReason,
      completedAt: withdrawalRequests.completedAt,
      handledAt: withdrawalRequests.handledAt,
      handledNote: withdrawalRequests.handledNote,
      handledBy: withdrawalRequests.handledBy,
    })
    .from(withdrawalRequests)
    .where(eq(withdrawalRequests.id, id))
    .limit(1)

  if (action === "confirm_paid") {
    // 抵扣明细：处置到账后把本单抵扣的退款回扣一并告知（镜像 withdraw 路由 completed 分支）
    const [offsetRow] = await database
      .select({ total: sql<number>`coalesce(sum(${partnerDebts.amount}), 0)` })
      .from(partnerDebts)
      .where(and(eq(partnerDebts.partnerId, row.partnerId), eq(partnerDebts.settledWithdrawalId, id)))
    const offsetFen = Number(offsetRow?.total ?? 0)
    await pushNotice({
      userId: row.partnerId,
      kind: "withdraw_paid",
      title: "提现已到账",
      body:
        full?.payoutProvider === "alipay"
          ? offsetFen > 0
            ? `${fmtFen(row.amount)} 已转入你的支付宝账户；本次先抵扣了退款回扣 ${fmtFen(offsetFen)}。`
            : `${fmtFen(row.amount)} 已转入你的支付宝账户，可在支付宝中查看余额。`
          : offsetFen > 0
            ? `${fmtFen(row.amount)} 已转入微信零钱；本次先抵扣了退款回扣 ${fmtFen(offsetFen)}。`
            : `${fmtFen(row.amount)} 已转入微信零钱，可在微信中提现至银行卡。`,
      link: "/home/partner",
      smsMoney: { type: "提现已到账", amountFen: row.amount },
    })
    if (offsetFen > 0) {
      await pushNotice({
        userId: row.partnerId,
        kind: "debt_offset",
        title: "退款回扣已抵扣",
        body: `本次提现抵扣了 ${fmtFen(offsetFen)} 的退款回扣（因被邀请人退款产生）。`,
        link: "/home/partner",
      })
    }
    await notifyPaid(row.partnerId, row.amount, full?.outBillNo ?? row.id)
  } else {
    await pushNotice({
      userId: row.partnerId,
      kind: "withdraw_failed",
      title: "提现失败，余额已退回",
      body: `${fmtFen(row.amount)} 未打款，可提现余额已退回，可稍后重新申请。`,
      link: "/home/partner",
    })
    await notifyWithdrawFailed(row.partnerId, row.amount, full?.outBillNo ?? row.id, new Date(), trustedRequestOrigin(request))
  }

  await logAdminAction(
    auth,
    {
      action: "dispose",
      targetType: "withdrawal",
      targetId: id,
      detail: {
        disposeAction: action,
        amountFen: row.amount,
        payoutProvider: full?.payoutProvider ?? null,
        status: full?.status ?? null,
        note: note || null,
      },
    },
    request,
  )

  return NextResponse.json({
    data: full
      ? {
          id: full.id,
          partnerId: full.partnerId,
          amount: full.amount,
          payoutProvider: full.payoutProvider,
          status: full.status,
          failReason: full.failReason,
          completedAt: full.completedAt,
          handledAt: full.handledAt,
          handledNote: full.handledNote,
          handledBy: full.handledBy,
        }
      : null,
  })
}

/** 并发处置冲突：事务内抛出 → 外层统一转 409。 */
class DisposeConflictError extends Error {
  constructor() {
    super("withdrawal dispose conflict")
  }
}
