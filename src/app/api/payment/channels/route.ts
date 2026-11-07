import { NextResponse } from "next/server"
import { isAlipayConfigured } from "@/lib/alipay"

/**
 * 当前环境**实际可用**的支付渠道。
 *
 * 前端不再自己嗅 UA 决定给哪些按钮 —— 那套判断在客户端可以被绕过，
 * 而且「支付宝没配置」这种运行时状态前端根本不知道。这里统一算一次：
 *
 *   · 微信内置浏览器：只有微信支付（支付宝在微信 webview 里被屏蔽）
 *   · 手机浏览器：支付宝 H5（个体工商户开不出微信 H5 支付）
 *   · 桌面浏览器：微信扫码 + 支付宝电脑网站支付
 *
 * 未配置支付宝时永不返回 alipay，避免用户点到一个必然 503 的按钮。
 */
export const dynamic = "force-dynamic"

export function GET(request: Request) {
  const ua = request.headers.get("user-agent") ?? ""
  const isWechat = /MicroMessenger/i.test(ua)
  const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(ua)
  const alipayReady = isAlipayConfigured()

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
