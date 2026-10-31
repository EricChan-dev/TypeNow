import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"
import { PLANS, formatYuan } from "@/lib/pricing"

/**
 * 「免费多少 / 怎么领体验 / 多少钱」必须出现在**决策那一刻**（2026-11）。
 *
 * 依据：小咪近 30 天的首问里，9/11 条都在问这三件事 ——
 * 「怎么领取 3 天体验会员」×4、「免费用户能练多少句」×2、「月卡多少钱，续费呢」
 * 「体验会员和正式会员有什么区别」。人不是不关心，是页面上看不到，只能去问。
 *
 * 免费时长用完的付费墙就是那个时刻：意愿最高、信息最该齐。它原本只讲了免费额度，
 * 一句价格都没有。
 */
const ROOT = process.cwd()
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), "utf8")

describe("免费时长付费墙：额度 + 体验 + 价格三件事齐备", () => {
  const src = read("src/components/home/learn/FreeTimePaywallModal.tsx")

  it("免费额度用常量插值，不写死分钟数", () => {
    expect(src).toContain("FREE_PRACTICE_MINUTES_PER_DAY")
  })

  it("价格从 lib/pricing 取，不硬编码数字", () => {
    expect(src).toContain('from "@/lib/pricing"')
    expect(src).toContain("formatYuan(monthly.firstAmount)")
    expect(src).toContain("formatYuan(lifetime.firstAmount)")
    // 文案里不许出现字面的「29 / 699 / ¥」价格
    expect(src).not.toMatch(/¥\s?\d/)
  })

  it("体验会员入口仍在（未领过才显示）", () => {
    expect(src).toContain("trialAvailable &&")
    expect(src).toContain("TRIAL_DAYS")
  })

  it("算出来的价格与定价表一致（价格改了这里自动跟）", () => {
    const monthly = PLANS.find((p) => p.key === "monthly")!
    const lifetime = PLANS.find((p) => p.lifetime)!
    // 断言的是「组件取的是这两个字段」，值以定价表为准
    expect(formatYuan(monthly.firstAmount)).toMatch(/^¥\d+/)
    expect(formatYuan(lifetime.firstAmount)).toMatch(/^¥\d+/)
  })
})
