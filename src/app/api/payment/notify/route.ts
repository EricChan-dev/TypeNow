import { NextResponse } from "next/server"
import { verifyNotifySignature, decryptNotifyResource, matchesWechatPayMerchant } from "@/lib/wechat-pay"
import { activateSubscription } from "@/lib/subscription"
import { activatePaidOrderSafely, awardInvitePurchaseSafely } from "@/lib/payment-activation"
import { finalizeRefund } from "@/lib/refund"
import { db } from "@/lib/db"
import { paymentOrders, paymentRefunds } from "@/lib/db/schema"
import { eq, and } from "drizzle-orm"
import { affectedRows } from "@/lib/db/affected-rows"
import { notifyPaymentSuccess } from "@/lib/oa-notify"
import { trustedRequestOrigin } from "@/lib/request-origin"
import { findPlan } from "@/lib/pricing"

/**
 * WeChat Pay v3 callback notification handler.
 * Handles both TRANSACTION.SUCCESS (payment) and REFUND.SUCCESS (refund) events.
 *
 * Notification JSON structure (v3):
 *   { id, create_time, resource_type, event_type, summary, resource: { algorithm, ciphertext, associated_data, nonce, original_type } }
 *
 * Decrypted resource fields:
 *   - Payment: { out_trade_no, transaction_id, trade_state, ... }
 *   - Refund:  { out_trade_no, out_refund_no, refund_status, ... }
 *
 * 安全约束（不要放宽）：
 *   1. 报文只能来自加密的 resource，不接受 body 顶层明文兜底；
 *   2. 验签不通过一律 401（未配置微信支付时，verifyNotifySignature 在生产
 *      环境返回 false，不会再 fail-open）；验签同时校验报文时间戳在 5 分钟
 *      窗口内，防重放；
 *   3. 验签同时支持「公钥模式」与「平台证书模式」：报文的 Wechatpay-Serial
 *      以 PUB_KEY_ID_ 开头即公钥模式（本商户就是这种，平台证书接口对它 404），
 *      必须用 WECHAT_PAY_PUBLIC_KEY/_PATH 配置的微信支付公钥验签；
 *   4. 订单状态用条件更新原子占用，重复/并发回调只会生效一次；
 *   5. 激活失败要回退为 pending，保证微信重试能真正补开会员。
 */

export async function POST(request: Request) {
  try {
    const body = await request.text()
    const signature = request.headers.get("Wechatpay-Signature") || ""
    const timestamp = request.headers.get("Wechatpay-Timestamp") || ""
    const nonce = request.headers.get("Wechatpay-Nonce") || ""
    const serialNo = request.headers.get("Wechatpay-Serial") || ""

    if (!(await verifyNotifySignature(timestamp, nonce, body, signature, serialNo))) {
      return NextResponse.json({ code: "FAIL", message: "Invalid signature" }, { status: 401 })
    }

    const notify = JSON.parse(body)
    const eventType = notify.event_type as string | undefined

    // ── Refund notification ──────────────────────────────────────────────
    if (eventType === "REFUND.SUCCESS") {
      return handleRefund(notify)
    }

    // ── Payment notification ─────────────────────────────────────────────
    const rawResource = notify.resource as
      | { ciphertext: string; nonce: string; associated_data?: string }
      | undefined

    if (!rawResource?.ciphertext) {
      return NextResponse.json({ code: "FAIL", message: "Missing resource" }, { status: 400 })
    }

    type PaymentResource = {
      out_trade_no: string
      transaction_id: string
      trade_state: string
      amount?: { total?: number; currency?: string }
      mchid?: string
      appid?: string
    }
    const resource = decryptNotifyResource(
      rawResource.ciphertext,
      rawResource.nonce,
      rawResource.associated_data || "",
    ) as PaymentResource

    const outTradeNo = resource.out_trade_no
    const transactionId = resource.transaction_id
    const tradeState = resource.trade_state

    if (!outTradeNo) {
      return NextResponse.json({ code: "FAIL", message: "Missing out_trade_no" }, { status: 400 })
    }

    // 商户/应用归属校验：报文是从本商户的公钥验过签的，但仍要挡住"同一套密钥
    // 对接了多个商户号"或"用错 appid"时把别人的订单当自己的处理。
    const merchantCheck = matchesWechatPayMerchant(resource)
    if (!merchantCheck.ok) {
      console.error(`[Notify] 拒绝：${merchantCheck.reason}`)
      return NextResponse.json({ code: "FAIL", message: "Merchant mismatch" }, { status: 400 })
    }

    if (tradeState !== "SUCCESS") {
      return NextResponse.json({ code: "SUCCESS", message: "OK" })
    }

    if (!db) {
      return NextResponse.json({ code: "FAIL", message: "Service not configured" }, { status: 500 })
    }

    const [existing] = await db
      .select()
      .from(paymentOrders)
      .where(eq(paymentOrders.outTradeNo, outTradeNo))
      .limit(1)

    if (!existing) {
      return NextResponse.json({ code: "FAIL", message: "Order not found" }, { status: 404 })
    }

    // 金额交叉校验（防御性）：生产环境验签已经失败即拒，这里再挡一道「回调金额
    // 与本地订单金额不一致」的配置/串单事故。字段缺失时不拦，兼容历史回调体。
    const notifiedAmount = resource.amount?.total
    if (typeof notifiedAmount === "number" && notifiedAmount !== existing.amount) {
      console.error(
        `[Notify] 金额不匹配，拒绝开通: out_trade_no=${outTradeNo} local=${existing.amount} wechat=${notifiedAmount}`
      )
      return NextResponse.json({ code: "FAIL", message: "Amount mismatch" }, { status: 400 })
    }

    // 原子占用订单：并发或重复回调只有一个能把 pending 翻成 paid，避免同一笔
    // 订单被激活两次（会员时长翻倍 + 重复佣金）。
    const updateResult = await db
      .update(paymentOrders)
      .set({ status: "paid", transactionId: transactionId, paidAt: new Date() })
      .where(and(eq(paymentOrders.id, existing.id), eq(paymentOrders.status, "pending")))

    if (affectedRows(updateResult) === 0) {
      // 订单已不是 pending：要么是并发/重复回调已处理过，要么是历史遗留的
      // "已支付未开通"死单（此前轮询路径激活失败会把订单留在 paid，而这里
      // 直接回 SUCCESS，死单永远无人补救）。
      //
      // 2026-10-24 补的一种情况：**用户在扫码页停留到超时之后才付款**。
      // `expiry-sweep` 把 pending 标成 expired，而支付回调的条件更新只认
      // pending —— 于是会员开通了、订单却永久停在 expired。后果是连锁的：
      // 后台财务只统计 paid（这单不计收入）、退款只允许 paid（用户退不了）、
      // 升级折算要求 paid（折算失效）。这里用独立的条件更新把它纠正回 paid。
      //
      // 用 `WHERE status='expired'` 而不是无条件写：并发回调里只有一个能改，
      // 已经 paid 的单不会被覆盖 paid_at。
      if (existing.status === "expired") {
        const recovered = await db
          .update(paymentOrders)
          .set({ status: "paid", transactionId: transactionId, paidAt: new Date() })
          .where(and(eq(paymentOrders.id, existing.id), eq(paymentOrders.status, "expired")))
        if (affectedRows(recovered) > 0) {
          console.warn(
            `[Notify] 订单已超时却被支付，纠正 expired→paid: out_trade_no=${outTradeNo}`,
          )
        }
      }

      // activateSubscription 幂等（同订单只开通一次，重复调用会补齐用户权益
      // 与佣金），这里重放一次即可自愈；失败则回 FAIL 让微信稍后重试。
      try {
        await activateSubscription(existing.userId, existing.plan, existing.id, existing.amount)
      } catch (err) {
        console.error("[Notify] 已支付订单补偿激活失败，保持 paid 等待下次回调重试:", err)
        return NextResponse.json({ code: "FAIL", message: "Activation failed" }, { status: 500 })
      }
      await awardInvitePurchaseSafely(existing.userId, existing.plan, "Notify")
      return NextResponse.json({ code: "SUCCESS", message: "OK" })
    }

    const outcome = await activatePaidOrderSafely({
      userId: existing.userId,
      orderId: existing.id,
      plan: existing.plan,
      amount: existing.amount,
      logPrefix: "Notify",
    })
    if (outcome === "rolled_back") {
      // 激活失败已回退 pending，让微信的重试能重新激活。否则订单已经是
      // paid，重试会在幂等分支被直接放行，永久留下"钱已收到但会员没开通"。
      return NextResponse.json({ code: "FAIL", message: "Activation failed" }, { status: 500 })
    }

    // 「邀请有礼」首购奖励：被邀请人首次购买时给**邀请人**发会员天数
    //（2026-11 起被邀请人不再叠送，见 lib/invite-rules 的 purchaseReward）。
    //
    // 放在激活成功之后：奖励是附加权益，发不出去也不该让微信重试整笔回调
    // （会员已经开通了，重试只会走幂等分支）。幂等由 task_logs 的唯一键
    // (invite_purchase, ref_id) 保证，续费不会重复发。
    await awardInvitePurchaseSafely(existing.userId, existing.plan, "Notify")

    // 支付成功模板：只在 pending→paid 这一次发，回调重试会走上面的幂等分支，
    // 不会重复打扰用户。
    await notifyPaymentSuccess(existing.userId, {
      orderNo: existing.outTradeNo,
      product: findPlan(existing.plan)?.label ?? existing.plan,
      amountFen: existing.amount,
      paidAt: new Date(),
      method: "wechat",
    }, trustedRequestOrigin(request))

    return NextResponse.json({ code: "SUCCESS", message: "OK" })
  } catch (err) {
    console.error("Notify error:", err)
    return NextResponse.json({ code: "FAIL", message: "Internal error" }, { status: 500 })
  }
}

/**
 * Handle REFUND.SUCCESS notification.
 *
 * 退款处置统一收敛到 lib/refund 的 finalizeRefund，与管理员的同步退款路径
 * 共用同一段逻辑。此前这里自己实现了一遍，而且**有 bug**：佣金一律改成
 * `clawed_back` —— 已经提现的佣金并没有被追回，却也被标成已回扣，
 * 于是平台少了一笔应收。现在已提现的会转成 `partner_debts` 欠款，
 * 在下次提现时抵扣（见 lib/refund.ts ②）。
 */
async function handleRefund(notify: Record<string, unknown>): Promise<NextResponse> {
  if (!db) {
    return NextResponse.json({ code: "FAIL", message: "Service not configured" }, { status: 500 })
  }

  const resource = notify.resource as
    | { ciphertext: string; nonce: string; associated_data?: string }
    | undefined

  if (!resource?.ciphertext) {
    // 过去这里会把 body 顶层当成退款数据解析，等于给伪造退款留了明文通道。
    console.warn("[Notify] REFUND.SUCCESS 缺少加密 resource，已拒绝")
    return NextResponse.json({ code: "FAIL", message: "Missing resource" }, { status: 400 })
  }

  const refundData = decryptNotifyResource(
    resource.ciphertext,
    resource.nonce,
    resource.associated_data || "",
  ) as {
    out_trade_no?: string
    out_refund_no?: string
    refund_status?: string
    /** 微信退款通知里的金额块（分）。total = 原订单金额，refund = 本次退款金额。 */
    amount?: { total?: number; refund?: number }
  }

  const outTradeNo = refundData.out_trade_no
  const refundStatus = refundData.refund_status

  if (!outTradeNo) {
    console.warn("[Notify] REFUND.SUCCESS without out_trade_no — ignored")
    return NextResponse.json({ code: "SUCCESS", message: "OK" })
  }

  if (refundStatus !== "SUCCESS") {
    // Refund is still processing — acknowledge to stop WeChat retries
    return NextResponse.json({ code: "SUCCESS", message: "OK" })
  }

  const [order] = await db
    .select({ id: paymentOrders.id, userId: paymentOrders.userId, amount: paymentOrders.amount })
    .from(paymentOrders)
    .where(eq(paymentOrders.outTradeNo, outTradeNo))
    .limit(1)

  if (!order) {
    console.warn(`[Notify] REFUND.SUCCESS for unknown order: ${outTradeNo}`)
    return NextResponse.json({ code: "SUCCESS", message: "OK" })
  }

  /**
   * 金额校验（2026-10-24 补）。
   *
   * 改造前这里完全没读 amount：不管退了多少，一律 finalizeRefund —— 而
   * finalizeRefund 是**全额**语义（订阅置 cancelled + 按剩余时长重算 isPro +
   * 佣金全额回扣）。于是任何一笔部分退款（例如运营在微信商户平台手工退 ¥1）
   * 都会让用户丢掉整月会员、让推广员被扣掉整笔佣金，而 payment_refunds 里
   * 还查不到那笔退款。
   *
   * 现在的口径：
   *   · 金额块缺失 / 不是数字 → 不做任何处置（fail-closed，宁可人工核对），
   *     但仍然回 SUCCESS 停止微信重试 —— 重试一万次也不会改变结论。
   *   · total 与订单金额不一致 → 同上（说明通知与本地记录对不上）。
   *   · refund < total（部分退款）→ 同上，日志里明确写「需人工处理」。
   * 只有「全额退款」才执行原来的收权益 + 回扣逻辑。
   */
  const total = refundData.amount?.total
  const refunded = refundData.amount?.refund
  if (typeof total !== "number" || typeof refunded !== "number") {
    console.error(
      `[Notify] REFUND.SUCCESS 缺少 amount 块，跳过处置需人工核对: order=${outTradeNo}`,
    )
    return NextResponse.json({ code: "SUCCESS", message: "OK" })
  }
  if (total !== order.amount) {
    console.error(
      `[Notify] REFUND.SUCCESS 金额与订单不符，跳过处置需人工核对: order=${outTradeNo} ` +
        `notifyTotal=${total} orderAmount=${order.amount}`,
    )
    return NextResponse.json({ code: "SUCCESS", message: "OK" })
  }
  if (refunded < total) {
    console.error(
      `[Notify] REFUND.SUCCESS 是部分退款（${refunded}/${total}），未实现部分退款处置，` +
        `需人工处理: order=${outTradeNo}`,
    )
    // 流水仍然标 success：钱确实退了一部分，留着 processing 会和微信侧对不上。
    if (refundData.out_refund_no) {
      await db
        .update(paymentRefunds)
        .set({ status: "success" })
        .where(eq(paymentRefunds.outRefundNo, refundData.out_refund_no))
    }
    return NextResponse.json({ code: "SUCCESS", message: "OK" })
  }

  // 退款流水落 success（管理员发起时写的是 processing）。找不到流水也不影响处置：
  // 可能是历史订单在后台之外（微信商户平台）手动退的，钱确实退了就要收权益。
  if (refundData.out_refund_no) {
    await db
      .update(paymentRefunds)
      .set({ status: "success" })
      .where(eq(paymentRefunds.outRefundNo, refundData.out_refund_no))
  }

  await finalizeRefund({ orderId: order.id, userId: order.userId, outTradeNo })

  console.log(`[Notify] REFUND.SUCCESS: order ${outTradeNo} 已退订并收回权益`)
  return NextResponse.json({ code: "SUCCESS", message: "OK" })
}
