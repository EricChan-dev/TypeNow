import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { paymentOrders, users } from "@/lib/db/schema"
import { and, count, eq, sql } from "drizzle-orm"
import { getSession } from "@/lib/auth/session"
import {
  createH5Order,
  createJsapiOrder,
  createNativeOrder,
  generateOutTradeNo,
  getPlanDescription,
  wechatPayAppId,
} from "@/lib/wechat-pay"
import {
  PARTNER_PROMO,
  allowedAmountsForPlan,
  expectedChargeFen,
  formatYuan,
  isAllowedChargeAmount,
  isPlanKey,
  LIFETIME_PLAN_KEY,
  partnerPromoApplies,
} from "@/lib/pricing"
import { UPGRADE_CREDIT_ENABLED, quotePurchase } from "@/lib/membership-upgrade"
import { getUpgradeBasis } from "@/lib/subscription"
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

    // ── 重复购买守卫（服务端硬拦，不依赖前端藏按钮）─────────────────────────
    // 合伙人版是**终身**档：已经是合伙人的人再买任何档位都拿不到任何新权益，
    // 钱却会真实扣走。会员中心的 CTA 已经不给他点了，但前端永远是建议性的 ——
    // 直接 POST 这个接口也必须在下单前拦住。
    //
    // 位置必须**早于**下面三个 createXxxOrder：任何一个被调用都会在微信侧
    // 留下一笔真实订单（用户扫码就能付钱），再拒绝就晚了。
    const [payer] = await db
      .select({
        wechatOpenid: users.wechatOpenid,
        wechatOpenidAppId: users.wechatOpenidAppId,
        isPartner: users.isPartner,
      })
      .from(users)
      .where(eq(users.id, session.userId))
      .limit(1)

    if (payer?.isPartner) {
      return NextResponse.json(
        {
          error: "您已是合伙人版会员，终身权益无需重复购买",
          code: "ALREADY_PARTNER",
        },
        { status: 409 }
      )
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

    // ── 合伙人版「前 50 名 ¥499」促销（2026-11-02）────────────────────────
    //
    // 名额按**已付款**订单数计算：挂着 pending 的未付款单**不占名额**（用户明确
    // 要求）。因此这里统计的是 `status = 'paid'`，不是"所有下单"。
    //
    // 允许**超卖**：两个用户同时下单时都可能读到"已售 49"、都以 ¥499 成交。
    // 用户明确接受这个误差 —— 促销价本身是让利，超卖只意味着少赚。要精确计名额
    // 得 `SELECT ... FOR UPDATE` 锁计数行，为 1-2 单引入锁不值得（见 lib/pricing）。
    //
    // 只对 partner 查这一次 count：其他档位不参与促销，不值得多一次全表扫。
    let promoApplies = false
    if (plan === LIFETIME_PLAN_KEY) {
      const [sold] = await db
        .select({ n: count() })
        .from(paymentOrders)
        .where(and(eq(paymentOrders.plan, LIFETIME_PLAN_KEY), eq(paymentOrders.status, "paid")))
      promoApplies = partnerPromoApplies(Number(sold?.n ?? 0))
    }

    /**
     * 期望金额从 `lib/pricing` 的 `expectedChargeFen` 取，**不再**复用
     * `getPlanAmount`：促销价是随已售数量变化的**动态**价，而 `getPlanAmount`
     * 只认识档位、不认识促销状态。下面还有一道 `amount === expectedFen` 的闸。
     */
    const expectedFen = expectedChargeFen(plan, { isFirstPurchase, promoApplies })
    if (expectedFen === null) {
      return NextResponse.json({ error: "无效的订阅方案" }, { status: 400 })
    }

    // 升级折算：只有「买到终身档」才需要 —— 月/季/年之间升级本来就从当前
    // 到期日顺延，剩余天数一天不丢，再打折就成了同一段时长被给两次
    // （规则、公式与反例见 lib/membership-upgrade 文件头）。
    //
    // 抵扣金额**必须在服务端算**：它是钱。客户端要展示的额度也来自这里返回的
    // `credit_amount`，前端不参与任何计算。
    const quote = quotePurchase({
      targetPlan: plan,
      baseFen: expectedFen,
      // 抵扣开关见 lib/membership-upgrade 的 UPGRADE_CREDIT_ENABLED（2026-11 关闭）：
      // 传 null 时 quotePurchase 不打折，实付 = 现价。
      current:
        UPGRADE_CREDIT_ENABLED && plan === LIFETIME_PLAN_KEY
          ? await getUpgradeBasis(session.userId)
          : null,
    })

    const outTradeNo = generateOutTradeNo()
    // 测试价（1 分钱）只在开发环境生效。此前还接受 WECHAT_PAY_TEST_MODE
    // 环境变量，生产环境只要该变量为 "true"，就能用 1 分钱买下终身会员
    // （库里那两条 amount=1 的 paid 订单就是这么来的）。
    const isTestMode = process.env.NODE_ENV === "development"
    const amount = isTestMode ? 1 : quote.payableFen

    /*
      两道金额闸（2026-11-02 起）。

      `amount` 是服务端算出来的，但「服务端算的」不等于「算对了」—— 历史上
      终身档误走通用定价分支，老用户升级被报成 ¥1970.01，那笔金额**直接进了
      微信下单**，库里因此留下两条 amount=197001 的订单（都是过期未付，万幸）。
      金额一旦交给微信，用户扫码就真付了，这里必须有闸。

      ① **主闸：必须等于服务端期望值**。引入「前 50 名 ¥499」后，价格不再是
         档位的固定属性（还取决于已售数量），静态白名单拦不住"谁都付 499"，
         所以第一道闸是精确相等 —— 期望值只由本请求里的服务端状态算出来。
      ② **兜底：仍要走档位白名单**。防的是 `expectedChargeFen` 自己算错
         （与历史上那个 197001 同类的事故）：金额必须落在该档位已知的合法
         收费点里，允许集合见 lib/pricing 的 `allowedAmountsForPlan`。
      development 下的 1 分钱测试价单独放行。
    */
    if (amount !== 1 && amount !== expectedFen) {
      console.error(
        `[payment/create-order] 金额与期望值不符: plan=${plan} amount=${amount} expected=${expectedFen} promo=${promoApplies} user=${session.userId}`,
      )
      return NextResponse.json(
        { error: "订单金额异常，已中止下单，请联系客服", code: "AMOUNT_NOT_ALLOWED" },
        { status: 500 },
      )
    }
    if (amount !== 1 && !isAllowedChargeAmount(plan, amount)) {
      console.error(
        `[payment/create-order] 拒绝异常金额: plan=${plan} amount=${amount} 允许=${allowedAmountsForPlan(plan).join("/")} user=${session.userId}`,
      )
      return NextResponse.json(
        { error: "订单金额异常，已中止下单，请联系客服", code: "AMOUNT_NOT_ALLOWED" },
        { status: 500 },
      )
    }

    /**
     * 账单商品名。带上抵扣金额与促销名，用户对账时能看到「为什么比标价便宜」——
     * 否则只会看到他付的钱和卡面价格对不上。
     */
    const descriptionSuffix = [
      promoApplies ? `前 ${PARTNER_PROMO.firstN} 名特惠` : "",
      quote.creditFen > 0 ? `已抵扣 ${formatYuan(quote.creditFen)}` : "",
    ].filter(Boolean)
    const description = descriptionSuffix.length
      ? `${getPlanDescription(plan)}（${descriptionSuffix.join(" · ")}）`
      : getPlanDescription(plan)

    // 微信内优先 JSAPI，但只能使用与支付 appid 明确一致的 openid；
    // 历史账号可能来自开放平台扫码，不能冒险把它拿去支付。
    // （payer 已在上面「重复购买守卫」处读取，这里只做渠道判断。）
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
      // 升级到终身档时抵扣掉的金额（分）。0 表示没有可折算的旧订阅。
      // 前端只**展示**它，不参与计算 —— 报给微信的金额是上面那个 amount。
      credit_amount: quote.creditFen,
      // 折算前的标价，用于弹窗里并排显示「原价 / 已抵扣 / 实付」。
      original_amount: quote.originalFen,
      // 前端据此显示「首期优惠」还是「标准价」，避免用户以为被多收了钱。
      is_first_purchase: isFirstPurchase,
      // 是否命中「前 50 名 ¥499」促销。收银台据此显示促销标签，
      // 否则用户看到卡片 ¥499、订单 ¥699（或反过来）会以为是 bug。
      partner_promo_applies: promoApplies,
      payment_channel: paymentChannel,
      h5_url,
      jsapi_payment,
    })
  } catch (err) {
    console.error("Create order error:", err)
    return NextResponse.json({ error: "创建订单失败，请稍后重试" }, { status: 500 })
  }
}
