import { and, asc, eq, inArray, isNotNull, isNull, lte, sql } from "drizzle-orm"
import { isPayoutBatchDue } from "@/lib/payout/batch-eligibility"
import { randomUUID } from "crypto"
import { db } from "@/lib/db"
import { payoutBatches, withdrawalRequests, withdrawalTransfers } from "@/lib/db/schema"
import { executePendingWithdrawal, type PendingWithdrawalRow, type PayoutOutcome } from "@/lib/payout/execute"
import type { PayoutProvider } from "@/lib/payout/provider-adapter"

import { summarizePayoutBatch } from "@/lib/payout/batch-summary"

export interface ClaimedPayoutBatch {
  id: string
  batchDate: string
  provider: PayoutProvider
  rows: PendingWithdrawalRow[]
  totalCount: number
  totalAmount: number
}

/** Claims a date/provider batch and commits membership before provider I/O. */
export async function claimDueBatch(
  batchDate: string,
  provider: PayoutProvider,
  now: Date = new Date(),
): Promise<ClaimedPayoutBatch | null> {
  if (!db || !isPayoutBatchDue(batchDate, now)) return null
  return db.transaction(async (tx) => {
    const id = randomUUID()
    await tx.insert(payoutBatches).values({ id, batchDate, provider }).onDuplicateKeyUpdate({
      set: { updatedAt: now },
    })

    const [batch] = await tx.select().from(payoutBatches)
      .where(and(eq(payoutBatches.batchDate, batchDate), eq(payoutBatches.provider, provider)))
      .for("update")
    if (!batch || batch.status !== "open") return null

    const candidates = await tx.select({
      id: withdrawalRequests.id,
      partnerId: withdrawalRequests.partnerId,
      amount: withdrawalRequests.amount,
      openid: withdrawalRequests.wechatOpenid,
      outBillNo: withdrawalRequests.outBillNo,
      claimedCommissionIds: withdrawalRequests.claimedCommissionIds,
      payoutProvider: withdrawalRequests.payoutProvider,
      payoutAccountSnapshot: withdrawalRequests.payoutAccountSnapshot,
      payoutRealNameSnapshot: withdrawalRequests.payoutRealNameSnapshot,
      payoutBatchId: withdrawalRequests.payoutBatchId,
    }).from(withdrawalRequests).where(and(
      eq(withdrawalRequests.status, "pending"),
      isNull(withdrawalRequests.payoutBatchId),
      eq(withdrawalRequests.payoutProvider, provider),
      // Carry forward late approvals without reopening an immutable old batch.
      lte(withdrawalRequests.payoutBatchDate, batchDate),
      isNotNull(withdrawalRequests.handledBy),
      isNotNull(withdrawalRequests.payoutAccountSnapshot),
      sql`CHAR_LENGTH(TRIM(${withdrawalRequests.payoutAccountSnapshot})) > 0`,
    )).orderBy(asc(withdrawalRequests.createdAt), asc(withdrawalRequests.id)).for("update")

    const rows = candidates as PendingWithdrawalRow[]
    if (rows.length === 0) return null

    await tx.update(withdrawalRequests).set({ payoutBatchId: batch.id }).where(and(
      inArray(withdrawalRequests.id, rows.map((row) => row.id)),
      eq(withdrawalRequests.status, "pending"),
      isNull(withdrawalRequests.payoutBatchId),
    ))
    const totalAmount = rows.reduce((sum, row) => sum + row.amount, 0)
    await tx.update(payoutBatches).set({
      status: "processing", lockedAt: now, totalCount: rows.length, totalAmount, updatedAt: now,
    }).where(eq(payoutBatches.id, batch.id))
    return { id: batch.id, batchDate, provider, rows: rows.map((row) => ({ ...row, payoutBatchId: batch.id })), totalCount: rows.length, totalAmount }
  })
}

/** Executes a claimed batch after its DB transaction has released all locks. */
export async function runPayoutBatch(
  batch: ClaimedPayoutBatch,
  now: Date = new Date(),
): Promise<PayoutOutcome[]> {
  // Validate the entire claimed envelope before the first external operation.
  if (batch.rows.some((row) => row.payoutBatchId !== batch.id || row.payoutProvider !== batch.provider)) {
    throw new Error("payout_batch_membership_mismatch")
  }
  if (new Set(batch.rows.map((row) => row.id)).size !== batch.rows.length) {
    throw new Error("payout_batch_duplicate_member")
  }
  const outcomes: PayoutOutcome[] = []
  for (const row of batch.rows) {
    try {
      outcomes.push(await executePendingWithdrawal(row))
    } catch {
      // An exception may occur after provider acceptance. Never infer failure or
      // restore funds here; retain the member for reconciliation/manual review.
      console.error("[payout-batch] member execution uncertain", { batchId: batch.id, withdrawalId: row.id })
      outcomes.push({ result: "uncertain", error: "batch_member_execution_uncertain" })
    }
  }
  if (!db) return outcomes

  await refreshPayoutBatch(batch.id, now)
  return outcomes
}

/** Reconcile batch totals from persisted members, never from transport errors. */
export async function refreshPayoutBatch(batchId: string, now: Date = new Date()): Promise<void> {
  if (!db) return
  await db.transaction(async (tx) => {
    const [batch] = await tx.select().from(payoutBatches)
      .where(eq(payoutBatches.id, batchId)).for("update")
    if (!batch || batch.status === "open") return
    const rows = await tx.select({ status: withdrawalRequests.status, amount: withdrawalRequests.amount })
      .from(withdrawalRequests).where(eq(withdrawalRequests.payoutBatchId, batchId))
    const summary = summarizePayoutBatch(rows)
    await tx.update(payoutBatches).set({
      ...summary,
      processedAt: summary.status === "processing" ? null : (batch.processedAt ?? now),
      updatedAt: now,
    }).where(eq(payoutBatches.id, batchId))
  })
}

/** Resume only members with no persisted child bills; existing bills are query-only. */
export async function resumeUnstartedBatchMembers(
  now: Date = new Date(),
  provider: PayoutProvider = "wechat",
): Promise<PayoutOutcome[]> {
  if (!db) return []
  const rows = await db.select({
    id: withdrawalRequests.id, partnerId: withdrawalRequests.partnerId,
    amount: withdrawalRequests.amount, openid: withdrawalRequests.wechatOpenid,
    outBillNo: withdrawalRequests.outBillNo, claimedCommissionIds: withdrawalRequests.claimedCommissionIds,
    payoutProvider: withdrawalRequests.payoutProvider, payoutAccountSnapshot: withdrawalRequests.payoutAccountSnapshot,
    payoutRealNameSnapshot: withdrawalRequests.payoutRealNameSnapshot, payoutBatchId: withdrawalRequests.payoutBatchId,
  }).from(withdrawalRequests)
    .innerJoin(payoutBatches, eq(payoutBatches.id, withdrawalRequests.payoutBatchId))
    .where(and(
      eq(payoutBatches.status, "processing"), eq(payoutBatches.provider, provider),
      eq(withdrawalRequests.payoutProvider, provider), eq(withdrawalRequests.status, "pending"),
      isNotNull(withdrawalRequests.handledBy), isNotNull(withdrawalRequests.payoutAccountSnapshot),
      lte(payoutBatches.lockedAt, new Date(now.getTime() - 15 * 60_000)),
      sql`NOT EXISTS (SELECT 1 FROM ${withdrawalTransfers} WHERE ${withdrawalTransfers.withdrawalId} = ${withdrawalRequests.id})`,
    )).orderBy(asc(withdrawalRequests.createdAt)).limit(20)
  const outcomes: PayoutOutcome[] = []
  for (const row of rows) {
    try { outcomes.push(await executePendingWithdrawal(row)) }
    catch { outcomes.push({ result: "uncertain", error: "batch_recovery_uncertain" }) }
  }
  return outcomes
}

export async function refreshProcessingPayoutBatches(): Promise<void> {
  if (!db) return
  const batches = await db.select({ id: payoutBatches.id }).from(payoutBatches)
    .where(eq(payoutBatches.status, "processing")).orderBy(asc(payoutBatches.updatedAt)).limit(50)
  for (const batch of batches) await refreshPayoutBatch(batch.id)
}
