import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { paymentOrders, users } from "@/lib/db/schema"
import { and, eq, sql } from "drizzle-orm"
import { getSession } from "@/lib/auth/session"
import {
  createH5Order,
  createJsapiOrder,
  createNativeOrder,
  generateOutTradeNo,
  getPlanAmount,
  getPlanDescription,
  wechatPayAppId,
} from "@/lib/wechat-pay"
import { isPlanKey } from "@/lib/pricing"
import { expireStaleOrders } from "@/lib/expiry-sweep"

export async function POST(request: Request) {
  try {
    if (!db) return NextResponse.json({ error: "服务未配置" }, { status: 500 })

    const session = await getSession()
    if (!session) return NextResponse.json({ error: "请先登录" }, { status: 401 })

    /**
     * 下单前顺手把这名用户**超时未支付**的旧订单标成 expired。
     *
     * 为什么放在这里：这是每名用户都会高频经过的位置，且"我上一笔没付"与
     * "再下一单"天然相邻 —— 用户往往正是看到那笔挂着 pending 的订单才来重下。
     * 只清他自己的，全局兜底有 /api/internal/order-sweep 每小时扫一次。
     * 失败不影响下单（清理是保洁，不是主流程）。
     */
    await expireStaleOrders(session.userId).catch((e: unknown) => {
      console.error("[payment/create-order] 清理超时订单失败（不影响下单）:", e)
    })

    const { plan } = await request.json()
    const userAgent = request.headers.get("user-agent") ?? ""
    const isWechatBrowser = /MicroMessenger/i.test(userAgent)
    const isMobileBrowser = /Android|iPhone|iPad|iPod|Mobile/i.test(userAgent)
    const clientIp = (request.headers.get("x-forwarded-for") ?? request.headers.get("x-real-ip") ?? "").split(",")[0].trim()

    // 档位白名单来自 lib/pricing 的 PLANS，不再手写枚举 ——
    // 此前这里硬编码了三个档位，加季度档时必然漏改。
    if (!isPlanKey(plan)) {
      return NextResponse.json({ error: "无效的订阅方案" }, { status: 400 })
    }

    // 「首期优惠」的资格只能在**服务端**判定：只要该用户历史上有一笔已支付订单，
    // 就不再享受首期价，一律按标准价下单。
    //
    // 绝不能把价格或 isFirstPurchase 交给客户端 —— 那等于把定价权交给浏览器。
    // 用 limit(1) 而不是 count：只需要「有没有」，不需要知道几笔。
    const [paidBefore] = await db
      .select({ id: paymentOrders.id })
      .from(paymentOrders)
      .where(and(eq(paymentOrders.userId, session.userId), eq(paymentOrders.status, "paid")))
      .limit(1)
    const isFirstPurchase = !paidBefore

    const standardAmount = getPlanAmount(plan, isFirstPurchase)
    if (standardAmount === null) {
      return NextResponse.json({ error: "无效的订阅方案" }, { status: 400 })
    }

    const outTradeNo = generateOutTradeNo()
    // 测试价（1 分钱）只在开发环境生效。此前还接受 WECHAT_PAY_TEST_MODE
    // 环境变量，生产环境只要该变量为 "true"，就能用 1 分钱买下终身会员
    // （库里那两条 amount=1 的 paid 订单就是这么来的）。
    const isTestMode = process.env.NODE_ENV === "development"
    const amount = isTestMode ? 1 : standardAmount
    const description = getPlanDescription(plan)

    // 微信内优先 JSAPI，但只能使用与支付 appid 明确一致的 openid；
    // 历史账号可能来自开放平台扫码，不能冒险把它拿去支付。
    const [payer] = await db
      .select({ wechatOpenid: users.wechatOpenid, wechatOpenidAppId: users.wechatOpenidAppId })
      .from(users)
      .where(eq(users.id, session.userId))
      .limit(1)
    const canUseJsapi = isWechatBrowser && !!payer?.wechatOpenid && payer.wechatOpenidAppId === wechatPayAppId()
    let paymentChannel: "native" | "jsapi" | "h5" = "native"
    let code_url: string | null = null
    let h5_url: string | null = null
    let jsapi_payment: { appId: string; timeStamp: string; nonceStr: string; package: string; signType: "RSA"; paySign: string } | null = null
    let payer_openid: string | null = null

    if (canUseJsapi) {
      // 下单失败必须**降级到 Native 二维码**，不能直接把 500 抛给用户。
      //
      // 典型失败是 OPENID_ERROR：库里的 openid 其实属于另一个 appid（历史账号可能
      // 来自开放平台扫码，或 wechat_openid_appid 曾经写错）。用旧 openid 下单会被
      // 微信拒绝，此时用户仍在微信内置浏览器里 —— 给他一张二维码，长按识别还能付；
      // 抛 500 则连付的机会都没有。
      try {
        const result = await createJsapiOrder({ plan, outTradeNo, description, amount, openid: payer.wechatOpenid! })
        paymentChannel = "jsapi"
        jsapi_payment = result.payment
        payer_openid = payer.wechatOpenid!
      } catch (err) {
        console.error("[Payment] JSAPI 下单失败，降级为 Native 二维码:", err)
      }
    }

    // 只有 JSAPI 没成功（走的是别的分支或上一步降级了）才继续选渠道。
    // 这段必须是独立的 if/else 链，不能写成 else-if：JSAPI 成功时若再落进
    // Native 分支，同一个 out_trade_no 会被下两次单，微信侧直接报错。
    if (paymentChannel !== "jsapi") {
      if (!isWechatBrowser && isMobileBrowser && process.env.WECHAT_PAY_H5_ENABLED === "true" && clientIp) {
        const result = await createH5Order({ plan, outTradeNo, description, amount, clientIp })
        paymentChannel = "h5"
        h5_url = result.h5_url
      } else {
        const result = await createNativeOrder({ plan, outTradeNo, description, amount })
        code_url = result.code_url
      }
    }

    // 有效期必须用**数据库时钟**算，不能用应用进程的 Date.now()。
    //
    // created_at 是列默认值 CURRENT_TIMESTAMP（数据库时钟）。如果 expires_at 取
    // JS 时间戳，两者就来自两个钟，差值还要叠上「取时间戳 → INSERT 完成」的往返延迟。
    // 这个延迟是 sub-second 的，于是 TIMESTAMPDIFF(MINUTE, ...) 的截断结果会在
    // 120 / 119 之间随机跳 —— e2e 里那条「订单有效期是下单后 2 小时（口径必须与
    // created_at 一致）」就因此偶发失败过，而它断言的正是这个口径问题。
    //
    // 同一条 INSERT 语句里的 NOW() 是**语句级常量**，与列默认值同源，
    // 所以 expires_at - created_at 恒等于 7200 秒，不再受延迟相位影响。
    await db.insert(paymentOrders).values({
      userId: session.userId,
      plan,
      amount,
      outTradeNo,
      codeUrl: code_url,
      paymentChannel,
      h5Url: h5_url,
      payerOpenid: payer_openid,
      status: "pending",
      expiresAt: sql`DATE_ADD(NOW(), INTERVAL 2 HOUR)`,
    })

    return NextResponse.json({
      code_url,
      out_trade_no: outTradeNo,
      amount,
      plan,
      // 前端据此显示「首期优惠」还是「标准价」，避免用户以为被多收了钱。
      is_first_purchase: isFirstPurchase,
      payment_channel: paymentChannel,
      h5_url,
      jsapi_payment,
    })
  } catch (err) {
    console.error("Create order error:", err)
    return NextResponse.json({ error: "创建订单失败，请稍后重试" }, { status: 500 })
  }
}
