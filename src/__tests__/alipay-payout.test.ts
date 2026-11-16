/**
 * 支付宝出款（单笔转账）的配置与判定接线。
 *
 * 这条链路是**钱**：任何一项判定写错，要么把单子永久卡在 processing，
 * 要么在钱已经出去之后回滚佣金（等于多给一次）。所以这里钉住三件事：
 *   ① 未配置时必须是显式失败，不能静默降级到微信；
 *   ② `PAYOUT_MODE` 的四态语义（review/wechat/alipay/both）；
 *   ③ 支付宝额度是独立一本账，不能被微信的 ¥200 口径污染。
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { getAlipayPayoutConfig, isAlipayPayoutConfigured } from "@/lib/alipay"
import { payoutModeAllows, withdrawLimits } from "@/lib/payout/config"
import { classifyTransferFailure, isTransferBillAlreadyExists } from "@/lib/withdraw-safety"
import { AlipayPayoutError } from "@/lib/alipay"

const KEYS = [
  "ALIPAY_APP_ID",
  "ALIPAY_PRIVATE_KEY",
  "ALIPAY_PUBLIC_KEY",
  "ALIPAY_TRANSFER_PRODUCT_CODE",
  "ALIPAY_TRANSFER_SCENE_ID",
  "ALIPAY_TRANSFER_IDENTITY_TYPE",
  "ALIPAY_TRANSFER_BIZ_SCENE",
  "PAYOUT_MODE",
  "WITHDRAW_ALIPAY_MAX_FEN",
  "WITHDRAW_ALIPAY_DAILY_MAX_FEN",
  "WITHDRAW_ALIPAY_MERCHANT_DAILY_MAX_FEN",
  "WITHDRAW_ALIPAY_AUTO_APPROVE_FEN",
] as const

const PREV: Record<string, string | undefined> = {}
beforeEach(() => {
  for (const k of KEYS) PREV[k] = process.env[k]
  for (const k of KEYS) delete process.env[k]
})
afterEach(() => {
  for (const k of KEYS) {
    if (PREV[k] === undefined) delete process.env[k]
    else process.env[k] = PREV[k]
  }
})

describe("支付宝转账配置", () => {
  it("未配置 ALIPAY_* 时明确不可用，不做任何猜测", () => {
    expect(getAlipayPayoutConfig()).toBeNull()
    expect(isAlipayPayoutConfigured()).toBe(false)
  })

  it("配置后落到默认产品码/场景，并允许 env 覆盖", () => {
    process.env.ALIPAY_APP_ID = "2021000000000000"
    process.env.ALIPAY_PRIVATE_KEY = "dummy"
    process.env.ALIPAY_PUBLIC_KEY = "dummy"
    const base = getAlipayPayoutConfig()
    expect(base?.productCode).toBe("TRANSFER_TO_ALIPAY_ACCOUNT")
    expect(base?.identityType).toBe("ALIPAY_LOGON_ID")
    expect(base?.bizScene).toBe("DIRECT_TRANSFER")
    expect(base?.sceneId).toBeNull()

    process.env.ALIPAY_TRANSFER_PRODUCT_CODE = "STD_ACC_PAY"
    process.env.ALIPAY_TRANSFER_SCENE_ID = "SCENE_1001"
    process.env.ALIPAY_TRANSFER_IDENTITY_TYPE = "ALIPAY_USER_ID"
    const over = getAlipayPayoutConfig()
    expect(over?.productCode).toBe("STD_ACC_PAY")
    expect(over?.sceneId).toBe("SCENE_1001")
    expect(over?.identityType).toBe("ALIPAY_USER_ID")
  })
})

describe("PAYOUT_MODE 四态", () => {
  it("review 一律不放行；both 放行任一通道；单通道只放行自己", () => {
    expect(payoutModeAllows("wechat")).toBe(false)
    process.env.PAYOUT_MODE = "wechat"
    expect(payoutModeAllows("wechat")).toBe(true)
    expect(payoutModeAllows("alipay")).toBe(false)
    process.env.PAYOUT_MODE = "alipay"
    expect(payoutModeAllows("alipay")).toBe(true)
    expect(payoutModeAllows("wechat")).toBe(false)
    process.env.PAYOUT_MODE = "both"
    expect(payoutModeAllows("alipay")).toBe(true)
    expect(payoutModeAllows("wechat")).toBe(true)
    // 拼写错误必须回落到 review（安全默认），不能"看起来像就放行"
    process.env.PAYOUT_MODE = "alipayy"
    expect(payoutModeAllows("alipay")).toBe(false)
  })
})

describe("支付宝额度是独立一本账", () => {
  it("默认值与微信口径不同（¥2,000 / ¥20,000 / ¥200,000）", () => {
    const alipay = withdrawLimits("alipay")
    expect(alipay.maxFen).toBe(200000)
    expect(alipay.dailyMaxFen).toBe(2000000)
    expect(alipay.merchantDailyMaxFen).toBe(20000000)
    expect(alipay.autoApproveFen).toBe(alipay.dailyMaxFen)
    // 微信仍是 ¥200 / ¥2,000 / ¥50,000
    const wechat = withdrawLimits("wechat")
    expect(wechat.maxFen).toBe(20000)
    expect(wechat.dailyMaxFen).toBe(200000)
  })

  it("WITHDRAW_ALIPAY_* 可以覆盖，且不影响微信", () => {
    process.env.WITHDRAW_ALIPAY_MAX_FEN = "50000"
    process.env.WITHDRAW_ALIPAY_DAILY_MAX_FEN = "500000"
    process.env.WITHDRAW_ALIPAY_AUTO_APPROVE_FEN = "300000"
    const alipay = withdrawLimits("alipay")
    expect(alipay.maxFen).toBe(50000)
    expect(alipay.dailyMaxFen).toBe(500000)
    expect(alipay.autoApproveFen).toBe(300000)
    expect(withdrawLimits("wechat").maxFen).toBe(20000)
  })
})

describe("支付宝错误分类：钱到底动没动", () => {
  it("not_sent / rejected 可安全回滚，duplicate / uncertain 不行", () => {
    expect(classifyTransferFailure(new AlipayPayoutError("not_sent", "未配置"))).toBe("safe_to_rollback")
    expect(classifyTransferFailure(new AlipayPayoutError("rejected", "实名不符"))).toBe("safe_to_rollback")
    expect(classifyTransferFailure(new AlipayPayoutError("duplicate", "单号已存在"))).toBe("uncertain")
    expect(classifyTransferFailure(new AlipayPayoutError("uncertain", "超时"))).toBe("uncertain")
  })

  it("只有 duplicate 才走「查单收口」，不能当成通用失败", () => {
    expect(isTransferBillAlreadyExists(new AlipayPayoutError("duplicate", "重复"))).toBe(true)
    expect(isTransferBillAlreadyExists(new AlipayPayoutError("rejected", "拒绝"))).toBe(false)
    expect(isTransferBillAlreadyExists(new AlipayPayoutError("uncertain", "未知"))).toBe(false)
  })
})
