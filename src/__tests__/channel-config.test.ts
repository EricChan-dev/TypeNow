import { describe, expect, it } from "vitest"
import {
  DEFAULT_CHANNEL_CONFIG,
  loadChannelConfig,
  parseBooleanEnv,
  parseCutoffHour,
  parseSettlementMode,
  type ChannelConfig,
} from "@/lib/channel-config"

describe("channel config", () => {
  it("uses the requested safe defaults when env is absent", () => {
    expect(loadChannelConfig({})).toEqual(DEFAULT_CHANNEL_CONFIG)
    expect(DEFAULT_CHANNEL_CONFIG).toEqual({
      paymentWechatEnabled: true,
      paymentAlipayEnabled: false,
      payoutWechatEnabled: true,
      payoutAlipayEnabled: false,
      payoutSettlementMode: "t_plus_1",
      payoutCutoffHour: 23,
    } satisfies ChannelConfig)
  })

  it("parses explicit boolean overrides without truthy string surprises", () => {
    expect(parseBooleanEnv("false", true)).toBe(false)
    expect(parseBooleanEnv("0", true)).toBe(false)
    expect(parseBooleanEnv("true", false)).toBe(true)
    expect(parseBooleanEnv("1", false)).toBe(true)
    expect(parseBooleanEnv("unexpected", true)).toBe(true)
    expect(loadChannelConfig({ PAYMENT_WECHAT_ENABLED: "false", PAYMENT_ALIPAY_ENABLED: "true" })).toMatchObject({
      paymentWechatEnabled: false,
      paymentAlipayEnabled: true,
    })
  })

  it("accepts only t_plus_1 settlement mode and keeps invalid values safe", () => {
    expect(parseSettlementMode("t_plus_1")).toBe("t_plus_1")
    expect(parseSettlementMode("same_day")).toBe("t_plus_1")
    expect(loadChannelConfig({ PAYOUT_SETTLEMENT_MODE: "invalid" }).payoutSettlementMode).toBe("t_plus_1")
  })

  it("accepts cutoff hours from 0 through 23 and falls back for invalid input", () => {
    expect(parseCutoffHour("0")).toBe(0)
    expect(parseCutoffHour("23")).toBe(23)
    expect(parseCutoffHour("24")).toBe(23)
    expect(parseCutoffHour("-1")).toBe(23)
    expect(parseCutoffHour("23.5")).toBe(23)
    expect(loadChannelConfig({ PAYOUT_CUTOFF_HOUR: "8" }).payoutCutoffHour).toBe(8)
  })
})
