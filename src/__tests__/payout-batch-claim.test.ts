import { beforeEach, describe, expect, it, vi } from "vitest"
import { MySqlDialect } from "drizzle-orm/mysql-core"
const mocks = vi.hoisted(() => ({ transaction: vi.fn(), execute: vi.fn() }))
vi.mock("@/lib/db", () => ({ db: { transaction: mocks.transaction } }))
vi.mock("@/lib/payout/execute", () => ({ executePendingWithdrawal: mocks.execute }))
import { claimDueBatch } from "@/lib/payout/batch"

const now = new Date("2026-11-12T04:00:00Z")
function setup(status = "open", candidates: object[] = [{ id: "w1", amount: 1200, payoutBatchId: null }]) {
  const lock = vi.fn().mockResolvedValueOnce([{ id: "batch", status }]).mockResolvedValueOnce(candidates)
  const writes: object[] = []
  const query = { where: vi.fn(), orderBy: vi.fn(), for: lock }
  query.where.mockReturnValue(query)
  query.orderBy.mockReturnValue(query)
  const tx = {
    insert: vi.fn(() => ({ values: () => ({ onDuplicateKeyUpdate: vi.fn().mockResolvedValue(undefined) }) })),
    select: vi.fn(() => ({ from: () => query })),
    update: vi.fn(() => ({ set: (patch: object) => { writes.push(patch); return { where: vi.fn().mockResolvedValue(undefined) } } })),
  }
  mocks.transaction.mockImplementation(async (callback: (value: typeof tx) => Promise<unknown>) => callback(tx))
  return { tx, lock, writes, query }
}
beforeEach(() => { vi.clearAllMocks() })
describe("批次领取行为", () => {
  it("候选SQL包含历史到期日并排除已入批次和未审核单", async () => {
    const { query } = setup()
    await claimDueBatch("2026-11-12", "wechat", now)
    const compiled = new MySqlDialect().sqlToQuery(query.where.mock.calls[1][0])
    expect(compiled.sql).toContain('`payout_batch_date` <= ?')
    expect(compiled.sql).toContain('`payout_batch_id` is null')
    expect(compiled.sql).toContain('`handled_by` is not null')
    expect(compiled.params).toContain("2026-11-12")
    expect(compiled.params).toContain("wechat")
  })
  it("写入成员及批次后返回新批次ID，领取不调用外部出款", async () => {
    const { writes, lock } = setup()
    const result = await claimDueBatch("2026-11-12", "wechat", now)
    expect(lock).toHaveBeenCalledTimes(2)
    expect(lock).toHaveBeenNthCalledWith(1, "update")
    expect(lock).toHaveBeenNthCalledWith(2, "update")
    expect(writes[0]).toEqual({ payoutBatchId: "batch" })
    expect(writes[1]).toMatchObject({ status: "processing", totalCount: 1, totalAmount: 1200 })
    expect(result?.rows[0].payoutBatchId).toBe("batch")
    expect(mocks.execute).not.toHaveBeenCalled()
  })
  it.each(["processing", "completed", "partial", "failed"])("不重新领取%s批次", async (status) => {
    const { tx } = setup(status)
    expect(await claimDueBatch("2026-11-12", "wechat", now)).toBeNull()
    expect(tx.update).not.toHaveBeenCalled()
    expect(mocks.execute).not.toHaveBeenCalled()
  })
  it("无候选时不关闭批次", async () => {
    const { tx } = setup("open", [])
    expect(await claimDueBatch("2026-11-12", "wechat", now)).toBeNull()
    expect(tx.update).not.toHaveBeenCalled()
  })
  it("未来批次不进入事务", async () => {
    setup()
    expect(await claimDueBatch("2026-11-13", "wechat", now)).toBeNull()
    expect(mocks.transaction).not.toHaveBeenCalled()
  })
  it("写入异常不能返回可执行的领取结果", async () => {
    const { tx } = setup()
    tx.update.mockImplementation(() => { throw new Error("write failed") })
    await expect(claimDueBatch("2026-11-12", "wechat", now)).rejects.toThrow("write failed")
    expect(mocks.execute).not.toHaveBeenCalled()
  })
})
