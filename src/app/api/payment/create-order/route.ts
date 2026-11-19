import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { paymentOrders, users, partnerAgreementAcceptances } from "@/lib/db/schema"
import { and, count, eq, sql } from "drizzle-orm"
import { getSession } from "@/lib/auth/session"
import {
  createH5Order,
  createJsapiOrder,
  createNativeOrder,
  generateOutTradeNo,
  getPlanDescription,
  isWechatPayAvailable,
  wechatPayAppId,
} from "@/lib/wechat-pay"
import {
  allowedAmountsForPlan,
  expectedChargeFen,
  formatYuan,
  isAllowedChargeAmount,
  isPlanKey,
  LIFETIME_PLAN_KEY,
} from "@/lib/pricing"
import { UPGRADE_CREDIT_ENABLED, quotePurchase } from "@/lib/membership-upgrade"
import {
  AlipayNotConfiguredError,
  createAlipayQrCode,
  createPagePayUrl,
  createWapPayUrl,
} from "@/lib/alipay"
import { isAlipayAvailable, isAlipayMockEnabled, mockOutTradeNo } from "@/lib/alipay-mock"
import { isAlipayChannelDisabled } from "@/lib/alipay-channel"
import { PARTNER_AGREEMENT_VERSION, PARTNER_AGREEMENT_CONTENT_HASH } from "@/lib/partner-agreement"
import { detectClientEnv, resolvePayMode } from "@/lib/payment-channel"
import { getUpgradeBasis } from "@/lib/subscription"
import { expireStaleOrders } from "@/lib/expiry-sweep"
import { isAdminUser } from "@/lib/admin-identity"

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

    const { plan, channel } = (await request.json()) as {
      plan: string
      /** 支付渠道。缺省沿用历史行为（微信），旧客户端不受影响。 */
      channel?: "wechat" | "alipay"
    }
    const userAgent = request.headers.get("user-agent") ?? ""
    // 终端形态决定「怎么收钱」，规则集中在 lib/payment-channel（含单测）
    const clientEnv = detectClientEnv(userAgent)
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
        // 邀请码门禁：所有付费方案均需绑定，管理员由数据库身份豁免。
        referredBy: users.referredBy,
        role: users.role,
        phone: users.phone,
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

    /**
     * 邀请码门禁（2026-11-12 用户要求）：所有付费方案都需先绑定邀请码。
     *
     * 上面的合作协议同意仅针对合伙人版（终身档）；本门禁覆盖会员与合伙人。
     * 管理员豁免只由数据库身份判定，不能由客户端绕过。
     *
     * 位置同样必须早于任何 createXxxOrder —— 一旦向微信/支付宝下了单，
     * 用户扫码就能付钱，事后再拒绝只是"付了不给开通"，比不拦更糟。
     */
    if (plan === LIFETIME_PLAN_KEY) {
      const [agreement] = await db
        .select({ id: partnerAgreementAcceptances.id })
        .from(partnerAgreementAcceptances)
        .where(
          and(
            eq(partnerAgreementAcceptances.userId, session.userId),
            eq(partnerAgreementAcceptances.version, PARTNER_AGREEMENT_VERSION),
            eq(partnerAgreementAcceptances.contentHash, PARTNER_AGREEMENT_CONTENT_HASH),
          ),
        )
        .limit(1)
      if (!agreement) {
        return NextResponse.json(
          { error: "请先阅读并同意《合伙人推广合作协议》", code: "PARTNER_AGREEMENT_REQUIRED" },
          { status: 409 },
        )
      }
    }

    // Any paid order requires an invitation relationship. The first/admin account
    // is the explicit exception, determined only from the authenticated DB row.
    if (!payer?.referredBy && !isAdminUser(payer)) {
      return NextResponse.json(
        {
          error: "购买会员或开通合伙人需要先绑定邀请码。没有邀请码请联系客服获取。",
          code: "NEED_INVITE_CODE",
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

    /**
     * 期望金额从 `lib/pricing` 的 `expectedChargeFen` 取：价格表改过多次
     * （划线价、首购价），金额必须由单一函数算，下面还有一道
     * `amount === expectedFen` 的闸。
     */
    const expectedFen = expectedChargeFen(plan, { isFirstPurchase })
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

      ① **主闸：必须等于服务端期望值**。价格表历史上出现过「首购价 / 划线价 /
         促销价」并存，静态白名单只能证明"这是个曾经合法的价格"，证明不了
         "这次该收多少"，所以第一道闸是精确相等。
      ② **兜底：仍要走档位白名单**。防的是 `expectedChargeFen` 自己算错
         （与历史上那个 197001 同类的事故）：金额必须落在该档位已知的合法
         收费点里，允许集合见 lib/pricing 的 `allowedAmountsForPlan`。
      development 下的 1 分钱测试价单独放行。
    */
    if (amount !== 1 && amount !== expectedFen) {
      console.error(
        `[payment/create-order] 金额与期望值不符: plan=${plan} amount=${amount} expected=${expectedFen} user=${session.userId}`,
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
      quote.creditFen > 0 ? `已抵扣 ${formatYuan(quote.creditFen)}` : "",
    ].filter(Boolean)
    const description = descriptionSuffix.length
      ? `${getPlanDescription(plan)}（${descriptionSuffix.join(" · ")}）`
      : getPlanDescription(plan)

    /**
     * 渠道可用性（服务端说了算，前端的选择器只是按它渲染）：
     *
     *   · 微信内（MicroMessenger）：只能微信支付 —— 支付宝在微信 webview 里
     *     是被屏蔽的，放出来等于给用户一个打不开的按钮。
     *   · 支付宝内（AlipayClient）：只能支付宝，走手机网站支付在 App 内唤起。
     *   · 桌面浏览器：两边都给，都是**二维码**（微信 Native / 支付宝当面付预下单）。
     *   · 手机浏览器（非微信/支付宝）：两边都给，按选择整页跳转过去。
     *
     * 这些规则在 `lib/payment-channel` 里，与 channels 路由共用同一份判断。
     */
    const alipayReady = isAlipayAvailable()
    // 本地 mock：只回一个「像支付宝订单」的响应，方便预览收银台（见 lib/alipay-mock）
    const alipayMock = isAlipayMockEnabled()
    const wechatReady = isWechatPayAvailable()
    const wechatH5Enabled = process.env.WECHAT_PAY_H5_ENABLED === "true"

    // 默认渠道：内置浏览器里只有一种可能；其余按前端选择，缺省微信（旧客户端不受影响）
    const resolvedChannel: "wechat" | "alipay" =
      clientEnv === "alipay_inapp"
        ? "alipay"
        : clientEnv === "wechat_inapp"
          ? "wechat"
          : channel === "alipay"
            ? "alipay"
            : "wechat"

    const payMode = resolvePayMode(clientEnv, resolvedChannel, { wechatH5Enabled })
    if (!payMode) {
      return NextResponse.json(
        {
          error:
            resolvedChannel === "alipay"
              ? "微信内无法使用支付宝，请改用微信支付或到浏览器打开"
              : "支付宝内无法使用微信支付，请改用支付宝",
          code: "CHANNEL_NOT_AVAILABLE",
        },
        { status: 400 },
      )
    }
    if (resolvedChannel === "alipay" && isAlipayChannelDisabled()) {
      return NextResponse.json(
        { error: "支付宝收款暂未开放，请使用微信支付", code: "ALIPAY_DISABLED" },
        { status: 503 },
      )
    }
    if (resolvedChannel === "alipay" && !alipayReady) {
      return NextResponse.json(
        { error: "支付宝支付暂未开通，请使用微信支付", code: "ALIPAY_UNCONFIGURED" },
        { status: 503 },
      )
    }
    if (resolvedChannel === "wechat" && !wechatReady) {
      return NextResponse.json(
        { error: "微信支付暂未开通，请使用支付宝支付", code: "WECHAT_UNCONFIGURED" },
        { status: 503 },
      )
    }
    // 占位期直接拒：前端那个灰按钮只是「看得见」，不该有人真把单下到微信去
    if (resolvedChannel === "wechat" && process.env.WECHAT_PAY_PLACEHOLDER === "true") {
      return NextResponse.json(
        { error: "微信支付正在开通中，请先使用支付宝支付", code: "WECHAT_PLACEHOLDER" },
        { status: 503 },
      )
    }

    // 微信内优先 JSAPI，但只能使用与支付 appid 明确一致的 openid；
    // 历史账号可能来自开放平台扫码，不能冒险把它拿去支付。
    // （payer 已在上面「重复购买守卫」处读取，这里只做渠道判断。）
    const canUseJsapi =
      payMode === "jsapi" && !!payer?.wechatOpenid && payer.wechatOpenidAppId === wechatPayAppId()

    if (resolvedChannel === "alipay") {
      // 三种收法（见 lib/payment-channel 的 PayMode）：
      //   · alipay_qr   PC：当面付预下单拿 qr_code，前端自己画二维码（用户口径：PC 一律扫码）
      //   · alipay_wap  手机浏览器 / 支付宝 App 内：整页跳到支付宝收银台
      //   · alipay_page PC 当面付没签约时的回落：整页跳到支付宝网页收银台
      // 二维码优先，但**绝不因为拿不到二维码就不让人付钱**。
      let alipayChannel: "alipay_qr" | "alipay_wap" | "alipay_page" =
        payMode === "alipay_wap" ? "alipay_wap" : "alipay_qr"
      let qrCode: string | null = null
      let payUrl: string | null = null

      if (alipayMock) {
        /*
          本地预览分支：**不写库、不调网关**。

          本地 DATABASE_URL 指的是生产库，如果这里也 insert 一笔 pending 单、
          再让前端「模拟支付成功」去翻 paid，等于用假支付白拿一份会员。
          所以 mock 只造响应，订单号带 MOCK 前缀，方便一眼认出是预览单。

          二维码给一个真实的支付串占位（`https://qr.alipay.com/mock-...`），
          这样本地也能看到 PC 端二维码长什么样，而不是一块空白。
        */
        return NextResponse.json({
          provider: "alipay",
          mock: true,
          pay_url: null,
          qr_code: alipayChannel === "alipay_qr" ? `https://qr.alipay.com/mock-${outTradeNo}` : null,
          out_trade_no: mockOutTradeNo(outTradeNo),
          amount,
          plan,
          code_url: null,
          h5_url: null,
          jsapi_payment: null,
          credit_amount: quote.creditFen,
          original_amount: quote.originalFen,
          is_first_purchase: isFirstPurchase,
          payment_channel: alipayChannel,
        })
      }

      if (alipayChannel === "alipay_qr") {
        qrCode = await createAlipayQrCode({ outTradeNo, amountFen: amount, subject: description })
        if (qrCode) {
          alipayChannel = "alipay_qr"
        } else {
          // 当面付未签约 / 预下单失败：回落到网页收银台，至少还能付
          payUrl = createPagePayUrl({ outTradeNo, amountFen: amount, subject: description })
          alipayChannel = "alipay_page"
        }
      } else {
        payUrl = createWapPayUrl({ outTradeNo, amountFen: amount, subject: description })
      }

      await db.insert(paymentOrders).values({
        userId: session.userId,
        plan,
        amount,
        outTradeNo,
        provider: "alipay",
        paymentChannel: alipayChannel,
        // 二维码串存进 code_url：与微信 Native 同一个语义（一串可扫的支付码），
        // 订单详情/客服排查时能直接看到用户扫的是什么。
        codeUrl: qrCode,
        payUrl,
        status: "pending",
        expiresAt: sql`DATE_ADD(NOW(), INTERVAL 2 HOUR)`,
      })

      return NextResponse.json({
        provider: "alipay",
        pay_url: payUrl,
        qr_code: qrCode,
        out_trade_no: outTradeNo,
        amount,
        plan,
        code_url: null,
        h5_url: null,
        jsapi_payment: null,
        credit_amount: quote.creditFen,
        original_amount: quote.originalFen,
        is_first_purchase: isFirstPurchase,
        payment_channel: alipayChannel,
      })
    }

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
      // 手机浏览器的微信 H5 支付要商户号单独开通（个体工商户常开不出来），
      // 所以 `WECHAT_PAY_H5_ENABLED` 没开就**回落 Native 二维码**（长按识别），
      // 而不是直接报错 —— 见 lib/payment-channel 的 resolvePayMode。
      if (payMode === "h5" && clientIp) {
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
      // 形状统一：前端按「有 qr_code 或 code_url 就画二维码」处理，不必分辨渠道
      qr_code: null,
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
      provider: "wechat",
      payment_channel: paymentChannel,
      h5_url,
      jsapi_payment,
    })
  } catch (err) {
    if (err instanceof AlipayNotConfiguredError) {
      return NextResponse.json(
        { error: "支付宝支付暂未开通，请使用微信支付", code: "ALIPAY_UNCONFIGURED" },
        { status: 503 },
      )
    }
    console.error("Create order error:", err)
    return NextResponse.json({ error: "创建订单失败，请稍后重试" }, { status: 500 })
  }
}
