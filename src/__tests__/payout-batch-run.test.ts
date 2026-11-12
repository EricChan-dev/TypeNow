import { beforeEach, describe, expect, it, vi } from "vitest"
const mocks = vi.hoisted(() => ({ transaction: vi.fn(), execute: vi.fn() }))
vi.mock("@/lib/db", () => ({ db: { transaction: mocks.transaction } }))
vi.mock("@/lib/payout/execute", () => ({ executePendingWithdrawal: mocks.execute }))
import { runPayoutBatch, type ClaimedPayoutBatch } from "@/lib/payout/batch"

const batch: ClaimedPayoutBatch = {
  id: "batch", batchDate: "2026-11-12", provider: "wechat", totalCount: 2, totalAmount: 2000,
  rows: ["w1", "w2"].map((id) => ({ id, partnerId: "p", amount: 1000, openid: "openid", outBillNo: null, claimedCommissionIds: null, payoutBatchId: "batch", payoutProvider: "wechat" as const })),
}
beforeEach(() => {
  vi.clearAllMocks()
  // Reconciliation sees an open batch in this isolated execution test and does
  // no updates; financial summary behavior has its own pure-function tests.
  mocks.transaction.mockImplementation(async (callback) => callback({
    select: () => ({ from: () => ({ where: () => ({ for: async () => [{ status: "open" }] }) }) }),
  }))
})
describe("批次成员执行异常隔离", () => {
  it.each([
    { payoutBatchId: "other" },
    { payoutProvider: "alipay" as const },
  ])("任一成员归属错误时整批拒绝", async (patch) => {
    const invalid = { ...batch, rows: [batch.rows[0], { ...batch.rows[1], ...patch }] }
    await expect(runPayoutBatch(invalid)).rejects.toThrow("payout_batch_membership_mismatch")
    expect(mocks.execute).not.toHaveBeenCalled()
  })
  it("拒绝同批次重复成员", async () => {
    await expect(runPayoutBatch({ ...batch, rows: [batch.rows[0], batch.rows[0]] })).rejects.toThrow("payout_batch_duplicate_member")
    expect(mocks.execute).not.toHaveBeenCalled()
  })
  it("异常保持未知结果并继续下一成员，最后刷新汇总", async () => {
    mocks.execute.mockRejectedValueOnce(new Error("provider may have accepted"))
      .mockResolvedValueOnce({ result: "paid" })
    const spy = vi.spyOn(console, "error").mockImplementation(() => {})
    try {
      expect(await runPayoutBatch(batch)).toEqual([
        { result: "uncertain", error: "batch_member_execution_uncertain" }, { result: "paid" },
      ])
      expect(mocks.execute).toHaveBeenNthCalledWith(1, batch.rows[0])
      expect(mocks.execute).toHaveBeenNthCalledWith(2, batch.rows[1])
      expect(mocks.transaction).toHaveBeenCalledTimes(1)
      expect(mocks.transaction.mock.invocationCallOrder[0]).toBeGreaterThan(mocks.execute.mock.invocationCallOrder[1])
      expect(spy.mock.calls.flat().join(" ")).not.toContain("provider may have accepted")
    } finally { spy.mockRestore() }
  })
  it("汇总失败向调用者报告，不伪装整个批次成功", async () => {
    mocks.execute.mockResolvedValue({ result: "paid" })
    mocks.transaction.mockRejectedValueOnce(new Error("db unavailable"))
    await expect(runPayoutBatch(batch)).rejects.toThrow("db unavailable")
  })
})
