import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
const source = readFileSync("src/lib/payout/execute.ts", "utf8")
describe("出款回执终态保护", () => {
  it("子单更新不覆盖成功、失败或撤销终态，同时允许初始NULL状态", () => {
    const start = source.indexOf("async function updateTransferBill(")
    const end = source.indexOf("async function sendOneTransfer(", start)
    const update = source.slice(start, end)
    expect(update).toContain('notInArray(withdrawalTransfers.state, ["SUCCESS", "FAIL", "CANCELLED"])')
    expect(update).toContain("isNull(withdrawalTransfers.state)")
    expect(update).toContain("eq(withdrawalTransfers.id, id)")
  })
})
