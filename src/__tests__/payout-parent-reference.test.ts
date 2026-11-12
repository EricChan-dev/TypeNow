import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
const source = readFileSync("src/lib/payout/execute.ts", "utf8")
describe("出款父单参考号不可覆盖", () => {
  it("锁内重读父单并复用已保存单号", () => {
    const start = source.indexOf("const baseBillNo = await db.transaction")
    const block = source.slice(start, source.indexOf("let bills =", start))
    expect(start).toBeGreaterThan(-1)
    expect(block).toContain('.for("update")')
    expect(block).toContain('current.status !== "pending"')
    expect(block).toContain("current.amount !== row.amount")
    expect(block).toContain("current.payoutBatchId")
    expect(block).toContain("if (current.outBillNo) return current.outBillNo")
    expect(block).toContain("isNull(withdrawalRequests.outBillNo)")
    expect(block).toContain("withdrawal_execution_conflict")
  })
})
