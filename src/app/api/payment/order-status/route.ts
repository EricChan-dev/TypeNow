import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { paymentOrders } from "@/lib/db/schema"
import { getSession } from "@/lib/auth/session"
import { eq, and } from "drizzle-orm"
import { queryOrder } from "@/lib/wechat-pay"
import { queryAlipayTrade } from "@/lib/alipay"
import { activatePaidOrderSafely, awardInvitePurchaseSafely } from "@/lib/payment-activation"
import { affectedRows } from "@/lib/db/affected-rows"
import { expireStaleOrders } from "@/lib/expiry-sweep"

/**
 * 微信查单：`TRADE_SUCCESS` 才算付成功，返回 transaction_id。
 *
 * 查不到/未支付都返回 null —— 调用方据此保持 pending，等下一轮或回调。
 */
async function probeWechat(outTradeNo: string): Promise<{ transactionId: string | null } | null> {
  const wxOrder = await queryOrder(outTradeNo)
  return wxOrder.trade_state === "SUCCESS" ? { transactionId: wxOrder.transaction_id ?? null } : null
}

/**
 * 支付宝查单（主动拉，对应 notify 的「等对方推」）。
 *
 * 为什么必须有这条：支付宝这条链路过去只靠异步通知落账，
 * 通知一旦丢（notify_url 写错、服务器 5xx、用户付完立刻关页面），
 * 订单就永远停在 pending —— 钱已经收了，会员却开不出来，
 * 而前端轮询只会一直显示「待支付」。
 *
 * 判定口径与 `payment/alipay/notify` 保持一致：
 *   · code=10000 且 trade_status ∈ {TRADE_SUCCESS, TRADE_FINISHED}；
 *   · amount 允许 1 分误差（支付宝回的是「元」字符串）。
 */
async function probeAlipay(
  outTradeNo: string,
  expectedFen: number,
): Promise<{ transactionId: string | null } | null> {
  const res = await queryAlipayTrade(outTradeNo)
  if (res.code !== "10000") return null

  const node = (res.raw.alipay_trade_query_response ?? {}) as Record<string, unknown>
  const tradeStatus = String(node.trade_status ?? "")
  if (tradeStatus !== "TRADE_SUCCESS" && tradeStatus !== "TRADE_FINISHED") return null

  const total = Number(node.total_amount)
  if (Number.isFinite(total)) {
    const alipayFen = Math.round(total * 100)
    if (Math.abs(alipayFen - expectedFen) > 1) {
      console.error(
        `[payment/order-status] 支付宝查单金额不符: ${outTradeNo} local=${expectedFen} alipay=${alipayFen}`,
      )
      return null
    }
  }

  return { transactionId: node.trade_no ? String(node.trade_no) : null }
}

export async function GET(request: Request) {
  try {
    if (!db) return NextResponse.json({ error: "服务未配置" }, { status: 500 })

    const session = await getSession()
    if (!session) return NextResponse.json({ error: "请先登录" }, { status: 401 })

    const { searchParams } = new URL(request.url)
    const outTradeNo = searchParams.get("out_trade_no")
    if (!outTradeNo) return NextResponse.json({ error: "Missing out_trade_no" }, { status: 400 })

    // 先把该用户超时未支付的订单标成 expired，再读 —— 否则下面会拿一个
    // 逻辑上早已作废的 pending 单去微信查单（白跑一次网络请求，还可能把
    // "已过期"报成"待支付"）。
    await expireStaleOrders(session.userId).catch((e: unknown) => {
      console.error("[payment/order-status] 清理超时订单失败（继续查单）:", e)
    })

    const [order] = await db
      .select({
        id: paymentOrders.id,
        status: paymentOrders.status,
        plan: paymentOrders.plan,
        amount: paymentOrders.amount,
        // 查单必须按下单渠道走：支付宝单拿去微信查，永远只会返回 NOTPAY
        provider: paymentOrders.provider,
      })
      .from(paymentOrders)
      .where(and(eq(paymentOrders.outTradeNo, outTradeNo), eq(paymentOrders.userId, session.userId)))
      .limit(1)

    if (!order) return NextResponse.json({ error: "订单不存在" }, { status: 404 })

    if (order.status === "pending") {
      try {
        const paid =
          order.provider === "alipay"
            ? await probeAlipay(outTradeNo, order.amount)
            : await probeWechat(outTradeNo)
        if (paid) {
          // 原子占用订单：与 /api/payment/notify、alipay/notify 使用同一套条件更新。
          // 此前这里是无条件 UPDATE，如果用户在支付页轮询的同时回调到达，
          // 两条路径都会各自调用 activateSubscription，会员时长被开两次。
          const updateResult = await db
            .update(paymentOrders)
            .set({ status: "paid", transactionId: paid.transactionId, paidAt: new Date() })
            .where(and(eq(paymentOrders.id, order.id), eq(paymentOrders.status, "pending")))

          if (affectedRows(updateResult) > 0) {
            // 激活失败会回退为 pending（与 notify 同一约定），让回调或下一次
            // 轮询补开 —— 不能把订单留在 paid，否则没有任何路径能再补救。
            const outcome = await activatePaidOrderSafely({
              userId: session.userId,
              orderId: order.id,
              plan: order.plan as "monthly" | "quarterly" | "yearly" | "partner",
              amount: order.amount,
              logPrefix: "payment/order-status",
            })
            if (outcome === "rolled_back") {
              // 回到待处理态：客户端继续轮询，后续轮询/回调会再次尝试激活
              return NextResponse.json({ status: "pending", plan: order.plan })
            }
            // 首购奖励与 notify 对齐：轮询先到也不能漏发（幂等由 task_logs 唯一键保证）
            await awardInvitePurchaseSafely(session.userId, order.plan, "payment/order-status")
            return NextResponse.json({ status: "paid", plan: order.plan })
          }

          // 抢单失败说明回调/另一次轮询已经处理过，回读真实状态再应答
          const [fresh] = await db
            .select({ status: paymentOrders.status, plan: paymentOrders.plan })
            .from(paymentOrders)
            .where(eq(paymentOrders.id, order.id))
            .limit(1)
          return NextResponse.json({ status: fresh?.status ?? "paid", plan: fresh?.plan ?? order.plan })
        }
      } catch (err) {
        // 这个 catch 只兜「微信查单失败就沿用本地状态」的场景。激活失败不会
        // 到这里 —— activatePaidOrderSafely 内部已回退 pending 并自带日志；
        // 查单失败时订单仍是 pending，微信回调必然会到并补开。
        console.error("[payment/order-status] 查单失败（沿用本地状态，等待回调）:", err)
      }
    }

    return NextResponse.json({ status: order.status, plan: order.plan })
  } catch (err) {
    console.error("Order status error:", err)
    return NextResponse.json({ error: "查询失败" }, { status: 500 })
  }
}
