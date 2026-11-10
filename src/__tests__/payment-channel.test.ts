import { describe, it, expect } from "vitest"
import {
  detectClientEnv,
  isRedirectMode,
  resolveChannels,
  resolvePayMode,
  type ClientEnv,
} from "@/lib/payment-channel"

/**
 * 矩阵的「产品口径」来自用户 2026-11 的原话：
 *   PC 端微信/支付宝都显示二维码；微信内调 JSAPI；支付宝内调支付宝；
 *   其他移动浏览器可以二选一后跳转。
 * 这组测试锁的是矩阵本身，不是某个路由的实现细节 —— 改路由不该改这里，
 * 除非产品口径变了。
 */

const DESKTOP_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
const IPHONE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1"
const WECHAT_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 MicroMessenger/8.0.49"
const ALIPAY_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 AliApp(AP/10.5.90) AlipayClient/10.5.90"

describe("detectClientEnv", () => {
  it("桌面浏览器识别为 desktop", () => {
    expect(detectClientEnv(DESKTOP_UA)).toBe("desktop")
    expect(detectClientEnv("")).toBe("desktop")
  })

  it("手机浏览器识别为 mobile_web", () => {
    expect(detectClientEnv(IPHONE_UA)).toBe("mobile_web")
  })

  it("微信内置浏览器识别为 wechat_inapp", () => {
    expect(detectClientEnv(WECHAT_UA)).toBe("wechat_inapp")
  })

  it("支付宝内置浏览器识别为 alipay_inapp", () => {
    expect(detectClientEnv(ALIPAY_UA)).toBe("alipay_inapp")
  })

  it("支付宝 UA 同时带 Mobile 时仍判为 alipay_inapp（判断顺序不能反）", () => {
    expect(detectClientEnv(ALIPAY_UA)).not.toBe("mobile_web")
  })
})

describe("resolveChannels", () => {
  const both = { alipayReady: true, wechatReady: true, wechatH5Enabled: false }

  it("PC：微信与支付宝都给，而且都是扫码", () => {
    const list = resolveChannels("desktop", both)
    expect(list.map((c) => c.id)).toEqual(["wechat", "alipay"])
    expect(list.find((c) => c.id === "wechat")?.hint).toContain("扫码")
    expect(list.find((c) => c.id === "alipay")?.hint).toContain("扫码")
  })

  it("PC：只有微信配置时只给微信", () => {
    const list = resolveChannels("desktop", { ...both, alipayReady: false })
    expect(list.map((c) => c.id)).toEqual(["wechat"])
  })

  it("PC：只有支付宝配置时只给支付宝（不再因为支付宝就绪就拦掉微信以外的一切）", () => {
    const list = resolveChannels("desktop", { ...both, wechatReady: false })
    expect(list.map((c) => c.id)).toEqual(["alipay"])
  })

  it("微信内：只给微信支付，绝不给支付宝", () => {
    const list = resolveChannels("wechat_inapp", both)
    expect(list.map((c) => c.id)).toEqual(["wechat"])
  })

  it("微信内且微信支付未配置：给空列表（由前端提示去浏览器打开）", () => {
    expect(resolveChannels("wechat_inapp", { ...both, wechatReady: false })).toEqual([])
  })

  it("支付宝内：只给支付宝", () => {
    const list = resolveChannels("alipay_inapp", both)
    expect(list.map((c) => c.id)).toEqual(["alipay"])
    expect(list[0].hint).toContain("支付宝内")
  })

  it("支付宝内且支付宝未配置：给空列表", () => {
    expect(resolveChannels("alipay_inapp", { ...both, alipayReady: false })).toEqual([])
  })

  it("手机浏览器：两个都能选", () => {
    const list = resolveChannels("mobile_web", both)
    expect(list.map((c) => c.id)).toEqual(["wechat", "alipay"])
  })

  it("手机浏览器：微信 H5 未开通时提示长按识别，开通后提示跳转", () => {
    const off = resolveChannels("mobile_web", both).find((c) => c.id === "wechat")
    const on = resolveChannels("mobile_web", { ...both, wechatH5Enabled: true }).find((c) => c.id === "wechat")
    expect(off?.hint).toContain("长按识别")
    expect(on?.hint).toContain("跳转微信")
  })

  // 2026-11 微信服务号认证中：渠道要「看得见但点不动」，不能藏起来让人以为只支持支付宝，
  // 也不能真让它下单（钱收不到比少一个按钮更糟）。
  it("占位期：微信给灰按钮，提示开通中，且标记 disabled", () => {
    const list = resolveChannels("desktop", { ...both, wechatPlaceholder: true })
    const wechat = list.find((c) => c.id === "wechat")
    expect(wechat?.disabled).toBe(true)
    expect(wechat?.hint).toContain("开通中")
    // 支付宝不受影响，仍然可选
    expect(list.find((c) => c.id === "alipay")?.disabled).toBeUndefined()
  })

  it("占位优先于「已配置」：配置齐全也灰着", () => {
    const list = resolveChannels("mobile_web", { ...both, wechatPlaceholder: true })
    expect(list.find((c) => c.id === "wechat")?.disabled).toBe(true)
  })

  it("微信内置浏览器 + 占位：给空列表（没有别的可付，由前端提示去浏览器）", () => {
    expect(resolveChannels("wechat_inapp", { ...both, wechatPlaceholder: true })).toEqual([])
  })

  it("占位影响不到支付宝内：仍只给支付宝", () => {
    const list = resolveChannels("alipay_inapp", { ...both, wechatPlaceholder: true })
    expect(list.map((c) => c.id)).toEqual(["alipay"])
  })

  // 2026-11-10 用户口径：现金分销先只走微信（微信商家转账），支付宝收款短期不上线。
  // 停用 ≠ 没配置：密钥都还在，环境变量改回 false 就恢复。
  it("支付宝停用：PC 与手机浏览器都只给微信", () => {
    const off = { ...both, alipayDisabled: true }
    expect(resolveChannels("desktop", off).map((c) => c.id)).toEqual(["wechat"])
    expect(resolveChannels("mobile_web", off).map((c) => c.id)).toEqual(["wechat"])
  })

  it("支付宝停用：支付宝内置浏览器给空列表（那里只有支付宝能付）", () => {
    expect(resolveChannels("alipay_inapp", { ...both, alipayDisabled: true })).toEqual([])
  })

  it("支付宝停用影响不到微信内", () => {
    expect(resolveChannels("wechat_inapp", { ...both, alipayDisabled: true }).map((c) => c.id)).toEqual([
      "wechat",
    ])
  })

  // 服务号认证没过、拿不到 openid，JSAPI 唤起不了；微信内实际走 Native 二维码，
  // 文案必须写「长按识别」，写「直接完成支付」会让用户对着二维码发愣。
  it("微信内提示长按识别二维码", () => {
    expect(resolveChannels("wechat_inapp", both)[0].hint).toContain("长按识别")
  })
})

describe("resolvePayMode", () => {
  const mobile = { wechatH5Enabled: false }

  it("PC + 支付宝 = 二维码（当面付预下单）", () => {
    expect(resolvePayMode("desktop", "alipay", mobile)).toBe("alipay_qr")
  })

  it("PC + 微信 = Native 二维码", () => {
    expect(resolvePayMode("desktop", "wechat", mobile)).toBe("native")
  })

  it("手机浏览器 + 支付宝 = 手机网站支付（整页跳转）", () => {
    expect(resolvePayMode("mobile_web", "alipay", mobile)).toBe("alipay_wap")
  })

  it("支付宝内 + 支付宝 = 手机网站支付（App 内唤起）", () => {
    expect(resolvePayMode("alipay_inapp", "alipay", mobile)).toBe("alipay_wap")
  })

  it("微信内 + 微信 = JSAPI", () => {
    expect(resolvePayMode("wechat_inapp", "wechat", mobile)).toBe("jsapi")
  })

  it("手机浏览器 + 微信：H5 开通则跳转，否则回落 Native 二维码", () => {
    expect(resolvePayMode("mobile_web", "wechat", { wechatH5Enabled: true })).toBe("h5")
    expect(resolvePayMode("mobile_web", "wechat", { wechatH5Enabled: false })).toBe("native")
  })

  it("跨端调用一律 null（微信内调支付宝 / 支付宝内调微信）", () => {
    expect(resolvePayMode("wechat_inapp", "alipay", mobile)).toBeNull()
    expect(resolvePayMode("alipay_inapp", "wechat", mobile)).toBeNull()
  })

  it("四种终端 × 两种渠道，除跨端两格外都有确定方式", () => {
    const envs: ClientEnv[] = ["desktop", "mobile_web", "wechat_inapp", "alipay_inapp"]
    for (const env of envs) {
      for (const provider of ["wechat", "alipay"] as const) {
        const mode = resolvePayMode(env, provider, mobile)
        const crossApp = (env === "wechat_inapp" && provider === "alipay") || (env === "alipay_inapp" && provider === "wechat")
        expect(mode === null).toBe(crossApp)
      }
    }
  })
})

describe("isRedirectMode", () => {
  it("只有整页跳转的三种方式算跳转", () => {
    expect(isRedirectMode("h5")).toBe(true)
    expect(isRedirectMode("alipay_wap")).toBe(true)
    expect(isRedirectMode("alipay_page")).toBe(true)
    expect(isRedirectMode("native")).toBe(false)
    expect(isRedirectMode("jsapi")).toBe(false)
    expect(isRedirectMode("alipay_qr")).toBe(false)
  })
})
