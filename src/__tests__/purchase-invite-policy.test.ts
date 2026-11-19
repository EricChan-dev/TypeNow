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

  it("下单门禁提示覆盖会员与合伙人", () => {
    const source = read("src/app/api/payment/create-order/route.ts")
    expect(source).toContain("购买会员或开通合伙人需要先绑定邀请码。没有邀请码请联系客服获取。")
  })

  it("收银台只有在绑定接口成功时放行，并可从邀请码错误恢复原渠道", () => {
    const source = read("src/app/home/checkout/CheckoutClient.tsx")
    expect(source).toMatch(/fetch\("\/api\/invite\/bind"[\s\S]{0,220}bindRes\.ok/)
    expect(source).toMatch(/data\.code === "NEED_INVITE_CODE"[\s\S]{0,220}inviteAllowedRef\.current = false/)
    expect(source).toContain("pendingChannelRef.current = channel")
    expect(source).toMatch(/onBound=\{\(\) => \{[\s\S]{0,180}createOrder\(pendingChannelRef\.current\)/)
  })
})
