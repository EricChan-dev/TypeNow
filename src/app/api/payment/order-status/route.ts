import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { paymentOrders } from "@/lib/db/schema"
import { getSession } from "@/lib/auth/session"
import { eq, and } from "drizzle-orm"
import { queryOrder } from "@/lib/wechat-pay"
import { activatePaidOrderSafely, awardInvitePurchaseSafely } from "@/lib/payment-activation"
import { affectedRows } from "@/lib/db/affected-rows"
import { expireStaleOrders } from "@/lib/expiry-sweep"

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
      .select({ id: paymentOrders.id, status: paymentOrders.status, plan: paymentOrders.plan, amount: paymentOrders.amount })
      .from(paymentOrders)
      .where(and(eq(paymentOrders.outTradeNo, outTradeNo), eq(paymentOrders.userId, session.userId)))
      .limit(1)

    if (!order) return NextResponse.json({ error: "订单不存在" }, { status: 404 })

    if (order.status === "pending") {
      try {
        const wxOrder = await queryOrder(outTradeNo)
        if (wxOrder.trade_state === "SUCCESS") {
          // 原子占用订单：与 /api/payment/notify 使用同一套条件更新。
          // 此前这里是无条件 UPDATE，如果用户在支付页轮询的同时微信回调到达，
          // 两条路径都会各自调用 activateSubscription，会员时长被开两次。
          const updateResult = await db
            .update(paymentOrders)
            .set({ status: "paid", transactionId: wxOrder.transaction_id, paidAt: new Date() })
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
