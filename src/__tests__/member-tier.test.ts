/**
 * 「当前方案」判定（lib/pricing 的 isOnPaidSubscription）。
 *
 * 背景（2026-11 用户反馈）：体验会员期间想升级会员卡，卡头却挂着「当前方案」、
 * CTA 变成不可点的死标签 —— 因为判定用的是 `users.is_pro`，而体验会员的
 * is_pro 也是 1。付费档、体验档、免费档三者在 is_pro 上分不开，唯一能区分的是
 * memberTier。这个文件把口径钉在 memberTier 上，并锁住「别再用 isPro 判」。
 */
import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"
import { isOnPaidSubscription, SUBSCRIPTION_TIER_KEYS } from "@/lib/pricing"

const ROOT = process.cwd()
const read = (f: string) => fs.readFileSync(path.join(ROOT, f), "utf8")
function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1")
}

describe("isOnPaidSubscription", () => {
  it("月 / 季 / 年三个付费档都算「当前方案」", () => {
    expect(isOnPaidSubscription("monthly")).toBe(true)
    expect(isOnPaidSubscription("quarterly")).toBe(true)
    expect(isOnPaidSubscription("yearly")).toBe(true)
  })

  it("**体验会员不算** —— 否则体验期用户升不了级（本次修的 bug）", () => {
    expect(isOnPaidSubscription("trial")).toBe(false)
  })

  it("免费用户与合伙人都不算会员卡当前档", () => {
    expect(isOnPaidSubscription("free")).toBe(false)
    expect(isOnPaidSubscription("partner")).toBe(false)
  })

  it("未知取值一律 false，不抛异常", () => {
    expect(isOnPaidSubscription("")).toBe(false)
    expect(isOnPaidSubscription("lifetime")).toBe(false)
    expect(isOnPaidSubscription("MONTHLY")).toBe(false)
  })
})

describe("SUBSCRIPTION_TIER_KEYS", () => {
  it("只管订阅三档，不含终身的合伙人版", () => {
    expect([...SUBSCRIPTION_TIER_KEYS]).toEqual(["monthly", "quarterly", "yearly"])
  })
})

describe("结算页：当前方案只看 memberTier（防回退）", () => {
  const plans = stripComments(read("src/app/home/membership/MembershipPlans.tsx"))
  const page = stripComments(read("src/app/home/membership/page.tsx"))

  it("MembershipPlans 不再接收 / 使用 isPro", () => {
    // isPro 在体验会员身上也是 true，用它判「当前方案」= 体验用户无法升级
    expect(plans).not.toContain("isPro=")
    expect(plans).not.toMatch(/\bisPro\b/)
    expect(plans).toContain("isOnPaidSubscription(memberTier)")
  })

  it("会员页不再把 isPro 传下去", () => {
    expect(page).not.toMatch(/isPro=\{[^}]*\}/)
    expect(page).toContain("memberTier={memberTier}")
  })
})
