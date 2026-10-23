/**
 * 提现额度与出款模式的配置（**服务端专用**，不要 import 到客户端组件）。
 *
 * 为什么单独一个模块：这些数字同时被三处使用 ——
 *   · `api/partner/withdraw`（下单时的额度校验）
 *   · `api/partner/dashboard`（推广中心展示"今日还能提多少"）
 *   · `api/internal/payout-batch`（批量出款时的兜底校验）
 * 如果每处各读一次 env，迟早出现"界面说能提、接口说不能提"的漂移。
 *
 * 这些值来自微信支付对**个体工商户**的默认限制（2026 年新版商家转账）：
 *   单笔 200 元、单用户单日 200 元、单日 5000 元、单月 10 万元（不可提额）。
 * 提额通过后，把 env 调大即可，不需要改代码。
 *
 * `PAYOUT_MODE` 决定钱怎么出去：
 *   · `review`（默认）—— 只落单、只保留审核记录，不调微信；由管理员线下打款后
 *     再标记完成。商家转账权限还没开通时，应使用这个模式。
 *   · `wechat` —— 审核通过时立即调用微信商家转账（2026-11 起额度内自动审核，
 *     即「申请即发起」）；`/api/internal/payout-batch` 仅为当时未能发起的单子
 *     提供每小时的兜底重试与查单收口。
 */
export type PayoutMode = "review" | "wechat"

function intEnv(name: string, fallback: number): number {
  const raw = process.env[name]
  if (!raw) return fallback
  const n = Number(raw)
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : fallback
}

export function payoutMode(): PayoutMode {
  return process.env.PAYOUT_MODE === "wechat" ? "wechat" : "review"
}

export interface WithdrawLimits {
  /** 单笔上限（分）。个体工商户默认 200 元。 */
  maxFen: number
  /** 单用户单日上限（分）。默认 200 元。 */
  dailyMaxFen: number
  /**
   * 自动审核阈值（分）：不超过该金额的提现创建时直接标记为「已审核」。
   * 2026-11 起默认 = 单笔上限，即**额度内全部自动审核**，配合「即日结」；
   * 设 `WITHDRAW_AUTO_APPROVE_FEN=0` 可恢复逐笔人工审核（风控或对账需要时）。
   */
  autoApproveFen: number
}

export function withdrawLimits(): WithdrawLimits {
  const maxFen = intEnv("WITHDRAW_MAX_FEN", 20000)
  return {
    maxFen,
    dailyMaxFen: intEnv("WITHDRAW_DAILY_MAX_FEN", 20000),
    // 自动审核阈值跟单笔上限走：提现接口本来就卡着单笔/单日额度，
    // 再叠一层人工审核只会把「即日结」拖成 T+1。
    autoApproveFen: intEnv("WITHDRAW_AUTO_APPROVE_FEN", maxFen),
  }
}

/** 给前端展示的额度快照（不含任何内部阈值语义）。 */
export interface WithdrawLimitsView {
  mode: PayoutMode
  maxFen: number
  dailyMaxFen: number
  /** 今日还可提现的额度（分），已扣掉今天已提交的 pending/processing/completed */
  remainingTodayFen: number
}

export function limitsView(remainingTodayFen: number): WithdrawLimitsView {
  const l = withdrawLimits()
  return {
    mode: payoutMode(),
    maxFen: l.maxFen,
    dailyMaxFen: l.dailyMaxFen,
    remainingTodayFen: Math.max(0, Math.min(remainingTodayFen, l.dailyMaxFen)),
  }
}
