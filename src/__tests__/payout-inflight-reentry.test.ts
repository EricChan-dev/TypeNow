import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { hasInFlightBill } from "@/lib/payout/split-state"

describe("已受理子单重入时只查单", () => {
  it.each(["ACCEPTED", "PROCESSING", "TRANSFERING", "UNKNOWN", "WAIT_USER_CONFIRM", "NEW_PROVIDER_STATE"])("%s 不可重新创建", (state) => {
    expect(hasInFlightBill([{ seq: 1, amount: 1000, outBillNo: "original", state }])).toBe(true)
  })
  it("出款循环在发送前跳过在途记录", () => {
    const source = readFileSync("src/lib/payout/execute.ts", "utf8")
    const loop = source.slice(source.indexOf("for (const bill of bills)"))
    const guard = loop.indexOf("if (hasInFlightBill([bill])) continue")
    expect(guard).toBeGreaterThan(-1)
    expect(guard).toBeLessThan(loop.indexOf("await sendOneTransfer"))
  })
})
