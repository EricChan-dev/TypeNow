import { and, eq, gt, inArray, lt } from "drizzle-orm"
import { db } from "@/lib/db"
import { paymentOrders } from "@/lib/db/schema"
import { affectedRows } from "@/lib/db/affected-rows"
import { activatePaidOrderSafely, awardInvitePurchaseSafely } from "@/lib/payment-activation"
import { notifyPaymentSuccess } from "@/lib/oa-notify"
import { findPlan } from "@/lib/pricing"
import { queryOrder } from "@/lib/wechat-pay"

/**
 * 「钱收到了、权益没发」的主动补偿。
 *
 * ── 为什么需要它 ─────────────────────────────────────────────────────────────
 * 会员开通的正路是微信支付回调（`app/api/payment/notify`），但它**不保证到达**：
 * 2026-11-16 那笔真实订单（`TYPENOW-MWIWJ5G8-8DC799`）nginx 全量日志里
 * `payment/notify` 请求数就是 0，最终是前端 3 秒一次的轮询把订单救回来的。
 * 也就是说：**用户付完款立刻关掉页面，这笔单就永远停在 pending**，会员不开通，
 * 而这个用户下次登录看到的是「你没买」。
 *
 * 轮询、回调都依赖「用户还在页面上」或「微信肯重试」，两者都不受我们控制。
 * 唯一不依赖任何外部好意的手段，就是我们自己去问微信：这个单到底付没付。
 *
 * ── 和回调的分工 ─────────────────────────────────────────────────────────────
 * 两者最终调用的是同一组函数（`activatePaidOrderSafely` / `awardInvitePurchaseSafely`
 * / `notifyPaymentSuccess`），且都靠 `WHERE status='pending'` 的条件更新抢单，
 * 并发跑也只会有一方生效：回调先到就回调激活，我们先到就我们激活。
 *
 * ── 窗口为什么是这几个数 ─────────────────────────────────────────────────────
 * · 跳过 60 秒内的新单：用户可能正扫着码，让轮询先处理，避免和它抢同一笔。
 * · 回看 72 小时：覆盖「用户周末付完就关页面、周一才有人看后台」这种跨天场景；
 *   再往前意义不大——微信侧订单本身也只保留有限时长，且太久以前的单早该人工查。
 * · 单次最多 200 笔：定时任务是每小时一次，这个量级足够，也避免一次跑太久。
 *
 * 只查我们自己库里的单，不查微信侧的账单列表——后者需要额外的下载/解密流程，
 * 而且要按天对账，属于财务侧的活，不是这里的目标。
 */

/** 判为「可能还在支付中」的年轻订单，交给前端轮询，先不碰。 */
const MIN_AGE_MS = 60 * 1000

/** 往前回看多久的订单。 */
const LOOKBACK_MS = 72 * 60 * 60 * 1000

/** 单次最多补偿多少笔。 */
const BATCH_LIMIT = 200

export interface ReconcileResult {
  /** 扫到的候选订单数。 */
  scanned: number
  /** 微信确认已付、且本次成功补开权益的单数。 */
  recovered: number
  /** 已付款但激活失败（订单已回退 pending，下次再试）的单数。 */
  failed: number
  /** 查询微信失败（网络/配置问题）的单数，不影响其它单。 */
  errored: number
}

/**
 * 扫一遍「停在 pending/expired 但可能已经付过款」的订单，主动向微信查单。
 *
 * 幂等：同一笔单被重复调用不会重复开通会员（条件更新 + activateSubscription 幂等）。
 */
export async function reconcilePendingOrders(now: Date = new Date()): Promise<ReconcileResult> {
  const result: ReconcileResult = { scanned: 0, recovered: 0, failed: 0, errored: 0 }
  if (!db) return result

  const candidates = await db
    .select()
    .from(paymentOrders)
    .where(
      and(
        inArray(paymentOrders.status, ["pending", "expired"]),
        lt(paymentOrders.createdAt, new Date(now.getTime() - MIN_AGE_MS)),
        gt(paymentOrders.createdAt, new Date(now.getTime() - LOOKBACK_MS)),
      ),
    )
    .limit(BATCH_LIMIT)

  result.scanned = candidates.length

  for (const order of candidates) {
    try {
      const queried = await queryOrder(order.outTradeNo)
      if (queried.trade_state !== "SUCCESS") continue

      // 条件更新抢单：只认 pending/expired → paid 的第一次。并发的回调或上一轮
      // 补偿已经处理过时，affectedRows 为 0，直接跳过，不会重复开通。
      const claimed = await db
        .update(paymentOrders)
        .set({
          status: "paid",
          transactionId: queried.transaction_id ?? null,
          paidAt: new Date(),
        })
        .where(
          and(
            eq(paymentOrders.id, order.id),
            inArray(paymentOrders.status, ["pending", "expired"]),
          ),
        )

      if (affectedRows(claimed) === 0) continue

      console.warn(
        `[Reconcile] 发现已付款但未开通的订单，补开权益: out_trade_no=${order.outTradeNo} ` +
          `原状态=${order.status} 金额=${order.amount}`,
      )

      const outcome = await activatePaidOrderSafely({
        userId: order.userId,
        orderId: order.id,
        plan: order.plan,
        amount: order.amount,
        logPrefix: "Reconcile",
      })

      if (outcome === "rolled_back") {
        result.failed += 1
        continue
      }

      // 与回调路径保持一致：先激活，再发邀请奖励与支付成功通知。
      // 奖励/通知都是附加权益，失败不应该把已经开通的会员判成失败。
      await awardInvitePurchaseSafely(order.userId, order.plan, "Reconcile")
      await notifyPaymentSuccess(order.userId, {
        orderNo: order.outTradeNo,
        product: findPlan(order.plan)?.label ?? order.plan,
        amountFen: order.amount,
        paidAt: new Date(),
        // 对账补单只能按订单自身的渠道标注，**不要**假定是微信 ——
        // 金额和渠道写错的模板消息比不发更糟。取不到就交给模板显示「在线支付」。
        method: order.provider === "alipay" ? "alipay" : order.provider === "wechat" ? "wechat" : undefined,
      })

      result.recovered += 1
    } catch (err) {
      result.errored += 1
      // 一笔单查不动（微信超时、证书问题…）不该拖垮整轮补偿。
      console.error(`[Reconcile] 查单失败，跳过: out_trade_no=${order.outTradeNo}`, err)
    }
  }

  if (result.recovered > 0 || result.failed > 0 || result.errored > 0) {
    console.log("[Reconcile] 本轮结果:", JSON.stringify(result))
  }

  return result
}
