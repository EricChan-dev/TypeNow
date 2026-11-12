/**
 * 顶部体验会员入口条的状态判定（lib/trial-banner）。
 *
 * 2026-10-21 起体验档**全程**由本横幅负责：不再把最后 24 小时让给 ExpiryBanner
 * （ExpiryBanner 因此不再处理 trial 档），避免两行黄条叠加、也保证体验期内
 * 顶部始终有一条带倒计时的引导付费横幅。
 *
 * 互斥关系（领取态 / 倒计时态 / 不显示）仍靠单测钉住 —— 一旦被破坏，表现是
 * 「领完 3 天体验后横幅立刻消失」这类只有真跑才能发现的问题。
 */
import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"
import { trialBannerState, formatTrialCountdown } from "@/lib/trial-banner"

const NOW = new Date("2026-10-20T12:00:00Z")
const plus = (ms: number) => new Date(NOW.getTime() + ms)
const DAY = 86_400_000

describe("trialBannerState", () => {
  it("付费档优先于旧的未领取标记", () => {
    for (const tier of ["monthly", "quarterly", "yearly", "partner"]) {
      expect(trialBannerState(true, tier, plus(30 * DAY), NOW)).toBeNull()
    }
  })
  it("未领取 → 领取态（与档位无关）", () => {
    expect(trialBannerState(true, "free", null, NOW)).toEqual({ kind: "claim" })
    expect(trialBannerState(true, "trial", plus(2 * DAY), NOW)).toEqual({ kind: "claim" })
  })

  it("体验会员剩 3 天 → 显示剩余天数（刚领取的那一刻就要显示）", () => {
    expect(trialBannerState(false, "trial", plus(3 * DAY), NOW)).toEqual({
      kind: "remaining",
      daysLeft: 3,
      expiresAt: plus(3 * DAY).getTime(),
    })
  })

  it("体验会员剩 2 天 → 显示剩余 2 天", () => {
    expect(trialBannerState(false, "trial", plus(1.5 * DAY), NOW)).toEqual({
      kind: "remaining",
      daysLeft: 2,
      expiresAt: plus(1.5 * DAY).getTime(),
    })
  })

  it("剩 24 小时及以内 → 仍然显示（体验期全程归本横幅，秒级倒计时兜底）", () => {
    expect(trialBannerState(false, "trial", plus(DAY), NOW)).toEqual({
      kind: "remaining",
      daysLeft: 1,
      expiresAt: plus(DAY).getTime(),
    })
    expect(trialBannerState(false, "trial", plus(2 * 3600_000), NOW)).toEqual({
      kind: "remaining",
      daysLeft: 1,
      expiresAt: plus(2 * 3600_000).getTime(),
    })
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

describe("formatTrialCountdown", () => {
  it("未满一天 → hh:mm:ss，无天数前缀", () => {
    expect(formatTrialCountdown(NOW.getTime() + 2 * 3600_000 + 60_000 + 5_000, NOW.getTime())).toBe("02:01:05")
  })

  it("满一天 → 「N天 hh:mm:ss」", () => {
    expect(formatTrialCountdown(NOW.getTime() + DAY + 3600_000, NOW.getTime())).toBe("1天 01:00:00")
  })

  it("已过期 → 00:00:00（不出现负数）", () => {
    expect(formatTrialCountdown(NOW.getTime() - 1000, NOW.getTime())).toBe("00:00:00")
  })
})

describe("领取态文案（TrialPromoBanner）", () => {
  const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), "utf8")

  it("与首屏弹窗口径一致：说不限时长 + 全站随便练，而不是只说解锁课程", () => {
    const src = read("src/components/home/TrialPromoBanner.tsx")
    expect(src).toContain("不限时长")
    expect(src).toContain("全站随便练")
    // 旧口径（只提课程范围、没提「不限时」）不能再出现在**渲染文案**里；
    // 注释里引用旧措辞是允许的，所以这里断言带中文逗号的整片旧句。
    expect(src).not.toContain("，解锁全部课程")
    expect(src).toContain("TRIAL_DAYS")
  })

  it("「新用户福利 ·」只在 ≥sm 显示（390px 手机上带着它横幅会从 65px 涨到 85px）", () => {
    const src = read("src/components/home/TrialPromoBanner.tsx")
    expect(src).toContain('className="hidden sm:inline"')
  })
})
