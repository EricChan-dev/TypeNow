"use client"

import type { AnalyticsRangeKind, AnalyticsGranularity, AnalyticsTransactionType } from "@/lib/partner-analytics"
import { cn } from "@/lib/utils"

export interface AnalyticsFilterValue {
  range: AnalyticsRangeKind
  from: string
  to: string
  granularity: AnalyticsGranularity
  type: AnalyticsTransactionType
}
interface Props { value: AnalyticsFilterValue; onChange: (value: AnalyticsFilterValue) => void }

const presets: [AnalyticsRangeKind, string][] = [["last7", "近 7 天"], ["last30", "近 30 天"], ["thisMonth", "本月"], ["lastMonth", "上月"], ["thisYear", "今年"], ["custom", "自定义"]]
export const transactionLabels = { all: "全部交易", member_first: "会员首购", member_renewal: "会员续费", partner_purchase: "合伙人购买" }
const controlClass = "min-h-11 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-brand"

export function AnalyticsFilters({ value, onChange }: Props) {
  return (
    <section aria-label="分析筛选" className="space-y-4 rounded-2xl border border-border bg-card p-4">
      <div className="flex flex-wrap gap-2" role="group" aria-label="日期范围">
        {presets.map(([range, label]) => <button key={range} type="button" aria-pressed={value.range === range} onClick={() => onChange({ ...value, range })} className={cn("min-h-11 rounded-lg px-3 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-brand", value.range === range ? "bg-brand/15 font-medium text-brand" : "bg-muted text-muted-foreground hover:text-foreground")}>{label}</button>)}
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {value.range === "custom" && <>
          <label className="space-y-1 text-xs text-muted-foreground"><span>开始日期（含当天）</span><input aria-label="开始日期" type="date" required value={value.from} max={value.to || undefined} onChange={(event) => onChange({ ...value, from: event.target.value })} className={controlClass} /></label>
          <label className="space-y-1 text-xs text-muted-foreground"><span>结束日期（含当天）</span><input aria-label="结束日期" type="date" required value={value.to} min={value.from || undefined} onChange={(event) => onChange({ ...value, to: event.target.value })} className={controlClass} /></label>
        </>}
        <label className="space-y-1 text-xs text-muted-foreground"><span>统计粒度</span><select value={value.granularity} onChange={(event) => onChange({ ...value, granularity: event.target.value as AnalyticsGranularity })} className={controlClass}><option value="day">按日</option><option value="week">按周</option><option value="month">按月</option></select></label>
        <label className="space-y-1 text-xs text-muted-foreground"><span>交易类型</span><select value={value.type} onChange={(event) => onChange({ ...value, type: event.target.value as AnalyticsTransactionType })} className={controlClass}>{Object.entries(transactionLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
      </div>
      <p className="text-xs leading-relaxed text-muted-foreground">日期按北京时间统计，包含起止当天。交易类型仅筛选佣金与交易，不影响邀请人数与转化率。</p>
    </section>
  )
}
