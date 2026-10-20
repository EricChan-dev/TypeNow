/**
 * AI 成本看板聚合接口。
 *
 * 读 lib/ai-cost 的价目在服务端算好成本，页面不做估算逻辑 —— 两边共享
 * 同一份定义，价目调整后无需改前端。
 *
 * 时间范围与其它后台列表共用 admin-range 的定义（近一周等滚动窗口），
 * 否则「近一周」在不同页面指向不同区间。口径与 audit-logs 相同：
 * 无 range 参数 = 不做时间过滤（埋点刚上线时数据本来就少）。
 */

import { NextResponse } from "next/server"
import { and, gte, lte, sql } from "drizzle-orm"
import { db } from "@/lib/db"
import { aiUsageLog } from "@/lib/db/schema"
import { requireAdmin } from "@/lib/admin-auth"
import { parseRangeQuery, resolveRange } from "@/lib/admin-range"
import {
  estimateCallCostYuan,
  modelPrice,
  type AiCostByDay,
  type AiCostByFeature,
  type AiCostByModel,
  type AiCostResponse,
} from "@/lib/ai-cost"

export async function GET(request: Request) {
  const auth = await requireAdmin()
  if (auth instanceof NextResponse) return auth
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const rangeQuery = parseRangeQuery(new URL(request.url).searchParams)
  const range = rangeQuery ? resolveRange(rangeQuery) : null
  const from = range?.start ?? null
  const to = range?.end ?? null

  const conds = []
  if (from) conds.push(gte(aiUsageLog.createdAt, from))
  if (to) conds.push(lte(aiUsageLog.createdAt, to))
  const where = conds.length > 0 ? and(...conds) : undefined

  // mysql2 的 COUNT/SUM 走 BIGINT 会回字符串：一律 Number() 收口（与 dashboard 同约定）
  const n = (v: unknown) => Number(v ?? 0)

  const dayExpr = sql<string>`DATE(${aiUsageLog.createdAt})`

  const [totalsRows, featureModelRows, featureLatencyRows, dayRows, modelRows] = await Promise.all([
    db
      .select({
        calls: sql<number>`COUNT(*)`,
        errors: sql<number>`SUM(CASE WHEN ${aiUsageLog.ok} = 0 THEN 1 ELSE 0 END)`,
        promptTokens: sql<number>`COALESCE(SUM(${aiUsageLog.promptTokens}), 0)`,
        completionTokens: sql<number>`COALESCE(SUM(${aiUsageLog.completionTokens}), 0)`,
        cacheHitTokens: sql<number>`COALESCE(SUM(${aiUsageLog.cacheHitTokens}), 0)`,
        avgLatencyMs: sql<number | null>`AVG(${aiUsageLog.latencyMs})`,
      })
      .from(aiUsageLog)
      .where(where),
    // feature × model 两维一起分组：成本必须按实际模型计价（自定义路由
    // 未定价 = 0），只按 feature 分组再套单一价格会把混跑的模型算错。
    db
      .select({
        feature: aiUsageLog.feature,
        model: aiUsageLog.model,
        calls: sql<number>`COUNT(*)`,
        errors: sql<number>`SUM(CASE WHEN ${aiUsageLog.ok} = 0 THEN 1 ELSE 0 END)`,
        promptTokens: sql<number>`COALESCE(SUM(${aiUsageLog.promptTokens}), 0)`,
        completionTokens: sql<number>`COALESCE(SUM(${aiUsageLog.completionTokens}), 0)`,
        cacheHitTokens: sql<number>`COALESCE(SUM(${aiUsageLog.cacheHitTokens}), 0)`,
      })
      .from(aiUsageLog)
      .where(where)
      .groupBy(aiUsageLog.feature, aiUsageLog.model),
    db
      .select({
        feature: aiUsageLog.feature,
        avgLatencyMs: sql<number | null>`AVG(${aiUsageLog.latencyMs})`,
      })
      .from(aiUsageLog)
      .where(where)
      .groupBy(aiUsageLog.feature),
    db
      .select({
        day: dayExpr,
        calls: sql<number>`COUNT(*)`,
        promptTokens: sql<number>`COALESCE(SUM(${aiUsageLog.promptTokens}), 0)`,
        completionTokens: sql<number>`COALESCE(SUM(${aiUsageLog.completionTokens}), 0)`,
      })
      .from(aiUsageLog)
      .where(where)
      .groupBy(dayExpr)
      .orderBy(dayExpr),
    db
      .select({
        model: aiUsageLog.model,
        calls: sql<number>`COUNT(*)`,
        promptTokens: sql<number>`COALESCE(SUM(${aiUsageLog.promptTokens}), 0)`,
        completionTokens: sql<number>`COALESCE(SUM(${aiUsageLog.completionTokens}), 0)`,
        cacheHitTokens: sql<number>`COALESCE(SUM(${aiUsageLog.cacheHitTokens}), 0)`,
      })
      .from(aiUsageLog)
      .where(where)
      .groupBy(aiUsageLog.model),
  ])

  // 折叠 feature × model 行：数值累加，成本逐行按真实模型计价
  const byFeatureMap = new Map<string, AiCostByFeature>()
  for (const r of featureModelRows) {
    const acc =
      byFeatureMap.get(r.feature) ??
      ({
        feature: r.feature,
        calls: 0,
        errors: 0,
        promptTokens: 0,
        completionTokens: 0,
        cacheHitTokens: 0,
        costYuan: 0,
        avgLatencyMs: null,
      } satisfies AiCostByFeature)
    acc.calls += n(r.calls)
    acc.errors += n(r.errors)
    acc.promptTokens += n(r.promptTokens)
    acc.completionTokens += n(r.completionTokens)
    acc.cacheHitTokens += n(r.cacheHitTokens)
    acc.costYuan += estimateCallCostYuan(
      r.model,
      n(r.promptTokens),
      n(r.completionTokens),
      n(r.cacheHitTokens),
    )
    byFeatureMap.set(r.feature, acc)
  }
  const latencyByFeature = new Map(featureLatencyRows.map((r) => [r.feature, r.avgLatencyMs]))
  const byFeature = [...byFeatureMap.values()]
    .map((row) => {
      const avg = latencyByFeature.get(row.feature)
      return { ...row, avgLatencyMs: avg === null || avg === undefined ? null : Math.round(n(avg)) }
    })
    // 看板的核心问题就是「哪个功能调用最多」：按 token 总量降序
    .sort((a, b) => b.promptTokens + b.completionTokens - (a.promptTokens + a.completionTokens))

  const byDay: AiCostByDay[] = dayRows.map((r) => ({
    day: r.day,
    calls: n(r.calls),
    promptTokens: n(r.promptTokens),
    completionTokens: n(r.completionTokens),
  }))

  const byModel: AiCostByModel[] = modelRows
    .map((r) => ({
      model: r.model,
      calls: n(r.calls),
      promptTokens: n(r.promptTokens),
      completionTokens: n(r.completionTokens),
      costYuan: estimateCallCostYuan(r.model, n(r.promptTokens), n(r.completionTokens), n(r.cacheHitTokens)),
      priced: modelPrice(r.model) !== null,
    }))
    .sort((a, b) => b.promptTokens + b.completionTokens - (a.promptTokens + a.completionTokens))

  const totalsRow = totalsRows[0]
  const body: AiCostResponse = {
    totals: {
      calls: n(totalsRow?.calls),
      errors: n(totalsRow?.errors),
      promptTokens: n(totalsRow?.promptTokens),
      completionTokens: n(totalsRow?.completionTokens),
      cacheHitTokens: n(totalsRow?.cacheHitTokens),
      // 总成本 = 各模型成本之和（与 byFeature/byModel 同一计价口径）
      costYuan: byModel.reduce((sum, m) => sum + m.costYuan, 0),
      avgLatencyMs:
        totalsRow?.avgLatencyMs === null || totalsRow?.avgLatencyMs === undefined
          ? null
          : Math.round(n(totalsRow.avgLatencyMs)),
    },
    byFeature,
    byDay,
    byModel,
  }

  return NextResponse.json(body)
}
