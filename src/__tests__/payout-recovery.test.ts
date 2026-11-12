import { beforeEach, describe, expect, it, vi } from "vitest"
import { MySqlDialect } from "drizzle-orm/mysql-core"
const mocks = vi.hoisted(() => ({ select: vi.fn(), execute: vi.fn() }))
vi.mock("@/lib/db", () => ({ db: { select: mocks.select } }))
vi.mock("@/lib/payout/execute", () => ({ executePendingWithdrawal: mocks.execute }))
import { resumeUnstartedBatchMembers } from "@/lib/payout/batch"
function setup(rows: object[]) {
  const query = { innerJoin: vi.fn(), where: vi.fn(), orderBy: vi.fn(), limit: vi.fn().mockResolvedValue(rows) }
  query.innerJoin.mockReturnValue(query)
  query.where.mockReturnValue(query)
  query.orderBy.mockReturnValue(query)
  mocks.select.mockReturnValue({ from: () => query })
  return query
}
beforeEach(() => { vi.resetAllMocks() })
describe("未创建子单的批次恢复", () => {
  it("SQL限定渠道、审核、批次年龄并排除已有子单", async () => {
    const query = setup([])
    const now = new Date("2026-11-12T04:00:00Z")
    expect(await resumeUnstartedBatchMembers(now)).toEqual([])
    const compiled = new MySqlDialect().sqlToQuery(query.where.mock.calls[0][0])
    expect(compiled.sql).toContain("NOT EXISTS")
    expect(compiled.sql).toContain('`withdrawal_transfers`.`withdrawal_id` = `withdrawal_requests`.`id`')
    expect(compiled.sql).toContain('`handled_by` is not null')
    expect(compiled.sql).toContain('`locked_at` <= ?')
    expect(compiled.params).toContain("2026-11-12 03:45:00.000")
    expect(compiled.params).toContain("processing")
    expect(compiled.params).toContain("pending")
    expect(compiled.params.filter((v) => v === "wechat")).toHaveLength(2)
    expect(query.limit).toHaveBeenCalledWith(20)
    expect(mocks.execute).not.toHaveBeenCalled()
  })
  it("单笔异常不阻断后续恢复，保留原始快照", async () => {
    const rows = [{ id: "a", payoutBatchId: "batch", payoutAccountSnapshot: "saved" }, { id: "b" }]
    setup(rows)
    mocks.execute.mockRejectedValueOnce(new Error("failure")).mockResolvedValueOnce({ result: "paid" })
    expect(await resumeUnstartedBatchMembers()).toEqual([{ result: "uncertain", error: "batch_recovery_uncertain" }, { result: "paid" }])
    expect(mocks.execute).toHaveBeenNthCalledWith(1, rows[0])
    expect(mocks.execute).toHaveBeenNthCalledWith(2, rows[1])
  })
})
