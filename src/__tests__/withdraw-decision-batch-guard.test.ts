import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

const source = readFileSync("src/app/api/admin/withdrawals/[id]/decision/route.ts", "utf8")
describe("人工审核与批次领取的竞态保护", () => {
  it("即时出款保留渠道快照并服从开关，不能跨渠道降级", () => {
    for (const field of ["payoutProvider", "payoutAccountSnapshot", "payoutRealNameSnapshot"]) {
      expect(source).toContain(`${field}: withdrawalRequests.${field}`)
    }
    const send = source.indexOf("executePendingWithdrawal({ ...full, payoutProvider: provider })")
    // 双通道后：按单子自己的 provider 判断渠道开关与配置，绝不静默降级到另一通道
    for (const guard of [
      "const channelEnabled =",
      "provider === \"wechat\" ? channelConfig.payoutWechatEnabled : channelConfig.payoutAlipayEnabled",
      "if (!payoutChannelReady(provider))",
      "if (full.payoutBatchId)",
    ]) {
      expect(source.indexOf(guard)).toBeGreaterThan(-1)
      expect(source.indexOf(guard)).toBeLessThan(send)
    }
  })
  it("驳回事务锁内重新检查批次归属", () => {
    expect(source).toContain("status: withdrawalRequests.status, payoutBatchId: withdrawalRequests.payoutBatchId")
    expect(source).toContain('if (locked?.status !== "pending" || locked.payoutBatchId) throw new Error("CONFLICT")')
  })
  it("驳回和审核/手工到账两处写入均要求尚未入批次", () => {
    const guard = '.where(and(eq(withdrawalRequests.id, id), eq(withdrawalRequests.status, "pending"), isNull(withdrawalRequests.payoutBatchId)))'
    expect(source.split(guard).length - 1).toBe(2)
    expect(source.split('if (affectedRows(updated) === 0) throw new Error("CONFLICT")').length - 1).toBe(2)
  })
})
