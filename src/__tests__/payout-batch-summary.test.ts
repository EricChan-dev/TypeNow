import { describe, expect, it } from "vitest"
import { summarizePayoutBatch } from "@/lib/payout/batch-summary"
const row = (status: string, amount = 1000) => ({ status, amount })
describe("持久化批次汇总", () => {
  it("空批次不宣称完成", () => expect(summarizePayoutBatch([]).status).toBe("processing"))
  it("配置失败但提现仍pending时不能计失败金额", () => {
    expect(summarizePayoutBatch([row("pending")])).toEqual({ status: "processing", processedCount: 0, failedAmount: 0 })
  })
  it("在途及部分失败待人工提现不视为整单失败", () => {
    expect(summarizePayoutBatch([row("completed"), row("processing")])).toEqual({ status: "processing", processedCount: 1, failedAmount: 0 })
  })
  it("全部到账", () => expect(summarizePayoutBatch([row("completed")]).status).toBe("completed"))
  it("全部明确失败", () => expect(summarizePayoutBatch([row("failed", 2000)])).toEqual({ status: "failed", processedCount: 1, failedAmount: 2000 }))
  it("混合终态只计真实失败单金额", () => expect(summarizePayoutBatch([row("completed", 2000), row("failed", 1000)])).toEqual({ status: "partial", processedCount: 2, failedAmount: 1000 }))
})
