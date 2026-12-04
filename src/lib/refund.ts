import { db } from "@/lib/db"
import {
  partnerCommissions,
  partnerDebts,
  paymentOrders,
  paymentRefunds,
  subscriptions,
  users,
} from "@/lib/db/schema"
import { and, desc, eq, inArray } from "drizzle-orm"
import { createAlipayRefund } from "@/lib/alipay"
import { createRefund } from "@/lib/wechat-pay"
import { pushNotice } from "@/lib/notices"
import { notifyRefundCompleted } from "@/lib/oa-notify"
import { randomUUID } from "crypto"

/**
 * 退款编排。
 *
 * 设计边界（用户明确要求："只能我们后台在订阅管理里核实后再退，退款要把相应
 * 订阅退订"）：
 *
 *   ① **入口只有后台**：没有面向用户的退款接口，管理员在订阅管理里点，
 *      服务端校验管理员会话（见 api/admin/subscriptions/[id]/refund）。
 *   ② **只支持全额退款**：金额从本地订单里取（`order.amount`），不接受调用方传数字。
 *   ③ **退款 = 退订 + 佣金回扣 + 收回会员**：三者必须一起发生，否则会出现
 *      "钱退了、会员还在"（此前 REFUND.SUCCESS 只标订单 cancelled，权益不回收的
 *      正是这个坑）。
 *   ④ **幂等**：`payment_refunds.order_id` 唯一，同一笔订单只能退一次；
 *      `out_refund_no` 由订单号派生（`RF-<outTradeNo>`），重复请求微信也会拒。
 *   ⑤ **异步退款要分开处理**：微信可能返回 PROCESSING；此时我们只记
 *      「已受理」，等 `REFUND.SUCCESS` 回调再执行 ③。同步返回 SUCCESS 则当场执行。
 */

/** 从订单号派生退款单号：稳定、可读、天然幂等（微信要求商户退款单号唯一）。 */
export function refundNoFor(outTradeNo: string): string {
  return `RF-${outTradeNo}`.slice(0, 64)
}

type FinalizeInput = { orderId: string; userId: string; outTradeNo: string }

/**
 * 退款生效后的本地处置：退订 + 佣金回扣 + 按剩余有效订阅重算会员 + 通知用户。
 *
 * 可重复调用（所有写操作都是幂等的条件更新），所以"管理员同步退款"与
 * "微信回调"两条路径都调它不会出错。
 */
export async function finalizeRefund(input: FinalizeInput): Promise<void> {
  if (!db) return
  const database = db
  const { orderId, userId, outTradeNo } = input

  // ① 订单标记为已取消（退款）。状态枚举没有 refunded，cancelled + payment_refunds 记录
  await database
    .update(paymentOrders)
    .set({ status: "cancelled" })
    .where(eq(paymentOrders.id, orderId))

  // ② 佣金回扣：事务 + FOR UPDATE 锁定本单佣金行后再读状态。
  // 此前"先快照读、后按 id 无条件更新"存在竞态：快照与更新之间提现可能把
  // 同一行锁成 withdrawn，回扣会把已提现的钱标成 clawed_back（或反之漏掉
  // 欠款）。锁住后再决定处置，读到的状态就是最终状态。
  // 已提现的转成欠款（下次提现抵扣）；未提现的直接抹掉。
  const debtNotices: { partnerId: string; amount: number }[] = []
  await database.transaction(async (tx) => {
    const rows = await tx
      .select({
        id: partnerCommissions.id,
        partnerId: partnerCommissions.partnerId,
        commissionAmount: partnerCommissions.commissionAmount,
        status: partnerCommissions.status,
      })
      .from(partnerCommissions)
      .where(eq(partnerCommissions.orderId, orderId))
      .for("update")

    const clawbackIds = rows
      .filter((r) => r.status === "cooling" || r.status === "available")
      .map((r) => r.id)
    if (clawbackIds.length > 0) {
      // 条件更新：即使与并发写交错，也只有"确未提现"的行会被抹掉
      await tx
        .update(partnerCommissions)
        .set({ status: "clawed_back" })
        .where(
          and(
            inArray(partnerCommissions.id, clawbackIds),
            inArray(partnerCommissions.status, ["cooling", "available"]),
          ),
        )
    }
    for (const r of rows.filter((x) => x.status === "withdrawn" || x.status === "redeemed")) {
      // 已提现 / 已兑换会员时长的佣金都追不回来，统一转为欠款，下次提现抵扣。
      // 兑换那条必须也走这里：会员天数已经发出去了，不退成欠款就是平台白送。
      const reason =
        r.status === "redeemed"
          ? "退款回扣（佣金已兑换会员时长，转为欠款待抵扣）"
          : "退款回扣（佣金已提现，转为欠款待抵扣）"
      await tx
        .insert(partnerDebts)
        .values({
          partnerId: r.partnerId,
          orderId,
          amount: r.commissionAmount,
          reason,
        })
        .onDuplicateKeyUpdate({ set: { amount: r.commissionAmount } })
      debtNotices.push({ partnerId: r.partnerId, amount: r.commissionAmount })
    }
  })
  // 通知在事务提交后发：写库失败要回滚，通知发出去就收不回来
  for (const d of debtNotices) {
    await pushNotice({
      userId: d.partnerId,
      kind: "debt_created",
      title: "因退款产生待抵扣的回扣",
      body: `被邀请人退款，对应佣金 ${(d.amount / 100).toFixed(2)} 元已提现，记为待抵扣回扣，将在下次提现时先从余额中扣除。`,
      link: "/home/partner",
    })
  }

  // ③ 退订：把这笔订单开通的订阅取消（plan 留给 ④ 判定合伙人资格）
  const [sub] = await database
    .select({ id: subscriptions.id, plan: subscriptions.plan })
    .from(subscriptions)
    .where(eq(subscriptions.paymentOrderId, orderId))
    .limit(1)
  if (sub) {
    await database
      .update(subscriptions)
      .set({ status: "cancelled", cancelledAt: new Date() })
      .where(eq(subscriptions.id, sub.id))
  }

  // ④ 按**剩余仍然有效**的订阅重算会员，避免误伤还有其它有效订阅的用户
  const [remaining] = await database
    .select({ expiresAt: subscriptions.expiresAt })
    .from(subscriptions)
    .where(and(eq(subscriptions.userId, userId), eq(subscriptions.status, "active")))
    .orderBy(desc(subscriptions.expiresAt))
    .limit(1)
  const stillPro = Boolean(remaining?.expiresAt && new Date(remaining.expiresAt) > new Date())
  await database
    .update(users)
    .set({
      isPro: stillPro ? 1 : 0,
      proExpires: stillPro && remaining ? remaining.expiresAt : null,
    })
    .where(eq(users.id, userId))

  // ④b 合伙人推广资格随 partner 版订阅走：退掉的是 partner 订阅、且没有其它
  // 有效 partner 订阅时，收回资格（否则出现"订单退了款，还能提佣金"的洞）。
  // 不动其它来源的资格判定（如后台手工开通），保守只按订阅事实处理。
  if (sub && sub.plan === "partner") {
    const [partnerRemaining] = await database
      .select({ id: subscriptions.id })
      .from(subscriptions)
      .where(
        and(
          eq(subscriptions.userId, userId),
          eq(subscriptions.status, "active"),
          eq(subscriptions.plan, "partner"),
        ),
      )
      .limit(1)
    if (!partnerRemaining) {
      await database.update(users).set({ isPartner: 0 }).where(eq(users.id, userId))
    }
  }

  // ⑤ 通知用户（钱相关，但不补短信：短信额度留给"入账"和"提现到账"）
  await pushNotice({
    userId,
    kind: "refund_completed",
    title: "订单已退款，会员权益已收回",
    body: `订单 ${outTradeNo} 已全额退款，对应的会员权益已取消。如有剩余有效订单，会员会按剩余时长保留。`,
    link: "/home/membership",
  })

  // 新主体（妙学社）同步推送退款通知模板消息（旧主体无此模板，自动跳过）
  const [orderRow] = await database
    .select({ amount: paymentOrders.amount })
    .from(paymentOrders)
    .where(eq(paymentOrders.id, orderId))
    .limit(1)
  if (orderRow) {
    await notifyRefundCompleted(userId, {
      reason: "订单全额退款",
      amountFen: orderRow.amount,
      orderNo: outTradeNo,
    })
  }

  console.log(`[refund] 退款处置完成: order=${outTradeNo} subscription=${sub?.id ?? "-"}`)
}

export interface RefundRequestResult {
  ok: boolean
  /** 网关侧的状态：SUCCESS = 已到账；PROCESSING = 已受理，等回调 */
  status?: "success" | "processing"
  provider?: "wechat" | "alipay"
  error?: string
}

/**
 * 发起全额退款（后台专用）。
 *
 * 调用方必须先做管理员鉴权 —— 本函数只负责资金动作本身。
 */
export async function requestFullRefund(params: {
  orderId: string
  operatorId: string
  reason?: string
}): Promise<RefundRequestResult> {
  if (!db) return { ok: false, error: "服务未配置" }
  const database = db

  const [order] = await database
    .select({
      id: paymentOrders.id,
      userId: paymentOrders.userId,
      outTradeNo: paymentOrders.outTradeNo,
      amount: paymentOrders.amount,
      provider: paymentOrders.provider,
      status: paymentOrders.status,
    })
    .from(paymentOrders)
    .where(eq(paymentOrders.id, params.orderId))
    .limit(1)

  if (!order) return { ok: false, error: "订单不存在" }
  if (order.status !== "paid") {
    return { ok: false, error: `只有已支付的订单可退款（当前状态：${order.status}）` }
  }

  // 幂等：已退过就直接拒绝（唯一键是最后一道防线，这里给出人话错误）
  const [existing] = await database
    .select({ id: paymentRefunds.id, status: paymentRefunds.status })
    .from(paymentRefunds)
    .where(eq(paymentRefunds.orderId, order.id))
    .limit(1)

  /**
   * 只有 `failed` 可以重试。
   *
   * 为什么必须允许：失败的成因多半是网络/验签一次性错误，钱根本没动，订单还是
   * paid。若这里一律拒绝，一次抖动就把这笔订单永久锁死 —— 后台再也没有入口，
   * 只能登库改。重试复用同一个 `out_refund_no`（金额与订单相同，微信按单号幂等），
   * 所以不会退两次；真正退成功过的话微信会直接返回原结果，我们再据此收尾。
   */
  let retryRefundId: string | null = null
  if (existing) {
    if (existing.status !== "failed") {
      return { ok: false, error: `该订单已发起过退款（状态：${existing.status}）` }
    }
    retryRefundId = existing.id
  }

  const [sub] = await database
    .select({ id: subscriptions.id })
    .from(subscriptions)
    .where(eq(subscriptions.paymentOrderId, order.id))
    .limit(1)

  const refundId = randomUUID()
  const outRefundNo = refundNoFor(order.outTradeNo)
  const reason = (params.reason ?? "").trim().slice(0, 80) || "管理员核实后退款"

  if (retryRefundId) {
    // 复用原单号重试：把上次的失败记录清干净，避免后台看到"failed + 又成功"两条
    await database
      .update(paymentRefunds)
      .set({ status: "processing", error: null, reason, operatorId: params.operatorId })
      .where(eq(paymentRefunds.id, retryRefundId))
  } else {
    await database.insert(paymentRefunds).values({
      id: refundId,
      orderId: order.id,
      subscriptionId: sub?.id ?? null,
      userId: order.userId,
      outRefundNo,
      amount: order.amount,
      status: "processing",
      reason,
      operatorId: params.operatorId,
    })
  }
  const rowId = retryRefundId ?? refundId
  const isAlipay = (order.provider ?? "").startsWith("alipay")
  const providerKey: "wechat" | "alipay" = isAlipay ? "alipay" : "wechat"

  try {
    const res = isAlipay
      ? await createAlipayRefund({
          outTradeNo: order.outTradeNo,
          outRefundNo,
          refundFen: order.amount,
          reason,
        })
      : await createRefund({
          outTradeNo: order.outTradeNo,
          outRefundNo,
          totalFen: order.amount,
          refundFen: order.amount,
          reason,
          notifyUrl: process.env.WECHAT_PAY_NOTIFY_URL || undefined,
        })

    const success = res.status.toUpperCase() === "SUCCESS"
    await database
      .update(paymentRefunds)
      .set({
        wxRefundId: res.refundId,
        status: success ? "success" : "processing",
      })
      .where(eq(paymentRefunds.id, rowId))

    /**
     * 同步成功就**当场**退订/回扣/收权益，让管理员点完立刻生效。
     * PROCESSING 时不动 —— 钱还没到账，先收权益会引发"我退了钱但会员先没了"的纠纷；
     * 由 REFUND.SUCCESS 回调（见 api/payment/notify）来收尾。
     */
    if (success) {
      await finalizeRefund({ orderId: order.id, userId: order.userId, outTradeNo: order.outTradeNo })
    }

    return { ok: true, status: success ? "success" : "processing", provider: providerKey }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    const channelLabel = isAlipay ? "支付宝" : "微信"
    console.error(`[refund] ${channelLabel}退款请求失败:`, order.outTradeNo, message)
    await database
      .update(paymentRefunds)
      .set({ status: "failed", error: message.slice(0, 500) })
      .where(eq(paymentRefunds.id, rowId))
    // 失败时订单仍是 paid、订阅仍是 active —— 什么都没动，符合预期
    return { ok: false, provider: providerKey, error: `${channelLabel}退款失败：${message.slice(0, 200)}` }
  }
}
