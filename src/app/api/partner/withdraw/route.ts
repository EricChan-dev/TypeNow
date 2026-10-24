import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { partnerCommissions, partnerDebts, withdrawalRequests, users } from "@/lib/db/schema"
import { getSession } from "@/lib/auth/session"
import { eq, and, inArray, isNull, lte, asc, sum, sql } from "drizzle-orm"
import { randomUUID } from "crypto"
import { WITHDRAW_MIN_FEN, fmtFen, withdrawProgress } from "@/lib/partner-rules"
import { withdrawLimits, payoutMode } from "@/lib/payout/config"
import { checkRateLimit } from "@/lib/rate-limit"
import { pushNotice } from "@/lib/notices"
import { executePendingWithdrawal, transferConfig, type PayoutOutcome } from "@/lib/payout/execute"
import { isWeChatPayConfigured, newTransferOutBillNo } from "@/lib/wechat-pay"
import { parseWithdrawAmount, selectCommissionRows } from "@/lib/withdraw-amount"

/**
 * 提现申请（落单 + 额度内当场发起转账 = 即日结）。
 *
 * ── 2026-11 变更：取消冷静期，改成当日可提、即日结 ──────────────────────────
 *
 * 佣金不再进 `cooling`（见 lib/partner-rules 的 COMMISSION_COOLING_DAYS = 0），
 * 提现这边同步改成：
 *   · **自动审核**：`WITHDRAW_AUTO_APPROVE_FEN` 默认 = 单笔上限，额度内直接落
 *     `handled_by='auto'`，用户不再等人工逐笔审。
 *   · **申请即出款**：自动审核通过且 `PAYOUT_MODE=wechat` 时，落单后立刻调
 *     `executePendingWithdrawal()` 发起商家转账；失败/结果未知的单子保持原有
 *     状态机（pending/processing），由每小时 :07 的兜底任务重试与查单。
 *   · `review` 模式（默认，商家转账权限未开通）下仍只落单，由运营当日线下转账
 *     后 `mark_paid` 收口 —— 接口不会假装钱已经出去。
 *
 * 资金安全的不变式（与 T+1 时期一致）：
 *   · 佣金行先原子占用（status → withdrawn）再落单，任何一步失败都回滚；
 *   · 落单失败不留下"锁了钱、无单"的悬挂态；
 *   · 打款结果未知时**绝不回滚**（判据见 lib/withdraw-safety.ts）。
 */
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
   * 每次申请都会锁定一批佣金行、落一条提现单，自动审核后还会**当场发起转账**。
   * 脚本反复调用既能刷爆出款通道，也会连续触发微信风控，所以限流必须留着。
   * 正常用户一小时不会提两次以上。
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

  const limits = withdrawLimits()
  let body: { amount?: unknown } = {}
  try { body = await request.json() } catch { /* empty body is invalid below */ }
  const requestedFen = parseWithdrawAmount(body.amount)
  if (requestedFen === null || requestedFen < WITHDRAW_MIN_FEN) {
    return NextResponse.json({ error: `提现金额须为不低于 ${fmtFen(WITHDRAW_MIN_FEN)} 的数字，最多两位小数`, code: "invalid_amount" }, { status: 400 })
  }

  // ── Step 0: Thaw legacy cooling commissions ────────────────────────────────
  // 2026-11 取消冷静期后新佣金入账即 available，这一段只服务**历史数据**：
  // 迁移执行前遗留的 cooling 行、或迁移漏跑的存量，别让用户卡在「余额不足」。
  // 三个读接口都保留同样的解冻逻辑（dashboard / commissions / 这里）。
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
   * cancelSubscription 会往 partner_debts 记一条欠款；这里在提现前先抵扣。
   *
   * 口径：**欠款没抵完就不能提**（不做部分抵扣）。否则用户可以先把钱提走、
   * 欠款一直挂着，等于平台垫钱。
   */
  const debtRows = await db
    .select({ id: partnerDebts.id, amount: partnerDebts.amount })
    .from(partnerDebts)
    .where(and(eq(partnerDebts.partnerId, session.userId), isNull(partnerDebts.settledAt)))

  const debtTotal = debtRows.reduce((s: number, r: { amount: number }) => s + r.amount, 0)

  const availableTotal = await db
    .select({ amount: partnerCommissions.commissionAmount })
    .from(partnerCommissions)
    .where(
      and(
        eq(partnerCommissions.partnerId, session.userId),
        eq(partnerCommissions.status, "available"),
      )
    )
  const availableFen = availableTotal.reduce((s: number, r: { amount: number }) => s + r.amount, 0)

  // 先用全量余额给一次"能不能提"的明确结论：
  // 余额不足 / 欠款没抵完 / 低于通道下限，这三种情况的下一步完全不同，
  // 不能只回一句"失败"。
  const progress = withdrawProgress(availableFen, debtTotal)
  if (debtTotal > 0 && !progress.canWithdraw && progress.debtRemainingFen > 0) {
    return NextResponse.json(
      {
        error: `你的可提现余额 ¥${(availableFen / 100).toFixed(2)} 需先抵扣退款回扣 ¥${(debtTotal / 100).toFixed(2)}（还差 ¥${(progress.debtRemainingFen / 100).toFixed(2)} 抵扣完才能提现）`,
        code: "debt_offset",
      },
      { status: 400 },
    )
  }
  if (!progress.canWithdraw) {
    return NextResponse.json(
      {
        error: progress.hasBalance
          ? `可提现余额不足 ${fmtFen(WITHDRAW_MIN_FEN)}（微信单笔转账下限）`
          : "暂无可提现佣金",
        code: "insufficient",
      },
      { status: 400 },
    )
  }

  const requestId = randomUUID()
  // partnerTradeNo 仅供站内审计；新版微信 out_bill_no 禁止连字符，单独生成并持久化。
  const outBatchNo = `WD-${Date.now().toString(36).toUpperCase()}-${randomUUID().replace(/-/g, "").substring(0, 6).toUpperCase()}`
  const outBillNo = newTransferOutBillNo()

  let payableFen = 0
  let offsetFen = 0
  let autoApproved = false
  /** 本次占用的佣金行 id；事务外发起转账时要用它做幂等/回滚凭据。 */
  let claimedIds: string[] = []

  /**
   * 事务里做四件事：锁用户 → 算今日已提 → 选佣金行 → 占用并落单。
   *
   * 锁 users 行是为了给"单日额度"一个串行化点：两条并发请求各自读到同一个
   * 今日已提总额，就会双双通过额度校验。锁住同一行后，第二个事务必须等第一个
   * 提交完才能继续，读到的就是已经算上第一笔的总额。
   */
  try {
    await db.transaction(async (tx) => {
      await tx
        .select({ id: users.id })
        .from(users)
        .where(eq(users.id, session.userId))
        .for("update")

      const [todayRow] = await tx
        .select({ total: sum(withdrawalRequests.amount) })
        .from(withdrawalRequests)
        .where(
          and(
            eq(withdrawalRequests.partnerId, session.userId),
            inArray(withdrawalRequests.status, ["pending", "processing", "completed"]),
            sql`DATE(${withdrawalRequests.createdAt}) = CURDATE()`,
          ),
        )
      const todayFen = Number(todayRow?.total ?? 0)
      const dailyRemaining = Math.max(0, limits.dailyMaxFen - todayFen)
      const cap = Math.min(limits.maxFen, dailyRemaining)

      if (cap < WITHDRAW_MIN_FEN) {
        throw new Error("DAILY_LIMIT")
      }

      /**
       * 有退款回扣时，本次额度必须能覆盖「回扣 + 至少一分钱」。
       *
       * 欠款是"没抵完不让提"的，而单笔上限可能比欠款还小：例如欠款 300、
       * 上限 200 —— 无论怎么选都抵不完，用户会反复点提现、每次都被拒。
       * 与其让他猜，不如直接说清楚"额度不足以抵扣，请联系客服"。
       */
      if (debtTotal > 0 && debtTotal + WITHDRAW_MIN_FEN > cap) {
        throw new Error(`DEBT_EXCEEDS_CAP:${debtTotal}:${cap}`)
      }

      // 从最早的 available 行开始取，整行占用，不拆行。
      // 好处：佣金账本仍然"一行 = 一笔佣金 = 一次提现"，退款回扣、对账都不用改。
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
        .orderBy(asc(partnerCommissions.availableAt), asc(partnerCommissions.id))
        .for("update")

      if (rows.length === 0) throw new Error("INSUFFICIENT_BALANCE")

      const target = Math.min(requestedFen, cap)
      const selection = selectCommissionRows(rows.map((r) => ({ id: r.id, amount: r.commissionAmount })), target)
      const picked = selection.ids
      const selected = selection.amount

      if (picked.length === 0) {
        // 选不出任何一行，只有两种原因，必须分开报，否则会出现
        // 「¥17.40 超过 ¥200 上限」这种自相矛盾的文案：
        //   · cap < 最小行  → 额度（单笔上限/今日剩余）不够，行本身超了；
        //   · 申请 < 最小行  → 额度够，是用户填的金额小于最小一笔佣金。
        // 佣金整行占用、不能拆，所以第二种只能提示他按整笔金额填。
        const minRow = Math.min(...rows.map((r) => r.commissionAmount))
        throw new Error(`ROW_TOO_LARGE:${minRow}:${cap}:${requestedFen}`)
      }

      const offset = Math.min(selected, debtTotal)
      const payable = selected - offset
      if (payable < WITHDRAW_MIN_FEN) throw new Error("DEBT_BLOCKED")

      await tx
        .update(partnerCommissions)
        .set({ status: "withdrawn" })
        .where(
          and(
            eq(partnerCommissions.partnerId, session.userId),
            eq(partnerCommissions.status, "available"),
            inArray(partnerCommissions.id, picked),
          ),
        )

      // 抵扣欠款：只结清**本次读到并计入 offset 的那几行**。
      // 不能用「partner_id + 未结清」当条件：debtRows 是在事务外读的，
      // 这期间可能有新的退款回扣写进来 —— 那样会把一笔没算进 payable 的欠款
      // 直接标成已抵扣，等于平台替用户免了这笔钱。
      if (offset > 0 && debtRows.length > 0) {
        await tx
          .update(partnerDebts)
          .set({ settledAt: new Date(), settledWithdrawalId: requestId })
          .where(
            and(
              eq(partnerDebts.partnerId, session.userId),
              isNull(partnerDebts.settledAt),
              inArray(partnerDebts.id, debtRows.map((r) => r.id)),
            ),
          )
      }

      const auto = payable <= limits.autoApproveFen
      await tx.insert(withdrawalRequests).values({
        id: requestId,
        partnerId: session.userId,
        wechatOpenid: promoter.wechatOpenid,
        partnerTradeNo: outBatchNo,
        outBillNo,
        amount: payable,
        status: "pending",
        // handled_* 在 pending 单上表示「审核结论」，不是「到账核对」。
        // 批量出款只处理 handled_by 非空的单子，所以自动审核/人工审核
        // 都能被同一个查询捞到，不需要新增状态值（避免改表）。
        handledBy: auto ? "auto" : null,
        handledAt: auto ? new Date() : null,
        handledNote: auto ? "额度内自动审核通过" : null,
        claimedCommissionIds: JSON.stringify(picked),
      })

      offsetFen = offset
      payableFen = payable
      autoApproved = auto
      claimedIds = picked
    })
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    if (msg === "INSUFFICIENT_BALANCE") {
      return NextResponse.json({ error: "可提现余额不足" }, { status: 400 })
    }
    if (msg === "DAILY_LIMIT") {
      return NextResponse.json(
        {
          error: `今日提现额度已用完（单日上限 ${fmtFen(limits.dailyMaxFen)}），请明天再试`,
          code: "daily_limit",
        },
        { status: 429 },
      )
    }
    if (msg.startsWith("ROW_TOO_LARGE:")) {
      const [, rowFen, capFen, requestedFen] = msg.split(":")
      const minRow = Number(rowFen)
      const cap = Number(capFen)
      const requested = Number(requestedFen)

      // 用户填的钱不够最小一笔：额度是够的，问题在金额。
      // 这是「看着最低 ¥10 就填 10」最常见的误用，必须直说该填多少。
      if (cap >= minRow && requested < minRow) {
        return NextResponse.json(
          {
            error: `你最小的一笔佣金是 ${fmtFen(minRow)}，本次申请 ${fmtFen(requested)} 不够整笔提取。佣金按整笔占用、不能拆开提，请填写 ${fmtFen(minRow)} 或更大金额`,
            code: "below_smallest_row",
          },
          { status: 400 },
        )
      }

      // 额度本身不够（单笔上限或今日剩余小于最小一笔佣金）
      return NextResponse.json(
        {
          error: `你最小的一笔佣金 ${fmtFen(minRow)} 超过当前可提额度 ${fmtFen(cap)}，暂时无法提现。平台正在申请提额，请稍后再试或联系客服`,
          code: "row_too_large",
        },
        { status: 400 },
      )
    }
    if (msg === "DEBT_BLOCKED") {
      return NextResponse.json(
        {
          error: `本次提现将先抵扣退款回扣，抵扣后不足 ${fmtFen(WITHDRAW_MIN_FEN)}`,
          code: "debt_offset",
        },
        { status: 400 },
      )
    }
    if (msg.startsWith("DEBT_EXCEEDS_CAP:")) {
      const [, debtFen, capFen] = msg.split(":")
      return NextResponse.json(
        {
          error: `你有 ${fmtFen(Number(debtFen))} 退款回扣需要先抵扣，但当前单笔上限只有 ${fmtFen(Number(capFen))}，一次抵不完。请联系客服处理（提额后可自动抵扣）`,
          code: "debt_exceeds_cap",
        },
        { status: 400 },
      )
    }
    console.error("[Withdraw] Claim transaction failed:", e)
    return NextResponse.json({ error: "提现失败，请稍后重试" }, { status: 500 })
  }

  /**
   * ── 即日结：额度内自动审核的单子，落单后立刻发起转账 ─────────────────────
   *
   * 以前这里是「只落 pending，等每天 10:30 的批量任务」，用户实际是 T+1 到账。
   * 现在改成申请即发起（`PAYOUT_MODE=wechat` 时），这样「当日可提、即日结」
   * 才是代码真实的行为，而不只是文案。
   *
   * 失败/结果未知都不回滚（钱可能已经出去了），沿用 execute 内置的状态机：
   *   · 明确 4xx → 保持 pending，由每小时 :07 的兜底任务重试；
   *   · 超时/5xx/ALREADY_EXISTS → processing，等查单收口。
   *
   * `review` 模式（商家转账权限未开通，当前生产就是这个模式）不发请求，
   * 只落单：由运营当日线下转账后 `mark_paid`。绝不在这里假装已到账。
   */
  let payout: PayoutOutcome | null = null
  let settlementMessage = autoApproved
    ? "提现已提交，平台将在当日完成转账"
    : "提现已提交，平台审核后当日转账"

  if (autoApproved && payoutMode() === "wechat" && isWeChatPayConfigured() && transferConfig()) {
    try {
      payout = await executePendingWithdrawal({
        id: requestId,
        partnerId: session.userId,
        amount: payableFen,
        openid: promoter.wechatOpenid,
        outBillNo,
        claimedCommissionIds: JSON.stringify(claimedIds),
      })

      if (payout.result === "paid") {
        settlementMessage = `提现已到账：${fmtFen(payableFen)} 已转入你的微信零钱`
      } else if (payout.result === "awaiting") {
        settlementMessage = `提现已发起，${fmtFen(payableFen)} 待你在微信内确认收款后到账`
      } else if (payout.result === "failed") {
        settlementMessage = "提现已提交，平台会在当日重试转账"
      } else if (payout.result === "uncertain") {
        settlementMessage = "提现已提交，平台正在核对转账结果"
      } else if (payout.result === "no_openid") {
        // 请求入口已校验过 openid，走到这里说明账号数据在事务期间变了。
        // 不谎报到账，交给运维处理。
        settlementMessage = "提现已提交，请联系客服核对收款微信"
      }
    } catch (e) {
      // 佣金已占用、单子已落库，**不能再把请求判成失败** —— 否则用户会以为没提交、
      // 再点一次。保持 pending，由每小时 :07 的兜底任务重试。
      console.error("[Withdraw] 发起转账异常，保持 pending 待兜底:", requestId, e)
      payout = null
      settlementMessage = "提现已提交，平台正在处理转账"
    }
  }

  // 已发起转账（awaiting/paid）时，execute 内部已经发过「待确认/已到账」通知；
  // 再补一条「已提交」只会让用户以为有两笔钱。其余情况由这里补提交回执。
  const payoutNotified = payout?.result === "paid" || payout?.result === "awaiting"
  if (!payoutNotified) {
    await pushNotice({
      userId: session.userId,
      kind: "withdraw_review",
      title: autoApproved ? "提现已提交，当日出款" : "提现已提交，当日审核",
      body: `${fmtFen(payableFen)} ${autoApproved ? "已通过自动审核，平台当日发起转账" : "已提交，平台审核后当日发起转账"}${offsetFen > 0 ? `；本次先抵扣了退款回扣 ${fmtFen(offsetFen)}` : ""}。到账时间以微信收款确认为准。`,
      link: "/home/partner",
    }).catch((e) => console.error("[Withdraw] 通知发送失败（不影响提现）:", e))
  }

  // 抵扣了退款回扣时单独说一声：用户看到的「可提现」比「到账」多，
  // 不解释就会以为平台吞了差额（协议承诺了从余额里扣，界面必须写明扣了多少）。
  if (offsetFen > 0) {
    await pushNotice({
      userId: session.userId,
      kind: "debt_offset",
      title: "退款回扣已抵扣",
      body: `本次提现抵扣了 ${fmtFen(offsetFen)} 的退款回扣（因被邀请人退款产生）。`,
      link: "/home/partner",
    }).catch((e) => console.error("[Withdraw] 抵扣通知发送失败:", e))
  }

  return NextResponse.json({
    success: true,
    requestedAmount: requestedFen,
    amount: payableFen,
    offsetFen,
    outBatchNo,
    status:
      payout?.result === "paid"
        ? "completed"
        : payout?.result === "awaiting" || payout?.result === "uncertain"
          ? "processing"
          : "pending",
    awaitingReview: !autoApproved,
    // 只回「结果类别」，不回微信原始错误串（NOT_ENOUGH / IP 白名单等平台侧报错
    // 只应进后台与日志，透给用户会被读成「平台在赖账」）。
    payout: payout ? { result: payout.result } : null,
    mode: payoutMode(),
    message: settlementMessage,
  })
}