import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

const source = readFileSync("src/lib/payout/execute.ts", "utf8")
describe("提现授权收款人快照", () => {
  it("出款查询授权时传入持久化收款人，而非仅按用户查询", () => {
    // 双通道后收款人由 providerSnapshot() 统一取：支付宝只认快照，微信回退 openid
    expect(source).toContain("const recipient = providerSnapshot(row, provider)")
    expect(source).toContain("activeTransferAuthorization(row.partnerId, recipient)")
    expect(source).not.toContain("activeTransferAuthorization(row.partnerId)")
  })
  it("授权查询同时约束openid，保留非出款调用的可选参数兼容", () => {
    expect(source).toContain("activeTransferAuthorization(partnerId: string, recipientOpenid?: string)")
    expect(source).toContain("eq(partnerTransferAuthorizations.openid, recipientOpenid)")
    expect(source).toContain('eq(partnerTransferAuthorizations.state, "TAKING_EFFECT")')
    expect(source).toContain("eq(partnerTransferAuthorizations.sceneId, sceneId)")
  })
})
