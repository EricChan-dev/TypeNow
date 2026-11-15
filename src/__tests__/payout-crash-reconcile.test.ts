import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
const source = readFileSync("src/app/api/internal/payout-batch/route.ts", "utf8")
describe("崩溃后的原单号查单保护", () => {
  it("每次尝试后轮换扫描时间且不改变资金状态", () => {
    const start = source.indexOf("} finally {")
    expect(start).toBeGreaterThan(-1)
    const finalizer = source.slice(start, source.indexOf("// ── 阶段 C", start))
    expect(finalizer).toContain("set({ updatedAt: new Date() })")
    expect(finalizer).not.toContain("state:")
    expect(finalizer).not.toContain("rollbackWithdrawal")
    expect(source).toContain("orderBy(asc(withdrawalTransfers.updatedAt)).limit(RECONCILE_SIZE)")
  })
  it("查单更新比较旧状态，撤销回执只覆盖待确认状态", () => {
    expect(source).toContain("bill.state === null ? isNull(withdrawalTransfers.state) : eq(withdrawalTransfers.state, bill.state)")
    expect(source).toContain("if (affectedRows(updated) === 0)")
    expect(source).toContain('eq(withdrawalTransfers.state, "WAIT_USER_CONFIRM")')
    expect(source.indexOf("if (affectedRows(updated) === 0)")).toBeLessThan(source.indexOf("await cancelTransferBill"))
  })
  it("同单任一子单查询异常后，后续成功不能恢复本轮结算资格", () => {
    expect(source).toContain("unresolvedWithdrawals.add(bill.withdrawalId)")
    expect(source).not.toContain("unresolvedWithdrawals.delete(")
    const guard = source.indexOf("if (unresolvedWithdrawals.has(withdrawalId)) continue")
    expect(guard).toBeGreaterThan(-1)
    expect(guard).toBeLessThan(source.indexOf("await settleWithdrawalById(withdrawalId)"))
  })
  it("空回执状态也进入查询范围", () => {
    expect(source).toContain('eq(withdrawalTransfers.state, "")')
    expect(source).toContain("isNull(withdrawalTransfers.state)")
    expect(source).toContain("queryTransferBill(bill.outBillNo)")
  })
  it("查单异常不产生失败终态或余额回滚", () => {
    // 双通道后查单按子单 provider 分派，起点取分派语句
    const start = source.indexOf("const found =")
    const block = source.slice(start, source.indexOf("// ── 阶段 C", start))
    expect(block).not.toContain('state: "FAIL"')
    expect(block).not.toContain("rollbackWithdrawal")
    expect(block).toContain("touchedWithdrawals.delete(bill.withdrawalId)")
    expect(block).toContain("uncertain++")
  })
})
