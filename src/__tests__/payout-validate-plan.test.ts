import { describe, expect, it } from "vitest"
import { validPersistedTransferPlan } from "@/lib/payout/validate-plan"
const bills = [{ seq: 1, amount: 1000, outBillNo: "first1" }, { seq: 2, amount: 2000, outBillNo: "second2" }]
describe("持久化拆单数据验证", () => {
  it("允许合法拆单及不同读取顺序", () => {
    expect(validPersistedTransferPlan(3000, bills)).toBe(true)
    expect(validPersistedTransferPlan(3000, [...bills].reverse())).toBe(true)
  })
  it("拒绝空计划和金额不一致", () => {
    expect(validPersistedTransferPlan(3000, [])).toBe(false)
    expect(validPersistedTransferPlan(3001, bills)).toBe(false)
  })
  it.each([0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])("拒绝非法金额 %s", (amount) => {
    expect(validPersistedTransferPlan(amount, [{ ...bills[0], amount }])).toBe(false)
  })
  it("拒绝重复或不连续序号", () => {
    expect(validPersistedTransferPlan(3000, [bills[0], { ...bills[1], seq: 1 }])).toBe(false)
    expect(validPersistedTransferPlan(3000, [bills[0], { ...bills[1], seq: 3 }])).toBe(false)
  })
  it("拒绝重复或非法商户单号", () => {
    expect(validPersistedTransferPlan(3000, [bills[0], { ...bills[1], outBillNo: "first1" }])).toBe(false)
    for (const outBillNo of ["", "has space", "a".repeat(33)]) {
      expect(validPersistedTransferPlan(1000, [{ ...bills[0], outBillNo }])).toBe(false)
    }
  })
})
