import { db } from "@/lib/db"
import { partnerCommissions, users } from "@/lib/db/schema"
import { eq } from "drizzle-orm"
import { bindAlipayRoyaltyRelation, isAlipayConfigured, settleAlipayOrder } from "@/lib/alipay"
import { isAlipayChannelDisabled, isAlipayRoyaltySettleEnabled } from "@/lib/alipay-channel"

/**
 * 支付成功后的「当场分账」。
 *
 * 三条硬约束（决定了这个函数能做什么、不能做什么）：
 *
 * 1. **只有支付宝交易能分账。** 支付宝的 `trade.order.settle` 拆分的是
 *    支付宝交易里的资金；微信支付的订单在微信侧，支付宝碰不到。所以微信
 *    成交的订单仍然走原来的「佣金入账 → 提现」，这里直接跳过。
 * 2. **合伙人必须先绑定支付宝**（账号 + 实名），且分账关系已绑定；
 *    否则跳过 —— 钱留在余额里，等他绑完再提现。
 * 3. **失败不能让开通失败。** 会员已经生效了，分账是附加动作：失败只记
 *    CRITICAL 日志、佣金保持 `available`（仍可提现），绝不能让支付回调 500。
 *    唯一例外是"已结算但本地没写成"—— 靠 out_request_no 幂等，重试安全。
 *
 * `out_request_no` 用**佣金行的 id**：同一笔佣金重复调用只会成功一次，
 * 这是防重复打款的第一道闸（第二道是 status 条件更新）。
 */

export type SettleOutcome = "settled" | "skipped" | "failed"

interface SettleInput {
  orderId: string
  /** payment_orders.provider：'alipay' 才可能分账。 */
  provider: string | null | undefined
}

export async function settleAlipayCommission({ orderId, provider }: SettleInput): Promise<SettleOutcome> {
  if (provider !== "alipay") return "skipped"
  // 2026-11-19 口径：支付宝**收款**已经开了（用户能选支付宝付款），但「分账」
  // （钱当场打到合伙人支付宝）要等商家转账/分账能力开通，由 PAYOUT_ALIPAY_SETTLE_ENABLED
  // 单独控制，默认关。所以这里第一道闸就返回 skipped —— 佣金留在余额走提现。
  // 上面的渠道开关仍然保留：显式停用支付宝时更不能走分账。
  if (isAlipayChannelDisabled()) return "skipped"
  if (!isAlipayRoyaltySettleEnabled()) return "skipped"
  if (!isAlipayConfigured()) return "skipped"
  if (!db) return "skipped"

  const [row] = await db
    .select({
      commissionId: partnerCommissions.id,
      amount: partnerCommissions.commissionAmount,
      status: partnerCommissions.status,
      partnerId: partnerCommissions.partnerId,
      alipayAccount: users.alipayAccount,
      alipayRealName: users.alipayRealName,
      relationBound: users.alipayRelationBound,
      isPartner: users.isPartner,
    })
    .from(partnerCommissions)
    .innerJoin(users, eq(users.id, partnerCommissions.partnerId))
    .where(eq(partnerCommissions.orderId, orderId))
    .limit(1)

  if (!row) return "skipped"
  if (!row.isPartner) return "skipped"
  if (row.status !== "available") return "skipped"
  if (!row.alipayAccount || !row.alipayRealName) {
    console.log(`[settle] 合伙人未绑定支付宝，佣金留在余额: partner=${row.partnerId} order=${orderId}`)
    return "skipped"
  }

  // 分账关系只需绑一次；已有标记就不再打扰支付宝（绑定接口本身也幂等，
  // 但每笔订单都多打一次网络请求没有意义）。
  if (!row.relationBound) {
    const bind = await bindAlipayRoyaltyRelation({
      outRequestNo: `bind-${row.partnerId}`,
      account: row.alipayAccount,
      name: row.alipayRealName,
    })
    // 已绑定过时支付宝会返回业务错误，视作成功即可（不能因为重复绑就放弃这笔钱）。
    const bindOk = bind.code === "10000" || /已(经)?绑定|exist/i.test(bind.subMsg ?? bind.msg ?? "")
    if (!bindOk) {
      console.error(
        `[settle][CRITICAL] 分账关系绑定失败: partner=${row.partnerId} code=${bind.code} msg=${bind.msg} sub=${bind.subCode}/${bind.subMsg}`,
      )
      return "failed"
    }
    await db.update(users).set({ alipayRelationBound: 1 }).where(eq(users.id, row.partnerId))
  }

  try {
    const result = await settleAlipayOrder({
      outTradeNo: orderId,
      outRequestNo: row.commissionId,
      receivers: [
        {
          account: row.alipayAccount,
          name: row.alipayRealName,
          amountFen: row.amount,
          desc: "推广佣金",
        },
      ],
    })

    if (result.code !== "10000") {
      console.error(
        `[settle][CRITICAL] 分账失败（佣金保持可提现）: order=${orderId} partner=${row.partnerId} ` +
          `code=${result.code} msg=${result.msg} sub=${result.subCode}/${result.subMsg}`,
      )
      return "failed"
    }

    await db
      .update(partnerCommissions)
      .set({ status: "settled", settleNo: row.commissionId, settledAt: new Date() })
      .where(eq(partnerCommissions.id, row.commissionId))

    console.log(`[settle] 已分账: order=${orderId} partner=${row.partnerId} amount=${row.amount}`)
    return "settled"
  } catch (err) {
    console.error(`[settle][CRITICAL] 分账异常（佣金保持可提现）: order=${orderId}`, err)
    return "failed"
  }
}
