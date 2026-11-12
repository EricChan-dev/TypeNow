import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
const source = readFileSync("src/lib/payout/execute.ts", "utf8")
describe("发送前持久化占用", () => {
  it("仅空状态可原子进入UNKNOWN，胜者才调用外部接口", () => {
    const fn = source.slice(source.indexOf("async function sendOneTransfer("))
    const claim = fn.indexOf('set({ state: "UNKNOWN", updatedAt: new Date() })')
    const gate = fn.indexOf("if (affectedRows(claimed) === 0) return {}")
    expect(claim).toBeGreaterThan(-1)
    expect(gate).toBeGreaterThan(claim)
    expect(fn.indexOf("await createAuthorizedTransfer")).toBeGreaterThan(gate)
    expect(fn.indexOf("await createTransferBill")).toBeGreaterThan(gate)
    expect(fn.slice(claim, gate)).toContain('or(isNull(withdrawalTransfers.state), eq(withdrawalTransfers.state, ""))')
  })
})
