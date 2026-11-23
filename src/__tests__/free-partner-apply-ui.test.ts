import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

const ui = readFileSync("src/app/home/partner/FreePartnerApply.tsx", "utf8")
const membership = readFileSync("src/app/home/membership/MembershipPlans.tsx", "utf8")
const recruitV2 = readFileSync("src/app/home/partner-recruit-v2/PartnerRecruitV2.tsx", "utf8")
const recruitV3 = readFileSync("src/app/home/partner-recruit-v3/PartnerRecruitV3.tsx", "utf8")
const partnerJoin = readFileSync("src/app/home/partner/PartnerJoin.tsx", "utf8")

describe("免费申请入口", () => {
  /*
   * 2026-11-23 用户口径：购买页把免费入口收掉，只介绍权益。
   * 这条测试原来断言的是反面（购买页必须挂 <FreePartnerApply />），
   * 现在反过来守——防止哪天「顺手补个免费入口」又把招徕语放回收银台。
   * 注意别把它理解成「免费通道下线了」：下面一条守着出口还在。
   */
  it("购买页不挂免费入口，也不出现免费招徕语", () => {
    expect(membership).not.toContain("<FreePartnerApply")
    expect(membership).not.toContain("投入时间与精力学习")
  })

  it("免费通道仍在招募页与合伙人中心，合规出口未断", () => {
    expect(recruitV2).toContain("<FreePartnerApply")
    expect(recruitV3).toContain("<FreePartnerApply")
    expect(partnerJoin).toContain("<FreePartnerApply")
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
