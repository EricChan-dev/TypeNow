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
import { modeOpensChannel, payoutModeAllows, withdrawLimits } from "@/lib/payout/config"
import { loadChannelConfig } from "@/lib/channel-config"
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
  "ALIPAY_TRANSFER_SCENE_NAME",
  "ALIPAY_TRANSFER_SCENE_REPORT_INFOS",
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
    expect(base?.productCode).toBe("TRANS_ACCOUNT_NO_PWD")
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

  it("转账场景报备信息：不配就没有，配了按 | 切分成数组", () => {
    process.env.ALIPAY_APP_ID = "2021000000000000"
    process.env.ALIPAY_PRIVATE_KEY = "dummy"
    process.env.ALIPAY_PUBLIC_KEY = "dummy"
    expect(getAlipayPayoutConfig()?.sceneName).toBeNull()
    expect(getAlipayPayoutConfig()?.reportInfos).toBeNull()

    process.env.ALIPAY_TRANSFER_SCENE_NAME = "佣金报酬"
    process.env.ALIPAY_TRANSFER_SCENE_REPORT_INFOS = "佣金报酬说明:推广佣金发放|报备编号:123456"
    const cfg = getAlipayPayoutConfig()
    expect(cfg?.sceneName).toBe("佣金报酬")
    expect(cfg?.reportInfos).toEqual([
      { info_type: "佣金报酬说明", info_content: "推广佣金发放" },
      { info_type: "报备编号", info_content: "123456" },
    ])
  })

  it("报备信息配成 JSON 数组也能认，配坏了就当没配（资金链路不抛异常）", () => {
    process.env.ALIPAY_APP_ID = "2021000000000000"
    process.env.ALIPAY_PRIVATE_KEY = "dummy"
    process.env.ALIPAY_PUBLIC_KEY = "dummy"
    process.env.ALIPAY_TRANSFER_SCENE_REPORT_INFOS = '[{"info_type":"a","info_content":"b"}]'
    expect(getAlipayPayoutConfig()?.reportInfos).toEqual([{ info_type: "a", info_content: "b" }])

    process.env.ALIPAY_TRANSFER_SCENE_REPORT_INFOS = "{不是 JSON"
    expect(getAlipayPayoutConfig()?.reportInfos).toBeNull()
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

  it("通道开放口径：模式决定开放哪些通道，review 两个都开放但不自动出款", () => {
    // review：两个通道都不能自动出款，但**都能落单**由运营线下转账 ——
    // 这里若关掉，冷启动期用户一笔都提不出来。
    expect(modeOpensChannel("review", "alipay")).toBe(true)
    expect(modeOpensChannel("review", "wechat")).toBe(true)
    expect(payoutModeAllows("alipay")).toBe(false)

    // 三个业务状态：只接微信 / 只接支付宝 / 两个都接
    expect(modeOpensChannel("wechat", "wechat")).toBe(true)
    expect(modeOpensChannel("wechat", "alipay")).toBe(false)
    expect(modeOpensChannel("alipay", "alipay")).toBe(true)
    expect(modeOpensChannel("alipay", "wechat")).toBe(false)
    expect(modeOpensChannel("both", "alipay")).toBe(true)
    expect(modeOpensChannel("both", "wechat")).toBe(true)
  })

  it("loadChannelConfig 的出款开关只由 PAYOUT_MODE 推导，废弃开关被忽略", () => {
    // 单一真相：一个开关切换三档
    expect(loadChannelConfig({ PAYOUT_MODE: "wechat" })).toMatchObject({
      payoutWechatEnabled: true,
      payoutAlipayEnabled: false,
    })
    expect(loadChannelConfig({ PAYOUT_MODE: "alipay" })).toMatchObject({
      payoutWechatEnabled: false,
      payoutAlipayEnabled: true,
    })
    expect(loadChannelConfig({ PAYOUT_MODE: "both" })).toMatchObject({
      payoutWechatEnabled: true,
      payoutAlipayEnabled: true,
    })
    // 未设 / 拼错一律回落 review：两个都能申请，但都不自动出款
    expect(loadChannelConfig({})).toMatchObject({
      payoutWechatEnabled: true,
      payoutAlipayEnabled: true,
    })
    expect(loadChannelConfig({ PAYOUT_MODE: "wechatpay" })).toMatchObject({
      payoutWechatEnabled: true,
      payoutAlipayEnabled: true,
    })

    /**
     * 废弃开关必须被**忽略**。它们曾经是第二套真相，任意组合都能构造出矛盾态：
     * `PAYOUT_MODE=wechat` + `PAYOUT_ALIPAY_ENABLED=true` → 支付宝能落单、占用佣金，
     * 但审核和批量任务都把它挡成 manual，用户看到「已提交」而钱永远不发。
     */
    expect(loadChannelConfig({ PAYOUT_MODE: "wechat", PAYOUT_ALIPAY_ENABLED: "true" })).toMatchObject({
      payoutAlipayEnabled: false,
    })
    expect(loadChannelConfig({ PAYOUT_MODE: "both", PAYOUT_ALIPAY_ENABLED: "false" })).toMatchObject({
      payoutAlipayEnabled: true,
    })
  })
})

describe("支付宝额度是独立一本账", () => {
  it("默认值按支付宝开通后的实测限额（¥5,000 / ¥10,000 / ¥50,000）", () => {
    const alipay = withdrawLimits("alipay")
    expect(alipay.maxFen).toBe(500000)
    expect(alipay.dailyMaxFen).toBe(1000000)
    expect(alipay.merchantDailyMaxFen).toBe(5000000)
    expect(alipay.autoApproveFen).toBe(alipay.dailyMaxFen)
    // 微信仍是 ¥200 / ¥2,000 / ¥50,000
    const wechat = withdrawLimits("wechat")
    expect(wechat.maxFen).toBe(20000)
    expect(wechat.dailyMaxFen).toBe(200000)
  })

  it("单用户日额度必须低于商户日池子，避免一个人抽干当天额度", () => {
    const alipay = withdrawLimits("alipay")
    expect(alipay.dailyMaxFen).toBeLessThan(alipay.merchantDailyMaxFen)
    // 支付宝单笔能覆盖最典型的佣金（¥699 × 50% = ¥349.5），不应触发拆单
    expect(alipay.maxFen).toBeGreaterThan(34950)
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
