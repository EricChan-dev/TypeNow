import { randomUUID } from "node:crypto"
import { eq, sql } from "drizzle-orm"
import { db } from "@/lib/db"
import { incubatorJobs } from "@/lib/db/schema"
import {
  budgetState,
  DEFAULT_STUDIO_TOKEN_BUDGET,
  type BudgetState,
  type StudioUsage,
} from "@/lib/studio-cost"

/**
 * 孵化间：按步记账与预算闸（服务端）。
 *
 * 为什么单独一个模块而不是塞进路由：建项目、AI 修复、将来的转写三条链路都要
 * 「开始记账 → 累计 token → 收尾」，各写一遍必然出现"某条链路忘了收尾"，
 * 于是 jobs 表里留下一堆永远 running 的行 —— 那种数据比没有更糟（预算会算错）。
 */

/** 项目累计用量（跨全部步骤）。 */
export async function projectUsage(projectId: string): Promise<StudioUsage> {
  if (!db) return { calls: 0, tokensIn: 0, tokensOut: 0 }
  const [row] = await db
    .select({
      calls: sql<number>`coalesce(sum(${incubatorJobs.llmCalls}), 0)`,
      tokensIn: sql<number>`coalesce(sum(${incubatorJobs.tokensIn}), 0)`,
      tokensOut: sql<number>`coalesce(sum(${incubatorJobs.tokensOut}), 0)`,
    })
    .from(incubatorJobs)
    .where(eq(incubatorJobs.projectId, projectId))
  return {
    calls: Number(row?.calls ?? 0),
    tokensIn: Number(row?.tokensIn ?? 0),
    tokensOut: Number(row?.tokensOut ?? 0),
  }
}

/** 预算上限（环境变量可覆盖；非法值回落默认）。 */
export function studioTokenBudget(): number {
  const raw = Number(process.env.STUDIO_TOKEN_BUDGET)
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : DEFAULT_STUDIO_TOKEN_BUDGET
}

/** 项目的预算状态。 */
export async function projectBudget(projectId: string): Promise<{
  usage: StudioUsage
  budget: number
  state: BudgetState
}> {
  const usage = await projectUsage(projectId)
  const budget = studioTokenBudget()
  return { usage, budget, state: budgetState(usage.tokensIn + usage.tokensOut, budget) }
}

/**
 * 开一次记账，返回 job id（收尾时用）。
 *
 * 记账本身失败**不能阻断业务**：拿不到 job id 就返回 null，调用方照常跑，
 * 只是这一笔不进流水。理由与 `recordAiUsage` 一致 —— 成本审计比用户正在做的事次要。
 */
export async function startJob(
  projectId: string,
  step: "parse" | "repair" | "transcribe" | "align" | "publish",
): Promise<string | null> {
  if (!db) return null
  try {
    // id 在应用侧生成：表的默认值是 `(UUID())`，而 drizzle 的 `$returningId`
    // 只对自增主键有效。与后台建课、笔记一致，日志里也能直接对上。
    const id = randomUUID()
    await db.insert(incubatorJobs).values({ id, projectId, step, status: "running" })
    return id
  } catch (err) {
    console.error("startJob 失败（不影响主流程）:", err)
    return null
  }
}

export interface JobResult {
  llmCalls: number
  tokensIn: number
  tokensOut: number
  cachedTokens?: number
  error?: string
}

/** 收尾记账（成败都要调；失败时写 error 便于排查）。 */
export async function finishJob(jobId: string | null, result: JobResult): Promise<void> {
  if (!db || !jobId) return
  try {
    await db
      .update(incubatorJobs)
      .set({
        status: result.error ? "failed" : "ok",
        llmCalls: result.llmCalls,
        tokensIn: result.tokensIn,
        tokensOut: result.tokensOut,
        cachedTokens: result.cachedTokens ?? 0,
        error: result.error ? result.error.slice(0, 500) : null,
        finishedAt: new Date(),
      })
      .where(eq(incubatorJobs.id, jobId))
  } catch (err) {
    console.error("finishJob 失败（不影响主流程）:", err)
  }
}

/** 累计 token 用量的小工具：给 llmCall 的 onUsage 回调直接用。 */
export function usageAccumulator() {
  const acc = { calls: 0, tokensIn: 0, tokensOut: 0, cachedTokens: 0 }
  return {
    onUsage(usage: { promptTokens: number; completionTokens: number; cachedTokens: number }) {
      acc.calls += 1
      acc.tokensIn += usage.promptTokens
      acc.tokensOut += usage.completionTokens
      acc.cachedTokens += usage.cachedTokens
    },
    get result(): JobResult {
      // 内部用 calls 记账，对外用 llmCalls（与 incubator_jobs 列名一致）
      const { calls, ...rest } = acc
      return { llmCalls: calls, ...rest }
    },
  }
}
