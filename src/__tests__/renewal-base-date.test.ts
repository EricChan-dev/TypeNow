/**
 * 续费起点的纯函数（src/lib/subscription-dates.ts）。
 *
 * 审计发现：activateSubscription 续费直接以 now 为起点 —— 会员还剩 20 天时
 * 再买 30 天，到期日从今天起算，等于吃掉剩余 20 天；反过来若无条件沿用旧
 * 到期日，已过期很久的用户会被白送停摆期的天数。正确答案只能是两者取晚。
 */
import { describe, it, expect } from "vitest"
import { renewalBaseDate, laterDate } from "@/lib/subscription-dates"

describe("renewalBaseDate 续费起点", () => {
  const now = new Date("2025-06-15T10:00:00.000Z")

  it("从未有过会员 → 从现在起算", () => {
    expect(renewalBaseDate(now, null).getTime()).toBe(now.getTime())
    expect(renewalBaseDate(now, undefined).getTime()).toBe(now.getTime())
  })

  it("会员还剩时间 → 从到期日顺延，不吃掉剩余天数", () => {
    const expiry = new Date("2025-07-01T10:00:00.000Z")
    expect(renewalBaseDate(now, expiry).getTime()).toBe(expiry.getTime())
  })

  it("会员已过期 → 从现在起算，不把停摆期白送出去", () => {
    const stale = new Date("2025-06-01T10:00:00.000Z")
    expect(renewalBaseDate(now, stale).getTime()).toBe(now.getTime())
  })

  it("到期时刻恰好等于现在 → 从现在起算", () => {
    expect(renewalBaseDate(now, new Date(now.getTime())).getTime()).toBe(now.getTime())
  })

  it("接受字符串形式的到期时间（防御 DB 驱动返回字符串）", () => {
    expect(renewalBaseDate(now, "2025-07-01T10:00:00.000Z").getTime()).toBe(
      new Date("2025-07-01T10:00:00.000Z").getTime()
    )
  })

  it("非法字符串当作没有会员处理（偏安全：从现在起算）", () => {
    expect(renewalBaseDate(now, "not-a-date").getTime()).toBe(now.getTime())
  })

  it("返回的 Date 是独立副本，改它不影响传入的到期日", () => {
    const expiry = new Date("2025-07-01T10:00:00.000Z")
    const base = renewalBaseDate(now, expiry)
    base.setFullYear(1999)
    expect(expiry.getFullYear()).toBe(2025)
  })
})

describe("laterDate pro_expires 只增不减", () => {
  const monthly = new Date("2026-12-21T08:30:31.000Z")
  const lifetime = new Date("2125-09-28T08:11:08.000Z")

  it("终身档用户买月卡：保留几十年后的 pro_expires，不缩水成 30 天后", () => {
    // 2026-10-22 线上事故的对偶场景：激活月卡时 users.pro_expires 已是终身档到期日
    expect(laterDate(lifetime, monthly)?.getTime()).toBe(lifetime.getTime())
    expect(laterDate(monthly, lifetime)?.getTime()).toBe(lifetime.getTime())
  })

  it("普通续费：正常推进到新到期日", () => {
    const old = new Date("2026-11-21T08:30:31.000Z")
    expect(laterDate(old, monthly)?.getTime()).toBe(monthly.getTime())
  })

  it("一侧缺失/无法解析 → 取另一侧", () => {
    expect(laterDate(null, monthly)?.getTime()).toBe(monthly.getTime())
    expect(laterDate(monthly, undefined)?.getTime()).toBe(monthly.getTime())
    expect(laterDate("not-a-date", monthly)?.getTime()).toBe(monthly.getTime())
  })

  it("双侧都没有 → null（不凭空捏造到期日）", () => {
    expect(laterDate(null, undefined)).toBeNull()
    expect(laterDate("not-a-date", "")).toBeNull()
  })

  it("接受字符串与时间戳（防御不同驱动/调用方传法）", () => {
    expect(laterDate("2026-11-21T08:30:31.000Z", monthly.getTime())?.getTime()).toBe(
      monthly.getTime()
    )
  })

  it("返回的 Date 是独立副本", () => {
    const result = laterDate(monthly, lifetime)
    result!.setFullYear(1999)
    expect(lifetime.getFullYear()).toBe(2125)
  })
})
