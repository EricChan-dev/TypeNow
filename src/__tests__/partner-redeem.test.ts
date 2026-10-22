/**
 * 佣金兑换会员时长（src/lib/payout/redeem.ts + api/partner/redeem）。
 *
 * 守两件事：
 *   1. 换算不会把用户的零头吞掉（round 而不是 floor），也不会让 1 分钱换一天；
 *   2. 兑换走的是「占用佣金行 → 记流水 → 加天数」同一条事务，且退款回扣
 *      会把 redeemed 当成"已经发出去的钱"转成欠款（否则平台白送）。
 */
import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"
import { redeemDays, redeemFenPerDay, REDEEM_FEN_PER_DAY_DEFAULT } from "@/lib/payout/redeem"

const ROOT = process.cwd()
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), "utf8")
function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1")
}

describe("redeemDays 换算", () => {
  it("整倍数按天数直接折算", () => {
    // 年卡佣金 199×60% = 119.4 元 = 11940 分；60 分/天 → 199 天
    expect(redeemDays(11940, 60)).toBe(199)
    expect(redeemDays(1740, 60)).toBe(29)
  })

  it("零头四舍五入，不吞掉用户的钱", () => {
    // 合伙人版 699×50% = 349.5 元 = 34950 分 → 582.5 天 → 583
    expect(redeemDays(34950, 60)).toBe(583)
    // floor 会得到 582，这里刻意用 round
    expect(redeemDays(34950, 60)).not.toBe(582)
  })

  it("不足 1 天返回 0，由调用方拒绝（不能 1 分钱换一天）", () => {
    expect(redeemDays(0, 60)).toBe(0)
    expect(redeemDays(59, 60)).toBe(0)
    expect(redeemDays(1, 60)).toBe(0)
  })

  it("非法输入一律 0，绝不返回 NaN/Infinity", () => {
    expect(redeemDays(NaN, 60)).toBe(0)
    expect(redeemDays(1000, 0)).toBe(0)
    expect(redeemDays(1000, -1)).toBe(0)
    expect(redeemDays(Infinity, 60)).toBe(0)
  })

  it("默认比率是 60 分/天（对齐年卡单价）", () => {
    expect(REDEEM_FEN_PER_DAY_DEFAULT).toBe(60)
    expect(redeemFenPerDay()).toBe(60)
  })
})

describe("兑换路由的接线", () => {
  const src = stripComments(read("src/app/api/partner/redeem/route.ts"))

  it("先占用佣金行，再写流水、加天数（同一个事务）", () => {
    const updateIdx = src.indexOf('set({ status: "redeemed" })')
    const insertIdx = src.indexOf("insert(partnerRedeems)")
    const extendIdx = src.indexOf("TIMESTAMPADD(DAY")
    expect(updateIdx).toBeGreaterThan(-1)
    expect(insertIdx).toBeGreaterThan(updateIdx)
    expect(extendIdx).toBeGreaterThan(insertIdx)
  })

  it("并发时按受影响行数回滚，而不是照单全收", () => {
    expect(src).toContain("affectedRows(updated) !== ids.length")
    expect(src).toContain('"CONFLICT"')
  })

  it("加会员时长用数据库侧一条 SQL（避免读改写丢天数）", () => {
    expect(src).toContain("GREATEST(COALESCE(")
  })
})

describe("退款回扣把 redeemed 当成已发出的钱", () => {
  it("refund.ts 覆盖 redeemed → 记欠款", () => {
    const src = stripComments(read("src/lib/refund.ts"))
    expect(src).toContain('x.status === "redeemed"')
    expect(src).toContain("佣金已兑换会员时长，转为欠款待抵扣")
  })

  it("subscription.ts 的退款路径同样覆盖 redeemed", () => {
    const src = stripComments(read("src/lib/subscription.ts"))
    expect(src).toContain('r.status === "redeemed"')
    expect(src).toContain("佣金已兑换会员时长，转为欠款待抵扣")
  })
})

describe("看板暴露兑换额度", () => {
  it("dashboard 返回 redeem.fenPerDay / redeem.days", () => {
    const src = stripComments(read("src/app/api/partner/dashboard/route.ts"))
    expect(src).toContain("redeemDays(available, fenPerDay)")
    expect(src).toContain("redeem:")
  })
})
