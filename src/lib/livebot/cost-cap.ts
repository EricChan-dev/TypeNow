import { and, eq, sql } from "drizzle-orm"
import { db } from "@/lib/db"
import { aiUsageLog } from "@/lib/db/schema"
import { estimateCallCostYuan, modelPrice } from "@/lib/ai-cost"
import { toShanghaiDateStr } from "@/lib/practice-stats"

export const LIVEBOT_FEATURE_KEY = "partner_livebot"

/** 单合伙人单日 AI 答疑估算成本硬上限（元，按 DeepSeek 高峰价保守核算；约可支撑 400~500 次短回复） */
export const DEFAULT_USER_DAILY_COST_CAP_YUAN = 0.5
/** 全平台助播单日 AI 答疑总成本硬熔断上限（元） */
export const DEFAULT_GLOBAL_DAILY_COST_CAP_YUAN = 10.0
/** 单合伙人单日最大成功调用次数上限（跨进程重启持久生效） */
export const DEFAULT_USER_DAILY_MAX_CALLS = 300

export interface LivebotUsageBucketRow {
  userId: string | null
  model: string
  calls: number
  promptTokens: number
  completionTokens: number
  cacheHitTokens: number
}

export interface LivebotCostCapConfig {
  userDailyCostCapYuan?: number
  globalDailyCostCapYuan?: number
  userDailyMaxCalls?: number
}

export interface LivebotCostCapResult {
  allowed: boolean
  reason?: "global_cost_cap" | "user_cost_cap" | "user_call_cap"
  userCalls: number
  userCostYuan: number
  globalCostYuan: number
}

function parsePositiveEnv(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback
  const n = Number(raw)
  return Number.isFinite(n) && n > 0 ? n : fallback
}

export function resolveLivebotCostCaps(overrides?: LivebotCostCapConfig): Required<LivebotCostCapConfig> {
  return {
    userDailyCostCapYuan:
      overrides?.userDailyCostCapYuan ??
      parsePositiveEnv(process.env.LIVEBOT_USER_DAILY_COST_CAP_YUAN, DEFAULT_USER_DAILY_COST_CAP_YUAN),
    globalDailyCostCapYuan:
      overrides?.globalDailyCostCapYuan ??
      parsePositiveEnv(process.env.LIVEBOT_GLOBAL_DAILY_COST_CAP_YUAN, DEFAULT_GLOBAL_DAILY_COST_CAP_YUAN),
    userDailyMaxCalls:
      overrides?.userDailyMaxCalls ??
      Math.floor(parsePositiveEnv(process.env.LIVEBOT_USER_DAILY_MAX_CALLS, DEFAULT_USER_DAILY_MAX_CALLS)),
  }
}

/**
 * 纯函数核算当日 AI 成本与次数上限（与 /admin/ai-cost 共享同一套 estimateCallCostYuan 口径）。
 * 若本地自定义路由返回未定价模型名，兜底按 deepseek-flash 单价保守估算，杜绝 0 元绕过封顶。
 */
export function evaluateLivebotCostCap(
  rows: readonly LivebotUsageBucketRow[],
  userId: string,
  overrides?: LivebotCostCapConfig,
): LivebotCostCapResult {
  const caps = resolveLivebotCostCaps(overrides)
  let userCalls = 0
  let userCostYuan = 0
  let globalCostYuan = 0

  for (const row of rows) {
    const pricedModel = modelPrice(row.model) ? row.model : "deepseek-flash"
    const cost = estimateCallCostYuan(
      pricedModel,
      Number(row.promptTokens ?? 0),
      Number(row.completionTokens ?? 0),
      Number(row.cacheHitTokens ?? 0),
    )
    globalCostYuan += cost
    if (row.userId === userId) {
      userCalls += Number(row.calls ?? 0)
      userCostYuan += cost
    }
  }

  if (globalCostYuan >= caps.globalDailyCostCapYuan) {
    return { allowed: false, reason: "global_cost_cap", userCalls, userCostYuan, globalCostYuan }
  }
  if (userCostYuan >= caps.userDailyCostCapYuan) {
    return { allowed: false, reason: "user_cost_cap", userCalls, userCostYuan, globalCostYuan }
  }
  if (userCalls >= caps.userDailyMaxCalls) {
    return { allowed: false, reason: "user_call_cap", userCalls, userCostYuan, globalCostYuan }
  }
  return { allowed: true, userCalls, userCostYuan, globalCostYuan }
}

/**
 * 基于 ai_usage_log 复合索引 idx_ai_usage_feature_created (feature, created_at) 统计上海当日用量与成本。
 */
export async function checkLivebotDailyCostCap(userId: string): Promise<LivebotCostCapResult> {
  if (!db) {
    return { allowed: true, userCalls: 0, userCostYuan: 0, globalCostYuan: 0 }
  }
  const dayStart = `${toShanghaiDateStr()} 00:00:00`
  const rows = await db
    .select({
      userId: aiUsageLog.userId,
      model: aiUsageLog.model,
      calls: sql<number>`COUNT(*)`,
      promptTokens: sql<number>`COALESCE(SUM(${aiUsageLog.promptTokens}), 0)`,
      completionTokens: sql<number>`COALESCE(SUM(${aiUsageLog.completionTokens}), 0)`,
      cacheHitTokens: sql<number>`COALESCE(SUM(${aiUsageLog.cacheHitTokens}), 0)`,
    })
    .from(aiUsageLog)
    .where(
      and(
        eq(aiUsageLog.feature, LIVEBOT_FEATURE_KEY),
        eq(aiUsageLog.ok, 1),
        sql`${aiUsageLog.createdAt} >= ${dayStart}`,
      ),
    )
    .groupBy(aiUsageLog.userId, aiUsageLog.model)

  return evaluateLivebotCostCap(rows, userId)
}
