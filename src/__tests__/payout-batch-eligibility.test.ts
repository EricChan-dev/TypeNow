import { describe, expect, it } from "vitest"
import { isPayoutBatchDue } from "@/lib/payout/batch-eligibility"

describe("批次到期边界", () => {
  it("上海午夜前拒绝次日批次", () => {
    expect(isPayoutBatchDue("2026-11-12", new Date("2026-11-11T15:59:59Z"))).toBe(false)
  })
  it("上海午夜允许当日及历史批次", () => {
    const now = new Date("2026-11-11T16:00:00Z")
    expect(isPayoutBatchDue("2026-11-12", now)).toBe(true)
    expect(isPayoutBatchDue("2026-11-10", now)).toBe(true)
    expect(isPayoutBatchDue("2026-11-13", now)).toBe(false)
  })
  it("拒绝格式错误和不存在的日期", () => {
    for (const date of ["2026-02-30", "2026-2-01", "garbage", "2026-13-01", ""]) {
      expect(isPayoutBatchDue(date)).toBe(false)
    }
    expect(isPayoutBatchDue("2026-01-01", new Date("invalid"))).toBe(false)
  })
})
