import { NextResponse } from "next/server"
import { isAlipayAvailable, isAlipayMockEnabled } from "@/lib/alipay-mock"
import { isWechatPayAvailable } from "@/lib/wechat-pay"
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

export function GET(request: Request) {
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

  return NextResponse.json({
    channels,
    alipay_ready: alipayReady,
    wechat_ready: wechatReady,
    env,
    mock,
    // 兼容旧前端：微信内置浏览器里如果没有任何可用渠道，给出可执行的指引
    ...(channels.length === 0 && env === "wechat_inapp" ? { blocked: "wechat_inapp" } : {}),
  })
}
