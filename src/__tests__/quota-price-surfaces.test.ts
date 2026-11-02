import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"

/**
 * 「免费多少分钟 / 3 天体验 / 多少钱」这三件事在**用户真正待着的页面**上可见。
 *
 * 依据：小咪近 30 天首问 9/11 条都在问这三件事。而练习页是沉浸路由，
 * 全站 TrialPromoBanner 会被 `isImmersivePracticeRoute` 排掉（避免盖题面），
 * 于是「正在练的人」反而一个入口都没有，只能练到时长耗尽撞付费墙。
 *
 * 两处补齐：
 *   1. 顶部横幅（全站/首页）次级文案带「免费档 N 分钟 · 月卡 ¥X 起」，窄屏隐藏；
 *   2. 练习页设置面板里一张「会员与体验」卡：可领就领，不能领就报价并去会员页。
 */
const ROOT = process.cwd()
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), "utf8")

describe("顶部横幅：免费额度 + 价格（不新增条、不挤窄屏）", () => {
  const src = read("src/components/home/TrialPromoBanner.tsx")

  it("额度与价格都走常量/定价表，不写字面量", () => {
    expect(src).toContain("FREE_PRACTICE_MINUTES_PER_DAY")
    expect(src).toContain("formatYuan(monthly.firstAmount)")
    expect(src).not.toMatch(/¥\s?\d/)
  })

  it("窄屏隐藏（横幅压在每一页顶上，不能再涨高）", () => {
    expect(src).toMatch(/hidden lg:inline text-xs/)
  })

  it("体验天数仍取 TRIAL_DAYS", () => {
    expect(src).toContain("{TRIAL_DAYS}")
  })
})

describe("练习页设置面板：会员与体验卡", () => {
  const src = read("src/components/home/learn/DictationPractice.tsx")
  const cardStart = src.indexOf('id="membershipCard"')
  const block = cardStart > -1 ? src.slice(cardStart - 600, cardStart + 900) : ""

  it("卡片存在并挂在设置面板里", () => {
    expect(cardStart).toBeGreaterThan(-1)
    expect(block).toContain("membershipCardValue")
  })

  it("有体验资格时点击领取（并重载使权益生效）", () => {
    expect(block).toContain("trialAvailable")
    expect(block).toContain("claimTrialAndReload()")
  })

  it("没有资格时报价并跳会员页（整页导航，与付费墙同口径）", () => {
    expect(block).toContain('window.location.assign("/home/membership")')
  })

  it("副标题：可领体验 / 月卡价 二选一，价格从 PLANS 取", () => {
    expect(src).toContain("const membershipCardValue = trialAvailable")
    expect(src).toMatch(/可领 \$\{TRIAL_DAYS\} 天体验/)
    expect(src).toContain("formatYuan(monthly.firstAmount)")
  })
})
