"use client"

import { useEffect, useState } from "react"
import type { PartnerAnalyticsResponse } from "@/lib/partner-analytics"
import { AnalyticsFilters, transactionLabels, type AnalyticsFilterValue } from "./AnalyticsFilters"
import { AnalyticsSummary } from "./AnalyticsSummary"
import { AnalyticsChart } from "./AnalyticsChart"

const initialFilters: AnalyticsFilterValue = { range: "last30", from: "", to: "", granularity: "day", type: "all" }
interface Result { key: string; data?: PartnerAnalyticsResponse; error?: string }

export function PartnerAnalyticsView() {
  const [filters, setFilters] = useState(initialFilters)
  const [retry, setRetry] = useState(0)
  const [result, setResult] = useState<Result | null>(null)
  const invalidDates = filters.range === "custom" && (!filters.from || !filters.to || filters.from > filters.to)
  const params = new URLSearchParams({ range: filters.range, granularity: filters.granularity, type: filters.type })
  if (filters.range === "custom") { params.set("from", filters.from); params.set("to", filters.to) }
  const query = params.toString()
  const key = `${query}:${retry}`
  useEffect(() => {
    if (invalidDates) return
    const controller = new AbortController()
    fetch(`/api/partner/analytics?${query}`, { signal: controller.signal, cache: "no-store" }).then(async (response) => {
      if (!response.ok) {
        const message = response.status === 401 ? "登录已过期，请重新登录后查看。" : response.status === 403 ? "当前账号暂无推广数据访问权限。" : response.status === 400 ? "日期范围无效：结束日期不能晚于今天，且最多选择 366 天。请调整后重试。" : "数据加载失败，请稍后重试。"
        throw new Error(message)
      }
      return response.json() as Promise<PartnerAnalyticsResponse>
    }).then((data) => {
      if (!controller.signal.aborted) setResult({ key, data })
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) setResult({ key, error: error instanceof Error ? error.message : "数据加载失败，请重试。" })
    })
    return () => controller.abort()
  }, [query, key, invalidDates])

  // 用请求键隔离旧结果，筛选改变的同一帧就不再展示上一组金额。
  const current = result?.key === key ? result : null
  const data = !invalidDates ? current?.data : undefined
  const loading = !invalidDates && !current
  return (
    <div className="space-y-5">
      <AnalyticsFilters value={filters} onChange={setFilters} />
      <div aria-live="polite" aria-atomic="true">
        {invalidDates && <p role="alert" className="rounded-xl border border-border bg-muted p-4 text-sm">请选择完整的起止日期，结束日期不能早于开始日期。</p>}
        {loading && <p role="status" className="rounded-xl border border-border bg-muted p-6 text-center text-sm text-muted-foreground">正在加载真实推广数据…</p>}
        {!invalidDates && current?.error && <div role="alert" className="rounded-xl border border-border bg-card p-5"><p className="text-sm">{current.error}</p><button type="button" onClick={() => setRetry((value) => value + 1)} className="mt-3 min-h-11 rounded-lg bg-brand/15 px-4 text-sm font-medium text-brand">重新加载</button></div>}
        {data && <p className="text-xs text-muted-foreground">{data.range.label} · {data.range.from} 至 {data.range.to} · 北京时间</p>}
      </div>
      {data && <>
        <AnalyticsSummary summary={data.summary} />
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <AnalyticsChart title="推广收入趋势" unit="元" labels={data.series.map((item) => item.bucket)} series={[{ name: "有效佣金", values: data.series.map((item) => item.incomeFen / 100) }]} />
          <AnalyticsChart title="有效交易趋势" unit="笔" kind="bar" labels={data.series.map((item) => item.bucket)} series={[{ name: "有效交易", values: data.series.map((item) => item.orderCount) }]} />
          <AnalyticsChart title="邀请趋势（按绑定日期）" unit="人" labels={data.series.map((item) => item.bucket)} series={[{ name: "新增邀请", values: data.series.map((item) => item.inviteCount) }, { name: "其中当前已付费", values: data.series.map((item) => item.paidInviteCount) }]} />
          <AnalyticsChart title="邀请付费分布" unit="人" kind="pie" labels={["当前已付费", "当前未付费"]} series={[{ name: "邀请人数", values: [data.summary.paidInviteCount, Math.max(0, data.summary.inviteCount - data.summary.paidInviteCount)] }]} />
          <AnalyticsChart title="交易类型分布" unit="笔" kind="bar" labels={data.typeDistribution.map((item) => transactionLabels[item.type])} series={[{ name: "有效交易", values: data.typeDistribution.map((item) => item.orderCount) }]} />
          <AnalyticsChart title="交易类型佣金" unit="元" kind="bar" labels={data.typeDistribution.map((item) => transactionLabels[item.type])} series={[{ name: "有效佣金", values: data.typeDistribution.map((item) => item.commissionFen / 100) }]} />
        </div>
      </>}
      <aside className="rounded-xl bg-muted/50 p-4 text-xs leading-relaxed text-muted-foreground" aria-label="统计口径">
        <h2 className="mb-2 font-semibold text-foreground">统计口径</h2>
        <ul className="list-disc space-y-1 pl-4"><li>推广收入是所选期间创建、当前仍有效的推广佣金，不是订单成交总额，也不是可提现余额。</li><li>已回扣佣金按佣金创建日期归属，表示该期间创建、当前已回扣的佣金，不代表该期间发生的退款。</li><li>邀请按绑定日期归属；付费转化是这批邀请当前拥有有效首购的比例，不是期间付款人数。后续购买或退款可能改变历史转化率。</li><li>交易类型筛选不影响邀请与转化数据。</li></ul>
      </aside>
    </div>
  )
}
