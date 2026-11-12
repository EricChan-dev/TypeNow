import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
const read = (path: string) => readFileSync(path, "utf8")
describe("付款与免费申请邀请策略", () => {
  it("所有付款方案都检查邀请关系，仅数据库管理员例外", () => {
    const source = read("src/app/api/payment/create-order/route.ts")
    expect(source).toContain("if (!payer?.referredBy && !isAdminUser(payer))")
    expect(source).not.toContain("if (plan === LIFETIME_PLAN_KEY && !payer?.referredBy")
    expect(source).toContain("role: users.role")
  })
  it("免费申请保留邀请门禁但不创建支付或佣金", () => {
    const source = read("src/app/api/partner/apply/route.ts")
    expect(source).toContain("!applicant?.referredBy && !isAdminUser(applicant)")
    expect(source).toContain("db.insert(userFeedback)")
    expect(source).not.toContain("insert(partnerCommissions)")
    expect(source).not.toContain("insert(paymentOrders)")
    expect(source).not.toContain("triggerCommission(")
  })
  it("绑定状态保留真实bound，单独返回管理员例外", () => {
    const source = read("src/app/api/invite/bind/route.ts")
    expect(source).toContain("bound: Boolean(me.invitedBy)")
    expect(source).toContain("inviteExempt: isAdminUser(me)")
  })
})
