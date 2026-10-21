/**
 * 打卡目标口径（src/lib/coins.ts）：默认 50 句 / 最低 20 句 / **上限不设限**。
 *
 * 存在的理由：这三条是产品口径，散落在「接口校验、两个页面文案、SSR 首屏、
 * 首页统计」四处。2026-11 之前上限是 50，`clampCheckInGoal` 会把用户设的
 * 100 句悄悄压回 50 —— 用户以为改成功了，打卡门槛却还是 50，属于沉默的错误。
 * 所以这里把「没有上限」钉成可回归约束，而不只是改个常量。
 */
import { describe, it, expect } from "vitest"
import * as coins from "@/lib/coins"
import { CHECK_IN_GOAL_DEFAULT, CHECK_IN_GOAL_MIN, clampCheckInGoal, sentencesToCheckIn } from "@/lib/coins"

describe("打卡目标常量", () => {
  it("默认 50 句、最低 20 句", () => {
    expect(CHECK_IN_GOAL_DEFAULT).toBe(50)
    expect(CHECK_IN_GOAL_MIN).toBe(20)
  })

  it("默认值必须落在合法区间内（否则新用户一进来就是非法值）", () => {
    expect(CHECK_IN_GOAL_DEFAULT).toBeGreaterThanOrEqual(CHECK_IN_GOAL_MIN)
  })

  it("模块里不再有 CHECK_IN_GOAL_MAX —— 上限取消后留一个常量等于随时会被用回去", () => {
    expect(coins).not.toHaveProperty("CHECK_IN_GOAL_MAX")
  })
})

describe("clampCheckInGoal · 只有下限", () => {
  it("低于下限抬到 20", () => {
    expect(clampCheckInGoal(1)).toBe(20)
    expect(clampCheckInGoal(19)).toBe(20)
  })

  it("等于下限保持不变", () => {
    expect(clampCheckInGoal(20)).toBe(20)
  })

  it("高于下限一律原样保留（无上限）", () => {
    expect(clampCheckInGoal(21)).toBe(21)
    expect(clampCheckInGoal(50)).toBe(50)
    expect(clampCheckInGoal(51)).toBe(51)
    expect(clampCheckInGoal(300)).toBe(300)
    expect(clampCheckInGoal(1000)).toBe(1000)
  })

  it("小数按句取整（不四舍五入到门槛之上）", () => {
    expect(clampCheckInGoal(37.9)).toBe(37)
    expect(clampCheckInGoal(20.4)).toBe(20)
  })

  it("非法输入回落到默认值 50", () => {
    expect(clampCheckInGoal(Number.NaN)).toBe(50)
    expect(clampCheckInGoal("abc")).toBe(50)
    expect(clampCheckInGoal(Infinity)).toBe(50)
    expect(clampCheckInGoal(null)).toBe(50)
    expect(clampCheckInGoal(undefined)).toBe(50)
  })

  it("字符串数字按数字处理（DB 驱动/JSON 都可能给字符串）", () => {
    expect(clampCheckInGoal("80")).toBe(80)
  })
})

describe("sentencesToCheckIn · 还差几句", () => {
  it("按同一套下限计算", () => {
    expect(sentencesToCheckIn(0, 50)).toBe(50)
    expect(sentencesToCheckIn(49, 50)).toBe(1)
  })

  it("已达标（含超出）返回 0，不返回负数", () => {
    expect(sentencesToCheckIn(50, 50)).toBe(0)
    expect(sentencesToCheckIn(120, 50)).toBe(0)
  })

  it("库里低于下限的历史值按 20 句算，与接口判定一致", () => {
    expect(sentencesToCheckIn(0, 10)).toBe(20)
  })
})
