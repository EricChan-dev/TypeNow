import { NextResponse } from "next/server"
import { and, eq, inArray, isNull, lte, sql } from "drizzle-orm"
import { db } from "@/lib/db"
import { partnerCommissions, partnerDebts, partnerRedeems, users } from "@/lib/db/schema"
import { getSession } from "@/lib/auth/session"
import { checkRateLimit } from "@/lib/rate-limit"
import { affectedRows } from "@/lib/db/affected-rows"
import { pushNotice } from "@/lib/notices"
import { fmtFen } from "@/lib/partner-rules"
import { redeemDays, redeemFenPerDay } from "@/lib/payout/redeem"

/**
 * 佣金兑换会员时长。
 *
 * 这是「提现」之外的第二条出口，也是冷启动阶段更重要的一条：
 *   · 不经过支付通道 → 没有单笔/单日/单月额度，没有手续费；
 *   · 不发钱给个人 → 没有个税扣缴与发票问题；
 *   · 用户立刻获得可用权益，不用等 T+1 审核。
 *
 * 资金不变式与提现一致：
 *   · 佣金行先原子占用（status → redeemed）再写流水，任何一步失败整笔回滚；
 *   · 兑换记录落 partner_redeems，金额/天数/佣金行 id 都可审计；
 *   · 兑换后发生退款，回扣走 partner_debts（见 lib/refund.ts 与 lib/subscription.ts），
 *     会员天数已经发出去了，不能假装没发生。
 *
 * 兑换是**全额**的：把当前所有 available 佣金一次性换成天数。
 * 不做"只换一部分"：佣金行不能拆，部分兑换要么记零头、要么留一堆碎片行，
 * 都是账本复杂度的净增加，而这个出口的定位就是"把余额清空成权益"。
 */
export async function POST() {
  if (!db) return NextResponse.json({ error: "服务未配置" }, { status: 500 })

  const session = await getSession()
  if (!session) return NextResponse.json({ error: "请先登录" }, { status: 401 })

  // 与提现同一道门禁：推广资格随合伙人版附赠（见 api/partner/withdraw 的说明）。
  const [promoter] = await db
    .select({ isPartner: users.isPartner })
    .from(users)
    .where(eq(users.id, session.userId))
    .limit(1)
  if (!promoter) return NextResponse.json({ error: "账号不存在" }, { status: 403 })
  if (!promoter.isPartner) {
    return NextResponse.json({ error: "请先开通合伙人版" }, { status: 403 })
  }

  // 兑换会改会员到期时间，属于写操作；限流防脚本刷（正常用户一天不会换两次）
  const limit = checkRateLimit("partner-redeem-user", session.userId, 5, 3600_000)
  if (!limit.allowed) {
    return NextResponse.json(
      { error: `操作过于频繁，请 ${limit.retryAfter} 秒后再试` },
      { status: 429 },
    )
  }

  const fenPerDay = redeemFenPerDay()

  // 历史 cooling 佣金到期解冻（与提现同一处理；2026-11 起新佣金直接 available）
  await db
    .update(partnerCommissions)
    .set({ status: "available" })
    .where(
      and(
        eq(partnerCommissions.partnerId, session.userId),
        eq(partnerCommissions.status, "cooling"),
        lte(partnerCommissions.availableAt, new Date()),
      ),
    )

  let amountFen = 0
  let days = 0

  try {
    await db.transaction(async (tx) => {
      // 锁用户行：兑换与提现共用同一把锁，避免两边同时把同一批佣金行改走
      await tx.select({ id: users.id }).from(users).where(eq(users.id, session.userId)).for("update")

      /**
       * 欠款校验（2026-10-24 补）。
       *
       * 提现路径一直有这道闸（见 api/partner/withdraw 的 `debt_offset`）：佣金被
       * 退款回扣后如果已经提走，会记一笔 partner_debts，下次提现先抵扣。
       * **兑换这条出口没有** —— 于是有欠款的推广员可以把账上 available 佣金
       * 全换成会员天数，欠款永远挂着，平台净亏。
       *
       * 口径与提现一致：欠款未清就不允许再走任何出口。这里不做自动抵扣，
       * 因为兑换是「把余额清零成权益」，抵扣后剩下的零头既不能兑换也不够提现，
       * 只会把账本搞碎；直接拦住、让用户先提现抵扣更清楚。
       */
      const [debt] = await tx
        .select({ total: sql<number>`COALESCE(SUM(${partnerDebts.amount}), 0)` })
        .from(partnerDebts)
        .where(and(eq(partnerDebts.partnerId, session.userId), isNull(partnerDebts.settledAt)))

      if (Number(debt?.total ?? 0) > 0) {
        throw new Error(`DEBT_OUTSTANDING:${Number(debt.total)}`)
      }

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

      if (rows.length === 0) throw new Error("INSUFFICIENT_BALANCE")

      const total = rows.reduce((s, r) => s + r.commissionAmount, 0)
      const grantDays = redeemDays(total, fenPerDay)
      if (grantDays < 1) throw new Error(`TOO_SMALL:${total}:${fenPerDay}`)

      const ids = rows.map((r) => r.id)

      // 条件更新：再兜一层 status='available'，防止并发路径已把某行改走
      const updated = await tx
        .update(partnerCommissions)
        .set({ status: "redeemed" })
        .where(
          and(
            eq(partnerCommissions.partnerId, session.userId),
            eq(partnerCommissions.status, "available"),
            inArray(partnerCommissions.id, ids),
          ),
        )
      // 行数对不上说明有并发（提现/另一笔兑换先占走了），整笔回滚
      if (affectedRows(updated) !== ids.length) throw new Error("CONFLICT")

      await tx.insert(partnerRedeems).values({
        partnerId: session.userId,
        amountFen: total,
        days: grantDays,
        commissionIds: JSON.stringify(ids),
      })

      // 延长会员：与 lib/auth/invite.ts 的 extendProDays 同一口径 ——
      // 用一条 SQL 在数据库侧算，避免「读到期时间 → JS 加天数 → 写回」的并发丢天数。
      await tx
        .update(users)
        .set({
          isPro: 1,
          proExpires: sql`TIMESTAMPADD(DAY, ${grantDays}, GREATEST(COALESCE(${users.proExpires}, NOW()), NOW()))`,
        })
        .where(eq(users.id, session.userId))

      amountFen = total
      days = grantDays
    })
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    if (msg === "INSUFFICIENT_BALANCE") {
      return NextResponse.json({ error: "暂无可兑换的佣金" }, { status: 400 })
    }
    if (msg.startsWith("TOO_SMALL:")) {
      const [, total, rate] = msg.split(":")
      return NextResponse.json(
        {
          error: `可兑换佣金 ${fmtFen(Number(total))} 不足 1 天（按 ${fmtFen(Number(rate))}/天折算），再累计一点就能兑换`,
          code: "too_small",
        },
        { status: 400 },
      )
    }
    if (msg === "CONFLICT") {
      return NextResponse.json({ error: "佣金状态已变化，请刷新后重试" }, { status: 409 })
    }
    if (msg.startsWith("DEBT_OUTSTANDING:")) {
      const debtFen = Number(msg.split(":")[1] ?? 0)
      return NextResponse.json(
        {
          error: `有一笔 ${fmtFen(debtFen)} 的退款欠款待抵扣，请先发起一次提现抵扣后再兑换`,
          code: "debt_outstanding",
          debtFen,
        },
        { status: 409 },
      )
    }
    console.error("[Redeem] 兑换失败:", e)
    return NextResponse.json({ error: "兑换失败，请稍后重试" }, { status: 500 })
  }

  const [row] = await db
    .select({ proExpires: users.proExpires })
    .from(users)
    .where(eq(users.id, session.userId))
    .limit(1)

  await pushNotice({
    userId: session.userId,
    kind: "redeem_success",
    title: "佣金已兑换会员时长",
    body: `${fmtFen(amountFen)} 佣金已兑换 ${days} 天会员，会员有效期延长至 ${row?.proExpires ? new Date(row.proExpires).toLocaleDateString("zh-CN") : "—"}。`,
    link: "/home/partner",
  }).catch((e) => console.error("[Redeem] 通知发送失败（不影响兑换）:", e))

  return NextResponse.json({
    success: true,
    amountFen,
    days,
    fenPerDay,
    proExpires: row?.proExpires ?? null,
  })
}
