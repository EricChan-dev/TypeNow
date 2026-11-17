/**
 * 服务端渠道开关与结算配置。
 *
 * 本模块只负责读取并解析环境变量，不在导入时缓存 process.env，便于测试及运行时配置注入。
 * 不要在客户端组件中导入，避免把服务端配置边界带入浏览器 bundle。
 */

export type PayoutSettlementMode = "t_plus_1"

export interface ChannelConfig {
  paymentWechatEnabled: boolean
  paymentAlipayEnabled: boolean
  payoutWechatEnabled: boolean
  payoutAlipayEnabled: boolean
  payoutSettlementMode: PayoutSettlementMode
  /** 上海时间的截止小时，取值 0–23。 */
  payoutCutoffHour: number
}

export type ChannelConfigEnv = Readonly<Record<string, string | undefined>>

/**
 * 默认值口径（2026-11-19，用户 m00289）：
 *   微信支付、支付宝支付**都已打通**，收银台两个都开；
 *   转账（出款）以支付宝为准，所以支付宝出款也默认开 —— 真正决定「钱会不会
 *   自动出去」的是 `PAYOUT_MODE`（默认 review = 只落单不转账），不是这里的开关。
 */
export const DEFAULT_CHANNEL_CONFIG: ChannelConfig = {
  paymentWechatEnabled: true,
  paymentAlipayEnabled: true,
  payoutWechatEnabled: true,
  payoutAlipayEnabled: true,
  payoutSettlementMode: "t_plus_1",
  payoutCutoffHour: 23,
}

/** 严格解析布尔环境变量；未知值回落到调用方给定的安全默认值。 */
export function parseBooleanEnv(raw: string | undefined, fallback: boolean): boolean {
  if (raw === undefined) return fallback
  const value = raw.trim().toLowerCase()
  if (value === "true" || value === "1") return true
  if (value === "false" || value === "0") return false
  return fallback
}

/** 目前仅开放 T+1，未知模式不得意外切换为即时出款。 */
export function parseSettlementMode(raw: string | undefined): PayoutSettlementMode {
  return raw?.trim().toLowerCase() === "t_plus_1" ? "t_plus_1" : "t_plus_1"
}

/** 解析上海时间截止小时；非法、非整数或越界值回落为 23 点。 */
export function parseCutoffHour(raw: string | undefined, fallback = DEFAULT_CHANNEL_CONFIG.payoutCutoffHour): number {
  if (raw === undefined || raw.trim() === "") return fallback
  const value = Number(raw.trim())
  return Number.isInteger(value) && value >= 0 && value <= 23 ? value : fallback
}

export function loadChannelConfig(env: ChannelConfigEnv = process.env): ChannelConfig {
  return {
    paymentWechatEnabled: parseBooleanEnv(env.PAYMENT_WECHAT_ENABLED, DEFAULT_CHANNEL_CONFIG.paymentWechatEnabled),
    paymentAlipayEnabled: parseBooleanEnv(env.PAYMENT_ALIPAY_ENABLED, DEFAULT_CHANNEL_CONFIG.paymentAlipayEnabled),
    payoutWechatEnabled: parseBooleanEnv(env.PAYOUT_WECHAT_ENABLED, DEFAULT_CHANNEL_CONFIG.payoutWechatEnabled),
    payoutAlipayEnabled: parseBooleanEnv(env.PAYOUT_ALIPAY_ENABLED, DEFAULT_CHANNEL_CONFIG.payoutAlipayEnabled),
    payoutSettlementMode: parseSettlementMode(env.PAYOUT_SETTLEMENT_MODE),
    payoutCutoffHour: parseCutoffHour(env.PAYOUT_CUTOFF_HOUR),
  }
}
