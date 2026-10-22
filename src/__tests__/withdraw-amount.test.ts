import { describe, expect, it } from "vitest"
import { parseWithdrawAmount, selectCommissionRows } from "@/lib/withdraw-amount"

describe("partial withdrawal amount", () => {
  it("parses yuan with at most two decimals into fen", () => {
    expect(parseWithdrawAmount("10")).toBe(1000)
    expect(parseWithdrawAmount("10.01")).toBe(1001)
    expect(parseWithdrawAmount("10.001")).toBeNull()
    expect(parseWithdrawAmount("-1")).toBeNull()
  })

  it("selects the largest whole-row combination not exceeding the target", () => {
    expect(selectCommissionRows([
      { id: "a", amount: 700 },
      { id: "b", amount: 500 },
      { id: "c", amount: 300 },
    ], 800)).toEqual({ ids: ["b", "c"], amount: 800 })
  })

  it("uses earliest rows to break equal combinations", () => {
    expect(selectCommissionRows([
      { id: "a", amount: 400 },
      { id: "b", amount: 600 },
      { id: "c", amount: 400 },
    ], 1000)).toEqual({ ids: ["a", "b"], amount: 1000 })
  })
})
