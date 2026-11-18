/**
 * 服务端渠道开关与结算配置。
 *
 * 本模块只负责读取并解析环境变量，不在导入时缓存 process.env，便于测试及运行时配置注入。
 * 不要在客户端组件中导入，避免把服务端配置边界带入浏览器 bundle。
 */

import { modeOpensChannel, payoutMode } from "@/lib/payout/config"

/**
 * 结算模式（2026-11-18 用户实测「审核通过后钱没到」后补上的第二档）。
 *
 *   · `t_plus_1`（默认）—— 申请只落单、等审核；审核通过只签字，
 *     真正的转账由每小时 :07 的批次任务按 `payout_batch_date` 执行（T+1 起）。
 *   · `instant` —— 审核通过**当场**发起转账（支付宝单笔转账 / 微信商家转账），
 *     成功后单据直接 completed；失败按原有逻辑回滚。适合「申请 → 后台审核 → 立刻到账」。
 *
 * 默认仍是 `t_plus_1`：钱的事情宁慢勿错，要即时出款必须显式配置。
 */
export type PayoutSettlementMode = "instant" | "t_plus_1"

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

/**
 * 解析结算模式。默认 `t_plus_1`（钱宁慢勿错）；只有显式写 `instant` 才开即时出款。
 * 历史 bug 提醒：这里曾经两个分支都返回 `t_plus_1`，导致「即时模式」永远进不去，
 * 后台点「通过审核」只签字不转账、用户以为丢了钱。
 */
export function parseSettlementMode(raw: string | undefined): PayoutSettlementMode {
  return raw?.trim().toLowerCase() === "instant" ? "instant" : "t_plus_1"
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
