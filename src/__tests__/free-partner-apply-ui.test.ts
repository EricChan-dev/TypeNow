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
   * 三轮口径最终收成这样：
   *   2026-10-24 —— 付费卡里那张「专属推广分佣特权」微卡换成权益说明，去掉比例数字。
   *   2026-11-21 —— 入口从付费卡挪到会员权益页，只留「申请资格」小字。
   *   2026-11-23 —— 付费页只介绍权益，招徕语和小字一起删干净。
   * 所以断言是「付费页两处都不许有入口」+「招募侧出口还在」，一正一反同时守。
   */
  it("套餐卡里不出现申请入口与招徕语", () => {
    expect(membership).not.toContain("FreePartnerApply")
    expect(membership).not.toContain("投入时间与精力学习")
  })

  it("会员权益页也不留入口，只介绍权益", () => {
    // 11-21 曾在这里留一枚「申请资格」小字，11-23 口径再收一层，连小字一起删
    expect(page).not.toContain("<FreePartnerApply")
    expect(page).not.toContain('triggerLabel="申请资格"')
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
