import { toShanghaiDateStr } from "@/lib/practice-stats"

/** Fail closed on invalid dates and future Shanghai business dates. */
export function isPayoutBatchDue(batchDate: string, now: Date = new Date()): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(batchDate) || !Number.isFinite(now.getTime())) return false
  const parsed = new Date(`${batchDate}T00:00:00Z`)
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== batchDate) return false
  return batchDate <= toShanghaiDateStr(now)
}
