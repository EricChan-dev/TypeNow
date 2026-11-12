import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

const ui = readFileSync("src/app/home/partner/FreePartnerApply.tsx", "utf8")
const membership = readFileSync("src/app/home/membership/MembershipPlans.tsx", "utf8")

describe("免费申请入口", () => {
  it("会员中心直接复用申请弹窗而非跳转招募页", () => {
    expect(membership).toContain("<FreePartnerApply />")
    expect(membership).not.toContain('<a href="/home/partner">申请免费开通</a>')
    expect(membership).toContain("投入时间与精力学习")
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
