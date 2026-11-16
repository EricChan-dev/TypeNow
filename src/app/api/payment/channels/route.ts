import { NextResponse } from "next/server"
import { eq } from "drizzle-orm"
import { db } from "@/lib/db"
import { users } from "@/lib/db/schema"
import { getSession } from "@/lib/auth/session"
import { isAlipayAvailable, isAlipayMockEnabled } from "@/lib/alipay-mock"
import { isWechatPayAvailable, wechatPayAppId } from "@/lib/wechat-pay"
import { detectClientEnv, resolveChannels } from "@/lib/payment-channel"
import { isAlipayChannelDisabled } from "@/lib/alipay-channel"

/**
 * 当前环境**实际可用**的支付渠道。
 *
 * 前端不自己嗅 UA 决定给哪些按钮 —— 那套判断在客户端可以被绕过，
 * 而且「支付宝没配置」这种运行时状态前端根本不知道。这里统一算一次，
 * 规则见 `lib/payment-channel`（终端 × 渠道 × 收款方式矩阵）。
 *
 * 2026-11 产品口径（用户原话）：
 *   · PC：微信、支付宝都显示二维码，扫码支付；
 *   · 移动端：微信内调 JSAPI，支付宝内调支付宝，其他浏览器可二选一后跳转。
 * 2026-11-07 那次「只开放支付宝」的判断作废了 —— 微信 Native（PC 扫码）一直是通的，
 * 当时关掉的是移动端微信 H5 那条（个体工商户开不出来），不该连 PC 一起关。
 */
export const dynamic = "force-dynamic"

export async function GET(request: Request) {
  const ua = request.headers.get("user-agent") ?? ""
  const env = detectClientEnv(ua)
  // 本地 mock 也算「支付宝可用」：否则本地永远只看到微信扫码，
  // 支付页的文字、按钮、跳转前提示都没法预览（见 lib/alipay-mock 的注释）。
  const alipayReady = isAlipayAvailable()
  const mock = isAlipayMockEnabled()
  const wechatReady = isWechatPayAvailable()
  // 占位开关：微信服务号/商户号还没真跑通之前置 true，前端显示灰按钮「开通中」，
  // 后端 create-order 同样拒绝 —— 只在前端灰掉的话，手改请求就能绕过。
  const wechatPlaceholder = process.env.WECHAT_PAY_PLACEHOLDER === "true"
  // 支付宝收款整体停用（短期只走微信，见 lib/alipay-channel 与 lib/payment-channel 的 alipayDisabled）
  const alipayDisabled = isAlipayChannelDisabled()

  const channels = resolveChannels(env, {
    alipayReady,
    wechatReady,
    wechatH5Enabled: process.env.WECHAT_PAY_H5_ENABLED === "true",
    wechatPlaceholder,
    alipayDisabled,
  })

  /**
   * 当前这名登录用户是否已经具备 JSAPI 支付条件。
   *
   * 微信内置浏览器里，验证码登录的人库里没有 openid，`create-order` 的 JSAPI
   * 闸门不成立 → 退回 Native 扫码 → 而微信内扫不了自己屏幕上的码。
   * 收银台据此先把人送去做一次静默授权（/api/auth/wechat/silent-bind），再回来下单。
   * 判定口径与 create-order 里那一行**必须一致**，否则前端会无限跳转。
   */
  let jsapiReady = false
  try {
    const session = await getSession()
    if (session && db) {
      const [payer] = await db
        .select({ openid: users.wechatOpenid, appid: users.wechatOpenidAppId })
        .from(users)
        .where(eq(users.id, session.userId))
        .limit(1)
      jsapiReady = !!payer?.openid && payer.appid === wechatPayAppId()
    }
  } catch {
    // 库不可用 / 匿名访问：当作不可用即可，收银台会退回扫码路径
    jsapiReady = false
  }

  return NextResponse.json({
    channels,
    alipay_ready: alipayReady,
    wechat_ready: wechatReady,
    env,
    mock,
    jsapi_ready: jsapiReady,
    // 兼容旧前端：微信内置浏览器里如果没有任何可用渠道，给出可执行的指引
    ...(channels.length === 0 && env === "wechat_inapp" ? { blocked: "wechat_inapp" } : {}),
  })
}
