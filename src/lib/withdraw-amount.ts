export type CommissionRow = { id: string; amount: number }

/** Parse a user-entered yuan amount without floating-point rounding. */
export function parseWithdrawAmount(value: unknown): number | null {
  if (typeof value !== "string" && typeof value !== "number") return null
  const text = String(value).trim()
  if (!/^\d+(?:\.\d{1,2})?$/.test(text)) return null
  const [yuan, cents = ""] = text.split(".")
  const fen = Number(yuan) * 100 + Number(cents.padEnd(2, "0") || 0)
  return Number.isSafeInteger(fen) && fen > 0 ? fen : null
}

/** Choose the maximum sum <= target; input order is the earliest-first tie breaker. */
export function selectCommissionRows(rows: CommissionRow[], targetFen: number) {
  const best: Array<{ ids: string[]; amount: number } | undefined> = Array(targetFen + 1).fill(undefined)
  best[0] = { ids: [], amount: 0 }
  for (const row of rows) {
    for (let total = targetFen; total >= row.amount; total--) {
      const previous = best[total - row.amount]
      if (!previous) continue
      const candidate = { ids: [...previous.ids, row.id], amount: total }
      if (!best[total]) best[total] = candidate
    }
  }
  for (let total = targetFen; total >= 0; total--) {
    if (best[total]) return best[total]!
  }
  return { ids: [], amount: 0 }
}
