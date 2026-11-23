import { fillDailyCounts } from '@/lib/admin-content-analytics'

export function calendarCells(year: number, rows: Array<{ date: string; count: number }>): Array<{ date: string; count: number } | null> {
  if (!Number.isInteger(year) || year < 2000 || year > 9998) throw new RangeError('Invalid calendar year')
  const firstWeekday = (new Date(`${year}-01-01T00:00:00Z`).getUTCDay() + 6) % 7
  return [...Array<null>(firstWeekday).fill(null), ...fillDailyCounts(rows, `${year}-01-01`, `${year}-12-31`)]
}

export function parseLearningYear(raw: string | null, currentYear: number): number | null {
  if (raw === null) return currentYear
  if (!/^\d{4}$/.test(raw)) return null
  const year = Number(raw)
  return year >= 2000 && year <= currentYear ? year : null
}
