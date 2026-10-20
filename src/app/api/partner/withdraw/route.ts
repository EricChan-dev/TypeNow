import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { partnerCommissions, partnerDebts, withdrawalRequests, users } from "@/lib/db/schema"
import { getSession } from "@/lib/auth/session"
import { eq, and, inArray, isNull, lte } from "drizzle-orm"
import { randomUUID } from "crypto"
import { wechatTransferBatch, isWeChatPayConfigured, WechatPayError } from "@/lib/wechat-pay"
import {
  UNCERTAIN_WITHDRAW_MESSAGE,
  UNCERTAIN_WITHDRAW_REASON,
  AWAITING_CONFIRM_WITHDRAW_MESSAGE,
  classifyTransferFailure,
  classifyTransferBatchStatus,
} from "@/lib/withdraw-safety"
// 提现下限的单一来源在 lib/partner-rules：推广中心的进度提示
// （「还差 ¥XX 可提现」）必须和这里的判定用同一个数，否则界面会承诺一个
// 点下去就被拒的金额。
//
// 现在的口径是「无业务门槛」：MIN_WITHDRAW_FEN = 0，真正的地板来自支付通道
// （微信商家转账单笔最低 0.1 元），即 WITHDRAW_MIN_FEN。
import { WITHDRAW_MIN_FEN, fmtFen, withdrawProgress } from "@/lib/partner-rules"
import { BRAND } from "@/lib/brand"
import { checkRateLimit } from "@/lib/rate-limit"
import { pushNotice } from "@/lib/notices"

export async function POST(request: Request) {
  if (!db) return NextResponse.json({ error: "服务未配置" }, { status: 500 })

  const session = await getSession()
  if (!session) return NextResponse.json({ error: "请先登录" }, { status: 401 })

  // ⚠️ 门禁依据在 2026-10-10 重新变回 `is_partner`（= 付过 ¥699 合伙人版）。
  //
  // 2026-09-29 曾把它改成「免费同意《推广合作协议》即可」（partner_agreed_at），
  // 理由就是「付费取得推广资格」命中《禁止传销条例》第七条(二)「变相入门费」，
  // 那是当年自查九个要件里唯一命中的一条。
  //
 // 现在为对齐现行合伙人版改回付费门禁，法律风险随之恢复。
  // 这对应 docs/distribution-compliance.md:27-28 的复核触发条件
  // （「把推广资格与任何付费商品重新绑定」→ 改代码前先找律师），复核尚未进行；
  // 决策方已书面确认承担风险。见 docs/membership-alignment-risk-2026-10.md。
  const [promoter] = await db
    .select({ isPartner: users.isPartner, wechatOpenid: users.wechatOpenid })
    .from(users)
    .where(eq(users.id, session.userId))
    .limit(1)

  if (!promoter) {
    return NextResponse.json({ error: "账号不存在" }, { status: 403 })
  }
  if (!promoter.isPartner) {
    return NextResponse.json({ error: "请先开通合伙人版" }, { status: 403 })
  }

  if (!promoter.wechatOpenid) {
    return NextResponse.json({ error: "请先绑定微信账号以接收转账" }, { status: 400 })
  }

  /**
   * 提现频率限制：每用户每小时 5 次。
   *
   * 之前没有限流。原子占用能防重复打款，但防不住「脚本反复调接口」——
   * 每次调用都会（在余额足够时）真的发起一笔微信商家转账，而通道调用本身
   * 是要成本的、失败还会落一条待人工核对的流水。正常用户一小时不会提两次以上，
   * 所以 5 次/小时既能兜住异常，也不会挡住真实使用。
   *
   * 放在身份校验**之后**：匿名/非合伙人请求连桶都占不到。
   */
  const withdrawLimit = checkRateLimit("partner-withdraw-user", session.userId, 5, 3600_000)
  if (!withdrawLimit.allowed) {
    return NextResponse.json(
      { error: `提现操作过于频繁，请 ${withdrawLimit.retryAfter} 秒后再试` },
      { status: 429 },
    )
  }

  let body: { amount?: number }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 })
  }

  const amount = Math.floor(Number(body.amount))
  // 没有业务门槛（MIN_WITHDRAW_FEN = 0），这里卡的是支付通道下限：
  // 低于微信"商家转账到零钱"的单笔最低金额，请求发出去也会被微信拒，
  // 与其让用户等一次失败，不如提前说清楚。
  if (!amount || amount < WITHDRAW_MIN_FEN) {
    return NextResponse.json(
      { error: `提现金额不能低于 ${fmtFen(WITHDRAW_MIN_FEN)}（微信单笔转账下限）` },
      { status: 400 },
    )
  }

  const outBatchNo = `WD-${Date.now().toString(36).toUpperCase()}-${randomUUID().replace(/-/g, "").substring(0, 6).toUpperCase()}`
  const requestId = randomUUID()
  const appId = process.env.WECHAT_APP_ID ?? process.env.NEXT_PUBLIC_WECHAT_APP_ID ?? ""

  // ── Step 0: Thaw matured commissions ──────────────────────────────────────
  // 佣金的「冷却转可提现」此前只发生在 dashboard / commissions 两个读接口里（写
  // 在读路径上）。如果客户端不先打开这两页就直接提现，明明已经到期的佣金仍停在
  // cooling，会被判成「可提现余额不足」。提现是资金动作，必须自己保证前提成立。
  await db
    .update(partnerCommissions)
    .set({ status: "available" })
    .where(
      and(
        eq(partnerCommissions.partnerId, session.userId),
        eq(partnerCommissions.status, "cooling"),
        lte(partnerCommissions.availableAt, new Date())
      )
    )

  /**
   * ── Step 0.5: 退款回扣的欠款 ─────────────────────────────────────────────
   *
   * 协议承诺「退款时从可提现余额中扣除」。退款命中已提现的佣金时，
   * cancelSubscription 会往 partner_debts 记一条欠款；这里在打款前先抵扣。
   *
   * 口径：**欠款没抵完就不能提**（不做部分抵扣）。否则用户可以先把钱提走、
   * 欠款一直挂着，等于平台垫钱。
   */
  const debtRows = await db
    .select({ id: partnerDebts.id, amount: partnerDebts.amount })
    .from(partnerDebts)
    .where(
      and(
        eq(partnerDebts.partnerId, session.userId),
        isNull(partnerDebts.settledAt),
      ),
    )

  const debtTotal = debtRows.reduce((s: number, r: { amount: number }) => s + r.amount, 0)
  const availableTotal = await db
    .select({ amount: partnerCommissions.commissionAmount })
    .from(partnerCommissions)
    .where(
      and(
        eq(partnerCommissions.partnerId, session.userId),
        eq(partnerCommissions.status, "available"),
      ),
    )
  const availableFen = availableTotal.reduce((s: number, r: { amount: number }) => s + r.amount, 0)
  const progress = withdrawProgress(availableFen, debtTotal)
  if (debtTotal > 0 && !progress.canWithdraw) {
    return NextResponse.json(
      {
        error: progress.debtRemainingFen > 0
          ? `你的可提现余额 ¥${(availableFen / 100).toFixed(2)} 需先抵扣退款回扣 ¥${(debtTotal / 100).toFixed(2)}（还差 ¥${(progress.debtRemainingFen / 100).toFixed(2)} 抵扣完才能提现）`
          : `本次提现将先抵扣退款回扣 ¥${(debtTotal / 100).toFixed(2)}，剩余可提金额不足 ${fmtFen(WITHDRAW_MIN_FEN)}`,
        code: "debt_offset",
      },
      { status: 400 },
    )
  }
  const offsetFen = progress.offsetFen
  const payableFen = progress.payableFen

  // ── Step 1: Atomically claim commissions ──────────────────────────────────
  // FOR UPDATE locks the rows so concurrent withdrawals on the same partner
  // serialize at the DB level — no double-withdrawal possible.
  let lockedAmount = 0
  // 记录本次真正被占用的佣金行。回滚时必须只恢复这些行：
  // 早先的实现按 (partnerId, status='withdrawn') 恢复，会把历史上**已成功
  // 打款**的批次也一并退回 available，同一笔佣金因此可以被重复提现。
  const claimedIds: string[] = []
  try {
    await db.transaction(async (tx) => {
      const rows = await tx
        .select({
          id: partnerCommissions.id,
          commissionAmount: partnerCommissions.commissionAmount,
        })
        .from(partnerCommissions)
        .where(
          and(
            eq(partnerCommissions.partnerId, session.userId),
            eq(partnerCommissions.status, "available"),
          ),
        )
        .for("update")

      lockedAmount = rows.reduce((s: number, r) => s + r.commissionAmount, 0)
      claimedIds.push(...rows.map((r) => r.id))

      if (lockedAmount === 0) {
        throw new Error("INSUFFICIENT_BALANCE")
      }

      // Full-withdrawal-only policy: 请求金额必须等于「实际占用总额 - 待抵扣欠款」。
      // 扣掉欠款之后仍要全额提，避免"提一部分、欠款留着"的垫资漏洞。
      if (amount !== lockedAmount - offsetFen) {
        throw new Error("PARTIAL_NOT_ALLOWED")
      }

      await tx
        .update(partnerCommissions)
        .set({ status: "withdrawn" })
        .where(
          and(
            eq(partnerCommissions.partnerId, session.userId),
            eq(partnerCommissions.status, "available"),
          ),
        )

      // 抵扣欠款：标记 settled + 记下抵扣它的是哪一笔提现（对账用）
      if (offsetFen > 0 && debtRows.length > 0) {
        await tx
          .update(partnerDebts)
          .set({ settledAt: new Date(), settledWithdrawalId: requestId })
          .where(
            and(
              eq(partnerDebts.partnerId, session.userId),
              isNull(partnerDebts.settledAt),
              inArray(
                partnerDebts.id,
                debtRows.map((r) => r.id),
              ),
            ),
          )
      }
    })
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    if (msg === "INSUFFICIENT_BALANCE") {
      return NextResponse.json({ error: "可提现余额不足" }, { status: 400 })
    }
    if (msg === "PARTIAL_NOT_ALLOWED") {
      return NextResponse.json({
        error:
          offsetFen > 0
            ? `本次提现将先抵扣退款回扣 ¥${(offsetFen / 100).toFixed(2)}，可提现 ¥${(payableFen / 100).toFixed(2)}（需全额提现）`
            : `当前只能全额提现 ¥${(lockedAmount / 100).toFixed(2)}，不支持部分提现。请提现全部可提余额`,
      }, { status: 400 })
    }
    // Unexpected error — re-throw to 500
    console.error("[Withdraw] Claim transaction failed:", e)
    return NextResponse.json({ error: "提现失败，请稍后重试" }, { status: 500 })
  }

  /**
   * Step 3 共用回滚：只恢复本次占用的佣金行（claimedIds），欠款抵扣一并撤销，
   * 并把提现单落为 failed。预落单失败时补插 failed 单；预落单成功时按主键
   * 覆盖为 failed —— 两条路径同一段代码，不会出现"有单没单"两种写法。
   */
  // db 已在 POST 顶部判空；这里收拢为非空局部量供下方闭包使用
  // （TS 的类型窄化不会延续进箭头函数体）。
  const database = db
  const rollbackClaim = async (failReason: string): Promise<void> => {
    try {
      await database.transaction(async (tx) => {
        // 必须限定 claimedIds：按 (partnerId, status='withdrawn') 恢复会把
        // 历史上已成功打款的批次也退回 available，造成重复提现。
        if (claimedIds.length > 0) {
          await tx
            .update(partnerCommissions)
            .set({ status: "available" })
            .where(
              and(
                eq(partnerCommissions.partnerId, session.userId),
                eq(partnerCommissions.status, "withdrawn"),
                inArray(partnerCommissions.id, claimedIds),
              ),
            )
        }

        // 欠款抵扣一并撤销：佣金已经退回可提现，欠款必须跟着回到"未抵扣"
        if (offsetFen > 0) {
          await tx
            .update(partnerDebts)
            .set({ settledAt: null, settledWithdrawalId: null })
            .where(
              and(
                eq(partnerDebts.partnerId, session.userId),
                eq(partnerDebts.settledWithdrawalId, requestId),
              ),
            )
        }

        await tx
          .insert(withdrawalRequests)
          .values({
            id: requestId,
            partnerId: session.userId,
            wechatOpenid: promoter.wechatOpenid,
            partnerTradeNo: outBatchNo,
            amount: payableFen,
            status: "failed",
            failReason: failReason.slice(0, 500),
          })
          .onDuplicateKeyUpdate({
            set: { status: "failed", failReason: failReason.slice(0, 500) },
          })
      })
    } catch (rollbackErr) {
      // 回滚也失败：佣金停留在 withdrawn，属于需要人工介入的紧急情况
      console.error("[Withdraw] CRITICAL: Rollback transaction failed!", rollbackErr)
    }
  }

  // ── Step 1.5: 先落一条 processing 流水，再发起转账 ─────────────────────────
  // 此前提现单只在「转账成功 / 结果未知 / 失败」三个分支里补写：若进程在
  // 「佣金已锁定 → 转账未发出」之间崩溃，资金被锁死却查无此单。先落单，
  // 任何后续结果（含崩溃）都留下一条可人工核对的记录。
  try {
    await db.insert(withdrawalRequests).values({
      id: requestId,
      partnerId: session.userId,
      wechatOpenid: promoter.wechatOpenid,
      partnerTradeNo: outBatchNo,
      amount: payableFen,
      status: "processing",
      // 本次占用的佣金行随单落库（00045）：后台「确认未打款」处置只回滚这些行，
      // 否则历史已打款批次的佣金会被一并退回（重复提现）。
      claimedCommissionIds: JSON.stringify(claimedIds),
    })
  } catch (preInsertErr) {
    // 落单失败就绝不发起转账，并立刻把佣金退回，避免"锁了钱、无单"的悬挂态
    console.error("[Withdraw] 提现单预写入失败，回滚佣金:", preInsertErr)
    await rollbackClaim(
      `提现单预写入失败：${preInsertErr instanceof Error ? preInsertErr.message : String(preInsertErr)}`
    )
    await pushNotice({
      userId: session.userId,
      kind: "withdraw_failed",
      title: "提现失败，余额已退回",
      body: `${fmtFen(payableFen)} 未打款，可提现余额已退回，可稍后重新申请。`,
      link: "/home/partner",
    })
    return NextResponse.json({ error: "提现失败，请稍后重试" }, { status: 500 })
  }

  // ── Step 2: WeChat transfer (outside transaction) ─────────────────────────
  // transferDone 一旦为 true 表示请求**已被微信受理**，此后任何失败都不允许
  // 回滚佣金 —— 受理≠到账，但请求既然进去了，回滚就可能重复打款。
  let transferDone = false
  try {
    // 标成 not_sent：请求根本没发出去，钱一定没动，调用方可以安全回滚
    if (!isWeChatPayConfigured()) {
      throw new WechatPayError("微信支付未配置，请联系管理员", "not_sent")
    }

    const { batchId, batchStatus } = await wechatTransferBatch({
      appId,
      outBatchNo,
      openid: promoter.wechatOpenid,
      // 打出去的是扣除退款回扣之后的金额
      amount: payableFen,
      remark: `${BRAND.nameZh} 推广佣金提现`,
    })
    transferDone = true

    // 受理 ≠ 到账：只有终态成功（FINISHED，兼容旧 SUCCESS）才能记 completed
    // 并通知"已到账"；ACCEPTED / PROCESSING / 未知枚举一律保持 processing。
    // 此前只要请求 2xx 就写 completed 并发"已到账"通知，把受理当成了到账。
    if (classifyTransferBatchStatus(batchStatus) === "completed") {
      await db
        .update(withdrawalRequests)
        .set({ status: "completed", wxTransferId: batchId ?? null, completedAt: new Date() })
        .where(eq(withdrawalRequests.id, requestId))
        .catch((recordErr) => {
          // 转账已成功、仅本地记账失败：绝不回滚佣金，改为人工核对。
          console.error(
            "[Withdraw] CRITICAL: 转账已成功但更新提现单失败，佣金保持 withdrawn，需人工核对 outBatchNo=",
            outBatchNo,
            recordErr
          )
        })

      // 提现到账通知：钱相关，允许补一条短信（冷却/周上限见 lib/notices）
      await pushNotice({
        userId: session.userId,
        kind: "withdraw_paid",
        title: "提现已到账",
        body:
          offsetFen > 0
            ? `${fmtFen(payableFen)} 已转入微信零钱；本次先抵扣了退款回扣 ${fmtFen(offsetFen)}。`
            : `${fmtFen(payableFen)} 已转入微信零钱，可在微信中提现至银行卡。`,
        link: "/home/partner",
        smsMoney: { type: "提现已到账", amountFen: payableFen },
      })
      if (offsetFen > 0) {
        await pushNotice({
          userId: session.userId,
          kind: "debt_offset",
          title: "退款回扣已抵扣",
          body: `本次提现抵扣了 ${fmtFen(offsetFen)} 的退款回扣（因被邀请人退款产生）。`,
          link: "/home/partner",
        })
      }

      return NextResponse.json({ success: true, amount: payableFen, offsetFen, outBatchNo })
    }

    // 已受理但批次未到终态：佣金保持 withdrawn（不回滚），提现单保持 processing
    // 并记录 batchId 备查，等人工/后续对账确认到账。
    await db
      .update(withdrawalRequests)
      .set({ wxTransferId: batchId ?? null })
      .where(eq(withdrawalRequests.id, requestId))
      .catch((recordErr) => {
        console.error(
          "[Withdraw] CRITICAL: 批次已受理但写回 batchId 失败，需人工核对 outBatchNo=",
          outBatchNo,
          recordErr
        )
      })
    await pushNotice({
      userId: session.userId,
      kind: "withdraw_review",
      title: "提现已受理，待确认到账",
      body: `本次提现 ${fmtFen(payableFen)} 已由微信受理（批次状态：${batchStatus || "未知"}），平台确认到账后提现记录会更新，请勿重复申请。`,
      link: "/home/partner",
    })
    return NextResponse.json({
      success: true,
      amount: payableFen,
      offsetFen,
      outBatchNo,
      awaitingConfirm: true,
      message: AWAITING_CONFIRM_WITHDRAW_MESSAGE,
    })
  } catch (e) {
    const failReason = e instanceof Error ? e.message : String(e)
    console.error("[Withdraw] Transfer failed:", failReason)

    // 转账已成功、仅本地记账失败：绝不回滚佣金，改为人工核对。
    if (transferDone) {
      console.error(
        "[Withdraw] CRITICAL: 转账已成功但记账失败，佣金保持 withdrawn，需要人工核对 outBatchNo=",
        outBatchNo,
      )
      return NextResponse.json(
        { error: "提现已提交，请稍后联系客服确认到账" },
        { status: 500 },
      )
    }

    // ── Step 2b: 结果未知 —— **绝不回滚** ───────────────────────────────────
    // 超时/网络中断/5xx/429/应答验签失败都意味着"请求可能已经被微信处理"。
    // 此时若把佣金退回 available，用户立刻能再提一次，而第一次可能已经到账：
    // 那就是同一笔钱打款两次，且不可逆。
    //
    // 代价是这笔钱暂时卡住、需要人工核对 —— 相对重复打款，这个代价是值得的。
    if (classifyTransferFailure(e) === "uncertain") {
      console.error(
        "[Withdraw] CRITICAL: 转账结果未知，佣金保持 withdrawn，待人工核对 outBatchNo=",
        outBatchNo,
      )
      try {
        // 预落单已在 Step 1.5 完成，这里把流水更新成 processing 并写明原因
        // 供人工核对（结果未知时记 failed 是假的）。
        await db
          .update(withdrawalRequests)
          .set({ status: "processing", failReason: UNCERTAIN_WITHDRAW_REASON })
          .where(eq(withdrawalRequests.id, requestId))
      } catch (recordErr) {
        // 连待核对的流水都更新不了，只能靠上面的 CRITICAL 日志
        console.error("[Withdraw] CRITICAL: 待核对流水更新失败!", recordErr)
      }
      await pushNotice({
        userId: session.userId,
        kind: "withdraw_review",
        title: "提现结果待确认",
        body: `本次提现 ${fmtFen(payableFen)} 的转账结果尚未确认，我们会在人工核对后更新状态，请勿重复申请。`,
        link: "/home/partner",
      })
      return NextResponse.json({ error: UNCERTAIN_WITHDRAW_MESSAGE }, { status: 500 })
    }

    // ── Step 3: Rollback — 只恢复本次占用的佣金行（含落 failed 单）──
    await rollbackClaim(failReason)

    await pushNotice({
      userId: session.userId,
      kind: "withdraw_failed",
      title: "提现失败，余额已退回",
      body: `${fmtFen(payableFen)} 未打款，可提现余额已退回，可稍后重新申请。原因：${failReason.slice(0, 120)}`,
      link: "/home/partner",
    })
    return NextResponse.json({ error: "提现失败，请联系客服处理" }, { status: 500 })
  }
}
