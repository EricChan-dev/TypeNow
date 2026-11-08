import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"
import {
  MIN_CHARGE_FEN,
  MIN_CREDIT_FEN,
  UPGRADE_CREDIT_ENABLED,
  planRank,
  quotePurchase,
  remainingValueFen,
} from "@/lib/membership-upgrade"
import { findPlan, planAmount, planDiscount, planPriceNote } from "@/lib/pricing"

/**
 * 订阅会员的三件事（P0 / P1 / P2），一套契约：
 *
 *   P0 · 已经是合伙人（终身档）的人不能再下单 —— 服务端 409，且必须早于任何
 *        微信下单调用（一旦调了，微信侧就真有一笔可付的订单）。
 *   P1 · 会员中心的 CTA 要分三态：没买过 / 已订阅（可续费、可升级）/
 *        已是终身（没有按钮）。此前「当前方案」是个死标签，付费用户无法续费。
 *   P2 · 升级到终身档时，把当前订阅**未用完的价值**折算成抵扣；
 *        月/季/年之间的升级**不**折算（时长本来就顺延，剩余天数一天不丢，
 *        再打折等于同一段时长被给两次）。
 *
 * vitest 是 node 环境、没有 jsdom，所以组件/路由层只能做源码断言 ——
 * 与项目其它测试一致。
 */

const ROOT = process.cwd()
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), "utf8")
function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1")
}

const DAY = 86_400_000
const START = new Date("2026-11-01T00:00:00Z")
const at = (days: number) => new Date(START.getTime() + days * DAY)

describe("档位高低", () => {
  it("月 < 季 < 年 < 终身", () => {
    expect(planRank("monthly")).toBeLessThan(planRank("quarterly"))
    expect(planRank("quarterly")).toBeLessThan(planRank("yearly"))
    expect(planRank("yearly")).toBeLessThan(planRank("partner"))
  })

  it("未知档位当作最低（不抛错、不误判成升级）", () => {
    expect(planRank("nope")).toBe(0)
    expect(planRank("trial")).toBe(0)
    expect(planRank("free")).toBe(0)
  })
})

describe("剩余价值折算", () => {
  it("按走过的时长等比折算，向下取整到分", () => {
    // 30 天的月卡（¥29）走过 10 天，剩 20 天 → 2900 × 20/30 = 1933.33 → 1933
    const credit = remainingValueFen(
      { plan: "monthly", paidFen: 2900, startsAt: START, expiresAt: at(30) },
      at(10)
    )
    expect(credit).toBe(1933)
  })

  it("一天没用 → 接近全额（不超过实付）", () => {
    const credit = remainingValueFen(
      { plan: "monthly", paidFen: 2900, startsAt: START, expiresAt: at(30) },
      START
    )
    expect(credit).toBe(2900)
  })

  it("已过期 → 0", () => {
    expect(
      remainingValueFen(
        { plan: "monthly", paidFen: 2900, startsAt: START, expiresAt: at(30) },
        at(31)
      )
    ).toBe(0)
  })

  it("没实付金额（管理员赠送 / 体验会员）→ 0", () => {
    expect(
      remainingValueFen({ plan: "monthly", paidFen: 0, startsAt: START, expiresAt: at(30) }, at(1))
    ).toBe(0)
  })

  it("时长为 0 或反了 → 0（不做除零）", () => {
    expect(
      remainingValueFen({ plan: "monthly", paidFen: 2900, startsAt: START, expiresAt: START })
    ).toBe(0)
  })

  it("时间字段是字符串（MySQL datetime 直出）也能算", () => {
    const credit = remainingValueFen(
      {
        plan: "monthly",
        paidFen: 2900,
        startsAt: "2026-11-01T00:00:00.000Z",
        expiresAt: "2026-12-01T00:00:00.000Z",
      },
      at(10)
    )
    expect(credit).toBe(1933)
  })

  it("脏时间（不可解析）→ 0，不返回 NaN", () => {
    const credit = remainingValueFen(
      { plan: "monthly", paidFen: 2900, startsAt: "oops", expiresAt: at(30) },
      at(1)
    )
    expect(credit).toBe(0)
    expect(Number.isNaN(credit)).toBe(false)
  })
})

describe("下单报价", () => {
  const basis = {
    plan: "monthly",
    paidFen: 2900,
    startsAt: START,
    expiresAt: at(30),
  }

  it("月卡剩 20 天升终身档 → 抵扣 ¥19.33", () => {
    const q = quotePurchase({
      targetPlan: "partner",
      baseFen: 69900,
      current: basis,
      now: at(10),
    })
    expect(q.creditFen).toBe(1933)
    expect(q.payableFen).toBe(69900 - 1933)
    expect(q.originalFen).toBe(69900)
    expect(q.creditFen + q.payableFen).toBe(q.originalFen)
  })

  it("月卡升年卡 → 不折算：新的时长从当前到期日顺延，剩余天数一天不丢", () => {
    const q = quotePurchase({ targetPlan: "yearly", baseFen: 19900, current: basis, now: at(10) })
    expect(q.creditFen).toBe(0)
    expect(q.payableFen).toBe(19900)
  })

  it("第一次购买（没有当前订阅）→ 不折算", () => {
    const q = quotePurchase({ targetPlan: "partner", baseFen: 69900, current: null })
    expect(q.creditFen).toBe(0)
    expect(q.payableFen).toBe(69900)
  })

  it("已经是合伙人 → 不折算（服务端另有 409 守卫）", () => {
    const q = quotePurchase({
      targetPlan: "partner",
      baseFen: 69900,
      current: { ...basis, plan: "partner" },
      now: at(1),
    })
    expect(q.creditFen).toBe(0)
  })

  it("少于 ¥1 的抵扣直接忽略（账单上不该出现 ¥698.99）", () => {
    // 月卡只剩 1 天：2900 × 1/30 = 96 分 < 100
    const q = quotePurchase({ targetPlan: "partner", baseFen: 69900, current: basis, now: at(29) })
    expect(96).toBeLessThan(MIN_CREDIT_FEN)
    expect(q.creditFen).toBe(0)
    expect(q.payableFen).toBe(69900)
  })

  it("抵扣不能把实收压到 0：至少留 1 分给微信支付", () => {
    const q = quotePurchase({
      targetPlan: "partner",
      baseFen: 200,
      current: { plan: "monthly", paidFen: 2900, startsAt: START, expiresAt: at(30) },
      now: at(1),
    })
    expect(q.payableFen).toBe(MIN_CHARGE_FEN)
    expect(q.creditFen).toBe(199)
  })

  it("未知目标档不折算", () => {
    const q = quotePurchase({ targetPlan: "lifetime", baseFen: 69900, current: basis, now: at(1) })
    expect(q.creditFen).toBe(0)
  })
})

describe("P0 · 重复购买守卫在服务端", () => {
  const src = stripComments(read("src/app/api/payment/create-order/route.ts"))

  it("已是合伙人 → 409 且带机器可读的 code", () => {
    expect(src).toContain("payer?.isPartner")
    expect(src).toContain("ALREADY_PARTNER")
    expect(src).toContain("status: 409")
  })

  it("守卫必须早于任何微信下单调用（否则微信侧已留下一笔可付订单）", () => {
    const guardIdx = src.indexOf("ALREADY_PARTNER")
    expect(guardIdx).toBeGreaterThan(-1)
    for (const call of ["createJsapiOrder(", "createH5Order(", "createNativeOrder("]) {
      const callIdx = src.indexOf(call)
      expect(callIdx).toBeGreaterThan(-1)
      expect(guardIdx).toBeLessThan(callIdx)
    }
  })

  it("抵扣金额在服务端算，并随响应返回给前端展示", () => {
    expect(src).toContain("quotePurchase({")
    expect(src).toContain("credit_amount: quote.creditFen")
    // 实付金额用的是报价里的 payable，而不是标价
    expect(src).toContain("quote.payableFen")
  })
})

describe("P1 · CTA 三态", () => {
  const plans = stripComments(read("src/app/home/membership/MembershipPlans.tsx"))

  it("付费订阅者能续费（不再是不可点的「当前方案」）", () => {
    expect(plans).toContain("proCtaLabel")
    expect(plans).toContain("续费${tier.label}")
    expect(plans).toContain("升级为${tier.label}")
  })

  it("合伙人没有会员卡按钮，只有一句说明", () => {
    expect(plans).toContain("已含会员卡全部权益")
  })

  it("合伙人卡的 CTA 会显示抵扣后的文案", () => {
    expect(plans).toContain("partnerCreditFen")
  })
})

describe("P2 · 抵扣额度由服务端页面算出并展示", () => {
  it("会员页把额度传给套餐卡", () => {
    const page = stripComments(read("src/app/home/membership/page.tsx"))
    expect(page).toContain("getUpgradeBasis(user.id)")
    expect(page).toContain("partnerCreditFen={partnerCreditFen}")
  })

  it("收银台把「原价 / 已抵扣」摊开写清楚", () => {
    // 2026-11：付款弹窗（CheckoutModal）已被收银台整页取代，断言跟着搬到新组件上
    // —— 抵扣金额必须由服务端 create-order 返回后摊开显示，前端不得自己算一遍。
    const cashier = read("src/app/home/checkout/CheckoutClient.tsx")
    expect(cashier).toContain("已抵扣")
    expect(cashier).toContain("credit_amount")
  })
})

/**
 * 2026-11 回归：老用户升级合伙人版被要 ¥1999。
 *
 * 线上真实发生过：用户看到「应付 ¥1970.01 / 抵扣 ¥28.99」。
 * 两个原因叠加 ——
 *   ① `planAmount` 对非首购返回 `standardAmount`，而终身档的 standardAmount
 *      是 ¥1999 的划线原价锚点（从未真实成交过）；
 *   ② 升级抵扣把 ¥28.99 从 1999 里减掉，看起来像"原价 1999"。
 */
describe("合伙人版定价：任何人都是 ¥699", () => {
  it("非首购（老会员升级）也是现价 ¥699，不是划线原价 ¥1999", () => {
    expect(planAmount("partner", true)).toBe(69900)
    expect(planAmount("partner", false)).toBe(69900)
  })

  it("订阅三档不受影响：非首购仍是 standardAmount（与首购同价）", () => {
    expect(planAmount("monthly", false)).toBe(2900)
    expect(planAmount("yearly", false)).toBe(19900)
  })

  it("划线原价是 ¥999，且只是展示锚点（standardAmount 已与现价同值）", () => {
    // 2026-11-02：划线锚点从 standardAmount 移回 listAmount。把锚点放在
    // standardAmount 上正是「老用户被迫按原价付」的成因，这次一并拆开了。
    expect(findPlan("partner")?.listAmount).toBe(99900)
    expect(findPlan("partner")?.standardAmount).toBe(69900)
  })
})

describe("升级抵扣已关闭（2026-11 产品决策）", () => {
  it("开关为 false", () => {
    expect(UPGRADE_CREDIT_ENABLED).toBe(false)
  })

  it("下单路由按开关传 current，关闭时实付 = 现价", () => {
    const src = fs.readFileSync(
      path.join(process.cwd(), "src/app/api/payment/create-order/route.ts"),
      "utf8",
    )
    expect(src).toContain("UPGRADE_CREDIT_ENABLED && plan === LIFETIME_PLAN_KEY")
  })

  it("会员中心不再展示抵扣金额", () => {
    const src = fs.readFileSync(
      path.join(process.cwd(), "src/app/home/membership/page.tsx"),
      "utf8",
    )
    expect(src).toContain("UPGRADE_CREDIT_ENABLED && !isPartner")
  })

  it("折算实现本身保留（将来恢复只改开关）", () => {
    const q = quotePurchase({
      targetPlan: "partner",
      baseFen: 69900,
      current: {
        plan: "yearly",
        paidFen: 19900,
        startsAt: new Date("2026-01-01T00:00:00Z"),
        expiresAt: new Date("2027-01-01T00:00:00Z"),
      },
      now: new Date("2026-12-01T00:00:00Z"),
    })
    expect(q.creditFen).toBeGreaterThan(0)
    expect(q.originalFen).toBe(69900)
  })
})

/**
 * 2026-11-02：会员卡**首购与续费同价**，但**重新挂上划线原价**（39 / 99 / 299）。
 *
 * 这一组断言在 2026-11 时是反的：当时删掉了 `listAmount`，理由是「首购续费同价
 * 时挂原价 39，会让用户以为续费要按 39 收」，且 39/109/299 从未真实成交过。
 *
 * 现在产品决策覆盖了那条结论（用户：「不接受续费涨价，就这样，不去掉划线价」），
 * 所以这里锁的是**当前事实**：
 *   · 实收价没变（首购＝续费＝29/79/199），划线价纯属展示锚点；
 *   · `standardAmount` 仍然等于 `firstAmount` —— **这一条不能破**，
 *     它保证「任何人续费都不会被按划线价收」；
 *   · 合规风险（虚构原价）已在 `lib/pricing` 文件头留痕，决策归属用户。
 *
 * 若将来要合规收紧，把 `listAmount` 删掉即可，届时把下面两组断言改回"无划线价"。
 */
describe("会员卡定价：首购与续费同价，但挂了划线原价（2026-11-02 决策）", () => {
  const TIERS: Array<[string, number, number]> = [
    ["monthly", 2900, 3900],
    ["quarterly", 7900, 9900],
    ["yearly", 19900, 29900],
  ]

  it.each(TIERS)("%s：首购与续费都是同一口价", (key, fen) => {
    expect(planAmount(key, true)).toBe(fen)
    expect(planAmount(key, false)).toBe(fen)
  })

  it.each(TIERS)("%s：standardAmount 必须等于 firstAmount（否则续费会被按原价收）", (key, fen) => {
    const plan = findPlan(key)
    expect(plan?.standardAmount).toBe(fen)
    expect(plan?.firstAmount).toBe(fen)
  })

  it.each(TIERS)("%s：划线原价是展示锚点，「立省」由它算出", (key, _fen, listFen) => {
    const plan = findPlan(key)
    expect(plan?.listAmount).toBe(listFen)
    expect(planDiscount(key)).toBe(listFen - plan!.firstAmount)
  })

  it.each(TIERS)("%s：说明文案同时写出划线原价与「续费同价」", (key) => {
    expect(planPriceNote(key)).toContain("原价")
    expect(planPriceNote(key)).toContain("续费同价")
  })

  it("合伙人版：划线 ¥999、实收 ¥699，且现价对所有人一致", () => {
    expect(findPlan("partner")?.listAmount).toBe(99900)
    expect(planDiscount("partner")).toBe(99900 - 69900)
    // 划线价不参与收费：任何买法都是 699
    expect(planAmount("partner", true)).toBe(69900)
    expect(planAmount("partner", false)).toBe(69900)
  })
})
