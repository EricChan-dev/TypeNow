/** Only persisted terminal withdrawal states are financial conclusions. */
export function summarizePayoutBatch(rows: ReadonlyArray<{ status: string; amount: number }>) {
  const completed = rows.filter((row) => row.status === "completed").length
  const failed = rows.filter((row) => row.status === "failed")
  const processedCount = completed + failed.length
  const status = rows.length === 0 || processedCount < rows.length
    ? "processing" as const
    : completed === rows.length ? "completed" as const
    : failed.length === rows.length ? "failed" as const : "partial" as const
  return { status, processedCount, failedAmount: failed.reduce((sum, row) => sum + row.amount, 0) }
}
