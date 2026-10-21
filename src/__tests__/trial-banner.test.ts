/**
 * 顶部体验会员入口条的状态判定（lib/trial-banner）。
 *
 * 三种状态必须互斥且有明确的交接点，否则会出现两类只在真跑时才暴露的问题：
 *  · 领完 3 天体验后横幅立刻消失（门槛写成「剩余 > 3 天」永远不会成立）；
 *  · 与到期倒计时黄条同时渲染，顶部叠两行。
 */
import { describe, it, expect } from "vitest"
import { trialBannerState } from "@/lib/trial-banner"

const NOW = new Date("2026-10-20T12:00:00Z")
const plus = (ms: number) => new Date(NOW.getTime() + ms)
const DAY = 86_400_000

describe("trialBannerState", () => {
  it("未领取 → 领取态（与档位无关）", () => {
    expect(trialBannerState(true, "free", null, NOW)).toEqual({ kind: "claim" })
    expect(trialBannerState(true, "trial", plus(2 * DAY), NOW)).toEqual({ kind: "claim" })
  })

  it("体验会员剩 3 天 → 显示剩余天数（刚领取的那一刻就要显示）", () => {
    expect(trialBannerState(false, "trial", plus(3 * DAY), NOW)).toEqual({
      kind: "remaining",
      daysLeft: 3,
    })
  })

  it("体验会员剩 2 天 → 显示剩余 2 天", () => {
    expect(trialBannerState(false, "trial", plus(1.5 * DAY), NOW)).toEqual({
      kind: "remaining",
      daysLeft: 2,
    })
  })

  it("剩 24 小时及以内 → 不显示（交给 ExpiryBanner 的按小时倒计时）", () => {
    expect(trialBannerState(false, "trial", plus(DAY), NOW)).toBeNull()
    expect(trialBannerState(false, "trial", plus(2 * 3600_000), NOW)).toBeNull()
  })

  it("已过期 / 付费档 / 合伙人 / 免费未领过 → 都不显示", () => {
    expect(trialBannerState(false, "trial", plus(-DAY), NOW)).toBeNull()
    expect(trialBannerState(false, "monthly", plus(10 * DAY), NOW)).toBeNull()
    expect(trialBannerState(false, "yearly", plus(300 * DAY), NOW)).toBeNull()
    expect(trialBannerState(false, "partner", null, NOW)).toBeNull()
    expect(trialBannerState(false, "free", null, NOW)).toBeNull()
  })

  it("pro_expires 为空 → 不显示（读不到到期时间就不能承诺倒计时）", () => {
    expect(trialBannerState(false, "trial", null, NOW)).toBeNull()
  })

  it("非法日期字符串 → 不显示，不抛异常", () => {
    expect(trialBannerState(false, "trial", "not-a-date", NOW)).toBeNull()
  })
})
