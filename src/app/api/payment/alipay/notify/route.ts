import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { paymentOrders } from "@/lib/db/schema"
import { and, eq } from "drizzle-orm"
import { affectedRows } from "@/lib/db/affected-rows"
import { getAlipayConfig, verifyAlipayNotify } from "@/lib/alipay"
import { activateSubscription } from "@/lib/subscription"
import { activatePaidOrderSafely, awardInvitePurchaseSafely } from "@/lib/payment-activation"
import { settleAlipayCommission } from "@/lib/partner-settle"
import { notifyPaymentSuccess } from "@/lib/oa-notify"
import { trustedRequestOrigin } from "@/lib/request-origin"
import { findPlan } from "@/lib/pricing"

/**
 * 支付宝异步通知。
 *
 * 与微信 v3 的差异要留意：
 *   · 报文是 form-urlencoded，不是 JSON；字段直接在顶层，没有加密 resource。
 *   · 验签要用**支付宝公钥**，且待签名串必须按 key 重排、排除 sign / sign_type。
 *   · 成功应答必须是**纯文本 `success`**（不是 JSON，否则支付宝会一直重试）。
 *   · trade_status 只有 TRADE_SUCCESS / TRADE_FINISHED 算付款成功；等待付款
 *     （WAIT_BUYER_PAY）、已关闭、退款都不应该开通会员。
 *
 * 激活与分账的顺序：先激活（幂等，重试安全），再分账（失败不影响开通）。
 */

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const OK = new NextResponse("success", { status: 200, headers: { "Content-Type": "text/plain" } })
const FAIL = (message: string, status = 400) =>
  new NextResponse(message, { status, headers: { "Content-Type": "text/plain" } })

export async function POST(request: Request) {
  try {
    const form = await request.formData()
    const params: Record<string, string> = {}
    for (const [k, v] of form.entries()) params[k] = typeof v === "string" ? v : ""

    if (!verifyAlipayNotify(params)) {
      console.error("[Alipay notify] 验签失败", params.out_trade_no ?? "")
      return FAIL("invalid signature", 401)
    }

    const config = getAlipayConfig()
    if (!config) return FAIL("service not configured", 500)

    // 卖家校验：同一套密钥对接多个 PID 时，避免把别人的订单当自己的开通。
    if (config.sellerId && params.seller_id && params.seller_id !== config.sellerId) {
      console.error(`[Alipay notify] seller_id 不匹配: ${params.seller_id}`)
      return FAIL("seller mismatch")
    }

    const outTradeNo = params.out_trade_no
    if (!outTradeNo) return FAIL("missing out_trade_no")

    const tradeStatus = params.trade_status
    if (tradeStatus !== "TRADE_SUCCESS" && tradeStatus !== "TRADE_FINISHED") {
      // 非终态（等待付款/已关闭/退款完成）不入账，但要回 success，否则支付宝会重试。
      return OK
    }

    if (!db) return FAIL("service not configured", 500)

    const [existing] = await db
      .select()
      .from(paymentOrders)
      .where(eq(paymentOrders.outTradeNo, outTradeNo))
      .limit(1)

    if (!existing) {
      console.error(`[Alipay notify] 订单不存在: ${outTradeNo}`)
      return FAIL("order not found", 404)
    }

    // 金额交叉校验：阿里返回的是「元」字符串，允许 1 分的格式化误差。
    const notifiedYuan = Number(params.total_amount)
    if (Number.isFinite(notifiedYuan)) {
      const notifiedFen = Math.round(notifiedYuan * 100)
      if (Math.abs(notifiedFen - existing.amount) > 1) {
        console.error(
          `[Alipay notify] 金额不匹配: out_trade_no=${outTradeNo} local=${existing.amount} alipay=${notifiedFen}`,
        )
        return FAIL("amount mismatch")
      }
    }

    const transactionId = params.trade_no ?? null

    // 原子占用：并发/重复通知只有一个能把 pending 翻成 paid。
    const updated = await db
      .update(paymentOrders)
      .set({ status: "paid", transactionId, paidAt: new Date() })
      .where(and(eq(paymentOrders.id, existing.id), eq(paymentOrders.status, "pending")))

    if (affectedRows(updated) === 0) {
      // 已处理过（重复通知）或过期后付款：两种都按幂等补齐激活，再回 success。
      if (existing.status === "expired") {
        const recovered = await db
          .update(paymentOrders)
          .set({ status: "paid", transactionId, paidAt: new Date() })
          .where(and(eq(paymentOrders.id, existing.id), eq(paymentOrders.status, "expired")))
        if (affectedRows(recovered) > 0) {
          console.warn(`[Alipay notify] 超时订单被支付，纠正 expired→paid: ${outTradeNo}`)
        }
      }
      try {
        await activateSubscription(existing.userId, existing.plan, existing.id, existing.amount)
      } catch (err) {
        console.error("[Alipay notify] 补偿激活失败，等待支付宝重试:", err)
        return FAIL("activation failed", 500)
      }
      await settleAlipayCommission({ orderId: existing.id, provider: existing.provider })
      return OK
    }

    const outcome = await activatePaidOrderSafely({
      userId: existing.userId,
      orderId: existing.id,
      plan: existing.plan,
      amount: existing.amount,
      logPrefix: "AlipayNotify",
    })
    if (outcome === "rolled_back") {
      return FAIL("activation failed", 500)
    }

    // 佣金已由 activateSubscription 写入（partner_commissions），这里做「当场分账」。
    // 失败只记日志，不影响订单状态（会员已开通，钱留在合伙人余额里可提现）。
    await settleAlipayCommission({ orderId: existing.id, provider: existing.provider })

    await awardInvitePurchaseSafely(existing.userId, existing.plan, "AlipayNotify")

    await notifyPaymentSuccess(
      existing.userId,
      {
        orderNo: existing.outTradeNo,
        product: findPlan(existing.plan)?.label ?? existing.plan,
        amountFen: existing.amount,
        paidAt: new Date(),
        method: "alipay",
      },
      trustedRequestOrigin(request),
    )

    return OK
  } catch (err) {
    console.error("[Alipay notify] error:", err)
    return FAIL("internal error", 500)
  }
}
