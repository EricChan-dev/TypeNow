import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"
import {
  PLANS,
  PARTNER_PROMO,
  allowedAmountsForPlan,
  isAllowedChargeAmount,
  planAmount,
} from "@/lib/pricing"

/**
 * 下单金额白名单（2026-11）。
 *
 * 起因是排查「近 30 天 18 单过期」时发现的两笔真账：`amount = 197001`（¥1970.01），
 * 也就是终身档误走通用定价分支、给老用户报出的价格。那笔金额**直接送进了微信
 * 下单**，用户扫码就能付 —— 代码里没有任何一道闸拦住「算错的数字」。
 *
 * 白名单就是这道闸：金额必须是该档位的合法收费点，否则 create-order 拒绝下单。
 */
describe("allowedAmountsForPlan", () => {
  it("订阅档允许「首购价」和「标准价」两个收费点", () => {
    // 月/季/年三档现在首购价＝标准价（没有首期优惠），所以集合是去重后的一条；
    // 断言写「去重后的两个价」而不是固定两条，档位哪天恢复首期优惠也不用改测试。
    const monthly = PLANS.find((p) => p.key === "monthly")!
    expect(allowedAmountsForPlan("monthly").sort()).toEqual(
      [...new Set([monthly.firstAmount, monthly.standardAmount])].sort(),
    )
  })

  it("终身档可收现价与促销价，划线原价 ¥999 不是收费点", () => {
    const partner = PLANS.find((p) => p.key === "partner")!
    expect(partner.lifetime).toBe(true)
    /**
     * 2026-11-02：加入「前 50 名 ¥499」后，终身档有两个合法收费点。
     *
     * ⚠️ 集合里出现 499 **不等于**谁都能付 499：`create-order` 的第一道闸是
     * 「金额必须等于服务端算出的期望值」（`expectedChargeFen`），这个集合只做兜底。
     * 只靠这个静态集合会漏成"人人都付 499"。
     */
    expect(allowedAmountsForPlan("partner")).toEqual([partner.firstAmount, PARTNER_PROMO.amountFen])
    // 1970.01 这个真实事故金额必须被拒
    expect(isAllowedChargeAmount("partner", 197001)).toBe(false)
    // 划线原价（¥999）是展示锚点，任何时候都不能成为收费价
    expect(isAllowedChargeAmount("partner", partner.listAmount!)).toBe(false)
    expect(isAllowedChargeAmount("partner", partner.firstAmount)).toBe(true)
    expect(isAllowedChargeAmount("partner", PARTNER_PROMO.amountFen)).toBe(true)
  })

  it("未知档位返回空集合（调用方据此拒绝，而不是回落到默认价）", () => {
    expect(allowedAmountsForPlan("nope")).toEqual([])
    expect(isAllowedChargeAmount("nope", 2900)).toBe(false)
  })

  it("planAmount 算出来的值永远落在白名单里（自洽性）", () => {
    for (const plan of PLANS) {
      for (const first of [true, false]) {
        const amount = planAmount(plan.key, first)
        expect(amount).not.toBeNull()
        // 订阅档两种买法都在白名单内；终身档 planAmount 恒等于现价
        expect(allowedAmountsForPlan(plan.key)).toContain(amount)
      }
    }
  })
})

describe("create-order 接线：算错金额时必须中止下单", () => {
  const src = fs.readFileSync(
    path.join(process.cwd(), "src/app/api/payment/create-order/route.ts"),
    "utf8",
  )

  it("调用白名单校验，并给出可识别的 code", () => {
    expect(src).toContain("isAllowedChargeAmount(plan, amount)")
    expect(src).toContain("AMOUNT_NOT_ALLOWED")
  })

  it("校验发生在三个 createXxxOrder 之前（否则微信侧已留单）", () => {
    const checkAt = src.indexOf("isAllowedChargeAmount(plan, amount)")
    for (const fn of ["createJsapiOrder", "createNativeOrder", "createH5Order"]) {
      const callAt = src.indexOf(`${fn}({`)
      expect(callAt, fn).toBeGreaterThan(-1)
      expect(checkAt, fn).toBeLessThan(callAt)
    }
  })

  it("开发态 1 分钱测试价单独放行", () => {
    expect(src).toContain("if (amount !== 1 && !isAllowedChargeAmount(plan, amount))")
  })
})
