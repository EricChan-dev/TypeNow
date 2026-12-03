import { describe, expect, it } from "vitest"
import {
  COMMISSION_RATE,
  EXPERT_PARTNER_COMMISSION_RATE,
  PARTNER_TIER_LABELS,
  SENIOR_PARTNER_COMMISSION_RATE,
  commissionRateFor,
  partnerPlanPercent,
} from "@/lib/partner-rules"

/**
 * 合伙人等级（普通 / 高级 / 资深 / 战略）对分佣的影响。
 *
 * 当前口径（2026-12-04 调整，合伙人版终身买断，只看这一档产品）：
 *   · 普通 60%（高级历史兼容档同为 60%）、资深 70%、战略 80%；
 *   · 会员卡与普通合伙人一致：**首单 60% / 续签 50%**。
 *
 * 这组断言的用途不是"证明代码这么写"，而是锁住**边界**：
 * 以后有人想让等级影响会员卡比例，必须在这里显式改测试并说明原因。
 */
describe("合伙人等级与分佣比例", () => {
  it("普通合伙人合伙人版基准比例为 60%（首单与续签同值）", () => {
    expect(commissionRateFor("partner", true)).toBe(COMMISSION_RATE.partner.first)
    expect(commissionRateFor("partner", true, "standard")).toBe(0.6)
    // 合伙人版是终身买断：first / renewal 同值
    expect(commissionRateFor("partner", false, "standard")).toBe(0.6)
  })

  it("高级合伙人历史兼容档保持 60%（首单与续签同值）", () => {
    expect(commissionRateFor("partner", true, "senior")).toBe(SENIOR_PARTNER_COMMISSION_RATE.first)
    expect(commissionRateFor("partner", false, "senior")).toBe(0.6)
  })

  it("资深合伙人只提高合伙人版：70%（首单与续签同值）", () => {
    expect(commissionRateFor("partner", true, "expert")).toBe(EXPERT_PARTNER_COMMISSION_RATE.first)
    expect(commissionRateFor("partner", false, "expert")).toBe(0.7)
    expect(partnerPlanPercent("expert")).toBe("70%")
    expect(PARTNER_TIER_LABELS.expert).toBe("资深合伙人")
    // 档位顺序：高级 < 资深 < 战略，任一档都不该被别的档覆盖
    expect(commissionRateFor("partner", true, "senior")).toBeLessThan(
      commissionRateFor("partner", true, "expert"),
    )
    expect(commissionRateFor("partner", true, "expert")).toBeLessThan(
      commissionRateFor("partner", true, "strategic"),
    )
  })

  it("战略合伙人仅提高合伙人版分佣至 80%", () => {
    expect(commissionRateFor("partner", true, "strategic")).toBe(0.8)
    expect(commissionRateFor("partner", false, "strategic")).toBe(0.8)
    expect(partnerPlanPercent("strategic")).toBe("80%")
    expect(PARTNER_TIER_LABELS.strategic).toBe("战略合伙人")
  })

  it("会员卡不随等级变化", () => {
    for (const plan of ["monthly", "quarterly", "yearly"]) {
      expect(commissionRateFor(plan, true, "strategic")).toBe(0.6)
      expect(commissionRateFor(plan, false, "strategic")).toBe(0.5)
      expect(commissionRateFor(plan, true, "senior")).toBe(0.6)
      expect(commissionRateFor(plan, false, "senior")).toBe(0.5)
      expect(commissionRateFor(plan, true, "senior")).toBe(commissionRateFor(plan, true, "standard"))
      expect(commissionRateFor(plan, true, "expert")).toBe(0.6)
      expect(commissionRateFor(plan, false, "expert")).toBe(0.5)
      expect(commissionRateFor(plan, true, "expert")).toBe(commissionRateFor(plan, true, "standard"))
    }
  })

  it("不传等级时按普通处理（默认 60%）", () => {
    expect(commissionRateFor("partner", true, undefined)).toBe(0.6)
  })

  it("后台展示文案与比例同源", () => {
    expect(partnerPlanPercent("standard")).toBe("60%")
    expect(partnerPlanPercent("senior")).toBe("60%")
    expect(partnerPlanPercent("expert")).toBe("70%")
    expect(partnerPlanPercent("strategic")).toBe("80%")
    expect(PARTNER_TIER_LABELS.senior).toBe("高级合伙人")
    expect(PARTNER_TIER_LABELS.standard).toBe("普通合伙人")
  })
})
