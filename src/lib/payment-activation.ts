/**
 * 支付成功后的"开通"收尾，payment/order-status 与 payment/notify 两条路径共用。
 *
 * 此前两条路径各写一份激活逻辑，行为还不一致：
 *   · notify 激活失败会回退 pending（微信重试可补开），order-status 激活失败
 *     却把订单留在 paid —— 出现"钱已收、会员没开、回调也不再补救"的死单；
 *   · 只有 notify 发"邀请首购奖励"，轮询路径漏发。
 * 收敛到这里，保证两条路径对同一笔订单的处置完全一致。
 */

import { db } from "@/lib/db"
import { paymentOrders } from "@/lib/db/schema"
import { eq } from "drizzle-orm"
import { activateSubscription } from "@/lib/subscription"
import type { PlanKey } from "@/lib/pricing"
import { awardInvitePurchase } from "@/lib/auth/invite"

export type ActivationOutcome = "activated" | "rolled_back"

export interface ActivatePaidOrderInput {
  userId: string
  orderId: string
  plan: PlanKey
  amount: number
  /** 日志前缀，用于区分调用路径（如 "payment/order-status" / "Notify"） */
  logPrefix: string
}

/**
 * 对"已置为 paid"的订单执行订阅激活。
 *
 * activateSubscription 本身幂等（同 paymentOrderId 只开通一次，重复调用会
 * 补齐用户权益与佣金），所以重复/并发调用是安全的。
 *
 * 激活失败时把订单**回退为 pending**：钱已收到，但微信的重试机制只能推动
 * pending 单，留在 paid 就没有任何路径能再补开。回退失败则留下 CRITICAL
 * 日志，需要人工介入。
 *
 * ⚠️ 只允许在"本次调用刚把 pending 翻成 paid"的路径上使用（订单状态是
 * 本调用刚改的）。对"早已是 paid"的补偿场景不要用它 —— 那种情况订单不该
 * 回退，请直接调用 activateSubscription 并自行处理失败。
 */
export async function activatePaidOrderSafely(
  order: ActivatePaidOrderInput
): Promise<ActivationOutcome> {
  try {
    await activateSubscription(order.userId, order.plan, order.orderId, order.amount)
    return "activated"
  } catch (err) {
    console.error(`[${order.logPrefix}] 订阅激活失败，回退订单为 pending 以便重试:`, err)
    if (db) {
      await db
        .update(paymentOrders)
        .set({ status: "pending" })
        .where(eq(paymentOrders.id, order.orderId))
        .catch((rollbackErr) => {
          console.error(
            `[${order.logPrefix}] CRITICAL: 回退订单状态失败，形成"已支付未开通"死单，需要人工介入:`,
            rollbackErr
          )
        })
    } else {
      // db 未配置时 activateSubscription 本来就会抛错；没有库可回退，
      // 只能留日志交人工介入。
      console.error(
        `[${order.logPrefix}] CRITICAL: db 未配置，无法回退订单，需要人工介入:`,
        order.orderId
      )
    }
    return "rolled_back"
  }
}

/**
 * 邀请首购奖励（被邀请人首次购买 → **邀请人**得会员天数；2026-11 起不再给被邀请人叠送）。
 *
 * 附加权益：发不出去也不该让整笔支付回调失败重试（会员已开通，重试只走幂等
 * 分支）。幂等由 task_logs 唯一键 (invite_purchase, ref_id) 保证，重复调用
 * 不会重复发。
 */
export async function awardInvitePurchaseSafely(
  userId: string,
  plan: string,
  logPrefix: string
): Promise<void> {
  try {
    await awardInvitePurchase(userId, plan)
  } catch (err) {
    console.error(`[${logPrefix}] 邀请首购奖励发放失败:`, err)
  }
}
