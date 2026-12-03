import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { subscriptions, users } from "@/lib/db/schema"
import { eq } from "drizzle-orm"
import { requireAdmin } from "@/lib/admin-auth"
import { describeAuditActor, logAdminAction } from "@/lib/admin-audit"
import { requestFullRefund } from "@/lib/refund"

/**
 * 后台：对某条订阅发起**全额退款**。
 *
 * 为什么入口只放在这里（用户原话："只能我们后台在订阅管理里核实后再退"）：
 *   · 退款是**不可逆的资金动作**，绝不能有面向用户的接口；
 *   · 管理员要先去微信商户平台/支付宝商家中心与用户核实，再点这个按钮；
 *   · 服务端只接受订阅 id，订单金额从库里取 —— 不接受任何金额参数，
 *     避免"退多少"被请求体控制。
 *
 * 效果（见 lib/refund.ts 的 finalizeRefund）：
 *   订单 → cancelled、订阅 → cancelled、会员按剩余有效订阅重算、
 *   佣金回扣（已提现的转欠款）、给用户发一条站内通知。
 *
 * 幂等：同一笔订单只能退一次（payment_refunds.order_id 唯一）。
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin()
  if (auth instanceof NextResponse) return auth
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const { id: subscriptionId } = await params
  if (!subscriptionId) return NextResponse.json({ error: "缺少订阅 id" }, { status: 400 })

  const [sub] = await db
    .select({
      id: subscriptions.id,
      status: subscriptions.status,
      plan: subscriptions.plan,
      paymentOrderId: subscriptions.paymentOrderId,
      userId: subscriptions.userId,
      userName: users.name,
      userPhone: users.phone,
    })
    .from(subscriptions)
    .leftJoin(users, eq(users.id, subscriptions.userId))
    .where(eq(subscriptions.id, subscriptionId))
    .limit(1)

  if (!sub) return NextResponse.json({ error: "订阅不存在" }, { status: 404 })
  if (!sub.paymentOrderId) {
    return NextResponse.json(
      { error: "该订阅没有关联支付订单（可能是赠送/体验发的），无法通过微信支付/支付宝原路退款" },
      { status: 400 },
    )
  }
  /**
   * ⚠️ **已取消的订阅仍然允许退款**，这里刻意不拦。
   *
   * 判断依据应该是**订单**：只要 `payment_orders.status = 'paid'` 且没有成功
   * 退过款，钱就还在我们账上，就该能退 —— 由 lib/refund 的 requestFullRefund
   * 兜住，它已经拒绝了非 paid 订单与重复退款。
   */

  let reason = ""
  try {
    const body = (await request.json()) as { reason?: string }
    reason = (body.reason ?? "").trim()
  } catch {
    // 允许空 body（原因可选）
  }

  const operatorId = auth.userId
  const result = await requestFullRefund({
    orderId: sub.paymentOrderId,
    operatorId,
    reason,
  })

  if (!result.ok) {
    return NextResponse.json({ error: result.error ?? "退款失败" }, { status: 400 })
  }

  const channelLabel = result.provider === "alipay" ? "支付宝" : "微信支付"

  await logAdminAction(
    auth,
    {
      action: "refund",
      targetType: "subscription",
      targetId: sub.id,
      targetLabel: describeAuditActor({ name: sub.userName, phone: sub.userPhone }, sub.userId),
      detail: {
        orderId: sub.paymentOrderId,
        plan: sub.plan,
        provider: result.provider ?? "wechat",
        refundStatus: result.status ?? "processing",
        reason: reason || null,
      },
    },
    request,
  )

  return NextResponse.json({
    success: true,
    status: result.status,
    provider: result.provider,
    message:
      result.status === "success"
        ? `${channelLabel}退款已到账，订阅已取消、权益已收回`
        : `退款已提交${channelLabel}处理，到账后会自动取消订阅与权益（通常几分钟内）`,
  })
}
