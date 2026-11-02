/**
 * 孵化间的**成本与预算**口径（纯函数，客户端可 import）。
 *
 * 设计稿 §6：「每个项目有 token 预算上限，超了必须人工确认才能继续」。
 * 判定必须能单测 —— 这条闸一旦算错，要么白烧钱（永远判"没超"），
 * 要么把正常用户挡在外面（永远判"超了"）。
 */

/** 单个项目的 token 预算（输入 + 输出合计）。可用环境变量覆盖。 */
export const DEFAULT_STUDIO_TOKEN_BUDGET = 200_000

export interface StudioUsage {
  /** 累计模型调用次数 */
  calls: number
  tokensIn: number
  tokensOut: number
}

export type BudgetState = "ok" | "near" | "exceeded"

/**
 * 预算状态。
 *
 * 分三档而不是两档：`near`（≥80%）用来在 UI 上提前提示，
 * 而不是等用户点到 409 才知道。`exceeded` 才真正需要二次确认。
 */
export function budgetState(used: number, budget: number): BudgetState {
  if (budget <= 0) return "ok" // 配成 0 视为"不限"，避免把所有人挡死
  if (used >= budget) return "exceeded"
  if (used >= budget * 0.8) return "near"
  return "ok"
}

/** 1.2k / 3.4万 这类紧凑写法，给按钮和卡片用。 */
export function formatTokens(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return "0"
  if (n < 1000) return String(Math.round(n))
  if (n < 10_000) return `${(n / 1000).toFixed(1)}k`
  if (n < 1_000_000) return `${Math.round(n / 1000)}k`
  return `${(n / 1_000_000).toFixed(1)}M`
}

/** 一行摘要：`AI 3 次 · 12.4k tokens · 预算 200k`。 */
export function usageSummary(usage: StudioUsage, budget: number): string {
  const total = usage.tokensIn + usage.tokensOut
  return `AI ${usage.calls} 次 · ${formatTokens(total)} tokens · 预算 ${formatTokens(budget)}`
}

/** 预算剩余（不会为负，便于 UI 显示）。 */
export function remainingTokens(usage: StudioUsage, budget: number): number {
  if (budget <= 0) return Number.POSITIVE_INFINITY
  return Math.max(0, budget - (usage.tokensIn + usage.tokensOut))
}

/**
 * 一次 AI 调用是否值得为"超预算"再问一遍用户。
 *
 * 免费动作（查词库、拆长句、合碎句）永远不需要 —— 它们不花 token，
 * 拿预算去挡它们只会让用户莫名其妙。
 */
export function needsBudgetConfirm(action: string, state: BudgetState): boolean {
  const paid = action === "ai"
  return paid && state === "exceeded"
}
