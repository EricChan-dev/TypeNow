import { describe, expect, it } from "vitest"
import fs from "node:fs"
import path from "node:path"
import {
  ATTRIBUTION_LABEL,
  COMMISSION_RATE,
  SENIOR_PARTNER_COMMISSION_RATE,
  attributionBoundAt,
  commissionPercent,
  commissionRateFor,
  isAfterAttributionBind,
  partnerPlanPercent,
} from "@/lib/partner-rules"
import {
  PARTNER_SEATS,
  allowedAmountsForPlan,
  expectedChargeFen,
  partnerSeatsRemaining,
  partnerSeatsRemainingFromSold,
  partnerSeatsSold,
} from "@/lib/pricing"

/**
 * 归因口径与促销定价的边界。
 *
 * 这两块都直接决定「这笔钱给不给」，且都以**边界**为风险点：
 *   · 归因少算一笔 = 推广员白做（关系长期有效，任何时刻的首次付款都算）；
 *   · 促销名额多算一个 = 平台按 ¥499 少收 ¥200。
 * 所以这里断言的是边界值本身，而不只是"大概能跑"。
 *
 * 2026-11-12 用户决策：**取消 90 天归因窗口**，原话「去掉 90 天归因窗口期吧，
 * 只要注册绑定即可」。本文件因此从"窗口边界"改成"下界 + 无上界"的断言。
 */

const DAY = 24 * 60 * 60 * 1000

const REGISTERED = new Date("2026-03-01T00:00:00+08:00")

describe("归因口径：注册/绑定即长期有效（2026-11-12 取消 90 天窗口）", () => {
  it("对外文案不再出现天数", () => {
    expect(ATTRIBUTION_LABEL).toBe("注册即绑定，长期有效")
    expect(ATTRIBUTION_LABEL).not.toMatch(/\d+\s*天/)
  })

  it("没有任何上界：注册十年后首次付款仍然计佣", () => {
    expect(isAfterAttributionBind(REGISTERED, new Date(REGISTERED.getTime() + 3650 * DAY))).toBe(true)
    expect(isAfterAttributionBind(REGISTERED, new Date(REGISTERED.getTime() + 91 * DAY))).toBe(true)
    expect(isAfterAttributionBind(REGISTERED, new Date(REGISTERED.getTime() + 90 * DAY))).toBe(true)
  })

  it("下界是闭区间：注册当刻的付款算有效", () => {
    expect(isAfterAttributionBind(REGISTERED, REGISTERED)).toBe(true)
  })

  it("付款早于关系建立 → 不计佣（堵住开通合伙人时的追溯扫描）", () => {
    /**
     * `grantPartnerAccess()` 会追溯扫描名下被推荐人的历史订单补记佣金。
     * 没有下界的话，一个用户 3 月买过年卡、8 月才补绑，邀请人 9 月开通
     * 合伙人时那笔 3 月的订单会被当成"绑定后的首单"发佣金 ——
     * 钱付给了一个当时还不存在的关系。
     */
    expect(isAfterAttributionBind(REGISTERED, new Date(REGISTERED.getTime() - DAY))).toBe(false)
    expect(isAfterAttributionBind(REGISTERED, new Date(REGISTERED.getTime() - 60_000))).toBe(false)
  })

  it("注册时间缺失/非法时不设限制（宁可多付，不要对推广员违约）", () => {
    expect(isAfterAttributionBind(null, new Date())).toBe(true)
    expect(isAfterAttributionBind(undefined, new Date())).toBe(true)
    expect(isAfterAttributionBind("not-a-date", new Date())).toBe(true)
  })
})

describe("补绑：起点取 referred_at，不是 created_at", () => {
  const BOUND = new Date(REGISTERED.getTime() + 180 * DAY)
  const PAID_BEFORE_BIND = new Date(REGISTERED.getTime() + 90 * DAY)
  const PAID_AFTER_BIND = new Date(BOUND.getTime() + DAY)

  it("不传绑定时间 → 沿用注册时间（存量数据零改动）", () => {
    expect(attributionBoundAt(REGISTERED)).toEqual(REGISTERED)
  })

  it("传了绑定时间 → 以绑定时间为起点", () => {
    expect(attributionBoundAt(REGISTERED, BOUND)).toEqual(BOUND)
  })

  it("绑定之前的订单不计佣，绑定之后的照常（且无上界）", () => {
    expect(isAfterAttributionBind(REGISTERED, PAID_BEFORE_BIND, BOUND)).toBe(false)
    expect(isAfterAttributionBind(REGISTERED, PAID_AFTER_BIND, BOUND)).toBe(true)
    // 补绑后十年付款也算
    expect(isAfterAttributionBind(REGISTERED, new Date(BOUND.getTime() + 3650 * DAY), BOUND)).toBe(true)
  })

  it("绑定时间是脏数据时回落到注册时间，不炸也不误放行", () => {
    expect(attributionBoundAt(REGISTERED, "not-a-date")).toEqual(REGISTERED)
  })

  it("两个时间都没有 → null，调用方按不设限处理", () => {
    expect(attributionBoundAt(null, null)).toBeNull()
    expect(attributionBoundAt(undefined)).toBeNull()
  })
})

describe("佣金比例（2026-11-19 用户决策）", () => {
  it("会员卡：首单 60%、续签 50%", () => {
    expect(COMMISSION_RATE.subscription).toEqual({ first: 0.6, renewal: 0.5 })
    expect(commissionPercent(COMMISSION_RATE.subscription.first)).toBe("60%")
    expect(commissionPercent(COMMISSION_RATE.subscription.renewal)).toBe("50%")
  })

  it("合伙人版：普通 60%（高级兼容档 60%），战略 80%", () => {
    expect(COMMISSION_RATE.partner).toEqual({ first: 0.6, renewal: 0.6 })
    expect(SENIOR_PARTNER_COMMISSION_RATE).toEqual({ first: 0.6, renewal: 0.6 })
    expect(partnerPlanPercent("standard")).toBe("60%")
    expect(partnerPlanPercent("senior")).toBe("60%")
    expect(partnerPlanPercent("strategic")).toBe("80%")
  })

  it("展示口径兼容「百分数落库」的历史行（生产库确有 rate=50.00 的行）", () => {
    // 正常：小数入参
    expect(commissionPercent(0.6)).toBe("60%")
    // 历史：rate 列直接存了 50（表示 50%），不能显示成 5000%
    expect(commissionPercent(50)).toBe("50%")
    expect(commissionPercent(60)).toBe("60%")
    // 脏数据不至于渲染出 NaN%
    expect(commissionPercent(Number.NaN)).toBe("-")
  })

  it("会员卡两档一致，等级只影响合伙人版这一档", () => {
    // commissionRateFor 返回的是**单个比例**（number），不是 {first,renewal} 对象
    expect(commissionRateFor("subscription", true, "standard")).toBe(0.6)
    expect(commissionRateFor("subscription", false, "standard")).toBe(0.5)
    // 等级对会员卡无效：两种等级的会员卡比例完全一致
    expect(commissionRateFor("subscription", true, "senior")).toBe(0.6)
    expect(commissionRateFor("subscription", false, "senior")).toBe(0.5)
    // 等级只抬「合伙人版」这一档（普通 60% / 资深 70% / 战略 80%）
    expect(commissionRateFor("partner", true, "standard")).toBe(0.6)
    expect(commissionRateFor("partner", true, "senior")).toBe(0.6)
    expect(commissionRateFor("partner", true, "strategic")).toBe(0.8)
  })

  it("改比例只影响新成交：账本按成交时刻的 rate 落库", () => {
    // 账本里的 rate 列是成交时刻的取值（见 lib/subscription 的 triggerCommission），
    // 所以改常量不会重算已入账佣金 —— 库里 50/30 的历史记录仍然是 50/30。
    expect(COMMISSION_RATE.subscription.first).toBe(0.6)
    expect(COMMISSION_RATE.subscription.renewal).toBe(0.5)
  })
})

/**
 * 回归护栏：90 天窗口已经删干净了。
 *
 * 这条不是"测实现"，是防回退 —— 这个口径在本仓库改过三次（终身 → 90 天 → 终身），
 * 每次都会留下半套残留（常量删了、界面还在倒计时）。只要窗口常量或倒计时函数
 * 重新出现在 partner-rules 里，这里立刻失败。
 */
describe("窗口常量已彻底移除（防回退）", () => {
  const rules = fs.readFileSync(path.join(process.cwd(), "src/lib/partner-rules.ts"), "utf8")

  it("不存在窗口相关的导出", () => {
    for (const gone of [
      "ATTRIBUTION_WINDOW_DAYS",
      "ATTRIBUTION_GRANDFATHER_CUTOFF",
      "attributionWindowStart",
      "attributionDeadline",
      "isWithinAttributionWindow",
      "attributionDaysLeft",
      "isAttributionGrandfathered",
    ]) {
      expect(rules).not.toContain(`export const ${gone}`)
      expect(rules).not.toContain(`export function ${gone}`)
    }
  })

  it("佣金链路不再引用窗口函数", () => {
    const subscription = fs.readFileSync(
      path.join(process.cwd(), "src/lib/subscription.ts"),
      "utf8",
    )
    expect(subscription).toContain("isAfterAttributionBind")
    expect(subscription).not.toContain("isWithinAttributionWindow")
    expect(subscription).not.toContain("ATTRIBUTION_WINDOW_DAYS")
  })
})

describe("合伙人版定价与推广期席位（2026-11-07 取消 ¥499 促销）", () => {
  it("合伙人版只有一个收费点：¥699", () => {
    expect(expectedChargeFen("partner", { isFirstPurchase: true })).toBe(69900)
    expect(expectedChargeFen("partner", { isFirstPurchase: false })).toBe(69900)
    expect(allowedAmountsForPlan("partner")).toEqual([69900])
  })

  it("¥499 已下线：既不在期望金额里，也不在白名单里", () => {
    expect(expectedChargeFen("partner", { isFirstPurchase: true })).not.toBe(49900)
    expect(allowedAmountsForPlan("partner")).not.toContain(49900)
  })

  it("订阅三档不受影响（首购续费同价）", () => {
    expect(expectedChargeFen("monthly", { isFirstPurchase: true })).toBe(2900)
    expect(expectedChargeFen("quarterly", { isFirstPurchase: false })).toBe(7900)
    expect(expectedChargeFen("yearly", { isFirstPurchase: true })).toBe(19900)
  })

  it("未知档位返回 null（调用方据此拒绝，不回落默认价）", () => {
    expect(expectedChargeFen("nope", { isFirstPurchase: true })).toBeNull()
  })

  it("期望值永远落在白名单内（自洽性：兜底闸不能把正常订单拦掉）", () => {
    for (const plan of ["monthly", "quarterly", "yearly", "partner"]) {
      for (const first of [true, false]) {
        const amount = expectedChargeFen(plan, { isFirstPurchase: first })
        expect(amount).not.toBeNull()
        expect(allowedAmountsForPlan(plan)).toContain(amount)
      }
    }
  })

  it("划线原价（¥1999 / ¥39 / ¥99 / ¥299）永远不是收费点", () => {
    for (const plan of ["monthly", "quarterly", "yearly", "partner"]) {
      const amount = expectedChargeFen(plan, { isFirstPurchase: true })!
      expect([3900, 9900, 29900, 199900]).not.toContain(amount)
    }
  })

  it("席位：378 打底，每新增一名 +1，封顶 500", () => {
    expect(PARTNER_SEATS.base).toBe(378)
    expect(PARTNER_SEATS.total).toBe(500)
    expect(partnerSeatsSold(0)).toBe(378)
    expect(partnerSeatsSold(1)).toBe(379)
    expect(partnerSeatsSold(122)).toBe(500)
    // 超卖/脏数据不得算出 501 席
    expect(partnerSeatsSold(999)).toBe(500)
    expect(partnerSeatsSold(Number.NaN)).toBe(378)
    expect(partnerSeatsSold(-5)).toBe(378)
  })

  it("剩余席位归零后不再为负（满 500 前只影响展示，不拦单）", () => {
    expect(partnerSeatsRemaining(0)).toBe(122)
    expect(partnerSeatsRemaining(121)).toBe(1)
    expect(partnerSeatsRemaining(122)).toBe(0)
    expect(partnerSeatsRemaining(999)).toBe(0)
  })

  /**
   * 会员中心那起事故的回归锁：页面拿到的是**已售总数**（378 起跳），
   * 如果套 partnerSeatsRemaining()（收的是「新增人数」），基线会被算两遍，
   * 378 → 已售 500 / 剩余 0，把「还剩 121 席」显示成「已售罄」。
   */
  it("由已售总数反算剩余：378 已售 → 剩 122，不得重复计基线", () => {
    expect(partnerSeatsRemainingFromSold(378)).toBe(122)
    expect(partnerSeatsRemainingFromSold(379)).toBe(121)
    expect(partnerSeatsRemainingFromSold(0)).toBe(500)
    expect(partnerSeatsRemainingFromSold(500)).toBe(0)
    // 脏数据：超卖、负数、NaN 都不得算出 501 或把席位算满
    expect(partnerSeatsRemainingFromSold(999)).toBe(0)
    expect(partnerSeatsRemainingFromSold(-5)).toBe(500)
    expect(partnerSeatsRemainingFromSold(Number.NaN)).toBe(122)
    // 与「新增人数」版本口径互不串味：
    // 把已售总数 378 当「新增」传进 partnerSeatsRemaining() 会算成 0 席 ——
    // 这就是线上那起事故本身，锁在这里防回归。
    expect(partnerSeatsRemaining(PARTNER_SEATS.base)).toBe(0)
    expect(partnerSeatsRemainingFromSold(PARTNER_SEATS.base)).toBe(122)
    expect(partnerSeatsRemaining(0)).toBe(partnerSeatsRemainingFromSold(PARTNER_SEATS.base))
  })
})

/**
 * 补绑接口的**源码断言**。
 *
 * 这几条守的是资金与协议：允许改绑 = 给抢客开口子；先查再写 = 并发可绕过一次性
 * 限制；referred_at 不跟着写 = 补绑用户的关系起点判错。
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

/**
 * 开通合伙人的邀请码门禁（2026-11-12 用户要求）。
 *
 * 两条硬闸都在服务端：前端弹窗只是引导，绕过 UI 直接打接口也必须被拦住。
 */
describe("开通合伙人必须已绑定邀请码", () => {
  const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), "utf8")

  it("免费申请接口拦未绑定", () => {
    const src = read("src/app/api/partner/apply/route.ts")
    expect(src).toContain("referredBy")
    expect(src).toContain("NEED_INVITE_CODE")
  })

  // 2026-11-12 217b88ea「fix payment refresh and invite gating」把门禁从
  // 「只拦终身档」扩大到「所有付款方案」，例外只剩数据库里的管理员账号
  // （isAdminUser 读 DB 行，客户端伪造不了）。所以这里守的是「无邀请关系
  // 一律拒绝下单」，比原来的合伙人版门禁更强，不是放宽。
  it("下单接口对所有付款方案拦未绑定邀请码（仅管理员例外）", () => {
    const src = read("src/app/api/payment/create-order/route.ts")
    // 条件本身：无 referredBy 且非管理员 → 拒
    expect(src).toContain("if (!payer?.referredBy && !isAdminUser(payer))")
    // 该条件必须真的返回 NEED_INVITE_CODE + 409，而不是只算了个布尔值
    expect(src).toMatch(
      /if \(!payer\?\.referredBy && !isAdminUser\(payer\)\) \{\s*return NextResponse\.json\(\s*\{[\s\S]{0,200}code: "NEED_INVITE_CODE"[\s\S]{0,120}status: 409/,
    )
    // 位置必须早于任何下单调用：否则用户扫码就能付钱，事后拒绝比不拦更糟
    const gate = src.indexOf("NEED_INVITE_CODE")
    expect(gate).toBeGreaterThan(-1)
    expect(gate).toBeLessThan(src.indexOf("createJsapiOrder("))
    expect(gate).toBeLessThan(src.indexOf("createNativeOrder("))
  })

  it("弹窗组件同时给出「联系客服」路径（没有码也要能走通）", () => {
    const src = read("src/components/home/PartnerInviteGateModal.tsx")
    expect(src).toContain("客服")
    expect(src).toContain("/api/invite/bind")
  })
})
