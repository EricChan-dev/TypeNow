import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"

/**
 * 支付渠道下发。
 *
 * 这段逻辑决定了收银台上有几个按钮，且**必须在服务端算** —— 前端嗅 UA 可以被绕过，
 * 而且「支付宝配没配」只有服务端知道。用例覆盖三条产品决策：
 *   1. 支付宝可用 → 全平台只给支付宝；微信内置浏览器直接空列表 + blocked。
 *      （支付宝在微信 webview 里被屏蔽，给按钮只会白屏）
 *   2. 支付宝不可用 → 回落原微信链路，避免商户号下来前把付款彻底关掉。
 *   3. 支付宝整体停用（PAYMENT_ALIPAY_DISABLED=true）→ 即便密钥齐全也只给微信。
 */
const state = { alipayReady: false, wechatReady: false }

vi.mock("@/lib/alipay", () => ({
  isAlipayConfigured: () => state.alipayReady,
}))

/**
 * 微信侧只关心「可用 / 不可用」一个布尔值，所以用可切换的假实现。
 *
 * 真实实现是 `isWeChatPayConfigured() || isDevMode()`，而 `isDevMode()` 要求
 * `NODE_ENV === "development"` —— vitest 跑在 test 环境，真实判断恒为 false，
 * 那么「回落微信」「停用后只给微信」这几条永远拿不到 wechat 渠道，测的是空气。
 * 反过来，如果一律返回 true，第一条（支付宝可用时只给支付宝）又不成立了。
 */
vi.mock("@/lib/wechat-pay", () => ({
  isWechatPayAvailable: () => state.wechatReady,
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
    state.wechatReady = false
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
    state.wechatReady = true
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

/**
 * 2026-11-19 用户口径：「线上支付宝和微信支付已经都打通了，只是商家转账没打通，
 * 所以用户支付应该支持选微信支付、支付宝支付，转账还是以支付宝为准」。
 *
 * 所以「两个都可用 → 两个都给」是主流路径，收银台会进 step="choose" 让用户挑。
 */
const ids = (data: { channels: { id: string }[] }) => data.channels.map((c) => c.id).sort()

describe("支付渠道：两个渠道都可用时都给（2026-11-19）", () => {
  beforeEach(() => {
    state.alipayReady = true
    state.wechatReady = true
  })

  it("桌面：微信扫码 + 支付宝都给，让用户自己挑", async () => {
    expect(ids(await (await call(DESKTOP)).json())).toEqual(["alipay", "wechat"])
  })

  it("手机浏览器：同样两个都给", async () => {
    expect(ids(await (await call(IPHONE)).json())).toEqual(["alipay", "wechat"])
  })

  it("微信内只给微信，且不带 blocked（不是被拦，是只有一条能走）", async () => {
    const data = await (await call(WECHAT_IOS)).json()
    expect(ids(data)).toEqual(["wechat"])
    expect(data.blocked).toBeUndefined()
  })
})

/**
 * 停用与「没配置」是两件事 —— 这里让 isAlipayConfigured() 恒为 true（密钥齐全），
 * 只打开 PAYMENT_ALIPAY_ENABLED=false，验证渠道照样被摘掉。
 * 否则一旦有人只改了判断顺序，就会出现「密钥在、按钮也在」的漏网。
 */
describe("支付渠道：显式关闭支付宝收款（PAYMENT_ALIPAY_ENABLED=false）", () => {
  beforeEach(() => {
    state.alipayReady = true
    state.wechatReady = true
    process.env.PAYMENT_ALIPAY_ENABLED = "false"
  })

  afterEach(() => {
    delete process.env.PAYMENT_ALIPAY_ENABLED
  })

  it("桌面：即使支付宝已配置，也只给微信", async () => {
    expect(ids(await (await call(DESKTOP)).json())).toEqual(["wechat"])
  })

  it("手机浏览器：只给微信", async () => {
    expect(ids(await (await call(IPHONE)).json())).toEqual(["wechat"])
  })

  it("支付宝内打开时没有任何可用渠道，也不给微信（支付宝内调不起微信）", async () => {
    const data = await (await call(`${IPHONE} AlipayClient/10.5.36`)).json()
    expect(data.channels).toEqual([])
    expect(data.env).toBe("alipay_inapp")
  })
})

/**
 * 旧开关已退役：线上 .env 里那行 `PAYMENT_ALIPAY_DISABLED=true` 还在也不能再生效，
 * 否则「代码改对了、线上还是只有一个渠道」，而现场根本没法马上登上机器删那行。
 */
describe("支付渠道：旧开关 PAYMENT_ALIPAY_DISABLED 不再生效", () => {
  beforeEach(() => {
    state.alipayReady = true
    state.wechatReady = true
    process.env.PAYMENT_ALIPAY_DISABLED = "true"
  })

  afterEach(() => {
    delete process.env.PAYMENT_ALIPAY_DISABLED
  })

  it("桌面：支付宝照样下发", async () => {
    expect(ids(await (await call(DESKTOP)).json())).toEqual(["alipay", "wechat"])
  })
})
