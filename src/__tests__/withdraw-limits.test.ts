/**
 * 提现额度配置的默认值与三道闸口（2026-11「即日结」契约）。
 *
 * 为什么单独测这个：`autoApproveFen` 默认值从 0（全人工）改成「单笔上限」，
 * 是「当日可提、即日结」能成立的前提之一。它藏在 env 读取里，界面和路由都不会
 * 直接报错，一旦被改回 0，线上表现是「用户提交后一直停在审核中」——
 * 没有异常、没有告警，只有客诉。所以用测试把这个默认值钉住。
 *
 * 后半段守的是**微信商家转账的真实通道规则**（2026-11 生产商户号实测）：
 *   ① 单笔 ¥200   —— 固定上限，无提额途径
 *   ② 单用户单日 ¥2,000
 *   ③ 商户单日 ¥50,000（所有用户共享）
 * 数字写错一位，要么让用户白等（比通道更严），要么在微信侧被拒（比通道更松）。
 */
import { describe, it, expect, afterEach, beforeEach } from "vitest"
import { limitsView, withdrawHeadroom, withdrawLimits, type WithdrawLimits } from "@/lib/payout/config"
import { WITHDRAW_MIN_FEN } from "@/lib/partner-rules"

const ENV_KEYS = [
  "WITHDRAW_MAX_FEN",
  "WITHDRAW_DAILY_MAX_FEN",
  "WITHDRAW_MERCHANT_DAILY_MAX_FEN",
  "WITHDRAW_AUTO_APPROVE_FEN",
  "PAYOUT_MODE",
] as const

const PREV: Record<string, string | undefined> = {}

beforeEach(() => {
  for (const k of ENV_KEYS) PREV[k] = process.env[k]
})

afterEach(() => {
  for (const k of ENV_KEYS) {
    if (PREV[k] === undefined) delete process.env[k]
    else process.env[k] = PREV[k]
  }
})

/** 只关心三道闸口时用的显式 limits，避免被运行环境里的 env 干扰。 */
function gates(over: Partial<WithdrawLimits> = {}): WithdrawLimits {
  return {
    maxFen: 20000,
    dailyMaxFen: 200000,
    merchantDailyMaxFen: 5000000,
    autoApproveFen: 20000,
    ...over,
  }
}

describe("提现金额最低门槛", () => {
  it("最低提现金额为 10 元（1000 分）", () => {
    expect(WITHDRAW_MIN_FEN).toBe(1000)
  })
})

describe("提现额度默认值", () => {
  it("未配置时自动审核阈值 = 单用户单日上限（大额提现也不会掉进人工审核）", () => {
    delete process.env.WITHDRAW_AUTO_APPROVE_FEN
    const limits = withdrawLimits()
    // 提现单可以超过单笔 ¥200（超出自动拆单），阈值若停在 200 会破坏「当日结」
    expect(limits.autoApproveFen).toBe(limits.dailyMaxFen)
    expect(limits.autoApproveFen).toBe(200000)
  })

  it("显式设 0 可恢复逐笔人工审核（风控/对账时的退路）", () => {
    process.env.WITHDRAW_AUTO_APPROVE_FEN = "0"
    expect(withdrawLimits().autoApproveFen).toBe(0)
  })

  it("三道闸口的默认值与微信通道一致：200 / 2000 / 50000", () => {
    for (const k of ENV_KEYS) delete process.env[k]
    const l = withdrawLimits()
    expect(l.maxFen).toBe(20000) // ¥200，固定上限，无提额途径
    expect(l.dailyMaxFen).toBe(200000) // ¥2,000 单用户单日（不是 ¥200）
    expect(l.merchantDailyMaxFen).toBe(5000000) // ¥50,000 商户单日总额
  })

  it("env 可覆盖，非法值回落到默认", () => {
    process.env.WITHDRAW_DAILY_MAX_FEN = "300000"
    expect(withdrawLimits().dailyMaxFen).toBe(300000)

    process.env.WITHDRAW_DAILY_MAX_FEN = "not-a-number"
    expect(withdrawLimits().dailyMaxFen).toBe(200000)

    process.env.WITHDRAW_MERCHANT_DAILY_MAX_FEN = "-1"
    expect(withdrawLimits().merchantDailyMaxFen).toBe(5000000)
  })
})

describe("withdrawHeadroom：三闸口取最小", () => {
  it("两项日额度都充裕时可提到单人单日上限（不再卡单笔 ¥200）", () => {
    // 单笔 ¥200 只约束每张转账单，提现单可以更大 —— 超出部分由拆单解决
    expect(withdrawHeadroom({ limits: gates(), userUsedFen: 0, merchantUsedFen: 0 })).toEqual({
      capFen: 200000,
      limitedBy: "user_daily",
    })
  })

  it("用户今日剩得比单笔上限少时，换成用户日额度", () => {
    // 单用户单日 ¥2,000，已提 ¥1,990 → 只剩 ¥10
    expect(withdrawHeadroom({ limits: gates(), userUsedFen: 199000, merchantUsedFen: 0 })).toEqual({
      capFen: 1000,
      limitedBy: "user_daily",
    })
  })

  it("用户额度用尽时 cap 为 0，且归因到用户自己", () => {
    const h = withdrawHeadroom({ limits: gates(), userUsedFen: 200000, merchantUsedFen: 0 })
    expect(h.capFen).toBe(0)
    expect(h.limitedBy).toBe("user_daily")
  })

  it("商户池子见底时归因到平台，而不是让用户以为是自己被限", () => {
    // 商户单日 ¥50,000，已出 ¥49,900 → 只剩 ¥100
    expect(withdrawHeadroom({ limits: gates(), userUsedFen: 0, merchantUsedFen: 4990000 })).toEqual({
      capFen: 10000,
      limitedBy: "merchant_daily",
    })
  })

  it("商户池子耗尽时 cap 为 0", () => {
    const h = withdrawHeadroom({ limits: gates(), userUsedFen: 0, merchantUsedFen: 5000000 })
    expect(h.capFen).toBe(0)
    expect(h.limitedBy).toBe("merchant_daily")
  })

  it("两边同时见底时优先报用户日额度（更可行动：等明天即可）", () => {
    const h = withdrawHeadroom({ limits: gates(), userUsedFen: 200000, merchantUsedFen: 5000000 })
    expect(h.capFen).toBe(0)
    expect(h.limitedBy).toBe("user_daily")
  })

  it("用户与商户剩余都小于单笔上限时，取更小的那个并各自归因", () => {
    // 用户剩 ¥80（2000-1920）、商户剩 ¥500 → 真正能提 ¥80
    expect(withdrawHeadroom({ limits: gates(), userUsedFen: 192000, merchantUsedFen: 4950000 })).toEqual({
      capFen: 8000,
      limitedBy: "user_daily",
    })
    // 用户剩 ¥500（2000-1500）、商户剩 ¥80 → 只能提 ¥80，且这是平台的锅
    expect(withdrawHeadroom({ limits: gates(), userUsedFen: 150000, merchantUsedFen: 4992000 })).toEqual({
      capFen: 8000,
      limitedBy: "merchant_daily",
    })
  })

  it("单笔 ¥200 不参与提现总额计算（它只约束拆出来的每一笔）", () => {
    const h = withdrawHeadroom({
      limits: gates({ maxFen: 20000, dailyMaxFen: 10000000, merchantDailyMaxFen: 100000000 }),
      userUsedFen: 0,
      merchantUsedFen: 0,
    })
    // 不是 20000（单笔上限），而是日上限 10000000
    expect(h).toEqual({ capFen: 10000000, limitedBy: "user_daily" })
  })
})

describe("limitsView：下发给前端的额度快照", () => {
  it("remainingTodayFen 已扣掉用户与商户两侧已用额度", () => {
    for (const k of ENV_KEYS) delete process.env[k]
    const view = limitsView({ userUsedFen: 0, merchantUsedFen: 4999500 })
    expect(view.remainingTodayFen).toBe(500) // 商户只剩 ¥5
    expect(view.limitedBy).toBe("merchant_daily")
    expect(view.maxFen).toBe(20000) // 仍透出「每笔上限」，前端用它算会分几笔
    expect(view.dailyMaxFen).toBe(200000)
    expect(view.mode).toBe("review")
  })

  it("PAYOUT_MODE=wechat 时如实透出（前端据此调整「当日发起转账」措辞）", () => {
    process.env.PAYOUT_MODE = "wechat"
    expect(limitsView({ userUsedFen: 0, merchantUsedFen: 0 }).mode).toBe("wechat")
  })
})
