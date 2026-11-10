/**
 * 收银台的「终端 × 渠道 × 收款方式」矩阵（2026-11 产品口径）。
 *
 * 用户口径原文：
 *   · PC 端，不管是微信支付还是支付宝支付，都应该显示二维码，用户扫码支付；
 *   · 移动端网页：微信内打开调用微信 JSAPI，支付宝内打开调用支付宝支付；
 *     其他情况可以选择微信还是支付宝，跳转到微信或支付宝进行支付。
 *
 * 之所以把这套判断单独抽出来：原来 UA 判断散在 `channels/route.ts` 与
 * `create-order/route.ts` 两处，而且「给哪些按钮」和「怎么收钱」混在一个 if 里 ——
 * 结果就是改一处必忘另一处（2026-11-07 改成「只开放支付宝」时，前端文案还
 * 在按默认值写「微信支付」，首屏就自相矛盾）。这里只做纯函数判断，
 * 路由负责取环境变量，前端只按返回值渲染。
 */

export type PaymentProvider = "wechat" | "alipay"

/** 终端形态：决定用哪种收款方式，而不是决定显示什么按钮。 */
export type ClientEnv = "desktop" | "wechat_inapp" | "alipay_inapp" | "mobile_web"

/**
 * 收款方式：
 *   native      —— 微信 Native，后端拿 code_url，前端画二维码（PC 扫码）
 *   jsapi       —— 微信 JSAPI，微信内置浏览器里直接唤起
 *   h5          —— 微信 H5，手机浏览器整页跳微信（需商户号开通 H5 支付）
 *   alipay_qr   —— 支付宝当面付预下单，拿 qr_code 画二维码（PC 扫码）
 *   alipay_wap  —— 支付宝手机网站支付，整页跳到支付宝收银台
 *   alipay_page —— 支付宝电脑网站支付，整页跳到支付宝收银台（当面付没签约时的回落）
 */
export type PayMode = "native" | "jsapi" | "h5" | "alipay_qr" | "alipay_wap" | "alipay_page"

export interface ChannelOption {
  id: PaymentProvider
  label: string
  hint: string
  /**
   * 展示但不可点（占位）。
   *
   * 用于「渠道还没开通、但产品上要让人看见我们支持它」的场景：2026-11 微信
   * 服务号还在认证，商户号也还没真正跑通，直接把微信藏掉会让人以为我们只支持
   * 支付宝；给个灰按钮写「即将开通」既不误导、也不留白。
   */
  disabled?: boolean
}

export interface ChannelAvailability {
  /** 支付宝是否已配置（或本地 mock 已开） */
  alipayReady: boolean
  /** 微信支付是否已配置 */
  wechatReady: boolean
  /** 微信 H5 支付是否开通（`WECHAT_PAY_H5_ENABLED=true`） */
  wechatH5Enabled: boolean
  /**
   * 支付宝收款是否停用（`PAYMENT_ALIPAY_DISABLED=true`）。
   *
   * 2026-11-10 用户口径：现金分销先只走微信（微信商家转账），等喵学科技主体的
   * 微信支付开通后再统一走微信支付+微信分账 —— 支付宝收款短期不上线。
   * 停用是「渠道整体下线」，不是「没配置」：密钥仍然齐全，改一个环境变量就能开回来。
   */
  alipayDisabled?: boolean
  /**
   * 微信支付是否「占位展示」（`WECHAT_PAY_PLACEHOLDER=true`）。
   * 置位时无论是否配齐都只显示灰按钮，create-order 也直接拒绝 ——
   * 避免用户真的扫了码却收不到钱。
   */
  wechatPlaceholder?: boolean
}

/** 只认 UA，不碰任何环境变量 —— 便于单测。 */
export function detectClientEnv(ua: string): ClientEnv {
  // 支付宝内置浏览器：UA 带 AlipayClient，同时也带 Mobile，必须排在移动端前面判
  if (/AlipayClient/i.test(ua)) return "alipay_inapp"
  if (/MicroMessenger/i.test(ua)) return "wechat_inapp"
  if (/Android|iPhone|iPad|iPod|Mobile|HarmonyOS/i.test(ua)) return "mobile_web"
  return "desktop"
}

/**
 * 该终端下**可用**的渠道。
 *
 * 微信内不给支付宝：微信 webview 屏蔽支付宝收银台，给了按钮只会白屏。
 * 支付宝内不给微信：同理（支付宝内也调不起微信支付）。
 * PC 与普通手机浏览器：两个都给 —— PC 是两个二维码，手机上按选择跳转。
 */
export function resolveChannels(env: ClientEnv, availability: ChannelAvailability): ChannelOption[] {
  const { alipayReady, wechatReady, wechatH5Enabled, wechatPlaceholder, alipayDisabled } = availability
  const alipayUsable = alipayReady && !alipayDisabled

  // 微信内：只有微信自己能用，占位/未配置都等于没有可用渠道
  if (env === "wechat_inapp") {
    if (wechatPlaceholder || !wechatReady) return []
    // 服务号认证没下来之前拿不到 openid，JSAPI 唤起不了；此时前端画的是
    // Native 二维码，让用户长按识别 —— 所以文案按「长按识别」写，不写「直接支付」。
    return [{ id: "wechat", label: "微信支付", hint: "长按识别下方二维码完成支付" }]
  }

  if (env === "alipay_inapp") {
    if (!alipayUsable) return []
    return [{ id: "alipay", label: "支付宝", hint: "在支付宝内直接完成支付" }]
  }

  const list: ChannelOption[] = []

  if (wechatPlaceholder) {
    // 占位优先于「已配置」：配置齐全但商户号还没真正跑通时，宁可灰着
    list.push({ id: "wechat", label: "微信支付", hint: "开通中，暂不可用", disabled: true })
  } else if (wechatReady) {
    list.push({
      id: "wechat",
      label: "微信支付",
      hint:
        env === "desktop"
          ? "微信扫码支付"
          : wechatH5Enabled
            ? "跳转微信完成支付"
            : "长按识别二维码支付",
    })
  }

  if (alipayUsable) {
    list.push({
      id: "alipay",
      label: "支付宝",
      hint: env === "desktop" ? "支付宝扫码支付" : "跳转支付宝完成支付",
    })
  }

  return list
}

/**
 * 这个终端用哪种收款方式。
 *
 * 注意 `alipay_qr` 不保证成功：当面付（alipay.trade.precreate）要单独签约，
 * 没签约时 create-order 会回落到 `alipay_page` 整页跳转，见那边的注释。
 */
export function resolvePayMode(
  env: ClientEnv,
  provider: PaymentProvider,
  availability: Pick<ChannelAvailability, "wechatH5Enabled">,
): PayMode | null {
  if (provider === "wechat") {
    if (env === "alipay_inapp") return null
    if (env === "wechat_inapp") return "jsapi"
    if (env === "mobile_web") return availability.wechatH5Enabled ? "h5" : "native"
    return "native"
  }

  if (env === "wechat_inapp") return null
  if (env === "alipay_inapp" || env === "mobile_web") return "alipay_wap"
  return "alipay_qr"
}

/** 收款方式是否「把用户带走」（整页跳转），而不是留在本站画二维码。 */
export function isRedirectMode(mode: PayMode): boolean {
  return mode === "h5" || mode === "alipay_wap" || mode === "alipay_page"
}
