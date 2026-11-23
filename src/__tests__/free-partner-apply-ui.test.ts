import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

const ui = readFileSync("src/app/home/partner/FreePartnerApply.tsx", "utf8")
const membership = readFileSync("src/app/home/membership/MembershipPlans.tsx", "utf8")
const page = readFileSync("src/app/home/membership/page.tsx", "utf8")
const recruitV2 = readFileSync("src/app/home/partner-recruit-v2/PartnerRecruitV2.tsx", "utf8")
const recruitV3 = readFileSync("src/app/home/partner-recruit-v3/PartnerRecruitV3.tsx", "utf8")
const partnerJoin = readFileSync("src/app/home/partner/PartnerJoin.tsx", "utf8")

describe("免费申请入口", () => {
  /*
   * 两轮口径叠出来的现状：
   *   2026-11-21 —— 入口从付费卡里挪到会员权益页的介绍内容里，只留「申请资格」小字。
   *   2026-11-23 —— 付费卡里连那段「我们也提供免费申请通道…」的招徕语都删掉，只讲权益。
   * 所以下面的断言是「付费卡里一个都不许有」+「权益页那个小字还在」两条一起守。
   */
  it("套餐卡里不出现申请入口与招徕语", () => {
    expect(membership).not.toContain("FreePartnerApply")
    expect(membership).not.toContain("投入时间与精力学习")
  })

  it("入口退到会员权益页，只留一个「申请资格」小字", () => {
    expect(page).toContain('triggerLabel="申请资格"')
    expect(page).toContain('triggerClassName="membership-apply-quiet__link"')
    expect(page).not.toContain("免费申请通道")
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
