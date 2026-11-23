import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

const ui = readFileSync("src/app/home/partner/FreePartnerApply.tsx", "utf8")
const membership = readFileSync("src/app/home/membership/MembershipPlans.tsx", "utf8")
const page = readFileSync("src/app/home/membership/page.tsx", "utf8")

describe("免费申请入口", () => {
  it("会员权益页复用申请弹窗，但入口不在付费卡里（2026-11-21 弱化）", () => {
    // 套餐卡（MembershipPlans）里不能再出现申请入口与那段解释文案
    expect(membership).not.toContain("FreePartnerApply")
    expect(membership).not.toContain("投入时间与精力学习")
    // 改挂在会员权益页的介绍内容里，且只有「申请资格」四个字
    expect(page).toContain('triggerLabel="申请资格"')
    expect(page).toContain('triggerClassName="membership-apply-quiet__link"')
    expect(page).not.toContain("免费申请通道")
  })
  it("使用原生模态框，提交独立身份字段和明确同意", () => {
    expect(ui).toContain(".showModal()")
    expect(ui).toContain("<dialog")
    for (const field of ["realName", "idNumber", "identityConsent", "note"]) {
      expect(ui).toContain(`form.append("${field}"`)
    }
    expect(ui).toContain("我单独同意")
    expect(ui).toContain("onClose={clearIdentity}")
    expect(ui).not.toContain("localStorage")
    expect(ui).not.toContain('type="file"')
  })
})
