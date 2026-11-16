import { describe, expect, it } from "vitest"
import {
  COMMISSION_RATE,
  PARTNER_TIER_LABELS,
  SENIOR_PARTNER_COMMISSION_RATE,
  commissionRateFor,
  partnerPlanPercent,
} from "@/lib/partner-rules"

/**
 * 合伙人等级（普通 / 高级）对分佣的影响。
 *
 * 用户 2026-11 的口径：
 *   · 高级合伙人的**合伙人版**分佣 60%；
 *   · 会员卡与普通合伙人一致（首单 50% / 续签 30%）。
 *
 * 会员卡比例在 commit 28ef122d「取消 90 天归因窗口、调整佣金比例」里被
 * **有意**从 60% / 40% 下调到 50% / 30%（该 commit message 明写
 * 「会员卡：首单 50% / 续签 30%（原 60% / 40%）」），
 * 并由 attribution-window-and-partner-promo.test.ts 的
 * `not.toBe(0.6)` / `not.toBe(0.4)` 反向钉住「不许回退」。
 *
 * 这组断言的用途不是"证明代码这么写"，而是锁住**边界**：
 * 以后有人想让高级也涨会员卡，必须在这里显式改测试并说明原因。
 */
describe("合伙人等级与分佣比例", () => {
  it("普通合伙人维持原比例（合伙人版 50%）", () => {
    expect(commissionRateFor("partner", true)).toBe(COMMISSION_RATE.partner.first)
    expect(commissionRateFor("partner", true, "standard")).toBe(0.5)
    // 合伙人版是终身买断：first / renewal 同值
    expect(commissionRateFor("partner", false, "standard")).toBe(0.5)
  })

  it("高级合伙人只提高合伙人版：60%（首单与续签同值）", () => {
    expect(commissionRateFor("partner", true, "senior")).toBe(SENIOR_PARTNER_COMMISSION_RATE.first)
    expect(commissionRateFor("partner", false, "senior")).toBe(0.6)
  })

  it("会员卡不随等级变化", () => {
    for (const plan of ["monthly", "quarterly", "yearly"]) {
      expect(commissionRateFor(plan, true, "senior")).toBe(0.5)
      expect(commissionRateFor(plan, false, "senior")).toBe(0.3)
      expect(commissionRateFor(plan, true, "senior")).toBe(commissionRateFor(plan, true, "standard"))
    }
  })

  it("不传等级时按普通处理（存量调用点不受影响）", () => {
    expect(commissionRateFor("partner", true, undefined)).toBe(0.5)
  })

  it("后台展示文案与比例同源", () => {
    expect(partnerPlanPercent("standard")).toBe("50%")
    expect(partnerPlanPercent("senior")).toBe("60%")
    expect(PARTNER_TIER_LABELS.senior).toBe("高级合伙人")
    expect(PARTNER_TIER_LABELS.standard).toBe("普通合伙人")
  })
})
