export type AnalyticsRangeKind = 'last7' | 'last30' | 'thisMonth' | 'lastMonth' | 'thisYear' | 'custom'
export type AnalyticsGranularity = 'day' | 'week' | 'month'
export type AnalyticsTransactionType = 'all' | 'member_first' | 'member_renewal' | 'partner_purchase'
type TradeType = Exclude<AnalyticsTransactionType, 'all'>
export interface AnalyticsQuery {
  range: { kind: AnalyticsRangeKind; from: string; to: string; label: string }
  granularity: AnalyticsGranularity
  type: AnalyticsTransactionType
}
export interface AnalyticsSeriesPoint {
  bucket: string; incomeFen: number; orderCount: number; clawedBackFen: number; inviteCount: number; paidInviteCount: number
}
export interface PartnerAnalyticsResponse extends AnalyticsQuery {
  summary: Omit<AnalyticsSeriesPoint, 'bucket'> & { /** Fraction from 0 to 1, not percent. */ conversionRate: number }
  typeDistribution: { type: TradeType; commissionFen: number; orderCount: number }[]
  series: AnalyticsSeriesPoint[]
}
const DAY = 86400000
const labels: Record<AnalyticsRangeKind,string> = {last7:'近7天',last30:'近30天',thisMonth:'本月',lastMonth:'上月',thisYear:'今年',custom:'自定义'}
// UTC arithmetic here operates on calendar labels only, never on DB timestamps.
export function shiftAnalyticsDay(day: string, amount: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + amount * DAY).toISOString().slice(0,10)
}
function validDay(day: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day < '1000-01-01') return false
  const date = new Date(`${day}T00:00:00Z`)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0,10) === day
}
export function parseAnalyticsQuery(params: URLSearchParams, now = new Date()): AnalyticsQuery {
  const kind = (params.get('range') ?? 'last30') as AnalyticsRangeKind
  const granularity = (params.get('granularity') ?? 'day') as AnalyticsGranularity
  const type = (params.get('type') ?? 'all') as AnalyticsTransactionType
  if (!Object.hasOwn(labels,kind) || !['day','week','month'].includes(granularity) || !['all','member_first','member_renewal','partner_purchase'].includes(type)) throw new Error('无效的分析筛选条件')
  const today = new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(now)
  let from = today, to = today
  if (kind === 'last7' || kind === 'last30') from = shiftAnalyticsDay(today, kind === 'last7' ? -6 : -29)
  if (kind === 'thisMonth') from = `${today.slice(0,7)}-01`
  if (kind === 'thisYear') from = `${today.slice(0,4)}-01-01`
  if (kind === 'lastMonth') { to = shiftAnalyticsDay(`${today.slice(0,7)}-01`,-1); from = `${to.slice(0,7)}-01` }
  if (kind === 'custom') { from = params.get('from') ?? ''; to = params.get('to') ?? '' }
  if (!validDay(from) || !validDay(to) || from > to || to > today || (Date.parse(to)-Date.parse(from))/DAY >= 366) throw new Error('日期范围无效，请选择不超过366天且不晚于今天的日期')
  return {range:{kind,from,to,label:labels[kind]},granularity,type}
}
export function analyticsBucket(day: string, granularity: AnalyticsGranularity): string {
  if (granularity === 'month') return `${day.slice(0,7)}-01`
  if (granularity === 'week') return shiftAnalyticsDay(day,-((new Date(`${day}T00:00:00Z`).getUTCDay()+6)%7))
  return day
}
type Numeric = number | string | null
export interface AnalyticsTradeDay {day:string; type:TradeType; incomeFen:Numeric; orderCount:Numeric; clawedBackFen:Numeric}
export interface AnalyticsInviteDay {day:string; inviteCount:Numeric; paidInviteCount:Numeric}
export function buildAnalyticsResponse(query: AnalyticsQuery, trades: AnalyticsTradeDay[], invites: AnalyticsInviteDay[]): PartnerAnalyticsResponse {
  const points = new Map<string,AnalyticsSeriesPoint>()
  for (let day=query.range.from;day<=query.range.to;day=shiftAnalyticsDay(day,1)) {
    const bucket=analyticsBucket(day,query.granularity)
    if (!points.has(bucket)) points.set(bucket,{bucket,incomeFen:0,orderCount:0,clawedBackFen:0,inviteCount:0,paidInviteCount:0})
  }
  const typeDistribution: PartnerAnalyticsResponse['typeDistribution'] = ['member_first','member_renewal','partner_purchase'].map(type=>({type:type as TradeType,commissionFen:0,orderCount:0}))
  for (const row of trades) {
    if (query.type !== 'all' && row.type !== query.type) continue
    const point=points.get(analyticsBucket(row.day,query.granularity))
    if (!point) continue
    point.incomeFen+=Number(row.incomeFen); point.orderCount+=Number(row.orderCount); point.clawedBackFen+=Number(row.clawedBackFen)
    const distribution=typeDistribution.find(item=>item.type===row.type)!
    distribution.commissionFen+=Number(row.incomeFen); distribution.orderCount+=Number(row.orderCount)
  }
  for (const row of invites) {
    const point=points.get(analyticsBucket(row.day,query.granularity))
    if (point) { point.inviteCount+=Number(row.inviteCount); point.paidInviteCount+=Number(row.paidInviteCount) }
  }
  const series=[...points.values()]
  const summary=series.reduce((sum,point)=>({incomeFen:sum.incomeFen+point.incomeFen,orderCount:sum.orderCount+point.orderCount,clawedBackFen:sum.clawedBackFen+point.clawedBackFen,inviteCount:sum.inviteCount+point.inviteCount,paidInviteCount:sum.paidInviteCount+point.paidInviteCount,conversionRate:0}),{incomeFen:0,orderCount:0,clawedBackFen:0,inviteCount:0,paidInviteCount:0,conversionRate:0})
  summary.conversionRate=summary.inviteCount ? summary.paidInviteCount/summary.inviteCount : 0
  return {...query,summary,typeDistribution,series}
}
