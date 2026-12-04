import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { partnerCommissions, partnerDebts, withdrawalRequests, users } from "@/lib/db/schema"
import { getSession } from "@/lib/auth/session"
import { eq, and, inArray, isNull, lte, asc, sum, count, ne, sql } from "drizzle-orm"
import { randomUUID } from "crypto"
import { WITHDRAW_MIN_FEN, fmtFen, withdrawProgress } from "@/lib/partner-rules"
import { withdrawLimits, withdrawHeadroom, payoutMode, payoutModeAllows } from "@/lib/payout/config"
import { checkRateLimit } from "@/lib/rate-limit"
import { pushNotice } from "@/lib/notices"
import { notifyWithdrawSubmitted } from "@/lib/oa-notify"
import { trustedRequestOrigin } from "@/lib/request-origin"
import {
  activeTransferAuthorization,
  executePendingWithdrawal,
  payoutChannelReady,
  type PayoutOutcome,
} from "@/lib/payout/execute"
import { splitTransferPlan } from "@/lib/payout/split"
import { newTransferOutBillNo } from "@/lib/wechat-pay"
import { parseWithdrawAmount, selectCommissionRows } from "@/lib/withdraw-amount"
import { WITHDRAW_CUTOFF_LABEL, estimateWithdrawEta, withdrawEtaSentence, withdrawBatchDate } from "@/lib/withdraw-settlement"
import { loadChannelConfig } from "@/lib/channel-config"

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
    .select({
      isPartner: users.isPartner,
      wechatOpenid: users.wechatOpenid,
      alipayAccount: users.alipayAccount,
      alipayRealName: users.alipayRealName,
    })
    .from(users)
    .where(eq(users.id, session.userId))
    .limit(1)

  if (!promoter) {
    return NextResponse.json({ error: "账号不存在" }, { status: 403 })
  }
  if (!promoter.isPartner) {
    return NextResponse.json({ error: "请先开通合伙人版" }, { status: 403 })
  }

  const channelConfig = loadChannelConfig()
  let body: { amount?: unknown; payoutProvider?: unknown } = {}
  try { body = await request.json() } catch { /* empty body is invalid below */ }
  const payoutProvider = body.payoutProvider === "alipay" ? "alipay" : "wechat"
  if (payoutProvider === "wechat") {
    if (!channelConfig.payoutWechatEnabled) return NextResponse.json({ error: "微信提现暂未开放" }, { status: 403 })
    if (!promoter.wechatOpenid) return NextResponse.json({ error: "请先绑定微信账号以接收转账" }, { status: 400 })
  } else {
    if (!channelConfig.payoutAlipayEnabled) return NextResponse.json({ error: "支付宝提现暂未开放" }, { status: 403 })
    if (!promoter.alipayAccount || !promoter.alipayRealName) {
      return NextResponse.json({ error: "请先绑定支付宝账号和实名信息" }, { status: 400 })
    }
  }

  /**
   * 通道开关就是唯一口径，不再额外校验模式。
   *
   * 2026-11 这里曾有一道 `payoutModeForbids()` 的补充校验，为的是兜住
   * 「只改了 `PAYOUT_MODE`、忘了关 `PAYOUT_ALIPAY_ENABLED`」这种半配置 ——
   * 那时模式与开关是两套独立真相。现在 `loadChannelConfig()` 的出款开关
   * 直接由 `PAYOUT_MODE` 推导（见 lib/channel-config），矛盾态不可构造，
   * 上面两道 403 已经等价覆盖，再校验一次只会让两处口径各自演化。
   */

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

  // 额度按通道分别计算：微信的 ¥200/¥2,000/¥50,000 与支付宝不是同一本账，
  // 混在一起算会让走支付宝的用户被微信的日额度卡住（反之亦然）。
  const limits = withdrawLimits(payoutProvider)
  const providerLabel = payoutProvider === "alipay" ? "支付宝" : "微信"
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
          ? `可提现余额不足 ${fmtFen(WITHDRAW_MIN_FEN)}（平台最低提现金额）`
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

      /**
       * ── 每人每天只能提现一次（2026-11-19 业务确认）────────────────────────
       *
       * 为什么放在锁之后：这条规则和单日额度一样，必须有一个串行化点，否则用户
       * 双击/连点两下就能落两单。users 行锁就是那个点。
       *
       * 口径：
       *   · 按上海时间的自然日算（`DATE(created_at) = CURDATE()`，与今日额度同一口径）；
       *   · **`failed` 不计入** —— 出款失败的钱已经退回可提现余额，是平台侧
       *     （余额不足、通道故障）的问题，不该罚用户当天不能重来；
       *   · `pending / processing / completed` 都算「今天提过了」，包括等审核的单子。
       */
      const [todayCountRow] = await tx
        .select({ n: count() })
        .from(withdrawalRequests)
        .where(
          and(
            eq(withdrawalRequests.partnerId, session.userId),
            ne(withdrawalRequests.status, "failed"),
            sql`DATE(${withdrawalRequests.createdAt}) = CURDATE()`,
          ),
        )
      if (Number(todayCountRow?.n ?? 0) > 0) {
        throw new Error("DAILY_ONCE")
      }

      const [todayRow] = await tx
        .select({ total: sum(withdrawalRequests.amount) })
        .from(withdrawalRequests)
        .where(
          and(
            eq(withdrawalRequests.partnerId, session.userId),
            eq(withdrawalRequests.payoutProvider, payoutProvider),
            inArray(withdrawalRequests.status, ["pending", "processing", "completed"]),
            sql`DATE(${withdrawalRequests.createdAt}) = CURDATE()`,
          ),
        )
      const todayFen = Number(todayRow?.total ?? 0)

      /**
       * 商户级今日已出款（所有用户共享 ¥50,000 的池子）。
       *
       * 为什么必须单独查：微信的单日额度是**商户号维度**的，不是每用户维度。只校验
       * 用户自己的 ¥2,000，规模化之后某一天会集体撞上 ¥50,000，那时才开始被微信
       * 拒单 —— 表现为"明明在额度内却打款失败"，只能靠事后查单收口。
       *
       * 口径：按 created_at 归日，并把 pending 一起算进去 —— 已审核待发的单子马上
       * 就要占用通道额度，提前扣掉才不会超发。
       *
       * ⚠️ 已知近似（故意的）：串行化点只有 users 行锁，每个用户各锁自己那行，所以
       * 两个**不同**用户并发申请时仍可能各自读到未含对方的总额，最多多放行几百元。
       * 这里刻意不加全局锁：超发部分会被微信侧拒绝，落到 execute.ts 既有的
       * 「明确失败 → 保持 pending → 逐小时重试」路径，不会重复打款、不会丢钱。
       * 另：跨日重试的单子占用的是**第二天**的通道额度，本地按 created_at 归日会漏算，
       * 同样由上述拒绝兜底。
       */
      const [merchantTodayRow] = await tx
        .select({ total: sum(withdrawalRequests.amount) })
        .from(withdrawalRequests)
        .where(
          and(
            eq(withdrawalRequests.payoutProvider, payoutProvider),
            inArray(withdrawalRequests.status, ["pending", "processing", "completed"]),
            sql`DATE(${withdrawalRequests.createdAt}) = CURDATE()`,
          ),
        )
      const merchantTodayFen = Number(merchantTodayRow?.total ?? 0)

      const headroom = withdrawHeadroom({
        limits,
        userUsedFen: todayFen,
        merchantUsedFen: merchantTodayFen,
      })
      const cap = headroom.capFen

      if (cap < WITHDRAW_MIN_FEN) {
        // 分清"你今天提够了"还是"平台今天出款额度用完了"：后者不是用户的错，
        // 让他「明天再试」之前得先说清是谁的额度没了，否则像是在踢皮球。
        throw new Error(headroom.limitedBy === "merchant_daily" ? "MERCHANT_LIMIT" : "DAILY_LIMIT")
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

      /**
       * 拆分可行性必须在**占用佣金之前**确认。
       *
       * 提现单可以超过单笔 ¥200（超出由 execute 拆成多笔），但笔数受两个约束：
       * 单笔上限决定了要拆几笔，而单日最多只能发 10 笔（¥2,000 ÷ ¥200）。
       * 如果 env 把单笔上限调小（比如 ¥100），一笔 ¥2,000 就要拆 20 笔 ——
       * 那是发不完的，必须当场拒绝，否则会留下"锁了钱、发不出去"的悬挂单。
       */
      const plan = splitTransferPlan(payable, { maxPerBillFen: limits.maxFen })
      if (!plan.ok) throw new Error(`SPLIT_UNPLANNABLE:${plan.error}`)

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

      // T+1 业务明确要求先人工审核；仅显式即时模式才允许自动审核。
      const auto = channelConfig.payoutSettlementMode !== "t_plus_1" && payable <= limits.autoApproveFen
      await tx.insert(withdrawalRequests).values({
        id: requestId,
        partnerId: session.userId,
        payoutProvider,
        payoutAccountSnapshot: payoutProvider === "wechat" ? promoter.wechatOpenid : promoter.alipayAccount,
        payoutRealNameSnapshot: payoutProvider === "alipay" ? promoter.alipayRealName : null,
        payoutBatchDate: withdrawBatchDate(new Date(), channelConfig.payoutCutoffHour),
        scheduledAt: new Date(),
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
    if (msg === "MERCHANT_LIMIT") {
      return NextResponse.json(
        {
          error: "平台今日出款额度已用完，请明天再试。你的可提现佣金不受影响",
          code: "merchant_daily_limit",
        },
        { status: 429 },
      )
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

      // 额度本身不够（单笔上限或今日剩余小于最小一笔佣金）。
      // 不能再说「平台正在申请提额」：单笔 ¥200 是微信通道的固定上限，不存在提额，
      // 说出来只是把用户拖进一个永远不会好转的等待。
      return NextResponse.json(
        {
          error: `你最小的一笔佣金 ${fmtFen(minRow)} 超过当前可提额度 ${fmtFen(cap)}：佣金按整笔占用、不能拆开提，而本次可提额度受${providerLabel}通道的单日限额约束（单笔到账 ${fmtFen(limits.maxFen)}、单人单日 ${fmtFen(limits.dailyMaxFen)}）。请联系客服协助处理`,
          code: "row_too_large",
        },
        { status: 400 },
      )
    }
    if (msg.startsWith("SPLIT_UNPLANNABLE:")) {
      return NextResponse.json(
        { error: msg.slice("SPLIT_UNPLANNABLE:".length), code: "split_unplannable" },
        { status: 400 },
      )
    }
    if (msg === "DAILY_ONCE") {
      return NextResponse.json(
        {
          error: `每人每天只能提现 1 次，明天再来。${WITHDRAW_CUTOFF_LABEL} 前提交当日到账，之后次日到账`,
          code: "daily_once",
        },
        { status: 409 },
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
      // 同样不能承诺"提额后可自动抵扣"：单笔上限固定在 ¥200，
      // 欠款 > ¥200 的用户靠等是等不出结果的，只能人工介入。
      return NextResponse.json(
        {
          error: `你有 ${fmtFen(Number(debtFen))} 退款回扣需要先抵扣，但当前可提额度只有 ${fmtFen(Number(capFen))}，一次抵不完。请联系客服处理`,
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
  // 对公账户出款窗口每天 17:00 截止：17 点前提交当日出款、之后顺延次日。
  // 这段文案过去硬编码「当日」，21 点提交的用户会以为当天就能到账。
  // 到账口径按通道分叉：微信要收款方点确认，支付宝是直接到账（2026-11-19）。
  const eta = estimateWithdrawEta(new Date(), payoutProvider)
  const etaSentence = withdrawEtaSentence(new Date(), payoutProvider)
  let settlementMessage = autoApproved
    ? `提现已提交，${etaSentence}`
    : `提现已提交，审核通过后${etaSentence}`

  // T+1 模式下申请只落单并等待晚间审核/次日批次，绝不能在这里即时出款。
  const settlementMode = channelConfig.payoutSettlementMode
  if (
    settlementMode !== "t_plus_1" &&
    autoApproved &&
    payoutModeAllows(payoutProvider) &&
    payoutChannelReady(payoutProvider)
  ) {
    try {
      payout = await executePendingWithdrawal({
        id: requestId,
        partnerId: session.userId,
        amount: payableFen,
        openid: promoter.wechatOpenid,
        outBillNo,
        claimedCommissionIds: JSON.stringify(claimedIds),
        // 缺这两个字段时 execute 会按微信重新推导收款人，支付宝单当场变 uncertain。
        // 线上真的踩过：单子落了 alipay，却拿 openid 去发转账。
        payoutProvider,
        payoutAccountSnapshot:
          payoutProvider === "wechat" ? promoter.wechatOpenid : promoter.alipayAccount,
        payoutRealNameSnapshot: payoutProvider === "alipay" ? promoter.alipayRealName : null,
      })

      if (payout.result === "paid") {
        settlementMessage =
          payoutProvider === "alipay"
            ? `提现已到账：${fmtFen(payableFen)} 已转入你绑定的支付宝账户`
            : `提现已到账：${fmtFen(payableFen)} 已转入你的微信零钱`
      } else if (payout.result === "awaiting") {
        settlementMessage = `提现已发起，${fmtFen(payableFen)} 待你在微信内确认收款后到账`
      } else if (payout.result === "partial") {
        // 钱已经部分到账，绝不能再说"重试"或"已提交"——那会让用户以为整笔都在路上
        settlementMessage = `提现已部分到账，差额需人工核对：${payout.error}`
      } else if (payout.result === "failed") {
        settlementMessage = `提现已提交，${etaSentence}`
      } else if (payout.result === "uncertain") {
        settlementMessage = "提现已提交，平台正在核对转账结果"
      } else if (payout.result === "no_openid" || payout.result === "no_recipient") {
        // 请求入口已校验过收款账号，走到这里说明账号数据在事务期间变了。
        // 不谎报到账，交给运维处理。
        settlementMessage = `提现已提交，请联系客服核对收款${providerLabel}账号`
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
      title: autoApproved ? `提现已提交，${eta.label}` : "提现已提交，待审核",
      body: `${fmtFen(payableFen)} ${autoApproved ? "已通过自动审核" : "已提交，平台审核通过后"}${eta.beforeCutoff ? `平台将于今日 ${WITHDRAW_CUTOFF_LABEL} 前发起转账` : `平台将于明日（${eta.etaDate.slice(5)}）发起转账`}${offsetFen > 0 ? `；本次先抵扣了退款回扣 ${fmtFen(offsetFen)}` : ""}。${
        payoutProvider === "alipay" ? "支付宝转账即时入账。" : "到账以微信收款确认为准。"
      }`,
      link: "/home/partner",
    }).catch((e) => console.error("[Withdraw] 通知发送失败（不影响提现）:", e))
    await notifyWithdrawSubmitted(
      session.userId,
      payableFen,
      payoutProvider === "alipay" ? "alipay" : "wechat",
      new Date(),
      trustedRequestOrigin(request),
    )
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

  /**
   * 拆单信息：让前端能提前说清"这笔会分几笔到账"。
   *
   * `needsAuth` = 要拆成多笔、但还没有生效中的免确认授权 —— 这时用户得在微信里
   * 逐笔点确认，体验明显不同，必须提前告知（而不是等他自己发现要点 2 次）。
   */
  const splitPlan = splitTransferPlan(payableFen, { maxPerBillFen: limits.maxFen })
  const splitAmounts = splitPlan.ok ? splitPlan.amounts : [payableFen]
  // 支付宝没有「用户确认收款」环节，拆几笔都不需要授权
  const needsAuth =
    payoutProvider === "wechat" &&
    splitAmounts.length > 1 &&
    !(await activeTransferAuthorization(session.userId))

  return NextResponse.json({
    success: true,
    split: { count: splitAmounts.length, amounts: splitAmounts },
    needsAuth,
    requestedAmount: requestedFen,
    amount: payableFen,
    offsetFen,
    outBatchNo,
    status:
      payout?.result === "paid"
        ? "completed"
        : payout?.result === "awaiting" ||
            payout?.result === "uncertain" ||
            payout?.result === "partial"
          ? "processing"
          : "pending",
    awaitingReview: !autoApproved,
    // 只回「结果类别」，不回微信原始错误串（NOT_ENOUGH / IP 白名单等平台侧报错
    // 只应进后台与日志，透给用户会被读成「平台在赖账」）。
    payout: payout ? { result: payout.result } : null,
    mode: payoutMode(),
    provider: payoutProvider,
    message: settlementMessage,
  })
}