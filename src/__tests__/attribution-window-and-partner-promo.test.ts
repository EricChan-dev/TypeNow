import { describe, expect, it } from "vitest"
import fs from "node:fs"
import path from "node:path"
import {
  ATTRIBUTION_GRANDFATHER_CUTOFF,
  ATTRIBUTION_WINDOW_DAYS,
  attributionDaysLeft,
  attributionDeadline,
  attributionWindowStart,
  isAttributionGrandfathered,
  isWithinAttributionWindow,
} from "@/lib/partner-rules"
import {
  PARTNER_PROMO,
  allowedAmountsForPlan,
  expectedChargeFen,
  partnerPromoApplies,
  partnerPromoRemaining,
} from "@/lib/pricing"

/**
 * 归因窗口与促销定价的边界。
 *
 * 这两块都直接决定「这笔钱给不给」，且都以**边界**为风险点：
 *   · 窗口少算一天 = 推广员在第 90 天的成交白丢；
 *   · 促销名额多算一个 = 平台按 ¥499 少收 ¥200。
 * 所以这里断言的是边界值本身，而不只是"大概能跑"。
 */

const DAY = 24 * 60 * 60 * 1000

/** 一个「新规则」的注册时间：存量豁免截止日之后一天。 */
const NEW_REG_AT = new Date(ATTRIBUTION_GRANDFATHER_CUTOFF.getTime() + DAY)

describe("归因窗口（90 天）", () => {
  it("常量取 90 天", () => {
    expect(ATTRIBUTION_WINDOW_DAYS).toBe(90)
  })

  it("存量豁免：截止日之前注册的关系不设截止时间", () => {
    const old = new Date(ATTRIBUTION_GRANDFATHER_CUTOFF.getTime() - DAY)
    expect(isAttributionGrandfathered(old)).toBe(true)
    expect(attributionDeadline(old)).toBeNull()
    // 十年后付款也算（原「终身有效」承诺不能违约）
    expect(isWithinAttributionWindow(old, new Date(old.getTime() + 3650 * DAY))).toBe(true)
    // 豁免关系没有"剩余天数"，界面要显示成长期有效而不是"剩余 0 天"
    expect(attributionDaysLeft(old, new Date())).toBeNull()
  })

  it("截止日**当天**注册的按新规则算（闭区间从截止日 00:00 起）", () => {
    expect(isAttributionGrandfathered(ATTRIBUTION_GRANDFATHER_CUTOFF)).toBe(false)
    expect(attributionDeadline(ATTRIBUTION_GRANDFATHER_CUTOFF)).not.toBeNull()
  })

  it("新关系：第 90 天算在窗口内，第 91 天算超出", () => {
    const day89 = new Date(NEW_REG_AT.getTime() + 89 * DAY)
    const day90 = new Date(NEW_REG_AT.getTime() + 90 * DAY)
    const day91 = new Date(NEW_REG_AT.getTime() + 91 * DAY)

    expect(isWithinAttributionWindow(NEW_REG_AT, day89)).toBe(true)
    // 边界取闭区间：少给这一天，等于让推广员第 90 天的成交白丢
    expect(isWithinAttributionWindow(NEW_REG_AT, day90)).toBe(true)
    expect(isWithinAttributionWindow(NEW_REG_AT, day91)).toBe(false)
  })

  it("注册当天付款算窗口内；**早于绑定时刻**的付款不算", () => {
    expect(isWithinAttributionWindow(NEW_REG_AT, NEW_REG_AT)).toBe(true)

    /**
     * 下界：付款必须发生在关系建立之后。
     *
     * 这一条堵的是「合伙人开通时追溯扫描历史订单」的漏洞（见 lib/partner-rules
     * 里 isWithinAttributionWindow 的注释）：补绑用户 3 月的订单不该在 9 月
     * 因为邀请人开了合伙人而被补发佣金。
     *
     * 正常路径下 paid_at 取的是支付回调时刻（我们的时钟），必然晚于注册/绑定，
     * 所以收紧下界不会误伤真实成交。
     */
    expect(isWithinAttributionWindow(NEW_REG_AT, new Date(NEW_REG_AT.getTime() - DAY))).toBe(false)
    expect(isWithinAttributionWindow(NEW_REG_AT, new Date(NEW_REG_AT.getTime() - 60_000))).toBe(false)
  })

  it("补绑场景：绑定之前的订单不计佣，绑定之后的照常", () => {
    const registered = new Date(ATTRIBUTION_GRANDFATHER_CUTOFF.getTime() + 10 * DAY)
    const bound = new Date(registered.getTime() + 180 * DAY)
    const paidBeforeBind = new Date(registered.getTime() + 90 * DAY)
    const paidAfterBind = new Date(bound.getTime() + 1 * DAY)

    expect(isWithinAttributionWindow(registered, paidBeforeBind, bound)).toBe(false)
    expect(isWithinAttributionWindow(registered, paidAfterBind, bound)).toBe(true)
  })

  it("倒计时按天向上取整，过期归 0", () => {
    // 刚注册：满 90 天
    expect(attributionDaysLeft(NEW_REG_AT, NEW_REG_AT)).toBe(90)
    // 已过 89 天 12 小时 → 还剩半天 → 向上取整为 1
    expect(attributionDaysLeft(NEW_REG_AT, new Date(NEW_REG_AT.getTime() + 89.5 * DAY))).toBe(1)
    // 过期归 0（不得为负：界面会显示"还剩 -1 天"）
    expect(attributionDaysLeft(NEW_REG_AT, new Date(NEW_REG_AT.getTime() + 200 * DAY))).toBe(0)
  })

  it("注册时间缺失/非法时按豁免处理（宁可多付，不要对老推广员违约）", () => {
    expect(isAttributionGrandfathered(null)).toBe(true)
    expect(isAttributionGrandfathered(undefined)).toBe(true)
    expect(isAttributionGrandfathered("not-a-date")).toBe(true)
    expect(isWithinAttributionWindow(null, new Date())).toBe(true)
  })
})

describe("合伙人版「前 50 名 ¥499」促销定价", () => {
  it("名额与价格常量", () => {
    expect(PARTNER_PROMO.firstN).toBe(50)
    expect(PARTNER_PROMO.amountFen).toBe(49900)
  })

  it("已售 0 / 49 名仍可享促销，50 名起恢复原价", () => {
    expect(partnerPromoApplies(0)).toBe(true)
    expect(partnerPromoApplies(49)).toBe(true)
    expect(partnerPromoApplies(50)).toBe(false)
    // 超卖容忍：即使已有 51 单（并发导致），也不再给促销价
    expect(partnerPromoApplies(51)).toBe(false)
  })

  it("剩余名额不会算成负数", () => {
    expect(partnerPromoRemaining(0)).toBe(50)
    expect(partnerPromoRemaining(49)).toBe(1)
    expect(partnerPromoRemaining(50)).toBe(0)
    expect(partnerPromoRemaining(999)).toBe(0)
    expect(partnerPromoRemaining(Number.NaN)).toBe(50)
  })

  it("expectedChargeFen 是唯一期望金额：促销命中 ¥499，否则 ¥699", () => {
    expect(expectedChargeFen("partner", { isFirstPurchase: true, promoApplies: true })).toBe(49900)
    expect(expectedChargeFen("partner", { isFirstPurchase: false, promoApplies: true })).toBe(49900)
    expect(expectedChargeFen("partner", { isFirstPurchase: true, promoApplies: false })).toBe(69900)
    // 促销参数缺失时按原价，绝不默认给折扣
    expect(expectedChargeFen("partner", { isFirstPurchase: true })).toBe(69900)
  })

  it("订阅三档不受促销影响（首购续费同价）", () => {
    expect(expectedChargeFen("monthly", { isFirstPurchase: true, promoApplies: true })).toBe(2900)
    expect(expectedChargeFen("quarterly", { isFirstPurchase: false, promoApplies: true })).toBe(7900)
    expect(expectedChargeFen("yearly", { isFirstPurchase: true, promoApplies: true })).toBe(19900)
  })

  it("未知档位返回 null（调用方据此拒绝，不回落默认价）", () => {
    expect(expectedChargeFen("nope", { isFirstPurchase: true })).toBeNull()
  })

  it("期望值永远落在白名单内（自洽性：兜底闸不能把正常订单拦掉）", () => {
    for (const plan of ["monthly", "quarterly", "yearly", "partner"]) {
      for (const promo of [true, false]) {
        for (const first of [true, false]) {
          const amount = expectedChargeFen(plan, { isFirstPurchase: first, promoApplies: promo })
          expect(amount).not.toBeNull()
          expect(allowedAmountsForPlan(plan)).toContain(amount)
        }
      }
    }
  })

  it("划线原价（¥999 / ¥39 / ¥99 / ¥299）永远不是收费点", () => {
    for (const plan of ["monthly", "quarterly", "yearly", "partner"]) {
      for (const promo of [true, false]) {
        const amount = expectedChargeFen(plan, { isFirstPurchase: true, promoApplies: promo })!
        expect([3900, 9900, 29900, 99900]).not.toContain(amount)
      }
    }
  })
})

/**
 * 补绑（2026-11-02）：注册时没带邀请码的人，可以在设置里补填一次。
 *
 * 这里的核心是**窗口起点**：补绑时注册时间可能已经是半年前，若仍按注册算，
 * 绑完就立刻判过期 —— 功能等于没做。所以起点必须是 `referred_at`。
 */
describe("补绑后的窗口起点（referred_at 优先于 created_at）", () => {
  const DAY = 24 * 60 * 60 * 1000
  /** 注册了半年、今天才补绑的用户 */
  const REGISTERED = new Date(ATTRIBUTION_GRANDFATHER_CUTOFF.getTime() + 10 * DAY)
  const BOUND = new Date(REGISTERED.getTime() + 180 * DAY)
  const PAID_SOON = new Date(BOUND.getTime() + 5 * DAY)

  it("不传绑定时间 → 沿用注册时间（旧行为不变，存量数据零改动）", () => {
    expect(attributionWindowStart(REGISTERED)).toEqual(REGISTERED)
    expect(attributionDeadline(REGISTERED)).toEqual(
      new Date(REGISTERED.getTime() + ATTRIBUTION_WINDOW_DAYS * DAY),
    )
  })

  it("补绑的关系按绑定时间起算，半年前注册也能吃到完整 90 天", () => {
    expect(attributionWindowStart(REGISTERED, BOUND)).toEqual(BOUND)
    // 按注册算早就过期了
    expect(isWithinAttributionWindow(REGISTERED, PAID_SOON)).toBe(false)
    // 按绑定算则仍在窗口内 —— 这正是补绑功能生效的前提
    expect(isWithinAttributionWindow(REGISTERED, PAID_SOON, BOUND)).toBe(true)
  })

  it("补绑后的边界同样是绑定日 + 90 天的闭区间", () => {
    const at90 = new Date(BOUND.getTime() + 90 * DAY)
    const at91 = new Date(BOUND.getTime() + 91 * DAY)
    expect(isWithinAttributionWindow(REGISTERED, at90, BOUND)).toBe(true)
    expect(isWithinAttributionWindow(REGISTERED, at91, BOUND)).toBe(false)
  })

  it("补绑的倒计时按绑定日算，不是按注册日", () => {
    expect(attributionDaysLeft(REGISTERED, BOUND, BOUND)).toBe(90)
    expect(attributionDaysLeft(REGISTERED, BOUND)).toBe(0)
  })

  it("存量豁免优先：截止日之前注册的关系即使传了绑定时间也不设期限", () => {
    const old = new Date(ATTRIBUTION_GRANDFATHER_CUTOFF.getTime() - DAY)
    expect(attributionWindowStart(old, BOUND)).toBeNull()
    expect(attributionDeadline(old, BOUND)).toBeNull()
    expect(isWithinAttributionWindow(old, PAID_SOON, BOUND)).toBe(true)
  })

  it("绑定时间是脏数据（非法字符串）时回落到注册时间，不炸也不误放行", () => {
    expect(attributionWindowStart(REGISTERED, "not-a-date")).toEqual(REGISTERED)
  })
})

/**
 * 补绑接口的**源码断言**。
 *
 * 这几条守的是资金与协议：允许改绑 = 给抢客开口子；先查再写 = 并发可绕过一次性
 * 限制；referred_at 不跟着写 = 补绑用户被判过期（本次要修的正是这个）。
 */
describe("POST /api/invite/bind 的四条硬约束", () => {
  const src = fs.readFileSync(
    path.join(process.cwd(), "src/app/api/invite/bind/route.ts"),
    "utf8",
  )

  it("一次性：条件更新 WHERE referred_by IS NULL + affectedRows 判定", () => {
    expect(src).toContain("isNull(users.referredBy)")
    expect(src).toContain("affectedRows(result) === 0")
    // 不允许"先查再写"式的判断（并发会双双通过）
    expect(src).not.toMatch(/if\s*\(\s*me\.invitedBy\s*\)\s*\{[^}]*await db\s*\n?\s*\.update/)
  })

  it("绑定时间与上级必须同一条语句写入（分两步会留下有上级无时间的行）", () => {
    expect(src).toContain("referredBy: target.id, referredAt: new Date()")
  })

  it("拦截自我邀请与直接互绑", () => {
    expect(src).toContain("detectSelfReferral")
    expect(src).toContain('code: "same_identity"')
    expect(src).toContain('code: "circular"')
    expect(src).toContain("target.invitedBy === me.id")
  })

  it("已绑定返回 409 且没有任何改绑路径", () => {
    expect(src).toContain('code: "already_bound"')
    expect(src).toContain("status: 409")
    // 接口不得提供解绑/改绑的写操作
    expect(src).not.toContain("referredBy: null")
  })

  it("补绑不发放任何权益：不碰 trial_claimed_at / pro_expires / 佣金表", () => {
    expect(src).not.toContain("trialClaimedAt")
    expect(src).not.toContain("proExpires")
    expect(src).not.toContain("partnerCommissions")
  })
})
