import { NextResponse } from "next/server"
import { isAlipayConfigured } from "@/lib/alipay"

/**
 * 当前环境**实际可用**的支付渠道。
 *
 * 前端不再自己嗅 UA 决定给哪些按钮 —— 那套判断在客户端可以被绕过，
 * 而且「支付宝没配置」这种运行时状态前端根本不知道。这里统一算一次：
 *
 * 2026-11-07 起产品决定：**只开放支付宝**（微信 H5 个体工商户开不出来，
 * 微信分账又只能 30%，两条链路维护成本翻倍）。
 *
 *   · 支付宝已配置：任何浏览器都只给支付宝；微信内置浏览器直接返回空列表 +
 *     `blocked: "wechat_inapp"`，前端提示「点右上角在浏览器打开」——支付宝在
 *     微信 webview 里被屏蔽，给了按钮也只会白屏。
 *   · 支付宝**未**配置（商户号还没下来）：回落到原来的微信链路，否则收银台
 *     会彻底没有可用渠道，等于把付款关掉。
 *
 * 这个回落是有意的：删微信支付要等支付宝真正能收款之后，而不是改代码的这一刻。
 */
export const dynamic = "force-dynamic"

export function GET(request: Request) {
  const ua = request.headers.get("user-agent") ?? ""
  const isWechat = /MicroMessenger/i.test(ua)
  const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(ua)
  const alipayReady = isAlipayConfigured()

  if (alipayReady) {
    if (isWechat) {
      return NextResponse.json({ channels: [], alipay_ready: true, blocked: "wechat_inapp" })
    }
    return NextResponse.json({
      channels: [{ id: "alipay", label: "支付宝", hint: isMobile ? "跳转支付宝完成支付" : "跳转支付宝网页支付" }],
      alipay_ready: true,
    })
  }

  if (isWechat) {
    return NextResponse.json({
      channels: [{ id: "wechat", label: "微信支付", hint: "在微信里直接完成支付" }],
      alipay_ready: alipayReady,
    })
  }

  if (isMobile) {
    if (alipayReady) {
      return NextResponse.json({
        channels: [{ id: "alipay", label: "支付宝", hint: "跳转支付宝完成支付" }],
        alipay_ready: true,
      })
    }
    // 兜底：没接支付宝时，手机浏览器只能给二维码（长按识别）
    return NextResponse.json({
      channels: [{ id: "wechat", label: "微信支付", hint: "长按识别二维码支付" }],
      alipay_ready: false,
    })
  }

  const channels = [{ id: "wechat", label: "微信支付", hint: "扫码支付" }]
  if (alipayReady) channels.push({ id: "alipay", label: "支付宝", hint: "跳转支付宝网页支付" })
  return NextResponse.json({ channels, alipay_ready: alipayReady })
}
