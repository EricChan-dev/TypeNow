/**
 * 提现到账口径（17:00 截止）的单测。
 *
 * 重点不是「17 点这个数字」，而是**时区**：这些用例全部用带 +08:00 的字符串
 * 构造时刻，再断言折算出的上海小时与到账日 —— 一旦有人把实现改成
 * `new Date().getHours()` 或 `toISOString().slice(0,10)`，在 UTC 机器上跑
 * 这些用例就会红。
 */

import { describe, expect, it } from "vitest"

import {
  WITHDRAW_CUTOFF_HOUR,
  WITHDRAW_CUTOFF_LABEL,
  estimateWithdrawEta,
  shanghaiHour,
  withdrawEtaSentence,
} from "@/lib/withdraw-settlement"

/** 上海时间构造器：cst("2026-11-09T08:59:00") */
function cst(local: string): Date {
  return new Date(`${local}+08:00`)
}

describe("shanghaiHour", () => {
  it("按上海时区取小时，不看运行环境时区", () => {
    // 上海 17:00 == UTC 09:00
    expect(shanghaiHour(new Date("2026-11-09T09:00:00Z"))).toBe(17)
    // 上海 00:30 == 前一天 UTC 16:30
    expect(shanghaiHour(new Date("2026-11-09T16:30:00Z"))).toBe(0)
    expect(shanghaiHour(cst("2026-11-09T23:59:00"))).toBe(23)
  })
})

describe("estimateWithdrawEta", () => {
  it("17:00 前提交：当日到账", () => {
    const eta = estimateWithdrawEta(cst("2026-11-09T16:59:00"))
    expect(eta.beforeCutoff).toBe(true)
    expect(eta.label).toBe("当日到账")
    expect(eta.etaDate).toBe("2026-11-09")
    expect(eta.detail).toContain(WITHDRAW_CUTOFF_LABEL)
    expect(eta.detail).toContain("当日（11-09）")
  })

  it("16:59:59 仍算截止前", () => {
    expect(estimateWithdrawEta(cst("2026-11-09T16:59:59")).beforeCutoff).toBe(true)
  })

  it("17:00 整算已过，转为次日审核出款", () => {
    const eta = estimateWithdrawEta(cst("2026-11-09T17:00:00"))
    expect(eta.beforeCutoff).toBe(false)
    expect(eta.label).toBe("次日到账")
    expect(eta.etaDate).toBe("2026-11-10")
    expect(eta.detail).toContain("次日（11-10）")
  })

  it("截止后提交顺延到次日", () => {
    const eta = estimateWithdrawEta(cst("2026-11-09T23:59:59"))
    expect(eta.etaDate).toBe("2026-11-10")
  })

  it("上海凌晨（UTC 还是前一天）算当日", () => {
    const eta = estimateWithdrawEta(new Date("2026-11-09T16:30:00Z")) // 上海 11-10 00:30
    expect(eta.beforeCutoff).toBe(true)
    expect(eta.etaDate).toBe("2026-11-10")
  })

  it("跨月：月末截止后顺延到下月 1 号", () => {
    expect(estimateWithdrawEta(cst("2026-11-30T18:00:00")).etaDate).toBe("2026-12-01")
  })

  it("跨年：12-31 截止后顺延到次年 1 月 1 号", () => {
    expect(estimateWithdrawEta(cst("2026-12-31T20:00:00")).etaDate).toBe("2027-01-01")
  })
})

describe("withdrawEtaSentence", () => {
  it("截止前：说当日到账", () => {
    const s = withdrawEtaSentence(cst("2026-11-09T10:00:00"))
    expect(s).toContain("今日（11-09）")
    expect(s).toContain("以微信收款确认为准")
    expect(s).not.toContain("明日")
  })

  it("截止后：说明次日并带上具体日期", () => {
    const s = withdrawEtaSentence(cst("2026-11-09T23:30:00"))
    expect(s).toContain("明日（11-10）")
    expect(s).toContain("以微信收款确认为准")
  })

  it("截止时间常量是上海 17 点", () => {
    expect(WITHDRAW_CUTOFF_HOUR).toBe(17)
    expect(WITHDRAW_CUTOFF_LABEL).toBe("17:00")
  })
})
