/**
 * 服务端渠道开关与结算配置。
 *
 * 本模块只负责读取并解析环境变量，不在导入时缓存 process.env，便于测试及运行时配置注入。
 * 不要在客户端组件中导入，避免把服务端配置边界带入浏览器 bundle。
 */

import { modeOpensChannel, payoutMode } from "@/lib/payout/config"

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
 *   微信支付、支付宝支付**都已打通**，收银台两个都开。
 *
 * 注意 `payoutWechatEnabled` / `payoutAlipayEnabled` 在 `loadChannelConfig()` 里
 * **不再读 env**，而是从 `PAYOUT_MODE` 单一推导（见下方注释）。这里保留字段
 * 只是为了类型形状与调用方兼容，实际生效值以 `loadChannelConfig()` 的返回为准。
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
  /**
   * 出款通道开关**只由 `PAYOUT_MODE` 推导**，不再读 `PAYOUT_WECHAT_ENABLED` /
   * `PAYOUT_ALIPAY_ENABLED`（2026-11 用户口径：「微信和支付宝都要接，只通过开关切换」）。
   *
   * 为什么废弃那两个开关：它们和 `PAYOUT_MODE` 是两套独立真相，任意组合都能构造出
   * 矛盾态 —— 最典型的是 `PAYOUT_MODE=wechat` + `PAYOUT_ALIPAY_ENABLED=true`：
   * 支付宝能落单、佣金被占用，但审核路由和批量任务都会把它挡成 `manual`，
   * 用户看到「已提交」，钱永远不发出去。2026-11 为这个组合专门打过补丁，
   * 现在从源头消掉：只留一个开关，矛盾态不可构造。
   *
   * 三档业务口径：
   *   `PAYOUT_MODE=wechat` → 只开微信｜`alipay` → 只开支付宝｜`both` → 两个都开
   *   （`review` 是安全档位：两个都能申请但不自动出款，线下打款后标记完成）
   */
  const mode = payoutMode(env)
  return {
    paymentWechatEnabled: parseBooleanEnv(env.PAYMENT_WECHAT_ENABLED, DEFAULT_CHANNEL_CONFIG.paymentWechatEnabled),
    paymentAlipayEnabled: parseBooleanEnv(env.PAYMENT_ALIPAY_ENABLED, DEFAULT_CHANNEL_CONFIG.paymentAlipayEnabled),
    payoutWechatEnabled: modeOpensChannel(mode, "wechat"),
    payoutAlipayEnabled: modeOpensChannel(mode, "alipay"),
    payoutSettlementMode: parseSettlementMode(env.PAYOUT_SETTLEMENT_MODE),
    payoutCutoffHour: parseCutoffHour(env.PAYOUT_CUTOFF_HOUR),
  }
}
