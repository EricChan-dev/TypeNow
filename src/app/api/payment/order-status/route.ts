import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { paymentOrders } from "@/lib/db/schema"
import { getSession } from "@/lib/auth/session"
import { eq, and } from "drizzle-orm"
import { queryOrder } from "@/lib/wechat-pay"
import { activateSubscription } from "@/lib/subscription"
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
            await activateSubscription(
              session.userId,
              order.plan as "monthly" | "quarterly" | "yearly" | "partner",
              order.id,
              order.amount
            )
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
        // 这个 catch 的初衷是「微信查单失败就沿用本地状态」，但它同时也罩住了
        // activateSubscription（含**佣金写入**）—— 一旦佣金写失败，错误会在这里
        // 被静默吞掉，而且被误记成"查单失败"。佣金是合作方的钱，必须留痕。
        // 好消息是这条路径不是唯一保障：微信的支付回调必然会到，
        // 而 activateSubscription 的幂等分支会补一次佣金写入。
        console.error("[payment/order-status] 查单或开通失败（若为佣金错误，将由回调重试补上）:", err)
      }
    }

    return NextResponse.json({ status: order.status, plan: order.plan })
  } catch (err) {
    console.error("Order status error:", err)
    return NextResponse.json({ error: "查询失败" }, { status: 500 })
  }
}
