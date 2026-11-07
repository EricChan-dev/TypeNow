import { describe, it, expect, vi, beforeEach } from "vitest"

/**
 * 支付渠道下发。
 *
 * 这段逻辑决定了收银台上有几个按钮，且**必须在服务端算** —— 前端嗅 UA 可以被绕过，
 * 而且「支付宝配没配」只有服务端知道。用例覆盖两条产品决策：
 *   1. 支付宝可用 → 全平台只给支付宝；微信内置浏览器直接空列表 + blocked。
 *      （支付宝在微信 webview 里被屏蔽，给按钮只会白屏）
 *   2. 支付宝不可用 → 回落原微信链路，避免商户号下来前把付款彻底关掉。
 */
const state = { alipayReady: false }

vi.mock("@/lib/alipay", () => ({
  isAlipayConfigured: () => state.alipayReady,
}))

const { GET } = await import("@/app/api/payment/channels/route")

function call(ua: string) {
  const req = new Request("https://typenow.cn/api/payment/channels", {
    headers: { "user-agent": ua },
  })
  return GET(req)
}

const DESKTOP = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36"
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile/15E148"
const WECHAT_IOS = `${IPHONE} MicroMessenger/8.0.44`

describe("支付渠道：支付宝可用时只给支付宝", () => {
  beforeEach(() => {
    state.alipayReady = true
  })

  it("桌面只给支付宝", async () => {
    const data = await (await call(DESKTOP)).json()
    expect(data.channels.map((c: { id: string }) => c.id)).toEqual(["alipay"])
    expect(data.alipay_ready).toBe(true)
  })

  it("手机浏览器给支付宝 H5", async () => {
    const data = await (await call(IPHONE)).json()
    expect(data.channels.map((c: { id: string }) => c.id)).toEqual(["alipay"])
  })

  it("微信内置浏览器返回空列表 + blocked，而不是给一个点不开的支付宝", async () => {
    const data = await (await call(WECHAT_IOS)).json()
    expect(data.channels).toEqual([])
    expect(data.blocked).toBe("wechat_inapp")
  })
})

describe("支付渠道：支付宝未配置时回落微信", () => {
  beforeEach(() => {
    state.alipayReady = false
  })

  it("桌面给微信扫码", async () => {
    const data = await (await call(DESKTOP)).json()
    expect(data.channels.map((c: { id: string }) => c.id)).toEqual(["wechat"])
    expect(data.alipay_ready).toBe(false)
  })

  it("微信内给微信支付（不返回 blocked）", async () => {
    const data = await (await call(WECHAT_IOS)).json()
    expect(data.channels.map((c: { id: string }) => c.id)).toEqual(["wechat"])
    expect(data.blocked).toBeUndefined()
  })
})
