import { shiftShanghaiDate, toShanghaiDateStr } from '@/lib/practice-stats'

/** 页面路径归类，只代表访问，并不代表功能使用。 */
export function normalizePageModule(pageUrl: string | null): string {
  const path = (pageUrl ?? '').split(/[?#]/, 1)[0].replace(/\/+$/, '')
  const routes: Array<[string, string]> = [
    ['/home/animation', '视频跟练'], ['/home/learn', '课程学习'],
    ['/home/courses', '课程学习'], ['/home/wordbook', '单词本'],
    ['/home/study-plan', '学习计划'], ['/home/ai-talk', 'AI 对话'],
  ]
  return routes.find(([prefix]) => path === prefix || path.startsWith(`${prefix}/`))?.[1] ?? '其他'
}

/** An optional secondary source must not disguise a query failure as zero. */
export async function optionalAnalytics<T>(query: PromiseLike<T>): Promise<{ data: T; error: false } | { data: null; error: true }> {
  try {
    return { data: await query, error: false }
  } catch (error) {
    console.error('[admin analytics] secondary query failed', error)
    return { data: null, error: true }
  }
}

export function isAnalyticsDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(`${value}T00:00:00.000Z`)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

export function naturalDateRange(days: number, now = new Date()): { from: string; to: string } {
  if (!Number.isInteger(days) || days < 1 || days > 366 || !Number.isFinite(now.getTime())) throw new RangeError('Invalid analytics range')
  const to = toShanghaiDateStr(now)
  return { from: shiftShanghaiDate(to, -(days - 1)), to }
}

export function fillDailyCounts(rows: Array<{ date: string; count: number }>, from: string, to: string): Array<{ date: string; count: number }> {
  if (!isAnalyticsDate(from) || !isAnalyticsDate(to) || from > to || (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000 >= 366) throw new RangeError('Invalid analytics date range')
  const totals = new Map<string, number>()
  for (const row of rows) totals.set(row.date, (totals.get(row.date) ?? 0) + Number(row.count))
  const result: Array<{ date: string; count: number }> = []
  for (let day = from; day <= to; day = shiftShanghaiDate(day, 1)) result.push({ date: day, count: totals.get(day) ?? 0 })
  return result
}
